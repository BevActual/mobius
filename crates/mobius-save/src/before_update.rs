//! The copy Mobius keeps of what it holds about a person before a new version first opens it.
//!
//! What is copied is what only this computer has and a version may write in a new way: the settings, accounts, lists
//! and databases in the data folder. Documents are in the workspace, where a checkpoint is taken instead; models,
//! caches and what a server also has are left out.
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// The folder in the data folder that holds the copies.
pub const FOLDER: &str = "backups";
/// Says which version opened the data folder last. Versions up to 0.1.47 wrote none.
const LAST: &str = "last-version";
/// So many copies are kept; the oldest goes first.
const KEPT: usize = 3;
/// Files of folders in the data folder that are copied beside the data folder's own files.
const INNER: [&str; 6] = ["mail/mail.json", "ways/ways.json", "code-extensions/installed.json", "server-sync", "drive-sync", "calendar-accounts"];
/// Logs, what is written anew at every start, and the pages a person visited: clearing the history must clear all of it.
const LEFT_OUT: [&str; 7] = ["history.json", "mobius.log", "mobius.old.log", "turn-timings.jsonl", "turn-timings.old.jsonl", "usage-prices.json", "pages-address.json"];

/// What a new version found.
#[derive(Debug, PartialEq, Eq)]
pub enum Found {
    /// The same version as last time, or a data folder with nothing in it yet.
    Nothing,
    /// Another version had it last: a copy of what it kept is in this folder.
    Kept(PathBuf),
}

/// Called with nothing in the data folder open yet, each time Mobius starts. Another version's files are copied first.
///
/// # Errors
/// When the copy can't be made (a full disk). Mobius starts all the same, and tries again the next time.
pub fn look(data: &Path, version: &str) -> io::Result<Found> {
    let file = data.join(LAST);
    let last = fs::read_to_string(&file).ok().map(|v| v.trim().to_owned()).filter(|v| !v.is_empty());
    if last.as_deref() == Some(version) {
        return Ok(Found::Nothing);
    }
    let files = what_to_copy(data);
    let found = if files.is_empty() { Found::Nothing } else { Found::Kept(copy(data, &files, last.as_deref(), version)?) };
    crate::whole(&file, version)?;
    Ok(found)
}

/// The files to copy, by their paths in the data folder. None when no Mobius has kept anything there.
fn what_to_copy(data: &Path) -> Vec<PathBuf> {
    let files = |folder: &Path| -> Vec<PathBuf> {
        let Ok(read) = fs::read_dir(data.join(folder)) else { return Vec::new() };
        read.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_file())).map(|e| folder.join(e.file_name())).filter(|f| !left_out(f)).collect()
    };
    let mut all = files(Path::new(""));
    if !all.iter().any(|f| f.extension().is_some_and(|e| e == "json" || e == "db")) {
        return Vec::new();
    }
    for inner in INNER {
        let at = Path::new(inner);
        if data.join(at).is_file() { all.push(at.to_path_buf()) } else { all.extend(files(at)) }
    }
    all.sort();
    all
}

fn left_out(file: &Path) -> bool {
    let name = file.file_name().unwrap_or_default().to_string_lossy();
    LEFT_OUT.contains(&&*name) || name == LAST || name.contains(".unreadable-") || [".tmp", ".part", crate::UNFINISHED].iter().any(|e| name.ends_with(e))
}

fn copy(data: &Path, files: &[PathBuf], last: Option<&str>, version: &str) -> io::Result<PathBuf> {
    let backups = data.join(FOLDER);
    let to = backups.join(format!("{} before {}", stamp(), plain(version)));
    // Named only once it is whole.
    let part = backups.join(".part");
    let _ = fs::remove_dir_all(&part);
    let made = files
        .iter()
        .try_for_each(|file| {
            let at = part.join(file);
            fs::create_dir_all(at.parent().unwrap_or(&part))?;
            fs::copy(data.join(file), at).map(|_| ())
        })
        .and_then(|()| fs::write(part.join("READ ME.txt"), how_to_go_back(data, last, version)))
        .and_then(|()| fs::rename(&part, &to));
    if let Err(e) = made {
        let _ = fs::remove_dir_all(&part);
        return Err(e);
    }
    let mut all: Vec<PathBuf> = fs::read_dir(&backups)?.flatten().filter(|e| e.path().is_dir() && !e.file_name().to_string_lossy().starts_with('.')).map(|e| e.path()).collect();
    // Their names begin with when they were made.
    all.sort();
    for old in all.iter().rev().skip(KEPT) {
        let _ = fs::remove_dir_all(old);
    }
    Ok(to)
}

