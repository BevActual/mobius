//! Change it once (docs/guide/change-it-once.md): when the person changes a date, a price or a name on a page, the
//! other places that still have the old one. Plain text and numbers, no model, and nothing is written until the person
//! keeps a place: `find` only reads, and `apply` writes one place, refused when it no longer says what was found.
//!
//! Whether a place is about the same thing is judged by the words around it: it has to share a word with the line that
//! was changed ("Crash test on Thursday" and an event called "Crash test"). A row counts by its own words, not by the
//! name of its sheet. The same date with no word in common is
//! listed as left alone, so the person can still say it belongs.
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use chrono::{DateTime, Datelike, Days, Local, NaiveDate};
use serde_json::{Value, json};

use crate::calendar::Calendar;
use crate::notes::Notes;
use crate::sheets::{Sheets, parse_csv};
use crate::tasks::Tasks;

pub mod linked;
pub mod second;
pub mod values;
pub mod worked;
use values::{DateAt, dates, long_weekday, money, write_date, write_money};

type Res<T> = Result<T, String>;

const MAX_FILES: usize = 4_000;
const MAX_FILE: u64 = 1024 * 1024;
/// More places than this is a word everyone uses, not one thing that moved.
const MOST: usize = 40;
const MOST_LEFT: usize = 5;
/// A weekday by itself ("on Thursday") in a page nobody touched for this long is about another Thursday.
const LONE_WEEKDAY: Duration = Duration::from_secs(45 * 86_400);

/// What changed on the page.
#[derive(Debug, Clone, PartialEq)]
pub enum Change {
    Date { old: NaiveDate, new: NaiveDate },
    Price { symbol: char, old: f64, new: f64 },
    /// `spelling`: the same name put right, so it is wrong wherever it is; otherwise one thing in place of another,
    /// which is followed only where the words around it match.
    Name { spelling: bool },
}

#[derive(Debug, Clone, PartialEq)]
pub struct Changed {
    pub change: Change,
    /// As written on the page: "Thursday, January 14", "Friday, January 15".
    pub old: String,
    pub new: String,
    /// The line it is on now.
    pub line: usize,
    text: String,
    near: BTreeSet<String>,
}

/// A mail draft or a sent message, as the host gives them.
#[derive(Debug, Clone, Default)]
pub struct Letter {
    pub id: String,
    pub subject: String,
    pub to: Vec<String>,
    pub body: String,
    pub day: Option<NaiveDate>,
}

/// Everything `find` reads.
pub struct Everything<'a> {
    pub workspace: &'a Path,
    pub calendar: &'a Calendar,
    pub tasks: &'a Tasks,
    pub sheets: &'a Sheets,
    pub drafts: &'a [Letter],
    pub sent: &'a [Letter],
    pub today: NaiveDate,
}

const PAGES: [(&str, &str); 3] = [("docs", "docs"), ("notes", "notes"), ("slides", "slides")];

/// Words that say nothing about what a line is about.
const PLAIN: &[&str] = &[
    "the", "and", "for", "with", "from", "that", "this", "these", "those", "are", "was", "were", "will", "has", "have", "had", "been", "can", "our", "your", "their", "its", "his", "her", "you", "they", "them", "who", "what", "when", "where", "which", "how", "why", "not", "but", "all", "any",
    "each", "every", "per", "one", "two", "now", "then", "than", "also", "just", "about", "into", "over", "under", "after", "before", "until", "till", "due", "date", "day", "week", "month", "year", "today", "tomorrow", "morning", "afternoon", "evening", "time", "new", "old", "start", "starts",
    "end", "ends", "happens", "happen", "moved", "move", "set", "get", "gets", "make", "sure", "need", "needs", "would", "could", "should", "still", "there", "here", "some", "more", "most", "very", "note", "notes", "plan", "untitled", "total", "price", "cost", "costs", "amount", "pay", "paid",
    "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "mon", "tue", "wed", "thu", "fri", "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december", "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep",
    "sept", "oct", "nov", "dec",
];

/// The words of a text that say what it is about, each in one form ("tests" is "test").
fn subject(text: &str) -> BTreeSet<String> {
    text.split(|c: char| !c.is_alphanumeric())
        .map(str::to_lowercase)
        .filter(|w| w.chars().count() >= 3 && !w.chars().all(|c| c.is_ascii_digit()) && !PLAIN.contains(&w.as_str()))
        .map(|w| if w.len() > 3 && w.ends_with('s') && !w.ends_with("ss") { w[..w.len() - 1].to_owned() } else { w })
        .collect()
}

fn heading(line: &str) -> Option<&str> {
    let t = line.trim_start();
    let rest = t.trim_start_matches('#');
    (rest.len() < t.len() && rest.starts_with(' ')).then(|| rest.trim())
}

