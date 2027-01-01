//! One look at what is watched: what is so now, what is new since the last look, and what that leaves for the next.
//! What it looks at comes through [`World`], so that a test can change it under a watch.
use std::collections::HashSet;

use serde_json::{Value, json};

use super::{DAY_MS, Mark, Trouble, Watch, What, books, moment};
use crate::assistant::web::Page;

/// Ids kept of what was seen already, newest last.
const MOST_SEEN: usize = 2_000;
/// What a model is asked about at one look. The rest waits for the next.
const MOST_READ: usize = 5;

/// A message in the inbox.
#[derive(Debug, Clone, Default)]
pub struct Mail {
    pub id: String,
    pub name: String,
    pub email: String,
    pub subject: String,
    pub preview: String,
    pub files: Vec<String>,
    pub at: i64,
}

#[derive(Debug, Clone, Default)]
pub struct File {
    /// How it is opened: `files/…` in the workspace, or its whole path on this computer.
    pub path: String,
    pub name: String,
    pub changed: i64,
    pub size: u64,
}

/// Something in the calendar, with its times here in milliseconds.
#[derive(Debug, Clone, Default)]
pub struct Event {
    pub id: String,
    pub title: String,
    pub day: String,
    pub start: i64,
    pub end: i64,
    pub place: String,
}

pub trait World {
    fn mail(&self) -> Vec<Mail>;
    fn files(&self, folder: &str) -> Result<Vec<File>, Trouble>;
    fn page(&self, url: &str) -> Result<Page, Trouble>;
    /// The sheet's name as it is kept, and its worked-out cells.
    fn sheet(&self, workbook: &str, sheet: &str) -> Result<(String, Vec<Vec<String>>), Trouble>;
    fn number(&self, database: &str, sql: &str) -> Result<Option<f64>, Trouble>;
    fn events(&self, now: i64) -> Result<Vec<Event>, Trouble>;
    fn books(&self) -> Vec<books::Book>;
    /// Whether what `about` names (`{"mail": id}` or `{"file": path}`) is what the person means. Asks a model.
    fn means(&self, about: &Value, what: &str) -> Result<bool, Trouble>;
}

