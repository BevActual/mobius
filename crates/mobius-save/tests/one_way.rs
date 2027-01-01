//! Mobius writes files through mobius-save alone (docs/developers/saving.md). A new `fs::write` or `File::create` in
//! what ships fails here, unless its file is on the list below with why half a file does no harm there.
#![allow(clippy::unwrap_used)]
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

/// Files that write past mobius-save, how often, and why that is safe. A count may only go down.
const ALLOWED: &[(&str, usize, &str)] = &[
    ("mobius-audio/src/meeting.rs", 1, "a piece of sound for the listening program, thrown away after"),
    ("mobius-claude/src/copilot.rs", 1, "a temporary file for one answer"),
    ("mobius-claude/src/provider.rs", 1, "temporary files for one answer"),
    ("mobius-browser/src/ad_block.rs", 1, "a list that is downloaded again"),
    ("mobius-host/src/open_elsewhere.rs", 3, "a note to the Mobius that is already open"),
    ("mobius-code/src/code_git.rs", 1, "a temporary file for git"),
    ("mobius-host/src/apps/files/drives.rs", 1, "a download, checked and then given its name"),
    ("mobius-host/src/apps/files/s3.rs", 1, "a download, checked and then given its name"),
    ("mobius-host/src/apps/media/media_lib.rs", 1, "a download, given its name once it is whole"),
    ("mobius-host/src/apps/messages/homeserver.rs", 3, "a program that is downloaded, and its log"),
    ("mobius-host/src/apps/music/change_voice.rs", 1, "sound for the voice program, thrown away after"),
    ("mobius-host/src/apps/music/sing.rs", 2, "what the singing program reads, thrown away after"),
    ("mobius-host/src/apps/music/singer.rs", 2, "what the singing program reads, thrown away after"),
    ("mobius-host/src/apps/music/stems.rs", 1, "sound for the stems program, thrown away after"),
    ("mobius-center/src/sound/sound_local.rs", 5, "downloads, a log, and what the sound programs read"),
    ("mobius-center/src/sound/voice_local.rs", 5, "downloads, a log, and what the voice program reads"),
    ("mobius-occt/src/lib.rs", 1, "a temporary file for the shape engine"),
    ("mobius-runtime/src/engine.rs", 3, "an engine that is downloaded and checked"),
    ("mobius-runtime/src/server.rs", 1, "which program is running, for the next start to end"),
    ("mobius-server/src/builtin.rs", 3, "programs that are downloaded, and settings written at each start"),
    ("mobius-shell/src/cef_engine.rs", 1, "an empty file that asks for the cache to go at the next start"),
    ("mobius-shell/src/chromium_start.rs", 1, "how often starting failed; none is as good"),
    ("mobius-shell/src/gpu_watch.rs", 1, "a mark while the graphics start; none is as good"),
    ("mobius-shell/src/hang_watch.rs", 1, "a report for finding a fault"),
    ("mobius-shell/src/update_feed.rs", 1, "an update that is downloaded, checked, and thrown away when it is not whole"),
    ("mobius-sync/src/round.rs", 2, "a synced file written aside, put on the disk and then given its name"),
    ("mobius-workspace/src/checkpoints.rs", 5, "git's own folder, whose files it writes aside or can do without"),
    ("mobius-workspace/src/files.rs", 2, "an archive given its name once it is whole, and one being unpacked"),
    ("mobius-workspace/src/webm.rs", 1, "a film given its name once it is whole"),
];

/// The crate the rule is about, programs that are built on their own, and the tool that signs a release as it is made.
const OUTSIDE: [&str; 5] = ["mobius-save", "mobius-play", "mobius-plugins", "mobius-voice", "mobius-sign"];

fn rust_files(folder: &Path, out: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if path.is_dir() {
            if !["tests", "testdata", "examples", "target"].contains(&&*name) {
                rust_files(&path, out);
            }
        } else if name.ends_with(".rs") && name != "tests.rs" && !name.ends_with("_tests.rs") && !name.starts_with("fake_") {
            out.push(path);
        }
    }
}

/// How often a file writes on its own in what ships: its tests, at its end, are left out.
fn writes(text: &str) -> usize {
    let mut n = 0;
    let mut lines = text.lines().peekable();
    while let Some(line) = lines.next() {
        // A module of tests closes at the same depth it opened.
        if line.trim().starts_with("#[cfg(") && line.contains("test") {
            while lines.peek().is_some_and(|l| l.trim_start().starts_with("#[")) {
                lines.next();
            }
            if let Some(opens) = lines.next_if(|l| l.trim_start().starts_with("mod ") && l.trim_end().ends_with('{')) {
                let close = format!("{}}}", &opens[..opens.len() - opens.trim_start().len()]);
                for inner in lines.by_ref() {
                    if inner == close {
                        break;
                    }
                }
            }
            continue;
        }
        if !line.trim_start().starts_with("//") {
            n += line.matches("fs::write(").count() + line.matches("File::create(").count();
        }
    }
    n
}

#[test]
fn nothing_new_writes_files_its_own_way() {
    let crates = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
    let mut found = BTreeMap::new();
    for each in fs::read_dir(crates).unwrap().flatten().filter(|e| !OUTSIDE.contains(&&*e.file_name().to_string_lossy())) {
        let mut files = Vec::new();
        rust_files(&each.path().join("src"), &mut files);
        for file in files {
            let n = writes(&fs::read_to_string(&file).unwrap());
            if n > 0 {
                found.insert(file.strip_prefix(crates).unwrap().to_string_lossy().replace('\\', "/"), n);
            }
        }
    }
    let mut wrong = Vec::new();
    for (file, n) in &found {
        let allowed = ALLOWED.iter().find(|(f, _, _)| f == file).map_or(0, |a| a.1);
        if *n > allowed {
            wrong.push(format!("{file} writes {n} files its own way, {allowed} allowed: use mobius_save::whole, with or json"));
        } else if *n < allowed {
            wrong.push(format!("{file} writes {n} now: lower its count in this list from {allowed}"));
        }
    }
    wrong.extend(ALLOWED.iter().filter(|(f, _, _)| !found.contains_key(*f)).map(|(f, _, _)| format!("{f} writes nothing its own way now: take it off this list")));
    assert!(wrong.is_empty(), "\n{}", wrong.join("\n"));
}

#[test]
fn tests_are_not_counted_and_what_follows_them_is() {
    assert_eq!(writes("fn a() { std::fs::write(x, y); }\n#[cfg(test)]\n#[allow(x)]\nmod tests {\n    fn b() { fs::write(x, y); }\n}\nfn c() { File::create(x); }\n// fs::write(x)\n"), 2);
}
