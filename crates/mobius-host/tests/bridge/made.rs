//! Cards Mobius makes: what is on them is real, or it is not shown.
use super::*;

/// A made card holds the person's own things: a row that names none, or a day with nothing on it, is refused.
#[test]
fn a_made_card_is_of_real_things_or_is_not_shown() {
    let (b, _c, _events, dir) = bridge_in(tempfile::tempdir().unwrap());
    std::fs::create_dir_all(dir.path().join("workspace/tasks")).unwrap();
    std::fs::write(dir.path().join("workspace/tasks/Launch.md"), "# Launch\n\n- [ ] Film cut\n").unwrap();
    // Each try in a thread of its own, as three refused in a row in one end the trying.
    let threads = std::cell::Cell::new(0);
    let on = |on: &str, rows: serde_json::Value| b.host_request("host.tool", &json!({ "conversation": format!("t{}", threads.replace(threads.get() + 1)), "tool": "show.card", "arguments": { "title": "Launch", "on": on, "rows": rows } })).map(|v| v.as_str().unwrap().to_owned());
    let card = |rows| on("desk", rows);
    for (rows, says) in [
        (json!([{ "text": "Checklist", "note": "In progress" }]), "where you found it"),
        (json!([{ "text": "Film cut", "open": "tasks/Launch/film" }, { "text": "Van", "open": "tasks/Launch/van" }]), "or call it again with only these: \"Film cut\"."),
        (json!([{ "text": "Crash test", "open": "calendar/2031-01-08" }]), "nothing is in the calendar"),
        (json!([{ "text": "Plan", "open": "docs/Work/Plan.md" }]), "no such file"),
    ] {
        let said = on("answer", rows.clone()).unwrap_err();
        assert!(said.contains(says), "{rows}: {said}");
    }
    // On the Desk the right rows are shown and the wrong one is named; with nothing right there is no card.
    card(json!([{ "text": "Van", "open": "tasks/Launch/van" }])).unwrap_err();
    assert_eq!(call(&b, "made", "list", json!([])), json!([]));
    // What is left when the only real-looking row was wrong is no card: an empty day, a tick of its own, a button.
    let left = |more: serde_json::Value| {
        let mut args = json!({ "title": "Launch", "on": "desk", "rows": [{ "text": "Van", "open": "tasks/Launch/van" }] });
        for (k, v) in more.as_object().unwrap() { args[k] = v.clone(); }
        b.host_request("host.tool", &json!({ "conversation": "c1", "tool": "show.card", "arguments": args }))
    };
    left(json!({ "shows": { "from": "calendar/day", "of": "today" }, "buttons": ["Plan it"] })).unwrap_err();
    left(json!({ "rows": [{ "text": "Van", "open": "tasks/Launch/van" }, { "text": "Pack", "done": false }] })).unwrap_err();
    assert_eq!(call(&b, "made", "list", json!([])), json!([]));
    left(json!({ "shows": { "from": "tasks/list", "of": "Launch" } })).unwrap();
    let said = card(json!([{ "text": "Launch day", "open": "desk" }, { "text": "Film cut", "open": "tasks/Launch/film" }])).unwrap();
    assert!(said.contains("Left out: \"Launch day\""), "{said}");
    assert_eq!(call(&b, "made", "list", json!([]))[0]["card"]["rows"].as_array().unwrap().len(), 1);
    // A workbook is named by its folder, and the window opens its first sheet.
    std::fs::create_dir_all(dir.path().join("workspace/sheets/P2 budget")).unwrap();
    std::fs::write(dir.path().join("workspace/sheets/P2 budget/Costs.csv"), "Item,Cost\n").unwrap();
    card(json!([{ "text": "Costs", "open": "sheets/P2 budget" }])).unwrap();
    // A list by its live part's name is the list, and alone on a card it is live.
    card(json!([{ "text": "Launch list", "open": "tasks/list/launch" }])).unwrap();
    let made = call(&b, "made", "list", json!([]))[0]["card"].clone();
    assert_eq!((&made["shows"], &made["rows"]), (&json!({ "from": "tasks/list", "of": "Launch" }), &json!(null)));
    let desk = |args: serde_json::Value| b.host_request("host.tool", &json!({ "conversation": "c1", "tool": "show.card", "arguments": args }));
    desk(json!({ "title": "Launch", "on": "desk", "shows": { "from": "tasks/list", "of": "Launch list" } })).unwrap();
    assert_eq!(call(&b, "made", "list", json!([]))[0]["card"]["shows"]["of"], "Launch");
    // A countdown is to a day ahead: last year's is taken for the next one.
    let late = desk(json!({ "title": "Launch", "on": "desk", "until": "2020-01-08", "shows": { "from": "tasks/list", "of": "Launch" } })).unwrap();
    let until = call(&b, "made", "list", json!([]))[0]["card"]["until"].as_str().unwrap().to_owned();
    assert!(until.ends_with("-01-08") && until.as_str() > "2026" && late.to_string().contains(&until), "{until}: {late}");
    // Three refused in a row end the trying; looking something up is a new start.
    let same = || b.host_request("host.tool", &json!({ "conversation": "c1", "tool": "show.card", "arguments": { "title": "Van", "rows": ["Van"] } })).unwrap_err();
    b.host_request("host.tool", &json!({ "conversation": "c1", "tool": "tasks.list", "arguments": {} })).unwrap();
    assert!(!same().contains("in words") && !same().contains("in words") && same().contains("in words") && same().contains("in words"));
    b.host_request("host.tool", &json!({ "conversation": "c1", "tool": "tasks.list", "arguments": {} })).unwrap();
    assert!(!same().contains("in words"));
    // A task's own words are the task, and something new to tick off is in no app.
    assert!(card(json!([{ "text": "film cut", "done": false }, { "text": "Pack the van", "done": false }])).unwrap().contains("Desk"));
    let rows = call(&b, "made", "list", json!([]))[0]["card"]["rows"].clone();
    assert_eq!((&rows[0]["open"], &rows[1]["open"]), (&json!("tasks/Launch/Film cut"), &json!(null)));
}

