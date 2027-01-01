//! Lab's engine while it runs: one line of JSON asked, one answered. It holds a model in memory, so it ends by itself once
//! nobody has asked it anything for a while, and is started again by the next question.
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{Arc, Mutex, PoisonError, Weak, mpsc::{Receiver, RecvTimeoutError, channel}},
    time::{Duration, Instant},
};

const PROGRAM: &str = if cfg!(windows) { "mobius-lab.exe" } else { "mobius-lab" };
const STOPPED: &str = "Lab’s engine stopped. Try that again.";
/// Opening a model reads it from disk, which takes longest the first time.
const LONGEST: Duration = Duration::from_secs(180);
const IDLE: Duration = Duration::from_secs(300);

struct Run { child: Child, to: ChildStdin, from: Receiver<String>, folder: PathBuf, about: Value, used: Instant }

impl Drop for Run {
    fn drop(&mut self) { let _ = self.child.kill(); let _ = self.child.wait(); }
}

#[derive(Default)]
pub struct Engine(Arc<Mutex<Option<Run>>>);

impl Engine {
    pub fn end(&self) { self.0.lock().unwrap_or_else(PoisonError::into_inner).take(); }

    /// Asks about the model in `folder`. `about` is answered from when it was opened.
    pub fn ask(&self, folder: &Path, question: &Value) -> Result<Value, String> {
        let mut held = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if held.as_ref().is_none_or(|r| r.folder != folder) {
            held.take();
            *held = Some(Run::start(folder)?);
            end_when_idle(&self.0);
        }
        let run = held.as_mut().ok_or(STOPPED)?;
        run.used = Instant::now();
        if question["ask"] == "about" { return Ok(run.about.clone()) }
        let answer = run.ask(question);
        run.used = Instant::now();
        if answer.is_err() { held.take(); }
        answer
    }
}

impl Run {
    fn start(folder: &Path) -> Result<Run, String> {
        let program = programs().into_iter().find(|p| p.is_file()).ok_or("Lab’s engine is missing. Installing Mobius again may put it right.")?;
        let mut command = Command::new(&program);
        command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        #[cfg(windows)]
        std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0000); // no console window
        let mut child = command.spawn().map_err(|why| format!("Lab’s engine could not be started: {why}"))?;
        let (Some(to), Some(out)) = (child.stdin.take(), child.stdout.take()) else { let _ = child.kill(); return Err(STOPPED.into()) };
        let (tell, from) = channel();
        std::thread::spawn(move || for line in BufReader::new(out).lines().map_while(Result::ok) { if tell.send(line).is_err() { break } });
        let mut run = Run { child, to, from, folder: folder.to_owned(), about: Value::Null, used: Instant::now() };
        let about = run.ask(&json!({ "ask": "open", "folder": folder }))?;
        if about["ok"] != true { return Err(about["message"].as_str().unwrap_or(STOPPED).to_owned()) }
        run.about = about;
        Ok(run)
    }

    fn ask(&mut self, question: &Value) -> Result<Value, String> {
        writeln!(self.to, "{question}").and_then(|()| self.to.flush()).map_err(|_| STOPPED)?;
        match self.from.recv_timeout(LONGEST) {
            Ok(line) => serde_json::from_str(&line).map_err(|_| STOPPED.into()),
            Err(RecvTimeoutError::Timeout) => Err("Lab’s engine took too long, so it was stopped.".into()),
            Err(RecvTimeoutError::Disconnected) => Err(STOPPED.into()),
        }
    }
}

fn end_when_idle(held: &Arc<Mutex<Option<Run>>>) {
    let held: Weak<Mutex<Option<Run>>> = Arc::downgrade(held);
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(20));
        let Some(held) = held.upgrade() else { return };
        let mut run = held.lock().unwrap_or_else(PoisonError::into_inner);
        if run.as_ref().is_none_or(|r| r.used.elapsed() > IDLE) { run.take(); return }
    });
}

/// Where it may be: one a test names, beside Mobius's own programs, or where Cargo puts it.
fn programs() -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = std::env::var_os("MOBIUS_LAB_PROGRAM").map(PathBuf::from).into_iter().collect();
    if let Ok(exe) = std::env::current_exe() {
        out.extend(exe.parent().map(|dir| dir.join(PROGRAM)));
        #[cfg(debug_assertions)]
        out.extend(exe.ancestors().skip(1).find(|dir| dir.file_name().is_some_and(|n| n == "deps" || n == "build")).and_then(Path::parent).map(|dir| dir.join(PROGRAM)));
    }
    out
}