fn heading_above<'a>(lines: &[&'a str], at: usize) -> &'a str {
    lines[..at.min(lines.len())].iter().rev().find_map(|l| heading(l)).unwrap_or("")
}

fn title_of(path: &str, lines: &[&str]) -> String {
    lines.iter().take(40).find_map(|l| l.strip_prefix("# ")).map(str::trim).filter(|t| !t.is_empty()).map_or_else(|| path.rsplit('/').next().unwrap_or(path).trim_end_matches(".md").to_owned(), str::to_owned)
}

/// The lines before and after, each changed line with what it was. Lines taken out are paired with the line put in
/// their place that shares the most words with them.
fn changed_lines<'a>(before: &[&'a str], after: &[&'a str]) -> Vec<(&'a str, &'a str, usize)> {
    let top = before.iter().zip(after).take_while(|(a, b)| a == b).count();
    let bottom = before[top..].iter().rev().zip(after[top..].iter().rev()).take_while(|(a, b)| a == b).count();
    let (was, now) = (&before[top..before.len() - bottom], &after[top..after.len() - bottom]);
    if was.is_empty() || now.is_empty() || was.len() > 400 || now.len() > 400 {
        return Vec::new();
    }
    if was.len() == now.len() {
        return was.iter().zip(now).enumerate().filter(|(_, (a, b))| a != b).map(|(i, (a, b))| (*a, *b, top + i)).collect();
    }
    let words = |l: &str| l.split_whitespace().map(str::to_lowercase).collect::<BTreeSet<_>>();
    let mut taken = BTreeSet::new();
    let mut out = Vec::new();
    for a in was.iter().filter(|a| !a.trim().is_empty() && !now.contains(a)) {
        let wa = words(a);
        let best = now
            .iter()
            .enumerate()
            .filter(|(i, b)| !taken.contains(i) && !was.contains(b))
            .map(|(i, b)| { let wb = words(b); (wa.intersection(&wb).count() * 2, wa.len() + wb.len(), i, *b) })
            .filter(|(same, all, ..)| same * 2 >= *all)
            .max_by_key(|(same, all, ..)| same * 1000 / (*all).max(1));
        if let Some((_, _, i, b)) = best {
            taken.insert(i);
            out.push((*a, b, top + i));
        }
    }
    out
}

/// The dates, prices and names the person changed between `before` and `after`. A change is given only when it is
/// plain: as many dates (or prices) on the line as before, and a weekday that falls on the date beside it, so nothing is
/// offered while "Friday, January 14" is still being typed.
pub fn changes(path: &str, before: &str, after: &str, today: NaiveDate) -> Vec<Changed> {
    if crate::notes::is_locked(before) || crate::notes::is_locked(after) {
        return Vec::new();
    }
    let (b, a): (Vec<&str>, Vec<&str>) = (before.lines().collect(), after.lines().collect());
    let title = title_of(path, &a);
    let mut out: Vec<Changed> = Vec::new();
    for (was, now, line) in changed_lines(&b, &a) {
        let near = subject(&format!("{} {title}", heading_above(&a, line)));
        let mut push = |change: Change, old: &str, new: &str| {
            let one = Changed { change, old: old.to_owned(), new: new.to_owned(), line, text: now.to_owned(), near: near.clone() };
            if !out.iter().any(|c| c.change == one.change && c.old == one.old && c.new == one.new) {
                out.push(one);
            }
        };
        let (dw, dn) = (dates(was, today), dates(now, today));
        if dw.len() == dn.len() && dn.iter().chain(&dw).all(|d| !d.at_odds) {
            for (x, y) in dw.iter().zip(&dn) {
                if let Some((old, new)) = moved(x, y, today).filter(|(old, new)| old != new) {
                    push(Change::Date { old, new }, &was[x.span.clone()], &now[y.span.clone()]);
                }
            }
        }
        let (mw, mn) = (money(was), money(now));
        if mw.len() == mn.len() {
            for (x, y) in mw.iter().zip(&mn).filter(|(x, y)| x.symbol == y.symbol && (x.value - y.value).abs() > 1e-9) {
                push(Change::Price { symbol: x.symbol, old: x.value, new: y.value }, &was[x.span.clone()], &now[y.span.clone()]);
            }
        }
        if let Some((old, new, spelling)) = renamed(was, now, today) {
            push(Change::Name { spelling }, &old, &new);
        }
    }
    out
}

/// The day a written date names before and after. A weekday by itself is the coming one, and the one that takes its
/// place is in the same week.
fn moved(old: &DateAt, new: &DateAt, today: NaiveDate) -> Option<(NaiveDate, NaiveDate)> {
    let was = old.date.or_else(|| old.weekday.map(|w| values::coming(w, today)))?;
    let now = new.date.or_else(|| {
        let monday = was.checked_sub_days(Days::new(u64::from(was.weekday().num_days_from_monday())))?;
        monday.checked_add_days(Days::new(u64::from(new.weekday?.num_days_from_monday())))
    })?;
    Some((was, now))
}

