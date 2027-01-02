//! Listening on this computer, for free: `mobius-voice` (crates/mobius-voice) with Whisper and Silero VAD. Neither the
//! program nor the models are in the installer. When the person sets it up in Settings, Voice, Mobius downloads the
//! program for this computer and the models from its own `voice-0.1.0` prerelease (`.github/workflows/voice.yml`),
//! checks each file against the SHA-256 pinned below (never against anything fetched), and keeps them in Mobius's
//! folder. The program runs only while it's used: it is started on the first recording and stopped after a few idle
//! minutes, so its models don't hold memory.
//!
//! The window follows the download as `mobius:voice-device` events: `{ state, done, total, message, offline, model }`.

use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};
use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Where the models are published: a prerelease that is never Latest.
const RELEASE: &str = "https://github.com/BevActual/mobius/releases/download/voice-0.3.1/";
/// Where the program is published. It can be newer than the models: a later voice release republishes the models
/// from upstream, whose bytes may have changed since they were pinned here, so they stay on the release above.
const PROGRAM_RELEASE: &str = "https://github.com/BevActual/mobius/releases/download/voice-0.8.3/";
/// Where the models added in voice 0.4.0 (Moonshine and Supertonic) are published.
const RELEASE_0_4: &str = "https://github.com/BevActual/mobius/releases/download/voice-0.4.0/";
/// Where the files added in voice 0.5.0 (Chatterbox Nano and the Studio voice described for it) are published.
const RELEASE_0_5: &str = "https://github.com/BevActual/mobius/releases/download/voice-0.5.0/";
/// Where the voices made from a description are published.
const RELEASE_0_6: &str = "https://github.com/BevActual/mobius/releases/download/voice-0.6.0/";
/// Where the voice designer is published.
const RELEASE_0_7: &str = "https://github.com/BevActual/mobius/releases/download/voice-0.7.0/";
/// Where Nano's quicker, lighter files are published.
const RELEASE_0_8: &str = "https://github.com/BevActual/mobius/releases/download/voice-0.8.0/";
/// Where the quicker step of Mobius's voice is published.
const RELEASE_0_8_2: &str = "https://github.com/BevActual/mobius/releases/download/voice-0.8.2/";
/// The program for each computer and its SHA-256, from the workflow's run.
const PROGRAMS: &[(&str, &str, &str)] = &[
    ("windows-x86_64", "mobius-voice-0.8.3-x86_64-pc-windows-msvc.gz", "b1fbbcf098ed3b5f097a4702146d6d34674bae2d7ea23d8e002fb01e38baddd2"),
    ("macos-aarch64", "mobius-voice-0.8.3-aarch64-apple-darwin.gz", "63c40bf7e485b0fac7c0c97a28bf5550371a0dc4206d12f5ffa9c8a43e4e4e9a"),
];
/// The name it is kept under: a new version is a new file, so an old build is never run by mistake.
const PROGRAM: &str = "mobius-voice-0.8.3";
/// A file of a model: its name in the release, its size and its SHA-256 (the same bytes as sherpa-onnx's asr-models).
struct File {
    name: &'static str,
    size: u64,
    sha: &'static str,
}

/// A file published in a later release than `RELEASE`.
struct Later {
    release: &'static str,
    file: File,
}
const VAD: File = File { name: "silero_vad.onnx", size: 643_854, sha: "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6" };
/// The Whisper models to choose from: (`listenModel`, encoder, decoder, tokens). The English ones only, for now.
const WHISPER: &[(&str, File, File, File)] = &[
    (
        "base.en",
        File { name: "whisper-base.en-encoder.int8.onnx", size: 29_120_534, sha: "ef6b936f4c9b1d90a3b68634b60c4ed8576b26172b33c2535ec0e933c9edb823" },
        File { name: "whisper-base.en-decoder.int8.onnx", size: 130_669_978, sha: "f7162ad6db2dbef16cfaeaa7f945b9d7dd9c1b8d472f6aca82f2273d185e4d41" },
        File { name: "whisper-base.en-tokens.txt", size: 835_554, sha: "306cd27f03c1a714eca7108e03d66b7dc042abe8c258b44c199a7ed9838dd930" },
    ),
    (
        "small.en",
        File { name: "whisper-small.en-encoder.int8.onnx", size: 112_442_483, sha: "8bdac288f369aa94ee2194059238c465ed82ea9d47ee8fa4a8c0a891873e462f" },
        File { name: "whisper-small.en-decoder.int8.onnx", size: 262_223_042, sha: "710ccf890e10f3faa15f51ec346081a2723c9f3adb6e4da81c6573a5a6f877fb" },
        File { name: "whisper-small.en-tokens.txt", size: 835_554, sha: "306cd27f03c1a714eca7108e03d66b7dc042abe8c258b44c199a7ed9838dd930" },
    ),
];
/// The accurate listener: Parakeet TDT 0.6B v3 int8 (NVIDIA, CC-BY-4.0), as sherpa-onnx exports it. 25 European
/// languages, found by itself. (encoder, decoder, joiner, tokens)
pub const PARAKEET_MODEL: &str = "parakeet-v3";
const PARAKEET: [File; 4] = [
    File { name: "parakeet-v3-encoder.int8.onnx", size: 652_282_294, sha: "1afbe69c1ffdabee94755f42e4daf1d93549131a3da11356bda84fcef0f2c479" },
    File { name: "parakeet-v3-decoder.int8.onnx", size: 11_845_274, sha: "0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5" },
    File { name: "parakeet-v3-joiner.int8.onnx", size: 6_355_277, sha: "cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98" },
    File { name: "parakeet-v3-tokens.txt", size: 93_939, sha: "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d" },
];
/// The quick listener: Moonshine v2 English (Moonshine AI, MIT), quantised as sherpa-onnx exports it. Its work grows
/// with the length of what was said, where Whisper always works on a 30-second window: in the timing on 123
/// recordings (docs/design/voice-models.md) it wrote a sentence down about four times sooner than Whisper base.en
/// with less memory, and its published accuracy is better than Whisper small.en's. (encoder, merged decoder, tokens)
pub const MOONSHINE_MODEL: &str = "moonshine";
const MOONSHINE: [Later; 3] = [
    Later { release: RELEASE_0_4, file: File { name: "moonshine-encoder_model.ort", size: 31_326_816, sha: "7c66495948d0d08ec1af454cd4b5514862ae6511e94712a60e6d83eaec8dc8cf" } },
    Later { release: RELEASE_0_4, file: File { name: "moonshine-decoder_model_merged.ort", size: 109_424_400, sha: "d9d7b333af34bc552580576ddcf248a1c6c839e0d3b43b09afb9376ed009899d" } },
    Later { release: RELEASE_0_4, file: File { name: "moonshine-tokens.txt", size: 549_350, sha: "2870d843e14c1e187bf1913a521562a63b53933814bd7f2145120468f494a049" } },
];
/// The light voice: Supertonic 3 (Supertone; MIT code, OpenRAIL-M weights), int8. About half Kokoro's memory, as
/// quick, 31 languages, ten voices. (duration, text encoder, estimator, vocoder, settings, letter table, voices)
pub const SUPERTONIC_MODEL: &str = "supertonic";
const SUPERTONIC: [Later; 7] = [
    Later { release: RELEASE_0_4, file: File { name: "supertonic-duration_predictor.int8.onnx", size: 3_700_147, sha: "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db" } },
    Later { release: RELEASE_0_4, file: File { name: "supertonic-text_encoder.int8.onnx", size: 36_416_150, sha: "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff" } },
    Later { release: RELEASE_0_4, file: File { name: "supertonic-vector_estimator.int8.onnx", size: 78_400_833, sha: "20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd" } },
    Later { release: RELEASE_0_4, file: File { name: "supertonic-vocoder.int8.onnx", size: 25_991_073, sha: "e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152" } },
    Later { release: RELEASE_0_4, file: File { name: "supertonic-tts.json", size: 8_253, sha: "42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09" } },
    Later { release: RELEASE_0_4, file: File { name: "supertonic-unicode_indexer.bin", size: 262_144, sha: "8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30" } },
    Later { release: RELEASE_0_4, file: File { name: "supertonic-voice.bin", size: 517_168, sha: "67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8" } },
];
/// Supertonic's ten voices: Mobius's name, its number in the model, and what it is called in Settings.
pub const SUPERTONIC_VOICES: &[(&str, i32)] = &[
    ("st_f1", 0), ("st_f2", 1), ("st_f3", 2), ("st_f4", 3), ("st_f5", 4), ("st_m1", 5), ("st_m2", 6), ("st_m3", 7), ("st_m4", 8), ("st_m5", 9),
];
/// Supertonic's voice when none is chosen.
pub const SUPERTONIC_DEFAULT: &str = "st_f2";

