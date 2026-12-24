//! Blown instruments, modelled: a column of air in a tube that a reed, a pair of lips or an edge keeps going. The tube
//! is a waveguide, a delay line the wave runs down and back; what drives it answers to the pressure it sends back, so
//! the note speaks, brightens as it is blown harder and settles, instead of being switched on. A clarinet is a tube
//! closed at the reed (hollow, odd harmonics); a saxophone a cone blown part way along (every harmonic); a flute a
//! jet of air folding over an edge; a horn lips buzzing at the note.
//!
//! These are the textbook models of McIntyre, Schumacher and Woodhouse ("On the oscillations of musical
//! instruments", 1983) and Julius Smith's digital waveguides, written from the ideas.

use serde::Deserialize;
use std::f64::consts::TAU;

/// What is blown.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Pipe {
    #[default]
    Clarinet,
    Saxophone,
    Flute,
    Horn,
}

/// A blown track's settings, as the song file has them (a track's `breath`).
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BreathSound {
    pub pipe: Pipe,
    /// How hard it is blown, 0 to 1 (a note's velocity adds to it).
    pub blow: f64,
    /// 0 dark to 1 bright: how much of the top the tube gives back.
    pub bright: f64,
    /// How much of the breath itself is heard.
    pub air: f64,
    /// How deep the vibrato is, 0 to 1, and how fast in Hz. It comes in after the note has settled.
    pub vibrato: f64,
    pub vibrato_rate: f64,
    /// How far below the note it starts, 0 to 1 (up to two semitones), as a player leans into it.
    pub scoop: f64,
    /// 0 to 1: a hum in the throat that roughens it.
    pub growl: f64,
    pub attack: f64,
    pub release: f64,
    /// Seconds a joined note takes to slide from the one before.
    pub slide: f64,
    /// How much the player shapes each note, 0 to 1: long ones swell and fall, short ones are light and quick.
    pub shape: f64,
    /// How unsteady the player is, 0 to 1.
    pub vary: f64,
}

impl Default for BreathSound {
    fn default() -> BreathSound {
        BreathSound { pipe: Pipe::Clarinet, blow: 0.5, bright: 0.5, air: 0.2, vibrato: 0.25, vibrato_rate: 5.2, scoop: 0.1, growl: 0.0, attack: 0.05, release: 0.12, slide: 0.05, shape: 0.5, vary: 0.4 }
    }
}

impl BreathSound {
    /// The settings kept to their ranges.
    #[must_use]
    pub fn clamped(self) -> BreathSound {
        let d = BreathSound::default();
        let fit = |v: f64, lo: f64, hi: f64, or: f64| if v.is_finite() { v.clamp(lo, hi) } else { or };
        BreathSound {
            pipe: self.pipe,
            blow: fit(self.blow, 0.0, 1.0, d.blow),
            bright: fit(self.bright, 0.0, 1.0, d.bright),
            air: fit(self.air, 0.0, 1.0, d.air),
            vibrato: fit(self.vibrato, 0.0, 1.0, d.vibrato),
            vibrato_rate: fit(self.vibrato_rate, 0.5, 10.0, d.vibrato_rate),
            scoop: fit(self.scoop, 0.0, 1.0, d.scoop),
            growl: fit(self.growl, 0.0, 1.0, d.growl),
            attack: fit(self.attack, 0.005, 2.0, d.attack),
            release: fit(self.release, 0.02, 3.0, d.release),
            slide: fit(self.slide, 0.0, 1.0, d.slide),
            shape: fit(self.shape, 0.0, 1.0, d.shape),
            vary: fit(self.vary, 0.0, 1.0, d.vary),
        }
    }
}

/// How a player shapes a note of `held` seconds, `time` seconds in: `shape` 0 not at all to 1 a good deal. A long note
/// swells to its middle and eases off before its end; a short one is a little lighter. A key held for who knows how long
/// swells and stays.
#[must_use]
pub fn shaped(shape: f64, time: f64, held: f64) -> f64 {
    if shape <= 0.0 {
        return 1.0;
    }
    let long = ((held - 0.25) / 0.75).clamp(0.0, 1.0);
    let up = (time / (held * 0.45).clamp(0.15, 1.2)).clamp(0.0, 1.0);
    let up = up * up * (3.0 - 2.0 * up);
    let away = ((held - time) / (held * 0.4).clamp(0.1, 1.5)).clamp(0.0, 1.0);
    let line = (0.62 + 0.38 * up) * (0.72 + 0.28 * away);
    1.0 + shape * (long * (line - 1.0) - (1.0 - long) * 0.12)
}

