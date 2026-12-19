//! Pages saved on purpose. Unlike history, nothing here is dropped to make room.
use std::path::PathBuf;

use serde_json::{Value, json};

use crate::file::{read_json, write_json};
use crate::web::{clean_title, is_web_url, matches};

pub const MAX_BOOKMARKS: usize = 1000;
const MAX_URL: usize = 2048;
const MAX_TITLE: usize = 200;
/// The folder shown as the bar under the address, as Chrome's "Bookmarks bar".
pub const BAR: &str = "Bookmarks bar";
const MAX_FOLDER_PART: usize = 60;
const MAX_FOLDER_DEPTH: usize = 8;

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Bookmark {
    pub url: String,
    pub title: String,
    pub added: i64,
    /// The folder it is in, as a path ("Bookmarks bar/Work"); empty for none ("Other bookmarks").
    pub folder: String,
    /// Its place in its folder, lowest first.
    pub order: i64,
}

impl Bookmark {
    pub fn to_json(&self) -> Value {
        let mut v = json!({ "url": self.url, "title": self.title, "added": self.added });
        if !self.folder.is_empty() {
            v["folder"] = json!(self.folder);
        }
        if self.order != 0 {
            v["order"] = json!(self.order);
        }
        v
    }
}

/// A folder path made safe: parts trimmed, empty ones dropped, each at most 60 characters, at most 8 deep. "/" parts
/// the path; a part can't hold one.
#[must_use]
pub fn clean_folder(folder: &str) -> String {
    folder
        .split('/')
        .map(|p| p.trim().chars().filter(|c| !c.is_control()).take(MAX_FOLDER_PART).collect::<String>())
        .map(|p| p.trim().to_owned())
        .filter(|p| !p.is_empty())
        .take(MAX_FOLDER_DEPTH)
        .collect::<Vec<_>>()
        .join("/")
}

/// Whether `folder` is `parent` or inside it.
fn within(folder: &str, parent: &str) -> bool {
    folder == parent || folder.strip_prefix(parent).is_some_and(|rest| rest.starts_with('/'))
}

pub struct Bookmarks {
    file: PathBuf,
    entries: Vec<Bookmark>,
    clock: Box<dyn Fn() -> i64 + Send>,
}

impl Bookmarks {
    pub fn open(file: PathBuf, clock: Box<dyn Fn() -> i64 + Send>) -> Bookmarks {
        let mut b = Bookmarks { file, entries: Vec::new(), clock };
        b.load();
        b
    }

    pub fn has(&self, url: &str) -> bool {
        self.entries.iter().any(|e| e.url == url)
    }

    /// False when it cannot be saved: not a web page, or the limit is reached.
    pub fn add(&mut self, url: &str, title: &str) -> bool {
        if url.len() > MAX_URL || !is_web_url(url) {
            return false;
        }
        let title = clean_title(title, url, MAX_TITLE);
        if let Some(existing) = self.entries.iter_mut().find(|e| e.url == url) {
            existing.title = title;
        } else {
            if self.entries.len() >= MAX_BOOKMARKS {
                return false;
            }
            let order = self.next_order("");
            self.entries.insert(0, Bookmark { url: url.to_owned(), title, added: (self.clock)(), folder: String::new(), order });
        }
        self.save();
        true
    }

    pub fn remove(&mut self, url: &str) {
        let before = self.entries.len();
        self.entries.retain(|e| e.url != url);
        if self.entries.len() != before {
            self.save();
        }
    }

    /// Saves the page if it is not saved, removes it if it is. Returns whether it is saved afterwards.
    pub fn toggle(&mut self, url: &str, title: &str) -> bool {
        if self.has(url) {
            self.remove(url);
            return false;
        }
        self.add(url, title)
    }

    /// Pages brought in from another browser, keeping their dates. Pages already saved stay as they are.
    /// Returns how many were added; stops at the limit.
    pub fn import(&mut self, rows: &[Bookmark]) -> usize {
        let mut added = 0;
        for row in rows {
            if self.entries.len() >= MAX_BOOKMARKS {
                break;
            }
            if row.url.len() > MAX_URL || !is_web_url(&row.url) || self.has(&row.url) {
                continue;
            }
            let title = clean_title(&row.title, &row.url, MAX_TITLE);
            let folder = clean_folder(&row.folder);
            self.entries.push(Bookmark { url: row.url.clone(), title, added: row.added, folder, order: row.order });
            added += 1;
        }
        if added > 0 {
            self.entries.sort_by_key(|e| std::cmp::Reverse(e.added));
            self.save();
        }
        added
    }

    /// Everything saved becomes `rows`, as another computer left it after a sync: same rules as loading the file.
    /// Returns whether anything changed.
    pub fn replace(&mut self, rows: &[Bookmark]) -> bool {
        let mut next: Vec<Bookmark> = Vec::new();
        for row in rows {
            if row.url.len() > MAX_URL || !is_web_url(&row.url) || next.iter().any(|e| e.url == row.url) {
                continue;
            }
            next.push(Bookmark { url: row.url.clone(), title: row.title.chars().take(MAX_TITLE).collect(), added: row.added, folder: clean_folder(&row.folder), order: row.order });
        }
        next.sort_by_key(|e| std::cmp::Reverse(e.added));
        next.truncate(MAX_BOOKMARKS);
        if next == self.entries {
            return false;
        }
        self.entries = next;
        self.save();
        true
    }

