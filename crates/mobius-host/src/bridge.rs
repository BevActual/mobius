//! What the interface may ask of the Rust side. The window sends `(namespace, method, arguments)`; this decides
//! whether that is something Rust provides, validates it, and answers. Anything not listed is refused with a plain
//! reason, so an interface call can never reach the core or the machine by being unlisted.
//!
//! `call` here sends each call on; what answers it is in `bridge/`, one file for each area.
mod accounts;
mod assistants;
mod browser;
mod code;
mod conversations;
mod documents;
mod follow;
mod foresight;
mod media;
mod models;
mod people;
mod schedules;
mod songs;
mod steps;
mod tools;
mod voice;
mod ways;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use mobius_browser::deps::BrowserTools;
use crate::awake::{Blocker, KeepAwake, StayAwake};
use crate::notify::{self, Notice};
use crate::quick_entry::{QuickEntry, Registrar};
use mobius_browser::downloads::Downloads;
use mobius_browser::engine::Bounds;
use mobius_browser::tabs::Browser;
use mobius_browser::tools::{run_browser_tool, tool_descriptions};
use mobius_store::bookmarks::Bookmarks;
use mobius_store::bots::{self, Bots, MAIN_ID};
use mobius_store::history::History;
use mobius_store::settings::Settings;
use mobius_store::{appearance, preferences};
use serde_json::{Value, json};

use crate::assistant::agent::{self, AgentService, QuickModel, is_conversation_id, is_model_name};
use crate::process::{CoreProcess, Status};
use crate::sign_in::secrets::Secrets;

#[derive(Debug, PartialEq)]
pub enum BridgeError {
    /// Rust does not provide this yet.
    NotAvailable(String),
    /// The arguments were not acceptable.
    Invalid(String),
}

/// Mail sort on the quick model, asking the chat model again about what it may have got wrong
/// (`mail::store::sort_needs_chat`). Off until the
/// comparison in tests/mail_sort_eval.rs shows it matching the chat model alone.
const SORT_ON_QUICK: bool = false;

impl BridgeError {
    pub fn message(&self) -> &str {
        match self {
            BridgeError::NotAvailable(m) | BridgeError::Invalid(m) => m,
        }
    }
    /// A short tag the interface can branch on.
    pub fn kind(&self) -> &'static str {
        match self {
            BridgeError::NotAvailable(_) => "not_available",
            BridgeError::Invalid(_) => "invalid",
        }
    }
}

/// Tells the interface something changed: `(event name, payload)`.
/// How a test asks the window system about itself: `(question, argument)` gives the answer.
pub type ProbeFn = Arc<dyn Fn(&str, &Value) -> Value + Send + Sync>;

/// The computer's regional format ("en-GB"), which dates and times follow. The web view only knows the display
/// language, which can differ (an English Windows set to British dates and a 24-hour clock).
pub fn system_locale() -> Option<String> {
    sys_locale::get_locale()
        .map(|l| l.replace('_', "-"))
        .filter(|l| !l.is_empty() && l.len() <= 40 && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'))
}

pub type Emit = Arc<dyn Fn(&str, Value) + Send + Sync>;

type Out = Result<Value, BridgeError>;

/// Two conversations' messages as one, turn by turn: each turn starts at a person's message and goes by when it
/// was asked. Each list is already in order; a turn with no time goes with the turn before it.
fn interleaved(mine: Vec<Value>, theirs: Vec<Value>) -> Vec<Value> {
    fn turns(messages: Vec<Value>) -> Vec<(u64, Vec<Value>)> {
        let mut out: Vec<(u64, Vec<Value>)> = Vec::new();
        for m in messages {
            let starts = m["role"] == "user";
            match out.last_mut() {
                Some((_, turn)) if !starts => turn.push(m),
                _ => {
                    let at = m["at_ms"].as_u64().unwrap_or_else(|| out.last().map_or(0, |(at, _)| *at));
                    out.push((at, vec![m]));
                }
            }
        }
        out
    }
    let (mut a, mut b) = (turns(mine).into_iter().peekable(), turns(theirs).into_iter().peekable());
    let mut out = Vec::new();
    loop {
        let take_a = match (a.peek(), b.peek()) {
            (Some((x, _)), Some((y, _))) => x <= y,
            (Some(_), None) => true,
            (None, Some(_)) => false,
            (None, None) => break,
        };
        let next = if take_a { a.next() } else { b.next() };
        out.extend(next.map(|(_, t)| t).unwrap_or_default());
    }
    out
}

/// A language server's places outside the project asked about, named by the Code project they are in (a library beside
/// the app that uses it), so they can be opened there. Uses in files of no project are left out of a list of them;
/// a definition elsewhere stays, and opening it says it is not in the project.
fn named_places(code: &mobius_workspace::code::Code, kind: &str, mut answer: Value) -> Value {
    if let Some(places) = answer.get_mut("places").and_then(Value::as_array_mut) {
        places.retain_mut(|place| {
            let Some(path) = place.get("path").and_then(Value::as_str).filter(|p| Path::new(p).is_absolute()) else { return true };
            match code.place_of(Path::new(path)) {
                Some((project, path)) => {
                    place["project"] = json!(project);
                    place["path"] = json!(path);
                    true
                }
                None => !matches!(kind, "references" | "implementation" | "callers"),
            }
        });
    }
    answer
}

fn is_download_id(t: &str) -> bool {
    t.strip_prefix("dl-").is_some_and(|r| !r.is_empty() && r.len() <= 12 && r.bytes().all(|b| b.is_ascii_digit()))
}

fn is_tab_id(t: &str) -> bool {
    t.strip_prefix("tab-").is_some_and(|r| !r.is_empty() && r.len() <= 32 && r.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()))
}

/// A page area from the window: finite, not negative, and not absurdly large. Nothing means the page is hidden.
pub fn parse_bounds(v: &Value) -> Option<Bounds> {
    let n = |k: &str| v.get(k).and_then(Value::as_f64).filter(|x| x.is_finite());
    let (x, y, w, h) = (n("x")?, n("y")?, n("width")?, n("height")?);
    const MAX: f64 = 20_000.0;
    if w < 0.0 || h < 0.0 || w > MAX || h > MAX || x.abs() > MAX || y.abs() > MAX {
        return None;
    }
    Some(Bounds { x: x.round() as i32, y: y.round() as i32, width: w.round() as i32, height: h.round() as i32 })
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

/// Waits (a minute at most) until no checkpoint before a turn is still being taken.
fn wait_for_marks(marking: &(Mutex<u32>, std::sync::Condvar)) {
    wait_for_marks_at_most(marking, std::time::Duration::from_secs(60));
}

fn wait_for_marks_at_most(marking: &(Mutex<u32>, std::sync::Condvar), most: std::time::Duration) {
    let (count, done) = marking;
    let deadline = std::time::Instant::now() + most;
    let mut n = lock(count);
    while *n > 0 {
        let Some(left) = deadline.checked_duration_since(std::time::Instant::now()) else { break };
        n = done.wait_timeout(n, left).map(|(g, _)| g).unwrap_or_else(|e| e.into_inner().0);
    }
}

/// Whether a call from the window changes a file the person keeps, as a save or a rename in an app does. Looking,
/// exporting and what is kept outside the workspace do not.
fn edits_files(namespace: &str, method: &str) -> bool {
    const APPS: [&str; 36] = [
        "boards", "cad", "calendar", "cards", "circuits", "code", "contacts", "databases", "designs", "docs", "files", "forms", "media", "money", "motion", "notebooks", "notes", "paint", "papers", "pdf", "photos", "projects",
        "publish", "reading", "recordings", "research", "rooms", "scene", "sheets", "slides", "songs", "tasks", "type", "video", "views", "wiki",
    ];
    const EDITS: [&str; 25] = [
        "add", "attach", "clear", "compress", "copy", "create", "delete", "duplicate", "edit", "empty", "extract", "fill", "import", "keep", "move", "new", "putBack", "recover", "remove", "rename", "replace",
        "restore", "save", "set", "trash",
    ];
    // A verb is the whole name or its first word: "set" and "setViews", not "settle".
    let starts = |verb: &&str| method.strip_prefix(*verb).is_some_and(|rest| rest.is_empty() || rest.starts_with(|c: char| c.is_ascii_uppercase()));
    match (namespace, method) {
        // The Trash's list only looks and a file handed on stays as it is; a query may change rows, and says so only in its words.
        ("files", "trashList" | "copyOut") => false,
        ("databases", "query" | "linkNames" | "unlinkNames" | "linkBack") | ("ways", "keep") | ("sheets", "shift" | "charts" | "rules" | "styles" | "view" | "names") | ("tasks", "update") => true,
        _ => APPS.contains(&namespace) && EDITS.iter().any(|v| starts(v)),
    }
}

/// One less checkpoint being taken.
fn marked(marking: &(Mutex<u32>, std::sync::Condvar)) {
    let (count, done) = marking;
    let mut n = lock(count);
    *n = n.saturating_sub(1);
    done.notify_all();
}

/// A turn's moves for the window: each moved file's old path and new one.
/// What sync (with drives and with a Mobius server) needs from the rest of Mobius.
/// The Browser's stores, which sync rounds carry through the workspace's `browser` folder (browser_sync.rs).
struct BrowserPages {
    history: Arc<Mutex<History>>,
    bookmarks: Arc<Mutex<Bookmarks>>,
    browser: Arc<OnceLock<Arc<Browser>>>,
    /// What the stores held as the round began: put back after it only if they still hold that.
    started: Mutex<Option<(Vec<mobius_store::bookmarks::Bookmark>, Option<Vec<mobius_store::history::Entry>>)>>,
}

struct SyncHost {
    /// What each finished turn still waiting for Keep changed, by the checkpoints around it.
    ended_turns: Mutex<std::collections::HashMap<(String, String), Vec<String>>>,
    browser_pages: BrowserPages,
    data_dir: PathBuf,
    drives: Arc<crate::apps::files::drives::Drives>,
    contact_accounts: Arc<crate::apps::contacts::contact_accounts::ContactAccounts>,
    turn_history: Arc<crate::assistant::turn_history::TurnHistory>,
    emit: Emit,
    changed_outside: crate::assistant::mcp_server::Changed,
    /// The bridge, once this computer runs agent jobs (`mobius-runner`): jobs start through it.
    runner: Arc<std::sync::OnceLock<std::sync::Weak<Bridge>>>,
    calendar_accounts: Arc<crate::apps::calendar::calendar_accounts::Accounts>,
    /// Messages' accounts, for the team's chat that each sync round keeps.
    messages: Arc<crate::apps::messages::messages::Accounts>,
}

impl SyncHost {
    fn workspace(&self) -> mobius_workspace::files::Workspace {
        mobius_workspace::files::Workspace::new(self.data_dir.join("workspace"), self.data_dir.join("checkpoints"))
    }
}

/// Where `audio.*` tools read recordings: the workspace's files, and Music's songs rendered by Music's own engine.
struct HearingSource<'a> {
    workspace: &'a mobius_workspace::files::Workspace,
    songs: &'a mobius_workspace::notes::Notes,
    music: &'a crate::apps::music::music::Music,
    /// The listening model chosen in Settings (its address, key and model), when one is.
    listener: Option<(String, Option<String>, String)>,
    /// The listening model on this computer, when that is the one chosen.
    here: Option<Arc<crate::sound::sound_local::DeviceSound>>,
    /// The voice print model, when Speaker labels are set up.
    speaker_print: Option<std::path::PathBuf>,
}

impl crate::sound::hearing::Source for HearingSource<'_> {
    fn bytes(&self, path: &str, limit: u64) -> Result<Vec<u8>, String> {
        let file = self.workspace.locate(path).map_err(|_| format!("There is no file at {path}."))?;
        let size = std::fs::metadata(&file).map_err(|e| e.to_string())?.len();
        if size > limit {
            return Err(format!("{path} is too large to hear ({} MB).", size / 1_000_000));
        }
        std::fs::read(&file).map_err(|e| e.to_string())
    }

    fn song(&self, path: &str) -> Result<mobius_audio::wav::Sound, String> {
        let inner = path.strip_prefix("studio/").unwrap_or(path);
        let text = self.songs.read(inner).map_err(|_| format!("There is no song at {path}."))?.get("content").and_then(Value::as_str).unwrap_or_default().to_owned();
        self.music.render_sound(&text, inner, self.songs)
    }

    fn listen(&self, body: Value) -> Result<String, String> {
        let (address, key, model) = self.listener.as_ref().ok_or(crate::sound::hearing::NO_LISTENER)?;
        crate::sound::hearing::ask(address, key.as_deref(), model, body)
    }
    fn here(&self) -> bool {
        self.here.is_some()
    }
    fn listen_here(&self, asks: &[(Vec<u8>, String)]) -> Result<Vec<String>, String> {
        self.here.as_ref().ok_or(crate::sound::hearing::NO_LISTENER)?.listen(asks)
    }
    fn speaker_print(&self) -> Option<std::path::PathBuf> {
        self.speaker_print.clone()
    }
}

impl crate::apps::files::sync_pairs::SyncHost for SyncHost {
    fn drive(&self, id: &str) -> Result<Box<dyn crate::apps::files::drives::Drive>, String> {
        // A CardDAV address book syncs like a drive folder.
        if id.starts_with(crate::apps::contacts::contact_accounts::PREFIX) {
            return self.contact_accounts.drive(id);
        }
        self.drives.open(id)
    }
    fn drive_name(&self, id: &str) -> Option<String> {
        if id.starts_with(crate::apps::contacts::contact_accounts::PREFIX) {
            return self.contact_accounts.name(id);
        }
        self.drives.name(id)
    }
    fn root(&self) -> Result<PathBuf, String> {
        let root = self.data_dir.join("workspace");
        std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
        Ok(root)
    }
    fn held(&self, folder: &str, since: u64) -> Result<std::collections::HashSet<String>, String> {
        let workspace = self.workspace();
        let waiting: Vec<crate::assistant::turn_history::Turn> = self.turn_history.waiting(since).into_iter().map(|(_, t)| t).collect();
        crate::apps::files::drive_sync::held_paths(&waiting, folder, &|t| match &t.end {
            Some(end) => workspace.changed_between(&t.start, end),
            None => workspace.changed_since(&t.start),
        })
    }
    fn checkpoint(&self, reason: &str) -> Result<(), String> {
        self.workspace().mark(reason).map(|_| ())
    }
    fn changed(&self, pair: &crate::apps::files::sync_pairs::SyncPair, status: &crate::apps::files::sync_pairs::Status) {
        (self.emit)("mobius:drive-sync", json!({ "pair": pair.id, "status": status }));
    }
    fn brought_in(&self, paths: &[String]) {
        for path in paths {
            (self.changed_outside)(path);
        }
    }
}

/// The calendar a workspace path holds: `calendar/<name>.ics`, or a team calendar's `calendar/<name>/<name>.ics`.
fn calendar_of_path(path: &str) -> Option<&str> {
    let rest = path.strip_prefix("calendar/")?.strip_suffix(".ics")?;
    match rest.split_once('/') {
        None => Some(rest),
        Some((dir, name)) if dir == name => Some(name),
        Some(_) => None,
    }
}

#[cfg(test)]
mod calendar_path_tests {
    #[test]
    fn a_team_calendars_file_is_its_calendar_and_nothing_else_in_its_folder_is() {
        assert_eq!(super::calendar_of_path("calendar/Work.ics"), Some("Work"));
        assert_eq!(super::calendar_of_path("calendar/Team/Team.ics"), Some("Team"));
        assert_eq!(super::calendar_of_path("calendar/Team/Other.ics"), None);
        assert_eq!(super::calendar_of_path("calendar/Team/notes.md"), None);
        assert_eq!(super::calendar_of_path("docs/Team.ics"), None);
    }
}

impl crate::sync::server_sync::Host for SyncHost {
    fn root(&self) -> Result<PathBuf, String> {
        crate::apps::files::sync_pairs::SyncHost::root(self)
    }
    fn held(&self, folder: &str, since: u64) -> Result<std::collections::HashSet<String>, String> {
        crate::apps::files::sync_pairs::SyncHost::held(self, folder, since)
    }
    /// Reads what each waiting turn changed once, not once for each folder: a round runs at every save.
    fn held_everywhere(&self, since: u64) -> Result<std::collections::HashSet<String>, String> {
        let workspace = self.workspace();
        let waiting: Vec<crate::assistant::turn_history::Turn> = self.turn_history.waiting(since).into_iter().map(|(_, t)| t).collect();
        let mut ended = lock(&self.ended_turns);
        ended.retain(|(start, end), _| waiting.iter().any(|t| t.start == *start && t.end.as_ref() == Some(end)));
        let mut held = std::collections::HashSet::new();
        for turn in &waiting {
            let files = match &turn.end {
                // What a finished turn changed stays the same.
                Some(end) => {
                    let key = (turn.start.clone(), end.clone());
                    if !ended.contains_key(&key) {
                        ended.insert(key.clone(), workspace.changed_between(&turn.start, end)?);
                    }
                    ended[&key].clone()
                }
                None => workspace.changed_since(&turn.start)?,
            };
            held.extend(files.into_iter().map(|p| p.replace('\\', "/")).filter(|p| !turn.kept(p)));
        }
        Ok(held)
    }
    fn checkpoint(&self, reason: &str) -> Result<(), String> {
        crate::apps::files::sync_pairs::SyncHost::checkpoint(self, reason)
    }
    fn changed(&self, status: &Value) {
        (self.emit)("mobius:server-sync", status.clone());
    }
    fn brought_in(&self, paths: &[String]) {
        crate::apps::files::sync_pairs::SyncHost::brought_in(self, paths);
    }
    fn present(&self, presence: &Value) {
        (self.emit)("mobius:presence", presence.clone());
    }
    fn before_round(&self, root: &std::path::Path) {
        let p = &self.browser_pages;
        let bookmarks = lock(&p.bookmarks).list(usize::MAX);
        let history = { let h = lock(&p.history); h.enabled().then(|| h.list(usize::MAX)) };
        let tabs: Vec<(String, String)> = p.browser.get().map(|b| b.list().into_iter().map(|(_, url, title, _)| (url, title)).collect()).unwrap_or_default();
        let sync = crate::apps::browser::browser_sync::Sync::new(root, &self.data_dir);
        let device = crate::apps::browser::browser_sync::device_id(&self.data_dir);
        match sync.send(&bookmarks, history.as_deref(), &device, &crate::apps::browser::browser_sync::device_name(), &tabs, now_ms()) {
            Ok(()) => *lock(&p.started) = Some((bookmarks, history)),
            Err(e) => eprintln!("[sync] the Browser's pages weren't written for the round: {e}"),
        }
    }
    fn after_round(&self, root: &std::path::Path) {
        let p = &self.browser_pages;
        let Some((bookmarks_then, history_then)) = lock(&p.started).take() else { return };
        let sync = crate::apps::browser::browser_sync::Sync::new(root, &self.data_dir);
        let Ok((bookmarks, history)) = sync.take(&bookmarks_then, history_then.as_deref()) else { return };
        // A store changed while the round ran keeps its change; the next round sends it and brings the rest.
        {
            let mut store = lock(&p.bookmarks);
            if store.list(usize::MAX) == bookmarks_then && store.replace(&bookmarks) {
                (self.emit)("mobius:bookmarks-changed", Value::Null);
            }
        }
        if let (Some(history), Some(then)) = (history, history_then) {
            let mut store = lock(&p.history);
            if store.list(usize::MAX) == then && store.replace(&history) {
                (self.emit)("mobius:history-changed", Value::Null);
            }
        }
    }
    /// Busy times from every calendar the person has here, the ones mirrored from their accounts too.
    fn busy_times(&self, name: &str, account: &str) -> Option<String> {
        let calendar = mobius_workspace::calendar::Calendar::new(self.data_dir.join("workspace"), self.data_dir.join("checkpoints"));
        calendar.set_mirrors(self.calendar_accounts.mirrors(&calendar.local_calendars()));
        calendar.busy_ics(name, account, crate::sync::server_sync::BUSY_DAYS, chrono::Local::now().date_naive()).ok()
    }
    fn team_chat(&self, chat: &crate::apps::messages::team_chat::TeamChat) -> Result<Option<String>, String> {
        self.messages.team_chat(chat)
    }
    fn left_team_chat(&self, user: &str) {
        self.messages.leave_team_chat(user);
    }
    fn start_job(&self, id: &str, job: &mobius_sync::job::Job) -> Result<Option<String>, String> {
        let bridge = self.runner.get().and_then(std::sync::Weak::upgrade).ok_or("This computer doesn't run jobs.")?;
        bridge.start_job(id, job)
    }
    fn undo_job(&self, job: &mobius_sync::job::Job) -> Result<(), String> {
        let checkpoint = job.checkpoint.as_deref().ok_or("nothing was kept from before it")?;
        if job.changed.is_empty() {
            return Ok(());
        }
        self.workspace().restore_paths(checkpoint, &job.changed)
    }
}

/// A job's turn on a runner, until it ends.
struct JobTurn {
    job: String,
    /// The turn's last words so far.
    last: String,
    /// It stopped at a step that always asks: what.
    asked: Option<String>,
}

/// A stretch of a turn when the person had control: from the checkpoint as they took over to the one as they handed
/// back (none while they still have it, or when the turn ended before they did).
struct Yours {
    turn: String,
    from: String,
    to: Option<String>,
    /// How many of the turn's changing steps came before the hand back: the next one starts from `to`, not from the
    /// step before the person's stretch, so what they changed is never counted as that step's.
    steps_before_back: usize,
}

