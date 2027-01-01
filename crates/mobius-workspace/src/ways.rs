//! Try it both ways (docs/design/both-ways.md): a second copy of what a space holds, to change without touching the
//! real files. A copy lives beside the workspace (`<data>/ways/<id>`), so it is never in Files, search or sync:
//!
//! - `now/` is a small workspace of its own, with the same paths, holding the files as they are this way;
//! - `base/` holds them as they were when copied, so that keeping a way brings only what it changed and leaves what
//!   was edited in the real files meanwhile.
//!
//! What is copied is a *thing*, named by its workspace path: a page (a document, a note, a deck, a design or a
//! whiteboard) with its comments and its files folder (`docs/Work/Plan.md`, `boards/Work/Ideas.json`), a whole workbook
//! (`sheets/Budget`) or a task list (`tasks/Build.md`).
//!
//! Events are not copied: a way keeps only the ones it changed (calendar_over.rs), in `calendar/` under both folders.
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use similar::{Algorithm, DiffOp};

use crate::calendar::{Calendar, over};
use crate::notes::{Notes, deck_title, files_folder_name, is_locked, title_of};
use crate::sheets::Sheets;
use crate::tasks::Tasks;

#[path = "ways_json.rs"]
mod ways_json;
use ways_json::{join_json, join_tasks, json_difference, tasks_difference};

type Res<T> = Result<T, String>;

/// Said where a way's own files are asked for and it has none by that name.
const GONE: &str = "That way is not there any more.";
const MAX_FACTS: usize = 6;
const MAX_ROWS: usize = 60;
const MAX_DRAFTS: usize = 10;
/// Tried at once beside the real one: with it, as many as can be told apart side by side.
const MAX_OPEN: usize = 2;
/// The most of a changed line shown beside the other way's.
const MAX_PHRASE: usize = 60;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum State {
    /// Being tried: the person can switch to it, change it and keep it.
    Open,
    /// It was kept. The copy now holds what was there before, under the other way's name, so it can be put back.
    Kept,
    /// Not kept, and left as it was in case the person wants it after all.
    Aside,
}

/// One line that says how the two ways differ, as Mobius worked it out ("Cost": "€4,200" and "€3,650").
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Fact {
    pub name: String,
    pub planned: String,
    pub this: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Way {
    pub id: String,
    /// The space (project) whose things it holds.
    pub space: String,
    /// What the way is called ("In March"), and what the real one is called beside it ("As planned").
    pub name: String,
    pub other: String,
    pub state: State,
    pub made_ms: u64,
    pub things: BTreeSet<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub facts: Vec<Fact>,
    /// Emails Mobius wrote for this way (`mail.draft`'s own fields): put in Drafts when it is kept, never before.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub drafts: Vec<Value>,
}

/// The longest name that fits on the switch.
pub const MAX_NAME: usize = 24;
const NAME_IT: &str = "Give the way a name of one to three words, such as In March.";

fn way_name(text: &str) -> Option<String> {
    Some(text.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|t| !t.is_empty() && t.chars().count() <= MAX_NAME)
}

/// What the person chose before a way is kept.
#[derive(Debug, Default)]
pub struct Choice {
    /// Things whose clashes keep the person's own edit.
    pub mine: Vec<String>,
    /// Events with guests in an online calendar that are to change: its server writes to the guests by itself.
    pub tell: Vec<String>,
    /// The person's own addresses, who is not a guest.
    pub me: Vec<String>,
}

pub struct Ways {
    dir: PathBuf,
    workspace: PathBuf,
    checkpoints: PathBuf,
    list: Mutex<Vec<Way>>,
}

/// One file of a thing: as it was when copied, as it is this way, and as it really is.
struct Three {
    path: String,
    base: Option<Vec<u8>>,
    now: Option<Vec<u8>>,
    real: Option<Vec<u8>>,
}

/// What a file becomes when the way is kept.
struct Joined {
    bytes: Option<Vec<u8>>,
    /// Edited in the real file too since the copy, somewhere else in it: both are kept.
    also: bool,
    /// Edited in the same place both ways: one has to be chosen.
    clash: bool,
}

fn safe(path: &str) -> bool {
    !path.is_empty() && !path.contains(['\\', ':']) && path.split('/').all(|p| !p.is_empty() && p != "." && p != "..")
}

/// The folders of the apps whose files can be tried another way so far, and what their pages end in.
pub const FOLDERS: [&str; 7] = ["docs", "notes", "sheets", "slides", "designs", "boards", "tasks"];

fn ending(app: &str) -> &'static str {
    if matches!(app, "designs" | "boards") { ".json" } else { ".md" }
}

/// The thing a workspace path belongs to, if it is one that can be tried both ways.
pub fn thing_of(path: &str) -> Option<String> {
    let path = path.trim_start_matches('/');
    if !safe(path) {
        return None;
    }
    let mut parts = path.split('/');
    let (app, folder, file) = (parts.next()?, parts.next()?, parts.next());
    if folder.starts_with('.') {
        return None;
    }
    match app {
        "sheets" => Some(format!("sheets/{folder}")),
        "tasks" => (file.is_none() && folder.len() > 3 && folder.ends_with(".md")).then(|| path.to_owned()),
        "docs" | "notes" | "slides" | "designs" | "boards" => {
            let (file, end) = (file?, ending(app));
            if file.ends_with(end) && !file.starts_with('.') && path.split('/').count() == 3 {
                return Some(path.to_owned());
            }
            file.strip_suffix(" files").map(|stem| format!("{app}/{folder}/{stem}{end}"))
        }
        _ => None,
    }
}

/// A workbook: a folder of sheets. Any other thing is a file, with what is beside it.
fn is_book(thing: &str) -> bool {
    thing.starts_with("sheets/")
}

