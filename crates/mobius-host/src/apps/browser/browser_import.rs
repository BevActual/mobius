//! Bringing bookmarks, history, search engines and open tabs over from Chrome, Edge or Brave, read from their profile folders on this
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
    /// It has search engines ("Web Data") and a saved session with open tabs.
    pub search: bool,
    pub tabs: bool,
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
            let (search, tabs) = (dir.join("Web Data").is_file(), session_file(&dir).is_some());
            if !bookmarks && !history && !search && !tabs {
                return None;
            }
            let name = names.get(&folder).and_then(|p| p.get("name")).and_then(Value::as_str).map(|n| n.chars().take(80).collect()).unwrap_or_else(|| folder.clone());
            Some(Profile { folder, name, bookmarks, history, search, tabs })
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

/// Every web page in a Bookmarks file, from the bookmarks bar, Other bookmarks and Mobile bookmarks, in their folders
/// ("Bookmarks bar/Work"; Other bookmarks are in none) and their order.
pub fn read_bookmarks(file: &Path) -> Result<Vec<Bookmark>, String> {
    let size = std::fs::metadata(file).map_err(|_| "This profile has no bookmarks.".to_owned())?.len();
    if size > MAX_BOOKMARKS_FILE {
        return Err("The bookmarks file is too large to read.".into());
    }
    let text = std::fs::read_to_string(file).map_err(|e| format!("Couldn't read the bookmarks: {e}"))?;
    let data: Value = serde_json::from_str(&text).map_err(|_| "The bookmarks file couldn't be read.".to_owned())?;
    let mut out = Vec::new();
    if let Some(roots) = data.get("roots").and_then(Value::as_object) {
        for (key, folder) in [("bookmark_bar", mobius_store::bookmarks::BAR), ("other", ""), ("synced", "Mobile bookmarks")] {
            if let Some(root) = roots.get(key) {
                walk(root, folder, &mut out, 0);
            }
        }
    }
    Ok(out)
}

