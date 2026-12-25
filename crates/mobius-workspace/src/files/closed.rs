//! What Mobius does not look through on its own.
use serde_json::{Value, json};

/// The apps' folders Mobius does not look through, from what the person set for each app (Settings > Safety). Reading
/// one file there goes through the permission gate; a search or a list names no file, so it is told here.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Closed {
    /// Always ask, and Off: what is in these is not searched.
    pub unread: Vec<String>,
    /// Off: these are not listed either.
    pub unseen: Vec<String>,
}

impl Closed {
    fn holds(folders: &[String], path: &str) -> bool {
        let top = path.trim_matches('/').split('/').next().unwrap_or_default();
        folders.iter().any(|f| f == top)
    }
    #[must_use]
    pub fn from_search(&self, path: &str) -> bool {
        Closed::holds(&self.unread, path)
    }
    #[must_use]
    pub fn from_lists(&self, path: &str) -> bool {
        Closed::holds(&self.unseen, path)
    }
    /// Says in a search's answer what was not looked through.
    pub(super) fn told(&self, mut found: Value) -> Value {
        if !self.unread.is_empty() && found.is_object() {
            found["notSearched"] = json!(format!("{}: the person set these to Off or Always ask. files.read asks them for a file there, or is refused.", self.unread.iter().map(|f| format!("{f}/")).collect::<Vec<_>>().join(", ")));
        }
        found
    }
}
