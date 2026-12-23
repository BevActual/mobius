use super::*;

struct Desk {
    dir: tempfile::TempDir,
    calendar: Calendar,
}

/// A Wednesday.
fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2027, 1, 6).unwrap()
}

impl Desk {
    fn new() -> Desk {
        let dir = tempfile::tempdir().unwrap();
        let calendar = Calendar::new(&dir.path().join("work"), &dir.path().join("store"));
        calendar.create("Work").unwrap();
        Desk { dir, calendar }
    }
    fn put(&self, path: &str, text: &str) {
        let file = self.dir.path().join("work").join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }
    fn look(&self, heard: &[Heard], going: &Going<'_>) -> Vec<Value> {
        look(&Known { workspace: &self.dir.path().join("work"), calendar: &self.calendar, heard, today: today() }, going).as_array().unwrap().clone()
    }
}

fn letter(sent: bool, who: &str, subject: &str, body: &str, ago: i64) -> Heard {
    let email = format!("{}@{}.example", who.to_lowercase(), if who == "Lena" { "northfield" } else { "northway" });
    Heard { sent, name: who.to_owned(), people: vec![email.clone()], email, subject: subject.to_owned(), body: body.to_owned(), day: Some(today() - chrono::Duration::days(ago)) }
}

fn mail<'a>(text: &'a str, subject: &'a str) -> Going<'a> {
    Going { text, subject, to: vec!["priya@northway.example".into()], ..Default::default() }
}

fn brief(found: &[Value]) -> Vec<(&str, &str, &str)> {
    found.iter().map(|f| (f["kind"].as_str().unwrap(), f["words"].as_str().unwrap(), f["to"].as_str().unwrap_or(""))).collect()
}

#[test]
fn a_count_told_differently_before() {
    let d = Desk::new();
    let heard = [letter(true, "Priya", "P2 build", "We need eight packs on site for the build.", 1), letter(false, "Veltro", "Quote: 8 × 60 kWh packs", "Six weeks from order.", 1)];
    let found = d.look(&heard, &mail("Hi Priya,\n\nThe build week is confirmed, and we'll have ten packs on site by Monday.", "Re: P2 build dates"));
    assert_eq!(brief(&found), vec![("count", "ten", "eight")]);
    assert_eq!((found[0]["from"]["in"].as_str(), found[0]["from"]["name"].as_str(), found[0]["what"].as_str()), (Some("sent"), Some("Priya"), Some("packs")));
    assert_eq!(found[0]["too"]["name"], "Veltro");
    // Digits stay digits, and what agrees is left alone.
    assert_eq!(brief(&d.look(&heard, &mail("We'll have 10 packs on site for the build.", ""))), vec![("count", "10", "8")]);
    assert!(d.look(&heard, &mail("We'll have eight packs on site for the build.", "")).is_empty());
}

#[test]
fn a_count_is_not_questioned_when_it_may_be_right() {
    let d = Desk::new();
    let told = letter(true, "Priya", "P2 build", "We need eight packs on site for the build.", 3);
    let say = |heard: &[Heard], text: &str| d.look(heard, &mail(text, "Re: P2 build")).len();
    // Something newer says ten; it says it changed; it asks; it is another kind of pack, or a length of time.
    assert_eq!(say(&[letter(false, "Sam", "P2 build", "The build needs ten packs on site.", 1), told.clone()], "We'll have ten packs on site."), 0);
    assert_eq!(say(&[told.clone()], "We now need ten packs on site for the build."), 0);
    assert_eq!(say(&[told.clone()], "Do we need ten packs on site for the build?"), 0);
    assert_eq!(say(&[told.clone()], "Two spare packs stay sealed on site."), 0);
    assert_eq!(say(&[told.clone()], "Packs arrive on site in two weeks."), 0);
    // A stranger's letter about other packs is about something else.
    assert_eq!(d.look(&[letter(false, "Ann", "Holiday", "I packed eight packs of crisps.", 1)], &mail("We'll have ten packs on site.", "P2 build")).len(), 0);
}

#[test]
fn a_day_the_calendar_or_a_page_says_otherwise() {
    let d = Desk::new();
    d.calendar.add("Work", &crate::calendar::Draft { title: Some("Crash test".into()), start: Some("2027-01-14T09:00".into()), end: Some("2027-01-14T10:00".into()), ..Default::default() }).unwrap();
    let found = d.look(&[], &mail("The crash test is on Friday, January 15.", "Test"));
    assert_eq!(brief(&found), vec![("day", "Friday, January 15", "Thursday, January 14")]);
    assert_eq!(found[0]["from"]["in"], "event");
    assert!(d.look(&[], &mail("The crash test moved to Friday, January 15.", "Test")).is_empty());
    assert!(d.look(&[], &mail("The crash test is on Thursday, January 14.", "Test")).is_empty());
    assert!(d.look(&[], &mail("Lunch is on Friday, January 15.", "Test")).is_empty());
    d.put("docs/Kestrel/Deposit.md", "# Deposit\n\nThe Veltro deposit is due on January 20.\n\nThe Veltro deposit is $4,200.\n");
    assert_eq!(brief(&d.look(&[], &mail("The Veltro deposit is due on January 21. The Veltro deposit is $4,500.", ""))), vec![("day", "January 21", "January 20"), ("price", "$4,500", "$4,200")]);
}

