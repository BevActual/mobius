//! The model provider: one Mobius model call is one run of the Claude Code CLI, behind the admission relay.
use std::collections::{BTreeMap, VecDeque};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use mobius_agent::message::ToolCall;
use mobius_agent::provider::{ChatRequest, Completion, Provider, ProviderError};
use serde_json::{Value, json};

use crate::cli::{self, INSTALL_HINT, SIGN_IN_HINT};
use crate::frames::{self, NativeTurns};
use crate::relay::Relay;

pub const UPSTREAM: &str = "https://api.anthropic.com";
const DEFAULT_TIMEOUT: Duration = Duration::from_secs(180);
/// How long a Claude Code started ahead for the next step waits to be used before it is stopped.
const SPARE_FOR: Duration = Duration::from_secs(90);
/// How long a Claude Code may take to close down after its answer, before it is stopped.
const FINISH_FOR: Duration = Duration::from_secs(10);

pub struct ClaudeCodeProvider {
    program: PathBuf,
    inert_mcp: PathBuf,
    upstream: String,
    workdir: PathBuf,
    timeout: Duration,
    natives: Arc<NativeTurns>,
    /// Claude Code started ahead, after a step that called tools, for the next step of the same turn: starting it takes
    /// most of a second, and the next request is almost always the same model, system prompt and tools.
    spare: Arc<Mutex<Option<Started>>>,
}

impl std::fmt::Debug for ClaudeCodeProvider {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ClaudeCodeProvider").field("program", &self.program).finish()
    }
}

/// Kill the CLI and anything it started (the inert MCP server, a Node child behind a shim).
fn kill_tree(child: &mut Child) {
    #[cfg(windows)]
    {
        let mut taskkill = Command::new("taskkill");
        let _ = cli::quiet(taskkill.args(["/F", "/T", "/PID", &child.id().to_string()]).stdout(Stdio::null()).stderr(Stdio::null())).status();
    }
    let _ = child.kill();
    let _ = child.wait();
}

struct TempDir(PathBuf);

impl TempDir {
    /// A folder of its own for each request. Two requests in the same instant once shared one, and the first to finish
    /// removed the other's files (its system prompt read as empty): each name now has a count, and the folder must be new.
    fn new() -> std::io::Result<TempDir> {
        static COUNT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        loop {
            let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos());
            let n = COUNT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            let dir = std::env::temp_dir().join(format!("mobius-claude-{}-{nanos}-{n}", std::process::id()));
            match std::fs::create_dir(&dir) {
                Ok(()) => return Ok(TempDir(dir)),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
                Err(e) => return Err(e),
            }
        }
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn protocol(message: impl Into<String>) -> ProviderError {
    ProviderError::Protocol(message.into())
}

/// The status Mobius's fallback rules read, for an error the CLI answers itself.
fn native_status(code: &str) -> u16 {
    match code {
        "rate_limit" => 429,
        "billing_error" => 402,
        "authentication_failed" => 401,
        "overloaded" => 529,
        _ => 503,
    }
}

impl ClaudeCodeProvider {
    /// `program` is an explicit CLI path, else it is looked for; `inert_mcp` is the `mobius-inert-mcp` program;
    /// `workdir` is a private folder the CLI runs in (it must not be a project folder).
    pub fn new(program: Option<&Path>, inert_mcp: PathBuf, workdir: PathBuf) -> Result<ClaudeCodeProvider, String> {
        let program = cli::find(program).ok_or(INSTALL_HINT)?;
        if !inert_mcp.is_file() {
            return Err(format!("{} is missing next to Mobius", inert_mcp.display()));
        }
        std::fs::create_dir_all(&workdir).map_err(|e| e.to_string())?;
        Ok(ClaudeCodeProvider { program, inert_mcp, upstream: UPSTREAM.into(), workdir, timeout: DEFAULT_TIMEOUT, natives: Arc::default(), spare: Arc::default() })
    }

