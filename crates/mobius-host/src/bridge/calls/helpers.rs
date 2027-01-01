//! The small helpers on this computer, from the window and in the background: email sorted as it arrives
//! (docs/design/small-helpers.md).
use super::super::*;
use crate::apps::mail::store;
use crate::assistant::ask_each::{Ask, Job};
use mobius_workspace::meaning::Kind;
use std::collections::HashMap;

/// What the thread that sorts email waits for, and what it remembers.
#[derive(Default)]
pub(in crate::bridge) struct Sorting {
    due: Arc<(Mutex<bool>, std::sync::Condvar)>,
    /// The emails no model could read: how often, and when last. Each is asked about again later and later.
    tries: Mutex<HashMap<String, (usize, std::time::Instant)>>,
    /// Why the unsure ones are not being read, for the person.
    problem: Mutex<Option<String>>,
    finding: Arc<(Mutex<bool>, std::sync::Condvar)>,
    /// How many of the documents, and of the photos, are read, of how many; and why the last round ended.
    read: [Mutex<Read>; 2],
}

#[derive(Default, Clone, PartialEq)]
struct Read { done: usize, of: usize, problem: Option<String> }

const KINDS: [Kind; 2] = [Kind::Words, Kind::Photos];
fn setting(kind: Kind) -> &'static str { match kind { Kind::Words => "findMeaning", Kind::Photos => "findPhotos" } }

impl Sorting {
    /// New email may have come: the sorting thread looks.
    pub(in crate::bridge) fn soon(&self) { ring(&self.due) }
    /// Whether an email is not to be asked about again yet: after a minute, ten minutes, then once an hour.
    fn waits(&self, id: &str) -> bool {
        lock(&self.tries).get(id).is_some_and(|(n, last)| last.elapsed() < Duration::from_secs([60, 600, 3600][n.saturating_sub(1).min(2)]))
    }
}

fn ring(due: &(Mutex<bool>, std::sync::Condvar)) {
    *lock(&due.0) = true;
    due.1.notify_all();
}

impl Bridge {
    pub(in crate::bridge) fn helpers_calls(&self, method: &str, args: &[Value]) -> Out {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let on = |i: usize| args.get(i).and_then(Value::as_bool);
        let done = |r: Result<(), String>| r.map_or_else(|message| json!({ "ok": false, "message": message }), |()| json!({ "ok": true }));
        Ok(match method {
            "state" => self.helpers_state(),
            "turn" => match (text(0), on(1)) {
                (Some("mail"), Some(on)) => self.turn_mail_sorting(on),
                (Some("documents"), Some(on)) => self.turn_finding(Kind::Words, on),
                (Some("photos"), Some(on)) => self.turn_finding(Kind::Photos, on),
                (Some("learn"), Some(on)) => { self.prefer(json!({ "sortLearns": if on { "on" } else { "off" } })); json!({ "ok": true }) }
                _ => json!({ "ok": false, "message": "That can’t be turned on." }),
            },
            // What is close in meaning, of what is turned on.
            "find" => match text(0).map(str::trim).filter(|t| !t.is_empty()) {
                Some(asked) => self.helpers.find(asked, self.on(Kind::Words), self.on(Kind::Photos)).unwrap_or_else(|message| json!({ "ok": false, "message": message })),
                None => json!({ "documents": [], "photos": [] }),
            },
            // The person put an email somewhere else. It is learned from only where they said yes to that.
            "place" => match (text(0), text(1)) {
                (Some(id), Some(group)) => done(self.mail.place(id, group).map(|(from, prompt)| {
                    if self.preference("sortLearns") == "on" {
                        let (helpers, emit, group) = (self.helpers.clone(), self.emit.clone(), group.to_owned());
                        std::thread::spawn(move || if helpers.learn(&from, &prompt, &group).is_ok() { emit(crate::helpers::EVENT, json!({})) });
                    }
                    (self.emit)("mobius:mail-changed", json!({ "by": "person" }));
                })),
                _ => json!({ "ok": false, "message": "An email and a place are needed." }),
            },
            "forget" => done(self.helpers.forget().map(|()| (self.emit)(crate::helpers::EVENT, json!({})))),
            _ => return Err(BridgeError::NotAvailable(format!("helpers.{method} is not available in this build yet."))),
        })
    }

