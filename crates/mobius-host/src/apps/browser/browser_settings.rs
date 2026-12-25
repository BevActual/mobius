//! The Browser's own settings (Settings › Browser › Privacy and Downloads, docs/design/main-browser.md step 5): what a
//! person expects to find in any browser's settings. Kept in `browser-settings.json`. Most are Chromium profile
//! settings, which the shell writes into the profile before Chromium starts and sets again while it runs where Chromium
//! takes them (`chromium_prefs`); the download folder and "ask where to save" are Mobius's own, as it saves downloads.
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// Zoom factors offered as the default page zoom, as Chrome offers them.
pub const ZOOMS: [f64; 13] = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0];
/// The most sites kept where adverts are allowed; the oldest leave first.
const MAX_SITES: usize = 500;
/// The most spelling languages kept.
const MAX_LANGUAGES: usize = 8;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BrowserSettings {
    /// Sites cannot read or set cookies inside pages of other sites (adverts, trackers).
    pub block_third_party_cookies: bool,
    /// Adverts and trackers in pages are not loaded (ad_block.rs).
    pub block_ads: bool,
    /// Sites where they are loaded all the same, by registered name (`news.example`).
    pub ads_allowed_on: Vec<String>,
    /// Pages are always loaded over https; a site without it shows a warning first.
    pub https_only: bool,
    /// Cookies, site data and cached files are cleared when Mobius closes (and at the next start, if it closed badly).
    pub clear_on_exit: bool,
    /// Where downloads are saved: `None` for the computer's Downloads folder.
    pub download_folder: Option<String>,
    /// Ask where to save each file, with the system's Save As box.
    pub ask_where_to_save: bool,
    /// Page zoom for sites without one of their own (1.0 is 100%).
    pub default_zoom: f64,
    /// Underline misspelled words in what is typed into pages.
    pub spellcheck: bool,
    /// The spelling languages (BCP 47, `en-US`); empty for the system's own language.
    pub spellcheck_languages: Vec<String>,
    /// Pages out of sight for a long time give their memory back, and load again when their tab is shown.
    pub rest_tabs: bool,
}

impl Default for BrowserSettings {
    fn default() -> Self {
        Self { block_third_party_cookies: false, block_ads: false, ads_allowed_on: Vec::new(), https_only: false, clear_on_exit: false, download_folder: None, ask_where_to_save: false, default_zoom: 1.0, spellcheck: true, spellcheck_languages: Vec::new(), rest_tabs: true }
    }
}

fn language_ok(tag: &str) -> bool {
    !tag.is_empty() && tag.len() <= 12 && tag.split('-').all(|p| !p.is_empty() && p.len() <= 8 && p.chars().all(|c| c.is_ascii_alphanumeric()))
}

/// A site's name as [`crate::apps::browser::ad_block::site_of`] gives it: a host, without a scheme, a path or spaces.
fn site_ok(site: &str) -> bool {
    !site.is_empty() && site.len() <= 253 && !site.chars().any(|c| c.is_whitespace() || c.is_control() || matches!(c, '/' | '?' | '#' | '@'))
}

impl BrowserSettings {
    /// What is kept in `file`, or the defaults; anything out of range is put back in it.
    #[must_use]
    pub fn open(file: &std::path::Path) -> Self {
        let read: Self = mobius_store::file::read_json(file).and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default();
        read.tidied()
    }

    pub fn save(&self, file: &std::path::Path) {
        mobius_store::file::write_json(file, &json!(self));
    }

    fn tidied(mut self) -> Self {
        if !ZOOMS.iter().any(|z| (z - self.default_zoom).abs() < 1e-6) {
            self.default_zoom = 1.0;
        }
        self.ads_allowed_on.retain(|s| site_ok(s));
        let extra = self.ads_allowed_on.len().saturating_sub(MAX_SITES);
        self.ads_allowed_on.drain(..extra);
        self.spellcheck_languages.retain(|l| language_ok(l));
        self.spellcheck_languages.dedup();
        self.spellcheck_languages.truncate(MAX_LANGUAGES);
        if self.download_folder.as_deref().is_some_and(|f| f.trim().is_empty() || !std::path::Path::new(f).is_absolute()) {
            self.download_folder = None;
        }
        self
    }

    /// Takes the fields `patch` names, refusing the whole patch when one is the wrong kind or out of range.
    pub fn patched(&self, patch: &Value) -> Result<Self, String> {
        let Value::Object(fields) = patch else { return Err("Expected settings.".into()) };
        let mut next = serde_json::to_value(self).map_err(|e| e.to_string())?;
        for (key, value) in fields {
            let ok = match key.as_str() {
                "blockThirdPartyCookies" | "blockAds" | "httpsOnly" | "clearOnExit" | "askWhereToSave" | "spellcheck" | "restTabs" => value.is_boolean(),
                "downloadFolder" => value.is_null() || value.as_str().is_some_and(|f| std::path::Path::new(f).is_absolute()),
                "defaultZoom" => value.as_f64().is_some_and(|z| ZOOMS.iter().any(|o| (o - z).abs() < 1e-6)),
                "adsAllowedOn" => value.as_array().is_some_and(|a| a.iter().all(|s| s.as_str().is_some_and(site_ok))),
                "spellcheckLanguages" => value.as_array().is_some_and(|a| a.len() <= MAX_LANGUAGES && a.iter().all(|l| l.as_str().is_some_and(language_ok))),
                _ => return Err(format!("There is no browser setting called {key}.")),
            };
            if !ok {
                return Err(format!("That is not a value for {key}."));
            }
            next[key] = value.clone();
        }
        Ok(serde_json::from_value::<Self>(next).map_err(|e| e.to_string())?.tidied())
    }

