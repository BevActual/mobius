//! The engine's side of plug-ins (docs/design/plugins.md). Each plug-in runs in `mobius-plugins`, a program of its
//! own, so a crash ends one device and never the song. This crate starts that program, shares an audio block with it
//! ([`block`]), talks to it over a line of JSON on its standard input and output, and scans plug-in files, each in a
//! short-lived process of its own.

pub mod block;
mod scan;

pub use block::{Event, Expressing, Transport, CHANNELS, MAX_EVENTS};
pub use scan::{bundles_in, is_vst3, scan_all, scan_file, standard_folders, Found, Scanned};

use base64::Engine as _;
use block::Block;
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// How long the program has to load a plug-in and say hello.
const HELLO_WAIT: Duration = Duration::from_secs(20);
/// How long a save or load on the control line may take.
const REPLY_WAIT: Duration = Duration::from_secs(10);

/// One of the plug-in's parameters, as it describes it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Param {
    pub id: u32,
    pub name: String,
    #[serde(default)]
    pub module: String,
    pub min: f64,
    pub max: f64,
    pub default: f64,
    pub value: f64,
    #[serde(default)]
    pub stepped: bool,
    #[serde(default)]
    pub automatable: bool,
}

/// What the program says once the plug-in is loaded and processing.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Hello {
    pub name: String,
    pub params: Vec<Param>,
    /// The plug-in's own delay in frames, for delay compensation.
    pub latency: u32,
}

/// A line the program writes: the hello, or the answer to a command.
#[derive(Debug, Serialize, Deserialize)]
pub struct Reply {
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hello: Option<Hello>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub state: Option<String>,
}

/// A command on the control line.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "cmd", rename_all = "lowercase")]
pub enum Control {
    Save,
    Load { state: String },
    /// Opens the plug-in's own window titled `title`, or brings it to the front.
    Show { title: String },
    /// Closes the plug-in's own window.
    Hide,
    Quit,
}

/// A line the program writes on its own, not as an answer: what happened in the plug-in's own window.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "event", rename_all = "lowercase")]
pub enum Note {
    /// A parameter was changed in the plug-in's window.
    Param { id: u32, value: f64 },
    /// The plug-in's state changed in a way its parameters don't show, so the song should save it again.
    Dirty,
    /// The plug-in's window was closed.
    Closed,
}

/// Who hears a plug-in's [`Note`]s.
type Listener = Arc<std::sync::Mutex<Option<Box<dyn FnMut(Note) + Send>>>>;

/// How one block went.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    Done,
    /// The block did not come back in time: silence (or the dry signal) went out instead.
    Late,
    /// The program has ended, most likely because the plug-in crashed. The device shows "Stopped working".
    Stopped,
}

/// The audio thread's half: the block, and whether the program is still running.
pub struct Audio {
    block: Block,
    seq: u32,
    alive: Arc<AtomicBool>,
    late: Arc<AtomicU32>,
    /// The longest the audio thread waits for a block to come back.
    pub wait: Duration,
    rate: f64,
    /// Where the song is, sent with the next block.
    transport: Option<Transport>,
    /// Removed when the last of the two halves goes (Windows can't remove a file that is still mapped).
    path: PathBuf,
}

impl Drop for Audio {
    fn drop(&mut self) {
        if !self.alive.load(Ordering::Acquire) {
            let _ = std::fs::remove_file(&self.path);
        }
    }
}

impl Audio {
    pub fn max_frames(&self) -> usize {
        self.block.max_frames()
    }

    /// Where the song is at the next block's first sample, or none when there is no song clock (a keyboard played
    /// with nothing playing still has one: stopped, at the beat it rests on).
    pub fn set_transport(&mut self, transport: Option<Transport>) {
        self.transport = transport;
    }