    fn prefer(&self, change: Value) {
        lock(&self.preferences).set(&change);
        (self.emit)("mobius:preferences-changed", lock(&self.preferences).get());
    }

    fn helpers_state(&self) -> Value {
        let finds = |kind: Kind| {
            let read = lock(&self.sorting.read[kind as usize]).clone();
            json!({ "on": self.preference(setting(kind)), "done": read.done, "of": read.of, "problem": read.problem })
        };
        json!({
            "words": self.helpers.words.state(),
            "photos": self.helpers.photos.state(),
            "find": { "documents": finds(Kind::Words), "photos": finds(Kind::Photos) },
            "mail": { "on": self.preference("sortMail"), "learns": self.preference("sortLearns"), "learned": self.helpers.learned(), "problem": lock(&self.sorting.problem).clone() },
        })
    }

    fn turn_mail_sorting(&self, on: bool) -> Value {
        self.prefer(json!({ "sortMail": if on { "on" } else { "off" } }));
        if !on {
            self.mail.forget_places();
            *lock(&self.sorting.problem) = None;
            if !self.on(Kind::Words) { self.helpers.let_go(Kind::Words); }
            (self.emit)("mobius:mail-changed", json!({ "by": "person" }));
            (self.emit)(crate::helpers::EVENT, json!({}));
            return json!({ "ok": true });
        }
        lock(&self.sorting.tries).clear();
        self.get_words()
    }

    /// Fetches what reads words, then lets both that use it go on.
    fn get_words(&self) -> Value {
        let (sorting, finding) = (self.sorting.due.clone(), self.sorting.finding.clone());
        self.helpers.words.get(move || { ring(&sorting); ring(&finding) })
    }

    fn on(&self, kind: Kind) -> bool { self.preference(setting(kind)) == "on" }

    fn turn_finding(&self, kind: Kind, on: bool) -> Value {
        let mut change = serde_json::Map::new();
        change.insert(setting(kind).into(), json!(if on { "on" } else { "off" }));
        self.prefer(Value::Object(change));
        if on {
            let due = self.sorting.finding.clone();
            return match kind { Kind::Words => self.get_words(), Kind::Photos => self.helpers.photos.get(move || ring(&due)) };
        }
        // What was read goes too; a round under way sees to it itself as it stops.
        ring(&self.sorting.finding);
        *lock(&self.sorting.read[kind as usize]) = Read::default();
        let forgotten = self.helpers.forget_read(kind);
        if kind == Kind::Photos || self.preference("sortMail") != "on" { self.helpers.let_go(kind); }
        (self.emit)(crate::helpers::EVENT, json!({}));
        forgotten.map_or_else(|message| json!({ "ok": false, "message": message }), |()| json!({ "ok": true }))
    }

    /// Reads the documents and photos that are new, in the background, for as long as the bridge lives.
    pub(in crate::bridge) fn start_finding(self: &Arc<Self>) {
        let (weak, due) = (Arc::downgrade(self), self.sorting.finding.clone());
        ring(&due);
        std::thread::spawn(move || {
            loop {
                {
                    let held = lock(&due.0);
                    let (mut held, _) = due.1.wait_timeout_while(held, Duration::from_secs(60), |d| !*d).unwrap_or_else(std::sync::PoisonError::into_inner);
                    *held = false;
                }
                for kind in KINDS {
                    let Some(helpers) = weak.upgrade().map(|b| b.helpers.clone()) else { return };
                    read_now(&weak, &helpers, kind);
                }
            }
        });
    }

    /// One round of reading, at once.
    pub fn read_for_finding_now(self: &Arc<Self>) { for kind in KINDS { read_now(&Arc::downgrade(self), &self.helpers, kind); } }

    fn say_read(&self, kind: Kind, now: Read) {
        let mut said = lock(&self.sorting.read[kind as usize]);
        if *said == now { return }
        *said = now;
        drop(said);
        (self.emit)(crate::helpers::EVENT, json!({}));
    }