/// A thing's comments file and files folder, for a page.
fn beside(thing: &str) -> Option<(String, String)> {
    let (app, _) = thing.split_once('/')?;
    if matches!(app, "sheets" | "tasks") {
        return None;
    }
    let (folder, file) = thing.rsplit_once('/')?;
    let stem = file.strip_suffix(ending(app))?;
    Some((format!("{folder}/.comments/{stem}.json"), format!("{folder}/{}", files_folder_name(stem))))
}

/// The files of a thing under `root`, by workspace path.
fn files_of(root: &Path, thing: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut folder = |at: String| {
        let mut stack = vec![at];
        while let Some(dir) = stack.pop() {
            for entry in fs::read_dir(root.join(&dir)).into_iter().flatten().flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                let Ok(kind) = entry.file_type() else { continue };
                if kind.is_file() && !name.ends_with(".mobius-tmp") {
                    out.push(format!("{dir}/{name}"));
                } else if kind.is_dir() && !name.starts_with('.') {
                    stack.push(format!("{dir}/{name}"));
                }
            }
        }
    };
    match beside(thing) {
        None if is_book(thing) => folder(thing.to_owned()),
        None => out.extend(root.join(thing).is_file().then(|| thing.to_owned())),
        Some((comments, files)) => {
            folder(files);
            out.extend([thing.to_owned(), comments].into_iter().filter(|p| root.join(p).is_file()));
        }
    }
    out.sort();
    out
}

/// A picture or another file in a page's files folder: brought along with a kept page, never merged.
fn is_attached(thing: &str, path: &str) -> bool {
    beside(thing).is_some_and(|(_, files)| path.starts_with(&format!("{files}/")))
}

fn put(root: &Path, path: &str, bytes: &[u8]) -> Res<()> {
    let to = root.join(path);
    fs::create_dir_all(to.parent().ok_or("that is not a file")?).map_err(|e| e.to_string())?;
    mobius_save::whole(&to, bytes).map_err(|e| e.to_string())
}

fn copy_all(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    let Ok(entries) = fs::read_dir(from) else { return Ok(()) };
    for entry in entries {
        let (entry, at) = entry.map(|e| (e.path(), to.join(e.file_name())))?;
        if entry.is_dir() {
            copy_all(&entry, &at)?;
        } else {
            // Written, not copied with its date, as in `hold`.
            mobius_save::whole(&at, fs::read(&entry)?)?;
        }
    }
    Ok(())
}

/// Lines with their breaks, the last one given a break too, so it can be told apart from others.
fn lines(text: &str) -> Vec<String> {
    text.split_inclusive('\n').map(|l| if l.ends_with('\n') { l.to_owned() } else { format!("{l}\n") }).collect()
}

/// For each line of `base`, the line of `other` it still is.
fn kept_lines(base: &[String], other: &[String]) -> Vec<Option<usize>> {
    let mut at = vec![None; base.len()];
    for op in similar::capture_diff_slices(Algorithm::Myers, base, other) {
        if let DiffOp::Equal { old_index, new_index, len } = op {
            for i in 0..len {
                at[old_index + i] = Some(new_index + i);
            }
        }
    }
    at
}

/// Two texts that came from one, joined line by line: what only one changed comes from that one. Where both changed
/// the same place, `this` (or `real`, when `mine`) is taken, and the number of such places is given.
pub fn join(base: &str, this: &str, real: &str, mine: bool) -> (String, usize) {
    let (b, t, r) = (lines(base), lines(this), lines(real));
    let (in_t, in_r) = (kept_lines(&b, &t), kept_lines(&b, &r));
    let (mut out, mut clashes) = (String::new(), 0);
    let (mut bi, mut ti, mut ri) = (0, 0, 0);
    let mut part = |b: &[String], t: &[String], r: &[String]| {
        let take = if t == b {
            r
        } else if r == b || t == r {
            t
        } else {
            clashes += 1;
            if mine { r } else { t }
        };
        out.extend(take.iter().map(String::as_str));
    };
    for i in 0..=b.len() {
        let (to, at) = if i == b.len() {
            ((t.len(), r.len()), None)
        } else if let (Some(x), Some(y)) = (in_t[i], in_r[i]) {
            ((x, y), Some(i))
        } else {
            continue;
        };
        part(&b[bi..i], &t[ti..to.0], &r[ri..to.1]);
        if let Some(i) = at {
            part(&b[i..=i], &t[to.0..=to.0], &r[to.1..=to.1]);
            (bi, ti, ri) = (i + 1, to.0 + 1, to.1 + 1);
        }
    }
    if !this.ends_with('\n') && !real.ends_with('\n') {
        out.pop();
    }
    (out, clashes)
}

impl Three {
    fn changed(&self) -> bool {
        self.now != self.base
    }

    /// Whether keeping the way would change the real file.
    fn differs(&self) -> bool {
        self.changed() && self.joined(false).bytes != self.real
    }

