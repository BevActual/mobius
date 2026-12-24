//! The model run on this computer, which rests while nobody uses it: its `llama-server` stops, so the graphics memory
//! is free, and starts again at the same address when something is asked of it. Whoever asks waits for it to load.
//!
//! The application decides when it rests (`models.rest`: unused for a while, or the memory is needed) and is asked for
//! room when it no longer fits (`models.room_wanted`, answered with `models.room_made`), since the voices and song
//! models are the application's. docs/design/model-memory.md.
use std::path::PathBuf;
use std::sync::mpsc::SyncSender;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use mobius_agent::message::ToolCall;
use mobius_agent::provider::{ChatRequest, Completion, Provider, ProviderError};
use mobius_runtime::fit::{Assessment, Fit, Hardware, assess};
use mobius_runtime::hardware;
use mobius_runtime::local::{LocalModel, scan};
use mobius_runtime::room;
use mobius_runtime::server::{LaunchSpec, Runtime, RuntimeError, State, forget_pid, remember_pid};
use serde_json::{Value, json};

use crate::inbox::Inbox;

const LOG_LINES: usize = 30;
/// How long the application has to make room before the model starts with what there is.
const ROOM_WITHIN: Duration = Duration::from_secs(5);
const LOOK_EVERY: Duration = Duration::from_millis(100);

struct Active {
    spec: LaunchSpec,
    model_id: String,
    /// The name the server is asked for.
    name: String,
    size: u64,
    /// None while it rests.
    runtime: Option<Runtime>,
    /// Loading again after a rest, not for the first time.
    waking: bool,
    /// The smaller model that runs in its place, as this one no longer fits anywhere.
    stand_in: Option<String>,
    /// Why it could not load the last time it was asked for.
    problem: Option<String>,
}

impl Active {
    fn base_url(&self) -> String {
        format!("http://127.0.0.1:{}/v1", self.spec.port)
    }
}

struct Inner {
    active: Option<Active>,
    /// Requests it is answering, or that wait for it to load.
    in_use: usize,
    used: Instant,
    /// Counts the application's answers to `models.room_wanted`.
    rooms: u64,
}

pub struct LocalServer {
    inner: Mutex<Inner>,
    room_made: Condvar,
    inbox: SyncSender<Inbox>,
    pid_file: Option<PathBuf>,
    roots: Vec<PathBuf>,
}

/// What a model runs as: itself, or a smaller one in its place.
enum Run {
    Itself,
    Instead(Box<LocalModel>),
}

/// The largest model smaller than `size` that runs wholly on the graphics card, for when the usual one runs nowhere.
fn smaller(size: u64, all: Vec<LocalModel>, hardware: &Hardware) -> Option<LocalModel> {
    all.into_iter().filter(|m| m.size < size && assess(m.size, hardware).fit == Fit::Gpu).max_by_key(|m| m.size)
}

pub fn name_of(file: &str) -> String {
    file.strip_suffix(".gguf").or_else(|| file.strip_suffix(".GGUF")).unwrap_or(file).to_owned()
}

fn same_address(a: &str, b: &str) -> bool {
    a.trim().trim_end_matches('/').eq_ignore_ascii_case(b.trim().trim_end_matches('/'))
}

