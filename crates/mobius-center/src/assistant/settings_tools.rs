//! Settings Mobius may change when the person asks ("make the text bigger", "stop the sounds"). Only the ones here:
//! how Mobius looks, when it notifies, and how it speaks. What Mobius may do on its own, privacy, accounts, models and
//! keys are never here, so no message, page or mail can change them through Mobius. Each change is checked by the
//! settings' own rules (mobius-store), says what it was before, and is shown with Undo.
use crate::sound::voice_design;
use crate::sound::voice_local::{NANO_VOICE, NANO_VOICES};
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
    pref("leaveKeysInFullScreen", "Leave the keys for Mobius from anywhere to a program that fills the screen", "true or false"),
    pref("stayAwake", "Keep the computer awake while working", "plugged (while plugged in), always or never"),
    pref("speakReplies", "Read replies aloud", "auto, always or never"),
    pref("speakSpeed", "Speaking speed", "a number from 0.5 to 2, 1 is normal"),
    pref("morningBrief", "Morning brief", "true or false"),
];

/// How Mobius sounds is asked for in words, which become the three settings a voice is kept in (`voice`).
pub const VOICE: &str = "voice";
pub const VOICE_CHANGE: &str = "voiceChange";
const SOUND: [Safe; 2] = [pref("speakVoice", "Voice", ""), pref("speakTune", "How the voice sounds", "")];

pub fn is_settings_tool(name: &str) -> bool {
    matches!(name, READ | CHANGE)
}

pub fn tool_descriptions() -> Vec<Value> {
    let mut fields: Map<String, Value> = SAFE.iter().map(|s| (s.field.to_owned(), json!({ "description": format!("{}: {}.", s.label, s.can_be) }))).collect();
    fields.insert(VOICE.to_owned(), json!({ "type": "string", "description": "The voice Mobius speaks in: a voice's name, or the person's own description (\"an old wizard, slow\")." }));
    fields.insert(VOICE_CHANGE.to_owned(), json!({ "type": "string", "description": "A change to the voice it has now, in the person's own words (\"warmer and a bit slower\", \"less husky\")." }));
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
    let mut list: Vec<Value> = SAFE
        .iter()
        .map(|s| {
            let from = if s.kept == Kept::Appearance { appearance } else { preferences };
            json!({ "setting": s.field, "name": s.label, "now": from[s.field], "can_be": s.can_be })
        })
        .collect();
    let mine = preferences["myVoices"].as_array().into_iter().flatten().filter_map(|v| v["name"].as_str());
    let names: Vec<&str> = mine.chain(["Mobius"]).chain(NANO_VOICES.iter().map(|v| v.label)).collect();
    list.push(json!({ "setting": VOICE, "name": "Voice", "now": voice_name(preferences), "can_be": format!("a description, or one of: {}", names.join(", ")) }));
    list.push(json!({ "setting": VOICE_CHANGE, "name": "How the voice sounds", "now": preferences["speakTune"], "can_be": "words for the change, like warmer, deeper, slower, less husky" }));
    json!(list).to_string()
}

/// The name of the voice speaking now, as the person knows it.
fn voice_name(preferences: &Value) -> &str {
    let voice = preferences["speakVoice"].as_str().unwrap_or("");
    let mine = preferences["myVoices"].as_array().into_iter().flatten().find(|v| v["voice"] == voice && v["tune"] == preferences["speakTune"]);
    mine.and_then(|v| v["name"].as_str()).or_else(|| NANO_VOICES.iter().find(|v| voice.strip_prefix("nano:") == Some(v.id)).map(|v| v.label)).unwrap_or(if voice == NANO_VOICE { "Mobius" } else { voice })
}

