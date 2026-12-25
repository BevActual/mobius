//! Debugging a Code project's program: a debugger already on this computer, spoken to in the Debug Adapter Protocol
//! over its input and output, as editors do. Python goes through debugpy in the project (or this computer's Python);
//! Rust, C and C++ through lldb-dap or gdb (version 14 or later). The editor sets breakpoints, starts, steps and
//! reads what a stopped program holds; what happens comes back as `mobius:code-debug`. Nothing is downloaded: a
//! language without a debugger says which program would bring it. One session per project.
use std::collections::HashMap;
use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use crate::bridge::Emit;
use crate::apps::code::code_lsp::{find_program, find_programs, read_message, write_message};

/// How long a request waits for its answer.
const ASK_TIMEOUT: Duration = Duration::from_secs(10);
/// How long starting may take, from the debugger starting to the program running.
const START_TIMEOUT: Duration = Duration::from_secs(30);
/// How long a Rust build before debugging may take.
const BUILD_TIMEOUT: Duration = Duration::from_secs(600);
const MAX_FRAMES: u64 = 50;
const MAX_VARIABLES: usize = 500;

/// A debugger for one file's program: the program that speaks the protocol, its arguments, and what it is asked to
/// launch.
#[derive(Debug, Clone, PartialEq)]
pub struct Adapter {
    pub name: String,
    program: PathBuf,
    args: Vec<String>,
    launch: Value,
    /// A Rust project is built before it is debugged.
    build: bool,
}

fn exe(name: &str) -> String {
    if cfg!(windows) { format!("{name}.exe") } else { name.to_owned() }
}

/// The project's own Python (a `.venv` or `venv` in it) or this computer's: one that runs, never the Microsoft Store's
/// shortcut to a Python that is not there.
pub(crate) fn python(dir: &Path) -> Option<PathBuf> {
    let own = [".venv", "venv"].iter().map(|v| if cfg!(windows) { dir.join(v).join("Scripts").join("python.exe") } else { dir.join(v).join("bin").join("python") }).find(|p| p.is_file());
    own.or_else(|| ["python3", "python"].iter().flat_map(|name| find_programs(dir, name)).find(|p| !is_store_alias(p) || answers(p))).or_else(installed_python)
}

/// Whether this is one of Windows' "app execution aliases" (`...\Microsoft\WindowsApps\python.exe`): with Python from the
/// Store it is Python; without, a stand-in that only offers the Store. Both look the same until they are started.
fn is_store_alias(path: &Path) -> bool {
    path.parent().is_some_and(|d| {
        let mut parts = d.components().rev().filter_map(|c| c.as_os_str().to_str());
        parts.next().is_some_and(|p| p.eq_ignore_ascii_case("WindowsApps")) && parts.next().is_some_and(|p| p.eq_ignore_ascii_case("Microsoft"))
    })
}

/// How long a Python may take to start before it is taken for the Store's stand-in.
const ANSWER_TIMEOUT: Duration = Duration::from_secs(5);

/// Whether this Python runs: it is started with nothing to do, and stopped when it takes too long.
fn answers(program: &Path) -> bool {
    let mut cmd = Command::new(program);
    cmd.args(["-c", "pass"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let Ok(mut child) = cmd.spawn() else { return false };
    let until = Instant::now() + ANSWER_TIMEOUT;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return status.success(),
            Ok(None) if Instant::now() < until => std::thread::sleep(Duration::from_millis(15)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return false;
            }
        }
    }
}

/// A Python installed on Windows that the search path does not name: python.org's installer leaves that out unless
/// asked, and a Mobius that was open during an install still has the old path.
fn installed_python() -> Option<PathBuf> {
    if !cfg!(windows) {
        return None;
    }
    let local = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
    let roots = [local.as_ref().map(|l| l.join("Programs").join("Python")), local.as_ref().map(|l| l.join("Python")), std::env::var_os("ProgramFiles").map(PathBuf::from)];
    roots.into_iter().flatten().find_map(|root| newest_python(&root))
}

/// The newest Python in a folder that holds one folder for each (`Python313`, `Python 3.16`, `pythoncore-3.14-64`).
fn newest_python(root: &Path) -> Option<PathBuf> {
    std::fs::read_dir(root)
        .ok()?
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_ascii_lowercase();
            let version = python_version(name.strip_prefix("python")?)?;
            let program = e.path().join(exe("python"));
            program.is_file().then_some((version, program))
        })
        .max()
        .map(|(_, program)| program)
}

/// The version in the end of such a folder's name: `313` and ` 3.13` are 3.13, `core-3.14-64` is 3.14.
fn python_version(name: &str) -> Option<(u32, u32)> {
    let digits = name.trim_start_matches(|c: char| !c.is_ascii_digit());
    let first = digits.split(['-', '_', ' ']).next()?;
    let (major, minor) = first.split_once('.').or_else(|| first.split_at_checked(1))?;
    Some((major.parse().ok()?, minor.parse().ok()?))
}

/// Node's version, from what `node --version` says (`v22.6.0`), as major and minor.
fn node_version(said: &str) -> Option<(u32, u32)> {
    let mut parts = said.trim().trim_start_matches('v').split('.');
    Some((parts.next()?.parse().ok()?, parts.next()?.parse().ok()?))
}

/// The name of a Cargo project's program: the `name` under `[package]`.
fn cargo_name(manifest: &str) -> Option<String> {
    let mut in_package = false;
    for line in manifest.lines().map(str::trim) {
        if line.starts_with('[') {
            in_package = line == "[package]";
        } else if in_package && let Some(value) = line.strip_prefix("name").map(str::trim_start).and_then(|l| l.strip_prefix('=')) {
            return Some(value.trim().trim_matches('"').to_owned());
        }
    }
    None
}

/// The built program a C or C++ file belongs to: one named after the file beside it or at the project's top, or
/// `a.out`.
fn built_program(dir: &Path, file: &str) -> Option<PathBuf> {
    let path = Path::new(file);
    let stem = path.file_stem()?.to_str()?;
    let beside = dir.join(path.parent().unwrap_or(Path::new("")));
    [beside.join(exe(stem)), dir.join(exe(stem)), beside.join("a.out"), dir.join("a.out")].into_iter().find(|p| p.is_file())
}

