//! Plug-in effects in a track's chain (docs/design/plugins.md, step 2). Each plug-in runs in `mobius-plugins`, a
//! process of its own, started by the host side; the engine only ever sees the audio half of it, kept here by the
//! effect's id so a chain rebuilt for a changed song finds the same running plug-in again.
//!
//! A song keeps a plug-in effect as `{ "id", "kind": "plugin", "on", "plugin": { "file", "id", "name", "vendor",
//! "state" }, "params": { "<param id>": value } }`. Its settings are aimed at as `"p<param id>"` (so automation, the
//! MIDI map and macros name them `fx:<effect id>:p<param id>`).

use crate::fx::QUANTUM;
use crate::song::{Expression, auto_value_at};
use crate::voice::LiveExpression;
use mobius_plugin_link::Expressing;
pub use mobius_plugin_link::{Event, Outcome, Transport};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU8, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

/// The audio half of a hosted plug-in: [`mobius_plugin_link::Audio`], or a stand-in in tests.
pub trait Hosted: Send {
    /// One block through the effect; a late block comes back dry. `offline` (a render nobody is listening to) waits
    /// as long as the block takes rather than half a block.
    fn process(
        &mut self,
        input: [&[f32]; 2],
        output: [&mut [f32]; 2],
        events: &[Event],
        offline: bool,
    ) -> Outcome;
    /// Where the song is at the next block's first sample, for a plug-in synced to tempo; none while stopped.
    fn transport(&mut self, _transport: Option<Transport>) {}
}

thread_local! {
    /// The song's time signature, as (beats in a bar, the note a beat is), set by the renderer for each piece.
    static SIGNATURE: std::cell::Cell<(u16, u16)> = const { std::cell::Cell::new((4, 4)) };
    /// Set on the thread that plays sound out ([`mark_realtime`]); everywhere else is a render nobody is listening
    /// to, which waits for each block as long as it takes.
    static REALTIME: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Marks this thread as the one sound is played out on, where a late block must not hold anything up.
pub fn mark_realtime() {
    REALTIME.with(|r| r.set(true));
}

/// Sets the time signature plug-ins are told, from a bar's length and a beat's, in quarter notes (7/8 is 3.5 and 0.5).
pub(crate) fn set_signature(bar: f64, unit: f64) {
    let unit = if unit.is_finite() && unit > 0.0 {
        unit
    } else {
        1.0
    };
    let (num, den) = ((bar / unit).round(), (4.0 / unit).round());
    let ok = (1.0..=64.0).contains(&num) && (1.0..=64.0).contains(&den);
    SIGNATURE.with(|s| s.set(if ok { (num as u16, den as u16) } else { (4, 4) }));
}

/// The transport for a block starting at song `clock` (its beat, and the beats a sample) at `rate`; none while the
/// song is stopped.
fn transport_at(clock: Option<(f64, f64)>, rate: f64) -> Option<Transport> {
    let (beat, per) = clock?;
    let tempo = per * rate * 60.0;
    (tempo.is_finite() && tempo > 0.0).then(|| Transport {
        tempo,
        beat,
        playing: true,
        signature: SIGNATURE.with(std::cell::Cell::get),
    })
}

/// How long a render waits for one block before it goes out dry.
const OFFLINE_WAIT: Duration = Duration::from_secs(2);

impl Hosted for mobius_plugin_link::Audio {
    fn process(
        &mut self,
        input: [&[f32]; 2],
        output: [&mut [f32]; 2],
        events: &[Event],
        offline: bool,
    ) -> Outcome {
        let wait = self.wait;
        if offline {
            self.wait = OFFLINE_WAIT;
        }
        let outcome = mobius_plugin_link::Audio::process(self, input, output, events, true);
        self.wait = wait;
        outcome
    }

    fn transport(&mut self, transport: Option<Transport>) {
        self.set_transport(transport);
    }
}

/// How a plug-in effect is doing, for its device's head.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// Not started here (its file is missing on this computer, or it is still loading).
    Absent,
    Running,
    /// Its last block was late, so the dry sound went out instead.
    Late,
    /// Its program ended: "Stopped working. Reload".
    Stopped,
}

/// One running plug-in, shared by every chain made for its effect.
pub struct Slot {
    hosted: Mutex<Box<dyn Hosted>>,
    status: AtomicU8,
    late: AtomicU32,
    /// How many samples late its sound comes out (CLAP's latency), which the other tracks wait for.
    latency: u32,
}

impl Slot {
    pub fn status(&self) -> Status {
        match self.status.load(Ordering::Relaxed) {
            1 => Status::Running,
            2 => Status::Late,
            3 => Status::Stopped,
            _ => Status::Absent,
        }
    }

    /// Blocks that went out dry since it started.
    pub fn late_blocks(&self) -> u32 {
        self.late.load(Ordering::Relaxed)
    }

    fn report(&self, outcome: Outcome) {
        let status = match outcome {
            Outcome::Done => 1,
            Outcome::Late => {
                self.late.fetch_add(1, Ordering::Relaxed);
                2
            }
            Outcome::Stopped => 3,
        };
        self.status.store(status, Ordering::Relaxed);
    }
}

fn registry() -> &'static Mutex<HashMap<String, Arc<Slot>>> {
    static PLUGINS: OnceLock<Mutex<HashMap<String, Arc<Slot>>>> = OnceLock::new();
    PLUGINS.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Keeps `hosted` as the running plug-in of effect `id`, replacing (and so ending) any before it. Chains made after
