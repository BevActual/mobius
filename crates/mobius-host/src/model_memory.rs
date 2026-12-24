//! One place that looks after the memory AI models hold on the graphics card: the model run for the chat or for quick
//! questions, the Studio voice, and the models that make songs, sounds and voices or listen (sound_local.rs). It
//!
//! - lets the chat's or quick model rest once nobody has used it for a while (Settings; the others rest by themselves);
//! - makes room before a model loads, by resting the ones not at work, the longest unused first;
//! - gives the memory up when another program, such as a game, comes to need it;
//! - and brings the chat's or quick model back once the room is there again, if it was in use not long ago.
//!
//! A model at work is never stopped. How much is free is asked of `nvidia-smi`; on other cards nothing says, so any
//! model not at work rests before another loads. docs/design/model-memory.md.

use mobius_runtime::fit::Hardware;
use mobius_runtime::room::wanted_by_another;
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant};

/// How often the manager looks around.
pub const EVERY: Duration = Duration::from_secs(15);
/// A model used within this is still in use, in between two sentences or two questions. Only a job the person is
/// waiting for, with nothing else that could do it, takes its place.
const JUST_USED: Duration = Duration::from_secs(45);
/// How long memory takes to come back once a program that held it has been stopped.
const FREED_WITHIN: Duration = Duration::from_secs(3);

/// What a model holds while it is loaded.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Held {
    pub bytes: u64,
    /// How long since it was last used. None while it is at work or loading.
    pub idle: Option<Duration>,
}

/// Something that loads a model on the graphics card.
pub trait Loads: Send + Sync {
    /// Told apart by this.
    fn name(&self) -> &'static str;
    /// What it holds now; None when it is not loaded.
    fn held(&self) -> Option<Held>;
    /// Frees its memory, unless it is at work. Whether it did.
    fn rest(&self) -> bool;
    /// Loads it again, for one that is kept ready. Whether it is such a one.
    fn back(&self) -> bool {
        false
    }
    /// Whether its memory comes and goes while it works, part by part. What looks free then is spoken for.
    fn by_turns(&self) -> bool {
        false
    }
    /// How long it may stay unused before the manager has it rest. None for one that never does, or sees to it itself.
    fn rests_after(&self) -> Option<Duration> {
        None
    }
}

/// One that was in use when its memory was needed, and is to come back.
struct Aside {
    name: &'static str,
    since: Instant,
    /// Another program needed the memory: how much must be free before it is worth coming back.
    until_free: u64,
}

#[derive(Default)]
struct State {
    aside: Vec<Aside>,
    /// What was loaded at the last look, and the most that has been free since.
    settled: Option<(Vec<&'static str>, u64)>,
}

pub struct ModelMemory {
    models: Mutex<Vec<Arc<dyn Loads>>>,
    hardware: Box<dyn Fn() -> Hardware + Send + Sync>,
    state: Mutex<State>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

impl ModelMemory {
    pub fn new(hardware: Box<dyn Fn() -> Hardware + Send + Sync>) -> Arc<ModelMemory> {
        Arc::new(ModelMemory { models: Mutex::default(), hardware, state: Mutex::default() })
    }

    pub fn look_after(&self, model: Arc<dyn Loads>) {
        lock(&self.models).push(model);
    }

    /// Looks around now and then, for as long as Mobius holds on to it.
    pub fn keep_watch(self: &Arc<Self>) {
        let me: Weak<ModelMemory> = Arc::downgrade(self);
        let _ = std::thread::Builder::new().name("mobius-model-memory".into()).spawn(move || {
            loop {
                std::thread::sleep(EVERY);
                let Some(me) = me.upgrade() else { return };
                me.look();
            }
        });
    }

    fn all(&self) -> Vec<Arc<dyn Loads>> {
        lock(&self.models).clone()
    }

    /// What is free for `who`; None when nothing says. While a model that takes its memory by turns is at work, all it
    /// needs counts as taken, or another would load into a gap and the work would fail.
    fn free(&self, who: &str) -> Option<u64> {
        let hardware = Some((self.hardware)()).filter(|h| h.vram_total > 0)?;
        let others: Vec<(bool, u64)> = self.all().iter().filter(|m| m.name() != who).filter_map(|m| m.held().map(|h| (m.by_turns() && h.idle.is_none(), h.bytes))).collect();
        let left = hardware.vram_total.saturating_sub(others.iter().map(|(_, bytes)| bytes).sum());
        Some(if others.iter().any(|(job, _)| *job) { hardware.vram_free.min(left) } else { hardware.vram_free })
    }

