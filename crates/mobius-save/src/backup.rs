//! A backup of everything a person has in Mobius, on a drive they choose, and the way back from it
//! (docs/developers/saving.md, "Backing up everything").
//!
//! The folder can be read without Mobius: `Files` is the workspace and `Mobius` the lists and threads, both as they were
//! the last time. What a later backup replaces or finds gone moves to `Earlier/<that backup>`, so each file is there
//! once for every time it changed. `Lists/<backup>.json` names what belongs to each one and is written last: without it
//! there is no backup, whatever was cut off half way.
//!
//! Never in it: vaults, keys and sign-ins (the system keeps those), pages that were visited, models, and what other
//! programs or Mobius make again.
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{self, Error, ErrorKind};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::before_update::{self, stamp};

/// The folder made in the place the person chose.
pub const FOLDER: &str = "Mobius backup";
const FILES: &str = "Files";
const MOBIUS: &str = "Mobius";
const EARLIER: &str = "Earlier";
const LISTS: &str = "Lists";
/// So many backups can be gone back to: a month of nights.
const KEPT: usize = 30;
/// In the data folder: which backup the next start goes back to.
const ASKED: &str = "go-back.json";
/// In the data folder: what the last going back did, for the window to say.
const WENT: &str = "went-back.json";
/// In the data folder: what is about to take its place. Everything is in it before anything is replaced.
const READY: &str = ".going-back";
/// What is replaced goes to a folder in `backups` with the time in front of this. Those stay until the person takes them
/// out: they can hold the only copy of newer work.
pub(crate) const REPLACED: &str = "before going back";
/// Written when all of it is there.
const WHOLE: &str = "whole.json";
const SERVERS: &str = "mcp.json";
/// In the workspace and never copied: vaults have a copy of their own (Passwords, Save a copy).
const VAULTS: &str = "passwords";
/// Made again by other programs, and often bigger than all the rest.
const MADE_AGAIN: [&str; 4] = ["node_modules", ".venv", "__pycache__", ".mypy_cache"];
/// In the data folder and not copied: how this computer is tied to others, with sign-ins in some. Going back must not
/// undo what was synced since.
const TIES: [&str; 9] = ["server-sync.json", "drive-sync.json", "browser-sync-base.json", "phones.json", "mcp-server.json", "messages-accounts.json", "backup.json", ASKED, WENT];
const TIED: [&str; 2] = ["server-sync", "drive-sync"];

/// Copies a database that is open elsewhere, whole.
pub type CopyDb<'a> = &'a dyn Fn(&Path, &Path) -> io::Result<()>;

/// Size in bytes and the time it was written (ms).
type Stat = (u64, u64);

/// One backup, as its list says.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Backup {
    pub id: String,
    /// When (ms).
    pub made: u64,
    /// The version of Mobius that made it.
    pub version: String,
    /// The person's own files, and how much they are together.
    pub files: usize,
    pub bytes: u64,
    /// Files that could not be read, by their place in the workspace; an older copy may be there.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub missed: Vec<String>,
}

#[derive(Serialize, Deserialize)]
struct List {
    #[serde(flatten)]
    about: Backup,
    /// Every file by its place in the backup, with `/`.
    all: BTreeMap<String, Stat>,
}

/// What `WHOLE` says: which backup it is, and the folder that what it replaces goes to. A start that goes on with one that
/// was cut off uses the same folder, and every going back has its own.
#[derive(Serialize, Deserialize)]
struct Whole {
    #[serde(flatten)]
    about: Backup,
    aside: String,
}

/// Where this computer's backups are in the place the person chose.
#[must_use]
pub fn root(place: &Path, computer: &str) -> PathBuf {
    let name: String = computer.chars().map(|c| if c.is_alphanumeric() || " .-_".contains(c) { c } else { '_' }).take(60).collect();
    let name = name.trim_matches([' ', '.']);
    place.join(FOLDER).join(if name.is_empty() { "This computer" } else { name })
}

/// The places with backups in what the person chose: one for each computer, or the folder itself if that is one.
#[must_use]
pub fn roots(chosen: &Path) -> Vec<PathBuf> {
    let holds = |p: &PathBuf| p.join(LISTS).is_dir();
    let inside = |p: &Path| -> Vec<PathBuf> { fs::read_dir(p).map(|all| all.flatten().map(|e| e.path()).filter(holds).collect()).unwrap_or_default() };
    let mut all: Vec<PathBuf> = Some(chosen.to_path_buf()).filter(holds).into_iter().collect();
    if all.is_empty() {
        all = inside(&chosen.join(FOLDER));
        all.extend(inside(chosen));
    }
    all.sort();
    all
}

