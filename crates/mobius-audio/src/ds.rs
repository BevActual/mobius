//! Drum Synths (Live 12 manual, 33.1.1 to 33.1.8: DS Clang, DS Clap, DS Cymbal, DS FM, DS HH, DS Kick, DS Snare and
//! DS Tom): a drum pad can play one of these in place of its kit drum, each built from oscillators, noise and filters
//! with the controls the manual gives it. Every one has Decay (how long it rings, to -60 dB) and Volume.
use serde::Deserialize;
use std::f64::consts::TAU;

/// A song file's Drum Synth, or none when it names a type there is none of (so the rest of the song still reads).
///
/// # Errors
/// Never: a synth that can't be read is left out.
pub fn lenient<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<DrumSynth>, D::Error> {
    let v = serde_json::Value::deserialize(d)?;
    Ok(serde_json::from_value(v).ok())
}

/// What a pad's Drum Synth is, with its own controls (song-format.ts `DrumSynth`).
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum DrumSynth {
    Kick(Kick),
    Snare(Snare),
    Clap(Clap),
    Hat(Hat),
    Tom(Tom),
    Cymbal(Cymbal),
    Fm(Fm),
    Clang(Clang),
}

/// DS Kick (33.1.6): a sine swept down from `env`, with Drive, OT (overtones), Attack and a Click.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Kick {
    /// Hz.
    pub pitch: f64,
    pub env: f64,
    pub drive: f64,
    pub ot: f64,
    pub attack: f64,
    pub click: bool,
    pub decay: f64,
    pub volume: f64,
}

/// The filter DS Snare's noise goes through.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum NoiseFilter {
    Low,
    #[default]
    High,
    Band,
}

/// DS Snare (33.1.7): a pitched body (Color its tone) and filtered noise (Tone its presence).
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Snare {
    /// Semitones.
    pub tune: f64,
    pub color: f64,
    pub tone: f64,
    pub filter: NoiseFilter,
    pub decay: f64,
    pub volume: f64,
}

/// DS Clap (33.1.2): bursts of filtered noise, `sloppy` apart and spread left and right, then a noise tail.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Clap {
    pub tune: f64,
    pub sloppy: f64,
    pub tail: f64,
    pub spread: f64,
    pub tone: f64,
    pub decay: f64,
    pub volume: f64,
}

/// DS HH (33.1.5): noise (white or pink) and a metallic tone through a high-pass at Tone.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Hat {
    pub pitch: f64,
    pub tone: f64,
    pub attack: f64,
    pub pink: bool,
    pub decay: f64,
    pub volume: f64,
}

/// DS Tom (33.1.8): a pitched body bent down by Bend, with membrane resonances (Tone) and a filter (Color).
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Tom {
    /// Hz.
    pub pitch: f64,
    pub color: f64,
    pub tone: f64,
    pub bend: f64,
    pub decay: f64,
    pub volume: f64,
}

/// DS Cymbal (33.1.3): square waves and high-passed noise, Tone the high-pass.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Cymbal {
    pub pitch: f64,
    pub tone: f64,
    pub decay: f64,
    pub volume: f64,
}

/// DS FM (33.1.4): a sine modulated by another with feedback, Mod blending the modulator's ratio, through a low-pass.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Fm {
    /// Hz.
    pub pitch: f64,
    pub tone: f64,
    pub feedback: f64,
    pub amount: f64,
    #[serde(rename = "mod")]
    pub blend: f64,
    pub decay: f64,
    pub volume: f64,
}

/// DS Clang (33.1.1): two cowbell tones (A and B), noise and a filter; or, with Clave on, a clave with Repeats.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Clang {
    /// Hz.
    pub pitch: f64,
    pub tone_a: f64,
    pub tone_b: f64,
    pub filter: f64,
    pub noise: f64,
    pub clave: bool,
    pub repeat: f64,
    pub decay: f64,
    pub volume: f64,
}

