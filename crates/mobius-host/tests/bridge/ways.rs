//! Try it both ways, through the bridge (docs/design/both-ways.md).
use super::*;

/// Try it both ways: a space's document and workbook are changed in a chat of the space, seen both ways in the window,
/// and one way is kept.
#[test]
fn asked_from_the_menu_the_other_way_is_there_before_the_model_begins() {
    let (b, _c, _events, dir) = bridge_in(tempfile::tempdir().unwrap());
    let page = dir.path().join("workspace/docs/Work/Plan.md");
    std::fs::create_dir_all(page.parent().unwrap()).unwrap();
    std::fs::write(&page, "# Plan\n\nPacks arrive on 14 January.\n").unwrap();
    let space = call(&b, "projects", "create", json!(["Boat house"]))["id"].as_str().unwrap().to_owned();
    call(&b, "projects", "addItem", json!([space, "docs", r#"{"app":"docs","path":"Work/Plan.md"}"#, "Plan"]));
    let send = |chat: &str, text: &str, options: serde_json::Value| call(&b, "agent", "send", json!([chat, text, null, options]));
    let tool = |name: &str, args: serde_json::Value| b.host_request("host.tool", &json!({ "conversation": "c1", "tool": name, "arguments": args })).map(|v| v.as_str().unwrap().to_owned());
    let ways = || call(&b, "ways", "of", json!([space]))["ways"].as_array().unwrap().iter().map(|w| w["name"].as_str().unwrap().to_owned()).collect::<Vec<_>>();

    // Outside a space nothing is sent, so nothing real can change either.
    let refused = send("c1", "What if it moves to March?", json!({ "way": true }));
    assert!(refused["ok"] == false && refused["error"].as_str().unwrap().contains("not in a space"), "{refused}");
    call(&b, "projects", "addThread", json!([space, "c1"]));
    // Ask mode changes nothing, so it needs no copy.
    assert_eq!(send("c1", "What if it moves to March?", json!({ "way": true, "ask": true }))["ok"], true);
    assert!(ways().is_empty());

    // A model that never thinks of ways.start: its change lands in the copy.
    assert_eq!(send("c1", "What if it moves to March?", json!({ "way": true }))["ok"], true);
    assert_eq!(ways(), ["To March"]);
    tool("files.edit", json!({ "path": "docs/Work/Plan.md", "old": "14 January", "new": "11 March" })).unwrap();
    assert!(std::fs::read_to_string(&page).unwrap().contains("14 January"));
    // One that does names the same way. Called again, it starts a second.
    assert!(tool("ways.start", json!({ "name": "In March" })).unwrap().contains("Trying \"In March\""));
    assert_eq!(ways(), ["In March"]);
    assert!(tool("files.read", json!({ "path": "docs/Work/Plan.md" })).unwrap().contains("11 March"));
    tool("ways.start", json!({ "name": "In June" })).unwrap();
    assert_eq!(ways().len(), 2);
    let full = send("c1", "What if it is cheaper?", json!({ "way": true }));
    assert!(full["ok"] == false && full["error"].as_str().unwrap().contains("Two other ways"), "{full}");
}

#[test]
fn a_space_is_tried_another_way_and_only_keeping_it_changes_the_real_files() {
    let (b, _c, events, dir) = bridge_in(tempfile::tempdir().unwrap());
    let root = dir.path().join("workspace");
    let put = |path: &str, text: &str| {
        std::fs::create_dir_all(root.join(path).parent().unwrap()).unwrap();
        std::fs::write(root.join(path), text).unwrap();
    };
    put("docs/Work/Plan.md", "# Plan\n\nPacks arrive on 14 January.\n");
    put("sheets/Budget/Sheet 1.csv", "Item,Cost\nCrew,1200\n");
    let real = |path: &str| std::fs::read_to_string(root.join(path)).unwrap();
    let space = call(&b, "projects", "create", json!(["Boat house"]))["id"].as_str().unwrap().to_owned();
    call(&b, "projects", "addItem", json!([space, "docs", r#"{"app":"docs","path":"Work/Plan.md"}"#, "Plan"]));
    call(&b, "projects", "addItem", json!([space, "sheets", r#"{"app":"sheets","workbook":"Budget"}"#, "Budget"]));
    let tool = |chat: &str, name: &str, args: serde_json::Value| b.host_request("host.tool", &json!({ "conversation": chat, "tool": name, "arguments": args })).map(|v| v.as_str().unwrap().to_owned());

    assert!(tool("c1", "ways.start", json!({ "name": "In March" })).unwrap_err().contains("not in a space"));
    call(&b, "projects", "addThread", json!([space, "c1"]));
    let started = tool("c1", "ways.start", json!({ "name": "In March" })).unwrap();
    assert!(started.contains("docs/Work/Plan.md") && started.contains("sheets/Budget"), "{started}");
    let edit = json!({ "path": "docs/Work/Plan.md", "old": "14 January", "new": "11 March" });
    tool("c1", "files.edit", edit).unwrap();
    tool("c1", "sheets.write", json!({ "workbook": "Budget", "sheet": "Sheet 1", "cells": { "B2": "900" } })).unwrap();
    assert!(tool("c1", "files.read", json!({ "path": "docs/Work/Plan.md" })).unwrap().contains("11 March"));
    assert!(real("docs/Work/Plan.md").contains("14 January") && real("sheets/Budget/Sheet 1.csv").contains("1200"));
    // Another chat still has the real ones, and nothing else can be changed from this one.
    assert!(tool("c2", "files.read", json!({ "path": "docs/Work/Plan.md" })).unwrap().contains("14 January"));
    for (name, args) in [("calendar.suggest", json!({ "title": "x", "start": "2026-03-11", "weekday": "Wednesday", "why": "y" })), ("files.write", json!({ "path": "code/site/a.txt", "content": "x" })), ("files.move", json!({ "path": "docs/Work/Plan.md", "to": "docs/Other/Plan.md" }))] {
        assert!(tool("c1", name, args).unwrap_err().contains("In March"), "{name}");
    }
    let compared = tool("c1", "ways.compare", json!({ "facts": [{ "name": "Cost", "planned": "€1,200", "this": "€900" }] })).unwrap();
    assert!(compared.contains("11 March"), "{compared}");

    // The window: real until it shows the way, and then the same calls give that way's files.
    let read = || call(&b, "docs", "read", json!(["Work/Plan.md"]));
    let way = call(&b, "ways", "of", json!([space]))["ways"][0]["id"].as_str().unwrap().to_owned();
    let was = read();
    assert!(was["content"].as_str().unwrap().contains("14 January") && was["way"].is_null());
    call(&b, "ways", "show", json!([way]));
    let now = read();
    assert!(now["content"].as_str().unwrap().contains("11 March"));
    assert_eq!(now["way"]["name"], "In March");
    assert_eq!(call(&b, "sheets", "read", json!(["Budget", "Sheet 1"]))["cells"][1][1], "900");
    assert_eq!(call(&b, "docs", "save", json!(["Work/Plan.md", "typed before the switch", was["modified"]]))["conflict"], true);
    let typed = now["content"].as_str().unwrap().replace("# Plan", "# Plan for spring");
    assert!(call(&b, "docs", "save", json!(["Work/Plan.md", typed, now["modified"]]))["modified"].is_number());
    assert!(call(&b, "docs", "list", json!([])).to_string().contains("Plan for spring"));
    assert_eq!(call(&b, "docs", "trash", json!(["Work/Plan.md"]))["ok"], false);
    assert!(real("docs/Work/Plan.md").contains("# Plan\n"));
    call(&b, "ways", "show", json!([null]));
    assert!(read()["content"].as_str().unwrap().contains("14 January"));

    let kept = call(&b, "ways", "keep", json!([way, []]));
    assert_eq!(kept["written"], json!(["docs/Work/Plan.md", "sheets/Budget"]), "{kept}");
    assert_eq!(real("docs/Work/Plan.md"), "# Plan for spring\n\nPacks arrive on 11 March.\n");
    assert!(real("sheets/Budget/Sheet 1.csv").contains("900"));
    assert!(events.lock().unwrap().iter().any(|(n, _)| n == "mobius:ways-changed"));
    // Kept: the chat is back on the real files, and the other way can be put back.
    tool("c1", "files.edit", json!({ "path": "docs/Work/Plan.md", "old": "spring", "new": "summer" })).unwrap();
    assert!(real("docs/Work/Plan.md").contains("summer"));
    assert_eq!(call(&b, "ways", "of", json!([space]))["ways"][0]["name"], "As planned");

    call(&b, "projects", "remove", json!([space]));
    assert_eq!(call(&b, "ways", "of", json!([space]))["ways"], json!([]));
}

/// The same for what a space holds of Slides, Design, Whiteboard and Tasks.
#[test]
fn a_spaces_deck_design_board_and_tasks_are_tried_another_way_too() {
    let (b, _c, events, dir) = bridge_in(tempfile::tempdir().unwrap());
    let root = dir.path().join("workspace");
    let put = |path: &str, text: &str| {
        std::fs::create_dir_all(root.join(path).parent().unwrap()).unwrap();
        std::fs::write(root.join(path), text).unwrap();
    };
    let files = [
        ("slides/Work/Pitch.md", "## Open in January\n\n- Four people\n"),
        ("designs/Work/App.json", r##"{"version":1,"styles":[],"frames":[{"id":"f1","name":"Home","x":0,"y":0,"w":390,"h":844,"fill":"#ffffff","children":[{"id":"n1","type":"text","name":"Title","x":20,"y":20,"w":300,"h":40,"text":"Open in January","size":20}]}]}"##),
        ("boards/Work/Ideas.json", r#"{"version":1,"items":[{"id":"s1","type":"sticky","x":0,"y":0,"w":160,"h":160,"color":"yellow","text":"Open in January"}]}"#),
        ("tasks/Build.md", "# Build\n\n- [ ] Order the packs (due 2026-01-14)\n"),
        ("tasks/Home.md", "# Home\n\n- [ ] Tea\n"),
    ];
    for (path, text) in files {
        put(path, text);
    }
    let real = |path: &str| std::fs::read_to_string(root.join(path)).unwrap();
    let space = call(&b, "projects", "create", json!(["Boat house"]))["id"].as_str().unwrap().to_owned();
    for (app, held) in [("slides", "Work/Pitch.md"), ("design", "Work/App.json"), ("board", "Work/Ideas.json")] {
        call(&b, "projects", "addItem", json!([space, app, json!({ "app": app, "path": held }).to_string(), held]));
    }
    call(&b, "projects", "setDetails", json!([space, { "list": "Build" }]));
    call(&b, "projects", "addThread", json!([space, "c1"]));
    let tool = |name: &str, args: serde_json::Value| b.host_request("host.tool", &json!({ "conversation": "c1", "tool": name, "arguments": args })).map(|v| v.as_str().unwrap().to_owned());

    let started = tool("ways.start", json!({ "name": "In March" })).unwrap();
    for held in ["slides/Work/Pitch.md", "designs/Work/App.json", "boards/Work/Ideas.json", "tasks/Build.md"] {
        assert!(started.contains(held), "{held}: {started}");
    }
    tool("files.edit", json!({ "path": "slides/Work/Pitch.md", "old": "January", "new": "March" })).unwrap();
    assert!(!tool("files.edit", json!({ "path": "boards/Work/Ideas.json", "old": "January", "new": "March" })).unwrap().contains("Check ("));
    // What a change left wrong comes back here too.
    let on_top = tool("files.edit", json!({ "path": "boards/Work/Ideas.json", "old": "March\"}", "new": "March\"},{\"id\":\"s2\",\"type\":\"sticky\",\"x\":20,\"y\":0,\"w\":160,\"h\":160,\"color\":\"yellow\",\"text\":\"Boats\"}" })).unwrap();
    assert!(on_top.contains("lies on top of"), "{on_top}");
    tool("design.edit", json!({ "design": "Work/App", "update": [{ "id": "n1", "set": { "text": "Open in March" } }] })).unwrap();
    tool("tasks.update", json!({ "list": "Build", "task": "Order the packs", "due": "2026-03-11" })).unwrap();
    // A list the space does not hold is copied when it is first changed; one that is not there stays an error.
    tool("tasks.add", json!({ "list": "Home", "tasks": [{ "text": "Coffee" }, { "text": "Milk" }] })).unwrap();
    assert!(tool("tasks.update", json!({ "list": "Nowhere", "task": "Tea", "done": true })).is_err());
    assert!(tool("design.edit", json!({ "design": "Work/None", "remove": ["n1"] })).unwrap_err().contains("no design"));
    for (path, text) in files {
        assert_eq!(real(path), text, "nothing real changes");
    }
    let all = tool("tasks.list", json!({})).unwrap();
    assert!(all.contains("2026-03-11") && !all.contains("2026-01-14") && all.contains("Milk"), "{all}");
    assert!(tool("tasks.list", json!({ "list": "Build" })).unwrap().contains("2026-03-11"));

    let way = call(&b, "ways", "of", json!([space]))["ways"][0]["id"].as_str().unwrap().to_owned();
    let due = || call(&b, "tasks", "read", json!(["Build"]))["tasks"][0]["due"].clone();
    assert_eq!(due(), "2026-01-14");
    events.lock().unwrap().clear();
    call(&b, "ways", "show", json!([way]));
    assert!(events.lock().unwrap().iter().any(|(n, _)| n == "mobius:tasks-changed"), "what shows tasks reads them again");
    assert_eq!(due(), "2026-03-11");
    let lists = call(&b, "tasks", "lists", json!([]));
    assert_eq!(lists.as_array().unwrap().iter().find(|l| l["name"] == "Home").unwrap()["open"], 3);
    for (app, path) in [("slides", "Work/Pitch.md"), ("designs", "Work/App.json"), ("boards", "Work/Ideas.json")] {
        let read = call(&b, app, "read", json!([path]));
        assert!(read["content"].as_str().unwrap().contains("Open in March") && read["way"]["name"] == "In March", "{app}: {read}");
    }
    assert!(call(&b, "slides", "list", json!([])).to_string().contains("Pitch"));
    for (method, args) in [("renameList", json!(["Build", "Barn"])), ("deleteList", json!(["Build"])), ("move", json!(["Build", 2, "Order the packs", "Inbox"]))] {
        assert!(call(&b, "tasks", method, args)["message"].as_str().unwrap().contains("Switch to As planned"), "{method}");
    }
    assert!(call(&b, "designs", "saveSite", json!(["Work/App.json", "app", {}]))["message"].as_str().unwrap().contains("Switch to As planned"));
    // Ticked off by the person, this way.
    assert!(call(&b, "tasks", "update", json!(["Build", 2, "Order the packs", { "done": true }]))["tasks"].is_array());
    assert_eq!(real("tasks/Build.md"), files[3].1);

    let rows = call(&b, "ways", "compare", json!([way]))["rows"].clone();
    let said = |path: &str| rows.as_array().unwrap().iter().find(|r| r["path"] == path).map(|r| (r["planned"].clone(), r["this"].clone())).unwrap();
    assert_eq!(said("tasks/Build.md"), (json!("Order the packs, due January 14"), json!("Order the packs, due March 11, done")));
    assert_eq!(said("designs/Work/App.json"), (json!("Open in January"), json!("Open in March")));
    assert_eq!(said("tasks/Home.md"), (json!(""), json!("Coffee")));
    let kept = call(&b, "ways", "keep", json!([way, []]));
    assert_eq!(kept["written"].as_array().unwrap().len(), 5, "{kept}");
    for path in ["slides/Work/Pitch.md", "designs/Work/App.json", "boards/Work/Ideas.json"] {
        assert!(real(path).contains("Open in March"), "{path}");
    }
    assert!(real("tasks/Build.md").contains("- [x] Order the packs (due 2026-03-11)"), "{}", real("tasks/Build.md"));
}

/// Events are laid over the real calendar while a way is tried, and an email waits with it.
#[test]
fn a_spaces_events_are_tried_another_way_and_whoever_must_hear_of_it_is_written_to_in_drafts() {
    let (b, _c, events, dir) = bridge_in(tempfile::tempdir().unwrap());
    let root = dir.path().join("workspace");
    let space = call(&b, "projects", "create", json!(["Build"]))["id"].as_str().unwrap().to_owned();
    call(&b, "projects", "addThread", json!([space, "c1"]));
    let tool = |name: &str, args: serde_json::Value| b.host_request("host.tool", &json!({ "conversation": "c1", "tool": name, "arguments": args })).map(|v| v.as_str().unwrap().to_owned());
    let guests = json!([{ "name": "Mei", "email": "mei@example.com" }]);
    let test = call(&b, "calendar", "add", json!(["Calendar", { "title": "Crash test", "start": "2027-01-14T09:00", "attendees": guests }]))["id"].as_str().unwrap().to_owned();
    call(&b, "calendar", "add", json!(["Calendar", { "title": "Tea", "start": "2027-01-15T15:00" }]));
    let file = root.join("calendar/Calendar.ics");
    let before = std::fs::read_to_string(&file).unwrap();

    tool("ways.start", json!({ "name": "In March" })).unwrap();
    events.lock().unwrap().clear();
    tool("calendar.update", json!({ "calendar": "Calendar", "id": test, "start": "2027-03-11T09:00" })).unwrap();
    assert!(events.lock().unwrap().iter().any(|(n, v)| n == "mobius:calendar-changed" && v["calendar"] == "Calendar"));
    assert!(tool("calendar.list", json!({ "from": "2027-03-11", "to": "2027-03-11" })).unwrap().contains("Crash test"));
    assert!(tool("calendar.suggest", json!({ "title": "Prepare", "start": "2027-03-10", "weekday": "Wednesday", "why": "Before the test" })).is_err());
    assert!(tool("mail.draft", json!({ "body": "Hi" })).unwrap_err().contains("whom"));
    let said = tool("mail.draft", json!({ "to": "sled@example.com", "subject": "The sled", "body": "Could we move it to March 11?" })).unwrap();
    assert!(said.contains("only if the person keeps"), "{said}");
    assert_eq!(std::fs::read_to_string(&file).unwrap(), before);
    assert_eq!(call(&b, "mail", "drafts", json!([])).as_array().unwrap().len(), 0);

    let way = call(&b, "ways", "of", json!([space]))["ways"][0]["id"].as_str().unwrap().to_owned();
    events.lock().unwrap().clear();
    call(&b, "ways", "show", json!([way]));
    assert!(events.lock().unwrap().iter().any(|(n, _)| n == "mobius:calendar-changed"));
    let march = ["2027-03-01", "2027-03-31"];
    // Calendar shows this way; whatever else asks (an alert, an email's event) is told what is real.
    assert_eq!(call(&b, "calendar", "shown", json!(["events", march[0], march[1]]))[0]["way"], true);
    assert_eq!(call(&b, "calendar", "events", json!(march)).as_array().unwrap().len(), 0);
    let made = call(&b, "calendar", "shown", json!(["add", "Calendar", { "title": "Collect the sled", "start": "2027-03-10" }]));
    assert_eq!(made["title"], "Collect the sled");
    assert_eq!(std::fs::read_to_string(&file).unwrap(), before);

    let rows = call(&b, "ways", "compare", json!([way]))["rows"].clone();
    assert_eq!((rows[0]["path"].clone(), rows[0]["planned"].clone(), rows[0]["this"].clone(), rows[0]["count"].clone()), (json!("calendar/Calendar.ics"), json!("Crash test, January 14"), json!("March 11"), json!(2)));
    let plan = call(&b, "ways", "plan", json!([way]));
    assert_eq!(plan["changes"][0]["said"], "1 event moves, 1 is new");
    assert_eq!(plan["drafts"][0]["to"], "sled@example.com");
    let kept = call(&b, "ways", "keep", json!([way, [], []]));
    assert_eq!((kept["written"].clone(), kept["notDrafted"].clone()), (json!(["calendar/Calendar.ics"]), json!([])), "{kept}");
    let real = call(&b, "calendar", "events", json!(march));
    assert_eq!(real.as_array().unwrap().iter().map(|e| e["title"].as_str().unwrap()).collect::<Vec<_>>(), ["Collect the sled", "Crash test"]);
    // Mobius's own email, and one to the guest nobody wrote to: both only drafts.
    let drafts = call(&b, "mail", "drafts", json!([]));
    let mut to: Vec<&str> = drafts.as_array().unwrap().iter().map(|d| d["to"].as_str().unwrap()).collect();
    to.sort_unstable();
    assert_eq!(to, ["mei@example.com", "sled@example.com"], "{drafts}");
    assert!(drafts.to_string().contains("Crash test moves to March 11"));
}
