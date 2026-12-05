//! Drum Buss (Live 12 manual, 29.12): "an analog-style drum processor" for a group of drums. In order: an optional
//! fixed compressor (Comp); Drive into one of three distortions (Soft waveshaping, Medium limiting, Hard clipping with a
//! bass boost); Crunch, sine-shaped distortion on the mid-highs; Damp, a low-pass after the distortion; Transients on
//! what is above 100 Hz (positive: more attack and sustain; negative: more attack, less sustain); and the low end:
//! Decay shortening the lows, and Boom, a resonant filter at Freq (Force To Note tunes it to the nearest note).
//! Trim, Output and Dry/Wet are parts of their own around it (fx.rs "drumbuss").
use serde_json::Value;
use std::f64::consts::{PI, TAU};

/// Drum Buss's three distortions (29.12.0.1).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Distortion {
    Soft,
    Medium,
    Hard,
}

/// The two-pole filters it runs, set once.
#[derive(Debug, Clone, Copy, Default)]
struct Biquad {
    c: [f64; 5],
    s: [[f64; 4]; 2],
}

impl Biquad {
    fn low(freq: f64, q: f64, rate: f64) -> Biquad {
        Biquad::new(freq, q, rate, false)
    }

    fn band(freq: f64, q: f64, rate: f64) -> Biquad {
        Biquad::new(freq, q, rate, true)
    }

    fn new(freq: f64, q: f64, rate: f64, band: bool) -> Biquad {
        let w0 = TAU * (freq / rate).clamp(1e-5, 0.49);
        let (sin, cos) = w0.sin_cos();
        let alpha = sin / (2.0 * q);
        let a0 = 1.0 + alpha;
        let (b0, b1, b2) = if band { (alpha, 0.0, -alpha) } else { ((1.0 - cos) / 2.0, 1.0 - cos, (1.0 - cos) / 2.0) };
        Biquad { c: [b0 / a0, b1 / a0, b2 / a0, -2.0 * cos / a0, (1.0 - alpha) / a0], s: [[0.0; 4]; 2] }
    }

    fn run(&mut self, ch: usize, x: f64) -> f64 {
        let [b0, b1, b2, a1, a2] = self.c;
        let [x1, x2, y1, y2] = self.s[ch];
        let y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        self.s[ch] = [x, x1, y, y1];
        y
    }
}

/// A level follower: up in `attack` seconds, down in `release`.
#[derive(Debug, Clone, Copy, Default)]
struct Follow {
    up: f64,
    down: f64,
    level: f64,
}

impl Follow {
    fn new(attack: f64, release: f64, rate: f64) -> Follow {
        Follow { up: 1.0 - (-1.0 / (attack * rate)).exp(), down: 1.0 - (-1.0 / (release * rate)).exp(), level: 0.0 }
    }

    fn run(&mut self, x: f64) -> f64 {
        let k = if x > self.level { self.up } else { self.down };
        self.level += (x - self.level) * k;
        self.level
    }
}

/// Drum Buss's processing between its Trim and Output. Drive, Transients and Boom rest in the part's `rest`, so
/// automation and modulators move them.
pub struct Buss {
    comp: bool,
    distortion: Distortion,
    crunch: f64,
    damp: Option<Biquad>,
    /// The fixed compressor's level and its gain.
    comp_follow: Follow,
    /// Splits for the bass boost, Crunch, Transients and the low end.
    bass: Biquad,
    crunch_low: Biquad,
    split: Biquad,
    lows: Biquad,
    /// Transients' fast and slow followers, per channel; the low end's.
    fast: [Follow; 2],
    slow: [Follow; 2],
    low_fast: Follow,
    low_slow: Follow,
    decay: f64,
    /// The resonant filter Boom adds, fed by the lows.
    boom: Biquad,
}

/// What comes after the clipper (Crunch, Transients, the low end) can push past it, so the output goes through a soft
/// ceiling: untouched up to 0.9, bent smoothly above it, never past -0.1 dBFS.
fn ceiling(x: f64) -> f64 {
    const KNEE: f64 = 0.9;
    const TOP: f64 = 0.988_6;
    let a = x.abs();
    if a <= KNEE { x } else { x.signum() * (KNEE + (TOP - KNEE) * ((a - KNEE) / (TOP - KNEE)).tanh()) }
}

/// The nearest note's frequency to `hz` (Force To Note).
#[must_use]
pub fn to_note(hz: f64) -> f64 {
    440.0 * 2f64.powf(((12.0 * (hz / 440.0).log2()).round()) / 12.0)
}

