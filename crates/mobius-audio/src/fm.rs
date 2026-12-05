//! An FM synth: four sine operators, each with its own frequency ratio, level and envelope, wired by one of eight
//! algorithms in which some operators (modulators) bend the phase of others (carriers), whose sound is heard. Operator
//! 4 can feed back into itself. This is the idea behind Live 12's Operator and the four-operator synths before it; the
//! eight algorithms here are Mobius's own, from a plain stack to all four heard side by side.
//!
//! A modulator's level is how far it bends the phase of what it modulates: at 1, by up to four radians, enough for a
//! bright, metallic sound; softer notes bend less, so they are darker, as an FM piano is. A carrier's level is how
//! loud it is.

use serde::{Deserialize, Deserializer};
use std::f64::consts::TAU;

/// The eight ways the operators are wired: for each operator (1 to 4), the operators that modulate it, and which
/// operators are heard. A modulator is always a higher operator than what it modulates, so they are worked out from 4
/// down to 1.
pub const ALGORITHMS: [Algorithm; 8] = [
    // 1. A stack: 4 into 3 into 2 into 1.
    Algorithm {
        mods: [0b0010, 0b0100, 0b1000, 0],
        carriers: 0b0001,
    },
    // 2. 3 and 4 together into 2, into 1.
    Algorithm {
        mods: [0b0010, 0b1100, 0, 0],
        carriers: 0b0001,
    },
    // 3. 3 into 2 into 1, and 4 into 1.
    Algorithm {
        mods: [0b1010, 0b0100, 0, 0],
        carriers: 0b0001,
    },
    // 4. 2 and 3 into 1, 4 into 3.
    Algorithm {
        mods: [0b0110, 0, 0b1000, 0],
        carriers: 0b0001,
    },
    // 5. Two pairs: 2 into 1, 4 into 3; 1 and 3 heard.
    Algorithm {
        mods: [0b0010, 0, 0b1000, 0],
        carriers: 0b0101,
    },
    // 6. 4 into each of 1, 2 and 3, all three heard.
    Algorithm {
        mods: [0b1000, 0b1000, 0b1000, 0],
        carriers: 0b0111,
    },
    // 7. 4 into 3; 1, 2 and 3 heard.
    Algorithm {
        mods: [0, 0, 0b1000, 0],
        carriers: 0b0111,
    },
    // 8. All four heard: an organ of sines.
    Algorithm {
        mods: [0, 0, 0, 0],
        carriers: 0b1111,
    },
];

/// One algorithm: `mods[i]` has a bit for each operator modulating operator `i + 1`; `carriers` a bit for each heard.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Algorithm {
    pub mods: [u8; 4],
    pub carriers: u8,
}

/// One operator: a sine at `ratio` times the note's pitch, at `level` (0 to 1), shaped by its envelope (seconds, and
/// `sustain` 0 to 1).
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FmOperator {
    /// 0.5 to 16 times the note's pitch: whole numbers keep it in tune with the note, others ring like a bell.
    pub ratio: f64,
    pub level: f64,
    pub attack: f64,
    pub decay: f64,
    pub sustain: f64,
    pub release: f64,
}

impl Default for FmOperator {
    fn default() -> FmOperator {
        FmOperator {
            ratio: 1.0,
            level: 0.5,
            attack: 0.005,
            decay: 0.5,
            sustain: 0.6,
            release: 0.3,
        }
    }
}

/// An FM track's settings, as the song file has them (a track's `fm`).
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FmSound {
    /// 1 to 8, see [`ALGORITHMS`].
    pub algorithm: u8,
    /// How much operator 4 feeds back into itself, 0 to 1: from a sine towards a saw and then noise.
    pub feedback: f64,
    /// The low-pass filter after the operators: cutoff in Hz, resonance 0 to 1.
    pub cutoff: f64,
    pub resonance: f64,
    /// Operators 1 to 4 (a file with fewer has the rest at their own settings).
    #[serde(deserialize_with = "four")]
    pub operators: [FmOperator; 4],
}

/// Up to four operators from the file, the rest as [`FmSound::default`] has them.
fn four<'de, D: Deserializer<'de>>(d: D) -> Result<[FmOperator; 4], D::Error> {
    let read = Vec::<FmOperator>::deserialize(d)?;
    let mut out = FmSound::default().operators;
    for (slot, op) in out.iter_mut().zip(read) {
        *slot = op;
    }
    Ok(out)
}

impl Default for FmSound {
    /// An electric piano: two pairs, each a carrier with a modulator at its pitch, the second pair's modulator high up
    /// for the tine's ping.
    fn default() -> FmSound {
        let op = |ratio, level, attack, decay, sustain, release| FmOperator {
            ratio,
            level,
            attack,
            decay,
            sustain,
            release,
        };
        FmSound {
            algorithm: 5,
            feedback: 0.0,
            cutoff: 12_000.0,
            resonance: 0.1,
            operators: [
                op(1.0, 1.0, 0.002, 1.6, 0.0, 0.4),
                op(1.0, 0.45, 0.002, 0.9, 0.1, 0.4),
                op(1.0, 0.5, 0.002, 0.6, 0.0, 0.3),
                op(14.0, 0.25, 0.001, 0.12, 0.0, 0.1),
            ],
        }
    }
}

