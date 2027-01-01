use std::cell::Cell;

use super::*;
use crate::remote::MemServer;

struct Dev {
    ws: tempfile::TempDir,
    st: tempfile::TempDir,
    dev: Device,
}

fn key() -> VaultKey {
    VaultKey::from_bytes([42; 32])
}

fn dev(k: VaultKey) -> Dev {
    let ws = tempfile::tempdir().unwrap();
    let st = tempfile::tempdir().unwrap();
    let dev = Device::open(ws.path(), st.path(), k).unwrap();
    Dev { ws, st, dev }
}

impl Dev {
    fn put(&self, path: &str, text: &str) {
        let p = self.ws.path().join(path);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }
    fn get(&self, path: &str) -> Option<String> {
        fs::read_to_string(self.ws.path().join(path)).ok()
    }
    fn sync(&mut self, s: &MemServer) -> Report {
        self.dev.round(s, &RoundOptions::default()).unwrap()
    }
    /// Closes and opens the device again, as a restart would.
    fn reopen(&mut self) {
        self.dev = Device::open(self.ws.path(), self.st.path(), key()).unwrap();
    }
}

#[test]
fn a_document_made_on_one_device_arrives_on_the_other() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.put("docs/Work/Plan.md", "# Plan\n\nShip it.\n");
    a.put("notes/Ideas.md", "Ideas\n");
    a.put("docs/picture.png", "a picture's bytes");
    a.put("other/Elsewhere.md", "not a synced folder");
    a.put("code/repo/README.md", "Code isn't synced");
    a.put("notes/.hidden.md", "hidden");
    a.sync(&s);
    let r = b.sync(&s);
    assert_eq!(r.written, 3);
    assert_eq!(b.get("docs/Work/Plan.md").unwrap(), "# Plan\n\nShip it.\n");
    assert_eq!(b.get("notes/Ideas.md").unwrap(), "Ideas\n");
    assert_eq!(b.get("docs/picture.png").unwrap(), "a picture's bytes");
    assert!(b.get("other/Elsewhere.md").is_none() && b.get("code/repo/README.md").is_none() && b.get("notes/.hidden.md").is_none());
    // Nothing more to do on either side.
    assert_eq!(b.sync(&s), Report::default());
    let r = a.sync(&s);
    assert_eq!((r.written, r.sent), (0, 0));
}

#[test]
fn edits_made_offline_on_both_devices_merge_without_a_conflict_copy() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.put("docs/Plan.md", "# Plan\n\nOne.\n\nTwo.\n\nThree.\n");
    a.sync(&s);
    b.sync(&s);
    a.put("docs/Plan.md", "# Plan\n\nOne, done.\n\nTwo.\n\nThree.\n");
    b.put("docs/Plan.md", "# Plan\n\nOne.\n\nTwo.\n\nThree, later.\n");
    a.sync(&s);
    b.sync(&s);
    a.sync(&s);
    let merged = "# Plan\n\nOne, done.\n\nTwo.\n\nThree, later.\n";
    assert_eq!(a.get("docs/Plan.md").unwrap(), merged);
    assert_eq!(b.get("docs/Plan.md").unwrap(), merged);
    assert_eq!(fs::read_dir(b.ws.path().join("docs")).unwrap().count(), 1, "no conflict copy");
}

#[test]
fn a_delete_reaches_the_other_device_but_an_edit_there_wins() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.put("docs/Old.md", "old\n");
    a.put("docs/Kept.md", "kept\n");
    a.sync(&s);
    b.sync(&s);
    fs::remove_file(a.ws.path().join("docs/Old.md")).unwrap();
    fs::remove_file(a.ws.path().join("docs/Kept.md")).unwrap();
    b.put("docs/Kept.md", "kept, and edited on b\n");
    a.sync(&s);
    let r = b.sync(&s);
    assert_eq!(r.deleted, 1);
    assert!(b.get("docs/Old.md").is_none());
    assert_eq!(b.get("docs/Kept.md").unwrap(), "kept, and edited on b\n");
    a.sync(&s);
    assert_eq!(a.get("docs/Kept.md").unwrap(), "kept, and edited on b\n", "the edit brings it back");
    assert!(a.get("docs/Old.md").is_none());
}

#[test]
fn a_rename_moves_the_file_on_the_other_device_and_keeps_edits_there() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.put("notes/Draft.md", "line one\nline two\n");
    a.sync(&s);
    b.sync(&s);
    fs::rename(a.ws.path().join("notes/Draft.md"), a.ws.path().join("notes/Final.md")).unwrap();
    let r = a.sync(&s);
    assert_eq!(r.renamed, 1);
    b.put("notes/Draft.md", "line one\nline two, edited\n");
    b.sync(&s);
    a.sync(&s);
    b.sync(&s);
    assert!(b.get("notes/Draft.md").is_none());
    assert_eq!(b.get("notes/Final.md").unwrap(), "line one\nline two, edited\n");
    assert_eq!(a.get("notes/Final.md").unwrap(), "line one\nline two, edited\n");
    assert!(a.get("notes/Draft.md").is_none());
}

#[test]
fn files_both_devices_had_before_they_met_are_kept_side_by_side() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.put("notes/Todo.md", "from a\n");
    a.put("notes/Same.md", "same\n");
    b.put("notes/Todo.md", "from b\n");
    b.put("notes/Same.md", "same\n");
    a.sync(&s);
    let r = b.sync(&s);
    assert_eq!(r.kept_both, 1);
    a.sync(&s);
    for d in [&a, &b] {
        assert_eq!(d.get("notes/Todo.md").unwrap(), "from a\n");
        assert_eq!(d.get("notes/Todo (2).md").unwrap(), "from b\n");
        assert_eq!(d.get("notes/Same.md").unwrap(), "same\n");
    }
}

