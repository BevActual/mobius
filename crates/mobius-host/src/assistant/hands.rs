//! Whose change is whose. Several chats and the person can work in the same workspace at once, so what a turn changed
//! is not "everything since it began": each of its steps is bracketed by two checkpoints, and only what changed between
//! them, and was not changed by someone at work beside it, is the turn's. Keep, Discard, Rewind and a step's Undo go by
//! that list ([`Wrote`]), and leave any file that is not as the chat left it.
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::SystemTime;

use mobius_workspace::checkpoints::blob_of;
use mobius_workspace::files::Workspace;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::turn_history::Turn;

type Res<T> = Result<T, String>;

/// A file a turn changed: its version before the turn first touched it, and the one it left.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Wrote {
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub was: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub left: Option<String>,
    /// Someone else changed it too, between this turn's changes or together with one: putting it back would take
    /// their change with it, so it stays unless the person asks for that file on its own.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub shared: bool,
    /// Put back already.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub back: bool,
}

impl Wrote {
    /// Whether it is still a change: not put back, and not left as it was found.
    pub fn stands(&self) -> bool {
        !self.back && self.was != self.left
    }

    /// Whether putting it back loses nobody else's change, with the file at `now`.
    pub fn free(&self, now: Option<&String>) -> bool {
        now == self.was.as_ref() || (!self.shared && now == self.left.as_ref())
    }
}

/// Adds what a step wrote to what the turn wrote before it. A file someone else changed in between is theirs too;
/// `together` says that another step of the same turn ran beside this one, so a gap may be its.
pub fn add(all: &mut Vec<Wrote>, step: &[Wrote], together: bool) {
    let mut at: HashMap<String, usize> = all.iter().enumerate().map(|(i, w)| (w.path.clone(), i)).collect();
    for w in step {
        match at.get(&w.path).map(|i| &mut all[*i]) {
            // Put back by the person since, or as it was: a new change from here.
            Some(before) if !before.stands() && !before.shared => *before = w.clone(),
            Some(before) => {
                before.shared |= w.shared || (before.left != w.was && !together);
                before.left.clone_from(&w.left);
                before.back = false;
            }
            None => {
                at.insert(w.path.clone(), all.len());
                all.push(w.clone());
            }
        }
    }
}

/// What a turn changed: its files, and the files it moved that checkpoints leave out (archives, films).
#[derive(Debug, Clone, Default)]
pub struct Changes {
    pub wrote: Vec<Wrote>,
    pub moved: Vec<(String, String)>,
}

impl Changes {
    /// The files whose change stands.
    pub fn files(&self) -> Vec<String> {
        self.wrote.iter().filter(|w| w.stands()).map(|w| w.path.clone()).collect()
    }
}

/// What a turn changed. A turn from before Mobius kept this list is read from its two checkpoints, as it was then.
pub fn changes_of(workspace: &Workspace, turn: &Turn) -> Res<Changes> {
    if let Some(wrote) = &turn.wrote {
        let there = |(from, to): &&(String, String)| workspace.root().join(to).is_file() && !workspace.root().join(from).exists();
        return Ok(Changes { wrote: wrote.clone(), moved: turn.moved.iter().filter(there).cloned().collect() });
    }
    // Mobius closed before such a turn ended: what came after it is not told apart, so nothing goes back unasked.
    let (end, shared) = match &turn.end {
        Some(end) => (end.clone(), false),
        None => (workspace.mark("before looking at an unfinished turn")?.ok_or("nothing was saved")?, true),
    };
    let wrote: Vec<Wrote> = workspace.versions_between(&turn.start, &end)?.into_iter().map(|(path, was, left)| Wrote { path, was, left, shared, back: false }).collect();
    let files: Vec<String> = wrote.iter().map(|w| w.path.clone()).collect();
    let moved = workspace.left_out_moves(&turn.start, Some(&end), &files).unwrap_or_default();
    Ok(Changes { wrote, moved })
}