/// A delay line read anywhere along it, between samples too.
#[derive(Debug, Clone)]
pub(crate) struct Line {
    cells: Vec<f64>,
    at: usize,
}

impl Line {
    pub(crate) fn new(longest: f64) -> Line {
        Line { cells: vec![0.0; (longest.ceil() as usize + 6).next_power_of_two()], at: 0 }
    }
    pub(crate) fn len(&self) -> usize {
        self.cells.len()
    }
    pub(crate) fn write(&mut self, x: f64) {
        self.at = (self.at + 1) & (self.cells.len() - 1);
        self.cells[self.at] = x;
    }
    /// What was written `back` samples ago (0 is the last), by a cubic through the four around it.
    pub(crate) fn read(&self, back: f64) -> f64 {
        let mask = self.cells.len() - 1;
        let back = back.clamp(1.0, mask as f64 - 3.0);
        let whole = back.floor();
        let t = back - whole;
        let cell = |k: usize| self.cells[(self.at + self.cells.len() - k) & mask];
        let i = whole as usize;
        let (a, b, c, d) = (cell(i - 1), cell(i), cell(i + 1), cell(i + 2));
        b + 0.5 * t * (c - a + t * (2.0 * a - 5.0 * b + 4.0 * c - d + t * (3.0 * (b - c) + d - a)))
    }
}

/// A blown note sounding. Made on its first block, at the output's rate.
#[derive(Debug, Clone)]
pub struct Tube {
    s: BreathSound,
    rate: f64,
    level: f64,
    bore: Line,
    /// The saxophone's shorter side of the mouthpiece; the flute's jet.
    side: Line,
    lp: f64,
    /// The end's share of the last sample: how dark it gives the wave back, and how late that makes it.
    dark: f64,
    dc: (f64, f64),
    lips: (f64, f64),
    /// The breath's pressure as it is now, and its smoothed noise.
    breath: f64,
    joined: bool,
    air_lp: f64,
    phase: f64,
    growl: f64,
    /// Slow unsteadiness, in pitch and pressure, and where it is heading.
    sway: [f64; 2],
    toward: [f64; 2],
    time: f64,
    seed: u32,
    out_dc: (f64, f64),
}

impl Tube {
    #[must_use]
    pub fn new(sound: BreathSound, lowest: f64, rate: f64, velocity: f64, seed: u32, joined: bool) -> Tube {
        let s = sound.clamped();
        let level = velocity.clamp(0.0, 1.0);
        // Blown harder, it is brighter.
        let open = 1_200.0 * 10f64.powf(s.bright * 0.9 + level * 0.2);
        let longest = rate / lowest.max(15.0) * 2.6 + 8.0;
        let mut tube = Tube {
            s,
            rate,
            level,
            bore: Line::new(longest),
            side: Line::new(longest),
            lp: 0.0,
            dark: (-TAU * open / rate).exp(),
            dc: (0.0, 0.0),
            lips: (0.0, 0.0),
            // Joined to the note before, the air is already moving.
            breath: if joined { 0.85 } else { 0.0 },
            joined,
            air_lp: 0.0,
            phase: 0.0,
            growl: 0.0,
            sway: [0.0; 2],
            toward: [0.0; 2],
            time: 0.0,
            seed: seed.wrapping_mul(0x9e37_79b9) | 1,
            out_dc: (0.0, 0.0),
        };
        for _ in 0..4 {
            tube.noise();
        }
        tube
    }

    fn noise(&mut self) -> f64 {
        self.seed ^= self.seed << 13;
        self.seed ^= self.seed >> 17;
        self.seed ^= self.seed << 5;
        f64::from(self.seed) / f64::from(u32::MAX) * 2.0 - 1.0
    }

    /// The tongue starts the air moving at the note, so it speaks at once instead of growing out of nothing.
    fn tongue(&mut self, hz: f64) {
        let period = self.rate / hz.max(20.0);
        for i in 0..self.bore.cells.len() {
            self.bore.write((TAU * i as f64 / period).sin() * 0.2 * (0.5 + 0.5 * self.level));
        }
    }

