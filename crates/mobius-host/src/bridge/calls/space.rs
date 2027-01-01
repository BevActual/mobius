//! What takes space (Settings, Storage and backup): how much of the disk Mobius uses, for what, and the largest files the
//! person can do something about. Counted when the page is open, never in the background.
use super::super::*;
use std::collections::BTreeMap;

/// How many of the largest files are named in each group.
const LARGEST: usize = 20;

/// Recordings, music and films: what a person makes or brings in that grows quickly.
const MEDIA: [&str; 14] = ["mp4", "webm", "mov", "mkv", "m4v", "avi", "wav", "flac", "mp3", "m4a", "ogg", "opus", "aac", "aiff"];

#[derive(Default)]
struct Group {
    bytes: u64,
    largest: Vec<(u64, String)>,
}

impl Group {
    fn add(&mut self, bytes: u64, name: impl FnOnce() -> String) {
        self.bytes += bytes;
        if self.largest.len() == LARGEST && self.largest.last().is_some_and(|(least, _)| bytes <= *least) {
            return;
        }
        let at = self.largest.partition_point(|(b, _)| *b >= bytes);
        self.largest.insert(at, (bytes, name()));
        self.largest.truncate(LARGEST);
    }
}

/// The group of a file in the data folder, by its path there.
fn group_of(relative: &Path) -> &'static str {
    let mut parts = relative.iter().filter_map(|p| p.to_str());
    match parts.next().unwrap_or_default() {
        "models" | "engine" | "sound" | "pictures" | "voice" | "studio-voice" | "listening" | "models-made" => "models",
        "chromium" | "webview" => "web",
        "workspace" if parts.next() == Some(".trash") => "trash",
        "workspace" => {
            let kind = relative.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase();
            if MEDIA.contains(&kind.as_str()) { "media" } else { "files" }
        }
        _ => "other",
    }
}

/// Every file under `folder`, not past a link: what a link leads to is not Mobius's. What cannot be read is left out.
fn each_file(folder: &Path, skip: &Path, each: &mut impl FnMut(&Path, u64)) {
    let Ok(read) = std::fs::read_dir(folder) else { return };
    for entry in read.flatten() {
        let Ok(kind) = entry.file_type() else { continue };
        let path = entry.path();
        if kind.is_dir() {
            if path != skip {
                each_file(&path, skip, each);
            }
        } else if kind.is_file()
            && let Ok(about) = entry.metadata()
        {
            each(&path, about.len());
        }
    }
}

/// The folder every profile shares: the models and what runs them are there.
fn shared_folder(data_dir: &Path) -> &Path {
    match data_dir.parent() {
        Some(up) if up.file_name().is_some_and(|n| n == "profiles") => up.parent().unwrap_or(data_dir),
        _ => data_dir,
    }
}

fn count(data_dir: &Path) -> Value {
    let mut groups: BTreeMap<&'static str, Group> = ["models", "files", "media", "web", "trash", "other"].into_iter().map(|g| (g, Group::default())).collect();
    let shared = shared_folder(data_dir);
    // The other profiles are counted in their own Settings.
    each_file(data_dir, &shared.join("profiles"), &mut |path, bytes| {
        let inside = path.strip_prefix(data_dir).unwrap_or(path);
        let named = || inside.strip_prefix("workspace").unwrap_or(inside).to_string_lossy().replace('\\', "/");
        groups.entry(group_of(inside)).or_default().add(bytes, named);
    });
    if shared != data_dir {
        for folder in ["models", "engine"] {
            each_file(&shared.join(folder), Path::new(""), &mut |_, bytes| groups.entry("models").or_default().add(bytes, String::new));
        }
    }
    let used: u64 = groups.values().map(|g| g.bytes).sum();
    let size = |g: &str| groups[g].bytes;
    let largest = |g: &str| groups[g].largest.iter().map(|(bytes, path)| json!({ "path": path, "bytes": bytes })).collect::<Vec<_>>();
    json!({
        "used": used, "free": mobius_runtime::download::free_space(data_dir),
        "models": size("models"), "files": size("files"), "media": size("media"), "web": size("web"), "trash": size("trash"), "other": size("other"),
        "largestFiles": largest("files"), "largestMedia": largest("media"),
    })
}

impl Bridge {
    pub(in crate::bridge) fn space_calls(&self, method: &str) -> Out {
        match method {
            "look" => Ok(count(&self.data_dir)),
            _ => not_listed("taken", method),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(root: &Path, at: &str, bytes: usize) {
        let path = root.join(at);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, vec![0_u8; bytes]).unwrap();
    }

    #[test]
    fn what_takes_space_is_told_by_what_it_is() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        put(root, "models/small.gguf", 500);
        put(root, "workspace/docs/Plan.md", 20);
        put(root, "workspace/sheets/Budget.xlsx", 70);
        put(root, "workspace/recordings/Talk.WAV", 300);
        put(root, "workspace/.trash/1-Old.mp4", 40);
        put(root, "chromium/Default/Cache/f_1", 90);
        put(root, "conversations.db", 10);
        put(root, "profiles/work/workspace/Big.md", 9_000);
        let c = count(root);
        for (group, bytes) in [("models", 500), ("files", 90), ("media", 300), ("trash", 40), ("web", 90), ("other", 10), ("used", 1_030)] {
            assert_eq!(c[group], bytes, "{group}");
        }
        assert_eq!(c["largestFiles"], json!([{ "path": "sheets/Budget.xlsx", "bytes": 70 }, { "path": "docs/Plan.md", "bytes": 20 }]));
        assert_eq!(c["largestMedia"][0]["path"], "recordings/Talk.WAV");
        // Another profile: its own files, and the models all of them share.
        let work = count(&root.join("profiles/work"));
        assert_eq!((&work["models"], &work["files"], &work["used"]), (&json!(500), &json!(9_000), &json!(9_500)));
    }

    #[test]
    fn only_the_largest_are_named_largest_first() {
        let mut g = Group::default();
        for n in 1..=50_u64 {
            g.add(n * 7 % 51, || n.to_string());
        }
        let sizes: Vec<u64> = g.largest.iter().map(|(b, _)| *b).collect();
        assert_eq!(sizes, (31..=50).rev().collect::<Vec<u64>>());
    }
}
