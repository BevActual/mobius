//! Talk Box: a track that speaks. It gives a synth the mouth a talk box gives a guitar: the resonances of a vowel, moving
//! from one vowel to another with each note, with the beat, or by hand. Or it follows another track's voice, band by
//! band, as a vocoder does (Live 12 manual, 29 "Live Audio Effect Reference", Vocoder: the voice is the modulator, this
//! track the carrier); then the words are the voice's and the vowels rest.
//!
//! The vowels' first three resonances are the averages for men measured by Peterson and Barney ("Control Methods Used in
//! a Study of the Vowels", 1952); the fourth, and how loud each is, are ours:
//! brighter than a throat makes them, so words are heard over a loud song.
use crate::pump::Starts;
use serde_json::Value;
use std::f64::consts::{PI, TAU};

/// A mouth: four resonances (Hz) and how loud each is (dB).
#[derive(Clone, Copy)]
struct Mouth {
    hz: [f64; 4],
    db: [f64; 4],
}

/// How wide each resonance is, in Hz, at the middle of Sharp.
const WIDTHS: [f64; 4] = [110.0, 140.0, 200.0, 280.0];

fn mouth(vowel: &str) -> Mouth {
    match vowel {
        "eh" => Mouth { hz: [530.0, 1840.0, 2480.0, 3500.0], db: [0.0, 0.0, -5.0, -10.0] },
        "ee" => Mouth { hz: [270.0, 2290.0, 3010.0, 3600.0], db: [0.0, 0.0, -2.0, -6.0] },
        "oh" => Mouth { hz: [570.0, 840.0, 2410.0, 3300.0], db: [0.0, -2.0, -15.0, -19.0] },
        "oo" => Mouth { hz: [300.0, 870.0, 2240.0, 3200.0], db: [0.0, -9.0, -21.0, -25.0] },
        _ => Mouth { hz: [730.0, 1090.0, 2440.0, 3400.0], db: [0.0, 1.0, -9.0, -14.0] },
    }
}

/// How the mouth moves from its first vowel to its second.
#[derive(Clone, Copy, PartialEq)]
enum Moves {
    /// From the first to the second as each note starts, over `time`.
    Note,
    /// There and back, once each `time`, in time with the song.
    Beat,
    /// Where Mouth is.
    Hand,
}

/// A band-pass that can be moved every sample without clicking (a trapezoidal state-variable filter), with a gain of 1
/// at its middle. One set of settings, `N` sounds through it.
#[derive(Clone, Copy)]
struct Band<const N: usize> {
    a: [f64; 3],
    k: f64,
    s: [[f64; 2]; N],
}

impl<const N: usize> Band<N> {
    fn new(hz: f64, q: f64, rate: f64) -> Band<N> {
        let mut b = Band { a: [0.0; 3], k: 1.0, s: [[0.0; 2]; N] };
        b.set(hz, q, rate);
        b
    }

    fn set(&mut self, hz: f64, q: f64, rate: f64) {
        let g = (PI * (hz / rate).clamp(1e-4, 0.45)).tan();
        self.k = 1.0 / q;
        let a1 = 1.0 / (1.0 + g * (g + self.k));
        self.a = [a1, g * a1, g * g * a1];
    }

    fn run(&mut self, n: usize, x: f64) -> f64 {
        let [s1, s2] = self.s[n];
        let v3 = x - s2;
        let v1 = self.a[0] * s1 + self.a[1] * v3;
        let v2 = s2 + self.a[1] * s1 + self.a[2] * v3;
        // A tail far below hearing is let go, so it never reaches denormal values.
        self.s[n] = if v1.abs() + v2.abs() < 1e-18 { [0.0; 2] } else { [2.0 * v1 - s1, 2.0 * v2 - s2] };
        self.k * v1
    }
}

/// The bands a voice is followed in: from 110 Hz to 7.6 kHz, evenly by ear.
const BANDS: usize = 22;
const LOWEST: f64 = 110.0;
const HIGHEST: f64 = 7_600.0;

/// One band of the vocoder: the voice's (twice through, for steeper sides), and this track's.
struct Voiced {
    hz: f64,
    voice: [Band<1>; 2],
    own: [Band<2>; 2],
    level: f64,
}

