//! Choices about how the app behaves around the person, as opposed to how it looks.
use std::path::PathBuf;
use std::sync::LazyLock;

use serde_json::{Value, json};

use crate::keys;
use crate::settings::{Field, Settings, is_flag, one_of};

pub const CONTEXT_SIZES: [u64; 5] = [4096, 8192, 16384, 32768, 65536];
/// Left to Mobius: as much as the graphics card has room for.
pub const AUTOMATIC_CONTEXT: u64 = 0;

/// A model name: 1 to 200 characters, no control characters.
pub fn is_model_name(v: &Value) -> bool {
    v.as_str().is_some_and(|s| !s.is_empty() && s.chars().count() <= 200 && !s.chars().any(|c| c.is_control()))
}

/// The apps without a card yet (docs/design/app-cards.md) whose access the person can set.
/// The apps whose access the person can set: every app whose card says what Mobius may do there.
pub static APP_ACCESS_APPS: LazyLock<Vec<&'static str>> = LazyLock::new(|| mobius_apps::cards().iter().filter(|c| c.mobius.is_some()).map(|c| c.id.as_str()).collect());
/// The apps every saved setting has. Any other came later: one saved before it leaves it out, and it follows the mode.
const FIRST_APPS: [&str; 3] = ["browser", "notes", "tasks"];
/// Per app: `follow` the approval mode, `always` ask, or `off`. The four levels from before the three modes are still
/// read (`ask`, `read` and `act` as follow, `off` as off) and written back in the new words.
pub const APP_ACCESS_LEVELS: [&str; 3] = ["follow", "always", "off"];
const OLD_ACCESS_LEVELS: [&str; 3] = ["ask", "read", "act"];

pub fn app_access_default() -> Value {
    Value::Object(APP_ACCESS_APPS.iter().map(|app| ((*app).to_owned(), json!("follow"))).collect())
}

/// The apps that can tell the person something, each with a sound, without one, or not at all.
fn is_app_notices(v: &Value) -> bool {
    v.as_object().is_some_and(|o| o.iter().all(|(app, how)| ["calendar", "mail", "messages", "tasks", "browser", "money"].contains(&app.as_str()) && one_of(how, &["sound", "silent", "off"])))
}

/// Exactly those apps, each at one of the levels.
pub fn is_app_access(v: &Value) -> bool {
    v.as_object().is_some_and(|o| {
        o.keys().all(|k| APP_ACCESS_APPS.contains(&k.as_str()))
            && APP_ACCESS_APPS.iter().all(|app| match o.get(*app) {
                None => !FIRST_APPS.contains(app),
                Some(level) => level.as_str().is_some_and(|l| APP_ACCESS_LEVELS.contains(&l) || OLD_ACCESS_LEVELS.contains(&l)),
            })
    })
}

/// A speech server's address: http or https, one line, no spaces, up to 300 characters.
pub fn is_voice_url(v: &Value) -> bool {
    v.as_str().is_some_and(|s| (s.starts_with("http://") || s.starts_with("https://")) && s.len() > 8 && s.chars().count() <= 300 && !s.chars().any(|c| c.is_control() || c.is_whitespace()))
}

/// A voice's name for speaking: empty (the server's own) or up to 100 printable characters.
fn is_voice_name(v: &Value) -> bool {
    v.as_str().is_some_and(|s| s.chars().count() <= 100 && !s.chars().any(char::is_control))
}

/// A voice box: up to 40 named settings, each a number, a flag, a short name, or a small group of those (a blend).
fn is_speak_tune(v: &Value) -> bool {
    fn small(v: &Value, deep: bool) -> bool {
        match v {
            Value::Number(_) | Value::Bool(_) => true,
            Value::String(s) => s.chars().count() <= 100 && !s.chars().any(char::is_control),
            Value::Object(o) => deep && o.len() <= 10 && o.values().all(|v| small(v, false)),
            _ => false,
        }
    }
    v.as_object().is_some_and(|o| o.len() <= 40 && o.keys().all(|k| k.len() <= 40) && o.values().all(|v| small(v, true)))
}

/// Who listens (speech to text) and who speaks (text to speech), each with a fallback: Whisper on this computer
/// (`device`, downloaded when set up), the chat model's server, a speech server on this computer (OpenAI's audio
/// format, as faster-whisper and Kokoro speak it), or ElevenLabs.
pub const LISTEN_WITH: [&str; 5] = ["device", "chat", "local", "elevenlabs", "off"];
/// The models for listening on this computer: Whisper quick, Whisper more accurate, or Parakeet v3, the most accurate.
pub const LISTEN_MODELS: [&str; 4] = ["moonshine", "base.en", "small.en", "parakeet-v3"];
/// `studio` is the Studio voice: MOSS on this computer's NVIDIA card, Kokoro (`device`) being the everyday one.
pub const SPEAK_WITH: [&str; 5] = ["device", "studio", "local", "elevenlabs", "off"];

