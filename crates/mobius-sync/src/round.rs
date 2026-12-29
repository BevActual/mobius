//! A sync round between the workspace's synced folders and a Mobius server (docs/design/mobius-server.md, "How it
//! differs from drive sync"). The files stay the working copy: a round reads what changed in them into each document's
//! CRDT, pulls and applies other devices' changes, writes the merged text back, and sends what is new.
//!
//! A device keeps its state in its own folder: `state.json` (the cursor, what each file was when last read or
//! written, and the changes not yet sent), `index.y` and `docs/<id>.y` (each CRDT's whole state).

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex, PoisonError};
use std::time::UNIX_EPOCH;

use base64::Engine;
use base64::engine::general_purpose::STANDARD as B64;
use serde::{Deserialize, Serialize};

use crate::chunk::{self, Descriptor, INLINE, MAX_WHOLE};
use crate::doc::{Content, IndexDoc, TextDoc};
use crate::key::{VaultKey, new_doc_id, sha256_hex};
use crate::remote::{Kind, MAX_BLOB, MAX_KEPT, Remote, Version};
use crate::share::Space;
use crate::{Res, seal};

/// The folders synced, inside the workspace: every app's own folder (stage 2). Left out: Code (repositories, with
/// their own sync) and the terminal's.
const FOLDERS_BY_HAND: [&str; 34] = [
    "boards", "browser", "cad", "calendar", "canvas", "cards", "contacts", "databases", "designs", "docs", "forms", "media", "money", "motion", "notebooks",
    "notes", "passwords", "pdf", "photos", "projects", "publish", "reading", "recordings", "research", "rooms", "scene", "sheets", "skills", "slides", "studio", "type", "video",
    "views", "wiki",
];
/// Those above, for the apps without a card yet, and what the cards say syncs.
pub static FOLDERS: LazyLock<Vec<&'static str>> = LazyLock::new(|| FOLDERS_BY_HAND.into_iter().chain(mobius_apps::things().filter(|t| t.sync).map(|t| t.folder.as_str())).collect());
/// What a file being written is called until it is whole; never synced.
const TMP: &str = ".mobius-tmp";
/// A document gets a snapshot once it has this many changes on the server, or this many bytes of them.
pub const SNAPSHOT_AFTER: u32 = 200;
pub const SNAPSHOT_BYTES: u64 = 1024 * 1024;
/// A text or JSON file bigger than this is left out ("too big to sync"); other files go in pieces up to
/// [`MAX_WHOLE`].
pub const MAX_FILE: u64 = 4 * 1024 * 1024;

/// What a file was when this device last read or wrote it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct Known {
    path: String,
    hash: String,
    size: u64,
    modified_ms: u64,
}

/// What this device knows of a document's changes on the server.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DocMeta {
    /// Changes since its last snapshot, and their bytes.
    changes: u32,
    bytes: u64,
    /// The newest of its changes pulled.
    last_seq: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct State {
    joined: bool,
    cursor: u64,
    files: BTreeMap<String, Known>,
    docs: BTreeMap<String, DocMeta>,
    /// Updates not yet sent, by document, base64.
    outbox: BTreeMap<String, Vec<String>>,
    /// When this device last let the server remove pieces no document lists any more (ms).
    #[serde(default)]
    swept_ms: u64,
    /// Whole files (pictures, recordings) this device changed, by document: the hash of what it set, until another
    /// device's change builds on it. A change from elsewhere that didn't means the two were made at once, and this
    /// device keeps its copy beside the other's.
    #[serde(default)]
    whole_mine: BTreeMap<String, String>,
    /// A shared folder's documents edited here and when their last version went to the server (step 5b).
    #[serde(default)]
    kept: BTreeMap<String, Kept>,
    /// Documents changed since their files were last written, so a round looks at those alone and not at every file
    /// there is. A file held back stays here until it is written. None (from before this was kept) means any may be.
    #[serde(default)]
    unwritten: Option<BTreeSet<String>>,
    /// Documents that changes from elsewhere reached and whose files here don't have them yet: each as its file still
    /// has it (its state, base64). An edit made in such a file was made on that, not on what the document says now.
    #[serde(default)]
    as_filed: BTreeMap<String, String>,
}

/// When a document edited here last had a version kept, and whether it changed since.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Kept {
    sent_ms: u64,
    edited_ms: u64,
    waiting: bool,
}

/// A shared folder keeps a version of a document edited here at most this often while someone keeps typing…
pub const VERSION_EVERY_MS: u64 = 10 * 60 * 1000;
/// …and once they stop for this long, the version they stopped at.
pub const VERSION_QUIET_MS: u64 = 2 * 60 * 1000;

/// What a round did.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub pulled: usize,
    pub sent: usize,
    pub written: usize,
    pub deleted: usize,
    pub renamed: usize,
    /// Files both devices had before they first synced, with different text: kept side by side.
    pub kept_both: usize,
    pub too_big: Vec<String>,
    /// A big file may still be being written, so it waits for a later round.
    pub waiting: bool,
    /// Pieces of big files the server removed this round, none listed by a document any more.
    pub swept: u64,
    /// Workspace paths this round wrote, moved or deleted here, so the apps showing them read them again.
    pub changed: Vec<String>,
}

/// What a round should do beyond the usual.
#[derive(Default)]
pub struct RoundOptions<'a> {
    /// Workspace paths not to send or overwrite yet: the agent's changes waiting for Keep.
    pub held: HashSet<String>,
    /// The invite code, for the round that makes the vault.
    pub invite: Option<&'a str>,
    /// Called before the round first writes a file, and before it first takes away what no merge kept (a deletion, or a
    /// picture replaced), which it is told with true: the workspace's checkpoint "Before sync". When it fails, nothing
    /// is written this round.
    pub before_here: Option<&'a dyn Fn(bool) -> Res<()>>,
    /// A big file changed less than this ago (ms) may still be being written, as a recording is: it waits, and
    /// [`Report::waiting`] says so.
    pub settle_ms: u64,
    /// Held while a file is put in place, moved or deleted here: the turn the workspace's own saves take
    /// (`mobius_workspace::saving`), so neither lands between the other's look at the file and its write.
    pub turn: Option<&'a dyn Fn() -> Box<dyn std::any::Any>>,
}

