//! A model on this computer that the person chose for one job (Settings, Models, Smaller jobs). It runs in a llama-server of
//! its own, started when the job comes up and gone once it has been unused for a while. The questions go through the core as
//! every other job's do; only who answers them is different.
use super::{lock, test::{Contender, too_big}};
use crate::model::model_memory::{Held, Loads, ModelMemory};
use mobius_runtime::{fit::assess, hardware::detect, server::{LaunchSpec, Runtime, State, free_port}};
use std::{path::PathBuf, sync::{Arc, Mutex, atomic::{AtomicUsize, Ordering}}, time::{Duration, Instant}};

/// Tokens it is given to hold, shared by the few questions it has at once.
const CONTEXT: u32 = 8192;
/// How many questions it has at once.
pub const AT_ONCE: usize = 3;
const RESTS_AFTER: Duration = Duration::from_secs(5 * 60);
const OPENS_WITHIN: Duration = Duration::from_secs(3 * 60);

struct Open { id: String, runtime: Runtime, bytes: u64, used: Instant }

#[derive(Default)]
struct Seat { open: Mutex<Option<Open>>, at_work: AtomicUsize }

impl Loads for Seat {
    fn name(&self) -> &'static str { "job" }
    fn held(&self) -> Option<Held> { lock(&self.open).as_ref().map(|o| Held { bytes: o.bytes, idle: (self.at_work.load(Ordering::SeqCst) == 0).then(|| o.used.elapsed()) }) }
    fn rest(&self) -> bool {
        let mut open = lock(&self.open);
        // Dropping it ends the program.
        self.at_work.load(Ordering::SeqCst) == 0 && open.take().is_some()
    }
    fn rests_after(&self) -> Option<Duration> { Some(RESTS_AFTER) }
}

pub struct JobModel { memory: Arc<ModelMemory>, seat: Arc<Seat>, opening: Mutex<()> }

/// The model at work, by its address, until this is dropped.
pub struct AtWork { pub address: String, seat: Arc<Seat> }
impl Drop for AtWork {
    fn drop(&mut self) {
        if let Some(open) = lock(&self.seat.open).as_mut() { open.used = Instant::now() }
        self.seat.at_work.fetch_sub(1, Ordering::SeqCst);
    }
}

impl JobModel {
    pub fn new(memory: Arc<ModelMemory>) -> JobModel {
        let seat = Arc::new(Seat::default());
        memory.look_after(seat.clone());
        JobModel { memory, seat, opening: Mutex::default() }
    }

    pub fn end(&self) { *lock(&self.seat.open) = None; }

    /// Has the model ready and at work, or says why it can't be.
    pub fn open(&self, program: Option<PathBuf>, model: &Contender) -> Result<AtWork, String> {
        let _one = lock(&self.opening);
        {
            let mut open = lock(&self.seat.open);
            if let Some(o) = open.as_mut() && o.id == model.id && o.runtime.poll() == State::Ready {
                o.used = Instant::now();
                self.seat.at_work.fetch_add(1, Ordering::SeqCst);
                return Ok(AtWork { address: o.runtime.base_url(), seat: self.seat.clone() });
            }
            // Another model, whose work is done, or one that has stopped by itself.
            if self.seat.at_work.load(Ordering::SeqCst) == 0 { *open = None }
            if open.is_some() { return Err("another model is at work on the same job".into()) }
        }
        let binary = program.ok_or("what runs models on this computer isn’t set up")?;
        self.memory.make_room("job", assess(model.size, &detect()).needed, false);
        if let Some(why) = too_big(model.size, &detect()) { return Err(why) }
        let port = free_port().map_err(|e| e.to_string())?;
        let mut runtime = Runtime::start(LaunchSpec { binary, model: model.path.clone(), projector: None, port, context: CONTEXT, gpu_layers: -1, extra_env: Vec::new() }).map_err(|e| e.to_string())?;
        let until = Instant::now() + OPENS_WITHIN;
        loop {
            match runtime.poll() {
                State::Ready => break,
                State::Starting if Instant::now() < until => std::thread::sleep(Duration::from_millis(100)),
                State::Failed(why) => return Err(why),
                State::Starting | State::Stopped => return Err("it did not open".into()),
            }
        }
        let address = runtime.base_url();
        self.seat.at_work.fetch_add(1, Ordering::SeqCst);
        *lock(&self.seat.open) = Some(Open { id: model.id.clone(), runtime, bytes: model.size, used: Instant::now() });
        Ok(AtWork { address, seat: self.seat.clone() })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mobius_runtime::fit::Hardware;

    #[test]
    fn without_what_runs_models_it_says_so_and_holds_nothing() {
        let memory = ModelMemory::new(Box::new(|| Hardware { gpu_name: None, vram_total: 0, vram_free: 0, ram_total: 0, ram_free: 0 }));
        let job = JobModel::new(memory);
        let model = Contender { id: "a.gguf".into(), path: "/a.gguf".into(), size: 1 };
        assert!(job.open(None, &model).is_err_and(|why| why.contains("isn’t set up")));
        assert!(job.seat.held().is_none() && !job.seat.rest());
    }
}
