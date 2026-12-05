//! One drum hit on one of the kit's sixteen pads (General MIDI's notes 36 to 51). The kick and the toms are a sine falling
//! in pitch; the others are noise through a filter (high-pass for the hats and cymbals, band-pass for the snares, clap
//! and rim), each dying away exponentially.
//! The kit's tune, decay and tone and the drum's own pad (tune, decay, level, pan) shape it.

use crate::param::Param;
use crate::song::{Kit, Pad};
use crate::voice::pan_gains;
use std::f64::consts::TAU;

/// How long the window's noise lasts: a hit longer than this goes quiet when its noise runs out.
const NOISE_SECONDS: f64 = 0.5;

#[derive(Debug, Clone)]
enum Body {
    /// A sine, its frequency swept by a value.
    Sine { phase: f64 },
    /// Noise through a two-pole filter, the Web Audio way: high-pass (Q 1 in dB) or band-pass (Q 1).
    Noise {
        high: bool,
        freq: f64,
        seed: u32,
        x1: f64,
        x2: f64,
        y1: f64,
        y2: f64,
    },
    /// The pad's Drum Synth (ds.rs), in stereo.
    Synth(Box<crate::ds::Voice>),
}

/// How long a choked hit takes to fade out, in seconds.
const CHOKE_FADE: f64 = 0.004;

#[derive(Debug, Clone)]
pub struct Hit {
    body: Body,
    freq: Param,
    gain: Param,
    /// Left and right levels from the drum's pan.
    sides: (f64, f64),
    end: f64,
    time: f64,
    /// Samples into the block it starts in: it starts there the first time it is played.
    wait: usize,
    /// Its pad's choke group (0 none), and when another in the group cut it off, in its own seconds.
    choke: u8,
    cut: Option<f64>,
    /// The pad it was struck on.
    pitch: u8,
}

impl Hit {
    /// A hit of the drum at `pitch` through `kit`, with the drum's own `pad`. `seed` varies the noise.
    #[must_use]
    pub fn new(pitch: u8, velocity: f64, kit: Kit, pad: &Pad, seed: u32) -> Hit {
        let tune = 2f64.powf((kit.tune + pad.tune).clamp(-24.0, 24.0) / 12.0);
        let decay = kit.decay * pad.decay;
        let bright = 2f64.powf((kit.tone - 0.5) * 2.0);
        let velocity = velocity.clamp(0.0, 1.0) * pad.level;
        let sides = pan_gains(pad.pan);
        let choke = pad.choke_group().unwrap_or(0);
        if let Some(synth) = &pad.synth {
            let voice = crate::ds::Voice::new(synth, velocity, tune, decay, seed);
            let end = voice.end;
            return Hit {
                body: Body::Synth(Box::new(voice)),
                freq: Param::new(0.0),
                gain: Param::new(1.0),
                sides,
                end,
                time: 0.0,
                wait: 0,
                choke,
                cut: None,
                pitch,
            };
        }
        // The kick and the toms (General MIDI's six, low to high): a sine falling in pitch.
        let tom = match pitch {
            41 => Some(150.0),
            43 => Some(185.0),
            45 => Some(220.0),
            47 => Some(260.0),
            48 => Some(310.0),
            50 => Some(370.0),
            _ => None,
        };
        if pitch == 36 || tom.is_some() {
            let (high, low) = tom.map_or((140.0, 45.0), |f| (f, f * 90.0 / 220.0));
            let ring = 0.35 * decay;
            let freq = Param::new(high * tune)
                .set(high * tune, 0.0)
                .exponential(low * tune, 0.15 * decay);
            let gain = Param::new(velocity)
                .set(velocity, 0.0)
                .exponential(0.001, ring);
            return Hit {
                body: Body::Sine { phase: 0.0 },
                freq,
                gain,
                sides,
                end: ring + 0.05,
                time: 0.0,
                wait: 0,
                choke,
                cut: None,
                pitch,
            };
        }
        // The rest are noise: the hats, pedal hat, crash and ride through a high-pass; the snares, clap and rim through
        // a band-pass. The crash and ride ring on past the window's half second of noise.
        let cymbal = pitch == 49 || pitch == 51;
        let hat = matches!(pitch, 42 | 44 | 46) || cymbal;
        let (base, seconds, loud) = match pitch {
            46 => (7000.0, 0.3, 0.35),
            42 => (7000.0, 0.05, 0.35),
            44 => (6000.0, 0.035, 0.3),
            49 => (5000.0, 1.6, 0.3),
            51 => (9000.0, 0.9, 0.22),
            39 => (1500.0, 0.18, 0.7),
            37 => (2600.0, 0.035, 0.75),
            40 => (2200.0, 0.14, 0.7),
            _ => (1800.0, 0.18, 0.7),
        };
        let len = seconds * decay;
        let level = velocity * loud;
        let gain = Param::new(level).set(level, 0.0).exponential(0.001, len);
        let body = Body::Noise {
            high: hat,
            freq: (base * tune * bright).min(16_000.0),
            seed: seed | 1,
            x1: 0.0,
            x2: 0.0,
            y1: 0.0,
            y2: 0.0,
        };
        let most = if cymbal {
            4.0 * decay.max(1.0)
        } else {
            NOISE_SECONDS
        };
        Hit {
            body,
            freq: Param::new(0.0),
            gain,
            sides,
            end: (len + 0.05).min(most),
            time: 0.0,
            wait: 0,
            choke,
            cut: None,
            pitch,
        }
    }