impl Default for Kick {
    fn default() -> Kick {
        Kick {
            pitch: 50.0,
            env: 0.5,
            drive: 0.1,
            ot: 0.0,
            attack: 0.1,
            click: true,
            decay: 0.6,
            volume: 0.8,
        }
    }
}
impl Default for Snare {
    fn default() -> Snare {
        Snare {
            tune: 0.0,
            color: 0.5,
            tone: 0.6,
            filter: NoiseFilter::High,
            decay: 0.3,
            volume: 0.8,
        }
    }
}
impl Default for Clap {
    fn default() -> Clap {
        Clap {
            tune: 0.0,
            sloppy: 0.4,
            tail: 0.5,
            spread: 0.3,
            tone: 0.5,
            decay: 0.3,
            volume: 0.8,
        }
    }
}
impl Default for Hat {
    fn default() -> Hat {
        Hat {
            pitch: 0.0,
            tone: 0.5,
            attack: 0.0,
            pink: false,
            decay: 0.12,
            volume: 0.8,
        }
    }
}
impl Default for Tom {
    fn default() -> Tom {
        Tom {
            pitch: 110.0,
            color: 0.5,
            tone: 0.4,
            bend: 0.4,
            decay: 0.5,
            volume: 0.8,
        }
    }
}
impl Default for Cymbal {
    fn default() -> Cymbal {
        Cymbal {
            pitch: 0.0,
            tone: 0.5,
            decay: 1.5,
            volume: 0.8,
        }
    }
}
impl Default for Fm {
    fn default() -> Fm {
        Fm {
            pitch: 200.0,
            tone: 0.7,
            feedback: 0.2,
            amount: 0.5,
            blend: 0.3,
            decay: 0.4,
            volume: 0.8,
        }
    }
}
impl Default for Clang {
    fn default() -> Clang {
        Clang {
            pitch: 560.0,
            tone_a: 0.8,
            tone_b: 0.6,
            filter: 0.5,
            noise: 0.1,
            clave: false,
            repeat: 0.0,
            decay: 0.25,
            volume: 0.8,
        }
    }
}

/// `v` kept from `lo` to `hi`, or `or` when it is not a number.
fn fit(v: f64, lo: f64, hi: f64, or: f64) -> f64 {
    if v.is_finite() { v.clamp(lo, hi) } else { or }
}

