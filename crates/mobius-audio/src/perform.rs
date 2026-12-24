//! Playing with the whole song: what the Session view's pads and its Move pad do to everything heard, held for as long
//! as a hand is on them and gone when it lets go. The filter closes, the last half beat stutters, the song goes out on
//! its own echo, drops to silence, slows to a stop like a tape, or lifts off thinner and wetter; and Move leans it
//! darker or brighter with more room round it, both at once.
//!
//! The engine runs one for the hand at the window, after the song. A song also keeps what was played ([`Move`]), which
//! its renderer plays back through one of its own, so a take sounds in Arrange and in an export as it did in the room.
use serde::{Deserialize, Serialize};

/// The pads, in the order [`Hand::held`] has them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Pad {
    Close,
    Stutter,
    Echo,
    Out,
    Slow,
    Lift,
}
const PADS: usize = 6;

/// What a hand is doing: the pads held, and where on Move it is (`x` darker -1 to brighter 1, `y` room 0 to 1).
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Hand {
    pub held: [bool; PADS],
    pub x: f64,
    pub y: f64,
}

impl Hand {
    pub fn hold(&mut self, pad: Pad, on: bool) {
        self.held[pad as usize] = on;
    }

    /// Both hands at once: a pad either holds, and whichever leans Move further.
    #[must_use]
    pub fn with(mut self, other: Hand) -> Hand {
        for (a, b) in self.held.iter_mut().zip(other.held) {
            *a |= b;
        }
        if other.x.abs() > self.x.abs() {
            self.x = other.x;
        }
        self.y = self.y.max(other.y);
        self
    }
}

/// Something played with the whole song and kept in it (`main.moves`): a pad held from `start` for `length` beats, or a
/// path over Move, `points` of beat (from its start), x and y.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Move {
    Close { start: f64, length: f64 },
    Stutter { start: f64, length: f64 },
    Echo { start: f64, length: f64 },
    Out { start: f64, length: f64 },
    Slow { start: f64, length: f64 },
    Lift { start: f64, length: f64 },
    Path { start: f64, length: f64, #[serde(default)] points: Vec<(f64, f64, f64)> },
}

impl Move {
    fn part(&self) -> (f64, f64, Option<Pad>) {
        match *self {
            Move::Close { start, length } => (start, length, Some(Pad::Close)),
            Move::Stutter { start, length } => (start, length, Some(Pad::Stutter)),
            Move::Echo { start, length } => (start, length, Some(Pad::Echo)),
            Move::Out { start, length } => (start, length, Some(Pad::Out)),
            Move::Slow { start, length } => (start, length, Some(Pad::Slow)),
            Move::Lift { start, length } => (start, length, Some(Pad::Lift)),
            Move::Path { start, length, .. } => (start, length, None),
        }
    }
}

/// What the hand was doing at `beat`, from what was kept.
#[must_use]
pub fn hand_at(moves: &[Move], beat: f64) -> Hand {
    let mut hand = Hand::default();
    for m in moves {
        let (start, length, pad) = m.part();
        if beat < start || beat >= start + length {
            continue;
        }
        if let Some(pad) = pad {
            hand.hold(pad, true);
        } else if let Move::Path { points, .. } = m {
            let at = beat - start;
            let next = points.iter().position(|p| p.0 > at).unwrap_or(points.len());
            let (Some(b), Some(a)) = (points.get(next).or(points.last()), points.get(next.saturating_sub(1))) else { continue };
            let t = if b.0 > a.0 { ((at - a.0) / (b.0 - a.0)).clamp(0.0, 1.0) } else { 0.0 };
            hand = hand.with(Hand { x: (a.1 + (b.1 - a.1) * t).clamp(-1.0, 1.0), y: (a.2 + (b.2 - a.2) * t).clamp(0.0, 1.0), ..Hand::default() });
        }
    }
    hand
}

/// A state variable filter, two channels: [`Two::run`] gives the lows and the highs.
#[derive(Clone, Copy, Default)]
struct Two {
    a: [f64; 2],
    b: [f64; 2],
}