impl Buss {
    #[must_use]
    pub fn new(p: &Value, rate: f64) -> Buss {
        let num = |k: &str, or: f64| p.get(k).and_then(Value::as_f64).filter(|v| v.is_finite()).unwrap_or(or);
        let flag = |k: &str| p.get(k).and_then(Value::as_bool).unwrap_or(false);
        let distortion = match p.get("type").and_then(Value::as_str) {
            Some("medium") => Distortion::Medium,
            Some("hard") => Distortion::Hard,
            _ => Distortion::Soft,
        };
        let damp = num("damp", 20_000.0).clamp(500.0, 20_000.0);
        let mut freq = num("freq", 55.0).clamp(30.0, 90.0);
        if flag("force") {
            freq = to_note(freq);
        }
        let decay = num("decay", 0.5).clamp(0.0, 1.0);
        Buss {
            comp: flag("comp"),
            distortion,
            crunch: num("crunch", 0.0).clamp(0.0, 1.0),
            damp: (damp < 19_999.0).then(|| Biquad::low(damp, 0.707, rate)),
            // A 10 ms attack lets each hit's front through before it holds the rest down, keeping the punch.
            comp_follow: Follow::new(0.01, 0.1, rate),
            bass: Biquad::low(100.0, 0.707, rate),
            crunch_low: Biquad::low(1000.0, 0.707, rate),
            split: Biquad::low(100.0, 0.707, rate),
            lows: Biquad::low(150.0, 0.707, rate),
            fast: [Follow::new(0.0005, 0.02, rate); 2],
            slow: [Follow::new(0.03, 0.12, rate); 2],
            low_fast: Follow::new(0.001, 0.03, rate),
            low_slow: Follow::new(0.04, 0.2, rate),
            decay,
            // A longer Decay rings longer: Q from 3 to 40.
            boom: Biquad::band(freq, 3.0 + decay * 37.0, rate),
        }
    }

    fn shape(&self, x: f64) -> f64 {
        match self.distortion {
            Distortion::Soft => x.tanh(),
            // Limiting: clean to half way, then bent smoothly toward 1.
            Distortion::Medium => {
                let a = x.abs();
                if a <= 0.5 { x } else { x.signum() * (0.5 + 0.5 * ((a - 0.5) * 2.0).tanh()) }
            }
            Distortion::Hard => x.clamp(-1.0, 1.0),
        }
    }