    /// Whether a model that takes its memory by turns is at work and `bytes` for `who` don't fit beside it. Ask after
    /// making room. Where nothing says what is free, they never do.
    pub fn job_in_the_way(&self, who: &str, bytes: u64) -> bool {
        self.all().iter().any(|m| m.name() != who && m.by_turns() && m.held().is_some_and(|h| h.idle.is_none())) && self.free(who).is_none_or(|free| free < bytes)
    }

    /// Rests what is not at work until `bytes` are free for `who`, the longest unused first. `patient` leaves one that
    /// was used a moment ago, for whoever has another way to do its job. Returns what is free then; None when nothing
    /// says. May take a few seconds, and never waits for a model at work.
    pub fn make_room(&self, who: &str, bytes: u64, patient: bool) -> Option<u64> {
        let look = || self.free(who);
        let mut free = look();
        let mut others: Vec<(Arc<dyn Loads>, u64, Duration)> = self
            .all()
            .into_iter()
            .filter(|m| m.name() != who)
            .filter_map(|m| m.held().and_then(|h| h.idle.map(|idle| (m, h.bytes, idle))))
            .filter(|(_, _, idle)| !patient || *idle >= JUST_USED)
            .collect();
        others.sort_by_key(|(_, _, idle)| std::cmp::Reverse(*idle));
        for (model, held, _) in others {
            if free.is_some_and(|f| f >= bytes) {
                break;
            }
            if !model.rest() {
                continue;
            }
            self.set_aside(model.name(), 0);
            // The memory comes back a moment after the program has gone.
            let (before, until) = (free, Instant::now() + FREED_WITHIN);
            free = look();
            while free.zip(before).is_some_and(|(now, was)| now < was.saturating_add(held / 2) && now < bytes) && Instant::now() < until {
                std::thread::sleep(Duration::from_millis(100));
                free = look();
            }
        }
        free
    }

    fn set_aside(&self, name: &'static str, until_free: u64) {
        let mut state = lock(&self.state);
        state.aside.retain(|a| a.name != name);
        state.aside.push(Aside { name, since: Instant::now(), until_free });
    }

    /// One look: rests what has been unused too long, gives way to another program, and brings back what gave way.
    pub fn look(&self) {
        let models = self.all();
        let held: Vec<(&Arc<dyn Loads>, Held)> = models.iter().filter_map(|m| m.held().map(|h| (m, h))).collect();
        let mut unused = false;
        for (model, h) in &held {
            if let (Some(idle), Some(after)) = (h.idle, model.rests_after()) {
                unused |= idle >= after && model.rest();
            }
        }
        // What is loaded changed: the memory settles before it is judged.
        if unused {
            lock(&self.state).settled = None;
            return;
        }
        let busy = held.iter().any(|(_, h)| h.idle.is_none());
        if busy {
            return;
        }
        if !held.is_empty() && self.give_way(&held) {
            return;
        }
        self.bring_back(&models, &held);
    }

    /// Whether another program took memory since the models loaded, and the card is nearly full: then they rest.
    /// Whether any did.
    fn give_way(&self, held: &[(&Arc<dyn Loads>, Held)]) -> bool {
        let now = (self.hardware)();
        if now.vram_total == 0 {
            return false;
        }
        let names: Vec<&'static str> = held.iter().map(|(m, _)| m.name()).collect();
        let settled = {
            let mut state = lock(&self.state);
            let most = match &state.settled {
                Some((before, free)) if *before == names => (*free).max(now.vram_free),
                _ => now.vram_free,
            };
            state.settled = Some((names, most));
            most
        };
        if !wanted_by_another(settled, now.vram_free) {
            return false;
        }
        let mut gave = false;
        let ours: u64 = held.iter().map(|(_, h)| h.bytes).sum();
        for (model, h) in held {
            if h.idle.is_some_and(|idle| idle >= JUST_USED) && model.rest() {
                // Back only once about as much is free as before the other program came, so the two don't take turns.
                gave = true;
                self.set_aside(model.name(), settled.saturating_add(ours / 10 * 9));
            }
        }
        if gave {
            lock(&self.state).settled = None;
        }
        gave
    }