    /// The same hit, starting `samples` into the block it is next played in.
    /// Where in a block of `n` samples it starts (`n` when not in this one), counting that block off its wait.
    pub fn wait_within(&mut self, n: usize) -> usize {
        let wait = self.wait.min(n);
        self.wait -= wait;
        wait
    }

    #[must_use]
    pub fn waiting(mut self, samples: usize) -> Hit {
        self.wait = samples;
        self
    }

    /// Where in this block it starts (0 once it has started), taken so the next block starts at its beginning.
    pub fn take_wait(&mut self) -> usize {
        std::mem::take(&mut self.wait)
    }

    /// The pad it was struck on.
    #[must_use]
    pub fn pitch(&self) -> u8 {
        self.pitch
    }

    /// Its choke group, 0 for none.
    #[must_use]
    pub fn choke_group(&self) -> u8 {
        self.choke
    }

    /// Cut off by another hit in its choke group starting `offset` samples into the block this one plays next (Live 12
    /// manual, 25.6): it fades out quickly from there.
    pub fn choke_at(&mut self, offset: usize, rate: f64) {
        let at = self.time + offset.saturating_sub(self.wait) as f64 / rate;
        if self.cut.is_none_or(|c| at < c) {
            self.cut = Some(at);
            self.end = self.end.min(at + CHOKE_FADE);
        }
    }

    #[must_use]
    pub fn done(&self) -> bool {
        self.time >= self.end
    }

    /// Adds the next samples of the hit into `left` and `right` (the same length).
    pub fn add_to(&mut self, left: &mut [f32], right: &mut [f32], rate: f64) {
        let dt = 1.0 / rate;
        // The filter does not move during a hit: its coefficients are worked out once a block.
        let coefficients = match &self.body {
            Body::Noise { high, freq, .. } => Some(filter(*high, *freq, rate)),
            Body::Sine { .. } | Body::Synth(_) => None,
        };
        for (l, r) in left.iter_mut().zip(right.iter_mut()) {
            if self.done() {
                return;
            }
            let (x, xr) = match &mut self.body {
                Body::Synth(v) => v.next(rate),
                Body::Sine { phase } => {
                    let y = (TAU * *phase).sin();
                    *phase = (*phase + self.freq.at(self.time) * dt).fract();
                    (y, y)
                }
                Body::Noise {
                    seed,
                    x1,
                    x2,
                    y1,
                    y2,
                    ..
                } => {
                    // xorshift: white noise from -1 to 1, as the window's random buffer is.
                    *seed ^= *seed << 13;
                    *seed ^= *seed >> 17;
                    *seed ^= *seed << 5;
                    let x = f64::from(*seed) / f64::from(u32::MAX) * 2.0 - 1.0;
                    let [b0, b1, b2, a1, a2] = coefficients.unwrap_or_default();
                    let y = b0 * x + b1 * *x1 + b2 * *x2 - a1 * *y1 - a2 * *y2;
                    (*x2, *x1, *y2, *y1) = (*x1, x, *y1, y);
                    (y, y)
                }
            };
            let fade = self.cut.map_or(1.0, |c| {
                (1.0 - (self.time - c) / CHOKE_FADE).clamp(0.0, 1.0)
            });
            let g = self.gain.at(self.time) * fade;
            *l += (x * g * self.sides.0) as f32;
            *r += (xr * g * self.sides.1) as f32;
            self.time += dt;
        }
    }
}

