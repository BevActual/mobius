//! Conversations with Google Antigravity, the second agent: each one is a running `agy acp` session in the Mobius
//! workspace (`mobius_claude::antigravity`). What Antigravity does reaches the window as the same conversation
//! progress the core sends for Mobius's own agent, and its permission questions are asked on the same approval card.
//!
//! Antigravity keeps the conversation itself; Mobius keeps a copy of what was said and done, so the conversation can be
//! read again after Mobius restarts (a new session then starts with the next message).
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use mobius_agent::message::{Message, ToolCall};
use mobius_claude::antigravity::{Agent, Choice, Permission, Stopper, Update};
use serde_json::{Value, json};

use crate::agent::is_conversation_id;

pub type Notify = Arc<dyn Fn(&str, &Value) + Send + Sync>;

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

/// What Mobius keeps of one conversation with Antigravity.
#[derive(Default, serde::Serialize, serde::Deserialize)]
struct Transcript {
    messages: Vec<Message>,
    updated_ms: u64,
}

/// A permission question waiting for the person.
struct Asking {
    conversation: String,
    call_id: String,
    title: String,
    input: Value,
    answer: Sender<Choice>,
}

struct Running {
    stop: Arc<AtomicBool>,
    stopper: Option<Stopper>,
}

pub struct Antigravity {
    command: Mutex<Option<PathBuf>>,
    folder: PathBuf,
    store: PathBuf,
    agents: Mutex<HashMap<String, Arc<Mutex<Agent>>>>,
    running: Arc<Mutex<HashMap<String, Running>>>,
    pending: Arc<Mutex<HashMap<u64, Asking>>>,
    /// Turn and approval numbers, far above the core's own so the two never meet.
    next: AtomicU64,
}

impl Antigravity {
    /// `folder` is where Antigravity works (the Mobius workspace); `store` keeps the transcripts.
    pub fn new(folder: PathBuf, store: PathBuf) -> Antigravity {
        Antigravity { command: Mutex::new(None), folder, store, agents: Mutex::default(), running: Arc::default(), pending: Arc::default(), next: AtomicU64::new(1 << 40) }
    }

    /// Tests run a stand-in CLI.
    pub fn use_command(&self, command: &Path) {
        *lock(&self.command) = Some(command.to_path_buf());
    }

    pub fn command(&self) -> Option<PathBuf> {
        lock(&self.command).clone()
    }

    /// The CLI, if it is installed.
    pub fn program(&self) -> Option<PathBuf> {
        mobius_claude::antigravity::find(self.command().as_deref())
    }

    fn path(&self, conversation: &str) -> PathBuf {
        self.store.join(format!("{conversation}.json"))
    }

    fn load(&self, conversation: &str) -> Option<Transcript> {
        serde_json::from_str(&std::fs::read_to_string(self.path(conversation)).ok()?).ok()
    }

    /// Whether this conversation is Antigravity's.
    pub fn owns(&self, conversation: &str) -> bool {
        is_conversation_id(conversation) && (lock(&self.running).contains_key(conversation) || self.path(conversation).is_file())
    }

    /// Send the person's message. The turn runs on a thread of its own; its progress goes to `notify` as core
    /// notifications (`agent.delta`, `agent.event`).
    pub fn send(self: &Arc<Self>, conversation: &str, text: &str, notify: Notify) -> Value {
        if !is_conversation_id(conversation) {
            return json!({ "ok": false, "error": "No such conversation." });
        }
        let stop = Arc::new(AtomicBool::new(false));
        {
            let mut running = lock(&self.running);
            if running.contains_key(conversation) {
                return json!({ "ok": false, "error": "Antigravity is still working on this conversation." });
            }
            running.insert(conversation.to_owned(), Running { stop: stop.clone(), stopper: None });
        }
        let turn = self.next.fetch_add(1, Ordering::Relaxed);
        let (me, conversation, text) = (Arc::clone(self), conversation.to_owned(), text.to_owned());
        std::thread::spawn(move || {
            me.run(&conversation, turn, &text, &stop, &notify);
            lock(&me.running).remove(&conversation);
        });
        json!({ "ok": true, "turn": turn })
    }

