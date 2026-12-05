//! MIDI effects (Live 12 manual, 30 "Live MIDI Effect Reference"): what a track's notes go through before its
//! instrument. Each changes the notes, not the sound: Arpeggiator (30.1) plays held notes one at a time, Chord (30.3)
//! adds notes above or below each one, Note Echo (33.3.5) repeats each one, Note Length (30.4) sets how long they last, Pitch (30.5) moves them and keeps
//! them in a range, Random (30.6) moves some by chance, Scale (30.7) puts them in a scale, and Velocity (30.8) reshapes
//! how hard they play.
//!
//! They are applied to the notes when a song is loaded, as grooves are: the notes as written stay in the file. A
//! note's random roll is the same each time it comes round ([`crate::groove::roll`]). Keys played live go through the
//! same effects ([`live`]), but for the effects that need time (a strum, a length).

use serde::Deserialize;

use crate::song::{Expression, Note};

/// The most MIDI effects a track plays.
pub const MAX_MIDI_FX: usize = 8;

/// One MIDI effect, as the file has it (song-format.ts `MidiEffect`).
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum MidiFx {
    Arp(Arp),
    Chord(Chord),
    #[serde(rename = "noteEcho")]
    NoteEcho(NoteEcho),
    Length(Length),
    Pitch(Pitch),
    Random(Random),
    Scale(Scale),
    Velocity(Velocity),
    /// A notes device built in the Workbench ([`crate::notedev`]).
    Device(DeviceFx),
}

/// A notes device on the track: its parts and cables, read once as the song loads.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct DeviceFx {
    #[serde(default = "on")]
    pub on: bool,
    pub device: crate::notedev::NoteDevice,
}

fn on() -> bool {
    true
}

/// A note added for each one played (30.3): `shift` semitones (±36) from it, at `velocity` of its velocity (0.01 to 2).
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct Shift {
    pub shift: i32,
    #[serde(default = "full")]
    pub velocity: f64,
}

fn full() -> f64 {
    1.0
}

/// Chord (30.3): up to six shifts; `strum` (ms, ±400) plays them one after another, up from the note played
/// (down, reversed, when negative); `crescendo` (-1 to 1) ramps their velocity along the strum.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chord {
    #[serde(default = "on")]
    pub on: bool,
    #[serde(default)]
    pub shifts: Vec<Shift>,
    #[serde(default)]
    pub strum: f64,
    #[serde(default)]
    pub crescendo: f64,
}

/// Note Length (30.4, Note On mode): every note `length` beats long, times `gate` (0.01 to 2); `key_scale` (-1 to 1)
/// makes notes below C3 (MIDI 60) longer and above shorter (the other way when negative).
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Length {
    #[serde(default = "on")]
    pub on: bool,
    #[serde(default = "quarter")]
    pub length: f64,
    #[serde(default = "full")]
    pub gate: f64,
    #[serde(default)]
    pub key_scale: f64,
}

fn quarter() -> f64 {
    1.0
}

/// What happens to a note outside a range (30.5): taken out, moved by octaves into it, or moved to its nearest end.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum RangeMode {
    #[default]
    Block,
    Fold,
    Limit,
}

/// The song's scale a device follows (Live 12's "Use Current Scale"): its base (0 C to 11 B) and steps from it.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct KeyScale {
    #[serde(default)]
    pub base: i32,
    #[serde(default = "major")]
    pub notes: Vec<i32>,
}

/// `pitch` moved `degrees` steps along `scale`, from the scale's note at or below it.
fn by_degrees(pitch: i32, degrees: i32, scale: &KeyScale) -> i32 {
    let mut steps: Vec<i32> = scale.notes.iter().map(|n| n.rem_euclid(12)).collect();
    steps.sort_unstable();
    steps.dedup();
    if steps.is_empty() {
        return pitch + degrees;
    }
    let len = steps.len() as i32;
    let base = scale.base.rem_euclid(12);
    let (octave, at) = ((pitch - base).div_euclid(12), (pitch - base).rem_euclid(12));
    let (octave, index) = match steps.iter().rposition(|&s| s <= at) {
        Some(i) => (octave, i as i32),
        None => (octave - 1, len - 1),
    };
    let target = octave * len + index + degrees;
    base + target.div_euclid(len) * 12 + steps[target.rem_euclid(len) as usize]
}

/// Pitch (30.5): every note moved `pitch` semitones (±128), or, following the song's `scale`, `pitch` steps of it;
/// then kept in `lowest` to `lowest + range` by `mode`.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pitch {
    #[serde(default = "on")]
    pub on: bool,
    #[serde(default)]
    pub pitch: i32,
    #[serde(default)]
    pub lowest: i32,
    #[serde(default = "all_keys")]
    pub range: i32,
    #[serde(default)]
    pub mode: RangeMode,
    /// Set when it follows the song's key: `pitch` counts steps of this scale.
    #[serde(default)]
    pub scale: Option<KeyScale>,
}

fn all_keys() -> i32 {
    127
}

/// Which way Random moves a note (30.6): up, down, or either.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Sign {
    #[default]
    Add,
    Sub,
    Bi,
}

/// Random (30.6): with `chance` (0 to 1) a note is moved by one of `choices` (1 to 24) steps of `interval` semitones
/// (1 to 24), up, down or either by `sign`. `alt` takes the steps in turn rather than by chance of which. Following
/// the song's `scale`, `interval` counts steps of the scale, so every note it plays is in key.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Random {
    #[serde(default = "on")]
    pub on: bool,
    #[serde(default)]
    pub chance: f64,
    #[serde(default = "one_u")]
    pub choices: u32,
    #[serde(default = "twelve")]
    pub interval: u32,
    #[serde(default)]
    pub sign: Sign,
    #[serde(default)]
    pub alt: bool,
    #[serde(default)]
    pub scale: Option<KeyScale>,
}

fn one_u() -> u32 {
    1
}
fn twelve() -> u32 {
    12
}

/// Scale (30.7): each note moved to the scale's note at or below it, the scale on `base` (0 C to 11 B); `notes` is
/// the scale's steps from its base (song-format.ts `SCALES`), then `transpose` semitones (±36). Only notes in
/// `lowest` to `lowest + range` are moved.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Scale {
    #[serde(default = "on")]
    pub on: bool,
    #[serde(default)]
    pub base: i32,
    #[serde(default = "major")]
    pub notes: Vec<i32>,
    #[serde(default)]
    pub transpose: i32,
    #[serde(default)]
    pub lowest: i32,
    #[serde(default = "all_keys")]
    pub range: i32,
}

fn major() -> Vec<i32> {
    vec![0, 2, 4, 5, 7, 9, 11]
}

/// What Velocity does with velocities outside its range (30.8): kept at its ends, taken out, or every note played at
/// `out_hi`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum VelMode {
    #[default]
    Clip,
    Gate,
    Fixed,
}

/// Velocity (30.8), on the 1 to 127 scale: velocities in `lowest` to `lowest + range` are bent by `drive` (-1 to 1:
/// most notes louder, or softer) and `compand` (-1 to 1: out toward the ends, or in toward the middle), mapped onto
/// `out_lo` to `out_hi`, then moved by up to `random` (0 to 64) and kept in that output range.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Velocity {
    #[serde(default = "on")]
    pub on: bool,
    #[serde(default)]
    pub drive: f64,
    #[serde(default)]
    pub compand: f64,
    #[serde(default = "one_vel")]
    pub lowest: f64,
    #[serde(default = "vel_range")]
    pub range: f64,
    #[serde(default = "one_vel")]
    pub out_lo: f64,
    #[serde(default = "top_vel")]
    pub out_hi: f64,
    #[serde(default)]
    pub random: f64,
    #[serde(default)]
    pub mode: VelMode,
}

