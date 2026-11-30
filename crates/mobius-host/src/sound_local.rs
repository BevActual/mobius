//! Making sounds on this computer (docs/design/sample-generation.md, step 3): Mobius's own `mobius-sound` add-on.
//! Nothing of it is in the installer. When the person sets it up from Music's Make place, Mobius downloads:
//!
//! - the program for this computer's graphics card (CUDA for NVIDIA, Vulkan for everything else) from its own
//!   `sound-0.1.0` prerelease (`.github/workflows/sound.yml`), signed, with openmoss's `moss-tts-server` in `moss/`;
//! - for CUDA, NVIDIA's CUDA 12.4 runtime as llama.cpp publishes it (the same zip Mobius fetches for llama.cpp);
//! - MOSS-SoundEffect v2.0 (OpenMOSS, Apache-2.0) as the GGUF pair openmoss links to, from Hugging Face.
//!
//! Each file is checked against the size and SHA-256 pinned below, never against anything fetched, and kept in
//! Mobius's own folder. The server runs only while it's used: it starts on a free port on this computer when Make is
//! pressed and stops after five idle minutes, so the model doesn't hold the graphics card's memory.
//!
//! The window follows the download as `mobius:sound-device` events: `{ state, done, total, message, offline }`.

use mobius_runtime::download::{Options, Progress, download};
use mobius_runtime::engine::{Asset, Backend, fetch_pinned, nvidia_driver, pick_backend, unpack};
use mobius_runtime::hub::{HubClient, RepoFile};
use serde_json::{Value, json};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// The version of the add-on: a new one is a new folder, so an old build is never run by mistake.
pub const VERSION: &str = "0.1.0";
const RELEASE: &str = "https://github.com/BevActual/mobius/releases/download/sound-0.1.0/";
/// Each build and its size and SHA-256, from the Sound workflow's signed run (46315347754) as published in sound-0.1.0.
const PROGRAMS: &[(Backend, &str, u64, &str)] = &[
    (Backend::Cuda12, "mobius-sound-0.1.0-windows-x64-cuda.zip", 430_918_035, "f61e9be18412db65fbc32772a8152b84a73ff77e84eaea92addf9a021ea393bd"),
    (Backend::Vulkan, "mobius-sound-0.1.0-windows-x64-vulkan.zip", 30_929_719, "97dd7548a5bb5ddcf9696760d673bbbb64643cc58167ee9a4e91d0110cd6054f"),
];
/// llama.cpp's CUDA 12.4 runtime (NVIDIA's redistributable libraries), pinned from llama.cpp b12846 by its size and
/// GitHub's digest (`.github/workflows/sound-models.yml`).
const CUDA_RUNTIME: Option<(&str, u64, &str)> = Some((
    "https://github.com/ggml-org/llama.cpp/releases/download/b12846/cudart-llama-bin-win-cuda-12.4-x64.zip",
    391_443_627,
    "8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6",
));
/// MOSS-SoundEffect v2.0 as GGUF: the backbone (a Qwen3-1.7B text encoder, kept BF16 as openmoss says) and its
/// sidecar (the DiT, the VAE and the scheduler). Sizes and SHA-256s from Hugging Face at revision
/// b5556f201d6287d8cf1a18452d24f285903b82b8 (`.github/workflows/sound-models.yml`).
const MODEL_REPO: &str = "ilintar/moss-soundeffect-gguf";
const MODEL: &str = "moss-soundeffect-2.0.gguf";
const MODEL_FILES: [(&str, u64, &str); 2] = [
    ("moss-soundeffect-2.0.gguf", 4_069_678_880, "676d3ead6b12e99ecff0a3c29172f0f3571b17834724b19559c4f8572135a8de"),
    ("moss-soundeffect-2.0.extras.gguf", 2_985_201_184, "f905b2bb3be6e21908778e3d8ef8b0d06dc419cab1d3bb7613a29dc21d924b64"),
];
/// The graphics card memory it needs, said before the download (one model loaded: about 7 GB of weights).
pub const NEEDS: &str = "a graphics card with 8 GB or more";
/// How long the model may take to load before the server is given up on.
const START_WITHIN: Duration = Duration::from_secs(240);
const IDLE: Duration = Duration::from_secs(5 * 60);
const EVENT: &str = "mobius:sound-device";

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn failed(message: impl Into<String>) -> Value {
    json!({ "ok": false, "message": message.into() })
}