/// A version as part of a folder's name.
fn plain(version: &str) -> String {
    version.chars().map(|c| if c.is_ascii_alphanumeric() || ".-+".contains(c) { c } else { '_' }).collect()
}

fn how_to_go_back(data: &Path, last: Option<&str>, version: &str) -> String {
    let from = last.map_or_else(|| "an earlier version".to_owned(), |v| format!("version {v}"));
    format!(
        "Mobius made this copy before version {version} first opened what {from} had kept: your settings, accounts, conversations and lists.\r\n\r\n\
         To go back to it:\r\n\
         1. Quit Mobius.\r\n\
         2. Copy everything in this folder except this note into {}, and replace the files there.\r\n\
         3. Start Mobius.\r\n\r\n\
         What you changed in those since this copy was made is lost when you do. Your documents are not in this copy and are not changed by it.\r\n",
        data.display()
    )
}

/// `2026-12-29 14.05.09`, in UTC: a time that sorts and can be part of a file's name.
pub(crate) fn stamp() -> String {
    let seconds = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let (days, rest) = (seconds / 86400, seconds % 86400);
    // The civil calendar from a count of days (Howard Hinnant's algorithm), for days after 1970.
    let z = days + 719_468;
    let (era, of_era) = (z / 146_097, z % 146_097);
    let year_of_era = (of_era - of_era / 1460 + of_era / 36524 - of_era / 146_096) / 365;
    let of_year = of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let m = (5 * of_year + 2) / 153;
    let (day, month) = (of_year - (153 * m + 2) / 5 + 1, if m < 10 { m + 3 } else { m - 9 });
    let year = year_of_era + era * 400 + u64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02} {:02}.{:02}.{:02}", rest / 3600, rest / 60 % 60, rest % 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(data: &Path, file: &str, text: &str) {
        fs::create_dir_all(data.join(file).parent().unwrap()).unwrap();
        fs::write(data.join(file), text).unwrap();
    }

    #[test]
    fn a_new_version_copies_what_the_one_before_kept_once() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path();
        for (file, text) in [("preferences.json", "{}"), ("conversations.db", "chats"), ("conversations.db-wal", "newest"), ("mail/mail.json", "[1]"), ("mail/work/1.eml", "a letter"), ("calendar-accounts/a.json", "2"), ("models/big.gguf", "big"), ("mobius.log", "said"), ("history.json", "[]")] {
            put(data, file, text);
        }
        let Found::Kept(to) = look(data, "0.1.49").unwrap() else { panic!("nothing was kept") };
        for (file, text) in [("preferences.json", "{}"), ("conversations.db", "chats"), ("conversations.db-wal", "newest"), ("mail/mail.json", "[1]"), ("calendar-accounts/a.json", "2")] {
            assert_eq!(fs::read_to_string(to.join(file)).unwrap(), text, "{file}");
        }
        for file in ["mail/work", "models", "mobius.log", "history.json"] {
            assert!(!to.join(file).exists(), "{file}");
        }
        assert!(fs::read_to_string(to.join("READ ME.txt")).unwrap().contains("an earlier version"));
        assert_eq!(look(data, "0.1.49").unwrap(), Found::Nothing);
    }

    #[test]
    fn a_new_person_has_no_copy_and_the_oldest_of_many_goes() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path();
        assert_eq!(look(data, "0.1.49").unwrap(), Found::Nothing);
        assert!(!data.join(FOLDER).exists());
        put(data, "preferences.json", "{}");
        for old in ["2025-01-01 10.00.00 before 0.1.1", "2025-02-01 10.00.00 before 0.1.2", "2025-03-01 10.00.00 before 0.1.3"] {
            put(data, &format!("{FOLDER}/{old}/preferences.json"), "{}");
        }
        let Found::Kept(to) = look(data, "0.1.50").unwrap() else { panic!("nothing was kept") };
        assert!(fs::read_to_string(to.join("READ ME.txt")).unwrap().contains("version 0.1.49"));
        let mut left: Vec<String> = fs::read_dir(data.join(FOLDER)).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        left.sort();
        assert_eq!(left.len(), KEPT);
        assert!(left[0].starts_with("2025-02-01") && left[2].ends_with("before 0.1.50"), "{left:?}");
    }

    #[test]
    fn a_time_is_written_so_it_sorts() {
        let now = stamp();
        assert!(now.len() == 19 && now.starts_with("20") && now > "2026-12-29 00.00.00".to_owned(), "{now}");
    }
}
