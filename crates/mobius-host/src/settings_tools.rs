//! Settings Mobius may change when the person asks ("make the text bigger", "stop the sounds"). Only the ones here:
//! how Mobius looks, when it notifies, and how it speaks. What Mobius may do on its own, privacy, accounts, models and
//! keys are never here, so no message, page or mail can change them through Mobius. Each change is checked by the
//! settings' own rules (mobius-store), says what it was before, and is shown with Undo.
use serde_json::{Map, Value, json};

pub const READ: &str = "settings.read";
pub const CHANGE: &str = "settings.change";

/// Which of the two settings files a setting is kept in.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kept {
    Appearance,
    Preferences,
}

/// A setting Mobius may change: its field, what the person calls it, and what it can be.
pub struct Safe {
    pub field: &'static str,
    pub kept: Kept,
    pub label: &'static str,
    pub can_be: &'static str,
}

const fn look(field: &'static str, label: &'static str, can_be: &'static str) -> Safe {
    Safe { field, kept: Kept::Appearance, label, can_be }
}
const fn pref(field: &'static str, label: &'static str, can_be: &'static str) -> Safe {
    Safe { field, kept: Kept::Preferences, label, can_be }
}

pub const SAFE: [Safe; 23] = [
    look("theme", "Theme", "system, light, mid, dark or cool"),
    look("zoom", "Interface zoom", "a number from 0.75 to 1.5, 1 is normal; change it 0.1 at a time"),
    look("chatTextScale", "Conversation text size", "a number from 0.85 to 1.4, 1 is normal"),
    look("chatFont", "Conversation font", "system, serif or mono"),
    look("density", "List density", "comfortable or compact"),
    look("toolSteps", "Tool steps", "show or hide-finished"),
    look("keyHints", "Key hints", "true or false"),
    look("panelGaps", "Panels on the frame", "true or false"),
    look("rightSidebar", "Mobius panel", "attached or floating"),
    look("resumeLast", "Reopen the last conversation", "true or false"),
    pref("notifyFinished", "Tell me when a request finishes", "true or false"),
    pref("notifyDownloads", "Tell me when a download finishes", "true or false"),
    pref("muteSounds", "Mute notification sounds", "true or false"),
    pref("quietFrom", "Quiet hours start", "HH:MM, or empty for none; set with quietTo"),
    pref("quietTo", "Quiet hours end", "HH:MM, or empty for none; set with quietFrom"),
    pref("weekStart", "Week starts on", "auto, monday, sunday or saturday"),
    pref("clock", "Clock", "auto, 12 or 24, as text"),
    pref("minimizeToTray", "Minimise to the tray", "true or false"),
    pref("stayAwake", "Keep the computer awake while working", "plugged (while plugged in), always or never"),
    pref("speakReplies", "Read replies aloud", "auto, always or never"),
    pref("speakSpeed", "Speaking speed", "a number from 0.5 to 2, 1 is normal"),
    pref("morningBrief", "Morning brief", "true or false"),
    pref("checkInApps", "Suggestions when I open an app", "true or false"),
];

pub fn is_settings_tool(name: &str) -> bool {
    matches!(name, READ | CHANGE)
}

pub fn tool_descriptions() -> Vec<Value> {
    let fields: Map<String, Value> = SAFE.iter().map(|s| (s.field.to_owned(), json!({ "description": format!("{}: {}.", s.label, s.can_be) }))).collect();
    vec![
        json!({ "name": READ, "capability": READ,
            "description": "Mobius's own settings that you may change for the person, each with its value now and what it can be. Read it first for a change that depends on the value now (\"bigger\", \"a bit slower\").",
            "input_schema": { "type": "object", "properties": {} } }),
        json!({ "name": CHANGE, "capability": CHANGE,
            "description": "Change Mobius's own settings when the person asks for it in their own words (\"use dark mode\", \"no sounds after 9\"). Give only the ones to change. The person sees each change with Undo. Permission, privacy, accounts, models and keys cannot be changed here: say where they are in Settings instead.",
            "input_schema": { "type": "object", "properties": { "changes": { "type": "object", "properties": fields, "additionalProperties": false } }, "required": ["changes"] } }),
    ]
}