/// A voice followed band by band.
struct Follow {
    bands: Vec<Voiced>,
    up: f64,
    down: f64,
    /// The voice's hiss (s, t, ch), which this track has nothing to make from: heard as it is.
    hiss: Band<1>,
    /// The loudest the voice has been lately: while it is far under this it is silent, and the levels wait.
    loudest: f64,
    now: f64,
}

pub struct Talk {
    from: Mouth,
    to: Mouth,
    moves: Moves,
    /// In beats.
    time: f64,
    sharp: f64,
    seconds_per_beat: f64,
    formants: [Band<2>; 4],
    gains: [f64; 4],
    edge: [Band<2>; 2],
    starts: Starts,
    /// Whether the engine says where notes start; until it does, they are heard for.
    told: bool,
    /// Beats since the last note started.
    since: f64,
    free: f64,
    /// Samples until its resonances are worked out again.
    wait: u32,
    /// How loud the driven sound and what goes out are, slowly, so the mouth doesn't change how loud the track is.
    levels: [f64; 2],
    slow: f64,
    follow: Option<Box<Follow>>,
    tuned: f64,
}

/// How often the resonances move, in samples.
const STEP: u32 = 16;
/// How loud the edge over a mouth's resonances is.
const EDGE: f64 = 0.4;
/// The most it turns up what its narrow resonances leave of a sound.
const MOST: f64 = 12.0;

impl Talk {
    pub fn new(p: &Value, seconds_per_beat: f64, rate: f64) -> Talk {
        let word = |k: &str| p.get(k).and_then(Value::as_str).unwrap_or("");
        let n = |k: &str, or: f64| p.get(k).and_then(Value::as_f64).filter(|v| v.is_finite()).unwrap_or(or);
        Talk {
            from: mouth(word("from")),
            to: mouth(if word("to").is_empty() { "oh" } else { word("to") }),
            moves: match word("moves") {
                "beat" => Moves::Beat,
                "hand" => Moves::Hand,
                _ => Moves::Note,
            },
            time: n("time", 2.0).clamp(0.25, 64.0) / 4.0,
            sharp: n("sharp", 0.5).clamp(0.0, 1.0),
            seconds_per_beat,
            formants: [Band::new(1000.0, 5.0, rate); 4],
            gains: [0.0; 4],
            edge: [Band::new(8_000.0, 0.7, rate); 2],
            starts: Starts::new(rate),
            told: false,
            since: 0.0,
            free: 0.0,
            wait: 0,
            levels: [0.0; 2],
            slow: 1.0 - (-1.0 / (0.12 * rate)).exp(),
            follow: None,
            tuned: f64::NAN,
        }
    }

    /// Follows another track's voice from now on.
    pub fn follow(&mut self, rate: f64) {
        let step = (HIGHEST / LOWEST).powf(1.0 / (BANDS - 1) as f64);
        let q = 1.0 / (step.sqrt() - 1.0 / step.sqrt()) * (0.7 + 0.9 * self.sharp);
        let bands = (0..BANDS)
            .map(|i| {
                let hz = LOWEST * step.powi(i as i32);
                Voiced { hz, voice: [Band::new(hz, q, rate); 2], own: [Band::new(hz, q, rate); 2], level: 0.0 }
            })
            .collect();
        let ease = |s: f64| 1.0 - (-1.0 / (s * rate)).exp();
        self.follow = Some(Box::new(Follow { bands, up: ease(0.004), down: ease(0.022), hiss: Band::new(6_500.0, 0.8, rate), loudest: 0.0, now: 0.0 }));
        // Slower than the voice's own words, which are to be heard as louder and quieter.
        self.slow = ease(0.6);
    }

