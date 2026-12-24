use super::*;

struct Desk {
    dir: tempfile::TempDir,
    docs: Notes,
    notes: Notes,
    slides: Notes,
    calendar: Calendar,
    tasks: Tasks,
    sheets: Sheets,
}

fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2027, 1, 6).unwrap()
}

impl Desk {
    fn new() -> Desk {
        let dir = tempfile::tempdir().unwrap();
        let (work, store) = (dir.path().join("work"), dir.path().join("store"));
        let page = |f: &str| Notes::in_folder(&work, &store, f);
        let d = Desk { docs: page("docs"), notes: page("notes"), slides: page("slides"), calendar: Calendar::new(&work, &store), tasks: Tasks::new(&work, &store), sheets: Sheets::new(&work, &store), dir };
        d.put("docs/Kestrel/Build brief.md", BRIEF);
        d.put("slides/Kestrel/P2 build kickoff.md", "---\ntheme: plain\n---\n# P2 build kickoff\n\n---\n\n# The week\n\n- Crash test on Thursday\n- Packs on Monday\n");
        d.put("sheets/P2 budget/Timeline.csv", "Step,When,Cost\nPacks arrive,Jan 11\nCrash test,Jan 14,1200\nPaint,Jan 14\n");
        d.put("notes/Kestrel/Supplier notes.md", "# Supplier notes\n\nDeposit due Thursday\n");
        d.calendar.create("Work").unwrap();
        d.event("Crash test", "2027-01-14T09:00", "2027-01-14T11:00", None);
        d.event("Dentist", "2027-01-14T15:00", "2027-01-14T16:00", None);
        d.event("Crash test dinner", "2027-01-14T19:00", "2027-01-14T21:00", Some(json!([{ "name": "Sam", "email": "sam@northway.example", "status": "accepted" }])));
        d.tasks.add("Inbox", "Book the sled for the crash test", Some("2027-01-14")).unwrap();
        d
    }
    fn put(&self, path: &str, text: &str) {
        let file = self.dir.path().join("work").join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }
    fn text(&self, path: &str) -> String {
        fs::read_to_string(self.dir.path().join("work").join(path)).unwrap()
    }
    fn event(&self, title: &str, start: &str, end: &str, attendees: Option<Value>) {
        self.calendar.add("Work", &crate::calendar::Draft { title: Some(title.into()), start: Some(start.into()), end: Some(end.into()), attendees, ..Default::default() }).unwrap();
    }
    fn find(&self, path: &str, before: &str, after: &str, drafts: &[Letter], sent: &[Letter]) -> Value {
        self.put(path, after);
        let work = self.dir.path().join("work");
        find(&Everything { workspace: &work, calendar: &self.calendar, tasks: &self.tasks, sheets: &self.sheets, drafts, sent, today: today() }, path, before, after)
    }
    fn apply(&self, target: &Value) -> Res<()> {
        apply(&Writers { docs: &self.docs, notes: &self.notes, slides: &self.slides, calendar: &self.calendar, tasks: &self.tasks, sheets: &self.sheets }, target)
    }
}

const BRIEF: &str = "# Build brief\n\nWhat has to be true by Friday.\n\n## Testing\n\nThe crash test is on Thursday, January 14.\n\nSam brings the camera.\n";

fn list<'a>(found: &'a Value, key: &str) -> Vec<(&'a str, &'a str, &'a str, &'a str)> {
    found[0][key].as_array().unwrap().iter().map(|p| (p["app"].as_str().unwrap(), p["title"].as_str().unwrap(), p["old"].as_str().unwrap(), p["new"].as_str().unwrap())).collect()
}

fn day(y: i32, m: u32, d: u32) -> NaiveDate {
    NaiveDate::from_ymd_opt(y, m, d).unwrap()
}