    /// How many samples the darkening at the tube's end holds a wave at `hz` back by.
    fn held_back(&self, hz: f64) -> f64 {
        let w = TAU * hz / self.rate;
        (self.dark * w.sin()).atan2(1.0 - self.dark * w.cos()) / w
    }

    /// A tube whose wave comes back the right way up, kept going by a valve at the mouth that the wave itself pushes
    /// open, letting the next puff in. Loud waves run ahead of themselves in a long tube and lean over by `lean`: the
    /// blare of a horn blown hard.
    fn swung(&mut self, hz: f64, late: f64, mouth: f64, lean: f64, valve: &Valve) -> f64 {
        let dt = 1.0 / self.rate;
        // Kept in tune: the valve and the lean each hurry the wave, and so does taking out the steady part, down low.
        let hurry = (STEADY / (TAU * hz)).atan() / TAU;
        let whole = (self.rate / hz * (1.0 + hurry - valve.sharp - valve.pull * (lean - 0.25)) - late - 1.0).max(8.0);
        let lean = (0.05 + 0.1 * lean * self.s.bright) * whole;
        let end = self.bore.read(whole - lean * self.lp.clamp(-1.0, 1.0));
        self.lp += (1.0 - self.dark) * (end - self.lp);
        let back = 0.95 * self.lp;
        let g = (std::f64::consts::PI * hz * dt).tan();
        let band = (g * (back - self.lips.1) + self.lips.0) / (1.0 + g * (g + valve.loose));
        let low = self.lips.1 + g * band;
        self.lips = (2.0 * band - self.lips.0, 2.0 * low - self.lips.1);
        let open = (valve.rest + valve.swing * valve.loose * band).clamp(0.0, 1.0);
        let into = open * mouth + (1.0 - open) * back;
        let flat = into - self.dc.0 + (1.0 - STEADY * dt) * self.dc.1;
        self.dc = (into, flat);
        self.bore.write(flat);
        end
    }

    /// The next sample at `hz`, blown or (once let go) not. `press` is how hard a key presses, 1 as played.
    pub fn sample(&mut self, hz: f64, blown: bool, press: f64) -> f64 {
        let s = self.s;
        let dt = 1.0 / self.rate;
        if self.time == 0.0 {
            self.tongue(hz);
        }
        self.time += dt;
        // The player: unsteady a little, leaning in from below, vibrato once settled.
        if self.noise() > 1.0 - 14.0 * dt {
            self.toward = [self.noise(), self.noise()];
        }
        for k in 0..2 {
            self.sway[k] += (self.toward[k] - self.sway[k]) * 6.0 * dt;
        }
        self.phase = (self.phase + s.vibrato_rate * (1.0 + 0.15 * s.vary * self.sway[1]) * dt).fract();
        let settled = ((self.time - s.attack - 0.15) / 0.35).clamp(0.0, 1.0);
        let wave = (TAU * self.phase).sin() * s.vibrato * settled;
        let cents = wave * 32.0 + s.vary * self.sway[0] * 14.0 - 200.0 * if self.joined { 0.0 } else { s.scoop } * (-self.time / 0.045).exp();
        let hz = (hz * 2f64.powf(cents / 1200.0)).clamp(20.0, self.rate / 8.0);
        let goal = if blown { 1.0 } else { 0.0 };
        let speed = if blown { s.attack / 3.0 } else { s.release / 4.0 };
        self.breath += (goal - self.breath) * (dt / speed).min(1.0);
        let effort = ((0.25 + 0.75 * s.blow) * (0.55 + 0.45 * self.level) * press * (1.0 + 0.12 * s.vary * self.sway[1])).clamp(0.0, 1.0);
        let n = self.noise();
        self.air_lp += (1.0 - (-TAU * 5_000.0 * dt).exp()) * (n - self.air_lp);
        let mut air = s.air * self.air_lp * 0.35;
        if s.growl > 0.0 {
            self.growl = (self.growl + 78.0 * dt).fract();
            air += s.growl * 0.45 * (TAU * self.growl).sin();
        }
        let p = self.breath * (1.0 + wave * 0.12);
        let late = self.held_back(hz);
        let out = match s.pipe {
            Pipe::Clarinet => {
                // Closed at the reed: down and back is half a cycle, and comes back upside down.
                let blow = p * (0.62 + 0.38 * effort) * (1.0 + air);
                let end = self.bore.read((self.rate / hz / 2.0 - late - 1.0 ).max(1.0));
                self.lp += (1.0 - self.dark) * (end - self.lp);
                let push = -0.95 * self.lp - blow;
                let reed = (0.7 - 0.3 * push).clamp(-1.0, 1.0);
                self.bore.write(blow + push * reed);
                end * (0.6 + 0.5 * effort)
            }
            Pipe::Saxophone => {
                // A cone gives every harmonic back the right way up. Its reed beats shut on each round, and part of the
                // wave is taken out where the mouthpiece stands in for the cone's missing tip.
                let end = self.swung(hz, late, blown_at(p, 0.45, effort, air), effort * 0.35, &Valve { rest: 0.35, swing: 2.6, loose: 0.9, sharp: 0.0258, pull: 0.056 });
                self.side.write(end);
                let tip = self.side.read(self.rate / hz * AT_REED);
                (end - 0.75 * tip) * 0.8
            }
            Pipe::Flute => {
                let blow = p * (0.95 + 0.14 * effort) * (1.0 + air * 1.6);
                let whole = (self.rate / hz * 1.513 - late - 0.7).max(4.0);
                let end = self.bore.read(whole);
                self.lp += (1.0 - self.dark) * (end - self.lp);
                let back = -self.lp;
                let flat = back - self.dc.0 + (1.0 - 30.0 * dt) * self.dc.1;
                self.dc = (back, flat);
                self.side.write(blow - 0.5 * flat);
                let jet = self.side.read(whole * 0.32);
                let folded = (jet * jet * jet - jet).clamp(-1.0, 1.0);
                self.bore.write(folded + 0.5 * flat);
                end * 0.75 * (0.35 + 0.65 * effort)
            }
            Pipe::Horn => self.swung(hz, late, blown_at(p, 0.35, effort, air * 0.7), effort, &Valve { rest: 0.12, swing: 1.6, loose: 0.25, sharp: 0.0075, pull: 0.0305 }),
        };
        let level = out - self.out_dc.0 + (1.0 - 60.0 * dt) * self.out_dc.1;
        self.out_dc = (out, level);
        level + air * self.breath * 0.05
    }
}

