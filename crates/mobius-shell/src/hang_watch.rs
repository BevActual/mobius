//! A dump of Mobius when its window stops answering, so a hang can be read afterwards instead of guessed at.
//!
//! Every few seconds a thread asks the main thread (the window's, where the event loop and Chromium's message loop run)
//! to note the time. When it has not for `STALL`, the window is hung: on Windows a minidump of this process (every
//! thread's stack, with the release's symbols zip it names the frames; dbghelp ships with Windows) is written once per
//! hang to the `hangs` folder of Mobius's data, and stderr says so. The newest `KEEP` dumps are kept. Nothing is sent
//! anywhere. A computer that slept is not a hang: a probe that itself came back far too late starts the count again.
//! Chromium's log from the start before is kept too (`keep_previous_log`), for a hang that was restarted first.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

/// How often the main thread is asked.
pub const PROBE: Duration = Duration::from_secs(3);
/// How long without an answer counts as hung.
pub const STALL: Duration = Duration::from_secs(15);
/// Dumps kept in the folder; older ones go.
pub const KEEP: usize = 3;
/// The folder in Mobius's data.
pub const FOLDER: &str = "hangs";

/// What the watching thread does after a probe.
#[derive(Debug, PartialEq, Eq)]
pub enum Step {
    Fine,
    /// Hung for this long: write a dump (once per hang).
    Dump(Duration),
    /// Answering again after being hung this long.
    Back(Duration),
}

/// The count of one hang, apart from the clock and the window so it can be tested.
#[derive(Default)]
pub struct Watch {
    dumped: bool,
    hung_since: Option<Duration>,
}

impl Watch {
    /// `quiet` is how long since the main thread last answered; `overslept` is true when this thread's own wait came
    /// back far later than asked (the computer slept), and then nothing counts.
    pub fn step(&mut self, quiet: Duration, overslept: bool) -> Step {
        if overslept {
            self.hung_since = None;
            self.dumped = false;
            return Step::Fine;
        }
        if quiet < STALL {
            let was = self.hung_since.take();
            self.dumped = false;
            return was.map_or(Step::Fine, Step::Back);
        }
        self.hung_since = Some(quiet);
        if self.dumped {
            return Step::Fine;
        }
        self.dumped = true;
        Step::Dump(quiet)
    }
}

/// Whether this thread's wait of `asked` that took `took` means the computer slept in between.
pub fn overslept(asked: Duration, took: Duration) -> bool {
    took > asked * 3 + Duration::from_secs(2)
}

/// The dump's name, from the time it was written.
pub fn dump_name(unix_secs: u64) -> String {
    format!("hang-{unix_secs}.dmp")
}

/// The dumps in `folder` past the newest `keep`, oldest first: the ones to delete. Only files named like ours count.
pub fn too_many(folder: &Path, keep: usize) -> Vec<PathBuf> {
    let mut dumps: Vec<(u64, PathBuf)> = std::fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            let secs = name.strip_prefix("hang-")?.strip_suffix(".dmp")?.parse().ok()?;
            Some((secs, e.path()))
        })
        .collect();
    dumps.sort();
    let extra = dumps.len().saturating_sub(keep);
    dumps.into_iter().take(extra).map(|(_, p)| p).collect()
}

/// Starts watching. `ask` hands a piece of work to the main thread; `data_dir` is Mobius's data folder.
pub fn start(ask: impl Fn(Box<dyn FnOnce() + Send>) + Send + 'static, data_dir: &Path) {
    let folder = data_dir.join(FOLDER);
    let base = Instant::now();
    let answered = Arc::new(AtomicU64::new(0));
    let _ = std::thread::Builder::new().name("mobius-hang-watch".into()).spawn(move || {
        let mut watch = Watch::default();
        loop {
            let asked = Instant::now();
            std::thread::sleep(PROBE);
            let slept = asked.elapsed();
            let a = Arc::clone(&answered);
            ask(Box::new(move || a.store(base.elapsed().as_millis() as u64, Ordering::Relaxed)));
            let last = Duration::from_millis(answered.load(Ordering::Relaxed));
            // Before the first answer, the wait counts from the start.
            let quiet = base.elapsed().saturating_sub(last);
            match watch.step(quiet, overslept(PROBE, slept)) {
                Step::Fine => {}
                Step::Back(after) => eprintln!("[hang] the window answers again after {} s", after.as_secs()),
                Step::Dump(after) => {
                    let _ = std::fs::create_dir_all(&folder);
                    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
                    let path = folder.join(dump_name(secs));
                    match write_dump(&path) {
                        Ok(()) => eprintln!("[hang] the window has not answered for {} s; wrote {}", after.as_secs(), path.display()),
                        Err(e) => eprintln!("[hang] the window has not answered for {} s; no dump: {e}", after.as_secs()),
                    }
                    for old in too_many(&folder, KEEP) {
                        let _ = std::fs::remove_file(old);
                    }
                }
            }
        }
    });
}

