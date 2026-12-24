//! Chorus-Ensemble's Ensemble (Live 12 manual, 29.8 "Chorus-Ensemble": a thick, three-voice chorus): three copies on each
//! side, each a little late by an amount that keeps moving, the three a third of a cycle apart and the sides opposite
//! each other. So a mono synth fills the space between the speakers. The lows stay in the middle, as records keep them.
use std::f64::consts::TAU;

/// The most a copy is late, in seconds, and moved.
const ROOM: f64 = 0.08;
/// Below this the sound stays as it is, in the middle, when the effect has no high-pass of its own (Hz).
const MIDDLE: f64 = 160.0;
/// A second, quicker movement on top of the first, as string machines have: how much quicker, and how much smaller.
const QUICKER: f64 = 9.3;
const SMALLER: f64 = 0.12;
/// How often the movement is worked out, in samples; it goes straight between, as it takes thousands to come round.
const EVERY: u32 = 32;

pub struct Ensemble {
    ring: Vec<[f32; 2]>,
    at: usize,
    phase: [f64; 2],
    /// The lows kept in the middle: a one-pole low-pass twice, per side.
    k: f64,
    low: [[f64; 2]; 2],
    delay: f64,
    /// Where the three copies are (-1 to 1 or so), how far they go in a sample, and how many samples until that is next worked out.
    moved: [f64; 3],
    step: [f64; 3],
    left: u32,
}

impl Ensemble {
    pub fn new(delay: f64, highpass: f64, rate: f64) -> Ensemble {
        let split = if highpass >= 20.0 { highpass } else { MIDDLE };
        let moved = Ensemble::movement([0.0; 2]);
        Ensemble { moved, step: [0.0; 3], left: 0, ring: vec![[0.0; 2]; (ROOM * rate) as usize + 4], at: 0, phase: [0.0; 2], k: 1.0 - (-TAU * split / rate).exp(), low: [[0.0; 2]; 2], delay: delay.clamp(0.001, 0.05) }
    }

    /// Where the three copies are at these phases, a third of the way round from each other.
    fn movement(phase: [f64; 2]) -> [f64; 3] {
        [0.0, 1.0, 2.0].map(|v| (TAU * (phase[0] + v / 3.0)).sin() + SMALLER * (TAU * (phase[1] + v / 3.0)).sin())
    }

    /// One sample, its copies moved by `depth` seconds `hz` times a second.
    pub fn process(&mut self, (l, r): (f32, f32), [depth, hz]: [f64; 2], rate: f64) -> (f32, f32) {
        let len = self.ring.len();
        let mut lows = [0.0; 2];
        let mut into = [0.0f32; 2];
        for (ch, x) in [l, r].into_iter().enumerate() {
            let x = f64::from(x);
            let low = &mut self.low[ch];
            low[0] += (x - low[0]) * self.k;
            low[1] += (low[0] - low[1]) * self.k;
            if low[1].abs() < 1e-20 {
                *low = [0.0; 2];
            }
            lows[ch] = low[1];
            into[ch] = (x - low[1]) as f32;
        }
        self.ring[self.at] = into;
        if self.left == 0 {
            self.left = EVERY;
            let on = f64::from(EVERY) * hz / rate;
            self.phase = [(self.phase[0] + on).fract(), (self.phase[1] + on * QUICKER).fract()];
            let to = Ensemble::movement(self.phase);
            self.step = std::array::from_fn(|v| (to[v] - self.moved[v]) / f64::from(EVERY));
        }
        self.left -= 1;
        for (m, step) in self.moved.iter_mut().zip(self.step) {
            *m += step;
        }
        // The copies come from around the middle of how far they move, so none is ever early.
        let depth = depth.clamp(0.0, 0.01);
        let middle = self.delay.max(depth * (1.0 + SMALLER) + 0.0005);
        let mut out = [0.0; 2];
        for (ch, out) in out.iter_mut().enumerate() {
            // The other side is half a turn on: the same movement the other way.
            let way = if ch == 0 { depth } else { -depth };
            for moved in self.moved {
                let late = (middle + way * moved) * rate;
                let whole = late as usize;
                let frac = late - whole as f64;
                let now = if self.at >= whole { self.at - whole } else { self.at + len - whole };
                let (a, b) = (f64::from(self.ring[now][ch]), f64::from(self.ring[if now == 0 { len - 1 } else { now - 1 }][ch]));
                *out += a + (b - a) * frac;
            }
            // Three copies that don't line up are as loud together as one times the root of three.
            *out = *out / 3f64.sqrt() + lows[ch];
        }
        self.at = (self.at + 1) % len;
        (out[0] as f32, out[1] as f32)
    }
}
