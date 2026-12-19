//! Chromium profile settings Mobius writes before Chromium starts.
use std::path::Path;

use serde_json::{Value, json};

/// Chromium switches that stop background calls to Google which are not about security (docs/design/chromium-patches.md
/// item 2). Each is a plain switch: never `disable-features`, whose value would replace CEF's own and hang the start.
/// Kept on purpose: Safe Browsing (malware and phishing lists) and the component updater, which carries the certificate
/// revocation lists (CRLSets) and Safe Browsing's own data; `disable-background-networking` and `disable-component-update`
/// would turn those off too, so they are not here.
pub const PRIVATE_SWITCHES: [&str; 3] = [
    // Reports of how Google's own sites load, sent to Google.
    "disable-domain-reliability",
    // `<a ping>` beacons: a link click tells a third party.
    "no-pings",
    // The field trial ("variations") settings built into Chromium for testing; Mobius runs the plain defaults.
    "disable-field-trial-config",
];

/// Profile settings written before Chromium starts: Chromium's own download bubble off (Mobius has its Downloads list),
/// and the profile's background calls that are not about security off. Chromium refuses some of these through its
/// preference API in the signed build, while it reads the file at start.
pub const QUIET_PREFS: [(&str, &str, PrefValue); 9] = [
    ("download_bubble", "partial_view_enabled", PrefValue::Bool(false)),
    // Translate's page-language model and its "Translate this page?" bubble, which ask Google.
    ("translate", "enabled", PrefValue::Bool(false)),
    // Spelling suggestions from Google's online service (the spelling check on the device stays).
    ("spellcheck", "use_spelling_service", PrefValue::Bool(false)),
    // "Did you mean" error pages, from Google's link doctor.
    ("alternate_error_pages", "enabled", PrefValue::Bool(false)),
    // Search suggestions as the person types: Mobius's own address bar does this.
    ("search", "suggest_enabled", PrefValue::Bool(false)),
    // Pages fetched ahead "in case": off (2 is "never").
    ("net", "network_prediction_options", PrefValue::Int(2)),
    // The pages visited, sent to Google to "make searches and browsing better".
    ("url_keyed_anonymized_data_collection", "enabled", PrefValue::Bool(false)),
    // Safe Browsing stays on, at its standard level (enhanced sends every page visited).
    ("safebrowsing", "enabled", PrefValue::Bool(true)),
    ("safebrowsing", "enhanced", PrefValue::Bool(false)),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PrefValue {
    Bool(bool),
    Int(i64),
}

impl PrefValue {
    fn json(self) -> Value {
        match self {
            PrefValue::Bool(b) => Value::Bool(b),
            PrefValue::Int(i) => json!(i),
        }
    }
}

/// Writes `QUIET_PREFS` into the profile's Preferences file before Chromium starts, keeping every other setting. A new
/// profile gets a file with only these; a file that is not JSON is left as it is.
#[cfg_attr(not(all(feature = "cef", windows)), allow(dead_code))]
pub fn quiet_profile_on_disk(cache: &Path) {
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
    if QUIET_PREFS.iter().all(|(group, name, value)| prefs.get(group).and_then(|g| g.get(name)) == Some(&value.json())) {
        return;
    }
    let Some(root) = prefs.as_object_mut() else { return };
    for (group, name, value) in QUIET_PREFS {
        let entry = root.entry(group).or_insert_with(|| json!({}));
        if !entry.is_object() {
            *entry = json!({});
        }
        if let Some(g) = entry.as_object_mut() {
            g.insert(name.into(), value.json());
        }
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
    fn the_profile_is_quietened_keeping_everything_else() {
        let dir = std::env::temp_dir().join(format!("mobius-bubble-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        quiet_profile_on_disk(&dir);
        let read = || serde_json::from_str::<Value>(&std::fs::read_to_string(dir.join("Default").join("Preferences")).unwrap()).unwrap();
        let fresh = read();
        assert_eq!(fresh["download_bubble"], json!({ "partial_view_enabled": false }), "a new profile");
        assert_eq!(fresh["translate"]["enabled"], false);
        assert_eq!(fresh["net"]["network_prediction_options"], 2);
        assert_eq!(fresh["safebrowsing"], json!({ "enabled": true, "enhanced": false }), "Safe Browsing stays on");
        std::fs::write(dir.join("Default").join("Preferences"), r#"{"browser":{"x":1},"download_bubble":{"partial_view_enabled":true,"other":2},"translate":3}"#).unwrap();
        quiet_profile_on_disk(&dir);
        let kept = read();
        assert_eq!(kept["browser"], json!({ "x": 1 }));
        assert_eq!(kept["download_bubble"], json!({ "partial_view_enabled": false, "other": 2 }));
        assert_eq!(kept["translate"], json!({ "enabled": false }), "a value that was not a group is replaced");
        std::fs::write(dir.join("Default").join("Preferences"), "not json").unwrap();
        quiet_profile_on_disk(&dir);
        assert_eq!(std::fs::read_to_string(dir.join("Default").join("Preferences")).unwrap(), "not json", "left alone");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn security_traffic_is_never_switched_off() {
        for kept in ["disable-background-networking", "disable-component-update", "safebrowsing-disable-auto-update", "disable-client-side-phishing-detection"] {
            assert!(!PRIVATE_SWITCHES.contains(&kept), "{kept} would turn off Safe Browsing or CRLSet updates");
        }
        assert!(PRIVATE_SWITCHES.iter().all(|s| !s.starts_with("disable-features") && !s.contains('=')), "plain switches only");
        assert!(!QUIET_PREFS.iter().any(|(g, n, v)| *g == "safebrowsing" && *n == "enabled" && *v != PrefValue::Bool(true)));
    }
}