fn walk(node: &Value, folder: &str, out: &mut Vec<Bookmark>, depth: usize) {
    if depth > 64 || out.len() >= MAX_ROWS {
        return;
    }
    match node.get("type").and_then(Value::as_str) {
        Some("url") => {
            let (Some(url), title) = (node.get("url").and_then(Value::as_str), node.get("name").and_then(Value::as_str).unwrap_or("")) else { return };
            let added = node.get("date_added").and_then(Value::as_str).and_then(|t| t.parse::<i64>().ok()).map_or(0, chromium_time_ms);
            out.push(Bookmark { url: url.to_owned(), title: title.to_owned(), added, folder: folder.to_owned(), order: out.len() as i64 });
        }
        Some("folder") if depth > 0 => {
            let name = node.get("name").and_then(Value::as_str).unwrap_or("").replace('/', "-");
            let inner = mobius_store::bookmarks::clean_folder(&format!("{folder}/{name}"));
            for child in node.get("children").and_then(Value::as_array).into_iter().flatten() {
                walk(child, &inner, out, depth + 1);
            }
        }
        _ => {
            for child in node.get("children").and_then(Value::as_array).into_iter().flatten() {
                walk(child, folder, out, depth + 1);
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

/// An extension installed from the Chrome Web Store, so it can be added again from the same page.
#[derive(Debug, Clone, PartialEq)]
pub struct Extension {
    pub id: String,
    pub name: String,
    pub enabled: bool,
}

/// Chromium's "installed from the store" location in a profile's preferences.
const FROM_STORE: i64 = 1;
const MAX_PREFS_FILE: u64 = 64 * 1024 * 1024;

/// The store extensions in a profile, by name. Built-in ones and ones loaded from a folder are left out.
pub fn read_extensions(profile: &Path) -> Vec<Extension> {
    let mut found: Vec<Extension> = Vec::new();
    for file in ["Secure Preferences", "Preferences"] {
        let path = profile.join(file);
        if !std::fs::metadata(&path).is_ok_and(|m| m.len() <= MAX_PREFS_FILE) {
            continue;
        }
        let Some(prefs) = std::fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) else { continue };
        let Some(settings) = prefs.pointer("/extensions/settings").and_then(Value::as_object) else { continue };
        for (id, ext) in settings {
            if found.len() >= 500 || !is_extension_id(id) || found.iter().any(|e| &e.id == id) {
                continue;
            }
            let store = ext.get("location").and_then(Value::as_i64) == Some(FROM_STORE) || ext.get("from_webstore").and_then(Value::as_bool) == Some(true);
            if !store || ext.get("was_installed_by_default").and_then(Value::as_bool) == Some(true) {
                continue;
            }
            let Some(name) = extension_name(profile, id, ext) else { continue };
            // Newer Chromium keeps disable reasons; older a state of 0 for off.
            let enabled = ext.get("state").and_then(Value::as_i64) != Some(0) && ext.get("disable_reasons").and_then(Value::as_array).is_none_or(|r| r.is_empty());
            found.push(Extension { id: id.clone(), name, enabled });
        }
    }
    found.sort_by_key(|e| e.name.to_lowercase());
    found
}

/// 32 letters a to p: the only shape Chromium gives an extension id.
fn is_extension_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| (b'a'..=b'p').contains(&b))
}

/// The name from the preferences, or else from the installed manifest, with a `__MSG_x__` name looked up in its
/// default language.
fn extension_name(profile: &Path, id: &str, ext: &Value) -> Option<String> {
    let manifest = match ext.get("manifest").filter(|m| m.get("name").is_some()) {
        Some(m) => m.clone(),
        None => {
            let version = ext.pointer("/manifest/version").or_else(|| ext.get("version")).and_then(Value::as_str).map(str::to_owned);
            let dir = profile.join("Extensions").join(id);
            let version_dir = match version {
                Some(v) if !v.contains(['/', '\\']) && !v.contains("..") => dir.join(v),
                _ => std::fs::read_dir(&dir).ok()?.flatten().map(|e| e.path()).find(|p| p.join("manifest.json").is_file())?,
            };
            let text = std::fs::read_to_string(version_dir.join("manifest.json")).ok()?;
            let mut m: Value = serde_json::from_str(&text).ok()?;
            m["_dir"] = json!(version_dir.to_string_lossy());
            m
        }
    };
    let raw = manifest.get("name").and_then(Value::as_str)?.trim().to_owned();
    let name = match raw.strip_prefix("__MSG_").and_then(|k| k.strip_suffix("__")) {
        Some(key) => {
            let dir = PathBuf::from(manifest.get("_dir").and_then(Value::as_str)?);
            let locale = manifest.get("default_locale").and_then(Value::as_str).filter(|l| l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')).unwrap_or("en");
            let text = std::fs::read_to_string(dir.join("_locales").join(locale).join("messages.json")).ok()?;
            let messages: Value = serde_json::from_str(&text).ok()?;
            let messages = messages.as_object()?;
            let hit = messages.iter().find(|(k, _)| k.eq_ignore_ascii_case(key))?;
            hit.1.get("message").and_then(Value::as_str)?.trim().to_owned()
        }
        None => raw,
    };
    (!name.is_empty()).then(|| name.chars().take(80).collect())
}

/// A search engine the other browser knows, with `{query}` where the words go.
#[derive(Debug, Clone, PartialEq)]
pub struct SearchEngine {
    pub name: String,
    /// What is typed before the words to use it, such as "yt"; empty when it has none.
    pub keyword: String,
    pub url: String,
    pub default: bool,
}

/// Chromium's search address in Mobius's form: `{searchTerms}` becomes `{query}`, and a query part that only fills in
/// Chromium's own `{google:…}` values is left out. None when the address needs something else Mobius doesn't have.
pub fn engine_url(url: &str) -> Option<String> {
    let (base, query) = url.split_once('?').map_or((url, None), |(b, q)| (b, Some(q)));
    if base.contains('{') && !base.contains("{searchTerms}") || base.contains("{google:") || !(base.starts_with("https://") || base.starts_with("http://")) {
        return None;
    }
    let kept: Vec<&str> = query.map(|q| q.split('&').filter(|part| !part.is_empty() && !(part.contains('{') && !part.contains("{searchTerms}"))).collect()).unwrap_or_default();
    let mut out = base.to_owned();
    if !kept.is_empty() {
        out.push('?');
        out.push_str(&kept.join("&"));
    }
    (out.contains("{searchTerms}") && out.len() <= 2048).then(|| out.replace("{searchTerms}", "{query}"))
}

/// The search engines in a profile: the default one first, then the others the person used or added. The "Web Data"
/// database is copied to `scratch` before it is read.
pub fn read_search_engines(profile: &Path, scratch: &Path) -> Result<Vec<SearchEngine>, String> {
    let file = profile.join("Web Data");
    let size = std::fs::metadata(&file).map_err(|_| "This profile has no search engines.".to_owned())?.len();
    if size > MAX_HISTORY_FILE {
        return Err("The search engines file is too large to read.".into());
    }
    let prefs = std::fs::metadata(profile.join("Preferences"))
        .ok()
        .filter(|m| m.len() <= MAX_PREFS_FILE)
        .and_then(|_| std::fs::read_to_string(profile.join("Preferences")).ok())
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .unwrap_or(Value::Null);
    let default_guid = prefs.pointer("/default_search_provider/guid").and_then(Value::as_str).unwrap_or("").to_owned();
    let default_data = prefs.pointer("/default_search_provider_data/template_url_data").cloned();
    std::fs::create_dir_all(scratch).map_err(|e| format!("Couldn't make a working folder: {e}"))?;
    let copy = scratch.join("WebData.copy");
    let rows = (|| {
        std::fs::copy(&file, &copy).map_err(|e| format!("Couldn't copy the search engines (is the browser busy with them?): {e}"))?;
        let db = rusqlite::Connection::open_with_flags(&copy, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX).map_err(|_| "The search engines couldn't be opened.".to_owned())?;
        let mut q = db
            .prepare("SELECT short_name, keyword, url, sync_guid, usage_count FROM keywords ORDER BY usage_count DESC, id LIMIT 500")
            .map_err(|_| "The search engines aren't in a form Mobius knows.".to_owned())?;
        let rows = q
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, Option<String>>(3)?.unwrap_or_default())))
            .map_err(|_| "The search engines couldn't be read.".to_owned())?;
        Ok::<_, String>(rows.flatten().collect::<Vec<_>>())
    })();
    let _ = std::fs::remove_file(&copy);
    let mut out: Vec<SearchEngine> = Vec::new();
    let mut add = |name: &str, keyword: &str, url: &str, default: bool, out: &mut Vec<SearchEngine>| {
        let Some(url) = engine_url(url) else { return };
        if out.iter().any(|e| e.url == url) {
            if default && let Some(e) = out.iter_mut().find(|e| e.url == url) { e.default = true; }
            return;
        }
        let keyword: String = keyword.trim().chars().take(40).collect();
        // Chromium names a site by its address when it found the search itself; those are kept as their keyword.
        out.push(SearchEngine { name: name.trim().chars().take(80).collect(), keyword, url, default });
    };
    if let Some(d) = &default_data {
        let field = |k: &str| d.get(k).and_then(Value::as_str).unwrap_or("");
        add(field("short_name"), field("keyword"), field("url"), true, &mut out);
    }
    for (name, keyword, url, guid) in rows? {
        add(&name, &keyword, &url, !default_guid.is_empty() && guid == default_guid, &mut out);
    }
    out.sort_by_key(|e| !e.default);
    if out.iter().filter(|e| e.default).count() > 1 {
        let mut seen = false;
        for e in &mut out { if e.default { e.default = !seen; seen = true; } }
    }
    Ok(out)
}

