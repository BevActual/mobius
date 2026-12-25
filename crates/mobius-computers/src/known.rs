//! The computers let in, and the code that lets a new one in.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use iroh::EndpointId;
use mobius_sync::pair::PairCode;
use serde::{Deserialize, Serialize};

use crate::Res;
use crate::wire::{name_ok, proof, same};

/// How long a code can be used.
pub const CODE_MINUTES: u64 = 10;

/// A computer that was let in.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Computer {
    /// Its public key: how it is known.
    pub id: String,
    pub name: String,
    /// Milliseconds since 1970: when it was let in, and when it was last here.
    pub added: u64,
    pub seen: u64,
    /// It is connected now.
    #[serde(skip)]
    pub here: bool,
}

struct Inner {
    list: Vec<Computer>,
    code: Option<(PairCode, Instant)>,
    /// Open connections by computer.
    here: HashMap<String, usize>,
}

/// The list, kept in a file. Nothing in it is secret: each computer's own key stays on that computer.
pub struct Known {
    file: PathBuf,
    inner: Mutex<Inner>,
}

pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

impl Known {
    /// Reads the list. One that is there but can't be read is an error, so a computer is never dropped silently.
    pub fn open(file: PathBuf) -> Res<Known> {
        let list = match std::fs::read(&file) {
            Ok(b) => serde_json::from_slice(&b).map_err(|e| format!("The list of your computers can't be read: {e}"))?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(e) => return Err(format!("The list of your computers can't be read: {e}")),
        };
        Ok(Known { file, inner: Mutex::new(Inner { list, code: None, here: HashMap::new() }) })
    }

    fn inner(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn keep(&self, list: &[Computer]) -> Res<()> {
        let tmp = self.file.with_extension("tmp");
        let bytes = serde_json::to_vec_pretty(list).map_err(|e| e.to_string())?;
        std::fs::write(&tmp, bytes).and_then(|()| std::fs::rename(&tmp, &self.file)).map_err(|e| format!("The list of your computers couldn't be saved: {e}"))
    }

    pub fn list(&self) -> Vec<Computer> {
        let i = self.inner();
        i.list.iter().map(|c| Computer { here: i.here.contains_key(&c.id), ..c.clone() }).collect()
    }

    pub fn knows(&self, id: &str) -> bool {
        self.inner().list.iter().any(|c| c.id == id)
    }

    /// Any code shown before stops working.
    pub fn set_code(&self, code: Option<PairCode>) {
        self.inner().code = code.map(|c| (c, Instant::now() + Duration::from_secs(CODE_MINUTES * 60)));
    }

    /// Whether a code can be used now.
    pub fn code_open(&self) -> bool {
        self.inner().code.as_ref().is_some_and(|(_, until)| Instant::now() < *until)
    }

    /// Lets a computer in if it has the code, which is then used up.
    pub fn let_in(&self, hub: &EndpointId, who: &EndpointId, name: &str, given: &str) -> Res<()> {
        let mut i = self.inner();
        let Some((code, _)) = i.code.as_ref().filter(|(_, until)| Instant::now() < *until) else {
            i.code = None;
            return Err("That code has been used or has run out. Show a new one on the other computer.".into());
        };
        if !same(&proof(code, hub, who), given) {
            return Err("That isn't the code the other computer shows.".into());
        }
        let id = who.to_string();
        let now = now_ms();
        let mut list: Vec<Computer> = i.list.iter().filter(|c| c.id != id).cloned().collect();
        list.push(Computer { id, name: name_ok(name), added: now, seen: now, here: false });
        self.keep(&list)?;
        i.list = list;
        i.code = None;
        Ok(())
    }

    /// Takes a computer off the list. False if it wasn't on it.
    pub fn remove(&self, id: &str) -> Res<bool> {
        let mut i = self.inner();
        let list: Vec<Computer> = i.list.iter().filter(|c| c.id != id).cloned().collect();
        if list.len() == i.list.len() {
            return Ok(false);
        }
        self.keep(&list)?;
        i.list = list;
        Ok(true)
    }

    /// A computer connected or went.
    pub fn seen(&self, id: &str, came: bool) {
        let mut i = self.inner();
        let n = i.here.entry(id.to_string()).or_default();
        *n = if came { *n + 1 } else { n.saturating_sub(1) };
        if *n == 0 {
            i.here.remove(id);
        }
        let now = now_ms();
        if let Some(c) = i.list.iter_mut().find(|c| c.id == id) {
            c.seen = now;
            let list = i.list.clone();
            // Only "last here" is lost if this can't be saved.
            let _ = self.keep(&list);
        }
    }
}