#[test]
fn two_new_documents_with_one_name_get_numbered_the_same_way_everywhere() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.sync(&s);
    b.sync(&s);
    a.put("docs/Meeting.md", "a's meeting\n");
    b.put("docs/Meeting.md", "b's meeting\n");
    a.sync(&s);
    b.sync(&s);
    a.sync(&s);
    b.sync(&s);
    let names = |d: &Dev| {
        let mut v: Vec<(String, String)> = ["docs/Meeting.md", "docs/Meeting (2).md"].iter().map(|p| (p.to_string(), d.get(p).unwrap_or_default())).collect();
        v.sort();
        v
    };
    assert_eq!(names(&a), names(&b));
    let texts: BTreeSet<String> = names(&a).into_iter().map(|(_, t)| t).collect();
    assert_eq!(texts, BTreeSet::from(["a's meeting\n".to_string(), "b's meeting\n".to_string()]));
}

#[test]
fn many_edits_are_compacted_and_a_new_device_still_gets_everything() {
    let s = MemServer::default();
    let mut a = dev(key());
    let mut text = String::from("# Log\n");
    for i in 0..(SNAPSHOT_AFTER + 20) {
        text.push_str(&format!("entry {i}\n"));
        a.put("notes/Log.md", &text);
        a.sync(&s);
    }
    a.sync(&s);
    assert!(s.held() < 30, "{} changes held after compaction", s.held());
    let mut c = dev(key());
    c.sync(&s);
    assert_eq!(c.get("notes/Log.md").unwrap(), text);
}

#[test]
fn the_server_holds_no_plain_text_and_a_tampered_change_writes_nothing() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.put("docs/Secret plan.md", "the launch date is March\n");
    a.sync(&s);
    for blob in s.blobs() {
        for needle in [b"launch".as_slice(), b"Secret", b"docs/"] {
            assert!(!blob.windows(needle.len()).any(|w| w == needle));
        }
    }
    s.tamper();
    let err = b.dev.round(&s, &RoundOptions::default()).unwrap_err();
    assert!(err.contains("could not be opened"), "{err}");
    assert!(b.get("docs/Secret plan.md").is_none());
}

#[test]
fn a_device_with_another_key_cannot_read_the_vault() {
    let s = MemServer::default();
    let mut a = dev(key());
    a.put("docs/Plan.md", "plan\n");
    a.sync(&s);
    let mut stranger = dev(VaultKey::from_bytes([1; 32]));
    assert!(stranger.dev.round(&s, &RoundOptions::default()).is_err());
    assert!(stranger.get("docs/Plan.md").is_none());
}

#[test]
fn held_files_wait_and_a_checkpoint_comes_before_the_first_write() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.put("docs/Agent.md", "the agent wrote this\n");
    let held = RoundOptions { held: HashSet::from(["docs/Agent.md".to_string()]), ..RoundOptions::default() };
    a.dev.round(&s, &held).unwrap();
    b.sync(&s);
    assert!(b.get("docs/Agent.md").is_none(), "not sent before Keep");
    a.sync(&s);
    let checkpoints = Cell::new(0);
    let cp = |_: bool| {
        checkpoints.set(checkpoints.get() + 1);
        Ok(())
    };
    b.dev.round(&s, &RoundOptions { before_here: Some(&cp), ..RoundOptions::default() }).unwrap();
    assert_eq!(b.get("docs/Agent.md").unwrap(), "the agent wrote this\n");
    assert_eq!(checkpoints.get(), 1);
    // A failing checkpoint stops the round before anything is written.
    a.put("docs/Agent.md", "the agent wrote this, then more\n");
    a.sync(&s);
    let fail = |_: bool| Err("no checkpoint".to_string());
    assert!(b.dev.round(&s, &RoundOptions { before_here: Some(&fail), ..RoundOptions::default() }).is_err());
    assert_eq!(b.get("docs/Agent.md").unwrap(), "the agent wrote this\n");
}

#[test]
fn a_save_made_while_a_change_is_being_written_here_is_merged_not_written_over() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.put("docs/Plan.md", "First part.\n\nLast part.\n");
    a.put("docs/Old.md", "old\n");
    a.sync(&s);
    b.sync(&s);
    a.put("docs/Plan.md", "First part. ann\n\nLast part.\n");
    fs::remove_file(a.ws.path().join("docs/Old.md")).unwrap();
    a.sync(&s);
    // The checkpoint takes a moment, and Ben's typing is saved in it.
    let root = b.ws.path().to_path_buf();
    let cp = |_: bool| {
        std::fs::write(root.join("docs/Plan.md"), "First part.\n\nLast part. ben\n").unwrap();
        std::fs::write(root.join("docs/Old.md"), "old, still wanted\n").unwrap();
        Ok(())
    };
    b.dev.round(&s, &RoundOptions { before_here: Some(&cp), ..RoundOptions::default() }).unwrap();
    assert_eq!(b.get("docs/Plan.md").unwrap(), "First part.\n\nLast part. ben\n");
    b.sync(&s);
    a.sync(&s);
    b.sync(&s);
    for d in [&a, &b] {
        assert_eq!(d.get("docs/Plan.md").unwrap(), "First part. ann\n\nLast part. ben\n");
        assert_eq!(d.get("docs/Old.md").unwrap(), "old, still wanted\n");
    }
}

