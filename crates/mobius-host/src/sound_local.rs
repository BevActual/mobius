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
//!
//! Loops (step 4) are set up the same way, apart: the same program (its `ace/ace-server`, from acestep.cpp, MIT) and
//! ACE-Step 1.5's models (MIT) as the GGUFs acestep.cpp's author publishes, about 4.4 GB. Its events are
//! `mobius:loop-device`. Each part goes on Remove alone, and the program goes with the last of them.
//!
//! Stems (Music's Separate Stems to New Audio Tracks, Live 12 manual ch. 22) are a third part that runs on the CPU:
//! `mobius-demucs` (Mobius's own program around demucs.cpp, MIT) from the add-on's small `mobius-stems` zip, and
//! Demucs v4's four-source weights (Meta, MIT) as demucs.cpp's GGML file, about 84 MB. It is no server: each split
//! runs the program once. Its events are `mobius:stems-device`, and `mobius:stems-progress` while it splits.
//!
//! Changing a voice (Music's Change Voice, docs/design/voice-designer.md) is a fourth: `audiocpp_cli` from audio.cpp
//! (Apache-2.0), built for Vulkan with only SoulX-Singer, from the add-on's `mobius-voice` zip, and SoulX-Singer's
//! voice conversion (Apache-2.0) as audio.cpp's GGUF, about 1.6 GB. Each change runs the program once. Its events
//! are `mobius:voice-device`, and `mobius:voice-progress` while it works.
//!
//! Singing from notes (Music's Sing) is a fifth, on the same program: SoulX-Singer's singing model (Apache-2.0) from the
//! same Hugging Face repository, about 1.2 GB, with three small files pinned from GitHub: CMUdict (BSD-2-Clause) for
//! how words are said, and SoulX-Singer's own English example singer and its notes, the voice every take is first
//! sung in (Change Voice then moves it to another). Its events are `mobius:sing-device` and `mobius:sing-progress`.

use mobius_runtime::download::{Options, Progress, download};
use mobius_runtime::engine::{Asset, Backend, fetch_pinned, nvidia_driver, pick_backend, unpack};
use mobius_runtime::hub::{HubClient, RepoFile};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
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
/// ACE-Step 1.5 for loops, at revision 666ac70204440867d8c01ba4b119cc79c95b370a (licence MIT), as listed by
/// `.github/workflows/sound-models.yml`: the turbo DiT and the 0.6B planner at Q8_0, the text encoder at Q8_0 and
/// the VAE, as the design's sizes (docs/design/sample-generation.md). `ace-server` finds each in its models folder.
const LOOP_REPO: &str = "Serveurperso/ACE-Step-1.5-GGUF";
const LOOP_FILES: [(&str, u64, &str); 4] = [
    ("acestep-v15-turbo-Q8_0.gguf", 2_549_528_000, "288f708a61cfc241013a98a62f98ba331f83fe34d0d3559acdd9b0f6a2f7cd6b"),
    ("Qwen3-Embedding-0.6B-Q8_0.gguf", 784_144_960, "972f23255e46adfe744a0eb9a0039f3c63988f65753b0968d776e8b27168c321"),
    ("vae-BF16.gguf", 337_420_928, "0599862ac5d15cd308e1d2e368373aea6c02e25ebd1737ad4a4562a0901b0ef8"),
    ("acestep-5Hz-lm-0.6B-Q8_0.gguf", 709_846_656, "bdaf9e292d4470f31c19cafeaca1b74936a114667e3a85e5d33b65247e9908ec"),
];
/// For loops: about 4.4 GB of weights loaded.
pub const LOOP_NEEDS: &str = "a graphics card with 6 GB or more";

/// The stem splitter: its own small zip from sound-0.2.0 (`.github/workflows/sound.yml`), signed, from the Sound
/// workflow's run 46801287838 as published (GitHub's digest). Windows only.
const STEMS_VERSION: &str = "0.2.0";
const STEMS_RELEASE: &str = "https://github.com/BevActual/mobius/releases/download/sound-0.2.0/";
const STEMS_PROGRAM: (&str, u64, &str) = ("mobius-stems-0.2.0-windows-x64.zip", 451_492, "e421ab4b0652076ee60a740fe3821366aed796c9d973a7081e19d7d89faa56a8");
/// Demucs v4 (htdemucs, four sources) as demucs.cpp's GGML file, from the Hugging Face dataset its README links to,
/// at revision 8f58ac0491bbea657275bcd3e38af1ab3a27bfc9 (licence MIT; `.github/workflows/sound-models.yml`).
const STEMS_REPO: &str = "datasets/Retrobear/demucs.cpp";
const STEMS_MODEL: (&str, u64, &str) = ("ggml-model-htdemucs-4s-f16.bin", 83_994_361, "72b17c42d308982ddb5069bc3bf48b81a5aac4cb6516e4366c0fa7cef6df0064");
/// The stems Demucs v4 makes, in the order it writes them, as Live names them.
pub const STEMS: [(&str, &str); 4] = [("vocals", "Vocals"), ("drums", "Drums"), ("bass", "Bass"), ("other", "Others")];