/// Mobius's voice: Chatterbox Nano (Resemble AI, MIT) speaking in the Studio voice, with tags (`[laugh]`, `[pause]`,
/// …) and the voice box (`speakTune`). Its graphs with their weights, its word list, and the Studio voice as Nano
/// describes it, so the speech encoder never needs downloading for it. About 365 MB on disk, 200 to 500 MB of memory.
pub const NANO_MODEL: &str = "nano";
const NANO: [Later; 12] = [
    Later { release: RELEASE_0_8, file: File { name: "nano-embeddings.f16", size: 87_304_704, sha: "bcd7b35ae4f206932e2491cb60b42ebb80f6d8facfdb53ba7d7449ad00a3237b" } },
    Later { release: RELEASE_0_8, file: File { name: "nano-language.onnx", size: 628_673, sha: "7c48278dad1c907cae6a400ab0c21b913715ae50f16d73d893a3adb269033202" } },
    Later { release: RELEASE_0_8, file: File { name: "nano-before.onnx", size: 477_345, sha: "1e134e0fd4db047e56cc3ba623def9f58b9f0caf328c2129c6842d83100307fb" } },
    Later { release: RELEASE_0_8, file: File { name: "nano-step.onnx", size: 1_488_016, sha: "b1027729893fe51c3333549099b77f8012d0d00478bf9cc52ffbe6e5199e95ff" } },
    Later { release: RELEASE_0_8, file: File { name: "nano-after.onnx", size: 315_366, sha: "2504aee492779c5b9cd70ae206b71e074d7bc3890ff77bf0de6ecd0306e80f8e" } },
    Later { release: RELEASE_0_8, file: File { name: "nano-weights.bin", size: 251_756_032, sha: "b06fd63fcf649e975cb742f244322ca13e0cbae35992b194712cf958ee29d6c8" } },
    Later { release: RELEASE_0_5, file: File { name: "nano-tokenizer.json", size: 3_562_272, sha: "3f04e34bea22f9144d1a19151154095bc9ce0430bf421304f5797e716288a906" } },
    Later { release: RELEASE_0_5, file: File { name: "nano-studio.nanovoice", size: 468_860, sha: "3282d75f076476ebef65d35005a523c04a053c26dfe728aaf35d305f1acad6cf" } },
    Later { release: RELEASE_0_5, file: File { name: "nano-mood-calm.nanovoice", size: 468_860, sha: "c2667beb3bcf2f8b2d1fd350aa11e1bbc31322689807dba87fb5f74a7df9a711" } },
    Later { release: RELEASE_0_5, file: File { name: "nano-mood-excited.nanovoice", size: 468_860, sha: "239e9acd919399eda939fdbf880b2a589346d67a0104e6c16f2d13b1e731b675" } },
    Later { release: RELEASE_0_5, file: File { name: "nano-mood-friendly.nanovoice", size: 468_860, sha: "81592a40f4e8e5b5a836ac2e9d05c6f213273f1808ecf043203b104dc4ffb9b2" } },
    Later { release: RELEASE_0_5, file: File { name: "nano-mood-serious.nanovoice", size: 468_860, sha: "67412df990272b94f8f8de8c0a0df201f81cf0a62c81f500a37ff5f779907cf5" } },
];
/// `nano-step.onnx` made to do the voice's own five seconds once and not for every line (voice 0.8.2): short lines take
/// about half the time. The voice speaks without it too, and a program from before 0.8.2 can't read it.
const NANO_QUICK: Later = Later { release: RELEASE_0_8_2, file: File { name: "nano-step-quick.onnx", size: 1_387_136, sha: "0f9e64b77ded46589bd538679c8073a965b4ad548b76730eca77365adf7fdd5f" } };
/// What the voice ran from before 0.8.0: a computer that has these had the voice set up, so it gets the new files by
/// itself, and these go.
const NANO_BEFORE: [&str; 3] = ["nano-embed_tokens_fp16.onnx", "nano-language_model_q4f16.onnx", "nano-conditional_decoder_q4.onnx"];
/// The Studio voice's moods, by the name Settings saves (`speakTune.mood`), each one of `NANO`'s files.
pub const NANO_MOODS: [&str; 4] = ["calm", "excited", "friendly", "serious"];
/// Base voices for Mobius's voice to start from or blend in: Kokoro's English voices (Apache-2.0) reading one line, and
/// voices made from a written description, each described for Nano by the Voice workflow. Nano speaks in each about as closely as a stranger would guess (CAM++
/// match 0.40-0.80 with Kokoro's own); the traits are rough words for picking one from a description.
/// Nano speaks American whoever it copies: an accent detector heard Kokoro's seven British voices as British in Kokoro
/// and as North American in Nano (docs/design/voice-models.md), so no voice here is called by an accent.
pub struct BaseVoice {
    pub id: &'static str,
    pub label: &'static str,
    pub woman: bool,
    /// Made from a written description (crates/mobius-voice/voices), not from one of Kokoro's voices.
    pub designed: bool,
    pub traits: &'static str,
    file: File,
}
pub const NANO_VOICES: [BaseVoice; 34] = [
    BaseVoice { id: "af_heart", label: "Heart", woman: true, designed: false, traits: "warm", file: File { name: "nano-voice-af_heart.nanovoice", size: 468_860, sha: "9711ae70ca3a902ae822fa79b344ebc70173a054067f8bb1e885dba8eb55439c" } },
    BaseVoice { id: "af_bella", label: "Bella", woman: true, designed: false, traits: "bright lively", file: File { name: "nano-voice-af_bella.nanovoice", size: 468_860, sha: "4fa4cfd5971e3c8e8b4e6aac342d9b4e5109835aaa20db93bffca8329caab8bc" } },
    BaseVoice { id: "af_nicole", label: "Nicole", woman: true, designed: false, traits: "soft breathy", file: File { name: "nano-voice-af_nicole.nanovoice", size: 468_860, sha: "eff5a1a39115b2cfde41d7c5b39e562f9b00468a359f1c8d906a5d9bad29d118" } },
    BaseVoice { id: "af_sarah", label: "Sarah", woman: true, designed: false, traits: "clear mature", file: File { name: "nano-voice-af_sarah.nanovoice", size: 468_860, sha: "ec531ff028cc9b05305ebbea82a1bc6a2785ce3398d943cf429ecbf676ff66c8" } },
    BaseVoice { id: "af_sky", label: "Sky", woman: true, designed: false, traits: "light young", file: File { name: "nano-voice-af_sky.nanovoice", size: 468_860, sha: "d93ef9011c6ef30f3513dd2df3ba324b7fc437ed52e1d5ca5cda6d27b373befb" } },
    BaseVoice { id: "af_nova", label: "Nova", woman: true, designed: false, traits: "crisp professional", file: File { name: "nano-voice-af_nova.nanovoice", size: 468_860, sha: "c968dcbad9e1e952d07d9f572c0669fd89c2bfe31aade6f36166b46a1a8398a2" } },
    BaseVoice { id: "am_michael", label: "Michael", woman: false, designed: false, traits: "warm friendly", file: File { name: "nano-voice-am_michael.nanovoice", size: 468_860, sha: "545eeb622fc2be23111f67cf1c90ee9319dce17af5bb2cf960bfe91948f137d8" } },
    BaseVoice { id: "am_fenrir", label: "Fenrir", woman: false, designed: false, traits: "strong", file: File { name: "nano-voice-am_fenrir.nanovoice", size: 468_860, sha: "02b52b2638dbf5731c560f105e4d32eeb74458db541c548c2fe6fde1e6354e83" } },
    BaseVoice { id: "am_puck", label: "Puck", woman: false, designed: false, traits: "lively young", file: File { name: "nano-voice-am_puck.nanovoice", size: 468_860, sha: "609d9b56b8af5d9057e49c41f7d3211fb2734c52fb32687e93a3f3570e272ede" } },
    BaseVoice { id: "am_echo", label: "Echo", woman: false, designed: false, traits: "soft calm", file: File { name: "nano-voice-am_echo.nanovoice", size: 468_860, sha: "7f8489805faf216b0ce08f0db79cdf8b9de381c8713af8054adc604685e5a5f3" } },
    BaseVoice { id: "am_onyx", label: "Onyx", woman: false, designed: false, traits: "deep low", file: File { name: "nano-voice-am_onyx.nanovoice", size: 468_860, sha: "2c46e302f633b504dab5b4506d50bc808317d1efd454f3027273fe86e7db2307" } },
    BaseVoice { id: "am_eric", label: "Eric", woman: false, designed: false, traits: "plain professional", file: File { name: "nano-voice-am_eric.nanovoice", size: 468_860, sha: "47104960e4d8ca65eb72c7785d7422ef64014af1a650e9c8446b22c52ca7dac7" } },
    BaseVoice { id: "bf_emma", label: "Emma", woman: true, designed: false, traits: "warm", file: File { name: "nano-voice-bf_emma.nanovoice", size: 468_860, sha: "65533246c15be034eb3de4412368906c672bed7f501b8180ac51e1576871d49b" } },
    BaseVoice { id: "bf_isabella", label: "Isabella", woman: true, designed: false, traits: "clear polished", file: File { name: "nano-voice-bf_isabella.nanovoice", size: 468_860, sha: "7e1e491d95f4d0458e88b257e726b0cf23221756fe7d9ff713cd9c14ae9ddd53" } },
    BaseVoice { id: "bf_lily", label: "Lily", woman: true, designed: false, traits: "soft young", file: File { name: "nano-voice-bf_lily.nanovoice", size: 468_860, sha: "d5325383fd1a1f92d50d517241e1d5d731d708354e02b78cecc3f69bb65f0426" } },
    BaseVoice { id: "bm_george", label: "George", woman: false, designed: false, traits: "deep mature", file: File { name: "nano-voice-bm_george.nanovoice", size: 468_860, sha: "c7e63be2b3ef454d287f25212cdca036912a9491b4d2607c6bf99127636d1dad" } },
    BaseVoice { id: "bm_fable", label: "Fable", woman: false, designed: false, traits: "storyteller lively", file: File { name: "nano-voice-bm_fable.nanovoice", size: 468_860, sha: "cd4ffd3b13b52be72014ea4071c51266680e460b59052d5d70c834bc8089a322" } },
    BaseVoice { id: "bm_lewis", label: "Lewis", woman: false, designed: false, traits: "deep calm", file: File { name: "nano-voice-bm_lewis.nanovoice", size: 468_860, sha: "11408665d7e918b628c6c47cbe7b93ae56aba77ebacd6807b3d8bba8dd102ff1" } },
    BaseVoice { id: "bm_daniel", label: "Daniel", woman: false, designed: false, traits: "calm professional", file: File { name: "nano-voice-bm_daniel.nanovoice", size: 468_860, sha: "3fefb96385d9da0f1bcc3b44c43dfa8312f60874dbb9e96590b53fa67faa9ca1" } },
    BaseVoice { id: "rose", label: "Rose", woman: true, designed: true, traits: "grandmother grandma elderly", file: File { name: "nano-voice-rose.nanovoice", size: 468_860, sha: "bcce66b3b97a0dbee2f4735a03d86670a211698579a1c61b54008f3d35d478ca" } },
    BaseVoice { id: "zoe", label: "Zoe", woman: true, designed: true, traits: "bubbly", file: File { name: "nano-voice-zoe.nanovoice", size: 468_860, sha: "d1d9a59b5ae17be4af06ed6878d3a169ecefc1ff22a0858386af94f3fd049fdb" } },
    BaseVoice { id: "luna", label: "Luna", woman: true, designed: true, traits: "whisper whispering whispery breathy", file: File { name: "nano-voice-luna.nanovoice", size: 468_860, sha: "c9edeb90b00c0a06998bd7ba575cd83826ecfc81c7d973b9022e93de0e7654a5" } },
    BaseVoice { id: "claire", label: "Claire", woman: true, designed: true, traits: "news anchor newsreader", file: File { name: "nano-voice-claire.nanovoice", size: 468_860, sha: "f63bc809764c16bb98dc36b3bf5bb65b5415477853812cdbf29aa43655046426" } },
    BaseVoice { id: "serena", label: "Serena", woman: true, designed: true, traits: "meditation", file: File { name: "nano-voice-serena.nanovoice", size: 468_860, sha: "1c2abf5f5d8151c18d714282efd3733bcf34123c17ffb5ba25b14b22b8132d94" } },
    BaseVoice { id: "pip", label: "Pip", woman: true, designed: true, traits: "playful curious", file: File { name: "nano-voice-pip.nanovoice", size: 468_860, sha: "29912be85893888dd290ee58c0826b05d39e6103cef0684f0d057f75f26e0cfb" } },
    BaseVoice { id: "walter", label: "Walter", woman: false, designed: true, traits: "storyteller grandfather grandpa elderly old", file: File { name: "nano-voice-walter.nanovoice", size: 468_860, sha: "8ae27e4677922be99244c6e6c9dd649c71834e1b1e7aa10ea4d37daf15033860" } },
    BaseVoice { id: "victor", label: "Victor", woman: false, designed: true, traits: "narrator documentary cinematic", file: File { name: "nano-voice-victor.nanovoice", size: 468_860, sha: "24c6dec832157ae00ee217e6dea1e1aeda8ddd4c1307d1a48c3d2ea56699073d" } },
    BaseVoice { id: "miles", label: "Miles", woman: false, designed: true, traits: "late-night velvety smooth", file: File { name: "nano-voice-miles.nanovoice", size: 468_860, sha: "769a67c4478b23acf7857cb7361e9ad47445ecb6cc6be50ef9ffeb3a1edb7ea6" } },
    BaseVoice { id: "theo", label: "Theo", woman: false, designed: true, traits: "professor academic thoughtful", file: File { name: "nano-voice-theo.nanovoice", size: 468_860, sha: "8593947c795b2660cd87fb2dd0236bb2ffbade31fc9fa3559f7f296673eb843b" } },
    BaseVoice { id: "hank", label: "Hank", woman: false, designed: true, traits: "gruff rough weathered sailor", file: File { name: "nano-voice-hank.nanovoice", size: 468_860, sha: "a8ac060a3020339b2d1a042bd900c95869ef4ca634d393a6360e0e4c148c4a04" } },
    BaseVoice { id: "edmund", label: "Edmund", woman: false, designed: true, traits: "butler proper", file: File { name: "nano-voice-edmund.nanovoice", size: 468_860, sha: "1e380670a4ae559fb4f5ffcee7a36c495d7336d2ab66daa99325088aa252f6e0" } },
    BaseVoice { id: "marcus", label: "Marcus", woman: false, designed: true, traits: "coach motivating encouraging", file: File { name: "nano-voice-marcus.nanovoice", size: 468_860, sha: "6c25717a563c7a8b60fac7e2e4ec77db033d1b1f0c502f48ff726e6f592325ea" } },
    BaseVoice { id: "ben", label: "Ben", woman: false, designed: true, traits: "cheerful helpful easygoing", file: File { name: "nano-voice-ben.nanovoice", size: 468_860, sha: "f83af4fd3082e69640a4df3019cb17aabf1ca09fd2582e0cb226794ed6320a43" } },
    BaseVoice { id: "toby", label: "Toby", woman: false, designed: true, traits: "nerdy teen teenage teenager awkward", file: File { name: "nano-voice-toby.nanovoice", size: 468_860, sha: "fe70a4a7ac68c056f639fad2360194c3f0e456bb71662103f24f88d72f0c6e64" } },
];

/// Hears a recording as a voice Nano can speak in: Nano's speech encoder, only for making a voice from the person's own
/// recording (`voice_from`), so it is a download of its own.
pub const NANO_ENCODER_MODEL: &str = "nano-encoder";
const NANO_ENCODER: Later = Later { release: RELEASE_0_6, file: File { name: "nano-speech_encoder_q4f16.onnx", size: 177_439_811, sha: "506537da1a877e76ab55353e01276d9b073ec4efc385349babd3cc5af789a8fc" } };
/// Makes a new voice from a written description: Qwen3-TTS 1.7B VoiceDesign (Apache-2.0), as scripts/voice-designer.py
/// makes it smaller for the Voice workflow. It reads one line as described and Nano copies that voice (`make_voice`), so
/// it needs Nano's speech encoder too, and nothing of it is loaded while Mobius speaks.
pub const DESIGNER_MODEL: &str = "designer";
const DESIGNER: [Later; 5] = [
    Later { release: RELEASE_0_7, file: File { name: "design-text.onnx", size: 204_600_225, sha: "556d32d2abcfe3c7edbedcf755c75b61d2105bc63aee184927b4e3d59882617a" } },
    Later { release: RELEASE_0_7, file: File { name: "design-speaker.onnx", size: 930_180_535, sha: "faa163183899c724a8159bd62ce0c31b450f33a12460f140a4712cc8b0874eb1" } },
    Later { release: RELEASE_0_7, file: File { name: "design-detail.onnx", size: 157_801_097, sha: "07802d3b97f20cac055528189b9b62b1e075c5847a79487ce09f4e62981126bc" } },
    Later { release: RELEASE_0_7, file: File { name: "design-sound.onnx", size: 126_028_048, sha: "ad42fbd9deeddce38ac2dad15ea155753aab1bf615dd0ce2c0e5f0b9971dbee7" } },
    Later { release: RELEASE_0_7, file: File { name: "design-tokenizer.json", size: 4_754_883, sha: "5e1530226c2b1a50e442d05aadd77739691d6b300e9602946bd657a762ff3b22" } },
];
/// What a new voice reads for Nano to copy, the line the base voices were made from: about eight seconds, with a list
/// and a question in it.
const DESIGN_LINE: &str = "Good morning. I've looked through your calendar, and it's a quiet day: one call at eleven, then nothing until the team review at four. Shall I hold your messages until then?";
/// What a voice just made says, so it can be judged before it is kept.
const MADE_LINE: &str = "You have two new messages. Shall I read them to you?";
/// A voice made here, by its name in `speakVoice`: this, then what `voice_from` or `make_voice` called it.
const MINE: &str = "nano:mine-";

/// The voices on this computer, in the order one speaks for another that isn't set up.
const SPEAK_FAMILIES: [&str; 3] = [NANO_MODEL, SUPERTONIC_MODEL, SPEAK_MODEL];

/// Mobius's voice, by name: the Studio voice, which Nano speaks in unless another is chosen (`nano:<base voice>`).
pub const NANO_VOICE: &str = "mobius";

/// Telling the voices in a meeting apart: pyannote segmentation-3.0 int8 (MIT) and 3D-Speaker's CAM++ English voice
/// print (Apache-2.0). (segmentation, voice print)
pub const SPEAKERS_MODEL: &str = "speakers";
const SPEAKERS: [File; 2] = [
    File { name: "speakers-pyannote-segmentation.int8.onnx", size: 1_540_506, sha: "d582f4b4c6b48205de7e0643c57df0df5615a3c176189be3fc461e9d18827b5d" },
    File { name: "speakers-campplus-en.onnx", size: 29_596_979, sha: "98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5" },
];
/// Speaking: Kokoro-82M v1.0 and misaki's American and British word lists (all Apache-2.0), the same bytes as
/// sherpa-onnx's kokoro-multi-lang-v1_0. The full-size model, not int8: on Andrew's PC it spoke about three times
/// sooner (0.7-1.8 s a sentence against 2.1-5.3 s), int8's arithmetic being slower on a desktop processor.
pub const SPEAK_MODEL: &str = "kokoro";
const KOKORO: [File; 5] = [
    File { name: "kokoro-model.onnx", size: 325_560_556, sha: "b40f62b166ac8164b0627ef48a0b358eda0985e272fb03ef5252e7206305da11" },
    File { name: "kokoro-voices.bin", size: 28_200_960, sha: "1c5a5b983d3d50d8586d437a51f3faa2da7919ce76a013c081e65671a3447c29" },
    File { name: "kokoro-tokens.txt", size: 687, sha: "6ebb6bb288f20f3ae8d004d3c2ca27697da27c037d75e81a60e2a6a663f95425" },
    File { name: "kokoro-lexicon-us-en.txt", size: 5_956_885, sha: "7daaab53a181be9885b853a8582bf1838186317e5dadacbcef9c426d6fa0da14" },
    File { name: "kokoro-lexicon-gb-en.txt", size: 6_366_635, sha: "c4cbb37316f62210dff52718a7afcaae24f50c032cc75ab47ae67b831d1049e7" },
];
/// The English voices offered: Kokoro's name (as a Kokoro server takes it too), its number in the model, and whether
/// it speaks British English (read with the British word list).
pub const VOICES: &[(&str, i32, bool)] = &[
    ("af_heart", 3, false), ("af_bella", 2, false), ("af_nicole", 6, false), ("am_michael", 16, false), ("am_fenrir", 14, false),
    ("bf_emma", 21, true), ("bf_isabella", 22, true), ("bm_george", 26, true), ("bm_fable", 25, true),
];
/// The voice when none is chosen.
pub const DEFAULT_VOICE: &str = "af_heart";

/// The model chosen when none is: Moonshine, quick enough for dictation and Talk on any computer.
pub const DEFAULT_MODEL: &str = MOONSHINE_MODEL;
/// The program is stopped once it has had nothing to do for this long, so its memory comes back. Turning Talk on
/// loads it again ahead of the first sentence (`warm`).
const IDLE: Duration = Duration::from_secs(2 * 60);
/// The longest one recording may take to write down before the program is stopped.
const ANSWER_WITHIN: Duration = Duration::from_secs(5 * 60);
/// Larger than any file here (the largest is the voice designer's speaker, about 930 MB); a download past this is stopped.
const MAX_BYTES: u64 = 1024 * 1024 * 1024;
const EVENT: &str = "mobius:voice-device";

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Whether listening on this computer can be set up here at all: there is a build of the program for it.
#[must_use]
pub fn available() -> bool {
    program_build().is_some()
}

fn program_build() -> Option<(&'static str, &'static str)> {
    let key = format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH);
    PROGRAMS.iter().find(|(k, _, _)| *k == key).map(|(_, file, sha)| (*file, *sha))
}

fn whisper(model: &str) -> Option<&'static (&'static str, File, File, File)> {
    WHISPER.iter().find(|(m, ..)| *m == model)
}

/// Every file a model needs: a listening model with the speech detector, a voice, or the speaker models. None for a
/// name Mobius doesn't know.
fn files(model: &str) -> Vec<&'static File> {
    match model {
        SPEAK_MODEL => KOKORO.iter().collect(),
        SUPERTONIC_MODEL => SUPERTONIC.iter().map(|l| &l.file).collect(),
        NANO_MODEL => NANO.iter().map(|l| &l.file).chain([&NANO_QUICK.file]).chain(NANO_VOICES.iter().map(|v| &v.file)).collect(),
        NANO_ENCODER_MODEL => vec![&NANO_ENCODER.file],
        DESIGNER_MODEL => DESIGNER.iter().map(|l| &l.file).chain([&NANO_ENCODER.file]).collect(),
        SPEAKERS_MODEL => SPEAKERS.iter().collect(),
        PARAKEET_MODEL => std::iter::once(&VAD).chain(PARAKEET.iter()).collect(),
        MOONSHINE_MODEL => std::iter::once(&VAD).chain(MOONSHINE.iter().map(|l| &l.file)).collect(),
        _ => whisper(model).map_or_else(Vec::new, |(_, e, d, t)| vec![&VAD, e, d, t]),
    }
}

