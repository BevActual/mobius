//! Second look (docs/guide/second-look.md): what does not add up in a message about to be sent, or a document about to
//! be shared, against what the person's own files, mail and calendar say. Plain text and numbers, no model, and only
//! read. A wrong question is worse than a missing one, so it asks only where the sentence is about the same thing, the
//! other source is at least as new as anything that agrees with what is written, and the words do not say it changed.
use std::collections::BTreeSet;
use std::fs;
use std::path::Path;
use std::time::SystemTime;

use chrono::{DateTime, Datelike, Local, NaiveDate};
use serde_json::{Value, json};

use super::values::{self, dates, long_weekday, money, write_date, write_money};
use super::{PAGES, below, files, has_word, heading, subject, title_of};
use crate::calendar::Calendar;
use crate::sheets::parse_csv;

/// How far apart two days may be and still be the same thing's day, moved or mistyped.
const NEAR_DAYS: i64 = 21;
const MOST: usize = 5;
/// A thing said in this many places already is not looked for further: the newest are read first, and they have the word.
const ENOUGH: usize = 200;

/// A message the person sent or was sent, newest first.
#[derive(Debug, Clone, Default)]
pub struct Heard {
    pub sent: bool,
    /// Who it is from, or the first one it was sent to.
    pub name: String,
    pub email: String,
    /// Everyone on it.
    pub people: Vec<String>,
    pub subject: String,
    pub body: String,
    pub day: Option<NaiveDate>,
}

/// What is about to go out.
#[derive(Debug, Clone, Default)]
pub struct Going<'a> {
    pub text: &'a str,
    /// The message's subject, or the document's title.
    pub subject: &'a str,
    pub to: Vec<String>,
    /// The document itself ("docs/Kestrel/Build brief.md"), which is not held against itself.
    pub path: Option<&'a str>,
    /// A message with nothing attached.
    pub bare: bool,
}

pub struct Known<'a> {
    pub workspace: &'a Path,
    pub calendar: &'a Calendar,
    pub heard: &'a [Heard],
    pub today: NaiveDate,
}

#[derive(Debug, Clone, PartialEq)]
enum Fact {
    Count { value: u32, what: String, kind: Vec<String> },
    Day(NaiveDate),
    Price { symbol: char, value: f64 },
}

/// Something written that can be held against another place.
#[derive(Debug, Clone)]
struct Claim {
    fact: Fact,
    /// As written, and its line.
    words: String,
    line: usize,
    text: String,
    about: BTreeSet<String>,
}

/// The same kind of fact found elsewhere.
struct Other {
    fact: Fact,
    said: String,
    day: Option<NaiveDate>,
    /// About the same thing for certain, rather than only the same noun.
    sure: bool,
    /// Told to, or by, someone this is going to.
    between: bool,
    from: Value,
}

/// Words that say a fact is new, or is not what it was: the other places are then expected to differ.
const CHANGED: &[&str] = &["moved", "move", "moving", "instead", "changed", "change", "changing", "rescheduled", "reschedule", "postponed", "postpone", "pushed", "push", "brought", "was", "were", "not", "no", "rather", "now", "update", "updated", "originally", "previously", "another", "extra", "other", "more", "if", "or"];

