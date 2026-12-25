//! The Browser's bookmarks, history and open tabs, through the person's own Mobius server, as other browsers sync
//! them (docs/design/main-browser.md, piece 8). The stores stay where they are (`bookmarks.json`, `history.json` in
//! the profile); before each sync round they are written into the workspace's `browser` folder, which syncs like any
//! app's folder (sealed end to end, merged key by key), and after the round what came in is put back into the stores.
//!
//! - `browser/bookmarks.json` and `browser/history.json`: one key per page address. Only what changed here since the
//!   last round is written (the stores against what the last round left, `base`), so a page another computer added
//!   is never taken for one removed here.
//! - `browser/tabs/<device>.json`: the tabs open on each computer, by name, for "On your other computers".
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use mobius_store::bookmarks::Bookmark;
use mobius_store::history::Entry;
use serde_json::{Map, Value, json};

pub const FOLDER: &str = "browser";
const BASE: &str = "browser-sync-base.json";
/// At most this many open tabs are written for a computer, and this many other computers are listed.
const MAX_TABS: usize = 200;
const MAX_DEVICES: usize = 20;
const MAX_URL: usize = 2048;

/// One page as it is kept in the synced file: its title, its time (added or last visited), and for a bookmark its
/// folder and place there.
#[derive(Debug, Clone, PartialEq, Default)]
struct Page {
    title: String,
    at: i64,
    folder: String,
    order: i64,
}
type Pages = BTreeMap<String, Page>;

fn pages_of_bookmarks(rows: &[Bookmark]) -> Pages {
    rows.iter().map(|b| (b.url.clone(), Page { title: b.title.clone(), at: b.added, folder: b.folder.clone(), order: b.order })).collect()
}

fn pages_of_history(rows: &[Entry]) -> Pages {
    rows.iter().map(|e| (e.url.clone(), Page { title: e.title.clone(), at: e.visited, ..Page::default() })).collect()
}

fn read_pages(v: Option<&Value>, time: &str) -> Pages {
    let mut out = Pages::new();
    for (url, page) in v.and_then(Value::as_object).into_iter().flatten() {
        if url.len() > MAX_URL || !(url.starts_with("https://") || url.starts_with("http://")) {
            continue;
        }
        let title = page.get("title").and_then(Value::as_str).unwrap_or("").to_owned();
        let at = page.get(time).and_then(Value::as_i64).unwrap_or(0);
        let folder = page.get("folder").and_then(Value::as_str).unwrap_or("").to_owned();
        let order = page.get("order").and_then(Value::as_i64).unwrap_or(0);
        out.insert(url.clone(), Page { title, at, folder, order });
    }
    out
}

fn write_pages(pages: &Pages, time: &str) -> Value {
    Value::Object(
        pages
            .iter()
            .map(|(url, p)| {
                let mut v = json!({ "title": p.title, time: p.at });
                if !p.folder.is_empty() {
                    v["folder"] = json!(p.folder);
                }
                if p.order != 0 {
                    v["order"] = json!(p.order);
                }
                (url.clone(), v)
            })
            .collect::<Map<_, _>>(),
    )
}

fn read(path: &Path) -> Option<Value> {
    std::fs::read_to_string(path).ok().and_then(|t| serde_json::from_str(&t).ok())
}

/// Writes only when the text differs, so a quiet store makes no change to sync.
fn write_if_changed(path: &Path, value: &Value) -> Result<(), String> {
    let text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    if std::fs::read_to_string(path).ok().as_deref() == Some(text.as_str()) {
        return Ok(());
    }
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let part = path.with_extension("json.part");
    std::fs::write(&part, text).map_err(|e| e.to_string())?;
    std::fs::rename(&part, path).map_err(|e| e.to_string())
}

/// The synced file brought up to date with what changed here since `base`: pages added or changed here are written,
/// pages removed here are taken out, and everything else in the file (another computer's) is left as it is.
pub fn carried(file: &Pages, base: &Pages, here: &Pages) -> Pages {
    let mut out = file.clone();
    for (url, page) in here {
        if base.get(url) != Some(page) {
            out.insert(url.clone(), page.clone());
        }
    }
    for url in base.keys() {
        if !here.contains_key(url) {
            out.remove(url);
        }
    }
    out
}

/// What this computer had after the last round, and what the stores held when this round began.
pub struct Sync {
    root: PathBuf,
    state: PathBuf,
}

/// What a round's start saw in the stores: put back after the round only if the stores still hold it.
pub struct Started {
    pub bookmarks: Vec<Bookmark>,
    pub history: Option<Vec<Entry>>,
}