impl DrumSynth {
    /// Every control kept in its range (song-format.ts `DS_PARAMS`).
    #[must_use]
    pub fn clamped(&self) -> DrumSynth {
        let u = |v: f64, or: f64| fit(v, 0.0, 1.0, or);
        let st = |v: f64| fit(v, -24.0, 24.0, 0.0);
        match self {
            DrumSynth::Kick(k) => {
                let d = Kick::default();
                DrumSynth::Kick(Kick {
                    pitch: fit(k.pitch, 30.0, 150.0, d.pitch),
                    env: u(k.env, d.env),
                    drive: u(k.drive, d.drive),
                    ot: u(k.ot, 0.0),
                    attack: u(k.attack, d.attack),
                    click: k.click,
                    decay: fit(k.decay, 0.05, 3.0, d.decay),
                    volume: u(k.volume, d.volume),
                })
            }
            DrumSynth::Snare(s) => {
                let d = Snare::default();
                DrumSynth::Snare(Snare {
                    tune: st(s.tune),
                    color: u(s.color, d.color),
                    tone: u(s.tone, d.tone),
                    filter: s.filter,
                    decay: fit(s.decay, 0.05, 2.0, d.decay),
                    volume: u(s.volume, d.volume),
                })
            }
            DrumSynth::Clap(c) => {
                let d = Clap::default();
                DrumSynth::Clap(Clap {
                    tune: st(c.tune),
                    sloppy: u(c.sloppy, d.sloppy),
                    tail: u(c.tail, d.tail),
                    spread: u(c.spread, d.spread),
                    tone: u(c.tone, d.tone),
                    decay: fit(c.decay, 0.05, 2.0, d.decay),
                    volume: u(c.volume, d.volume),
                })
            }
            DrumSynth::Hat(h) => {
                let d = Hat::default();
                DrumSynth::Hat(Hat {
                    pitch: st(h.pitch),
                    tone: u(h.tone, d.tone),
                    attack: u(h.attack, 0.0),
                    pink: h.pink,
                    decay: fit(h.decay, 0.02, 2.0, d.decay),
                    volume: u(h.volume, d.volume),
                })
            }
            DrumSynth::Tom(t) => {
                let d = Tom::default();
                DrumSynth::Tom(Tom {
                    pitch: fit(t.pitch, 50.0, 400.0, d.pitch),
                    color: u(t.color, d.color),
                    tone: u(t.tone, d.tone),
                    bend: u(t.bend, d.bend),
                    decay: fit(t.decay, 0.05, 3.0, d.decay),
                    volume: u(t.volume, d.volume),
                })
            }
            DrumSynth::Cymbal(c) => {
                let d = Cymbal::default();
                DrumSynth::Cymbal(Cymbal {
                    pitch: st(c.pitch),
                    tone: u(c.tone, d.tone),
                    decay: fit(c.decay, 0.1, 6.0, d.decay),
                    volume: u(c.volume, d.volume),
                })
            }
            DrumSynth::Fm(f) => {
                let d = Fm::default();
                DrumSynth::Fm(Fm {
                    pitch: fit(f.pitch, 30.0, 2000.0, d.pitch),
                    tone: u(f.tone, d.tone),
                    feedback: u(f.feedback, d.feedback),
                    amount: u(f.amount, d.amount),
                    blend: u(f.blend, d.blend),
                    decay: fit(f.decay, 0.02, 3.0, d.decay),
                    volume: u(f.volume, d.volume),
                })
            }
            DrumSynth::Clang(c) => {
                let d = Clang::default();
                DrumSynth::Clang(Clang {
                    pitch: fit(c.pitch, 200.0, 2000.0, d.pitch),
                    tone_a: u(c.tone_a, d.tone_a),
                    tone_b: u(c.tone_b, d.tone_b),
                    filter: u(c.filter, d.filter),
                    noise: u(c.noise, d.noise),
                    clave: c.clave,
                    repeat: u(c.repeat, 0.0),
                    decay: fit(c.decay, 0.02, 2.0, d.decay),
                    volume: u(c.volume, d.volume),
                })
            }
        }
    }

    fn decay(&self) -> f64 {
        match self {
            DrumSynth::Kick(k) => k.decay,
            DrumSynth::Snare(s) => s.decay,
            DrumSynth::Clap(c) => c.decay,
            DrumSynth::Hat(h) => h.decay,
            DrumSynth::Tom(t) => t.decay,
            DrumSynth::Cymbal(c) => c.decay,
            DrumSynth::Fm(f) => f.decay,
            DrumSynth::Clang(c) => c.decay,
        }
    }

    fn volume(&self) -> f64 {
        match self {
            DrumSynth::Kick(k) => k.volume,
            DrumSynth::Snare(s) => s.volume,
            DrumSynth::Clap(c) => c.volume,
            DrumSynth::Hat(h) => h.volume,
            DrumSynth::Tom(t) => t.volume,
            DrumSynth::Cymbal(c) => c.volume,
            DrumSynth::Fm(f) => f.volume,
            DrumSynth::Clang(c) => c.volume,
        }
    }
}

/// The RBJ two-pole filters, set once for a hit.
#[derive(Debug, Clone, Copy, Default)]
struct Biquad {
    c: [f64; 5],
    x1: f64,
    x2: f64,
    y1: f64,
    y2: f64,
}

#[derive(Clone, Copy)]
enum Pass {
    Low,
    High,
    Band,
}

