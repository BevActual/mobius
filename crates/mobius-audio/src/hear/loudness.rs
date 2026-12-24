//! How loud, how clean and how wide: loudness as streaming services and broadcasters measure it (ITU-R BS.1770-4 /
//! EBU R128: K-weighted, gated, in LUFS, with loudness range), sample and true peak, clipping, DC, the stereo picture
//! and where the energy sits across the spectrum. Read at the file's own rate, both channels.

use realfft::RealFftPlanner;
use serde::Serialize;

use crate::wav::Sound;

/// One biquad, direct form I.
#[derive(Clone, Copy)]
struct Biquad {
    b: [f64; 3],
    a: [f64; 3],
}

impl Biquad {
    /// The K-weighting's two stages at `rate` (as pyloudnorm derives them for any rate: a +4 dB shelf at 1.5 kHz and
    /// a high-pass at 38 Hz).
    fn k_weighting(rate: f64) -> [Biquad; 2] {
        let shelf = {
            let (g, q, fc) = (4.0f64, 1.0 / 2f64.sqrt(), 1_500.0);
            let a = 10f64.powf(g / 40.0);
            let w0 = 2.0 * std::f64::consts::PI * fc / rate;
            let alpha = w0.sin() / (2.0 * q);
            let c = w0.cos();
            let s = 2.0 * a.sqrt() * alpha;
            Biquad {
                b: [a * ((a + 1.0) + (a - 1.0) * c + s), -2.0 * a * ((a - 1.0) + (a + 1.0) * c), a * ((a + 1.0) + (a - 1.0) * c - s)],
                a: [(a + 1.0) - (a - 1.0) * c + s, 2.0 * ((a - 1.0) - (a + 1.0) * c), (a + 1.0) - (a - 1.0) * c - s],
            }
        };
        let high_pass = {
            let (q, fc) = (0.5f64, 38.0);
            let w0 = 2.0 * std::f64::consts::PI * fc / rate;
            let alpha = w0.sin() / (2.0 * q);
            let c = w0.cos();
            Biquad { b: [(1.0 + c) / 2.0, -(1.0 + c), (1.0 + c) / 2.0], a: [1.0 + alpha, -2.0 * c, 1.0 - alpha] }
        };
        [shelf, high_pass]
    }

    fn run(&self, x: &[f32]) -> Vec<f64> {
        let (b0, b1, b2) = (self.b[0] / self.a[0], self.b[1] / self.a[0], self.b[2] / self.a[0]);
        let (a1, a2) = (self.a[1] / self.a[0], self.a[2] / self.a[0]);
        let (mut x1, mut x2, mut y1, mut y2) = (0f64, 0f64, 0f64, 0f64);
        x.iter()
            .map(|&v| {
                let v = f64::from(v);
                let y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
                (x2, x1, y2, y1) = (x1, v, y1, y);
                y
            })
            .collect()
    }
}

/// A stretch of time, in seconds.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Span {
    pub from: f64,
    pub to: f64,
}

/// The loudness and cleanliness of a sound.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Loudness {
    /// Integrated loudness in LUFS (None when it is all silence).
    pub integrated_lufs: Option<f64>,
    /// Loudness range in LU (EBU Tech 3342).
    pub range_lu: Option<f64>,
    /// The loudest 3 seconds, in LUFS, and where they start.
    pub loudest_short_term_lufs: Option<f64>,
    pub loudest_at: Option<f64>,
    pub sample_peak_dbfs: f64,
    /// True peak, read 4 times between samples, in dBTP.
    pub true_peak_dbtp: f64,
    /// Loudest to average, in dB (high means punchy, low means squashed).
    pub crest_db: f64,
    /// Where samples sat at full scale for 3 or more in a row (probably clipped), merged within half a second.
    pub clipped: Vec<Span>,
    /// Samples counted as clipped.
    pub clipped_samples: usize,
    /// Where the sound stops for half a second or more and comes back: a stop on purpose, or a dropout.
    pub gaps: Vec<Span>,
    /// Average offset from zero, in percent of full scale.
    pub dc_offset_percent: f64,
    /// Short-term loudness (3 s windows) every `timeline_every` seconds, in LUFS (None where silent); at most 120.
    pub timeline: Vec<Option<f64>>,
    pub timeline_every: u32,
}