    /// Sends one block through the plug-in and waits a bounded time for it. Events must be sorted by time. On a late
    /// or missing block the output is the input when `dry` (an effect), or silence (an instrument), so the audio
    /// thread never blocks for longer than `wait`.
    pub fn process(&mut self, input: [&[f32]; CHANNELS], output: [&mut [f32]; CHANNELS], events: &[Event], dry: bool) -> Outcome {
        let frames = output.iter().map(|o| o.len()).min().unwrap_or(0).min(self.block.max_frames());
        let fallback = |output: [&mut [f32]; CHANNELS]| {
            for (out, inp) in output.into_iter().zip(input) {
                let n = out.len().min(frames);
                if dry {
                    let m = n.min(inp.len());
                    out[..m].copy_from_slice(&inp[..m]);
                    out[m..].fill(0.0);
                } else {
                    out.fill(0.0);
                }
            }
        };
        if !self.alive.load(Ordering::Acquire) {
            fallback(output);
            return Outcome::Stopped;
        }
        // A block still out from before: the program is busy with it, so writing a new one now would change its
        // input under it. Skip this one.
        if self.block.seq_out() != self.seq {
            self.late.fetch_add(1, Ordering::Relaxed);
            fallback(output);
            return Outcome::Late;
        }
        self.block.set_frames(frames);
        self.block.set_transport(self.transport);
        for (channel, inp) in input.iter().enumerate() {
            let n = frames.min(inp.len());
            self.block.write_input(channel, &inp[..n]);
        }
        self.block.write_events(events);
        self.seq = self.seq.wrapping_add(1);
        self.block.send(self.seq);

        let start = Instant::now();
        let mut spins = 0u32;
        loop {
            if self.block.seq_out() == self.seq {
                for (channel, out) in output.into_iter().enumerate() {
                    let n = frames.min(out.len());
                    self.block.read_output(channel, &mut out[..n]);
                    out[n..].fill(0.0);
                }
                return Outcome::Done;
            }
            spins += 1;
            if spins % 64 == 0 {
                if start.elapsed() >= self.wait {
                    break;
                }
                if !self.alive.load(Ordering::Acquire) {
                    fallback(output);
                    return Outcome::Stopped;
                }
                if start.elapsed() > Duration::from_micros(200) {
                    std::thread::yield_now();
                }
            }
            std::hint::spin_loop();
        }
        self.late.fetch_add(1, Ordering::Relaxed);
        fallback(output);
        if self.alive.load(Ordering::Acquire) { Outcome::Late } else { Outcome::Stopped }
    }

    /// Half a block's length at this rate: the default wait.
    pub fn half_block(&self, frames: usize) -> Duration {
        Duration::from_secs_f64(frames as f64 / self.rate.max(1.0) / 2.0)
    }
}

/// A plug-in running in its own `mobius-plugins` process.
pub struct Plugin {
    child: Child,
    stdin: ChildStdin,
    replies: Receiver<String>,
    alive: Arc<AtomicBool>,
    late: Arc<AtomicU32>,
    block_path: PathBuf,
    listener: Listener,
    pub hello: Hello,
    /// Taken by the audio thread with [`Plugin::take_audio`].
    audio: Option<Audio>,
}

static NEXT: AtomicU32 = AtomicU32::new(0);

impl Plugin {
    /// Starts `program` hosting plug-in `id` from `bundle` at `rate`, in blocks of up to `max_frames`.
    pub fn start(program: &Path, bundle: &Path, id: &str, rate: f64, max_frames: usize) -> Result<Plugin, String> {
        let name = format!("mobius-plugin-{}-{}.block", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
        let block_path = std::env::temp_dir().join(name);
        let block = Block::create(&block_path, max_frames.max(1)).map_err(|e| format!("Couldn't make the audio block: {e}"))?;
        let mut child = Command::new(program)
            .arg("run")
            .arg("--bundle")
            .arg(bundle)
            .arg("--id")
            .arg(id)
            .arg("--block")
            .arg(&block_path)
            .arg("--rate")
            .arg(rate.to_string())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            // The program's own messages are dropped unless MOBIUS_PLUGIN_LOG is set, for looking into a plug-in.
            .stderr(if std::env::var_os("MOBIUS_PLUGIN_LOG").is_some() { Stdio::inherit() } else { Stdio::null() })
            .spawn()
            .map_err(|e| {
                let _ = std::fs::remove_file(&block_path);
                format!("Couldn't start {}: {e}", program.display())
            })?;
        let (Some(stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
            let _ = child.kill();
            let _ = std::fs::remove_file(&block_path);
            return Err("The plug-in program has no control line.".into());
        };
        let alive = Arc::new(AtomicBool::new(true));
        let (tx, replies) = std::sync::mpsc::channel();
        let listener: Listener = Arc::default();
        {
            let alive = alive.clone();
            let listener = listener.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(stdout).lines() {
                    let Ok(line) = line else { break };
                    if let Ok(note) = serde_json::from_str::<Note>(&line) {
                        if let Some(hear) = listener.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_mut() {
                            hear(note);
                        }
                        continue;
                    }
                    if tx.send(line).is_err() {
                        break;
                    }
                }
                alive.store(false, Ordering::Release);
            });
        }
        let late = Arc::new(AtomicU32::new(0));
        let mut plugin = Plugin {
            child,
            stdin,
            replies,
            alive: alive.clone(),
            late: late.clone(),
            block_path,
            listener,
            hello: Hello { name: String::new(), params: Vec::new(), latency: 0 },
            audio: None,
        };
        let reply = plugin.reply(HELLO_WAIT)?;
        let hello = reply.hello.ok_or_else(|| "The plug-in program didn't describe the plug-in.".to_string())?;
        plugin.hello = hello;
        let mut audio = Audio { block, seq: 0, alive, late, wait: Duration::ZERO, rate, transport: None, path: plugin.block_path.clone() };
        audio.wait = audio.half_block(max_frames.max(1));
        plugin.audio = Some(audio);
        Ok(plugin)
    }