/// this find it; a chain made before keeps the old one until the song next changes.
pub fn insert(id: &str, hosted: Box<dyn Hosted>) {
    insert_late(id, hosted, 0);
}

/// [`insert`] for a plug-in whose sound comes out `latency` samples late (its hello says so); a song made after
/// this delays its other tracks to match (plug-in delay compensation).
pub fn insert_late(id: &str, hosted: Box<dyn Hosted>, latency: u32) {
    let slot = Arc::new(Slot {
        hosted: Mutex::new(hosted),
        status: AtomicU8::new(1),
        late: AtomicU32::new(0),
        latency,
    });
    if let Ok(mut map) = registry().lock() {
        map.insert(id.to_owned(), slot);
    }
}

/// Lets go of effect `id`'s plug-in (removed from the song): it ends once no chain holds it.
pub fn remove(id: &str) {
    if let Ok(mut map) = registry().lock() {
        map.remove(id);
    }
}

/// Effect `id`'s running plug-in, if it has one here.
pub fn slot(id: &str) -> Option<Arc<Slot>> {
    registry().lock().ok()?.get(id).cloned()
}

/// How effect `id`'s plug-in is doing.
pub fn status(id: &str) -> Status {
    slot(id).map_or(Status::Absent, |s| s.status())
}

/// A plug-in effect in a chain.
pub(crate) struct Unit {
    pub(crate) key: u64,
    slot: Arc<Slot>,
    /// Its parameters by id, as the song (or automation) has them, and the value last sent (NaN before).
    params: Vec<(u32, f64, f64)>,
    events: Vec<Event>,
    out: [[f32; QUANTUM]; 2],
}

impl Unit {
    /// The unit for plug-in effect `e`, or None when its plug-in isn't running here (the chain then passes the sound
    /// straight through, and the device says why).
    pub(crate) fn new(e: &Value, key: u64) -> Option<Unit> {
        let slot = slot(e.get("id")?.as_str()?)?;
        let mut params: Vec<(u32, f64, f64)> = e
            .get("params")
            .and_then(Value::as_object)
            .into_iter()
            .flatten()
            .filter_map(|(id, v)| Some((id.parse().ok()?, v.as_f64()?, f64::NAN)))
            .collect();
        params.sort_by_key(|p| p.0);
        Some(Unit {
            key,
            slot,
            params,
            events: Vec::with_capacity(mobius_plugin_link::MAX_EVENTS),
            out: [[0.0; QUANTUM]; 2],
        })
    }

    /// The place of parameter `id` among the ones the song sets, for aiming at it.
    pub(crate) fn param(&self, id: u32) -> Option<usize> {
        self.params.iter().position(|p| p.0 == id)
    }

    /// How many samples late its sound comes out.
    pub(crate) fn latency(&self) -> u32 {
        self.slot.latency
    }

    pub(crate) fn get(&self, k: usize) -> f64 {
        self.params.get(k).map_or(0.0, |p| p.1)
    }

    pub(crate) fn set(&mut self, k: usize, value: f64) {
        if let Some(p) = self.params.get_mut(k) {
            p.1 = value;
        }
    }

    /// Runs `l` and `r` (at most [`QUANTUM`] long) through the plug-in, in place. Settings that moved go in as
    /// parameter events at the block's first sample. When the plug-in is busy, late or stopped, the sound passes
    /// through dry.
    pub(crate) fn process(
        &mut self,
        l: &mut [f32],
        r: &mut [f32],
        clock: Option<(f64, f64)>,
        rate: f64,
    ) {
        let n = l.len().min(r.len()).min(QUANTUM);
        self.events.clear();
        for p in &mut self.params {
            if p.1.to_bits() != p.2.to_bits() {
                self.events.push(Event::Param {
                    time: 0,
                    id: p.0,
                    value: p.1,
                });
            }
        }
        let Ok(mut hosted) = self.slot.hosted.try_lock() else {
            return;
        };
        hosted.transport(transport_at(clock, rate));
        let [ol, or] = &mut self.out;
        let outcome = hosted.process(
            [&l[..n], &r[..n]],
            [&mut ol[..n], &mut or[..n]],
            &self.events,
            !REALTIME.with(std::cell::Cell::get),
        );
        drop(hosted);
        self.slot.report(outcome);
        if outcome == Outcome::Done {
            for p in &mut self.params {
                p.2 = p.1;
            }
            l[..n].copy_from_slice(&ol[..n]);
            r[..n].copy_from_slice(&or[..n]);
        }
    }
}

/// The registry key of track `track`'s plug-in instrument.
pub fn instrument_key(track: &str) -> String {
    format!("{track}:instrument")
}

/// A plug-in instrument on a track (docs/design/plugins.md): the track's notes go in as note events on their own
/// sample, and the plug-in's sound is the track's. Its parameters are set from the song as an effect's are.
pub(crate) struct Instrument {
    slot: Arc<Slot>,
    params: Vec<(u32, f64, f64)>,
    /// This piece's events, timed from its first sample, and the notes held with the sample each ends on.
    events: Vec<Event>,
    held: Vec<(u16, u64)>,
    /// The piece's first sample.
    from: u64,
    /// While the song plays, its beat at the piece's first sample, the beats a sample, and the sample rate.
    clock: Option<(f64, f64, f64)>,
    /// Not yet played: the first block clears any note an earlier player left held.
    fresh: bool,
    silent: [f32; QUANTUM],
    out: [[f32; QUANTUM]; 2],
    chunk: Vec<Event>,
    /// Keys pressed and lifted on a keyboard, not yet placed: how many samples from the next piece's start, the key,
    /// and its velocity and how long it lasts in samples (none until lifted), or none for a lift.
    played: Vec<(usize, u8, Option<Press>)>,
    /// Held notes whose expression moves: their lines or a keyboard's, sent at the start of each chunk they change in.
    expressing: Vec<NoteExpression>,
    /// The share of the way a keyboard's expression glides in one chunk, at the rate the engine plays.
    glide: f64,
}

