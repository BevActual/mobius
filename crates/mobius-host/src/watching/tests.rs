#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
use std::cell::RefCell;

use serde_json::{Value, json};

use super::look::{Event, File, Look, Mail, World, look};
use super::*;
use crate::assistant::web::{Page, read_html};

/// A world a test changes under a watch.
#[derive(Default)]
struct Made {
    mail: RefCell<Vec<Mail>>,
    files: RefCell<Vec<File>>,
    html: RefCell<Option<String>>,
    at: RefCell<String>,
    cells: RefCell<Vec<Vec<String>>>,
    n: RefCell<Option<f64>>,
    events: RefCell<Vec<Event>>,
    books: RefCell<Vec<books::Book>>,
    /// What the model says yes to, and whether there is one.
    yes: RefCell<Vec<String>>,
    no_model: RefCell<bool>,
    asked: RefCell<usize>,
}

impl World for Made {
    fn mail(&self) -> Vec<Mail> { self.mail.borrow().clone() }
    fn files(&self, _: &str) -> Result<Vec<File>, Trouble> { Ok(self.files.borrow().clone()) }
    fn page(&self, url: &str) -> Result<Page, Trouble> {
        let at = self.at.borrow();
        self.html.borrow().as_ref().map(|h| read_html(if at.is_empty() { url } else { &at }, h)).ok_or_else(|| Trouble::passing("no answer"))
    }
    fn sheet(&self, _: &str, s: &str) -> Result<(String, Vec<Vec<String>>), Trouble> { Ok((if s.is_empty() { "Sheet1".into() } else { s.into() }, self.cells.borrow().clone())) }
    fn number(&self, _: &str, _: &str) -> Result<Option<f64>, Trouble> { Ok(*self.n.borrow()) }
    fn events(&self, _: i64) -> Result<Vec<Event>, Trouble> { Ok(self.events.borrow().clone()) }
    fn books(&self) -> Vec<books::Book> { self.books.borrow().clone() }
    fn means(&self, about: &Value, _: &str) -> Result<bool, Trouble> {
        if *self.no_model.borrow() { return Err(Trouble::passing("no model")); }
        *self.asked.borrow_mut() += 1;
        let id = about["mail"].as_str().or(about["file"].as_str()).unwrap();
        Ok(self.yes.borrow().iter().any(|y| y == id))
    }
}

const NOW: i64 = 1_798_800_000_000;
const MIN: i64 = 60_000;

fn watch(args: Value) -> Watch {
    let mut args = args;
    if args["title"].is_null() { args["title"] = json!("It happens"); }
    read(&args, NOW).unwrap()
}

/// Looks, keeps what the look leaves, and gives it.
fn step(w: &mut Watch, now: i64, world: &Made) -> Look {
    let l = look(w, now, world).unwrap();
    (w.seen, w.saw) = (l.seen.clone(), l.saw.clone());
    l
}

fn mail(id: &str, name: &str, email: &str, subject: &str, at: i64) -> Mail {
    Mail { id: id.into(), name: name.into(), email: email.into(), subject: subject.into(), at, ..Mail::default() }
}

#[test]
fn mail_is_told_once_it_comes_and_not_what_was_there() {
    let world = Made::default();
    world.mail.borrow_mut().push(mail("1", "Jonas Veltro", "jonas@veltro.example", "Quote, 20 packs", NOW - 86_400_000));
    let mut w = watch(json!({ "kind": "mail", "from": "Veltro", "about": "quote" }));
    let first = step(&mut w, NOW, &world);
    assert!(first.hits.is_empty() && first.saw.contains("Quote, 20 packs"), "{first:?}");
    world.mail.borrow_mut().push(mail("2", "Ann Velt", "ann@other.example", "Quote", NOW + MIN));
    world.mail.borrow_mut().push(mail("3", "Jonas Veltro", "jonas@veltro.example", "Lunch?", NOW + MIN));
    assert!(step(&mut w, NOW + MIN, &world).hits.is_empty(), "someone else, and something else");
    world.mail.borrow_mut().push(mail("4", "Jonas Veltro", "jonas@veltro.example", "Quote, 40 packs", NOW + 2 * MIN));
    let hit = step(&mut w, NOW + 2 * MIN, &world).hits;
    assert_eq!(hit.len(), 1);
    assert!(hit[0].line.starts_with("Jonas sent “Quote, 40 packs” at "), "{}", hit[0].line);
    assert_eq!(hit[0].open, json!({ "mail": "4" }));
    assert!(step(&mut w, NOW + 3 * MIN, &world).hits.is_empty(), "once for each");
}