    /// The file with this way kept. `mine` takes the real one where both changed the same place.
    fn joined(&self, mine: bool) -> Joined {
        let plain = |bytes: &Option<Vec<u8>>| Joined { bytes: bytes.clone(), also: false, clash: false };
        if self.now == self.base {
            return plain(&self.real);
        }
        if self.real == self.base || self.real == self.now {
            return plain(&self.now);
        }
        let text = |bytes: &Option<Vec<u8>>| bytes.as_ref().and_then(|b| std::str::from_utf8(b).ok().map(str::to_owned));
        if let (Some(base), Some(now), Some(real)) = (text(&self.base), text(&self.now), text(&self.real)) {
            if self.path.ends_with(".json") && let Some((joined, clashes)) = join_json(&self.path, &base, &now, &real, mine) {
                return Joined { bytes: Some(joined.into_bytes()), also: true, clash: clashes > 0 };
            }
            if self.path.starts_with("tasks/") {
                let (joined, clashes) = join_tasks(&base, &now, &real, mine);
                return Joined { bytes: Some(joined.into_bytes()), also: true, clash: clashes > 0 };
            }
            let sheet = self.path.ends_with(".csv");
            // A row put in or taken out moves the formulas under it, so two such changes to a sheet are not joined;
            // a locked note is one sealed piece.
            let whole = if sheet { [&now, &real].iter().any(|t| lines(t).len() != lines(&base).len()) } else { !self.path.ends_with(".md") || is_locked(&now) || is_locked(&real) };
            if !whole {
                let (joined, clashes) = join(&base, &now, &real, mine);
                return Joined { bytes: Some(joined.into_bytes()), also: true, clash: clashes > 0 };
            }
        }
        // Gone from the workspace since: what this way holds comes back, unless the person chose theirs.
        Joined { bytes: if mine { self.real.clone() } else { self.now.clone() }, also: false, clash: true }
    }
}

/// A line of Markdown without its marks, on one line.
fn plain_words(line: &str) -> String {
    let line = line.trim().trim_start_matches(['#', '>', '-', '*', '+', '|', ' ']);
    line.replace("**", "").replace(['`', '|'], " ").split_whitespace().collect::<Vec<_>>().join(" ")
}

fn short(text: &str) -> String {
    if text.chars().count() <= MAX_PHRASE {
        return text.to_owned();
    }
    let cut: String = text.chars().take(MAX_PHRASE - 1).collect();
    format!("{}…", cut.rsplit_once(' ').map_or(cut.as_str(), |(head, _)| head))
}

/// How two texts differ: the words of the first difference each way (with the two before them, to know what they are
/// about), and how many places differ.
fn first_difference(one: &str, other: &str) -> Option<(String, String, usize)> {
    let words = |text: &str| -> Vec<String> { text.lines().filter(|l| !l.trim_start().starts_with("<!--")).map(plain_words).filter(|l| !l.is_empty()).collect() };
    let (a, b) = (words(one), words(other));
    let changes: Vec<DiffOp> = similar::capture_diff_slices(Algorithm::Myers, &a, &b).into_iter().filter(|op| !matches!(op, DiffOp::Equal { .. })).collect();
    let first = changes.first()?;
    let (a, b) = (a[first.old_range()].first().cloned().unwrap_or_default(), b[first.new_range()].first().cloned().unwrap_or_default());
    let (x, y): (Vec<&str>, Vec<&str>) = (a.split(' ').collect(), b.split(' ').collect());
    let same = x.iter().zip(&y).take_while(|(p, q)| p == q).count();
    let end = x[same..].iter().rev().zip(y[same..].iter().rev()).take_while(|(p, q)| p == q).count();
    let from = same.saturating_sub(2);
    let cut = |w: &[&str]| short(&w[from.min(w.len())..w.len() - end.min(w.len())].join(" "));
    let (one, other) = if a.is_empty() || b.is_empty() || same == 0 { (short(&a), short(&b)) } else { (cut(&x), cut(&y)) };
    Some((one, other, changes.len()))
}

/// How a workbook differs: the cell that says most (a total, else the first), named by its row, and how many differ.
fn cells_difference(planned: &[(String, Vec<Vec<String>>)], this: &[(String, Vec<Vec<String>>)]) -> Option<(String, String, String, usize)> {
    let mut found: Vec<(bool, String, String, String)> = Vec::new();
    let empty = Vec::new();
    for (sheet, rows) in this {
        let was = planned.iter().find(|(n, _)| n == sheet).map_or(&empty, |(_, r)| r);
        for r in 0..rows.len().max(was.len()) {
            let row = |of: &[Vec<String>], c: usize| of.get(r).and_then(|row| row.get(c)).map_or("", |v| v.trim()).to_owned();
            for c in 0..rows.get(r).map_or(0, Vec::len).max(was.get(r).map_or(0, Vec::len)) {
                let (one, other) = (row(was, c), row(rows, c));
                if one != other {
                    let label = if c == 0 { String::new() } else { Some(row(rows, 0)).filter(|l| !l.is_empty()).unwrap_or_else(|| row(was, 0)) };
                    let number = other.chars().any(|ch| ch.is_ascii_digit());
                    found.push((number && label.to_lowercase().contains("total"), label, short(&one), short(&other)));
                }
            }
        }
    }
    let count = found.len();
    let best = found.iter().rposition(|f| f.0).unwrap_or(0);
    (count > 0).then(|| {
        let (_, label, one, other) = found.swap_remove(best);
        (label, one, other, count)
    })
}

impl Ways {
    /// `workspace` is the real one, whose checkpoints are beside it in `checkpoints`.
    pub fn new(dir: impl Into<PathBuf>, workspace: impl Into<PathBuf>) -> Ways {
        let (dir, workspace) = (dir.into(), workspace.into());
        let list = mobius_save::read_json(&dir.join("ways.json")).unwrap_or_default();
        Ways { dir, checkpoints: workspace.with_file_name("checkpoints"), workspace, list: Mutex::new(list) }
    }

    fn list(&self) -> MutexGuard<'_, Vec<Way>> {
        self.list.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn save(&self, list: &[Way]) -> Res<()> {
        put(&self.dir, "ways.json", serde_json::to_string_pretty(list).map_err(|e| e.to_string())?.as_bytes())
    }

    pub fn get(&self, id: &str) -> Option<Way> {
        self.list().iter().find(|w| w.id == id).cloned()
    }

    /// A space's ways, newest first.
    pub fn of(&self, space: &str) -> Vec<Way> {
        self.list().iter().rev().filter(|w| w.space == space).cloned().collect()
    }

    /// The ones being tried in a space, newest first.
    pub fn open_in(&self, space: &str) -> Vec<Way> {
        self.of(space).into_iter().filter(|w| w.state == State::Open).collect()
    }

