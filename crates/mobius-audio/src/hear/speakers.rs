//! Who spoke when (docs/design/audio-understanding.md, "Speakers"): pyannote segmentation-3.0 (MIT, CNRS) hears up to
//! three voices in each ten-second window; a voice print (3D-Speaker's CAM++, Apache-2.0, the file Mobius already
//! downloads for meetings) is taken of each voice in each window, and the prints that sound like the same person are
//! joined. The same steps as sherpa-onnx's offline diarization, run here through tract so no other program is needed.
//!
//! The segmentation model is built in (6 MB). The voice print model is read from the file the caller gives.

use std::sync::{Arc, OnceLock};

use realfft::RealFftPlanner;
use serde::Serialize;
use tract_onnx::prelude::*;

/// The rate both models hear at.
pub const RATE: f64 = 16_000.0;
/// One window of the segmentation model: ten seconds.
const WINDOW: usize = 160_000;
/// Windows start every five seconds, so each moment is heard twice.
const SHIFT: usize = 80_000;
/// The model's frames: one every 270 samples, each hearing 991 (meta data of the export).
const FRAME_SHIFT: usize = 270;
const FRAME_SIZE: usize = 991;
/// Voices one window can hold.
const LOCAL: usize = 3;
/// A voice heard for fewer frames than this in a window (about half a second) gives no voice print.
const LEAST_FRAMES: usize = 30;
/// Frames (10 ms) each voice print hears: four seconds.
const PRINT_FRAMES: usize = 400;
/// Prints at least this alike (cosine) are the same person.
const SAME: f32 = 0.5;
/// Turns shorter than this are dropped, gaps shorter than this are closed.
const SHORTEST_TURN: f64 = 0.3;
const SHORTEST_GAP: f64 = 0.5;
/// The longest stretch told apart at once: twenty minutes (a longer one is asked for in parts).
pub const MAX_SECONDS: f64 = 1200.0;

static SEGMENTATION: &[u8] = include_bytes!("../../models/pyannote-segmentation/segmentation.onnx");

type Plan = Arc<TypedSimplePlan>;

/// One person's turn: who (from 1, in order of first speaking) and when, in seconds.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Turn {
    pub speaker: usize,
    pub from: f64,
    pub to: f64,
}

/// Who spoke when.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Speakers {
    pub count: usize,
    /// Seconds each speaker talked, speaker 1 first.
    pub talk_seconds: Vec<f64>,
    /// Seconds two people talked at once.
    pub overlap_seconds: f64,
    pub turns: Vec<Turn>,
}

/// The voice print model, read once from its file.
pub struct Prints {
    plan: Plan,
}

impl Prints {
    /// Reads the CAM++ voice print model (`speakers-campplus-en.onnx`).
    pub fn read(bytes: &[u8]) -> Result<Prints, String> {
        // Every print hears the same length, so the model is made for that length: about three times quicker.
        let plan = tract_onnx::onnx()
            .model_for_read(&mut std::io::Cursor::new(bytes))
            .and_then(|m| m.into_typed())
            .and_then(|m| {
                let fixed = m.symbols.all_symbols().into_iter().map(|s| {
                    let v = if format!("{s}") == "T" {
                        PRINT_FRAMES as i64
                    } else {
                        1
                    };
                    (s, TDim::Val(v))
                });
                m.set_symbols(&fixed.collect())
            })
            .and_then(|m| m.into_optimized())
            .and_then(|m| m.into_runnable())
            .map_err(|e| format!("the voice print model could not be read: {e}"))?;
        Ok(Prints { plan })
    }

