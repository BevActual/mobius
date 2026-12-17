//! Google Antigravity as a second agent, through the person's own Antigravity CLI and its Agent Client Protocol server
//! (`agy acp`, https://antigravity.google/docs/cli/acp/).
//!
//! Google's terms allow wrapping the unmodified Antigravity harness in another app's interface over ACP, and forbid
//! using its sign-in outside the official runtime or using the harness as a plain model inside another agent loop. So
//! this is not a model provider like `copilot.rs`: Antigravity runs its own loop with its own tools, in the folder it
//! is given, and Mobius only shows what it does and asks the person when it asks for permission.
//!
//! - The CLI keeps the sign-in (the system keyring, or its own browser sign-in). Mobius never reads or passes it.
//! - One `agy acp` process holds one conversation, so Antigravity remembers the earlier turns itself.
//! - Mobius offers no file or terminal access of its own (`fs` and `terminal` are off): Antigravity uses its own.
use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use serde_json::{Value, json};

use crate::cli;

pub const INSTALL_HINT: &str = "The Antigravity CLI is not installed. Install it from antigravity.google/docs/install, then run agy once to sign in with Google.";
pub const SIGN_IN_HINT: &str = "Antigravity is not signed in. Open a terminal, run agy and sign in with Google; Antigravity keeps the sign-in, Mobius never sees it.";
/// What the model picker offers: Antigravity chooses its own model.
pub const MODELS: &[(&str, &str)] = &[("auto", "Antigravity")];
/// How long to wait for the CLI to start and answer a setup request.
const SETUP_TIMEOUT: Duration = Duration::from_secs(60);
/// How long a turn may go without a word from the CLI. Waiting for the person to answer a permission does not count.
const QUIET_TIMEOUT: Duration = Duration::from_secs(600);
/// The most text kept of a tool's output, for the conversation.
const MAX_OUTPUT_CHARS: usize = 4_000;

/// The CLI: an explicit path if given, else `agy` where it is usually installed.
pub fn find(explicit: Option<&Path>) -> Option<PathBuf> {
    match explicit {
        Some(p) => p.is_file().then(|| p.to_path_buf()),
        None => cli::find_named("agy"),
    }
}

/// Whether the CLI is installed and signed in, for Settings. Signed in is learned the only way the terms allow: by
/// starting the CLI and asking it for a session, in an empty folder of its own; Mobius never looks at the sign-in.
pub fn status(program: Option<&Path>) -> Value {
    if find(program).is_none() {
        return json!({ "installed": false, "signedIn": false, "hint": INSTALL_HINT });
    }
    let folder = std::env::temp_dir().join(format!("mobius-antigravity-check-{}", std::process::id()));
    let result = Agent::start(program, &folder, &[]);
    let _ = std::fs::remove_dir_all(&folder);
    match result {
        Ok(_) => json!({ "installed": true, "signedIn": true, "account": null, "hint": null }),
        Err(e) if e == SIGN_IN_HINT => json!({ "installed": true, "signedIn": false, "hint": SIGN_IN_HINT }),
        Err(e) => json!({ "installed": true, "signedIn": false, "hint": e }),
    }
}

/// Something Antigravity did while working on a turn.
#[derive(Debug, Clone, PartialEq)]
pub enum Update {
    /// A piece of its answer.
    Text(String),
    /// It started a step: reading, editing, running a command, or one of its other tools.
    ToolCall { id: String, title: String, input: Value },
    /// A step finished.
    ToolDone { id: String, title: String, ok: bool, output: String },
    /// Its plan, as (step, pending | in_progress | done).
    Plan(Vec<(String, String)>),
}

/// Antigravity asks before a step it may not take on its own.
#[derive(Debug, Clone, PartialEq)]
pub struct Permission {
    pub call_id: String,
    pub title: String,
    pub input: Value,
    /// The step's kind as Antigravity names it (ACP): read, edit, delete, move, search, execute, think, fetch, other.
    pub kind: String,
}