/// A tab the other browser had open.
#[derive(Debug, Clone, PartialEq)]
pub struct OpenTab {
    pub url: String,
    pub title: String,
    pub pinned: bool,
    /// Which of its windows, counted from 0 in the order they were made.
    pub window: usize,
}

/// The newest session file: `Sessions/Session_<time>` in current Chromium, `Current Session` in older ones.
fn session_file(profile: &Path) -> Option<PathBuf> {
    let newest = std::fs::read_dir(profile.join("Sessions"))
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.file_name().to_str().is_some_and(|n| n.starts_with("Session_")))
        .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path())))
        .max_by_key(|(t, _)| *t)
        .map(|(_, p)| p);
    newest.or_else(|| Some(profile.join("Current Session")).filter(|p| p.is_file()))
}

/// Reads Chromium's pickled values, each kept to four bytes.
struct Pickle<'a> {
    data: &'a [u8],
    at: usize,
}

impl<'a> Pickle<'a> {
    fn new(payload: &'a [u8]) -> Option<Self> {
        let size = u32::from_le_bytes(payload.get(0..4)?.try_into().ok()?) as usize;
        Some(Self { data: payload.get(4..4 + size.min(payload.len().saturating_sub(4)))?, at: 0 })
    }
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let out = self.data.get(self.at..self.at.checked_add(n)?)?;
        self.at += n.div_ceil(4) * 4;
        Some(out)
    }
    fn int(&mut self) -> Option<i32> {
        Some(i32::from_le_bytes(self.take(4)?.try_into().ok()?))
    }
    fn string(&mut self) -> Option<String> {
        let n = usize::try_from(self.int()?).ok()?;
        Some(String::from_utf8_lossy(self.take(n)?).into_owned())
    }
    fn string16(&mut self) -> Option<String> {
        let n = usize::try_from(self.int()?).ok()?;
        let bytes = self.take(n.checked_mul(2)?)?;
        Some(String::from_utf16_lossy(&bytes.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect::<Vec<_>>()))
    }
}

