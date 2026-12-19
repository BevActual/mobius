//! Bringing bookmarks and history over from Chrome, Edge or Brave, read from their profile folders on this
//! computer. Nothing is changed in the other browser: its history database is copied before it is read, since
//! the browser keeps it locked while it runs.
use std::path::{Path, PathBuf};

use mobius_store::bookmarks::Bookmark;
use mobius_store::history::Entry;
use serde_json::{Value, json};

/// Microseconds between 1601-01-01 (Chromium's clock) and 1970-01-01.
const EPOCH_GAP_US: i64 = 11_644_473_600_000_000;
/// More than either store keeps, so the newest always make it in.
const MAX_ROWS: usize = 5000;
/// A Bookmarks file bigger than this is not read.
const MAX_BOOKMARKS_FILE: u64 = 32 * 1024 * 1024;
const MAX_HISTORY_FILE: u64 = 1024 * 1024 * 1024;

/// The browsers Mobius knows how to read: (id, name, where its "User Data" folder is under the root).
pub struct Browser {
    pub id: &'static str,
    pub name: &'static str,
    pub folder: PathBuf,
}

/// Where each browser keeps its profiles on this system.
pub fn browsers() -> Vec<Browser> {
    let mut list = Vec::new();
    let mut push = |id, name, folder: Option<PathBuf>| {
        if let Some(folder) = folder {
            list.push(Browser { id, name, folder });
        }
    };
    if cfg!(windows) {
        let local = dirs::data_local_dir();
        push("chrome", "Google Chrome", local.as_ref().map(|d| d.join("Google").join("Chrome").join("User Data")));
        push("edge", "Microsoft Edge", local.as_ref().map(|d| d.join("Microsoft").join("Edge").join("User Data")));
        push("brave", "Brave", local.as_ref().map(|d| d.join("BraveSoftware").join("Brave-Browser").join("User Data")));
    } else if cfg!(target_os = "macos") {
        let support = dirs::data_dir();
        push("chrome", "Google Chrome", support.as_ref().map(|d| d.join("Google").join("Chrome")));
        push("edge", "Microsoft Edge", support.as_ref().map(|d| d.join("Microsoft Edge")));
        push("brave", "Brave", support.as_ref().map(|d| d.join("BraveSoftware").join("Brave-Browser")));
    } else {
        let config = dirs::config_dir();
        push("chrome", "Google Chrome", config.as_ref().map(|d| d.join("google-chrome")));
        push("chromium", "Chromium", config.as_ref().map(|d| d.join("chromium")));
        push("edge", "Microsoft Edge", config.as_ref().map(|d| d.join("microsoft-edge")));
        push("brave", "Brave", config.as_ref().map(|d| d.join("BraveSoftware").join("Brave-Browser")));
    }
    list
}

/// One profile that has something to bring over.
#[derive(Debug, Clone, PartialEq)]
pub struct Profile {
    /// The profile's folder name, such as "Default" or "Profile 2".
    pub folder: String,
    /// The name the person gave it in that browser.
    pub name: String,
    pub bookmarks: bool,
    pub history: bool,
}

/// The profiles in a browser's "User Data" folder, the way the browser itself names them.
pub fn profiles(user_data: &Path) -> Vec<Profile> {
    let names = std::fs::read_to_string(user_data.join("Local State"))
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .and_then(|v| v.pointer("/profile/info_cache").cloned())
        .unwrap_or(Value::Null);
    let Ok(read) = std::fs::read_dir(user_data) else { return Vec::new() };
    let mut found: Vec<Profile> = read
        .flatten()
        .filter_map(|entry| {
            let folder = entry.file_name().to_str()?.to_owned();
            if !is_profile_folder(&folder) {
                return None;
            }
            let dir = entry.path();
            let (bookmarks, history) = (dir.join("Bookmarks").is_file(), dir.join("History").is_file());
            if !bookmarks && !history {
                return None;
            }
            let name = names.get(&folder).and_then(|p| p.get("name")).and_then(Value::as_str).map(|n| n.chars().take(80).collect()).unwrap_or_else(|| folder.clone());
            Some(Profile { folder, name, bookmarks, history })
        })
        .collect();
    found.sort_by(|a, b| (a.folder != "Default").cmp(&(b.folder != "Default")).then_with(|| a.folder.cmp(&b.folder)));
    found
}