/// Kinds of Antigravity's own steps that only look: reading and searching files, thinking. Fetching a web page, any
/// change and running a command are not here.
pub const LOOKING_KINDS: [&str; 3] = ["read", "search", "think"];

/// The person's answer to a permission.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Choice {
    AllowOnce,
    AllowAlways,
    Reject,
    /// The turn was stopped.
    Cancelled,
}

fn text_of(content: &Value) -> String {
    match content {
        Value::String(s) => s.clone(),
        Value::Array(items) => items.iter().map(text_of).filter(|t| !t.is_empty()).collect::<Vec<_>>().join("\n"),
        Value::Object(o) => o.get("text").and_then(Value::as_str).map(str::to_owned).or_else(|| o.get("content").map(text_of)).unwrap_or_default(),
        _ => String::new(),
    }
}

fn cut(text: &str, most: usize) -> String {
    if text.chars().count() <= most { text.to_owned() } else { format!("{}…", text.chars().take(most).collect::<String>()) }
}

/// A `session/update` as one of Antigravity's steps, or `None` for what Mobius does not show (thoughts, commands).
pub fn parse_update(update: &Value, titles: &mut std::collections::HashMap<String, String>) -> Option<Update> {
    let id = || update.get("toolCallId").and_then(Value::as_str).unwrap_or("").to_owned();
    match update.get("sessionUpdate")?.as_str()? {
        "agent_message_chunk" => Some(text_of(update.get("content")?)).filter(|t| !t.is_empty()).map(Update::Text),
        "tool_call" => {
            let title = update.get("title").and_then(Value::as_str).filter(|t| !t.trim().is_empty()).unwrap_or("A step").chars().take(200).collect::<String>();
            titles.insert(id(), title.clone());
            Some(Update::ToolCall { id: id(), title, input: update.get("rawInput").cloned().filter(Value::is_object).unwrap_or_else(|| json!({})) })
        }
        "tool_call_update" => {
            let status = update.get("status").and_then(Value::as_str)?;
            if !matches!(status, "completed" | "failed") {
                return None;
            }
            if let Some(t) = update.get("title").and_then(Value::as_str).filter(|t| !t.trim().is_empty()) {
                titles.insert(id(), t.chars().take(200).collect());
            }
            let title = titles.get(&id()).cloned().unwrap_or_else(|| "A step".into());
            let output = update.get("content").map(text_of).filter(|t| !t.is_empty()).or_else(|| update.get("rawOutput").map(|o| if let Value::String(s) = o { s.clone() } else { o.to_string() })).unwrap_or_default();
            Some(Update::ToolDone { id: id(), title, ok: status == "completed", output: cut(&output, MAX_OUTPUT_CHARS) })
        }
        "plan" => {
            let entries = update.get("entries")?.as_array()?;
            let items = entries
                .iter()
                .take(50)
                .filter_map(|e| {
                    let text = e.get("content").and_then(Value::as_str)?.chars().take(300).collect::<String>();
                    let status = match e.get("status").and_then(Value::as_str) {
                        Some("completed") => "done",
                        Some("in_progress") => "in_progress",
                        _ => "pending",
                    };
                    Some((text, status.to_owned()))
                })
                .collect();
            Some(Update::Plan(items))
        }
        _ => None,
    }
}

/// The answer to a `session/request_permission`: the option of the kind the person chose, else the nearest one.
pub fn outcome(options: &Value, choice: Choice) -> Value {
    let wanted: &[&str] = match choice {
        Choice::AllowAlways => &["allow_always", "allow_once"],
        Choice::AllowOnce => &["allow_once", "allow_always"],
        Choice::Reject => &["reject_once", "reject_always"],
        Choice::Cancelled => &[],
    };
    let options = options.as_array().map(Vec::as_slice).unwrap_or_default();
    for kind in wanted {
        if let Some(id) = options.iter().find(|o| o.get("kind").and_then(Value::as_str) == Some(kind)).and_then(|o| o.get("optionId")) {
            return json!({ "outcome": "selected", "optionId": id });
        }
    }
    json!({ "outcome": "cancelled" })
}

