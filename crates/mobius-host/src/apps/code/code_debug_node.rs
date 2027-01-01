//! Debugging JavaScript and TypeScript with Node's own inspector: the program runs with `--inspect-brk` on this
//! computer's Node, and Mobius speaks the inspector's protocol (the one browsers' tools speak) over a WebSocket to
//! it, so nothing is downloaded. What comes back is shaped as code_debug.rs shapes the Debug Adapter Protocol's, so
//! the editor shows both alike: lines from 1, frames and variables by numbers handed out while the program is
//! stopped.
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Shutdown, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::Duration;

use base64::Engine;
use serde_json::{Value, json};

use crate::bridge::Emit;
use crate::apps::code::code_debug::{Live, Setup, Spot, project_path, spots};

const ASK_TIMEOUT: Duration = Duration::from_secs(10);
const START_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_VARIABLES: usize = 500;

/// Lines Node prints about its inspector, which are not the program's.
fn inspector_says(line: &str) -> bool {
    let l = line.trim();
    l.starts_with("Debugger listening on ") || l.starts_with("For help, see: ") || l == "Debugger attached." || l.starts_with("Waiting for the debugger to disconnect") || l.starts_with("Debugger ending on ")
}

// A WebSocket client, just enough for the inspector on this computer: text messages, masked as clients must.

fn mask_key() -> [u8; 4] {
    use std::hash::{BuildHasher, Hasher};
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
    let n = h.finish();
    [n as u8, (n >> 8) as u8, (n >> 16) as u8, (n >> 24) as u8]
}

fn frame_of(text: &str) -> Vec<u8> {
    let data = text.as_bytes();
    let mut out = vec![0x81];
    match data.len() {
        n if n < 126 => out.push(0x80 | n as u8),
        n if n <= 0xFFFF => {
            out.push(0x80 | 126);
            out.extend_from_slice(&(n as u16).to_be_bytes());
        }
        n => {
            out.push(0x80 | 127);
            out.extend_from_slice(&(n as u64).to_be_bytes());
        }
    }
    let key = mask_key();
    out.extend_from_slice(&key);
    out.extend(data.iter().enumerate().map(|(i, b)| b ^ key[i % 4]));
    out
}

/// One whole message from the server, or `None` once it closed.
fn read_text(input: &mut impl Read) -> Option<String> {
    let mut message = Vec::new();
    loop {
        let mut head = [0u8; 2];
        input.read_exact(&mut head).ok()?;
        let (fin, opcode, masked) = (head[0] & 0x80 != 0, head[0] & 0x0F, head[1] & 0x80 != 0);
        let len = match head[1] & 0x7F {
            126 => {
                let mut b = [0u8; 2];
                input.read_exact(&mut b).ok()?;
                u64::from(u16::from_be_bytes(b))
            }
            127 => {
                let mut b = [0u8; 8];
                input.read_exact(&mut b).ok()?;
                u64::from_be_bytes(b)
            }
            n => u64::from(n),
        };
        let mut key = [0u8; 4];
        if masked {
            input.read_exact(&mut key).ok()?;
        }
        let mut data = vec![0u8; usize::try_from(len).ok()?];
        input.read_exact(&mut data).ok()?;
        if masked {
            data.iter_mut().enumerate().for_each(|(i, b)| *b ^= key[i % 4]);
        }
        match opcode {
            0x8 => return None,
            0x9 | 0xA => continue,
            _ => message.extend_from_slice(&data),
        }
        if fin {
            return String::from_utf8(message).ok();
        }
    }
}

/// Opens the WebSocket at `ws://host:port/path`.
fn connect(address: &str) -> Result<TcpStream, String> {
    let url = url::Url::parse(address).map_err(|_| "the inspector's address is not one Mobius can read".to_owned())?;
    let host = url.host_str().ok_or("no host")?.to_owned();
    let port = url.port().ok_or("no port")?;
    let mut stream = TcpStream::connect((host.as_str(), port)).map_err(|e| format!("Node's inspector would not connect: {e}"))?;
    let key = base64::engine::general_purpose::STANDARD.encode([mask_key(), mask_key(), mask_key(), mask_key()].concat());
    write!(stream, "GET {} HTTP/1.1\r\nHost: {host}:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n", url.path()).map_err(|e| e.to_string())?;
    let mut answer = Vec::new();
    let mut byte = [0u8; 1];
    while !answer.ends_with(b"\r\n\r\n") {
        stream.read_exact(&mut byte).map_err(|_| "Node's inspector closed the connection".to_owned())?;
        answer.push(byte[0]);
        if answer.len() > 8192 {
            return Err("Node's inspector answered oddly".into());
        }
    }
    if !answer.starts_with(b"HTTP/1.1 101") {
        return Err("Node's inspector turned the connection down".into());
    }
    Ok(stream)
}