fn one_vel() -> f64 {
    1.0
}
fn vel_range() -> f64 {
    126.0
}
fn top_vel() -> f64 {
    127.0
}

/// The order an Arpeggiator plays the held notes in (30.1 Style).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum ArpStyle {
    /// Lowest to highest.
    #[default]
    Up,
    /// Highest to lowest.
    Down,
    /// Up then down, the ends once.
    UpDown,
    /// Down then up, the ends once.
    DownUp,
    /// From the outside in: lowest, highest, second lowest, second highest...
    Converge,
    /// From the middle out.
    Diverge,
    /// Each note up from the lowest, with the highest between them.
    PinkyUp,
    /// Each note up from the second lowest, with the lowest between them.
    ThumbUp,
    /// In the order they were played.
    PlayOrder,
    /// All of them at once, as a chord, on every step.
    ChordTrigger,
    /// One at random on each step.
    Random,
    /// At random, but none twice before all the others have played.
    RandomOther,
    /// One random order, kept until the notes held change.
    RandomOnce,
}

/// When an Arpeggiator starts its pattern again (30.1 Retrigger): never, on each new note, or every `interval` beats.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Retrigger {
    #[default]
    Off,
    Note,
    Beat,
}

/// Arpeggiator (30.1): the notes held, played one after another every `rate` beats in `style` order, each `gate`
/// (0.01 to 2) of a step long. `hold` keeps the last notes playing after they end until new ones come; `offset` starts
/// the pattern that many notes in; `steps` (0 to 8) plays it again `distance` semitones (±48) further each time;
/// `repeats` plays the whole pattern that many times (0: on and on) until it is retriggered. With `velocity` on, each
/// run moves from the note's velocity to `target` (0 to 127) over `decay` ms, and `vel_retrigger` starts that again on
/// each retrigger.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Arp {
    #[serde(default = "on")]
    pub on: bool,
    #[serde(default)]
    pub style: ArpStyle,
    #[serde(default = "sixteenth")]
    pub rate: f64,
    #[serde(default = "full")]
    pub gate: f64,
    #[serde(default)]
    pub hold: bool,
    #[serde(default)]
    pub offset: u32,
    #[serde(default)]
    pub steps: u32,
    #[serde(default = "octave")]
    pub distance: i32,
    #[serde(default)]
    pub repeats: u32,
    #[serde(default)]
    pub retrigger: Retrigger,
    #[serde(default = "bar")]
    pub interval: f64,
    #[serde(default)]
    pub velocity: bool,
    #[serde(default = "second")]
    pub decay: f64,
    #[serde(default)]
    pub target: f64,
    #[serde(default)]
    pub vel_retrigger: bool,
}

fn sixteenth() -> f64 {
    0.25
}
fn octave() -> i32 {
    12
}
fn bar() -> f64 {
    4.0
}
fn second() -> f64 {
    1000.0
}

/// The most steps an Arpeggiator plays in one clip.
const MAX_ARP_STEPS: usize = 16_384;

/// The held notes (by pitch, low to high, or as played for Play Order) in a style's order; `seed` picks a random order.
fn arp_order(style: ArpStyle, held: &[Note], seed: f64) -> Vec<Note> {
    let mut low: Vec<Note> = held.to_vec();
    low.sort_by_key(|n| n.pitch);
    let n = low.len();
    let shuffled = |seed: f64| {
        let mut v = low.clone();
        v.sort_by(|a, b| {
            crate::groove::roll(a.pitch, seed).total_cmp(&crate::groove::roll(b.pitch, seed))
        });
        v
    };
    match style {
        ArpStyle::Up | ArpStyle::ChordTrigger | ArpStyle::Random => low,
        ArpStyle::Down => low.into_iter().rev().collect(),
        ArpStyle::UpDown => low
            .iter()
            .chain(low.iter().rev().skip(1).take(n.saturating_sub(2)))
            .cloned()
            .collect(),
        ArpStyle::DownUp => low
            .iter()
            .rev()
            .chain(low.iter().skip(1).take(n.saturating_sub(2)))
            .cloned()
            .collect(),
        ArpStyle::Converge | ArpStyle::Diverge => {
            let mut out = Vec::with_capacity(n);
            let (mut a, mut b) = (0usize, n);
            while a < b {
                out.push(low[a].clone());
                a += 1;
                if a < b {
                    b -= 1;
                    out.push(low[b].clone());
                }
            }
            if style == ArpStyle::Diverge {
                out.reverse();
            }
            out
        }
        ArpStyle::PinkyUp => match low.split_last() {
            Some((top, rest)) if !rest.is_empty() => {
                rest.iter().flat_map(|x| [x.clone(), top.clone()]).collect()
            }
            _ => low,
        },
        ArpStyle::ThumbUp => match low.split_first() {
            Some((bottom, rest)) if !rest.is_empty() => rest
                .iter()
                .flat_map(|x| [x.clone(), bottom.clone()])
                .collect(),
            _ => low,
        },
        ArpStyle::PlayOrder => {
            let mut v = held.to_vec();
            v.sort_by(|a, b| a.start.total_cmp(&b.start).then(a.pitch.cmp(&b.pitch)));
            v
        }
        ArpStyle::RandomOther | ArpStyle::RandomOnce => shuffled(seed),
    }
}