/// A held note's expression (MPE: bend, slide, pressure), sent to the plug-in as the note's own (CLAP's note
/// expressions; VST3's note expression and polyphonic pressure).
#[derive(Debug, Clone)]
struct NoteExpression {
    key: u16,
    /// The sample the note starts on.
    start: u64,
    /// Its lines, and the beats a sample, read from its start.
    lines: Option<(Expression, f64)>,
    /// Where a keyboard has moved it, glided to.
    live: Option<LiveExpression>,
    /// Bend in semitones, slide and pressure (NaN until it has one), now and as last sent.
    now: [f64; 3],
    sent: [f64; 3],
}

/// How far a dimension moves before it is sent again: a hundredth of a semitone, a five-hundredth of the others.
const EXPRESSION_STEP: [f64; 3] = [0.01, 0.002, 0.002];

/// A key pressed: its velocity, and how long it lasts in samples (none until lifted).
type Press = (f64, Option<u64>);

/// The longest a held key lasts before it is let go anyway (an hour at 48 kHz), so nothing hangs forever.
const HELD_SAMPLES: u64 = 48_000 * 3600;

impl Instrument {
    /// The instrument for a track whose plug-in is `value` (`{ "plugin": {..}, "params": {..} }`) running as `key`;
    /// None when it isn't running here (the track is then silent, and its device says why).
    pub(crate) fn new(key: &str, value: Option<&Value>) -> Option<Instrument> {
        let slot = slot(key)?;
        let mut params: Vec<(u32, f64, f64)> = value
            .and_then(|v| v.get("params"))
            .and_then(Value::as_object)
            .into_iter()
            .flatten()
            .filter_map(|(id, v)| Some((id.parse().ok()?, v.as_f64()?, f64::NAN)))
            .collect();
        params.sort_by_key(|p| p.0);
        Some(Instrument {
            slot,
            params,
            events: Vec::with_capacity(mobius_plugin_link::MAX_EVENTS),
            held: Vec::with_capacity(128),
            from: 0,
            clock: None,
            fresh: true,
            silent: [0.0; QUANTUM],
            out: [[0.0; QUANTUM]; 2],
            chunk: Vec::with_capacity(mobius_plugin_link::MAX_EVENTS),
            played: Vec::with_capacity(64),
            expressing: Vec::with_capacity(128),
            glide: 0.25,
        })
    }

    /// Takes over what `old` was holding when it plays the same running plug-in, so a song changed while it plays
    /// doesn't cut its notes.
    pub(crate) fn adopt(&mut self, old: &mut Instrument) {
        if Arc::ptr_eq(&self.slot, &old.slot) {
            std::mem::swap(&mut self.held, &mut old.held);
            std::mem::swap(&mut self.expressing, &mut old.expressing);
            self.fresh = old.fresh;
            old.fresh = true;
            for p in &mut self.params {
                p.2 = old
                    .params
                    .iter()
                    .find(|o| o.0 == p.0)
                    .map_or(f64::NAN, |o| o.2);
            }
        }
    }

    /// Whether `other` plays the same running plug-in.
    pub(crate) fn same(&self, other: &Instrument) -> bool {
        Arc::ptr_eq(&self.slot, &other.slot)
    }

    /// Something else played the plug-in since: what this held is gone, and its next block clears any note left.
    pub(crate) fn reset(&mut self) {
        self.held.clear();
        self.expressing.clear();
        self.played.clear();
        self.fresh = true;
        for p in &mut self.params {
            p.2 = f64::NAN;
        }
    }

    /// Whether a key is held or waiting to be placed.
    pub(crate) fn holding(&self) -> bool {
        !self.held.is_empty() || !self.played.is_empty()
    }

    /// A key pressed `wait` samples into the next piece, held for `samples` (or until lifted); past the room there
    /// is, it isn't played.
    pub(crate) fn press(&mut self, pitch: u8, velocity: f64, wait: usize, samples: Option<u64>) {
        if self.played.len() < self.played.capacity() {
            self.played.push((wait, pitch, Some((velocity, samples))));
        }
    }

    /// A keyboard moved `pitch`'s held note to `e`: it glides there over the coming chunks, as notes of our own do
    /// at `rate`.
    pub(crate) fn express(&mut self, pitch: u8, e: LiveExpression, rate: f64) {
        self.glide = 1.0 - (-(QUANTUM as f64) / (rate.max(1.0) * crate::voice::EXPR_GLIDE)).exp();
        let key = u16::from(pitch.min(127));
        if let Some(n) = self.expressing.iter_mut().find(|n| n.key == key) {
            n.live = Some(e);
            n.lines = None;
        } else if self.expressing.len() < self.expressing.capacity() {
            self.expressing.push(NoteExpression {
                key,
                start: 0,
                lines: None,
                live: Some(e),
                now: [0.0, 0.5, f64::NAN],
                sent: [f64::NAN; 3],
            });
        }
    }

