use super::*;

struct Here {
    _dir: tempfile::TempDir,
    root: PathBuf,
    ways: Ways,
}

fn here(files: &[(&str, &str)]) -> Here {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("workspace");
    for (path, text) in files {
        put(&root, path, text.as_bytes()).unwrap();
    }
    let ways = Ways::new(dir.path().join("ways"), &root);
    Here { root, ways, _dir: dir }
}

impl Here {
    fn real(&self, path: &str) -> String {
        fs::read_to_string(self.root.join(path)).unwrap_or_else(|_| "(none)".into())
    }
    fn this(&self, id: &str, path: &str) -> String {
        fs::read_to_string(self.ways.root(id).join(path)).unwrap_or_else(|_| "(none)".into())
    }
    fn calendar(&self) -> Calendar {
        Calendar::new(&self.root, self.root.with_file_name("checkpoints"))
    }
    fn start(&self, things: &[&str]) -> Way {
        self.ways.start("s1", "In March", "As planned", None, &things.iter().map(|t| (*t).to_owned()).collect::<Vec<_>>(), 1000).unwrap()
    }
}

const PLAN: &str = "docs/Work/Build plan.md";
const PLAN_TEXT: &str = "# Build plan\n\nPacks arrive on 14 January.\n\nThe crew is four.\n\nLunch is at noon.\n";
const COST: &str = "sheets/Budget/Sheet 1.csv";

const BOARD: &str = "boards/Work/Ideas.json";
const TASKS: &str = "tasks/Build.md";

#[test]
fn a_path_names_the_thing_it_is_part_of() {
    assert_eq!(thing_of(PLAN).as_deref(), Some(PLAN));
    assert_eq!(thing_of("docs/Work/Build plan files/roof.png").as_deref(), Some(PLAN));
    assert_eq!(thing_of("tasks/Build.md").as_deref(), Some("tasks/Build.md"));
    assert_eq!(thing_of("boards/Work/Ideas files/roof.png").as_deref(), Some(BOARD));
    assert_eq!(thing_of("designs/Work/App.json").as_deref(), Some("designs/Work/App.json"));
    assert_eq!(thing_of("slides/Work/Pitch.md").as_deref(), Some("slides/Work/Pitch.md"));
    assert_eq!(thing_of(COST).as_deref(), Some("sheets/Budget"));
    for not in ["tasks/Work/Build.md", "tasks/.md", "boards/Work/Ideas.md", "calendar/Work/x.ics", "docs/Plan.md", "docs/../x/y.md", "docs/.trash/x.md", "docs/Work/x.txt", "sheets", "C:/docs/a/b.md"] {
        assert_eq!(thing_of(not), None, "{not}");
    }
}

#[test]
fn a_way_is_changed_without_touching_the_real_files_and_keeping_it_brings_the_changes() {
    let h = here(&[(PLAN, PLAN_TEXT), ("docs/Work/Build plan files/roof.png", "png"), (COST, "Item,Cost\nCrew,1200\nTotal,=B2\n"), ("notes/Site/Suppliers.md", "# Suppliers\n\nJonas\n")]);
    let way = h.start(&[PLAN, "sheets/Budget", "notes/Site/Suppliers.md", "tasks/Not there.md", "docs/Work/Not there.md"]);
    assert_eq!(way.things.len(), 3, "what is not a page or a workbook, or is not there, is left out");
    assert_eq!(h.this(&way.id, "docs/Work/Build plan files/roof.png"), "png");

    h.ways.pages(&way.id, "docs").save("Work/Build plan.md", &PLAN_TEXT.replace("14 January", "11 March"), None).unwrap();
    h.ways.sheets(&way.id).set_cells("Budget", "Sheet 1", &[(1, 1, "900".into())], None).unwrap();
    assert_eq!(h.real(PLAN), PLAN_TEXT);

    let rows = h.ways.differences(&way.id, &h.calendar()).unwrap();
    assert_eq!(rows.len(), 2, "{rows:?}");
    assert_eq!((&rows[0]["title"], &rows[0]["planned"], &rows[0]["this"]), (&json!("Build plan"), &json!("arrive on 14 January."), &json!("arrive on 11 March.")));
    assert_eq!((&rows[1]["about"], &rows[1]["planned"], &rows[1]["this"], &rows[1]["count"]), (&json!("Total"), &json!("1200"), &json!("900"), &json!(2)));

    assert_eq!(h.ways.keep(&way.id, &Choice::default(), &h.calendar()).unwrap(), [PLAN, "sheets/Budget"]);
    assert_eq!(h.real(PLAN), PLAN_TEXT.replace("14 January", "11 March"));
    assert_eq!(h.real(COST), "Item,Cost\nCrew,900\nTotal,=B2\n");
    let kept = h.ways.get(&way.id).unwrap();
    assert_eq!((kept.state, kept.name.as_str(), kept.other.as_str()), (State::Kept, "As planned", "In March"));
}