    /// For tests: a local fake Anthropic server instead of the real one.
    pub fn with_upstream(mut self, upstream: &str) -> Result<Self, String> {
        crate::relay::check_upstream(upstream)?;
        self.upstream = upstream.trim_end_matches('/').to_owned();
        Ok(self)
    }

    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }
}

struct Run {
    child: Child,
    events: Receiver<Option<Result<Value, String>>>,
    stderr: Arc<Mutex<VecDeque<String>>>,
    timeout: Duration,
    spawned: Instant,
    /// When Claude Code first said anything, in ms after it was started: how long it took to be ready.
    ready_ms: std::cell::Cell<Option<u64>>,
}

impl Run {
    fn next(&self) -> Result<Option<Value>, ProviderError> {
        let got = self.events.recv_timeout(self.timeout);
        if self.ready_ms.get().is_none() && matches!(got, Ok(Some(_))) {
            self.ready_ms.set(Some(u64::try_from(self.spawned.elapsed().as_millis()).unwrap_or(u64::MAX)));
        }
        match got {
            Ok(Some(Ok(v))) => Ok(Some(v)),
            Ok(Some(Err(line))) => Err(protocol(format!("Claude Code wrote something that is not stream-json: {}{}", line.chars().take(200).collect::<String>(), self.tail()))),
            Ok(None) | Err(RecvTimeoutError::Disconnected) => Ok(None),
            Err(RecvTimeoutError::Timeout) => Err(ProviderError::Network("Claude Code did not answer in time".into())),
        }
    }

    fn tail(&self) -> String {
        let lines = self.stderr.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if lines.is_empty() { String::new() } else { format!(" (Claude Code said: {})", lines.iter().cloned().collect::<Vec<_>>().join(" ").chars().take(400).collect::<String>()) }
    }
}

impl Drop for Run {
    fn drop(&mut self) {
        if matches!(self.child.try_wait(), Ok(None)) {
            kill_tree(&mut self.child);
        }
    }
}

impl Provider for ClaudeCodeProvider {
    fn complete(&self, request: &ChatRequest, on_text: &mut dyn FnMut(&str) -> bool) -> Result<Completion, ProviderError> {
        self.complete_with_calls(request, on_text, &mut |_| {})
    }

