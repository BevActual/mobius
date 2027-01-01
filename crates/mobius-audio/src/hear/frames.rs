//! The sound cut into short frames, each read once into the few things every later step needs: how loud it is, how
//! its energy spreads over 48 bands from 30 Hz to 11 kHz (for timbre, onsets and sections) and its 12 pitch classes
//! (chroma, for key and chords). Mono at 22,050 Hz, a 2,048-point window every 512 samples (about 23 ms).

use realfft::RealFftPlanner;

use crate::wav::Sound;

pub const RATE: f64 = 22_050.0;
pub const N: usize = 2_048;
pub const HOP: usize = 512;
pub const BANDS: usize = 48;
const LOW_HZ: f64 = 30.0;
const HIGH_HZ: f64 = 11_000.0;
/// Chroma reads 55 Hz (A1) to 5 kHz: below, bins are too wide to tell notes apart; above, it is mostly overtones.
const CHROMA_LOW: f64 = 55.0;
const CHROMA_HIGH: f64 = 5_000.0;
/// Chords are read over a longer window than the rest: with `N` two low notes a semitone apart fall in one bin, so a
/// bass or the lower half of a chord counted for its neighbors too.
const NOTES_N: usize = 8_192;
const NOTES_LOW: f64 = 65.0;
const NOTES_HIGH: f64 = 2_100.0;

/// From a frame's start to its window's centre, in seconds.
pub const CENTRE: f64 = N as f64 / 2.0 / RATE;
/// From a frame's start to where an onset it reports happened: the rise is steepest as a sound comes a quarter of
/// the way into the window, before its centre.
pub const ONSET: f64 = 0.75 * N as f64 / RATE;

/// Seconds per frame.
#[must_use]
pub fn hop_seconds() -> f64 {
    HOP as f64 / RATE
}

/// The sound's two channels as one, at `RATE`: a windowed-sinc low-pass under the new Nyquist, then read between
/// samples.
#[must_use]
pub fn mono(sound: &Sound) -> Vec<f32> {
    let mid: Vec<f32> = sound.left.iter().zip(&sound.right).map(|(l, r)| 0.5 * (l + r)).collect();
    resample(&mid, sound.rate, RATE)
}

/// `x` at `from` Hz read again at `to` Hz.
#[must_use]
pub fn resample(x: &[f32], from: f64, to: f64) -> Vec<f32> {
    if (from - to).abs() < 0.5 || x.is_empty() {
        return x.to_vec();
    }
    let ratio = from / to;
    let filtered = if ratio > 1.0 {
        // Cut at 0.45 of the new rate, 63 taps, Blackman window.
        let cutoff = 0.45 / ratio;
        let taps = 63usize;
        let half = (taps / 2) as isize;
        let kernel: Vec<f32> = (0..taps)
            .map(|i| {
                let n = i as f64 - half as f64;
                let sinc = if n == 0.0 { 2.0 * cutoff } else { (2.0 * std::f64::consts::PI * cutoff * n).sin() / (std::f64::consts::PI * n) };
                let w = 0.42 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / (taps - 1) as f64).cos() + 0.08 * (4.0 * std::f64::consts::PI * i as f64 / (taps - 1) as f64).cos();
                (sinc * w) as f32
            })
            .collect();
        // Only the samples that will be read are filtered.
        let len = (x.len() as f64 / ratio).floor() as usize;
        let mut out = Vec::with_capacity(len);
        for j in 0..len {
            let pos = j as f64 * ratio;
            let i0 = pos.floor() as isize;
            let frac = (pos - i0 as f64) as f32;
            let at = |c: isize| -> f32 {
                let mut acc = 0f32;
                for (k, w) in kernel.iter().enumerate() {
                    let idx = c + k as isize - half;
                    if idx >= 0 && (idx as usize) < x.len() {
                        acc += w * x[idx as usize];
                    }
                }
                acc
            };
            let a = at(i0);
            let b = if frac > 0.0 { at(i0 + 1) } else { a };
            out.push(a + (b - a) * frac);
        }
        return out;
    } else {
        x.to_vec()
    };
    let len = (filtered.len() as f64 / ratio).floor() as usize;
    (0..len)
        .map(|j| {
            let pos = j as f64 * ratio;
            let i = pos.floor() as usize;
            let frac = (pos - i as f64) as f32;
            let a = filtered[i.min(filtered.len() - 1)];
            let b = filtered[(i + 1).min(filtered.len() - 1)];
            a + (b - a) * frac
        })
        .collect()
}

