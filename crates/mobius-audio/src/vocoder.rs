//! Complex and Complex Pro warping (Live 12 manual, 9.3 "Warp Modes"): a phase vocoder for whole mixes, where the
//! granular modes smear chords and drums together. Each frame of the clip is taken apart into its frequencies, and each
//! frequency's phase is carried on from the frame before by as far as it turns in the file, so a stretched sound keeps
//! its pitch without the flutter of grains. Peaks lock the bins around them to their own phase (identity phase locking,
//! Laroche and Dolson 1999), which keeps a note's partials together. Stereo is carried on the sum of the two sides,
//! each side keeping its own difference from it, so the stereo picture holds.
//!
//! It reads the file at the song's rate (resampling as it reads), so a file at another rate plays at its own pitch,
//! and reads it faster or slower for a transposed clip: the phases follow, so the pitch moves and the timing does not.
//! Everything is made up front; [`Vocoder::next`] allocates nothing.

use realfft::num_complex::Complex32;
use realfft::{ComplexToReal, RealFftPlanner, RealToComplex};
use std::f32::consts::PI;
use std::sync::Arc;

/// The largest frame: Complex Pro's.
const MOST: usize = 4096;
/// Samples between frames, as the song plays them.
const HOP: usize = 512;

/// A size's forward and inverse transforms.
type Plan = (Arc<dyn RealToComplex<f32>>, Arc<dyn ComplexToReal<f32>>);

/// A phase vocoder for one playing clip.
pub struct Vocoder {
    /// The song's sample rate, and the frame size now in use (2048 for Complex, 4096 for Complex Pro).
    rate: f64,
    n: usize,
    plans: [Plan; 2],
    window: Vec<f32>,
    input: Vec<f32>,
    /// This frame's spectrum of the left, the right and their sum, and the sum's a hop before.
    left: Vec<Complex32>,
    right: Vec<Complex32>,
    mid: Vec<Complex32>,
    before: Vec<Complex32>,
    scratch: Vec<Complex32>,
    /// The phase each frequency of the sum has reached in what is played, and the phase given to each.
    phase: Vec<f32>,
    locked: Vec<f32>,
    peaks: Vec<usize>,
    /// What the frames add up to, from the next sample on, for each side.
    out: [Vec<f32>; 2],
    /// Samples played since the last frame, and the beat the last one was at (NaN before any).
    at: usize,
    beat: f64,
    fresh: bool,
}

impl Vocoder {
    /// Ready to play at `rate` (the song's).
    #[must_use]
    pub fn new(rate: f64) -> Vocoder {
        let mut planner = RealFftPlanner::<f32>::new();
        let plan = |n: usize, planner: &mut RealFftPlanner<f32>| {
            (planner.plan_fft_forward(n), planner.plan_fft_inverse(n))
        };
        let plans = [plan(MOST / 2, &mut planner), plan(MOST, &mut planner)];
        let scratch = plans
            .iter()
            .map(|(f, i)| f.get_scratch_len().max(i.get_scratch_len()))
            .max()
            .unwrap_or(0);
        let bins = MOST / 2 + 1;
        Vocoder {
            rate,
            n: MOST / 2,
            plans,
            window: vec![0.0; MOST],
            input: vec![0.0; MOST],
            left: vec![Complex32::default(); bins],
            right: vec![Complex32::default(); bins],
            mid: vec![Complex32::default(); bins],
            before: vec![Complex32::default(); bins],
            scratch: vec![Complex32::default(); scratch],
            phase: vec![0.0; bins],
            locked: vec![0.0; bins],
            peaks: Vec::with_capacity(bins),
            out: [vec![0.0; MOST], vec![0.0; MOST]],
            at: HOP,
            beat: f64::NAN,
            fresh: true,
        }
    }

    /// The song's sample rate it plays at.
    #[must_use]
    pub fn rate(&self) -> f64 {
        self.rate
    }

    /// Starts afresh at the next sample (after a seek, or round a loop).
    pub fn reset(&mut self) {
        self.beat = f64::NAN;
    }

    /// The next sample of the clip, left and right, at `beat` of it.
    /// - `pro` picks Complex Pro's longer frame;
    /// - `per_beat` is the song's samples in a beat now;
    /// - `speed` reads the file faster (above 1) or slower, for a transposed clip;
    /// - `frame` gives the file's frame at a beat of the clip, and `read` the sound at a frame of the file.
    #[allow(clippy::too_many_arguments)]
    pub fn next(
        &mut self,
        beat: f64,
        pro: bool,
        per_beat: f64,
        speed: f64,
        file_rate: f64,
        frame: impl Fn(f64) -> f64,
        read: impl Fn(f64) -> (f32, f32),
    ) -> (f32, f32) {
        let n = if pro { MOST } else { MOST / 2 };
        let step = 1.0 / per_beat.max(1e-9);
        // A jump (a seek, round a loop, or a change of size) starts it afresh, its frames before laid in first so it
        // comes in at once rather than fading up.
        let jumped =
            self.beat.is_nan() || n != self.n || (beat - (self.beat + step)).abs() > 64.0 * step;
        self.beat = beat;
        if jumped {
            self.n = n;
            for (i, w) in self.window.iter_mut().enumerate() {
                *w = if i < n {
                    (PI * i as f32 / n as f32).sin().powi(2)
                } else {
                    0.0
                };
            }
            for out in &mut self.out {
                out.fill(0.0);
            }
            self.fresh = true;
            for back in (1..n / HOP).rev() {
                self.frame(
                    beat,
                    -((back * HOP) as isize),
                    step,
                    speed,
                    file_rate,
                    &frame,
                    &read,
                );
            }
            self.frame(beat, 0, step, speed, file_rate, &frame, &read);
            self.at = 0;
        } else if self.at >= HOP {
            for out in &mut self.out {
                out.copy_within(HOP..self.n, 0);
                out[self.n - HOP..self.n].fill(0.0);
            }
            self.frame(beat, 0, step, speed, file_rate, &frame, &read);
            self.at = 0;
        }
        let sample = (self.out[0][self.at], self.out[1][self.at]);
        self.at += 1;
        sample
    }