/// The address of the inspector listening on a port of this computer.
fn inspector_at(port: u16) -> Result<String, String> {
    let quiet = || format!("No Node.js program is waiting for a debugger on port {port}: start it with node --inspect={port}");
    let mut stream = TcpStream::connect(("127.0.0.1", port)).map_err(|_| quiet())?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    write!(stream, "GET /json/list HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n").map_err(|_| quiet())?;
    // Read until the list is whole: Node may leave the connection open after it.
    let mut said = Vec::new();
    let mut buf = [0u8; 4096];
    let list = loop {
        let n = stream.read(&mut buf).unwrap_or(0);
        if n == 0 || said.len() > 1_000_000 {
            return Err(quiet());
        }
        said.extend_from_slice(&buf[..n]);
        let body = said.windows(4).position(|w| w == b"\r\n\r\n").map(|at| &said[at + 4..]).unwrap_or_default();
        if let Ok(list) = serde_json::from_slice::<Value>(body) {
            break list;
        }
    };
    // Only the path is taken from what it says: the host stays this computer.
    let address = list.pointer("/0/webSocketDebuggerUrl").and_then(Value::as_str).and_then(|a| url::Url::parse(a).ok()).ok_or_else(quiet)?;
    Ok(format!("ws://127.0.0.1:{port}{}", address.path()))
}

/// A breakpoint's condition as the inspector takes it. A log point is a condition that prints and never holds; each
/// `{expression}` in its text is worked out where the line is, and one that fails says why in its place.
fn condition_of(spot: &Spot) -> Option<String> {
    let log = spot.log.as_ref().map(|text| {
        let mut pieces = vec![];
        let mut rest = text.as_str();
        while let Some((before, after)) = rest.split_once('{') {
            let Some((expression, then)) = closing(after) else { break };
            pieces.push(json!(before).to_string());
            pieces.push(format!("(() => {{ try {{ const v = ({expression}\n); return typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v) }} catch (e) {{ return '<' + e + '>' }} }})()"));
            rest = then;
        }
        pieces.push(json!(rest).to_string());
        format!("(console.log([{}].join('')), false)", pieces.join(", "))
    });
    match (&spot.condition, log) {
        (Some(c), Some(log)) => Some(format!("({c}\n) && {log}")),
        (Some(c), None) => Some(c.clone()),
        (None, log) => log,
    }
}

/// Splits after the brace that closes one already open.
fn closing(text: &str) -> Option<(&str, &str)> {
    let mut depth = 0;
    for (i, c) in text.char_indices() {
        match c {
            '{' => depth += 1,
            '}' if depth == 0 => return Some((&text[..i], &text[i + 1..])),
            '}' => depth -= 1,
            _ => {}
        }
    }
    None
}

