//! Audio to notes, chords included: Spotify's Basic Pitch model (Apache-2.0, `models/basic-pitch`, 230 KB) run here
//! through tract, then its note decoding ported from `basic_pitch/note_creation.py`. Live 12 does this as Convert
//! Harmony/Melody to New MIDI Track (manual, 12.6 "Converting Audio to MIDI"); the single-voice tracker in `pitch.rs`
//! stays for the pitch editor.

use std::sync::OnceLock;
use tract_onnx::prelude::*;

/// What the model hears: mono at 22,050 Hz, in two-second windows of 43,844 samples, a frame every 256 samples.
const RATE: f64 = 22_050.0;
const HOP: usize = 256;
const WINDOW: usize = 43_844;
const FRAMES: usize = 172;
/// Windows overlap by 30 frames; half of that is cut from each side of each window's frames.
const OVERLAP_FRAMES: usize = 30;
const OVERLAP: usize = OVERLAP_FRAMES * HOP;
const STEP: usize = WINDOW - OVERLAP;
const KEYS: usize = 88;
/// The lowest key, A0, as MIDI.
const LOWEST: u8 = 21;
/// Basic Pitch's defaults: an onset counts above 0.5, a note holds above 0.3 and lasts at least 11 frames (127.7 ms);
/// it ends after 11 frames below.
const ONSET: f32 = 0.5;
const FRAME: f32 = 0.3;
const MIN_FRAMES: usize = 11;
const TOLERANCE: usize = 11;
/// The longest sound transcribed: ten minutes.
const MAX_SECONDS: f64 = 600.0;

static MODEL: &[u8] = include_bytes!("../models/basic-pitch/nmp.onnx");

/// A note heard: when it starts and ends, in seconds; its MIDI pitch; how loud (0 to 1).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Heard {
    pub start: f64,
    pub end: f64,
    pub pitch: u8,
    pub velocity: f64,
}

type Plan = std::sync::Arc<TypedSimplePlan>;
/// One row of the 88 keys per frame.
type Rows = Vec<[f32; KEYS]>;

/// The model, read once, and which of its outputs is the notes and which the onsets.
fn model() -> Result<&'static (Plan, usize, usize), String> {
    static MADE: OnceLock<Result<(Plan, usize, usize), String>> = OnceLock::new();
    MADE.get_or_init(|| {
        let model = tract_onnx::onnx()
            .model_for_read(&mut std::io::Cursor::new(MODEL))
            .map_err(|e| format!("the notes model could not be read: {e}"))?;
        // The ONNX export names them: :1 the notes, :2 the onsets, :0 the contour (basic_pitch/inference.py).
        let named = |want: &str| {
            model
                .output_outlets()
                .ok()?
                .iter()
                .position(|o| model.node(o.node).name == want)
        };
        let (note, onset) = (
            named("StatefulPartitionedCall:1").ok_or("the notes model has no notes output")?,
            named("StatefulPartitionedCall:2").ok_or("the notes model has no onsets output")?,
        );
        let plan = model
            .with_input_fact(0, f32::fact([1, WINDOW, 1]).into())
            .and_then(|m| m.into_optimized())
            .and_then(|m| m.into_runnable())
            .map_err(|e| format!("the notes model could not be made ready: {e}"))?;
        Ok((plan, note, onset))
    })
    .as_ref()
    .map_err(Clone::clone)
}