#[test]
fn a_moved_day_is_found_in_every_app_and_what_is_about_something_else_is_left() {
    let d = Desk::new();
    let after = BRIEF.replace("Thursday, January 14", "Friday, January 15");
    let draft = Letter { id: "d1".into(), subject: "Kestrel".into(), to: vec!["hello@northfield.example".into()], body: "Hi,\n\nThe crash test is on Thursday.\n".into(), day: None };
    let sent = [
        Letter { id: "s2".into(), subject: "P2 test day".into(), to: vec!["sam@northway.example".into(), "priya@northway.example".into()], body: "The crash test is on Thursday week.\n\nThe crash test is on Jan 14.\n\n> old words".into(), day: Some(day(2027, 1, 4)) },
        Letter { id: "s1".into(), subject: "Lunch".into(), to: vec!["ana@northway.example".into()], body: "Lunch on Jan 14?".into(), day: Some(day(2027, 1, 4)) },
    ];
    let found = d.find("docs/Kestrel/Build brief.md", BRIEF, &after, &[draft], &sent);
    assert_eq!(found[0]["short"], "Thursday");
    assert_eq!(found[0]["new"], "Friday, January 15");
    let places = list(&found, "places");
    assert_eq!(places, vec![
        ("slides", "P2 build kickoff, slide 2", "Thursday", "Friday"),
        ("sheets", "P2 budget, Timeline", "Jan 14", "Jan 15"),
        ("tasks", "Book the sled for the crash test", "2027-01-14", "2027-01-15"),
        ("calendar", "Crash test", "2027-01-14", "2027-01-15"),
        ("mail", "Draft: Kestrel", "Thursday", "Friday"),
    ]);
    let left = list(&found, "left");
    assert!(left.iter().any(|l| l.1 == "Supplier notes"), "{left:?}");
    assert!(left.iter().any(|l| l.1 == "Crash test dinner"), "{left:?}");
    assert_eq!(found[0]["told"][0]["subject"], "P2 test day");
    assert_eq!(found[0]["told"].as_array().unwrap().len(), 1);
}

/// Found on Andrew's PC: every row of a sheet called "Shed budget" went with the shed raising.
#[test]
fn a_row_is_judged_by_its_own_words_not_by_the_name_of_what_it_is_in() {
    let d = Desk::new();
    let before = "# Barn weekend\n\nThe shed raising is on Thursday, January 14.\n";
    d.put("sheets/Shed budget/Costs.csv", "Item,When,Cost\nPaint,Jan 14,38\nShed raising lunch,Jan 14,90\n,Jan 14,\n");
    d.put("docs/Barn/Shed budget.md", "# Shed budget\n\nPaint arrives Jan 14\n\nJan 14\n\n## Shed raising\n\nBring ladders, Jan 14\n");
    d.tasks.create_list("Shed").unwrap();
    d.tasks.add("Shed", "Buy paint", Some("2027-01-14")).unwrap();
    d.tasks.add("Shed", "Ask who comes to the raising", Some("2027-01-14")).unwrap();
    d.calendar.create("Shed").unwrap();
    d.calendar.add("Shed", &crate::calendar::Draft { title: Some("Dentist".into()), start: Some("2027-01-14T13:00".into()), end: Some("2027-01-14T14:00".into()), ..Default::default() }).unwrap();
    let drafts = [Letter { id: "d1".into(), subject: "Shed".into(), to: vec![], body: "The paint comes on Jan 14.\n".into(), day: None }];
    let found = d.find("docs/Barn/Weekend.md", before, &before.replace("Thursday, January 14", "Friday, January 15"), &drafts, &[]);
    let texts = |key: &str| found[0][key].as_array().unwrap().iter().map(|p| p["text"].as_str().unwrap().to_owned()).collect::<Vec<_>>();
    assert_eq!(texts("places"), ["Jan 14", "Bring ladders, Jan 14", "Shed raising lunch: Jan 14", "Jan 14", "Shed"], "{found}");
    assert_eq!(found[0]["places"][4]["title"], "Ask who comes to the raising");
    assert!(texts("left").contains(&"Paint: Jan 14".to_owned()), "still offered under Left alone: {found}");
}

#[test]
fn each_place_is_written_where_it_lives_and_undo_puts_it_back() {
    let d = Desk::new();
    let after = BRIEF.replace("Thursday, January 14", "Friday, January 15");
    let found = d.find("docs/Kestrel/Build brief.md", BRIEF, &after, &[], &[]);
    let targets: Vec<Value> = found[0]["places"].as_array().unwrap().iter().map(|p| p["target"].clone()).collect();
    assert_eq!(targets.len(), 4);
    let (slides, sheet) = ("slides/Kestrel/P2 build kickoff.md", "sheets/P2 budget/Timeline.csv");
    let was = (d.text(slides), d.text(sheet), d.text("tasks/Inbox.md"));
    for t in &targets {
        d.apply(t).unwrap();
    }
    assert!(d.text(slides).contains("- Crash test on Friday\n- Packs on Monday\n"));
    assert!(d.text(sheet).contains("Crash test,Jan 15,1200") && d.text(sheet).contains("Paint,Jan 14"));
    assert!(d.text("tasks/Inbox.md").contains("(due 2027-01-15)"));
    let moved = d.calendar.events("2027-01-15", "2027-01-15").unwrap();
    assert_eq!((&moved[0]["title"], &moved[0]["start"], &moved[0]["end"]), (&json!("Crash test"), &json!("2027-01-15T09:00"), &json!("2027-01-15T11:00")));
    // Written once: the place no longer says the old one.
    for t in &targets {
        assert!(d.apply(t).is_err());
    }
    for t in &targets {
        d.apply(&reversed(t)).unwrap();
    }
    assert_eq!((d.text(slides), d.text(sheet), d.text("tasks/Inbox.md")), was);
    assert_eq!(d.calendar.events("2027-01-15", "2027-01-15").unwrap(), json!([]));
}