/// The Python that has debugpy, for a project.
fn debugpy(dir: &Path) -> Result<PathBuf, String> {
    let python = python(dir).ok_or("Debugging Python needs Python on this computer")?;
    let has = Command::new(&python).args(["-c", "import debugpy"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().is_ok_and(|s| s.success());
    if has { Ok(python) } else { Err("Debugging Python needs debugpy: run pip install debugpy in the project's environment".into()) }
}

/// The debugger for built programs: its name, program and arguments.
fn native_debugger(dir: &Path) -> Result<(&'static str, PathBuf, Vec<String>), String> {
    if let Some(p) = find_program(dir, "lldb-dap").or_else(|| find_program(dir, "lldb-vscode")) {
        Ok(("lldb-dap", p, vec![]))
    } else if let Some(p) = find_program(dir, "gdb") {
        Ok(("gdb", p, vec!["--interpreter=dap".to_owned(), "--quiet".to_owned()]))
    } else {
        Err("Debugging this needs lldb-dap or gdb on this computer".into())
    }
}

/// A breakpoint as the editor sends it: a line from 1, or `{ line, condition, log }`. With a condition the program
/// stops only when it holds; with a log it does not stop but prints the text, the `{expressions}` in it worked out.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Spot {
    pub line: i64,
    pub condition: Option<String>,
    pub log: Option<String>,
}

pub(crate) fn spots(list: &Value) -> Vec<Spot> {
    let words = |v: &Value, key: &str| v.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_owned);
    list.as_array()
        .map(|a| a.iter().filter_map(|v| v.as_i64().or_else(|| v.get("line")?.as_i64()).map(|line| Spot { line, condition: words(v, "condition"), log: words(v, "log") })).collect())
        .unwrap_or_default()
}

/// How a program is started: what is typed after its name, what is added to its environment, and the folder it runs in.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Setup {
    pub args: Vec<String>,
    pub env: Vec<(String, String)>,
    pub cwd: Option<PathBuf>,
}

impl Setup {
    /// From `{ args: "a 'b c'", env: { NAME: value }, cwd: "folder in the project" }`.
    pub(crate) fn read(dir: &Path, v: &Value) -> Result<Setup, String> {
        let args = v.get("args").and_then(Value::as_str).map(crate::apps::code::code_tools::words).unwrap_or_default();
        let env: Vec<(String, String)> = v.get("env").and_then(Value::as_object).into_iter().flatten().filter_map(|(k, v)| Some((k.trim().to_owned(), v.as_str()?.to_owned()))).collect();
        if let Some((name, _)) = env.iter().find(|(k, v)| k.is_empty() || k.contains(['=', '\0']) || v.contains('\0')) {
            return Err(format!("\"{name}\" cannot name an environment variable"));
        }
        let cwd = match v.get("cwd").and_then(Value::as_str).map(str::trim).filter(|c| !c.is_empty() && *c != ".") {
            None => None,
            Some(folder) => {
                let full = dir.join(folder);
                let inside = full.canonicalize().ok().zip(dir.canonicalize().ok()).is_some_and(|(f, d)| f.is_dir() && f.starts_with(d));
                if !inside {
                    return Err(format!("There is no folder {folder} in this project to run in"));
                }
                Some(full)
            }
        };
        Ok(Setup { args, env, cwd })
    }

    /// Put into what a debugger is asked to launch; what the person's own launch settings say stays.
    fn into_launch(self, adapter: &str, launch: &mut Value) {
        let Some(launch) = launch.as_object_mut() else { return };
        if !self.args.is_empty() {
            launch.entry("args").or_insert(json!(self.args));
        }
        if !self.env.is_empty() {
            // lldb-dap has always taken a list of NAME=value; the others take names and values.
            let env = if adapter == "lldb-dap" { json!(self.env.iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>()) } else { Value::Object(self.env.into_iter().map(|(k, v)| (k, json!(v))).collect()) };
            launch.entry("env").or_insert(env);
        }
        if let Some(cwd) = self.cwd {
            launch.insert("cwd".into(), json!(cwd));
        }
    }
}

/// When the program stops on an error: `none`, `uncaught` (one nothing handles) or `all`.
pub(crate) fn errors_mode(v: &Value) -> &'static str {
    match v.as_str() {
        Some("none") => "none",
        Some("all") => "all",
        _ => "uncaught",
    }
}

/// The debugger for `file`'s program, or what would bring one, in a sentence.
pub fn adapter_for(dir: &Path, file: &str, own: Option<&crate::apps::code::code_tools::Tool>) -> Result<Adapter, String> {
    // A debugger the person named for this ending comes first (code_tools.rs).
    if let Some(tool) = own {
        let mut words = crate::apps::code::code_tools::words(&tool.command);
        let first = words.remove(0);
        let program = crate::apps::code::code_tools::program_of(dir, &first).ok_or_else(|| format!("{} is not on this computer: {first} was not found", tool.name))?;
        return Ok(Adapter { name: tool.name.clone(), program, args: words, launch: crate::apps::code::code_tools::launch_for(tool, dir, file), build: false });
    }
    let ext = Path::new(file).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "py" => {
            let python = debugpy(dir)?;
            let launch = json!({
                "name": "Mobius", "type": "python", "request": "launch", "program": dir.join(file), "cwd": dir,
                "console": "internalConsole", "redirectOutput": true, "justMyCode": true,
            });
            Ok(Adapter { name: "debugpy".into(), program: python, args: vec!["-m".into(), "debugpy.adapter".into()], launch, build: false })
        }
        "rs" | "c" | "h" | "cc" | "cpp" | "cxx" | "hpp" => {
            let (name, program, args) = native_debugger(dir)?;
            let (target, build) = if ext == "rs" {
                let manifest = std::fs::read_to_string(dir.join("Cargo.toml")).map_err(|_| "Debugging Rust needs a Cargo project".to_owned())?;
                let crate_name = cargo_name(&manifest).ok_or("Cargo.toml names no package")?;
                (dir.join("target").join("debug").join(exe(&crate_name)), true)
            } else {
                let stem = Path::new(file).file_stem().and_then(|s| s.to_str()).unwrap_or("program");
                (built_program(dir, file).ok_or_else(|| format!("Build the program first: Mobius looks for {stem} or a.out beside the file"))?, false)
            };
            Ok(Adapter { name: name.into(), program, args, launch: json!({ "name": "Mobius", "request": "launch", "program": target, "cwd": dir }), build })
        }
        "js" | "mjs" | "cjs" | "ts" | "mts" | "cts" => {
            let node = find_program(dir, "node").ok_or("Debugging JavaScript needs Node.js on this computer")?;
            let mut args = vec![];
            if matches!(ext.as_str(), "ts" | "mts" | "cts") {
                // Node runs TypeScript itself from 22.6 (types are blanked out, so lines stay where they are); before
                // 23.6 it has to be asked to.
                let version = Command::new(&node).arg("--version").stdin(Stdio::null()).stderr(Stdio::null()).output().ok().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
                match node_version(&version) {
                    Some(v) if v >= (23, 6) => {}
                    Some(v) if v >= (22, 6) => args.push("--experimental-strip-types".to_owned()),
                    _ => return Err("Debugging TypeScript needs Node.js 22.6 or later".into()),
                }
            }
            Ok(Adapter { name: "node".into(), program: node, args, launch: Value::Null, build: false })
        }
        "jsx" | "tsx" => Err("A JSX file runs in the page: debug it with the Browser's tools, or debug the script that runs it".into()),
        _ => Err("Debugging works for JavaScript, TypeScript, Python, Rust, C and C++".into()),
    }
}