fn sign_in_error(e: &Value) -> bool {
    let message = e.get("message").and_then(Value::as_str).unwrap_or("").to_lowercase();
    e.get("code").and_then(Value::as_i64) == Some(-32000) || message.contains("auth") || message.contains("sign in") || message.contains("login")
}

fn rpc_error(e: &Value) -> String {
    if sign_in_error(e) {
        return SIGN_IN_HINT.into();
    }
    let message = e.get("message").and_then(Value::as_str).unwrap_or("Antigravity refused the request");
    format!("Antigravity said: {}", cut(message, 300))
}

/// Mobius's own MCP server for one session: where it listens, its token, and the names of its tools.
#[derive(Debug, Clone)]
pub struct McpServer {
    pub url: String,
    pub token: String,
    pub tools: Vec<String>,
}

impl McpServer {
    /// As an ACP `mcpServers` entry.
    fn acp(&self) -> Value {
        json!({ "type": "http", "name": "mobius", "url": self.url, "headers": [{ "name": "Authorization", "value": format!("Bearer {}", self.token) }] })
    }
}

/// Whether a permission is for one of Mobius's own tools, by the tool's name as the CLI shows it
/// (`tasks-add`, `mobius/tasks-add`, `mcp__mobius__tasks-add`). Another tool that only mentions one never counts.
pub fn is_mobius_tool(call: &Value, tools: &[String]) -> bool {
    let said = [call.get("title"), call.get("name"), call.get("toolName"), call.pointer("/_meta/toolName")].into_iter().flatten().filter_map(Value::as_str).collect::<Vec<_>>();
    said.iter().any(|s| {
        let s = s.trim();
        let mentions_mobius = s.to_lowercase().contains("mobius");
        tools.iter().any(|t| s == t || (mentions_mobius && s.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '-')).any(|w| w == t || w.ends_with(&format!("__{t}")))))
    })
}

/// Stops a running turn from another thread.
#[derive(Clone)]
pub struct Stopper {
    stdin: Arc<Mutex<ChildStdin>>,
    session: String,
}

impl Stopper {
    pub fn stop(&self) {
        let mut stdin = self.stdin.lock().unwrap_or_else(PoisonError::into_inner);
        let _ = writeln!(stdin, "{}", json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": self.session } }));
        let _ = stdin.flush();
    }
}

/// One running `agy acp` with one session: a conversation with Antigravity.
pub struct Agent {
    child: Child,
    stdin: Arc<Mutex<ChildStdin>>,
    lines: Receiver<Option<Value>>,
    stderr: Arc<Mutex<VecDeque<String>>>,
    next_id: u64,
    session: String,
    /// The names Mobius's own tools have in the CLI. Mobius asks about them itself, under its own rules, so
    /// Antigravity's question about one is answered yes here rather than asked twice.
    mobius_tools: Vec<String>,
}

impl std::fmt::Debug for Agent {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Agent").field("session", &self.session).finish()
    }
}