#[test]
fn a_model_judges_only_what_is_new_and_nothing_is_lost_while_there_is_none() {
    let world = Made::default();
    world.mail.borrow_mut().push(mail("old", "Jo", "jo@a.example", "Hi", NOW - MIN));
    let mut w = watch(json!({ "kind": "mail", "from": "jo@a.example", "means": "a price quote", "each_time": true }));
    step(&mut w, NOW, &world);
    let asked = *world.asked.borrow();
    for i in 0..7 { world.mail.borrow_mut().push(mail(&format!("m{i}"), "Jo", "jo@a.example", "Hello", NOW + i)); }
    *world.yes.borrow_mut() = vec!["m1".into(), "m6".into()];
    *world.no_model.borrow_mut() = true;
    assert!(look(&w, NOW + MIN, &world).is_err());
    *world.no_model.borrow_mut() = false;
    assert_eq!(step(&mut w, NOW + 2 * MIN, &world).hits.iter().map(|h| h.open["mail"].as_str().unwrap().to_owned()).collect::<Vec<_>>(), ["m1"]);
    assert_eq!(*world.asked.borrow() - asked, 5, "five at a look");
    assert_eq!(step(&mut w, NOW + 3 * MIN, &world).hits[0].open["mail"], "m6", "the rest at the next");
    step(&mut w, NOW + 4 * MIN, &world);
    assert_eq!(*world.asked.borrow() - asked, 7, "each only once");
}

#[test]
fn no_reply_waits_for_its_time_and_is_over_when_one_comes() {
    use chrono::TimeZone;
    let by = chrono::Local.timestamp_millis_opt(NOW + 60 * MIN).unwrap().format("%Y-%m-%dT%H:%M").to_string();
    let args = json!({ "kind": "no_reply", "from": "Priya", "by": by });
    let world = Made::default();
    world.mail.borrow_mut().push(mail("before", "Priya N", "priya@a.example", "Old", NOW - MIN));
    let mut w = watch(args.clone());
    assert!(step(&mut w, NOW, &world).hits.is_empty());
    assert!(step(&mut w, NOW + 58 * MIN, &world).hits.is_empty(), "not before its time");
    assert_eq!(step(&mut w, NOW + 61 * MIN, &world).hits.len(), 1);
    let mut w = watch(args);
    step(&mut w, NOW, &world);
    world.mail.borrow_mut().push(mail("re", "Priya N", "priya@a.example", "Re: Old", NOW + MIN));
    let l = step(&mut w, NOW + 61 * MIN, &world);
    assert!(l.hits.is_empty() && l.over, "{l:?}");
    assert!(read(&json!({ "kind": "no_reply", "title": "x", "from": "Priya", "by": "2020-01-01T10:00" }), NOW).is_err());
}

#[test]
fn a_file_is_told_when_it_is_whole() {
    let file = |name: &str, changed| File { path: format!("/d/{name}"), name: name.into(), changed, size: 10 };
    let world = Made::default();
    world.files.borrow_mut().push(file("old.pdf", NOW - 9 * MIN));
    let mut w = watch(json!({ "kind": "file", "folder": "Downloads", "ends": ".PDF", "each_time": true }));
    assert!(step(&mut w, NOW, &world).saw.contains("old.pdf"));
    world.files.borrow_mut().extend([file("a.pdf.crdownload", NOW), file("photo.png", NOW), file("a.pdf", NOW + MIN)]);
    assert!(step(&mut w, NOW + MIN, &world).hits.is_empty(), "still being written");
    let l = step(&mut w, NOW + 2 * MIN, &world);
    assert_eq!(l.hits.len(), 1);
    assert_eq!(l.hits[0].line, "a.pdf in Downloads");
    // One that changes.
    let mut w = watch(json!({ "kind": "file", "folder": "Downloads", "name": "old", "changes": true, "each_time": true }));
    step(&mut w, NOW + 3 * MIN, &world);
    world.files.borrow_mut()[0].changed = NOW + 4 * MIN;
    assert_eq!(step(&mut w, NOW + 5 * MIN, &world).hits.len(), 1);
}

const TOP: &str = "<p>Free shipping on orders over $35</p><h1>Arne chair in oak</h1>";