#[test]
fn a_file_held_back_while_changes_arrive_keeps_both_once_it_goes() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.put("docs/Plan.md", "one\n\ntwo\n\nthree\n");
    a.sync(&s);
    b.sync(&s);
    let held = || RoundOptions { held: HashSet::from(["docs/Plan.md".to_string()]), ..RoundOptions::default() };
    b.put("docs/Plan.md", "one, from the agent\n\ntwo\n\nthree\n");
    for words in ["three, Ann", "three, Ann again"] {
        a.put("docs/Plan.md", &format!("one\n\ntwo\n\n{words}\n"));
        a.sync(&s);
        b.dev.round(&s, &held()).unwrap();
        b.reopen();
    }
    b.sync(&s);
    a.sync(&s);
    for d in [&a, &b] {
        assert_eq!(d.get("docs/Plan.md").unwrap(), "one, from the agent\n\ntwo\n\nthree, Ann again\n");
    }
    assert!(b.dev.state.as_filed.is_empty());
}

#[test]
fn state_survives_a_restart_and_unsent_changes_go_next_time() {
    struct Down;
    impl Remote for Down {
        fn join(&self, _: Option<&str>) -> Res<()> {
            Ok(())
        }
        fn changes(&self, _: u64) -> Res<crate::remote::Page> {
            Ok(crate::remote::Page { changes: vec![], more: false })
        }
        fn push(&self, _: &str, _: &[Vec<u8>]) -> Res<Vec<u64>> {
            Err("offline".into())
        }
        fn snapshot(&self, _: &str, _: u64, _: &[u8]) -> Res<u64> {
            Err("offline".into())
        }
        fn put_chunk(&self, _: &str, _: &[u8]) -> Res<()> {
            Err("offline".into())
        }
        fn get_chunk(&self, _: &str) -> Res<Vec<u8>> {
            Err("offline".into())
        }
    }
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.put("notes/Trip.md", "pack\n");
    assert!(a.dev.round(&Down, &RoundOptions::default()).is_err());
    a.reopen();
    a.sync(&s);
    b.sync(&s);
    assert_eq!(b.get("notes/Trip.md").unwrap(), "pack\n");
    b.reopen();
    assert_eq!(b.sync(&s).written, 0);
}

#[test]
fn paths_outside_the_synced_folders_are_refused() {
    assert!(path_ok("docs/Plan.md") && path_ok("notes/a/b.md") && path_ok("docs/x.txt") && path_ok("tasks/Home.json") && path_ok("studio/Take"));
    for bad in ["../x.md", "docs/../x.md", "x.md", "code/x.md", "terminal/x.txt", "docs/.git/x", "docs/x.md.mobius-tmp", "other/x.md", "docs/a:b.md", "docs/a\\b.md", "docs//x.md", "/docs/x.md", "docs/ x.md"] {
        assert!(!path_ok(bad), "{bad}");
    }
}

#[test]
fn three_devices_editing_at_random_end_with_the_same_files() {
    let s = MemServer::default();
    let mut devs = [dev(key()), dev(key()), dev(key())];
    // SYNC_SEED=<number> runs another sequence (300 were run when this was written).
    let mut seed = std::env::var("SYNC_SEED").ok().and_then(|s| s.parse().ok()).unwrap_or(0x2545_f491_4f6c_dd1du64);
    let mut rnd = |n: u64| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed % n
    };
    let names = ["docs/A.md", "docs/Work/B.md", "notes/C.md", "notes/D.md"];
    for step in 0..120 {
        let d = rnd(3) as usize;
        let path = names[rnd(4) as usize];
        match rnd(5) {
            0 if devs[d].get(path).is_some() => {
                let _ = fs::remove_file(devs[d].ws.path().join(path));
            }
            1 => {
                devs[d].sync(&s);
            }
            _ => {
                let mut t = devs[d].get(path).unwrap_or_default();
                let lines = t.lines().count() as u64;
                let at = rnd(lines + 1) as usize;
                let mut v: Vec<String> = t.lines().map(str::to_string).collect();
                v.insert(at, format!("step {step} on {d}"));
                t = v.join("\n") + "\n";
                devs[d].put(path, &t);
            }
        }
    }
    // Two rounds each, once everyone is online, is enough to agree.
    for _ in 0..2 {
        for d in devs.iter_mut() {
            d.sync(&s);
        }
    }
    let files = |d: &Dev| {
        let mut out = BTreeMap::new();
        for f in FOLDERS.iter() {
            for e in walkdir(&d.ws.path().join(f)) {
                let rel = e.strip_prefix(d.ws.path()).unwrap().to_string_lossy().replace('\\', "/");
                out.insert(rel, fs::read_to_string(&e).unwrap());
            }
        }
        out
    };
    let first = files(&devs[0]);
    assert!(!first.is_empty());
    // Nothing came out twice.
    let mut lines: Vec<&str> = first.values().flat_map(|t| t.lines()).collect();
    let n = lines.len();
    lines.sort();
    lines.dedup();
    assert_eq!(lines.len(), n);
    assert_eq!(files(&devs[1]), first);
    assert_eq!(files(&devs[2]), first);
}

fn walkdir(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Ok(rd) = fs::read_dir(dir) {
        for e in rd.flatten() {
            if e.path().is_dir() {
                out.extend(walkdir(&e.path()));
            } else {
                out.push(e.path());
            }
        }
    }
    out
}