const NUMBERS: [&str; 19] = ["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
const UNITS: &[&str] = &["kwh", "kw", "wh", "mah", "ah", "kg", "mm", "cm", "km", "mb", "gb", "tb", "hz", "khz", "mhz", "ghz", "lb", "lbs", "oz", "ft", "ml", "psi", "rpm", "nm", "in", "mph"];
/// Counted in passing: never the thing two places would disagree about.
const PASSING: &[&str] = &["days", "weeks", "months", "years", "hours", "minutes", "mins", "seconds", "times", "points", "dollars", "euros", "pounds", "miles", "others", "things", "ways", "items", "options", "questions", "steps", "pages", "reasons", "words", "lines", "quarters", "decades", "thanks", "this", "has", "was", "does", "always", "plus", "minus", "degrees", "inches", "meters", "metres", "kilometers", "kilometres"];
const JOINS: &[&str] = &["of", "and", "or", "in", "on", "at", "to", "the", "a", "an", "for", "with", "by", "is", "are", "from", "we", "you", "it", "i", "as", "per", "out", "than", "that", "who"];

/// The sentences of a line, each by itself. "Jan. 14" and "10.30" are not two.
fn sentences(line: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut from = 0;
    let bytes = line.as_bytes();
    for (i, c) in line.char_indices() {
        if matches!(c, '.' | '!' | '?' | ';') && bytes.get(i + 1) == Some(&b' ') && line[i + 1..].trim_start().starts_with(|n: char| n.is_uppercase()) {
            out.push(line[from..=i].trim());
            from = i + 1;
        }
    }
    out.push(line[from..].trim());
    out.retain(|s| !s.is_empty());
    out
}

fn bare(word: &str) -> &str {
    word.trim_matches(|c: char| !c.is_alphanumeric())
}

fn number_word(word: &str) -> Option<u32> {
    let w = word.to_lowercase();
    if let Some(i) = NUMBERS.iter().position(|n| *n == w) {
        return u32::try_from(i + 2).ok();
    }
    let digits = w.replace(',', "");
    (digits.len() <= 6 && !digits.is_empty() && digits.chars().all(|c| c.is_ascii_digit())).then(|| digits.parse().ok()).flatten().filter(|n| *n >= 2)
}

fn singular(noun: &str) -> String {
    let n = noun.to_lowercase();
    n.strip_suffix("ies").map(|s| format!("{s}y")).or_else(|| n.strip_suffix('s').filter(|s| !s.ends_with('s')).map(str::to_owned)).unwrap_or(n)
}

/// "ten packs", "8 × 60 kWh packs", "12 spare motors": how many of what, with the number as written.
fn counts(sentence: &str) -> Vec<(String, Fact)> {
    let words: Vec<&str> = sentence.split_whitespace().collect();
    let mut out = Vec::new();
    for (i, raw) in words.iter().enumerate() {
        let word = bare(raw);
        // "$10", "10%", "10:30", "10-12" and "P2" are not counts; neither is the 60 of "8 × 60 kWh".
        let Some(value) = number_word(word).filter(|_| raw.trim_start_matches('(') == word) else { continue };
        if i > 0 && matches!(words[i - 1], "×" | "x" | "*") {
            continue;
        }
        let mut j = i + 1;
        if words.get(j).is_some_and(|w| matches!(*w, "×" | "x" | "*")) {
            j += 1;
        } else if words.get(j).is_some_and(|w| UNITS.contains(&w.to_lowercase().as_str())) {
            continue;
        }
        if words.get(j).is_some_and(|w| w.starts_with(|c: char| c.is_ascii_digit())) && words.get(j + 1).is_some_and(|w| UNITS.contains(&w.to_lowercase().as_str())) {
            j += 2;
        }
        let mut kind = Vec::new();
        for w in words.iter().skip(j).take(3) {
            let plain = bare(w);
            let low = plain.to_lowercase();
            if plain.is_empty() || !plain.chars().all(char::is_alphabetic) || JOINS.contains(&low.as_str()) || PASSING.contains(&low.as_str()) || values::is_month(&low) {
                break;
            }
            if low.len() >= 4 && low.ends_with('s') && !low.ends_with("ss") && !low.ends_with("us") {
                out.push((word.to_owned(), Fact::Count { value, what: singular(&low), kind }));
                break;
            }
            if w.ends_with([',', '.', ';', ':', ')', '?', '!']) {
                break;
            }
            kind.push(low);
        }
    }
    out
}

/// What a sentence says, as written. `written` is the day it was written, for "on Thursday"; none leaves those out.
fn facts(sentence: &str, written: Option<NaiveDate>, today: NaiveDate) -> Vec<(String, Fact)> {
    let mut out = counts(sentence);
    let days = dates(sentence, written.unwrap_or(today));
    if let [d] = days.as_slice()
        && !d.at_odds
        && let Some(day) = d.date.or_else(|| Some(values::coming(d.weekday?, written?)))
    {
        out.push((sentence[d.span.clone()].to_owned(), Fact::Day(day)));
    }
    if let [m] = money(sentence).as_slice() {
        out.push((sentence[m.span.clone()].to_owned(), Fact::Price { symbol: m.symbol, value: m.value }));
    }
    out
}

/// Whether two facts are of the same kind, so that they agree or do not.
fn alike(a: &Fact, b: &Fact) -> bool {
    match (a, b) {
        (Fact::Count { what: x, kind: k, .. }, Fact::Count { what: y, kind: l, .. }) => x == y && k == l,
        (Fact::Day(x), Fact::Day(y)) => (*x - *y).num_days().abs() <= NEAR_DAYS,
        (Fact::Price { symbol: x, .. }, Fact::Price { symbol: y, .. }) => x == y,
        _ => false,
    }
}

/// The words of a sentence without what the fact itself is made of.
fn about(sentence: &str, fact: &Fact, words: &str) -> BTreeSet<String> {
    let mut s = subject(sentence);
    for w in subject(words) {
        s.remove(&w);
    }
    if let Fact::Count { what, kind, .. } = fact {
        s.remove(what);
        for k in kind { s.remove(k); }
    }
    for w in CHANGED.iter().chain(&NUMBERS) {
        s.remove(*w);
    }
    s
}

fn claims(going: &Going<'_>, today: NaiveDate) -> Vec<Claim> {
    let mut out: Vec<Claim> = Vec::new();
    let mut fenced = false;
    for (line, text) in going.text.lines().enumerate() {
        fenced ^= text.trim_start().starts_with("```");
        if fenced || text.trim_start().starts_with('>') {
            continue;
        }
        for s in sentences(text) {
            if s.split_whitespace().any(|w| CHANGED.contains(&bare(w).to_lowercase().as_str())) || s.ends_with('?') || (s.contains("from ") && s.contains(" to ")) {
                continue;
            }
            for (words, fact) in facts(s, Some(today), today) {
                out.push(Claim { about: about(s, &fact, &words), fact, words, line, text: text.to_owned() });
            }
        }
    }
    out.truncate(60);
    out
}

impl Claim {
    /// Whether `text` could say this fact another way at all: a quick look before it is read word by word, so a large
    /// workspace is gone through in well under a second. `written` is as for `facts`.
    fn may_be_in(&self, text: &str, written: bool) -> bool {
        let digit = || text.bytes().any(|b| b.is_ascii_digit());
        match &self.fact {
            Fact::Count { what, .. } => has_word(text, what) && (digit() || NUMBERS.iter().any(|n| has_word(text, n))),
            Fact::Day(_) => (written || digit()) && self.shares_two(text),
            Fact::Price { symbol, .. } => text.contains(*symbol) && self.shares_two(text),
        }
    }

    fn shares_two(&self, text: &str) -> bool {
        self.about.iter().filter(|w| has_word(text, w)).nth(1).is_some()
    }

    /// How another sentence stands to this one: not the same thing at all, the same noun, or surely the same thing.
    /// `near` are the words around the other one (its page, its subject), `own` the ones around this.
    fn beside(&self, sentence: &str, fact: &Fact, words: &str, near: &BTreeSet<String>, own: &BTreeSet<String>, between: bool) -> Option<bool> {
        if !alike(&self.fact, fact) {
            return None;
        }
        let there = about(sentence, fact, words);
        let same = self.about.intersection(&there).count();
        match self.fact {
            // The thing counted is itself the same; the words around have to say it is the same job.
            Fact::Count { .. } => {
                let mine: BTreeSet<_> = self.about.union(own).collect();
                let theirs: BTreeSet<_> = there.union(near).collect();
                Some(mine.intersection(&theirs).count() >= if between { 1 } else { 2 })
            }
            // A day or an amount says nothing of what it is for: the sentences have to be about the same thing.
            _ => (same >= 2 && same * 2 >= self.about.len().min(there.len())).then_some(true),
        }
    }

    fn agrees(&self, fact: &Fact) -> bool {
        match (&self.fact, fact) {
            (Fact::Count { value: a, .. }, Fact::Count { value: b, .. }) => a == b,
            (Fact::Day(a), Fact::Day(b)) => a == b,
            (Fact::Price { value: a, .. }, Fact::Price { value: b, .. }) => (a - b).abs() < 1e-9,
            _ => false,
        }
    }

    /// The other fact written the way this one is.
    fn written_as(&self, fact: &Fact, today: NaiveDate) -> Option<String> {
        match (&self.fact, fact) {
            (Fact::Count { .. }, Fact::Count { value, .. }) => {
                if self.words.starts_with(|c: char| c.is_ascii_digit()) {
                    return Some(value.to_string());
                }
                let word = usize::try_from(*value).ok().and_then(|v| NUMBERS.get(v.checked_sub(2)?));
                Some(word.map_or_else(|| value.to_string(), |w| if self.words.starts_with(char::is_uppercase) { format!("{}{}", w[..1].to_uppercase(), &w[1..]) } else { (*w).to_owned() }))
            }
            (Fact::Day(old), Fact::Day(new)) => dates(&self.words, today).first().map(|at| write_date(&self.words, at, *old, *new)),
            (Fact::Price { .. }, Fact::Price { value, .. }) => Some(write_money(&self.words, *value)),
            _ => None,
        }
    }
}

fn iso(day: Option<NaiveDate>) -> Option<String> {
    day.map(|d| d.format("%Y-%m-%d").to_string())
}

/// Everything worth a second look before this goes out, most certain first.
pub fn look(all: &Known<'_>, going: &Going<'_>) -> Value {
    let mut out = Vec::new();
    // A weekday that does not fall on its date.
    for (line, text) in going.text.lines().enumerate().filter(|(_, l)| !l.trim_start().starts_with('>')) {
        for d in dates(text, all.today).iter().filter(|d| d.at_odds) {
            if let Some(day) = d.date {
                let words = &text[d.span.clone()];
                out.push(json!({ "kind": "weekday", "words": words, "to": write_date(text, d, day, day), "line": line, "text": text, "day": iso(Some(day)), "right": long_weekday(day.weekday()) }));
            }
        }
    }
    let claims = claims(going, all.today);
    let mut others: Vec<Vec<Other>> = claims.iter().map(|_| Vec::new()).collect();
    if !claims.is_empty() {
        let own = subject(going.subject);
        in_letters(all, going, &claims, &own, &mut others);
        in_files(all, going, &claims, &own, &mut others);
        in_calendar(all, &claims, &mut others);
    }
    for (c, found) in claims.iter().zip(&others) {
        // What is held against it: the newest that surely is about the same thing, told between these people first.
        let Some(first) = found.iter().filter(|o| o.sure && !c.agrees(&o.fact)).max_by_key(|o| (o.between, o.day)) else { continue };
        // Another place as new says what is written here.
        if found.iter().any(|o| c.agrees(&o.fact) && (o.day >= first.day || o.between)) {
            continue;
        }
        let Some(to) = c.written_as(&first.fact, all.today) else { continue };
        if out.iter().any(|o| o["words"] == c.words.as_str() && o["to"] == to.as_str()) {
            continue;
        }
        let too = found.iter().filter(|o| !std::ptr::eq(*o, first) && o.from != first.from).find(|o| match (&o.fact, &first.fact) { (Fact::Count { value: a, .. }, Fact::Count { value: b, .. }) => a == b, (a, b) => a == b });
        let kind = match c.fact { Fact::Count { .. } => "count", Fact::Day(_) => "day", Fact::Price { .. } => "price" };
        out.push(json!({ "kind": kind, "words": c.words, "to": to, "said": first.said, "line": c.line, "text": c.text, "what": noun(c), "from": first.from, "too": too.map(|o| &o.from) }));
    }
    out.extend(asked_not_to(all, going));
    if going.bare {
        out.extend(nothing_attached(all, going));
    }
    out.truncate(MOST);
    // What can be worked out again needs no other place to say otherwise, and has a room of its own.
    out.extend(super::worked::chances(going.text));
    json!(out)
}

/// What is counted, as written: "packs", "spare packs".
fn noun(c: &Claim) -> Option<String> {
    let Fact::Count { what, kind, .. } = &c.fact else { return None };
    let plain = c.text.split_whitespace().map(bare).find(|w| singular(w) == *what && w.to_lowercase() != *what)?;
    Some(kind.iter().map(String::as_str).chain([plain]).collect::<Vec<_>>().join(" "))
}

#[allow(clippy::too_many_arguments)]
fn take(claims: &[Claim], others: &mut [Vec<Other>], sentence: &str, near: &BTreeSet<String>, own: &BTreeSet<String>, day: Option<NaiveDate>, written: Option<NaiveDate>, between: bool, today: NaiveDate, from: &dyn Fn() -> Value) {
    if !claims.iter().any(|c| c.may_be_in(sentence, written.is_some())) {
        return;
    }
    for (said, fact) in facts(sentence, written, today) {
        for (c, found) in claims.iter().zip(others.iter_mut()) {
            if let Some(sure) = c.beside(sentence, &fact, &said, near, own, between) {
                found.push(Other { fact: fact.clone(), said: said.clone(), day, sure, between, from: from() });
            }
        }
    }
}

fn in_letters(all: &Known<'_>, going: &Going<'_>, claims: &[Claim], own: &BTreeSet<String>, others: &mut [Vec<Other>]) {
    for m in all.heard {
        let between = m.people.iter().chain([&m.email]).any(|p| going.to.iter().any(|t| t.eq_ignore_ascii_case(p)));
        let near = subject(&m.subject);
        let from = || json!({ "in": if m.sent { "sent" } else { "received" }, "name": m.name, "email": m.email, "subject": m.subject, "day": iso(m.day) });
        if !claims.iter().any(|c| c.may_be_in(&m.body, true) || c.may_be_in(&m.subject, true)) {
            continue;
        }
        let lines = m.body.lines().take_while(|l| !l.trim_start().starts_with('>') && !l.trim_end().ends_with("wrote:")).chain([m.subject.as_str()]);
        for s in lines.flat_map(sentences) {
            take(claims, others, s, &near, own, m.day, m.day, between, all.today, &from);
        }
    }
}

fn day_of(when: SystemTime) -> NaiveDate {
    DateTime::<Local>::from(when).date_naive()
}

/// The claims a file last changed on `day` can still say something about. Files are read newest first, and a newer one
/// that agrees, or that surely does not, has the last word: `had` is how much was known before this folder.
fn unsettled<'a>(claims: &'a [Claim], others: &[Vec<Other>], had: &[usize], day: NaiveDate) -> Vec<&'a Claim> {
    claims.iter().zip(others).zip(had).filter(|((c, found), had)| found.len() - **had < ENOUGH && !found[**had..].iter().any(|o| o.day > Some(day) && (o.sure || c.agrees(&o.fact)))).map(|((c, _), _)| c).collect()
}