    fn agent_for(&self, conversation: &str) -> Result<Arc<Mutex<Agent>>, String> {
        if let Some(agent) = lock(&self.agents).get(conversation).cloned()
            && lock(&agent).alive()
        {
            return Ok(agent);
        }
        let agent = Arc::new(Mutex::new(Agent::start(self.command().as_deref(), &self.folder)?));
        lock(&self.agents).insert(conversation.to_owned(), agent.clone());
        Ok(agent)
    }

    fn save(&self, conversation: &str, transcript: &Transcript) {
        let _ = std::fs::create_dir_all(&self.store);
        mobius_store::file::write_json(&self.path(conversation), &json!(transcript));
    }

    fn run(&self, conversation: &str, turn: u64, text: &str, stop: &AtomicBool, notify: &Notify) {
        let event = |e: Value| notify("agent.event", &json!({ "conversation": conversation, "turn": turn, "event": e }));
        let mut transcript = self.load(conversation).unwrap_or_default();
        transcript.messages.push(Message::User { text: text.to_owned(), images: Vec::new(), at_ms: Some(now_ms()) });
        transcript.updated_ms = now_ms();
        self.save(conversation, &transcript);

        let agent = match self.agent_for(conversation) {
            Ok(agent) => agent,
            Err(message) => {
                event(json!({ "kind": "failed", "message": message }));
                return;
            }
        };
        let mut agent = lock(&agent);
        if let Some(r) = lock(&self.running).get_mut(conversation) {
            r.stopper = Some(agent.stopper());
        }
        let mut answer = String::new();
        let mut calls: Vec<ToolCall> = Vec::new();
        let mut results: Vec<Message> = Vec::new();
        let mut on_update = |u: Update| {
            match u {
                Update::Text(t) => {
                    answer.push_str(&t);
                    notify("agent.delta", &json!({ "conversation": conversation, "turn": turn, "text": t }));
                }
                Update::ToolCall { id, title, input } => {
                    event(json!({ "kind": "tool_call", "call_id": id, "name": title, "arguments": input }));
                    calls.push(ToolCall { id, name: title, arguments: input });
                }
                Update::ToolDone { id, title, ok, output } => {
                    event(json!({ "kind": "tool_result", "call_id": id, "name": title, "is_error": !ok }));
                    results.push(Message::Tool { call_id: id, name: title, content: output, is_error: !ok });
                }
                Update::Plan(items) => event(json!({ "kind": "todo", "items": items.iter().map(|(text, status)| json!({ "text": text, "status": status })).collect::<Vec<_>>() })),
            }
            !stop.load(Ordering::SeqCst)
        };
        let pending = Arc::clone(&self.pending);
        let mut ask = |p: Permission| {
            let request_id = self.next.fetch_add(1, Ordering::Relaxed);
            let (tx, rx) = channel();
            lock(&pending).insert(request_id, Asking { conversation: conversation.to_owned(), call_id: p.call_id.clone(), title: p.title.clone(), input: p.input.clone(), answer: tx });
            event(json!({ "kind": "needs_approval", "request_id": request_id, "call_id": p.call_id, "tool": p.title, "arguments": p.input }));
            let choice = loop {
                if stop.load(Ordering::SeqCst) {
                    break Choice::Cancelled;
                }
                match rx.recv_timeout(Duration::from_millis(250)) {
                    Ok(choice) => break choice,
                    Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
                    Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break Choice::Cancelled,
                }
            };
            lock(&pending).remove(&request_id);
            if choice != Choice::Cancelled {
                event(json!({ "kind": "resumed" }));
            }
            choice
        };
        let ended = agent.prompt(text, &mut on_update, &mut ask);
        drop(agent);
        // Steps that never said they finished still get an answer, so the conversation reads whole.
        for c in &calls {
            if !results.iter().any(|r| matches!(r, Message::Tool { call_id, .. } if *call_id == c.id)) {
                results.push(Message::Tool { call_id: c.id.clone(), name: c.name.clone(), content: "Stopped.".into(), is_error: true });
            }
        }
        if !answer.is_empty() || !calls.is_empty() {
            transcript.messages.push(Message::Assistant { text: answer.clone(), tool_calls: calls });
            transcript.messages.extend(results);
        }
        transcript.updated_ms = now_ms();
        self.save(conversation, &transcript);
        match ended {
            Ok(reason) if reason == "cancelled" || stop.load(Ordering::SeqCst) => event(json!({ "kind": "cancelled" })),
            Ok(_) => {
                if !answer.is_empty() {
                    event(json!({ "kind": "message", "text": answer }));
                }
                event(json!({ "kind": "done" }));
            }
            Err(message) => {
                // The session is gone; the next message starts a new one.
                lock(&self.agents).remove(conversation);
                event(json!({ "kind": "failed", "message": message }));
            }
        }
    }

