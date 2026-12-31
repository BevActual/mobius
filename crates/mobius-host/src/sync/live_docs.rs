//! One live copy of each open document, shared by every tab and window (docs/design/live-documents.md).
//!
//! Each window's editor runs ProseMirror's collab plugin, and this is the authority it talks to. A document is a base
//! (the editor's document as JSON, at a version) and the steps made since, in order. A window pushes its new steps
//! with the version they were made on; they are taken only when that is still the latest version, so every window
//! applies the same steps in the same order, and each one maps the steps from other windows through its own undo
//! history. The steps are said to every window (`mobius:live-steps`), the one that made them included: that is how it
//! learns they were taken.
//!
//! One window, the owner, saves the file and reads it again when something outside changes it; the others only edit.
//! The owner is the window that has had the document open longest. It passes on when that window leaves the document
//! or stops saying it is alive (a window closed or gone without leaving), and every window is told (`mobius:live-owner`).
//! When the last window leaves, the copy is dropped: the file on disk is the document again.

use std::collections::{BTreeMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

/// How long a window may go without saying it is alive before its documents forget it.
pub const SILENT: Duration = Duration::from_secs(15);
/// Steps kept at most behind the latest base; a window that falls further behind starts again from the base.
const MOST_STEPS: usize = 10_000;

#[derive(Debug, Default)]
struct Live {
    /// The document at `base_version`, as the editor's JSON; none until the first window gives it.
    base: Option<Value>,
    base_version: u64,
    /// Steps from `first` on: `steps[i]` makes version `first + i + 1`. Kept from before the base too, for windows behind.
    steps: VecDeque<(Value, String)>,
    first: u64,
    /// Windows with the document open, longest first (the first one is the owner), and when each last spoke.
    clients: Vec<(String, Instant)>,
    /// What the file held when the owner last read or wrote it: what the copy is a change of. A window taking the file
    /// over goes on from it, so what another program did to the file meanwhile is seen as theirs and not written over.
    file: Option<String>,
}

impl Live {
    fn version(&self) -> u64 {
        self.first + self.steps.len() as u64
    }

    fn owner(&self) -> Option<&str> {
        self.clients.first().map(|(c, _)| c.as_str())
    }

    fn touch(&mut self, client: &str, now: Instant) {
        if let Some(c) = self.clients.iter_mut().find(|(c, _)| c == client) {
            c.1 = now;
        }
    }

    /// Steps from `version` on, with who made each.
    fn after(&self, version: u64) -> Option<(Vec<Value>, Vec<String>)> {
        if version < self.first || version > self.version() {
            return None;
        }
        let skip = (version - self.first) as usize;
        Some(self.steps.iter().skip(skip).map(|(s, c)| (s.clone(), c.clone())).unzip())
    }
}

/// Something every window is told: an event name and what it carries.
pub type Said = (&'static str, Value);

#[derive(Debug, Default)]
pub struct LiveDocs {
    docs: Mutex<BTreeMap<String, Live>>,
    next: Mutex<u64>,
}

impl LiveDocs {
    pub fn new() -> Self {
        Self::default()
    }

    fn docs(&self) -> std::sync::MutexGuard<'_, BTreeMap<String, Live>> {
        self.docs.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// A window opens `path`: its client id, and the document as it is now (`base` null when no window has given it
    /// yet: this one reads the file and gives it with `seed`). `owner` says whether this window saves the file.
    pub fn join(&self, path: &str, now: Instant) -> Value {
        let client = {
            let mut n = self.next.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            *n += 1;
            format!("c{n}")
        };
        let mut docs = self.docs();
        let live = docs.entry(path.to_owned()).or_default();
        live.clients.push((client.clone(), now));
        let (steps, clients) = if live.base.is_some() { live.after(live.base_version).unwrap_or_default() } else { (Vec::new(), Vec::new()) };
        json!({
            "client": client,
            "base": live.base,
            "version": live.base_version,
            "steps": steps,
            "clients": clients,
            "owner": live.owner() == Some(client.as_str()),
        })
    }

    /// The document as the first window read it, at `version` (0). Taken only when no window has given one yet;
    /// otherwise the answer carries the one given, for this window to start from instead.
    pub fn seed(&self, path: &str, client: &str, version: u64, doc: Value, now: Instant) -> Value {
        let mut docs = self.docs();
        let Some(live) = docs.get_mut(path) else { return json!({ "ok": false, "error": "That document is not open." }) };
        live.touch(client, now);
        if live.base.is_none() {
            live.base = Some(doc);
            live.base_version = version;
            live.first = version;
            live.steps.clear();
            return json!({ "ok": true, "version": version });
        }
        let (steps, clients) = live.after(live.base_version).unwrap_or_default();
        json!({ "ok": false, "base": live.base, "version": live.base_version, "steps": steps, "clients": clients })
    }

    /// New steps from `client`, made on `version`. Taken when that is the latest version; then every window is told.
    /// Turned down otherwise: the window reads what it missed (`since`), rebases its steps and pushes again.
    pub fn push(&self, path: &str, client: &str, version: u64, steps: Vec<Value>, now: Instant) -> (Value, Option<Said>) {
        let mut docs = self.docs();
        let Some(live) = docs.get_mut(path) else { return (json!({ "ok": false, "error": "That document is not open." }), None) };
        live.touch(client, now);
        if !live.clients.iter().any(|(c, _)| c == client) {
            return (json!({ "ok": false, "error": "This window has left that document." }), None);
        }
        if version != live.version() || live.base.is_none() {
            return (json!({ "ok": false, "version": live.version() }), None);
        }
        let n = steps.len();
        for s in &steps {
            live.steps.push_back((s.clone(), client.to_owned()));
        }
        while live.steps.len() > MOST_STEPS && live.first < live.base_version {
            live.steps.pop_front();
            live.first += 1;
        }
        let said = json!({ "path": path, "version": version, "steps": steps, "clients": vec![client; n] });
        (json!({ "ok": true, "version": live.version() }), Some(("mobius:live-steps", said)))
    }

    /// The steps after `version`, for a window that missed some. When it is too far behind, the base to start again from.
    pub fn since(&self, path: &str, version: u64) -> Value {
        let docs = self.docs();
        let Some(live) = docs.get(path) else { return json!({ "ok": false, "error": "That document is not open." }) };
        match live.after(version) {
            Some((steps, clients)) => json!({ "ok": true, "version": version, "steps": steps, "clients": clients }),
            None => {
                let (steps, clients) = live.after(live.base_version).unwrap_or_default();
                json!({ "ok": true, "reset": true, "base": live.base, "version": live.base_version, "steps": steps, "clients": clients })
            }
        }
    }

    /// The owner's document at `version`, so a window opening it later starts there instead of replaying every step.
    pub fn compact(&self, path: &str, client: &str, version: u64, doc: Value, now: Instant) -> Value {
        let mut docs = self.docs();
        let Some(live) = docs.get_mut(path) else { return json!({ "ok": false }) };
        live.touch(client, now);
        if version < live.base_version || version > live.version() {
            return json!({ "ok": false });
        }
        live.base = Some(doc);
        live.base_version = version;
        json!({ "ok": true })
    }

    /// What the file of the copy last held, for the window taking it over; null when it was never said.
    pub fn file(&self, path: &str) -> Value {
        json!({ "text": self.docs().get(path).and_then(|live| live.file.clone()) })
    }

    /// The owner read or wrote the file, which holds `text` now. Not kept for a document that is not open live.
    pub fn file_is(&self, path: &str, text: String) -> Value {
        let mut docs = self.docs();
        let Some(live) = docs.get_mut(path) else { return json!({ "ok": false }) };
        live.file = Some(text);
        json!({ "ok": true })
    }

    /// A window closes `path`. The owner passes to the next window, or the copy goes when none is left.
    pub fn leave(&self, path: &str, client: &str) -> Option<Said> {
        let mut docs = self.docs();
        let live = docs.get_mut(path)?;
        let was = live.owner().map(str::to_owned);
        live.clients.retain(|(c, _)| c != client);
        if live.clients.is_empty() {
            docs.remove(path);
            return None;
        }
        owner_change(path, live, was)
    }

    /// A window is still there, with these clients: each of their documents keeps it. Windows that have gone quiet are
    /// dropped, and where one of them owned a document, the next window is told it owns it now.
    pub fn alive(&self, clients: &[String], now: Instant) -> Vec<Said> {
        let mut docs = self.docs();
        let mut said = Vec::new();
        let mut empty = Vec::new();
        for (path, live) in docs.iter_mut() {
            for c in clients {
                live.touch(c, now);
            }
            let was = live.owner().map(str::to_owned);
            live.clients.retain(|(_, at)| now.duration_since(*at) < SILENT);
            if live.clients.is_empty() {
                empty.push(path.clone());
            } else if let Some(s) = owner_change(path, live, was) {
                said.push(s);
            }
        }
        for path in empty {
            docs.remove(&path);
        }
        said
    }

    /// Whether some window has `path` open live (its owner then reads changes made outside, not the others).
    pub fn is_open(&self, path: &str) -> bool {
        self.docs().contains_key(path)
    }
}

fn owner_change(path: &str, live: &Live, was: Option<String>) -> Option<Said> {
    let now = live.owner().map(str::to_owned);
    (now != was).then(|| ("mobius:live-owner", json!({ "path": path, "owner": now })))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn step(n: u64) -> Value {
        json!({ "stepType": "replace", "from": n, "to": n })
    }

    #[test]
    fn the_first_window_gives_the_document_and_a_second_starts_from_it_with_the_steps_since() {
        let live = LiveDocs::new();
        let t = Instant::now();
        let a = live.join("notes/Work/Plan.md", t);
        assert_eq!(a["base"], Value::Null);
        assert_eq!(a["owner"], true);
        let a_id = a["client"].as_str().unwrap().to_owned();
        assert_eq!(live.seed("notes/Work/Plan.md", &a_id, 0, json!({ "type": "doc" }), t)["ok"], true);
        let (took, said) = live.push("notes/Work/Plan.md", &a_id, 0, vec![step(1), step(2)], t);
        assert_eq!(took, json!({ "ok": true, "version": 2 }));
        let (name, said) = said.unwrap();
        assert_eq!(name, "mobius:live-steps");
        assert_eq!(said["version"], 0);
        assert_eq!(said["clients"], json!([a_id, a_id]));

        let b = live.join("notes/Work/Plan.md", t);
        assert_eq!(b["owner"], false);
        assert_eq!(b["base"], json!({ "type": "doc" }));
        assert_eq!(b["version"], 0);
        assert_eq!(b["steps"], json!([step(1), step(2)]));
        // A second seed (both windows read the file at once) is turned down with what the first gave.
        let b_id = b["client"].as_str().unwrap();
        let late = live.seed("notes/Work/Plan.md", b_id, 0, json!({ "type": "doc", "late": true }), t);
        assert_eq!(late["ok"], false);
        assert_eq!(late["base"], json!({ "type": "doc" }));
        assert_eq!(late["steps"].as_array().unwrap().len(), 2);
    }

    #[test]
    fn steps_made_on_an_old_version_are_turned_down_until_the_window_has_caught_up() {
        let live = LiveDocs::new();
        let t = Instant::now();
        let a = live.join("docs/A.md", t)["client"].as_str().unwrap().to_owned();
        live.seed("docs/A.md", &a, 0, json!({}), t);
        let b = live.join("docs/A.md", t)["client"].as_str().unwrap().to_owned();
        assert_eq!(live.push("docs/A.md", &a, 0, vec![step(1)], t).0["ok"], true);
        let (no, said) = live.push("docs/A.md", &b, 0, vec![step(9)], t);
        assert_eq!(no, json!({ "ok": false, "version": 1 }));
        assert!(said.is_none());
        let missed = live.since("docs/A.md", 0);
        assert_eq!(missed["steps"], json!([step(1)]));
        assert_eq!(missed["clients"], json!([a]));
        assert_eq!(live.push("docs/A.md", &b, 1, vec![step(9)], t).0, json!({ "ok": true, "version": 2 }));
        assert_eq!(live.since("docs/A.md", 2)["steps"], json!([]));
    }

    #[test]
    fn the_owner_passes_on_when_its_window_leaves_or_goes_quiet_and_the_copy_goes_with_the_last() {
        let live = LiveDocs::new();
        let t = Instant::now();
        let a = live.join("docs/A.md", t)["client"].as_str().unwrap().to_owned();
        live.seed("docs/A.md", &a, 0, json!({}), t);
        let b = live.join("docs/A.md", t)["client"].as_str().unwrap().to_owned();
        let c = live.join("docs/A.md", t)["client"].as_str().unwrap().to_owned();
        let (name, said) = live.leave("docs/A.md", &a).unwrap();
        assert_eq!(name, "mobius:live-owner");
        assert_eq!(said, json!({ "path": "docs/A.md", "owner": b }));
        // b's window goes away without leaving; c keeps saying it is alive.
        let later = t + SILENT / 2;
        assert!(live.alive(std::slice::from_ref(&c), later).is_empty());
        let gone = live.alive(std::slice::from_ref(&c), t + SILENT + Duration::from_secs(1));
        assert_eq!(gone, vec![("mobius:live-owner", json!({ "path": "docs/A.md", "owner": c }))]);
        assert!(live.leave("docs/A.md", &c).is_none());
        assert!(!live.is_open("docs/A.md"));
        // Opened again, it starts from the file.
        assert_eq!(live.join("docs/A.md", t)["base"], Value::Null);
    }

    #[test]
    fn a_later_window_starts_from_the_owners_compacted_document_and_a_window_far_behind_starts_again() {
        let live = LiveDocs::new();
        let t = Instant::now();
        let a = live.join("docs/A.md", t)["client"].as_str().unwrap().to_owned();
        live.seed("docs/A.md", &a, 0, json!({ "v": 0 }), t);
        live.push("docs/A.md", &a, 0, vec![step(1), step(2), step(3)], t);
        assert_eq!(live.compact("docs/A.md", &a, 2, json!({ "v": 2 }), t)["ok"], true);
        let b = live.join("docs/A.md", t);
        assert_eq!(b["base"], json!({ "v": 2 }));
        assert_eq!(b["version"], 2);
        assert_eq!(b["steps"], json!([step(3)]));
        // Steps from before the base are still there for a window behind it.
        assert_eq!(live.since("docs/A.md", 1)["steps"], json!([step(2), step(3)]));
        assert_eq!(live.since("docs/A.md", 9)["reset"], true);
        assert_eq!(live.compact("docs/A.md", &a, 7, json!({}), t)["ok"], false);
    }

    #[test]
    fn a_window_taking_over_is_told_what_the_file_held_when_the_owner_last_had_it() {
        let live = LiveDocs::new();
        let t = Instant::now();
        let a = live.join("slides/A.md", t)["client"].as_str().unwrap().to_owned();
        assert_eq!(live.file("slides/A.md")["text"], Value::Null);
        assert_eq!(live.file_is("slides/A.md", "one".into())["ok"], true);
        let b = live.join("slides/A.md", t)["client"].as_str().unwrap().to_owned();
        live.leave("slides/A.md", &a);
        assert_eq!(live.file("slides/A.md")["text"], "one");
        assert_eq!(live.file_is("slides/A.md", "two".into())["ok"], true);
        // It goes with the copy.
        live.leave("slides/A.md", &b);
        assert_eq!(live.file("slides/A.md")["text"], Value::Null);
        assert_eq!(live.file_is("slides/A.md", "two".into())["ok"], false);
    }

    #[test]
    fn a_window_that_left_cannot_push_and_an_unknown_document_says_so() {
        let live = LiveDocs::new();
        let t = Instant::now();
        let a = live.join("docs/A.md", t)["client"].as_str().unwrap().to_owned();
        live.seed("docs/A.md", &a, 0, json!({}), t);
        let b = live.join("docs/A.md", t)["client"].as_str().unwrap().to_owned();
        live.leave("docs/A.md", &b);
        assert_eq!(live.push("docs/A.md", &b, 0, vec![step(1)], t).0["ok"], false);
        assert_eq!(live.push("docs/B.md", &a, 0, vec![step(1)], t).0["ok"], false);
        assert_eq!(live.since("docs/B.md", 0)["ok"], false);
    }
}
