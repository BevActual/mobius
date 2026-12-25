//! Sync with a Mobius server (docs/design/mobius-server.md, stages 1 and 2): every app's files kept the same on every computer
//! through a server the person runs. The round itself is in `mobius_sync`; this keeps the server's address, the
//! vault key (in the system's secret store), the status, and the worker that runs rounds.
//!
//! Kept in `server-sync.json` in the data folder; the round's own state in `server-sync/`.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use mobius_sync::account;
use mobius_sync::doc::Content;
use mobius_sync::grant::{self, BoxKey};
use mobius_sync::key::VaultKey;
use mobius_sync::pair::{CODE_MINUTES, PairCode};
use mobius_sync::remote::{HttpRemote, address_ok, take_pair};
use mobius_sync::round::{Device, FOLDERS, RoundOptions, Scope};
use mobius_sync::presence::{PLACE_MOST, Presence, color_for};
use mobius_sync::remote::Heard;
use mobius_sync::share::{self, Role, Space};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::secrets::Secrets;

type Res<T> = Result<T, String>;

const SECRET: &str = "server-sync:key";
/// The turn saves in the workspace take, for a round to take too.
fn turn() -> Box<dyn std::any::Any> {
    Box::new(mobius_workspace::saving::turn())
}

/// The team this computer is signed in to, its device token among it (docs/design/mobius-accounts.md).
const TEAM_SECRET: &str = "server-sync:team";

/// A computer signed in to a team: where, who, and its device token.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TeamSession {
    server: String,
    team: String,
    team_name: String,
    account: String,
    name: String,
    email: String,
    role: String,
    token: String,
    /// The account's key for folders shared with it (hex), from the key bundle.
    #[serde(default)]
    box_key: String,
    /// The password of the person's chat account, from the key bundle (team chat). Empty for a sign-in from before
    /// team chat: signing in again brings it.
    #[serde(default)]
    chat_password: String,
    /// The chat account, once the server has made it.
    #[serde(default)]
    chat_user: String,
    /// The password of the person's runner's chat account (R2), from the key bundle.
    #[serde(default)]
    runner_password: String,
}

/// A team's address: `https://server/team/<id>`, with `#<code>` on an invitation.
fn team_link(server: &str, team: &str) -> String {
    format!("{}/team/{team}", server.trim_end_matches('/'))
}

/// Reads a team's address, or an invitation (with its code).
fn read_team_link(link: &str) -> Res<(String, String, Option<String>)> {
    let link = link.trim();
    let (link, code) = match link.split_once('#') {
        Some((l, c)) if !c.trim().is_empty() => (l, Some(c.trim().to_string())),
        Some((l, _)) => (l, None),
        None => (link, None),
    };
    let (server, team) = link.trim_end_matches('/').rsplit_once("/team/").ok_or("Paste the team's address, which ends in /team/ and its id.")?;
    if !mobius_sync::key::is_id(team) {
        return Err("That team address is cut short or has a typo.".into());
    }
    address_ok(server)?;
    Ok((server.to_string(), team.to_string(), code))
}
/// How often a round runs while Mobius is open. The end-to-end tests (MOBIUS_TEST) take two seconds.
mod home;
mod jobs;
mod runner_chat;

const EVERY: Duration = Duration::from_secs(60);
/// A saved file is sent this long after the save, so files saved together go together.
const SAVED: Duration = Duration::from_millis(100);
/// A big file (a recording, a film) is sent once nothing was written to it for this long.
const SETTLE_MS: u64 = 3_000;
/// While edits keep coming in, a checkpoint is kept at most this often. A round that takes something away keeps one always.
const CHECKPOINT_EVERY: Duration = Duration::from_secs(5 * 60);

/// The group name a shared folder gives to mean everyone in the team.
const EVERYONE: &str = "*";
/// The team-wide folder each person's computer writes their busy times into (team calendars, K2), and the server's
/// name for it.
const BUSY_FOLDER: &str = "calendar/people";
const BUSY_KIND: &str = "busy";
/// How often busy times are written again (ms), and how far ahead they go (days).
const BUSY_EVERY: u64 = 15 * 60 * 1000;
pub const BUSY_DAYS: i64 = 56;
/// How often a round also keeps the team's chat (who is in its space).
const CHAT_EVERY: Duration = Duration::from_secs(5 * 60);
/// Waits after a round that could not reach the server: 1, 2, 5, then every 10 minutes.
const BACK_OFF_MIN: [u64; 4] = [1, 2, 5, 10];
/// A person's edits never make this many rounds in a minute. Past it something here writes a file again each time it
/// comes back, so rounds then run at most once a second: the computer stays calm, and what is really new still goes.
const MOST_IN_A_MINUTE: u32 = 600;

fn testing() -> bool {
    std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1")
}

/// Lists a shared folder in the person's own vault, in `place` (an app's folder, or a folder in one) under the name
/// the owner gave it, numbered when that name is taken here. Answers where it went.
fn place_space(root: &std::path::Path, d: &mut Device, place: &str, id: &str, mut space: Space) -> Res<String> {
    let spaces = d.spaces();
    if spaces.values().any(|s| place == s.folder || place.starts_with(&format!("{}/", s.folder))) {
        return Err("That place is inside a shared folder.".into());
    }
    let name: String = space.name.chars().map(|c| if c.is_control() || "/\\:*?\"<>|".contains(c) { '-' } else { c }).collect();
    let name = name.trim().trim_matches('.').to_string();
    let name = if name.is_empty() { "Shared".to_string() } else { name };
    let taken = |f: &str| root.join(f).exists() || spaces.values().any(|s| s.folder == f);
    let mut folder = format!("{place}/{name}");
    let mut n = 2;
    while taken(&folder) {
        folder = format!("{place}/{name} ({n})");
        n += 1;
    }
    space.folder = folder.clone();
    d.set_space(id, Some(&space))?;
    Ok(folder)
}

/// The busy-times file in `dir` that carries `account`, if one does.
fn busy_file_of(dir: &std::path::Path, account: &str) -> Option<PathBuf> {
    let line = format!("X-MOBIUS-ACCOUNT:{account}");
    std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "ics")).find(|p| std::fs::read_to_string(p).is_ok_and(|t| t.lines().any(|l| l.trim_end() == line)))
}

/// A new busy-times file for someone: `<Name>.ics`, with the start of their account when another person has that name.
fn busy_file_for(dir: &std::path::Path, name: &str, account: &str) -> PathBuf {
    let name: String = name.chars().map(|c| if c.is_control() || "/\\:*?\"<>|".contains(c) { '-' } else { c }).collect();
    let name = name.trim().trim_matches('.');
    let name = if name.is_empty() { "Someone" } else { name };
    let plain = dir.join(format!("{name}.ics"));
    if plain.exists() { dir.join(format!("{name} {}.ics", account.chars().take(6).collect::<String>())) } else { plain }
}