/// The apps a new install starts with; the rest are added from Abilities.
pub const DEFAULT_APPS: [&str; 6] = ["notes", "tasks", "calendar", "mail", "docs", "browser"];

/// Every app chosen, or null for all of them.
fn is_app_list(v: &Value) -> bool {
    v.is_null() || v.as_array().is_some_and(|a| a.len() <= 40 && a.iter().all(|x| x.as_str().is_some_and(|s| !s.is_empty() && s.len() <= 20 && s.chars().all(|c| c.is_ascii_lowercase()))))
}

/// The model for quick jobs: empty (the chat model) or `gateway|model`.
fn is_quick_model(v: &Value) -> bool {
    v.as_str().is_some_and(|s| s.is_empty() || s.split_once('|').is_some_and(|(id, model)| !id.is_empty() && id.len() <= 40 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') && is_model_name(&json!(model))))
}

/// A time of day as `HH:MM`, or empty.
fn is_clock(v: &Value) -> bool {
    v.as_str().is_some_and(|s| s.is_empty() || (s.len() == 5 && s.is_ascii() && s.as_bytes()[2] == b':' && s[..2].parse::<u8>().is_ok_and(|h| h < 24) && s[3..].parse::<u8>().is_ok_and(|m| m < 60) && s.bytes().enumerate().all(|(i, b)| i == 2 || b.is_ascii_digit())))
}

/// Mail signatures: each account's id to its signature, at most 20 accounts and 2,000 characters each.
fn is_signatures(v: &Value) -> bool {
    v.as_object().is_some_and(|m| m.len() <= 20 && m.iter().all(|(k, s)| !k.is_empty() && k.len() <= 200 && s.as_str().is_some_and(|s| s.chars().count() <= 2000 && !s.contains('\0'))))
}

/// Senders (an address, or `@domain` for all of a place) whose mail shows its pictures from the web: at most 500.
fn is_senders(v: &Value) -> bool {
    v.as_array().is_some_and(|a| a.len() <= 500 && a.iter().all(|s| s.as_str().is_some_and(|s| !s.is_empty() && s.len() <= 254 && s.contains('@') && !s.chars().any(|c| c.is_whitespace() || c.is_control() || c.is_uppercase()))))
}

/// Websites with a rule of their own: a bare host in lower case (its subdomains too), and whether Mobius asks every time
/// there or only looks. At most 200, each once.
fn is_website_rules(v: &Value) -> bool {
    let host = |s: &str| !s.is_empty() && s.len() <= 253 && s.split('.').all(|part| !part.is_empty() && part.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'));
    v.as_array().is_some_and(|a| {
        let mut seen = std::collections::HashSet::new();
        a.len() <= 200
            && a.iter().all(|r| {
                r.as_object().is_some_and(|o| o.len() == 2) && r["site"].as_str().is_some_and(|s| host(s) && seen.insert(s)) && one_of(&r["rule"], &["ask", "look"])
            })
    })
}

/// The inbox's own split tabs, as Superhuman's: at most 8, each a name and a search (from:github.com, to:team@…).
fn is_splits(v: &Value) -> bool {
    v.as_array().is_some_and(|a| {
        a.len() <= 8
            && a.iter().all(|x| {
                let text = |k: &str, max: usize| x.get(k).and_then(Value::as_str).is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= max && !s.chars().any(char::is_control));
                x.as_object().is_some_and(|o| o.len() == 2) && text("name", 30) && text("query", 200)
            })
    })
}

/// Words the person typed, on as many lines as they like.
fn is_own_words(v: &Value, max: usize) -> bool {
    v.as_str().is_some_and(|s| s.chars().count() <= max && !s.chars().any(|c| c.is_control() && c != '\n' && c != '\t'))
}

/// How Mobius should work in one app, by the app's id: at most twelve.
fn is_app_instructions(v: &Value) -> bool {
    v.as_object().is_some_and(|o| o.len() <= 12 && o.iter().all(|(app, words)| (1..=20).contains(&app.len()) && app.bytes().all(|b| b.is_ascii_lowercase()) && is_own_words(words, 1000)))
}

/// How words are said aloud: each a word or name and how to say it, at most 100.
fn is_say_as(v: &Value) -> bool {
    v.as_array().is_some_and(|a| {
        a.len() <= 100
            && a.iter().all(|x| {
                let text = |k: &str, max: usize| x.get(k).and_then(Value::as_str).is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= max && !s.chars().any(char::is_control));
                x.as_object().is_some_and(|o| o.len() == 2) && text("word", 40) && text("say", 80)
            })
    })
}

/// Up to 100 voices, each a name nobody else has, a voice, a voice box and a speed.
fn is_my_voices(v: &Value) -> bool {
    v.as_array().is_some_and(|a| {
        let name = |x: &Value| x["name"].as_str().filter(|n| !n.trim().is_empty() && n.chars().count() <= 40 && !n.chars().any(char::is_control)).map(str::to_owned);
        let names: std::collections::HashSet<String> = a.iter().filter_map(name).collect();
        a.len() <= 100 && names.len() == a.len() && a.iter().all(|x| x.as_object().is_some_and(|o| o.len() == 4) && is_voice_name(&x["voice"]) && is_speak_tune(&x["tune"]) && x["speed"].as_f64().is_some_and(|s| (0.5..=2.0).contains(&s)))
    })
}

static FIELDS: [Field; 79] = [
    Field { name: "notifyNeedsYou", default: || json!(true), check: is_flag },
    Field { name: "notifyFinished", default: || json!(true), check: is_flag },
    Field { name: "notifyDownloads", default: || json!(true), check: is_flag },
    Field { name: "muteSounds", default: || json!(false), check: is_flag },
    // Quiet hours: from and to as HH:MM on this computer's clock, or empty for none. Only Auto going ahead is still shown.
    Field { name: "quietFrom", default: || json!(""), check: is_clock },
    Field { name: "quietTo", default: || json!(""), check: is_clock },
    Field { name: "stayAwake", default: || json!("plugged"), check: |v| one_of(v, &["plugged", "always", "never"]) },
    // The on/off choice from before stayAwake: read once, when Mobius opens (`open`), and not shown any more.
    Field { name: "keepAwake", default: || json!(false), check: is_flag },
    // Mobius Live starts on "Hey Mobius", heard on this computer only. Off unless chosen.
    Field { name: "liveStartWord", default: || json!(false), check: is_flag },
    // Setup's screens have been finished or passed over, so they don't open by themselves again.
    Field { name: "setupDone", default: || json!(false), check: is_flag },
    // Minimising the window hides it to the tray, off the taskbar. Off until chosen.
    Field { name: "minimizeToTray", default: || json!(false), check: is_flag },
    Field { name: "leaveKeysInFullScreen", default: || json!(true), check: is_flag },
    // The language Mobius's own words are shown in (packages/shared/src/language.ts). English only for now.
    Field { name: "language", default: || json!("en"), check: |v| one_of(v, &["en"]) },
    // Region: the day weeks start on and the clock dates are written with; "auto" follows the computer's own.
    Field { name: "weekStart", default: || json!("auto"), check: |v| one_of(v, &["auto", "monday", "sunday", "saturday"]) },
    Field { name: "clock", default: || json!("auto"), check: |v| one_of(v, &["auto", "12", "24"]) },
    Field { name: "localContext", default: || json!(AUTOMATIC_CONTEXT), check: |v| v.as_u64().is_some_and(|n| n == AUTOMATIC_CONTEXT || CONTEXT_SIZES.contains(&n)) && v.is_u64() },
    // Minutes a local model may go unused before it frees the graphics memory; 0 keeps it loaded.
    Field { name: "localRest", default: || json!(10), check: |v| v.as_u64().is_some_and(|n| [0, 10, 60].contains(&n)) },
    Field { name: "agentPrivateUrls", default: || json!(false), check: is_flag },
    // Let Mobius read and act in other programs on this computer (docs/design/computer-control.md). Off until chosen.
    Field { name: "computerUse", default: || json!(false), check: is_flag },
    // Ask first (manual), Propose (the default) or Act (smart). Off is still understood, for the core and older files,
    // but a saved off is read as Act: no mode acts without asking about running, deleting or sending.
    Field { name: "approvalMode", default: || json!("propose"), check: |v| one_of(v, &["manual", "propose", "smart", "off"]) },
    Field { name: "keybindings", default: keys::defaults, check: keys::is_key_bindings },
    Field { name: "reasoningEffort", default: || json!(""), check: |v| one_of(v, &["", "none", "low", "medium", "high"]) },
    Field { name: "dictationModel", default: || json!("whisper-1"), check: is_model_name },
    Field { name: "listenWith", default: || json!("chat"), check: |v| one_of(v, &LISTEN_WITH) },
    Field { name: "listenFallback", default: || json!("off"), check: |v| one_of(v, &LISTEN_WITH) },
    Field { name: "listenModel", default: || json!("moonshine"), check: |v| one_of(v, &LISTEN_MODELS) },
    Field { name: "listenUrl", default: || json!("http://127.0.0.1:8000/v1"), check: is_voice_url },
    Field { name: "speakWith", default: || json!("off"), check: |v| one_of(v, &SPEAK_WITH) },
    Field { name: "speakFallback", default: || json!("off"), check: |v| one_of(v, &SPEAK_WITH) },
    Field { name: "speakUrl", default: || json!("http://127.0.0.1:8880/v1"), check: is_voice_url },
    Field { name: "speakModel", default: || json!("kokoro"), check: is_model_name },
    Field { name: "speakVoice", default: || json!(""), check: is_voice_name },
    // How fast the voice speaks: 1 is its own pace; from half to twice as fast.
    Field { name: "speakSpeed", default: || json!(1.0), check: |v| v.as_f64().is_some_and(|n| (0.5..=2.0).contains(&n)) },
    // Words and names the voice says wrongly, each with how to say it ("Nguyen" as "Win"), whatever voice speaks.
    Field { name: "ownInstructions", default: || json!(""), check: |v| is_own_words(v, 2000) },
    Field { name: "appInstructions", default: || json!({}), check: is_app_instructions },
    Field { name: "speakSayAs", default: || json!([]), check: is_say_as },
    // The voice box for Mobius's own voice: its knobs, mood and blend. Which knobs there are is the window's and the
    // voice's to know (packages/shared/src/ipc/voice.ts SpeakTune, DeviceVoice::set_tune), so only the shape is checked here.
    Field { name: "speakTune", default: || json!({}), check: is_speak_tune },
    // Voices the person made and named: a base voice, its voice box and its speed each.
    Field { name: "myVoices", default: || json!([]), check: is_my_voices },
    // Mobius's voice listens back to each line and reads a slip again.
    Field { name: "speakCheck", default: || json!(true), check: is_flag },
    // Music's Make place: a sound server on this computer (openmoss's moss-tts-server with MOSS-SoundEffect), until
    // Mobius's own add-on runs one (docs/design/sample-generation.md).
    Field { name: "soundUrl", default: || json!("http://127.0.0.1:8080"), check: is_voice_url },
    // Its loops: acestep.cpp's ace-server with ACE-Step 1.5, until Mobius's own add-on runs one.
    Field { name: "loopUrl", default: || json!("http://127.0.0.1:8085"), check: is_voice_url },
    // Install updates on their own, at the next quit, once they are downloaded. Checking and downloading always happen.
    Field { name: "autoUpdate", default: || json!(true), check: is_flag },
    // When Mobius speaks its replies aloud: by what is going on (it answers aloud when the person spoke), always or never.
    Field { name: "speakReplies", default: || json!("auto"), check: |v| one_of(v, &["auto", "always", "never"]) },
    // The on/off choice from before speakReplies: read once, when Mobius opens (`open`), and not shown any more.
    Field { name: "readAloud", default: || json!(false), check: is_flag },
    // Each morning Mobius writes a brief of the day into Home's Inbox, only reading to do it. On until turned off.
    Field { name: "morningBrief", default: || json!(true), check: is_flag },
    // Mobius Foresight (docs/design/foresight.md): empty until the person answers Home's offer, then on or off.
    Field { name: "foresight", default: || json!(""), check: |v| one_of(v, &["", "on", "off"]) },
    // The most it gets ready in a day, where it may look, and the dollars a month it stops at.
    Field { name: "foresightMost", default: || json!(3), check: |v| v.as_u64().is_some_and(|n| (1..=3).contains(&n)) },
    Field { name: "foresightLooks", default: foresight_looks_default, check: is_foresight_looks },
    Field { name: "foresightStop", default: || json!(5), check: |v| v.as_u64().is_some_and(|n| (1..=100).contains(&n)) },
    // The model that looks and the one that writes, as `gateway|model`; an empty writer is the same as the first.
    Field { name: "foresightModel", default: || json!(""), check: is_quick_model },
    Field { name: "foresightWriter", default: || json!(""), check: is_quick_model },
    Field { name: "appAccess", default: app_access_default, check: is_app_access },
    // What a month of online models may cost, in dollars (0 for no limit), and the percent of it that is worth saying.
    Field { name: "monthLimit", default: || json!(0), check: |v| v.as_u64().is_some_and(|n| n <= 10_000) },
    Field { name: "monthTellAt", default: || json!(80), check: |v| v.as_u64().is_some_and(|n| n <= 95) },
    // Every night, every week or never, and the folder it goes to.
    Field { name: "backupWhen", default: || json!(""), check: |v| one_of(v, &["", "night", "week"]) },
    Field { name: "backupTo", default: || json!(""), check: |v| v.as_str().is_some_and(|p| p.is_empty() || (p.len() <= 1000 && std::path::Path::new(p).is_absolute())) },
    // Minutes without anyone at the computer after which Mobius is locked; 0 for never.
    Field { name: "lockAfter", default: || json!(0), check: |v| v.as_u64().is_some_and(|n| [0, 5, 15, 30, 60].contains(&n)) },
    // How each app tells the person something while Mobius is in the background; whose mail and which messages.
    Field { name: "appNotices", default: || json!({}), check: is_app_notices },
    Field { name: "mailNoticesFrom", default: || json!("contacts"), check: |v| one_of(v, &["contacts", "everyone"]) },
    Field { name: "messagesNoticesFrom", default: || json!("everyone"), check: |v| one_of(v, &["everyone", "direct"]) },
    // On websites: one yes covers a site for the job, or every step is asked about; and the sites with a rule of their own.
    Field { name: "websiteUse", default: || json!("job"), check: |v| one_of(v, &["job", "ask"]) },
    Field { name: "websiteRules", default: || json!([]), check: is_website_rules },
    Field { name: "quickModel", default: || json!(""), check: is_quick_model },
    // The model that answers what is said to Live: empty (the chat's own) or `gateway|model`.
    Field { name: "liveModel", default: || json!(""), check: is_quick_model },
    // The model that sorts mail: empty (the chat's own) or one on this computer, `local|<its id>`.
    Field { name: "mailModel", default: || json!(""), check: |v| v.as_str().is_some_and(|s| s.is_empty() || (s.starts_with("local|") && s.len() <= 1006 && !s.contains('\0'))) },
    // Email sorted as it arrives, and learning from where the person puts it: empty until they are asked, then on or off.
    Field { name: "sortMail", default: || json!(""), check: |v| one_of(v, &["", "on", "off"]) },
    Field { name: "sortLearns", default: || json!(""), check: |v| one_of(v, &["", "on", "off"]) },
    Field { name: "findMeaning", default: || json!(""), check: |v| one_of(v, &["", "on", "off"]) },
    Field { name: "findPhotos", default: || json!(""), check: |v| one_of(v, &["", "on", "off"]) },
    // The model that makes pictures: empty (none) or `gateway|model`, as for the quick model.
    Field { name: "imageModel", default: || json!(""), check: is_quick_model },
    // The model that makes shots for Video: empty (the first the person's services have) or `gateway|model`.
    Field { name: "videoModel", default: || json!(""), check: is_quick_model },
    // The model that listens to recordings (audio.listen): empty (none: no sound is sent) or `gateway|model`.
    Field { name: "hearingModel", default: || json!(""), check: is_quick_model },
    // The address of the person's own listening server, used when the model above is `own|model`.
    Field { name: "hearingUrl", default: || json!("http://127.0.0.1:30000/v1"), check: is_voice_url },
    // The apps added from Abilities, beside Mobius's own: null is every app (an install from before Abilities).
    Field { name: "installedApps", default: || Value::Null, check: is_app_list },
    // Mail (marked): each account's signature, added under new messages, replies and forwards.
    Field { name: "mailSignatures", default: || json!({}), check: is_signatures },
    // Mail (marked): senders whose pictures from the web are shown; everyone else's wait for Show pictures.
    Field { name: "mailImagesFrom", default: || json!([]), check: is_senders },
    // Mail (marked): the inbox's own split tabs, each a name and a search, between Important and Waiting.
    Field { name: "mailSplits", default: || json!([]), check: is_splits },
    // Set once the app ids from before 2026-12-07 are moved over: Canvas (the whiteboard) became Board ("board"), and
    // Paint became Canvas ("canvas").
    Field { name: "contextIsChosen", default: || json!(false), check: is_flag },
    Field { name: "appIdsRenamed", default: || json!(false), check: is_flag },
];

const FORESIGHT_LOOKS: [&str; 5] = ["mail", "calendar", "money", "messages", "pages"];

fn foresight_looks_default() -> Value {
    json!({ "mail": true, "calendar": true, "money": true, "messages": false, "pages": true })
}

fn is_foresight_looks(v: &Value) -> bool {
    v.as_object().is_some_and(|o| o.len() == FORESIGHT_LOOKS.len() && FORESIGHT_LOOKS.iter().all(|k| o.get(*k).is_some_and(Value::is_boolean)))
}

pub fn open(file: PathBuf) -> Settings {
    let mut settings = Settings::open(file, &FIELDS);
    if settings.get()["approvalMode"] == "off" {
        settings.set(&json!({ "approvalMode": "smart" }));
    }
    let bindings = settings.get()["keybindings"].clone();
    let renewed = keys::renew(&bindings);
    if renewed != bindings {
        settings.set(&json!({ "keybindings": renewed }));
    }
    // From before the rename: "canvas" is the whiteboard there, and Paint since.
    let from_before = settings.get()["appIdsRenamed"] != true;
    if from_before {
        let installed = settings.get()["installedApps"].clone();
        if let Some(list) = installed.as_array() {
            let moved: Vec<Value> = list.iter().map(|id| match id.as_str() { Some("canvas") => json!("board"), Some("paint") => json!("canvas"), _ => id.clone() }).collect();
            settings.set(&json!({ "installedApps": moved }));
        }
        settings.set(&json!({ "appIdsRenamed": true }));
    }
    // Every setting is kept with the default it had, and 16,384 was the context size's: from now on Mobius picks it.
    if settings.get()["contextIsChosen"] != true {
        if settings.get()["localContext"] == 16384 {
            settings.set(&json!({ "localContext": AUTOMATIC_CONTEXT }));
        }
        settings.set(&json!({ "contextIsChosen": true }));
    }
    // Someone who kept the computer awake, on battery too, keeps that.
    if settings.get()["keepAwake"] == true {
        settings.set(&json!({ "stayAwake": "always", "keepAwake": false }));
    }
    // Someone who had every reply read aloud keeps that.
    if settings.get()["readAloud"] == true {
        settings.set(&json!({ "speakReplies": "always", "readAloud": false }));
    }
    let access = settings.get()["appAccess"].clone();
    let renewed = renew_app_access(&access, from_before);
    if renewed != access {
        settings.set(&json!({ "appAccess": renewed }));
    }
    settings
}

/// Every app at one of the three levels: the old ones put in the new words, and apps a setting left out following the mode.
pub fn renew_app_access(access: &Value, from_before: bool) -> Value {
    // "canvas" was the whiteboard before it was Board (2026-12-07) and is Paint since, so that level is the board's.
    Value::Object(
        APP_ACCESS_APPS
            .iter()
            .map(|app| {
                let saved = match *app {
                    // It wins over the default filled in for "board".
                    "board" if from_before => access.get("canvas").or_else(|| access.get("board")),
                    "canvas" if from_before => None,
                    app => access.get(app),
                };
                let level = saved.and_then(Value::as_str).filter(|l| matches!(*l, "follow" | "always" | "off")).unwrap_or("follow");
                ((*app).to_owned(), json!(level))
            })
            .collect(),
    )
}

#[cfg(test)]
mod access_tests {
    use super::*;

    #[test]
    fn the_voice_box_and_listening_back_are_kept() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("prefs.json");
        let tune = json!({ "pitch": -3.5, "mood": "calm", "blend": { "with": "am_onyx", "amount": 0.3 } });
        assert!(open(file.clone()).set(&json!({ "speakVoice": "nano:bm_lewis", "speakTune": tune, "speakCheck": false })));
        let kept = open(file.clone()).get();
        assert_eq!((&kept["speakTune"], &kept["speakCheck"]), (&tune, &json!(false)));
        let mine = json!([{ "name": "Boss", "voice": "nano:bm_lewis", "tune": tune, "speed": 0.9 }]);
        assert!(open(file.clone()).set(&json!({ "myVoices": mine })));
        assert_eq!(open(file.clone()).get()["myVoices"], mine);
        assert!(!open(file.clone()).set(&json!({ "myVoices": [mine[0], mine[0]] })), "two voices of one name");
        for bad in [json!("deep"), json!({ "pitch": [1] }), json!({ "blend": { "with": { "a": 1 } } })] {
            assert!(!open(file.clone()).set(&json!({ "speakTune": bad })), "{bad}");
        }
    }

    /// A preference the window has and this list doesn't is dropped without a word when it is changed.
    #[test]
    fn every_preference_the_window_has_is_kept_here() {
        let shared = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../packages/shared/src/ipc/settings.ts")).unwrap();
        let start = shared.find("export interface PreferencesSettings {").unwrap();
        let body = &shared[start..start + shared[start..].find("\n}").unwrap()];
        let names: Vec<&str> = body.lines().skip(1).filter(|l| l.starts_with("  ") && !l.starts_with("   ")).filter_map(|l| l.trim().split_once(':')).map(|(n, _)| n.trim_end_matches('?')).filter(|n| n.chars().all(char::is_alphanumeric)).collect();
        assert!(names.len() > 30, "{names:?}");
        let missing: Vec<&&str> = names.iter().filter(|n| !FIELDS.iter().any(|f| f.name == **n)).collect();
        assert!(missing.is_empty(), "not kept: {missing:?}");
    }

    #[test]
    fn keeping_the_computer_awake_carries_over_as_always() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(open(dir.path().join("fresh.json")).get()["stayAwake"], "plugged");
        let file = dir.path().join("prefs.json");
        std::fs::write(&file, r#"{ "keepAwake": true }"#).unwrap();
        assert_eq!(open(file.clone()).get()["stayAwake"], "always");
        assert!(open(file.clone()).set(&json!({ "stayAwake": "never" })));
        assert_eq!(open(file.clone()).get()["stayAwake"], "never");
        assert!(!open(file).set(&json!({ "stayAwake": "sometimes" })));
    }

    #[test]
    fn a_context_size_nobody_chose_is_left_to_mobius_once() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("p.json");
        let after = |saved: &str| {
            std::fs::write(&file, saved).unwrap();
            super::open(file.clone()).get()["localContext"].clone()
        };
        assert_eq!(after(r#"{ "localContext": 16384 }"#), AUTOMATIC_CONTEXT);
        assert_eq!(after(r#"{ "localContext": 8192 }"#), 8192);
        // Chosen since, it stays.
        assert!(super::open(file.clone()).set(&json!({ "localContext": 16384 })));
        assert_eq!(super::open(file.clone()).get()["localContext"], 16384);
    }

    #[test]
    fn having_replies_read_aloud_carries_over_as_always() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(open(dir.path().join("fresh.json")).get()["speakReplies"], "auto");
        let file = dir.path().join("prefs.json");
        std::fs::write(&file, r#"{ "readAloud": true }"#).unwrap();
        assert_eq!(open(file.clone()).get()["speakReplies"], "always");
        // Changed afterwards, the old choice doesn't come back.
        assert!(open(file.clone()).set(&json!({ "speakReplies": "never" })));
        assert_eq!(open(file.clone()).get()["speakReplies"], "never");
        assert!(!open(file).set(&json!({ "speakReplies": "loud" })));
    }

    #[test]
    fn app_ids_from_before_the_rename_carry_over_once() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("prefs.json");
        std::fs::write(&file, r#"{"installedApps":["notes","canvas","paint"],"appAccess":{"browser":"follow","notes":"follow","tasks":"follow","canvas":"off"}}"#).unwrap();
        let p = open(file.clone()).get();
        assert_eq!(p["installedApps"], json!(["notes", "board", "canvas"]));
        assert_eq!(p["appAccess"]["board"], "off");
        assert_eq!(p["appAccess"]["canvas"], "follow", "Paint did not have a level then");
        // Opened again, nothing moves twice.
        assert_eq!(open(file.clone()).get()["installedApps"], json!(["notes", "board", "canvas"]));
        // Since Paint has a level of its own, what is set for it stays Paint's.
        let mut access = open(file.clone()).get()["appAccess"].clone();
        access["canvas"] = json!("always");
        assert!(open(file.clone()).set(&json!({ "appAccess": access })));
        let again = open(file).get()["appAccess"].clone();
        assert_eq!((&again["canvas"], &again["board"]), (&json!("always"), &json!("off")));
    }

    #[test]
    fn propose_is_the_default_and_a_saved_off_is_read_as_act() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(open(dir.path().join("fresh.json")).get()["approvalMode"], "propose");
        let old = dir.path().join("old.json");
        std::fs::write(&old, r#"{ "approvalMode": "off" }"#).unwrap();
        assert_eq!(open(old.clone()).get()["approvalMode"], "smart");
        // And it stays so: the file was rewritten.
        assert_eq!(open(old).get()["approvalMode"], "smart");
        let kept = dir.path().join("kept.json");
        std::fs::write(&kept, r#"{ "approvalMode": "manual" }"#).unwrap();
        assert_eq!(open(kept).get()["approvalMode"], "manual");
    }

    #[test]
    fn old_app_levels_are_read_in_the_new_words() {
        let dir = tempfile::tempdir().unwrap();
        let old = dir.path().join("old.json");
        std::fs::write(&old, r#"{ "appAccess": { "browser": "ask", "notes": "act", "tasks": "off", "calendar": "read" } }"#).unwrap();
        let access = open(old.clone()).get()["appAccess"].clone();
        assert_eq!((access["browser"].as_str(), access["notes"].as_str(), access["tasks"].as_str(), access["calendar"].as_str(), access["mail"].as_str()), (Some("follow"), Some("follow"), Some("off"), Some("follow"), Some("follow")));
        assert_eq!(open(old).get()["appAccess"]["tasks"], "off");
        assert_eq!(open(dir.path().join("new.json")).get()["appAccess"]["notes"], "follow");
    }

    #[test]
    fn a_websites_rule_names_a_bare_host_once() {
        for good in [json!([]), json!([{ "site": "mybank.example", "rule": "look" }, { "site": "10.0.0.5", "rule": "ask" }, { "site": "localhost", "rule": "ask" }])] {
            assert!(is_website_rules(&good), "{good}");
        }
        for bad in [
            json!("x"), json!([{ "site": "https://mybank.example", "rule": "look" }]), json!([{ "site": "MyBank.example", "rule": "look" }]), json!([{ "site": "", "rule": "look" }]),
            json!([{ "site": "a..b", "rule": "look" }]), json!([{ "site": "a.example", "rule": "job" }]), json!([{ "site": "a.example", "rule": "ask", "more": 1 }]),
            json!([{ "site": "a.example", "rule": "ask" }, { "site": "a.example", "rule": "look" }]),
        ] {
            assert!(!is_website_rules(&bad), "{bad}");
        }
    }

    #[test]
    fn app_access_is_the_known_apps_at_known_levels() {
        assert!(is_app_access(&app_access_default()));
        assert!(is_app_access(&json!({ "browser": "off", "notes": "read", "tasks": "act" })), "saved before Calendar");
        assert!(is_app_access(&json!({ "browser": "off", "notes": "read", "tasks": "act", "calendar": "read" })));
        assert!(is_app_access(&json!({ "browser": "always", "notes": "follow", "tasks": "off" })));
        for bad in [json!({}), json!({ "browser": "ask", "notes": "ask" }), json!({ "browser": "ask", "notes": "ask", "tasks": "sometimes" }), json!({ "browser": "ask", "notes": "ask", "tasks": "ask", "fax": "ask" }), json!("ask")] {
            assert!(!is_app_access(&bad), "{bad}");
        }
    }
}

#[cfg(test)]
mod voice_tests {
    use super::*;

    #[test]
    fn voice_choices_are_kept_and_checked() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("preferences.json");
        let mut p = open(file.clone());
        assert_eq!(p.get()["listenWith"], "chat", "listening starts with the chat model's server");
        assert_eq!(p.get()["speakWith"], "off", "speaking is off until chosen");
        p.set(&json!({ "listenWith": "local", "listenUrl": "http://127.0.0.1:9000/v1", "speakWith": "elevenlabs", "speakVoice": "Rachel" }));
        let again = open(file);
        assert_eq!(again.get()["listenWith"], "local");
        assert_eq!(again.get()["listenUrl"], "http://127.0.0.1:9000/v1");
        assert_eq!(again.get()["speakVoice"], "Rachel");
        assert!(!is_voice_url(&json!("ftp://x")) && !is_voice_url(&json!("http://a b")) && is_voice_url(&json!("https://api.example/v1")));
        assert!(!one_of(&json!("whisper"), &LISTEN_WITH));
        assert_eq!(again.get()["listenModel"], "moonshine");
        let mut p = open(dir.path().join("device.json"));
        p.set(&json!({ "listenWith": "device", "listenModel": "small.en" }));
        assert_eq!((p.get()["listenWith"].as_str(), p.get()["listenModel"].as_str()), (Some("device"), Some("small.en")));
        p.set(&json!({ "listenModel": "large" }));
        assert_eq!(p.get()["listenModel"], "small.en", "a model Mobius doesn't have is not saved");
    }
}

#[cfg(test)]
mod update_tests {
    use super::*;

    #[test]
    fn updates_install_by_themselves_until_the_person_says_otherwise() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("preferences.json");
        let mut p = open(file.clone());
        assert_eq!(p.get()["autoUpdate"], true);
        p.set(&json!({ "autoUpdate": false }));
        assert_eq!(open(file.clone()).get()["autoUpdate"], false);
        p.set(&json!({ "autoUpdate": "yes" }));
        assert_eq!(open(file).get()["autoUpdate"], false, "only true or false is kept");
    }
}

#[cfg(test)]
mod signature_tests {
    use super::*;

    #[test]
    fn a_signature_per_account_is_kept_and_anything_else_refused() {
        assert!(is_signatures(&json!({})));
        assert!(is_signatures(&json!({ "acct-1": "Ana\nNorthway" })));
        assert!(!is_signatures(&json!([])));
        assert!(!is_signatures(&json!({ "": "x" })));
        assert!(!is_signatures(&json!({ "a": 1 })));
        assert!(!is_signatures(&json!({ "a": "x".repeat(2001) })));
        assert!(is_senders(&json!(["news@shop.example", "@github.com"])));
        assert!(!is_senders(&json!(["no at sign"])));
        assert!(!is_senders(&json!(["Big@x.example"])));
        assert!(!is_senders(&json!({})));
        assert!(is_splits(&json!([{ "name": "GitHub", "query": "from:github.com" }])));
        assert!(!is_splits(&json!([{ "name": "", "query": "from:x" }])));
        assert!(!is_splits(&json!([{ "name": "A", "query": "from:x", "more": 1 }])));
        assert!(!is_splits(&json!((0..9).map(|i| json!({ "name": format!("S{i}"), "query": "x" })).collect::<Vec<_>>())));
    }
}