/// Every frame's readings.
#[derive(Debug, Clone, Default)]
pub struct Frames {
    /// RMS of each frame, in dBFS.
    pub level: Vec<f32>,
    /// Each frame's energy per band, in dB.
    pub bands: Vec<[f32; BANDS]>,
    /// Each frame's pitch classes (C first), summing to 1 where there is any.
    pub chroma: Vec<[f32; 12]>,
    /// The same read more finely, for chords: only the notes' own peaks, the quiet ones heard beside a loud bass.
    pub notes: Vec<[f32; 12]>,
    /// Onset strength: how much louder the bands got since the frame before (half-wave rectified, summed).
    pub flux: Vec<f32>,
    /// How far the music sits from A = 440 Hz, in cents (-50 to 50).
    pub tuning_cents: f32,
}

impl Frames {
    #[must_use]
    pub fn len(&self) -> usize {
        self.level.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.level.is_empty()
    }

    /// The frame whose window is centred nearest `seconds`.
    #[must_use]
    pub fn at(seconds: f64) -> usize {
        ((seconds - CENTRE) / hop_seconds()).round().max(0.0) as usize
    }

    /// The time at the centre of frame `f`'s window.
    #[must_use]
    pub fn time_of(f: f64) -> f64 {
        f * hop_seconds() + CENTRE
    }
}

fn band_edges() -> Vec<usize> {
    let bin_hz = RATE / N as f64;
    (0..=BANDS)
        .map(|b| {
            let hz = LOW_HZ * (HIGH_HZ / LOW_HZ).powf(b as f64 / BANDS as f64);
            ((hz / bin_hz).round() as usize).clamp(1, N / 2)
        })
        .collect()
}