/// Notes through an Arpeggiator (30.1): on each step of its rate, the notes held then (with Hold, the last ones held
/// until new ones come), one at a time in its style's order, transposed by its steps.
fn arp(a: &Arp, notes: &[Note], seconds_per_beat: f64, span: f64) -> Vec<Note> {
    let rate = a.rate.clamp(1.0 / 64.0, 4.0);
    let gate = a.gate.clamp(0.01, 2.0);
    let steps = a.steps.min(8) as usize + 1;
    let distance = a.distance.clamp(-48, 48);
    let last = notes.iter().map(|n| n.start + n.length).fold(0.0, f64::max);
    let end = if a.hold && span.is_finite() {
        span.max(last)
    } else {
        last
    };
    let mut out = Vec::new();
    let (mut idx, mut run_start, mut vel_start) = (0usize, 0.0, 0.0);
    let mut was: Vec<(u8, u64)> = Vec::new();
    let mut kept: Vec<Note> = Vec::new();
    let mut last_step = f64::NEG_INFINITY;
    for k in 0..MAX_ARP_STEPS {
        let t = k as f64 * rate;
        if t >= end - 1e-9 {
            break;
        }
        let sounding: Vec<Note> = notes
            .iter()
            .filter(|n| n.start <= t + 1e-9 && t < n.start + n.length - 1e-9)
            .cloned()
            .collect();
        let held = if !sounding.is_empty() {
            kept.clone_from(&sounding);
            sounding
        } else if a.hold {
            kept.clone()
        } else {
            Vec::new()
        };
        if held.is_empty() {
            was.clear();
            idx = 0;
            last_step = t;
            continue;
        }
        let key: Vec<(u8, u64)> = held.iter().map(|n| (n.pitch, n.start.to_bits())).collect();
        let fresh = held.iter().any(|n| n.start > last_step + 1e-9);
        let changed = key != was;
        let beat = a.retrigger == Retrigger::Beat && {
            let i = a.interval.clamp(1.0 / 16.0, 64.0);
            let r = t / i;
            (r - r.round()).abs() < 1e-6
        };
        let started = was.is_empty();
        let retrigger = started || (a.retrigger == Retrigger::Note && fresh) || beat;
        if retrigger {
            idx = 0;
            run_start = t;
            if started || a.vel_retrigger {
                vel_start = t;
            }
        }
        if changed {
            run_start = if a.style == ArpStyle::RandomOnce {
                t
            } else {
                run_start
            };
        }
        was = key;
        last_step = t;
        let order = arp_order(
            a.style,
            &held,
            if a.style == ArpStyle::RandomOnce {
                run_start
            } else {
                t
            },
        );
        let n = order.len();
        let whole = n * steps;
        let at = idx + a.offset as usize;
        idx += 1;
        if a.repeats > 0 && at - a.offset as usize >= whole * a.repeats as usize {
            continue;
        }
        let pos = at % whole;
        let lift = distance * (pos / n) as i32;
        let picked: Vec<Note> = match a.style {
            ArpStyle::ChordTrigger => order.clone(),
            ArpStyle::Random => vec![
                order[((crate::groove::roll(n as u8, t) * n as f64) as usize).min(n - 1)].clone(),
            ],
            ArpStyle::RandomOther => arp_order(a.style, &held, (at / n) as f64 + run_start)
                .get(pos % n)
                .cloned()
                .into_iter()
                .collect(),
            _ => vec![order[pos % n].clone()],
        };
        for src in picked {
            let pitch = i32::from(src.pitch) + lift;
            if !(0..=127).contains(&pitch) {
                continue;
            }
            let velocity = if a.velocity {
                let ms = (t - vel_start) * seconds_per_beat * 1000.0;
                let frac = if a.decay <= 0.0 {
                    1.0
                } else {
                    (ms / a.decay.clamp(0.0, 60_000.0)).min(1.0)
                };
                src.velocity + (a.target.clamp(0.0, 127.0) / 127.0 - src.velocity) * frac
            } else {
                src.velocity
            };
            if velocity < 0.5 / 127.0 {
                continue;
            }
            out.push(Note {
                pitch: pitch as u8,
                start: t,
                length: rate * gate,
                velocity: velocity.min(1.0),
                chance: src.chance,
                repeat: 0,
                from: None,
                expression: Expression::default(),
            });
        }
    }
    out
}

/// How far (beats) a key still held runs on, as the Arpeggiator works out its steps: the steps are worked out again
/// when it is lifted.
const RUN_ON: f64 = 4096.0;

/// What the Arpeggiator played live sounds next: a pitch on at a velocity, or one off.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum ArpEvent {
    On(u8, f64),
    Off(u8),
}

/// The Arpeggiator played from a keyboard (Live 12 manual, 30.1): the keys come and go as they are pressed and lifted,
/// and its steps are worked out as [`apply`] works them out for a clip, from when the first key of a run went down,
/// each sounded at its time. With Hold on, the last keys go on after they are lifted, until a key is pressed again with
/// none held. Times are in seconds on the caller's clock.
#[derive(Debug, Clone, Default)]
pub struct LiveArp {
    /// When the run began (seconds), while there is one.
    origin: Option<f64>,
    /// The keys of this run, from the run's start in beats; a key still held runs on.
    keys: Vec<Note>,
    /// The keys held now.
    down: Vec<u8>,
    /// The steps worked out, and the beat of the last one sounded.
    steps: Vec<Note>,
    last: f64,
    /// The pitches sounding, and when (seconds) each goes off.
    sounding: Vec<(u8, f64)>,
    /// How many steps have been sounded.
    played: usize,
}

impl LiveArp {
    fn beat(&self, now: f64, seconds_per_beat: f64) -> f64 {
        self.origin.map_or(0.0, |o| (now - o) / seconds_per_beat)
    }

    /// A key pressed `now`: with none held, a new run starts from it.
    pub fn press(&mut self, a: &Arp, pitch: u8, velocity: f64, now: f64, seconds_per_beat: f64) {
        if self.down.is_empty() {
            self.origin = Some(now);
            self.keys.clear();
            self.last = f64::NEG_INFINITY;
        }
        let b = self.beat(now, seconds_per_beat);
        self.keys
            .retain(|k| k.pitch != pitch || k.start + k.length <= b);
        self.keys.push(Note {
            pitch,
            start: b,
            length: RUN_ON - b,
            velocity,
            chance: 1.0,
            repeat: 0,
            from: None,
            expression: Expression::default(),
        });
        self.down.retain(|p| *p != pitch);
        self.down.push(pitch);
        self.work(a, seconds_per_beat);
    }

    /// A key lifted `now`: it stops being played, unless Hold keeps it.
    pub fn lift(&mut self, a: &Arp, pitch: u8, now: f64, seconds_per_beat: f64) {
        self.down.retain(|p| *p != pitch);
        if a.hold {
            return;
        }
        let b = self.beat(now, seconds_per_beat);
        for k in self
            .keys
            .iter_mut()
            .filter(|k| k.pitch == pitch && k.start + k.length > b)
        {
            k.length = (b - k.start).max(1e-6);
        }
        self.work(a, seconds_per_beat);
    }

    fn work(&mut self, a: &Arp, seconds_per_beat: f64) {
        self.steps = arp(a, &self.keys, seconds_per_beat, f64::INFINITY);
    }

    /// What sounds up to `now`, in time order, each with its time: steps due, and notes due off.
    pub fn due(&mut self, a: &Arp, now: f64, seconds_per_beat: f64) -> Vec<(f64, ArpEvent)> {
        let mut out: Vec<(f64, ArpEvent)> = Vec::new();
        if let Some(origin) = self.origin {
            let from = self.last;
            let due: Vec<Note> = self
                .steps
                .iter()
                .filter(|s| s.start > from + 1e-9 && origin + s.start * seconds_per_beat <= now)
                .cloned()
                .collect();
            for s in due {
                let at = origin + s.start * seconds_per_beat;
                // A pitch still sounding is lifted first, so it strikes again.
                if let Some(k) = self.sounding.iter().position(|(p, _)| *p == s.pitch) {
                    self.sounding.remove(k);
                    out.push((at, ArpEvent::Off(s.pitch)));
                }
                out.push((at, ArpEvent::On(s.pitch, s.velocity)));
                self.sounding
                    .push((s.pitch, at + s.length * seconds_per_beat));
                self.last = s.start;
                self.played += 1;
            }
        }
        self.sounding.retain(|&(p, off)| {
            let gone = off <= now;
            if gone {
                out.push((off, ArpEvent::Off(p)));
            }
            !gone
        });
        out.sort_by(|x, y| x.0.total_cmp(&y.0));
        // Every key lifted (and not held) and the last step played: the run is over.
        if self.down.is_empty()
            && !a.hold
            && self.origin.is_some()
            && !self.steps.iter().any(|s| s.start > self.last + 1e-9)
        {
            self.origin = None;
            self.keys.clear();
            self.steps.clear();
        }
        out
    }