fn in_files(all: &Known<'_>, going: &Going<'_>, claims: &[Claim], own: &BTreeSet<String>, others: &mut [Vec<Other>]) {
    // A file is read through only when a word of a claim is in it.
    let worth = |open: &[&Claim], content: &str| open.iter().any(|c| c.may_be_in(content, false));
    for (folder, app) in PAGES {
        let root = all.workspace.join(folder);
        let had: Vec<usize> = others.iter().map(Vec::len).collect();
        for (file, when) in files(&root, "md") {
            let open = unsettled(claims, others, &had, day_of(when));
            if open.is_empty() {
                break;
            }
            let (Some(path), Ok(content)) = (below(&root, &file), fs::read_to_string(&file)) else { continue };
            if going.path == Some(format!("{folder}/{path}").as_str()) || !worth(&open, &content) || crate::notes::is_locked(&content) {
                continue;
            }
            let lines: Vec<&str> = content.lines().collect();
            let title = title_of(&path, &lines);
            let day = Some(day_of(when));
            let mut under = "";
            let mut around: Option<BTreeSet<String>> = None;
            for line in &lines {
                if let Some(h) = heading(line) {
                    under = h;
                    around = None;
                }
                if !worth(&open, line) {
                    continue;
                }
                for s in sentences(line) {
                    let near = around.get_or_insert_with(|| subject(&format!("{title} {under}")));
                    // "On Thursday" in a page is any Thursday: only whole dates are read there.
                    take(claims, others, s, near, own, day, None, false, all.today, &|| json!({ "in": "page", "app": app, "path": path, "title": title, "day": iso(day) }));
                }
            }
        }
    }
    let root = all.workspace.join(crate::sheets::FOLDER);
    let had: Vec<usize> = others.iter().map(Vec::len).collect();
    for (file, when) in files(&root, "csv") {
        let open = unsettled(claims, others, &had, day_of(when));
        if open.is_empty() {
            break;
        }
        let (Some(path), Ok(content)) = (below(&root, &file), fs::read_to_string(&file)) else { continue };
        let Some((workbook, sheet)) = path.trim_end_matches(".csv").rsplit_once('/') else { continue };
        if !worth(&open, &content) {
            continue;
        }
        let rows = parse_csv(&content);
        let Some(head) = rows.first() else { continue };
        let how_many = head.iter().position(|h| ["qty", "quantity", "count", "units", "how many", "number"].contains(&h.trim().to_lowercase().as_str()));
        let near = subject(&format!("{workbook} {sheet}"));
        let day = Some(day_of(when));
        for (r, row) in rows.iter().enumerate().skip(1) {
            let label: Vec<&str> = row.iter().map(String::as_str).filter(|c| c.chars().any(char::is_alphabetic) && !c.starts_with('=')).collect();
            let from = || json!({ "in": "cell", "app": "sheets", "workbook": workbook, "sheet": sheet, "row": r + 1, "title": workbook, "day": iso(day) });
            // "Veltro packs | 10" under a heading that says how many: ten packs, where the page has "packs from Veltro".
            let words = label.join(", ");
            if let Some(n) = how_many.and_then(|c| row.get(c)).and_then(|v| number_word(v.trim())) {
                for (c, found) in claims.iter().zip(others.iter_mut()) {
                    let Fact::Count { what, kind, .. } = &c.fact else { continue };
                    let named = label.iter().any(|cell| {
                        let cell: Vec<String> = cell.split_whitespace().map(|w| bare(w).to_lowercase()).collect();
                        cell.iter().position(|w| singular(w) == *what).is_some_and(|at| cell[..at].iter().all(|w| has_word(&c.text, w)))
                    });
                    let fact = Fact::Count { value: n, what: what.clone(), kind: kind.clone() };
                    if named && let Some(sure) = c.beside(&words, &fact, "", &near, own, false) {
                        found.push(Other { fact, said: n.to_string(), day, sure, between: false, from: from() });
                    }
                }
            }
            take(claims, others, &row.iter().filter(|c| !c.starts_with('=')).cloned().collect::<Vec<_>>().join(", "), &near, own, day, None, false, all.today, &from);
        }
    }
}