impl Two {
    fn run(&mut self, ch: usize, x: f64, g: f64, k: f64) -> (f64, f64) {
        let h = 1.0 / (1.0 + g * (g + k));
        let v1 = h * (self.a[ch] + g * (x - self.b[ch]));
        let v2 = self.b[ch] + g * v1;
        self.a[ch] = 2.0 * v1 - self.a[ch] + 1e-18;
        self.b[ch] = 2.0 * v2 - self.b[ch];
        (v2, x - k * v1 - v2)
    }
}

/// How often the slow things are worked out, in samples.
const STEP: usize = 16;
/// The room's four echoes, in seconds: no two share a beat.
const ROOM: [f64; 4] = [0.0437, 0.0531, 0.0617, 0.0743];

pub struct Perform {
    rate: f64,
    /// Samples in a beat.
    beat: f64,
    /// The song as it came in, the newest at `at`: what stutters and slows down reads back from here.
    past: [Vec<f32>; 2],
    at: usize,
    /// The echo's own line.
    line: [Vec<f32>; 2],
    line_at: usize,
    room: [Vec<f32>; 4],
    room_at: [usize; 4],
    damp: [f64; 4],
    /// How far each pad has come in (0 to 1), and how long it has been held, in samples (none: not held).
    on: [f64; PADS],
    since: [Option<u64>; PADS],
    /// Where the past was read from when the stutter and the slowing began, and how far behind the slowing is.
    caught: usize,
    behind: f64,
    /// How far closed, lifted, darker or brighter, and how much room, as they glide.
    close: f64,
    lift: f64,
    lean: f64,
    space: f64,
    /// How far the song itself has gone out under its echo, and how much of it goes into the line.
    gone: f64,
    send: f64,
    filters: [Two; 6],
    g: [f64; 4],
    /// Samples of tail left once the hand is off, so a song nobody plays with costs nothing but its past.
    ringing: u64,
    step: usize,
}

impl Perform {
    #[must_use]
    pub fn new(rate: f64, tempo: f64) -> Perform {
        let of = |seconds: f64| vec![0f32; (seconds * rate).ceil() as usize + 4];
        Perform {
            rate,
            beat: rate * 60.0 / tempo.clamp(20.0, 999.0),
            past: [of(5.0), of(5.0)],
            at: 0,
            line: [of(2.4), of(2.4)],
            line_at: 0,
            room: ROOM.map(of),
            room_at: [0; 4],
            damp: [0.0; 4],
            on: [0.0; PADS],
            since: [None; PADS],
            caught: 0,
            behind: 0.0,
            close: 0.0,
            lift: 0.0,
            lean: 0.0,
            space: 0.0,
            gone: 0.0,
            send: 0.0,
            filters: [Two::default(); 6],
            g: [0.0; 4],
            ringing: 0,
            step: 0,
        }
    }

    /// The song's tempo now.
    pub fn tempo(&mut self, tempo: f64) {
        self.beat = self.rate * 60.0 / tempo.clamp(20.0, 999.0);
    }

    /// Plays with a block of the song. Nothing is allocated.
    pub fn run(&mut self, hand: &Hand, left: &mut [f32], right: &mut [f32]) {
        let busy = hand.held.iter().any(|h| *h) || hand.x.abs() > 1e-4 || hand.y > 1e-4;
        if busy {
            self.ringing = (8.0 * self.rate) as u64;
        }
        for (k, held) in hand.held.iter().enumerate() {
            if *held && self.since[k].is_none() {
                self.since[k] = Some(0);
                if k == Pad::Stutter as usize {
                    self.caught = self.at;
                } else if k == Pad::Slow as usize {
                    self.behind = 0.0;
                }
            } else if !*held {
                self.since[k] = None;
            }
        }
        let size = self.past[0].len();
        for (l, r) in left.iter_mut().zip(right.iter_mut()) {
            self.at = (self.at + 1) % size;
            self.past[0][self.at] = *l;
            self.past[1][self.at] = *r;
            if self.ringing == 0 {
                continue;
            }
            self.ringing -= 1;
            if self.step == 0 {
                self.glide(hand);
            }
            self.step = (self.step + 1) % STEP;
            let (a, b) = self.sample(hand, f64::from(*l), f64::from(*r));
            (*l, *r) = (a as f32, b as f32);
            for s in self.since.iter_mut().flatten() {
                *s += 1;
            }
        }
    }