    /// Whether nothing is running or sounding.
    #[must_use]
    pub fn idle(&self) -> bool {
        self.origin.is_none() && self.sounding.is_empty()
    }

    /// How many steps it has sounded.
    #[must_use]
    pub fn played(&self) -> usize {
        self.played
    }

    /// Ends it at once (the track disarmed, or its Arpeggiator gone): the pitches to lift.
    pub fn stop(&mut self) -> Vec<u8> {
        let lifted = self.sounding.drain(..).map(|(p, _)| p).collect();
        *self = Self {
            played: self.played,
            ..Self::default()
        };
        lifted
    }
}

/// Where a track's own Arpeggiator is in its MIDI effects, when it has one switched on.
#[must_use]
pub fn arp_at(fx: &[MidiFx]) -> Option<(usize, &Arp)> {
    fx.iter().enumerate().find_map(|(i, f)| match f {
        MidiFx::Arp(a) if a.on => Some((i, a)),
        _ => None,
    })
}

/// Note Echo (Live 12 manual, 33.3.5): each note repeated after a delay, `steps` sixteenths (1 to 16) with `sync`,
/// else `ms` (1 to 2000), stretched by `swing` (0.5 to 1.5) on every other echo; each echo `pitch` semitones (±24)
/// on from the one before, at `velocity` (0 to 1) of the note's, and `feedback` (0 to 0.95) of the echo before's
/// after that, until too quiet to hear (at most 32). `mute` plays only the echoes (Input Mute).
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteEcho {
    #[serde(default = "on")]
    pub on: bool,
    #[serde(default = "on")]
    pub sync: bool,
    #[serde(default = "three")]
    pub steps: u32,
    #[serde(default = "echo_ms")]
    pub ms: f64,
    #[serde(default = "full")]
    pub swing: f64,
    #[serde(default)]
    pub mute: bool,
    #[serde(default)]
    pub pitch: i32,
    #[serde(default = "full")]
    pub velocity: f64,
    #[serde(default = "half")]
    pub feedback: f64,
}

fn three() -> u32 {
    3
}
fn echo_ms() -> f64 {
    250.0
}
fn half() -> f64 {
    0.5
}

/// The most echoes of one note.
const MAX_ECHOES: usize = 32;

fn note_echo(e: &NoteEcho, n: &Note, seconds_per_beat: f64) -> Vec<Note> {
    let mut out = if e.mute { Vec::new() } else { vec![n.clone()] };
    if !seconds_per_beat.is_finite() {
        // A key played live: no time to echo in, so it sounds as played.
        return vec![n.clone()];
    }
    let gap = if e.sync {
        f64::from(e.steps.clamp(1, 16)) * 0.25
    } else {
        e.ms.clamp(1.0, 2000.0) / 1000.0 / seconds_per_beat.max(1e-6)
    };
    let swing = e.swing.clamp(0.5, 1.5);
    let (mut at, mut velocity, mut pitch) = (
        n.start,
        n.velocity * e.velocity.clamp(0.0, 1.0),
        i32::from(n.pitch),
    );
    for k in 0..MAX_ECHOES {
        if velocity < 1.0 / 127.0 {
            break;
        }
        // Every other echo is moved by the swing; the pairs keep the time.
        at += if k % 2 == 0 {
            gap * swing
        } else {
            gap * (2.0 - swing)
        };
        pitch += e.pitch.clamp(-24, 24);
        if !(0..=127).contains(&pitch) {
            break;
        }
        out.push(Note {
            pitch: pitch as u8,
            start: at,
            velocity,
            repeat: 0,
            from: None,
            ..n.clone()
        });
        velocity *= e.feedback.clamp(0.0, 0.95);
    }
    out
}

/// A track's MIDI effects from the file: the ones Music knows, in order, at most [`MAX_MIDI_FX`]; one it can't read is
/// left out rather than failing the song.
#[must_use]
pub fn read(values: &[serde_json::Value]) -> Vec<MidiFx> {
    values
        .iter()
        .filter_map(|v| serde_json::from_value::<MidiFx>(v.clone()).ok())
        .take(MAX_MIDI_FX)
        .collect()
}

impl MidiFx {
    fn on(&self) -> bool {
        match self {
            MidiFx::Arp(a) => a.on,
            MidiFx::Chord(c) => c.on,
            MidiFx::NoteEcho(e) => e.on,
            MidiFx::Length(l) => l.on,
            MidiFx::Pitch(p) => p.on,
            MidiFx::Random(r) => r.on,
            MidiFx::Scale(s) => s.on,
            MidiFx::Velocity(v) => v.on,
            MidiFx::Device(d) => d.on,
        }
    }
}

/// One note through one effect: the notes that come out (none, one, or a chord). `seconds_per_beat` times a strum.
fn one(fx: &MidiFx, n: &Note, seconds_per_beat: f64, nth: usize) -> Vec<Note> {
    match fx {
        // The Arpeggiator plays held notes over time ([`arp`]); one at a time, a note passes.
        MidiFx::Arp(_) => vec![n.clone()],
        MidiFx::Chord(c) => chord(c, n, seconds_per_beat),
        MidiFx::NoteEcho(e) => note_echo(e, n, seconds_per_beat),
        MidiFx::Length(l) => {
            let scale =
                2f64.powf(-l.key_scale.clamp(-1.0, 1.0) * (f64::from(n.pitch) - 60.0) / 24.0);
            vec![Note {
                length: (l.length.clamp(1.0 / 64.0, 64.0) * l.gate.clamp(0.01, 2.0) * scale)
                    .max(1.0 / 64.0),
                ..n.clone()
            }]
        }
        MidiFx::Pitch(p) => {
            let moved = match &p.scale {
                Some(scale) => by_degrees(i32::from(n.pitch), p.pitch.clamp(-128, 128), scale),
                None => i32::from(n.pitch) + p.pitch.clamp(-128, 128),
            };
            in_range(moved, p.lowest, p.range, p.mode)
                .map(|pitch| Note { pitch, ..n.clone() })
                .into_iter()
                .collect()
        }
        MidiFx::Random(r) => vec![Note {
            pitch: random(r, n, nth),
            ..n.clone()
        }],
        MidiFx::Scale(s) => vec![Note {
            pitch: scaled(s, n.pitch),
            ..n.clone()
        }],
        MidiFx::Velocity(v) => velocity(v, n)
            .map(|velocity| Note {
                velocity,
                ..n.clone()
            })
            .into_iter()
            .collect(),
        MidiFx::Device(d) => d.device.play(n, nth),
    }
}