/// Events named in the sentence, on another day.
fn in_calendar(all: &Known<'_>, claims: &[Claim], others: &mut [Vec<Other>]) {
    for (c, found) in claims.iter().zip(others.iter_mut()) {
        let Fact::Day(day) = c.fact else { continue };
        let at = |n: i64| (day + chrono::Duration::days(n)).format("%Y-%m-%d").to_string();
        let events = all.calendar.events(&at(-NEAR_DAYS), &at(NEAR_DAYS)).unwrap_or_default();
        for e in events.as_array().into_iter().flatten().filter(|e| e["repeats"] != true) {
            let title = e["title"].as_str().unwrap_or("");
            let words = subject(title);
            let Some(on) = e["start"].as_str().and_then(|s| NaiveDate::parse_from_str(s.get(..10)?, "%Y-%m-%d").ok()) else { continue };
            if words.len() >= 2 && words.is_subset(&c.about) {
                // The calendar is always as it stands today.
                found.push(Other { fact: Fact::Day(on), said: long_weekday(on.weekday()), day: Some(all.today), sure: true, between: false, from: json!({ "in": "event", "app": "calendar", "title": title, "id": e["id"], "on": iso(Some(on)) }) });
            }
        }
    }
}

const ASKED: &[&str] = &["not to name", "don't name", "don’t name", "do not name", "not to mention", "don't mention", "don’t mention", "do not mention", "keep our name", "leave our name", "without naming", "not name us", "keep us out of", "not announce", "don't announce", "don’t announce"];