/// Which part of the workspace a device's round covers.
#[derive(Debug, Clone, Default)]
pub struct Scope {
    /// A shared folder's round: the workspace folder it lives in (`docs/Trip`). Paths in its index are relative to it.
    /// None for a person's own vault, which covers every synced folder but the shared ones.
    pub folder: Option<String>,
    /// A read-only member: changes made here are never sent.
    pub read_only: bool,
}

/// The documents this device keeps, each read from its file when first asked for: a round that brings one edit reads
/// one document, not all of them.
struct Docs {
    dir: PathBuf,
    /// Every document there is, read or not.
    ids: HashSet<String>,
    read: Mutex<HashMap<String, Arc<TextDoc>>>,
}

impl Docs {
    fn open(dir: PathBuf) -> Docs {
        let names = fs::read_dir(&dir).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().into_owned());
        Docs { ids: names.filter_map(|n| n.strip_suffix(".y").map(str::to_string)).collect(), dir, read: Mutex::default() }
    }

    fn file(&self, id: &str) -> PathBuf {
        self.dir.join(format!("{id}.y"))
    }

    fn has(&self, id: &str) -> bool {
        self.ids.contains(id)
    }

    /// A document, or None when there is none. One that can't be read is an error, never an empty document: that
    /// would be sent and written as if everything in it had been deleted.
    fn get(&self, id: &str) -> Res<Option<Arc<TextDoc>>> {
        if !self.has(id) {
            return Ok(None);
        }
        let mut read = self.read.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(d) = read.get(id) {
            return Ok(Some(d.clone()));
        }
        let bytes = fs::read(self.file(id)).map_err(|e| format!("sync state unreadable: {e}"))?;
        let d = Arc::new(TextDoc::load(&bytes)?);
        read.insert(id.to_string(), d.clone());
        Ok(Some(d))
    }

    /// The same, made when there is none.
    fn get_or_new(&mut self, id: &str) -> Res<Arc<TextDoc>> {
        if let Some(d) = self.get(id)? {
            return Ok(d);
        }
        let d = Arc::new(TextDoc::new());
        self.ids.insert(id.to_string());
        self.read.get_mut().unwrap_or_else(PoisonError::into_inner).insert(id.to_string(), d.clone());
        Ok(d)
    }
}

/// One device's sync with one vault.
pub struct Device {
    workspace: PathBuf,
    scope: Scope,
    /// Shared folders, left to their own rounds (a person's own vault only; read from its spaces document).
    except: Vec<String>,
    state_dir: PathBuf,
    key: VaultKey,
    state: State,
    index: IndexDoc,
    docs: Docs,
    /// Documents whose CRDT changed since loading, to save.
    dirty: BTreeSet<String>,
    /// Added to the clock, for tests of what happens later.
    skew: u64,
}

fn stat(p: &Path) -> Option<(u64, u64)> {
    let m = fs::metadata(p).ok()?;
    let ms = m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
    Some((m.len(), ms))
}

/// A path the index may name: a file inside a synced folder, no `..`, nothing Windows can't name.
pub fn path_ok(path: &str) -> bool {
    let Some((top, _)) = path.split_once('/') else { return false };
    FOLDERS.contains(&top) && name_ok(path)
}

/// Hidden names apps keep their own files under, which sync like any other: a workbook's sheet order, charts,
/// conditional formatting and cell styles (Sheets), when each page was made (Notes and the apps like it), comments kept
/// beside an app's pages, and Photos' generated layers, saved looks and smart albums. Every other hidden name (the
/// Trash, deleted items, local kept versions, a code project's `.git`) stays on its computer.
pub const SYNCED_HIDDEN: [&str; 10] = [".order", ".charts.json", ".rules.json", ".styles.json", ".view.json", ".created.json", ".comments", ".layers", ".presets", ".smart.json"];

fn hidden(part: &str) -> bool {
    part.starts_with('.') && !SYNCED_HIDDEN.contains(&part)
}

