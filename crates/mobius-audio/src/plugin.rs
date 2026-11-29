//! Plug-in effects in a track's chain (docs/design/plugins.md, step 2). Each plug-in runs in `mobius-plugins`, a
//! process of its own, started by the host side; the engine only ever sees the audio half of it, kept here by the
//! effect's id so a chain rebuilt for a changed song finds the same running plug-in again.
//!
//! A song keeps a plug-in effect as `{ "id", "kind": "plugin", "on", "plugin": { "file", "id", "name", "vendor",
//! "state" }, "params": { "<param id>": value } }`. Its settings are aimed at as `"p<param id>"` (so automation, the
//! MIDI map and macros name them `fx:<effect id>:p<param id>`).

use crate::fx::QUANTUM;
pub use mobius_plugin_link::{Event, Outcome};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, AtomicU8, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

/// The audio half of a hosted plug-in: [`mobius_plugin_link::Audio`], or a stand-in in tests.
pub trait Hosted: Send {
    /// One block through the effect; a late block comes back dry. `offline` (a render nobody is listening to) waits
    /// as long as the block takes rather than half a block.
    fn process(&mut self, input: [&[f32]; 2], output: [&mut [f32]; 2], events: &[Event], offline: bool) -> Outcome;
}

thread_local! {
    /// Set on the thread that plays sound out ([`mark_realtime`]); everywhere else is a render nobody is listening
    /// to, which waits for each block as long as it takes.
    static REALTIME: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Marks this thread as the one sound is played out on, where a late block must not hold anything up.
pub fn mark_realtime() {
    REALTIME.with(|r| r.set(true));
}

/// How long a render waits for one block before it goes out dry.
const OFFLINE_WAIT: Duration = Duration::from_secs(2);

impl Hosted for mobius_plugin_link::Audio {
    fn process(&mut self, input: [&[f32]; 2], output: [&mut [f32]; 2], events: &[Event], offline: bool) -> Outcome {
        let wait = self.wait;
        if offline {
            self.wait = OFFLINE_WAIT;
        }
        let outcome = mobius_plugin_link::Audio::process(self, input, output, events, true);
        self.wait = wait;
        outcome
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
    let slot = Arc::new(Slot { hosted: Mutex::new(hosted), status: AtomicU8::new(1), late: AtomicU32::new(0) });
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
        Some(Unit { key, slot, params, events: Vec::with_capacity(mobius_plugin_link::MAX_EVENTS), out: [[0.0; QUANTUM]; 2] })
    }

    /// The place of parameter `id` among the ones the song sets, for aiming at it.
    pub(crate) fn param(&self, id: u32) -> Option<usize> {
        self.params.iter().position(|p| p.0 == id)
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
    pub(crate) fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let n = l.len().min(r.len()).min(QUANTUM);
        self.events.clear();
        for p in &mut self.params {
            if p.1.to_bits() != p.2.to_bits() {
                self.events.push(Event::Param { time: 0, id: p.0, value: p.1 });
            }
        }
        let Ok(mut hosted) = self.slot.hosted.try_lock() else { return };
        let [ol, or] = &mut self.out;
        let outcome = hosted.process([&l[..n], &r[..n]], [&mut ol[..n], &mut or[..n]], &self.events, !REALTIME.with(std::cell::Cell::get));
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
        fn process(&mut self, input: [&[f32]; 2], output: [&mut [f32]; 2], events: &[Event], _offline: bool) -> Outcome {
            for e in events {
                if let Event::Param { id: 1, value, .. } = *e {
                    self.volume = value as f32;
                }
            }
            if self.late.load(Ordering::Relaxed) || self.stopped.load(Ordering::Relaxed) {
                for (o, i) in output.into_iter().zip(input) {
                    o.copy_from_slice(i);
                }
                return if self.stopped.load(Ordering::Relaxed) { Outcome::Stopped } else { Outcome::Late };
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
        let (late, stopped) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)));
        insert(id, Box::new(Gain { volume: 1.0, late: late.clone(), stopped: stopped.clone() }));
        (late, stopped)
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
        unit.process(&mut l, &mut r);
        assert_eq!(l, [0.5; 16]);
        assert_eq!(status("plugin-test-unit"), Status::Running);
        assert!(unit.events.len() == 1);
        let (mut l, mut r) = ([1.0f32; 16], [1.0f32; 16]);
        unit.process(&mut l, &mut r);
        assert!(unit.events.is_empty(), "nothing moved, nothing sent");
        assert_eq!(r, [0.5; 16]);

        late.store(true, Ordering::Relaxed);
        let (mut l, mut r) = ([1.0f32; 16], [1.0f32; 16]);
        unit.process(&mut l, &mut r);
        assert_eq!(l, [1.0; 16], "dry");
        assert_eq!(status("plugin-test-unit"), Status::Late);
        stopped.store(true, Ordering::Relaxed);
        unit.process(&mut l, &mut r);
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
        assert!(l.iter().chain(&r).all(|&s| s == 0.5), "through the plug-in; the missing one passes the sound on");

        let aim = chain.aim(&fx, "plugin-test-chain", "p1", 0.5).unwrap();
        assert_eq!(chain.get(aim), 0.5);
        chain.set(aim, 0.25);
        assert_eq!(chain.get(aim), 0.25);
        let (mut l, mut r) = (vec![1.0f32; 64], vec![1.0f32; 64]);
        chain.process(&mut l, &mut r, 48_000.0);
        assert_eq!(l[0], 0.25);
        assert!(chain.aim(&fx, "plugin-test-chain", "p9", 0.5).is_none(), "a parameter the song doesn't set");
        assert!(chain.aim(&fx, "plugin-test-missing", "p1", 0.5).is_none(), "a plug-in not running here");
        remove("plugin-test-chain");
    }
}