    /// One sample. `starts`: whether a note starts here, or None where nobody says. `mouth` (0 to 1), `tone`
    /// (semitones: a smaller or bigger head) and `drive` (0 to 1) can move as it plays.
    #[allow(clippy::too_many_arguments)]
    pub fn process(&mut self, (l, r): (f32, f32), clock: Option<(f64, f64)>, starts: Option<bool>, key: f32, [mouth, tone, drive]: [f64; 3], rate: f64) -> (f32, f32) {
        // Driven first: a mouth can only shape what is there, and a driven sound has more above.
        let push = 1.0 + 11.0 * drive.clamp(0.0, 1.0);
        let bend = push.sqrt();
        let x = [l, r].map(|v| if push > 1.0 { (f64::from(v) * push).tanh() / bend } else { f64::from(v) });
        let mut y = [0.0; 2];
        let mut listening = true;
        if let Some(f) = &mut self.follow {
            if self.wait == 0 {
                self.wait = STEP;
                if self.tuned != tone {
                    self.tuned = tone;
                    let by = 2f64.powf(tone.clamp(-12.0, 12.0) / 12.0);
                    let step = (HIGHEST / LOWEST).powf(0.5 / (BANDS - 1) as f64);
                    let q = 1.0 / (step - 1.0 / step) * (0.7 + 0.9 * self.sharp);
                    for b in &mut f.bands {
                        for own in &mut b.own {
                            own.set(b.hz * by, q, rate);
                        }
                    }
                }
            }
            let v = f64::from(key);
            f.now += (v * v - f.now) * f.down;
            f.loudest = f.now.max(f.loudest * (1.0 - 0.1 / rate));
            listening = f.now > f.loudest * 1e-3 && f.now > 1e-9;
            for b in &mut f.bands {
                let heard = b.voice[0].run(0, v);
                let heard = b.voice[1].run(0, heard).abs();
                b.level += (heard - b.level) * if heard > b.level { f.up } else { f.down };
                for ch in 0..2 {
                    let own = b.own[0].run(ch, x[ch]);
                    y[ch] += b.own[1].run(ch, own) * b.level * (b.hz / 700.0).sqrt().clamp(0.7, 3.0);
                }
            }
            let hiss = f.hiss.run(0, v) * 0.5 * self.levels[0].sqrt();
            // By how loud the voice is, so a quiet one speaks as clearly.
            let voice = f.loudest.sqrt().max(1e-6);
            for out in &mut y {
                *out = (*out + hiss) / voice;
            }
        } else {
            let per = clock.map_or(1.0 / (rate * self.seconds_per_beat), |(_, per)| per);
            self.since += per;
            self.free = (self.free + per / self.time).fract();
            let started = match starts {
                Some(s) => {
                    self.told |= s;
                    s
                }
                None => false,
            };
            let heard = self.starts.hear(x[0].abs().max(x[1].abs()));
            if started || (!self.told && heard) {
                self.since = 0.0;
                self.wait = 0;
            }
            if self.wait == 0 {
                self.wait = STEP;
                let at = match self.moves {
                    Moves::Hand => mouth.clamp(0.0, 1.0),
                    Moves::Note => (1.0 - (PI * (self.since / self.time).min(1.0)).cos()) / 2.0,
                    Moves::Beat => (1.0 - (TAU * clock.map_or(self.free, |(beat, _)| (beat / self.time).rem_euclid(1.0))).cos()) / 2.0,
                };
                let by = 2f64.powf(tone.clamp(-12.0, 12.0) / 12.0);
                // From 2.2 times as wide to half.
                let wide = 2.2 * (0.5f64 / 2.2).powf(self.sharp);
                for (i, band) in self.formants.iter_mut().enumerate() {
                    let hz = self.from.hz[i] * (self.to.hz[i] / self.from.hz[i]).powf(at);
                    band.set(hz * by, (hz / (WIDTHS[i] * wide)).max(0.7), rate);
                    // Side by side, resonances cancel between them unless every other one is turned over.
                    let sign = if i % 2 == 0 { 1.0 } else { -1.0 };
                    self.gains[i] = sign * 10f64.powf((self.from.db[i] + (self.to.db[i] - self.from.db[i]) * at) / 20.0);
                }
            }
            // What is over the mouth's own resonances, quietly: the edge that carries a word over a loud song.
            for ch in 0..2 {
                let once = self.edge[0].run(ch, x[ch]);
                y[ch] = self.edge[1].run(ch, once) * EDGE;
            }
            for (band, gain) in self.formants.iter_mut().zip(self.gains) {
                for ch in 0..2 {
                    y[ch] += band.run(ch, x[ch]) * gain;
                }
            }
        }
        self.wait -= 1;
        if listening {
            let power = |v: [f64; 2]| (v[0] * v[0] + v[1] * v[1]) / 2.0;
            self.levels[0] += (power(x) - self.levels[0]) * self.slow;
            self.levels[1] += (power(y) - self.levels[1]) * self.slow;
        }
        let gain = if self.levels[1] > 1e-12 { (self.levels[0] / self.levels[1]).sqrt().min(MOST) } else { 1.0 };
        ((y[0] * gain) as f32, (y[1] * gain) as f32)
    }
}
