//! The small helpers on this computer, from the window and in the background: email sorted as it arrives
//! (docs/design/small-helpers.md).
use super::super::*;
use crate::apps::mail::store;
use crate::assistant::ask_each::{Ask, Job};
use std::collections::HashMap;

/// What the thread that sorts email waits for, and what it remembers.
#[derive(Default)]
pub(in crate::bridge) struct Sorting {
    due: Arc<(Mutex<bool>, std::sync::Condvar)>,
    /// The emails no model could read: how often, and when last. Each is asked about again later and later.
    tries: Mutex<HashMap<String, (usize, std::time::Instant)>>,
    /// Why the unsure ones are not being read, for the person.
    problem: Mutex<Option<String>>,
}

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
                (Some("learn"), Some(on)) => { self.prefer(json!({ "sortLearns": if on { "on" } else { "off" } })); json!({ "ok": true }) }
                _ => json!({ "ok": false, "message": "That can’t be turned on." }),
            },
            "stop" => self.helpers.words.stop(),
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
        json!({
            "words": self.helpers.words.state(),
            "mail": { "on": self.preference("sortMail"), "learns": self.preference("sortLearns"), "learned": self.helpers.learned(), "problem": lock(&self.sorting.problem).clone() },
        })
    }

    fn turn_mail_sorting(&self, on: bool) -> Value {
        self.prefer(json!({ "sortMail": if on { "on" } else { "off" } }));
        if !on {
            self.mail.forget_places();
            *lock(&self.sorting.problem) = None;
            (self.emit)("mobius:mail-changed", json!({ "by": "person" }));
            (self.emit)(crate::helpers::EVENT, json!({}));
            return json!({ "ok": true });
        }
        lock(&self.sorting.tries).clear();
        let due = self.sorting.due.clone();
        self.helpers.words.get(move || ring(&due))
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
