//! Struck things, modelled, after Live 12's Collision (manual, "Live Instrument Reference: Collision"): a mallet hits a
//! resonator, and the resonator rings at its own partials, each a mode that dies away by itself (modal synthesis).
//! Each kind of resonator has its partials where that body has them: a tuned marimba bar, a free beam, a drum's
//! membrane, a square plate, a closed pipe, a bell. A harder mallet rings the high partials more; a softer material
//! loses them sooner; where it is struck takes out the partials with a node there.
//!
//! A second body can be joined to the first by a spring, as a bar is to its tube or a drum's skin to its shell: each
//! shakes the other, so the sound moves between them, partials split and beat, and a body nobody touched sings. The
//! spring is solved together with both bodies each sample, which can never add energy, so it cannot run away. Besides
//! the strike, noise can rub or blow them, and `vary` makes no two strikes the same.

use serde::Deserialize;

/// What is struck.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Resonator {
    #[default]
    Marimba,
    Beam,
    Membrane,
    Plate,
    Pipe,
    Bell,
}

impl Resonator {
    /// Its partials, as multiples of the note's frequency.
    #[must_use]
    pub fn ratios(self) -> &'static [f64] {
        match self {
            // A marimba bar is cut so its second and third partials fall near two octaves and a third above.
            Resonator::Marimba => &[1.0, 3.99, 10.65],
            // A free bar (a xylophone left untuned): Euler-Bernoulli's free-free modes.
            Resonator::Beam => &[1.0, 2.756, 5.404, 8.933, 13.344, 18.64],
            // An ideal circular membrane: the Bessel-function zeros over the first.
            Resonator::Membrane => &[1.0, 1.594, 2.136, 2.296, 2.653, 2.918, 3.156, 3.501],
            // A simply supported square plate: (m² + n²) / 2.
            Resonator::Plate => &[1.0, 2.5, 4.0, 5.0, 6.5, 8.5, 9.0, 10.0],
            // A pipe closed at one end: the odd harmonics.
            Resonator::Pipe => &[1.0, 3.0, 5.0, 7.0, 9.0, 11.0],
            // A bell: hum, prime, tierce, quint and nominal, and above.
            Resonator::Bell => &[0.5, 1.0, 1.2, 1.5, 2.0, 2.5, 2.67, 3.0],
        }
    }
}

/// A mallet track's settings, as the song file has them (a track's `mallet`).
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MalletSound {
    pub resonator: Resonator,
    /// Seconds for the lowest partial to die away by 60 dB.
    pub decay: f64,
    /// 0 metal (every partial rings as long) to 1 wood (the high ones die far sooner).
    pub material: f64,
    /// 0 a soft mallet to 1 a hard one: how much of the high partials the strike sets ringing.
    pub hardness: f64,
    /// Where it is struck, 0 at the edge to 0.5 in the middle.
    pub position: f64,
    /// The body joined to it, if there is one.
    pub second: Second,
    /// How far the second body is tuned from the note, in semitones.
    pub tune: f64,
    /// The second body's own decay and material.
    pub second_decay: f64,
    pub second_material: f64,
    /// How firmly the two are joined: 0 not at all, 1 very.
    pub join: f64,
    /// Which is heard: 0 only the first, 1 only the second.
    pub balance: f64,
    /// The mallet strikes both, instead of the first alone.
    pub both: bool,
    /// How loud a rub of noise is that sets them going too, how bright it is (0 to 1), and the seconds it lasts.
    pub noise: f64,
    pub noise_tone: f64,
    pub noise_length: f64,
    /// How unlike each strike is to the last, 0 to 1.
    pub vary: f64,
}

/// The second body: a resonator, or none.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Second {
    #[default]
    None,
    Marimba,
    Beam,
    Membrane,
    Plate,
    Pipe,
    Bell,
}

impl Second {
    fn body(self) -> Option<Resonator> {
        Some(match self {
            Second::None => return None,
            Second::Marimba => Resonator::Marimba,
            Second::Beam => Resonator::Beam,
            Second::Membrane => Resonator::Membrane,
            Second::Plate => Resonator::Plate,
            Second::Pipe => Resonator::Pipe,
            Second::Bell => Resonator::Bell,
        })
    }
}