/// Someone asked for a name to be kept out, and it is in.
fn asked_not_to(all: &Known<'_>, going: &Going<'_>) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::new();
    for m in all.heard.iter().filter(|m| !m.sent) {
        // To the one who asked, it is no secret.
        let company = m.email.rsplit('@').next().and_then(|d| d.split('.').next()).unwrap_or("").to_lowercase();
        if going.to.iter().any(|t| t.to_lowercase().contains(&format!("@{company}."))) {
            continue;
        }
        for s in m.body.lines().take_while(|l| !l.trim_start().starts_with('>')).flat_map(sentences) {
            let low = s.to_lowercase();
            if !ASKED.iter().any(|a| low.contains(a)) {
                continue;
            }
            let ours = low.split(|c: char| !c.is_alphanumeric()).any(|w| matches!(w, "us" | "our"));
            let named = s.split_whitespace().skip(1).map(bare).filter(|w| w.chars().count() >= 4 && w.starts_with(char::is_uppercase)).map(str::to_owned);
            let own = (ours && company.len() >= 4).then(|| company.clone());
            for name in named.chain(own) {
                let Some((line, text)) = going.text.lines().enumerate().find(|(_, l)| written_in(l, &name).is_some()) else { continue };
                let words = written_in(text, &name).unwrap_or(&name);
                if !out.iter().any(|o| o["words"] == words) {
                    out.push(json!({ "kind": "quiet", "words": words, "line": line, "text": text, "from": { "in": "received", "name": m.name, "email": m.email, "subject": m.subject, "day": iso(m.day) } }));
                }
            }
        }
    }
    out.truncate(2);
    out
}