    /// The small workspace holding the files as they are this way.
    pub fn root(&self, id: &str) -> PathBuf {
        self.dir.join(id).join("now")
    }

    fn base(&self, id: &str) -> PathBuf {
        self.dir.join(id).join("base")
    }

    /// Its own checkpoints, so none of what is tried is among the workspace's, and they go when it goes.
    fn kept(&self, id: &str) -> PathBuf {
        self.dir.join(id).join("checkpoints")
    }

    /// The way's files, for Mobius's file tools.
    pub fn workspace(&self, id: &str) -> crate::files::Workspace {
        crate::files::Workspace::new(self.root(id), self.kept(id))
    }

    /// The task lists as they are this way. It reads and changes only the ones the way holds.
    pub fn tasks(&self, id: &str) -> Tasks {
        Tasks::new(self.root(id), self.kept(id))
    }

    /// Pages of an app's `folder` ("docs", "slides") as they are this way. A copy made from one still goes in the person's Exports.
    pub fn pages(&self, id: &str, folder: &str) -> Notes {
        Notes::of_app(self.root(id), self.kept(id), folder).exporting_to(&self.workspace)
    }

    /// The calendars as they are this way: the real ones, with the events it changed in place of theirs.
    pub fn calendar(&self, id: &str, real: &Calendar) -> Calendar {
        real.over(&self.root(id), &self.base(id))
    }

    fn event_changes(&self, id: &str) -> Vec<(String, Vec<over::Change>)> {
        let (now, base) = (self.root(id), self.base(id));
        over::calendars(&now, &base).into_iter().map(|c| { let all = over::changes(&now, &base, &c); (c, all) }).filter(|(_, all)| !all.is_empty()).collect()
    }

    /// The events that are not this way in the real calendar now, each beside what it really is.
    fn events_beside(&self, id: &str, calendar: &Calendar) -> Vec<(String, Vec<over::Change>)> {
        let mut all = self.event_changes(id);
        for (file, changes) in &mut all {
            let Some(name) = calendar.named_as(file) else { continue };
            changes.retain_mut(|c| {
                let Ok(real) = calendar.parts(&name, &c.uid) else { return true };
                c.now = c.joined(&real, false).parts;
                c.base = real;
                !over::same(&c.now, &c.base)
            });
        }
        all.retain(|(_, changes)| !changes.is_empty());
        all
    }

    /// A workbook's values with this way kept.
    fn joined_book(&self, id: &str, book: &str, files: &[Three]) -> Res<Vec<(String, Vec<Vec<String>>)>> {
        if files.iter().all(|f| f.real == f.base) {
            return self.sheets(id).values(book);
        }
        // Worked out from the joined files, laid somewhere of their own for a moment.
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let at = self.dir.join(id).join(format!("joined-{}", NEXT.fetch_add(1, Ordering::Relaxed)));
        let written = files.iter().try_for_each(|f| f.joined(false).bytes.map_or(Ok(()), |b| put(&at, &f.path, &b)));
        let values = written.and_then(|()| Sheets::new(at.clone(), self.kept(id)).values(book));
        let _ = fs::remove_dir_all(&at);
        values
    }

    /// Whether the way changed any event.
    pub fn has_events(&self, id: &str) -> bool {
        !self.event_changes(id).is_empty()
    }

    /// Everyone on an event of this computer's own calendars that keeping the way changes, with what to tell them:
    /// nobody writes to them by itself.
    pub fn guests_to_tell(&self, id: &str, real: &Calendar, me: &[String]) -> Vec<over::Change> {
        self.events_beside(id, real).into_iter().filter(|(c, _)| real.named_as(c).is_some_and(|c| !real.is_online(&c))).flat_map(|(_, all)| all).filter(|c| !c.guests(me).is_empty()).collect()
    }

    /// An email Mobius wrote for this way. Written again to the same person, it takes the first one's place.
    pub fn add_draft(&self, id: &str, draft: Value) -> Res<()> {
        let mut list = self.list();
        let way = list.iter_mut().find(|w| w.id == id).ok_or(GONE)?;
        way.drafts.retain(|d| d["to"] != draft["to"] || d["replyTo"] != draft["replyTo"]);
        if way.drafts.len() >= MAX_DRAFTS {
            return Err("There are too many emails for one way.".into());
        }
        way.drafts.push(draft);
        self.save(&list)
    }

    /// The emails of a way just kept, to put in Drafts, once.
    pub fn take_drafts(&self, id: &str) -> Vec<Value> {
        let mut list = self.list();
        let taken = list.iter_mut().find(|w| w.id == id).map(|w| std::mem::take(&mut w.drafts)).unwrap_or_default();
        if !taken.is_empty() {
            let _ = self.save(&list);
        }
        taken
    }

    /// A calendar the person renamed: every way follows it.
    pub fn calendar_renamed(&self, from: &str, to: &str) {
        for way in self.list().iter() {
            for root in [self.root(&way.id), self.base(&way.id)] {
                let at = |name: &str| root.join(crate::calendar::FOLDER).join(format!("{name}.ics"));
                let _ = fs::rename(at(from), at(to));
            }
        }
    }

    pub fn sheets(&self, id: &str) -> Sheets {
        Sheets::new(self.root(id), self.kept(id)).exporting_to(&self.workspace)
    }