/// One name in place of another: the words that changed, all of them written as names, with the names beside them.
fn renamed(was: &str, now: &str, today: NaiveDate) -> Option<(String, String, bool)> {
    let split = |l: &'_ str| l.split(' ').map(str::to_owned).collect::<Vec<String>>();
    let (a, b) = (split(was), split(now));
    let top = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let bottom = a[top..].iter().rev().zip(b[top..].iter().rev()).take_while(|(x, y)| x == y).count();
    let bare = |w: &str| w.trim_matches(|c: char| !c.is_alphanumeric()).to_owned();
    // "Sam's" is Sam; a sentence's last word loses its full stop.
    let name = |w: &str| bare(w).trim_end_matches("'s").trim_end_matches("’s").to_owned();
    let is_name = |w: &str| { let w = name(w); w.chars().count() >= 2 && w.starts_with(char::is_uppercase) && !PLAIN.contains(&w.to_lowercase().as_str()) };
    let joins = |left: &str| left == bare(left) || left.trim_start_matches(|c: char| !c.is_alphanumeric()) == bare(left);
    let run = |words: &[String]| -> Option<String> {
        let (mut from, mut to) = (top, words.len() - bottom);
        if from >= to || to - from > 4 || !words[from..to].iter().all(|w| is_name(w)) {
            return None;
        }
        while from > 0 && is_name(&words[from - 1]) && joins(&words[from - 1]) {
            from -= 1;
        }
        while to < words.len() && is_name(&words[to]) && joins(&words[to - 1]) {
            to += 1;
        }
        // One word that starts a sentence has its capital from that, unless it is one a sentence would not give it.
        let starts = from == 0 || words[from - 1].ends_with(['.', '!', '?', ':']) || words[..from].iter().all(|w| bare(w).is_empty());
        (to - from > 1 || !starts).then(|| words[from..to].iter().map(|w| name(w)).collect::<Vec<_>>().join(" "))
    };
    let (old, new) = (run(&a)?, run(&b)?);
    if old == new || !dates(&old, today).is_empty() || !dates(&new, today).is_empty() || old.chars().count() < 3 {
        return None;
    }
    let spelling = old.contains(' ') && old.split(' ').count() == new.split(' ').count() && !old.contains(|c: char| c.is_ascii_digit()) && crate::facts::edits(&old.to_lowercase(), &new.to_lowercase()) <= 2;
    Some((old, new, spelling))
}

/// Where `words` stand in `text` by themselves: "3 March" is not in "13 March", nor "$1,200" in "$1,200.50".
fn whole(text: &str, words: &str) -> Vec<std::ops::Range<usize>> {
    let digit = |c: Option<char>| c.is_some_and(|c| c.is_ascii_digit());
    text.match_indices(words)
        .map(|(i, w)| i..i + w.len())
        .filter(|r| {
            let (mut before, mut after) = (text[..r.start].chars().rev(), text[r.end..].chars());
            let (b, a) = (before.next(), after.next());
            let joined = |c: Option<char>| matches!(c, Some('.' | ','));
            !(b.is_some_and(char::is_alphanumeric) || a.is_some_and(char::is_alphanumeric) || (joined(b) && digit(before.next()) && digit(words.chars().next())) || (joined(a) && digit(after.next()) && digit(words.chars().next_back())))
        })
        .collect()
}

/// Whether `word` (plain letters) is in `text`, in capitals or not.
fn has_word(text: &str, word: &str) -> bool {
    let (Some(first), word) = (word.bytes().next(), word.as_bytes()) else { return true };
    let text = text.as_bytes();
    (0..text.len()).any(|i| text[i].eq_ignore_ascii_case(&first) && text.get(i..i + word.len()).is_some_and(|t| t.eq_ignore_ascii_case(word)))
}

/// How a line stands to what changed.
enum Fit {
    /// The line with the new value in it, and the words it had and has now.
    Same { changed: String, old: String, new: String },
    /// It has the old value, but its words are about something else.
    Other { changed: String, old: String, new: String },
}

impl Changed {
    /// Whether a place is about what changed: it shares a word with the line that changed, or two with its heading and
    /// the page's title. `within` is what the place is in (a page's title and heading, a letter's subject), which says
    /// less: one word of it is enough only for a line with no words of its own, since "Paint, Jan 15" on a page called
    /// "Shed budget" is not about raising the shed.
    fn about(&self, here: &BTreeSet<String>, within: &BTreeSet<String>) -> bool {
        let own: BTreeSet<String> = {
            let mut own = subject(&self.text);
            for w in subject(&self.new) {
                own.remove(&w);
            }
            own
        };
        let from = if here.is_empty() { 1 } else { 2 };
        own.intersection(here).next().is_some()
            || own.intersection(within).count() >= from
            || self.near.iter().filter(|w| here.contains(*w) || within.contains(*w)).count() >= if own.is_empty() { from } else { 2 }
    }