/// Reads the frames of `x` (mono at `RATE`).
#[must_use]
pub fn read(x: &[f32]) -> Frames {
    let mut out = Frames::default();
    if x.len() < N {
        return out;
    }
    let count = (x.len() - N) / HOP + 1;
    let mut planner = RealFftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(N);
    let mut input = fft.make_input_vec();
    let mut spectrum = fft.make_output_vec();
    let mut scratch = fft.make_scratch_vec();
    let window: Vec<f32> = (0..N).map(|i| (0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / N as f64).cos()) as f32).collect();
    let bin_hz = RATE / N as f64;
    let edges = band_edges();
    // First pass for the tuning: where the spectrum's peaks sit between semitones, weighted by how strong they are.
    let mut power = vec![0f32; N / 2 + 1];
    let (mut tune_x, mut tune_y) = (0f64, 0f64);
    // Frames are read once; their spectra are kept only as long as the chroma pass needs them, in chunks.
    out.level.reserve(count);
    out.bands.reserve(count);
    out.flux.reserve(count);
    let mut previous = [0f32; BANDS];
    let lo_bin = (CHROMA_LOW / bin_hz).ceil() as usize;
    let hi_bin = ((CHROMA_HIGH / bin_hz).floor() as usize).min(N / 2 - 1);
    // Pitch class of each bin before tuning, as a fractional semitone from A.
    let semis: Vec<f64> = (0..=N / 2).map(|k| if k == 0 { 0.0 } else { 12.0 * (k as f64 * bin_hz / 440.0).log2() }).collect();
    let mut chroma_raw: Vec<Vec<(usize, f32)>> = Vec::with_capacity(count);
    for f in 0..count {
        let start = f * HOP;
        let mut sum = 0f64;
        for i in 0..N {
            let v = x[start + i];
            sum += f64::from(v * v);
            input[i] = v * window[i];
        }
        let rms = (sum / N as f64).sqrt();
        out.level.push((20.0 * rms.max(1e-9).log10()) as f32);
        if fft.process_with_scratch(&mut input, &mut spectrum, &mut scratch).is_err() {
            continue;
        }
        for (p, c) in power.iter_mut().zip(&spectrum) {
            *p = c.norm_sqr();
        }
        let mut bands = [0f32; BANDS];
        for b in 0..BANDS {
            let (a, z) = (edges[b], edges[b + 1].max(edges[b] + 1));
            let e: f32 = power[a..z.min(power.len())].iter().sum::<f32>() / (z - a) as f32;
            bands[b] = 10.0 * (e.max(1e-12)).log10();
        }
        out.bands.push(bands);
        // Peaks for the tuning, and the bins kept for chroma: only the strong ones, to stay small.
        let floor = power[lo_bin..=hi_bin].iter().copied().fold(0f32, f32::max) * 1e-3;
        let mut kept = Vec::new();
        for k in lo_bin..=hi_bin {
            let p = power[k];
            if p > floor && p > power[k - 1] && p >= power[k + 1] {
                let (a, b, c) = (power[k - 1].max(1e-12).ln(), p.max(1e-12).ln(), power[k + 1].max(1e-12).ln());
                let d = 0.5 * (a - c) / (a - 2.0 * b + c);
                let d = if d.is_finite() { d.clamp(-0.5, 0.5) } else { 0.0 };
                let semi = 12.0 * (((k as f64 + f64::from(d)) * bin_hz) / 440.0).log2();
                let off = semi - semi.round();
                let w = f64::from(p.sqrt());
                let angle = off * 2.0 * std::f64::consts::PI;
                tune_x += w * angle.cos();
                tune_y += w * angle.sin();
            }
            if p > floor {
                kept.push((k, p.sqrt()));
            }
        }
        chroma_raw.push(kept);
    }
    // Onset strength: each band's rise since the frame before, counting nothing under 70 dB below the loudest band
    // anywhere (so the ripple of near-silence is not taken for onsets).
    let floor = out.bands.iter().flat_map(|b| b.iter().copied()).fold(f32::MIN, f32::max) - 70.0;
    for (f, bands) in out.bands.iter().enumerate() {
        let mut flux = 0f32;
        if f > 0 {
            for b in 0..BANDS {
                flux += (bands[b].max(floor) - previous[b].max(floor)).max(0.0);
            }
        }
        previous = *bands;
        out.flux.push(flux);
    }
    let tuning = if tune_x == 0.0 && tune_y == 0.0 { 0.0 } else { tune_y.atan2(tune_x) / (2.0 * std::f64::consts::PI) };
    out.tuning_cents = (tuning * 100.0) as f32;
    // Chroma, with the tuning taken out: A is 9 semitones above C.
    out.chroma = chroma_raw
        .into_iter()
        .map(|kept| {
            let mut c = [0f32; 12];
            for (k, mag) in kept {
                let semi = semis[k] - tuning;
                let class = ((semi.round() as i64 + 9).rem_euclid(12)) as usize;
                // Bins far between two semitones say little about either.
                let off = (semi - semi.round()).abs();
                let weight = (1.0 - 2.0 * off).max(0.0) as f32;
                c[class] += mag * weight;
            }
            let total: f32 = c.iter().sum();
            if total > 0.0 {
                for v in &mut c {
                    *v /= total;
                }
            }
            c
        })
        .collect();
    out.notes = notes(x, count, tuning);
    out
}