    /// A voice print of `x` (16 kHz): 512 numbers, of unit length. It hears [`PRINT_FRAMES`]: the middle of a longer
    /// sound, a shorter one said again until it fills them.
    fn of(&self, x: &[f32]) -> Result<Vec<f32>, String> {
        let feats = fbank(x);
        let n = feats.len() / MELS;
        if n < 10 {
            return Err("too short for a voice print".into());
        }
        let start = n.saturating_sub(PRINT_FRAMES) / 2;
        let feats: Vec<f32> = (0..PRINT_FRAMES)
            .flat_map(|f| {
                let at = (start + f % n.max(1)).min(n - 1);
                feats[at * MELS..(at + 1) * MELS].to_vec()
            })
            .collect();
        let input: Tensor = tract_ndarray::Array3::from_shape_vec((1, PRINT_FRAMES, MELS), feats)
            .map_err(|e| e.to_string())?
            .into();
        let out = self
            .plan
            .run(tvec!(input.into()))
            .map_err(|e| format!("the voice print model failed: {e}"))?;
        let mut v: Vec<f32> = out[0]
            .to_plain_array_view::<f32>()
            .map_err(|e| e.to_string())?
            .iter()
            .copied()
            .collect();
        let len = v.iter().map(|a| a * a).sum::<f32>().sqrt().max(1e-9);
        v.iter_mut().for_each(|a| *a /= len);
        Ok(v)
    }
}

fn segmentation() -> Result<&'static Plan, String> {
    static MADE: OnceLock<Result<Plan, String>> = OnceLock::new();
    MADE.get_or_init(|| {
        tract_onnx::onnx()
            .model_for_read(&mut std::io::Cursor::new(SEGMENTATION))
            .and_then(|m| m.into_optimized())
            .and_then(|m| m.into_runnable())
            .map_err(|e| format!("the speaker model could not be read: {e}"))
    })
    .as_ref()
    .map_err(Clone::clone)
}

/// The powerset classes the model answers with: nobody, one of three, or two of three at once.
const CLASSES: [[bool; LOCAL]; 7] = [
    [false, false, false],
    [true, false, false],
    [false, true, false],
    [false, false, true],
    [true, true, false],
    [true, false, true],
    [false, true, true],
];

/// Each window's frames: which of its (up to) three voices is heard.
fn segment(x: &[f32]) -> Result<Vec<Vec<[bool; LOCAL]>>, String> {
    let plan = segmentation()?;
    let mut windows = Vec::new();
    let mut at = 0;
    loop {
        let mut w = vec![0.0f32; WINDOW];
        let end = (at + WINDOW).min(x.len());
        w[..end - at].copy_from_slice(&x[at..end]);
        let input: Tensor = tract_ndarray::Array3::from_shape_vec((1, 1, WINDOW), w)
            .map_err(|e| e.to_string())?
            .into();
        let out = plan
            .run(tvec!(input.into()))
            .map_err(|e| format!("the speaker model failed: {e}"))?;
        let view = out[0]
            .to_plain_array_view::<f32>()
            .map_err(|e| e.to_string())?;
        let frames = view.shape()[1];
        windows.push(
            (0..frames)
                .map(|f| {
                    let best = (0..CLASSES.len())
                        .max_by(|&a, &b| view[[0, f, a]].total_cmp(&view[[0, f, b]]))
                        .unwrap_or(0);
                    CLASSES[best]
                })
                .collect(),
        );
        if end >= x.len() {
            break;
        }
        at += SHIFT;
    }
    Ok(windows)
}

/// Where frame `f` of a window starting at sample `start` sits, in samples (its centre).
fn frame_sample(start: usize, f: usize) -> usize {
    start + f * FRAME_SHIFT + FRAME_SIZE / 2
}