/// The first program that reads Mobius's voice from its files of now, and not from `NANO_BEFORE`.
const NANO_CHANGED: [u32; 3] = [0, 8, 0];

/// The version in a program's file name, "mobius-voice-0.5.1.exe".
fn program_version(path: &Path) -> [u32; 3] {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    let mut numbers = name.trim_start_matches("mobius-voice-").split('.').map(|n| n.parse().unwrap_or(0));
    [(); 3].map(|()| numbers.next().unwrap_or(0))
}

/// The files a model can't work without. Mobius's voice speaks without its quicker step (slower) and its base voices: one
/// not here yet is read in the Studio voice, so a later Mobius can add voices without anyone setting the voice up again (`update_program`).
fn needed(model: &str) -> Vec<&'static File> {
    if model == NANO_MODEL { NANO.iter().map(|l| &l.file).collect() } else { files(model) }
}

/// The release a file is published in, when it is a later one than `RELEASE`.
fn later_release(name: &str) -> Option<&'static str> {
    MOONSHINE.iter().chain(SUPERTONIC.iter()).chain(NANO.iter()).chain([&NANO_QUICK, &NANO_ENCODER]).chain(DESIGNER.iter()).find(|l| l.file.name == name).map(|l| l.release).or_else(|| NANO_VOICES.iter().find(|v| v.file.name == name).map(|v| if v.designed { RELEASE_0_6 } else { RELEASE_0_5 }))
}

/// Whether `model` is one Mobius listens with.
#[must_use]
pub fn is_listen_model(model: &str) -> bool {
    model == PARAKEET_MODEL || model == MOONSHINE_MODEL || whisper(model).is_some()
}

/// Every model Mobius listens with, quickest first.
pub const LISTEN_MODELS: [&str; 4] = [MOONSHINE_MODEL, "base.en", "small.en", PARAKEET_MODEL];

/// The voice family a voice name belongs to (`SPEAK_MODEL` for Kokoro, `SUPERTONIC_MODEL`), and its number. An empty
/// or unknown name is the default voice of `default_model`.
#[must_use]
pub fn voice_of(name: &str, default_model: &str) -> (&'static str, &'static str, i32) {
    if name == NANO_VOICE || (name.is_empty() && default_model == NANO_MODEL) || (name.starts_with("nano:") && !NANO_VOICES.iter().any(|v| name[5..] == *v.id)) {
        return (NANO_MODEL, NANO_VOICE, 0);
    }
    if let Some((n, v)) = name.strip_prefix("nano:").and_then(|id| NANO_VOICES.iter().enumerate().find(|(_, v)| v.id == id)) {
        return (NANO_MODEL, v.id, i32::try_from(n + 1).unwrap_or(0));
    }
    if let Some((n, sid)) = SUPERTONIC_VOICES.iter().find(|(n, _)| *n == name) {
        return (SUPERTONIC_MODEL, n, *sid);
    }
    if let Some((n, sid, _)) = VOICES.iter().find(|(n, ..)| *n == name) {
        return (SPEAK_MODEL, n, *sid);
    }
    if default_model == SUPERTONIC_MODEL {
        (SUPERTONIC_MODEL, SUPERTONIC_DEFAULT, SUPERTONIC_VOICES.iter().find(|(n, _)| *n == SUPERTONIC_DEFAULT).map_or(1, |(_, s)| *s))
    } else {
        (SPEAK_MODEL, DEFAULT_VOICE, VOICES.iter().find(|(n, ..)| *n == DEFAULT_VOICE).map_or(3, |(_, s, _)| *s))
    }
}

/// About what the packed program takes to download (it is counted before its size is known).
const PROGRAM_BYTES: u64 = 15 * 1024 * 1024;

/// The slowest connection a download is waited for, in bytes a second (256 KB/s).
const SLOWEST: u64 = 256 * 1024;

/// How long a file's whole download may take: ureq's body timeout covers all of it, not a pause, so it grows with the
/// file. A minute, and the file at the slowest connection: Parakeet's 652 MB encoder gets about 43 minutes.
fn body_time(size: u64) -> Duration {
    Duration::from_secs(60 + size / SLOWEST)
}