/// The breath's pressure: `least` at the softest up to 1, roughened by the air.
fn blown_at(p: f64, least: f64, effort: f64, air: f64) -> f64 {
    p * (least + (1.0 - least) * effort) * (1.0 + air)
}

/// What opens and shuts at the mouthpiece: how open it rests, how far a wave swings it, and how loosely it follows
/// (near 0 it only swings at the note, as lips do; near 1 it follows every harmonic, as a reed does).
struct Valve {
    rest: f64,
    swing: f64,
    loose: f64,
    /// How much of a cycle it hurries the wave by.
    sharp: f64,
    /// How much more it hurries it by, blown harder.
    pull: f64,
}

/// Below about this many radians a second the steady part of the wave is taken out.
const STEADY: f64 = 30.0;

/// How far along the saxophone's cone it is blown, as a share of a cycle.
const AT_REED: f64 = 0.14;

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    const RATE: f64 = 48_000.0;

    /// Plain: no player, only the tube.
    fn plain(pipe: Pipe) -> BreathSound {
        BreathSound { pipe, air: 0.0, vibrato: 0.0, scoop: 0.0, vary: 0.0, ..BreathSound::default() }
    }
    fn play(s: BreathSound, hz: f64, seconds: f64, velocity: f64) -> Vec<f64> {
        let mut t = Tube::new(s, hz * 0.7, RATE, velocity, 3, false);
        (0..(RATE * seconds) as usize).map(|_| t.sample(hz, true, 1.0)).collect()
    }
    fn rms(x: &[f64]) -> f64 {
        (x.iter().map(|v| v * v).sum::<f64>() / x.len() as f64).sqrt()
    }
    /// How far from `hz` it sounds, in cents: eight of its cycles, by where it is most like itself.
    fn off(x: &[f64], hz: f64) -> f64 {
        let n = 6_000;
        let like = |lag: usize| x[..n].iter().zip(&x[lag..lag + n]).map(|(a, b)| a * b).sum::<f64>();
        let near = (RATE / hz * 8.0) as usize;
        let best = (near - near / 30..near + near / 30).max_by(|&a, &b| like(a).total_cmp(&like(b))).unwrap();
        1200.0 * (RATE * 8.0 / best as f64 / hz).log2()
    }
    fn at(x: &[f64], hz: f64) -> f64 {
        let (mut re, mut im) = (0.0, 0.0);
        for (n, v) in x.iter().enumerate() {
            let p = TAU * hz * n as f64 / RATE;
            re += v * p.cos();
            im += v * p.sin();
        }
        (re * re + im * im).sqrt() / x.len() as f64
    }

    #[test]
    fn each_plays_in_tune_soft_and_loud_and_speaks_within_a_quarter_second() {
        for pipe in [Pipe::Clarinet, Pipe::Saxophone, Pipe::Flute, Pipe::Horn] {
            for hz in [146.83, 261.63, 440.0, 783.99] {
                for velocity in [0.3, 1.0] {
                    let x = play(plain(pipe), hz, 1.0, velocity);
                    assert!(off(&x[24_000..], hz).abs() < 15.0, "{pipe:?} {hz} {velocity}: {} cents", off(&x[24_000..], hz));
                    assert!(rms(&x[12_000..14_400]) > 0.5 * rms(&x[36_000..]) && rms(&x[36_000..]) > 0.1, "{pipe:?} {hz} {velocity}");
                    assert!(x.iter().all(|v| v.is_finite() && v.abs() < 3.0));
                }
            }
        }
    }

    #[test]
    fn a_clarinet_is_hollow_and_a_horn_is_not_and_blown_harder_it_is_brighter() {
        let share = |pipe, k: f64| { let x = play(plain(pipe), 220.0, 1.0, 0.8); at(&x[24_000..28_800], 220.0 * k) / at(&x[24_000..28_800], 220.0) };
        assert!(share(Pipe::Clarinet, 2.0) < 0.02 && share(Pipe::Clarinet, 3.0) > 0.2);
        assert!(share(Pipe::Horn, 2.0) > 0.1);
        let second = |blow| { let x = play(BreathSound { blow, ..plain(Pipe::Horn) }, 220.0, 1.0, 0.8); at(&x[24_000..28_800], 440.0) / at(&x[24_000..28_800], 220.0) };
        assert!(second(1.0) > 1.3 * second(0.0), "{} {}", second(1.0), second(0.0));
    }

    #[test]
    fn let_go_it_dies_away_and_every_corner_stays_in_bounds() {
        for pipe in [Pipe::Clarinet, Pipe::Saxophone, Pipe::Flute, Pipe::Horn] {
            for (blow, bright, growl) in [(0.0, 0.0, 1.0), (1.0, 1.0, 1.0), (1.0, 0.0, 0.0), (0.0, 1.0, 0.0)] {
                let s = BreathSound { pipe, blow, bright, growl, air: 1.0, vibrato: 1.0, scoop: 1.0, vary: 1.0, ..BreathSound::default() };
                for hz in [65.0, 440.0, 6_000.0] {
                    let mut t = Tube::new(s, hz * 0.24, RATE, 1.0, 9, false);
                    let held: Vec<f64> = (0..24_000).map(|_| t.sample(hz, true, 1.3)).collect();
                    let after: Vec<f64> = (0..48_000).map(|_| t.sample(hz, false, 1.0)).collect();
                    assert!(held.iter().chain(&after).all(|v| v.is_finite() && v.abs() < 5.0), "{pipe:?} {hz}");
                    assert!(rms(&after[40_000..]) < 0.08 * rms(&held[12_000..]).max(0.05), "{pipe:?} {hz}: {}", rms(&after[40_000..]));
                }
            }
        }
    }

    #[test]
    fn a_player_swells_long_notes_and_plays_short_ones_lighter() {
        assert_eq!(shaped(0.0, 0.3, 2.0), 1.0);
        assert!(shaped(1.0, 0.8, 2.0) > shaped(1.0, 0.0, 2.0) + 0.2 && shaped(1.0, 0.8, 2.0) > shaped(1.0, 1.95, 2.0) + 0.1);
        assert!((shaped(1.0, 0.05, 0.1) - 0.88).abs() < 1e-9);
        assert_eq!(shaped(1.0, 60.0, crate::voice::HELD_SECONDS), 1.0);
    }

    #[test]
    fn it_reads_its_settings_and_keeps_them_in_range() {
        let s: BreathSound = serde_json::from_str(r#"{"pipe":"saxophone","blow":4,"vibratoRate":0}"#).unwrap();
        let s = s.clamped();
        assert_eq!((s.pipe, s.blow, s.vibrato_rate, s.bright), (Pipe::Saxophone, 1.0, 0.5, 0.5));
    }
}