    fn complete_with_calls(&self, request: &ChatRequest, on_text: &mut dyn FnMut(&str) -> bool, on_call: &mut dyn FnMut(&ToolCall)) -> Result<Completion, ProviderError> {
        let prepared = frames::prepare(request, &self.natives).map_err(protocol)?;
        let key = start_key(&prepared);
        let asked = Instant::now();
        // The one started ahead, when it was started for exactly this (else it is stopped, and a new one started).
        let waiting = lock(&self.spare).take();
        let ready = waiting.and_then(|mut s| {
            if s.key == key && s.at.elapsed() < SPARE_FOR && s.alive() {
                return Some(s);
            }
            discard(s);
            None
        });
        let Started { tmp, relay, mut run, mut stdin, .. } = match ready {
            Some(s) => s,
            None => self.start(&prepared, key)?,
        };
        // Its start-up counts from this request: one started ahead has already spent some of it, or all.
        run.spawned = asked;

        // History first: every earlier user turn is replayed without asking the model, and acknowledged with no turn.
        let last = prepared.frames.len() - 1;
        for (i, frame) in prepared.frames.iter().enumerate() {
            let mut frame = frame.clone();
            let replay = frame["type"] == "user" && i < last;
            if replay {
                frame["shouldQuery"] = json!(false);
            }
            writeln!(stdin, "{frame}").and_then(|()| stdin.flush()).map_err(|_| protocol(format!("Claude Code stopped reading{}", run.tail())))?;
            if replay {
                loop {
                    let Some(ack) = run.next()? else { return Err(protocol(format!("Claude Code stopped while reading the conversation{}", run.tail()))) };
                    if ack["type"] == "result" {
                        if ack["num_turns"] != 0 || ack["is_error"] == true {
                            return Err(protocol("Claude Code did not accept the conversation history"));
                        }
                        break;
                    }
                }
            }
        }
        drop(stdin);

        let started = Instant::now();
        let mut emitted = String::new();
        let mut native_error: Option<(String, String)> = None;
        // Tool calls being written, by block index: the block (id and name) and its arguments so far.
        let mut writing: BTreeMap<u64, (Value, String)> = BTreeMap::new();
        // Time in thinking blocks: when the open one started, and the total of those that closed.
        let (mut thinking_since, mut thought): (Option<Instant>, Option<u64>) = (None, None);
        // Whether the next step's Claude Code has been started: at the first tool call, as the tools run while the
        // model still writes and the next step is asked for the moment it is done.
        let mut next_started = false;
        while let Some(event) = run.next()? {
            match event["type"].as_str() {
                Some("stream_event") => {
                    let inner = &event["event"];
                    let index = inner["index"].as_u64().unwrap_or(0);
                    match inner["type"].as_str() {
                        Some("message_start") => writing.clear(),
                        Some("content_block_start") if inner["content_block"]["type"] == "tool_use" => {
                            writing.insert(index, (inner["content_block"].clone(), String::new()));
                            if !next_started {
                                next_started = true;
                                self.start_spare(&prepared, key);
                            }
                        }
                        // Lines written as thinking under `between_tools` are writing, not thinking: they are not timed as thought.
                        Some("content_block_start") if inner["content_block"]["type"] == "thinking" && !prepared.updates_in_thinking => thinking_since = Some(Instant::now()),
                        Some("content_block_stop") => {
                            if let Some(since) = thinking_since.take() {
                                thought = Some(thought.unwrap_or(0).saturating_add(u64::try_from(since.elapsed().as_millis()).unwrap_or(u64::MAX)));
                            }
                            // A call is whole when its block closes: give it now, while the model writes the rest.
                            if let Some((mut block, json)) = writing.remove(&index)
                                && let Ok(input) = serde_json::from_str::<Value>(if json.is_empty() { "{}" } else { &json })
                            {
                                block["input"] = input;
                                on_call(&frames::tool_call(&block, &prepared.names));
                            }
                        }
                        // The answer is whole: what the program does after it (half a second of closing down) is not waited for.
                        Some("message_stop") if relay.outcome().capture.complete => break,
                        _ => {}
                    }
                    let delta = &inner["delta"];
                    if delta["type"] == "input_json_delta"
                        && let (Some((_, json)), Some(piece)) = (writing.get_mut(&index), delta["partial_json"].as_str())
                    {
                        json.push_str(piece);
                    }
                    // With thinking off as `between_tools`, the model's between-call lines arrive as thinking.
                    let line = if delta["type"] == "text_delta" {
                        delta["text"].as_str()
                    } else if delta["type"] == "thinking_delta" && prepared.updates_in_thinking {
                        delta["thinking"].as_str()
                    } else {
                        None
                    };
                    if let Some(t) = line {
                        emitted.push_str(t);
                        if !on_text(t) {
                            // Stopped: there is no next step to keep one ready for.
                            self.drop_spare();
                            return Err(ProviderError::Cancelled);
                        }
                    }
                }
                Some("assistant") if event.get("error").is_some() || event["message"].get("error").is_some() => {
                    let code = event["error"].as_str().or_else(|| event["message"]["error"].as_str()).unwrap_or("").to_owned();
                    let text: String = event["message"]["content"].as_array().into_iter().flatten().filter_map(|b| b["text"].as_str()).collect();
                    native_error = Some((code, text));
                }
                _ => {}
            }
            if started.elapsed() > self.timeout * 4 {
                return Err(ProviderError::Network("Claude Code took too long".into()));
            }
        }
        let outcome = relay.outcome();
        let message = if outcome.used {
            match (outcome.status, outcome.capture.message()) {
                (Some(200), Some(m)) => m,
                (Some(status), _) if status != 200 => return Err(ProviderError::Http { status, message: outcome.error_text().chars().take(500).collect() }),
                _ => return Err(ProviderError::Network(format!("the answer from Anthropic was cut short{}", outcome.failure.as_ref().map(|f| format!(" ({f})")).unwrap_or_default()))),
            }
        } else {
            return Err(match native_error {
                Some((code, _)) if code == "authentication_failed" => ProviderError::Http { status: 401, message: SIGN_IN_HINT.into() },
                Some((code, text)) => ProviderError::Http { status: native_status(&code), message: if text.is_empty() { code } else { text } },
                None => protocol(format!("Claude Code finished without asking the model{}", run.tail())),
            });
        };
        drop(outcome);
        let ready = run.ready_ms.get();
        let_finish(run, relay, tmp);
        let mut completion = frames::completion_with(&message, &prepared.names, prepared.updates_in_thinking);
        // How long Claude Code took to start before its first word (its init, or the history's first acknowledgement).
        if let Some(ready) = ready {
            completion.usage.get_or_insert_with(Default::default).startup_ms = Some(ready);
        }
        if thought.is_some() {
            completion.usage.get_or_insert_with(Default::default).thinking_ms = thought;
        }
        // The relay's copy is the truth; say whatever the stream did not.
        if let Some(rest) = completion.text.strip_prefix(emitted.as_str())
            && !rest.is_empty()
            && !on_text(rest)
        {
            self.drop_spare();
            return Err(ProviderError::Cancelled);
        }
        self.natives.remember(&completion.text, &completion.tool_calls, vec![message]);
        // Tools were called, but the stream never showed one being written: the next Claude Code starts now.
        if !completion.tool_calls.is_empty() && !next_started {
            self.start_spare(&prepared, key);
        }
        Ok(completion)
    }
}