/// A file the debugger names, as the editor knows it: relative to the project when it is inside, else as it is.
pub(crate) fn project_path(dir: &Path, path: &str) -> String {
    let root = dir.canonicalize().unwrap_or_else(|_| dir.to_owned());
    let full = Path::new(path).canonicalize().unwrap_or_else(|_| PathBuf::from(path));
    full.strip_prefix(&root).map_or_else(|_| path.to_owned(), |p| p.to_string_lossy().replace('\\', "/"))
}

/// A stack's frames, as the editor shows them: lines from 1.
fn frames_of(dir: &Path, body: &Value) -> Value {
    let frames = body.get("stackFrames").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
    Value::Array(
        frames
            .iter()
            .map(|f| {
                let path = f.pointer("/source/path").and_then(Value::as_str).map(|p| project_path(dir, p));
                json!({ "id": f["id"], "name": f["name"], "path": path, "line": f["line"], "column": f["column"] })
            })
            .collect(),
    )
}

/// A list of variables, as the editor shows them: `ref` is above 0 when a variable opens to more.
fn variables_of(body: &Value) -> Value {
    let list = body.get("variables").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
    Value::Array(
        list.iter()
            .take(MAX_VARIABLES)
            .map(|v| json!({ "name": v["name"], "value": v["value"], "type": v.get("type").cloned().unwrap_or(Value::Null), "ref": v.get("variablesReference").and_then(Value::as_i64).unwrap_or(0) }))
            .collect(),
    )
}

type Waiting = Arc<Mutex<HashMap<i64, mpsc::Sender<Value>>>>;

struct Session {
    name: String,
    project: String,
    dir: PathBuf,
    child: Mutex<Child>,
    input: Mutex<ChildStdin>,
    seq: AtomicI64,
    waiting: Waiting,
    alive: AtomicBool,
    /// The thread that stopped last, which stepping moves.
    thread: Mutex<Option<i64>>,
    /// What the program was when it last stopped, for a window that opens the project again.
    last: Mutex<Value>,
    /// What the debugger said it can do.
    can: Mutex<Value>,
    /// The program was running before: letting go of it leaves it running.
    attached: bool,
    ended: AtomicBool,
    emit: Emit,
}

impl Session {
    fn send(&self, command: &str, arguments: Value) -> Result<mpsc::Receiver<Value>, String> {
        if !self.alive.load(Ordering::SeqCst) {
            return Err(format!("{} has stopped", self.name));
        }
        let seq = self.seq.fetch_add(1, Ordering::SeqCst);
        let (sender, answer) = mpsc::channel();
        self.waiting.lock().map_err(|_| "busy")?.insert(seq, sender);
        let mut input = self.input.lock().map_err(|_| "busy")?;
        write_message(&mut *input, &json!({ "seq": seq, "type": "request", "command": command, "arguments": arguments })).map_err(|_| format!("{} has stopped", self.name))?;
        Ok(answer)
    }

    fn wait(&self, answer: &mpsc::Receiver<Value>, timeout: Duration) -> Result<Value, String> {
        let reply = answer.recv_timeout(timeout).map_err(|_| if self.alive.load(Ordering::SeqCst) { format!("{} did not answer in time", self.name) } else { format!("{} has stopped", self.name) })?;
        if reply.get("success").and_then(Value::as_bool) == Some(false) {
            let said = reply.pointer("/body/error/format").or_else(|| reply.get("message")).and_then(Value::as_str).unwrap_or("the debugger could not do that");
            return Err(said.to_owned());
        }
        Ok(reply.get("body").cloned().unwrap_or(Value::Null))
    }

    fn ask(&self, command: &str, arguments: Value) -> Result<Value, String> {
        let answer = self.send(command, arguments)?;
        self.wait(&answer, ASK_TIMEOUT)
    }

    fn say(&self, kind: &str, mut what: Value) {
        what["project"] = json!(self.project);
        what["kind"] = json!(kind);
        (self.emit)("mobius:code-debug", what);
    }

    /// The scopes of a frame, the first that is not costly to read opened to its variables.
    fn frame(&self, frame: i64) -> Result<Value, String> {
        let body = self.ask("scopes", json!({ "frameId": frame }))?;
        let mut scopes = vec![];
        let mut opened = false;
        for s in body.get("scopes").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default() {
            let reference = s.get("variablesReference").and_then(Value::as_i64).unwrap_or(0);
            let mut scope = json!({ "name": s["name"], "ref": reference });
            if !opened && reference > 0 && s.get("expensive").and_then(Value::as_bool) != Some(true) {
                scope["variables"] = variables_of(&self.ask("variables", json!({ "variablesReference": reference }))?);
                opened = true;
            }
            scopes.push(scope);
        }
        Ok(Value::Array(scopes))
    }

    fn able(&self, what: &str) -> bool {
        self.can.lock().is_ok_and(|c| c.get(what).and_then(Value::as_bool) == Some(true))
    }

    /// Says which errors stop the program, in the debugger's own names for them.
    fn stop_on_errors(&self, mode: &str) -> Result<(), String> {
        let known: Vec<String> = self.can.lock().map_err(|_| "busy")?.get("exceptionBreakpointFilters").and_then(Value::as_array).into_iter().flatten().filter_map(|f| f["filter"].as_str().map(str::to_owned)).collect();
        if known.is_empty() {
            return Ok(());
        }
        let wanted: &[&str] = match mode {
            "none" => &[],
            "all" => &["raised", "uncaught", "cpp_throw", "throw", "rust_panic"],
            _ => &["uncaught", "rust_panic"],
        };
        let filters: Vec<&String> = known.iter().filter(|k| wanted.contains(&k.as_str())).collect();
        self.ask("setExceptionBreakpoints", json!({ "filters": filters })).map(|_| ())
    }