impl Biquad {
    fn new(pass: Pass, freq: f64, q: f64, rate: f64) -> Biquad {
        let w0 = TAU * (freq / rate).clamp(1e-5, 0.49);
        let (sin, cos) = w0.sin_cos();
        let alpha = sin / (2.0 * q.max(0.05));
        let a0 = 1.0 + alpha;
        let (b0, b1, b2) = match pass {
            Pass::Low => ((1.0 - cos) / 2.0, 1.0 - cos, (1.0 - cos) / 2.0),
            Pass::High => ((1.0 + cos) / 2.0, -(1.0 + cos), (1.0 + cos) / 2.0),
            Pass::Band => (alpha, 0.0, -alpha),
        };
        Biquad {
            c: [
                b0 / a0,
                b1 / a0,
                b2 / a0,
                -2.0 * cos / a0,
                (1.0 - alpha) / a0,
            ],
            ..Biquad::default()
        }
    }

    fn run(&mut self, x: f64) -> f64 {
        let [b0, b1, b2, a1, a2] = self.c;
        let y = b0 * x + b1 * self.x1 + b2 * self.x2 - a1 * self.y1 - a2 * self.y2;
        (self.x2, self.x1, self.y2, self.y1) = (self.x1, x, self.y1, y);
        y
    }
}

/// The six square waves of a metallic tone, in Hz (an 808's cymbal and hat).
const METAL: [f64; 6] = [205.3, 304.4, 369.6, 522.7, 540.0, 800.0];
/// How fast a level falls to -60 dB over `decay` seconds.
const LN_1000: f64 = 6.907_755_278_982_137;
/// How far apart a clave's repeats are, in seconds.
const REPEAT_GAP: f64 = 0.035;

/// One hit of a Drum Synth: `next` gives its left and right, sample by sample.
#[derive(Debug, Clone)]
pub struct Voice {
    synth: DrumSynth,
    /// The pitch ratio of the kit's and pad's tune.
    tune: f64,
    /// How long it rings, after the kit's and pad's decay.
    decay: f64,
    level: f64,
    time: f64,
    rate: f64,
    seed: u32,
    pink: [f64; 3],
    phases: [f64; 6],
    feedback: f64,
    filters: [Biquad; 3],
    /// When it has stopped sounding, in seconds.
    pub end: f64,
}

impl Voice {
    /// A hit at `velocity` (0 to 1), its pitch moved by `tune` (a ratio) and its decay by `decay` (a multiple).
    #[must_use]
    pub fn new(synth: &DrumSynth, velocity: f64, tune: f64, decay: f64, seed: u32) -> Voice {
        let synth = synth.clamped();
        let decay = (synth.decay() * decay).max(0.01);
        let end = match &synth {
            DrumSynth::Clap(c) => 3.0 * clap_gap(c.sloppy) + decay,
            DrumSynth::Clang(c) if c.clave => decay * 0.3 + 4.0 * REPEAT_GAP,
            _ => decay,
        } + 0.01;
        let level = velocity.clamp(0.0, 1.0) * synth.volume();
        Voice {
            synth,
            tune,
            decay,
            level,
            time: 0.0,
            rate: 0.0,
            seed: seed | 1,
            pink: [0.0; 3],
            phases: [0.0; 6],
            feedback: 0.0,
            filters: [Biquad::default(); 3],
            end,
        }
    }

