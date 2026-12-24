//! A physically modelled string, after Live 12's Tension (manual, "Live Instrument Reference: Tension"): an exciter sets a string going,
//! and the string is a waveguide, a delay line one period long that its wave goes round, losing a little and
//! darkening a little each time (extended Karplus-Strong). The exciter is a pluck (the line filled with a burst of
//! noise), a hammer (a short soft bump struck at a point) or a bow (noise fed in for as long as the note is held).
//! With some `grip` the bow is a real one: it holds the string, drags it along and lets it slip once each cycle, solved
//! from the friction between them (McIntyre, Schumacher and Woodhouse, 1983), so it speaks, scratches and sings as it is
//! pressed. A second string a hair out of tune, joined at the bridge, gives the beating and slow second half of a real
//! piano's or mandolin's note, and a wooden body around them adds its own resonances, which stay put as the note moves.
//! Where along the string it is struck or bowed takes out the harmonics with a node there, as on a real string.

use crate::breath::{shaped, Line};
use serde::Deserialize;
use std::f64::consts::{PI, TAU};

/// How a string is set going.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Exciter {
    #[default]
    Pluck,
    Hammer,
    Bow,
}

/// The wooden body around the strings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Wood {
    #[default]
    None,
    Guitar,
    Violin,
    Cello,
    Piano,
}

impl Wood {
    /// Where it resonates: Hz, how sharply, and how strongly.
    fn rings(self) -> &'static [(f64, f64, f64)] {
        match self {
            Wood::None => &[],
            // The air in it, the top, then the top and back together.
            Wood::Guitar => &[(102.0, 9.0, 1.0), (204.0, 12.0, 1.1), (268.0, 14.0, 0.6), (390.0, 14.0, 0.7), (560.0, 12.0, 0.5), (780.0, 10.0, 0.5), (1_250.0, 5.0, 0.4), (2_600.0, 2.5, 0.35)],
            // Air, body modes, and the bridge's own hill that lets it carry.
            Wood::Violin => &[(275.0, 12.0, 1.0), (405.0, 12.0, 0.6), (465.0, 14.0, 1.1), (550.0, 14.0, 1.0), (820.0, 8.0, 0.6), (1_150.0, 7.0, 0.7), (1_700.0, 5.0, 0.6), (2_700.0, 2.2, 0.9)],
            Wood::Cello => &[(98.0, 10.0, 0.9), (175.0, 11.0, 1.1), (220.0, 12.0, 0.8), (310.0, 10.0, 0.7), (440.0, 9.0, 0.6), (700.0, 7.0, 0.6), (1_100.0, 5.0, 0.6), (2_000.0, 2.2, 0.6)],
            // A soundboard: many, wide and close.
            Wood::Piano => &[(60.0, 5.0, 0.8), (95.0, 6.0, 0.8), (150.0, 6.0, 0.8), (240.0, 5.0, 0.7), (380.0, 5.0, 0.6), (620.0, 4.0, 0.6), (1_050.0, 3.0, 0.5), (2_100.0, 2.0, 0.4)],
        }
    }
}

/// A string's settings, as the song file has them (a track's `string`).
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StringSound {
    pub exciter: Exciter,
    /// Seconds for a low note to die away by 60 dB (higher notes die a little sooner, as on a real string).
    pub decay: f64,
    /// 0 bright to 1 dark: how much the top is lost each time round.
    pub damping: f64,
    /// Where along the string it is struck or bowed, 0 at the bridge to 0.5 in the middle.
    pub position: f64,
    /// 0 soft to 1 hard: how bright the pluck, hammer or bow is.
    pub tone: f64,
    /// How hard the bow holds the string: at 0 it only breathes on it.
    pub grip: f64,
    /// A second string this many cents away; 0 is none.
    pub pair: f64,
    /// The body around it, how much of it is heard, and its size (2 is twice as big).
    pub body: Wood,
    pub body_amount: f64,
    pub body_size: f64,
    /// A bow's vibrato, 0 to 1, once the note has settled.
    pub vibrato: f64,
    /// Seconds a joined bowed note takes to slide from the one before.
    pub slide: f64,
    /// How much the player shapes each bowed note (`breath::shaped`), and how unlike the last each one is.
    pub shape: f64,
    pub vary: f64,
}