/// The files a turn changed and the ones it moved, for the window: a move is both its paths in `files`, and paired.
pub fn listed(workspace: &Workspace, turn: &Turn, changes: &Changes) -> (Vec<String>, Vec<(String, String)>) {
    let mut files: Vec<String> = changes.wrote.iter().filter(|w| w.was != w.left).map(|w| w.path.clone()).collect();
    let mut moves = Vec::new();
    // A move takes a file away and makes one.
    if changes.wrote.iter().any(|w| w.left.is_none()) && changes.wrote.iter().any(|w| w.was.is_none())
        && let Ok(diff) = workspace.turn_diff(&turn.start, turn.end.as_deref())
    {
        // What a tool noted it moved comes first. The diff pairs files by how alike they are, which misses a short page
        // whose links changed with its name, and mixes up files that say the same.
        moves = workspace.left_out_moves(&turn.start, turn.end.as_deref(), &[]).unwrap_or_default();
        moves.retain(|(from, to)| files.contains(from) && files.contains(to));
        let noted: std::collections::HashSet<String> = moves.iter().flat_map(|(from, to)| [from.clone(), to.clone()]).collect();
        moves.extend(diff.moves.into_iter().filter(|(from, to)| files.contains(from) && files.contains(to) && !noted.contains(from) && !noted.contains(to)));
    }
    for (from, to) in &changes.moved {
        files.extend([from.clone(), to.clone()]);
        moves.push((from.clone(), to.clone()));
    }
    (files, moves)
}

/// Puts files back as they were before they were written: those still as they were left. Says which went back and
/// which stay, as someone changed them since.
pub fn put_back<'a>(workspace: &Workspace, wrote: impl IntoIterator<Item = &'a Wrote>) -> Res<(Vec<String>, Vec<String>)> {
    let wrote: Vec<&Wrote> = wrote.into_iter().collect();
    let now = workspace.versions_now(&wrote.iter().map(|w| w.path.clone()).collect::<Vec<_>>())?;
    let (free, kept): (Vec<&Wrote>, Vec<&Wrote>) = wrote.into_iter().partition(|w| w.free(now.get(&w.path)));
    let change: Vec<(String, Option<String>)> = free.iter().filter(|w| now.get(&w.path) != w.was.as_ref()).map(|w| (w.path.clone(), w.was.clone())).collect();
    if !change.is_empty() {
        workspace.put_versions(&change)?;
    }
    let paths = |l: Vec<&Wrote>| l.into_iter().map(|w| w.path.clone()).collect();
    Ok((paths(free), paths(kept)))
}

/// Sets a cell of a sheet's rows, longer than they were where it has to be.
pub fn set_cell(rows: &mut Value, r: usize, c: usize, cell: Value) {
    let Some(rows) = rows.as_array_mut() else { return };
    while rows.len() <= r {
        rows.push(Value::Array(Vec::new()));
    }
    let Some(row) = rows[r].as_array_mut() else { return };
    while row.len() <= c {
        row.push(Value::Null);
    }
    row[c] = cell;
}

/// Someone at work in the workspace: a step of a chat's turn, or (`who` none) the person saving in an app.
#[derive(Clone)]
struct Doing {
    id: u64,
    began: SystemTime,
    who: Option<String>,
    /// What it was asked with: the files, workbook, list or project it names.
    args: Value,
    /// The workspace folder of the app it works in. `None` when it could be any.
    area: Option<String>,
}

struct Open {
    doing: Doing,
    /// Who worked at the same time, for any part of it.
    beside: Vec<Doing>,
}

/// Work that goes on after its step: a command left running, or a program that writes for the whole turn.
struct Lingering {
    conversation: String,
    id: u64,
    from: String,
    /// Only what it names (a project) is its.
    named_only: bool,
}

/// What a chat has read, or written itself.
#[derive(Default)]
struct Seen {
    /// Each page, in every version the chat knows: put back as it was (Discard, then Try another), it still knows it.
    pages: HashMap<String, HashSet<String>>,
    /// Each sheet's cells, as it last knew them.
    cells: HashMap<(String, String), Value>,
}

