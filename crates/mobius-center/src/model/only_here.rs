//! "Only this computer" (Settings, Models): while it is on, nothing Mobius does asks a model somewhere else. The core
//! holds the same rule around its own providers (mobius_agent::only_here); this is where it is kept, and what the host
//! asks before it sends words, sound or pictures to a service itself.
//!
//! It has a file of its own rather than a place in the preferences: those fall back to their defaults when their file is
//! damaged, and this must never turn itself off.
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use mobius_agent::only_here::{is_here, is_paid, month_used, refusal};
use serde_json::{Value, json};

pub struct OnlyHere {
    file: PathBuf,
    on: Arc<AtomicBool>,
    /// The person's limit for the month is reached (Settings, Models, Usage): what is paid for is not asked either.
    used: Arc<AtomicBool>,
}

impl OnlyHere {
    /// Off when it was never turned on. A file that is there and cannot be read counts as on.
    pub fn open(file: PathBuf) -> OnlyHere {
        let on = match std::fs::read(&file) {
            Ok(text) => serde_json::from_slice::<Value>(&text).ok().and_then(|v| v["on"].as_bool()).unwrap_or(true),
            Err(e) => e.kind() != std::io::ErrorKind::NotFound,
        };
        OnlyHere { file, on: Arc::new(AtomicBool::new(on)), used: Arc::default() }
    }

    pub fn is_on(&self) -> bool {
        self.on.load(Ordering::SeqCst)
    }

    /// The same rule, for whoever follows it.
    pub fn shared(&self) -> Arc<AtomicBool> {
        self.on.clone()
    }

    /// Whether the month's limit is reached, for whoever follows it.
    pub fn month(&self) -> Arc<AtomicBool> {
        self.used.clone()
    }

    /// Says so when it could not be kept: nothing has changed then.
    pub fn set(&self, on: bool) -> Result<(), String> {
        if !mobius_save::keep(&self.file, &json!({ "on": on })) {
            return Err(format!("Mobius could not save this, so Only this computer is still {}.", if self.is_on() { "on" } else { "off" }));
        }
        self.on.store(on, Ordering::SeqCst);
        Ok(())
    }

    /// Whether `who`, answering at `address`, may be sent something. No address yet is for the caller to explain.
    pub fn may_ask(&self, address: &str, who: &str) -> Result<(), String> {
        self.may_reach(address, who)?;
        if self.used.load(Ordering::SeqCst) && is_paid(address) { Err(month_used(who)) } else { Ok(()) }
    }

    /// The same for what costs nothing, such as asking a service which models it has.
    pub fn may_reach(&self, address: &str, who: &str) -> Result<(), String> {
        if self.is_on() && !address.is_empty() && !is_here(address) { Err(refusal(who)) } else { Ok(()) }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;
    use std::path::Path;

    #[test]
    fn it_lasts_and_a_damaged_file_does_not_turn_it_off() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("only-here.json");
        let rule = OnlyHere::open(file.clone());
        assert!(!rule.is_on() && rule.may_ask("https://api.example.com/v1", "Example").is_ok());
        rule.set(true).unwrap();
        assert!(OnlyHere::open(file.clone()).is_on());
        assert_eq!(rule.may_ask("https://api.example.com/v1", "Example").unwrap_err(), "Only this computer is on, so Example was not asked and nothing was sent.");
        assert!(rule.may_ask("http://192.168.1.9:8000/v1", "it").is_err() && rule.may_ask("http://127.0.0.1:8000/v1", "it").is_ok() && rule.may_ask("", "it").is_ok());
        for damaged in ["", "{", "[]", "{\"on\":\"no\"}"] {
            std::fs::write(&file, damaged).unwrap();
            assert!(OnlyHere::open(file.clone()).is_on(), "{damaged:?}");
        }
        rule.set(false).unwrap();
        assert!(!OnlyHere::open(file).is_on());
        // Where nothing can be written, it stays as it was and says so.
        let nowhere = OnlyHere::open(dir.path().join("only-here.json").join("x"));
        let was = nowhere.is_on();
        assert!(nowhere.set(!was).is_err() && nowhere.is_on() == was);
    }