impl Default for MalletSound {
    fn default() -> MalletSound {
        MalletSound { resonator: Resonator::Marimba, decay: 1.2, material: 0.6, hardness: 0.5, position: 0.2,
            second: Second::None, tune: 0.0, second_decay: 2.0, second_material: 0.3, join: 0.4, balance: 0.5, both: false,
            noise: 0.0, noise_tone: 0.5, noise_length: 0.2, vary: 0.0,
        }
    }
}

impl MalletSound {
    /// The settings kept to their ranges.
    #[must_use]
    pub fn clamped(self) -> MalletSound {
        let fit = |v: f64, lo: f64, hi: f64, or: f64| if v.is_finite() { v.clamp(lo, hi) } else { or };
        MalletSound {
            resonator: self.resonator,
            decay: fit(self.decay, 0.05, 20.0, 1.2),
            material: fit(self.material, 0.0, 1.0, 0.6),
            hardness: fit(self.hardness, 0.0, 1.0, 0.5),
            position: fit(self.position, 0.02, 0.5, 0.2),
            second: self.second,
            tune: fit(self.tune, -36.0, 36.0, 0.0),
            second_decay: fit(self.second_decay, 0.05, 20.0, 2.0),
            second_material: fit(self.second_material, 0.0, 1.0, 0.3),
            join: fit(self.join, 0.0, 1.0, 0.4),
            balance: fit(self.balance, 0.0, 1.0, 0.5),
            both: self.both,
            noise: fit(self.noise, 0.0, 1.0, 0.0),
            noise_tone: fit(self.noise_tone, 0.0, 1.0, 0.5),
            noise_length: fit(self.noise_length, 0.005, 10.0, 0.2),
            vary: fit(self.vary, 0.0, 1.0, 0.0),
        }
    }
}

impl MalletSound {
    /// The seconds it goes on sounding while the key is held.
    #[must_use]
    pub fn rings(&self) -> f64 {
        let second = if self.second == Second::None { 0.0 } else { self.second_decay };
        let rub = if self.noise > 0.0 { self.noise_length } else { 0.0 };
        self.decay.max(second) * 1.5 + rub
    }
}

/// The most partials a resonator has.
const MAX_MODES: usize = 8;

/// One partial ringing: a point going round and in, once a cycle (`im` is where the body is, `re` how fast it moves).
#[derive(Debug, Clone, Copy, Default)]
struct Mode {
    re: f64,
    im: f64,
    cos: f64,
    sin: f64,
    /// How much a push where it is struck sets this partial going.
    hit: f64,
    /// How much it moves where the other body is joined on.
    port: f64,
}

/// A body: its partials.
#[derive(Debug, Clone, Copy, Default)]
struct Body {
    modes: [Mode; MAX_MODES],
    count: usize,
}

/// How a body is made and struck.
struct Make {
    shape: Resonator,
    hz: f64,
    decay: f64,
    material: f64,
    position: f64,
    /// Above this a strike sets partials going less and less.
    corner: f64,
}

impl Body {
    fn new(make: &Make, rate: f64) -> Body {
        let mut body = Body::default();
        for (k, ratio) in make.shape.ratios().iter().enumerate() {
            let f = make.hz * ratio;
            if f >= rate * 0.45 || body.count >= MAX_MODES {
                break;
            }
            // Wood loses its high partials far sooner than metal does.
            let t60 = make.decay / (1.0 + make.material * 6.0 * (ratio - 1.0).max(0.0));
            let r = 10f64.powf(-3.0 / (rate * t60.max(0.005)));
            let w = std::f64::consts::TAU * f / rate;
            let nth = k as f64 + 1.0;
            // A node where it is struck: the partial is barely set going there.
            let node = (std::f64::consts::PI * nth * make.position).sin().abs().max(0.05);
            let strike = 1.0 / (1.0 + (f / make.corner).powi(2));
            body.modes[body.count] = Mode {
                re: 0.0,
                im: 0.0,
                cos: r * w.cos(),
                sin: r * w.sin(),
                hit: node * strike / nth.sqrt(),
                port: (std::f64::consts::PI * nth * JOINED_AT).sin() / nth.sqrt(),
            };
            body.count += 1;
        }
        body
    }