impl Agent {
    /// Start the CLI in `folder` and open a session there. `program` is an explicit CLI path, else it is looked for.
    /// `mobius` is Mobius's own MCP server for this session (its address, token and tool names), if any.
    pub fn start(program: Option<&Path>, folder: &Path, mobius: &[McpServer]) -> Result<Agent, String> {
        let program = find(program).ok_or(INSTALL_HINT)?;
        std::fs::create_dir_all(folder).map_err(|e| e.to_string())?;
        let mut command = Command::new(&program);
        // The person's own environment: the CLI finds its own sign-in there. Telemetry stays the CLI's own choice.
        command.arg("acp");
        // The CLI's own documentation: needed for HTTP MCP servers the client gives it.
        if !mobius.is_empty() {
            command.arg("--process-per-session");
        }
        command.current_dir(folder).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000 | 0x0000_0200);
        let mut child = command.spawn().map_err(|e| format!("Could not start Antigravity: {e}"))?;
        let (Some(stdin), Some(stdout), Some(stderr)) = (child.stdin.take(), child.stdout.take(), child.stderr.take()) else {
            let _ = child.kill();
            return Err("Could not talk to Antigravity.".into());
        };
        let err_lines: Arc<Mutex<VecDeque<String>>> = Arc::default();
        let sink = err_lines.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                let mut l = sink.lock().unwrap_or_else(PoisonError::into_inner);
                l.push_back(line);
                while l.len() > 40 {
                    l.pop_front();
                }
            }
        });
        let (tx, rx) = channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                if let Ok(v) = serde_json::from_str::<Value>(&line) {
                    let _ = tx.send(Some(v));
                }
            }
            let _ = tx.send(None);
        });
        let mobius_tools = mobius.iter().flat_map(|m| m.tools.iter().cloned()).collect();
        let mut agent = Agent { child, stdin: Arc::new(Mutex::new(stdin)), lines: rx, stderr: err_lines, next_id: 0, session: String::new(), mobius_tools };
        let id = agent.request("initialize", json!({ "protocolVersion": 1, "clientCapabilities": { "fs": { "readTextFile": false, "writeTextFile": false }, "terminal": false }, "clientInfo": { "name": "mobius", "title": "Mobius" } }))?;
        let offered = agent.setup_answer(id)?;
        // Mobius's tools go over HTTP, which an agent says it can use.
        let http = offered.pointer("/agentCapabilities/mcpCapabilities/http") == Some(&Value::Bool(true));
        let servers: Vec<Value> = if http { mobius.iter().map(McpServer::acp).collect() } else { Vec::new() };
        if !http {
            agent.mobius_tools.clear();
        }
        let id = agent.request("session/new", json!({ "cwd": folder, "mcpServers": servers }))?;
        agent.session = agent.setup_answer(id)?.get("sessionId").and_then(Value::as_str).map(str::to_owned).ok_or("Antigravity did not start a session.")?;
        Ok(agent)
    }

    pub fn stopper(&self) -> Stopper {
        Stopper { stdin: self.stdin.clone(), session: self.session.clone() }
    }

    /// Whether the CLI is still running.
    pub fn alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    fn send(&self, v: &Value) -> Result<(), String> {
        let mut stdin = self.stdin.lock().unwrap_or_else(PoisonError::into_inner);
        writeln!(stdin, "{v}").and_then(|()| stdin.flush()).map_err(|_| format!("Antigravity stopped{}", self.tail()))
    }

    fn request(&mut self, method: &str, params: Value) -> Result<u64, String> {
        self.next_id += 1;
        let id = self.next_id;
        self.send(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }))?;
        Ok(id)
    }

    fn next(&self, wait: Duration) -> Result<Value, String> {
        match self.lines.recv_timeout(wait) {
            Ok(Some(v)) => Ok(v),
            Ok(None) | Err(RecvTimeoutError::Disconnected) => Err(format!("Antigravity stopped{}", self.tail())),
            Err(RecvTimeoutError::Timeout) => Err("Antigravity did not answer in time.".into()),
        }
    }

    /// Wait for the answer to a setup request, turning down anything the CLI asks meanwhile.
    fn setup_answer(&mut self, id: u64) -> Result<Value, String> {
        loop {
            let v = self.next(SETUP_TIMEOUT)?;
            if v.get("id").and_then(Value::as_u64) == Some(id) && v.get("method").is_none() {
                return match v.get("error") {
                    Some(e) => Err(rpc_error(e)),
                    None => Ok(v.get("result").cloned().unwrap_or(Value::Null)),
                };
            }
            self.not_offered(&v)?;
        }
    }

    /// A request Mobius does not take (files, terminals): Antigravity uses its own.
    fn not_offered(&self, v: &Value) -> Result<(), String> {
        if v.get("method").is_some()
            && let Some(id) = v.get("id")
        {
            return self.send(&json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": "Mobius does not offer this." } }));
        }
        Ok(())
    }

    /// Send the person's message and follow Antigravity until it finishes the turn. `on_update` gets each step and
    /// answers false to stop; `ask` gets each permission and blocks until the person answers. Ends with the stop
    /// reason (`end_turn`, `cancelled`, `max_tokens`, `refusal`).
    pub fn prompt(&mut self, text: &str, on_update: &mut dyn FnMut(Update) -> bool, ask: &mut dyn FnMut(Permission) -> Choice) -> Result<String, String> {
        let prompt_id = self.request("session/prompt", json!({ "sessionId": self.session, "prompt": [{ "type": "text", "text": text }] }))?;
        let mut titles = std::collections::HashMap::new();
        // Each step's kind as it was announced: a permission question may leave it out.
        let mut kinds: std::collections::HashMap<String, String> = std::collections::HashMap::new();
        let mut stopped = false;
        loop {
            let v = self.next(QUIET_TIMEOUT)?;
            if v.get("id").and_then(Value::as_u64) == Some(prompt_id) && v.get("method").is_none() {
                if let Some(e) = v.get("error") {
                    return if stopped { Ok("cancelled".into()) } else { Err(rpc_error(e)) };
                }
                return Ok(v.pointer("/result/stopReason").and_then(Value::as_str).unwrap_or("end_turn").to_owned());
            }
            match v.get("method").and_then(Value::as_str) {
                Some("session/update") => {
                    let u = &v["params"]["update"];
                    if let (Some(id), Some(kind)) = (u.get("toolCallId").and_then(Value::as_str), u.get("kind").and_then(Value::as_str))
                        && kinds.len() < 10_000
                    {
                        kinds.insert(id.to_owned(), kind.chars().take(20).collect());
                    }
                    if let Some(update) = parse_update(&v["params"]["update"], &mut titles)
                        && !on_update(update)
                        && !stopped
                    {
                        stopped = true;
                        self.stopper().stop();
                    }
                }
                Some("session/request_permission") => {
                    let call = &v["params"]["toolCall"];
                    let call_id = call.get("toolCallId").and_then(Value::as_str).unwrap_or("").to_owned();
                    let title = call.get("title").and_then(Value::as_str).or_else(|| titles.get(&call_id).map(String::as_str)).unwrap_or("A step").chars().take(200).collect();
                    let input = call.get("rawInput").cloned().filter(Value::is_object).unwrap_or_else(|| json!({}));
                    let kind = call.get("kind").and_then(Value::as_str).map(|k| k.chars().take(20).collect()).or_else(|| kinds.get(&call_id).cloned()).unwrap_or_else(|| "other".to_owned());
                    let choice = if stopped {
                        Choice::Cancelled
                    } else if is_mobius_tool(call, &self.mobius_tools) {
                        Choice::AllowOnce
                    } else {
                        ask(Permission { call_id, title, input, kind })
                    };
                    self.send(&json!({ "jsonrpc": "2.0", "id": v["id"], "result": { "outcome": outcome(&v["params"]["options"], choice) } }))?;
                    if choice == Choice::Cancelled && !stopped {
                        stopped = true;
                        self.stopper().stop();
                    }
                }
                _ => self.not_offered(&v)?,
            }
        }
    }

    fn tail(&self) -> String {
        let lines = self.stderr.lock().unwrap_or_else(PoisonError::into_inner);
        if lines.is_empty() { String::new() } else { format!(" (Antigravity said: {})", cut(&lines.iter().cloned().collect::<Vec<_>>().join(" "), 400)) }
    }
}

