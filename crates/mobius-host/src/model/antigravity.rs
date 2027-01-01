//! Conversations with Google Antigravity, the second agent: each one is a running `agy acp` session in the Mobius
//! workspace (`mobius_claude::antigravity`). What Antigravity does reaches the window as the same conversation
//! progress the core sends for Mobius's own agent, and its permission questions are asked on the same approval card.
//!
//! Antigravity also gets Mobius's own tools (mail, tasks, calendar and the rest) from an MCP server of Mobius's for each
//! session. A call to one is decided by Mobius's core as if Mobius's own agent made it: the person's approval mode,
//! rules and grants count, and anything that needs them is asked on the same card.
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
use mobius_claude::antigravity::{Agent, Choice, McpServer, Permission, Stopper, Update};
use serde_json::{Value, json};

use crate::assistant::agent::is_conversation_id;

pub type Notify = Arc<dyn Fn(&str, &Value) + Send + Sync>;
/// A call to the core: method, params, its answer or what went wrong in words.
pub type CoreCall = Arc<dyn Fn(&str, Value) -> Result<Value, String> + Send + Sync>;
/// Run one of the application's tools (a `host.tool` request), as for Mobius's own agent.
pub type RunTool = Arc<dyn Fn(&Value) -> Result<Value, String> + Send + Sync>;

/// How a conversation's work reaches the rest of Mobius.
#[derive(Clone)]
pub struct Links {
    pub notify: Notify,
    pub core: CoreCall,
    pub run_tool: RunTool,
}