fn chord(c: &Chord, n: &Note, seconds_per_beat: f64) -> Vec<Note> {
    // The same pitch twice plays once (30.3: a shift that repeats another is turned off).
    let mut shifts: Vec<Shift> = Vec::new();
    for s in c.shifts.iter().take(6) {
        let s = Shift {
            shift: s.shift.clamp(-36, 36),
            velocity: s.velocity.clamp(0.01, 2.0),
        };
        if s.shift != 0 && !shifts.iter().any(|t| t.shift == s.shift) {
            shifts.push(s);
        }
    }
    let step = (c.strum.clamp(-400.0, 400.0) / 1000.0) / seconds_per_beat.max(1e-6);
    let count = shifts.len() + 1;
    let mut out = Vec::with_capacity(count);
    for k in 0..count {
        let (pitch, vel) = if k == 0 {
            (i32::from(n.pitch), 1.0)
        } else {
            (
                i32::from(n.pitch) + shifts[k - 1].shift,
                shifts[k - 1].velocity,
            )
        };
        if !(0..=127).contains(&pitch) {
            continue;
        }
        // Strummed up from the note played, or down from the last shift when negative.
        let place = if step >= 0.0 { k } else { count - 1 - k } as f64;
        let ramp = if count > 1 {
            1.0 + c.crescendo.clamp(-1.0, 1.0) * (place / (count - 1) as f64 - 0.5)
        } else {
            1.0
        };
        let delay = step.abs() * place;
        out.push(Note {
            pitch: pitch as u8,
            start: n.start + delay,
            length: (n.length - delay).max(1.0 / 64.0),
            velocity: (n.velocity * vel * ramp).clamp(0.0, 1.0),
            from: Some(n.from.unwrap_or(n.start)),
            ..n.clone()
        });
    }
    out
}

/// `pitch` kept in `lowest` to `lowest + range` (both within 0 to 127) by `mode`; None when Block takes it out.
fn in_range(pitch: i32, lowest: i32, range: i32, mode: RangeMode) -> Option<u8> {
    let lo = lowest.clamp(0, 127);
    let hi = (lo + range.clamp(0, 127)).min(127);
    let out = if (lo..=hi).contains(&pitch) {
        pitch
    } else {
        match mode {
            RangeMode::Block => return None,
            RangeMode::Limit => pitch.clamp(lo, hi),
            RangeMode::Fold => {
                // By octaves into the range; a range under an octave takes the nearest end.
                let mut p = pitch;
                while p > hi && p - 12 >= lo {
                    p -= 12;
                }
                while p < lo && p + 12 <= hi {
                    p += 12;
                }
                p.clamp(lo, hi)
            }
        }
    };
    (0..=127).contains(&out).then_some(out as u8)
}

fn random(r: &Random, n: &Note, nth: usize) -> u8 {
    let roll = crate::groove::roll(n.pitch, n.from.unwrap_or(n.start));
    let choices = r.choices.clamp(1, 24);
    // Alt (30.6): in turn, each note the next step, every time the chance comes up.
    if roll >= r.chance.clamp(0.0, 1.0) && !(r.alt && r.chance >= 1.0) {
        return n.pitch;
    }
    let pick = if r.alt {
        nth as u32 % choices
    } else {
        (crate::groove::roll(n.pitch.wrapping_add(1), n.start + 0.5) * f64::from(choices)) as u32
            % choices
    };
    let steps =
        i32::try_from(pick + 1).unwrap_or(1) * i32::try_from(r.interval.clamp(1, 24)).unwrap_or(12);
    let down = match r.sign {
        Sign::Add => false,
        Sign::Sub => true,
        Sign::Bi => crate::groove::roll(n.pitch.wrapping_add(2), n.start + 0.25) < 0.5,
    };
    let steps = if down { -steps } else { steps };
    match &r.scale {
        Some(scale) => by_degrees(i32::from(n.pitch), steps, scale),
        None => i32::from(n.pitch) + steps,
    }
    .clamp(0, 127) as u8
}

fn scaled(s: &Scale, pitch: u8) -> u8 {
    let p = i32::from(pitch);
    let lo = s.lowest.clamp(0, 127);
    if p < lo || p > (lo + s.range.clamp(0, 127)).min(127) {
        return pitch;
    }
    let base = s.base.rem_euclid(12);
    let steps: Vec<i32> = s.notes.iter().map(|n| n.rem_euclid(12)).collect();
    let at = (p - base).rem_euclid(12);
    // The scale's note at or below it (a scale with no notes leaves it as it is).
    let down = (0..12)
        .find(|d| steps.contains(&(at - d).rem_euclid(12)))
        .unwrap_or(0);
    (p - down + s.transpose.clamp(-36, 36)).clamp(0, 127) as u8
}

/// A velocity (0 to 1) through Velocity, or None when Gate takes the note out.
fn velocity(v: &Velocity, n: &Note) -> Option<f64> {
    let x = (n.velocity * 127.0).clamp(1.0, 127.0);
    let lo = v.lowest.clamp(1.0, 127.0);
    let hi = (lo + v.range.clamp(0.0, 126.0)).min(127.0);
    let (out_lo, out_hi) = (v.out_lo.clamp(1.0, 127.0), v.out_hi.clamp(1.0, 127.0));
    if v.mode == VelMode::Fixed {
        return Some(out_hi / 127.0);
    }
    if !(lo..=hi).contains(&x) && v.mode == VelMode::Gate {
        return None;
    }
    let mut t = if hi > lo {
        ((x.clamp(lo, hi) - lo) / (hi - lo)).clamp(0.0, 1.0)
    } else {
        1.0
    };
    // Drive pushes most notes up (or down): a power curve. Compand pushes them out to the ends (or in to the middle).
    let d = v.drive.clamp(-1.0, 1.0);
    t = t.powf(if d >= 0.0 {
        1.0 / (1.0 + 3.0 * d)
    } else {
        1.0 - 3.0 * d
    });
    let c = v.compand.clamp(-1.0, 1.0);
    let s = t - 0.5;
    t = 0.5
        + s.signum()
            * (2.0 * s.abs()).powf(if c >= 0.0 {
                1.0 / (1.0 + 3.0 * c)
            } else {
                1.0 - 3.0 * c
            })
            / 2.0;
    let mut out = out_lo + t * (out_hi - out_lo);
    let random = v.random.clamp(0.0, 64.0);
    if random > 0.0 {
        out += (crate::groove::roll(n.pitch.wrapping_add(3), n.start + 0.75) * 2.0 - 1.0) * random;
    }
    let (a, b) = (out_lo.min(out_hi), out_lo.max(out_hi));
    Some(out.clamp(a, b).clamp(1.0, 127.0) / 127.0)
}

/// Notes through a track's MIDI effects in order, each effect taking what the one before let out; sorted by start.
/// `span` is how many beats the notes go round in (a clip's length), where a held Arpeggiator stops.
#[must_use]
pub fn apply(fx: &[MidiFx], notes: &[Note], seconds_per_beat: f64, span: f64) -> Vec<Note> {
    let mut out: Vec<Note> = notes.to_vec();
    for f in fx.iter().filter(|f| f.on()) {
        let mut sorted = out;
        sorted.sort_by(|a, b| a.start.total_cmp(&b.start).then(a.pitch.cmp(&b.pitch)));
        out = match f {
            MidiFx::Arp(a) => arp(a, &sorted, seconds_per_beat, span),
            _ => sorted
                .iter()
                .enumerate()
                .flat_map(|(i, n)| one(f, n, seconds_per_beat, i))
                .collect(),
        };
    }
    out.sort_by(|a, b| a.start.total_cmp(&b.start).then(a.pitch.cmp(&b.pitch)));
    out
}