#[test]
fn what_was_edited_meanwhile_stays_and_the_way_can_be_put_back() {
    let h = here(&[(PLAN, PLAN_TEXT), ("notes/Site/Suppliers.md", "# Suppliers\n\nJonas\n")]);
    let way = h.start(&[PLAN, "notes/Site/Suppliers.md"]);
    put(&h.ways.root(&way.id), PLAN, PLAN_TEXT.replace("14 January", "11 March").as_bytes()).unwrap();
    put(&h.root, PLAN, PLAN_TEXT.replace("at noon", "at one").as_bytes()).unwrap();
    put(&h.root, "notes/Site/Suppliers.md", b"# Suppliers\n\nJonas and Ada\n").unwrap();
    let rows = h.ways.differences(&way.id, &h.calendar()).unwrap();
    assert_eq!((rows.len(), &rows[0]["count"]), (1, &json!(1)), "only what the way changed counts: {rows:?}");

    let plan = h.ways.plan(&way.id, &h.calendar(), &[]).unwrap();
    assert_eq!((&plan["changes"][0]["also"], &plan["changes"][0]["clash"]), (&json!(true), &json!(false)));
    assert_eq!(plan["stays"][0]["title"], "Suppliers");

    h.ways.keep(&way.id, &Choice::default(), &h.calendar()).unwrap();
    let both = PLAN_TEXT.replace("14 January", "11 March").replace("at noon", "at one");
    assert_eq!(h.real(PLAN), both);
    assert!(h.real("notes/Site/Suppliers.md").contains("Ada"));

    // Edited once more after it was kept, then January put back: that edit stays too.
    put(&h.root, PLAN, both.replace("is four", "is five").as_bytes()).unwrap();
    h.ways.keep(&way.id, &Choice::default(), &h.calendar()).unwrap();
    assert_eq!(h.real(PLAN), PLAN_TEXT.replace("at noon", "at one").replace("is four", "is five"));
    assert_eq!(h.ways.get(&way.id).unwrap().name, "In March");
}

#[test]
fn a_line_changed_both_ways_is_said_and_the_person_chooses() {
    let h = here(&[(PLAN, PLAN_TEXT)]);
    for (mine, holds) in [(vec![], "11 March"), (vec![PLAN.to_owned()], "20 January")] {
        put(&h.root, PLAN, PLAN_TEXT.as_bytes()).unwrap();
        let way = h.start(&[PLAN]);
        put(&h.ways.root(&way.id), PLAN, PLAN_TEXT.replace("14 January", "11 March").replace("is four", "is six").as_bytes()).unwrap();
        put(&h.root, PLAN, PLAN_TEXT.replace("14 January", "20 January").as_bytes()).unwrap();
        assert_eq!(h.ways.plan(&way.id, &h.calendar(), &[]).unwrap()["changes"][0]["clash"], true);
        h.ways.keep(&way.id, &Choice { mine: mine.clone(), ..Choice::default() }, &h.calendar()).unwrap();
        assert!(h.real(PLAN).contains(holds), "{}", h.real(PLAN));
        assert!(h.real(PLAN).contains("is six"), "what does not clash comes either way");
        h.ways.remove(&way.id).unwrap();
    }
}

#[test]
fn a_thing_made_in_a_way_comes_when_it_is_kept_and_is_never_deleted_by_putting_the_other_back() {
    let h = here(&[(PLAN, PLAN_TEXT)]);
    let way = h.start(&[PLAN]);
    h.ways.hold(&way.id, "docs/Work/New crew.md").unwrap();
    put(&h.ways.root(&way.id), "docs/Work/New crew.md", b"# New crew\n").unwrap();
    assert_eq!(h.ways.differences(&way.id, &h.calendar()).unwrap()[0]["fresh"], true);
    assert_eq!(h.real("docs/Work/New crew.md"), "(none)");
    h.ways.keep(&way.id, &Choice::default(), &h.calendar()).unwrap();
    assert_eq!(h.real("docs/Work/New crew.md"), "# New crew\n");
    assert_eq!(h.ways.plan(&way.id, &h.calendar(), &[]).unwrap()["stays"][0]["title"], "New crew");
    h.ways.keep(&way.id, &Choice::default(), &h.calendar()).unwrap();
    assert_eq!(h.real("docs/Work/New crew.md"), "# New crew\n");
}