/// `left` and `right` (at `rate`) as the model hears them: mixed to mono, softened above 10 kHz so nothing folds
/// back, and brought to 22,050 Hz.
fn prepare(left: &[f32], right: &[f32], rate: f64) -> Vec<f32> {
    let mono: Vec<f32> = left
        .iter()
        .zip(right.iter().chain(std::iter::repeat(&0.0)))
        .map(|(l, r)| if right.is_empty() { *l } else { 0.5 * (l + r) })
        .collect();
    if (rate - RATE).abs() < 1.0 {
        return mono;
    }
    // A windowed-sinc low-pass (Blackman, 63 taps) at 0.45 of the new rate, when going down.
    let cut = (0.45 * RATE / rate).min(0.45);
    let taps: Vec<f32> = (0..63)
        .map(|i| {
            let n = i as f64 - 31.0;
            let sinc = if n == 0.0 {
                2.0 * cut
            } else {
                (2.0 * std::f64::consts::PI * cut * n).sin() / (std::f64::consts::PI * n)
            };
            let w = 0.42 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / 62.0).cos()
                + 0.08 * (4.0 * std::f64::consts::PI * i as f64 / 62.0).cos();
            (sinc * w) as f32
        })
        .collect();
    let soft: Vec<f32> = (0..mono.len())
        .map(|i| {
            taps.iter()
                .enumerate()
                .map(|(k, t)| t * mono.get((i + k).wrapping_sub(31)).copied().unwrap_or(0.0))
                .sum()
        })
        .collect();
    let mut out = Vec::with_capacity((soft.len() as f64 * RATE / rate) as usize + 4);
    let mut r = crate::record::Resample::new(rate, RATE);
    for x in soft {
        r.push((x, x), |(y, _)| out.push(y));
    }
    out
}

/// The model's notes and onsets for a sound at 22,050 Hz: one row of 88 keys per frame.
fn activations(audio: &[f32]) -> Result<(Rows, Rows), String> {
    let (plan, note_out, onset_out) = model()?;
    // Half the overlap of silence first, so the first window's cut frames are that silence.
    let mut padded = vec![0.0f32; OVERLAP / 2];
    padded.extend_from_slice(audio);
    let (mut notes, mut onsets) = (Vec::new(), Vec::new());
    let cut = OVERLAP_FRAMES / 2;
    let mut at = 0;
    while at < padded.len() {
        let mut window = vec![0.0f32; WINDOW];
        let end = (at + WINDOW).min(padded.len());
        window[..end - at].copy_from_slice(&padded[at..end]);
        let input: Tensor = tract_ndarray::Array3::from_shape_vec((1, WINDOW, 1), window)
            .map_err(|e| e.to_string())?
            .into();
        let out = plan
            .run(tvec!(input.into()))
            .map_err(|e| format!("the notes model failed: {e}"))?;
        for (which, rows) in [(*note_out, &mut notes), (*onset_out, &mut onsets)] {
            let view = out[which]
                .to_plain_array_view::<f32>()
                .map_err(|e| e.to_string())?;
            for f in cut..FRAMES - cut {
                let mut row = [0.0f32; KEYS];
                for (k, v) in row.iter_mut().enumerate() {
                    *v = view[[0, f, k]];
                }
                rows.push(row);
            }
        }
        at += STEP;
    }
    // As many frames as the sound has (basic_pitch's unwrap_output).
    let keep = ((audio.len() as f64 / STEP as f64) * (FRAMES - OVERLAP_FRAMES) as f64) as usize;
    notes.truncate(keep);
    onsets.truncate(keep);
    Ok((notes, onsets))
}

/// Onsets where the notes jump up, as well as those the model heard (basic_pitch's get_infered_onsets, n_diff 2).
fn infer_onsets(onsets: &mut [[f32; KEYS]], frames: &[[f32; KEYS]]) {
    let n = frames.len();
    let mut diff = vec![[0.0f32; KEYS]; n];
    let mut most = 0.0f32;
    for t in 2..n {
        for k in 0..KEYS {
            let d = (frames[t][k] - frames[t - 1][k])
                .min(frames[t][k] - frames[t - 2][k])
                .max(0.0);
            diff[t][k] = d;
            most = most.max(d);
        }
    }
    let top = onsets.iter().flatten().fold(0.0f32, |m, v| m.max(*v));
    if most <= 0.0 {
        return;
    }
    for (row, d) in onsets.iter_mut().zip(&diff) {
        for k in 0..KEYS {
            row[k] = row[k].max(top * d[k] / most);
        }
    }
}

