//! Moving and copying a file, or a folder with everything in it.
use std::fs;
use std::path::{Path, PathBuf};

/// Moves a file or folder. Windows refuses while anything in it is open: a sound just listened to, or a new file the
/// virus scan is reading. That lasts a moment, so it is tried again for up to three seconds.
pub(super) fn move_soon(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut tries = if cfg!(windows) { 30 } else { 0 };
    loop {
        match fs::rename(from, to) {
            Err(e) if tries > 0 && from.exists() && (e.kind() == std::io::ErrorKind::PermissionDenied || matches!(e.raw_os_error(), Some(32 | 33))) => {
                if from.is_dir() && move_in_parts(from, to, &|a, b| fs::rename(a, b)).is_ok() {
                    return Ok(());
                }
                tries -= 1;
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            Err(e) => {
                let held = crate::notes::holders_of(from);
                eprintln!("[mobius] could not move {} ({:?}: {e}); held by {}", from.display(), e.kind(), if held.is_empty() { "no program the system can name".to_owned() } else { held.join(", ") });
                return Err(e);
            }
            Ok(()) => return Ok(()),
        }
    }
}

/// Moves a folder by moving what is in it. Windows won't move a folder while one inside it is open, as in an Explorer
/// window, though it will move that inner one by itself. All of it goes, or it is put back as it was.
pub(super) fn move_in_parts(from: &Path, to: &Path, rename: &dyn Fn(&Path, &Path) -> std::io::Result<()>) -> std::io::Result<()> {
    fs::create_dir(to)?;
    let mut moved: Vec<(PathBuf, PathBuf)> = Vec::new();
    let all = fs::read_dir(from).and_then(|entries| {
        for entry in entries.collect::<std::io::Result<Vec<_>>>()? {
            let (a, b) = (entry.path(), to.join(entry.file_name()));
            match rename(&a, &b) {
                Err(_) if entry.file_type()?.is_dir() => move_in_parts(&a, &b, rename)?,
                done => done?,
            }
            moved.push((a, b));
        }
        fs::remove_dir(from)
    });
    if all.is_err() {
        for (a, b) in moved.iter().rev() {
            if rename(b, a).is_err() && b.is_dir() {
                let _ = move_in_parts(b, a, rename);
            }
        }
        let _ = fs::remove_dir(to);
    }
    all
}

/// A file, or a folder and everything in it, copied to `to` (which must not exist yet). Links are left out, so a copy
/// never reaches outside the workspace.
pub(super) fn copy_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    let meta = fs::symlink_metadata(from)?;
    if meta.is_dir() {
        fs::create_dir(to)?;
        for entry in fs::read_dir(from)? {
            let entry = entry?;
            if entry.file_type()?.is_symlink() {
                continue;
            }
            copy_tree(&entry.path(), &to.join(entry.file_name()))?;
        }
        Ok(())
    } else if meta.is_file() {
        fs::copy(from, to).map(|_| ())
    } else {
        Ok(())
    }
}
