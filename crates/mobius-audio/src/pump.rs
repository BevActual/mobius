//! Pump: a track that ducks on the beat and swells back, the breath of house music, with one knob for how deep. It
//! follows the song's beat by itself, or another track's kick: then it hears that track before its volume and effects,
//! so a kick turned all the way down, there only to be followed, still pumps. What a compressor keyed by a kick does
//! (Live 12 manual, 29.9.1 "Sidechain Parameters"), without a threshold, ratio, attack and release to set.
use serde_json::Value;
use std::f64::consts::{PI, TAU};

/// How long it takes to duck, in seconds: before the beat when it follows the song, so the beat itself lands clear, and
/// long enough not to click.
const DIP: f64 = 0.004;
/// What it follows another track by: below this many Hz, so hats and claps on the same track don't count.
const KICK_HZ: f64 = 150.0;
/// Two kicks nearer than this are one (seconds).
const LEAST_GAP: f64 = 0.05;

/// Hears where sounds start in a level: it rises well over where it last fell to, and is not far quieter than what it
/// has heard lately.
pub(crate) struct Starts {
    env: f64,
    /// The lowest it has been since the last start, and the loudest lately.
    fell: f64,
    loudest: f64,
    down: f64,
    forget: f64,
    since: u32,
    gap: u32,
}

impl Starts {
    pub(crate) fn new(rate: f64) -> Starts {
        Starts { env: 0.0, fell: 0.0, loudest: 0.0, down: (-1.0 / (0.03 * rate)).exp(), forget: (-1.0 / (3.0 * rate)).exp(), since: u32::MAX, gap: (LEAST_GAP * rate) as u32 }
    }

    /// Whether a sound starts at this sample, whose level is `x`.
    pub(crate) fn hear(&mut self, x: f64) -> bool {
        self.env = x.abs().max(self.env * self.down);
        self.loudest = self.env.max(self.loudest * self.forget);
        self.fell = self.fell.min(self.env);
        self.since = self.since.saturating_add(1);
        let starts = self.since > self.gap && self.env > 0.002 && self.env > self.loudest * 0.2 && self.env > self.fell * 2.0;
        if starts {
            self.since = 0;
        }
        // Climbing still, it has not started again: the next start is measured from where this one falls to.
        if self.since <= self.gap {
            self.fell = self.env;
        }
        starts
    }
}

/// Hears the kicks in another track: where sounds start in what it has below [`KICK_HZ`].
pub(crate) struct KickEar {
    under: [f64; 5],
    heard: [f64; 2],
    starts: Starts,
}

impl KickEar {
    pub(crate) fn new(rate: f64) -> KickEar {
        let (sin, cos) = (TAU * KICK_HZ / rate).sin_cos();
        let alpha = sin / 2f64.sqrt();
        let a0 = 1.0 + alpha;
        let b = (1.0 - cos) / 2.0 / a0;
        KickEar { under: [b, 2.0 * b, b, -2.0 * cos / a0, (1.0 - alpha) / a0], heard: [0.0; 2], starts: Starts::new(rate) }
    }

    /// Whether a kick starts at this sample of the track.
    pub(crate) fn hear(&mut self, key: f32) -> bool {
        let [b0, b1, b2, a1, a2] = self.under;
        let x = f64::from(key);
        let y = b0 * x + self.heard[0];
        self.heard = [b1 * x - a1 * y + self.heard[1], b2 * x - a2 * y];
        if self.heard[0].abs() < 1e-20 {
            self.heard = [0.0; 2];
        }
        self.starts.hear(y)
    }
}

/// Pump's ducking; its amount and length rest in the part's `rest`.
pub struct Pump {
    /// A cycle, in beats.
    every: f64,
    keyed: bool,
    seconds_per_beat: f64,
    kick: KickEar,
    /// Beats since the last kick heard, when it follows one.
    since: f64,
    /// How far it has come back: 1 when it leaves the sound alone.
    back: f64,
}

/// How far the sound is back, `at` (0 to 1) of the way through its return: away slowly, then quickly, then easing in.
fn swell(at: f64) -> f64 {
    if at >= 1.0 { 1.0 } else { (1.0 - (PI * at.max(0.0)).cos()) / 2.0 }
}

impl Pump {
    pub fn new(p: &Value, seconds_per_beat: f64, rate: f64) -> Pump {
        let every = p.get("rate").and_then(Value::as_f64).filter(|r| r.is_finite()).unwrap_or(4.0).clamp(1.0, 32.0) / 4.0;
        Pump { every, keyed: false, seconds_per_beat, kick: KickEar::new(rate), since: f64::INFINITY, back: 1.0 }
    }

    /// Follows another track's kicks from now on, not the song's beat.
    pub fn follow(&mut self) {
        self.keyed = true;
    }

    /// One sample: `clock` is the beat and the beats a sample moves while the song plays, `key` the followed track's
    /// sound, `amount` and `length` 0 to 1.
    pub fn process(&mut self, (l, r): (f32, f32), clock: Option<(f64, f64)>, key: f32, [amount, length]: [f64; 2], rate: f64) -> (f32, f32) {
        let window = self.every * length.clamp(0.05, 1.0);
        let dip = 1.0 / (DIP * rate);
        let aim = if self.keyed {
            self.since += clock.map_or(1.0 / (rate * self.seconds_per_beat), |(_, per)| per);
            if self.kick.hear(key) {
                self.since = 0.0;
            }
            swell(self.since / window)
        } else if let Some((beat, per)) = clock {
            let into = beat.rem_euclid(self.every);
            // The samples left until the next beat: it is down by then.
            let left = (self.every - into) / per.max(1e-12);
            swell(into / window).min(left * dip)
        } else {
            1.0
        };
        self.back = aim.max(self.back - dip);
        let gain = (1.0 - amount.clamp(0.0, 1.0) * (1.0 - self.back)) as f32;
        (l * gain, r * gain)
    }
}