const MAX_SESSION_FILE: u64 = 64 * 1024 * 1024;

/// The tabs open in the browser's last session, window by window, from its session file. Closed tabs and windows,
/// and pop-ups and app windows, are left out. Pages that aren't on the web (settings, new tab) are left out too.
pub fn read_open_tabs(profile: &Path) -> Result<Vec<OpenTab>, String> {
    let file = session_file(profile).ok_or_else(|| "This profile has no open tabs saved.".to_owned())?;
    if std::fs::metadata(&file).map_err(|e| e.to_string())?.len() > MAX_SESSION_FILE {
        return Err("The open tabs file is too large to read.".into());
    }
    let bytes = std::fs::read(&file).map_err(|e| format!("Couldn't read the open tabs: {e}"))?;
    parse_session(&bytes)
}

#[derive(Default)]
struct TabState {
    window: i32,
    index: i32,
    pinned: bool,
    selected: Option<i32>,
    pages: std::collections::BTreeMap<i32, (String, String)>,
}

fn two_ints(p: &[u8]) -> Option<(i32, i32)> {
    Some((i32::from_le_bytes(p.get(0..4)?.try_into().ok()?), i32::from_le_bytes(p.get(4..8)?.try_into().ok()?)))
}

pub fn parse_session(bytes: &[u8]) -> Result<Vec<OpenTab>, String> {
    use std::collections::HashMap;
    if bytes.get(0..4) != Some(b"SNSS") {
        return Err("The open tabs aren't in a form Mobius knows.".into());
    }
    let version = bytes.get(4..8).and_then(|v| v.try_into().ok()).map(i32::from_le_bytes).unwrap_or(0);
    if version != 1 && version != 3 {
        return Err("The open tabs are kept encrypted, so Mobius can't read them.".into());
    }
    let mut tabs: HashMap<i32, TabState> = HashMap::new();
    let mut window_order: Vec<i32> = Vec::new();
    let mut normal: HashMap<i32, bool> = HashMap::new();
    let mut at = 8;
    while let Some(size) = bytes.get(at..at + 2).map(|s| u16::from_le_bytes([s[0], s[1]]) as usize) {
        at += 2;
        let Some(command) = bytes.get(at..at + size) else { break };
        at += size;
        let Some((&id, payload)) = command.split_first() else { continue };
        match id {
            // The tab's window.
            0 => if let Some((window, tab)) = two_ints(payload) {
                tabs.entry(tab).or_default().window = window;
                if !window_order.contains(&window) { window_order.push(window); }
            },
            // Its place in the window.
            2 => if let Some((tab, index)) = two_ints(payload) { tabs.entry(tab).or_default().index = index; },
            // A page in its history.
            6 => if let Some(mut p) = Pickle::new(payload) {
                let (Some(tab), Some(index), Some(url), Some(title)) = (p.int(), p.int(), p.string(), p.string16()) else { continue };
                tabs.entry(tab).or_default().pages.insert(index, (url, title));
            },
            // The page it shows.
            7 => if let Some((tab, index)) = two_ints(payload) { tabs.entry(tab).or_default().selected = Some(index); },
            // What kind of window: 0 is a normal one.
            9 => if let Some((window, kind)) = two_ints(payload) { normal.insert(window, kind == 0); },
            // Pinned or not.
            12 => if let (Some(tab), Some(&on)) = (payload.get(0..4).and_then(|b| b.try_into().ok()).map(i32::from_le_bytes), payload.get(4)) { tabs.entry(tab).or_default().pinned = on != 0; },
            // Closed tab, closed window.
            16 => if let Some(tab) = payload.get(0..4).and_then(|b| b.try_into().ok()).map(i32::from_le_bytes) { tabs.remove(&tab); },
            17 => if let Some(window) = payload.get(0..4).and_then(|b| b.try_into().ok()).map(i32::from_le_bytes) {
                tabs.retain(|_, t| t.window != window);
                window_order.retain(|w| *w != window);
            },
            _ => {}
        }
    }
    let mut out: Vec<(usize, bool, i32, OpenTab)> = tabs
        .into_values()
        .filter(|t| normal.get(&t.window).copied().unwrap_or(true))
        .filter_map(|t| {
            let window = window_order.iter().position(|w| *w == t.window)?;
            let (url, title) = t.selected.and_then(|i| t.pages.get(&i)).or_else(|| t.pages.values().next_back())?.clone();
            (url.starts_with("https://") || url.starts_with("http://")).then_some(())?;
            (url.len() <= 2048).then_some(())?;
            Some((window, !t.pinned, t.index, OpenTab { url, title: title.chars().take(200).collect(), pinned: t.pinned, window }))
        })
        .collect();
    out.sort_by_key(|(w, unpinned, index, _)| (*w, *unpinned, *index));
    Ok(out.into_iter().map(|(.., t)| t).take(500).collect())
}

