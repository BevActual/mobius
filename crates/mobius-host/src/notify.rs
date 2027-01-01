//! What, if anything, to tell the person about something the agent did while they were elsewhere. Only the kind of thing and
//! the tool's name are ever used: not what was asked, typed or read, and not an error message, because a notice can appear
//! on a lock screen.
use serde_json::{Map, Value, json};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Notice {
    /// `needs-you`, `finished`, `download` or `reminder`.
    pub kind: &'static str,
    pub title: String,
    pub body: String,
    /// The conversation to open when the notice is clicked.
    pub conversation: Option<String>,
    /// What an app's own notice is about, as the window gave it: the window opens it when the notice is clicked.
    pub open: Option<Value>,
    pub silent: bool,
}

impl Notice {
    pub fn to_json(&self) -> Value {
        json!({ "kind": self.kind, "title": self.title, "body": self.body, "conversation": self.conversation, "open": self.open, "silent": self.silent })
    }
}

fn flag(prefs: &Value, name: &str) -> bool {
    prefs.get(name).and_then(Value::as_bool).unwrap_or(false)
}

/// How an app tells the person something (Settings, Notifications, By app): None when it does not, else whether it is
/// silent. What was never chosen is as it is set here.
pub fn of_app(prefs: &Value, app: &str) -> Option<bool> {
    // The older switch for downloads still turns them off.
    if app == "browser" && !flag(prefs, "notifyDownloads") {
        return None;
    }
    let usual = if matches!(app, "mail" | "money") { "silent" } else { "sound" };
    match prefs.pointer(&format!("/appNotices/{app}")).and_then(Value::as_str).unwrap_or(usual) {
        "off" => None,
        how => Some(how == "silent" || flag(prefs, "muteSounds")),
    }
}

/// `notification` is a checked agent notification (`{method, params}`); `focused` says whether a Mobius window has the focus.
pub fn decide_notice(notification: &Value, prefs: &Value, focused: bool) -> Option<Notice> {
    if focused || notification.get("method").and_then(Value::as_str) != Some("agent.event") {
        return None;
    }
    let params = notification.get("params")?;
    let conversation = params.get("conversation").and_then(Value::as_str).map(str::to_owned);
    let event = params.get("event")?;
    let silent = flag(prefs, "muteSounds");
    let scheduled = conversation.as_deref().is_some_and(crate::assistant::schedules::is_scheduled_run);
    match event.get("kind").and_then(Value::as_str)? {
        "needs_approval" if flag(prefs, "notifyNeedsYou") => {
            let tool = event.get("tool").and_then(Value::as_str)?;
            // Auto counting down before it sends or deletes: it goes ahead on its own unless stopped.
            if event.get("countdown_ms").is_some_and(Value::is_u64) {
                return Some(Notice { kind: "needs-you", title: AHEAD.into(), body: format!("In a few seconds it will use {tool}. Open Mobius to stop it."), conversation, open: None, silent });
            }
            Some(Notice { kind: "needs-you", title: "Mobius needs you".into(), body: format!("It is waiting to use {tool}."), conversation, open: None, silent })
        }
        // A question waits for you as an approval does. Only that there is one is said, never the question itself.
        "question" if flag(prefs, "notifyNeedsYou") => Some(Notice { kind: "needs-you", title: "Mobius needs you".into(), body: "It has a question for you.".into(), conversation, open: None, silent }),
        // A scheduled request ran on its own, maybe with the window closed and Mobius in the tray: its result waits
        // to be looked at, and any changes to be kept or discarded.
        "done" if flag(prefs, "notifyFinished") && scheduled => {
            Some(Notice { kind: "finished", title: "A scheduled request is ready".into(), body: "Open Mobius to review what it did.".into(), conversation, open: None, silent })
        }
        "failed" if flag(prefs, "notifyFinished") && scheduled => {
            Some(Notice { kind: "finished", title: "A scheduled request stopped".into(), body: "Something went wrong. Open Mobius to see what.".into(), conversation, open: None, silent })
        }
        "done" if flag(prefs, "notifyFinished") => Some(Notice { kind: "finished", title: "Mobius finished".into(), body: "Your request is done.".into(), conversation, open: None, silent }),
        "failed" if flag(prefs, "notifyFinished") => {
            Some(Notice { kind: "finished", title: "Mobius stopped".into(), body: "Something went wrong. Open Mobius to see what.".into(), conversation, open: None, silent })
        }
        _ => None,
    }
}

