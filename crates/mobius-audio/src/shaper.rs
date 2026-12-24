//! Beat Shaper: curves drawn over one round of the beat, each moving one thing about a track's sound: its volume, its
//! filter, where it sits left to right, how wide it is, how driven, and which moment of the round is heard, so that a
//! drawn step stutters, a falling line plays backwards and a line that levels off slows to a stop. All of the sound, or
//! only its lows, middle or highs. It goes round with the song, or from each kick of another track (as Pump does).
use crate::pump::KickEar;
use crate::song::{bend, AutoPoint};
use serde_json::Value;
use std::f64::consts::PI;

/// The most points a curve keeps.
const MOST_POINTS: usize = 64;
/// How often the curves are read, in samples: well under a millisecond.
const STEP: u32 = 8;
/// How long two moments cross over where the time curve jumps, in seconds.
const CROSS: f64 = 0.004;

/// One curve over the round, from 0 to 1 along it.
struct Lane(Vec<AutoPoint>);

impl Lane {
    fn read(p: &Value, name: &str) -> Option<Lane> {
        let mut points: Vec<AutoPoint> = p
            .get("curves")?
            .get(name)?
            .as_array()?
            .iter()
            .filter_map(|v| serde_json::from_value::<AutoPoint>(v.clone()).ok())
            .filter(|a| a.beat.is_finite() && a.value.is_finite() && a.curve.is_finite())
            .map(|a| AutoPoint { beat: a.beat.clamp(0.0, 1.0), value: a.value.clamp(0.0, 1.0), curve: a.curve })
            .take(MOST_POINTS)
            .collect();
        points.sort_by(|a, b| a.beat.total_cmp(&b.beat));
        (!points.is_empty()).then_some(Lane(points))
    }

    fn at(&self, t: f64) -> f64 {
        let next = self.0.partition_point(|p| p.beat <= t);
        if next == 0 {
            return self.0[0].value;
        }
        let a = self.0[next - 1];
        match self.0.get(next) {
            None => a.value,
            Some(b) => a.value + bend((t - a.beat) / (b.beat - a.beat), a.curve) * (b.value - a.value),
        }
    }
}

/// A state-variable filter's memory for two channels, giving its low and high side at once.
#[derive(Default, Clone, Copy)]
struct Svf {
    a: [f64; 2],
    b: [f64; 2],
}

impl Svf {
    /// `g` its tuning and `k` its damping; back come the lows and the highs.
    fn run(&mut self, ch: usize, x: f64, g: f64, k: f64) -> (f64, f64) {
        let h = 1.0 / (1.0 + g * (g + k));
        let v1 = h * (self.a[ch] + g * (x - self.b[ch]));
        let v2 = self.b[ch] + g * v1;
        self.a[ch] = 2.0 * v1 - self.a[ch];
        self.b[ch] = 2.0 * v2 - self.b[ch];
        if self.a[ch].abs() < 1e-20 {
            self.a[ch] = 0.0;
        }
        if self.b[ch].abs() < 1e-20 {
            self.b[ch] = 0.0;
        }
        (v2, x - k * v1 - v2)
    }
}

fn tuned(hz: f64, rate: f64) -> f64 {
    (PI * hz.clamp(10.0, rate * 0.45) / rate).tan()
}

/// Which part of the sound the curves move: under `low`, over `high`, between them, or all of it.
enum Band {
    All,
    Low(f64),
    High(f64),
    Mid(f64, f64),
}

/// The sound of the round so far, to play any moment of it again.
struct Time {
    lane: Lane,
    heard: Vec<[f32; 2]>,
    /// Samples written, and where the round began among them.
    now: u64,
    round: u64,
    /// Where it plays from, and what it is crossing over from.
    head: f64,
    from: Option<(f64, f64)>,
}

impl Time {
    /// The sound at a moment, between two samples.
    fn sound(&self, at: f64) -> [f64; 2] {
        let whole = at.floor();
        let f = at - whole;
        let len = self.heard.len() as u64;
        let (a, b) = (self.heard[(whole as u64 % len) as usize], self.heard[((whole as u64 + 1).min(self.now) % len) as usize]);
        [0, 1].map(|c| f64::from(a[c]) + f * (f64::from(b[c]) - f64::from(a[c])))
    }