#[test]
fn a_save_meant_for_the_real_page_is_refused_by_the_copy() {
    let h = here(&[(PLAN, PLAN_TEXT)]);
    let read = |n: Notes| n.read("Work/Build plan.md").unwrap()["modified"].as_u64();
    let base = read(Notes::in_folder(&h.root, h._dir.path().join("checkpoints"), "docs"));
    std::thread::sleep(std::time::Duration::from_millis(5));
    let way = h.start(&[PLAN]);
    let refused = h.ways.pages(&way.id, "docs").save("Work/Build plan.md", "typed in the real one", base);
    assert_eq!(refused.unwrap_err(), "changed elsewhere");
}

#[test]
fn two_ways_at_a_time_and_one_left_can_be_tried_again() {
    let h = here(&[(PLAN, PLAN_TEXT)]);
    let way = h.start(&[PLAN]);
    assert!(h.ways.start("s1", "in march", "", None, &[], 2000).unwrap_err().contains("another name"));
    assert!(h.ways.start("s2", "as planned", "As planned", None, &[], 2000).is_err());
    h.ways.set_state(&way.id, State::Aside).unwrap();
    let second = h.ways.start("s1", "Fewer people", "", None, &[], 2000).unwrap();
    h.ways.start("s1", "In June", "", None, &[], 3000).unwrap();
    assert!(h.ways.set_state(&way.id, State::Open).unwrap_err().contains("Two other ways"));
    h.ways.remove(&second.id).unwrap();
    assert!(h.ways.set_state(&way.id, State::Open).is_ok());
    // Read again from disk, as after a restart.
    let again = Ways::new(h._dir.path().join("ways"), &h.root);
    assert!(again.open_in("s1").iter().any(|w| w.id == way.id));
    h.ways.remove_space("s1");
    assert!(h.ways.of("s1").is_empty() && !h.ways.root(&way.id).exists());
}

#[test]
fn a_way_follows_what_the_person_moves() {
    let h = here(&[(PLAN, PLAN_TEXT), ("docs/Work/.comments/Build plan.json", "[]"), (COST, "a\n")]);
    let way = h.start(&[PLAN, "sheets/Budget"]);
    h.ways.moved("docs/Work", "docs/House").unwrap();
    h.ways.moved("sheets/Budget", "sheets/Costs").unwrap();
    assert_eq!(h.this(&way.id, "docs/House/Build plan.md"), PLAN_TEXT);
    assert_eq!(h.this(&way.id, "docs/House/.comments/Build plan.json"), "[]");
    assert!(h.ways.holds(&way.id, "sheets/Costs/Sheet 1.csv") && !h.ways.holds(&way.id, COST));
}

#[test]
fn a_list_shows_the_ways_own_pages() {
    let h = here(&[(PLAN, PLAN_TEXT), ("docs/Work/Other.md", "# Other\n"), (COST, "a\n")]);
    let way = h.start(&[PLAN]);
    put(&h.ways.root(&way.id), PLAN, b"# Build plan, later\n").unwrap();
    h.ways.hold(&way.id, "docs/Crew/New.md").unwrap();
    put(&h.ways.root(&way.id), "docs/Crew/New.md", b"# New\n").unwrap();
    let real = Notes::in_folder(&h.root, h._dir.path().join("checkpoints"), "docs").list().unwrap();
    let list = h.ways.overlaid(&way.id, "docs", real).unwrap().to_string();
    for title in ["Build plan, later", "Other", "New"] {
        assert!(list.contains(&format!("\"title\":\"{title}\"")), "{title}: {list}");
    }
}

#[test]
fn texts_are_joined_line_by_line() {
    let base = "a\nb\nc\nd\ne";
    assert_eq!(join(base, "a\nB\nc\nd\ne", "a\nb\nc\nd\nE", false), ("a\nB\nc\nd\nE".into(), 0));
    assert_eq!(join(base, "x\na\nb\nc\nd\ne", "a\nb\nd\ne\nf", false), ("x\na\nb\nd\ne\nf".into(), 0));
    assert_eq!(join(base, "a\nT\nc\nd\ne", "a\nR\nc\nd\ne", false), ("a\nT\nc\nd\ne".into(), 1));
    assert_eq!(join(base, "a\nT\nc\nd\ne", "a\nR\nc\nd\ne", true).0, "a\nR\nc\nd\ne");
    assert_eq!(join("", "new\n", "", false), ("new\n".into(), 0));
}

