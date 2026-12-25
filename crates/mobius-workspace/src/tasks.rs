//! Tasks: each list is a Markdown file under `<workspace>/tasks`, and each task is a checkbox line in it
//! (`- [ ] Call the plumber (due 2026-11-12)`), so the lists are ordinary files the person can open anywhere.
//! A task can carry a time on its due date (`(due 2026-11-12 09:30)`), a repeat (`(every week)`), a flag
//! (`(flagged)` after it), the day it is planned for (`(when 2026-11-10)` or `(when someday)`, apart from its due date,
//! which is its deadline), the tasks of its list it waits for (`(after "Book the hall")`, once for each), the day it was done
//! (`(done 2026-11-12)`), what it was made from (`(from [Meeting](note:Work/Meeting.md))`), notes (lines indented under it), and subtasks (checkbox lines indented under it). Lines that are not tasks are kept as they are. Every change is checked against what the window or the agent last
//! saw, so a change made elsewhere is never overwritten, and a checkpoint is taken before the agent changes a list.
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, RwLock};

use serde_json::{Value, json};

use crate::checkpoints::Checkpoints;
use crate::notes::file_name_for;
use crate::said_days::Heard;

type Res<T> = Result<T, String>;

pub const FOLDER: &str = "tasks";
pub const DEFAULT_LIST: &str = "Inbox";
const MAX_TEXT: usize = 500;
const MAX_LIST: usize = 512 * 1024;
const MAX_TASKS: usize = 2000;
const MAX_LISTS: usize = 200;
const MAX_NOTES: usize = 4000;
const MAX_BLOCK_LINES: usize = 400;

/// One task line, parsed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Task {
    pub text: String,
    pub done: bool,
    pub due: Option<String>,
    /// A time of day on the due date, `HH:MM` on a 24-hour clock. Only with a due date.
    pub time: Option<String>,
    /// How it comes back once ticked off: one of [`REPEATS`].
    pub repeat: Option<String>,
    pub flagged: bool,
    /// When the person plans to do it (`(when 2026-11-12)`), as Things has it: a day, or `someday`. Apart from `due`,
    /// which is its deadline.
    pub start: Option<String>,
    /// The day it was ticked off (`(done 2026-11-12)`), for the Logbook. Only on a done task.
    pub done_on: Option<String>,
    /// The tasks it waits for (`(after "Book the hall")`), by their words, in its own list. It waits while one of them
    /// is open; one that is done, gone or in another list holds nothing up.
    pub after: Vec<String>,
    /// What it was made from elsewhere in Mobius, such as an email or a note.
    pub from: Option<From>,
    /// Its id on a CalDAV server, in a list mirrored from one (` (id …)` at the end of the line). Never in the
    /// person's own lists, and never shown.
    pub id: Option<String>,
}

/// Where a task came from: `kind` is one of [`FROM_KINDS`] and `id` is how that app finds it (a note's path, an email's
/// id, a page's address). In the line it is a Markdown link, ` (from [title](kind:id))`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct From {
    pub kind: String,
    pub id: String,
    pub title: String,
}

pub const FROM_KINDS: [&str; 7] = ["mail", "note", "doc", "page", "message", "board", "event"];
const MAX_FROM_ID: usize = 1000;
const MAX_FROM_TITLE: usize = 200;

impl From {
    /// As a line can hold it: one line, with no square brackets in the title, which end it there.
    pub fn new(kind: &str, id: &str, title: &str) -> Option<From> {
        let id = id.trim();
        let ok = FROM_KINDS.contains(&kind) && !id.is_empty() && id.len() <= MAX_FROM_ID && !id.contains(char::is_control);
        let title: String = title.split_whitespace().collect::<Vec<_>>().join(" ").replace('[', "(").replace(']', ")").chars().take(MAX_FROM_TITLE).collect();
        ok.then(|| From { kind: kind.to_owned(), id: id.to_owned(), title: title.trim().to_owned() })
    }

    /// As the window sends it: `{ kind, id, title }`.
    pub fn sent(v: &Value) -> Res<From> {
        let field = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or("");
        From::new(field("kind"), field("id"), field("title")).ok_or_else(|| format!("from is {{ kind, id, title }}, its kind one of {}", FROM_KINDS.join(", ")))
    }
}

/// How a task can repeat: ticking it off moves its due date to the next one and leaves it open.
pub const REPEATS: [&str; 5] = ["day", "weekday", "week", "month", "year"];

/// `HH:MM`, 00:00 to 23:59.
pub fn is_time(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 5 && b[2] == b':' && s[..2].parse::<u32>().is_ok_and(|h| h < 24) && s[3..].parse::<u32>().is_ok_and(|m| m < 60) && b.iter().enumerate().all(|(i, c)| i == 2 || c.is_ascii_digit())
}

fn days_in(year: i32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        _ if (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 => 29,
        _ => 28,
    }
}

/// Days since 1970-01-01 for a calendar date, and back (proleptic Gregorian).
fn day_number(y: i32, m: u32, d: u32) -> i64 {
    let (y, m) = if m <= 2 { (i64::from(y) - 1, i64::from(m) + 9) } else { (i64::from(y), i64::from(m) - 3) };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * m + 2) / 5 + i64::from(d) - 1;
    era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468
}
fn from_day_number(n: i64) -> (i32, u32, u32) {
    let z = n + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = u32::try_from(doy - (153 * mp + 2) / 5 + 1).unwrap_or(1);
    let m = u32::try_from(if mp < 10 { mp + 3 } else { mp - 9 }).unwrap_or(1);
    let y = i32::try_from(yoe + era * 400 + i64::from(m <= 2)).unwrap_or(1970);
    (y, m, d)
}

/// The days of the week as a custom repeat names them, Monday first.
pub const WEEKDAYS: [&str; 7] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/// How a task repeats, read from what follows `(every `: one of [`REPEATS`]; `N days|weeks|months|years` (N 2-99);
/// chosen days of the week (`mon, wed, fri`); any but chosen days may end ` after done`, counting from the day it is
/// ticked off rather than from its date, as Things' "after completion".
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Repeat {
    /// 'd', 'w', 'm' or 'y'; or 'k' for chosen days of the week (`days`, Monday = bit 0).
    pub unit: char,
    pub n: u32,
    pub days: u8,
    pub after_done: bool,
}

pub fn parse_repeat(s: &str) -> Option<Repeat> {
    let (body, after_done) = match s.strip_suffix(" after done") { Some(b) => (b, true), None => (s, false) };
    let plain = |unit: char| Some(Repeat { unit, n: 1, days: 0, after_done });
    match body {
        "day" => return plain('d'),
        "week" => return plain('w'),
        "month" => return plain('m'),
        "year" => return plain('y'),
        "weekday" if !after_done => return Some(Repeat { unit: 'k', n: 1, days: 0b1_1111, after_done }),
        _ => {}
    }
    if let Some((said, unit)) = body.split_once(' ')
        && let Ok(n) = said.parse::<u32>()
        && (2..=99).contains(&n)
        && said == n.to_string()
    {
        let unit = match unit { "days" => 'd', "weeks" => 'w', "months" => 'm', "years" => 'y', _ => return None };
        return Some(Repeat { unit, n, days: 0, after_done });
    }
    if after_done {
        return None;
    }
    // Chosen days, in week order, each once: `mon, wed, fri`.
    let mut days = 0u8;
    let mut last = None;
    for word in body.split(", ") {
        let at = WEEKDAYS.iter().position(|d| *d == word)?;
        if last.is_some_and(|l| at <= l) {
            return None;
        }
        last = Some(at);
        days |= 1 << at;
    }
    (days != 0).then_some(Repeat { unit: 'k', n: 1, days, after_done })
}

/// Whether `s` is a repeat a task can carry (see [`parse_repeat`]).
pub fn is_repeat(s: &str) -> bool {
    parse_repeat(s).is_some()
}

/// The day after `due` that a task repeating `every` falls on. A monthly or yearly one keeps its day of the month,
/// or the month's last day when that month is shorter (31 January, then 28 February, then 31 March).
pub fn next_due(due: &str, every: &str) -> Option<String> {
    if !is_date(due) {
        return None;
    }
    let r = parse_repeat(every)?;
    let (y, m, d): (i32, u32, u32) = (due[..4].parse().ok()?, due[5..7].parse().ok()?, due[8..10].parse().ok()?);
    let n = day_number(y, m, d);
    let months = |k: u32| {
        let total = i64::from(y) * 12 + i64::from(m - 1) + i64::from(k);
        let (ny, nm) = (i32::try_from(total.div_euclid(12)).unwrap_or(y), u32::try_from(total.rem_euclid(12)).unwrap_or(0) + 1);
        (ny, nm, d.min(days_in(ny, nm)))
    };
    let (y2, m2, d2) = match r.unit {
        'd' => from_day_number(n + i64::from(r.n)),
        'w' => from_day_number(n + 7 * i64::from(r.n)),
        'm' => months(r.n),
        'y' => months(12 * r.n),
        // The next chosen day of the week after this one. 1970-01-01 was a Thursday: (n + 3) mod 7 is 0 on Monday.
        _ => {
            let step = (1..=7).find(|k| r.days & (1 << (n + k + 3).rem_euclid(7)) != 0)?;
            from_day_number(n + step)
        }
    };
    Some(format!("{y2:04}-{m2:02}-{d2:02}"))
}
/// A task's When: a day (`YYYY-MM-DD`) or `someday`.
pub fn is_start(s: &str) -> bool {
    s == SOMEDAY || is_date(s)
}
pub const SOMEDAY: &str = "someday";

/// How many tasks one can wait for.
const MAX_AFTER: usize = 20;
/// What a mirrored list's `(after "…")` starts with when the server names a task that is not in the list: its id, kept
/// so a change here doesn't take it off the server. Never shown.
const UNKNOWN_ID: &str = "uid:";

/// `YYYY-MM-DD` with a month 1-12 and a day that month can have (29 February in any year: the person decides).
pub fn is_date(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' || !s.chars().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit()) {
        return false;
    }
    let (month, day): (u32, u32) = (s[5..7].parse().unwrap_or(0), s[8..10].parse().unwrap_or(0));
    let longest = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => 29,
        _ => return false,
    };
    (1..=longest).contains(&day)
}

/// A task's words: one line, trimmed, not empty, not too long.
fn clean_text(text: &str) -> Res<String> {
    let one: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if one.is_empty() {
        return Err("a task needs some words".into());
    }
    if one.chars().count() > MAX_TEXT {
        return Err("that task is too long".into());
    }
    Ok(one)
}

pub fn parse_line(line: &str) -> Option<Task> {
    let rest = line.trim_start().strip_prefix("- [")?;
    let (mark, rest) = rest.split_at_checked(1)?;
    let done = match mark {
        " " => false,
        "x" | "X" => true,
        _ => return None,
    };
    let mut body = rest.strip_prefix("] ")?.trim();
    // A mirrored list's id comes last of all.
    let mut id = None;
    if let Some((b, i)) = body.strip_suffix(')').and_then(|b| b.rsplit_once(" (id ")).filter(|(_, i)| !i.is_empty() && !i.contains([' ', '(', ')'])) {
        body = b.trim_end();
        id = Some(percent_decode(i));
    }
    // What follows the words, in any order: a due date (with a time or not), a repeat and a flag.
    let (mut due, mut time, mut repeat, mut flagged) = (None, None, None, false);
    let (mut start, mut done_on): (Option<String>, Option<String>) = (None, None);
    let mut after: Vec<String> = Vec::new();
    let mut from: Option<From> = None;
    loop {
        if from.is_none()
            && let Some((b, f)) = body.strip_suffix("))").and_then(|b| b.rsplit_once(" (from [")).and_then(|(b, w)| {
                let (title, link) = w.split_once("](")?;
                let (kind, id) = link.split_once(':').filter(|(_, id)| !id.contains([' ', '(', ')']))?;
                Some((b, From::new(kind, &percent_decode(id), title)?))
            })
        {
            body = b.trim_end();
            from = Some(f);
            continue;
        }
        // In quotes, so words such as "Walk (after lunch)" stay words. Read from the end, so each goes in front.
        if let Some((b, w)) = body.strip_suffix("\")").and_then(|b| b.rsplit_once(" (after \"")).filter(|(_, w)| !w.trim().is_empty()) {
            body = b.trim_end();
            if !after.iter().any(|a| a == w) {
                after.insert(0, w.to_owned());
            }
            continue;
        }
        if start.is_none()
            && let Some((b, w)) = body.strip_suffix(')').and_then(|b| b.rsplit_once(" (when ")).filter(|(_, w)| is_start(w))
        {
            body = b.trim_end();
            start = Some(w.to_owned());
            continue;
        }
        if done_on.is_none()
            && let Some((b, d)) = body.strip_suffix(')').and_then(|b| b.rsplit_once(" (done ")).filter(|(_, d)| is_date(d))
        {
            body = b.trim_end();
            done_on = Some(d.to_owned());
            continue;
        }
        if repeat.is_none()
            && let Some((b, r)) = body.strip_suffix(')').and_then(|b| b.rsplit_once(" (every ")).filter(|(_, r)| is_repeat(r))
        {
            body = b.trim_end();
            repeat = Some(r.to_owned());
            continue;
        }
        if due.is_none()
            && let Some((b, d, t)) = body.strip_suffix(')').and_then(|b| b.rsplit_once(" (due ")).and_then(|(b, w)| match w.split_once(' ') {
                Some((d, t)) if is_date(d) && is_time(t) => Some((b, d, Some(t))),
                None if is_date(w) => Some((b, w, None)),
                _ => None,
            })
        {
            body = b.trim_end();
            due = Some(d.to_owned());
            time = t.map(str::to_owned);
            continue;
        }
        if !flagged && let Some(b) = body.strip_suffix("(flagged)").filter(|b| b.ends_with(' ')) {
            body = b.trim_end();
            flagged = true;
            continue;
        }
        break;
    }
    let done_on = done_on.filter(|_| done);
    (!body.is_empty()).then(|| Task { text: body.to_owned(), done, due, time, repeat, flagged, start, done_on, after, from, id })
}

pub fn format_line(task: &Task) -> String {
    let due = match (&task.due, &task.time) {
        (Some(d), Some(t)) => format!(" (due {d} {t})"),
        (Some(d), None) => format!(" (due {d})"),
        _ => String::new(),
    };
    let repeat = task.repeat.as_ref().map(|r| format!(" (every {r})")).unwrap_or_default();
    let flag = if task.flagged { " (flagged)" } else { "" };
    let start = task.start.as_ref().map(|w| format!(" (when {w})")).unwrap_or_default();
    let done_on = task.done_on.as_ref().filter(|_| task.done).map(|d| format!(" (done {d})")).unwrap_or_default();
    let after: String = task.after.iter().map(|a| format!(" (after \"{a}\")")).collect();
    let from = task.from.as_ref().map(|f| format!(" (from [{}]({}:{}))", f.title, f.kind, encode_but(&f.id, b"@._-:/"))).unwrap_or_default();
    let id = task.id.as_ref().map(|i| format!(" (id {})", percent_encode(i))).unwrap_or_default();
    format!("- [{}] {}{start}{due}{repeat}{flag}{after}{from}{done_on}{id}", if task.done { "x" } else { " " }, task.text)
}

/// An id as written in a line: anything but letters, digits and `@._-:` as `%XX`.
fn percent_encode(id: &str) -> String {
    encode_but(id, b"@._-:")
}

fn encode_but(id: &str, plain: &[u8]) -> String {
    id.bytes().map(|b| if b.is_ascii_alphanumeric() || plain.contains(&b) { char::from(b).to_string() } else { format!("%{b:02X}") }).collect()
}

fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && let Some(b) = text.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok())
        {
            out.push(b);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A task list kept on a CalDAV server and mirrored in a file here, outside the workspace. Mobius shows it beside the
/// person's own lists; every change goes to the server first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskMirror {
    pub name: String,
    pub file: PathBuf,
    /// The account it comes from, for the window.
    pub account: String,
}

/// One task as a server keeps it: the task, its notes, and the id of the task it is under.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteTask {
    pub task: Task,
    pub notes: String,
    pub parent: Option<String>,
    /// The ids of the tasks it waits for (its `task.after` is empty here, as its `id` is).
    pub after: Vec<String>,
}

/// Sends a change to a list kept elsewhere. The mirror changes only once the server has taken it.
pub trait TaskRemote: Send + Sync {
    fn put(&self, mirror: &TaskMirror, uid: &str, task: &RemoteTask, new: bool) -> Res<()>;
    fn delete(&self, mirror: &TaskMirror, uid: &str) -> Res<()>;
}

/// Each task in a list's text with its id, as a server would keep it. A task without an id gets one from `new_id`,
/// and the lines are given it. Returns the tasks in order.
fn remote_tasks(lines: &mut [String], new_id: &mut dyn FnMut() -> String) -> Vec<(String, RemoteTask)> {
    let entries = tasks_of(&(lines.join("\n") + "\n"));
    let mut ids: std::collections::HashMap<u64, String> = std::collections::HashMap::new();
    let mut out = Vec::new();
    for e in entries {
        let Some(at) = e["line"].as_u64() else { continue };
        let Some(line) = usize::try_from(at).ok().and_then(|i| lines.get_mut(i)) else { continue };
        let Some(mut task) = parse_line(line) else { continue };
        let uid = match task.id.clone() {
            Some(id) => id,
            None => {
                let id = new_id();
                task.id = Some(id.clone());
                let own: String = line.chars().take_while(|c| c.is_whitespace()).collect();
                *line = format!("{own}{}", format_line(&task));
                id
            }
        };
        ids.insert(at, uid.clone());
        let parent = e["parent"].as_u64().and_then(|p| ids.get(&p).cloned());
        task.id = None;
        out.push((uid, RemoteTask { task, notes: e["notes"].as_str().unwrap_or("").to_owned(), parent, after: Vec::new() }));
    }
    // What each waits for, by id, once every task has one.
    let by_words: Vec<(String, String)> = out.iter().map(|(uid, t)| (t.task.text.clone(), uid.clone())).collect();
    for (_, t) in &mut out {
        t.after = std::mem::take(&mut t.task.after)
            .iter()
            .filter_map(|a| match a.strip_prefix(UNKNOWN_ID) {
                Some(id) => Some(percent_decode(id)),
                None => by_words.iter().find(|(words, _)| words == a).map(|(_, uid)| uid.clone()),
            })
            .collect();
    }
    out
}

/// A list's text with the mirrored ids taken out, for the person's own lists.
fn without_ids(content: &str) -> String {
    content
        .lines()
        .map(|l| match parse_line(l).filter(|t| t.id.is_some()) {
            Some(mut t) => {
                t.id = None;
                let own: String = l.chars().take_while(|c| c.is_whitespace()).collect();
                format!("{own}{}", format_line(&t))
            }
            None => l.to_owned(),
        })
        .collect::<Vec<_>>()
        .join("\n")
        + "\n"
}

/// A mirrored list's text from the tasks a server keeps, in order; subtasks go under their task, notes under each.
pub fn mirror_text(name: &str, tasks: &[(String, RemoteTask)]) -> String {
    let mut out = format!("# {name}\n\n");
    let known: std::collections::HashSet<&str> = tasks.iter().map(|(u, _)| u.as_str()).collect();
    let words_of = |t: &RemoteTask| match t.task.text.replace(['\n', '\r'], " ").trim() {
        "" => "Untitled".to_owned(),
        words => words.to_owned(),
    };
    let write = |out: &mut String, uid: &str, t: &RemoteTask, pad: &str| {
        let mut task = t.task.clone();
        task.id = Some(uid.to_owned());
        task.text = words_of(t);
        task.after = t.after.iter().map(|a| tasks.iter().find(|(u, _)| u == a).map_or_else(|| format!("{UNKNOWN_ID}{}", percent_encode(a)), |(_, x)| words_of(x))).collect();
        out.push_str(&format!("{pad}{}\n", format_line(&task)));
        for note in t.notes.lines().map(note_out).filter(|l| !l.is_empty()) {
            out.push_str(&format!("{pad}  {note}\n"));
        }
    };
    for (uid, t) in tasks.iter().filter(|(_, t)| t.parent.as_deref().is_none_or(|p| !known.contains(p))) {
        write(&mut out, uid, t, "");
        for (sub, s) in tasks.iter().filter(|(_, s)| s.parent.as_deref() == Some(uid.as_str())) {
            write(&mut out, sub, s, "  ");
        }
    }
    out
}

/// How far a line is indented (a tab counts as four spaces).
/// A heading in a list (`## Errands`), as Things has headings: the tasks under it, up to the next one, are its
/// section. Only at the start of a line; `# Title` (the list's own name) is not one.
pub fn heading_of(line: &str) -> Option<&str> {
    let rest = line.strip_prefix("##")?.trim_start_matches('#');
    let words = rest.strip_prefix(' ')?.trim();
    (!words.is_empty()).then_some(words)
}

/// Where new tasks of a section go: after its last line that is not blank, before the next heading (or the end).
/// `None` is the part above the first heading.
fn section_end(lines: &[String], heading: Option<usize>) -> usize {
    let start = match heading {
        Some(at) => at + 1,
        None => usize::from(lines.first().is_some_and(|l| l.starts_with("# "))),
    };
    let next = (start..lines.len()).find(|&i| heading_of(&lines[i]).is_some()).unwrap_or(lines.len());
    let mut end = next;
    while end > start && lines[end - 1].trim().is_empty() {
        end -= 1;
    }
    end
}

/// Put `block` in at `at`, keeping a blank line between it and a heading after it.
fn insert_before_heading(lines: &mut Vec<String>, at: usize, block: Vec<String>) {
    let n = block.len();
    lines.splice(at..at, block);
    if lines.get(at + n).is_some_and(|l| heading_of(l).is_some()) {
        lines.insert(at + n, String::new());
    }
}

fn clean_heading(text: &str) -> Res<String> {
    let one: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let one = one.trim_start_matches('#').trim().to_owned();
    if one.is_empty() {
        return Err("a heading needs some words".into());
    }
    if one.chars().count() > 120 {
        return Err("that heading is too long".into());
    }
    Ok(one)
}

fn heading_at(lines: &[String], at: usize, expect: &str) -> Res<()> {
    match lines.get(at).and_then(|l| heading_of(l)) {
        Some(h) if h == expect => Ok(()),
        _ => Err("changed elsewhere".into()),
    }
}

fn indent(line: &str) -> usize {
    line.chars().take_while(|c| c.is_whitespace()).map(|c| if c == '\t' { 4 } else { 1 }).sum()
}

/// Where a task's block ends: the task, then every line indented under it (notes, subtasks), up to a blank line.
fn block_end(lines: &[String], at: usize) -> usize {
    let own = indent(&lines[at]);
    let mut end = at + 1;
    while end < lines.len() && !lines[end].trim().is_empty() && indent(&lines[end]) > own {
        end += 1;
    }
    end
}

/// The lines of a task's notes, which belong to it and not to one of its subtasks.
fn note_lines(lines: &[String], at: usize) -> Vec<usize> {
    let mut sub: Option<usize> = None;
    let mut out = Vec::new();
    for (i, line) in lines.iter().enumerate().take(block_end(lines, at)).skip(at + 1) {
        if parse_line(line).is_some() {
            sub = Some(indent(line));
        } else if sub.is_none_or(|s| indent(line) <= s) {
            out.push(i);
        }
    }
    out
}

/// A note line as written in the file: a line that would read as a task or a heading is escaped.
fn note_out(line: &str) -> String {
    let t = line.trim_end();
    if t.trim_start().starts_with("- [") || t.trim_start().starts_with('#') { format!("\\{}", t.trim_start()) } else { t.trim_start().to_owned() }
}
fn note_in(line: &str) -> &str {
    let t = line.trim();
    t.strip_prefix('\\').filter(|r| r.starts_with("- [") || r.starts_with('#')).unwrap_or(t)
}

/// Notes as the person wrote them: blank lines dropped (a blank line would end the task in Markdown), not too long.
fn clean_notes(notes: &str) -> Res<Vec<String>> {
    if notes.chars().count() > MAX_NOTES {
        return Err("those notes are too long".into());
    }
    Ok(notes.lines().map(note_out).filter(|l| !l.is_empty()).collect())
}

fn list_ok(name: &str) -> bool {
    !name.is_empty() && name == file_name_for(name) && !name.starts_with('.')
}

/// What may change about a task. `due: Some(None)` clears the date (and its time); the same for `time` and `repeat`.
#[derive(Debug, Default)]
pub struct Change {
    pub text: Option<String>,
    pub done: Option<bool>,
    pub due: Option<Option<String>>,
    pub time: Option<Option<String>>,
    pub repeat: Option<Option<String>>,
    pub flagged: Option<bool>,
    pub notes: Option<String>,
    /// Its When: `Some(None)` clears it.
    pub start: Option<Option<String>>,
    /// The words of every task it waits for, in place of those it waited for.
    pub after: Option<Vec<String>>,
    /// What it was made from: `Some(None)` forgets it.
    pub from: Option<Option<From>>,
}

pub struct Tasks {
    root: PathBuf,
    checkpoints: Checkpoints,
    workspace: PathBuf,
    mirrors: RwLock<Vec<TaskMirror>>,
    remote: RwLock<Option<Arc<dyn TaskRemote>>>,
}

pub fn tool_descriptions() -> Vec<Value> {
    crate::batch::with_more(tool_list(), &["tasks.update"], "list")
}

fn tool_list() -> Vec<Value> {
    let list = json!({ "type": "string", "description": "The list's name, such as Inbox (the default list) or Groceries." });
    vec![
        json!({ "name": "tasks.list", "description": "Read the person's task lists in the Tasks app: every list with its tasks (done or not, and due dates), or one list.", "capability": "tasks.read",
            "input_schema": { "type": "object", "properties": { "list": { "type": "string", "description": "One list to read. Leave out to read them all." } } } }),
        json!({ "name": "tasks.add", "description": "Add tasks to one of the person's lists in the Tasks app: all of them in one call. Creates the list if it is not there yet. When the person names no list, use Inbox and don't ask which.", "capability": "tasks.write", "resource_arg": "list",
            "input_schema": { "type": "object", "properties": { "list": list, "tasks": { "type": "array", "minItems": 1, "description": "Every task to add, one or many.", "items": { "type": "object", "properties": { "day_from": { "type": "string", "description": "The words that give this one task a day, copied from the person or from what you read, with the day set in due or when. Empty when they give it none." }, "text": { "type": "string", "description": "What to do, in a few words." }, "due": { "type": "string", "description": "A due date as YYYY-MM-DD, today, tomorrow or a weekday such as Friday, if there is one." }, "time": { "type": "string", "description": "A time on the due date as HH:MM (24-hour), if it has one. Needs a due date." }, "repeat": { "type": "string", "description": "How it repeats, if it does: ticking it off moves it to its next day. day, weekday, week, month or year; '2 weeks' (2-99 days, weeks, months or years); chosen days 'mon, wed, fri'; add ' after done' to count from when it is ticked off ('3 days after done')." }, "flagged": { "type": "boolean", "description": "Flag it as important." }, "when": { "type": "string", "description": "The day the person plans to do it, as YYYY-MM-DD, today, tomorrow, a weekday or someday, only if they said so. Apart from due, which is its deadline." }, "after": { "type": "array", "items": { "type": "string" }, "description": "Tasks of the same list that must be done before this one can start, by their exact words; only for a real dependency. Put them before this one in tasks." } }, "required": ["text", "day_from"] } } }, "required": ["list", "tasks"] } }),
        json!({ "name": "tasks.update", "description": "Change a task in the Tasks app: tick it off (a repeating task moves to its next day instead), untick it, reword it, set or clear its due date, time or repeat, flag or unflag it, or replace its notes. The task is found by its exact words and must be in the list only once.", "capability": "tasks.write", "resource_arg": "list",
            "input_schema": { "type": "object", "properties": { "list": list, "task": { "type": "string", "description": "The task's exact words now." }, "done": { "type": "boolean" }, "text": { "type": "string", "description": "New words for it." }, "due": { "type": "string", "description": "A new due date as YYYY-MM-DD, or an empty text to clear it (and its time)." }, "time": { "type": "string", "description": "A time on the due date as HH:MM (24-hour), or an empty text to clear it." }, "repeat": { "type": "string", "description": "day, weekday, week, month or year; '2 weeks' (2-99 days, weeks, months or years); chosen days 'mon, wed, fri'; ' after done' at the end counts from when it is ticked off; an empty text stops it repeating." }, "flagged": { "type": "boolean" }, "notes": { "type": "string", "description": "The task's notes, replacing what is there; an empty text clears them." }, "when": { "type": "string", "description": "The day the person plans to do it as YYYY-MM-DD, or someday; an empty text clears it." }, "after": { "type": "array", "items": { "type": "string" }, "description": "Every task of the same list it waits for, by their exact words, replacing the ones before; an empty list stops it waiting." } }, "required": ["list", "task"] } }),
    ]
}

pub fn is_task_tool(name: &str) -> bool {
    tool_descriptions().iter().any(|d| d["name"] == name)
}

impl Tasks {
    pub fn new(workspace: impl Into<PathBuf>, checkpoint_store: impl Into<PathBuf>) -> Tasks {
        let workspace = workspace.into();
        Tasks { root: workspace.join(FOLDER), checkpoints: Checkpoints::new(checkpoint_store), workspace, mirrors: RwLock::new(Vec::new()), remote: RwLock::new(None) }
    }

    pub fn set_mirrors(&self, mirrors: Vec<TaskMirror>) {
        *self.mirrors.write().unwrap_or_else(std::sync::PoisonError::into_inner) = mirrors;
    }

    pub fn set_remote(&self, remote: Arc<dyn TaskRemote>) {
        *self.remote.write().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(remote);
    }

    fn mirror(&self, list: &str) -> Option<TaskMirror> {
        self.mirrors.read().unwrap_or_else(std::sync::PoisonError::into_inner).iter().find(|m| m.name == list).cloned()
    }

    /// The person's own lists, by name (for keeping a mirrored list's name from hiding one).
    pub fn local_lists(&self) -> Vec<String> {
        fs::read_dir(&self.root)
            .map(|d| d.filter_map(Result::ok).filter_map(|e| e.file_name().to_string_lossy().strip_suffix(".md").map(str::to_owned)).filter(|n| list_ok(n)).collect())
            .unwrap_or_default()
    }

    /// Whether a list is one of an account's, kept on its server.
    pub fn is_mirrored(&self, list: &str) -> bool {
        self.mirror(list).is_some()
    }

    fn kept_elsewhere(&self, list: &str) -> Res<()> {
        match self.mirror(list) {
            Some(m) => Err(format!("{list} is kept on {}: change the list itself there", m.account)),
            None => Ok(()),
        }
    }