    /// Sets the filters for `rate` the first time it plays.
    fn ready(&mut self, rate: f64) {
        if (self.rate - rate).abs() < 1e-9 {
            return;
        }
        self.rate = rate;
        let t = self.tune;
        self.filters = match &self.synth {
            DrumSynth::Kick(_) => [
                Biquad::new(Pass::High, 1500.0, 0.7, rate),
                Biquad::default(),
                Biquad::default(),
            ],
            DrumSynth::Snare(s) => {
                let f = match s.filter {
                    NoiseFilter::Low => {
                        Biquad::new(Pass::Low, 5000.0 * t * 2f64.powf(s.tune / 12.0), 0.7, rate)
                    }
                    NoiseFilter::High => {
                        Biquad::new(Pass::High, 2000.0 * t * 2f64.powf(s.tune / 12.0), 0.7, rate)
                    }
                    NoiseFilter::Band => {
                        Biquad::new(Pass::Band, 3500.0 * t * 2f64.powf(s.tune / 12.0), 0.8, rate)
                    }
                };
                [f, Biquad::default(), Biquad::default()]
            }
            DrumSynth::Clap(c) => [
                Biquad::new(
                    Pass::Band,
                    900.0 * 2f64.powf(c.tone * 2.0 + c.tune / 12.0) * t,
                    1.5,
                    rate,
                ),
                Biquad::new(
                    Pass::Band,
                    900.0 * 2f64.powf(c.tone * 2.0 + c.tune / 12.0) * t,
                    1.5,
                    rate,
                ),
                Biquad::default(),
            ],
            DrumSynth::Hat(h) => {
                let hp = 3000.0 * 2f64.powf(h.tone * 2.1);
                [
                    Biquad::new(Pass::High, hp, 0.7, rate),
                    Biquad::new(Pass::High, 7000.0, 2.0, rate),
                    Biquad::new(Pass::High, 7000.0, 2.0, rate),
                ]
            }
            DrumSynth::Tom(m) => {
                let f = m.pitch * t;
                [
                    Biquad::new(Pass::Band, f * 1.59, 8.0, rate),
                    Biquad::new(Pass::Band, f * 2.14, 8.0, rate),
                    Biquad::new(Pass::Low, 800.0 * 2f64.powf(m.color * 4.0), 0.7, rate),
                ]
            }
            DrumSynth::Cymbal(c) => [
                Biquad::new(Pass::High, 4000.0 * 2f64.powf(c.tone * 1.5), 0.7, rate),
                Biquad::new(Pass::Band, 9000.0, 0.5, rate),
                Biquad::default(),
            ],
            DrumSynth::Fm(f) => [
                Biquad::new(Pass::Low, 200.0 * 2f64.powf(f.tone * 6.5), 0.7, rate),
                Biquad::default(),
                Biquad::default(),
            ],
            DrumSynth::Clang(c) => {
                let f = 400.0 * 2f64.powf(c.filter * 4.5);
                [
                    Biquad::new(Pass::Band, f, 1.2, rate),
                    Biquad::new(Pass::High, f * 0.5, 0.7, rate),
                    Biquad::default(),
                ]
            }
        };
    }

    fn white(&mut self) -> f64 {
        self.seed ^= self.seed << 13;
        self.seed ^= self.seed >> 17;
        self.seed ^= self.seed << 5;
        f64::from(self.seed) / f64::from(u32::MAX) * 2.0 - 1.0
    }

    /// Pink noise (Paul Kellet's economy filter on white).
    fn pink(&mut self) -> f64 {
        let w = self.white();
        let p = &mut self.pink;
        p[0] = 0.99765 * p[0] + w * 0.099_046_0;
        p[1] = 0.963 * p[1] + w * 0.296_516_4;
        p[2] = 0.57 * p[2] + w * 1.052_691_3;
        (p[0] + p[1] + p[2] + w * 0.1848) * 0.25
    }

    /// The six square waves of a metallic tone at `ratio` of their pitches, each a step on.
    fn metal(&mut self, ratio: f64, dt: f64) -> f64 {
        let mut sum = 0.0;
        for (p, f) in self.phases.iter_mut().zip(METAL) {
            sum += if *p < 0.5 { 1.0 } else { -1.0 };
            *p = (*p + f * ratio * dt).fract();
        }
        sum / 6.0
    }