/// A checkpoint taken after one step of a turn: the turn it is part of (its start), the call, and the step's end.
#[derive(Clone)]
struct StepMark {
    turn: String,
    call: String,
    tool: String,
    /// How many calls of the turn with the same id and tool came before it.
    nth: usize,
    /// None for a call that changes nothing in the workspace.
    after: Option<String>,
    /// Put back already: listed as such, and not put back twice.
    undone: bool,
    /// The files its Undo put back: no longer the turn's change, even once the person edits them after.
    put_back: Vec<String>,
}

/// Whether a tool may change the workspace, so its step gets a checkpoint of its own after it. Reading calls (named
/// like `files.read` or `tasks.list`), checks and looks (`look.check`, `audio.picture`), showing things (`show.*`),
/// the browser's, the web's, other programs' (MCP) tools and computer control do not. A checkpoint costs about 0.3 s
/// even on a small workspace (measured on Andrew's PC), so a Live turn of twenty clicks lost six seconds to them; what
/// another program saves into the workspace is still in the turn's own changes, which end with a checkpoint.
fn may_change_workspace(tool: &str) -> bool {
    let verb = tool.rsplit('.').next().unwrap_or(tool);
    let reading = matches!(verb, "read" | "list" | "search" | "get" | "find" | "now" | "output" | "status" | "tabs" | "info" | "query" | "preview");
    let looking = matches!(verb, "check" | "look" | "calc" | "analyze" | "picture" | "listen" | "free" | "suggest" | "similar" | "compare" | "everything");
    let elsewhere = ["browser.", "web.", "computer.", "show."].iter().any(|p| tool.starts_with(p));
    !(reading || looking || elsewhere || mobius_mcp::hub::is_mcp_tool(tool))
}

/// An app's top workspace folder as a Keep names it, such as `tasks/`.
fn is_app_folder(v: &str) -> bool {
    v.len() <= 64 && v.ends_with('/') && v[..v.len() - 1].bytes().all(|b| b.is_ascii_lowercase() || b == b'-') && v.len() > 1
}

/// A turn's moves for the window: each moved file's old path and new one.
fn moves_json(moves: &[(String, String)]) -> Value {
    moves.iter().map(|(from, to)| json!({ "from": from, "to": to })).collect()
}

/// What a turn changed, for the window: its diff, plus the moves of files checkpoints leave out (archives, videos),
/// both paths in `files` and paired in `moves` like any other move, so a tidy is counted file by file.
fn turn_changes(diff: mobius_workspace::checkpoints::Diff, left_out: Vec<(String, String)>) -> (Vec<String>, Value) {
    let mut files = diff.files;
    let mut moves = diff.moves;
    for (from, to) in left_out {
        files.push(from.clone());
        files.push(to.clone());
        moves.push((from, to));
    }
    let moves = moves_json(&moves);
    (files, moves)
}