fn board(items: &[&str]) -> String {
    format!("{{\n  \"version\": 1,\n  \"items\": [\n    {}\n  ]\n}}\n", items.join(",\n    "))
}
const ORDER: &str = r#"{"id":"s1","type":"sticky","x":0,"y":0,"color":"yellow","text":"Order in January"}"#;
const CREW: &str = r#"{"id":"s2","type":"sticky","x":200,"y":0,"color":"yellow","text":"Crew of four"}"#;

#[test]
fn a_board_changed_both_ways_is_joined_thing_by_thing() {
    let h = here(&[(BOARD, &board(&[ORDER, CREW]))]);
    let way = h.start(&[BOARD]);
    let boards = h.ways.pages(&way.id, "boards");
    // This way: a note reworded, and one added with an arrow to it. Really: a note moved, and another one added, which got the same id.
    let new = r#"{"id":"s3","type":"sticky","x":0,"y":300,"color":"blue","text":"Rent a tent"}"#;
    boards.save("Work/Ideas.json", &board(&[&ORDER.replace("January", "March"), CREW, new, r#"{"id":"a1","type":"arrow","from":"s1","to":"s3"}"#]), None).unwrap();
    put(&h.root, BOARD, board(&[&ORDER.replace("\"x\":0", "\"x\":40"), CREW, r#"{"id":"s3","type":"sticky","x":9,"y":9,"color":"pink","text":"Call Ada"}"#]).as_bytes()).unwrap();

    let row = &h.ways.differences(&way.id, &h.calendar()).unwrap()[0];
    assert_eq!((&row["title"], &row["planned"], &row["this"], &row["count"]), (&json!("Ideas"), &json!("Order in January"), &json!("Order in March"), &json!(3)));
    let change = &h.ways.plan(&way.id, &h.calendar(), &[]).unwrap()["changes"][0];
    assert_eq!((&change["also"], &change["clash"]), (&json!(true), &json!(false)));
    h.ways.keep(&way.id, &Choice::default(), &h.calendar()).unwrap();
    let doc: Value = serde_json::from_str(&h.real(BOARD)).unwrap();
    let item = |id: &str| doc["items"].as_array().unwrap().iter().find(|i| i["id"] == id).cloned().unwrap_or_default();
    assert_eq!((&item("s1")["text"], &item("s1")["x"]), (&json!("Order in March"), &json!(40)));
    assert_eq!(item("s3")["text"], "Call Ada");
    assert_eq!((&item("s3w")["text"], &item("a1")["to"]), (&json!("Rent a tent"), &json!("s3w")), "the arrow still points at its own note");
    assert_eq!(doc["items"].as_array().unwrap().len(), 5);
}

#[test]
fn one_thing_on_a_board_moved_both_ways_is_a_choice_and_so_is_one_deleted_here_and_changed_there() {
    for (mine, x) in [(false, 10), (true, 20)] {
        let at = |x: u8| board(&[&ORDER.replace("\"x\":0", &format!("\"x\":{x}"))]);
        let (text, clashes) = join_json(BOARD, &at(0), &at(10), &at(20), mine).unwrap();
        assert_eq!((serde_json::from_str::<Value>(&text).unwrap()["items"][0]["x"].as_u64(), clashes), (Some(x), 1));
    }
    let (text, clashes) = join_json(BOARD, &board(&[ORDER, CREW]), &board(&[CREW]), &board(&[&ORDER.replace("January", "May"), CREW]), true).unwrap();
    assert!(text.contains("May") && clashes == 1, "{text}");
    // Only taken out here: it goes, and what was put in order there keeps that order.
    let third = CREW.replace("s2", "s4");
    let (text, clashes) = join_json(BOARD, &board(&[ORDER, CREW, &third]), &board(&[CREW, &third]), &board(&[&third, ORDER, CREW]), false).unwrap();
    let ids: Vec<Value> = serde_json::from_str::<Value>(&text).unwrap()["items"].as_array().unwrap().iter().map(|i| i["id"].clone()).collect();
    assert_eq!((ids, clashes), (vec![json!("s4"), json!("s2")], 0));
    assert_eq!(join_json(BOARD, "{", "{}", "{}", false), None);
}

#[test]
fn a_design_says_its_words_that_differ_or_what_was_done_to_it() {
    const DESIGN: &str = "designs/Work/App.json";
    let doc = r##"{"version":1,"styles":[],"frames":[{"id":"f1","name":"Home","x":0,"children":[{"id":"n1","type":"text","text":"Join in January"},{"id":"n2","type":"rect","fill":"#fff"}]}]}"##;
    let h = here(&[(DESIGN, doc)]);
    let way = h.start(&[DESIGN]);
    let row = |text: &str| {
        put(&h.ways.root(&way.id), DESIGN, text.as_bytes()).unwrap();
        let row = h.ways.differences(&way.id, &h.calendar()).unwrap().remove(0);
        (row["planned"].as_str().unwrap().to_owned(), row["this"].as_str().unwrap().to_owned(), row["count"].as_u64().unwrap())
    };
    assert_eq!(row(&doc.replace("January", "March").replace("#fff", "#000")), ("Join in January".into(), "Join in March".into(), 2));
    assert_eq!(row(&doc.replace("#fff", "#000").replace(r#""x":0"#, r#""x":9"#)), ("As it was".into(), "2 changed".into(), 1));
    assert_eq!(row(&doc.replace(r##"},{"id":"n2","type":"rect","fill":"#fff"}"##, "}")).1, "1 taken out");
    // Kept while another layer changed for real: written as Design writes it.
    put(&h.ways.root(&way.id), DESIGN, doc.replace("January", "March").as_bytes()).unwrap();
    put(&h.root, DESIGN, doc.replace("#fff", "#abc").as_bytes()).unwrap();
    h.ways.keep(&way.id, &Choice::default(), &h.calendar()).unwrap();
    let now = h.real(DESIGN);
    assert!(now.contains("Join in March") && now.contains("#abc") && now.contains("\n      {\"id\":\"n2\""), "{now}");
}

#[test]
fn a_task_list_is_tried_another_way_and_joined_task_by_task() {
    let list = "# Build\n\n- [ ] Order the packs (due 2026-01-14)\n- [ ] Book the hall\n";
    let h = here(&[(TASKS, list), ("tasks/Other.md", "# Other\n\n- [ ] Tea\n")]);
    let way = h.start(&[TASKS]);
    let tasks = h.ways.tasks(&way.id);
    tasks.run("tasks.update", &json!({ "list": "Build", "task": "Order the packs", "due": "2026-03-11" })).unwrap();
    tasks.run("tasks.add", &json!({ "list": "Build", "text": "Rent a tent" })).unwrap();
    assert_eq!(h.real(TASKS), list);
    let row = &h.ways.differences(&way.id, &h.calendar()).unwrap()[0];
    assert_eq!((&row["title"], &row["planned"], &row["this"], &row["count"]), (&json!("Build"), &json!("Order the packs, due January 14"), &json!("Order the packs, due March 11"), &json!(2)));

    // The lists as they are this way: the real ones, with its own in place of theirs, and no Inbox of its own.
    let real = crate::tasks::Tasks::new(&h.root, h._dir.path().join("checkpoints")).lists().unwrap();
    let lists = h.ways.overlaid(&way.id, "tasks", real).unwrap();
    let open: Vec<(&str, u64)> = lists.as_array().unwrap().iter().map(|l| (l["name"].as_str().unwrap(), l["open"].as_u64().unwrap())).collect();
    assert_eq!(open, [("Inbox", 0), ("Build", 3), ("Other", 1)]);

    // The next task ticked off for real, and one added at the end there too: nothing to choose, and nothing lost.
    put(&h.root, TASKS, list.replace("[ ] Book the hall", "[x] Book the hall").replace("hall\n", "hall\n- [ ] Call Ada\n").as_bytes()).unwrap();
    assert_eq!(h.ways.plan(&way.id, &h.calendar(), &[]).unwrap()["changes"][0]["clash"], false);
    h.ways.keep(&way.id, &Choice::default(), &h.calendar()).unwrap();
    let now = h.real(TASKS);
    for line in ["Order the packs (due 2026-03-11)", "[x] Book the hall", "Rent a tent", "Call Ada"] {
        assert_eq!(now.matches(line).count(), 1, "{line}: {now}");
    }
    h.ways.moved(TASKS, "tasks/The build.md").unwrap();
    assert!(h.ways.holds(&way.id, "tasks/The build.md"));
}

#[test]
fn tasks_say_what_became_of_them() {
    let one = |a: &str, b: &str| tasks_difference(a, b).map(|(x, y, _)| (x, y));
    let pair = |a: &str, b: &str| Some((a.to_owned(), b.to_owned()));
    assert_eq!(one("- [ ] Tea", "- [x] Tea"), pair("Tea", "Tea, done"));
    assert_eq!(one("- [ ] Tea (due 2026-01-14)", "- [ ] Tea (due 2027-01-14)"), pair("Tea, due January 14 2026", "Tea, due January 14 2027"));
    assert_eq!(one("- [ ] Hire four people", "- [ ] Hire six people"), pair("Hire four people", "Hire six people"));
    assert_eq!(one("- [ ] Tea", "- [ ] Tea\n- [ ] Rent a tent"), pair("", "Rent a tent"));
    assert_eq!(one("- [ ] Tea", ""), pair("Tea", ""));
    assert_eq!(one("# A\n- [ ] Tea", "# B\n- [ ] Tea"), None);
}

/// A calendar on an account, whose server writes to an event's guests.
struct Server(Mutex<Vec<String>>, std::sync::atomic::AtomicBool);
impl crate::calendar::Remote for Server {
    fn put(&self, _: &crate::calendar::Mirror, _: &str, parts: &[crate::calendar::Event], _: bool) -> Res<()> {
        if self.1.load(std::sync::atomic::Ordering::Relaxed) {
            return Err("no connection".into());
        }
        self.0.lock().unwrap().push(format!("{} {}", parts[0].title, parts[0].start.show()));
        Ok(())
    }
    fn delete(&self, _: &crate::calendar::Mirror, uid: &str) -> Res<()> {
        self.0.lock().unwrap().push(format!("deleted {uid}"));
        Ok(())
    }
}

#[test]
fn keeping_moves_the_events_and_asks_before_a_server_writes_to_guests() {
    use crate::calendar::{Draft, Mirror};
    let h = here(&[(PLAN, PLAN_TEXT)]);
    let real = h.calendar();
    let server = std::sync::Arc::new(Server(Mutex::default(), std::sync::atomic::AtomicBool::new(false)));
    real.set_remote(server.clone());
    real.set_mirrors(vec![Mirror { name: "Work".into(), file: h.root.with_file_name("work.ics"), account: "a".into(), writable: true }]);
    let add = |calendar: &str, v: Value| real.add(calendar, &Draft::from_json(&v)).unwrap()["id"].as_str().unwrap().to_owned();
    let mei = json!([{ "name": "Mei", "email": "mei@example.com" }]);
    let own = add("Calendar", json!({ "title": "Unload", "start": "2027-01-11", "attendees": mei }));
    let plain = add("Work", json!({ "title": "Fit packs", "start": "2027-01-12" }));
    let test = add("Work", json!({ "title": "Crash test", "start": "2027-01-14T09:00", "attendees": mei }));
    server.0.lock().unwrap().clear();

    let way = h.start(&[PLAN]);
    h.ways.pages(&way.id, "docs").save("Work/Build plan.md", &PLAN_TEXT.replace("January", "March"), None).unwrap();
    let this = h.ways.calendar(&way.id, &real);
    for (calendar, id, start) in [("Calendar", &own, "2027-03-08"), ("Work", &plain, "2027-03-09"), ("Work", &test, "2027-03-11T09:00")] {
        this.update(calendar, id, &Draft::from_json(&json!({ "start": start }))).unwrap();
    }
    assert!(server.0.lock().unwrap().is_empty(), "nothing is sent while it is tried");
    h.ways.add_draft(&way.id, json!({ "to": "sled@example.com", "subject": "The sled", "body": "March 11?" })).unwrap();
    h.ways.add_draft(&way.id, json!({ "to": "sled@example.com", "subject": "The sled in March", "body": "March 11?" })).unwrap();

    let plan = h.ways.plan(&way.id, &real, &[]).unwrap();
    assert_eq!(plan["drafts"], json!([{ "to": "sled@example.com", "subject": "The sled in March" }]));
    assert_eq!(plan["changes"][2]["said"], "2 events move to March");
    assert_eq!(plan["changes"][2]["guests"], json!([{ "id": test, "title": "Crash test", "to": ["Mei"], "online": true }]));
    assert_eq!(plan["changes"][1]["guests"][0]["online"], false);
    assert_eq!(h.ways.guests_to_tell(&way.id, &real, &[]).iter().map(|c| c.title().to_owned()).collect::<Vec<_>>(), ["Unload"]);
    assert!(h.ways.guests_to_tell(&way.id, &real, &["MEI@example.com".into()]).is_empty(), "the person is no guest");

    // The server cannot be reached: nothing else has changed, and it can be kept again.
    server.1.store(true, std::sync::atomic::Ordering::Relaxed);
    assert!(h.ways.keep(&way.id, &Choice::default(), &real).unwrap_err().contains("no connection"));
    assert_eq!(h.real(PLAN), PLAN_TEXT);
    server.1.store(false, std::sync::atomic::Ordering::Relaxed);

    let start = |calendar: &str, id: &str| real.parts(calendar, id).unwrap()[0].start.show();
    assert_eq!(h.ways.keep(&way.id, &Choice::default(), &real).unwrap(), ["calendar/Work.ics", "calendar/Calendar.ics", PLAN]);
    assert_eq!((start("Calendar", &own), start("Work", &plain), start("Work", &test)), ("2027-03-08".into(), "2027-03-09".into(), "2027-01-14T09:00".into()));
    assert_eq!(*server.0.lock().unwrap(), ["Fit packs 2027-03-09"], "the event with guests waits");
    assert_eq!(h.ways.take_drafts(&way.id).len(), 1);
    assert!(h.ways.take_drafts(&way.id).is_empty());
    // And back.
    h.ways.keep(&way.id, &Choice::default(), &real).unwrap();
    assert_eq!((start("Calendar", &own), start("Work", &plain)), ("2027-01-11".into(), "2027-01-12".into()));
    // Kept again with a yes, the server moves the one with guests.
    let this = h.ways.calendar(&way.id, &real);
    this.update("Work", &test, &Draft::from_json(&json!({ "start": "2027-03-11T09:00" }))).unwrap();
    h.ways.keep(&way.id, &Choice { tell: vec![test.clone()], ..Choice::default() }, &real).unwrap();
    assert_eq!(start("Work", &test), "2027-03-11T09:00");
}

#[test]
fn a_task_still_waits_for_the_right_one_when_a_way_is_kept() {
    let h = here(&[(TASKS, "- [ ] Buy paint (due 2027-01-05)\n- [ ] Paint the hall (after \"Buy paint\")\n- [ ] Tidy\n")]);
    let way = h.start(&[TASKS]);
    // This way the paint is ordered instead, and tidying waits for the painting.
    put(&h.ways.root(&way.id), TASKS, b"- [ ] Order paint (due 2027-03-05)\n- [ ] Paint the hall (after \"Order paint\")\n- [ ] Tidy (after \"Paint the hall\")\n").unwrap();
    // Meanwhile another task is made to wait for the old one, and one is given a day.
    put(&h.root, TASKS, b"- [ ] Buy paint (due 2027-01-05)\n- [ ] Paint the hall (after \"Buy paint\")\n- [ ] Tidy\n- [ ] Paint the door (after \"Buy paint\")\n").unwrap();
    assert_eq!(h.ways.differences(&way.id, &h.calendar()).unwrap()[0]["this"], "Paint the hall, after Order paint");
    h.ways.keep(&way.id, &Choice::default(), &h.calendar()).unwrap();
    let real = h.real(TASKS);
    assert!(!real.contains("Buy paint"), "{real}");
    for line in ["Paint the hall (after \"Order paint\")", "Tidy (after \"Paint the hall\")", "Paint the door (after \"Order paint\")"] {
        assert!(real.contains(line), "{line}: {real}");
    }
}

#[test]
fn a_third_way_starts_from_the_real_one_or_the_other_and_is_left_when_one_is_kept() {
    let h = here(&[(PLAN, PLAN_TEXT), (TASKS, "- [ ] Tea\n")]);
    let march = h.start(&[PLAN]);
    let edit = |id: &str, from: &str, to: &str| h.ways.workspace(id).run("files.edit", &json!({ "path": PLAN, "old": from, "new": to })).unwrap();
    edit(&march.id, "14 January", "11 March");
    h.ways.add_draft(&march.id, json!({ "to": "sled@example.com", "body": "March?" })).unwrap();
    assert!(h.ways.start("s1", "Small crew", "", Some("In June"), &[], 2000).unwrap_err().contains("In June"));
    // The real one keeps its name beside both.
    let small = h.ways.start("s1", "Small crew", "The real one", Some("in march"), &[TASKS.to_owned()], 2000).unwrap();
    assert_eq!((small.other.as_str(), small.things.len(), small.drafts.len()), ("As planned", 2, 1));
    edit(&small.id, "crew is four", "crew is two");
    assert!(h.this(&small.id, PLAN).contains("11 March") && !h.this(&march.id, PLAN).contains("two"));
    assert_eq!(h.real(PLAN), PLAN_TEXT);
    assert!(h.ways.start("s1", "In June", "", None, &[], 3000).unwrap_err().contains("\"In March\" and \"Small crew\""));
    assert_eq!(h.ways.open_in("s1").len(), 2);

    let fact = |name: &str, planned: &str, this: &str| Fact { name: name.into(), planned: planned.into(), this: this.into() };
    h.ways.set_facts(&march.id, vec![fact("Day", "14 January", "11 March")]).unwrap();
    h.ways.set_facts(&small.id, vec![fact("Day", "14 January", "2 April"), fact("Crew", "4", "2")]).unwrap();
    h.ways.keep(&march.id, &Choice::default(), &h.calendar()).unwrap();
    assert!(h.real(PLAN).contains("11 March") && h.real(PLAN).contains("four"));
    let left = h.ways.get(&small.id).unwrap();
    assert_eq!(left.facts, vec![Fact { name: "Day".into(), planned: "11 March".into(), this: "2 April".into() }, Fact { name: "Crew".into(), planned: String::new(), this: "2".into() }]);
    // What the one kept has too is no difference any more: what is left is said beside how things are now.
    let rows = h.ways.differences(&small.id, &h.calendar()).unwrap();
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert!(rows[0]["planned"].as_str().unwrap().contains("four") && !rows[0].to_string().contains("January"), "{rows:?}");
    assert_eq!((left.state, left.other.as_str(), left.drafts.len()), (State::Aside, "In March", 0));
    // Tried again and kept, it brings only what it has beyond the one kept.
    h.ways.set_state(&small.id, State::Open).unwrap();
    assert_eq!(h.ways.plan(&small.id, &h.calendar(), &[]).unwrap()["changes"][0]["clash"], false);
    h.ways.keep(&small.id, &Choice::default(), &h.calendar()).unwrap();
    assert!(h.real(PLAN).contains("11 March") && h.real(PLAN).contains("crew is two"));
}

#[test]
fn a_sheet_kept_from_another_way_is_no_difference_and_its_total_is_the_one_of_now() {
    let h = here(&[("sheets/P2/Costs.csv", "Item,Cost\nHire,100\nPacks,200\nTotal,=B2+B3\n")]);
    let march = h.start(&["sheets/P2"]);
    let set = |id: &str, cell: &str, to: &str| h.ways.sheets(id).run("sheets.write", &json!({ "workbook": "P2", "sheet": "Costs", "cells": { cell: to } })).unwrap();
    set(&march.id, "B2", "50");
    let small = h.ways.start("s1", "Small crew", "", Some("In March"), &[], 2000).unwrap();
    let same = h.ways.start("s2", "The same", "", None, &["sheets/P2".to_owned()], 2000).unwrap();
    set(&same.id, "B2", "50");
    set(&small.id, "B3", "120");
    h.ways.keep(&march.id, &Choice::default(), &h.calendar()).unwrap();
    let rows = h.ways.differences(&small.id, &h.calendar()).unwrap();
    assert_eq!((rows[0]["planned"].as_str(), rows[0]["this"].as_str()), (Some("250"), Some("170")), "{rows:?}");
    assert!(h.ways.differences(&same.id, &h.calendar()).unwrap().is_empty());
    assert_eq!(h.ways.plan(&same.id, &h.calendar(), &[]).unwrap()["changes"], json!([]));
    // What it was worked out from is gone again.
    let beside = std::fs::read_dir(h.ways.root(&small.id).parent().unwrap()).unwrap();
    assert!(beside.flatten().all(|e| !e.file_name().to_string_lossy().starts_with("joined")));
}

#[test]
fn an_event_moved_by_the_way_that_was_kept_is_no_difference_in_another() {
    use crate::calendar::Draft;
    let h = here(&[(PLAN, PLAN_TEXT)]);
    let real = h.calendar();
    let add = |title: &str, start: &str| real.add("Calendar", &Draft::from_json(&json!({ "title": title, "start": start, "attendees": [{ "name": "Mei", "email": "mei@example.com" }] }))).unwrap()["id"].as_str().unwrap().to_owned();
    let (unload, fit) = (add("Unload", "2027-01-11"), add("Fit packs", "2027-01-12"));
    let march = h.start(&[PLAN]);
    let set = |way: &str, id: &str, start: &str| { h.ways.calendar(way, &real).update("Calendar", id, &Draft::from_json(&json!({ "start": start }))).unwrap(); };
    set(&march.id, &unload, "2027-03-08");
    let small = h.ways.start("s1", "Small crew", "", Some("In March"), &[], 2000).unwrap();
    set(&small.id, &fit, "2027-01-20");
    h.ways.keep(&march.id, &Choice::default(), &real).unwrap();
    let rows = h.ways.differences(&small.id, &real).unwrap();
    assert_eq!((rows.len(), rows[0]["planned"].as_str(), rows[0]["this"].as_str()), (1, Some("Fit packs, January 12"), Some("January 20")), "{rows:?}");
    let plan = h.ways.plan(&small.id, &real, &[]).unwrap();
    assert_eq!(plan["changes"][0]["names"], json!(["Fit packs"]));
    // Its guests have heard of the other already.
    assert_eq!(h.ways.guests_to_tell(&small.id, &real, &[]).iter().map(|c| c.title().to_owned()).collect::<Vec<_>>(), ["Fit packs"]);
}