/// A path as programs take it: Windows' own long form (`\\?\C:\…`) is one Node does not.
fn plain(path: &Path) -> PathBuf {
    path.to_str().and_then(|p| p.strip_prefix(r"\\?\")).filter(|p| !p.starts_with("UNC")).map_or_else(|| path.to_owned(), PathBuf::from)
}

/// A value as the editor shows it.
fn describe(object: &Value) -> String {
    let kind = object.get("type").and_then(Value::as_str).unwrap_or("");
    let description = || object.get("description").and_then(Value::as_str).unwrap_or("").to_owned();
    match kind {
        "undefined" => "undefined".into(),
        "string" => serde_json::to_string(object.get("value").unwrap_or(&Value::Null)).unwrap_or_default(),
        "number" | "boolean" => object.get("unserializableValue").and_then(Value::as_str).map_or_else(|| object.get("value").map(Value::to_string).unwrap_or_else(description), str::to_owned),
        "object" if object.get("subtype").and_then(Value::as_str) == Some("null") => "null".into(),
        "function" => {
            let first = description();
            let head = first.lines().next().unwrap_or("").split('{').next().unwrap_or("").trim().to_owned();
            format!("ƒ {}", head.trim_start_matches("function").trim().chars().take(80).collect::<String>())
        }
        _ => description().chars().take(200).collect(),
    }
}

/// The file a script's address names: a `file:` address (ES modules), or a plain path (CommonJS); none for Node's own.
fn file_of(address: &str) -> Option<PathBuf> {
    if address.starts_with("file:") {
        return url::Url::parse(address).ok()?.to_file_path().ok();
    }
    Some(PathBuf::from(address)).filter(|p| p.is_absolute())
}

type Waiting = Arc<Mutex<HashMap<i64, mpsc::Sender<Value>>>>;

pub struct NodeSession {
    project: String,
    dir: PathBuf,
    /// The program, when Mobius started it; one attached to is let go of and runs on.
    child: Mutex<Option<Child>>,
    out: Mutex<TcpStream>,
    next: AtomicI64,
    waiting: Waiting,
    alive: AtomicBool,
    ended: AtomicBool,
    emit: Emit,
    /// The stopped program's frames, as the inspector gave them.
    frames: Mutex<Vec<Value>>,
    /// The objects handed out as numbers while stopped (a number is its place here, from 1).
    objects: Mutex<Vec<String>>,
    last: Mutex<Value>,
    /// Each file's breakpoints, by the inspector's ids.
    ids: Mutex<HashMap<String, Vec<String>>>,
    /// Node stops on the program's first line (`--inspect-brk`), which is passed over unless a breakpoint is there.
    began: AtomicBool,
    stepping: Mutex<Option<&'static str>>,
    /// Each script's address by its id: a paused frame names its script by id.
    scripts: Mutex<HashMap<String, String>>,
}

impl NodeSession {
    fn say(&self, kind: &str, mut what: Value) {
        what["project"] = json!(self.project);
        what["kind"] = json!(kind);
        (self.emit)("mobius:code-debug", what);
    }

    fn ask(&self, method: &str, params: Value) -> Result<Value, String> {
        if !self.alive.load(Ordering::SeqCst) {
            return Err("node has stopped".into());
        }
        let id = self.next.fetch_add(1, Ordering::SeqCst);
        let (sender, answer) = mpsc::channel();
        self.waiting.lock().map_err(|_| "busy")?.insert(id, sender);
        {
            let mut out = self.out.lock().map_err(|_| "busy")?;
            out.write_all(&frame_of(&json!({ "id": id, "method": method, "params": params }).to_string())).map_err(|_| "node has stopped".to_owned())?;
        }
        let reply = answer.recv_timeout(ASK_TIMEOUT).map_err(|_| if self.alive.load(Ordering::SeqCst) { "node did not answer in time".to_owned() } else { "node has stopped".to_owned() })?;
        match reply.get("error") {
            Some(e) => Err(e.get("message").and_then(Value::as_str).unwrap_or("node could not do that").to_owned()),
            None => Ok(reply.get("result").cloned().unwrap_or(Value::Null)),
        }
    }

    fn hand_out(&self, object_id: &str) -> i64 {
        let Ok(mut objects) = self.objects.lock() else { return 0 };
        objects.push(object_id.to_owned());
        i64::try_from(objects.len()).unwrap_or(0)
    }

    fn variable(&self, name: &str, value: &Value) -> Value {
        let expandable = matches!(value.get("type").and_then(Value::as_str), Some("object")) && value.get("subtype").and_then(Value::as_str) != Some("null");
        let reference = match value.get("objectId").and_then(Value::as_str) {
            Some(id) if expandable => self.hand_out(id),
            _ => 0,
        };
        let kind = value.get("className").or_else(|| value.get("type")).cloned().unwrap_or(Value::Null);
        json!({ "name": name, "value": describe(value), "type": kind, "ref": reference })
    }

    fn properties(&self, object_id: &str) -> Result<Value, String> {
        let result = self.ask("Runtime.getProperties", json!({ "objectId": object_id, "ownProperties": true, "generatePreview": false }))?;
        let list = result.get("result").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
        Ok(Value::Array(list.iter().filter(|p| p.get("value").is_some()).take(MAX_VARIABLES).map(|p| self.variable(p["name"].as_str().unwrap_or("?"), &p["value"])).collect()))
    }

    /// A frame's scopes, the first that is not the whole program's opened.
    fn scopes(&self, index: usize) -> Result<Value, String> {
        let frame = self.frames.lock().map_err(|_| "busy")?.get(index).cloned().ok_or("That frame is gone")?;
        let mut scopes = vec![];
        let mut opened = false;
        for s in frame.get("scopeChain").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default() {
            let kind = s.get("type").and_then(Value::as_str).unwrap_or("");
            let Some(object_id) = s.pointer("/object/objectId").and_then(Value::as_str) else { continue };
            let mut name = kind.chars().next().map(|c| c.to_uppercase().collect::<String>() + &kind[c.len_utf8()..]).unwrap_or_default();
            if name == "Local" && let Some(f) = s.get("name").and_then(Value::as_str).filter(|n| !n.is_empty()) {
                name = format!("Local: {f}");
            }
            let mut scope = json!({ "name": name, "ref": self.hand_out(object_id) });
            if !opened && kind != "global" {
                scope["variables"] = self.properties(object_id)?;
                opened = true;
            }
            scopes.push(scope);
        }
        Ok(Value::Array(scopes))
    }

    fn paused(&self, params: &Value) {
        // Node's own frames (its module loader, under the program's top level) are left out, as editors do.
        let known = |f: &Value| f.get("url").and_then(Value::as_str).is_some_and(|u| !u.is_empty() && !u.starts_with("node:")) || f.pointer("/location/scriptId").and_then(Value::as_str).is_some_and(|id| self.scripts.lock().is_ok_and(|s| s.contains_key(id)));
        let frames: Vec<Value> = params.get("callFrames").and_then(Value::as_array).map(|all| all.iter().enumerate().filter(|(i, f)| *i == 0 || known(f)).map(|(_, f)| f.clone()).collect()).unwrap_or_default();
        if let Ok(mut kept) = self.frames.lock() {
            kept.clone_from(&frames);
        }
        if let Ok(mut objects) = self.objects.lock() {
            objects.clear();
        }
        let shown: Vec<Value> = frames
            .iter()
            .enumerate()
            .map(|(i, f)| {
                let address = f.get("url").and_then(Value::as_str).filter(|u| !u.is_empty()).map(str::to_owned).or_else(|| {
                    let id = f.pointer("/location/scriptId").and_then(Value::as_str)?;
                    self.scripts.lock().ok()?.get(id).cloned()
                });
                let path = address.as_deref().and_then(file_of).map(|p| project_path(&self.dir, &p.to_string_lossy()));
                let name = f.get("functionName").and_then(Value::as_str).filter(|n| !n.is_empty()).unwrap_or("(top level)");
                json!({ "id": i, "name": name, "path": path, "line": f.pointer("/location/lineNumber").and_then(Value::as_i64).unwrap_or(0) + 1, "column": f.pointer("/location/columnNumber").and_then(Value::as_i64).unwrap_or(0) + 1 })
            })
            .collect();
        let hit = params.get("hitBreakpoints").and_then(Value::as_array).is_some_and(|h| !h.is_empty());
        let stepping = self.stepping.lock().ok().and_then(|mut s| s.take());
        let (reason, description) = match params.get("reason").and_then(Value::as_str).unwrap_or("") {
            "exception" | "promiseRejection" => ("exception", params.pointer("/data/description").and_then(Value::as_str).and_then(|d| d.lines().next()).map(str::to_owned)),
            _ if hit => ("breakpoint", None),
            _ => (stepping.unwrap_or("pause"), None),
        };
        let scopes = self.scopes(0).unwrap_or_else(|_| json!([]));
        let what = json!({ "reason": reason, "description": description, "thread": 1, "frames": shown, "scopes": scopes });
        if let Ok(mut last) = self.last.lock() {
            *last = what.clone();
        }
        self.say("stopped", what);
    }

    fn end(&self, code: Option<i64>) {
        if !self.ended.swap(true, Ordering::SeqCst) {
            if let Ok(mut last) = self.last.lock() {
                *last = Value::Null;
            }
            self.say("ended", json!({ "exitCode": code }));
        }
    }

    /// The program has run to its end and Node waits for the inspector to let go: it is let go, and Node exits.
    fn let_go(&self) {
        if let Ok(out) = self.out.lock() {
            let _ = out.shutdown(Shutdown::Both);
        }
    }

    /// The inspector is switched off, then let go: cut while it still tells what the program does, Node itself crashed
    /// about 1 time in 12 (Node 22, SIGSEGV), so a program that ran to its end had no exit code to show.
    fn let_go_gently(&self) {
        for method in ["Runtime.disable", "Debugger.disable"] {
            let _ = self.ask(method, json!({}));
        }
        self.let_go();
    }

    /// What is wrong with a breakpoint's condition or log, if anything: the inspector would only never stop there.
    fn unreadable(&self, condition: &str) -> Option<String> {
        let r = self.ask("Runtime.compileScript", json!({ "expression": condition, "sourceURL": "", "persistScript": false })).ok()?;
        let e = r.get("exceptionDetails")?;
        let said = e.pointer("/exception/description").and_then(Value::as_str).or_else(|| e.get("text").and_then(Value::as_str)).unwrap_or("it could not be read");
        Some(said.lines().next().unwrap_or(said).to_owned())
    }

    fn breakpoints_in(&self, file: &str, spots: &[Spot]) -> Result<Value, String> {
        let old = self.ids.lock().map_err(|_| "busy")?.remove(file).unwrap_or_default();
        for id in old {
            let _ = self.ask("Debugger.removeBreakpoint", json!({ "breakpointId": id }));
        }
        let full = self.dir.join(file);
        let path = full.to_string_lossy().into_owned();
        let address = url::Url::from_file_path(&full).map(String::from).unwrap_or_default();
        let pattern = format!("^(?:{}|{})$", regex::escape(&address), regex::escape(&path));
        let mut ids = vec![];
        let mut set = vec![];
        for spot in spots {
            let line = spot.line;
            let condition = condition_of(spot);
            if let Some(problem) = condition.as_deref().and_then(|c| self.unreadable(c)) {
                set.push(json!({ "line": line, "verified": false, "problem": problem }));
                continue;
            }
            let r = self.ask("Debugger.setBreakpointByUrl", json!({ "lineNumber": line - 1, "urlRegex": pattern, "condition": condition.unwrap_or_default() }))?;
            if let Some(id) = r.get("breakpointId").and_then(Value::as_str) {
                ids.push(id.to_owned());
            }
            let at = r.pointer("/locations/0/lineNumber").and_then(Value::as_i64);
            set.push(json!({ "line": at.map_or(line, |l| l + 1), "verified": at.is_some() }));
        }
        self.ids.lock().map_err(|_| "busy")?.insert(file.to_owned(), ids);
        Ok(Value::Array(set))
    }
}

impl Live for NodeSession {
    fn live(&self) -> bool {
        self.alive.load(Ordering::SeqCst) && !self.ended.load(Ordering::SeqCst)
    }
    fn name(&self) -> String {
        "node".into()
    }
    fn set_breakpoints(&self, file: &str, spots: &[Spot]) -> Result<Value, String> {
        self.breakpoints_in(file, spots)
    }
    fn stop_on_errors(&self, mode: &str) -> Result<(), String> {
        self.ask("Debugger.setPauseOnExceptions", json!({ "state": mode })).map(|_| ())
    }
    fn step(&self, kind: &str) -> Result<(), String> {
        let (method, shown) = match kind {
            "continue" => ("Debugger.resume", None),
            "next" => ("Debugger.stepOver", Some("step")),
            "stepIn" => ("Debugger.stepInto", Some("step")),
            "stepOut" => ("Debugger.stepOut", Some("step")),
            _ => ("Debugger.pause", Some("pause")),
        };
        if let Ok(mut s) = self.stepping.lock() {
            *s = shown;
        }
        match self.ask(method, json!({})) {
            // Let go, the program can run to its end and Node exit before its answer is read: on a busy machine the
            // line Node prints as it waits to be let go was seen first, and the connection closed with the answer
            // unread (CI, 20 December). The program went on, as asked; "ended" says how it finished.
            Err(e) if e == "node has stopped" && method != "Debugger.pause" => Ok(()),
            other => other.map(|_| ()),
        }
    }
    fn frame(&self, frame: i64) -> Result<Value, String> {
        self.scopes(usize::try_from(frame).map_err(|_| "no such frame")?)
    }
    fn variables(&self, reference: i64) -> Result<Value, String> {
        let id = usize::try_from(reference - 1).ok().and_then(|i| self.objects.lock().ok()?.get(i).cloned()).ok_or("That value is gone")?;
        self.properties(&id)
    }
    fn evaluate(&self, expression: &str, frame: Option<i64>) -> Result<Value, String> {
        let call_frame = frame.and_then(|f| usize::try_from(f).ok()).and_then(|f| self.frames.lock().ok()?.get(f)?.get("callFrameId").and_then(Value::as_str).map(str::to_owned));
        let r = match call_frame {
            Some(id) => self.ask("Debugger.evaluateOnCallFrame", json!({ "callFrameId": id, "expression": expression, "silent": true }))?,
            None => self.ask("Runtime.evaluate", json!({ "expression": expression, "silent": true }))?,
        };
        if let Some(e) = r.get("exceptionDetails") {
            let said = e.pointer("/exception/description").and_then(Value::as_str).or_else(|| e.get("text").and_then(Value::as_str)).unwrap_or("That did not evaluate");
            return Err(said.lines().next().unwrap_or(said).to_owned());
        }
        let v = self.variable("", r.get("result").unwrap_or(&Value::Null));
        Ok(json!({ "value": v["value"], "ref": v["ref"] }))
    }
    fn last(&self) -> Value {
        self.last.lock().map(|l| l.clone()).unwrap_or(Value::Null)
    }
    fn kill(&self) {
        // A program attached to runs on, so it must not crash as the connection closes.
        if self.live() && self.child.lock().is_ok_and(|c| c.is_none()) {
            self.let_go_gently();
        } else {
            self.let_go();
        }
        if let Ok(mut child) = self.child.lock()
            && let Some(child) = child.as_mut()
        {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.alive.store(false, Ordering::SeqCst);
        self.end(None);
    }
}

/// Starts `file` under Node's inspector with these breakpoints (`{ path: [spot] }`); answers once it runs.
#[allow(clippy::too_many_arguments)]
pub(crate) fn start(dir: &Path, project: &str, node: &Path, flags: &[String], file: &str, setup: &Setup, breakpoints: &Value, errors: &str, emit: &Emit) -> Result<(Arc<NodeSession>, Value), String> {
    let dir = dir.canonicalize().unwrap_or_else(|_| dir.to_owned());
    let mut cmd = Command::new(node);
    cmd.args(flags).arg("--inspect-brk=127.0.0.1:0").arg(plain(&dir.join(file))).args(&setup.args).current_dir(setup.cwd.as_deref().unwrap_or(&dir)).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped())
        // The console shows plain text, not a terminal's colours.
        .env("NO_COLOR", "1")
        .env("FORCE_COLOR", "0")
        .envs(setup.env.iter().map(|(k, v)| (k, v)));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let mut child = cmd.spawn().map_err(|e| format!("node would not start: {e}"))?;
    let (Some(stdout), Some(stderr)) = (child.stdout.take(), child.stderr.take()) else {
        let _ = child.kill();
        return Err("node could not be started".into());
    };
    let (line_out, lines) = mpsc::channel::<String>();
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if line_out.send(line).is_err() {
                break;
            }
        }
    });
    let mut said = vec![];
    let address = loop {
        match lines.recv_timeout(START_TIMEOUT) {
            Ok(line) => {
                if let Some(at) = line.find("ws://") {
                    break line[at..].trim().to_owned();
                }
                said.push(line);
            }
            Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(said.last().map_or_else(|| "node did not start its inspector".to_owned(), |l| format!("node did not start its inspector: {l}")));
            }
        }
    };
    let socket = match connect(&address) {
        Ok(s) => s,
        Err(e) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(e);
        }
    };
    let (session, reader) = session_on(socket, &dir, project, Some(child), emit)?;
    // The program's own output.
    let (emit_out, project_out) = (Arc::clone(emit), project.to_owned());
    std::thread::spawn(move || {
        let mut stdout = stdout;
        let mut buf = [0u8; 4096];
        while let Ok(n) = stdout.read(&mut buf) {
            if n == 0 {
                break;
            }
            emit_out("mobius:code-debug", json!({ "project": project_out, "kind": "output", "category": "stdout", "text": String::from_utf8_lossy(&buf[..n]) }));
        }
    });
    let s = Arc::clone(&session);
    std::thread::spawn(move || {
        for line in lines {
            if line.trim().starts_with("Waiting for the debugger to disconnect") {
                s.let_go_gently();
            } else if !inspector_says(&line) {
                s.say("output", json!({ "category": "stderr", "text": format!("{line}\n") }));
            }
        }
    });
    listen(&session, reader);
    begin(session, file, breakpoints, errors)
}