    #[test]
    fn with_the_month_used_only_what_is_paid_for_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let rule = OnlyHere::open(dir.path().join("only-here.json"));
        rule.month().store(true, Ordering::SeqCst);
        assert_eq!(rule.may_ask("https://api.example.com/v1", "Example").unwrap_err(), "This month's spending limit is reached, so Example was not asked and nothing was sent.");
        assert!(rule.may_reach("https://api.example.com/v1", "Example").is_ok());
        assert!(rule.may_ask("http://127.0.0.1:1/v1", "it").is_ok() && rule.may_ask("chatgpt://subscription", "it").is_ok() && rule.may_ask("", "it").is_ok());
    }

    /// Files that send something to a model. Each asks the rule first, or is only ever given an address that was asked
    /// about (Bridge::image_model, shot_service, hearing_model, sound_at, loop_at, voices_for and AgentService).
    const ASKS_A_MODEL: [&str; 11] = [
        "apps/code/code_suggest.rs", "apps/music/sound_loop.rs", "apps/music/sound_make.rs", "apps/three_d/model_make.rs", "assistant/agent.rs", "bridge/voice.rs", "making/images.rs", "making/on_card.rs",
        "making/shots.rs", "sound/hearing.rs", "sound/voice.rs",
    ];
    /// Files that reach the network for something else: the person's mail, calendars, files and messages, pages,
    /// sign-ins, downloads and price lists. "Only this computer" is about models and leaves these as they are.
    const NOT_A_MODEL: [&str; 29] = [
        "apps/browser/ad_block.rs", "apps/calendar/calendar_accounts.rs", "apps/calendar/calendar_sign_in.rs", "apps/calendar/graph_calendar.rs", "apps/code/code_extensions.rs",
        "apps/contacts/contact_accounts.rs", "apps/docs/papers_web.rs", "apps/files/drives.rs", "apps/files/dropbox.rs", "apps/files/google_drive.rs", "apps/files/onedrive.rs",
        "apps/files/s3.rs", "apps/mail/store.rs", "apps/media/media_lib.rs", "apps/messages/homeserver.rs", "apps/messages/matrix.rs", "apps/messages/slack.rs", "apps/messages/teams.rs",
        "apps/passwords/password_check.rs", "assistant/mcp_sign_in.rs", "assistant/skills_repo.rs", "assistant/web.rs", "model/usage.rs", "sign_in/chatgpt.rs", "sign_in/device_sign_in.rs",
        "sign_in/key_sign_in.rs", "sound/sound_local.rs", "sound/voice_local.rs", "sync/phone_push.rs",
    ];

    fn rust_files(dir: &Path, out: &mut Vec<PathBuf>) {
        for entry in std::fs::read_dir(dir).unwrap().flatten() {
            let path = entry.path();
            if path.is_dir() { rust_files(&path, out) } else if path.extension().is_some_and(|e| e == "rs") { out.push(path) }
        }
    }

    #[test]
    fn every_file_that_reaches_the_network_has_been_looked_at_for_this_rule() {
        let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut files = Vec::new();
        rust_files(&src, &mut files);
        let found: BTreeSet<String> = files
            .iter()
            .filter(|f| std::fs::read_to_string(f).unwrap().contains(concat!("ureq::", "Agent")))
            .map(|f| f.strip_prefix(&src).unwrap().to_string_lossy().replace('\\', "/"))
            .collect();
        let known: BTreeSet<String> = ASKS_A_MODEL.iter().chain(&NOT_A_MODEL).map(|f| (*f).to_owned()).collect();
        let new: Vec<_> = found.difference(&known).collect();
        assert!(new.is_empty(), "these reach the network and are on neither list: if one asks a model, have it ask OnlyHere::may_ask first: {new:?}");
    }
}