impl Drop for Agent {
    fn drop(&mut self) {
        if matches!(self.child.try_wait(), Ok(None)) {
            #[cfg(windows)]
            {
                let mut taskkill = Command::new("taskkill");
                let _ = cli::quiet(taskkill.args(["/F", "/T", "/PID", &self.child.id().to_string()]).stdout(Stdio::null()).stderr(Stdio::null())).status();
            }
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[test]
    fn steps_are_read_from_its_updates_and_a_finished_step_keeps_its_title() {
        let mut titles = HashMap::new();
        assert_eq!(parse_update(&json!({ "sessionUpdate": "agent_message_chunk", "content": { "type": "text", "text": "Hi" } }), &mut titles), Some(Update::Text("Hi".into())));
        assert_eq!(parse_update(&json!({ "sessionUpdate": "agent_thought_chunk", "content": { "type": "text", "text": "hm" } }), &mut titles), None, "its thinking is not shown as the answer");
        let call = parse_update(&json!({ "sessionUpdate": "tool_call", "toolCallId": "t1", "title": "Edit notes.md", "kind": "edit", "status": "pending", "rawInput": { "path": "notes.md" } }), &mut titles);
        assert_eq!(call, Some(Update::ToolCall { id: "t1".into(), title: "Edit notes.md".into(), input: json!({ "path": "notes.md" }) }));
        assert_eq!(parse_update(&json!({ "sessionUpdate": "tool_call_update", "toolCallId": "t1", "status": "in_progress" }), &mut titles), None);
        let done = parse_update(&json!({ "sessionUpdate": "tool_call_update", "toolCallId": "t1", "status": "completed", "content": [{ "type": "content", "content": { "type": "text", "text": "Saved" } }] }), &mut titles);
        assert_eq!(done, Some(Update::ToolDone { id: "t1".into(), title: "Edit notes.md".into(), ok: true, output: "Saved".into() }));
        let plan = parse_update(&json!({ "sessionUpdate": "plan", "entries": [{ "content": "Read", "status": "completed" }, { "content": "Write", "status": "in_progress" }, { "content": "Check", "status": "pending" }] }), &mut titles);
        assert_eq!(plan, Some(Update::Plan(vec![("Read".into(), "done".into()), ("Write".into(), "in_progress".into()), ("Check".into(), "pending".into())])));
    }

    #[test]
    fn a_permission_is_answered_with_the_option_the_person_chose() {
        let options = json!([{ "optionId": "a1", "kind": "allow_once" }, { "optionId": "a2", "kind": "allow_always" }, { "optionId": "r1", "kind": "reject_once" }]);
        assert_eq!(outcome(&options, Choice::AllowOnce), json!({ "outcome": "selected", "optionId": "a1" }));
        assert_eq!(outcome(&options, Choice::AllowAlways), json!({ "outcome": "selected", "optionId": "a2" }));
        assert_eq!(outcome(&options, Choice::Reject), json!({ "outcome": "selected", "optionId": "r1" }));
        assert_eq!(outcome(&options, Choice::Cancelled), json!({ "outcome": "cancelled" }));
        assert_eq!(outcome(&json!([{ "optionId": "a1", "kind": "allow_once" }]), Choice::Reject), json!({ "outcome": "cancelled" }), "no way to say no is a stop, never a yes");
    }

    #[test]
    fn only_mobius_s_own_tools_are_let_through_without_asking() {
        let tools = vec!["tasks-add".to_owned()];
        assert!(is_mobius_tool(&json!({ "title": "tasks-add" }), &tools));
        assert!(is_mobius_tool(&json!({ "title": "mobius/tasks-add" }), &tools));
        assert!(is_mobius_tool(&json!({ "title": "mcp__mobius__tasks-add" }), &tools));
        assert!(!is_mobius_tool(&json!({ "title": "Run tasks-add in a shell" }), &tools), "a shell command that names one is still asked about");
        assert!(!is_mobius_tool(&json!({ "title": "Write hello.txt" }), &tools));
        assert!(!is_mobius_tool(&json!({ "title": "tasks-add" }), &[]));
    }

    #[test]
    fn a_missing_sign_in_says_how_to_sign_in() {
        assert_eq!(rpc_error(&json!({ "code": -32000, "message": "Authentication required" })), SIGN_IN_HINT);
        assert!(rpc_error(&json!({ "code": -32603, "message": "quota exceeded" })).contains("quota exceeded"));
    }
}
