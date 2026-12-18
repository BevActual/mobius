//! Tempo and beats: the onset strength (how much louder the bands got, frame to frame) autocorrelated over 40 to
//! 220 BPM with a preference for tempos near 120 (Ellis, "Beat Tracking by Dynamic Programming", 2007), then beats
//! placed by dynamic programming so each lands on an onset and the next comes about one beat later.

use serde::Serialize;

use super::frames::{Frames, hop_seconds};

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Rhythm {
    /// Beats per minute (None when there is no steady beat to count).
    pub bpm: Option<f64>,
    /// How clear the beat is, 0 to 1: under about 0.2 there is no steady pulse (speech, ambient, rubato).
    pub confidence: f64,
    /// Another tempo that also fits (usually half or double).
    pub alternative_bpm: Option<f64>,
    /// Beats in a bar, as heard: 4 (or 2) unless 3 fits clearly better.
    pub beats_per_bar: u8,
    /// Every beat, in seconds.
    pub beats: Vec<f64>,
    /// Where the first downbeat (beat one of a bar) is, in seconds.
    pub first_downbeat: Option<f64>,
    /// How much the time between beats wanders, in percent: under 1 is machine steady (a click or a sequencer); over
    /// 4 is played freely or drifting.
    pub drift_percent: Option<f64>,
}

/// The onset strength with its slow trend taken out, scaled to unit size, and how strong it was before scaling (dB
/// of rise per frame, on average): a steady sound has next to none, and no beat however regular its ripples.
fn envelope(frames: &Frames) -> (Vec<f64>, f64) {
    let spiky: Vec<f64> = frames.flux.iter().map(|&v| f64::from(v)).collect();
    let n = spiky.len();
    // Smoothed with a small Gaussian (about 30 ms), so an onset that falls between two frames counts at both lags
    // either side of a beat that is not a whole number of frames long.
    let kernel = [0.06, 0.24, 0.4, 0.24, 0.06];
    let raw: Vec<f64> = (0..n).map(|i| kernel.iter().enumerate().map(|(k, w)| w * spiky.get((i + k).wrapping_sub(2)).copied().unwrap_or(0.0)).sum()).collect();
    if n == 0 {
        return (raw, 0.0);
    }
    // Take away a running mean over about a second, keep what pokes above it.
    let w = (1.0 / hop_seconds()) as usize;
    let mut sums = vec![0f64; n + 1];
    for i in 0..n {
        sums[i + 1] = sums[i] + raw[i];
    }
    let mut out: Vec<f64> = (0..n)
        .map(|i| {
            let (a, z) = (i.saturating_sub(w / 2), (i + w / 2).min(n));
            (raw[i] - (sums[z] - sums[a]) / (z - a) as f64).max(0.0)
        })
        .collect();
    let strength = out.iter().sum::<f64>() / n as f64;
    let sd = (out.iter().map(|v| v * v).sum::<f64>() / n as f64).sqrt();
    if sd > 0.0 {
        for v in &mut out {
            *v /= sd;
        }
    }
    (out, strength)
}

/// Less onset than this (dB of rise per frame, on average) is no beat at all.
const WEAKEST: f64 = 0.5;

/// Each lag's correlation, averaged over the frames it covers (so long lags are not penalised for overlapping less).
fn autocorrelation(o: &[f64], max_lag: usize) -> Vec<f64> {
    (0..=max_lag.min(o.len().saturating_sub(1))).map(|lag| o.iter().zip(&o[lag..]).map(|(a, b)| a * b).sum::<f64>() / (o.len() - lag) as f64).collect()
}