#[derive(Default)]
pub struct Hands {
    next: AtomicU64,
    open: Mutex<Vec<Open>>,
    lingering: Mutex<Vec<Lingering>>,
    /// The last checkpoint, and what a quick look at the workspace saw just before it was taken.
    last: Mutex<Option<(u64, String)>>,
    seen: Mutex<HashMap<String, Seen>>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// The workspace folder that the tools or calls of `name` ("sheets.write", "docs") work in.
pub fn area_of(name: &str) -> Option<String> {
    if mobius_mcp::hub::is_mcp_tool(name) {
        return None;
    }
    let app = name.split('.').next().unwrap_or(name);
    Some(match app {
        "songs" | "music" | "song" | "bass" => "studio",
        "db" | "databases" | "data" => "databases",
        "design" => "designs",
        "photo" | "images" => "photos",
        "film" => "video",
        other => other,
    }.to_owned())
}

/// What was asked without the long texts in it (a page being saved), which name no file.
fn brief(args: &Value) -> Value {
    match args {
        Value::String(s) if s.len() > LONGEST_NAME => Value::Null,
        Value::Array(l) => l.iter().map(brief).collect(),
        Value::Object(o) => o.iter().map(|(k, v)| (k.clone(), brief(v))).collect(),
        other => other.clone(),
    }
}

const LONGEST_NAME: usize = 400;

/// How plainly a piece of work points at a file: 3 names it, 2 names a folder it is in, 1 is in its app, 0 not at all.
fn points_at(doing: &Doing, path: &str) -> u8 {
    fn names(v: &Value, path: &str, best: &mut u8) {
        match v {
            Value::String(s) if s.len() <= LONGEST_NAME => {
                let s = s.trim().replace('\\', "/").to_lowercase();
                let s = s.trim_matches('/');
                let stem = |p: &str| {
                    let last = p.rsplit('/').next().unwrap_or(p);
                    last.rsplit_once('.').map_or(last, |(stem, _)| stem).to_owned()
                };
                if s.is_empty() || s.contains('\n') {
                    return;
                }
                if path == s || path.ends_with(&format!("/{s}")) || stem(path) == stem(s) {
                    *best = 3;
                } else if path.starts_with(&format!("{s}/")) || path.contains(&format!("/{s}/")) {
                    *best = (*best).max(2);
                }
            }
            Value::Array(l) => l.iter().for_each(|v| names(v, path, best)),
            Value::Object(o) => o.values().for_each(|v| names(v, path, best)),
            _ => {}
        }
    }
    let path = path.to_lowercase();
    let mut best = u8::from(doing.area.as_deref().is_some_and(|a| path.split('/').next() == Some(a)));
    names(&doing.args, &path, &mut best);
    best
}

/// Whether a file that changed while `mine` was at work is its: yes, no, or not told apart from someone beside it.
fn whose(mine: &Doing, beside: &[Doing], path: &str) -> (bool, bool) {
    let me = points_at(mine, path);
    let other = beside.iter().filter(|b| b.who != mine.who).map(|b| (points_at(b, path), b.area.is_none())).fold((0, false), |a, b| (a.0.max(b.0), a.1 || b.1));
    if other.0 > me {
        return (false, false);
    }
    (true, other.0 == me && (me > 0 || other.1))
}

/// What one piece of work wrote.
#[derive(Default)]
pub struct Settled {
    pub wrote: Vec<Wrote>,
    /// Another step of the same chat ran beside it.
    pub together: bool,
}

impl Hands {
    /// Someone starts working in the workspace. End it with [`Hands::end`].
    pub fn begin(&self, who: Option<&str>, args: &Value, area: Option<String>) -> u64 {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let doing = Doing { id, began: SystemTime::now(), who: who.map(str::to_owned), args: brief(args), area };
        let mut open = lock(&self.open);
        let beside = open.iter().map(|o| o.doing.clone()).collect();
        // The person's saves matter only to the steps beside them, and one that types all day is not kept each time.
        for o in open.iter_mut() {
            if o.beside.last().is_none_or(|b| b.who != doing.who || b.args != doing.args || b.area != doing.area) {
                o.beside.push(doing.clone());
            }
        }
        open.push(Open { doing, beside });
        id
    }

    pub fn end(&self, id: u64) {
        lock(&self.open).retain(|o| o.doing.id != id);
    }

    /// A checkpoint of the workspace as it is now: the last one again when a quick look sees nothing changed since,
    /// unless `sure` asks for it to be looked at file by file.
    pub fn mark(&self, workspace: &Workspace, reason: &str, sure: bool) -> Res<Option<String>> {
        let glance = workspace.glance();
        if !sure
            && let (Some(now), Some((then, mark))) = (glance, &*lock(&self.last))
            && now == *then
        {
            return Ok(Some(mark.clone()));
        }
        let mark = workspace.mark(reason)?;
        // The look came first: a change since then makes the next look differ, and a checkpoint is taken again.
        *lock(&self.last) = glance.zip(mark.clone());
        Ok(mark)
    }

    /// What changed from `from` to `to` that is the work's own. It was over at `ended`, a moment before `to` was taken.
    pub fn settle(&self, workspace: &Workspace, id: u64, from: &str, to: &str, ended: SystemTime) -> Res<Settled> {
        self.settled(workspace, id, from, to, Some(ended), false)
    }