    /// Moves what glides one step on, and tunes the filters to it.
    fn glide(&mut self, hand: &Hand) {
        let step = STEP as f64;
        let toward = |v: &mut f64, to: f64, samples: f64| *v += (to - *v) * (1.0 - (-step / samples.max(1.0)).exp());
        let to = |on: bool| f64::from(u8::from(on));
        // Closing and lifting take their time; letting go is quick, and comes in on the song again.
        let quick = 0.05 * self.rate;
        toward(&mut self.close, to(hand.held[Pad::Close as usize]), if hand.held[Pad::Close as usize] { 0.7 * self.beat } else { quick });
        toward(&mut self.lift, to(hand.held[Pad::Lift as usize]), if hand.held[Pad::Lift as usize] { 1.6 * self.beat } else { quick });
        toward(&mut self.lean, hand.x, 0.03 * self.rate);
        toward(&mut self.space, hand.y, 0.03 * self.rate);
        let tune = |hz: f64, rate: f64| (std::f64::consts::PI * (hz / rate).min(0.45)).tan();
        // From where it touches nothing to where only the bottom, or only the top, is left.
        self.g = [
            tune(18_000.0 * (240.0f64 / 18_000.0).powf(self.close), self.rate),
            tune(20.0 * (1_700.0f64 / 20.0).powf(self.lift), self.rate),
            tune(18_000.0 * (320.0f64 / 18_000.0).powf((-self.lean).max(0.0)), self.rate),
            tune(20.0 * (700.0f64 / 20.0).powf(self.lean.max(0.0)), self.rate),
        ];
    }

    fn read(&self, ch: usize, back: f64) -> f64 {
        let size = self.past[0].len();
        let whole = back.floor();
        let t = back - whole;
        let i = (self.at + size - (whole as usize).min(size - 2)) % size;
        let j = (i + size - 1) % size;
        f64::from(self.past[ch][i]) * (1.0 - t) + f64::from(self.past[ch][j]) * t
    }

