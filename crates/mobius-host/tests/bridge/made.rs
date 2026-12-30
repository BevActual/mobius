//! Cards Mobius makes: what is on them is real, or it is not shown.
use super::*;

/// A made card holds the person's own things: a row that names none, or a day with nothing on it, is refused.
#[test]
fn a_made_card_is_of_real_things_or_is_not_shown() {
    let (b, _c, _events, dir) = bridge_in(tempfile::tempdir().unwrap());
    std::fs::create_dir_all(dir.path().join("workspace/tasks")).unwrap();
    std::fs::write(dir.path().join("workspace/tasks/Launch.md"), "# Launch\n\n- [ ] Film cut\n").unwrap();
    let on = |on: &str, rows: serde_json::Value| b.host_request("host.tool", &json!({ "conversation": "c1", "tool": "show.card", "arguments": { "title": "Launch", "on": on, "rows": rows } })).map(|v| v.as_str().unwrap().to_owned());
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
    let try_it = |sheet: &str, values: &str| ask(json!({ "title": "Budget", "on": "desk", "what_if": { "sheet": sheet, "values": values } }));
    assert!(try_it("sheets/P2 budget/Costs", "Weight").unwrap_err().contains("Unit price"));
    assert!(try_it("sheets/P2 budget/March", "Cost").unwrap_err().contains("its sheets are: Costs"));
    try_it("p2 budget", "cost").unwrap();
    assert_eq!(call(&b, "made", "list", json!([]))[0]["card"]["what_if"]["sheet"], "sheets/P2 budget/Costs");
    let tried = call(&b, "sheets", "whatIf", json!(["P2 budget", "Costs", { "values": "Cost" }, [[1, 6500]]]));
    assert_eq!((&tried["total"]["value"], &tried["cells"][0]["text"]), (&json!(58500.0), &json!("6500")));
}