#[test]
fn app_files_sync_by_kind_and_json_merges_field_by_field() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.put("tasks/Home.json", r#"{"name":"Home","tasks":[{"id":"t1","title":"Milk"}]}"#);
    a.put("canvas/Sky.png", "\u{89}PNG pretend");
    a.sync(&s);
    b.sync(&s);
    let home: serde_json::Value = serde_json::from_str(&b.get("tasks/Home.json").unwrap()).unwrap();
    assert_eq!(home["tasks"][0]["title"], "Milk");
    assert_eq!(b.get("canvas/Sky.png").unwrap(), "\u{89}PNG pretend");

    // Both add a task and change a different field, laid out each app's own way.
    a.put("tasks/Home.json", r#"{"name":"Home","tasks":[{"id":"t1","title":"Milk","done":true},{"id":"t2","title":"Eggs"}]}"#);
    b.put("tasks/Home.json", "{\n  \"name\": \"Our home\",\n  \"tasks\": [{\"id\": \"t1\", \"title\": \"Milk\"}, {\"id\": \"t3\", \"title\": \"Tea\"}]\n}");
    a.sync(&s);
    b.sync(&s);
    a.sync(&s);
    let (ja, jb): (serde_json::Value, serde_json::Value) = (serde_json::from_str(&a.get("tasks/Home.json").unwrap()).unwrap(), serde_json::from_str(&b.get("tasks/Home.json").unwrap()).unwrap());
    assert_eq!(ja, jb);
    assert_eq!(ja["name"], "Our home");
    assert_eq!(ja["tasks"].as_array().unwrap().len(), 3, "{ja}");
    assert_eq!(ja["tasks"][0]["done"], true);

    // A file laid out the app's way, with the same values, is left as the app wrote it.
    // (Compact where Mobius writes it indented; the merged order of t2 and t3 is whatever the merge made.)
    let mine = serde_json::to_string(&ja).unwrap();
    let mine = mine.as_str();
    assert_eq!(serde_json::from_str::<serde_json::Value>(mine).unwrap(), ja);
    a.put("tasks/Home.json", mine);
    let r = a.sync(&s);
    assert_eq!((r.written, r.sent), (0, 0), "{r:?}");
    assert_eq!(a.get("tasks/Home.json").unwrap(), mine);

    // Half-written JSON is left alone, and read once it is whole.
    a.put("tasks/Home.json", r#"{"name":"Our home","tasks":["#);
    let r = a.sync(&s);
    assert_eq!((r.written, r.sent), (0, 0));
    assert_eq!(a.get("tasks/Home.json").unwrap(), r#"{"name":"Our home","tasks":["#);
    a.put("tasks/Home.json", r#"{"name":"Our home!","tasks":[]}"#);
    a.sync(&s);
    b.sync(&s);
    assert_eq!(serde_json::from_str::<serde_json::Value>(&b.get("tasks/Home.json").unwrap()).unwrap(), serde_json::json!({"name":"Our home!","tasks":[]}));

    // A picture changed on one device replaces it on the other; numbering keeps the extension.
    b.put("canvas/Sky.png", "new sky");
    b.sync(&s);
    a.sync(&s);
    assert_eq!(a.get("canvas/Sky.png").unwrap(), "new sky");
    assert_eq!(numbered("studio/Take", 2), "studio/Take (2)");
    assert_eq!(numbered("canvas/Sky.png", 3), "canvas/Sky (3).png");
    assert_eq!(numbered("docs/.md", 2), "docs/.md (2)");
}

#[test]
fn a_big_video_goes_in_pieces_and_a_change_sends_only_its_piece() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    let video: Vec<u8> = (0..(crate::chunk::CHUNK + 5000)).map(|i| (i * 13 % 253) as u8).collect();
    let p = a.ws.path().join("video/Trip.mp4");
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    fs::write(&p, &video).unwrap();
    a.sync(&s);
    assert_eq!(s.chunks_held(), 2);
    assert!(s.blobs().iter().all(|blob| blob.len() < 2 * 1024 * 1024 || !blob.windows(32).any(|w| w == &video[..32])));
    b.sync(&s);
    assert_eq!(fs::read(b.ws.path().join("video/Trip.mp4")).unwrap(), video);
    assert_eq!(b.sync(&s), Report::default(), "nothing more to do");

    let mut cut = video.clone();
    cut.truncate(crate::chunk::CHUNK + 10);
    fs::write(&p, &cut).unwrap();
    a.sync(&s);
    assert_eq!(s.chunks_held(), 3, "only the changed piece went");
    b.sync(&s);
    assert_eq!(fs::read(b.ws.path().join("video/Trip.mp4")).unwrap(), cut);
}

#[test]
fn once_a_day_the_server_removes_pieces_no_document_lists_and_keeps_those_in_use() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    let video: Vec<u8> = (0..(crate::chunk::CHUNK + 5000)).map(|i| (i * 17 % 251) as u8).collect();
    let photo: Vec<u8> = (0..(crate::chunk::INLINE as usize + 10)).map(|i| (i * 3 % 241) as u8).collect();
    for (path, bytes) in [("video/Trip.mp4", &video), ("photos/Sea.jpg", &photo)] {
        let p = a.ws.path().join(path);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, bytes).unwrap();
    }
    a.sync(&s);
    b.sync(&s);
    assert_eq!(s.chunks_held(), 3);
    assert_eq!(a.dev.pieces_in_use().unwrap().len(), 3);
    // The video goes; a week later, a's daily sweep lets the server remove its pieces, and only those.
    fs::remove_file(a.ws.path().join("video/Trip.mp4")).unwrap();
    a.sync(&s);
    assert_eq!(s.chunks_held(), 3, "not swept again the same day, and the pieces are new anyway");
    s.later(crate::remote::SWEEP_GRACE + 1);
    a.dev.state.swept_ms = 0;
    assert_eq!(a.sync(&s).swept, 2);
    assert_eq!(s.chunks_held(), 1);
    b.sync(&s);
    assert!(!b.ws.path().join("video/Trip.mp4").exists());
    assert_eq!(fs::read(b.ws.path().join("photos/Sea.jpg")).unwrap(), photo);
    // The same video put back: its pieces go to the server again, and b gets it whole.
    let p = b.ws.path().join("video/Trip.mp4");
    fs::write(&p, &video).unwrap();
    b.sync(&s);
    a.sync(&s);
    assert_eq!(fs::read(a.ws.path().join("video/Trip.mp4")).unwrap(), video);
}

#[test]
fn a_picture_changed_on_two_devices_at_once_keeps_both() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.put("canvas/Sky.png", "first sky");
    a.sync(&s);
    b.sync(&s);
    // Changed on both before either syncs.
    a.put("canvas/Sky.png", "a's sky");
    b.put("canvas/Sky.png", "b's sky");
    a.sync(&s);
    b.sync(&s);
    a.sync(&s);
    b.sync(&s);
    for d in [&a, &b] {
        let one = d.get("canvas/Sky.png").unwrap();
        let two = d.get("canvas/Sky (2).png").unwrap_or_default();
        let mut both = [one, two];
        both.sort();
        assert_eq!(both, ["a's sky".to_string(), "b's sky".to_string()]);
    }
    assert_eq!(a.get("canvas/Sky.png"), b.get("canvas/Sky.png"));

    // A change made on top of the other's is just a change.
    a.put("canvas/Sky.png", "a's newer sky");
    a.sync(&s);
    b.sync(&s);
    b.put("canvas/Sky.png", "b on top");
    b.sync(&s);
    a.sync(&s);
    assert_eq!(a.get("canvas/Sky.png").unwrap(), "b on top");
    assert!(a.get("canvas/Sky (3).png").is_none());
}