    fn sample(&mut self, hand: &Hand, l: f64, r: f64) -> (f64, f64) {
        let size = self.past[0].len();
        let mut x = [l, r];
        // Every pad comes in and goes out over three milliseconds, so none clicks.
        let fade = 1.0 / (0.003 * self.rate);
        for (on, held) in self.on.iter_mut().zip(hand.held) {
            *on = if held { (*on + fade).min(1.0) } else { (*on - fade).max(0.0) };
        }
        let on = self.on;
        if on[Pad::Stutter as usize] > 0.0 {
            // The half beat just heard, over and over: twice as fast after two beats, and again after two more.
            let n = self.since[Pad::Stutter as usize].unwrap_or(0) as f64;
            let part = if n < 2.0 * self.beat { 0.5 } else if n < 4.0 * self.beat { 0.25 } else { 0.125 };
            let long = (part * self.beat).max(64.0);
            let place = n % long;
            let edge = (0.002 * self.rate).min(long / 4.0);
            let shut = (place / edge).min((long - place) / edge).min(1.0);
            let from = (self.caught as f64 - long + place).rem_euclid(size as f64);
            let back = (self.at as f64 - from).rem_euclid(size as f64);
            for (ch, v) in x.iter_mut().enumerate() {
                *v += (self.read(ch, back) * shut - *v) * on[Pad::Stutter as usize];
            }
        }
        if on[Pad::Slow as usize] > 0.0 {
            // A tape let go of: two beats to stand still.
            let n = self.since[Pad::Slow as usize].unwrap_or(u64::MAX);
            let speed = (1.0 - n as f64 / (2.0 * self.beat)).max(0.0);
            self.behind = (self.behind + 1.0 - speed).min(size as f64 - 4.0);
            let loud = (speed * 5.0).min(1.0);
            for (ch, v) in x.iter_mut().enumerate() {
                *v += (self.read(ch, self.behind) * loud - *v) * on[Pad::Slow as usize];
            }
        }
        // The filters: closed or lifted by a pad, darker or brighter by Move.
        let [close, lift, dark, bright] = self.g;
        let mix = |v: f64| (v * 25.0).min(1.0);
        for (ch, v) in x.iter_mut().enumerate() {
            let once = self.filters[0].run(ch, *v, close, 1.1).0;
            let twice = self.filters[1].run(ch, once, close, 1.3).0;
            *v += (twice - *v) * mix(self.close);
            let once = self.filters[2].run(ch, *v, lift, 1.2).1;
            let twice = self.filters[3].run(ch, once, lift, 1.4).1;
            *v += (twice - *v) * mix(self.lift);
            *v += (self.filters[4].run(ch, *v, dark, 1.0).0 - *v) * mix(-self.lean.min(0.0));
            *v += (self.filters[5].run(ch, *v, bright, 1.0).1 * (1.0 + 0.3 * self.lean.max(0.0)) - *v) * mix(self.lean.max(0.0));
        }
        // Out on its own echo: what was playing goes into the line for a beat, and the line is what is left.
        let held = self.since[Pad::Echo as usize];
        let long = self.line[0].len();
        let back = ((0.75 * self.beat) as usize).clamp(1, long - 1);
        let wet = [0, 1].map(|ch| f64::from(self.line[ch][(self.line_at + long - back) % long]));
        let near = |v: &mut f64, to: f64| *v += (to - *v).clamp(-fade, fade);
        near(&mut self.send, if held.is_some_and(|n| (n as f64) < self.beat) { 1.0 } else { 0.0 });
        near(&mut self.gone, held.map_or(0.0, |n| (n as f64 / self.beat).min(1.0)));
        let gone = self.gone;
        for ch in 0..2 {
            // Each time round it crosses to the other side.
            let into = x[ch] * self.send + wet[1 - ch] * if held.is_some() { 0.72 } else { 0.5 };
            self.line[ch][self.line_at] = into as f32;
            x[ch] = x[ch] * (1.0 - gone) + wet[ch] * 0.9;
        }
        self.line_at = (self.line_at + 1) % long;
        // A room round it: Move's, and some as it lifts off.
        let send = self.space * 0.55 + self.lift * 0.35;
        let mut tap = [0.0; 4];
        for (k, t) in tap.iter_mut().enumerate() {
            *t = f64::from(self.room[k][self.room_at[k]]);
        }
        let all: f64 = tap.iter().sum::<f64>() * 0.5;
        for k in 0..4 {
            let fed = x[k % 2] * send + (tap[k] - all) * 0.84;
            self.damp[k] += (fed - self.damp[k]) * 0.42;
            self.room[k][self.room_at[k]] = (self.damp[k] + 1e-18) as f32;
            self.room_at[k] = (self.room_at[k] + 1) % self.room[k].len();
        }
        let dry = 1.0 - 0.35 * self.space;
        x = [x[0] * dry + (tap[0] - tap[2]) * 0.8, x[1] * dry + (tap[1] - tap[3]) * 0.8];
        let open = 1.0 - on[Pad::Out as usize];
        // Nothing here makes the song louder than it may be: what goes over is rounded off.
        x.map(|v| { let v = v * open; if v.abs() <= 0.9 { v } else { v.signum() * (0.9 + 0.1 * ((v.abs() - 0.9) / 0.1).tanh()) } }).into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f64 = 48_000.0;

    /// `beats` at 120 of a low and a high tone, with `hand` on it from the second beat for `held` beats.
    fn play(hand: Hand, held: f64, beats: f64) -> Vec<f32> {
        let mut p = Perform::new(RATE, 120.0);
        let n = (beats * 24_000.0) as usize;
        let mut l: Vec<f32> = (0..n).map(|i| { let t = i as f64 / RATE; (0.3 * (t * 110.0 * std::f64::consts::TAU).sin() + 0.2 * (t * 5_000.0 * std::f64::consts::TAU).sin()) as f32 }).collect();
        let mut r = l.clone();
        for (i, (a, b)) in l.chunks_mut(256).zip(r.chunks_mut(256)).enumerate() {
            let beat = i as f64 * 256.0 / 24_000.0;
            p.run(&if beat >= 2.0 && beat < 2.0 + held { hand } else { Hand::default() }, a, b);
        }
        l
    }

    fn holding(pad: Pad) -> Hand {
        let mut h = Hand::default();
        h.hold(pad, true);
        h
    }

    fn level(x: &[f32], from: f64, to: f64, hz: Option<f64>) -> f64 {
        let part = &x[(from * 24_000.0) as usize..(to * 24_000.0) as usize];
        match hz {
            None => (part.iter().map(|v| f64::from(*v).powi(2)).sum::<f64>() / part.len() as f64).sqrt(),
            Some(hz) => {
                let (mut c, mut s) = (0.0, 0.0);
                for (i, v) in part.iter().enumerate() {
                    let a = i as f64 / RATE * hz * std::f64::consts::TAU;
                    c += f64::from(*v) * a.cos();
                    s += f64::from(*v) * a.sin();
                }
                2.0 * c.hypot(s) / part.len() as f64
            }
        }
    }

    #[test]
    fn a_song_nobody_touches_is_left_exactly_as_it_is() {
        let x = play(Hand::default(), 0.0, 4.0);
        assert!((x[4_800] - (0.3 * (0.1f64 * 110.0 * std::f64::consts::TAU).sin() + 0.2 * (0.1f64 * 5_000.0 * std::f64::consts::TAU).sin()) as f32).abs() < 1e-6);
        assert!((level(&x, 1.0, 3.0, Some(5_000.0)) - 0.2).abs() < 0.001);
    }

    #[test]
    fn each_pad_does_what_it_says_and_lets_go() {
        let was = level(&play(Hand::default(), 0.0, 16.0), 4.0, 5.0, None);
        for pad in [Pad::Close, Pad::Stutter, Pad::Echo, Pad::Out, Pad::Slow, Pad::Lift] {
            let x = play(holding(pad), 6.0, 24.0);
            assert!(x.iter().all(|v| v.is_finite() && v.abs() <= 1.0), "{pad:?}");
            // No click: nothing jumps further than the high tone itself does from one sample to the next.
            let jump = x.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0, f32::max);
            assert!(jump < 0.32, "{pad:?} {jump}");
            let (low, high, all) = (level(&x, 6.0, 7.5, Some(110.0)), level(&x, 6.0, 7.5, Some(5_000.0)), level(&x, 6.0, 7.5, None));
            match pad {
                Pad::Close => assert!(high < 0.005 && low > 0.2, "{low} {high}"),
                Pad::Lift => assert!(low < 0.03 && high > 0.1, "{low} {high}"),
                Pad::Out | Pad::Slow => assert!(all < 0.001, "{pad:?} {all}"),
                Pad::Stutter => assert!(all > was * 0.5, "{all}"),
                // Echoes only, and fewer of them as it goes.
                Pad::Echo => assert!(all > 0.01 && all < level(&x, 4.0, 5.5, None), "{all}"),
            }
            // The song is back as it was, once the last echo is gone.
            assert!((level(&x, 22.0, 23.0, None) - was).abs() < was * 0.05, "{pad:?}");
        }
    }