    /// Whether the old value could be in `text` at all: a quick look, so a large workspace is read in well under a
    /// second. Never says no to text that `fit` would take.
    fn may_be_in(&self, text: &str) -> bool {
        match &self.change {
            Change::Date { old, .. } => {
                let has = |word: &str| has_word(text, word);
                let month = &old.format("%b").to_string();
                has(&old.format("%a").to_string()) || (text.contains(&old.day().to_string()) && (has(month) || (text.contains(['-', '/', '.']) && text.contains(&old.month().to_string()))))
            }
            // "$1.2k" and "1,200" both start with the value's first digit.
            Change::Price { old, .. } => format!("{old}").trim_start_matches(['-', '0', '.']).chars().next().is_none_or(|d| text.contains(d)),
            Change::Name { .. } => text.contains(&self.old),
        }
    }

    /// `text` read for the old value. `around` gives the other words beside it, and those of what it is in; `fresh` that it was
    /// touched lately enough for a lone weekday to be this one; `written` the day it was written, when that is known.
    fn fit(&self, text: &str, around: impl Fn() -> (String, String), fresh: bool, written: Option<NaiveDate>, today: NaiveDate) -> Option<Fit> {
        if !self.may_be_in(text) {
            return None;
        }
        let mut swaps: Vec<(std::ops::Range<usize>, String)> = Vec::new();
        let mut lone = false;
        match &self.change {
            Change::Date { old, new } => {
                let found = dates(text, written.unwrap_or(today));
                let dated = found.iter().any(|d| d.date.is_some());
                for at in &found {
                    let same = match (at.date, at.weekday) {
                        (Some(d), _) => d == *old,
                        // "Thursday" beside another date is that date's, and in a letter it is the coming one.
                        (None, Some(w)) => w == old.weekday() && !dated && written.map_or(fresh, |day| values::coming(w, day) == *old),
                        _ => false,
                    };
                    if same && !at.at_odds {
                        lone |= at.date.is_none();
                        swaps.push((at.span.clone(), write_date(text, at, *old, *new)));
                    }
                }
            }
            Change::Price { symbol, old, new } => {
                for at in money(text).iter().filter(|m| m.symbol == *symbol && (m.value - old).abs() < 1e-9) {
                    swaps.push((at.span.clone(), write_money(&text[at.span.clone()], *new)));
                }
            }
            Change::Name { .. } => {
                swaps.extend(whole(text, &self.old).into_iter().map(|r| (r, self.new.clone())));
            }
        }
        let (first, new) = swaps.first().map(|(r, n)| (text[r.clone()].to_owned(), n.clone()))?;
        let mut changed = text.to_owned();
        for (r, n) in swaps.iter().rev() {
            changed.replace_range(r.clone(), n);
        }
        let (beside, within) = around();
        let (mut here, mut within) = (subject(&format!("{text} {beside}")), subject(&within));
        for w in subject(&self.old) {
            here.remove(&w);
            within.remove(&w);
        }
        let belongs = matches!(self.change, Change::Name { spelling: true }) || self.about(&here, &within);
        // A lone weekday with nothing in common is any Thursday at all: not worth even a mention outside a letter.
        if !belongs && lone && !fresh {
            return None;
        }
        Some(if belongs { Fit::Same { changed, old: first, new } } else { Fit::Other { changed, old: first, new } })
    }

    fn json(&self) -> Value {
        let kind = match self.change { Change::Date { .. } => "date", Change::Price { .. } => "price", Change::Name { .. } => "name" };
        // What the offer calls it: the weekday when only that moved ("Thursday is in 5 other places"), else as written.
        let short = match &self.change {
            Change::Date { old, new } if self.old.to_lowercase().starts_with(&long_weekday(old.weekday()).to_lowercase()) && old.iso_week() == new.iso_week() => long_weekday(old.weekday()),
            _ => self.old.clone(),
        };
        json!({ "kind": kind, "old": self.old, "new": self.new, "short": short, "line": self.line })
    }
}

#[derive(Default)]
struct Found {
    places: Vec<Value>,
    left: Vec<Value>,
}

impl Found {
    fn full(&self) -> bool {
        self.places.len() >= MOST
    }
    fn add(&mut self, fit: Fit, place: impl FnOnce(&str) -> Value, app: &str, title: &str, text: &str) {
        let (list, most, changed, old, new) = match fit {
            Fit::Same { changed, old, new } => (&mut self.places, MOST, changed, old, new),
            Fit::Other { changed, old, new } => (&mut self.left, MOST_LEFT, changed, old, new),
        };
        if list.len() < most {
            list.push(json!({ "app": app, "title": title, "text": shown(text, &old), "old": old, "new": new, "target": place(&changed) }));
        }
    }
}