/// The backups there, newest first.
#[must_use]
pub fn all(root: &Path) -> Vec<Backup> {
    ids(root).iter().rev().filter_map(|id| list(root, id).ok().map(|l| l.about)).collect()
}

/// Backs up what is in the data folder. Only what changed since the last time is copied.
///
/// # Errors
/// When the drive is gone or full. The backups before it are as they were, and the next one goes on from here.
pub fn save(data: &Path, root: &Path, version: &str, copy_db: CopyDb) -> io::Result<Backup> {
    let here = fs::canonicalize(data)?;
    fs::create_dir_all(root.join(LISTS))?;
    if fs::canonicalize(root)?.starts_with(&here) {
        return Err(Error::new(ErrorKind::InvalidInput, "A backup can't be kept in Mobius's own folder. Choose another drive."));
    }
    crate::whole(root.join("READ ME.txt"), READ_ME)?;
    let before = ids(root).last().and_then(|id| list(root, id).ok());
    let old = before.as_ref().map(|l| &l.all);
    let id = next_id(root);
    let mut missed = Vec::new();
    let now = what_is_there(data, &mut missed)?;
    // A folder that could not be read stands for the files the backup before has of it.
    missed = missed.into_iter().flat_map(|name| {
        let inside = format!("{FILES}/{name}/");
        let had: Vec<String> = old.map(|o| o.keys().filter(|k| k.starts_with(&inside)).map(|k| k[FILES.len() + 1..].to_owned()).collect()).unwrap_or_default();
        if had.is_empty() { vec![name] } else { had }
    }).collect();
    let mut all: BTreeMap<String, Stat> = BTreeMap::new();

    // What is gone moves first, so a name that only changed its capitals is free again. What is there and on no list
    // was being copied when a backup was cut off: it goes the same way.
    let mut there = Vec::new();
    for part in [FILES, MOBIUS] {
        walk(&root.join(part), part, &|_, _| true, &mut there, &mut Vec::new());
    }
    for (name, _) in &there {
        if !now.contains_key(name) && !(name.starts_with(FILES) && missed.contains(&name[FILES.len() + 1..].to_owned())) {
            move_away(root, &id, name)?;
        }
    }

    for (name, (from, stat)) in &now {
        let to = root.join(name);
        if name.starts_with(MOBIUS) {
            match lists_file(data, root, from, &to, name, &id, copy_db) {
                Ok(stat) => { all.insert(name.clone(), stat); }
                Err(e) if of_the_drive(root, &e) => return Err(e),
                Err(e) => return Err(Error::new(e.kind(), format!("{} could not be copied: {e}", from.file_name().unwrap_or_default().to_string_lossy()))),
            }
            continue;
        }
        if old.and_then(|o| o.get(name)) == Some(stat) && fs::metadata(&to).is_ok_and(|m| m.len() == stat.0) {
            all.insert(name.clone(), *stat);
            continue;
        }
        match bring(from, &to, *stat, || move_away(root, &id, name)) {
            Ok(()) => { all.insert(name.clone(), *stat); }
            Err(e) if of_the_drive(root, &e) => return Err(e),
            // Another program holds it: the copy from before stays, and the next night tries again.
            Err(_) => missed.push(name[FILES.len() + 1..].to_owned()),
        }
    }
    for name in &missed {
        let name = format!("{FILES}/{name}");
        if let Some(stat) = old.and_then(|o| o.get(&name)).filter(|s| fs::metadata(root.join(&name)).is_ok_and(|m| m.len() == s.0)) {
            all.insert(name, *stat);
        }
    }
    let mine = all.iter().filter(|(n, _)| n.starts_with(FILES));
    let about = Backup { id: id.clone(), made: ms(SystemTime::now()), version: version.to_owned(), files: mine.clone().count(), bytes: mine.map(|(_, s)| s.0).sum(), missed };
    crate::json(&root.join(LISTS).join(format!("{id}.json")), &List { about: about.clone(), all })?;
    forget_oldest(root);
    Ok(about)
}

/// Whether everything a backup names is there. Called before anything is asked for or replaced.
///
/// # Errors
/// A sentence for the person: which file is missing, or that the list can't be read.
pub fn check(root: &Path, id: &str) -> Result<Backup, String> {
    let list = list(root, id).map_err(|_| "This backup can't be read.".to_owned())?;
    for (name, stat) in &list.all {
        let whole = find(root, id, name).and_then(|at| fs::metadata(at).ok()).is_some_and(|m| m.len() == stat.0);
        if !whole {
            return Err(format!("This backup is not whole: {} is missing from it. Nothing was changed.", name.split_once('/').map_or(name.as_str(), |n| n.1)));
        }
    }
    Ok(list.about)
}