/// Where each file comes from: the real places, or stand-ins in tests.
#[derive(Clone)]
pub struct Sources {
    pub backend: Backend,
    /// The program's zip; None where no build is published for this computer.
    pub program: Option<Asset>,
    /// For CUDA, the runtime's zip.
    pub runtime: Option<Asset>,
    /// Hugging Face (or a stand-in), and the model's files with their pins.
    pub hub: String,
    pub repo: String,
    pub models: Vec<RepoFile>,
}

impl Sources {
    /// The pinned files for this computer.
    #[must_use]
    pub fn pinned() -> Sources {
        // One NVIDIA build (CUDA 12.4), which newer drivers run too.
        let backend = match if cfg!(windows) { pick_backend(nvidia_driver()) } else { Backend::Vulkan } {
            Backend::Cuda13 => Backend::Cuda12,
            other => other,
        };
        let asset = |(name, size, sha): (&str, u64, &str), base: &str| Asset { name: name.to_owned(), url: format!("{base}{name}"), size, sha256: sha.to_owned() };
        let program = if cfg!(windows) { PROGRAMS.iter().find(|(b, ..)| *b == backend).map(|(_, n, s, h)| asset((n, *s, h), RELEASE)) } else { None };
        let runtime = CUDA_RUNTIME.filter(|_| backend == Backend::Cuda12).map(|(url, size, sha)| {
            let (base, name) = url.rsplit_once('/').unwrap_or(("", url));
            asset((name, size, sha), &format!("{base}/"))
        });
        Sources {
            backend,
            program,
            runtime,
            hub: "https://huggingface.co".into(),
            repo: MODEL_REPO.into(),
            models: MODEL_FILES.iter().map(|(p, s, h)| RepoFile { path: (*p).to_owned(), size: *s, sha256: Some((*h).to_owned()) }).collect(),
        }
    }

    fn bytes(&self) -> u64 {
        self.program.iter().chain(self.runtime.iter()).map(|a| a.size).sum::<u64>() + self.models.iter().map(|f| f.size).sum::<u64>()
    }

    /// Whether everything needed is pinned: a build for this card, and its runtime where it needs one.
    fn complete(&self) -> bool {
        self.program.is_some() && (self.backend != Backend::Cuda12 || self.runtime.is_some())
    }
}

#[derive(Clone, Debug, PartialEq)]
enum State {
    Absent,
    Downloading,
    Ready,
    Failed { message: String, offline: bool },
}

struct Server {
    child: Child,
    url: String,
    used: Instant,
}

pub struct DeviceSound {
    dir: PathBuf,
    sources: Sources,
    state: Mutex<State>,
    busy: AtomicBool,
    cancel: AtomicBool,
    program_progress: Progress,
    model_progress: Progress,
    emit: crate::bridge::Emit,
    server: Arc<Mutex<Option<Server>>>,
}

impl DeviceSound {
    /// Making sounds on this computer, kept in `dir` (Mobius's data folder `/sound`).
    pub fn new(dir: PathBuf, emit: crate::bridge::Emit) -> DeviceSound {
        DeviceSound::serving(dir, emit, Sources::pinned())
    }

    pub fn serving(dir: PathBuf, emit: crate::bridge::Emit, sources: Sources) -> DeviceSound {
        DeviceSound {
            dir,
            sources,
            state: Mutex::new(State::Absent),
            busy: AtomicBool::new(false),
            cancel: AtomicBool::new(false),
            program_progress: Progress::default(),
            model_progress: Progress::default(),
            emit,
            server: Arc::new(Mutex::new(None)),
        }
    }

    /// Whether a build is published for this computer.
    #[must_use]
    pub fn available(&self) -> bool {
        self.sources.complete()
    }