    /// Hears a sample `into` (0 to 1) of the way round, `long` samples a round, and gives the moment the curve asks for.
    fn process(&mut self, x: [f64; 2], into: f64, long: f64, rate: f64) -> [f64; 2] {
        let len = self.heard.len() as u64;
        self.heard[(self.now % len) as usize] = x.map(|v| v as f32);
        let done = (into * long).round() as u64;
        // A new round, or the song has moved: what was heard before this one began isn't in it.
        if done.abs_diff(self.now - self.round) > 32 {
            self.round = self.now.saturating_sub(done);
        }
        let oldest = (self.now + 2).saturating_sub(len) as f64;
        let want = (self.round as f64 + self.lane.at(into) * long).clamp(oldest, self.now as f64);
        if (want - self.head).abs() > 48.0 + 8.0 * (long / rate) {
            // Still crossing, it goes on from where that was: two at most are heard at once.
            self.from = Some((self.head + 1.0, 0.0));
        }
        self.head = want;
        let mut out = self.sound(want);
        if let Some((at, way)) = self.from {
            let old = self.sound(at.clamp(oldest, self.now as f64));
            let (a, b) = (way * PI / 2.0).sin_cos();
            out = [0, 1].map(|c| out[c] * a * a + old[c] * b * b);
            let way = way + 1.0 / (CROSS * rate);
            self.from = (way < 1.0).then_some((at + 1.0, way));
        }
        self.now += 1;
        out
    }
}

/// Beat Shaper: `curves` by name, `rate` sixteenths a round, the `band` it moves; its amount, smoothing and resonance rest in the part's `rest`.
pub struct Shaper {
    /// A round, in beats.
    every: f64,
    seconds_per_beat: f64,
    band: Band,
    split: [Svf; 2],
    kick: Option<KickEar>,
    since: f64,
    /// Volume, filter, pan, width and drive: each curve, where it is now and where it is going.
    lanes: [Option<Lane>; 5],
    now: [f64; 5],
    aim: [f64; 5],
    tune: [f64; 2],
    wait: u32,
    started: bool,
    lows: Svf,
    highs: Svf,
    time: Option<Box<Time>>,
}

/// Where each lane leaves the sound alone.
const LEFT_ALONE: [f64; 5] = [1.0, 0.5, 0.5, 0.5, 0.0];

impl Shaper {
    pub fn new(p: &Value, seconds_per_beat: f64, rate: f64) -> Shaper {
        let n = |name: &str, or: f64| p.get(name).and_then(Value::as_f64).filter(|v| v.is_finite()).unwrap_or(or);
        let every = n("rate", 4.0).clamp(1.0, 64.0) / 4.0;
        let (low, high) = (n("lowFreq", 200.0).clamp(40.0, 1_000.0), n("highFreq", 3_000.0).clamp(1_000.0, 12_000.0));
        let band = match p.get("band").and_then(Value::as_str) {
            Some("low") => Band::Low(tuned(low, rate)),
            Some("high") => Band::High(tuned(high, rate)),
            Some("mid") => Band::Mid(tuned(low, rate), tuned(high, rate)),
            _ => Band::All,
        };
        // Room for a round at a tempo that slows to two thirds along the song; past that the oldest of it is let go.
        let long = (every * seconds_per_beat * rate * 1.5) as usize + 4_096;
        let time = Lane::read(p, "time").map(|lane| Box::new(Time { lane, heard: vec![[0.0; 2]; long.min((rate * 60.0) as usize)], now: 0, round: 0, head: 0.0, from: None }));
        Shaper {
            every,
            seconds_per_beat,
            band,
            split: [Svf::default(); 2],
            kick: None,
            since: f64::INFINITY,
            lanes: ["volume", "filter", "pan", "width", "drive"].map(|name| Lane::read(p, name)),
            now: LEFT_ALONE,
            aim: LEFT_ALONE,
            tune: [0.0; 2],
            wait: 0,
            started: false,
            lows: Svf::default(),
            highs: Svf::default(),
            time,
        }
    }

    /// Goes round from each kick of another track from now on, and rests at the curves' ends between them.
    pub fn follow(&mut self, rate: f64) {
        self.kick = Some(KickEar::new(rate));
    }

