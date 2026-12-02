//! Finding plug-ins: the standard folders, the `.clap` and `.vst3` files in them, and what each file holds. Each file is read by
//! `mobius-plugins scan` in a short-lived process of its own, so a broken file is named and skipped rather than
//! taking Mobius down, and the answer is kept by path and modified time so a file is read again only once it changes.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, UNIX_EPOCH};

/// One plug-in in a file.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Found {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub vendor: String,
    #[serde(default)]
    pub version: String,
    /// CLAP's feature words: "instrument", "audio-effect", "note-effect", "stereo" and so on. A VST3 plug-in's
    /// subcategories ("Fx|Delay", "Instrument|Synth") are given in the same words.
    #[serde(default)]
    pub features: Vec<String>,
}

/// One file, as last scanned.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Scanned {
    pub path: PathBuf,
    /// Seconds since 1970 when it was last modified, so a changed file is read again.
    pub modified: u64,
    #[serde(default)]
    pub plugins: Vec<Found>,
    /// Why the file couldn't be read; it is skipped until it changes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// The folders plug-ins are installed in on this system: CLAP's (the CLAP spec's list, and `CLAP_PATH`) and VST3's
/// (Steinberg's "Plug-in Locations", and `VST3_PATH`).
pub fn standard_folders() -> Vec<PathBuf> {
    let mut folders = Vec::new();
    for var in ["CLAP_PATH", "VST3_PATH"] {
        if let Some(paths) = std::env::var_os(var) {
            folders.extend(std::env::split_paths(&paths));
        }
    }
    let env = |name: &str| std::env::var_os(name).map(PathBuf::from);
    for kind in ["CLAP", "VST3"] {
        if cfg!(windows) {
            folders.extend(env("COMMONPROGRAMFILES").map(|p| p.join(kind)));
            folders.extend(env("LOCALAPPDATA").map(|p| p.join("Programs").join("Common").join(kind)));
        } else if cfg!(target_os = "macos") {
            folders.push(PathBuf::from(format!("/Library/Audio/Plug-Ins/{kind}")));
            folders.extend(env("HOME").map(|p| p.join(format!("Library/Audio/Plug-Ins/{kind}"))));
        } else {
            let lower = kind.to_lowercase();
            folders.extend(env("HOME").map(|p| p.join(format!(".{lower}"))));
            folders.push(PathBuf::from(format!("/usr/lib/{lower}")));
            if kind == "VST3" {
                folders.push(PathBuf::from("/usr/local/lib/vst3"));
            }
        }
    }
    folders
}

/// Whether `path` is a VST3 plug-in (a `.vst3` bundle folder, or a single `.vst3` file as older ones are).
pub fn is_vst3(path: &Path) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case("vst3"))
}

/// Every `.clap` and `.vst3` in `folder` and below (a file, or a bundle folder that is not looked inside), sorted.
pub fn bundles_in(folder: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut stack = vec![(folder.to_path_buf(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            let is_plugin = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("clap")) || is_vst3(&path);
            if is_plugin {
                found.push(path);
            } else if depth < 8 && entry.file_type().is_ok_and(|t| t.is_dir()) {
                stack.push((path, depth + 1));
            }
        }
    }
    found.sort();
    found
}

fn modified(path: &Path) -> u64 {
    newest(path, 3)
}

/// The latest modified time of `path` and, for a bundle folder, of what is inside it (a few levels down), because
/// updating a plug-in replaces its library without touching the bundle folder itself.
fn newest(path: &Path, depth: u32) -> u64 {
    let own = std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs());
    if depth == 0 || !path.is_dir() {
        return own;
    }
    std::fs::read_dir(path)
        .map(|entries| entries.flatten().map(|e| newest(&e.path(), depth - 1)).fold(own, u64::max))
        .unwrap_or(own)
}

/// Reads one file with `program scan <file>`, giving up after `wait`.
pub fn scan_file(program: &Path, file: &Path, wait: Duration) -> Result<Vec<Found>, String> {
    let mut child = Command::new(program)
        .arg("scan")
        .arg(file)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Couldn't start {}: {e}", program.display()))?;
    let Some(mut stdout) = child.stdout.take() else {
        let _ = child.kill();
        return Err("The scan has no output.".into());
    };
    let reader = std::thread::spawn(move || {
        let mut text = String::new();
        let _ = std::io::Read::read_to_string(&mut stdout, &mut text);
        text
    });
    let until = Instant::now() + wait;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < until => std::thread::sleep(Duration::from_millis(10)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Reading it took too long.".into());
            }
        }
    };
    let text = reader.join().unwrap_or_default();
    if !status.success() {
        return Err("It crashed while being read.".into());
    }
    #[derive(Deserialize)]
    struct Answer {
        ok: bool,
        #[serde(default)]
        message: Option<String>,
        #[serde(default)]
        plugins: Vec<Found>,
    }
    let kind = if is_vst3(file) { "a VST3" } else { "a CLAP" };
    let answer: Answer = serde_json::from_str(text.trim()).map_err(|_| format!("It isn't {kind} plug-in."))?;
    if answer.ok { Ok(answer.plugins) } else { Err(answer.message.unwrap_or_else(|| format!("It isn't {kind} plug-in."))) }
}