    /// What a stopped thread holds: its frames, and the top frame's scopes.
    fn stopped(&self, thread: i64, reason: &str, description: Option<&str>) {
        let frames = self.ask("stackTrace", json!({ "threadId": thread, "startFrame": 0, "levels": MAX_FRAMES })).map(|b| frames_of(&self.dir, &b)).unwrap_or_else(|_| json!([]));
        let scopes = frames.get(0).and_then(|f| f["id"].as_i64()).and_then(|id| self.frame(id).ok()).unwrap_or_else(|| json!([]));
        let what = json!({ "reason": reason, "description": description, "thread": thread, "frames": frames, "scopes": scopes });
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

    fn kill(&self) {
        if self.alive.load(Ordering::SeqCst)
            && let Ok(answer) = self.send("disconnect", json!({ "terminateDebuggee": !self.attached }))
        {
            let _ = answer.recv_timeout(Duration::from_millis(1500));
        }
        if let Ok(mut child) = self.child.lock() {
            let t = Instant::now();
            while t.elapsed() < Duration::from_millis(500) && matches!(child.try_wait(), Ok(None)) {
                std::thread::sleep(Duration::from_millis(20));
            }
            let _ = child.kill();
            let _ = child.wait();
        }
        self.end(None);
    }
}

/// Reads what the debugger sends: answers go to whoever asked, events to the window, and its own requests are turned
/// down (the program's output comes back as output, not in a terminal).
fn listen(session: &Arc<Session>, output: std::process::ChildStdout, initialized: mpsc::Sender<()>) {
    let session = Arc::clone(session);
    std::thread::spawn(move || {
        let mut reader = BufReader::new(output);
        while let Some(message) = read_message(&mut reader) {
            match message.get("type").and_then(Value::as_str) {
                Some("response") => {
                    if let Some(sender) = message.get("request_seq").and_then(Value::as_i64).and_then(|seq| session.waiting.lock().ok()?.remove(&seq)) {
                        let _ = sender.send(message);
                    }
                }
                Some("request") => {
                    let reply = json!({ "seq": session.seq.fetch_add(1, Ordering::SeqCst), "type": "response", "request_seq": message["seq"], "command": message["command"], "success": false, "message": "Mobius does not do that" });
                    if let Ok(mut input) = session.input.lock() {
                        let _ = write_message(&mut *input, &reply);
                    }
                }
                Some("event") => {
                    let body = message.get("body").cloned().unwrap_or(Value::Null);
                    match message.get("event").and_then(Value::as_str).unwrap_or("") {
                        "initialized" => {
                            let _ = initialized.send(());
                        }
                        "stopped" => {
                            let thread = body.get("threadId").and_then(Value::as_i64).or_else(|| *session.thread.lock().ok()?).unwrap_or(1);
                            if let Ok(mut t) = session.thread.lock() {
                                *t = Some(thread);
                            }
                            // Reading the stack waits on answers this thread reads, so it is read on another.
                            let s = Arc::clone(&session);
                            std::thread::spawn(move || {
                                let reason = body.get("reason").and_then(Value::as_str).unwrap_or("pause");
                                // An error's own words are in `text`; its description only says that there was one.
                                let said = body.get("text").filter(|_| reason == "exception").and_then(Value::as_str).filter(|t| !t.is_empty());
                                s.stopped(thread, reason, said.or_else(|| body.get("description").and_then(Value::as_str)));
                            });
                        }
                        "continued" => {
                            if let Ok(mut last) = session.last.lock() {
                                *last = Value::Null;
                            }
                            session.say("continued", json!({}));
                        }
                        "output" => {
                            let category = body.get("category").and_then(Value::as_str).unwrap_or("console");
                            if category != "telemetry"
                                && let Some(text) = body.get("output").and_then(Value::as_str)
                                && !(session.name == "gdb" && gdb_says(text))
                            {
                                session.say("output", json!({ "category": category, "text": text }));
                            }
                        }
                        "breakpoint" => {
                            let b = body.get("breakpoint").cloned().unwrap_or_default();
                            if let (Some(path), Some(line)) = (b.pointer("/source/path").and_then(Value::as_str), b.get("line").and_then(Value::as_i64)) {
                                session.say("breakpoint", json!({ "path": project_path(&session.dir, path), "line": line, "verified": b.get("verified").and_then(Value::as_bool).unwrap_or(false) }));
                            }
                        }
                        "exited" => session.end(body.get("exitCode").and_then(Value::as_i64)),
                        "terminated" => session.end(None),
                        _ => {}
                    }
                }
                _ => {}
            }
        }
        session.alive.store(false, Ordering::SeqCst);
        if let Ok(mut waiting) = session.waiting.lock() {
            waiting.clear();
        }
        session.end(None);
    });
}

/// gdb's own notes about breakpoints, which it prints as the program's output.
fn gdb_says(text: &str) -> bool {
    let t = text.trim();
    t.starts_with("No source file named ") || (t.starts_with("Breakpoint ") && (t.ends_with(" pending.") || t.contains(": file ")))
}

/// Runs `cargo build` in the project, saying what it printed when it fails.
fn build(dir: &Path) -> Result<(), String> {
    let cargo = find_program(dir, "cargo").ok_or("Building needs cargo on this computer")?;
    let mut child = Command::new(cargo).args(["build", "--message-format", "short"]).current_dir(dir).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(|e| format!("cargo would not start: {e}"))?;
    let mut stderr = child.stderr.take().ok_or("no output")?;
    let said = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = stderr.read_to_string(&mut s);
        s
    });
    let t = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if t.elapsed() < BUILD_TIMEOUT => std::thread::sleep(Duration::from_millis(100)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("The build took too long".into());
            }
        }
    };
    if status.success() {
        return Ok(());
    }
    let said = said.join().unwrap_or_default();
    let first = said.lines().find(|l| l.contains("error")).unwrap_or("it stopped with an error");
    Err(format!("The build failed: {}", first.trim().chars().take(300).collect::<String>()))
}

/// A running debugging session, whichever protocol it speaks: the Debug Adapter Protocol here, or Node's inspector
/// (code_debug_node.rs). Lines are from 1; frames and references are the numbers the session handed out.
pub(crate) trait Live: Send + Sync {
    fn live(&self) -> bool;
    fn name(&self) -> String;
    fn set_breakpoints(&self, file: &str, spots: &[Spot]) -> Result<Value, String>;
    /// Which errors stop it: `none`, `uncaught` or `all`.
    fn stop_on_errors(&self, mode: &str) -> Result<(), String>;
    fn step(&self, kind: &str) -> Result<(), String>;
    fn frame(&self, frame: i64) -> Result<Value, String>;
    fn variables(&self, reference: i64) -> Result<Value, String>;
    /// `{ value, ref }`.
    fn evaluate(&self, expression: &str, frame: Option<i64>) -> Result<Value, String>;
    /// Where it last stopped, or null while it runs.
    fn last(&self) -> Value;
    fn kill(&self);
}

