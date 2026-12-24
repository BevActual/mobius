//! A track's effects, as studio-audio.ts `effectChain` and `deviceGraph` play them. Every effect is a device: parts
//! (gain, filter, delay, LFO, drive, compressor, reverb, pan, mix) joined by cables, where a cable into a setting adds
//! what comes down it to that setting. The four built-in effects are the devices song-format.ts `builtinDevice` makes.
//!
//! A device runs in pieces of at most 128 samples, the way Web Audio renders. A loop of cables passes through a delay,
//! and that delay's sound out is read before the piece is made (so it holds back at least 128 samples, as Web Audio
//! makes a delay in a loop do). Everything is made when the chain is made; `process` allocates nothing.

use crate::conv::Convolver;
use crate::voice::shape;
use serde_json::Value;
use std::f64::consts::{PI, TAU};

/// The most samples worked out at once.
pub const QUANTUM: usize = 128;
/// The longest a delay holds sound back, in seconds (as `createDelay(4)`).
const MAX_DELAY: f64 = 4.0;
/// The longest grid Beat Repeat keeps, in samples (16 s at 48 kHz).
const MAX_REPEAT: usize = 768_000;
/// A device's sound passes this ceiling on its way out (studio-audio.ts `softLimit`): unchanged up to 0.8, then
/// bending toward 0.95. Louder than 1 takes the curve's end, as a wave shaper does.
fn soft_limit(v: f64) -> f64 {
    let x = v.clamp(-1.0, 1.0);
    let a = x.abs();
    let y = if a <= 0.8 { a } else { 0.8 + 0.2 * ((a - 0.8) / 0.2).tanh() };
    y.copysign(x)
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum FilterType {
    LowPass,
    HighPass,
    BandPass,
    LowShelf,
    HighShelf,
    Peaking,
    Notch,
    AllPass,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Wave {
    Sine,
    Triangle,
    Square,
    Saw,
}

/// A biquad's coefficients, divided through by a0: b0, b1, b2, a1, a2.
pub(crate) type Coefficients = [f64; 5];

/// The Web Audio `BiquadFilterNode`'s coefficients (the Audio EQ Cookbook, Q in dB for low- and high-pass).
pub(crate) fn biquad(kind: FilterType, freq: f64, q: f64, gain_db: f64, rate: f64) -> Coefficients {
    let w0 = TAU * (freq / rate).clamp(1e-5, 0.4999);
    let (sin, cos) = w0.sin_cos();
    let a = 10f64.powf(gain_db / 40.0);
    let q = q.max(1e-4);
    let (b0, b1, b2, a0, a1, a2) = match kind {
        FilterType::LowPass | FilterType::HighPass => {
            let alpha = sin / (2.0 * 10f64.powf(q.min(770.0) / 20.0));
            let s = if kind == FilterType::LowPass { 1.0 - cos } else { 1.0 + cos };
            let b1 = if kind == FilterType::LowPass { s } else { -s };
            (s / 2.0, b1, s / 2.0, 1.0 + alpha, -2.0 * cos, 1.0 - alpha)
        }
        FilterType::BandPass => {
            let alpha = sin / (2.0 * q);
            (alpha, 0.0, -alpha, 1.0 + alpha, -2.0 * cos, 1.0 - alpha)
        }
        FilterType::Notch => {
            let alpha = sin / (2.0 * q);
            (1.0, -2.0 * cos, 1.0, 1.0 + alpha, -2.0 * cos, 1.0 - alpha)
        }
        FilterType::AllPass => {
            let alpha = sin / (2.0 * q);
            (1.0 - alpha, -2.0 * cos, 1.0 + alpha, 1.0 + alpha, -2.0 * cos, 1.0 - alpha)
        }
        FilterType::Peaking => {
            let alpha = sin / (2.0 * q);
            (1.0 + alpha * a, -2.0 * cos, 1.0 - alpha * a, 1.0 + alpha / a, -2.0 * cos, 1.0 - alpha / a)
        }
        FilterType::LowShelf | FilterType::HighShelf => {
            let alpha = sin / 2.0 * 2f64.sqrt();
            let k = 2.0 * a.sqrt() * alpha;
            if kind == FilterType::LowShelf {
                (a * ((a + 1.0) - (a - 1.0) * cos + k), 2.0 * a * ((a - 1.0) - (a + 1.0) * cos), a * ((a + 1.0) - (a - 1.0) * cos - k), (a + 1.0) + (a - 1.0) * cos + k, -2.0 * ((a - 1.0) + (a + 1.0) * cos), (a + 1.0) + (a - 1.0) * cos - k)
            } else {
                (a * ((a + 1.0) + (a - 1.0) * cos + k), -2.0 * a * ((a - 1.0) + (a + 1.0) * cos), a * ((a + 1.0) + (a - 1.0) * cos - k), (a + 1.0) - (a - 1.0) * cos + k, 2.0 * ((a - 1.0) - (a + 1.0) * cos), (a + 1.0) - (a - 1.0) * cos - k)
            }
        }
    };
    [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0]
}

/// The left and right gains of a `StereoPannerNode` at `x` (0 to 1).
fn sides(x: f64) -> (f64, f64) {
    ((x * PI / 2.0).cos(), (x * PI / 2.0).sin())
}

/// A `StereoPannerNode`: a mono input (`stereo` false) is placed by equal power; a stereo one has the far side moved over.
#[must_use]
pub fn pan(l: f64, r: f64, pan: f64, stereo: bool) -> (f64, f64) {
    let pan = pan.clamp(-1.0, 1.0);
    if !stereo {
        let (gl, gr) = sides((pan + 1.0) / 2.0);
        return (l * gl, l * gr);
    }
    if pan <= 0.0 {
        let (gl, gr) = sides(pan + 1.0);
        (l + r * gl, r * gr)
    } else {
        let (gl, gr) = sides(pan);
        (l * gl, r + l * gr)
    }
}

/// A track's pan, as Live's: each side keeps its own channel, by the constant-power law of [`crate::voice::pan_gains`]
/// (0 dB in the middle, +3 dB hard over), so a stereo sound panned hard is its near channel alone, not both folded in.
#[must_use]
pub fn balance(l: f64, r: f64, pan: f64) -> (f64, f64) {
    let (gl, gr) = crate::voice::pan_gains(pan);
    (l * gl, r * gr)
}

/// The window's reverb room: decaying noise, its highs softened more as it goes on (studio-audio.ts `impulse`).
fn room(rate: f64, size: f64, damp: f64, seed: &mut u32) -> [Vec<f32>; 2] {
    let length = ((rate * size).round() as usize).max(1);
    let mut channel = || {
        let mut low = 0.0f64;
        (0..length)
            .map(|i| {
                let fade = (1.0 - i as f64 / length as f64).powi(3);
                *seed ^= *seed << 13;
                *seed ^= *seed >> 17;
                *seed ^= *seed << 5;
                let white = f64::from(*seed) / f64::from(u32::MAX) * 2.0 - 1.0;
                let k = 1.0 - damp * (i as f64 / length as f64 + 0.2).min(0.95);
                low += k * (white - low);
                (low * fade) as f32
            })
            .collect::<Vec<f32>>()
    };
    let mut both = [channel(), channel()];
    // A convolver turns its response to a set loudness (Web Audio's `normalize`, as browsers work it out).
    let energy: f64 = both.iter().flatten().map(|x| f64::from(*x).powi(2)).sum();
    let power = (energy / (2.0 * length as f64)).sqrt();
    let power = if power.is_finite() && power >= 0.000_125 { power } else { 0.000_125 };
    let scale = (1.0 / power * 10f64.powf(-58.0 * 0.05) * 44_100.0 / rate) as f32;
    for x in both.iter_mut().flatten() {
        *x *= scale;
    }
    both
}

/// What a compressor or gate listens to (Live 12 manual, 29.9.1): its own sound, or another track's (raised by a gain,
/// in a share `mix` of the two), through the sidechain EQ when it has one so that only that band triggers it.
#[derive(Default)]
struct Trigger {
    side: Option<(f64, f64)>,
    eq: Option<(Coefficients, [f64; 2])>,
}

impl Trigger {
    /// The level it hears for a sample of its own sound and of the keying track's (as the louder side, with its sign).
    fn level(&mut self, l: f32, r: f32, key: f32) -> f64 {
        let own = f64::from(if l.abs() >= r.abs() { l } else { r });
        let Some((c, z)) = &mut self.eq else {
            return match self.side {
                Some((gain, mix)) => (1.0 - mix) * own.abs() + mix * gain * f64::from(key).abs(),
                None => own.abs(),
            };
        };
        let x = match self.side {
            Some((gain, mix)) => (1.0 - mix) * own + mix * gain * f64::from(key),
            None => own,
        };
        // Transposed direct form II; a tail far below hearing is let go, as a filter's is.
        let y = c[0] * x + z[0];
        z[0] = c[1] * x - c[3] * y + z[1];
        z[1] = c[2] * x - c[4] * y;
        if z[0].abs() < 1e-20 && z[1].abs() < 1e-20 {
            *z = [0.0; 2];
        }
        y.abs()
    }
}

/// A compressor as browsers make Web Audio's `DynamicsCompressorNode` (Chromium's kernel, which Firefox shares): a
/// static curve with a soft knee; a detector that follows the attenuation; a gain that slews down for attack at a
/// rate set by the deepest cut asked for, and back up for release along an adaptive curve (faster from deeper cuts),
/// updated every 32 samples; a 6 ms look-ahead; and the whole lifted by 0.6 of the gain it takes at full level.
struct Compressor {
    /// What triggers it.
    trigger: Trigger,
    threshold: f64,
    knee_db: f64,
    slope: f64,
    k: f64,
    knee_linear: f64,
    knee_out_db: f64,
    makeup: f64,
    attack_frames: f64,
    release: [f64; 5],
    sat_release_frames: f64,
    detector: f64,
    gain: f64,
    max_attack_diff_db: f64,
    envelope_rate: f64,
    scaled_desired: f64,
    /// Samples into the current 32-sample division.
    division: usize,
    ahead: Vec<(f32, f32)>,
    at: usize,
}

fn db(x: f64) -> f64 {
    20.0 * x.max(1e-12).log10()
}

fn linear(d: f64) -> f64 {
    10f64.powf(d / 20.0)
}

/// Samples between updates of the compressor's gain movement.
const DIVISION: usize = 32;

impl Compressor {
    fn new(threshold_db: f64, knee: f64, ratio: f64, attack: f64, release: f64, rate: f64) -> Compressor {
        let threshold = linear(threshold_db);
        let slope = 1.0 / ratio.max(1.0);
        let knee_curve = |x: f64, k: f64| if x < threshold { x } else { threshold + (1.0 - (-k * (x - threshold)).exp()) / k };
        // The knee's sharpness: the one whose slope (in dB) at the knee's top is 1 / ratio.
        let top = linear(threshold_db + knee);
        let slope_at = |k: f64| {
            let (x, x2) = (top, top * 1.001);
            (db(knee_curve(x2, k)) - db(knee_curve(x, k))) / (db(x2) - db(x))
        };
        let (mut lo, mut hi, mut k) = (0.1f64, 10_000.0f64, 5.0f64);
        for _ in 0..15 {
            if slope_at(k) < slope {
                hi = k;
            } else {
                lo = k;
            }
            k = (lo * hi).sqrt();
        }
        // The release curve through four points (release times 0.09, 0.16, 0.42 and 0.98 of `release`), as a quartic.
        let frames = release.max(0.0) * rate;
        let [y1, y2, y3, y4] = [0.09, 0.16, 0.42, 0.98].map(|z| frames * z);
        let release = [
            0.999_999_999_999_999_8 * y1 + 1.843_221_968_432_392_3e-16 * y2 - 1.937_339_435_167_642_3e-16 * y3 + 8.824_516_011_816_245e-18 * y4,
            -1.578_832_035_284_588_8 * y1 + 2.330_583_703_207_428_6 * y2 - 0.914_119_420_484_042_9 * y3 + 0.162_367_752_561_203_2 * y4,
            0.533_414_286_910_642_4 * y1 - 1.272_736_789_213_631 * y2 + 0.925_885_604_220_751_2 * y3 - 0.186_563_101_917_762_26 * y4,
            0.087_834_631_382_072_34 * y1 - 0.169_416_296_792_562_2 * y2 + 0.085_880_579_515_952_72 * y3 - 0.004_298_914_105_462_83 * y4,
            -0.042_416_883_008_123_074 * y1 + 0.111_569_382_798_760_2 * y2 - 0.097_646_763_252_658_72 * y3 + 0.028_494_263_462_021_576 * y4,
        ];
        let mut c = Compressor {
            trigger: Trigger::default(),
            threshold,
            knee_db: threshold_db + knee,
            slope,
            k,
            knee_linear: top,
            knee_out_db: db(knee_curve(top, k)),
            makeup: 1.0,
            attack_frames: attack.max(0.001) * rate,
            release,
            sat_release_frames: 0.0025 * rate,
            detector: 0.0,
            gain: 1.0,
            max_attack_diff_db: -1.0,
            envelope_rate: 1.0,
            scaled_desired: 0.0,
            division: 0,
            ahead: vec![(0.0, 0.0); ((0.006 * rate).round() as usize).max(1)],
            at: 0,
        };
        c.makeup = (1.0 / c.curve(1.0)).powf(0.6);
        c
    }

    /// The level out for a level in, both linear.
    fn curve(&self, x: f64) -> f64 {
        if x < self.threshold {
            x
        } else if x < self.knee_linear {
            self.threshold + (1.0 - (-self.k * (x - self.threshold)).exp()) / self.k
        } else {
            linear(self.knee_out_db + self.slope * (db(x) - self.knee_db))
        }
    }

    /// How fast the gain moves for the next division, from where the detector is.
    fn plan(&mut self) {
        let desired = self.detector.clamp(-1.0, 1.0);
        self.scaled_desired = desired.asin() / (PI / 2.0);
        let mut diff_db = db(self.gain / self.scaled_desired);
        if self.scaled_desired > self.gain {
            self.max_attack_diff_db = -1.0;
            if !diff_db.is_finite() {
                diff_db = -1.0;
            }
            let x = 0.25 * (diff_db.clamp(-12.0, 0.0) + 12.0);
            let [a, b, c, d, e] = self.release;
            let frames = a + b * x + c * x * x + d * x.powi(3) + e * x.powi(4);
            self.envelope_rate = linear(5.0 / frames);
        } else {
            if !diff_db.is_finite() || self.scaled_desired <= 0.0 {
                diff_db = 1.0;
            }
            if self.max_attack_diff_db == -1.0 || self.max_attack_diff_db < diff_db {
                self.max_attack_diff_db = diff_db;
            }
            let x = 0.25 / self.max_attack_diff_db.max(0.5);
            self.envelope_rate = 1.0 - x.powf(1.0 / self.attack_frames);
        }
    }

    /// Keys it to another track: its level is raised by `gain_db`, and `mix` (0 to 1) of what triggers it is that
    /// track's. Automatic makeup is off, as Live's is with a sidechain.
    fn key(&mut self, gain_db: f64, mix: f64) {
        self.trigger.side = Some((linear(gain_db.clamp(-70.0, 24.0)), mix.clamp(0.0, 1.0)));
        self.makeup = 1.0;
    }

    /// `key` is the keying track's sound now (the louder side) (0 when it isn't keyed).
    fn process(&mut self, l: f32, r: f32, key: f32) -> (f32, f32) {
        if self.division == 0 {
            self.plan();
        }
        self.division = (self.division + 1) % DIVISION;
        let level = self.trigger.level(l, r, key);
        let attenuation = if level <= 0.0001 { 1.0 } else { self.curve(level) / level };
        let sat_release = linear((-db(attenuation)).max(2.0) / self.sat_release_frames) - 1.0;
        let step = if attenuation > self.detector { sat_release } else { 1.0 };
        self.detector = (self.detector + (attenuation - self.detector) * step).min(1.0);
        if !self.detector.is_finite() {
            self.detector = 1.0;
        }
        if self.envelope_rate < 1.0 {
            self.gain += (self.scaled_desired - self.gain) * self.envelope_rate;
        } else {
            self.gain = (self.gain * self.envelope_rate).min(1.0);
        }
        let total = (self.makeup * (PI / 2.0 * self.gain).sin()) as f32;
        let (dl, dr) = std::mem::replace(&mut self.ahead[self.at], (l, r));
        self.at = (self.at + 1) % self.ahead.len();
        (dl * total, dr * total)
    }
}

/// A gate, as Live's: it opens when the level goes over `threshold` and closes when it falls `return` dB
/// under that, fading up over `attack`, staying open at least `hold`, and fading down over `release` to `floor`. Like
/// the compressor, it can be keyed by another track.
struct Gate {
    open_at: f64,
    close_at: f64,
    rise: f64,
    fall: f64,
    hold: usize,
    floor: f64,
    trigger: Trigger,
    open: bool,
    held: usize,
    gain: f64,
}

impl Gate {
    fn new(threshold_db: f64, return_db: f64, attack: f64, hold: f64, release: f64, floor_db: f64, rate: f64) -> Gate {
        let step = |seconds: f64| 1.0 / (seconds.max(0.0001) * rate);
        Gate {
            open_at: linear(threshold_db),
            close_at: linear(threshold_db - return_db.max(0.0)),
            rise: step(attack),
            fall: step(release),
            hold: (hold.max(0.0) * rate) as usize,
            floor: if floor_db <= -90.0 { 0.0 } else { linear(floor_db.min(0.0)) },
            trigger: Trigger::default(),
            open: false,
            held: 0,
            gain: 0.0,
        }
    }

    /// Keys it to another track, as [`Compressor::key`].
    fn key(&mut self, gain_db: f64, mix: f64) {
        self.trigger.side = Some((linear(gain_db.clamp(-70.0, 24.0)), mix.clamp(0.0, 1.0)));
    }

    fn process(&mut self, l: f32, r: f32, key: f32) -> (f32, f32) {
        let level = self.trigger.level(l, r, key);
        if level >= self.open_at {
            self.open = true;
            self.held = self.hold;
        } else if level < self.close_at {
            if self.held > 0 {
                self.held -= 1;
            } else {
                self.open = false;
            }
        }
        self.gain = if self.open { (self.gain + self.rise).min(1.0) } else { (self.gain - self.fall).max(0.0) };
        let g = (self.floor + (1.0 - self.floor) * self.gain) as f32;
        (l * g, r * g)
    }
}

/// A limiter: nothing goes over `ceiling`. It looks 1.5 ms ahead, so the gain is down before a peak arrives, holds it
/// that long, then lets go over `release`.
struct Limiter {
    ceiling: f64,
    recover: f64,
    ahead: Vec<(f32, f32)>,
    at: usize,
    gain: f64,
    held: usize,
    between: Option<Box<Between>>,
    soft: Option<Soft>,
}

/// A limiter's soft clip: peaks are let half as far again over the ceiling and rounded off under it, for each sample on
/// its own, instead of turning everything down with them. A kick then costs the rest of a song far less, so a song gets
/// louder before it gets flat. Read as the slope of the curve's integral between samples, which keeps the rounding from
/// adding tones of its own below what it should.
struct Soft {
    ceiling: f64,
    last: [f64; 2],
}
impl Soft {
    /// How far over the ceiling a peak may come in, as a ratio: where the curve is level.
    const OVER: f64 = 1.5;
    /// The curve: straight to half the ceiling, then bending until it is level at the ceiling.
    fn curve(&self, x: f64) -> f64 {
        let (k, a) = (self.ceiling / 2.0, x.abs());
        let u = (a - k).clamp(0.0, 2.0 * k);
        (a.min(k) + u - u * u / (4.0 * k)).copysign(x)
    }
    /// The integral of the curve from 0 to `x`.
    fn area(&self, x: f64) -> f64 {
        let (k, a) = (self.ceiling / 2.0, x.abs());
        let (inner, u, past) = (a.min(k), (a - k).clamp(0.0, 2.0 * k), (a - 3.0 * k).max(0.0));
        inner * inner / 2.0 + k * u + u * u / 2.0 - u * u * u / (12.0 * k) + 2.0 * k * past
    }
    fn next(&mut self, side: usize, x: f64) -> f64 {
        let last = std::mem::replace(&mut self.last[side], x);
        if (x - last).abs() < 1e-4 { self.curve((x + last) / 2.0) } else { (self.area(x) - self.area(last)) / (x - last) }
    }
}

/// What a limiter that minds the peaks between samples keeps: a converter draws the wave through the samples, and it can
/// rise past them. It also eases into each peak over the time it looks ahead, so a song pushed hard into it is held down
/// and not chopped.
struct Between {
    /// The last samples in, newest last, twice over so any run of them is one slice.
    seen: [[f32; 2 * BETWEEN_TAPS]; 2],
    seen_at: usize,
    /// The gain wanted at each of the last samples, going round.
    wanted: Vec<f64>,
    /// The gains let go of slowly, going round, and their sum.
    eased: Vec<f64>,
    at: usize,
    sum: f64,
    lowest: f64,
}
/// How many samples the wave between two of them is drawn from.
const BETWEEN_TAPS: usize = 12;
/// The wave a quarter, a half and three quarters of the way from one sample to the next (a windowed sinc).
static BETWEEN: std::sync::LazyLock<[[f32; BETWEEN_TAPS]; 3]> = std::sync::LazyLock::new(|| {
    std::array::from_fn(|p| {
        let taps: [f64; BETWEEN_TAPS] = std::array::from_fn(|k| {
            let t = std::f64::consts::PI * (k as f64 - (BETWEEN_TAPS / 2 - 1) as f64 - (p + 1) as f64 / 4.0);
            t.sin() / t * (0.5 + 0.5 * (t / (BETWEEN_TAPS / 2) as f64).cos())
        });
        let whole: f64 = taps.iter().sum();
        taps.map(|v| (v / whole) as f32)
    })
});

impl Between {
    fn new(ahead: usize) -> Between {
        let n = ahead.saturating_sub(BETWEEN_TAPS / 2).max(2) + 1;
        Between { seen: [[0.0; 2 * BETWEEN_TAPS]; 2], seen_at: 0, wanted: vec![1.0; n], eased: vec![1.0; n], at: 0, sum: n as f64, lowest: 1.0 }
    }
    /// The gain for the sample that leaves as this one comes in.
    fn gain(&mut self, l: f32, r: f32, ceiling: f64, recover: f64) -> f64 {
        let k = self.seen_at;
        self.seen_at = (k + 1) % BETWEEN_TAPS;
        let mut peak = 0f32;
        for (seen, x) in self.seen.iter_mut().zip([l, r]) {
            seen[k] = x;
            seen[k + BETWEEN_TAPS] = x;
            let run = &seen[self.seen_at..self.seen_at + BETWEEN_TAPS];
            let near = run.iter().fold(0f32, |a, v| a.max(v.abs()));
            // The wave can't rise to the ceiling between samples all far under it.
            if f64::from(near) * 2.0 < ceiling {
                continue;
            }
            peak = peak.max(run[BETWEEN_TAPS / 2 - 1].abs()).max(run[BETWEEN_TAPS / 2].abs());
            for taps in BETWEEN.iter() {
                peak = peak.max(run.iter().zip(taps).map(|(a, b)| a * b).sum::<f32>().abs());
            }
        }
        let wanted = if f64::from(peak) > ceiling { ceiling / f64::from(peak) } else { 1.0 };
        // The lowest gain wanted over the time ahead, let go of slowly, and that averaged over the same time: it is down
        // to what a peak wants just as the peak leaves.
        let n = self.wanted.len();
        let gone = std::mem::replace(&mut self.wanted[self.at], wanted);
        if wanted <= self.lowest {
            self.lowest = wanted;
        } else if gone <= self.lowest {
            self.lowest = self.wanted.iter().copied().fold(1.0, f64::min);
        }
        let last = self.eased[(self.at + n - 1) % n];
        let eased = if self.lowest < last { self.lowest } else { last + (self.lowest - last) * recover };
        self.sum += eased - std::mem::replace(&mut self.eased[self.at], eased);
        self.at = (self.at + 1) % n;
        if self.at == 0 {
            // Adding and taking away drifts: summed afresh each time round.
            self.sum = self.eased.iter().sum();
        }
        self.sum / n as f64
    }
}

impl Limiter {
    fn new(ceiling_db: f64, release: f64, between: bool, soft: bool, rate: f64) -> Limiter {
        let ahead = ((0.0015 * rate).round() as usize).max(1);
        Limiter {
            ceiling: linear(ceiling_db.min(0.0)),
            recover: 1.0 - (-1.0 / (release.max(0.001) * rate)).exp(),
            ahead: vec![(0.0, 0.0); ahead],
            at: 0,
            gain: 1.0,
            held: 0,
            between: between.then(|| Box::new(Between::new(ahead))),
            soft: soft.then(|| Soft { ceiling: linear(ceiling_db.min(0.0)), last: [0.0; 2] }),
        }
    }

    fn process(&mut self, l: f32, r: f32) -> (f32, f32) {
        let peak = f64::from(l.abs().max(r.abs()));
        let most = if self.soft.is_some() { self.ceiling * Soft::OVER } else { self.ceiling };
        let wanted = if peak > most { most / peak } else { 1.0 };
        if let Some(between) = &mut self.between {
            self.gain = between.gain(l, r, most, self.recover);
        } else if wanted < self.gain {
            self.gain = wanted;
            self.held = self.ahead.len();
        } else if self.held > 0 {
            self.held -= 1;
        } else {
            self.gain += (1.0 - self.gain) * self.recover;
        }
        let (dl, dr) = std::mem::replace(&mut self.ahead[self.at], (l, r));
        self.at = (self.at + 1) % self.ahead.len();
        let c = self.ceiling as f32;
        let g = self.gain as f32;
        let (l, r) = match &mut self.soft {
            Some(soft) => (soft.next(0, f64::from(dl * g)) as f32, soft.next(1, f64::from(dr * g)) as f32),
            None => (dl * g, dr * g),
        };
        (l.clamp(-c, c), r.clamp(-c, c))
    }
}

/// How loud two sounds are over the last third of a second, and the one brought to the other's level.
#[derive(Default)]
struct Match {
    ours: f64,
    like: f64,
    gain: f64,
}

impl Match {
    fn next(&mut self, x: (f32, f32), like: (f32, f32), ease: f64) -> (f32, f32) {
        let power = |(l, r): (f32, f32)| f64::from(l).powi(2) + f64::from(r).powi(2);
        self.ours += (power(x) - self.ours) * ease;
        self.like += (power(like) - self.like) * ease;
        // Too quiet to tell (under -90 dB), it stays as it was.
        if self.ours > 1e-9 && self.like > 1e-9 {
            self.gain = (self.like / self.ours).sqrt().clamp(0.001, 100.0);
        }
        ((f64::from(x.0) * self.gain) as f32, (f64::from(x.1) * self.gain) as f32)
    }
}

enum Kind {
    Input,
    Output,
    Gain,
    Filter { kind: FilterType, state: [[f64; 4]; 2], cached: Option<([f64; 3], Coefficients)> },
    /// `synced` when its time is in beats (it follows the tempo), not in `seconds`.
    Delay { ring: Vec<(f32, f32)>, at: usize, feedback: bool, synced: bool },
    Lfo { rate: f64, wave: Wave, phase: f64 },
    Drive { amount: f64 },
    Compressor(Box<Compressor>),
    Gate(Box<Gate>),
    Limiter(Box<Limiter>),
    Reverb(Box<[Convolver; 2]>),
    Pan { stereo_in: bool },
    Mix { amount: f64 },
    /// What comes in, as loud as what comes in beside it: how hard a sound is driven changes its color, not its level.
    Match(Match),
    /// Beat Repeat (Live 12 manual, 29.5); its chance, decay and volume rest in `rest`.
    Repeat(Box<Repeat>),
    /// Auto Pan-Tremolo (29.3); its amount, rate and shape rest in `rest`.
    AutoPan(Box<AutoPan>),
    /// Drum Buss (29.12); its drive, transients and boom rest in `rest`.
    Buss(Box<crate::buss::Buss>),
    /// Echo (29.14); its feedback, reverb and mod delay rest in `rest`.
    Echo(Box<crate::echo::Echo>),
    /// Pump (pump.rs); its amount and length rest in `rest`.
    Pump(Box<crate::pump::Pump>),
    /// Beat Shaper (shaper.rs); its amount, smoothing and resonance rest in `rest`.
    Shaper(Box<crate::shaper::Shaper>),
    /// Talk Box (talk.rs); its mouth, tone and drive rest in `rest`.
    Talk(Box<crate::talk::Talk>),
    /// Auto Filter's warm circuit (ladder.rs); its cutoff, resonance and drive rest in `rest`, as a filter's do.
    Ladder(Box<crate::ladder::Ladder>),
    /// The chorus's Ensemble (ensemble.rs); its depth and rate rest in `rest`.
    Ensemble(Box<crate::ensemble::Ensemble>),
}

/// Where a cable goes: a part's sound in (its first or second input), or one of its settings.
#[derive(Clone, Copy)]
enum End {
    Port(usize),
    Param(usize),
}

/// How Beat Repeat's repeats meet what comes in (29.5 "Mix"): added to it, in its place while they play, or alone.
#[derive(Clone, Copy, PartialEq)]
enum RepeatMix {
    Mix,
    Insert,
    Gate,
}

/// Beat Repeat (Live 12 manual, 29.5): every `interval` sixteenths, `offset` sixteenths in, with a chance, it takes a
/// `grid` of what comes in and plays it over and over for `gate` sixteenths, each time a little quieter by its decay.
struct Repeat {
    interval: f64,
    offset: f64,
    gate: f64,
    grid: f64,
    mix: RepeatMix,
    seed: u32,
    /// The grid it took, left and right.
    buffer: Vec<(f32, f32)>,
    /// The interval it last heard, so it starts at most once in each.
    round: i64,
    /// While it repeats: samples since it started, the grid's and the gate's length in samples.
    playing: Option<(usize, usize, usize)>,
}

/// Beat Repeat's fade at each repeat's ends and its gate's end, in samples (2 ms at 48 kHz), so it never clicks.
const REPEAT_FADE: usize = 96;

impl Repeat {
    /// What it sends on for one sample, `x` coming in at sixteenth `at` (None when the song isn't playing), with
    /// `per` sixteenths a sample, and its chance, decay and volume.
    fn process(&mut self, x: (f32, f32), at: Option<(f64, f64)>, settings: [f64; 3]) -> (f32, f32) {
        let [chance, decay, volume] = settings;
        let Some((at, per)) = at.filter(|(a, p)| a.is_finite() && *p > 0.0) else {
            self.playing = None;
            self.round = i64::MIN;
            return if self.mix == RepeatMix::Gate { (0.0, 0.0) } else { x };
        };
        let since = at - self.offset;
        let round = (since / self.interval).floor() as i64;
        if round != self.round {
            self.round = round;
            // Only at the start of an interval (not when the song is started or moved to the middle of one).
            let into = since - round as f64 * self.interval;
            self.seed ^= self.seed << 13;
            self.seed ^= self.seed >> 17;
            self.seed ^= self.seed << 5;
            let roll = f64::from(self.seed) / f64::from(u32::MAX);
            if into < 2.0 * per && roll < chance {
                let grid = ((self.grid / per).round() as usize).clamp(1, self.buffer.len());
                let gate = ((self.gate / per).round() as usize).max(1);
                self.playing = Some((0, grid, gate));
            }
        }
        let Some((e, grid, gate)) = self.playing else {
            return if self.mix == RepeatMix::Gate { (0.0, 0.0) } else { x };
        };
        let (r, i) = (e / grid, e % grid);
        if r == 0 {
            self.buffer[i] = x;
        }
        self.playing = (e + 1 < gate).then_some((e + 1, grid, gate));
        if r == 0 {
            return if self.mix == RepeatMix::Gate { (0.0, 0.0) } else { x };
        }
        let fade = REPEAT_FADE.min(grid / 4).max(1) as f64;
        // Each repeat fades in and out at the grid's ends, so it never clicks against the next one.
        let edge = (i as f64 / fade).min((grid - i) as f64 / fade).min(1.0);
        let level = volume * (1.0 - decay.clamp(0.0, 1.0)).powi(r as i32 - 1) * edge;
        let (a, b) = self.buffer[i];
        match self.mix {
            // Mix and Gate fade the repeats out by the gate's end; what comes in goes on underneath (Mix) or not (Gate).
            RepeatMix::Mix | RepeatMix::Gate => {
                let level = (level * ((gate - e) as f64 / fade).min(1.0)) as f32;
                let (a, b) = (a * level, b * level);
                if self.mix == RepeatMix::Mix { (x.0 + a, x.1 + b) } else { (a, b) }
            }
            // Insert cuts the live sound for the repeats and back: a crossfade at both ends, not a cut, or a tone that
            // isn't at a zero crossing jumps (the grid's own fade only hid that when it was). The first repeat's start
            // needs no fade of its own, since it carries on from the same sound the grid took.
            RepeatMix::Insert => {
                let into = (e + 1 - grid) as f64 / fade;
                let level = if r == 1 { volume * ((grid - i) as f64 / fade).min(1.0) } else { level };
                let wet = into.min((gate - e - 1) as f64 / fade).clamp(0.0, 1.0);
                let (a, b) = (a * level as f32, b * level as f32);
                let wet = wet as f32;
                (x.0 * (1.0 - wet) + a * wet, x.1 * (1.0 - wet) + b * wet)
            }
        }
    }
}

/// Auto Pan-Tremolo's waveforms (Live 12 manual, 29.3): Sine, Triangle, Shark Tooth, Saw Up, Saw Down, Square, and the
/// three random ones, Random, Wander and S&H.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum PanWave {
    Sine,
    Triangle,
    Shark,
    SawUp,
    SawDown,
    Square,
    Random,
    Wander,
    Hold,
}

impl PanWave {
    fn random(self) -> bool {
        matches!(self, PanWave::Random | PanWave::Wander | PanWave::Hold)
    }

    /// Where a cycle-based wave is at `p` (0..1 of a cycle), from -1 to 1.
    fn at(self, p: f64) -> f64 {
        match self {
            PanWave::Sine => (TAU * p).sin(),
            PanWave::Triangle => if p < 0.25 { 4.0 * p } else if p < 0.75 { 2.0 - 4.0 * p } else { 4.0 * p - 4.0 },
            // A rise that slows into its top, then a fall that slows into its bottom: a fin each way.
            PanWave::Shark => {
                let charge = |t: f64| 1.0 - (1.0 - t).powi(2);
                if p < 0.5 { 2.0 * charge(2.0 * p) - 1.0 } else { 1.0 - 2.0 * charge(2.0 * p - 1.0) }
            }
            PanWave::SawUp => 2.0 * p - 1.0,
            PanWave::SawDown => 1.0 - 2.0 * p,
            PanWave::Square => if p < 0.5 { 1.0 } else { -1.0 },
            PanWave::Random | PanWave::Wander | PanWave::Hold => 0.0,
        }
    }
}

/// Auto Pan-Tremolo (Live 12 manual, 29.3): LFOs that move a sound's level. Panning moves it between left and right
/// with an LFO for each side, the right one a Phase behind or running a Spin faster; Tremolo moves both sides with one
/// LFO, its highs and lows against each other in Harmonic, on a curve in Vintage. Amount, rate (Hz) and Shape rest in
/// the part's `rest`.
struct AutoPan {
    tremolo: bool,
    wave: PanWave,
    /// The cycle in sixteenths when synced to the song, and where it starts against the beat (a share of a cycle).
    sync: Option<f64>,
    offset: f64,
    /// The right LFO's lead, a share of a cycle (Phase), or how much faster it runs (Spin, a share; 0 for Phase).
    phase: f64,
    spin: f64,
    invert: bool,
    harmonic: bool,
    vintage: bool,
    seconds_per_beat: f64,
    /// Each LFO's place in its cycle when it runs free (0..1), and the cycles each has finished.
    at: [f64; 2],
    cycles: [i64; 2],
    /// The cycle the random waves last drew a value for.
    drawn: i64,
    /// The random waves, per side: the value it left and the one it is heading for.
    random: [[f64; 2]; 2],
    seed: u32,
    /// Harmonic's crossover at 600 Hz: a one-pole low-pass per side, and its coefficient.
    low: [f64; 2],
    k: f64,
}

/// Harmonic's crossover (29.3): "fixed 600 Hz".
const HARMONIC_HZ: f64 = 600.0;

impl AutoPan {
    fn new(p: &Value, seconds_per_beat: f64, rate: f64, seed: u32) -> AutoPan {
        let wave = match p.get("wave").and_then(Value::as_str).unwrap_or("sine") {
            "triangle" => PanWave::Triangle,
            "sharktooth" => PanWave::Shark,
            "sawup" => PanWave::SawUp,
            "sawdown" => PanWave::SawDown,
            "square" => PanWave::Square,
            "random" => PanWave::Random,
            "wander" => PanWave::Wander,
            "sh" => PanWave::Hold,
            _ => PanWave::Sine,
        };
        let tremolo = p.get("mode").and_then(Value::as_str) == Some("tremolo");
        let sync = p.get("sync").and_then(Value::as_f64).filter(|s| s.is_finite() && *s > 0.0).map(|s| s.clamp(0.25, 512.0));
        // Spin isn't there for the random waves (29.3), so they keep Phase.
        let spin = if wave.random() { 0.0 } else { num(p, "spin", 0.0).clamp(0.0, 1.0) };
        AutoPan {
            tremolo,
            wave,
            sync,
            offset: (num(p, "offset", 0.0) / 360.0).rem_euclid(1.0),
            phase: (num(p, "phase", 180.0).clamp(0.0, 360.0) / 360.0).rem_euclid(1.0),
            spin,
            invert: p.get("invert").and_then(Value::as_bool).unwrap_or(false),
            harmonic: tremolo && p.get("harmonic").and_then(Value::as_bool).unwrap_or(false),
            vintage: tremolo && p.get("vintage").and_then(Value::as_bool).unwrap_or(false),
            seconds_per_beat,
            at: [0.0; 2],
            cycles: [0; 2],
            drawn: i64::MIN,
            random: [[0.0; 2]; 2],
            seed: seed | 1,
            low: [0.0; 2],
            k: 1.0 - (-TAU * HARMONIC_HZ / rate).exp(),
        }
    }

    fn roll(&mut self) -> f64 {
        self.seed ^= self.seed << 13;
        self.seed ^= self.seed >> 17;
        self.seed ^= self.seed << 5;
        f64::from(self.seed) / f64::from(u32::MAX) * 2.0 - 1.0
    }

    /// The next value of a random wave on side `s`, for one more cycle.
    fn draw(&mut self, s: usize) {
        let was = self.random[s][1];
        let next = match self.wave {
            // Wander walks a little from where it is, rather than jumping anywhere.
            PanWave::Wander => (was + self.roll() * 0.5).clamp(-1.0, 1.0),
            _ => self.roll(),
        };
        self.random[s] = [was, next];
    }

    /// The left LFO's place, as cycles since the song's start when synced to a playing song, or its own count.
    fn place(&mut self, clock: Option<(f64, f64)>, hz: f64, rate: f64) -> [f64; 2] {
        let speeds = [1.0, 1.0 + self.spin];
        if let (Some(sync), Some((beat, _))) = (self.sync, clock) {
            let cycles = beat * 4.0 / sync + self.offset;
            return [cycles, cycles * speeds[1]];
        }
        let hz = self.sync.map_or(hz, |s| 1.0 / (s / 4.0 * self.seconds_per_beat));
        for (s, speed) in speeds.iter().enumerate() {
            self.at[s] += hz * speed / rate;
            if self.at[s] >= 1.0 {
                let whole = self.at[s].floor();
                self.at[s] -= whole;
                self.cycles[s] += whole as i64;
            }
        }
        [self.cycles[0] as f64 + self.at[0], self.cycles[1] as f64 + self.at[1]]
    }

    /// What it sends on for one sample: `x` coming in, `clock` the beat now and the beats a sample (None when the song
    /// isn't playing), and its amount (0 to 1), rate (Hz) and shape (-1 to 1).
    fn process(&mut self, x: (f32, f32), clock: Option<(f64, f64)>, settings: [f64; 3], rate: f64) -> (f32, f32) {
        let [amount, hz, bend] = settings;
        let (amount, hz, bend) = (amount.clamp(0.0, 1.0), hz.clamp(0.005, 40.0), bend.clamp(-1.0, 1.0));
        let place = self.place(clock, hz, rate);
        let mut y = [0.0; 2];
        if self.wave.random() {
            // A new value each cycle. Phase is how far the right side's values stray from the left's (29.3: with the
            // random waves Phase "acts as a stereo width control").
            let round = place[0].floor() as i64;
            if round != self.drawn {
                self.drawn = round;
                self.draw(0);
                self.draw(1);
            }
            let p = place[0] - place[0].floor();
            for (s, out) in y.iter_mut().enumerate() {
                let [from, to] = self.random[s];
                *out = match self.wave {
                    PanWave::Hold => to,
                    _ => from + (to - from) * (1.0 - (PI * p).cos()) / 2.0,
                };
            }
            let width = self.phase.min(1.0 - self.phase) * 2.0;
            y[1] = y[0] + (y[1] - y[0]) * width;
        } else {
            let lead = if self.spin > 0.0 { 0.0 } else { self.phase };
            y = [self.wave.at(place[0].rem_euclid(1.0)), self.wave.at((place[1] + lead).rem_euclid(1.0))];
        }
        // Shape: above 0 pushes the wave toward its limits, below 0 sharpens its peaks. Invert turns it over.
        let e = 4f64.powf(-bend);
        let y = y.map(|v| {
            let v = v.signum() * v.abs().powf(e);
            if self.invert { -v } else { v }
        });
        // A side's level: whole at the wave's top, down by the amount at its bottom (squared in Vintage).
        let level = |v: f64| {
            let g = 1.0 - amount * (1.0 - v) / 2.0;
            if self.vintage { g * g } else { g }
        };
        let ins = [f64::from(x.0), f64::from(x.1)];
        let mut out = [0.0; 2];
        for s in 0..2 {
            out[s] = if self.harmonic {
                // Lows and highs move against each other.
                self.low[s] += self.k * (ins[s] - self.low[s]);
                self.low[s] * level(y[0]) + (ins[s] - self.low[s]) * level(-y[0])
            } else {
                ins[s] * level(if self.tremolo { y[0] } else { y[s] })
            };
            if self.vintage {
                out[s] = shape(out[s], 0.15 * amount);
            }
        }
        (out[0] as f32, out[1] as f32)
    }
}

struct Part {
    kind: Kind,
    /// Settings a cable can move, where they rest: gain; cutoff, resonance, gain; time (seconds); pan.
    rest: [f64; 3],
    /// The sound it sends on, left and right, for the current piece.
    out: [[f32; QUANTUM]; 2],
    /// What has come in, by input (two for a mix), left and right.
    ins: [[[f32; QUANTUM]; 2]; 2],
    /// Its settings as moved by cables, sample by sample (only those with a cable).
    moved: [[f32; QUANTUM]; 3],
    has_cable: [bool; 3],
    stereo: bool,
}

/// One device, ready to run.
/// How much longer a beat lasts now than at the tempo a chain was built for (`seconds_per_beat`), from the block's
/// clock (the beats a sample moves); 1 when the song isn't playing or keeps its tempo.
fn pace(clock: Option<(f64, f64)>, rate: f64, seconds_per_beat: f64) -> f64 {
    let Some((_, per)) = clock else { return 1.0 };
    let pace = 1.0 / (per * rate * seconds_per_beat);
    if !pace.is_finite() || (pace - 1.0).abs() < 1e-6 {
        1.0
    } else {
        pace.clamp(0.1, 10.0)
    }
}

struct Device {
    parts: Vec<Part>,
    cables: Vec<(usize, usize, End)>,
    /// For each cable into a delay in a loop, whether it comes round the loop: Web Audio hears that one a piece
    /// (128 samples) late, so each time round a loop adds 128 samples.
    late: Vec<bool>,
    /// The order parts are worked out in. Delays in a loop come first and are fed at the end.
    order: Vec<usize>,
    input: usize,
    /// The part its sound leaves from, or none to pass the input straight through.
    output: Option<usize>,
    limit: bool,
    /// Its effect's id, as [`fx_key`] makes it: how the Workbench names the device it has open.
    key: u64,
    /// The track keying its compressors, by its place in the chain's [`Chain::sources`].
    side: Option<usize>,
    /// While the Workbench has it open: each part's sum of squares since its levels were last read, and over how
    /// many samples.
    watched: bool,
    energy: Vec<f64>,
    samples: usize,
    /// Seconds a beat lasts at the tempo it was built for, so times in beats follow the tempo as it changes.
    seconds_per_beat: f64,
}

/// An effect's id as a number the audio thread can compare without its text (FNV-1a).
#[must_use]
pub fn fx_key(id: &str) -> u64 {
    id.bytes().fold(0xcbf2_9ce4_8422_2325, |h, b| (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3))
}

/// The ids of an effect's parts, in the order [`Chain::levels`] numbers them (a built-in effect's are the ones
/// song-format.ts `builtinDevice` gives it).
#[must_use]
pub fn part_ids(e: &Value) -> Vec<String> {
    let def = match e.get("kind").and_then(Value::as_str) {
        Some("device") => e.get("device").cloned(),
        _ => builtin(e),
    };
    def.as_ref()
        .and_then(|d| d.get("parts"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .take(24)
        .filter_map(|p| p.get("id").and_then(Value::as_str).map(str::to_owned))
        .collect()
}

/// A level in dB from a sum of squares over `n` samples: their RMS, with silence at -90 (studio-audio.ts `rmsDb`).
fn rms_db(energy: f64, n: usize) -> f64 {
    let rms = (energy / n.max(1) as f64).sqrt();
    if rms > 0.0 { (20.0 * rms.log10()).max(-90.0) } else { -90.0 }
}

/// A filter's `type`, low-pass when it has none.
fn filter_type(o: &Value) -> FilterType {
    filter_named(o.get("type").and_then(Value::as_str).unwrap_or("lowpass"))
}

/// A filter type by its name in a device file, low-pass when it is not one.
pub(crate) fn filter_named(name: &str) -> FilterType {
    match name {
        "highpass" => FilterType::HighPass,
        "bandpass" => FilterType::BandPass,
        "lowshelf" => FilterType::LowShelf,
        "highshelf" => FilterType::HighShelf,
        "peaking" => FilterType::Peaking,
        "notch" => FilterType::Notch,
        "allpass" => FilterType::AllPass,
        _ => FilterType::LowPass,
    }
}

fn num(o: &Value, key: &str, fallback: f64) -> f64 {
    o.get(key).and_then(Value::as_f64).filter(|v| v.is_finite()).unwrap_or(fallback)
}

impl Device {
    /// A device from its definition (device-format.ts `Device`), or None when it can't be played.
    fn new(def: &Value, rate: f64, seconds_per_beat: f64, limit: bool, stereo_in: bool, seed: &mut u32) -> Option<Device> {
        let list = def.get("parts")?.as_array()?;
        let mut ids: Vec<&str> = Vec::new();
        let mut parts = Vec::new();
        for p in list.iter().take(24) {
            let id = p.get("id")?.as_str()?;
            let kind = p.get("kind")?.as_str()?;
            let mut rest = [0.0; 3];
            let kind = match kind {
                "input" => Kind::Input,
                "output" => Kind::Output,
                "gain" => {
                    rest[0] = num(p, "gain", 1.0);
                    Kind::Gain
                }
                "filter" => {
                    let kind = filter_type(p);
                    // A shelf has no resonance in Web Audio, so it rests at the node's own 1.
                    let shelf = matches!(kind, FilterType::LowShelf | FilterType::HighShelf);
                    rest = [num(p, "cutoff", 1000.0), if shelf { 1.0 } else { num(p, "resonance", 1.0) }, num(p, "gain", 0.0)];
                    Kind::Filter { kind, state: [[0.0; 4]; 2], cached: None }
                }
                "delay" => {
                    // In beats, or in `seconds` when it has them (a chorus's few milliseconds, whatever the tempo).
                    rest[0] = p.get("seconds").and_then(Value::as_f64).filter(|s| s.is_finite()).unwrap_or_else(|| num(p, "time", 0.75) * seconds_per_beat).clamp(0.0, MAX_DELAY);
                    let synced = !p.get("seconds").and_then(Value::as_f64).is_some_and(f64::is_finite);
                    Kind::Delay { ring: vec![(0.0, 0.0); (MAX_DELAY * rate) as usize + 2 * QUANTUM + 2], at: 0, feedback: false, synced }
                }
                "lfo" => {
                    let wave = match p.get("shape").and_then(Value::as_str).unwrap_or("sine") {
                        "triangle" => Wave::Triangle,
                        "square" => Wave::Square,
                        "sawtooth" => Wave::Saw,
                        _ => Wave::Sine,
                    };
                    rest[0] = num(p, "depth", 0.0);
                    Kind::Lfo { rate: num(p, "rate", 1.0).clamp(0.0, 40.0), wave, phase: num(p, "phase", 0.0).rem_euclid(1.0) }
                }
                "gate" => Kind::Gate(Box::new(Gate::new(num(p, "threshold", -40.0), num(p, "return", 3.0), num(p, "attack", 0.001), num(p, "hold", 0.01), num(p, "release", 0.1), num(p, "floor", -90.0), rate))),
                "limiter" => Kind::Limiter(Box::new(Limiter::new(num(p, "ceiling", -0.3), num(p, "release", 0.05), p.get("truePeak") == Some(&Value::Bool(true)), p.get("softClip") == Some(&Value::Bool(true)), rate))),
                "drive" => Kind::Drive { amount: num(p, "amount", 0.3).clamp(0.0, 1.0) },
                "compressor" => Kind::Compressor(Box::new(Compressor::new(num(p, "threshold", -18.0), num(p, "knee", 6.0), num(p, "ratio", 4.0), num(p, "attack", 0.01), num(p, "release", 0.2), rate))),
                "reverb" => {
                    let [l, r] = room(rate, num(p, "size", 2.0).clamp(0.01, 8.0), num(p, "damp", 0.4).clamp(0.0, 1.0), seed);
                    Kind::Reverb(Box::new([Convolver::new(&l), Convolver::new(&r)]))
                }
                "pan" => {
                    rest[0] = num(p, "pan", 0.0);
                    Kind::Pan { stereo_in: false }
                }
                "mix" => Kind::Mix { amount: num(p, "amount", 0.25) },
                "match" => Kind::Match(Match { gain: 1.0, ..Match::default() }),
                "repeat" => {
                    rest = [num(p, "chance", 1.0).clamp(0.0, 1.0), num(p, "decay", 0.0).clamp(0.0, 1.0), num(p, "volume", 1.0).clamp(0.0, 4.0)];
                    let mix = match p.get("mix").and_then(Value::as_str) {
                        Some("insert") => RepeatMix::Insert,
                        Some("gate") => RepeatMix::Gate,
                        _ => RepeatMix::Mix,
                    };
                    let interval = num(p, "interval", 16.0).clamp(0.5, 64.0);
                    let grid = num(p, "grid", 2.0).clamp(0.5, 16.0);
                    // Room for its longest grid at half the song's tempo.
                    let room = (grid / 4.0 * seconds_per_beat * rate * 2.0).ceil() as usize + 1;
                    *seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    Kind::Repeat(Box::new(Repeat { interval, offset: num(p, "offset", 0.0).clamp(0.0, interval), gate: num(p, "gate", 8.0).clamp(0.5, 64.0), grid, mix, seed: *seed | 1, buffer: vec![(0.0, 0.0); room.min(MAX_REPEAT)], round: i64::MIN, playing: None }))
                }
                "autopan" => {
                    rest = [num(p, "amount", 0.5).clamp(0.0, 1.0), num(p, "rate", 1.0).clamp(0.005, 40.0), num(p, "shape", 0.0).clamp(-1.0, 1.0)];
                    *seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    Kind::AutoPan(Box::new(AutoPan::new(p, seconds_per_beat, rate, *seed)))
                }
                "buss" => {
                    rest = [num(p, "drive", 0.2).clamp(0.0, 1.0), num(p, "transients", 0.0).clamp(-1.0, 1.0), num(p, "boom", 0.0).clamp(0.0, 1.0)];
                    Kind::Buss(Box::new(crate::buss::Buss::new(p, rate)))
                }
                "echo" => {
                    rest = [num(p, "feedback", 0.5).clamp(0.0, 1.0), num(p, "reverb", 0.0).clamp(0.0, 1.0), num(p, "modDelay", 0.0).clamp(0.0, 1.0)];
                    *seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    Kind::Echo(Box::new(crate::echo::Echo::new(p, seconds_per_beat, rate, *seed)))
                }
                "ladder" => {
                    rest = [num(p, "cutoff", 1000.0), num(p, "resonance", 1.0), num(p, "drive", 0.0)];
                    Kind::Ladder(Box::new(crate::ladder::Ladder::new(filter_type(p))))
                }
                "ensemble" => {
                    rest = [num(p, "depth", 0.003).clamp(0.0, 0.01), num(p, "rate", 0.8).clamp(0.0, 10.0), 0.0];
                    Kind::Ensemble(Box::new(crate::ensemble::Ensemble::new(num(p, "seconds", 0.012), num(p, "highpass", 0.0), rate)))
                }
                "pump" => {
                    rest = [num(p, "amount", 0.7).clamp(0.0, 1.0), num(p, "length", 0.6).clamp(0.05, 1.0), 0.0];
                    Kind::Pump(Box::new(crate::pump::Pump::new(p, seconds_per_beat, rate)))
                }
                "beatshaper" => {
                    rest = [num(p, "amount", 1.0).clamp(0.0, 1.0), num(p, "smooth", 0.1).clamp(0.0, 1.0), num(p, "resonance", 0.2).clamp(0.0, 1.0)];
                    Kind::Shaper(Box::new(crate::shaper::Shaper::new(p, seconds_per_beat, rate)))
                }
                "talk" => {
                    rest = [num(p, "mouth", 0.0).clamp(0.0, 1.0), num(p, "tone", 0.0).clamp(-12.0, 12.0), num(p, "drive", 0.3).clamp(0.0, 1.0)];
                    Kind::Talk(Box::new(crate::talk::Talk::new(p, seconds_per_beat, rate)))
                }
                _ => return None,
            };
            ids.push(id);
            parts.push(Part { kind, rest, out: [[0.0; QUANTUM]; 2], ins: [[[0.0; QUANTUM]; 2]; 2], moved: [[0.0; QUANTUM]; 3], has_cable: [false; 3], stereo: false });
        }
        let find = |id: &str| ids.iter().position(|i| *i == id);
        let input = parts.iter().position(|p| matches!(p.kind, Kind::Input))?;
        let out_part = parts.iter().position(|p| matches!(p.kind, Kind::Output))?;
        let mut cables = Vec::new();
        for c in def.get("cables").and_then(Value::as_array).into_iter().flatten().take(48) {
            let (Some(from), Some(to)) = (c.get(0).and_then(Value::as_str), c.get(1).and_then(Value::as_str)) else { continue };
            let Some(from) = find(from) else { continue };
            let (to_id, port) = to.split_once('.').map_or((to, None), |(a, b)| (a, Some(b)));
            let Some(to) = find(to_id) else { continue };
            let end = match (&parts[to].kind, port) {
                (Kind::Input | Kind::Lfo { .. }, _) => continue,
                (Kind::Mix { .. }, Some("dry")) => End::Port(0),
                (Kind::Mix { .. }, Some("wet")) => End::Port(1),
                (Kind::Mix { .. }, _) => continue,
                (Kind::Match(_), Some("like")) => End::Port(1),
                (Kind::Match(_), Some(_)) => continue,
                (_, None) => End::Port(0),
                (Kind::Gain, Some("gain")) | (Kind::Delay { .. }, Some("time")) | (Kind::Pan { .. }, Some("pan")) | (Kind::Filter { .. } | Kind::Ladder(_), Some("cutoff")) => End::Param(0),
                (Kind::Filter { .. } | Kind::Ladder(_), Some("resonance")) => End::Param(1),
                (Kind::Filter { .. }, Some("gain")) => End::Param(2),
                _ => continue,
            };
            if let End::Param(i) = end {
                parts[to].has_cable[i] = true;
            }
            cables.push((from, to, end));
        }
        // The order: whatever has all it takes in worked out; when only loops are left, a delay in one goes first.
        let n = parts.len();
        let mut done = vec![false; n];
        let mut order = Vec::with_capacity(n);
        while order.len() < n {
            let ready = (0..n).find(|&p| !done[p] && cables.iter().all(|&(f, t, _)| t != p || done[f]));
            let next = match ready {
                Some(p) => p,
                None => {
                    let p = (0..n).find(|&p| !done[p] && matches!(parts[p].kind, Kind::Delay { .. }))?;
                    if let Kind::Delay { feedback, .. } = &mut parts[p].kind {
                        *feedback = true;
                    }
                    p
                }
            };
            done[next] = true;
            order.push(next);
        }
        // Feedback delays are read before anything else in a piece.
        order.sort_by_key(|&p| !matches!(parts[p].kind, Kind::Delay { feedback: true, .. }));
        // Which parts carry two channels: the input if the track does, a reverb, pan or compressor always, and whatever is
        // fed one.
        parts[input].stereo = stereo_in;
        for _ in 0..n {
            for &(f, t, end) in &cables {
                if matches!(end, End::Port(_)) && parts[f].stereo && !matches!(parts[t].kind, Kind::Lfo { .. }) {
                    parts[t].stereo = true;
                }
            }
            for p in &mut parts {
                // A compressor always sends two channels on, as browsers make it.
                if matches!(p.kind, Kind::Reverb(_) | Kind::Pan { .. } | Kind::Compressor(_) | Kind::Gate(_) | Kind::Limiter(_) | Kind::AutoPan(_) | Kind::Buss(_) | Kind::Echo(_) | Kind::Pump(_) | Kind::Shaper(_) | Kind::Talk(_) | Kind::Ensemble(_) | Kind::Ladder(_)) {
                    p.stereo = true;
                }
            }
        }
        for t in 0..n {
            let fed_stereo = cables.iter().any(|&(f, to, end)| to == t && matches!(end, End::Port(_)) && parts[f].stereo);
            if let Kind::Pan { stereo_in } = &mut parts[t].kind {
                *stereo_in = fed_stereo;
            }
        }
        let into_out = cables.iter().any(|&(_, t, _)| t == out_part);
        let late = cables
            .iter()
            .map(|&(from, to, _)| {
                if !matches!(parts[to].kind, Kind::Delay { feedback: true, .. }) {
                    return false;
                }
                // Whether `from` hears the delay: reachable from it along the cables.
                let mut seen = vec![false; n];
                let mut stack = vec![to];
                while let Some(at) = stack.pop() {
                    for &(f, t, _) in &cables {
                        if f == at && !seen[t] {
                            seen[t] = true;
                            stack.push(t);
                        }
                    }
                }
                seen[from]
            })
            .collect();
        let energy = vec![0.0; parts.len()];
        Some(Device { parts, cables, late, order, input, output: into_out.then_some(out_part), limit, key: 0, side: None, watched: false, energy, samples: 0, seconds_per_beat })
    }

    fn stereo_out(&self) -> bool {
        self.output.map_or(self.parts[self.input].stereo, |o| self.parts[o].stereo)
    }

    /// Runs `l` and `r` (at most `QUANTUM` long) through the device, in place.
    /// `key` is the keying track's level, sample by sample (empty when it isn't keyed).
    /// `clock` is the beat at its first sample and the beats a sample, while the song plays; `starts` the samples of the
    /// piece a note starts at, a bit each, where the track says.
    fn process(&mut self, l: &mut [f32], r: &mut [f32], rate: f64, key: &[f32], clock: Option<(f64, f64)>, starts: Option<u128>) {
        let n = l.len().min(r.len()).min(QUANTUM);
        let input = self.input;
        let pace = pace(clock, rate, self.seconds_per_beat);
        self.parts[input].out[0][..n].copy_from_slice(&l[..n]);
        self.parts[input].out[1][..n].copy_from_slice(&r[..n]);
        for step in 0..self.order.len() {
            let p = self.order[step];
            if p == input {
                continue;
            }
            let feedback_delay = matches!(self.parts[p].kind, Kind::Delay { feedback: true, .. });
            if feedback_delay {
                // Its time, moved by what was worked out last piece (it is read before anything else in this one).
                self.gather_settings(p, n);
            } else {
                self.gather(p, n);
            }
            self.run(p, n, rate, feedback_delay, key, clock, pace, starts);
        }
        // Feedback delays take what has come in now that the piece is made.
        for step in 0..self.order.len() {
            let p = self.order[step];
            if let Kind::Delay { feedback: true, .. } = self.parts[p].kind {
                self.feed_delay(p, n);
            }
        }
        if self.watched {
            // What leaves each part, mixed down to one channel as an analyser hears it.
            for (part, sum) in self.parts.iter().zip(&mut self.energy) {
                let [a, b] = &part.out;
                *sum += if part.stereo {
                    a[..n].iter().zip(&b[..n]).map(|(x, y)| f64::from((x + y) * 0.5).powi(2)).sum::<f64>()
                } else {
                    a[..n].iter().map(|x| f64::from(*x).powi(2)).sum::<f64>()
                };
            }
            self.samples += n;
        }
        let from = self.output.unwrap_or(input);
        for i in 0..n {
            let (a, b) = (self.parts[from].out[0][i], self.parts[from].out[1][i]);
            (l[i], r[i]) = if self.limit { (soft_limit(f64::from(a)) as f32, soft_limit(f64::from(b)) as f32) } else { (a, b) };
        }
    }

    /// Adds up what comes into part `p` down its cables: sound to its inputs, movement to its settings.
    fn gather(&mut self, p: usize, n: usize) {
        self.gather_into(p, n, true);
    }

    /// Adds up only the movement coming into part `p`'s settings.
    fn gather_settings(&mut self, p: usize, n: usize) {
        self.gather_into(p, n, false);
    }

    fn gather_into(&mut self, p: usize, n: usize, sound: bool) {
        let part = &mut self.parts[p];
        if sound {
            for port in &mut part.ins {
                for ch in port.iter_mut() {
                    ch[..n].fill(0.0);
                }
            }
        }
        for (i, moved) in part.moved.iter_mut().enumerate() {
            moved[..n].fill(part.rest[i] as f32);
        }
        for c in 0..self.cables.len() {
            let (from, to, end) = self.cables[c];
            if to != p || (!sound && matches!(end, End::Port(_))) {
                continue;
            }
            let (src_l, src_r) = (self.parts[from].out[0], self.parts[from].out[1]);
            let part = &mut self.parts[p];
            match end {
                End::Port(port) => {
                    for i in 0..n {
                        part.ins[port][0][i] += src_l[i];
                        part.ins[port][1][i] += src_r[i];
                    }
                }
                // A setting hears its cable mixed down to one channel.
                End::Param(k) => {
                    for i in 0..n {
                        part.moved[k][i] += (src_l[i] + src_r[i]) * 0.5;
                    }
                }
            }
        }
    }

    /// Feeds a delay in a loop what came in during this piece: what comes straight in now, what comes round the loop
    /// a piece (128 samples) later, as Web Audio hears it.
    fn feed_delay(&mut self, p: usize, n: usize) {
        let mut straight = [[0.0f32; QUANTUM]; 2];
        let mut round = [[0.0f32; QUANTUM]; 2];
        for (c, &(from, to, end)) in self.cables.iter().enumerate() {
            if to != p || !matches!(end, End::Port(_)) {
                continue;
            }
            let into = if self.late[c] { &mut round } else { &mut straight };
            for (sums, xs) in into.iter_mut().zip(&self.parts[from].out) {
                for (sum, x) in sums[..n].iter_mut().zip(&xs[..n]) {
                    *sum += x;
                }
            }
        }
        if let Kind::Delay { ring, at, .. } = &mut self.parts[p].kind {
            let len = ring.len();
            for i in 0..n {
                let now = &mut ring[(*at + i) % len];
                *now = (now.0 + straight[0][i], now.1 + straight[1][i]);
                ring[(*at + i + QUANTUM) % len] = (round[0][i], round[1][i]);
            }
            *at = (*at + n) % len;
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn run(&mut self, p: usize, n: usize, rate: f64, feedback_delay: bool, key: &[f32], clock: Option<(f64, f64)>, pace: f64, starts: Option<u128>) {
        let part = &mut self.parts[p];
        let Part { kind, ins, out, moved, has_cable, rest, .. } = part;
        let param = |k: usize, i: usize| if has_cable[k] { f64::from(moved[k][i]) } else { rest[k] };
        match kind {
            Kind::Input => {}
            Kind::Output => {
                out[0][..n].copy_from_slice(&ins[0][0][..n]);
                out[1][..n].copy_from_slice(&ins[0][1][..n]);
            }
            Kind::Gain => {
                for i in 0..n {
                    let g = param(0, i) as f32;
                    out[0][i] = ins[0][0][i] * g;
                    out[1][i] = ins[0][1][i] * g;
                }
            }
            Kind::Ladder(ladder) => {
                let [l, r] = out;
                ladder.process([&ins[0][0][..n], &ins[0][1][..n]], [&mut l[..n], &mut r[..n]], |i| param(0, i), param(1, 0), param(2, 0), rate);
            }
            Kind::Filter { kind, state, cached } => {
                let moving = has_cable.iter().any(|c| *c);
                for i in 0..n {
                    let settings = [param(0, i).clamp(0.0, rate / 2.0), param(1, i), param(2, i)];
                    let c = match cached {
                        Some((was, c)) if !moving && *was == settings => *c,
                        _ => {
                            let c = biquad(*kind, settings[0], settings[1], settings[2], rate);
                            *cached = Some((settings, c));
                            c
                        }
                    };
                    for ch in 0..2 {
                        let [x1, x2, y1, y2] = &mut state[ch];
                        let x = f64::from(ins[0][ch][i]);
                        let y = c[0] * x + c[1] * *x1 + c[2] * *x2 - c[3] * *y1 - c[4] * *y2;
                        // A decaying tail is let go once it is far below hearing, so it never reaches denormal values.
                        let y = if y.abs() < 1e-20 { 0.0 } else { y };
                        (*x2, *x1, *y2, *y1) = (*x1, x, *y1, y);
                        out[ch][i] = y as f32;
                    }
                }
            }
            Kind::Delay { ring, at, feedback, synced } => {
                let len = ring.len();
                let least = if *feedback { QUANTUM as f64 } else { 0.0 };
                // A time in beats lasts as long as those beats take at the tempo now.
                let pace = if *synced { pace } else { 1.0 };
                for i in 0..n {
                    if !*feedback {
                        ring[(*at + i) % len] = (ins[0][0][i], ins[0][1][i]);
                    }
                    let back = ((param(0, i) * pace).clamp(0.0, MAX_DELAY) * rate).max(least);
                    let whole = back.floor();
                    let frac = (back - whole) as f32;
                    let now = *at + i + len;
                    let a = ring[(now - whole as usize) % len];
                    let b = ring[(now - whole as usize - 1) % len];
                    out[0][i] = a.0 + (b.0 - a.0) * frac;
                    out[1][i] = a.1 + (b.1 - a.1) * frac;
                }
                if !feedback_delay {
                    *at = (*at + n) % len;
                }
            }
            Kind::Lfo { rate: hz, wave, phase } => {
                let [left, right] = out;
                for (l, r) in left[..n].iter_mut().zip(right[..n].iter_mut()) {
                    let p = *phase;
                    let y = match wave {
                        Wave::Sine => (TAU * p).sin(),
                        Wave::Square => if p < 0.5 { 1.0 } else { -1.0 },
                        Wave::Saw => if p < 0.5 { 2.0 * p } else { 2.0 * p - 2.0 },
                        Wave::Triangle => if p < 0.25 { 4.0 * p } else if p < 0.75 { 2.0 - 4.0 * p } else { 4.0 * p - 4.0 },
                    } * rest[0];
                    *phase = (p + *hz / rate).fract();
                    *l = y as f32;
                    *r = y as f32;
                }
            }
            Kind::Drive { amount } => {
                for ch in 0..2 {
                    for i in 0..n {
                        out[ch][i] = shape(f64::from(ins[0][ch][i]), *amount) as f32;
                    }
                }
            }
            Kind::Gate(g) => {
                for i in 0..n {
                    let (a, b) = g.process(ins[0][0][i], ins[0][1][i], key.get(i).copied().unwrap_or(0.0));
                    out[0][i] = a;
                    out[1][i] = b;
                }
            }
            Kind::Limiter(lim) => {
                for i in 0..n {
                    let (a, b) = lim.process(ins[0][0][i], ins[0][1][i]);
                    out[0][i] = a;
                    out[1][i] = b;
                }
            }
            Kind::Compressor(c) => {
                for i in 0..n {
                    let (a, b) = c.process(ins[0][0][i], ins[0][1][i], key.get(i).copied().unwrap_or(0.0));
                    out[0][i] = a;
                    out[1][i] = b;
                }
            }
            Kind::Reverb(conv) => {
                let [cl, cr] = conv.as_mut();
                for i in 0..n {
                    out[0][i] = cl.process(ins[0][0][i]);
                    out[1][i] = cr.process(ins[0][1][i]);
                }
            }
            Kind::Pan { stereo_in } => {
                for i in 0..n {
                    let (a, b) = pan(f64::from(ins[0][0][i]), f64::from(ins[0][1][i]), param(0, i), *stereo_in);
                    out[0][i] = a as f32;
                    out[1][i] = b as f32;
                }
            }
            Kind::Repeat(repeat) => {
                for i in 0..n {
                    // In sixteenths.
                    let at = clock.map(|(beat, per)| ((beat + i as f64 * per) * 4.0, per * 4.0));
                    let (a, b) = repeat.process((ins[0][0][i], ins[0][1][i]), at, [param(0, i), param(1, i), param(2, i)]);
                    out[0][i] = a;
                    out[1][i] = b;
                }
            }
            Kind::AutoPan(auto) => {
                for i in 0..n {
                    let at = clock.map(|(beat, per)| (beat + i as f64 * per, per));
                    let (a, b) = auto.process((ins[0][0][i], ins[0][1][i]), at, [param(0, i), param(1, i), param(2, i)], rate);
                    out[0][i] = a;
                    out[1][i] = b;
                }
            }
            Kind::Ensemble(ensemble) => {
                for i in 0..n {
                    (out[0][i], out[1][i]) = ensemble.process((ins[0][0][i], ins[0][1][i]), [param(0, i), param(1, i)], rate);
                }
            }
            Kind::Pump(pump) => {
                for i in 0..n {
                    let at = clock.map(|(beat, per)| (beat + i as f64 * per, per));
                    (out[0][i], out[1][i]) = pump.process((ins[0][0][i], ins[0][1][i]), at, key.get(i).copied().unwrap_or(0.0), [param(0, i), param(1, i)], rate);
                }
            }
            Kind::Shaper(shaper) => {
                for i in 0..n {
                    let at = clock.map(|(beat, per)| (beat + i as f64 * per, per));
                    (out[0][i], out[1][i]) = shaper.process((ins[0][0][i], ins[0][1][i]), at, key.get(i).copied().unwrap_or(0.0), [param(0, i), param(1, i), param(2, i)], rate);
                }
            }
            Kind::Talk(talk) => {
                for i in 0..n {
                    let at = clock.map(|(beat, per)| (beat + i as f64 * per, per));
                    let starts = starts.map(|s| s >> i & 1 == 1);
                    (out[0][i], out[1][i]) = talk.process((ins[0][0][i], ins[0][1][i]), at, starts, key.get(i).copied().unwrap_or(0.0), [param(0, i), param(1, i), param(2, i)], rate);
                }
            }
            Kind::Echo(echo) => {
                echo.set_pace(pace);
                for i in 0..n {
                    let (a, b) = echo.process((ins[0][0][i], ins[0][1][i]), [param(0, i), param(1, i), param(2, i)], rate);
                    out[0][i] = a;
                    out[1][i] = b;
                }
            }
            Kind::Buss(buss) => {
                for i in 0..n {
                    let (a, b) = buss.process((ins[0][0][i], ins[0][1][i]), [param(0, i), param(1, i), param(2, i)]);
                    out[0][i] = a;
                    out[1][i] = b;
                }
            }
            Kind::Match(level) => {
                let ease = 1.0 - (-1.0 / (0.3 * rate)).exp();
                for i in 0..n {
                    let (a, b) = level.next((ins[0][0][i], ins[0][1][i]), (ins[1][0][i], ins[1][1][i]), ease);
                    out[0][i] = a;
                    out[1][i] = b;
                }
            }
            Kind::Mix { amount } => {
                // A crossfade: all dry at 0, all wet at 1 (as Live's Dry/Wet).
                let (dry, wet) = ((1.0 - *amount) as f32, *amount as f32);
                for ch in 0..2 {
                    for i in 0..n {
                        out[ch][i] = ins[0][ch][i] * dry + ins[1][ch][i] * wet;
                    }
                }
            }
        }
    }
}

/// The device a built-in effect is (song-format.ts `builtinDevice`).
fn builtin(e: &Value) -> Option<Value> {
    let n = |k: &str, d: f64| num(e, k, d);
    let part = |id: &str, kind: &str, settings: Value| {
        let mut p = settings;
        p["id"] = Value::from(id);
        p["kind"] = Value::from(kind);
        p
    };
    let (parts, cables): (Vec<Value>, Vec<[&str; 2]>) = match e.get("kind")?.as_str()? {
        "eq" => (
            vec![
                part("in", "input", serde_json::json!({})),
                part("low", "filter", serde_json::json!({ "type": "lowshelf", "cutoff": n("lowFreq", 120.0), "gain": n("low", 0.0), "resonance": 0.7 })),
                part("mid", "filter", serde_json::json!({ "type": "peaking", "cutoff": n("midFreq", 1000.0), "resonance": n("midQ", 1.0), "gain": n("mid", 0.0) })),
                part("high", "filter", serde_json::json!({ "type": "highshelf", "cutoff": n("highFreq", 6000.0), "gain": n("high", 0.0), "resonance": 0.7 })),
                part("out", "output", serde_json::json!({})),
            ],
            vec![["in", "low"], ["low", "mid"], ["mid", "high"], ["high", "out"]],
        ),
        "compressor" => (
            vec![
                part("in", "input", serde_json::json!({})),
                part("comp", "compressor", serde_json::json!({ "threshold": n("threshold", -18.0), "ratio": n("ratio", 4.0), "attack": n("attack", 0.01), "release": n("release", 0.2), "knee": 6 })),
                part("makeup", "gain", serde_json::json!({ "gain": 10f64.powf(n("makeup", 0.0) / 20.0) })),
                part("out", "output", serde_json::json!({})),
            ],
            vec![["in", "comp"], ["comp", "makeup"], ["makeup", "out"]],
        ),
        "delay" => (
            vec![
                part("in", "input", serde_json::json!({})),
                part("echo", "delay", serde_json::json!({ "time": n("time", 0.75) })),
                part("back", "gain", serde_json::json!({ "gain": n("feedback", 0.35) })),
                part("mix", "mix", serde_json::json!({ "amount": n("mix", 0.25) })),
                part("out", "output", serde_json::json!({})),
            ],
            vec![["in", "mix.dry"], ["in", "echo"], ["echo", "back"], ["back", "echo"], ["echo", "mix.wet"], ["mix", "out"]],
        ),
        "reverb" => (
            vec![
                part("in", "input", serde_json::json!({})),
                part("room", "reverb", serde_json::json!({ "size": n("size", 2.0), "damp": n("damp", 0.4) })),
                part("mix", "mix", serde_json::json!({ "amount": n("mix", 0.25) })),
                part("out", "output", serde_json::json!({})),
            ],
            vec![["in", "mix.dry"], ["in", "room"], ["room", "mix.wet"], ["mix", "out"]],
        ),
        // After Live 12's Gate, Limiter, Saturator, Auto Filter, Chorus and Phaser, as parts.
        "gate" => (
            vec![
                part("in", "input", serde_json::json!({})),
                part("gate", "gate", serde_json::json!({ "threshold": n("threshold", -40.0), "return": n("return", 3.0), "attack": n("attack", 0.001), "hold": n("hold", 0.01), "release": n("release", 0.1), "floor": n("floor", -90.0) })),
                part("out", "output", serde_json::json!({})),
            ],
            vec![["in", "gate"], ["gate", "out"]],
        ),
        "limiter" => (
            vec![
                part("in", "input", serde_json::json!({})),
                part("gain", "gain", serde_json::json!({ "gain": 10f64.powf(n("gain", 0.0) / 20.0) })),
                part("limit", "limiter", serde_json::json!({ "ceiling": n("ceiling", -0.3), "release": n("release", 0.05), "truePeak": e.get("truePeak"), "softClip": e.get("softClip") })),
                part("out", "output", serde_json::json!({})),
            ],
            vec![["in", "gain"], ["gain", "limit"], ["limit", "out"]],
        ),
        "saturator" if e.get("keepLevel").and_then(Value::as_bool) == Some(true) => (
            vec![
                part("in", "input", serde_json::json!({})),
                part("drive", "gain", serde_json::json!({ "gain": 10f64.powf(n("drive", 6.0) / 20.0) })),
                part("shape", "drive", serde_json::json!({ "amount": n("shape", 0.0) })),
                part("level", "match", serde_json::json!({})),
                part("output", "gain", serde_json::json!({ "gain": 10f64.powf(n("output", 0.0) / 20.0) })),
                part("mix", "mix", serde_json::json!({ "amount": n("mix", 1.0) })),
                part("out", "output", serde_json::json!({})),
            ],
            vec![["in", "mix.dry"], ["in", "drive"], ["drive", "shape"], ["shape", "level"], ["in", "level.like"], ["level", "output"], ["output", "mix.wet"], ["mix", "out"]],
        ),
        "saturator" => (
            vec![
                part("in", "input", serde_json::json!({})),
                part("drive", "gain", serde_json::json!({ "gain": 10f64.powf(n("drive", 6.0) / 20.0) })),
                part("shape", "drive", serde_json::json!({ "amount": n("shape", 0.0) })),
                part("output", "gain", serde_json::json!({ "gain": 10f64.powf(n("output", 0.0) / 20.0) })),
                part("mix", "mix", serde_json::json!({ "amount": n("mix", 1.0) })),
                part("out", "output", serde_json::json!({})),
            ],
            vec![["in", "mix.dry"], ["in", "drive"], ["drive", "shape"], ["shape", "output"], ["output", "mix.wet"], ["mix", "out"]],
        ),
        "autofilter" => (
            vec![
                part("in", "input", serde_json::json!({})),
                part("f", if e.get("circuit").and_then(Value::as_str) == Some("warm") { "ladder" } else { "filter" }, serde_json::json!({ "drive": n("drive", 0.0), "type": e.get("filter").and_then(Value::as_str).unwrap_or("lowpass"), "cutoff": n("cutoff", 1000.0), "resonance": n("resonance", 3.0), "gain": 0 })),
                part("lfo", "lfo", serde_json::json!({ "rate": n("rate", 1.0), "depth": n("depth", 0.0), "shape": e.get("shape").and_then(Value::as_str).unwrap_or("sine") })),
                part("out", "output", serde_json::json!({})),
            ],
            vec![["in", "f"], ["lfo", "f.cutoff"], ["f", "out"]],
        ),
        // Live 12's Chorus-Ensemble (29.8) in its Chorus and Vibrato modes: a delayed voice whose time an LFO moves,
        // with an optional high-pass on it and feedback (inverted with `invert`); Vibrato plays the voice alone.
        // Its Ensemble: the part has the other modes' LFO's name, so automation of Rate and Amount finds it.
        "chorus" if e.get("mode").and_then(Value::as_str) == Some("ensemble") => (
            vec![
                part("in", "input", serde_json::json!({})),
                part("lfo", "ensemble", serde_json::json!({ "seconds": n("delay", 0.012), "rate": n("rate", 0.8), "depth": n("depth", 0.003), "highpass": n("highpass", 0.0) })),
                part("mix", "mix", serde_json::json!({ "amount": n("mix", 0.5) })),
                part("out", "output", serde_json::json!({})),
            ],
            vec![["in", "mix.dry"], ["in", "lfo"], ["lfo", "mix.wet"], ["mix", "out"]],
        ),
        "chorus" => {
            let vibrato = e.get("mode").and_then(Value::as_str) == Some("vibrato");
            let highpass = n("highpass", 0.0).clamp(0.0, 2000.0);
            let feedback = n("feedback", 0.0).clamp(0.0, 0.95) * if e.get("invert").and_then(Value::as_bool) == Some(true) { -1.0 } else { 1.0 };
            let mut parts = vec![
                part("in", "input", serde_json::json!({})),
                part("voice", "delay", serde_json::json!({ "seconds": n("delay", if vibrato { 0.005 } else { 0.012 }) })),
                part("lfo", "lfo", serde_json::json!({ "rate": n("rate", if vibrato { 5.0 } else { 0.8 }), "depth": n("depth", if vibrato { 0.002 } else { 0.003 }) })),
                part("mix", "mix", serde_json::json!({ "amount": if vibrato { 1.0 } else { n("mix", 0.5) } })),
                part("out", "output", serde_json::json!({})),
            ];
            let mut cables = vec![["lfo", "voice.time"], ["voice", "mix.wet"], ["mix", "out"]];
            if !vibrato {
                cables.push(["in", "mix.dry"]);
            }
            if highpass >= 20.0 {
                parts.push(part("hp", "filter", serde_json::json!({ "type": "highpass", "cutoff": highpass, "resonance": 0.7, "gain": 0 })));
                cables.extend([["in", "hp"], ["hp", "voice"]]);
            } else {
                cables.push(["in", "voice"]);
            }
            if feedback != 0.0 && !vibrato {
                parts.push(part("back", "gain", serde_json::json!({ "gain": feedback })));
                cables.extend([["voice", "back"], ["back", "voice"]]);
            }
            (parts, cables)
        }
        "phaser" => {
            let stage = |id: &str| part(id, "filter", serde_json::json!({ "type": "allpass", "cutoff": n("center", 800.0), "resonance": 0.7, "gain": 0 }));
            (
                vec![
                    part("in", "input", serde_json::json!({})),
                    stage("a1"),
                    stage("a2"),
                    stage("a3"),
                    stage("a4"),
                    part("lfo", "lfo", serde_json::json!({ "rate": n("rate", 0.5), "depth": n("depth", 600.0) })),
                    part("mix", "mix", serde_json::json!({ "amount": n("mix", 0.5) })),
                    part("out", "output", serde_json::json!({})),
                ],
                vec![["in", "mix.dry"], ["in", "a1"], ["a1", "a2"], ["a2", "a3"], ["a3", "a4"], ["a4", "mix.wet"], ["lfo", "a1.cutoff"], ["lfo", "a2.cutoff"], ["lfo", "a3.cutoff"], ["lfo", "a4.cutoff"], ["mix", "out"]],
            )
        }
        // Live 12's Beat Repeat (29.5): interval, offset, gate and grid in sixteenths; chance and decay 0 to 1; volume in dB.
        "beatrepeat" => (
            vec![
                part("in", "input", serde_json::json!({})),
                part("repeat", "repeat", serde_json::json!({ "interval": n("interval", 16.0), "offset": n("offset", 0.0), "chance": n("chance", 1.0), "gate": n("gate", 8.0), "grid": n("grid", 2.0), "decay": n("decay", 0.0), "volume": 10f64.powf(n("volume", 0.0) / 20.0), "mix": e.get("mix").and_then(Value::as_str).unwrap_or("mix") })),
                part("out", "output", serde_json::json!({})),
            ],
            vec![["in", "repeat"], ["repeat", "out"]],
        ),
        // Live 12's Auto Pan-Tremolo (29.3): mode, wave, rate (Hz) or sync (a cycle in sixteenths) with its offset
        // (degrees), phase (degrees) or spin (0 to 1), invert, harmonic and vintage; amount 0 to 1 and shape -1 to 1.
        // The part takes the effect's settings as they are.
        "autopan" => {
            let settings = e.clone();
            (
                vec![part("in", "input", serde_json::json!({})), part("pan", "autopan", settings), part("out", "output", serde_json::json!({}))],
                vec![["in", "pan"], ["pan", "out"]],
            )
        }
        // Ours: the ducking a kick's sidechain makes, by itself (pump.rs). The part takes the effect's settings as they are.
        "pump" => (
            vec![part("in", "input", serde_json::json!({})), part("pump", "pump", e.clone()), part("out", "output", serde_json::json!({}))],
            vec![["in", "pump"], ["pump", "out"]],
        ),
        // Ours: curves over the beat (shaper.rs).
        "beatshaper" => (
            vec![part("in", "input", serde_json::json!({})), part("shaper", "beatshaper", e.clone()), part("out", "output", serde_json::json!({}))],
            vec![["in", "shaper"], ["shaper", "out"]],
        ),
        // Ours: vowels, or another track's voice, on a synth (talk.rs), then Dry/Wet.
        "talkbox" => (
            vec![part("in", "input", serde_json::json!({})), part("talk", "talk", e.clone()), part("mix", "mix", serde_json::json!({ "amount": n("mix", 1.0) })), part("out", "output", serde_json::json!({}))],
            vec![["in", "mix.dry"], ["in", "talk"], ["talk", "mix.wet"], ["mix", "out"]],
        ),
        // Live 12's Echo (29.14): Input, the echoes, Output, then Dry/Wet with what came in.
        "echo" => {
            let mut settings = e.clone();
            if let Some(o) = settings.as_object_mut() {
                o.remove("id");
                o.remove("kind");
            }
            (
                vec![
                    part("in", "input", serde_json::json!({})),
                    part("input", "gain", serde_json::json!({ "gain": 10f64.powf(n("input", 0.0).clamp(-24.0, 12.0) / 20.0) })),
                    part("echo", "echo", settings),
                    part("output", "gain", serde_json::json!({ "gain": 10f64.powf(n("output", 0.0) / 20.0) })),
                    part("mix", "mix", serde_json::json!({ "amount": n("mix", 0.5) })),
                    part("out", "output", serde_json::json!({})),
                ],
                vec![["in", "mix.dry"], ["in", "input"], ["input", "echo"], ["echo", "output"], ["output", "mix.wet"], ["mix", "out"]],
            )
        }
        // Live 12's Drum Buss (29.12): Trim, the drum processing, Output, then Dry/Wet with what came in.
        "drumbuss" => {
            let mut settings = e.clone();
            if let Some(o) = settings.as_object_mut() {
                o.remove("id");
                o.remove("kind");
            }
            (
                vec![
                    part("in", "input", serde_json::json!({})),
                    part("trim", "gain", serde_json::json!({ "gain": 10f64.powf(n("trim", 0.0).clamp(-24.0, 0.0) / 20.0) })),
                    part("buss", "buss", settings),
                    part("output", "gain", serde_json::json!({ "gain": 10f64.powf(n("output", 0.0) / 20.0) })),
                    part("mix", "mix", serde_json::json!({ "amount": n("mix", 1.0) })),
                    part("out", "output", serde_json::json!({})),
                ],
                vec![["in", "mix.dry"], ["in", "trim"], ["trim", "buss"], ["buss", "output"], ["output", "mix.wet"], ["mix", "out"]],
            )
        }
        _ => return None,
    };
    Some(serde_json::json!({ "parts": parts, "cables": cables }))
}

/// A track whose sound an effect follows (its sidechain): by id, heard after its volume and effects, or `before` them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Source {
    pub track: String,
    pub before: bool,
}

/// How many pieces ahead a chain keeps where notes start: a whole block of the renderer's.
const STARTS: usize = crate::render::MAX_BLOCK.div_ceil(QUANTUM) + 1;

/// The first `n` samples' note starts (a bit each, `n` up to a piece), and moves the rest up.
fn take(starts: &mut [u128; STARTS], n: usize) -> u128 {
    let now = starts[0] & (u128::MAX >> (QUANTUM - n));
    if n >= QUANTUM {
        starts.rotate_left(1);
        starts[STARTS - 1] = 0;
    } else {
        for i in 0..STARTS {
            let next = starts.get(i + 1).copied().unwrap_or(0);
            starts[i] = starts[i] >> n | next << (QUANTUM - n);
        }
    }
    now
}

/// A track's effects in order, the ones switched off left out.
pub struct Chain {
    devices: Vec<Device>,
    stereo_out: bool,
    /// The tracks keying its effects, each once.
    sources: Vec<Source>,
    /// Its stacks, its plug-ins, and the order its devices, stacks and plug-ins run in.
    stacks: Vec<Stack>,
    plugins: Vec<crate::plugin::Unit>,
    order: Vec<Unit>,
    /// While the song plays, the beat at the next block's first sample and the beats a sample ([`Chain::set_clock`]).
    clock: Option<(f64, f64)>,
    /// Where its track's notes start from here on, a bit a sample, once it has been told of one ([`Chain::note`]).
    starts: Option<[u128; STARTS]>,
    /// While its track's devices are shown (Live 12 manual, 23.2: meters between devices): the loudest sample coming
    /// in, then after each of its devices and stacks in order, since last read ([`Chain::taps`]).
    metered: bool,
    taps: Vec<f32>,
}

/// A device or a stack of a chain, by its place in the chain's list of them.
#[derive(Clone, Copy)]
enum Unit {
    Device(usize),
    Stack(usize),
    Plugin(usize),
}

/// The most chains and macros a stack has, as Live's racks (16 macros in Live 12).
const MAX_STACK: usize = 16;

/// A stack of effects (Live 12's Audio Effect Rack): chains side by side, each hearing what comes in, through its own
/// effects, volume and pan, added together; and macros, each moving settings in the chains between their own ends.
struct Stack {
    key: u64,
    chains: Vec<StackChain>,
    macros: Vec<Macro>,
    dry: [[f32; QUANTUM]; 2],
    wet: [[f32; QUANTUM]; 2],
    sum: [[f32; QUANTUM]; 2],
}

struct StackChain {
    chain: Option<Chain>,
    /// What its chain was made from, to find settings in.
    fx: Vec<Value>,
    volume: f64,
    pan: f64,
    muted: bool,
}

struct Macro {
    value: f64,
    /// Each setting it moves (in a chain, by its place): from `min` with the macro at 0 to `max` at 1.
    maps: Vec<(usize, Aim, f64, f64)>,
}

impl Stack {
    fn new(e: &Value, rate: u32, seconds_per_beat: f64, stereo_in: bool) -> Stack {
        let chains: Vec<StackChain> = e
            .get("chains")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .take(MAX_STACK)
            .map(|c| {
                let fx: Vec<Value> = c.get("fx").and_then(Value::as_array).cloned().unwrap_or_default();
                StackChain {
                    chain: Chain::build(&fx, rate, seconds_per_beat, stereo_in, true),
                    fx,
                    volume: num(c, "volume", 1.0).max(0.0),
                    pan: num(c, "pan", 0.0).clamp(-1.0, 1.0),
                    muted: c.get("muted").and_then(Value::as_bool) == Some(true),
                }
            })
            .collect();
        let macros = e
            .get("macros")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .take(MAX_STACK)
            .map(|m| Macro {
                value: num(m, "value", 0.0).clamp(0.0, 1.0),
                maps: m
                    .get("maps")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter_map(|map| {
                        let (id, setting) = map.get("target")?.as_str()?.strip_prefix("fx:")?.split_once(':')?;
                        let (c, aim) = chains.iter().enumerate().find_map(|(c, sc)| Some((c, sc.chain.as_ref()?.aim(&sc.fx, id, setting, seconds_per_beat)?)))?;
                        Some((c, aim, num(map, "min", 0.0), num(map, "max", 1.0)))
                    })
                    .collect(),
            })
            .collect();
        let mut stack = Stack { key: fx_key(e.get("id").and_then(Value::as_str).unwrap_or_default()), chains, macros, dry: [[0.0; QUANTUM]; 2], wet: [[0.0; QUANTUM]; 2], sum: [[0.0; QUANTUM]; 2] };
        for k in 0..stack.macros.len() {
            stack.set_macro(k, stack.macros[k].value);
        }
        stack
    }

    /// Puts macro `k` at `value` (0 to 1), and the settings it moves with it.
    fn set_macro(&mut self, k: usize, value: f64) {
        let Some(m) = self.macros.get_mut(k) else { return };
        m.value = value.clamp(0.0, 1.0);
        for &(c, aim, min, max) in &m.maps {
            if let Some(chain) = self.chains.get_mut(c).and_then(|c| c.chain.as_mut()) {
                chain.set(aim, min + m.value * (max - min));
            }
        }
    }

    /// Runs `l` and `r` (at most `QUANTUM` long) through each chain and adds them up, in place.
    fn process(&mut self, l: &mut [f32], r: &mut [f32], rate: f64, clock: Option<(f64, f64)>) {
        let n = l.len().min(r.len()).min(QUANTUM);
        let Stack { chains, dry, wet, sum, .. } = self;
        dry[0][..n].copy_from_slice(&l[..n]);
        dry[1][..n].copy_from_slice(&r[..n]);
        sum[0][..n].fill(0.0);
        sum[1][..n].fill(0.0);
        for c in chains.iter_mut().filter(|c| !c.muted) {
            let [wl, wr] = wet;
            wl[..n].copy_from_slice(&dry[0][..n]);
            wr[..n].copy_from_slice(&dry[1][..n]);
            if let Some(chain) = &mut c.chain {
                chain.clock = clock;
                chain.process(&mut wl[..n], &mut wr[..n], rate);
            }
            for i in 0..n {
                let (a, b) = (f64::from(wl[i]) * c.volume, f64::from(wr[i]) * c.volume);
                let (a, b) = balance(a, b, c.pan);
                sum[0][i] += a as f32;
                sum[1][i] += b as f32;
            }
        }
        l[..n].copy_from_slice(&sum[0][..n]);
        r[..n].copy_from_slice(&sum[1][..n]);
    }
}

impl Chain {
    /// The chain for a track's `fx` list, or None when there is nothing to run. `stereo_in` says whether the track's
    /// sound comes in with two channels (a drum panned on its pad).
    #[must_use]
    pub fn new(fx: &[Value], rate: u32, seconds_per_beat: f64, stereo_in: bool) -> Option<Chain> {
        Chain::build(fx, rate, seconds_per_beat, stereo_in, false)
    }

    /// As [`Chain::new`]; a chain inside a stack (`nested`) holds no stacks of its own.
    fn build(fx: &[Value], sample_rate: u32, seconds_per_beat: f64, stereo_in: bool, nested: bool) -> Option<Chain> {
        let rate = f64::from(sample_rate);
        let mut stacks = Vec::new();
        let mut order = Vec::new();
        let mut seed = 0x2545_F491u32;
        let mut stereo = stereo_in;
        let mut devices = Vec::new();
        let mut sources: Vec<Source> = Vec::new();
        let mut plugins = Vec::new();
        for e in fx.iter().take(16) {
            if e.get("on").and_then(Value::as_bool) == Some(false) {
                continue;
            }
            // A plug-in effect, when its plug-in is running here; otherwise the sound passes straight on.
            if e.get("kind").and_then(Value::as_str) == Some("plugin") {
                if let Some(unit) = crate::plugin::Unit::new(e, fx_key(e.get("id").and_then(Value::as_str).unwrap_or_default())) {
                    order.push(Unit::Plugin(plugins.len()));
                    plugins.push(unit);
                    stereo = true;
                }
                continue;
            }
            if e.get("kind").and_then(Value::as_str) == Some("stack") {
                if !nested {
                    order.push(Unit::Stack(stacks.len()));
                    stacks.push(Stack::new(e, sample_rate, seconds_per_beat, stereo));
                    stereo = true;
                }
                continue;
            }
            let device = match e.get("kind").and_then(Value::as_str) {
                Some("device") => e.get("device").and_then(|d| Device::new(d, rate, seconds_per_beat, true, stereo, &mut seed)),
                _ => builtin(e).and_then(|d| Device::new(&d, rate, seconds_per_beat, false, stereo, &mut seed)),
            };
            if let Some(mut d) = device {
                d.key = fx_key(e.get("id").and_then(Value::as_str).unwrap_or_default());
                // A sidechain from another track (29.9.1) keys every compressor in the effect.
                let side = e.get("sidechain").filter(|s| s.is_object());
                if let Some(track) = side.and_then(|s| s.get("track")).and_then(Value::as_str).filter(|t| !t.is_empty()) {
                    let side = side.unwrap_or(&Value::Null);
                    let (gain, mix) = (num(side, "gain", 0.0), num(side, "mix", 1.0));
                    let mut keyed = false;
                    // Before that track's volume and effects, when asked; Pump, Beat Shaper and Talk Box always hear it there.
                    let mut before = side.get("pre").and_then(Value::as_bool) == Some(true);
                    for part in &mut d.parts {
                        match &mut part.kind {
                            Kind::Compressor(c) => c.key(gain, mix),
                            Kind::Gate(g) => g.key(gain, mix),
                            Kind::Pump(p) => {
                                p.follow();
                                before = true;
                            }
                            Kind::Shaper(s) => {
                                s.follow(rate);
                                before = true;
                            }
                            Kind::Talk(t) => {
                                t.follow(rate);
                                before = true;
                            }
                            _ => continue,
                        }
                        keyed = true;
                    }
                    if keyed {
                        d.side = Some(sources.iter().position(|s| s.track == track && s.before == before).unwrap_or_else(|| {
                            sources.push(Source { track: track.to_owned(), before });
                            sources.len() - 1
                        }));
                    }
                }
                // The sidechain EQ, with or without another track: only its band of what triggers them counts.
                if let Some(eq) = side.and_then(|s| s.get("eq")).filter(|q| q.is_object() && q.get("on").and_then(Value::as_bool) != Some(false)) {
                    let c = biquad(filter_type(eq), num(eq, "freq", 100.0), num(eq, "q", 0.7), num(eq, "gain", 0.0), rate);
                    for part in &mut d.parts {
                        match &mut part.kind {
                            // Its automatic makeup is off, as with a key: what it hears is no longer what it turns down.
                            Kind::Compressor(k) => {
                                k.trigger.eq = Some((c, [0.0; 2]));
                                k.makeup = 1.0;
                            }
                            Kind::Gate(k) => k.trigger.eq = Some((c, [0.0; 2])),
                            _ => {}
                        }
                    }
                }
                stereo = d.stereo_out();
                order.push(Unit::Device(devices.len()));
                devices.push(d);
            }
        }
        let taps = vec![0.0; order.len() + 1];
        (!order.is_empty()).then_some(Chain { devices, stereo_out: stereo, sources, stacks, plugins, order, clock: None, starts: None, metered: false, taps })
    }

    /// Whether what comes out has two channels (so the track's pan moves it as a stereo sound).
    #[must_use]
    pub fn stereo_out(&self) -> bool {
        self.stereo_out
    }

    /// Listens to the parts of the effect whose [`fx_key`] is `key` (and to no others), or to none.
    pub fn watch(&mut self, key: Option<u64>) {
        for d in &mut self.devices {
            let on = key == Some(d.key);
            if d.watched != on {
                d.watched = on;
                d.energy.fill(0.0);
                d.samples = 0;
            }
        }
    }

    /// The level of each part of the effect being listened to since this was last asked, in dB, by its place in
    /// [`part_ids`]: all but an LFO's (which sends no sound) and the output's (which is the effect's own sound).
    /// Nothing when nothing has played since.
    pub fn levels(&mut self, mut level: impl FnMut(usize, f64)) {
        for d in self.devices.iter_mut().filter(|d| d.watched && d.samples > 0) {
            for (i, (part, sum)) in d.parts.iter().zip(&mut d.energy).enumerate() {
                if !matches!(part.kind, Kind::Lfo { .. } | Kind::Output) {
                    level(i, rms_db(*sum, d.samples));
                }
                *sum = 0.0;
            }
            d.samples = 0;
        }
    }

    /// Measures the level between its devices (or stops), for meters between them ([`Chain::taps`]).
    pub fn meter(&mut self, on: bool) {
        if self.metered != on {
            self.metered = on;
            self.taps.fill(0.0);
        }
    }

    /// While metered, the loudest sample since last asked: coming in (`None`), then after each device or stack (by
    /// its effect's [`fx_key`]) in the order they run; each starts again from silence.
    pub fn taps(&mut self, mut tap: impl FnMut(Option<u64>, f32)) {
        if !self.metered {
            return;
        }
        for (i, peak) in self.taps.iter_mut().enumerate() {
            let key = match i.checked_sub(1).and_then(|u| self.order.get(u)) {
                None => None,
                Some(Unit::Device(d)) => Some(self.devices[*d].key),
                Some(Unit::Stack(k)) => Some(self.stacks[*k].key),
                Some(Unit::Plugin(k)) => Some(self.plugins[*k].key),
            };
            tap(key, *peak);
            *peak = 0.0;
        }
    }

    /// The tracks keying its effects: [`Chain::process_keyed`] takes their levels in this order.
    #[must_use]
    pub fn sources(&self) -> &[Source] {
        &self.sources
    }

    /// How many samples late its plug-ins make its sound, together (plug-in delay compensation).
    #[must_use]
    pub fn latency(&self) -> u32 {
        self.plugins.iter().map(crate::plugin::Unit::latency).sum()
    }

    /// Tells it, before the next block, the beat at that block's first sample and how many beats a sample moves, so
    /// effects that follow the beat (Beat Repeat) do. Only for that block: one with no clock is one where the song
    /// isn't playing.
    pub fn set_clock(&mut self, beat: f64, beats_per_sample: f64) {
        self.clock = (beat.is_finite() && beats_per_sample.is_finite() && beats_per_sample > 0.0).then_some((beat, beats_per_sample));
    }

    /// Tells it a note of the track starts `offset` samples from now, for effects that move with each note (Talk Box).
    /// Told as each block's notes are, before the block; it forgets them as it goes by.
    pub fn note(&mut self, offset: usize) {
        let starts = self.starts.get_or_insert([0; STARTS]);
        if let Some(word) = starts.get_mut(offset / QUANTUM) {
            *word |= 1 << (offset % QUANTUM);
        }
    }

    /// Runs a block through every effect, in place.
    pub fn process(&mut self, left: &mut [f32], right: &mut [f32], rate: f64) {
        self.process_keyed(left, right, rate, &[]);
    }

    /// Runs a block through every effect, in place, with the level of each of its [`Chain::sources`] for each sample
    /// of the block; a source left out is silent.
    pub fn process_keyed(&mut self, left: &mut [f32], right: &mut [f32], rate: f64, keys: &[&[f32]]) {
        const SILENT: [f32; QUANTUM] = [0.0; QUANTUM];
        let n = left.len().min(right.len());
        let clock = self.clock.take();
        let mut done = 0;
        while done < n {
            let m = (n - done).min(QUANTUM);
            let at = clock.map(|(beat, per)| (beat + done as f64 * per, per));
            let loudest = |l: &[f32], r: &[f32]| l.iter().chain(r).fold(0.0f32, |p, x| p.max(x.abs()));
            if self.metered {
                self.taps[0] = self.taps[0].max(loudest(&left[done..done + m], &right[done..done + m]));
            }
            let starts = self.starts.as_mut().map(|s| take(s, m));
            for (u, &unit) in self.order.iter().enumerate() {
                let (l, r) = (&mut left[done..done + m], &mut right[done..done + m]);
                match unit {
                    Unit::Device(i) => {
                        let d = &mut self.devices[i];
                        let key = match d.side {
                            Some(k) => keys.get(k).and_then(|k| k.get(done..done + m)).unwrap_or(&SILENT[..m]),
                            None => &[],
                        };
                        d.process(l, r, rate, key, at, starts);
                    }
                    Unit::Stack(i) => self.stacks[i].process(l, r, rate, at),
                    Unit::Plugin(i) => self.plugins[i].process(l, r, at, rate),
                }
                if self.metered {
                    self.taps[u + 1] = self.taps[u + 1].max(loudest(l, r));
                }
            }
            done += m;
        }
    }
}

/// One effect setting that automation moves (Live 12 manual, 25): which device and part of a [`Chain`] it is, and how
/// the song's value becomes the part's.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Aim {
    /// Inside a stack: which (by its place in the chain's stacks) and which of its chains.
    stack: Option<(usize, usize)>,
    device: usize,
    part: usize,
    slot: Slot,
    scale: Scale,
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Slot {
    /// One of the settings a cable can move (`Part::rest`).
    Rest(usize),
    /// A drive's or mix's amount.
    Amount,
    /// An LFO's rate in Hz.
    Rate,
    /// A stack's macro (its stack's chain is not used).
    Macro(usize),
    /// A plug-in's parameter, by its place among the ones the song sets (`device` is the plug-in's place).
    Param(usize),
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Scale {
    Same,
    /// dB in the song, a gain in the part (the compressor's makeup).
    Db,
    /// Beats in the song, seconds in the part (a delay's time), at this many seconds a beat.
    Beats(f64),
}

impl Chain {
    /// Where the setting `setting` of the effect `id` in `fx` (the list this chain was made from) lives, or None when
    /// it is off, can't be moved while playing (a reverb's room, a compressor's curve) or isn't there. A built-in
    /// effect's settings are named as in its JSON (`"low"`, `"time"`, `"mix"`); a Workbench device's are
    /// `"<part id>.<setting>"`.
    #[must_use]
    pub fn aim(&self, fx: &[Value], id: &str, setting: &str, seconds_per_beat: f64) -> Option<Aim> {
        let key = fx_key(id);
        // A stack's macro ("macro1" to "macro16"), or a setting of an effect in one of its chains.
        if let Some(s) = self.stacks.iter().position(|s| s.key == key) {
            let k = setting.strip_prefix("macro")?.parse::<usize>().ok()?.checked_sub(1)?;
            return (k < self.stacks[s].macros.len()).then_some(Aim { stack: Some((s, 0)), device: 0, part: 0, slot: Slot::Macro(k), scale: Scale::Same });
        }
        // A plug-in's parameter: "p<param id>".
        if let Some(p) = self.plugins.iter().position(|u| u.key == key) {
            let k = self.plugins[p].param(setting.strip_prefix('p')?.parse().ok()?)?;
            return Some(Aim { stack: None, device: p, part: 0, slot: Slot::Param(k), scale: Scale::Same });
        }
        let Some(device) = self.devices.iter().position(|d| d.key == key) else {
            return self.stacks.iter().enumerate().find_map(|(s, stack)| {
                stack.chains.iter().enumerate().find_map(|(c, sc)| Some(Aim { stack: Some((s, c)), ..sc.chain.as_ref()?.aim(&sc.fx, id, setting, seconds_per_beat)? }))
            });
        };
        let e = fx.iter().find(|e| e.get("id").and_then(Value::as_str) == Some(id))?;
        let (part_id, name, scale) = match e.get("kind").and_then(Value::as_str)? {
            "device" => {
                let (part, name) = setting.split_once('.')?;
                (part, name, Scale::Same)
            }
            kind => match (kind, setting) {
                ("eq", "low" | "mid" | "high") => (setting, "gain", Scale::Same),
                ("eq", "lowFreq") => ("low", "cutoff", Scale::Same),
                ("eq", "midFreq") => ("mid", "cutoff", Scale::Same),
                ("eq", "highFreq") => ("high", "cutoff", Scale::Same),
                ("eq", "midQ") => ("mid", "resonance", Scale::Same),
                ("compressor", "makeup") => ("makeup", "gain", Scale::Db),
                ("delay", "time") => ("echo", "time", Scale::Same),
                ("delay", "feedback") => ("back", "gain", Scale::Same),
                ("delay" | "reverb" | "saturator" | "chorus" | "phaser", "mix") => ("mix", "amount", Scale::Same),
                ("saturator", "drive") => ("drive", "gain", Scale::Db),
                ("saturator", "shape") => ("shape", "amount", Scale::Same),
                ("saturator", "output") | ("limiter", "gain") => (if kind == "limiter" { "gain" } else { "output" }, "gain", Scale::Db),
                ("autofilter", "cutoff") => ("f", "cutoff", Scale::Same),
                ("autofilter", "resonance") => ("f", "resonance", Scale::Same),
                ("autofilter", "drive") => ("f", "drive", Scale::Same),
                ("autofilter" | "chorus" | "phaser", "rate") => ("lfo", "rate", Scale::Same),
                ("autofilter" | "chorus" | "phaser", "depth") => ("lfo", "depth", Scale::Same),
                ("beatrepeat", "chance" | "decay") => ("repeat", setting, Scale::Same),
                ("beatrepeat", "volume") => ("repeat", "volume", Scale::Db),
                ("autopan", "amount" | "rate" | "shape") => ("pan", setting, Scale::Same),
                ("drumbuss", "drive" | "transients" | "boom") => ("buss", setting, Scale::Same),
                ("drumbuss" | "echo", "output") => ("output", "gain", Scale::Db),
                ("echo", "feedback" | "reverb" | "modDelay") => ("echo", setting, Scale::Same),
                ("echo" | "talkbox", "mix") => ("mix", "amount", Scale::Same),
                ("pump", "amount" | "length") => ("pump", setting, Scale::Same),
                ("beatshaper", "amount" | "smooth" | "resonance") => ("shaper", setting, Scale::Same),
                ("talkbox", "mouth" | "tone" | "drive") => ("talk", setting, Scale::Same),
                ("drumbuss", "mix") => ("mix", "amount", Scale::Same),
                _ => return None,
            },
        };
        let part = part_ids(e).iter().position(|p| p == part_id)?;
        let slot = match (&self.devices[device].parts.get(part)?.kind, name) {
            (Kind::Gain, "gain") | (Kind::Filter { .. } | Kind::Ladder(_), "cutoff") | (Kind::Pan { .. }, "pan") | (Kind::Lfo { .. }, "depth") | (Kind::Delay { .. }, "time") => Slot::Rest(0),
            (Kind::Filter { kind, .. }, "resonance") if !matches!(kind, FilterType::LowShelf | FilterType::HighShelf) => Slot::Rest(1),
            (Kind::Ladder(_), "resonance") => Slot::Rest(1),
            (Kind::Filter { .. }, "gain") | (Kind::Ladder(_), "drive") => Slot::Rest(2),
            (Kind::Drive { .. } | Kind::Mix { .. }, "amount") => Slot::Amount,
            (Kind::Lfo { .. }, "rate") => Slot::Rate,
            (Kind::Repeat(_), "chance") => Slot::Rest(0),
            (Kind::Repeat(_), "decay") => Slot::Rest(1),
            (Kind::Repeat(_), "volume") => Slot::Rest(2),
            (Kind::Echo(_), "feedback") => Slot::Rest(0),
            (Kind::Echo(_), "reverb") => Slot::Rest(1),
            (Kind::Echo(_), "modDelay") => Slot::Rest(2),
            (Kind::Buss(_), "drive") => Slot::Rest(0),
            (Kind::Buss(_), "transients") => Slot::Rest(1),
            (Kind::Buss(_), "boom") => Slot::Rest(2),
            (Kind::AutoPan(_), "amount") => Slot::Rest(0),
            (Kind::AutoPan(_), "rate") => Slot::Rest(1),
            (Kind::AutoPan(_), "shape") => Slot::Rest(2),
            (Kind::Ensemble(_), "depth") => Slot::Rest(0),
            (Kind::Ensemble(_), "rate") => Slot::Rest(1),
            (Kind::Pump(_), "amount") => Slot::Rest(0),
            (Kind::Pump(_), "length") => Slot::Rest(1),
            (Kind::Shaper(_), "amount") => Slot::Rest(0),
            (Kind::Shaper(_), "smooth") => Slot::Rest(1),
            (Kind::Shaper(_), "resonance") => Slot::Rest(2),
            (Kind::Talk(_), "mouth") => Slot::Rest(0),
            (Kind::Talk(_), "tone") => Slot::Rest(1),
            (Kind::Talk(_), "drive") => Slot::Rest(2),
            _ => return None,
        };
        let scale = if matches!(self.devices[device].parts[part].kind, Kind::Delay { .. }) { Scale::Beats(seconds_per_beat) } else { scale };
        Some(Aim { stack: None, device, part, slot, scale })
    }

    /// Where the setting `aim` names is now, as the song has it.
    #[must_use]
    pub fn get(&self, aim: Aim) -> f64 {
        if let Some((s, c)) = aim.stack {
            let Some(stack) = self.stacks.get(s) else { return 0.0 };
            return match aim.slot {
                Slot::Macro(k) => stack.macros.get(k).map_or(0.0, |m| m.value),
                _ => stack.chains.get(c).and_then(|c| c.chain.as_ref()).map_or(0.0, |chain| chain.get(Aim { stack: None, ..aim })),
            };
        }
        if let Slot::Param(k) = aim.slot {
            return self.plugins.get(aim.device).map_or(0.0, |u| u.get(k));
        }
        let Some(part) = self.devices.get(aim.device).and_then(|d| d.parts.get(aim.part)) else { return 0.0 };
        let value = match (aim.slot, &part.kind) {
            (Slot::Rest(k), _) => part.rest[k],
            (Slot::Amount, Kind::Drive { amount } | Kind::Mix { amount }) => *amount,
            (Slot::Rate, Kind::Lfo { rate, .. }) => *rate,
            _ => 0.0,
        };
        match aim.scale {
            Scale::Same => value,
            Scale::Db => db(value),
            Scale::Beats(spb) => value / spb,
        }
    }

    /// Puts the setting `aim` names at `value` (as the song has it), from the next sample on.
    pub fn set(&mut self, aim: Aim, value: f64) {
        if let Some((s, c)) = aim.stack {
            let Some(stack) = self.stacks.get_mut(s) else { return };
            match aim.slot {
                Slot::Macro(k) => stack.set_macro(k, value),
                _ => {
                    if let Some(chain) = stack.chains.get_mut(c).and_then(|c| c.chain.as_mut()) {
                        chain.set(Aim { stack: None, ..aim }, value);
                    }
                }
            }
            return;
        }
        if let Slot::Param(k) = aim.slot {
            if let Some(u) = self.plugins.get_mut(aim.device) {
                u.set(k, value);
            }
            return;
        }
        let Some(part) = self.devices.get_mut(aim.device).and_then(|d| d.parts.get_mut(aim.part)) else { return };
        let value = match aim.scale {
            Scale::Same => value,
            Scale::Db => linear(value),
            Scale::Beats(spb) => (value * spb).clamp(0.0, MAX_DELAY),
        };
        match (aim.slot, &mut part.kind) {
            (Slot::Rest(k), _) => part.rest[k] = value,
            (Slot::Amount, Kind::Drive { amount }) => *amount = value.clamp(0.0, 1.0),
            (Slot::Amount, Kind::Mix { amount }) => *amount = value.clamp(0.0, 1.0),
            (Slot::Rate, Kind::Lfo { rate, .. }) => *rate = value.clamp(0.0, 40.0),
            _ => {}
        }
    }

    /// Puts the setting `aim` names back as `from` (a chain made from the same effects) has it: how a chain kept
    /// ringing through a change of song lets go of automation the song no longer has.
    pub fn copy_setting(&mut self, from: &Chain, aim: Aim) {
        if aim.stack.is_some() || matches!(aim.slot, Slot::Param(_)) {
            self.set(aim, from.get(aim));
            return;
        }
        let (Some(to), Some(from)) = (self.devices.get_mut(aim.device).and_then(|d| d.parts.get_mut(aim.part)), from.devices.get(aim.device).and_then(|d| d.parts.get(aim.part))) else { return };
        match (aim.slot, &mut to.kind, &from.kind) {
            (Slot::Rest(k), _, _) => to.rest[k] = from.rest[k],
            (Slot::Amount, Kind::Drive { amount }, Kind::Drive { amount: was }) | (Slot::Amount, Kind::Mix { amount }, Kind::Mix { amount: was }) => *amount = *was,
            (Slot::Rate, Kind::Lfo { rate, .. }, Kind::Lfo { rate: was, .. }) => *rate = *was,
            _ => {}
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use serde_json::json;

    const RATE: u32 = 48_000;

    /// `fx`'s left channel for `input` (both channels), a piece at a time.
    fn run_fx(fx: &Value, input: &[f32]) -> Vec<f32> {
        let mut chain = Chain::new(std::slice::from_ref(fx), RATE, 0.5, false).unwrap();
        let (mut l, mut r) = (input.to_vec(), input.to_vec());
        chain.process(&mut l, &mut r, f64::from(RATE));
        l
    }

    #[test]
    fn chorus_vibrato_feedback_and_high_pass() {
        let mut click = vec![0.0f32; 9_600];
        click[0] = 1.0;
        let still = |mode: &str| json!({ "id": "c", "kind": "chorus", "mode": mode, "delay": 0.01, "depth": 0.0, "mix": 0.5 });
        // Chorus hears the dry sound and one echo 10 ms on; Vibrato only the echo.
        let chorus = run_fx(&still("chorus"), &click);
        assert!((chorus[0] - 0.5).abs() < 1e-6 && (chorus[480] - 0.5).abs() < 1e-3, "{} {}", chorus[0], chorus[480]);
        let vibrato = run_fx(&still("vibrato"), &click);
        assert!(vibrato[0].abs() < 1e-6 && (vibrato[480] - 1.0).abs() < 1e-3, "{} {}", vibrato[0], vibrato[480]);
        // Feedback sends the echo round again, a little quieter each time (a piece later, as the window hears a loop),
        // and Invert turns it over.
        let mut fed = still("chorus");
        fed["feedback"] = json!(0.5);
        let echoes = run_fx(&fed, &click);
        let late: f32 = echoes[600..2_000].iter().map(|x| x.abs()).sum();
        // 10 ms, then 10 ms and a piece (128 samples) each time round: 0.25 at 1088, 0.125 at 1696.
        assert!((late - 0.375).abs() < 0.01, "{late}");
        fed["invert"] = json!(true);
        let inverted = run_fx(&fed, &click);
        assert!(echoes[600..2_000].iter().zip(&inverted[600..2_000]).all(|(a, b)| (a + b).abs() < 1e-6 || (a - b).abs() < 1e-6));
        let peaks: Vec<_> = echoes.iter().zip(&inverted).enumerate().filter(|(_, (a, _))| a.abs() > 0.05).map(|(i, (a, b))| (i, *a, *b)).collect();
        assert!(echoes[600..2_000].iter().zip(&inverted[600..2_000]).any(|(a, b)| (a + b).abs() < 1e-6 && a.abs() > 0.1), "{peaks:?}");
        // The high-pass keeps a steady level out of the voice.
        let steady = vec![0.5f32; 48_000];
        let mut hp = still("vibrato");
        hp["highpass"] = json!(200.0);
        let out = run_fx(&hp, &steady);
        assert!(out[40_000].abs() < 1e-3, "{}", out[40_000]);
        assert!((run_fx(&still("vibrato"), &steady)[40_000] - 0.5).abs() < 1e-3);
    }

    #[test]
    fn beat_repeat_passes_its_input_while_the_song_is_stopped_and_moves_its_chance_decay_and_volume() {
        let fx = [json!({ "id": "r", "kind": "beatrepeat", "interval": 4, "grid": 1, "gate": 4 })];
        let mut chain = Chain::new(&fx, RATE, 0.5, false).unwrap();
        let (mut l, mut r) = (vec![0.25f32; 512], vec![0.5f32; 512]);
        chain.process(&mut l, &mut r, f64::from(RATE));
        assert!(l.iter().all(|x| *x == 0.25) && r.iter().all(|x| *x == 0.5));
        let gated = [json!({ "id": "r", "kind": "beatrepeat", "mix": "gate" })];
        let mut chain = Chain::new(&gated, RATE, 0.5, false).unwrap();
        chain.process(&mut l, &mut r, f64::from(RATE));
        assert!(l.iter().chain(&r).all(|x| *x == 0.0));
        for (setting, value) in [("chance", 0.25), ("decay", 0.5), ("volume", -6.0)] {
            let aim = chain.aim(&gated, "r", setting, 0.5).unwrap();
            chain.set(aim, value);
            assert!((chain.get(aim) - value).abs() < 1e-9, "{setting}");
        }
        assert!(chain.aim(&gated, "r", "grid", 0.5).is_none());
    }

    #[test]
    fn beat_repeat_insert_crossfades_from_and_back_to_what_comes_in() {
        // Tones whose sixteenths don't end on a zero crossing (a 220 Hz one does at 120, which hid the step): a repeat
        // that starts or stops at full level against the live sound clicks.
        for hz in [333.0, 441.0] {
            for fx in [json!({ "id": "r", "kind": "beatrepeat", "interval": 4, "grid": 1, "gate": 2, "mix": "insert" }),
                json!({ "id": "r", "kind": "beatrepeat", "interval": 8, "grid": 1, "gate": 3, "mix": "insert", "decay": 0.3 })] {
                let tone: Vec<f32> = (0..96_000).map(|i| ((TAU * hz * f64::from(i) / f64::from(RATE)).sin() * 0.5) as f32).collect();
                let mut chain = Chain::new(std::slice::from_ref(&fx), RATE, 0.5, false).unwrap();
                // At 120 a beat is 24 000 samples and a sixteenth 6 000.
                chain.set_clock(0.0, 1.0 / (0.5 * f64::from(RATE)));
                let (mut l, mut r) = (tone.clone(), tone.clone());
                chain.process(&mut l, &mut r, f64::from(RATE));
                // The tone itself moves at most 2π·f·0.5/48 000 a sample (0.029 at 441 Hz); the fix keeps every step
                // near that, where the cut jumped 0.35 to 0.5.
                let step = l.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0f32, f32::max);
                let most = (TAU * hz * 0.5 / f64::from(RATE)) as f32 * 1.5;
                assert!(step < most, "{hz} Hz, {fx}: a step of {step}");
                // It did repeat: in the middle of the first repeat the output is the first sixteenth, not the tone.
                assert!((l[9_000] - tone[3_000]).abs() < 1e-3 && (l[9_000] - tone[9_000]).abs() > 1e-2, "{hz} Hz, {fx}");
            }
        }
    }

    /// A second of a steady 1.0 on both sides through `fx`, with the song stopped.
    fn steady(fx: &Value) -> (Vec<f32>, Vec<f32>) {
        let mut chain = Chain::new(std::slice::from_ref(fx), RATE, 0.5, true).unwrap();
        let (mut l, mut r) = (vec![1.0f32; RATE as usize], vec![1.0f32; RATE as usize]);
        chain.process(&mut l, &mut r, f64::from(RATE));
        (l, r)
    }

    #[test]
    fn auto_pan_moves_the_sides_against_each_other_and_tremolo_moves_them_together() {
        let near = |a: f32, b: f64| (f64::from(a) - b).abs() < 1e-3;
        // Panning, Phase 180: at a quarter of the cycle the left is whole and the right gone, at three quarters the
        // other way round (29.3).
        let (l, r) = steady(&json!({ "id": "a", "kind": "autopan", "rate": 1, "amount": 1 }));
        assert!(near(l[12_000], 1.0) && near(r[12_000], 0.0), "{} {}", l[12_000], r[12_000]);
        assert!(near(l[36_000], 0.0) && near(r[36_000], 1.0));
        // Phase 0 moves both sides together.
        let (l, r) = steady(&json!({ "id": "a", "kind": "autopan", "rate": 1, "amount": 1, "phase": 0 }));
        assert!(l.iter().zip(&r).all(|(a, b)| a == b));
        // Tremolo: one LFO for both, down by the amount at its bottom.
        let (l, r) = steady(&json!({ "id": "a", "kind": "autopan", "mode": "tremolo", "rate": 1, "amount": 0.5 }));
        assert!(l.iter().zip(&r).all(|(a, b)| a == b));
        assert!(near(l[12_000], 1.0) && near(l[36_000], 0.5));
        // Invert turns the wave over; Saw Up climbs through the cycle.
        let (l, _) = steady(&json!({ "id": "a", "kind": "autopan", "mode": "tremolo", "rate": 1, "amount": 1, "invert": true }));
        assert!(near(l[12_000], 0.0) && near(l[36_000], 1.0));
        let (l, _) = steady(&json!({ "id": "a", "kind": "autopan", "mode": "tremolo", "wave": "sawup", "rate": 1, "amount": 1 }));
        assert!(l[6_000] < l[24_000] && l[24_000] < l[42_000]);
        // Shape above 0 holds the wave nearer its limits.
        let (soft, _) = steady(&json!({ "id": "a", "kind": "autopan", "mode": "tremolo", "rate": 1, "amount": 1 }));
        let (hard, _) = steady(&json!({ "id": "a", "kind": "autopan", "mode": "tremolo", "rate": 1, "amount": 1, "shape": 1 }));
        assert!(hard[4_000] > soft[4_000] + 0.05);
    }

    #[test]
    fn auto_pan_synced_follows_the_beat_and_its_offset() {
        let at = |fx: Value, beat: f64| {
            let mut chain = Chain::new(&[fx], RATE, 0.5, true).unwrap();
            chain.set_clock(beat, 1.0 / (0.5 * f64::from(RATE)));
            let (mut l, mut r) = (vec![1.0f32; 1], vec![1.0f32; 1]);
            chain.process(&mut l, &mut r, f64::from(RATE));
            (f64::from(l[0]), f64::from(r[0]))
        };
        // A beat a cycle: a quarter beat in, the left is at its top whatever the free-running LFO did.
        let (l, r) = at(json!({ "id": "a", "kind": "autopan", "sync": 4, "amount": 1 }), 8.25);
        assert!((l - 1.0).abs() < 1e-3 && r.abs() < 1e-3, "{l} {r}");
        // 90 degrees of offset moves it on a quarter cycle, to the middle.
        let (l, _) = at(json!({ "id": "a", "kind": "autopan", "sync": 4, "offset": 90, "amount": 1 }), 8.25);
        assert!((l - 0.5).abs() < 1e-3, "{l}");
    }

    #[test]
    fn auto_pan_random_waves_stay_in_range_and_sample_and_hold_holds_through_a_cycle() {
        for wave in ["random", "wander", "sh"] {
            let (l, r) = steady(&json!({ "id": "a", "kind": "autopan", "wave": wave, "rate": 4, "amount": 1 }));
            assert!(l.iter().chain(&r).all(|x| (0.0..=1.0).contains(x)), "{wave}");
            assert!(l.iter().zip(&r).any(|(a, b)| (a - b).abs() > 1e-3), "{wave}: Phase 180 spreads the sides");
            let (l, r) = steady(&json!({ "id": "a", "kind": "autopan", "wave": wave, "rate": 4, "amount": 1, "phase": 0 }));
            assert!(l.iter().zip(&r).all(|(a, b)| a == b), "{wave}: Phase 0 is one stream");
        }
        let (l, _) = steady(&json!({ "id": "a", "kind": "autopan", "wave": "sh", "rate": 4, "amount": 1 }));
        assert!(l[1..11_999].iter().all(|x| *x == l[1]) && l[12_001] != l[1]);
    }

    #[test]
    fn auto_pan_harmonic_moves_lows_and_highs_against_each_other() {
        let level = |fx: Value, hz: f64, from: usize| {
            let mut chain = Chain::new(&[fx], RATE, 0.5, false).unwrap();
            let mut l: Vec<f32> = (0..RATE as usize).map(|i| (TAU * hz * i as f64 / f64::from(RATE)).sin() as f32).collect();
            let mut r = l.clone();
            chain.process(&mut l, &mut r, f64::from(RATE));
            (l[from..from + 2_400].iter().map(|x| x * x).sum::<f32>() / 2_400.0).sqrt()
        };
        let fx = json!({ "id": "a", "kind": "autopan", "mode": "tremolo", "harmonic": true, "rate": 1, "amount": 1 });
        // At the LFO's top (a quarter second in) the lows pass and the highs drop; at its bottom the other way.
        assert!(level(fx.clone(), 80.0, 10_800) > 3.0 * level(fx.clone(), 6_000.0, 10_800));
        assert!(level(fx.clone(), 6_000.0, 34_800) > 3.0 * level(fx, 80.0, 34_800));
    }

    /// A setting moved to `value` on a chain made with it at `base` sounds as a chain made with it at `value` does.
    fn moves_like_set(base: Value, setting: &str, value: f64, json_value: f64) {
        let input: Vec<f32> = (0..9_600).map(|i| ((i as f32) * 0.05).sin() * if i % 2_400 < 300 { 0.9 } else { 0.1 }).collect();
        let id = base["id"].as_str().unwrap().to_owned();
        let mut wanted = base.clone();
        match setting.split_once('.') {
            Some((part, name)) => {
                for p in wanted["device"]["parts"].as_array_mut().unwrap() {
                    if p["id"] == part {
                        p[name] = json!(json_value);
                    }
                }
            }
            None => wanted[setting] = json!(json_value),
        }
        let base = [base];
        let mut chain = Chain::new(&base, RATE, 0.5, false).unwrap();
        let aim = chain.aim(&base, &id, setting, 0.5).unwrap();
        chain.set(aim, value);
        let (mut l, mut r) = (input.clone(), input.clone());
        chain.process(&mut l, &mut r, f64::from(RATE));
        let mut made = Chain::new(&[wanted], RATE, 0.5, false).unwrap();
        let (mut l2, mut r2) = (input.clone(), input);
        made.process(&mut l2, &mut r2, f64::from(RATE));
        assert_eq!((l, r), (l2, r2), "{setting}");
    }

    #[test]
    fn automation_moves_each_setting_as_if_it_were_set_there() {
        let eq = json!({ "id": "e", "kind": "eq", "low": 0, "lowFreq": 120, "mid": 0, "midFreq": 1000, "midQ": 1, "high": 0, "highFreq": 6000 });
        for (setting, value) in [("low", -12.0), ("mid", 6.0), ("high", 3.0), ("lowFreq", 300.0), ("midFreq", 2_000.0), ("midQ", 4.0), ("highFreq", 9_000.0)] {
            moves_like_set(eq.clone(), setting, value, value);
        }
        let delay = json!({ "id": "d", "kind": "delay", "time": 0.75, "feedback": 0.35, "mix": 0.25 });
        for (setting, value) in [("time", 0.5), ("feedback", 0.7), ("mix", 0.9)] {
            moves_like_set(delay.clone(), setting, value, value);
        }
        moves_like_set(json!({ "id": "c", "kind": "compressor", "threshold": -20, "ratio": 4, "attack": 0.01, "release": 0.2, "makeup": 0 }), "makeup", 6.0, 6.0);
        let auto = json!({ "id": "a", "kind": "autopan", "amount": 0.5, "rate": 1, "shape": 0 });
        for (setting, value) in [("amount", 0.9), ("rate", 3.0), ("shape", -0.5)] {
            moves_like_set(auto.clone(), setting, value, value);
        }
        moves_like_set(json!({ "id": "r", "kind": "reverb", "size": 1, "damp": 0.4, "mix": 0.25 }), "mix", 0.6, 0.6);
        let device = json!({ "id": "w", "kind": "device", "device": { "parts": [
            { "id": "in", "kind": "input" }, { "id": "f", "kind": "filter", "type": "lowpass", "cutoff": 800, "resonance": 0.7, "gain": 0 },
            { "id": "g", "kind": "gain", "gain": 1 }, { "id": "x", "kind": "drive", "amount": 0.2 }, { "id": "out", "kind": "output" }],
            "cables": [["in", "f"], ["f", "g"], ["g", "x"], ["x", "out"]] } });
        for (setting, value) in [("f.cutoff", 2_000.0), ("f.resonance", 3.0), ("g.gain", 0.5), ("x.amount", 0.8)] {
            moves_like_set(device.clone(), setting, value, value);
        }
        // What can't be moved while it plays, or isn't there, has no aim.
        let base = [json!({ "id": "r", "kind": "reverb", "size": 1, "damp": 0.4, "mix": 0.25 })];
        let chain = Chain::new(&base, RATE, 0.5, false).unwrap();
        assert_eq!(chain.aim(&base, "r", "size", 0.5), None);
        assert_eq!(chain.aim(&base, "nope", "mix", 0.5), None);
        // Letting go puts a moved setting back as a fresh chain has it.
        let mut moved = Chain::new(&base, RATE, 0.5, false).unwrap();
        let aim = moved.aim(&base, "r", "mix", 0.5).unwrap();
        moved.set(aim, 1.0);
        moved.copy_setting(&chain, aim);
        assert!(matches!(moved.devices[0].parts[aim.part].kind, Kind::Mix { amount } if (amount - 0.25).abs() < 1e-12));
    }

    /// `fx` run over a test sound in one go.
    fn through(fx: &Value) -> (Vec<f32>, Vec<f32>) {
        let input: Vec<f32> = (0..9_600).map(|i| ((i as f32) * 0.05).sin() * if i % 2_400 < 300 { 0.9 } else { 0.1 }).collect();
        match Chain::new(fx.as_array().unwrap(), RATE, 0.5, false) {
            Some(mut chain) => {
                let (mut l, mut r) = (input.clone(), input);
                chain.process(&mut l, &mut r, f64::from(RATE));
                (l, r)
            }
            None => (input.clone(), input),
        }
    }

    fn close(a: &[f32], b: &[f32]) -> bool {
        a.iter().zip(b).all(|(x, y)| (x - y).abs() < 1e-5)
    }

    #[test]
    fn a_stack_adds_up_its_chains_each_through_its_own_effects() {
        let eq = json!({ "id": "e", "kind": "eq", "low": -12, "lowFreq": 300, "mid": 0, "midFreq": 1000, "midQ": 1, "high": 0, "highFreq": 6000 });
        let delay = json!({ "id": "d", "kind": "delay", "time": 0.25, "feedback": 0.3, "mix": 1 });
        let (dry, _) = through(&json!([]));
        let (eqd, _) = through(&json!([eq]));
        let (echo, _) = through(&json!([delay]));
        // Two empty chains at half volume: what comes in.
        let halves = through(&json!([{ "id": "s", "kind": "stack", "chains": [{ "fx": [], "volume": 0.5 }, { "fx": [], "volume": 0.5 }] }]));
        assert!(close(&halves.0, &dry));
        // An EQ'd chain and an echo chain side by side: the two added; a muted chain adds nothing.
        let (both, _) = through(&json!([{ "id": "s", "kind": "stack", "chains": [{ "fx": [eq] }, { "fx": [delay] }, { "fx": [], "muted": true }] }]));
        let sum: Vec<f32> = eqd.iter().zip(&echo).map(|(a, b)| a + b).collect();
        assert!(close(&both, &sum));
        // A chain panned hard right is heard only on the right.
        let (l, r) = through(&json!([{ "id": "s", "kind": "stack", "chains": [{ "fx": [], "pan": 1 }] }]));
        assert!(l.iter().all(|x| x.abs() < 1e-6) && r.iter().any(|x| x.abs() > 0.1));
        // A stack in a stack's chain is left out.
        let nested = through(&json!([{ "id": "s", "kind": "stack", "chains": [{ "fx": [{ "id": "t", "kind": "stack", "chains": [{ "fx": [], "volume": 0 }] }] }] }]));
        assert!(close(&nested.0, &dry));
    }

    #[test]
    fn a_macro_moves_its_settings_between_their_ends_and_can_be_aimed_at() {
        let stack = |low: f64, value: f64| json!([{ "id": "s", "kind": "stack",
            "chains": [{ "fx": [{ "id": "e", "kind": "eq", "low": low, "lowFreq": 300, "mid": 0, "midFreq": 1000, "midQ": 1, "high": 0, "highFreq": 6000 }] }],
            "macros": [{ "value": value, "maps": [{ "target": "fx:e:low", "min": -20, "max": 0 }] }] }]);
        // At 0.5 the macro puts the EQ's low at -10, whatever the EQ itself says.
        let plain = through(&json!([{ "id": "s", "kind": "stack", "chains": [{ "fx": [{ "id": "e", "kind": "eq", "low": -10, "lowFreq": 300, "mid": 0, "midFreq": 1000, "midQ": 1, "high": 0, "highFreq": 6000 }] }] }]));
        assert!(close(&through(&stack(0.0, 0.5)).0, &plain.0));
        // Aimed at by automation as "macro1", and an effect inside by its own id.
        let fx = stack(0.0, 0.0);
        let fx = fx.as_array().unwrap();
        let mut chain = Chain::new(fx, RATE, 0.5, false).unwrap();
        let aim = chain.aim(fx, "s", "macro1", 0.5).unwrap();
        assert_eq!(chain.get(aim), 0.0);
        chain.set(aim, 0.5);
        assert_eq!(chain.get(aim), 0.5);
        let low = chain.aim(fx, "e", "low", 0.5).unwrap();
        assert!((chain.get(low) + 10.0).abs() < 1e-9);
        assert_eq!(chain.aim(fx, "s", "macro2", 0.5), None);
        assert_eq!(chain.aim(fx, "s", "volume", 0.5), None);
    }

    fn run(fx: Value, input: &[f32]) -> (Vec<f32>, Vec<f32>) {
        let mut chain = Chain::new(fx.as_array().unwrap(), RATE, 0.5, false).unwrap();
        let (mut l, mut r) = (input.to_vec(), input.to_vec());
        // In uneven blocks, as the audio thread asks.
        let mut at = 0;
        for size in [100, 333, 17, 4096].iter().cycle() {
            if at >= l.len() {
                break;
            }
            let end = (at + size).min(l.len());
            chain.process(&mut l[at..end], &mut r[at..end], f64::from(RATE));
            at = end;
        }
        (l, r)
    }

    fn rms(s: &[f32]) -> f64 {
        (s.iter().map(|x| f64::from(*x).powi(2)).sum::<f64>() / s.len().max(1) as f64).sqrt()
    }

    fn sine(hz: f64, n: usize) -> Vec<f32> {
        (0..n).map(|i| (TAU * hz * i as f64 / f64::from(RATE)).sin() as f32 * 0.5).collect()
    }

    fn peak(s: &[f32]) -> f32 {
        s.iter().fold(0f32, |m, x| m.max(x.abs()))
    }

    #[test]
    fn a_gate_lets_through_only_what_is_loud_enough_or_what_its_key_opens() {
        // A loud second, then a quiet one: the gate at -20 dB passes the first and shuts on the second.
        let input: Vec<f32> = sine(440.0, 96_000).iter().enumerate().map(|(i, x)| if i < 48_000 { *x } else { x * 0.01 }).collect();
        let (l, _) = run(json!([{ "id": "g", "kind": "gate", "threshold": -20, "release": 0.01 }]), &input);
        assert!((rms(&l[4_800..44_000]) / rms(&input[4_800..44_000]) - 1.0).abs() < 0.01);
        assert!(peak(&l[60_000..]) < 1e-6);
        // A floor lets some through when shut.
        let (l, _) = run(json!([{ "id": "g", "kind": "gate", "threshold": -20, "release": 0.01, "floor": -20 }]), &input);
        assert!((rms(&l[60_000..]) / rms(&input[60_000..]) - 0.1).abs() < 0.01);
        // Keyed by a track that is silent, it stays shut however loud its own sound.
        let fx = json!([{ "id": "g", "kind": "gate", "threshold": -20, "sidechain": { "track": "k" } }]);
        let mut chain = Chain::new(fx.as_array().unwrap(), RATE, 0.5, false).unwrap();
        assert_eq!(chain.sources(), [Source { track: "k".to_owned(), before: false }]);
        let (mut a, mut b) = (input.clone(), input);
        chain.process(&mut a, &mut b, f64::from(RATE));
        assert!(peak(&a) < 1e-6);
    }

    #[test]
    fn a_sidechain_eq_has_only_its_band_trigger_a_gate_or_compressor() {
        let low = sine(60.0, 48_000);
        let shut = |l: &[f32]| peak(&l[24_000..]) < 1e-6;
        // Its own loud low tone opens the gate, but not through a high-pass sidechain EQ.
        let (open, _) = run(json!([{ "id": "g", "kind": "gate", "threshold": -20 }]), &low);
        assert!(!shut(&open));
        let (l, _) = run(json!([{ "id": "g", "kind": "gate", "threshold": -20, "sidechain": { "eq": { "type": "highpass", "freq": 4000 } } }]), &low);
        assert!(shut(&l));
        // Switched off, the EQ is not there.
        let (l, _) = run(json!([{ "id": "g", "kind": "gate", "threshold": -20, "sidechain": { "eq": { "type": "highpass", "freq": 4000, "on": false } } }]), &low);
        assert_eq!(l, open);
        // Keyed by a track's low tone: a low-pass EQ lets it open the gate; a high-pass one does not.
        let quiet: Vec<f32> = sine(1_000.0, 48_000).iter().map(|x| x * 0.01).collect();
        let keyed = |eq: Value| {
            let fx = json!([{ "id": "g", "kind": "gate", "threshold": -20, "sidechain": { "track": "k", "eq": eq } }]);
            let mut chain = Chain::new(fx.as_array().unwrap(), RATE, 0.5, false).unwrap();
            let (mut a, mut b) = (quiet.clone(), quiet.clone());
            chain.process_keyed(&mut a, &mut b, f64::from(RATE), &[&low]);
            a
        };
        assert!(!shut(&keyed(json!({ "type": "lowpass", "freq": 200 }))));
        assert!(shut(&keyed(json!({ "type": "highpass", "freq": 4000 }))));
        // A compressor hears the same: a loud low tone is not turned down through a high-pass EQ.
        let loud: Vec<f32> = low.iter().map(|x| x * 0.9).collect();
        let (squashed, _) = run(json!([{ "id": "c", "kind": "compressor", "threshold": -30, "ratio": 8, "makeup": 0 }]), &loud);
        let (free, _) = run(json!([{ "id": "c", "kind": "compressor", "threshold": -30, "ratio": 8, "makeup": 0, "sidechain": { "eq": { "type": "highpass", "freq": 4000 } } }]), &loud);
        // Untouched and with no automatic makeup (as when keyed), it comes out as loud as it went in; without the EQ it
        // is turned down far more than its makeup brings back.
        assert!((rms(&free[24_000..]) / rms(&loud[24_000..]) - 1.0).abs() < 0.01, "{}", rms(&free[24_000..]) / rms(&loud[24_000..]));
        assert!(rms(&squashed[24_000..]) < 0.8 * rms(&loud[24_000..]), "{}", rms(&squashed[24_000..]));
    }

    #[test]
    fn a_limiter_keeps_everything_under_its_ceiling() {
        let loud: Vec<f32> = sine(220.0, 48_000).iter().map(|x| x * 4.0).collect();
        let (l, r) = run(json!([{ "id": "m", "kind": "limiter", "ceiling": -1 }]), &loud);
        let ceiling = 10f32.powf(-1.0 / 20.0);
        assert!(peak(&l) <= ceiling + 1e-6 && peak(&r) <= ceiling + 1e-6);
        // Held near the ceiling once it has caught the level, not squashed far under it.
        assert!(peak(&l[24_000..]) > ceiling * 0.9);
        // Under its ceiling, it only delays.
        let quiet = sine(220.0, 4_800);
        let (l, _) = run(json!([{ "id": "m", "kind": "limiter", "ceiling": -1 }]), &quiet);
        assert!(l[72..].iter().zip(&quiet).all(|(a, b)| (a - b).abs() < 1e-6));
    }

    #[test]
    fn a_limiter_minding_true_peaks_holds_the_wave_between_samples_too_and_eases_into_a_peak() {
        // A tone at a quarter of the rate, met 45 degrees off its peaks: its samples stay 3 dB under the wave.
        let rate = 44_100;
        let off: Vec<f32> = (0..rate).map(|i| 3.0 * (std::f32::consts::FRAC_PI_2 * i as f32 + std::f32::consts::FRAC_PI_4).sin()).collect();
        let drums: Vec<f32> = (0..rate).map(|i| { let t = (i % 11_025) as f32 / rate as f32; 6.0 * (-t * 18.0).exp() * (t * 9_000.0).sin() + 0.4 * (t * 1_300.0).sin() }).collect();
        let true_peak = |x: &[f32]| crate::hear::loudness::measure(&crate::wav::Sound { rate: 44_100.0, left: x.to_vec(), right: x.to_vec() }, false).true_peak_dbtp;
        for sound in [&off, &drums] {
            let run = |on: bool| {
                let mut chain = Chain::new(&[json!({ "id": "m", "kind": "limiter", "ceiling": -1, "truePeak": on })], rate as u32, 0.5, true).unwrap();
                let (mut l, mut r) = (sound.clone(), sound.clone());
                chain.process(&mut l, &mut r, f64::from(rate as u32));
                l
            };
            let (plain, minded) = (true_peak(&run(false)), true_peak(&run(true)));
            assert!(minded <= -0.8, "{minded} against {plain}");
            assert!(std::ptr::eq(sound, &drums) || plain > minded + 0.5, "{minded} against {plain}");
            assert!(minded > -2.0, "not held far under it: {minded}");
        }
    }

    #[test]
    fn a_limiter_that_clips_softly_makes_a_beat_over_a_chord_louder_for_the_same_peak() {
        let rate = 44_100;
        let sound: Vec<f32> = (0..2 * rate).map(|i| { let t = i as f32 / rate as f32; let k = t % 0.5; 2.5 * (-k * 30.0).exp() * (k * 380.0).sin() + 0.3 * ((t * 1_382.0).sin() + (t * 1_741.0).sin()) }).collect();
        let heard = |soft: bool| {
            let (l, r) = run(json!([{ "id": "m", "kind": "limiter", "gain": 6, "ceiling": -1, "truePeak": true, "softClip": soft }]), &sound);
            crate::hear::loudness::measure(&crate::wav::Sound { rate: 44_100.0, left: l, right: r }, false)
        };
        let (clean, soft) = (heard(false), heard(true));
        assert!(soft.integrated_lufs.unwrap() > clean.integrated_lufs.unwrap() + 1.0, "{clean:?} {soft:?}");
        assert!(soft.true_peak_dbtp <= -0.6, "{soft:?}");
        // Well under the ceiling nothing is rounded off.
        let quiet = sine(220.0, 4_800);
        let quiet: Vec<f32> = quiet.iter().map(|x| x * 0.3).collect();
        let (l, _) = run(json!([{ "id": "m", "kind": "limiter", "ceiling": -1, "softClip": true }]), &quiet);
        assert!(l[72..].iter().zip(quiet.windows(2)).skip(1).all(|(a, b)| (a - b[0]).abs() < 0.01));
    }

    #[test]
    fn an_auto_filters_warm_circuit_is_steeper_and_its_drive_and_cutoff_move() {
        let level = |fx: Value, hz: f64| {
            let (l, _) = run(json!([fx]), &sine(hz, 24_000));
            l[12_000..].iter().map(|v| f64::from(*v).powi(2)).sum::<f64>().sqrt()
        };
        let with = |circuit: &str| json!({ "id": "x", "kind": "autofilter", "circuit": circuit, "cutoff": 800, "resonance": 0.1, "depth": 0 });
        assert!(level(with("warm"), 3_200.0) < level(with("clean"), 3_200.0) * 0.2);
        assert!(level(with("warm"), 80.0) > 0.0);
        let fx = [with("warm")];
        let mut chain = Chain::new(&fx, 48_000, 0.5, true).unwrap();
        for (setting, to) in [("drive", 12.0), ("cutoff", 4_000.0), ("resonance", 8.0)] {
            let aim = chain.aim(&fx, "x", setting, 0.5).unwrap();
            chain.set(aim, to);
            assert!((chain.get(aim) - to).abs() < 1e-9, "{setting}");
        }
    }

    #[test]
    fn saturator_auto_filter_chorus_and_phaser_colour_the_sound_and_at_mix_0_pass_it() {
        let input = sine(330.0, 48_000);
        for kind in ["saturator", "chorus", "phaser"] {
            let (dry, _) = run(json!([{ "id": "x", "kind": kind, "mix": 0 }]), &input);
            assert!(dry.iter().zip(&input).all(|(a, b)| (a - b).abs() < 1e-6), "{kind}");
            let (wet, _) = run(json!([{ "id": "x", "kind": kind }]), &input);
            assert!(wet.iter().zip(&input).any(|(a, b)| (a - b).abs() > 1e-3), "{kind}");
            assert!(peak(&wet) < 2.0, "{kind}");
        }
        // Keeping its level, however hard it is driven the sound is as loud as it came in (0.3 s to settle).
        for drive in [0, 12, 30] {
            let (kept, _) = run(json!([{ "id": "x", "kind": "saturator", "drive": drive, "shape": 0.6, "mix": 1, "keepLevel": true }]), &input);
            let body = |x: &[f32]| (x[x.len() / 2..].iter().map(|v| f64::from(*v).powi(2)).sum::<f64>() / (x.len() / 2) as f64).sqrt();
            assert!((20.0 * (body(&kept) / body(&input)).log10()).abs() < 0.5, "{drive}: {} {}", body(&kept), body(&input));
        }
        // The saturator rounds a loud sine off: its peaks come down relative to its body.
        let (sat, _) = run(json!([{ "id": "x", "kind": "saturator", "drive": 12, "output": -12, "mix": 1 }]), &input);
        assert!(f64::from(peak(&sat)) / rms(&sat) < f64::from(peak(&input)) / rms(&input));
        // The auto filter's LFO sweeps a low-pass over a 2 kHz tone: it comes and goes twice a second.
        let (swept, _) = run(json!([{ "id": "x", "kind": "autofilter", "cutoff": 1500, "depth": 1400, "rate": 2 }]), &sine(2_000.0, 48_000));
        let windows: Vec<f64> = (0..8).map(|k| rms(&swept[k * 6_000..(k + 1) * 6_000])).collect();
        let (lo, hi) = windows.iter().fold((f64::MAX, 0.0f64), |(a, b), x| (a.min(*x), b.max(*x)));
        assert!(hi > 3.0 * lo, "{windows:?}");
        // With no depth it is a plain low-pass.
        let (still, _) = run(json!([{ "id": "x", "kind": "autofilter", "cutoff": 500, "depth": 0 }]), &sine(4_000.0, 48_000));
        assert!(rms(&still[4_800..]) < 0.1 * rms(&sine(4_000.0, 48_000)));
        // Their settings can be moved.
        for (kind, setting) in [("saturator", "drive"), ("saturator", "shape"), ("saturator", "output"), ("autofilter", "cutoff"), ("autofilter", "depth"), ("chorus", "rate"), ("phaser", "mix"), ("limiter", "gain")] {
            let fx = [json!({ "id": "x", "kind": kind })];
            assert!(Chain::new(&fx, RATE, 0.5, false).unwrap().aim(&fx, "x", setting, 0.5).is_some(), "{kind} {setting}");
        }
    }

    #[test]
    fn echo_repeats_at_its_times_ping_pongs_and_its_settings_can_be_moved() {
        // A click, then silence: at 120 bpm (0.5 s a beat) a 1/8 echo (2 sixteenths) comes 0.25 s later.
        let mut input = vec![0.0f32; 48_000];
        input[0] = 1.0;
        let echo = |fx: Value| {
            let mut chain = Chain::new(std::slice::from_ref(&fx), RATE, 0.5, false).unwrap();
            let (mut l, mut r) = (input.clone(), input.clone());
            chain.process(&mut l, &mut r, f64::from(RATE));
            (l, r)
        };
        let peak_at = |x: &[f32], from: usize, to: usize| (from..to).max_by(|a, b| x[*a].abs().total_cmp(&x[*b].abs())).unwrap();
        let (l, _) = echo(json!({ "id": "e", "kind": "echo", "left": 2, "filter": false, "feedback": 0.5, "mix": 1 }));
        let first = peak_at(&l, 100, 18_000);
        assert!((first as i64 - 12_000).abs() < 50, "{first}");
        // The next repeat half as loud, again 0.25 s on.
        let second = peak_at(&l, 18_000, 30_000);
        assert!((second as i64 - 24_000).abs() < 80 && l[second].abs() < l[first].abs() * 0.7, "{second}");
        // Free time in milliseconds.
        let (l, _) = echo(json!({ "id": "e", "kind": "echo", "sync": false, "leftMs": 100, "filter": false, "mix": 1 }));
        assert!((peak_at(&l, 100, 9_000) as i64 - 4_800).abs() < 50);
        // Ping Pong: the first echo on the left, the next on the right.
        let (l, r) = echo(json!({ "id": "e", "kind": "echo", "mode": "pingpong", "left": 2, "filter": false, "feedback": 0.8, "mix": 1 }));
        let a = 11_900..12_100;
        let b = 23_900..24_100;
        let level = |x: &[f32], w: std::ops::Range<usize>| x[w].iter().fold(0.0f32, |m, v| m.max(v.abs()));
        assert!(level(&l, a.clone()) > 5.0 * level(&r, a.clone()));
        assert!(level(&r, b.clone()) > 5.0 * level(&l, b));
        assert!(l.iter().chain(&r).all(|v| v.is_finite()));
        // Full feedback with reverb, noise and wobble stays bounded.
        let (l, _) = echo(json!({ "id": "e", "kind": "echo", "feedback": 1, "reverb": 1, "reverbAt": "feedback", "noise": 1, "wobble": 1, "modDelay": 1, "x4": true, "mix": 1 }));
        assert!(l.iter().all(|v| v.is_finite() && v.abs() < 8.0));
        // Below full feedback the echoes die away, even ping-ponging through resonant filters with a room in the loop.
        let tone: Vec<f32> = (0..48_000 * 6).map(|i| if i < 24_000 { ((TAU * 330.0 * f64::from(i) / f64::from(RATE)).sin() * 0.5) as f32 } else { 0.0 }).collect();
        let mut chain = Chain::new(&[json!({ "id": "e", "kind": "echo", "mode": "pingpong", "left": 3, "feedback": 0.6, "hp": 200, "lp": 5000, "hpRes": 0.5, "lpRes": 0.5, "reverb": 0.5, "reverbAt": "feedback", "mix": 1 })], RATE, 0.5, false).unwrap();
        let (mut l, mut r) = (tone.clone(), tone);
        chain.process(&mut l, &mut r, f64::from(RATE));
        assert!(rms(&l[48_000 * 5..]) < 0.25 * rms(&l[24_000..48_000]), "{} {}", rms(&l[48_000 * 5..]), rms(&l[24_000..48_000]));
        for setting in ["feedback", "reverb", "modDelay", "output", "mix"] {
            let fx = [json!({ "id": "e", "kind": "echo" })];
            assert!(Chain::new(&fx, RATE, 0.5, false).unwrap().aim(&fx, "e", setting, 0.5).is_some(), "{setting}");
        }
    }

    #[test]
    fn echo_ducks_under_its_input_and_its_gate_keeps_quiet_sound_out() {
        let tone: Vec<f32> = (0..48_000).map(|i| ((TAU * 220.0 * f64::from(i) / f64::from(RATE)).sin() * 0.5) as f32).collect();
        let run = |fx: Value, input: &[f32]| {
            let mut chain = Chain::new(std::slice::from_ref(&fx), RATE, 0.5, false).unwrap();
            let (mut l, mut r) = (input.to_vec(), input.to_vec());
            chain.process(&mut l, &mut r, f64::from(RATE));
            l
        };
        let open = run(json!({ "id": "e", "kind": "echo", "left": 2, "mix": 1 }), &tone);
        let ducked = run(json!({ "id": "e", "kind": "echo", "left": 2, "mix": 1, "duck": true, "duckThreshold": -40 }), &tone);
        assert!(rms(&ducked[24_000..]) < 0.5 * rms(&open[24_000..]));
        let quiet: Vec<f32> = tone.iter().map(|v| v * 0.01).collect();
        let gated = run(json!({ "id": "e", "kind": "echo", "left": 2, "mix": 1, "gate": true, "gateThreshold": -20 }), &quiet);
        assert!(rms(&gated[24_000..]) < 1e-4);
    }

    #[test]
    fn drum_buss_drives_the_sound_passes_it_at_mix_0_and_its_settings_can_be_moved() {
        let input = sine(80.0, 48_000);
        let (dry, _) = run(json!([{ "id": "b", "kind": "drumbuss", "mix": 0 }]), &input);
        assert!(dry.iter().zip(&input).all(|(a, b)| (a - b).abs() < 1e-6));
        let (wet, _) = run(json!([{ "id": "b", "kind": "drumbuss", "drive": 0.8, "type": "hard", "boom": 0.5, "comp": true }]), &input);
        assert!(wet.iter().zip(&input).any(|(a, b)| (a - b).abs() > 1e-2));
        assert!(wet.iter().all(|x| x.is_finite()) && peak(&wet) < 4.0);
        // Trim and Output turn it down.
        let (quiet, _) = run(json!([{ "id": "b", "kind": "drumbuss", "output": -12 }]), &input);
        let (loud, _) = run(json!([{ "id": "b", "kind": "drumbuss" }]), &input);
        assert!(rms(&quiet) < 0.4 * rms(&loud));
        for setting in ["drive", "transients", "boom", "output", "mix"] {
            let fx = [json!({ "id": "b", "kind": "drumbuss" })];
            assert!(Chain::new(&fx, RATE, 0.5, false).unwrap().aim(&fx, "b", setting, 0.5).is_some(), "{setting}");
        }
    }

    #[test]
    fn filter_tails_fall_to_silence_without_denormals() {
        let mut input = sine(330.0, 48_000);
        input.resize(48_000 * 8, 0.0);
        for kind in ["phaser", "autofilter"] {
            let (l, r) = run(json!([{ "id": "x", "kind": kind }]), &input);
            assert!(l.iter().chain(&r).all(|x| !x.is_subnormal()), "{kind}");
            assert!(l[48_000 * 7..].iter().chain(&r[48_000 * 7..]).all(|x| *x == 0.0), "{kind}");
        }
    }

    #[test]
    fn a_delay_echoes_a_beat_later_each_quieter_and_switched_off_does_nothing() {
        let mut click = vec![0.0f32; 96_000];
        click[0] = 1.0;
        let fx = json!([{ "id": "fx1", "kind": "delay", "on": true, "time": 1, "feedback": 0.5, "mix": 1 }]);
        let (l, r) = run(fx, &click);
        assert_eq!(l, r);
        // No dry at mix 1 (all wet, as Live's Dry/Wet), the first echo one beat (0.5 s) later at full, the next at half.
        assert!(l[0].abs() < 1e-6);
        assert!((l[24_000] - 1.0).abs() < 1e-6, "{}", l[24_000]);
        // The second comes round the loop, so 128 samples later as Web Audio has it.
        assert!((l[48_128] - 0.5).abs() < 1e-6, "{}", l[48_128]);
        assert!((l[72_256] - 0.25).abs() < 1e-6, "{}", l[72_256]);
        assert!(l[1..24_000].iter().all(|x| x.abs() < 1e-9));
        let off = json!([{ "id": "fx1", "kind": "delay", "on": false, "time": 1, "feedback": 0.5, "mix": 1 }]);
        assert!(Chain::new(off.as_array().unwrap(), RATE, 0.5, false).is_none());
    }

    #[test]
    fn delays_and_echoes_in_beats_follow_the_tempo_as_it_plays_and_in_seconds_they_dont() {
        // Built for 120 (half a second a beat), played where the song is at 60 or 240.
        let mut click = vec![0.0f32; 60_000];
        click[0] = 1.0;
        let at_tempo = |fx: Value, bpm: f64| {
            let mut chain = Chain::new(std::slice::from_ref(&fx), RATE, 0.5, false).unwrap();
            let (mut l, mut r) = (click.clone(), click.clone());
            let per = bpm / 60.0 / f64::from(RATE);
            let mut done = 0;
            while done < l.len() {
                let m = (l.len() - done).min(1024);
                chain.set_clock(done as f64 * per, per);
                chain.process(&mut l[done..done + m], &mut r[done..done + m], f64::from(RATE));
                done += m;
            }
            l
        };
        let peak = |x: &[f32], from: usize| (from..x.len()).max_by(|a, b| x[*a].abs().total_cmp(&x[*b].abs())).unwrap();
        // A beat's delay: a second at 60, a quarter of one at 240; a delay in seconds stays where it is.
        let beat = json!({ "id": "d", "kind": "delay", "time": 1, "feedback": 0, "mix": 1 });
        assert_eq!(peak(&at_tempo(beat.clone(), 60.0), 100), 48_000);
        assert_eq!(peak(&at_tempo(beat.clone(), 240.0)[..30_000], 100), 12_000);
        assert_eq!(peak(&at_tempo(beat, 120.0)[..30_000], 100), 24_000);
        // A chorus's few milliseconds are in seconds: the same at any tempo.
        let chorus = json!({ "id": "c", "kind": "chorus", "mode": "vibrato", "depth": 0, "mix": 1 });
        assert_eq!(at_tempo(chorus.clone(), 240.0), at_tempo(chorus, 120.0));
        // Echo's synced eighth: 0.25 s at 120, 0.125 s at 240 (once it has glided there); free in ms, 0.1 s whatever the tempo.
        let eighth = json!({ "id": "e", "kind": "echo", "left": 2, "filter": false, "feedback": 0, "mix": 1 });
        let near = |got: usize, want: i64| (got as i64 - want).abs() < 60;
        let fast = peak(&at_tempo(eighth.clone(), 240.0)[..10_000], 100);
        assert!(near(fast, 6_000), "{fast}");
        let fast = peak(&at_tempo(eighth, 120.0)[..20_000], 100);
        assert!(near(fast, 12_000), "{fast}");
        let ms = json!({ "id": "e", "kind": "echo", "sync": false, "leftMs": 100, "filter": false, "feedback": 0, "mix": 1 });
        let free = peak(&at_tempo(ms, 240.0)[..10_000], 100);
        assert!(near(free, 4_800), "{free}");
    }

    #[test]
    fn an_eq_cut_takes_the_lows_down_and_leaves_the_highs() {
        let fx = json!([{ "id": "fx1", "kind": "eq", "on": true, "low": -18, "lowFreq": 200, "mid": 0, "midFreq": 1000, "midQ": 1, "high": 0, "highFreq": 6000 }]);
        let low = run(fx.clone(), &sine(60.0, 48_000)).0;
        let high = run(fx, &sine(4000.0, 48_000)).0;
        let ratio_db = |s: &[f32]| 20.0 * (rms(&s[24_000..]) / rms(&sine(60.0, 48_000)[24_000..])).log10();
        assert!(ratio_db(&low) < -15.0, "{}", ratio_db(&low));
        assert!(ratio_db(&high).abs() < 1.0, "{}", ratio_db(&high));
    }

    #[test]
    fn a_compressor_turns_a_loud_sound_down_more_than_a_quiet_one() {
        let fx = json!([{ "id": "fx1", "kind": "compressor", "on": true, "threshold": -30, "ratio": 8, "attack": 0.003, "release": 0.25, "makeup": 0 }]);
        let loud = sine(200.0, 48_000);
        let quiet: Vec<f32> = loud.iter().map(|x| x * 0.01).collect();
        let gain = |input: &[f32]| rms(&run(fx.clone(), input).0[24_000..]) / rms(&input[24_000..]);
        assert!(gain(&loud) < 0.5 * gain(&quiet), "{} {}", gain(&loud), gain(&quiet));
    }

    #[test]
    fn a_reverb_rings_on_in_stereo_after_the_sound_stops() {
        let fx = json!([{ "id": "fx1", "kind": "reverb", "on": true, "size": 1, "damp": 0.4, "mix": 1 }]);
        let mut burst = sine(300.0, 96_000);
        burst[4800..].fill(0.0);
        let (l, r) = run(fx, &burst);
        assert!(rms(&l[24_000..30_000]) > 1e-3 && rms(&r[24_000..30_000]) > 1e-3);
        assert!(l != r, "the room is different left and right");
        assert!(rms(&l[60_000..]) < 1e-4, "gone after its size");
    }

    #[test]
    fn a_device_lfo_moves_a_filter_and_its_sound_passes_the_ceiling() {
        let device = json!({ "name": "Wah", "parts": [
            { "id": "in", "kind": "input" }, { "id": "f", "kind": "filter", "type": "lowpass", "cutoff": 800, "resonance": 0.7, "gain": 0 },
            { "id": "w", "kind": "lfo", "rate": 2, "depth": 700, "shape": "sine" }, { "id": "out", "kind": "output" }
        ], "cables": [["in", "f"], ["w", "f.cutoff"], ["f", "out"]], "controls": [] });
        let fx = json!([{ "id": "fx1", "kind": "device", "on": true, "device": device }]);
        let (l, _) = run(fx, &sine(1200.0, 48_000));
        // The cutoff swings 100 to 1500 Hz twice a second: the 1200 Hz tone comes and goes.
        let windows: Vec<f64> = (0..8).map(|k| rms(&l[k * 6000..(k + 1) * 6000])).collect();
        let (lo, hi) = windows.iter().fold((f64::MAX, 0.0f64), |(a, b), x| (a.min(*x), b.max(*x)));
        assert!(hi > 3.0 * lo, "{windows:?}");
        assert!(l.iter().all(|x| x.abs() <= 1.0));
    }

    #[test]
    fn a_tracks_pan_keeps_each_side_to_its_own_channel() {
        assert_eq!(balance(0.3, 0.7, 0.0), (0.3, 0.7));
        let (l, r) = balance(1.0, 1.0, 1.0);
        assert!(l.abs() < 1e-12 && (r - std::f64::consts::SQRT_2).abs() < 1e-12);
        let (l, r) = balance(1.0, 0.0, 1.0);
        assert!(l.abs() < 1e-12 && r.abs() < 1e-12, "the far channel is not folded in");
    }

    /// A held sound's level through `fx`, song playing at 120, read in the 10 ms from each of `beats`.
    fn at_beats(fx: &Value, beats: &[f64], notes: &[f64]) -> Vec<f32> {
        let mut chain = Chain::new(std::slice::from_ref(fx), RATE, 0.5, false).unwrap();
        let n = 48_000 * 2;
        let saw = |hz: f64| (0..n).map(|i| ((f64::from(i) * hz / 48_000.0).fract() * 0.5 - 0.25) as f32).collect::<Vec<f32>>();
        let (mut l, mut r) = (saw(110.0), saw(110.0));
        for (k, (l, r)) in l.chunks_mut(1000).zip(r.chunks_mut(1000)).enumerate() {
            for at in notes.iter().map(|b| (b * 24_000.0) as usize).filter(|at| at / 1000 == k) {
                chain.note(at % 1000);
            }
            chain.set_clock(k as f64 * 1000.0 / 24_000.0, 1.0 / 24_000.0);
            chain.process(l, r, 48_000.0);
        }
        beats.iter().map(|b| l[(b * 24_000.0) as usize..][..480].iter().fold(0.0f32, |p, x| p.max(x.abs()))).collect()
    }

    #[test]
    fn a_pump_is_down_on_each_beat_and_back_after_its_length() {
        let got = at_beats(&json!({ "id": "p", "kind": "pump", "amount": 0.8, "length": 0.5, "rate": 4 }), &[1.0, 1.25, 1.6, 2.0, 2.6], &[]);
        assert!(got[0] < 0.08 && got[3] < 0.08, "{got:?}");
        assert!(got[1] > 0.1 && got[1] < 0.2, "{got:?}");
        assert!(got[2] > 0.24 && got[4] > 0.24, "{got:?}");
        // Every two beats, it is left alone on the ones between.
        let half = at_beats(&json!({ "id": "p", "kind": "pump", "amount": 0.8, "length": 0.5, "rate": 8 }), &[1.2, 2.0], &[]);
        assert!(half[0] > 0.24 && half[1] < 0.08, "{half:?}");
        // At none of it, or with no song playing, the sound passes as it came.
        let input: Vec<f32> = (0..4800).map(|i| (i as f32 * 0.02).sin() * 0.3).collect();
        assert_eq!(run_fx(&json!({ "id": "p", "kind": "pump" }), &input), input);
    }

    /// Two seconds of `input` through one effect at 120 bpm from beat 0, both channels.
    fn round(fx: &Value, input: impl Fn(usize) -> f32) -> (Vec<f32>, Vec<f32>) {
        let mut chain = Chain::new(std::slice::from_ref(fx), RATE, 0.5, false).unwrap();
        let mut l: Vec<f32> = (0..96_000).map(input).collect();
        let mut r = l.clone();
        for (k, (l, r)) in l.chunks_mut(1000).zip(r.chunks_mut(1000)).enumerate() {
            chain.set_clock(k as f64 * 1000.0 / 24_000.0, 1.0 / 24_000.0);
            chain.process(l, r, 48_000.0);
        }
        (l, r)
    }
    fn loud(x: &[f32]) -> f64 {
        (x.iter().map(|v| f64::from(*v).powi(2)).sum::<f64>() / x.len() as f64).sqrt()
    }

    #[test]
    fn a_beat_shaper_moves_volume_pan_and_filter_along_its_curves() {
        let tone = |hz: f64| move |i: usize| ((i as f64 * hz * std::f64::consts::TAU / 48_000.0).sin() * 0.5) as f32;
        // A gate: open for the first half of each beat.
        let gate = json!({ "id": "s", "kind": "beatshaper", "rate": 4, "smooth": 0, "curves": { "volume": [{"beat":0,"value":1},{"beat":0.5,"value":1},{"beat":0.5,"value":0},{"beat":1,"value":0}] } });
        let (l, _) = round(&gate, tone(200.0));
        assert!(loud(&l[25_000..34_000]) > 0.34 && loud(&l[37_000..47_500]) < 0.002, "{} {}", loud(&l[25_000..34_000]), loud(&l[37_000..47_500]));
        // Left, then right.
        let (l, r) = round(&json!({ "id": "s", "kind": "beatshaper", "rate": 8, "curves": { "pan": [{"beat":0,"value":0},{"beat":0.5,"value":0},{"beat":0.5,"value":1}] } }), tone(200.0));
        assert!(loud(&r[2_000..23_000]) < 0.002 && loud(&l[26_000..47_000]) < 0.002 && loud(&l[2_000..23_000]) > 0.34);
        // Closed at the bottom of the filter's curve, thin at its top, and left alone in the middle.
        let at = |v: f64, hz: f64| loud(&round(&json!({ "id": "s", "kind": "beatshaper", "curves": { "filter": [{"beat":0,"value":v}] } }), tone(hz)).0[24_000..]);
        assert!(at(0.1, 4_000.0) < 0.01 && at(0.1, 60.0) > 0.3);
        assert!(at(0.9, 60.0) < 0.01 && at(0.9, 9_000.0) > 0.3);
        assert!((at(0.5, 1_000.0) - 0.5 / 2f64.sqrt()).abs() < 0.001);
    }

    #[test]
    fn a_beat_shaper_plays_moments_of_the_round_again() {
        // Every sample says where in the song it is, so what is heard says which moment it came from.
        let ramp = |i: usize| i as f32 / 96_000.0;
        let heard = |time: Value| round(&json!({ "id": "s", "kind": "beatshaper", "rate": 8, "curves": { "time": time } }), ramp).0;
        let beat = 24_000;
        // As drawn from corner to corner, nothing changes.
        let same = heard(json!([{"beat":0,"value":0},{"beat":1,"value":1}]));
        assert!(same.iter().enumerate().all(|(i, v)| (v - ramp(i)).abs() < 1e-3));
        // The first quarter of the round again and again: a stutter.
        let stutter = heard(json!([{"beat":0,"value":0},{"beat":0.25,"value":0.25},{"beat":0.25,"value":0},{"beat":0.5,"value":0.25},{"beat":0.5,"value":0},{"beat":1,"value":0.5}]));
        assert!((stutter[beat / 2 + 3_000] - ramp(3_000)).abs() < 1e-3, "{}", stutter[beat / 2 + 3_000]);
        assert!((stutter[2 * beat + beat / 2 + 3_000] - ramp(2 * beat + 3_000)).abs() < 1e-3);
        // Its first half forward, then that half backwards.
        let back = heard(json!([{"beat":0,"value":0},{"beat":0.5,"value":0.5},{"beat":1,"value":0}]));
        assert!((back[beat + 6_000] - ramp(beat - 6_000)).abs() < 1e-3, "{}", back[beat + 6_000]);
        // A moment that hasn't come yet is the one now.
        let ahead = heard(json!([{"beat":0,"value":1}]));
        assert!(ahead.iter().enumerate().all(|(i, v)| (v - ramp(i)).abs() < 1e-3));
    }

    #[test]
    fn a_beat_shaper_on_one_band_leaves_the_others_alone() {
        let two = |i: usize| { let t = i as f64 * std::f64::consts::TAU / 48_000.0; ((t * 50.0).sin() * 0.3 + (t * 6_000.0).sin() * 0.3) as f32 };
        let off = json!([{"beat":0,"value":0}]);
        let (l, _) = round(&json!({ "id": "s", "kind": "beatshaper", "band": "high", "highFreq": 1500, "curves": { "volume": off } }), two);
        let (whole, one) = (loud(&(24_000..48_000).map(two).collect::<Vec<_>>()), 0.3 / 2f64.sqrt());
        assert!((loud(&l[24_000..48_000]) - one).abs() < 0.03 && whole > 0.29, "{}", loud(&l[24_000..48_000]));
        // With nothing drawn, or none of it, the bands together are the sound that came in.
        for more in [json!({ "id": "s", "kind": "beatshaper", "band": "mid" }), json!({ "id": "s", "kind": "beatshaper", "band": "mid", "amount": 0, "curves": { "volume": off } })] {
            let (l, _) = round(&more, two);
            assert!(l.iter().enumerate().all(|(i, v)| (v - two(i)).abs() < 1e-6));
        }
    }

    #[test]
    fn a_beat_shapers_steps_and_jumps_do_not_click() {
        // A low tone has no edges of its own: anything sharper came from the effect.
        let low = |i: usize| ((i as f64 * 60.0 * std::f64::consts::TAU / 48_000.0).sin() * 0.5) as f32;
        let step = |x: &[f32]| x.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0f32, f32::max);
        let (l, _) = round(&json!({ "id": "s", "kind": "beatshaper", "rate": 4, "curves": { "time": [{"beat":0,"value":0},{"beat":0.3,"value":0.3},{"beat":0.3,"value":0},{"beat":1,"value":0.7}] } }), low);
        assert!(step(&l) < 0.02, "{}", step(&l));
        let (l, _) = round(&json!({ "id": "s", "kind": "beatshaper", "rate": 4, "curves": { "volume": [{"beat":0,"value":1},{"beat":0.5,"value":1},{"beat":0.5,"value":0}] } }), low);
        assert!(step(&l) < 0.03, "{}", step(&l));
    }

    /// How much of `x` is at `hz` (one bin of a Fourier transform).
    fn tone(x: &[f32], hz: f64) -> f64 {
        let (mut re, mut im) = (0.0, 0.0);
        for (i, v) in x.iter().enumerate() {
            let a = TAU * hz * i as f64 / f64::from(RATE);
            re += f64::from(*v) * a.cos();
            im += f64::from(*v) * a.sin();
        }
        (re * re + im * im).sqrt() / x.len() as f64
    }

    #[test]
    fn a_talk_box_says_its_vowels_as_loud_as_what_comes_in() {
        let saw: Vec<f32> = (0..48_000).map(|i| ((f64::from(i) * 110.0 / 48_000.0).fract() * 0.5 - 0.25) as f32).collect();
        let say = |mouth: f64| run_fx(&json!({ "id": "t", "kind": "talkbox", "from": "ee", "to": "ah", "moves": "hand", "mouth": mouth, "drive": 0 }), &saw)[24_000..].to_vec();
        let (ee, ah) = (say(0.0), say(1.0));
        // "ee" is strong near 270 and 2290 Hz, "ah" near 730 and 1090.
        assert!(tone(&ee, 220.0) > tone(&ah, 220.0) * 3.0);
        assert!(tone(&ee, 2310.0) > tone(&ah, 2310.0) * 2.0, "{} {}", tone(&ee, 2310.0), tone(&ah, 2310.0));
        assert!(tone(&ah, 770.0) > tone(&ee, 770.0) * 5.0);
        let rms = |x: &[f32]| (x.iter().map(|v| f64::from(v * v)).sum::<f64>() / x.len() as f64).sqrt();
        for said in [&ee, &ah] {
            assert!((rms(said) / rms(&saw[24_000..]) - 1.0).abs() < 0.1, "{}", rms(said));
        }
    }

    #[test]
    fn an_ensemble_spreads_a_mono_sound_and_keeps_its_lows_in_the_middle() {
        let apart = |hz: f64| {
            let fx = json!({ "id": "c", "kind": "chorus", "mode": "ensemble", "rate": 0.8, "depth": 0.004, "mix": 1 });
            let mut chain = Chain::new(std::slice::from_ref(&fx), RATE, 0.5, false).unwrap();
            let mut l: Vec<f32> = (0..96_000).map(|i| (TAU * hz * f64::from(i) / 48_000.0).sin() as f32 * 0.3).collect();
            let mut r = l.clone();
            chain.process(&mut l, &mut r, 48_000.0);
            let power = |x: &mut dyn Iterator<Item = f32>| x.map(|v| f64::from(v * v)).sum::<f64>();
            let side = power(&mut l[9_600..].iter().zip(&r[9_600..]).map(|(a, b)| a - b));
            (side / power(&mut l[9_600..].iter().zip(&r[9_600..]).map(|(a, b)| a + b)), power(&mut l[9_600..].iter().copied()) / (86_400.0 * 0.045))
        };
        let ((high, loud), (low, _)) = (apart(900.0), apart(45.0));
        assert!(high > 0.3, "{high}");
        assert!(low < 0.02, "{low}");
        assert!(loud > 0.5 && loud < 2.0, "{loud}");
    }

    #[test]
    fn a_talk_box_moves_with_each_note_it_is_told_of() {
        let fx = json!({ "id": "t", "kind": "talkbox", "from": "oo", "to": "ah", "moves": "note", "time": 4, "drive": 0 });
        let mut chain = Chain::new(std::slice::from_ref(&fx), RATE, 0.5, false).unwrap();
        let mut l: Vec<f32> = (0..72_000).map(|i| ((f64::from(i) * 110.0 / 48_000.0).fract() * 0.5 - 0.25) as f32).collect();
        let mut r = l.clone();
        // One note at the start, the next at a second and a half less a bit, in blocks that are not whole pieces.
        for (k, (l, r)) in l.chunks_mut(1000).zip(r.chunks_mut(1000)).enumerate() {
            if k == 0 || k == 36 {
                chain.note(0);
            }
            chain.process(l, r, 48_000.0);
        }
        // Said "ah" by the end of the first, back at "oo" as the second starts.
        assert!(tone(&l[28_000..36_000], 770.0) > tone(&l[36_100..38_500], 770.0) * 2.0);
        let mut starts = [0; STARTS];
        starts[1] = 0b101;
        assert_eq!(take(&mut starts, 100), 0);
        assert_eq!(take(&mut starts, 128), 0b101 << 28);
    }

    #[test]
    fn a_stereo_panner_moves_the_far_side_over() {
        assert_eq!(pan(1.0, 1.0, -1.0, true), (2.0, 0.0));
        let (l, r) = pan(1.0, 1.0, -1.0, false);
        assert!((l - 1.0).abs() < 1e-12 && r.abs() < 1e-12);
    }
}