    /// Starts another way of `space`, holding a copy of `things` (what cannot be tried, or is not there,
    /// is left out). With `from`, one being tried, it starts as that one is: what it changed, its events and its emails.
    ///
    /// # Errors
    /// When two are open already, the name is not a few words, or nothing could be copied.
    pub fn start(&self, space: &str, name: &str, other: &str, from: Option<&str>, things: &[String], now_ms: u64) -> Res<Way> {
        let name = way_name(name).ok_or(NAME_IT)?;
        let open = self.open_in(space);
        // The real one has one name beside all of them.
        let other = open.first().map(|w| w.other.clone()).or_else(|| way_name(other)).unwrap_or_else(|| "As planned".into());
        if name.eq_ignore_ascii_case(&other) {
            return Err("The two ways need different names.".into());
        }
        if let Some(same) = open.iter().find(|w| w.name.eq_ignore_ascii_case(&name)) {
            return Err(format!("\"{}\" is being tried in this space already. Give this one another name, or change that one.", same.name));
        }
        if let [one, two, ..] = &open[..] {
            return Err(format!("\"{}\" and \"{}\" are being tried in this space already. The person can keep one or leave one on the space's Home first.", two.name, one.name));
        }
        let from = match from.map(str::trim).filter(|f| !f.is_empty() && !f.eq_ignore_ascii_case(&other)) {
            Some(from) => Some(open.into_iter().find(|w| w.name.eq_ignore_ascii_case(from)).ok_or_else(|| format!("No way called \"{from}\" is being tried in this space."))?),
            None => None,
        };
        let mut id = format!("{now_ms:x}");
        while self.dir.join(&id).exists() {
            id.push('0');
        }
        fs::create_dir_all(self.root(&id)).map_err(|e| e.to_string())?;
        let (mut held, mut drafts) = (BTreeSet::new(), Vec::new());
        if let Some(from) = from {
            // All of it as it is at one moment.
            let _turn = crate::saving::turn();
            for (a, b) in [(self.root(&from.id), self.root(&id)), (self.base(&from.id), self.base(&id))] {
                if let Err(e) = copy_all(&a, &b) {
                    let _ = fs::remove_dir_all(self.dir.join(&id));
                    return Err(format!("{} could not be copied: {e}", from.name));
                }
            }
            (held, drafts) = (from.things, from.drafts);
        }
        let way = Way { id: id.clone(), space: space.to_owned(), name, other, state: State::Open, made_ms: now_ms, things: held, facts: Vec::new(), drafts };
        self.list().push(way);
        for thing in things.iter().filter_map(|t| thing_of(t)) {
            if files_of(&self.workspace, &thing).is_empty() {
                continue;
            }
            if let Err(e) = self.hold(&id, &thing) {
                let _ = self.remove(&id);
                return Err(format!("{thing} could not be copied: {e}"));
            }
        }
        self.save(&self.list())?;
        self.get(&id).ok_or_else(|| GONE.into())
    }

    /// Copies a thing into a way that does not hold it yet, before it is changed there. One the workspace does not
    /// have is a new one, made this way only.
    pub fn hold(&self, id: &str, thing: &str) -> Res<()> {
        let thing = thing_of(thing).ok_or("Only documents, notes, sheets, slides, designs, whiteboards and tasks can be tried another way so far.")?;
        // All of the thing as it is at one moment: a workbook's sheets, a page and its comments.
        let _turn = crate::saving::turn();
        let mut list = self.list();
        let way = list.iter_mut().find(|w| w.id == id).ok_or(GONE)?;
        if way.things.contains(&thing) {
            return Ok(());
        }
        for path in files_of(&self.workspace, &thing) {
            let bytes = fs::read(self.workspace.join(&path)).map_err(|e| e.to_string())?;
            // Written, not copied with its date: a save meant for the real file carries that file's date, and must
            // never be taken for one of this copy's.
            put(&self.root(id), &path, &bytes)?;
            if !is_attached(&thing, &path) {
                put(&self.base(id), &path, &bytes)?;
            }
        }
        // The folder a new page goes in, so that it can be written.
        if let Some(parent) = self.root(id).join(&thing).parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        way.things.insert(thing);
        self.save(&list)
    }

    /// Whether the way has its own copy of the thing `path` is in.
    pub fn holds(&self, id: &str, path: &str) -> bool {
        thing_of(path).is_some_and(|t| self.list().iter().any(|w| w.id == id && w.things.contains(&t)))
    }

    /// Another name for one just made, and for the real one beside it when it is the only one being tried.
    pub fn rename(&self, id: &str, name: &str, other: &str) -> Res<Way> {
        let mut list = self.list();
        let way = list.iter().find(|w| w.id == id).ok_or(GONE)?.clone();
        let beside: Vec<&Way> = list.iter().filter(|w| w.space == way.space && w.state == State::Open && w.id != id).collect();
        let name = way_name(name).ok_or(NAME_IT)?;
        let other = if beside.is_empty() { way_name(other).unwrap_or(way.other) } else { way.other };
        if name.eq_ignore_ascii_case(&other) || beside.iter().any(|w| w.name.eq_ignore_ascii_case(&name)) {
            return Err(format!("\"{name}\" is another one's name already. Give this one a name of its own."));
        }
        let way = list.iter_mut().find(|w| w.id == id).ok_or(GONE)?;
        way.name = name;
        way.other = other;
        let way = way.clone();
        self.save(&list)?;
        Ok(way)
    }

    /// What Mobius says the two ways come to, for the cards at the top.
    pub fn set_facts(&self, id: &str, facts: Vec<Fact>) -> Res<()> {
        let clean = |t: &str| short(&t.split_whitespace().collect::<Vec<_>>().join(" "));
        let facts = facts.into_iter().map(|f| Fact { name: clean(&f.name), planned: clean(&f.planned), this: clean(&f.this) }).filter(|f| !f.name.is_empty() && !(f.planned.is_empty() && f.this.is_empty())).take(MAX_FACTS).collect();
        let mut list = self.list();
        list.iter_mut().find(|w| w.id == id).ok_or(GONE)?.facts = facts;
        self.save(&list)
    }

