//! What the server keeps, in one SQLite file: each vault's token hash and its log of sealed blobs. Nothing about the
//! content: the blobs are sealed on the devices, and document ids are random.

use std::path::Path;
use std::sync::{Mutex, PoisonError};

use mobius_sync::remote::{ACTIVITY, Change, KEEP_VERSIONS, Kind, MAX_BLOB, OWNER, PAGE, Version};
use mobius_sync::share::Role;
use rusqlite::{Connection, OptionalExtension, params};
use sha2::{Digest, Sha256};

mod chat;
mod teams;
pub use teams::Who;

/// Why the server said no, and the HTTP status it says it with.
#[derive(Debug, PartialEq, Eq)]
pub enum No {
    BadRequest(String),
    SignIn,
    Invite,
    Taken,
    TooBig(String),
    /// Too many requests from one token: try again in a moment.
    Slow,
    /// Nothing there any more (a used or old pairing code).
    Gone,
    /// Something the vault doesn't have.
    Missing(String),
    /// A read-only member tried to change something.
    ReadOnly,
    /// An email and password that don't match an account.
    Password,
    /// The shared folder moved to a new key: its members ask for where it went.
    Moved,
    /// Only the owner of a shared folder may do that.
    NotOwner,
    Broken(String),
}

impl From<rusqlite::Error> for No {
    fn from(e: rusqlite::Error) -> No {
        No::Broken(e.to_string())
    }
}

type Res<T> = Result<T, No>;

/// The most bytes one page of changes carries (at least one change always goes).
const PAGE_BYTES: usize = 32 * 1024 * 1024;

pub struct Store {
    db: Mutex<Connection>,
    /// The most bytes a vault may hold.
    pub quota: u64,
}

/// How many folders one person may share on a server, and how many people (and invitations waiting) one may have.
const SPACES_PER_VAULT: i64 = 200;
const MEMBERS: i64 = 100;
const INVITES_WAITING: i64 = 50;

pub use mobius_sync::remote::SWEEP_GRACE;
/// How long the server remembers which runner took a job (days).
pub const CLAIM_DAYS: u64 = 30;

pub fn now_secs() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

/// A member's id: the start of their token's hash, enough to tell them apart and nothing to sign in with.
fn member_id(hash: &[u8]) -> String {
    hash.iter().take(8).map(|b| format!("{b:02x}")).collect()
}

fn unhex(s: &str) -> Option<Vec<u8>> {
    if s.len() % 2 != 0 {
        return None;
    }
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(s.get(i..i + 2)?, 16).ok()).collect()
}

fn hash(token: &str) -> Vec<u8> {
    Sha256::digest(token.as_bytes()).to_vec()
}

/// Compares two hashes in time that doesn't depend on where they differ.
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

impl Store {
    pub fn open(path: &Path, quota: u64) -> Res<Store> {
        let db = Connection::open(path)?;
        Store::with(db, quota)
    }

    pub fn in_memory(quota: u64) -> Res<Store> {
        Store::with(Connection::open_in_memory()?, quota)
    }