/// Goes back at the next start, when nothing in the data folder is open.
///
/// # Errors
/// What `check` says, or the disk.
pub fn ask(data: &Path, root: &Path, id: &str) -> Result<Backup, String> {
    let about = check(root, id)?;
    crate::json(&data.join(ASKED), &serde_json::json!({ "root": root, "id": id })).map_err(|e| e.to_string())?;
    Ok(about)
}

/// What the last going back did, once: `{ made, files, error }`.
#[must_use]
pub fn went(data: &Path) -> Option<Value> {
    let file = data.join(WENT);
    let said = crate::read_json(&file)?;
    let _ = fs::remove_file(file);
    Some(said)
}

/// Called with nothing in the data folder open yet, each time Mobius starts, before the copy for a new version is made.
/// Goes back to the backup the person asked for. Files made since stay, and what is replaced is kept in `backups`.
pub fn go_back(data: &Path) {
    let asked = data.join(ASKED);
    let Some(what) = crate::read_json::<Value>(&asked) else { return };
    let said = match back(data, &what) {
        Ok((about, files)) => serde_json::json!({ "made": about.made, "files": files }),
        Err(e) => {
            if data.join(READY).join(WHOLE).is_file() {
                // Some of it is in its place already: the next start goes on with the rest.
                let _ = crate::json(&data.join(WENT), &serde_json::json!({ "error": e }));
                return;
            }
            // Nothing was replaced: it all waits in READY until it is whole.
            let _ = fs::remove_dir_all(data.join(READY));
            serde_json::json!({ "error": e })
        }
    };
    let _ = crate::json(&data.join(WENT), &said);
    let _ = fs::remove_file(asked);
}

fn back(data: &Path, what: &Value) -> Result<(Backup, usize), String> {
    let (Some(root), Some(id)) = (what["root"].as_str().map(PathBuf::from), what["id"].as_str()) else { return Err("This backup can't be read.".into()) };
    let ready = data.join(READY);
    let whole = ready.join(WHOLE);
    // A start that was cut off while it put things in their places goes on with that, with or without the drive.
    let Whole { about, aside } = if let Some(whole) = crate::read_json(&whole) { whole } else {
        if !root.is_dir() {
            return Err("The drive with the backup is not connected. Nothing was changed.".into());
        }
        let about = check(&root, id)?;
        let list = list(&root, id).map_err(|e| e.to_string())?;
        let _ = fs::remove_dir_all(&ready);
        for (name, stat) in &list.all {
            let (part, rest) = name.split_once('/').unwrap_or(("", name));
            let now = if part == FILES { data.join("workspace").join(rest) } else { data.join(rest) };
            // The servers here keep the keys that are typed beside them: a backup has none.
            if rest.split('/').any(|p| p == "..") || (part == MOBIUS && rest == SERVERS && now.is_file()) || (part == FILES && fs::metadata(&now).is_ok_and(|m| stat_of(&m) == *stat)) {
                continue;
            }
            let from = find(&root, id, name).ok_or("This backup is not whole.")?;
            bring(&from, &ready.join(name), *stat, || Ok(())).map_err(|e| format!("The backup could not be copied back: {e}. Nothing was changed."))?;
        }
        let ready = Whole { about, aside: free_name(&data.join(before_update::FOLDER), &format!("{} {REPLACED}", stamp())) };
        crate::json(&whole, &ready).map_err(|e| e.to_string())?;
        ready
    };
    let aside = data.join(before_update::FOLDER).join(aside);
    let mut files = 0;
    for (part, home) in [(MOBIUS, data.to_path_buf()), (FILES, data.join("workspace"))] {
        let mut waiting = Vec::new();
        walk(&ready.join(part), "", &|_, _| true, &mut waiting, &mut Vec::new());
        for (name, _) in waiting {
            let (from, to, kept) = (ready.join(part).join(&name), home.join(&name), aside.join(part).join(&name));
            put(&from, &to, &kept).map_err(|e| format!("{name} could not be put back: {e}. Start Mobius again to go on."))?;
            files += usize::from(part == FILES);
        }
    }
    let _ = fs::remove_dir_all(ready);
    Ok((about, files))
}

