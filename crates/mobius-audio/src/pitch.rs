//! Finds the notes sung or played in a sound, one at a time (monophonic), for Music's pitch editor: the first step of an
//! editor in the manner of a pitch-correction tool, where each note shows as a blob at its pitch with the line its pitch
//! drifts along.
//!
//! The pitch at each moment comes from YIN (de Cheveigné and Kawahara, "YIN, a fundamental frequency estimator for speech
//! and music", JASA 2002): the cumulative mean normalised difference of the sound with itself, its first dip under a
//! threshold the period. The differences are found by FFT. The sound is read at about 16 kHz, plenty for pitches up
//! to about 1.6 kHz (G6).
//!
//! Notes are the voiced runs of that line, split where the pitch moves to another note and stays there, or where the
//! sound jumps louder (a new attack on the same pitch).

use realfft::num_complex::Complex32;
use realfft::RealFftPlanner;

use crate::wav::Sound;

/// About how fast the sound is read.
const RATE: f64 = 16_000.0;
/// Seconds between pitch readings.
pub const HOP_SECONDS: f64 = 0.01;
/// The lowest and highest pitches looked for, in Hz.
const LOW_HZ: f64 = 55.0;
const HIGH_HZ: f64 = 1_600.0;
/// YIN's threshold: a dip under it is a period.
const THRESHOLD: f32 = 0.15;
/// Quieter than this (dBFS, RMS of a reading's window) is silence.
const QUIET_DB: f32 = -50.0;
/// The shortest note kept, in seconds.
const MIN_NOTE: f64 = 0.06;
/// How far (semitones) the pitch moves from a note's own before it may be another note, and how long it must stay.
const SPLIT_SEMITONES: f32 = 0.75;
const SPLIT_HOLD: usize = 4;
/// A rise this much louder (dB) over a few readings is a new attack.
const ATTACK_DB: f32 = 9.0;
/// The longest sound read, in seconds (30 minutes).
const MAX_SECONDS: f64 = 1_800.0;

/// A note found in the sound.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct PitchNote {
    /// Seconds into the file where it starts and ends.
    pub start: f64,
    pub end: f64,
    /// Its pitch as a MIDI note, with fractions (cents): the middle of its readings.
    pub pitch: f32,
    /// How loud it is at its loudest, in dBFS.
    pub level: f32,
}

/// What the sound's pitch does: a reading every `hop` seconds (a MIDI note with fractions, or none where nothing is
/// sung or played), and the notes made of them.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Analysis {
    pub hop: f64,
    pub curve: Vec<Option<f32>>,
    pub notes: Vec<PitchNote>,
}

/// A frequency in Hz as a MIDI note.
#[must_use]
pub fn midi_of(hz: f64) -> f32 {
    (69.0 + 12.0 * (hz / 440.0).log2()) as f32
}

/// The sound as one channel at about 16 kHz, averaged down (enough of a low-pass for finding pitch), and the rate it is at.
fn mono_down(sound: &Sound) -> (Vec<f32>, f64) {
    let step = (sound.rate / RATE).floor().max(1.0) as usize;
    let frames = sound.left.len().min((MAX_SECONDS * sound.rate) as usize);
    let right = if sound.right.len() >= frames { &sound.right[..frames] } else { &sound.left[..frames] };
    let out = sound.left[..frames]
        .chunks(step)
        .zip(right.chunks(step))
        .map(|(l, r)| (l.iter().sum::<f32>() + r.iter().sum::<f32>()) / (2 * l.len()) as f32)
        .collect();
    (out, sound.rate / step as f64)
}