/// A relative path with nothing hidden (but the app files above), no `..` and nothing Windows can't name.
fn name_ok(path: &str) -> bool {
    !path.ends_with(TMP)
        && !path.split('/').any(hidden)
        && path.len() < 400
        && path.split('/').all(|part| !part.is_empty() && part != "." && part != ".." && !part.starts_with(' ') && !part.ends_with(' ') && !part.ends_with('.'))
        && !path.chars().any(|c| c.is_control() || matches!(c, '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
}

/// `docs/Plan.md` → `docs/Plan (2).md`; `studio/Take` → `studio/Take (2)`. An app's hidden file
/// (`sheets/Budget/.charts.json`) is numbered without its dot (`charts (2).json`), as a copy the app won't read.
fn numbered(path: &str, n: usize) -> String {
    let (dir, name) = path.rsplit_once('/').map_or(("", path), |(d, f)| (d, f));
    let name = if SYNCED_HIDDEN.contains(&name) { &name[1..] } else { name };
    let (stem, ext) = match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => (stem, format!(".{ext}")),
        _ => (name, String::new()),
    };
    let dir = if dir.is_empty() { String::new() } else { format!("{dir}/") };
    format!("{dir}{stem} ({n}){ext}")
}

/// Where a file is written before it takes its place.
fn beside(p: &Path) -> PathBuf {
    let mut tmp = p.as_os_str().to_owned();
    tmp.push(TMP);
    PathBuf::from(tmp)
}

impl Device {
    /// Opens (or starts) a device's sync state for a workspace.
    pub fn open(workspace: impl Into<PathBuf>, state_dir: impl Into<PathBuf>, key: VaultKey) -> Res<Device> {
        let (workspace, state_dir) = (workspace.into(), state_dir.into());
        let state: State = match fs::read(state_dir.join("state.json")) {
            Ok(b) => serde_json::from_slice(&b).map_err(|e| format!("sync state unreadable: {e}"))?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => State::default(),
            Err(e) => return Err(format!("sync state unreadable: {e}")),
        };
        let index = match fs::read(state_dir.join("index.y")) {
            Ok(b) => IndexDoc::load(&b)?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => IndexDoc::new(),
            Err(e) => return Err(format!("sync state unreadable: {e}")),
        };
        let docs = Docs::open(state_dir.join("docs"));
        // Read now, so a damaged list says so here and isn't taken for an empty one.
        docs.get(&key.spaces_id())?;
        docs.get(&key.jobs_id())?;
        let mut d = Device { workspace, scope: Scope::default(), except: Vec::new(), state_dir, key, state, index, docs, dirty: BTreeSet::new(), skew: 0 };
        d.except = d.shared_folders();
        Ok(d)
    }

    /// The same, for a shared folder's round.
    pub fn open_space(workspace: impl Into<PathBuf>, state_dir: impl Into<PathBuf>, key: VaultKey, scope: Scope) -> Res<Device> {
        let mut d = Device::open(workspace, state_dir, key)?;
        if scope.folder.as_deref().is_none_or(|f| !path_ok(f)) {
            return Err("A shared folder must be inside an app's folder.".into());
        }
        d.scope = scope;
        d.except.clear();
        Ok(d)
    }

    /// The shared folders this person is in, by space id (their own vault only).
    pub fn spaces(&self) -> BTreeMap<String, Space> {
        if self.scope.folder.is_some() {
            return BTreeMap::new();
        }
        let Some(d) = self.docs.get(&self.key.spaces_id()).ok().flatten() else { return BTreeMap::new() };
        let Ok(serde_json::Value::Object(map)) = serde_json::from_slice::<serde_json::Value>(&d.content(Content::Json)) else { return BTreeMap::new() };
        map.into_iter().filter_map(|(id, v)| Some((id, serde_json::from_value::<Space>(v).ok()?))).collect()
    }

    /// Adds, changes or (with None) forgets a shared folder. It reaches this person's other devices with the next
    /// round, which also hands the folder's files over from this vault to the space.
    pub fn set_space(&mut self, id: &str, space: Option<&Space>) -> Res<()> {
        if self.scope.folder.is_some() {
            return Err("Only your own vault lists shared folders.".into());
        }
        let mut map: serde_json::Map<String, serde_json::Value> = self.spaces().into_iter().filter_map(|(k, v)| Some((k, serde_json::to_value(v).ok()?))).collect();
        match space {
            Some(s) => {
                if !path_ok(&s.folder) || !s.folder.contains('/') {
                    return Err("A shared folder must be inside an app's folder.".into());
                }
                map.insert(id.to_string(), serde_json::to_value(s).map_err(|e| e.to_string())?);
            }
            None => {
                map.remove(id);
            }
        }
        let bytes = serde_json::to_vec(&serde_json::Value::Object(map)).map_err(|e| e.to_string())?;
        let sid = self.key.spaces_id();
        if let Some(u) = self.doc(&sid)?.set_content(Content::Json, &bytes)? {
            self.touched(&sid);
            self.queue(&sid, u);
        }
        self.except = self.shared_folders();
        self.save()
    }

    /// The job list (docs/design/mobius-job-runner.md), by job id (own vault only).
    pub fn jobs(&self) -> BTreeMap<String, crate::job::Job> {
        if self.scope.folder.is_some() {
            return BTreeMap::new();
        }
        let Some(d) = self.docs.get(&self.key.jobs_id()).ok().flatten() else { return BTreeMap::new() };
        let Ok(serde_json::Value::Object(map)) = serde_json::from_slice::<serde_json::Value>(&d.content(Content::Json)) else { return BTreeMap::new() };
        map.into_iter().filter_map(|(id, v)| Some((id, serde_json::from_value::<crate::job::Job>(v).ok()?))).collect()
    }

    /// Adds or changes a job. It reaches the person's other computers, and their runner, with the next round.
    pub fn set_job(&mut self, id: &str, job: &crate::job::Job) -> Res<()> {
        if self.scope.folder.is_some() {
            return Err("Only your own vault keeps jobs.".into());
        }
        if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return Err("That isn't a job's id.".into());
        }
        let mut jobs = self.jobs();
        jobs.insert(id.to_string(), job.clone());
        let map: serde_json::Map<String, serde_json::Value> = crate::job::trimmed(jobs.into_iter().collect()).into_iter().filter_map(|(k, v)| Some((k, serde_json::to_value(v).ok()?))).collect();
        let bytes = serde_json::to_vec(&serde_json::Value::Object(map)).map_err(|e| e.to_string())?;
        let jid = self.key.jobs_id();
        if let Some(u) = self.doc(&jid)?.set_content(Content::Json, &bytes)? {
            self.touched(&jid);
            self.queue(&jid, u);
        }
        self.save()
    }

    fn shared_folders(&self) -> Vec<String> {
        self.spaces().into_values().map(|s| s.folder).collect()
    }

    /// Whether this round covers a path of its index.
    fn ok(&self, path: &str) -> bool {
        match &self.scope.folder {
            Some(_) => name_ok(path) && path.len() < 400,
            None => path_ok(path) && !self.except.iter().any(|f| path.starts_with(&format!("{f}/"))),
        }
    }

    /// Where an index path is on disk.
    fn disk(&self, path: &str) -> PathBuf {
        match &self.scope.folder {
            Some(f) => self.workspace.join(f).join(path),
            None => self.workspace.join(path),
        }
    }

    /// An index path as a workspace path.
    fn shown(&self, path: &str) -> String {
        match &self.scope.folder {
            Some(f) => format!("{f}/{path}"),
            None => path.to_string(),
        }
    }

    /// A workspace path as an index path, if this round covers it.
    fn inside(&self, path: &str) -> Option<String> {
        let p = match &self.scope.folder {
            Some(f) => path.strip_prefix(&format!("{f}/"))?.to_string(),
            None => path.to_string(),
        };
        self.ok(&p).then_some(p)
    }

    /// Files of folders now shared leave this vault: forgotten here and taken out of its index without deleting
    /// them (every device that sees them go also sees they are shared), so the spaces' rounds take them over.
    fn hand_over(&mut self) {
        if self.except.is_empty() {
            return;
        }
        let index_id = self.key.index_id();
        let leaving: Vec<String> = self.index.entries().into_iter().filter(|(_, e)| !e.gone && path_ok(&e.path) && !self.ok(&e.path)).map(|(id, _)| id).collect();
        for id in leaving {
            let u = self.index.remove(&id);
            self.queue(&index_id, u);
        }
        let except = self.except.clone();
        self.state.files.retain(|_, k| !except.iter().any(|f| k.path.starts_with(&format!("{f}/"))));
    }

    fn save(&mut self) -> Res<()> {
        let docs_dir = self.state_dir.join("docs");
        fs::create_dir_all(&docs_dir).map_err(|e| format!("could not save sync state: {e}"))?;
        for id in std::mem::take(&mut self.dirty) {
            if let Some(d) = self.docs.get(&id)? {
                mobius_save::whole(self.docs.file(&id), d.state()).map_err(|e| format!("could not save sync state: {e}"))?;
            }
        }
        mobius_save::whole(self.state_dir.join("index.y"), self.index.state()).map_err(|e| format!("could not save sync state: {e}"))?;
        mobius_save::json(&self.state_dir.join("state.json"), &self.state).map_err(|e| format!("could not save sync state: {e}"))
    }

    fn queue(&mut self, doc: &str, update: Vec<u8>) {
        self.state.outbox.entry(doc.to_string()).or_default().push(B64.encode(update));
    }

    fn doc(&mut self, id: &str) -> Res<Arc<TextDoc>> {
        self.docs.get_or_new(id)
    }

    /// Notes that a document changed: to save, and for its file to be written.
    fn touched(&mut self, id: &str) {
        self.dirty.insert(id.to_string());
        if let Some(u) = &mut self.state.unwritten {
            u.insert(id.to_string());
        }
    }

    /// Before a change from elsewhere goes into a document: how the document's file here has it, until it is written.
    fn keep_as_filed(&mut self, id: &str) -> Res<()> {
        if self.state.files.contains_key(id) && !self.state.as_filed.contains_key(id)
            && let Some(d) = self.docs.get(id)?
        {
            self.state.as_filed.insert(id.to_string(), B64.encode(d.state()));
        }
        Ok(())
    }

    /// Puts what a file says now into its document, as an edit of what the file said before: whatever reached the
    /// document since stays in it. The update, or None when nothing changed.
    fn edited(&mut self, id: &str, kind: Content, bytes: &[u8]) -> Res<Option<Vec<u8>>> {
        let doc = self.doc(id)?;
        let Some(was) = self.state.as_filed.get(id) else { return doc.set_content(kind, bytes) };
        let was = TextDoc::load(&B64.decode(was).map_err(|e| e.to_string())?)?;
        let update = was.set_content(kind, bytes)?;
        if let Some(u) = &update {
            doc.apply(u)?;
            self.state.as_filed.insert(id.to_string(), B64.encode(was.state()));
        }
        Ok(update)
    }

    /// Every synced file in the workspace: path → (size, modified).
    fn local_files(&self) -> BTreeMap<String, (u64, u64)> {
        fn walk(d: &Device, dir: &Path, rel: &str, out: &mut BTreeMap<String, (u64, u64)>) {
            let Ok(rd) = fs::read_dir(dir) else { return };
            for e in rd.flatten() {
                let name = e.file_name().to_string_lossy().into_owned();
                if hidden(&name) {
                    continue;
                }
                let rel = if rel.is_empty() { name } else { format!("{rel}/{name}") };
                let Ok(ft) = e.file_type() else { continue };
                if ft.is_dir() {
                    if d.scope.folder.is_some() || !d.except.contains(&rel) {
                        walk(d, &e.path(), &rel, out);
                    }
                } else if ft.is_file() && d.ok(&rel)
                    && let Some(s) = stat(&e.path())
                {
                    out.insert(rel, s);
                }
            }
        }
        let mut out = BTreeMap::new();
        match &self.scope.folder {
            Some(f) => walk(self, &self.workspace.join(f), "", &mut out),
            None => {
                for f in FOLDERS.iter() {
                    walk(self, &self.workspace.join(f), f, &mut out);
                }
            }
        }
        out
    }

    /// How many files here changed since the last round that reached the server, so they still wait to go.
    pub fn unsent(&self) -> usize {
        let here = self.local_files();
        let known: BTreeMap<&str, &Known> = self.state.files.values().map(|k| (k.path.as_str(), k)).collect();
        let changed = here.iter().filter(|(p, (size, at))| known.get(p.as_str()).is_none_or(|k| (k.size, k.modified_ms) != (*size, *at))).count();
        changed + known.keys().filter(|p| self.ok(p) && !here.contains_key(**p)).count()
    }

    /// Where each live document goes: its index path, and when two share one, the lowest id keeps it and the rest
    /// are numbered (the same on every device).
    fn placements(&self) -> BTreeMap<String, String> {
        let mut by_path: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for (id, e) in self.index.entries() {
            if !e.gone && self.ok(&e.path) {
                by_path.entry(e.path).or_default().push(id);
            }
        }
        let taken: HashSet<String> = by_path.keys().cloned().collect();
        let mut out = BTreeMap::new();
        for (path, mut ids) in by_path {
            ids.sort();
            let mut n = 2;
            for (i, id) in ids.into_iter().enumerate() {
                let p = if i == 0 {
                    path.clone()
                } else {
                    while taken.contains(&numbered(&path, n)) || out.values().any(|v: &String| *v == numbered(&path, n)) {
                        n += 1;
                    }
                    numbered(&path, n)
                };
                out.insert(id, p);
            }
        }
        out
    }

    /// Pulls everything new. A change that won't open stops the round before anything is written.
    fn pull(&mut self, remote: &dyn Remote, report: &mut Report) -> Res<()> {
        let (vault, index_id, seal_key) = (self.key.vault_id(), self.key.index_id(), self.key.seal_key());
        loop {
            let page = remote.changes(self.state.cursor)?;
            for c in &page.changes {
                let plain = seal::open(&seal_key, &vault, &c.doc, &c.blob)?;
                if c.doc == index_id {
                    self.index.apply(&plain)?;
                } else {
                    self.keep_as_filed(&c.doc)?;
                    self.doc(&c.doc)?.apply(&plain)?;
                    self.touched(&c.doc);
                }
                let m = self.state.docs.entry(c.doc.clone()).or_default();
                if c.kind == Kind::Snapshot {
                    (m.changes, m.bytes) = (0, 0);
                }
                m.changes += 1;
                m.bytes += c.blob.len() as u64;
                m.last_seq = m.last_seq.max(c.seq);
                self.state.cursor = self.state.cursor.max(c.seq);
                report.pulled += 1;
            }
            if !page.more || page.changes.is_empty() {
                break;
            }
        }
        Ok(())
    }

    /// One round: pull, read local changes, write the merged documents, send, and compact.
    pub fn round(&mut self, remote: &dyn Remote, opts: &RoundOptions) -> Res<Report> {
        let mut report = Report::default();
        if !self.state.joined {
            remote.join(opts.invite)?;
            self.state.joined = true;
        }
        let (vault, index_id, seal_key) = (self.key.vault_id(), self.key.index_id(), self.key.seal_key());
        // Paths held back, as this round's index names them.
        let held: HashSet<String> = opts.held.iter().filter_map(|p| self.inside(p)).collect();

        // 1. Read what changed here into the documents first, so the edit made here is measured against the text
        // it was made on. Only a device's very first round pulls first, to meet the documents already in the vault.
        let first = self.state.files.is_empty() && self.state.cursor == 0;
        if first {
            self.pull(remote, &mut report)?;
        }
        self.except = self.shared_folders();
        self.hand_over();
        let local = self.local_files();
        let mut place = self.placements();
        let id_at: HashMap<String, String> = place.iter().map(|(id, p)| (p.clone(), id.clone())).collect();
        let mut read: HashMap<String, (u64, u64)> = HashMap::new(); // path → (size, modified) read now
        // Files that couldn't be read as what they are (half-written JSON, say): left alone this round.
        let mut unreadable: HashSet<String> = HashSet::new();
        // Files this device knew that are no longer where it left them: renamed or deleted.
        let missing: Vec<(String, Known)> =
            self.state.files.iter().filter(|(_, k)| !local.contains_key(&k.path) && !held.contains(&k.path)).map(|(id, k)| (id.clone(), k.clone())).collect();
        let mut renamed_to: HashMap<String, String> = HashMap::new(); // new path → id
        let mut edited: HashSet<String> = HashSet::new(); // documents edited here this round
        let mut known_at: HashMap<String, String> = HashMap::new();
        for (id, k) in &self.state.files {
            known_at.entry(k.path.clone()).or_insert_with(|| id.clone());
        }
        for (path, &(size, modified)) in &local {
            // A read-only member's edits stay here: step 3 doesn't write over a file changed since it was written.
            if held.contains(path) || self.scope.read_only {
                continue;
            }
            let known_here = known_at.get(path).cloned();
            if let Some(id) = &known_here
                && let Some(k) = self.state.files.get(id)
                && (k.size, k.modified_ms) == (size, modified)
            {
                continue;
            }
            let kind = Content::of(path);
            if size > if kind == Content::Whole { MAX_WHOLE } else { MAX_FILE } {
                report.too_big.push(path.clone());
                continue;
            }
            let age = now_ms().checked_sub(modified);
            if kind == Content::Whole && size > INLINE && age.is_some_and(|age| age < opts.settle_ms) {
                report.waiting = true;
                unreadable.insert(path.clone());
                continue;
            }
            // A big file goes in pieces now, and its document keeps the list of them.
            let bytes = if kind == Content::Whole && size > INLINE {
                chunk::send(&self.disk(path), &self.key, remote).map(|d| d.to_bytes())
            } else {
                fs::read(self.disk(path)).map_err(|e| e.to_string())
            };
            let Ok(bytes) = bytes else {
                unreadable.insert(path.clone());
                continue;
            };
            if TextDoc::new().set_content(kind, &bytes).is_err() {
                unreadable.insert(path.clone());
                continue;
            }
            let hash = sha256_hex(&bytes);
            read.insert(path.clone(), (size, modified));
            match known_here.or_else(|| id_at.get(path).cloned()) {
                Some(id) if self.state.files.contains_key(&id) => {
                    if self.state.files.get(&id).is_some_and(|k| k.hash == hash) {
                        self.state.files.insert(id, Known { path: path.clone(), hash, size, modified_ms: modified });
                        continue;
                    }
                    if let Some(u) = self.edited(&id, kind, &bytes)? {
                        self.touched(&id);
                        self.queue(&id, u);
                        edited.insert(id.clone());
                        if kind == Content::Whole {
                            self.state.whole_mine.insert(id.clone(), hash.clone());
                        }
                    }
                    self.state.files.insert(id, Known { path: path.clone(), hash, size, modified_ms: modified });
                }
                Some(id) => {
                    // A document another device made, at a path where this device already had a file before they
                    // first met. The same text: they're one. Different: this device's text becomes a document of its own.
                    let there = self.docs.get(&id)?;
                    let arrived = there.as_ref().is_some_and(|d| d.has(kind) || (matches!(kind, Content::Text | Content::Table) && d.same(kind, &bytes)));
                    if arrived && there.is_some_and(|d| d.same(kind, &bytes)) {
                        self.state.files.insert(id, Known { path: path.clone(), hash, size, modified_ms: modified });
                    } else if !arrived {
                        // Its content hasn't arrived: send this device's as its first edit.
                        if let Some(u) = self.doc(&id)?.set_content(kind, &bytes)? {
                            self.touched(&id);
                            self.queue(&id, u);
                        }
                        self.state.files.insert(id, Known { path: path.clone(), hash, size, modified_ms: modified });
                    } else {
                        let new_id = new_doc_id()?;
                        let mut n = 2;
                        while local.contains_key(&numbered(path, n)) || place.values().any(|p| *p == numbered(path, n)) {
                            n += 1;
                        }
                        let new_path = numbered(path, n);
                        if let Some(u) = self.doc(&new_id)?.set_content(kind, &bytes)? {
                            self.touched(&new_id);
                            self.queue(&new_id, u);
                        }
                        let u = self.index.put(&new_id, &new_path);
                        self.queue(&index_id, u);
                        place.insert(new_id, new_path);
                        report.kept_both += 1;
                        // The file at `path` is now the other device's: written below.
                    }
                }
                None => {
                    // New here, or a file this device knew, moved.
                    let moved = missing.iter().find(|(id, k)| k.hash == hash && !renamed_to.values().any(|v| v == id)).map(|(id, _)| id.clone());
                    let id = match moved {
                        Some(id) => {
                            renamed_to.insert(path.clone(), id.clone());
                            report.renamed += 1;
                            // Moved to a name of another kind (Plan.md to Plan.txt is the same; .json to .txt isn't).
                            if let Some(u) = self.edited(&id, kind, &bytes)? {
                                self.touched(&id);
                                self.queue(&id, u);
                            }
                            id
                        }
                        None => {
                            let id = new_doc_id()?;
                            if let Some(u) = self.doc(&id)?.set_content(kind, &bytes)? {
                                self.touched(&id);
                                self.queue(&id, u);
                            }
                            id
                        }
                    };
                    let u = self.index.put(&id, path);
                    self.queue(&index_id, u);
                    place.insert(id.clone(), path.clone());
                    self.state.files.insert(id, Known { path: path.clone(), hash, size, modified_ms: modified });
                }
            }
        }
        // What is still missing was deleted here.
        for (id, k) in &missing {
            if renamed_to.values().any(|v| v == id) {
                continue;
            }
            if place.get(id).is_some_and(|p| *p != k.path) {
                // Another device moved it: written at its new place below.
                continue;
            }
            let u = self.index.remove(id);
            self.queue(&index_id, u);
            place.remove(id);
            self.state.files.remove(id);
        }

        // 2. Pull everything new.
        if !first {
            self.pull(remote, &mut report)?;
        }
        self.except = self.shared_folders();
        self.hand_over();

        // 3. Write what the documents say now.
        // Whether the checkpoint was asked for: Some(true) once it was for something taken away.
        let mut checkpointed: Option<bool> = None;
        let before = |checkpointed: &mut Option<bool>, takes: bool| -> Res<()> {
            if checkpointed.is_none_or(|was| takes && !was) {
                if let Some(f) = opts.before_here {
                    f(takes)?;
                }
                *checkpointed = Some(takes);
            }
            Ok(())
        };
        let entries = self.index.entries();
        for (id, e) in &entries {
            if !e.gone || !self.ok(&e.path) {
                continue;
            }
            let Some(k) = self.state.files.get(id).cloned() else { continue };
            if held.contains(&k.path) {
                continue;
            }
            let p = self.disk(&k.path);
            match stat(&p) {
                Some((size, modified)) if edited.contains(id) || (size, modified) != (k.size, k.modified_ms) => {
                    // Deleted there, edited here: the edit wins and the document comes back.
                    let u = self.index.put(id, &k.path);
                    self.queue(&index_id, u);
                }
                Some(_) => {
                    before(&mut checkpointed, true)?;
                    let _turn = opts.turn.map(|t| t());
                    if stat(&p) != Some((k.size, k.modified_ms)) {
                        continue; // Saved this moment: the next round reads it, and the edit wins.
                    }
                    fs::remove_file(&p).map_err(|e| format!("could not delete {}: {e}", k.path))?;
                    self.state.files.remove(id);
                    report.deleted += 1;
                    report.changed.push(k.path.clone());
                }
                None => {
                    self.state.files.remove(id);
                }
            }
        }
        let place = {
            // Recomputed: the index may have changed in step 2, and every device must agree on who keeps a name.
            let mut p = self.placements();
            p.retain(|id, _| self.docs.has(id));
            p
        };
        // Moves first, so two documents swapping names (as numbering can) don't wait on each other. A file changed
        // since step 1 read it stays where it is until the next round has read the change.
        let mut stay: HashSet<String> = HashSet::new();
        for (id, path) in &place {
            let Some(k) = self.state.files.get(id).cloned() else { continue };
            if k.path == *path || held.contains(path) || held.contains(&k.path) {
                continue;
            }
            let from = self.disk(&k.path);
            match stat(&from) {
                Some(s) if s != (k.size, k.modified_ms) => {
                    stay.insert(id.clone());
                }
                Some(_) => {
                    before(&mut checkpointed, false)?;
                    let _turn = opts.turn.map(|t| t());
                    if stat(&from) != Some((k.size, k.modified_ms)) {
                        stay.insert(id.clone());
                        continue;
                    }
                    fs::remove_file(&from).map_err(|e| format!("could not move {}: {e}", k.path))?;
                    self.state.files.remove(id);
                    report.renamed += 1;
                    report.changed.push(k.path.clone());
                }
                None => {
                    self.state.files.remove(id);
                }
            }
        }
        let mut kept: Vec<(String, (u64, u64))> = Vec::new(); // this device's copies kept beside another's
        let waiting: Vec<(&String, &String)> = match &self.state.unwritten {
            None => place.iter().collect(),
            Some(u) => place.iter().filter(|(id, path)| u.contains(*id) || self.state.files.get(*id).is_none_or(|k| k.path != **path)).collect(),
        };
        let mut unwritten: BTreeSet<String> = waiting.iter().map(|(id, _)| (*id).clone()).collect();
        for (id, path) in waiting {
            if stay.contains(id) {
                continue;
            }
            let old = self.state.files.get(id).cloned();
            if held.contains(path) || old.as_ref().is_some_and(|k| held.contains(&k.path)) {
                continue;
            }
            if unreadable.contains(path) {
                continue;
            }
            let kind = Content::of(path);
            let Some(d) = self.docs.get(id)? else { continue };
            // JSON and other files have no empty form: one whose content hasn't arrived isn't written yet.
            if !matches!(kind, Content::Text | Content::Table) && !d.has(kind) {
                continue;
            }
            let bytes = d.content(kind);
            let hash = sha256_hex(&bytes);
            let base = d.whole_base();
            let target = self.disk(path);
            // Not over a file changed since step 2 read it: the next round merges it first.
            let mut now = stat(&target);
            let seen = read.get(path).copied().or_else(|| old.as_ref().filter(|k| k.path == *path).map(|k| (k.size, k.modified_ms)));
            if now.is_some() && now != seen && self.state.files.values().any(|k| k.path == *path) {
                continue;
            }
            if now.is_some() && seen.is_none() && !self.state.files.values().any(|k| k.path == *path) {
                // A file here this device hasn't read (it appeared after step 2): leave it for the next round.
                continue;
            }
            if kind == Content::Whole
                && let Some(mine) = self.state.whole_mine.get(id).cloned()
            {
                if mine == hash {
                    // Ours is the one now: kept until another device's change builds on it.
                } else if mine == base {
                    // The change now was made on top of ours.
                    self.state.whole_mine.remove(id);
                } else if now.is_some() && now == seen && old.as_ref().is_some_and(|k| k.path == *path && k.hash == mine) {
                    // Another device's change made at the same time as ours won: ours stays, beside it.
                    self.state.whole_mine.remove(id);
                    let mut n = 2;
                    while self.disk(&numbered(path, n)).exists() || place.values().any(|p| *p == numbered(path, n)) {
                        n += 1;
                    }
                    let copy = numbered(path, n);
                    before(&mut checkpointed, false)?;
                    fs::rename(&target, self.disk(&copy)).map_err(|e| format!("could not keep {copy}: {e}"))?;
                    kept.push((copy, now.unwrap_or_default()));
                    now = None;
                }
            }
            let mut hash = hash;
            let mut same = old.as_ref().is_some_and(|k| k.path == *path && k.hash == hash) && now == seen;
            if !same && matches!(kind, Content::Json | Content::Table) && now.is_some() && now == seen
                && let Ok(disk) = fs::read(&target)
                && d.same(kind, &disk)
            {
                // The same values laid out the app's way: the file stays as the app wrote it.
                same = true;
                hash = sha256_hex(&disk);
            }
            if !same {
                before(&mut checkpointed, kind == Content::Whole && now.is_some())?;
                let tmp = beside(&target);
                if let Some(dir) = target.parent() {
                    fs::create_dir_all(dir).map_err(|e| format!("could not make {}: {e}", dir.display()))?;
                }
                let cant = |e: std::io::Error| format!("could not write {path}: {e}");
                match Descriptor::read(&bytes) {
                    Some(pieces) => {
                        let mut f = fs::File::create(&tmp).map_err(cant)?;
                        if let Err(e) = chunk::fetch(&pieces, &self.key, remote, &mut f) {
                            drop(f);
                            let _ = fs::remove_file(&tmp);
                            return Err(e);
                        }
                    }
                    None => fs::write(&tmp, &bytes).map_err(cant)?,
                }
                // On the disk before it takes the page's name: a power cut must not leave an empty page, which the next
                // round would send on as an edit.
                if let Err(e) = fs::OpenOptions::new().write(true).open(&tmp).and_then(|f| f.sync_data()) {
                    let _ = fs::remove_file(&tmp);
                    return Err(cant(e));
                }
                // The checkpoint and the writing took a moment: saved here meanwhile, the next round merges that first.
                let _turn = opts.turn.map(|t| t());
                if stat(&target) != now {
                    let _ = fs::remove_file(&tmp);
                    continue;
                }
                // Looked at before it takes its place: a save right after it is then seen as one.
                now = stat(&tmp);
                fs::rename(&tmp, &target).map_err(cant)?;
                report.written += 1;
                report.changed.push(path.clone());
            }
            if let Some((size, modified)) = now {
                self.state.files.insert(id.clone(), Known { path: path.clone(), hash, size, modified_ms: modified });
                unwritten.remove(id);
            }
        }
        let files = &self.state.files;
        self.state.as_filed.retain(|id, _| unwritten.contains(id) && files.contains_key(id));
        self.state.unwritten = Some(unwritten);
        for (copy, _) in kept {
            let kind = Content::of(&copy);
            let p = self.disk(&copy);
            let bytes = match stat(&p) {
                Some((size, _)) if kind == Content::Whole && size > INLINE => chunk::send(&p, &self.key, remote)?.to_bytes(),
                _ => fs::read(&p).map_err(|e| format!("could not read {copy}: {e}"))?,
            };
            let new_id = new_doc_id()?;
            if let Some(u) = self.doc(&new_id)?.set_content(kind, &bytes)? {
                self.touched(&new_id);
                self.queue(&new_id, u);
            }
            let u = self.index.put(&new_id, &copy);
            self.queue(&index_id, u);
            if let Some((size, modified)) = stat(&p) {
                self.state.files.insert(new_id, Known { path: copy.clone(), hash: sha256_hex(&bytes), size, modified_ms: modified });
            }
            report.kept_both += 1;
            report.changed.push(copy);
        }
        let live: HashSet<String> = self.index.entries().into_iter().filter(|(_, e)| !e.gone).map(|(id, _)| id).collect();
        self.state.whole_mine.retain(|id, _| live.contains(id));
        report.changed = report.changed.iter().map(|p| self.shown(p)).collect();
        report.too_big = report.too_big.iter().map(|p| self.shown(p)).collect();
        self.save()?;
        if self.scope.read_only {
            self.state.outbox.clear();
            self.save()?;
            return Ok(report);
        }

        // Documents with content to send: in a shared folder, each gets a version kept (step 5b).
        if self.scope.folder.is_some() {
            let now = self.now();
            let spaces_id = self.key.spaces_id();
            let docs: Vec<String> = self.state.outbox.keys().filter(|d| **d != index_id && **d != spaces_id).cloned().collect();
            for d in docs {
                let k = self.state.kept.entry(d).or_default();
                (k.edited_ms, k.waiting) = (now, true);
            }
        }

        // 4. Send. The outbox is saved every second and when sending fails, so a round cut off sends the rest next time
        // (a change sent twice is still one change). The list of
        // shared folders goes first, so a device never sees a folder's files leave before it knows they are shared.
        let spaces_id = self.key.spaces_id();
        let mut outbox: Vec<(String, Vec<String>)> = self.state.outbox.iter().map(|(k, v)| (k.clone(), v.clone())).collect();
        outbox.sort_by_key(|(doc, _)| *doc != spaces_id);
        let mut saved = std::time::Instant::now();
        for (doc, updates) in outbox {
            let mut blobs = Vec::new();
            for u in &updates {
                let plain = B64.decode(u).map_err(|e| e.to_string())?;
                let b = seal::seal(&seal_key, &vault, &doc, &plain)?;
                if b.len() > MAX_BLOB {
                    return Err("A change is too big to send.".into());
                }
                blobs.push(b);
            }
            // Many small edits in one round go as one: Yrs merges updates.
            let blobs = if blobs.len() > 1 {
                let plains: Vec<Vec<u8>> = updates.iter().filter_map(|u| B64.decode(u).ok()).collect();
                let refs: Vec<&[u8]> = plains.iter().map(Vec::as_slice).collect();
                match yrs::merge_updates_v1(&refs) {
                    Ok(m) => vec![seal::seal(&seal_key, &vault, &doc, &m)?],
                    Err(_) => blobs,
                }
            } else {
                blobs
            };
            if let Err(e) = remote.push(&doc, &blobs) {
                self.save()?;
                return Err(e);
            }
            report.sent += blobs.len();
            self.state.outbox.remove(&doc);
            if saved.elapsed().as_secs() >= 1 {
                self.save()?;
                saved = std::time::Instant::now();
            }
        }
        self.save()?;

        // 5. Compact documents with many changes on the server: one snapshot replaces what this device has pulled.
        let heavy: Vec<(String, u64)> = self
            .state
            .docs
            .iter()
            .filter(|(id, m)| (m.changes > SNAPSHOT_AFTER || m.bytes > SNAPSHOT_BYTES) && m.last_seq > 0 && (self.docs.has(id) || **id == index_id))
            .map(|(id, m)| (id.clone(), m.last_seq))
            .collect();
        for (id, through) in heavy {
            let state = if id == index_id { self.index.state() } else { self.docs.get(&id)?.map(|d| d.state()).unwrap_or_default() };
            let blob = seal::seal(&seal_key, &vault, &id, &state)?;
            remote.snapshot(&id, through, &blob)?;
            let m = self.state.docs.entry(id).or_default();
            (m.changes, m.bytes) = (0, 0);
        }

        // 5b. A shared folder keeps versions of what its people changed, for Files' version history and the folder's
        // activity: one when a document is first edited here, then at most every ten minutes while it keeps
        // changing, and the one it settled at. Pictures and other whole files keep none.
        if self.scope.folder.is_some() {
            self.keep_versions(remote);
        }

        // 6. Once a day, now that this device has every document and sent all it had, the server may remove the
        // pieces none lists any more (a photo deleted or changed). The server keeps any sent or asked about lately.
        let now = now_ms();
        if now.saturating_sub(self.state.swept_ms) >= SWEEP_EVERY_MS {
            let keep: Vec<String> = self.pieces_in_use()?.into_iter().collect();
            if keep.len() <= MAX_KEPT {
                // An older server without sweeps keeps every piece; that is no reason to fail the round.
                report.swept = remote.sweep_chunks(&keep).unwrap_or(0);
            }
            self.state.swept_ms = now;
        }
        self.save()?;
        Ok(report)
    }

    fn now(&self) -> u64 {
        now_ms() + self.skew
    }

    /// Moves this device's clock on, as if `ms` went by (tests).
    #[doc(hidden)]
    pub fn later(&mut self, ms: u64) {
        self.skew += ms;
    }

    /// Sends the versions due (step 5b). A server without version history, or one that fails, is no reason to fail
    /// the round: the version waits for the next.
    fn keep_versions(&mut self, remote: &dyn Remote) {
        let now = self.now();
        let place = self.placements();
        let (vault, seal_key) = (self.key.vault_id(), self.key.seal_key());
        let due: Vec<String> = self
            .state
            .kept
            .iter()
            .filter(|(_, k)| k.waiting && (now.saturating_sub(k.sent_ms) >= VERSION_EVERY_MS || now.saturating_sub(k.edited_ms) >= VERSION_QUIET_MS))
            .map(|(d, _)| d.clone())
            .collect();
        for d in due {
            let kind = place.get(&d).map(|p| Content::of(p));
            let content = match (kind, self.docs.get(&d).ok().flatten()) {
                (Some(kind), Some(doc)) if kind != Content::Whole => doc.content(kind),
                // Gone, or a whole file: nothing to keep.
                _ => {
                    self.state.kept.remove(&d);
                    continue;
                }
            };
            let Ok(blob) = seal::seal(&seal_key, &vault, &version_aad(&d), &content) else { continue };
            if blob.len() > MAX_BLOB || remote.put_version(&d, &blob).is_err() {
                continue;
            }
            if let Some(k) = self.state.kept.get_mut(&d) {
                (k.sent_ms, k.waiting) = (now, false);
            }
        }
        // Old entries go: a document not edited here for a month starts again with a version on its next edit.
        self.state.kept.retain(|_, k| k.waiting || now.saturating_sub(k.sent_ms) < 30 * 24 * 60 * 60 * 1000);
        let _ = self.save();
    }

    /// The document at a workspace path, if this round covers it.
    fn doc_at(&self, path: &str) -> Res<String> {
        let rel = self.inside(path).ok_or("That file isn't in this folder.")?;
        self.placements().into_iter().find(|(_, p)| *p == rel).map(|(id, _)| id).ok_or_else(|| "That file hasn't synced yet.".to_string())
    }

    /// A file's kept versions, newest first.
    pub fn versions(&self, remote: &dyn Remote, path: &str) -> Res<Vec<Version>> {
        remote.versions(&self.doc_at(path)?)
    }

    /// What a file was at one of its kept versions.
    pub fn version(&self, remote: &dyn Remote, path: &str, n: u64) -> Res<Vec<u8>> {
        let d = self.doc_at(path)?;
        let blob = remote.version(&d, n)?;
        seal::open(&self.key.seal_key(), &self.key.vault_id(), &version_aad(&d), &blob)
    }

    /// The folder's newest versions taken at or after `since` (seconds), each with the workspace path its file is at now (or
    /// was at, when it's gone) and whether it's gone.
    pub fn activity(&self, remote: &dyn Remote, since: u64) -> Res<Vec<(String, bool, Version)>> {
        let entries = self.index.entries();
        Ok(remote
            .activity(since)?
            .into_iter()
            .filter_map(|v| {
                let e = entries.get(&v.doc)?;
                Some((self.shown(&e.path), e.gone, v))
            })
            .collect())
    }

    /// The pieces of big files the vault's live documents list.
    pub fn pieces_in_use(&self) -> Res<BTreeSet<String>> {
        let mut pieces = BTreeSet::new();
        for (id, e) in self.index.entries() {
            if e.gone {
                continue;
            }
            if let Some(d) = self.docs.get(&id)?.and_then(|d| Descriptor::read(&d.content(Content::Whole))) {
                pieces.extend(d.chunks);
            }
        }
        Ok(pieces)
    }
}

/// What a version is sealed for: its document, marked so a version can't pass for one of the document's changes.
fn version_aad(doc: &str) -> String {
    format!("{doc}#version")
}

/// How often a device lets the server sweep unused pieces.
const SWEEP_EVERY_MS: u64 = 24 * 60 * 60 * 1000;

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

#[cfg(test)]
mod tests;