fn space_dev(ws: &Path, k: &VaultKey, folder: &str, read_only: bool) -> (tempfile::TempDir, Device) {
    let st = tempfile::tempdir().unwrap();
    let d = Device::open_space(ws, st.path(), k.clone(), Scope { folder: Some(folder.into()), read_only }).unwrap();
    (st, d)
}

fn space_of(k: &VaultKey, folder: &str, role: crate::share::Role) -> Space {
    Space { server: "https://s".into(), key: crate::key::hex(k.as_bytes()), token: "t".into(), role, folder: folder.into(), name: "Trip".into(), from: String::new(), names: Default::default(), groups: Default::default(), people: Default::default() }
}

#[test]
fn a_shared_folder_leaves_the_own_vault_without_deleting_and_syncs_with_another_person() {
    let own = MemServer::default();
    let shared = MemServer::default();
    let space_key = VaultKey::from_bytes([9; 32]);
    // Ann's two computers, and Ben, who keeps the folder somewhere else.
    let (mut a1, mut a2) = (dev(key()), dev(key()));
    a1.put("docs/Trip/Plan.md", "# Trip\n\nDay one.\n");
    a1.put("docs/Other.md", "not shared\n");
    a1.sync(&own);
    a2.sync(&own);
    assert_eq!(a2.get("docs/Trip/Plan.md").unwrap(), "# Trip\n\nDay one.\n");

    // Ann shares docs/Trip: the list of spaces syncs and the files leave her own vault, deleted nowhere.
    a1.dev.set_space(&space_key.vault_id(), Some(&space_of(&space_key, "docs/Trip", crate::share::Role::Owner))).unwrap();
    a1.sync(&own);
    let r = a2.sync(&own);
    assert_eq!(r.deleted, 0);
    assert_eq!(a2.dev.spaces().len(), 1);
    assert!(a2.get("docs/Trip/Plan.md").is_some() && a2.get("docs/Other.md").is_some());
    let (_s1, mut sp1) = space_dev(a1.ws.path(), &space_key, "docs/Trip", false);
    let (_s2, mut sp2) = space_dev(a2.ws.path(), &space_key, "docs/Trip", false);
    sp1.round(&shared, &RoundOptions::default()).unwrap();
    let r = sp2.round(&shared, &RoundOptions::default()).unwrap();
    assert_eq!((r.written, r.kept_both), (0, 0), "the same file on both: one document");

    let ben_ws = tempfile::tempdir().unwrap();
    let (_s3, mut ben) = space_dev(ben_ws.path(), &space_key, "docs/From Ann/Trip", false);
    let r = ben.round(&shared, &RoundOptions::default()).unwrap();
    assert_eq!(r.changed, vec!["docs/From Ann/Trip/Plan.md".to_string()]);
    assert!(!ben_ws.path().join("docs/Other.md").exists());

    // Both edit; the edits merge, and Ann's own vault never carries the shared file again.
    fs::write(ben_ws.path().join("docs/From Ann/Trip/Plan.md"), "# Trip\n\nDay one.\n\nDay two.\n").unwrap();
    a1.put("docs/Trip/Plan.md", "# Our trip\n\nDay one.\n");
    a1.put("docs/Trip/Packing.md", "Boots\n");
    ben.round(&shared, &RoundOptions::default()).unwrap();
    sp1.round(&shared, &RoundOptions::default()).unwrap();
    ben.round(&shared, &RoundOptions::default()).unwrap();
    sp2.round(&shared, &RoundOptions::default()).unwrap();
    let merged = "# Our trip\n\nDay one.\n\nDay two.\n";
    assert_eq!(a1.get("docs/Trip/Plan.md").unwrap(), merged);
    assert_eq!(a2.get("docs/Trip/Plan.md").unwrap(), merged);
    assert_eq!(fs::read_to_string(ben_ws.path().join("docs/From Ann/Trip/Plan.md")).unwrap(), merged);
    assert_eq!(fs::read_to_string(ben_ws.path().join("docs/From Ann/Trip/Packing.md")).unwrap(), "Boots\n");
    a1.sync(&own);
    a2.sync(&own);
    assert!(a1.dev.index.entries().into_iter().all(|(_, e)| e.gone || !e.path.starts_with("docs/Trip/")));
    assert_eq!(a2.get("docs/Other.md").unwrap(), "not shared\n");

    // Ann stops sharing: the folder comes back into her own vault as it is now.
    a1.dev.set_space(&space_key.vault_id(), None).unwrap();
    a1.sync(&own);
    a2.sync(&own);
    a1.put("docs/Trip/Packing.md", "Boots\nHat\n");
    a1.sync(&own);
    a2.sync(&own);
    assert_eq!(a2.get("docs/Trip/Packing.md").unwrap(), "Boots\nHat\n");
    assert_eq!(a2.get("docs/Trip/Plan.md").unwrap(), merged);
    assert!(a2.get("docs/Trip/Plan (2).md").is_none());
}