/// Debugs the Node program whose inspector listens on `port` of this computer.
pub(crate) fn attach(dir: &Path, project: &str, port: u16, breakpoints: &Value, errors: &str, emit: &Emit) -> Result<(Arc<NodeSession>, Value), String> {
    let dir = dir.canonicalize().unwrap_or_else(|_| dir.to_owned());
    let socket = connect(&inspector_at(port)?)?;
    let (session, reader) = session_on(socket, &dir, project, None, emit)?;
    listen(&session, reader);
    begin(session, &format!("port {port}"), breakpoints, errors)
}

fn session_on(socket: TcpStream, dir: &Path, project: &str, child: Option<Child>, emit: &Emit) -> Result<(Arc<NodeSession>, TcpStream), String> {
    let reader = socket.try_clone().map_err(|e| e.to_string())?;
    let session = Arc::new(NodeSession {
        project: project.to_owned(),
        dir: dir.to_owned(),
        // A program attached to is past its first line, so whatever stops it is shown.
        began: AtomicBool::new(child.is_none()),
        child: Mutex::new(child),
        out: Mutex::new(socket),
        next: AtomicI64::new(1),
        waiting: Arc::default(),
        alive: AtomicBool::new(true),
        ended: AtomicBool::new(false),
        emit: Arc::clone(emit),
        frames: Mutex::default(),
        objects: Mutex::default(),
        last: Mutex::new(Value::Null),
        ids: Mutex::default(),
        stepping: Mutex::new(None),
        scripts: Mutex::default(),
    });
    Ok((session, reader))
}

