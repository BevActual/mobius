//! MP3 export: an MPEG-1 Layer III encoder (CBR, 32, 44.1 or 48 kHz, mono or joint stereo), ported to Rust from
//! acestep.cpp's own encoder (`mp3/mp3enc*.h`, MIT, <https://github.com/ServeurpersoCom/acestep.cpp>, commit
//! 973517be024ff8b6bbd50e0adc9e308ab2ed71b3), whose tables come from minimp3 (CC0). LAME and shine are LGPL, so
//! Mobius keeps to this one (docs/reference/licences.md).
//!
//! Long blocks only, a psychoacoustic model (absolute threshold of hearing, Bark spreading, tonality), the ISO inner
//! and outer loops with scalefactors, preflag and scalefac_scale, mid/side stereo per frame, and the bit reservoir
//! across frames. The output is raw MP3 frames: no ID3 tag.
//!
//! ```
//! let tone: Vec<f32> = (0..44_100).map(|i| (i as f32 * 0.06).sin() * 0.5).collect();
//! let mp3 = mobius_audio::mp3::encode(&tone, &tone, 44_100, 192).unwrap();
//! assert_eq!(&mp3[..2], &[0xFF, 0xFB]);
//! ```

// Ported line by line from C++, where bands and lines are indexed in step across several arrays.
#![allow(clippy::needless_range_loop)]

mod tables;

use std::sync::OnceLock;
use tables::*;

/// The bitrates Layer III allows, in kbps.
pub const BITRATES: [u32; 14] = [
    32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320,
];
/// The sample rates MPEG-1 allows.
pub const RATES: [u32; 3] = [44_100, 48_000, 32_000];

const SFB_MAX: usize = 21;

/// An MP3 file's sound, decoded by `puremp3` (MIT OR CC0-1.0): its rate, and the left and right channels (a mono
/// file's one channel in both).
///
/// # Errors
/// When no frame of it can be read.
pub fn decode(bytes: &[u8]) -> Result<crate::wav::Sound, String> {
    let mut dec = puremp3::Mp3Decoder::new(bytes);
    let (mut rate, mut left, mut right) = (0, Vec::new(), Vec::new());
    while let Ok(f) = dec.next_frame() {
        rate = f.header.sample_rate.hz();
        let mono = matches!(f.header.channels, puremp3::Channels::Mono);
        left.extend_from_slice(&f.samples[0][..f.num_samples]);
        right.extend_from_slice(&f.samples[usize::from(!mono)][..f.num_samples]);
    }
    if left.is_empty() {
        return Err("That MP3 file has no sound in it that could be read.".into());
    }
    Ok(crate::wav::Sound {
        rate: f64::from(rate),
        left,
        right,
    })
}

/// Encodes a whole sound (`left` and `right` the same length, -1 to 1; give the same channel twice for mono at
/// `channels` 2) as MP3 frames at `rate` Hz and `kbps`.
///
/// # Errors
/// When the rate or bitrate is not one MPEG-1 Layer III allows.
pub fn encode(left: &[f32], right: &[f32], rate: u32, kbps: u32) -> Result<Vec<u8>, String> {
    let mut enc = Encoder::new(rate, 2, kbps)?;
    let mut out = Vec::with_capacity(
        (left.len() as u64 * u64::from(kbps) * 1000 / 8 / u64::from(rate.max(1))) as usize + 4096,
    );
    for (l, r) in left.chunks(1152 * 8).zip(right.chunks(1152 * 8)) {
        enc.push(&[l, r], &mut out);
    }
    enc.flush(&mut out);
    Ok(out)
}

/* ------------------------------------------------------------------------------------------------------ Bitstream */

/// Bits written most significant first into bytes.
struct Bits<'a> {
    buf: &'a mut [u8],
    byte: usize,
    bit: u32,
}

impl<'a> Bits<'a> {
    fn new(buf: &'a mut [u8]) -> Bits<'a> {
        buf.fill(0);
        Bits {
            buf,
            byte: 0,
            bit: 0,
        }
    }

    /// The low `n` bits of `val` (n up to 32).
    fn put(&mut self, val: u32, n: u32) {
        for i in (0..n).rev() {
            if let Some(b) = self.buf.get_mut(self.byte) {
                *b |= (((val >> i) & 1) as u8) << (7 - self.bit);
            }
            self.bit += 1;
            if self.bit == 8 {
                self.bit = 0;
                self.byte += 1;
            }
        }
    }

    fn total_bits(&self) -> usize {
        self.byte * 8 + self.bit as usize
    }
}

/// One channel's side information in one granule (ISO 11172-3, 2.4.1.7).
#[derive(Clone, Copy, Default)]
struct Granule {
    part2_3_length: i32,
    big_values: i32,
    global_gain: i32,
    scalefac_compress: i32,
    table_select: [i32; 3],
    region0_count: i32,
    region1_count: i32,
    preflag: i32,
    scalefac_scale: i32,
    count1table_select: i32,
    scalefac_l: [i32; 21],
}

/* ------------------------------------------------------------------------------------------------ Filter and MDCT */

/// The analysis filterbank's matrixing, cos((2k + 1)(16 - i)π/64), and the MDCT's window times its cosines.
struct Transforms {
    matrix: [[f32; 64]; 32],
    mdct: [[f32; 36]; 18],
}

fn transforms() -> &'static Transforms {
    static T: OnceLock<Box<Transforms>> = OnceLock::new();
    T.get_or_init(|| {
        let pi = std::f32::consts::PI;
        let mut t = Box::new(Transforms {
            matrix: [[0.0; 64]; 32],
            mdct: [[0.0; 36]; 18],
        });
        for k in 0..32 {
            for i in 0..64 {
                t.matrix[k][i] = (pi * (2 * k + 1) as f32 * (16 - i as i32) as f32 / 64.0).cos();
            }
        }
        for k in 0..18 {
            for n in 0..36 {
                let w = (pi / 36.0 * (n as f32 + 0.5)).sin();
                let c = (pi / 72.0 * (2 * n + 19) as f32 * (2 * k + 1) as f32).cos();
                t.mdct[k][n] = w * c;
            }
        }
        t
    })
}

/// The polyphase analysis filterbank for one channel (ISO 11172-3, 2.4.3.2 and Annex C): 32 samples in, 32
/// subband samples out.
struct Filter {
    buf: [f32; 512],
    off: usize,
}

impl Filter {
    fn new() -> Filter {
        Filter {
            buf: [0.0; 512],
            off: 0,
        }
    }