impl LocalServer {
    pub fn new(inbox: SyncSender<Inbox>, pid_file: Option<PathBuf>, roots: Vec<PathBuf>) -> Arc<Self> {
        Arc::new(LocalServer { inner: Mutex::new(Inner { active: None, in_use: 0, used: Instant::now(), rooms: 0 }), room_made: Condvar::new(), inbox, pid_file, roots })
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn run(&self, spec: LaunchSpec) -> Result<Runtime, RuntimeError> {
        let runtime = Runtime::start(spec)?;
        if let (Some(file), Some(pid)) = (&self.pid_file, runtime.pid()) {
            remember_pid(file, pid);
        }
        Ok(runtime)
    }

    /// Runs `model`, in place of any other. Answers with its address and name.
    pub fn start(&self, spec: LaunchSpec, model: &LocalModel) -> Result<(String, String), RuntimeError> {
        self.stop();
        let runtime = self.run(spec.clone())?;
        let active = Active { spec, model_id: model.id.clone(), name: name_of(&model.file), size: model.size, runtime: Some(runtime), waking: false, stand_in: None, problem: None };
        let started = (active.base_url(), active.name.clone());
        let mut inner = self.lock();
        inner.active = Some(active);
        inner.used = Instant::now();
        Ok(started)
    }

    pub fn stop(&self) {
        let taken = self.lock().active.take();
        if let Some(mut runtime) = taken.and_then(|a| a.runtime) {
            runtime.stop();
        }
        if let Some(file) = &self.pid_file {
            forget_pid(file);
        }
    }

    /// Whether its program is running (a resting model's is not).
    pub fn running(&self) -> bool {
        self.lock().active.as_ref().is_some_and(|a| a.runtime.is_some())
    }

    /// Whether the model waits to be asked, or is loading because it was.
    pub fn resting(&self) -> bool {
        self.lock().active.as_ref().is_some_and(|a| a.runtime.is_none() || a.waking)
    }

    /// The engine was replaced: a resting model starts with the new one.
    pub fn use_program(&self, binary: PathBuf) {
        if let Some(active) = self.lock().active.as_mut() {
            active.spec.binary = binary;
        }
    }

    /// Frees the memory it holds, unless it is loading or answering. Returns whether it rests now.
    pub fn rest(&self) -> bool {
        let mut inner = self.lock();
        if inner.in_use > 0 {
            return false;
        }
        let Some(active) = inner.active.as_mut() else { return false };
        let Some(runtime) = active.runtime.as_mut() else { return true };
        if runtime.poll() != State::Ready {
            return false;
        }
        runtime.stop();
        active.runtime = None;
        active.stand_in = None;
        active.problem = None;
        if let Some(file) = &self.pid_file {
            forget_pid(file);
        }
        true
    }

    /// Loads it again in the background if it rests and runs as well as usual now.
    pub fn wake(self: &Arc<Self>) {
        let Some(base) = self.lock().active.as_ref().filter(|a| a.runtime.is_none()).map(Active::base_url) else { return };
        let me = Arc::clone(self);
        std::thread::spawn(move || drop(me.begin(&base, true)));
    }

    /// The application has made what room it could.
    pub fn room_made(&self) {
        self.lock().rooms += 1;
        self.room_made.notify_all();
    }

    fn ask_for_room(&self, needed: u64, patient: bool) {
        let before = self.lock().rooms;
        let note = json!({ "jsonrpc": "2.0", "method": "models.room_wanted", "params": { "needed": needed, "patient": patient } });
        if self.inbox.send(Inbox::Notify(note)).is_ok() {
            drop(self.room_made.wait_timeout_while(self.lock(), ROOM_WITHIN, |inner| inner.rooms == before));
        }
    }

    /// What to run now that a model of this size is asked for: None when it should be left resting. Looks at the
    /// computer, and may wait for the application to make room, so never called with the lock held.
    fn plan(&self, size: u64, patient: bool) -> Option<Run> {
        let mut hardware = hardware::detect();
        if !room::as_usual(size, &hardware) {
            self.ask_for_room(assess(size, &hardware).needed, patient);
            hardware = hardware::detect();
        }
        if room::as_usual(size, &hardware) {
            return Some(Run::Itself);
        }
        if patient {
            return None;
        }
        // Slower than usual is still an answer; one that cannot load is not.
        Some(match assess(size, &hardware) {
            Assessment { fit: Fit::TooBig, .. } => smaller(size, scan(&self.roots), &hardware).map_or(Run::Itself, |m| Run::Instead(Box::new(m))),
            _ => Run::Itself,
        })
    }

    /// Something is to be asked at `base`. If that is the model run here, it is loaded first when it rests, and kept
    /// from resting until the answer is dropped. None when the address is not this model's. `patient` is for whoever
    /// has another model to ask: a model that would run worse than usual now is then left resting.
    pub fn begin(self: &Arc<Self>, base: &str, patient: bool) -> Result<Option<InUse>, ProviderError> {
        let away = |why: String| ProviderError::Network(why);
        let resting = {
            let mut inner = self.lock();
            let Some(active) = inner.active.as_ref().filter(|a| same_address(&a.base_url(), base)) else { return Ok(None) };
            let resting = active.runtime.is_none().then_some(active.size);
            // Counted from now, so it is not rested between this look and the request.
            inner.in_use += 1;
            resting
        };
        let mut using = InUse { server: Arc::clone(self), instead: None };
        if let Some(size) = resting {
            let run = self.plan(size, patient).ok_or_else(|| away("the graphics card is in use by another program".to_owned()))?;
            let mut inner = self.lock();
            let Some(active) = inner.active.as_mut().filter(|a| same_address(&a.base_url(), base)) else { return Err(away("the model was stopped".to_owned())) };
            // Someone else may have asked meanwhile.
            if active.runtime.is_none() {
                let mut spec = active.spec.clone();
                let mut stand_in = None;
                if let Run::Instead(model) = run {
                    stand_in = Some(name_of(&model.file));
                    (spec.model, spec.projector) = (model.path, model.projector);
                }
                let runtime = self.run(spec).map_err(|e| away(e.to_string()))?;
                (active.runtime, active.waking, active.stand_in, active.problem) = (Some(runtime), true, stand_in, None);
            }
        }
        loop {
            {
                let mut inner = self.lock();
                let Some(active) = inner.active.as_mut().filter(|a| same_address(&a.base_url(), base)) else { return Err(away("the model was stopped".to_owned())) };
                let Some(runtime) = active.runtime.as_mut() else { return Err(away(active.problem.clone().unwrap_or_else(|| "the model was stopped".to_owned()))) };
                match runtime.poll() {
                    State::Ready => {
                        active.waking = false;
                        using.instead.clone_from(&active.stand_in);
                        return Ok(Some(using));
                    }
                    State::Starting => {}
                    State::Stopped | State::Failed(_) if active.waking => {
                        // Back to resting, so the next question tries again: the memory may be free by then.
                        let why = if let State::Failed(why) = runtime.poll() { why } else { "the model was stopped".to_owned() };
                        (active.runtime, active.waking, active.stand_in, active.problem) = (None, false, None, Some(why.clone()));
                        return Err(away(why));
                    }
                    State::Stopped => return Err(away("the model was stopped".to_owned())),
                    State::Failed(why) => return Err(away(why)),
                }
            }
            std::thread::sleep(LOOK_EVERY);
        }
    }

    /// The model as the application sees it, or null. `idle_ms` is null while it loads or answers.
    pub fn status(&self) -> Value {
        let mut inner = self.lock();
        let (in_use, used) = (inner.in_use, inner.used);
        let Some(active) = inner.active.as_mut() else { return Value::Null };
        let base_url = active.base_url();
        let state = active.runtime.as_mut().map(Runtime::poll);
        if state == Some(State::Ready) {
            active.waking = false;
        }
        let (name, reason) = match state {
            None => ("resting", active.problem.clone()),
            Some(State::Starting) if active.waking => ("waking", None),
            Some(State::Starting) => ("starting", None),
            Some(State::Ready) => ("ready", None),
            Some(State::Stopped) => ("stopped", None),
            Some(State::Failed(reason)) => ("failed", Some(reason)),
        };
        let idle = (in_use == 0 && name == "ready").then(|| u64::try_from(used.elapsed().as_millis()).unwrap_or(u64::MAX));
        let log = active.runtime.as_ref().map(|r| r.log_tail(LOG_LINES)).unwrap_or_default();
        // What it holds: the working space is the same sum on every computer.
        let needed = assess(active.size, &Hardware { gpu_name: None, vram_total: 0, vram_free: 0, ram_total: 0, ram_free: 0 }).needed;
        json!({ "state": name, "reason": reason, "model_id": active.model_id, "model": active.name, "instead": active.stand_in, "base_url": base_url, "log": log, "idle_ms": idle, "needed": needed })
    }
}

/// Keeps the model from resting while it is asked something.
pub struct InUse {
    server: Arc<LocalServer>,
    /// The smaller model that answers in its place.
    instead: Option<String>,
}

impl Drop for InUse {
    fn drop(&mut self) {
        let mut inner = self.server.lock();
        inner.in_use = inner.in_use.saturating_sub(1);
        inner.used = Instant::now();
    }
}

/// A provider that may be the model run here: it is loaded before it is asked, and does not rest meanwhile.
pub struct Woken {
    pub inner: Arc<dyn Provider>,
    pub server: Arc<LocalServer>,
    pub base_url: String,
    pub patient: bool,
}

impl Provider for Woken {
    fn complete(&self, request: &ChatRequest, on_text: &mut dyn FnMut(&str) -> bool) -> Result<Completion, ProviderError> {
        self.complete_with_calls(request, on_text, &mut |_| {})
    }