/// The settings with their values now, for the model.
pub fn read(appearance: &Value, preferences: &Value) -> String {
    let list: Vec<Value> = SAFE
        .iter()
        .map(|s| {
            let from = if s.kept == Kept::Appearance { appearance } else { preferences };
            json!({ "setting": s.field, "name": s.label, "now": from[s.field], "can_be": s.can_be })
        })
        .collect();
    json!(list).to_string()
}

/// A change split by the file it goes to. One setting that is not on the list refuses the whole change.
#[derive(Debug, Default, PartialEq)]
pub struct Split {
    pub appearance: Map<String, Value>,
    pub preferences: Map<String, Value>,
}

pub fn split(args: &Value) -> Result<Split, String> {
    let changes = args.get("changes").and_then(Value::as_object).filter(|c| !c.is_empty()).ok_or("Say which settings to change, in changes.")?;
    let mut out = Split::default();
    for (field, value) in changes {
        let Some(safe) = SAFE.iter().find(|s| s.field == field) else {
            return Err(format!("{field} is not a setting you can change. settings.read lists the ones you can; the person changes the rest in Settings."));
        };
        let to = if safe.kept == Kept::Appearance { &mut out.appearance } else { &mut out.preferences };
        to.insert(field.clone(), value.clone());
    }
    Ok(out)
}

/// What changed, for the person's Undo and for the model: each setting's name, and its value before and after.
pub fn changed(kept: Kept, before: &Value, after: &Value) -> Vec<Value> {
    SAFE.iter()
        .filter(|s| s.kept == kept && before[s.field] != after[s.field])
        .map(|s| json!({ "in": if kept == Kept::Appearance { "appearance" } else { "preferences" }, "setting": s.field, "name": s.label, "before": before[s.field], "after": after[s.field] }))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_setting_listed_is_a_real_one_in_the_file_it_says() {
        let dir = tempfile::tempdir().unwrap();
        let looks = mobius_store::appearance::open(dir.path().join("a.json")).get();
        let prefs = mobius_store::preferences::open(dir.path().join("p.json")).get();
        for s in &SAFE {
            let from = if s.kept == Kept::Appearance { &looks } else { &prefs };
            assert!(from.get(s.field).is_some(), "{} is not in {:?}", s.field, s.kept);
        }
    }

    #[test]
    fn what_mobius_may_do_privacy_accounts_and_models_are_never_changed() {
        for field in [
            "approvalMode", "appAccess", "computerUse", "agentPrivateUrls", "notifyNeedsYou", "liveStartWord", "installedApps", "quickModel", "imageModel", "hearingModel",
            "listenWith", "listenUrl", "speakWith", "speakUrl", "soundUrl", "loopUrl", "autoUpdate", "keybindings", "mailImagesFrom", "mailSignatures",
        ] {
            assert!(split(&json!({ "changes": { field: true } })).is_err(), "{field}");
            // Nor beside one that is allowed: the whole change is refused.
            assert!(split(&json!({ "changes": { "theme": "dark", field: true } })).is_err(), "{field}");
        }
        assert!(split(&json!({})).is_err());
        assert!(split(&json!({ "changes": {} })).is_err());
    }

    #[test]
    fn a_change_goes_to_the_file_each_setting_is_kept_in() {
        let s = split(&json!({ "changes": { "theme": "dark", "muteSounds": true } })).unwrap();
        assert_eq!(Value::Object(s.appearance), json!({ "theme": "dark" }));
        assert_eq!(Value::Object(s.preferences), json!({ "muteSounds": true }));
    }

    #[test]
    fn says_what_changed_and_what_it_was() {
        let was = json!({ "theme": "light", "zoom": 1 });
        let now = json!({ "theme": "dark", "zoom": 1 });
        assert_eq!(changed(Kept::Appearance, &was, &now), vec![json!({ "in": "appearance", "setting": "theme", "name": "Theme", "before": "light", "after": "dark" })]);
    }
}