/// Minutes after midnight for a stored `HH:MM`, or None for empty or anything else.
fn clock(prefs: &Value, name: &str) -> Option<u32> {
    let (h, m) = prefs.get(name)?.as_str()?.split_once(':')?;
    let (h, m) = (h.parse::<u32>().ok()?, m.parse::<u32>().ok()?);
    (h < 24 && m < 60).then_some(h * 60 + m)
}

/// Whether `minute` (after midnight, local time) falls in the quiet hours chosen in Settings › Notifications. A window that
/// starts after it ends runs over midnight (22:00 to 07:00); the same start and end, or either one empty, means none.
pub fn in_quiet_hours(prefs: &Value, minute: u32) -> bool {
    match (clock(prefs, "quietFrom"), clock(prefs, "quietTo")) {
        (Some(from), Some(to)) if from < to => (from..to).contains(&minute),
        (Some(from), Some(to)) if from > to => minute >= from || minute < to,
        _ => false,
    }
}

/// Whether it is quiet hours now, by this computer's clock.
pub fn quiet_now(prefs: &Value) -> bool {
    use chrono::Timelike;
    let now = chrono::Local::now();
    in_quiet_hours(prefs, now.hour() * 60 + now.minute())
}

/// In quiet hours nothing is shown, except Mobius about to go ahead on its own (Auto counting down), which is still
/// shown, without a sound, because it acts unless stopped.
pub fn hush(notice: Notice, quiet: bool) -> Option<Notice> {
    if !quiet {
        return Some(notice);
    }
    (notice.kind == "needs-you" && notice.title == AHEAD).then_some(Notice { silent: true, ..notice })
}

const AHEAD: &str = "Mobius is about to go ahead";

const MAX_BODY: usize = 80;

/// A download that has just finished: `before` and `after` are the list entries (`{name, state, ...}`) either side of the change.
pub fn decide_download_notice(before: Option<&Value>, after: &Value, prefs: &Value, focused: bool) -> Option<Notice> {
    let silent = of_app(prefs, "browser").filter(|_| !focused)?;
    let state = |v: &Value| v.get("state").and_then(Value::as_str).map(str::to_owned);
    if before.and_then(state).as_deref() != Some("downloading") || state(after).as_deref() != Some("done") {
        return None;
    }
    let name = after.get("name").and_then(Value::as_str)?;
    let body: String = if name.chars().count() > MAX_BODY { format!("{}…", name.chars().take(MAX_BODY - 1).collect::<String>()) } else { name.to_owned() };
    Some(Notice { kind: "download", title: "Download finished".into(), body, conversation: None, open: None, silent })
}