/// Scans every file in `folders`, reusing `cache` for files that haven't changed. Returns the new cache, in path
/// order, which is also the list to show (files with an error are skipped there and named under Plug-ins).
pub fn scan_all(program: &Path, folders: &[PathBuf], cache: &[Scanned], wait: Duration) -> Vec<Scanned> {
    let mut files: Vec<PathBuf> = folders.iter().flat_map(|f| bundles_in(f)).collect();
    files.sort();
    files.dedup();
    files
        .into_iter()
        .map(|path| {
            let modified = modified(&path);
            if let Some(known) = cache.iter().find(|s| s.path == path && s.modified == modified) {
                return known.clone();
            }
            match scan_file(program, &path, wait) {
                Ok(plugins) => Scanned { path, modified, plugins, error: None },
                Err(error) => Scanned { path, modified, plugins: Vec::new(), error: Some(error) },
            }
        })
        .collect()
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn clap_files_are_found_in_subfolders_and_others_are_not() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("Maker")).unwrap();
        std::fs::write(dir.path().join("Maker").join("Synth.clap"), b"").unwrap();
        std::fs::write(dir.path().join("Gain.CLAP"), b"").unwrap();
        std::fs::write(dir.path().join("readme.txt"), b"").unwrap();
        let found = bundles_in(dir.path());
        assert_eq!(found.len(), 2);
        assert!(found.iter().all(|p| p.extension().unwrap().eq_ignore_ascii_case("clap")));
    }

    #[test]
    fn vst3_bundles_are_found_whole_and_not_looked_inside() {
        let dir = tempfile::tempdir().unwrap();
        let bundle = dir.path().join("Maker").join("Delay.vst3");
        std::fs::create_dir_all(bundle.join("Contents").join("x86_64-win")).unwrap();
        std::fs::write(bundle.join("Contents").join("x86_64-win").join("Delay.vst3"), b"").unwrap();
        std::fs::write(dir.path().join("Old.vst3"), b"").unwrap();
        let found = bundles_in(dir.path());
        assert_eq!(found, vec![bundle, dir.path().join("Old.vst3")].into_iter().collect::<std::collections::BTreeSet<_>>().into_iter().collect::<Vec<_>>());
        assert!(is_vst3(&found[0]));
    }

    #[test]
    fn a_bundle_counts_as_changed_when_its_library_does() {
        let dir = tempfile::tempdir().unwrap();
        let bundle = dir.path().join("Delay.vst3");
        let inner = bundle.join("Contents").join("x86_64-linux");
        std::fs::create_dir_all(&inner).unwrap();
        let lib = inner.join("Delay.so");
        std::fs::write(&lib, b"").unwrap();
        let later = std::time::SystemTime::now() + Duration::from_secs(3600);
        std::fs::File::options().write(true).open(&lib).unwrap().set_modified(later).unwrap();
        let secs = later.duration_since(UNIX_EPOCH).unwrap().as_secs();
        assert_eq!(modified(&bundle), secs, "the library's time, not the folder's");
    }

    #[test]
    fn an_unchanged_file_is_not_scanned_again() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("Gain.clap");
        std::fs::write(&file, b"").unwrap();
        let cached = Scanned {
            path: file.clone(),
            modified: modified(&file),
            plugins: vec![Found { id: "a.b".into(), name: "Gain".into(), vendor: String::new(), version: String::new(), features: vec![] }],
            error: None,
        };
        // The program doesn't exist, so a fresh scan would fail: the cached answer must be used.
        let result = scan_all(Path::new("/nowhere/mobius-plugins"), &[dir.path().to_path_buf()], std::slice::from_ref(&cached), Duration::from_secs(1));
        assert_eq!(result, vec![cached]);
    }

    #[test]
    fn a_file_that_cannot_be_scanned_is_named_and_kept_with_its_reason() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("Broken.clap"), b"").unwrap();
        let result = scan_all(Path::new("/nowhere/mobius-plugins"), &[dir.path().to_path_buf()], &[], Duration::from_secs(1));
        assert_eq!(result.len(), 1);
        assert!(result[0].error.is_some());
    }
}
