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

/// Chromium features turned off, for web pages and Mobius's own window alike. Added to the `disable-features` Chromium already has (`with_features_off`), never in
/// place of it: CEF's own value replaced is what hangs the start.
pub const OFF_FEATURES: [&str; 6] = [
    // AI Mode's eligibility check with Google (`www.google.com/async/folae`), sent at every start whatever the search
    // engine.
    "AimServerEligibilityEnabled",
    "AimServerRequestOnStartupEnabled",
    // What the fields of each form are called (hashed), sent to `content-autofill.googleapis.com` to ask what they are
    // for: any page with a form did, Mobius's own window included. Filling in works from the page itself without it.
    "AutofillServerCommunication",
    // Translate's page-language model, fetched from `www.gstatic.com` with a report to Google about it. Each profile
    // asks for it unless both are off, even with Translate itself off (`QUIET_PREFS`).
    "TranslateRankerQuery",
    "TranslateRankerEnforcement",
    // Drawing an animated background color off the main thread: in Chromium 156 it ends the page's process
    // (STATUS_BREAKPOINT) when the theme changes after one has run. Such animations run the plain way instead.
    "CompositeBGColorAnimation",
];

/// The folder of the profile Mobius's own window uses, inside Chromium's own beside the web pages' (`Default`): CEF
/// accepts no other place for a second profile.
pub const INTERFACE_PROFILE: &str = "interface";

/// A `disable-features` value with `OFF_FEATURES` added to what it already lists, each once.
#[must_use]
pub fn with_features_off(had: &str) -> String {
    let mut all: Vec<&str> = had.split(',').map(str::trim).filter(|f| !f.is_empty()).collect();
    for feature in OFF_FEATURES {
        if !all.contains(&feature) {
            all.push(feature);
        }
    }
    all.join(",")
}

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

/// Where Chromium's own search engine setting lives. Mobius's address bar does its own searching and never uses it, but
/// with Google there Chromium checks with Google in the background (AI Mode's eligibility, `www.google.com/async/folae`,
/// sent at every start, which Chromium skips for any other engine), and its new tab page loads Google's bar and doodles.
pub const SEARCH_ENGINE_PREF: (&str, &str) = ("default_search_provider_data", "template_url_data");

/// Chromium's search engine set to DuckDuckGo, in the shape Chromium keeps it (prepopulated engine 92).
#[must_use]
pub fn search_engine() -> Value {
    json!({ "short_name": "DuckDuckGo", "keyword": "duckduckgo.com", "url": "https://duckduckgo.com/?q={searchTerms}", "prepopulate_id": 92, "favicon_url": "https://duckduckgo.com/favicon.ico", "safe_for_autoreplace": true })
}

/// Whether the profile's own search engine is one Chromium would check with Google about: none set (Chromium's
/// default is Google) or a Google one.
fn searches_google(prefs: &Value) -> bool {
    let engine = &prefs[SEARCH_ENGINE_PREF.0][SEARCH_ENGINE_PREF.1];
    engine["url"].as_str().is_none_or(|url| url.to_ascii_lowercase().contains("google"))
}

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

/// Writes `QUIET_PREFS` into the Preferences files of the web pages' profile and of Mobius's own window before Chromium
/// starts, keeping every other setting. A new profile gets a file with only these; a file that is not JSON is left as
/// it is.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn quiet_profiles_on_disk(cache: &Path) {
    for profile in ["Default", INTERFACE_PROFILE] {
        quiet_profile(&cache.join(profile));
    }
}