/// Tells the voices in `x` (16 kHz mono) apart. `offset` is added to every time (where `x` starts in the file).
pub fn speakers(prints: &Prints, x: &[f32], offset: f64) -> Result<Speakers, String> {
    let x = &x[..x.len().min((MAX_SECONDS * RATE) as usize)];
    let windows = segment(x)?;
    // A voice print of each voice in each window, from the stretches it alone is heard.
    let mut keys = Vec::new();
    let mut found = Vec::new();
    for (w, frames) in windows.iter().enumerate() {
        let start = w * SHIFT;
        for s in 0..LOCAL {
            let alone: Vec<usize> = (0..frames.len())
                .filter(|&f| frames[f][s] && frames[f].iter().filter(|v| **v).count() == 1)
                .collect();
            if alone.len() < LEAST_FRAMES {
                continue;
            }
            let mut sound = Vec::new();
            for &f in &alone {
                let a = start + f * FRAME_SHIFT;
                let b = (a + FRAME_SHIFT).min(x.len());
                if a < b {
                    sound.extend_from_slice(&x[a..b]);
                }
            }
            if let Ok(p) = prints.of(&sound) {
                keys.push((w, s));
                found.push(p);
            }
        }
    }
    let groups = cluster(&found);
    let people = groups.iter().copied().max().map_or(0, |m| m + 1);
    // Each of the file's frames: how many windows heard each person there, and how many voices at once.
    let total = x.len() / FRAME_SHIFT + 1;
    let mut votes = vec![vec![0.0f32; people]; total];
    let mut voices = vec![0.0f32; total];
    let mut heard = vec![0.0f32; total];
    for (w, frames) in windows.iter().enumerate() {
        let start = w * SHIFT;
        for (f, on) in frames.iter().enumerate() {
            let g = frame_sample(start, f) / FRAME_SHIFT;
            if g >= total || frame_sample(start, f) >= x.len() {
                continue;
            }
            voices[g] += on.iter().filter(|v| **v).count() as f32;
            heard[g] += 1.0;
            for s in 0..LOCAL {
                if on[s]
                    && let Some(k) = keys.iter().position(|k| *k == (w, s))
                {
                    votes[g][groups[k]] += 1.0;
                }
            }
        }
    }
    let mut active = vec![vec![false; total]; people];
    for g in 0..total {
        let n = if heard[g] > 0.0 {
            (voices[g] / heard[g] + 0.5) as usize
        } else {
            0
        };
        let mut order: Vec<usize> = (0..people).filter(|&p| votes[g][p] > 0.0).collect();
        order.sort_by(|a, b| votes[g][*b].total_cmp(&votes[g][*a]));
        for &p in order.iter().take(n) {
            active[p][g] = true;
        }
    }
    let seconds = |g: usize| offset + g as f64 * FRAME_SHIFT as f64 / RATE;
    let mut turns = Vec::new();
    for (p, on) in active.iter().enumerate() {
        let mut runs: Vec<(f64, f64)> = Vec::new();
        let mut g = 0;
        while g < total {
            if on[g] {
                let a = g;
                while g < total && on[g] {
                    g += 1;
                }
                let (from, to) = (seconds(a), seconds(g));
                match runs.last_mut() {
                    Some(last) if from - last.1 < SHORTEST_GAP => last.1 = to,
                    _ => runs.push((from, to)),
                }
            }
            g += 1;
        }
        turns.extend(
            runs.into_iter()
                .filter(|(a, b)| b - a >= SHORTEST_TURN)
                .map(|(from, to)| Turn {
                    speaker: p,
                    from,
                    to,
                }),
        );
    }
    Ok(named(turns, people))
}

/// Numbers the people in order of first speaking, from 1, and sums their time and the time two spoke at once.
fn named(mut turns: Vec<Turn>, people: usize) -> Speakers {
    turns.sort_by(|a, b| a.from.total_cmp(&b.from));
    let mut order: Vec<usize> = Vec::new();
    for t in &turns {
        if !order.contains(&t.speaker) {
            order.push(t.speaker);
        }
    }
    let _ = people;
    let round = |v: f64| (v * 100.0).round() / 100.0;
    let turns: Vec<Turn> = turns
        .iter()
        .map(|t| Turn {
            speaker: order.iter().position(|p| *p == t.speaker).unwrap_or(0) + 1,
            from: round(t.from),
            to: round(t.to),
        })
        .collect();
    let mut talk = vec![0.0; order.len()];
    for t in &turns {
        talk[t.speaker - 1] += t.to - t.from;
    }
    let mut overlap = 0.0;
    for (i, a) in turns.iter().enumerate() {
        for b in &turns[i + 1..] {
            if b.speaker != a.speaker {
                overlap += (a.to.min(b.to) - a.from.max(b.from)).max(0.0);
            }
        }
    }
    Speakers {
        count: order.len(),
        talk_seconds: talk
            .into_iter()
            .map(|t| (t * 10.0_f64).round() / 10.0)
            .collect(),
        overlap_seconds: (overlap * 10.0).round() / 10.0,
        turns,
    }
}