/// The tabs open on another computer.
#[derive(Debug, Clone, PartialEq)]
pub struct Elsewhere {
    pub device: String,
    pub name: String,
    pub at: i64,
    pub tabs: Vec<(String, String)>,
}

impl Sync {
    /// `root` is the workspace; `state` the profile's folder, where the last round's pages are kept.
    pub fn new(root: &Path, state: &Path) -> Self {
        Self { root: root.join(FOLDER), state: state.join(BASE) }
    }

    fn base(&self) -> (Pages, Pages) {
        let v = read(&self.state).unwrap_or(Value::Null);
        (read_pages(v.get("bookmarks"), "added"), read_pages(v.get("history"), "visited"))
    }

    /// Before a round: what changed in the stores goes into the synced files, and this computer's open tabs too.
    /// `history` is None when history is off here: then it is neither sent nor taken.
    pub fn send(&self, bookmarks: &[Bookmark], history: Option<&[Entry]>, device: &str, name: &str, tabs: &[(String, String)], now: i64) -> Result<(), String> {
        let (base_b, base_h) = self.base();
        let file_b = read_pages(read(&self.root.join("bookmarks.json")).as_ref(), "added");
        write_if_changed(&self.root.join("bookmarks.json"), &write_pages(&carried(&file_b, &base_b, &pages_of_bookmarks(bookmarks)), "added"))?;
        if let Some(history) = history {
            let file_h = read_pages(read(&self.root.join("history.json")).as_ref(), "visited");
            let mut next = carried(&file_h, &base_h, &pages_of_history(history));
            // The file keeps only as many as a store does: the oldest go, here and everywhere.
            if next.len() > mobius_store::history::MAX_ENTRIES {
                let mut by_time: Vec<(&String, i64)> = next.iter().map(|(u, p)| (u, p.at)).collect();
                by_time.sort_by_key(|(_, t)| std::cmp::Reverse(*t));
                let keep: std::collections::HashSet<String> = by_time.into_iter().take(mobius_store::history::MAX_ENTRIES).map(|(u, _)| u.clone()).collect();
                next.retain(|u, _| keep.contains(u));
            }
            write_if_changed(&self.root.join("history.json"), &write_pages(&next, "visited"))?;
        }
        if is_device(device) {
            let tabs: Vec<Value> = tabs
                .iter()
                .filter(|(url, _)| url.len() <= MAX_URL && (url.starts_with("https://") || url.starts_with("http://")))
                .take(MAX_TABS)
                .map(|(url, title)| json!({ "url": url, "title": title.chars().take(200).collect::<String>() }))
                .collect();
            let path = self.root.join("tabs").join(format!("{device}.json"));
            let before = read(&path);
            // The time changes only with the tabs, so an unchanged list sends nothing.
            let same = before.as_ref().and_then(|b| b.get("tabs")) == Some(&Value::Array(tabs.clone())) && before.as_ref().and_then(|b| b.get("name")).and_then(Value::as_str) == Some(name);
            let at = if same { before.as_ref().and_then(|b| b.get("at")).and_then(Value::as_i64).unwrap_or(now) } else { now };
            write_if_changed(&path, &json!({ "name": name.chars().take(60).collect::<String>(), "at": at, "tabs": tabs }))?;
        }
        Ok(())
    }

    /// After a round: the pages in the synced files, with what changed here since the last round carried onto them
    /// again (`bookmarks`, `history`: what `send` was given), which become the stores' and what the next round
    /// compares with. A computer's first round can take the server's files over its own, so nothing made here is lost
    /// that way: it goes out with the next round. `history` None leaves history alone.
    pub fn take(&self, bookmarks: &[Bookmark], history: Option<&[Entry]>) -> Result<(Vec<Bookmark>, Option<Vec<Entry>>), String> {
        let (base_b, base_h) = self.base();
        let file_b = read_pages(read(&self.root.join("bookmarks.json")).as_ref(), "added");
        let next_b = carried(&file_b, &base_b, &pages_of_bookmarks(bookmarks));
        if next_b != file_b {
            write_if_changed(&self.root.join("bookmarks.json"), &write_pages(&next_b, "added"))?;
        }
        let (kept_h, next_h) = match history {
            Some(history) => {
                let file_h = read_pages(read(&self.root.join("history.json")).as_ref(), "visited");
                let next = carried(&file_h, &base_h, &pages_of_history(history));
                if next != file_h {
                    write_if_changed(&self.root.join("history.json"), &write_pages(&next, "visited"))?;
                }
                (file_h, Some(next))
            }
            None => (base_h, None),
        };
        write_if_changed(&self.state, &json!({ "bookmarks": write_pages(&file_b, "added"), "history": write_pages(&kept_h, "visited") }))?;
        let bookmarks = next_b.into_iter().map(|(url, p)| Bookmark { url, title: p.title, added: p.at, folder: p.folder, order: p.order }).collect();
        let history = next_h.map(|h| h.into_iter().map(|(url, p)| Entry { url, title: p.title, visited: p.at }).collect());
        Ok((bookmarks, history))
    }