impl Default for StringSound {
    fn default() -> StringSound {
        StringSound { exciter: Exciter::Pluck, decay: 3.0, damping: 0.4, position: 0.2, tone: 0.6,
            grip: 0.0, pair: 0.0, body: Wood::None, body_amount: 0.6, body_size: 1.0, vibrato: 0.3, slide: 0.05, shape: 0.5, vary: 0.0,
        }
    }
}

impl StringSound {
    /// The settings kept to their ranges.
    #[must_use]
    pub fn clamped(self) -> StringSound {
        let fit = |v: f64, lo: f64, hi: f64, or: f64| if v.is_finite() { v.clamp(lo, hi) } else { or };
        StringSound {
            exciter: self.exciter,
            decay: if self.decay.is_finite() { self.decay.clamp(0.05, 30.0) } else { 3.0 },
            damping: if self.damping.is_finite() { self.damping.clamp(0.0, 1.0) } else { 0.4 },
            position: if self.position.is_finite() { self.position.clamp(0.02, 0.5) } else { 0.2 },
            tone: if self.tone.is_finite() { self.tone.clamp(0.0, 1.0) } else { 0.6 },
            grip: fit(self.grip, 0.0, 1.0, 0.0),
            pair: fit(self.pair, 0.0, 30.0, 0.0),
            body: self.body,
            body_amount: fit(self.body_amount, 0.0, 1.0, 0.6),
            body_size: fit(self.body_size, 0.4, 3.0, 1.0),
            vibrato: fit(self.vibrato, 0.0, 1.0, 0.3),
            slide: fit(self.slide, 0.0, 1.0, 0.05),
            shape: fit(self.shape, 0.0, 1.0, 0.5),
            vary: fit(self.vary, 0.0, 1.0, 0.0),
        }
    }
}

/// A sounding string: its delay line and the filters in its loop. Made on the note's first block, at the output's rate.
#[derive(Debug, Clone)]
pub struct Strand {
    line: Vec<f64>,
    at: usize,
    /// The loss filter's share of the sample before (0 to 0.5): the more, the darker each pass.
    smooth: f64,
    last: f64,
    /// The gain each sample goes round with, for the decay asked.
    keep: f64,
    /// The all-pass that tunes the loop between whole samples.
    ap: f64,
    ap_x: f64,
    ap_y: f64,
    /// The bow's noise and its filter, and how hard it bows.
    bow: f64,
    bow_lp: f64,
    bow_tone: f64,
    /// Where the bow touches the line.
    touch: usize,
    seed: u32,
}

impl Strand {
    /// A string tuned to `hz` at `rate` samples a second, set going at `velocity` (0 to 1).
    #[must_use]
    pub fn new(sound: StringSound, hz: f64, rate: f64, velocity: f64, seed: u32) -> Strand {
        let s = sound.clamped();
        let hz = hz.clamp(20.0, rate / 4.0);
        let smooth = 0.02 + 0.48 * s.damping;
        // The loop's length is one period: the line, the loss filter's delay and the all-pass's share.
        let period = rate / hz;
        let whole = (period - smooth - 0.1).floor().max(2.0);
        let frac = period - smooth - whole;
        let ap = (1.0 - frac) / (1.0 + frac);
        let len = whole as usize;
        // Higher notes die a little sooner, as their energy leaves through the bridge more often.
        let t60 = s.decay * (110.0 / hz).powf(0.25).clamp(0.4, 1.6);
        // Each sample of the line goes round once a period, losing this much each time.
        let keep = 10f64.powf(-3.0 / (hz * t60));
        let mut strand = Strand { line: vec![0.0; len], at: 0, smooth, last: 0.0, keep, ap, ap_x: 0.0, ap_y: 0.0, bow: 0.0, bow_lp: 0.0, bow_tone: 0.0, touch: ((len as f64) * s.position) as usize, seed: seed | 1 };
        let level = velocity.clamp(0.0, 1.0);
        // Harder notes are brighter, as a harder pluck or strike is.
        let bright = (0.15 + 0.85 * s.tone) * (0.6 + 0.4 * level);
        match s.exciter {
            Exciter::Pluck => {
                let mut lp = 0.0;
                for i in 0..len {
                    let n = strand.noise();
                    lp += bright * (n - lp);
                    strand.line[i] = lp * level;
                }
                strand.comb(s.position);
            }
            Exciter::Hammer => {
                // A raised-cosine bump: narrow for a hard hammer, wide for a soft one.
                let width = ((len as f64) * (0.35 - 0.3 * s.tone)).max(2.0);
                let centre = (len as f64) * s.position;
                for i in 0..len {
                    let d = (i as f64 - centre) / width;
                    if d.abs() < 1.0 {
                        strand.line[i] = level * 0.5 * (1.0 + (std::f64::consts::PI * d).cos());
                    }
                }
                let mean = strand.line.iter().sum::<f64>() / len as f64;
                for v in &mut strand.line {
                    *v -= mean;
                }
            }
            Exciter::Bow => {
                strand.bow = level * 0.1;
                strand.bow_tone = bright;
            }
        }
        strand
    }