    fn process(&mut self, pcm: &[f32], out: &mut [f32; 32]) {
        self.off = (self.off + 512 - 32) & 511;
        for i in 0..32 {
            self.buf[(self.off + i) & 511] = pcm[31 - i];
        }
        let mut z = [0.0f32; 64];
        for (i, zi) in z.iter_mut().enumerate() {
            let mut sum = 0.0;
            for j in 0..8 {
                sum += self.buf[(self.off + i + 64 * j) & 511] * ENWINDOW[i + 64 * j];
            }
            *zi = sum;
        }
        let m = &transforms().matrix;
        for (k, o) in out.iter_mut().enumerate() {
            *o = m[k].iter().zip(&z).map(|(c, v)| c * v).sum();
        }
    }
}

/// One granule's 576 lines from the subbands of the granule before and this one, alias reduced.
fn mdct_granule(prev: &[[f32; 18]; 32], cur: &[[f32; 18]; 32], out: &mut [f32; 576]) {
    let t = &transforms().mdct;
    for band in 0..32 {
        let mut input = [0.0f32; 36];
        input[..18].copy_from_slice(&prev[band]);
        input[18..].copy_from_slice(&cur[band]);
        for k in 0..18 {
            out[band * 18 + k] =
                t[k].iter().zip(&input).map(|(c, v)| c * v).sum::<f32>() * (1.0 / 9.0);
        }
    }
    for band in 1..32 {
        for i in 0..8 {
            let (a, b) = ((band - 1) * 18 + 17 - i, band * 18 + i);
            let (u, d) = (out[a], out[b]);
            out[a] = u * CS[i] - d * CA[i];
            out[b] = d * CS[i] + u * CA[i];
        }
    }
}

/* --------------------------------------------------------------------------------------------- Psychoacoustics */

fn ath_db(freq: f32) -> f32 {
    let fk = freq.max(10.0) * 0.001;
    (3.64 * fk.powf(-0.8) - 6.5 * (-0.6 * (fk - 3.3) * (fk - 3.3)).exp()
        + 0.001 * fk * fk * fk * fk)
        .max(-20.0)
}

fn hz_to_bark(f: f32) -> f32 {
    let f = f.max(1.0);
    13.0 * (0.000_76 * f).atan() + 3.5 * ((f / 7500.0) * (f / 7500.0)).atan()
}

fn spreading_db(dz: f32) -> f32 {
    let t = dz + 0.474;
    15.81 + 7.5 * t - 17.5 * (1.0 + t * t).sqrt()
}

/// The psychoacoustic model (ISO 11172-3 Annex D principles): the noise each band may carry, per granule.
struct Psy {
    xmin: [f32; SFB_MAX],
    pe: f32,
    prev_mask: [[f32; SFB_MAX]; 2],
    nb_1: [[f32; SFB_MAX]; 2],
    nb_2: [[f32; SFB_MAX]; 2],
    ath_energy: [f32; SFB_MAX],
    bark: [f32; SFB_MAX],
}

impl Psy {
    fn new(sfb: &[u8], rate: u32) -> Psy {
        let mut p = Psy {
            xmin: [0.0; SFB_MAX],
            pe: 0.0,
            prev_mask: [[0.0; SFB_MAX]; 2],
            nb_1: [[0.0; SFB_MAX]; 2],
            nb_2: [[0.0; SFB_MAX]; 2],
            ath_energy: [0.0; SFB_MAX],
            bark: [0.0; SFB_MAX],
        };
        let per_line = rate as f32 / (2.0 * 576.0);
        let mut pos = 0usize;
        for s in 0..SFB_MAX {
            let width = usize::from(sfb[s]);
            if width == 0 {
                p.ath_energy[s] = 1e-20;
                continue;
            }
            p.bark[s] = hz_to_bark((pos as f32 + width as f32 * 0.5) * per_line);
            let low = (0..width)
                .map(|j| ath_db(((pos + j) as f32 + 0.5) * per_line))
                .fold(200.0f32, f32::min);
            p.ath_energy[s] = 10f32.powf((low - 120.0) * 0.1) * width as f32;
            pos += width;
        }
        p
    }

    fn compute(&mut self, mdct: &[f32; 576], sfb: &[u8], ch: usize) {
        let mut energy = [0.0f32; SFB_MAX];
        let mut tonality = [0.0f32; SFB_MAX];
        let mut pos = 0;
        for s in 0..SFB_MAX {
            let width = usize::from(sfb[s]);
            energy[s] = mdct[pos..pos + width].iter().map(|x| x * x).sum();
            pos += width;
        }
        pos = 0;
        for s in 0..SFB_MAX {
            let width = usize::from(sfb[s]);
            if width == 0 || energy[s] < 1e-20 {
                tonality[s] = 0.5;
                pos += width;
                continue;
            }
            let (mut log_sum, mut arith, mut active) = (0.0f32, 0.0f32, 0);
            for &x in &mdct[pos..pos + width] {
                let p = x * x;
                if p > 1e-20 {
                    log_sum += p.ln();
                    active += 1;
                }
                arith += p;
            }
            tonality[s] = if active < 2 {
                0.0
            } else {
                ((log_sum / active as f32 - (arith / active as f32).ln()) / -4.605).clamp(0.0, 1.0)
            };
            pos += width;
        }
        let offset: [f32; SFB_MAX] = std::array::from_fn(|s| {
            10f32.powf(-(tonality[s] * 13.0 + (1.0 - tonality[s]) * 4.5) * 0.1)
        });
        let mut spread = [0.0f32; SFB_MAX];
        for j in 0..SFB_MAX {
            let mut sum = 0.0;
            for i in 0..SFB_MAX {
                if energy[i] < 1e-20 {
                    continue;
                }
                let raw = self.bark[j] - self.bark[i];
                let sf = spreading_db(if raw >= 0.0 { raw * 1.35 } else { raw * 2.7 });
                if sf < -60.0 {
                    continue;
                }
                sum += energy[i] * 10f32.powf(sf * 0.1);
            }
            spread[j] = sum;
        }
        for s in 0..SFB_MAX {
            let nb = spread[s] * offset[s];
            let mut clamped = nb;
            let (lim1, lim2) = (2.0 * self.nb_1[ch][s], 16.0 * self.nb_2[ch][s]);
            if lim1 > 0.0 && lim1 < clamped {
                clamped = lim1;
            }
            if lim2 > 0.0 && lim2 < clamped {
                clamped = lim2;
            }
            self.nb_2[ch][s] = self.nb_1[ch][s];
            self.nb_1[ch][s] = nb;
            self.xmin[s] = clamped.max(self.ath_energy[s]);
        }
        for s in 0..SFB_MAX {
            let fwd = self.prev_mask[ch][s] * 0.063;
            if fwd > self.xmin[s] {
                self.xmin[s] = fwd;
            }
            self.prev_mask[ch][s] = spread[s];
        }
        self.pe = (0..SFB_MAX)
            .filter(|&s| energy[s] > self.xmin[s] && self.xmin[s] > 1e-20)
            .map(|s| f32::from(sfb[s]) * (energy[s] / self.xmin[s]).ln())
            .sum();
    }
}