    /// The held notes' expression for the `len` samples from sample `now`, sent into this chunk where it moved: from
    /// a note's own lines, or gliding towards where a keyboard put it. A note starting in the chunk gets its first
    /// values on its own sample, after it starts.
    fn send_expression(&mut self, now: u64, len: usize) {
        let (held, played, glide) = (&self.held, &self.played, self.glide);
        // Notes let go (and not about to start) take theirs with them.
        self.expressing.retain(|n| {
            held.iter().any(|h| h.0 == n.key)
                || played.iter().any(|p| u16::from(p.1) == n.key)
                || n.start > now
        });
        for n in &mut self.expressing {
            if n.start >= now + len as u64 {
                continue;
            }
            let (now, time) = if n.start > now {
                (n.start, (n.start - now) as u32)
            } else {
                (now, 0)
            };
            if let Some(t) = n.live {
                let target = [
                    t.bend.clamp(-48.0, 48.0),
                    t.slide.clamp(0.0, 1.0),
                    t.pressure.map_or(f64::NAN, |p| p.clamp(0.0, 1.0)),
                ];
                for (v, t) in n.now.iter_mut().zip(target) {
                    *v = if t.is_nan() {
                        f64::NAN
                    } else if v.is_nan() {
                        t
                    } else {
                        *v + (t - *v) * glide
                    };
                }
            } else if let Some((lines, per)) = &n.lines {
                let beat = (now - n.start) as f64 * per;
                let at = |line: &Option<Arc<[crate::song::AutoPoint]>>, rest: f64| {
                    line.as_deref().map(|p| auto_value_at(p, beat, rest))
                };
                n.now = [
                    at(&lines.bend, 0.0).unwrap_or(0.0),
                    at(&lines.slide, 0.5).unwrap_or(0.5),
                    at(&lines.pressure, 1.0).unwrap_or(f64::NAN),
                ];
            }
            for (i, what) in [
                Expressing::Tuning,
                Expressing::Brightness,
                Expressing::Pressure,
            ]
            .into_iter()
            .enumerate()
            {
                let (v, was) = (n.now[i], n.sent[i]);
                // Only what it has: a note never bent sends no tuning, one never pressed no pressure.
                let rests = [0.0, 0.5, f64::NAN][i];
                let moved = if was.is_nan() {
                    !v.is_nan() && (rests.is_nan() || (v - rests).abs() >= EXPRESSION_STEP[i])
                } else {
                    !v.is_nan() && (v - was).abs() >= EXPRESSION_STEP[i]
                };
                if moved && self.chunk.len() < mobius_plugin_link::MAX_EVENTS {
                    self.chunk.push(Event::Expression {
                        time,
                        channel: 0,
                        key: n.key,
                        what,
                        value: v,
                    });
                    n.sent[i] = v;
                }
            }
        }
    }

    /// A key lifted `wait` samples into the next piece.
    pub(crate) fn lift(&mut self, pitch: u8, wait: usize) {
        if self.played.len() < self.played.capacity() {
            self.played.push((wait, pitch, None));
        }
    }

    /// A new piece starting at sample `from`.
    pub(crate) fn begin(&mut self, from: u64) {
        self.from = from;
        self.clock = None;
        self.events.clear();
    }

    /// The song plays this piece from `beat`, `per` beats a sample, at `rate`: plug-ins synced to tempo follow it.
    pub(crate) fn set_clock(&mut self, beat: f64, per: f64, rate: f64) {
        self.clock = Some((beat, per, rate));
    }

    /// A note of `pitch` at `velocity` (0 to 1) starting `offset` samples into this piece, lasting `samples`; its
    /// expression lines, if it has some, read at `beats_per_sample`.
    pub(crate) fn note(
        &mut self,
        pitch: u8,
        velocity: f64,
        offset: usize,
        samples: u64,
        expression: Option<(&Expression, f64)>,
    ) {
        let key = u16::from(pitch.min(127));
        let at = self.from + offset as u64;
        // The key's earlier note takes its lines with it; a keyboard's hold on the key stays (it is this note's).
        self.expressing.retain(|e| {
            e.key != key || (e.live.is_some() && expression.is_none_or(|(l, _)| l.is_empty()))
        });
        if let Some((lines, per)) = expression.filter(|(l, _)| !l.is_empty())
            && self.expressing.len() < self.expressing.capacity()
        {
            self.expressing.push(NoteExpression {
                key,
                start: at,
                lines: Some((lines.clone(), per)),
                live: None,
                now: [0.0, 0.5, f64::NAN],
                sent: [f64::NAN; 3],
            });
        }
        // The same key again ends the one held first.
        if let Some(k) = self.held.iter().position(|h| h.0 == key) {
            self.held.swap_remove(k);
            self.push(Event::NoteOff {
                time: offset as u32,
                channel: 0,
                key,
                velocity: 0.0,
            });
        }
        self.push(Event::NoteOn {
            time: offset as u32,
            channel: 0,
            key,
            velocity: velocity.clamp(0.0, 1.0),
        });
        self.held.push((key, at + samples.max(1)));
    }

    fn push(&mut self, e: Event) {
        if self.events.len() < mobius_plugin_link::MAX_EVENTS {
            self.events.push(e);
        }
    }

    /// The plug-in's sound for this piece, added into `left` and `right`: notes that end in it are let go on their
    /// sample, settings that moved go in at its start. A busy, late or stopped plug-in adds nothing.
    pub(crate) fn render(&mut self, left: &mut [f32], right: &mut [f32]) {
        self.render_moving(left, right, |_, _| {});
    }

    /// The place of parameter `id` among the ones the song sets, for automation to aim at.
    pub(crate) fn param(&self, id: u32) -> Option<usize> {
        self.params.iter().position(|p| p.0 == id)
    }

    /// How many samples late its sound comes out.
    pub(crate) fn latency(&self) -> u32 {
        self.slot.latency
    }