/// The line as the list shows it: without its Markdown, and cut around the words that change when it is long.
fn shown(text: &str, old: &str) -> String {
    let plain: String = text.trim().trim_start_matches(['#', '-', '*', '>', ' ']).replace("**", "").replace('`', "").replace('|', " ");
    let plain = plain.split_whitespace().collect::<Vec<_>>().join(" ");
    let chars: Vec<char> = plain.chars().collect();
    if chars.len() <= 90 {
        return plain;
    }
    let at = plain.find(old).map_or(0, |i| plain[..i].chars().count());
    let from = at.saturating_sub(40);
    let to = (from + 90).min(chars.len());
    let cut: String = chars[from..to].iter().collect();
    format!("{}{}{}", if from > 0 { "…" } else { "" }, cut.trim(), if to < chars.len() { "…" } else { "" })
}

/// The files under `folder` with this ending, newest first, without hidden ones (comments, versions, the Trash).
fn files(root: &Path, ending: &str) -> Vec<(PathBuf, SystemTime)> {
    let mut out = Vec::new();
    let mut open = vec![root.to_owned()];
    while let Some(dir) = open.pop() {
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for e in entries.filter_map(Result::ok) {
            if e.file_name().to_string_lossy().starts_with('.') || out.len() >= MAX_FILES {
                continue;
            }
            let Ok(kind) = e.file_type() else { continue };
            if kind.is_dir() {
                open.push(e.path());
            } else if kind.is_file()
                && e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case(ending))
                && let Ok(m) = e.metadata()
                && m.len() <= MAX_FILE
            {
                out.push((e.path(), m.modified().unwrap_or(SystemTime::UNIX_EPOCH)));
            }
        }
    }
    out.sort_by_key(|(_, when)| std::cmp::Reverse(*when));
    out
}