/// Says in the log when something the turn or the window waits on took long (a second or more), so a slow step on a
/// slow computer can be told from one that hangs.
fn slow(what: &str, step: &str, started: std::time::Instant) {
    // MOBIUS_SLOW_MS lowers the bar, to see every step when looking into one (0 logs them all).
    static BAR: OnceLock<u64> = OnceLock::new();
    let bar = *BAR.get_or_init(|| std::env::var("MOBIUS_SLOW_MS").ok().and_then(|v| v.parse().ok()).unwrap_or(1000));
    let took = started.elapsed();
    if took.as_millis() >= u128::from(bar) {
        eprintln!("[slow] {what} {step}: {} ms", took.as_millis());
    }
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

/// A folder is only emptied when it sits well below the top of a drive or the home folder: a mistaken setting must never
/// turn "remove my data" into "remove my documents".
pub fn is_safe_to_empty(dir: &std::path::Path) -> bool {
    // At least three folders below the top (C:/Users/me/x, /home/me/x): a drive letter and the root do not count,
    // so the rule is the same on Windows and elsewhere.
    let named = dir.components().filter(|c| matches!(c, std::path::Component::Normal(_))).count();
    dir.is_absolute() && named >= 3 && !dir.components().any(|c| matches!(c, std::path::Component::ParentDir))
}

fn ok(extra: Value) -> Value {
    let mut v = json!({ "ok": true });
    if let (Some(a), Some(b)) = (v.as_object_mut(), extra.as_object()) {
        a.extend(b.clone());
    }
    v
}

/// A Model call that could not be done, as notes calls say it (`message`), so the window shows why.
fn cad_failed(message: impl Into<String>) -> Value {
    json!({ "ok": false, "message": message.into() })
}

/// The quick model as the agent is told it, when the model running on this computer is the one chosen and has loaded.
/// One that rests counts: the core loads it again when it is asked, and has the chat model answer meanwhile.
fn quick_from(runtime: &Value, id: &str) -> Option<QuickModel> {
    if runtime["modelId"] != id || !matches!(runtime["state"].as_str(), Some("ready" | "resting" | "waking")) {
        return None;
    }
    let text = |k: &str| runtime[k].as_str().map(str::to_owned);
    Some(QuickModel { base_url: text("baseUrl")?, model: text("model")?, key: None, here: true })
}

fn failed(message: impl Into<String>) -> Value {
    json!({ "ok": false, "error": message.into() })
}

/// The PDF app's folder that Save as PDF keeps pages in.
const SAVED_PDFS: &str = "Saved";

/// Things only the window system can do.
pub trait Dialogs: Send + Sync {
    /// Ask the person to choose a text file. `None` when they cancel.
    fn pick_text_file(&self) -> Option<PathBuf>;
    /// Ask the person to choose a folder on this computer. `None` when they cancel, or where there is no such dialog.
    fn pick_folder(&self) -> Option<PathBuf> {
        None
    }
    /// Ask the person to choose a KeePass vault (`.kdbx`). `None` when they cancel, or where there is no such dialog.
    fn pick_vault(&self) -> Option<PathBuf> {
        None
    }
    /// Ask the person to choose a password list another app exported (`.csv`). `None` when they cancel, or where there is no such dialog.
    fn pick_password_list(&self) -> Option<PathBuf> {
        None
    }
    /// Ask the person to choose a vault's key file (any file). `None` when they cancel, or where there is no such dialog.
    fn pick_key_file(&self) -> Option<PathBuf> {
        None
    }
    /// Ask the person where a new vault's key file goes (`<name>.keyx`). `None` when they cancel, or where there is no such dialog.
    fn save_key_file(&self, _name: &str) -> Option<PathBuf> {
        None
    }
    fn open_path(&self, path: &Path);
    fn show_path(&self, path: &Path);
    /// Stop a download that is being saved at `path`.
    fn cancel_download(&self, path: &Path);
    /// Whether a Mobius window has the focus; notices are for when it does not.
    fn window_focused(&self) -> bool;
    /// Tell the person something, outside the window.
    fn show_notice(&self, notice: &Notice);
    /// The system's way of stopping the computer sleeping.
    fn awake_blocker(&self) -> Box<dyn Blocker>;
    /// The system's global shortcut registration.
    fn shortcut_registrar(&self) -> Box<dyn Registrar>;
    /// Show the window and give it the keyboard (unless a test has asked for it to stay hidden).
    fn bring_forward(&self);
    /// Open the launcher in its own small window over whatever app is in front. Without one, Mobius comes forward.
    fn show_launcher(&self) {
        self.bring_forward();
    }
    /// The window's own page laid out for paper (its print styles, as Print shows it), as PDF bytes. `None` where the
    /// window cannot make one; the window then opens the system's print dialog instead.
    fn window_pdf(&self) -> Option<Vec<u8>> {
        None
    }
}

/// The launcher's key in these preferences: its default when they were saved before it existed.
fn launcher_binding_in(preferences: &Value) -> String {
    binding_in(preferences, "launcherAnywhere")
}

/// One action's keys from the preferences, at its default when the preferences predate it.
fn binding_in(preferences: &Value, action: &str) -> String {
    let bindings = preferences.get("keybindings").cloned().unwrap_or(Value::Null);
    mobius_store::keys::renew(&bindings).get(action).and_then(Value::as_str).unwrap_or("").to_owned()
}

/// A turn whose answer an agent posts in the local space.
struct SpaceTurn {
    bot: String,
    /// Put first (a scheduled request's name).
    title: Option<String>,
    /// The turn's last words so far.
    last: String,
}

/// A turn asked for with "@Mobius" in a Messages conversation (room_ask.rs): its answer goes to that conversation.
#[derive(Clone)]
struct RoomTurn {
    account: String,
    room: String,
    /// The thread it answers in: the asking message, or the thread it was asked in.
    thread: String,
    asker: String,
    /// The turn's last words so far.
    last: String,
}

pub struct Bridge {
    engine: std::sync::OnceLock<String>,
    endpoints: Mutex<crate::model::endpoints::Endpoints>,
    archive: Mutex<mobius_store::archive::Archive>,
    last_notice: Mutex<Option<(String, std::time::Instant)>>,
    /// The words of the newest letters, which never change, so Second look reads each file once and not at every pause.
    letters: Mutex<std::collections::HashMap<String, String>>,
    models: OnceLock<Arc<crate::model::models::Models>>,
    /// The memory AI models hold on the graphics card (model_memory.rs).
    model_memory: Arc<crate::model::model_memory::ModelMemory>,
    quick: Mutex<Option<QuickEntry>>,
    /// The launcher's key that works from anywhere on the computer (Ctrl+Space unless changed).
    launcher_key: Mutex<Option<QuickEntry>>,
    /// Talk from anywhere: starts or stops Talk mode in the Mobius panel, leaving Mobius where it is.
    talk_key: Mutex<Option<QuickEntry>>,
    live_key: Mutex<Option<QuickEntry>>,
    probe: OnceLock<ProbeFn>,
    keep_awake: Mutex<Option<KeepAwake>>,
    notices: Mutex<Vec<Value>>,
    last_downloads: Mutex<Value>,
    quit: OnceLock<Arc<dyn Fn() + Send + Sync>>,
    /// The window system's side of Mobius using the computer (computer.rs). Set by the shell where it can.
    computer: OnceLock<Arc<dyn crate::computer_use::computer::Computer>>,
    /// A job the person shows Mobius Live once.
    watching: crate::computer_use::watching::Watching,
    /// The conversation whose turn last acted in another program, and when: the person's own mouse or keys pause it.
    /// Also whether they already took over since, so a stream of mouse moves pauses it once.
    computer_acting: Mutex<Option<(String, std::time::Instant, bool)>>,
    /// Set only for tests: the hooks that let a test talk to the core directly.
    test_hooks: std::sync::atomic::AtomicBool,
    status_history: Mutex<Vec<String>>,
    downloads: Mutex<Downloads>,
    browser: Arc<OnceLock<Arc<Browser>>>,
    dialogs: OnceLock<Arc<dyn Dialogs>>,
    core: Arc<CoreProcess>,
    agent: AgentService,
    data_dir: PathBuf,
    /// The folder of real files the assistant's file tools work in.
    workspace: mobius_workspace::files::Workspace,
    /// The workspace's web pages, served to the Browser on this computer.
    pages: Arc<crate::apps::browser::pages::Pages>,
    /// For each conversation, the checkpoint taken when its last turn began: what that turn changed, and the way back.
    turn_marks: Arc<Mutex<std::collections::HashMap<String, String>>>,
    /// Agent jobs running here, by conversation (a runner only).
    job_turns: Arc<Mutex<std::collections::HashMap<String, JobTurn>>>,
    runner: Arc<std::sync::OnceLock<std::sync::Weak<Bridge>>>,
    /// For each conversation, the checkpoint after each step of its last turn that may have changed the workspace, so
    /// each step's changes can be listed and put back on their own.
    step_marks: Arc<Mutex<std::collections::HashMap<String, Vec<StepMark>>>>,
    /// While the person had control of a turn (took over, or typed in the app Mobius worked in): what they change then
    /// is theirs, never the turn's to list or put back.
    yours: Mutex<std::collections::HashMap<String, Vec<Yours>>>,
    /// Checkpoints being taken before a turn: the turn's tools wait for them, so the model is asked at once.
    marking: Arc<(Mutex<u32>, std::sync::Condvar)>,
    /// The turns' checkpoints (a turn's start, each step, its end), taken one after another in the order they were
    /// asked for, on one thread of their own. Each is counted in `marking` until taken.
    mark_queue: std::sync::mpsc::Sender<Box<dyn FnOnce() + Send>>,
    /// Turns whose end checkpoint is still being taken. What a turn changed is read once it is saved: from the two
    /// saved states, a quick comparison, rather than a second look at the whole folder racing the first for git.
    ending: Arc<(Mutex<u32>, std::sync::Condvar)>,
    /// End checkpoints not yet taken. What the person changes in an app waits for them (`edits_files`), or a change made
    /// in the moment after a turn would be counted as the turn's, and its Discard would lose it.
    end_marks: Arc<(Mutex<u32>, std::sync::Condvar)>,
    /// Every turn's checkpoints, not only the last, so older turns can be looked at and put back too.
    turn_history: Arc<crate::assistant::turn_history::TurnHistory>,
    /// The last rewind, so it can be undone: its conversation, the checkpoint before it, and the turns it took out.
    rewound: Mutex<Option<(String, String, Vec<crate::assistant::turn_history::Turn>)>>,
    /// The tabs a running task uses, and the conversation each belongs to.
    tab_drivers: Mutex<std::collections::HashMap<String, String>>,
    /// Tools from other programs the person set up (MCP servers).
    mcp: Arc<crate::assistant::mcp::McpState>,
    notes: mobius_workspace::notes::Notes,
    docs: mobius_workspace::notes::Notes,
    papers: mobius_workspace::papers::Papers,
    slides: mobius_workspace::notes::Notes,
    designs: mobius_workspace::notes::Notes,
    boards: mobius_workspace::notes::Notes,
    /// Page layout's publications: JSON files of pages and frames in `publish/<folder>/<name>.json`, pictures beside them.
    publish: mobius_workspace::notes::Notes,
    /// Motion's compositions: JSON files of layers and keyframes in `motion/<folder>/<name>.json`, pictures beside them.
    motion: mobius_workspace::notes::Notes,
    /// Model's parts: JSON files of shapes in `cad/<folder>/<name>.json` (cad.rs builds them with Manifold), exports beside them.
    cad: mobius_workspace::notes::Notes,
    /// 3D's 3D scenes: JSON files of objects, lights and cameras in `scene/<folder>/<name>.json`, pictures beside them.
    scene: mobius_workspace::notes::Notes,
    /// Circuits: JSON files of parts and the wires between them in `circuits/<folder>/<circuit>.json`.
    circuits: mobius_workspace::notes::Notes,
    /// Rooms' homes: JSON files of walls, doors, windows and room names in `rooms/<folder>/<home>.json`, exports beside them.
    rooms: mobius_workspace::notes::Notes,
    /// The Notebook app's notebooks: Jupyter files (`.ipynb`) in `notebooks/<folder>/<name>.ipynb`; cells run in the
    /// kernels of `notebooks` (Python or Node on this computer), in the notebook's folder.
    notebook_pages: mobius_workspace::notes::Notes,
    /// Money (Apps lead): books in `money/<folder>/<book>.json`, each year's transactions beside it as CSV.
    money: mobius_workspace::notes::Notes,
    /// Forms (Apps lead): forms in `forms/<folder>/<form>.json`, the answers one CSV beside each (`<form> files/answers.csv`).
    forms: mobius_workspace::notes::Notes,
    /// Cards (Apps lead): flashcard decks in `cards/<folder>/<deck>.json`, every review one row of `<deck> files/reviews.csv`.
    cards: mobius_workspace::notes::Notes,
    /// Type (Apps lead): typefaces in `type/<folder>/<family>.json`; the fonts they export go beside each in `<family> files/`.
    typefaces: mobius_workspace::notes::Notes,
    /// PDF (Apps lead): PDFs kept as they are in `pdf/<folder>/<file>.pdf`, read and written whole by the window.
    pdfs: mobius_workspace::notes::Notes,
    /// Mobius's answers for PDFs' fields, by the PDF's path in PDF's folder, until the PDF app takes them.
    pdf_fills: Mutex<std::collections::HashMap<String, serde_json::Map<String, Value>>>,
    /// Pictures of scenes Mobius asked for (`scene.look`) that the window is drawing, each with who waits for it.
    scene_looks: Mutex<std::collections::HashMap<String, std::sync::mpsc::Sender<Value>>>,
    /// Media (Apps lead): the person's films, music, podcasts and audiobooks, in folders they added; `media/library.json`.
    media: crate::apps::media::media_lib::MediaLib,
    /// Passwords (Apps lead): KeePass vaults kept outside the workspace; the open one is held here until it locks.
    passwords: Arc<crate::apps::passwords::passwords::Passwords>,
    /// The Views app's dashboards: JSON files of tiles in `views/<folder>/<view>.json`.
    views: mobius_workspace::notes::Notes,
    research: mobius_workspace::notes::Notes,
    reading: mobius_workspace::notes::Notes,
    /// The Wiki app's pages, and the changes offered to it that wait.
    wiki: mobius_workspace::notes::Notes,
    wiki_incoming: crate::apps::notes::wiki::Incoming,
    projects: crate::spaces::projects::Projects,
    /// Second copies of what a space holds, being tried (Try it both ways): the one the window shows, the one each
    /// chat's turn works in, and the workbooks of the last one used.
    ways: mobius_workspace::ways::Ways,
    way_showing: Mutex<Option<String>>,
    turn_ways: Mutex<std::collections::HashMap<String, String>>,
    way_sheets: Mutex<Option<(String, Arc<mobius_workspace::sheets::Sheets>)>>,
    /// One live copy of each document open in some tab or window (live_docs.rs).
    live: crate::sync::live_docs::LiveDocs,
    databases: crate::apps::database::database::Databases,
    songs: mobius_workspace::notes::Notes,
    /// Music's own sound engine.
    music: crate::apps::music::music::Music,
    /// The local Mobius space's homeserver, fetched and started the first time the space opens.
    homeserver: Arc<crate::apps::messages::homeserver::Homeserver>,
    /// Listening on this computer with Whisper, downloaded the first time it is set up in Settings, Voice.
    device_voice: Arc<crate::sound::voice_local::DeviceVoice>,
    /// The clip Video is writing captions from.
    clip_sound: crate::apps::video::video_listen::ClipSound,
    /// Making sounds on this computer: the sound program and model, downloaded on request (sound_local.rs).
    device_sound: Arc<crate::sound::sound_local::DeviceSound>,
    /// Loops on this computer: the same add-on's ace-server and ACE-Step's models (sound_local.rs).
    device_loop: Arc<crate::sound::sound_local::DeviceSound>,
    /// Stems on this computer: the add-on's stem splitter and Demucs's weights (sound_local.rs, stems.rs).
    device_stems: Arc<crate::sound::sound_local::DeviceSound>,
    device_singer: Arc<crate::sound::sound_local::DeviceSound>,
    device_sing: Arc<crate::sound::sound_local::DeviceSound>,
    /// The Studio voice: MOSS reading aloud on this computer's NVIDIA card.
    device_studio: Arc<crate::sound::sound_local::DeviceSound>,
    /// The listening model on this computer (Settings, AI model, Hearing).
    device_listener: Arc<crate::sound::sound_local::DeviceSound>,
    /// Pictures and shots on this computer (Photo's Make pictures, Video's Make a shot): one program, two models.
    device_pictures: Arc<crate::sound::sound_local::DeviceSound>,
    device_clips: Arc<crate::sound::sound_local::DeviceSound>,
    device_models: Arc<crate::sound::sound_local::DeviceSound>,
    /// While the Studio voice loads in the background.
    studio_warming: Arc<std::sync::atomic::AtomicBool>,
    /// A meeting heard from the microphone, in parts the window has written down.
    meetings: crate::apps::notes::meeting::Meetings,
    photos: mobius_workspace::photos::Photos,
    paint: mobius_workspace::paint::Paint,
    skills: mobius_workspace::skills::Skills,
    video: mobius_workspace::video::Video,
    recordings: mobius_workspace::recordings::Recordings,
    sheets: mobius_workspace::sheets::Sheets,
    code: mobius_workspace::code::Code,
    /// Commands left running in Code projects.
    processes: crate::apps::code::code_processes::Processes,
    /// The Terminal app's real terminals (terminal_pty.rs): the person's own, never the agent's.
    terminals: crate::apps::code::terminal_pty::Terminals,
    /// Language servers on this computer, one per Code project and language.
    languages: crate::apps::code::code_lsp::Languages,
    /// Each Code project's debugging session (code_debug.rs).
    debugger: crate::apps::code::code_debug::Debugger,
    notebooks: crate::apps::code::code_notebook::Notebooks,
    /// The person's own language servers and debuggers (code_tools.rs).
    code_tools: Arc<crate::apps::code::code_tools::Tools>,
    /// Snippets (and later colours and themes) from Open VSX extensions (code_extensions.rs).
    code_extensions: Arc<crate::apps::code::code_extensions::Extensions>,
    /// The test command of each Code project, which only the person sets.
    code_tests: crate::apps::code::code_tests::TestCommands,
    /// Code's preview servers: a project's folder on this computer only (code_preview.rs).
    code_previews: crate::apps::code::code_preview::Previews,
    tasks: mobius_workspace::tasks::Tasks,
    contacts: mobius_workspace::contacts::Contacts,
    calendar: mobius_workspace::calendar::Calendar,
    calendar_accounts: Arc<crate::apps::calendar::calendar_accounts::Accounts>,
    /// The Messages app's accounts (Slack), read and sent through as the person.
    messages: Arc<crate::apps::messages::messages::Accounts>,
    /// Folders on the person's own servers (WebDAV), opened from Files.
    drives: Arc<crate::apps::files::drives::Drives>,
    /// Watches the "This computer" folders so Files refreshes when another app changes them.
    place_watcher: Mutex<Option<::notify::RecommendedWatcher>>,
    /// The Code app's projects, watched for changes other apps make (another editor, git).
    code_watcher: Mutex<Option<crate::apps::code::code_watch::CodeWatch>>,
    /// Linked Code folders (outside the workspace), each watched on its own: name -> (folder, watch).
    code_linked_watchers: Mutex<std::collections::BTreeMap<String, (PathBuf, Option<crate::apps::code::code_watch::CodeWatch>)>>,
    /// Files picked on Google Drive, opened from Files (`drive.file` only).
    google_drive: Mutex<Arc<crate::apps::files::google_drive::GoogleDrive>>,
    /// Google and Microsoft accounts signed in to once for several apps (Settings › Accounts).
    identities: Arc<crate::sign_in::identities::Identities>,
    /// Workspace folders synced with a folder on a drive.
    syncs: Arc<crate::apps::files::sync_pairs::Syncs>,
    /// Docs and Notes kept the same on every computer through a Mobius server (docs/design/mobius-server.md).
    server_sync: Arc<crate::sync::server_sync::ServerSync>,
    /// The phones the person connected (docs/design/phone.md).
    phone: Arc<crate::sync::phone::PhoneLink>,
    /// Address books on CardDAV servers, each synced with its folder under `contacts/`.
    contact_accounts: Arc<crate::apps::contacts::contact_accounts::ContactAccounts>,
    mail: Arc<crate::apps::mail::store::Mail>,
    /// What Mobius remembers about the person between conversations.
    memory: crate::assistant::memory::Memory,
    /// Requests to make at times of day.
    schedules: crate::assistant::schedules::Schedules,
    providers: Arc<crate::model::providers::Providers>,
    /// Settings, Usage: the tokens each model call used, and the price list that estimates what they cost.
    usage: Arc<crate::model::usage::UsageBook>,
    prices: Arc<crate::model::usage::PriceList>,
    /// Off in the tests, which must not reach the internet.
    fetch_prices: bool,
    /// For each conversation, the app its last message was sent from ("mail"), so its use is counted there.
    sent_from: Mutex<std::collections::HashMap<String, String>>,
    /// Turns whose answer goes to the local space, by conversation: the agent, a line to put first, and its last words.
    space_turns: Arc<Mutex<std::collections::HashMap<String, SpaceTurn>>>,
    room_turns: Arc<Mutex<std::collections::HashMap<String, RoomTurn>>>,
    /// Small questions a tool is asking the model all at once (`ask_each`), waiting for their answers.
    asks: crate::assistant::ask_each::Asks,
    /// Signing in to a gateway that hands out a key (OpenRouter); tests point it at a pretend site.
    key_sign_in: Mutex<Arc<crate::sign_in::key_sign_in::KeySignIn>>,
    hf_sign_in: Mutex<Arc<crate::sign_in::device_sign_in::DeviceSignIn>>,
    copilot: Arc<crate::sign_in::copilot_account::CopilotAccount>,
    copilot_command: Mutex<Option<PathBuf>>,
    /// Conversations with Google Antigravity, the second agent.
    antigravity: Arc<crate::model::antigravity::Antigravity>,
    /// This bridge, once it is shared: Antigravity's turns run on threads of their own and report back through it.
    me: OnceLock<std::sync::Weak<Bridge>>,
    /// The Claude Code CLI to use; tests set a fake one.
    claude_command: Mutex<Option<PathBuf>>,
    /// Other apps using Mobius's tools over MCP.
    mcp_server: crate::assistant::mcp_server::McpServer,
    /// The ChatGPT sign-in; tests point it at a pretend OpenAI.
    chatgpt: Arc<Mutex<Arc<crate::sign_in::chatgpt::ChatGpt>>>,
    secrets: Arc<dyn Secrets>,
    /// For tests: what a sign-in would have opened, instead of opening a window.
    signed_in_with: Mutex<Vec<String>>,
    emit: Emit,
    appearance: Mutex<Settings>,
    preferences: Mutex<Settings>,
    bots: Mutex<Bots>,
    history: Arc<Mutex<History>>,
    bookmarks: Arc<Mutex<Bookmarks>>,
    /// What web pages may use (camera, microphone, screen, location, notifications), per site.
    site_permissions: Mutex<crate::apps::browser::site_permissions::SitePermissions>,
    grant_taker: OnceLock<Box<dyn Fn(&str, &[String]) + Send + Sync>>,
    /// What pages ask the person in a box (alert, confirm, prompt, leave this page, sign in), waiting on the strip.
    page_asks: Mutex<crate::apps::browser::page_asks::PageAsks>,
    /// A web page's right-click menu, shown as Mobius's own.
    page_menus: Mutex<crate::apps::browser::page_menus::PageMenus>,
    /// The Browser's own settings (privacy, downloads, zoom, spelling), kept in `browser_settings_file`.
    browser_settings: Mutex<crate::apps::browser::browser_settings::BrowserSettings>,
    browser_settings_file: PathBuf,
    /// Held while they are changed and applied.
    browser_settings_turn: Mutex<()>,
    /// Ads and trackers in the Browser's tabs, blocked when the person asks for it.
    ad_block: Arc<crate::apps::browser::ad_block::AdBlock>,
    /// The computer's Downloads folder, for when no folder of the person's is chosen.
    default_downloads_dir: Mutex<Option<PathBuf>>,
    browser_hooks: OnceLock<BrowserHooks>,
}

/// How the page engine is told of the Browser's settings: `apply` sets Chromium profile settings while it runs (the
/// shell also writes them before Chromium starts), and `clear` clears cookies and site data or cached files now.
pub struct BrowserHooks {
    pub apply: Box<dyn Fn(Vec<(String, Value)>) + Send + Sync>,
    pub clear: Box<dyn Fn(crate::apps::browser::browser_settings::Clear) -> Result<(), String> + Send + Sync>,
}

/// At most this many agent runs start from one look at new mail, so a flood of mail cannot start a flood of runs.
const MAX_TRIGGERED_RUNS: usize = 5;

impl Bridge {
    pub fn new(core: Arc<CoreProcess>, data_dir: PathBuf, emit: Emit, secrets: Arc<dyn Secrets>) -> Bridge {
        // A new install starts with the everyday apps and adds the rest from Abilities; one that was already in use
        // keeps every app it had.
        // The end-to-end tests start fresh every time and use every app, unless one asks for a new install's.
        let testing = std::env::var_os("MOBIUS_TEST").is_some() && std::env::var_os("MOBIUS_TEST_NEW_INSTALL").is_none();
        let nothing_chosen = !data_dir.join("preferences.json").exists();
        let fresh = !testing && nothing_chosen && !data_dir.join("workspace").exists();
        let chatgpt = Arc::new(Mutex::new(Arc::new(crate::sign_in::chatgpt::ChatGpt::new(crate::sign_in::chatgpt::ISSUER, crate::sign_in::chatgpt::API, secrets.clone()))));
        let calendar_accounts = Arc::new(crate::apps::calendar::calendar_accounts::Accounts::new(&data_dir, secrets.clone()));
        let agent = AgentService::new(core.clone(), data_dir.join("agent-settings.json"), secrets.clone());
        let source = chatgpt.clone();
        agent.add_token_source(crate::model::providers::CHATGPT_ADDRESS, Arc::new(move || lock(&source).clone().access_token()));
        let copilot = Arc::new(crate::sign_in::copilot_account::CopilotAccount::new(secrets.clone()));
        let account = copilot.clone();
        agent.add_token_source(crate::model::providers::COPILOT_ADDRESS, Arc::new(move || Ok(account.token())));
        let notes_emit = emit.clone();
        // A workspace file changed outside the apps (through Mobius's MCP server, or brought in by sync): the app
        // showing it reads it again.
        let changed_outside: crate::assistant::mcp_server::Changed = Arc::new(move |path: &str| {
                if let Some(page) = path.replace('\\', "/").strip_prefix("notes/") {
                    notes_emit("mobius:notes-changed", json!({ "path": page, "by": "another app" }));
                }
                if let Some(doc) = path.replace('\\', "/").strip_prefix("docs/") {
                    notes_emit("mobius:docs-changed", json!({ "path": doc, "by": "another app" }));
                }
                if let Some(deck) = path.replace('\\', "/").strip_prefix("slides/") {
                    notes_emit("mobius:slides-changed", json!({ "path": deck, "by": "another app" }));
                }
                if let Some(song) = path.replace('\\', "/").strip_prefix("studio/") {
                    notes_emit("mobius:songs-changed", json!({ "path": song, "by": "another app" }));
                }
                if let Some(skill) = path.replace('\\', "/").strip_prefix("skills/").and_then(|p| p.split('/').next().map(str::to_owned)) {
                    notes_emit("mobius:skills-changed", json!({ "name": skill, "by": "another app" }));
                }
                if let Some(design) = path.replace('\\', "/").strip_prefix("designs/") {
                    notes_emit("mobius:designs-changed", json!({ "path": design, "by": "another app" }));
                }
                if let Some(board) = path.replace('\\', "/").strip_prefix("boards/") {
                    notes_emit("mobius:boards-changed", json!({ "path": board, "by": "another app" }));
                }
                if let Some(publication) = path.replace('\\', "/").strip_prefix("publish/") {
                    notes_emit("mobius:publish-changed", json!({ "path": publication, "by": "another app" }));
                }
                if let Some(composition) = path.replace('\\', "/").strip_prefix("motion/") {
                    notes_emit("mobius:motion-changed", json!({ "path": composition, "by": "another app" }));
                }
                if let Some(part) = path.replace('\\', "/").strip_prefix("cad/") {
                    notes_emit("mobius:cad-changed", json!({ "path": part, "by": "another app" }));
                }
                if let Some(scene) = path.replace('\\', "/").strip_prefix("scene/") {
                    notes_emit("mobius:scene-changed", json!({ "path": scene, "by": "another app" }));
                }
                if let Some(circuit) = path.replace('\\', "/").strip_prefix("circuits/") {
                    notes_emit("mobius:circuits-changed", json!({ "path": circuit, "by": "another app" }));
                }
                if let Some(home) = path.replace('\\', "/").strip_prefix("rooms/") {
                    notes_emit("mobius:rooms-changed", json!({ "path": home, "by": "another app" }));
                }
                if let Some(nb) = path.replace('\\', "/").strip_prefix("notebooks/") {
                    notes_emit("mobius:notebooks-changed", json!({ "path": nb, "by": "another app" }));
                }
                if let Some(book) = path.replace('\\', "/").strip_prefix("money/") {
                    notes_emit("mobius:money-changed", json!({ "path": book, "by": "another app" }));
                }
                if let Some(form) = path.replace('\\', "/").strip_prefix("forms/") {
                    notes_emit("mobius:forms-changed", json!({ "path": form, "by": "another app" }));
                }
                if let Some(deck) = path.replace('\\', "/").strip_prefix("cards/") {
                    notes_emit("mobius:cards-changed", json!({ "path": deck, "by": "another app" }));
                }
                if let Some(face) = path.replace('\\', "/").strip_prefix("type/") {
                    notes_emit("mobius:type-changed", json!({ "path": face, "by": "another app" }));
                }
                if let Some(file) = path.replace('\\', "/").strip_prefix("media/") {
                    notes_emit("mobius:media-changed", json!({ "path": file, "by": "another app" }));
                }
                if let Some(file) = path.replace('\\', "/").strip_prefix("pdf/") {
                    notes_emit("mobius:pdf-changed", json!({ "path": file, "by": "another app" }));
                }
                if let Some(view) = path.replace('\\', "/").strip_prefix("views/") {
                    notes_emit("mobius:views-changed", json!({ "path": view, "by": "another app" }));
                }
                if let Some(report) = path.replace('\\', "/").strip_prefix("research/") {
                    notes_emit("mobius:research-changed", json!({ "path": report, "by": "another app" }));
                }
                if let Some(article) = path.replace('\\', "/").strip_prefix("reading/") {
                    notes_emit("mobius:reading-changed", json!({ "path": article, "by": "another app" }));
                }
                if let Some(page) = path.replace('\\', "/").strip_prefix("wiki/") {
                    notes_emit("mobius:wiki-changed", json!({ "path": page, "by": "another app" }));
                }
                if let Some(db) = path.replace('\\', "/").strip_prefix("databases/").filter(|p| !p.split('/').any(|part| part.starts_with('.'))).and_then(|p| p.split(".sqlite").next().map(|n| [".choices.json", ".links.json", ".works.json", ".views.json", ".list.json"].iter().find_map(|s| n.strip_suffix(s)).unwrap_or(n).to_owned())) {
                    notes_emit("mobius:databases-changed", json!({ "name": db, "by": "another app" }));
                }
                if let Some(project) = path.replace('\\', "/").strip_prefix("video/").and_then(|p| p.split('/').next().map(str::to_owned)) {
                    notes_emit("mobius:video-changed", json!({ "project": project, "by": "another app" }));
                }
                if let Some(name) = path.replace('\\', "/").strip_prefix("recordings/").and_then(|p| p.split('/').next().map(str::to_owned)) {
                    notes_emit("mobius:recordings-changed", json!({ "name": name, "by": "another app" }));
                }
                if let Some(photo) = path.replace('\\', "/").strip_prefix("photos/") {
                    notes_emit("mobius:photos-changed", json!({ "path": photo.strip_suffix(mobius_workspace::photos::EDITS_SUFFIX).unwrap_or(photo), "by": "another app" }));
                }
                if let Some(book) = path.replace('\\', "/").strip_prefix("sheets/") {
                    notes_emit("mobius:sheets-changed", json!({ "workbook": book.split('/').next(), "by": "another app" }));
                }
                if let Some(list) = path.replace('\\', "/").strip_prefix("tasks/").and_then(|f| f.strip_suffix(".md")) {
                    notes_emit("mobius:tasks-changed", json!({ "list": list, "by": "another app" }));
                }
                if let Some((project, file)) = path.replace('\\', "/").strip_prefix("code/").and_then(|p| p.split_once('/').map(|(a, b)| (a.to_owned(), b.to_owned()))) {
                    notes_emit("mobius:code-changed", json!({ "project": project, "path": file, "by": "another app" }));
                }
                if let Some(name) = calendar_of_path(&path.replace('\\', "/")) {
                    notes_emit("mobius:calendar-changed", json!({ "calendar": name, "by": "another app" }));
                }
            });
        let mcp_server = crate::assistant::mcp_server::McpServer::open(
            data_dir.join("mcp-server.json"),
            data_dir.join("workspace"),
            data_dir.join("checkpoints"),
            secrets.clone(),
            changed_outside.clone(),
        );
        let turn_history = Arc::new(crate::assistant::turn_history::TurnHistory::open(data_dir.join("turn-history.json")));
        let drives = Arc::new(crate::apps::files::drives::Drives::new(&data_dir, secrets.clone()));
        let contact_accounts = Arc::new(crate::apps::contacts::contact_accounts::ContactAccounts::new(&data_dir, secrets.clone()));
        let messages = Arc::new(crate::apps::messages::messages::Accounts::new(&data_dir, secrets.clone()));
        let runner: Arc<std::sync::OnceLock<std::sync::Weak<Bridge>>> = Arc::new(std::sync::OnceLock::new());
        let history = Arc::new(Mutex::new(History::open(data_dir.join("history.json"), Box::new(now_ms))));
        let bookmarks = Arc::new(Mutex::new(Bookmarks::open(data_dir.join("bookmarks.json"), Box::new(now_ms))));
        let browser_slot: Arc<OnceLock<Arc<Browser>>> = Arc::new(OnceLock::new());
        let sync_host = Arc::new(SyncHost { ended_turns: Mutex::default(), browser_pages: BrowserPages { history: history.clone(), bookmarks: bookmarks.clone(), browser: browser_slot.clone(), started: Mutex::new(None) }, data_dir: data_dir.clone(), drives: drives.clone(), contact_accounts: contact_accounts.clone(), turn_history: turn_history.clone(), emit: emit.clone(), changed_outside, calendar_accounts: calendar_accounts.clone(), messages: messages.clone(), runner: runner.clone() });
        let syncs = crate::apps::files::sync_pairs::Syncs::open(&data_dir, sync_host.clone());
        let server_sync = crate::sync::server_sync::ServerSync::open(&data_dir, secrets.clone(), sync_host);
        let phone = crate::sync::phone::PhoneLink::new(&data_dir, secrets.clone(), emit.clone());
        phone.start();
        let code_tools = Arc::new(crate::apps::code::code_tools::Tools::new(data_dir.join("code-tools.json")));
        let code_extensions = Arc::new(crate::apps::code::code_extensions::Extensions::new(data_dir.join("code-extensions")));
        let bridge = Bridge {
            mcp_server,
            chatgpt,
            secrets: secrets.clone(),
            endpoints: Mutex::new(crate::model::endpoints::Endpoints::open(data_dir.join("endpoints.json"), secrets.clone())),
            engine: std::sync::OnceLock::new(),
            archive: Mutex::new(mobius_store::archive::Archive::open(data_dir.join("archive.json"))),
            last_notice: Mutex::new(None),
            letters: Mutex::default(),
            models: OnceLock::new(),
            model_memory: crate::model::model_memory::ModelMemory::new(Box::new(mobius_runtime::hardware::detect)),
            quick: Mutex::new(None),
            launcher_key: Mutex::new(None),
            talk_key: Mutex::new(None),
            live_key: Mutex::new(None),
            probe: OnceLock::new(),
            keep_awake: Mutex::new(None),
            notices: Mutex::new(Vec::new()),
            last_downloads: Mutex::new(json!([])),
            quit: OnceLock::new(),
            computer: OnceLock::new(),
            watching: crate::computer_use::watching::Watching::default(),
            computer_acting: Mutex::new(None),
            test_hooks: std::sync::atomic::AtomicBool::new(false),
            status_history: Mutex::new(Vec::new()),
            downloads: Mutex::new(Downloads::new(data_dir.join("downloads"))),
            browser: browser_slot,
            dialogs: OnceLock::new(),
            place_watcher: Mutex::new(None),
            code_watcher: Mutex::new(None),
            code_linked_watchers: Mutex::new(std::collections::BTreeMap::new()),
            agent,
            appearance: Mutex::new(appearance::open(data_dir.join("appearance.json"))),
            preferences: Mutex::new(preferences::open(data_dir.join("preferences.json"))),
            bots: Mutex::new(Bots::open(data_dir.join("bots.json"), Box::new(now_ms))),
            history,
            site_permissions: Mutex::new(crate::apps::browser::site_permissions::SitePermissions::open(Some(data_dir.join("site-permissions.json")))),
            grant_taker: OnceLock::new(),
            page_asks: Mutex::new(crate::apps::browser::page_asks::PageAsks::new()),
            page_menus: Mutex::new(crate::apps::browser::page_menus::PageMenus::new()),
            ad_block: {
                let settings = crate::apps::browser::browser_settings::BrowserSettings::open(&data_dir.join("browser-settings.json"));
                let ads = crate::apps::browser::ad_block::AdBlock::new(data_dir.join("ad-lists"), Box::new(crate::apps::browser::ad_block::fetch_list));
                ads.set(settings.block_ads, &settings.ads_allowed_on);
                Arc::new(ads)
            },
            browser_settings: Mutex::new(crate::apps::browser::browser_settings::BrowserSettings::open(&data_dir.join("browser-settings.json"))),
            browser_settings_file: data_dir.join("browser-settings.json"),
            browser_settings_turn: Mutex::new(()),
            default_downloads_dir: Mutex::new(None),
            browser_hooks: OnceLock::new(),
            bookmarks,
            core,
            workspace: mobius_workspace::files::Workspace::new(data_dir.join("workspace"), data_dir.join("checkpoints")),
            pages: Arc::new(crate::apps::browser::pages::Pages::kept_in(data_dir.join("workspace").join(crate::apps::browser::pages::FOLDER), data_dir.join("pages-address.json"))),
            // Kept on disk, so a turn's changes can still be reviewed, kept or put back after a restart.
            turn_history,
            rewound: Mutex::new(None),
            tab_drivers: Mutex::new(std::collections::HashMap::new()),
            job_turns: Arc::new(Mutex::new(std::collections::HashMap::new())),
            runner,
            turn_marks: Arc::new(Mutex::new(mobius_store::file::read_json(&data_dir.join("turn-marks.json")).and_then(|v: Value| serde_json::from_value(v).ok()).unwrap_or_default())),
            step_marks: Arc::new(Mutex::new(std::collections::HashMap::new())),
            yours: Mutex::new(std::collections::HashMap::new()),
            marking: Arc::new((Mutex::new(0), std::sync::Condvar::new())),
            mark_queue: {
                let (queue, jobs) = std::sync::mpsc::channel::<Box<dyn FnOnce() + Send>>();
                let _ = std::thread::Builder::new().name("mobius-marks".into()).spawn(move || {
                    for job in jobs {
                        job();
                    }
                });
                queue
            },
            ending: Arc::new((Mutex::new(0), std::sync::Condvar::new())),
            end_marks: Arc::new((Mutex::new(0), std::sync::Condvar::new())),
            mcp: {
                let mcp = Arc::new(crate::assistant::mcp::McpState::default());
                mcp.use_secrets(secrets.clone());
                mcp
            },
            providers: Arc::new(crate::model::providers::Providers::new(secrets.clone())),
            usage: Arc::new(crate::model::usage::UsageBook::open(data_dir.join("usage.json"))),
            prices: Arc::new(crate::model::usage::PriceList::new(data_dir.join("usage-prices.json"))),
            fetch_prices: std::env::var_os("MOBIUS_TEST").is_none(),
            sent_from: Mutex::new(std::collections::HashMap::new()),
            space_turns: Arc::new(Mutex::new(std::collections::HashMap::new())),
            room_turns: Arc::new(Mutex::new(std::collections::HashMap::new())),
            asks: crate::assistant::ask_each::Asks::default(),
            key_sign_in: Mutex::new(Arc::new(crate::sign_in::key_sign_in::KeySignIn::new(crate::sign_in::key_sign_in::OPENROUTER))),
            hf_sign_in: Mutex::new(Arc::new(crate::sign_in::device_sign_in::DeviceSignIn::hugging_face())),
            copilot,
            copilot_command: Mutex::new(None),
            antigravity: Arc::new(crate::model::antigravity::Antigravity::new(data_dir.join("workspace"), data_dir.join("antigravity"))),
            me: OnceLock::new(),
            claude_command: Mutex::new(None),
            signed_in_with: Mutex::new(Vec::new()),
            notes: mobius_workspace::notes::Notes::new(data_dir.join("workspace"), data_dir.join("checkpoints")),
            papers: {
                mobius_workspace::papers::fetch_styles_with(crate::apps::docs::papers_web::style_file);
                mobius_workspace::papers::Papers::new(&data_dir.join("workspace"))
            },
            docs: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "docs"),
            slides: mobius_workspace::notes::Notes::of_app(data_dir.join("workspace"), data_dir.join("checkpoints"), "slides"),
            photos: mobius_workspace::photos::Photos::new(data_dir.join("workspace")),
            paint: mobius_workspace::paint::Paint::new(data_dir.join("workspace")),
            skills: mobius_workspace::skills::Skills::new(data_dir.join("workspace"), data_dir.join("checkpoints")),
            video: mobius_workspace::video::Video::new(data_dir.join("workspace")),
            recordings: mobius_workspace::recordings::Recordings::new(data_dir.join("workspace")),
            music: crate::apps::music::music::Music::new(emit.clone()),
            homeserver: Arc::new(crate::apps::messages::homeserver::Homeserver::new(data_dir.join("homeserver"), emit.clone())),
            device_voice: Arc::new(crate::sound::voice_local::DeviceVoice::new(data_dir.join("voice"), emit.clone())),
            clip_sound: crate::apps::video::video_listen::ClipSound::default(),
            device_sound: Arc::new(crate::sound::sound_local::DeviceSound::new(data_dir.join("sound"), emit.clone())),
            device_loop: Arc::new(crate::sound::sound_local::DeviceSound::loops(data_dir.join("sound"), emit.clone())),
            device_stems: Arc::new(crate::sound::sound_local::DeviceSound::stems(data_dir.join("sound"), emit.clone())),
            device_singer: Arc::new(crate::sound::sound_local::DeviceSound::voice(data_dir.join("sound"), emit.clone())),
            device_sing: Arc::new(crate::sound::sound_local::DeviceSound::sing(data_dir.join("sound"), emit.clone())),
            device_studio: Arc::new(crate::sound::sound_local::DeviceSound::studio(data_dir.join("studio-voice"), emit.clone())),
            device_listener: Arc::new(crate::sound::sound_local::DeviceSound::listening(data_dir.join("listening"), emit.clone())),
            device_pictures: Arc::new(crate::sound::sound_local::DeviceSound::pictures(data_dir.join("pictures"), emit.clone())),
            device_clips: Arc::new(crate::sound::sound_local::DeviceSound::clips(data_dir.join("pictures"), emit.clone())),
            device_models: Arc::new(crate::sound::sound_local::DeviceSound::models(data_dir.join("models-made"), emit.clone())),
            studio_warming: Arc::new(std::sync::atomic::AtomicBool::new(false)),
            meetings: crate::apps::notes::meeting::Meetings::new(data_dir.join("meeting"), emit.clone(), std::env::var_os("MOBIUS_TEST").is_some()),
            songs: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "studio").of_files("json", mobius_workspace::notes::song_starter).with_devices(),
            designs: mobius_workspace::notes::Notes::of_app(data_dir.join("workspace"), data_dir.join("checkpoints"), "designs"),
            boards: mobius_workspace::notes::Notes::of_app(data_dir.join("workspace"), data_dir.join("checkpoints"), "boards"),
            publish: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "publish").of_files("json", mobius_workspace::notes::publication_starter).with_files(),
            motion: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "motion").of_files("json", mobius_workspace::notes::composition_starter).with_files(),
            cad: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "cad").of_files("json", mobius_workspace::cad::part_starter).with_files(),
            scene: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "scene").of_files("json", mobius_workspace::notes::scene_starter).with_files(),
            circuits: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "circuits").of_files("json", mobius_workspace::notes::circuit_starter).with_files(),
            rooms: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "rooms").of_files("json", mobius_workspace::notes::rooms_starter).with_files(),
            notebook_pages: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "notebooks").of_files("ipynb", mobius_workspace::notes::notebook_starter),
            money: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "money").of_files("json", mobius_workspace::notes::money_starter).with_files(),
            forms: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "forms").of_files("json", mobius_workspace::notes::forms_starter).with_files(),
            cards: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "cards").of_files("json", mobius_workspace::notes::cards_starter).with_files(),
            typefaces: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "type").of_files("json", mobius_workspace::notes::type_starter).with_files(),
            pdf_fills: Mutex::new(std::collections::HashMap::new()),
            scene_looks: Mutex::new(std::collections::HashMap::new()),
            pdfs: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "pdf").of_files("pdf", mobius_workspace::notes::pdf_starter).without_kept_versions().with_files(),
            media: crate::apps::media::media_lib::MediaLib::new(&data_dir.join("workspace"), &data_dir),
            passwords: {
                let emit = emit.clone();
                crate::apps::passwords::passwords::Passwords::new(&data_dir, Box::new(move || emit("mobius:passwords-locked", json!({ "by": "time" }))))
            },
            views: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "views").of_files("json", mobius_workspace::notes::view_starter),
            research: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "research"),
            reading: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "reading"),
            wiki: mobius_workspace::notes::Notes::in_folder(data_dir.join("workspace"), data_dir.join("checkpoints"), "wiki").without_kept_versions(),
            wiki_incoming: crate::apps::notes::wiki::Incoming::new(data_dir.join("wiki-incoming.json")),
            projects: crate::spaces::projects::Projects::new(data_dir.join("projects.json")),
            ways: Bridge::ways_in(&data_dir),
            way_showing: Mutex::new(None),
            turn_ways: Mutex::new(std::collections::HashMap::new()),
            way_sheets: Mutex::new(None),
            live: crate::sync::live_docs::LiveDocs::new(),
            databases: crate::apps::database::database::Databases::new(&data_dir.join("workspace")),
            sheets: mobius_workspace::sheets::Sheets::new(data_dir.join("workspace"), data_dir.join("checkpoints")),
            code: mobius_workspace::code::Code::new(data_dir.join("workspace")),
            processes: crate::apps::code::code_processes::Processes::default(),
            terminals: crate::apps::code::terminal_pty::Terminals::new(Arc::clone(&emit)),
            languages: crate::apps::code::code_lsp::Languages::new(Arc::clone(&emit), Arc::clone(&code_tools), Arc::clone(&code_extensions)),
            debugger: crate::apps::code::code_debug::Debugger::new(Arc::clone(&emit), Arc::clone(&code_tools)),
            notebooks: crate::apps::code::code_notebook::Notebooks::default(),
            code_tools,
            code_extensions,
            code_tests: crate::apps::code::code_tests::TestCommands::new(data_dir.join("code-tests.json")),
            code_previews: crate::apps::code::code_preview::Previews::default(),
            tasks: {
                // A CalDAV account's task lists show in Tasks beside the person's own.
                let tasks = mobius_workspace::tasks::Tasks::new(data_dir.join("workspace"), data_dir.join("checkpoints"));
                tasks.set_remote(calendar_accounts.clone());
                tasks.set_mirrors(calendar_accounts.task_mirrors(&tasks.local_lists()));
                tasks
            },
            contacts: mobius_workspace::contacts::Contacts::new(data_dir.join("workspace"), data_dir.join("checkpoints")),
            calendar: {
                let calendar = mobius_workspace::calendar::Calendar::new(data_dir.join("workspace"), data_dir.join("checkpoints"));
                calendar.set_remote(calendar_accounts.clone());
                calendar.set_mirrors(calendar_accounts.mirrors(&calendar.local_calendars()));
                calendar
            },
            calendar_accounts,
            messages,
            drives,
            google_drive: Mutex::new(Arc::new(crate::apps::files::google_drive::GoogleDrive::new(crate::apps::files::google_drive::App::built_in(), crate::apps::files::google_drive::Endpoints::default(), secrets.clone(), &data_dir.join("google-drive.json")))),
            identities: Arc::new(crate::sign_in::identities::Identities::new(&data_dir)),
            contact_accounts,
            syncs,
            server_sync,
            phone,
            mail: Arc::new(crate::apps::mail::store::Mail::new(&data_dir, secrets.clone())),
            memory: crate::assistant::memory::Memory::new(data_dir.join("memory.md")),
            schedules: crate::assistant::schedules::Schedules::open(data_dir.join("schedules.json")),
            data_dir,
            emit,
        };
        for part in [&bridge.device_sound, &bridge.device_loop, &bridge.device_singer, &bridge.device_sing, &bridge.device_studio, &bridge.device_listener, &bridge.device_pictures, &bridge.device_clips, &bridge.device_models] {
            part.set_memory(&bridge.model_memory);
            bridge.model_memory.look_after(part.clone());
        }
        // Only sets what the agent will send: nothing is configured until a chat model is.
        // A new install listens on this computer for free once that is set up (where there's a build of it for this
        // computer), and until then with the chat model's server, as before. One already in use keeps what it had.
        if fresh {
            lock(&bridge.preferences).set(&first_preferences(crate::sound::voice_local::available()));
        } else if !testing {
            let address = bridge.agent.settings()["baseUrl"].as_str().unwrap_or("").to_owned();
            let mut preferences = lock(&bridge.preferences);
            if let Some(better) = listening_that_works(&preferences.get(), nothing_chosen, &address, crate::sound::voice_local::available()) {
                preferences.set(&better);
            }
        }
        let _ = bridge.restore_quick();
        // A Mobius update can bring a newer voice program: it is fetched now, so voice keeps working as it was.
        bridge.device_voice.update_program();
        // Once the local space's server answers, the person's account and the space are made (the first time) or brought
        // up to date.
        // Messages is told, so a window waiting on the space shows it without a reload. Each agent is a member, with a
        // room of its own.
        let accounts = Arc::clone(&bridge.messages);
        let space_emit = bridge.emit.clone();
        let bots_file = bridge.data_dir.join("bots.json");
        bridge.homeserver.on_ready(Box::new(move |url, token| {
            let url_owned = url.to_owned();
            let token = token.to_owned();
            let register = move |user: &str, password: &str| crate::apps::messages::homeserver::register(&url_owned, &token, user, password);
            let account = accounts.local_space(url, &register)?;
            let bots: Vec<(String, String)> = Bots::open(bots_file.clone(), Box::new(now_ms)).all().iter().map(|b| (b.id.clone(), b.name.clone())).collect();
            if let Err(error) = accounts.sync_space_members(&bots, &register) {
                eprintln!("[space] the agents aren't members yet: {error}");
            }
            space_emit("mobius:messages-changed", json!({ "account": account, "channel": null }));
            Ok(())
        }));
        // Before the window lists the notes: pages written beside the notebooks, where Notes does not look.
        let gathered = bridge.notes.gather_loose().len();
        if gathered > 0 {
            eprintln!("[notes] {gathered} {} beside the notebooks moved into Notes", if gathered == 1 { "page" } else { "pages" });
        }
        bridge.watch_code();
        // The first checkpoint of a session is slow (every file is looked at); done now, while the window loads, the
        // first turn's checkpoint only has to save. Counted as a mark, so what waits for marks (Remove all data among
        // them) waits for it too.
        let workspace = mobius_workspace::files::Workspace::new(bridge.data_dir.join("workspace"), bridge.data_dir.join("checkpoints"));
        let marking = Arc::clone(&bridge.marking);
        *lock(&marking.0) += 1;
        std::thread::spawn(move || {
            let started = std::time::Instant::now();
            if let Err(error) = workspace.warm() {
                eprintln!("[changes] checkpoints not readied: {error}");
            }
            slow("checkpoints", "readied at start", started);
            let (count, done) = &*marking;
            let mut n = lock(count);
            *n = n.saturating_sub(1);
            done.notify_all();
        });
        bridge
    }

    pub fn call(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        // A turn that just ended is saved first, so this change is the person's and not the turn's. A second or so at
        // most, on Windows; past five the change goes on, as a save must never hang.
        if edits_files(namespace, method) {
            let waited = std::time::Instant::now();
            wait_for_marks_at_most(&self.end_marks, std::time::Duration::from_secs(5));
            slow("changes", "a change waiting for the turn's end to be saved", waited);
        }
        match (namespace, method) {
            ("core", "getStatus") => Ok(json!(self.core.status().word())),
            ("window", "quickEntryActive") => Ok(json!(lock(&self.quick).as_ref().is_some_and(QuickEntry::active))),
            ("window", "launcherKeyActive") => Ok(json!(lock(&self.launcher_key).as_ref().is_some_and(QuickEntry::active))),
            ("app", "about") => Ok(self.about()),
            // The computer's regional format ("en-GB"), which dates and times follow; the web view only knows its language.
            ("app", "locale") => Ok(system_locale().map_or(Value::Null, Value::String)),
            ("app", "openDataFolder") => {
                if let Some(d) = self.dialogs.get() {
                    d.open_path(&self.data_dir);
                }
                Ok(Value::Null)
            }
            ("app", "removeData") => Ok(self.remove_data()),
            ("window", _) => Ok(Value::Null),
            // A step in the chat where Mobius used another program: Show window brings that window forward.
            ("computer", "focus") => {
                let computer = self.computer.get().filter(|_| self.preference("computerUse") == Value::Bool(true)).ok_or_else(|| BridgeError::NotAvailable("Using the computer is off.".into()))?;
                let window = arg(1).as_u64().ok_or_else(|| BridgeError::Invalid("window is needed".into()))?;
                crate::computer_use::computer::run(computer.as_ref(), crate::computer_use::computer::FOCUS, &json!({ "app": arg(0).as_str().unwrap_or_default(), "window": window })).map(|_| Value::Null).map_err(BridgeError::Invalid)
            }

            // The person started (true) or stopped (false) speaking to Mobius Live: what they point at meanwhile is what
            // "this" and "that" mean (computer.front).
            ("computer", "pointing") => {
                match self.computer.get().filter(|_| arg(0) == &json!(true) && self.preference("computerUse") == Value::Bool(true)) {
                    Some(computer) => crate::computer_use::computer::pointing::start(computer.clone()),
                    None => crate::computer_use::computer::pointing::stop(),
                }
                Ok(Value::Null)
            }

            // "Watch me do this": what the person does is kept as steps until they say that's it (watching.rs). Answers
            // whether other programs are seen too, or only Mobius.
            ("computer", "watch") => {
                let computer = self.computer.get().filter(|_| self.preference("computerUse") == Value::Bool(true)).cloned();
                let everywhere = computer.is_some();
                let emit = self.emit.clone();
                self.watching.start(computer, move |steps| emit("mobius:watching", json!({ "steps": steps })));
                Ok(json!({ "everywhere": everywhere }))
            }
            ("computer", "watched") => {
                self.watching.told(arg(0).as_str().unwrap_or_default(), arg(1).as_str().unwrap_or_default());
                Ok(Value::Null)
            }
            ("computer", "stopWatching") => Ok(json!(self.watching.stop())),

            // A reflex (docs/design/instant.md): what the person said to Mobius Live, done at once on this computer when
            // it is one plain, safe command in the program in front; `done: false` sends it to the model as before.
            ("computer", "reflex") => {
                let Some(computer) = self.computer.get().filter(|_| self.preference("computerUse") == Value::Bool(true)) else { return Ok(json!({ "done": false })) };
                let said: String = arg(0).as_str().unwrap_or_default().chars().take(crate::computer_use::computer::MAX_TYPED).collect();
                let started = std::time::Instant::now();
                let _ = crate::computer_use::computer::take_spent();
                let result = crate::computer_use::computer::reflex(computer.as_ref(), &said);
                let spent = crate::computer_use::computer::take_spent();
                let miss = crate::computer_use::computer::take_reflex_miss();
                if let Some(result) = &result {
                    self.note_timing(json!({ "step": "reflex", "ms": started.elapsed().as_millis() as u64, "ok": result.is_ok(), "read_ms": spent.read_ms, "act_ms": spent.act_ms, "wait_ms": spent.wait_ms }));
                } else if let Some(why) = &miss {
                    // A command that looked like a reflex and went to the model after all: why, and what trying cost.
                    self.note_timing(json!({ "step": "reflex", "ms": started.elapsed().as_millis() as u64, "ok": false, "handed_on": why, "read_ms": spent.read_ms, "act_ms": spent.act_ms, "wait_ms": spent.wait_ms }));
                }
                Ok(match result {
                    None => json!({ "done": false }),
                    Some(Ok(what)) => json!({ "done": true, "what": what }),
                    // It was meant for this program, but didn't go: the model tries, with the reason it failed.
                    Some(Err(why)) => json!({ "done": false, "why": why }),
                })
            }

            ("appearance", "get") => Ok(lock(&self.appearance).get()),
            ("appearance", "set") => Ok(self.change(&self.appearance, "appearance", arg(0))),
            ("schedules", "list") => Ok(json!(self.schedules.list())),
            ("schedules", "add") => Ok(match self.schedules.add(arg(0)) {
                Ok(s) => {
                    (self.emit)("mobius:schedules-changed", Value::Null);
                    json!({ "ok": true, "schedule": s })
                }
                Err(e) => failed(e),
            }),
            ("schedules", "update") => Ok(match arg(0).as_str().map(|id| self.schedules.update(id, arg(1))) {
                Some(Ok(s)) => {
                    (self.emit)("mobius:schedules-changed", Value::Null);
                    json!({ "ok": true, "schedule": s })
                }
                Some(Err(e)) => failed(e),
                None => failed("That schedule is gone."),
            }),
            ("schedules", "remove") => {
                if arg(0).as_str().is_some_and(|id| self.schedules.remove(id)) {
                    (self.emit)("mobius:schedules-changed", Value::Null);
                }
                Ok(Value::Null)
            }
            ("schedules", "runNow") => Ok(match arg(0).as_str().and_then(|id| self.schedules.get_for_run(id)) {
                Some(schedule) => {
                    (self.emit)("mobius:schedules-changed", Value::Null);
                    self.run_schedule(&schedule)
                }
                None => failed("That schedule is gone."),
            }),
            ("memory", "list") => Ok(json!(self.memory.list())),
            ("memory", "items") => Ok(json!(self.memory.items().iter().map(crate::assistant::memory::Item::to_json).collect::<Vec<_>>())),
            ("memory", "add" | "edit") => {
                let s = |i: usize| arg(i).as_str().unwrap_or("");
                let done = if method == "add" { self.memory.remember_with(s(0), s(1), "you added it") } else { self.memory.edit(s(0), s(1), s(2)) };
                Ok(match done {
                    Ok(_) => {
                        (self.emit)("mobius:memory-changed", Value::Null);
                        json!({ "ok": true })
                    }
                    Err(e) => failed(e),
                })
            }
            ("memory", "keep") => Ok(match arg(0).as_str().map(|t| self.memory.keep(t, arg(1).as_bool().unwrap_or(true))) {
                Some(Ok(_)) => {
                    (self.emit)("mobius:memory-changed", Value::Null);
                    json!({ "ok": true })
                }
                Some(Err(e)) => failed(e),
                None => failed("That is not something Mobius remembers."),
            }),
            ("memory", "restore" | "learn") => {
                // Undo of Not true: the fact comes back as it was, still Mobius's. Learn: what the person said when they
                // discarded a change, kept as something Mobius learned (shown as learned until they keep it).
                let s = |i: usize| arg(i).as_str().unwrap_or("");
                Ok(match self.memory.remember_with(s(0), s(1), s(2)) {
                    Ok(_) => {
                        (self.emit)("mobius:memory-changed", Value::Null);
                        json!({ "ok": true })
                    }
                    Err(e) => failed(e),
                })
            }
            ("memory", "forget") => Ok(match arg(0).as_str().map(|t| self.memory.forget(t)) {
                Some(Ok(_)) => {
                    (self.emit)("mobius:memory-changed", Value::Null);
                    json!({ "ok": true })
                }
                Some(Err(e)) => failed(e),
                None => failed("That is not something Mobius remembers."),
            }),
            ("preferences", "get") => Ok(lock(&self.preferences).get()),
            ("preferences", "set") => Ok(self.change(&self.preferences, "preferences", arg(0))),
            // A backup of the settings (Settings > Advanced), saved in Exports. Only a Mobius settings file is written: a
            // JSON object that says what it is, under 1 MB. It never holds keys or passwords (those stay in the keychain).
            ("preferences", "saveBackup") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str)) {
                (Some(text), name) if text.len() <= 1_000_000 && serde_json::from_str::<Value>(text).ok().is_some_and(|v| v.get("format").and_then(Value::as_str) == Some("mobius-settings")) => {
                    match save_export(&self.data_dir.join("workspace"), name.unwrap_or("Mobius settings"), "json", text.as_bytes()) {
                        Ok(path) => json!({ "ok": true, "path": path }),
                        Err(e) => json!({ "ok": false, "message": e }),
                    }
                }
                _ => json!({ "ok": false, "message": "that is not a Mobius settings file" }),
            }),

            ("history", "get") => {
                let query: String = arg(0).as_str().unwrap_or("").chars().take(200).collect();
                let h = lock(&self.history);
                let rows = if query.trim().is_empty() { h.list(200) } else { h.search(&query, 200) };
                Ok(json!({ "enabled": h.enabled(), "entries": rows.iter().map(|e| e.to_json()).collect::<Vec<_>>() }))
            }
            ("history", "remove") => Ok(self.with_url(arg(0), |url| lock(&self.history).remove(url), "history-changed")),
            ("history", "clear") => {
                lock(&self.history).clear();
                (self.emit)("mobius:history-changed", Value::Null);
                Ok(Value::Null)
            }
            ("history", "setEnabled") => {
                if let Some(on) = arg(0).as_bool() {
                    lock(&self.history).set_enabled(on);
                    (self.emit)("mobius:history-changed", Value::Null);
                }
                Ok(Value::Null)
            }
            ("sitePermissions", "waiting") => Ok(Value::Array(lock(&self.site_permissions).waiting().iter().map(crate::apps::browser::site_permissions::Asked::to_json).collect())),
            ("sitePermissions", "answer") => {
                let id = arg(0).as_u64().ok_or_else(|| BridgeError::Invalid("which request?".into()))?;
                let answered = lock(&self.site_permissions).answer(id, arg(1).as_bool().unwrap_or(false), arg(2).as_bool().unwrap_or(false));
                self.site_permissions_changed();
                Ok(json!(answered))
            }
            ("sitePermissions", "pageMenu") => Ok(lock(&self.page_menus).to_json()),
            ("sitePermissions", "answerMenu") => {
                let id = arg(0).as_u64().ok_or_else(|| BridgeError::Invalid("which menu?".into()))?;
                let command = arg(1).as_i64().and_then(|c| i32::try_from(c).ok());
                let answered = lock(&self.page_menus).answer(id, command);
                self.page_menu_changed();
                Ok(json!(answered))
            }
            ("sitePermissions", "pageAsks") => Ok(Value::Array(lock(&self.page_asks).waiting().iter().map(crate::apps::browser::page_asks::Asked::to_json).collect())),
            ("sitePermissions", "answerPage") => {
                let id = arg(0).as_u64().ok_or_else(|| BridgeError::Invalid("which ask?".into()))?;
                let text = |v: &Value| v.as_str().unwrap_or("").to_owned();
                let reply = crate::apps::browser::page_asks::Reply { ok: arg(1).as_bool().unwrap_or(false), text: text(&arg(2)["text"]), user: text(&arg(2)["user"]), password: text(&arg(2)["password"]) };
                let answered = lock(&self.page_asks).answer(id, reply, arg(2)["quiet"].as_bool().unwrap_or(false));
                self.page_asks_changed();
                Ok(json!(answered))
            }
            ("browserSettings", "get") => Ok(json!(*lock(&self.browser_settings))),
            ("browserSettings", "set") => {
                self.change_browser_settings(|s| s.patched(&arg(0))).map_err(BridgeError::Invalid)
            }
            // Ads and trackers on the page a tab shows, and allowing or blocking them on its site.
            ("browserSettings", "blocking") => Ok(self.blocking_on(arg(0).as_str().unwrap_or(""))),
            ("browserSettings", "blockHere") => Ok(self.block_here(arg(0).as_str().unwrap_or(""), arg(1).as_bool().unwrap_or(true))),
            // The folder downloads go to, from the system's folder picker (the end-to-end tests name theirs instead).
            ("browserSettings", "chooseFolder") => {
                let named = std::env::var_os("MOBIUS_TEST_DOWNLOAD_FOLDER").filter(|_| std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1")).map(PathBuf::from);
                Ok(match named.or_else(|| self.dialogs.get().and_then(|d| d.pick_folder())) {
                    Some(folder) => json!(folder.to_string_lossy()),
                    None => Value::Null,
                })
            }
            ("browserSettings", "clear") => {
                let what = crate::apps::browser::browser_settings::Clear::from_json(&arg(0));
                if what.history {
                    lock(&self.history).clear();
                    (self.emit)("mobius:history-changed", Value::Null);
                }
                if what.cookies || what.cache {
                    match self.browser_hooks.get() {
                        Some(hooks) => (hooks.clear)(what).map_err(BridgeError::Invalid)?,
                        None => return Err(BridgeError::NotAvailable("Pages are not shown by Chromium here.".into())),
                    }
                }
                Ok(Value::Bool(true))
            }
            ("sitePermissions", "list") => Ok(lock(&self.site_permissions).list()),
            ("sitePermissions", "forget") => {
                let forgot = lock(&self.site_permissions).forget(arg(0).as_str().unwrap_or(""));
                (self.emit)("mobius:site-permissions-kept", lock(&self.site_permissions).list());
                let had = forgot.is_some();
                self.take_back_grants(forgot.into_iter().collect());
                Ok(json!(had))
            }
            ("bookmarks", "get") => {
                let query: String = arg(0).as_str().unwrap_or("").chars().take(200).collect();
                let b = lock(&self.bookmarks);
                let rows = if query.trim().is_empty() { b.list(mobius_store::bookmarks::MAX_BOOKMARKS) } else { b.search(&query, 500) };
                Ok(Value::Array(rows.iter().map(|e| e.to_json()).collect()))
            }
            // The bookmarks manager and the bookmarks bar: folders, a page's place and name.
            ("bookmarks", "folders") => Ok(json!(lock(&self.bookmarks).folders())),
            ("bookmarks", "place") => {
                let (url, folder) = (arg(0).as_str().unwrap_or(""), arg(1).as_str().unwrap_or(""));
                let placed = lock(&self.bookmarks).place(url, folder, arg(2).as_str());
                (self.emit)("mobius:bookmarks-changed", Value::Null);
                Ok(json!(placed))
            }
            ("bookmarks", "rename") => {
                let renamed = lock(&self.bookmarks).rename(arg(0).as_str().unwrap_or(""), arg(1).as_str().unwrap_or(""));
                (self.emit)("mobius:bookmarks-changed", Value::Null);
                Ok(json!(renamed))
            }
            ("bookmarks", "renameFolder") => {
                let moved = lock(&self.bookmarks).rename_folder(arg(0).as_str().unwrap_or(""), arg(1).as_str().unwrap_or(""));
                (self.emit)("mobius:bookmarks-changed", Value::Null);
                Ok(json!(moved))
            }
            ("bookmarks", "removeFolder") => {
                let gone = lock(&self.bookmarks).remove_folder(arg(0).as_str().unwrap_or(""));
                (self.emit)("mobius:bookmarks-changed", Value::Null);
                Ok(json!(gone))
            }
            ("bookmarks", "remove") => Ok(self.with_url(arg(0), |url| lock(&self.bookmarks).remove(url), "bookmarks-changed")),
            // Settings > Browser > Bring over: bookmarks and history from Chrome, Edge or Brave on this computer.
            ("browserImport", "sources") => Ok(crate::apps::browser::browser_import::sources_json()),
            ("browserImport", "run") => Ok(self.import_from_browser(arg(0).as_str().unwrap_or(""), arg(1).as_str().unwrap_or(""), arg(2))),

            ("notes", _) => Ok(self.pages_call("notes", method, args)),
            ("docs", _) => Ok(self.pages_call("docs", method, args)),
            ("ways", _) => Ok(self.ways_call(method, args)),
            ("slides", _) => Ok(self.pages_call("slides", method, args)),
            // Music saves a song rendered in the window as WAV in the workspace's Exports folder, and shows that folder.
            ("songs", "saveExport") => Ok(match (arg(0).as_str(), arg(1).as_str(), arg(2).as_str()) {
                (Some(path), Some(name), Some(data)) => self.songs.save_sound_export(path, name, data),
                _ => Err("a song, a name and the sound are needed".to_owned()),
            }
            .unwrap_or_else(|e| json!({ "ok": false, "message": e }))),
            // Music's library of Workbench devices: the Devices folder beside the songs' folders.
            ("songs", "devices") => Ok(self.songs.devices().map_or_else(|e| json!({ "ok": false, "message": e }), |list| json!({ "ok": true, "devices": list }))),
            ("songs", "saveDevice") => Ok(match arg(0).as_str() {
                Some(text) => self.songs.save_device(text),
                None => Err("a device is needed".to_owned()),
            }
            .map_or_else(|e| json!({ "ok": false, "message": e }), |v| json!({ "ok": true, "file": v["file"], "saved": v["saved"] }))),
            ("songs", "removeDevice") => Ok(self.songs.remove_device(arg(0).as_str().unwrap_or("")).unwrap_or_else(|e| json!({ "ok": false, "message": e }))),
            ("songs", "showExports") => Ok(match self.songs.exports() {
                Ok(dir) => {
                    if let Some(d) = self.dialogs.get() {
                        d.open_path(&dir);
                    }
                    json!({ "ok": true })
                }
                Err(e) => json!({ "ok": false, "message": e }),
            }),
            // Music's Make place: takes from a sound server, saved in the song's Samples/Made (sound_make.rs).
            ("music", "makeSound") => Ok(match args.first().and_then(Value::as_str).map(|p| self.songs.folder_of(p)) {
                Some(Ok(folder)) => match crate::apps::music::sound_make::Ask::of(args.get(1).unwrap_or(&Value::Null)) {
                    Ok(ask) => {
                        let preference = lock(&self.preferences).get()["soundUrl"].as_str().unwrap_or("").to_owned();
                        let _at_work = self.device_sound.at_work();
                        match crate::sound::sound_local::address(&self.device_sound, &preference) {
                            Ok(url) => {
                                let done = crate::apps::music::sound_make::make(&url, &folder, &ask);
                                self.device_sound.touch();
                                done
                            }
                            Err(e) => failed(e),
                        }
                    }
                    Err(e) => failed(e),
                },
                Some(Err(e)) => failed(e),
                None => failed("a song is needed"),
            }),
            // Music's Make place, loops: takes from a loop server in the song's time, saved beside sounds (sound_loop.rs).
            ("music", "makeLoop") => Ok(match args.first().and_then(Value::as_str).map(|p| self.songs.folder_of(p)) {
                Some(Ok(folder)) => match crate::apps::music::sound_loop::LoopAsk::of(args.get(1).unwrap_or(&Value::Null)) {
                    Ok(ask) => {
                        let preference = lock(&self.preferences).get()["loopUrl"].as_str().unwrap_or("").to_owned();
                        let _at_work = self.device_loop.at_work();
                        match crate::sound::sound_local::loop_address(&self.device_loop, &preference) {
                            Ok(url) => {
                                let done = crate::apps::music::sound_loop::make(&url, &folder, &ask);
                                self.device_loop.touch();
                                done
                            }
                            Err(e) => failed(e),
                        }
                    }
                    Err(e) => failed(e),
                },
                Some(Err(e)) => failed(e),
                None => failed("a song is needed"),
            }),
            // Make, on a clip: a stretch of its sound made again, or carried on past its end (sound_loop.rs `rework`).
            ("music", "reworkClip") => Ok(match args.first().and_then(Value::as_str).map(|p| self.songs.folder_of(p)) {
                Some(Ok(folder)) => match crate::apps::music::sound_loop::ReworkAsk::of(args.get(1).unwrap_or(&Value::Null)) {
                    Ok(ask) => {
                        let preference = lock(&self.preferences).get()["loopUrl"].as_str().unwrap_or("").to_owned();
                        let _at_work = self.device_loop.at_work();
                        match crate::sound::sound_local::loop_address(&self.device_loop, &preference) {
                            Ok(url) => {
                                let done = crate::apps::music::sound_loop::rework(&url, &folder, &ask);
                                self.device_loop.touch();
                                done
                            }
                            Err(e) => failed(e),
                        }
                    }
                    Err(e) => failed(e),
                },
                Some(Err(e)) => failed(e),
                None => failed("a song is needed"),
            }),
            // Make, a whole song with singing, and one part of it sung again with other words (bridge/songs.rs).
            ("music", "songMakers" | "makeSong" | "singAgain") => Ok(self.songs_call(method, args)),
            // Separate Stems to New Audio Tracks (Live 12 manual, ch. 22): a clip's stretch of its file, split (stems.rs).
            ("music", "separateStems") => Ok(match args.first().and_then(Value::as_str).map(|p| self.songs.folder_of(p)) {
                Some(Ok(folder)) => match crate::apps::music::stems::Ask::of(args.get(1).unwrap_or(&Value::Null)) {
                    Ok(ask) => crate::apps::music::stems::separate(&self.device_stems, &folder, &ask),
                    Err(e) => failed(e),
                },
                Some(Err(e)) => failed(e),
                None => failed("a song is needed"),
            }),
            // Change Voice (docs/design/voice-designer.md): a clip's take sung in another voice (change_voice.rs).
            ("music", "changeVoice") => Ok(match args.first().and_then(Value::as_str).map(|p| self.songs.folder_of(p)) {
                Some(Ok(folder)) => match crate::apps::music::change_voice::Ask::of(args.get(1).unwrap_or(&Value::Null)) {
                    Ok(ask) => crate::apps::music::change_voice::change(&self.device_singer, &folder, &ask),
                    Err(e) => failed(e),
                },
                Some(Err(e)) => failed(e),
                None => failed("a song is needed"),
            }),
            // Sing (docs/design/voice-designer.md): a MIDI clip's notes sung to a line of lyrics (sing.rs).
            ("music", "sing") => Ok(match args.first().and_then(Value::as_str).map(|p| self.songs.folder_of(p)) {
                Some(Ok(folder)) => match crate::apps::music::sing::Ask::of(args.get(1).unwrap_or(&Value::Null)) {
                    Ok(ask) => crate::apps::music::sing::sing(&self.device_sing, &folder, &ask, |voice, line| self.device_voice.say(line, &voice.name, &voice.tune)),
                    Err(e) => failed(e),
                },
                Some(Err(e)) => failed(e),
                None => failed("a song is needed"),
            }),
            ("music", _) => Ok(self.music.call(method, args, &self.songs)),
            ("space", _) => self.homeserver.call(method).map_err(BridgeError::Invalid),
            ("songs", _) => Ok(self.notes_call(&self.songs, "mobius:songs-changed", method, args)),
            // A design saved as a website, in the person's own web pages, where the Browser opens it.
            ("designs", "saveSite") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str)) {
                (Some(path), _) if let Some(not) = self.site_not_here(path) => not,
                (Some(path), Some(name)) => crate::apps::design::design_site::read_files(args.get(2).unwrap_or(&Value::Null))
                    .and_then(|files| crate::apps::design::design_site::save(&self.data_dir.join("workspace").join(crate::apps::browser::pages::FOLDER), path, name, &files))
                    .unwrap_or_else(|message| json!({ "ok": false, "message": message })),
                _ => json!({ "ok": false, "message": "a design, a name and its pages are needed" }),
            }),
            ("designs", "site") => Ok(args.first().and_then(Value::as_str).map_or(Value::Null, |path| crate::apps::design::design_site::site_of(&self.data_dir.join("workspace").join(crate::apps::browser::pages::FOLDER), path))),
            ("designs", _) => Ok(self.pages_call("designs", method, args)),
            ("boards", _) => Ok(self.pages_call("boards", method, args)),
            ("publish", _) => Ok(self.notes_call(&self.publish, "mobius:publish-changed", method, args)),
            ("motion", _) => Ok(self.notes_call(&self.motion, "mobius:motion-changed", method, args)),
            // Scene and Rooms: a picture, a plan or a glTF file saved with the item's files, taking the place of the one saved before.
            (ns @ ("scene" | "rooms" | "circuits"), "keep") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(path), Some(file), Some(data)) if !file.is_empty() && !file.contains(['/', '\\']) && !file.starts_with('.') => {
                    let name = path.rsplit('/').next().unwrap_or(path).trim_end_matches(".json");
                    let (notes, changed) = match ns { "scene" => (&self.scene, "mobius:scene-changed"), "circuits" => (&self.circuits, "mobius:circuits-changed"), _ => (&self.rooms, "mobius:rooms-changed") };
                    if let Some(old) = notes.asset_file(path, &format!("{name} files/{file}")) {
                        let _ = std::fs::remove_file(old);
                    }
                    self.notes_call(notes, changed, "attach", &[json!(path), json!(file), json!(data)])
                }
                _ => cad_failed("a scene or home, a file name and its data are needed"),
            }),
            // Shapes joined, or cut out of each other, for the scene the window shows.
            ("scene", "combine") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_array)) {
                (Some(op), Some(shapes)) => mobius_workspace::solids::combine(op, shapes).unwrap_or_else(cad_failed),
                _ => cad_failed("what to do and the shapes are needed"),
            }),
            // Where what falls in the scene the window shows is at every frame.
            ("scene", "fall") => Ok(match args.first() {
                Some(ask) => mobius_workspace::falls::fall(ask).unwrap_or_else(cad_failed),
                None => cad_failed("what falls is needed"),
            }),
            // A place made by rule: its ground, its water and where everything stands, for the scene the window shows.
            ("scene", "place") => Ok(match args.first() {
                Some(ask) => mobius_workspace::grounds::place(ask).unwrap_or_else(cad_failed),
                None => cad_failed("the place's rules are needed"),
            }),
            // Words as a solid shape, for the scene the window shows.
            ("scene", "letters") => Ok(match args.first() {
                Some(ask) => mobius_workspace::letters::make(ask).unwrap_or_else(cad_failed),
                None => cad_failed("the words are needed"),
            }),
            // The picture of a scene that `scene.look` waits for. The first window to draw it answers.
            ("scene", "looked") => {
                if let (Some(id), Some(seen)) = (args.first().and_then(Value::as_str), args.get(1))
                    && let Some(waiting) = lock(&self.scene_looks).remove(id)
                {
                    let _ = waiting.send(seen.clone());
                }
                Ok(Value::Null)
            }
            ("scene", "finish" | "takes" | "forgetTake" | "takeTo" | "makeModel" | "modelFile") => Ok(self.scene_shots(method, args)),
            ("scene", _) => Ok(self.notes_call(&self.scene, "mobius:scene-changed", method, args)),
            // A circuit from the window's text (it may not be saved yet): what is joined to what and what is wrong, how
            // fast it goes round, and what it does over the next stretch of time.
            ("circuits", "look") => Ok(circuit_said(mobius_circuit::look(args.first().and_then(Value::as_str).unwrap_or_default()))),
            ("circuits", "pace") => Ok(circuit_said(mobius_circuit::read(args.first().and_then(Value::as_str).unwrap_or_default()).map(|c| json!({ "period": mobius_circuit::pace(&c, &mobius_circuit::nets(&c)) })))),
            ("circuits", "run") => Ok(circuit_said(crate::apps::circuits::circuit_tools::stretch(args.first().and_then(Value::as_str).unwrap_or_default(), arg(1), arg(2).as_f64().unwrap_or(0.0), arg(3).as_u64().unwrap_or(0)))),
            // The board it is made on, completed (`again`: "copper" lays the copper anew, "all" places the parts anew too),
            // and what a board maker takes, in one zip.
            ("circuits", "board") => Ok(circuit_said(mobius_circuit::board::look(args.first().and_then(Value::as_str).unwrap_or_default(), crate::apps::circuits::circuit_tools::again(arg(1).as_str())))),
            ("circuits", "make") => Ok(circuit_said(crate::apps::circuits::circuit_tools::make(args.first().and_then(Value::as_str).unwrap_or_default(), arg(1).as_str().unwrap_or("Board"), arg(2)))),
            ("circuits", "pack") => Ok(circuit_said(crate::apps::circuits::circuit_tools::pack(arg(0)))),
            // A case for it: a new part in CAD, in a folder of cases, never in the place of one the person has changed.
            ("circuits", "case") => {
                let title = arg(1).as_str().map(str::trim).filter(|t| !t.is_empty()).unwrap_or("Board").to_owned();
                let made = crate::apps::circuits::circuit_tools::case(args.first().and_then(Value::as_str).unwrap_or_default(), &title)
                    .and_then(|part| self.cad.create_page_text(&self.cad.ensure_notebook(crate::apps::circuits::circuit_tools::CASES)?, &format!("{title} case"), &part));
                Ok(match made {
                    Ok(page) => {
                        (self.emit)("mobius:cad-changed", json!({ "path": page["path"], "by": "person" }));
                        json!({ "ok": true, "path": page["path"] })
                    }
                    Err(message) => json!({ "ok": false, "message": message }),
                })
            }
            ("circuits", _) => Ok(self.notes_call(&self.circuits, "mobius:circuits-changed", method, args)),
            ("rooms", _) => Ok(self.notes_call(&self.rooms, "mobius:rooms-changed", method, args)),
            // Notebook: a cell runs in the notebook's own kernel, in its folder; `lang` is the notebook's kernel name.
            ("notebooks", "run") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(path), Some(lang), Some(code)) => match self.notebook_pages.folder_of(path) {
                    Ok(dir) => self.notebooks.run_in(&dir, &format!("notebooks/{path}"), crate::apps::code::code_notebook::Lang::of(lang), code),
                    Err(e) => json!({ "ok": false, "message": e.to_string() }),
                },
                _ => json!({ "ok": false, "message": "a notebook, its language and a cell are needed" }),
            }),
            ("notebooks", "vars") => Ok(match args.first().and_then(Value::as_str) {
                Some(path) => self.notebooks.vars(&format!("notebooks/{path}")),
                None => json!({ "ok": false, "message": "which notebook?" }),
            }),
            ("notebooks", "stop") => Ok(match args.first().and_then(Value::as_str) {
                Some(path) => self.notebooks.stop(&format!("notebooks/{path}")),
                None => json!({ "ok": false, "message": "which notebook?" }),
            }),
            ("notebooks", _) => Ok(self.notes_call(&self.notebook_pages, "mobius:notebooks-changed", method, args)),
            // Money: a book's transactions, one CSV a year beside it (`<book> files/<year>.csv`), read and written whole.
            ("money", "years") => Ok(match args.first().and_then(Value::as_str) {
                Some(path) => match self.money.texts_beside(path, "csv") {
                    Ok(years) => Value::Array(years.into_iter().filter(|(y, _)| y.len() == 4 && y.bytes().all(|b| b.is_ascii_digit())).map(|(year, text)| json!({ "year": year, "text": text })).collect()),
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                None => json!({ "ok": false, "message": "which book?" }),
            }),
            ("money", "setYear") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(path), Some(year), Some(text)) if year.len() == 4 && year.bytes().all(|b| b.is_ascii_digit()) => match self.money.put_text_beside(path, &format!("{year}.csv"), text) {
                    Ok(value) => {
                        (self.emit)("mobius:money-changed", json!({ "path": path, "by": "person" }));
                        value
                    }
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                _ => json!({ "ok": false, "message": "a book, a year and its transactions are needed" }),
            }),
            // A receipt dropped on Money: its words, read on this computer, before anything is kept.
            ("money", "readReceipt") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str)) {
                (Some(name), Some(data)) => match mobius_workspace::photos::base64_decode(data).map_err(|e| e.to_string()).and_then(|bytes| mobius_workspace::reading::read_bytes(name, &bytes, None)) {
                    Ok(read) => json!({ "lines": read.lines.iter().take(400).map(|l| l.text()).collect::<Vec<_>>() }),
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                _ => json!({ "ok": false, "message": "a file's name and its data are needed" }),
            }),
            ("money", _) => Ok(self.notes_call(&self.money, "mobius:money-changed", method, args)),
            // Forms: the answers, one CSV beside the form (`<form> files/answers.csv`), read and written whole.
            ("forms", "answers") => Ok(match args.first().and_then(Value::as_str) {
                Some(path) => match self.forms.texts_beside(path, "csv") {
                    Ok(files) => json!({ "text": files.into_iter().find(|(name, _)| name == "answers").map(|(_, text)| text).unwrap_or_default() }),
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                None => json!({ "ok": false, "message": "which form?" }),
            }),
            ("forms", "setAnswers") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str)) {
                (Some(path), Some(text)) => match self.forms.put_text_beside(path, "answers.csv", text) {
                    Ok(value) => {
                        (self.emit)("mobius:forms-changed", json!({ "path": path, "by": "person" }));
                        value
                    }
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                _ => json!({ "ok": false, "message": "a form and its answers are needed" }),
            }),
            // A file someone attached to an answer: kept with the form's files under a name of its own.
            ("forms", "keep") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(path), Some(file), Some(data)) if !file.is_empty() && !file.contains(['/', '\\']) && !file.starts_with('.') && !file.eq_ignore_ascii_case("answers.csv") => {
                    self.notes_call(&self.forms, "mobius:forms-changed", "attach", &[json!(path), json!(file), json!(data)])
                }
                _ => json!({ "ok": false, "message": "a form, a file name and its data are needed" }),
            }),
            ("forms", _) => Ok(self.notes_call(&self.forms, "mobius:forms-changed", method, args)),
            // Cards: every review one row of a CSV beside the deck (`<deck> files/reviews.csv`), read and written whole.
            ("cards", "reviews") => Ok(match args.first().and_then(Value::as_str) {
                Some(path) => match self.cards.texts_beside(path, "csv") {
                    Ok(files) => json!({ "text": files.into_iter().find(|(name, _)| name == "reviews").map(|(_, text)| text).unwrap_or_default() }),
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                None => json!({ "ok": false, "message": "which deck?" }),
            }),
            ("cards", "setReviews") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str)) {
                (Some(path), Some(text)) => match self.cards.put_text_beside(path, "reviews.csv", text) {
                    Ok(value) => {
                        (self.emit)("mobius:cards-changed", json!({ "path": path, "by": "person" }));
                        value
                    }
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                _ => json!({ "ok": false, "message": "a deck and its reviews are needed" }),
            }),
            // An Anki package (base64), each of its decks made a deck of its own in `folder` (Anki when not given).
            ("cards", "bringAnki") => Ok(match args.first().and_then(Value::as_str) {
                Some(data) if data.len() <= 400 * 1024 * 1024 => {
                    let folder = args.get(1).and_then(Value::as_str).filter(|f| !f.trim().is_empty()).unwrap_or("Anki");
                    match base64::Engine::decode(&base64::engine::general_purpose::STANDARD, data) {
                        Ok(bytes) => self.bring_anki(&bytes, folder),
                        Err(_) => json!({ "ok": false, "message": "that file could not be read" }),
                    }
                }
                Some(_) => json!({ "ok": false, "message": "that package is too big (300 MB at most)" }),
                None => json!({ "ok": false, "message": "an Anki package is needed" }),
            }),
            ("cards", _) => Ok(self.notes_call(&self.cards, "mobius:cards-changed", method, args)),
            // Type: an exported font (base64) or UFO folder (path -> text) written beside the typeface, taking the place
            // of the last one; a UFO the person picks, read for the window to bring in.
            ("type", "exportFont") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(path), Some(file), Some(data)) if file.ends_with(".ttf") || file.ends_with(".otf") => match mobius_workspace::notes::from_base64(data) {
                    Some(bytes) => match self.typefaces.put_bytes_beside(path, file, &bytes) {
                        Ok(v) => {
                            (self.emit)("mobius:type-changed", json!({ "path": path, "by": "person" }));
                            v
                        }
                        Err(message) => json!({ "ok": false, "message": message }),
                    },
                    None => json!({ "ok": false, "message": "that font could not be read" }),
                },
                _ => json!({ "ok": false, "message": "a typeface, a font file name and the font are needed" }),
            }),
            ("type", "exportUfo") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_object)) {
                (Some(path), Some(folder), Some(files)) if folder.ends_with(".ufo") => {
                    let files: Vec<(String, String)> = files.iter().filter_map(|(k, v)| v.as_str().map(|t| (k.clone(), t.to_owned()))).collect();
                    match self.typefaces.put_folder_beside(path, folder, &files) {
                        Ok(v) => {
                            (self.emit)("mobius:type-changed", json!({ "path": path, "by": "person" }));
                            v
                        }
                        Err(message) => json!({ "ok": false, "message": message }),
                    }
                }
                _ => json!({ "ok": false, "message": "a typeface, a .ufo folder name and its files are needed" }),
            }),
            // A UFO is only ever read from the person's own pick (the end-to-end tests name theirs instead).
            ("type", "readUfo") => Ok({
                let named = std::env::var_os("MOBIUS_TEST_UFO").map(PathBuf::from);
                match named.or_else(|| self.dialogs.get().and_then(|d| d.pick_folder())) {
                    Some(folder) => crate::apps::design::type_files::read_ufo(&folder).unwrap_or_else(|message| json!({ "ok": false, "message": message })),
                    None => json!({ "ok": false, "cancelled": true }),
                }
            }),
            ("type", _) => Ok(self.notes_call(&self.typefaces, "mobius:type-changed", method, args)),
            // PDF: files kept as bytes in `pdf/<folder>/<file>.pdf`; the window reads and writes them whole (pdf.js shows
            // them, pdf-lib changes them). Saving is refused when the file changed since it was read.
            ("pdf", "readBytes") => Ok(match args.first().and_then(Value::as_str) {
                Some(path) => self.pdfs.read_bytes(path).unwrap_or_else(|message| json!({ "ok": false, "message": message })),
                None => json!({ "ok": false, "message": "a PDF is needed" }),
            }),
            ("pdf", "saveBytes") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str)) {
                (Some(path), Some(data)) => match mobius_workspace::notes::from_base64(data) {
                    Some(bytes) => match self.pdfs.save_bytes(path, &bytes, args.get(2).and_then(Value::as_u64)) {
                        Ok(v) => {
                            (self.emit)("mobius:pdf-changed", json!({ "path": path, "by": "person" }));
                            v
                        }
                        Err(message) => json!({ "ok": false, "message": message }),
                    },
                    None => json!({ "ok": false, "message": "that PDF could not be read" }),
                },
                _ => json!({ "ok": false, "message": "a PDF and its bytes are needed" }),
            }),
            ("pdf", "addBytes") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(folder), Some(name), Some(data)) => match mobius_workspace::notes::from_base64(data) {
                    Some(bytes) if bytes.starts_with(b"%PDF") || bytes.windows(4).take(1024).any(|w| w == b"%PDF") => match self.pdfs.add_bytes(folder, name, &bytes) {
                        Ok(v) => {
                            (self.emit)("mobius:pdf-changed", json!({ "path": v["path"], "by": "person" }));
                            v
                        }
                        Err(message) => json!({ "ok": false, "message": message }),
                    },
                    Some(_) => json!({ "ok": false, "message": format!("{name} is not a PDF.") }),
                    None => json!({ "ok": false, "message": "that PDF could not be read" }),
                },
                _ => json!({ "ok": false, "message": "a folder, a name and the PDF are needed" }),
            }),
            // Mobius's answers for a PDF's fields (pdf.fill), handed over once: the window shows them dashed.
            // Save as PDF from Docs, Notes, Sheets and Slides: the window's page as printed, kept in the PDF app's Saved folder.
            ("pdf", "fromWindow") => Ok(self.pdf_from_window(args.first().and_then(Value::as_str).unwrap_or(""))),
            ("pdf", "takeFill") => Ok(match args.first().and_then(Value::as_str) {
                Some(path) => self.pdf_fills.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(path).map_or(Value::Null, |values| json!({ "path": path, "values": values })),
                None => Value::Null,
            }),
            ("pdf", _) => Ok(self.notes_call(&self.pdfs, "mobius:pdf-changed", method, args)),
            // Papers to cite in Docs (documents.rs): the library, what citations say, and finding out what a paper is.
            ("papers", _) => Ok(self.papers_call(method, args)),
            ("media", _) => Ok(self.media_call(method, args)),
            ("passwords", _) => Ok(self.passwords_call(method, args)),
            // The tabs open on the person's other computers, from the last sync round (browser_sync.rs).
            ("serverSync", "tabsElsewhere") => {
                let sync = crate::apps::browser::browser_sync::Sync::new(&self.data_dir.join("workspace"), &self.data_dir);
                let device = crate::apps::browser::browser_sync::device_id(&self.data_dir);
                Ok(json!(sync.elsewhere(&device).iter().map(|e| json!({ "device": e.device, "name": e.name, "at": e.at, "tabs": e.tabs.iter().map(|(url, title)| json!({ "url": url, "title": title })).collect::<Vec<_>>() })).collect::<Vec<_>>()))
            }
            ("serverSync", _) => Ok(self.server_sync_call(method, args)),
            ("phone", _) => self.phone.call(method, args).ok_or_else(|| BridgeError::NotAvailable(format!("phone.{method} is not available in this build yet."))),
            // Model: the part built from the window's text (it may not be saved yet), and exported beside it.
            // Mesh files a part brought in are read from its own files folder (`path` is the part), never elsewhere.
            ("cad", "mesh") => Ok(match args.first().and_then(Value::as_str) {
                Some(text) => {
                    let load = self.cad_files(args.get(1).and_then(Value::as_str));
                    mobius_workspace::cad::build_view(text, &load).map_or_else(cad_failed, |b| mobius_workspace::cad::mesh_json(&b))
                }
                None => cad_failed("a part is needed"),
            }),
            // What there is to print: an assembly's components each by itself, lying as the export for a printer has them.
            ("cad", "prints") => Ok(match args.first().and_then(Value::as_str) {
                Some(text) => mobius_workspace::cad::prints(text, &self.cad_files(args.get(1).and_then(Value::as_str))).map_or_else(cad_failed, |all| {
                    json!({ "ok": true, "prints": all.iter().map(|p| json!({ "ids": p.ids, "name": p.name, "mesh": mobius_workspace::cad::mesh_json(&p.built) })).collect::<Vec<_>>() })
                }),
                None => cad_failed("a part is needed"),
            }),
            // What a STEP file in the part's files holds (its solids, their names and places), before they are brought in.
            ("cad", "stepSolids") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str)) {
                (Some(path), Some(file)) => match self.cad_files(Some(path))(file) {
                    Some(bytes) => mobius_workspace::cad::step_json(&bytes).unwrap_or_else(cad_failed),
                    None => cad_failed("that file is not in the part’s files, or is too big (64 MB at most)"),
                },
                _ => cad_failed("a part and one of its files are needed"),
            }),
            // The stress check the part's text sets up: seconds of sums, away from the window.
            ("cad", "stress") => Ok(match args.first().and_then(Value::as_str) {
                Some(text) => mobius_workspace::cad::stress_json(text, &self.cad_files(args.get(1).and_then(Value::as_str))).unwrap_or_else(cad_failed),
                None => cad_failed("a part is needed"),
            }),
            // The toolpaths the part's text sets up, and their G-code: seconds too.
            ("cad", "toolpaths") => Ok(match args.first().and_then(Value::as_str) {
                Some(text) => {
                    let path = args.get(1).and_then(Value::as_str);
                    let name = path.map_or("Part", |p| p.rsplit('/').next().unwrap_or(p).trim_end_matches(".json"));
                    mobius_workspace::cad::mill(text, &self.cad_files(path)).map_or_else(cad_failed, |job| job.json(name))
                }
                None => cad_failed("a part is needed"),
            }),
            ("cad", "saveToolpaths") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_array)) {
                (Some(path), Some(files)) if !files.is_empty() && files.len() <= 100 => {
                    let files: Vec<(String, String)> = files.iter().filter_map(|f| Some((f.get("name")?.as_str()?.to_owned(), f.get("text")?.as_str()?.to_owned()))).collect();
                    self.save_gcode(path, &files)
                }
                _ => cad_failed("a part and its G-code files are needed"),
            }),
            // A drawing's views (front, top, right, from a corner) on CAD's exact kernel.
            ("cad", "drawing") => Ok(match args.first().and_then(Value::as_str) {
                Some(text) => mobius_workspace::cad::drawing(text, &self.cad_files(args.get(1).and_then(Value::as_str))).map_or_else(cad_failed, |d| json!({ "ok": true, "drawing": d })),
                None => cad_failed("a part is needed"),
            }),
            // A drawing laid out on its sheet, saved beside the part as `<name> drawing.dxf` or `.svg` (the new one
            // taking the old one's place).
            ("cad", "saveDrawing") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(path), Some(kind @ ("dxf" | "svg")), Some(content)) if content.len() <= 32 << 20 => {
                    let name = path.rsplit('/').next().unwrap_or(path).trim_end_matches(".json").to_owned();
                    let file = format!("{name} drawing.{kind}");
                    if let Some(old) = self.cad.asset_file(path, &format!("{name} files/{file}")) {
                        let _ = std::fs::remove_file(old);
                    }
                    self.notes_call(&self.cad, "mobius:cad-changed", "attach", &[json!(path), json!(file), json!(mobius_workspace::photos::base64_encode(content.as_bytes()))])
                }
                _ => cad_failed("a part, a kind (dxf or svg) and the drawing are needed"),
            }),
            ("cad", "export") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(path), Some(kind), Some(text)) => self.cad_export(path, kind, text),
                _ => cad_failed("a part, a kind (stl, obj, 3mf or step) and its text are needed"),
            }),
            ("cad", _) => Ok(self.notes_call(&self.cad, "mobius:cad-changed", method, args)),
            ("views", _) => Ok(self.notes_call(&self.views, "mobius:views-changed", method, args)),
            ("research", _) => Ok(self.notes_call(&self.research, "mobius:research-changed", method, args)),
            // Reader keeps pages the person chose to read later; fetching one is their request, not the agent's.
            ("reading", "fetch") => Ok(crate::assistant::web::fetch_article(arg(0).as_str().unwrap_or("")).unwrap_or_else(|e| json!({ "ok": false, "message": e }))),
            // Reader's feeds (RSS, Atom, newsletters): one JSON file beside the lists, `reading/feeds.json`, read and
            // written whole by the window. At the folder's top, outside every list, so never listed as an article; not hidden, so it syncs.
            ("reading", "feeds") => Ok(json!({ "text": std::fs::read_to_string(self.data_dir.join("workspace").join("reading").join("feeds.json")).unwrap_or_default() })),
            ("reading", "setFeeds") => Ok(match args.first().and_then(Value::as_str) {
                Some(text) if text.len() > 4_000_000 => json!({ "ok": false, "message": "too many feeds to keep" }),
                Some(text) if serde_json::from_str::<Value>(text).is_ok_and(|v| v.is_object()) => {
                    let dir = self.data_dir.join("workspace").join("reading");
                    let tmp = dir.join(".feeds.json.part");
                    match std::fs::create_dir_all(&dir).and_then(|()| std::fs::write(&tmp, text)).and_then(|()| std::fs::rename(&tmp, dir.join("feeds.json"))) {
                        Ok(()) => json!({ "ok": true }),
                        Err(e) => json!({ "ok": false, "message": e.to_string() }),
                    }
                }
                _ => json!({ "ok": false, "message": "the feeds must be a JSON object" }),
            }),
            // The feeds as OPML (the list every feed reader brings in), saved in Exports for another reader.
            ("reading", "exportFeeds") => Ok(match args.first().and_then(Value::as_str) {
                Some(text) if text.len() <= 4_000_000 && text.trim_start().starts_with("<?xml") && text.contains("<opml") => match save_export(&self.data_dir.join("workspace"), "Feeds", "opml", text.as_bytes()) {
                    Ok(path) => json!({ "ok": true, "path": path }),
                    Err(e) => json!({ "ok": false, "message": e }),
                },
                _ => json!({ "ok": false, "message": "that is not an OPML list" }),
            }),
            ("reading", _) => Ok(self.notes_call(&self.reading, "mobius:reading-changed", method, args)),
            ("projects", _) => Ok(self.projects_call(method, args)),
            ("wiki", "versions" | "incoming" | "offer" | "keepChange" | "declineChange" | "undoChange") => Ok(self.wiki_call(method, args)),
            ("wiki", _) => Ok(self.notes_call(&self.wiki, "mobius:wiki-changed", method, args)),
            ("databases", _) => Ok(self.databases_call(method, args)),
            ("terminal", _) => Ok(self.terminal_call(method, args)),
            ("sheets", _) => Ok(self.workbooks_call(method, args)),
            ("code", _) => Ok(self.code_call(method, args)),
            ("photos", _) => Ok(self.photos_call(method, args)),
            ("paint", _) => Ok(self.paint_call(method, args)),
            ("skills", _) => Ok(self.skills_call(method, args)),
            // A clip this window cannot play, opened in the computer's own player (same files the `media` address serves).
            ("video", "openElsewhere") => Ok(match self.media_file(arg(0).as_str().unwrap_or(""), arg(1).as_str().unwrap_or("")).and_then(|f| crate::apps::browser::open_elsewhere::open_media(&f)) {
                Ok(()) => json!({ "ok": true }),
                Err(message) => json!({ "ok": false, "message": message }),
            }),
            ("video", _) => Ok(self.video_call(method, args)),
            ("recordings", _) => Ok(self.recordings_call(method, args)),
            // A sign-in code that came by email, for the page that asks for it (code_fill.rs).
            ("mail", "codeFor") => Ok(self.code_for_page(arg(0).as_str().unwrap_or(""))),
            ("mail", "fillCode") => Ok(match self.fill_code(arg(0).as_str().unwrap_or(""), arg(1).as_str().unwrap_or("")) {
                Ok(()) => json!({ "ok": true }),
                Err(message) => json!({ "ok": false, "message": message }),
            }),
            ("mail", _) => Ok(self.mail_call(method, args)),
            ("tasks", _) => Ok(self.task_lists_call(method, args)),
            ("follow", _) => Ok(self.follow_call(method, args)),
            // A call to someone, started in the computer's own app for calls.
            ("contacts", "call") => Ok(match crate::apps::browser::open_elsewhere::call(arg(0).as_str().unwrap_or("")) {
                Ok(()) => json!({ "ok": true }),
                Err(message) => json!({ "ok": false, "message": message }),
            }),
            ("contacts", _) => Ok(self.contacts_call(method, args)),
            ("calendar", _) => Ok(self.calendar_call(method, args)),
            ("messages", _) => Ok(self.messages_call(method, args)),
            ("drives", _) => Ok(self.drives_call(method, args)),
            ("googleDrive", _) => Ok(self.google_drive_call(method, args)),
            ("accounts", _) => Ok(self.accounts_call(method, args)),
            // Pictures, shots and 3D models on this computer: `pictures`, `clips` or `models` first.
            ("providers", "deviceStatus" | "deviceSetup" | "deviceCancel" | "deviceRemove") => {
                let device = match arg(0).as_str() {
                    Some("clips") => &self.device_clips,
                    Some("models") => &self.device_models,
                    _ => &self.device_pictures,
                };
                Ok(match method {
                    "deviceStatus" => device.status(),
                    "deviceSetup" => device.setup(),
                    "deviceCancel" => device.cancel(),
                    _ => device.remove(),
                })
            }
            ("providers", _) => Ok(self.providers_call(method, args)),
            // A reminder the person set (a task's time, an event's alert): told by the system while Mobius is in the
            // background; the window shows its own pill while it has the focus.
            ("notices", "remind") => {
                let words = |i: usize, most: usize| arg(i).as_str().unwrap_or("").trim().chars().take(most).collect::<String>();
                let (title, body) = (words(0, 120), words(1, 200));
                if title.is_empty() {
                    return Ok(failed("a reminder needs words"));
                }
                if self.focused() {
                    return Ok(json!({ "ok": true, "shown": false }));
                }
                let silent = lock(&self.preferences).get().get("muteSounds").and_then(Value::as_bool).unwrap_or(false);
                self.tell(&Notice { kind: "reminder", title, body, conversation: None, silent });
                Ok(json!({ "ok": true, "shown": true }))
            }
            ("share", "status") => Ok(self.mcp_server.status()),
            ("share", "token") => Ok(self.mcp_server.reveal_token().map_or(Value::Null, Value::String)),
            ("share", "renewToken") => Ok(self.mcp_server.renew_token()),
            ("share", "set") => {
                let v = arg(0);
                let flag = |k: &str| v.get(k).and_then(Value::as_bool);
                let port = match v.get("port") {
                    None | Some(Value::Null) => None,
                    Some(p) => match p.as_u64().and_then(|p| u16::try_from(p).ok()) {
                        Some(p) => Some(p),
                        None => return Ok(failed("Use a port from 1024 to 65535.")),
                    },
                };
                Ok(self.mcp_server.set(flag("enabled"), flag("allowChanges"), port))
            }
            ("agent", _) => self.agent_call(method, args),
            ("foresight", _) => self.foresight_call(method, args),
            ("usage", "query") => {
                let range = arg(0);
                let day = |k: &str| range.get(k).and_then(Value::as_str).filter(|d| crate::model::usage::is_day(d)).map(str::to_owned);
                let (Some(from), Some(to)) = (day("from"), day("to")) else { return Ok(failed("Give the days as YYYY-MM-DD.")) };
                if self.fetch_prices && self.prices.stale() {
                    let (prices, emit) = (Arc::clone(&self.prices), self.emit.clone());
                    std::thread::spawn(move || {
                        if prices.refresh() {
                            emit("mobius:usage-changed", json!({}));
                        }
                    });
                }
                Ok(self.usage.query(&from, &to, &self.prices.prices()))
            }
            ("usage", "exportCsv") => {
                let today = chrono::Local::now().format("%Y-%m-%d").to_string();
                Ok(match crate::model::usage::export_csv(&self.data_dir.join("workspace"), arg(0).as_str().unwrap_or(""), &today) {
                    Ok(path) => json!({ "ok": true, "path": path }),
                    Err(error) => json!({ "ok": false, "error": error }),
                })
            }
            ("usage", "clear") => {
                self.usage.clear();
                (self.emit)("mobius:usage-changed", json!({}));
                Ok(ok(json!({})))
            }
            ("changes", _) => self.changes_call(method, args),
            ("signins", _) => Ok(self.signins_call(method, args)),
            ("extensions", "connectors") => Ok(self.mcp_status()),
            // Abilities: start a connector from mcp.json now (again, if it runs or failed), or stop one that runs.
            ("extensions", "startConnector") => Ok(match self.mcp.start_one(&self.data_dir.join("mcp.json"), arg(0).as_str().unwrap_or(""), &self.core) {
                Ok(()) => json!({ "ok": true, "status": self.mcp_status() }),
                Err(error) => json!({ "ok": false, "error": error, "status": self.mcp_status() }),
            }),
            // Abilities › Add a Connector: written to mcp.json and started at once.
            ("extensions", "addConnector") => {
                let draft = arg(0);
                let text = |k: &str| draft.get(k).and_then(Value::as_str).unwrap_or("").to_owned();
                let words: Vec<String> = draft.get("args").and_then(Value::as_array).map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect()).unwrap_or_default();
                let env = draft.get("env").and_then(Value::as_object).cloned().unwrap_or_default();
                if env.values().any(|v| !v.is_string()) {
                    return Ok(json!({ "ok": false, "error": "Every key's value must be text." }));
                }
                Ok(match crate::assistant::mcp::add_server(&self.data_dir.join("mcp.json"), &text("name"), &text("command"), &words, &env) {
                    // Saved either way: one that cannot start yet is listed with why, to fix and start again.
                    Ok(()) => {
                        let started = self.mcp.start_one(&self.data_dir.join("mcp.json"), &text("name"), &self.core);
                        json!({ "ok": true, "started": started.is_ok(), "status": self.mcp_status() })
                    }
                    Err(error) => json!({ "ok": false, "error": error }),
                })
            }
            // Abilities: sign in to a connector at an address that asked for it, in the browser; it starts once signed in.
            ("extensions", "connectorSignIn") => Ok(self.connector_sign_in(arg(0).as_str().unwrap_or(""))),
            ("extensions", "connectorSignInCancel") => {
                self.mcp.sign_ins.cancel(arg(0).as_str().unwrap_or(""));
                Ok(json!({ "ok": true }))
            }
            ("extensions", "removeConnector") => Ok(match crate::assistant::mcp::remove_server(&self.data_dir.join("mcp.json"), arg(0).as_str().unwrap_or("")) {
                Ok(entry) => {
                    self.mcp.stop_one(arg(0).as_str().unwrap_or(""), &self.core);
                    // Its sign-in goes with it.
                    self.mcp.sign_ins.cancel(arg(0).as_str().unwrap_or(""));
                    self.secrets.delete(&crate::assistant::mcp_sign_in::secret_name(arg(0).as_str().unwrap_or("")));
                    json!({ "ok": true, "status": self.mcp_status(), "removed": entry })
                }
                Err(error) => json!({ "ok": false, "error": error }),
            }),
            // Settings, Voice: try the server chosen for listening or speaking, as it is set now.
            ("voice", "test") => Ok(self.voice_test(arg(0).as_str().unwrap_or(""))),
            // Settings, Voice, this computer: whether a speech server answers at the saved address. Nothing is installed.
            ("voice", "local") => Ok(self.voice_local(arg(0).as_str().unwrap_or(""))),
            // Settings, Voice, this computer (free): the program and the chosen model, downloaded and checked against
            // their pinned SHA-256s. Remove takes them all off again.
            // Making sounds on this computer (sound_local.rs): set up from Music's Make place.
            ("sound", "status") => Ok(self.device_sound.status()),
            ("sound", "setup") => Ok(self.device_sound.setup()),
            ("sound", "cancel") => Ok(self.device_sound.cancel()),
            ("sound", "remove") => Ok(self.device_sound.remove()),
            ("sound", "loopStatus") => Ok(self.device_loop.status()),
            ("sound", "loopSetup") => Ok(self.device_loop.setup()),
            ("sound", "loopCancel") => Ok(self.device_loop.cancel()),
            ("sound", "loopRemove") => Ok(self.device_loop.remove()),
            ("sound", "stemsStatus") => Ok(self.device_stems.status()),
            ("sound", "stemsSetup") => Ok(self.device_stems.setup()),
            ("sound", "stemsCancel") => Ok(self.device_stems.cancel()),
            ("sound", "stemsRemove") => Ok(self.device_stems.remove()),
            ("sound", "voiceStatus") => Ok(self.device_singer.status()),
            ("sound", "voiceSetup") => Ok(self.device_singer.setup()),
            ("sound", "voiceCancel") => Ok(self.device_singer.cancel()),
            ("sound", "voiceRemove") => Ok(self.device_singer.remove()),
            ("sound", "singStatus") => Ok(self.device_sing.status()),
            ("sound", "singSetup") => Ok(self.device_sing.setup()),
            ("sound", "singCancel") => Ok(self.device_sing.cancel()),
            ("sound", "singRemove") => Ok(self.device_sing.remove()),
            // Settings, AI model, Hearing, on this computer (docs/design/audio-understanding.md).
            ("sound", "listeningStatus") => Ok(self.device_listener.status()),
            ("sound", "listeningSetup") => Ok(self.device_listener.setup()),
            ("sound", "listeningCancel") => Ok(self.device_listener.cancel()),
            ("sound", "listeningRemove") => Ok(self.device_listener.remove()),
            ("voice", "deviceStatus") if arg(0) == "studio" => Ok(self.device_studio.status()),
            ("voice", "deviceSetup") if arg(0) == "studio" => Ok(self.device_studio.setup()),
            ("voice", "deviceRemove") if arg(0) == "studio" => Ok(self.device_studio.remove()),
            ("voice", "deviceCancel") if arg(0) == "studio" => Ok(self.device_studio.cancel()),
            ("voice", "deviceStatus") => Ok(self.device_voice.status(&self.listen_model(arg(0).as_str()))),
            ("voice", "deviceSetup") => Ok(self.device_voice.setup(&self.listen_model(arg(0).as_str()))),
            ("voice", "deviceRemove") => Ok(self.device_voice.remove(&self.listen_model(arg(0).as_str()))),
            // Notes, Record a meeting: the microphone heard here, in parts. Each part is written down with whoever is
            // chosen for listening when the window asks, and its file deleted then.
            ("meeting", "available") => Ok(self.meetings.available()),
            ("meeting", "start") => Ok(self.meetings.start(arg(0).as_u64())),
            ("meeting", "stop") => Ok(self.meetings.stop()),
            ("meeting", "cancel") => Ok(self.meetings.cancel()),
            ("meeting", "transcribe") => Ok(match self.meetings.take(arg(0).as_u64().unwrap_or(u64::MAX)) {
                Ok((wav, start, seconds)) => crate::apps::notes::meeting::in_meeting(self.listen(&wav, "audio/wav", Some(&self.meetings.number().to_string())), start, seconds),
                Err(error) => json!({ "ok": false, "error": error }),
            }),
            // Read words aloud with the service chosen for speaking: the window gets the sound, never a key.
            ("voice", "speak") => Ok(self.speak(arg(0).as_str().unwrap_or(""))),
            // Talk was turned on: the models on this computer load now, so the first answer isn't kept waiting for them.
            ("voice", "warm") => Ok(self.warm_voice()),
            // Settings, Voice box: a voice from a description, as settings for the window to save (nothing is saved here).
            ("voice", "design") => Ok(crate::sound::voice_design::design(&arg(0).as_str().unwrap_or("").chars().take(400).collect::<String>())),
            // The voice in use, changed by saying so: its voice box and speed now, and the new ones back.
            ("voice", "change") => Ok(crate::sound::voice_design::change(&arg(0).as_str().unwrap_or("").chars().take(400).collect::<String>(), &arg(1), arg(2).as_f64().unwrap_or(1.0))),
            // A new voice made from a description by the voice designer.
            ("voice", "make") => Ok(self.device_voice.make_voice(&arg(0).as_str().unwrap_or("").chars().take(400).collect::<String>())),
            // A voice from the person's own recording, and forgetting one made here.
            ("voice", "fromRecording") => Ok(match base64::Engine::decode(&base64::engine::general_purpose::STANDARD, arg(0).as_str().unwrap_or("")) {
                Ok(wav) => self.device_voice.voice_from(&wav),
                Err(_) => json!({ "ok": false, "error": "The recording did not arrive whole." }),
            }),
            // A line heard in a voice that isn't kept yet, such as a blend for a new singer.
            ("voice", "say") => Ok(match self.device_voice.say(&arg(0).as_str().unwrap_or("").chars().take(300).collect::<String>(), arg(1).as_str().unwrap_or(""), &arg(2)) {
                Ok(wav) => json!({ "ok": true, "audio": format!("data:audio/wav;base64,{}", base64::Engine::encode(&base64::engine::general_purpose::STANDARD, wav)) }),
                Err(e) => json!({ "ok": false, "error": e }),
            }),
            ("voice", "forget") => Ok(self.device_voice.forget_voice(arg(0).as_str().unwrap_or(""))),
            // Comments on anything in the workspace, kept per document in `.comments/` (see mobius_workspace::comments).
            ("comments", "list" | "all" | "set") => {
                let store = mobius_workspace::comments::Comments::new(self.data_dir.join("workspace"));
                let s = |i: usize| arg(i).as_str().unwrap_or("");
                let done = match method {
                    "list" => store.list(s(0), s(1)),
                    "all" => store.all(s(0)),
                    _ => store.set(s(0), s(1), arg(2)),
                };
                Ok(match done {
                    Ok(value) => {
                        if method == "set" {
                            (self.emit)("mobius:comments-changed", json!({ "app": s(0) }));
                        }
                        value
                    }
                    Err(e) => failed(e),
                })
            }
            // The live copy of a document open in tabs and windows (live_docs.rs): each window's editor syncs through it.
            ("live", "join" | "seed" | "push" | "since" | "compact" | "leave" | "alive") => {
                let now = std::time::Instant::now();
                let s = |i: usize| arg(i).as_str().unwrap_or("").to_owned();
                let n = |i: usize| arg(i).as_u64().unwrap_or(0);
                let tell = |said: Option<crate::sync::live_docs::Said>| if let Some((name, payload)) = said { (self.emit)(name, payload) };
                Ok(match method {
                    "join" => self.live.join(&s(0), now),
                    "seed" => self.live.seed(&s(0), &s(1), n(2), arg(3).clone(), now),
                    "push" => {
                        let steps = arg(3).as_array().cloned().unwrap_or_default();
                        let (answer, said) = self.live.push(&s(0), &s(1), n(2), steps, now);
                        tell(said);
                        answer
                    }
                    "since" => self.live.since(&s(0), n(1)),
                    "compact" => self.live.compact(&s(0), &s(1), n(2), arg(3).clone(), now),
                    "leave" => {
                        tell(self.live.leave(&s(0), &s(1)));
                        json!({ "ok": true })
                    }
                    _ => {
                        let clients: Vec<String> = arg(0).as_array().map(|a| a.iter().filter_map(|c| c.as_str().map(str::to_owned)).collect()).unwrap_or_default();
                        for said in self.live.alive(&clients, now) {
                            tell(Some(said));
                        }
                        json!({ "ok": true })
                    }
                })
            }
            // The person looking through their own workspace: read only, and inside it.
            ("files", "list") => Ok(self.workspace.browse(arg(0).as_str().unwrap_or("")).unwrap_or_else(|error| json!({ "error": error }))),
            // The person's own actions in Files. The agent has none of these: it only reads, writes and edits.
            ("files", "newFolder" | "rename" | "move" | "copy" | "trash" | "putBack") => {
                let text = |i: usize| arg(i).as_str().unwrap_or("").to_owned();
                let done = match method {
                    "newFolder" => self.workspace.new_folder(&text(0), &text(1)),
                    "rename" => self.workspace.rename(&text(0), &text(1)),
                    "move" => self.workspace.move_to(&text(0), &text(1)),
                    "copy" => self.workspace.copy_to(&text(0), &text(1)),
                    "trash" => self.workspace.trash(&text(0)),
                    _ => self.workspace.put_back(&text(0), &text(1)),
                };
                // A file opened from Google Drive keeps its way back there when it moves.
                if let (Ok(path), "rename" | "move") = (&done, method) {
                    let _ = lock(&self.google_drive).moved(&text(0), path);
                }
                Ok(match done {
                    Ok(path) => json!({ "ok": true, "path": path }),
                    Err(error) => json!({ "ok": false, "error": error }),
                })
            }
            // Recents and Search everywhere: across the whole workspace, newest first or by name.
            ("files", "recent") => Ok(self.workspace.recent(arg(0).as_u64().map_or(100, |n| n as usize)).unwrap_or_else(|error| json!({ "error": error }))),
            ("files", "find") => Ok(self.workspace.find_named(arg(0).as_str().unwrap_or(""), arg(1).as_u64().map_or(200, |n| n as usize)).unwrap_or_else(|error| json!({ "error": error }))),
            // A file as other people and programs take it, for the person to attach, send or paste: a document or a note
            // as Word, a workbook as Excel, a deck as PowerPoint (drawn by the window, in `deck`), anything else as it is.
            ("files", "copyOut") => {
                let path = arg(0).as_str().unwrap_or("").to_owned();
                let most = arg(1).as_u64().unwrap_or(200 * 1024 * 1024).min(200 * 1024 * 1024);
                let (top, inner) = path.split_once('/').unwrap_or(("", &path));
                let made = match top {
                    "docs" if inner.ends_with(".md") => self.docs.word_copy(inner),
                    "notes" if inner.ends_with(".md") => self.notes.word_copy(inner),
                    "sheets" if inner.ends_with(".csv") && inner.matches('/').count() == 1 => self.sheets.excel_copy(inner.split('/').next().unwrap_or("")),
                    "slides" if inner.ends_with(".md") => match arg(2).as_str() {
                        Some(deck) => self.slides.powerpoint_copy(inner, deck),
                        None => Err("a deck has to be drawn first".to_owned()),
                    },
                    _ => self.workspace.file_copy(&path, most),
                };
                Ok(match made {
                    Ok((name, bytes)) if bytes.len() as u64 <= most => json!({ "ok": true, "name": name, "base64": base64::Engine::encode(&base64::engine::general_purpose::STANDARD, bytes) }),
                    Ok(_) => json!({ "ok": false, "error": format!("it is bigger than {} MB", most / (1024 * 1024)) }),
                    Err(error) => json!({ "ok": false, "error": error }),
                })
            }
            // The person's own: files from this computer added to a folder, and .zip archives made and unpacked.
            ("files", "addFile" | "compress" | "extract") => {
                let text = |i: usize| arg(i).as_str().unwrap_or("").to_owned();
                let done = match method {
                    "addFile" => {
                        let data = arg(2).as_str().unwrap_or("");
                        if data.len() > 280 * 1024 * 1024 {
                            Err("that file is too big to add here (limit 200 MB)".to_owned())
                        } else {
                            base64::Engine::decode(&base64::engine::general_purpose::STANDARD, data)
                                .map_err(|_| "that file could not be read".to_owned())
                                .and_then(|bytes| self.workspace.add_file(&text(0), &text(1), &bytes))
                        }
                    }
                    "compress" => {
                        let paths: Vec<String> = arg(0).as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect()).unwrap_or_default();
                        self.workspace.compress(&paths, &text(1))
                    }
                    _ => self.workspace.extract(&text(0)),
                };
                Ok(match done {
                    Ok(path) => json!({ "ok": true, "path": path }),
                    Err(error) => json!({ "ok": false, "error": error }),
                })
            }
            ("files", "trashList") => Ok(self.workspace.trash_list().unwrap_or_else(|error| json!({ "error": error }))),
            // Deleting for good: only ever from the person's own Empty Trash or Delete Immediately, after they confirm.
            ("files", "emptyTrash") => Ok(match self.workspace.empty_trash(arg(0).as_str().unwrap_or("")) {
                Ok(gone) => json!({ "ok": true, "gone": gone }),
                Err(error) => json!({ "ok": false, "error": error }),
            }),
            // Space in Files: a look at the file, read only (the person's own, not the agent's).
            ("files", "peek") => Ok(match self.workspace.locate(arg(0).as_str().unwrap_or("")) {
                Ok(path) => crate::apps::files::peek::peek(&path),
                Err(error) => json!({ "kind": "none", "reason": error }),
            }),
            ("files", "show") => {
                if let (Ok(path), Some(d)) = (self.workspace.locate(arg(0).as_str().unwrap_or("")), self.dialogs.get()) {
                    d.show_path(&path);
                }
                Ok(Value::Null)
            }
            ("browser", _) => self.browser_call(method, args),
            ("surface", "setBounds") => {
                if let Some(b) = self.browser.get() {
                    b.set_bounds(parse_bounds(arg(0)));
                }
                Ok(Value::Null)
            }
            // Peek: where the card over the pages is.
            ("surface", "setPeekBounds") => {
                if let Some(b) = self.browser.get() {
                    b.set_peek_bounds(parse_bounds(arg(0)));
                }
                Ok(Value::Null)
            }
            // Split view: where the page beside goes.
            ("surface", "setBesideBounds") => {
                if let Some(b) = self.browser.get() {
                    b.set_beside_bounds(parse_bounds(arg(0)));
                }
                Ok(Value::Null)
            }
            ("models", _) => self.models_call(method, args),
            ("test", _) => self.test_call(method, args),
            ("downloads", _) => self.downloads_call(method, arg(0)),
            ("bookmarks", "toggle") => Ok(self.toggle_bookmark()),
            ("context", "page") => Ok(self.context_page()),
            ("context", "file") => Ok(self.context_file()),
            ("context", "selection") => Ok(self.context_selection()),

            ("bots", "get") => Ok(self.bots_state()),
            ("bots", "create") => {
                let result = lock(&self.bots).create(arg(0));
                Ok(self.bot_result(result))
            }
            ("bots", "update") => {
                let id = arg(0).get("id").and_then(Value::as_str).unwrap_or("");
                let draft = arg(0).get("draft").unwrap_or(&Value::Null);
                let result = lock(&self.bots).update(id, draft);
                Ok(self.bot_result(result))
            }
            ("bots", "move") => {
                let id = arg(0).get("id").and_then(Value::as_str).unwrap_or("");
                let direction = arg(0).get("direction").and_then(Value::as_str).unwrap_or("");
                let result = lock(&self.bots).move_bot(id, direction);
                Ok(match result {
                    Ok(()) => {
                        self.announce_bots();
                        ok(json!({}))
                    }
                    Err(e) => failed(e),
                })
            }
            ("bots", "remove") => Ok(self.remove_bot(arg(0).as_str().unwrap_or(""))),

            _ => {
                Err(BridgeError::NotAvailable(format!("{namespace}.{method} is not available in this build yet.")))
            }
        }
    }

    /// Removes everything Mobius keeps on this computer: saved keys, then the data folder's contents. The core is stopped first
    /// (its files are in use), and the application closes afterwards. Only ever touches the data folder.
    fn remove_data(&self) -> Value {
        // A folder this close to the root is not a data folder; refuse rather than empty it.
        if !is_safe_to_empty(&self.data_dir) {
            return failed("Mobius would not empty that folder.");
        }
        self.agent.forget_keys();
        lock(&self.endpoints).forget_keys();
        self.providers.forget_all();
        lock(&self.chatgpt).clone().sign_out();
        self.mcp_server.forget();
        self.core.stop_shared();
        // A checkpoint still being taken would write into the folder while it is emptied.
        wait_for_marks(&self.marking);
        // A few passes: a folder emptied while something still finishes writing into it (a store saving as it stops,
        // or on Windows a file held a moment by a scanner) fails once and goes on the next pass.
        let mut failures = 0;
        let mut removed = 0;
        for pass in 0..5 {
            if pass > 0 {
                std::thread::sleep(std::time::Duration::from_millis(200));
            }
            failures = 0;
            if let Ok(entries) = std::fs::read_dir(&self.data_dir) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    let result = if path.is_dir() { std::fs::remove_dir_all(&path) } else { std::fs::remove_file(&path) };
                    match result {
                        Ok(()) => removed += 1,
                        Err(_) => failures += 1,
                    }
                }
            }
            if failures == 0 {
                break;
            }
        }
        if let Some(quit) = self.quit.get() {
            quit();
        }
        if failures == 0 { ok(json!({ "removed": removed })) } else { failed(format!("{failures} items could not be removed. Close other programs using them and try again.")) }
    }

    /// The application is ending: the core is asked to stop (and killed if it does not), so nothing it started
    /// outlives the app or keeps its data folder in use.
    pub fn stop_core(&self) {
        self.homeserver.stop();
        self.device_voice.stop();
        self.device_sound.stop();
        self.device_loop.stop();
        self.device_studio.stop();
        self.device_pictures.stop();
        self.device_clips.stop();
        self.device_models.stop();
        self.antigravity.stop();
        self.meetings.shut();
        self.core.stop_shared();
    }

    /// How the application ends itself cleanly (used by tests to restart it the way a person would).
    pub fn set_quit(&self, quit: Arc<dyn Fn() + Send + Sync>) {
        let _ = self.quit.set(quit);
    }

    /// How a test asks the window system about itself (its size, its theme). Set by the shell.
    pub fn set_probe(&self, probe: ProbeFn) {
        let _ = self.probe.set(probe);
    }

    /// Lets tests talk to the core directly. Never turned on outside tests.
    pub fn enable_test_hooks(&self) {
        self.test_hooks.store(true, std::sync::atomic::Ordering::SeqCst);
    }

    fn test_call(&self, method: &str, args: &[Value]) -> Out {
        if !self.test_hooks.load(std::sync::atomic::Ordering::SeqCst) {
            return Err(BridgeError::NotAvailable("That is only for tests.".into()));
        }
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        match method {
            "coreCall" => {
                let name = arg(0).as_str().ok_or_else(|| BridgeError::Invalid("a method name is needed".into()))?;
                let params = if arg(1).is_null() { json!({}) } else { arg(1).clone() };
                self.core.call(name, params, Duration::from_secs(20)).map_err(|e| BridgeError::Invalid(match e {
                    crate::process::CallError::Rpc(r) => r.message,
                    other => format!("the core could not be reached ({other:?})"),
                }))
            }
            "views" => Ok(match self.browser.get() {
                Some(b) => {
                    let shown = b.showing();
                    Value::Array(b.list().into_iter().map(|(id, url, _, _)| match shown.iter().find(|(s, _)| *s == id) {
                        Some((_, r)) => {
                            let z = self.zoom();
                            let scaled = |n: i32| (f64::from(n) * z).round();
                            json!({ "id": id, "url": url, "visible": true, "bounds": { "x": scaled(r.x), "y": scaled(r.y), "width": scaled(r.width), "height": scaled(r.height) } })
                        }
                        None => json!({ "id": id, "url": url, "visible": false, "bounds": { "x": 0, "y": 0, "width": 0, "height": 0 } }),
                    }).collect())
                }
                None => json!([]),
            }),
            "quit" => {
                if let Some(quit) = self.quit.get() {
                    quit();
                }
                Ok(Value::Null)
            }
            "notices" => Ok(Value::Array(lock(&self.notices).clone())),
            "awake" => Ok(json!(lock(&self.keep_awake).as_ref().is_some_and(KeepAwake::is_holding))),
            "probe" => {
                let name = arg(0).as_str().ok_or_else(|| BridgeError::Invalid("a name is needed".into()))?;
                Ok(match name {
                    "zoom" => json!(self.zoom()),
                    other => self.probe.get().map_or(Value::Null, |p| p(other, arg(1))),
                })
            }
            "quickActive" => Ok(json!(lock(&self.quick).as_ref().is_some_and(QuickEntry::active))),
            "launcherKeyActive" => Ok(json!(lock(&self.launcher_key).as_ref().is_some_and(QuickEntry::active))),
            "launcherKeyPress" => {
                if let Some(key) = lock(&self.launcher_key).as_ref() {
                    key.press();
                }
                Ok(Value::Null)
            }
            "quickPress" => {
                if let Some(q) = lock(&self.quick).as_ref() {
                    q.press();
                }
                Ok(Value::Null)
            }
            "takeShortcut" => {
                // Another program owning a combination: the same system registration, under another owner.
                let accelerator = arg(0).as_str().ok_or_else(|| BridgeError::Invalid("a combination is needed".into()))?;
                let taken = self.dialogs.get().is_some_and(|d| d.shortcut_registrar().register(accelerator, Arc::new(|| {})));
                Ok(json!(taken))
            }
            "corePid" => Ok(self.core.pid().map_or(Value::Null, |p| json!(p))),
            "coreHistory" => Ok(json!(lock(&self.status_history).clone())),
            "crashCore" => {
                self.core.crash();
                Ok(Value::Null)
            }
            _ => Err(BridgeError::NotAvailable(format!("test.{method} does not exist."))),
        }
    }

    fn change(&self, store: &Mutex<Settings>, name: &str, change: &Value) -> Value {
        let mut s = lock(store);
        let before = s.get();
        if s.set(change) {
            let value = s.get();
            drop(s);
            if name == "preferences" {
                if before["approvalMode"] != value["approvalMode"] {
                    let _ = self.core.call("permissions.set_mode", json!({ "mode": value["approvalMode"] }), Duration::from_secs(5));
                }
                if before["computerUse"] != value["computerUse"] {
                    self.offer_computer(value["computerUse"] == Value::Bool(true));
                }
                if before["appAccess"] != value["appAccess"] || before["computerUse"] != value["computerUse"] {
                    let _ = self.core.call("permissions.set_rules", crate::assistant::access::rules_of(&value), Duration::from_secs(5));
                }
                if before["stayAwake"] != value["stayAwake"]
                    && let Some(awake) = lock(&self.keep_awake).as_mut()
                {
                    awake.set_when(value["stayAwake"].as_str().map(StayAwake::from_word).unwrap_or_default());
                }
                if before.pointer("/keybindings/quickEntry") != value.pointer("/keybindings/quickEntry")
                    && let Some(quick) = lock(&self.quick).as_mut()
                {
                    quick.set(value.pointer("/keybindings/quickEntry").and_then(Value::as_str).unwrap_or(""));
                }
                let talk = binding_in(&value, "talkAnywhere");
                if binding_in(&before, "talkAnywhere") != talk
                    && let Some(key) = lock(&self.talk_key).as_mut()
                {
                    key.set(&talk);
                }
                let live = binding_in(&value, "liveAnywhere");
                if binding_in(&before, "liveAnywhere") != live
                    && let Some(key) = lock(&self.live_key).as_mut()
                {
                    key.set(&live);
                }
                let launcher = launcher_binding_in(&value);
                if launcher_binding_in(&before) != launcher
                    && let Some(key) = lock(&self.launcher_key).as_mut()
                {
                    key.set(&launcher);
                }
                if before["reasoningEffort"] != value["reasoningEffort"] {
                    let _ = self.core.call("agent.set_effort", json!({ "effort": value["reasoningEffort"] }), Duration::from_secs(5));
                }
            }
            (self.emit)(&format!("mobius:{name}-changed"), value.clone());
            value
        } else {
            s.get()
        }
    }

    pub fn preference(&self, name: &str) -> Value {
        lock(&self.preferences).get().get(name).cloned().unwrap_or(Value::Null)
    }

    fn about(&self) -> Value {
        let core = self
            .core
            .call("core.ping", json!({}), Duration::from_secs(2))
            .ok()
            .and_then(|p| Some(json!({ "version": p.get("version")?.as_str()?, "protocol": p.get("protocol")?.as_u64()? })));
        json!({
            "app": mobius_core::VERSION,
            "engine": self.engine.get().map_or("unknown", String::as_str),
            "platform": std::env::consts::OS,
            "arch": std::env::consts::ARCH,
            "core": core,
            "dataFolder": self.data_dir.display().to_string(),
        })
    }
}