/// What this person calls whoever sent a version: themselves, the owner by the name the owner gave, or a member by the
/// name the owner keeps for them.
fn who(space: &Space, by: &str) -> String {
    let me = if space.role == Role::Owner { by == mobius_sync::remote::OWNER } else { mobius_sync::key::token_hash(&space.token).get(..16) == Some(by) };
    if me {
        return "You".into();
    }
    if by == mobius_sync::remote::OWNER {
        return if space.from.is_empty() { "The owner".into() } else { space.from.clone() };
    }
    space.names.get(by).cloned().unwrap_or_else(|| "Someone".into())
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

/// What the rest of Mobius gives sync.
pub trait Host: Send + Sync {
    /// The workspace folder on this computer.
    fn root(&self) -> Res<PathBuf>;
    /// Workspace paths in `folder` the agent changed and the person hasn't kept, from turns since `since` (ms).
    fn held(&self, folder: &str, since: u64) -> Res<std::collections::HashSet<String>>;
    /// The same for every synced folder at once, as workspace paths.
    fn held_everywhere(&self, since: u64) -> Res<std::collections::HashSet<String>> {
        let mut held = std::collections::HashSet::new();
        for folder in FOLDERS {
            held.extend(self.held(folder, since)?.into_iter().map(|p| format!("{folder}/{p}")));
        }
        Ok(held)
    }
    fn checkpoint(&self, reason: &str) -> Res<()>;
    /// The status changed: tell the window.
    fn changed(&self, status: &Value);
    /// Files a round changed here, so the apps showing them read them again.
    fn brought_in(&self, paths: &[String]);
    /// Someone editing a shared folder moved their cursor: `{path, name, color, from, to, at}`, path in the workspace.
    fn present(&self, _presence: &Value) {}
    /// Just before a round: stores kept outside the workspace write what changed into their synced files (the
    /// Browser's bookmarks, history and open tabs).
    fn before_round(&self, _root: &std::path::Path) {}
    /// Just after a round: those stores take back what came in.
    fn after_round(&self, _root: &std::path::Path) {}
    /// A runner starts an agent job (docs/design/mobius-job-runner.md): says the checkpoint taken before it, to put the
    /// files back if the person discards what it did.
    fn start_job(&self, _id: &str, _job: &mobius_sync::job::Job) -> Res<Option<String>> {
        Err("This computer doesn't run jobs.".into())
    }
    /// Puts back the files a job changed, from the checkpoint taken before it.
    fn undo_job(&self, _job: &mobius_sync::job::Job) -> Res<()> {
        Err("This computer doesn't run jobs.".into())
    }
    /// This person's busy times as a calendar of bare "Busy" blocks, to share with their team (`name` shows as the
    /// calendar's name, `account` is their team account). None when there is no calendar here.
    fn busy_times(&self, _name: &str, _account: &str) -> Option<String> {
        None
    }
    /// Keeps the team's space in Messages (team chat); answers the space when it was made here.
    fn team_chat(&self, _chat: &crate::team_chat::TeamChat) -> Res<Option<String>> {
        Ok(None)
    }
    /// This computer left the team: its chat account goes from Messages.
    fn left_team_chat(&self, _user: &str) {}
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Config {
    address: String,
    /// When sync was turned on (ms): the agent's changes from turns before it are never held.
    since: u64,
    paused: bool,
    /// Set when the computers are kept in step by one switch, with no server set up by hand: `address` is then empty.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    home: Option<home::Home>,
}

impl Config {
    /// No rounds run: paused, or this computer was taken off the other one's list.
    fn stopped(&self) -> bool {
        self.paused || self.home.as_ref().is_some_and(|h| h.over.is_some())
    }
}

#[derive(Default)]
struct Inner {
    config: Option<Config>,
    /// When the team's chat was last kept (team chat runs at most every [`CHAT_EVERY`]).
    chat_kept: Option<std::time::Instant>,
    /// "upToDate", "syncing", "offline", "error" or "paused".
    state: String,
    message: Option<String>,
    last_sync: Option<u64>,
    failures: usize,
    next: u64,
    now: bool,
    /// A round is due by then (ms) for a big file that was still being written.
    soon: Option<u64>,
    /// When a round last also asked the team's server for new shared folders and groups; None makes the next one ask.
    asked_team: Option<std::time::Instant>,
    /// When a checkpoint was last taken before a round wrote.
    checkpointed: Option<std::time::Instant>,
    started: bool,
    /// A round is running (set up runs one itself, so the worker waits).
    busy: bool,
    /// Bumped each time sync is turned on, so a listener from before turning off stops.
    generation: u64,
    /// Shared folders whose last round failed, by space id: why.
    space_errors: std::collections::HashMap<String, String>,
    /// Each shared folder's server line, by space id: (server, space id on it, token), as the last round found them.
    space_lines: std::collections::HashMap<String, (String, String, String)>,
    /// Shared folders with a listener running.
    listening: std::collections::HashSet<String>,
    /// The shared folders as the last round found them, by space id.
    spaces: std::collections::BTreeMap<String, Space>,
    /// This computer runs agent jobs (`mobius-runner`): its id on the job list.
    runner: Option<String>,
    /// When busy times were last written for the team (ms).
    busy_kept: u64,
    /// Files changed here that wait for the other computer to be back.
    unsent: usize,
}

pub struct ServerSync {
    file: PathBuf,
    state_dir: PathBuf,
    secrets: Arc<dyn Secrets>,
    host: Arc<dyn Host>,
    inner: Mutex<Inner>,
    wake: Condvar,
    /// Held while a round runs or the list of shared folders changes, so the two never touch the state at once.
    rounds: Mutex<()>,
    /// One switch: this computer's end of the line to the others, opened when first needed.
    link: Mutex<Option<home::Link>>,
    /// This run of Mobius, in the presences it sends, so it knows its own when they come back.
    session: String,
    saying: Arc<Mutex<Saying>>,
}

/// Where this person is, on its way to each shared folder's server: the newest word for each, and one thread sending.
#[derive(Default)]
struct Saying {
    waiting: HashMap<String, (Space, Vec<u8>)>,
    busy: bool,
}

/// Sends what waits until nothing does. The line to a server is kept while words keep coming.
fn say(saying: &Mutex<Saying>) {
    let mut lines: HashMap<String, (String, HttpRemote)> = HashMap::new();
    loop {
        let next = {
            let mut s = saying.lock().unwrap_or_else(PoisonError::into_inner);
            if s.waiting.is_empty() {
                s.busy = false;
                return;
            }
            std::mem::take(&mut s.waiting)
        };
        for (id, (space, blob)) in next {
            if lines.get(&id).is_none_or(|(token, _)| *token != space.token) {
                let Ok(remote) = space.remote() else { continue };
                lines.insert(id.clone(), (space.token.clone(), remote));
            }
            if let Some((_, remote)) = lines.get(&id) {
                let _ = remote.send_presence(&blob);
            }
        }
        // A pointer on the move says where it is about eight times a second: wait for the next on the same line.
        std::thread::sleep(Duration::from_millis(60));
    }
}

impl ServerSync {
    pub fn open(data_dir: &std::path::Path, secrets: Arc<dyn Secrets>, host: Arc<dyn Host>) -> Arc<ServerSync> {
        let file = data_dir.join("server-sync.json");
        let config = std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str::<Config>(&t).ok());
        let inner = Inner { state: if config.as_ref().is_some_and(|c| c.paused) { "paused".into() } else { "upToDate".into() }, config, ..Inner::default() };
        let s = Arc::new(ServerSync { file, state_dir: data_dir.join("server-sync"), secrets, host, inner: Mutex::new(inner), wake: Condvar::new(), rounds: Mutex::new(()), link: Mutex::new(None), session: mobius_sync::key::new_doc_id().unwrap_or_default(), saying: Arc::default() });
        if s.lock().config.is_some() {
            s.start();
            s.open_home();
        }
        s
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn save(&self, config: Option<&Config>) -> Res<()> {
        match config {
            Some(c) => {
                let text = serde_json::to_string_pretty(c).map_err(|e| e.to_string())?;
                std::fs::write(&self.file, text).map_err(|e| format!("could not save the sync settings: {e}"))
            }
            None => std::fs::remove_file(&self.file).or_else(|e| if e.kind() == std::io::ErrorKind::NotFound { Ok(()) } else { Err(e.to_string()) }),
        }
    }

    fn key(&self) -> Res<VaultKey> {
        let hex = self.secrets.get(SECRET).ok_or("This computer's key for the Mobius server is missing. Turn sync off and on again with your recovery key.")?;
        let bytes: Vec<u8> = (0..hex.len()).step_by(2).filter_map(|i| hex.get(i..i + 2).and_then(|b| u8::from_str_radix(b, 16).ok())).collect();
        let key: [u8; 32] = bytes.try_into().map_err(|_| "The key kept for the Mobius server is damaged.".to_string())?;
        Ok(VaultKey::from_bytes(key))
    }

    /// The status for Settings: whether sync is on, the server, and how it is going.
    pub fn status(&self) -> Value {
        // Read before the state is held: the line may be opening.
        let home = self.home_status();
        let i = self.lock();
        match &i.config {
            None => json!({ "on": false, "folders": &FOLDERS[..] }),
            Some(c) => json!({
                "on": true,
                "address": c.address,
                "paused": c.paused,
                "state": if c.paused { "paused" } else { i.state.as_str() },
                "message": i.message,
                "lastSync": i.last_sync,
                "retryIn": (i.state == "offline").then(|| i.next.saturating_sub(now_ms()) / 1000),
                "folders": &FOLDERS[..],
                "home": home,
            }),
        }
    }

    fn tell(&self) {
        self.host.changed(&self.status());
    }

    /// Turns sync on: with a recovery key from another computer, or with a new key (the first computer). The first
    /// round runs here, so a wrong address, invite or key is said at once; on failure nothing is kept.
    pub fn set_up(self: &Arc<Self>, address: &str, invite: Option<&str>, recovery: Option<&str>) -> Res<Value> {
        let address = address.trim().trim_end_matches('/').to_string();
        address_ok(&address)?;
        if self.lock().config.is_some() {
            return Err("Sync is already on. Turn it off first to use another server.".into());
        }
        if !self.secrets.available() {
            return Err("This computer has no secret store to keep the key in, so sync can't be turned on.".into());
        }
        // "Add this computer" takes the recovery key or a pairing code shown on a computer already syncing.
        let key = match recovery.map(str::trim).filter(|r| !r.is_empty()) {
            Some(r) if PairCode::looks_like(r) => {
                let code = PairCode::read(r)?;
                code.open(&take_pair(&address, &code.slot())?)?
            }
            Some(r) => VaultKey::from_recovery(r)?,
            None => VaultKey::generate()?,
        };
        let invite = invite.map(str::trim).filter(|s| !s.is_empty());
        self.turn_on(&address, invite, &key)?;
        Ok(json!({ "ok": true, "recoveryKey": if recovery.is_some() { Value::Null } else { json!(key.recovery()) }, "status": self.status() }))
    }

    /// Turns sync on with a key in hand: the first round, then the key into the secret store and the worker started.
    fn turn_on(self: &Arc<Self>, address: &str, invite: Option<&str>, key: &VaultKey) -> Res<()> {
        let address = address.to_string();
        let key = key.clone();
        let _ = std::fs::remove_dir_all(&self.state_dir);
        std::fs::create_dir_all(&self.state_dir).map_err(|e| format!("could not make the sync folder: {e}"))?;
        let config = Config { address: address.clone(), since: now_ms(), paused: false, home: None };
        let first = self.run_round(&key, &config, invite);
        if let Err(e) = first {
            let _ = std::fs::remove_dir_all(&self.state_dir);
            return Err(e);
        }
        let hex: String = key.as_bytes().iter().map(|b| format!("{b:02x}")).collect();
        if !self.secrets.put(SECRET, &hex) {
            let _ = std::fs::remove_dir_all(&self.state_dir);
            return Err("The key could not be kept in this computer's secret store.".into());
        }
        self.save(Some(&config))?;
        {
            let mut i = self.lock();
            i.config = Some(config);
            i.generation += 1;
            i.state = "upToDate".into();
            i.message = None;
            i.last_sync = Some(now_ms());
        }
        self.start();
        self.tell();
        Ok(())
    }

    /// The recovery key, to write down or add another computer with.
    pub fn recovery_key(&self) -> Res<Value> {
        self.not_home("There is no recovery key: your files are on your own computers.")?;
        if self.lock().config.is_none() {
            return Err("Sync is off.".into());
        }
        Ok(json!({ "recoveryKey": self.key()?.recovery() }))
    }

    /// A pairing code for adding another computer: its sealed vault key waits on the server for ten minutes, once.
    pub fn pair_code(&self) -> Res<Value> {
        self.not_home("Show a code under Your computers instead.")?;
        let Some(config) = self.lock().config.clone() else {
            return Err("Sync is off.".into());
        };
        let key = self.key()?;
        let code = PairCode::generate()?;
        HttpRemote::new(&config.address, &key.vault_id(), &key.token())?.offer_pair(&code.slot(), &code.seal(&key)?)?;
        Ok(json!({ "code": code.shown(), "until": now_ms() + CODE_MINUTES * 60 * 1000 }))
    }

    pub fn pause(&self, paused: bool) -> Res<Value> {
        {
            let mut i = self.lock();
            let Some(c) = i.config.as_mut() else { return Err("Sync is off.".into()) };
            c.paused = paused;
            let c = c.clone();
            self.save(Some(&c))?;
            i.state = if paused { "paused".into() } else { "upToDate".into() };
            if !paused {
                i.now = true;
            }
        }
        self.wake.notify_all();
        self.tell();
        Ok(self.status())
    }

    pub fn sync_now(&self) -> Res<Value> {
        {
            let mut i = self.lock();
            if i.config.is_none() {
                return Err("Sync is off.".into());
            }
            i.now = true;
            i.asked_team = None;
            i.failures = 0;
        }
        self.wake.notify_all();
        Ok(self.status())
    }

    /// Turns sync off on this computer: forgets the server, the key and the round's state. The files stay, here and
    /// on the other computers; the vault stays on the server.
    pub fn turn_off(&self) -> Res<Value> {
        let home = self.not_home("").is_err();
        {
            let mut i = self.lock();
            i.config = None;
            i.state = "upToDate".into();
            i.message = None;
            i.last_sync = None;
        }
        self.save(None)?;
        self.secrets.delete(SECRET);
        self.secrets.delete(TEAM_SECRET);
        self.close_home();
        // A round under way ends first (its line just closed), so it doesn't write its state again after it is gone.
        let round = home.then(|| self.rounds.lock().unwrap_or_else(PoisonError::into_inner));
        let _ = std::fs::remove_dir_all(&self.state_dir);
        drop(round);
        self.wake.notify_all();
        self.tell();
        Ok(self.status())
    }

    // ---- Teams (docs/design/mobius-accounts.md, step A2) ------------------------------------------------------------

    fn team_session(&self) -> Res<TeamSession> {
        let s = self.secrets.get(TEAM_SECRET).ok_or("This computer isn't signed in to a team.")?;
        serde_json::from_str(&s).map_err(|_| "This computer's team sign-in is damaged: sign in again.".to_string())
    }

    fn team_remote(&self) -> Res<(TeamSession, account::TeamRemote)> {
        let s = self.team_session()?;
        let r = account::TeamRemote::new(&s.server, &s.team, &s.token)?;
        Ok((s, r))
    }

    /// Keeps the team sign-in, and turns sync on with the person's vault key if it was off (the device token lets this
    /// computer make its vault on the team's server). With sync on already, it must be on the same server.
    fn keep_team(self: &Arc<Self>, server: &str, signed: account::SignedIn, key: &VaultKey, bundle: &account::Bundle) -> Res<Value> {
        if !self.secrets.available() {
            return Err("This computer has no secret store to keep the sign-in in.".into());
        }
        let boxed = BoxKey::from_bundle(bundle)?;
        // So people in the team can share folders with this person. Signing in still works if it fails; the next
        // sign-in puts it there.
        let _ = account::TeamRemote::new(server, &signed.team, &signed.token).and_then(|r| r.set_key(&boxed.public()));
        let session = TeamSession { server: server.to_string(), team: signed.team, team_name: signed.team_name, account: signed.account, name: signed.name, email: signed.email, role: signed.role, token: signed.token, box_key: boxed.to_hex(), chat_password: mobius_sync::chat::password(bundle)?, chat_user: String::new(), runner_password: mobius_sync::chat::runner_password(bundle)? };
        let json = serde_json::to_string(&session).map_err(|e| e.to_string())?;
        if self.lock().config.is_none() {
            self.turn_on(server, Some(&session.token), key)?;
        }
        if !self.secrets.put(TEAM_SECRET, &json) {
            return Err("The sign-in could not be kept in this computer's secret store.".into());
        }
        self.tell();
        self.team()
    }

    /// The vault key a new account's bundle carries: this computer's own when sync is on (and on that server), else a new one.
    fn key_for_team(&self, server: &str) -> Res<VaultKey> {
        self.not_home("This computer is kept in step with your others. Turn that off first to use a team's server.")?;
        match self.lock().config.clone() {
            Some(c) if c.address.trim_end_matches('/') != server.trim_end_matches('/') => Err("Sync is on with another server. Turn it off first to use this team's server.".into()),
            Some(_) => self.key(),
            None => VaultKey::generate(),
        }
    }

    /// Makes a team on a Mobius server (with the server's invite code when it has one), this person as its admin.
    pub fn make_team(self: &Arc<Self>, server: &str, invite: Option<&str>, team: &str, name: &str, email: &str, password: &str, device: &str) -> Res<Value> {
        let server = server.trim().trim_end_matches('/').to_string();
        address_ok(&server)?;
        if self.team_session().is_ok() {
            return Err("This computer is signed in to a team already.".into());
        }
        let key = self.key_for_team(&server)?;
        let bundle = account::Bundle::new(&key)?;
        let acc = account::new_account(email, name, password, device, &bundle)?;
        let signed = account::make_team(&server, team, acc, invite.map(str::trim).filter(|s| !s.is_empty()))?;
        self.keep_team(&server, signed, &key, &bundle)
    }

    /// Joins a team from an invitation an admin sent (`https://server/team/<id>#<code>`).
    pub fn join_team(self: &Arc<Self>, link: &str, name: &str, email: &str, password: &str, device: &str) -> Res<Value> {
        let (server, team, code) = read_team_link(link)?;
        let code = code.ok_or("That's the team's address without an invitation: ask an admin for an invitation link.")?;
        if self.team_session().is_ok() {
            return Err("This computer is signed in to a team already.".into());
        }
        let key = self.key_for_team(&server)?;
        let bundle = account::Bundle::new(&key)?;
        let acc = account::new_account(email, name, password, device, &bundle)?;
        let signed = account::join(&server, &team, &code, acc)?;
        self.keep_team(&server, signed, &key, &bundle)
    }

    /// Signs this computer in to a team with email and password: the person's files come with it.
    pub fn sign_in_team(self: &Arc<Self>, link: &str, email: &str, password: &str, device: &str) -> Res<Value> {
        let (server, team, _) = read_team_link(link)?;
        if self.team_session().is_ok() {
            return Err("This computer is signed in to a team already.".into());
        }
        let (signed, bundle) = account::sign_in(&server, &team, email, password, device)?;
        let key = bundle.vault_key()?;
        if self.lock().config.is_some() && self.key()?.vault_id() != key.vault_id() {
            let _ = account::TeamRemote::new(&server, &team, &signed.token).and_then(|r| r.sign_out("me"));
            return Err("This computer syncs another person's files. Turn sync off first to sign in as someone else.".into());
        }
        self.keep_team(&server, signed, &key, &bundle)
    }

    /// The team this computer is signed in to, for Settings: `{ team: null }` when none.
    pub fn team(&self) -> Res<Value> {
        Ok(match self.team_session() {
            Ok(s) => json!({ "team": { "name": s.team_name, "link": team_link(&s.server, &s.team), "you": { "id": s.account, "name": s.name, "email": s.email, "role": s.role } } }),
            Err(_) => json!({ "team": null }),
        })
    }

    /// An invitation link for one more person (admins): `role` is admin or member.
    pub fn team_invite(&self, role: &str) -> Res<Value> {
        let (s, r) = self.team_remote()?;
        let c = r.invite(role)?;
        Ok(json!({ "link": format!("{}#{}", team_link(&s.server, &s.team), c.code), "days": c.days }))
    }

    /// Shares a folder this person owns with someone in their team: no link, it reaches them at their next round.
    /// `from` is how they'll see the sharer (this person's name in the team when empty).
    pub fn team_share(&self, id: &str, person: &str, role: &str) -> Res<Value> {
        let role = Role::from_name(role).filter(|r| *r != Role::Owner).ok_or("Choose Can edit or Can view.")?;
        let space = self.space(id)?;
        let (s, r) = self.team_remote()?;
        if space.server.trim_end_matches('/') != s.server.trim_end_matches('/') {
            return Err("This folder is on another server than your team's.".into());
        }
        let p = r.people()?.into_iter().find(|p| p.id == person).ok_or("That person isn't in your team any more.")?;
        if p.id == s.account {
            return Err("That's you.".into());
        }
        let member = grant::share_with(&space, &r, &s.team, &p, role, &s.name)?;
        let shown = if p.name.trim().is_empty() { p.email.clone() } else { p.name.clone() };
        self.name_member(id, &member, &shown)?;
        Ok(json!({ "ok": true, "member": member }))
    }

    /// Folders people in the team shared with this person that aren't here yet: each goes in the same app's folder
    /// as the owner keeps it, under its own name. Runs at each round.
    fn take_grants(&self, root: &std::path::Path, device: &mut Device, server: &str) {
        let Ok((s, r)) = self.team_remote() else { return };
        if s.server.trim_end_matches('/') != server.trim_end_matches('/') {
            return;
        }
        let Ok(boxed) = BoxKey::from_hex(&s.box_key) else { return };
        let Ok(grants) = r.grants() else { return };
        for g in grants {
            let spaces = device.spaces();
            if spaces.contains_key(&g.space) {
                continue;
            }
            let Ok(offer) = boxed.open(&s.team, &s.account, &g.sealed) else { continue };
            let app = if FOLDERS.contains(&offer.app.as_str()) { offer.app.clone() } else { "docs".to_string() };
            let busy = offer.app == "calendar" && offer.name == "people";
            let mut space = offer.space();
            if space.id().ok().as_deref() != Some(g.space.as_str()) {
                continue;
            }
            // The team's busy times go exactly where Calendar reads other people's calendars, once.
            if busy {
                if !spaces.values().any(|s| s.folder == BUSY_FOLDER) {
                    space.folder = BUSY_FOLDER.to_string();
                    let _ = device.set_space(&g.space, Some(&space));
                }
                continue;
            }
            let _ = place_space(root, device, &app, &g.space, space);
        }
    }

    /// Team calendars (K2): keeps the team's busy-times folder (`calendar/people`, shared with everyone in the team)
    /// and this person's busy times in it. The first admin's computer to find the team without one makes it; everyone
    /// else gets it as a folder shared with them. Busy times are written again every 15 minutes, only when they
    /// changed, into the file that already carries this person's account (or `<Name>.ics`).
    fn keep_busy(&self, root: &std::path::Path, device: &mut Device, own: &HttpRemote, server: &str) {
        let Ok((s, r)) = self.team_remote() else { return };
        if s.server.trim_end_matches('/') != server.trim_end_matches('/') {
            return;
        }
        let have = device.spaces().into_values().any(|sp| sp.folder == BUSY_FOLDER);
        if !have && s.role != "admin" {
            return;
        }
        let dir = root.join(BUSY_FOLDER);
        let mine = if have { busy_file_of(&dir, &s.account) } else { None };
        let now = now_ms();
        if (!have || mine.is_some()) && now < self.lock().busy_kept + BUSY_EVERY {
            return;
        }
        self.lock().busy_kept = now;
        let name = if s.name.trim().is_empty() { s.email.clone() } else { s.name.clone() };
        // No calendar here (nothing to share): no folder is made either.
        let Some(ics) = self.host.busy_times(&name, &s.account) else { return };
        if !have {
            if !matches!(r.team_space(BUSY_KIND), Ok(None)) || device.spaces().values().any(|sp| sp.folder == "calendar" || sp.folder.starts_with(&format!("{BUSY_FOLDER}/"))) {
                return;
            }
            let Ok((id, mut space)) = share::share_folder(own, server, BUSY_FOLDER, "people") else { return };
            space.groups.insert(EVERYONE.to_string(), Role::Edit);
            if device.set_space(&id, Some(&space)).is_err() || r.set_team_space(BUSY_KIND, &id).is_err() {
                return;
            }
        }
        let path = mine.unwrap_or_else(|| busy_file_for(&dir, &name, &s.account));
        if std::fs::read_to_string(&path).ok().as_deref() != Some(ics.as_str()) && std::fs::create_dir_all(&dir).is_ok() {
            let _ = std::fs::write(&path, ics);
        }
    }

    /// Keeps the people of each group a folder this person owns is shared with in step: someone who joined the
    /// group gets it, someone who left loses it. Runs at each round; a folder's role for a person already in it
    /// stays as it was.
    /// A pass to join the call in a team chat room: `{ url, token, call }` for LiveKit.
    pub fn call_pass(&self, room: &str) -> Res<Value> {
        let (_, r) = self.team_remote()?;
        let p = r.call_token(room)?;
        Ok(json!({ "url": p.url, "token": p.token, "call": p.call }))
    }

    /// The team's chat as Messages shows it: this person's chat account, the team's space, and everyone with a chat
    /// account by name: `{ user, space, people: [{ account, user, name }] }`.
    pub fn team_chat_info(&self) -> Res<Value> {
        let (s, r) = self.team_remote()?;
        let chat = r.chat()?;
        let people: Vec<Value> = r.people()?.into_iter().filter_map(|p| chat.people.get(&p.id).map(|u| json!({ "account": p.id, "user": u, "name": p.name }))).collect();
        Ok(json!({ "user": s.chat_user, "space": chat.space, "people": people }))
    }

    /// The team's chat (docs/design/mobius-team-chat.md): makes this person's chat account the first time, then has
    /// Messages keep the team's space, recording it on the server when an admin's computer made it. Nothing happens on a
    /// server without chat, and at most once every few minutes.
    fn keep_chat(&self, server: &str) {
        let Ok((mut s, r)) = self.team_remote() else { return };
        if s.chat_password.is_empty() || s.server.trim_end_matches('/') != server.trim_end_matches('/') {
            return;
        }
        {
            let mut i = self.lock();
            if i.chat_kept.is_some_and(|at| at.elapsed() < CHAT_EVERY) {
                return;
            }
            i.chat_kept = Some(std::time::Instant::now());
        }
        let Ok(mut chat) = r.chat() else { return };
        if s.chat_user.is_empty() || !chat.people.contains_key(&s.account) {
            let Ok(made) = r.chat_account(&s.chat_password) else { return };
            chat.people.insert(s.account.clone(), made.user.clone());
            s.chat_user = made.user;
            if let Ok(json) = serde_json::to_string(&s) {
                self.secrets.put(TEAM_SECRET, &json);
            }
        }
        let admins = r.people().map(|p| p.into_iter().filter(|p| p.role == account::ADMIN).filter_map(|p| chat.people.get(&p.id).cloned()).collect()).unwrap_or_default();
        let c = crate::team_chat::TeamChat {
            server: s.server.clone(),
            team_name: s.team_name.clone(),
            user: s.chat_user.clone(),
            password: s.chat_password.clone(),
            admin: s.role == account::ADMIN,
            space: chat.space.clone(),
            people: chat.people.values().cloned().collect(),
            admins,
        };
        if let Ok(Some(space)) = self.host.team_chat(&c) {
            let _ = r.set_chat_space(&space);
        }
    }

    fn keep_groups(&self, device: &mut Device, server: &str) {
        let owned: Vec<(String, Space)> = device.spaces().into_iter().filter(|(_, s)| s.role == Role::Owner && (!s.groups.is_empty() || !s.people.is_empty())).collect();
        if owned.is_empty() {
            return;
        }
        let Ok((s, r)) = self.team_remote() else { return };
        if s.server.trim_end_matches('/') != server.trim_end_matches('/') {
            return;
        }
        let (Ok(groups), Ok(people)) = (r.groups(), r.people()) else { return };
        for (id, mut space) in owned {
            let mut want: std::collections::BTreeMap<String, Role> = std::collections::BTreeMap::new();
            for (g, role) in &space.groups {
                // "*" stands for everyone in the team (the team-wide busy-times folder).
                let members: Vec<&String> = if g == EVERYONE { people.iter().map(|p| &p.id).collect() } else { groups.iter().filter(|x| &x.id == g).flat_map(|x| x.members.iter()).collect() };
                for m in members {
                    if *m != s.account {
                        let r = want.entry(m.clone()).or_insert(*role);
                        if *role == Role::Edit {
                            *r = Role::Edit;
                        }
                    }
                }
            }
            let mut changed = false;
            let gone: Vec<(String, String)> = space.people.iter().filter(|(a, _)| !want.contains_key(*a)).map(|(a, m)| (a.clone(), m.clone())).collect();
            for (account, member) in gone {
                let out = space.remote().and_then(|rm| rm.remove_member(&member));
                if out.is_ok() || out.as_ref().is_err_and(|e| e.contains("isn't in this folder")) {
                    space.people.remove(&account);
                    space.names.remove(&member);
                    changed = true;
                }
            }
            for (account, role) in want {
                if space.people.contains_key(&account) {
                    continue;
                }
                let Some(p) = people.iter().find(|p| p.id == account) else { continue };
                if let Ok(member) = grant::share_with(&space, &r, &s.team, p, role, &s.name) {
                    let shown = if p.name.trim().is_empty() { p.email.clone() } else { p.name.clone() };
                    space.names.insert(member.clone(), shown);
                    space.people.insert(account, member);
                    changed = true;
                }
            }
            if changed {
                let _ = device.set_space(&id, Some(&space));
            }
        }
    }

    /// The team's groups, with their people's ids.
    pub fn team_groups(&self) -> Res<Value> {
        Ok(json!({ "groups": self.team_remote()?.1.groups()? }))
    }

    pub fn team_make_group(&self, name: &str) -> Res<Value> {
        Ok(json!({ "ok": true, "id": self.team_remote()?.1.make_group(name.trim())? }))
    }

    pub fn team_delete_group(&self, id: &str) -> Res<Value> {
        self.team_remote()?.1.delete_group(id)?;
        Ok(json!({ "ok": true }))
    }

    /// Puts someone in a group, or takes them out. Folders shared with the group follow at their owners' next round.
    pub fn team_group_set(&self, group: &str, person: &str, inside: bool) -> Res<Value> {
        self.team_remote()?.1.set_in_group(group, person, inside)?;
        let _ = self.sync_now();
        Ok(json!({ "ok": true }))
    }

    /// Shares a folder this person owns with a group in their team (`role` edit or read), or with `None` stops
    /// sharing it with the group. Its people follow at once and whenever the group changes.
    pub fn team_share_group(&self, id: &str, group: &str, role: Option<&str>) -> Res<Value> {
        let role = match role {
            Some(r) => Some(Role::from_name(r).filter(|r| *r != Role::Owner).ok_or("Choose Can edit or Can view.")?),
            None => None,
        };
        let (s, r) = self.team_remote()?;
        if role.is_some() && !r.groups()?.iter().any(|g| g.id == group) {
            return Err("That group isn't in your team any more.".into());
        }
        self.own(|_, _, d| {
            let mut space = d.spaces().remove(id).ok_or_else(|| "That folder isn't shared any more.".to_string())?;
            if space.role != Role::Owner {
                return Err("Only the person who shared this folder can add people.".into());
            }
            if space.server.trim_end_matches('/') != s.server.trim_end_matches('/') {
                return Err("This folder is on another server than your team's.".into());
            }
            match role {
                Some(role) => space.groups.insert(group.to_string(), role),
                None => space.groups.remove(group),
            };
            d.set_space(id, Some(&space))
        })?;
        let _ = self.sync_now();
        Ok(json!({ "ok": true }))
    }

    pub fn team_people(&self) -> Res<Value> {
        let (_, r) = self.team_remote()?;
        Ok(json!({ "people": r.people()? }))
    }

    pub fn team_remove(&self, id: &str) -> Res<Value> {
        self.team_remote()?.1.remove(id)?;
        Ok(json!({ "ok": true }))
    }

    pub fn team_set_role(&self, id: &str, role: &str) -> Res<Value> {
        self.team_remote()?.1.set_role(id, role)?;
        Ok(json!({ "ok": true }))
    }

    /// Signs this computer out of its team. Sync stays on with the person's files.
    pub fn team_sign_out(&self) -> Res<Value> {
        if let Ok((s, r)) = self.team_remote() {
            let _ = r.sign_out("me");
            if !s.chat_user.is_empty() {
                self.host.left_team_chat(&s.chat_user);
            }
        }
        self.secrets.delete(TEAM_SECRET);
        self.tell();
        Ok(json!({ "ok": true }))
    }

    fn run_round(&self, key: &VaultKey, config: &Config, invite: Option<&str>) -> Res<mobius_sync::round::Report> {
        let _round = self.rounds.lock().unwrap_or_else(PoisonError::into_inner);
        let root = self.host.root()?;
        let remote = HttpRemote::new(&self.base(config)?, &key.vault_id(), &key.token())?;
        let mut device = Device::open(&root, &self.state_dir, key.clone())?;
        // A runner's changes go out at once: they are kept or discarded per job, from the person's other computers.
        let runner = self.lock().runner.is_some();
        let held = if runner { Default::default() } else { self.host.held_everywhere(config.since)? };
        let checkpoint = |takes: bool| {
            if !takes && self.lock().checkpointed.is_some_and(|at| at.elapsed() < CHECKPOINT_EVERY) {
                return Ok(());
            }
            self.host.checkpoint("Before sync from the Mobius server")?;
            self.lock().checkpointed = Some(std::time::Instant::now());
            Ok(())
        };
        let opts = RoundOptions { held, invite, before_here: Some(&checkpoint), settle_ms: SETTLE_MS, turn: Some(&turn) };
        self.host.before_round(&root);
        let report = device.round(&remote, &opts);
        self.host.after_round(&root);
        let report = report?;
        if !report.changed.is_empty() {
            self.host.brought_in(&report.changed);
        }
        // Folders people in the team shared with this person since the last round, and the people of groups this
        // person's own shared folders are shared with.
        // Asked at most once in the usual time between rounds: a round for one saved edit is about that edit.
        let every = if testing() { Duration::from_secs(2) } else { EVERY };
        let ask = {
            let mut i = self.lock();
            let ask = i.asked_team.is_none_or(|at| at.elapsed() >= every);
            if ask {
                i.asked_team = Some(std::time::Instant::now());
            }
            ask
        };
        if ask {
            self.take_grants(&root, &mut device, &config.address);
            self.keep_groups(&mut device, &config.address);
        }
        self.keep_busy(&root, &mut device, &remote, &config.address);
        self.run_jobs(&mut device, &remote);
        self.keep_chat(&config.address);
        self.keep_runner_chat(&mut device);
        // Then each shared folder, through its own server. One that fails doesn't stop the rest.
        let spaces = device.spaces();
        let mut errors = std::collections::HashMap::new();
        let mut spaces = spaces;
        let mut report = report;
        let round_space = |id: &str, space: &Space| {
            space.remote().and_then(|remote| {
                let scope = Scope { folder: Some(space.folder.clone()), read_only: !space.role.writes() };
                let mut d = Device::open_space(&root, self.space_dir(id), space.space_key()?, scope)?;
                d.round(&remote, &RoundOptions { held: opts.held.clone(), invite: None, before_here: Some(&checkpoint), settle_ms: SETTLE_MS, turn: Some(&turn) })
            })
        };
        for (id, space) in spaces.clone() {
            let mut r = round_space(&id, &space);
            // The owner changed the folder's key: follow it to its new space (same server, token and place) and sync
            // that at once. Someone removed from it can't: the server no longer knows their token.
            if r.as_ref().is_err_and(|e| e == mobius_sync::remote::MOVED) {
                r = share::follow(&space).and_then(|(new_id, new)| {
                    device.set_space(&id, None)?;
                    device.set_space(&new_id, Some(&new))?;
                    spaces.remove(&id);
                    spaces.insert(new_id.clone(), new.clone());
                    round_space(&new_id, &new)
                });
            }
            let (id, space) = (&id, &space);
            match r {
                Ok(r) => {
                    report.waiting |= r.waiting;
                    if !r.changed.is_empty() {
                        self.host.brought_in(&r.changed);
                    }
                }
                Err(e) => {
                    let e = if e.contains("isn't signed in") { format!("{} is no longer shared with you.", space.name) } else { e };
                    errors.insert(id.clone(), e);
                }
            }
        }
        // Folders no longer shared: their rounds' state goes.
        if let Ok(dir) = std::fs::read_dir(self.state_dir.join("spaces")) {
            for e in dir.flatten() {
                if !spaces.contains_key(&*e.file_name().to_string_lossy()) {
                    let _ = std::fs::remove_dir_all(e.path());
                }
            }
        }
        let lines = spaces.iter().filter_map(|(id, s)| Some((id.clone(), (s.server.clone(), s.id().ok()?, s.token.clone())))).collect();
        let mut i = self.lock();
        i.space_errors = errors;
        i.space_lines = lines;
        i.spaces = spaces.clone();
        Ok(report)
    }

    fn space_dir(&self, id: &str) -> PathBuf {
        self.state_dir.join("spaces").join(id)
    }

    /// The person's own vault and its device, for changing the list of shared folders (between rounds).
    fn own<T>(&self, f: impl FnOnce(&Config, &VaultKey, &mut Device) -> Res<T>) -> Res<T> {
        let Some(config) = self.lock().config.clone() else {
            return Err("Turn on sync with a Mobius server first: shared folders live on it.".into());
        };
        let key = self.key()?;
        let _round = self.rounds.lock().unwrap_or_else(PoisonError::into_inner);
        let mut device = Device::open(self.host.root()?, &self.state_dir, key.clone())?;
        f(&config, &key, &mut device)
    }

    fn space(&self, id: &str) -> Res<Space> {
        self.own(|_, _, d| d.spaces().remove(id).ok_or_else(|| "That folder isn't shared any more.".to_string()))
    }

    /// The folders shared with or by this person, for Settings and Files.
    pub fn shares(&self) -> Res<Value> {
        let spaces = self.own(|_, _, d| Ok(d.spaces()))?;
        let errors = self.lock().space_errors.clone();
        let list: Vec<Value> = spaces
            .iter()
            .map(|(id, s)| json!({ "id": id, "folder": s.folder, "name": s.name, "role": s.role.name(), "from": s.from, "server": s.server, "error": errors.get(id) }))
            .collect();
        Ok(json!({ "shares": list }))
    }

    /// Shares a workspace folder: makes its space on this person's server and lists it in their vault.
    pub fn share_folder(&self, folder: &str) -> Res<Value> {
        self.not_home("Sharing with other people needs a Mobius server they can reach too. Your own computers are kept in step without one.")?;
        let folder = folder.trim().trim_matches('/').to_string();
        let name = folder.rsplit('/').next().unwrap_or(&folder).to_string();
        let id = self.own(|config, key, d| {
            if let Some((id, _)) = d.spaces().into_iter().find(|(_, s)| s.folder == folder) {
                return Ok(id);
            }
            if d.spaces().values().any(|s| folder.starts_with(&format!("{}/", s.folder)) || s.folder.starts_with(&format!("{folder}/"))) {
                return Err("A folder inside it, or around it, is shared already.".into());
            }
            let own = HttpRemote::new(&config.address, &key.vault_id(), &key.token())?;
            let (id, space) = share::share_folder(&own, &config.address, &folder, &name)?;
            d.set_space(&id, Some(&space))?;
            Ok(id)
        })?;
        let _ = self.sync_now();
        Ok(json!({ "ok": true, "id": id }))
    }

    /// A link that lets one person in, to send them. `role` is "edit" or "read"; `from` is how they'll see the sharer.
    /// `name`: who the link is for, kept beside the member in this person's own vault (never on the server), so
    /// People shows names.
    pub fn invite(&self, id: &str, role: &str, from: &str, name: &str) -> Res<Value> {
        let role = Role::from_name(role).filter(|r| *r != Role::Owner).ok_or("Choose Can edit or Can view.")?;
        let space = self.space(id)?;
        let (link, member) = share::invite(&space, role, from.trim())?;
        let name: String = name.chars().filter(|c| !c.is_control()).take(80).collect();
        if !name.trim().is_empty() {
            self.name_member(id, &member, name.trim())?;
        }
        Ok(json!({ "link": link, "member": member, "days": share::INVITE_DAYS }))
    }

    /// Joins a folder from a link. It goes in `place` (an app's folder, or a folder in one, such as `docs`) under
    /// the name the owner gave it, numbered when that name is taken here.
    pub fn accept(&self, link: &str, place: &str) -> Res<Value> {
        let place = place.trim().trim_matches('/').to_string();
        if !mobius_sync::round::path_ok(&format!("{place}/x")) {
            return Err("Choose an app's folder for it, such as Docs.".into());
        }
        let root = self.host.root()?;
        let (id, folder) = self.own(|_, _, d| {
            let (id, space) = share::take(link)?;
            if d.spaces().contains_key(&id) {
                return Err("You have that folder already.".into());
            }
            let folder = place_space(&root, d, &place, &id, space)?;
            Ok((id, folder))
        })?;
        let _ = self.sync_now();
        Ok(json!({ "ok": true, "id": id, "folder": folder }))
    }

    /// Who a folder this person shared is shared with (member ids and roles).
    pub fn members(&self, id: &str) -> Res<Value> {
        let space = self.space(id)?;
        let members: Vec<Value> = space
            .remote()?
            .members()?
            .into_iter()
            .map(|m| {
                let mut v = json!(m);
                if let Some(n) = space.names.get(&m.id) {
                    v["name"] = json!(n);
                }
                v
            })
            .collect();
        Ok(json!({ "members": members }))
    }

    /// Calls a member something ("" forgets the name). Only in this person's own vault: the server never sees it.
    pub fn name_member(&self, id: &str, member: &str, name: &str) -> Res<Value> {
        let name: String = name.chars().filter(|c| !c.is_control()).take(80).collect();
        self.own(|_, _, d| {
            let mut space = d.spaces().remove(id).ok_or_else(|| "That folder isn't shared any more.".to_string())?;
            if name.trim().is_empty() {
                space.names.remove(member);
            } else {
                space.names.insert(member.to_string(), name.trim().to_string());
            }
            d.set_space(id, Some(&space))
        })?;
        Ok(json!({ "ok": true }))
    }

    pub fn remove_member(&self, id: &str, member: &str) -> Res<Value> {
        self.space(id)?.remote()?.remove_member(member)?;
        Ok(json!({ "ok": true }))
    }

    /// The shared folder a workspace file is in, with its id.
    fn space_of(&self, path: &str) -> Res<(String, Space)> {
        let spaces = self.own(|_, _, d| Ok(d.spaces()))?;
        spaces.into_iter().find(|(_, s)| path.starts_with(&format!("{}/", s.folder))).ok_or_else(|| "Version history is kept for files in shared folders.".to_string())
    }

    /// The shared folder's round, opened between rounds, and its server.
    fn space_device<T>(&self, id: &str, space: &Space, f: impl FnOnce(&Device, &HttpRemote) -> Res<T>) -> Res<T> {
        let root = self.host.root()?;
        let _round = self.rounds.lock().unwrap_or_else(PoisonError::into_inner);
        let scope = Scope { folder: Some(space.folder.clone()), read_only: !space.role.writes() };
        let d = Device::open_space(&root, self.space_dir(id), space.space_key()?, scope)?;
        f(&d, &space.remote()?)
    }

    /// A file's earlier versions in a shared folder, newest first: `n`, `at` (ms), `by` (who sent it, as the server
    /// knows them) and `name` (what this person calls them).
    pub fn versions(&self, path: &str) -> Res<Value> {
        let (id, space) = self.space_of(path)?;
        let list = self.space_device(&id, &space, |d, r| d.versions(r, path))?;
        let list: Vec<Value> = list.iter().map(|v| json!({ "n": v.n, "at": v.at * 1000, "by": v.by, "name": who(&space, &v.by), "bytes": v.bytes })).collect();
        Ok(json!({ "versions": list }))
    }

    /// What a file in a shared folder was at version `n`.
    pub fn version(&self, path: &str, n: u64) -> Res<Value> {
        let (id, space) = self.space_of(path)?;
        let bytes = self.space_device(&id, &space, |d, r| d.version(r, path, n))?;
        Ok(json!({ "text": String::from_utf8_lossy(&bytes) }))
    }

    /// Puts a file in a shared folder back to version `n`, after a checkpoint; the next round sends it to everyone.
    pub fn restore_version(&self, path: &str, n: u64) -> Res<Value> {
        let (id, space) = self.space_of(path)?;
        if !space.role.writes() {
            return Err("You can view this folder, not change it.".into());
        }
        // The version's document is at this path in the folder's index, so the path is one the round itself writes.
        let bytes = self.space_device(&id, &space, |d, r| d.version(r, path, n))?;
        self.host.checkpoint("Before going back to an earlier version")?;
        let p = self.host.root()?.join(path);
        // A hidden name beside it, which no round picks up, then one rename.
        let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let tmp = p.with_file_name(format!(".{name}.mobius-restore"));
        {
            let _round = self.rounds.lock().unwrap_or_else(PoisonError::into_inner);
            std::fs::write(&tmp, &bytes).and_then(|_| std::fs::rename(&tmp, &p)).map_err(|e| {
                let _ = std::fs::remove_file(&tmp);
                format!("Could not put the version back: {e}")
            })?;
        }
        self.host.brought_in(&[path.to_string()]);
        let _ = self.sync_now();
        Ok(json!({ "ok": true }))
    }

    /// What changed lately in a shared folder: its files' newest versions since `since` (ms), newest first, each
    /// with the file's path now, whether it's gone, and who.
    pub fn activity(&self, folder: &str, since: u64) -> Res<Value> {
        let folder = folder.trim().trim_matches('/');
        let (id, space) = self.space_of(&format!("{folder}/x"))?;
        if space.folder != folder {
            return Err("Activity is kept for shared folders.".into());
        }
        let list = self.space_device(&id, &space, |d, r| d.activity(r, since / 1000))?;
        let list: Vec<Value> = list
            .iter()
            .map(|(path, gone, v)| json!({ "path": path, "gone": gone, "n": v.n, "at": v.at * 1000, "by": v.by, "name": who(&space, &v.by) }))
            .collect();
        Ok(json!({ "activity": list }))
    }

    /// Change key, for a folder this person shared, after removing someone: the folder's files go to a new space under a
    /// new key, the members still in it come along with the tokens they have, and the old space keeps only a note of
    /// where it went (sealed with the old key, given only to those members). The person removed, who still knows the
    /// old key, never learns the new one. Kept versions stay behind on the old space and go.
    pub fn change_key(&self, id: &str) -> Res<Value> {
        let root = self.host.root()?;
        let checkpoint = |_: bool| self.host.checkpoint("Before changing a shared folder's key");
        let new_id = self.own(|config, key, d| {
            let old = d.spaces().remove(id).ok_or_else(|| "That folder isn't shared any more.".to_string())?;
            if old.role != Role::Owner {
                return Err("Only the person who shared this folder can change its key.".into());
            }
            let scope = || Scope { folder: Some(old.folder.clone()), read_only: false };
            // This computer first takes everything the old space has, and sends what it has.
            let mut was = Device::open_space(&root, self.space_dir(id), old.space_key()?, scope())?;
            was.round(&old.remote()?, &RoundOptions { held: Default::default(), invite: None, before_here: Some(&checkpoint), settle_ms: 0, turn: Some(&turn) })?;
            let own = HttpRemote::new(&config.address, &key.vault_id(), &key.token())?;
            let (new_id, new) = share::new_key(&own, &old)?;
            let mut now = Device::open_space(&root, self.space_dir(&new_id), new.space_key()?, scope())?;
            now.round(&new.remote()?, &RoundOptions { held: Default::default(), invite: None, before_here: Some(&checkpoint), settle_ms: 0, turn: Some(&turn) })?;
            d.set_space(id, None)?;
            d.set_space(&new_id, Some(&new))?;
            old.remote()?.set_moved(&share::moved_note(&old, &new)?)?;
            Ok(new_id)
        })?;
        let _ = self.sync_now();
        Ok(json!({ "ok": true, "id": new_id }))
    }

    /// Leaves a folder someone shared, or (the owner) stops sharing it. The files stay here and go back into this
    /// person's own vault.
    pub fn leave(&self, id: &str) -> Res<Value> {
        let space = self.space(id)?;
        let r = space.remote()?;
        let gone = if space.role == Role::Owner { r.delete_space() } else { r.remove_member("me") };
        // Already gone on the server (removed, or stopped by the owner): forget it all the same.
        if let Err(e) = gone
            && !e.contains("isn't signed in")
        {
            return Err(e);
        }
        self.own(|_, _, d| d.set_space(id, None))?;
        let _ = std::fs::remove_dir_all(self.space_dir(id));
        let _ = self.sync_now();
        Ok(json!({ "ok": true }))
    }

    /// Keeps a line open to the server's news, so a change made on another computer comes here at once rather than
    /// at the next minute. Reconnects after the server ends a stream, and backs off when it can't be reached.
    fn listen(self: &Arc<Self>) {
        let generation = self.lock().generation;
        let me = Arc::downgrade(self);
        let _ = std::thread::Builder::new().name("mobius-server-listen".into()).spawn(move || {
            let mut wait = Duration::from_secs(1);
            let mut away = false;
            loop {
                let Some(s) = me.upgrade() else { return };
                let (config, current) = {
                    let i = s.lock();
                    (i.config.clone(), i.generation == generation)
                };
                let Some(config) = config.filter(|_| current) else { return };
                if config.stopped() {
                    drop(s);
                    std::thread::sleep(Duration::from_secs(5));
                    continue;
                }
                let remote = s.key().and_then(|k| HttpRemote::new(&s.base(&config)?, &k.vault_id(), &k.token()));
                drop(s);
                let w = me.clone();
                let heard = remote.and_then(|r| {
                    r.listen_all(|heard| {
                        let Some(s) = w.upgrade() else { return false };
                        let mut i = s.lock();
                        if i.config.is_none() || i.generation != generation {
                            return false;
                        }
                        // The server is back after a while away: what waited goes now, not at the next timed try. It may
                        // have been gone so shortly that only a round noticed.
                        if heard == Heard::Open && !away && i.failures == 0 {
                            return true;
                        }
                        i.now = true;
                        drop(i);
                        s.wake.notify_all();
                        true
                    })
                });
                away = heard.is_err();
                if let Some(s) = me.upgrade() {
                    s.note_home();
                }
                let longest = Duration::from_secs(if config.home.is_some() { 20 } else { 60 });
                wait = if heard.is_ok() { Duration::from_secs(1) } else { (wait * 2).min(longest) };
                std::thread::sleep(wait);
            }
        });
    }

    /// Another person's presence in a shared folder: opened with the folder's key and told to the window.
    fn heard_presence(&self, id: &str, blob: &[u8]) {
        let Some(space) = self.lock().spaces.get(id).cloned() else { return };
        let Some(p) = space.space_key().ok().and_then(|k| Presence::open(&k, blob)) else { return };
        if p.session == self.session {
            return;
        }
        let path = if p.path.is_empty() { String::new() } else { format!("{}/{}", space.folder, p.path) };
        self.host.present(&json!({ "path": path, "folder": space.folder, "session": p.session, "name": p.name, "color": p.color, "from": p.from, "to": p.to, "place": p.place, "at": p.at }));
    }

    /// Tells the others in a shared folder where this person is: `path` is a workspace path (or "" when they left
    /// the folder's files: pass the folder as `folder`), `from`/`to` the selection in the file's text in characters,
    /// `place` where they are in a file that is no text. Sent off the caller's thread, the newest only when several
    /// wait (a pointer moves faster than a slow line); a path in no shared folder sends nothing.
    pub fn present(&self, path: &str, from: u32, to: u32, name: &str, place: Option<&str>) -> Res<Value> {
        let spaces = self.lock().spaces.clone();
        let Some((id, space)) = spaces.into_iter().find(|(_, s)| path == s.folder || path.starts_with(&format!("{}/", s.folder))) else {
            return Ok(json!({ "shared": false }));
        };
        let rel = path.strip_prefix(&format!("{}/", space.folder)).unwrap_or("").to_string();
        let name: String = name.trim().chars().take(80).collect();
        let name = if name.is_empty() { "Someone".to_string() } else { name };
        let p = Presence { session: self.session.clone(), color: color_for(&name).to_string(), name, path: rel, from: from.min(to), to: to.max(from), place: place.filter(|w| w.len() <= PLACE_MOST).map(str::to_string), at: now_ms() };
        let blob = p.seal(&space.space_key()?)?;
        let mut out = self.saying.lock().unwrap_or_else(PoisonError::into_inner);
        out.waiting.insert(id, (space, blob));
        if !out.busy {
            out.busy = true;
            let saying = self.saying.clone();
            if std::thread::Builder::new().name("mobius-presence".into()).spawn(move || say(&saying)).is_err() {
                out.busy = false;
            }
        }
        Ok(json!({ "shared": true }))
    }

    /// Keeps a line open to each shared folder's server too, so another person's edit comes here in seconds. A
    /// listener ends when its folder is no longer shared here (or its token changed), or sync is turned off.
    fn listen_spaces(self: &Arc<Self>) {
        let (lines, generation) = {
            let i = self.lock();
            (i.space_lines.clone(), i.generation)
        };
        for (id, line) in lines {
            if !self.lock().listening.insert(id.clone()) {
                continue;
            }
            let me = Arc::downgrade(self);
            let _ = std::thread::Builder::new().name("mobius-space-listen".into()).spawn(move || {
                let current = |s: &ServerSync| {
                    let i = s.lock();
                    i.config.is_some() && i.generation == generation && i.space_lines.get(&id) == Some(&line)
                };
                let mut wait = Duration::from_secs(1);
                loop {
                    let Some(s) = me.upgrade() else { return };
                    if !current(&s) {
                        s.lock().listening.remove(&id);
                        return;
                    }
                    if s.lock().config.as_ref().is_some_and(|c| c.paused) {
                        drop(s);
                        std::thread::sleep(Duration::from_secs(5));
                        continue;
                    }
                    drop(s);
                    let w = me.clone();
                    let heard = HttpRemote::new(&line.0, &line.1, &line.2).and_then(|r| {
                        r.listen_all(|heard| {
                            let Some(s) = w.upgrade() else { return false };
                            if !current(&s) {
                                return false;
                            }
                            match heard {
                                Heard::Open => {}
                                Heard::Seq(_) => {
                                    s.lock().now = true;
                                    s.wake.notify_all();
                                }
                                Heard::Presence(blob) => s.heard_presence(&id, &blob),
                            }
                            true
                        })
                    });
                    wait = if heard.is_ok() { Duration::from_secs(1) } else { (wait * 2).min(Duration::from_secs(60)) };
                    std::thread::sleep(wait);
                }
            });
        }
    }

    /// Something the person made may be sent now: a file was saved, or the agent's changes were kept. While the server
    /// can't be reached the wait between tries stays as it is, and the next try sends it.
    pub fn saved(&self) {
        {
            let mut i = self.lock();
            if i.config.is_none() || (i.failures > 0 && now_ms() < i.next) {
                return;
            }
            i.now = true;
        }
        self.wake.notify_all();
    }

    /// Watches the synced folders while sync is on, so an edit goes as soon as it is saved, whichever program saved it.
    /// Where a folder can't be watched, the timed rounds still find its changes.
    fn watch_saves(self: &Arc<Self>) -> Option<crate::code_watch::CodeWatch> {
        let root = self.host.root().ok()?.canonicalize().ok()?;
        let me = Arc::downgrade(self);
        let (top, within) = (root.clone(), root.clone());
        let inside = move |p: &std::path::Path, root: &std::path::Path| {
            let rel = p.strip_prefix(root).ok()?.to_string_lossy().replace('\\', "/");
            mobius_sync::round::path_ok(&rel).then_some(rel)
        };
        crate::code_watch::watch_tree(
            &root,
            SAVED,
            move |dir| inside(&dir.join("x"), &within).is_some(),
            move |paths| {
                let Some(s) = me.upgrade() else { return };
                // Pages and lists go at once, and so does anything deleted. A picture, a recording or a film may still
                // be being written, and a folder that came whole may still be being copied.
                let at_once = paths.iter().any(|p| inside(p, &top).is_some_and(|f| (Content::of(&f) != Content::Whole && !p.is_dir()) || !p.exists()));
                if at_once {
                    s.saved();
                    s.recount();
                } else if paths.iter().any(|p| inside(p, &top).is_some()) {
                    s.lock().soon = Some(now_ms() + SETTLE_MS);
                    s.wake.notify_all();
                }
            },
        )
    }

    fn start(self: &Arc<Self>) {
        // One for each time sync is turned on: the one from before ends by itself. The worker below may still be
        // running, when sync was turned off only a moment ago, and then carries on.
        self.listen();
        {
            let mut i = self.lock();
            if i.started {
                return;
            }
            i.started = true;
        }
        let me = Arc::downgrade(self);
        let _ = std::thread::Builder::new().name("mobius-server-sync".into()).spawn(move || {
            let _watch = me.upgrade().and_then(|s| s.watch_saves());
            let mut last = std::time::Instant::now();
            // The rounds in this minute, and what the log was last told.
            let (mut minute, mut rounds) = (std::time::Instant::now(), 0u32);
            let mut told: Option<Option<String>> = None;
            loop {
                let Some(s) = me.upgrade() else { return };
                let every = if testing() { Duration::from_secs(2) } else { EVERY };
                let due = {
                    let i = s.lock();
                    let wait = i.soon.map_or(every, |at| every.min(Duration::from_millis(at.saturating_sub(now_ms()))));
                    let soon = i.soon;
                    let (mut i, _) = s.wake.wait_timeout_while(i, wait, |i| !i.now && i.soon == soon && i.config.is_some()).unwrap_or_else(PoisonError::into_inner);
                    if !i.now && i.soon.is_some_and(|at| at > now_ms()) && last.elapsed() < every {
                        // Still being written: wait again, from its last change.
                        continue;
                    }
                    i.soon = None;
                    if i.config.as_ref().is_some_and(Config::stopped) {
                        // Nothing goes until it is resumed, which starts a round itself.
                        i.now = false;
                    }
                    match &i.config {
                        Some(c) if !c.stopped() && !i.busy && (i.now || now_ms() >= i.next) => Some(c.clone()),
                        Some(_) => None,
                        None => {
                            drop(i);
                            s.lock().started = false;
                            return;
                        }
                    }
                };
                let Some(config) = due else { continue };
                if minute.elapsed() >= Duration::from_secs(60) {
                    (minute, rounds) = (std::time::Instant::now(), 0);
                }
                rounds += 1;
                if rounds > MOST_IN_A_MINUTE {
                    if rounds == MOST_IN_A_MINUTE + 1 {
                        eprintln!("[sync] {MOST_IN_A_MINUTE} rounds in {} seconds: something writes the same files again and again. Slowing down.", minute.elapsed().as_secs());
                    }
                    std::thread::sleep(Duration::from_secs(1));
                }
                {
                    let mut i = s.lock();
                    i.now = false;
                    i.busy = true;
                    i.state = "syncing".into();
                }
                s.tell();
                last = std::time::Instant::now();
                let result = s.key().and_then(|k| s.run_round(&k, &config, None));
                s.listen_spaces();
                // The log hears of the first round, and of each change from right to wrong and back: not of every round.
                let trouble = result.as_ref().err().cloned();
                if told.as_ref() != Some(&trouble) {
                    match (&result, &trouble) {
                        (Ok(r), _) => eprintln!("[sync] in step: sent {}, took {}, wrote {} files", r.sent, r.pulled, r.written),
                        (_, Some(e)) => eprintln!("[sync] a round failed: {e}"),
                        _ => {}
                    }
                    told = Some(trouble);
                }
                let unsent = if result.is_err() { s.count_unsent() } else { 0 };
                s.note_home();
                {
                    let mut i = s.lock();
                    i.busy = false;
                    i.unsent = unsent;
                    match &result {
                        Ok(r) => {
                            if r.waiting {
                                i.soon.get_or_insert(now_ms() + SETTLE_MS);
                            }
                            i.state = "upToDate".into();
                            i.message = None;
                            i.failures = 0;
                            i.last_sync = Some(now_ms());
                            i.next = 0;
                        }
                        Err(e) => {
                            let unreachable = e.starts_with("Could not reach");
                            i.state = if unreachable { "offline".into() } else { "error".into() };
                            i.message = Some(e.clone());
                            let wait = BACK_OFF_MIN[i.failures.min(BACK_OFF_MIN.len() - 1)];
                            i.failures += 1;
                            i.next = now_ms() + if testing() { (2_000 << i.failures.min(5)) / 2 } else { wait * 60_000 };
                        }
                    }
                }
                s.tell();
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::{HashMap, HashSet};

    #[derive(Default)]
    struct Mem(Mutex<HashMap<String, String>>);
    impl Secrets for Mem {
        fn available(&self) -> bool {
            true
        }
        fn put(&self, name: &str, value: &str) -> bool {
            self.0.lock().unwrap().insert(name.into(), value.into());
            true
        }
        fn get(&self, name: &str) -> Option<String> {
            self.0.lock().unwrap().get(name).cloned()
        }
        fn delete(&self, name: &str) {
            self.0.lock().unwrap().remove(name);
        }
    }

    #[test]
    fn a_way_being_tried_never_syncs_and_what_is_kept_does() {
        const PLAN: &str = "docs/Work/Plan.md";
        let addr = mobius_server::start_in_background("127.0.0.1:0", mobius_server::store::Store::in_memory(1 << 30).unwrap(), mobius_server::Config::default()).unwrap();
        let k = mobius_sync::key::VaultKey::generate().unwrap();
        let remote = mobius_sync::remote::HttpRemote::new(&format!("http://{addr}"), &k.vault_id(), &k.token()).unwrap();
        // As on a real computer: the ways and what sync keeps are beside the workspace.
        let (da, db) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let device = |d: &std::path::Path| mobius_sync::round::Device::open(&d.join("workspace"), &d.join("sync"), k.clone()).unwrap();
        std::fs::create_dir_all(da.path().join("workspace/docs/Work")).unwrap();
        std::fs::create_dir_all(db.path().join("workspace")).unwrap();
        let read = |d: &std::path::Path| std::fs::read_to_string(d.join("workspace").join(PLAN)).unwrap();
        std::fs::write(da.path().join("workspace").join(PLAN), "# Plan\n\nIn January.\n\nFour people.\n").unwrap();
        let (mut a, mut b) = (device(da.path()), device(db.path()));
        let mut both = || for _ in 0..2 {
            a.round(&remote, &mobius_sync::round::RoundOptions::default()).unwrap();
            b.round(&remote, &mobius_sync::round::RoundOptions::default()).unwrap();
        };
        both();

        // Tried in March on one computer, while the other changes the real page.
        let ways = mobius_workspace::ways::Ways::new(da.path().join("ways"), da.path().join("workspace"));
        let way = ways.start("s1", "In March", "As planned", &[PLAN.to_owned()], 1000).unwrap();
        ways.workspace(&way.id).run("files.edit", &json!({ "path": PLAN, "old": "January", "new": "March" })).unwrap();
        std::fs::write(db.path().join("workspace").join(PLAN), "# Plan\n\nIn January.\n\nFive people.\n").unwrap();
        both();
        for d in [&da, &db] {
            assert_eq!(read(d.path()), "# Plan\n\nIn January.\n\nFive people.\n");
            assert_eq!(std::fs::read_dir(d.path().join("workspace/docs/Work")).unwrap().filter(|f| f.as_ref().unwrap().path().is_file()).count(), 1);
        }
        assert!(!db.path().join("ways").exists());
        assert_eq!(std::fs::read_to_string(ways.root(&way.id).join(PLAN)).unwrap(), "# Plan\n\nIn March.\n\nFour people.\n", "the copy is not synced into either");

        // Kept, it is the real page, with what the other computer changed, and both have it.
        ways.keep(&way.id, &[]).unwrap();
        both();
        for d in [&da, &db] {
            assert_eq!(read(d.path()), "# Plan\n\nIn March.\n\nFive people.\n");
        }
    }

    struct H(PathBuf);
    impl Host for H {
        fn root(&self) -> Res<PathBuf> {
            Ok(self.0.clone())
        }
        fn held(&self, _: &str, _: u64) -> Res<HashSet<String>> {
            Ok(HashSet::new())
        }
        fn checkpoint(&self, _: &str) -> Res<()> {
            Ok(())
        }
        fn changed(&self, _: &Value) {}
        fn brought_in(&self, _: &[String]) {}
    }

    /// A host that keeps the presences it is told.
    struct Seen(PathBuf, Mutex<Vec<Value>>);
    impl Host for Seen {
        fn root(&self) -> Res<PathBuf> {
            Ok(self.0.clone())
        }
        fn held(&self, _: &str, _: u64) -> Res<HashSet<String>> {
            Ok(HashSet::new())
        }
        fn checkpoint(&self, _: &str) -> Res<()> {
            Ok(())
        }
        fn changed(&self, _: &Value) {}
        fn brought_in(&self, _: &[String]) {}
        fn present(&self, p: &Value) {
            self.1.lock().unwrap().push(p.clone());
        }
    }

    /// A host that keeps what it is told of the team's chat, and "makes" the space when an admin finds none.
    struct Chats(PathBuf, Mutex<Vec<crate::team_chat::TeamChat>>, Mutex<Vec<String>>);
    impl Host for Chats {
        fn root(&self) -> Res<PathBuf> {
            Ok(self.0.clone())
        }
        fn held(&self, _: &str, _: u64) -> Res<HashSet<String>> {
            Ok(HashSet::new())
        }
        fn checkpoint(&self, _: &str) -> Res<()> {
            Ok(())
        }
        fn changed(&self, _: &Value) {}
        fn brought_in(&self, _: &[String]) {}
        fn team_chat(&self, c: &crate::team_chat::TeamChat) -> Res<Option<String>> {
            self.1.lock().unwrap().push(c.clone());
            Ok((c.admin && c.space.is_none()).then(|| "!space:chat.test".to_string()))
        }
        fn left_team_chat(&self, user: &str) {
            self.2.lock().unwrap().push(user.to_string());
        }
    }

    /// A homeserver that only makes accounts, in Matrix's two steps.
    fn registering_homeserver() -> String {
        use std::io::{Read, Write};
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        std::thread::spawn(move || {
            for mut s in l.incoming().flatten() {
                let mut data = Vec::new();
                let mut buf = [0u8; 8192];
                loop {
                    let n = s.read(&mut buf).unwrap_or(0);
                    data.extend_from_slice(&buf[..n]);
                    let text = String::from_utf8_lossy(&data).to_string();
                    if let Some(end) = text.find("\r\n\r\n") {
                        let len = text[..end].lines().find_map(|l| l.to_lowercase().strip_prefix("content-length:").map(|v| v.trim().parse::<usize>().unwrap_or(0))).unwrap_or(0);
                        if data.len() >= end + 4 + len {
                            break;
                        }
                    }
                    if n == 0 {
                        break;
                    }
                }
                let text = String::from_utf8_lossy(&data).to_string();
                let body: Value = text.split_once("\r\n\r\n").and_then(|(_, b)| serde_json::from_str(b).ok()).unwrap_or(Value::Null);
                let (status, answer) = if body["auth"]["token"] == "reg" {
                    (200, json!({ "user_id": format!("@{}:chat.test", body["username"].as_str().unwrap_or("")) }))
                } else {
                    (401, json!({ "session": "s1", "flows": [{ "stages": ["m.login.registration_token"] }] }))
                };
                let answer = answer.to_string();
                let _ = write!(s, "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{answer}", answer.len());
            }
        });
        format!("http://{addr}")
    }

    #[test]
    fn a_team_with_chat_gets_its_space_made_once_and_everyone_kept_in_it() {
        let chat = mobius_server::Chat { url: registering_homeserver(), token: "reg".into() };
        let addr = mobius_server::start_in_background("127.0.0.1:0", mobius_server::store::Store::in_memory(1 << 30).unwrap(), mobius_server::Config { invite: None, chat: Some(chat), calls: None }).unwrap();
        let server = format!("http://{addr}");
        let dirs: Vec<tempfile::TempDir> = (0..4).map(|_| tempfile::tempdir().unwrap()).collect();
        let hosts: Vec<Arc<Chats>> = [1, 3].iter().map(|i| Arc::new(Chats(dirs[*i].path().into(), Mutex::default(), Mutex::default()))).collect();
        let ann = ServerSync::open(dirs[0].path(), Arc::new(Mem::default()), hosts[0].clone());
        let ben = ServerSync::open(dirs[2].path(), Arc::new(Mem::default()), hosts[1].clone());
        ann.make_team(&server, None, "Team", "Ann", "ann@example.com", "ann's long password", "Laptop").unwrap();
        let invite = ann.team_invite("member").unwrap()["link"].as_str().unwrap().to_string();
        ben.join_team(&invite, "Ben", "ben@example.com", "ben's long password", "PC").unwrap();
        let last = |h: &Arc<Chats>| h.1.lock().unwrap().last().cloned();
        wait_for("Ann's computer to make the space", || {
            let _ = ann.sync_now();
            std::thread::sleep(Duration::from_millis(100));
            last(&hosts[0]).is_some()
        });
        let first = last(&hosts[0]).unwrap();
        assert!(first.admin && first.space.is_none() && first.user.starts_with("@p") && first.server == server);
        assert_eq!(first.password.len(), 64);
        wait_for("Ben's computer to keep the team's space", || {
            let _ = ben.sync_now();
            std::thread::sleep(Duration::from_millis(100));
            last(&hosts[1]).is_some()
        });
        let b = last(&hosts[1]).unwrap();
        assert_eq!(b.space.as_deref(), Some("!space:chat.test"), "the space Ann's computer made, as the server recorded it");
        assert!(!b.admin && b.people.contains(&first.user) && b.people.contains(&b.user));
        assert_eq!(b.admins.iter().collect::<Vec<_>>(), vec![&first.user]);
        // Signing out of the team takes the chat account out of Messages.
        ben.team_sign_out().unwrap();
        assert_eq!(hosts[1].2.lock().unwrap().clone(), vec![b.user]);
    }

    fn wait_for(what: &str, ok: impl FnMut() -> bool) {
        wait_within(20, what, ok);
    }

    fn wait_within(seconds: u64, what: &str, mut ok: impl FnMut() -> bool) {
        let end = std::time::Instant::now() + Duration::from_secs(seconds);
        while !ok() {
            assert!(std::time::Instant::now() < end, "timed out waiting for {what}");
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    #[test]
    fn two_computers_turn_sync_on_and_their_notes_meet() {
        let addr = mobius_server::start_in_background(
            "127.0.0.1:0",
            mobius_server::store::Store::in_memory(1 << 30).unwrap(),
            mobius_server::Config { invite: Some("family".into()), ..Default::default() },
        )
        .unwrap();
        let server = format!("http://{addr}");
        let (da, wa, db, wb) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        std::fs::create_dir_all(wa.path().join("notes")).unwrap();
        std::fs::write(wa.path().join("notes/Shopping.md"), "milk\n").unwrap();
        let a = ServerSync::open(da.path(), Arc::new(Mem::default()), Arc::new(H(wa.path().into())));
        assert!(a.set_up(&server, Some("wrong"), None).unwrap_err().contains("invite"));
        let on = a.set_up(&server, Some("family"), None).unwrap();
        let recovery = on["recoveryKey"].as_str().unwrap().to_string();
        assert_eq!(a.recovery_key().unwrap()["recoveryKey"], recovery.as_str());
        assert_eq!(a.status()["on"], true);

        let b = ServerSync::open(db.path(), Arc::new(Mem::default()), Arc::new(H(wb.path().into())));
        let joined = b.set_up(&server, None, Some(&recovery)).unwrap();
        assert!(joined["recoveryKey"].is_null(), "a joining computer isn't shown a new key");
        assert_eq!(std::fs::read_to_string(wb.path().join("notes/Shopping.md")).unwrap(), "milk\n");

        std::fs::write(wb.path().join("notes/Shopping.md"), "milk\neggs\n").unwrap();
        let before = b.status()["lastSync"].clone();
        std::thread::sleep(Duration::from_millis(5));
        b.sync_now().unwrap();
        wait_for("b to send", || b.status()["lastSync"] != before && b.status()["state"] == "upToDate");
        // a isn't asked: it hears of the change from the server.
        wait_for("the edit to reach a", || std::fs::read_to_string(wa.path().join("notes/Shopping.md")).is_ok_and(|t| t == "milk\neggs\n"));

        // A third computer joins with a pairing code shown on a, not the recovery key; the code works once.
        let (dc, wc) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let code = a.pair_code().unwrap()["code"].as_str().unwrap().to_string();
        let c = ServerSync::open(dc.path(), Arc::new(Mem::default()), Arc::new(H(wc.path().into())));
        assert!(c.set_up(&server, None, Some(&code)).unwrap()["recoveryKey"].is_null());
        assert_eq!(c.recovery_key().unwrap()["recoveryKey"], recovery.as_str());
        assert_eq!(std::fs::read_to_string(wc.path().join("notes/Shopping.md")).unwrap(), "milk\neggs\n");
        let (dd, wd) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let d = ServerSync::open(dd.path(), Arc::new(Mem::default()), Arc::new(H(wd.path().into())));
        assert!(d.set_up(&server, None, Some(&code)).unwrap_err().contains("new code"));
        assert_eq!(d.status()["on"], false);

        b.turn_off().unwrap();
        assert_eq!(b.status()["on"], false);
        assert!(!db.path().join("server-sync").exists());
        assert!(wb.path().join("notes/Shopping.md").exists(), "files stay");
    }

    /// The switch, with no server, address or invite: a code brings the other computer in, an edit crosses each way,
    /// what is written while the first computer is away waits, and one taken off the list is out.
    #[test]
    fn one_switch_and_a_code_keep_two_computers_in_step() {
        let (da, wa, db, wb) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        std::fs::create_dir_all(wa.path().join("notes")).unwrap();
        std::fs::create_dir_all(wb.path().join("notes")).unwrap();
        std::fs::write(wa.path().join("notes/Shopping.md"), "milk\n").unwrap();
        std::fs::write(wb.path().join("notes/Mine.md"), "only here\n").unwrap();
        let read = |w: &tempfile::TempDir, p: &str| std::fs::read_to_string(w.path().join(p)).unwrap_or_default();
        let mem = Arc::new(Mem::default());
        let open_a = || ServerSync::open(da.path(), mem.clone(), Arc::new(H(wa.path().into())));
        let a = open_a();
        assert_eq!(a.keep_in_step("Studio PC").unwrap()["home"]["first"], true);
        assert!(a.keep_in_step("Studio PC").is_err(), "it is on already");
        let code = a.computer_code().unwrap()["code"].as_str().unwrap().to_string();

        let b = ServerSync::open(db.path(), Arc::new(Mem::default()), Arc::new(H(wb.path().into())));
        assert_eq!(b.find_computer(&code).unwrap()["name"], "Studio PC");
        assert!(b.join_computer("AAAA-BBBB-CCCC-DDDD", "Laptop").unwrap_err().contains("No computer"));
        assert_eq!(b.status()["on"], false);
        assert_eq!(b.join_computer(&code, "Laptop").unwrap()["home"]["name"], "Studio PC");
        wait_for("the note to reach the laptop", || read(&wb, "notes/Shopping.md") == "milk\n");
        wait_for("the laptop's own note to reach the first", || read(&wa, "notes/Mine.md") == "only here\n");
        wait_for("the list to show it", || a.status()["home"]["computers"][0]["here"] == true);
        assert_eq!(a.status()["home"]["computers"][0]["name"], "Laptop");
        assert!(a.share_folder("docs/Trip").unwrap_err().contains("Mobius server"));

        // The first computer goes: an edit waits, and is counted. It comes back: the edit goes by itself.
        drop(a);
        // Asked again only after a round that still got through: asked during one, the next starts at once, and "offline"
        // is gone before it is seen. A round takes about eight seconds to find that nobody answers.
        wait_for("the laptop to notice", || {
            let state = b.status()["state"].clone();
            if state == "upToDate" {
                b.sync_now().unwrap();
            }
            state == "offline"
        });
        std::fs::write(wb.path().join("notes/Shopping.md"), "milk\neggs\n").unwrap();
        wait_for("the edit to be counted", || b.status()["home"]["waiting"] == 1);
        let a = open_a();
        // While the first one is away it is looked for every 20 seconds at the slowest, and a look takes up to eight.
        wait_within(60, "the edit to go", || read(&wa, "notes/Shopping.md") == "milk\neggs\n");

        let id = a.status()["home"]["computers"][0]["id"].as_str().unwrap().to_string();
        assert_eq!(a.remove_computer(&id).unwrap()["home"]["computers"], json!([]));
        wait_for("the laptop to be told", || b.status()["home"]["over"] == "removed");
        std::fs::write(wa.path().join("notes/After.md"), "not for the laptop").unwrap();
        std::thread::sleep(Duration::from_secs(3));
        assert_eq!(read(&wb, "notes/After.md"), "");
        b.turn_off().unwrap();

        // Back with a new code, and told when the switch is turned off.
        let code = a.computer_code().unwrap()["code"].as_str().unwrap().to_string();
        b.join_computer(&code, "Laptop").unwrap();
        wait_for("what it missed to come", || read(&wb, "notes/After.md") == "not for the laptop");
        a.turn_off().unwrap();
        assert!(!da.path().join("server-sync-home").exists() && !da.path().join("server-sync").exists(), "the sealed copy goes");
        assert_eq!(read(&wa, "notes/Shopping.md"), "milk\neggs\n", "the files stay");
        wait_for("the laptop to be told", || b.status()["home"]["over"] == "ended");
        // And one that leaves by itself goes from the list.
        b.turn_off().unwrap();
        // Turned on again a moment after it went off: news still comes at once.
        a.keep_in_step("Studio PC").unwrap();
        a.turn_off().unwrap();
        a.keep_in_step("Studio PC").unwrap();
        let code = a.computer_code().unwrap()["code"].as_str().unwrap().to_string();
        b.join_computer(&code, "Laptop").unwrap();
        std::fs::write(wb.path().join("notes/News.md"), "now").unwrap();
        wait_for("news from the laptop", || read(&wa, "notes/News.md") == "now");
        wait_for("the laptop to be here", || a.status()["home"]["computers"][0]["here"] == true);
        b.turn_off().unwrap();
        wait_for("it to go from the list", || a.status()["home"]["computers"] == json!([]));
    }

    /// A workspace of many files goes over in one go: more files than a shared server lets one device send at once.
    #[test]
    fn two_computers_with_many_files_keep_in_step_from_the_first_minute() {
        const FILES: usize = 1500;
        let (da, wa, db, wb) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        for w in [&wa, &wb] {
            std::fs::create_dir_all(w.path().join("notes")).unwrap();
        }
        for n in 0..FILES {
            std::fs::write(wa.path().join(format!("notes/First {n}.md")), format!("from the first, {n}\n")).unwrap();
            std::fs::write(wb.path().join(format!("notes/Second {n}.md")), format!("from the second, {n}\n")).unwrap();
        }
        let refused = Arc::new(Mutex::new(Vec::new()));
        let a = ServerSync::open(da.path(), Arc::new(Mem::default()), Arc::new(Told(wa.path().into(), refused.clone())));
        a.keep_in_step("Desk").unwrap();
        let code = a.computer_code().unwrap()["code"].as_str().unwrap().to_string();
        let b = ServerSync::open(db.path(), Arc::new(Mem::default()), Arc::new(Told(wb.path().into(), refused.clone())));
        b.join_computer(&code, "Desk").unwrap();
        let count = |w: &tempfile::TempDir| std::fs::read_dir(w.path().join("notes")).unwrap().count();
        wait_within(120, "every file to be on both", || count(&wa) == 2 * FILES && count(&wb) == 2 * FILES);
        assert_eq!(*refused.lock().unwrap(), Vec::<String>::new(), "nothing was refused on the way");
        // Two computers of the same name are still two.
        let home = a.status()["home"].clone();
        assert_eq!(home["computers"].as_array().unwrap().len(), 1);
        assert_eq!((&home["me"], &home["computers"][0]["name"], &home["computers"][0]["here"]), (&json!("Desk"), &json!("Desk"), &json!(true)));
    }

    /// Apps keep dates as whole numbers and write a file again when they can't read one. With nothing changed, two
    /// computers must come to rest.
    #[test]
    fn two_computers_with_nothing_to_say_come_to_rest() {
        let (da, wa, db, wb) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        for (w, at) in [(&wa, 1_798_184_255_505u64), (&wb, 1_798_184_261_187)] {
            std::fs::create_dir_all(w.path().join("docs")).unwrap();
            std::fs::write(w.path().join("docs/.created.json"), format!("{{\"Plan.md\":{at}}}")).unwrap();
        }
        let hosts = [&wa, &wb].map(|w| Arc::new(Dates { root: w.path().into(), rounds: Mutex::new(0) }));
        let a = ServerSync::open(da.path(), Arc::new(Mem::default()), hosts[0].clone());
        a.keep_in_step("Desk").unwrap();
        let code = a.computer_code().unwrap()["code"].as_str().unwrap().to_string();
        let b = ServerSync::open(db.path(), Arc::new(Mem::default()), hosts[1].clone());
        b.join_computer(&code, "Laptop").unwrap();
        wait_for("both to have met", || a.status()["home"]["computers"][0]["here"] == true && b.status()["state"] == "upToDate");
        std::thread::sleep(Duration::from_secs(2));
        let rounds = || hosts.iter().map(|h| *h.rounds.lock().unwrap()).sum::<u32>();
        let before = rounds();
        std::thread::sleep(Duration::from_secs(3));
        let more = rounds() - before;
        assert!(more <= 6, "{more} rounds in three seconds with nothing changed");
        let dates = |w: &tempfile::TempDir| serde_json::from_slice::<Value>(&std::fs::read(w.path().join("docs/.created.json")).unwrap()).unwrap();
        assert_eq!(dates(&wa), dates(&wb));
    }

    /// A host that, like Mobius itself, writes its dates again before a round when it can't read one as a whole number.
    struct Dates {
        root: PathBuf,
        rounds: Mutex<u32>,
    }
    impl Host for Dates {
        fn root(&self) -> Res<PathBuf> {
            Ok(self.root.clone())
        }
        fn held(&self, _: &str, _: u64) -> Res<HashSet<String>> {
            Ok(HashSet::new())
        }
        fn checkpoint(&self, _: &str) -> Res<()> {
            Ok(())
        }
        fn changed(&self, _: &Value) {}
        fn brought_in(&self, _: &[String]) {}
        fn before_round(&self, root: &std::path::Path) {
            *self.rounds.lock().unwrap() += 1;
            let file = root.join("docs/.created.json");
            let kept = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok());
            if kept.is_none_or(|v| v["Plan.md"].as_u64().is_none()) {
                std::fs::write(file, format!("{{\"Plan.md\":{}}}", now_ms())).unwrap();
            }
        }
    }

    /// A host that keeps the troubles it is told of.
    struct Told(PathBuf, Arc<Mutex<Vec<String>>>);
    impl Host for Told {
        fn root(&self) -> Res<PathBuf> {
            Ok(self.0.clone())
        }
        fn held(&self, _: &str, _: u64) -> Res<HashSet<String>> {
            Ok(HashSet::new())
        }
        fn checkpoint(&self, _: &str) -> Res<()> {
            Ok(())
        }
        fn changed(&self, s: &Value) {
            if let Some(m) = s["message"].as_str() {
                self.1.lock().unwrap().push(m.to_string());
            }
        }
        fn brought_in(&self, _: &[String]) {}
    }

    /// Nobody asks for a round here and the timed ones are a minute apart: only the save itself can send it.
    #[test]
    fn a_saved_edit_reaches_another_computer_in_about_a_second() {
        let addr = mobius_server::start_in_background("127.0.0.1:0", mobius_server::store::Store::in_memory(1 << 30).unwrap(), Default::default()).unwrap();
        let server = format!("http://{addr}");
        let (da, wa, db, wb) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        for i in 0..50 {
            let dir = wa.path().join(format!("notes/Book {}", i % 5));
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join(format!("{i}.md")), "a note\n").unwrap();
        }
        let a = ServerSync::open(da.path(), Arc::new(Mem::default()), Arc::new(H(wa.path().into())));
        let recovery = a.set_up(&server, None, None).unwrap()["recoveryKey"].as_str().unwrap().to_string();
        let b = ServerSync::open(db.path(), Arc::new(Mem::default()), Arc::new(H(wb.path().into())));
        b.set_up(&server, None, Some(&recovery)).unwrap();
        // The watching and the lines to the server start in the background.
        std::thread::sleep(Duration::from_millis(1500));
        let mut slowest = Duration::ZERO;
        for (n, (from, to)) in [(&wa, &wb), (&wb, &wa), (&wa, &wb)].into_iter().enumerate() {
            // The last in a folder made only now, as a new notebook is.
            let file = if n == 2 { "boards/New/Plan.json".to_string() } else { format!("notes/Book {n}/{n}.md") };
            let word = format!("edit {n}");
            let text = format!("{{\"text\":\"{word}\"}}");
            std::fs::create_dir_all(from.path().join(&file).parent().unwrap()).unwrap();
            let at = std::time::Instant::now();
            std::fs::write(from.path().join(&file), &text).unwrap();
            wait_for(&format!("edit {n} to arrive"), || std::fs::read_to_string(to.path().join(&file)).is_ok_and(|t| t.contains(&word)));
            slowest = slowest.max(at.elapsed());
        }
        eprintln!("the slowest edit took {slowest:?}");
        assert!(slowest < Duration::from_secs(5), "took {slowest:?}");
    }

    /// A host whose Browser keeps bookmarks outside the workspace, carried by browser_sync around each round.
    struct Pages(PathBuf, PathBuf, Mutex<Vec<mobius_store::bookmarks::Bookmark>>);
    impl Host for Pages {
        fn root(&self) -> Res<PathBuf> {
            Ok(self.0.clone())
        }
        fn held(&self, _: &str, _: u64) -> Res<HashSet<String>> {
            Ok(HashSet::new())
        }
        fn checkpoint(&self, _: &str) -> Res<()> {
            Ok(())
        }
        fn changed(&self, _: &Value) {}
        fn brought_in(&self, _: &[String]) {}
        fn before_round(&self, root: &std::path::Path) {
            let device = crate::browser_sync::device_id(&self.1);
            crate::browser_sync::Sync::new(root, &self.1).send(&self.2.lock().unwrap(), None, &device, "Desk", &[("https://open.example/".into(), "Open".into())], 1).unwrap();
        }
        fn after_round(&self, root: &std::path::Path) {
            let mut store = self.2.lock().unwrap();
            *store = crate::browser_sync::Sync::new(root, &self.1).take(&store.clone(), None).unwrap().0;
        }
    }

    #[test]
    fn bookmarks_and_open_tabs_reach_the_other_computer_through_the_server() {
        let addr = mobius_server::start_in_background("127.0.0.1:0", mobius_server::store::Store::in_memory(1 << 30).unwrap(), mobius_server::Config { invite: Some("family".into()), ..Default::default() }).unwrap();
        let server = format!("http://{addr}");
        let (da, wa, db, wb) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let mark = |url: &str| mobius_store::bookmarks::Bookmark { url: url.into(), title: url.into(), added: 1, ..Default::default() };
        let ha = Arc::new(Pages(wa.path().into(), da.path().into(), Mutex::new(vec![mark("https://from-a.example/")])));
        let hb = Arc::new(Pages(wb.path().into(), db.path().into(), Mutex::new(vec![mark("https://from-b.example/")])));
        let a = ServerSync::open(da.path(), Arc::new(Mem::default()), ha.clone());
        let recovery = a.set_up(&server, Some("family"), None).unwrap()["recoveryKey"].as_str().unwrap().to_string();
        let b = ServerSync::open(db.path(), Arc::new(Mem::default()), hb.clone());
        b.set_up(&server, None, Some(&recovery)).unwrap();
        let urls = |h: &Pages| h.2.lock().unwrap().iter().map(|m| m.url.clone()).collect::<Vec<_>>();
        assert_eq!(urls(&hb), ["https://from-a.example/", "https://from-b.example/"], "b keeps its own and gets a's");
        b.sync_now().unwrap();
        a.sync_now().unwrap();
        wait_for("b's bookmark to reach a", || urls(&ha).len() == 2);
        // b sees a's open tabs under a's name, and not its own.
        let seen = crate::browser_sync::Sync::new(wb.path(), db.path()).elsewhere(&crate::browser_sync::device_id(db.path()));
        assert_eq!(seen.len(), 1);
        assert_eq!(seen[0].tabs, [("https://open.example/".to_string(), "Open".to_string())]);
    }

    #[test]
    fn a_wrong_address_keeps_nothing_and_off_forgets_the_key() {
        let data = tempfile::tempdir().unwrap();
        let ws = tempfile::tempdir().unwrap();
        let secrets = Arc::new(Mem::default());
        let s = ServerSync::open(data.path(), secrets.clone(), Arc::new(H(ws.path().into())));
        assert_eq!(s.status()["on"], false);
        assert!(s.set_up("http://sync.example.com", None, None).unwrap_err().contains("https"));
        // Nothing listens on port 9 here.
        let err = s.set_up("http://127.0.0.1:9", Some("x"), None).unwrap_err();
        assert!(err.contains("Could not reach"), "{err}");
        assert_eq!(s.status()["on"], false);
        assert!(secrets.get(SECRET).is_none());
        assert!(!data.path().join("server-sync.json").exists());
        assert!(s.set_up("http://127.0.0.1:9", None, Some("not a key")).unwrap_err().contains("recovery key"));
    }

    #[test]
    fn a_folder_shared_with_someone_on_another_vault_is_edited_by_both_until_they_leave() {
        let addr = mobius_server::start_in_background("127.0.0.1:0", mobius_server::store::Store::in_memory(1 << 30).unwrap(), mobius_server::Config { invite: None, ..Default::default() }).unwrap();
        let server = format!("http://{addr}");
        let (da, wa, db, wb) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        std::fs::create_dir_all(wa.path().join("docs/Trip")).unwrap();
        std::fs::write(wa.path().join("docs/Trip/Plan.md"), "# Trip\n").unwrap();
        let ann_host = Arc::new(Seen(wa.path().into(), Mutex::new(Vec::new())));
        let ann = ServerSync::open(da.path(), Arc::new(Mem::default()), ann_host.clone());
        let ben = ServerSync::open(db.path(), Arc::new(Mem::default()), Arc::new(H(wb.path().into())));
        assert!(ann.share_folder("docs/Trip").unwrap_err().contains("Turn on sync"));
        ann.set_up(&server, None, None).unwrap();
        ben.set_up(&server, None, None).unwrap();

        let id = ann.share_folder("docs/Trip").unwrap()["id"].as_str().unwrap().to_string();
        assert_eq!(ann.share_folder("docs/Trip").unwrap()["id"], id.as_str(), "sharing it again is the same share");
        assert!(ann.share_folder("docs/Trip/Inner").is_err());
        let link = ann.invite(&id, "edit", "Ann", "Ben").unwrap()["link"].as_str().unwrap().to_string();
        assert!(ann.invite(&id, "owner", "Ann", "").is_err());
        // Ben has a Trip of his own: the shared one comes in beside it.
        std::fs::create_dir_all(wb.path().join("docs/Trip")).unwrap();
        let joined = ben.accept(&link, "docs").unwrap();
        assert_eq!((joined["id"].as_str(), joined["folder"].as_str()), (Some(id.as_str()), Some("docs/Trip (2)")));
        wait_for("the folder to reach Ben", || std::fs::read_to_string(wb.path().join("docs/Trip (2)/Plan.md")).is_ok_and(|t| t == "# Trip\n"));
        let shares = ben.shares().unwrap();
        assert_eq!((shares["shares"][0]["role"].as_str(), shares["shares"][0]["from"].as_str()), (Some("edit"), Some("Ann")));
        assert!(ben.invite(&id, "edit", "Ben", "").is_err(), "only the owner invites");

        std::fs::write(wb.path().join("docs/Trip (2)/Plan.md"), "# Trip\n\nBen's idea.\n").unwrap();
        ben.sync_now().unwrap();
        // Ann isn't asked: her computer hears of Ben's change from the folder's server.
        wait_for("Ben's edit to reach Ann", || std::fs::read_to_string(wa.path().join("docs/Trip/Plan.md")).is_ok_and(|t| t.contains("Ben's idea")));
        // Ann sees Ben by the name she gave the link; renaming him stays on her side.
        let members = ann.members(&id).unwrap()["members"].as_array().unwrap().clone();
        assert_eq!((members.len(), members[0]["name"].as_str()), (1, Some("Ben")));
        let ben_id = members[0]["id"].as_str().unwrap().to_string();
        ann.name_member(&id, &ben_id, "Ben B.").unwrap();
        assert_eq!(ann.members(&id).unwrap()["members"][0]["name"], "Ben B.");

        // Each one's edit kept a version: Ann sees Ben by her name for him, Ben sees Ann by hers.
        let plan = "docs/Trip/Plan.md";
        wait_for("Ben's version", || ann.versions(plan).is_ok_and(|v| v["versions"].as_array().is_some_and(|l| l.len() == 2)));
        let vs = ann.versions(plan).unwrap()["versions"].as_array().unwrap().clone();
        assert_eq!((vs[0]["name"].as_str(), vs[0]["by"].as_str(), vs[1]["name"].as_str()), (Some("Ben B."), Some(ben_id.as_str()), Some("You")));
        let bvs = ben.versions("docs/Trip (2)/Plan.md").unwrap()["versions"].as_array().unwrap().clone();
        assert_eq!((bvs[0]["name"].as_str(), bvs[1]["name"].as_str()), (Some("You"), Some("Ann")));
        assert_eq!(ann.version(plan, 1).unwrap()["text"], "# Trip\n");
        assert!(ann.versions("docs/Other.md").unwrap_err().contains("shared folders"));
        let act = ann.activity("docs/Trip", 0).unwrap()["activity"].as_array().unwrap().clone();
        assert_eq!((act.len(), act[0]["path"].as_str(), act[0]["name"].as_str()), (2, Some(plan), Some("Ben B.")));
        // Ann goes back to her first version, and it reaches Ben.
        ann.restore_version(plan, 1).unwrap();
        assert_eq!(std::fs::read_to_string(wa.path().join(plan)).unwrap(), "# Trip\n");
        wait_for("the old version to reach Ben", || std::fs::read_to_string(wb.path().join("docs/Trip (2)/Plan.md")).is_ok_and(|t| t == "# Trip\n"));

        // Ben's cursor reaches Ann, at her path for the file; her own doesn't come back to her.
        assert_eq!(ben.present("docs/Other.md", 0, 0, "Ben", None).unwrap()["shared"], false);
        ann.present("docs/Trip/Plan.md", 1, 1, "Ann", None).unwrap();
        wait_for("Ben's cursor to reach Ann", || {
            let _ = ben.present("docs/Trip (2)/Plan.md", 9, 3, "Ben", Some(r#"{"on":"s1"}"#));
            std::thread::sleep(Duration::from_millis(100));
            ann_host.1.lock().unwrap().iter().any(|p| p["path"] == "docs/Trip/Plan.md" && p["name"] == "Ben" && p["from"] == 3 && p["to"] == 9 && p["place"] == r#"{"on":"s1"}"#)
        });
        assert!(ann_host.1.lock().unwrap().iter().all(|p| p["name"] == "Ben"));

        // Ben leaves: his copy stays and goes into his own vault; Ann keeps sharing to no one.
        ben.leave(&id).unwrap();
        assert!(ben.shares().unwrap()["shares"].as_array().unwrap().is_empty());
        assert!(wb.path().join("docs/Trip (2)/Plan.md").exists());
        assert!(ann.members(&id).unwrap()["members"].as_array().unwrap().is_empty());
        ann.leave(&id).unwrap();
        assert!(ann.shares().unwrap()["shares"].as_array().unwrap().is_empty());
        assert!(wa.path().join("docs/Trip/Plan.md").exists());
    }

    #[test]
    fn a_team_brings_a_persons_files_to_a_new_computer_with_email_and_password() {
        let addr = mobius_server::start_in_background("127.0.0.1:0", mobius_server::store::Store::in_memory(1 << 30).unwrap(), mobius_server::Config { invite: Some("server-code".into()), ..Default::default() }).unwrap();
        let server = format!("http://{addr}");
        let dirs: Vec<tempfile::TempDir> = (0..6).map(|_| tempfile::tempdir().unwrap()).collect();
        let open = |i: usize| ServerSync::open(dirs[i].path(), Arc::new(Mem::default()), Arc::new(H(dirs[i + 1].path().into())));
        let (laptop, desktop, ben) = (open(0), open(2), open(4));
        std::fs::create_dir_all(dirs[1].path().join("notes")).unwrap();
        std::fs::write(dirs[1].path().join("notes/Plan.md"), "Ann's plan\n").unwrap();

        // Ann makes the team on her laptop: sync comes on with it.
        assert!(laptop.make_team(&server, None, "Bevington", "Ann", "ann@example.com", "ann's long password", "Laptop").is_err(), "the server's code");
        let t = laptop.make_team(&server, Some("server-code"), "Bevington", "Ann", "ann@example.com", "ann's long password", "Laptop").unwrap();
        assert_eq!((t["team"]["name"].as_str(), t["team"]["you"]["role"].as_str()), (Some("Bevington"), Some("admin")));
        assert_eq!(laptop.status()["on"], true);
        let link = t["team"]["link"].as_str().unwrap().to_string();

        // Her desktop: the team's address, email and password bring her notes. No recovery key.
        assert!(desktop.sign_in_team(&link, "ann@example.com", "wrong password!!", "Desktop").unwrap_err().contains("don't match"));
        desktop.sign_in_team(&link, "ann@example.com", "ann's long password", "Desktop").unwrap();
        assert_eq!(std::fs::read_to_string(dirs[3].path().join("notes/Plan.md")).unwrap(), "Ann's plan\n");

        // Ben joins from an invitation, with no server code: his own vault is made with his sign-in.
        let invite = laptop.team_invite("member").unwrap()["link"].as_str().unwrap().to_string();
        assert!(ben.join_team(&link, "Ben", "ben@example.com", "ben's long password", "PC").unwrap_err().contains("invitation"));
        ben.join_team(&invite, "Ben", "ben@example.com", "ben's long password", "PC").unwrap();
        assert_eq!(ben.status()["on"], true);
        let people = laptop.team_people().unwrap()["people"].as_array().unwrap().clone();
        assert_eq!(people.len(), 2);
        assert!(ben.team_invite("member").is_err(), "only admins invite");

        // Signing out leaves sync on; the team's admin removes Ben.
        desktop.team_sign_out().unwrap();
        assert!(desktop.team().unwrap()["team"].is_null());
        assert_eq!(desktop.status()["on"], true);
        let ben_id = people.iter().find(|p| p["name"] == "Ben").unwrap()["id"].as_str().unwrap().to_string();
        laptop.team_remove(&ben_id).unwrap();
        assert!(ben.team_people().is_err());
    }

    #[test]
    fn a_folder_shared_with_someone_in_the_team_reaches_both_their_computers_without_a_link() {
        let addr = mobius_server::start_in_background("127.0.0.1:0", mobius_server::store::Store::in_memory(1 << 30).unwrap(), mobius_server::Config { invite: None, ..Default::default() }).unwrap();
        let server = format!("http://{addr}");
        let dirs: Vec<tempfile::TempDir> = (0..6).map(|_| tempfile::tempdir().unwrap()).collect();
        let open = |i: usize| ServerSync::open(dirs[i].path(), Arc::new(Mem::default()), Arc::new(H(dirs[i + 1].path().into())));
        let (ann, ben_pc, ben_laptop) = (open(0), open(2), open(4));
        std::fs::create_dir_all(dirs[1].path().join("sheets/Budget")).unwrap();
        std::fs::write(dirs[1].path().join("sheets/Budget/Costs.csv"), "Item,Cost\nRent,900\n").unwrap();
        let t = ann.make_team(&server, None, "Bevington", "Ann", "ann@example.com", "ann's long password", "Laptop").unwrap();
        let invite = ann.team_invite("member").unwrap()["link"].as_str().unwrap().to_string();
        ben_pc.join_team(&invite, "Ben", "ben@example.com", "ben's long password", "PC").unwrap();
        let people = ann.team_people().unwrap()["people"].as_array().unwrap().clone();
        let ben_id = people.iter().find(|p| p["name"] == "Ben").unwrap()["id"].as_str().unwrap().to_string();
        let ann_id = t["team"]["you"]["id"].as_str().unwrap().to_string();

        // Ann shares her Budget with Ben by name: no link. It lands in his Sheets at his next round.
        let id = ann.share_folder("sheets/Budget").unwrap()["id"].as_str().unwrap().to_string();
        assert!(ann.team_share(&id, &ann_id, "edit").is_err(), "not with yourself");
        assert!(ann.team_share(&id, &ben_id, "owner").is_err());
        let member = ann.team_share(&id, &ben_id, "edit").unwrap()["member"].as_str().unwrap().to_string();
        assert_eq!(ann.members(&id).unwrap()["members"][0]["name"], "Ben", "named for Ann by his name in the team");
        ben_pc.sync_now().unwrap();
        wait_for("the folder to reach Ben", || std::fs::read_to_string(dirs[3].path().join("sheets/Budget/Costs.csv")).is_ok_and(|t| t.contains("Rent,900")));
        let shares = ben_pc.shares().unwrap();
        assert_eq!((shares["shares"][0]["role"].as_str(), shares["shares"][0]["from"].as_str()), (Some("edit"), Some("Ann")));

        // His laptop, signed in later, gets it too: the grant waits for each of his computers.
        ben_laptop.sign_in_team(t["team"]["link"].as_str().unwrap(), "ben@example.com", "ben's long password", "Laptop").unwrap();
        ben_laptop.sync_now().unwrap();
        wait_for("the folder to reach Ben's laptop", || std::fs::read_to_string(dirs[5].path().join("sheets/Budget/Costs.csv")).is_ok_and(|t| t.contains("Rent,900")));
        assert_eq!(ben_laptop.shares().unwrap()["shares"].as_array().unwrap().len(), 1, "once, not twice");

        std::fs::write(dirs[5].path().join("sheets/Budget/Costs.csv"), "Item,Cost\nRent,900\nGym,25\n").unwrap();
        ben_laptop.sync_now().unwrap();
        wait_for("Ben's edit to reach Ann", || std::fs::read_to_string(dirs[1].path().join("sheets/Budget/Costs.csv")).is_ok_and(|t| t.contains("Gym,25")));

        // Ann removes him: the grant goes with his membership, so it doesn't come back.
        ann.remove_member(&id, &member).unwrap();
        ben_pc.leave(&id).unwrap_or_default();
        ben_pc.sync_now().unwrap();
        assert!(ben_pc.shares().unwrap()["shares"].as_array().unwrap().is_empty());
    }

    #[test]
    fn changing_a_folders_key_keeps_everyone_but_the_person_removed() {
        let addr = mobius_server::start_in_background("127.0.0.1:0", mobius_server::store::Store::in_memory(1 << 30).unwrap(), mobius_server::Config { invite: None, ..Default::default() }).unwrap();
        let server = format!("http://{addr}");
        let dirs: Vec<tempfile::TempDir> = (0..6).map(|_| tempfile::tempdir().unwrap()).collect();
        let (wa, wb, wc) = (dirs[1].path(), dirs[3].path(), dirs[5].path());
        std::fs::create_dir_all(wa.join("docs/Trip")).unwrap();
        std::fs::write(wa.join("docs/Trip/Plan.md"), "# Trip\n").unwrap();
        let open = |d: &tempfile::TempDir, w: &std::path::Path| ServerSync::open(d.path(), Arc::new(Mem::default()), Arc::new(H(w.into())));
        let (ann, ben, cy) = (open(&dirs[0], wa), open(&dirs[2], wb), open(&dirs[4], wc));
        for s in [&ann, &ben, &cy] {
            s.set_up(&server, None, None).unwrap();
        }
        let id = ann.share_folder("docs/Trip").unwrap()["id"].as_str().unwrap().to_string();
        for (s, who) in [(&ben, "Ben"), (&cy, "Cy")] {
            let link = ann.invite(&id, "edit", "Ann", who).unwrap()["link"].as_str().unwrap().to_string();
            s.accept(&link, "docs").unwrap();
        }
        let plan = |w: &std::path::Path| std::fs::read_to_string(w.join("docs/Trip/Plan.md")).unwrap_or_default();
        wait_for("the folder to reach Ben and Cy", || plan(wb) == "# Trip\n" && plan(wc) == "# Trip\n");

        // Ann removes Cy and changes the key: Ben follows to the new space with no link; Cy is left out.
        let members = ann.members(&id).unwrap()["members"].as_array().unwrap().clone();
        let cy_id = members.iter().find(|m| m["name"] == "Cy").unwrap()["id"].as_str().unwrap().to_string();
        ann.remove_member(&id, &cy_id).unwrap();
        assert!(ben.change_key(&id).unwrap_err().contains("Only the person who shared"));
        let new_id = ann.change_key(&id).unwrap()["id"].as_str().unwrap().to_string();
        assert_ne!(new_id, id);
        assert_eq!(ann.shares().unwrap()["shares"][0]["id"], new_id.as_str());
        assert_eq!(ann.members(&new_id).unwrap()["members"][0]["name"], "Ben", "Ben came along, with his name");
        wait_for("Ben to follow", || ben.shares().is_ok_and(|s| s["shares"][0]["id"] == new_id.as_str()));
        std::fs::write(wb.join("docs/Trip/Plan.md"), "# Trip\n\nBen, after the change.\n").unwrap();
        ben.sync_now().unwrap();
        wait_for("Ben's edit to reach Ann", || plan(wa).contains("after the change"));
        cy.sync_now().unwrap();
        wait_for("Cy to hear the folder is gone", || cy.shares().is_ok_and(|s| s["shares"][0]["error"].as_str().is_some_and(|e| e.contains("no longer shared"))));
        assert!(!plan(wc).contains("after the change"));
        assert_eq!(cy.shares().unwrap()["shares"][0]["id"], id.as_str(), "Cy never learns the new space");
    }

    #[test]
    fn a_folder_shared_with_a_group_follows_who_is_in_the_group() {
        let addr = mobius_server::start_in_background("127.0.0.1:0", mobius_server::store::Store::in_memory(1 << 30).unwrap(), mobius_server::Config { invite: None, ..Default::default() }).unwrap();
        let server = format!("http://{addr}");
        let dirs: Vec<tempfile::TempDir> = (0..6).map(|_| tempfile::tempdir().unwrap()).collect();
        let open = |i: usize| ServerSync::open(dirs[i].path(), Arc::new(Mem::default()), Arc::new(H(dirs[i + 1].path().into())));
        let (ann, ben, cy) = (open(0), open(2), open(4));
        std::fs::create_dir_all(dirs[1].path().join("docs/Finance")).unwrap();
        std::fs::write(dirs[1].path().join("docs/Finance/Q4.md"), "# Q4\n").unwrap();
        ann.make_team(&server, None, "Team", "Ann", "ann@example.com", "ann's long password", "Laptop").unwrap();
        for (who, s) in [("ben", &ben), ("cy", &cy)] {
            let invite = ann.team_invite("member").unwrap()["link"].as_str().unwrap().to_string();
            s.join_team(&invite, who, &format!("{who}@example.com"), "a long password!", "PC").unwrap();
        }
        let people = ann.team_people().unwrap()["people"].as_array().unwrap().clone();
        let id_of = |n: &str| people.iter().find(|p| p["name"] == n).unwrap()["id"].as_str().unwrap().to_string();
        let group = ann.team_make_group("Finance").unwrap()["id"].as_str().unwrap().to_string();
        assert!(ben.team_make_group("Mine").is_err(), "only admins make groups");
        ann.team_group_set(&group, &id_of("ben"), true).unwrap();

        let id = ann.share_folder("docs/Finance").unwrap()["id"].as_str().unwrap().to_string();
        ann.team_share_group(&id, &group, Some("edit")).unwrap();
        let q4 = |i: usize| std::fs::read_to_string(dirs[i].path().join("docs/Finance/Q4.md")).unwrap_or_default();
        // Rounds run on each computer's own worker: nudge them while waiting.
        let nudge = |all: &[&Arc<ServerSync>]| {
            for s in all {
                let _ = s.sync_now();
            }
            std::thread::sleep(Duration::from_millis(200));
        };
        wait_for("the folder to reach Ben through the group", || {
            nudge(&[&ann, &ben]);
            q4(3) == "# Q4\n"
        });
        assert!(q4(5).is_empty(), "Cy isn't in the group yet");

        // Cy joins the group: Ann's next round brings her in. Ben leaves it: Ann's next round takes him out.
        ann.team_group_set(&group, &id_of("cy"), true).unwrap();
        ann.team_group_set(&group, &id_of("ben"), false).unwrap();
        wait_for("the folder to reach Cy", || {
            nudge(&[&ann, &cy]);
            q4(5) == "# Q4\n"
        });
        wait_for("Ben to be out of the folder", || {
            nudge(&[&ann]);
            ann.members(&id).is_ok_and(|m| m["members"].as_array().is_some_and(|m| m.len() == 1 && m[0]["name"] == "cy"))
        });
        wait_for("Ben to hear he's out", || {
            nudge(&[&ben]);
            ben.shares().is_ok_and(|s| s["shares"][0]["error"].as_str().is_some_and(|e| e.contains("no longer shared")))
        });

        // Unsharing with the group takes everyone in it out.
        ann.team_share_group(&id, &group, None).unwrap();
        wait_for("everyone in the group to be out", || {
            nudge(&[&ann]);
            ann.members(&id).is_ok_and(|m| m["members"].as_array().is_some_and(Vec::is_empty))
        });
    }

    /// A runner's host: it "does" a job by writing a note, and puts it back on a discard.
    struct Runs(PathBuf, Mutex<Vec<String>>, Mutex<Vec<String>>);
    impl Host for Runs {
        fn root(&self) -> Res<PathBuf> {
            Ok(self.0.clone())
        }
        fn held(&self, _: &str, _: u64) -> Res<HashSet<String>> {
            // A runner never holds: anything here would be a bug the round must ignore.
            Ok(HashSet::from(["notes/Done.md".to_string()]))
        }
        fn checkpoint(&self, _: &str) -> Res<()> {
            Ok(())
        }
        fn changed(&self, _: &Value) {}
        fn brought_in(&self, _: &[String]) {}
        fn start_job(&self, id: &str, job: &mobius_sync::job::Job) -> Res<Option<String>> {
            self.1.lock().unwrap().push(id.to_string());
            std::fs::create_dir_all(self.0.join("notes")).unwrap();
            std::fs::write(self.0.join("notes/Done.md"), format!("{}\n", job.ask)).unwrap();
            Ok(Some("before".into()))
        }
        fn undo_job(&self, job: &mobius_sync::job::Job) -> Res<()> {
            assert_eq!(job.checkpoint.as_deref(), Some("before"));
            for p in &job.changed {
                std::fs::remove_file(self.0.join(p)).unwrap();
            }
            self.2.lock().unwrap().push(job.ask.clone());
            Ok(())
        }
    }

    #[test]
    fn a_job_sent_from_one_computer_is_done_once_by_a_runner_and_can_be_discarded() {
        let addr = mobius_server::start_in_background("127.0.0.1:0", mobius_server::store::Store::in_memory(1 << 30).unwrap(), mobius_server::Config { invite: None, ..Default::default() }).unwrap();
        let server = format!("http://{addr}");
        let dirs: Vec<tempfile::TempDir> = (0..6).map(|_| tempfile::tempdir().unwrap()).collect();
        let pc = ServerSync::open(dirs[0].path(), Arc::new(Mem::default()), Arc::new(H(dirs[1].path().into())));
        let recovery = pc.set_up(&server, None, None).unwrap()["recoveryKey"].as_str().unwrap().to_string();
        let hosts: Vec<Arc<Runs>> = [3, 5].iter().map(|&i| Arc::new(Runs(dirs[i].path().into(), Mutex::default(), Mutex::default()))).collect();
        let runners: Vec<Arc<ServerSync>> = [2, 4]
            .iter()
            .zip(&hosts)
            .map(|(&i, h)| {
                let r = ServerSync::open(dirs[i].path(), Arc::new(Mem::default()), h.clone());
                r.set_up(&server, None, Some(&recovery)).unwrap();
                r.run_jobs_here(&format!("{i:032x}"));
                r
            })
            .collect();
        assert!(pc.add_job("  ", None, "PC").is_err());
        let id = pc.add_job("Write the weekly update", Some("notes"), "PC").unwrap()["id"].as_str().unwrap().to_string();
        let state = |s: &ServerSync| s.jobs().unwrap()["jobs"].as_array().unwrap().iter().find(|j| j["id"] == id.as_str()).map(|j| j["state"].as_str().unwrap().to_string());
        let nudge = || {
            for s in runners.iter().chain([&pc]) {
                let _ = s.sync_now();
            }
            std::thread::sleep(Duration::from_millis(200));
        };
        // Both runners see it waiting and may both mark it taken; only the one the merged list names starts it.
        wait_for("a runner to start it", || {
            nudge();
            hosts.iter().any(|h| !h.1.lock().unwrap().is_empty())
        });
        for _ in 0..5 {
            nudge();
        }
        assert_eq!(hosts.iter().map(|h| h.1.lock().unwrap().len()).sum::<usize>(), 1, "started once, by one runner");
        let (n, runner) = if hosts[0].1.lock().unwrap().is_empty() { (5, &runners[1]) } else { (3, &runners[0]) };
        assert_eq!(state(runner).as_deref(), Some("running"));
        runner.finish_job(&id, mobius_sync::job::State::Done, "Written.", vec!["notes/Done.md".into()]).unwrap();
        wait_for("the note and the answer to reach the PC", || {
            nudge();
            state(&pc).as_deref() == Some("done") && std::fs::read_to_string(dirs[1].path().join("notes/Done.md")).is_ok()
        });
        assert!(pc.keep_job("nope").is_err());

        // The person discards it from the PC: the runner puts the file back (here: takes the new note away).
        pc.discard_job(&id).unwrap();
        wait_for("the note to go everywhere", || {
            nudge();
            state(&pc).as_deref() == Some("undone") && !dirs[1].path().join("notes/Done.md").exists() && !dirs[n].path().join("notes/Done.md").exists()
        });
        assert!(pc.discard_job(&id).is_err(), "once");
        assert_eq!(hosts.iter().map(|h| h.2.lock().unwrap().len()).sum::<usize>(), 1);
    }

    /// A host with a calendar: its busy times are one block, named for the account.
    struct Busy(PathBuf);
    impl Host for Busy {
        fn root(&self) -> Res<PathBuf> {
            Ok(self.0.clone())
        }
        fn held(&self, _: &str, _: u64) -> Res<HashSet<String>> {
            Ok(HashSet::new())
        }
        fn checkpoint(&self, _: &str) -> Res<()> {
            Ok(())
        }
        fn changed(&self, _: &Value) {}
        fn brought_in(&self, _: &[String]) {}
        fn busy_times(&self, name: &str, account: &str) -> Option<String> {
            Some(format!("BEGIN:VCALENDAR\r\nX-WR-CALNAME:{name}\r\nX-MOBIUS-ACCOUNT:{account}\r\nBEGIN:VEVENT\r\nUID:busy-0\r\nDTSTART:20261214T090000Z\r\nDTEND:20261214T100000Z\r\nSUMMARY:Busy\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"))
        }
    }

    #[test]
    fn everyone_in_a_team_sees_when_the_others_are_busy_through_one_folder_an_admin_makes() {
        let addr = mobius_server::start_in_background("127.0.0.1:0", mobius_server::store::Store::in_memory(1 << 30).unwrap(), mobius_server::Config { invite: None, ..Default::default() }).unwrap();
        let server = format!("http://{addr}");
        let dirs: Vec<tempfile::TempDir> = (0..4).map(|_| tempfile::tempdir().unwrap()).collect();
        let open = |i: usize| ServerSync::open(dirs[i].path(), Arc::new(Mem::default()), Arc::new(Busy(dirs[i + 1].path().into())));
        let (ann, ben) = (open(0), open(2));
        // Ben joins first and syncs: he isn't an admin, so he makes nothing.
        let t = ann.make_team(&server, None, "Team", "Ann", "ann@example.com", "ann's long password", "Laptop").unwrap();
        let invite = ann.team_invite("member").unwrap()["link"].as_str().unwrap().to_string();
        ben.join_team(&invite, "Ben", "ben@example.com", "ben's long password", "PC").unwrap();
        let ann_id = t["team"]["you"]["id"].as_str().unwrap().to_string();
        let ben_id = ann.team_people().unwrap()["people"].as_array().unwrap().iter().find(|p| p["name"] == "Ben").unwrap()["id"].as_str().unwrap().to_string();
        let has = |i: usize, account: &str| busy_file_of(&dirs[i].path().join(BUSY_FOLDER), account).is_some();
        let nudge = |all: &[&Arc<ServerSync>]| {
            for s in all {
                let _ = s.sync_now();
            }
            std::thread::sleep(Duration::from_millis(200));
        };
        wait_for("each to see the other's busy times", || {
            nudge(&[&ann, &ben]);
            has(1, &ben_id) && has(3, &ann_id)
        });
        assert!(has(1, &ann_id) && has(3, &ben_id), "and their own");
        assert_eq!(std::fs::read_dir(dirs[1].path().join(BUSY_FOLDER)).unwrap().count(), 2, "one file each");
        assert!(std::fs::read_to_string(dirs[3].path().join("calendar/people/Ann.ics")).unwrap().contains("SUMMARY:Busy"));
        let shares = |s: &ServerSync| s.shares().unwrap()["shares"].as_array().unwrap().iter().filter(|x| x["folder"] == BUSY_FOLDER).count();
        assert_eq!((shares(&ann), shares(&ben)), (1, 1), "one team folder, not one per admin round");
    }
}
