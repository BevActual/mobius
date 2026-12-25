//! Jobs from a phone (docs/design/mobius-job-runner.md, R2). A runner signs in to the team's chat with an account of
//! its own (`@p<account>r`, made by the server, password from the key bundle) and keeps one direct room with the
//! person. What the person writes there from any Matrix app becomes a job; "keep" or "discard" answers the newest
//! finished one; and the runner says there how each of its jobs went.
//!
//! The room is not end-to-end encrypted yet: what is written in it stays on the team's own homeserver.

use std::collections::BTreeMap;

use mobius_sync::job::{Job, State};
use mobius_sync::round::Device;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::{Res, ServerSync, now_ms};
use crate::apps::messages::matrix::{Matrix, Session, endpoint};

/// Where the runner's chat is, kept with its secrets.
const SECRET: &str = "server-sync:runner-chat";
/// What the room is called in the person's Matrix app.
const ROOM_NAME: &str = "Mobius runner";
const ROOM_TOPIC: &str = "Write a job and the runner does it. Reply keep or discard to the last one.";
/// Only messages and room changes matter to the runner.
const FILTER: &str = r#"{"presence":{"types":[]},"account_data":{"types":[]},"room":{"timeline":{"limit":50,"types":["m.room.message"]},"state":{"types":[]},"ephemeral":{"types":[]},"account_data":{"types":[]}}}"#;

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
struct Kept {
    session: Option<Session>,
    room: Option<String>,
    /// Where the last look at the room ended.
    since: Option<String>,
    /// What the room was last told about each job: its state.
    #[serde(default)]
    told: BTreeMap<String, State>,
}

/// What the runner does with a message the person wrote in the room.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Heard {
    /// A new job.
    Job(String),
    /// Keep or discard the newest finished job from the chat.
    Answer(State),
}

pub(super) fn heard(body: &str) -> Option<Heard> {
    let body = body.trim();
    match body.to_lowercase().trim_end_matches(['.', '!']) {
        "" => None,
        "keep" | "keep it" => Some(Heard::Answer(State::Kept)),
        "discard" | "discard it" | "undo" => Some(Heard::Answer(State::Discarded)),
        _ => Some(Heard::Job(body.to_string())),
    }
}

/// The newest job from the chat that waits for keep or discard.
pub(super) fn answerable(jobs: &BTreeMap<String, Job>) -> Option<String> {
    jobs.iter().filter(|(_, j)| j.from == "chat" && matches!(j.state, State::Done | State::NeedsYou)).max_by_key(|(_, j)| j.updated).map(|(id, _)| id.clone())
}

/// What to say in the room about a job of this runner's, when its state is new to the room.
pub(super) fn tell(job: &Job) -> Option<String> {
    let ask: String = job.ask.chars().take(80).collect();
    let result = job.result.as_deref().unwrap_or("").trim();
    match job.state {
        State::Running => Some(format!("On it: {ask}")),
        State::Done => Some(format!("{}\n\nReply keep or discard.", if result.is_empty() { "Done." } else { result })),
        State::NeedsYou => Some(format!("{result}\n\nReply keep or discard for what it did so far.")),
        State::Failed => Some(format!("That didn't work: {result}")),
        State::Undone => Some(format!("Put back what \"{ask}\" changed.")),
        _ => None,
    }
}

impl ServerSync {
    fn runner_chat_kept(&self) -> Kept {
        self.secrets.get(SECRET).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
    }

    fn keep_runner_chat_kept(&self, kept: &Kept) {
        if let Ok(t) = serde_json::to_string(kept) {
            self.secrets.put(SECRET, &t);
        }
    }

    /// At the end of a runner's round: reads the room, turns what the person wrote into jobs or answers, and says how
    /// its jobs went. Nothing here stops the round when the chat can't be reached.
    pub(super) fn keep_runner_chat(&self, device: &mut Device) {
        let Some(me) = self.lock().runner.clone() else { return };
        if let Err(e) = self.runner_chat_round(device, &me) {
            eprintln!("[runner] chat: {e}");
        }
    }