/// Only the folder names Chromium uses for profiles, so a name from the window can never point elsewhere.
pub fn is_profile_folder(name: &str) -> bool {
    name == "Default" || name.strip_prefix("Profile ").is_some_and(|n| !n.is_empty() && n.len() <= 4 && n.bytes().all(|b| b.is_ascii_digit()))
}

fn chromium_time_ms(us: i64) -> i64 {
    if us <= 0 { 0 } else { (us - EPOCH_GAP_US) / 1000 }
}

/// Every web page in a Bookmarks file, from the bookmarks bar, Other bookmarks and Mobile bookmarks.
/// Folders are flattened: Mobius keeps one list.
pub fn read_bookmarks(file: &Path) -> Result<Vec<Bookmark>, String> {
    let size = std::fs::metadata(file).map_err(|_| "This profile has no bookmarks.".to_owned())?.len();
    if size > MAX_BOOKMARKS_FILE {
        return Err("The bookmarks file is too large to read.".into());
    }
    let text = std::fs::read_to_string(file).map_err(|e| format!("Couldn't read the bookmarks: {e}"))?;
    let data: Value = serde_json::from_str(&text).map_err(|_| "The bookmarks file couldn't be read.".to_owned())?;
    let mut out = Vec::new();
    if let Some(roots) = data.get("roots").and_then(Value::as_object) {
        for key in ["bookmark_bar", "other", "synced"] {
            if let Some(root) = roots.get(key) {
                walk(root, &mut out, 0);
            }
        }
    }
    Ok(out)
}

fn walk(node: &Value, out: &mut Vec<Bookmark>, depth: usize) {
    if depth > 64 || out.len() >= MAX_ROWS {
        return;
    }
    match node.get("type").and_then(Value::as_str) {
        Some("url") => {
            let (Some(url), title) = (node.get("url").and_then(Value::as_str), node.get("name").and_then(Value::as_str).unwrap_or("")) else { return };
            let added = node.get("date_added").and_then(Value::as_str).and_then(|t| t.parse::<i64>().ok()).map_or(0, chromium_time_ms);
            out.push(Bookmark { url: url.to_owned(), title: title.to_owned(), added });
        }
        _ => {
            for child in node.get("children").and_then(Value::as_array).into_iter().flatten() {
                walk(child, out, depth + 1);
            }
        }
    }
}

/// The pages in a History database, newest visit first. The database is copied to `scratch` first.
pub fn read_history(file: &Path, scratch: &Path) -> Result<Vec<Entry>, String> {
    let size = std::fs::metadata(file).map_err(|_| "This profile has no history.".to_owned())?.len();
    if size > MAX_HISTORY_FILE {
        return Err("The history file is too large to read.".into());
    }
    std::fs::create_dir_all(scratch).map_err(|e| format!("Couldn't make a working folder: {e}"))?;
    let copy = scratch.join("History.copy");
    let rows = (|| {
        std::fs::copy(file, &copy).map_err(|e| format!("Couldn't copy the history (is the browser busy with it?): {e}"))?;
        let db = rusqlite::Connection::open_with_flags(&copy, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX).map_err(|_| "The history couldn't be opened.".to_owned())?;
        let mut q = db
            .prepare("SELECT url, title, last_visit_time FROM urls WHERE hidden = 0 AND last_visit_time > 0 ORDER BY last_visit_time DESC LIMIT ?1")
            .map_err(|_| "The history isn't in a form Mobius knows.".to_owned())?;
        let rows = q
            .query_map([MAX_ROWS as i64], |r| Ok(Entry { url: r.get::<_, String>(0)?, title: r.get::<_, Option<String>>(1)?.unwrap_or_default(), visited: chromium_time_ms(r.get(2)?) }))
            .map_err(|_| "The history couldn't be read.".to_owned())?;
        Ok::<_, String>(rows.flatten().collect::<Vec<_>>())
    })();
    let _ = std::fs::remove_file(&copy);
    rows
}

/// What the window lists: each browser found on this computer with its profiles.
pub fn sources_json() -> Value {
    Value::Array(
        browsers()
            .into_iter()
            .filter_map(|b| {
                let found = profiles(&b.folder);
                (!found.is_empty()).then(|| json!({ "id": b.id, "name": b.name, "profiles": found.iter().map(|p| json!({ "folder": p.folder, "name": p.name, "bookmarks": p.bookmarks, "history": p.history })).collect::<Vec<_>>() }))
            })
            .collect(),
    )
}