    /// The tabs open on the person's other computers, most recently changed first.
    pub fn elsewhere(&self, device: &str) -> Vec<Elsewhere> {
        let mut out: Vec<Elsewhere> = std::fs::read_dir(self.root.join("tabs"))
            .ok()
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let id = e.file_name().to_str()?.strip_suffix(".json")?.to_owned();
                if id == device || !is_device(&id) {
                    return None;
                }
                let v = read(&e.path())?;
                let tabs = v.get("tabs")?.as_array()?.iter().take(MAX_TABS).filter_map(|t| Some((t.get("url")?.as_str()?.to_owned(), t.get("title").and_then(Value::as_str).unwrap_or("").to_owned()))).filter(|(u, _)| u.starts_with("https://") || u.starts_with("http://")).collect::<Vec<_>>();
                Some(Elsewhere { device: id, name: v.get("name").and_then(Value::as_str).unwrap_or("Another computer").chars().take(60).collect(), at: v.get("at").and_then(Value::as_i64).unwrap_or(0), tabs })
            })
            .collect();
        out.sort_by_key(|e| std::cmp::Reverse(e.at));
        out.truncate(MAX_DEVICES);
        out
    }
}

/// A computer's id in this folder: 16 lowercase hex characters, so it can never name another path.
pub fn is_device(id: &str) -> bool {
    id.len() == 16 && id.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// This computer's id, made once and kept in the profile.
pub fn device_id(state: &Path) -> String {
    let file = state.join("browser-sync-device");
    if let Some(id) = std::fs::read_to_string(&file).ok().map(|t| t.trim().to_owned()).filter(|t| is_device(t)) {
        return id;
    }
    let mut bytes = [0u8; 8];
    let _ = getrandom::fill(&mut bytes);
    let id: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    let _ = std::fs::write(&file, &id);
    id
}

/// What this computer is called, for the list on the others.
pub fn device_name() -> String {
    let name = std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).unwrap_or_else(|_| gethostname::gethostname().to_string_lossy().into_owned());
    let name = name.trim();
    let name = name.strip_suffix(".local").unwrap_or(name);
    if name.is_empty() { "Another computer".to_owned() } else { name.chars().filter(|c| !c.is_control()).take(60).collect() }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn b(url: &str, title: &str, added: i64) -> Bookmark {
        Bookmark { url: url.into(), title: title.into(), added, ..Bookmark::default() }
    }

    #[test]
    fn a_page_added_elsewhere_is_never_taken_for_one_removed_here() {
        let p = |title: &str, at: i64| Page { title: title.into(), at, ..Page::default() };
        let file: Pages = [("https://there.example/".to_owned(), p("There", 5))].into();
        let base: Pages = [("https://gone.example/".to_owned(), p("Gone", 1)), ("https://same.example/".to_owned(), p("Same", 2))].into();
        let here: Pages = [("https://same.example/".to_owned(), p("Same, renamed", 2)), ("https://new.example/".to_owned(), p("New", 3))].into();
        let mut file = file;
        file.insert("https://gone.example/".into(), p("Gone", 1));
        let out = carried(&file, &base, &here);
        assert_eq!(out.keys().map(String::as_str).collect::<Vec<_>>(), ["https://new.example/", "https://same.example/", "https://there.example/"]);
        assert_eq!(out["https://same.example/"].title, "Same, renamed");
    }

    #[test]
    fn two_computers_end_with_each_others_bookmarks_and_removals() {
        // One synced folder stands for the server: both computers' rounds read and write it in turn.
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("workspace");
        let (one, two) = (Sync::new(&root, &dir.path().join("one")), Sync::new(&root, &dir.path().join("two")));
        std::fs::create_dir_all(dir.path().join("one")).unwrap();
        std::fs::create_dir_all(dir.path().join("two")).unwrap();
        let first = [b("https://a.example/", "A", 1), b("https://b.example/", "B", 2)];
        one.send(&first, None, "", "", &[], 0).unwrap();
        let (got_one, _) = one.take(&first, None).unwrap();
        assert_eq!(got_one.len(), 2);
        // The second computer had its own bookmark before it first synced: it stays, and the first two come in.
        let own = [b("https://c.example/", "C", 3)];
        two.send(&own, None, "", "", &[], 0).unwrap();
        let (got_two, _) = two.take(&own, None).unwrap();
        assert_eq!(got_two.iter().map(|x| x.url.as_str()).collect::<Vec<_>>(), ["https://a.example/", "https://b.example/", "https://c.example/"]);
        // The first removes B; the second, not having synced since, still sends what it has: B stays removed.
        let less = [b("https://a.example/", "A", 1)];
        one.send(&less, None, "", "", &[], 0).unwrap();
        let (now_one, _) = one.take(&less, None).unwrap();
        two.send(&got_two, None, "", "", &[], 0).unwrap();
        let (after, _) = two.take(&got_two, None).unwrap();
        assert_eq!(after.iter().map(|x| x.url.as_str()).collect::<Vec<_>>(), ["https://a.example/", "https://c.example/"]);
        // A bookmark moved into a folder on one is in that folder, at that place, on the other.
        let moved: Vec<Bookmark> = now_one.into_iter().map(|mut x| { if x.url == "https://c.example/" { x.folder = "Bookmarks bar/Work".into(); x.order = 3; } x }).collect();
        one.send(&moved, None, "", "", &[], 0).unwrap();
        one.take(&moved, None).unwrap();
        two.send(&after, None, "", "", &[], 0).unwrap();
        let (last, _) = two.take(&after, None).unwrap();
        let c = last.iter().find(|x| x.url == "https://c.example/").unwrap();
        assert_eq!((c.folder.as_str(), c.order), ("Bookmarks bar/Work", 3));
    }

    #[test]
    fn a_first_round_that_took_the_servers_file_keeps_what_was_made_here() {
        let dir = tempfile::tempdir().unwrap();
        let s = Sync::new(&dir.path().join("w"), dir.path());
        let mine = [b("https://mine.example/", "Mine", 1)];
        s.send(&mine, None, "", "", &[], 0).unwrap();
        // The round put the server's file in place of the one just written.
        std::fs::write(dir.path().join("w").join(FOLDER).join("bookmarks.json"), r#"{"https://theirs.example/":{"title":"Theirs","added":2}}"#).unwrap();
        let (got, _) = s.take(&mine, None).unwrap();
        assert_eq!(got.iter().map(|x| x.url.as_str()).collect::<Vec<_>>(), ["https://mine.example/", "https://theirs.example/"]);
        let file = std::fs::read_to_string(dir.path().join("w").join(FOLDER).join("bookmarks.json")).unwrap();
        assert!(file.contains("mine.example"), "it goes out with the next round");
    }

    #[test]
    fn history_stays_on_its_computer_while_it_is_off_there() {
        let dir = tempfile::tempdir().unwrap();
        let s = Sync::new(&dir.path().join("w"), dir.path());
        let visits = [Entry { url: "https://seen.example/".into(), title: "Seen".into(), visited: 9 }];
        s.send(&[], None, "", "", &[], 0).unwrap();
        assert!(!dir.path().join("w").join(FOLDER).join("history.json").exists());
        let (_, history) = s.take(&[], None).unwrap();
        assert!(history.is_none());
        s.send(&[], Some(&visits), "", "", &[], 0).unwrap();
        let (_, history) = s.take(&[], Some(&visits)).unwrap();
        assert_eq!(history.unwrap(), visits);
    }

    #[test]
    fn each_computer_lists_the_tabs_open_on_the_others() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("w");
        let s = Sync::new(&root, dir.path());
        let (here, there) = ("0123456789abcdef", "fedcba9876543210");
        s.send(&[], None, here, "Desk", &[("https://mine.example/".into(), "Mine".into())], 10).unwrap();
        s.send(&[], None, there, "Laptop", &[("https://theirs.example/".into(), "Theirs".into()), ("file:///C:/x".into(), "No".into())], 20).unwrap();
        // Unchanged tabs keep their time, so nothing new is sent.
        s.send(&[], None, there, "Laptop", &[("https://theirs.example/".into(), "Theirs".into())], 99).unwrap();
        let seen = s.elsewhere(here);
        assert_eq!(seen, vec![Elsewhere { device: there.into(), name: "Laptop".into(), at: 20, tabs: vec![("https://theirs.example/".into(), "Theirs".into())] }]);
        std::fs::write(root.join(FOLDER).join("tabs").join("..evil.json"), "{}").unwrap();
        assert_eq!(s.elsewhere(here).len(), 1);
        assert!(!is_device("../../x"));
        assert!(is_device(&device_id(dir.path())));
        assert_eq!(device_id(dir.path()), device_id(dir.path()), "made once");
    }
}