/// Let a Claude Code whose answer is in close down by itself, with the files and relay it was given; one still there
/// after FINISH_FOR is stopped.
fn let_finish(run: Run, relay: Relay, tmp: TempDir) {
    std::thread::spawn(move || {
        let until = Instant::now() + FINISH_FOR;
        while let Some(left) = until.checked_duration_since(Instant::now()) {
            // Its output ends when it does.
            if !matches!(run.events.recv_timeout(left), Ok(Some(_))) {
                break;
            }
        }
        drop(run);
        drop(relay);
        drop(tmp);
    });
}

/// A Claude Code that has been started and is waiting for the conversation on its input, with what it needs to live.
struct Started {
    key: u64,
    at: Instant,
    tmp: TempDir,
    relay: Relay,
    run: Run,
    stdin: ChildStdin,
}

impl Started {
    fn alive(&mut self) -> bool {
        matches!(self.run.child.try_wait(), Ok(None))
    }
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// What a started Claude Code was started with: a spare is used only for a request that would start the same one.
fn start_key(p: &frames::Prepared) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    (&p.model, &p.system, Value::Array(p.manifest.clone()).to_string(), p.body.to_string(), p.thinking_off, &p.effort, frames::session_id(&p.system, &p.frames)).hash(&mut h);
    h.finish()
}

/// Stop one that will not be used, without making anyone wait for it: ending its processes takes a moment.
fn discard(unused: Started) {
    std::thread::spawn(move || drop(unused));
}

impl ClaudeCodeProvider {
    /// Stop the one started ahead, if there is one: it holds some 400 MB while it waits.
    fn drop_spare(&self) {
        let waiting = lock(&self.spare).take();
        if let Some(waiting) = waiting {
            discard(waiting);
        }
    }