/// `text` without tags in square brackets (`[laugh]`, `[long pause]`), which only Nano reads: for the other voices.
#[must_use]
pub fn without_tags(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(open) = rest.find('[') {
        out.push_str(&rest[..open]);
        let after = &rest[open + 1..];
        match after.find(']') {
            // A Markdown link's text ([text](address)) is words, not a tag.
            Some(close) if close <= 24 && after[..close].chars().all(|c| c.is_alphabetic() || c == ' ') && !after[close + 1..].starts_with('(') => rest = &after[close + 1..],
            _ => {
                out.push('[');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// What a model takes on disk, with the speech detector; the program comes on top.
#[must_use]
pub fn model_bytes(model: &str) -> u64 {
    files(model).iter().map(|f| f.size).sum::<u64>()
}

/// What listening on this computer is doing.
#[derive(Debug, Clone, PartialEq)]
pub enum State {
    /// Not set up (or not this model).
    Absent,
    Downloading { done: u64, total: u64 },
    Ready,
    /// Setting up failed. `offline` when the computer couldn't reach GitHub at all: try again later.
    Failed { message: String, offline: bool },
}

impl State {
    fn to_json(&self, model: &str) -> Value {
        let mut v = match self {
            State::Absent => json!({ "state": "absent" }),
            State::Downloading { done, total } => json!({ "state": "downloading", "done": done, "total": total }),
            State::Ready => json!({ "state": "ready" }),
            State::Failed { message, offline } => json!({ "state": "failed", "message": message, "offline": offline }),
        };
        v["model"] = json!(model);
        v["available"] = json!(available());
        v["bytes"] = json!(model_bytes(model));
        v
    }
}

/// The program while it runs: which one, its input, its answers as they come, and when it was last asked.
struct Running {
    program: PathBuf,
    child: Child,
    input: ChildStdin,
    answers: Receiver<String>,
    used: Instant,
}

pub struct DeviceVoice {
    dir: PathBuf,
    release: String,
    program: Option<(String, String)>,
    state: Mutex<(String, State)>,
    busy: AtomicBool,
    emit: mobius_apps::Emit,
    running: Arc<Mutex<Option<Running>>>,
    next_id: AtomicU64,
    /// Short lines already read aloud, by (text, voice, speed): said again at once instead of made again. Mobius
    /// says the same few short lines often ("Ready.", "Looking at Excel.").
    spoken: Mutex<VecDeque<((String, String, u32), String)>>,
    /// The voice box for Nano (Settings' `speakTune`: pitch, warmth, breath, expressive, range, size, pauses, room,
    /// presence), as JSON.
    tune: Mutex<Value>,
    /// Whether Mobius's voice listens back to each line with Moonshine and reads a slip again (`set_check`).
    check: AtomicBool,
}

/// The longest line kept in `spoken`, in characters, and how many are kept.
const SPOKEN_CHARS: usize = 60;
const SPOKEN_KEPT: usize = 64;
/// Lines made ahead when talking starts, so the first time they are said is instant too.
const READY_LINES: &[&str] = &["Ready.", "I need your OK for this one.", "One moment.", "Working on it.", "Done."];

fn failed(message: impl Into<String>) -> Value {
    json!({ "ok": false, "error": message.into() })
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Why a download failed, in words, and whether it was the connection.
struct Failure(String, bool);

/// The knobs, mood and blend of `tune` that Nano knows; null when none is set.
fn kept_tune(tune: &Value) -> Value {
    let knobs = ["pitch", "warmth", "breath", "expressive", "range", "size", "pauses", "room", "presence", "layers", "robot", "mask", "radio", "echo", "breathing"];
    let kept: serde_json::Map<String, Value> = knobs.iter().filter_map(|k| tune.get(*k).and_then(Value::as_f64).filter(|v| v.is_finite()).map(|v| ((*k).to_owned(), json!(v)))).collect();
    let mut kept = kept;
    if let Some(mood) = tune.get("mood").and_then(Value::as_str).filter(|m| NANO_MOODS.contains(m)) {
        kept.insert("mood".to_owned(), json!(mood));
    }
    let blend = &tune["blend"];
    if let (Some(with), Some(amount)) = (blend["with"].as_str().filter(|id| NANO_VOICES.iter().any(|v| v.id == *id)), blend["amount"].as_f64().filter(|a| a.is_finite())) {
        kept.insert("blend".to_owned(), json!({ "with": with, "amount": amount.clamp(0.0, 1.0) }));
    }
    if kept.is_empty() { Value::Null } else { Value::Object(kept) }
}

impl DeviceVoice {
    /// Listening on this computer, kept in `dir` (Mobius's data folder `/voice`).
    pub fn new(dir: PathBuf, emit: mobius_apps::Emit) -> DeviceVoice {
        let program = program_build().map(|(f, s)| (format!("{PROGRAM_RELEASE}{f}"), s.to_owned()));
        DeviceVoice::serving(dir, emit, RELEASE.to_owned(), program)
    }

    fn serving(dir: PathBuf, emit: mobius_apps::Emit, release: String, program: Option<(String, String)>) -> DeviceVoice {
        DeviceVoice { dir, release, program, state: Mutex::new((String::new(), State::Absent)), busy: AtomicBool::new(false), emit, running: Arc::new(Mutex::new(None)), next_id: AtomicU64::new(1), spoken: Mutex::new(VecDeque::new()), tune: Mutex::new(Value::Null), check: AtomicBool::new(false) }
    }

    /// Where `name` is downloaded from: a whole address as it is, or a file of the release (a later one for the
    /// files added since, unless a test serves every file itself).
    fn address(&self, name: &str) -> String {
        if name.contains("://") {
            return name.to_owned();
        }
        match later_release(name) {
            Some(later) if self.release == RELEASE => format!("{later}{name}"),
            _ => format!("{}{name}", self.release),
        }
    }

    fn program_path(&self) -> PathBuf {
        self.dir.join(format!("{PROGRAM}{}", std::env::consts::EXE_SUFFIX))
    }

    fn file_path(&self, file: &File) -> PathBuf {
        self.dir.join("models").join(file.name)
    }

    /// The program an update of Mobius left here, while the newer one is still on its way: the latest, if there are more.
    fn earlier_program(&self) -> Option<PathBuf> {
        let current = self.program_path();
        let entries = std::fs::read_dir(&self.dir).ok()?;
        let programs = entries.flatten().map(|e| e.path()).filter(|p| {
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
            name.starts_with("mobius-voice-") && !name.ends_with(".part") && *p != current && p.is_file()
        });
        programs.max_by_key(|p| program_version(p))
    }

    /// The program used now, and whether Mobius's voice is spoken from its earlier files. After an update what was here
    /// goes on working until everything newer has arrived, so a voice never falls silent for a download.
    fn in_use(&self) -> (PathBuf, bool) {
        let current = self.program_path();
        if current.is_file() && !self.had_nano() {
            return (current, false);
        }
        match self.earlier_program() {
            // The earlier files are read only by a program from before 0.8.0.
            Some(earlier) if self.had_nano() && program_version(&earlier) < NANO_CHANGED => (earlier, true),
            Some(earlier) if !current.is_file() => (earlier, false),
            _ => (current, false),
        }
    }

    /// Whether a program and this model are all here. Sizes are checked, not hashes: each was checked on arrival.
    #[must_use]
    pub fn ready(&self, model: &str) -> bool {
        let (program, before) = self.in_use();
        // An earlier program may not know how to make a voice, so that waits for the newer one.
        let knows = program == self.program_path() || ![NANO_ENCODER_MODEL, DESIGNER_MODEL].contains(&model);
        program.is_file() && knows && (self.models_here(model) || before && model == NANO_MODEL)
    }

    /// Whether the files this model can't work without are here, whatever the program.
    fn models_here(&self, model: &str) -> bool {
        let needed = needed(model);
        !needed.is_empty() && needed.iter().all(|f| self.has(f))
    }

    /// Whether this file is here, at its size.
    fn has(&self, file: &File) -> bool {
        std::fs::metadata(self.file_path(file)).is_ok_and(|m| m.len() == file.size)
    }

    /// The step of Mobius's voice: the quicker one once it is here, for the program that reads it.
    fn nano_step(&self) -> PathBuf {
        let quick = self.has(&NANO_QUICK.file) && self.in_use().0 == self.program_path();
        self.file_path(if quick { &NANO_QUICK.file } else { &NANO[3].file })
    }

    /// Whether the voice was set up here with the files of an earlier version, and not yet with this one's.
    fn had_nano(&self) -> bool {
        !self.models_here(NANO_MODEL) && NANO_BEFORE.iter().all(|f| self.dir.join("models").join(f).is_file())
    }

    /// The voice's files of an earlier version: about 390 MB.
    fn remove_nano_before(&self) {
        for f in NANO_BEFORE {
            let _ = std::fs::remove_file(self.dir.join("models").join(f));
        }
    }

    /// Everything newer has arrived: the earlier program stops, once it has answered, and goes with its files.
    fn switch(&self) {
        if !self.program_path().is_file() || self.in_use().0 != self.program_path() {
            return;
        }
        let mut slot = lock(&self.running);
        if let Some(mut running) = slot.take_if(|r| r.program != self.program_path()) {
            let _ = running.child.kill();
            let _ = running.child.wait();
        }
        if self.models_here(NANO_MODEL) {
            self.remove_nano_before();
        }
        self.remove_old_programs();
    }

    /// Earlier builds of the program, left behind by an update: about 15 MB each.
    fn remove_old_programs(&self) {
        let Ok(entries) = std::fs::read_dir(&self.dir) else { return };
        let current = self.program_path();
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with("mobius-voice-") && !name.ends_with(".part") && entry.path() != current {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }

    /// After Mobius updates, a newer voice program is needed while the models are still here: it is fetched in
    /// the background (the models are not downloaded again), so listening and speaking carry on without anyone
    /// setting them up again, with the earlier program until then (`in_use`). Base voices added since Mobius's voice was set up are fetched the same way. Does
    /// nothing when it is all here or nothing is set up.
    pub fn update_program(self: &Arc<Self>) {
        if self.program.is_none() {
            return;
        }
        if self.had_nano() {
            let _ = self.fetch(NANO_MODEL);
            return;
        }
        if self.models_here(NANO_MODEL) && !(self.program_path().is_file() && files(NANO_MODEL).iter().all(|f| self.has(f))) {
            let _ = self.fetch(NANO_MODEL);
            return;
        }
        if self.program_path().is_file() {
            self.switch();
            return;
        }
        let here = LISTEN_MODELS.iter().chain(SPEAK_FAMILIES.iter()).find(|m| self.models_here(m));
        if let Some(model) = here {
            let _ = self.fetch(model);
        }
    }

    /// The voice print model of "Who spoke" (CAM++), when it is here: Mobius's own hearing (`audio.analyze`) runs it
    /// itself to tell speakers apart, so it needs only this file, not the program.
    #[must_use]
    pub fn speaker_print(&self) -> Option<PathBuf> {
        let print = &SPEAKERS[1];
        let path = self.file_path(print);
        std::fs::metadata(&path).is_ok_and(|m| m.len() == print.size).then_some(path)
    }

    /// What it's doing for this model.
    pub fn status(&self, model: &str) -> Value {
        let (busy_model, state) = lock(&self.state).clone();
        let state = if busy_model == model && !matches!(state, State::Absent) && !(matches!(state, State::Ready) && !self.ready(model)) { state } else if self.ready(model) { State::Ready } else { State::Absent };
        let mut v = state.to_json(model);
        // The size offered to set it up is what will be downloaded: the program too, when it isn't here yet.
        if !self.program_path().is_file() {
            v["bytes"] = json!(model_bytes(model) + PROGRAM_BYTES);
        }
        // A voice that isn't set up is spoken for by one that is (`pick_voice`), and Settings says which.
        if SPEAK_FAMILIES.contains(&model) && !self.ready(model) {
            if let Some(other) = SPEAK_FAMILIES.iter().find(|m| self.ready(m)) {
                v["meanwhile"] = json!(other);
            }
        }
        v
    }

    fn set(&self, model: &str, state: State) {
        // Base voices still on their way, or not reached, don't stop Mobius's voice from speaking.
        let state = if !matches!(state, State::Absent) && self.ready(model) { State::Ready } else { state };
        (self.emit)(EVENT, state.to_json(model));
        *lock(&self.state) = (model.to_owned(), state);
    }

    /// Downloads the program and the model, on a thread of its own; the window follows `mobius:voice-device`. Asked
    /// again while on its way, it does nothing; after a failure it tries again.
    pub fn setup(self: &Arc<Self>, model: &str) -> Value {
        if files(model).is_empty() {
            return failed("That is not a model Mobius can listen or speak with.");
        }
        if self.ready(model) {
            self.set(model, State::Ready);
            return self.status(model);
        }
        self.fetch(model)
    }

    /// Downloads whatever of the program and the model isn't here, on a thread of its own.
    fn fetch(self: &Arc<Self>, model: &str) -> Value {
        if self.busy.swap(true, Ordering::AcqRel) {
            return self.status(model);
        }
        let me = Arc::clone(self);
        let asked = model.to_owned();
        let model = model.to_owned();
        let spawned = std::thread::Builder::new().name("mobius-voice-setup".into()).spawn(move || {
            let state = match me.fetch_all(&model) {
                Ok(()) => {
                    me.switch();
                    State::Ready
                }
                Err(Failure(message, offline)) => State::Failed { message, offline },
            };
            me.set(&model, state);
            me.busy.store(false, Ordering::Release);
        });
        if spawned.is_err() {
            self.busy.store(false, Ordering::Release);
            return failed("Mobius could not start setting up listening.");
        }
        State::Downloading { done: 0, total: model_bytes(&asked) }.to_json(&asked)
    }

    fn fetch_all(&self, model: &str) -> Result<(), Failure> {
        let Some((program, program_sha)) = self.program.clone() else {
            return Err(Failure("Listening on this computer isn't available on this computer yet.".into(), false));
        };
        let needed = files(model);
        if needed.is_empty() {
            return Err(Failure("That is not a model Mobius can listen or speak with.".into(), false));
        }
        let files: Vec<&File> = needed.into_iter().filter(|f| !self.has(f)).collect();
        let program_here = self.program_path().is_file();
        let total: u64 = files.iter().map(|f| f.size).sum::<u64>() + if program_here { 0 } else { PROGRAM_BYTES };
        let mut done = 0u64;
        std::fs::create_dir_all(self.dir.join("models")).map_err(|e| Failure(format!("Mobius could not make its folder for listening: {e}"), false))?;
        self.set(model, State::Downloading { done, total });
        if !program_here {
            let packed = self.dir.join(format!("{PROGRAM}.gz.part"));
            self.download(&program, &program_sha, PROGRAM_BYTES, &packed, model, &mut done, total)?;
            let part = self.dir.join(format!("{PROGRAM}.part"));
            let unpacked = std::fs::File::open(&packed).and_then(|f| {
                let mut gz = flate2::read::GzDecoder::new(f).take(MAX_BYTES);
                let mut to = std::fs::File::create(&part)?;
                std::io::copy(&mut gz, &mut to)?;
                to.sync_all()
            });
            let _ = std::fs::remove_file(&packed);
            unpacked.map_err(|e| Failure(format!("Mobius could not unpack the listening program: {e}"), false))?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&part, std::fs::Permissions::from_mode(0o755)).map_err(|e| Failure(format!("Mobius could not unpack the listening program: {e}"), false))?;
            }
            std::fs::rename(&part, self.program_path()).map_err(|e| Failure(format!("Mobius could not unpack the listening program: {e}"), false))?;
        }
        for file in files {
            let part = self.dir.join("models").join(format!("{}.part", file.name));
            self.download(file.name, file.sha, file.size, &part, model, &mut done, total)?;
            std::fs::rename(&part, self.file_path(file)).map_err(|e| Failure(format!("Mobius could not save the speech model: {e}"), false))?;
        }
        Ok(())
    }

    /// One file from the release into `to`, checked against `sha`. A file that doesn't match is deleted.
    /// `size` is about what it is, for how long its download may take.
    #[allow(clippy::too_many_arguments)]
    fn download(&self, name: &str, sha: &str, size: u64, to: &Path, model: &str, done: &mut u64, total: u64) -> Result<(), Failure> {
        let agent: ureq::Agent = ureq::Agent::config_builder().timeout_connect(Some(Duration::from_secs(15))).timeout_recv_body(Some(body_time(size))).build().into();
        let mut response = agent.get(&self.address(name)).call().map_err(|e| match e {
            ureq::Error::StatusCode(code) => Failure(format!("The speech model could not be downloaded (GitHub answered {code})."), false),
            _ => Failure("Mobius couldn't reach GitHub to download the speech model. Check the connection and try again.".into(), true),
        })?;
        if response.body().content_length().is_some_and(|n| n > MAX_BYTES) {
            return Err(Failure("A download was larger than expected, so it was stopped.".into(), false));
        }
        let saving = |e: std::io::Error| Failure(format!("Mobius could not save the speech model: {e}"), false);
        let mut out = std::fs::File::create(to).map_err(saving)?;
        let mut reader = response.body_mut().with_config().limit(MAX_BYTES).reader();
        let (mut hasher, mut buffer, mut told) = (Sha256::new(), vec![0u8; 256 * 1024], Instant::now());
        loop {
            let n = match reader.read(&mut buffer) {
                Ok(n) => n,
                Err(_) => {
                    drop(out);
                    let _ = std::fs::remove_file(to);
                    return Err(Failure("The download was cut off. Check the connection and try again.".into(), true));
                }
            };
            if n == 0 {
                break;
            }
            hasher.update(&buffer[..n]);
            out.write_all(&buffer[..n]).map_err(saving)?;
            *done += n as u64;
            if told.elapsed() > Duration::from_millis(150) {
                told = Instant::now();
                self.set(model, State::Downloading { done: *done, total: total.max(*done) });
            }
        }
        drop(out);
        if hex(&hasher.finalize()) != sha {
            let _ = std::fs::remove_file(to);
            return Err(Failure("A file that was downloaded doesn't match the one Mobius expects, so it wasn't used.".into(), false));
        }
        Ok(())
    }

    /// Takes a model off this computer (listening's Whisper models and their speech detector go together), and the
    /// program too once no model is left.
    pub fn remove(&self, model: &str) -> Value {
        if self.busy.load(Ordering::Acquire) {
            return failed("Wait for the download to finish first.");
        }
        self.stop();
        let gone = |p: &Path| match std::fs::remove_file(p) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e),
        };
        if model == NANO_MODEL {
            self.remove_nano_before();
        }
        let mut result = Ok(());
        let listening: Vec<&File> = WHISPER.iter().flat_map(|(_, e, d, t)| [e, d, t]).chain(PARAKEET.iter()).chain(MOONSHINE.iter().map(|l| &l.file)).chain([&VAD]).collect();
        let taken: Vec<&File> = match model {
            SPEAK_MODEL => KOKORO.iter().collect(),
            SUPERTONIC_MODEL => SUPERTONIC.iter().map(|l| &l.file).collect(),
            NANO_MODEL => files(NANO_MODEL),
            NANO_ENCODER_MODEL => files(NANO_ENCODER_MODEL),
            // The speech encoder stays: a voice from a recording needs it too.
            DESIGNER_MODEL => DESIGNER.iter().map(|l| &l.file).collect(),
            SPEAKERS_MODEL => SPEAKERS.iter().collect(),
            _ => listening,
        };
        for f in taken {
            result = result.and(gone(&self.file_path(f)));
        }
        let any_left = WHISPER.iter().any(|(m, ..)| self.ready(m)) || [PARAKEET_MODEL, MOONSHINE_MODEL, SPEAK_MODEL, SUPERTONIC_MODEL, NANO_MODEL, NANO_ENCODER_MODEL, DESIGNER_MODEL, SPEAKERS_MODEL].iter().any(|m| self.ready(m));
        if !any_left {
            result = result.and(gone(&self.program_path()));
            self.remove_old_programs();
        }
        match result {
            Ok(()) => {
                self.set(model, State::Absent);
                json!({ "ok": true })
            }
            Err(e) => failed(format!("Mobius could not remove every file: {e}")),
        }
    }

    /// Stops the program if it runs.
    pub fn stop(&self) {
        if let Some(mut running) = lock(&self.running).take() {
            let _ = running.child.kill();
            let _ = running.child.wait();
        }
    }

    fn start(&self, program: &Path) -> Result<Running, String> {
        let log = std::fs::File::create(self.dir.join("voice.log")).map_err(|e| format!("Mobius could not start listening: {e}"))?;
        let mut command = Command::new(program);
        command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(log);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000); // no console window
        }
        let mut child = command.spawn().map_err(|e| format!("The listening program could not start: {e}"))?;
        let input = child.stdin.take().ok_or("The listening program could not start.")?;
        let output = child.stdout.take().ok_or("The listening program could not start.")?;
        let (send, answers) = channel();
        std::thread::Builder::new()
            .name("mobius-voice-answers".into())
            .spawn(move || {
                for line in BufReader::new(output).lines() {
                    let Ok(line) = line else { break };
                    if send.send(line).is_err() {
                        break;
                    }
                }
            })
            .map_err(|_| "The listening program could not start.".to_owned())?;
        let running = Arc::downgrade(&self.running);
        let _ = std::thread::Builder::new().name("mobius-voice-idle".into()).spawn(move || {
            loop {
                std::thread::sleep(Duration::from_secs(30));
                let Some(running) = running.upgrade() else { return };
                let mut slot = lock(&running);
                match slot.as_mut() {
                    Some(r) if r.used.elapsed() >= IDLE => {
                        let _ = r.child.kill();
                        let _ = r.child.wait();
                        *slot = None;
                        return;
                    }
                    Some(_) => {}
                    None => return,
                }
            }
        });
        Ok(Running { program: program.to_owned(), child, input, answers, used: Instant::now() })
    }

    /// Sends one request and waits for its answer. The program is started if it isn't running, and stopped if it
    /// doesn't answer in time or goes away.
    fn ask(&self, request: &Value) -> Result<Value, String> {
        self.ask_of(&self.in_use().0, request)
    }

    /// `ask`, of this program: another one still running is stopped first.
    fn ask_of(&self, program: &Path, request: &Value) -> Result<Value, String> {
        let mut slot = lock(&self.running);
        if slot.as_mut().is_some_and(|r| r.child.try_wait().ok().flatten().is_some()) {
            *slot = None;
        }
        if let Some(mut other) = slot.take_if(|r| r.program != program) {
            let _ = other.child.kill();
            let _ = other.child.wait();
        }
        if slot.is_none() {
            *slot = Some(self.start(program)?);
        }
        let Some(running) = slot.as_mut() else { return Err("The listening program could not start.".into()) };
        let id = request["id"].clone();
        let sent = writeln!(running.input, "{request}").and_then(|()| running.input.flush());
        let answer = sent.map_err(|_| RecvTimeoutError::Disconnected).and_then(|()| {
            let deadline = Instant::now() + ANSWER_WITHIN;
            loop {
                let line = running.answers.recv_timeout(deadline.saturating_duration_since(Instant::now()))?;
                if let Ok(v) = serde_json::from_str::<Value>(&line) {
                    if v["id"] == id {
                        return Ok(v);
                    }
                }
            }
        });
        running.used = Instant::now();
        match answer {
            Ok(v) => Ok(v),
            Err(gone) => {
                if let Some(mut r) = slot.take() {
                    let _ = r.child.kill();
                    let _ = r.child.wait();
                }
                Err(match gone {
                    RecvTimeoutError::Timeout => "Listening on this computer took too long, so it was stopped.".into(),
                    RecvTimeoutError::Disconnected => format!("The listening program stopped. Its log is in {}.", self.dir.join("voice.log").display()),
                })
            }
        }
    }

    /// Writes down a 16 kHz mono WAV with `model`: the words, and each piece with its times. With `meeting`, and the
    /// speaker models set up, each piece also says who spoke, named the same through every part of that meeting.
    pub fn transcribe(&self, wav: &[u8], model: &str, meeting: Option<&str>) -> Value {
        if !is_listen_model(model) {
            return failed("That is not a model Mobius can listen with.");
        }
        if self.program.is_none() {
            return failed("Listening on this computer isn't available on this computer yet.");
        }
        if !self.ready(model) {
            return json!({ "ok": false, "error": "Listening on this computer isn't set up yet. Set it up in Settings, Voice.", "setup": true });
        }
        if !is_listening_wav(wav) {
            return json!({ "ok": false, "error": "Listening on this computer takes a 16 kHz recording.", "wav": true });
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let file = self.dir.join(format!("recording-{id}.wav"));
        if let Err(e) = std::fs::write(&file, wav) {
            return failed(format!("Mobius could not keep the recording to write it down: {e}"));
        }
        let path = |p: PathBuf| p.to_string_lossy().into_owned();
        let mut request = json!({ "id": id, "op": "transcribe", "audio": path(file.clone()), "vad": path(self.file_path(&VAD)), "language": "en" });
        if let Some((_, e, d, t)) = whisper(model) {
            request["whisper"] = json!({ "encoder": path(self.file_path(e)), "decoder": path(self.file_path(d)), "tokens": path(self.file_path(t)) });
        } else if model == MOONSHINE_MODEL {
            let f = |n: usize| path(self.file_path(&MOONSHINE[n].file));
            request["moonshine"] = json!({ "encoder": f(0), "decoder": f(1), "tokens": f(2) });
        } else {
            let [e, d, j, t] = &PARAKEET;
            request["parakeet"] = json!({ "encoder": path(self.file_path(e)), "decoder": path(self.file_path(d)), "joiner": path(self.file_path(j)), "tokens": path(self.file_path(t)) });
        }
        if let Some(meeting) = meeting.filter(|_| self.ready(SPEAKERS_MODEL)) {
            let [seg, print] = &SPEAKERS;
            request["speakers"] = json!({ "segmentation": path(self.file_path(seg)), "embedding": path(self.file_path(print)), "meeting": meeting });
        }
        let answer = self.ask(&request);
        let _ = std::fs::remove_file(&file);
        match answer {
            Ok(v) if v["ok"] == true => words(&v),
            Ok(v) => failed(v["error"].as_str().unwrap_or("Listening on this computer failed.")),
            Err(message) => failed(message),
        }
    }
}

impl DeviceVoice {
    /// Loads the models before they're first needed (Talk was turned on): half a second of silence is written down
    /// and a word is spoken, and both answers are thrown away. Skips anything not set up. Takes as long as the loading.
    pub fn warm(&self, listen: Option<&str>, speak: Option<&str>, speed: f32) {
        if self.program.is_none() {
            return;
        }
        if let Some(model) = listen.filter(|m| is_listen_model(m) && self.ready(m)) {
            let _ = self.transcribe(&silence(LISTEN_RATE / 2), model, None);
        }
        if let Some(voice) = speak.filter(|v| self.ready(self.pick_voice(v).0)) {
            for line in READY_LINES {
                let _ = self.speak(line, voice, speed);
            }
        }
    }

    /// The voice box Nano reads with from now on (`speakTune`); lines already made in another tune are made again.
    /// Listening back: on when asked and Moonshine is the listener here, so checking never swaps a Whisper or
    /// Parakeet listener out of memory.
    pub fn set_check(&self, wanted: bool, listener: &str) {
        self.check.store(wanted && listener == MOONSHINE_MODEL && self.ready(MOONSHINE_MODEL), Ordering::Relaxed);
    }

    pub fn set_tune(&self, tune: &Value) {
        *lock(&self.tune) = kept_tune(tune);
    }

    /// The voice that reads: the one named when its model is set up (none named is Mobius's voice, Nano); otherwise
    /// the default voice of whichever model is (Nano first, then the lighter Supertonic), so a voice chosen before
    /// another model was set up still speaks.
    #[must_use]
    pub fn pick_voice(&self, name: &str) -> (&'static str, &'static str, i32) {
        let named = voice_of(name, NANO_MODEL);
        if self.ready(named.0) {
            // A base voice still on its way is read in the Studio voice.
            let here = named.0 != NANO_MODEL || NANO_VOICES.iter().find(|v| v.id == named.1).is_none_or(|v| self.has(&v.file));
            return if here { named } else { voice_of(NANO_VOICE, NANO_MODEL) };
        }
        for family in SPEAK_FAMILIES {
            if self.ready(family) {
                return if family == named.0 { named } else { voice_of("", family) };
            }
        }
        named
    }

    /// The listening model used: the one asked for when it is set up; otherwise the first set-up one, quickest
    /// first, so changing the default never leaves someone with no listener.
    #[must_use]
    pub fn pick_listener(&self, asked: &str) -> String {
        if self.ready(asked) {
            return asked.to_owned();
        }
        LISTEN_MODELS.iter().find(|m| self.ready(m)).map_or_else(|| asked.to_owned(), |m| (*m).to_owned())
    }

    /// Where a voice made here is kept, when `voice` names one: apart from the models, which can be
    /// downloaded again.
    fn mine(&self, voice: &str) -> Option<PathBuf> {
        let id = voice.strip_prefix(MINE).filter(|id| !id.is_empty() && id.len() <= 64 && id.bytes().all(|b| b.is_ascii_hexdigit()))?;
        Some(self.dir.join("mine").join(format!("{id}.nanovoice")))
    }

    /// Makes a voice Nano can speak in from a recording of someone talking (a 24 kHz, one-channel WAV, its last seconds
    /// the ones copied): its name for `speakVoice`. Only what Nano hears in the voice is kept, not the recording.
    pub fn voice_from(&self, wav: &[u8]) -> Value {
        if !is_wav_of(wav, VOICE_RATE) {
            return failed("Mobius could not read that recording.");
        }
        if !self.ready(NANO_MODEL) {
            return json!({ "ok": false, "error": "Set up Mobius's voice first.", "setup": true });
        }
        if !self.ready(NANO_ENCODER_MODEL) {
            return json!({ "ok": false, "error": "Making a voice from a recording isn't set up yet.", "setup": true });
        }
        let id = hex(&Sha256::digest(wav)[..16]);
        let voice = format!("{MINE}{id}");
        let Some(kept) = self.mine(&voice) else { return failed("Mobius could not save the voice.") };
        if kept.is_file() {
            return json!({ "ok": true, "voice": voice });
        }
        let recording = self.dir.join("mine").join(format!("{id}.wav"));
        if let Err(e) = std::fs::create_dir_all(self.dir.join("mine")).and_then(|()| std::fs::write(&recording, wav)) {
            return failed(format!("Mobius could not save the recording: {e}"));
        }
        match self.copy_voice(&recording, &kept, "Ready.", &Value::Null) {
            Ok(_) => json!({ "ok": true, "voice": voice }),
            Err(error) => failed(error),
        }
    }

    /// Keeps what Nano hears in the voice of `recording` as `kept`, and takes the recording away. Answers with the voice
    /// saying `line`, with these effects, as a WAV.
    fn copy_voice(&self, recording: &Path, kept: &Path, line: &str, tune: &Value) -> Result<Vec<u8>, String> {
        let path = |p: &Path| p.to_string_lossy().into_owned();
        let heard = PathBuf::from(format!("{}.nanovoice", path(recording)));
        let said = recording.with_extension("said.wav");
        let f = |n: usize| path(&self.file_path(&NANO[n].file));
        // Speaking once in the recording makes the program describe its voice beside it.
        let mut request = json!({
            "id": self.next_id.fetch_add(1, Ordering::Relaxed), "op": "speak", "text": line, "out": path(&said), "speaker": path(recording),
            "nano": { "embeddings": f(0), "language": f(1), "before": f(2), "step": path(&self.nano_step()), "after": f(4), "tokenizer": f(6), "encoder": path(&self.file_path(&NANO_ENCODER.file)) },
        });
        if tune.as_object().is_some_and(|t| !t.is_empty()) {
            request["tune"] = tune.clone();
        }
        let answer = self.ask(&request);
        let made = std::fs::rename(&heard, kept);
        let sound = std::fs::read(&said).unwrap_or_default();
        for gone in [recording, &said, &heard] {
            let _ = std::fs::remove_file(gone);
        }
        let error = match answer {
            Ok(v) if v["ok"] == true && made.is_ok() => return Ok(sound),
            Ok(v) => v["error"].as_str().unwrap_or("Mobius could not hear a voice in that recording.").to_owned(),
            Err(message) => message,
        };
        let _ = std::fs::remove_file(kept);
        Err(error)
    }

    /// Makes a new voice from a description in words, a different one each time it is asked: its name for `speakVoice`,
    /// and the character effects the description asks for (a mask, a radio), which are added as it speaks.
    pub fn make_voice(&self, description: &str) -> Value {
        let describe = description.trim();
        if describe.is_empty() {
            return failed("Describe the voice first.");
        }
        if !self.ready(NANO_MODEL) {
            return json!({ "ok": false, "error": "Set up Mobius's voice first.", "setup": true });
        }
        if !self.ready(DESIGNER_MODEL) {
            return json!({ "ok": false, "error": "Making a new voice isn't set up yet.", "setup": true });
        }
        let seed = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(1, |d| d.as_secs());
        let id = hex(&Sha256::digest(format!("{seed} {describe}"))[..16]);
        let voice = format!("{MINE}{id}");
        let Some(kept) = self.mine(&voice) else { return failed("Mobius could not save the voice.") };
        let recording = self.dir.join("mine").join(format!("{id}.wav"));
        if let Err(e) = std::fs::create_dir_all(self.dir.join("mine")) {
            return failed(format!("Mobius could not save the voice: {e}"));
        }
        let path = |p: &Path| p.to_string_lossy().into_owned();
        let f = |n: usize| path(&self.file_path(&DESIGNER[n].file));
        let mut request = json!({
            "id": self.next_id.fetch_add(1, Ordering::Relaxed), "op": "design", "describe": describe, "line": DESIGN_LINE, "seed": seed, "out": path(&recording),
            "files": { "text": f(0), "speaker": f(1), "detail": f(2), "sound": f(3), "tokenizer": f(4) },
        });
        // A voice that lost words is drawn again, when Moonshine is here to hear it.
        if self.ready(MOONSHINE_MODEL) {
            let m = |n: usize| path(&self.file_path(&MOONSHINE[n].file));
            request["check"] = json!({ "encoder": m(0), "decoder": m(1), "tokens": m(2) });
        }
        let error = match self.ask(&request) {
            Ok(v) if v["ok"] == true => None,
            Ok(v) => Some(v["error"].as_str().unwrap_or("Mobius could not make that voice.").to_owned()),
            Err(message) => Some(message),
        };
        if let Some(error) = error {
            let _ = std::fs::remove_file(&recording);
            return failed(error);
        }
        let effects = crate::sound::voice_design::effects(describe);
        match self.copy_voice(&recording, &kept, MADE_LINE, &effects) {
            Ok(sound) => {
                use base64::Engine as _;
                let sample = format!("data:audio/wav;base64,{}", base64::engine::general_purpose::STANDARD.encode(sound));
                json!({ "ok": true, "voice": voice, "speakTune": effects, "sample": sample })
            }
            Err(error) => failed(error),
        }
    }

    /// Forgets a voice made here, from a recording or a description. Any other voice is left alone.
    pub fn forget_voice(&self, voice: &str) -> Value {
        let Some(kept) = self.mine(voice) else { return failed("That is not a voice made here.") };
        match std::fs::remove_file(kept) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => failed(format!("Mobius could not remove the voice: {e}")),
            _ => json!({ "ok": true }),
        }
    }

    /// Reads `text` aloud in `voice` (one of `VOICES` or `SUPERTONIC_VOICES`; see `pick_voice`), as a WAV data: URL.
    pub fn speak(&self, text: &str, voice: &str, speed: f32) -> Value {
        let tune = lock(&self.tune).clone();
        self.speak_in(text, voice, speed, &tune)
    }

    /// `line` said in one of Mobius's own voices, as a WAV, for a singer made from it (singer.rs). Never another voice in
    /// its place: that one would be learned.
    ///
    /// # Errors
    /// When that voice isn't here, or could not say it.
    pub fn say(&self, line: &str, voice: &str, tune: &Value) -> Result<Vec<u8>, String> {
        if !self.ready(NANO_MODEL) {
            return Err("Singing in this voice needs Mobius’s voice. Set it up in Settings, Voice.".into());
        }
        self.say_at(line, voice, tune, 1.0)
    }

    /// [`DeviceVoice::say`] as quickly as asked: a line of somebody in a game.
    ///
    /// # Errors
    /// When that voice isn't here, or could not say it.
    pub fn say_at(&self, line: &str, voice: &str, tune: &Value, speed: f32) -> Result<Vec<u8>, String> {
        if !self.ready(NANO_MODEL) {
            return Err("Mobius’s voice isn’t set up on this computer. Set it up in Settings, Voice.".into());
        }
        let (family, name, _) = self.pick_voice(voice);
        let here = if voice.starts_with(MINE) { self.mine(voice).is_some_and(|p| p.is_file()) } else { voice == NANO_VOICE || voice.strip_prefix("nano:") == Some(name) };
        if family != NANO_MODEL || !here {
            return Err("That voice isn't on this computer.".into());
        }
        let said = self.speak_in(line, voice, speed, tune);
        let Some(audio) = said["audio"].as_str().and_then(|a| a.split_once("base64,")).map(|(_, b)| b) else {
            return Err(said["error"].as_str().unwrap_or("That voice could not speak.").to_owned());
        };
        use base64::Engine as _;
        base64::engine::general_purpose::STANDARD.decode(audio).map_err(|_| "That voice could not speak.".into())
    }

    /// [`DeviceVoice::speak`] with a voice box of its own, whatever Mobius itself is speaking in.
    pub fn speak_in(&self, text: &str, voice: &str, speed: f32, tune: &Value) -> Value {
        if self.program.is_none() {
            return failed("Speaking on this computer isn't available on this computer yet.");
        }
        let (family, name, sid) = self.pick_voice(voice);
        if !self.ready(family) {
            return json!({ "ok": false, "error": "Speaking on this computer isn't set up yet. Set it up in Settings, Voice.", "setup": true });
        }
        let british = VOICES.iter().any(|(n, _, b)| *n == name && *b);
        let tune = if family == NANO_MODEL { kept_tune(tune) } else { Value::Null };
        // Only Nano reads tags; the other voices would say them as words.
        let text = if family == NANO_MODEL { text.to_owned() } else { without_tags(text) };
        let text = text.as_str();
        // A voice made here; one that is gone is read in the Studio voice.
        let mine = if family == NANO_MODEL { self.mine(voice).filter(|p| p.is_file()) } else { None };
        let key = (text.to_owned(), format!("{}{tune}", if mine.is_some() { voice } else { name }), speed.to_bits());
        let short = text.chars().count() <= SPOKEN_CHARS;
        if short && let Some(audio) = lock(&self.spoken).iter().find(|(k, _)| *k == key).map(|(_, a)| a.clone()) {
            return json!({ "ok": true, "audio": audio });
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let out = self.dir.join(format!("spoken-{id}.wav"));
        let path = |p: PathBuf| p.to_string_lossy().into_owned();
        let mut request = json!({ "id": id, "op": "speak", "text": text, "voice": sid, "speed": speed, "out": path(out.clone()) });
        let (program, before) = self.in_use();
        if family == NANO_MODEL {
            let f = |n: usize| path(self.file_path(&NANO[n].file));
            request["nano"] = json!({ "embeddings": f(0), "language": f(1), "before": f(2), "step": path(self.nano_step()), "after": f(4), "tokenizer": f(6) });
            if before {
                let b = |n: usize| path(self.dir.join("models").join(NANO_BEFORE[n]));
                request["nano"] = json!({ "embed": b(0), "lm": b(1), "decoder": b(2), "tokenizer": f(6) });
            }
            // The Studio voice, or the base voice chosen (its number, from 1, in `NANO_VOICES`).
            let speaker = usize::try_from(sid).ok().and_then(|n| n.checked_sub(1)).and_then(|n| NANO_VOICES.get(n)).map_or_else(|| f(7), |v| path(self.file_path(&v.file)));
            let speaker = mine.map_or(speaker, path);
            request["speaker"] = json!(speaker);
            if self.check.load(Ordering::Relaxed) {
                let m = |n: usize| path(self.file_path(&MOONSHINE[n].file));
                request["check"] = json!({ "encoder": m(0), "decoder": m(1), "tokens": m(2) });
            }
            if tune.is_object() {
                let mut tune = tune.clone();
                // The mood goes as its file: Nano follows that recording's delivery.
                if let Some(mood) = tune["mood"].as_str().and_then(|m| NANO.iter().find(|l| l.file.name == format!("nano-mood-{m}.nanovoice"))) {
                    tune["mood"] = json!(path(self.file_path(&mood.file)));
                }
                // A blend names a base voice; the program is given its file.
                if let Some(with) = tune["blend"]["with"].as_str().and_then(|id| NANO_VOICES.iter().find(|v| v.id == id)) {
                    if self.has(&with.file) {
                        tune["blend"]["with"] = json!(path(self.file_path(&with.file)));
                    } else if let Some(tune) = tune.as_object_mut() {
                        tune.remove("blend");
                    }
                }
                request["tune"] = tune;
            }
        } else if family == SUPERTONIC_MODEL {
            let f = |n: usize| path(self.file_path(&SUPERTONIC[n].file));
            request["supertonic"] = json!({ "duration": f(0), "text_encoder": f(1), "estimator": f(2), "vocoder": f(3), "config": f(4), "indexer": f(5), "voices": f(6) });
        } else {
            let [model, voices, tokens, us, gb] = &KOKORO;
            request["kokoro"] = json!({ "model": path(self.file_path(model)), "voices": path(self.file_path(voices)), "tokens": path(self.file_path(tokens)), "lexicon": path(self.file_path(if british { gb } else { us })) });
        }
        let started = Instant::now();
        let answer = self.ask_of(&program, &request);
        // The newer program took over while this waited: asked again, of that one.
        if answer.is_err() && self.in_use().0 != program {
            return self.speak_in(text, voice, speed, &tune);
        }
        // How long it took and what listening back found, never what was said.
        if let Ok(v) = &answer {
            let heard = if request.get("check").is_some() { format!("listened back: takes {}, slips {}", v["takes"], v["slips"]) } else { "not listened back".to_owned() };
            eprintln!("[mobius] spoke {} characters ({name}): {:.2} s, sound {} s, {heard}", text.chars().count(), started.elapsed().as_secs_f32(), v["seconds"]);
        }
        let sound = std::fs::read(&out);
        let _ = std::fs::remove_file(&out);
        match (answer, sound) {
            (Ok(v), Ok(bytes)) if v["ok"] == true && !bytes.is_empty() => {
                use base64::Engine as _;
                let audio = format!("data:audio/wav;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes));
                if short {
                    let mut spoken = lock(&self.spoken);
                    spoken.retain(|(k, _)| *k != key);
                    spoken.push_back((key, audio.clone()));
                    while spoken.len() > SPOKEN_KEPT {
                        spoken.pop_front();
                    }
                }
                json!({ "ok": true, "audio": audio })
            }
            (Ok(v), _) => failed(v["error"].as_str().unwrap_or("Speaking on this computer failed.")),
            (Err(message), _) => failed(message),
        }
    }
}

impl Drop for DeviceVoice {
    fn drop(&mut self) {
        self.stop();
    }
}

/// The program's answer as the window takes it: the words in one go, and the pieces with their times.
/// The words of an answer: the pieces joined, or, when it says who spoke, a paragraph for each turn beginning with
/// the speaker's name in bold, as a meeting's transcript reads.
fn words(answer: &Value) -> Value {
    let segments = answer["segments"].as_array().cloned().unwrap_or_default();
    let mut turns: Vec<(Option<&str>, Vec<&str>)> = Vec::new();
    for s in &segments {
        let Some(text) = s["text"].as_str().map(str::trim).filter(|t| !t.is_empty()) else { continue };
        let who = s["speaker"].as_str();
        match turns.last_mut() {
            Some((last, said)) if *last == who => said.push(text),
            _ => turns.push((who, vec![text])),
        }
    }
    let labelled = turns.iter().any(|(who, _)| who.is_some());
    let text: String = turns
        .iter()
        .map(|(who, said)| match who {
            Some(who) if labelled => format!("**{who}:** {}", said.join(" ")),
            _ => said.join(" "),
        })
        .collect::<Vec<_>>()
        .join(if labelled { "\n\n" } else { " " });
    let text: String = text.chars().take(20_000).collect();
    if text.is_empty() { failed("No speech was heard.") } else { json!({ "ok": true, "text": text, "segments": segments }) }
}

/// What the program listens to, in samples a second.
const LISTEN_RATE: u32 = 16_000;
/// A recording a voice is made from: what Nano hears and speaks at.
const VOICE_RATE: u32 = 24_000;

/// `samples` of silence as the WAV the program takes.
fn silence(samples: u32) -> Vec<u8> {
    let mut wav = Vec::with_capacity(44 + samples as usize * 2);
    let data = samples * 2;
    for part in [&b"RIFF"[..], &(36 + data).to_le_bytes(), b"WAVEfmt ", &16u32.to_le_bytes(), &1u16.to_le_bytes(), &1u16.to_le_bytes(), &LISTEN_RATE.to_le_bytes(), &(LISTEN_RATE * 2).to_le_bytes(), &2u16.to_le_bytes(), &16u16.to_le_bytes(), b"data", &data.to_le_bytes()] {
        wav.extend_from_slice(part);
    }
    wav.resize(44 + data as usize, 0);
    wav
}

/// Whether `bytes` is what the program takes: a PCM WAV, 16 kHz, one channel, 16 bits.
#[must_use]
pub fn is_listening_wav(bytes: &[u8]) -> bool {
    is_wav_of(bytes, LISTEN_RATE)
}

/// Whether `bytes` is a PCM WAV at `rate`, one channel, 16 bits.
fn is_wav_of(bytes: &[u8], rate: u32) -> bool {
    if bytes.len() < 44 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return false;
    }
    let u16_at = |i: usize| bytes.get(i..i + 2).map(|b| u16::from_le_bytes([b[0], b[1]]));
    let u32_at = |i: usize| bytes.get(i..i + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]));
    let mut at = 12;
    while at + 8 <= bytes.len() {
        let size = u32_at(at + 4).unwrap_or(0) as usize;
        if &bytes[at..at + 4] == b"fmt " {
            return u16_at(at + 8) == Some(1) && u16_at(at + 10) == Some(1) && u32_at(at + 12) == Some(rate) && u16_at(at + 22) == Some(16);
        }
        at += 8 + size + (size & 1);
    }
    false
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use std::io::BufRead;
    use std::net::TcpListener;

    fn wav(rate: u32, channels: u16) -> Vec<u8> {
        let mut b = Vec::new();
        b.extend_from_slice(b"RIFF");
        b.extend_from_slice(&36u32.to_le_bytes());
        b.extend_from_slice(b"WAVEfmt ");
        b.extend_from_slice(&16u32.to_le_bytes());
        b.extend_from_slice(&1u16.to_le_bytes());
        b.extend_from_slice(&channels.to_le_bytes());
        b.extend_from_slice(&rate.to_le_bytes());
        b.extend_from_slice(&(rate * 2 * u32::from(channels)).to_le_bytes());
        b.extend_from_slice(&(2 * channels).to_le_bytes());
        b.extend_from_slice(&16u16.to_le_bytes());
        b.extend_from_slice(b"data");
        b.extend_from_slice(&0u32.to_le_bytes());
        b
    }

    #[test]
    fn only_a_16_khz_mono_pcm_wav_is_taken() {
        assert!(is_listening_wav(&wav(16_000, 1)));
        assert!(!is_listening_wav(&wav(48_000, 1)));
        assert!(!is_listening_wav(&wav(16_000, 2)));
        assert!(!is_listening_wav(b"\x1aE\xdf\xa3 a webm recording, not a wav at all"));
        assert!(is_listening_wav(&silence(8000)), "the warming silence is what the program takes");
    }

    #[test]
    fn a_meeting_reads_as_turns_with_who_spoke() {
        let answer = json!({ "segments": [
            { "start": 0.0, "end": 1.0, "text": "Hello.", "speaker": "Speaker 1" },
            { "start": 1.0, "end": 2.0, "text": "Shall we start?", "speaker": "Speaker 1" },
            { "start": 2.0, "end": 3.0, "text": "Yes.", "speaker": "Speaker 2" },
            { "start": 3.0, "end": 4.0, "text": "Mm." },
        ] });
        assert_eq!(words(&answer)["text"], "**Speaker 1:** Hello. Shall we start?\n\n**Speaker 2:** Yes.\n\nMm.");
    }

    #[test]
    fn the_words_are_the_pieces_joined_and_nothing_heard_says_so() {
        let answer = json!({ "ok": true, "segments": [{ "start": 0.3, "end": 2.0, "text": " Hello there. " }, { "start": 3.0, "end": 4.0, "text": "How are you?" }] });
        let got = words(&answer);
        assert_eq!(got["text"], "Hello there. How are you?");
        assert_eq!(got["segments"].as_array().map(Vec::len), Some(2));
        assert_eq!(words(&json!({ "ok": true, "segments": [] }))["ok"], false);
    }

    #[test]
    fn each_model_is_pinned_and_sized() {
        for (name, e, d, t) in WHISPER {
            for f in [e, d, t] {
                assert_eq!(f.sha.len(), 64, "{name} {}", f.name);
                assert!(f.sha.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()));
                assert!(f.size > 0 && f.size < MAX_BYTES);
                assert!(f.name.starts_with(&format!("whisper-{name}-")));
            }
        }
        assert_eq!(DEFAULT_MODEL, MOONSHINE_MODEL);
        assert!(LISTEN_MODELS.iter().all(|m| is_listen_model(m)), "every listener is one");
        assert!(model_bytes("base.en") > 150_000_000 && model_bytes("base.en") < 170_000_000);
        assert_eq!(model_bytes("large"), 0);
        for f in &KOKORO {
            assert_eq!(f.sha.len(), 64, "{}", f.name);
            assert!(f.name.starts_with("kokoro-") && f.size > 0 && f.size < MAX_BYTES);
        }
        assert!(model_bytes(SPEAK_MODEL) > 360_000_000 && model_bytes(SPEAK_MODEL) < 370_000_000);
        assert!(VOICES.iter().any(|(n, ..)| *n == DEFAULT_VOICE));
        for (prefix, list) in [("parakeet-v3-", &PARAKEET[..]), ("speakers-", &SPEAKERS[..])] {
            for f in list {
                assert_eq!(f.sha.len(), 64, "{}", f.name);
                assert!(f.name.starts_with(prefix) && f.size > 0 && f.size < MAX_BYTES);
            }
        }
        assert!(is_listen_model(PARAKEET_MODEL) && !is_listen_model(SPEAKERS_MODEL) && !is_listen_model(SPEAK_MODEL));
        assert!(model_bytes(PARAKEET_MODEL) > 660_000_000 && model_bytes(PARAKEET_MODEL) < 680_000_000);
        assert!(model_bytes(SPEAKERS_MODEL) > 30_000_000 && model_bytes(SPEAKERS_MODEL) < 32_000_000);
        for (prefix, list) in [("moonshine-", &MOONSHINE[..]), ("supertonic-", &SUPERTONIC[..])] {
            for l in list {
                assert_eq!(l.file.sha.len(), 64, "{}", l.file.name);
                assert!(l.file.sha.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()));
                assert!(l.file.name.starts_with(prefix) && l.file.size > 0 && l.file.size < MAX_BYTES);
                assert_eq!(later_release(l.file.name), Some(RELEASE_0_4));
            }
        }
        // Moonshine, with the speech detector, is a smaller download than Whisper base; Supertonic than Kokoro.
        assert!(model_bytes(MOONSHINE_MODEL) > 140_000_000 && model_bytes(MOONSHINE_MODEL) < model_bytes("base.en"));
        assert!(model_bytes(SUPERTONIC_MODEL) > 140_000_000 && model_bytes(SUPERTONIC_MODEL) < model_bytes(SPEAK_MODEL) / 2);
        assert!(is_listen_model(MOONSHINE_MODEL) && !is_listen_model(SUPERTONIC_MODEL));
        for (_, sha) in PROGRAMS.iter().map(|(_, f, s)| (f, s)) {
            assert!(sha.len() == 64 && sha.bytes().all(|b| b.is_ascii_hexdigit()), "the program's pin is a SHA-256");
        }
        assert!(PROGRAMS.iter().all(|(_, f, _)| f.starts_with(PROGRAM)));
    }

    #[test]
    fn a_voice_name_says_its_model_and_number_and_an_unknown_one_is_the_default() {
        assert_eq!(voice_of("st_m1", SPEAK_MODEL), (SUPERTONIC_MODEL, "st_m1", 5));
        assert_eq!(voice_of("bf_emma", SUPERTONIC_MODEL), (SPEAK_MODEL, "bf_emma", 21));
        assert_eq!(voice_of("", SUPERTONIC_MODEL), (SUPERTONIC_MODEL, SUPERTONIC_DEFAULT, 1));
        assert_eq!(voice_of("Rachel", SPEAK_MODEL), (SPEAK_MODEL, DEFAULT_VOICE, 3));
        assert_eq!(SUPERTONIC_VOICES.len(), 10);
    }

    /// Writes each file of `model` at its size (and the program), as if it had been set up.
    fn set_up(voice: &DeviceVoice, model: &str) {
        std::fs::create_dir_all(voice.dir.join("models")).unwrap();
        std::fs::write(voice.program_path(), b"program").unwrap();
        for f in files(model) {
            std::fs::File::create(voice.file_path(f)).unwrap().set_len(f.size).unwrap();
        }
    }

    #[test]
    fn a_voice_from_a_recording_is_kept_by_its_own_name_and_only_in_its_folder() {
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), Some(("prog.gz".into(), "0".repeat(64))));
        assert_eq!(voice.mine("nano:mine-0a1b"), Some(dir.path().join("mine").join("0a1b.nanovoice")));
        for other in ["nano:mine-", "nano:mine-../../x", "nano:rose", "mobius", "nano:mine-0a1b/.."] {
            assert_eq!(voice.mine(other), None, "{other}");
            assert_eq!(voice.forget_voice(other)["ok"], false, "{other}");
        }
        // The wrong kind of file, then nothing set up, then no encoder: each says what to do.
        assert_eq!(voice.voice_from(&wav(16_000, 1))["ok"], false);
        assert_eq!(voice.voice_from(&wav(24_000, 1))["setup"], true);
        set_up(&voice, NANO_MODEL);
        let got = voice.voice_from(&wav(24_000, 1));
        assert!(got["error"].as_str().unwrap().contains("recording isn't set up"), "{got}");
        assert!(!dir.path().join("mine").exists(), "nothing is kept of a recording that wasn't used");
        assert_eq!(voice.address("nano-speech_encoder_q4f16.onnx"), "http://127.0.0.1:9/nano-speech_encoder_q4f16.onnx");
        // Removing Mobius's voice keeps the person's own.
        std::fs::create_dir_all(dir.path().join("mine")).unwrap();
        std::fs::write(dir.path().join("mine/0a1b.nanovoice"), b"x").unwrap();
        voice.remove(NANO_MODEL);
        assert!(dir.path().join("mine/0a1b.nanovoice").is_file());
        assert_eq!(voice.forget_voice("nano:mine-0a1b")["ok"], true);
        assert!(!dir.path().join("mine/0a1b.nanovoice").exists());
    }

    #[test]
    fn a_new_voice_needs_its_parts_and_removing_them_keeps_the_encoder() {
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), Some(("prog.gz".into(), "0".repeat(64))));
        assert_eq!(voice.make_voice("  ")["error"], "Describe the voice first.");
        assert_eq!(voice.make_voice("a calm man")["setup"], true);
        set_up(&voice, NANO_MODEL);
        assert!(voice.make_voice("a calm man")["error"].as_str().unwrap().contains("new voice isn't set up"));
        assert!(!dir.path().join("mine").exists());
        for f in files(DESIGNER_MODEL) {
            assert!(f.size > 0 && f.size < MAX_BYTES, "{}", f.name);
        }
        set_up(&voice, DESIGNER_MODEL);
        assert!(voice.ready(DESIGNER_MODEL) && voice.ready(NANO_ENCODER_MODEL), "one set-up brings both");
        voice.remove(DESIGNER_MODEL);
        assert!(!voice.ready(DESIGNER_MODEL) && voice.ready(NANO_ENCODER_MODEL));
        let live = DeviceVoice::new(dir.path().to_path_buf(), quiet());
        assert_eq!(live.address("design-text.onnx"), format!("{RELEASE_0_7}design-text.onnx"));
    }

    /// Needs MOBIUS_VOICE_PROGRAM and MOBIUS_NANO_FILES (the release's nano, moonshine and design files).
    #[test]
    #[ignore = "needs the built program, Nano, Moonshine and the voice designer on disk"]
    fn a_new_voice_from_a_description_speaks_with_the_real_program() {
        let (Some(program), Some(nano)) = (std::env::var_os("MOBIUS_VOICE_PROGRAM"), std::env::var_os("MOBIUS_NANO_FILES")) else { return };
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), Some(("prog.gz".into(), "0".repeat(64))));
        std::fs::create_dir_all(dir.path().join("models")).unwrap();
        std::fs::copy(program, voice.program_path()).unwrap();
        for f in [NANO_MODEL, DESIGNER_MODEL, MOONSHINE_MODEL].into_iter().flat_map(needed) {
            std::fs::copy(std::path::Path::new(&nano).join(f.name), voice.file_path(f)).unwrap();
        }
        let describe = std::env::var("MOBIUS_DESCRIBE").unwrap_or_else(|_| "a masked villain, deep, slow and menacing".into());
        let started = Instant::now();
        let made = voice.make_voice(&describe);
        eprintln!("made in {:.1} s: {}", started.elapsed().as_secs_f32(), made["error"]);
        assert_eq!(made["ok"], true, "{made}");
        if let Some(out) = std::env::var_os("MOBIUS_SAMPLE_OUT") {
            use base64::Engine as _;
            std::fs::write(out, base64::engine::general_purpose::STANDARD.decode(made["sample"].as_str().unwrap().rsplit(',').next().unwrap()).unwrap()).unwrap();
        }
        assert!(made["sample"].as_str().unwrap().len() > 50_000, "it can be heard before it is kept");
        assert_eq!(std::fs::read_dir(dir.path().join("mine")).unwrap().count(), 1, "only the voice is kept");
        voice.set_tune(&made["speakTune"]);
        let said = voice.speak("Your meeting moved to three, so there is time for lunch.", made["voice"].as_str().unwrap(), 1.0);
        assert_eq!(said["ok"], true, "{said}");
        if let Some(out) = std::env::var_os("MOBIUS_VOICE_OUT") {
            use base64::Engine as _;
            std::fs::write(out, base64::engine::general_purpose::STANDARD.decode(said["audio"].as_str().unwrap().rsplit(',').next().unwrap()).unwrap()).unwrap();
        }
    }

    /// Needs MOBIUS_VOICE_PROGRAM, MOBIUS_NANO_FILES (the release's nano files) and MOBIUS_NANO_VOICE (a 24 kHz WAV).
    #[test]
    #[ignore = "needs the built program and Nano on disk"]
    fn a_voice_from_a_recording_speaks_with_the_real_program() {
        let (Some(program), Some(nano), Some(recording)) = (std::env::var_os("MOBIUS_VOICE_PROGRAM"), std::env::var_os("MOBIUS_NANO_FILES"), std::env::var_os("MOBIUS_NANO_VOICE")) else { return };
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), Some(("prog.gz".into(), "0".repeat(64))));
        std::fs::create_dir_all(dir.path().join("models")).unwrap();
        std::fs::copy(program, voice.program_path()).unwrap();
        for f in needed(NANO_MODEL).into_iter().chain(needed(NANO_ENCODER_MODEL)) {
            std::fs::copy(std::path::Path::new(&nano).join(f.name), voice.file_path(f)).unwrap();
        }
        let wav = std::fs::read(recording).unwrap();
        let started = Instant::now();
        let made = voice.voice_from(&wav);
        eprintln!("made in {:.1} s", started.elapsed().as_secs_f32());
        assert_eq!(made["ok"], true, "{made}");
        assert_eq!(std::fs::read_dir(dir.path().join("mine")).unwrap().count(), 1, "the recording is not kept");
        let line = "Your meeting moved to three, so there is time for lunch.";
        let mine = voice.speak(line, made["voice"].as_str().unwrap(), 1.0);
        assert_eq!(mine["ok"], true, "{mine}");
        assert_ne!(mine["audio"], voice.speak(line, NANO_VOICE, 1.0)["audio"], "it is not the Studio voice");
        if let Some(out) = std::env::var_os("MOBIUS_VOICE_OUT") {
            use base64::Engine as _;
            std::fs::write(out, base64::engine::general_purpose::STANDARD.decode(mine["audio"].as_str().unwrap().rsplit(',').next().unwrap()).unwrap()).unwrap();
        }
    }

    #[test]
    fn what_is_set_up_listens_and_speaks_when_the_chosen_model_is_not() {
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "https://x/".into(), None);
        // Nothing set up: the choice stands, so Settings can offer to set it up.
        assert_eq!(voice.pick_listener(MOONSHINE_MODEL), MOONSHINE_MODEL);
        assert_eq!(voice.pick_voice("").0, NANO_MODEL, "Mobius's voice is the one offered");
        // Someone who set up Whisper base and Kokoro before Moonshine and Supertonic were the defaults keeps them.
        set_up(&voice, "base.en");
        set_up(&voice, SPEAK_MODEL);
        assert_eq!(voice.pick_listener(MOONSHINE_MODEL), "base.en");
        assert_eq!(voice.pick_voice(""), (SPEAK_MODEL, DEFAULT_VOICE, 3));
        assert_eq!(voice.pick_voice("st_m2").0, SPEAK_MODEL, "a Supertonic voice with only Kokoro here speaks with Kokoro");
        assert_eq!(voice.pick_voice("bf_emma"), (SPEAK_MODEL, "bf_emma", 21));
        // Once Supertonic and Moonshine are set up, they are used, and a chosen Kokoro voice stays Kokoro.
        set_up(&voice, MOONSHINE_MODEL);
        set_up(&voice, SUPERTONIC_MODEL);
        assert_eq!(voice.pick_listener(MOONSHINE_MODEL), MOONSHINE_MODEL);
        assert_eq!(voice.pick_listener("small.en"), MOONSHINE_MODEL, "a chosen model that isn't here falls to one that is");
        assert_eq!(voice.pick_voice(""), (SUPERTONIC_MODEL, SUPERTONIC_DEFAULT, 1));
        assert_eq!(voice.pick_voice("bf_emma"), (SPEAK_MODEL, "bf_emma", 21));
        // With Nano here, it is the voice unless another is chosen; chosen while it is still downloading, the voice
        // that is here reads meanwhile.
        assert_eq!(voice.pick_voice(NANO_VOICE), (SUPERTONIC_MODEL, SUPERTONIC_DEFAULT, 1));
        set_up(&voice, NANO_MODEL);
        assert_eq!(voice.pick_voice(""), (NANO_MODEL, NANO_VOICE, 0));
        assert_eq!(voice.pick_voice("nano:bm_george"), (NANO_MODEL, "bm_george", 16));
        assert_eq!(voice.pick_voice("nano:nobody"), (NANO_MODEL, NANO_VOICE, 0), "an unknown base voice is Mobius's own");
        assert_eq!(voice.pick_voice(NANO_VOICE), (NANO_MODEL, NANO_VOICE, 0));
        assert_eq!(voice.pick_voice("st_m2"), (SUPERTONIC_MODEL, "st_m2", 6));
    }

    #[test]
    fn settings_is_told_which_voice_speaks_until_the_chosen_one_is_set_up() {
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "https://x/".into(), None);
        assert!(voice.status(NANO_MODEL)["meanwhile"].is_null(), "nothing speaks yet");
        set_up(&voice, SPEAK_MODEL);
        assert_eq!(voice.status(NANO_MODEL)["meanwhile"], SPEAK_MODEL);
        assert!(voice.status(SPEAK_MODEL)["meanwhile"].is_null(), "it speaks for itself");
        assert!(voice.status("base.en")["meanwhile"].is_null(), "a listener isn't a voice");
        set_up(&voice, NANO_MODEL);
        assert!(voice.status(NANO_MODEL)["meanwhile"].is_null());
    }

    #[test]
    fn a_base_voice_added_later_is_fetched_without_silencing_mobiuss_voice() {
        let dir = tempfile::tempdir().unwrap();
        let george = NANO_VOICES.iter().find(|v| v.id == "bm_george").unwrap();
        // Nothing answers here, so the fetch fails: the voice that is set up must not notice.
        let voice = Arc::new(DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), Some(("http://127.0.0.1:9/p".into(), String::new()))));
        set_up(&voice, NANO_MODEL);
        std::fs::remove_file(voice.file_path(&george.file)).unwrap();
        assert!(voice.ready(NANO_MODEL));
        assert_eq!(voice.pick_voice("nano:bm_george"), (NANO_MODEL, NANO_VOICE, 0), "read in the Studio voice meanwhile");
        assert_eq!(voice.pick_voice("nano:bm_lewis").1, "bm_lewis");
        voice.update_program();
        assert!(voice.busy.load(Ordering::Acquire) || voice.status(NANO_MODEL)["state"] == "ready");
        while voice.busy.load(Ordering::Acquire) {
            std::thread::sleep(Duration::from_millis(10));
        }
        assert_eq!(voice.status(NANO_MODEL)["state"], "ready");
        std::fs::File::create(voice.file_path(&george.file)).unwrap().set_len(george.file.size).unwrap();
        assert_eq!(voice.pick_voice("nano:bm_george").1, "bm_george");
    }

    #[test]
    fn a_voice_set_up_with_the_earlier_files_gets_the_new_ones_and_keeps_the_old_until_then() {
        let dir = tempfile::tempdir().unwrap();
        let voice = Arc::new(DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), Some(("http://127.0.0.1:9/p".into(), String::new()))));
        let models = dir.path().join("models");
        voice.update_program();
        assert!(!voice.busy.load(Ordering::Acquire) && !models.exists(), "a voice nobody set up is not fetched");
        std::fs::create_dir_all(&models).unwrap();
        for f in NANO_BEFORE {
            std::fs::write(models.join(f), "x").unwrap();
        }
        voice.update_program();
        while voice.busy.load(Ordering::Acquire) {
            std::thread::sleep(Duration::from_millis(10));
        }
        // Nothing answers here, so it failed: the earlier files still say the voice is wanted, and it is tried again.
        assert_eq!(voice.status(NANO_MODEL)["state"], "failed");
        assert!(voice.had_nano());
        set_up(&voice, NANO_MODEL);
        assert!(!voice.had_nano());
        assert_eq!(voice.remove(NANO_MODEL)["ok"], true);
        assert!(NANO_BEFORE.iter().all(|f| !models.join(f).exists()), "removing the voice takes them too");
    }

    #[test]
    fn what_was_here_goes_on_working_until_everything_newer_has_arrived() {
        let dir = tempfile::tempdir().unwrap();
        let voice = Arc::new(DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), Some(("http://127.0.0.1:9/p".into(), String::new()))));
        let models = dir.path().join("models");
        let exe = std::env::consts::EXE_SUFFIX;
        let (older, old) = (dir.path().join(format!("mobius-voice-0.4.0{exe}")), dir.path().join(format!("mobius-voice-0.5.1{exe}")));
        set_up(&voice, SPEAK_MODEL);
        std::fs::remove_file(voice.program_path()).unwrap();
        assert!(!voice.ready(SPEAK_MODEL), "no program at all");
        std::fs::write(&older, b"old").unwrap();
        std::fs::write(&old, b"old").unwrap();
        std::fs::write(dir.path().join(format!("{PROGRAM}.gz.part")), b"half").unwrap();
        for f in NANO_BEFORE {
            std::fs::write(models.join(f), "x").unwrap();
        }
        // Updated, offline: the download fails, and Kokoro and Mobius's voice still speak, with the program they had.
        voice.update_program();
        while voice.busy.load(Ordering::Acquire) {
            std::thread::sleep(Duration::from_millis(10));
        }
        assert_eq!(voice.in_use(), (old.clone(), true));
        assert!(voice.ready(SPEAK_MODEL) && voice.ready(NANO_MODEL));
        assert_eq!(voice.status(NANO_MODEL)["state"], "ready", "nothing to set up again");
        // The new program alone doesn't take over from a voice it can't speak yet.
        std::fs::write(voice.program_path(), b"new").unwrap();
        voice.switch();
        assert_eq!(voice.in_use(), (old.clone(), true));
        assert!(old.exists() && models.join(NANO_BEFORE[0]).exists());
        // Everything is here: it does, and what was there goes.
        set_up(&voice, NANO_MODEL);
        voice.switch();
        assert_eq!(voice.in_use(), (voice.program_path(), false));
        assert!(voice.ready(SPEAK_MODEL) && voice.ready(NANO_MODEL));
        assert!(!old.exists() && !older.exists() && NANO_BEFORE.iter().all(|f| !models.join(f).exists()));
    }

    #[test]
    fn the_quicker_step_is_used_only_by_a_program_that_reads_it() {
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), None);
        let step = |voice: &DeviceVoice| voice.nano_step().file_name().unwrap().to_string_lossy().into_owned();
        set_up(&voice, NANO_MODEL);
        assert_eq!(step(&voice), "nano-step-quick.onnx");
        // Not here yet: the voice speaks as before, and is ready.
        std::fs::remove_file(voice.file_path(&NANO_QUICK.file)).unwrap();
        assert!(voice.ready(NANO_MODEL));
        assert_eq!(step(&voice), "nano-step.onnx");
        // Here before the program that reads it: the earlier one goes on with the step it knows.
        set_up(&voice, NANO_MODEL);
        std::fs::rename(voice.program_path(), dir.path().join(format!("mobius-voice-0.8.0{}", std::env::consts::EXE_SUFFIX))).unwrap();
        assert!(voice.ready(NANO_MODEL));
        assert_eq!(step(&voice), "nano-step.onnx");
    }

    /// `MOBIUS_VOICE_BEFORE`: program 0.5.1, `MOBIUS_NANO_BEFORE`: the folder of its files; and the programs and files of now.
    #[test]
    #[ignore = "needs both voice programs and their files"]
    fn a_voice_speaks_from_its_earlier_files_and_then_from_the_new_ones() {
        let from = |name: &str| std::env::var(name).unwrap_or_else(|_| panic!("set {name}"));
        let (now, before) = (from("MOBIUS_NANO_FILES"), from("MOBIUS_NANO_BEFORE"));
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), Some(("p".into(), String::new())));
        let models = dir.path().join("models");
        std::fs::create_dir_all(&models).unwrap();
        let old = dir.path().join(format!("mobius-voice-0.5.1{}", std::env::consts::EXE_SUFFIX));
        std::fs::copy(from("MOBIUS_VOICE_BEFORE"), &old).unwrap();
        for f in NANO_BEFORE {
            std::fs::copy(Path::new(&before).join(f), models.join(f)).unwrap();
        }
        let (kept, new): (Vec<&File>, Vec<&File>) = NANO.iter().map(|l| &l.file).partition(|f| f.name.ends_with(".nanovoice") || f.name == "nano-tokenizer.json");
        for f in kept {
            std::fs::copy(Path::new(&now).join(f.name), voice.file_path(f)).unwrap();
        }
        voice.set_tune(&json!({ "mood": "calm", "pitch": -1.0 }));
        let first = voice.speak("The earlier voice is still here.", NANO_VOICE, 1.0);
        assert_eq!(first["ok"], true, "{first}");
        assert_eq!(lock(&voice.running).as_ref().map(|r| r.program.clone()), Some(old.clone()));
        std::fs::copy(from("MOBIUS_VOICE_PROGRAM"), voice.program_path()).unwrap();
        for f in new {
            std::fs::copy(Path::new(&now).join(f.name), voice.file_path(f)).unwrap();
        }
        voice.switch();
        assert!(!old.exists() && lock(&voice.running).is_none());
        let then = voice.speak("And now the new one speaks.", NANO_VOICE, 1.0);
        assert_eq!(then["ok"], true, "{then}");
        assert_eq!(lock(&voice.running).as_ref().map(|r| r.program.clone()), Some(voice.program_path()));
    }

    #[test]
    fn an_earlier_program_is_not_asked_for_what_it_may_not_know() {
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), None);
        set_up(&voice, DESIGNER_MODEL);
        assert!(voice.ready(DESIGNER_MODEL));
        std::fs::rename(voice.program_path(), dir.path().join(format!("mobius-voice-0.7.0{}", std::env::consts::EXE_SUFFIX))).unwrap();
        assert!(!voice.ready(DESIGNER_MODEL));
        assert_eq!(program_version(Path::new("mobius-voice-0.10.2.exe")), [0, 10, 2]);
        assert!(program_version(&voice.program_path()) >= NANO_CHANGED);
    }

    #[test]
    fn only_nano_is_given_tags_and_the_voice_box_keeps_only_its_knobs() {
        assert_eq!(without_tags("Okay [laugh] I found it. [long pause] Open [it]? A [link](x) and [1] stay."), "Okay I found it. Open ? A [link](x) and [1] stay.");
        assert_eq!(without_tags("no tags"), "no tags");
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "https://x/".into(), None);
        voice.set_tune(&json!({ "pitch": -2, "warmth": 0.5, "mask": 0.7, "blend": "x", "other": 1, "mood": "calm" }));
        assert_eq!(*lock(&voice.tune), json!({ "pitch": -2.0, "warmth": 0.5, "mask": 0.7, "mood": "calm" }));
        voice.set_tune(&json!({ "blend": { "with": "am_onyx", "amount": 3 } }));
        assert_eq!(*lock(&voice.tune), json!({ "blend": { "with": "am_onyx", "amount": 1.0 } }));
        voice.set_tune(&json!({ "blend": { "with": "/etc/passwd", "amount": 0.5 } }));
        assert_eq!(*lock(&voice.tune), Value::Null);
        voice.set_tune(&json!({ "mood": "../../secret" }));
        assert_eq!(*lock(&voice.tune), Value::Null, "only a mood Mobius has");
        voice.set_tune(&json!({}));
        assert_eq!(*lock(&voice.tune), Value::Null);
        voice.set_check(true, MOONSHINE_MODEL);
        assert!(!voice.check.load(Ordering::Relaxed), "not until Moonshine is set up");
        voice.set_check(true, "base.en");
        assert!(!voice.check.load(Ordering::Relaxed), "never with another listener, which it would push out of memory");
        assert_eq!(voice.address("nano-studio.nanovoice"), "https://x/nano-studio.nanovoice");
        let live = DeviceVoice::new(dir.path().to_path_buf(), quiet());
        assert_eq!(live.address("nano-studio.nanovoice"), format!("{RELEASE_0_5}nano-studio.nanovoice"));
        assert_eq!(live.address("nano-voice-af_sky.nanovoice"), format!("{RELEASE_0_5}nano-voice-af_sky.nanovoice"));
        assert_eq!(live.address("nano-voice-walter.nanovoice"), format!("{RELEASE_0_6}nano-voice-walter.nanovoice"));
        for v in &NANO_VOICES {
            assert!(v.file.sha.len() == 64 && v.file.sha.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()), "{}", v.id);
        }
        assert!(model_bytes(NANO_MODEL) > 355_000_000 && model_bytes(NANO_MODEL) < 370_000_000 && NANO_MOODS.iter().all(|m| NANO.iter().any(|l| l.file.name == format!("nano-mood-{m}.nanovoice"))), "{}", model_bytes(NANO_MODEL));
    }

    #[test]
    fn the_models_added_later_come_from_their_own_release_and_old_programs_are_cleared() {
        let dir = tempfile::tempdir().unwrap();
        let live = DeviceVoice::new(dir.path().to_path_buf(), quiet());
        assert_eq!(live.address("moonshine-tokens.txt"), format!("{RELEASE_0_4}moonshine-tokens.txt"));
        assert_eq!(live.address("whisper-base.en-tokens.txt"), format!("{RELEASE}whisper-base.en-tokens.txt"));
        let test = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), None);
        assert_eq!(test.address("moonshine-tokens.txt"), "http://127.0.0.1:9/moonshine-tokens.txt", "a test serves every file itself");
        for old in ["mobius-voice-0.3.1", "mobius-voice-0.3.2.exe"] {
            std::fs::write(dir.path().join(old), b"old").unwrap();
        }
        std::fs::write(live.program_path(), b"new").unwrap();
        std::fs::write(dir.path().join("voice.log"), b"").unwrap();
        live.remove_old_programs();
        let mut left: Vec<String> = std::fs::read_dir(dir.path()).unwrap().flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        left.sort();
        assert_eq!(left, vec![live.program_path().file_name().unwrap().to_string_lossy().into_owned(), "voice.log".to_owned()]);
    }

    #[test]
    fn a_large_file_is_given_time_to_download_on_a_slow_connection() {
        assert_eq!(body_time(0), Duration::from_secs(60));
        // 3.5 MB/s took about 190 s for Parakeet's encoder; the old flat minute cut it off every time.
        assert!(body_time(PARAKEET[0].size) > Duration::from_secs(40 * 60));
        assert!(body_time(PROGRAM_BYTES) <= Duration::from_secs(2 * 60));
    }

    #[test]
    fn removing_the_speaker_models_keeps_listening() {
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::new(dir.path().to_path_buf(), quiet());
        std::fs::create_dir_all(dir.path().join("models")).unwrap();
        std::fs::write(voice.program_path(), b"x").unwrap();
        for f in std::iter::once(&VAD).chain(PARAKEET.iter()).chain(SPEAKERS.iter()) {
            std::fs::File::create(voice.file_path(f)).unwrap().set_len(f.size).unwrap();
        }
        assert!(voice.ready(PARAKEET_MODEL) && voice.ready(SPEAKERS_MODEL));
        assert_eq!(voice.remove(SPEAKERS_MODEL)["ok"], true);
        assert!(!voice.ready(SPEAKERS_MODEL) && voice.ready(PARAKEET_MODEL) && voice.program_path().exists());
    }

    /// Serves each request from `files` by its path, or 404.
    fn serve(files: Vec<(String, Vec<u8>)>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let mut reader = std::io::BufReader::new(stream.try_clone().unwrap());
                let mut first = String::new();
                let _ = reader.read_line(&mut first);
                let mut line = String::new();
                while reader.read_line(&mut line).is_ok_and(|n| n > 2) {
                    line.clear();
                }
                let path = first.split(' ').nth(1).unwrap_or("/").trim_start_matches('/').to_owned();
                let mut stream = stream;
                match files.iter().find(|(name, _)| *name == path) {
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
        url
    }

    fn quiet() -> mobius_apps::Emit {
        Arc::new(|_: &str, _: Value| {})
    }

    fn wait_until_settled(voice: &DeviceVoice, model: &str) -> Value {
        let deadline = Instant::now() + Duration::from_secs(20);
        while voice.busy.load(Ordering::Acquire) && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
        }
        voice.status(model)
    }

    #[test]
    fn the_program_can_come_from_a_newer_release_than_the_models() {
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "https://x/voice-0.3.1/".into(), None);
        assert_eq!(voice.address("model.onnx"), "https://x/voice-0.3.1/model.onnx");
        assert_eq!(voice.address("https://x/voice-0.3.2/prog.gz"), "https://x/voice-0.3.2/prog.gz");
        let (file, _) = program_build().unwrap_or(("", ""));
        assert!(DeviceVoice::new(dir.path().to_path_buf(), quiet()).program.clone().is_none_or(|(p, _)| p == format!("{PROGRAM_RELEASE}{file}") && p.contains(PROGRAM)));
    }

    #[test]
    fn a_program_that_does_not_match_its_pin_is_deleted_and_never_run() {
        let dir = tempfile::tempdir().unwrap();
        let url = serve(vec![("prog.gz".into(), b"not the program".to_vec())]);
        let voice = Arc::new(DeviceVoice::serving(dir.path().to_path_buf(), quiet(), url, Some(("prog.gz".into(), "0".repeat(64)))));
        voice.setup("base.en");
        let got = wait_until_settled(&voice, "base.en");
        assert_eq!(got["state"], "failed", "{got}");
        assert!(got["message"].as_str().unwrap().contains("doesn't match"));
        assert!(!voice.program_path().exists());
        assert!(std::fs::read_dir(dir.path()).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().ends_with(".part")));
    }

    #[test]
    fn with_no_build_for_this_computer_it_says_so() {
        let dir = tempfile::tempdir().unwrap();
        let voice = Arc::new(DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), None));
        voice.setup("base.en");
        let got = wait_until_settled(&voice, "base.en");
        assert_eq!(got["state"], "failed");
        assert!(got["message"].as_str().unwrap().contains("isn't available on this computer"));
    }

    #[test]
    fn a_recording_before_set_up_points_to_settings_and_another_model_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), Some(("prog.gz".into(), "0".repeat(64))));
        let got = voice.transcribe(&wav(16_000, 1), "base.en", None);
        assert_eq!((got["ok"].clone(), got["setup"].clone()), (json!(false), json!(true)));
        assert_eq!(voice.transcribe(&wav(16_000, 1), "large", None)["ok"], false);
        assert_eq!(voice.status("base.en")["state"], "absent");
    }

    /// The whole way, with the real program and base.en: `MOBIUS_VOICE_RELEASE` is a folder of the release's files
    /// (the program packed as `program.gz`), and `MOBIUS_VOICE_WAV` a 16 kHz recording of speech.
    #[test]
    #[ignore = "needs the program and the base.en files"]
    fn sets_up_from_the_release_and_writes_a_recording_down() {
        let (Some(release), Some(recording)) = (std::env::var_os("MOBIUS_VOICE_RELEASE"), std::env::var_os("MOBIUS_VOICE_WAV")) else { return };
        let files: Vec<(String, Vec<u8>)> = std::fs::read_dir(release).unwrap().flatten().map(|e| (e.file_name().to_string_lossy().into_owned(), std::fs::read(e.path()).unwrap())).collect();
        let program_sha = files.iter().find(|(n, _)| n == "program.gz").map(|(_, b)| hex(&Sha256::digest(b))).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = Arc::clone(&seen);
        let emit: mobius_apps::Emit = Arc::new(move |_: &str, v: Value| lock(&log).push(v["state"].as_str().unwrap_or("").to_owned()));
        let voice = Arc::new(DeviceVoice::serving(dir.path().to_path_buf(), emit, serve(files), Some(("program.gz".into(), program_sha))));
        voice.setup("base.en");
        assert_eq!(wait_until_settled(&voice, "base.en")["state"], "ready");
        assert!(lock(&seen).iter().any(|s| s == "downloading"));
        let wav = std::fs::read(recording).unwrap();
        let first = voice.transcribe(&wav, "base.en", None);
        assert_eq!(first["ok"], true, "{first}");
        assert!(first["text"].as_str().unwrap().to_lowercase().contains("yellow lamps"), "{first}");
        // The program stays up for the next one, and a webm is sent back to be converted.
        assert_eq!(voice.transcribe(&wav, "base.en", None)["ok"], true);
        assert_eq!(voice.transcribe(b"\x1aE\xdf\xa3 webm", "base.en", None)["wav"], true);
        assert_eq!(voice.remove("base.en")["ok"], true);
        assert_eq!(voice.status("base.en")["state"], "absent");
    }

    #[test]
    fn with_no_build_for_this_computer_a_recording_does_not_point_to_settings() {
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), None);
        let got = voice.transcribe(&wav(16_000, 1), "base.en", None);
        assert_eq!((got["ok"].clone(), got["setup"].clone()), (json!(false), Value::Null), "{got}");
    }

    #[test]
    fn speaking_before_set_up_points_to_settings() {
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), Some(("prog.gz".into(), "0".repeat(64))));
        let got = voice.speak("Hello", "af_heart", 1.0);
        assert_eq!((got["ok"].clone(), got["setup"].clone()), (json!(false), json!(true)), "{got}");
        assert_eq!(voice.status(SPEAK_MODEL)["state"], "absent");
        let none = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), None);
        assert_eq!(none.speak("Hello", "af_heart", 1.0)["setup"], Value::Null);
    }

    /// Reads a sentence aloud with the real program and Kokoro: `MOBIUS_VOICE_PROGRAM` is a built mobius-voice and
    /// `MOBIUS_KOKORO` sherpa-onnx's kokoro-multi-lang-v1_0 folder.
    #[test]
    #[ignore = "needs the program and the Kokoro files"]
    fn speaks_with_the_real_program() {
        let (Some(program), Some(kokoro)) = (std::env::var_os("MOBIUS_VOICE_PROGRAM"), std::env::var_os("MOBIUS_KOKORO")) else { return };
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), Some(("prog.gz".into(), "0".repeat(64))));
        std::fs::create_dir_all(dir.path().join("models")).unwrap();
        std::fs::copy(program, voice.program_path()).unwrap();
        for f in &KOKORO {
            std::fs::copy(std::path::Path::new(&kokoro).join(f.name.trim_start_matches("kokoro-")), voice.file_path(f)).unwrap();
        }
        assert!(voice.ready(SPEAK_MODEL));
        let got = voice.speak("Mobius reads your notes aloud, on this computer.", "bf_emma", 1.0);
        assert_eq!(got["ok"], true, "{got}");
        assert!(got["audio"].as_str().unwrap().starts_with("data:audio/wav;base64,UklGR"));
        // A short line said again comes from what was made the first time, at once.
        let first = voice.speak("Ready.", "bf_emma", 1.0);
        let started = Instant::now();
        assert_eq!(voice.speak("Ready.", "bf_emma", 1.0), first);
        assert!(started.elapsed() < Duration::from_millis(50));
        assert!(std::fs::read_dir(dir.path()).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().starts_with("spoken-")));
    }

    /// The whole way with the real program and the models added in 0.4: Supertonic reads a sentence and Moonshine
    /// writes it down again, each in the folder layout Mobius sets up. `MOBIUS_VOICE_PROGRAM` is the built program,
    /// `MOBIUS_MOONSHINE` and `MOBIUS_SUPERTONIC` sherpa-onnx's folders, `MOBIUS_VOICE_MODELS` the one with
    /// silero_vad.onnx.
    #[test]
    #[ignore = "needs the program, Moonshine and Supertonic"]
    fn supertonic_speaks_and_moonshine_hears_it_with_the_real_program() {
        let var = |k: &str| std::env::var_os(k).map(std::path::PathBuf::from);
        let (Some(program), Some(moon), Some(tonic), Some(vad)) = (var("MOBIUS_VOICE_PROGRAM"), var("MOBIUS_MOONSHINE"), var("MOBIUS_SUPERTONIC"), var("MOBIUS_VOICE_MODELS")) else { return };
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::serving(dir.path().to_path_buf(), quiet(), "http://127.0.0.1:9/".into(), Some(("prog.gz".into(), "0".repeat(64))));
        std::fs::create_dir_all(dir.path().join("models")).unwrap();
        std::fs::copy(program, voice.program_path()).unwrap();
        std::fs::copy(vad.join("silero_vad.onnx"), voice.file_path(&VAD)).unwrap();
        for l in MOONSHINE.iter() {
            std::fs::copy(moon.join(l.file.name.trim_start_matches("moonshine-")), voice.file_path(&l.file)).unwrap();
        }
        for l in SUPERTONIC.iter() {
            std::fs::copy(tonic.join(l.file.name.trim_start_matches("supertonic-")), voice.file_path(&l.file)).unwrap();
        }
        assert!(voice.ready(MOONSHINE_MODEL) && voice.ready(SUPERTONIC_MODEL));
        let got = voice.speak("Your meeting with Dana moved to 3:30 on Thursday.", "", 1.0);
        assert_eq!(got["ok"], true, "{got}");
        use base64::Engine as _;
        let wav = base64::engine::general_purpose::STANDARD.decode(got["audio"].as_str().unwrap().trim_start_matches("data:audio/wav;base64,")).unwrap();
        // Supertonic writes 44.1 kHz; listening takes 16 kHz, so it is brought down here as the window does.
        let rate = u32::from_le_bytes(wav[24..28].try_into().unwrap());
        let samples: Vec<i16> = wav[44..].chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect();
        let step = f64::from(rate) / f64::from(LISTEN_RATE);
        #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss, clippy::cast_precision_loss)]
        let down: Vec<i16> = (0..(samples.len() as f64 / step) as usize).map(|i| samples[((i as f64) * step) as usize]).collect();
        let mut sixteen = silence(0);
        for s in &down {
            sixteen.extend_from_slice(&s.to_le_bytes());
        }
        let bytes = u32::try_from(down.len() * 2).unwrap();
        sixteen[4..8].copy_from_slice(&(36 + bytes).to_le_bytes());
        sixteen[40..44].copy_from_slice(&bytes.to_le_bytes());
        let heard = voice.transcribe(&sixteen, MOONSHINE_MODEL, None);
        assert_eq!(heard["ok"], true, "{heard}");
        let text = heard["text"].as_str().unwrap().to_lowercase();
        for word in ["meeting", "dana", "thursday"] {
            assert!(text.contains(word), "{word} missing from {text}");
        }
    }

    #[test]
    fn removing_the_voice_keeps_listening_and_the_program() {
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::new(dir.path().to_path_buf(), quiet());
        std::fs::create_dir_all(dir.path().join("models")).unwrap();
        std::fs::write(voice.program_path(), b"x").unwrap();
        let (_, e, d, t) = whisper("base.en").unwrap();
        for f in [&VAD, e, d, t] {
            std::fs::File::create(voice.file_path(f)).unwrap().set_len(f.size).unwrap();
        }
        std::fs::write(voice.file_path(&KOKORO[0]), b"x").unwrap();
        assert_eq!(voice.remove(SPEAK_MODEL)["ok"], true);
        assert!(!voice.file_path(&KOKORO[0]).exists());
        assert!(voice.ready("base.en") && voice.program_path().exists());
    }

    #[test]
    fn remove_takes_every_file_away() {
        let dir = tempfile::tempdir().unwrap();
        let voice = DeviceVoice::new(dir.path().to_path_buf(), quiet());
        std::fs::create_dir_all(dir.path().join("models")).unwrap();
        std::fs::write(voice.program_path(), b"x").unwrap();
        std::fs::write(voice.file_path(&VAD), b"x").unwrap();
        assert_eq!(voice.remove("base.en")["ok"], true);
        assert!(!voice.program_path().exists() && !voice.file_path(&VAD).exists());
    }
}
