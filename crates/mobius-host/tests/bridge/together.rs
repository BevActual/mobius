//! Several chats and the person at work in one workspace at the same time: each takes back only what is its own.
use super::*;

/// Two chats and the person at work in one workspace at the same time.
struct Together {
    b: Bridge,
    ws: std::path::PathBuf,
    events: Events,
    _dir: tempfile::TempDir,
    _core: Arc<CoreProcess>,
}

impl Together {
    fn new() -> Together {
        let (b, core, events, dir) = bridge_in(tempfile::tempdir().unwrap());
        let ws = dir.path().join("workspace");
        for folder in ["notes/Work", "docs/Work"] {
            std::fs::create_dir_all(ws.join(folder)).unwrap();
        }
        Together { b, ws, events, _dir: dir, _core: core }
    }

    /// The power goes, `left` is what the disk looks like then, and Mobius is started again.
    fn cut_off(self, left: impl FnOnce(&std::path::Path)) -> Together {
        let Together { b, ws, _dir: dir, .. } = self;
        drop(b);
        left(dir.path());
        let (b, core, events, dir) = bridge_in(dir);
        Together { b, ws, events, _dir: dir, _core: core }
    }

    fn turns(&self, c: &str) -> Vec<serde_json::Value> {
        call(&self.b, "changes", "turns", json!([c]))["turns"].as_array().cloned().unwrap_or_default()
    }