    /// Where parameter `k` rests, as the song sets it.
    pub(crate) fn get(&self, k: usize) -> f64 {
        self.params.get(k).map_or(0.0, |p| p.1)
    }

    /// As [`Instrument::render`], with `moved` setting parameters (by their place: id, value, value sent) at the start
    /// of each 128-sample chunk, given how far into the piece it is.
    pub(crate) fn render_moving(
        &mut self,
        left: &mut [f32],
        right: &mut [f32],
        mut moved: impl FnMut(usize, &mut [(u32, f64, f64)]),
    ) {
        let frames = left.len().min(right.len());
        let (from, to) = (self.from, self.from + frames as u64);
        // Keys played on a keyboard that fall in this piece.
        let mut k = 0;
        while k < self.played.len() {
            let (wait, pitch, press) = self.played[k];
            if wait >= frames {
                self.played[k].0 = wait - frames;
                k += 1;
                continue;
            }
            self.played.remove(k);
            match press {
                Some((velocity, samples)) => {
                    self.note(pitch, velocity, wait, samples.unwrap_or(HELD_SAMPLES), None)
                }
                None => {
                    let key = u16::from(pitch.min(127));
                    self.held.retain(|h| h.0 != key);
                    self.push(Event::NoteOff {
                        time: wait as u32,
                        channel: 0,
                        key,
                        velocity: 0.0,
                    });
                }
            }
        }
        if std::mem::take(&mut self.fresh) {
            for key in 0..128u16 {
                self.push(Event::NoteOff {
                    time: 0,
                    channel: 0,
                    key,
                    velocity: 0.0,
                });
            }
        }
        let mut k = 0;
        while k < self.held.len() {
            let (key, end) = self.held[k];
            if end < to {
                self.held.swap_remove(k);
                self.push(Event::NoteOff {
                    time: end.saturating_sub(from) as u32,
                    channel: 0,
                    key,
                    velocity: 0.0,
                });
            } else {
                k += 1;
            }
        }
        // In time order; at one sample settings first, then note offs, then note ons, so a note played again
        // restarts. (Unstable sorting doesn't allocate.)
        self.events.sort_unstable_by_key(|e| (e.time(), rank(e)));
        let offline = !REALTIME.with(std::cell::Cell::get);
        let (mut at, mut next) = (0, 0);
        while at < frames {
            let n = (frames - at).min(QUANTUM);
            self.chunk.clear();
            // Settings where automation has them at this chunk's start, sent when they moved (first, at its start).
            moved(at, &mut self.params);
            for &(id, value, sent) in &self.params {
                if value.to_bits() != sent.to_bits()
                    && self.chunk.len() < mobius_plugin_link::MAX_EVENTS / 2
                {
                    self.chunk.push(Event::Param { time: 0, id, value });
                }
            }
            while let Some(e) = self.events.get(next) {
                let Some(time) = (e.time() as usize).checked_sub(at).filter(|&t| t < n) else {
                    break;
                };
                self.chunk.push(retimed(e, time as u32));
                next += 1;
            }
            if !self.expressing.is_empty() {
                self.send_expression(from + at as u64, n);
                // A note's expression comes after it starts on the same sample.
                self.chunk.sort_by_key(|e| (e.time(), rank(e)));
            }
            let hosted = if offline {
                self.slot.hosted.lock().ok()
            } else {
                self.slot.hosted.try_lock().ok()
            };
            let transport = self.clock.and_then(|(beat, per, rate)| {
                transport_at(Some((beat + at as f64 * per, per)), rate)
            });
            let outcome = hosted.map(|mut h| {
                h.transport(transport);
                let [ol, or] = &mut self.out;
                h.process(
                    [&self.silent[..n], &self.silent[..n]],
                    [&mut ol[..n], &mut or[..n]],
                    &self.chunk,
                    offline,
                )
            });
            if let Some(outcome) = outcome {
                self.slot.report(outcome);
            }
            if outcome == Some(Outcome::Done) {
                for p in &mut self.params {
                    p.2 = p.1;
                }
                let [ol, or] = &self.out;
                for (o, i) in left[at..at + n].iter_mut().zip(&ol[..n]) {
                    *o += *i;
                }
                for (o, i) in right[at..at + n].iter_mut().zip(&or[..n]) {
                    *o += *i;
                }
            }
            at += n;
        }
        self.events.clear();
    }
}

/// Where an event goes among those on one sample.
fn rank(e: &Event) -> u8 {
    match e {
        Event::Param { .. } => 0,
        Event::NoteOff { .. } => 1,
        Event::NoteOn { .. } => 2,
        Event::Expression { .. } => 3,
    }
}