    /// Not kept, or tried again after all.
    pub fn set_state(&self, id: &str, state: State) -> Res<Way> {
        let mut list = self.list();
        let space = list.iter().find(|w| w.id == id).ok_or(GONE)?.space.clone();
        if state == State::Open && list.iter().filter(|w| w.space == space && w.id != id && w.state == State::Open).count() >= MAX_OPEN {
            return Err("Two other ways are being tried in this space. Keep one or leave one first.".into());
        }
        let way = list.iter_mut().find(|w| w.id == id).ok_or(GONE)?;
        way.state = state;
        let now = way.clone();
        self.save(&list)?;
        Ok(now)
    }

    /// Gone for good, with its copies.
    pub fn remove(&self, id: &str) -> Res<()> {
        let mut list = self.list();
        list.iter().find(|w| w.id == id).ok_or(GONE)?;
        let _ = fs::remove_dir_all(self.dir.join(id));
        list.retain(|w| w.id != id);
        self.save(&list)
    }

    /// The space is gone, and its ways with it.
    pub fn remove_space(&self, space: &str) {
        for way in self.of(space) {
            let _ = self.remove(&way.id);
        }
    }

    /// A page, a workbook or a folder of pages the person moved or renamed: every way follows it.
    pub fn moved(&self, from: &str, to: &str) -> Res<()> {
        let mut list = self.list();
        for way in list.iter_mut() {
            let gone: Vec<(String, String)> = way.things.iter().filter_map(|t| {
                if t == from { Some((t.clone(), to.to_owned())) } else { t.strip_prefix(&format!("{from}/")).map(|rest| (t.clone(), format!("{to}/{rest}"))) }
            }).collect();
            for (old, new) in gone {
                for root in [self.root(&way.id), self.base(&way.id)] {
                    let mut pairs = vec![(old.clone(), new.clone())];
                    if let (Some((oc, of)), Some((nc, nf))) = (beside(&old), beside(&new)) {
                        pairs.extend([(oc, nc), (of, nf)]);
                    }
                    for (a, b) in pairs {
                        if root.join(&a).exists() {
                            fs::create_dir_all(root.join(&b).parent().ok_or(GONE)?).map_err(|e| e.to_string())?;
                            fs::rename(root.join(&a), root.join(&b)).map_err(|e| e.to_string())?;
                        }
                    }
                }
                way.things.remove(&old);
                way.things.insert(new);
            }
        }
        self.save(&list)
    }

    /// Every file of a thing, three times over.
    fn threes(&self, id: &str, thing: &str) -> Vec<Three> {
        let (now, base) = (self.root(id), self.base(id));
        let paths: BTreeSet<String> = [&now, &base, &self.workspace].iter().flat_map(|root| files_of(root, thing)).collect();
        paths.into_iter().map(|path| {
            let read = |root: &Path| fs::read(root.join(&path)).ok();
            let (n, r) = (read(&now), read(&self.workspace));
            // A picture or a file beside a page is only ever added: one the workspace has already is that one.
            let b = if is_attached(thing, &path) { if n.is_some() && r.is_some() { n.clone() } else { None } } else { read(&base) };
            Three { path, base: b, now: n, real: r }
        }).collect()
    }

    fn title(&self, id: &str, thing: &str) -> String {
        let (app, file) = (thing.split('/').next().unwrap_or(""), thing.rsplit('/').next().unwrap_or(thing));
        let name = if is_book(thing) { file } else { file.strip_suffix(ending(app)).unwrap_or(file) }.to_owned();
        if !matches!(app, "docs" | "notes" | "slides") {
            return name;
        }
        let text = fs::read_to_string(self.root(id).join(thing)).or_else(|_| fs::read_to_string(self.workspace.join(thing))).unwrap_or_default();
        if app == "slides" { deck_title(&text, &name) } else { title_of(&text, &name) }
    }

    /// The things this way changed: `{ path, title, fresh, count, about, planned, this }` for each, where `fresh` is one
    /// made this way only, and `planned` and `this` are the words or the cell that differ first. `planned` is the real one as it is now.
    pub fn differences(&self, id: &str, calendar: &Calendar) -> Res<Vec<Value>> {
        let way = self.get(id).ok_or(GONE)?;
        let mut rows = Vec::new();
        for thing in &way.things {
            let files = self.threes(id, thing);
            // Against the real one as it is now: what was kept from another way, or edited since, is no difference.
            if !files.iter().any(Three::differs) || lacks(thing, &files) || rows.len() >= MAX_ROWS {
                continue;
            }
            let fresh = files.iter().all(|f| f.base.is_none());
            let mut row = json!({ "path": thing, "title": self.title(id, thing), "fresh": fresh, "count": 0, "about": "", "planned": "", "this": "" });
            let found = if fresh {
                None
            } else if is_book(thing) {
                let book = thing.trim_start_matches("sheets/");
                let real = Sheets::new(self.workspace.clone(), self.checkpoints.clone()).values(book);
                let planned = real.or_else(|_| Sheets::new(self.base(id), self.checkpoints.clone()).values(book)).unwrap_or_default();
                cells_difference(&planned, &self.joined_book(id, book, &files).unwrap_or_default())
            } else {
                let page = files.iter().find(|f| f.path == *thing);
                let text = |bytes: Option<&Vec<u8>>| bytes.map(|b| String::from_utf8_lossy(b).into_owned()).unwrap_or_default();
                let (planned, this) = (text(page.and_then(|f| f.real.as_ref().or(f.base.as_ref()))), text(page.and_then(|f| f.joined(false).bytes).as_ref()));
                let found = if is_locked(&planned) || is_locked(&this) {
                    None
                } else if thing.starts_with("tasks/") {
                    tasks_difference(&planned, &this)
                } else if thing.ends_with(".json") {
                    json_difference(&planned, &this)
                } else {
                    first_difference(&planned, &this)
                };
                found.map(|(a, b, n)| (String::new(), a, b, n))
            };
            if let Some((about, planned, this, count)) = found {
                (row["about"], row["planned"], row["this"], row["count"]) = (json!(about), json!(planned), json!(this), json!(count));
            }
            rows.push(row);
        }
        for (calendar, all) in self.events_beside(id, calendar) {
            let Some((planned, this, count)) = over::difference(&all) else { continue };
            rows.push(json!({ "path": format!("calendar/{calendar}.ics"), "title": calendar, "fresh": false, "count": count, "about": "", "planned": planned, "this": this, "day": over::first_day(&all) }));
        }
        Ok(rows)
    }

