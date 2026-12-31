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
    /// Things kept in another space, by their path in small letters, each with that space's name: what is in them is
    /// not searched. A folder on it holds all that is inside, but for what is on it with no name.
    pub apart: std::collections::BTreeMap<String, String>,
}

impl Closed {
    fn holds(folders: &[String], path: &str) -> bool {
        let top = path.trim_matches('/').split('/').next().unwrap_or_default();
        folders.iter().any(|f| f == top)
    }
    /// Whether what is in it is left out of a search.
    #[must_use]
    pub fn from_search(&self, path: &str) -> bool {
        self.from_folders(path) || self.space_of(path).is_some()
    }
    /// Whether it is in a folder at Off or Always ask.
    #[must_use]
    pub fn from_folders(&self, path: &str) -> bool {
        Closed::holds(&self.unread, path)
    }
    /// The other space that has it, or a folder it is in.
    #[must_use]
    pub fn space_of(&self, path: &str) -> Option<&str> {
        if self.apart.is_empty() {
            return None;
        }
        let path = path.trim_matches('/').to_lowercase();
        std::iter::successors(Some(path.as_str()), |p| p.rsplit_once('/').map(|(up, _)| up)).find_map(|p| self.apart.get(p)).map(String::as_str).filter(|space| !space.is_empty())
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
        if !self.apart.is_empty() && found.is_object() {
            found["otherSpaces"] = json!("What is kept in the person's other spaces was not looked through. To read something there, they attach or open it in this thread.");
        }
        found
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::Workspace;
    use std::fs;

    #[test]
    fn an_app_set_to_off_is_neither_listed_nor_searched_and_always_ask_is_not_searched() {
        let dir = tempfile::tempdir().unwrap();
        for (file, text) in [("notes/Home/Plan.md", "the harbour plan"), ("docs/Work/Plan.md", "the harbour report"), ("sheets/Trip/Costs.csv", "harbour,12")] {
            let at = dir.path().join("workspace").join(file);
            fs::create_dir_all(at.parent().unwrap()).unwrap();
            fs::write(at, text).unwrap();
        }
        let ws = Workspace::new(dir.path().join("workspace"), dir.path().join("checkpoints"));
        let closed = Closed { unread: vec!["notes".into(), "docs".into()], unseen: vec!["notes".into()], ..Default::default() };
        let ask = |tool: &str, args: Value| ws.run_closed(tool, &args, &closed);
        for (tool, args) in [("files.search", json!({ "query": "harbour" })), ("files.search", json!({ "query": "harbour", "path": "notes/Home" })), ("search.everything", json!({ "query": "harbour" }))] {
            let said = ask(tool, args).unwrap();
            assert!(!said.contains("Plan.md"), "{tool}: {said}");
            assert!(said.contains("notSearched"), "{tool}: {said}");
        }
        assert!(ask("files.search", json!({ "query": "harbour" })).unwrap().contains("Costs.csv"));
        let all: Value = serde_json::from_str(&ask("files.list", json!({})).unwrap()).unwrap();
        let names: Vec<&str> = all["entries"].as_array().unwrap().iter().map(|e| e["name"].as_str().unwrap()).collect();
        assert_eq!(names, ["docs", "sheets"]);
        assert!(ask("files.list", json!({ "path": "notes/Home" })).is_err() && ask("files.list", json!({ "path": "docs" })).is_ok());
        assert!(ask("search.similar", json!({ "path": "docs/Work/Plan.md" })).is_err());
        // Moving things about in the whole workspace is no way in or out either.
        for (from, to) in [("notes/Home/Plan.md", "Plan.md"), ("sheets/Trip/Costs.csv", "docs/Work/Costs.csv"), ("notes", "old")] {
            let said = ask("files.move", json!({ "folder": "", "moves": [{ "from": from, "to": to }] })).unwrap_err();
            assert!(said.contains("Off or Always ask"), "{from}: {said}");
        }
        assert!(ask("files.move", json!({ "folder": "", "moves": [{ "from": "sheets/Trip/Costs.csv", "to": "Trip/Costs.csv" }] })).is_ok());
        assert!(ask("files.move", json!({ "folder": "docs", "moves": [{ "from": "Work/Plan.md", "to": "Work/Old plan.md" }] })).is_ok(), "the folder is named, so it was asked about");
    }

    #[test]
    fn a_folder_opens_by_its_own_name_only() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("workspace")).unwrap();
        let ws = Workspace::new(dir.path().join("workspace"), dir.path().join("checkpoints"));
        for path in ["Notes/Home/Plan.md", "notes./Home/Plan.md", "NOTES/Plan.md"] {
            let said = ws.opens(path).unwrap_err();
            assert!(said.contains("use notes/"), "{path}: {said}");
            assert!(ws.run("files.write", &json!({ "path": path, "content": "x" })).is_err() || path.starts_with("notes."), "{path}");
        }
        ws.run("files.write", &json!({ "path": "notes/Home/Plan.md", "content": "the plan" })).unwrap();
        assert!(ws.opens("notes/Home/Plan.md").is_ok() && ws.opens("notes").is_ok() && ws.opens("").is_ok());
        // Another way in that ends in the same folder, as a second spelling does on Windows.
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(ws.root().join("notes"), ws.root().join("other")).unwrap();
            assert!(ws.run("files.read", &json!({ "path": "other/Home/Plan.md" })).is_err());
        }
        #[cfg(windows)]
        for path in ["Notes/Home/Plan.md", "notes./Home/Plan.md", "NOTES/Home/Plan.md"] {
            assert!(ws.run("files.read", &json!({ "path": path })).is_err(), "{path}");
        }
    }
}