/// The notes in the model's output, as basic_pitch's output_to_notes_polyphonic finds them: each onset peak held while
/// its key stays on, then (the melodia trick) the strongest of what is left, followed both ways.
fn decode(frames: &[[f32; KEYS]], onsets: &[[f32; KEYS]]) -> Vec<(usize, usize, usize, f32)> {
    let n = frames.len();
    let mut onsets = onsets.to_vec();
    infer_onsets(&mut onsets, frames);
    let mut left: Vec<[f32; KEYS]> = frames.to_vec();
    let mut found = Vec::new();
    let mean = |from: usize, to: usize, k: usize| {
        frames[from..to].iter().map(|r| r[k]).sum::<f32>() / (to - from).max(1) as f32
    };
    let clear = |left: &mut Vec<[f32; KEYS]>, t: usize, k: usize| {
        left[t][k] = 0.0;
        if k + 1 < KEYS {
            left[t][k + 1] = 0.0;
        }
        if k > 0 {
            left[t][k - 1] = 0.0;
        }
    };
    // Onset peaks (higher than the frame before and after), latest first.
    let mut peaks: Vec<(usize, usize)> = Vec::new();
    for t in 1..n.saturating_sub(1) {
        for (k, &v) in onsets[t].iter().enumerate() {
            if v >= ONSET && v > onsets[t - 1][k] && v > onsets[t + 1][k] {
                peaks.push((t, k));
            }
        }
    }
    peaks.sort_by(|a, b| b.0.cmp(&a.0).then(b.1.cmp(&a.1)));
    for (start, k) in peaks {
        if start >= n - 1 {
            continue;
        }
        let (mut i, mut quiet) = (start + 1, 0);
        while i < n - 1 && quiet < TOLERANCE {
            if left[i][k] < FRAME {
                quiet += 1
            } else {
                quiet = 0
            }
            i += 1;
        }
        i -= quiet;
        if i - start <= MIN_FRAMES {
            continue;
        }
        for t in start..i {
            clear(&mut left, t, k);
        }
        found.push((start, i, k, mean(start, i, k)));
    }
    // The melodia trick: notes the onsets missed, from the strongest energy left.
    loop {
        let (mut best, mut at) = (FRAME, None);
        for (t, row) in left.iter().enumerate() {
            for (k, v) in row.iter().enumerate() {
                if *v > best {
                    best = *v;
                    at = Some((t, k));
                }
            }
        }
        let Some((mid, k)) = at else { break };
        left[mid][k] = 0.0;
        let (mut i, mut quiet) = (mid + 1, 0);
        while i < n - 1 && quiet < TOLERANCE {
            if left[i][k] < FRAME {
                quiet += 1
            } else {
                quiet = 0
            }
            clear(&mut left, i, k);
            i += 1;
        }
        let end = i - 1 - quiet;
        let (mut i, mut quiet) = (mid as isize - 1, 0);
        while i > 0 && quiet < TOLERANCE {
            let t = i as usize;
            if left[t][k] < FRAME {
                quiet += 1
            } else {
                quiet = 0
            }
            clear(&mut left, t, k);
            i -= 1;
        }
        let start = (i + 1 + quiet as isize).max(0) as usize;
        if end <= start || end - start <= MIN_FRAMES {
            continue;
        }
        found.push((start, end, k, mean(start, end, k)));
    }
    found
}

/// A frame's time in seconds (basic_pitch's model_frames_to_time, its alignment included).
fn time_of(frame: usize) -> f64 {
    let offset = (HOP as f64 / RATE) * (FRAMES as f64 - WINDOW as f64 / HOP as f64) + 0.0018;
    frame as f64 * HOP as f64 / RATE - offset * (frame / FRAMES) as f64
}