/// The voice changer: its own zip from sound-0.3.0 (`.github/workflows/sound.yml`), signed. Windows only.
const VOICE_VERSION: &str = "0.3.0";
const VOICE_RELEASE: &str = "https://github.com/BevActual/mobius/releases/download/sound-0.3.0/";
const VOICE_PROGRAM: (&str, u64, &str) = ("mobius-voice-0.3.0-windows-x64.zip", 19_135_261, "3524d63f041ac90ed4234a90eef3158cf8fa43ef3ffe87713e42445282df5e75");
/// SoulX-Singer's singing voice conversion (Soul-AILab, Apache-2.0; Whisper and RMVPE inside, MIT) as audio.cpp's
/// Q8_0 GGUF, at revision ded36295f789661e590e4bf6ad49a25470cf830d (`.github/workflows/sound-models.yml`).
const VOICE_REPO: &str = "audio-cpp/SoulX-Singer-GGUF";
const VOICE_MODEL: (&str, u64, &str) = ("SoulX-Singer-SVC-GGUF/soulx-singer-svc-q8_0.gguf", 1_593_903_776, "1ed47055d338ddaadd7951fd8e19057fb9c367725c91e21b1b3761515db39bbb");

/// SoulX-Singer's singing model as audio.cpp's Q8_0 GGUF, from the same repository and revision as the voice changer.
const SING_MODEL: (&str, u64, &str) = ("SoulX-Singer-GGUF/soulx-singer-q8_0.gguf", 1_173_681_632, "c146c09427f88202db37a71869cdd498e6c0e92fa2cd08065bd5c2f735eb82fd");
/// What singing needs beside the model, each pinned to a commit: CMUdict (cmusphinx/cmudict, BSD-2-Clause), and the
/// English example singer from Soul-AILab/SoulX-Singer (Apache-2.0) with its notes, kept in the add-on's `sing` folder.
const SING_FILES: [(&str, &str, u64, &str); 3] = [
    ("cmudict.dict", "https://raw.githubusercontent.com/cmusphinx/cmudict/74790861f652b15e4ac49015a90074ad62a27690/cmudict.dict", 3_618_488, "81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22"),
    ("singer.mp3", "https://raw.githubusercontent.com/Soul-AILab/SoulX-Singer/81aeb3ae772c70093c3de74dc23c92d983801ae4/example/audio/en_prompt.mp3", 86_829, "fa7eed4baa89ad7f6ea5a87de3dc6497525ba0bd009148a9c7c6d6e9b12a27dc"),
    ("singer.json", "https://raw.githubusercontent.com/Soul-AILab/SoulX-Singer/81aeb3ae772c70093c3de74dc23c92d983801ae4/example/audio/en_prompt.json", 1_958, "ef119ae77c4f22794c546197da94d7059ce7321a6c155fc6e5028e36afc00b93"),
];

/// Which of the add-on's parts a [`DeviceSound`] sets up and runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// MOSS-SoundEffect through `moss-tts-server`: sounds.
    Sound,
    /// ACE-Step through `ace-server`: loops in the song's time.
    Loop,
    /// Demucs through `mobius-demucs`: a song split into stems. Not a server.
    Stems,
    /// SoulX-Singer through `audiocpp_cli`: a sung take in another voice. Not a server.
    Voice,
    /// SoulX-Singer through the same `audiocpp_cli`: notes and lyrics sung. Not a server.
    Sing,
}

impl Kind {
    /// The server, from the program's folder.
    fn server(self) -> String {
        match self {
            Kind::Sound => format!("moss/moss-tts-server{}", std::env::consts::EXE_SUFFIX),
            Kind::Loop => format!("ace/ace-server{}", std::env::consts::EXE_SUFFIX),
            Kind::Stems => format!("demucs/mobius-demucs{}", std::env::consts::EXE_SUFFIX),
            Kind::Voice | Kind::Sing => format!("voice/audiocpp_cli{}", std::env::consts::EXE_SUFFIX),
        }
    }