/// A name as it is written in a line, as a word of its own with its capital.
fn written_in<'a>(line: &'a str, name: &str) -> Option<&'a str> {
    line.split(|c: char| !c.is_alphanumeric()).find(|w| w.eq_ignore_ascii_case(name) && w.starts_with(char::is_uppercase))
}

/// The message says something is attached, and nothing is: with the document it most likely means.
fn nothing_attached(all: &Known<'_>, going: &Going<'_>) -> Option<Value> {
    let says = |s: &str| {
        let low = s.to_lowercase();
        let words: Vec<&str> = low.split(|c: char| !c.is_alphanumeric()).collect();
        let word = ["attached", "attaching", "attachment", "attachments", "enclosed"].into_iter().find(|w| words.contains(w))?;
        let theirs = ["not attached", "you attached", "your attachment", "you’ve attached", "you've attached", "nothing attached", "no attachment", "wasn't attached", "wasn’t attached", "will attach", "strings attached"].iter().any(|t| low.contains(t)) || s.ends_with('?');
        (!theirs).then_some(word)
    };
    let (line, text, s, word) = going.text.lines().enumerate().filter(|(_, l)| !l.trim_start().starts_with('>')).find_map(|(n, l)| sentences(l).into_iter().find_map(|s| Some((n, l, s, says(s)?))))?;
    let words = s.split(|c: char| !c.is_alphanumeric()).find(|w| w.eq_ignore_ascii_case(word))?;
    let mut mine = subject(s);
    mine.remove(word);
    let near = subject(going.subject);
    let root = all.workspace.join("docs");
    let best = files(&root, "md")
        .into_iter()
        .take(400)
        .filter_map(|(file, when)| {
            let path = below(&root, &file)?;
            let title = file.file_stem()?.to_string_lossy().into_owned();
            let named = subject(&title);
            let hits = named.intersection(&mine).count();
            (hits > 0).then(|| ((hits * 100 / named.len().max(1), named.intersection(&near).count(), when), path, title))
        })
        .max_by_key(|(rank, ..)| *rank);
    Some(json!({ "kind": "attach", "words": words, "line": line, "text": text, "file": best.map(|(_, path, title)| json!({ "path": path, "title": title })) }))
}

#[cfg(test)]
mod tests;