impl FmSound {
    /// The settings kept to their ranges.
    #[must_use]
    pub fn clamped(self) -> FmSound {
        let fit =
            |v: f64, lo: f64, hi: f64, or: f64| if v.is_finite() { v.clamp(lo, hi) } else { or };
        let d = FmSound::default();
        let mut operators = self.operators;
        for (op, own) in operators.iter_mut().zip(d.operators) {
            *op = FmOperator {
                ratio: fit(op.ratio, 0.5, 16.0, own.ratio),
                level: fit(op.level, 0.0, 1.0, own.level),
                attack: fit(op.attack, 0.0, 10.0, own.attack),
                decay: fit(op.decay, 0.001, 10.0, own.decay),
                sustain: fit(op.sustain, 0.0, 1.0, own.sustain),
                release: fit(op.release, 0.001, 10.0, own.release),
            };
        }
        FmSound {
            algorithm: self.algorithm.clamp(1, 8),
            feedback: fit(self.feedback, 0.0, 1.0, 0.0),
            cutoff: fit(self.cutoff, 30.0, 18_000.0, d.cutoff),
            resonance: fit(self.resonance, 0.0, 1.0, d.resonance),
            operators,
        }
    }

    /// Its algorithm.
    #[must_use]
    pub fn wiring(&self) -> Algorithm {
        ALGORITHMS[usize::from(self.algorithm.clamp(1, 8) - 1)]
    }

    /// How long its note takes to die away once let go: its longest-ringing carrier's release.
    #[must_use]
    pub fn release(&self) -> f64 {
        let a = self.wiring();
        (0..4)
            .filter(|i| a.carriers & (1 << i) != 0)
            .map(|i| self.operators[i].release)
            .fold(0.001, f64::max)
    }
}

/// How far a modulator at level 1 bends the phase of what it modulates, in radians.
const DEPTH: f64 = 4.0;
/// How many samples go by between readings of the envelopes (the level glides between).
const EVERY: usize = 16;

/// An operator's envelope at `t` seconds, the key let go at `off`: up over `attack`, falling to `sustain` (about all the
/// way over `decay`), and from wherever it is when let go, down over `release`.
fn envelope(op: &FmOperator, t: f64, off: f64) -> f64 {
    let held = |t: f64| {
        if t < op.attack {
            t / op.attack
        } else {
            op.sustain + (1.0 - op.sustain) * (-(t - op.attack) / (op.decay / 3.0)).exp()
        }
    };
    if t < off {
        held(t)
    } else {
        held(off) * (-(t - off) / (op.release / 4.0)).exp()
    }
}

/// A note's operators as they sound: their phases, envelope levels and how they glide, and operator 4's last two
/// outputs, for its feedback.
#[derive(Debug, Clone)]
pub struct FmNote {
    sound: FmSound,
    wiring: Algorithm,
    /// How far modulators bend, for how hard the note was played.
    depth: f64,
    /// When the key is let go, in seconds from the note's start.
    pub off: f64,
    phase: [f64; 4],
    env: [f64; 4],
    glide: [f64; 4],
    fed: [f64; 2],
}

impl FmNote {
    #[must_use]
    pub fn new(sound: FmSound, velocity: f64, off: f64) -> FmNote {
        let s = sound.clamped();
        FmNote {
            sound: s,
            wiring: s.wiring(),
            depth: DEPTH * (0.4 + 0.6 * velocity.clamp(0.0, 1.0)),
            off,
            phase: [0.0; 4],
            env: [0.0; 4],
            glide: [0.0; 4],
            fed: [0.0; 2],
        }
    }