/// How a running task's tabs change hands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TabChange {
    TakeOver,
    HandBack,
    End,
}

/// What a new install starts with: its apps, and listening and speaking on this computer where there's a build of the
/// voice program for it (`on_device`).
#[must_use]
pub fn first_preferences(on_device: bool) -> Value {
    let mut start = json!({ "installedApps": preferences::DEFAULT_APPS });
    if on_device {
        start["listenWith"] = json!("device");
        start["listenFallback"] = json!("chat");
        // Speaking on this computer too: nothing is read aloud until the person speaks first or presses Listen (speakReplies stays automatic).
        start["speakWith"] = json!("device");
    }
    start
}

/// Listening for someone who never chose who listens, whose computer can do it while their chat model's server can't
/// (or none is set up): on this computer, as a new install starts, with the chat's server still next in case one that
/// can is added. A server that may listen is kept, and so is anything but the old starting choice. Nothing is
/// downloaded: listening here still waits for its Set up.
#[must_use]
pub fn listening_that_works(preferences: &Value, nothing_chosen: bool, chat_address: &str, on_device: bool) -> Option<Value> {
    let as_it_was = preferences["listenWith"] == "chat" && preferences["listenFallback"] == "off";
    (on_device && as_it_was && (nothing_chosen || !crate::sound::voice::chat_may_listen(chat_address))).then(|| json!({ "listenWith": "device", "listenFallback": "chat" }))
}

