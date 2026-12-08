//! Chrome extensions the engine has installed (from the Web Store or chrome://extensions), read from the profile's own
//! files: `Extensions/<id>/<version>/manifest.json`. Each comes with its name in the person's language where the
//! extension has one, its toolbar picture, and the page its toolbar button opens (its popup), when it has one.
use std::fs;
use std::path::{Path, PathBuf};

use base64::Engine as _;
use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Extension {
    pub id: String,
    pub name: String,
    pub version: String,
    /// The toolbar picture as a data: URL, when the extension has one we can show.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    /// The page the toolbar button opens, as a chrome-extension:// address.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub popup: Option<String>,
}

/// An extension's id is 32 letters a to p; anything else in the folder is not an extension.
fn is_id(name: &str) -> bool {
    name.len() == 32 && name.bytes().all(|b| (b'a'..=b'p').contains(&b))
}

/// Compares versions as Chrome writes them ("1.2.10" after "1.2.9").
fn version_key(v: &str) -> Vec<u64> {
    v.split(['.', '_']).map(|p| p.parse().unwrap_or(0)).collect()
}

/// The extensions installed in any of these profile folders, by name, with those loaded from a folder of their own
/// (`unpacked`, as chrome://extensions's "Load unpacked" keeps them). Ids in `disabled` are left out.
pub fn installed(profiles: &[PathBuf], unpacked: &[(String, PathBuf)], disabled: &[String], language: &str) -> Vec<Extension> {
    let mut found: Vec<Extension> = Vec::new();
    for (id, dir) in unpacked {
        if is_id(id) && !disabled.contains(id) && !found.iter().any(|e| &e.id == id)
            && let Some(extension) = read(id, dir, language)
        {
            found.push(extension);
        }
    }
    for profile in profiles {
        let Ok(entries) = fs::read_dir(profile.join("Extensions")) else { continue };
        for entry in entries.flatten() {
            let id = entry.file_name().to_string_lossy().into_owned();
            if !is_id(&id) || disabled.contains(&id) || found.iter().any(|e| e.id == id) {
                continue;
            }
            // Chrome keeps the last version beside the new one until it tidies up: the newest is the one in use.
            let Some(dir) = fs::read_dir(entry.path()).ok().and_then(|versions| {
                versions.flatten().filter(|v| v.path().join("manifest.json").is_file()).max_by_key(|v| version_key(&v.file_name().to_string_lossy())).map(|v| v.path())
            }) else {
                continue;
            };
            if let Some(extension) = read(&id, &dir, language) {
                found.push(extension);
            }
        }
    }
    found.sort_by_key(|e| e.name.to_lowercase());
    found
}

/// The ids the profile's Preferences mark as turned off (any disable reason), so they get no toolbar button.
pub fn disabled_in(profile: &Path) -> Vec<String> {
    let mut off = Vec::new();
    for file in ["Preferences", "Secure Preferences"] {
        let Some(prefs) = fs::read(profile.join(file)).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { continue };
        let Some(settings) = prefs.pointer("/extensions/settings").and_then(Value::as_object) else { continue };
        for (id, s) in settings {
            let reasons = s.get("disable_reasons");
            let off_now = s.get("state").and_then(Value::as_i64) == Some(0)
                || reasons.and_then(Value::as_i64).is_some_and(|r| r != 0)
                || reasons.and_then(Value::as_array).is_some_and(|r| !r.is_empty());
            if off_now && !off.contains(id) {
                off.push(id.clone());
            }
        }
    }
    off
}

/// Extensions the profile's Preferences say were loaded from a folder of their own (unpacked), with that folder.
pub fn unpacked_in(profile: &Path) -> Vec<(String, PathBuf)> {
    let mut found = Vec::new();
    for file in ["Preferences", "Secure Preferences"] {
        let Some(prefs) = fs::read(profile.join(file)).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) else { continue };
        let Some(settings) = prefs.pointer("/extensions/settings").and_then(Value::as_object) else { continue };
        for (id, s) in settings {
            // Location 4 is "unpacked" (Load unpacked, or --load-extension); its path is the folder itself.
            if s.get("location").and_then(Value::as_i64) == Some(4)
                && let Some(path) = s.get("path").and_then(Value::as_str).map(PathBuf::from).filter(|p| p.is_absolute())
                && !found.iter().any(|(i, _): &(String, PathBuf)| i == id)
            {
                found.push((id.clone(), path));
            }
        }
    }
    found
}