    fn settled(&self, workspace: &Workspace, id: u64, from: &str, to: &str, ended: Option<SystemTime>, named_only: bool) -> Res<Settled> {
        let changed = workspace.versions_between(from, to)?;
        let open = lock(&self.open);
        let Some(o) = open.iter().find(|o| o.doing.id == id) else { return Err("that work has ended".into()) };
        // Those who came once the work was over matter only for a file written since.
        let beside: Vec<Doing> = o.beside.iter().filter(|b| ended.is_none_or(|at| b.began <= at)).cloned().collect();
        let wrote = changed
            .into_iter()
            .filter(|(path, _, _)| !named_only || points_at(&o.doing, path) >= 2)
            .filter_map(|(path, was, left)| {
                let (mut mine, mut shared) = whose(&o.doing, &beside, &path);
                // Written after the work was over, by a program Mobius doesn't hear from: theirs, or theirs too.
                if ended.is_some_and(|at| workspace.written_after(&path, at)) {
                    mine &= o.doing.area.is_none() || points_at(&o.doing, &path) > 0;
                    shared = true;
                }
                mine.then_some(Wrote { path, was, left, shared, back: false })
            })
            .collect();
        Ok(Settled { wrote, together: o.beside.iter().any(|b| b.who == o.doing.who) })
    }

    /// The work goes on after its step, until the conversation's turn ends.
    pub fn linger(&self, conversation: &str, id: u64, from: &str, named_only: bool) {
        lock(&self.lingering).push(Lingering { conversation: conversation.to_owned(), id, from: from.to_owned(), named_only });
    }

    pub fn lingers(&self, conversation: &str) -> bool {
        lock(&self.lingering).iter().any(|l| l.conversation == conversation)
    }

    /// What the conversation's work that went on has written up to `to`, leaving out what the turn's steps did
    /// (`known`). It is over when the turn is (`done`).
    pub fn settle_lingering(&self, workspace: &Workspace, conversation: &str, to: &str, known: &[Wrote], done: bool) -> Vec<Wrote> {
        let mine: Vec<(u64, String, bool)> = {
            let mut all = lock(&self.lingering);
            let mine = all.iter().filter(|l| l.conversation == conversation).map(|l| (l.id, l.from.clone(), l.named_only)).collect();
            if done {
                all.retain(|l| l.conversation != conversation);
            } else {
                all.iter_mut().filter(|l| l.conversation == conversation).for_each(|l| to.clone_into(&mut l.from));
            }
            mine
        };
        let mut out = Vec::new();
        for (id, from, named_only) in mine {
            match self.settled(workspace, id, &from, to, None, named_only) {
                // A file a step changed too is on the list already, as the step left it.
                Ok(s) => add(&mut out, &s.wrote.into_iter().filter(|w| !known.iter().any(|k| k.path == w.path && k.left == w.left)).collect::<Vec<_>>(), true),
                Err(e) => eprintln!("[changes] what went on after a step is not known: {e}"),
            }
            if done {
                self.end(id);
            }
        }
        out
    }

    /// The chat read this page, or wrote it, and knows it as it is now.
    pub fn saw(&self, conversation: &str, path: &str, bytes: Option<&[u8]>) {
        if let Some(bytes) = bytes {
            let blob = mobius_workspace::checkpoints::blob_id(bytes);
            lock(&self.seen).entry(conversation.to_owned()).or_default().pages.entry(path.to_owned()).or_default().insert(blob);
        }
    }

    /// Whether the page is not as the chat has ever known it. False for one it never read.
    pub fn outdated(&self, conversation: &str, path: &str, bytes: Option<&[u8]>) -> bool {
        let seen = lock(&self.seen);
        let Some(known) = seen.get(conversation).and_then(|s| s.pages.get(path)) else { return false };
        // Taken away since: writing it again loses nothing.
        bytes.is_some_and(|b| !known.contains(&mobius_workspace::checkpoints::blob_id(b)))
    }

    /// The chat's own steps changed these: a page it knew before the change, it knows after it.
    pub fn knows(&self, conversation: &str, wrote: &[Wrote]) {
        let mut seen = lock(&self.seen);
        let Some(seen) = seen.get_mut(conversation) else { return };
        for w in wrote.iter().filter(|w| !w.shared) {
            if let (Some(known), Some(left)) = (seen.pages.get_mut(&w.path), &w.left)
                && w.was.as_deref().is_none_or(|v| known.contains(blob_of(v)))
            {
                known.insert(blob_of(left).to_owned());
            }
        }
    }