#[test]
fn a_read_only_member_gets_changes_and_sends_none() {
    let shared = MemServer::default();
    let space_key = VaultKey::from_bytes([8; 32]);
    let (ann_ws, ben_ws) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    fs::create_dir_all(ann_ws.path().join("notes/Club")).unwrap();
    fs::write(ann_ws.path().join("notes/Club/Rules.md"), "One rule.\n").unwrap();
    let (_s1, mut ann) = space_dev(ann_ws.path(), &space_key, "notes/Club", false);
    let (_s2, mut ben) = space_dev(ben_ws.path(), &space_key, "notes/Club", true);
    ann.round(&shared, &RoundOptions::default()).unwrap();
    ben.round(&shared, &RoundOptions::default()).unwrap();
    let held = shared.held();
    // Ben's edit stays on his computer; Ann's next one doesn't write over it.
    fs::write(ben_ws.path().join("notes/Club/Rules.md"), "My rule.\n").unwrap();
    fs::write(ben_ws.path().join("notes/Club/Mine.md"), "mine\n").unwrap();
    let r = ben.round(&shared, &RoundOptions::default()).unwrap();
    assert_eq!((r.sent, shared.held()), (0, held));
    fs::write(ann_ws.path().join("notes/Club/Late.md"), "late\n").unwrap();
    ann.round(&shared, &RoundOptions::default()).unwrap();
    ben.round(&shared, &RoundOptions::default()).unwrap();
    assert_eq!(fs::read_to_string(ben_ws.path().join("notes/Club/Late.md")).unwrap(), "late\n");
    assert_eq!(fs::read_to_string(ben_ws.path().join("notes/Club/Rules.md")).unwrap(), "My rule.\n");
    assert!(!ann_ws.path().join("notes/Club/Mine.md").exists());
}

