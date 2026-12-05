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

use realfft::RealFftPlanner;
use realfft::num_complex::Complex32;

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
    let right = if sound.right.len() >= frames {
        &sound.right[..frames]
    } else {
        &sound.left[..frames]
    };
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
        let level = if rms > 0.0 {
            (20.0 * rms.log10()) as f32
        } else {
            -120.0
        };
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
        if forward
            .process_with_scratch(&mut a, &mut fa, &mut scratch)
            .is_err()
            || forward
                .process_with_scratch(&mut b, &mut fb, &mut scratch)
                .is_err()
        {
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
        if inverse
            .process_with_scratch(&mut fa, &mut r, &mut iscratch)
            .is_err()
        {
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
            *slot = if sum > 0.0 {
                (diff * tau as f64 / sum) as f32
            } else {
                1.0
            };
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
            let (a, b, c) = (
                f64::from(d[tau - 1]),
                f64::from(d[tau]),
                f64::from(d[tau + 1]),
            );
            let bend = a + c - 2.0 * b;
            let shift = if bend.abs() > 1e-12 {
                ((a - c) / (2.0 * bend)).clamp(-1.0, 1.0)
            } else {
                0.0
            };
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
            let mut near: Vec<f32> = curve[i.saturating_sub(2)..(i + 3).min(curve.len())]
                .iter()
                .flatten()
                .copied()
                .collect();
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
            out.push(PitchNote {
                start: from as f64 * hop,
                end: to as f64 * hop,
                pitch: median(readings),
                level,
            });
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
                    && curve[i..i + SPLIT_HOLD]
                        .iter()
                        .all(|p| p.is_some_and(|p| (p - own).abs() > SPLIT_SEMITONES))
                    && {
                        let next =
                            median(curve[i..i + SPLIT_HOLD].iter().flatten().copied().collect());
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
    Analysis {
        hop: HOP_SECONDS,
        curve,
        notes,
    }
}

/// How long a move in pitch takes to come in and go out at a note's edges, in seconds (no click, no jump).
const RAMP: f64 = 0.015;
/// The reading for a moment: each reading looks at a window starting where it is, so the moment is about half that
/// window (half the longest period looked for) after it.
fn reading_at(t: f64) -> usize {
    ((t - 0.5 / LOW_HZ).max(0.0) / HOP_SECONDS).round() as usize
}

/// How far (semitones) the sound is moved at `t` seconds: the stretch it is in moved by its shift, and by as much of its
/// drift as is taken out (toward `centers`, each stretch's own pitch, from the pitch line `curve`), eased in and out
/// at its edges.
fn shift_at(
    tune: &[crate::song::Tune],
    centers: &[Option<f32>],
    curve: &[Option<f32>],
    t: f64,
) -> f64 {
    tune.iter()
        .zip(centers)
        .filter(|(u, _)| u.moves())
        .map(|(u, center)| {
            let into = ((t - u.start + RAMP) / RAMP)
                .clamp(0.0, 1.0)
                .min(((u.end + RAMP - t) / RAMP).clamp(0.0, 1.0));
            if into == 0.0 {
                return 0.0;
            }
            let here = curve.get(reading_at(t)).copied().flatten();
            let steady = match (center, here) {
                (Some(c), Some(h)) => u.drift.clamp(0.0, 1.0) * f64::from(c - h),
                _ => 0.0,
            };
            (u.shift.clamp(-24.0, 24.0) + steady) * into
        })
        .find(|v| *v != 0.0)
        .unwrap_or(0.0)
}

/// How far (semitones) the formants are moved at `t` seconds: the stretch it is in moved by its formant, eased in and
/// out at its edges like its shift.
fn formant_at(tune: &[crate::song::Tune], t: f64) -> f64 {
    tune.iter()
        .filter(|u| u.end > u.start && u.formant != 0.0)
        .map(|u| {
            u.formant.clamp(-12.0, 12.0)
                * ((t - u.start + RAMP) / RAMP)
                    .clamp(0.0, 1.0)
                    .min(((u.end + RAMP - t) / RAMP).clamp(0.0, 1.0))
        })
        .find(|v| *v != 0.0)
        .unwrap_or(0.0)
}

/// Where in the file the sound heard at `t` seconds comes from, once notes are moved in time: anchors (heard, from) at
/// each moved note's edges, the note itself kept its length. Only the sound out to the notes either side of it (`found`,
/// as start and end) is stretched or squeezed to fit: the gap to each, or the note itself where they run together. A
/// move that would cross its neighbour, or run past either end, is left out.
#[must_use]
pub fn time_map(tune: &[crate::song::Tune], found: &[(f64, f64)], seconds: f64) -> Vec<(f64, f64)> {
    let mut moved: Vec<&crate::song::Tune> = tune
        .iter()
        .filter(|u| u.end > u.start && u.time != 0.0)
        .collect();
    moved.sort_by(|a, b| a.start.total_cmp(&b.start));
    let mut map = vec![(0.0, 0.0)];
    let mut kept: Vec<(f64, f64)> = Vec::new();
    for u in moved {
        let (heard, from) = *map.last().unwrap_or(&(0.0, 0.0));
        // At least a little room (10 ms) between anchors, so the sound between is never squeezed to nothing.
        if u.start + u.time > heard + 0.01
            && u.start > from + 0.01
            && u.end + u.time < seconds - 0.01
            && u.end < seconds
        {
            map.push((u.start + u.time, u.start));
            map.push((u.end + u.time, u.end));
            kept.push((u.start, u.end));
        }
    }
    map.push((seconds, seconds));
    // Where the sound stays put again: the end of the note before each moved one (its start, when they run together)
    // and the start of the note after (its end, likewise), each kept only where it falls between its neighbours.
    let mut fixed: Vec<f64> = Vec::new();
    for &(start, end) in &kept {
        let others = found
            .iter()
            .filter(|n| (n.0 - start).abs() > 0.02 || (n.1 - end).abs() > 0.02);
        if let Some(before) = others
            .clone()
            .filter(|n| n.1 <= start + 0.02)
            .max_by(|a, b| a.1.total_cmp(&b.1))
        {
            fixed.push(if start - before.1 > 0.03 {
                before.1
            } else {
                before.0
            });
        }
        if let Some(after) = others
            .filter(|n| n.0 >= end - 0.02)
            .min_by(|a, b| a.0.total_cmp(&b.0))
        {
            fixed.push(if after.0 - end > 0.03 {
                after.0
            } else {
                after.1
            });
        }
    }
    for f in fixed {
        let k = map.partition_point(|a| a.1 < f);
        let (Some(a), Some(b)) = (k.checked_sub(1).and_then(|i| map.get(i)), map.get(k)) else {
            continue;
        };
        if f > a.1 + 0.01 && f > a.0 + 0.01 && f < b.1 - 0.01 && f < b.0 - 0.01 {
            map.insert(k, (f, f));
        }
    }
    map
}

/// The file time the sound heard at `t` comes from, by a [`time_map`].
#[must_use]
pub fn source_at(map: &[(f64, f64)], t: f64) -> f64 {
    let k = map.partition_point(|a| a.0 <= t);
    match (k.checked_sub(1).and_then(|i| map.get(i)), map.get(k)) {
        (Some(a), Some(b)) if b.0 > a.0 => a.1 + (t - a.0) * (b.1 - a.1) / (b.0 - a.0),
        (Some(a), _) => a.1 + (t - a.0),
        _ => t,
    }
}

/// The sound with the stretches in `tune` moved in pitch (and in time, by a [`time_map`]), by TD-PSOLA (Moulines and
/// Charpentier, "Pitch-synchronous waveform processing techniques for text-to-speech synthesis using diphones", 1990):
/// grains two periods long, cut at each period of the voice and laid back down closer together (higher) or further
/// apart (lower). Where nothing is sung or played, and where nothing moves, the sound comes back as it was.
#[must_use]
pub fn retune(sound: &Sound, tune: &[crate::song::Tune]) -> Sound {
    let frames = sound.left.len();
    if frames == 0 || !tune.iter().any(crate::song::Tune::moves) {
        return sound.clone();
    }
    let rate = sound.rate;
    let (curve, levels) = track(sound);
    // Each stretch's own pitch: the middle of its readings, which its drift is taken toward.
    let centers: Vec<Option<f32>> = tune
        .iter()
        .map(|u| {
            let from = ((u.start / HOP_SECONDS).floor().max(0.0) as usize).min(curve.len());
            let to = ((u.end / HOP_SECONDS).ceil().max(0.0) as usize).clamp(from, curve.len());
            let readings: Vec<f32> = curve[from..to].iter().flatten().copied().collect();
            (!readings.is_empty()).then(|| median(readings))
        })
        .collect();
    // The period (frames) at each moment, where the voice has one.
    let period_at = |frame: usize| -> Option<f64> {
        curve
            .get(reading_at(frame as f64 / rate))
            .copied()
            .flatten()
            .map(|m| rate / (440.0 * 2f64.powf((f64::from(m) - 69.0) / 12.0)))
    };
    // Analysis marks: a period apart where voiced (each on the loudest point near where it falls), 5 ms apart elsewhere.
    let mono: Vec<f32> = sound
        .left
        .iter()
        .zip(&sound.right)
        .map(|(l, r)| 0.5 * (l + r))
        .collect();
    let still = (0.005 * rate).max(1.0);
    let mut marks: Vec<(usize, f64)> = Vec::new();
    let mut at = 0.0f64;
    while (at as usize) < frames {
        let here = at as usize;
        match period_at(here) {
            Some(p) => {
                let reach = (p * 0.2) as usize;
                let (lo, hi) = (here.saturating_sub(reach), (here + reach).min(frames - 1));
                // The highest point, always the same sign, so the marks don't jump half a period between peaks and troughs.
                let peak = (lo..=hi)
                    .max_by(|a, b| mono[*a].total_cmp(&mono[*b]))
                    .unwrap_or(here);
                let peak = if marks.last().is_some_and(|m| m.0 >= peak) {
                    here
                } else {
                    peak
                };
                marks.push((peak, p));
                at = peak as f64 + p;
            }
            None => {
                marks.push((here, still));
                at += still;
            }
        }
    }
    let mut left = vec![0.0f32; frames];
    let mut right = vec![0.0f32; frames];
    let mut weight = vec![0.0f32; frames];
    // Where each moment heard comes from in the file (itself, unless notes are moved in time).
    let found: Vec<(f64, f64)> = if tune.iter().any(|u| u.time != 0.0) {
        notes(&curve, &levels, HOP_SECONDS)
            .iter()
            .map(|n| (n.start, n.end))
            .collect()
    } else {
        Vec::new()
    };
    let map = time_map(tune, &found, frames as f64 / rate);
    let still_map = map.len() <= 2;
    let from_at = |frame: f64| {
        if still_map {
            frame
        } else {
            source_at(&map, frame / rate) * rate
        }
    };
    // Synthesis: from the first mark, each grain laid down a period over the shift after the last; each taken from the
    // analysis mark nearest where the sound it lands on comes from, so timing is kept (or moved, as notes are moved).
    let mut ts = marks.first().map_or(0.0, |m| m.0 as f64);
    let mut m = 0usize;
    while (ts as usize) < frames && !marks.is_empty() {
        let want = from_at(ts);
        while m + 1 < marks.len()
            && (marks[m + 1].0 as f64 - want).abs() <= (marks[m].0 as f64 - want).abs()
        {
            m += 1;
        }
        while m > 0 && (marks[m - 1].0 as f64 - want).abs() < (marks[m].0 as f64 - want).abs() {
            m -= 1;
        }
        let (src, p) = marks[m];
        let voiced = period_at(src).is_some();
        let ratio = if voiced {
            2f64.powf(shift_at(tune, &centers, &curve, want / rate) / 12.0)
        } else {
            1.0
        };
        let half = p.round().max(1.0) as isize;
        let dst = ts.round() as isize;
        // Formants moved: each grain read faster (up) or slower (down) than it is laid down, which scales the shape of
        // its spectrum (the voice's character) while the grains' spacing keeps the note.
        let squeeze = if voiced {
            2f64.powf(formant_at(tune, want / rate) / 12.0)
        } else {
            1.0
        };
        for j in -half..half {
            let to = dst + j;
            if to < 0 || to as usize >= frames {
                continue;
            }
            let (l, r) = if squeeze == 1.0 {
                let from = src as isize + j;
                if from < 0 || from as usize >= frames {
                    continue;
                }
                let from = from as usize;
                (
                    sound.left[from],
                    sound.right.get(from).copied().unwrap_or(sound.left[from]),
                )
            } else {
                let at = src as f64 + j as f64 * squeeze;
                if at < 0.0 || at >= (frames - 1) as f64 {
                    continue;
                }
                let (i, k) = (at as usize, (at - at.floor()) as f32);
                let side = |v: &[f32]| {
                    v.get(i).copied().unwrap_or(0.0) * (1.0 - k)
                        + v.get(i + 1).copied().unwrap_or(0.0) * k
                };
                (
                    side(&sound.left),
                    if sound.right.is_empty() {
                        side(&sound.left)
                    } else {
                        side(&sound.right)
                    },
                )
            };
            let w = 0.5 + 0.5 * (std::f64::consts::PI * j as f64 / half as f64).cos();
            let w = w as f32;
            left[to as usize] += w * l;
            right[to as usize] += w * r;
            weight[to as usize] += w;
        }
        // On to the next grain: as far as the next analysis mark is from this one, over the shift (unmoved, each grain
        // goes back where it was cut from, so the sound comes back as it was).
        let gap = marks.get(m + 1).map_or(p, |next| (next.0 - src) as f64);
        ts += gap.max(1.0) / ratio;
    }
    // Overlapping grains summed, then divided by how much window fell on each frame: no less than half, so the gaps
    // between grains laid far apart (a note moved well down) stay quiet rather than being raised.
    // Where nothing moves the division is exact, so the sound comes back as it was.
    for i in 0..frames {
        let w = if weight[i] >= 0.5
            || (weight[i] > 1e-6
                && shift_at(tune, &centers, &curve, from_at(i as f64) / rate) == 0.0
                && formant_at(tune, from_at(i as f64) / rate) == 0.0
                && (still_map || (from_at(i as f64) - i as f64).abs() < 0.5))
        {
            weight[i]
        } else {
            0.5
        };
        left[i] /= w;
        right[i] /= w;
    }
    Sound { rate, left, right }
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
                let v = (1..=4)
                    .map(|h| {
                        (2.0 * std::f64::consts::PI * hz * f64::from(h) * t).sin() / f64::from(h)
                    })
                    .sum::<f64>();
                left.push((0.3 * env * v) as f32);
            }
            left.extend(std::iter::repeat_n(0.0, (gap * rate) as usize));
        }
        Sound {
            rate,
            right: left.clone(),
            left,
        }
    }

    #[test]
    fn finds_each_note_of_a_melody_at_its_pitch_and_time() {
        let tune = [(57.0, 0.4), (60.0, 0.3), (64.0, 0.5), (69.5, 0.4)];
        let a = analyze(&melody(&tune, 0.1));
        assert_eq!(a.notes.len(), 4, "{:?}", a.notes);
        let mut at = 0.0;
        for (n, &(pitch, secs)) in a.notes.iter().zip(&tune) {
            assert!(
                (n.pitch - pitch as f32).abs() < 0.1,
                "{n:?} should be {pitch}"
            );
            assert!(
                (n.start - at).abs() < 0.05 && (n.end - (at + secs)).abs() < 0.06,
                "{n:?} should be {at}..{}",
                at + secs
            );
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
        let quiet = Sound {
            rate: 44_100.0,
            left: vec![0.0; 44_100],
            right: vec![0.0; 44_100],
        };
        assert!(analyze(&quiet).notes.is_empty());
        let mut seed = 1u32;
        let noise: Vec<f32> = (0..44_100)
            .map(|_| {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                (seed >> 8) as f32 / (1u32 << 24) as f32 - 0.5
            })
            .collect();
        let a = analyze(&Sound {
            rate: 44_100.0,
            left: noise.clone(),
            right: noise,
        });
        assert!(
            a.notes.iter().map(|n| n.end - n.start).sum::<f64>() < 0.2,
            "{:?}",
            a.notes
        );
    }

    #[test]
    fn retune_moves_a_note_in_pitch_and_keeps_its_time_and_the_rest() {
        let s = melody(&[(57.0, 0.5), (60.0, 0.5)], 0.1);
        let before = analyze(&s);
        assert_eq!(before.notes.len(), 2);
        let first = &before.notes[0];
        // The first note up a major third (A3 to C#4), the second left alone.
        let tune = [crate::song::Tune {
            start: first.start,
            end: first.end,
            shift: 4.0,
            drift: 0.0,
            time: 0.0,
            formant: 0.0,
        }];
        let after = analyze(&retune(&s, &tune));
        assert_eq!(after.notes.len(), 2, "{:?}", after.notes);
        assert!(
            (after.notes[0].pitch - 61.0).abs() < 0.2,
            "{:?}",
            after.notes[0]
        );
        assert!(
            (after.notes[1].pitch - 60.0).abs() < 0.15,
            "{:?}",
            after.notes[1]
        );
        assert!(
            (after.notes[0].start - first.start).abs() < 0.04
                && (after.notes[0].end - first.end).abs() < 0.05,
            "{:?}",
            after.notes[0]
        );
        // Nothing moved: the sound comes back as it was.
        assert_eq!(retune(&s, &[]), s);
        // Down an octave works too.
        let down = analyze(&retune(
            &s,
            &[crate::song::Tune {
                start: 0.0,
                end: 2.0,
                shift: -12.0,
                drift: 0.0,
                time: 0.0,
                formant: 0.0,
            }],
        ));
        assert!((down.notes[0].pitch - 45.0).abs() < 0.3, "{:?}", down.notes);
    }

    /// A sung-like note: harmonics, a vibrato, a little flat or sharp.
    fn sung(pitch: f64, secs: f64, rate: f64) -> Vec<f32> {
        let n = (secs * rate) as usize;
        let mut phase = 0.0f64;
        (0..n)
            .map(|i| {
                let t = i as f64 / rate;
                let hz = 440.0
                    * 2f64.powf(
                        (pitch + 0.25 * (2.0 * std::f64::consts::PI * 5.5 * t).sin() - 69.0) / 12.0,
                    );
                phase += 2.0 * std::f64::consts::PI * hz / rate;
                let env = (i as f64 / 600.0).min(1.0).min((n - i) as f64 / 600.0);
                (0.18
                    * env
                    * [1.0, 0.6, 0.45, 0.3, 0.2]
                        .iter()
                        .enumerate()
                        .map(|(h, a)| a * (phase * (h + 1) as f64).sin())
                        .sum::<f64>()) as f32
            })
            .collect()
    }

    #[test]
    fn retune_leaves_the_sound_as_it_was_where_nothing_moves_and_keeps_a_sung_note_whole() {
        let mut left = sung(57.35, 0.6, 48_000.0);
        left.extend(std::iter::repeat_n(0.0, 4_800));
        left.extend(sung(59.6, 0.6, 48_000.0));
        let s = Sound {
            rate: 48_000.0,
            right: left.clone(),
            left,
        };
        // A move far from the notes changes nothing, to the last bit.
        let same = retune(
            &s,
            &[crate::song::Tune {
                start: 3.0,
                end: 3.5,
                shift: 0.5,
                drift: 0.0,
                time: 0.0,
                formant: 0.0,
            }],
        );
        assert!(
            same.left
                .iter()
                .zip(&s.left)
                .all(|(a, b)| (a - b).abs() < 1e-6)
        );
        // Each note corrected stays one note, on its pitch, its vibrato kept.
        let found = analyze(&s).notes;
        let tune: Vec<crate::song::Tune> = found
            .iter()
            .map(|n| crate::song::Tune {
                start: n.start,
                end: n.end,
                shift: f64::from(n.pitch.round() - n.pitch),
                drift: 0.0,
                time: 0.0,
                formant: 0.0,
            })
            .collect();
        let after = analyze(&retune(&s, &tune)).notes;
        assert_eq!(after.len(), 2, "{after:?}");
        assert!(
            (after[0].pitch - 57.0).abs() < 0.1 && (after[1].pitch - 60.0).abs() < 0.1,
            "{after:?}"
        );
    }

    #[test]
    fn drift_taken_out_holds_a_note_steady_on_its_pitch() {
        let s = {
            let left = sung(60.3, 1.0, 48_000.0);
            Sound {
                rate: 48_000.0,
                right: left.clone(),
                left,
            }
        };
        let spread = |a: &Analysis| {
            let v: Vec<f32> = a.curve[20..80].iter().flatten().copied().collect();
            v.iter().copied().fold(f32::MIN, f32::max) - v.iter().copied().fold(f32::MAX, f32::min)
        };
        let before = analyze(&s);
        // Sung with a vibrato half a semitone wide.
        assert!(spread(&before) > 0.35, "{}", spread(&before));
        let n = &before.notes[0];
        let held = analyze(&retune(
            &s,
            &[crate::song::Tune {
                start: n.start,
                end: n.end,
                shift: -0.3,
                drift: 1.0,
                time: 0.0,
                formant: 0.0,
            }],
        ));
        assert!(spread(&held) < 0.15, "{}", spread(&held));
        assert!(
            (held.notes[0].pitch - 60.0).abs() < 0.08,
            "{:?}",
            held.notes
        );
        // Half the drift out: half the vibrato.
        let half = analyze(&retune(
            &s,
            &[crate::song::Tune {
                start: n.start,
                end: n.end,
                shift: 0.0,
                drift: 0.5,
                time: 0.0,
                formant: 0.0,
            }],
        ));
        assert!(
            spread(&half) > 0.15 && spread(&half) < 0.35,
            "{}",
            spread(&half)
        );
    }

    #[test]
    fn a_note_moved_in_time_plays_from_there_its_length_and_pitch_kept() {
        let s = melody(&[(57.0, 0.4), (60.0, 0.4), (64.0, 0.4)], 0.2);
        let before = analyze(&s).notes;
        assert_eq!(before.len(), 3, "{before:?}");
        let n = &before[1];
        // The middle note 80 ms later; the gap before it stretched, the gap after squeezed.
        let late = [crate::song::Tune {
            start: n.start,
            end: n.end,
            shift: 0.0,
            drift: 0.0,
            time: 0.08,
            formant: 0.0,
        }];
        let after = analyze(&retune(&s, &late)).notes;
        assert_eq!(after.len(), 3, "{after:?}");
        assert!(
            (after[1].start - (n.start + 0.08)).abs() < 0.03,
            "{:?} from {n:?}",
            after[1]
        );
        assert!(
            ((after[1].end - after[1].start) - (n.end - n.start)).abs() < 0.04,
            "{:?}",
            after[1]
        );
        assert!((after[1].pitch - 60.0).abs() < 0.1, "{:?}", after[1]);
        // The notes either side stay where they were, on their pitches.
        for k in [0, 2] {
            assert!(
                (after[k].start - before[k].start).abs() < 0.03
                    && (after[k].pitch - before[k].pitch).abs() < 0.1,
                "{:?} from {:?}",
                after[k],
                before[k]
            );
        }
        // Moved and shifted at once: earlier and up a tone.
        let both = [crate::song::Tune {
            start: n.start,
            end: n.end,
            shift: 2.0,
            drift: 0.0,
            time: -0.1,
            formant: 0.0,
        }];
        let after = analyze(&retune(&s, &both)).notes;
        assert!(
            (after[1].start - (n.start - 0.1)).abs() < 0.03 && (after[1].pitch - 62.0).abs() < 0.15,
            "{after:?}"
        );
    }

    #[test]
    fn a_time_map_keeps_moved_notes_whole_and_leaves_out_moves_that_cross() {
        let u = |start: f64, end: f64, time: f64| crate::song::Tune {
            start,
            end,
            shift: 0.0,
            drift: 0.0,
            time,
            formant: 0.0,
        };
        let map = time_map(&[u(1.0, 1.5, 0.2)], &[], 3.0);
        assert_eq!(map, vec![(0.0, 0.0), (1.2, 1.0), (1.7, 1.5), (3.0, 3.0)]);
        assert!((source_at(&map, 1.45) - 1.25).abs() < 1e-9);
        assert!((source_at(&map, 0.6) - 0.5).abs() < 1e-9);
        assert!((source_at(&map, 2.35) - 2.25).abs() < 1e-9);
        // With notes either side, only the gaps to them stretch; a note run into it (slurred) stretches itself.
        let found = [(0.2, 0.7), (1.0, 1.5), (1.5, 2.0), (2.4, 2.8)];
        assert_eq!(
            time_map(&[u(1.0, 1.5, 0.1)], &found, 3.0),
            vec![
                (0.0, 0.0),
                (0.7, 0.7),
                (1.1, 1.0),
                (1.6, 1.5),
                (2.0, 2.0),
                (3.0, 3.0)
            ]
        );
        // A move past the one before, or off the end, is left out.
        assert_eq!(
            time_map(&[u(1.0, 1.5, 0.6), u(1.6, 2.0, -0.5)], &[], 3.0).len(),
            4
        );
        assert_eq!(time_map(&[u(2.5, 2.9, 0.3)], &[], 3.0).len(), 2);
        // Nothing moved in time: the sound comes back as it was.
        let s = melody(&[(57.0, 0.3)], 0.1);
        assert_eq!(retune(&s, &[u(0.0, 0.3, 0.0)]), s);
    }

    /// Where most of a stretch's sound energy lies (Hz): its spectral centroid.
    fn brightness(v: &[f32], rate: f64) -> f64 {
        let mut planner = RealFftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(v.len());
        let mut input: Vec<f32> = v
            .iter()
            .enumerate()
            .map(|(i, x)| {
                x * (0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / v.len() as f32).cos())
            })
            .collect();
        let mut out = fft.make_output_vec();
        if fft.process(&mut input, &mut out).is_err() {
            return 0.0;
        }
        let (sum, weighted) = out
            .iter()
            .enumerate()
            .fold((0.0f64, 0.0f64), |(s, w), (k, c)| {
                let m = f64::from(c.norm());
                (s + m, w + m * k as f64 * rate / v.len() as f64)
            });
        weighted / sum
    }

    #[test]
    fn formants_move_the_voice_brighter_or_darker_and_keep_its_note() {
        let s = {
            let left = sung(57.0, 0.8, 48_000.0);
            Sound {
                rate: 48_000.0,
                right: left.clone(),
                left,
            }
        };
        let n = analyze(&s).notes[0].clone();
        let mid = |x: &Sound| x.left[12_000..28_384].to_vec();
        let at = |formant: f64| {
            retune(
                &s,
                &[crate::song::Tune {
                    start: n.start,
                    end: n.end,
                    shift: 0.0,
                    drift: 0.0,
                    time: 0.0,
                    formant,
                }],
            )
        };
        let (up, down) = (at(4.0), at(-4.0));
        let (b0, bu, bd) = (
            brightness(&mid(&s), 48_000.0),
            brightness(&mid(&up), 48_000.0),
            brightness(&mid(&down), 48_000.0),
        );
        assert!(bu > b0 * 1.12 && bd < b0 * 0.9, "{bd} < {b0} < {bu}");
        // The note stays where it was sung.
        for x in [&up, &down] {
            let found = analyze(x).notes;
            assert_eq!(found.len(), 1, "{found:?}");
            assert!(
                (found[0].pitch - n.pitch).abs() < 0.1,
                "{found:?} from {n:?}"
            );
        }
    }
}