    /// Write a list's new text. A mirrored list's changes go to its server first (new tasks get their ids there, and
    /// tasks gone are deleted); the person's own lists never keep a server's ids.
    fn save(&self, list: &str, file: &PathBuf, old: &str, new: String) -> Res<()> {
        let Some(mirror) = self.mirror(list) else { return Self::store(file, &without_ids(&new)) };
        let remote = self.remote.read().unwrap_or_else(std::sync::PoisonError::into_inner).clone().ok_or("that list's account is not connected")?;
        let mut old_lines: Vec<String> = old.lines().map(str::to_owned).collect();
        let was: Vec<(String, RemoteTask)> = remote_tasks(&mut old_lines, &mut String::new).into_iter().filter(|(u, _)| !u.is_empty()).collect();
        let before: std::collections::HashMap<&String, &RemoteTask> = was.iter().map(|(u, t)| (u, t)).collect();
        let mut lines: Vec<String> = new.lines().map(str::to_owned).collect();
        let mut new_id = crate::calendar::new_uid;
        let after = remote_tasks(&mut lines, &mut new_id);
        for (uid, task) in &after {
            if before.get(uid) != Some(&task) {
                remote.put(&mirror, uid, task, !before.contains_key(uid))?;
            }
        }
        let kept: std::collections::HashSet<&String> = after.iter().map(|(u, _)| u).collect();
        for (uid, _) in was.iter().filter(|(u, _)| !kept.contains(u)) {
            remote.delete(&mirror, uid)?;
        }
        Self::store(file, &(lines.join("\n") + "\n"))
    }

    fn file(&self, list: &str) -> Res<PathBuf> {
        if let Some(mirror) = self.mirror(list) {
            return Ok(mirror.file);
        }
        if !list_ok(list) {
            return Err("that is not a list".into());
        }
        let file = self.root.join(format!("{list}.md"));
        if file.exists() {
            let real = fs::canonicalize(&file).map_err(|e| e.to_string())?;
            let root = fs::canonicalize(&self.root).map_err(|e| e.to_string())?;
            if real.parent() != Some(root.as_path()) {
                return Err("that is not a list".into());
            }
        }
        Ok(file)
    }

    fn load(&self, list: &str) -> Res<(PathBuf, String)> {
        let file = self.file(list)?;
        let content = fs::read_to_string(&file).map_err(|_| "that list is not there".to_owned())?;
        Ok((file, content))
    }

    fn store(file: &PathBuf, content: &str) -> Res<()> {
        if content.len() > MAX_LIST {
            return Err("that list is too long".into());
        }
        let temp = file.with_extension("md.mobius-tmp");
        fs::write(&temp, content).map_err(|e| e.to_string())?;
        fs::rename(&temp, file).map_err(|e| {
            let _ = fs::remove_file(&temp);
            e.to_string()
        })
    }

    /// Every list by name, each with how many tasks are open and done. Inbox is always there.
    pub fn lists(&self) -> Res<Value> {
        fs::create_dir_all(&self.root).map_err(|e| format!("the tasks folder cannot be used: {e}"))?;
        // Made in one step that only one reader can win: two reads at start-up both writing it
        // through the same temp file left one of them failing.
        let inbox = self.root.join(format!("{DEFAULT_LIST}.md"));
        match fs::OpenOptions::new().write(true).create_new(true).open(&inbox) {
            Ok(mut f) => std::io::Write::write_all(&mut f, format!("# {DEFAULT_LIST}\n\n").as_bytes()).map_err(|e| e.to_string())?,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(format!("the Inbox cannot be made: {e}")),
        }
        let mut names: Vec<String> = fs::read_dir(&self.root)
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
            .filter_map(|e| e.file_name().to_string_lossy().strip_suffix(".md").map(str::to_owned))
            .filter(|n| list_ok(n))
            .take(MAX_LISTS)
            .collect();
        names.sort_by_key(|n| (n != DEFAULT_LIST, n.to_lowercase()));
        let mut out = Vec::new();
        for name in names {
            let tasks = self.read(&name)?;
            let all = tasks["tasks"].as_array().cloned().unwrap_or_default();
            let done = all.iter().filter(|t| t["done"] == true).count();
            out.push(json!({ "name": name, "open": all.len() - done, "done": done }));
        }
        let mirrors = self.mirrors.read().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
        for m in mirrors {
            let all = fs::read_to_string(&m.file).map(|c| tasks_of(&c)).unwrap_or_default();
            let done = all.iter().filter(|t| t["done"] == true).count();
            out.push(json!({ "name": m.name, "open": all.len() - done, "done": done, "account": m.account }));
        }
        Ok(Value::Array(out))
    }

    /// One list: its tasks in file order, each with the line it is on, its notes, and the task it is under (`parent`,
    /// a line) if it is a subtask; and the whole file's text as `version` so a change can say what it expected.
    pub fn read(&self, list: &str) -> Res<Value> {
        let (_, content) = self.load(list)?;
        Ok(json!({ "list": list, "tasks": tasks_of(&content), "headings": headings_of(&content), "version": version_of(&content) }))
    }

    pub fn create_list(&self, name: &str) -> Res<Value> {
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        let base = file_name_for(name);
        let mut chosen = base.clone();
        let mut n = 2;
        while self.root.join(format!("{chosen}.md")).exists() || self.mirror(&chosen).is_some() {
            chosen = format!("{base} {n}");
            n += 1;
        }
        Self::store(&self.file(&chosen)?, &format!("# {chosen}\n\n"))?;
        Ok(json!({ "name": chosen }))
    }

    /// Give a list a new name: its file is renamed, and its heading too when the heading was its name.
    pub fn rename_list(&self, list: &str, to: &str) -> Res<Value> {
        if list == DEFAULT_LIST {
            return Err(format!("{DEFAULT_LIST} keeps its name"));
        }
        self.kept_elsewhere(list)?;
        if self.mirror(to.trim()).is_some() {
            return Err(format!("there is already a list called {}", to.trim()));
        }
        let (file, content) = self.load(list)?;
        let name = file_name_for(to.trim());
        if !list_ok(&name) || name == DEFAULT_LIST {
            return Err("that name cannot be used".into());
        }
        if name == list {
            return Ok(json!({ "name": name }));
        }
        let target = self.file(&name)?;
        // A name that differs only in case is the same file on Windows and macOS, so `exists` says yes there; another
        // list is in the way only when the folder has a file with exactly that name (as Linux can, beside this one).
        let wanted = format!("{name}.md");
        let taken = fs::read_dir(&self.root).map_err(|e| e.to_string())?.filter_map(Result::ok).any(|e| e.file_name().to_string_lossy() == wanted);
        if taken || (target.exists() && !name.eq_ignore_ascii_case(list)) {
            return Err(format!("there is already a list called {name}"));
        }
        let heading = format!("# {list}");
        let mut lines: Vec<&str> = content.lines().collect();
        let renamed = format!("# {name}");
        if lines.first() == Some(&heading.as_str()) {
            lines[0] = &renamed;
        }
        Self::store(&file, &(lines.join("\n") + "\n"))?;
        fs::rename(&file, &target).map_err(|e| e.to_string())?;
        Ok(json!({ "name": name }))
    }

    /// Delete a whole list. Inbox stays. Its text comes back as `text`, so `restore_list` can put it back (Undo).
    pub fn delete_list(&self, list: &str) -> Res<Value> {
        if list == DEFAULT_LIST {
            return Err(format!("{DEFAULT_LIST} cannot be deleted"));
        }
        self.kept_elsewhere(list)?;
        let (file, content) = self.load(list)?;
        fs::remove_file(&file).map_err(|e| e.to_string())?;
        Ok(json!({ "name": list, "text": content }))
    }

    /// Put back a deleted list with the text it had. A list of that name that is there again is never replaced.
    pub fn restore_list(&self, list: &str, text: &str) -> Res<Value> {
        if !list_ok(list) || text.len() > MAX_LIST || self.mirror(list).is_some() {
            return Err("that list cannot be put back".into());
        }
        let file = self.file(list)?;
        if file.exists() {
            return Err(format!("there is already a list called {list}"));
        }
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        Self::store(&file, text)?;
        Ok(json!({ "name": list }))
    }

    /// Add a task at the end of a list (creating the list first if needed), or under a task as a subtask.
    pub fn add(&self, list: &str, text: &str, due: Option<&str>) -> Res<Value> {
        self.add_with(list, text, due, false, None)
    }

    /// `under`: the line of the task it goes under and that task's words.
    pub fn add_with(&self, list: &str, text: &str, due: Option<&str>, flagged: bool, under: Option<(usize, &str)>) -> Res<Value> {
        self.add_task(list, text, When { due, ..When::default() }, flagged, under)
    }

    /// Like [`Tasks::add_with`], with a time on the due date and a repeat.
    pub fn add_task(&self, list: &str, text: &str, when: When<'_>, flagged: bool, under: Option<(usize, &str)>) -> Res<Value> {
        self.add_placed(list, text, when, flagged, under, None)
    }

    fn add_placed(&self, list: &str, text: &str, when: When<'_>, flagged: bool, under: Option<(usize, &str)>, heading: Option<(usize, &str)>) -> Res<Value> {
        let text = clean_text(text)?;
        let When { due, time, repeat, start, after, from } = when;
        if let Some(d) = due
            && !is_date(d)
        {
            return Err("a due date is written YYYY-MM-DD".into());
        }
        if start.is_some_and(|w| !is_start(w)) {
            return Err("when is a day written YYYY-MM-DD, or someday".into());
        }
        check_time_and_repeat(due, time, repeat)?;
        let file = self.file(list)?;
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        let content = fs::read_to_string(&file).unwrap_or_else(|_| format!("# {list}\n\n"));
        if content.lines().filter(|l| parse_line(l).is_some()).count() >= MAX_TASKS {
            return Err("that list is full".into());
        }
        let mut lines: Vec<String> = content.lines().map(str::to_owned).collect();
        let after = checked_after(&lines, None, &text, after)?;
        let task = format_line(&Task { text, done: false, due: due.map(str::to_owned), time: time.map(str::to_owned), repeat: repeat.map(str::to_owned), flagged, start: start.map(str::to_owned), done_on: None, after, from: from.cloned(), id: None });
        if let Some((at, words)) = heading {
            heading_at(&lines, at, words)?;
        }
        match under {
            _ if heading.is_some() && under.is_none() => {
                let h = heading.map(|(at, _)| at);
                let end = section_end(&lines, h);
                let at = match h { Some(h) if end <= h => h + 1, _ => end };
                insert_before_heading(&mut lines, at, vec![task]);
            }
            Some((at, expect)) => {
                found(&lines, at, expect)?;
                let pad = " ".repeat(indent(&lines[at]) + 2);
                lines.insert(block_end(&lines, at), format!("{pad}{task}"));
            }
            // With headings, a task with no heading goes above the first one (as Things has it); else at the end.
            None if lines.iter().any(|l| heading_of(l).is_some()) => {
                let at = section_end(&lines, None);
                insert_before_heading(&mut lines, at, vec![task]);
            }
            None => lines.push(task),
        }
        self.save(list, &file, &content, lines.join("\n") + "\n")?;
        self.read(list)
    }

    /// Add a task at the end of the section under a heading (its line and words).
    pub fn add_in_section(&self, list: &str, text: &str, when: When<'_>, flagged: bool, heading: (usize, &str)) -> Res<Value> {
        self.add_placed(list, text, when, flagged, None, Some(heading))
    }

    /// A new heading at the end of a list.
    pub fn add_heading(&self, list: &str, text: &str) -> Res<Value> {
        self.kept_elsewhere(list)?;
        let text = clean_heading(text)?;
        let (file, content) = self.load(list)?;
        let mut lines: Vec<String> = content.lines().map(str::to_owned).collect();
        while lines.last().is_some_and(|l| l.trim().is_empty()) {
            lines.pop();
        }
        lines.push(String::new());
        lines.push(format!("## {text}"));
        self.save(list, &file, &content, lines.join("\n") + "\n")?;
        self.read(list)
    }

    /// Give the heading on `line` (which must still say `expect`) new words.
    pub fn rename_heading(&self, list: &str, line: usize, expect: &str, to: &str) -> Res<Value> {
        let text = clean_heading(to)?;
        let (file, content) = self.load(list)?;
        let mut lines: Vec<String> = content.lines().map(str::to_owned).collect();
        heading_at(&lines, line, expect)?;
        let marks: String = lines[line].chars().take_while(|c| *c == '#').collect();
        lines[line] = format!("{marks} {text}");
        self.save(list, &file, &content, lines.join("\n") + "\n")?;
        self.read(list)
    }

    /// Take the heading on `line` away; its tasks stay, in the section above it.
    pub fn remove_heading(&self, list: &str, line: usize, expect: &str) -> Res<Value> {
        let (file, content) = self.load(list)?;
        let mut lines: Vec<String> = content.lines().map(str::to_owned).collect();
        heading_at(&lines, line, expect)?;
        lines.remove(line);
        // Its blank line goes too, when one stays above.
        if line > 0 && line < lines.len() && lines[line].trim().is_empty() && lines[line - 1].trim().is_empty() {
            lines.remove(line);
        }
        self.save(list, &file, &content, lines.join("\n") + "\n")?;
        self.read(list)
    }

    /// Move the task on `line` (with its notes and subtasks) to the end of a section of the same list: under a heading
    /// (its line and words), or `None` for the part above the first heading. A moved subtask becomes a task of its own.
    pub fn move_into(&self, list: &str, line: usize, expect: &str, heading: Option<(usize, &str)>) -> Res<Value> {
        let (file, content) = self.load(list)?;
        let mut lines: Vec<String> = content.lines().map(str::to_owned).collect();
        found(&lines, line, expect)?;
        if let Some((at, words)) = heading {
            heading_at(&lines, at, words)?;
        }
        let end = block_end(&lines, line);
        let own = indent(&lines[line]);
        let block: Vec<String> = lines.drain(line..end).map(|l| dedent(&l, own)).collect();
        let heading = heading.map(|(at, _)| if at > line { at - (end - line) } else { at });
        // A task taken from between blank lines leaves one blank line, not two.
        if line > 0 && line < lines.len() && lines[line].trim().is_empty() && lines[line - 1].trim().is_empty() {
            lines.remove(line);
        }
        let heading = heading.map(|at| if line < at && lines.get(at).is_none_or(|l| heading_of(l).is_none()) { at - 1 } else { at });
        let at = section_end(&lines, heading);
        // Under a heading with nothing yet, right after it.
        let at = match heading { Some(h) if at <= h => h + 1, _ => at };
        insert_before_heading(&mut lines, at, block);
        self.save(list, &file, &content, lines.join("\n") + "\n")?;
        self.read(list)
    }