    fn wait(&self, what: &dyn Fn() -> bool) {
        let start = Instant::now();
        while !what() {
            assert!(start.elapsed() < Duration::from_secs(20), "timed out");
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    fn ask(&self, c: &str) {
        let before = self.turns(c).len();
        assert_eq!(call(&self.b, "agent", "send", json!([c, "go on"]))["ok"], true);
        self.wait(&|| self.turns(c).len() == before + 1);
    }

    fn done(&self, c: &str) {
        self.b.on_core_notification("agent.event", &json!({ "conversation": c, "turn": 1, "event": { "kind": "done" } }));
        self.wait(&|| self.turns(c)[0]["ended"] == true);
    }

    fn tool(&self, c: &str, id: &str, tool: &str, args: serde_json::Value) -> Result<serde_json::Value, String> {
        self.b.host_request("host.tool", &json!({ "call_id": id, "tool": tool, "arguments": args, "conversation": c }))
    }

    fn write(&self, c: &str, id: &str, path: &str, content: &str) {
        self.tool(c, id, "files.write", json!({ "path": path, "content": content })).unwrap();
    }

    fn changes(&self, method: &str, args: serde_json::Value) -> serde_json::Value {
        call(&self.b, "changes", method, args)
    }

    fn files(&self, c: &str) -> serde_json::Value {
        self.changes("lastTurn", json!([c]))["files"].clone()
    }

    /// The person saves a file from another program, a moment after whatever came before: file times move in ticks.
    fn save(&self, path: &str, text: &str) {
        std::thread::sleep(Duration::from_millis(40));
        std::fs::write(self.ws.join(path), text).unwrap();
    }

    fn says(&self, path: &str) -> Option<String> {
        std::fs::read_to_string(self.ws.join(path)).ok()
    }
}

/// Discard in one chat once took away what another chat had written meanwhile, kept or not, and what the person had
/// saved in another app: a turn's change was everything since it began.
#[test]
fn a_chat_discards_only_what_it_wrote_itself() {
    let t = Together::new();
    t.ask("c-1");
    t.ask("c-2");
    t.write("c-1", "a1", "notes/Work/A.md", "# A\n");
    t.write("c-2", "b1", "notes/Work/B.md", "# B\n");
    t.save("docs/Work/Mine.md", "# Mine\n");
    t.tool("c-1", "a2", "files.edit", json!({ "path": "notes/Work/A.md", "old": "# A", "new": "# A two" })).unwrap();
    // While both still work, too.
    assert_eq!((t.files("c-1"), t.files("c-2")), (json!(["notes/Work/A.md"]), json!(["notes/Work/B.md"])));
    t.done("c-2");
    t.done("c-1");
    assert_eq!((t.files("c-1"), t.files("c-2")), (json!(["notes/Work/A.md"]), json!(["notes/Work/B.md"])));
    for step in t.changes("steps", json!(["c-1"]))["steps"].as_array().unwrap() {
        assert_eq!(step["files"], json!(["notes/Work/A.md"]));
    }
    let kept = t.changes("lastTurn", json!(["c-2"]))["checkpoint"].clone();
    assert_eq!(t.changes("kept", json!(["c-2", kept]))["ok"], true);
    assert_eq!(t.changes("undo", json!(["c-1"])), json!({ "ok": true, "kept": [] }));
    assert_eq!(t.says("notes/Work/A.md"), None);
    assert_eq!(t.says("notes/Work/B.md").as_deref(), Some("# B\n"));
    assert_eq!(t.says("docs/Work/Mine.md").as_deref(), Some("# Mine\n"));
}

/// Stopping a chat part of the way and putting it back leaves the others' work, as Discard does.
#[test]
fn a_turn_still_running_is_put_back_alone() {
    let t = Together::new();
    t.ask("c-1");
    t.ask("c-2");
    t.write("c-1", "a1", "notes/Work/A.md", "# A\n");
    t.write("c-2", "b1", "notes/Work/B.md", "# B\n");
    t.save("docs/Work/Mine.md", "# Mine\n");
    assert_eq!(t.changes("undo", json!(["c-1"]))["ok"], true);
    assert_eq!((t.says("notes/Work/A.md"), t.says("notes/Work/B.md").is_some(), t.says("docs/Work/Mine.md").is_some()), (None, true, true));
    // It goes on, and what it writes then is its change.
    t.write("c-1", "a2", "notes/Work/C.md", "# C\n");
    t.done("c-1");
    assert_eq!(t.files("c-1"), json!(["notes/Work/C.md"]));
}

/// A page two chats changed, or the person changed between two of a chat's steps, holds their work too: Discard says
/// that it stays. A page the person had changed before the chat came to it goes back to what the person wrote.
#[test]
fn a_page_others_changed_too_stays_and_that_is_said() {
    let t = Together::new();
    t.save("docs/Work/Plan.md", "# Plan\n\nBudget: 10\n\nDate: March\n");
    t.save("docs/Work/List.md", "one\n");
    t.ask("c-1");
    t.ask("c-2");
    let edit = |c: &str, id: &str, path: &str, old: &str, new: &str| t.tool(c, id, "files.edit", json!({ "path": path, "old": old, "new": new })).unwrap();
    edit("c-1", "a1", "docs/Work/Plan.md", "Budget: 10", "Budget: 20");
    edit("c-2", "b1", "docs/Work/Plan.md", "Date: March", "Date: April");
    // The person's own line, after the turns began and before the chat's.
    t.save("docs/Work/List.md", "one\nmine\n");
    edit("c-1", "a2", "docs/Work/List.md", "one", "ONE");
    assert_eq!(t.changes("before", json!(["c-1", "docs/Work/List.md"]))["text"], "one\nmine\n");
    t.done("c-1");
    t.done("c-2");
    assert_eq!(t.changes("undo", json!(["c-1"])), json!({ "ok": true, "kept": ["docs/Work/Plan.md"] }));
    assert_eq!(t.says("docs/Work/Plan.md").as_deref(), Some("# Plan\n\nBudget: 20\n\nDate: April\n"));
    assert_eq!(t.says("docs/Work/List.md").as_deref(), Some("one\nmine\n"));
    // The second chat's change is the last one there: it goes back alone, to what the first left.
    assert_eq!(t.changes("undoFiles", json!(["c-2", ["docs/Work/Plan.md"]])), json!({ "ok": true, "kept": [] }));
    assert_eq!(t.says("docs/Work/Plan.md").as_deref(), Some("# Plan\n\nBudget: 20\n\nDate: March\n"));

    // Changed by the chat, then the person, then the chat: the person's line is in between, so it stays.
    t.ask("c-1");
    edit("c-1", "d1", "docs/Work/List.md", "one", "1");
    t.save("docs/Work/List.md", "1\nmine\nmore\n");
    edit("c-1", "d2", "docs/Work/List.md", "1", "first");
    t.done("c-1");
    let one = t.changes("undoFile", json!(["c-1", "docs/Work/List.md"]));
    assert_eq!((one["ok"].clone(), one["later"].clone()), (json!(false), json!(true)), "{one}");
    assert_eq!(t.says("docs/Work/List.md").as_deref(), Some("first\nmine\nmore\n"));
    // The last step on its own loses nobody's work.
    assert_eq!(t.changes("undoStep", json!(["c-1", "d2", "files.edit", 0]))["ok"], true);
    assert_eq!(t.says("docs/Work/List.md").as_deref(), Some("1\nmine\nmore\n"));
    // Told what it costs, the person can still have the whole file back.
    assert_eq!(t.changes("undoFile", json!(["c-1", "docs/Work/List.md", true]))["ok"], true);
    assert_eq!(t.says("docs/Work/List.md").as_deref(), Some("one\nmine\n"));
}

/// Rewind takes back this chat's later turns, and nothing another chat or the person did after them; undoing it puts
/// back what it took.
#[test]
fn rewinding_a_chat_leaves_what_others_did_since() {
    let t = Together::new();
    t.ask("c-1");
    t.write("c-1", "a1", "notes/Work/A.md", "# A\n");
    t.done("c-1");
    let first = t.turns("c-1")[0]["start"].clone();
    t.ask("c-2");
    t.write("c-2", "b1", "notes/Work/B.md", "# B\n");
    t.done("c-2");
    t.save("docs/Work/Mine.md", "# Mine\n");
    t.ask("c-1");
    t.write("c-1", "a2", "notes/Work/A.md", "# A two\n");
    t.write("c-1", "a3", "notes/Work/C.md", "# C\n");
    t.done("c-1");
    t.ask("c-1");
    t.write("c-1", "a4", "notes/Work/D.md", "# D\n");
    t.done("c-1");
    t.save("notes/Work/D.md", "# D\n\nMine now.\n");
    let mut preview = t.changes("rewindPreview", json!(["c-1", first]));
    preview["files"].as_array_mut().unwrap().sort_by_key(ToString::to_string);
    assert_eq!((&preview["files"], &preview["kept"], &preview["later"]), (&json!(["notes/Work/A.md", "notes/Work/C.md"]), &json!(["notes/Work/D.md"]), &json!(2)), "{preview}");
    let rewound = t.changes("rewind", json!(["c-1", first]));
    assert_eq!((&rewound["ok"], &rewound["kept"]), (&json!(true), &json!(["notes/Work/D.md"])), "{rewound}");
    let now = || ["notes/Work/A.md", "notes/Work/B.md", "notes/Work/C.md", "notes/Work/D.md", "docs/Work/Mine.md"].map(|p| t.says(p).unwrap_or_default());
    assert_eq!(now(), ["# A\n", "# B\n", "", "# D\n\nMine now.\n", "# Mine\n"]);
    assert_eq!(t.turns("c-1").len(), 1);
    // The other chat goes on before the rewind is undone.
    t.ask("c-2");
    t.write("c-2", "b2", "notes/Work/B.md", "# B two\n");
    t.done("c-2");
    assert_eq!(t.changes("undoRewind", json!(["c-1", rewound["undo"]]))["ok"], true);
    assert_eq!(now(), ["# A two\n", "# B two\n", "# C\n", "# D\n\nMine now.\n", "# Mine\n"]);
    assert_eq!(t.turns("c-1").len(), 3);
}

/// What the person saves in an app while a long command runs is theirs, and what the command writes is the chat's.
#[test]
fn a_save_while_a_command_runs_is_the_persons() {
    let t = Together::new();
    std::fs::create_dir_all(t.ws.join("code/site")).unwrap();
    t.save("code/site/index.html", "<p>\n");
    t.ask("c-1");
    let line = if cfg!(windows) { "ping -n 3 127.0.0.1 > nul & echo built > report.txt" } else { "sleep 2; echo built > report.txt" };
    std::thread::scope(|s| {
        let ran = s.spawn(|| t.tool("c-1", "a1", "code.run", json!({ "project": "site", "command": line })));
        std::thread::sleep(Duration::from_millis(900));
        assert_eq!(call(&t.b, "docs", "createPage", json!(["Work", "Mine"]))["path"], "Work/Mine.md");
        ran.join().unwrap().unwrap();
    });
    t.done("c-1");
    assert_eq!(t.files("c-1"), json!(["code/site/report.txt"]));
    assert_eq!(t.changes("undo", json!(["c-1"]))["ok"], true);
    assert!(t.says("code/site/report.txt").is_none() && t.says("docs/Work/Mine.md").is_some());
}

/// A command left running writes for its chat until the turn ends, in its own project; the rest is not its.
#[test]
fn a_command_left_running_writes_for_its_chat() {
    let t = Together::new();
    std::fs::create_dir_all(t.ws.join("code/site")).unwrap();
    t.save("code/site/index.html", "<p>\n");
    t.ask("c-1");
    let line = if cfg!(windows) { "ping -n 3 127.0.0.1 > nul & echo built > report.txt" } else { "sleep 1; echo built > report.txt" };
    t.tool("c-1", "a1", "code.start", json!({ "project": "site", "command": line })).unwrap();
    t.write("c-1", "a2", "notes/Work/A.md", "# A\n");
    t.save("docs/Work/Mine.md", "# Mine\n");
    t.wait(&|| t.says("code/site/report.txt").is_some_and(|s| !s.is_empty()));
    let sorted = |c: &str| {
        let mut files: Vec<String> = t.files(c).as_array().unwrap().iter().map(|f| f.as_str().unwrap().to_owned()).collect();
        files.sort();
        files
    };
    assert_eq!(sorted("c-1"), ["code/site/report.txt", "notes/Work/A.md"], "while it still works");
    t.done("c-1");
    assert_eq!(sorted("c-1"), ["code/site/report.txt", "notes/Work/A.md"]);
    assert_eq!(t.changes("undo", json!(["c-1"]))["ok"], true);
    assert!(t.says("code/site/report.txt").is_none() && t.says("docs/Work/Mine.md").is_some());
}

/// A page is not written over from an old reading: the chat is told to read it again.
#[test]
fn a_page_that_changed_since_it_was_read_is_not_written_over() {
    let t = Together::new();
    t.save("docs/Work/Plan.md", "Budget: 10\nDate: March\n");
    t.ask("c-1");
    t.ask("c-2");
    let read = |c: &str| t.tool(c, "r", "files.read", json!({ "path": "docs/Work/Plan.md" })).unwrap();
    let whole = |c: &str, id: &str, text: &str| t.tool(c, id, "files.write", json!({ "path": "docs/Work/Plan.md", "content": text }));
    read("c-1");
    read("c-2");
    t.tool("c-1", "a1", "files.edit", json!({ "path": "docs/Work/Plan.md", "old": "Budget: 10", "new": "Budget: 20" })).unwrap();
    let refused = whole("c-2", "b1", "Budget: 10\nDate: May\n").unwrap_err();
    assert!(refused.contains("changed since you last read it") && refused.contains("files.read"), "{refused}");
    assert_eq!(t.says("docs/Work/Plan.md").as_deref(), Some("Budget: 20\nDate: March\n"));
    // Read again, it goes on; and the chat that made the change knows it, so it is not asked to.
    read("c-2");
    whole("c-1", "a2", "Budget: 25\nDate: March\n").unwrap();
    whole("c-1", "a3", "Budget: 30\nDate: March\n").unwrap();
    assert!(whole("c-2", "b2", "Budget: 20\nDate: May\n").is_err());
    read("c-2");
    whole("c-2", "b3", "Budget: 30\nDate: May\n").unwrap();
    // The person's save counts as well.
    t.save("docs/Work/Plan.md", "Budget: 30\nDate: June\n");
    assert!(whole("c-2", "b4", "Budget: 30\nDate: July\n").is_err());

    // Sheets, cell by cell: only the ones that changed.
    let cells = |c: &str, id: &str, cells: serde_json::Value| t.tool(c, id, "sheets.write", json!({ "workbook": "Trip", "cells": cells }));
    cells("c-1", "s0", json!({ "A1": "1", "B1": "x" })).unwrap();
    for c in ["c-1", "c-2"] {
        t.tool(c, "s1", "sheets.read", json!({ "workbook": "Trip" })).unwrap();
    }
    cells("c-1", "s2", json!({ "A1": "2" })).unwrap();
    cells("c-1", "s3", json!({ "A1": "3" })).unwrap();
    let refused = cells("c-2", "s4", json!({ "A1": "9", "B1": "y" })).unwrap_err();
    assert!(refused.contains("A1 now says \"3\"") && !refused.contains("B1"), "{refused}");
    cells("c-2", "s5", json!({ "B1": "y", "C1": "z" })).unwrap();
    t.tool("c-2", "s6", "sheets.read", json!({ "workbook": "Trip" })).unwrap();
    cells("c-2", "s7", json!({ "A1": "9" })).unwrap();
}

/// What is kept was once in one window's own storage: another window offered it again, and nothing could say what waits.
#[test]
fn what_waits_for_keep_is_known_by_file_in_every_window() {
    let t = Together::new();
    for (chat, page, list) in [("waits00001", "notes/Work/A.md", "tasks/Home.md"), ("waits00002", "docs/Work/B.md", "tasks/Shop.md")] {
        t.ask(chat);
        t.write(chat, "w1", page, "one\n");
        t.write(chat, "w2", list, "- [ ] Milk\n");
        t.done(chat);
    }
    let waiting = || {
        let got = t.changes("waiting", json!([0]));
        got["waiting"].as_array().unwrap().iter().map(|w| format!("{} {}", w["conversation"].as_str().unwrap(), w["path"].as_str().unwrap())).collect::<std::collections::BTreeSet<_>>()
    };
    let set = |all: &[&str]| all.iter().map(|s| (*s).to_owned()).collect::<std::collections::BTreeSet<_>>();
    let start = |c: &str| t.turns(c)[0]["start"].as_str().unwrap().to_owned();
    assert!(waiting().is_superset(&set(&["waits00001 notes/Work/A.md", "waits00002 docs/Work/B.md", "waits00002 tasks/Shop.md"])));
    // One file, then an app's part, then all of a turn.
    assert_eq!(t.changes("kept", json!(["waits00002", start("waits00002"), "docs/Work/B.md"]))["ok"], true);
    assert!(!waiting().contains("waits00002 docs/Work/B.md") && waiting().contains("waits00002 tasks/Shop.md"));
    assert_eq!(t.changes("kept", json!(["waits00002", start("waits00002"), "tasks/"]))["ok"], true);
    assert!(waiting().iter().all(|w| w.starts_with("waits00001 ")));
    let kept = t.changes("keptTurns", json!([]));
    assert_eq!(kept["turns"], json!([{ "conversation": "waits00002", "start": start("waits00002"), "kept": ["docs/Work/B.md", "tasks/"] }]));
    // What went back waits no more, and a path out of the workspace is refused.
    assert_eq!(t.changes("undo", json!(["waits00001"]))["ok"], true);
    assert_eq!(waiting(), set(&[]));
    assert_eq!(t.changes("kept", json!(["waits00001", start("waits00001"), "../x"]))["ok"], false);
}

/// Two chats changed one list: the newer one's change is what waits, and once it is kept the older one isn't offered again.
#[test]
fn a_newer_chats_change_takes_the_place_of_an_older_ones() {
    let t = Together::new();
    for (chat, text) in [("older00001", "- [ ] Milk\n"), ("newer00001", "- [ ] Milk\n- [ ] Bread\n")] {
        t.ask(chat);
        t.write(chat, "w1", "tasks/Home.md", text);
        if chat == "older00001" {
            t.write(chat, "w2", "notes/Work/A.md", "one\n");
        }
        t.done(chat);
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    let waiting = || {
        let got = t.changes("waiting", json!([0]));
        got["waiting"].as_array().unwrap().iter().map(|w| format!("{} {}", w["conversation"].as_str().unwrap(), w["path"].as_str().unwrap())).collect::<Vec<_>>()
    };
    assert_eq!(waiting(), ["newer00001 tasks/Home.md", "older00001 notes/Work/A.md"]);
    let start = t.turns("newer00001")[0]["start"].as_str().unwrap().to_owned();
    assert_eq!(t.changes("kept", json!(["newer00001", start, ""]))["ok"], true);
    assert_eq!(waiting(), ["older00001 notes/Work/A.md"]);
}

/// Whatever is renamed or moved is told once, with both paths, whichever app or tool did it: tabs, spaces and recent work follow.
#[test]
fn what_moves_is_told_with_both_paths() {
    let t = Together::new();
    let told = || -> Vec<serde_json::Value> {
        std::mem::take(&mut *t.events.lock().unwrap()).into_iter().filter(|(name, _)| name == "mobius:moved").flat_map(|(_, v)| v["moves"].as_array().cloned().unwrap()).collect()
    };
    let one = |from: &str, to: &str| vec![json!({ "from": from, "to": to })];
    for (path, text) in [("docs/Work/Plan.md", "# Plan\n"), ("notes/Work/A.md", "# A\n")] { t.save(path, text); }
    std::fs::create_dir_all(t.ws.join("sheets/Costs")).unwrap();
    t.save("sheets/Costs/Sheet 1.csv", "Rent,900\n");
    assert_eq!(call(&t.b, "docs", "createNotebook", json!(["Home"]))["name"], "Home");
    told();
    call(&t.b, "docs", "move", json!(["Work/Plan.md", "Home"]));
    assert_eq!(told(), one("docs/Work/Plan.md", "docs/Home/Plan.md"));
    call(&t.b, "docs", "renameNotebook", json!(["Home", "House"]));
    assert_eq!(told(), one("docs/Home", "docs/House"));
    call(&t.b, "sheets", "renameWorkbook", json!(["Costs", "Budget"]));
    assert_eq!(told(), one("sheets/Costs", "sheets/Budget"));
    call(&t.b, "tasks", "createList", json!(["Boat"]));
    call(&t.b, "tasks", "renameList", json!(["Boat", "Ship"]));
    assert_eq!(told(), one("tasks/Boat.md", "tasks/Ship.md"));
    call(&t.b, "files", "rename", json!(["notes/Work/A.md", "B.md"]));
    assert_eq!(told(), one("notes/Work/A.md", "notes/Work/B.md"));
    // One that could not be done tells nothing.
    call(&t.b, "docs", "move", json!(["Work/Gone.md", "House"]));
    assert!(told().is_empty());
    // Mobius's own, and back again with Discard.
    t.ask("c-1");
    t.tool("c-1", "a1", "files.move", json!({ "folder": "docs", "moves": [{ "from": "House/Plan.md", "to": "Work/Plan.md" }] })).unwrap();
    assert_eq!(told(), one("docs/House/Plan.md", "docs/Work/Plan.md"));
    t.done("c-1");
    assert_eq!(t.changes("undo", json!(["c-1"]))["ok"], true);
    assert_eq!(told(), one("docs/Work/Plan.md", "docs/House/Plan.md"));
}

/// A save from a window that still has a thing by its old path goes to the thing where it is now: the old file is not made
/// again, and the new one has the words.
#[test]
fn a_save_to_a_path_that_moved_goes_where_it_moved() {
    let t = Together::new();
    let old = |path: &str| assert!(!t.ws.join(path).exists(), "{path} was made again");
    let said = |path: &str| std::fs::read_to_string(t.ws.join(path)).unwrap();
    t.save("notes/Work/Trip.md", "# Trip\n");
    let base = call(&t.b, "notes", "read", json!(["Work/Trip.md"]))["modified"].clone();
    // Renamed by Mobius while it is open.
    t.ask("c-1");
    t.tool("c-1", "a1", "files.rename", json!({ "folder": "notes/Work", "files": ["Trip.md"], "name": "Holiday" })).unwrap();
    let saved = call(&t.b, "notes", "save", json!(["Work/Trip.md", "# Trip\nPack\n", base]));
    assert_eq!(saved["path"], "Work/Holiday.md", "{saved}");
    assert_eq!(said("notes/Work/Holiday.md"), "# Trip\nPack\n");
    old("notes/Work/Trip.md");
    // What it changed elsewhere since is still not written over.
    assert_eq!(call(&t.b, "notes", "save", json!(["Work/Trip.md", "# Other\n", base]))["conflict"], true);
    // Its folder renamed too, by the person in Files; read under its first name it says where it is.
    call(&t.b, "files", "rename", json!(["notes/Work", "Job"]));
    let read = call(&t.b, "notes", "read", json!(["Work/Trip.md"]));
    assert_eq!((&read["path"], &read["content"]), (&json!("Job/Holiday.md"), &json!("# Trip\nPack\n")));
    // Another page made since with the old name is that page, and a page that is gone is not followed anywhere.
    for folder in ["notes/Work", "code/Site"] { std::fs::create_dir_all(t.ws.join(folder)).unwrap(); }
    t.save("notes/Work/Trip.md", "# Trip, the second\n");
    assert_eq!(call(&t.b, "notes", "read", json!(["Work/Trip.md"]))["content"], "# Trip, the second\n");
    std::fs::remove_file(t.ws.join("notes/Work/Trip.md")).unwrap();
    std::fs::remove_file(t.ws.join("notes/Job/Holiday.md")).unwrap();
    assert_eq!(call(&t.b, "notes", "read", json!(["Work/Trip.md"]))["ok"], false);

    // A file in a project, a workbook, one of its sheets, and a database, each by its own app's names.
    t.save("code/Site/index.html", "<p>one</p>");
    let base = call(&t.b, "code", "read", json!(["Site", "index.html"]))["modified"].clone();
    call(&t.b, "files", "rename", json!(["code/Site/index.html", "home.html"]));
    assert_eq!(call(&t.b, "code", "save", json!(["Site", "index.html", "<p>two</p>", base]))["path"], "home.html");
    assert_eq!(said("code/Site/home.html"), "<p>two</p>");
    old("code/Site/index.html");
    std::fs::create_dir_all(t.ws.join("sheets/Costs")).unwrap();
    t.save("sheets/Costs/Year.csv", "Rent,900\n");
    let version = call(&t.b, "sheets", "read", json!(["Costs", "Year"]))["version"].clone();
    call(&t.b, "files", "rename", json!(["sheets/Costs", "Budget"]));
    call(&t.b, "files", "rename", json!(["sheets/Budget/Year.csv", "2027.csv"]));
    let set = call(&t.b, "sheets", "set", json!(["Costs", "Year", [{ "row": 0, "col": 1, "text": "950" }], version]));
    assert_eq!((&set["workbook"], &set["sheet"]), (&json!("Budget"), &json!("2027")), "{set}");
    assert!(said("sheets/Budget/2027.csv").contains("950"));
    old("sheets/Costs");
}

/// What belongs to a page or a photo goes with it when Mobius renames it, and comes back with Discard.
#[test]
fn what_lies_beside_a_file_goes_with_it_and_comes_back() {
    let t = Together::new();
    let all = ["notes/Work/Trip.md", "notes/Work/Trip files/a.png", "notes/Work/.comments/Trip.json", "notes/.versions/Work/Trip/5.md", "photos/Boat/a.png", "photos/Boat/a.png.edits.json"];
    for path in all {
        std::fs::create_dir_all(t.ws.join(path).parent().unwrap()).unwrap();
        t.save(path, if path.ends_with("Trip.md") { "![x](Trip%20files/a.png)\n" } else { "{}" });
    }
    t.ask("c-1");
    t.tool("c-1", "a1", "files.move", json!({ "folder": "notes/Work", "moves": [{ "from": "Trip.md", "to": "Sail.md" }] })).unwrap();
    t.tool("c-1", "a2", "files.move", json!({ "folder": "photos/Boat", "moves": [{ "from": "a.png", "to": "b.png" }] })).unwrap();
    for path in all {
        let now = path.replace("Trip", "Sail").replace("Boat/a.png", "Boat/b.png");
        assert!(t.ws.join(&now).exists() && !t.ws.join(path).exists(), "{path} to {now}");
    }
    assert_eq!(std::fs::read_to_string(t.ws.join("notes/Work/Sail.md")).unwrap(), "![x](Sail%20files/a.png)\n");
    t.done("c-1");
    assert_eq!(t.changes("undo", json!(["c-1"]))["ok"], true);
    for path in all { assert!(t.ws.join(path).exists(), "{path} came back"); }
    assert_eq!(std::fs::read_to_string(t.ws.join("notes/Work/Trip.md")).unwrap(), "![x](Trip%20files/a.png)\n");
    assert!(!t.ws.join("photos/Boat/b.png.edits.json").exists() && !t.ws.join("notes/Work/Sail files").exists());
}

/// Written on after Mobius renamed it: Discard gives the page its old name with the newer words, and its new comment and
/// picture, and leaves no second page. One Mobius wrote in as well keeps both, as nothing says which words to take.
#[test]
fn a_renamed_page_written_on_gets_its_old_name_back_with_the_newer_words() {
    for (wrote_too, how) in [(false, "undo"), (false, "undoFiles"), (false, "undoStep"), (false, "undoFile"), (true, "undo"), (true, "undoFile")] {
        let t = Together::new();
        for folder in ["notes/Work/Trip files", "notes/Work/.comments"] { std::fs::create_dir_all(t.ws.join(folder)).unwrap(); }
        t.save("notes/Work/Trip.md", "# Trip\n![x](Trip%20files/a.png)\n");
        t.save("notes/Work/Trip files/a.png", "a picture");
        t.save("notes/Work/.comments/Trip.json", "[\"one comment\"]");
        t.ask("c-1");
        if wrote_too { t.tool("c-1", "a0", "files.write", json!({ "path": "notes/Work/Trip.md", "content": "# Mobius's own\n" })).unwrap(); }
        t.tool("c-1", "a1", "files.move", json!({ "folder": "notes/Work", "moves": [{ "from": "Trip.md", "to": "Sail.md" }] })).unwrap();
        t.done("c-1");
        t.save("notes/Work/Sail.md", "# Trip\n![x](Sail%20files/a.png)\nPack ![y](Sail%20files/b.png)\n");
        t.save("notes/Work/Sail files/b.png", "another");
        t.save("notes/Work/.comments/Sail.json", "[\"one comment\",\"two\"]");
        let files = t.changes("lastTurn", json!(["c-1"]))["files"].clone();
        let args = match how { "undo" => json!(["c-1"]), "undoFiles" => json!(["c-1", files]), "undoFile" => json!(["c-1", "notes/Work/Sail.md"]), _ => json!(["c-1", "a1", "files.move", 0]) };
        let done = t.changes(how, args);
        if wrote_too && how == "undoFile" {
            assert_eq!(done["later"], true, "{done}");
            assert!(!t.ws.join("notes/Work/Trip.md").exists(), "refused, so nothing went back");
            continue;
        }
        assert_eq!(done["ok"], true, "{how}: {done}");
        if !wrote_too && (how == "undoFiles" || how == "undoStep") { assert_eq!(done["kept"], json!([]), "{how}"); }
        let said = |p: &str| std::fs::read_to_string(t.ws.join(p)).unwrap_or_default();
        assert_eq!(t.ws.join("notes/Work/Sail.md").exists(), wrote_too);
        if wrote_too {
            assert!(said("notes/Work/Sail.md").contains("Pack"));
            assert_eq!((said("notes/Work/Sail files/a.png"), said("notes/Work/Trip files/a.png")), ("a picture".into(), "a picture".into()));
            continue;
        }
        assert_eq!(said("notes/Work/Trip.md"), "# Trip\n![x](Trip%20files/a.png)\nPack ![y](Trip%20files/b.png)\n");
        assert_eq!((said("notes/Work/Trip files/a.png"), said("notes/Work/Trip files/b.png")), ("a picture".into(), "another".into()));
        assert_eq!(said("notes/Work/.comments/Trip.json"), "[\"one comment\",\"two\"]");
        assert!(!t.ws.join("notes/Work/Sail files").exists() && !t.ws.join("notes/Work/.comments/Sail.json").exists());
    }
}

/// New capitals alone, by Mobius: Discard gives the old ones back, to what lies beside the file too.
#[test]
fn new_capitals_come_back_with_discard() {
    let t = Together::new();
    for folder in ["notes/Work/trip files", "photos/Boat"] { std::fs::create_dir_all(t.ws.join(folder)).unwrap(); }
    t.save("notes/Work/trip.md", "# Trip\n![x](trip%20files/a.png)\nA page with some words on it.\n");
    t.save("notes/Work/trip files/a.png", "a picture");
    t.save("photos/Boat/a.png", "a photo");
    t.save("photos/Boat/a.png.edits.json", "{\"rating\":4}");
    let names = |p: &str| { let mut all: Vec<String> = std::fs::read_dir(t.ws.join(p)).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect(); all.sort(); all };
    t.ask("c-1");
    t.tool("c-1", "a1", "files.move", json!({ "folder": "notes/Work", "moves": [{ "from": "trip.md", "to": "Trip.md" }] })).unwrap();
    t.tool("c-1", "a2", "files.move", json!({ "folder": "photos/Boat", "moves": [{ "from": "a.png", "to": "A.png" }] })).unwrap();
    t.done("c-1");
    assert_eq!((names("notes/Work"), names("photos/Boat")), (vec!["Trip files".into(), "Trip.md".into()], vec!["A.png".into(), "A.png.edits.json".into()]));
    let done = t.changes("undo", json!(["c-1"]));
    assert_eq!(done["ok"], true, "{done}");
    assert_eq!((names("notes/Work"), names("photos/Boat")), (vec!["trip files".into(), "trip.md".into()], vec!["a.png".into(), "a.png.edits.json".into()]));
    assert_eq!(std::fs::read_to_string(t.ws.join("notes/Work/trip.md")).unwrap(), "# Trip\n![x](trip%20files/a.png)\nA page with some words on it.\n");
    // Asked again, there is nothing left of it, and that is said.
    let again = t.changes("undo", json!(["c-1"]));
    assert!(again["ok"] == false && again["error"].as_str().is_some_and(|e| e.contains("already")), "{again}");
}

/// Every file of the workspace with its words, but for the checkpoints' own.
fn all_of(t: &Together) -> std::collections::BTreeMap<String, String> {
    fn walk(dir: &std::path::Path, top: &std::path::Path, out: &mut std::collections::BTreeMap<String, String>) {
        for e in std::fs::read_dir(dir).unwrap().flatten() {
            if e.path().is_dir() { walk(&e.path(), top, out) } else {
                out.insert(e.path().strip_prefix(top).unwrap().to_string_lossy().replace('\\', "/"), std::fs::read_to_string(e.path()).unwrap());
            }
        }
    }
    let mut out = Default::default();
    walk(&t.ws, &t.ws, &mut out);
    out
}

/// Renamed or moved by Mobius, and something else has the old name since: whatever is asked to go back, the thing stays
/// where it is with all that belongs to it, no words are lost, and it is said.
#[test]
fn what_was_moved_stays_whole_when_its_old_name_is_taken() {
    // The files, the move (in its folder), and what takes the old name.
    let cases: &[(&str, &[&str], (&str, &str, &str), &str)] = &[
        ("a note", &["notes/Work/Trip.md", "notes/Work/Trip files/a.png", "notes/Work/.comments/Trip.json", "notes/.versions/Work/Trip/5.md"], ("notes/Work", "Trip.md", "Trip R.md"), "notes/Work/Trip.md"),
        ("a note to another notebook", &["notes/Work/Trip.md", "notes/Work/Trip files/a.png", "notes/Work/.comments/Trip.json", "notes/.versions/Work/Trip/5.md", "notes/Home/x.md"], ("notes", "Work/Trip.md", "Home/Trip.md"), "notes/Work/Trip.md"),
        ("a photo", &["photos/Boat/a.png", "photos/Boat/a.png.edits.json", "photos/Boat/a.png~2.edits.json"], ("photos", "Boat/a.png", "Sea/a.png"), "photos/Boat/a.png"),
        ("a database", &["databases/Shop.sqlite", "databases/Shop.choices.json"], ("databases", "Shop.sqlite", "Store.sqlite"), "databases/Shop.sqlite"),
        ("a workbook", &["sheets/Costs/Year.csv", "sheets/Costs/Rent.csv"], ("sheets", "Costs", "Budget"), "sheets/Costs/New.csv"),
        ("a notebook", &["notes/Work/Trip.md", "notes/Work/Trip files/a.png", "notes/.versions/Work/Trip/5.md", "notes/Work/B.md"], ("notes", "Work", "Job"), "notes/Work/Other.md"),
        ("a film", &["video/a.mp4"], ("video", "a.mp4", "b.mp4"), "video/a.mp4"),
    ];
    for (what, files, (folder, from, to), taken) in cases {
        for how in ["undo", "undoFiles", "undoStep", "undoFile", "undoTurnFile", "rewind"] {
            let t = Together::new();
            for f in *files {
                std::fs::create_dir_all(t.ws.join(f).parent().unwrap()).unwrap();
                t.save(f, &if f.ends_with("Trip.md") { "# Trip\n![x](Trip%20files/a.png)\n".to_owned() } else { format!("the words of {f}\n") });
            }
            t.ask("c-1");
            t.done("c-1");
            t.ask("c-1");
            t.tool("c-1", "a1", "files.move", json!({ "folder": folder, "moves": [{ "from": from, "to": to }] })).unwrap();
            t.done("c-1");
            let said = t.changes("lastTurn", json!(["c-1"]));
            assert!(!t.ws.join(taken).exists(), "{what}: gone from there");
            std::fs::create_dir_all(t.ws.join(taken).parent().unwrap()).unwrap();
            t.save(taken, "someone's new words\n");
            let before = all_of(&t);
            let one = said["files"][0].clone();
            let turns = t.changes("turns", json!(["c-1"]))["turns"].clone();
            let done = match how {
                "undo" => t.changes("undo", json!(["c-1"])),
                "undoFiles" => t.changes("undoFiles", json!(["c-1", said["files"]])),
                "undoStep" => t.changes("undoStep", json!(["c-1", "a1", "files.move", 0])),
                "undoFile" => t.changes("undoFile", json!(["c-1", one])),
                "undoTurnFile" => t.changes("undoTurnFile", json!(["c-1", turns[0]["start"], one, true])),
                _ => t.changes("rewind", json!(["c-1", turns[1]["start"]])),
            };
            assert_eq!(all_of(&t), before, "{what}, {how}: {done}");
            // A film alone is no longer the turn's change once its place is taken: only Undo of it all still answers for it.
            if *what == "a film" && how != "undo" {
                continue;
            }
            // The same sentence every way, naming the thing itself.
            let name = |path: &str| { let last = path.rsplit('/').next().unwrap(); last.trim_end_matches(".md").trim_end_matches(".sqlite").to_owned() };
            let why = if name(from) == name(to) { format!("“{}” stays where it is now, because something else has its old place.", name(to)) } else { format!("“{}” keeps its new name, because something else is called “{}” now.", name(to), name(from)) };
            let said = if done["ok"] == true { &done["said"] } else { &done["error"] };
            assert_eq!(said, &json!(why), "{what}, {how}: {done}");
        }
    }
}

/// What one chat renamed and another chat, or the person, renamed on is one thing: undoing the first makes no second one.
#[test]
fn what_was_renamed_on_since_stays_one_thing() {
    for by_person in [false, true] {
        for (what, folder, from, to, on) in [("a note", "notes/Work", "Trip.md", "R.md", "RR.md"), ("a notebook", "notes", "Work", "R", "RR")] {
            for how in ["undo", "undoFiles", "undoStep", "undoFile", "undoTurnFile", "rewind"] {
                let t = Together::new();
                std::fs::create_dir_all(t.ws.join("notes/Work/Trip files")).unwrap();
                t.save("notes/Work/Trip.md", "# Trip\n![x](Trip%20files/a.png)\n");
                t.save("notes/Work/Trip files/a.png", "a picture");
                t.ask("c-1");
                t.done("c-1");
                t.ask("c-1");
                t.tool("c-1", "a1", "files.move", json!({ "folder": folder, "moves": [{ "from": from, "to": to }] })).unwrap();
                t.done("c-1");
                let said = t.changes("lastTurn", json!(["c-1"]));
                if by_person {
                    let done = call(&t.b, "files", "rename", json!([format!("{folder}/{to}"), on]));
                    assert_eq!(done["ok"], true, "{done}");
                } else {
                    t.ask("c-2");
                    t.tool("c-2", "b1", "files.move", json!({ "folder": folder, "moves": [{ "from": to, "to": on }] })).unwrap();
                    t.done("c-2");
                }
                let before = all_of(&t);
                let one = said["files"].as_array().unwrap().iter().find(|f| f.as_str().unwrap().ends_with(".md")).unwrap().clone();
                let turns = t.changes("turns", json!(["c-1"]))["turns"].clone();
                let done = match how {
                    "undo" => t.changes("undo", json!(["c-1"])),
                    "undoFiles" => t.changes("undoFiles", json!(["c-1", said["files"]])),
                    "undoStep" => t.changes("undoStep", json!(["c-1", "a1", "files.move", 0])),
                    "undoFile" => t.changes("undoFile", json!(["c-1", one])),
                    "undoTurnFile" => t.changes("undoTurnFile", json!(["c-1", turns[0]["start"], one, true])),
                    _ => t.changes("rewind", json!(["c-1", turns[1]["start"]])),
                };
                assert_eq!(all_of(&t), before, "{what}, {how}, {by_person}: {done}");
                let said = if done["ok"] == true { &done["said"] } else { &done["error"] };
                assert_eq!(said, "“RR” stays as it is now, because it was renamed or moved again since.", "{what}, {how}: {done}");
            }
        }
    }
}

/// A move is one change under two names: put back by either, the other is back too.
#[test]
fn both_ends_of_a_move_are_put_back_by_either() {
    let t = Together::new();
    std::fs::create_dir_all(t.ws.join("notes/Work")).unwrap();
    t.save("notes/Work/A.md", "# A\n");
    t.save("notes/Work/B.md", "# B\n");
    t.ask("c-1");
    t.tool("c-1", "a1", "files.move", json!({ "folder": "notes/Work", "moves": [{ "from": "A.md", "to": "A2.md" }, { "from": "B.md", "to": "B2.md" }] })).unwrap();
    t.done("c-1");
    for path in ["notes/Work/A.md", "notes/Work/A2.md"] {
        assert_eq!(t.changes("undoFile", json!(["c-1", path])), json!({ "ok": true }), "{path}");
    }
    for path in ["notes/Work/B2.md", "notes/Work/B.md"] {
        assert_eq!(t.changes("undoFiles", json!(["c-1", [path]]))["ok"], true, "{path}");
    }
    assert!(["A.md", "B.md"].iter().all(|f| t.ws.join("notes/Work").join(f).exists()) && !t.ws.join("notes/Work/A2.md").exists() && !t.ws.join("notes/Work/B2.md").exists());
}

/// A rewind of a rename, undone after the old name's page was renamed on: nothing is lost either way.
#[test]
fn a_rewind_and_its_undo_lose_no_words() {
    let t = Together::new();
    for folder in ["notes/Work", "photos/Boat"] { std::fs::create_dir_all(t.ws.join(folder)).unwrap(); }
    t.save("notes/Work/Trip.md", "# Trip\n");
    t.save("photos/Boat/a.png", "a photo");
    t.save("photos/Boat/a.png.edits.json", "{}");
    t.ask("c-1");
    t.done("c-1");
    for (call, folder, from, to) in [("a1", "notes/Work", "Trip.md", "Two.md"), ("a2", "notes/Work", "Two.md", "Three.md"), ("a3", "photos/Boat", "a.png", "b.png")] {
        t.ask("c-1");
        t.tool("c-1", call, "files.move", json!({ "folder": folder, "moves": [{ "from": from, "to": to }] })).unwrap();
        t.done("c-1");
    }
    t.save("notes/Work/Three.md", "# Trip\nPack\n");
    let moved = all_of(&t);
    let first = t.changes("turns", json!(["c-1"]))["turns"][3]["start"].clone();
    let done = t.changes("rewind", json!(["c-1", first]));
    assert_eq!((&done["ok"], &done["kept"]), (&json!(true), &json!([])), "{done}");
    assert_eq!(all_of(&t).into_iter().collect::<Vec<_>>(), [("notes/Work/Trip.md", "# Trip\nPack\n"), ("photos/Boat/a.png", "a photo"), ("photos/Boat/a.png.edits.json", "{}")].map(|(a, b)| (a.to_owned(), b.to_owned())));
    // Undone with the name it had taken by another: it stays.
    t.save("notes/Work/Three.md", "someone's\n");
    let again = t.changes("undoRewind", json!(["c-1", done["undo"]]));
    assert_eq!(again["ok"], true, "{again}");
    let now = all_of(&t);
    assert_eq!((now["notes/Work/Three.md"].as_str(), now["notes/Work/Trip.md"].as_str()), ("someone's\n", "# Trip\nPack\n"));
    assert_eq!(now["photos/Boat/b.png.edits.json"], moved["photos/Boat/b.png.edits.json"]);
}

/// "Only what I bring in": a chat in one space reads what another space has only once the person attached or opened it there.
#[test]
fn a_chat_in_one_space_reads_anothers_things_only_when_they_are_brought_in() {
    let t = Together::new();
    let space = |name: &str| call(&t.b, "projects", "create", json!([name]))["id"].as_str().unwrap().to_owned();
    let (boat, house) = (space("Boat"), space("House"));
    for folder in ["sheets/Costs", "designs/App", "projects/Boat"] { std::fs::create_dir_all(t.ws.join(folder)).unwrap(); }
    for (path, text) in [("docs/Work/Hull.md", "# Hull\nzebrawood planks\n"), ("notes/Work/Keel.md", "# Keel\nzebrawood too\n"), ("docs/Work/Free.md", "# Free\nzebrawood, in no space\n"), ("projects/Boat/log.md", "zebrawood log\n"), ("designs/App/Sail.json", "{}")] { t.save(path, text); }
    t.save("sheets/Costs/Sheet 1.csv", "Mast,900\n");
    let put = |id: &str, app: &str, r: serde_json::Value, label: &str| { let got = call(&t.b, "projects", "addItem", json!([id, app, r.to_string(), label])); assert!(got["items"].is_array(), "{got}"); };
    put(&boat, "docs", json!({ "app": "docs", "path": "Work/Hull.md" }), "Hull");
    put(&boat, "notes", json!({ "app": "notes", "path": "Work/Keel.md" }), "Keel");
    put(&boat, "sheets", json!({ "app": "sheets", "workbook": "Costs" }), "Costs");
    put(&boat, "design", json!({ "app": "design", "path": "App/Sail.json" }), "Sail");
    call(&t.b, "tasks", "createList", json!(["Rigging"]));
    call(&t.b, "projects", "setDetails", json!([boat, { "list": "Rigging" }]));
    call(&t.b, "projects", "addThread", json!([boat, "main-boat"]));
    call(&t.b, "projects", "addThread", json!([house, "main-house"]));

    let said = |c: &str, tool: &str, args: serde_json::Value| t.tool(c, "x", tool, args).map(|v| v.as_str().unwrap_or_default().to_owned());
    let tries = [("files.read", json!({ "path": "docs/Work/Hull.md" })), ("files.read", json!({ "path": "docs/work/hull.md" })), ("files.read", json!({ "path": "projects/Boat/log.md" })),
        ("files.write", json!({ "path": "notes/Work/Keel.md", "content": "gone" })), ("sheets.read", json!({ "workbook": "Costs" })), ("tasks.list", json!({ "list": "Rigging" })), ("design.edit", json!({ "design": "App/Sail" })),
        ("comments.list", json!({ "page": "docs/Work/Hull.md" })), ("facts.check", json!({ "path": "docs/Work/Hull.md" }))];
    for (tool, args) in &tries {
        let refused = said("main-house", tool, args.clone()).unwrap_err();
        assert!(refused.contains("Boat") && refused.contains("attaches or opens it"), "{tool} {args}: {refused}");
        for c in ["main-boat", "main-free"] {
            assert!(said(c, tool, args.clone()).err().is_none_or(|e| !e.contains("attaches or opens it")), "{tool} in {c}");
        }
    }
    t.save("notes/Work/Keel.md", "# Keel\nzebrawood too\n");
    // What is in no space is read as before, and what looks through everything leaves the other space's out and says so.
    assert!(said("main-house", "files.read", json!({ "path": "docs/Work/Free.md" })).unwrap().contains("zebrawood"));
    for tool in ["files.search", "notes.search", "search.everything"] {
        let found = said("main-house", tool, json!({ "query": "zebrawood" })).unwrap_or_default();
        assert!(!found.contains("Hull") && !found.contains("Keel") && !found.contains("log.md"), "{tool}: {found}");
        assert!(said("main-boat", tool, json!({ "query": "zebrawood" })).unwrap().contains("Keel"), "{tool}");
    }
    let found = said("main-house", "search.everything", json!({ "query": "zebrawood" })).unwrap();
    assert!(found.contains("Free") && found.contains("other spaces"), "{found}");
    let lists = |c: &str| said(c, "tasks.list", json!({})).unwrap();
    assert!(!lists("main-house").contains("Rigging") && lists("main-house").contains("Inbox") && lists("main-boat").contains("Rigging"));

    // Attached, or open beside the message, it is read there from then on, and only there; the rest stays closed.
    call(&t.b, "projects", "addThread", json!([house, "main-other"]));
    assert_eq!(call(&t.b, "agent", "send", json!(["main-house", "Look at this", [{ "kind": "file", "title": "Hull", "source": "docs/Work/Hull.md", "text": "# Hull" }]]))["ok"], true);
    assert!(said("main-house", "files.read", json!({ "path": "docs/Work/Hull.md" })).unwrap().contains("planks"));
    assert!(said("main-house", "files.read", json!({ "path": "notes/Work/Keel.md" })).is_err());
    assert!(said("main-other", "files.read", json!({ "path": "docs/Work/Hull.md" })).is_err());
    call(&t.b, "files", "rename", json!(["docs/Work/Hull.md", "Body.md"]));
    assert!(said("main-house", "files.read", json!({ "path": "docs/Work/Body.md" })).unwrap().contains("planks"));
}

/// A step that wrote when the power went, before what it wrote was on the turn's list: it is listed and can be put back.
#[test]
fn a_turn_cut_off_at_its_end_is_still_offered() {
    let t = Together::new();
    t.save("docs/Work/Old.md", "old\n");
    t.ask("c-1");
    t.write("c-1", "a1", "docs/Work/A.md", "one\n");
    t.write("c-1", "a2", "docs/Work/Old.md", "new\n");
    t.files("c-1");
    // Without what the steps' own notes say, as when it goes in the moment after they wrote.
    let t = t.cut_off(|dir| {
        let file = dir.join("turn-history.json");
        let mut turns: serde_json::Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        let turn = &mut turns["c-1"][0];
        assert!(turn["end"].is_null() && turn["wrote"].as_array().unwrap().len() == 2, "{turn}");
        turn["wrote"] = json!([]);
        let note = json!({ "steps": { "7": { "conversation": "c-1", "turn": turn["start"], "before": turn["start"], "began": std::time::SystemTime::now() } } });
        std::fs::write(&file, turns.to_string()).unwrap();
        std::fs::write(dir.join("under-way.json"), note.to_string()).unwrap();
    });
    let waiting = t.changes("waiting", json!([0]));
    let mut paths: Vec<&str> = waiting["waiting"].as_array().unwrap().iter().map(|w| w["path"].as_str().unwrap()).collect();
    paths.sort_unstable();
    assert_eq!(paths, ["docs/Work/A.md", "docs/Work/Old.md"], "{waiting}");
    assert_eq!(t.changes("undo", json!(["c-1"])), json!({ "ok": true, "kept": [] }));
    assert_eq!((t.says("docs/Work/A.md"), t.says("docs/Work/Old.md").as_deref()), (None, Some("old\n")));
}

/// A turn whose steps were all listed, cut off before its end: listed too, and one that changed nothing is not.
#[test]
fn a_turn_that_never_ended_is_over_at_the_next_start() {
    let t = Together::new();
    t.ask("c-1");
    t.write("c-1", "a1", "docs/Work/A.md", "one\n");
    t.ask("c-2");
    t.files("c-1");
    let t = t.cut_off(|_| ());
    let waiting = t.changes("waiting", json!([0]));
    assert_eq!(waiting["waiting"].as_array().unwrap().iter().map(|w| w["path"].clone()).collect::<Vec<_>>(), ["docs/Work/A.md"], "{waiting}");
    // What the person writes from now on is theirs.
    t.save("docs/Work/Mine.md", "mine\n");
    assert_eq!(t.changes("undoFiles", json!(["c-1", ["docs/Work/A.md"]]))["ok"], true);
    assert_eq!((t.says("docs/Work/A.md"), t.says("docs/Work/Mine.md").as_deref()), (None, Some("mine\n")));
}

/// Twenty notes, and the power gone right after the last one was on disk: nineteen are on the turn's list, and the last
/// one is found by the note its step wrote before it began.
#[test]
fn the_last_file_of_a_turn_cut_off_is_offered_with_the_rest() {
    let t = Together::new();
    let name = |i: u32| format!("notes/Work/{i:02}.md");
    t.ask("c-1");
    for i in 1..20 { t.write("c-1", &format!("a{i}"), &name(i), "one\n"); }
    t.files("c-1");
    let data = t._dir.path().to_path_buf();
    let note = std::thread::scope(|s| {
        let file = data.join("under-way.json");
        let read = s.spawn(move || {
            let start = Instant::now();
            while start.elapsed() < Duration::from_secs(10) {
                if let Some(v) = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok()).filter(|v| v["steps"].as_object().is_some_and(|m| !m.is_empty())) {
                    return Some(v);
                }
            }
            None
        });
        t.write("c-1", "a20", &name(20), "one\n");
        read.join().unwrap().expect("a step is written down before it begins")
    });
    t.files("c-1");
    let t = t.cut_off(|dir| {
        let file = dir.join("turn-history.json");
        let mut turns: serde_json::Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        turns["c-1"][0]["wrote"].as_array_mut().unwrap().retain(|w| w["path"] != name(20).as_str());
        assert_eq!(turns["c-1"][0]["wrote"].as_array().unwrap().len(), 19);
        std::fs::write(&file, turns.to_string()).unwrap();
        std::fs::write(dir.join("under-way.json"), note.to_string()).unwrap();
    });
    let waiting = t.changes("waiting", json!([0]));
    let mut paths: Vec<&str> = waiting["waiting"].as_array().unwrap().iter().map(|w| w["path"].as_str().unwrap()).collect();
    paths.sort_unstable();
    assert_eq!(paths, (1..=20).map(name).collect::<Vec<_>>());
    assert_eq!(t.changes("undo", json!(["c-1"])), json!({ "ok": true, "kept": [] }));
    assert!((1..=20).all(|i| t.says(&name(i)).is_none()));
}

/// Rewind, its Undo and Undo itself, cut off with some of the files back: the next start puts back the rest, and nothing else.
#[test]
fn what_was_being_put_back_goes_back_whole_at_the_next_start() {
    for how in ["undo", "rewind", "undoRewind"] {
        let t = Together::new();
        let name = |i: u32| format!("docs/Work/{i}.md");
        for i in 0..6 { t.save(&name(i), "old\n"); }
        t.ask("c-1");
        t.done("c-1");
        t.ask("c-1");
        for i in 0..6 { t.write("c-1", &format!("a{i}"), &name(i), "new\n"); }
        t.tool("c-1", "m", "files.move", json!({ "folder": "docs/Work", "moves": [{ "from": "5.md", "to": "Five.md" }] })).unwrap();
        t.done("c-1");
        // The person's own, since.
        t.save(&name(4), "mine\n");
        let turns = t.changes("turns", json!(["c-1"]))["turns"].clone();
        let (last, first) = (turns[0]["start"].clone(), turns[1]["start"].clone());
        let data = t._dir.path().to_path_buf();
        // What is on disk while it is under way, and which files it had done by then.
        let (args, half, done) = match how {
            "undo" => (json!(["c-1"]), "old\n", "old\n"),
            "rewind" => (json!(["c-1", first]), "old\n", "old\n"),
            _ => {
                let undo = t.changes("rewind", json!(["c-1", first]))["undo"].clone();
                (json!(["c-1", undo]), "new\n", "new\n")
            }
        };
        let mut note = json!({ "method": how, "args": args, "turn": last });
        if how == "undoRewind" {
            // As Mobius writes it itself: seen by asking and reading the file at its first note.
            let seen = std::thread::scope(|s| {
                let file = data.join("under-way.json");
                let read = s.spawn(move || {
                    let start = Instant::now();
                    while start.elapsed() < Duration::from_secs(10) {
                        if let Some(v) = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok()).filter(|v| v["back"]["method"] == "undoRewind") {
                            return Some(v["back"].clone());
                        }
                    }
                    None
                });
                assert_eq!(t.changes("undoRewind", args.clone())["ok"], true);
                read.join().unwrap()
            });
            note = seen.expect("it is written down before it begins");
            assert_eq!(t.says(&name(1)).as_deref(), Some("new\n"));
        }
        let t = t.cut_off(|dir| {
            // Half of it back.
            for i in 0..3 { std::fs::write(dir.join("workspace").join(name(i)), half).unwrap(); }
            if how == "undoRewind" {
                for i in 3..4 { std::fs::write(dir.join("workspace").join(name(i)), "old\n").unwrap(); }
            }
            std::fs::write(dir.join("under-way.json"), json!({ "back": note }).to_string()).unwrap();
        });
        for i in 0..4 { assert_eq!(t.says(&name(i)).as_deref(), Some(done), "{how}: {i}"); }
        assert_eq!(t.says(&name(4)).as_deref(), Some("mine\n"), "{how}");
        let five = if how == "undoRewind" { (None, Some("new\n".to_owned())) } else { (Some("old\n".to_owned()), None) };
        assert_eq!((t.says(&name(5)), t.says("docs/Work/Five.md")), five, "{how}");
        assert_eq!(t.turns("c-1").len(), if how == "rewind" { 1 } else { 2 }, "{how}");
        assert_eq!(std::fs::read_to_string(data.join("under-way.json")).unwrap().contains("method"), false, "{how}: done with");
    }
}