impl Live for Session {
    fn live(&self) -> bool {
        self.alive.load(Ordering::SeqCst) && !self.ended.load(Ordering::SeqCst)
    }
    fn name(&self) -> String {
        self.name.clone()
    }
    fn set_breakpoints(&self, file: &str, spots: &[Spot]) -> Result<Value, String> {
        set_breakpoints(self, file, spots)
    }
    fn stop_on_errors(&self, mode: &str) -> Result<(), String> {
        Session::stop_on_errors(self, mode)
    }
    fn step(&self, kind: &str) -> Result<(), String> {
        let thread = self.thread.lock().ok().and_then(|t| *t).unwrap_or(1);
        // The answer is not waited for long: what follows comes back as events.
        self.send(kind, json!({ "threadId": thread })).and_then(|a| self.wait(&a, Duration::from_secs(5))).map(|_| ())
    }
    fn frame(&self, frame: i64) -> Result<Value, String> {
        Session::frame(self, frame)
    }
    fn variables(&self, reference: i64) -> Result<Value, String> {
        self.ask("variables", json!({ "variablesReference": reference })).map(|b| variables_of(&b))
    }
    fn evaluate(&self, expression: &str, frame: Option<i64>) -> Result<Value, String> {
        // "watch", not "repl": gdb and lldb take what is typed in a repl as their own commands, not the program's code.
        let mut args = json!({ "expression": expression, "context": "watch" });
        if let Some(f) = frame {
            args["frameId"] = json!(f);
        }
        let body = self.ask("evaluate", args)?;
        Ok(json!({ "value": body.get("result").cloned().unwrap_or(Value::Null), "ref": body.get("variablesReference").and_then(Value::as_i64).unwrap_or(0) }))
    }
    fn last(&self) -> Value {
        self.last.lock().map(|l| l.clone()).unwrap_or(Value::Null)
    }
    fn kill(&self) {
        Session::kill(self);
    }
}

/// Every project's debugging session.
pub struct Debugger {
    sessions: Mutex<HashMap<String, Arc<dyn Live>>>,
    emit: Emit,
    /// The person's own debuggers, by file ending.
    tools: Arc<crate::apps::code::code_tools::Tools>,
}

pub(crate) fn failed(message: impl Into<String>) -> Value {
    json!({ "ok": false, "message": message.into() })
}

impl Debugger {
    pub fn new(emit: Emit, tools: Arc<crate::apps::code::code_tools::Tools>) -> Debugger {
        Debugger { sessions: Mutex::default(), emit, tools }
    }

    fn session(&self, project: &str) -> Result<Arc<dyn Live>, Value> {
        self.sessions.lock().ok().and_then(|s| s.get(project).cloned()).filter(|s| s.live()).ok_or_else(|| failed("Nothing is being debugged"))
    }

    /// Starts debugging `file`'s program with these breakpoints (`{ path: [spot, …] }`, see `spots`), stopping any
    /// session the project had. `how` is its run setup (see `Setup::read`) and, in `errors`, which errors stop it.
    /// Answers once the program runs, with each file's breakpoints as the debugger took them.
    pub fn start(&self, dir: &Path, project: &str, file: &str, breakpoints: &Value, how: &Value) -> Value {
        self.stop(project);
        let setup = match Setup::read(dir, how) {
            Ok(s) => s,
            Err(message) => return failed(message),
        };
        let errors = errors_mode(&how["errors"]);
        let own = self.tools.for_file("debugger", file);
        let mut adapter = match adapter_for(dir, file, own.as_ref()) {
            Ok(a) => a,
            Err(message) => return json!({ "ok": false, "message": message, "missing": true }),
        };
        // Node's own is the one with nothing to launch; a debugger the person added may be called node as well.
        if adapter.launch.is_null() {
            return self.keep_node(project, crate::apps::code::code_debug_node::start(dir, project, &adapter.program, &adapter.args, file, &setup, breakpoints, errors, &self.emit));
        }
        setup.into_launch(&adapter.name, &mut adapter.launch);
        self.run(dir, project, file, &adapter, breakpoints, errors)
    }

    /// Debugs a program that is running already: Node or Python by the port its debugger listens on, a built program by
    /// its process id. Only on this computer. Stopping lets go of it and leaves it running.
    pub fn attach(&self, dir: &Path, project: &str, kind: &str, number: u64, breakpoints: &Value, errors: &Value) -> Value {
        self.stop(project);
        let errors = errors_mode(errors);
        let port = u16::try_from(number).ok().filter(|p| *p > 0);
        let adapter = match (kind, port) {
            ("node", Some(port)) => return self.keep_node(project, crate::apps::code::code_debug_node::attach(dir, project, port, breakpoints, errors, &self.emit)),
            ("python", Some(port)) => debugpy(dir).map(|program| Adapter {
                name: "debugpy".into(),
                program,
                args: vec!["-m".into(), "debugpy.adapter".into()],
                launch: json!({ "name": "Mobius", "type": "python", "request": "attach", "connect": { "host": "127.0.0.1", "port": port }, "redirectOutput": true, "justMyCode": true }),
                build: false,
            }),
            ("node" | "python", None) => return failed("A port is a number from 1 to 65535"),
            ("program", _) if number > 0 && u32::try_from(number).is_ok() => native_debugger(dir).map(|(name, program, args)| Adapter { name: name.into(), program, args, launch: json!({ "name": "Mobius", "request": "attach", "pid": number }), build: false }),
            _ => return failed("Which program?"),
        };
        match adapter {
            Ok(adapter) => self.run(dir, project, &format!("{} {number}", if kind == "program" { "process" } else { "port" }), &adapter, breakpoints, errors),
            Err(message) => json!({ "ok": false, "message": message, "missing": true }),
        }
    }

    fn keep_node(&self, project: &str, started: Result<(Arc<crate::apps::code::code_debug_node::NodeSession>, Value), String>) -> Value {
        match started {
            Ok((session, set)) => {
                if let Ok(mut sessions) = self.sessions.lock() {
                    sessions.insert(project.to_owned(), session as Arc<dyn Live>);
                }
                json!({ "ok": true, "adapter": "node", "breakpoints": set })
            }
            Err(message) => failed(message),
        }
    }