/// One 400 ms (or 3 s) block's mean square, both channels summed.
fn blocks(weighted: &[Vec<f64>], rate: f64, length: f64, step: f64) -> Vec<f64> {
    let len = (length * rate) as usize;
    let hop = ((step * rate) as usize).max(1);
    let n = weighted.first().map_or(0, Vec::len);
    if n < len {
        // A sound shorter than the block is one block.
        if n == 0 {
            return Vec::new();
        }
        return vec![weighted.iter().map(|c| c.iter().map(|v| v * v).sum::<f64>() / n as f64).sum()];
    }
    // Running sums so each block is two lookups.
    let sums: Vec<Vec<f64>> = weighted
        .iter()
        .map(|c| {
            let mut s = Vec::with_capacity(n + 1);
            s.push(0.0);
            let mut acc = 0.0;
            for v in c {
                acc += v * v;
                s.push(acc);
            }
            s
        })
        .collect();
    (0..=(n - len) / hop).map(|i| sums.iter().map(|s| (s[i * hop + len] - s[i * hop]) / len as f64).sum()).collect()
}

fn lufs(ms: f64) -> f64 {
    -0.691 + 10.0 * ms.max(1e-20).log10()
}

/// Gated integrated loudness of 400 ms blocks (absolute gate -70 LUFS, relative gate 10 LU below).
fn integrated(momentary: &[f64]) -> Option<f64> {
    let above: Vec<f64> = momentary.iter().copied().filter(|&m| lufs(m) > -70.0).collect();
    if above.is_empty() {
        return None;
    }
    let gate = lufs(above.iter().sum::<f64>() / above.len() as f64) - 10.0;
    let kept: Vec<f64> = above.into_iter().filter(|&m| lufs(m) > gate).collect();
    (!kept.is_empty()).then(|| lufs(kept.iter().sum::<f64>() / kept.len() as f64))
}

/// Loudness range: 10th to 95th percentile of 3 s blocks, gated at -70 LUFS and 20 LU below their mean.
fn range(short: &[f64]) -> Option<f64> {
    let above: Vec<f64> = short.iter().copied().filter(|&m| lufs(m) > -70.0).collect();
    if above.len() < 2 {
        return None;
    }
    let gate = lufs(above.iter().sum::<f64>() / above.len() as f64) - 20.0;
    let mut kept: Vec<f64> = above.into_iter().map(lufs).filter(|&l| l > gate).collect();
    if kept.len() < 2 {
        return None;
    }
    kept.sort_by(f64::total_cmp);
    let at = |p: f64| kept[((p * (kept.len() - 1) as f64).round() as usize).min(kept.len() - 1)];
    Some(at(0.95) - at(0.10))
}

/// The highest peak between samples, read 4 times over with a 48-tap windowed sinc.
fn true_peak(x: &[f32], sample_peak: f32) -> f32 {
    const UP: usize = 4;
    const TAPS: usize = 48;
    let half = TAPS as isize / 2;
    let phases: Vec<Vec<f32>> = (1..UP)
        .map(|p| {
            let frac = p as f64 / UP as f64;
            (0..TAPS)
                .map(|k| {
                    let t = (k as isize - half + 1) as f64 - frac;
                    let sinc = if t.abs() < 1e-12 { 1.0 } else { (std::f64::consts::PI * t).sin() / (std::f64::consts::PI * t) };
                    let w = 0.5 + 0.5 * (std::f64::consts::PI * t / (half as f64 + 1.0)).cos();
                    (sinc * w) as f32
                })
                .collect()
        })
        .collect();
    let mut peak = sample_peak;
    // Only near loud samples can a peak between them be louder than what is already found.
    let near = sample_peak * 0.5;
    for i in 0..x.len().saturating_sub(1) {
        if x[i].abs() < near && x[i + 1].abs() < near {
            continue;
        }
        for phase in &phases {
            let mut acc = 0f32;
            for (k, w) in phase.iter().enumerate() {
                let idx = i as isize + k as isize - half + 1;
                if idx >= 0 && (idx as usize) < x.len() {
                    acc += w * x[idx as usize];
                }
            }
            peak = peak.max(acc.abs());
        }
    }
    peak
}

fn db(v: f64) -> f64 {
    20.0 * v.max(1e-10).log10()
}