/// Finds the tempo and beats.
#[must_use]
pub fn find(frames: &Frames) -> Rhythm {
    let none = Rhythm { bpm: None, confidence: 0.0, alternative_bpm: None, beats_per_bar: 4, beats: Vec::new(), first_downbeat: None, drift_percent: None };
    let (o, strength) = envelope(frames);
    let fps = 1.0 / hop_seconds();
    if o.len() < (fps * 4.0) as usize || strength < WEAKEST {
        return none;
    }
    let lag_of = |bpm: f64| 60.0 * fps / bpm;
    let (min_lag, max_lag) = (lag_of(220.0).floor() as usize, lag_of(40.0).ceil() as usize);
    let ac = autocorrelation(&o, max_lag * 4);
    if ac.is_empty() || ac[0] <= 0.0 {
        return none;
    }
    // Each lag's score: itself plus its double and half (a real beat repeats), weighted toward 120 BPM.
    let at = |lag: f64| -> f64 {
        let i = lag.floor() as usize;
        if i + 1 >= ac.len() {
            return 0.0;
        }
        let f = lag - i as f64;
        ac[i] * (1.0 - f) + ac[i + 1] * f
    };
    let mut scored: Vec<(f64, f64)> = (min_lag..=max_lag.min(ac.len() - 1))
        .map(|lag| {
            let l = lag as f64;
            let comb = at(l) + 0.5 * at(2.0 * l);
            let bpm = 60.0 * fps / l;
            let weight = (-0.5 * ((bpm / 120.0).log2() / 1.0).powi(2)).exp();
            (l, comb * weight)
        })
        .collect();
    scored.sort_by(|a, b| b.1.total_cmp(&a.1));
    let Some(&(best_lag, _)) = scored.first() else { return none };
    // Refine between lags.
    let refine = |lag: f64| -> f64 {
        let i = lag as usize;
        if i == 0 || i + 1 >= ac.len() {
            return lag;
        }
        let (a, b, c) = (ac[i - 1], ac[i], ac[i + 1]);
        let d = 0.5 * (a - c) / (a - 2.0 * b + c);
        if d.is_finite() { lag + d.clamp(-0.5, 0.5) } else { lag }
    };
    let lag = refine(best_lag);
    // Confidence: how far this lag's correlation stands above the typical one.
    let mean = ac[min_lag..ac.len().min(max_lag + 1)].iter().sum::<f64>() / (ac.len().min(max_lag + 1) - min_lag) as f64;
    let confidence = ((at(lag) - mean) / ac[0]).clamp(0.0, 1.0) * 2.5;
    let confidence = (confidence.min(1.0) * 100.0).round() / 100.0;
    let bpm = 60.0 * fps / lag;
    let alternative = scored.iter().skip(1).find(|(l, _)| (l / best_lag - 1.0).abs() > 0.15).map(|(l, _)| (60.0 * fps / refine(*l) * 10.0).round() / 10.0);
    if confidence < 0.1 {
        return Rhythm { confidence, ..none };
    }
    let beats_frames = track(&o, lag);
    // Each beat moved to its onset's peak, between frames.
    let beats: Vec<f64> = beats_frames
        .iter()
        .map(|&f| {
            let peak = (f.saturating_sub(2)..(f + 3).min(o.len())).max_by(|&a, &b| o[a].total_cmp(&o[b])).unwrap_or(f);
            let d = if peak > 0 && peak + 1 < o.len() {
                let (a, b, c) = (o[peak - 1], o[peak], o[peak + 1]);
                let d = 0.5 * (a - c) / (a - 2.0 * b + c);
                if d.is_finite() { d.clamp(-0.5, 0.5) } else { 0.0 }
            } else {
                0.0
            };
            (((peak as f64 + d) * hop_seconds() + super::frames::ONSET) * 1000.0).round() / 1000.0
        })
        .collect();
    // Drift: how much the tempo over two bars (8 beats) moves, not each beat's jitter.
    let drift = (beats.len() > 16).then(|| {
        let spans: Vec<f64> = beats.windows(9).map(|w| (w[8] - w[0]) / 8.0).collect();
        let m = spans.iter().sum::<f64>() / spans.len() as f64;
        let sd = (spans.iter().map(|g| (g - m).powi(2)).sum::<f64>() / spans.len() as f64).sqrt();
        (sd / m * 1000.0).round() / 10.0
    });
    // Three or four to a bar: whether the beats' strengths repeat every three (accents on one of three) better than
    // every two or four.
    // A beat's weight: how loud it gets, overall and in the lows (kick and bass mark beat one), in dB.
    let weight = |f: usize| -> f64 {
        (f.saturating_sub(1)..(f + 4).min(frames.len()))
            .map(|i| f64::from(frames.level[i]) + frames.bands[i][..12].iter().map(|&v| f64::from(v)).sum::<f64>() / 12.0)
            .fold(f64::MIN, f64::max)
    };
    let strengths: Vec<f64> = beats_frames.iter().map(|&f| weight(f)).collect();
    let beats_per_bar = {
        let m = strengths.iter().sum::<f64>() / strengths.len().max(1) as f64;
        let d: Vec<f64> = strengths.iter().map(|s| s - m).collect();
        let r = |lag: usize| if d.len() > lag * 3 { d.iter().zip(&d[lag..]).map(|(a, b)| a * b).sum::<f64>() / (d.len() - lag) as f64 } else { 0.0 };
        let (two, three, four) = (r(2), r(3), r(4));
        if three > 0.0 && two < 0.0 && four < 0.0 && three > 0.2 * d.iter().map(|v| v * v).sum::<f64>() / d.len().max(1) as f64 { 3 } else { 4 }
    };
    // The downbeat: of the bar's possible phases, the one whose beats are strongest (bass and onsets land on one).
    let bar = usize::from(beats_per_bar);
    let first_downbeat = (beats_frames.len() >= bar * 2).then(|| {
        let strength = |f: usize| -> f64 { weight(f) + 2.0 * o.get(f).copied().unwrap_or(0.0) };
        let best = (0..bar).max_by(|&a, &b| {
            let sa: f64 = beats_frames.iter().skip(a).step_by(bar).map(|&f| strength(f)).sum::<f64>() / beats_frames.iter().skip(a).step_by(bar).count().max(1) as f64;
            let sb: f64 = beats_frames.iter().skip(b).step_by(bar).map(|&f| strength(f)).sum::<f64>() / beats_frames.iter().skip(b).step_by(bar).count().max(1) as f64;
            sa.total_cmp(&sb)
        });
        beats[best.unwrap_or(0)]
    });
    Rhythm { bpm: Some((bpm * 10.0).round() / 10.0), confidence, alternative_bpm: alternative, beats_per_bar, beats, first_downbeat, drift_percent: drift }
}