    /// The level falling to -60 dB over `decay` seconds, at `t`.
    fn fall(t: f64, decay: f64) -> f64 {
        (-t * LN_1000 / decay.max(1e-4)).exp()
    }

    /// Whether it has finished.
    #[must_use]
    pub fn done(&self) -> bool {
        self.time >= self.end
    }

    /// The next sample, left and right, at `rate`.
    pub fn next(&mut self, rate: f64) -> (f64, f64) {
        self.ready(rate);
        let dt = 1.0 / rate;
        let t = self.time;
        let decay = self.decay;
        let tune = self.tune;
        let (l, r) = match self.synth.clone() {
            DrumSynth::Kick(k) => {
                let f = k.pitch * tune * (1.0 + k.env * 7.0 * (-t / 0.025).exp());
                let ph = self.phases[0];
                let mut y = (TAU * ph).sin()
                    + k.ot * (0.5 * (2.0 * TAU * ph).sin() + 0.3 * (3.0 * TAU * ph).sin());
                self.phases[0] = (ph + f * dt).fract();
                let drive = 1.0 + k.drive * 10.0;
                y = (y * drive).tanh() / drive.tanh();
                let attack = k.attack * 0.01;
                let rise = if attack > 0.0 {
                    (t / attack).min(1.0)
                } else {
                    1.0
                };
                y *= rise * Self::fall(t, decay);
                if k.click {
                    let n = self.white();
                    y += self.filters[0].run(n) * (-t / 0.0015).exp() * 0.8;
                }
                (y, y)
            }
            DrumSynth::Snare(s) => {
                let f = 180.0 * tune * 2f64.powf(s.tune / 12.0) * (1.0 + 0.5 * (-t / 0.01).exp());
                let body = (TAU * self.phases[0]).sin() * (1.0 - s.color * 0.5)
                    + (TAU * self.phases[1]).sin() * s.color * 0.6;
                self.phases[0] = (self.phases[0] + f * dt).fract();
                self.phases[1] = (self.phases[1] + f * 1.47 * dt).fract();
                let n = self.white();
                let noise = self.filters[0].run(n);
                let y = body * Self::fall(t, decay * 0.6) * (1.0 - 0.5 * s.tone)
                    + noise * s.tone * 1.2 * Self::fall(t, decay);
                (y, y)
            }
            DrumSynth::Clap(c) => {
                let gap = clap_gap(c.sloppy);
                let (n1, n2) = (self.white(), self.white());
                let (a, b) = (self.filters[0].run(n1), self.filters[1].run(n2));
                let (mut l, mut r) = (0.0, 0.0);
                for k in 0..4 {
                    let at = f64::from(k) * gap;
                    if t >= at {
                        let g = (-(t - at) / 0.005).exp() * 1.6;
                        // Each burst leans the other way to the last, by Spread.
                        let side = if k % 2 == 0 { -c.spread } else { c.spread };
                        l += a * g * (1.0 - side).min(1.0);
                        r += a * g * (1.0 + side).min(1.0);
                    }
                }
                let tail_at = 3.0 * gap;
                if t >= tail_at {
                    let g = c.tail * Self::fall(t - tail_at, decay) * 1.2;
                    l += b * g;
                    r += b * g;
                }
                (l, r)
            }
            DrumSynth::Hat(h) => {
                let n = if h.pink {
                    self.pink() * 2.0
                } else {
                    self.white()
                };
                let m = self.metal(tune * 2f64.powf(h.pitch / 12.0) * 2.0, dt);
                let m = self.filters[1].run(m);
                let m = self.filters[2].run(m);
                let y = self.filters[0].run(n * 0.7 + m * 1.2);
                let attack = h.attack * 0.03;
                let rise = if attack > 0.0 {
                    (t / attack).min(1.0)
                } else {
                    1.0
                };
                let y = y * rise * Self::fall(t, decay) * 0.8;
                (y, y)
            }
            DrumSynth::Tom(m) => {
                let f = m.pitch * tune * (1.0 + m.bend * 2.0 * (-t / 0.04).exp());
                let body = (TAU * self.phases[0]).sin();
                self.phases[0] = (self.phases[0] + f * dt).fract();
                let n = self.white() * (-t / 0.05).exp();
                let skin = self.filters[0].run(n) + self.filters[1].run(n);
                let hit = self.white() * (-t / 0.002).exp() * 0.5;
                let y =
                    self.filters[2].run(body + skin * m.tone * 6.0 + hit) * (1.0 + m.color * 0.5);
                let y = y * Self::fall(t, decay);
                (y, y)
            }
            DrumSynth::Cymbal(c) => {
                let m = self.metal(tune * 2f64.powf(c.pitch / 12.0) * 1.5, dt);
                let n = self.white();
                let y = self.filters[0].run(m + n * 0.5);
                let y = (y + self.filters[1].run(y) * 0.5) * Self::fall(t, decay) * 0.9;
                (y, y)
            }
            DrumSynth::Fm(f) => {
                let pitch = f.pitch * tune;
                let ratio = 1.0 + f.blend * 2.5;
                let m = (TAU * self.phases[1] + f.feedback * 2.5 * self.feedback).sin();
                self.feedback = m;
                let index = f.amount * 6.0 * Self::fall(t, decay * 0.5);
                let y = (TAU * self.phases[0] + index * m).sin();
                self.phases[0] = (self.phases[0] + pitch * dt).fract();
                self.phases[1] = (self.phases[1] + pitch * ratio * dt).fract();
                let y = self.filters[0].run(y) * Self::fall(t, decay);
                (y, y)
            }
            DrumSynth::Clang(c) => {
                let pitch = c.pitch * tune;
                let n = self.white() * c.noise;
                let y = if c.clave {
                    // A clave: a short high sine, struck again `repeat` times, each quieter.
                    let repeats = (c.repeat * 4.0).round() as i32;
                    let mut y = 0.0;
                    for k in 0..=repeats {
                        let at = f64::from(k) * REPEAT_GAP;
                        if t >= at {
                            y += (TAU * pitch * 4.0 * (t - at)).sin()
                                * Self::fall(t - at, decay * 0.3)
                                * 0.6f64.powi(k);
                        }
                    }
                    y + self.filters[0].run(n) * Self::fall(t, decay * 0.3)
                } else {
                    let a = if self.phases[0] < 0.5 { 1.0 } else { -1.0 };
                    let b = if self.phases[1] < 0.5 { 1.0 } else { -1.0 };
                    self.phases[0] = (self.phases[0] + pitch * dt).fract();
                    self.phases[1] = (self.phases[1] + pitch * 1.48 * dt).fract();
                    let x = a * c.tone_a * 0.5 + b * c.tone_b * 0.5 + n;
                    let x = self.filters[0].run(x);
                    let y = self.filters[1].run(x) * 2.0;
                    y * Self::fall(t, decay)
                };
                (y, y)
            }
        };
        self.time += dt;
        (l * self.level, r * self.level)
    }
}

