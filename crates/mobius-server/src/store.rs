//! What the server keeps, in one SQLite file: each vault's token hash and its log of sealed blobs. Nothing about the
//! content: the blobs are sealed on the devices, and document ids are random.

use std::path::Path;
use std::sync::{Mutex, PoisonError};

use mobius_sync::remote::{Change, Kind, MAX_BLOB, PAGE};
use rusqlite::{Connection, OptionalExtension, params};
use sha2::{Digest, Sha256};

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
             ) WITHOUT ROWID;",
        )?;
        Ok(Store { db: Mutex::new(db), quota })
    }

    fn db(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.db.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Makes a vault, or lets a device with the same token join it. Making one needs `invited`.
    pub fn join(&self, vault: &str, token: &str, invited: bool) -> Res<()> {
        let db = self.db();
        let held: Option<Vec<u8>> = db.query_row("SELECT token_hash FROM vaults WHERE id = ?1", [vault], |r| r.get(0)).optional()?;
        match held {
            Some(h) if same(&h, &hash(token)) => Ok(()),
            Some(_) => Err(No::Taken),
            None if !invited => Err(No::Invite),
            None => {
                db.execute("INSERT INTO vaults (id, token_hash) VALUES (?1, ?2)", params![vault, hash(token)])?;
                Ok(())
            }
        }
    }

    /// Whether a token is the vault's own.
    pub fn signed_in(&self, vault: &str, token: &str) -> Res<()> {
        let held: Option<Vec<u8>> = self.db().query_row("SELECT token_hash FROM vaults WHERE id = ?1", [vault], |r| r.get(0)).optional()?;
        // Hash even when there's no vault, so the answer takes the same time.
        let h = hash(token);
        match held {
            Some(t) if same(&t, &h) => Ok(()),
            _ => Err(No::SignIn),
        }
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
            return Ok(());
        }
        let bytes = tx.query_row("SELECT bytes FROM vaults WHERE id = ?1", [vault], |r| r.get::<_, i64>(0))? as u64;
        if bytes + blob.len() as u64 > self.quota {
            return Err(No::TooBig("This vault is full on this server.".into()));
        }
        tx.execute("INSERT INTO pieces (vault, id, blob) VALUES (?1, ?2, ?3)", params![vault, id, blob])?;
        tx.execute("UPDATE vaults SET bytes = bytes + ?2 WHERE id = ?1", params![vault, blob.len() as i64])?;
        tx.commit()?;
        Ok(())
    }

    pub fn piece(&self, vault: &str, id: &str) -> Res<Vec<u8>> {
        self.db().query_row("SELECT blob FROM pieces WHERE vault = ?1 AND id = ?2", params![vault, id], |r| r.get(0)).optional()?.ok_or_else(|| No::Missing("The server doesn't have that piece of a file: the computer that has it hasn't sent it yet.".into()))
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
    fn a_vault_is_made_with_an_invite_and_joined_with_its_token() {
        let s = Store::in_memory(1 << 30).unwrap();
        assert_eq!(s.join(V, "t", false), Err(No::Invite));
        s.join(V, "t", true).unwrap();
        s.join(V, "t", false).unwrap();
        assert_eq!(s.join(V, "other", true), Err(No::Taken));
        assert!(s.signed_in(V, "t").is_ok());
        assert_eq!(s.signed_in(V, "x"), Err(No::SignIn));
        assert_eq!(s.signed_in("ffffffffffffffffffffffffffffffff", "t"), Err(No::SignIn));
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
