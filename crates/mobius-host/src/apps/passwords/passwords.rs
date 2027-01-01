//! Passwords (Apps lead; docs/design/new-apps.md, docs/apps/browse-and-find.md#passwords): vaults in the KeePass
//! `.kdbx` format (KDBX 4), so they open in KeePassXC and other KeePass apps too.
//!
//! A vault is opened with its main password and held open here, in this process, until it is locked: by the person,
//! after a set time without use, or when Mobius quits. The window is given entries without their passwords; a
//! password is read only when the person asks to see it, and copying one goes from here to the clipboard (see the
//! shell's `passwords.copy`) without passing through the window. Mobius (the agent) has no tools here and no grant to
//! these files: it never sees a password, and the vaults are kept outside the workspace.
//!
//! Which vaults there are, and the lock time, are in `passwords.json` in the app's data. New vaults go in
//! `Passwords/` there; a vault made elsewhere (KeePassXC's, say) is added where it is.

use keepass::config::{DatabaseConfig, KdfConfig};
use keepass::db::{EntryId, GroupId, fields};
use keepass::{Database, DatabaseKey};
use serde_json::{Map, Value, json};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant, SystemTime};
use zeroize::Zeroizing;

use crate::apps::passwords::password_import::{MAX_LIST, Row, host_of, read_list};

type Res<T> = Result<T, String>;

const SETTINGS: &str = "passwords.json";
const DEFAULT_LOCK_MINUTES: u64 = 10;
const MAX_FIELD: usize = 64 * 1024;
/// What every refused call says while no vault is open.
pub const LOCKED: &str = "The vault is locked.";

struct Vault {
    index: usize,
    path: PathBuf,
    db: Database,
    password: Zeroizing<String>,
    used: Instant,
    /// The file's time when it was read or last written here: a different one means it changed elsewhere.
    stamp: Option<SystemTime>,
    /// A password list read to be brought in, waiting for the person to say yes; and the last one brought in, which
    /// the person may then delete. Locking forgets both.
    import: Option<Pending>,
    brought: Option<PathBuf>,
    /// The key file's bytes, when the vault needs one as well as its password (KeePass's "key file").
    key_file: Option<Zeroizing<Vec<u8>>>,
    /// A sign-in was used (shown, copied or filled) since the vault was last written: when it was is only kept here.
    uses: bool,
}

/// How long after its last use the vault is written to keep which sign-ins were used, when nothing else wrote it.
const KEEP_USES_AFTER: Duration = Duration::from_secs(120);

/// The largest key file read: KeePass's are under 1 KB; anything can be one, but not a whole film.
const MAX_KEY_FILE: u64 = 1024 * 1024;

/// A vault's key: its password, and its key file when it has one.
fn key_of(password: &str, key_file: Option<&[u8]>) -> DatabaseKey {
    let key = DatabaseKey::new().with_password(password);
    match key_file {
        Some(mut bytes) => key.clone().with_keyfile(&mut bytes).unwrap_or(key),
        None => key,
    }
}

fn read_key_file(path: &Path) -> Res<Zeroizing<Vec<u8>>> {
    let meta = fs::metadata(path).map_err(|_| format!("The key file is not there ({}). Choose it again.", path.display()))?;
    if !meta.is_file() || meta.len() > MAX_KEY_FILE {
        return Err("That cannot be a key file (it is not a file of 1 MB or less).".into());
    }
    fs::read(path).map(Zeroizing::new).map_err(|e| e.to_string())
}

/// A new key file in KeePass's own format (XML 2.0): 32 random bytes as hex, with the first four bytes of their
/// SHA-256 as its check. KeePass, KeePassXC and Strongbox read it.
fn new_key_file() -> Res<Zeroizing<String>> {
    use sha2::Digest;
    let mut key = Zeroizing::new([0u8; 32]);
    getrandom::fill(&mut key[..]).map_err(|e| e.to_string())?;
    let hex: String = key.iter().map(|b| format!("{b:02X}")).collect();
    let hash: String = sha2::Sha256::digest(&key[..])[..4].iter().map(|b| format!("{b:02X}")).collect();
    let groups: Vec<&str> = (0..8).map(|i| &hex[i * 8..i * 8 + 8]).collect();
    Ok(Zeroizing::new(format!(
        "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<KeyFile>\n\t<Meta>\n\t\t<Version>2.0</Version>\n\t</Meta>\n\t<Key>\n\t\t<Data Hash=\"{hash}\">\n\t\t\t{} {} {} {}\n\t\t\t{} {} {} {}\n\t\t</Data>\n\t</Key>\n</KeyFile>\n",
        groups[0], groups[1], groups[2], groups[3], groups[4], groups[5], groups[6], groups[7]
    )))
}

/// A list read from another password manager, before it is brought in.
struct Pending {
    file: PathBuf,
    source: &'static str,
    rows: Vec<Row>,
    /// For each row, whether the vault already has it (the same site, user name and password).
    already: Vec<bool>,
}

/// The workspace folder vaults are kept in to sync (mobius_sync::round::FOLDERS).
pub const SYNCED_FOLDER: &str = "passwords";

pub struct Passwords {
    dir: PathBuf,
    open: Mutex<Option<Vault>>,
    /// The write a vault just locked still has to finish (`put_away`). Nothing opens or moves a vault before it has.
    aside: Mutex<Option<std::thread::JoinHandle<()>>>,
    on_lock: Box<dyn Fn() + Send + Sync>,
}

fn stamp(path: &Path) -> Option<SystemTime> {
    fs::metadata(path).and_then(|m| m.modified()).ok()
}

/// How keys are made from the main password: Argon2id at 64 MiB, as KeePassXC makes new vaults. Builds made for
/// testing use a far cheaper setting, so tests do not take seconds per save; a release build never does.
fn config() -> DatabaseConfig {
    let mut config = DatabaseConfig::default();
    if let KdfConfig::Argon2 { version, .. } = config.kdf_config {
        config.kdf_config = if cfg!(debug_assertions) {
            KdfConfig::Argon2id { iterations: 2, memory: 1024 * 1024, parallelism: 1, version }
        } else {
            KdfConfig::Argon2id { iterations: 10, memory: 64 * 1024 * 1024, parallelism: 2, version }
        };
    }
    config
}