/// Entries of a download list by id, for comparing one list with the next.
pub fn by_id(list: &Value) -> Map<String, Value> {
    list.as_array().into_iter().flatten().filter_map(|e| Some((e.get("id")?.as_str()?.to_owned(), e.clone()))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn prefs() -> Value {
        json!({ "notifyNeedsYou": true, "notifyFinished": true, "notifyDownloads": true, "muteSounds": false })
    }
    fn event(kind: &str, extra: Value) -> Value {
        let mut e = json!({ "kind": kind });
        e.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        json!({ "method": "agent.event", "params": { "conversation": "c-main-abc", "turn": 1, "event": e } })
    }

    #[test]
    fn each_app_tells_with_a_sound_without_one_or_not_at_all() {
        let mut p = prefs();
        assert_eq!([of_app(&p, "calendar"), of_app(&p, "messages"), of_app(&p, "mail"), of_app(&p, "money")], [Some(false), Some(false), Some(true), Some(true)]);
        p["appNotices"] = json!({ "calendar": "off", "mail": "sound", "browser": "silent" });
        assert_eq!([of_app(&p, "calendar"), of_app(&p, "mail"), of_app(&p, "browser")], [None, Some(false), Some(true)]);
        p["muteSounds"] = json!(true);
        assert_eq!(of_app(&p, "mail"), Some(true), "muted for all of Mobius");
        p["notifyDownloads"] = json!(false);
        assert_eq!(of_app(&p, "browser"), None);
    }

    #[test]
    fn needing_you_says_which_tool_and_nothing_else() {
        let n = decide_notice(&event("needs_approval", json!({ "tool": "browser.tabs", "arguments": { "secret": "x" }, "request_id": 1, "call_id": "k" })), &prefs(), false).unwrap();
        assert_eq!((n.kind, n.title.as_str(), n.body.as_str(), n.conversation.as_deref(), n.silent), ("needs-you", "Mobius needs you", "It is waiting to use browser.tabs.", Some("c-main-abc"), false));
        assert!(!n.to_json().to_string().contains("secret"));
    }

    #[test]
    fn a_question_is_told_as_needing_you_without_the_question() {
        let n = decide_notice(&event("question", json!({ "call_id": "q", "question": "Book the Casa Amora for $5,420?", "choices": [] })), &prefs(), false).unwrap();
        assert_eq!((n.kind, n.title.as_str(), n.body.as_str()), ("needs-you", "Mobius needs you", "It has a question for you."));
        assert!(!n.to_json().to_string().contains("Casa"));
        let mut off = prefs();
        off["notifyNeedsYou"] = json!(false);
        assert_eq!(decide_notice(&event("question", json!({ "call_id": "q", "question": "?", "choices": [] })), &off, false), None);
    }

    #[test]
    fn finishing_and_failing_are_told_without_the_reason() {
        let done = decide_notice(&event("done", json!({})), &prefs(), false).unwrap();
        assert_eq!((done.title.as_str(), done.body.as_str()), ("Mobius finished", "Your request is done."));
        let failed = decide_notice(&event("failed", json!({ "message": "the key sk-123 was rejected" })), &prefs(), false).unwrap();
        assert_eq!(failed.title, "Mobius stopped");
        assert!(!failed.to_json().to_string().contains("sk-123"));
    }

    #[test]
    fn a_scheduled_run_that_finished_says_it_is_ready_to_review() {
        let mut n = event("done", json!({}));
        n["params"]["conversation"] = json!(crate::assistant::schedules::conversation_for_run(None));
        let done = decide_notice(&n, &prefs(), false).unwrap();
        assert_eq!((done.title.as_str(), done.body.as_str()), ("A scheduled request is ready", "Open Mobius to review what it did."));
        assert_eq!(done.conversation, n["params"]["conversation"].as_str().map(str::to_owned));
        n["params"]["conversation"] = json!(crate::assistant::schedules::conversation_for_run(Some("ab12cd")));
        n["params"]["event"] = json!({ "kind": "failed", "message": "m" });
        assert_eq!(decide_notice(&n, &prefs(), false).unwrap().title, "A scheduled request stopped");
    }

    #[test]
    fn nothing_is_said_while_a_window_has_the_focus_or_for_other_events_or_when_the_kind_is_off() {
        assert_eq!(decide_notice(&event("done", json!({})), &prefs(), true), None);
        for kind in ["message", "tool_call", "tool_result", "cancelled"] {
            assert_eq!(decide_notice(&event(kind, json!({ "text": "x", "call_id": "k", "name": "n", "is_error": false })), &prefs(), false), None, "{kind}");
        }
        assert_eq!(decide_notice(&json!({ "method": "agent.delta", "params": { "conversation": "c", "turn": 1, "text": "x" } }), &prefs(), false), None);
        let mut off = prefs();
        off["notifyNeedsYou"] = json!(false);
        assert_eq!(decide_notice(&event("needs_approval", json!({ "tool": "t" })), &off, false), None);
        assert!(decide_notice(&event("done", json!({})), &off, false).is_some(), "the other kind is unaffected");
        off["notifyFinished"] = json!(false);
        assert_eq!(decide_notice(&event("done", json!({})), &off, false), None);
        assert_eq!(decide_notice(&event("failed", json!({ "message": "m" })), &off, false), None);
    }

    #[test]
    fn muting_makes_notices_silent() {
        let mut quiet = prefs();
        quiet["muteSounds"] = json!(true);
        assert!(decide_notice(&event("done", json!({})), &quiet, false).unwrap().silent);
    }

    fn entry(state: &str, name: &str) -> Value {
        json!({ "id": "dl-1", "name": name, "state": state })
    }

    #[test]
    fn a_download_is_announced_once_when_it_goes_from_running_to_done() {
        let n = decide_download_notice(Some(&entry("downloading", "file.txt")), &entry("done", "file.txt"), &prefs(), false).unwrap();
        assert_eq!((n.kind, n.title.as_str(), n.body.as_str(), n.conversation), ("download", "Download finished", "file.txt", None));
        assert_eq!(decide_download_notice(Some(&entry("done", "file.txt")), &entry("done", "file.txt"), &prefs(), false), None, "already done");
        assert_eq!(decide_download_notice(None, &entry("done", "file.txt"), &prefs(), false), None, "never seen running");
        assert_eq!(decide_download_notice(Some(&entry("downloading", "f")), &entry("failed", "f"), &prefs(), false), None);
        assert_eq!(decide_download_notice(Some(&entry("downloading", "f")), &entry("done", "f"), &prefs(), true), None, "focused");
        let mut off = prefs();
        off["notifyDownloads"] = json!(false);
        assert_eq!(decide_download_notice(Some(&entry("downloading", "f")), &entry("done", "f"), &off, false), None);
    }

    #[test]
    fn a_long_download_name_is_shortened() {
        let long = "n".repeat(200);
        let n = decide_download_notice(Some(&entry("downloading", &long)), &entry("done", &long), &prefs(), false).unwrap();
        assert_eq!(n.body.chars().count(), 80);
        assert!(n.body.ends_with('…'));
    }

    #[test]
    fn quiet_hours_run_over_midnight_and_need_both_ends() {
        let mut p = prefs();
        p["quietFrom"] = json!("22:00");
        p["quietTo"] = json!("07:30");
        assert!(in_quiet_hours(&p, 22 * 60));
        assert!(in_quiet_hours(&p, 3 * 60));
        assert!(in_quiet_hours(&p, 7 * 60 + 29));
        assert!(!in_quiet_hours(&p, 7 * 60 + 30));
        assert!(!in_quiet_hours(&p, 12 * 60));
        p["quietFrom"] = json!("13:00");
        p["quietTo"] = json!("14:00");
        assert!(in_quiet_hours(&p, 13 * 60 + 30));
        assert!(!in_quiet_hours(&p, 14 * 60));
        for (from, to) in [("", "07:00"), ("09:00", "09:00"), ("25:00", "07:00"), ("9", "10:00")] {
            p["quietFrom"] = json!(from);
            p["quietTo"] = json!(to);
            assert!(!in_quiet_hours(&p, 9 * 60), "{from}-{to}");
        }
        assert!(!in_quiet_hours(&prefs(), 0), "none chosen");
    }

    #[test]
    fn quiet_hours_keep_only_auto_going_ahead_and_make_it_silent() {
        let done = decide_notice(&event("done", json!({})), &prefs(), false).unwrap();
        assert_eq!(hush(done.clone(), false), Some(done.clone()));
        assert_eq!(hush(done, true), None);
        let asks = decide_notice(&event("needs_approval", json!({ "tool": "t" })), &prefs(), false).unwrap();
        assert_eq!(hush(asks, true), None);
        let ahead = decide_notice(&event("needs_approval", json!({ "tool": "mail.send", "countdown_ms": 5000 })), &prefs(), false).unwrap();
        let kept = hush(ahead, true).unwrap();
        assert!(kept.silent);
        assert_eq!(kept.title, "Mobius is about to go ahead");
    }

    #[test]
    fn lists_are_compared_by_id() {
        let m = by_id(&json!([{ "id": "dl-1", "state": "done" }, { "id": "dl-2" }, { "name": "no id" }, 5]));
        assert_eq!(m.keys().cloned().collect::<Vec<_>>(), vec!["dl-1", "dl-2"]);
    }
}