    /// The audio thread's half. Taken once.
    pub fn take_audio(&mut self) -> Option<Audio> {
        self.audio.take()
    }

    /// Whether the program is still running.
    pub fn running(&self) -> bool {
        self.alive.load(Ordering::Acquire)
    }

    /// Blocks that did not come back in time, since the start.
    pub fn late_blocks(&self) -> u32 {
        self.late.load(Ordering::Relaxed)
    }

    fn reply(&mut self, wait: Duration) -> Result<Reply, String> {
        let line = match self.replies.recv_timeout(wait) {
            Ok(line) => line,
            Err(RecvTimeoutError::Timeout) => return Err("The plug-in program didn't answer in time.".into()),
            Err(RecvTimeoutError::Disconnected) => return Err("The plug-in stopped working.".into()),
        };
        let reply: Reply = serde_json::from_str(&line).map_err(|e| format!("The plug-in program said something unexpected: {e}"))?;
        if reply.ok { Ok(reply) } else { Err(reply.message.unwrap_or_else(|| "The plug-in refused.".into())) }
    }

    fn command(&mut self, command: &Control) -> Result<Reply, String> {
        let mut line = serde_json::to_string(command).map_err(|e| e.to_string())?;
        line.push('\n');
        self.stdin
            .write_all(line.as_bytes())
            .and_then(|()| self.stdin.flush())
            .map_err(|_| "The plug-in stopped working.".to_string())?;
        self.reply(REPLY_WAIT)
    }

    /// Hears what happens in the plug-in's own window from now on, on a thread of the link's own.
    pub fn listen(&self, hear: impl FnMut(Note) + Send + 'static) {
        *self.listener.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(Box::new(hear));
    }

    /// Opens the plug-in's own window titled `title`, or brings it to the front.
    pub fn show(&mut self, title: &str) -> Result<(), String> {
        self.command(&Control::Show { title: title.to_string() }).map(|_| ())
    }

    /// Closes the plug-in's own window.
    pub fn hide(&mut self) -> Result<(), String> {
        self.command(&Control::Hide).map(|_| ())
    }

    /// The plug-in's state, as base64 for the song.
    pub fn save(&mut self) -> Result<String, String> {
        self.command(&Control::Save)?.state.ok_or_else(|| "The plug-in gave no state.".into())
    }

    /// Restores a state [`Plugin::save`] gave.
    pub fn load(&mut self, state: &str) -> Result<(), String> {
        base64::engine::general_purpose::STANDARD.decode(state).map_err(|_| "That state isn't base64.".to_string())?;
        self.command(&Control::Load { state: state.to_string() }).map(|_| ())
    }
}

impl Drop for Plugin {
    fn drop(&mut self) {
        if self.running() {
            let _ = writeln!(self.stdin, "{}", serde_json::json!({ "cmd": "quit" }));
            let _ = self.stdin.flush();
            let until = Instant::now() + Duration::from_millis(500);
            while Instant::now() < until {
                if matches!(self.child.try_wait(), Ok(Some(_))) {
                    break;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
        self.alive.store(false, Ordering::Release);
        let _ = std::fs::remove_file(&self.block_path);
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn commands_and_replies_read_as_the_program_writes_them() {
        assert_eq!(serde_json::to_string(&Control::Save).unwrap(), r#"{"cmd":"save"}"#);
        let load: Control = serde_json::from_str(r#"{"cmd":"load","state":"AAA="}"#).unwrap();
        assert!(matches!(load, Control::Load { state } if state == "AAA="));
        let reply: Reply = serde_json::from_str(
            r#"{"ok":true,"hello":{"name":"Gain","params":[{"id":1,"name":"Volume","min":0,"max":1,"default":1,"value":1}],"latency":0}}"#,
        )
        .unwrap();
        let hello = reply.hello.unwrap();
        assert_eq!(hello.params[0].name, "Volume");
        assert!(!hello.params[0].stepped);
        assert_eq!(serde_json::to_string(&Control::Show { title: "Gain".into() }).unwrap(), r#"{"cmd":"show","title":"Gain"}"#);
    }

    #[test]
    fn notes_from_the_window_are_told_apart_from_replies() {
        let note: Note = serde_json::from_str(r#"{"event":"param","id":1,"value":0.25}"#).unwrap();
        assert_eq!(note, Note::Param { id: 1, value: 0.25 });
        assert_eq!(serde_json::to_string(&Note::Closed).unwrap(), r#"{"event":"closed"}"#);
        assert!(serde_json::from_str::<Note>(r#"{"ok":true}"#).is_err());
    }

    #[test]
    fn a_program_that_is_missing_is_named() {
        let err = Plugin::start(Path::new("/nowhere/mobius-plugins"), Path::new("x.clap"), "a.b", 48000.0, 64).err().unwrap();
        assert!(err.contains("Couldn't start"), "{err}");
    }
}