    fn with(db: Connection, quota: u64) -> Res<Store> {
        db.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             CREATE TABLE IF NOT EXISTS vaults (
                 id TEXT PRIMARY KEY,
                 token_hash BLOB NOT NULL,
                 next_seq INTEGER NOT NULL DEFAULT 1,
                 bytes INTEGER NOT NULL DEFAULT 0
             );
             CREATE TABLE IF NOT EXISTS log (
                 vault TEXT NOT NULL,
                 seq INTEGER NOT NULL,
                 doc TEXT NOT NULL,
                 kind INTEGER NOT NULL,
                 blob BLOB NOT NULL,
                 PRIMARY KEY (vault, seq)
             ) WITHOUT ROWID;
             CREATE INDEX IF NOT EXISTS log_doc ON log (vault, doc, seq);
             CREATE TABLE IF NOT EXISTS pieces (
                 vault TEXT NOT NULL,
                 id TEXT NOT NULL,
                 blob BLOB NOT NULL,
                 PRIMARY KEY (vault, id)
             ) WITHOUT ROWID;
             CREATE TABLE IF NOT EXISTS members (
                 vault TEXT NOT NULL,
                 id TEXT NOT NULL,
                 token_hash BLOB NOT NULL,
                 role TEXT NOT NULL,
                 PRIMARY KEY (vault, id)
             ) WITHOUT ROWID;
             CREATE TABLE IF NOT EXISTS versions (
                 vault TEXT NOT NULL,
                 doc TEXT NOT NULL,
                 n INTEGER NOT NULL,
                 at INTEGER NOT NULL,
                 by TEXT NOT NULL,
                 blob BLOB NOT NULL,
                 PRIMARY KEY (vault, doc, n)
             ) WITHOUT ROWID;
             CREATE INDEX IF NOT EXISTS versions_at ON versions (vault, at);
             CREATE TABLE IF NOT EXISTS claims (
                 vault TEXT NOT NULL,
                 name TEXT NOT NULL,
                 by TEXT NOT NULL,
                 at INTEGER NOT NULL,
                 PRIMARY KEY (vault, name)
             ) WITHOUT ROWID;
             CREATE TABLE IF NOT EXISTS invites (
                 slot TEXT PRIMARY KEY,
                 vault TEXT NOT NULL,
                 blob BLOB NOT NULL,
                 until INTEGER NOT NULL
             ) WITHOUT ROWID;",
        )?;
        db.execute_batch(teams::TABLES)?;
        db.execute_batch(chat::TABLES)?;
        teams::upgrade(&db)?;
        // Shared folders are vaults made by another vault (stage 3); older files have no such column yet.
        let has_parent = db.prepare("SELECT parent FROM vaults LIMIT 0").is_ok();
        if !has_parent {
            db.execute_batch("ALTER TABLE vaults ADD COLUMN parent TEXT")?;
        }
        // When each piece was last sent or asked about, so a sweep leaves alone the ones a device may be about to use.
        // Pieces from before the column count as old.
        // A shared folder whose key was changed: where it went, sealed with its old key, for its members (Change key).
        if db.prepare("SELECT moved FROM vaults LIMIT 0").is_err() {
            db.execute_batch("ALTER TABLE vaults ADD COLUMN moved BLOB")?;
        }
        if db.prepare("SELECT at FROM pieces LIMIT 0").is_err() {
            db.execute_batch("ALTER TABLE pieces ADD COLUMN at INTEGER NOT NULL DEFAULT 0")?;
        }
        Ok(Store { db: Mutex::new(db), quota })
    }

    fn db(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.db.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Makes a vault, or lets a device with the same token join it. Making one needs `invited`.
    pub fn join(&self, vault: &str, token: &str, invited: bool) -> Res<()> {
        let held: Option<Vec<u8>> = self.db().query_row("SELECT token_hash FROM vaults WHERE id = ?1", [vault], |r| r.get(0)).optional()?;
        let db = self.db();
        match held {
            // A shared folder's member joins with their own token.
            Some(_) => {
                drop(db);
                self.signed_in(vault, token).map(|_| ()).map_err(|_| No::Taken)
            }
            None if !invited => Err(No::Invite),
            None => {
                db.execute("INSERT INTO vaults (id, token_hash) VALUES (?1, ?2)", params![vault, hash(token)])?;
                Ok(())
            }
        }
    }

    /// What a token may do in a vault: the vault's own token is its owner's; a shared folder's members have theirs.
    /// A shared folder that moved to a new key answers [`No::Moved`] to its members.
    pub fn signed_in(&self, vault: &str, token: &str) -> Res<Role> {
        let role = self.signed_in_even_moved(vault, token)?;
        let moved: Option<Vec<u8>> = self.db().query_row("SELECT moved FROM vaults WHERE id = ?1", [vault], |r| r.get(0)).optional()?.flatten();
        if moved.is_some() { Err(No::Moved) } else { Ok(role) }
    }

    fn signed_in_even_moved(&self, vault: &str, token: &str) -> Res<Role> {
        let db = self.db();
        let held: Option<Vec<u8>> = db.query_row("SELECT token_hash FROM vaults WHERE id = ?1", [vault], |r| r.get(0)).optional()?;
        // Hash even when there's no vault, so the answer takes the same time.
        let h = hash(token);
        match held {
            Some(t) if same(&t, &h) => Ok(Role::Owner),
            Some(_) => {
                let row: Option<(String, Vec<u8>)> =
                    db.query_row("SELECT role, token_hash FROM members WHERE vault = ?1 AND id = ?2", params![vault, member_id(&h)], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
                match row {
                    Some((role, t)) if same(&t, &h) => Role::from_name(&role).ok_or(No::SignIn),
                    _ => Err(No::SignIn),
                }
            }
            None => Err(No::SignIn),
        }
    }

    /// The same, for a change: a read-only member may not.
    pub fn may_write(&self, vault: &str, token: &str) -> Res<Role> {
        let r = self.signed_in(vault, token)?;
        if r.writes() { Ok(r) } else { Err(No::ReadOnly) }
    }

    /// The same, for what only a shared folder's owner (or a vault's own devices) may do.
    pub fn owns(&self, vault: &str, token: &str) -> Res<()> {
        if self.signed_in(vault, token)? == Role::Owner { Ok(()) } else { Err(No::NotOwner) }
    }

    /// Makes a shared folder's space, for a person whose own vault is on this server (no invite code needed: they
    /// already have one). Making it again with the same owner token is fine.
    pub fn make_space(&self, parent: &str, parent_token: &str, space: &str, owner_token: &str) -> Res<()> {
        self.owns(parent, parent_token)?;
        let db = self.db();
        let parent_of: Option<Option<String>> = db.query_row("SELECT parent FROM vaults WHERE id = ?1", [parent], |r| r.get(0)).optional()?;
        if parent_of.flatten().is_some() {
            return Err(No::BadRequest("A shared folder can't make another.".into()));
        }
        let held: Option<Vec<u8>> = db.query_row("SELECT token_hash FROM vaults WHERE id = ?1", [space], |r| r.get(0)).optional()?;
        match held {
            Some(h) if same(&h, &hash(owner_token)) => return Ok(()),
            Some(_) => return Err(No::Taken),
            None => {}
        }
        let count: i64 = db.query_row("SELECT COUNT(*) FROM vaults WHERE parent = ?1 AND moved IS NULL", [parent], |r| r.get(0))?;
        if count >= SPACES_PER_VAULT {
            return Err(No::TooBig(format!("You share {SPACES_PER_VAULT} folders on this server already.")));
        }
        db.execute("INSERT INTO vaults (id, token_hash, parent) VALUES (?1, ?2, ?3)", params![space, hash(owner_token), parent])?;
        Ok(())
    }

    /// Adds a member by their token's hash (64 hex digits) and leaves their sealed invitation under a slot until
    /// `until` (Unix seconds).
    pub fn invite(&self, space: &str, slot: &str, blob: &[u8], member_hash: &str, role: Role, until: u64) -> Res<String> {
        let h = unhex(member_hash).filter(|h| h.len() == 32).ok_or_else(|| No::BadRequest("Not a token hash.".into()))?;
        if role == Role::Owner {
            return Err(No::BadRequest("A shared folder has one owner.".into()));
        }
        let mut db = self.db();
        let tx = db.transaction()?;
        let is_space: Option<String> = tx.query_row("SELECT parent FROM vaults WHERE id = ?1", [space], |r| r.get(0)).optional()?.flatten();
        if is_space.is_none() {
            return Err(No::BadRequest("Only a shared folder has members.".into()));
        }
        tx.execute("DELETE FROM invites WHERE until < ?1", [now_secs() as i64])?;
        let (members, waiting): (i64, i64) = (
            tx.query_row("SELECT COUNT(*) FROM members WHERE vault = ?1", [space], |r| r.get(0))?,
            tx.query_row("SELECT COUNT(*) FROM invites WHERE vault = ?1", [space], |r| r.get(0))?,
        );
        if members >= MEMBERS || waiting >= INVITES_WAITING {
            return Err(No::TooBig("This folder has as many people (or invitations waiting) as a server allows.".into()));
        }
        let id = member_id(&h);
        tx.execute("INSERT INTO members (vault, id, token_hash, role) VALUES (?1, ?2, ?3, ?4)", params![space, id, h, role.name()])?;
        tx.execute("INSERT INTO invites (slot, vault, blob, until) VALUES (?1, ?2, ?3, ?4)", params![slot, space, blob, until as i64])
            .map_err(|_| No::BadRequest("That invitation slot is taken.".into()))?;
        tx.commit()?;
        Ok(id)
    }

    /// Hands an invitation over once.
    pub fn take_invite(&self, slot: &str) -> Res<Vec<u8>> {
        let db = self.db();
        let row: Option<(Vec<u8>, i64)> = db.query_row("SELECT blob, until FROM invites WHERE slot = ?1", [slot], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
        db.execute("DELETE FROM invites WHERE slot = ?1", [slot])?;
        match row {
            Some((blob, until)) if until as u64 >= now_secs() => Ok(blob),
            _ => Err(No::Missing("That share link was used already, is over a week old, or was stopped: ask for a new one.".into())),
        }
    }

    /// A shared folder's members: id and role.
    pub fn members(&self, space: &str) -> Res<Vec<(String, Role)>> {
        let db = self.db();
        let mut q = db.prepare("SELECT id, role FROM members WHERE vault = ?1 ORDER BY id")?;
        let rows = q.query_map([space], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        Ok(rows.filter_map(Result::ok).filter_map(|(id, r)| Some((id, Role::from_name(&r)?))).collect())
    }

    /// Forgets a member's token: they get nothing new. A grant that carried it goes too.
    pub fn remove_member(&self, space: &str, id: &str) -> Res<()> {
        let db = self.db();
        let n = db.execute("DELETE FROM members WHERE vault = ?1 AND id = ?2", params![space, id])?;
        db.execute("DELETE FROM grants WHERE space = ?1 AND member = ?2", params![space, id])?;
        if n == 0 { Err(No::Missing("That person isn't in this folder.".into())) } else { Ok(()) }
    }

    /// Adds a member by their token's hash with no invitation (the owner shares with someone in a team, whose grant
    /// carries the token).
    pub fn add_member(&self, space: &str, member_hash: &str, role: Role) -> Res<String> {
        let h = unhex(member_hash).filter(|h| h.len() == 32).ok_or_else(|| No::BadRequest("Not a token hash.".into()))?;
        if role == Role::Owner {
            return Err(No::BadRequest("A shared folder has one owner.".into()));
        }
        let mut db = self.db();
        let tx = db.transaction()?;
        let is_space: Option<String> = tx.query_row("SELECT parent FROM vaults WHERE id = ?1", [space], |r| r.get(0)).optional()?.flatten();
        if is_space.is_none() {
            return Err(No::BadRequest("Only a shared folder has members.".into()));
        }
        let members: i64 = tx.query_row("SELECT COUNT(*) FROM members WHERE vault = ?1", [space], |r| r.get(0))?;
        if members >= MEMBERS {
            return Err(No::TooBig("This folder has as many people as a server allows.".into()));
        }
        let id = member_id(&h);
        tx.execute("INSERT INTO members (vault, id, token_hash, role) VALUES (?1, ?2, ?3, ?4)", params![space, id, h, role.name()])?;
        tx.commit()?;
        Ok(id)
    }

    /// A member leaving: forgets their own token.
    pub fn leave(&self, space: &str, token: &str) -> Res<()> {
        self.remove_member(space, &member_id(&hash(token)))
    }

    /// Change key, on the server: the members of `from` (their token hashes and roles) become members of `to` too, so
    /// they keep their tokens. Both must be shared folders made by the same person, `from` signed in by its owner.
    pub fn carry_members(&self, from: &str, to: &str, owner_token: &str) -> Res<u64> {
        self.owns(from, owner_token)?;
        self.owns(to, owner_token)?;
        let mut db = self.db();
        let tx = db.transaction()?;
        let parents: (Option<String>, Option<String>) = (
            tx.query_row("SELECT parent FROM vaults WHERE id = ?1", [from], |r| r.get(0))?,
            tx.query_row("SELECT parent FROM vaults WHERE id = ?1", [to], |r| r.get(0))?,
        );
        if parents.0.is_none() || parents.0 != parents.1 {
            return Err(No::BadRequest("Members move only between one person's shared folders.".into()));
        }
        let n = tx.execute("INSERT OR IGNORE INTO members (vault, id, token_hash, role) SELECT ?2, id, token_hash, role FROM members WHERE vault = ?1", params![from, to])?;
        tx.commit()?;
        Ok(n as u64)
    }

    /// Change key, last step: the old shared folder keeps only where it went (sealed with its old key, for the members
    /// still in it) and loses its files, pieces and versions. Its members' devices then answer [`No::Moved`] and ask.
    pub fn set_moved(&self, space: &str, owner_token: &str, blob: &[u8]) -> Res<()> {
        self.owns(space, owner_token)?;
        if blob.is_empty() || blob.len() > 64 * 1024 {
            return Err(No::BadRequest("Not where a folder went.".into()));
        }
        let mut db = self.db();
        let tx = db.transaction()?;
        let parent: Option<String> = tx.query_row("SELECT parent FROM vaults WHERE id = ?1", [space], |r| r.get(0)).optional()?.flatten();
        if parent.is_none() {
            return Err(No::BadRequest("Only a shared folder can move to a new key.".into()));
        }
        for table in ["log", "pieces", "invites"] {
            tx.execute(&format!("DELETE FROM {table} WHERE vault = ?1"), [space])?;
        }
        if tx.prepare("SELECT 1 FROM versions LIMIT 0").is_ok() {
            tx.execute("DELETE FROM versions WHERE vault = ?1", [space])?;
        }
        // A grant carries the old key: people in a team already have the folder through their own vault's list, and
        // follow it to the new key like everyone else.
        tx.execute("DELETE FROM grants WHERE space = ?1", [space])?;
        tx.execute("UPDATE vaults SET moved = ?2, bytes = 0 WHERE id = ?1", params![space, blob])?;
        tx.commit()?;
        Ok(())
    }

    /// Where a shared folder went, for a member still in it.
    pub fn moved(&self, space: &str, token: &str) -> Res<Vec<u8>> {
        self.signed_in_even_moved(space, token)?;
        self.db().query_row("SELECT moved FROM vaults WHERE id = ?1", [space], |r| r.get::<_, Option<Vec<u8>>>(0))?.ok_or_else(|| No::Missing("That folder didn't move.".into()))
    }

    /// Stops sharing: the space and everything in it go.
    pub fn delete_space(&self, space: &str) -> Res<()> {
        let mut db = self.db();
        let tx = db.transaction()?;
        let parent: Option<String> = tx.query_row("SELECT parent FROM vaults WHERE id = ?1", [space], |r| r.get(0)).optional()?.flatten();
        if parent.is_none() {
            return Err(No::BadRequest("Only a shared folder can be stopped.".into()));
        }
        for table in ["log", "pieces", "members", "invites", "versions", "claims"] {
            tx.execute(&format!("DELETE FROM {table} WHERE vault = ?1"), [space])?;
        }
        tx.execute("DELETE FROM grants WHERE space = ?1", [space])?;
        tx.execute("DELETE FROM vaults WHERE id = ?1", [space])?;
        tx.commit()?;
        Ok(())
    }

    pub fn push(&self, vault: &str, doc: &str, blobs: &[Vec<u8>]) -> Res<Vec<u64>> {
        if blobs.iter().any(|b| b.len() > MAX_BLOB) {
            return Err(No::TooBig(format!("A change is over {} MB.", MAX_BLOB / (1024 * 1024))));
        }
        let mut db = self.db();
        let tx = db.transaction()?;
        let (next, bytes): (i64, i64) = tx.query_row("SELECT next_seq, bytes FROM vaults WHERE id = ?1", [vault], |r| Ok((r.get(0)?, r.get(1)?)))?;
        let (mut next, bytes) = (next as u64, bytes as u64);
        let adding: u64 = blobs.iter().map(|b| b.len() as u64).sum();
        if bytes + adding > self.quota {
            return Err(No::TooBig("This vault is full on this server.".into()));
        }
        let mut seqs = Vec::new();
        for b in blobs {
            tx.execute("INSERT INTO log (vault, seq, doc, kind, blob) VALUES (?1, ?2, ?3, 0, ?4)", params![vault, next as i64, doc, b])?;
            seqs.push(next);
            next += 1;
        }
        tx.execute("UPDATE vaults SET next_seq = ?2, bytes = bytes + ?3 WHERE id = ?1", params![vault, next as i64, adding as i64])?;
        tx.commit()?;
        Ok(seqs)
    }

    /// Replaces a document's changes up to `through` with one snapshot.
    pub fn snapshot(&self, vault: &str, doc: &str, through: u64, blob: &[u8]) -> Res<u64> {
        if blob.len() > MAX_BLOB {
            return Err(No::TooBig(format!("A snapshot is over {} MB.", MAX_BLOB / (1024 * 1024))));
        }
        let mut db = self.db();
        let tx = db.transaction()?;
        let next = tx.query_row("SELECT next_seq FROM vaults WHERE id = ?1", [vault], |r| r.get::<_, i64>(0))? as u64;
        if through >= next {
            return Err(No::BadRequest("That snapshot covers changes the server doesn't have yet.".into()));
        }
        let freed: i64 = tx.query_row(
            "SELECT COALESCE(SUM(LENGTH(blob)), 0) FROM log WHERE vault = ?1 AND doc = ?2 AND seq <= ?3",
            params![vault, doc, through as i64],
            |r| r.get(0),
        )?;
        tx.execute("DELETE FROM log WHERE vault = ?1 AND doc = ?2 AND seq <= ?3", params![vault, doc, through as i64])?;
        tx.execute("INSERT INTO log (vault, seq, doc, kind, blob) VALUES (?1, ?2, ?3, 1, ?4)", params![vault, next as i64, doc, blob])?;
        tx.execute(
            "UPDATE vaults SET next_seq = ?2, bytes = MAX(0, bytes - ?3 + ?4) WHERE id = ?1",
            params![vault, (next + 1) as i64, freed, blob.len() as i64],
        )?;
        tx.commit()?;
        Ok(next)
    }

    /// Keeps a sealed piece of a big file. One the vault already has is left as it is (its id is made from its bytes).
    pub fn put_piece(&self, vault: &str, id: &str, blob: &[u8]) -> Res<()> {
        if blob.len() > MAX_BLOB {
            return Err(No::TooBig(format!("A piece is over {} MB.", MAX_BLOB / (1024 * 1024))));
        }
        let mut db = self.db();
        let tx = db.transaction()?;
        let have: bool = tx.query_row("SELECT 1 FROM pieces WHERE vault = ?1 AND id = ?2", params![vault, id], |_| Ok(true)).optional()?.unwrap_or(false);
        if have {
            tx.execute("UPDATE pieces SET at = ?3 WHERE vault = ?1 AND id = ?2", params![vault, id, now_secs() as i64])?;
            tx.commit()?;
            return Ok(());
        }
        let bytes = tx.query_row("SELECT bytes FROM vaults WHERE id = ?1", [vault], |r| r.get::<_, i64>(0))? as u64;
        if bytes + blob.len() as u64 > self.quota {
            return Err(No::TooBig("This vault is full on this server.".into()));
        }
        tx.execute("INSERT INTO pieces (vault, id, blob, at) VALUES (?1, ?2, ?3, ?4)", params![vault, id, blob, now_secs() as i64])?;
        tx.execute("UPDATE vaults SET bytes = bytes + ?2 WHERE id = ?1", params![vault, blob.len() as i64])?;
        tx.commit()?;
        Ok(())
    }

    /// Which of these pieces the vault holds. Each one held counts as just used, so a sweep in the next
    /// [`SWEEP_GRACE`] leaves it for the device that asked, which is about to list it in a document.
    pub fn have_pieces(&self, vault: &str, ids: &[String], now: u64) -> Res<Vec<String>> {
        let mut db = self.db();
        let tx = db.transaction()?;
        let mut held = Vec::new();
        for id in ids {
            if tx.execute("UPDATE pieces SET at = ?3 WHERE vault = ?1 AND id = ?2", params![vault, id, now as i64])? > 0 {
                held.push(id.clone());
            }
        }
        tx.commit()?;
        Ok(held)
    }

    /// A runner asks to do a job (docs/design/mobius-job-runner.md): the first runner named for it keeps it, and is
    /// answered to everyone who asks. Claims older than [`CLAIM_DAYS`] go.
    pub fn claim(&self, vault: &str, name: &str, by: &str, now: u64) -> Res<String> {
        let mut db = self.db();
        let tx = db.transaction()?;
        tx.execute("DELETE FROM claims WHERE vault = ?1 AND at < ?2", params![vault, now.saturating_sub(CLAIM_DAYS * 86_400) as i64])?;
        tx.execute("INSERT OR IGNORE INTO claims (vault, name, by, at) VALUES (?1, ?2, ?3, ?4)", params![vault, name, by, now as i64])?;
        let who: String = tx.query_row("SELECT by FROM claims WHERE vault = ?1 AND name = ?2", params![vault, name], |r| r.get(0))?;
        tx.commit()?;
        Ok(who)
    }

    /// Removes the vault's pieces no document lists any more: every piece not in `keep` that nobody sent or asked
    /// about for [`SWEEP_GRACE`]. The server can't read the documents, so a device that can says what to keep.
    /// Answers how many went and the bytes freed.
    pub fn sweep_pieces(&self, vault: &str, keep: &[String], now: u64) -> Res<(u64, u64)> {
        let keep: std::collections::HashSet<&str> = keep.iter().map(String::as_str).collect();
        let before = now.saturating_sub(SWEEP_GRACE) as i64;
        let mut db = self.db();
        let tx = db.transaction()?;
        let old: Vec<(String, i64)> = {
            let mut q = tx.prepare("SELECT id, length(blob) FROM pieces WHERE vault = ?1 AND at < ?2")?;
            q.query_map(params![vault, before], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?
        };
        let (mut gone, mut freed) = (0u64, 0i64);
        for (id, len) in old.into_iter().filter(|(id, _)| !keep.contains(id.as_str())) {
            tx.execute("DELETE FROM pieces WHERE vault = ?1 AND id = ?2", params![vault, id])?;
            gone += 1;
            freed += len;
        }
        tx.execute("UPDATE vaults SET bytes = MAX(0, bytes - ?2) WHERE id = ?1", params![vault, freed])?;
        tx.commit()?;
        Ok((gone, freed as u64))
    }

    pub fn piece(&self, vault: &str, id: &str) -> Res<Vec<u8>> {
        self.db().query_row("SELECT blob FROM pieces WHERE vault = ?1 AND id = ?2", params![vault, id], |r| r.get(0)).optional()?.ok_or_else(|| No::Missing("The server doesn't have that piece of a file: the computer that has it hasn't sent it yet.".into()))
    }

    /// Who a token is in a vault, for a version's `by`: `owner`, or the member's id. Call after signing in.
    pub fn who(&self, vault: &str, token: &str) -> Res<String> {
        Ok(if self.signed_in(vault, token)? == Role::Owner { OWNER.to_string() } else { member_id(&hash(token)) })
    }

    /// Keeps a sealed version of a document; answers it. The oldest goes past [`KEEP_VERSIONS`].
    pub fn put_version(&self, vault: &str, doc: &str, by: &str, blob: &[u8], now: u64) -> Res<Version> {
        if blob.len() > MAX_BLOB {
            return Err(No::TooBig(format!("A version is over {} MB.", MAX_BLOB / (1024 * 1024))));
        }
        let mut db = self.db();
        let tx = db.transaction()?;
        let bytes: i64 = tx.query_row("SELECT bytes FROM vaults WHERE id = ?1", [vault], |r| r.get(0))?;
        if bytes as u64 + blob.len() as u64 > self.quota {
            return Err(No::TooBig("This vault is full on this server.".into()));
        }
        let n = tx.query_row("SELECT COALESCE(MAX(n), 0) FROM versions WHERE vault = ?1 AND doc = ?2", params![vault, doc], |r| r.get::<_, i64>(0))? as u64 + 1;
        tx.execute("INSERT INTO versions (vault, doc, n, at, by, blob) VALUES (?1, ?2, ?3, ?4, ?5, ?6)", params![vault, doc, n as i64, now as i64, by, blob])?;
        let mut freed = 0i64;
        if let Some(oldest) = n.checked_sub(KEEP_VERSIONS) {
            freed = tx.query_row(
                "SELECT COALESCE(SUM(LENGTH(blob)), 0) FROM versions WHERE vault = ?1 AND doc = ?2 AND n <= ?3",
                params![vault, doc, oldest as i64],
                |r| r.get(0),
            )?;
            tx.execute("DELETE FROM versions WHERE vault = ?1 AND doc = ?2 AND n <= ?3", params![vault, doc, oldest as i64])?;
        }
        tx.execute("UPDATE vaults SET bytes = MAX(0, bytes + ?2 - ?3) WHERE id = ?1", params![vault, blob.len() as i64, freed])?;
        tx.commit()?;
        Ok(Version { doc: doc.to_string(), n, at: now, by: by.to_string(), bytes: blob.len() as u64 })
    }

    fn version_rows(&self, sql: &str, p: impl rusqlite::Params) -> Res<Vec<Version>> {
        let db = self.db();
        let mut q = db.prepare_cached(sql)?;
        let rows = q.query_map(p, |r| {
            Ok(Version { doc: r.get(0)?, n: r.get::<_, i64>(1)? as u64, at: r.get::<_, i64>(2)? as u64, by: r.get(3)?, bytes: r.get::<_, i64>(4)? as u64 })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    /// A document's kept versions, newest first.
    pub fn versions(&self, vault: &str, doc: &str) -> Res<Vec<Version>> {
        self.version_rows("SELECT doc, n, at, by, LENGTH(blob) FROM versions WHERE vault = ?1 AND doc = ?2 ORDER BY n DESC", params![vault, doc])
    }

    /// The vault's versions taken at or after `since`, newest first.
    pub fn activity(&self, vault: &str, since: u64) -> Res<Vec<Version>> {
        self.version_rows(
            "SELECT doc, n, at, by, LENGTH(blob) FROM versions WHERE vault = ?1 AND at >= ?2 ORDER BY at DESC, n DESC LIMIT ?3",
            params![vault, since as i64, ACTIVITY as i64],
        )
    }

    pub fn version(&self, vault: &str, doc: &str, n: u64) -> Res<Vec<u8>> {
        self.db()
            .query_row("SELECT blob FROM versions WHERE vault = ?1 AND doc = ?2 AND n = ?3", params![vault, doc, n as i64], |r| r.get(0))
            .optional()?
            .ok_or_else(|| No::Missing("The server doesn't have that version any more.".into()))
    }

    pub fn changes(&self, vault: &str, after: u64) -> Res<(Vec<Change>, bool)> {
        let db = self.db();
        let mut q = db.prepare_cached("SELECT seq, doc, kind, blob FROM log WHERE vault = ?1 AND seq > ?2 ORDER BY seq LIMIT ?3")?;
        let rows = q.query_map(params![vault, after as i64, (PAGE + 1) as i64], |r| {
            Ok(Change { seq: r.get::<_, i64>(0)? as u64, doc: r.get(1)?, kind: if r.get::<_, i64>(2)? == 1 { Kind::Snapshot } else { Kind::Update }, blob: r.get(3)? })
        })?;
        let mut out = Vec::new();
        let mut bytes = 0;
        let mut more = false;
        for row in rows {
            let c = row?;
            if out.len() == PAGE || (!out.is_empty() && bytes + c.blob.len() > PAGE_BYTES) {
                more = true;
                break;
            }
            bytes += c.blob.len();
            out.push(c);
        }
        Ok((out, more))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const V: &str = "0123456789abcdef0123456789abcdef";
    const D: &str = "fedcba9876543210fedcba9876543210";

    #[test]
    fn pieces_asked_about_or_sent_lately_survive_a_sweep_and_old_unlisted_ones_go() {
        let s = Store::in_memory(1 << 30).unwrap();
        s.join(V, "t", true).unwrap();
        let (a, b, c) = ("a".repeat(32), "b".repeat(32), "c".repeat(32));
        for id in [&a, &b, &c] {
            s.put_piece(V, id, &[7; 100]).unwrap();
        }
        let now = now_secs();
        let later = now + SWEEP_GRACE + 10;
        // b was asked about just before the sweep (a device about to list it); a is listed; c is neither.
        assert_eq!(s.have_pieces(V, &[b.clone(), D.to_string()], later - 5).unwrap(), vec![b.clone()]);
        assert_eq!(s.sweep_pieces(V, &[a.clone()], later).unwrap(), (1, 100));
        assert!(s.piece(V, &c).is_err());
        assert!(s.piece(V, &a).is_ok() && s.piece(V, &b).is_ok());
        // Nothing removed a week early.
        assert_eq!(s.sweep_pieces(V, &[], now).unwrap(), (0, 0));
        let bytes: i64 = s.db().query_row("SELECT bytes FROM vaults WHERE id = ?1", [V], |r| r.get(0)).unwrap();
        assert_eq!(bytes, 200);
    }

    #[test]
    fn a_document_keeps_its_newest_versions_and_the_vault_counts_their_bytes() {
        let s = Store::in_memory(1 << 30).unwrap();
        s.join(V, "t", true).unwrap();
        assert_eq!(s.who(V, "t").unwrap(), OWNER);
        for i in 0..KEEP_VERSIONS + 3 {
            let v = s.put_version(V, D, OWNER, &[1; 10], 1000 + i).unwrap();
            assert_eq!(v.n, i + 1);
        }
        let vs = s.versions(V, D).unwrap();
        assert_eq!(vs.len() as u64, KEEP_VERSIONS);
        assert_eq!((vs[0].n, vs.last().unwrap().n), (KEEP_VERSIONS + 3, 4), "newest first; the three oldest went");
        assert!(s.version(V, D, 3).is_err() && s.version(V, D, 4).is_ok());
        let bytes: i64 = s.db().query_row("SELECT bytes FROM vaults WHERE id = ?1", [V], |r| r.get(0)).unwrap();
        assert_eq!(bytes as u64, KEEP_VERSIONS * 10);
        // The activity: the newest since a time, at most a page.
        let act = s.activity(V, 1000 + KEEP_VERSIONS).unwrap();
        assert_eq!(act.iter().map(|v| v.n).collect::<Vec<_>>(), vec![KEEP_VERSIONS + 3, KEEP_VERSIONS + 2, KEEP_VERSIONS + 1]);
        assert!(s.activity(V, 0).unwrap().len() <= ACTIVITY);
        // A full vault takes no more.
        let small = Store::in_memory(15).unwrap();
        small.join(V, "t", true).unwrap();
        small.put_version(V, D, OWNER, &[1; 10], 1).unwrap();
        assert!(matches!(small.put_version(V, D, OWNER, &[1; 10], 2), Err(No::TooBig(_))));
    }

    #[test]
    fn a_changed_key_carries_the_members_and_the_old_folder_keeps_only_where_it_went() {
        let s = Store::in_memory(1 << 30).unwrap();
        s.join(V, "me", true).unwrap();
        let (old, new) = ("1".repeat(32), "2".repeat(32));
        s.make_space(V, "me", &old, "own").unwrap();
        s.invite(&old, "slot", b"x", &mobius_sync::key::token_hash("ben"), Role::Edit, now_secs() + 60).unwrap();
        s.push(&old, D, &[vec![1, 2, 3]]).unwrap();
        s.make_space(V, "me", &new, "own").unwrap();
        assert_eq!(s.carry_members(&old, &new, "ben"), Err(No::NotOwner));
        assert_eq!(s.carry_members(&old, &new, "own").unwrap(), 1);
        assert_eq!(s.signed_in(&new, "ben"), Ok(Role::Edit));
        assert_eq!(s.set_moved(&old, "ben", b"note"), Err(No::NotOwner));
        s.set_moved(&old, "own", b"note").unwrap();
        // Members are told it moved, and where (sealed); its changes are gone; a stranger hears nothing.
        assert_eq!(s.signed_in(&old, "ben"), Err(No::Moved));
        assert_eq!(s.moved(&old, "ben").unwrap(), b"note");
        assert_eq!(s.moved(&old, "cy"), Err(No::SignIn));
        assert!(s.db().query_row("SELECT COUNT(*) FROM log WHERE vault = ?1", [&old], |r| r.get::<_, i64>(0)).unwrap() == 0);
        assert_eq!(s.moved(&new, "ben"), Err(No::Missing("That folder didn't move.".into())));
    }

    #[test]
    fn a_vault_is_made_with_an_invite_and_joined_with_its_token() {
        let s = Store::in_memory(1 << 30).unwrap();
        assert_eq!(s.join(V, "t", false), Err(No::Invite));
        s.join(V, "t", true).unwrap();
        s.join(V, "t", false).unwrap();
        assert_eq!(s.join(V, "other", true), Err(No::Taken));
        assert_eq!(s.signed_in(V, "t"), Ok(Role::Owner));
        assert_eq!(s.signed_in(V, "x"), Err(No::SignIn));
        assert_eq!(s.signed_in("ffffffffffffffffffffffffffffffff", "t"), Err(No::SignIn));
    }

    #[test]
    fn a_shared_folder_has_an_owner_editors_and_readers() {
        const S: &str = "11111111111111111111111111111111";
        let s = Store::in_memory(1 << 30).unwrap();
        s.join(V, "mine", true).unwrap();
        assert_eq!(s.make_space(V, "wrong", S, "owner"), Err(No::SignIn));
        s.make_space(V, "mine", S, "owner").unwrap();
        s.make_space(V, "mine", S, "owner").unwrap();
        assert_eq!(s.make_space(V, "mine", S, "other"), Err(No::Taken));
        assert!(s.make_space(S, "owner", D, "x").is_err(), "a space makes no spaces");
        let (edit_h, read_h) = (mobius_sync::key::token_hash("editor"), mobius_sync::key::token_hash("reader"));
        let until = now_secs() + 60;
        let e = s.invite(S, D, b"sealed", &edit_h, Role::Edit, until).unwrap();
        s.invite(S, V, b"sealed2", &read_h, Role::Read, until).unwrap();
        assert!(s.invite(V, "2".repeat(32).as_str(), b"x", &read_h, Role::Read, until).is_err(), "a person's own vault has no members");
        assert_eq!(s.take_invite(D).unwrap(), b"sealed");
        assert!(matches!(s.take_invite(D), Err(No::Missing(_))));
        assert_eq!(s.signed_in(S, "owner"), Ok(Role::Owner));
        assert_eq!(s.signed_in(S, "editor"), Ok(Role::Edit));
        assert_eq!(s.may_write(S, "reader"), Err(No::ReadOnly));
        assert_eq!(s.owns(S, "editor"), Err(No::NotOwner));
        assert_eq!(s.signed_in(S, "mine"), Err(No::SignIn));
        assert_eq!(s.members(S).unwrap().len(), 2);
        s.remove_member(S, &e).unwrap();
        assert_eq!(s.signed_in(S, "editor"), Err(No::SignIn));
        s.leave(S, "reader").unwrap();
        assert!(s.members(S).unwrap().is_empty());
        s.push(S, D, &[vec![1]]).unwrap();
        s.delete_space(S).unwrap();
        assert_eq!(s.signed_in(S, "owner"), Err(No::SignIn));
        assert!(s.changes(S, 0).unwrap().0.is_empty());
        assert!(s.delete_space(V).is_err());
    }

    #[test]
    fn seqs_count_across_the_vault_and_a_snapshot_replaces_what_it_covers() {
        let s = Store::in_memory(1 << 30).unwrap();
        s.join(V, "t", true).unwrap();
        assert_eq!(s.push(V, D, &[vec![1], vec![2]]).unwrap(), vec![1, 2]);
        assert_eq!(s.push(V, V, &[vec![3]]).unwrap(), vec![3]);
        assert_eq!(s.push(V, D, &[vec![4]]).unwrap(), vec![4]);
        assert_eq!(s.snapshot(V, D, 2, &[9, 9]).unwrap(), 5);
        let (all, more) = s.changes(V, 0).unwrap();
        assert!(!more);
        assert_eq!(all.iter().map(|c| c.seq).collect::<Vec<_>>(), vec![3, 4, 5]);
        assert_eq!(all[2].kind, Kind::Snapshot);
        assert!(s.snapshot(V, D, 99, &[1]).is_err());
        let (after, _) = s.changes(V, 4).unwrap();
        assert_eq!(after.len(), 1);
    }

    #[test]
    fn pages_hold_at_most_a_page_and_a_full_vault_says_so() {
        let s = Store::in_memory(2000).unwrap();
        s.join(V, "t", true).unwrap();
        for _ in 0..(PAGE + 10) {
            s.push(V, D, &[vec![0]]).unwrap();
        }
        let (page, more) = s.changes(V, 0).unwrap();
        assert_eq!((page.len(), more), (PAGE, true));
        let (rest, more) = s.changes(V, page.last().unwrap().seq).unwrap();
        assert_eq!((rest.len(), more), (10, false));
        assert!(matches!(s.push(V, D, &[vec![0; 2000]]), Err(No::TooBig(_))));
    }
}