/// A price on a choice is the one written where it was found, and a what-if is on a sheet with a number to try.
#[test]
fn choices_and_a_what_if_are_of_what_the_files_say() {
    let (b, _c, _events, dir) = bridge_in(tempfile::tempdir().unwrap());
    let root = dir.path().join("workspace");
    for (path, text) in [("docs/Work/Halden.md", "Long van, $84.00 a day."), ("docs/Work/Northfield.md", "$70 a day and 60 for the drop."), ("sheets/P2 budget/Costs.csv", "Item,Count,Unit price,Cost\nPacks,8,6000,=B2*C2\nSled,,,6500\nTotal,,,=SUM(D2:D3)\n")] {
        std::fs::create_dir_all(root.join(path).parent().unwrap()).unwrap();
        std::fs::write(root.join(path), text).unwrap();
    }
    let ask = |card: serde_json::Value| b.host_request("host.tool", &json!({ "conversation": "c1", "tool": "show.card", "arguments": card })).map(|v| v.as_str().unwrap().to_owned());
    let vans = |price: f64, open: &str| json!({ "title": "Van", "count": { "unit": "days", "start": 2 }, "choices": [{ "name": "Halden", "price": price, "open": open }, { "name": "Northfield", "price": 70, "once": 60, "open": "docs/Work/Northfield.md" }] });
    ask(vans(84.0, "docs/Work/Halden.md")).unwrap();
    assert!(ask(vans(48.0, "docs/Work/Halden.md")).unwrap_err().contains("doesn't say 48"));
    assert!(ask(vans(84.0, "")).unwrap_err().contains("where you found it"));
    ask(json!({ "title": "Names", "choices": ["Kestrel", "Merlin"] })).unwrap();
    // A price in the words is not looked up, so it goes where it is.
    assert!(ask(json!({ "title": "Van", "choices": [{ "name": "Halden", "note": "$252 total", "open": "docs/Work/Halden.md" }, "Northfield"] })).unwrap_err().contains("in `price`"));
    // A sheet is named with or without its ending, on a row as on a what-if.
    ask(json!({ "title": "Costs", "rows": [{ "text": "Packs", "open": "sheets/P2 budget/Costs" }, { "text": "Halden", "open": "docs/Work/Halden" }] })).unwrap();
    assert_eq!(call(&b, "made", "places", json!([["docs/Work/Halden"]])), json!(["docs/Work/Halden.md"]));
    let try_it = |sheet: &str, values: &str| ask(json!({ "title": "Budget", "on": "desk", "what_if": { "sheet": sheet, "values": values } }));
    assert!(try_it("sheets/P2 budget/Costs", "Weight").unwrap_err().contains("Unit price"));
    assert!(try_it("sheets/P2 budget/March", "Cost").unwrap_err().contains("its sheets are: Costs"));
    try_it("p2 budget", "cost").unwrap();
    // A limit as the person said it, a number or its words.
    for limit in [json!(50000), json!("50,000")] {
        ask(json!({ "title": "Budget", "what_if": { "sheet": "p2 budget", "values": "Cost", "limit": limit } })).unwrap();
    }
    assert_eq!(call(&b, "made", "list", json!([]))[0]["card"]["what_if"]["sheet"], "sheets/P2 budget/Costs");
    let tried = call(&b, "sheets", "whatIf", json!(["P2 budget", "Costs", { "values": "Cost" }, [[1, 6500]]]));
    assert_eq!((&tried["total"]["value"], &tried["cells"][0]["text"]), (&json!(58500.0), &json!("6500")));
}