    /// Stop the conversation's turn. False when it is not Antigravity's or nothing is running.
    pub fn cancel(&self, conversation: &str) -> bool {
        let running = lock(&self.running);
        let Some(r) = running.get(conversation) else { return false };
        r.stop.store(true, Ordering::SeqCst);
        if let Some(s) = &r.stopper {
            s.stop();
        }
        true
    }

    /// The person's answer to one of Antigravity's permission questions, or `None` when the question is not its.
    pub fn resolve(&self, request_id: u64, approve: bool, duration: &str) -> Option<Value> {
        let asking = lock(&self.pending).remove(&request_id)?;
        let choice = match (approve, duration) {
            (false, _) => Choice::Reject,
            (true, "always" | "session") => Choice::AllowAlways,
            (true, _) => Choice::AllowOnce,
        };
        let _ = asking.answer.send(choice);
        Some(json!({ "ok": true }))
    }

    /// The questions this conversation is waiting on, as the window lists them.
    pub fn waiting(&self, conversation: &str) -> Option<Value> {
        self.owns(conversation).then(|| {
            let pending = lock(&self.pending);
            json!(pending.iter().filter(|(_, a)| a.conversation == conversation).map(|(id, a)| json!({ "requestId": id, "callId": a.call_id, "tool": a.title, "arguments": a.input, "onceOnly": false, "origin": null, "earlier": false })).collect::<Vec<_>>())
        })
    }

    pub fn history(&self, conversation: &str) -> Option<Value> {
        if !self.owns(conversation) {
            return None;
        }
        Some(json!(self.load(conversation).unwrap_or_default().messages))
    }

    /// The conversations with Antigravity, in the shape of the core's list.
    pub fn conversations(&self) -> Vec<Value> {
        let Ok(dir) = std::fs::read_dir(&self.store) else { return Vec::new() };
        dir.filter_map(Result::ok)
            .filter_map(|e| {
                let id = e.file_name().to_str()?.strip_suffix(".json")?.to_owned();
                if !is_conversation_id(&id) {
                    return None;
                }
                let t = self.load(&id)?;
                let title: String = t.messages.iter().find_map(|m| if let Message::User { text, .. } = m { Some(text.lines().next().unwrap_or("").chars().take(80).collect()) } else { None }).unwrap_or_default();
                let working = lock(&self.running).contains_key(&id);
                let waiting = lock(&self.pending).values().filter(|a| a.conversation == id).count();
                let activity = if waiting > 0 { "needs_you" } else if working { "working" } else { "idle" };
                Some(json!({ "id": id, "title": title, "updated_ms": t.updated_ms, "messages": t.messages.len(), "activity": activity, "waiting": waiting }))
            })
            .collect()
    }

    /// Forget a conversation: its session ends and its copy is removed. False when it is not Antigravity's.
    pub fn delete(&self, conversation: &str) -> bool {
        if !self.owns(conversation) {
            return false;
        }
        self.cancel(conversation);
        lock(&self.agents).remove(conversation);
        let _ = std::fs::remove_file(self.path(conversation));
        true
    }

    /// End every session (Mobius is closing).
    pub fn stop(&self) {
        for r in lock(&self.running).values() {
            r.stop.store(true, Ordering::SeqCst);
        }
        lock(&self.agents).clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_answer_only_reaches_the_question_it_was_for() {
        let a = Antigravity::new(PathBuf::from("."), PathBuf::from("."));
        let (tx, rx) = channel();
        lock(&a.pending).insert(7, Asking { conversation: "c1".into(), call_id: "k".into(), title: "Write".into(), input: json!({}), answer: tx });
        assert_eq!(a.waiting("c1"), None, "not its conversation until it has one");
        assert!(a.resolve(8, true, "once").is_none(), "another number is the core's question");
        assert_eq!(a.resolve(7, true, "always"), Some(json!({ "ok": true })));
        assert_eq!(rx.recv().unwrap(), Choice::AllowAlways);
        assert!(a.resolve(7, false, "once").is_none(), "answered once");
    }
}