/// The name, or the first with a number after it that nothing there has.
fn free_name(folder: &Path, name: &str) -> String {
    std::iter::once(name.to_owned()).chain((2..).map(|n| format!("{name} ({n})"))).find(|n| !folder.join(n).exists()).unwrap_or_else(|| name.to_owned())
}

/// One file takes its place; what was there, and a database's journal with it, moves aside. Nothing that was moved aside
/// before is ever replaced: if a start was cut off and the file was made again since, both are kept.
fn put(from: &Path, to: &Path, kept: &Path) -> io::Result<()> {
    for folder in [to.parent(), kept.parent()].into_iter().flatten() {
        fs::create_dir_all(folder)?;
    }
    let beside = |p: &Path, end: &str| { let mut n = p.as_os_str().to_owned(); n.push(end); PathBuf::from(n) };
    let there: Vec<&str> = ["", "-wal", "-shm", "-journal"].into_iter().filter(|end| (end.is_empty() || is_db(to)) && beside(to, end).exists()).collect();
    let taken = |n: &str| there.iter().any(|end| beside(kept, &format!("{n}{end}")).exists());
    let number = std::iter::once(String::new()).chain((2..).map(|n| format!(" ({n})"))).find(|n| !taken(n)).unwrap_or_default();
    for end in there {
        crate::patiently(|| fs::rename(beside(to, end), beside(kept, &format!("{number}{end}"))))?;
    }
    crate::patiently(|| fs::rename(from, to))
}

// ---- What is copied ----

type There = BTreeMap<String, (PathBuf, Stat)>;

fn what_is_there(data: &Path, missed: &mut Vec<String>) -> io::Result<There> {
    let mut found = Vec::new();
    let workspace = data.join("workspace");
    if let Err(e) = fs::read_dir(&workspace)
        && e.kind() != ErrorKind::NotFound
    {
        return Err(Error::new(e.kind(), format!("Your files could not be read: {e}")));
    }
    walk(&workspace, "", &|name, is_folder| !(is_folder && MADE_AGAIN.contains(&name.rsplit('/').next().unwrap_or(name))) && !name.eq_ignore_ascii_case(VAULTS) && !name.to_ascii_lowercase().ends_with(".kdbx"), &mut found, missed);
    let mut all: There = found.into_iter().map(|(name, stat)| (format!("{FILES}/{name}"), (workspace.join(&name), stat))).collect();
    for file in before_update::what_to_copy(data).into_iter().chain([PathBuf::from("last-version")]) {
        let name = file.to_string_lossy().replace('\\', "/");
        let bare = name.to_ascii_lowercase();
        if TIES.contains(&&*name) || TIED.iter().any(|f| name.starts_with(&format!("{f}/"))) || ["secret", "token", ".key", ".kdbx"].iter().any(|s| bare.contains(s)) || ["-wal", "-shm", "-journal"].iter().any(|e| bare.ends_with(e)) {
            continue;
        }
        let from = data.join(&file);
        if let Ok(m) = fs::metadata(&from) {
            all.insert(format!("{MOBIUS}/{name}"), (from, stat_of(&m)));
        }
    }
    Ok(all)
}

/// One of Mobius's own files. They are small or open, so what they hold says whether they changed, not their time.
fn lists_file(data: &Path, root: &Path, from: &Path, to: &Path, name: &str, id: &str, copy_db: CopyDb) -> io::Result<Stat> {
    let temp = data.join(".backup-part");
    let _ = fs::remove_file(&temp);
    let bytes = if is_db(from) {
        copy_db(from, &temp)?;
        None
    } else if name == format!("{MOBIUS}/{SERVERS}") {
        Some(without_keys(&fs::read(from)?))
    } else {
        Some(fs::read(from)?)
    };
    let done = (|| {
        let size = bytes.as_ref().map_or_else(|| fs::metadata(&temp).map(|m| m.len()), |b| Ok(b.len() as u64))?;
        if fs::metadata(to).is_ok_and(|m| m.len() == size) && bytes.as_ref().map_or_else(|| same(&temp, to), |b| fs::read(to).map(|t| t == *b))? {
            return Ok((size, 0));
        }
        move_away(root, id, name)?;
        match bytes {
            Some(b) => crate::whole(to, b)?,
            None => crate::with(to, |out| io::copy(&mut fs::File::open(&temp)?, out).map(|_| ()))?,
        }
        Ok((size, 0))
    })();
    let _ = fs::remove_file(&temp);
    done
}