/// The profile folder for a browser id and profile folder name from the window, or why not.
pub fn profile_dir(browser: &str, folder: &str) -> Result<PathBuf, String> {
    if !is_profile_folder(folder) {
        return Err("That isn't a browser profile.".into());
    }
    let b = browsers().into_iter().find(|b| b.id == browser).ok_or_else(|| "Mobius can't read that browser.".to_owned())?;
    let dir = b.folder.join(folder);
    if dir.is_dir() { Ok(dir) } else { Err(format!("{} has no profile called {folder} on this computer.", b.name)) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn profile_names_never_leave_the_user_data_folder() {
        assert!(is_profile_folder("Default"));
        assert!(is_profile_folder("Profile 12"));
        for bad in ["", "..", "Profile ", "Profile ../x", "Profile 1/..", "System Profile", "Guest Profile", "Profile 99999"] {
            assert!(!is_profile_folder(bad), "{bad}");
        }
        assert!(profile_dir("chrome", "../Default").is_err());
        assert!(profile_dir("netscape", "Default").is_err());
    }

    #[test]
    fn reads_profiles_bookmarks_and_a_copy_of_history() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path().join("User Data");
        let one = data.join("Default");
        let two = data.join("Profile 3");
        std::fs::create_dir_all(&one).unwrap();
        std::fs::create_dir_all(&two).unwrap();
        std::fs::create_dir_all(data.join("Crashpad")).unwrap();
        std::fs::write(data.join("Local State"), r#"{"profile":{"info_cache":{"Default":{"name":"Work"}}}}"#).unwrap();
        // 2024-01-01T00:00:00Z in Chromium's clock.
        let t = (1_704_067_200_000i64 * 1000 + EPOCH_GAP_US).to_string();
        let bookmarks = json!({ "roots": {
            "bookmark_bar": { "type": "folder", "children": [
                { "type": "url", "name": "Docs", "url": "https://docs.example/", "date_added": t },
                { "type": "folder", "name": "Deep", "children": [ { "type": "url", "name": "Inner", "url": "https://inner.example/", "date_added": "0" } ] }
            ]},
            "other": { "type": "folder", "children": [ { "type": "url", "name": "Other", "url": "https://other.example/" } ] },
            "synced": { "type": "folder", "children": [] }
        }});
        std::fs::write(one.join("Bookmarks"), bookmarks.to_string()).unwrap();
        let db = rusqlite::Connection::open(two.join("History")).unwrap();
        db.execute_batch("CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT, title TEXT, visit_count INTEGER, typed_count INTEGER, last_visit_time INTEGER, hidden INTEGER);").unwrap();
        db.execute("INSERT INTO urls (url, title, last_visit_time, hidden) VALUES ('https://seen.example/', 'Seen', ?1, 0), ('https://hidden.example/', 'H', ?1, 1), ('https://older.example/', NULL, ?2, 0)", [t.parse::<i64>().unwrap(), t.parse::<i64>().unwrap() - 1_000_000]).unwrap();
        drop(db);

        let found = profiles(&data);
        assert_eq!(found.len(), 2, "folders without bookmarks or history are left out: {found:?}");
        assert_eq!(found[0], Profile { folder: "Default".into(), name: "Work".into(), bookmarks: true, history: false });
        assert_eq!(found[1].name, "Profile 3", "no name given: the folder name");

        let b = read_bookmarks(&one.join("Bookmarks")).unwrap();
        assert_eq!(b.iter().map(|b| b.url.as_str()).collect::<Vec<_>>(), ["https://docs.example/", "https://inner.example/", "https://other.example/"]);
        assert_eq!(b[0].added, 1_704_067_200_000);
        assert_eq!(b[1].added, 0);

        let scratch = dir.path().join("scratch");
        let h = read_history(&two.join("History"), &scratch).unwrap();
        assert_eq!(h.iter().map(|e| e.url.as_str()).collect::<Vec<_>>(), ["https://seen.example/", "https://older.example/"]);
        assert_eq!(h[0].visited, 1_704_067_200_000);
        assert_eq!(h[1].visited, 1_704_067_199_000);
        assert!(!scratch.join("History.copy").exists(), "the copy is removed");
        assert!(read_history(&one.join("History"), &scratch).is_err());
    }
}