/* ------------------------------------------------------------------------------------------------------- Huffman */

/// A pair table's codes and lengths, row by row (`y` then `x`), and its width.
fn pair_table(table: i32) -> Option<(&'static [u16], &'static [u8], usize)> {
    fn flat<const N: usize, T>(a: &'static [[T; N]]) -> &'static [T] {
        a.as_flattened()
    }
    Some(match table {
        1 => (flat(&HCODE_1), flat(&HLEN_1), 2),
        2 => (flat(&HCODE_2), flat(&HLEN_2), 3),
        3 => (flat(&HCODE_3), flat(&HLEN_3), 3),
        5 => (flat(&HCODE_5), flat(&HLEN_5), 4),
        6 => (flat(&HCODE_6), flat(&HLEN_6), 4),
        7 => (flat(&HCODE_7), flat(&HLEN_7), 6),
        8 => (flat(&HCODE_8), flat(&HLEN_8), 6),
        9 => (flat(&HCODE_9), flat(&HLEN_9), 6),
        10 => (flat(&HCODE_10), flat(&HLEN_10), 8),
        11 => (flat(&HCODE_11), flat(&HLEN_11), 8),
        12 => (flat(&HCODE_12), flat(&HLEN_12), 8),
        13 => (flat(&HCODE_13), flat(&HLEN_13), 16),
        15 => (flat(&HCODE_15), flat(&HLEN_15), 16),
        16..=23 => (flat(&HCODE_16), flat(&HLEN_16), 16),
        24..=31 => (flat(&HCODE_24), flat(&HLEN_24), 16),
        _ => return None,
    })
}

fn count_rzero(ix: &[i32; 576]) -> usize {
    let mut i = 574i32;
    while i >= 0 && ix[i as usize] == 0 && ix[i as usize + 1] == 0 {
        i -= 2;
    }
    ((576 - i - 2) / 2) as usize
}

fn pair_bits(table: i32, x: i32, y: i32) -> i32 {
    if table == 0 {
        return 0;
    }
    let (ax, ay) = (x.abs(), y.abs());
    let (cx, cy) = (ax.min(15) as usize, ay.min(15) as usize);
    let lb = i32::from(LINBITS[table as usize]);
    let Some((_, lens, width)) = pair_table(table) else {
        return 9999;
    };
    if cx >= width || cy >= width {
        return 9999;
    }
    let hlen = i32::from(lens[cy * width + cx]);
    if hlen == 0 && (cx > 0 || cy > 0) {
        return 9999;
    }
    hlen + if ax >= 15 { lb } else { 0 }
        + if ay >= 15 { lb } else { 0 }
        + i32::from(ax > 0)
        + i32::from(ay > 0)
}

fn write_pair(bs: &mut Bits, table: i32, x: i32, y: i32) {
    if table == 0 {
        return;
    }
    let (ax, ay) = (x.abs(), y.abs());
    let (cx, cy) = (ax.min(15) as usize, ay.min(15) as usize);
    let lb = u32::from(LINBITS[table as usize]);
    let Some((codes, lens, width)) = pair_table(table) else {
        return;
    };
    bs.put(
        u32::from(codes[cy * width + cx]),
        u32::from(lens[cy * width + cx]),
    );
    if cx == 15 && lb > 0 {
        bs.put((ax - 15) as u32, lb);
    }
    if ax > 0 {
        bs.put(u32::from(x < 0), 1);
    }
    if cy == 15 && lb > 0 {
        bs.put((ay - 15) as u32, lb);
    }
    if ay > 0 {
        bs.put(u32::from(y < 0), 1);
    }
}

fn write_count1(bs: &mut Bits, ix: &[i32; 576], start: usize, count: usize, table_b: bool) {
    let (codes, lens) = if table_b {
        (&COUNT1B_CODE, &COUNT1B_LEN)
    } else {
        (&COUNT1A_CODE, &COUNT1A_LEN)
    };
    for q in 0..count {
        let i = start + q * 4;
        let v = &ix[i..i + 4];
        let idx = (v[0].abs() * 8 + v[1].abs() * 4 + v[2].abs() * 2 + v[3].abs()) as usize;
        bs.put(u32::from(codes[idx]), u32::from(lens[idx]));
        for &x in v {
            if x != 0 {
                bs.put(u32::from(x < 0), 1);
            }
        }
    }
}

/// The table that codes `count` pairs from `start` in the fewest bits.
fn choose_table(ix: &[i32; 576], start: usize, count: usize) -> i32 {
    if count == 0 {
        return 0;
    }
    let maxval = ix[start..start + count * 2]
        .iter()
        .map(|v| v.abs())
        .max()
        .unwrap_or(0);
    if maxval == 0 {
        return 0;
    }
    const LINBIT_TABLES: [i32; 16] = [
        16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31,
    ];
    let cands: &[i32] = match maxval {
        1 => &[1],
        2 => &[2, 3],
        3 => &[5, 6],
        4..=5 => &[7, 8, 9],
        6..=7 => &[10, 11, 12],
        8..=15 => &[13, 15],
        _ => &LINBIT_TABLES,
    };
    let (mut best_table, mut best_bits) = (cands[0], i32::MAX);
    for &t in cands {
        let lb = i32::from(LINBITS[t as usize]);
        if maxval > 15 && lb > 0 && maxval > 15 + (1 << lb) - 1 {
            continue;
        }
        let total: i32 = (0..count)
            .map(|p| pair_bits(t, ix[start + p * 2], ix[start + p * 2 + 1]))
            .sum();
        if total < best_bits {
            best_bits = total;
            best_table = t;
        }
    }
    best_table
}

/* -------------------------------------------------------------------------------------------------- Quantization */

fn quantize_sfb(
    xr: &[f32; 576],
    ix: &mut [i32; 576],
    gain: i32,
    scalefac: Option<&[i32; 21]>,
    scale: i32,
    preflag: i32,
    sfb: &[u8],
) {
    let istep = 2f32.powf(-0.1875 * (gain - 210) as f32);
    let ss = if scale != 0 { 1.0 } else { 0.5 };
    let mut pos = 0;
    let mut s = 0;
    while pos < 576 && sfb[s] != 0 {
        let width = usize::from(sfb[s]);
        let sf = scalefac.map_or(0, |f| {
            f.get(s).copied().unwrap_or(0)
                + if preflag != 0 {
                    i32::from(PRETAB[s])
                } else {
                    0
                }
        });
        let amp = if sf > 0 {
            2f32.powf(ss * sf as f32)
        } else {
            1.0
        };
        for _ in 0..width {
            if pos >= 576 {
                break;
            }
            let a = xr[pos].abs() * amp;
            let val = (a * a.sqrt()).sqrt() * istep;
            let q = if val > 8191.0 {
                8191
            } else {
                (val + 0.36) as i32
            };
            ix[pos] = if xr[pos] >= 0.0 { q } else { -q };
            pos += 1;
        }
        s += 1;
    }
    ix[pos..].fill(0);
}

fn quantize(xr: &[f32; 576], ix: &mut [i32; 576], gain: i32) {
    let istep = 2f32.powf(-0.1875 * (gain - 210) as f32);
    for i in 0..576 {
        let a = xr[i].abs();
        let val = (a * a.sqrt()).sqrt() * istep;
        let q = if val > 8191.0 {
            8191
        } else {
            (val + 0.36) as i32
        };
        ix[i] = if xr[i] >= 0.0 { q } else { -q };
    }
}

fn calc_noise(xr: &[f32; 576], ix: &[i32; 576], gi: &Granule, sfb: &[u8], noise: &mut [f32; 22]) {
    let step = 2f32.powf(0.25 * (gi.global_gain - 210) as f32);
    let ss = if gi.scalefac_scale != 0 { 1.0 } else { 0.5 };
    let mut pos = 0;
    let mut s = 0;
    while pos < 576 && sfb[s] != 0 {
        let width = usize::from(sfb[s]);
        let sf = gi.scalefac_l.get(s).copied().unwrap_or(0)
            + if gi.preflag != 0 {
                i32::from(PRETAB[s])
            } else {
                0
            };
        let gain = if sf > 0 {
            2f32.powf(-ss * sf as f32)
        } else {
            1.0
        };
        let mut n = 0.0;
        for _ in 0..width {
            if pos >= 576 {
                break;
            }
            let a = ix[pos].abs();
            let mut deq = if a > 0 {
                (a as f32).powf(4.0 / 3.0) * step * gain
            } else {
                0.0
            };
            if ix[pos] < 0 {
                deq = -deq;
            }
            let d = xr[pos] - deq;
            n += d * d;
            pos += 1;
        }
        noise[s] = n;
        s += 1;
    }
}

/// The Huffman bits for 576 values, filling in the granule's regions and tables.
fn count_bits(ix: &[i32; 576], gi: &mut Granule, sfb: &[u8]) -> i32 {
    let nz_end = 576 - count_rzero(ix) * 2;
    let (mut c1_start, mut c1_count) = (nz_end, 0usize);
    let mut i = nz_end as i32 - 4;
    while i >= 0 && ix[i as usize..i as usize + 4].iter().all(|v| v.abs() <= 1) {
        c1_start = i as usize;
        c1_count += 1;
        i -= 4;
    }
    gi.big_values = (c1_start / 2) as i32;
    let bv_end = c1_start;
    let mut region_end = [0usize, 0, bv_end];
    let mut acc_of = [0usize; 22];
    let mut total_sfb = 0;
    let mut acc = 0;
    for s in 0..22 {
        acc += usize::from(sfb[s]);
        acc_of[s] = acc;
        if acc <= bv_end {
            total_sfb = s + 1;
        }
    }
    let (mut best_r0, mut best_r1, mut best_rbits) = (7usize, 0usize, i32::MAX);
    let mut r0 = 5;
    while r0 < 11 && r0 < total_sfb {
        let r1 = (total_sfb as i32 - r0 as i32 - 1).clamp(0, 7) as usize;
        let re0 = acc_of[r0].min(bv_end);
        let re1 = acc_of[(r0 + r1 + 1).min(21)].min(bv_end);
        let t0 = choose_table(ix, 0, re0 / 2);
        let t1 = choose_table(ix, re0, (re1 - re0) / 2);
        let t2 = choose_table(ix, re1, (bv_end - re1) / 2);
        let mut rbits = 0;
        for i in (0..re0).step_by(2) {
            rbits += pair_bits(t0, ix[i], ix[i + 1]);
        }
        for i in (re0..re1).step_by(2) {
            rbits += pair_bits(t1, ix[i], ix[i + 1]);
        }
        for i in (re1..bv_end).step_by(2) {
            rbits += pair_bits(t2, ix[i], ix[i + 1]);
        }
        if rbits < best_rbits {
            best_rbits = rbits;
            best_r0 = r0;
            best_r1 = r1;
        }
        r0 += 1;
    }
    gi.region0_count = best_r0 as i32;
    gi.region1_count = best_r1 as i32;
    region_end[0] = acc_of[best_r0].min(bv_end);
    region_end[1] = acc_of[best_r0 + best_r1 + 1].min(bv_end);
    let mut total = 0;
    let mut prev = 0;
    for r in 0..3 {
        let pairs = region_end[r].saturating_sub(prev) / 2;
        gi.table_select[r] = choose_table(ix, prev, pairs);
        for p in 0..pairs {
            let i = prev + p * 2;
            total += pair_bits(gi.table_select[r], ix[i], ix[i + 1]);
        }
        prev = region_end[r];
    }
    let (mut a, mut b) = (0, 0);
    for q in 0..c1_count {
        let v = &ix[c1_start + q * 4..c1_start + q * 4 + 4];
        let idx = (v[0].abs() * 8 + v[1].abs() * 4 + v[2].abs() * 2 + v[3].abs()) as usize;
        let signs = v.iter().filter(|x| **x != 0).count() as i32;
        a += i32::from(COUNT1A_LEN[idx]) + signs;
        b += i32::from(COUNT1B_LEN[idx]) + signs;
    }
    if a <= b {
        gi.count1table_select = 0;
        total + a
    } else {
        gi.count1table_select = 1;
        total + b
    }
}

const BAND_START: [usize; 4] = [0, 6, 11, 16];
const BAND_END: [usize; 4] = [6, 11, 16, 21];

fn part2_length(gi: &Granule) -> i32 {
    let (s1, s2) = (
        i32::from(SLEN[0][gi.scalefac_compress as usize]),
        i32::from(SLEN[1][gi.scalefac_compress as usize]),
    );
    (0..4)
        .map(|b| (BAND_END[b] - BAND_START[b]) as i32 * if b < 2 { s1 } else { s2 })
        .sum()
}

fn best_scalefac_compress(sf: &[i32; 21]) -> i32 {
    let max1 = sf[..11].iter().copied().max().unwrap_or(0);
    let max2 = sf[11..].iter().copied().max().unwrap_or(0);
    let (mut best, mut best_bits) = (0, i32::MAX);
    for c in 0..16 {
        let (s1, s2) = (i32::from(SLEN[0][c]), i32::from(SLEN[1][c]));
        if max1 > (1 << s1) - 1 || max2 > (1 << s2) - 1 {
            continue;
        }
        let bits = 11 * s1 + 10 * s2;
        if bits < best_bits {
            best_bits = bits;
            best = c as i32;
        }
    }
    best
}

/// The smallest global gain whose Huffman bits fit `available` (ISO's inner loop).
fn inner_loop(
    xr: &[f32; 576],
    ix: &mut [i32; 576],
    gi: &mut Granule,
    available: i32,
    sfb: &[u8],
    scaled: bool,
    hint: Option<i32>,
) -> i32 {
    let use_sf = scaled && gi.scalefac_compress != 0;
    let scalefac = gi.scalefac_l;
    let (scale, preflag) = (gi.scalefac_scale, gi.preflag);
    let mut try_gain = |g: i32, ix: &mut [i32; 576], gi: &mut Granule| -> i32 {
        if use_sf {
            quantize_sfb(xr, ix, g, Some(&scalefac), scale, preflag, sfb);
        } else {
            quantize(xr, ix, g);
        }
        if ix.iter().any(|v| v.abs() >= 8191) {
            return available + 1;
        }
        count_bits(ix, gi, sfb)
    };
    let mut best_gain = 210;
    let search = |lo: i32,
                  hi: i32,
                  try_gain: &mut dyn FnMut(i32, &mut [i32; 576], &mut Granule) -> i32,
                  ix: &mut [i32; 576],
                  gi: &mut Granule,
                  best: &mut i32| {
        let (mut lo, mut hi) = (lo, hi);
        while lo <= hi {
            let mid = (lo + hi) / 2;
            if try_gain(mid, ix, gi) <= available {
                *best = mid;
                hi = mid - 1;
            } else {
                lo = mid + 1;
            }
        }
    };
    match hint {
        Some(h) => {
            if try_gain(h, ix, gi) <= available {
                best_gain = h;
                let mut g = h - 1;
                while g >= 0 && g >= h - 10 {
                    if try_gain(g, ix, gi) > available {
                        break;
                    }
                    best_gain = g;
                    g -= 1;
                }
            } else {
                let mut found = false;
                let mut g = h + 1;
                while g <= 255 && g <= h + 20 {
                    if try_gain(g, ix, gi) <= available {
                        best_gain = g;
                        found = true;
                        break;
                    }
                    g += 1;
                }
                if !found {
                    search(h + 21, 255, &mut try_gain, ix, gi, &mut best_gain);
                }
            }
        }
        None => search(0, 255, &mut try_gain, ix, gi, &mut best_gain),
    }
    gi.global_gain = best_gain;
    if use_sf {
        quantize_sfb(xr, ix, best_gain, Some(&scalefac), scale, preflag, sfb);
    } else {
        quantize(xr, ix, best_gain);
    }
    count_bits(ix, gi, sfb)
}

/// Scalefactors moved until the noise in each band is under what the ear allows, or the bits run out (ISO's outer
/// loop, compared GPSYCHO's way: clean beats dirty, then the lowest peak, then the lowest average, then the fewest).
fn outer_loop(
    xr: &[f32; 576],
    ix: &mut [i32; 576],
    xmin: &[f32; SFB_MAX],
    available: i32,
    sfb: &[u8],
) -> Granule {
    let mut gi = Granule::default();
    gi.part2_3_length = inner_loop(xr, ix, &mut gi, available, sfb, false, None);
    if !xmin.iter().any(|x| *x > 0.0) {
        return gi;
    }
    let mut noise = [0.0f32; 22];
    let mut best_ix = *ix;
    let mut best_gi = gi;
    let mut best_total = gi.part2_3_length;
    let (mut best_over, mut best_max_db, mut best_tot_db) = (21usize, 999.0f32, 999.0f32);
    for _ in 0..25 {
        calc_noise(xr, ix, &gi, sfb, &mut noise);
        let (mut over, mut max_db, mut tot_db) = (0usize, 0.0f32, 0.0f32);
        for s in 0..21 {
            if xmin[s] > 0.0 && noise[s] > xmin[s] {
                over += 1;
                let db = 10.0 * (noise[s] / xmin[s]).log10();
                tot_db += db;
                max_db = max_db.max(db);
            }
        }
        let better = if over == 0 && best_over > 0 {
            true
        } else if over == 0 && best_over == 0 {
            gi.part2_3_length < best_total
        } else if over > 0 && best_over > 0 {
            if max_db < best_max_db - 0.5 {
                true
            } else if max_db < best_max_db + 0.5 {
                let avg = tot_db / over as f32;
                let best_avg = best_tot_db / best_over as f32;
                if avg < best_avg - 0.3 {
                    true
                } else {
                    avg < best_avg + 0.3 && over < best_over
                }
            } else {
                false
            }
        } else {
            false
        };
        if better {
            best_gi = gi;
            best_total = gi.part2_3_length;
            best_over = over;
            best_max_db = max_db;
            best_tot_db = tot_db;
            best_ix = *ix;
        }
        if over == 0 {
            break;
        }
        let mut changed = false;
        for s in 0..21 {
            if xmin[s] > 0.0 && noise[s] > xmin[s] {
                gi.scalefac_l[s] += 1;
                changed = true;
            }
        }
        if !changed {
            break;
        }
        if gi.preflag == 0
            && (11..21)
                .filter(|&s| gi.scalefac_l[s] >= 2 && PRETAB[s] > 0)
                .count()
                >= 3
        {
            gi.preflag = 1;
            for s in 0..21 {
                gi.scalefac_l[s] = (gi.scalefac_l[s] - i32::from(PRETAB[s])).max(0);
            }
        }
        if gi.scalefac_l.iter().copied().max().unwrap_or(0) > 15 && gi.scalefac_scale == 0 {
            gi.scalefac_scale = 1;
            for v in &mut gi.scalefac_l {
                *v = (*v + 1) / 2;
            }
        }
        for v in &mut gi.scalefac_l {
            *v = (*v).min(15);
        }
        gi.scalefac_compress = best_scalefac_compress(&gi.scalefac_l);
        let part2 = part2_length(&gi);
        let budget = available - part2;
        if budget < 0 {
            break;
        }
        let hint = gi.global_gain;
        let total = part2 + inner_loop(xr, ix, &mut gi, budget, sfb, true, Some(hint));
        if total <= available {
            gi.part2_3_length = total;
        } else {
            break;
        }
    }
    *ix = best_ix;
    best_gi.part2_3_length = best_total;
    best_gi
}

/* --------------------------------------------------------------------------------------------------- The encoder */

/// An MP3 encoder: push planar sound in, take frames out.
pub struct Encoder {
    rate: u32,
    channels: usize,
    kbps: u32,
    sfb: &'static [u8],
    filter: [Filter; 2],
    sb_prev: [[[f32; 18]; 32]; 2],
    sb_cur: [[[f32; 18]; 32]; 2],
    psy: Psy,
    lowpass_line: usize,
    pcm: [Vec<f32>; 2],
    pending: Vec<u8>,
    pending_md_end: usize,
    pad_remainder: i64,
}

impl Encoder {
    /// # Errors
    /// When the rate, channel count or bitrate is not one MPEG-1 Layer III allows.
    pub fn new(rate: u32, channels: usize, kbps: u32) -> Result<Encoder, String> {
        let sr = RATES
            .iter()
            .position(|r| *r == rate)
            .ok_or_else(|| format!("MP3 is made at 32, 44.1 or 48 kHz, not {rate} Hz"))?;
        if !BITRATES.contains(&kbps) {
            return Err(format!("{kbps} kbps is not an MP3 bitrate"));
        }
        if !(1..=2).contains(&channels) {
            return Err("MP3 is mono or stereo".into());
        }
        const LOWPASS: [(u32, f32); 17] = [
            (8, 2000.0),
            (16, 3700.0),
            (24, 3900.0),
            (32, 5500.0),
            (40, 7000.0),
            (48, 7500.0),
            (56, 10000.0),
            (64, 11000.0),
            (80, 13500.0),
            (96, 15100.0),
            (112, 15600.0),
            (128, 17000.0),
            (160, 17500.0),
            (192, 18600.0),
            (224, 19400.0),
            (256, 19700.0),
            (320, 20500.0),
        ];
        let cutoff = LOWPASS
            .iter()
            .min_by_key(|(k, _)| k.abs_diff(kbps))
            .map_or(20500.0, |(_, hz)| *hz);
        let sfb: &'static [u8] = &SFB_LONG[sr];
        Ok(Encoder {
            rate,
            channels,
            kbps,
            sfb,
            filter: [Filter::new(), Filter::new()],
            sb_prev: [[[0.0; 18]; 32]; 2],
            sb_cur: [[[0.0; 18]; 32]; 2],
            psy: Psy::new(sfb, rate),
            lowpass_line: ((cutoff / (rate as f32 / (2.0 * 576.0))) as usize).min(576),
            pcm: [Vec::with_capacity(1152), Vec::with_capacity(1152)],
            pending: Vec::new(),
            pending_md_end: 0,
            pad_remainder: 0,
        })
    }

    /// Takes sound, one slice per channel (the same length), and appends each finished frame to `out`.
    pub fn push(&mut self, channels: &[&[f32]], out: &mut Vec<u8>) {
        let n = channels.first().map_or(0, |c| c.len());
        let mut at = 0;
        while at < n {
            let take = (1152 - self.pcm[0].len()).min(n - at);
            for ch in 0..self.channels {
                let src = channels
                    .get(ch)
                    .or(channels.first())
                    .copied()
                    .unwrap_or(&[]);
                self.pcm[ch].extend((0..take).map(|i| src.get(at + i).copied().unwrap_or(0.0)));
            }
            at += take;
            if self.pcm[0].len() == 1152 {
                self.frame(out);
                for p in &mut self.pcm {
                    p.clear();
                }
            }
        }
    }

    /// The last of the sound, padded with silence to a whole frame, and the frame held back for the reservoir.
    pub fn flush(&mut self, out: &mut Vec<u8>) {
        if !self.pcm[0].is_empty() {
            for ch in 0..self.channels {
                self.pcm[ch].resize(1152, 0.0);
            }
            self.frame(out);
            for p in &mut self.pcm {
                p.clear();
            }
        }
        out.append(&mut self.pending);
        self.pending_md_end = 0;
    }

    fn padding(&mut self) -> usize {
        let dif = i64::from(144 * self.kbps * 1000 % self.rate);
        self.pad_remainder -= dif;
        if self.pad_remainder < 0 {
            self.pad_remainder += i64::from(self.rate);
            1
        } else {
            0
        }
    }

    fn frame(&mut self, out: &mut Vec<u8>) {
        let nch = self.channels;
        let padding = self.padding();
        let frame_bytes = (144 * self.kbps * 1000 / self.rate) as usize + padding;
        let side_bytes = if nch == 1 { 17 } else { 32 };
        let main_bits = ((frame_bytes - 4 - side_bytes) * 8) as i32;
        let resv_bytes = if self.pending.is_empty() {
            0
        } else {
            self.pending
                .len()
                .saturating_sub(self.pending_md_end)
                .min(511)
        };
        let total_md_bits = main_bits + resv_bytes as i32 * 8;
        let sfb = self.sfb;

        let mut mdct = Box::new([[[0.0f32; 576]; 2]; 2]);
        let mut xmin = [[[0.0f32; SFB_MAX]; 2]; 2];
        let mut pe = [0.0f32; 2];
        let (mut e_mid, mut e_side) = (0.0f32, 0.0f32);
        let mut sb_out = [0.0f32; 32];
        for gr in 0..2 {
            for ch in 0..nch {
                for slot in 0..18 {
                    let start = gr * 576 + slot * 32;
                    self.filter[ch].process(&self.pcm[ch][start..start + 32], &mut sb_out);
                    for sb in 0..32 {
                        self.sb_cur[ch][sb][slot] = if slot & 1 == 1 && sb & 1 == 1 {
                            -sb_out[sb]
                        } else {
                            sb_out[sb]
                        };
                    }
                }
                mdct_granule(&self.sb_prev[ch], &self.sb_cur[ch], &mut mdct[gr][ch]);
                self.sb_prev[ch] = self.sb_cur[ch];
            }
            if nch == 2 {
                for i in 0..self.lowpass_line {
                    let (l, r) = (mdct[gr][0][i], mdct[gr][1][i]);
                    e_mid += (l + r) * (l + r);
                    e_side += (l - r) * (l - r);
                }
            }
        }
        let use_ms = nch == 2 && (e_side < e_mid * 1.2 || e_mid < 1e-20);
        for gr in 0..2 {
            if use_ms {
                let k = std::f32::consts::FRAC_1_SQRT_2;
                for i in 0..576 {
                    let (l, r) = (mdct[gr][0][i], mdct[gr][1][i]);
                    mdct[gr][0][i] = (l + r) * k;
                    mdct[gr][1][i] = (l - r) * k;
                }
            }
            for ch in 0..nch {
                mdct[gr][ch][self.lowpass_line..].fill(0.0);
                self.psy.compute(&mdct[gr][ch], sfb, ch);
                xmin[gr][ch] = self.psy.xmin;
                pe[gr] += self.psy.pe;
            }
        }

        let mut budget = [total_md_bits / 2, total_md_bits - total_md_bits / 2];
        let pe_sum = pe[0] + pe[1];
        if pe_sum > 1e-6 {
            budget[0] = (total_md_bits as f32 * (pe[0] / pe_sum)) as i32;
            budget[1] = total_md_bits - budget[0];
            let (lo, hi) = (total_md_bits / 5, total_md_bits * 4 / 5);
            for b in &mut budget {
                *b = (*b).clamp(lo, hi.max(lo));
            }
            let spread = total_md_bits - budget[0] - budget[1];
            budget[0] += spread / 2;
            budget[1] += spread - spread / 2;
        }

        let mut ix = Box::new([[[0i32; 576]; 2]; 2]);
        let mut gi = [[Granule::default(); 2]; 2];
        let (mut used, mut carry) = (0, 0);
        for gr in 0..2 {
            let max_bits = (budget[gr] + carry)
                .min(total_md_bits - used)
                .min(4095 * nch as i32);
            let per_ch = max_bits / nch as i32;
            let mut gr_used = 0;
            for ch in 0..nch {
                gi[gr][ch] = outer_loop(&mdct[gr][ch], &mut ix[gr][ch], &xmin[gr][ch], per_ch, sfb);
                gr_used += gi[gr][ch].part2_3_length;
            }
            carry = (carry + budget[gr] - gr_used).max(0);
            used += gr_used;
        }

        // Header and side information.
        let mut frame = vec![0u8; frame_bytes];
        let head_bytes = {
            let mut bs = Bits::new(&mut frame);
            let bitrate_index = BITRATES
                .iter()
                .position(|b| *b == self.kbps)
                .map_or(0, |i| i + 1) as u32;
            let sr_index = RATES.iter().position(|r| *r == self.rate).unwrap_or(0) as u32;
            let mode = if nch == 1 { 3 } else { 1 };
            for (v, n) in [
                (0xFFF, 12),
                (1, 1),
                (1, 2),
                (1, 1),
                (bitrate_index, 4),
                (sr_index, 2),
                (padding as u32, 1),
                (0, 1),
                (mode, 2),
                (if use_ms { 2 } else { 0 }, 2),
                (0, 1),
                (1, 1),
                (0, 2),
            ] {
                bs.put(v, n);
            }
            bs.put(resv_bytes as u32, 9);
            bs.put(0, if nch == 1 { 5 } else { 3 });
            for _ in 0..nch {
                bs.put(0, 4); // scfsi
            }
            for g in &gi {
                for gi in &g[..nch] {
                    bs.put(gi.part2_3_length as u32, 12);
                    bs.put(gi.big_values as u32, 9);
                    bs.put(gi.global_gain as u32, 8);
                    bs.put(gi.scalefac_compress as u32, 4);
                    bs.put(0, 1); // long blocks only
                    for r in 0..3 {
                        bs.put(gi.table_select[r] as u32, 5);
                    }
                    bs.put(gi.region0_count as u32, 4);
                    bs.put(gi.region1_count as u32, 3);
                    bs.put(gi.preflag as u32, 1);
                    bs.put(gi.scalefac_scale as u32, 1);
                    bs.put(gi.count1table_select as u32, 1);
                }
            }
            bs.total_bits().div_ceil(8)
        };

        // Main data: scalefactors and Huffman codes.
        let mut scratch = vec![0u8; 4096];
        let md_bytes = {
            let mut bs = Bits::new(&mut scratch);
            for gr in 0..2 {
                for ch in 0..nch {
                    let g = &gi[gr][ch];
                    let (s1, s2) = (
                        u32::from(SLEN[0][g.scalefac_compress as usize]),
                        u32::from(SLEN[1][g.scalefac_compress as usize]),
                    );
                    for b in 0..4 {
                        for s in BAND_START[b]..BAND_END[b] {
                            bs.put(g.scalefac_l[s] as u32, if b < 2 { s1 } else { s2 });
                        }
                    }
                    let bv = g.big_values as usize * 2;
                    let acc = |n: usize| {
                        sfb[..=n]
                            .iter()
                            .map(|w| usize::from(*w))
                            .sum::<usize>()
                            .min(bv)
                    };
                    let ends = [
                        acc(g.region0_count as usize),
                        acc((g.region0_count + g.region1_count + 1) as usize),
                        bv,
                    ];
                    let mut prev = 0;
                    for (r, &end) in ends.iter().enumerate() {
                        for p in 0..end.saturating_sub(prev) / 2 {
                            let i = prev + p * 2;
                            write_pair(
                                &mut bs,
                                g.table_select[r],
                                ix[gr][ch][i],
                                ix[gr][ch][i + 1],
                            );
                        }
                        prev = end;
                    }
                    let nz_end = 576 - count_rzero(&ix[gr][ch]) * 2;
                    write_count1(
                        &mut bs,
                        &ix[gr][ch],
                        bv,
                        nz_end.saturating_sub(bv) / 4,
                        g.count1table_select != 0,
                    );
                }
            }
            bs.total_bits().div_ceil(8)
        };

        // The first `resv_bytes` of main data go in the tail of the frame held back, ending `resv_bytes` before its end
        // as main_data_begin says (acestep.cpp's encoder wrote them where its main data ended instead, which is only
        // the same place while the tail is no longer than 511 bytes: past about 256 kbps it isn't); the rest go in this
        // frame.
        if !self.pending.is_empty() {
            let overflow = md_bytes.min(resv_bytes);
            let from = self.pending.len() - resv_bytes;
            self.pending[from..from + overflow].copy_from_slice(&scratch[..overflow]);
            out.append(&mut self.pending);
        }
        let in_frame = md_bytes
            .saturating_sub(resv_bytes)
            .min(frame_bytes - head_bytes);
        frame[head_bytes..head_bytes + in_frame]
            .copy_from_slice(&scratch[resv_bytes..resv_bytes + in_frame]);
        self.pending = frame;
        self.pending_md_end = head_bytes + in_frame;
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn frames_have_mpeg1_layer3_headers_at_the_right_spacing() {
        let tone: Vec<f32> = (0..44_100)
            .map(|i| (i as f32 * 2.0 * std::f32::consts::PI * 440.0 / 44_100.0).sin() * 0.5)
            .collect();
        let mp3 = encode(&tone, &tone, 44_100, 128).unwrap();
        // 39 frames for a second (38.3, rounded up), each 417 or 418 bytes at 128 kbps.
        let mut at = 0;
        let mut frames = 0;
        while at + 4 <= mp3.len() {
            assert_eq!(
                (mp3[at], mp3[at + 1] & 0xFE),
                (0xFF, 0xFA),
                "a frame starts at {at}"
            );
            let padding = usize::from((mp3[at + 2] >> 1) & 1);
            at += 417 + padding;
            frames += 1;
        }
        assert_eq!(at, mp3.len());
        assert_eq!(frames, 39);
    }

    /// Decodes with puremp3 (a separate decoder) and finds how far the decoded sound is from what went in, after the
    /// codec's delay: the signal-to-noise ratio in dB, and the delay found.
    fn round_trip(left: &[f32], right: &[f32], rate: u32, kbps: u32) -> (f64, f64, usize) {
        let mp3 = encode(left, right, rate, kbps).unwrap();
        let mut dec = puremp3::Mp3Decoder::new(&mp3[..]);
        let (mut l, mut r) = (Vec::new(), Vec::new());
        while let Ok(f) = dec.next_frame() {
            assert_eq!(f.header.sample_rate.hz(), rate);
            l.extend_from_slice(&f.samples[0][..f.num_samples]);
            r.extend_from_slice(&f.samples[1][..f.num_samples]);
        }
        assert!(
            l.len() >= left.len(),
            "{} decoded of {}",
            l.len(),
            left.len()
        );
        // The delay is where the decoded sound best matches, within the first two frames; the middle is compared.
        let span = left.len() / 4..left.len() * 3 / 4;
        let snr = |d: usize, x: &[f32], y: &[f32]| {
            let (mut sig, mut err) = (0.0f64, 0.0f64);
            for i in span.clone() {
                let (a, b) = (
                    f64::from(x[i]),
                    f64::from(y.get(i + d).copied().unwrap_or(0.0)),
                );
                sig += a * a;
                err += (a - b) * (a - b);
            }
            10.0 * (sig / err.max(1e-30)).log10()
        };
        let delay = (0..2304)
            .max_by(|a, b| snr(*a, left, &l).total_cmp(&snr(*b, left, &l)))
            .unwrap();
        (snr(delay, left, &l), snr(delay, right, &r), delay)
    }

    fn chord(rate: u32, seconds: f32, hz: &[f32], pan: f32) -> (Vec<f32>, Vec<f32>) {
        let n = (rate as f32 * seconds) as usize;
        let tau = 2.0 * std::f32::consts::PI;
        let mono: Vec<f32> = (0..n)
            .map(|i| {
                hz.iter()
                    .map(|f| (tau * f * i as f32 / rate as f32).sin())
                    .sum::<f32>()
                    * 0.25
            })
            .collect();
        (
            mono.iter().map(|v| v * (1.0 - pan)).collect(),
            mono.iter().map(|v| v * (1.0 + pan)).collect(),
        )
    }

    #[test]
    fn what_comes_back_is_what_went_in() {
        // Two chords, panned, at each rate, from a low bitrate to the highest: each channel comes back well over 40 dB
        // clean, after the codec's own delay of 1,057 samples. (320 kbps keeps the bit reservoir honest: there the
        // held-back frame's tail is longer than main_data_begin can reach.)
        for (rate, kbps) in [
            (44_100, 128),
            (44_100, 320),
            (48_000, 192),
            (48_000, 320),
            (32_000, 128),
        ] {
            for (hz, pan) in [
                (&[110.0, 440.0, 3000.0][..], -0.3),
                (&[220.0, 277.18, 329.63, 1760.0][..], 0.2),
            ] {
                let (l, r) = chord(rate, 1.0, hz, pan);
                let (sl, sr, delay) = round_trip(&l, &r, rate, kbps);
                assert!(
                    sl > 40.0 && sr > 40.0,
                    "{rate} Hz, {kbps} kbps: SNR {sl:.1} / {sr:.1} dB at delay {delay}"
                );
                assert_eq!(delay, 1057);
            }
        }
    }

    #[test]
    fn decodes_its_own_files() {
        let tone: Vec<f32> = (0..44_100).map(|i| (i as f32 * 0.06).sin() * 0.5).collect();
        let sound = decode(&encode(&tone, &tone, 44_100, 192).unwrap()).unwrap();
        assert_eq!(sound.rate, 44_100.0);
        assert!(sound.left.len() >= tone.len() && sound.right.len() == sound.left.len());
        assert!(decode(b"not an mp3").is_err());
    }

    #[test]
    fn silence_stays_silent() {
        let quiet = vec![0.0f32; 44_100];
        let mp3 = encode(&quiet, &quiet, 44_100, 128).unwrap();
        let peak = puremp3::Mp3Decoder::new(&mp3[..])
            .frames()
            .flat_map(|f| f.samples[0][..f.num_samples].to_vec())
            .fold(0.0f32, |m, v| m.max(v.abs()));
        assert!(peak < 1e-4, "{peak}");
    }

    #[test]
    fn only_rates_and_bitrates_mp3_has_are_taken() {
        assert!(Encoder::new(22_050, 2, 128).is_err());
        assert!(Encoder::new(44_100, 2, 100).is_err());
        assert!(Encoder::new(48_000, 1, 320).is_ok());
    }
}