/// The loudness of each stretch of `sound` between two of `edges` (in frames, going up), in LUFS; none where it is silent.
#[must_use]
pub fn stretches(sound: &Sound, edges: &[usize]) -> Vec<Option<f64>> {
    let [shelf, high_pass] = Biquad::k_weighting(sound.rate);
    let weigh = |c: &[f32]| high_pass.run(&shelf.run(c).iter().map(|&v| v as f32).collect::<Vec<_>>());
    let heard = [weigh(&sound.left), weigh(&sound.right)];
    edges
        .windows(2)
        .map(|w| {
            let (from, to) = (w[0].min(sound.left.len()), w[1].min(sound.left.len()));
            let power: f64 = heard.iter().map(|c| c[from..to].iter().map(|v| v * v).sum::<f64>()).sum::<f64>() / to.saturating_sub(from).max(1) as f64;
            Some(lufs(power)).filter(|l| *l > -70.0).map(|l| (l * 10.0).round() / 10.0)
        })
        .collect()
}

/// Below this a 20 ms stretch is silent (-66 dBFS: an MP3 of silence is not quite zero).
const SILENT: f32 = 0.0005;

/// Silences of half a second or more with sound on both sides.
fn gaps(channels: &[&[f32]], rate: f64) -> Vec<Span> {
    let step = ((0.02 * rate) as usize).max(1);
    let len = channels.first().map_or(0, |c| c.len());
    let mut out = Vec::new();
    let mut last_heard = None;
    for start in (0..len).step_by(step) {
        let end = (start + step).min(len);
        if channels.iter().all(|c| c[start..end].iter().all(|v| v.abs() < SILENT)) {
            continue;
        }
        if let Some(heard) = last_heard {
            let (from, to) = (heard as f64 / rate, start as f64 / rate);
            if to - from >= 0.5 {
                out.push(Span { from, to });
            }
        }
        last_heard = Some(end);
    }
    out
}

/// Measures `sound`.
#[must_use]
pub fn measure(sound: &Sound, mono_file: bool) -> Loudness {
    let rate = sound.rate;
    let channels: Vec<&[f32]> = if mono_file { vec![&sound.left] } else { vec![&sound.left, &sound.right] };
    let [shelf, high_pass] = Biquad::k_weighting(rate);
    let weighted: Vec<Vec<f64>> = channels.iter().map(|c| high_pass.run(&shelf.run(c).iter().map(|&v| v as f32).collect::<Vec<_>>())).collect();
    // A mono file is heard on both speakers: count it twice, as a stereo copy of it would be measured.
    let weighted = if mono_file { vec![weighted[0].clone(), weighted[0].clone()] } else { weighted };
    let momentary = blocks(&weighted, rate, 0.4, 0.1);
    let short = blocks(&weighted, rate, 3.0, 1.0);
    let integrated_lufs = integrated(&momentary);
    let range_lu = range(&short);
    let loudest = short.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1)).filter(|(_, m)| lufs(**m) > -70.0);
    let every = short.len().div_ceil(120).max(1);
    let timeline = short.iter().step_by(every).map(|&m| Some(lufs(m)).filter(|l| *l > -70.0).map(|l| (l * 10.0).round() / 10.0)).collect();

    let mut peak = 0f32;
    let (mut sum_sq, mut sum, mut n) = (0f64, 0f64, 0usize);
    for c in &channels {
        for &v in c.iter() {
            peak = peak.max(v.abs());
            sum_sq += f64::from(v) * f64::from(v);
            sum += f64::from(v);
            n += 1;
        }
    }
    let rms = (sum_sq / n.max(1) as f64).sqrt();
    let tp = channels.iter().map(|c| true_peak(c, peak)).fold(peak, f32::max);
    // Clipping: runs of 3+ samples at (or past) the loudest level the file reaches, when that is full scale.
    let mut clipped = Vec::new();
    let mut clipped_samples = 0;
    let full = peak >= 0.999;
    if full {
        let ceiling = peak * 0.9995;
        for c in &channels {
            let mut run = 0usize;
            for (i, &v) in c.iter().enumerate() {
                if v.abs() >= ceiling {
                    run += 1;
                } else {
                    if run >= 3 {
                        clipped_samples += run;
                        let t = i as f64 / rate;
                        clipped.push(Span { from: t - run as f64 / rate, to: t });
                    }
                    run = 0;
                }
            }
        }
        clipped.sort_by(|a, b| a.from.total_cmp(&b.from));
        let mut merged: Vec<Span> = Vec::new();
        for s in clipped {
            match merged.last_mut() {
                Some(m) if s.from - m.to < 0.5 => m.to = m.to.max(s.to),
                _ => merged.push(s),
            }
        }
        clipped = merged;
    }
    let round = |v: f64| (v * 10.0).round() / 10.0;
    Loudness {
        integrated_lufs: integrated_lufs.map(round),
        range_lu: range_lu.map(round),
        loudest_short_term_lufs: loudest.map(|(_, m)| round(lufs(*m))),
        loudest_at: loudest.map(|(i, _)| i as f64),
        sample_peak_dbfs: round(db(f64::from(peak))),
        true_peak_dbtp: round(db(f64::from(tp))),
        crest_db: round(db(f64::from(peak)) - db(rms)),
        clipped,
        clipped_samples,
        gaps: gaps(&channels, rate),
        dc_offset_percent: (sum / n.max(1) as f64 * 1000.0).round() / 10.0,
        timeline,
        timeline_every: every as u32,
    }
}