/// Chromium's log, in its profile folder: written fresh each start.
pub const CHROMIUM_LOG: &str = "chrome_debug.log";
/// The last start's log, kept so a hang that was restarted before anyone looked still leaves it.
pub const CHROMIUM_LOG_BEFORE: &str = "chrome_debug.prev.log";

/// Moves the last start's Chromium log aside (over the one before) and gives where this start's goes.
#[cfg_attr(not(all(feature = "cef", windows)), allow(dead_code))]
pub fn keep_previous_log(profile: &Path) -> PathBuf {
    let log = profile.join(CHROMIUM_LOG);
    if log.is_file() {
        let before = profile.join(CHROMIUM_LOG_BEFORE);
        let _ = std::fs::remove_file(&before);
        if let Err(e) = std::fs::rename(&log, &before) {
            eprintln!("[hang] the last start's Chromium log was not kept: {e}");
        }
    }
    log
}

/// A minidump of this process: every thread's stack and the loaded modules, not the whole of its memory.
#[cfg(windows)]
fn write_dump(path: &Path) -> Result<(), String> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::Diagnostics::Debug::{MINIDUMP_TYPE, MiniDumpWithHandleData, MiniDumpWithThreadInfo, MiniDumpWithUnloadedModules, MiniDumpWriteDump};
    use windows::Win32::System::Threading::{GetCurrentProcess, GetCurrentProcessId};
    let file = std::fs::File::create(path).map_err(|e| e.to_string())?;
    let kind = MINIDUMP_TYPE(MiniDumpWithThreadInfo.0 | MiniDumpWithUnloadedModules.0 | MiniDumpWithHandleData.0);
    // SAFETY: the handles are this process's own and the open file's, both alive for the call; no optional parts.
    let written = unsafe { MiniDumpWriteDump(GetCurrentProcess(), GetCurrentProcessId(), HANDLE(file.as_raw_handle()), kind, None, None, None) };
    written.map_err(|e| e.to_string())
}

#[cfg(not(windows))]
fn write_dump(_path: &Path) -> Result<(), String> {
    Err("dumps are written on Windows only".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_dump_per_hang_and_a_line_when_it_answers_again() {
        let mut w = Watch::default();
        assert_eq!(w.step(Duration::from_secs(3), false), Step::Fine);
        assert_eq!(w.step(Duration::from_secs(16), false), Step::Dump(Duration::from_secs(16)));
        assert_eq!(w.step(Duration::from_secs(19), false), Step::Fine, "not twice");
        assert_eq!(w.step(Duration::from_secs(1), false), Step::Back(Duration::from_secs(19)));
        assert_eq!(w.step(Duration::from_secs(20), false), Step::Dump(Duration::from_secs(20)), "a new hang dumps again");
    }

    #[test]
    fn a_computer_that_slept_is_not_a_hang() {
        let mut w = Watch::default();
        assert!(overslept(PROBE, Duration::from_secs(600)));
        assert!(!overslept(PROBE, Duration::from_millis(3200)));
        assert_eq!(w.step(Duration::from_secs(600), true), Step::Fine);
        assert_eq!(w.step(Duration::from_secs(1), false), Step::Fine);
    }

    #[test]
    fn the_last_starts_chromium_log_is_kept_beside_the_new_one() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(keep_previous_log(dir.path()), dir.path().join(CHROMIUM_LOG), "nothing to keep the first time");
        std::fs::write(dir.path().join(CHROMIUM_LOG), "run 1").unwrap();
        keep_previous_log(dir.path());
        std::fs::write(dir.path().join(CHROMIUM_LOG), "run 2").unwrap();
        keep_previous_log(dir.path());
        assert_eq!(std::fs::read_to_string(dir.path().join(CHROMIUM_LOG_BEFORE)).unwrap(), "run 2");
        assert!(!dir.path().join(CHROMIUM_LOG).exists());
    }

    #[test]
    fn only_the_newest_dumps_are_kept() {
        let dir = tempfile::tempdir().unwrap();
        for s in [5, 1, 9, 3] {
            std::fs::write(dir.path().join(dump_name(s)), b"").unwrap();
        }
        std::fs::write(dir.path().join("notes.txt"), b"").unwrap();
        let old: Vec<String> = too_many(dir.path(), KEEP).iter().map(|p| p.file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(old, ["hang-1.dmp"]);
    }
}
