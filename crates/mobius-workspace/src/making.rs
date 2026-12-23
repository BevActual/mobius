//! The making of (docs/guide/the-making-of.md): how a project's files grew, from what Mobius already keeps of them,
//! which is the versions an app keeps while the person types and the checkpoints around what Mobius changes. Only read.
use std::fs;
use std::path::Path;

use serde_json::{Value, json};

use crate::checkpoints::{Checkpoints, is_inner_path};
use crate::notes::{VERSIONS, is_locked};

/// The most files in one film, points kept of each, and bytes of one file.
const MOST_FILES: usize = 40;
const MOST_STEPS: usize = 24;
const BIGGEST: usize = 1024 * 1024;
const KINDS: &[&str] = &["md", "csv", "json"];

/// Each file with its text at every point kept, oldest first and as it is now last.
pub fn growth(workspace: &Path, checkpoints: &Checkpoints, paths: &[String]) -> Value {
    let mut files: Vec<(&String, u64, String)> = Vec::new();
    for path in paths.iter().filter(|p| is_inner_path(p) && KINDS.iter().any(|k| p.ends_with(&format!(".{k}")))) {
        let file = workspace.join(path);
        // Never through a link out of the workspace.
        let inside = fs::canonicalize(&file).ok().zip(fs::canonicalize(workspace).ok()).is_some_and(|(f, w)| f.starts_with(w));
        let Some(meta) = fs::metadata(&file).ok().filter(|m| inside && m.is_file() && m.len() <= BIGGEST as u64) else { continue };
        let Ok(now) = fs::read_to_string(&file) else { continue };
        // The words of a locked note stay locked, those from before it was locked too.
        if files.len() < MOST_FILES && !is_locked(&now) && !files.iter().any(|(p, ..)| *p == path) {
            files.push((path, meta.modified().map_or(0, ms), now));
        }
    }
    let wanted: Vec<String> = files.iter().map(|(p, ..)| (*p).clone()).collect();
    // Without git there are still the versions kept by the apps.
    let saved = checkpoints.growth(workspace, &wanted, BIGGEST).unwrap_or_default();
    json!(files.into_iter().map(|(path, modified, now)| {
        let mut steps: Vec<(u64, String)> = saved.iter().filter(|(p, ..)| p == path).map(|(_, when, text)| (when * 1000, text.clone())).collect();
        steps.extend(kept(workspace, path));
        steps.sort_by_key(|(when, _)| *when);
        steps.retain(|(when, text)| *when <= modified && !is_locked(text));
        steps.push((modified, now));
        steps.dedup_by(|next, before| next.1 == before.1);
        json!({ "path": path, "steps": thinned(steps).into_iter().map(|(when, text)| json!({ "whenMs": when, "content": text })).collect::<Vec<_>>() })
    }).collect::<Vec<_>>())
}

fn ms(when: std::time::SystemTime) -> u64 {
    when.duration_since(std::time::UNIX_EPOCH).map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

/// The versions its app kept: `docs/.versions/Work/Plan/<ms>.md` for `docs/Work/Plan.md`.
fn kept(workspace: &Path, path: &str) -> Vec<(u64, String)> {
    let Some((folder, inside)) = path.split_once('/') else { return Vec::new() };
    let Some((page, kind)) = inside.rsplit_once('.') else { return Vec::new() };
    fs::read_dir(workspace.join(folder).join(VERSIONS).join(page))
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter(|e| e.metadata().is_ok_and(|m| m.is_file() && m.len() <= BIGGEST as u64))
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            Some((name.strip_suffix(kind)?.strip_suffix('.')?.parse().ok()?, fs::read_to_string(e.path()).ok()?))
        })
        .collect()
}

/// The first, the last, and what is spread evenly between them.
fn thinned(steps: Vec<(u64, String)>) -> Vec<(u64, String)> {
    let n = steps.len();
    if n <= MOST_STEPS {
        return steps;
    }
    let keep: std::collections::BTreeSet<usize> = (0..MOST_STEPS).map(|i| i * (n - 1) / (MOST_STEPS - 1)).collect();
    steps.into_iter().enumerate().filter(|(i, _)| keep.contains(i)).map(|(_, s)| s).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn texts(v: &Value, i: usize) -> Vec<String> {
        v[i]["steps"].as_array().unwrap().iter().map(|s| s["content"].as_str().unwrap().to_owned()).collect()
    }

    #[test]
    fn a_file_grows_through_its_kept_versions_and_its_checkpoints() {
        let dir = tempfile::tempdir().unwrap();
        let work = dir.path().join("work");
        let put = |p: &str, t: &str| { let f = work.join(p); fs::create_dir_all(f.parent().unwrap()).unwrap(); fs::write(f, t).unwrap(); };
        put("docs/P2/Brief [a].md", "# Brief\n");
        put("sheets/Budget/Costs.csv", "Item,Cost\n");
        put("docs/.versions/P2/Brief [a]/1000.md", "# Br");
        let points = Checkpoints::new(dir.path().join("store"));
        points.snapshot(&work, "one").unwrap();
        put("docs/P2/Brief [a].md", "# Brief\n\nSix packs, café.\n");
        points.snapshot(&work, "two").unwrap();
        put("docs/P2/Brief [a].md", "# Brief\n\nEight packs, café.\n");
        put("sheets/Budget/Costs.csv", "Item,Cost\nPacks,9000\n");
        let paths = ["docs/P2/Brief [a].md", "sheets/Budget/Costs.csv", "../store/HEAD", "docs/gone.md", "photos/a.png"].map(str::to_owned);
        let got = growth(&work, &points, &paths);
        assert_eq!(got.as_array().unwrap().len(), 2);
        assert_eq!(texts(&got, 0), ["# Br", "# Brief\n", "# Brief\n\nSix packs, café.\n", "# Brief\n\nEight packs, café.\n"]);
        assert_eq!(texts(&got, 1), ["Item,Cost\n", "Item,Cost\nPacks,9000\n"]);
    }

    #[test]
    fn a_locked_note_is_left_out_with_all_it_was() {
        let dir = tempfile::tempdir().unwrap();
        let work = dir.path().join("work");
        fs::create_dir_all(work.join("notes/.versions/P2/Secret")).unwrap();
        fs::create_dir_all(work.join("notes/P2")).unwrap();
        fs::write(work.join("notes/P2/Secret.md"), "# Secret\n<!-- mobius-locked: abc -->\n").unwrap();
        fs::write(work.join("notes/.versions/P2/Secret/1000.md"), "the words").unwrap();
        assert_eq!(growth(&work, &Checkpoints::new(dir.path().join("store")), &["notes/P2/Secret.md".into()]), json!([]));
    }

    #[test]
    fn a_long_history_keeps_its_first_and_last() {
        let all: Vec<(u64, String)> = (0..100).map(|n| (n, n.to_string())).collect();
        let some = thinned(all);
        assert_eq!((some.len(), some[0].0, some.last().unwrap().0), (MOST_STEPS, 0, 99));
    }
}