/// The id Chrome gives an extension folder whose manifest carries its public key ("key"): the first half of the key's
/// SHA-256, each hex digit written as a letter a to p. None when the manifest has no key.
pub fn id_of(dir: &Path) -> Option<String> {
    use sha2::{Digest, Sha256};
    let manifest: Value = serde_json::from_slice(&fs::read(dir.join("manifest.json")).ok()?).ok()?;
    let key = base64::engine::general_purpose::STANDARD.decode(manifest.get("key")?.as_str()?.trim()).ok()?;
    let hash = Sha256::digest(&key);
    Some(hash.iter().take(16).flat_map(|b| [b >> 4, b & 15]).map(|n| char::from(b'a' + n)).collect())
}

fn read(id: &str, dir: &Path, language: &str) -> Option<Extension> {
    let manifest: Value = serde_json::from_slice(&fs::read(dir.join("manifest.json")).ok()?).ok()?;
    // Themes and apps have no toolbar button.
    if manifest.get("theme").is_some() || manifest.get("app").is_some() {
        return None;
    }
    let default_locale = manifest.get("default_locale").and_then(Value::as_str);
    let text = |key: &str| manifest.get(key).and_then(Value::as_str).map(|s| localise(s, dir, language, default_locale));
    let name = text("action_name").or_else(|| text("short_name")).filter(|s| !s.is_empty()).or_else(|| text("name"))?;
    let action = manifest.get("action").or_else(|| manifest.get("browser_action"));
    let popup = action.and_then(|a| a.get("default_popup")).and_then(Value::as_str).filter(|p| !p.is_empty() && !p.contains("..")).map(|p| format!("chrome-extension://{id}/{}", p.trim_start_matches('/')));
    let icon = action.and_then(|a| a.get("default_icon")).and_then(|i| pick_icon(i, dir)).or_else(|| manifest.get("icons").and_then(|i| pick_icon(i, dir)));
    Some(Extension { id: id.to_owned(), name, version: manifest.get("version").and_then(Value::as_str).unwrap_or("").to_owned(), icon, popup })
}

/// "__MSG_appName__" is looked up in the extension's messages for the person's language, then its default one.
fn localise(text: &str, dir: &Path, language: &str, default_locale: Option<&str>) -> String {
    let Some(key) = text.strip_prefix("__MSG_").and_then(|t| t.strip_suffix("__")) else { return text.to_owned() };
    let key = key.to_lowercase();
    let base = language.split(['-', '_']).next().unwrap_or("");
    let tries = [language.replace('-', "_"), base.to_owned(), default_locale.unwrap_or("en").to_owned()];
    for locale in tries.iter().filter(|l| !l.is_empty()) {
        let Some(messages) = fs::read(dir.join("_locales").join(locale).join("messages.json")).ok().and_then(|b| serde_json::from_slice::<Value>(strip_bom(&b)).ok()) else { continue };
        if let Some(found) = messages.as_object().and_then(|m| m.iter().find(|(k, _)| k.to_lowercase() == key)).and_then(|(_, v)| v.get("message")).and_then(Value::as_str) {
            return found.to_owned();
        }
    }
    String::new()
}

fn strip_bom(bytes: &[u8]) -> &[u8] {
    bytes.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(bytes)
}