    /// What keeping this way does, before it is done: `changes` (each with `fresh`, `also` when the real one was
    /// edited too and both stay, and `clash` when both changed the same place), and `stays`, the things edited since
    /// that this way did not touch. A calendar says what happens to its events (`said`, `names`), and which have
    /// guests: `online` ones change only when the person says so (`Choice::tell`). `drafts` are the emails that go in Drafts.
    pub fn plan(&self, id: &str, calendar: &Calendar, me: &[String]) -> Res<Value> {
        let way = self.get(id).ok_or(GONE)?;
        let (mut changes, mut stays) = (Vec::new(), Vec::new());
        for thing in &way.things {
            let files = self.threes(id, thing);
            let row = |extra: Value| {
                let mut row = json!({ "path": thing, "title": self.title(id, thing) });
                for (k, v) in extra.as_object().into_iter().flatten() {
                    row[k] = v.clone();
                }
                row
            };
            if lacks(thing, &files) {
                stays.push(row(json!({})));
            } else if files.iter().any(Three::differs) {
                let joined: Vec<Joined> = files.iter().filter(|f| f.changed()).map(|f| f.joined(false)).collect();
                let clash = joined.iter().any(|j| j.clash);
                let also = !clash && (joined.iter().any(|j| j.also) || files.iter().any(|f| !f.changed() && f.real != f.base));
                changes.push(row(json!({ "fresh": files.iter().all(|f| f.base.is_none()), "also": also, "clash": clash })));
            } else if files.iter().any(|f| f.real != f.base) {
                stays.push(row(json!({})));
            }
        }
        for (file, mut all) in self.event_changes(id) {
            let Some(name) = calendar.named_as(&file) else { continue };
            all.retain(|c| calendar.parts(&name, &c.uid).map_or(true, |real| !over::same(&c.joined(&real, false).parts, &real)));
            if all.is_empty() {
                continue;
            }
            let (mut also, mut clash, mut guests) = (false, false, Vec::new());
            for c in &all {
                let joined = c.joined(&calendar.parts(&name, &c.uid)?, false);
                also |= joined.also;
                clash |= joined.clash;
                let to: Vec<String> = c.guests(me).into_iter().map(|p| if p.name.is_empty() { p.email } else { p.name }).collect();
                if !to.is_empty() {
                    guests.push(json!({ "id": c.uid, "title": c.title(), "to": to, "online": calendar.is_online(&name) }));
                }
            }
            let names: Vec<&str> = all.iter().map(over::Change::title).collect();
            changes.push(json!({ "path": format!("calendar/{file}.ics"), "title": file, "said": over::heading(&all), "names": names, "guests": guests, "fresh": false, "also": also && !clash, "clash": clash }));
        }
        let drafts: Vec<Value> = way.drafts.iter().map(|d| json!({ "to": d["to"], "subject": d["subject"] })).collect();
        Ok(json!({ "changes": changes, "stays": stays, "drafts": drafts }))
    }

    /// Makes this way the real one: only what it changed is written, joined with what was edited meanwhile. The copy
    /// then holds what was there before, under the other way's name, so keeping it again puts that back. Gives the
    /// things written.
    ///
    /// # Errors
    /// When something cannot be written: what was written before it stays, and the way is as it was, to keep again.
    pub fn keep(&self, id: &str, choice: &Choice, calendar: &Calendar) -> Res<Vec<String>> {
        let way = self.get(id).ok_or(GONE)?;
        crate::files::Workspace::new(self.workspace.clone(), self.checkpoints.clone()).mark(&format!("before keeping {}", way.name))?;
        let mut written = Vec::new();
        // Events first: a server that cannot be reached stops it before anything else has changed.
        let mut events = Vec::new();
        let mut changed: Vec<_> = self.event_changes(id).into_iter().filter_map(|(file, all)| Some((!calendar.is_online(&calendar.named_as(&file)?), calendar.named_as(&file)?, file, all))).collect();
        changed.sort_by_key(|c| c.0);
        for (here, name, file, mut all) in changed {
            let (path, online) = (format!("calendar/{file}.ics"), !here);
            for c in &mut all {
                let real = calendar.parts(&name, &c.uid)?;
                // Its guests would hear of it from the server, which the person has not said yes to: it stays as it is.
                let stays = online && !c.guests(&choice.me).is_empty() && !choice.tell.contains(&c.uid);
                let after = if stays { real.clone() } else { c.joined(&real, choice.mine.contains(&path)).parts };
                if !over::same(&after, &real) {
                    calendar.put_parts(&name, &c.uid, &after)?;
                }
                // Written by a try that then failed, it goes back to what it was before that one.
                let was = if over::same(&real, &c.now) { std::mem::take(&mut c.base) } else { real };
                (c.now, c.base) = (was, after);
            }
            written.push(path);
            events.push((file, all));
        }
        // From the look at what each real file holds now to the joined one in its place, no save or change synced from
        // another computer lands between.
        let _turn = crate::saving::turn();
        let mut copies: Vec<(String, Option<Vec<u8>>, Option<Vec<u8>>)> = Vec::new();
        for thing in &way.things {
            let files = self.threes(id, thing);
            if !files.iter().any(Three::changed) {
                continue;
            }
            // Put back, a page or a workbook that came with the way kept stays: keeping never deletes one.
            let stays = lacks(thing, &files);
            for f in files {
                let after = if stays { f.real.clone() } else { f.joined(choice.mine.contains(thing)).bytes };
                if after != f.real {
                    self.write(thing, &f.path, after.as_deref())?;
                }
                if !is_attached(thing, &f.path) {
                    let was = if !stays && f.changed() && f.real == f.now { f.base } else { f.real };
                    copies.push((f.path, was, after));
                }
            }
            if !stays {
                written.push(thing.clone());
            }
        }
        // All of it is real now, so the copy becomes the other way.
        for (path, was, after) in copies {
            for (root, bytes) in [(self.root(id), was), (self.base(id), after)] {
                // The other way has it too, once it stays.
                match bytes {
                    Some(b) => put(&root, &path, &b)?,
                    None => { let _ = fs::remove_file(root.join(&path)); }
                }
            }
        }
        for (file, all) in events {
            over::keep_changes(&self.root(id), &self.base(id), &file, &all)?;
        }
        let mut list = self.list();
        let now = list.iter_mut().find(|w| w.id == id).ok_or(GONE)?;
        std::mem::swap(&mut now.name, &mut now.other);
        for f in &mut now.facts {
            std::mem::swap(&mut f.planned, &mut f.this);
        }
        now.state = State::Kept;
        // Any other way was beside the real one of before: it is left, to try again beside this one.
        let (real, facts) = (now.other.clone(), now.facts.clone());
        for w in list.iter_mut().filter(|w| w.space == way.space && w.id != id && w.state != State::Kept) {
            w.state = State::Aside;
            w.other.clone_from(&real);
            // Emails it began with that go out with this one are not written twice.
            w.drafts.retain(|d| !way.drafts.contains(d));
            for f in &mut w.facts {
                f.planned = facts.iter().find(|k| k.name == f.name).map(|k| k.planned.clone()).unwrap_or_default();
            }
        }
        self.save(&list)?;
        Ok(written)
    }