    /// Change the task on `line`, which must still say `expect` (else "changed elsewhere").
    pub fn update(&self, list: &str, line: usize, expect: &str, change: Change) -> Res<Value> {
        let (file, content) = self.load(list)?;
        let mut lines: Vec<String> = content.lines().map(str::to_owned).collect();
        let mut task = found(&lines, line, expect)?;
        if let Some(after) = change.after {
            // What the server names and this list doesn't have is not the person's to see, so it stays.
            let unknown: Vec<String> = task.after.iter().filter(|a| a.starts_with(UNKNOWN_ID)).cloned().collect();
            task.after = checked_after(&lines, Some(line), expect, &after)?;
            task.after.extend(unknown);
        }
        if let Some(text) = change.text {
            task.text = clean_text(&text)?;
            // The tasks that wait for it wait for its new words, unless another task still has the old ones.
            if task.text != expect && !lines.iter().enumerate().any(|(i, l)| i != line && parse_line(l).is_some_and(|t| t.text == expect)) {
                change_after(&mut lines, |after| after.iter_mut().filter(|a| *a == expect).for_each(|a| a.clone_from(&task.text)));
            }
        }
        if let Some(flagged) = change.flagged {
            task.flagged = flagged;
        }
        if let Some(due) = change.due {
            if let Some(d) = &due
                && !is_date(d)
            {
                return Err("a due date is written YYYY-MM-DD".into());
            }
            if due.is_none() {
                task.time = None;
            }
            task.due = due;
        }
        if let Some(time) = change.time {
            task.time = time;
        }
        if let Some(repeat) = change.repeat {
            task.repeat = repeat;
        }
        if let Some(from) = change.from {
            task.from = from;
        }
        if let Some(start) = change.start {
            if start.as_deref().is_some_and(|w| !is_start(w)) {
                return Err("when is a day written YYYY-MM-DD, or someday".into());
            }
            task.start = start;
        }
        check_time_and_repeat(task.due.as_deref(), task.time.as_deref(), task.repeat.as_deref())?;
        // Ticking off a task that repeats moves it to its next day and leaves it open; one with no date starts from today.
        if let Some(done) = change.done {
            // One planned for a day but with no deadline moves its When instead.
            match (&task.repeat, done && !task.done) {
                // One that repeats after done counts from today, the day it is ticked off.
                (Some(every), true) => {
                    // It stays open, but this time is done: what waited for it need not wait for the next.
                    change_after(&mut lines, |after| after.retain(|a| *a != task.text));
                    match (&task.due, task.start.as_deref().filter(|w| is_date(w))) {
                        (None, Some(planned)) => {
                            let from = if every.ends_with(" after done") { today() } else { planned.to_owned() };
                            task.start = next_due(&from, every).or(task.start.clone());
                        }
                        _ => {
                            let from = if every.ends_with(" after done") { today() } else { task.due.clone().unwrap_or_else(today) };
                            task.due = next_due(&from, every);
                        }
                    }
                }
                _ => {
                    task.done_on = (done && !task.done).then(today).or_else(|| if done { task.done_on.clone() } else { None });
                    task.done = done;
                }
            }
        }
        let own: String = lines[line].chars().take_while(|c| c.is_whitespace()).collect();
        lines[line] = format!("{own}{}", format_line(&task));
        if let Some(notes) = change.notes {
            let written = clean_notes(&notes)?;
            for i in note_lines(&lines, line).into_iter().rev() {
                lines.remove(i);
            }
            let pad = " ".repeat(indent(&lines[line]) + 2);
            for (n, note) in written.into_iter().enumerate() {
                lines.insert(line + 1 + n, format!("{pad}{note}"));
            }
        }
        self.save(list, &file, &content, lines.join("\n") + "\n")?;
        self.read(list)
    }

    /// Delete the task on `line` (which must still say `expect`) with its notes and subtasks. What was taken out comes
    /// back as `removed` (`line` and `text`), so it can be put back with `restore`.
    pub fn remove(&self, list: &str, line: usize, expect: &str) -> Res<Value> {
        let (file, content) = self.load(list)?;
        let mut lines: Vec<String> = content.lines().map(str::to_owned).collect();
        found(&lines, line, expect)?;
        let taken: Vec<String> = lines.drain(line..block_end(&lines, line)).collect();
        self.save(list, &file, &content, lines.join("\n") + "\n")?;
        let mut out = self.read(list)?;
        out["removed"] = json!({ "line": line, "text": taken.join("\n") });
        Ok(out)
    }

    /// Put back what `remove` took out, at the line it was on (or the end, if the list is shorter now).
    pub fn restore(&self, list: &str, line: usize, text: &str) -> Res<Value> {
        let (file, content) = self.load(list)?;
        let block: Vec<&str> = text.lines().collect();
        let ok = !block.is_empty()
            && block.len() <= MAX_BLOCK_LINES
            && block.first().is_some_and(|l| parse_line(l).is_some())
            && block.iter().all(|l| !l.trim().is_empty() && !l.trim_start().starts_with('#'));
        if !ok {
            return Err("that cannot be put back".into());
        }
        let mut lines: Vec<String> = content.lines().map(str::to_owned).collect();
        let at = line.min(lines.len());
        for (n, l) in block.iter().enumerate() {
            lines.insert(at + n, (*l).to_owned());
        }
        self.save(list, &file, &content, lines.join("\n") + "\n")?;
        self.read(list)
    }

    /// Move the task on `line` (with its notes and subtasks) to just before another task, `before` (its line and
    /// words), in this list or `to`, or to the end of `to`. A moved subtask becomes a task of its own.
    pub fn move_task(&self, list: &str, line: usize, expect: &str, to: &str, before: Option<(usize, &str)>) -> Res<Value> {
        let (file, content) = self.load(list)?;
        let mut lines: Vec<String> = content.lines().map(str::to_owned).collect();
        found(&lines, line, expect)?;
        let end = block_end(&lines, line);
        let own = indent(&lines[line]);
        let target_is_top = |ls: &[String], at: usize, words: &str| -> Res<()> {
            found(ls, at, words)?;
            if tasks_of(&ls.join("\n")).iter().any(|t| t["line"] == at && !t["parent"].is_null()) {
                return Err("a task can only go before a task that is not under another".into());
            }
            Ok(())
        };
        if to == list {
            if let Some((at, words)) = before {
                target_is_top(&lines, at, words)?;
                if (line..end).contains(&at) {
                    return Err("a task cannot go inside itself".into());
                }
            }
        }
        let block: Vec<String> = lines.drain(line..end).map(|l| dedent(&l, own)).collect();
        if to == list {
            let at = match before {
                Some((at, _)) if at > line => at - (end - line),
                Some((at, _)) => at,
                None => lines.len(),
            };
            lines.splice(at..at, block);
            self.save(list, &file, &content, lines.join("\n") + "\n")?;
            return self.read(list);
        }
        let (other, theirs) = self.load(to)?;
        let mut there: Vec<String> = theirs.lines().map(str::to_owned).collect();
        let at = match before {
            Some((at, words)) => {
                target_is_top(&there, at, words)?;
                at
            }
            None => there.len(),
        };
        there.splice(at..at, block);
        // The other list is written first on purpose: if the second write fails, the task is in both lists, never lost.
        self.save(to, &other, &theirs, there.join("\n") + "\n")?;
        self.save(list, &file, &content, lines.join("\n") + "\n")?;
        self.read(to)
    }

    /// Delete every ticked-off task in a list, with its notes and subtasks.
    pub fn clear_done(&self, list: &str) -> Res<Value> {
        let (file, content) = self.load(list)?;
        let mut lines: Vec<String> = content.lines().map(str::to_owned).collect();
        let mut at = 0;
        while at < lines.len() {
            if parse_line(&lines[at]).is_some_and(|t| t.done) {
                let end = block_end(&lines, at);
                lines.drain(at..end);
            } else {
                at += 1;
            }
        }
        self.save(list, &file, &content, lines.join("\n") + "\n")?;
        self.read(list)
    }

    /// A tool the agent called. A checkpoint is taken before any change, so the person can undo it. tasks.add and
    /// tasks.update take `more`: further tasks in the same list, done in the same call, so a plan of six tasks is one
    /// call the model writes, not six. Each gets its own answer; one that fails says why and the rest still go.
    /// Why a task was not found, with the open tasks most like it and the lists they are in, so the next try is right.
    fn pointed(&self, why: String, wanted: &str) -> String {
        let words = |t: &str| t.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| w.chars().count() > 2).map(str::to_owned).collect::<Vec<_>>();
        let asked = words(wanted);
        let mut near: Vec<(usize, String)> = Vec::new();
        for entry in self.lists().ok().and_then(|l| l.as_array().cloned()).unwrap_or_default() {
            let Some(name) = entry["name"].as_str() else { continue };
            for task in self.read(name).ok().and_then(|l| l["tasks"].as_array().cloned()).unwrap_or_default() {
                let text = task["text"].as_str().unwrap_or("");
                let shared = words(text).iter().filter(|w| asked.contains(w)).count();
                if shared > 0 && task["done"] != true {
                    near.push((shared, format!("\"{text}\" in {name}")));
                }
            }
        }
        near.sort_by(|a, b| b.0.cmp(&a.0));
        if near.is_empty() {
            return format!("{why}; no open task in any list is like it");
        }
        format!("{why}; call it again with the right list and the exact words, no need to ask when one is clearly meant. The open tasks most like it: {}", near.into_iter().take(5).map(|(_, t)| t).collect::<Vec<_>>().join(", "))
    }

    pub fn run(&self, tool: &str, args: &Value) -> Res<String> {
        self.run_heard(tool, args, None)
    }

    /// `run`, with what the person said and what was read for them, which a new task's day is checked against.
    pub fn run_heard(&self, tool: &str, args: &Value, heard: Option<&Heard>) -> Res<String> {
        if tool == "tasks.add" {
            let args = with_settled_days(from_tasks(args)?.unwrap_or_else(|| args.clone()), heard);
            return match crate::batch::run_more(&args, "list", |one| self.run_one(tool, one)) {
                Some(all) => Ok(once_the_list(&all, shared_day(&args, heard))),
                None => self.run_one(tool, &args),
            };
        }
        if tool == "tasks.update" {
            let mut args = args.clone();
            let one = |task: &mut Value| {
                if let Some(o) = task.as_object_mut() {
                    o.remove(ABOUT_DAY);
                }
                if let Some(heard) = heard {
                    without_a_made_up_time(task, heard);
                }
            };
            one(&mut args);
            args.get_mut("more").and_then(Value::as_array_mut).into_iter().flatten().for_each(one);
            return match crate::batch::run_more(&args, "list", |one| self.run_one(tool, one)) {
                Some(all) => Ok(once_the_list(&all, None)),
                None => self.run_one(tool, &args),
            };
        }
        self.run_one(tool, args)
    }

    fn run_one(&self, tool: &str, args: &Value) -> Res<String> {
        let args = in_dates(args);
        let args = &args;
        let text = |k: &str| args.get(k).and_then(Value::as_str);
        let list = text("list").filter(|l| !l.trim().is_empty()).unwrap_or(DEFAULT_LIST).trim();
        let result = match tool {
            "tasks.list" => match text("list") {
                Some(one) if !one.trim().is_empty() => self.read(one.trim())?,
                _ => {
                    let mut all = Vec::new();
                    for entry in self.lists()?.as_array().cloned().unwrap_or_default() {
                        let mut one = self.read(entry["name"].as_str().unwrap_or(DEFAULT_LIST))?;
                        if let Some(o) = one.as_object_mut() {
                            o.remove("version");
                        }
                        all.push(one);
                    }
                    Value::Array(all)
                }
            },
            "tasks.add" => {
                let words = text("text").ok_or("text must be text")?;
                self.checkpoint(&format!("before the agent added a task to {list}"));
                let after = after_said(args)?.unwrap_or_default();
                let when = When { after: &after, from: None, due: text("due").filter(|d| !d.is_empty()), time: text("time").filter(|t| !t.is_empty()), repeat: text("repeat").filter(|r| !r.is_empty()), start: text("when").filter(|w| !w.is_empty()) };
                self.add_task(list, words, when, args.get("flagged").and_then(Value::as_bool).unwrap_or(false), None)?
            }
            "tasks.update" => {
                let wanted = text("task").ok_or("task must be text")?;
                let current = self.read(list).map_err(|e| self.pointed(e, wanted))?;
                let matches: Vec<&Value> = current["tasks"].as_array().into_iter().flatten().filter(|t| t["text"] == wanted.trim()).collect();
                let found = match matches.as_slice() {
                    [one] => *one,
                    [] => return Err(self.pointed(format!("no task in {list} says exactly that"), wanted)),
                    _ => return Err(format!("more than one task in {list} says that; reword it to tell them apart")),
                };
                let change = Change {
                    text: text("text").map(str::to_owned),
                    done: args.get("done").and_then(Value::as_bool),
                    due: text("due").map(|d| (!d.is_empty()).then(|| d.to_owned())),
                    time: text("time").map(|t| (!t.is_empty()).then(|| t.to_owned())),
                    repeat: text("repeat").map(|r| (!r.is_empty()).then(|| r.to_owned())),
                    flagged: args.get("flagged").and_then(Value::as_bool),
                    notes: text("notes").map(str::to_owned),
                    start: text("when").map(|w| (!w.is_empty()).then(|| w.to_owned())),
                    after: after_said(args)?,
                    from: None,
                };
                self.checkpoint(&format!("before the agent changed a task in {list}"));
                let line = usize::try_from(found["line"].as_u64().unwrap_or(0)).unwrap_or(0);
                self.update(list, line, wanted.trim(), change)?
            }
            _ => return Err("unknown tool".into()),
        };
        let mut shown = result;
        if let Some(o) = shown.as_object_mut() {
            o.remove("version");
            if let Some(about) = text(ABOUT_DAY) {
                o.insert(ABOUT_DAY.into(), json!(about));
            }
        }
        Ok(shown.to_string())
    }

    fn checkpoint(&self, why: &str) {
        let _ = self.checkpoints.snapshot(&self.workspace, why);
    }
}

/// The task on `at`, if it still says `expect`.
fn found(lines: &[String], at: usize, expect: &str) -> Res<Task> {
    lines.get(at).and_then(|l| parse_line(l)).filter(|t| t.text == expect).ok_or_else(|| "changed elsewhere".to_owned())
}

/// The tasks a call says one waits for: a list of words, or the words of one. None when it says nothing about it.
fn after_said(args: &Value) -> Res<Option<Vec<String>>> {
    match args.get("after") {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(one)) => Ok(Some(if one.trim().is_empty() { Vec::new() } else { vec![one.clone()] })),
        Some(Value::Array(all)) => all.iter().map(|a| a.as_str().map(str::to_owned)).collect::<Option<Vec<_>>>().map(Some).ok_or_else(|| "after is a list of tasks, by their words".to_owned()),
        Some(_) => Err("after is a list of tasks, by their words".into()),
    }
}

/// A line with `by` columns of indent taken off (as much as it has).
fn dedent(line: &str, by: usize) -> String {
    let mut left = by;
    let mut rest = line;
    while left > 0 {
        match rest.chars().next() {
            Some('\t') => { left = left.saturating_sub(4); rest = &rest[1..]; }
            Some(c) if c.is_whitespace() => { left -= 1; rest = &rest[c.len_utf8()..]; }
            _ => break,
        }
    }
    rest.to_owned()
}

/// When a new task is due: a day, a time on it, and how it repeats.
#[derive(Debug, Default, Clone, Copy)]
pub struct When<'a> {
    pub due: Option<&'a str>,
    pub time: Option<&'a str>,
    pub repeat: Option<&'a str>,
    /// The day it is planned for, or `someday` (see [`Task::start`]).
    pub start: Option<&'a str>,
    /// The words of the tasks in its list it waits for (see [`Task::after`]).
    pub after: &'a [String],
    /// What it was made from (see [`Task::from`]).
    pub from: Option<&'a From>,
}

/// Changes what each task in a list waits for; a line whose list of them stays the same is not written again.
fn change_after(lines: &mut [String], mut change: impl FnMut(&mut Vec<String>)) {
    for line in lines {
        let Some(mut t) = parse_line(line).filter(|t| !t.after.is_empty()) else { continue };
        let was = t.after.clone();
        change(&mut t.after);
        if t.after != was {
            let own: String = line.chars().take_while(|c| c.is_whitespace()).collect();
            *line = format!("{own}{}", format_line(&t));
        }
    }
}