    /// The next sample, `i` samples into this run, `time` seconds into the note, at `base` Hz.
    pub fn sample(&mut self, time: f64, base: f64, rate: f64, i: usize) -> f64 {
        if i % EVERY == 0 {
            let ahead = time + EVERY as f64 / rate;
            for (k, op) in self.sound.operators.iter().enumerate() {
                self.glide[k] = (envelope(op, ahead, self.off) - self.env[k]) / EVERY as f64;
            }
        }
        let mut out = [0.0; 4];
        let mut heard = 0.0;
        for k in (0..4).rev() {
            let op = &self.sound.operators[k];
            self.env[k] += self.glide[k];
            let mut bend = 0.0;
            for (j, o) in out.iter().enumerate() {
                if self.wiring.mods[k] & (1 << j) != 0 {
                    bend += o * self.depth;
                }
            }
            if k == 3 && self.sound.feedback > 0.0 {
                bend += self.sound.feedback * 1.5 * (self.fed[0] + self.fed[1]) * 0.5;
            }
            let y = (TAU * self.phase[k] + bend).sin() * op.level * self.env[k].max(0.0);
            out[k] = y;
            if self.wiring.carriers & (1 << k) != 0 {
                heard += y;
            }
            self.phase[k] = (self.phase[k] + base * op.ratio / rate).fract();
        }
        self.fed = [out[3], self.fed[0]];
        heard / f64::from(self.wiring.carriers.count_ones()).sqrt()
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn run(sound: FmSound, seconds: f64) -> Vec<f64> {
        let rate = 48_000.0;
        let mut note = FmNote::new(sound, 1.0, f64::INFINITY);
        (0..(seconds * rate) as usize)
            .map(|i| note.sample(i as f64 / rate, 220.0, rate, i))
            .collect()
    }

    /// How strong `hz` is in `x`, by a single bin of a Fourier sum.
    fn strength(x: &[f64], hz: f64) -> f64 {
        let (mut re, mut im) = (0.0, 0.0);
        for (i, v) in x.iter().enumerate() {
            let a = TAU * hz * i as f64 / 48_000.0;
            re += v * a.cos();
            im += v * a.sin();
        }
        (re * re + im * im).sqrt() / x.len() as f64
    }

    fn held(level: f64, ratio: f64) -> FmOperator {
        FmOperator {
            ratio,
            level,
            attack: 0.0,
            decay: 1.0,
            sustain: 1.0,
            release: 0.1,
        }
    }

    #[test]
    fn a_carrier_alone_is_a_sine_and_a_modulator_adds_sidebands() {
        let plain = FmSound {
            algorithm: 1,
            operators: [
                held(1.0, 1.0),
                held(0.0, 1.0),
                held(0.0, 1.0),
                held(0.0, 1.0),
            ],
            ..FmSound::default()
        };
        let x = run(plain, 0.5);
        assert!(strength(&x, 220.0) > 0.4);
        assert!(strength(&x, 660.0) < 0.001);
        // Operator 2 at twice the pitch modulating 1: sidebands 440 apart around 220 (1100 among them), only odd
        // harmonics, as a square's.
        let bright = FmSound {
            operators: [
                held(1.0, 1.0),
                held(0.6, 2.0),
                held(0.0, 1.0),
                held(0.0, 1.0),
            ],
            ..plain
        };
        let y = run(bright, 0.5);
        assert!(strength(&y, 1100.0) > 0.1, "{}", strength(&y, 1100.0));
        assert!(strength(&y, 880.0) < 0.001);
    }

    #[test]
    fn only_carriers_are_heard_and_each_algorithm_has_one_or_more() {
        for (n, a) in ALGORITHMS.iter().enumerate() {
            assert!(a.carriers != 0, "{n}");
            for (k, m) in a.mods.iter().enumerate() {
                // Only higher operators modulate a lower one.
                assert_eq!(m & ((1 << (k + 1)) - 1), 0, "{n} {k}");
            }
        }
        // In the stack only operator 1 is heard: operator 4 at a pitch of its own adds nothing when nothing it reaches
        // sounds (2 and 3 at level 0 carry no modulation down).
        let stack = FmSound {
            algorithm: 1,
            operators: [
                held(1.0, 1.0),
                held(0.0, 1.0),
                held(0.0, 1.0),
                held(1.0, 3.0),
            ],
            ..FmSound::default()
        };
        assert!(strength(&run(stack, 0.5), 660.0) < 0.001);
        let organ = FmSound {
            algorithm: 8,
            ..stack
        };
        assert!(strength(&run(organ, 0.5), 660.0) > 0.2);
    }

    #[test]
    fn its_envelopes_rise_fall_to_sustain_and_release_from_where_they_are() {
        let op = FmOperator {
            ratio: 1.0,
            level: 1.0,
            attack: 0.1,
            decay: 0.3,
            sustain: 0.5,
            release: 0.4,
        };
        assert!((envelope(&op, 0.05, 1.0) - 0.5).abs() < 1e-9);
        assert!((envelope(&op, 0.1, 1.0) - 1.0).abs() < 1e-9);
        assert!((envelope(&op, 0.9, 1.0) - 0.5).abs() < 0.01);
        // Let go at 0.05, halfway up: it falls from there, a fiftieth left after its release.
        assert!((envelope(&op, 0.05 + 0.4, 0.05) - 0.5 * (-4f64).exp()).abs() < 1e-9);
        // Letting go is heard through the carriers' longest release.
        let s = FmSound::default();
        assert!((s.release() - 0.4).abs() < 1e-9);
    }

    #[test]
    fn a_file_reads_its_operators_and_keeps_them_in_range() {
        let s: FmSound = serde_json::from_str(
            r#"{"algorithm":12,"feedback":3,"operators":[{"ratio":40,"level":0.7}]}"#,
        )
        .unwrap();
        let c = s.clamped();
        assert_eq!(c.algorithm, 8);
        assert_eq!(c.feedback, 1.0);
        assert_eq!(c.operators[0].ratio, 16.0);
        assert_eq!(c.operators[0].level, 0.7);
        assert_eq!(c.operators[3], FmSound::default().operators[3]);
    }
}