    fn push(&mut self, force: f64) {
        for m in &mut self.modes[..self.count] {
            m.re += m.hit * force;
        }
    }

    /// How fast it moves where the other is joined on, and how much a push there would add.
    fn port(&self) -> (f64, f64) {
        self.modes[..self.count].iter().fold((0.0, 0.0), |(v, g), m| (v + m.port * m.re, g + m.port * m.port))
    }

    fn pull(&mut self, force: f64) {
        for m in &mut self.modes[..self.count] {
            m.re += m.port * force;
        }
    }

    fn step(&mut self) -> f64 {
        let mut out = 0.0;
        for m in &mut self.modes[..self.count] {
            (m.re, m.im) = (m.re * m.cos - m.im * m.sin, m.re * m.sin + m.im * m.cos);
            out += m.im;
        }
        out
    }
}

/// How far along each body the two are joined.
const JOINED_AT: f64 = 0.31;

/// A struck resonator sounding: its partials, and those of the body joined to it. Made on the note's first block, at
/// the output's rate.
#[derive(Debug, Clone)]
pub struct Modes {
    first: Body,
    second: Option<Body>,
    both: bool,
    balance: f64,
    /// The spring between them: how stiff, and how far it is pulled (with half its last move, as its rule has it).
    stiff: f64,
    pulled: f64,
    /// The rub: how loud, how it dies away, and its tone.
    rub: f64,
    rub_keep: f64,
    rub_tone: f64,
    rub_lp: f64,
    seed: u32,
}

fn next(seed: &mut u32) -> f64 {
    *seed ^= *seed << 13;
    *seed ^= *seed >> 17;
    *seed ^= *seed << 5;
    f64::from(*seed) / f64::from(u32::MAX) * 2.0 - 1.0
}

impl Modes {
    /// The resonator struck at `velocity` (0 to 1), its first partial at `hz`, at `rate` samples a second. `seed` makes
    /// its rub and its small differences.
    #[must_use]
    pub fn new(sound: MalletSound, hz: f64, rate: f64, velocity: f64, seed: u32) -> Modes {
        let s = sound.clamped();
        let mut seed = seed.wrapping_mul(0x9e37_79b9) | 1;
        for _ in 0..4 {
            next(&mut seed);
        }
        let mut near = |by: f64| s.vary * by * next(&mut seed);
        let level = (velocity.clamp(0.0, 1.0) * 10f64.powf(near(2.5) / 20.0)).min(1.0);
        let hardness = (s.hardness + near(0.18)).clamp(0.0, 1.0);
        let position = (s.position + near(0.12)).clamp(0.02, 0.5);
        // The mallet: softer cuts the strike's top lower, and a harder hit is brighter, as on a real bar.
        let corner = hz * (1.5 + 14.0 * hardness * hardness) * (0.6 + 0.4 * level);
        let mut first = Body::new(&Make { shape: s.resonator, hz, decay: s.decay, material: s.material, position, corner }, rate);
        let mut second = s.second.body().map(|shape| Body::new(&Make { shape, hz: hz * 2f64.powf(s.tune / 12.0), decay: s.second_decay, material: s.second_material, position, corner }, rate));
        first.push(level);
        if let (Some(b), true) = (&mut second, s.both) {
            b.push(level);
        }
        // As stiff as would bounce a body at from far below the note to well above it.
        let bounce = std::f64::consts::TAU * hz * 0.06 * 40f64.powf(s.join) / rate;
        Modes {
            first,
            second,
            both: s.both,
            balance: s.balance,
            stiff: if s.join > 0.0 { (bounce * bounce).min(4.0) } else { 0.0 },
            pulled: 0.0,
            // A longer rub pushes more often: as loud a sample, whatever the note.
            rub: s.noise * s.noise * level * (hz / rate).sqrt() * 0.5,
            rub_keep: 10f64.powf(-3.0 / (rate * s.noise_length)),
            rub_tone: 1.0 - (-std::f64::consts::TAU * 150.0 * 80f64.powf(s.noise_tone) / rate).exp(),
            rub_lp: 0.0,
            seed,
        }
    }