    /// Start a spare for the next step, and stop it if it is still unused after SPARE_FOR.
    fn start_spare(&self, prepared: &frames::Prepared, key: u64) {
        let Ok(started) = self.start(prepared, key) else { return };
        let at = started.at;
        let old = lock(&self.spare).replace(started);
        if let Some(old) = old {
            discard(old);
        }
        let spare = Arc::downgrade(&self.spare);
        std::thread::spawn(move || {
            std::thread::sleep(SPARE_FOR);
            if let Some(spare) = spare.upgrade() {
                let mut slot = lock(&spare);
                if slot.as_ref().is_some_and(|s| s.at == at) {
                    let unused = slot.take();
                    drop(slot);
                    drop(unused);
                }
            }
        });
    }

    /// Start Claude Code for this request: its files, its relay, the program itself, reading what it writes.
    fn start(&self, prepared: &frames::Prepared, key: u64) -> Result<Started, ProviderError> {
        let tmp = TempDir::new().map_err(|e| protocol(e.to_string()))?;
        let file = |name: &str, body: &str| -> Result<PathBuf, ProviderError> {
            let p = tmp.0.join(name);
            std::fs::write(&p, body).map_err(|e| protocol(e.to_string()))?;
            Ok(p)
        };
        let tools = file("tools.json", &Value::Array(prepared.manifest.clone()).to_string())?;
        let system = file("system.md", &prepared.system)?;
        // The body travels as a setting, not an argument or variable, so a large tool list never hits OS limits.
        let mut settings = json!({ "env": { "CLAUDE_CODE_EXTRA_BODY": prepared.body.to_string() } });
        if prepared.thinking_off {
            // The CLI turns thinking on by itself; this turn asks for none.
            settings["alwaysThinkingEnabled"] = json!(false);
            settings["env"]["MAX_THINKING_TOKENS"] = json!("0");
        }
        let settings = file("settings.json", &settings.to_string())?;
        let mcp = file("mcp.json", &json!({ "mcpServers": { "mobius": { "command": self.inert_mcp, "args": [tools] } } }).to_string())?;
        let relay = Relay::start(&self.upstream, self.timeout).map_err(protocol)?;
        let env = cli::child_env(&BTreeMap::from([("ANTHROPIC_BASE_URL".to_owned(), relay.url.clone())]));
        let mut args: Vec<String> = [
            "-p", "--model", &prepared.model, "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
            "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--disable-slash-commands", "--max-turns", "1", "--permission-mode", "dontAsk",
            "--no-session-persistence",
        ]
        .iter()
        .map(|s| (*s).to_owned())
        .collect();
        for (flag, path) in [("--system-prompt-file", &system), ("--settings", &settings), ("--mcp-config", &mcp)] {
            args.push(flag.into());
            args.push(path.display().to_string());
        }
        if let Some(e) = &prepared.effort {
            args.extend(["--effort".to_owned(), e.clone()]);
        }
        args.extend(["--session-id".to_owned(), frames::session_id(&prepared.system, &prepared.frames)]);

        let spawned = Instant::now();
        let mut command = Command::new(&self.program);
        command.args(&args).current_dir(&self.workdir).env_clear().envs(&env).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000 | 0x0000_0200); // no window, own group
        let mut child = command.spawn().map_err(|e| protocol(format!("could not start Claude Code: {e}")))?;
        let (Some(stdin), Some(stdout), Some(stderr)) = (child.stdin.take(), child.stdout.take(), child.stderr.take()) else {
            kill_tree(&mut child);
            return Err(protocol("could not talk to Claude Code"));
        };
        let err_lines: Arc<Mutex<VecDeque<String>>> = Arc::default();
        let sink = err_lines.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                let mut l = sink.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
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
                if line.trim().is_empty() {
                    continue;
                }
                let _ = tx.send(Some(serde_json::from_str::<Value>(&line).map_err(|_| line)));
            }
            let _ = tx.send(None);
        });
        let run = Run { child, events: rx, stderr: err_lines, timeout: self.timeout, spawned, ready_ms: std::cell::Cell::new(None) };
        Ok(Started { key, at: Instant::now(), tmp, relay, run, stdin })
    }
}