/// The stereo picture.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Stereo {
    /// 1 is mono, 0 unrelated, below 0 out of phase (parts cancel when played in mono).
    pub correlation: f64,
    /// Side to mid energy, in dB: around -20 or lower is nearly mono, -10 to -5 a wide mix, above 0 unusually wide.
    pub width_db: f64,
    /// Left louder than right, in dB.
    pub balance_db: f64,
    /// How much quieter it gets summed to mono, in dB.
    pub mono_loss_db: f64,
}

#[must_use]
pub fn stereo(sound: &Sound) -> Stereo {
    let (mut ll, mut rr, mut lr, mut mm, mut ss) = (0f64, 0f64, 0f64, 0f64, 0f64);
    for (&l, &r) in sound.left.iter().zip(&sound.right) {
        let (l, r) = (f64::from(l), f64::from(r));
        ll += l * l;
        rr += r * r;
        lr += l * r;
        let (m, s) = (0.5 * (l + r), 0.5 * (l - r));
        mm += m * m;
        ss += s * s;
    }
    let round = |v: f64| (v * 10.0).round() / 10.0;
    let correlation = if ll > 0.0 && rr > 0.0 { lr / (ll * rr).sqrt() } else { 1.0 };
    Stereo {
        correlation: (correlation * 100.0).round() / 100.0,
        width_db: round(10.0 * (ss.max(1e-20) / mm.max(1e-20)).log10()).max(-60.0),
        balance_db: round(10.0 * (ll.max(1e-20) / rr.max(1e-20)).log10()),
        mono_loss_db: round(10.0 * ((ll + rr).max(1e-20) / (2.0 * mm).max(1e-20)).log10()),
    }
}

/// Where the energy sits, from the long-term average spectrum.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Balance {
    /// Each band's share, in dB relative to the loudest band: sub (20-60 Hz), low (60-250), low mids (250-500), mids
    /// (500-2k), high mids (2k-6k), highs (6k-20k).
    pub bands: Vec<(String, f64)>,
    /// How fast the spectrum falls, in dB per octave from 100 Hz to 10 kHz: most finished mixes sit near -4.5; much
    /// steeper sounds dark or dull, much flatter bright or harsh.
    pub tilt_db_per_octave: f64,
    /// Narrow peaks that stand out of their neighbours (often heard as ringing, harshness or boom), in Hz and dB.
    pub peaks: Vec<(f64, f64)>,
    /// The highest frequency with real energy (a lower one than 16 kHz on a song suggests a low-quality source or a
    /// strong low-pass).
    pub top_hz: f64,
    /// Mains hum (50 or 60 Hz, with its harmonics standing out), when there is some.
    pub hum_hz: Option<f64>,
}

const BALANCE_BANDS: [(&str, f64, f64); 6] =
    [("sub", 20.0, 60.0), ("low", 60.0, 250.0), ("low mids", 250.0, 500.0), ("mids", 500.0, 2_000.0), ("high mids", 2_000.0, 6_000.0), ("highs", 6_000.0, 20_000.0)];