    fn program_dir(&self) -> PathBuf {
        self.dir.join(format!("{VERSION}-{}", self.sources.backend.id()))
    }

    fn server_path(&self) -> PathBuf {
        self.program_dir().join("moss").join(format!("moss-tts-server{}", std::env::consts::EXE_SUFFIX))
    }

    fn models_dir(&self) -> PathBuf {
        self.dir.join("models")
    }

    fn model_path(&self, file: &RepoFile) -> PathBuf {
        self.models_dir().join(format!("models--{}", self.sources.repo.replace('/', "--"))).join("snapshots").join("main").join(&file.path)
    }

    /// Whether the program and the model are all here. Sizes are checked, not hashes: each was checked on arrival.
    #[must_use]
    pub fn ready(&self) -> bool {
        self.server_path().is_file() && self.sources.models.iter().all(|f| std::fs::metadata(self.model_path(f)).is_ok_and(|m| m.len() == f.size))
    }

    /// What it's doing: `{ state, done, total, bytes, needs, message?, offline? }`.
    pub fn status(&self) -> Value {
        let state = lock(&self.state).clone();
        let state = match state {
            State::Ready | State::Absent if self.ready() => State::Ready,
            State::Ready => State::Absent,
            other => other,
        };
        let mut v = json!({
            "state": match state { State::Absent => "absent", State::Downloading => "downloading", State::Ready => "ready", State::Failed { .. } => "failed" },
            "done": self.program_progress.done() + self.model_progress.done(),
            "total": self.sources.bytes(),
            "bytes": self.sources.bytes(),
            "needs": NEEDS,
            "backend": self.sources.backend.label(),
            "available": self.available(),
        });
        if let State::Failed { message, offline } = state {
            v["message"] = json!(message);
            v["offline"] = json!(offline);
        }
        v
    }

    fn set(&self, state: State) {
        *lock(&self.state) = state;
        (self.emit)(EVENT, self.status());
    }

    /// Downloads the program and the model on a thread of its own; the window follows `mobius:sound-device`. Asked
    /// again while on its way, it does nothing; after a failure it tries again, carrying on where the model stopped.
    pub fn setup(self: &Arc<Self>) -> Value {
        if !self.available() {
            return failed("Making sounds on this computer isn't available for this computer yet.");
        }
        if self.ready() {
            self.set(State::Ready);
            return self.status();
        }
        if self.busy.swap(true, Ordering::AcqRel) {
            return self.status();
        }
        self.cancel.store(false, Ordering::SeqCst);
        let me = Arc::clone(self);
        let spawned = std::thread::Builder::new().name("mobius-sound-setup".into()).spawn(move || {
            let state = match me.fetch_all() {
                Ok(()) => State::Ready,
                Err((message, offline)) => State::Failed { message, offline },
            };
            me.busy.store(false, Ordering::Release);
            me.set(state);
        });
        if spawned.is_err() {
            self.busy.store(false, Ordering::Release);
            return failed("Mobius could not start setting up making sounds.");
        }
        self.set(State::Downloading);
        self.status()
    }

    /// Stops a download on its way; what has arrived of the model is kept, so the next setup carries on.
    pub fn cancel(&self) -> Value {
        self.cancel.store(true, Ordering::SeqCst);
        json!({ "ok": true })
    }

