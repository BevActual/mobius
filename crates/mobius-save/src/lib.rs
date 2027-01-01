//! The one way Mobius writes a person's files (docs/developers/saving.md).
//!
//! A file is written whole beside the old one, put on the disk, and only then given its name, so a crash, a full disk
//! or a power cut leaves the old file or the new one and never half of each. A file that is there but can't be read is
//! never written over: it is kept beside the new one, under its name with `.unreadable-` and the time.
#![cfg_attr(test, allow(clippy::unwrap_used))]

use std::collections::BTreeSet;
use std::ffi::OsString;
use std::fs;
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use serde::Serialize;
use serde::de::DeserializeOwned;

pub mod backup;
pub mod before_update;

/// What a file being written is called until it has its name: hidden, so no list shows it, and left out of syncing,
/// watching and checkpoints by its ending.
pub const UNFINISHED: &str = "mobius-tmp";

/// Files that were there and could not be read: the next write keeps them aside.
static UNREAD: Mutex<BTreeSet<PathBuf>> = Mutex::new(BTreeSet::new());

/// Writes a whole file, making its folder if it isn't there.
///
/// # Errors
/// When the disk refuses, or the unreadable file in its place can't be moved aside. The old file is as it was.
pub fn whole(path: impl AsRef<Path>, bytes: impl AsRef<[u8]>) -> io::Result<()> {
    with(path.as_ref(), |out| out.write_all(bytes.as_ref()))
}

/// Writes a whole file a piece at a time, as `whole` does.
///
/// # Errors
/// What `fill` said, or the disk. The old file is as it was.
pub fn with(path: &Path, fill: impl FnOnce(&mut io::BufWriter<fs::File>) -> io::Result<()>) -> io::Result<()> {
    // Through a link to the file it names, so the link stays a link.
    let path = &fs::canonicalize(path).ok().filter(|_| path.is_symlink()).unwrap_or_else(|| path.to_path_buf());
    let name = path.file_name().ok_or_else(|| io::Error::new(ErrorKind::InvalidInput, "that is not a file"))?;
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    keep_unread(path)?;
    let temp = path.with_file_name(unfinished(name));
    let written = fill_file(path, &temp, fill).and_then(|()| patiently(|| fs::rename(&temp, path)));
    if written.is_err() {
        let _ = fs::remove_file(&temp);
    }
    written
}

fn fill_file(path: &Path, temp: &Path, fill: impl FnOnce(&mut io::BufWriter<fs::File>) -> io::Result<()>) -> io::Result<()> {
    let mut out = io::BufWriter::new(fs::File::create(temp)?);
    fill(&mut out)?;
    let file = out.into_inner().map_err(io::IntoInnerError::into_error)?;
    // What may run or be read by others stays so.
    #[cfg(unix)]
    if let Ok(old) = fs::metadata(path) {
        let _ = file.set_permissions(old.permissions());
    }
    #[cfg(not(unix))]
    let _ = path;
    file.sync_data()
}

/// Writes a value as JSON.
///
/// # Errors
/// As `whole`, or when the value can't be JSON.
pub fn json(path: &Path, value: &(impl Serialize + ?Sized)) -> io::Result<()> {
    whole(path, serde_json::to_vec(value)?)
}

/// Writes a value as JSON a person can read.
///
/// # Errors
/// As `json`.
pub fn json_pretty(path: &Path, value: &(impl Serialize + ?Sized)) -> io::Result<()> {
    whole(path, serde_json::to_vec_pretty(value)?)
}

/// Writes a value as JSON where there is no one to tell when it fails: Mobius goes on with what it holds, and the log
/// says so. Whether it was written.
pub fn keep(path: &Path, value: &(impl Serialize + ?Sized)) -> bool {
    json(path, value).inspect_err(|e| eprintln!("mobius: {} couldn't be saved: {e}", named(path))).is_ok()
}

/// The name of a file for the log, and not where it is: a path can hold a person's name.
fn named(path: &Path) -> String {
    path.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

/// Reads a JSON file. `None` when there is none, or when it can't be read as a `T`: then the next write to it keeps
/// the unreadable one aside instead of replacing it.
#[must_use]
pub fn read_json<T: DeserializeOwned>(path: &Path) -> Option<T> {
    read(path, |bytes| serde_json::from_slice(&bytes).map_err(|e| e.to_string()))
}

/// Reads a file of words, with an unreadable one kept as `read_json` keeps it.
#[must_use]
pub fn read_text(path: &Path) -> Option<String> {
    read(path, |bytes| String::from_utf8(bytes).map_err(|e| e.to_string()))
}

fn read<T>(path: &Path, understand: impl FnOnce(Vec<u8>) -> Result<T, String>) -> Option<T> {
    let read = match patiently(|| fs::read(path)) {
        Err(e) if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => return None,
        // Nothing to keep of an empty file.
        Ok(bytes) if bytes.is_empty() => return None,
        Ok(bytes) => understand(bytes),
        Err(e) => Err(e.to_string()),
    };
    let mut unread = UNREAD.lock().unwrap_or_else(PoisonError::into_inner);
    match read {
        Ok(value) => {
            unread.remove(path);
            Some(value)
        }
        Err(why) => {
            if unread.insert(path.to_path_buf()) {
                eprintln!("mobius: {} can't be read ({why}); it is kept when a new one is written", named(path));
            }
            None
        }
    }
}

/// Moves a file that could not be read out of the way of the one about to be written.
fn keep_unread(path: &Path) -> io::Result<()> {
    let mut unread = UNREAD.lock().unwrap_or_else(PoisonError::into_inner);
    if !unread.contains(path) {
        return Ok(());
    }
    let mut aside = path.file_name().unwrap_or_default().to_owned();
    aside.push(format!(".unreadable-{}", before_update::stamp()));
    match patiently(|| fs::rename(path, path.with_file_name(&aside))) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(e),
        _ => {
            unread.remove(path);
            Ok(())
        }
    }
}