    /// Adds a frame starting `offset` samples from the next one, read where the warp puts the clip's beat at its middle.
    #[allow(clippy::too_many_arguments)]
    fn frame(
        &mut self,
        beat: f64,
        offset: isize,
        step: f64,
        speed: f64,
        file_rate: f64,
        frame: &impl Fn(f64) -> f64,
        read: &impl Fn(f64) -> (f32, f32),
    ) {
        let n = self.n;
        let half = (n / 2) as f64;
        // The file's frames in one of the song's samples, read at `speed`.
        let pace = file_rate / self.rate * speed;
        let middle = frame(beat + (offset as f64 + half) * step);
        let start = middle - half * pace;
        let (forward, inverse) = self.plans[usize::from(n == MOST)].clone();
        let bins = n / 2 + 1;
        // The two sides now, and their sum a hop before (as far as the file turns in a hop of what is played).
        let spectrum = |from: f64,
                        side: usize,
                        out: &mut Vec<Complex32>,
                        input: &mut Vec<f32>,
                        window: &[f32],
                        scratch: &mut Vec<Complex32>| {
            for (i, x) in input[..n].iter_mut().enumerate() {
                let (l, r) = read(from + i as f64 * pace);
                *x = window[i]
                    * if side == 0 {
                        l
                    } else if side == 1 {
                        r
                    } else {
                        l + r
                    };
            }
            let _ = forward.process_with_scratch(&mut input[..n], &mut out[..bins], scratch);
        };
        spectrum(
            start,
            0,
            &mut self.left,
            &mut self.input,
            &self.window,
            &mut self.scratch,
        );
        spectrum(
            start,
            1,
            &mut self.right,
            &mut self.input,
            &self.window,
            &mut self.scratch,
        );
        spectrum(
            start - HOP as f64 * pace,
            2,
            &mut self.before,
            &mut self.input,
            &self.window,
            &mut self.scratch,
        );
        for k in 0..bins {
            self.mid[k] = self.left[k] + self.right[k];
        }
        // Each frequency's phase carried on by as far as it turned in the file over a hop.
        for k in 0..bins {
            let now = self.mid[k].arg();
            self.phase[k] = if self.fresh {
                now
            } else {
                wrap(self.phase[k] + now - self.before[k].arg())
            };
        }
        self.fresh = false;
        // The peaks, and each bin locked to the nearest one: it keeps its own phase difference from it.
        self.peaks.clear();
        let level = |k: usize| self.mid[k].norm_sqr();
        for k in 0..bins {
            let l = level(k);
            if l > 1e-12
                && (k < 2 || l > level(k - 1).max(level(k - 2)))
                && (k + 2 >= bins || l >= level(k + 1).max(level(k + 2)))
            {
                self.peaks.push(k);
            }
        }
        if self.peaks.is_empty() {
            self.locked[..bins].copy_from_slice(&self.phase[..bins]);
        } else {
            let mut p = 0;
            for k in 0..bins {
                while p + 1 < self.peaks.len() && self.peaks[p + 1] <= k {
                    p += 1;
                }
                // The nearer of the peak at or below and the one above.
                let near = match self.peaks.get(p + 1) {
                    Some(&above) if above - k < k.abs_diff(self.peaks[p]) => above,
                    _ => self.peaks[p],
                };
                self.locked[k] = self.phase[near] + self.mid[k].arg() - self.mid[near].arg();
            }
            // A peak carries its locked phase on.
            for &k in &self.peaks {
                self.phase[k] = self.locked[k];
            }
        }
        // Each side: its own size and its own difference from the sum's phase, about the phase given to the sum.
        let scale = 1.0 / (n as f32 * 0.375 * (n / HOP) as f32);
        for (side, out) in self.out.iter_mut().enumerate() {
            let source = if side == 0 { &self.left } else { &self.right };
            // (The sum a hop before is done with: its room takes the side's spectrum to turn back into sound.)
            for (k, (to, from)) in self.before[..bins]
                .iter_mut()
                .zip(source.iter())
                .enumerate()
            {
                *to = Complex32::from_polar(
                    from.norm(),
                    self.locked[k] + from.arg() - self.mid[k].arg(),
                );
            }
            // The lowest and highest bins are real only.
            self.before[0].im = 0.0;
            self.before[bins - 1].im = 0.0;
            let _ = inverse.process_with_scratch(
                &mut self.before[..bins],
                &mut self.input[..n],
                &mut self.scratch,
            );
            for i in 0..n {
                let to = offset + i as isize;
                if to >= 0 && (to as usize) < n {
                    out[to as usize] += self.input[i] * self.window[i] * scale;
                }
            }
        }
    }
}

/// A phase brought within -π to π.
fn wrap(phase: f32) -> f32 {
    phase - (2.0 * PI) * ((phase + PI) / (2.0 * PI)).floor()
}