    /// Takes out what a node at `position` would: the line less itself shifted by that much, as plucking there does.
    fn comb(&mut self, position: f64) {
        let len = self.line.len();
        let shift = ((len as f64) * position).round() as usize;
        if shift == 0 || shift >= len {
            return;
        }
        let was = self.line.clone();
        for i in 0..len {
            self.line[i] = was[i] - was[(i + len - shift) % len];
        }
        let peak = self.line.iter().fold(0.0f64, |m, v| m.max(v.abs()));
        let before = was.iter().fold(0.0f64, |m, v| m.max(v.abs()));
        if peak > 1e-9 {
            let scale = before / peak;
            for v in &mut self.line {
                *v *= scale;
            }
        }
    }

    fn noise(&mut self) -> f64 {
        // xorshift32: the same note sounds the same each time it is rendered.
        self.seed ^= self.seed << 13;
        self.seed ^= self.seed >> 17;
        self.seed ^= self.seed << 5;
        f64::from(self.seed) / f64::from(u32::MAX) * 2.0 - 1.0
    }

    /// Stops the bow (the key is let go): the string rings on from there.
    pub fn lift(&mut self) {
        self.bow = 0.0;
    }

    /// Takes `x` out of what was just put back in the line: energy leaving through the bridge.
    fn lose(&mut self, x: f64) {
        let len = self.line.len();
        self.line[(self.at + len - 1) % len] -= x;
    }

    /// The string's next sample.
    pub fn sample(&mut self) -> f64 {
        let len = self.line.len();
        let out = self.line[self.at];
        // Loss: a little quieter and a little darker each time round.
        let lost = self.keep * ((1.0 - self.smooth) * out + self.smooth * self.last);
        self.last = out;
        // Tuning between whole samples.
        let tuned = self.ap * lost + self.ap_x - self.ap * self.ap_y;
        self.ap_x = lost;
        self.ap_y = tuned;
        let mut back = tuned;
        if self.bow > 0.0 {
            let n = self.noise();
            self.bow_lp += self.bow_tone * (n - self.bow_lp);
            back += self.bow * self.bow_lp;
            let touched = (self.at + self.touch) % len;
            self.line[touched] += self.bow * self.bow_lp * 0.5;
        }
        self.line[self.at] = back;
        self.at = (self.at + 1) % len;
        out
    }
}

/// How a bowed or plucked note is played.
#[derive(Debug, Clone, Copy)]
pub struct Stroke {
    pub velocity: f64,
    /// How long the key is held, in seconds.
    pub held: f64,
    /// Joined to the note before: the bow is already moving.
    pub joined: bool,
    pub seed: u32,
}