/// Calls to Mobius's tools are made as Mobius's own agent, so the person's approval mode, rules and grants count.
const PRINCIPAL: &str = "mobius-agent";
/// Tools that only make sense inside Mobius's own loop, or exist only for tests.
fn offered(name: &str) -> bool {
    !(name.starts_with("demo.") || name.starts_with("agent.") || name == "todo.write")
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

/// A step of Antigravity's own that only looks, so the approval mode may let it through.
fn looks_only(kind: &str) -> bool {
    mobius_claude::antigravity::LOOKING_KINDS.contains(&kind)
}

/// The most of Antigravity's earlier turns handed to another model, in characters.
const MAX_HANDED: usize = 12_000;

/// Turns as plain lines ("Person: ...", "Antigravity: ..."), tools left out, the newest `MAX_HANDED` characters kept.
fn spoken(messages: &[Message]) -> String {
    let lines: Vec<String> = messages
        .iter()
        .filter_map(|m| match m {
            Message::User { text, .. } if !text.trim().is_empty() => Some(format!("Person: {}", text.trim())),
            Message::Assistant { text, .. } if !text.trim().is_empty() => Some(format!("Antigravity: {}", text.trim())),
            _ => None,
        })
        .collect();
    let all = lines.join("\n\n");
    let count = all.chars().count();
    if count <= MAX_HANDED { all } else { format!("...{}", all.chars().skip(count - MAX_HANDED).collect::<String>()) }
}

/// Antigravity's own failure, with what to do when it is Google's quota for the account (Google's message says
/// to upgrade, even when that would not help, and picking another model in Mobius does).
pub fn explained(message: &str) -> String {
    let lower = message.to_ascii_lowercase();
    if lower.contains("quota") || lower.contains("resource_exhausted") || lower.contains("rate limit") {
        format!("{message}\n\nThis limit is Google Antigravity's, for your Google account. Pick another model under the message box to keep going in this chat; it carries on from what Antigravity said.")
    } else {
        message.to_owned()
    }
}

/// What Mobius keeps of one conversation with Antigravity.
#[derive(Default, serde::Serialize, serde::Deserialize)]
struct Transcript {
    messages: Vec<Message>,
    updated_ms: u64,
    /// How many of `messages` Mobius's own agent has been told about, after the person picked another model.
    #[serde(default)]
    handed: usize,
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
    /// The turn under way, and where its progress goes: Mobius's tools ask the person on it.
    turn: u64,
    notify: Notify,
}

/// One conversation's running CLI, and Mobius's MCP server for it, which lives as long as the CLI.
struct Session {
    agent: Arc<Mutex<Agent>>,
    _tools: Option<mobius_mcp::server::Server>,
}

/// A call to one of Mobius's tools waiting for the person, asked by the core.
struct CoreAsking {
    conversation: String,
    tool: String,
    arguments: Value,
}

pub struct Antigravity {
    command: Mutex<Option<PathBuf>>,
    folder: PathBuf,
    store: PathBuf,
    agents: Mutex<HashMap<String, Session>>,
    running: Arc<Mutex<HashMap<String, Running>>>,
    pending: Arc<Mutex<HashMap<u64, Asking>>>,
    core_pending: Arc<Mutex<HashMap<u64, CoreAsking>>>,
    /// Turn and approval numbers, far above the core's own so the two never meet.
    next: AtomicU64,
    /// Commands the person chose to always allow Antigravity to run, exactly as written (loaded on first use).
    allowed: Mutex<Option<Vec<String>>>,
    /// The conversations the person turned Run everything on for, as of their last message.
    run_everything: Arc<Mutex<std::collections::HashSet<String>>>,
}

/// The first id of an always-allowed command as Settings lists it, beside the core's own approvals.
pub const ALLOWED_ID_BASE: i64 = 1 << 40;
/// The most commands kept always allowed.
const MAX_ALLOWED: usize = 500;

/// The command a step of Antigravity's runs, as it wrote it (spaces evened out), or its title when it names none.
fn command_of(input: &Value, title: &str) -> String {
    let named = ["command", "commandLine", "CommandLine", "cmd"].iter().find_map(|k| input.get(*k).and_then(Value::as_str));
    named.unwrap_or(title).split_whitespace().collect::<Vec<_>>().join(" ").chars().take(2000).collect()
}

impl Antigravity {
    /// `folder` is where Antigravity works (the Mobius workspace); `store` keeps the transcripts.
    pub fn new(folder: PathBuf, store: PathBuf) -> Antigravity {
        Antigravity { command: Mutex::new(None), folder, store, agents: Mutex::default(), running: Arc::default(), pending: Arc::default(), core_pending: Arc::default(), next: AtomicU64::new(1 << 40), allowed: Mutex::new(None), run_everything: Arc::default() }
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

    /// Run everything is on or off for this conversation, as its newest message said.
    pub fn set_run_everything(&self, conversation: &str, on: bool) {
        let mut set = lock(&self.run_everything);
        if on {
            set.insert(conversation.to_owned());
        } else {
            set.remove(conversation);
        }
    }

    fn allowed_path(&self) -> PathBuf {
        self.store.join("allowed-commands.json")
    }

    fn with_allowed<T>(&self, f: impl FnOnce(&mut Vec<String>) -> T) -> T {
        let mut allowed = lock(&self.allowed);
        let list = allowed.get_or_insert_with(|| {
            mobius_store::file::read_json(&self.allowed_path()).and_then(|v| serde_json::from_value::<Vec<String>>(v).ok()).unwrap_or_default().into_iter().take(MAX_ALLOWED).collect()
        });
        f(list)
    }

    fn is_allowed(&self, command: &str) -> bool {
        !command.is_empty() && self.with_allowed(|l| l.iter().any(|c| c == command))
    }

    fn allow_always(&self, command: &str) {
        if command.is_empty() {
            return;
        }
        let list = self.with_allowed(|l| {
            if !l.iter().any(|c| c == command) && l.len() < MAX_ALLOWED {
                l.push(command.to_owned());
            }
            l.clone()
        });
        let _ = std::fs::create_dir_all(&self.store);
        mobius_store::file::write_json(&self.allowed_path(), &json!(list));
    }

    /// The commands always allowed, in the shape of the core's approvals for Settings' Always allowed list.
    pub fn allowed_rows(&self) -> Vec<Value> {
        self.with_allowed(|l| l.iter().zip(ALLOWED_ID_BASE..).map(|(c, id)| json!({ "id": id, "capability": "antigravity.run", "resource": c, "effect": "allow", "duration": "always", "createdMs": 0 })).collect())
    }

    /// Stop always allowing a command, by its id from `allowed_rows`. `None` when the id is not one of these.
    pub fn forget_allowed(&self, id: i64) -> Option<Value> {
        let index = usize::try_from(id.checked_sub(ALLOWED_ID_BASE)?).ok()?;
        let list = self.with_allowed(|l| {
            (index < l.len()).then(|| {
                l.remove(index);
                l.clone()
            })
        })?;
        mobius_store::file::write_json(&self.allowed_path(), &json!(list));
        Some(json!({ "ok": true }))
    }

    /// Whether Antigravity is working on this conversation right now.
    pub fn working(&self, conversation: &str) -> bool {
        lock(&self.running).contains_key(conversation)
    }

    /// What Antigravity said in this conversation that Mobius's own agent has not heard yet, as plain text, and
    /// marks it heard. Used when the person picks another model in a chat Antigravity answered before, so the
    /// other model keeps the thread. The newest part is kept when it is long.
    pub fn hand_over(&self, conversation: &str) -> Option<String> {
        let mut transcript = self.load(conversation)?;
        let unheard = transcript.messages.get(transcript.handed..).filter(|m| !m.is_empty())?;
        let text = spoken(unheard);
        transcript.handed = transcript.messages.len();
        self.save(conversation, &transcript);
        (!text.is_empty()).then_some(text)
    }

    /// Whether this conversation is Antigravity's.
    pub fn owns(&self, conversation: &str) -> bool {
        is_conversation_id(conversation) && (lock(&self.running).contains_key(conversation) || self.path(conversation).is_file())
    }

    /// Send the person's message. The turn runs on a thread of its own; its progress goes to `notify` as core
    /// notifications (`agent.delta`, `agent.event`).
    pub fn send(self: &Arc<Self>, conversation: &str, text: &str, links: Links) -> Value {
        if !is_conversation_id(conversation) {
            return json!({ "ok": false, "error": "No such conversation." });
        }
        let stop = Arc::new(AtomicBool::new(false));
        let turn = self.next.fetch_add(1, Ordering::Relaxed);
        {
            let mut running = lock(&self.running);
            if running.contains_key(conversation) {
                return json!({ "ok": false, "error": "Antigravity is still working on this conversation." });
            }
            running.insert(conversation.to_owned(), Running { stop: stop.clone(), stopper: None, turn, notify: links.notify.clone() });
        }
        let (me, conversation, text) = (Arc::clone(self), conversation.to_owned(), text.to_owned());
        std::thread::spawn(move || {
            me.run(&conversation, turn, &text, &stop, &links);
            lock(&me.running).remove(&conversation);
        });
        json!({ "ok": true, "turn": turn })
    }

    fn agent_for(&self, conversation: &str, links: &Links) -> Result<Arc<Mutex<Agent>>, String> {
        if let Some(session) = lock(&self.agents).get(conversation)
            && lock(&session.agent).alive()
        {
            return Ok(session.agent.clone());
        }
        // Mobius's tools for this conversation. Without them Antigravity still works, with its own tools only.
        let tools = MobiusTools::new(conversation, links, self.running.clone(), self.core_pending.clone(), self.run_everything.clone());
        let server = tools.and_then(|t| {
            let wires = t.wires.keys().cloned().collect::<Vec<_>>();
            let token = new_token()?;
            let server = mobius_mcp::server::Server::start(0, token.clone(), Arc::new(t)).ok()?;
            Some((McpServer { url: format!("http://127.0.0.1:{}/mcp", server.port()), token, tools: wires }, server))
        });
        let (mcp, server) = match server {
            Some((mcp, server)) => (vec![mcp], Some(server)),
            None => (Vec::new(), None),
        };
        let agent = Arc::new(Mutex::new(Agent::start(self.command().as_deref(), &self.folder, &mcp)?));
        lock(&self.agents).insert(conversation.to_owned(), Session { agent: agent.clone(), _tools: server });
        Ok(agent)
    }

    fn save(&self, conversation: &str, transcript: &Transcript) {
        let _ = std::fs::create_dir_all(&self.store);
        mobius_store::file::write_json(&self.path(conversation), &json!(transcript));
    }

    fn run(&self, conversation: &str, turn: u64, text: &str, stop: &AtomicBool, links: &Links) {
        let notify = &links.notify;
        let event = |e: Value| notify("agent.event", &json!({ "conversation": conversation, "turn": turn, "event": e }));
        let mut transcript = self.load(conversation).unwrap_or_default();
        transcript.messages.push(Message::User { text: text.to_owned(), images: Vec::new(), at_ms: Some(now_ms()) });
        transcript.updated_ms = now_ms();
        self.save(conversation, &transcript);

        let agent = match self.agent_for(conversation, links) {
            Ok(agent) => agent,
            Err(message) => {
                event(json!({ "kind": "failed", "message": explained(&message) }));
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
            // The person's approval mode counts for Antigravity's own steps too: only in Ask me first is a step that
            // only looks (reading or searching files) asked about.
            // Run everything: every step of Antigravity's own runs without asking, but deleting and a command that
            // deletes, pushes, publishes or sends.
            let risky = p.kind == "delete" || (p.kind == "execute" && mobius_core::commands::may_lose_or_send(&command_of(&p.input, &p.title)));
            if !risky && lock(&self.run_everything).contains(conversation) {
                return Choice::AllowOnce;
            }
            let mode = || (links.core)("permissions.mode", json!({})).ok().and_then(|m| m["mode"].as_str().map(str::to_owned)).unwrap_or_default();
            if looks_only(&p.kind) && !matches!(mode().as_str(), "manual" | "") {
                return Choice::AllowOnce;
            }
            // A command the person chose to always allow runs without asking again, in any chat; in Auto, so does a
            // command that only looks (git status, listing or searching files).
            let command = (p.kind == "execute").then(|| command_of(&p.input, &p.title));
            if command.as_deref().is_some_and(mobius_core::commands::is_known_safe) && mode() == "smart" {
                return Choice::AllowOnce;
            }
            if command.as_deref().is_some_and(|c| self.is_allowed(c)) {
                return Choice::AllowOnce;
            }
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
            if choice == Choice::AllowAlways
                && let Some(c) = &command
            {
                self.allow_always(c);
            }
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
                event(json!({ "kind": "failed", "message": explained(&message) }));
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
        self.working(conversation).then(|| {
            let pending = lock(&self.pending);
            let mut rows: Vec<Value> = pending.iter().filter(|(_, a)| a.conversation == conversation).map(|(id, a)| json!({ "requestId": id, "callId": a.call_id, "tool": a.title, "arguments": a.input, "onceOnly": false, "origin": null, "earlier": false })).collect();
            rows.extend(lock(&self.core_pending).iter().filter(|(_, a)| a.conversation == conversation).map(|(id, a)| json!({ "requestId": id, "callId": format!("mobius-{id}"), "tool": a.tool, "arguments": a.arguments, "onceOnly": false, "origin": null, "earlier": false })));
            json!(rows)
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
                let waiting = lock(&self.pending).values().filter(|a| a.conversation == id).count() + lock(&self.core_pending).values().filter(|a| a.conversation == id).count();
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

fn new_token() -> Option<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).ok()?;
    Some(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Mobius's tools as one Antigravity conversation sees them over MCP.
struct MobiusTools {
    conversation: String,
    links: Links,
    /// MCP name (`tasks-add`) to Mobius name (`tasks.add`).
    wires: HashMap<String, String>,
    listed: Vec<Value>,
    running: Arc<Mutex<HashMap<String, Running>>>,
    core_pending: Arc<Mutex<HashMap<u64, CoreAsking>>>,
    /// Mobius name to its capability (`web.search`).
    capabilities: HashMap<String, String>,
    run_everything: Arc<Mutex<std::collections::HashSet<String>>>,
}

impl MobiusTools {
    fn new(conversation: &str, links: &Links, running: Arc<Mutex<HashMap<String, Running>>>, core_pending: Arc<Mutex<HashMap<u64, CoreAsking>>>, run_everything: Arc<Mutex<std::collections::HashSet<String>>>) -> Option<MobiusTools> {
        let specs = (links.core)("tools.list", json!({})).ok()?;
        let mut wires = HashMap::new();
        let mut capabilities = HashMap::new();
        let mut listed = Vec::new();
        for spec in specs.as_array()? {
            let Some(name) = spec.get("name").and_then(Value::as_str).filter(|n| offered(n)) else { continue };
            let wire = mobius_claude::copilot::wire_name(name);
            if wire.len() > 64 || wires.contains_key(&wire) {
                continue;
            }
            let schema = spec.get("input_schema").cloned().filter(Value::is_object).unwrap_or_else(|| json!({ "type": "object" }));
            listed.push(json!({ "name": wire, "description": spec.get("description").cloned().unwrap_or(Value::Null), "inputSchema": schema }));
            wires.insert(wire, name.to_owned());
            if let Some(c) = spec.get("capability").and_then(Value::as_str) {
                capabilities.insert(name.to_owned(), c.to_owned());
            }
        }
        (!wires.is_empty()).then(|| MobiusTools { conversation: conversation.to_owned(), links: links.clone(), wires, listed, running, core_pending, capabilities, run_everything })
    }

    fn stopped(&self) -> bool {
        lock(&self.running).get(&self.conversation).is_none_or(|r| r.stop.load(Ordering::SeqCst))
    }

    /// Tell the window about the conversation's turn, if one is under way.
    fn event(&self, event: Value) {
        let Some((turn, notify)) = lock(&self.running).get(&self.conversation).map(|r| (r.turn, r.notify.clone())) else { return };
        notify("agent.event", &json!({ "conversation": self.conversation, "turn": turn, "event": event }));
    }

    /// Wait until the person has answered the core's question, or the turn is stopped. True when answered.
    fn wait_for_answer(&self, request_id: u64) -> bool {
        loop {
            if self.stopped() {
                return false;
            }
            let still = (self.links.core)("permissions.pending", json!({})).ok().and_then(|p| p.as_array().map(|rows| rows.iter().any(|r| r.get("id").and_then(Value::as_u64) == Some(request_id)))).unwrap_or(false);
            if !still {
                return true;
            }
            std::thread::sleep(Duration::from_millis(200));
        }
    }
}

fn as_text(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}

impl mobius_mcp::server::Tools for MobiusTools {
    fn list(&self) -> Vec<Value> {
        self.listed.clone()
    }

    fn call(&self, wire: &str, arguments: &Value) -> Result<String, String> {
        let name = self.wires.get(wire).ok_or("Mobius has no such tool.")?;
        let principal = json!({ "kind": "agent", "id": PRINCIPAL });
        // Asked at most twice: once, and again after the person answers.
        for _ in 0..3 {
            let outcome = (self.links.core)("tools.invoke", json!({ "principal": principal, "tool": name, "args": arguments }))?;
            match outcome.get("status").and_then(Value::as_str) {
                Some("completed") => return Ok(as_text(&outcome["result"])),
                Some("dispatch") => {
                    let call_id = format!("antigravity-{}", now_ms());
                    return (self.links.run_tool)(&json!({ "call_id": call_id, "tool": name, "arguments": arguments, "conversation": self.conversation })).map(|v| as_text(&v));
                }
                Some("needs_approval") => {
                    let Some(request_id) = outcome.get("request_id").and_then(Value::as_u64) else { return Err("Mobius could not ask.".into()) };
                    // Run everything: answered for the person, as they chose for this chat, but for what it still asks.
                    let runs = lock(&self.run_everything).contains(&self.conversation)
                        && self.capabilities.get(name).is_some_and(|c| !mobius_agent::engine::RUN_EVERYTHING_ASKS.contains(&c.as_str()))
                        && !self.capabilities.get(name).is_some_and(|c| c == "process.exec" && arguments.get("command").and_then(Value::as_str).is_none_or(mobius_core::commands::may_lose_or_send));
                    if runs && (self.links.core)("permissions.resolve", json!({ "request_id": request_id, "approve": true, "duration": "once" })).is_ok() {
                        continue;
                    }
                    lock(&self.core_pending).insert(request_id, CoreAsking { conversation: self.conversation.clone(), tool: name.clone(), arguments: arguments.clone() });
                    self.event(json!({ "kind": "needs_approval", "request_id": request_id, "call_id": format!("mobius-{request_id}"), "tool": name, "arguments": arguments }));
                    let answered = self.wait_for_answer(request_id);
                    lock(&self.core_pending).remove(&request_id);
                    if !answered {
                        return Err("Stopped before the person answered.".into());
                    }
                    self.event(json!({ "kind": "resumed" }));
                }
                Some("denied") => return Err(outcome.get("reason").and_then(Value::as_str).unwrap_or("Not allowed.").to_owned()),
                _ => return Err(outcome.get("error").and_then(Value::as_str).unwrap_or("That did not work.").to_owned()),
            }
        }
        Err("Not allowed.".into())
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

    #[test]
    fn only_steps_that_look_may_skip_the_question() {
        for kind in ["read", "search", "think"] {
            assert!(looks_only(kind), "{kind}");
        }
        for kind in ["edit", "delete", "move", "execute", "fetch", "other", ""] {
            assert!(!looks_only(kind), "{kind}");
        }
    }

    #[test]
    fn a_command_is_known_by_what_it_runs() {
        assert_eq!(command_of(&json!({ "command": "  npm   test " }), "Run"), "npm test");
        assert_eq!(command_of(&json!({ "CommandLine": "git status" }), "Run"), "git status");
        assert_eq!(command_of(&json!({}), "Run `ls -la`"), "Run `ls -la`");
    }

    #[test]
    fn another_model_hears_what_antigravity_said_once() {
        let dir = std::env::temp_dir().join(format!("mobius-antigravity-hand-{}", std::process::id()));
        let a = Antigravity::new(dir.clone(), dir.clone());
        let id = "c-hand-over";
        assert!(a.hand_over(id).is_none(), "nothing said yet");
        let said = Transcript { messages: vec![Message::user("Plan my week"), Message::Assistant { text: "Here is a plan.".into(), tool_calls: Vec::new() }], updated_ms: 1, handed: 0 };
        a.save(id, &said);
        let text = a.hand_over(id).unwrap();
        assert!(text.contains("Person: Plan my week") && text.contains("Antigravity: Here is a plan."), "{text}");
        assert!(a.hand_over(id).is_none(), "told once");
        assert!(!a.working(id), "Mobius's agent answers the next message");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn googles_quota_message_says_what_to_do_in_mobius() {
        let quota = explained("Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 124h32m8s.");
        assert!(quota.contains("Pick another model"), "{quota}");
        assert_eq!(explained("Antigravity is not installed."), "Antigravity is not installed.");
    }

    #[test]
    fn a_long_chat_hands_over_its_newest_part() {
        let long = vec![Message::user("x".repeat(MAX_HANDED)), Message::Assistant { text: "the latest answer".into(), tool_calls: Vec::new() }];
        let text = spoken(&long);
        assert!(text.starts_with("...") && text.ends_with("the latest answer"));
        assert!(text.chars().count() <= MAX_HANDED + 3);
    }
}