fn clean_name(name: &str) -> Option<String> {
    let name: String = name.trim().chars().filter(|c| !c.is_control() && !r#"\/:*?"<>|"#.contains(*c)).take(80).collect();
    let name = name.trim().trim_matches('.').trim().to_owned();
    (!name.is_empty()).then_some(name)
}

fn entry_id(text: &str) -> Res<EntryId> {
    uuid::Uuid::parse_str(text).map(EntryId::from_uuid).map_err(|_| "that entry is not in the vault".to_owned())
}

fn group_id(text: &str) -> Res<GroupId> {
    uuid::Uuid::parse_str(text).map(GroupId::from_uuid).map_err(|_| "that group is not in the vault".to_owned())
}

fn when(t: Option<chrono::NaiveDateTime>) -> Value {
    t.map_or(Value::Null, |t| json!(t.format("%Y-%m-%dT%H:%M:%SZ").to_string()))
}

impl Passwords {
    /// The vaults kept in `data_dir`. `on_lock` is called when a vault locks by itself after the set time.
    #[must_use]
    pub fn new(data_dir: &Path, on_lock: Box<dyn Fn() + Send + Sync>) -> Arc<Self> {
        let me = Arc::new(Self { dir: data_dir.to_path_buf(), open: Mutex::new(None), aside: Mutex::new(None), on_lock });
        let weak: Weak<Self> = Arc::downgrade(&me);
        std::thread::Builder::new()
            .name("passwords-lock".into())
            .spawn(move || {
                loop {
                    std::thread::sleep(Duration::from_secs(15));
                    let Some(me) = weak.upgrade() else { return };
                    if me.lock_if_idle() {
                        (me.on_lock)();
                    }
                    me.keep_uses(KEEP_USES_AFTER);
                }
            })
            .ok();
        me
    }

    fn settings(&self) -> Value {
        mobius_save::read_json::<Value>(&self.dir.join(SETTINGS)).filter(Value::is_object).unwrap_or_else(|| json!({ "vaults": [], "lockMinutes": DEFAULT_LOCK_MINUTES }))
    }

    fn write_settings(&self, settings: &Value) -> Res<()> {
        fs::create_dir_all(&self.dir).map_err(|e| e.to_string())?;
        mobius_save::whole(self.dir.join(SETTINGS), serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
    }

    fn vault_paths(&self) -> Vec<PathBuf> {
        self.settings()["vaults"].as_array().map(|v| v.iter().filter_map(|v| v["path"].as_str()).map(PathBuf::from).collect()).unwrap_or_default()
    }

    fn lock_after(&self) -> Duration {
        Duration::from_secs(60 * self.settings()["lockMinutes"].as_u64().unwrap_or(DEFAULT_LOCK_MINUTES).clamp(1, 240))
    }

    fn guard(&self) -> std::sync::MutexGuard<'_, Option<Vault>> {
        self.open.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// Locks the open vault when it has not been used for the set time. Whether it locked.
    pub fn lock_if_idle(&self) -> bool {
        let after = self.lock_after();
        let mut open = self.guard();
        if open.as_ref().is_some_and(|v| v.used.elapsed() >= after) {
            self.put_away(open.take());
            return true;
        }
        false
    }

    /// Writes which sign-ins were used into the open vault's file, once it has rested for `after`.
    fn keep_uses(&self, after: Duration) {
        if let Some(v) = self.guard().as_mut().filter(|v| v.uses && v.used.elapsed() >= after) {
            // Not worth a word to the person when it can't be written (a vault on a read-only disk).
            v.uses = false;
            let _ = write_vault(v, false);
        }
    }

    /// A vault that has just been locked. It is already closed to everyone; what is left is to write which sign-ins were
    /// used, aside, so locking never waits for it.
    fn put_away(&self, vault: Option<Vault>) {
        let Some(mut v) = vault.filter(|v| v.uses) else { return };
        let writing = std::thread::Builder::new().name("passwords-uses".into()).spawn(move || {
            let _ = write_vault(&mut v, false);
        });
        *self.aside.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = writing.ok();
    }

    /// Waits for that write, so it never lands on top of a newer one.
    fn settle(&self) {
        let writing = self.aside.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take();
        if let Some(w) = writing {
            let _ = w.join();
        }
    }

    /// Runs `f` on the open vault without counting it as use: for what the window asks by itself. A code on screen is
    /// asked for again every 30 seconds, and must not keep the vault from locking.
    fn glance<T>(&self, f: impl FnOnce(&Vault) -> Res<T>) -> Res<T> {
        let after = self.lock_after();
        let open = self.guard();
        f(open.as_ref().filter(|v| v.used.elapsed() < after).ok_or(LOCKED)?)
    }

    /// Runs `f` on the open vault (and counts as use), or says it is locked.
    fn with<T>(&self, f: impl FnOnce(&mut Vault) -> Res<T>) -> Res<T> {
        let after = self.lock_after();
        let mut open = self.guard();
        if open.as_ref().is_some_and(|v| v.used.elapsed() >= after) {
            self.put_away(open.take());
        }
        let vault = open.as_mut().ok_or(LOCKED)?;
        vault.used = Instant::now();
        // A sync (or KeePassXC) changed the file: its changes come in first, and copies a sync kept beside it.
        let _ = catch_up(vault);
        f(vault)
    }

    /// Where vaults that sync with the person's other computers are kept: the workspace's `passwords` folder, which
    /// their Mobius server carries as it does every app's folder. The vaults are KeePass files, sealed by their own
    /// main password as well as by sync.
    fn synced_folder(&self) -> PathBuf {
        self.dir.join("workspace").join(SYNCED_FOLDER)
    }

    /// Vaults that came from another computer through sync go on the list by themselves.
    fn adopt_synced(&self) {
        let Ok(dir) = fs::read_dir(self.synced_folder()) else { return };
        let mut found: Vec<PathBuf> = dir.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "kdbx") && p.is_file() && copy_of(p).is_none()).collect();
        found.sort();
        let known: Vec<PathBuf> = self.vault_paths().iter().map(|p| fs::canonicalize(p).unwrap_or_else(|_| p.clone())).collect();
        for p in found {
            let real = fs::canonicalize(&p).unwrap_or(p);
            if !known.contains(&real) {
                let _ = self.remember(&real);
            }
        }
    }

    /// Moves a vault into the synced folder, so it reaches the person's other computers (it opens there with the
    /// same main password). It keeps its place on the list; the open vault follows it.
    pub fn sync_vault(&self, index: usize) -> Res<Value> {
        self.settle();
        let from = self.vault_paths().get(index).cloned().ok_or("that vault is not on the list")?;
        let folder = self.synced_folder();
        if from.parent().map(|d| fs::canonicalize(d).ok()) == Some(fs::canonicalize(&folder).ok()) && fs::canonicalize(&folder).is_ok() {
            return Ok(self.vaults());
        }
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        let stem = from.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "Passwords".into());
        let mut to = folder.join(format!("{stem}.kdbx"));
        let mut n = 2;
        while to.exists() {
            to = folder.join(format!("{stem} {n}.kdbx"));
            n += 1;
        }
        if fs::rename(&from, &to).is_err() {
            // Another drive: copied whole and checked, then the old one goes.
            fs::copy(&from, &to).map_err(|e| e.to_string())?;
            if fs::read(&from).map_err(|e| e.to_string())? != fs::read(&to).map_err(|e| e.to_string())? {
                let _ = fs::remove_file(&to);
                return Err("the vault could not be copied whole".into());
            }
            fs::remove_file(&from).map_err(|e| e.to_string())?;
        }
        let mut settings = self.settings();
        if let Some(entry) = settings["vaults"].as_array_mut().and_then(|l| l.get_mut(index)) {
            entry["path"] = json!(to.to_string_lossy().trim_start_matches(r"\\?\").to_owned());
        }
        self.write_settings(&settings)?;
        if let Some(v) = self.guard().as_mut().filter(|v| v.index == index) {
            v.path = to;
            v.stamp = stamp(&v.path);
        }
        Ok(self.vaults())
    }

    /// The vaults, which one is open, and the lock time.
    #[must_use]
    pub fn vaults(&self) -> Value {
        self.adopt_synced();
        let synced = fs::canonicalize(self.synced_folder()).ok();
        let open = self.guard().as_ref().map(|v| v.index);
        let settings = self.settings();
        let list = settings["vaults"].as_array().cloned().unwrap_or_default();
        let vaults: Vec<Value> = self.vault_paths().iter().enumerate().map(|(i, p)| {
            let key = list.get(i).and_then(|v| v["keyFile"].as_str()).map(PathBuf::from);
            json!({
                "name": p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default(),
                "path": p.to_string_lossy(),
                "there": p.is_file(),
                "keyFile": key.as_ref().map(|k| k.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()),
                "keyFileThere": key.as_ref().map(|k| k.is_file()),
                "synced": synced.is_some() && p.parent().and_then(|d| fs::canonicalize(d).ok()) == synced,
            })
        }).collect();
        json!({ "vaults": vaults, "open": open, "lockMinutes": settings["lockMinutes"].as_u64().unwrap_or(DEFAULT_LOCK_MINUTES) })
    }

    pub fn set_lock_minutes(&self, minutes: u64) -> Res<Value> {
        let mut settings = self.settings();
        settings["lockMinutes"] = json!(minutes.clamp(1, 240));
        self.write_settings(&settings)?;
        Ok(self.vaults())
    }

    fn remember(&self, path: &Path) -> Res<usize> {
        let mut settings = self.settings();
        let mut list = settings["vaults"].as_array().cloned().unwrap_or_default();
        let shown = path.to_string_lossy().trim_start_matches(r"\\?\").to_owned();
        if let Some(i) = list.iter().position(|v| v["path"].as_str() == Some(shown.as_str())) {
            return Ok(i);
        }
        list.push(json!({ "path": shown }));
        let i = list.len() - 1;
        settings["vaults"] = Value::Array(list);
        self.write_settings(&settings)?;
        Ok(i)
    }

    /// The key file a vault on the list needs as well as its password (where the person keeps it), or none.
    fn key_file_path(&self, index: usize) -> Option<PathBuf> {
        self.settings()["vaults"].as_array().and_then(|l| l.get(index)).and_then(|v| v["keyFile"].as_str()).map(PathBuf::from)
    }

    /// Says which key file a vault on the list opens with (`None` for its password alone). The file is not read here.
    pub fn set_key_file(&self, index: usize, path: Option<&Path>) -> Res<Value> {
        let mut settings = self.settings();
        let mut list = settings["vaults"].as_array().cloned().unwrap_or_default();
        let entry = list.get_mut(index).ok_or("that vault is not on the list")?;
        match path {
            Some(p) => {
                let real = fs::canonicalize(p).map_err(|_| "that file is not there".to_owned())?;
                read_key_file(&real)?;
                entry["keyFile"] = json!(real.to_string_lossy().trim_start_matches(r"\\?\").to_owned());
            }
            None => {
                if let Some(o) = entry.as_object_mut() {
                    o.remove("keyFile");
                }
            }
        }
        settings["vaults"] = Value::Array(list);
        self.write_settings(&settings)?;
        Ok(self.vaults())
    }

    /// Makes a new vault in the app's `Passwords/` folder, locked with `password` (and a new key file written at
    /// `key_at`, when given: kept apart from the vault, on a USB stick say), and opens it.
    pub fn create(&self, name: &str, password: &str, key_at: Option<&Path>) -> Res<Value> {
        let name = clean_name(name).ok_or("that name cannot be used")?;
        if password.is_empty() {
            return Err("a main password is needed".into());
        }
        let folder = self.dir.join("Passwords");
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        let path = folder.join(format!("{name}.kdbx"));
        if path.exists() {
            return Err("there is a vault by that name".into());
        }
        let key_file = match key_at {
            Some(at) => {
                if at.exists() {
                    return Err("there is a file by that name where the key file was to go".into());
                }
                let text = new_key_file()?;
                mobius_save::whole(at, text.as_bytes()).map_err(|e| format!("the key file could not be written ({e})"))?;
                Some(Zeroizing::new(text.as_bytes().to_vec()))
            }
            None => None,
        };
        let mut db = Database::with_config(config());
        db.meta.database_name = Some(name.clone());
        db.root_mut().name = name;
        let mut vault = Vault { index: 0, path: path.clone(), db, password: Zeroizing::new(password.to_owned()), used: Instant::now(), stamp: None, import: None, brought: None, key_file, uses: false };
        write_vault(&mut vault, true)?;
        vault.index = self.remember(&path)?;
        if let Some(at) = key_at {
            self.set_key_file(vault.index, Some(at))?;
        }
        *self.guard() = Some(vault);
        Ok(self.vaults())
    }

    /// Adds a vault made elsewhere (by KeePassXC, say), where it is. It opens with its own password.
    pub fn add_existing(&self, path: &Path) -> Res<Value> {
        let real = fs::canonicalize(path).map_err(|_| "that file is not there".to_owned())?;
        if !real.is_file() {
            return Err("that is not a file".into());
        }
        let mut head = [0u8; 4];
        use std::io::Read;
        fs::File::open(&real).and_then(|mut f| f.read_exact(&mut head)).map_err(|_| "that is not a KeePass vault".to_owned())?;
        if head != [0x03, 0xd9, 0xa2, 0x9a] {
            return Err("that is not a KeePass vault".into());
        }
        self.remember(&real)?;
        Ok(self.vaults())
    }

    /// Takes a vault off the list (its file stays where it is).
    pub fn forget(&self, index: usize) -> Res<Value> {
        let mut settings = self.settings();
        let mut list = settings["vaults"].as_array().cloned().unwrap_or_default();
        if index >= list.len() {
            return Err("that vault is not on the list".into());
        }
        list.remove(index);
        settings["vaults"] = Value::Array(list);
        self.write_settings(&settings)?;
        let mut open = self.guard();
        match open.as_ref().map(|v| v.index) {
            Some(i) if i == index => *open = None,
            Some(i) if i > index => {
                if let Some(v) = open.as_mut() {
                    v.index -= 1;
                }
            }
            _ => {}
        }
        drop(open);
        Ok(self.vaults())
    }

    /// Opens a vault with its main password.
    pub fn unlock(&self, index: usize, password: &str) -> Res<Value> {
        self.settle();
        let path = self.vault_paths().get(index).cloned().ok_or("that vault is not on the list")?;
        let mut file = fs::File::open(&path).map_err(|_| "the vault's file is not there".to_owned())?;
        let stamp = stamp(&path);
        let key_file = match self.key_file_path(index) {
            Some(k) => Some(read_key_file(&k)?),
            None => None,
        };
        let db = Database::open(&mut file, key_of(password, key_file.as_deref().map(Vec::as_slice))).map_err(|e| {
            let text = e.to_string().to_lowercase();
            if text.contains("key") || text.contains("password") || text.contains("hmac") || text.contains("credentials") {
                if key_file.is_some() { "That password and key file do not open this vault.".to_owned() } else { "That password does not open this vault. If it needs a key file too, choose it.".to_owned() }
            } else {
                format!("The vault could not be opened ({e}).")
            }
        })?;
        let mut vault = Vault { index, path, db, password: Zeroizing::new(password.to_owned()), used: Instant::now(), stamp, import: None, brought: None, key_file, uses: false };
        let _ = take_copies(&mut vault);
        *self.guard() = Some(vault);
        Ok(self.vaults())
    }

    pub fn lock(&self) -> Value {
        let was = self.guard().take();
        self.put_away(was);
        self.vaults()
    }

    /// The open vault's groups and entries, with no password, one-time secret or other protected field.
    pub fn list(&self) -> Res<Value> {
        self.with(|v| {
            let db = &v.db;
            let bin = bin_ids(db);
            let root = db.root().id();
            let groups: Vec<Value> = db.iter_all_groups().filter(|g| !bin.contains(&g.id()) && g.id() != root).map(|g| json!({
                "id": g.id().uuid().to_string(),
                "name": g.name,
                "parent": g.parent().map(|p| p.id()).filter(|p| *p != root).map(|p| p.uuid().to_string()),
            })).collect();
            let entries: Vec<Value> = db.iter_all_entries().filter(|e| !bin.contains(&e.parent().id())).map(|e| {
                let group = e.parent().id();
                let mut row = Map::new();
                row.insert("id".into(), json!(e.id().uuid().to_string()));
                row.insert("group".into(), if group == root { Value::Null } else { json!(group.uuid().to_string()) });
                row.insert("title".into(), json!(e.get_title().unwrap_or_default()));
                row.insert("username".into(), json!(e.get_username().unwrap_or_default()));
                row.insert("url".into(), json!(e.get_url().unwrap_or_default()));
                row.insert("notes".into(), json!(e.get(fields::NOTES).unwrap_or_default()));
                row.insert("tags".into(), json!(e.tags));
                row.insert("hasPassword".into(), json!(e.get_password().is_some_and(|p| !p.is_empty())));
                row.insert("hasOtp".into(), json!(e.get_raw_otp_value().is_some_and(|p| !p.is_empty())));
                row.insert("modified".into(), when(e.times.last_modification));
                // KeePass gives every entry a time of last access when it is made; only a count says it was used.
                row.insert("used".into(), if e.times.usage_count.unwrap_or(0) > 0 { when(e.times.last_access) } else { Value::Null });
                row.insert("expires".into(), if e.times.expires.unwrap_or(false) { when(Some(e.times.expiry)) } else { Value::Null });
                Value::Object(row)
            }).collect();
            Ok(json!({ "name": db.meta.database_name.clone().unwrap_or_else(|| db.root().name.clone()), "groups": groups, "entries": entries }))
        })
    }

    /// One secret field of an entry (`password` or `otpSecret`), for the person to see or for the clipboard.
    pub fn secret(&self, id: &str, field: &str) -> Res<Zeroizing<String>> {
        let id = entry_id(id)?;
        self.with(|v| {
            let e = v.db.entry(id).ok_or("that entry is not in the vault")?;
            let text = match field {
                "password" => e.get_password().unwrap_or_default().to_owned(),
                "notes" => e.get(fields::NOTES).unwrap_or_default().to_owned(),
                "username" => e.get_username().unwrap_or_default().to_owned(),
                "otp" => e.get_otp().map_err(|_| "that entry has no one-time code".to_owned())?.value_now().map_err(|e| e.to_string())?.code,
                // An earlier version's password, by its place in `history` (0 is the newest).
                old if old.starts_with("history:") => {
                    let n: usize = old["history:".len()..].parse().map_err(|_| "which version?".to_owned())?;
                    let versions = e.history.as_ref().map(|h| h.get_entries().as_slice()).unwrap_or_default();
                    versions.get(n).ok_or("that version is not in the entry's history")?.get_password().unwrap_or_default().to_owned()
                }
                _ => return Err("that is not a field that can be read".into()),
            };
            let text = Zeroizing::new(text);
            if !field.starts_with("history:") {
                mark_used(v, id);
            }
            Ok(text)
        })
    }

    /// An entry's earlier versions, newest first, as the vault keeps them (KeePass keeps one on each change): when each
    /// was made, its title, user name and site, and whether its password differs from the version after it. Never a
    /// password; `secret(id, "history:N")` gives one when the person asks.
    pub fn history(&self, id: &str) -> Res<Value> {
        let id = entry_id(id)?;
        self.with(|v| {
            let e = v.db.entry(id).ok_or("that entry is not in the vault")?;
            let versions = e.history.as_ref().map(|h| h.get_entries().as_slice()).unwrap_or_default();
            let rows: Vec<Value> = versions.iter().enumerate().map(|(i, old)| {
                let newer = if i == 0 { e.get_password() } else { versions[i - 1].get_password() };
                json!({
                    "index": i,
                    "modified": when(old.times.last_modification),
                    "title": old.get_title().unwrap_or_default(),
                    "username": old.get_username().unwrap_or_default(),
                    "url": old.get_url().unwrap_or_default(),
                    "hasPassword": old.get_password().is_some_and(|p| !p.is_empty()),
                    "passwordChanged": old.get_password().unwrap_or_default() != newer.unwrap_or_default(),
                })
            }).collect();
            Ok(json!({ "ok": true, "versions": rows }))
        })
    }

    /// An entry's current one-time code and how many seconds it has left.
    pub fn otp(&self, id: &str) -> Res<Value> {
        let id = entry_id(id)?;
        self.glance(|v| {
            let e = v.db.entry(id).ok_or("that entry is not in the vault")?;
            let code = e.get_otp().map_err(|_| "that entry has no one-time code".to_owned())?.value_now().map_err(|e| e.to_string())?;
            Ok(json!({ "code": code.code, "left": code.valid_for.as_secs(), "period": code.period.as_secs() }))
        })
    }

    /// Makes or changes an entry. A field left out stays as it is; `password` and `otp` are only written when given.
    pub fn save_entry(&self, entry: &Value) -> Res<Value> {
        let text = |k: &str| entry.get(k).and_then(Value::as_str);
        for k in ["title", "username", "url", "notes", "password", "otp"] {
            if text(k).is_some_and(|t| t.len() > MAX_FIELD) {
                return Err(format!("the {k} is too long"));
            }
        }
        if let Some(otp) = text("otp").filter(|t| !t.trim().is_empty()) {
            otp_value(otp)?;
        }
        self.with(|v| {
            let id = match text("id") {
                Some(id) => {
                    let id = entry_id(id)?;
                    let mut e = v.db.entry_mut(id).ok_or("that entry is not in the vault")?;
                    e.edit_tracking(|t| fill(t, entry));
                    if let Some(group) = text("group") {
                        let g = group_id(group)?;
                        e.move_to(g).map_err(|_| "that group is not in the vault".to_owned())?;
                    } else if entry.get("group").is_some_and(Value::is_null) {
                        let root = e.database_mut().root().id();
                        e.move_to(root).map_err(|e| e.to_string())?;
                    }
                    id
                }
                None => {
                    let parent = match text("group") {
                        Some(g) => group_id(g)?,
                        None => v.db.root().id(),
                    };
                    let mut group = v.db.group_mut(parent).ok_or("that group is not in the vault")?;
                    let mut e = group.add_entry();
                    e.edit(|t| {
                        t.times.creation = Some(keepass::db::Times::now());
                    });
                    let id = e.id();
                    let mut e = v.db.entry_mut(id).ok_or("the entry could not be made")?;
                    e.edit(|t| fill_plain(t, entry));
                    id
                }
            };
            write_vault(v, false)?;
            Ok(json!({ "ok": true, "id": id.uuid().to_string() }))
        })
    }

    /// Deletes an entry: into the vault's recycle bin, as KeePassXC does (made when there is none), or for good when
    /// it is in the bin already or the vault has its bin turned off. Gives whether it went to the bin.
    pub fn remove(&self, id: &str) -> Res<Value> {
        let id = entry_id(id)?;
        self.with(|v| {
            let parent = v.db.entry(id).ok_or("that entry is not in the vault")?.parent().id();
            let binned = if v.db.meta.recyclebin_enabled == Some(false) || bin_ids(&v.db).contains(&parent) {
                v.db.entry_mut(id).ok_or("that entry is not in the vault")?.remove();
                false
            } else {
                let bin = match v.db.recycle_bin().map(|b| b.id()) {
                    Some(b) => b,
                    None => {
                        let mut root = v.db.root_mut();
                        let mut g = root.add_group();
                        g.name = "Recycle Bin".into();
                        g.enable_searching = Some(false);
                        g.enable_autotype = Some(false);
                        let b = g.id();
                        v.db.meta.recyclebin_uuid = Some(b.uuid());
                        v.db.meta.recyclebin_enabled = Some(true);
                        v.db.meta.recyclebin_changed = Some(keepass::db::Times::now());
                        b
                    }
                };
                v.db.entry_mut(id).ok_or("that entry is not in the vault")?.move_to(bin).map_err(|e| e.to_string())?;
                true
            };
            write_vault(v, false)?;
            Ok(json!({ "ok": true, "binned": binned }))
        })
    }

    /// The entries in the recycle bin, newest change first, with the group each came from.
    pub fn bin(&self) -> Res<Value> {
        self.with(|v| {
            let db = &v.db;
            let ids = bin_ids(db);
            let mut rows: Vec<(Option<chrono::NaiveDateTime>, Value)> = db.iter_all_entries().filter(|e| ids.contains(&e.parent().id())).map(|e| {
                let from = e.previous_parent().filter(|g| !ids.contains(&g.id()) && g.id() != db.root().id()).map(|g| g.name.clone());
                (e.times.last_modification, json!({ "id": e.id().uuid().to_string(), "title": e.get_title().unwrap_or_default(), "username": e.get_username().unwrap_or_default(), "url": e.get_url().unwrap_or_default(), "from": from }))
            }).collect();
            rows.sort_by(|a, b| b.0.cmp(&a.0));
            Ok(json!({ "entries": rows.into_iter().map(|(_, r)| r).collect::<Vec<_>>() }))
        })
    }

    /// Puts an entry from the bin back in the group it came from (the top of the vault when that group is gone).
    pub fn restore(&self, id: &str) -> Res<Value> {
        let id = entry_id(id)?;
        self.with(|v| {
            let ids = bin_ids(&v.db);
            let e = v.db.entry(id).ok_or("that entry is not in the vault")?;
            if !ids.contains(&e.parent().id()) {
                return Err("that entry is not in the recycle bin".into());
            }
            let to = e.previous_parent().map(|g| g.id()).filter(|g| !ids.contains(g)).unwrap_or_else(|| v.db.root().id());
            v.db.entry_mut(id).ok_or("that entry is not in the vault")?.move_to(to).map_err(|e| e.to_string())?;
            write_vault(v, false)?;
            Ok(json!({ "ok": true }))
        })
    }

    /// Deletes everything in the recycle bin for good; the bin itself stays.
    pub fn empty_bin(&self) -> Res<Value> {
        self.with(|v| {
            let Some(bin) = v.db.recycle_bin().map(|b| b.id()) else { return Ok(json!({ "ok": true, "removed": 0 })) };
            let ids = bin_ids(&v.db);
            let entries: Vec<EntryId> = v.db.iter_all_entries().filter(|e| ids.contains(&e.parent().id())).map(|e| e.id()).collect();
            for e in &entries {
                if let Some(e) = v.db.entry_mut(*e) {
                    e.remove();
                }
            }
            let groups: Vec<GroupId> = v.db.group(bin).map(|g| g.group_ids().collect()).unwrap_or_default();
            for g in groups {
                if let Some(g) = v.db.group_mut(g) {
                    let _ = g.remove();
                }
            }
            write_vault(v, false)?;
            Ok(json!({ "ok": true, "removed": entries.len() }))
        })
    }

    /// The security check: for each entry with a password, whether it is weak, how many other entries use the same
    /// one, and (when `breaches` gives a lookup) how often it is in known breaches. Never gives a password out.
    pub fn check(&self, breaches: Option<&mut dyn FnMut(&str) -> Res<String>>) -> Res<Value> {
        let rows: Vec<(String, f64, Zeroizing<String>)> = self.with(|v| {
            let ids = bin_ids(&v.db);
            Ok(v.db.iter_all_entries().filter(|e| !ids.contains(&e.parent().id())).filter_map(|e| {
                let pw = e.get_password().filter(|p| !p.is_empty())?;
                Some((e.id().uuid().to_string(), crate::apps::passwords::password_check::strength_bits(pw), crate::apps::passwords::password_check::sha1_hex(pw)))
            }).collect())
        })?;
        let mut uses: std::collections::HashMap<&str, usize> = std::collections::HashMap::new();
        for (_, _, h) in &rows {
            *uses.entry(h.as_str()).or_default() += 1;
        }
        let found = match breaches {
            Some(fetch) => Some(crate::apps::passwords::password_check::breach_counts(&rows.iter().map(|r| r.2.clone()).collect::<Vec<_>>(), fetch)?),
            None => None,
        };
        let entries: Vec<Value> = rows.iter().map(|(id, bits, h)| json!({
            "id": id,
            "weak": *bits < crate::apps::passwords::password_check::WEAK_BITS,
            "reused": uses.get(h.as_str()).copied().unwrap_or(1) - 1,
            "breached": found.as_ref().map(|f| f.get(h.as_str()).copied().unwrap_or(0)),
        })).collect();
        Ok(json!({ "ok": true, "breaches": found.is_some(), "entries": entries }))
    }

    /// Adds a group (a folder of entries), at the top or inside another.
    pub fn add_group(&self, name: &str, parent: Option<&str>) -> Res<Value> {
        let name = name.trim();
        if name.is_empty() || name.len() > 200 {
            return Err("a group needs a name".into());
        }
        self.with(|v| {
            let parent = match parent {
                Some(p) => group_id(p)?,
                None => v.db.root().id(),
            };
            let mut g = v.db.group_mut(parent).ok_or("that group is not in the vault")?;
            let mut made = g.add_group();
            made.name = name.to_owned();
            let id = made.id();
            write_vault(v, false)?;
            Ok(json!({ "ok": true, "id": id.uuid().to_string() }))
        })
    }

    /// Reads a password list another app exported (`file`, the person's own pick) to bring into the open vault, and
    /// says what is in it: which app made it, and each row's title, user name, site and folder, never a password.
    /// The rows wait here until `import_apply`; a row whose site, user name and password are already in the vault
    /// is marked and left out then.
    pub fn import_read(&self, file: &Path) -> Res<Value> {
        let size = fs::metadata(file).map_err(|_| "that file is not there".to_owned())?.len();
        if size > MAX_LIST {
            return Err("that file is too big to be a password list".into());
        }
        let bytes = Zeroizing::new(fs::read(file).map_err(|e| e.to_string())?);
        let text = Zeroizing::new(String::from_utf8_lossy(&bytes).into_owned());
        let (source, rows) = read_list(&text)?;
        self.with(|v| {
            let mut have: std::collections::HashMap<(String, String), Vec<Zeroizing<String>>> = std::collections::HashMap::new();
            for e in v.db.iter_all_entries() {
                have.entry((host_of(e.get_url().unwrap_or_default()), e.get_username().unwrap_or_default().to_owned())).or_default().push(Zeroizing::new(e.get_password().unwrap_or_default().to_owned()));
            }
            let mut already = Vec::with_capacity(rows.len());
            for r in &rows {
                let known = have.entry((host_of(&r.url), r.username.clone())).or_default();
                let there = known.iter().any(|p| p.as_str() == r.password.as_str());
                if !there {
                    known.push(r.password.clone());
                }
                already.push(there);
            }
            let shown: Vec<Value> = rows.iter().zip(&already).take(500).map(|(r, a)| json!({
                "title": r.title, "username": r.username, "url": r.url, "folder": r.folder,
                "hasPassword": !r.password.is_empty(), "hasOtp": !r.otp.is_empty(), "already": a,
            })).collect();
            let count = rows.len();
            let new = already.iter().filter(|a| !**a).count();
            let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            v.import = Some(Pending { file: file.to_path_buf(), source, rows, already });
            Ok(json!({ "ok": true, "source": source, "file": name, "count": count, "new": new, "rows": shown }))
        })
    }

    /// Brings the waiting list into the open vault, in a new group "From <app>" with a group inside it for each of
    /// the list's folders. Returns how many came in and the new group's id.
    pub fn import_apply(&self) -> Res<Value> {
        self.with(|v| {
            let pending = v.import.take().ok_or("there is no list waiting to come in")?;
            let root = v.db.root().id();
            let top = {
                let mut g = v.db.group_mut(root).ok_or("the vault has no top group")?;
                let mut made = g.add_group();
                made.name = format!("From {}", pending.source.trim_start_matches("a "));
                made.id()
            };
            let mut folders: std::collections::HashMap<String, GroupId> = std::collections::HashMap::new();
            let (mut added, mut codes_left_out) = (0, 0);
            for (row, already) in pending.rows.iter().zip(&pending.already) {
                if *already {
                    continue;
                }
                let parent = if row.folder.is_empty() {
                    top
                } else if let Some(g) = folders.get(&row.folder) {
                    *g
                } else {
                    let mut g = v.db.group_mut(top).ok_or("the new group is gone")?;
                    let mut made = g.add_group();
                    made.name.clone_from(&row.folder);
                    let id = made.id();
                    folders.insert(row.folder.clone(), id);
                    id
                };
                let otp = if row.otp.trim().is_empty() { None } else { otp_value(&row.otp).ok().map(Zeroizing::new) };
                if otp.is_none() && !row.otp.trim().is_empty() {
                    codes_left_out += 1;
                }
                let mut group = v.db.group_mut(parent).ok_or("that group is not in the vault")?;
                let mut e = group.add_entry();
                e.edit(|t| {
                    let now = keepass::db::Times::now();
                    t.times.creation = Some(now);
                    t.times.last_modification = Some(now);
                    t.set_unprotected(fields::TITLE, row.title.chars().take(MAX_FIELD).collect::<String>());
                    t.set_unprotected(fields::USERNAME, row.username.chars().take(MAX_FIELD).collect::<String>());
                    t.set_unprotected(fields::URL, row.url.chars().take(MAX_FIELD).collect::<String>());
                    t.set_unprotected(fields::NOTES, row.notes.chars().take(MAX_FIELD).collect::<String>());
                    t.set_protected(fields::PASSWORD, row.password.chars().take(MAX_FIELD).collect::<String>());
                    if let Some(o) = &otp {
                        t.set_protected(fields::OTP, o.as_str().to_owned());
                    }
                });
                added += 1;
            }
            if let Err(e) = write_vault(v, false) {
                // Nothing was written: take back what was added, so the vault here matches its file.
                if let Some(g) = v.db.group_mut(top) {
                    g.remove();
                }
                return Err(e);
            }
            v.brought = Some(pending.file);
            Ok(json!({ "ok": true, "added": added, "group": top.uuid().to_string(), "codesLeftOut": codes_left_out }))
        })
    }

    /// Forgets a list read but not brought in.
    pub fn import_cancel(&self) -> Value {
        if let Some(v) = self.guard().as_mut() {
            v.import = None;
        }
        json!({ "ok": true })
    }

    /// Deletes the list just brought in: it holds every password in plain text. Only that file, and only once.
    pub fn remove_list(&self) -> Res<Value> {
        self.with(|v| {
            let file = v.brought.take().ok_or("there is no list to delete")?;
            fs::remove_file(&file).map_err(|e| format!("the list could not be deleted ({e})"))?;
            Ok(json!({ "ok": true }))
        })
    }

    /// The open vault's entries for a page at `page_url` (their own site, over https): ids, titles and user names.
    /// Locked, or a page that may not be filled, gives none.
    pub fn for_page(&self, page_url: &str) -> Vec<Value> {
        if !crate::apps::passwords::password_fill::fillable(page_url) {
            return Vec::new();
        }
        let page = host_of(page_url);
        let after = self.lock_after();
        let open = self.guard();
        let Some(v) = open.as_ref().filter(|v| v.used.elapsed() < after) else { return Vec::new() };
        v.db.iter_all_entries()
            .filter(|e| e.get_password().is_some_and(|p| !p.is_empty()) || e.get_username().is_some_and(|u| !u.is_empty()))
            .filter(|e| crate::apps::passwords::password_fill::same_site(&page, &host_of(e.get_url().unwrap_or_default())))
            .take(20)
            .map(|e| json!({ "id": e.id().uuid().to_string(), "title": e.get_title().unwrap_or_default(), "username": e.get_username().unwrap_or_default() }))
            .collect()
    }

    /// The script that fills an entry's user name and password into a page at `page_url`, when it is that entry's site.
    pub fn fill_script_for(&self, id: &str, page_url: &str) -> Res<Zeroizing<String>> {
        if !crate::apps::passwords::password_fill::fillable(page_url) {
            return Err("Passwords only fills pages that are secure (https).".into());
        }
        let page = host_of(page_url);
        let id = entry_id(id)?;
        self.with(|v| {
            let e = v.db.entry(id).ok_or("that entry is not in the vault")?;
            let site = host_of(e.get_url().unwrap_or_default());
            if !crate::apps::passwords::password_fill::same_site(&page, &site) {
                return Err("That entry is for another site.".into());
            }
            let script = crate::apps::passwords::password_fill::fill_script(&page, e.get_username().unwrap_or_default(), e.get_password().unwrap_or_default());
            mark_used(v, id);
            Ok(script)
        })
    }

    /// Shows the open vault's file in the file manager's folder.
    pub fn file_of(&self, index: usize) -> Option<PathBuf> {
        self.vault_paths().get(index).cloned()
    }
}

/// A one-time code's setting as KeePass keeps it: an `otpauth://` address, or a bare base32 secret made into one.
fn otp_value(text: &str) -> Res<String> {
    let text = text.trim();
    let value = if text.starts_with("otpauth://") {
        text.to_owned()
    } else {
        let secret: String = text.chars().filter(|c| !c.is_whitespace() && *c != '-').collect::<String>().to_uppercase();
        format!("otpauth://totp/Mobius?secret={secret}&period=30&digits=6&algorithm=SHA1")
    };
    value.parse::<keepass::db::TOTP>().map_err(|_| "that one-time code setting is not one this vault can use".to_owned())?;
    Ok(value)
}

fn set_fields(set: &mut dyn FnMut(&str, String, bool), entry: &Value) {
    let text = |k: &str| entry.get(k).and_then(Value::as_str);
    for (key, field) in [("title", fields::TITLE), ("username", fields::USERNAME), ("url", fields::URL), ("notes", fields::NOTES)] {
        if let Some(t) = text(key) {
            set(field, t.to_owned(), false);
        }
    }
    if let Some(p) = text("password") {
        set(fields::PASSWORD, p.to_owned(), true);
    }
    if let Some(o) = text("otp") {
        set(fields::OTP, if o.trim().is_empty() { String::new() } else { otp_value(o).unwrap_or_default() }, true);
    }
}

fn tags_of(entry: &Value) -> Option<Vec<String>> {
    entry.get("tags").and_then(Value::as_array).map(|t| t.iter().filter_map(Value::as_str).map(|s| s.trim().to_owned()).filter(|s| !s.is_empty()).take(50).collect())
}

fn fill(t: &mut keepass::db::EntryTrack<'_>, entry: &Value) {
    set_fields(&mut |k, v, protected| if protected { t.set_protected(k, v) } else { t.set_unprotected(k, v) }, entry);
    if let Some(tags) = tags_of(entry) {
        t.tags = tags;
    }
    t.times.last_modification = Some(keepass::db::Times::now());
}

fn fill_plain(t: &mut keepass::db::EntryMut<'_>, entry: &Value) {
    set_fields(&mut |k, v, protected| if protected { t.set_protected(k, v) } else { t.set_unprotected(k, v) }, entry);
    if let Some(tags) = tags_of(entry) {
        t.tags = tags;
    }
    t.times.last_modification = Some(keepass::db::Times::now());
}

/// Writes the vault whole, through a part file beside it. Refuses when the file changed since it was read here
/// (KeePassXC or a sync wrote it), so nothing of theirs is written over.
/// The recycle bin and every group inside it.
fn bin_ids(db: &Database) -> HashSet<GroupId> {
    db.recycle_bin().map(|b| {
        let mut ids = HashSet::new();
        let mut stack = vec![b.id()];
        while let Some(id) = stack.pop() {
            ids.insert(id);
            if let Some(g) = db.group(id) {
                stack.extend(g.group_ids());
            }
        }
        ids
    }).unwrap_or_default()
}

/// Notes that an entry was used now, in KeePass's own fields for it: inside the encrypted vault and nowhere else. It is
/// not a change to the entry, so it makes no earlier version. Shown and copied within a minute count once.
fn mark_used(v: &mut Vault, id: EntryId) {
    let now = keepass::db::Times::now();
    let Some(mut e) = v.db.entry_mut(id) else { return };
    let count = e.times.usage_count.unwrap_or(0);
    if count == 0 || e.times.last_access.is_none_or(|t| (now - t).num_seconds().abs() >= 60) {
        e.times.usage_count = Some(count.saturating_add(1));
    }
    e.times.last_access = Some(now);
    v.uses = true;
}

/// When each of `from`'s entries was last used, where that is later than what `to` has: KeePass's merge leaves it out.
fn carry_uses(to: &mut Database, from: &Database) {
    let uses: Vec<_> = from.iter_all_entries().map(|e| (e.id(), e.times.last_access, e.times.usage_count)).filter(|(_, _, n)| n.unwrap_or(0) > 0).collect();
    for (id, at, count) in uses {
        if let Some(mut e) = to.entry_mut(id) {
            if e.times.usage_count.unwrap_or(0) == 0 || at > e.times.last_access {
                e.times.last_access = at;
            }
            e.times.usage_count = e.times.usage_count.max(count);
        }
    }
}

/// The vault's file as it is on disk, opened with the open vault's key.
fn read_disk(v: &Vault, path: &Path) -> Res<Database> {
    let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
    Database::open(&mut file, key_of(&v.password, v.key_file.as_deref().map(Vec::as_slice))).map_err(|e| e.to_string())
}

/// The file changed elsewhere (another computer through sync, or KeePassXC): its version becomes the open one, with
/// what this one had that it lacks merged in (KeePass's own merge, by entry, newest change winning). True when this
/// one added something, so the merged vault must be written for the others to have it.
fn merged_with_disk(v: &mut Vault) -> Res<bool> {
    let mut theirs = read_disk(v, &v.path)?;
    let log = theirs.merge(&v.db).map_err(|e| format!("the vault's two versions could not be merged ({e})"))?;
    carry_uses(&mut theirs, &v.db);
    v.db = theirs;
    v.stamp = stamp(&v.path);
    Ok(!log.events.is_empty())
}

/// What a sync names the copy it keeps when two computers changed a file at once: `Passwords (2).kdbx`. The number.
fn copy_of(path: &Path) -> Option<u32> {
    let stem = path.file_stem()?.to_str()?;
    let n = stem.strip_suffix(')')?.rsplit_once(" (")?.1;
    n.parse().ok()
}

/// Copies a sync kept beside the vault (`Name (2).kdbx`) that open with the same key are merged in and removed.
fn take_copies(v: &mut Vault) -> Res<bool> {
    let (Some(dir), Some(stem)) = (v.path.parent(), v.path.file_stem().and_then(|s| s.to_str()).map(str::to_owned)) else { return Ok(false) };
    let Ok(read) = fs::read_dir(dir) else { return Ok(false) };
    let copies: Vec<PathBuf> = read.flatten().map(|e| e.path()).filter(|p| {
        p.extension().is_some_and(|x| x == "kdbx") && copy_of(p).is_some() && p.file_stem().and_then(|s| s.to_str()).is_some_and(|s| s.rsplit_once(" (").is_some_and(|(base, _)| base == stem))
    }).collect();
    let mut took = false;
    for copy in copies {
        // A copy that doesn't open with this key is someone else's vault: it stays.
        let Ok(other) = read_disk(v, &copy) else { continue };
        v.db.merge(&other).map_err(|e| format!("a copy of the vault could not be merged ({e})"))?;
        carry_uses(&mut v.db, &other);
        write_vault(v, false)?;
        fs::remove_file(&copy).map_err(|e| e.to_string())?;
        took = true;
    }
    Ok(took)
}

/// Brings the open vault up to date with its file and the copies beside it.
fn catch_up(v: &mut Vault) -> Res<()> {
    // A sync that keeps a copy also changes the file itself, so copies are looked for only then (opening one costs a
    // key derivation).
    if stamp(&v.path) == v.stamp {
        return Ok(());
    }
    if merged_with_disk(v)? {
        write_vault(v, false)?;
    }
    take_copies(v)?;
    Ok(())
}

fn write_vault(v: &mut Vault, new: bool) -> Res<()> {
    if !new && stamp(&v.path) != v.stamp {
        // Written elsewhere since it was read here: theirs and ours are merged, and that is written.
        merged_with_disk(v).map_err(|_| "The vault's file changed elsewhere since it was opened and the two couldn't be merged. Lock it and open it again; nothing was saved.".to_owned())?;
    }
    mobius_save::with(&v.path, |out| {
        v.db.save(out, key_of(&v.password, v.key_file.as_deref().map(Vec::as_slice))).map_err(|e| std::io::Error::other(format!("the vault could not be saved ({e})")))
    })
    .map_err(|e| e.to_string())?;
    v.stamp = stamp(&v.path);
    v.uses = false;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn quiet() -> Box<dyn Fn() + Send + Sync> {
        Box::new(|| {})
    }

    #[test]
    fn a_vault_with_a_key_file_opens_only_with_both() {
        let dir = tempfile::tempdir().unwrap();
        let usb = dir.path().join("usb");
        fs::create_dir_all(&usb).unwrap();
        let key = usb.join("Home.keyx");
        let p = Passwords::new(dir.path(), quiet());
        p.create("Home", "pw", Some(&key)).unwrap();
        let text = fs::read_to_string(&key).unwrap();
        assert!(text.contains("<Version>2.0</Version>") && text.contains("Hash=\""), "{text}");
        p.save_entry(&json!({ "title": "Bank", "username": "ann", "password": "s3cret!" })).unwrap();
        assert_eq!(p.vaults()["vaults"][0]["keyFile"], "Home.keyx");
        p.lock();
        assert!(p.unlock(0, "pw").is_ok());
        p.lock();
        // The password alone does not open it; nor does another key file.
        p.set_key_file(0, None).unwrap();
        assert!(p.unlock(0, "pw").unwrap_err().contains("key file"));
        let other = usb.join("other.key");
        fs::write(&other, "not the key").unwrap();
        p.set_key_file(0, Some(&other)).unwrap();
        assert!(p.unlock(0, "pw").unwrap_err().contains("password and key file"));
        // Its own key file opens it, and KeePass's reader agrees with ours.
        p.set_key_file(0, Some(&key)).unwrap();
        p.unlock(0, "pw").unwrap();
        assert_eq!(p.list().unwrap()["entries"][0]["title"], "Bank");
        let file = dir.path().join("Passwords").join("Home.kdbx");
        assert!(Database::open(&mut fs::File::open(&file).unwrap(), DatabaseKey::new().with_password("pw")).is_err());
        assert!(Database::open(&mut fs::File::open(&file).unwrap(), DatabaseKey::new().with_password("pw").with_keyfile(&mut fs::File::open(&key).unwrap()).unwrap()).is_ok());
        // A key file that has gone (the USB stick out) says so.
        p.lock();
        fs::remove_file(&key).unwrap();
        assert!(p.unlock(0, "pw").unwrap_err().contains("not there"));
        assert_eq!(p.vaults()["vaults"][0]["keyFileThere"], false);
        // Writing a new key file never takes the place of one already there.
        assert!(p.create("Work", "pw", Some(&other)).is_err());
    }

    #[test]
    fn a_vault_is_made_written_and_opened_again_without_listing_secrets() {
        let dir = tempfile::tempdir().unwrap();
        let p = Passwords::new(dir.path(), quiet());
        assert_eq!(p.list().unwrap_err(), LOCKED);
        p.create("Home", "correct horse", None).unwrap();
        let g = p.add_group("Banks", None).unwrap();
        let gid = g["id"].as_str().unwrap().to_owned();
        let made = p.save_entry(&json!({ "title": "Bank", "username": "ann", "password": "s3cret!", "url": "https://bank.example", "group": gid, "otp": "JBSWY3DPEHPK3PXP", "tags": ["money"] })).unwrap();
        let id = made["id"].as_str().unwrap().to_owned();
        let listed = p.list().unwrap();
        let text = listed.to_string();
        assert!(!text.contains("s3cret!") && !text.contains("JBSWY3DPEHPK3PXP"), "{text}");
        assert_eq!(listed["entries"][0]["hasPassword"], true);
        assert_eq!(listed["entries"][0]["hasOtp"], true);
        assert_eq!(listed["entries"][0]["group"], gid);
        assert_eq!(listed["groups"][0]["name"], "Banks");
        assert_eq!(p.secret(&id, "password").unwrap().as_str(), "s3cret!");
        assert_eq!(p.otp(&id).unwrap()["code"].as_str().unwrap().len(), 6);

        // A change keeps the password when none is given, and keeps the old version in the entry's history.
        p.save_entry(&json!({ "id": id, "title": "My bank" })).unwrap();
        assert_eq!(p.secret(&id, "password").unwrap().as_str(), "s3cret!");
        // Its history lists each earlier version without a password, which only `history:N` gives.
        p.save_entry(&json!({ "id": id, "password": "n3w-one" })).unwrap();
        let h = p.history(&id).unwrap();
        assert!(!h.to_string().contains("s3cret!"), "{h}");
        assert_eq!(h["versions"].as_array().unwrap().len(), 2);
        assert_eq!(h["versions"][0]["title"], "My bank");
        assert_eq!(h["versions"][0]["passwordChanged"], true);
        assert_eq!(h["versions"][1]["title"], "Bank");
        assert_eq!(h["versions"][1]["passwordChanged"], false);
        assert_eq!(p.secret(&id, "history:0").unwrap().as_str(), "s3cret!");
        assert!(p.secret(&id, "history:9").is_err());
        p.save_entry(&json!({ "id": id, "password": "s3cret!" })).unwrap();

        p.lock();
        assert!(p.secret(&id, "password").is_err());
        assert_eq!(p.unlock(0, "wrong").unwrap_err(), "That password does not open this vault. If it needs a key file too, choose it.");
        p.unlock(0, "correct horse").unwrap();
        let listed = p.list().unwrap();
        assert_eq!(listed["entries"][0]["title"], "My bank");
        assert_eq!(listed["name"], "Home");
        let file = dir.path().join("Passwords/Home.kdbx");
        let db = Database::open(&mut fs::File::open(&file).unwrap(), DatabaseKey::new().with_password("correct horse")).unwrap();
        let e = db.iter_all_entries().next().unwrap();
        assert_eq!(e.history.as_ref().map(|h| h.get_entries().len()), Some(3));
        assert!(e.get_raw_otp_value().unwrap().starts_with("otpauth://totp/"));

        // Delete goes to the recycle bin first (out of the list), back with Restore, and for good from the bin.
        assert_eq!(p.remove(&id).unwrap()["binned"], true);
        assert_eq!(p.list().unwrap()["entries"].as_array().unwrap().len(), 0);
        let bin = p.bin().unwrap();
        assert_eq!(bin["entries"][0]["title"], "My bank");
        assert_eq!(bin["entries"][0]["from"], "Banks");
        assert!(p.list().unwrap()["groups"].as_array().unwrap().iter().all(|g| g["name"] != "Recycle Bin"));
        p.restore(&id).unwrap();
        assert_eq!(p.list().unwrap()["entries"][0]["group"], gid);
        p.remove(&id).unwrap();
        assert_eq!(p.remove(&id).unwrap()["binned"], false);
        assert_eq!(p.bin().unwrap()["entries"].as_array().unwrap().len(), 0);
        let other = p.save_entry(&json!({ "title": "Old", "password": "x" })).unwrap()["id"].as_str().unwrap().to_owned();
        p.remove(&other).unwrap();
        assert_eq!(p.empty_bin().unwrap()["removed"], 1);
        assert_eq!(p.bin().unwrap()["entries"].as_array().unwrap().len(), 0);
        assert!(p.create("Home", "x", None).is_err());
    }

    #[test]
    fn the_check_finds_weak_reused_and_breached_passwords_without_giving_any_out() {
        let dir = tempfile::tempdir().unwrap();
        let p = Passwords::new(dir.path(), quiet());
        p.create("Home", "correct horse", None).unwrap();
        let id = |v: Value| v["id"].as_str().unwrap().to_owned();
        let a = id(p.save_entry(&json!({ "title": "Shop", "password": "password" })).unwrap());
        let b = id(p.save_entry(&json!({ "title": "Forum", "password": "password" })).unwrap());
        let c = id(p.save_entry(&json!({ "title": "Bank", "password": "q7#Lm2!vRt9z" })).unwrap());
        p.save_entry(&json!({ "title": "Note only" })).unwrap();
        let quick = p.check(None).unwrap();
        let of = |v: &Value, id: &str| v["entries"].as_array().unwrap().iter().find(|e| e["id"] == id).cloned().unwrap();
        assert_eq!(quick["entries"].as_array().unwrap().len(), 3);
        assert_eq!(of(&quick, &a), json!({ "id": a, "weak": true, "reused": 1, "breached": null }));
        assert_eq!(of(&quick, &c)["weak"], false);
        let mut asked = Vec::new();
        let mut fetch = |prefix: &str| -> Res<String> { asked.push(prefix.to_owned()); Ok("1E4C9B93F3F0682250B6CF8331B7EE68FD8:9\n".into()) };
        let full = p.check(Some(&mut fetch)).unwrap();
        assert_eq!(of(&full, &b)["breached"], 9);
        assert_eq!(of(&full, &c)["breached"], 0);
        assert!(!full.to_string().contains("password\"") && !full.to_string().contains("q7#"));
        assert_eq!(asked.len(), 2);
    }

    fn titles(p: &Passwords) -> Vec<String> {
        let mut t: Vec<String> = p.list().unwrap()["entries"].as_array().unwrap().iter().map(|e| e["title"].as_str().unwrap().to_owned()).collect();
        t.sort();
        t
    }

    #[test]
    fn which_sign_ins_were_used_is_kept_in_the_vault_and_nowhere_else() {
        let dir = tempfile::tempdir().unwrap();
        let p = Passwords::new(dir.path(), quiet());
        p.create("Home", "pw", None).unwrap();
        let made = |title: &str| p.save_entry(&json!({ "title": title, "password": "a", "url": "https://bank.example" })).unwrap()["id"].as_str().unwrap().to_owned();
        let (bank, shop) = (made("Bank"), made("Shop"));
        let used = |p: &Passwords, id: &str| p.list().unwrap()["entries"].as_array().unwrap().iter().find(|e| e["id"] == id).unwrap()["used"].clone();
        // Made is not used, and neither is listed, checked or offered to a page.
        p.check(None).unwrap();
        assert_eq!(p.for_page("https://bank.example/").len(), 2);
        assert!(used(&p, &bank).is_null() && used(&p, &shop).is_null());
        p.secret(&bank, "password").unwrap();
        assert!(used(&p, &bank).is_string() && used(&p, &shop).is_null());
        // It is no change to the entry: no earlier version of it is made.
        assert_eq!(p.history(&bank).unwrap()["versions"].as_array().unwrap().len(), 0);
        // Another computer changes the file meanwhile: both that and the use are there afterwards.
        let file = dir.path().join("Passwords/Home.kdbx");
        let other_dir = tempfile::tempdir().unwrap();
        let other = Passwords::new(other_dir.path(), quiet());
        other.add_existing(&file).unwrap();
        other.unlock(0, "pw").unwrap();
        other.save_entry(&json!({ "title": "Forum", "password": "d" })).unwrap();
        assert_eq!(titles(&p), ["Bank", "Forum", "Shop"]);
        assert!(used(&p, &bank).is_string());
        p.keep_uses(Duration::ZERO);
        p.lock();
        p.unlock(0, "pw").unwrap();
        assert!(used(&p, &bank).is_string() && used(&p, &shop).is_null());
        // A code on screen is asked for again and again, which is not use: it doesn't put off locking.
        let coded = p.save_entry(&json!({ "title": "Mail", "otp": "JBSWY3DPEHPK3PXP" })).unwrap()["id"].as_str().unwrap().to_owned();
        let last = p.guard().as_ref().unwrap().used;
        p.otp(&coded).unwrap();
        assert_eq!(p.guard().as_ref().unwrap().used, last);
        assert!(used(&p, &coded).is_null());
        // Filling a page counts. Locked straight after, it is written aside.
        p.fill_script_for(&shop, "https://bank.example/").unwrap();
        p.lock();
        assert_eq!(p.list().unwrap_err(), LOCKED);
        p.unlock(0, "pw").unwrap();
        assert!(used(&p, &shop).is_string());
        // The settings beside the vault say nothing of it.
        assert!(!fs::read_to_string(dir.path().join(SETTINGS)).unwrap().contains(&shop));
    }

    #[test]
    fn a_file_changed_elsewhere_is_merged_with_this_one_not_written_over() {
        let dir = tempfile::tempdir().unwrap();
        let p = Passwords::new(dir.path(), quiet());
        p.create("Work", "pw", None).unwrap();
        p.save_entry(&json!({ "title": "Mail", "password": "a" })).unwrap();
        let file = dir.path().join("Passwords/Work.kdbx");
        // Another program (or computer) opens the same file and saves an entry of its own.
        let other_dir = tempfile::tempdir().unwrap();
        let other = Passwords::new(other_dir.path(), quiet());
        other.add_existing(&file).unwrap();
        other.unlock(0, "pw").unwrap();
        other.save_entry(&json!({ "title": "Bank", "password": "b" })).unwrap();
        // This one saves on top: both entries are kept, here and in the file.
        p.save_entry(&json!({ "title": "Shop", "password": "c" })).unwrap();
        assert_eq!(titles(&p), ["Bank", "Mail", "Shop"]);
        other.lock();
        other.unlock(0, "pw").unwrap();
        assert_eq!(titles(&other), ["Bank", "Mail", "Shop"]);
        // A change elsewhere shows up here without saving anything.
        other.save_entry(&json!({ "title": "Forum", "password": "d" })).unwrap();
        assert_eq!(titles(&p), ["Bank", "Forum", "Mail", "Shop"]);
    }

    #[test]
    fn a_vault_moves_into_sync_and_the_copy_a_sync_kept_is_merged_in_and_removed() {
        let dir = tempfile::tempdir().unwrap();
        let p = Passwords::new(dir.path(), quiet());
        p.create("Home", "pw", None).unwrap();
        p.save_entry(&json!({ "title": "Mail", "password": "a" })).unwrap();
        assert_eq!(p.vaults()["vaults"][0]["synced"], false);
        let v = p.sync_vault(0).unwrap();
        assert_eq!(v["vaults"][0]["synced"], true);
        assert_eq!(v["vaults"].as_array().unwrap().len(), 1);
        let file = dir.path().join("workspace/passwords/Home.kdbx");
        assert!(file.is_file() && !dir.path().join("Passwords/Home.kdbx").exists());
        // The open vault followed it; saving goes to the new place.
        p.save_entry(&json!({ "title": "Bank", "password": "b" })).unwrap();
        assert_eq!(titles(&p), ["Bank", "Mail"]);

        // Two computers saved at once: sync kept the other one's change beside it as "Home (2).kdbx".
        let other_dir = tempfile::tempdir().unwrap();
        let copy = dir.path().join("workspace/passwords/Home (2).kdbx");
        fs::copy(&file, &copy).unwrap();
        let other = Passwords::new(other_dir.path(), quiet());
        other.add_existing(&copy).unwrap();
        other.unlock(0, "pw").unwrap();
        other.save_entry(&json!({ "title": "Shop", "password": "c" })).unwrap();
        other.lock();
        // The copy isn't listed as a vault of its own.
        assert_eq!(p.vaults()["vaults"].as_array().unwrap().len(), 1);
        p.save_entry(&json!({ "title": "Forum", "password": "d" })).unwrap();
        let later = SystemTime::now() + Duration::from_secs(5);
        fs::File::options().write(true).open(&file).unwrap().set_modified(later).unwrap();
        assert_eq!(titles(&p), ["Bank", "Forum", "Mail", "Shop"]);
        assert!(!copy.exists());
        p.lock();
        p.unlock(0, "pw").unwrap();
        assert_eq!(titles(&p), ["Bank", "Forum", "Mail", "Shop"]);
    }

    #[test]
    fn a_vault_that_came_through_sync_goes_on_the_list() {
        let dir = tempfile::tempdir().unwrap();
        let first = Passwords::new(dir.path(), quiet());
        first.create("Home", "pw", None).unwrap();
        first.sync_vault(0).unwrap();
        // The other computer's workspace now has the file; its list picks it up.
        let other_dir = tempfile::tempdir().unwrap();
        let folder = other_dir.path().join("workspace/passwords");
        fs::create_dir_all(&folder).unwrap();
        fs::copy(dir.path().join("workspace/passwords/Home.kdbx"), folder.join("Home.kdbx")).unwrap();
        fs::write(folder.join("Home (2).kdbx"), "a copy").unwrap();
        let other = Passwords::new(other_dir.path(), quiet());
        let v = other.vaults();
        assert_eq!(v["vaults"].as_array().unwrap().len(), 1, "{v}");
        assert_eq!(v["vaults"][0]["synced"], true);
        other.unlock(0, "pw").unwrap();
        assert_eq!(other.vaults()["vaults"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn only_kdbx_files_are_added_and_bad_codes_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let p = Passwords::new(dir.path(), quiet());
        let other = dir.path().join("notes.txt");
        fs::write(&other, "hello").unwrap();
        assert!(p.add_existing(&other).is_err());
        p.create("A", "pw", None).unwrap();
        p.lock();
        let made = dir.path().join("Passwords/A.kdbx");
        assert_eq!(p.add_existing(&made).unwrap()["vaults"].as_array().unwrap().len(), 1);
        p.unlock(0, "pw").unwrap();
        assert!(p.save_entry(&json!({ "title": "x", "otp": "not base32 !!" })).is_err());
        assert!(otp_value("otpauth://totp/x?secret=JBSWY3DPEHPK3PXP").is_ok());
        assert_eq!(clean_name(" ../My:Vault "), Some("MyVault".to_owned()));
        p.forget(0).unwrap();
        assert!(p.list().is_err());
    }

    #[test]
    fn a_list_from_another_app_comes_in_once_without_its_passwords_shown() {
        let dir = tempfile::tempdir().unwrap();
        let p = Passwords::new(dir.path(), quiet());
        p.create("Home", "pw", None).unwrap();
        p.save_entry(&json!({ "title": "Mail", "username": "bob", "password": "same", "url": "https://mail.example" })).unwrap();
        let list = dir.path().join("bitwarden.csv");
        fs::write(&list, "folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\nBanks,1,login,My bank,,,0,https://bank.example,ann,s3cret,JBSWY3DPEHPK3PXP\n,0,login,Mail,,,0,https://www.mail.example/in,bob,same,\n,0,login,Shop,,,0,https://shop.example,ann,p2,bad!code\n").unwrap();
        assert!(p.import_apply().is_err());
        let read = p.import_read(&list).unwrap();
        let text = read.to_string();
        assert!(!text.contains("s3cret") && !text.contains("JBSWY3DPEHPK3PXP"), "{text}");
        assert_eq!((read["source"].as_str(), read["count"].as_u64(), read["new"].as_u64()), (Some("Bitwarden"), Some(3), Some(2)));
        assert_eq!(read["rows"][1]["already"], true);
        let done = p.import_apply().unwrap();
        assert_eq!((done["added"].as_u64(), done["codesLeftOut"].as_u64()), (Some(2), Some(1)));
        let listed = p.list().unwrap();
        let names: Vec<&str> = listed["groups"].as_array().unwrap().iter().filter_map(|g| g["name"].as_str()).collect();
        assert!(names.contains(&"From Bitwarden") && names.contains(&"Banks"), "{names:?}");
        let bank = listed["entries"].as_array().unwrap().iter().find(|e| e["title"] == "My bank").unwrap();
        assert_eq!(bank["hasOtp"], true);
        assert_eq!(p.secret(bank["id"].as_str().unwrap(), "password").unwrap().as_str(), "s3cret");
        // Waiting rows are used once; the list itself can then be deleted, once.
        assert!(p.import_apply().is_err());
        p.remove_list().unwrap();
        assert!(!list.exists());
        assert!(p.remove_list().is_err());
    }

    #[test]
    fn a_page_is_offered_only_its_own_sites_sign_ins() {
        let dir = tempfile::tempdir().unwrap();
        let p = Passwords::new(dir.path(), quiet());
        p.create("Home", "pw", None).unwrap();
        let made = p.save_entry(&json!({ "title": "Bank", "username": "ann", "password": "s3cret", "url": "https://bank.example" })).unwrap();
        let id = made["id"].as_str().unwrap().to_owned();
        p.save_entry(&json!({ "title": "Other", "username": "bo", "password": "x", "url": "https://other.example" })).unwrap();
        let found = p.for_page("https://login.bank.example/in");
        assert_eq!(found.len(), 1);
        assert_eq!(found[0]["username"], "ann");
        assert!(!serde_json::to_string(&found).unwrap().contains("s3cret"));
        assert!(p.for_page("http://bank.example/").is_empty(), "not over plain http");
        assert!(p.for_page("https://bank.example.evil.io/").is_empty());
        assert!(p.fill_script_for(&id, "https://other.example/").is_err());
        assert!(p.fill_script_for(&id, "https://bank.example/login").unwrap().contains("s3cret"));
        p.lock();
        assert!(p.for_page("https://bank.example/").is_empty());
        assert!(p.fill_script_for(&id, "https://bank.example/").is_err());
    }
}
