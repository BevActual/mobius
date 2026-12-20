//! The Browser's settings (mobius_host::browser_settings) in Chromium's profile, on disk: written into the profile's
//! Preferences file before Chromium starts, and the person's cookies, site data and cached files removed while Chromium
//! is not running (clear on exit; Clear browsing data before Chromium has started).
#![cfg_attr(not(all(feature = "cef", windows)), allow(dead_code))]
use std::path::Path;

use serde_json::{Map, Value, json};

/// Sets each dotted name (`profile.cookie_controls_mode`) to its value in the profile's Preferences file, keeping
/// everything else. A file that is not JSON is left alone.
pub fn write_prefs_on_disk(cache: &Path, prefs: &[(String, Value)]) {
    let folder = cache.join("Default");
    let path = folder.join("Preferences");
    let mut root = match std::fs::read_to_string(&path) {
        Ok(text) => match serde_json::from_str::<Value>(&text) {
            Ok(v) if v.is_object() => v,
            _ => return,
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => json!({}),
        Err(_) => return,
    };
    let before = root.clone();
    for (name, value) in prefs {
        set_dotted(&mut root, name, value.clone());
    }
    if root == before {
        return;
    }
    let Ok(text) = serde_json::to_string(&root) else { return };
    let temp = folder.join("Preferences.mobius-tmp");
    if std::fs::create_dir_all(&folder).is_ok() && std::fs::write(&temp, text).is_ok() && std::fs::rename(&temp, &path).is_err() {
        let _ = std::fs::remove_file(&temp);
    }
}

fn set_dotted(root: &mut Value, name: &str, value: Value) {
    let mut at = root;
    let parts: Vec<&str> = name.split('.').collect();
    for part in &parts[..parts.len() - 1] {
        if !at.get(*part).is_some_and(Value::is_object)
            && let Some(o) = at.as_object_mut()
        {
            o.insert((*part).to_owned(), Value::Object(Map::new()));
        }
        let Some(next) = at.get_mut(*part) else { return };
        at = next;
    }
    if let (Some(o), Some(last)) = (at.as_object_mut(), parts.last()) {
        o.insert((*last).to_owned(), value);
    }
}

/// Where Chromium keeps cookies and what sites store (their storage, databases and service workers), in the profile.
const SITE_DATA: [&str; 11] = [
    "Network/Cookies",
    "Network/Cookies-journal",
    "Cookies",
    "Cookies-journal",
    "Local Storage",
    "Session Storage",
    "IndexedDB",
    "Service Worker",
    "File System",
    "WebStorage",
    "blob_storage",
];
/// Where Chromium keeps cached files.
const CACHED: [&str; 3] = ["Cache", "Code Cache", "GPUCache"];

/// Removes the profile's cookies and site data (`cookies`) and cached files (`cache`). Only while Chromium is not
/// running: it holds these files open. Extensions and their own settings stay. Returns what could not be removed.
pub fn clear_on_disk(cache_root: &Path, cookies: bool, cache: bool) -> Vec<String> {
    let profile = cache_root.join("Default");
    let mut left = Vec::new();
    let names = SITE_DATA.iter().filter(|_| cookies).chain(CACHED.iter().filter(|_| cache));
    for name in names {
        let path = profile.join(name);
        let gone = if path.is_dir() { std::fs::remove_dir_all(&path) } else if path.exists() { std::fs::remove_file(&path) } else { Ok(()) };
        if gone.is_err() {
            left.push((*name).to_owned());
        }
    }
    left
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn dotted_settings_go_into_the_profile_keeping_the_rest() {
        let dir = tempfile_dir("prefs");
        std::fs::create_dir_all(dir.join("Default")).unwrap();
        std::fs::write(dir.join("Default").join("Preferences"), r#"{"profile":{"name":"Me"},"partition":3}"#).unwrap();
        write_prefs_on_disk(&dir, &[("profile.cookie_controls_mode".into(), json!(1)), ("partition.default_zoom_level".into(), json!({ "x": 1.0 })), ("https_only_mode_enabled".into(), json!(true))]);
        let read: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("Default").join("Preferences")).unwrap()).unwrap();
        assert_eq!(read, json!({ "profile": { "name": "Me", "cookie_controls_mode": 1 }, "partition": { "default_zoom_level": { "x": 1.0 } }, "https_only_mode_enabled": true }));
        std::fs::write(dir.join("Default").join("Preferences"), "not json").unwrap();
        write_prefs_on_disk(&dir, &[("a.b".into(), json!(1))]);
        assert_eq!(std::fs::read_to_string(dir.join("Default").join("Preferences")).unwrap(), "not json");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn cookies_site_data_and_cache_are_cleared_and_extensions_stay() {
        let dir = tempfile_dir("clear");
        let p = dir.join("Default");
        for d in ["Network", "Local Storage/leveldb", "Cache/Cache_Data", "Extensions/abc", "Local Extension Settings/abc"] {
            std::fs::create_dir_all(p.join(d)).unwrap();
        }
        std::fs::write(p.join("Network").join("Cookies"), "x").unwrap();
        std::fs::write(p.join("Preferences"), "{}").unwrap();
        assert!(clear_on_disk(&dir, false, true).is_empty());
        assert!(!p.join("Cache").exists() && p.join("Network").join("Cookies").exists(), "only the cache");
        assert!(clear_on_disk(&dir, true, false).is_empty());
        assert!(!p.join("Network").join("Cookies").exists() && !p.join("Local Storage").exists());
        assert!(p.join("Extensions").join("abc").exists() && p.join("Local Extension Settings").exists() && p.join("Preferences").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn tempfile_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("mobius-cef-settings-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }
}