/// Joins prints that sound like the same person: average linkage on cosine likeness, until no two groups are at
/// least [`SAME`] alike. Answers each print's group, numbered from 0.
fn cluster(prints: &[Vec<f32>]) -> Vec<usize> {
    let n = prints.len();
    let dot = |a: &[f32], b: &[f32]| a.iter().zip(b).map(|(x, y)| x * y).sum::<f32>();
    let mut like: Vec<Vec<f32>> = (0..n)
        .map(|i| (0..n).map(|j| dot(&prints[i], &prints[j])).collect())
        .collect();
    let mut size = vec![1.0f32; n];
    let mut alive = vec![true; n];
    let mut owner: Vec<usize> = (0..n).collect();
    loop {
        let mut best = (SAME, usize::MAX, usize::MAX);
        for i in 0..n {
            if !alive[i] {
                continue;
            }
            for j in i + 1..n {
                if alive[j] && like[i][j] >= best.0 {
                    best = (like[i][j], i, j);
                }
            }
        }
        let (_, i, j) = best;
        if i == usize::MAX {
            break;
        }
        for k in 0..n {
            if alive[k] && k != i && k != j {
                let v = (like[i][k] * size[i] + like[j][k] * size[j]) / (size[i] + size[j]);
                like[i][k] = v;
                like[k][i] = v;
            }
        }
        size[i] += size[j];
        alive[j] = false;
        owner.iter_mut().filter(|o| **o == j).for_each(|o| *o = i);
    }
    let mut names: Vec<usize> = Vec::new();
    owner
        .iter()
        .map(|o| {
            if let Some(p) = names.iter().position(|n| n == o) {
                p
            } else {
                names.push(*o);
                names.len() - 1
            }
        })
        .collect()
}

const MELS: usize = 80;
const FFT: usize = 512;
const FRAME: usize = 400;
const HOP: usize = 160;

/// Kaldi-style log mel filter bank (25 ms frames every 10 ms, Povey window, 80 bands from 20 Hz to 7.6 kHz), each band
/// with its mean taken away: what the voice print model was trained on.
fn fbank(x: &[f32]) -> Vec<f32> {
    if x.len() < FRAME {
        return Vec::new();
    }
    let frames = 1 + (x.len() - FRAME) / HOP;
    let window: Vec<f32> = (0..FRAME)
        .map(|i| {
            (0.5 - 0.5 * (2.0 * std::f32::consts::PI * i as f32 / (FRAME - 1) as f32).cos())
                .powf(0.85)
        })
        .collect();
    let bank = mel_bank();
    let fft = RealFftPlanner::<f32>::new().plan_fft_forward(FFT);
    let mut input = fft.make_input_vec();
    let mut spectrum = fft.make_output_vec();
    let mut out = vec![0.0f32; frames * MELS];
    for f in 0..frames {
        let frame = &x[f * HOP..f * HOP + FRAME];
        let mean = frame.iter().sum::<f32>() / FRAME as f32;
        let mut prev = frame[0] - mean;
        input.iter_mut().for_each(|v| *v = 0.0);
        for i in 0..FRAME {
            let v = frame[i] - mean;
            let emphasised = if i == 0 {
                v - 0.97 * v
            } else {
                v - 0.97 * prev
            };
            prev = v;
            input[i] = emphasised * window[i];
        }
        let _ = fft.process(&mut input, &mut spectrum);
        let power: Vec<f32> = spectrum.iter().map(|c| c.norm_sqr()).collect();
        for (m, weights) in bank.iter().enumerate() {
            let e: f32 = weights.iter().map(|(k, w)| power[*k] * w).sum();
            out[f * MELS + m] = e.max(f32::EPSILON).ln();
        }
    }
    for m in 0..MELS {
        let mean = (0..frames).map(|f| out[f * MELS + m]).sum::<f32>() / frames as f32;
        (0..frames).for_each(|f| out[f * MELS + m] -= mean);
    }
    out
}