/// `.<name>.<n>.mobius-tmp`: one of its own for every write, so two at once don't fill the same one.
fn unfinished(name: &std::ffi::OsStr) -> OsString {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let n = NEXT.fetch_add(1, Ordering::Relaxed);
    // A name as long as the system allows has no room for more.
    let short: String = name.to_string_lossy().chars().take(50).collect();
    format!(".{short}.{}-{n}.{UNFINISHED}", std::process::id()).into()
}

/// On Windows a virus scanner or a search index holds a file for a moment after it changes: asked again for a while.
pub(crate) fn patiently<T>(mut act: impl FnMut() -> io::Result<T>) -> io::Result<T> {
    for wait in [5, 10, 20, 40, 80, 160] {
        match act() {
            Err(e) if cfg!(windows) && held(&e) => std::thread::sleep(Duration::from_millis(wait)),
            done => return done,
        }
    }
    act()
}

/// Access denied, a sharing violation or a lock.
fn held(e: &io::Error) -> bool {
    matches!(e.raw_os_error(), Some(5 | 32 | 33))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn names(folder: &Path) -> Vec<String> {
        let mut all: Vec<String> = fs::read_dir(folder).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        all.sort();
        all
    }

    #[test]
    fn a_file_is_written_whole_and_leaves_nothing_beside_it() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a").join("list.json");
        json(&file, &json!([1])).unwrap();
        json(&file, &json!([1, 2])).unwrap();
        assert_eq!(read_json::<Value>(&file), Some(json!([1, 2])));
        assert_eq!(names(file.parent().unwrap()), ["list.json"]);
    }

    #[test]
    fn a_write_that_fails_part_way_leaves_the_old_file() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("list.json");
        whole(&file, "old").unwrap();
        let full = with(&file, |out| out.write_all(b"half").and(Err(io::Error::other("the disk is full"))));
        assert_eq!(full.unwrap_err().to_string(), "the disk is full");
        assert_eq!((fs::read_to_string(&file).unwrap().as_str(), names(dir.path())), ("old", vec!["list.json".to_owned()]));
    }

    #[test]
    fn a_file_that_cannot_be_read_is_kept_when_a_new_one_is_written() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("accounts.json");
        // Cut off part way, as an earlier Mobius could leave it.
        fs::write(&file, r#"[{"name":"Work"},{"na"#).unwrap();
        assert_eq!(read_json::<Value>(&file), None);
        assert_eq!(names(dir.path()), ["accounts.json"], "reading changes nothing");
        json(&file, &json!([{ "name": "Home" }])).unwrap();
        json(&file, &json!([{ "name": "Other" }])).unwrap();
        let all = names(dir.path());
        assert_eq!(all.len(), 2, "{all:?}");
        assert!(all[1].starts_with("accounts.json.unreadable-"));
        assert_eq!(fs::read_to_string(dir.path().join(&all[1])).unwrap(), r#"[{"name":"Work"},{"na"#);
        assert_eq!(read_json::<Value>(&file), Some(json!([{ "name": "Other" }])));
    }

    #[test]
    fn a_file_with_another_shape_is_kept_too_and_none_or_an_empty_one_is_nothing_to_keep() {
        let dir = tempfile::tempdir().unwrap();
        let (list, empty) = (dir.path().join("list.json"), dir.path().join("empty.json"));
        fs::write(&list, r#"{"from":"a newer Mobius"}"#).unwrap();
        fs::write(&empty, "").unwrap();
        for file in [&list, &empty, &dir.path().join("none.json")] {
            assert_eq!(read_json::<Vec<u8>>(file), None);
            json(file, &[1]).unwrap();
        }
        assert_eq!(names(dir.path()).len(), 4);
    }

    #[test]
    fn many_writes_at_once_never_show_half_a_file() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("list.json");
        json(&file, &vec![0; 5000]).unwrap();
        std::thread::scope(|s| {
            for n in 1..5 {
                let file = &file;
                s.spawn(move || (0..20).for_each(|_| json(file, &vec![n; 5000]).unwrap()));
            }
            for _ in 0..200 {
                let read: Vec<u8> = read_json(&file).unwrap();
                assert!(read.len() == 5000 && read.iter().all(|x| *x == read[0]));
            }
        });
        assert_eq!(names(dir.path()), ["list.json"]);
    }

    #[cfg(unix)]
    #[test]
    fn a_program_stays_one_and_a_link_stays_a_link() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let (file, link) = (dir.path().join("run.sh"), dir.path().join("link.sh"));
        fs::write(&file, "old").unwrap();
        fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).unwrap();
        std::os::unix::fs::symlink(&file, &link).unwrap();
        whole(&link, "new").unwrap();
        assert!(link.is_symlink());
        assert_eq!((fs::read_to_string(&file).unwrap().as_str(), fs::metadata(&file).unwrap().permissions().mode() & 0o777), ("new", 0o755));
    }
}
