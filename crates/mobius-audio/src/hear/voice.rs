//! A voice beyond its words: how much of the time someone speaks, their pauses, how fast (syllables a second), how
//! high and how much their pitch moves (flat or lively), whether phrases end rising or falling, and how clean the
//! recording is. For singing, how close each held note is to the pitch it aims at. The pitch comes from Music's
//! single-voice tracker (YIN, `pitch.rs`), so it is clearest on one voice or a vocal stem.

use serde::Serialize;

use super::frames::{Frames, hop_seconds};
use super::loudness::Span;
use crate::wav::Sound;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Voice {
    /// How much of the time someone is speaking or singing, in percent.
    pub active_percent: f64,
    /// Silences of 0.7 s or longer between sounds (at most 20, longest first in `longest_pause`).
    pub pauses: Vec<Span>,
    pub longest_pause: Option<f64>,
    /// Syllables a second while speaking: conversational English is about 4 to 5; under 3.5 is slow, over 6 fast.
    pub syllables_per_second: Option<f64>,
    /// The voice's typical pitch, and the low and high it moves between (10th and 90th percentile), in Hz and note.
    pub pitch_hz: Option<f64>,
    pub pitch_note: Option<String>,
    pub pitch_low_hz: Option<f64>,
    pub pitch_high_hz: Option<f64>,
    /// How far the pitch moves, in semitones (90th less 10th percentile): under 4 sounds flat or monotone; 5 to 9 is
    /// engaged speech; over 10 animated.
    pub pitch_range_semitones: Option<f64>,
    /// Of the phrases long enough to tell, how many end rising (questions, uncertainty, uptalk) and falling.
    pub phrases_rising: usize,
    pub phrases_falling: usize,
    /// How much the level moves while speaking, in dB (standard deviation).
    pub level_spread_db: Option<f64>,
    /// The background between sounds, in dBFS, and how far above it the voice is, in dB (under 15 is noisy).
    pub noise_floor_dbfs: f64,
    pub signal_to_noise_db: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct OffNote {
    pub at: f64,
    pub seconds: f64,
    /// The note it aims at.
    pub note: String,
    /// Sharp (above) or flat (below) by this many cents.
    pub cents: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Tuning {
    /// Held notes found.
    pub notes: usize,
    /// How far from their pitches they are on average, in cents (under 15 is tight, over 30 noticeably off).
    pub average_cents_off: f64,
    /// Held notes 25 cents or more off, the worst first (at most 12).
    pub off: Vec<OffNote>,
    /// The lowest and highest notes held.
    pub lowest: Option<String>,
    pub highest: Option<String>,
}

pub fn note_name(midi: f64) -> String {
    let m = midi.round() as i64;
    format!("{}{}", super::harmony::NAMES[m.rem_euclid(12) as usize], m.div_euclid(12) - 1)
}

/// Whether each frame has someone speaking or playing, from its level against the background.
fn active(frames: &Frames) -> (Vec<bool>, f64) {
    let mut sorted: Vec<f32> = frames.level.clone();
    sorted.sort_by(f32::total_cmp);
    let floor = f64::from(sorted.get(sorted.len() / 10).copied().unwrap_or(-100.0)).max(-100.0);
    let loud = f64::from(sorted.get(sorted.len() * 95 / 100).copied().unwrap_or(-100.0));
    // Over the background by 12 dB, but never so high that steady music counts as gaps, nor so low that a quiet
    // room's hum counts as speech.
    let gate = (floor + 12.0).min(loud - 15.0).max(loud - 35.0).max(-60.0);
    (frames.level.iter().map(|&l| f64::from(l) > gate).collect(), floor)
}

/// Fills gaps shorter than `frames` in a run of activity.
fn bridge(on: &mut [bool], frames: usize) {
    let mut last_on: Option<usize> = None;
    for i in 0..on.len() {
        if on[i] {
            if let Some(l) = last_on
                && i - l > 1
                && i - l <= frames
            {
                for v in &mut on[l + 1..i] {
                    *v = true;
                }
            }
            last_on = Some(i);
        }
    }
}

#[must_use]
pub fn measure(frames: &Frames, sound: &Sound) -> Voice {
    let hop = hop_seconds();
    let (mut on, floor) = active(frames);
    let raw = on.clone();
    bridge(&mut on, (0.25 / hop) as usize);
    let n = on.len().max(1);
    let active_frames = on.iter().filter(|&&a| a).count();
    // Pauses: inactive runs of 0.7 s or more, between active ones.
    let mut pauses = Vec::new();
    let first = on.iter().position(|&a| a);
    let last = on.iter().rposition(|&a| a);
    if let (Some(first), Some(last)) = (first, last) {
        let mut i = first;
        while i < last {
            if !on[i] {
                let start = i;
                while i < last && !on[i] {
                    i += 1;
                }
                let secs = (i - start) as f64 * hop;
                if secs >= 0.7 {
                    pauses.push(Span { from: (Frames::time_of(start as f64) * 10.0).round() / 10.0, to: (Frames::time_of(i as f64) * 10.0).round() / 10.0 });
                }
            }
            i += 1;
        }
    }
    let longest_pause = pauses.iter().map(|p| p.to - p.from).fold(None, |m: Option<f64>, v| Some(m.map_or(v, |m| m.max(v))));
    pauses.truncate(20);
    // Syllables: peaks of the smoothed level at least 3 dB above the dip before them, at least 100 ms apart.
    let smooth: Vec<f64> = (0..frames.len()).map(|i| (i.saturating_sub(1)..(i + 2).min(frames.len())).map(|j| f64::from(frames.level[j])).sum::<f64>() / ((i + 2).min(frames.len()) - i.saturating_sub(1)) as f64).collect();
    let mut syllables = 0usize;
    let mut dip = f64::MAX;
    let mut last_peak: Option<usize> = None;
    for i in 1..smooth.len().saturating_sub(1) {
        dip = dip.min(smooth[i]);
        if raw[i] && smooth[i] >= smooth[i - 1] && smooth[i] > smooth[i + 1] && smooth[i] - dip >= 3.0 && last_peak.is_none_or(|p| (i - p) as f64 * hop >= 0.1) {
            syllables += 1;
            last_peak = Some(i);
            dip = smooth[i];
        }
    }
    let active_secs = active_frames as f64 * hop;
    let syllables_per_second = (active_secs >= 2.0).then(|| (syllables as f64 / active_secs * 10.0).round() / 10.0);
    // Pitch.
    let (curve, _) = crate::pitch::track(sound);
    let voiced: Vec<f64> = curve.iter().flatten().map(|&m| f64::from(m)).collect();
    let pct = |v: &[f64], p: f64| -> Option<f64> {
        if v.is_empty() {
            return None;
        }
        let mut s = v.to_vec();
        s.sort_by(f64::total_cmp);
        Some(s[((p * (s.len() - 1) as f64).round() as usize).min(s.len() - 1)])
    };
    let hz = |m: f64| (440.0 * 2f64.powf((m - 69.0) / 12.0)).round();
    let enough = voiced.len() as f64 * crate::pitch::HOP_SECONDS >= 1.0;
    let (median, low, high) = if enough { (pct(&voiced, 0.5), pct(&voiced, 0.1), pct(&voiced, 0.9)) } else { (None, None, None) };
    // Phrase endings: each active run of 0.8 s or more, its last 300 ms of pitch against its own middle.
    let (mut rising, mut falling) = (0, 0);
    let mut i = 0;
    while i < on.len() {
        if on[i] {
            let start = i;
            while i < on.len() && on[i] {
                i += 1;
            }
            let (a, z) = (Frames::time_of(start as f64), Frames::time_of(i as f64));
            if z - a >= 0.8 {
                let at = |t: f64| (t / crate::pitch::HOP_SECONDS) as usize;
                let run: Vec<f64> = curve.get(at(a)..at(z).min(curve.len())).unwrap_or(&[]).iter().flatten().map(|&m| f64::from(m)).collect();
                let tail: Vec<f64> = curve.get(at((z - 0.3).max(a))..at(z).min(curve.len())).unwrap_or(&[]).iter().flatten().map(|&m| f64::from(m)).collect();
                if run.len() >= 20 && tail.len() >= 5 {
                    let (mid, end) = (pct(&run, 0.5).unwrap_or(0.0), tail.iter().sum::<f64>() / tail.len() as f64);
                    if end - mid >= 1.5 {
                        rising += 1;
                    } else if mid - end >= 1.5 {
                        falling += 1;
                    }
                }
            }
        } else {
            i += 1;
        }
    }
    let active_levels: Vec<f64> = frames.level.iter().zip(&raw).filter(|(_, a)| **a).map(|(l, _)| f64::from(*l)).collect();
    let level_spread_db = (active_levels.len() > 10).then(|| {
        let m = active_levels.iter().sum::<f64>() / active_levels.len() as f64;
        ((active_levels.iter().map(|v| (v - m).powi(2)).sum::<f64>() / active_levels.len() as f64).sqrt() * 10.0).round() / 10.0
    });
    let signal = pct(&active_levels, 0.5);
    Voice {
        active_percent: (active_frames as f64 / n as f64 * 1000.0).round() / 10.0,
        pauses,
        longest_pause: longest_pause.map(|v| (v * 10.0).round() / 10.0),
        syllables_per_second,
        pitch_hz: median.map(hz),
        pitch_note: median.map(note_name),
        pitch_low_hz: low.map(hz),
        pitch_high_hz: high.map(hz),
        pitch_range_semitones: low.zip(high).map(|(l, h)| ((h - l) * 10.0).round() / 10.0),
        phrases_rising: rising,
        phrases_falling: falling,
        level_spread_db,
        noise_floor_dbfs: (floor * 10.0).round() / 10.0,
        signal_to_noise_db: signal.map(|s| ((s - floor) * 10.0).round() / 10.0),
    }
}

/// How much of the sound (60 Hz to 4 kHz) in a held note's middle is that note and its overtones, 0 to 1. One voice is
/// nearly all its own; with chords or a second instrument under it, much of it is theirs.
fn share_of(sound: &Sound, note: &crate::pitch::PitchNote) -> f64 {
    let rate = f64::from(sound.rate);
    let n = ((rate * 0.12) as usize).next_power_of_two();
    let start = (((note.start + note.end) / 2.0 * rate) as usize).saturating_sub(n / 2);
    let mut planner = realfft::RealFftPlanner::<f64>::new();
    let fft = planner.plan_fft_forward(n);
    let (mut input, mut spectrum) = (fft.make_input_vec(), fft.make_output_vec());
    for (i, v) in input.iter_mut().enumerate() {
        let at = |side: &[f32]| f64::from(side.get(start + i).copied().unwrap_or(0.0));
        *v = (at(&sound.left) + at(&sound.right)) * (0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / n as f64).cos());
    }
    if fft.process(&mut input, &mut spectrum).is_err() {
        return 0.0;
    }
    let hz = 440.0 * 2f64.powf((f64::from(note.pitch) - 69.0) / 12.0);
    let bin = rate / n as f64;
    let power: Vec<f64> = spectrum.iter().map(|c| c.norm_sqr()).collect();
    let (lo, hi) = ((60.0 / bin).ceil() as usize, ((2_500.0 / bin) as usize).min(power.len().saturating_sub(2)));
    let floor = power.get(lo..=hi).map_or(0.0, |p| p.iter().copied().fold(0.0, f64::max)) * 1e-4;
    let (mut own, mut all) = (0.0, 0.0);
    for k in lo..=hi {
        if power[k] <= floor || power[k] <= power[k - 1] || power[k] < power[k + 1] {
            continue;
        }
        let f = k as f64 * bin;
        let over = (f / hz).round().max(1.0);
        // The fourth root of its power, so a chord under a loud voice still counts.
        let e = power[k].sqrt().sqrt();
        all += e;
        if (f - over * hz).abs() <= (0.025 * f).max(1.5 * bin).min(0.2 * hz) {
            own += e;
        }
    }
    if all > 0.0 { own / all } else { 0.0 }
}

/// How in tune the held notes of the main voice are, against the music's own tuning (`tuning_cents` from A = 440).
#[must_use]
pub fn tuning(sound: &Sound, tuning_cents: f64) -> Option<Tuning> {
    let a = crate::pitch::analyze(sound);
    // Only for one voice (or a stem): in a full mix most sounding moments have no single pitch the tracker trusts.
    let (_, levels) = crate::pitch::track(sound);
    let sounding = levels.iter().filter(|&&l| l > -45.0).count();
    let voiced = a.curve.iter().zip(&levels).filter(|(c, l)| c.is_some() && **l > -45.0).count();
    if sounding == 0 || (voiced as f64) < 0.6 * sounding as f64 {
        return None;
    }
    // Below E2 is bass, not a voice to tune.
    let held: Vec<&crate::pitch::PitchNote> = a.notes.iter().filter(|n| n.end - n.start >= 0.15 && n.pitch >= 40.0).collect();
    if held.len() < 3 {
        return None;
    }
    // In a mix the tracker follows whatever is loudest, often the bass, or jumps between notes sounding together: what
    // it reads there is no one's singing. A line that sits under C3, or that shares its moments with others, is left out.
    let middle = |mut v: Vec<f64>| {
        v.sort_by(f64::total_cmp);
        v[v.len() / 2]
    };
    if middle(held.iter().map(|n| f64::from(n.pitch)).collect()) < 48.0 || middle(held.iter().map(|n| share_of(sound, n)).collect()) < 0.62 {
        return None;
    }
    let shift = tuning_cents / 100.0;
    let mut off: Vec<OffNote> = Vec::new();
    let mut total = 0.0;
    for n in &held {
        let p = f64::from(n.pitch) - shift;
        let cents = (p - p.round()) * 100.0;
        total += cents.abs();
        if cents.abs() >= 25.0 {
            off.push(OffNote { at: (n.start * 100.0).round() / 100.0, seconds: ((n.end - n.start) * 100.0).round() / 100.0, note: note_name(p), cents: cents.round() });
        }
    }
    off.sort_by(|a, b| b.cents.abs().total_cmp(&a.cents.abs()));
    off.truncate(12);
    off.sort_by(|a, b| a.at.total_cmp(&b.at));
    let lowest = held.iter().map(|n| f64::from(n.pitch) - shift).fold(f64::MAX, f64::min);
    let highest = held.iter().map(|n| f64::from(n.pitch) - shift).fold(f64::MIN, f64::max);
    Some(Tuning { notes: held.len(), average_cents_off: (total / held.len() as f64).round(), off, lowest: Some(note_name(lowest)), highest: Some(note_name(highest)) })
}

/// Speech, music or both: speech's loudness rises and falls 3 to 8 times a second, with gaps; music's mostly
/// doesn't, and it has a steady beat or held pitches.
#[must_use]
pub fn kind(frames: &Frames, beat_confidence: f64) -> &'static str {
    let n = frames.len();
    if n < 64 {
        return "unsure";
    }
    let env: Vec<f64> = frames.level.iter().map(|&l| 10f64.powf(f64::from(l) / 20.0)).collect();
    let mean = env.iter().sum::<f64>() / n as f64;
    // The envelope's spectrum, by a plain DFT at a few rates (cheap: a dozen frequencies).
    let fps = 1.0 / hop_seconds();
    let power = |hz: f64| -> f64 {
        let w = 2.0 * std::f64::consts::PI * hz / fps;
        let (mut re, mut im) = (0.0, 0.0);
        for (i, v) in env.iter().enumerate() {
            re += (v - mean) * (w * i as f64).cos();
            im -= (v - mean) * (w * i as f64).sin();
        }
        re * re + im * im
    };
    let syllabic: f64 = [3.0, 4.0, 5.0, 6.0, 7.0].iter().map(|&h| power(h)).sum();
    let other: f64 = [0.5, 1.0, 1.5, 10.0, 12.0, 15.0].iter().map(|&h| power(h)).sum();
    let ratio = syllabic / (syllabic + other).max(1e-20);
    let (on, _) = active(frames);
    let gaps = on.iter().filter(|a| !**a).count() as f64 / n as f64;
    if ratio > 0.3 && beat_confidence < 0.35 && gaps > 0.08 {
        "speech"
    } else if beat_confidence >= 0.35 || gaps < 0.05 {
        "music"
    } else {
        "unsure"
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hear::frames::{RATE, read};

    /// A speech-like sound: a voice at `hz` gliding, in syllables 5 a second, in phrases with gaps, the last of each
    /// phrase rising when `rising`.
    pub fn talk(hz: f64, seconds: f64, rising: bool) -> Vec<f32> {
        let n = (seconds * RATE) as usize;
        let mut phase = 0f64;
        (0..n)
            .map(|i| {
                let t = i as f64 / RATE;
                let in_phrase = t % 3.0;
                if in_phrase > 2.0 {
                    return 0.0;
                }
                let syl = (std::f64::consts::PI * 5.0 * t).sin().abs().powf(1.5);
                let glide = if rising && in_phrase > 1.6 { 2f64.powf(4.0 * (in_phrase - 1.6) / 12.0 / 0.4) } else { 1.0 + 0.08 * (2.0 * t).sin() };
                let f = hz * glide;
                phase += 2.0 * std::f64::consts::PI * f / RATE;
                let wave = phase.sin() + 0.5 * (2.0 * phase).sin() + 0.25 * (3.0 * phase).sin();
                (wave * syl * 0.2) as f32
            })
            .collect()
    }

    #[test]
    fn measures_a_speaking_voice() {
        let x = talk(140.0, 14.0, true);
        let f = read(&x);
        let s = Sound { rate: RATE, left: x.clone(), right: x };
        let v = measure(&f, &s);
        assert!(v.active_percent > 55.0 && v.active_percent < 80.0, "{v:?}");
        assert!(v.pauses.len() >= 4, "{v:?}");
        let sps = v.syllables_per_second.unwrap();
        assert!((4.0..=6.0).contains(&sps), "|sin(5 pi t)| peaks 5 times a second: {sps}");
        let p = v.pitch_hz.unwrap();
        assert!((130.0..=160.0).contains(&p), "{p}");
        assert!(v.phrases_rising >= 3, "{v:?}");
        assert!(v.signal_to_noise_db.unwrap() > 30.0);
        assert_eq!(kind(&f, 0.0), "speech");
    }

    #[test]
    fn finds_a_flat_note() {
        // A4, C5, a flat E5 (40 cents under), G5, each half a second with a breath between.
        let mut x = Vec::new();
        for (midi, cents) in [(69.0, 0.0), (72.0, 0.0), (76.0, -40.0), (79.0, 0.0)] {
            let hz = 440.0 * 2f64.powf((midi + cents / 100.0 - 69.0) / 12.0);
            x.extend(crate::hear::frames::tests::tone(&[hz], 0.5, RATE, 0.4));
            x.extend(vec![0f32; 2_000]);
        }
        let s = Sound { rate: RATE, left: x.clone(), right: x };
        let t = tuning(&s, 0.0).unwrap();
        assert_eq!(t.notes, 4);
        assert_eq!(t.off.len(), 1, "{t:?}");
        assert_eq!(t.off[0].note, "E5");
        assert!((t.off[0].cents + 40.0).abs() < 6.0, "{t:?}");
        assert!((t.off[0].at - 1.09).abs() < 0.1, "{t:?}");
    }

    #[test]
    fn a_line_under_or_among_others_is_not_judged() {
        let hz = |m: f64| 440.0 * 2f64.powf((m - 69.0) / 12.0);
        let line = |notes: &[f64], with: &[f64]| {
            let mut x = Vec::new();
            for &m in notes {
                let all: Vec<f64> = std::iter::once(m).chain(with.iter().copied()).map(hz).collect();
                x.extend(crate::hear::frames::tests::tone(&all, 0.5, RATE, 0.4));
                x.extend(vec![0f32; 2_000]);
            }
            Sound { rate: RATE, left: x.clone(), right: x }
        };
        // A bass 40 cents under now and then, and a tune with a chord sounding all through it.
        assert!(tuning(&line(&[43.0, 44.6, 41.0, 43.0], &[]), 0.0).is_none());
        assert!(tuning(&line(&[79.0, 76.6, 81.0, 79.0], &[60.0, 64.0, 67.0]), 0.0).is_none());
        assert!(tuning(&line(&[79.0, 76.6, 81.0, 79.0], &[]), 0.0).is_some());
    }
}
