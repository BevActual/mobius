//! Chromium profile settings Mobius writes before Chromium starts.
use std::path::Path;

use serde_json::{Value, json};

/// Turns Chromium's own download bubble off in the profile's Preferences file before Chromium starts, keeping every
/// other setting. Chromium refuses the same change through its preference API in the signed build, while it reads the
/// file at start. A new profile gets a file with only this setting; a file that is not JSON is left as it is.
#[cfg_attr(not(all(feature = "cef", windows)), allow(dead_code))]
pub fn hide_download_bubble_on_disk(cache: &Path) {
    let folder = cache.join("Default");
    let path = folder.join("Preferences");
    let mut prefs = match std::fs::read_to_string(&path) {
        Ok(text) => match serde_json::from_str::<Value>(&text) {
            Ok(v) if v.is_object() => v,
            _ => return,
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => json!({}),
        Err(_) => return,
    };
    if prefs.pointer("/download_bubble/partial_view_enabled") == Some(&Value::Bool(false)) {
        return;
    }
    let Some(root) = prefs.as_object_mut() else { return };
    let bubble = root.entry("download_bubble").or_insert_with(|| json!({}));
    if !bubble.is_object() {
        *bubble = json!({});
    }
    if let Some(b) = bubble.as_object_mut() {
        b.insert("partial_view_enabled".into(), Value::Bool(false));
    }
    let Ok(text) = serde_json::to_string(&prefs) else { return };
    let temp = folder.join("Preferences.mobius-tmp");
    if std::fs::create_dir_all(&folder).is_ok() && std::fs::write(&temp, text).is_ok() && std::fs::rename(&temp, &path).is_err() {
        let _ = std::fs::remove_file(&temp);
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn the_download_bubble_is_turned_off_in_the_profile_keeping_everything_else() {
        let dir = std::env::temp_dir().join(format!("mobius-bubble-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        hide_download_bubble_on_disk(&dir);
        let read = || serde_json::from_str::<Value>(&std::fs::read_to_string(dir.join("Default").join("Preferences")).unwrap()).unwrap();
        assert_eq!(read(), json!({ "download_bubble": { "partial_view_enabled": false } }), "a new profile");
        std::fs::write(dir.join("Default").join("Preferences"), r#"{"browser":{"x":1},"download_bubble":{"partial_view_enabled":true,"other":2}}"#).unwrap();
        hide_download_bubble_on_disk(&dir);
        assert_eq!(read(), json!({ "browser": { "x": 1 }, "download_bubble": { "partial_view_enabled": false, "other": 2 } }));
        std::fs::write(dir.join("Default").join("Preferences"), "not json").unwrap();
        hide_download_bubble_on_disk(&dir);
        assert_eq!(std::fs::read_to_string(dir.join("Default").join("Preferences")).unwrap(), "not json", "left alone");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