/// A string being bowed: the wave runs from the bow to the bridge and back, and to the nut and back.
#[derive(Debug, Clone)]
struct Bowed {
    nut: Line,
    bridge: Line,
    lp: f64,
    smooth: f64,
    keep: f64,
    bow: f64,
    /// How much of it is heard yet: a light bow comes in slowly, a hard one bites.
    heard: f64,
    time: f64,
    phase: f64,
    sway: f64,
    toward: f64,
    seed: u32,
}

impl Bowed {
    fn noise(&mut self) -> f64 {
        self.seed ^= self.seed << 13;
        self.seed ^= self.seed >> 17;
        self.seed ^= self.seed << 5;
        f64::from(self.seed) / f64::from(u32::MAX) * 2.0 - 1.0
    }

    /// Starts the string as a player's first stroke leaves it, with the one corner that runs round a bowed string, so it
    /// speaks at its note at once: at the bow it moves with the bow's own `speed`, then slips back once a cycle.
    fn set_going(&mut self, period: f64, at: f64, speed: f64) {
        let wave = |t: f64| ((t / period).rem_euclid(1.0) - 0.5) * speed / at;
        for (line, late, sign) in [(&mut self.bridge, 0.0, 1.0), (&mut self.nut, period * at, -1.0)] {
            let len = line.len();
            for i in 0..len {
                line.write(sign * wave(i as f64 - len as f64 - late));
            }
        }
    }

    fn sample(&mut self, s: &StringSound, stroke: &Stroke, hz: f64, on: bool, press: f64, rate: f64) -> f64 {
        let dt = 1.0 / rate;
        self.time += dt;
        if self.noise() > 1.0 - 12.0 * dt {
            self.toward = self.noise();
        }
        self.sway += (self.toward - self.sway) * 6.0 * dt;
        self.phase = (self.phase + 5.6 * (1.0 + 0.12 * s.vary * self.sway) * dt).fract();
        let settled = ((self.time - 0.2) / 0.4).clamp(0.0, 1.0);
        let cents = (TAU * self.phase).sin() * s.vibrato * settled * 28.0 + s.vary * self.sway * 10.0;
        let hz = hz * 2f64.powf(cents / 1200.0);
        let effort = (stroke.velocity * shaped(s.shape, self.time, stroke.held) * press * (1.0 + 0.1 * s.vary * self.sway)).clamp(0.02, 1.3);
        self.bow += (f64::from(u8::from(on)) - self.bow) * (dt / 0.02).min(1.0);
        self.heard += (1.0 - self.heard) * (dt / (0.008 + 0.05 * (1.0 - stroke.velocity))).min(1.0);
        let grain = 1.0 + 0.02 * self.noise();
        let bow = self.bow * (0.03 + 0.05 * effort) * grain;
        let period = (rate / hz - self.smooth - 2.0).max(8.0);
        let at = 0.06 + 0.34 * s.position;
        let from_bridge = self.bridge.read((period * at).max(1.0));
        let from_nut = -self.nut.read((period * (1.0 - at)).max(1.0));
        let lost = -self.keep * ((1.0 - self.smooth) * from_bridge + self.smooth * self.lp);
        self.lp = from_bridge;
        // Slower than the bow, the string is held and dragged; faster, it slips.
        let across = bow - (lost + from_nut);
        let slope = 6.0 - 4.5 * s.grip * (0.75 + 0.25 * effort.min(1.0));
        let holds = if self.bow > 0.001 { ((across * slope).abs() + 0.75).powi(-4).clamp(0.01, 0.98) } else { 0.0 };
        let push = across * holds * self.bow;
        self.nut.write(lost + push);
        self.bridge.write(from_nut + push);
        self.heard * from_bridge * (2.4 + 1.6 * effort)
    }
}

/// One resonance of the body: a band-pass.
#[derive(Debug, Clone, Copy, Default)]
struct Ring {
    g: f64,
    k: f64,
    gain: f64,
    a: f64,
    b: f64,
}

/// A string, or a pair, or a bowed one, in its body. Made on the note's first block, at the output's rate.
#[derive(Debug, Clone)]
pub struct Played {
    s: StringSound,
    stroke: Stroke,
    first: Strand,
    second: Option<Strand>,
    /// How much of what both strings do together is lost at the bridge each time round.
    bridge: f64,
    bowed: Option<Bowed>,
    body: [Ring; 8],
}