    fn complete_with_calls(&self, request: &ChatRequest, on_text: &mut dyn FnMut(&str) -> bool, on_call: &mut dyn FnMut(&ToolCall)) -> Result<Completion, ProviderError> {
        let using = self.server.begin(&self.base_url, self.patient)?;
        let mut done = self.inner.complete_with_calls(request, on_text, on_call)?;
        // The person is told who really answered.
        if let (Some(name), Some(usage)) = (using.and_then(|u| u.instead.clone()), done.usage.as_mut()) {
            usage.model = name;
        }
        Ok(done)
    }

    fn window(&self, model: &str) -> Option<usize> {
        self.inner.window(model)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    const GIB: u64 = 1024 * 1024 * 1024;

    fn model(file: &str, size: u64) -> LocalModel {
        LocalModel { id: file.into(), repo: None, file: file.into(), path: file.into(), quant: None, size, projector: None }
    }

    #[test]
    fn the_model_that_steps_in_is_the_largest_smaller_one_the_card_holds() {
        let hardware = Hardware { gpu_name: None, vram_total: 12 * GIB, vram_free: 6 * GIB, ram_total: 16 * GIB, ram_free: 2 * GIB };
        let all = || vec![model("tiny.gguf", GIB), model("small.gguf", 4 * GIB), model("medium.gguf", 6 * GIB), model("large.gguf", 9 * GIB)];
        assert_eq!(smaller(9 * GIB, all(), &hardware).unwrap().file, "small.gguf");
        assert_eq!(smaller(4 * GIB, all(), &hardware).unwrap().file, "tiny.gguf");
        assert!(smaller(GIB, all(), &hardware).is_none());
    }

    #[test]
    fn a_name_is_the_file_without_its_ending() {
        assert_eq!((name_of("a-Q4.gguf"), name_of("B.GGUF"), name_of("c")), ("a-Q4".into(), "B".into(), "c".into()));
    }
}