/// Kaldi's triangular mel filters: for each band, its FFT bins and their weights.
fn mel_bank() -> Vec<Vec<(usize, f32)>> {
    let mel = |f: f64| 1127.0 * (1.0 + f / 700.0).ln();
    let (low, high) = (mel(20.0), mel(RATE / 2.0 - 400.0));
    let delta = (high - low) / (MELS + 1) as f64;
    (0..MELS)
        .map(|b| {
            let (left, centre, right) = (
                low + b as f64 * delta,
                low + (b + 1) as f64 * delta,
                low + (b + 2) as f64 * delta,
            );
            (0..FFT / 2)
                .filter_map(|k| {
                    let m = mel(k as f64 * RATE / FFT as f64);
                    if m <= left || m >= right {
                        return None;
                    }
                    let w = if m <= centre {
                        (m - left) / (centre - left)
                    } else {
                        (right - m) / (right - centre)
                    };
                    Some((k, w as f32))
                })
                .collect()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prints_alike_join_and_others_stay_apart() {
        let unit = |v: Vec<f32>| {
            let l = v.iter().map(|a| a * a).sum::<f32>().sqrt();
            v.into_iter().map(|a| a / l).collect::<Vec<f32>>()
        };
        let a = unit(vec![1.0, 0.1, 0.0]);
        let a2 = unit(vec![0.9, 0.2, 0.05]);
        let b = unit(vec![0.0, 1.0, 0.1]);
        let b2 = unit(vec![0.1, 0.95, 0.0]);
        assert_eq!(
            cluster(&[a.clone(), b.clone(), a2, b2, a]),
            vec![0, 1, 0, 1, 0]
        );
        assert!(cluster(&[]).is_empty());
    }

    #[test]
    fn turns_are_numbered_by_who_spoke_first_and_overlap_is_counted() {
        let s = named(
            vec![
                Turn {
                    speaker: 4,
                    from: 3.0,
                    to: 6.0,
                },
                Turn {
                    speaker: 2,
                    from: 0.0,
                    to: 3.5,
                },
            ],
            5,
        );
        assert_eq!(s.count, 2);
        assert_eq!(
            s.turns[0],
            Turn {
                speaker: 1,
                from: 0.0,
                to: 3.5
            }
        );
        assert_eq!(s.turns[1].speaker, 2);
        assert_eq!(s.talk_seconds, vec![3.5, 3.0]);
        assert!((s.overlap_seconds - 0.5).abs() < 1e-9);
    }

    #[test]
    fn the_filter_bank_follows_a_tone_from_band_to_band() {
        let mut x = crate::hear::frames::tests::tone(&[300.0], 1.0, RATE, 0.5);
        x.extend(crate::hear::frames::tests::tone(&[3000.0], 1.0, RATE, 0.5));
        let f = fbank(&x);
        let frames = f.len() / MELS;
        assert_eq!(frames, 198);
        let bank = mel_bank();
        let band = |hz: f64| {
            let bin = (hz * FFT as f64 / RATE).round() as usize;
            (0..MELS).max_by(|&a, &b| {
                let w = |m: usize| {
                    bank[m]
                        .iter()
                        .find(|(k, _)| *k == bin)
                        .map_or(0.0, |(_, w)| *w)
                };
                w(a).total_cmp(&w(b))
            })
        };
        let (low, high) = (band(300.0).unwrap_or(0), band(3000.0).unwrap_or(0));
        assert!(low < high);
        let at = |frame: usize, m: usize| f[frame * MELS + m];
        assert!(at(40, low) > 0.0 && at(40, high) < 0.0);
        assert!(at(160, low) < 0.0 && at(160, high) > 0.0);
    }

    #[test]
    fn silence_has_nobody_in_it() {
        let windows = segment(&vec![0.0f32; 16_000 * 3]).unwrap_or_default();
        assert_eq!(windows.len(), 1);
        assert_eq!(windows[0].len(), 589);
        assert!(windows[0].iter().all(|f| f.iter().all(|v| !v)));
    }
}