    /// One sample: `clock` is the beat and the beats a sample moves while the song plays, `key` the followed track.
    pub fn process(&mut self, (l, r): (f32, f32), clock: Option<(f64, f64)>, key: f32, [amount, smooth, resonance]: [f64; 3], rate: f64) -> (f32, f32) {
        let per = clock.map_or(1.0 / (rate * self.seconds_per_beat), |(_, per)| per);
        let into = if let Some(kick) = &mut self.kick {
            self.since += per;
            if kick.hear(key) {
                self.since = 0.0;
            }
            (self.since / self.every).min(1.0)
        } else if let Some((beat, _)) = clock {
            beat.rem_euclid(self.every) / self.every
        } else {
            // Stopped, the sound passes as it came.
            return (l, r);
        };
        let whole = [f64::from(l), f64::from(r)];
        let mut x = whole;
        match self.band {
            Band::All => {}
            Band::Low(g) => x = [0, 1].map(|c| self.split[0].run(c, whole[c], g, 2f64.sqrt()).0),
            Band::High(g) => x = [0, 1].map(|c| self.split[1].run(c, whole[c], g, 2f64.sqrt()).1),
            Band::Mid(a, b) => {
                x = [0, 1].map(|c| {
                    let over = self.split[0].run(c, whole[c], a, 2f64.sqrt()).1;
                    self.split[1].run(c, over, b, 2f64.sqrt()).0
                });
            }
        }
        // What isn't in the band goes on untouched, so together they are the sound that came in.
        let rest = [whole[0] - x[0], whole[1] - x[1]];
        let dry = x;
        if let Some(time) = &mut self.time {
            x = time.process(x, into, self.every / per.max(1e-12), rate);
        }

        if self.wait == 0 {
            self.wait = STEP;
            for (aim, lane) in self.aim.iter_mut().zip(&self.lanes) {
                if let Some(lane) = lane {
                    *aim = lane.at(into);
                }
            }
            if !self.started {
                self.started = true;
                self.now = self.aim;
            }
            let v = self.now[1];
            self.tune = [tuned(20_000.0 * 0.003f64.powf((1.0 - 2.0 * v).max(0.0)), rate), tuned(20.0 * 400f64.powf((2.0 * v - 1.0).max(0.0)), rate)];
        }
        self.wait -= 1;
        // A step in a curve is taken over a millisecond, or up to thirty with Smooth, so it doesn't click.
        let glide = 1.0 - (-1.0 / ((0.001 + 0.03 * smooth.clamp(0.0, 1.0)) * rate)).exp();
        for (now, aim) in self.now.iter_mut().zip(&self.aim) {
            *now += (aim - *now) * glide;
        }
        let [volume, filter, pan, width, drive] = self.now;
        if self.lanes[4].is_some() {
            let g = 1.0 + drive * drive * 24.0;
            // As loud as it was, near enough: what drive adds is edge, not level.
            x = x.map(|v| (v * g).tanh() / g.powf(0.7));
        }
        if self.lanes[1].is_some() {
            let k = 2f64.sqrt() * (1.0 - 0.92 * resonance.clamp(0.0, 1.0));
            // Near the middle neither side is heard, so a curve at rest there leaves the sound alone.
            let (under, over) = (((0.5 - filter) * 24.0).clamp(0.0, 1.0), ((filter - 0.5) * 24.0).clamp(0.0, 1.0));
            for (c, v) in x.iter_mut().enumerate() {
                let lows = self.lows.run(c, *v, self.tune[0], k).0;
                let highs = self.highs.run(c, *v, self.tune[1], k).1;
                *v += under * (lows - *v) + over * (highs - *v);
            }
        }
        if self.lanes[3].is_some() {
            let (mid, side) = ((x[0] + x[1]) / 2.0, (x[0] - x[1]) / 2.0 * width * 2.0);
            x = [mid + side, mid - side];
        }
        if self.lanes[2].is_some() {
            x = [x[0] * (2.0 * (1.0 - pan)).min(1.0), x[1] * (2.0 * pan).min(1.0)];
        }
        if self.lanes[0].is_some() {
            x = x.map(|v| v * volume);
        }
        let amount = amount.clamp(0.0, 1.0);
        let out = [0, 1].map(|c| (rest[c] + dry[c] + amount * (x[c] - dry[c])) as f32);
        (out[0], out[1])
    }
}
