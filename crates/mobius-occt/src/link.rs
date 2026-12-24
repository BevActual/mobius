//! Mobius's side of the CAD engine: starts `mobius-cad`, asks it, and starts it again after it stopped. A solid made
//! before that is gone with it; whatever still uses one is told so.

use std::collections::HashMap;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{RecvTimeoutError, SyncSender, sync_channel};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use crate::wire::{Ask, Op, Reply};

/// The program's file name on this system.
pub const PROGRAM: &str = if cfg!(windows) { "mobius-cad.exe" } else { "mobius-cad" };

/// What CAD says when the engine ended in the middle of something.
pub const STOPPED: &str = "CAD’s engine stopped while building this part, so this change was not built. Everything else is as it was. Try a smaller change, such as a smaller rounding.";
/// What CAD says when one step went on for longer than [`LONGEST`].
const TOO_LONG: &str = "CAD’s engine worked on one step of this part for ten minutes, so it was stopped. Try a simpler change.";

/// How long the program has to start and open the kernel: its libraries are 60 MB, and a virus scanner may read them first.
const HELLO_WAIT: Duration = Duration::from_secs(60);
/// How long one step may take.
const LONGEST: Duration = Duration::from_secs(600);

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> { m.lock().unwrap_or_else(PoisonError::into_inner) }

type Waiting = Mutex<HashMap<u32, SyncSender<Reply>>>;

/// One run of the program.
struct Run {
    child: Mutex<Child>,
    to: Mutex<ChildStdin>,
    waiting: Arc<Waiting>,
    alive: Arc<AtomicBool>,
    next: AtomicU32,
}

impl Run {
    fn start(program: &Path, library: &Path) -> Result<Run, String> {
        let mut command = Command::new(program);
        command.arg(library).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::inherit());
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000); // no console window
        let mut child = command.spawn().map_err(|e| format!("CAD’s engine could not be started ({}): {e}", program.display()))?;
        let (Some(to), Some(from)) = (child.stdin.take(), child.stdout.take()) else {
            let _ = child.kill();
            return Err("CAD’s engine could not be started.".into());
        };
        let waiting: Arc<Waiting> = Arc::default();
        let alive = Arc::new(AtomicBool::new(true));
        {
            let (waiting, alive) = (waiting.clone(), alive.clone());
            std::thread::spawn(move || {
                let mut from = BufReader::new(from);
                while let Ok(Some(reply)) = Reply::read(&mut from) {
                    if let Some(asked) = lock(&waiting).remove(&reply.id) { let _ = asked.send(reply); }
                }
                // Everyone still waiting hears it by their sender going away.
                let mut waiting = lock(&waiting);
                alive.store(false, Ordering::SeqCst);
                waiting.clear();
            });
        }
        let run = Run { child: Mutex::new(child), to: Mutex::new(to), waiting, alive, next: AtomicU32::new(1) };
        let hello = Ask { id: 0, op: Op::Hello, solids: Vec::new(), nums: Vec::new(), ints: Vec::new(), text: String::new() };
        match run.ask(hello, HELLO_WAIT) {
            Ok(_) => Ok(run),
            // The engine said why itself (a kernel of another version), or never got as far as answering.
            Err(why) if why == STOPPED || why == TOO_LONG => Err("CAD’s engine did not start. Installing Mobius again may put it right.".into()),
            Err(why) => Err(why),
        }
    }

    fn ask(&self, ask: Ask, longest: Duration) -> Result<Reply, String> {
        let (answer, hear) = sync_channel(1);
        let id = ask.id;
        {
            let mut waiting = lock(&self.waiting);
            if !self.alive.load(Ordering::SeqCst) { return Err(STOPPED.into()) }
            waiting.insert(id, answer);
        }
        if ask.send(&mut *lock(&self.to)).is_err() {
            self.alive.store(false, Ordering::SeqCst);
            lock(&self.waiting).remove(&id);
            return Err(STOPPED.into());
        }
        match hear.recv_timeout(longest) {
            Ok(Reply { error: Some(why), .. }) => Err(why),
            Ok(reply) => Ok(reply),
            Err(RecvTimeoutError::Disconnected) => Err(STOPPED.into()),
            Err(RecvTimeoutError::Timeout) => {
                self.alive.store(false, Ordering::SeqCst);
                let _ = lock(&self.child).kill();
                Err(TOO_LONG.into())
            }
        }
    }
}