/// Beats by dynamic programming: each frame's best score is its onset plus the best earlier beat about one period
/// back, less a penalty for how far that gap is from the period.
fn track(o: &[f64], period: f64) -> Vec<usize> {
    let n = o.len();
    let tightness = 100.0;
    let mut score = o.to_vec();
    let mut back = vec![usize::MAX; n];
    let (lo, hi) = ((period / 2.0).round() as usize, (period * 2.0).round() as usize);
    for t in 0..n {
        let mut best = f64::MIN;
        let mut from = usize::MAX;
        for gap in lo.max(1)..=hi {
            if gap > t {
                break;
            }
            let p = t - gap;
            let penalty = -tightness * ((gap as f64 / period).ln()).powi(2);
            let s = score[p] + penalty;
            if s > best {
                best = s;
                from = p;
            }
        }
        if from != usize::MAX && best > 0.0 {
            score[t] = o[t] + best;
            back[t] = from;
        }
    }
    // Start from the best-scoring frame in the last period and walk back.
    let last = n.saturating_sub(period.round() as usize);
    let mut t = (last..n).max_by(|&a, &b| score[a].total_cmp(&score[b])).unwrap_or(0);
    let mut beats = vec![t];
    while back[t] != usize::MAX {
        t = back[t];
        beats.push(t);
    }
    beats.reverse();
    beats
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::hear::frames::{RATE, read};

    /// Clicks (short noise bursts) at `bpm`, with every `accent`th louder, for `seconds`.
    pub fn clicks(bpm: f64, seconds: f64, accent: usize) -> Vec<f32> {
        let n = (seconds * RATE) as usize;
        let mut x = vec![0f32; n];
        let every = 60.0 / bpm * RATE;
        let mut seed = 7u32;
        let mut k = 0;
        loop {
            let at = (k as f64 * every) as usize;
            if at >= n {
                break;
            }
            let amp = if k % accent == 0 { 0.9 } else { 0.4 };
            for i in 0..600.min(n - at) {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let noise = (seed >> 8) as f32 / (1u32 << 24) as f32 - 0.5;
                x[at + i] = noise * amp * (-(i as f32) / 120.0).exp();
            }
            k += 1;
        }
        x
    }

    #[test]
    fn counts_a_click_track() {
        for bpm in [96.0, 120.0, 140.0] {
            let r = find(&read(&clicks(bpm, 20.0, 4)));
            let got = r.bpm.unwrap();
            assert!((got - bpm).abs() < 1.5, "{bpm}: {got}");
            assert!(r.confidence > 0.3, "{}", r.confidence);
            assert!(r.drift_percent.unwrap() < 2.0, "{:?}", r.drift_percent);
            let expected = (20.0 * bpm / 60.0) as usize;
            assert!((r.beats.len() as i64 - expected as i64).abs() <= 3, "{} beats", r.beats.len());
        }
    }

    #[test]
    fn finds_the_downbeat_and_three_to_a_bar() {
        let r = find(&read(&clicks(120.0, 20.0, 4)));
        let d = r.first_downbeat.unwrap();
        // Accents every 2 seconds from 0.
        assert!((d / 2.0 - (d / 2.0).round()).abs() < 0.05, "{d}");
        let waltz = find(&read(&clicks(150.0, 20.0, 3)));
        assert_eq!(waltz.beats_per_bar, 3, "{waltz:?}");
    }

    #[test]
    fn a_steady_tone_has_no_beat() {
        let x = crate::hear::frames::tests::tone(&[220.0], 10.0, RATE, 0.3);
        let r = find(&read(&x));
        assert!(r.bpm.is_none() || r.confidence < 0.2, "{r:?}");
    }
}