#[test]
fn a_price_is_followed_into_text_and_bare_cells_and_only_beside_its_own_words() {
    let d = Desk::new();
    let before = "# Build brief\n\nThe crash test costs $1,200 a day.\n";
    d.put("notes/Kestrel/Costs.md", "# Costs\n\nCrash test: $1,200\n\nNew desk: $1,200\n");
    let found = d.find("docs/Kestrel/Build brief.md", before, &before.replace("$1,200", "$1,350"), &[], &[]);
    assert_eq!(list(&found, "places"), vec![("notes", "Costs", "$1,200", "$1,350"), ("sheets", "P2 budget, Timeline", "1200", "1350")]);
    assert_eq!(list(&found, "left"), vec![("notes", "Costs", "$1,200", "$1,350")]);
    d.apply(&found[0]["places"][1]["target"]).unwrap();
    assert!(d.text("sheets/P2 budget/Timeline.csv").contains("Crash test,Jan 14,1350"));
}

#[test]
fn a_name_spelled_right_is_put_right_everywhere_and_another_person_only_where_the_words_match() {
    let d = Desk::new();
    d.put("notes/People.md/skip.md", "");
    d.put("notes/Kestrel/Who.md", "# Who\n\nAsk Priya Nayr about paint.\n\nPriya Nayrs is someone else.\n");
    let before = "# Build brief\n\nTalk to Priya Nayr first.\n";
    let found = d.find("docs/Kestrel/Build brief.md", before, &before.replace("Nayr", "Nair"), &[], &[]);
    assert_eq!((&found[0]["old"], &found[0]["new"], &found[0]["kind"]), (&json!("Priya Nayr"), &json!("Priya Nair"), &json!("name")));
    assert_eq!(list(&found, "places"), vec![("notes", "Who", "Priya Nayr", "Priya Nair")]);
    // Someone else brings the camera: only the other line about the camera follows.
    d.put("notes/Kestrel/Kit.md", "# Kit\n\nCamera: with Sam Reed\n\nSam Reed is on holiday\n");
    let before = "# Build brief\n\nThe camera comes from Sam Reed.\n";
    let found = d.find("docs/Kestrel/Build brief.md", before, &before.replace("Sam Reed", "Ana Lopes"), &[], &[]);
    assert_eq!(found[0]["places"].as_array().unwrap().len(), 1);
    assert_eq!(found[0]["places"][0]["target"]["changed"], "Camera: with Ana Lopes");
}

#[test]
fn nothing_is_offered_for_half_a_date_new_text_or_a_reworded_line() {
    let t = today();
    for after in [
        BRIEF.replace("Thursday, January 14", "Friday, January 14"),
        BRIEF.replace("Thursday, January 14", "F"),
        BRIEF.replace("The crash test is on Thursday, January 14.", "The crash test is soon."),
        BRIEF.replace("Sam brings the camera.", "Someone brings the camera, on Tuesday."),
        format!("{BRIEF}\nThe sled is booked for Monday, January 18.\n"),
        BRIEF.replace("Sam brings", "We bring"),
        String::new(),
    ] {
        assert!(changes("docs/a/b.md", BRIEF, &after, t).is_empty(), "{after}: {:?}", changes("docs/a/b.md", BRIEF, &after, t));
    }
    // A line added above does not hide the change below it.
    let after = format!("Hello\n{}", BRIEF.replace("Thursday, January 14", "Friday, January 15"));
    assert_eq!(changes("docs/a/b.md", BRIEF, &after, t).len(), 1);
}