#[test]
fn a_price_is_the_thing_s_own_and_is_told_as_it_passes_the_mark() {
    let world = Made::default();
    let page = |p: &str| *world.html.borrow_mut() = Some(format!("<html><body>{TOP}{p}<p>Also: lamp $19</p></body></html>"));
    page("<p>$249.00</p>");
    let args = json!({ "url": "https://shop.example/arne", "below": 200, "name_of_it": "The chair", "each_time": true });
    let mut w = watch(args.clone());
    assert_eq!(step(&mut w, NOW, &world).saw, "$249.00", "not the shipping, not the lamp");
    page("<p><s>$249.00</s> $189.00</p>");
    let l = step(&mut w, NOW, &world);
    assert_eq!((l.hits[0].title.as_deref(), l.hits[0].line.as_str()), (Some("The chair is $189.00"), "It was $249.00"));
    assert!(step(&mut w, NOW, &world).hits.is_empty(), "told once while it stays so");
    page("<p>$220</p>");
    step(&mut w, NOW, &world);
    page("<p>$199</p>");
    assert_eq!(step(&mut w, NOW, &world).hits.len(), 1, "and again after it went back up");
    // Without its price another one is not taken for it.
    page("");
    assert!(look(&w, NOW, &world).unwrap_err().said.contains("price"));
    // Already so at the first look: nothing is told.
    page("<p>$150</p>");
    let mut w = watch(args);
    let l = step(&mut w, NOW, &world);
    assert!(l.hits.is_empty() && l.seen["met"] == true);
}