    fn bring_back(&self, models: &[Arc<dyn Loads>], held: &[(&Arc<dyn Loads>, Held)]) {
        let of = |name: &str| models.iter().find(|m| m.name() == name);
        let due: Vec<(&'static str, u64)> = {
            let mut state = lock(&self.state);
            // One that was asked for meanwhile is back already, and one nobody missed would be resting by now anyway.
            state.aside.retain(|a| !held.iter().any(|(m, _)| m.name() == a.name) && of(a.name).is_some_and(|m| m.rests_after().is_none_or(|after| a.since.elapsed() < after)));
            state.aside.iter().map(|a| (a.name, a.until_free)).collect()
        };
        // A job may ask for the next take: the usual model waits until the job's own model has rested.
        if due.is_empty() || !held.is_empty() {
            return;
        }
        for (name, until_free) in due {
            if until_free > 0 && (self.hardware)().vram_free < until_free {
                continue;
            }
            if let Some(model) = of(name) {
                model.back();
            }
            lock(&self.state).aside.retain(|a| a.name != name);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    const GIB: u64 = 1024 * 1024 * 1024;

    /// A pretend graphics card: what is free is what the models and the other programs leave.
    #[derive(Default)]
    struct Card {
        ours: AtomicU64,
        others: AtomicU64,
    }

    struct Model {
        name: &'static str,
        bytes: u64,
        card: Arc<Card>,
        loaded: Mutex<Option<Option<Duration>>>,
        after: Option<Duration>,
        comes_back: bool,
        by_turns: bool,
    }

    impl Model {
        fn load(&self, idle: Option<u64>) {
            if lock(&self.loaded).replace(idle.map(Duration::from_secs)).is_none() {
                self.card.ours.fetch_add(self.bytes, Ordering::SeqCst);
            }
        }
        fn loaded(&self) -> bool {
            lock(&self.loaded).is_some()
        }
    }

    impl Loads for Model {
        fn name(&self) -> &'static str {
            self.name
        }
        fn held(&self) -> Option<Held> {
            lock(&self.loaded).map(|idle| Held { bytes: self.bytes, idle })
        }
        fn rest(&self) -> bool {
            let mut loaded = lock(&self.loaded);
            if !matches!(*loaded, Some(Some(_))) {
                return false;
            }
            *loaded = None;
            self.card.ours.fetch_sub(self.bytes, Ordering::SeqCst);
            true
        }
        fn back(&self) -> bool {
            if self.comes_back {
                self.load(Some(0));
            }
            self.comes_back
        }
        fn rests_after(&self) -> Option<Duration> {
            self.after
        }
        fn by_turns(&self) -> bool {
            self.by_turns
        }
    }

    /// A 12 GB card with the everyday model (7 GB, kept ready, rests after ten minutes), the Studio voice (5 GB) and
    /// songs (6 GB). A gigabyte belongs to the desktop.
    fn computer(total: u64) -> (Arc<ModelMemory>, Arc<Card>, [Arc<Model>; 4]) {
        let card = Arc::new(Card { others: AtomicU64::new(GIB), ..Card::default() });
        let seen = Arc::clone(&card);
        let memory = ModelMemory::new(Box::new(move || {
            let used = seen.ours.load(Ordering::SeqCst) + seen.others.load(Ordering::SeqCst);
            Hardware { gpu_name: None, vram_total: total * GIB, vram_free: (total * GIB).saturating_sub(used), ram_total: 32 * GIB, ram_free: 20 * GIB }
        }));
        let model = |name, gib: u64, after: Option<u64>| Arc::new(Model { name, bytes: gib * GIB, card: Arc::clone(&card), loaded: Mutex::default(), after: after.map(Duration::from_secs), comes_back: after.is_some(), by_turns: name == "shots" });
        let all = [model("local", 7, Some(600)), model("studio", 5, None), model("loop", 6, None), model("shots", 10, None)];
        for m in &all {
            memory.look_after(m.clone());
        }
        (memory, card, all)
    }

    #[test]
    fn a_model_nobody_uses_rests_and_does_not_come_back_by_itself() {
        let (memory, _, [local, ..]) = computer(12);
        local.load(Some(599));
        memory.look();
        assert!(local.loaded());
        local.load(Some(600));
        memory.look();
        assert!(!local.loaded());
        memory.look();
        assert!(!local.loaded());
    }

    #[test]
    fn a_job_takes_the_place_of_the_usual_model_which_comes_back_after_it() {
        let (memory, _, [local, _, songs, _]) = computer(12);
        local.load(Some(3));
        assert_eq!(memory.make_room("loop", 6 * GIB, false), Some(11 * GIB));
        assert!(!local.loaded());
        songs.load(None);
        memory.look();
        assert!(!local.loaded(), "the song is being made");
        songs.load(Some(60));
        memory.look();
        assert!(!local.loaded(), "and another take may be asked for");
        songs.rest();
        memory.look();
        assert!(local.loaded());
    }

    #[test]
    fn nothing_is_stopped_when_there_is_room_or_while_it_is_at_work() {
        let (memory, _, [local, studio, ..]) = computer(24);
        local.load(Some(300));
        assert_eq!(memory.make_room("loop", 6 * GIB, false), Some(16 * GIB));
        assert!(local.loaded());
        let (memory, _, [local, ..]) = computer(12);
        local.load(None);
        assert_eq!(memory.make_room("loop", 6 * GIB, false), Some(4 * GIB));
        assert!(local.loaded() && !studio.loaded());
    }

    #[test]
    fn the_longest_unused_rests_first_and_no_more_than_needed() {
        let (memory, _, [local, studio, ..]) = computer(16);
        local.load(Some(10));
        studio.load(Some(100));
        memory.make_room("loop", 6 * GIB, false);
        assert!(local.loaded() && !studio.loaded());
    }

    #[test]
    fn a_voice_that_has_a_stand_in_leaves_a_model_that_was_just_used() {
        let (memory, _, [local, ..]) = computer(12);
        local.load(Some(5));
        assert_eq!(memory.make_room("studio", 5 * GIB, true), Some(4 * GIB));
        assert!(local.loaded(), "or the two would take turns with every sentence");
        local.load(Some(60));
        memory.make_room("studio", 5 * GIB, true);
        assert!(!local.loaded());
    }

    #[test]
    fn a_game_gets_the_memory_and_the_model_comes_back_when_it_has_closed() {
        let (memory, card, [local, ..]) = computer(12);
        local.load(Some(60));
        memory.look();
        card.others.store(4 * GIB + GIB / 2, Ordering::SeqCst);
        memory.look();
        assert!(!local.loaded(), "half a gigabyte was left");
        for _ in 0..3 {
            memory.look();
            assert!(!local.loaded(), "it would fit beside the game only by taking its room again");
        }
        card.others.store(GIB, Ordering::SeqCst);
        memory.look();
        assert!(local.loaded());
    }

    #[test]
    fn a_full_card_is_no_reason_when_the_model_filled_it_or_was_just_used() {
        let (memory, card, [local, ..]) = computer(8);
        card.others.store(GIB / 2, Ordering::SeqCst);
        local.load(Some(60));
        memory.look();
        memory.look();
        assert!(local.loaded(), "nobody else took the memory");
        let (memory, card, [local, ..]) = computer(12);
        local.load(Some(5));
        memory.look();
        card.others.store(5 * GIB, Ordering::SeqCst);
        memory.look();
        assert!(local.loaded(), "the person is talking to it");
    }

    #[test]
    fn a_shot_being_made_keeps_its_memory_even_while_it_looks_free() {
        for total in [12, 0] {
            let (memory, card, [local, _, _, shots]) = computer(total);
            shots.load(None);
            // Between two parts of its work nearly nothing is on the card.
            card.ours.store(0, Ordering::SeqCst);
            assert_eq!(memory.make_room("local", 7 * GIB, false), (total > 0).then_some(2 * GIB));
            assert!(memory.job_in_the_way("local", 7 * GIB));
            assert!(shots.loaded());
            assert!(!memory.job_in_the_way("shots", 10 * GIB), "the next shot waits its turn in the same program");
            memory.look();
            assert!(!local.loaded());
            shots.load(Some(1));
            assert!(!memory.job_in_the_way("local", 7 * GIB), "it is done");
        }
        let (memory, _, [_, _, _, shots]) = computer(24);
        shots.load(None);
        assert!(!memory.job_in_the_way("loop", 6 * GIB), "there is room for both");
    }

    #[test]
    fn on_a_card_that_says_nothing_only_one_model_is_loaded_at_a_time() {
        let (memory, _, [local, studio, ..]) = computer(0);
        local.load(Some(60));
        studio.load(None);
        assert_eq!(memory.make_room("loop", 6 * GIB, false), None);
        assert!(!local.loaded() && studio.loaded());
    }
}