#[must_use]
pub fn balance(sound: &Sound) -> Balance {
    const N: usize = 8_192;
    let rate = sound.rate;
    let mut planner = RealFftPlanner::<f32>::new();
    let fft = planner.plan_fft_forward(N);
    let mut input = fft.make_input_vec();
    let mut out = fft.make_output_vec();
    let mut scratch = fft.make_scratch_vec();
    let window: Vec<f32> = (0..N).map(|i| (0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / N as f64).cos()) as f32).collect();
    let mut avg = vec![0f64; N / 2 + 1];
    let mut count = 0usize;
    let len = sound.left.len();
    // Half-overlapped windows, at most about 2,000 of them (a long file is sampled evenly).
    let total = if len >= N { (len - N) / (N / 2) + 1 } else { 0 };
    let stride = (total / 2_000).max(1);
    let mut w = 0;
    while w < total {
        let start = w * (N / 2);
        for i in 0..N {
            input[i] = 0.5 * (sound.left[start + i] + sound.right[start + i]) * window[i];
        }
        if fft.process_with_scratch(&mut input, &mut out, &mut scratch).is_ok() {
            for (a, c) in avg.iter_mut().zip(&out) {
                *a += f64::from(c.norm_sqr());
            }
            count += 1;
        }
        w += stride;
    }
    let bin_hz = rate / N as f64;
    let nyquist = rate / 2.0;
    let energy = |lo: f64, hi: f64| -> f64 {
        let (a, z) = ((lo / bin_hz).ceil() as usize, ((hi.min(nyquist) / bin_hz).floor() as usize).min(N / 2));
        if z <= a { 0.0 } else { avg[a..=z].iter().sum::<f64>() }
    };
    let raw: Vec<(String, f64)> = BALANCE_BANDS.iter().map(|(name, lo, hi)| ((*name).to_owned(), 10.0 * energy(*lo, *hi).max(1e-20).log10())).collect();
    let top = raw.iter().map(|(_, v)| *v).fold(f64::MIN, f64::max);
    let bands = raw.into_iter().map(|(n, v)| (n, ((v - top) * 10.0).round() / 10.0)).collect();
    if count == 0 {
        return Balance { bands, tilt_db_per_octave: 0.0, peaks: Vec::new(), top_hz: 0.0, hum_hz: None };
    }
    // Third-octave levels, for the tilt; twelfth-octave against a whole-octave smoothing, for the peaks.
    let level = |hz: f64, frac: f64| -> f64 {
        let (lo, hi) = (hz * 2f64.powf(-0.5 / frac), hz * 2f64.powf(0.5 / frac));
        let (a, z) = ((lo / bin_hz).floor() as usize, ((hi / bin_hz).ceil() as usize).min(N / 2));
        let n = (z.saturating_sub(a) + 1) as f64;
        10.0 * (avg[a.max(1)..=z.max(a.max(1))].iter().sum::<f64>() / n).max(1e-20).log10()
    };
    let points: Vec<(f64, f64)> = (0..=20).map(|i| 100.0 * 2f64.powf(i as f64 / 3.0)).filter(|&hz| hz <= nyquist * 0.95).map(|hz| (hz.log2(), level(hz, 3.0))).collect();
    let tilt = if points.len() > 2 {
        let n = points.len() as f64;
        let (mx, my) = (points.iter().map(|p| p.0).sum::<f64>() / n, points.iter().map(|p| p.1).sum::<f64>() / n);
        let num: f64 = points.iter().map(|p| (p.0 - mx) * (p.1 - my)).sum();
        let den: f64 = points.iter().map(|p| (p.0 - mx).powi(2)).sum();
        if den > 0.0 { num / den } else { 0.0 }
    } else {
        0.0
    };
    let mut peaks: Vec<(f64, f64)> = Vec::new();
    let mut hz = 80.0;
    let mut last: Option<(f64, f64)> = None;
    while hz < (12_000f64).min(nyquist * 0.9) {
        let rise = level(hz, 24.0) - level(hz, 1.0);
        if rise > 6.0 {
            match last {
                Some((h, r)) if hz / h < 1.06 => {
                    if rise > r {
                        last = Some((hz, rise));
                    }
                }
                Some(p) => {
                    peaks.push(p);
                    last = Some((hz, rise));
                }
                None => last = Some((hz, rise)),
            }
        }
        hz *= 2f64.powf(1.0 / 48.0);
    }
    peaks.extend(last);
    peaks.sort_by(|a, b| b.1.total_cmp(&a.1));
    peaks.truncate(5);
    let peaks = peaks.into_iter().map(|(h, r)| ((h / 10.0).round() * 10.0, (r * 10.0).round() / 10.0)).collect();
    // The top: the highest third-octave still within 60 dB of the loudest.
    let loudest = (1..N / 2).map(|k| avg[k]).fold(0f64, f64::max);
    let top_hz = (1..N / 2).rev().find(|&k| avg[k] > loudest * 1e-7).map_or(0.0, |k| (k as f64 * bin_hz / 100.0).round() * 100.0);
    // Hum: the mains frequency and two of its harmonics each well above a half-octave around them.
    let narrow = |hz: f64| -> f64 {
        let k = (hz / bin_hz).round() as usize;
        let near: f64 = (k.saturating_sub(1)..=k + 1).map(|i| avg[i.min(N / 2)]).fold(0.0, f64::max);
        let (a, z) = (((hz * 2f64.powf(-0.25)) / bin_hz) as usize, (((hz * 2f64.powf(0.25)) / bin_hz) as usize).min(N / 2));
        let mut around: Vec<f64> = avg[a.max(1)..=z].to_vec();
        around.sort_by(f64::total_cmp);
        10.0 * (near / around[around.len() / 2].max(1e-20)).log10()
    };
    let hum_hz = [50.0, 60.0].into_iter().find(|&mains| [1.0, 2.0, 3.0].iter().filter(|&&h| narrow(mains * h) > 10.0).count() >= 2);
    Balance { bands, tilt_db_per_octave: (tilt * 10.0).round() / 10.0, peaks, top_hz, hum_hz }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hear::frames::tests::tone;

    fn stereo_of(x: Vec<f32>, rate: f64) -> Sound {
        Sound { rate, left: x.clone(), right: x }
    }

    #[test]
    fn a_minus_20_dbfs_tone_reads_about_minus_20_lufs() {
        // EBU Tech 3341: a 1 kHz sine at -20 dBFS on both channels is -20 LUFS (the K-weighting adds about 0.7 dB
        // at 1 kHz; -0.691 takes it back).
        let s = stereo_of(tone(&[997.0], 10.0, 48_000.0, 0.1), 48_000.0);
        let l = measure(&s, false);
        let i = l.integrated_lufs.unwrap();
        assert!((i - (-20.0)).abs() < 0.3, "{i}");
        assert!((l.sample_peak_dbfs - (-20.0)).abs() < 0.1);
        assert!(l.clipped.is_empty());
        assert!(l.range_lu.unwrap() < 0.5);
        assert!((l.crest_db - 3.0).abs() < 0.2, "{}", l.crest_db);
    }

    #[test]
    fn clipping_is_found_where_it_happens() {
        let mut x = tone(&[200.0], 4.0, 44_100.0, 0.5);
        for v in &mut x[88_200..92_610] {
            *v = (*v * 4.0).clamp(-1.0, 1.0);
        }
        let l = measure(&stereo_of(x, 44_100.0), false);
        assert_eq!(l.clipped.len(), 1, "{:?}", l.clipped);
        assert!((l.clipped[0].from - 2.0).abs() < 0.05);
        assert!(l.clipped_samples > 100);
        assert!(l.sample_peak_dbfs > -0.1);
    }

    #[test]
    fn a_sound_out_of_phase_says_it_cancels_in_mono() {
        let x = tone(&[300.0], 1.0, 44_100.0, 0.3);
        let s = Sound { rate: 44_100.0, left: x.clone(), right: x.iter().map(|v| -v).collect() };
        let st = stereo(&s);
        assert!(st.correlation < -0.9);
        assert!(st.mono_loss_db > 20.0);
        let st = stereo(&stereo_of(x, 44_100.0));
        assert!(st.correlation > 0.99 && st.width_db <= -59.0 && st.balance_db.abs() < 0.1);
    }

    #[test]
    fn a_ringing_peak_stands_out_of_the_balance() {
        // Noise with a strong tone at 3.15 kHz in it.
        let mut seed = 1u32;
        let mut noise = || {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 8) as f32 / (1u32 << 24) as f32 - 0.5
        };
        let ring = tone(&[3_150.0], 5.0, 44_100.0, 0.2);
        let x: Vec<f32> = ring.iter().map(|r| r + 0.1 * noise()).collect();
        let b = balance(&stereo_of(x, 44_100.0));
        assert!(b.peaks.iter().any(|(hz, _)| (hz - 3_150.0).abs() < 150.0), "{:?}", b.peaks);
        assert!(b.top_hz > 15_000.0);
        assert!(b.hum_hz.is_none());
    }

    #[test]
    fn hears_mains_hum() {
        let mut seed = 3u32;
        let x: Vec<f32> = crate::hear::frames::tests::tone(&[60.0, 120.0, 180.0], 4.0, 44_100.0, 0.05)
            .into_iter()
            .map(|h| {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                h + 0.02 * ((seed >> 8) as f32 / (1u32 << 24) as f32 - 0.5)
            })
            .collect();
        assert_eq!(balance(&stereo_of(x, 44_100.0)).hum_hz, Some(60.0));
    }
}