impl Played {
    #[must_use]
    pub fn new(sound: StringSound, hz: f64, rate: f64, stroke: Stroke) -> Played {
        let mut s = sound.clamped();
        if s.vary > 0.0 {
            let mut dice = Strand::new(StringSound::default(), 2_000.0, rate, 0.0, stroke.seed);
            for _ in 0..4 {
                dice.noise();
            }
            s.position = (s.position + 0.1 * s.vary * dice.noise()).clamp(0.02, 0.5);
            s.tone = (s.tone + 0.2 * s.vary * dice.noise()).clamp(0.0, 1.0);
        }
        let mut body = [Ring::default(); 8];
        for (ring, &(at, sharp, gain)) in body.iter_mut().zip(s.body.rings()) {
            *ring = Ring { g: (PI * (at / s.body_size / rate).min(0.45)).tan(), k: 1.0 / sharp, gain: gain * 2.2, a: 0.0, b: 0.0 };
        }
        let bowed = (s.exciter == Exciter::Bow && s.grip > 0.0).then(|| {
            let longest = rate / hz.max(20.0) * 2.5 + 8.0;
            let smooth = 0.25 + 0.24 * s.damping;
            let mut b = Bowed { nut: Line::new(longest), bridge: Line::new(longest), lp: 0.0, smooth, keep: (0.96 + 0.03 * s.tone).min(0.99), bow: 0.9, heard: if stroke.joined { 0.8 } else { 0.0 }, time: 0.0, phase: 0.0, sway: 0.0, toward: 0.0, seed: stroke.seed | 1 };
            b.noise();
            b.set_going(rate / hz, 0.06 + 0.34 * s.position, (0.03 + 0.05 * stroke.velocity) * 0.7);
            b
        });
        // The pair sit either side of the note, so it stays in tune.
        let apart = |cents: f64| hz * 2f64.powf(cents / 1200.0);
        let pair = s.pair > 0.0 && bowed.is_none();
        let half = if pair { s.pair / 2.0 } else { 0.0 };
        let first = Strand::new(s, apart(-half), rate, stroke.velocity, stroke.seed);
        let bridge = (1.0 - first.keep) * 1.5;
        let second = pair.then(|| Strand::new(s, apart(half), rate, stroke.velocity, stroke.seed ^ 0x5bd1_e995));
        Played { s, stroke, first, second, bridge: bridge.min(0.3), bowed, body }
    }

    /// Stops the bow: the string rings on from there.
    pub fn lift(&mut self) {
        self.first.lift();
        if let Some(s) = &mut self.second {
            s.lift();
        }
    }