    /// The chat read this sheet, or wrote in it: its cells as typed, row by row.
    pub fn saw_cells(&self, conversation: &str, workbook: &str, sheet: &str, cells: Value) {
        lock(&self.seen).entry(conversation.to_owned()).or_default().cells.insert((workbook.to_owned(), sheet.to_owned()), cells);
    }

    /// The cells of a sheet as the chat last knew them.
    pub fn cells(&self, conversation: &str, workbook: &str, sheet: &str) -> Option<Value> {
        lock(&self.seen).get(conversation)?.cells.get(&(workbook.to_owned(), sheet.to_owned())).cloned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn wrote(path: &str, was: &str, left: &str) -> Wrote {
        let v = |s: &str| (!s.is_empty()).then(|| s.to_owned());
        Wrote { path: path.into(), was: v(was), left: v(left), ..Wrote::default() }
    }

    fn doing(who: Option<&str>, name: &str, args: Value) -> Doing {
        Doing { id: 0, began: SystemTime::now(), who: who.map(str::to_owned), args, area: area_of(name) }
    }

    #[test]
    fn a_turns_steps_add_up_and_a_change_between_them_is_someone_elses_too() {
        let mut all = Vec::new();
        add(&mut all, &[wrote("a", "", "1"), wrote("b", "x", "y")], false);
        add(&mut all, &[wrote("a", "1", "2"), wrote("b", "person", "z")], false);
        assert_eq!(all[0], wrote("a", "", "2"));
        assert_eq!(all[1], Wrote { shared: true, ..wrote("b", "x", "z") });
        // Steps at work together: the gap is the other step's.
        add(&mut all, &[wrote("a", "1", "3")], true);
        assert_eq!(all[0], wrote("a", "", "3"));
        // Put back, then changed again: counted from there.
        all[0].back = true;
        add(&mut all, &[wrote("a", "", "4")], false);
        assert_eq!(all[0], wrote("a", "", "4"));
    }

    #[test]
    fn a_file_goes_to_whoever_points_at_it() {
        let me = doing(Some("c-1"), "code.run", json!({ "project": "site", "command": "npm test" }));
        let other = doing(Some("c-2"), "calendar.add", json!({ "title": "Lunch" }));
        let page = doing(None, "docs", json!(["Work/Plan", "# Plan\nlong text"]));
        let file = doing(None, "code", json!(["site", "src/app.ts", "let a = 1;\n"]));
        let beside = [other, page, file];
        assert_eq!(whose(&me, &beside, "code/site/report.txt"), (true, true), "the person works in the project too");
        assert_eq!(whose(&me, &beside[..2], "code/site/report.txt"), (true, false));
        assert_eq!(whose(&me, &beside, "code/site/src/app.ts"), (false, false));
        assert_eq!(whose(&me, &beside, "calendar/Personal.ics"), (false, false));
        assert_eq!(whose(&me, &beside, "docs/Work/Plan.md"), (false, false));
        // A picture being made while the person types elsewhere is the chat's.
        let picture = doing(Some("c-1"), "images.make", json!({ "prompt": "a boat" }));
        assert_eq!(whose(&picture, &beside, "photos/Made by Mobius/Boat.png"), (true, false));
        // Nothing says whose it is when a program that could write anywhere is at work.
        let program = doing(Some("c-3"), "mcp.x.save", json!({}));
        assert!(program.area.is_none());
        assert_eq!(whose(&picture, &[program], "notes/a.md"), (true, true));
    }

    #[test]
    fn a_page_is_outdated_once_someone_else_changed_it() {
        let h = Hands::default();
        assert!(!h.outdated("c", "a.md", Some(b"one")), "never read");
        h.saw("c", "a.md", Some(b"one"));
        assert!(!h.outdated("c", "a.md", Some(b"one")));
        assert!(h.outdated("c", "a.md", Some(b"two")));
        assert!(!h.outdated("c", "a.md", None), "gone");
        let v = |b: &[u8]| Some(format!("100644 {}", mobius_workspace::checkpoints::blob_id(b)));
        h.knows("c", &[Wrote { path: "a.md".into(), was: v(b"one"), left: v(b"two"), ..Wrote::default() }]);
        assert!(!h.outdated("c", "a.md", Some(b"two")), "its own step changed it");
        assert!(!h.outdated("c", "a.md", Some(b"one")), "put back");
        assert!(h.outdated("c", "a.md", Some(b"three")));
    }
}