    pub fn list(&self, limit: usize) -> Vec<Bookmark> {
        self.entries.iter().take(limit).cloned().collect()
    }

    /// The folders that hold a bookmark, and the folders above them, sorted; the bar always.
    pub fn folders(&self) -> Vec<String> {
        let mut out = std::collections::BTreeSet::new();
        out.insert(BAR.to_owned());
        for e in &self.entries {
            let mut path = String::new();
            for part in e.folder.split('/').filter(|p| !p.is_empty()) {
                if !path.is_empty() {
                    path.push('/');
                }
                path.push_str(part);
                out.insert(path.clone());
            }
        }
        out.into_iter().collect()
    }

    /// The bookmarks directly in `folder`, in their order.
    pub fn in_folder(&self, folder: &str) -> Vec<Bookmark> {
        let mut rows: Vec<Bookmark> = self.entries.iter().filter(|e| e.folder == folder).cloned().collect();
        rows.sort_by_key(|e| (e.order, std::cmp::Reverse(e.added)));
        rows
    }

    fn next_order(&self, folder: &str) -> i64 {
        self.entries.iter().filter(|e| e.folder == folder).map(|e| e.order).max().map_or(0, |m| m + 1)
    }

    /// Puts the page in `folder`, before the page `before` there (or at the end). False when it isn't saved.
    pub fn place(&mut self, url: &str, folder: &str, before: Option<&str>) -> bool {
        let folder = clean_folder(folder);
        if !self.has(url) {
            return false;
        }
        let mut rows: Vec<String> = self.in_folder(&folder).into_iter().map(|e| e.url).filter(|u| u != url).collect();
        let at = before.and_then(|b| rows.iter().position(|u| u == b)).unwrap_or(rows.len());
        rows.insert(at, url.to_owned());
        for (i, u) in rows.iter().enumerate() {
            if let Some(e) = self.entries.iter_mut().find(|e| e.url == *u) {
                e.folder.clone_from(&folder);
                e.order = i as i64;
            }
        }
        self.save();
        true
    }

    /// A new name for a saved page. False when it isn't saved.
    pub fn rename(&mut self, url: &str, title: &str) -> bool {
        let Some(e) = self.entries.iter_mut().find(|e| e.url == url) else { return false };
        e.title = clean_title(title, url, MAX_TITLE);
        self.save();
        true
    }

    /// Renames a folder (or moves it, given a path), with the folders inside it. The bar keeps its name. Returns how
    /// many pages moved.
    pub fn rename_folder(&mut self, from: &str, to: &str) -> usize {
        let (from, to) = (clean_folder(from), clean_folder(to));
        if from.is_empty() || to.is_empty() || from == BAR || within(&to, &from) {
            return 0;
        }
        let mut moved = 0;
        for e in &mut self.entries {
            if within(&e.folder, &from) {
                e.folder = clean_folder(&format!("{to}{}", &e.folder[from.len()..]));
                moved += 1;
            }
        }
        if moved > 0 {
            self.save();
        }
        moved
    }

    /// Removes a folder, the folders inside it and the pages in them. Returns how many pages went.
    pub fn remove_folder(&mut self, folder: &str) -> usize {
        let folder = clean_folder(folder);
        if folder.is_empty() {
            return 0;
        }
        let before = self.entries.len();
        self.entries.retain(|e| !within(&e.folder, &folder));
        let gone = before - self.entries.len();
        if gone > 0 {
            self.save();
        }
        gone
    }

    pub fn search(&self, query: &str, limit: usize) -> Vec<Bookmark> {
        self.entries.iter().filter(|e| matches(query, &e.title, &e.url)).take(limit).cloned().collect()
    }

    fn load(&mut self) {
        let Some(Value::Array(rows)) = read_json(&self.file) else { return };
        for row in rows {
            let (Some(url), Some(title), Some(added)) = (row.get("url").and_then(Value::as_str), row.get("title").and_then(Value::as_str), row.get("added").and_then(Value::as_f64)) else { continue };
            if url.len() > MAX_URL || !is_web_url(url) || !added.is_finite() || self.has(url) {
                continue;
            }
            let folder = clean_folder(row.get("folder").and_then(Value::as_str).unwrap_or(""));
            let order = row.get("order").and_then(Value::as_i64).unwrap_or(0);
            self.entries.push(Bookmark { url: url.to_owned(), title: title.chars().take(MAX_TITLE).collect(), added: added as i64, folder, order });
        }
        self.entries.sort_by_key(|e| std::cmp::Reverse(e.added));
        self.entries.truncate(MAX_BOOKMARKS);
    }

    fn save(&self) {
        let rows: Vec<Value> = self.entries.iter().map(Bookmark::to_json).collect();
        write_json(&self.file, &Value::Array(rows));
    }
}