    /// Sorts email as it comes, for as long as the bridge lives, and puts away the model nobody has used for a while.
    pub(in crate::bridge) fn start_sorting(self: &Arc<Self>) {
        let (weak, due) = (Arc::downgrade(self), self.sorting.due.clone());
        self.sorting.soon();
        std::thread::spawn(move || {
            loop {
                let rung = {
                    let held = lock(&due.0);
                    let (mut held, _) = due.1.wait_timeout_while(held, Duration::from_secs(60), |d| !*d).unwrap_or_else(std::sync::PoisonError::into_inner);
                    std::mem::take(&mut *held)
                };
                let Some(bridge) = weak.upgrade() else { break };
                if rung { bridge.sort_mail_now(); }
                bridge.helpers.rest();
            }
        });
    }

    /// One round: the clear emails are put in their place, then the model for sorting mail reads the rest.
    pub fn sort_mail_now(&self) {
        if self.preference("sortMail") != "on" || !self.helpers.words.here() { return }
        let changed = || (self.emit)("mobius:mail-changed", json!({ "by": "another app" }));
        let learns = self.preference("sortLearns") == "on";
        let found = self.mail.sort_new(&|from, prompt| self.helpers.sort(from, prompt, learns), &|id| self.sorting.waits(id));
        let asks = match found {
            Ok((placed, asks)) => { if placed > 0 { changed(); } asks }
            Err(why) => return self.say_sorting(Some(why)),
        };
        if asks.is_empty() { return self.say_sorting(None) }
        let ids: Vec<String> = asks.iter().map(|(id, _)| id.clone()).collect();
        self.mail.set_reading(&ids);
        changed();
        let job = Job { conversation: "mail-sorting".into(), system: store::SORT_SYSTEM.to_owned(), asks: asks.into_iter().map(|(id, prompt)| Ask { id, prompt }).collect(), max_tokens: Some(120), chat: true, format: Some(store::sort_format()), ..Default::default() };
        let answers = self.ask_for_mail(&job);
        self.mail.set_reading(&[]);
        // Turned off while the model was reading: nothing is placed any more.
        if self.preference("sortMail") == "on" {
            let (without, why) = match answers {
                Ok(answers) => { let why = answers.iter().find_map(|(_, a)| a.as_ref().err().cloned()); (self.mail.sort_read(&answers), why) }
                Err(why) => (ids, Some(why)),
            };
            let mut tries = lock(&self.sorting.tries);
            for id in &without { let n = tries.get(id).map_or(0, |t| t.0); tries.insert(id.clone(), (n + 1, std::time::Instant::now())); }
            drop(tries);
            self.say_sorting(why.filter(|_| !without.is_empty()));
        }
        changed();
    }

    fn say_sorting(&self, problem: Option<String>) {
        let mut said = lock(&self.sorting.problem);
        if *said == problem { return }
        *said = problem;
        drop(said);
        (self.emit)(crate::helpers::EVENT, json!({}));
    }
}

/// Reads what is new of one kind, without keeping the bridge: it may go while this is at work.
fn read_now(bridge: &std::sync::Weak<Bridge>, helpers: &crate::helpers::Helpers, kind: Kind) {
    let on = || bridge.upgrade().filter(|b| b.on(kind));
    if on().is_none() { return }
    let (mut at, mut told) = ((0, 0), None::<std::time::Instant>);
    let ended = helpers.read(kind, &mut |done, of| {
        at = (done, of);
        let Some(bridge) = on() else { return false };
        // Said about once a second, and at its end.
        if done == of || told.is_none_or(|t| t.elapsed() >= Duration::from_secs(1)) {
            told = Some(std::time::Instant::now());
            bridge.say_read(kind, Read { done, of, problem: None });
        }
        true
    });
    match (on(), ended) {
        (None, _) => { let _ = helpers.forget_read(kind); }
        (Some(bridge), Err(why)) => bridge.say_read(kind, Read { done: at.0, of: at.1, problem: Some(why) }),
        _ => {}
    }
}