/// The pitch readings of a sound (see [`Analysis::curve`]), and each reading's level in dBFS.
#[must_use]
pub fn track(sound: &Sound) -> (Vec<Option<f32>>, Vec<f32>) {
    let (x, rate) = mono_down(sound);
    let tau_min = (rate / HIGH_HZ).floor() as usize;
    let tau_max = (rate / LOW_HZ).ceil() as usize;
    let window = tau_max.max(256);
    let hop = ((HOP_SECONDS * rate).round() as usize).max(1);
    let span = window + tau_max;
    let n = (2 * span).next_power_of_two();
    let mut planner = RealFftPlanner::<f32>::new();
    let forward = planner.plan_fft_forward(n);
    let inverse = planner.plan_fft_inverse(n);
    let mut a = forward.make_input_vec();
    let mut b = forward.make_input_vec();
    let mut fa = forward.make_output_vec();
    let mut fb = forward.make_output_vec();
    let mut r = inverse.make_output_vec();
    let mut scratch = forward.make_scratch_vec();
    let mut iscratch = inverse.make_scratch_vec();
    // Running sums of squares, for each window's energy at every lag.
    let mut energy = Vec::with_capacity(x.len() + 1);
    energy.push(0.0f64);
    for v in &x {
        energy.push(energy.last().copied().unwrap_or(0.0) + f64::from(*v) * f64::from(*v));
    }
    let readings = x.len().saturating_sub(span) / hop + usize::from(x.len() >= span);
    let mut curve = Vec::with_capacity(readings);
    let mut levels = Vec::with_capacity(readings);
    let mut d = vec![0.0f32; tau_max + 1];
    for k in 0..readings {
        let at = k * hop;
        let e0 = energy[at + window] - energy[at];
        let rms = (e0 / window as f64).sqrt();
        let level = if rms > 0.0 { (20.0 * rms.log10()) as f32 } else { -120.0 };
        levels.push(level);
        if level < QUIET_DB {
            curve.push(None);
            continue;
        }
        // r(τ) = Σ_{j<W} x[at+j] · x[at+j+τ], by FFT: the window against the whole span.
        a.iter_mut().for_each(|v| *v = 0.0);
        b.iter_mut().for_each(|v| *v = 0.0);
        a[..window].copy_from_slice(&x[at..at + window]);
        b[..span].copy_from_slice(&x[at..at + span]);
        if forward.process_with_scratch(&mut a, &mut fa, &mut scratch).is_err() || forward.process_with_scratch(&mut b, &mut fb, &mut scratch).is_err() {
            curve.push(None);
            continue;
        }
        for (p, q) in fa.iter_mut().zip(fb.iter()) {
            *p = Complex32::new(p.re * q.re + p.im * q.im, p.re * q.im - p.im * q.re);
        }
        if let Some(first) = fa.first_mut() {
            first.im = 0.0;
        }
        if let Some(last) = fa.last_mut() {
            last.im = 0.0;
        }
        if inverse.process_with_scratch(&mut fa, &mut r, &mut iscratch).is_err() {
            curve.push(None);
            continue;
        }
        let scale = 1.0 / n as f64;
        // The difference d(τ) = e(0) + e(τ) − 2 r(τ), then normalised by its running mean.
        let mut sum = 0.0f64;
        d[0] = 1.0;
        for (tau, slot) in d.iter_mut().enumerate().skip(1) {
            let et = energy[at + tau + window] - energy[at + tau];
            let diff = (e0 + et - 2.0 * f64::from(r[tau]) * scale).max(0.0);
            sum += diff;
            *slot = if sum > 0.0 { (diff * tau as f64 / sum) as f32 } else { 1.0 };
        }
        curve.push(period(&d, tau_min, tau_max).map(|tau| midi_of(rate / tau)));
    }
    (smooth(&curve), levels)
}

/// The first dip of the normalised difference under the threshold, to its bottom, between whole lags.
fn period(d: &[f32], tau_min: usize, tau_max: usize) -> Option<f64> {
    let mut tau = tau_min.max(2);
    while tau < tau_max {
        if d[tau] < THRESHOLD {
            while tau + 1 < tau_max && d[tau + 1] < d[tau] {
                tau += 1;
            }
            let (a, b, c) = (f64::from(d[tau - 1]), f64::from(d[tau]), f64::from(d[tau + 1]));
            let bend = a + c - 2.0 * b;
            let shift = if bend.abs() > 1e-12 { ((a - c) / (2.0 * bend)).clamp(-1.0, 1.0) } else { 0.0 };
            return Some(tau as f64 + shift);
        }
        tau += 1;
    }
    None
}

/// The readings with lone jumps taken out (a median of five), an octave slip among them.
fn smooth(curve: &[Option<f32>]) -> Vec<Option<f32>> {
    (0..curve.len())
        .map(|i| {
            let here = curve[i]?;
            let mut near: Vec<f32> = curve[i.saturating_sub(2)..(i + 3).min(curve.len())].iter().flatten().copied().collect();
            if near.len() < 3 {
                return Some(here);
            }
            near.sort_by(f32::total_cmp);
            Some(near[near.len() / 2])
        })
        .collect()
}

/// The middle of some readings.
fn median(mut v: Vec<f32>) -> f32 {
    v.sort_by(f32::total_cmp);
    v.get(v.len() / 2).copied().unwrap_or(0.0)
}