/// The tasks one is to wait for, once checked: each is in the list, none is the task itself, its subtask or the task it
/// is under, and none waits for it in turn (then neither could ever start). `at` is the task's line, once it has one.
fn checked_after(lines: &[String], at: Option<usize>, text: &str, after: &[String]) -> Res<Vec<String>> {
    if after.is_empty() {
        return Ok(Vec::new());
    }
    let tasks = tasks_of(&lines.join("\n"));
    let line_of = |t: &Value| t["line"].as_u64().and_then(|n| usize::try_from(n).ok());
    let parent_of = |t: &Value| t["parent"].as_u64().and_then(|n| usize::try_from(n).ok());
    let my_parent = tasks.iter().find(|t| at.is_some() && line_of(t) == at).and_then(parent_of);
    let mut out: Vec<String> = Vec::new();
    for words in after {
        let words = clean_text(words)?;
        if words == text {
            return Err("a task cannot wait for itself".into());
        }
        let Some(other) = tasks.iter().find(|t| t["text"] == *words) else {
            return Err(format!("no task in this list says exactly \"{words}\", so nothing can wait for it"));
        };
        if at.is_some() && (parent_of(other) == at || (my_parent.is_some() && line_of(other) == my_parent)) {
            return Err("a task and its subtask cannot wait for each other".into());
        }
        // Follow what that one waits for, and so on; `seen` ends a circle already in the file.
        let (mut next, mut seen) = (vec![words.clone()], Vec::new());
        while let Some(one) = next.pop() {
            if one == text && at.is_some() {
                return Err(format!("\"{words}\" already waits for \"{text}\""));
            }
            if !seen.contains(&one) {
                next.extend(tasks.iter().filter(|t| t["text"] == *one).flat_map(|t| t["after"].as_array().into_iter().flatten()).filter_map(|a| a.as_str().map(str::to_owned)));
                seen.push(one);
            }
        }
        if !out.contains(&words) {
            out.push(words);
        }
    }
    if out.len() > MAX_AFTER {
        return Err(format!("a task can wait for {MAX_AFTER} others at most"));
    }
    Ok(out)
}

fn check_time_and_repeat(due: Option<&str>, time: Option<&str>, repeat: Option<&str>) -> Res<()> {
    if let Some(t) = time {
        if !is_time(t) {
            return Err("a time is written HH:MM, on a 24-hour clock".into());
        }
        if due.is_none() {
            return Err("a time needs a due date".into());
        }
    }
    if let Some(r) = repeat
        && !is_repeat(r)
    {
        return Err("a task repeats every day, weekday, week, month or year; every 2-99 days, weeks, months or years; or on chosen days (mon, wed, fri); add ' after done' to count from when it is ticked off".into());
    }
    Ok(())
}

/// Today on this computer's clock, as `YYYY-MM-DD`.
/// The arguments of a tasks.add that names its `tasks`, as the first task with the rest in `more`; None for one that
/// gives a single task's words itself, as older conversations and abilities do. One list of tasks is how a model
/// writes several in one call: with an optional `more` beside `text` it wrote a call for each.
fn from_tasks(args: &Value) -> Res<Option<Value>> {
    let Some(all) = args.get("tasks") else { return Ok(None) };
    let mut items = Vec::new();
    for item in all.as_array().ok_or("tasks is a list of tasks")? {
        items.push(match item {
            Value::String(words) => json!({ "text": words }),
            Value::Object(_) => item.clone(),
            _ => return Err("each task is an object with its text".into()),
        });
    }
    if items.is_empty() {
        return Err("tasks needs at least one task".into());
    }
    let mut first = items.remove(0);
    // The call's own list is what was approved: never one a task names for itself.
    if let Some(o) = first.as_object_mut() {
        o.remove("list");
        o.remove("more");
        if let Some(list) = args.get("list") {
            o.insert("list".into(), list.clone());
        }
    }
    if !items.is_empty() {
        first["more"] = Value::Array(items);
    }
    Ok(Some(first))
}

/// The answers of several changes to one list, with the list itself only in the last of them: each answers with the
/// whole list, and six copies of a long one is a lot for a model to read. `check` goes with it, when there is one.
fn once_the_list(all: &str, check: Option<String>) -> String {
    let Ok(Value::Array(mut answers)) = serde_json::from_str::<Value>(all) else { return all.to_owned() };
    let Some(last) = answers.iter().rposition(|a| a.get("tasks").is_some()) else { return all.to_owned() };
    for answer in &mut answers[..last] {
        if answer.get("tasks").is_some() {
            *answer = match answer.get(ABOUT_DAY) {
                Some(about) => json!({ "ok": true, ABOUT_DAY: about }),
                None => json!({ "ok": true }),
            };
        }
    }
    if let Some(check) = check {
        answers[last]["check"] = json!(check);
    }
    Value::Array(answers).to_string()
}

/// What to look at again when several of the tasks added at once are due the same day and others have no day: "four
/// steps, the first one due tomorrow" was written with the second due tomorrow too.
fn shared_day(args: &Value, heard: Option<&Heard>) -> Option<String> {
    let all: Vec<Value> = std::iter::once(args).chain(args.get("more")?.as_array()?).cloned().collect();
    let day = |t: &Value| t.get("due").and_then(Value::as_str).filter(|d| !d.is_empty()).map(str::to_owned);
    if all.iter().all(|t| day(t).is_some()) && !heard.is_some_and(crate::said_days::for_one_only) {
        return None;
    }
    all.iter().find_map(|one| {
        let due = day(one)?;
        let same: Vec<String> = all.iter().filter(|t| day(t).as_ref() == Some(&due)).filter_map(|t| t["text"].as_str().map(|w| format!("\"{w}\""))).collect();
        (same.len() > 1).then(|| format!("{} are all due {due}; if the person gave that day for only one of them, clear it from the others now (tasks.update, due as an empty text)", same.join(", ")))
    })
}

/// Where a task's answer says what became of its day.
const ABOUT_DAY: &str = "about_the_day";

/// Takes out a time that nobody gave, and says so in the task's answer.
fn without_a_made_up_time(task: &mut Value, heard: &Heard) {
    if !task.get("time").and_then(Value::as_str).is_some_and(|t| crate::said_days::made_up_time(t, heard)) {
        return;
    }
    if let Some(o) = task.as_object_mut() {
        o.remove("time");
        o.insert(ABOUT_DAY.into(), json!(crate::said_days::NO_TIME));
    }
}

/// The new tasks of one call (the call itself and those in `more`) with each day settled from the words it came from.
/// Without those words, a day is only worked out where the model named one and set none.
fn with_settled_days(args: Value, heard: Option<&Heard>) -> Value {
    let mut first = args;
    let more = first.as_object_mut().and_then(|o| o.remove("more"));
    let mut rest = match more {
        Some(Value::Array(rest)) => rest,
        Some(other) => {
            first["more"] = other;
            return first;
        }
        None => Vec::new(),
    };
    let several = !rest.is_empty();
    let mut all: Vec<Value> = std::iter::once(first).chain(rest.drain(..)).map(|t| in_dates(&t)).collect();
    for task in &mut all {
        if let Some(o) = task.as_object_mut() {
            o.remove(ABOUT_DAY);
        }
    }
    if let Some(heard) = heard {
        for task in &mut all {
            without_a_made_up_time(task, heard);
        }
        let notes = crate::said_days::settle(&mut all, heard, chrono::Local::now().date_naive());
        for (task, note) in all.iter_mut().zip(notes) {
            if let (Some(o), Some(note)) = (task.as_object_mut(), note) {
                o.insert(ABOUT_DAY.into(), json!(note));
            }
        }
    }
    let mut first = all.remove(0);
    if several {
        first["more"] = Value::Array(all);
    }
    first
}

/// A tool's arguments with "today", "tomorrow" and "Friday" in `due` and `when` written as dates: a model says them as a
/// person does, and being told to write a date instead costs a round, or the task.
fn in_dates(args: &Value) -> Value {
    let mut args = args.clone();
    for key in ["due", "when"] {
        let Some(said) = args.get(key).and_then(Value::as_str).filter(|d| !is_date(d.trim())) else { continue };
        if let Some(day) = crate::said_days::day_named(said, chrono::Local::now().date_naive()) {
            args[key] = json!(day.to_string());
        }
    }
    args
}

fn today() -> String {
    chrono::Local::now().date_naive().format("%Y-%m-%d").to_string()
}

/// Every task in a list's text, in order: its line, words, state, notes, and the task it is under.
fn tasks_of(content: &str) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::new();
    // The task a line may belong to, and the top-level task above it, each with its indent.
    let mut current: Option<(usize, usize)> = None;
    let mut top: Option<(usize, usize)> = None;
    let mut section: Option<usize> = None;
    for (i, line) in content.lines().enumerate() {
        if line.trim().is_empty() {
            (current, top) = (None, None);
            continue;
        }
        if heading_of(line).is_some() {
            (current, top, section) = (None, None, Some(i));
            continue;
        }
        let own = indent(line);
        if let Some(t) = parse_line(line) {
            if out.len() >= MAX_TASKS {
                break;
            }
            let parent = match top {
                Some((ind, at)) if own > ind => Some(at),
                _ => {
                    top = Some((own, i));
                    None
                }
            };
            current = Some((own, out.len()));
            out.push(json!({ "line": i, "text": t.text, "done": t.done, "due": t.due, "time": t.time, "repeat": t.repeat, "flagged": t.flagged, "when": t.start, "doneOn": t.done_on, "notes": "", "parent": parent }));
            let after: Vec<&String> = t.after.iter().filter(|a| !a.starts_with(UNKNOWN_ID)).collect();
            if !after.is_empty() {
                out.last_mut().expect("just pushed")["after"] = json!(after);
            }
            if let Some(f) = &t.from {
                out.last_mut().expect("just pushed")["from"] = json!({ "kind": f.kind, "id": f.id, "title": f.title });
            }
            if let Some(h) = section {
                out.last_mut().expect("just pushed")["heading"] = json!(h);
            }
            continue;
        }
        let owner = match (current, top) {
            (Some((ind, at)), _) if own > ind => Some(at),
            (_, Some((ind, at))) if own > ind => out.iter().position(|t| t["line"] == at),
            _ => None,
        };
        match owner {
            Some(at) => {
                let notes = out[at]["notes"].as_str().unwrap_or("");
                let joined = if notes.is_empty() { note_in(line).to_owned() } else { format!("{notes}\n{}", note_in(line)) };
                out[at]["notes"] = Value::String(joined);
            }
            None => (current, top) = (None, None),
        }
    }
    // Of the tasks each comes after, those still open: while there is one, it waits.
    let open: std::collections::HashSet<String> = out.iter().filter(|t| t["done"] != true).filter_map(|t| t["text"].as_str().map(str::to_owned)).collect();
    for t in out.iter_mut().filter(|t| t["done"] != true) {
        let waiting: Vec<Value> = t["after"].as_array().into_iter().flatten().filter(|a| a.as_str().is_some_and(|a| open.contains(a))).cloned().collect();
        if !waiting.is_empty() {
            t["waiting"] = Value::Array(waiting);
        }
    }
    out
}

/// Every heading in a list's text, in order: its line and words.
fn headings_of(content: &str) -> Vec<Value> {
    content.lines().enumerate().filter_map(|(i, l)| heading_of(l).map(|h| json!({ "line": i, "text": h }))).take(MAX_TASKS).collect()
}