#[test]
fn a_shared_folder_keeps_versions_of_what_was_edited_and_lists_them_as_activity() {
    let shared = MemServer::default();
    let space_key = VaultKey::from_bytes([7; 32]);
    let (ann_ws, ben_ws) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let plan = |ws: &tempfile::TempDir| ws.path().join("docs/Trip/Plan.md");
    fs::create_dir_all(ann_ws.path().join("docs/Trip")).unwrap();
    fs::write(plan(&ann_ws), "Day one.\n").unwrap();
    fs::write(ann_ws.path().join("docs/Trip/photo.png"), [137u8, 80, 78, 71, 1, 2, 3]).unwrap();
    let (_s1, mut ann) = space_dev(ann_ws.path(), &space_key, "docs/Trip", false);
    let (_s2, mut ben) = space_dev(ben_ws.path(), &space_key, "docs/Trip", false);
    ann.round(&shared, &RoundOptions::default()).unwrap();
    ben.round(&shared, &RoundOptions::default()).unwrap();

    // The first edit keeps a version at once; pictures keep none.
    let vs = ann.versions(&shared, "docs/Trip/Plan.md").unwrap();
    assert_eq!(vs.iter().map(|v| v.n).collect::<Vec<_>>(), vec![1]);
    assert!(ann.versions(&shared, "docs/Trip/photo.png").unwrap().is_empty());
    assert_eq!(ben.version(&shared, "docs/Trip/Plan.md", 1).unwrap(), b"Day one.\n");

    // Ben keeps typing: the next version waits until he stops for a while, then keeps where he stopped.
    fs::write(plan(&ben_ws), "Day one.\nDay two.\n").unwrap();
    ben.round(&shared, &RoundOptions::default()).unwrap();
    fs::write(plan(&ben_ws), "Day one.\nDay two, by train.\n").unwrap();
    ben.round(&shared, &RoundOptions::default()).unwrap();
    assert_eq!(ben.versions(&shared, "docs/Trip/Plan.md").unwrap().len(), 2, "Ben's first edit here keeps one");
    fs::write(plan(&ben_ws), "Day one.\nDay two, by the night train.\n").unwrap();
    ben.round(&shared, &RoundOptions::default()).unwrap();
    assert_eq!(ben.versions(&shared, "docs/Trip/Plan.md").unwrap().len(), 2, "still typing: no new version yet");
    ben.later(VERSION_QUIET_MS);
    ben.round(&shared, &RoundOptions::default()).unwrap();
    let vs = ben.versions(&shared, "docs/Trip/Plan.md").unwrap();
    assert_eq!(vs.len(), 3);
    assert_eq!(ben.version(&shared, "docs/Trip/Plan.md", vs[0].n).unwrap(), b"Day one.\nDay two, by the night train.\n");
    ben.round(&shared, &RoundOptions::default()).unwrap();
    assert_eq!(ben.versions(&shared, "docs/Trip/Plan.md").unwrap().len(), 3, "nothing changed since: no version");

    // The activity names the file where it is now, and a deleted file as gone.
    ann.round(&shared, &RoundOptions::default()).unwrap();
    fs::rename(plan(&ann_ws), ann_ws.path().join("docs/Trip/Itinerary.md")).unwrap();
    ann.round(&shared, &RoundOptions::default()).unwrap();
    ben.round(&shared, &RoundOptions::default()).unwrap();
    let act = ben.activity(&shared, 0).unwrap();
    assert_eq!(act.len(), 3);
    assert!(act.iter().all(|(p, gone, _)| p == "docs/Trip/Itinerary.md" && !gone));
    assert_eq!(ben.versions(&shared, "docs/Trip/Itinerary.md").unwrap().len(), 3, "a rename keeps the history");

    // Versions are sealed, and can't pass for the document's changes.
    assert!(shared.blobs().iter().all(|b| !String::from_utf8_lossy(b).contains("night train")));
    let d = ben.doc_at("docs/Trip/Itinerary.md").unwrap();
    let blob = shared.version(&d, 1).unwrap();
    assert!(seal::open(&space_key.seal_key(), &space_key.vault_id(), &d, &blob).is_err());
}

#[test]
fn a_persons_own_vault_and_a_read_only_member_keep_no_versions() {
    let own = MemServer::default();
    let mut a = dev(key());
    a.put("docs/Plan.md", "one\n");
    a.sync(&own);
    assert!(own.activity(0).unwrap().is_empty());

    let shared = MemServer::default();
    let space_key = VaultKey::from_bytes([6; 32]);
    let ws = tempfile::tempdir().unwrap();
    fs::create_dir_all(ws.path().join("notes/Club")).unwrap();
    fs::write(ws.path().join("notes/Club/Rules.md"), "rule\n").unwrap();
    let (_s, mut reader) = space_dev(ws.path(), &space_key, "notes/Club", true);
    reader.round(&shared, &RoundOptions::default()).unwrap();
    assert!(shared.activity(0).unwrap().is_empty());
}

