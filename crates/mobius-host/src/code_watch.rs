//! Code projects watched on disk: a file changed by another editor, git or a script is announced, so the Code app
//! shows it (an open file with nothing typed reads again; one with typing says so when saved).
//!
//! Folders a project's tools fill (`.git`, `node_modules`, `target` and the like) are not watched: they change all the
//! time and nobody edits them by hand.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// Folders inside a project whose changes are not announced.
const SKIPPED: &[&str] = &[".git", "node_modules", "target", "dist", "build", ".next", ".turbo", "__pycache__", ".venv", "venv", ".cache"];
/// Changes are gathered for this long and told once: a checkout that touches a thousand files is one announcement.
const GATHER: Duration = Duration::from_millis(300);
/// On Linux each folder is a watch of its own; past this many, the rest are left (the system has a limit for everyone).
const MOST_FOLDERS: usize = 4000;

/// What changed in one project: one file (its path inside the project, `/`-separated), or several (`None`).
pub type Changed = Arc<dyn Fn(&str, Option<&str>) + Send + Sync>;

/// The project and the path inside it of a changed path under `root` (the workspace's `code` folder), unless it is in
/// a skipped folder, hidden at the project's top, or the project folder itself.
pub fn change_in(root: &Path, path: &Path) -> Option<(String, String)> {
    let rest = path.strip_prefix(root).ok()?;
    let parts: Vec<String> = rest.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
    let (project, inner) = parts.split_first()?;
    // A save's temporary copy (`.name.mobius-tmp`, renamed over the file) is not a change of its own.
    if inner.is_empty() || project.starts_with('.') || inner.iter().any(|p| SKIPPED.contains(&p.as_str())) || inner.last().is_some_and(|n| n.ends_with(".mobius-tmp")) {
        return None;
    }
    Some((project.clone(), inner.join("/")))
}

/// Like [`change_in`] for a linked project: `root` is the project's own folder, named `project`.
pub fn change_in_project(root: &Path, project: &str, path: &Path) -> Option<(String, String)> {
    let rest = path.strip_prefix(root).ok()?;
    let inner: Vec<String> = rest.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
    if inner.is_empty() || inner.iter().any(|p| SKIPPED.contains(&p.as_str())) || inner.last().is_some_and(|n| n.ends_with(".mobius-tmp")) {
        return None;
    }
    Some((project.to_owned(), inner.join("/")))
}

/// Gathers what one batch of changes says: each project once, with its file if only one changed.
pub fn gather(changes: impl IntoIterator<Item = (String, String)>) -> BTreeMap<String, Option<String>> {
    let mut by: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    for (project, file) in changes {
        by.entry(project).or_default().insert(file);
    }
    by.into_iter().map(|(p, files)| (p, if files.len() == 1 { files.into_iter().next() } else { None })).collect()
}

/// Folders to watch one by one where the system cannot watch a tree (Linux): the root, and every folder under it but
/// the skipped ones and those `within` turns down.
fn folders(root: &Path, within: &dyn Fn(&Path) -> bool) -> Vec<PathBuf> {
    let mut out = vec![root.to_path_buf()];
    let mut i = 0;
    while i < out.len() && out.len() < MOST_FOLDERS {
        let dir = out[i].clone();
        i += 1;
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if SKIPPED.contains(&name.as_str()) || entry.file_type().map_or(true, |t| !t.is_dir()) || !within(&entry.path()) {
                continue;
            }
            out.push(entry.path());
            if out.len() >= MOST_FOLDERS {
                break;
            }
        }
    }
    out
}