#[test]
fn an_amount_another_page_has_differently() {
    let d = Desk::new();
    d.put("docs/Kestrel/Paint.md", "# Paint\n\nThe chassis paint quote is $4,200.\n");
    let found = d.look(&[], &mail("The chassis paint quote is $2,400.", ""));
    assert_eq!(brief(&found), vec![("price", "$2,400", "$4,200")]);
    assert_eq!(found[0]["from"]["title"], "Paint");
    assert!(d.look(&[], &mail("The paint is $2,400.", "")).is_empty());
}

#[test]
fn a_weekday_that_is_not_on_its_date() {
    let d = Desk::new();
    let found = d.look(&[], &mail("See you Friday, January 14.", ""));
    assert_eq!(brief(&found), vec![("weekday", "Friday, January 14", "Thursday, January 14")]);
}

#[test]
fn a_document_against_the_sheet_it_goes_with_and_a_name_to_keep_out() {
    let d = Desk::new();
    let page = "# Build brief\n\n## Packs\n\nEight packs from Veltro for the build.\n\nThey go on the sled at Northfield.\n";
    d.put("docs/P2/Build brief.md", page);
    d.put("sheets/P2 budget/Costs.csv", "Item,Qty,Cost\nVeltro packs for the build,10,9000\nPaint,2,40\n");
    let heard = [letter(false, "Lena", "Tests", "One more thing. Please do not mention us by name until March.", 20)];
    let found = d.look(&heard, &Going { text: page, subject: "Build brief", path: Some("docs/P2/Build brief.md"), ..Default::default() });
    assert_eq!(brief(&found), vec![("count", "Eight", "Ten"), ("quiet", "Northfield", "")]);
    assert_eq!((found[0]["from"]["title"].as_str(), found[0]["from"]["row"].as_u64()), (Some("P2 budget"), Some(2)));
    // Writing to the one who asked, it is no secret.
    assert!(d.look(&heard, &Going { text: "The sled at Northfield is ready.", to: vec!["lena@northfield.example".into()], ..Default::default() }).is_empty());
}

#[test]
fn something_said_to_be_attached() {
    let d = Desk::new();
    d.put("docs/P2/Build brief.md", "# Build brief\n");
    d.put("docs/P2/Supplier notes.md", "# Supplier notes\n");
    let going = |text| Going { bare: true, ..mail(text, "P2 build") };
    let found = d.look(&[], &going("Hi Priya,\n\nThe brief is attached."));
    assert_eq!((found[0]["kind"].as_str(), found[0]["words"].as_str(), found[0]["file"]["path"].as_str()), (Some("attach"), Some("attached"), Some("P2/Build brief.md")));
    assert!(d.look(&[], &going("See attached."))[0]["file"].is_null());
    for fine in ["Thanks for the file you attached.", "Is it attached?", "> The brief is attached.", "I'm quite attached"] {
        let found = d.look(&[], &going(fine));
        assert!(found.is_empty() || fine == "I'm quite attached", "{fine}");
    }
    assert!(d.look(&[], &Going { bare: false, ..going("The brief is attached.") }).is_empty());
}

/// How long a look takes on a large workspace: `CARGO_PROFILE_RELEASE_LTO=off cargo test --release -p mobius-workspace large_look -- --ignored --nocapture`.
#[test]
#[ignore = "a measurement, not a check"]
fn large_look() {
    let d = Desk::new();
    let words = ["The supplier confirmed eight packs", "Sam asked about the camera", "Build review held on March 3, 2027", "Budget is $4,200 for paint", "Nothing new on the motor bench", "Met on Tuesday about the harness"];
    for n in 0..5_000usize {
        let lines = if n % 50 == 0 { 3_000 } else { 40 };
        let body: String = (0..lines).map(|l| format!("{} for item {n}-{l}, with a few more words to read.\n\n", words[(n + l) % words.len()])).collect();
        d.put(&format!("{}/Bulk {}/Page {n}.md", ["docs", "notes", "slides"][n % 3], n % 40), &format!("# Page {n}\n\n{body}"));
        // Ten pages a day, back from today.
        let file = d.dir.path().join("work").join(format!("{}/Bulk {}/Page {n}.md", ["docs", "notes", "slides"][n % 3], n % 40));
        fs::File::options().write(true).open(file).unwrap().set_modified(SystemTime::now() - std::time::Duration::from_secs(8_640 * n as u64)).unwrap();
    }
    for s in 0..4 {
        let rows: String = (0..8_000).map(|r| format!("Row {r},Jan {},$1{r},=A{r},{r},Some packs here,2027-03-0{},x,y,z\n", r % 28 + 1, r % 9 + 1)).collect();
        d.put(&format!("sheets/Big {s}/Data.csv"), &format!("Step,When,Cost,F,Qty,Words,Day,A,B,C\n{rows}"));
    }
    let heard: Vec<Heard> = (0..160).map(|n| letter(n % 2 == 0, "Priya", "News", &"A line of a letter about eight packs on Tuesday.\n".repeat(60), n)).collect();
    for (what, text) in [("a count", "We'll have ten packs on site."), ("a day", "The build review is on March 5, 2027."), ("a price", "The budget for paint is $4,350."), ("all, and nothing attached", "We'll have ten packs on site.\nThe build review is on March 5, 2027.\nThe budget for paint is $4,350.\nThe plan is attached."), ("nothing like it", "We'll have ten gearboxes on the lorry, for $99.\nThe gearbox lorry comes on March 9, 2027."), ("plain words", "Thanks, that all sounds good to me.")] {
        let start = std::time::Instant::now();
        let found = d.look(&heard, &Going { text, subject: "Build", to: vec!["priya@northway.example".into()], bare: true, ..Going::default() });
        eprintln!("{what}: {:?}, {} found", start.elapsed(), found.len());
    }
}