/// One time it happened.
#[derive(Debug, Clone, PartialEq)]
pub struct Hit {
    /// What is said of it, where the watch has no words of its own for that.
    pub title: Option<String>,
    pub line: String,
    pub open: Value,
    /// What it is, for the one who gets the next step ready.
    pub about: Value,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Look {
    /// What is so now, in a few words: "$249", "The last came on Tuesday".
    pub saw: String,
    pub seen: Value,
    pub hits: Vec<Hit>,
    /// There is nothing left to wait for.
    pub over: bool,
}

/// A number as it stands in a cell: `$1,240.50`, `(12)`, `35%`.
pub fn number(text: &str) -> Option<f64> {
    let t = text.trim();
    let minus = t.starts_with('-') || t.starts_with('−') || (t.starts_with('(') && t.ends_with(')'));
    let digits: String = t.chars().filter(|c| c.is_ascii_digit() || *c == '.').collect();
    if digits.is_empty() || t.chars().filter(|c| c.is_alphabetic()).count() > 3 {
        return None;
    }
    digits.parse::<f64>().ok().map(|n| if minus { -n } else { n })
}

/// "B12" as row and column from nought.
fn cell_at(cell: &str) -> Option<(usize, usize)> {
    let letters: String = cell.chars().take_while(char::is_ascii_alphabetic).collect();
    let row: usize = cell[letters.len()..].parse().ok()?;
    let col = letters.chars().try_fold(0usize, |n, c| n.checked_mul(26)?.checked_add(c.to_ascii_uppercase() as usize - 64))?;
    Some((row.checked_sub(1)?, col.checked_sub(1)?))
}

fn words_in(hay: &str, words: &str) -> bool {
    let hay = hay.to_lowercase();
    words.to_lowercase().split_whitespace().all(|w| hay.contains(w.trim_matches(|c: char| !c.is_alphanumeric())))
}

/// Whether a message is from someone: a whole address, a domain, or every word of a name.
fn from_them(m: &Mail, from: &str) -> bool {
    let from = from.trim().to_lowercase();
    let email = m.email.to_lowercase();
    if from.contains('@') {
        return if from.starts_with('@') { email.ends_with(&from) } else { email == from };
    }
    let whole = |hay: &str, w: &str| hay.split(|c: char| !c.is_alphanumeric()).any(|h| h == w);
    let (name, mut words) = (format!("{} {}", m.name.to_lowercase(), email), from.split_whitespace());
    !from.is_empty() && words.all(|w| whole(&name, w) || name.contains(w) && w.len() > 3)
}

fn known(before: &Value) -> Option<HashSet<&str>> {
    before["ids"].as_array().map(|a| a.iter().filter_map(Value::as_str).collect())
}

/// What was seen with what is there now, the newest last, those left for the next look left out.
fn ids(before: &Value, now: &[String], later: &HashSet<String>) -> Value {
    let here: HashSet<&str> = now.iter().map(String::as_str).collect();
    let mut all: Vec<&str> = before["ids"].as_array().into_iter().flatten().filter_map(Value::as_str).filter(|i| !here.contains(i)).collect();
    all.extend(now.iter().map(String::as_str).filter(|i| !later.contains(*i)));
    let over = all.len().saturating_sub(MOST_SEEN.max(now.len()));
    json!({ "ids": all[over..] })
}

/// "Today at 11:42", "Tuesday", "12 November".
fn when(at: i64, now: i64) -> String {
    use chrono::{Local, TimeZone};
    let (Some(t), Some(n)) = (Local.timestamp_millis_opt(at).single(), Local.timestamp_millis_opt(now).single()) else { return String::new() };
    match (n.date_naive() - t.date_naive()).num_days() {
        0 => format!("today at {}", clock(at)),
        1 => "yesterday".into(),
        2..=6 => format!("on {}", t.format("%A")),
        _ => format!("on {}", t.format("%B %-d")),
    }
}

/// "11:42 AM".
pub fn clock(at: i64) -> String {
    use chrono::{Local, TimeZone};
    Local.timestamp_millis_opt(at).single().map(|t| t.format("%-I:%M %p").to_string()).unwrap_or_default()
}

/// Something new among things that come one by one, each with its id, when it came, and what is said of it.
struct Came {
    id: String,
    at: i64,
    line: String,
    open: Value,
    about: Value,
    name: String,
}

fn arrivals(world: &dyn World, mut came: Vec<Came>, all: Vec<String>, means: &str, before: &Value, now: i64, none: &str) -> Result<Look, Trouble> {
    came.sort_by_key(|c| c.at);
    let Some(known) = known(before) else {
        // The first look: what is there is where things stand.
        let mut last = None;
        for c in came.iter().rev().take(MOST_READ) {
            if means.is_empty() || world.means(&c.about, means)? {
                last = Some(c);
                break;
            }
        }
        let saw = last.map_or_else(|| none.to_owned(), |c| format!("The last came {}: {}", when(c.at, now), c.name));
        let mut seen = ids(before, &all, &HashSet::new());
        seen["example"] = last.map_or(Value::Null, |c| c.about.clone());
        return Ok(Look { saw, seen, hits: Vec::new(), over: false });
    };
    let (mut hits, mut later, mut asked, mut last) = (Vec::new(), HashSet::new(), 0, None);
    for c in came.iter().filter(|c| !known.contains(c.id.as_str())) {
        if !means.is_empty() {
            if asked >= MOST_READ {
                later.insert(c.id.clone());
                continue;
            }
            asked += 1;
            match world.means(&c.about, means) {
                Ok(true) => {}
                Ok(false) => continue,
                // What was told of stays told of; this one and those after it wait for a model that answers.
                Err(t) if hits.is_empty() => return Err(t),
                Err(_) => {
                    later.insert(c.id.clone());
                    asked = MOST_READ;
                    continue;
                }
            }
        }
        hits.push(Hit { title: None, line: c.line.clone(), open: c.open.clone(), about: c.about.clone() });
        last = Some(c);
    }
    let saw = last.map(|c| format!("The last came {}: {}", when(c.at, now), c.name));
    Ok(Look { saw: saw.unwrap_or_default(), seen: ids(before, &all, &later), hits, over: false })
}

/// A number that passes a mark: told as it does, and again only after it went back.
fn level(mark: &Mark, n: f64, shown: String, name: &str, open: Value, before: &Value) -> Look {
    let met = mark.met(n);
    let hits = if met && before["met"] == false {
        let was = before["shown"].as_str().filter(|w| *w != shown).map(|w| format!("It was {w}")).unwrap_or_default();
        let title = (!name.is_empty()).then(|| format!("{name} is {shown}"));
        let line = if title.is_some() { was } else { format!("It is {shown}. {was}").trim().to_owned() };
        vec![Hit { title, line, open, about: Value::Null }]
    } else {
        Vec::new()
    };
    Look { saw: shown.clone(), seen: json!({ "met": met, "shown": shown }), hits, over: false }
}

/// A number without a tail of noughts, with its thousands apart.
fn plain(n: f64) -> String {
    let cents = (n * 100.0).round() as i64;
    books::money(cents, "USD").replacen('$', "", 1)
}

pub fn look(w: &Watch, now: i64, world: &dyn World) -> Result<Look, Trouble> {
    let before = &w.seen;
    let mut got = match &w.what {
        What::Mail { from, about, means } => {
            let all = world.mail();
            let came = all.iter().filter(|m| (from.is_empty() || from_them(m, from)) && words_in(&format!("{} {} {}", m.subject, m.preview, m.files.join(" ")), about)).map(|m| {
                let who = m.name.split_whitespace().next().unwrap_or(&m.email);
                let subject = if m.subject.trim().is_empty() { "a message with no subject".to_owned() } else { format!("“{}”", m.subject.trim().chars().take(80).collect::<String>()) };
                Came { id: m.id.clone(), at: m.at, line: format!("{who} sent {subject} at {}", clock(m.at)), open: json!({ "mail": m.id }), about: json!({ "mail": m.id }), name: m.subject.trim().chars().take(60).collect() }
            }).collect();
            arrivals(world, came, all.iter().map(|m| m.id.clone()).collect(), means, before, now, "None has come yet")?
        }
        What::NoReply { from, by } => {
            let by = moment(by).unwrap_or(w.until_ms);
            let came = world.mail().into_iter().find(|m| m.at > w.made_ms && from_them(m, from));
            let late = came.is_none() && now >= by;
            let hits = if late { vec![Hit { title: None, line: "Nothing has come in the time you gave".into(), open: json!({ "from": from }), about: json!({ "from": from }) }] } else { Vec::new() };
            Look { saw: if came.is_some() { "An answer came".into() } else { "No answer yet".into() }, seen: json!({ "met": late }), over: came.is_some(), hits }
        }
        What::File { folder, name, ends, means, changes } => {
            let here = world.files(folder)?;
            let id = |f: &File| if *changes { format!("{}|{}|{}", f.path, f.changed, f.size) } else { f.path.clone() };
            // Half a download is not a file that came, and one still growing waits for the next look.
            let whole = |f: &&File| !["crdownload", "part", "partial", "tmp", "download", "opdownload"].contains(&f.name.rsplit('.').next().unwrap_or("").to_lowercase().as_str()) && !f.name.starts_with('.') && !f.name.starts_with("~$");
            let here: Vec<&File> = here.iter().filter(whole).filter(|f| before.is_null() || now - f.changed > 1_500).collect();
            let came = here.iter().filter(|f| (ends.is_empty() || f.name.to_lowercase().ends_with(&format!(".{ends}"))) && words_in(&f.name, name)).map(|f| Came { id: id(f), at: f.changed, line: if *changes { format!("{} changed in {folder}", f.name) } else { format!("{} in {folder}", f.name) }, open: json!({ "file": f.path }), about: json!({ "file": f.path }), name: f.name.clone() }).collect();
            arrivals(world, came, here.iter().map(|f| id(f)).collect(), means, before, now, if *changes { "Nothing has changed yet" } else { "None is there yet" })?
        }
        What::Page { url, price, in_stock, words, gone } => super::page::look((url, price, *in_stock, words, *gone), &world.page(url)?, &w.name, before)?,
        What::Cell { workbook, sheet, cell, mark } => {
            let (sheet, rows) = world.sheet(workbook, sheet)?;
            let (row, col) = cell_at(cell).ok_or_else(|| Trouble::plain(format!("{cell} is not a cell")))?;
            let shown = rows.get(row).and_then(|r| r.get(col)).map(|c| c.trim().to_owned()).unwrap_or_default();
            let n = number(&shown).ok_or_else(|| Trouble::plain(format!("There is no number in {cell} of {workbook}")))?;
            level(mark, n, shown, &w.name, json!({ "sheet": format!("{workbook}/{sheet}"), "cell": cell }), before)
        }
        What::Row { workbook, sheet } => {
            let (sheet, rows) = world.sheet(workbook, sheet)?;
            let full: Vec<&Vec<String>> = rows.iter().filter(|r| r.iter().any(|c| !c.trim().is_empty())).collect();
            let (n, was) = (full.len(), before["rows"].as_u64().unwrap_or(0) as usize);
            let line = full.last().map(|r| r.iter().map(|c| c.trim()).filter(|c| !c.is_empty()).take(4).collect::<Vec<_>>().join(", ").chars().take(120).collect::<String>()).unwrap_or_default();
            let open = json!({ "sheet": format!("{workbook}/{sheet}") });
            let hits = if !before.is_null() && n > was { vec![Hit { title: None, line: if n - was == 1 { line.clone() } else { format!("{} rows were added", n - was) }, open: open.clone(), about: open }] } else { Vec::new() };
            // One taken out doesn't make the next one an old one.
            Look { saw: if n < 2 { "No rows yet".into() } else { format!("The last row: {line}") }, seen: json!({ "rows": n }), hits, over: false }
        }
        What::Number { database, sql, mark } => {
            let n = world.number(database, sql)?.ok_or_else(|| Trouble::plain(format!("{database} gives no number for that")))?;
            level(mark, n, plain(n), &w.name, json!({ "database": database }), before)
        }
        What::Event { about, before: minutes } => {
            let all: Vec<Event> = world.events(now)?.into_iter().filter(|e| words_in(&format!("{} {}", e.title, e.place), about)).collect();
            let known = known(before).unwrap_or_default();
            let key = |e: &Event| format!("{}|{}", e.id, e.start);
            let due = |e: &Event| match minutes { Some(m) => now >= e.start - m * 60_000 && now < e.start, None => now >= e.end && now - e.end < DAY_MS / 2 && e.end > w.made_ms };
            let now_due: Vec<&Event> = all.iter().filter(|e| due(e)).collect();
            let hits = now_due.iter().filter(|e| !known.contains(key(e).as_str())).map(|e| {
                let line = match minutes { Some(_) => format!("At {}{}", clock(e.start), if e.place.is_empty() { String::new() } else { format!(", {}", e.place) }), None => format!("It ended at {}", clock(e.end)) };
                Hit { title: Some(match minutes { Some(_) => format!("{} starts soon", e.title), None => format!("{} is over", e.title) }), line, open: json!({ "event": e.id, "day": e.day }), about: json!({ "event": e.id, "day": e.day }) }
            }).collect();
            let next = all.iter().filter(|e| minutes.map_or(e.end, |_| e.start) > now).min_by_key(|e| e.start);
            let keys: Vec<String> = now_due.iter().map(|e| key(e)).collect();
            Look { saw: next.map_or_else(|| "Nothing like it is planned".into(), |e| format!("Next: {}, {} at {}", e.title, day_of(e.start, now), clock(e.start))), seen: ids(before, &keys, &HashSet::new()), hits, over: false }
        }
        What::Bill { payee } => {
            let books = world.books();
            if books.is_empty() {
                return Err(Trouble::plain("There is no book in Finance yet"));
            }
            let rises: Vec<(&books::Book, books::Txn, i64)> = books.iter().flat_map(|b| b.rises(payee).into_iter().map(move |(t, was)| (b, t, was))).collect();
            let known = known(before);
            let hits = rises.iter().filter(|(_, t, _)| known.as_ref().is_some_and(|k| !k.contains(t.id.as_str()))).map(|(b, t, was)| {
                let of = |c: i64| books::money(-c, &b.currency);
                Hit { title: Some(format!("{} went up to {}", t.payee, of(t.amount))), line: format!("It was {} before", of(*was)), open: json!({ "book": b.path }), about: json!({ "book": b.path }) }
            }).collect();
            let last = books.iter().flat_map(|b| b.txns.iter().map(move |t| (b, t))).filter(|(_, t)| !payee.is_empty() && t.amount < 0 && t.payee.to_lowercase().contains(&payee.to_lowercase())).max_by(|a, b| a.1.date.cmp(&b.1.date));
            if !payee.is_empty() && last.is_none() {
                return Err(Trouble::plain(format!("There is no bill from {payee} in Finance")));
            }
            Look { saw: last.map_or_else(|| "Nothing has gone up since".into(), |(b, t)| format!("{} now", books::money(-t.amount, &b.currency))), seen: ids(before, &rises.iter().map(|r| r.1.id.clone()).collect::<Vec<_>>(), &HashSet::new()), hits, over: false }
        }
        What::Balance { account, mark } => {
            let books = world.books();
            let all: Vec<(&books::Book, &(String, String, i64))> = books.iter().flat_map(|b| b.accounts.iter().map(move |a| (b, a))).collect();
            let found = if account.is_empty() && all.len() == 1 { all.first() } else { all.iter().find(|(_, a)| a.1.eq_ignore_ascii_case(account)).or_else(|| all.iter().find(|(_, a)| !account.is_empty() && words_in(&a.1, account))) };
            let names = || all.iter().map(|(_, a)| a.1.as_str()).collect::<Vec<_>>().join(", ");
            let (book, a) = found.ok_or_else(|| Trouble::plain(if all.is_empty() { "There is no book in Finance yet".into() } else { format!("Which account? There are {}", names()) }))?;
            let cents = book.balance(&a.0).unwrap_or(0);
            level(mark, cents as f64 / 100.0, books::money(cents, &book.currency), if w.name.is_empty() { &a.1 } else { &w.name }, json!({ "book": book.path }), before)
        }
    };
    if got.saw.is_empty() {
        got.saw.clone_from(&w.saw);
    }
    Ok(got)
}

fn day_of(at: i64, now: i64) -> String {
    use chrono::{Local, TimeZone};
    let (Some(t), Some(n)) = (Local.timestamp_millis_opt(at).single(), Local.timestamp_millis_opt(now).single()) else { return String::new() };
    match (t.date_naive() - n.date_naive()).num_days() { 0 => "today".into(), 1 => "tomorrow".into(), 2..=6 => t.format("%A").to_string(), _ => t.format("%B %-d").to_string() }
}
