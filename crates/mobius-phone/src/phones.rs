//! Which phones may talk to this computer, and the code that lets a new one in.

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::Res;

/// How long a code shown on the computer can be used.
pub const CODE_MINUTES: u64 = 10;
/// Wrong tries before the code shown stops working.
pub const CODE_TRIES: u32 = 5;
const NAME_CHARS: usize = 60;

/// A phone that was let in.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Phone {
    /// The phone's public key: how it is known.
    pub id: String,
    pub name: String,
    /// Seconds since 1970.
    pub added: u64,
}

struct Code {
    word: String,
    until: Instant,
    tries: u32,
}

struct Inner {
    phones: Vec<Phone>,
    code: Option<Code>,
}

/// The phones let in, kept in a file. There is nothing secret in it: a phone's own key stays on the phone.
pub struct Phones {
    file: PathBuf,
    inner: Mutex<Inner>,
}

impl Phones {
    /// Reads the list. A file that is there but can't be read is an error, so a phone is never dropped silently.
    pub fn open(file: PathBuf) -> Res<Phones> {
        let phones = match std::fs::read(&file) {
            Ok(b) => serde_json::from_slice(&b).map_err(|e| format!("The list of phones can't be read: {e}"))?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(e) => return Err(format!("The list of phones can't be read: {e}")),
        };
        Ok(Phones { file, inner: Mutex::new(Inner { phones, code: None }) })
    }

    fn inner(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn list(&self) -> Vec<Phone> {
        self.inner().phones.clone()
    }

    pub fn knows(&self, id: &str) -> bool {
        self.inner().phones.iter().any(|p| p.id == id)
    }

    /// A new code for one phone. Any code shown before stops working.
    pub fn new_code(&self) -> Res<String> {
        let mut b = [0u8; 16];
        getrandom::fill(&mut b).map_err(|e| format!("no random numbers: {e}"))?;
        let word: String = b.iter().map(|x| format!("{x:02x}")).collect();
        self.inner().code = Some(Code { word: word.clone(), until: Instant::now() + Duration::from_secs(CODE_MINUTES * 60), tries: 0 });
        Ok(word)
    }

    /// Takes back the code shown, as when its window is closed.
    pub fn cancel_code(&self) {
        self.inner().code = None;
    }

    /// Lets a phone in if it has the code. The code is used up.
    pub fn let_in(&self, id: &str, name: &str, given: &str) -> Res<Phone> {
        let mut inner = self.inner();
        let Some(code) = inner.code.as_mut().filter(|c| Instant::now() < c.until) else {
            inner.code = None;
            return Err("That code has been used or has run out. Show a new one on your computer.".into());
        };
        if code.word != given {
            code.tries += 1;
            if code.tries >= CODE_TRIES {
                inner.code = None;
            }
            return Err("That isn't the code on your computer.".into());
        }
        let name: String = name.chars().filter(|c| !c.is_control()).take(NAME_CHARS).collect();
        let name = if name.trim().is_empty() { "Phone".to_string() } else { name.trim().to_string() };
        let added = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
        let phone = Phone { id: id.to_string(), name, added };
        let mut phones: Vec<Phone> = inner.phones.iter().filter(|p| p.id != id).cloned().collect();
        phones.push(phone.clone());
        self.keep(&phones)?;
        inner.phones = phones;
        inner.code = None;
        Ok(phone)
    }

    /// Forgets a phone. False if it wasn't there.
    pub fn remove(&self, id: &str) -> Res<bool> {
        let mut inner = self.inner();
        let phones: Vec<Phone> = inner.phones.iter().filter(|p| p.id != id).cloned().collect();
        if phones.len() == inner.phones.len() {
            return Ok(false);
        }
        self.keep(&phones)?;
        inner.phones = phones;
        Ok(true)
    }

    fn keep(&self, phones: &[Phone]) -> Res<()> {
        let json = serde_json::to_vec_pretty(phones).map_err(|e| e.to_string())?;
        let next = self.file.with_extension("new");
        std::fs::write(&next, json).and_then(|()| std::fs::rename(&next, &self.file)).map_err(|e| format!("The list of phones couldn't be saved: {e}"))
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn phones() -> (tempfile::TempDir, Phones) {
        let d = tempfile::tempdir().unwrap();
        let p = Phones::open(d.path().join("phones.json")).unwrap();
        (d, p)
    }

    #[test]
    fn a_code_lets_one_phone_in_and_it_is_remembered() {
        let (d, p) = phones();
        let code = p.new_code().unwrap();
        assert_eq!(p.let_in("a", " Ana's phone\n", &code).unwrap().name, "Ana's phone");
        assert!(p.let_in("b", "", &code).is_err());
        let again = Phones::open(d.path().join("phones.json")).unwrap();
        assert!(again.knows("a") && !again.knows("b"));
        assert!(again.remove("a").unwrap() && !again.remove("a").unwrap());
        assert!(!Phones::open(d.path().join("phones.json")).unwrap().knows("a"));
    }

    #[test]
    fn a_code_stops_after_wrong_tries_and_when_taken_back_or_replaced() {
        let (_d, p) = phones();
        let code = p.new_code().unwrap();
        for _ in 0..CODE_TRIES {
            assert!(p.let_in("a", "", "guess").is_err());
        }
        assert!(p.let_in("a", "", &code).is_err());
        let old = p.new_code().unwrap();
        let new = p.new_code().unwrap();
        assert!(p.let_in("a", "", &old).is_err());
        p.cancel_code();
        assert!(p.let_in("a", "", &new).is_err());
        let late = p.new_code().unwrap();
        p.inner().code.as_mut().unwrap().until = Instant::now();
        assert!(p.let_in("a", "", &late).is_err());
        assert!(p.list().is_empty());
    }

    #[test]
    fn a_broken_list_is_an_error() {
        let d = tempfile::tempdir().unwrap();
        std::fs::write(d.path().join("phones.json"), "{").unwrap();
        assert!(Phones::open(d.path().join("phones.json")).is_err());
    }
}
