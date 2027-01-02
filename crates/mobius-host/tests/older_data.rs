//! Data folders made by released versions (scripts/older-data.mjs) open in the Mobius of today with everything in them,
//! and what the older version answered about them is still answered.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use mobius_agent::conversations::{ConversationStore, SqliteStore};
use mobius_host::{Bridge, CoreProcess, Options, Status};
use serde_json::{Value, json};

fn copy_all(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap().map(Result::unwrap) {
        let (at, to) = (entry.path(), to.join(entry.file_name()));
        if at.is_dir() { copy_all(&at, &to) } else { fs::copy(&at, &to).map(|_| ()).unwrap() }
    }
}

/// The data as that version left it. Git keeps no empty folder, so those are on a list beside it.
fn as_left(older: &Path, data: &Path) {
    copy_all(&older.join("data"), data);
    for folder in fs::read_to_string(older.join("empty-folders.txt")).unwrap().lines() {
        fs::create_dir_all(data.join(folder)).unwrap();
    }
}

fn open(data: &Path) -> (Bridge, Arc<CoreProcess>) {
    let core = Arc::new(CoreProcess::start(Options {
        binary: PathBuf::from(env!("CARGO_BIN_EXE_fake-core")),
        args: vec![],
        on_status: Arc::new(|_| {}),
        on_notification: Arc::new(|_, _| {}),
        on_request: None,
        log: Arc::new(|_| {}),
    }));
    let start = Instant::now();
    while core.status() != Status::Ready {
        assert!(start.elapsed() < Duration::from_secs(10));
        std::thread::sleep(Duration::from_millis(20));
    }
    let bridge = Bridge::new(core.clone(), data.to_path_buf(), Arc::new(|_, _| {}), Arc::new(mobius_host::sign_in::secrets::MemorySecrets::new(true)));
    (bridge, core)
}

/// What an answer says of the moment or the disk rather than of what was kept.
const OF_THE_MOMENT: [&str; 6] = ["modified", "created", "version", "path_on_disk", "size", "revision"];

/// Everything `was` said is in `now`, which may say more. Where not, said as a path into the answer.
fn missing(was: &Value, now: &Value, at: &str, out: &mut Vec<String>) {
    match (was, now) {
        (Value::Object(a), Value::Object(b)) => {
            for (k, v) in a.iter().filter(|(k, _)| !OF_THE_MOMENT.contains(&k.as_str())) {
                missing(v, b.get(k).unwrap_or(&Value::Null), &format!("{at}.{k}"), out);
            }
        }
        // In any order: some lists are newest first.
        (Value::Array(a), Value::Array(b)) => {
            for (i, v) in a.iter().enumerate() {
                let fits = |n: &Value| {
                    let mut lost = Vec::new();
                    missing(v, n, "", &mut lost);
                    lost.is_empty()
                };
                if !b.iter().any(fits) {
                    out.push(format!("{at}[{i}]: {v}"));
                }
            }
        }
        _ if was == now => {}
        // 1 and 1.0 are one number to the window.
        (Value::Number(a), Value::Number(b)) if a.as_f64() == b.as_f64() => {}
        _ => out.push(format!("{at}: was {was}, is {now}")),
    }
}

fn versions() -> Vec<PathBuf> {
    let mut all: Vec<PathBuf> = fs::read_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/older")).unwrap().map(|e| e.unwrap().path()).collect();
    all.sort();
    assert!(!all.is_empty());
    all
}

#[test]
fn what_a_released_version_kept_is_all_there() {
    for older in versions() {
        let version = older.file_name().unwrap().to_string_lossy().into_owned();
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path();
        as_left(&older, data);
        assert!(mobius_host::start::look_after_update(data, "99.0.0"), "{version}: another version's data gets a copy");

        // Opened twice: what the first start rewrites, the second must read as well.
        for start in ["first", "second"] {
            let (bridge, core) = open(data);
            let answers: Vec<Value> = serde_json::from_slice(&fs::read(older.join("answers.json")).unwrap()).unwrap();
            assert!(answers.len() > 30, "{version}");
            let mut lost = Vec::new();
            for a in &answers {
                let (ns, method, args) = (a["namespace"].as_str().unwrap(), a["method"].as_str().unwrap(), a["args"].as_array().unwrap());
                let was: Value = serde_json::from_str(&a["answer"].to_string().replace("<data>", serde_json::to_string(&data.to_string_lossy()).unwrap().trim_matches('"'))).unwrap();
                let now = bridge.call(ns, method, args).unwrap_or_else(|e| json!({ "refused": e.message() }));
                missing(&was, &now, &format!("{ns}.{method}"), &mut lost);
            }
            // 16,384 was the default, kept without anyone choosing it; Mobius picks the size from then on.
            lost.retain(|l| l != "preferences.get.localContext: was 16384, is 0");
            assert!(lost.is_empty(), "{version}, {start} start:\n{}", lost.join("\n"));
            // A change is kept beside everything that was there.
            let theme = if start == "first" { "light" } else { "dark" };
            assert_eq!(bridge.call("appearance", "set", &[json!({ "theme": theme })]).unwrap()["theme"], theme);
            bridge.call("appearance", "set", &[json!({ "theme": "dark" })]).unwrap();
            bridge.after_update("99.0.0");
            bridge.stop_core();
            drop(core);
        }

        let chats = SqliteStore::open(&data.join("conversations.db")).unwrap().load_all(10).unwrap();
        assert_eq!(chats.len(), 1, "{version}");
        assert!(serde_json::to_string(&chats[0].messages).unwrap().contains("The ferry leaves at nine."), "{version}");
        mobius_core::store::Store::open(&data.join("core.db")).unwrap().events(0, 100).unwrap();

        // Nothing was thought unreadable.
        let odd: Vec<String> = fs::read_dir(data).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).filter(|n| n.contains(".unreadable-") || n.ends_with("mobius-tmp")).collect();
        assert!(odd.is_empty(), "{version}: {odd:?}");
    }
}

#[test]
fn the_copy_made_before_an_update_goes_back_as_it_says() {
    for older in versions() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path();
        as_left(&older, data);
        assert!(mobius_host::start::look_after_update(data, "99.0.0"));
        let (bridge, _core) = open(data);
        bridge.call("appearance", "set", &[json!({ "theme": "light" })]).unwrap();
        fs::write(data.join("conversations.db"), "ruined").unwrap();
        bridge.stop_core();

        let copy = fs::read_dir(data.join("backups")).unwrap().map(|e| e.unwrap().path()).next().unwrap();
        copy_all(&copy, data);
        let (bridge, _core) = open(data);
        assert_eq!(bridge.call("appearance", "get", &[]).unwrap()["theme"], "dark");
        assert_eq!(SqliteStore::open(&data.join("conversations.db")).unwrap().load_all(10).unwrap().len(), 1);
        bridge.stop_core();
    }
}