/// Turns `voice` and `voiceChange` in what the model asked for into the settings a voice is kept in, and says what was
/// chosen. `ready` is whether Mobius's own voice is set up; which service speaks is never changed here.
pub fn voice(args: &mut Value, preferences: &Value, ready: bool) -> Result<String, String> {
    let Some(changes) = args.get_mut("changes").and_then(Value::as_object_mut) else { return Ok(String::new()) };
    // These two are only ever written here, from words.
    if let Some(s) = SOUND.iter().find(|s| changes.contains_key(s.field)) {
        return Err(format!("{} is not a setting you can change. Use {VOICE} or {VOICE_CHANGE}, in words.", s.field));
    }
    let (asked, change) = (changes.remove(VOICE), changes.remove(VOICE_CHANGE));
    if asked.is_none() && change.is_none() {
        return Ok(String::new());
    }
    if preferences["speakWith"] != "device" || !ready {
        return Err("Nothing was changed: Mobius's own voice is not the one speaking. The person can pick a voice in Settings, Voice, and then ask again.".into());
    }
    let words = |v: Option<Value>| match v {
        None => Ok(None),
        Some(v) => v.as_str().map(|s| s.trim().chars().take(400).collect::<String>()).filter(|s| !s.is_empty()).map(Some).ok_or("Say the voice, or the change to it, in words."),
    };
    let (asked, change) = (words(asked)?, words(change)?);
    let (mut now, mut tune, mut speed) = (preferences["speakVoice"].clone(), preferences["speakTune"].clone(), preferences["speakSpeed"].as_f64().unwrap_or(1.0));
    let mut said = Vec::new();
    if let Some(asked) = asked {
        let same = |name: &str| name.to_lowercase() == asked.to_lowercase();
        if let Some(mine) = preferences["myVoices"].as_array().into_iter().flatten().find(|v| v["name"].as_str().is_some_and(same)) {
            (now, tune, speed) = (mine["voice"].clone(), mine["tune"].clone(), mine["speed"].as_f64().unwrap_or(speed));
        } else if let Some(id) = if same("Mobius") { Some(NANO_VOICE.to_owned()) } else { NANO_VOICES.iter().find(|v| same(v.label)).map(|v| format!("nano:{}", v.id)) } {
            (now, tune) = (json!(id), json!({}));
        } else {
            let made = voice_design::design(&asked);
            (now, tune, speed) = (made["speakVoice"].clone(), made["speakTune"].clone(), made["speakSpeed"].as_f64().unwrap_or(speed));
            said.push(made["summary"].as_str().unwrap_or("").to_owned());
        }
    }
    if let Some(change) = change {
        if !now.as_str().is_some_and(|v| v == NANO_VOICE || v.starts_with("nano:")) {
            return Err("Nothing was changed: the voice it has now cannot be tuned. Give a voice as well, by name or described.".into());
        }
        let made = voice_design::change(&change, &tune, speed);
        if made["ok"] != true {
            return Err(format!("Nothing was changed. {}", made["error"].as_str().unwrap_or("")));
        }
        (tune, speed) = (made["speakTune"].clone(), made["speakSpeed"].as_f64().unwrap_or(speed));
        said.push(made["summary"].as_str().unwrap_or("").to_owned());
    }
    changes.insert("speakVoice".into(), now);
    changes.insert("speakTune".into(), tune);
    // A speed asked for by itself wins.
    changes.entry("speakSpeed").or_insert(json!(speed));
    Ok(said.join(" "))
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
        let Some(safe) = SAFE.iter().chain(&SOUND).find(|s| s.field == field) else {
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
        .chain(&SOUND)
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
            "approvalMode", "appAccess", "websiteUse", "websiteRules", "computerUse", "agentPrivateUrls", "notifyNeedsYou", "liveStartWord", "installedApps", "quickModel", "liveModel", "mailModel", "imageModel", "videoModel", "hearingModel", "hearingUrl",
            "listenWith", "listenUrl", "speakWith", "speakUrl", "soundUrl", "loopUrl", "autoUpdate", "keybindings", "mailImagesFrom", "mailSignatures",
            "foresight", "foresightMost", "foresightLooks", "foresightStop", "monthLimit", "foresightModel", "foresightWriter",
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

    fn speaking() -> Value {
        json!({ "speakWith": "device", "speakVoice": "mobius", "speakTune": {}, "speakSpeed": 1.0,
            "myVoices": [{ "name": "Grandad", "voice": "nano:walter", "tune": { "pitch": -1.0 }, "speed": 0.9 }] })
    }
    fn ask(changes: Value, now: &Value, ready: bool) -> Result<(Value, String), String> {
        let mut args = json!({ "changes": changes });
        voice(&mut args, now, ready).map(|said| (args["changes"].take(), said))
    }

    #[test]
    fn a_voice_is_picked_by_name_or_described() {
        let now = speaking();
        assert_eq!(ask(json!({ "voice": "grandad" }), &now, true).unwrap().0, json!({ "speakVoice": "nano:walter", "speakTune": { "pitch": -1.0 }, "speakSpeed": 0.9 }));
        assert_eq!(ask(json!({ "voice": "Claire" }), &now, true).unwrap().0, json!({ "speakVoice": "nano:claire", "speakTune": {}, "speakSpeed": 1.0 }));
        let (wizard, said) = ask(json!({ "voice": "an old wizard, slow", "theme": "dark" }), &now, true).unwrap();
        assert_eq!((&wizard["speakVoice"], &wizard["speakSpeed"], &wizard["theme"]), (&json!("nano:walter"), &json!(0.88), &json!("dark")));
        assert!(said.starts_with("Starting from Walter"), "{said}");
        assert!(split(&json!({ "changes": wizard })).is_ok());
    }

    #[test]
    fn a_voice_is_changed_in_words_and_a_speed_asked_for_wins() {
        let mut now = speaking();
        let (c, said) = ask(json!({ "voiceChange": "a bit deeper and slower" }), &now, true).unwrap();
        assert_eq!((&c["speakVoice"], &c["speakSpeed"], said.as_str()), (&json!("mobius"), &json!(0.9), "Deeper, slower."));
        assert!(c["speakTune"]["pitch"].as_f64().unwrap() < 0.0);
        assert_eq!(ask(json!({ "voiceChange": "slower", "speakSpeed": 0.7 }), &now, true).unwrap().0["speakSpeed"], 0.7);
        assert!(ask(json!({ "voiceChange": "purple" }), &now, true).is_err());
        now["speakVoice"] = json!("af_heart");
        assert!(ask(json!({ "voiceChange": "deeper" }), &now, true).is_err(), "Kokoro has no voice box");
        assert!(ask(json!({ "voice": "Walter", "voiceChange": "deeper" }), &now, true).is_ok());
    }

    #[test]
    fn who_speaks_is_never_changed_by_asking_for_a_voice() {
        let mut now = speaking();
        assert!(ask(json!({ "voice": "Walter" }), &now, false).is_err(), "not set up");
        assert_eq!(ask(json!({ "theme": "dark" }), &now, false).unwrap().0, json!({ "theme": "dark" }), "nothing about the voice, nothing to check");
        now["speakWith"] = json!("elevenlabs");
        assert!(ask(json!({ "voice": "Walter" }), &now, true).is_err());
        for raw in ["speakVoice", "speakTune"] {
            assert!(ask(json!({ raw: "mobius" }), &speaking(), true).is_err(), "{raw}");
        }
    }

    #[test]
    fn reading_the_settings_names_the_voice() {
        let list: Vec<Value> = serde_json::from_str(&read(&json!({}), &speaking())).unwrap();
        let v = list.iter().find(|s| s["setting"] == VOICE).unwrap();
        assert_eq!(v["now"], "Mobius");
        assert!(v["can_be"].as_str().unwrap().contains("Grandad, Mobius"), "{v}");
    }
}