#[test]
fn a_line_that_moved_is_still_found_and_one_that_changed_is_refused() {
    assert_eq!(swap_line("a\r\nb\r\nc", 0, "b", "B").unwrap(), "a\r\nB\r\nc");
    assert!(swap_line("b\na\nb", 1, "b", "B").is_err());
    assert!(swap_line("x", 0, "b", "B").is_err());
    let t = json!({ "in": "page", "expect": "Crash test on Thursday", "changed": "Crash test on Friday" });
    assert_eq!(with_words(&t, "Thursday", "Friday at noon").unwrap()["changed"], "Crash test on Friday at noon");
    assert!(with_words(&t, "Thursday", " ").is_err());
}

#[test]
fn a_day_inside_a_longer_number_is_another_day() {
    let d = Desk::new();
    let before = "# Launch\n\nThe launch is on 3 March.\n";
    d.put("notes/Kestrel/Launch dates.md", "# Launch dates\n\nLaunch on 3 March, party on 13 March\n\nLaunch rehearsal: 13 March and 23 March\n");
    let found = d.find("docs/Kestrel/Launch.md", before, &before.replace("3 March", "10 March"), &[], &[]);
    let places = found[0]["places"].as_array().unwrap();
    assert_eq!(places.iter().map(|p| p["target"]["changed"].as_str().unwrap()).collect::<Vec<_>>(), vec!["Launch on 10 March, party on 13 March"]);
    // The same for an amount: $1,200 is not part of $11,200 or $1,200.50.
    let before = "# Launch\n\nThe launch costs $1,200.\n";
    d.put("notes/Kestrel/Launch dates.md", "# Launch\n\nLaunch: $11,200\n\nLaunch: $1,200.50\n\nLaunch: $1,200.\n");
    let found = d.find("docs/Kestrel/Launch.md", before, &before.replace("$1,200", "$1,350"), &[], &[]);
    let places = found[0]["places"].as_array().unwrap();
    assert_eq!(places.iter().map(|p| p["target"]["changed"].as_str().unwrap()).collect::<Vec<_>>(), vec!["Launch: $1,350."]);
    // The person's own words go only where the day itself is.
    let t = json!({ "expect": "13 March, then 3 March", "changed": "13 March, then 10 March" });
    assert_eq!(with_words(&t, "3 March", "9 March").unwrap()["changed"], "13 March, then 9 March");
}

/// How long the search takes on a large workspace: `CARGO_PROFILE_RELEASE_LTO=off cargo test --release -p mobius-workspace large_workspace -- --ignored --nocapture`.
#[test]
#[ignore = "a measurement, not a check"]
fn large_workspace() {
    let d = Desk::new();
    let words = ["The supplier confirmed the packs", "Sam asked about the camera", "Review held on March 3, 2026", "Budget is $4,200 for paint", "Nothing new on the motor bench", "Met on Tuesday about the harness"];
    for n in 0..5_000usize {
        let folder = ["docs", "notes", "slides"][n % 3];
        let lines = if n % 50 == 0 { 3_000 } else { 40 };
        let body: String = (0..lines).map(|l| format!("{} for item {n}-{l}, with a few more words to read.\n\n", words[(n + l) % words.len()])).collect();
        d.put(&format!("{folder}/Bulk {}/Page {n}.md", n % 40), &format!("# Page {n}\n\n{body}"));
    }
    for s in 0..4 {
        let rows: String = (0..8_000).map(|r| format!("Row {r},Jan {},$1{r},=A{r},{r},Some words here,2026-03-0{},x,y,z\n", r % 28 + 1, r % 9 + 1)).collect();
        d.put(&format!("sheets/Big {s}/Data.csv"), &format!("Step,When,Cost,F,N,Words,Day,A,B,C\n{rows}"));
    }
    let sent: Vec<Letter> = (0..80).map(|n| Letter { id: n.to_string(), subject: "News".into(), to: vec!["a@x.example".into()], body: "A line of a letter about Tuesday\n".repeat(60), day: Some(today()) }).collect();
    let brief = format!("{BRIEF}\nThe paint costs $4,200, shared with Northfield.\n");
    for (what, old, new) in [("date", "Thursday, January 14", "Friday, January 15"), ("price", "$4,200", "$4,350"), ("name", "with Northfield", "with Westfield")] {
        let start = std::time::Instant::now();
        let found = d.find("docs/Kestrel/Build brief.md", &brief, &brief.replace(old, new), &[], &sent);
        eprintln!("{what}: {:?}, {} places", start.elapsed(), found[0]["places"].as_array().map_or(0, Vec::len));
    }
    let start = std::time::Instant::now();
    d.find("docs/Kestrel/Build brief.md", BRIEF, &BRIEF.replace("camera", "small camera"), &[], &sent);
    eprintln!("nothing to follow: {:?}", start.elapsed());
}