/// `e` at `time` in a block of its own.
fn retimed(e: &Event, time: u32) -> Event {
    match *e {
        Event::NoteOn {
            channel,
            key,
            velocity,
            ..
        } => Event::NoteOn {
            time,
            channel,
            key,
            velocity,
        },
        Event::NoteOff {
            channel,
            key,
            velocity,
            ..
        } => Event::NoteOff {
            time,
            channel,
            key,
            velocity,
        },
        Event::Param { id, value, .. } => Event::Param { time, id, value },
        Event::Expression {
            channel,
            key,
            what,
            value,
            ..
        } => Event::Expression {
            time,
            channel,
            key,
            what,
            value,
        },
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
pub(crate) mod tests {
    use super::*;
    use std::sync::atomic::AtomicBool;

    /// Multiplies by its parameter 1 (starting at 1), or answers late or stopped as told.
    pub(crate) struct Gain {
        pub(crate) volume: f32,
        pub(crate) late: Arc<AtomicBool>,
        pub(crate) stopped: Arc<AtomicBool>,
    }

    impl Hosted for Gain {
        fn process(
            &mut self,
            input: [&[f32]; 2],
            output: [&mut [f32]; 2],
            events: &[Event],
            _offline: bool,
        ) -> Outcome {
            for e in events {
                if let Event::Param { id: 1, value, .. } = *e {
                    self.volume = value as f32;
                }
            }
            if self.late.load(Ordering::Relaxed) || self.stopped.load(Ordering::Relaxed) {
                for (o, i) in output.into_iter().zip(input) {
                    o.copy_from_slice(i);
                }
                return if self.stopped.load(Ordering::Relaxed) {
                    Outcome::Stopped
                } else {
                    Outcome::Late
                };
            }
            for (o, i) in output.into_iter().zip(input) {
                for (o, i) in o.iter_mut().zip(i) {
                    *o = i * self.volume;
                }
            }
            Outcome::Done
        }
    }

    pub(crate) fn gain(id: &str) -> (Arc<AtomicBool>, Arc<AtomicBool>) {
        let (late, stopped) = (
            Arc::new(AtomicBool::new(false)),
            Arc::new(AtomicBool::new(false)),
        );
        insert(
            id,
            Box::new(Gain {
                volume: 1.0,
                late: late.clone(),
                stopped: stopped.clone(),
            }),
        );
        (late, stopped)
    }

    /// Puts its sound out `n` samples late, as a look-ahead limiter does, and says so.
    pub(crate) struct Late {
        held: std::collections::VecDeque<(f32, f32)>,
    }

    impl Hosted for Late {
        fn process(
            &mut self,
            input: [&[f32]; 2],
            output: [&mut [f32]; 2],
            _events: &[Event],
            _offline: bool,
        ) -> Outcome {
            let [ol, or] = output;
            for i in 0..input[0].len() {
                self.held.push_back((input[0][i], input[1][i]));
                let (a, b) = self.held.pop_front().unwrap();
                ol[i] = a;
                or[i] = b;
            }
            Outcome::Done
        }
    }

    pub(crate) fn late(id: &str, n: u32) {
        insert_late(
            id,
            Box::new(Late {
                held: std::iter::repeat_n((0.0, 0.0), n as usize).collect(),
            }),
            n,
        );
    }

    /// Plays 1 for each note held (times its velocity, times parameter 1 when set), from the note's sample on.
    pub(crate) struct Synth {
        held: Vec<(u16, f64)>,
        level: f64,
        pub(crate) seen: Arc<Mutex<Vec<Event>>>,
    }

    impl Hosted for Synth {
        fn process(
            &mut self,
            _input: [&[f32]; 2],
            output: [&mut [f32]; 2],
            events: &[Event],
            _offline: bool,
        ) -> Outcome {
            let [l, r] = output;
            let mut e = events.iter().peekable();
            for i in 0..l.len() {
                while let Some(ev) = e.next_if(|ev| ev.time() as usize <= i) {
                    self.seen.lock().unwrap().push(*ev);
                    match *ev {
                        Event::NoteOn { key, velocity, .. } => self.held.push((key, velocity)),
                        Event::NoteOff { key, .. } => self.held.retain(|h| h.0 != key),
                        Event::Param { id: 1, value, .. } => self.level = value,
                        Event::Param { .. } | Event::Expression { .. } => {}
                    }
                }
                let v = (self.held.iter().map(|h| h.1).sum::<f64>() * self.level) as f32;
                l[i] = v;
                r[i] = v;
            }
            Outcome::Done
        }
    }

    pub(crate) fn synth(key: &str) -> Arc<Mutex<Vec<Event>>> {
        let seen = Arc::new(Mutex::new(Vec::new()));
        insert(
            key,
            Box::new(Synth {
                held: Vec::new(),
                level: 1.0,
                seen: seen.clone(),
            }),
        );
        seen
    }

    /// Passes sound through and keeps every transport it is told.
    struct Clocked(Arc<Mutex<Vec<Option<Transport>>>>);

    impl Hosted for Clocked {
        fn process(
            &mut self,
            input: [&[f32]; 2],
            output: [&mut [f32]; 2],
            _events: &[Event],
            _offline: bool,
        ) -> Outcome {
            for (o, i) in output.into_iter().zip(input) {
                o.copy_from_slice(&i[..o.len()]);
            }
            Outcome::Done
        }
        fn transport(&mut self, transport: Option<Transport>) {
            self.0.lock().unwrap().push(transport);
        }
    }

    #[test]
    fn plugins_are_told_the_songs_tempo_beat_and_signature_while_it_plays() {
        let told = Arc::new(Mutex::new(Vec::new()));
        insert("plugin-test-clocked", Box::new(Clocked(told.clone())));
        let e = serde_json::json!({ "id": "plugin-test-clocked", "kind": "plugin" });
        let mut unit = Unit::new(&e, 1).unwrap();
        set_signature(3.5, 0.5);
        // 120 beats a minute at 48 kHz is 1/24000 of a beat a sample.
        let (mut l, mut r) = ([0.0f32; 16], [0.0f32; 16]);
        unit.process(&mut l, &mut r, Some((8.0, 1.0 / 24_000.0)), 48_000.0);
        unit.process(&mut l, &mut r, None, 48_000.0);
        let seen = told.lock().unwrap().clone();
        let t = seen[0].unwrap();
        assert!((t.tempo - 120.0).abs() < 1e-9 && t.beat == 8.0 && t.playing);
        assert_eq!(t.signature, (7, 8));
        assert_eq!(seen[1], None, "stopped: none");

        // An instrument is told each 128-sample chunk's own beat.
        told.lock().unwrap().clear();
        let mut inst = Instrument::new("plugin-test-clocked", None).unwrap();
        set_signature(4.0, 1.0);
        let (mut l, mut r) = (vec![0.0f32; 256], vec![0.0f32; 256]);
        inst.begin(0);
        inst.set_clock(2.0, 1.0 / 24_000.0, 48_000.0);
        inst.render(&mut l, &mut r);
        let seen = told.lock().unwrap().clone();
        assert_eq!(seen.len(), 2);
        assert_eq!(seen[0].unwrap().beat, 2.0);
        assert!((seen[1].unwrap().beat - (2.0 + 128.0 / 24_000.0)).abs() < 1e-12);
        assert_eq!(seen[1].unwrap().signature, (4, 4));
        // A keyboard played with the song stopped: none.
        told.lock().unwrap().clear();
        inst.begin(256);
        inst.render(&mut l, &mut r);
        assert!(told.lock().unwrap().iter().all(Option::is_none));
        remove("plugin-test-clocked");
    }

    #[test]
    fn an_instrument_plays_each_note_from_its_sample_to_its_end_across_blocks() {
        let seen = synth("plugin-test-synth");
        let value = serde_json::json!({ "params": { "1": 0.5 } });
        let mut inst = Instrument::new("plugin-test-synth", Some(&value)).unwrap();
        let (mut l, mut r) = (vec![0.0f32; 300], vec![0.0f32; 300]);
        inst.begin(0);
        inst.note(60, 1.0, 10, 400, None);
        inst.render(&mut l, &mut r);
        assert!(l[..10].iter().all(|&s| s == 0.0));
        assert!(
            l[10..].iter().all(|&s| s == 0.5),
            "on its sample, at the song's setting"
        );
        assert_eq!(l, r);
        let first = seen.lock().unwrap().clone();
        assert_eq!(
            first
                .iter()
                .filter(|e| matches!(e, Event::NoteOff { .. }))
                .count(),
            128,
            "a fresh player clears held notes"
        );
        assert!(matches!(first[0], Event::Param { id: 1, .. }));
        let (mut l, mut r) = (vec![0.0f32; 300], vec![0.0f32; 300]);
        inst.begin(300);
        inst.render(&mut l, &mut r);
        // 10 + 400 = sample 410, 110 into this piece.
        assert!(
            l[..110].iter().all(|&s| s == 0.5) && l[110..].iter().all(|&s| s == 0.0),
            "let go on its sample"
        );
        assert!(inst.held.is_empty());
        seen.lock().unwrap().clear();
        let (mut l, mut r) = (vec![0.0f32; 64], vec![0.0f32; 64]);
        inst.begin(600);
        inst.render(&mut l, &mut r);
        assert!(
            seen.lock().unwrap().is_empty(),
            "nothing moved, nothing sent"
        );
        remove("plugin-test-synth");
        assert!(
            Instrument::new("plugin-test-synth", Some(&value)).is_none(),
            "not running here: no player"
        );
    }

    #[test]
    fn a_key_played_again_restarts_and_a_new_player_takes_over_held_notes() {
        let seen = synth("plugin-test-again");
        let mut inst = Instrument::new("plugin-test-again", None).unwrap();
        let (mut l, mut r) = (vec![0.0f32; 100], vec![0.0f32; 100]);
        inst.begin(0);
        inst.note(60, 1.0, 0, 1000, None);
        inst.note(60, 1.0, 50, 1000, None);
        inst.render(&mut l, &mut r);
        assert!(
            l.iter().all(|&s| s == 1.0),
            "one note of that key at a time"
        );
        assert_eq!(inst.held.len(), 1);
        let mut next = Instrument::new("plugin-test-again", None).unwrap();
        next.adopt(&mut inst);
        seen.lock().unwrap().clear();
        next.begin(100);
        next.render(&mut l, &mut r);
        assert!(
            seen.lock().unwrap().is_empty(),
            "taken over: no clearing, the note rings on"
        );
        assert_eq!(next.held.len(), 1);
        remove("plugin-test-again");
    }

    #[test]
    fn a_notes_expression_lines_and_a_keyboards_moves_reach_the_plugin_as_its_own() {
        let seen = synth("plugin-test-expression");
        let mut inst = Instrument::new("plugin-test-expression", None).unwrap();
        // A note bending from 0 to +2 over its first beat (a beat is 1000 samples here), pressed at 0.6 throughout.
        let lines: Expression = serde_json::from_value(serde_json::json!({ "bend": [{ "beat": 0.0, "value": 0.0 }, { "beat": 1.0, "value": 2.0 }], "pressure": [{ "beat": 0.0, "value": 0.6 }] })).unwrap();
        let (mut l, mut r) = (vec![0.0f32; 512], vec![0.0f32; 512]);
        inst.begin(0);
        inst.note(60, 1.0, 100, 5000, Some((&lines, 1.0 / 1000.0)));
        inst.render(&mut l, &mut r);
        let sent: Vec<Event> = seen
            .lock()
            .unwrap()
            .iter()
            .copied()
            .filter(|e| matches!(e, Event::NoteOn { .. } | Event::Expression { .. }))
            .collect();
        // The note starts on sample 100, its pressure right after on the same sample; it has no slide line, so no
        // brightness is sent. Tuning follows the line at each chunk's start: 156 samples in at sample 256, and so on.
        assert!(matches!(sent[0], Event::NoteOn { key: 60, .. }));
        assert!(
            matches!(sent[1], Event::Expression { what: Expressing::Pressure, value, .. } if (value - 0.6).abs() < 1e-9),
            "{sent:?}"
        );
        let tunings: Vec<f64> = sent
            .iter()
            .filter_map(|e| match *e {
                Event::Expression {
                    what: Expressing::Tuning,
                    value,
                    key: 60,
                    ..
                } => Some(value),
                _ => None,
            })
            .collect();
        assert_eq!(tunings.len(), 3, "{tunings:?}");
        assert!(
            (tunings[0] - 0.056).abs() < 1e-9 && (tunings[2] - 0.568).abs() < 1e-9,
            "{tunings:?}"
        );
        assert!(!sent.iter().any(|e| matches!(
            e,
            Event::Expression {
                what: Expressing::Brightness,
                ..
            }
        )));

        // A keyboard's slide glides there over the following chunks, and stays once it arrives.
        seen.lock().unwrap().clear();
        inst.express(
            60,
            LiveExpression {
                bend: 0.0,
                slide: 1.0,
                pressure: None,
            },
            48_000.0,
        );
        let mut slides = Vec::new();
        for k in 0..40 {
            inst.begin(512 + k * 512);
            inst.render(&mut l, &mut r);
        }
        for e in seen.lock().unwrap().iter() {
            if let Event::Expression {
                what: Expressing::Brightness,
                value,
                ..
            } = *e
            {
                slides.push(value);
            }
        }
        assert!(slides.windows(2).all(|w| w[1] > w[0]), "rising: {slides:?}");
        assert!((slides.last().unwrap() - 1.0).abs() < 0.01, "{slides:?}");
        // Once the note ends, nothing more is sent for it.
        seen.lock().unwrap().clear();
        inst.begin(30_000);
        inst.render(&mut l, &mut r);
        assert!(
            !seen
                .lock()
                .unwrap()
                .iter()
                .any(|e| matches!(e, Event::Expression { .. }))
        );
        assert!(inst.expressing.is_empty());
        remove("plugin-test-expression");
    }

    #[test]
    fn an_effect_without_a_running_plugin_has_no_unit() {
        let e = serde_json::json!({ "id": "plugin-test-absent", "kind": "plugin" });
        assert!(Unit::new(&e, 1).is_none());
        assert_eq!(status("plugin-test-absent"), Status::Absent);
    }

    #[test]
    fn settings_go_in_once_and_a_late_block_passes_dry() {
        let (late, stopped) = gain("plugin-test-unit");
        let e = serde_json::json!({ "id": "plugin-test-unit", "kind": "plugin", "params": { "1": 0.5 } });
        let mut unit = Unit::new(&e, 1).unwrap();
        let (mut l, mut r) = ([1.0f32; 16], [1.0f32; 16]);
        unit.process(&mut l, &mut r, None, 48_000.0);
        assert_eq!(l, [0.5; 16]);
        assert_eq!(status("plugin-test-unit"), Status::Running);
        assert!(unit.events.len() == 1);
        let (mut l, mut r) = ([1.0f32; 16], [1.0f32; 16]);
        unit.process(&mut l, &mut r, None, 48_000.0);
        assert!(unit.events.is_empty(), "nothing moved, nothing sent");
        assert_eq!(r, [0.5; 16]);

        late.store(true, Ordering::Relaxed);
        let (mut l, mut r) = ([1.0f32; 16], [1.0f32; 16]);
        unit.process(&mut l, &mut r, None, 48_000.0);
        assert_eq!(l, [1.0; 16], "dry");
        assert_eq!(status("plugin-test-unit"), Status::Late);
        stopped.store(true, Ordering::Relaxed);
        unit.process(&mut l, &mut r, None, 48_000.0);
        assert_eq!(status("plugin-test-unit"), Status::Stopped);
        remove("plugin-test-unit");
    }

    #[test]
    fn a_chain_runs_its_plugin_in_order_and_automation_aims_at_its_parameters() {
        use crate::fx::Chain;
        gain("plugin-test-chain");
        let fx = vec![
            serde_json::json!({ "id": "plugin-test-chain", "kind": "plugin", "params": { "1": 0.5, "2": 0.0 } }),
            serde_json::json!({ "id": "plugin-test-missing", "kind": "plugin", "params": { "1": 0.0 } }),
        ];
        let mut chain = Chain::new(&fx, 48_000, 0.5, false).unwrap();
        let (mut l, mut r) = (vec![1.0f32; 300], vec![1.0f32; 300]);
        chain.process(&mut l, &mut r, 48_000.0);
        assert!(
            l.iter().chain(&r).all(|&s| s == 0.5),
            "through the plug-in; the missing one passes the sound on"
        );

        let aim = chain.aim(&fx, "plugin-test-chain", "p1", 0.5).unwrap();
        assert_eq!(chain.get(aim), 0.5);
        chain.set(aim, 0.25);
        assert_eq!(chain.get(aim), 0.25);
        let (mut l, mut r) = (vec![1.0f32; 64], vec![1.0f32; 64]);
        chain.process(&mut l, &mut r, 48_000.0);
        assert_eq!(l[0], 0.25);
        assert!(
            chain.aim(&fx, "plugin-test-chain", "p9", 0.5).is_none(),
            "a parameter the song doesn't set"
        );
        assert!(
            chain.aim(&fx, "plugin-test-missing", "p1", 0.5).is_none(),
            "a plug-in not running here"
        );
        remove("plugin-test-chain");
    }
}