/// A card leads to a thing after it is renamed or moved, in the Desk's spot and as a widget; one that is gone is told of.
#[test]
fn a_card_follows_what_is_renamed_and_says_what_is_gone() {
    let (b, _c, events, dir) = bridge_in(tempfile::tempdir().unwrap());
    let root = dir.path().join("workspace");
    let view = "{\"version\":1,\"tiles\":[{\"id\":\"t1\",\"kind\":\"card\",\"size\":\"wide\",\"card\":{\"title\":\"Launch\",\"shows\":{\"from\":\"tasks/list\",\"of\":\"Launch\"},\"rows\":[{\"text\":\"Brief\",\"open\":\"docs/Work/Brief.md\"}]}}]}";
    let other = "{\"version\":1,\"tiles\":[]}";
    for (path, text) in [("docs/Work/Brief.md", "# Brief\n"), ("tasks/Launch.md", "# Launch\n\n- [ ] Film: cut\n"), ("views/Desk/Widgets.json", view), ("views/Mine.json", other)] {
        std::fs::create_dir_all(root.join(path).parent().unwrap()).unwrap();
        std::fs::write(root.join(path), text).unwrap();
    }
    b.host_request("host.tool", &json!({ "conversation": "c1", "tool": "show.card", "arguments": { "title": "Launch", "on": "desk", "rows": [{ "text": "Brief", "open": "docs/Work/Brief.md" }, { "text": "Film", "open": "tasks/Launch/film" }] } })).unwrap();
    call(&b, "files", "rename", json!(["docs/Work/Brief.md", "Plan.md"]));
    call(&b, "docs", "renameNotebook", json!(["Work", "Job"]));
    call(&b, "tasks", "renameList", json!(["Launch", "Kestrel"]));
    let rows = call(&b, "made", "list", json!([]))[0]["card"]["rows"].clone();
    assert_eq!((&rows[0]["open"], &rows[1]["open"]), (&json!("docs/Job/Plan.md"), &json!("tasks/Kestrel/Film: cut")));
    let kept: serde_json::Value = serde_json::from_slice(&std::fs::read(root.join("views/Desk/Widgets.json")).unwrap()).unwrap();
    assert_eq!((&kept["tiles"][0]["card"]["rows"][0]["open"], &kept["tiles"][0]["card"]["shows"]["of"]), (&json!("docs/Job/Plan.md"), &json!("Kestrel")));
    assert_eq!(std::fs::read_to_string(root.join("views/Mine.json")).unwrap(), other, "a view with nothing that moved is left as it was");
    assert!(events.lock().unwrap().iter().any(|(name, v)| name == "mobius:views-changed" && v["path"] == "Desk/Widgets.json"));
    // An answer keeps the words it was made with, so where they lead is looked up.
    let places = |of: serde_json::Value| call(&b, "made", "places", json!([of]));
    assert_eq!(places(json!(["docs/Work/Brief.md", "tasks/Launch/Film: cut", "mail/m1", "calendar/2031-01-08", "../made.json"])), json!(["docs/Job/Plan.md", "tasks/Kestrel/Film: cut", "mail/m1", "calendar/2031-01-08", null]));
    call(&b, "files", "trash", json!(["docs/Job/Plan.md"]));
    assert_eq!(places(json!(["docs/Job/Plan.md", "docs/Work/Brief.md"])), json!([null, null]));
}

/// Cells kept from a sheet follow the sheet and its workbook when either gets another name, and so does what they are called.
#[test]
fn kept_cells_go_by_the_names_their_sheet_has_now() {
    let (b, _c, _events, dir) = bridge_in(tempfile::tempdir().unwrap());
    let root = dir.path().join("workspace");
    let view = r#"{"version":1,"tiles":[{"id":"t1","kind":"card","size":"small","card":{"title":"Costs, Trip","shows":{"from":"sheets/cells","of":"sheets/Trip/Costs!A1:B2"}}}]}"#;
    for (path, text) in [("sheets/Trip/Costs.csv", "Van,1\nFood,2\n"), ("sheets/Trip/People.csv", "Ada\n"), ("views/Desk/Widgets.json", view)] {
        std::fs::create_dir_all(root.join(path).parent().unwrap()).unwrap();
        std::fs::write(root.join(path), text).unwrap();
    }
    let kept = || { let v: serde_json::Value = serde_json::from_slice(&std::fs::read(root.join("views/Desk/Widgets.json")).unwrap()).unwrap(); v["tiles"][0]["card"].clone() };
    call(&b, "sheets", "renameWorkbook", json!(["Trip", "Travel"]));
    assert_eq!(kept(), json!({ "title": "Costs, Travel", "shows": { "from": "sheets/cells", "of": "sheets/Travel/Costs!A1:B2" } }));
    call(&b, "sheets", "renameSheet", json!(["Travel", "Costs", "Spent"]));
    assert_eq!(kept(), json!({ "title": "Spent, Travel", "shows": { "from": "sheets/cells", "of": "sheets/Travel/Spent!A1:B2" } }));
}