    /// Allows adverts on a site, or blocks them there again.
    #[must_use]
    pub fn with_ads_on(mut self, site: &str, allowed: bool) -> Self {
        self.ads_allowed_on.retain(|s| s != site);
        if allowed {
            self.ads_allowed_on.push(site.to_owned());
        }
        self.tidied()
    }

    /// The folder downloads go to, when one was chosen and still exists.
    #[must_use]
    pub fn download_dir(&self) -> Option<PathBuf> {
        self.download_folder.as_deref().map(PathBuf::from).filter(|p| p.is_dir())
    }

    /// Chromium profile settings these come to, by their dotted names in the profile's Preferences file.
    #[must_use]
    pub fn chromium_prefs(&self) -> Vec<(String, Value)> {
        // Chromium keeps zoom as a level: each step is a factor of 1.2. The default partition's key is "x".
        let level = self.default_zoom.ln() / 1.2_f64.ln();
        let level = if level.abs() < 1e-9 { 0.0 } else { level };
        vec![
            ("profile.cookie_controls_mode".into(), json!(if self.block_third_party_cookies { 1 } else { 0 })),
            ("profile.block_third_party_cookies".into(), json!(self.block_third_party_cookies)),
            ("https_only_mode_enabled".into(), json!(self.https_only)),
            ("browser.enable_spellchecking".into(), json!(self.spellcheck)),
            ("spellcheck.dictionaries".into(), json!(self.spellcheck_languages)),
            ("partition.default_zoom_level".into(), json!({ "x": level })),
        ]
    }
}

/// What "Clear browsing data" clears.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Clear {
    pub cookies: bool,
    pub cache: bool,
    pub history: bool,
}

impl Clear {
    #[must_use]
    pub fn from_json(v: &Value) -> Self {
        let on = |k: &str| v[k].as_bool().unwrap_or(false);
        Self { cookies: on("cookies"), cache: on("cache"), history: on("history") }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_start_as_a_browser_has_them_and_are_kept() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("browser-settings.json");
        let s = BrowserSettings::open(&file);
        assert_eq!(s, BrowserSettings::default());
        assert!(s.spellcheck && !s.https_only && (s.default_zoom - 1.0).abs() < 1e-9);
        let next = s.patched(&json!({ "httpsOnly": true, "defaultZoom": 1.25, "spellcheckLanguages": ["en-GB", "fr"] })).unwrap();
        next.save(&file);
        assert_eq!(BrowserSettings::open(&file), next);
    }

    #[test]
    fn a_patch_with_a_wrong_value_changes_nothing() {
        let s = BrowserSettings::default();
        assert!(s.patched(&json!({ "httpsOnly": "yes" })).is_err());
        assert!(s.patched(&json!({ "defaultZoom": 1.3 })).is_err(), "not one of the zooms offered");
        assert!(s.patched(&json!({ "spellcheckLanguages": ["en US"] })).is_err());
        assert!(s.patched(&json!({ "downloadFolder": "relative/path" })).is_err());
        assert!(s.patched(&json!({ "adsAllowedOn": ["https://news.example/"] })).is_err());
        assert_eq!(s.patched(&json!({ "blockAds": true, "adsAllowedOn": ["news.example"] })).unwrap().ads_allowed_on, ["news.example"]);
        assert!(s.patched(&json!({ "nope": true })).is_err());
        assert!(s.patched(&json!([1])).is_err());
        let cleared = s.patched(&json!({ "downloadFolder": null, "askWhereToSave": true })).unwrap();
        assert!(cleared.ask_where_to_save && cleared.download_folder.is_none());
    }

    #[test]
    fn a_kept_file_that_is_out_of_range_is_put_right() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("browser-settings.json");
        std::fs::write(&file, r#"{"defaultZoom":7,"spellcheckLanguages":["en","bad tag",""],"downloadFolder":"rel","httpsOnly":true}"#).unwrap();
        let s = BrowserSettings::open(&file);
        assert!((s.default_zoom - 1.0).abs() < 1e-9);
        assert_eq!(s.spellcheck_languages, vec!["en".to_owned()]);
        assert_eq!(s.download_folder, None);
        assert!(s.https_only);
    }

    #[test]
    fn they_come_to_chromium_profile_settings() {
        let s = BrowserSettings { block_third_party_cookies: true, https_only: true, default_zoom: 1.2_f64.powi(2), spellcheck: false, ..BrowserSettings::default() };
        let prefs: std::collections::HashMap<String, Value> = s.chromium_prefs().into_iter().collect();
        assert_eq!(prefs["profile.cookie_controls_mode"], 1);
        assert_eq!(prefs["https_only_mode_enabled"], true);
        assert_eq!(prefs["browser.enable_spellchecking"], false);
        assert!((prefs["partition.default_zoom_level"]["x"].as_f64().unwrap() - 2.0).abs() < 1e-9);
        let plain: std::collections::HashMap<String, Value> = BrowserSettings::default().chromium_prefs().into_iter().collect();
        assert_eq!(plain["partition.default_zoom_level"]["x"], 0.0);
        assert_eq!(plain["profile.cookie_controls_mode"], 0);
    }

    #[test]
    fn clear_reads_what_was_ticked() {
        assert_eq!(Clear::from_json(&json!({ "cookies": true, "history": true })), Clear { cookies: true, cache: false, history: true });
        assert_eq!(Clear::from_json(&Value::Null), Clear::default());
    }
}