    fn event(self) -> &'static str {
        match self {
            Kind::Sound => EVENT,
            Kind::Loop => "mobius:loop-device",
            Kind::Stems => "mobius:stems-device",
            Kind::Voice => "mobius:voice-device",
            Kind::Sing => "mobius:sing-device",
        }
    }

    fn needs(self) -> &'static str {
        match self {
            Kind::Sound => NEEDS,
            Kind::Loop => LOOP_NEEDS,
            Kind::Stems => "nothing more than this computer's processor",
            Kind::Voice | Kind::Sing => "a graphics card with 4 GB or more (the processor works too, slowly)",
        }
    }

    /// What the window calls it in a message.
    fn what(self) -> &'static str {
        match self {
            Kind::Sound => "sound",
            Kind::Loop => "loop",
            Kind::Stems => "stem",
            Kind::Voice => "voice",
            Kind::Sing => "singing",
        }
    }
}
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
    pub kind: Kind,
    pub backend: Backend,
    /// The program's zip; None where no build is published for this computer.
    pub program: Option<Asset>,
    /// For CUDA, the runtime's zip.
    pub runtime: Option<Asset>,
    /// Hugging Face (or a stand-in), and the model's files with their pins.
    pub hub: String,
    pub repo: String,
    pub models: Vec<RepoFile>,
    /// Other files fetched whole from their own pinned addresses, kept in the add-on's `<what>` folder.
    pub extras: Vec<Asset>,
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
            kind: Kind::Sound,
            backend,
            program,
            runtime,
            hub: "https://huggingface.co".into(),
            repo: MODEL_REPO.into(),
            models: MODEL_FILES.iter().map(|(p, s, h)| RepoFile { path: (*p).to_owned(), size: *s, sha256: Some((*h).to_owned()) }).collect(),
            extras: Vec::new(),
        }
    }

    /// The pinned files for loops on this computer: the same program, and ACE-Step's models.
    #[must_use]
    pub fn pinned_loops() -> Sources {
        Sources {
            kind: Kind::Loop,
            repo: LOOP_REPO.into(),
            models: LOOP_FILES.iter().map(|(p, s, h)| RepoFile { path: (*p).to_owned(), size: *s, sha256: Some((*h).to_owned()) }).collect(),
            ..Sources::pinned()
        }
    }

    /// The pinned files for stems: the small stem splitter zip, and Demucs's weights.
    #[must_use]
    pub fn pinned_stems() -> Sources {
        let (name, size, sha) = STEMS_PROGRAM;
        Sources {
            kind: Kind::Stems,
            backend: Backend::Cpu,
            program: cfg!(windows).then(|| Asset { name: name.to_owned(), url: format!("{STEMS_RELEASE}{name}"), size, sha256: sha.to_owned() }),
            runtime: None,
            hub: "https://huggingface.co".into(),
            repo: STEMS_REPO.into(),
            models: vec![RepoFile { path: STEMS_MODEL.0.to_owned(), size: STEMS_MODEL.1, sha256: Some(STEMS_MODEL.2.to_owned()) }],
            extras: Vec::new(),
        }
    }

    /// The pinned files for changing a voice: the small voice zip, and SoulX-Singer's voice conversion.
    #[must_use]
    pub fn pinned_voice() -> Sources {
        let (name, size, sha) = VOICE_PROGRAM;
        Sources {
            kind: Kind::Voice,
            backend: Backend::Vulkan,
            program: cfg!(windows).then(|| Asset { name: name.to_owned(), url: format!("{VOICE_RELEASE}{name}"), size, sha256: sha.to_owned() }),
            runtime: None,
            hub: "https://huggingface.co".into(),
            repo: VOICE_REPO.into(),
            models: vec![RepoFile { path: VOICE_MODEL.0.to_owned(), size: VOICE_MODEL.1, sha256: Some(VOICE_MODEL.2.to_owned()) }],
            extras: Vec::new(),
        }
    }

    /// The pinned files for singing: the voice zip again, SoulX-Singer's singing model, and the files beside it.
    #[must_use]
    pub fn pinned_sing() -> Sources {
        Sources {
            kind: Kind::Sing,
            models: vec![RepoFile { path: SING_MODEL.0.to_owned(), size: SING_MODEL.1, sha256: Some(SING_MODEL.2.to_owned()) }],
            extras: SING_FILES.iter().map(|(name, url, size, sha)| Asset { name: (*name).to_owned(), url: (*url).to_owned(), size: *size, sha256: (*sha).to_owned() }).collect(),
            ..Sources::pinned_voice()
        }
    }

    fn bytes(&self) -> u64 {
        self.program.iter().chain(self.runtime.iter()).chain(self.extras.iter()).map(|a| a.size).sum::<u64>() + self.models.iter().map(|f| f.size).sum::<u64>()
    }

    /// Whether everything needed is pinned: a build for this card, and its runtime where it needs one.
    fn complete(&self) -> bool {
        self.program.is_some() && (matches!(self.kind, Kind::Stems | Kind::Voice | Kind::Sing) || self.backend != Backend::Cuda12 || self.runtime.is_some())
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

    /// Making loops on this computer, kept in the same `dir` as sounds: the program is shared.
    pub fn loops(dir: PathBuf, emit: crate::bridge::Emit) -> DeviceSound {
        DeviceSound::serving(dir, emit, Sources::pinned_loops())
    }

    /// Singing notes on this computer, kept in the same `dir`: the voice changer's program is shared.
    pub fn sing(dir: PathBuf, emit: crate::bridge::Emit) -> DeviceSound {
        DeviceSound::serving(dir, emit, Sources::pinned_sing())
    }

    /// Changing the voice of a take on this computer, kept in the same `dir`.
    pub fn voice(dir: PathBuf, emit: crate::bridge::Emit) -> DeviceSound {
        DeviceSound::serving(dir, emit, Sources::pinned_voice())
    }

    /// Splitting songs into stems on this computer, kept in the same `dir`.
    pub fn stems(dir: PathBuf, emit: crate::bridge::Emit) -> DeviceSound {
        DeviceSound::serving(dir, emit, Sources::pinned_stems())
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
        match self.sources.kind {
            Kind::Stems => self.dir.join(format!("{STEMS_VERSION}-stems")),
            Kind::Voice | Kind::Sing => self.dir.join(format!("{VOICE_VERSION}-voice")),
            _ => self.dir.join(format!("{VERSION}-{}", self.sources.backend.id())),
        }
    }

    fn server_path(&self) -> PathBuf {
        self.program_dir().join(self.sources.kind.server())
    }

    /// Where this part's model files are kept.
    fn repo_dir(&self) -> PathBuf {
        self.models_dir().join(format!("models--{}", self.sources.repo.replace('/', "--")))
    }

    fn models_dir(&self) -> PathBuf {
        self.dir.join("models")
    }

    fn model_path(&self, file: &RepoFile) -> PathBuf {
        self.repo_dir().join("snapshots").join("main").join(&file.path)
    }

    /// The stand-in program and model a test names for a part that runs once (`MOBIUS_STEMS_PROGRAM` and
    /// `MOBIUS_STEMS_MODEL`, or `MOBIUS_VOICE_…`): with them, the part counts as set up.
    fn stand_ins(&self) -> Option<(PathBuf, PathBuf)> {
        let prefix = match self.sources.kind {
            Kind::Stems => "MOBIUS_STEMS",
            Kind::Voice | Kind::Sing => "MOBIUS_VOICE",
            _ => return None,
        };
        let stand_in = |name: &str| std::env::var_os(format!("{prefix}_{name}")).filter(|v| !v.is_empty()).map(PathBuf::from);
        Some((stand_in("PROGRAM")?, stand_in("MODEL")?))
    }

    /// Where an extra file of this part's is kept.
    #[must_use]
    pub fn extra_path(&self, name: &str) -> PathBuf {
        self.dir.join(self.sources.kind.what()).join(name)
    }

    /// Whether the program and the model are all here. Sizes are checked, not hashes: each was checked on arrival.
    #[must_use]
    pub fn ready(&self) -> bool {
        self.server_path().is_file()
            && self.sources.models.iter().all(|f| std::fs::metadata(self.model_path(f)).is_ok_and(|m| m.len() == f.size))
            && self.sources.extras.iter().all(|a| std::fs::metadata(self.extra_path(&a.name)).is_ok_and(|m| m.len() == a.size))
    }

    /// What it's doing: `{ state, done, total, bytes, needs, message?, offline? }`.
    pub fn status(&self) -> Value {
        let state = lock(&self.state).clone();
        let state = match state {
            State::Ready | State::Absent if self.ready() || self.stand_ins().is_some() => State::Ready,
            State::Ready => State::Absent,
            other => other,
        };
        let mut v = json!({
            "state": match state { State::Absent => "absent", State::Downloading => "downloading", State::Ready => "ready", State::Failed { .. } => "failed" },
            "done": self.program_progress.done() + self.model_progress.done(),
            "total": self.sources.bytes(),
            "bytes": self.sources.bytes(),
            "needs": self.sources.kind.needs(),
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
        (self.emit)(self.sources.kind.event(), self.status());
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
        // Downloading is said before the thread starts, and the thread's own end state before it lets go of `busy`:
        // a quick download (or a test's) once finished first and was then put back to Downloading for good.
        self.set(State::Downloading);
        let me = Arc::clone(self);
        let spawned = std::thread::Builder::new().name("mobius-sound-setup".into()).spawn(move || {
            let state = match me.fetch_all() {
                Ok(()) => State::Ready,
                Err((message, offline)) => State::Failed { message, offline },
            };
            me.set(state);
            me.busy.store(false, Ordering::Release);
        });
        if spawned.is_err() {
            self.busy.store(false, Ordering::Release);
            self.set(State::Absent);
            return failed("Mobius could not start setting up making sounds.");
        }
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
            let folder = self.program_dir().file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            let staging = self.dir.join(format!("{folder}-{}.part", sources.kind.what()));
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
            // Set up for the other part meanwhile: that copy is the same program, so this one goes.
            if self.server_path().is_file() {
                let _ = std::fs::remove_dir_all(&staging);
            } else {
                let _ = std::fs::remove_dir_all(self.program_dir());
                std::fs::rename(&staging, self.program_dir()).map_err(keep)?;
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(self.server_path(), std::fs::Permissions::from_mode(0o755));
            }
            if !self.server_path().is_file() {
                return Err((format!("The sound add-on arrived without its {} server.", sources.kind.what()), false));
            }
        }
        let hub = HubClient::new(&sources.hub).map_err(|e| (e.to_string(), false))?;
        download(&hub, &sources.repo, &sources.models, &self.models_dir(), &self.model_progress, &self.cancel, &Options::default()).map_err(|e| match e {
            mobius_runtime::download::DownloadError::Network(_) => (format!("Mobius couldn't reach Hugging Face to download the {} model. Check the connection and try again; it carries on where it stopped.", sources.kind.what()), true),
            mobius_runtime::download::DownloadError::Cancelled => ("The download was stopped. It carries on where it stopped next time.".to_owned(), false),
            other => (format!("The {} model could not be downloaded: {other}.", sources.kind.what()), false),
        })?;
        for asset in &sources.extras {
            let path = self.extra_path(&asset.name);
            if std::fs::metadata(&path).is_ok_and(|m| m.len() == asset.size) {
                continue;
            }
            std::fs::create_dir_all(path.parent().unwrap_or(&self.dir)).map_err(keep)?;
            fetch_pinned(asset, &path, &self.program_progress, &self.cancel).map_err(net)?;
        }
        Ok(())
    }

    /// Takes this part's model off this computer, and the program with it when no other part's model is left.
    pub fn remove(&self) -> Value {
        if self.busy.load(Ordering::Acquire) {
            return failed("Wait for the download to finish, or stop it, first.");
        }
        self.stop();
        let gone = |path: &Path| match std::fs::remove_dir_all(path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(failed(format!("The sound add-on could not be removed: {e}"))),
        };
        // The voice changer and singing share a repository: each takes only its own model, the folder with the last.
        if matches!(self.sources.kind, Kind::Voice | Kind::Sing) {
            for f in &self.sources.models {
                let _ = std::fs::remove_file(self.model_path(f));
            }
            let _ = std::fs::remove_dir_all(self.dir.join(self.sources.kind.what()));
            let left = walk_files(&self.repo_dir());
            if left == 0 {
                if let Err(e) = gone(&self.repo_dir()) {
                    return e;
                }
            }
        } else if let Err(e) = gone(&self.repo_dir()) {
            return e;
        }
        let others = std::fs::read_dir(self.models_dir()).map(|d| d.flatten().any(|e| e.file_name().to_string_lossy().starts_with("models--"))).unwrap_or(false);
        if !others {
            if let Err(e) = gone(&self.dir) {
                return e;
            }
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
        let log_name = format!("{}.log", self.sources.kind.what());
        let log = std::fs::File::create(self.dir.join(&log_name)).map_err(|e| format!("Mobius could not start the {} server: {e}", self.sources.kind.what()))?;
        if matches!(self.sources.kind, Kind::Stems | Kind::Voice | Kind::Sing) {
            return Err(format!("The {} program is not a server.", self.sources.kind.what()));
        }
        let mut command = Command::new(self.server_path());
        match self.sources.kind {
            Kind::Stems | Kind::Voice | Kind::Sing => {}
            Kind::Sound => {
                let model = self.sources.models.iter().find(|f| f.path == MODEL).or_else(|| self.sources.models.first()).ok_or("The sound model isn't here.")?;
                command.arg("--model").arg(self.model_path(model));
            }
            Kind::Loop => {
                command.arg("--models").arg(self.repo_dir().join("snapshots").join("main"));
                // The CUDA runtime is unpacked beside moss-tts-server; ace-server finds it on the path.
                let moss = self.program_dir().join("moss");
                let path = std::env::var_os("PATH").unwrap_or_default();
                if let Ok(joined) = std::env::join_paths(std::iter::once(moss).chain(std::env::split_paths(&path))) {
                    command.env("PATH", joined);
                }
            }
        }
        command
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
                return Err(format!("The {} server stopped as it started ({status}). Its log is in {}.", self.sources.kind.what(), self.dir.join(log_name).display()));
            }
            // moss-tts-server says it is ready at /health; ace-server is ready once it answers at all.
            let up = match self.sources.kind {
                Kind::Sound => http.get(&format!("{url}/health")).call().is_ok_and(|r| r.status().as_u16() == 200),
                Kind::Loop | Kind::Stems | Kind::Voice | Kind::Sing => http.get(&format!("{url}/")).call().is_ok(),
            };
            if up {
                break;
            }
            if Instant::now() > deadline {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("The {} model took too long to load, so it was stopped.", self.sources.kind.what()));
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

    /// Splits `input` (32-bit float stereo WAV at 44,100 Hz) into stems in `out`, as `vocals.wav`, `drums.wav`,
    /// `bass.wav` and `other.wav`. The program and model are the ones set up here, or the stand-ins named by
    /// `MOBIUS_STEMS_PROGRAM` and `MOBIUS_STEMS_MODEL` (tests). The window follows `mobius:stems-progress`
    /// `{ done }`, 0 to 1. One split at a time.
    pub fn split(&self, input: &Path, out: &Path) -> Result<(), String> {
        let (program, model) = match self.stand_ins() {
            Some((p, m)) => (p, m),
            _ if self.ready() => (self.server_path(), self.model_path(&self.sources.models[0])),
            _ => return Err("Separating stems needs the stem splitter set up first.".into()),
        };
        self.split_with(&program, &model, input, out)
    }

    /// [`DeviceSound::split`] with the program and model given.
    pub(crate) fn split_with(&self, program: &Path, model: &Path, input: &Path, out: &Path) -> Result<(), String> {
        if self.busy.swap(true, Ordering::AcqRel) {
            return Err("Another song is being split into stems. Wait for it to finish.".into());
        }
        let done = self.run_split(program, model, input, out);
        self.busy.store(false, Ordering::Release);
        done
    }

    fn run_split(&self, program: &Path, model: &Path, input: &Path, out: &Path) -> Result<(), String> {
        use std::io::BufRead;
        let threads = std::thread::available_parallelism().map_or(4, std::num::NonZero::get).clamp(1, 16);
        let mut command = Command::new(program);
        command.arg(model).arg(input).arg(out).arg(threads.to_string()).current_dir(program.parent().unwrap_or(&self.dir)).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000); // no console window
        }
        let mut child = command.spawn().map_err(|e| format!("The stem splitter could not start: {e}"))?;
        let stderr = child.stderr.take();
        let errors = std::thread::spawn(move || {
            let mut text = String::new();
            if let Some(mut e) = stderr {
                let _ = std::io::Read::read_to_string(&mut e, &mut text);
            }
            text
        });
        // demucs.cpp's threads each say how far along they are: "[THREAD 3] ( 42.000%) ...". The split is as far as
        // the average of them, said at most every half a percent.
        let mut each: Vec<f64> = vec![0.0; threads];
        let mut said = 0.0;
        if let Some(stdout) = child.stdout.take() {
            for line in std::io::BufReader::new(stdout).lines().map_while(Result::ok) {
                if let Some((thread, percent)) = progress_of(&line) {
                    if let Some(slot) = each.get_mut(thread) {
                        *slot = percent / 100.0;
                    }
                    let done = (each.iter().sum::<f64>() / each.len() as f64).clamp(0.0, 1.0);
                    if done - said >= 0.005 {
                        said = done;
                        (self.emit)("mobius:stems-progress", json!({ "done": done }));
                    }
                }
            }
        }
        let status = child.wait().map_err(|e| format!("The stem splitter stopped: {e}"))?;
        let errors = errors.join().unwrap_or_default();
        if !status.success() {
            let why = errors.lines().map(str::trim).rfind(|l| !l.is_empty()).unwrap_or("it stopped with no word why");
            return Err(format!("The stems could not be separated: {why}"));
        }
        (self.emit)("mobius:stems-progress", json!({ "done": 1.0 }));
        Ok(())
    }

    /// Sings the notes in `target` (SoulX-Singer's target metadata, sing.rs) in the voice of `reference` (a WAV) and
    /// `reference_notes` (its metadata), into `out` (a 24 kHz WAV). The program and model are the ones set up here,
    /// or the stand-ins named by `MOBIUS_VOICE_PROGRAM` and `MOBIUS_VOICE_MODEL` (tests), given first as for a change.
    /// The window hears `mobius:sing-progress` `{ done }` as it starts and ends. One at a time.
    pub fn sing_part(&self, [target, reference, reference_notes, out]: [&Path; 4], seed: u32) -> Result<(), String> {
        let (program, model, lead) = match self.stand_ins() {
            Some((p, m)) => (p, m, true),
            None if self.ready() => (self.server_path(), self.model_path(&self.sources.models[0]), false),
            None => return Err("Singing needs the singer set up first.".into()),
        };
        if self.busy.swap(true, Ordering::AcqRel) {
            return Err("Another part is being sung. Wait for it to finish.".into());
        }
        (self.emit)("mobius:sing-progress", json!({ "done": 0.0 }));
        let threads = std::thread::available_parallelism().map_or(4, std::num::NonZero::get).clamp(1, 16);
        let mut command = Command::new(&program);
        if lead {
            command.arg(&model);
        }
        command.args(["--task", "gen", "--family", "soulx_singer", "--backend", "best", "--threads", &threads.to_string()]);
        command.arg("--model").arg(&model).arg("--voice-ref").arg(reference);
        command.arg("--request-option").arg(format!("reference_metadata_file={}", reference_notes.display()));
        command.arg("--request-option").arg(format!("target_metadata_file={}", target.display()));
        command.args(["--request-option", "control=score", "--request-option", &format!("seed={seed}")]);
        command.arg("--out").arg(out);
        command.current_dir(program.parent().unwrap_or(&self.dir)).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000); // no console window
        }
        let output = command.output();
        self.busy.store(false, Ordering::Release);
        let output = output.map_err(|e| format!("The singer could not start: {e}"))?;
        if !output.status.success() || !out.is_file() {
            let text = String::from_utf8_lossy(&output.stderr);
            let why = text.lines().map(str::trim).rfind(|l| !l.is_empty()).unwrap_or("it stopped with no word why").to_owned();
            return Err(format!("The part could not be sung: {why}"));
        }
        (self.emit)("mobius:sing-progress", json!({ "done": 1.0 }));
        Ok(())
    }

    /// Sings `input` in the voice of `reference` (each a WAV), into `out` (a 24 kHz WAV), through SoulX-Singer's
    /// voice conversion. `shift` moves it in semitones; `match_pitch` moves it to the voice's own range instead. The
    /// program and model are the ones set up here, or the stand-ins named by `MOBIUS_VOICE_PROGRAM` and
    /// `MOBIUS_VOICE_MODEL` (tests), the stand-in model also given first so a script can be run by Node. The window hears `mobius:voice-progress` `{ done }` as it starts and ends. One
    /// at a time.
    pub fn change(&self, input: &Path, reference: &Path, out: &Path, shift: i32, match_pitch: bool) -> Result<(), String> {
        let (program, model) = match self.stand_ins() {
            Some((p, m)) => {
                return self.change_with(&p, &m, &[input, reference, out], shift, match_pitch, true);
            }
            _ if self.ready() => (self.server_path(), self.model_path(&self.sources.models[0])),
            _ => return Err("Changing a voice needs the voice changer set up first.".into()),
        };
        self.change_with(&program, &model, &[input, reference, out], shift, match_pitch, false)
    }

    /// [`DeviceSound::change`] with the program and model given; `files` are the input, the reference and the out.
    /// `lead` gives the model first as well (a stand-in script).
    pub(crate) fn change_with(&self, program: &Path, model: &Path, files: &[&Path; 3], shift: i32, match_pitch: bool, lead: bool) -> Result<(), String> {
        if self.busy.swap(true, Ordering::AcqRel) {
            return Err("Another take is changing voice. Wait for it to finish.".into());
        }
        (self.emit)("mobius:voice-progress", json!({ "done": 0.0 }));
        let done = self.run_change(program, model, files, shift, match_pitch, lead);
        self.busy.store(false, Ordering::Release);
        done
    }

    fn run_change(&self, program: &Path, model: &Path, [input, reference, out]: &[&Path; 3], shift: i32, match_pitch: bool, lead: bool) -> Result<(), String> {
        let threads = std::thread::available_parallelism().map_or(4, std::num::NonZero::get).clamp(1, 16);
        let mut command = Command::new(program);
        if lead {
            command.arg(model);
        }
        // Vulkan when the computer has a graphics card for it, the processor otherwise (audio.cpp's `best`).
        command.args(["--task", "svc", "--family", "soulx_singer", "--backend", "best", "--threads", &threads.to_string()]);
        command.arg("--model").arg(model).arg("--audio").arg(input).arg("--voice-ref").arg(reference).arg("--out").arg(out);
        if match_pitch && shift == 0 {
            command.args(["--request-option", "auto_pitch_shift=true"]);
        } else {
            command.args(["--request-option", &format!("pitch_shift={}", shift.clamp(-24, 24))]);
        }
        command.current_dir(program.parent().unwrap_or(&self.dir)).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000); // no console window
        }
        let output = command.output().map_err(|e| format!("The voice changer could not start: {e}"))?;
        if !output.status.success() || !out.is_file() {
            let text = String::from_utf8_lossy(&output.stderr);
            let why = text.lines().map(str::trim).rfind(|l| !l.is_empty()).unwrap_or("it stopped with no word why").to_owned();
            return Err(format!("The voice could not be changed: {why}"));
        }
        (self.emit)("mobius:voice-progress", json!({ "done": 1.0 }));
        Ok(())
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