    /// One sample, left and right, with `drive` (0 to 1), `transients` (-1 to 1) and `boom` (0 to 1).
    pub fn process(&mut self, (l, r): (f32, f32), [drive, transients, boom]: [f64; 3]) -> (f32, f32) {
        let mut x = [f64::from(l), f64::from(r)];
        if self.comp {
            // Medium attack and release, a moderate ratio (4:1 over -18 dB) and some makeup (+4 dB).
            let level = self.comp_follow.run(x[0].abs().max(x[1].abs()));
            let db = 20.0 * level.max(1e-9).log10();
            let over = (db + 18.0).max(0.0);
            let gain = 10f64.powf((-over * 0.75 + 4.0) / 20.0);
            x = [x[0] * gain, x[1] * gain];
        }
        let g = 10f64.powf(drive.clamp(0.0, 1.0) * 24.0 / 20.0);
        let t = transients.clamp(-1.0, 1.0);
        let decay = self.decay;
        let mut low_sum = 0.0;
        let mut out = [0.0; 2];
        for ch in 0..2 {
            let mut y = x[ch] * g;
            if self.distortion == Distortion::Hard {
                // The bass boost before clipping: the lows twice as loud.
                y += self.bass.run(ch, y);
            }
            y = self.shape(y);
            if self.crunch > 0.0 {
                let high = y - self.crunch_low.run(ch, y);
                y += self.crunch * 0.5 * ((high * PI * 2.0).sin() - high);
            }
            if let Some(d) = &mut self.damp {
                y = d.run(ch, y);
            }
            // Transients above 100 Hz: how far into a hit it is, from a fast and a slow follower.
            let low = self.split.run(ch, y);
            let mut high = y - low;
            if t != 0.0 {
                let (f, s) = (self.fast[ch].run(high.abs()), self.slow[ch].run(high.abs()));
                let attack = if f > 1e-9 { ((f - s) / f).clamp(0.0, 1.0) } else { 0.0 };
                high *= 1.0 + t.abs() * 0.8 * attack + t * 0.8 * (1.0 - attack);
            }
            low_sum += self.lows.run(ch, low + high) * 0.5;
            out[ch] = low + high;
        }
        // The low end: Decay shortens what rings after each hit, and Boom adds the resonance it sets going.
        let (f, s) = (self.low_fast.run(low_sum.abs()), self.low_slow.run(low_sum.abs()));
        let attack = if f > 1e-9 { ((f - s) / f).clamp(0.0, 1.0) } else { 0.0 };
        let tail = (1.0 - attack) * (1.0 - decay) * 0.7;
        let ring = self.boom.run(0, low_sum) * boom.clamp(0.0, 1.0) * 6.0;
        for o in &mut out {
            *o = ceiling(*o - low_sum * tail + ring);
        }
        (out[0] as f32, out[1] as f32)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use serde_json::json;

    const RATE: f64 = 48_000.0;

    /// A kick-like hit every half second: a 60 Hz burst with a click, for `seconds`.
    fn hits(seconds: f64) -> Vec<f32> {
        (0..(seconds * RATE) as usize)
            .map(|i| {
                let t = (i as f64 / RATE) % 0.5;
                ((TAU * 60.0 * t).sin() * (-t / 0.08).exp() * 0.5 + if t < 0.002 { 0.5 } else { 0.0 }) as f32
            })
            .collect()
    }

    fn run(p: &Value, settings: [f64; 3], input: &[f32]) -> Vec<f32> {
        let mut b = Buss::new(p, RATE);
        input.iter().map(|x| b.process((*x, *x), settings).0).collect()
    }

    fn rms(s: &[f32]) -> f64 {
        (s.iter().map(|x| f64::from(*x).powi(2)).sum::<f64>() / s.len().max(1) as f64).sqrt()
    }

    #[test]
    fn stays_bounded_and_each_distortion_differs() {
        let input = hits(1.0);
        let soft = run(&json!({}), [1.0, 0.0, 0.0], &input);
        let medium = run(&json!({ "type": "medium" }), [1.0, 0.0, 0.0], &input);
        let hard = run(&json!({ "type": "hard" }), [1.0, 0.0, 0.0], &input);
        for o in [&soft, &medium, &hard] {
            assert!(o.iter().all(|x| x.is_finite() && x.abs() < 4.0));
        }
        assert!(soft != medium && medium != hard);
        // More drive, more level into the clipping.
        assert!(rms(&soft) > rms(&run(&json!({}), [0.0, 0.0, 0.0], &input)));
    }

    #[test]
    fn nothing_it_does_goes_over_and_comp_with_drive_stays_near_the_level_without() {
        // Full-scale hits, as a loud drum group sends it.
        let input: Vec<f32> = hits(2.0).iter().map(|x| x * 2.0).collect();
        let cases = [
            (json!({}), [0.2, 0.0, 0.0]),
            (json!({ "type": "hard" }), [1.0, 0.0, 0.0]),
            (json!({ "type": "medium" }), [1.0, 0.0, 0.0]),
            (json!({}), [0.2, 0.5, 0.0]),
            (json!({}), [0.2, 1.0, 1.0]),
            (json!({ "comp": true, "crunch": 1.0 }), [0.4, 1.0, 1.0]),
        ];
        for (p, settings) in &cases {
            let out = run(p, *settings, &input);
            let peak = out.iter().fold(0f32, |m, x| m.max(x.abs()));
            assert!(peak <= 0.9887, "{p} {settings:?}: {:.2} dBFS", 20.0 * peak.log10());
        }
        let plain = rms(&run(&json!({}), [0.2, 0.0, 0.0], &input));
        let comped = rms(&run(&json!({ "comp": true }), [0.4, 0.0, 0.0], &input));
        assert!(20.0 * (comped / plain).log10() < 6.0, "{:.1} dB", 20.0 * (comped / plain).log10());
    }

    #[test]
    fn boom_adds_a_ringing_low_end_at_its_freq_and_decay_shortens_it() {
        let input = hits(1.0);
        let dry = run(&json!({ "freq": 50 }), [0.0, 0.0, 0.0], &input);
        let boomed = run(&json!({ "freq": 50, "decay": 0.8 }), [0.0, 0.0, 1.0], &input);
        // Late in each hit, the boom still rings where the dry has died.
        let late = 9_600..19_200;
        assert!(rms(&boomed[late.clone()]) > 2.0 * rms(&dry[late.clone()]), "{} {}", rms(&boomed[late.clone()]), rms(&dry[late.clone()]));
        let short = run(&json!({ "freq": 50, "decay": 0.0 }), [0.0, 0.0, 1.0], &input);
        assert!(rms(&short[late.clone()]) < rms(&boomed[late]));
        assert!((to_note(56.0) - 55.0).abs() < 1e-9);
    }

    #[test]
    fn transients_lift_the_attack_and_set_the_sustain_by_their_sign() {
        let input = hits(1.0);
        let none = run(&json!({}), [0.0, 0.0, 0.0], &input);
        let punchy = run(&json!({}), [0.0, 1.0, 0.0], &input);
        let tight = run(&json!({}), [0.0, -1.0, 0.0], &input);
        let attack = 24_000..24_200;
        let sustain = 24_000 + 2_400..24_000 + 6_000;
        assert!(rms(&punchy[attack.clone()]) > rms(&none[attack.clone()]));
        assert!(rms(&tight[attack.clone()]) > rms(&none[attack]));
        assert!(rms(&punchy[sustain.clone()]) > rms(&tight[sustain]));
    }
}