    /// One real file written. A page goes through its app, so what it held is among its versions.
    fn write(&self, thing: &str, path: &str, bytes: Option<&[u8]>) -> Res<()> {
        let Some(bytes) = bytes else { return fs::remove_file(self.workspace.join(path)).map_err(|e| e.to_string()) };
        if path == thing
            && !thing.starts_with("tasks/")
            && let Some((folder, page)) = path.split_once('/')
            && let Ok(text) = std::str::from_utf8(bytes)
        {
            fs::create_dir_all(self.workspace.join(path).parent().ok_or(GONE)?).map_err(|e| e.to_string())?;
            return Notes::of_app(self.workspace.clone(), self.checkpoints.clone(), folder).save(page, text, None).map(|_| ());
        }
        put(&self.workspace, path, bytes)
    }

    /// `Notes::list`, `Sheets::list` or `Tasks::lists` of the real workspace, with the way's own things in place of theirs.
    pub fn overlaid(&self, id: &str, folder: &str, real: Value) -> Res<Value> {
        let Some(way) = self.get(id) else { return Ok(real) };
        let mut out: Vec<Value> = real.as_array().cloned().unwrap_or_default();
        // The thing a workbook or a task list is, which are listed by name.
        let named = |name: &Value| match folder {
            "sheets" => Some(format!("sheets/{}", name.as_str().unwrap_or(""))),
            "tasks" => Some(format!("tasks/{}.md", name.as_str().unwrap_or(""))),
            _ => None,
        };
        if folder == "tasks" && !way.things.iter().any(|t| t.starts_with("tasks/")) {
            return Ok(real);
        }
        let theirs = match folder {
            "sheets" => self.sheets(id).list()?,
            "tasks" => self.tasks(id).lists()?,
            _ => self.pages(id, folder).list()?,
        };
        for item in theirs.as_array().into_iter().flatten() {
            let at = out.iter().position(|o| o["name"] == item["name"]);
            if let Some(thing) = named(&item["name"]) {
                if !way.things.contains(&thing) { continue }
                match at { Some(i) => out[i] = item.clone(), None => out.push(item.clone()) }
                continue;
            }
            let i = at.unwrap_or_else(|| { out.push(json!({ "name": item["name"], "pages": [] })); out.len() - 1 });
            let Some(pages) = out[i]["pages"].as_array_mut() else { continue };
            for page in item["pages"].as_array().into_iter().flatten() {
                let mut page = page.clone();
                // For what draws the page as a small picture, to draw it again.
                page["way"] = json!(format!("{id}/{}", page["modified"]));
                match pages.iter_mut().find(|p| p["path"] == page["path"]) {
                    // Its dates stay the real page's, so that the list does not jump when the person switches.
                    Some(p) => { page["modified"] = p["modified"].clone(); page["created"] = p["created"].clone(); *p = page; }
                    None => pages.push(page),
                }
            }
        }
        Ok(Value::Array(out))
    }

    /// The things a way holds, by the folder they are in, for telling the window which to read again.
    pub fn things_by_app(things: &[String]) -> BTreeMap<&str, Vec<&str>> {
        let mut out: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
        for (app, rest) in things.iter().filter_map(|t| t.split_once('/')) {
            out.entry(app).or_default().push(rest);
        }
        out
    }
}

/// Whether a way does not have a thing the workspace has: it was made by the other way, which was kept.
fn lacks(thing: &str, files: &[Three]) -> bool {
    if is_book(thing) { files.iter().all(|f| f.now.is_none()) } else { files.iter().any(|f| f.path == thing && f.now.is_none() && f.real.is_some()) }
}

#[cfg(test)]
#[path = "ways_tests.rs"]
mod tests;