/// The notes in a sound, chords and all, in time order.
///
/// # Errors
/// When the sound is longer than ten minutes, or the model can't run.
pub fn transcribe(left: &[f32], right: &[f32], rate: f64) -> Result<Vec<Heard>, String> {
    if !(rate.is_finite() && rate >= 8_000.0) {
        return Err("that sound's rate is too low to hear notes in".into());
    }
    if left.len() as f64 / rate > MAX_SECONDS {
        return Err("that sound is longer than ten minutes".into());
    }
    let audio = prepare(left, right, rate);
    let (frames, onsets) = activations(&audio)?;
    let mut heard: Vec<Heard> = decode(&frames, &onsets)
        .into_iter()
        .map(|(s, e, k, a)| Heard {
            start: time_of(s).max(0.0),
            end: time_of(e),
            pitch: LOWEST + k as u8,
            velocity: f64::from(a).clamp(0.0, 1.0),
        })
        .filter(|h| h.end > h.start)
        .collect();
    heard.sort_by(|a, b| a.start.total_cmp(&b.start).then(a.pitch.cmp(&b.pitch)));
    Ok(heard)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    /// Plucked tones: each note a sum of a few harmonics dying away, at 44.1 kHz.
    fn tones(notes: &[(f64, f64, &[u8])], seconds: f64) -> Vec<f32> {
        let rate = 44_100.0;
        let mut out = vec![0.0f32; (seconds * rate) as usize];
        for (start, len, pitches) in notes {
            for p in *pitches {
                let hz = 440.0 * 2f64.powf((f64::from(*p) - 69.0) / 12.0);
                let from = (start * rate) as usize;
                for i in 0..(len * rate) as usize {
                    let t = i as f64 / rate;
                    let env = (-t * 2.0).exp() * (t / 0.005).min(1.0);
                    let x: f64 = (1..=4)
                        .map(|h| {
                            (std::f64::consts::TAU * hz * f64::from(h) * t).sin() / f64::from(h)
                        })
                        .sum();
                    if let Some(s) = out.get_mut(from + i) {
                        *s += (0.2 * env * x) as f32;
                    }
                }
            }
        }
        out
    }

    #[test]
    fn a_melody_comes_back_as_its_notes() {
        let line = tones(
            &[
                (0.2, 0.5, &[60]),
                (0.8, 0.5, &[64]),
                (1.4, 0.5, &[67]),
                (2.0, 0.8, &[72]),
            ],
            3.2,
        );
        // Its strong harmonics come back too, but quietly: the notes played are the loud ones.
        let heard: Vec<Heard> = transcribe(&line, &[], 44_100.0)
            .unwrap()
            .into_iter()
            .filter(|h| h.velocity > 0.5)
            .collect();
        let pitches: Vec<u8> = heard.iter().map(|h| h.pitch).collect();
        assert_eq!(pitches, vec![60, 64, 67, 72], "{heard:?}");
        assert!(
            (heard[0].start - 0.2).abs() < 0.06 && (heard[2].start - 1.4).abs() < 0.06,
            "{heard:?}"
        );
    }

    #[test]
    fn a_chord_comes_back_as_its_three_notes_and_silence_as_none() {
        let chord = tones(&[(0.3, 1.2, &[57, 60, 64])], 2.0);
        let mut pitches: Vec<u8> = transcribe(&chord, &chord, 44_100.0)
            .unwrap()
            .iter()
            .filter(|h| h.velocity > 0.5)
            .map(|h| h.pitch)
            .collect();
        pitches.sort_unstable();
        pitches.dedup();
        assert_eq!(pitches, vec![57, 60, 64]);
        assert!(
            transcribe(&vec![0.0; 44_100], &[], 44_100.0)
                .unwrap()
                .is_empty()
        );
        assert!(transcribe(&[0.0; 10], &[], 100.0).is_err());
    }
}