/// Reads what the inspector sends: answers go to whoever asked, events to the window.
fn listen(session: &Arc<NodeSession>, reader: TcpStream) {
    let s = Arc::clone(session);
    let attached = s.child.lock().is_ok_and(|c| c.is_none());
    std::thread::spawn(move || {
        let mut reader = reader;
        while let Some(text) = read_text(&mut reader) {
            let Ok(message) = serde_json::from_str::<Value>(&text) else { continue };
            if let Some(id) = message.get("id").and_then(Value::as_i64) {
                if let Some(sender) = s.waiting.lock().ok().and_then(|mut w| w.remove(&id)) {
                    let _ = sender.send(message);
                }
                continue;
            }
            let params = message.get("params").cloned().unwrap_or(Value::Null);
            match message.get("method").and_then(Value::as_str).unwrap_or("") {
                "Debugger.paused" => {
                    let first = !s.began.swap(true, Ordering::SeqCst);
                    let hit = params.get("hitBreakpoints").and_then(Value::as_array).is_some_and(|h| !h.is_empty());
                    let s2 = Arc::clone(&s);
                    // Reading what the program holds waits on answers this thread reads, so it is done on another.
                    std::thread::spawn(move || {
                        if first && !hit {
                            let _ = s2.ask("Debugger.resume", json!({}));
                        } else {
                            s2.paused(&params);
                        }
                    });
                }
                "Debugger.scriptParsed" => {
                    if let (Some(id), Some(address)) = (params.get("scriptId").and_then(Value::as_str), params.get("url").and_then(Value::as_str))
                        && !address.is_empty()
                        && !address.starts_with("node:")
                        && let Ok(mut scripts) = s.scripts.lock()
                    {
                        scripts.insert(id.to_owned(), address.to_owned());
                    }
                }
                // A program attached to prints in its own terminal; what it logs is shown here as well.
                "Runtime.consoleAPICalled" if attached => {
                    let words: Vec<String> = params.get("args").and_then(Value::as_array).into_iter().flatten().map(|a| a.get("value").and_then(Value::as_str).map_or_else(|| describe(a), str::to_owned)).collect();
                    let category = if matches!(params.get("type").and_then(Value::as_str), Some("error" | "warning" | "assert")) { "stderr" } else { "stdout" };
                    s.say("output", json!({ "category": category, "text": format!("{}\n", words.join(" ")) }));
                }
                // It ran to its end and waits for the inspector to let go.
                // On another thread, as this one reads the answers.
                "NodeRuntime.waitingForDisconnect" => {
                    let s2 = Arc::clone(&s);
                    std::thread::spawn(move || s2.let_go_gently());
                }
                "Debugger.resumed" => {
                    // Said once the program had stopped: the start's own resume, and steps between stops, are not.
                    let was_stopped = s.last.lock().map(|mut l| !std::mem::take(&mut *l).is_null()).unwrap_or(false);
                    if was_stopped {
                        s.say("continued", json!({}));
                    }
                }
                _ => {}
            }
        }
        s.alive.store(false, Ordering::SeqCst);
        if let Ok(mut waiting) = s.waiting.lock() {
            waiting.clear();
        }
        // Node exits once the inspector lets go; on a busy machine that has taken over 2 s (CI, 8 December) and over
        // 10 s (19 December), so the exit code is waited for up to 30 s here, on this thread of its own.
        let code = s.child.lock().ok().and_then(|mut c| {
            let c = c.as_mut()?;
            for _ in 0..1500 {
                if let Ok(Some(status)) = c.try_wait() {
                    return status.code().map(i64::from);
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            None
        });
        s.end(code);
    });
}

/// Sets the session up and lets the program go; `what` says in the console what is debugged.
fn begin(session: Arc<NodeSession>, what: &str, breakpoints: &Value, errors: &str) -> Result<(Arc<NodeSession>, Value), String> {
    let ready = || -> Result<Value, String> {
        session.ask("Runtime.enable", json!({}))?;
        session.ask("Debugger.enable", json!({}))?;
        if session.child.lock().is_ok_and(|c| c.is_none()) {
            // Older Nodes do not say when they wait; the session then ends when the program does.
            let _ = session.ask("NodeRuntime.notifyWhenWaitingForDisconnect", json!({ "enabled": true }));
        }
        Live::stop_on_errors(&*session, errors)?;
        let mut set = serde_json::Map::new();
        for (path, lines) in breakpoints.as_object().into_iter().flatten() {
            set.insert(path.clone(), session.breakpoints_in(path, &spots(lines))?);
        }
        session.ask("Runtime.runIfWaitingForDebugger", json!({}))?;
        Ok(Value::Object(set))
    };
    match ready() {
        Ok(set) => {
            session.say("started", json!({ "adapter": "node", "file": what }));
            Ok((session, set))
        }
        Err(e) => {
            session.kill();
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    #[test]
    fn a_message_is_framed_masked_and_read_back() {
        for text in ["{}", &"x".repeat(300), &"y".repeat(70_000)] {
            let framed = frame_of(text);
            assert_eq!(framed[0], 0x81);
            // A server's frame is the same without the mask; reading unmasks either.
            assert_eq!(read_text(&mut framed.as_slice()).as_deref(), Some(text));
        }
        assert_eq!(read_text(&mut [0x88u8, 0].as_slice()), None, "a close ends it");
    }

    #[test]
    fn values_read_as_the_editor_shows_them() {
        assert_eq!(describe(&json!({ "type": "string", "value": "hi \"you\"" })), "\"hi \\\"you\\\"\"");
        assert_eq!(describe(&json!({ "type": "number", "value": 5, "description": "5" })), "5");
        assert_eq!(describe(&json!({ "type": "number", "unserializableValue": "NaN", "description": "NaN" })), "NaN");
        assert_eq!(describe(&json!({ "type": "object", "subtype": "null", "value": null })), "null");
        assert_eq!(describe(&json!({ "type": "object", "subtype": "array", "className": "Array", "description": "Array(2)" })), "Array(2)");
        assert_eq!(describe(&json!({ "type": "function", "description": "function add(a, b) {\n  return a + b\n}" })), "ƒ add(a, b)");
        assert_eq!(file_of("node:internal/main"), None);
        assert!(file_of("file:///tmp/a.js").is_some() || cfg!(windows));
        assert!(inspector_says("Debugger listening on ws://127.0.0.1:9229/x") && !inspector_says("total 10"));
    }

    #[test]
    fn conditions_and_log_points_are_one_expression() {
        let spot = |condition: Option<&str>, log: Option<&str>| Spot { line: 1, condition: condition.map(str::to_owned), log: log.map(str::to_owned) };
        assert_eq!(condition_of(&spot(None, None)), None);
        assert_eq!(condition_of(&spot(Some("n > 2"), None)).as_deref(), Some("n > 2"));
        assert_eq!(condition_of(&spot(None, Some("say \"hi\""))).as_deref(), Some(r#"(console.log(["say \"hi\""].join('')), false)"#));
        assert!(condition_of(&spot(Some("n"), Some("n is {n} {"))).unwrap().starts_with("(n\n) && (console.log([\"n is \", (() =>"));
        assert_eq!(closing("{ a: 1 }.a} then"), Some(("{ a: 1 }.a", " then")));
    }

    /// What is heard from a session, and waiting for something in it.
    #[derive(Clone, Default)]
    struct Heard(Arc<Mutex<Vec<Value>>>);
    impl Heard {
        fn emit(&self) -> Emit {
            let kept = Arc::clone(&self.0);
            Arc::new(move |_: &str, v: Value| kept.lock().unwrap().push(v))
        }
        fn wait(&self, kind: &str) -> Value {
            let t = Instant::now();
            loop {
                if let Some(v) = self.0.lock().unwrap().iter().rev().find(|v| v["kind"] == kind).cloned() {
                    return v;
                }
                assert!(t.elapsed() < Duration::from_secs(20), "no {kind} in {:?}", self.0.lock().unwrap());
                std::thread::sleep(Duration::from_millis(20));
            }
        }
        fn printed(&self) -> String {
            self.0.lock().unwrap().iter().filter(|v| v["kind"] == "output").filter_map(|v| v["text"].as_str().map(str::to_owned)).collect()
        }
        fn clear(&self) {
            self.0.lock().unwrap().clear();
        }
    }

    #[test]
    fn a_condition_a_log_point_a_run_setup_and_an_error_nothing_handles() {
        let dir = tempfile::tempdir().unwrap();
        let Some(node) = crate::apps::code::code_lsp::find_program(dir.path(), "node") else { return };
        std::fs::create_dir(dir.path().join("data")).unwrap();
        std::fs::write(dir.path().join("app.js"), "for (let i = 0; i < 5; i++) {\n  const twice = i * 2;\n  globalThis.last = twice;\n}\nconsole.log(process.argv.slice(2).join('|'), process.env.MODE, require('path').basename(process.cwd()));\ntry { throw new Error('handled') } catch {}\nthrow new Error('broken');\n").unwrap();
        let heard = Heard::default();
        let setup = Setup { args: vec!["one".into(), "two words".into()], env: vec![("MODE".into(), "test".into())], cwd: Some(dir.path().join("data")) };
        let spots = json!({ "app.js": [{ "line": 3, "condition": "i === 3" }, { "line": 2, "log": "i is {i}, {nope}" }, { "line": 5, "condition": "i ===" }] });
        let (session, set) = start(dir.path(), "site", &node, &[], "app.js", &setup, &spots, "uncaught", &heard.emit()).unwrap();
        assert!(set["app.js"][2]["problem"].as_str().unwrap().contains("SyntaxError"), "{set}");
        let stopped = heard.wait("stopped");
        assert_eq!((stopped["reason"].as_str(), stopped["frames"][0]["line"].as_i64()), (Some("breakpoint"), Some(3)));
        assert_eq!(session.evaluate("i", Some(0)).unwrap()["value"], "3");
        heard.clear();
        session.step("continue").unwrap();
        let stopped = heard.wait("stopped");
        assert_eq!((stopped["reason"].as_str(), stopped["description"].as_str(), stopped["frames"][0]["line"].as_i64()), (Some("exception"), Some("Error: broken"), Some(7)));
        session.step("continue").unwrap();
        assert_eq!(heard.wait("ended")["exitCode"], 1);
        assert!(heard.printed().contains("i is 4, <ReferenceError"), "{}", heard.printed());
        assert!(heard.printed().contains("one|two words test data"), "{}", heard.printed());
    }

    #[test]
    fn a_running_program_is_attached_to_and_runs_on_when_let_go() {
        let dir = tempfile::tempdir().unwrap();
        let Some(node) = crate::apps::code::code_lsp::find_program(dir.path(), "node") else { return };
        std::fs::write(dir.path().join("server.js"), "let n = 0;\nsetInterval(() => {\n  n += 1;\n  console.log('tick', n);\n}, 50);\n").unwrap();
        let mut child = Command::new(&node).args(["--inspect=127.0.0.1:0", "server.js"]).current_dir(dir.path().canonicalize().unwrap()).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().unwrap();
        let mut said = BufReader::new(child.stderr.take().unwrap());
        let mut line = String::new();
        while !line.contains("ws://") {
            line.clear();
            assert!(said.read_line(&mut line).unwrap() > 0);
        }
        let port = url::Url::parse(line[line.find("ws://").unwrap()..].trim()).unwrap().port().unwrap();
        let heard = Heard::default();
        let (session, _) = attach(dir.path(), "site", port, &json!({ "server.js": [4] }), "none", &heard.emit()).unwrap();
        let stopped = heard.wait("stopped");
        assert_eq!((stopped["frames"][0]["path"].as_str(), stopped["frames"][0]["line"].as_i64()), (Some("server.js"), Some(4)));
        session.set_breakpoints("server.js", &[]).unwrap();
        session.step("continue").unwrap();
        let t = Instant::now();
        while !heard.printed().contains("tick") {
            assert!(t.elapsed() < Duration::from_secs(10));
            std::thread::sleep(Duration::from_millis(20));
        }
        session.kill();
        assert!(heard.wait("ended")["exitCode"].is_null());
        std::thread::sleep(Duration::from_millis(200));
        if let Some(status) = child.try_wait().unwrap() {
            let mut rest = String::new();
            let _ = said.read_to_string(&mut rest);
            panic!("the program ended: {status}: {rest}");
        }
        child.kill().unwrap();
        child.wait().unwrap();
        assert!(attach(dir.path(), "site", port, &Value::Null, "none", &heard.emit()).err().unwrap().contains("--inspect"));
    }

    /// The whole round with this computer's Node, as the CI machines have it.
    #[test]
    fn a_node_program_stops_at_a_breakpoint_and_steps() {
        let dir = tempfile::tempdir().unwrap();
        let Some(node) = crate::apps::code::code_lsp::find_program(dir.path(), "node") else { return };
        std::fs::write(dir.path().join("app.js"), "function add(a, b) {\n  const total = a + b;\n  return total;\n}\nconst items = [1, 2];\nconsole.log('total', add(2, 3));\n").unwrap();
        let heard: Arc<Mutex<Vec<Value>>> = Arc::default();
        let kept = Arc::clone(&heard);
        let emit: Emit = Arc::new(move |_: &str, v: Value| kept.lock().unwrap().push(v));
        let wait_for = |kind: &str| {
            let t = Instant::now();
            loop {
                if let Some(v) = heard.lock().unwrap().iter().rev().find(|v| v["kind"] == kind).cloned() {
                    return v;
                }
                assert!(t.elapsed() < Duration::from_secs(20), "no {kind} in {:?}", heard.lock().unwrap());
                std::thread::sleep(Duration::from_millis(50));
            }
        };
        let (session, set) = start(dir.path(), "site", &node, &[], "app.js", &Setup::default(), &json!({ "app.js": [3] }), "uncaught", &emit).unwrap();
        assert_eq!(set["app.js"][0]["line"], 3);
        let stopped = wait_for("stopped");
        assert_eq!((stopped["reason"].as_str(), stopped["frames"][0]["path"].as_str(), stopped["frames"][0]["line"].as_i64(), stopped["frames"][0]["name"].as_str()), (Some("breakpoint"), Some("app.js"), Some(3), Some("add")));
        let locals = &stopped["scopes"][0]["variables"];
        assert!(locals.as_array().unwrap().iter().any(|v| v["name"] == "total" && v["value"] == "5"), "{stopped}");
        assert_eq!(session.evaluate("total * 2", Some(0)).unwrap()["value"], "10");
        assert!(session.evaluate("nope(", Some(0)).unwrap_err().contains("SyntaxError"));
        // The caller's frame: the top level, where `items` opens to its values.
        let outer = session.frame(1).unwrap();
        let items = outer.as_array().unwrap().iter().flat_map(|s| s["variables"].as_array().cloned().unwrap_or_default()).find(|v| v["name"] == "items").expect("items");
        assert_eq!(items["value"], "Array(2)");
        let inside = session.variables(items["ref"].as_i64().unwrap()).unwrap();
        assert!(inside.as_array().unwrap().iter().any(|v| v["name"] == "1" && v["value"] == "2"), "{inside}");
        heard.lock().unwrap().clear();
        session.step("next").unwrap();
        let stepped = wait_for("stopped");
        assert_eq!(stepped["reason"], "step");
        session.step("continue").unwrap();
        let ended = wait_for("ended");
        assert_eq!(ended["exitCode"], 0);
        assert!(heard.lock().unwrap().iter().any(|v| v["kind"] == "output" && v["text"].as_str().is_some_and(|t| t.contains("total 5"))), "{:?}", heard.lock().unwrap());
        assert!(!session.live());
    }
}