/// The Web Audio high-pass (Q 1, in dB) or band-pass (Q 1) at `freq`, divided through by a0.
fn filter(high: bool, freq: f64, rate: f64) -> [f64; 5] {
    let w0 = TAU * (freq / rate).clamp(1e-5, 0.4999);
    let (sin, cos) = w0.sin_cos();
    let q = if high { 10f64.powf(1.0 / 20.0) } else { 1.0 };
    let alpha = sin / (2.0 * q);
    let a0 = 1.0 + alpha;
    let (b0, b1, b2) = if high {
        ((1.0 + cos) / 2.0, -(1.0 + cos), (1.0 + cos) / 2.0)
    } else {
        (alpha, 0.0, -alpha)
    };
    [
        b0 / a0,
        b1 / a0,
        b2 / a0,
        -2.0 * cos / a0,
        (1.0 - alpha) / a0,
    ]
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn run(mut hit: Hit, seconds: f64) -> (Vec<f32>, Vec<f32>) {
        let n = (seconds * 48_000.0) as usize;
        let (mut l, mut r) = (vec![0.0; n], vec![0.0; n]);
        hit.add_to(&mut l, &mut r, 48_000.0);
        (l, r)
    }

    fn rms(s: &[f32]) -> f64 {
        (s.iter().map(|x| f64::from(*x).powi(2)).sum::<f64>() / s.len().max(1) as f64).sqrt()
    }

    #[test]
    fn a_kick_falls_in_pitch_and_dies_away() {
        let (l, r) = run(Hit::new(36, 1.0, Kit::default(), &Pad::default(), 1), 0.5);
        assert_eq!(l, r);
        let peak = l.iter().fold(0.0f32, |m, x| m.max(x.abs()));
        assert!(peak > 0.9 && peak <= 1.0, "{peak}");
        assert!(rms(&l[..2400]) > 10.0 * rms(&l[16_000..16_800]));
        assert!(
            l[19_300..].iter().all(|x| *x == 0.0),
            "silent after its ring"
        );
    }

    #[test]
    fn a_closed_hat_is_short_and_a_panned_drum_leans_to_its_side() {
        let (l, _) = run(Hit::new(42, 1.0, Kit::default(), &Pad::default(), 7), 0.2);
        assert!(rms(&l[..1200]) > 0.01);
        assert!(l[4_900..].iter().all(|x| *x == 0.0));
        let pad = Pad {
            pan: -1.0,
            ..Pad::default()
        };
        let (l, r) = run(Hit::new(38, 1.0, Kit::default(), &pad, 7), 0.2);
        assert!(rms(&l) > 0.01 && rms(&r) < 1e-6);
    }

    #[test]
    fn a_pad_with_a_drum_synth_plays_it_and_a_choked_hit_fades_out_at_once() {
        let pad = Pad {
            synth: Some(crate::ds::DrumSynth::Clang(crate::ds::Clang::default())),
            ..Pad::default()
        };
        let (synth, _) = run(Hit::new(36, 1.0, Kit::default(), &pad, 5), 0.1);
        let (kick, _) = run(Hit::new(36, 1.0, Kit::default(), &Pad::default(), 5), 0.1);
        assert!(rms(&synth) > 0.01 && synth != kick);
        let open = Pad {
            choke: 1,
            ..Pad::default()
        };
        let mut hat = Hit::new(46, 1.0, Kit::default(), &open, 7);
        assert_eq!(hat.choke_group(), 1);
        hat.choke_at(480, 48_000.0);
        let (l, _) = run(hat, 0.2);
        assert!(rms(&l[..400]) > 0.01);
        assert!(
            l[480 + 200..].iter().all(|x| *x == 0.0),
            "silent once the fade is through"
        );
    }

    #[test]
    fn a_longer_decay_rings_longer_and_level_scales_it() {
        let short = run(Hit::new(38, 1.0, Kit::default(), &Pad::default(), 3), 0.5).0;
        let long = run(
            Hit::new(
                38,
                1.0,
                Kit {
                    decay: 2.0,
                    ..Kit::default()
                },
                &Pad::default(),
                3,
            ),
            0.5,
        )
        .0;
        assert!(rms(&long[9000..12_000]) > 3.0 * rms(&short[9000..12_000]));
        let half = run(
            Hit::new(
                38,
                1.0,
                Kit::default(),
                &Pad {
                    level: 0.5,
                    ..Pad::default()
                },
                3,
            ),
            0.1,
        )
        .0;
        let full = run(Hit::new(38, 1.0, Kit::default(), &Pad::default(), 3), 0.1).0;
        // The fall is to a fixed 0.001, as the window's, so half the level is a little more than half as loud.
        let ratio = rms(&half) / rms(&full);
        assert!(ratio > 0.5 && ratio < 0.75, "{ratio}");
    }

    #[test]
    fn the_sixteen_pads_each_sound_the_toms_rise_and_the_cymbals_ring_longest() {
        let kit = Kit {
            tune: 0.0,
            decay: 1.0,
            tone: 0.5,
        };
        let pad = Pad::default();
        let length = |pitch: u8| {
            let (l, _) = run(Hit::new(pitch, 1.0, kit, &pad, 7), 4.0);
            l.iter().rposition(|x| x.abs() > 1e-3).unwrap_or(0) as f64 / 48_000.0
        };
        for pitch in 36..=51 {
            let (l, _) = run(Hit::new(pitch, 1.0, kit, &pad, 7), 0.05);
            assert!(rms(&l) > 0.01, "pad {pitch} is silent");
        }
        // Each tom is higher than the one below it: count zero crossings in its first 50 ms.
        let crossings = |pitch: u8| {
            let (l, _) = run(Hit::new(pitch, 1.0, kit, &pad, 7), 0.05);
            l.windows(2)
                .filter(|w| (w[0] < 0.0) != (w[1] < 0.0))
                .count()
        };
        let toms = [41, 43, 45, 47, 48, 50].map(crossings);
        assert!(toms.windows(2).all(|w| w[1] > w[0]), "{toms:?}");
        assert!(
            length(49) > 1.0 && length(51) > 0.5,
            "crash {} ride {}",
            length(49),
            length(51)
        );
        assert!(length(44) < length(42) + 0.01 && length(42) < 0.1);
    }
}