/// A list of servers with the values typed for them left out: people put keys there.
fn without_keys(bytes: &[u8]) -> Vec<u8> {
    fn clear(v: &mut Value) {
        match v {
            Value::Object(o) => for (k, v) in o {
                if ["env", "headers"].contains(&k.to_ascii_lowercase().as_str()) {
                    if let Value::Object(typed) = v { typed.values_mut().for_each(|v| *v = Value::from("")) }
                } else {
                    clear(v);
                }
            },
            Value::Array(a) => a.iter_mut().for_each(clear),
            _ => {}
        }
    }
    let Ok(mut all) = serde_json::from_slice::<Value>(bytes) else { return b"{}".to_vec() };
    clear(&mut all);
    serde_json::to_vec_pretty(&all).unwrap_or_else(|_| b"{}".to_vec())
}

// ---- Files ----

fn is_db(p: &Path) -> bool {
    p.extension().is_some_and(|e| e == "db" || e == "sqlite")
}

fn ms(t: SystemTime) -> u64 {
    t.duration_since(UNIX_EPOCH).map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

fn stat_of(m: &fs::Metadata) -> Stat {
    (m.len(), m.modified().map_or(0, ms))
}

/// Every file under a folder by its place in it. Links are not followed: they can lead anywhere. A folder that can't be read
/// is missed by its own name: what is in it is not known, which is not the same as gone.
fn walk(folder: &Path, at: &str, take: &dyn Fn(&str, bool) -> bool, found: &mut Vec<(String, Stat)>, missed: &mut Vec<String>) {
    let read = match fs::read_dir(folder) {
        Ok(read) => read,
        Err(e) => {
            if e.kind() != ErrorKind::NotFound { missed.push(at.to_owned()) }
            return;
        }
    };
    for entry in read.flatten() {
        let name = entry.file_name();
        // A name that is no text can't be on a list.
        let Some(name) = name.to_str() else { missed.push(name.to_string_lossy().into_owned()); continue };
        let place = if at.is_empty() { name.to_owned() } else { format!("{at}/{name}") };
        let Ok(kind) = entry.file_type() else { missed.push(place); continue };
        if kind.is_symlink() || name.ends_with(crate::UNFINISHED) || name.ends_with(".part") || !take(&place, kind.is_dir()) {
            continue;
        }
        if kind.is_dir() {
            walk(&entry.path(), &place, take, found, missed);
        } else {
            match entry.metadata() {
                Ok(m) => found.push((place, stat_of(&m))),
                Err(e) if e.kind() == ErrorKind::NotFound => {}
                Err(_) => missed.push(place),
            }
        }
    }
}

/// Copies a file whole, with the time it was written. `first` runs once the copy is ready to take its name.
fn bring(from: &Path, to: &Path, stat: Stat, first: impl FnOnce() -> io::Result<()>) -> io::Result<()> {
    let folder = to.parent().ok_or_else(|| Error::from(ErrorKind::InvalidInput))?;
    fs::create_dir_all(folder)?;
    let temp = folder.join(format!(".{}", crate::UNFINISHED));
    let done = (|| {
        let mut source = fs::File::open(from)?;
        let mut out = fs::File::create(&temp)?;
        io::copy(&mut source, &mut out)?;
        if stat.1 > 0 {
            let _ = out.set_modified(UNIX_EPOCH + Duration::from_millis(stat.1));
        }
        out.sync_data()?;
        drop(out);
        first()?;
        crate::patiently(|| fs::rename(&temp, to))
    })();
    if done.is_err() {
        let _ = fs::remove_file(&temp);
    }
    done
}

fn same(a: &Path, b: &Path) -> io::Result<bool> {
    use io::Read;
    let (mut a, mut b) = (io::BufReader::new(fs::File::open(a)?), io::BufReader::new(fs::File::open(b)?));
    let (mut x, mut y) = (vec![0; 1 << 16], vec![0; 1 << 16]);
    loop {
        let n = a.read(&mut x)?;
        if n == 0 { return Ok(b.read(&mut y)? == 0) }
        if b.read_exact(&mut y[..n]).is_err() || x[..n] != y[..n] { return Ok(false) }
    }
}

/// The drive itself is the trouble, and not one file on this computer.
fn of_the_drive(root: &Path, e: &Error) -> bool {
    !root.join(LISTS).is_dir() || matches!(e.kind(), ErrorKind::StorageFull | ErrorKind::ReadOnlyFilesystem | ErrorKind::QuotaExceeded)
}

// ---- The backups there ----

fn ids(root: &Path) -> Vec<String> {
    let mut all: Vec<String> = fs::read_dir(root.join(LISTS)).map(|r| r.flatten().filter_map(|e| e.file_name().to_str().and_then(|n| n.strip_suffix(".json")).filter(|n| !n.starts_with('.') && !n.contains(".unreadable-")).map(str::to_owned)).collect()).unwrap_or_default();
    all.sort();
    all
}

fn earlier(root: &Path) -> BTreeSet<String> {
    fs::read_dir(root.join(EARLIER)).map(|r| r.flatten().filter_map(|e| e.file_name().into_string().ok()).collect()).unwrap_or_default()
}

/// A name that sorts after every backup there, also when the clock was put back.
fn next_id(root: &Path) -> String {
    let last = ids(root).into_iter().chain(earlier(root)).max().unwrap_or_default();
    let now = stamp();
    if now > last { now } else { format!("{last}+") }
}

fn list(root: &Path, id: &str) -> io::Result<List> {
    if id.contains(['/', '\\']) {
        return Err(Error::from(ErrorKind::InvalidInput));
    }
    Ok(serde_json::from_slice(&fs::read(root.join(LISTS).join(format!("{id}.json")))?)?)
}

/// Where a file is as it was in a backup: in the first one after it that replaced it, or else where it is now.
fn find(root: &Path, id: &str, name: &str) -> Option<PathBuf> {
    earlier(root).iter().filter(|e| e.as_str() > id).map(|e| root.join(EARLIER).join(e).join(name)).find(|p| p.is_file()).or_else(|| Some(root.join(name)).filter(|p| p.is_file()))
}

fn move_away(root: &Path, id: &str, name: &str) -> io::Result<()> {
    let (from, to) = (root.join(name), root.join(EARLIER).join(id).join(name));
    if !from.is_file() {
        return Ok(());
    }
    fs::create_dir_all(to.parent().unwrap_or(root))?;
    crate::patiently(|| fs::rename(&from, &to))
}

/// The oldest beyond those kept go, and with them what only they needed.
fn forget_oldest(root: &Path) {
    let all = ids(root);
    let Some(first) = all.len().checked_sub(KEPT) else { return };
    for old in &all[..first] {
        let _ = fs::remove_file(root.join(LISTS).join(format!("{old}.json")));
    }
    for gone in earlier(root).iter().filter(|e| **e <= all[first]) {
        let _ = fs::remove_dir_all(root.join(EARLIER).join(gone));
    }
}

const READ_ME: &str = "This is a backup of what is in Mobius.\r\n\r\n\
Files: your files, as they were the last time.\r\n\
Mobius: your threads, settings and lists.\r\n\
Earlier: what was replaced since, by the date it was replaced.\r\n\r\n\
You can open and copy the files without Mobius. To go back to a day, open Mobius, then Settings, Storage and backup, Go back to a backup.\r\n\
Please don't change anything in here: Mobius would put it in the wrong day.\r\n\r\n\
There are no passwords, keys or sign-ins in it.\r\n";

#[cfg(test)]
mod tests {
    use super::*;

    struct Two { dir: tempfile::TempDir }
    impl Two {
        fn new() -> Two {
            let t = Two { dir: tempfile::tempdir().unwrap() };
            t.write("preferences.json", "{\"a\":1}");
            t.write("conversations.db", "threads one");
            t.write("workspace/docs/Plan.md", "first");
            t.write("workspace/docs/Same.md", "same");
            t
        }
        fn data(&self) -> PathBuf { self.dir.path().join("data") }
        fn root(&self) -> PathBuf { root(&self.dir.path().join("drive"), "My PC") }
        fn write(&self, name: &str, text: &str) {
            let p = self.data().join(name);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, text).unwrap();
        }
        fn read(&self, name: &str) -> String { fs::read_to_string(self.data().join(name)).unwrap() }
        fn save(&self) -> Backup { save(&self.data(), &self.root(), "1.0.0", &|a, b| fs::copy(a, b).map(|_| ())).unwrap() }
        /// What every going back moved aside.
        fn kept(&self) -> Vec<String> {
            let mut all = Vec::new();
            walk(&self.data().join("backups"), "", &|_, _| true, &mut all, &mut Vec::new());
            all.iter().map(|(n, _)| self.read(&format!("backups/{n}"))).collect()
        }
        fn back(&self, id: &str) -> Value {
            ask(&self.data(), &self.root(), id).unwrap();
            go_back(&self.data());
            went(&self.data()).unwrap()
        }
    }

    #[test]
    fn goes_back_to_any_of_three_days() {
        let t = Two::new();
        let one = t.save();
        t.write("workspace/docs/Plan.md", "second, longer");
        t.write("conversations.db", "threads two");
        t.write("workspace/New.md", "new");
        let two = t.save();
        t.write("workspace/docs/Plan.md", "third one, longer still");
        fs::remove_file(t.data().join("workspace/New.md")).unwrap();
        let three = t.save();
        assert_eq!(all(&t.root()).iter().map(|b| b.id.clone()).collect::<Vec<_>>(), [three.id.clone(), two.id.clone(), one.id.clone()]);
        assert_eq!((one.files, two.files, three.files), (2, 3, 2));

        assert_eq!(t.back(&two.id)["files"], 2);
        assert_eq!((t.read("workspace/docs/Plan.md"), t.read("workspace/New.md"), t.read("conversations.db")), ("second, longer".into(), "new".into(), "threads two".into()));
        t.back(&one.id);
        assert_eq!((t.read("workspace/docs/Plan.md"), t.read("conversations.db")), ("first".into(), "threads one".into()));
        // What was made since stays, and what was replaced is kept.
        assert_eq!(t.read("workspace/New.md"), "new");
        assert!(t.kept().contains(&"second, longer".to_owned()));
        t.back(&three.id);
        assert_eq!(t.read("workspace/docs/Plan.md"), "third one, longer still");
        assert!(went(&t.data()).is_none() && !t.data().join(ASKED).exists() && !t.data().join(READY).exists());
    }

    #[test]
    fn copies_only_what_changed() {
        let t = Two::new();
        t.save();
        let two = t.save();
        assert!(!t.root().join(EARLIER).join(&two.id).exists());
        t.write("workspace/docs/Plan.md", "changed");
        let three = t.save();
        let moved = t.root().join(EARLIER).join(&three.id);
        assert!(moved.join("Files/docs/Plan.md").is_file() && !moved.join("Files/docs/Same.md").exists() && !moved.join("Mobius").exists());
    }

    #[test]
    fn leaves_out_passwords_keys_and_ties() {
        let t = Two::new();
        for name in ["workspace/passwords/Home.kdbx", "workspace/docs/Old.kdbx", "workspace/code/app/node_modules/x.js", "test-secrets.json", "server-sync.json", "server-sync/state.json", "mcp-server.json", "history.json", "models/big.gguf"] {
            t.write(name, "not this");
        }
        t.write("mcp.json", r#"{"mcpServers":{"a":{"command":"x","env":{"API_KEY":"sk-1"}},"b":{"url":"https://b","headers":{"Authorization":"Bearer 2"}}}}"#);
        let one = t.save();
        let list = list(&t.root(), &one.id).unwrap();
        assert_eq!(list.all.keys().map(String::as_str).collect::<Vec<_>>(), ["Files/docs/Plan.md", "Files/docs/Same.md", "Mobius/conversations.db", "Mobius/mcp.json", "Mobius/preferences.json"]);
        let servers = fs::read_to_string(t.root().join("Mobius/mcp.json")).unwrap();
        assert!(servers.contains("API_KEY") && !servers.contains("sk-1") && !servers.contains("Bearer"));
        // Going back leaves the keys that are here.
        t.back(&one.id);
        assert!(t.read("mcp.json").contains("sk-1"));
    }

    #[test]
    fn a_backup_cut_off_half_way_spoils_none_before_it() {
        let t = Two::new();
        let one = t.save();
        t.write("workspace/docs/Plan.md", "second");
        t.write("workspace/A.md", "a");
        // The list is written last: a copy whose list never came is one that was cut off.
        let cut = t.save();
        fs::remove_file(t.root().join(LISTS).join(format!("{}.json", cut.id))).unwrap();
        t.write("workspace/docs/Plan.md", "third");
        fs::remove_file(t.data().join("workspace/A.md")).unwrap();
        let three = t.save();
        t.back(&one.id);
        assert_eq!(t.read("workspace/docs/Plan.md"), "first");
        assert!(!t.data().join("workspace/A.md").exists());
        t.back(&three.id);
        assert_eq!(t.read("workspace/docs/Plan.md"), "third");
    }

    #[test]
    fn nothing_changes_when_the_backup_is_not_whole_or_not_there() {
        let t = Two::new();
        let one = t.save();
        t.write("workspace/docs/Plan.md", "mine now");
        ask(&t.data(), &t.root(), &one.id).unwrap();
        let drive = t.dir.path().join("drive");
        fs::rename(&drive, t.dir.path().join("away")).unwrap();
        go_back(&t.data());
        assert!(went(&t.data()).unwrap()["error"].as_str().unwrap().contains("not connected"));
        fs::rename(t.dir.path().join("away"), &drive).unwrap();
        fs::remove_file(t.root().join("Files/docs/Same.md")).unwrap();
        assert!(ask(&t.data(), &t.root(), &one.id).unwrap_err().contains("docs/Same.md"));
        assert_eq!(t.read("workspace/docs/Plan.md"), "mine now");
    }

    #[test]
    fn a_going_back_cut_off_half_way_goes_on() {
        let t = Two::new();
        let one = t.save();
        t.write("workspace/docs/Plan.md", "mine now");
        ask(&t.data(), &t.root(), &one.id).unwrap();
        // All of it was ready and the first file in its place when the power went, and then the drive was taken out.
        let ready = t.data().join(READY);
        fs::create_dir_all(ready.join("Files/docs")).unwrap();
        fs::write(ready.join("Files/docs/Plan.md"), "first").unwrap();
        crate::json(&ready.join(WHOLE), &Whole { about: one, aside: "a before going back".into() }).unwrap();
        // The file it replaced was aside already, and was made again before this start.
        t.write("backups/a before going back/Files/docs/Plan.md", "mine before");
        fs::rename(t.dir.path().join("drive"), t.dir.path().join("away")).unwrap();
        go_back(&t.data());
        assert_eq!(went(&t.data()).unwrap()["files"], 1);
        assert_eq!(t.read("workspace/docs/Plan.md"), "first");
        let kept = t.kept();
        assert!(kept.contains(&"mine before".to_owned()) && kept.contains(&"mine now".to_owned()), "{kept:?}");
    }

    #[test]
    fn going_back_twice_to_the_same_one_keeps_what_was_there_each_time() {
        let t = Two::new();
        let one = t.save();
        for (plan, threads) in [("mine, once", "threads two"), ("mine, later on", "threads three")] {
            t.write("workspace/docs/Plan.md", plan);
            t.write("conversations.db", threads);
            t.write("conversations.db-wal", &format!("journal of {threads}"));
            t.back(&one.id);
            assert!(!t.data().join("conversations.db-wal").exists(), "the journal of another database stays beside it");
        }
        let kept = t.kept();
        for text in ["mine, once", "threads two", "journal of threads two", "mine, later on", "threads three", "journal of threads three"] {
            assert!(kept.iter().any(|k| k == text), "{text} is not in {kept:?}");
        }
    }

    #[test]
    fn files_of_a_folder_that_cannot_be_read_are_missed_and_not_gone() {
        let t = Two::new();
        t.save();
        // Another program has the folder: here something that is no folder stands in for that.
        let mut missed = Vec::new();
        walk(&t.data().join("preferences.json"), "docs", &|_, _| true, &mut Vec::new(), &mut missed);
        assert_eq!(missed, ["docs"]);
        walk(&t.data().join("nowhere"), "gone", &|_, _| true, &mut Vec::new(), &mut missed);
        assert_eq!(missed, ["docs"]);
    }

    #[test]
    fn a_databases_journal_goes_with_it() {
        let t = Two::new();
        let one = t.save();
        t.write("conversations.db", "threads two");
        t.write("conversations.db-wal", "not for the old one");
        t.back(&one.id);
        assert_eq!(t.read("conversations.db"), "threads one");
        assert!(!t.data().join("conversations.db-wal").exists());
    }

    #[test]
    fn keeps_a_month_of_them() {
        let t = Two::new();
        let mut made = Vec::new();
        for n in 0..KEPT + 3 {
            t.write("workspace/docs/Plan.md", &"x".repeat(n + 1));
            made.push(t.save().id);
        }
        assert_eq!(all(&t.root()).len(), KEPT);
        t.back(&made[3]);
        assert_eq!(t.read("workspace/docs/Plan.md"), "xxxx");
        assert_eq!(earlier(&t.root()).len(), KEPT - 1);
    }

    #[test]
    fn refuses_to_keep_it_in_the_data_folder_and_finds_it_by_hand() {
        let t = Two::new();
        assert!(save(&t.data(), &root(&t.data().join("workspace"), "x"), "1", &|_, _| Ok(())).is_err());
        t.save();
        let drive = t.dir.path().join("drive");
        for chosen in [drive.clone(), drive.join(FOLDER), t.root()] {
            assert_eq!(roots(&chosen), [t.root()]);
        }
        assert!(roots(t.dir.path()).is_empty());
    }
}