fn quiet_profile(folder: &Path) {
    let path = folder.join("Preferences");
    let mut prefs = match std::fs::read_to_string(&path) {
        Ok(text) => match serde_json::from_str::<Value>(&text) {
            Ok(v) if v.is_object() => v,
            _ => return,
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => json!({}),
        Err(_) => return,
    };
    if !searches_google(&prefs) && QUIET_PREFS.iter().all(|(group, name, value)| prefs.get(group).and_then(|g| g.get(name)) == Some(&value.json())) {
        return;
    }
    let google = searches_google(&prefs);
    let Some(root) = prefs.as_object_mut() else { return };
    let quiet = QUIET_PREFS.iter().map(|(group, name, value)| (*group, *name, value.json()));
    let engine = google.then(|| (SEARCH_ENGINE_PREF.0, SEARCH_ENGINE_PREF.1, search_engine()));
    for (group, name, value) in quiet.chain(engine) {
        let entry = root.entry(group).or_insert_with(|| json!({}));
        if !entry.is_object() {
            *entry = json!({});
        }
        if let Some(g) = entry.as_object_mut() {
            g.insert(name.into(), value);
        }
    }
    let Ok(text) = serde_json::to_string(&prefs) else { return };
    let _ = mobius_save::whole(&path, text);
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn the_profile_is_quietened_keeping_everything_else() {
        let dir = std::env::temp_dir().join(format!("mobius-bubble-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        quiet_profiles_on_disk(&dir);
        let read = || serde_json::from_str::<Value>(&std::fs::read_to_string(dir.join("Default").join("Preferences")).unwrap()).unwrap();
        let fresh = read();
        assert_eq!(fresh["download_bubble"], json!({ "partial_view_enabled": false }), "a new profile");
        assert_eq!(fresh["translate"]["enabled"], false);
        assert_eq!(fresh["net"]["network_prediction_options"], 2);
        assert_eq!(fresh["safebrowsing"], json!({ "enabled": true, "enhanced": false }), "Safe Browsing stays on");
        assert_eq!(fresh["default_search_provider_data"]["template_url_data"]["keyword"], "duckduckgo.com", "not Google, which Chromium checks with at start");
        let window: Value = serde_json::from_str(&std::fs::read_to_string(dir.join(INTERFACE_PROFILE).join("Preferences")).unwrap()).unwrap();
        assert_eq!(window, fresh, "Mobius's own window is as quiet as the web pages");
        std::fs::write(dir.join("Default").join("Preferences"), r#"{"browser":{"x":1},"download_bubble":{"partial_view_enabled":true,"other":2},"translate":3}"#).unwrap();
        quiet_profiles_on_disk(&dir);
        let kept = read();
        assert_eq!(kept["browser"], json!({ "x": 1 }));
        assert_eq!(kept["download_bubble"], json!({ "partial_view_enabled": false, "other": 2 }));
        assert_eq!(kept["translate"], json!({ "enabled": false }), "a value that was not a group is replaced");
        std::fs::write(dir.join("Default").join("Preferences"), "not json").unwrap();
        quiet_profiles_on_disk(&dir);
        assert_eq!(std::fs::read_to_string(dir.join("Default").join("Preferences")).unwrap(), "not json", "left alone");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_search_engine_the_person_chose_that_is_not_google_is_kept() {
        let dir = std::env::temp_dir().join(format!("mobius-engine-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("Default")).unwrap();
        let read = || serde_json::from_str::<Value>(&std::fs::read_to_string(dir.join("Default").join("Preferences")).unwrap()).unwrap();
        std::fs::write(dir.join("Default").join("Preferences"), r#"{"default_search_provider_data":{"template_url_data":{"short_name":"Bing","keyword":"bing.com","url":"https://www.bing.com/search?q={searchTerms}"}}}"#).unwrap();
        quiet_profiles_on_disk(&dir);
        assert_eq!(read()["default_search_provider_data"]["template_url_data"]["keyword"], "bing.com");
        std::fs::write(dir.join("Default").join("Preferences"), r#"{"default_search_provider_data":{"template_url_data":{"short_name":"Google","keyword":"google.com","url":"{google:baseURL}search?q={searchTerms}"}}}"#).unwrap();
        quiet_profiles_on_disk(&dir);
        assert_eq!(read()["default_search_provider_data"]["template_url_data"]["keyword"], "duckduckgo.com", "Google is replaced");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn features_are_added_to_what_chromium_already_turns_off() {
        assert_eq!(with_features_off(""), "AimServerEligibilityEnabled,AimServerRequestOnStartupEnabled,AutofillServerCommunication,TranslateRankerQuery,TranslateRankerEnforcement,CompositeBGColorAnimation");
        assert_eq!(with_features_off("A, B"), "A,B,AimServerEligibilityEnabled,AimServerRequestOnStartupEnabled,AutofillServerCommunication,TranslateRankerQuery,TranslateRankerEnforcement,CompositeBGColorAnimation", "CEF's own stay first");
        assert_eq!(with_features_off("AimServerEligibilityEnabled,C"), "AimServerEligibilityEnabled,C,AimServerRequestOnStartupEnabled,AutofillServerCommunication,TranslateRankerQuery,TranslateRankerEnforcement,CompositeBGColorAnimation");
    }

    #[test]
    fn security_traffic_is_never_switched_off() {
        for kept in ["disable-background-networking", "disable-component-update", "safebrowsing-disable-auto-update", "disable-client-side-phishing-detection"] {
            assert!(!PRIVATE_SWITCHES.contains(&kept), "{kept} would turn off Safe Browsing or CRLSet updates");
        }
        assert!(PRIVATE_SWITCHES.iter().all(|s| !s.starts_with("disable-features") && !s.contains('=')), "plain switches only");
        assert!(OFF_FEATURES.iter().all(|f| !f.to_ascii_lowercase().contains("safebrowsing") && !f.contains("Component")), "nothing about security");
        assert!(!QUIET_PREFS.iter().any(|(g, n, v)| *g == "safebrowsing" && *n == "enabled" && *v != PrefValue::Bool(true)));
    }
}