fn below(root: &Path, file: &Path) -> Option<String> {
    Some(file.strip_prefix(root).ok()?.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/"))
}

/// What the person changed on the page `path` ("docs/Kestrel/Build brief.md"), and where the old one still is.
/// `null` when nothing that can be followed changed.
pub fn find(all: &Everything<'_>, path: &str, before: &str, after: &str) -> Value {
    let mut out = Vec::new();
    for c in changes(path, before, after, all.today) {
        let found = places(all, path, &c);
        let had = if found.places.is_empty() { Vec::new() } else { told(all, &c) };
        if !found.places.is_empty() || !had.is_empty() {
            let mut one = c.json();
            one["places"] = json!(found.places);
            one["left"] = json!(found.left);
            one["told"] = json!(had);
            out.push(one);
        }
    }
    json!(out)
}

fn places(all: &Everything<'_>, from: &str, c: &Changed) -> Found {
    let mut out = Found::default();
    let fresh = |when: SystemTime| SystemTime::now().duration_since(when).is_ok_and(|d| d < LONE_WEEKDAY) || when > SystemTime::now();
    // Pages: one place a line.
    for (folder, app) in PAGES {
        let root = all.workspace.join(folder);
        for (file, when) in files(&root, "md") {
            let (Some(path), Ok(content)) = (below(&root, &file), fs::read_to_string(&file)) else { continue };
            if out.full() || !c.may_be_in(&content) || crate::notes::is_locked(&content) {
                continue;
            }
            let lines: Vec<&str> = content.lines().collect();
            let title = title_of(&path, &lines);
            let own = format!("{folder}/{path}") == from;
            let (mut fenced, mut slide) = (false, 1);
            let front = if lines.first().is_some_and(|l| l.trim() == "---") { lines.iter().skip(1).position(|l| l.trim() == "---").map_or(0, |i| i + 2) } else { 0 };
            for (n, line) in lines.iter().enumerate().skip(front) {
                if line.trim_start().starts_with("```") {
                    fenced = !fenced;
                }
                if folder == "slides" && line.trim() == "---" {
                    slide += 1;
                }
                if fenced || line.trim().is_empty() || (own && n == c.line) {
                    continue;
                }
                if let Some(fit) = c.fit(line, || (String::new(), format!("{title} {}", heading_above(&lines, n))), fresh(when), None, all.today) {
                    let name = if folder == "slides" { format!("{title}, slide {slide}") } else { title.clone() };
                    out.add(fit, |changed| json!({ "in": "page", "folder": folder, "path": path, "line": n, "expect": line, "changed": changed }), app, &name, line);
                }
            }
        }
    }
    // Sheets: one place a cell. A formula is left to work itself out.
    let root = all.workspace.join(crate::sheets::FOLDER);
    for (file, when) in files(&root, "csv") {
        let (Some(path), Ok(content)) = (below(&root, &file), fs::read_to_string(&file)) else { continue };
        let Some((workbook, sheet)) = path.trim_end_matches(".csv").rsplit_once('/') else { continue };
        if out.full() || !c.may_be_in(&content) || all.sheets.is_protected(workbook, sheet) {
            continue;
        }
        let rows = parse_csv(&content);
        for (r, row) in rows.iter().enumerate() {
            for (col, cell) in row.iter().enumerate() {
                if cell.trim().is_empty() || cell.starts_with('=') {
                    continue;
                }
                let words = |cells: &[String]| cells.iter().filter(|x| !x.starts_with('=')).cloned().collect::<Vec<_>>().join(" ");
                // A row says itself what it is about; the sheet's name is asked only when it doesn't.
                let around = || {
                    let row = format!("{} {}", words(row), rows.first().and_then(|h| h.get(col)).cloned().unwrap_or_default());
                    let named = if subject(&row).is_empty() { format!("{workbook} {sheet}") } else { String::new() };
                    (row, named)
                };
                // A cell holds an amount as a bare number: read with the sign the page gave it.
                let bare = matches!(&c.change, Change::Price { .. }) && cell.starts_with(|ch: char| ch.is_ascii_digit());
                let read = match (&c.change, bare) { (Change::Price { symbol, .. }, true) => format!("{symbol}{cell}"), _ => cell.clone() };
                let Some(fit) = c.fit(&read, around, fresh(when), None, all.today) else { continue };
                let strip = |t: String| if bare { t.trim_start_matches(|ch: char| !ch.is_ascii_digit()).to_owned() } else { t };
                let fit = match fit {
                    Fit::Same { changed, old, new } => Fit::Same { changed: strip(changed), old: strip(old), new: strip(new) },
                    // The same number somewhere else in a sheet says nothing.
                    Fit::Other { .. } if bare => continue,
                    Fit::Other { changed, old, new } => Fit::Other { changed, old, new },
                };
                let label = row.iter().take(col).find(|x| !x.trim().is_empty()).map_or_else(|| cell.clone(), |l| format!("{l}: {cell}"));
                out.add(fit, |changed| json!({ "in": "cell", "workbook": workbook, "sheet": sheet, "row": r, "col": col, "expect": cell, "changed": changed }), "sheets", &format!("{workbook}, {sheet}"), &label);
            }
        }
    }
    in_tasks(all, c, &mut out);
    in_calendar(all, c, &mut out);
    for d in all.drafts {
        for (n, line) in d.body.lines().enumerate().filter(|(_, l)| !l.starts_with('>')) {
            if let Some(fit) = c.fit(line, || (String::new(), d.subject.clone()), true, None, all.today) {
                let title = if d.subject.is_empty() { "Draft".to_owned() } else { format!("Draft: {}", d.subject) };
                out.add(fit, |changed| json!({ "in": "draft", "id": d.id, "line": n, "expect": line, "changed": changed }), "mail", &title, line);
            }
        }
    }
    out
}

/// Tasks still to do: their words, and the day they are due or planned for.
fn in_tasks(all: &Everything<'_>, c: &Changed, out: &mut Found) {
    let lists = all.tasks.lists().unwrap_or_default();
    for list in lists.as_array().into_iter().flatten().filter_map(|l| l["name"].as_str()) {
        let Ok(read) = all.tasks.read(list) else { continue };
        if read["readOnly"] == true {
            continue;
        }
        for t in read["tasks"].as_array().into_iter().flatten().filter(|t| t["done"] != true && t["repeat"].is_null()) {
            let words = t["text"].as_str().unwrap_or("");
            let (due, start) = (t["due"].as_str(), t["when"].as_str());
            // The list's name, as a sheet's, only for a task whose words say nothing.
            let named = if subject(words).is_empty() { list } else { "" };
            let mut to = json!({ "text": words, "due": due, "when": start });
            let mut found: Option<(bool, String, String)> = None;
            let mut take = |key: &str, text: &str| {
                if let Some(fit) = c.fit(text, || (words.to_owned(), named.to_owned()), true, None, all.today) {
                    let (same, (changed, old, new)) = match fit { Fit::Same { changed, old, new } => (true, (changed, old, new)), Fit::Other { changed, old, new } => (false, (changed, old, new)) };
                    to[key] = json!(changed);
                    found.get_or_insert((same, old, new));
                }
            };
            take("text", words);
            for (key, day) in [("due", due), ("when", start)] {
                if let Some(day) = day {
                    take(key, day);
                }
            }
            let Some((same, old, new)) = found else { continue };
            let changed = String::new();
            let fit = if same { Fit::Same { changed, old, new } } else { Fit::Other { changed, old, new } };
            out.add(fit, |_| json!({ "in": "task", "list": list, "line": t["line"], "expect": { "text": words, "due": due, "when": start }, "changed": to }), "tasks", words, list);
        }
    }
}

/// Events on the old day. One with guests is left alone, since moving it can send them an email; so is one that repeats.
fn in_calendar(all: &Everything<'_>, c: &Changed, out: &mut Found) {
    let Change::Date { old, new } = &c.change else { return };
    let day = old.format("%Y-%m-%d").to_string();
    let events = all.calendar.events(&day, &day).unwrap_or_default();
    for e in events.as_array().into_iter().flatten() {
        let (title, start, end) = (e["title"].as_str().unwrap_or(""), e["start"].as_str().unwrap_or(""), e["end"].as_str().unwrap_or(""));
        if e["readOnly"] == true || e["repeats"] == true || !start.starts_with(&day) {
            continue;
        }
        let here = subject(&format!("{title} {}", e["location"].as_str().unwrap_or("")));
        let within = if here.is_empty() { subject(e["calendar"].as_str().unwrap_or("")) } else { BTreeSet::new() };
        if !c.about(&here, &within) {
            continue;
        }
        let days = (*new - *old).num_days();
        let shift = |t: &str| t.get(..10).and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok()).map(|d| format!("{}{}", (d + chrono::Duration::days(days)).format("%Y-%m-%d"), &t[10..]));
        let (Some(to_start), Some(to_end)) = (shift(start), shift(end)) else { continue };
        let guests = e["attendees"].as_array().is_some_and(|a| !a.is_empty());
        let mut place = json!({ "app": "calendar", "title": title, "text": e["calendar"], "old": day, "new": new.format("%Y-%m-%d").to_string(),
            "target": { "in": "event", "calendar": e["calendar"], "id": e["id"], "expect": { "start": start, "end": end }, "changed": { "start": to_start, "end": to_end } } });
        if guests {
            place["why"] = json!("guests");
            if out.left.len() < MOST_LEFT {
                out.left.push(place);
            }
        } else if out.places.len() < MOST {
            out.places.push(place);
        }
    }
}