    fn fetch_all(&self) -> Result<(), (String, bool)> {
        let (Some(program), sources) = (self.sources.program.clone(), &self.sources) else {
            return Err(("Making sounds on this computer isn't available for this computer yet.".into(), false));
        };
        let keep = |e: std::io::Error| (format!("Mobius could not save the sound add-on: {e}"), false);
        let net = |e: mobius_runtime::engine::EngineError| match e {
            mobius_runtime::engine::EngineError::Network(_) => ("Mobius couldn't reach GitHub to download the sound add-on. Check the connection and try again.".to_owned(), true),
            mobius_runtime::engine::EngineError::Cancelled => ("The download was stopped.".to_owned(), false),
            other => (format!("The sound add-on could not be set up: {other}."), false),
        };
        std::fs::create_dir_all(&self.dir).map_err(keep)?;
        // The program and its runtime: small beside the model, so fetched whole each time and unpacked into a folder
        // that is only put in place once complete.
        if !self.server_path().is_file() {
            let staging = self.dir.join(format!("{VERSION}-{}.part", sources.backend.id()));
            let _ = std::fs::remove_dir_all(&staging);
            std::fs::create_dir_all(&staging).map_err(keep)?;
            for (asset, into) in std::iter::once((&program, staging.clone())).chain(sources.runtime.iter().map(|r| (r, staging.join("moss")))) {
                let zip = self.dir.join(format!("{}.part", asset.name));
                let got = fetch_pinned(asset, &zip, &self.program_progress, &self.cancel).and_then(|()| unpack(&zip, &into));
                let _ = std::fs::remove_file(&zip);
                if let Err(e) = got {
                    let _ = std::fs::remove_dir_all(&staging);
                    return Err(net(e));
                }
            }
            let _ = std::fs::remove_dir_all(self.program_dir());
            std::fs::rename(&staging, self.program_dir()).map_err(keep)?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(self.server_path(), std::fs::Permissions::from_mode(0o755));
            }
            if !self.server_path().is_file() {
                return Err(("The sound add-on arrived without its server.".into(), false));
            }
        }
        let hub = HubClient::new(&sources.hub).map_err(|e| (e.to_string(), false))?;
        download(&hub, &sources.repo, &sources.models, &self.models_dir(), &self.model_progress, &self.cancel, &Options::default()).map_err(|e| match e {
            mobius_runtime::download::DownloadError::Network(_) => ("Mobius couldn't reach Hugging Face to download the sound model. Check the connection and try again; it carries on where it stopped.".to_owned(), true),
            mobius_runtime::download::DownloadError::Cancelled => ("The download was stopped. It carries on where it stopped next time.".to_owned(), false),
            other => (format!("The sound model could not be downloaded: {other}."), false),
        })?;
        Ok(())
    }

    /// Takes the add-on and its model off this computer.
    pub fn remove(&self) -> Value {
        if self.busy.load(Ordering::Acquire) {
            return failed("Wait for the download to finish, or stop it, first.");
        }
        self.stop();
        match std::fs::remove_dir_all(&self.dir) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return failed(format!("The sound add-on could not be removed: {e}")),
        }
        self.set(State::Absent);
        json!({ "ok": true })
    }

    /// Stops the server, if it's running.
    pub fn stop(&self) {
        if let Some(mut s) = lock(&self.server).take() {
            let _ = s.child.kill();
            let _ = s.child.wait();
        }
    }

    /// The running server's address, starting it first when it isn't running. None when the add-on isn't set up.
    pub fn url(&self) -> Option<Result<String, String>> {
        if !self.ready() {
            return None;
        }
        let mut slot = lock(&self.server);
        if slot.as_mut().is_some_and(|s| s.child.try_wait().ok().flatten().is_some()) {
            *slot = None;
        }
        if let Some(s) = slot.as_mut() {
            s.used = Instant::now();
            return Some(Ok(s.url.clone()));
        }
        Some(self.start().map(|s| {
            let url = s.url.clone();
            *slot = Some(s);
            url
        }))
    }

    fn start(&self) -> Result<Server, String> {
        let port = std::net::TcpListener::bind("127.0.0.1:0").and_then(|l| l.local_addr()).map(|a| a.port()).map_err(|e| format!("No port for the sound server: {e}"))?;
        let log = std::fs::File::create(self.dir.join("sound.log")).map_err(|e| format!("Mobius could not start the sound server: {e}"))?;
        let model = self.sources.models.iter().find(|f| f.path == MODEL).or_else(|| self.sources.models.first()).ok_or("The sound model isn't here.")?;
        let mut command = Command::new(self.server_path());
        command
            .arg("--model")
            .arg(self.model_path(model))
            .args(["--host", "127.0.0.1", "--port", &port.to_string()])
            .current_dir(self.server_path().parent().unwrap_or(&self.dir))
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(log);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000); // no console window
        }
        let mut child = command.spawn().map_err(|e| format!("The sound server could not start: {e}"))?;
        let url = format!("http://127.0.0.1:{port}");
        let http: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false).timeout_global(Some(Duration::from_secs(2))).build().into();
        let deadline = Instant::now() + START_WITHIN;
        loop {
            if let Ok(Some(status)) = child.try_wait() {
                return Err(format!("The sound server stopped as it started ({status}). Its log is in {}.", self.dir.join("sound.log").display()));
            }
            if http.get(&format!("{url}/health")).call().is_ok_and(|r| r.status().as_u16() == 200) {
                break;
            }
            if Instant::now() > deadline {
                let _ = child.kill();
                let _ = child.wait();
                return Err("The sound model took too long to load, so it was stopped.".into());
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        let server = Arc::downgrade(&self.server);
        let _ = std::thread::Builder::new().name("mobius-sound-idle".into()).spawn(move || {
            loop {
                std::thread::sleep(Duration::from_secs(20));
                let Some(server) = server.upgrade() else { return };
                let mut slot = lock(&server);
                match slot.as_mut() {
                    Some(s) if s.used.elapsed() >= IDLE => {
                        let _ = s.child.kill();
                        let _ = s.child.wait();
                        *slot = None;
                        return;
                    }
                    Some(_) => {}
                    None => return,
                }
            }
        });
        Ok(Server { child, url, used: Instant::now() })
    }

    /// Marks the server used now, so a long run of takes isn't stopped as idle.
    pub fn touch(&self) {
        if let Some(s) = lock(&self.server).as_mut() {
            s.used = Instant::now();
        }
    }
}