/// A key pressed live through the effects: the pitches and velocities to sound. A strum plays at once, and Note
/// Length leaves it held until it is lifted. (The Arpeggiator plays keys live through [`LiveArp`]; here it passes them as played.) `count` is how many keys came before, for Random's turns.
#[must_use]
pub fn live(fx: &[MidiFx], pitch: u8, velocity: f64, count: usize) -> Vec<(u8, f64)> {
    let start = count as f64 * 0.37;
    let mut notes = vec![Note {
        pitch,
        start,
        length: 1.0,
        velocity,
        chance: 1.0,
        repeat: 0,
        from: None,
        expression: Expression::default(),
    }];
    for f in fx.iter().filter(|f| f.on()) {
        notes = notes
            .iter()
            .enumerate()
            .flat_map(|(i, n)| one(f, n, f64::INFINITY, count + i))
            .collect();
    }
    let mut out: Vec<(u8, f64)> = Vec::new();
    for n in notes {
        if !out.iter().any(|(p, _)| *p == n.pitch) {
            out.push((n.pitch, n.velocity));
        }
    }
    out
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn note(pitch: u8, start: f64, velocity: f64) -> Note {
        Note {
            pitch,
            start,
            length: 1.0,
            velocity,
            chance: 1.0,
            repeat: 0,
            from: None,
            expression: Expression::default(),
        }
    }
    fn fx(json: &str) -> Vec<MidiFx> {
        read(&serde_json::from_str::<Vec<serde_json::Value>>(json).unwrap())
    }
    fn pitches(notes: &[Note]) -> Vec<u8> {
        notes.iter().map(|n| n.pitch).collect()
    }

    #[test]
    fn a_notes_device_plays_among_the_effects_and_live() {
        let f = fx(
            r#"[{ "kind": "device", "device": { "name": "Fifths", "for": "notes",
            "parts": [{"id":"in","kind":"input"},{"id":"up","kind":"transpose","shift":7},{"id":"out","kind":"output"}],
            "cables": [["in","out"],["in","up"],["up","out"]] } }]"#,
        );
        assert_eq!(f.len(), 1);
        assert_eq!(
            pitches(&apply(&f, &[note(60, 0.0, 0.8)], 0.5, 4.0)),
            vec![60, 67]
        );
        assert_eq!(
            live(&f, 62, 0.8, 0).iter().map(|x| x.0).collect::<Vec<_>>(),
            vec![62, 69]
        );
    }

    #[test]
    fn chord_adds_its_shifts_once_each_and_strums_them_up_or_down() {
        let c = fx(
            r#"[{"kind":"chord","shifts":[{"shift":4},{"shift":7,"velocity":0.5},{"shift":4}]}]"#,
        );
        let out = apply(&c, &[note(60, 0.0, 0.8)], 0.5, 16.0);
        assert_eq!(pitches(&out), vec![60, 64, 67]);
        assert!((out[2].velocity - 0.4).abs() < 1e-9);
        assert!(out.iter().all(|n| n.start == 0.0));
        // 100 ms apart at 120 bpm is a fifth of a beat; negative strums from the top down.
        let up = apply(
            &fx(r#"[{"kind":"chord","shifts":[{"shift":4},{"shift":7}],"strum":100}]"#),
            &[note(60, 0.0, 0.8)],
            0.5,
            16.0,
        );
        assert_eq!(
            up.iter()
                .map(|n| (n.pitch, (n.start * 10.0).round() / 10.0))
                .collect::<Vec<_>>(),
            vec![(60, 0.0), (64, 0.2), (67, 0.4)]
        );
        let down = apply(
            &fx(r#"[{"kind":"chord","shifts":[{"shift":4},{"shift":7}],"strum":-100}]"#),
            &[note(60, 0.0, 0.8)],
            0.5,
            16.0,
        );
        assert_eq!(
            down.iter()
                .map(|n| (n.pitch, (n.start * 10.0).round() / 10.0))
                .collect::<Vec<_>>(),
            vec![(67, 0.0), (64, 0.2), (60, 0.4)]
        );
    }

    #[test]
    fn pitch_moves_notes_and_blocks_folds_or_limits_them_to_its_range() {
        let notes = [note(48, 0.0, 0.8), note(60, 1.0, 0.8), note(84, 2.0, 0.8)];
        let at = |mode: &str| {
            pitches(&apply(
                &fx(&format!(
                    r#"[{{"kind":"pitch","pitch":2,"lowest":48,"range":24,"mode":"{mode}"}}]"#
                )),
                &notes,
                0.5,
                16.0,
            ))
        };
        assert_eq!(at("block"), vec![50, 62]);
        assert_eq!(at("fold"), vec![50, 62, 62]);
        assert_eq!(at("limit"), vec![50, 62, 72]);
    }

    #[test]
    fn scale_puts_notes_on_the_scale_note_at_or_below_them_and_transposes() {
        // A minor: C# goes to C, F# to F, G# to G.
        let a_minor = fx(r#"[{"kind":"scale","base":9,"notes":[0,2,3,5,7,8,10]}]"#);
        assert_eq!(
            pitches(&apply(
                &a_minor,
                &[
                    note(61, 0.0, 0.8),
                    note(66, 1.0, 0.8),
                    note(68, 2.0, 0.8),
                    note(69, 3.0, 0.8)
                ],
                0.5,
                16.0
            )),
            vec![60, 65, 67, 69]
        );
        let up = fx(r#"[{"kind":"scale","base":0,"transpose":7,"lowest":60,"range":12}]"#);
        assert_eq!(
            pitches(&apply(
                &up,
                &[note(59, 0.0, 0.8), note(61, 1.0, 0.8)],
                0.5,
                16.0
            )),
            vec![59, 67]
        );
    }

    #[test]
    fn pitch_and_random_following_the_songs_key_move_notes_in_steps_of_its_scale() {
        // C major: two steps up from C is E, from B is D; down one from C is B; an F# is taken as F first.
        let c = KeyScale {
            base: 0,
            notes: vec![0, 2, 4, 5, 7, 9, 11],
        };
        assert_eq!(by_degrees(60, 2, &c), 64);
        assert_eq!(by_degrees(71, 2, &c), 74);
        assert_eq!(by_degrees(60, -1, &c), 59);
        assert_eq!(by_degrees(66, 1, &c), 67);
        // A minor's base is A: a seventh step from A is the G above, then the octave.
        let a_minor = KeyScale {
            base: 9,
            notes: vec![0, 2, 3, 5, 7, 8, 10],
        };
        assert_eq!(by_degrees(57, 6, &a_minor), 67);
        assert_eq!(by_degrees(57, 7, &a_minor), 69);
        let up = fx(r#"[{"kind":"pitch","pitch":2,"scale":{"base":0,"notes":[0,2,4,5,7,9,11]}}]"#);
        assert_eq!(
            pitches(&apply(
                &up,
                &[note(60, 0.0, 0.8), note(64, 1.0, 0.8), note(71, 2.0, 0.8)],
                0.5,
                16.0
            )),
            vec![64, 67, 74]
        );
        // Random in key: every note it plays is in C major.
        let notes: Vec<Note> = (0..32).map(|k| note(60, f64::from(k) * 0.5, 0.8)).collect();
        let r = fx(
            r#"[{"kind":"random","chance":1,"choices":4,"interval":1,"sign":"bi","scale":{"base":0,"notes":[0,2,4,5,7,9,11]}}]"#,
        );
        assert!(
            apply(&r, &notes, 0.5, 16.0)
                .iter()
                .all(|n| [0, 2, 4, 5, 7, 9, 11].contains(&(n.pitch % 12)))
        );
    }

    #[test]
    fn velocity_reshapes_gates_and_fixes_how_hard_notes_play() {
        let notes = [
            note(60, 0.0, 20.0 / 127.0),
            note(62, 1.0, 64.0 / 127.0),
            note(64, 2.0, 1.0),
        ];
        let vel = |json: &str| {
            apply(&fx(json), &notes, 0.5, 16.0)
                .iter()
                .map(|n| (n.velocity * 127.0).round())
                .collect::<Vec<_>>()
        };
        assert_eq!(
            vel(r#"[{"kind":"velocity","outLo":40,"outHi":100}]"#),
            vec![49.0, 70.0, 100.0]
        );
        assert_eq!(
            vel(r#"[{"kind":"velocity","lowest":40,"range":87,"mode":"gate"}]"#),
            vec![36.0, 127.0]
        );
        assert_eq!(
            vel(r#"[{"kind":"velocity","mode":"fixed","outHi":90}]"#),
            vec![90.0, 90.0, 90.0]
        );
        // Drive pushes the middle up; Compand pushes it out toward the ends.
        let driven = vel(r#"[{"kind":"velocity","drive":1}]"#);
        assert!(driven[1] > 100.0);
        let companded = vel(r#"[{"kind":"velocity","compand":1}]"#);
        assert!((companded[1] - 64.0).abs() < 2.0 && companded[0] < 20.0);
    }

    #[test]
    fn random_moves_notes_by_chance_the_same_each_time_round_and_length_sets_lengths() {
        let notes: Vec<Note> = (0..64).map(|k| note(60, f64::from(k) * 0.5, 0.8)).collect();
        let r = fx(r#"[{"kind":"random","chance":0.5,"choices":2,"interval":12,"sign":"add"}]"#);
        let a = apply(&r, &notes, 0.5, 16.0);
        assert_eq!(pitches(&a), pitches(&apply(&r, &notes, 0.5, 16.0)));
        let moved = a.iter().filter(|n| n.pitch != 60).count();
        assert!((16..=48).contains(&moved), "{moved}");
        assert!(a.iter().all(|n| [60, 72, 84].contains(&n.pitch)));
        assert!(
            pitches(&apply(
                &fx(r#"[{"kind":"random","chance":1,"interval":7,"sign":"sub"}]"#),
                &notes[..4],
                0.5,
                16.0
            ))
            .iter()
            .all(|&p| p == 53)
        );
        let alt = apply(
            &fx(r#"[{"kind":"random","chance":1,"choices":3,"interval":2,"alt":true}]"#),
            &notes[..4],
            0.5,
            16.0,
        );
        assert_eq!(pitches(&alt), vec![62, 64, 66, 62]);
        let len = apply(
            &fx(r#"[{"kind":"length","length":0.5,"gate":0.5}]"#),
            &notes[..1],
            0.5,
            16.0,
        );
        assert!((len[0].length - 0.25).abs() < 1e-9);
    }

    #[test]
    fn a_song_plays_its_tracks_notes_through_their_midi_effects_in_arrange_and_session() {
        let song = crate::song::Song::parse(r#"{"version":2,"tempo":120,"bars":4,"tracks":[{"id":"t1","instrument":"piano","midiFx":[{"kind":"chord","shifts":[{"shift":7}]}],
            "clips":[{"start":0,"length":4,"notes":[{"pitch":60,"start":0,"length":1,"velocity":0.8}]}],
            "slots":[{"bars":1,"notes":[{"pitch":62,"start":0,"length":1,"velocity":0.8}]}]}]}"#).unwrap();
        let t = &song.tracks[0];
        assert_eq!(pitches(&t.clips[0].notes), vec![60, 67]);
        assert_eq!(pitches(&t.slots[0].as_ref().unwrap().notes), vec![62, 69]);
    }

    #[test]
    fn effects_run_in_order_skip_when_off_and_play_live_keys() {
        let chain = fx(
            r#"[{"kind":"chord","shifts":[{"shift":7}]},{"kind":"pitch","pitch":12,"on":false},{"kind":"pitch","pitch":-12},{"kind":"unknown"}]"#,
        );
        assert_eq!(chain.len(), 3);
        assert_eq!(
            pitches(&apply(&chain, &[note(60, 0.0, 0.8)], 0.5, 4.0)),
            vec![48, 55]
        );
        assert_eq!(live(&chain, 60, 0.8, 0), vec![(48, 0.8), (55, 0.8)]);
    }
    fn held(pitches: &[u8], start: f64, length: f64) -> Vec<Note> {
        pitches
            .iter()
            .map(|&p| Note {
                length,
                ..note(p, start, 0.8)
            })
            .collect()
    }

    #[test]
    fn arpeggiator_plays_held_notes_one_by_one_in_its_style_order() {
        let chord = held(&[64, 60, 67], 0.0, 1.0);
        let style = |s: &str| {
            pitches(&apply(
                &fx(&format!(r#"[{{"kind":"arp","style":"{s}"}}]"#)),
                &chord,
                0.5,
                4.0,
            ))
        };
        assert_eq!(style("up"), vec![60, 64, 67, 60]);
        assert_eq!(style("down"), vec![67, 64, 60, 67]);
        assert_eq!(style("upDown"), vec![60, 64, 67, 64]);
        assert_eq!(style("converge"), vec![60, 67, 64, 60]);
        assert_eq!(style("diverge"), vec![64, 67, 60, 64]);
        assert_eq!(style("pinkyUp"), vec![60, 67, 64, 67]);
        assert_eq!(style("thumbUp"), vec![64, 60, 67, 60]);
        assert_eq!(style("chordTrigger").len(), 12);
        let played = vec![
            Note {
                length: 1.0,
                ..note(67, 0.0, 0.8)
            },
            Note {
                length: 0.9,
                ..note(60, 0.1, 0.8)
            },
        ];
        assert_eq!(
            pitches(&apply(
                &fx(r#"[{"kind":"arp","style":"playOrder","rate":0.5}]"#),
                &played,
                0.5,
                4.0
            )),
            vec![67, 60]
        );
        // Each step is a rate long times the gate, on the beat grid.
        let a = apply(
            &fx(r#"[{"kind":"arp","rate":0.5,"gate":0.5}]"#),
            &chord,
            0.5,
            4.0,
        );
        assert_eq!(
            a.iter().map(|n| (n.start, n.length)).collect::<Vec<_>>(),
            vec![(0.0, 0.25), (0.5, 0.25)]
        );
        // Random Other plays every note once before any again.
        let r = pitches(&apply(
            &fx(r#"[{"kind":"arp","style":"randomOther"}]"#),
            &held(&[60, 62, 64, 65], 0.0, 1.0),
            0.5,
            4.0,
        ));
        let mut first = r.clone();
        first.sort_unstable();
        assert_eq!(first, vec![60, 62, 64, 65]);
        let once = |s: &str| {
            pitches(&apply(
                &fx(&format!(r#"[{{"kind":"arp","style":"{s}"}}]"#)),
                &held(&[60, 62, 64, 65], 0.0, 2.0),
                0.5,
                4.0,
            ))
        };
        assert_eq!(once("randomOnce")[..4], once("randomOnce")[4..]);
        assert!(once("random").iter().all(|p| [60, 62, 64, 65].contains(p)));
    }

    #[test]
    fn arpeggiator_transposes_repeats_offsets_holds_and_retriggers() {
        let two = held(&[60, 64], 0.0, 2.0);
        let run = |json: &str, notes: &[Note]| pitches(&apply(&fx(json), notes, 0.5, 4.0));
        assert_eq!(
            run(r#"[{"kind":"arp","steps":2,"distance":12}]"#, &two),
            vec![60, 64, 72, 76, 84, 88, 60, 64]
        );
        assert_eq!(
            run(
                r#"[{"kind":"arp","steps":1,"distance":-12,"offset":1}]"#,
                &two
            ),
            vec![64, 48, 52, 60, 64, 48, 52, 60]
        );
        assert_eq!(run(r#"[{"kind":"arp","repeats":1}]"#, &two), vec![60, 64]);
        // Hold keeps the last notes going to the clip's end; without it they stop when let go.
        let short = held(&[60, 64], 0.0, 0.5);
        assert_eq!(run(r#"[{"kind":"arp"}]"#, &short).len(), 2);
        assert_eq!(run(r#"[{"kind":"arp","hold":true}]"#, &short).len(), 16);
        // A new note starts the pattern again with Note retrigger; Beat starts it every interval.
        let mut more = held(&[60, 64], 0.0, 2.0);
        more.push(Note {
            length: 1.25,
            ..note(67, 0.75, 0.8)
        });
        assert_eq!(
            run(r#"[{"kind":"arp","retrigger":"note"}]"#, &more)[..5],
            [60, 64, 60, 60, 64]
        );
        assert_eq!(
            run(
                r#"[{"kind":"arp","retrigger":"beat","interval":0.5}]"#,
                &held(&[60, 62, 64], 0.0, 1.0)
            ),
            vec![60, 62, 60, 62]
        );
    }

    #[test]
    fn arpeggiator_velocity_moves_to_its_target_and_then_later_effects_take_its_notes() {
        let notes = held(&[60], 0.0, 4.0);
        // 120 bpm: a sixteenth is 125 ms, so 500 ms decay reaches the target at the fifth step.
        let v = apply(
            &fx(r#"[{"kind":"arp","velocity":true,"decay":500,"target":0}]"#),
            &notes,
            0.5,
            4.0,
        );
        assert_eq!(v.len(), 4);
        assert!(v.windows(2).all(|w| w[1].velocity < w[0].velocity));
        let chain = fx(r#"[{"kind":"arp","rate":1},{"kind":"pitch","pitch":12}]"#);
        assert_eq!(
            pitches(&apply(&chain, &notes, 0.5, 4.0)),
            vec![72, 72, 72, 72]
        );
        assert_eq!(live(&chain, 60, 0.8, 0), vec![(72, 0.8)]);
    }
    #[test]
    fn note_echo_repeats_each_note_quieter_and_moved_until_too_quiet() {
        let notes = [note(60, 0.0, 0.8)];
        let e = apply(
            &fx(r#"[{"kind":"noteEcho","steps":2,"pitch":12,"velocity":0.5,"feedback":0.5}]"#),
            &notes,
            0.5,
            16.0,
        );
        assert_eq!(pitches(&e)[..4], [60, 72, 84, 96]);
        assert_eq!(
            e.iter().map(|n| n.start).take(3).collect::<Vec<_>>(),
            vec![0.0, 0.5, 1.0]
        );
        assert!((e[1].velocity - 0.4).abs() < 1e-9 && (e[2].velocity - 0.2).abs() < 1e-9);
        // Muted input plays only the echoes; milliseconds at 120 bpm (0.5 s a beat): 250 ms is half a beat.
        let m = apply(
            &fx(r#"[{"kind":"noteEcho","sync":false,"ms":250,"mute":true,"feedback":0}]"#),
            &notes,
            0.5,
            16.0,
        );
        assert_eq!(
            m.iter().map(|n| (n.pitch, n.start)).collect::<Vec<_>>(),
            vec![(60, 0.5)]
        );
        // Swing moves every other echo; no feedback still echoes once; live keys sound as played.
        let s = apply(
            &fx(r#"[{"kind":"noteEcho","steps":4,"swing":1.25,"feedback":0.9}]"#),
            &notes,
            0.5,
            16.0,
        );
        assert_eq!(
            s.iter().map(|n| n.start).take(4).collect::<Vec<_>>(),
            vec![0.0, 1.25, 2.0, 3.25]
        );
        assert!(s.len() > 20 && s.len() <= 33);
        assert_eq!(
            live(&fx(r#"[{"kind":"noteEcho","mute":true}]"#), 60, 0.8, 0),
            vec![(60, 0.8)]
        );
    }

    fn ons(events: &[(f64, ArpEvent)]) -> Vec<(u8, u32)> {
        events
            .iter()
            .filter_map(|(t, e)| match e {
                ArpEvent::On(p, _) => Some((*p, (t * 1000.0).round() as u32)),
                ArpEvent::Off(_) => None,
            })
            .collect()
    }
    fn the_arp(json: &str) -> Arp {
        match fx(json).remove(0) {
            MidiFx::Arp(a) => a,
            _ => unreachable!(),
        }
    }

    #[test]
    fn a_live_arpeggiator_steps_through_the_keys_held_from_the_first_and_stops_when_they_are_lifted()
     {
        // Up in sixteenths at 120 bpm: a step every 125 ms.
        let a = the_arp(r#"[{"kind":"arp","style":"up"}]"#);
        let mut live = LiveArp::default();
        live.press(&a, 64, 0.8, 0.0, 0.5);
        assert_eq!(ons(&live.due(&a, 0.0, 0.5)), vec![(64, 0)]);
        live.press(&a, 60, 0.7, 0.01, 0.5);
        // The next steps take both keys, lowest first, on from where the run is.
        assert_eq!(ons(&live.due(&a, 0.3, 0.5)), vec![(64, 125), (60, 250)]);
        assert_eq!(live.played(), 3);
        live.lift(&a, 60, 0.31, 0.5);
        live.lift(&a, 64, 0.32, 0.5);
        let rest = live.due(&a, 2.0, 0.5);
        assert!(ons(&rest).is_empty(), "{rest:?}");
        assert!(
            rest.iter().any(|(_, e)| matches!(e, ArpEvent::Off(60))),
            "{rest:?}"
        );
        assert!(live.idle());
    }

    #[test]
    fn a_live_arpeggiator_holds_its_keys_after_they_are_lifted_until_a_new_chord() {
        let a = the_arp(r#"[{"kind":"arp","style":"up","hold":true,"rate":0.5}]"#);
        let mut live = LiveArp::default();
        live.press(&a, 60, 0.8, 0.0, 0.5);
        live.press(&a, 67, 0.8, 0.0, 0.5);
        live.lift(&a, 60, 0.1, 0.5);
        live.lift(&a, 67, 0.1, 0.5);
        // Eighths, 250 ms apart: it plays on with nothing held.
        assert_eq!(
            ons(&live.due(&a, 0.8, 0.5)),
            vec![(60, 0), (67, 250), (60, 500), (67, 750)]
        );
        assert!(!live.idle());
        // A key pressed with none held starts a new run of it alone.
        live.press(&a, 72, 0.8, 1.0, 0.5);
        assert_eq!(ons(&live.due(&a, 1.3, 0.5)), vec![(72, 1000), (72, 1250)]);
        // Stopped, what sounds is lifted.
        assert_eq!(live.stop(), vec![72]);
        assert!(live.idle());
    }
}
