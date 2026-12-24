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

pub struct Ensemble {
    ring: Vec<[f32; 2]>,
    at: usize,
    phase: [f64; 2],
    /// The lows kept in the middle: a one-pole low-pass twice, per side.
    k: f64,
    low: [[f64; 2]; 2],
    delay: f64,
}

impl Ensemble {
    pub fn new(delay: f64, highpass: f64, rate: f64) -> Ensemble {
        let split = if highpass >= 20.0 { highpass } else { MIDDLE };
        Ensemble { ring: vec![[0.0; 2]; (ROOM * rate) as usize + 4], at: 0, phase: [0.0; 2], k: 1.0 - (-TAU * split / rate).exp(), low: [[0.0; 2]; 2], delay: delay.clamp(0.001, 0.05) }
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
        self.phase[0] = (self.phase[0] + hz / rate).fract();
        self.phase[1] = (self.phase[1] + hz * QUICKER / rate).fract();
        // The copies come from around the middle of how far they move, so none is ever early.
        let depth = depth.clamp(0.0, 0.01);
        let middle = self.delay.max(depth * (1.0 + SMALLER) + 0.0005);
        let mut out = [0.0; 2];
        for (ch, out) in out.iter_mut().enumerate() {
            for voice in 0..3 {
                let turn = f64::from(voice) / 3.0 + ch as f64 * 0.5;
                let late = (middle + depth * ((TAU * (self.phase[0] + turn)).sin() + SMALLER * (TAU * (self.phase[1] + turn)).sin())) * rate;
                let whole = late.floor();
                let frac = late - whole;
                let now = self.at + 2 * len - whole as usize;
                let (a, b) = (f64::from(self.ring[now % len][ch]), f64::from(self.ring[(now - 1) % len][ch]));
                *out += a + (b - a) * frac;
            }
            // Three copies that don't line up are as loud together as one times the root of three.
            *out = *out / 3f64.sqrt() + lows[ch];
        }
        self.at = (self.at + 1) % len;
        (out[0] as f32, out[1] as f32)
    }
}
