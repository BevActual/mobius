//! Local history in Code: each saved version of a project's file, kept for a while on this computer (in
//! `<data>/code-history/<project>/<file>/<ms>.txt`), so a file can be taken back to how it was at any save, with or
//! without git or Mobius's checkpoints. The version a file had before its first save here is kept too.

use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// Versions kept per file, newest first; older ones go.
const KEEP: usize = 50;
/// Versions older than this go, however few there are.
const DAYS: u64 = 30;
/// Files bigger than this are not kept.
const MAX: usize = 2 * 1024 * 1024;

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

/// A file's folder in the history: its path with each character a folder name can't hold written as `%xx`.
fn folder(root: &Path, project: &str, path: &str) -> PathBuf {
    let enc = |s: &str| s.chars().map(|c| if c.is_ascii_alphanumeric() || "-_".contains(c) { c.to_string() } else { format!("%{:02x}", u32::from(c)) }).collect::<String>();
    root.join(enc(project)).join(enc(path))
}

/// The times (ms) of a file's versions, newest first.
fn times(dir: &Path) -> Vec<u64> {
    let mut out: Vec<u64> = std::fs::read_dir(dir).map(|list| list.flatten().filter_map(|e| e.file_name().to_str()?.strip_suffix(".txt")?.parse().ok()).collect()).unwrap_or_default();
    out.sort_unstable_by(|a, b| b.cmp(a));
    out
}

/// Keeps `text` as the file's version at `when`, unless it is the same as the newest; then drops what is past keeping.
pub fn keep(root: &Path, project: &str, path: &str, text: &str, when: u64) -> Result<(), String> {
    if text.len() > MAX {
        return Ok(());
    }
    let dir = folder(root, project, path);
    let have = times(&dir);
    if let Some(newest) = have.first()
        && std::fs::read_to_string(dir.join(format!("{newest}.txt"))).is_ok_and(|t| t == text)
    {
        return Ok(());
    }
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut at = when;
    while have.contains(&at) {
        at += 1;
    }
    mobius_save::whole(dir.join(format!("{at}.txt")), text).map_err(|e| e.to_string())?;
    let cutoff = now_ms().saturating_sub(DAYS * 86_400_000);
    for (i, t) in times(&dir).into_iter().enumerate() {
        if i >= KEEP || (t < cutoff && i > 0) {
            let _ = std::fs::remove_file(dir.join(format!("{t}.txt")));
        }
    }
    Ok(())
}

/// Before a save: when the file has no history yet, what it holds now is kept first (as of when it was last changed),
/// so its first save here can be taken back too.
pub fn before_save(root: &Path, project: &str, path: &str, file: &Path) {
    if !times(&folder(root, project, path)).is_empty() {
        return;
    }
    if let Ok(text) = std::fs::read_to_string(file) {
        let when = std::fs::metadata(file).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or_else(now_ms, |d| u64::try_from(d.as_millis()).unwrap_or(0));
        let _ = keep(root, project, path, &text, when);
    }
}

/// After a save: the file as saved.
pub fn after_save(root: &Path, project: &str, path: &str, file: &Path) {
    if let Ok(text) = std::fs::read_to_string(file) {
        let _ = keep(root, project, path, &text, now_ms());
    }
}

/// A file's versions, newest first: when each was saved, and its size in bytes.
pub fn list(root: &Path, project: &str, path: &str) -> Value {
    let dir = folder(root, project, path);
    let versions: Vec<Value> = times(&dir).into_iter().map(|t| json!({ "when": t, "size": std::fs::metadata(dir.join(format!("{t}.txt"))).map_or(0, |m| m.len()) })).collect();
    json!({ "ok": true, "versions": versions })
}

/// One version's text.
pub fn read(root: &Path, project: &str, path: &str, when: u64) -> Result<Value, String> {
    std::fs::read_to_string(folder(root, project, path).join(format!("{when}.txt"))).map(|text| json!({ "ok": true, "text": text })).map_err(|_| "that version is no longer kept".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_are_kept_newest_first_without_repeats_and_the_first_version_too() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("history");
        let file = dir.path().join("a.ts");
        std::fs::write(&file, "one").unwrap();
        before_save(&root, "app", "src/a.ts", &file);
        std::fs::write(&file, "two").unwrap();
        after_save(&root, "app", "src/a.ts", &file);
        after_save(&root, "app", "src/a.ts", &file); // The same again: not a new version.
        before_save(&root, "app", "src/a.ts", &file); // Has history: nothing kept.
        let v = list(&root, "app", "src/a.ts");
        let versions = v["versions"].as_array().unwrap();
        assert_eq!(versions.len(), 2);
        let texts: Vec<String> = versions.iter().map(|x| read(&root, "app", "src/a.ts", x["when"].as_u64().unwrap()).unwrap()["text"].as_str().unwrap().to_owned()).collect();
        assert_eq!(texts, ["two", "one"]);
        assert!(list(&root, "app", "src/b.ts")["versions"].as_array().unwrap().is_empty());
        for i in 0..60 {
            keep(&root, "app", "x", &format!("v{i}"), now_ms() + i).unwrap();
        }
        assert_eq!(list(&root, "app", "x")["versions"].as_array().unwrap().len(), KEEP);
    }
}
