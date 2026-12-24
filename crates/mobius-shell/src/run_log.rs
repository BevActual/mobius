//! The lines Mobius writes about its own running ("[notes] 3 pages moved into Notes", "[slow] …"), kept in a file. An
//! installed Mobius on Windows has no console, so without this they are lost. The file stays on this computer.
use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::Path;

pub const LOG: &str = "mobius.log";
/// What the log held before it was started afresh.
pub const LOG_BEFORE: &str = "mobius.old.log";
/// Started afresh past this size, looked at each time Mobius starts.
const MOST: u64 = 2 * 1024 * 1024;

/// The log, open to be added to, with a line that says which Mobius started.
fn open(dir: &Path, version: &str) -> std::io::Result<File> {
    let file = dir.join(LOG);
    if std::fs::metadata(&file).is_ok_and(|m| m.len() > MOST) {
        // Over the one before, which Windows does not replace for itself everywhere.
        let _ = std::fs::remove_file(dir.join(LOG_BEFORE));
        std::fs::rename(&file, dir.join(LOG_BEFORE))?;
    }
    let mut log = OpenOptions::new().create(true).append(true).open(&file)?;
    writeln!(log, "[mobius] {version} started {}", chrono::Local::now().format("%Y-%m-%d %H:%M:%S"))?;
    Ok(log)
}

/// Sends this program's error output to the log in `dir`, when it goes nowhere: a development build's console and a
/// test that reads it keep it. Mobius runs on without a log when it can't be written.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn keep(dir: &Path, version: &str) {
    #[cfg(windows)]
    {
        use std::os::windows::io::IntoRawHandle;
        use windows::Win32::Foundation::HANDLE;
        use windows::Win32::System::Console::{GetStdHandle, STD_ERROR_HANDLE, SetStdHandle};
        // SAFETY: asks which handle this process writes errors to.
        if unsafe { GetStdHandle(STD_ERROR_HANDLE) }.is_ok_and(|h| !h.is_invalid() && !h.0.is_null()) {
            return;
        }
        if let Ok(log) = open(dir, version) {
            // SAFETY: the file's handle is given away here and stays open for as long as the program runs.
            let _ = unsafe { SetStdHandle(STD_ERROR_HANDLE, HANDLE(log.into_raw_handle())) };
        }
    }
    #[cfg(not(windows))]
    let _ = (dir, version, open);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_log_goes_on_over_starts_and_begins_afresh_when_it_is_long() {
        let dir = tempfile::tempdir().unwrap();
        let read = |name: &str| std::fs::read_to_string(dir.path().join(name)).unwrap_or_default();
        writeln!(open(dir.path(), "0.1.47").unwrap(), "[notes] 3 pages").unwrap();
        drop(open(dir.path(), "0.1.48").unwrap());
        let both = read(LOG);
        assert!(both.starts_with("[mobius] 0.1.47 started ") && both.contains("\n[notes] 3 pages\n[mobius] 0.1.48 started "), "{both}");
        for _ in 0..2 {
            std::fs::write(dir.path().join(LOG), vec![b'x'; usize::try_from(MOST).unwrap() + 1]).unwrap();
            drop(open(dir.path(), "0.1.49").unwrap());
            assert!(read(LOG).starts_with("[mobius] 0.1.49 started ") && read(LOG_BEFORE).starts_with('x'));
        }
    }
}
