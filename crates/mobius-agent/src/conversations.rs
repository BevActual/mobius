//! Where conversations are kept between runs.
use std::collections::HashMap;
use std::ops::ControlFlow;
use std::path::Path;
use std::time::Duration;

use rusqlite::{Connection, Row, params};

use crate::compaction::Compaction;
use crate::message::Message;

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("conversation storage failed: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("conversation storage could not encode the messages")]
    Encode,
    #[error("conversation storage version {0} is not supported by this build")]
    UnsupportedVersion(i64),
    #[error("that is not a valid conversation id")]
    InvalidId,
}

/// A conversation id is short and plain, so it can safely appear in a file, a log line or a message.
pub fn valid_conversation_id(id: &str) -> bool {
    (1..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

#[derive(Debug, Clone, PartialEq)]
pub struct SavedConversation {
    pub id: String,
    pub messages: Vec<Message>,
    pub updated_ms: u64,
    /// How the conversation is shortened for the model, if it is.
    pub compaction: Option<Compaction>,
}

/// A question whose turn failed: what was asked, whole, and why no answer came. Kept so it is still there to send again
/// after a restart. The next turn, taking it back or deleting the conversation forgets it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unanswered {
    pub asked: String,
    pub why: String,
    pub at_ms: u64,
}

/// A saved compaction is used only if it still fits the transcript it was made for.
fn fits(compaction: Option<Compaction>, messages: &[Message]) -> Option<Compaction> {
    compaction.filter(|c| c.covers < messages.len() && !matches!(messages[c.covers], Message::Tool { .. }) && c.summary.len() <= 64 * 1024)
}

/// Conversations are saved whole, each time a turn finishes.
pub trait ConversationStore: Send {
    /// The most recently updated conversations first, at most `limit` of them. Rows that cannot be read are skipped.
    fn load_all(&self, limit: usize) -> Result<Vec<SavedConversation>, StoreError>;
    /// Every conversation, the most recently updated first, given to `take` one at a time so they are never all held
    /// at once, until it breaks. Rows that cannot be read are skipped.
    fn each(&self, take: &mut dyn FnMut(SavedConversation) -> ControlFlow<()>) -> Result<(), StoreError> {
        let _ = self.load_all(usize::MAX)?.into_iter().try_for_each(take);
        Ok(())
    }
    /// One conversation, or `None` when it is not there or cannot be read.
    fn load(&self, id: &str) -> Result<Option<SavedConversation>, StoreError> {
        Ok(self.load_all(usize::MAX)?.into_iter().find(|c| c.id == id))
    }
    fn save(&mut self, id: &str, messages: &[Message], updated_ms: u64) -> Result<(), StoreError>;
    fn delete(&mut self, id: &str) -> Result<(), StoreError>;
    /// Remember (or forget, with `None`) how a saved conversation is shortened for the model.
    fn save_compaction(&mut self, id: &str, compaction: Option<&Compaction>) -> Result<(), StoreError> {
        let _ = (id, compaction);
        Ok(())
    }
    /// The questions that got no answer, by conversation.
    fn unanswered(&self) -> Result<Vec<(String, Unanswered)>, StoreError> {
        Ok(Vec::new())
    }
    /// Remember (or forget, with `None`) the question a conversation got no answer to. The conversation itself may not
    /// be saved yet: its first question can be the one.
    fn save_unanswered(&mut self, id: &str, question: Option<&Unanswered>) -> Result<(), StoreError> {
        let _ = (id, question);
        Ok(())
    }
}

#[derive(Default)]
pub struct MemoryStore {
    rows: HashMap<String, (Vec<Message>, u64)>,
    compactions: HashMap<String, Compaction>,
    unanswered: HashMap<String, Unanswered>,
}

impl ConversationStore for MemoryStore {
    fn load_all(&self, limit: usize) -> Result<Vec<SavedConversation>, StoreError> {
        let mut all: Vec<SavedConversation> = self.rows.iter().map(|(id, (messages, updated_ms))| SavedConversation { id: id.clone(), messages: messages.clone(), updated_ms: *updated_ms, compaction: fits(self.compactions.get(id).cloned(), messages) }).collect();
        all.sort_by(|a, b| b.updated_ms.cmp(&a.updated_ms).then_with(|| a.id.cmp(&b.id)));
        all.truncate(limit);
        Ok(all)
    }

    fn load(&self, id: &str) -> Result<Option<SavedConversation>, StoreError> {
        Ok(self.rows.get(id).map(|(messages, updated_ms)| SavedConversation { id: id.to_owned(), messages: messages.clone(), updated_ms: *updated_ms, compaction: fits(self.compactions.get(id).cloned(), messages) }))
    }

    fn save(&mut self, id: &str, messages: &[Message], updated_ms: u64) -> Result<(), StoreError> {
        if !valid_conversation_id(id) {
            return Err(StoreError::InvalidId);
        }
        self.rows.insert(id.to_owned(), (messages.to_vec(), updated_ms));
        Ok(())
    }

    fn delete(&mut self, id: &str) -> Result<(), StoreError> {
        self.rows.remove(id);
        self.compactions.remove(id);
        self.unanswered.remove(id);
        Ok(())
    }

    fn save_compaction(&mut self, id: &str, compaction: Option<&Compaction>) -> Result<(), StoreError> {
        match compaction {
            Some(c) => self.compactions.insert(id.to_owned(), c.clone()),
            None => self.compactions.remove(id),
        };
        Ok(())
    }

    fn unanswered(&self) -> Result<Vec<(String, Unanswered)>, StoreError> {
        Ok(self.unanswered.iter().map(|(id, q)| (id.clone(), q.clone())).collect())
    }

    fn save_unanswered(&mut self, id: &str, question: Option<&Unanswered>) -> Result<(), StoreError> {
        match question {
            Some(q) => self.unanswered.insert(id.to_owned(), q.clone()),
            None => self.unanswered.remove(id),
        };
        Ok(())
    }
}

/// 1: messages. 2: adds the compaction.
const SCHEMA_VERSION: i64 = 2;

pub struct SqliteStore {
    conn: Connection,
}

impl SqliteStore {
    pub fn open(path: &Path) -> Result<Self, StoreError> {
        Self::init(Connection::open(path)?)
    }

    pub fn open_in_memory() -> Result<Self, StoreError> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> Result<Self, StoreError> {
        conn.busy_timeout(Duration::from_secs(5))?;
        let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
        if version > SCHEMA_VERSION {
            return Err(StoreError::UnsupportedVersion(version));
        }
        // Each step with its new version number, all or nothing: ended between the two, the next start would take the
        // step again, fail, and open no conversations.
        if version == 0 {
            conn.execute_batch(&format!(
                "BEGIN IMMEDIATE;
                 CREATE TABLE IF NOT EXISTS conversations (
                   id TEXT PRIMARY KEY,
                   messages TEXT NOT NULL,
                   updated_ms INTEGER NOT NULL,
                   compaction TEXT
                 );
                 CREATE INDEX IF NOT EXISTS conversations_updated ON conversations (updated_ms DESC);
                 PRAGMA user_version = {SCHEMA_VERSION}; COMMIT;"
            ))?;
        } else if version == 1 {
            conn.execute_batch(&format!("BEGIN IMMEDIATE; ALTER TABLE conversations ADD COLUMN compaction TEXT; PRAGMA user_version = {SCHEMA_VERSION}; COMMIT;"))?;
        }
        // Beside the versions above on purpose: an earlier Mobius does not know this table and still opens the file.
        conn.execute_batch("CREATE TABLE IF NOT EXISTS unanswered (id TEXT PRIMARY KEY, asked TEXT NOT NULL, why TEXT NOT NULL, at_ms INTEGER NOT NULL);")?;
        Ok(SqliteStore { conn })
    }
}

/// A row of `id, messages, updated_ms, compaction` as a conversation; `None`, said in the log, when it cannot be read.
fn read_row(row: &Row) -> Result<Option<SavedConversation>, StoreError> {
    let id: String = row.get(0)?;
    let json: String = row.get(1)?;
    let updated: i64 = row.get(2)?;
    let Ok(messages) = serde_json::from_str::<Vec<Message>>(&json) else {
        eprintln!("mobius: skipping a saved conversation that cannot be read");
        return Ok(None);
    };
    if !valid_conversation_id(&id) {
        eprintln!("mobius: skipping a saved conversation with an invalid id");
        return Ok(None);
    }
    let compaction: Option<String> = row.get(3)?;
    let compaction = fits(compaction.and_then(|j| serde_json::from_str(&j).ok()), &messages);
    Ok(Some(SavedConversation { id, messages, updated_ms: u64::try_from(updated).unwrap_or(0), compaction }))
}

const NEWEST_FIRST: &str = "SELECT id, messages, updated_ms, compaction FROM conversations ORDER BY updated_ms DESC, id";

impl ConversationStore for SqliteStore {
    fn load_all(&self, limit: usize) -> Result<Vec<SavedConversation>, StoreError> {
        let mut statement = self.conn.prepare(NEWEST_FIRST)?;
        let mut rows = statement.query([])?;
        let mut found = Vec::new();
        while found.len() < limit
            && let Some(row) = rows.next()?
        {
            found.extend(read_row(row)?);
        }
        Ok(found)
    }

    fn each(&self, take: &mut dyn FnMut(SavedConversation) -> ControlFlow<()>) -> Result<(), StoreError> {
        let mut statement = self.conn.prepare(NEWEST_FIRST)?;
        let mut rows = statement.query([])?;
        while let Some(row) = rows.next()? {
            if let Some(conversation) = read_row(row)?
                && take(conversation).is_break()
            {
                break;
            }
        }
        Ok(())
    }

    fn load(&self, id: &str) -> Result<Option<SavedConversation>, StoreError> {
        let mut statement = self.conn.prepare("SELECT id, messages, updated_ms, compaction FROM conversations WHERE id = ?1")?;
        let mut rows = statement.query([id])?;
        rows.next()?.map_or(Ok(None), read_row)
    }

    fn save(&mut self, id: &str, messages: &[Message], updated_ms: u64) -> Result<(), StoreError> {
        if !valid_conversation_id(id) {
            return Err(StoreError::InvalidId);
        }
        let json = serde_json::to_string(messages).map_err(|_| StoreError::Encode)?;
        self.conn.execute(
            "INSERT INTO conversations (id, messages, updated_ms) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET messages = excluded.messages, updated_ms = excluded.updated_ms",
            params![id, json, i64::try_from(updated_ms).unwrap_or(i64::MAX)],
        )?;
        Ok(())
    }

    fn delete(&mut self, id: &str) -> Result<(), StoreError> {
        self.conn.execute("DELETE FROM conversations WHERE id = ?1", params![id])?;
        self.conn.execute("DELETE FROM unanswered WHERE id = ?1", params![id])?;
        Ok(())
    }

    fn save_compaction(&mut self, id: &str, compaction: Option<&Compaction>) -> Result<(), StoreError> {
        let json = compaction.map(serde_json::to_string).transpose().map_err(|_| StoreError::Encode)?;
        self.conn.execute("UPDATE conversations SET compaction = ?2 WHERE id = ?1", params![id, json])?;
        Ok(())
    }

    fn unanswered(&self) -> Result<Vec<(String, Unanswered)>, StoreError> {
        let mut statement = self.conn.prepare("SELECT id, asked, why, at_ms FROM unanswered")?;
        let rows = statement.query_map([], |row| Ok((row.get::<_, String>(0)?, Unanswered { asked: row.get(1)?, why: row.get(2)?, at_ms: u64::try_from(row.get::<_, i64>(3)?).unwrap_or(0) })))?;
        let mut found = rows.collect::<Result<Vec<_>, _>>()?;
        found.retain(|(id, _)| valid_conversation_id(id));
        Ok(found)
    }

    fn save_unanswered(&mut self, id: &str, question: Option<&Unanswered>) -> Result<(), StoreError> {
        if !valid_conversation_id(id) {
            return Err(StoreError::InvalidId);
        }
        match question {
            Some(q) => self.conn.execute("INSERT OR REPLACE INTO unanswered (id, asked, why, at_ms) VALUES (?1, ?2, ?3, ?4)", params![id, q.asked, q.why, i64::try_from(q.at_ms).unwrap_or(i64::MAX)])?,
            None => self.conn.execute("DELETE FROM unanswered WHERE id = ?1", params![id])?,
        };
        Ok(())
    }
}