/// Writes `body` to `Exports/<name>.<ext>` in the workspace, numbering the name when one is already there; returns
/// the path inside the workspace.
fn save_export(workspace: &std::path::Path, name: &str, ext: &str, body: &[u8]) -> Result<String, String> {
    let clean: String = name.chars().map(|c| if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() { '-' } else { c }).collect();
    let clean = clean.trim().trim_matches('.');
    let clean = if clean.is_empty() { "Export" } else { clean };
    let folder = workspace.join("Exports");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    for n in 1..1000 {
        let file = if n < 2 { format!("{clean}.{ext}") } else { format!("{clean} {n}.{ext}") };
        match std::fs::OpenOptions::new().write(true).create_new(true).open(folder.join(&file)) {
            Ok(mut f) => {
                if let Err(e) = std::io::Write::write_all(&mut f, body) {
                    drop(f);
                    std::fs::remove_file(folder.join(&file)).ok();
                    return Err(e.to_string());
                }
                return Ok(format!("Exports/{file}"));
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("Exports has too many files with that name.".into())
}

/// An answer about a circuit, or why there is none.
fn circuit_said(said: Result<Value, String>) -> Value {
    said.map_or_else(|message| json!({ "ok": false, "message": message }), |mut v| { v["ok"] = json!(true); v })
}

/// Every tool the host registers with the core, as described to the model.
fn host_tools() -> impl Iterator<Item = Value> {
    tool_descriptions().into_iter().chain(mobius_workspace::files::tool_descriptions()).chain(crate::spaces::ways_tools::tool_descriptions()).chain(mobius_workspace::tasks::tool_descriptions()).chain(mobius_workspace::contacts::tool_descriptions()).chain(mobius_workspace::photos::tool_descriptions()).chain(mobius_workspace::paint_tools::tool_descriptions()).chain(mobius_workspace::design::tool_descriptions()).chain(mobius_workspace::look::tool_descriptions()).chain(mobius_workspace::facts::tool_descriptions()).chain(mobius_workspace::reading::tool_descriptions()).chain(mobius_workspace::calendar::tool_descriptions()).chain(mobius_workspace::sheets::tool_descriptions()).chain(crate::apps::mail::store::tool_descriptions()).chain(crate::assistant::memory::tool_descriptions()).chain(crate::assistant::schedules::tool_descriptions()).chain(crate::assistant::settings_tools::tool_descriptions()).chain(crate::apps::code::code_tests::tool_descriptions()).chain(crate::apps::code::code_preview::tool_descriptions()).chain(crate::apps::code::code_search::tool_descriptions()).chain(crate::apps::code::code_index::tool_descriptions()).chain(crate::apps::code::code_git::tool_descriptions()).chain(mobius_workspace::skills::tool_descriptions()).chain(crate::assistant::web::tool_descriptions()).chain(crate::apps::code::code_processes::tool_descriptions()).chain(crate::assistant::show::tool_descriptions()).chain(crate::apps::database::database::tool_descriptions()).chain(crate::data::data_tools::tool_descriptions()).chain(crate::assistant::comments::tool_descriptions()).chain(crate::making::images::tool_descriptions()).chain(crate::making::shots::tool_descriptions()).chain(crate::apps::music::song_make::tool_descriptions()).chain(crate::apps::video::film_plan::tool_descriptions()).chain(mobius_workspace::video::tool_descriptions()).chain(crate::apps::files::drives::tool_descriptions()).chain(crate::apps::calendar::day::tool_descriptions()).chain(crate::apps::music::bass::tool_descriptions()).chain(crate::apps::messages::messages_tools::tool_descriptions()).chain(crate::spaces::projects_tools::tool_descriptions()).chain(crate::apps::cad::cad_tools::tool_descriptions()).chain(crate::apps::circuits::circuit_tools::tool_descriptions()).chain(crate::apps::three_d::scene_tools::tool_descriptions()).chain(crate::apps::docs::pdf_tools::tool_descriptions()).chain(crate::apps::docs::papers_web::tool_descriptions()).chain(crate::sound::hearing::tool_descriptions()).chain(crate::apps::docs::publish_tools::tool_descriptions()).chain(crate::apps::video::motion_tools::tool_descriptions()).chain(crate::apps::code::terminal_pty::tool_descriptions())
}

#[cfg(test)]
mod tool_schema_tests {
    use serde_json::Value;

    /// Every empty string offered as an enum value, by where it is in the schema.
    fn empty_enums(v: &Value, at: &str, found: &mut Vec<String>) {
        match v {
            Value::Object(map) => {
                if let Some(Value::Array(values)) = map.get("enum") {
                    if values.iter().any(|x| x.as_str() == Some("")) {
                        found.push(at.to_owned());
                    }
                }
                for (k, x) in map {
                    empty_enums(x, &format!("{at}.{k}"), found);
                }
            }
            Value::Array(items) => items.iter().enumerate().for_each(|(i, x)| empty_enums(x, &format!("{at}[{i}]"), found)),
            _ => {}
        }
    }

    #[test]
    fn no_tool_offers_an_empty_string_as_a_choice_which_gemini_behind_antigravity_turns_down() {
        let mut found = Vec::new();
        for tool in super::host_tools() {
            let name = tool["name"].as_str().unwrap_or("?").to_owned();
            empty_enums(&tool, &name, &mut found);
        }
        assert!(found.is_empty(), "empty enum values (every Antigravity turn fails with these): {found:?}");
    }
}

#[cfg(test)]
mod edits_files_tests {
    #[test]
    fn a_change_to_a_file_is_told_from_a_look_at_one() {
        for (app, method) in [("circuits", "save"), ("docs", "save"), ("notes", "createPage"), ("sheets", "set"), ("sheets", "charts"), ("databases", "query"), ("databases", "linkNames"), ("databases", "importCsv"), ("tasks", "update"), ("files", "putBack"), ("forms", "setAnswers"), ("wiki", "save")] {
            assert!(super::edits_files(app, method), "{app}.{method}");
        }
        for (app, method) in [("docs", "read"), ("docs", "list"), ("docs", "export"), ("sheets", "read"), ("databases", "read"), ("databases", "readTable"), ("databases", "rowsNamed"), ("databases", "tables"), ("files", "trashList"), ("files", "copyOut"), ("mail", "save"), ("preferences", "set"), ("changes", "undoFile")] {
            assert!(!super::edits_files(app, method), "{app}.{method}");
        }
    }
}
#[cfg(test)]
mod checkpoint_tests {
    #[test]
    fn only_steps_that_may_change_the_workspace_take_a_checkpoint() {
        for tool in ["files.write", "files.move", "tasks.add", "calendar.add", "sheets.write", "design.edit", "pdf.fill", "code.test"] {
            assert!(super::may_change_workspace(tool), "{tool} changes the workspace");
        }
        for tool in ["files.read", "notes.search", "computer.front", "computer.windows", "computer.look", "computer.click", "computer.keys", "show.point", "show.note", "look.check", "facts.calc", "calendar.free", "sheets.analyze", "search.everything", "browser.click", "web.read"] {
            assert!(!super::may_change_workspace(tool), "{tool} leaves the workspace as it was");
        }
        // Every host tool, so a new one that writes isn't named like a reading one.
        for tool in super::host_tools() {
            let name = tool["name"].as_str().unwrap_or_default();
            if tool["capability"].as_str().is_some_and(|c| c.ends_with(".write")) && !name.starts_with("computer.") {
                assert!(super::may_change_workspace(name), "{name} writes but takes no checkpoint");
            }
        }
    }
}

#[cfg(test)]
mod moved_chat_tests {
    use serde_json::json;

    #[test]
    fn a_chat_that_moved_between_models_reads_in_the_order_it_was_asked() {
        let mine = vec![json!({ "role": "user", "text": "one", "at_ms": 1 }), json!({ "role": "assistant", "text": "a1" }), json!({ "role": "user", "text": "three", "at_ms": 3 }), json!({ "role": "assistant", "text": "a3" })];
        let theirs = vec![json!({ "role": "user", "text": "two", "at_ms": 2 }), json!({ "role": "assistant", "text": "a2" }), json!({ "role": "tool", "content": "x" })];
        let texts: Vec<String> = super::interleaved(mine, theirs).iter().map(|m| m["text"].as_str().unwrap_or("tool").to_owned()).collect();
        assert_eq!(texts, ["one", "a1", "two", "a2", "tool", "three", "a3"]);
    }
}

/// The most points a clip's waveform has: enough for a long sound block drawn at full width.
const VIDEO_PEAKS: usize = 4_000;
/// The largest clip read for its waveform.
const VIDEO_PEAKS_BYTES: u64 = 512 * 1024 * 1024;

/// A clip's sound as a waveform for the timeline: the lowest and highest sample over each `per` frames, about
/// [`VIDEO_PEAKS`] points, read from any file Mobius hears (WAV, MP3, M4A, a video's own sound...).
fn video_peaks(file: &std::path::Path, name: &str) -> Result<Value, String> {
    if std::fs::metadata(file).map_err(|e| e.to_string())?.len() > VIDEO_PEAKS_BYTES {
        return Err("that clip is too big to draw".into());
    }
    let bytes = std::fs::read(file).map_err(|e| e.to_string())?;
    let heard = mobius_audio::hear::decode::read(&bytes, name)?;
    let frames = heard.sound.left.len();
    let (per, points) = mobius_audio::sample::peaks(&heard.sound, frames.div_ceil(VIDEO_PEAKS).max(1));
    Ok(json!({ "ok": true, "rate": heard.sound.rate, "frames": frames, "per": per, "peaks": points }))
}