#[test]
fn an_apps_own_hidden_files_sync_and_the_rest_stay_here() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.put("sheets/Budget/Costs.csv", "Item,Cost\nRent,900\n");
    a.put("sheets/Budget/.order", "Costs\n");
    a.put("sheets/Budget/.styles.json", r#"{"Costs":{"A1":{"bold":true}}}"#);
    a.put("sheets/Budget/.charts.json", r#"[{"id":"c1","sheet":"Costs","range":"A1:B2"}]"#);
    a.put("notes/.comments/Club/Rules.md.json", r#"{"threads":[]}"#);
    a.put("photos/Trip/.layers/sky.png", "\u{89}PNG layer");
    a.put("notes/.versions/Club/Rules.md", "an old copy kept here");
    a.put("notes/.deleted/Old.md", "in the Trash");
    a.put("code/app/.git/HEAD", "ref: refs/heads/main\n");
    a.sync(&s);
    b.sync(&s);
    assert_eq!(b.get("sheets/Budget/.order").unwrap(), "Costs\n");
    assert_eq!(serde_json::from_str::<serde_json::Value>(&b.get("sheets/Budget/.styles.json").unwrap()).unwrap()["Costs"]["A1"]["bold"], true);
    assert!(b.get("sheets/Budget/.charts.json").is_some() && b.get("notes/.comments/Club/Rules.md.json").is_some());
    assert_eq!(b.get("photos/Trip/.layers/sky.png").unwrap(), "\u{89}PNG layer");
    assert!(b.get("notes/.versions/Club/Rules.md").is_none() && b.get("notes/.deleted/Old.md").is_none() && b.get("code/app/.git/HEAD").is_none());

    // Two people style different cells: both land.
    a.put("sheets/Budget/.styles.json", r#"{"Costs":{"A1":{"bold":true},"B2":{"fill":"green"}}}"#);
    b.put("sheets/Budget/.styles.json", r#"{"Costs":{"A1":{"bold":true},"A2":{"italic":true}}}"#);
    a.sync(&s);
    b.sync(&s);
    a.sync(&s);
    let st: serde_json::Value = serde_json::from_str(&a.get("sheets/Budget/.styles.json").unwrap()).unwrap();
    assert_eq!((st["Costs"]["B2"]["fill"].as_str(), st["Costs"]["A2"]["italic"].as_bool()), (Some("green"), Some(true)));
    assert_eq!(numbered("sheets/Budget/.charts.json", 2), "sheets/Budget/charts (2).json");
}

#[test]
fn two_people_editing_one_sheet_keep_both_cells_and_rows() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.put("sheets/Budget/Costs.csv", "Item,Cost,Paid\nRent,900,no\nFood,300,no\n");
    a.sync(&s);
    b.sync(&s);
    // Different cells of the same row, and a row added on each side.
    a.put("sheets/Budget/Costs.csv", "Item,Cost,Paid\nRent,950,no\nFood,300,no\nBus,40,no\n");
    b.put("sheets/Budget/Costs.csv", "Item,Cost,Paid\nRent,900,yes\nGym,25,no\nFood,300,no\n");
    a.sync(&s);
    b.sync(&s);
    a.sync(&s);
    let (ta, tb) = (a.get("sheets/Budget/Costs.csv").unwrap(), b.get("sheets/Budget/Costs.csv").unwrap());
    assert_eq!(ta, tb);
    assert_eq!(ta, "Item,Cost,Paid\nRent,950,yes\nGym,25,no\nFood,300,no\nBus,40,no\n");
}

#[test]
fn a_job_added_on_one_computer_reaches_the_other_and_its_answer_comes_back() {
    let s = MemServer::default();
    let (mut pc, mut runner) = (dev(key()), dev(key()));
    let job = crate::job::Job::new("Write the weekly update", Some("docs"), "PC", 1_796_999_293_111).unwrap();
    pc.dev.set_job("j1", &job).unwrap();
    assert!(pc.dev.set_job("../x", &job).is_err());
    assert_eq!(pc.dev.jobs()["j1"], job, "times in ms come back whole");
    pc.sync(&s);
    runner.sync(&s);
    let mut got = runner.dev.jobs().remove("j1").unwrap();
    assert_eq!(got, job);
    // Meanwhile the PC adds another: both survive the runner's change.
    pc.dev.set_job("j2", &crate::job::Job::new("Tidy Tasks", None, "PC", 2).unwrap()).unwrap();
    got.state = crate::job::State::Done;
    got.result = Some("Written to Docs.".into());
    runner.dev.set_job("j1", &got).unwrap();
    runner.sync(&s);
    pc.sync(&s);
    runner.sync(&s);
    let (a, b) = (pc.dev.jobs(), runner.dev.jobs());
    assert_eq!(a, b);
    assert_eq!(a["j1"].state, crate::job::State::Done);
    assert_eq!(a.len(), 2);
    assert!(pc.get("Write the weekly update").is_none() && walkdir(pc.ws.path()).is_empty(), "no file for the list");
}

#[test]
fn a_round_reads_only_the_documents_that_changed_and_one_held_back_is_written_later() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    for i in 0..30 {
        a.put(&format!("notes/{i}.md"), &format!("Note {i}\n"));
    }
    a.sync(&s);
    b.sync(&s);
    a.put("notes/7.md", "Note 7, changed\n");
    a.sync(&s);
    b.reopen();
    let held = RoundOptions { held: ["notes/7.md".to_string()].into(), ..Default::default() };
    assert_eq!(b.dev.round(&s, &held).unwrap().written, 0);
    assert_eq!(b.dev.docs.read.lock().unwrap().len(), 1, "only the changed note was read");
    // Kept waiting over a restart, then written once nothing holds it, with no new change to bring it up.
    b.reopen();
    assert_eq!(b.sync(&s).written, 1);
    assert_eq!(b.get("notes/7.md").unwrap(), "Note 7, changed\n");

    // A document whose state is damaged is an error, never sent as an emptied one.
    let id = b.dev.doc_at("notes/3.md").unwrap();
    fs::write(b.st.path().join(format!("docs/{id}.y")), b"broken").unwrap();
    b.put("notes/3.md", "Note 3, changed\n");
    b.reopen();
    assert!(b.dev.round(&s, &RoundOptions::default()).is_err());
    assert_eq!(b.get("notes/3.md").unwrap(), "Note 3, changed\n");
    a.sync(&s);
    assert_eq!(a.get("notes/3.md").unwrap(), "Note 3\n");
}

#[test]
fn a_deletion_is_told_to_the_checkpoint_and_a_big_file_still_being_written_waits() {
    let s = MemServer::default();
    let (mut a, mut b) = (dev(key()), dev(key()));
    a.put("notes/Old.md", "old\n");
    a.put("notes/Plan.md", "plan\n");
    a.sync(&s);
    b.sync(&s);
    fs::remove_file(a.ws.path().join("notes/Old.md")).unwrap();
    a.put("notes/Plan.md", "plan, longer\n");
    a.sync(&s);
    let asked = std::cell::RefCell::new(vec![]);
    let cp = |takes: bool| {
        asked.borrow_mut().push(takes);
        Ok(())
    };
    b.dev.round(&s, &RoundOptions { before_here: Some(&cp), ..Default::default() }).unwrap();
    assert_eq!(*asked.borrow(), [true]);

    let film = "x".repeat(INLINE as usize + 1);
    a.put("video/Take.mp4", &film);
    let r = a.dev.round(&s, &RoundOptions { settle_ms: 60_000, ..Default::default() }).unwrap();
    assert!(r.waiting && r.sent == 0);
    assert!(!a.sync(&s).waiting);
    b.sync(&s);
    assert_eq!(b.get("video/Take.mp4").unwrap(), film);
}