/// Watching, until dropped.
pub struct CodeWatch(#[allow(dead_code)] Arc<std::sync::Mutex<notify::RecommendedWatcher>>);

/// Watches `root` (the workspace's `code` folder) until what it gives is dropped, telling `changed` what changed.
pub fn watch(root: &Path, changed: Changed) -> Option<CodeWatch> {
    watch_at(root, None, changed)
}

/// Watches a linked project's own folder, `root`, telling its changes as `project`'s.
pub fn watch_project(root: &Path, project: &str, changed: Changed) -> Option<CodeWatch> {
    watch_at(root, Some(project.to_owned()), changed)
}

fn watch_at(root: &Path, project: Option<String>, changed: Changed) -> Option<CodeWatch> {
    let root = root.canonicalize().ok()?;
    let top = root.clone();
    let locate = move |path: &Path| match &project {
        Some(name) => change_in_project(&top, name, path),
        None => change_in(&top, path),
    };
    let locate = Arc::new(locate);
    let within = Arc::clone(&locate);
    watch_tree(&root, GATHER, move |dir| within(&dir.join("x")).is_some(), move |paths| {
        // A folder is told of as changed when a file in it is (Windows does): the file is what changed.
        for (project, file) in gather(paths.iter().filter(|p| !p.is_dir()).filter_map(|p| locate(p))) {
            changed(&project, file.as_deref());
        }
    })
}

/// Watches every folder under `root` that `within` takes, until what it gives is dropped, telling `changed` the paths
/// that changed, gathered for `wait` from the first. The system may tell of folders `within` turns down as well.
pub fn watch_tree(root: &Path, wait: Duration, within: impl Fn(&Path) -> bool + Send + 'static, changed: impl Fn(&[PathBuf]) + Send + 'static) -> Option<CodeWatch> {
    use notify::Watcher;
    let root = root.canonicalize().ok()?;
    let (send, receive) = std::sync::mpsc::channel::<(PathBuf, bool)>();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        // Linux also tells of files only opened or read: a page reading its own script is not a change to reload it for.
        if let Some(event) = event.ok().filter(|e| !e.kind.is_access()) {
            let made = matches!(event.kind, notify::EventKind::Create(_) | notify::EventKind::Modify(notify::event::ModifyKind::Name(_)));
            for path in event.paths {
                let _ = send.send((path, made));
            }
        }
    })
    .ok()?;
    let linux = cfg!(target_os = "linux");
    if linux {
        for dir in folders(&root, &within) {
            let _ = watcher.watch(&dir, notify::RecursiveMode::NonRecursive);
        }
    } else {
        watcher.watch(&root, notify::RecursiveMode::Recursive).ok()?;
    }
    // On Linux a folder made later is watched when it appears. The thread only borrows the watcher for that: dropped,
    // it takes its sender with it and the thread ends.
    let watcher = Arc::new(std::sync::Mutex::new(watcher));
    let inner = Arc::downgrade(&watcher);
    let _ = std::thread::Builder::new().name("mobius-code-watch".into()).spawn(move || {
        while let Ok(first) = receive.recv() {
            let mut seen = Vec::new();
            let mut note = |(path, made): (PathBuf, bool)| {
                if linux && made && path.is_dir() && within(&path) {
                    if let Some(w) = inner.upgrade() {
                        if let Ok(mut w) = w.lock() {
                            for dir in folders(&path, &within) {
                                let _ = notify::Watcher::watch(&mut *w, &dir, notify::RecursiveMode::NonRecursive);
                                // What was put in it before the watch began was told by nobody.
                                seen.extend(std::fs::read_dir(&dir).into_iter().flatten().flatten().map(|e| e.path()));
                            }
                        }
                    }
                }
                seen.push(path);
            };
            note(first);
            let until = Instant::now() + wait;
            while let Some(left) = until.checked_duration_since(Instant::now()) {
                match receive.recv_timeout(left) {
                    Ok(next) => note(next),
                    Err(std::sync::mpsc::RecvTimeoutError::Timeout) => break,
                    Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => return,
                }
            }
            changed(&seen);
        }
    });
    Some(CodeWatch(watcher))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    #[test]
    fn a_change_names_its_project_and_file_unless_tools_made_it() {
        let root = Path::new("/w/code");
        assert_eq!(change_in(root, Path::new("/w/code/site/src/app.ts")), Some(("site".into(), "src/app.ts".into())));
        assert_eq!(change_in(root, Path::new("/w/code/site/node_modules/x/index.js")), None);
        assert_eq!(change_in(root, Path::new("/w/code/site/.git/HEAD")), None);
        assert_eq!(change_in(root, Path::new("/w/code/site")), None);
        assert_eq!(change_in(root, Path::new("/w/code/site/src/.app.ts.mobius-tmp")), None);
        assert_eq!(change_in(root, Path::new("/w/other/a.ts")), None);
        let linked = Path::new("/home/me/site");
        assert_eq!(change_in_project(linked, "site", Path::new("/home/me/site/package.json")), Some(("site".into(), "package.json".into())));
        assert_eq!(change_in_project(linked, "site", Path::new("/home/me/site/node_modules/x.js")), None);
        assert_eq!(change_in_project(linked, "site", linked), None);
    }

    #[test]
    fn many_changes_in_a_project_are_told_once() {
        let told = gather([("a".into(), "x.ts".into()), ("a".into(), "x.ts".into()), ("b".into(), "1.rs".into()), ("b".into(), "2.rs".into())]);
        assert_eq!(told.get("a"), Some(&Some("x.ts".to_string())));
        assert_eq!(told.get("b"), Some(&None));
    }

    #[test]
    fn a_file_written_by_another_app_is_told() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("code");
        std::fs::create_dir_all(root.join("site/src")).unwrap();
        std::fs::write(root.join("site/src/app.ts"), "one").unwrap();
        let heard = Arc::new(Mutex::new(Vec::<(String, Option<String>)>::new()));
        let into = Arc::clone(&heard);
        let watcher = watch(&root, Arc::new(move |p: &str, f: Option<&str>| into.lock().unwrap().push((p.to_owned(), f.map(str::to_owned)))));
        assert!(watcher.is_some());
        std::thread::sleep(Duration::from_millis(100));
        std::fs::write(root.join("site/src/app.ts"), "two").unwrap();
        std::fs::create_dir_all(root.join("site/node_modules/x")).unwrap();
        std::fs::write(root.join("site/node_modules/x/i.js"), "skip").unwrap();
        let until = Instant::now() + Duration::from_secs(5);
        while heard.lock().unwrap().is_empty() && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(50));
        }
        std::thread::sleep(Duration::from_millis(500));
        let heard = heard.lock().unwrap().clone();
        assert!(heard.contains(&("site".to_owned(), Some("src/app.ts".to_owned()))), "{heard:?}");
        assert!(heard.iter().all(|(_, f)| f.as_deref() != Some("node_modules/x/i.js")), "{heard:?}");
    }

    #[test]
    fn a_file_only_read_is_not_told() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("code");
        std::fs::create_dir_all(root.join("site")).unwrap();
        std::fs::write(root.join("site/app.js"), "one").unwrap();
        let heard = Arc::new(Mutex::new(0));
        let into = Arc::clone(&heard);
        let _watcher = watch(&root, Arc::new(move |_: &str, _: Option<&str>| *into.lock().unwrap() += 1)).unwrap();
        // What macOS still tells of the write above is not what is asked here.
        std::thread::sleep(Duration::from_millis(1200));
        *heard.lock().unwrap() = 0;
        assert_eq!(std::fs::read_to_string(root.join("site/app.js")).unwrap(), "one");
        std::thread::sleep(Duration::from_millis(800));
        assert_eq!(*heard.lock().unwrap(), 0);
    }
}
