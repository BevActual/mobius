//! Echo (Live 12 manual, 29.14): two delay lines, left and right (or mid and side, or ping-ponging between the sides),
//! synced to the song in sixteenths or free in milliseconds, each with an offset; feedback (inverted with Ø) through a
//! high-pass and low-pass with resonance; an LFO (or the input's envelope, by Env Mix) moving the delay times and the
//! filter; Gate and Ducking; tape-like Noise and Wobble; Repitch (a glide when a time changes) or a crossfade; a reverb
//! before the delays, after them or inside the feedback; and Stereo width on what echoes. Input, Output and Dry/Wet are
//! parts of their own around it (fx.rs "echo").
use serde_json::Value;
use std::f64::consts::TAU;

/// The longest a delay line reaches, in seconds.
const MAX_SECONDS: f64 = 5.0;
/// How long a crossfade to a new delay time takes, when Repitch is off, in seconds.
const FADE: f64 = 0.05;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Channels {
    Stereo,
    PingPong,
    MidSide,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Wave {
    Sine,
    Triangle,
    SawUp,
    SawDown,
    Square,
    Noise,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ReverbAt {
    Pre,
    Post,
    Feedback,
}

/// A two-pole filter whose cutoff can move each sample (RBJ low-pass or high-pass).
#[derive(Debug, Clone, Copy, Default)]
struct Filter {
    s: [f64; 4],
}

impl Filter {
    fn run(&mut self, x: f64, freq: f64, q: f64, high: bool, rate: f64) -> f64 {
        let w0 = TAU * (freq / rate).clamp(1e-4, 0.45);
        let (sin, cos) = w0.sin_cos();
        let alpha = sin / (2.0 * q);
        let a0 = 1.0 + alpha;
        let (b0, b1, b2) = if high {
            ((1.0 + cos) / 2.0, -(1.0 + cos), (1.0 + cos) / 2.0)
        } else {
            ((1.0 - cos) / 2.0, 1.0 - cos, (1.0 - cos) / 2.0)
        };
        let [x1, x2, y1, y2] = self.s;
        let y = (b0 * x + b1 * x1 + b2 * x2 - (-2.0 * cos) * y1 - (1.0 - alpha) * y2) / a0;
        self.s = [x, x1, y, y1];
        y
    }
}

/// A small room: four combs and two all-passes a side (after Schroeder), `decay` setting how long it rings.
struct Room {
    combs: [[(Vec<f64>, usize, f64); 4]; 2],
    passes: [[(Vec<f64>, usize); 2]; 2],
    feedback: f64,
}

impl Room {
    fn new(rate: f64, decay: f64) -> Room {
        let scale = rate / 44_100.0;
        let len = |n: f64| ((n * scale) as usize).max(1);
        let combs = |spread: f64| {
            [1116.0, 1188.0, 1277.0, 1356.0].map(|n| (vec![0.0; len(n + spread)], 0, 0.0))
        };
        let passes = |spread: f64| [556.0, 441.0].map(|n| (vec![0.0; len(n + spread)], 0));
        Room {
            combs: [combs(0.0), combs(23.0)],
            passes: [passes(0.0), passes(23.0)],
            feedback: 0.7 + decay.clamp(0.0, 1.0) * 0.27,
        }
    }

    fn run(&mut self, ch: usize, x: f64) -> f64 {
        let mut sum = 0.0;
        for (buf, at, low) in &mut self.combs[ch] {
            let y = buf[*at];
            *low = y * 0.7 + *low * 0.3;
            buf[*at] = x * 0.015 + *low * self.feedback;
            *at = (*at + 1) % buf.len();
            sum += y;
        }
        for (buf, at) in &mut self.passes[ch] {
            let b = buf[*at];
            buf[*at] = sum + b * 0.5;
            *at = (*at + 1) % buf.len();
            sum = b - sum;
        }
        sum
    }
}

/// A level follower: up in `attack` seconds, down in `release`.
#[derive(Debug, Clone, Copy, Default)]
struct Follow {
    level: f64,
}

impl Follow {
    fn run(&mut self, x: f64, attack: f64, release: f64, rate: f64) -> f64 {
        let t = if x > self.level { attack } else { release };
        self.level += (x - self.level) * (1.0 - (-1.0 / (t.max(1e-4) * rate)).exp());
        self.level
    }
}

/// One delay line: its ring, the time it reads at (and the one it is fading to, with Repitch off).
struct Line {
    ring: Vec<f64>,
    at: usize,
    time: f64,
    next: Option<(f64, f64)>,
}

impl Line {
    fn read(&self, seconds: f64, rate: f64) -> f64 {
        let back = (seconds * rate).clamp(1.0, (self.ring.len() - 2) as f64);
        let pos = self.at as f64 + self.ring.len() as f64 - back;
        let i = pos.floor() as usize;
        let f = pos - pos.floor();
        let n = self.ring.len();
        self.ring[i % n] * (1.0 - f) + self.ring[(i + 1) % n] * f
    }
}

/// Echo's processing between its Input and Output. Feedback, Reverb and Mod Delay rest in the part's `rest`.
pub struct Echo {
    channels: Channels,
    /// The two delay times, in seconds, before modulation.
    times: [f64; 2],
    distort: bool,
    invert: bool,
    filter: Option<[(f64, f64); 2]>,
    filters: [[Filter; 2]; 2],
    wave: Wave,
    /// The LFO's cycles a second and the right side's lead (a share of a cycle).
    hz: f64,
    phase: f64,
    lfo: f64,
    x4: bool,
    mod_filter: f64,
    env_mix: f64,
    env: Follow,
    gate: Option<(f64, f64)>,
    gate_level: Follow,
    gate_gain: f64,
    duck: Option<(f64, f64)>,
    duck_level: Follow,
    noise: (f64, f64),
    noise_low: [f64; 2],
    wobble: (f64, f64),
    wobble_at: f64,
    wobble_was: f64,
    wobble_to: f64,
    repitch: bool,
    reverb_at: ReverbAt,
    room: Room,
    stereo: f64,
    lines: [Line; 2],
    seed: u32,
    noise_held: f64,
    /// Synced in sixteenths: its times, and its LFO when that is synced, follow the tempo by [`Echo::set_pace`].
    sync: bool,
    mod_sync: bool,
    pace: f64,
}

fn db(v: f64) -> f64 {
    10f64.powf(v / 20.0)
}

impl Echo {
    #[must_use]
    pub fn new(p: &Value, seconds_per_beat: f64, rate: f64, seed: u32) -> Echo {
        let num = |k: &str, or: f64| {
            p.get(k)
                .and_then(Value::as_f64)
                .filter(|v| v.is_finite())
                .unwrap_or(or)
        };
        let flag = |k: &str, or: bool| p.get(k).and_then(Value::as_bool).unwrap_or(or);
        let word = |k: &str| p.get(k).and_then(Value::as_str).unwrap_or("");
        let channels = match word("mode") {
            "pingpong" => Channels::PingPong,
            "midside" => Channels::MidSide,
            _ => Channels::Stereo,
        };
        let sync = flag("sync", true);
        let link = flag("link", true);
        let time = |side: &str, offset: &str| {
            let base = if sync {
                num(side, 4.0).clamp(0.5, 32.0) / 4.0 * seconds_per_beat
            } else {
                num(&format!("{side}Ms"), 250.0).clamp(1.0, 5000.0) / 1000.0
            };
            (base * (1.0 + num(offset, 0.0).clamp(-0.33, 0.33))).clamp(0.001, MAX_SECONDS - 0.05)
        };
        let right = if link { "left" } else { "right" };
        let times = [time("left", "leftOffset"), time(right, "rightOffset")];
        let res = |k: &str| 0.707 + num(k, 0.0).clamp(0.0, 1.0) * 6.0;
        let wave = match word("wave") {
            "triangle" => Wave::Triangle,
            "sawup" => Wave::SawUp,
            "sawdown" => Wave::SawDown,
            "square" => Wave::Square,
            "noise" => Wave::Noise,
            _ => Wave::Sine,
        };
        // A synced LFO's Rate is a cycle in sixteenths.
        let hz = if flag("modSync", false) {
            4.0 / (num("rate", 16.0).clamp(0.25, 128.0) * seconds_per_beat)
        } else {
            num("freq", 0.5).clamp(0.01, 40.0)
        };
        let len = (MAX_SECONDS * rate) as usize + 4;
        let line = |t: f64| Line {
            ring: vec![0.0; len],
            at: 0,
            time: t,
            next: None,
        };
        Echo {
            channels,
            times,
            distort: flag("distort", false),
            invert: flag("invert", false),
            filter: flag("filter", true).then(|| {
                [
                    (num("hp", 100.0).clamp(20.0, 20_000.0), res("hpRes")),
                    (num("lp", 8000.0).clamp(20.0, 20_000.0), res("lpRes")),
                ]
            }),
            filters: [[Filter::default(); 2]; 2],
            wave,
            hz,
            phase: num("phase", 0.0).clamp(0.0, 360.0) / 360.0,
            lfo: 0.0,
            x4: flag("x4", false),
            mod_filter: num("modFilter", 0.0).clamp(0.0, 1.0),
            env_mix: num("envMix", 0.0).clamp(0.0, 1.0),
            env: Follow::default(),
            gate: flag("gate", false).then(|| {
                (
                    db(num("gateThreshold", -40.0).clamp(-80.0, 0.0)),
                    num("gateRelease", 0.1).clamp(0.001, 2.0),
                )
            }),
            gate_level: Follow::default(),
            gate_gain: 0.0,
            duck: flag("duck", false).then(|| {
                (
                    db(num("duckThreshold", -30.0).clamp(-80.0, 0.0)),
                    num("duckRelease", 0.2).clamp(0.001, 2.0),
                )
            }),
            duck_level: Follow::default(),
            noise: (
                num("noise", 0.0).clamp(0.0, 1.0),
                num("noiseMorph", 0.5).clamp(0.0, 1.0),
            ),
            noise_low: [0.0; 2],
            wobble: (
                num("wobble", 0.0).clamp(0.0, 1.0),
                num("wobbleMorph", 0.5).clamp(0.0, 1.0),
            ),
            wobble_at: 0.0,
            wobble_was: 0.0,
            wobble_to: 0.0,
            repitch: flag("repitch", false),
            reverb_at: match word("reverbAt") {
                "pre" => ReverbAt::Pre,
                "feedback" => ReverbAt::Feedback,
                _ => ReverbAt::Post,
            },
            room: Room::new(rate, num("decay", 0.5)),
            stereo: num("stereo", 1.0).clamp(0.0, 2.0),
            lines: [line(times[0]), line(times[1])],
            seed: seed | 1,
            noise_held: 0.0,
            sync,
            mod_sync: flag("modSync", false),
            pace: 1.0,
        }
    }

    fn roll(&mut self) -> f64 {
        self.seed ^= self.seed << 13;
        self.seed ^= self.seed >> 17;
        self.seed ^= self.seed << 5;
        f64::from(self.seed) / f64::from(u32::MAX) * 2.0 - 1.0
    }

    /// The LFO at a place in its cycle, -1 to 1.
    fn wave_at(&self, p: f64) -> f64 {
        let p = p.rem_euclid(1.0);
        match self.wave {
            Wave::Sine => (TAU * p).sin(),
            Wave::Triangle => 1.0 - 4.0 * (p - 0.5).abs(),
            Wave::SawUp => 2.0 * p - 1.0,
            Wave::SawDown => 1.0 - 2.0 * p,
            Wave::Square => {
                if p < 0.5 {
                    1.0
                } else {
                    -1.0
                }
            }
            Wave::Noise => self.noise_held,
        }
    }

    /// How much longer a beat lasts now than at the tempo it was made for: synced times stretch with it (and glide
    /// there, as they do when set), as does a synced LFO's cycle.
    pub fn set_pace(&mut self, pace: f64) {
        if pace.is_finite() && pace > 0.0 && (pace - self.pace).abs() > 1e-12 {
            if self.mod_sync {
                self.hz *= self.pace / pace;
            }
            self.pace = pace;
        }
    }

    /// One sample, left and right, with `feedback` (0 to 1), `reverb` (0 to 1) and `mod_delay` (0 to 1).
    pub fn process(
        &mut self,
        (l, r): (f32, f32),
        [feedback, reverb, mod_delay]: [f64; 3],
        rate: f64,
    ) -> (f32, f32) {
        let mut x = [f64::from(l), f64::from(r)];
        if self.distort {
            x = x.map(|v| (v * 2.0).tanh() / 2f64.tanh());
        }
        let loud = x[0].abs().max(x[1].abs());
        // Gate: what comes in under the threshold doesn't reach the delays.
        if let Some((threshold, release)) = self.gate {
            let level = self.gate_level.run(loud, 0.001, 0.05, rate);
            let target = if level >= threshold { 1.0 } else { 0.0 };
            let t = if target > self.gate_gain {
                0.001
            } else {
                release
            };
            self.gate_gain += (target - self.gate_gain) * (1.0 - (-1.0 / (t * rate)).exp());
            x = x.map(|v| v * self.gate_gain);
        }
        // The LFO, blended with the input's envelope by Env Mix.
        let before = self.lfo;
        self.lfo = (self.lfo + self.hz / rate).fract();
        if self.wave == Wave::Noise && self.lfo < before {
            self.noise_held = self.roll();
        }
        let env = (self.env.run(loud, 0.005, 0.2, rate) * 4.0).min(1.0) * 2.0 - 1.0;
        let m = [self.wave_at(self.lfo), self.wave_at(self.lfo + self.phase)]
            .map(|w| w * (1.0 - self.env_mix) + env * self.env_mix);
        // Wobble: a slow wander of the delay times, as tape does; Morph quickens it.
        let (wobble, morph) = self.wobble;
        if wobble > 0.0 {
            self.wobble_at += (0.5 + morph * 6.0) / rate;
            if self.wobble_at >= 1.0 {
                self.wobble_at -= 1.0;
                self.wobble_was = self.wobble_to;
                self.wobble_to = self.roll();
            }
        }
        // Smoothstep between the values it drew.
        let w = if wobble > 0.0 {
            let s = self.wobble_at * self.wobble_at * (3.0 - 2.0 * self.wobble_at);
            (self.wobble_was + (self.wobble_to - self.wobble_was) * s) * wobble * 0.006
        } else {
            0.0
        };
        let depth = mod_delay.clamp(0.0, 1.0) * if self.x4 { 0.08 } else { 0.02 };
        // In mid and side when it is Mid/Side; ping-pong sends the sides' sum into the left line.
        let input = match self.channels {
            Channels::Stereo => x,
            Channels::MidSide => [(x[0] + x[1]) * 0.5, (x[0] - x[1]) * 0.5],
            Channels::PingPong => [(x[0] + x[1]) * 0.5, 0.0],
        };
        let input = if self.reverb_at == ReverbAt::Pre && reverb > 0.0 {
            [
                input[0] + self.room.run(0, input[0]) * reverb,
                input[1] + self.room.run(1, input[1]) * reverb,
            ]
        } else {
            input
        };
        // What each line reads now, at its (modulated) time; a change of time glides or crossfades.
        let mut heard = [0.0; 2];
        for ch in 0..2 {
            let base = if self.sync {
                (self.times[ch] * self.pace).min(MAX_SECONDS - 0.05)
            } else {
                self.times[ch]
            };
            let target = base * (1.0 + m[ch] * depth + w);
            let line = &mut self.lines[ch];
            heard[ch] = if self.repitch
                || (target - line.time).abs() < 0.002 * line.time.max(0.01) && line.next.is_none()
            {
                // A glide: the read point moves smoothly (a pitch bend while it does).
                line.time += (target - line.time) * (1.0 - (-1.0 / (0.03 * rate)).exp());
                line.read(line.time, rate)
            } else {
                let (to, done) = line.next.unwrap_or((target, 0.0));
                let done = (done + 1.0 / (FADE * rate)).min(1.0);
                let y = line.read(line.time, rate) * (1.0 - done) + line.read(to, rate) * done;
                if done >= 1.0 {
                    line.time = to;
                    line.next = None;
                } else {
                    line.next = Some((to, done));
                }
                y
            };
        }
        // Through the filters, moved by the LFO (Mod Filter, up to two octaves either way), with Noise in.
        let (noise, colour) = self.noise;
        for ch in 0..2 {
            if let Some([(hp, hq), (lp, lq)]) = self.filter {
                let shift = 2f64.powf(m[ch] * self.mod_filter * 2.0);
                // Each filter's resonant peak is brought down to unity, so Res colours the echoes without pushing the
                // feedback past where it is set.
                heard[ch] =
                    self.filters[ch][0].run(heard[ch], hp * shift, hq, true, rate) / hq.max(1.0);
                heard[ch] =
                    self.filters[ch][1].run(heard[ch], lp * shift, lq, false, rate) / lq.max(1.0);
            }
            if noise > 0.0 {
                let n = self.roll();
                // Morph darkens or brightens the hiss.
                let k = 0.05 + colour * 0.9;
                self.noise_low[ch] += (n - self.noise_low[ch]) * k;
                heard[ch] += self.noise_low[ch] * noise * 0.01;
            }
        }
        let fed = if self.reverb_at == ReverbAt::Feedback && reverb > 0.0 {
            [
                heard[0] + self.room.run(0, heard[0]) * reverb,
                heard[1] + self.room.run(1, heard[1]) * reverb,
            ]
        } else {
            heard
        };
        let sign = if self.invert { -1.0 } else { 1.0 };
        let fb = feedback.clamp(0.0, 1.0) * sign;
        // Each line takes what comes in and its feedback; ping-pong crosses the sides over.
        let back = match self.channels {
            Channels::PingPong => [fed[1], fed[0]],
            _ => fed,
        };
        // Through a soft saturation, as tape does, so a resonant filter or full feedback rings at a level and doesn't run away.
        let back = back.map(|v| (v * 0.7).tanh() / 0.7);
        for ch in 0..2 {
            let line = &mut self.lines[ch];
            // Kept from running away when feedback is full and the filters ring.
            line.ring[line.at] = input[ch] + back[ch] * fb;
            line.at = (line.at + 1) % line.ring.len();
        }
        let mut wet = match self.channels {
            Channels::MidSide => [heard[0] + heard[1], heard[0] - heard[1]],
            _ => heard,
        };
        if self.reverb_at == ReverbAt::Post && reverb > 0.0 {
            wet = [
                wet[0] + self.room.run(0, wet[0]) * reverb,
                wet[1] + self.room.run(1, wet[1]) * reverb,
            ];
        }
        // Ducking: the echoes step back while the input plays.
        if let Some((threshold, release)) = self.duck {
            let level = self.duck_level.run(loud, 0.005, release, rate);
            let over = (level / threshold).max(1.0);
            let g = 1.0 / over.powf(0.8);
            wet = wet.map(|v| v * g);
        }
        // Stereo: the echoes' width, mono at 0.
        let (mid, side) = (
            (wet[0] + wet[1]) * 0.5,
            (wet[0] - wet[1]) * 0.5 * self.stereo,
        );
        ((mid + side) as f32, (mid - side) as f32)
    }
}