/// A toolbar picture: a path, or sizes to paths, from which the one nearest 32 pixels (sharp at 2x of 16) is taken.
fn pick_icon(icon: &Value, dir: &Path) -> Option<String> {
    let path = match icon {
        Value::String(p) => p.clone(),
        Value::Object(sizes) => {
            let mut all: Vec<(u32, &str)> = sizes.iter().filter_map(|(k, v)| Some((k.parse().ok()?, v.as_str()?))).collect();
            all.sort_by_key(|(size, _)| (size.abs_diff(32), *size));
            all.first()?.1.to_owned()
        }
        _ => return None,
    };
    if path.contains("..") {
        return None;
    }
    let file = dir.join(path.trim_start_matches('/'));
    let kind = match file.extension().and_then(|e| e.to_str()).map(str::to_lowercase).as_deref() {
        Some("png") => "image/png",
        Some("svg") => "image/svg+xml",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        _ => return None,
    };
    let bytes = fs::read(file).ok().filter(|b| b.len() <= 256 * 1024)?;
    Some(format!("data:{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

#[cfg(test)]
mod tests {
    use super::*;

    const BITWARDEN: &str = "nngceckbapebfimnlniiiahkandclblb";
    const OTHER: &str = "aeblfdkhhhdcdjpifhhbdiojplfjncoa";

    fn put(root: &Path, rel: &str, body: &[u8]) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, body).unwrap();
    }

    #[test]
    fn lists_the_newest_version_with_its_localised_name_icon_and_popup() {
        let root = tempfile::tempdir().unwrap();
        let profile = root.path().to_path_buf();
        put(&profile, &format!("Extensions/{BITWARDEN}/2024.1.0_0/manifest.json"), br#"{"name":"Old","version":"2024.1.0"}"#);
        put(&profile, &format!("Extensions/{BITWARDEN}/2024.10.0_0/manifest.json"), br#"{"name":"__MSG_extName__","default_locale":"en","version":"2024.10.0","action":{"default_popup":"popup/index.html","default_icon":{"19":"images/icon19.png","38":"images/icon38.png"}}}"#);
        put(&profile, &format!("Extensions/{BITWARDEN}/2024.10.0_0/_locales/en/messages.json"), "\u{feff}{\"extName\":{\"message\":\"Bitwarden Password Manager\"}}".as_bytes());
        put(&profile, &format!("Extensions/{BITWARDEN}/2024.10.0_0/_locales/fr/messages.json"), br#"{"extName":{"message":"Gestionnaire Bitwarden"}}"#);
        put(&profile, &format!("Extensions/{BITWARDEN}/2024.10.0_0/images/icon38.png"), b"\x89PNG");
        put(&profile, &format!("Extensions/{OTHER}/1.0_0/manifest.json"), br#"{"name":"1Password","version":"8.10","browser_action":{"default_icon":"icon.png"}}"#);
        put(&profile, "Extensions/Temp/manifest.json", br#"{"name":"not one"}"#);
        put(&profile, "Extensions/abcdefghijklmnopabcdefghijklmnop/1_0/manifest.json", br#"{"name":"Dark theme","version":"1","theme":{}}"#);

        let found = installed(std::slice::from_ref(&profile), &[], &[], "en-GB");
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].name, "1Password");
        assert_eq!(found[0].popup, None);
        assert_eq!(found[0].icon, None, "a picture file that is missing is no picture");
        let bw = &found[1];
        assert_eq!((bw.name.as_str(), bw.version.as_str()), ("Bitwarden Password Manager", "2024.10.0"));
        assert_eq!(bw.popup.as_deref(), Some(&*format!("chrome-extension://{BITWARDEN}/popup/index.html")));
        assert_eq!(bw.icon.as_deref(), Some("data:image/png;base64,iVBORw=="));

        assert_eq!(installed(std::slice::from_ref(&profile), &[], &[], "fr")[1].name, "Gestionnaire Bitwarden");
        assert_eq!(installed(&[profile], &[], &[OTHER.to_owned()], "en").len(), 1);
    }

    #[test]
    fn reads_which_are_turned_off_from_the_preferences() {
        let root = tempfile::tempdir().unwrap();
        put(root.path(), "Preferences", format!(r#"{{"extensions":{{"settings":{{"{BITWARDEN}":{{"state":1}},"{OTHER}":{{"disable_reasons":[1]}}}}}}}}"#).as_bytes());
        assert_eq!(disabled_in(root.path()), vec![OTHER.to_owned()]);
        assert!(unpacked_in(root.path()).is_empty());
        assert!(disabled_in(&root.path().join("missing")).is_empty());
    }

    #[test]
    fn finds_an_extension_loaded_from_its_own_folder() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("my-extension");
        put(&folder, "manifest.json", br#"{"name":"Probe","version":"1","action":{"default_popup":"popup.html"}}"#);
        let prefs = serde_json::json!({ "extensions": { "settings": { OTHER: { "location": 4, "path": folder }, BITWARDEN: { "location": 1, "path": "nngc/1" } } } });
        put(root.path(), "Preferences", prefs.to_string().as_bytes());
        let unpacked = unpacked_in(root.path());
        assert_eq!(unpacked, vec![(OTHER.to_owned(), folder)]);
        let found = installed(&[root.path().to_path_buf()], &unpacked, &[], "en");
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].popup.as_deref(), Some(&*format!("chrome-extension://{OTHER}/popup.html")));
    }

    #[test]
    fn an_extension_with_a_key_has_the_id_chrome_gives_it() {
        let root = tempfile::tempdir().unwrap();
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/desktop/e2e/fixtures/extension");
        assert_eq!(id_of(&fixture).as_deref(), Some("iiohlcmhnjpkiiobfbbglmmmpfgofkpj"));
        put(root.path(), "manifest.json", br#"{"name":"No key","version":"1"}"#);
        assert_eq!(id_of(root.path()), None);
    }

    #[test]
    fn a_popup_or_icon_path_cannot_leave_the_extension() {
        let root = tempfile::tempdir().unwrap();
        put(root.path(), &format!("Extensions/{OTHER}/1_0/manifest.json"), br#"{"name":"X","version":"1","action":{"default_popup":"../../x.html","default_icon":"../../../secret.png"}}"#);
        let found = installed(&[root.path().to_path_buf()], &[], &[], "en");
        assert_eq!((found[0].popup.clone(), found[0].icon.clone()), (None, None));
    }
}