    #[test]
    fn move_leans_dark_or_bright_with_room_round_it() {
        let at = |x: f64, y: f64| play(Hand { x, y, ..Hand::default() }, 6.0, 12.0);
        let (dark, bright, wet) = (at(-1.0, 0.0), at(1.0, 0.0), at(0.0, 1.0));
        assert!(level(&dark, 5.0, 7.0, Some(5_000.0)) < 0.02 && level(&dark, 5.0, 7.0, Some(110.0)) > 0.25);
        assert!(level(&bright, 5.0, 7.0, Some(110.0)) < 0.06 && level(&bright, 5.0, 7.0, Some(5_000.0)) > 0.2);
        // Its tail goes on after the hand lets go.
        assert!((level(&wet, 8.05, 8.3, None) - level(&dark, 1.0, 2.0, None)).abs() > 0.002);
        assert!(wet.iter().all(|v| v.abs() <= 1.0));
    }

    #[test]
    fn what_was_played_is_read_back_by_the_beat() {
        let moves: Vec<Move> = serde_json::from_str(r#"[{"kind":"close","start":4,"length":4},{"kind":"path","start":6,"length":2,"points":[[0,0,0],[1,-1,0.5]]}]"#).unwrap();
        assert_eq!(hand_at(&moves, 3.9), Hand::default());
        assert_eq!(hand_at(&moves, 6.5), Hand { x: -0.5, y: 0.25, ..holding(Pad::Close) });
        assert_eq!(hand_at(&moves, 7.9).x, -1.0);
        assert_eq!(hand_at(&moves, 8.0), Hand::default());
    }
}