/// The notes of a pitch line: its voiced runs, split where the pitch moves on and stays, or where the sound attacks again.
#[must_use]
pub fn notes(curve: &[Option<f32>], levels: &[f32], hop: f64) -> Vec<PitchNote> {
    let mut out = Vec::new();
    let mut start: Option<usize> = None;
    let close = |out: &mut Vec<PitchNote>, from: usize, to: usize| {
        let readings: Vec<f32> = curve[from..to].iter().flatten().copied().collect();
        if (to - from) as f64 * hop >= MIN_NOTE && !readings.is_empty() {
            let level = levels[from..to].iter().copied().fold(f32::MIN, f32::max);
            out.push(PitchNote { start: from as f64 * hop, end: to as f64 * hop, pitch: median(readings), level });
        }
    };
    for i in 0..=curve.len() {
        let voiced = curve.get(i).copied().flatten();
        match (start, voiced) {
            (None, Some(_)) => start = Some(i),
            (Some(s), None) => {
                close(&mut out, s, i);
                start = None;
            }
            (Some(s), Some(_)) => {
                // The note so far, by the middle of its readings.
                let own = median(curve[s..i].iter().flatten().copied().collect());
                let moved = i + SPLIT_HOLD <= curve.len()
                    && i - s >= SPLIT_HOLD
                    && curve[i..i + SPLIT_HOLD].iter().all(|p| p.is_some_and(|p| (p - own).abs() > SPLIT_SEMITONES))
                    && {
                        let next = median(curve[i..i + SPLIT_HOLD].iter().flatten().copied().collect());
                        (next - own).abs() > SPLIT_SEMITONES
                    };
                let attack = i >= 3 && i - s >= SPLIT_HOLD && levels[i] - levels[i - 3] > ATTACK_DB;
                if moved || attack {
                    close(&mut out, s, i);
                    start = Some(i);
                }
            }
            (None, None) => {}
        }
    }
    out
}

/// The pitch line of a sound and the notes in it.
#[must_use]
pub fn analyze(sound: &Sound) -> Analysis {
    let (curve, levels) = track(sound);
    let notes = notes(&curve, &levels, HOP_SECONDS);
    Analysis { hop: HOP_SECONDS, curve, notes }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Notes (MIDI pitch, seconds) played one after another as a sawtooth-ish tone (a few harmonics), at 48 kHz.
    fn melody(notes: &[(f64, f64)], gap: f64) -> Sound {
        let rate = 48_000.0;
        let mut left = Vec::new();
        for &(pitch, secs) in notes {
            let hz = 440.0 * 2f64.powf((pitch - 69.0) / 12.0);
            let n = (secs * rate) as usize;
            for i in 0..n {
                let t = i as f64 / rate;
                let env = (i as f64 / 480.0).min(1.0) * ((n - i) as f64 / 480.0).min(1.0);
                let v = (1..=4).map(|h| (2.0 * std::f64::consts::PI * hz * f64::from(h) * t).sin() / f64::from(h)).sum::<f64>();
                left.push((0.3 * env * v) as f32);
            }
            left.extend(std::iter::repeat_n(0.0, (gap * rate) as usize));
        }
        Sound { rate, right: left.clone(), left }
    }

    #[test]
    fn finds_each_note_of_a_melody_at_its_pitch_and_time() {
        let tune = [(57.0, 0.4), (60.0, 0.3), (64.0, 0.5), (69.5, 0.4)];
        let a = analyze(&melody(&tune, 0.1));
        assert_eq!(a.notes.len(), 4, "{:?}", a.notes);
        let mut at = 0.0;
        for (n, &(pitch, secs)) in a.notes.iter().zip(&tune) {
            assert!((n.pitch - pitch as f32).abs() < 0.1, "{n:?} should be {pitch}");
            assert!((n.start - at).abs() < 0.05 && (n.end - (at + secs)).abs() < 0.06, "{n:?} should be {at}..{}", at + secs);
            at += secs + 0.1;
        }
    }

    #[test]
    fn splits_a_slur_into_its_notes_and_a_repeat_by_its_attack() {
        // Two pitches with no gap (a slur), then the same pitch struck twice.
        let mut s = melody(&[(62.0, 0.4), (65.0, 0.4)], 0.0);
        let again = melody(&[(55.0, 0.3)], 0.0);
        s.left.extend(again.left.iter().map(|v| v * 0.2));
        s.left.extend(&again.left);
        s.right = s.left.clone();
        let a = analyze(&s);
        let pitches: Vec<i32> = a.notes.iter().map(|n| n.pitch.round() as i32).collect();
        assert_eq!(pitches, vec![62, 65, 55, 55], "{:?}", a.notes);
    }

    #[test]
    fn silence_and_noise_hold_no_notes() {
        let quiet = Sound { rate: 44_100.0, left: vec![0.0; 44_100], right: vec![0.0; 44_100] };
        assert!(analyze(&quiet).notes.is_empty());
        let mut seed = 1u32;
        let noise: Vec<f32> = (0..44_100)
            .map(|_| {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                (seed >> 8) as f32 / (1u32 << 24) as f32 - 0.5
            })
            .collect();
        let a = analyze(&Sound { rate: 44_100.0, left: noise.clone(), right: noise });
        assert!(a.notes.iter().map(|n| n.end - n.start).sum::<f64>() < 0.2, "{:?}", a.notes);
    }
}