/// The time between a clap's bursts: Sloppy pulls them apart.
fn clap_gap(sloppy: f64) -> f64 {
    0.004 + sloppy.clamp(0.0, 1.0) * 0.016
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn run(synth: &DrumSynth, seconds: f64) -> (Vec<f64>, Vec<f64>) {
        let mut v = Voice::new(synth, 1.0, 1.0, 1.0, 9);
        (0..(seconds * 48_000.0) as usize)
            .map(|_| v.next(48_000.0))
            .unzip()
    }

    fn rms(s: &[f64]) -> f64 {
        (s.iter().map(|x| x * x).sum::<f64>() / s.len().max(1) as f64).sqrt()
    }

    fn all() -> Vec<DrumSynth> {
        vec![
            DrumSynth::Kick(Kick::default()),
            DrumSynth::Snare(Snare::default()),
            DrumSynth::Clap(Clap::default()),
            DrumSynth::Hat(Hat::default()),
            DrumSynth::Tom(Tom::default()),
            DrumSynth::Cymbal(Cymbal::default()),
            DrumSynth::Fm(Fm::default()),
            DrumSynth::Clang(Clang::default()),
            DrumSynth::Clang(Clang {
                clave: true,
                repeat: 1.0,
                ..Clang::default()
            }),
        ]
    }

    #[test]
    fn each_sounds_stays_in_bounds_and_dies_away_by_its_end() {
        for s in all() {
            let v = Voice::new(&s, 1.0, 1.0, 1.0, 1);
            let (l, r) = run(&s, v.end);
            let peak = l.iter().chain(&r).fold(0.0f64, |m, x| m.max(x.abs()));
            assert!(
                peak > 0.05 && peak < 2.0 && peak.is_finite(),
                "{s:?}: {peak}"
            );
            let n = l.len();
            assert!(
                rms(&l[..n / 10]) > 20.0 * rms(&l[n - n / 20..]),
                "{s:?} dies away"
            );
        }
    }

    #[test]
    fn decay_and_pitch_do_what_they_say() {
        let short = run(
            &DrumSynth::Tom(Tom {
                decay: 0.2,
                ..Tom::default()
            }),
            0.3,
        )
        .0;
        let long = run(
            &DrumSynth::Tom(Tom {
                decay: 1.0,
                ..Tom::default()
            }),
            0.3,
        )
        .0;
        assert!(rms(&long[9600..12_000]) > 5.0 * rms(&short[9600..12_000]));
        // A kick with no sweep crosses zero at twice its pitch a second.
        let flat = run(
            &DrumSynth::Kick(Kick {
                env: 0.0,
                click: false,
                drive: 0.0,
                attack: 0.0,
                pitch: 100.0,
                ..Kick::default()
            }),
            0.2,
        )
        .0;
        let crossings = flat
            .windows(2)
            .filter(|w| w[0] <= 0.0 && w[1] > 0.0)
            .count();
        assert!((19..=21).contains(&crossings), "{crossings}");
    }

    #[test]
    fn a_spread_clap_leans_each_burst_its_own_way() {
        let (l, r) = run(
            &DrumSynth::Clap(Clap {
                spread: 1.0,
                tail: 0.0,
                sloppy: 1.0,
                ..Clap::default()
            }),
            0.06,
        );
        // The first burst is all left, the second all right.
        assert!(rms(&l[..150]) > 0.01 && rms(&r[..150]) < 1e-9);
        let second = (clap_gap(1.0) * 48_000.0) as usize;
        assert!(rms(&r[second..second + 150]) > rms(&l[second..second + 150]));
    }

    #[test]
    fn reads_a_song_files_synth_and_keeps_it_in_range() {
        let s: DrumSynth = serde_json::from_str(r#"{"type":"fm","pitch":9000,"mod":0.5}"#).unwrap();
        assert_eq!(
            s.clamped(),
            DrumSynth::Fm(Fm {
                pitch: 2000.0,
                blend: 0.5,
                ..Fm::default()
            })
        );
        let s: DrumSynth =
            serde_json::from_str(r#"{"type":"snare","filter":"band","toneA":3}"#).unwrap();
        assert_eq!(
            s,
            DrumSynth::Snare(Snare {
                filter: NoiseFilter::Band,
                ..Snare::default()
            })
        );
        let s: DrumSynth =
            serde_json::from_str(r#"{"type":"clang","toneA":0.2,"clave":true}"#).unwrap();
        assert_eq!(
            s,
            DrumSynth::Clang(Clang {
                tone_a: 0.2,
                clave: true,
                ..Clang::default()
            })
        );
        assert!(serde_json::from_str::<DrumSynth>(r#"{"type":"cowbell"}"#).is_err());
    }
}