    /// The next sample. A real bow plays at `hz`, held or not, pressed by `press`; the others were tuned as they began.
    pub fn sample(&mut self, hz: f64, on: bool, press: f64, rate: f64) -> f64 {
        let dry = if let Some(b) = &mut self.bowed {
            // A bow that grips drives the string far harder than one stroke does: brought level with the others.
            0.34 * b.sample(&self.s, &self.stroke, hz, on, press, rate)
        } else if let Some(second) = &mut self.second {
            let (a, b) = (self.first.sample(), second.sample());
            let lost = (a + b) * 0.5 * self.bridge;
            self.first.lose(lost);
            second.lose(lost);
            (a + b) * 0.62
        } else {
            self.first.sample()
        };
        if self.s.body == Wood::None {
            return dry;
        }
        let mut wet = 0.0;
        for r in &mut self.body {
            let band = (r.g * (dry - r.b) + r.a) / (1.0 + r.g * (r.g + r.k));
            let low = r.b + r.g * band;
            (r.a, r.b) = (2.0 * band - r.a, 2.0 * low - r.b);
            wet += r.gain * r.k * band;
        }
        dry * (1.0 - 0.65 * self.s.body_amount) + wet * self.s.body_amount
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn render(sound: StringSound, hz: f64, seconds: f64) -> Vec<f64> {
        let rate = 48_000.0;
        let mut s = Strand::new(sound, hz, rate, 0.9, 7);
        (0..(rate * seconds) as usize).map(|_| s.sample()).collect()
    }

    /// The period, in samples, the signal repeats at most closely (autocorrelation over a window).
    fn period(x: &[f64], lo: usize, hi: usize) -> usize {
        let w = &x[2_000..6_000];
        (lo..hi).max_by(|&a, &b| {
            let c = |p: usize| w.iter().zip(&x[2_000 + p..6_000 + p]).map(|(u, v)| u * v).sum::<f64>();
            c(a).total_cmp(&c(b))
        }).unwrap()
    }

    #[test]
    fn a_plucked_string_sounds_its_note() {
        // A2 at 48 kHz: a period of 436.4 samples.
        let x = render(StringSound::default(), 110.0, 0.3);
        let p = period(&x, 300, 600);
        assert!((435..=438).contains(&p), "period {p}");
        let a4 = render(StringSound::default(), 440.0, 0.3);
        assert!((108..=110).contains(&period(&a4, 80, 140)));
    }

    #[test]
    fn it_dies_away_by_its_decay_and_damping_darkens_it() {
        let rms = |x: &[f64]| (x.iter().map(|v| v * v).sum::<f64>() / x.len() as f64).sqrt();
        let short = render(StringSound { decay: 0.5, ..StringSound::default() }, 110.0, 1.5);
        let long = render(StringSound { decay: 6.0, ..StringSound::default() }, 110.0, 1.5);
        let tail = |x: &[f64]| rms(&x[60_000..72_000]);
        assert!(tail(&short) < tail(&long) * 0.05, "{} vs {}", tail(&short), tail(&long));
        // Darker: less of the change from one sample to the next (the top).
        let edge = |x: &[f64]| rms(&x.windows(2).map(|w| w[1] - w[0]).collect::<Vec<_>>()[10_000..20_000]) / rms(&x[10_000..20_000]);
        let bright = render(StringSound { damping: 0.0, ..StringSound::default() }, 220.0, 0.5);
        let dark = render(StringSound { damping: 1.0, ..StringSound::default() }, 220.0, 0.5);
        assert!(edge(&dark) < edge(&bright) * 0.7);
    }

    #[test]
    fn a_bow_keeps_it_going_until_it_is_lifted_and_a_hammer_rings() {
        let rms = |x: &[f64]| (x.iter().map(|v| v * v).sum::<f64>() / x.len() as f64).sqrt();
        let mut s = Strand::new(StringSound { exciter: Exciter::Bow, decay: 0.3, ..StringSound::default() }, 110.0, 48_000.0, 0.9, 3);
        let held: Vec<f64> = (0..96_000).map(|_| s.sample()).collect();
        assert!(rms(&held[84_000..96_000]) > 0.01, "bowed {}", rms(&held[84_000..96_000]));
        s.lift();
        let after: Vec<f64> = (0..48_000).map(|_| s.sample()).collect();
        assert!(rms(&after[36_000..]) < rms(&held[84_000..96_000]) * 0.01);
        let hit = render(StringSound { exciter: Exciter::Hammer, ..StringSound::default() }, 220.0, 0.5);
        assert!(rms(&hit[4_000..8_000]) > 0.01);
        assert!(hit.iter().all(|v| v.is_finite() && v.abs() < 4.0));
    }

    #[test]
    fn settings_out_of_range_are_kept_in_it() {
        let s = StringSound { exciter: Exciter::Pluck, decay: f64::NAN, damping: 4.0, position: -1.0, tone: 2.0, ..StringSound::default() }.clamped();
        assert_eq!((s.decay, s.damping, s.position, s.tone), (3.0, 1.0, 0.02, 1.0));
        let parsed: StringSound = serde_json::from_str(r#"{"exciter":"bow","decay":2}"#).unwrap();
        assert_eq!((parsed.exciter, parsed.decay, parsed.damping), (Exciter::Bow, 2.0, 0.4));
    }

    fn bowed(s: StringSound, hz: f64, velocity: f64) -> Vec<f64> {
        let mut p = Played::new(StringSound { exciter: Exciter::Bow, vibrato: 0.0, shape: 0.0, ..s }, hz, 48_000.0, Stroke { velocity, held: 9.0, joined: false, seed: 3 });
        (0..48_000).map(|_| p.sample(hz, true, 1.0, 48_000.0)).collect()
    }
    fn rms(x: &[f64]) -> f64 {
        (x.iter().map(|v| v * v).sum::<f64>() / x.len() as f64).sqrt()
    }
    fn at(x: &[f64], hz: f64) -> f64 {
        let (mut re, mut im) = (0.0, 0.0);
        for (n, v) in x.iter().enumerate() {
            let p = TAU * hz * n as f64 / 48_000.0;
            re += v * p.cos();
            im += v * p.sin();
        }
        (re * re + im * im).sqrt() / x.len() as f64
    }

    #[test]
    fn a_bow_that_grips_holds_and_slips_once_a_cycle_in_tune() {
        for hz in [98.0, 220.0, 440.0, 587.33] {
            let x = bowed(StringSound { grip: 0.9, position: 0.1, tone: 0.5, ..StringSound::default() }, hz, 0.7);
            let w = &x[24_000..];
            // The corner that runs round a bowed string: a sawtooth, each harmonic so much under the first, all at the note.
            let (first, second, third) = (at(w, hz), at(w, hz * 2.0), at(w, hz * 3.0));
            assert!((0.35..0.65).contains(&(second / first)) && (0.2..0.45).contains(&(third / first)), "{hz}: {first} {second} {third}");
            assert!(first > 0.1 && first > 20.0 * at(w, hz + 8.0));
        }
    }

    #[test]
    fn plain_settings_are_the_string_as_it_was_and_the_pair_beats() {
        let stroke = Stroke { velocity: 0.9, held: 1.0, joined: false, seed: 7 };
        let mut p = Played::new(StringSound::default(), 220.0, 48_000.0, stroke);
        let now: Vec<f64> = (0..4_800).map(|_| p.sample(220.0, true, 1.0, 48_000.0)).collect();
        assert_eq!(now, render(StringSound::default(), 220.0, 0.1));
        let mut pair = Played::new(StringSound { pair: 14.0, decay: 12.0, damping: 0.1, ..StringSound::default() }, 220.0, 48_000.0, stroke);
        let x: Vec<f64> = (0..144_000).map(|_| pair.sample(220.0, true, 1.0, 48_000.0)).collect();
        // 14 cents at 220 Hz beats about 1.8 times a second: it swells back after it has sunk.
        let level: Vec<f64> = x.chunks(4_800).map(|c| at(c, 220.0)).collect();
        assert!(level.windows(2).filter(|w| w[1] > w[0] * 1.05).count() > 4, "{level:?}");
        assert!(x.iter().all(|v| v.is_finite() && v.abs() < 4.0));
    }

    #[test]
    fn a_body_stays_put_as_the_note_moves_and_never_rings_out_of_bounds() {
        let tune = |body: Wood, hz: f64| {
            let mut p = Played::new(StringSound { body, body_amount: 1.0, ..StringSound::default() }, hz, 48_000.0, Stroke { velocity: 0.9, held: 1.0, joined: false, seed: 7 });
            (0..24_000).map(|_| p.sample(hz, true, 1.0, 48_000.0)).collect::<Vec<f64>>()
        };
        // Near the guitar's top (204 Hz) a note is louder than one between its resonances (145 Hz), against the bare string.
        let gain = |hz: f64| rms(&tune(Wood::Guitar, hz)) / rms(&tune(Wood::None, hz));
        assert!(gain(204.0) > 1.2 * gain(145.0), "{} {}", gain(204.0), gain(145.0));
        for body in [Wood::Guitar, Wood::Violin, Wood::Cello, Wood::Piano] {
            assert!([55.0, 440.0, 3_000.0].into_iter().all(|hz| tune(body, hz).iter().all(|v| v.is_finite() && v.abs() < 5.0)), "{body:?}");
        }
    }
}