/// How many files are under `dir`, all the way down (0 when it isn't there).
fn walk_files(dir: &Path) -> usize {
    std::fs::read_dir(dir).map(|d| d.flatten().map(|e| if e.path().is_dir() { walk_files(&e.path()) } else { 1 }).sum()).unwrap_or(0)
}

/// A line of demucs.cpp's progress: its thread and how far along it is, in percent.
fn progress_of(line: &str) -> Option<(usize, f64)> {
    let rest = &line[line.find("[THREAD ")? + 8..];
    let (thread, rest) = rest.split_once(']')?;
    let rest = &rest[rest.find('(')? + 1..];
    let percent = rest[..rest.find('%')?].trim().parse::<f64>().ok()?;
    Some((thread.trim().parse().ok()?, percent))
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

/// Where Make sends its loops: the stand-in when one is set (tests), Mobius's own loop server when it's set up,
/// otherwise the address in Preferences.
pub fn loop_address(device: &DeviceSound, preference: &str) -> Result<String, String> {
    if std::env::var("MOBIUS_LOOP_URL").is_ok_and(|u| !u.is_empty()) {
        return Ok(crate::sound_loop::address(preference));
    }
    match device.url() {
        Some(url) => url,
        None => Ok(crate::sound_loop::address(preference)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};
    use std::io::{Read, Write};
    use std::net::TcpListener;

    #[test]
    fn the_stem_splitters_progress_is_read_from_its_threads_lines() {
        assert_eq!(progress_of("[THREAD 3] ( 42.500%) Crosstransformer"), Some((3, 42.5)));
        assert_eq!(progress_of("prefix [THREAD 0] (100.000%) Mask + istft"), Some((0, 100.0)));
        assert_eq!(progress_of("Loaded model"), None);
    }

    #[test]
    fn stems_are_pinned_apart_from_the_graphics_card_builds() {
        let s = Sources::pinned_stems();
        assert_eq!(s.kind, Kind::Stems);
        assert_eq!(s.repo, "datasets/Retrobear/demucs.cpp");
        assert_eq!(s.models[0].size, 83_994_361);
        assert!(s.runtime.is_none());
        assert_eq!(s.complete(), cfg!(windows));
    }

    #[test]
    fn singing_shares_the_voice_changers_program_and_repository() {
        let (voice, sing) = (Sources::pinned_voice(), Sources::pinned_sing());
        assert_eq!((sing.kind, &sing.program, &sing.repo), (Kind::Sing, &voice.program, &voice.repo));
        assert_eq!(sing.models[0].path, "SoulX-Singer-GGUF/soulx-singer-q8_0.gguf");
        assert_eq!(sing.extras.iter().map(|a| a.name.as_str()).collect::<Vec<_>>(), ["cmudict.dict", "singer.mp3", "singer.json"]);
        assert!(sing.extras.iter().all(|a| a.url.starts_with("https://raw.githubusercontent.com/") && a.sha256.len() == 64));
        let dir = tempfile::tempdir().unwrap();
        let (v, s) = (DeviceSound::voice(dir.path().to_path_buf(), quiet()), DeviceSound::sing(dir.path().to_path_buf(), quiet()));
        assert_eq!(v.server_path(), s.server_path());
        // Taking singing off leaves the voice changer's model.
        for f in v.sources.models.iter().chain(&s.sources.models) {
            let p = v.model_path(f);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(p, b"x").unwrap();
        }
        assert_eq!(s.remove()["ok"], true);
        assert!(v.model_path(&v.sources.models[0]).is_file());
        assert!(!s.model_path(&s.sources.models[0]).exists());
        assert_eq!(v.remove()["ok"], true);
        assert!(!dir.path().exists());
    }

    #[test]
    fn the_voice_changer_is_pinned_apart_too() {
        let s = Sources::pinned_voice();
        assert_eq!(s.kind, Kind::Voice);
        assert_eq!(s.repo, "audio-cpp/SoulX-Singer-GGUF");
        assert_eq!(s.models[0].path, "SoulX-Singer-SVC-GGUF/soulx-singer-svc-q8_0.gguf");
        assert!(s.runtime.is_none());
        assert_eq!(s.complete(), cfg!(windows));
        assert_eq!(Kind::Voice.server(), format!("voice/audiocpp_cli{}", std::env::consts::EXE_SUFFIX));
    }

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
        let sources = Sources { kind: Kind::Sound, backend: Backend::Vulkan, program: None, runtime: None, hub: "http://127.0.0.1:9".into(), repo: "a/b".into(), models: vec![], extras: vec![] };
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
            kind: Kind::Sound,
            backend: Backend::Cuda12,
            program: Some(asset("mobius-sound.zip", "/release/mobius-sound.zip", &program)),
            runtime: Some(asset("cudart.zip", "/cuda/cudart.zip", &runtime)),
            hub: base.clone(),
            repo: "someone/sfx".into(),
            models: vec![
                RepoFile { path: MODEL.into(), size: model.len() as u64, sha256: Some(sha(&model)) },
                RepoFile { path: "moss-soundeffect-2.0.extras.gguf".into(), size: extras.len() as u64, sha256: Some(sha(&extras)) },
            ],
            extras: vec![],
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

    #[test]
    fn the_loop_models_are_pinned_and_sum_to_the_size_the_design_states() {
        let loops = Sources::pinned_loops();
        assert_eq!(loops.kind, Kind::Loop);
        assert_eq!(loops.repo, LOOP_REPO);
        let total: u64 = loops.models.iter().map(|f| f.size).sum();
        assert!((4_000_000_000..5_000_000_000).contains(&total), "{total}");
        assert!(loops.models.iter().all(|f| f.sha256.as_ref().is_some_and(|h| h.len() == 64)));
        assert!(Kind::Loop.server().starts_with("ace/ace-server"));
    }

    #[test]
    fn loops_share_the_program_with_sounds_and_each_goes_alone_on_remove() {
        let program = zip_of(&[
            (format!("moss/moss-tts-server{}", std::env::consts::EXE_SUFFIX).as_str(), b"#!/bin/sh\n"),
            (format!("ace/ace-server{}", std::env::consts::EXE_SUFFIX).as_str(), b"#!/bin/sh\n"),
        ]);
        let (sfx, dit) = (b"GGUF sfx".to_vec(), b"GGUF dit".to_vec());
        let base = serve(vec![
            ("/release/mobius-sound.zip".into(), program.clone()),
            ("/someone/sfx/resolve/main/moss-soundeffect-2.0.gguf".into(), sfx.clone()),
            ("/someone/ace/resolve/main/acestep-v15-turbo-Q8_0.gguf".into(), dit.clone()),
        ]);
        let zip = Asset { name: "mobius-sound.zip".into(), url: format!("{base}/release/mobius-sound.zip"), size: program.len() as u64, sha256: sha(&program) };
        let file = |path: &str, bytes: &[u8]| RepoFile { path: path.into(), size: bytes.len() as u64, sha256: Some(sha(bytes)) };
        let sounds = Sources { kind: Kind::Sound, backend: Backend::Vulkan, program: Some(zip.clone()), runtime: None, hub: base.clone(), repo: "someone/sfx".into(), models: vec![file(MODEL, &sfx)], extras: vec![] };
        let loops = Sources { kind: Kind::Loop, repo: "someone/ace".into(), models: vec![file("acestep-v15-turbo-Q8_0.gguf", &dit)], ..sounds.clone() };
        let dir = tempfile::tempdir().unwrap();
        let events = Arc::new(Mutex::new(Vec::<String>::new()));
        let heard = events.clone();
        let emit: crate::bridge::Emit = Arc::new(move |name: &str, _: Value| heard.lock().unwrap().push(name.to_owned()));
        let wait = |d: &DeviceSound| {
            let deadline = Instant::now() + Duration::from_secs(20);
            while d.busy.load(Ordering::Acquire) && Instant::now() < deadline {
                std::thread::sleep(Duration::from_millis(20));
            }
        };
        let sound = Arc::new(DeviceSound::serving(dir.path().join("sound"), quiet(), sounds));
        let looping = Arc::new(DeviceSound::serving(dir.path().join("sound"), emit, loops));
        assert_eq!(looping.status()["needs"], LOOP_NEEDS);
        sound.setup();
        wait(&sound);
        assert_eq!(sound.status()["state"], "ready", "{}", sound.status());
        // The program is here already: loops fetch only their model.
        assert_eq!(looping.status()["state"], "absent");
        looping.setup();
        wait(&looping);
        assert_eq!(looping.status()["state"], "ready", "{}", looping.status());
        assert!(events.lock().unwrap().iter().all(|e| e == "mobius:loop-device"));
        // Loops go alone; sounds stay. Then sounds go, and the program with them.
        assert!(looping.remove()["ok"].as_bool().unwrap());
        assert_eq!(looping.status()["state"], "absent");
        assert_eq!(sound.status()["state"], "ready");
        assert!(sound.remove()["ok"].as_bool().unwrap());
        assert!(!dir.path().join("sound").exists());
    }
}