    fn runner_chat_round(&self, device: &mut Device, me: &str) -> Res<()> {
        let Ok((s, r)) = self.team_remote() else { return Ok(()) };
        if s.runner_password.is_empty() || s.chat_user.is_empty() {
            return Ok(());
        }
        let m = Matrix::new();
        let mut kept = self.runner_chat_kept();
        let session = match kept.session.clone() {
            Some(session) => session,
            None => {
                let made = r.runner_chat_account(&s.runner_password)?;
                let session = m.password_sign_in(&s.server, &made.user, &s.runner_password)?;
                kept.session = Some(session.clone());
                self.keep_runner_chat_kept(&kept);
                session
            }
        };
        let call = |method: &str, parts: &[&str], query: &[(&str, &str)], body: Option<&Value>| -> Res<Value> {
            let all: Vec<&str> = ["_matrix", "client"].iter().copied().chain(parts.iter().copied()).collect();
            m.call(method, &endpoint(&session.homeserver, &all, query)?, Some(&session.access), body)
        };
        let room = match kept.room.clone() {
            Some(room) => room,
            None => {
                let made = call("POST", &["v3", "createRoom"], &[], Some(&json!({ "preset": "trusted_private_chat", "is_direct": true, "invite": [s.chat_user], "name": ROOM_NAME, "topic": ROOM_TOPIC })))?;
                let room = made["room_id"].as_str().ok_or("the homeserver made no room")?.to_string();
                kept.room = Some(room.clone());
                self.keep_runner_chat_kept(&kept);
                room
            }
        };
        let say = |text: &str| -> Res<()> {
            let txn = format!("{}{}", now_ms(), text.len());
            call("PUT", &["v3", "rooms", &room, "send", "m.room.message", &txn], &[], Some(&json!({ "msgtype": "m.text", "body": text }))).map(|_| ())
        };

        // What the person wrote since the last look. The first look only notes where the room is.
        let mut query = vec![("filter", FILTER), ("timeout", "0"), ("set_presence", "offline")];
        if let Some(since) = kept.since.as_deref() {
            query.push(("since", since));
        }
        let first = kept.since.is_none();
        let answer = match call("GET", &["v3", "sync"], &query, None) {
            Ok(a) => a,
            Err(e) => {
                // Most likely the sign-in ran out: the next round signs in again (same account, same room).
                kept.session = None;
                self.keep_runner_chat_kept(&kept);
                return Err(e);
            }
        };
        let mut said = Vec::new();
        if !first {
            for e in answer["rooms"]["join"][room.as_str()]["timeline"]["events"].as_array().into_iter().flatten() {
                if e["sender"].as_str() == Some(s.chat_user.as_str()) && e["type"] == "m.room.message" {
                    if let Some(body) = e["content"]["body"].as_str() {
                        said.push(body.to_string());
                    }
                }
            }
        }
        if first {
            say("I'm your Mobius runner. Write a job here and I'll do it on your server; reply keep or discard when it's done.")?;
        }
        for body in said {
            match heard(&body) {
                Some(Heard::Job(ask)) => {
                    let job = Job::new(&ask, None, "chat", now_ms())?;
                    device.set_job(&super::jobs::new_id()?, &job)?;
                }
                Some(Heard::Answer(to)) => match answerable(&device.jobs()) {
                    Some(id) => {
                        if let Some(mut job) = device.jobs().remove(&id) {
                            job.state = to;
                            job.updated = now_ms();
                            device.set_job(&id, &job)?;
                            say(if to == State::Kept { "Kept." } else { "Putting it back." })?;
                        }
                    }
                    None => say("Nothing is waiting for keep or discard.")?,
                },
                None => {}
            }
        }
        kept.since = answer["next_batch"].as_str().map(str::to_string).or(kept.since);

        // How this runner's jobs from the chat went, once for each new state.
        for (id, job) in device.jobs() {
            if job.from != "chat" || job.runner.as_deref() != Some(me) || kept.told.get(&id) == Some(&job.state) {
                continue;
            }
            if let Some(text) = tell(&job) {
                say(&text)?;
            }
            kept.told.insert(id, job.state);
        }
        let live = device.jobs();
        kept.told.retain(|id, _| live.contains_key(id));
        self.keep_runner_chat_kept(&kept);
        Ok(())
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn what_the_person_writes_is_a_job_or_an_answer_to_the_newest_finished_one() {
        assert_eq!(heard("  Keep. "), Some(Heard::Answer(State::Kept)));
        assert_eq!(heard("discard"), Some(Heard::Answer(State::Discarded)));
        assert_eq!(heard("Write the weekly update"), Some(Heard::Job("Write the weekly update".into())));
        assert_eq!(heard("  "), None);
        let mut jobs = BTreeMap::new();
        for (id, from, state, at) in [("a", "chat", State::Done, 1), ("b", "chat", State::NeedsYou, 3), ("c", "PC", State::Done, 9), ("d", "chat", State::Running, 7)] {
            let mut j = Job::new("x", None, from, at).unwrap();
            j.state = state;
            j.updated = at;
            jobs.insert(id.to_string(), j);
        }
        assert_eq!(answerable(&jobs).as_deref(), Some("b"));
        let mut done = jobs["a"].clone();
        done.result = Some("Written to Docs.".into());
        assert!(tell(&done).unwrap().starts_with("Written to Docs."));
        assert!(tell(&jobs["d"]).unwrap().starts_with("On it"));
    }
}