/// Who was sent the old one: the sent messages that say it, newest first, one for each group of people, without those
/// already told the new one since.
fn told(all: &Everything<'_>, c: &Changed) -> Vec<Value> {
    let mut out: Vec<(Vec<String>, Value)> = Vec::new();
    let mut knows: BTreeSet<&str> = BTreeSet::new();
    for m in all.sent {
        let lines = m.body.lines().take_while(|l| !l.trim_start().starts_with('>')).filter(|l| !l.trim().is_empty());
        let mut said = None;
        for line in lines {
            if line.contains(&c.new) && c.about(&subject(line), &subject(&m.subject)) {
                knows.extend(m.to.iter().map(String::as_str));
            }
            if said.is_none()
                && let Some(Fit::Same { old, .. }) = c.fit(line, || (String::new(), m.subject.clone()), false, m.day, all.today)
            {
                said = Some(old);
            }
        }
        let Some(old) = said else { continue };
        let to: Vec<String> = m.to.iter().filter(|t| !knows.contains(t.as_str())).cloned().collect();
        if to.is_empty() || out.iter().any(|(had, _)| to.iter().all(|t| had.contains(t))) || out.len() >= 3 {
            continue;
        }
        out.push((to.clone(), json!({ "id": m.id, "subject": m.subject, "to": to, "day": m.day.map(|d| d.format("%Y-%m-%d").to_string()), "old": old })));
    }
    out.into_iter().map(|(_, v)| v).collect()
}

/// The parts that write, each keeping an earlier version as it does for the person's own edits.
pub struct Writers<'a> {
    pub docs: &'a Notes,
    pub notes: &'a Notes,
    pub slides: &'a Notes,
    pub calendar: &'a Calendar,
    pub tasks: &'a Tasks,
    pub sheets: &'a Sheets,
}

const GONE: &str = "That changed since it was found, so it was left as it is.";

/// The line that still says `expect`: where it was, or the only one that says it.
fn line_of(lines: &[&str], at: usize, expect: &str) -> Res<usize> {
    if lines.get(at) == Some(&expect) {
        return Ok(at);
    }
    let mut same = lines.iter().enumerate().filter(|(_, l)| **l == expect);
    match (same.next(), same.next()) {
        (Some((i, _)), None) => Ok(i),
        _ => Err(GONE.to_owned()),
    }
}

/// `text` with one line put in place of another, its line endings kept.
pub fn swap_line(text: &str, at: usize, expect: &str, changed: &str) -> Res<String> {
    let lines: Vec<&str> = text.lines().collect();
    let at = line_of(&lines, at, expect)?;
    let start = lines[at].as_ptr() as usize - text.as_ptr() as usize;
    Ok(format!("{}{changed}{}", &text[..start], &text[start + expect.len()..]))
}