impl Drop for DeviceSound {
    fn drop(&mut self) {
        self.stop();
    }
}

/// Where Make sends its takes: the stand-in when one is set (tests), Mobius's own server when it's set up, otherwise
/// the address in Preferences. Err when the add-on is set up but its server would not start.
pub fn address(device: &DeviceSound, preference: &str) -> Result<String, String> {
    if std::env::var("MOBIUS_SOUND_URL").is_ok_and(|u| !u.is_empty()) {
        return Ok(crate::sound_make::address(preference));
    }
    match device.url() {
        Some(url) => url,
        None => Ok(crate::sound_make::address(preference)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};
    use std::io::{Read, Write};
    use std::net::TcpListener;

    fn sha(bytes: &[u8]) -> String {
        Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
    }

    fn zip_of(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut out = std::io::Cursor::new(Vec::new());
        {
            let mut w = zip::ZipWriter::new(&mut out);
            for (name, bytes) in files {
                w.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
                w.write_all(bytes).unwrap();
            }
            w.finish().unwrap();
        }
        out.into_inner()
    }

    /// A stand-in for GitHub and Hugging Face: answers each path from the map.
    fn serve(pages: Vec<(String, Vec<u8>)>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let mut buf = [0u8; 4096];
                let n = stream.read(&mut buf).unwrap_or(0);
                let head = String::from_utf8_lossy(&buf[..n]).to_string();
                let path = head.split_whitespace().nth(1).unwrap_or("").to_owned();
                match pages.iter().find(|(p, _)| *p == path) {
                    Some((_, body)) => {
                        let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                        let _ = stream.write_all(body);
                    }
                    None => {
                        let _ = write!(stream, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                    }
                }
            }
        });
        base
    }

    fn quiet() -> crate::bridge::Emit {
        Arc::new(|_: &str, _: Value| {})
    }

    #[test]
    fn the_pinned_builds_are_this_version_and_every_card_gets_one() {
        assert!(RELEASE.ends_with(&format!("sound-{VERSION}/")));
        for (_, name, size, sha) in PROGRAMS {
            assert!(name.starts_with(&format!("mobius-sound-{VERSION}-windows-x64-")), "{name}");
            assert!(*size > 0 && sha.len() == 64);
        }
        // Whatever pick_backend chooses (CUDA 13 folds into the one CUDA build), there is a build and, for NVIDIA,
        // its runtime.
        for backend in [Backend::Cuda12, Backend::Vulkan] {
            assert!(PROGRAMS.iter().any(|(b, ..)| *b == backend), "{backend:?}");
        }
        assert!(CUDA_RUNTIME.is_some());
    }

    #[test]
    fn nothing_is_offered_until_a_build_is_published_for_this_computer() {
        let dir = tempfile::tempdir().unwrap();
        let sources = Sources { backend: Backend::Vulkan, program: None, runtime: None, hub: "http://127.0.0.1:9".into(), repo: "a/b".into(), models: vec![] };
        let sound = Arc::new(DeviceSound::serving(dir.path().join("sound"), quiet(), sources));
        assert_eq!(sound.status()["available"], false);
        assert!(sound.setup()["message"].as_str().unwrap().contains("isn't available"));
        assert!(sound.url().is_none());
    }

    #[test]
    fn the_program_its_runtime_and_the_model_arrive_checked_and_go_again_on_remove() {
        let server = format!("moss/moss-tts-server{}", std::env::consts::EXE_SUFFIX);
        let program = zip_of(&[(server.as_str(), b"#!/bin/sh\n"), ("LICENSE-openmoss.txt", b"Apache")]);
        let runtime = zip_of(&[("cudart64_12.dll", b"runtime")]);
        let (model, extras) = (b"GGUF backbone".to_vec(), b"GGUF extras".to_vec());
        let base = serve(vec![
            ("/release/mobius-sound.zip".into(), program.clone()),
            ("/cuda/cudart.zip".into(), runtime.clone()),
            ("/someone/sfx/resolve/main/moss-soundeffect-2.0.gguf".into(), model.clone()),
            ("/someone/sfx/resolve/main/moss-soundeffect-2.0.extras.gguf".into(), extras.clone()),
        ]);
        let asset = |name: &str, path: &str, bytes: &[u8]| Asset { name: name.into(), url: format!("{base}{path}"), size: bytes.len() as u64, sha256: sha(bytes) };
        let sources = Sources {
            backend: Backend::Cuda12,
            program: Some(asset("mobius-sound.zip", "/release/mobius-sound.zip", &program)),
            runtime: Some(asset("cudart.zip", "/cuda/cudart.zip", &runtime)),
            hub: base.clone(),
            repo: "someone/sfx".into(),
            models: vec![
                RepoFile { path: MODEL.into(), size: model.len() as u64, sha256: Some(sha(&model)) },
                RepoFile { path: "moss-soundeffect-2.0.extras.gguf".into(), size: extras.len() as u64, sha256: Some(sha(&extras)) },
            ],
        };
        let dir = tempfile::tempdir().unwrap();
        let sound = Arc::new(DeviceSound::serving(dir.path().join("sound"), quiet(), sources.clone()));
        assert_eq!(sound.status()["state"], "absent");
        assert_eq!(sound.status()["bytes"], sources.bytes());
        sound.setup();
        let deadline = Instant::now() + Duration::from_secs(20);
        while sound.busy.load(Ordering::Acquire) && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert_eq!(sound.status()["state"], "ready", "{}", sound.status());
        assert!(dir.path().join("sound/0.1.0-cuda-12/moss/cudart64_12.dll").is_file(), "the runtime goes beside the server");
        assert!(dir.path().join("sound/0.1.0-cuda-12/LICENSE-openmoss.txt").is_file());
        assert!(sound.remove()["ok"].as_bool().unwrap());
        assert!(!dir.path().join("sound").exists());
        assert_eq!(sound.status()["state"], "absent");

        // A program that isn't the pinned one is not used, and nothing of it is left.
        let wrong = Sources { program: Some(Asset { sha256: "0".repeat(64), ..asset("mobius-sound.zip", "/release/mobius-sound.zip", &program) }), ..sources };
        let sound = Arc::new(DeviceSound::serving(dir.path().join("sound"), quiet(), wrong));
        sound.setup();
        while sound.busy.load(Ordering::Acquire) {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert_eq!(sound.status()["state"], "failed");
        assert!(!dir.path().join("sound/0.1.0-cuda-12").exists());
    }
}