    /// Runs a debugger and has it launch or attach to its program.
    fn run(&self, dir: &Path, project: &str, file: &str, adapter: &Adapter, breakpoints: &Value, errors: &str) -> Value {
        if adapter.build {
            (self.emit)("mobius:code-debug", json!({ "project": project, "kind": "output", "category": "console", "text": "Building with cargo…\n" }));
            if let Err(message) = build(dir) {
                return failed(message);
            }
        }
        let mut cmd = Command::new(&adapter.program);
        cmd.args(&adapter.args).current_dir(dir).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => return failed(format!("{} would not start: {e}", adapter.name)),
        };
        let (Some(input), Some(output)) = (child.stdin.take(), child.stdout.take()) else {
            let _ = child.kill();
            return failed(format!("{} could not be started", adapter.name));
        };
        let session = Arc::new(Session {
            name: adapter.name.clone(),
            project: project.to_owned(),
            dir: dir.to_owned(),
            child: Mutex::new(child),
            input: Mutex::new(input),
            seq: AtomicI64::new(1),
            waiting: Arc::default(),
            alive: AtomicBool::new(true),
            thread: Mutex::new(None),
            last: Mutex::new(Value::Null),
            can: Mutex::new(Value::Null),
            attached: adapter.launch["request"] == "attach",
            ended: AtomicBool::new(false),
            emit: Arc::clone(&self.emit),
        });
        let (initialized, heard) = mpsc::channel();
        listen(&session, output, initialized);
        match self.begin(&session, adapter, breakpoints, errors, &heard) {
            Ok(set) => {
                if let Ok(mut sessions) = self.sessions.lock() {
                    sessions.insert(project.to_owned(), Arc::clone(&session) as Arc<dyn Live>);
                }
                session.say("started", json!({ "adapter": adapter.name, "file": file }));
                json!({ "ok": true, "adapter": adapter.name, "breakpoints": set })
            }
            Err(message) => {
                session.ended.store(true, Ordering::SeqCst);
                Session::kill(&session);
                failed(message)
            }
        }
    }

    /// The protocol's start: initialize, launch, breakpoints once the debugger is ready for them, then go. A launch is
    /// answered only after the go by some debuggers, so it is waited for last.
    fn begin(&self, session: &Session, adapter: &Adapter, breakpoints: &Value, errors: &str, heard: &mpsc::Receiver<()>) -> Result<Value, String> {
        let init = json!({ "clientID": "mobius", "clientName": "Mobius", "adapterID": adapter.name, "linesStartAt1": true, "columnsStartAt1": true, "pathFormat": "path", "supportsVariableType": true, "supportsRunInTerminalRequest": false });
        let answer = session.send("initialize", init)?;
        let can = session.wait(&answer, START_TIMEOUT)?;
        if let Ok(mut kept) = session.can.lock() {
            *kept = can;
        }
        let start = if session.attached { "attach" } else { "launch" };
        let failure = |reply: &Value| reply.pointer("/body/error/format").or_else(|| reply.get("message")).and_then(Value::as_str).unwrap_or("the program could not be launched").to_owned();
        let configure = || -> Result<Value, String> {
            let mut set = serde_json::Map::new();
            for (path, lines) in breakpoints.as_object().into_iter().flatten() {
                set.insert(path.clone(), set_breakpoints(session, path, &spots(lines))?);
            }
            session.stop_on_errors(errors)?;
            session.ask("configurationDone", json!({}))?;
            Ok(Value::Object(set))
        };
        // gdb is ready for breakpoints at once and runs the program on launch, so they go first; debugpy and lldb-dap
        // get ready only once asked to launch, and some answer the launch only after the go.
        if heard.recv_timeout(Duration::from_millis(700)).is_ok() {
            let set = configure()?;
            let launch = session.send(start, adapter.launch.clone())?;
            let reply = launch.recv_timeout(START_TIMEOUT).map_err(|_| format!("{} did not launch the program", adapter.name))?;
            return if reply.get("success").and_then(Value::as_bool) == Some(false) { Err(failure(&reply)) } else { Ok(set) };
        }
        let launch = session.send(start, adapter.launch.clone())?;
        let t = Instant::now();
        // The launch's own failure (no such program) can come before the debugger says it is ready.
        loop {
            if heard.recv_timeout(Duration::from_millis(50)).is_ok() {
                break;
            }
            if let Ok(reply) = launch.try_recv() {
                if reply.get("success").and_then(Value::as_bool) == Some(false) {
                    return Err(failure(&reply));
                }
                if heard.recv_timeout(START_TIMEOUT).is_err() {
                    return Err(format!("{} did not get ready", adapter.name));
                }
                break;
            }
            if t.elapsed() > START_TIMEOUT {
                return Err(format!("{} did not get ready", adapter.name));
            }
        }
        let set = configure()?;
        // A launch that already answered left nothing to wait for.
        match launch.recv_timeout(START_TIMEOUT) {
            Ok(reply) if reply.get("success").and_then(Value::as_bool) == Some(false) => Err(failure(&reply)),
            _ => Ok(set),
        }
    }

    /// Changes which errors stop a running session's program.
    pub fn errors(&self, project: &str, mode: &Value) -> Value {
        match self.session(project).map(|s| s.stop_on_errors(errors_mode(mode))) {
            Ok(Err(message)) => failed(message),
            _ => json!({ "ok": true }),
        }
    }

    /// Sets a file's breakpoints (lines from 1) in a running session; answers each line as the debugger took it.
    pub fn breakpoints(&self, project: &str, file: &str, lines: &Value) -> Value {
        match self.session(project) {
            Ok(s) => match s.set_breakpoints(file, &spots(lines)) {
                Ok(set) => json!({ "ok": true, "breakpoints": set }),
                Err(message) => failed(message),
            },
            // Without a session the editor keeps them until the next start.
            Err(_) => json!({ "ok": true, "breakpoints": null }),
        }
    }

    /// Continue, step over (`next`), step into (`stepIn`), step out (`stepOut`) or pause.
    pub fn step(&self, project: &str, kind: &str) -> Value {
        if !matches!(kind, "continue" | "next" | "stepIn" | "stepOut" | "pause") {
            return failed("no such step");
        }
        match self.session(project).and_then(|s| s.step(kind).map_err(failed)) {
            Ok(()) => json!({ "ok": true }),
            Err(v) => v,
        }
    }

    /// The scopes of another frame of the stopped program.
    pub fn frame(&self, project: &str, frame: i64) -> Value {
        match self.session(project).and_then(|s| s.frame(frame).map_err(failed)) {
            Ok(scopes) => json!({ "ok": true, "scopes": scopes }),
            Err(v) => v,
        }
    }

    /// What a variable that opens to more holds.
    pub fn variables(&self, project: &str, reference: i64) -> Value {
        match self.session(project).and_then(|s| s.variables(reference).map_err(failed)) {
            Ok(variables) => json!({ "ok": true, "variables": variables }),
            Err(v) => v,
        }
    }

    /// The value of an expression in a frame of the stopped program, as the Debug console asks.
    pub fn evaluate(&self, project: &str, expression: &str, frame: Option<i64>) -> Value {
        match self.session(project).and_then(|s| s.evaluate(expression, frame).map_err(failed)) {
            Ok(mut answer) => {
                answer["ok"] = json!(true);
                answer
            }
            Err(v) => v,
        }
    }

    /// Whether the project is being debugged, and where it stopped if it did.
    pub fn state(&self, project: &str) -> Value {
        match self.session(project) {
            Ok(s) => json!({ "running": true, "adapter": s.name(), "stopped": s.last() }),
            Err(_) => json!({ "running": false }),
        }
    }

    pub fn stop(&self, project: &str) -> Value {
        let session = self.sessions.lock().ok().and_then(|mut s| s.remove(project));
        if let Some(s) = session {
            s.kill();
        }
        json!({ "ok": true })
    }

    pub fn stop_all(&self) {
        let all: Vec<Arc<dyn Live>> = self.sessions.lock().map(|mut s| s.drain().map(|(_, v)| v).collect()).unwrap_or_default();
        for s in all {
            s.kill();
        }
    }
}