/// Writes one place (its `target`), or puts it back when the target is turned round (`reversed`). Mail's drafts are the
/// host's to write.
pub fn apply(w: &Writers<'_>, target: &Value) -> Res<()> {
    let s = |k: &str| target[k].as_str().ok_or_else(|| "That place cannot be read.".to_owned());
    let n = |k: &str| target[k].as_u64().and_then(|v| usize::try_from(v).ok()).ok_or_else(|| "That place cannot be read.".to_owned());
    match s("in")? {
        "page" => {
            let store = match s("folder")? { "docs" => w.docs, "notes" => w.notes, "slides" => w.slides, _ => return Err("That page cannot be changed.".into()) };
            let path = s("path")?;
            let page = store.read(path)?;
            let text = swap_line(page["content"].as_str().unwrap_or(""), n("line")?, s("expect")?, s("changed")?)?;
            store.save(path, &text, page["modified"].as_u64()).map(|_| ()).map_err(|e| if e == "changed elsewhere" { GONE.to_owned() } else { e })
        }
        "cell" => {
            let (workbook, sheet, row, col) = (s("workbook")?, s("sheet")?, n("row")?, n("col")?);
            let now = w.sheets.read(workbook, sheet)?;
            if now["cells"][row][col].as_str() != Some(s("expect")?) {
                return Err(GONE.to_owned());
            }
            w.sheets.set_cells(workbook, sheet, &[(row, col, s("changed")?.to_owned())], now["version"].as_str()).map(|_| ())
        }
        "task" => {
            let (list, was, to) = (s("list")?, &target["expect"], &target["changed"]);
            let read = w.tasks.read(list)?;
            let same = |t: &&Value| ["text", "due", "when"].iter().all(|k| t[*k] == was[*k]);
            let all = read["tasks"].as_array().cloned().unwrap_or_default();
            let at = all.iter().filter(|t| same(t)).find(|t| t["line"] == target["line"]).or_else(|| { let mut of = all.iter().filter(|t| same(t)); of.next().filter(|_| of.next().is_none()) }).and_then(|t| t["line"].as_u64()).and_then(|l| usize::try_from(l).ok()).ok_or(GONE)?;
            let text = |v: &Value| v.as_str().map(str::to_owned);
            let change = crate::tasks::Change { text: (to["text"] != was["text"]).then(|| text(&to["text"])).flatten(), due: (to["due"] != was["due"]).then(|| text(&to["due"])), start: (to["when"] != was["when"]).then(|| text(&to["when"])), ..Default::default() };
            w.tasks.update(list, at, was["text"].as_str().unwrap_or(""), change).map(|_| ())
        }
        "event" => {
            let (calendar, id, was, to) = (s("calendar")?, s("id")?, &target["expect"], &target["changed"]);
            let day = was["start"].as_str().and_then(|d| d.get(..10)).ok_or(GONE)?;
            let events = w.calendar.events(day, day)?;
            let e = events.as_array().into_iter().flatten().find(|e| e["calendar"] == calendar && e["id"] == id && e["start"] == was["start"] && e["end"] == was["end"]).ok_or(GONE)?;
            if e["repeats"] == true || e["attendees"].as_array().is_some_and(|a| !a.is_empty()) {
                return Err("Someone is invited to it, so it is changed in Calendar.".to_owned());
            }
            let draft = crate::calendar::Draft { start: to["start"].as_str().map(str::to_owned), end: to["end"].as_str().map(str::to_owned), ..Default::default() };
            w.calendar.update(calendar, id, &draft).map(|_| ())
        }
        _ => Err("That place cannot be changed.".to_owned()),
    }
}

/// The same target the other way round, for Undo.
pub fn reversed(target: &Value) -> Value {
    let mut back = target.clone();
    back["expect"] = target["changed"].clone();
    back["changed"] = target["expect"].clone();
    back
}

/// A place with the person's own words in place of the ones offered (Edit). Only where the place is text.
pub fn with_words(target: &Value, old: &str, words: &str) -> Res<Value> {
    let words = words.trim();
    let expect = target["expect"].as_str().unwrap_or("");
    let at = whole(expect, old);
    if at.is_empty() {
        return Err("That one is edited where it is.".to_owned());
    }
    if words.is_empty() || words.len() > 200 || words.contains(['\n', '\r']) {
        return Err("Give it a few words.".to_owned());
    }
    let mut changed = expect.to_owned();
    for r in at.into_iter().rev() {
        changed.replace_range(r, words);
    }
    let mut out = target.clone();
    out["changed"] = json!(changed);
    Ok(out)
}

/// The day a time in milliseconds falls on here.
pub fn day_of(ms: i64) -> Option<NaiveDate> {
    DateTime::from_timestamp_millis(ms).map(|t| t.with_timezone(&Local).date_naive())
}

#[cfg(test)]
mod tests;