impl Drop for Run {
    fn drop(&mut self) {
        let mut child = lock(&self.child);
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// The engine, started when first needed.
pub struct Link { program: PathBuf, library: PathBuf, run: Mutex<Option<Arc<Run>>> }

/// A solid the engine holds; let go when dropped.
pub struct Held { run: Arc<Run>, id: u32 }

impl Held {
    pub fn gone(&self) -> bool { !self.run.alive.load(Ordering::SeqCst) }
}

impl Drop for Held {
    fn drop(&mut self) {
        if self.run.alive.load(Ordering::SeqCst) {
            let _ = Ask { id: 0, op: Op::Free, solids: vec![self.id], nums: Vec::new(), ints: Vec::new(), text: String::new() }.send(&mut *lock(&self.run.to));
        }
    }
}

impl Link {
    pub fn new(program: PathBuf, library: PathBuf) -> Link { Link { program, library, run: Mutex::new(None) } }

    /// The program while it runs, or started (again).
    fn run(&self) -> Result<Arc<Run>, String> {
        let mut run = lock(&self.run);
        if let Some(r) = run.as_ref().filter(|r| r.alive.load(Ordering::SeqCst)) { return Ok(r.clone()) }
        let started = Arc::new(Run::start(&self.program, &self.library)?);
        *run = Some(started.clone());
        Ok(started)
    }

    pub fn ready(&self) -> Result<(), String> { self.run().map(|_| ()) }

    /// Asks about `solids`, which must be from the same run of the program.
    pub fn ask(&self, op: Op, solids: &[&Held], nums: Vec<f64>, ints: Vec<i32>, text: String) -> Result<Reply, String> {
        self.asked(op, solids, nums, ints, text).map(|(_, _, reply)| reply)
    }

    /// As [`Link::ask`], for what gives a new solid: that, and what else was said about it.
    pub fn make(&self, op: Op, solids: &[&Held], nums: Vec<f64>, ints: Vec<i32>, text: String) -> Result<(Held, Reply), String> {
        self.asked(op, solids, nums, ints, text).map(|(run, id, reply)| (Held { run, id }, reply))
    }

    fn asked(&self, op: Op, solids: &[&Held], nums: Vec<f64>, ints: Vec<i32>, text: String) -> Result<(Arc<Run>, u32, Reply), String> {
        let run = match solids {
            [] => self.run()?,
            [one, rest @ ..] if rest.iter().all(|s| Arc::ptr_eq(&s.run, &one.run)) => one.run.clone(),
            _ => return Err(STOPPED.into()),
        };
        let id = run.next.fetch_add(1, Ordering::Relaxed);
        let reply = run.ask(Ask { id, op, solids: solids.iter().map(|s| s.id).collect(), nums, ints, text }, LONGEST)?;
        Ok((run, id, reply))
    }
}

/// The places the program is looked for, in order: `MOBIUS_CAD_PROGRAM`, and beside Mobius's own. A test runs from
/// somewhere under `deps` or `build` (which one is Cargo's to choose), with the programs beside that folder.
pub fn programs() -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = std::env::var_os("MOBIUS_CAD_PROGRAM").map(PathBuf::from).into_iter().collect();
    if let Ok(exe) = std::env::current_exe() {
        out.extend(exe.parent().map(|dir| dir.join(PROGRAM)));
        if cfg!(debug_assertions) { out.extend(built_in(&exe).map(|dir| dir.join(PROGRAM))) }
    }
    out
}

/// The folder Cargo puts programs in (`target/debug`), for a test at `exe`.
fn built_in(exe: &Path) -> Option<&Path> {
    exe.ancestors().skip(1).find(|dir| dir.file_name().is_some_and(|n| n == "deps" || n == "build"))?.parent()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_test_finds_the_programs_wherever_cargo_puts_it() {
        for exe in ["/t/debug/deps/cad-1", "/t/debug/build/mobius-workspace/1f/out/cad-1"] {
            assert_eq!(built_in(Path::new(exe)), Some(Path::new("/t/debug")), "{exe}");
        }
        assert_eq!(built_in(Path::new("/opt/Mobius/mobius")), None);
    }
}