/// What the window lists: each browser found on this computer with its profiles.
pub fn sources_json() -> Value {
    Value::Array(
        browsers()
            .into_iter()
            .filter_map(|b| {
                let found = profiles(&b.folder);
                (!found.is_empty()).then(|| json!({ "id": b.id, "name": b.name, "profiles": found.iter().map(|p| {
                    let extensions = read_extensions(&b.folder.join(&p.folder));
                    json!({ "folder": p.folder, "name": p.name, "bookmarks": p.bookmarks, "history": p.history, "search": p.search, "tabs": p.tabs, "extensions": extensions.iter().map(|e| json!({ "id": e.id, "name": e.name, "enabled": e.enabled })).collect::<Vec<_>>() })
                }).collect::<Vec<_>>() }))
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
    fn store_extensions_are_listed_by_name_and_the_rest_left_out() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        let (a, b, c, d) = ("a".repeat(32), "b".repeat(32), "c".repeat(32), "d".repeat(32));
        // b's name comes from its installed manifest, in its default language.
        let installed = p.join("Extensions").join(&b).join("1.2_0");
        std::fs::create_dir_all(installed.join("_locales").join("fr")).unwrap();
        std::fs::write(installed.join("manifest.json"), r#"{"name":"__MSG_appName__","default_locale":"fr"}"#).unwrap();
        std::fs::write(installed.join("_locales").join("fr").join("messages.json"), r#"{"appname":{"message":"Bloqueur"}}"#).unwrap();
        let prefs = json!({ "extensions": { "settings": {
            a.clone(): { "location": 1, "manifest": { "name": "Zed Tabs" }, "state": 1 },
            b.clone(): { "location": 1, "version": "1.2_0", "disable_reasons": [1] },
            c.clone(): { "location": 5, "manifest": { "name": "Built in" } },
            d.clone(): { "location": 4, "manifest": { "name": "Unpacked" } },
            "not-an-id": { "location": 1, "manifest": { "name": "Odd" } }
        }}});
        std::fs::write(p.join("Secure Preferences"), prefs.to_string()).unwrap();
        std::fs::write(p.join("Preferences"), json!({ "extensions": { "settings": { a.clone(): { "location": 1, "manifest": { "name": "Twice" } } } } }).to_string()).unwrap();
        assert_eq!(read_extensions(p), vec![
            Extension { id: b, name: "Bloqueur".into(), enabled: false },
            Extension { id: a, name: "Zed Tabs".into(), enabled: true },
        ]);
    }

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
        assert_eq!(found[0], Profile { folder: "Default".into(), name: "Work".into(), bookmarks: true, history: false, search: false, tabs: false });
        assert_eq!(found[1].name, "Profile 3", "no name given: the folder name");

        let b = read_bookmarks(&one.join("Bookmarks")).unwrap();
        assert_eq!(b.iter().map(|b| b.url.as_str()).collect::<Vec<_>>(), ["https://docs.example/", "https://inner.example/", "https://other.example/"]);
        assert_eq!(b[0].added, 1_704_067_200_000);
        assert_eq!(b[1].added, 0);
        // Folders and order come too: the bar's own, a folder inside it, Other bookmarks in none.
        assert_eq!(b.iter().map(|b| b.folder.as_str()).collect::<Vec<_>>(), ["Bookmarks bar", "Bookmarks bar/Deep", ""]);
        assert_eq!(b.iter().map(|b| b.order).collect::<Vec<_>>(), [0, 1, 2]);

        let scratch = dir.path().join("scratch");
        let h = read_history(&two.join("History"), &scratch).unwrap();
        assert_eq!(h.iter().map(|e| e.url.as_str()).collect::<Vec<_>>(), ["https://seen.example/", "https://older.example/"]);
        assert_eq!(h[0].visited, 1_704_067_200_000);
        assert_eq!(h[1].visited, 1_704_067_199_000);
        assert!(!scratch.join("History.copy").exists(), "the copy is removed");
        assert!(read_history(&one.join("History"), &scratch).is_err());
    }

    /// One session command: its size, its id, its payload.
    fn command(out: &mut Vec<u8>, id: u8, payload: &[u8]) {
        out.extend_from_slice(&((payload.len() + 1) as u16).to_le_bytes());
        out.push(id);
        out.extend_from_slice(payload);
    }
    fn ints(values: &[i32]) -> Vec<u8> {
        values.iter().flat_map(|v| v.to_le_bytes()).collect()
    }
    fn navigation(tab: i32, index: i32, url: &str, title: &str) -> Vec<u8> {
        let mut body = ints(&[tab, index, url.len() as i32]);
        body.extend_from_slice(url.as_bytes());
        body.resize(body.len().div_ceil(4) * 4, 0);
        body.extend_from_slice(&(title.encode_utf16().count() as i32).to_le_bytes());
        body.extend(title.encode_utf16().flat_map(u16::to_le_bytes));
        body.resize(body.len().div_ceil(4) * 4, 0);
        // What Chromium writes after the title (state, transition and so on) is not read.
        body.extend_from_slice(&ints(&[0, 0]));
        let mut out = (body.len() as u32).to_le_bytes().to_vec();
        out.extend(body);
        out
    }

    #[test]
    fn open_tabs_come_back_window_by_window_with_pinned_ones_first() {
        let mut f = b"SNSS".to_vec();
        f.extend_from_slice(&3i32.to_le_bytes());
        command(&mut f, 9, &ints(&[1, 0]));
        command(&mut f, 9, &ints(&[2, 1]));
        command(&mut f, 9, &ints(&[3, 0]));
        for (window, tab, index) in [(1, 10, 0), (1, 11, 1), (1, 12, 2), (2, 20, 0), (3, 30, 0), (1, 13, 3)] {
            command(&mut f, 0, &ints(&[window, tab]));
            command(&mut f, 2, &ints(&[tab, index]));
        }
        command(&mut f, 6, &navigation(10, 0, "https://a.example/", "A"));
        command(&mut f, 6, &navigation(11, 0, "https://old.example/", "Old"));
        command(&mut f, 6, &navigation(11, 1, "https://b.example/", "Bé ✓"));
        command(&mut f, 7, &ints(&[11, 1]));
        command(&mut f, 6, &navigation(12, 0, "chrome://settings/", "Settings"));
        command(&mut f, 6, &navigation(13, 0, "https://pinned.example/", "Pinned"));
        command(&mut f, 12, &[13, 0, 0, 0, 1, 0, 0, 0]);
        command(&mut f, 6, &navigation(20, 0, "https://popup.example/", "Pop-up"));
        command(&mut f, 6, &navigation(30, 0, "https://second.example/", "Second"));
        command(&mut f, 6, &navigation(14, 0, "https://closed.example/", "Closed"));
        command(&mut f, 0, &ints(&[1, 14]));
        command(&mut f, 16, &[14, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        let tabs = parse_session(&f).unwrap();
        assert_eq!(
            tabs.iter().map(|t| (t.url.as_str(), t.title.as_str(), t.pinned, t.window)).collect::<Vec<_>>(),
            [("https://pinned.example/", "Pinned", true, 0), ("https://a.example/", "A", false, 0), ("https://b.example/", "Bé ✓", false, 0), ("https://second.example/", "Second", false, 2)]
        );
        // A cut-off file gives what was read before the cut.
        assert!(parse_session(&f[..f.len() - 5]).is_ok());
        let mut encrypted = b"SNSS".to_vec();
        encrypted.extend_from_slice(&4i32.to_le_bytes());
        assert!(parse_session(&encrypted).unwrap_err().contains("encrypted"));
        assert!(parse_session(b"nope").is_err());
    }

    #[test]
    fn search_addresses_keep_only_what_mobius_can_fill() {
        assert_eq!(engine_url("https://duckduckgo.com/?q={searchTerms}").as_deref(), Some("https://duckduckgo.com/?q={query}"));
        assert_eq!(
            engine_url("{google:baseURL}search?q={searchTerms}&{google:RLZ}{google:originalQueryForSuggestion}ie={inputEncoding}").as_deref(),
            None,
            "Chromium's own base address can't be filled"
        );
        assert_eq!(engine_url("https://www.youtube.com/results?search_query={searchTerms}&page={startPage?}&utm_source=opensearch").as_deref(), Some("https://www.youtube.com/results?search_query={query}&utm_source=opensearch"));
        assert_eq!(engine_url("https://en.wikipedia.org/wiki/Special:Search/{searchTerms}").as_deref(), Some("https://en.wikipedia.org/wiki/Special:Search/{query}"));
        assert_eq!(engine_url("https://example.com/"), None, "no place for the words");
        assert_eq!(engine_url("javascript:alert('{searchTerms}')"), None);
    }

    #[test]
    fn reads_the_default_search_engine_and_site_searches() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        let db = rusqlite::Connection::open(p.join("Web Data")).unwrap();
        db.execute_batch("CREATE TABLE keywords (id INTEGER PRIMARY KEY, short_name TEXT, keyword TEXT, url TEXT, sync_guid TEXT, usage_count INTEGER);").unwrap();
        db.execute_batch("INSERT INTO keywords (short_name, keyword, url, sync_guid, usage_count) VALUES
            ('Google', 'google.com', '{google:baseURL}search?q={searchTerms}', 'g', 9),
            ('YouTube', 'yt', 'https://www.youtube.com/results?search_query={searchTerms}', 'y', 5),
            ('Kagi', 'k', 'https://kagi.com/search?q={searchTerms}', 'kagi', 1),
            ('Kagi again', 'k2', 'https://kagi.com/search?q={searchTerms}', 'k2', 0);").unwrap();
        drop(db);
        std::fs::write(p.join("Preferences"), r#"{"default_search_provider":{"guid":"kagi"}}"#).unwrap();
        let found = read_search_engines(p, &p.join("scratch")).unwrap();
        assert_eq!(
            found.iter().map(|e| (e.name.as_str(), e.keyword.as_str(), e.default)).collect::<Vec<_>>(),
            [("Kagi", "k", true), ("YouTube", "yt", false)]
        );
        assert_eq!(found[0].url, "https://kagi.com/search?q={query}");
        assert!(!p.join("scratch").join("WebData.copy").exists());
    }
}
