//! Work away from the main thread: one tokio runtime for the whole shell, started when it is first used.
use std::future::Future;
use std::sync::OnceLock;

use tokio::runtime::{Builder, Handle, Runtime};
use tokio::task::JoinHandle;

/// `None` when the system would not give the runtime its threads; [`handle`] then ends Mobius, as nothing works without.
static RUNTIME: OnceLock<Option<Runtime>> = OnceLock::new();

fn handle() -> &'static Handle {
    match RUNTIME.get_or_init(|| Builder::new_multi_thread().enable_all().build().ok()) {
        Some(runtime) => runtime.handle(),
        None => {
            eprintln!("mobius: the system gave no threads to work on");
            std::process::exit(1);
        }
    }
}

/// Starts `work`, which waits without holding a thread.
pub fn spawn<F: Future<Output = T> + Send + 'static, T: Send + 'static>(work: F) -> JoinHandle<T> {
    handle().spawn(work)
}

/// Starts `work` that holds its thread while it waits (a file, the core).
pub fn spawn_blocking<F: FnOnce() -> T + Send + 'static, T: Send + 'static>(work: F) -> JoinHandle<T> {
    handle().spawn_blocking(work)
}

/// Waits here for `work`. Not from inside [`spawn`]ed work.
#[cfg(any(windows, test))]
pub fn block_on<F: Future>(work: F) -> F::Output {
    handle().block_on(work)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn work_that_waits_and_work_that_holds_its_thread_both_answer() {
        assert_eq!(block_on(async { spawn(async { 1 }).await.unwrap() + spawn_blocking(|| 2).await.unwrap() }), 3);
    }
}
