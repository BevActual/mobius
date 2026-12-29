//! Several chats and the person at work in one workspace at the same time: each takes back only what is its own.
use super::*;

/// Two chats and the person at work in one workspace at the same time.
struct Together {
    b: Bridge,
    ws: std::path::PathBuf,
    _dir: tempfile::TempDir,
    _core: Arc<CoreProcess>,
}

impl Together {
    fn new() -> Together {
        let (b, core, _events, dir) = bridge_in(tempfile::tempdir().unwrap());
        let ws = dir.path().join("workspace");
        for folder in ["notes/Work", "docs/Work"] {
            std::fs::create_dir_all(ws.join(folder)).unwrap();
        }
        Together { b, ws, _dir: dir, _core: core }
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