/// Each frame's pitch classes for chords, with `tuning` (in semitones) taken out. Only the spectrum's peaks count, each
/// at its own frequency between bins, so a strong note doesn't spill onto the ones beside it.
fn notes(x: &[f32], count: usize, tuning: f64) -> Vec<[f32; 12]> {
    let mut planner = RealFftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(NOTES_N);
    let mut input = fft.make_input_vec();
    let mut spectrum = fft.make_output_vec();
    let mut scratch = fft.make_scratch_vec();
    let window: Vec<f32> = (0..NOTES_N).map(|i| (0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / NOTES_N as f64).cos()) as f32).collect();
    let bin_hz = RATE / NOTES_N as f64;
    let (lo, hi) = ((NOTES_LOW / bin_hz).ceil() as usize, (NOTES_HIGH / bin_hz).floor() as usize);
    let mut power = vec![0f32; NOTES_N / 2 + 1];
    // Every second frame is read and stands for the next: the window is sixteen frames long.
    let mut peaks: Vec<Vec<(f64, f32)>> = Vec::with_capacity(count.div_ceil(2));
    for f in (0..count).step_by(2) {
        // Around the frame's middle, with silence past either end.
        let start = (f * HOP + N / 2) as i64 - (NOTES_N / 2) as i64;
        for (i, v) in input.iter_mut().enumerate() {
            *v = usize::try_from(start + i as i64).ok().and_then(|k| x.get(k)).copied().unwrap_or(0.0) * window[i];
        }
        let mut found = Vec::new();
        if fft.process_with_scratch(&mut input, &mut spectrum, &mut scratch).is_ok() {
            for (p, c) in power.iter_mut().zip(&spectrum) {
                *p = c.norm_sqr();
            }
            let floor = power[lo..=hi].iter().copied().fold(0f32, f32::max) * 1e-3;
            for k in lo..=hi {
                let p = power[k];
                if p > floor && p > power[k - 1] && p >= power[k + 1] {
                    let (a, b, c) = (power[k - 1].max(1e-12).ln(), p.max(1e-12).ln(), power[k + 1].max(1e-12).ln());
                    let d = 0.5 * (a - c) / (a - 2.0 * b + c);
                    let d = if d.is_finite() { d.clamp(-0.5, 0.5) } else { 0.0 };
                    let semi = 12.0 * (((k as f64 + f64::from(d)) * bin_hz) / 440.0).log2();
                    // Loudness counts by its square root, so the quiet notes of a chord are heard beside a loud bass.
                    let mag = p.sqrt().sqrt();
                    found.push((semi, mag));
                }
            }
        }
        peaks.push(found);
    }
    (0..count)
        .map(|f| {
            let mut c = [0f32; 12];
            for &(semi, mag) in &peaks[f / 2] {
                let semi = semi - tuning;
                // A is 9 semitones above C. A peak far between two semitones says little about either.
                let class = ((semi.round() as i64 + 9).rem_euclid(12)) as usize;
                c[class] += mag * (1.0 - 2.0 * (semi - semi.round()).abs()).max(0.0) as f32;
            }
            let total: f32 = c.iter().sum();
            if total > 0.0 {
                for v in &mut c {
                    *v /= total;
                }
            }
            c
        })
        .collect()
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub fn tone(hz: &[f64], seconds: f64, rate: f64, amp: f32) -> Vec<f32> {
        let n = (seconds * rate) as usize;
        (0..n).map(|i| hz.iter().map(|h| (2.0 * std::f64::consts::PI * h * i as f64 / rate).sin() as f32).sum::<f32>() * amp / hz.len() as f32).collect()
    }

    #[test]
    fn a_tone_lands_on_its_pitch_class_and_tuning() {
        let x = tone(&[440.0], 2.0, RATE, 0.5);
        let f = read(&x);
        let c = f.chroma[20];
        assert!(c[9] > 0.8, "{c:?}");
        assert!(f.tuning_cents.abs() < 5.0, "{}", f.tuning_cents);
        // A quarter-tone sharp A: tuning says so, and it is still A.
        let x = tone(&[440.0 * 2f64.powf(0.25 / 12.0)], 2.0, RATE, 0.5);
        let f = read(&x);
        assert!((f.tuning_cents - 25.0).abs() < 6.0, "{}", f.tuning_cents);
        assert!(f.chroma[20][9] > 0.8);
    }

    #[test]
    fn resampling_keeps_a_tone() {
        let x = tone(&[1000.0], 1.0, 44_100.0, 0.5);
        let y = resample(&x, 44_100.0, RATE);
        assert!((y.len() as i64 - 22_050).abs() <= 1);
        let peak = y[1000..20_000].iter().fold(0f32, |m, v| m.max(v.abs()));
        assert!((peak - 0.5).abs() < 0.02, "{peak}");
    }
}