    /// The resonator's next sample.
    pub fn sample(&mut self) -> f64 {
        if self.rub > 1e-7 {
            let n = next(&mut self.seed);
            self.rub_lp += self.rub_tone * (n - self.rub_lp);
            let push = self.rub * self.rub_lp;
            self.rub *= self.rub_keep;
            self.first.push(push);
            if let (Some(b), true) = (&mut self.second, self.both) {
                b.push(push);
            }
        }
        let Some(second) = &mut self.second else { return self.first.step() };
        if self.stiff > 0.0 {
            let ((v1, g1), (v2, g2)) = (self.first.port(), second.port());
            let force = self.stiff * (self.pulled + (v2 - v1) / 2.0) / (1.0 + self.stiff * (g1 + g2) / 2.0);
            let apart = v2 - v1 - (g1 + g2) * force;
            self.pulled += apart;
            self.first.pull(force);
            second.pull(-force);
        }
        let (a, b) = (self.first.step(), second.step());
        // Each at full until the balance passes the middle.
        a * (2.0 - 2.0 * self.balance).min(1.0) + b * (2.0 * self.balance).min(1.0)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn render(sound: MalletSound, hz: f64, seconds: f64) -> Vec<f64> {
        let mut m = Modes::new(sound, hz, 48_000.0, 0.9, 1);
        (0..(48_000.0 * seconds) as usize).map(|_| m.sample()).collect()
    }
    fn rms(x: &[f64]) -> f64 {
        (x.iter().map(|v| v * v).sum::<f64>() / x.len() as f64).sqrt()
    }
    /// How much of `x` is at `hz` (one bin of a Fourier transform, over a whole number of its cycles).
    fn at(x: &[f64], hz: f64) -> f64 {
        let (mut re, mut im) = (0.0, 0.0);
        for (n, v) in x.iter().enumerate() {
            let p = std::f64::consts::TAU * hz * n as f64 / 48_000.0;
            re += v * p.cos();
            im += v * p.sin();
        }
        (re * re + im * im).sqrt() / x.len() as f64
    }

    #[test]
    fn a_marimba_bar_rings_at_its_note_and_its_tuned_partial() {
        let x = render(MalletSound { hardness: 1.0, material: 0.0, ..MalletSound::default() }, 220.0, 0.5);
        let w = &x[0..12_000];
        assert!(at(w, 220.0) > 10.0 * at(w, 300.0), "{} {}", at(w, 220.0), at(w, 300.0));
        assert!(at(w, 220.0 * 3.99) > 10.0 * at(w, 700.0));
    }

    #[test]
    fn wood_loses_its_high_partials_sooner_and_a_soft_mallet_hits_them_less() {
        let tail = |s: MalletSound| { let x = render(s, 220.0, 0.6); at(&x[19_200..28_800], 220.0 * 3.99) / at(&x[19_200..28_800], 220.0) };
        let metal = tail(MalletSound { material: 0.0, hardness: 1.0, ..MalletSound::default() });
        let wood = tail(MalletSound { material: 1.0, hardness: 1.0, ..MalletSound::default() });
        assert!(wood < metal * 0.2, "{wood} {metal}");
        let start = |h: f64| { let x = render(MalletSound { hardness: h, ..MalletSound::default() }, 220.0, 0.1); at(&x[..4_800], 220.0 * 3.99) / at(&x[..4_800], 220.0) };
        assert!(start(0.0) < start(1.0) * 0.5);
    }

    #[test]
    fn it_dies_away_by_its_decay_and_never_runs_away() {
        let short = render(MalletSound { decay: 0.2, ..MalletSound::default() }, 110.0, 1.0);
        let long = render(MalletSound { decay: 4.0, ..MalletSound::default() }, 110.0, 1.0);
        assert!(rms(&short[38_400..48_000]) < rms(&long[38_400..48_000]) * 0.01);
        for r in [Resonator::Marimba, Resonator::Beam, Resonator::Membrane, Resonator::Plate, Resonator::Pipe, Resonator::Bell] {
            let x = render(MalletSound { resonator: r, decay: 20.0, material: 0.0, hardness: 1.0, ..MalletSound::default() }, 2_000.0, 0.5);
            assert!(x.iter().all(|v| v.is_finite() && v.abs() < 4.0), "{r:?}");
            assert!(rms(&x) > 0.01, "{r:?}");
        }
    }

    #[test]
    fn a_partial_above_the_top_is_left_out_and_settings_are_kept_in_range() {
        let m = Modes::new(MalletSound { resonator: Resonator::Pipe, ..MalletSound::default() }, 4_000.0, 48_000.0, 1.0, 1);
        // 4, 12 and 20 kHz are under 0.45 of the rate; 28 kHz is not.
        assert_eq!(m.first.count, 3);
        let s = MalletSound { resonator: Resonator::Bell, decay: f64::INFINITY, material: -1.0, hardness: 3.0, position: 0.9, ..MalletSound::default() }.clamped();
        assert_eq!((s.decay, s.material, s.hardness, s.position), (1.2, 0.0, 1.0, 0.5));
        let parsed: MalletSound = serde_json::from_str(r#"{"resonator":"membrane","decay":0.5}"#).unwrap();
        assert_eq!((parsed.resonator, parsed.decay, parsed.material), (Resonator::Membrane, 0.5, 0.6));
    }

    #[test]
    fn a_body_joined_on_sings_though_nobody_struck_it_and_moves_the_first() {
        let two = |join: f64, balance: f64| render(MalletSound { second: Second::Plate, tune: 0.0, second_decay: 4.0, decay: 4.0, material: 0.0, join, balance, ..MalletSound::default() }, 220.0, 2.0);
        assert!(rms(&two(0.0, 1.0)) < 1e-9, "not joined, it is silent");
        assert!(rms(&two(0.4, 1.0)) > 0.03, "{}", rms(&two(0.4, 1.0)));
        // The two trade the note back and forth, so the first swells and fades instead of only dying away.
        let first = two(0.4, 0.0);
        let level: Vec<f64> = first.chunks(1_200).map(rms).collect();
        let rises = level.windows(2).filter(|w| w[1] > w[0] * 1.02).count();
        assert!(rises > 5, "{rises} {level:?}");
    }

    #[test]
    fn two_joined_bodies_never_gain_energy_however_they_are_joined() {
        for second in [Second::Marimba, Second::Beam, Second::Membrane, Second::Plate, Second::Pipe, Second::Bell] {
            for join in [0.1, 0.5, 1.0] {
                for (hz, tune) in [(40.0, 24.0), (220.0, 0.0), (2_000.0, -12.0), (4_000.0, 12.0)] {
                    let x = render(MalletSound { second, tune, join, both: true, decay: 20.0, second_decay: 20.0, material: 0.0, second_material: 0.0, hardness: 1.0, ..MalletSound::default() }, hz, 1.5);
                    let (early, late) = (rms(&x[..24_000]), rms(&x[48_000..]));
                    assert!(x.iter().all(|v| v.is_finite() && v.abs() < 8.0) && late < early * 1.3, "{second:?} {join} {hz}: {early} {late}");
                }
            }
        }
    }

    #[test]
    fn a_rub_keeps_it_going_and_no_two_varied_strikes_are_the_same() {
        let s = MalletSound { noise: 1.0, noise_length: 4.0, decay: 0.3, ..MalletSound::default() };
        let (rubbed, struck) = (render(s, 220.0, 1.5), render(MalletSound { noise: 0.0, ..s }, 220.0, 1.5));
        assert!(rms(&rubbed[48_000..]) > 0.01 && rms(&rubbed[48_000..]) > 20.0 * rms(&struck[48_000..]), "{}", rms(&rubbed[48_000..]));
        let hit = |vary: f64, seed: u32| { let mut m = Modes::new(MalletSound { vary, ..MalletSound::default() }, 220.0, 48_000.0, 0.8, seed); (0..4_800).map(|_| m.sample()).collect::<Vec<f64>>() };
        assert_eq!(hit(0.0, 1), hit(0.0, 2));
        assert_eq!(hit(0.6, 1), hit(0.6, 1));
        assert_ne!(hit(0.6, 1), hit(0.6, 2));
    }
}