/// A short fingerprint of a list's text (FNV-1a), enough to tell the window its copy is stale.
fn version_of(content: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in content.bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{hash:016x}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    fn setup() -> (TempDir, Tasks) {
        let dir = TempDir::new().unwrap();
        let tasks = Tasks::new(dir.path().join("work"), dir.path().join("store"));
        (dir, tasks)
    }
    /// A server that records what it was sent, and refuses everything while `down`.
    #[derive(Default)]
    struct Server {
        sent: std::sync::Mutex<Vec<String>>,
        down: std::sync::atomic::AtomicBool,
    }

    impl TaskRemote for Server {
        fn put(&self, _: &TaskMirror, uid: &str, task: &RemoteTask, new: bool) -> Res<()> {
            if self.down.load(std::sync::atomic::Ordering::SeqCst) {
                return Err("The server answered 503.".into());
            }
            let parent = task.parent.as_deref().map(|p| format!(" under {p}")).unwrap_or_default();
            self.sent.lock().unwrap().push(format!("{} {uid} {}{parent}", if new { "new" } else { "put" }, format_line(&task.task)));
            Ok(())
        }
        fn delete(&self, _: &TaskMirror, uid: &str) -> Res<()> {
            self.sent.lock().unwrap().push(format!("delete {uid}"));
            Ok(())
        }
    }

    #[test]
    fn the_agent_adds_every_task_in_one_call() {
        let (_dir, tasks) = setup();
        let added: Value = serde_json::from_str(&tasks.run("tasks.add", &json!({ "list": "Work", "tasks": [{ "text": "Send the budget", "due": "2026-12-24" }, "Order chairs", { "text": "Pay", "due": "soon" }] })).unwrap()).unwrap();
        assert!(added[2]["error"].is_string(), "one that fails says why: {added}");
        let read = tasks.read("Work").unwrap();
        assert_eq!((&read["tasks"][0]["text"], &read["tasks"][0]["due"], &read["tasks"][1]["text"]), (&json!("Send the budget"), &json!("2026-12-24"), &json!("Order chairs")), "{read}");
        assert!(added[0].get("tasks").is_none() && added[1]["tasks"].as_array().unwrap().len() == 2, "the list once, not with every task: {added}");
        assert!(added[1].get("check").is_none(), "{added}");
        let steps: Value = serde_json::from_str(&tasks.run("tasks.add", &json!({ "list": "Fence", "tasks": [{ "text": "Buy paint", "due": "2026-12-24" }, { "text": "Sand", "due": "2026-12-24" }, "Paint"] })).unwrap()).unwrap();
        assert!(steps[2]["check"].as_str().unwrap().starts_with("\"Buy paint\", \"Sand\" are all due 2026-12-24"), "{steps}");
        // A day is checked against what was said; without that it stays as the model gave it.
        let heard = Heard { said: "Make a list called Shed with these steps, the first one due tomorrow".into(), read: String::new() };
        let steps = json!({ "list": "Shed", "tasks": [{ "day_from": "tomorrow", "text": "Empty it" }, { "day_from": "", "text": "Paint it", "due": "tomorrow", "time": "09:00" }, { "text": "Air it" }] });
        let made_up: Value = serde_json::from_str(&tasks.run_heard("tasks.add", &steps, Some(&heard)).unwrap()).unwrap();
        let shed = tasks.read("Shed").unwrap();
        let tomorrow = (chrono::Local::now().date_naive() + chrono::Days::new(1)).to_string();
        assert_eq!(["due", "time"].map(|k| shed["tasks"][1][k].clone()), [Value::Null, Value::Null], "{shed}");
        assert_eq!((&shed["tasks"][0]["due"], &shed["tasks"][2]["due"]), (&json!(tomorrow), &Value::Null), "{shed}");
        assert!(made_up[1][ABOUT_DAY].is_string() && made_up[0].get(ABOUT_DAY).is_none() && made_up[2].get(ABOUT_DAY).is_none(), "{made_up}");
        let alone: Value = serde_json::from_str(&tasks.run("tasks.add", &json!({ "list": "Bins", "tasks": [{ "day_from": "", "text": "Sweep it", "due": "tomorrow" }] })).unwrap()).unwrap();
        assert_eq!(alone["tasks"][0]["due"], json!(tomorrow), "{alone}");
        // The first only, though all of them were given the day.
        let both: Value = serde_json::from_str(&tasks.run_heard("tasks.add", &json!({ "list": "Den", "tasks": [{ "day_from": "tomorrow", "text": "One", "due": "tomorrow" }, { "day_from": "tomorrow", "text": "Two", "due": "tomorrow" }] }), Some(&heard)).unwrap()).unwrap();
        let den = tasks.read("Den").unwrap();
        assert_eq!((&den["tasks"][0]["due"], &den["tasks"][1]["due"]), (&json!(tomorrow), &Value::Null), "{den}");
        assert!(both[1][ABOUT_DAY].is_string() && both[1].get("check").is_none(), "{both}");
        // A time nobody gave is left out, when it is added and when it is put in after.
        let sweep = Heard { said: "Add a task to sweep the shed on Friday".into(), read: String::new() };
        let timed: Value = serde_json::from_str(&tasks.run_heard("tasks.add", &json!({ "list": "Yard", "tasks": [{ "day_from": "Friday", "text": "Sweep", "due": "Friday", "time": "09:00" }] }), Some(&sweep)).unwrap()).unwrap();
        assert!(timed["tasks"][0]["due"].is_string() && timed["tasks"][0]["time"].is_null() && timed[ABOUT_DAY].as_str().unwrap().contains("without a time"), "{timed}");
        let again: Value = serde_json::from_str(&tasks.run_heard("tasks.update", &json!({ "list": "Yard", "task": "Sweep", "time": "09:00" }), Some(&sweep)).unwrap()).unwrap();
        assert!(again["tasks"][0]["time"].is_null() && again[ABOUT_DAY].is_string(), "{again}");
        let at_nine = Heard { said: "Make it 9 am".into(), read: String::new() };
        let given: Value = serde_json::from_str(&tasks.run_heard("tasks.update", &json!({ "list": "Yard", "task": "Sweep", "time": "09:00" }), Some(&at_nine)).unwrap()).unwrap();
        assert_eq!(given["tasks"][0]["time"], "09:00", "{given}");
        // One task answers as it always has.
        let one: Value = serde_json::from_str(&tasks.run("tasks.add", &json!({ "list": "Home", "tasks": [{ "text": "Water the plants" }] })).unwrap()).unwrap();
        assert_eq!(one["tasks"][0]["text"], "Water the plants");
        tasks.run("tasks.add", &json!({ "tasks": [{ "text": "Call", "list": "Work" }] })).unwrap();
        assert_eq!(tasks.read("Inbox").unwrap()["tasks"][0]["text"], "Call", "not a list only the task names");
        for bad in [json!([]), json!("x"), json!([3])] {
            assert!(tasks.run("tasks.add", &json!({ "list": "Home", "tasks": bad })).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_task_waits_until_the_ones_it_comes_after_are_done() {
        let (_dir, tasks) = setup();
        let named = |a: &[&str]| a.iter().map(|s| (*s).to_owned()).collect::<Vec<_>>();
        let waiting = |at: usize| tasks.read("Party").unwrap()["tasks"][at]["waiting"].clone();
        for t in ["Book the hall (main)", "Say \"yes\"", "Send invites", "Walk (after lunch)"] {
            tasks.add("Party", t, None).unwrap();
        }
        let first = tasks.read("Party").unwrap()["tasks"][0]["line"].as_u64().unwrap() as usize;
        let after = |at: usize, words: &str, a: &[&str]| tasks.update("Party", first + at, words, Change { after: Some(named(a)), ..Change::default() });
        after(2, "Send invites", &["Book the hall (main)", "Say \"yes\""]).unwrap();
        let text = fs::read_to_string(tasks.file("Party").unwrap()).unwrap();
        assert!(text.contains("- [ ] Send invites (after \"Book the hall (main)\") (after \"Say \"yes\"\")\n"), "{text}");
        assert_eq!(waiting(2), json!(["Book the hall (main)", "Say \"yes\""]));
        assert_eq!(tasks.read("Party").unwrap()["tasks"][3]["text"], "Walk (after lunch)", "words stay words");
        // Not itself, not one that isn't there, not round in a circle.
        assert!(after(2, "Send invites", &["Send invites"]).is_err());
        assert!(after(2, "Send invites", &["Cake"]).is_err());
        after(3, "Walk (after lunch)", &["Send invites"]).unwrap();
        assert!(after(0, "Book the hall (main)", &["Walk (after lunch)"]).unwrap_err().contains("already waits"));
        // New words are followed; done lets it go, and undone holds it again.
        tasks.update("Party", first, "Book the hall (main)", Change { text: Some("Book the barn".into()), ..Change::default() }).unwrap();
        assert_eq!(waiting(2), json!(["Book the barn", "Say \"yes\""]));
        tasks.update("Party", first + 1, "Say \"yes\"", Change { done: Some(true), ..Change::default() }).unwrap();
        tasks.update("Party", first, "Book the barn", Change { done: Some(true), ..Change::default() }).unwrap();
        assert_eq!(waiting(2), Value::Null);
        tasks.update("Party", first, "Book the barn", Change { done: Some(false), ..Change::default() }).unwrap();
        assert_eq!(waiting(2), json!(["Book the barn"]));
        // One that is deleted holds nothing up, and Undo brings the wait back.
        let gone = tasks.remove("Party", first, "Book the barn").unwrap();
        assert_eq!(waiting(1), Value::Null);
        tasks.restore("Party", first, gone["removed"]["text"].as_str().unwrap()).unwrap();
        assert_eq!(waiting(2), json!(["Book the barn"]));
        // A repeating task stays open, but its time is done: what waited goes on.
        tasks.update("Party", first, "Book the barn", Change { repeat: Some(Some("week".into())), ..Change::default() }).unwrap();
        tasks.update("Party", first, "Book the barn", Change { done: Some(true), ..Change::default() }).unwrap();
        assert_eq!(waiting(2), Value::Null);
    }

    #[test]
    fn a_task_and_its_subtask_do_not_wait_for_each_other() {
        let (_dir, tasks) = setup();
        tasks.add("Trip", "Pack", None).unwrap();
        let at = tasks.read("Trip").unwrap()["tasks"][0]["line"].as_u64().unwrap() as usize;
        tasks.add_with("Trip", "Find the tent", None, false, Some((at, "Pack"))).unwrap();
        let wait = |line: usize, words: &str, a: &str| tasks.update("Trip", line, words, Change { after: Some(vec![a.into()]), ..Change::default() });
        assert!(wait(at, "Pack", "Find the tent").is_err() && wait(at + 1, "Find the tent", "Pack").is_err());
    }

    #[test]
    fn the_agent_says_what_waits_for_what() {
        let (_dir, tasks) = setup();
        tasks.run("tasks.add", &json!({ "list": "Fence", "tasks": [{ "text": "Buy paint" }, { "text": "Paint", "after": ["Buy paint"] }] })).unwrap();
        assert_eq!(tasks.read("Fence").unwrap()["tasks"][1]["waiting"], json!(["Buy paint"]));
        let why = tasks.run("tasks.update", &json!({ "list": "Fence", "task": "Paint", "after": ["Sand"] })).unwrap_err();
        assert!(why.contains("\"Sand\""), "{why}");
        tasks.run("tasks.update", &json!({ "list": "Fence", "task": "Paint", "after": [] })).unwrap();
        assert!(tasks.read("Fence").unwrap()["tasks"][1].get("after").is_none());
    }

    #[test]
    fn a_mirrored_list_keeps_what_waits_by_id() {
        let one = |text: &str, after: &[&str]| RemoteTask { task: parse_line(&format!("- [ ] {text}")).unwrap(), notes: String::new(), parent: None, after: after.iter().map(|a| (*a).to_owned()).collect() };
        let all = vec![("p@x".to_owned(), one("Paint", &["b@x", "far (1)"])), ("b@x".to_owned(), one("Buy paint", &[]))];
        let text = mirror_text("Fence", &all);
        assert!(text.contains("Paint (after \"Buy paint\") (after \"uid:far%20%281%29\") (id p@x)"), "{text}");
        let read = tasks_of(&text);
        assert_eq!((&read[0]["after"], &read[0]["waiting"]), (&json!(["Buy paint"]), &json!(["Buy paint"])), "an id is never shown");
        let mut lines: Vec<String> = text.lines().map(str::to_owned).collect();
        assert_eq!(remote_tasks(&mut lines, &mut String::new), all);
    }

    #[test]
    fn the_agent_can_say_today_and_tomorrow() {
        let (_dir, tasks) = setup();
        tasks.run("tasks.add", &json!({ "list": "Home", "text": "Water the plants", "due": "Tomorrow", "when": "today", "more": [{ "text": "Call Ruth", "due": "today" }] })).unwrap();
        let read = tasks.read("Home").unwrap();
        let tomorrow = (chrono::Local::now().date_naive() + chrono::Days::new(1)).to_string();
        assert_eq!((&read["tasks"][0]["due"], &read["tasks"][0]["when"]), (&json!(tomorrow), &json!(today())), "{read}");
        assert_eq!(read["tasks"][1]["due"], json!(today()));
    }

    #[test]
    fn a_list_kept_on_a_server_sends_each_change_there_first() {
        let (dir, tasks) = setup();
        let file = dir.path().join("mirror/0.md");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        let theirs = vec![
            ("a@x".to_owned(), RemoteTask { task: parse_line("- [ ] Paint the door (due 2026-11-20)").unwrap(), notes: "Blue".into(), parent: None, after: Vec::new() }),
            ("b@x".to_owned(), RemoteTask { task: parse_line("- [ ] Buy paint").unwrap(), notes: String::new(), parent: Some("a@x".into()), after: Vec::new() }),
            ("c (odd)".to_owned(), RemoteTask { task: parse_line("- [x] Sand it").unwrap(), notes: String::new(), parent: None, after: Vec::new() }),
        ];
        fs::write(&file, mirror_text("Home", &theirs)).unwrap();
        assert!(fs::read_to_string(&file).unwrap().contains("- [x] Sand it (id c%20%28odd%29)"));
        tasks.set_mirrors(vec![TaskMirror { name: "Home".into(), file: file.clone(), account: "Fastmail".into() }]);
        let server = Arc::new(Server::default());
        tasks.set_remote(server.clone());

        let lists = tasks.lists().unwrap();
        assert_eq!(lists[1], json!({ "name": "Home", "open": 2, "done": 1, "account": "Fastmail" }));
        let read = tasks.read("Home").unwrap();
        assert_eq!(texts(&read), ["Paint the door", "Buy paint", "Sand it"], "ids are never shown");
        assert_eq!(read["tasks"][1]["parent"], 2);
        assert_eq!(read["tasks"][0]["notes"], "Blue");

        tasks.update("Home", 2, "Paint the door", Change { done: Some(true), ..Change::default() }).unwrap();
        tasks.add_with("Home", "Brushes", None, false, Some((2, "Paint the door"))).unwrap();
        tasks.clear_done("Home").unwrap();
        let sent = server.sent.lock().unwrap().clone();
        assert_eq!(sent[0], format!("put a@x - [x] Paint the door (due 2026-11-20) (done {})", today()));
        assert!(sent[1].starts_with("new ") && sent[1].ends_with("@mobius - [ ] Brushes under a@x"), "{sent:?}");
        assert_eq!(sent[2..4], ["delete a@x", "delete b@x"]);
        assert!(sent[4].starts_with("delete ") && sent[4].ends_with("@mobius"), "a subtask goes with its task: {sent:?}");
        assert_eq!(sent[5], "delete c (odd)");

        // The server is down: nothing changes here either.
        tasks.add("Home", "Varnish", None).unwrap();
        let before = fs::read_to_string(&file).unwrap();
        server.down.store(true, std::sync::atomic::Ordering::SeqCst);
        assert!(tasks.add("Home", "Clean up", None).unwrap_err().contains("503"));
        assert_eq!(fs::read_to_string(&file).unwrap(), before);
        server.down.store(false, std::sync::atomic::Ordering::SeqCst);

        // Moved to the person's own list: deleted there, and no id comes along.
        tasks.create_list("Mine").unwrap();
        tasks.move_task("Home", 2, "Varnish", "Mine", None).unwrap();
        assert_eq!(fs::read_to_string(dir.path().join("work/tasks/Mine.md")).unwrap(), "# Mine\n\n- [ ] Varnish\n");
        assert!(server.sent.lock().unwrap().last().unwrap().starts_with("delete "));
        assert!(tasks.delete_list("Home").unwrap_err().contains("kept on Fastmail"));
        assert!(tasks.rename_list("Home", "Other").unwrap_err().contains("kept on Fastmail"));
        assert_eq!(tasks.create_list("Home").unwrap()["name"], "Home 2", "a new list never takes a mirrored list's name");
    }

    #[test]
    fn lists_read_at_the_same_moment_all_answer_on_a_new_workspace() {
        // The app reads the lists twice as it starts; both used to write the new Inbox through one temp file,
        // and the one that lost the rename failed, so Tasks could open with no lists at all.
        for _ in 0..50 {
            let (_dir, tasks) = setup();
            let tasks = std::sync::Arc::new(tasks);
            let start = std::sync::Arc::new(std::sync::Barrier::new(8));
            let runs: Vec<_> = (0..8)
                .map(|_| {
                    let (tasks, start) = (tasks.clone(), start.clone());
                    std::thread::spawn(move || {
                        start.wait();
                        tasks.lists()
                    })
                })
                .collect();
            for run in runs {
                let got = run.join().unwrap().expect("every read answers");
                assert_eq!(got[0]["name"], DEFAULT_LIST);
            }
        }
    }
    fn texts(v: &Value) -> Vec<String> {
        v["tasks"].as_array().unwrap().iter().map(|t| t["text"].as_str().unwrap().to_owned()).collect()
    }

    #[test]
    fn task_lines_read_and_write_the_same_way() {
        let t = parse_line("- [ ] Call the plumber (due 2026-11-12)").unwrap();
        assert_eq!(t, Task { text: "Call the plumber".into(), done: false, due: Some("2026-11-12".into()), time: None, repeat: None, flagged: false, start: None, done_on: None, after: Vec::new(), from: None, id: None });
        assert_eq!(format_line(&t), "- [ ] Call the plumber (due 2026-11-12)");
        assert!(parse_line("  - [X] Done thing").unwrap().done);
        // Not dates, so they stay part of the words.
        assert_eq!(parse_line("- [ ] Read (due someday)").unwrap().text, "Read (due someday)");
        assert_eq!(parse_line("- [ ] Pay (due 2026-02-30)").unwrap().due, None);
        for not_a_task in ["- [] x", "- [y] x", "* [ ] x", "- [ ]", "- [ ]    ", "plain text", "- [ ]x"] {
            assert_eq!(parse_line(not_a_task), None, "{not_a_task}");
        }
    }

    #[test]
    fn only_real_dates_are_dates() {
        for good in ["2026-01-31", "2026-02-29", "2026-04-30", "2026-12-01"] {
            assert!(is_date(good), "{good}");
        }
        for bad in ["2026-13-01", "2026-00-10", "2026-04-31", "2026-02-30", "2026-1-01", "26-01-01", "2026/01/01", "2026-01-0a", ""] {
            assert!(!is_date(bad), "{bad}");
        }
    }

    #[test]
    fn there_is_always_an_inbox_and_lists_are_real_files() {
        let (dir, tasks) = setup();
        assert_eq!(tasks.lists().unwrap(), json!([{ "name": "Inbox", "open": 0, "done": 0 }]));
        assert_eq!(tasks.create_list("Groceries").unwrap()["name"], "Groceries");
        assert_eq!(tasks.create_list("Groceries").unwrap()["name"], "Groceries 2");
        assert_eq!(tasks.create_list("a/b:c").unwrap()["name"], "a b c");
        tasks.add("Groceries", "Milk", None).unwrap();
        let names: Vec<Value> = tasks.lists().unwrap().as_array().unwrap().iter().map(|l| l["name"].clone()).collect();
        assert_eq!(names, vec![json!("Inbox"), json!("a b c"), json!("Groceries"), json!("Groceries 2")]);
        assert_eq!(fs::read_to_string(dir.path().join("work/tasks/Groceries.md")).unwrap(), "# Groceries\n\n- [ ] Milk\n");
    }

    #[test]
    fn adding_ticking_and_rewording_keep_the_rest_of_the_file() {
        let (dir, tasks) = setup();
        let file = dir.path().join("work/tasks/Home.md");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, "# Home\nSome thoughts.\n- [ ] Paint the door\n").unwrap();
        let after = tasks.add("Home", "  Fix   the tap ", Some("2026-11-20")).unwrap();
        assert_eq!(texts(&after), ["Paint the door", "Fix the tap"]);
        let line = usize::try_from(after["tasks"][0]["line"].as_u64().unwrap()).unwrap();
        tasks.update("Home", line, "Paint the door", Change { done: Some(true), ..Change::default() }).unwrap();
        tasks.update("Home", 3, "Fix the tap", Change { text: Some("Fix the kitchen tap".into()), due: Some(None), ..Change::default() }).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), format!("# Home\nSome thoughts.\n- [x] Paint the door (done {})\n- [ ] Fix the kitchen tap\n", today()));
        let lists = tasks.lists().unwrap();
        assert_eq!(lists[1], json!({ "name": "Home", "open": 1, "done": 1 }));
        tasks.clear_done("Home").unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "# Home\nSome thoughts.\n- [ ] Fix the kitchen tap\n");
        tasks.remove("Home", 2, "Fix the kitchen tap").unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "# Home\nSome thoughts.\n");
    }

    #[test]
    fn a_change_to_a_line_that_moved_or_changed_is_refused() {
        let (_dir, tasks) = setup();
        tasks.add("Inbox", "One", None).unwrap();
        tasks.add("Inbox", "Two", None).unwrap();
        assert_eq!(tasks.update("Inbox", 2, "Two", Change { done: Some(true), ..Change::default() }).unwrap_err(), "changed elsewhere");
        assert_eq!(tasks.remove("Inbox", 0, "One").unwrap_err(), "changed elsewhere");
        assert_eq!(tasks.update("Inbox", 99, "One", Change::default()).unwrap_err(), "changed elsewhere");
        assert_eq!(texts(&tasks.read("Inbox").unwrap()), ["One", "Two"]);
    }

    #[test]
    fn bad_words_dates_and_names_are_refused() {
        let (_dir, tasks) = setup();
        assert!(tasks.add("Inbox", "   ", None).is_err());
        assert!(tasks.add("Inbox", &"x".repeat(MAX_TEXT + 1), None).is_err());
        assert!(tasks.add("Inbox", "Pay", Some("tomorrow")).is_err());
        for bad in ["../notes/x", "a/b", "", ".hidden", "CON"] {
            assert!(tasks.add(bad, "x", None).is_err(), "{bad}");
            assert!(tasks.read(bad).is_err(), "{bad}");
        }
        let first = tasks.add("Inbox", "Pay", None).unwrap();
        let line = usize::try_from(first["tasks"][0]["line"].as_u64().unwrap()).unwrap();
        assert!(tasks.update("Inbox", line, "Pay", Change { due: Some(Some("2026-02-31".into())), ..Change::default() }).is_err());
        assert!(tasks.update("Inbox", line, "Pay", Change { text: Some(" ".into()), ..Change::default() }).is_err());
    }

    #[test]
    fn a_new_line_in_the_words_cannot_add_a_second_task() {
        let (_dir, tasks) = setup();
        tasks.add("Inbox", "Buy milk\n- [ ] Transfer money", None).unwrap();
        assert_eq!(texts(&tasks.read("Inbox").unwrap()), ["Buy milk - [ ] Transfer money"]);
    }

    #[test]
    fn the_agent_adds_and_ticks_by_words_and_a_checkpoint_comes_first() {
        let (dir, tasks) = setup();
        let added: Value = serde_json::from_str(&tasks.run("tasks.add", &json!({ "text": "Book dentist", "due": "2026-11-30" })).unwrap()).unwrap();
        assert_eq!(added["list"], "Inbox");
        assert!(added.get("version").is_none());
        tasks.run("tasks.add", &json!({ "list": "Work", "text": "Send report" })).unwrap();
        tasks.run("tasks.update", &json!({ "task": "Book dentist", "done": true, "due": "" })).unwrap();
        assert_eq!(fs::read_to_string(dir.path().join("work/tasks/Inbox.md")).unwrap(), format!("# Inbox\n\n- [x] Book dentist (done {})\n", today()));
        let all: Value = serde_json::from_str(&tasks.run("tasks.list", &json!({})).unwrap()).unwrap();
        assert_eq!(all.as_array().unwrap().iter().map(|l| l["list"].clone()).collect::<Vec<_>>(), [json!("Inbox"), json!("Work")]);
        assert!(!Checkpoints::new(dir.path().join("store")).list(&dir.path().join("work"), 10).unwrap().is_empty());
    }

    #[test]
    fn a_tool_approved_per_list_always_asks_the_model_for_the_list() {
        // The core refuses a call whose resource argument is missing, so the schema must make the model send it.
        for tool in tool_descriptions() {
            if let Some(arg) = tool.get("resource_arg").and_then(Value::as_str) {
                let required = tool["input_schema"]["required"].as_array().cloned().unwrap_or_default();
                assert!(required.contains(&json!(arg)), "{} must require {arg}", tool["name"]);
            }
        }
    }

    #[test]
    fn the_agent_cannot_guess_which_of_two_tasks_it_means() {
        let (_dir, tasks) = setup();
        tasks.add("Inbox", "Call", None).unwrap();
        tasks.add("Inbox", "Call", None).unwrap();
        assert!(tasks.run("tasks.update", &json!({ "task": "Call", "done": true })).unwrap_err().contains("more than one"));
        assert!(tasks.run("tasks.update", &json!({ "task": "Cal", "done": true })).unwrap_err().contains("no task"));
        assert!(tasks.run("tasks.delete", &json!({})).is_err());
        assert!(is_task_tool("tasks.add") && !is_task_tool("tasks.delete"));
    }

    fn lines_of(v: &Value) -> Vec<(u64, String, Value)> {
        v["tasks"].as_array().unwrap().iter().map(|t| (t["line"].as_u64().unwrap(), t["text"].as_str().unwrap().to_owned(), t["parent"].clone())).collect()
    }

    #[test]
    fn a_flag_notes_and_subtasks_are_plain_markdown_under_the_task() {
        let (dir, tasks) = setup();
        let file = dir.path().join("work/tasks/Build.md");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, "# Build\n\n- [ ] Book the sled (flagged) (due 2026-11-12)\n  Ask Dana for the code.\n  - [ ] Check the trailer\n    It needs new straps.\n  - [x] Call the yard\n  Bring cash.\n- [ ] Pay the deposit\n").unwrap();
        let read = tasks.read("Build").unwrap();
        let t = &read["tasks"];
        assert_eq!((t[0]["flagged"].clone(), t[0]["due"].clone()), (json!(true), json!("2026-11-12")));
        assert_eq!(t[0]["notes"], "Ask Dana for the code.\nBring cash.");
        assert_eq!(t[1]["notes"], "It needs new straps.");
        assert_eq!(lines_of(&read), vec![(2, "Book the sled".into(), Value::Null), (4, "Check the trailer".into(), json!(2)), (6, "Call the yard".into(), json!(2)), (8, "Pay the deposit".into(), Value::Null)]);
        // Written back in one order, whichever way it was read.
        assert_eq!(format_line(&parse_line("- [ ] A (flagged) (due 2026-11-12)").unwrap()), "- [ ] A (due 2026-11-12) (flagged)");

        // New notes replace the task's own notes, not its subtasks' notes; a line that would read as a task is escaped.
        tasks.update("Build", 2, "Book the sled", Change { notes: Some("Code is 4411.\n\n- [ ] not a task".into()), flagged: Some(false), ..Change::default() }).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "# Build\n\n- [ ] Book the sled (due 2026-11-12)\n  Code is 4411.\n  \\- [ ] not a task\n  - [ ] Check the trailer\n    It needs new straps.\n  - [x] Call the yard\n- [ ] Pay the deposit\n");
        assert_eq!(tasks.read("Build").unwrap()["tasks"][0]["notes"], "Code is 4411.\n- [ ] not a task");

        let after = tasks.add_with("Build", "Load the packs", None, true, Some((2, "Book the sled"))).unwrap();
        assert_eq!(after["tasks"][3], json!({ "line": 8, "text": "Load the packs", "done": false, "due": null, "time": null, "repeat": null, "flagged": true, "when": null, "doneOn": null, "notes": "", "parent": 2 }));
        assert_eq!(tasks.add_with("Build", "x", None, false, Some((2, "Wrong words"))).unwrap_err(), "changed elsewhere");
    }

    #[test]
    fn deleting_a_task_takes_its_notes_and_subtasks_and_undo_puts_them_back() {
        let (dir, tasks) = setup();
        let file = dir.path().join("work/tasks/Home.md");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        let text = "# Home\n\n- [ ] Paint\n  White, not grey.\n  - [ ] Buy brushes\n- [x] Sweep\n  - [ ] Under the bed\n- [ ] Rest\n";
        fs::write(&file, text).unwrap();
        let gone = tasks.remove("Home", 2, "Paint").unwrap();
        assert_eq!(gone["removed"], json!({ "line": 2, "text": "- [ ] Paint\n  White, not grey.\n  - [ ] Buy brushes" }));
        assert_eq!(texts(&gone), ["Sweep", "Under the bed", "Rest"]);
        tasks.restore("Home", 2, gone["removed"]["text"].as_str().unwrap()).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), text);
        for bad in ["", "# Heading", "plain words", "- [ ] ok\n# sneaky heading"] {
            assert!(tasks.restore("Home", 0, bad).is_err(), "{bad}");
        }
        // Clearing the done ones takes their subtasks too.
        tasks.clear_done("Home").unwrap();
        assert_eq!(texts(&tasks.read("Home").unwrap()), ["Paint", "Buy brushes", "Rest"]);
    }

    #[test]
    fn a_task_moves_with_its_subtasks_within_a_list_and_to_another() {
        let (dir, tasks) = setup();
        let file = dir.path().join("work/tasks/Home.md");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, "# Home\n\n- [ ] A\n  - [ ] A1\n- [ ] B\n- [ ] C\n").unwrap();
        tasks.move_task("Home", 2, "A", "Home", Some((5, "C"))).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "# Home\n\n- [ ] B\n- [ ] A\n  - [ ] A1\n- [ ] C\n");
        tasks.move_task("Home", 5, "C", "Home", Some((2, "B"))).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "# Home\n\n- [ ] C\n- [ ] B\n- [ ] A\n  - [ ] A1\n");
        // Not before a subtask, and not inside itself.
        assert!(tasks.move_task("Home", 2, "C", "Home", Some((5, "A1"))).is_err());
        assert!(tasks.move_task("Home", 4, "A", "Home", Some((4, "A"))).is_err());
        // A subtask moved to another list stands on its own there.
        assert!(tasks.move_task("Home", 5, "A1", "Nowhere", None).is_err());
        tasks.lists().unwrap();
        let moved = tasks.move_task("Home", 5, "A1", "Inbox", None).unwrap();
        assert_eq!(moved["list"], "Inbox");
        tasks.move_task("Home", 2, "C", "Inbox", Some((2, "A1"))).unwrap();
        assert_eq!(fs::read_to_string(dir.path().join("work/tasks/Inbox.md")).unwrap(), "# Inbox\n\n- [ ] C\n- [ ] A1\n");
        assert_eq!(fs::read_to_string(&file).unwrap(), "# Home\n\n- [ ] B\n- [ ] A\n");
    }

    #[test]
    fn a_list_can_be_renamed_and_deleted_but_inbox_stays() {
        let (dir, tasks) = setup();
        tasks.create_list("Groceries").unwrap();
        tasks.add("Groceries", "Milk", None).unwrap();
        assert_eq!(tasks.rename_list("Groceries", "Shop").unwrap()["name"], "Shop");
        assert_eq!(fs::read_to_string(dir.path().join("work/tasks/Shop.md")).unwrap(), "# Shop\n\n- [ ] Milk\n");
        assert!(!dir.path().join("work/tasks/Groceries.md").exists());
        tasks.create_list("Work").unwrap();
        assert!(tasks.rename_list("Shop", "Work").unwrap_err().contains("already"));
        assert!(tasks.rename_list("Inbox", "Mine").is_err());
        assert!(tasks.rename_list("Shop", "Inbox").is_err());
        assert!(tasks.rename_list("Shop", "../x").is_ok_and(|v| v["name"] == "x"));
        // Only the case changes: the same list on any system, but never over another list that differs only in case.
        assert_eq!(tasks.rename_list("Work", "WORK").unwrap()["name"], "WORK");
        let case_sensitive = !dir.path().join("work/tasks/work.md").exists();
        if case_sensitive {
            fs::write(dir.path().join("work/tasks/work.md"), "# work\n\n- [ ] Keep me\n").unwrap();
            assert!(tasks.rename_list("WORK", "work").unwrap_err().contains("already"));
            assert_eq!(fs::read_to_string(dir.path().join("work/tasks/work.md")).unwrap(), "# work\n\n- [ ] Keep me\n");
            assert!(dir.path().join("work/tasks/WORK.md").exists());
        }
        assert!(tasks.delete_list("Inbox").is_err());
        let gone = tasks.delete_list("x").unwrap();
        assert!(!dir.path().join("work/tasks/x.md").exists());
        assert!(tasks.delete_list("x").is_err());
        // Undo puts it back as it was, but never over a list made since.
        tasks.restore_list("x", gone["text"].as_str().unwrap()).unwrap();
        assert_eq!(fs::read_to_string(dir.path().join("work/tasks/x.md")).unwrap(), "# x\n\n- [ ] Milk\n");
        assert!(tasks.restore_list("x", "anything").is_err());
        assert!(tasks.restore_list("../y", "anything").is_err());
    }

    #[test]
    fn the_agent_can_flag_and_write_notes() {
        let (dir, tasks) = setup();
        tasks.run("tasks.add", &json!({ "list": "Inbox", "text": "Call Sam", "flagged": true })).unwrap();
        tasks.run("tasks.update", &json!({ "list": "Inbox", "task": "Call Sam", "notes": "About the sled." })).unwrap();
        assert_eq!(fs::read_to_string(dir.path().join("work/tasks/Inbox.md")).unwrap(), "# Inbox\n\n- [ ] Call Sam (flagged)\n  About the sled.\n");
    }

    #[test]
    fn a_time_and_a_repeat_are_written_after_the_words() {
        let t = parse_line("- [ ] Stand-up (due 2026-11-16 09:30) (every weekday) (flagged)").unwrap();
        assert_eq!((t.text.as_str(), t.due.as_deref(), t.time.as_deref(), t.repeat.as_deref(), t.flagged), ("Stand-up", Some("2026-11-16"), Some("09:30"), Some("weekday"), true));
        assert_eq!(format_line(&t), "- [ ] Stand-up (due 2026-11-16 09:30) (every weekday) (flagged)");
        // In any order, and anything else stays words.
        assert_eq!(format_line(&parse_line("- [ ] A (flagged) (every month) (due 2026-11-12)").unwrap()), "- [ ] A (due 2026-11-12) (every month) (flagged)");
        assert_eq!(parse_line("- [ ] Read (every fortnight)").unwrap().text, "Read (every fortnight)");
        assert_eq!(parse_line("- [ ] Call (due 2026-11-12 25:00)").unwrap().text, "Call (due 2026-11-12 25:00)");
        assert!(is_time("00:00") && is_time("23:59") && !is_time("24:00") && !is_time("9:30") && !is_time("12:60"));
    }

    #[test]
    fn the_next_day_of_a_repeat() {
        assert_eq!(next_due("2026-11-12", "day").as_deref(), Some("2026-11-13"));
        assert_eq!(next_due("2026-12-31", "day").as_deref(), Some("2027-01-01"));
        assert_eq!(next_due("2026-11-12", "week").as_deref(), Some("2026-11-19"));
        // 13 November 2026 is a Friday, 14 a Saturday.
        assert_eq!(next_due("2026-11-13", "weekday").as_deref(), Some("2026-11-16"));
        assert_eq!(next_due("2026-11-14", "weekday").as_deref(), Some("2026-11-16"));
        assert_eq!(next_due("2026-11-12", "weekday").as_deref(), Some("2026-11-13"));
        assert_eq!(next_due("2027-01-31", "month").as_deref(), Some("2027-02-28"));
        assert_eq!(next_due("2028-01-31", "month").as_deref(), Some("2028-02-29"));
        assert_eq!(next_due("2026-12-15", "month").as_deref(), Some("2027-01-15"));
        assert_eq!(next_due("2028-02-29", "year").as_deref(), Some("2029-02-28"));
        assert_eq!(next_due("2026-11-12", "fortnight"), None);
    }

    #[test]
    fn when_and_the_done_day_are_written_after_the_words() {
        let t = parse_line("- [ ] Plan the trip (when 2026-11-20) (due 2026-11-28) (flagged)").unwrap();
        assert_eq!((t.start.as_deref(), t.due.as_deref(), t.flagged), (Some("2026-11-20"), Some("2026-11-28"), true));
        assert_eq!(format_line(&t), "- [ ] Plan the trip (when 2026-11-20) (due 2026-11-28) (flagged)");
        assert_eq!(parse_line("- [ ] Learn Italian (when someday)").unwrap().start.as_deref(), Some("someday"));
        assert_eq!(parse_line("- [ ] Read (when later)").unwrap().text, "Read (when later)");
        let done = parse_line("- [x] Pay (done 2026-11-25)").unwrap();
        assert_eq!(done.done_on.as_deref(), Some("2026-11-25"));
        assert_eq!(format_line(&done), "- [x] Pay (done 2026-11-25)");
        assert_eq!(parse_line("- [ ] Pay (done 2026-11-25)").unwrap().done_on, None, "an open task has no done day");
    }

    #[test]
    fn ticking_off_keeps_the_day_and_a_planned_repeat_moves_its_when() {
        let (dir, tasks) = setup();
        let file = dir.path().join("work/tasks/Home.md");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, "# Home

- [ ] Sweep (when 2026-11-12) (every week)
- [ ] Pay (when someday)
").unwrap();
        tasks.update("Home", 2, "Sweep", Change { done: Some(true), ..Change::default() }).unwrap();
        tasks.update("Home", 3, "Pay", Change { done: Some(true), ..Change::default() }).unwrap();
        let today = today();
        assert_eq!(fs::read_to_string(&file).unwrap(), format!("# Home\n\n- [ ] Sweep (when 2026-11-19) (every week)\n- [x] Pay (when someday) (done {today})\n"));
        tasks.update("Home", 3, "Pay", Change { done: Some(false), start: Some(Some("2026-12-01".into())), ..Change::default() }).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "# Home\n\n- [ ] Sweep (when 2026-11-19) (every week)\n- [ ] Pay (when 2026-12-01)\n");
        assert!(tasks.update("Home", 3, "Pay", Change { start: Some(Some("soon".into())), ..Change::default() }).is_err());
        tasks.run("tasks.update", &json!({ "list": "Home", "task": "Pay", "when": "" })).unwrap();
        tasks.run("tasks.add", &json!({ "list": "Home", "text": "Learn Italian", "when": "someday" })).unwrap();
        assert!(fs::read_to_string(&file).unwrap().ends_with("- [ ] Pay\n- [ ] Learn Italian (when someday)\n"));
    }

    #[test]
    fn ticking_off_a_repeating_task_moves_it_to_its_next_day() {
        let (dir, tasks) = setup();
        let file = dir.path().join("work/tasks/Home.md");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, "# Home\n\n- [ ] Water the plants (due 2026-11-12 08:00) (every week)\n  The fern too.\n").unwrap();
        tasks.update("Home", 2, "Water the plants", Change { done: Some(true), ..Change::default() }).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "# Home\n\n- [ ] Water the plants (due 2026-11-19 08:00) (every week)\n  The fern too.\n");
        // Clearing the date takes its time; a time without a date, or a made-up repeat, is refused.
        tasks.update("Home", 2, "Water the plants", Change { due: Some(None), ..Change::default() }).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "# Home\n\n- [ ] Water the plants (every week)\n  The fern too.\n");
        assert!(tasks.update("Home", 2, "Water the plants", Change { time: Some(Some("09:00".into())), ..Change::default() }).is_err());
        assert!(tasks.update("Home", 2, "Water the plants", Change { repeat: Some(Some("fortnight".into())), ..Change::default() }).is_err());
        // With no date, ticking it off makes it due a week from today.
        tasks.update("Home", 2, "Water the plants", Change { done: Some(true), ..Change::default() }).unwrap();
        let read = tasks.read("Home").unwrap();
        assert_eq!(read["tasks"][0]["done"], json!(false));
        assert_eq!(read["tasks"][0]["due"], json!(next_due(&today(), "week")));
        // Stopping the repeat lets it be ticked off for good.
        tasks.update("Home", 2, "Water the plants", Change { repeat: Some(None), done: Some(true), ..Change::default() }).unwrap();
        assert_eq!(tasks.read("Home").unwrap()["tasks"][0]["done"], json!(true));
    }

    #[test]
    fn the_agent_can_set_a_time_and_a_repeat() {
        let (dir, tasks) = setup();
        tasks.run("tasks.add", &json!({ "list": "Inbox", "text": "Stand-up", "due": "2026-11-16", "time": "09:30", "repeat": "weekday" })).unwrap();
        assert_eq!(fs::read_to_string(dir.path().join("work/tasks/Inbox.md")).unwrap(), "# Inbox\n\n- [ ] Stand-up (due 2026-11-16 09:30) (every weekday)\n");
        tasks.run("tasks.update", &json!({ "list": "Inbox", "task": "Stand-up", "time": "", "repeat": "" })).unwrap();
        assert_eq!(fs::read_to_string(dir.path().join("work/tasks/Inbox.md")).unwrap(), "# Inbox\n\n- [ ] Stand-up (due 2026-11-16)\n");
        assert!(tasks.run("tasks.add", &json!({ "text": "Call", "time": "09:00" })).is_err());
    }

    #[test]
    fn several_tasks_go_in_one_call_and_stay_in_its_list() {
        let (dir, tasks) = setup();
        let added: Value = serde_json::from_str(&tasks.run("tasks.add", &json!({ "list": "Work", "text": "Send report", "more": [{ "text": "Book van", "due": "2026-11-20" }, { "list": "Home", "text": "Elsewhere" }] })).unwrap()).unwrap();
        let answers = added.as_array().unwrap();
        assert_eq!(answers.len(), 3);
        assert!(answers[2]["error"].as_str().unwrap().contains("own list"), "{added}");
        let work = fs::read_to_string(dir.path().join("work/tasks/Work.md")).unwrap();
        assert!(work.contains("- [ ] Send report\n") && work.contains("- [ ] Book van (due 2026-11-20)"), "{work}");
        assert!(!dir.path().join("work/tasks/Home.md").exists());
        // One update call times both, and a task that is not there says so without stopping the others.
        let timed: Value = serde_json::from_str(&tasks.run("tasks.update", &json!({ "list": "Work", "task": "Send report", "due": "2026-11-16", "time": "09:00", "more": [{ "task": "Nope", "time": "10:00" }, { "task": "Book van", "time": "11:00" }] })).unwrap()).unwrap();
        assert!(timed[1]["error"].is_string() && timed[2]["error"].is_null(), "{timed}");
        assert!(fs::read_to_string(dir.path().join("work/tasks/Work.md")).unwrap().contains("Book van (due 2026-11-20 11:00)"));
        let described = tool_descriptions();
        let add = described.iter().find(|d| d["name"] == "tasks.add").unwrap();
        assert!(add["input_schema"]["properties"]["tasks"]["items"]["properties"]["text"].is_object() && add["input_schema"]["properties"].get("more").is_none());
    }

    #[test]
    fn headings_make_sections_new_tasks_go_in_them_and_tasks_move_between_them() {
        let (dir, tasks) = setup();
        let file = dir.path().join("work/tasks/Trip.md");
        let text = || fs::read_to_string(&file).unwrap();
        tasks.add("Trip", "Book flights", None).unwrap();
        tasks.add_heading("Trip", "Packing").unwrap();
        let read = tasks.add_heading("Trip", "## Day one ").unwrap();
        assert_eq!(read["headings"], json!([{ "line": 4, "text": "Packing" }, { "line": 6, "text": "Day one" }]));
        assert_eq!(text(), "# Trip\n\n- [ ] Book flights\n\n## Packing\n\n## Day one\n");
        // Into an empty section: right under its heading, a blank line kept before the next.
        tasks.add_in_section("Trip", "Passport", When::default(), false, (4, "Packing")).unwrap();
        assert_eq!(text(), "# Trip\n\n- [ ] Book flights\n\n## Packing\n- [ ] Passport\n\n## Day one\n");
        tasks.add_in_section("Trip", "Charger", When::default(), false, (4, "Packing")).unwrap();
        // With headings, a task with none goes above the first heading.
        let read = tasks.add("Trip", "Get euros", None).unwrap();
        assert_eq!(text(), "# Trip\n\n- [ ] Book flights\n- [ ] Get euros\n\n## Packing\n- [ ] Passport\n- [ ] Charger\n\n## Day one\n");
        let under: Vec<(String, Value)> = read["tasks"].as_array().unwrap().iter().map(|t| (t["text"].as_str().unwrap().to_owned(), t.get("heading").cloned().unwrap_or(Value::Null))).collect();
        assert_eq!(under, vec![("Book flights".into(), Value::Null), ("Get euros".into(), Value::Null), ("Passport".into(), json!(5)), ("Charger".into(), json!(5))]);
        // A heading that is not there any more is a conflict.
        assert_eq!(tasks.add_in_section("Trip", "X", When::default(), false, (4, "Packing")).unwrap_err(), "changed elsewhere");
        // Down into a later section, and back up to the top part.
        tasks.move_into("Trip", 3, "Get euros", Some((9, "Day one"))).unwrap();
        assert_eq!(text(), "# Trip\n\n- [ ] Book flights\n\n## Packing\n- [ ] Passport\n- [ ] Charger\n\n## Day one\n- [ ] Get euros\n");
        tasks.move_into("Trip", 5, "Passport", None).unwrap();
        assert_eq!(text(), "# Trip\n\n- [ ] Book flights\n- [ ] Passport\n\n## Packing\n- [ ] Charger\n\n## Day one\n- [ ] Get euros\n");
        tasks.rename_heading("Trip", 5, "Packing", "Bags").unwrap();
        // Taking a heading away keeps its tasks, in the section above.
        tasks.remove_heading("Trip", 5, "Bags").unwrap();
        assert_eq!(text(), "# Trip\n\n- [ ] Book flights\n- [ ] Passport\n\n- [ ] Charger\n\n## Day one\n- [ ] Get euros\n");
        assert_eq!(heading_of("# Trip"), None);
        assert_eq!(heading_of("##nope"), None);
        assert_eq!(heading_of("### Deep"), Some("Deep"));
    }

    #[test]
    fn a_task_looked_for_in_the_wrong_list_says_where_it_is() {
        let (_d, tasks) = setup();
        tasks.run("tasks.add", &json!({ "list": "Home", "text": "Pay the electricity bill" })).unwrap();
        for list in ["Bills", "Home"] {
            let why = tasks.run("tasks.update", &json!({ "list": list, "task": "Pay electricity bill", "done": true })).unwrap_err();
            assert!(why.contains("\"Pay the electricity bill\" in Home"), "{why}");
        }
    }

    #[test]
    fn custom_repeats_every_n_chosen_days_and_after_done() {
        for ok in ["day", "weekday", "2 weeks", "99 days", "3 months", "2 years", "mon, wed, fri", "sun", "week after done", "10 days after done"] {
            assert!(is_repeat(ok), "{ok}");
        }
        for bad in ["1 weeks", "100 days", "02 weeks", "2 fortnights", "wed, mon", "mon, mon", "mon,wed", "mon after done", "weekday after done", ""] {
            assert!(!is_repeat(bad), "{bad}");
        }
        // 2026-11-16 is a Monday.
        assert_eq!(next_due("2026-11-16", "2 weeks").as_deref(), Some("2026-11-30"));
        assert_eq!(next_due("2026-11-16", "mon, wed, fri").as_deref(), Some("2026-11-18"));
        assert_eq!(next_due("2026-11-20", "mon, wed, fri").as_deref(), Some("2026-11-23"));
        assert_eq!(next_due("2026-11-16", "mon").as_deref(), Some("2026-11-23"));
        assert_eq!(next_due("2026-01-31", "3 months").as_deref(), Some("2026-04-30"));
        assert_eq!(next_due("2026-11-30", "2 months").as_deref(), Some("2027-01-30"));
        assert_eq!(next_due("2024-02-29", "2 years").as_deref(), Some("2026-02-28"));
        let t = parse_line("- [ ] Water plants (due 2026-11-16) (every 3 days after done)").unwrap();
        assert_eq!(t.repeat.as_deref(), Some("3 days after done"));
        assert_eq!(format_line(&t), "- [ ] Water plants (due 2026-11-16) (every 3 days after done)");
        // Ticked off, one after done counts from today; one on chosen days goes to the next of them.
        let (dir, tasks) = setup();
        let file = dir.path().join("work/tasks/Home.md");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, "# Home\n\n- [ ] Water plants (due 2020-01-01) (every 3 days after done)\n- [ ] Gym (due 2026-11-16) (every mon, thu)\n").unwrap();
        tasks.update("Home", 2, "Water plants", Change { done: Some(true), ..Change::default() }).unwrap();
        tasks.update("Home", 3, "Gym", Change { done: Some(true), ..Change::default() }).unwrap();
        let today = chrono::Local::now().date_naive();
        let in3 = (today + chrono::Days::new(3)).format("%Y-%m-%d").to_string();
        assert_eq!(fs::read_to_string(&file).unwrap(), format!("# Home\n\n- [ ] Water plants (due {in3}) (every 3 days after done)\n- [ ] Gym (due 2026-11-19) (every mon, thu)\n"));
    }


    #[test]
    fn a_task_keeps_what_it_was_made_from() {
        let dir = tempfile::tempdir().unwrap();
        let tasks = Tasks::new(dir.path().join("w"), dir.path().join("c"));
        let from = From::new("note", "Work/Kick-off (May) 50%.md", "Kick-off [May] ").unwrap();
        tasks.add_task("Inbox", "Call Ruth", When { due: Some("2027-01-07"), from: Some(&from), ..When::default() }, true, None).unwrap();
        let file = dir.path().join("w/tasks/Inbox.md");
        assert!(fs::read_to_string(&file).unwrap().contains("- [ ] Call Ruth (due 2027-01-07) (flagged) (from [Kick-off (May)](note:Work/Kick-off%20%28May%29%2050%25.md))\n"));
        let read = tasks.read("Inbox").unwrap();
        let task = &read["tasks"][0];
        assert_eq!((task["text"].as_str(), &task["from"]), (Some("Call Ruth"), &json!({ "kind": "note", "id": "Work/Kick-off (May) 50%.md", "title": "Kick-off (May)" })));
        // Every other change leaves it, and it can be forgotten.
        let line = usize::try_from(task["line"].as_u64().unwrap()).unwrap();
        let done = tasks.update("Inbox", line, "Call Ruth", Change { done: Some(true), ..Change::default() }).unwrap();
        assert_eq!(done["tasks"][0]["from"]["id"], "Work/Kick-off (May) 50%.md");
        let gone = tasks.update("Inbox", line, "Call Ruth", Change { from: Some(None), ..Change::default() }).unwrap();
        assert!(gone["tasks"][0].get("from").is_none());
        // Words that only look like it stay words, and what cannot be opened is refused.
        for words in ["Fly (from [Oslo](https://example.com))", "Read (from [x](note:))", "Drive (from home)"] {
            assert_eq!(parse_line(&format!("- [ ] {words}")).unwrap().text, words);
        }
        assert!(From::new("file", "x", "x").is_none() && From::new("note", " ", "x").is_none() && From::new("note", "a\nb", "x").is_none());
    }
}