#[test]
fn a_shop_s_own_label_gives_the_price_and_whether_it_can_be_bought() {
    let world = Made::default();
    let page = |p: u32, stock: &str| *world.html.borrow_mut() = Some(format!(r#"<html><head><script type="application/ld+json">{{"@type":"Product","name":"Arne","offers":{{"price":{p},"priceCurrency":"USD","availability":"https://schema.org/{stock}"}}}}</script></head><body>{TOP}<p>Lamp $19</p><p>Arne</p><p>${p}</p></body></html>"#));
    page(249, "OutOfStock");
    let mut price = watch(json!({ "url": "https://shop.example/arne", "below": 200 }));
    let mut stock = watch(json!({ "url": "https://shop.example/arne", "in_stock": true }));
    assert_eq!(step(&mut price, NOW, &world).saw, "$249");
    assert_eq!(step(&mut stock, NOW, &world).saw, "Not to be had yet");
    page(189, "InStock");
    assert_eq!(step(&mut price, NOW, &world).hits[0].line, "It is $189. It was $249");
    assert_eq!(step(&mut stock, NOW, &world).hits.len(), 1);
}

#[test]
fn words_and_changes_on_a_page_and_a_page_that_asks_to_sign_in() {
    let world = Made::default();
    let page = |p: &str| *world.html.borrow_mut() = Some(format!("<html><head><title>Show</title></head><body><p>The March show at the harbour hall</p><p>{p}</p></body></html>"));
    page("Seen 12 times today by people like you");
    let mut words = watch(json!({ "url": "https://t.example/show", "words": "tickets on sale" }));
    let mut any = watch(json!({ "url": "https://t.example/show", "each_time": true }));
    step(&mut words, NOW, &world);
    step(&mut any, NOW, &world);
    page("Seen 13 times today by people like you");
    assert!(step(&mut any, NOW, &world).hits.is_empty(), "only a number changed");
    page("Tickets on  sale from Friday at nine in the morning");
    assert_eq!(step(&mut words, NOW, &world).hits.len(), 1);
    assert!(step(&mut any, NOW, &world).hits[0].line.contains("Friday"));
    page("Seen 13 times today by people like you");
    assert!(step(&mut any, NOW, &world).hits.is_empty(), "what was there before is not new");
    *world.at.borrow_mut() = "https://t.example/login?next=/show".into();
    assert!(look(&any, NOW, &world).unwrap_err().sign_in);
}

#[test]
fn numbers_rows_and_balances_pass_their_marks() {
    let world = Made::default();
    let cells = |left: &str| vec![vec!["Budget".into(), "Left".into()], vec!["P2".into(), left.to_owned()]];
    *world.cells.borrow_mut() = cells("$1,240");
    let mut cell = watch(json!({ "kind": "cell", "workbook": "P2 budget", "cell": "b2", "below": 500, "name_of_it": "P2 budget" }));
    let mut row = watch(json!({ "kind": "row", "workbook": "P2 budget", "each_time": true }));
    assert_eq!(step(&mut cell, NOW, &world).saw, "$1,240");
    step(&mut row, NOW, &world);
    *world.cells.borrow_mut() = cells("$480");
    assert_eq!(step(&mut cell, NOW, &world).hits[0].title.as_deref(), Some("P2 budget is $480"));
    world.cells.borrow_mut().push(vec!["P3".into(), "$9".into()]);
    assert_eq!(step(&mut row, NOW, &world).hits[0].line, "P3, $9");
    *world.cells.borrow_mut() = cells("soon");
    assert!(look(&cell, NOW, &world).is_err());

    *world.n.borrow_mut() = Some(3.0);
    let mut n = watch(json!({ "kind": "number", "database": "orders", "sql": "SELECT count(*) FROM late", "above": 5 }));
    step(&mut n, NOW, &world);
    *world.n.borrow_mut() = Some(6.0);
    assert_eq!(step(&mut n, NOW, &world).hits.len(), 1);

    let t = |id: &str, date: &str, payee: &str, amount| books::Txn { id: id.into(), date: date.into(), account: "a1".into(), payee: payee.into(), amount };
    *world.books.borrow_mut() = vec![books::Book { path: "money/Home/Household.json".into(), currency: "USD".into(), accounts: vec![("a1".into(), "Everyday".into(), 100_000)], txns: vec![t("1", "2026-10-01", "Streamly 8812", -1549), t("2", "2026-11-01", "Streamly 9921", -1549)] }];
    let mut bill = watch(json!({ "kind": "bill", "each_time": true }));
    let mut low = watch(json!({ "kind": "balance", "account": "everyday", "below": 500 }));
    step(&mut bill, NOW, &world);
    assert_eq!(step(&mut low, NOW, &world).saw, "$969.02");
    world.books.borrow_mut()[0].txns.extend([t("3", "2026-12-01", "Streamly 1123", -1799), t("4", "2026-12-02", "Van", -60_000)]);
    let l = step(&mut bill, NOW, &world);
    assert_eq!((l.hits.len(), l.hits[0].title.as_deref(), l.hits[0].line.as_str()), (1, Some("Streamly 1123 went up to $17.99"), "It was $15.49 before"));
    assert_eq!(step(&mut low, NOW, &world).hits[0].title.as_deref(), Some("Everyday is $351.03"));
    assert!(look(&watch(json!({ "kind": "balance", "account": "Savings", "below": 5 })), NOW, &world).unwrap_err().said.contains("Everyday"));
}

#[test]
fn a_meeting_is_told_before_it_starts_or_as_it_ends() {
    let world = Made::default();
    world.events.borrow_mut().push(Event { id: "e".into(), title: "Call with Mei".into(), day: "2027-01-01".into(), start: NOW + 60 * MIN, end: NOW + 90 * MIN, place: "Online".into() });
    let mut soon = watch(json!({ "kind": "event", "about": "mei", "minutes": 15, "each_time": true }));
    let mut over = watch(json!({ "kind": "event", "about": "mei", "after": true, "each_time": true }));
    let hits = |w: &mut Watch, at| step(w, NOW + at * MIN, &world).hits.len();
    assert_eq!([0, 44, 46, 50, 61].map(|at| hits(&mut soon, at)), [0, 0, 1, 0, 0]);
    assert_eq!([0, 61, 91, 95].map(|at| hits(&mut over, at)), [0, 0, 1, 0]);
}

#[test]
fn a_watch_is_offered_turned_on_told_once_and_kept() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("watches.json");
    let all = Watches::open(file.clone());
    let w = watch(json!({ "kind": "mail", "from": "Jo" }));
    let id = w.id.clone();
    all.offer(w);
    let now = now_ms();
    assert!(all.due(now, 0).is_empty(), "nothing is watched before the person says so");
    all.set(&id, &json!({ "state": "on" }), now).unwrap();
    let due = all.due(now, 0).remove(0);
    let hit = look::Hit { title: None, line: "x".into(), open: Value::Null, about: Value::Null };
    let looked = Look { saw: "a".into(), seen: json!({ "ids": [] }), hits: vec![hit.clone(), hit], over: false };
    let h = all.looked(&due, Ok(looked.clone()), now).unwrap();
    assert_eq!((h.hits.len(), h.watch.state), (1, State::Told));
    assert!(all.looked(&due, Ok(looked), now).is_none(), "a look that began before counts no more");
    let told = all.tell(&h.watch, "Jo wrote".into(), "x".into(), Value::Null, false);
    let again = Watches::open(file.clone());
    assert_eq!(again.all()["told"][0]["title"], "Jo wrote");
    assert!(again.read_told(&told.id) && again.all()["told"].as_array().unwrap().is_empty());
    assert!(again.due(now, 0).is_empty());

    // Stopped, and taken back.
    again.set(&id, &json!({ "state": "on", "each": true }), now).unwrap();
    let was = again.remove(&id).unwrap();
    assert!(again.put_back(&json!(was)) && again.due(now, 0).len() == 1);
    // What can't be seen is said once: at once when it won't mend by itself, and after a day when it may.
    let due = again.due(now, 0).remove(0);
    for i in 1..30 {
        assert_eq!(again.looked(&due, Err(Trouble::passing("no network")), now).unwrap().blind.is_some(), i == 24, "{i}");
    }
    again.set(&id, &json!({ "state": "paused" }), now).unwrap();
    assert!(again.due(now, 0).is_empty());
    again.set(&id, &json!({ "state": "on" }), now).unwrap();
    assert!(again.end_due(now + 200 * DAY_MS) && again.due(now, 0).is_empty());
    // A watch a newer Mobius made is left out and hurts no other.
    let mut raw: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
    let mut odd = raw["watches"][0].clone();
    odd["what"] = json!({ "kind": "weather" });
    raw["watches"].as_array_mut().unwrap().push(odd);
    std::fs::write(&file, raw.to_string()).unwrap();
    assert_eq!(Watches::open(file).all()["watches"].as_array().unwrap().len(), 1);
}

#[test]
fn what_is_asked_for_is_checked() {
    for (bad, says) in [
        (json!({ "kind": "mail", "title": "x" }), "who"), (json!({ "kind": "cell", "title": "x", "workbook": "A", "cell": "B2" }), "below"), (json!({ "title": "x", "url": "file:///etc/passwd" }), "http"),
        (json!({ "kind": "weather", "title": "x" }), "weather"), (json!({ "kind": "mail", "from": "Jo" }), "title"), (json!({ "kind": "mail", "title": "x", "from": "Jo", "until": "2020-01-01" }), "over"),
    ] {
        let said = read(&bad, NOW).unwrap_err();
        assert!(said.contains(says), "{bad}: {said}");
    }
}

#[test]
fn a_workbook_left_out_is_the_one_the_title_names_and_never_a_guess() {
    let books = ["Zq budget", "Zq budget 2027", "Visitors"].map(str::to_owned);
    let of = |args: Value| with_workbook(&args, &books)["workbook"].clone();
    assert_eq!(of(json!({ "kind": "cell", "title": "Zq budget total in B3 goes over 60" })), json!("Zq budget"));
    assert_eq!(of(json!({ "kind": "row", "title": "the ZQ Budget 2027 gets a new row" })), json!("Zq budget 2027"));
    assert_eq!(of(json!({ "kind": "cell", "title": "Visitors pass the Zq budget" })), Value::Null, "two are named");
    assert_eq!(of(json!({ "kind": "cell", "title": "The total goes over 60" })), Value::Null);
    assert_eq!(of(json!({ "kind": "cell", "title": "Visitors", "workbook": "zq budget" })), json!("zq budget"));
    assert_eq!(of(json!({ "kind": "cell", "title": "Zq budget goes over 60", "workbook": "Zq" })), json!("Zq budget"), "there is none called Zq");
    assert_eq!(of(json!({ "kind": "cell", "title": "The total", "workbook": "Gone" })), json!("Gone"), "said to be missing, by its name");
    assert_eq!(of(json!({ "kind": "mail", "title": "Visitors" })), Value::Null);
}

#[test]
fn a_folder_that_is_not_there_brings_those_with_a_name_like_it() {
    let all = || ["Zq scans", "Receipts", "Home/Old scans 2026", "Scanner", "Tax/Letters"].map(str::to_owned).to_vec();
    assert_eq!(like("Scans", all()), ["Zq scans", "Home/Old scans 2026"]);
    assert_eq!(like("files/the receipts/", all()), ["Receipts"]);
    assert!(like("Photos", all()).is_empty() && like("", all()).is_empty());
}