impl Drop for Debugger {
    fn drop(&mut self) {
        self.stop_all();
    }
}

/// Sets a file's breakpoints. One asking for what this debugger cannot do is left out, with a `problem` saying so: set
/// plain, it would stop where the person asked it not to.
fn set_breakpoints(session: &Session, file: &str, spots: &[Spot]) -> Result<Value, String> {
    let problem = |s: &Spot| {
        if s.log.is_some() && !session.able("supportsLogPoints") {
            Some(format!("{} cannot print a message without stopping", session.name))
        } else if s.condition.is_some() && !session.able("supportsConditionalBreakpoints") {
            Some(format!("{} cannot stop on a condition", session.name))
        } else {
            None
        }
    };
    let asked: Vec<Value> = spots
        .iter()
        .filter(|s| problem(s).is_none())
        .map(|s| {
            let mut b = json!({ "line": s.line });
            if let Some(c) = &s.condition {
                b["condition"] = json!(c);
            }
            if let Some(l) = &s.log {
                b["logMessage"] = json!(l);
            }
            b
        })
        .collect();
    let body = session.ask("setBreakpoints", json!({ "source": { "path": session.dir.join(file) }, "breakpoints": asked }))?;
    let mut set = body.get("breakpoints").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default().iter();
    Ok(Value::Array(
        spots
            .iter()
            .map(|s| {
                if let Some(p) = problem(s) {
                    return json!({ "line": s.line, "verified": false, "problem": p });
                }
                let b = set.next();
                json!({ "line": b.and_then(|b| b.get("line")).and_then(Value::as_i64).unwrap_or(s.line), "verified": b.and_then(|b| b.get("verified")).and_then(Value::as_bool).unwrap_or(false) })
            })
            .collect(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_stores_stand_in_is_not_python() {
        let dir = tempfile::tempdir().unwrap();
        let aliases = dir.path().join("Microsoft").join("WindowsApps");
        std::fs::create_dir_all(&aliases).unwrap();
        assert!(is_store_alias(&aliases.join("python.exe")));
        assert!(!is_store_alias(&dir.path().join("Python313").join("python.exe")));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            // As Windows' does: it says where to get Python, and ends with a code of its own.
            for (name, does, runs) in [("none", "exit 49", false), ("real", "exit 0", true)] {
                let program = aliases.join(name);
                std::fs::write(&program, format!("#!/bin/sh\n{does}\n")).unwrap();
                std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
                assert_eq!(answers(&program), runs, "{name}");
            }
        }
        assert!(!answers(&aliases.join("nothing")));
    }

    #[test]
    fn the_newest_installed_python_is_found() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["Python39", "Python313", "Python 3.12", "pythoncore-3.14-64", "Python315", "Launcher"] {
            std::fs::create_dir_all(dir.path().join(name)).unwrap();
            // 3.15 was taken off again and left its folder.
            if name != "Python315" { std::fs::write(dir.path().join(name).join(exe("python")), "").unwrap(); }
        }
        assert_eq!(newest_python(dir.path()), Some(dir.path().join("pythoncore-3.14-64").join(exe("python"))));
        assert_eq!(newest_python(&dir.path().join("none")), None);
        assert_eq!(python_version("313-32"), Some((3, 13)));
        assert_eq!(python_version(" 3.12"), Some((3, 12)));
        assert_eq!(python_version("launcher"), None);
    }

    #[test]
    fn gdbs_notes_are_not_the_programs_output() {
        assert!(gdb_says("No source file named /p/main.c.\n"));
        assert!(gdb_says("Breakpoint 1 (-source /p/main.c -line 4) pending.\n"));
        assert!(gdb_says("Breakpoint 1 at 0x55555555515c: file main.c, line 4.\n"));
        assert!(!gdb_says("total 10\n"));
    }

    #[test]
    fn cargo_names_its_package() {
        assert_eq!(cargo_name("[workspace]\nname = \"no\"\n[package]\nversion = \"1\"\nname = \"site-tool\"\n"), Some("site-tool".into()));
        assert_eq!(cargo_name("[dependencies]\nname = \"x\"\n"), None);
    }

    #[test]
    fn languages_without_a_debugger_say_so() {
        let dir = tempfile::tempdir().unwrap();
        assert!(adapter_for(dir.path(), "notes.md", None).unwrap_err().contains("Python"));
        assert!(adapter_for(dir.path(), "src/App.tsx", None).unwrap_err().contains("Browser"));
        assert_eq!((node_version("v22.6.0\n"), node_version("v23.11.1"), node_version("nope")), (Some((22, 6)), Some((23, 11)), None));
        if find_program(dir.path(), "gdb").is_some() || find_program(dir.path(), "lldb-dap").is_some() {
            assert!(adapter_for(dir.path(), "main.c", None).unwrap_err().contains("Build the program first"));
            assert!(adapter_for(dir.path(), "src/main.rs", None).unwrap_err().contains("Cargo"));
        }
    }

    #[test]
    fn breakpoints_and_run_setups_are_read_as_the_editor_sends_them() {
        let read = spots(&json!([3, { "line": 5, "condition": " n > 2 ", "log": "" }, { "line": 7, "log": "n is {n}" }, { "condition": "x" }]));
        assert_eq!(read, [Spot { line: 3, ..Spot::default() }, Spot { line: 5, condition: Some("n > 2".into()), log: None }, Spot { line: 7, condition: None, log: Some("n is {n}".into()) }]);
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("data")).unwrap();
        let how = json!({ "args": "--name 'Ada L' -v", "env": { "MODE": "test" }, "cwd": "data" });
        let setup = Setup::read(dir.path(), &how).unwrap();
        assert_eq!(setup.args, ["--name", "Ada L", "-v"]);
        let mut launch = json!({ "program": "p", "cwd": dir.path() });
        setup.clone().into_launch("gdb", &mut launch);
        assert_eq!((&launch["args"], &launch["env"], &launch["cwd"]), (&json!(["--name", "Ada L", "-v"]), &json!({ "MODE": "test" }), &json!(dir.path().join("data"))));
        let mut own = json!({ "args": ["mine"] });
        setup.into_launch("lldb-dap", &mut own);
        assert_eq!((&own["args"], &own["env"]), (&json!(["mine"]), &json!(["MODE=test"])));
        assert_eq!(Setup::read(dir.path(), &Value::Null).unwrap(), Setup::default());
        for bad in [json!({ "cwd": ".." }), json!({ "cwd": "nowhere" }), json!({ "env": { "A=B": "1" } })] {
            assert!(Setup::read(dir.path(), &bad).is_err(), "{bad}");
        }
        assert_eq!((errors_mode(&Value::Null), errors_mode(&json!("all")), errors_mode(&json!("none"))), ("uncaught", "all", "none"));
    }

    #[test]
    fn frames_and_variables_read_as_the_editor_shows_them() {
        let dir = tempfile::tempdir().unwrap();
        let inside = dir.path().join("app.py").to_string_lossy().into_owned();
        std::fs::write(&inside, "").unwrap();
        let frames = frames_of(dir.path(), &json!({ "stackFrames": [{ "id": 3, "name": "main", "line": 4, "column": 1, "source": { "path": inside } }, { "id": 4, "name": "<module>", "line": 9, "column": 1 }] }));
        assert_eq!(frames[0], json!({ "id": 3, "name": "main", "path": "app.py", "line": 4, "column": 1 }));
        assert_eq!(frames[1]["path"], Value::Null);
        let vars = variables_of(&json!({ "variables": [{ "name": "total", "value": "12", "type": "int", "variablesReference": 0 }, { "name": "items", "value": "[1, 2]", "variablesReference": 7 }] }));
        assert_eq!(vars, json!([{ "name": "total", "value": "12", "type": "int", "ref": 0 }, { "name": "items", "value": "[1, 2]", "type": null, "ref": 7 }]));
    }

    /// The whole round with debugpy, when this computer has it (set MOBIUS_TEST_PYTHON to a Python that does).
    #[test]
    fn a_python_program_stops_at_a_breakpoint_and_steps() {
        let dir = tempfile::tempdir().unwrap();
        let Some(python) = std::env::var_os("MOBIUS_TEST_PYTHON").map(PathBuf::from) else { return };
        std::fs::create_dir_all(dir.path().join(".venv/bin")).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let stand_in = dir.path().join(".venv/bin/python");
            std::fs::write(&stand_in, format!("#!/bin/sh\nexec '{}' \"$@\"\n", python.display())).unwrap();
            std::fs::set_permissions(&stand_in, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        std::fs::write(dir.path().join("app.py"), "def add(a, b):\n    total = a + b\n    return total\n\nprint(add(2, 3))\n").unwrap();
        let heard: Arc<Mutex<Vec<Value>>> = Arc::default();
        let kept = Arc::clone(&heard);
        let debugger = Debugger::new(Arc::new(move |_: &str, v: Value| kept.lock().unwrap().push(v)), Arc::new(crate::apps::code::code_tools::Tools::new("/no-such-folder/code-tools.json")));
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
        let started = debugger.start(dir.path(), "site", "app.py", &json!({ "app.py": [3] }), &Value::Null);
        assert_eq!(started["ok"], true, "{started}");
        assert_eq!(started["breakpoints"]["app.py"][0]["verified"], true);
        let stopped = wait_for("stopped");
        assert_eq!((stopped["frames"][0]["path"].as_str(), stopped["frames"][0]["line"].as_i64()), (Some("app.py"), Some(3)));
        let locals = &stopped["scopes"][0]["variables"];
        assert!(locals.as_array().unwrap().iter().any(|v| v["name"] == "total" && v["value"] == "5"), "{locals}");
        let frame = stopped["frames"][0]["id"].as_i64();
        assert_eq!(debugger.evaluate("site", "total * 2", frame)["value"], "10");
        heard.lock().unwrap().clear();
        assert_eq!(debugger.step("site", "continue")["ok"], true);
        wait_for("ended");
        assert!(heard.lock().unwrap().iter().any(|v| v["kind"] == "output" && v["text"].as_str().is_some_and(|t| t.contains('5'))));
        assert_eq!(debugger.state("site")["running"], false);
    }

    /// The same with gdb and a C program, when this computer has gdb and a C compiler.
    #[cfg(unix)]
    #[test]
    fn a_c_program_stops_under_gdb() {
        let dir = tempfile::tempdir().unwrap();
        if find_program(dir.path(), "gdb").is_none() || find_program(dir.path(), "lldb-dap").is_some() {
            return;
        }
        std::fs::write(dir.path().join("main.c"), "#include <stdio.h>\nint main(void) {\n    int total = 2 + 3;\n    printf(\"%d\\n\", total);\n    return 0;\n}\n").unwrap();
        let Ok(built) = Command::new("cc").args(["-g", "-O0", "-o", "main", "main.c"]).current_dir(dir.path()).status() else { return };
        assert!(built.success());
        let heard: Arc<Mutex<Vec<Value>>> = Arc::default();
        let kept = Arc::clone(&heard);
        let debugger = Debugger::new(Arc::new(move |_: &str, v: Value| kept.lock().unwrap().push(v)), Arc::new(crate::apps::code::code_tools::Tools::new("/no-such-folder/code-tools.json")));
        let started = debugger.start(dir.path(), "tool", "main.c", &json!({ "main.c": [4] }), &Value::Null);
        if started["message"].as_str().is_some_and(|m| m.contains("not answer") || m.contains("stopped")) {
            return; // a gdb older than 14, without the protocol
        }
        assert_eq!(started["ok"], true, "{started}");
        let t = Instant::now();
        let stopped = loop {
            if let Some(v) = heard.lock().unwrap().iter().find(|v| v["kind"] == "stopped").cloned() {
                break v;
            }
            assert!(t.elapsed() < Duration::from_secs(20), "{:?}", heard.lock().unwrap());
            std::thread::sleep(Duration::from_millis(50));
        };
        assert_eq!((stopped["frames"][0]["path"].as_str(), stopped["frames"][0]["line"].as_i64()), (Some("main.c"), Some(4)));
        let all: Vec<Value> = stopped["scopes"].as_array().unwrap().iter().flat_map(|s| s["variables"].as_array().cloned().unwrap_or_default()).collect();
        assert!(all.iter().any(|v| v["name"] == "total" && v["value"] == "5"), "{stopped}");
        debugger.stop("tool");
        assert_eq!(debugger.state("tool")["running"], false);
    }
}
