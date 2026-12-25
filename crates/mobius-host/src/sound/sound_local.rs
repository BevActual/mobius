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
//!
//! The Studio voice (docs/design/voice-speed.md) is a sixth, kept in a folder of its own: `moss-tts-server` from the
//! add-on's sound-0.3.0 CUDA build, and MOSS-TTS Local v1.5 (OpenMOSS, Apache-2.0) made smaller for it (about 4.8 GB,
//! `.github/workflows/studio-voice.yml`) with a made-up voice to speak in. NVIDIA only. It is a server that reads
//! aloud: it loads when the Studio voice is first used and stops after two idle minutes. Its events are
//! `mobius:voice-device`, with `model: "studio"`, as Settings' other voices on this computer.
//!
//! Listening (docs/design/audio-understanding.md, "Listening on this computer") is a seventh, in a folder of its own:
//! `mobius-listen` (Mobius's own program around HOT-Step CPP's GGML port, MIT) built for Vulkan, and MOSS-Music
//! (OpenMOSS, Apache-2.0) as GGUFs, about 6.9 GB. No server: each question loads the model, asks and lets the graphics
//! card go again. Its events are `mobius:listening-device`, and `mobius:listening-now` `{ slow }` as it listens.
//!
//! Before any of them loads on the graphics card, it asks for room (model_memory.rs): models not at work rest. A part
//! that runs once uses the processor instead when even then its model wouldn't fit.
//!
//! Pictures and shots (docs/design/pictures-on-this-computer.md) are the eighth and ninth, in a folder of their own:
//! `sd-server` from stable-diffusion.cpp (MIT) built for Vulkan, with FLUX.2 klein 4B (Black Forest Labs, Apache-2.0) for
//! pictures, about 7.1 GB, and FastWan 2.2 5B (FastVideo, Apache-2.0) for shots, about 10.5 GB. What is asked of them is
//! in on_card.rs. Their events are `mobius:picture-device` and `mobius:clip-device`.

use crate::model::model_memory::{Held, Loads, ModelMemory};
use mobius_runtime::download::{Options, Progress, download};
use mobius_runtime::engine::{Asset, Backend, fetch_pinned, nvidia_driver, pick_backend, unpack};
use mobius_runtime::hub::{HubClient, RepoFile};
use mobius_runtime::server::{Tied, end};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock, Weak};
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

/// The Studio voice's program: the add-on's sound-0.3.0 CUDA build (`.github/workflows/sound.yml`), signed, as
/// published (GitHub's digest). Its `moss/moss-tts-server` reads MOSS-TTS Local; the 0.1.0 build predates it.
const STUDIO_VERSION: &str = "0.3.0";
const STUDIO_PROGRAM: (&str, u64, &str) = ("mobius-sound-0.3.0-windows-x64-cuda.zip", 450_505_679, "7ef43cca477f0dcf36116b12300a6968bb6339cdc235fb71d2fc0d3d4e291e9a");
const STUDIO_PROGRAM_RELEASE: &str = "https://github.com/BevActual/mobius/releases/download/sound-0.3.0/";
/// The Studio voice's files, from Mobius's own studio-voice-0.1.0 prerelease (`.github/workflows/studio-voice.yml`):
/// the model (made from ilintar/moss-tts-local-gguf's Q8_0 pair: Q4_0 weights, the same sound; Apache-2.0), its
/// sidecar, and the voice it speaks in (`ref`, made by MOSS itself, no real person's). GitHub keeps a file to 2 GiB,
/// so the model comes in parts, joined here and checked whole.
const STUDIO_RELEASE: &str = "https://github.com/BevActual/mobius/releases/download/studio-voice-0.1.0/";
pub const STUDIO_MODEL: (&str, u64, &str) = ("mobius-studio-voice.gguf", 2_904_361_248, "ff7a9e2ec84e22569eb865bd0f11bc59ad80873a6befab3e211ea8ea7bf75a77");
const STUDIO_PARTS: [(&str, u64, &str); 2] = [
    ("mobius-studio-voice.gguf.1", 2_000_000_000, "5759f7730e0b0767265c54a0ff54d016d401a1957965959105d1db7d5aae985d"),
    ("mobius-studio-voice.gguf.2", 904_361_248, "3682527d46fcaf89ccf494d5bb1d5944b06d4d2e0ab450c17c4e88494c9fa20a"),
];
const STUDIO_FILES: [(&str, u64, &str); 3] = [
    ("mobius-studio-voice.extras.gguf", 1_943_877_056, "11cf0d6fca0828d6b2e8366cf4321e4197a83740c8b6db89b48088085b449c79"),
    ("ref.wav", 1_705_004, "2af7982a2f6eb812eae173331ecef31c82cb53d0d7cca1a916b7079583c8882c"),
    ("ref.json", 83, "5e02bb34bc6df9e1b6dcb29bd05a0dc29dfb5dfe6e5e2853d67d1632f081372b"),
];
/// The Studio voice rests sooner than the others: it holds about 5 GB of the graphics card while loaded.
const STUDIO_IDLE: Duration = Duration::from_secs(2 * 60);
pub const STUDIO_NEEDS: &str = "an NVIDIA graphics card with 8 GB or more";

/// The listening program: its own zip from sound-0.4.0 (`.github/workflows/sound.yml`), signed. Windows only. With None,
/// Settings doesn't offer it (docs/design/audio-understanding.md).
const LISTEN_VERSION: &str = "0.4.0";
const LISTEN_RELEASE: &str = "https://github.com/BevActual/mobius/releases/download/sound-0.4.0/";
const LISTEN_PROGRAM: Option<(&str, u64, &str)> = Some(("mobius-listen-0.4.0-windows-x64.zip", 3_171_997, "bf1cb5100b78dddea9c42b57fbf910e308cec319bec66a6a16a786b51127d82d"));
/// MOSS-Music 8B Instruct (OpenMOSS, Apache-2.0) as GGUF, each half from the repository that has it: the language
/// model at Q4_K_M (as first tried, 2026-12-24) and what hears, at F16, pinned to its commit.
const LISTEN_REPO: &str = "nerualdreming/MOSS-Music-8B-Instruct-GGUF";
const LISTEN_MODEL: (&str, u64, &str) = ("moss-lm-q4_k_m.gguf", 5_188_223_648, "bc2783b68fee6dac606599c4b8f15bff5e37913b8d10fbfb8c550f5667dee3e8");
const LISTEN_EARS: (&str, u64, &str) = ("moss-aud-f16.gguf", 1_724_480_640, "014b971719a9b46586ea78ea3d15f39ac0f1932678e30c72fa63222f8aea5f79");
const LISTEN_EARS_FROM: &str = "https://huggingface.co/scragnog/MOSS-Music-8B-Instruct-GGUF/resolve/9fe86435bd542bf29cbf4984e9e0ab0ea8ca7e00/";
pub const LISTEN_NEEDS: &str = "a graphics card with 10 GB or more (the processor works too, but takes minutes)";
/// The longest one answer is waited for: five minutes of music on the processor takes most of it.
const LISTEN_WITHIN: Duration = Duration::from_secs(20 * 60);
/// The most words (tokens) in one answer.
const LISTEN_WORDS: u32 = 700;

/// The program that makes pictures and shots: its own zip from the Pictures workflow (`.github/workflows/pictures.yml`),
/// signed (published 2026-12-25). With it None nothing offers it.
const PICTURE_VERSION: &str = "0.1.0";
const PICTURE_RELEASE: &str = "https://github.com/BevActual/mobius/releases/download/pictures-0.1.0/";
const PICTURE_PROGRAM: Option<(&str, u64, &str)> = Some(("mobius-pictures-0.1.0-windows-x64.zip", 30_690_888, "99ac28cb15b76de6bffdf9aeaddfb95cf8d7bd6d6b940a0b40c48bd1c3fbab60"));
/// FLUX.2 klein 4B at Q8_0, from revision a09d5bb51ac4000ccd9643d10e9db3ed14200508, with the text encoder it reads with
/// (Qwen3 4B, Apache-2.0) and its VAE, each pinned to its commit. Sizes and SHA-256s as Hugging Face gives them.
const PICTURE_REPO: &str = "unsloth/FLUX.2-klein-4B-GGUF";
const PICTURE_MODEL: (&str, u64, &str) = ("flux-2-klein-4b-Q8_0.gguf", 4_300_644_928, "24a812e8f9b640e21c784164ea48571d8017ca22873696f4badeeabb006d509c");
const PICTURE_FILES: [(&str, &str, u64, &str); 2] = [
    ("reader.gguf", "https://huggingface.co/unsloth/Qwen3-4B-GGUF/resolve/22c9fc8a8c7700b76a1789366280a6a5a1ad1120/Qwen3-4B-Q4_K_M.gguf", 2_497_281_312, "f6f851777709861056efcdad3af01da38b31223a3ba26e61a4f8bf3a2195813a"),
    ("vae.safetensors", "https://huggingface.co/Comfy-Org/Flux-2-Klein-4B/resolve/5b3abca5c0dc1ecd4eaf3340868d09063fc1c965/split_files/vae/flux2-vae.safetensors", 336_211_292, "868fe7b343cc8f3a19dbcfcafbc3d5f888802be3f89bd81b65b3621a066ce8f3"),
];
const GIB: u64 = 1024 * 1024 * 1024;
pub const PICTURE_NEEDS: &str = "a graphics card with 8 GB or more";
/// FastWan 2.2 5B at Q8_0, from revision 3e8fe5537b1200654868aa24ea8d0f4012fb3a1e, with UMT5 XXL and Wan 2.2's VAE.
const CLIP_REPO: &str = "Green-Sky/FastWan2.2-TI2V-5B-FullAttn-GGUF";
const CLIP_MODEL: (&str, u64, &str) = ("FastWan2.2-TI2V-5B-q8_0.gguf", 5_412_844_128, "b62f50ff87c4dfa2910c6883d45015e05b709366581698b302e259e7f25c9208");
const CLIP_FILES: [(&str, &str, u64, &str); 2] = [
    ("reader.gguf", "https://huggingface.co/city96/umt5-xxl-encoder-gguf/resolve/b535255bee98c2b0a59ea7c0ae2dcd0c6657b3b7/umt5-xxl-encoder-Q4_K_M.gguf", 3_655_145_312, "17cf97a5bbbc60a646d6105b832b6f657ce904a8a1ad970e4b59df0c67584a40"),
    ("vae.safetensors", "https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged/resolve/5df3a4a3ed0628002308022198249dbbbd045d09/split_files/vae/wan2.2_vae.safetensors", 1_409_400_960, "e40321bd36b9709991dae2530eb4ac303dd168276980d3e9bc4b6e2b75fed156"),
];
pub const CLIP_NEEDS: &str = "a graphics card with 12 GB or more, and 16 GB of memory";

/// The program that makes 3D models: its own zip from the Models workflow (`.github/workflows/models.yml`), signed. None
/// until that build is published, and with it None nothing offers it.
const MODEL_MAKER_VERSION: &str = "0.1.0";
const MODEL_MAKER_RELEASE: &str = "https://github.com/BevActual/mobius/releases/download/models-0.1.0/";
const MODEL_MAKER_PROGRAM: Option<(&str, u64, &str)> = None;
/// TRELLIS.2 (Microsoft, MIT) as trellis.cpp's author keeps it, at Q4, from revision
/// b351a711f70feb136c98297c501a69b28586e594. Two parts are others': `birefnet` (MIT) finds the thing in its picture, and
/// `dinov3` (Meta, under the DINOv3 License, which is shown where this is set up) sees what it is.
const MODEL_MAKER_REPO: &str = "ilintar/trellis2-gguf";
const MODEL_MAKER_FILES: [(&str, u64, &str); 10] = [
    ("q4/birefnet.gguf", 882_749_024, "10c5dd4dcac904cf81c9a16180eb66f167dd52ab55867f54a44567b0b2babbc1"),
    ("q4/dinov3.gguf", 172_662_976, "6473cf96fd275bf84f5cc0556975a2abaa10b641e4a07101dcad561df1917ef2"),
    ("q4/shape_dec.gguf", 845_423_552, "79a52ddfed3454f724683940c11cfbfcf76c427ab3b7fdeb4c3cfc6d26647de4"),
    ("q4/shape_flow_1024.gguf", 730_520_576, "54e49e3408b9f77bdc85c3f5a400a58a1d9fc091e111986eda7caeaea621b305"),
    ("q4/shape_flow_512.gguf", 730_520_576, "de7b87a92280035258c94314258e3b8314de39e5f001eac1ada0b4087785fb63"),
    ("q4/ss_dec.gguf", 147_379_392, "2790b5eecb261cc877d9bf175ce2bd6dd48cd65be8c042c5f5bc023dfca01cf7"),
    ("q4/ss_flow.gguf", 730_496_672, "a43c6393ee4a763a03e382de750d4f62752bacf969940442fd856230e62b88c2"),
    ("q4/tex_dec.gguf", 845_414_272, "20b208e402db907c6800dd4ad486a0d6e927e4511a6ff87fb51049794988927b"),
    ("q4/tex_flow_1024.gguf", 730_548_224, "028d3be82075f8a4d8b4bd08985e1215ac3783ed332dbf7e8fd6535fcdd3d5a8"),
    ("q4/tex_flow_512.gguf", 730_548_224, "fff7bca6418ad607b8b9ff24034ff63f591d0a9b72f308960bffd6f5cd17390b"),
];
pub const MODEL_MAKER_NEEDS: &str = "a graphics card with 12 GB or more";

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
    /// MOSS-TTS Local through `moss-tts-server`: the Studio voice, reading aloud.
    Studio,
    /// MOSS-Music through `mobius-listen`: a recording heard, and a question about it answered. Not a server.
    Listen,
    /// FLUX.2 klein through `sd-server`: pictures.
    Picture,
    /// FastWan through the same `sd-server`: a few seconds of film.
    Clip,
    /// TRELLIS.2 through `trellis-server`: a 3D model from pictures.
    Model,
}

impl Kind {
    /// The server, from the program's folder.
    fn server(self) -> String {
        match self {
            Kind::Sound | Kind::Studio => format!("moss/moss-tts-server{}", std::env::consts::EXE_SUFFIX),
            Kind::Loop => format!("ace/ace-server{}", std::env::consts::EXE_SUFFIX),
            Kind::Stems => format!("demucs/mobius-demucs{}", std::env::consts::EXE_SUFFIX),
            Kind::Voice | Kind::Sing => format!("voice/audiocpp_cli{}", std::env::consts::EXE_SUFFIX),
            Kind::Listen => format!("listen/mobius-listen{}", std::env::consts::EXE_SUFFIX),
            Kind::Picture | Kind::Clip => format!("sd/sd-server{}", std::env::consts::EXE_SUFFIX),
            Kind::Model => format!("trellis/trellis-server{}", std::env::consts::EXE_SUFFIX),
        }
    }

    fn event(self) -> &'static str {
        match self {
            Kind::Sound => EVENT,
            Kind::Loop => "mobius:loop-device",
            Kind::Stems => "mobius:stems-device",
            Kind::Voice => "mobius:voice-device",
            Kind::Sing => "mobius:sing-device",
            Kind::Studio => "mobius:voice-device",
            Kind::Listen => "mobius:listening-device",
            Kind::Picture => "mobius:picture-device",
            Kind::Clip => "mobius:clip-device",
            Kind::Model => "mobius:model-device",
        }
    }

    fn needs(self) -> &'static str {
        match self {
            Kind::Sound => NEEDS,
            Kind::Loop => LOOP_NEEDS,
            Kind::Stems => "nothing more than this computer's processor",
            Kind::Voice | Kind::Sing => "a graphics card with 4 GB or more (the processor works too, slowly)",
            Kind::Studio => STUDIO_NEEDS,
            Kind::Listen => LISTEN_NEEDS,
            Kind::Picture => PICTURE_NEEDS,
            Kind::Clip => CLIP_NEEDS,
            Kind::Model => MODEL_MAKER_NEEDS,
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
            Kind::Studio => "studio voice",
            Kind::Listen => "listening",
            Kind::Picture => "picture",
            Kind::Clip => "shot",
            Kind::Model => "3D model",
        }
    }

    /// What the add-on is called when something goes wrong with it.
    fn add_on(self) -> &'static str {
        match self {
            Kind::Picture | Kind::Clip => "picture add-on",
            Kind::Model => "3D model add-on",
            _ => "sound add-on",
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

    /// The pinned files for the Studio voice: the CUDA build of the program with its runtime, and the voice's files.
    /// Only for NVIDIA cards: the Vulkan build hasn't been tried with this model.
    #[must_use]
    pub fn pinned_studio() -> Sources {
        let sound = Sources::pinned();
        let asset = |(name, size, sha): (&str, u64, &str), base: &str| Asset { name: name.to_owned(), url: format!("{base}{name}"), size, sha256: sha.to_owned() };
        let cuda = cfg!(windows) && sound.backend == Backend::Cuda12;
        Sources {
            kind: Kind::Studio,
            program: cuda.then(|| asset(STUDIO_PROGRAM, STUDIO_PROGRAM_RELEASE)),
            runtime: sound.runtime.clone().filter(|_| cuda),
            repo: "studio".into(),
            models: Vec::new(),
            extras: STUDIO_PARTS.iter().chain(STUDIO_FILES.iter()).map(|f| asset(*f, STUDIO_RELEASE)).collect(),
            ..sound
        }
    }

    /// The pinned files for listening: its own program, and MOSS-Music.
    #[must_use]
    pub fn pinned_listen() -> Sources {
        let asset = |(name, size, sha): (&str, u64, &str), base: &str| Asset { name: name.to_owned(), url: format!("{base}{name}"), size, sha256: sha.to_owned() };
        Sources {
            kind: Kind::Listen,
            backend: Backend::Vulkan,
            program: LISTEN_PROGRAM.filter(|_| cfg!(windows)).map(|p| asset(p, LISTEN_RELEASE)),
            runtime: None,
            hub: "https://huggingface.co".into(),
            repo: LISTEN_REPO.into(),
            models: vec![RepoFile { path: LISTEN_MODEL.0.to_owned(), size: LISTEN_MODEL.1, sha256: Some(LISTEN_MODEL.2.to_owned()) }],
            extras: vec![asset(LISTEN_EARS, LISTEN_EARS_FROM)],
        }
    }

    /// The pinned files for pictures, or for shots: one program, and each its own model with what it reads words with.
    #[must_use]
    pub fn pinned_pictures(kind: Kind) -> Sources {
        let (repo, model, files) = if kind == Kind::Clip { (CLIP_REPO, CLIP_MODEL, CLIP_FILES) } else { (PICTURE_REPO, PICTURE_MODEL, PICTURE_FILES) };
        Sources {
            kind,
            backend: Backend::Vulkan,
            program: PICTURE_PROGRAM.filter(|_| cfg!(windows)).map(|(name, size, sha)| Asset { name: name.to_owned(), url: format!("{PICTURE_RELEASE}{name}"), size, sha256: sha.to_owned() }),
            runtime: None,
            hub: "https://huggingface.co".into(),
            repo: repo.into(),
            models: vec![RepoFile { path: model.0.to_owned(), size: model.1, sha256: Some(model.2.to_owned()) }],
            extras: files.iter().map(|(name, url, size, sha)| Asset { name: (*name).to_owned(), url: (*url).to_owned(), size: *size, sha256: (*sha).to_owned() }).collect(),
        }
    }

    /// The pinned files for 3D models: the program, and TRELLIS.2 with the two it sees with.
    #[must_use]
    pub fn pinned_models() -> Sources {
        Sources {
            kind: Kind::Model,
            backend: Backend::Vulkan,
            program: MODEL_MAKER_PROGRAM.filter(|_| cfg!(windows)).map(|(name, size, sha)| Asset { name: name.to_owned(), url: format!("{MODEL_MAKER_RELEASE}{name}"), size, sha256: sha.to_owned() }),
            runtime: None,
            hub: "https://huggingface.co".into(),
            repo: MODEL_MAKER_REPO.into(),
            models: MODEL_MAKER_FILES.iter().map(|(p, s, h)| RepoFile { path: (*p).to_owned(), size: *s, sha256: Some((*h).to_owned()) }).collect(),
            extras: Vec::new(),
        }
    }

    fn bytes(&self) -> u64 {
        self.program.iter().chain(self.runtime.iter()).chain(self.extras.iter()).map(|a| a.size).sum::<u64>() + self.models.iter().map(|f| f.size).sum::<u64>()
    }

    /// Whether everything needed is pinned: a build for this card, and its runtime where it needs one.
    fn complete(&self) -> bool {
        self.program.is_some() && (matches!(self.kind, Kind::Stems | Kind::Voice | Kind::Sing | Kind::Listen) || self.backend != Backend::Cuda12 || self.runtime.is_some())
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
    /// It was told to stop and has not gone yet. It is asked nothing more, and told again until it has.
    ending: bool,
    _tied: Tied,
}

impl Server {
    /// Stops it. Whether it has gone, and its memory with it.
    fn end(&mut self) -> bool {
        self.ending = true;
        end(&mut self.child)
    }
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
    /// How many things it is doing now.
    working: Arc<AtomicUsize>,
    memory: OnceLock<Weak<ModelMemory>>,
}

/// Held while a model is at work, so it isn't stopped, however long the work takes.
pub struct AtWork {
    working: Arc<AtomicUsize>,
    server: Arc<Mutex<Option<Server>>>,
}

impl Drop for AtWork {
    fn drop(&mut self) {
        // Its slot is only taken while it starts or stops, and then it needs no word of when it was used.
        if let Ok(mut slot) = self.server.try_lock()
            && let Some(s) = slot.as_mut()
        {
            s.used = Instant::now();
        }
        self.working.fetch_sub(1, Ordering::AcqRel);
    }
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

    /// The Studio voice on this computer, kept in `dir` (Mobius's data folder `/studio-voice`): a folder of its own,
    /// as its program build is newer than the one Make sounds runs.
    pub fn studio(dir: PathBuf, emit: crate::bridge::Emit) -> DeviceSound {
        DeviceSound::serving(dir, emit, Sources::pinned_studio())
    }

    /// Listening to recordings on this computer, kept in `dir` (Mobius's data folder `/listening`).
    pub fn listening(dir: PathBuf, emit: crate::bridge::Emit) -> DeviceSound {
        DeviceSound::serving(dir, emit, Sources::pinned_listen())
    }

    /// Making pictures on this computer, kept in `dir` (Mobius's data folder `/pictures`).
    pub fn pictures(dir: PathBuf, emit: crate::bridge::Emit) -> DeviceSound {
        DeviceSound::serving(dir, emit, Sources::pinned_pictures(Kind::Picture))
    }

    /// Making shots on this computer, kept in the same `dir`: the program is shared.
    pub fn clips(dir: PathBuf, emit: crate::bridge::Emit) -> DeviceSound {
        DeviceSound::serving(dir, emit, Sources::pinned_pictures(Kind::Clip))
    }

    /// Making 3D models on this computer, kept in `dir` (Mobius's data folder `/models-made`).
    pub fn models(dir: PathBuf, emit: crate::bridge::Emit) -> DeviceSound {
        DeviceSound::serving(dir, emit, Sources::pinned_models())
    }

    /// The server a test names for pictures (`MOBIUS_PICTURE_URL`), shots (`MOBIUS_CLIP_URL`) or 3D models
    /// (`MOBIUS_MODEL_URL`): with it, the part counts as set up.
    fn stand_in_url(&self) -> Option<String> {
        let name = match self.sources.kind {
            Kind::Picture => "MOBIUS_PICTURE_URL",
            Kind::Clip => "MOBIUS_CLIP_URL",
            Kind::Model => "MOBIUS_MODEL_URL",
            _ => return None,
        };
        std::env::var(name).ok().filter(|u| !u.is_empty())
    }

    /// Whether what it makes can be asked for now.
    #[must_use]
    pub fn makes(&self) -> bool {
        self.stand_in_url().is_some() || self.ready()
    }

    /// Whether the server is running now (loaded, so asking it costs no wait). Never waits: while the server is being
    /// started, its slot is held, and that counts as not running yet.
    #[must_use]
    pub fn running(&self) -> bool {
        match self.server.try_lock() {
            Ok(mut slot) => slot.as_mut().is_some_and(|s| s.child.try_wait().ok().flatten().is_none()),
            Err(std::sync::TryLockError::Poisoned(p)) => p.into_inner().as_mut().is_some_and(|s| s.child.try_wait().ok().flatten().is_none()),
            Err(std::sync::TryLockError::WouldBlock) => false,
        }
    }

    /// Reads `text` aloud with the Studio voice, starting it first if it isn't running (a few seconds), as a WAV.
    /// Numbers and the like are said in words first: MOSS reads raw digits badly. A short fade at each end keeps the
    /// sentences from clicking where they meet.
    pub fn speak(&self, text: &str) -> Result<Vec<u8>, String> {
        if self.sources.kind != Kind::Studio {
            return Err("Only the Studio voice reads aloud.".into());
        }
        let _at_work = self.at_work();
        let url = self.url().ok_or("The Studio voice isn't set up yet. Set it up in Settings, Voice.")??;
        let wav = read_aloud(&url, text);
        if let Some(s) = lock(&self.server).as_mut() {
            s.used = Instant::now();
        }
        wav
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
            working: Arc::default(),
            memory: OnceLock::new(),
        }
    }

    /// Who looks after the graphics card's memory: asked for room before a model loads.
    pub fn set_memory(&self, memory: &Arc<ModelMemory>) {
        let _ = self.memory.set(Arc::downgrade(memory));
    }

    /// It is at work until this is dropped.
    #[must_use]
    pub fn at_work(&self) -> AtWork {
        self.working.fetch_add(1, Ordering::AcqRel);
        AtWork { working: Arc::clone(&self.working), server: Arc::clone(&self.server) }
    }

    /// The size of the model's files.
    fn weights(&self) -> u64 {
        let models: u64 = self.sources.models.iter().map(|f| f.size).sum();
        let extras: u64 = self.sources.extras.iter().filter(|a| !STUDIO_PARTS.iter().any(|(n, ..)| *n == a.name)).map(|a| a.size).sum();
        models + extras + if self.sources.kind == Kind::Studio { STUDIO_MODEL.1 } else { 0 }
    }

    /// What it holds on the graphics card once loaded: the model and some working space (the Studio voice's 4.9 GB
    /// takes 5.3 GB).
    fn needed(&self) -> u64 {
        // One part of these is on the card at a time (`--offload-to-cpu`): the largest, and what it works in.
        // Measured on a 12 GB card: 6.3 GB for a picture made from another, 6.1 GB for a shot of 3 seconds. A shot of 5
        // seconds and a picture made from four others work in more, so both have room to spare.
        match self.sources.kind {
            Kind::Picture => return PICTURE_MODEL.1 + 2 * GIB,
            Kind::Clip => return CLIP_MODEL.1 + 2 * GIB,
            // It keeps all its parts, and a fine shape takes a good deal more to work in.
            Kind::Model => return self.weights() + 3 * GIB,
            _ => {}
        }
        let weights = self.weights();
        weights + (weights / 12).max(512 * 1024 * 1024)
    }

    /// Makes room for the model, as far as others can rest. Returns what is free, when the card says.
    fn make_room(&self) -> Option<u64> {
        // The Studio voice has a stand-in for the sentence, so it doesn't push out a model in the middle of a talk.
        self.memory.get().and_then(Weak::upgrade)?.make_room(self.name(), self.needed(), self.sources.kind == Kind::Studio)
    }

    /// Whether the model fits on the graphics card now, once others have rested. Yes when nothing says otherwise.
    #[must_use]
    pub fn fits(&self) -> bool {
        self.make_room().is_none_or(|free| free >= self.needed())
    }

    /// For a part that runs once: makes room, and says whether it has to use the processor all the same.
    fn on_processor(&self) -> bool {
        self.make_room().is_some_and(|free| free < self.weights()) || self.job_in_the_way()
    }

    /// Whether a picture or a shot is being made and this model would take the memory from under it.
    fn job_in_the_way(&self) -> bool {
        self.memory.get().and_then(Weak::upgrade).is_some_and(|m| m.job_in_the_way(self.name(), self.needed()))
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
            Kind::Studio => self.dir.join(format!("{STUDIO_VERSION}-{}", self.sources.backend.id())),
            Kind::Listen => self.dir.join(format!("{LISTEN_VERSION}-listen")),
            Kind::Picture | Kind::Clip => self.dir.join(format!("{PICTURE_VERSION}-pictures")),
            Kind::Model => self.dir.join(format!("{MODEL_MAKER_VERSION}-trellis")),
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
    /// `MOBIUS_STEMS_MODEL`, or `MOBIUS_VOICE_…`, or `MOBIUS_LISTEN_…`): with them, the part counts as set up.
    fn stand_ins(&self) -> Option<(PathBuf, PathBuf)> {
        let prefix = match self.sources.kind {
            Kind::Stems => "MOBIUS_STEMS",
            Kind::Voice | Kind::Sing => "MOBIUS_VOICE",
            Kind::Listen => "MOBIUS_LISTEN",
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
        if self.sources.kind == Kind::Studio {
            let here = |(name, size, _): &(&str, u64, &str)| std::fs::metadata(self.extra_path(name)).is_ok_and(|m| m.len() == *size);
            return self.server_path().is_file() && here(&STUDIO_MODEL) && STUDIO_FILES.iter().all(here);
        }
        self.server_path().is_file()
            && self.sources.models.iter().all(|f| std::fs::metadata(self.model_path(f)).is_ok_and(|m| m.len() == f.size))
            && self.sources.extras.iter().all(|a| std::fs::metadata(self.extra_path(&a.name)).is_ok_and(|m| m.len() == a.size))
    }

    /// What it's doing: `{ state, done, total, bytes, needs, message?, offline? }`.
    pub fn status(&self) -> Value {
        let state = lock(&self.state).clone();
        let state = match state {
            State::Ready | State::Absent if self.ready() || self.stand_ins().is_some() || self.stand_in_url().is_some() => State::Ready,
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
        if self.sources.kind == Kind::Studio {
            v["model"] = json!("studio");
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
            return failed(match self.sources.kind {
                Kind::Picture | Kind::Clip => "Making pictures and shots isn't available for this computer yet.",
                Kind::Model => "Making 3D models isn't available for this computer yet.",
                _ => "Making sounds on this computer isn't available for this computer yet.",
            });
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
                Err((message, offline)) => State::Failed { message: message.replace("sound add-on", me.sources.kind.add_on()), offline },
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
        let joined = |(name, size, _): (&str, u64, &str)| std::fs::metadata(self.extra_path(name)).is_ok_and(|m| m.len() == size);
        for asset in &sources.extras {
            let path = self.extra_path(&asset.name);
            let part = STUDIO_PARTS.iter().any(|(n, ..)| *n == asset.name);
            if std::fs::metadata(&path).is_ok_and(|m| m.len() == asset.size) || (part && joined(STUDIO_MODEL)) {
                continue;
            }
            std::fs::create_dir_all(path.parent().unwrap_or(&self.dir)).map_err(keep)?;
            fetch_pinned(asset, &path, &self.program_progress, &self.cancel).map_err(net)?;
        }
        if sources.kind == Kind::Studio && !joined(STUDIO_MODEL) {
            let parts: Vec<PathBuf> = STUDIO_PARTS.iter().map(|(n, ..)| self.extra_path(n)).collect();
            join_checked(&parts, &self.extra_path(STUDIO_MODEL.0), STUDIO_MODEL.2).map_err(|e| (format!("The Studio voice could not be put together: {e}"), false))?;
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
            Err(e) => Err(failed(format!("The {} could not be removed: {e}", self.sources.kind.add_on()))),
        };
        // These have a folder to themselves.
        if matches!(self.sources.kind, Kind::Studio | Kind::Listen | Kind::Model) {
            if let Err(e) = gone(&self.dir) {
                return e;
            }
            self.set(State::Absent);
            return json!({ "ok": true });
        }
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
        if matches!(self.sources.kind, Kind::Picture | Kind::Clip) {
            if let Err(e) = gone(&self.dir.join(self.sources.kind.what())) {
                return e;
            }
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
        let mut slot = lock(&self.server);
        if slot.as_mut().is_some_and(Server::end) {
            *slot = None;
        }
    }

    /// The running server's address, starting it first when it isn't running. None when the add-on isn't set up.
    pub fn url(&self) -> Option<Result<String, String>> {
        if let Some(url) = self.stand_in_url() {
            return Some(Ok(url));
        }
        if !self.ready() {
            return None;
        }
        let mut slot = lock(&self.server);
        if slot.as_mut().is_some_and(|s| s.child.try_wait().ok().flatten().is_some()) {
            *slot = None;
        }
        if slot.as_ref().is_some_and(|s| s.ending) {
            if !slot.as_mut().is_some_and(Server::end) {
                return Some(Err(format!("The {} model is still being stopped. Try again in a moment.", self.sources.kind.what())));
            }
            *slot = None;
        }
        // A running server that takes its memory anew for each piece of work needs the room each time.
        if slot.is_none() || self.by_turns() {
            self.make_room();
            if self.job_in_the_way() {
                return Some(Err("A picture or a shot is being made on this computer, and the graphics card has no room for this beside it. Try again when it is done.".into()));
            }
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
        if matches!(self.sources.kind, Kind::Stems | Kind::Voice | Kind::Sing | Kind::Listen) {
            return Err(format!("The {} program is not a server.", self.sources.kind.what()));
        }
        let mut command = Command::new(self.server_path());
        match self.sources.kind {
            Kind::Stems | Kind::Voice | Kind::Sing | Kind::Listen => {}
            Kind::Picture | Kind::Clip => {
                let clip = self.sources.kind == Kind::Clip;
                command.arg("--diffusion-model").arg(self.model_path(&self.sources.models[0]));
                command.arg(if clip { "--t5xxl" } else { "--llm" }).arg(self.extra_path("reader.gguf")).arg("--vae").arg(self.extra_path("vae.safetensors"));
                // Each part of the model is on the card only while it works, so cards with less memory manage.
                command.arg("--offload-to-cpu").args(["--flash-attn", "off,diffusion=on"]).arg("--no-media-view");
            }
            Kind::Model => {
                let model = self.model_path(&self.sources.models[0]);
                command.arg("--models").arg(model.parent().unwrap_or(&self.dir));
            }
            Kind::Studio => {
                command.arg("--model").arg(self.extra_path(STUDIO_MODEL.0)).args(["--no-webui", "--n-ctx", "512", "--n-batch", "64"]).arg("--voice-dir").arg(self.dir.join(Kind::Studio.what()));
            }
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
            .args(if matches!(self.sources.kind, Kind::Picture | Kind::Clip) { ["--listen-ip", "127.0.0.1", "--listen-port"] } else { ["--host", "127.0.0.1", "--port"] })
            .arg(port.to_string())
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
        let tied = Tied::to_us(&child);
        let url = format!("http://127.0.0.1:{port}");
        let http: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false).timeout_global(Some(Duration::from_secs(2))).build().into();
        let deadline = Instant::now() + START_WITHIN;
        loop {
            if let Ok(Some(status)) = child.try_wait() {
                return Err(format!("The {} server stopped as it started ({status}). Its log is in {}.", self.sources.kind.what(), self.dir.join(log_name).display()));
            }
            // moss-tts-server says it is ready at /health; ace-server is ready once it answers at all.
            let up = match self.sources.kind {
                Kind::Sound | Kind::Studio | Kind::Model => http.get(&format!("{url}/health")).call().is_ok_and(|r| r.status().as_u16() == 200),
                Kind::Loop | Kind::Stems | Kind::Voice | Kind::Sing | Kind::Listen => http.get(&format!("{url}/")).call().is_ok(),
                Kind::Picture | Kind::Clip => http.get(&format!("{url}/sdcpp/v1/capabilities")).call().is_ok_and(|r| r.status().as_u16() == 200),
            };
            if up {
                break;
            }
            if Instant::now() > deadline {
                end(&mut child);
                return Err(format!("The {} model took too long to load, so it was stopped.", self.sources.kind.what()));
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        let (server, working) = (Arc::downgrade(&self.server), Arc::clone(&self.working));
        let idle = if self.sources.kind == Kind::Studio { STUDIO_IDLE } else { IDLE };
        let _ = std::thread::Builder::new().name("mobius-sound-idle".into()).spawn(move || {
            loop {
                std::thread::sleep(Duration::from_secs(10));
                let Some(server) = server.upgrade() else { return };
                let mut slot = lock(&server);
                match slot.as_mut() {
                    Some(s) if s.ending || s.used.elapsed() >= idle && working.load(Ordering::Acquire) == 0 => {
                        if s.end() {
                            *slot = None;
                            return;
                        }
                    }
                    Some(_) => {}
                    None => return,
                }
            }
        });
        Ok(Server { child, url, used: Instant::now(), ending: false, _tied: tied })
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

    /// Has MOSS-Music hear each recording (a 16 kHz mono 16-bit WAV) and answer its question, in order. The program and
    /// models are the ones set up here, or the stand-ins named by `MOBIUS_LISTEN_PROGRAM` and `MOBIUS_LISTEN_MODEL`
    /// (tests; the model is given first too, so a script can be run by Node). One at a time.
    pub fn listen(&self, asks: &[(Vec<u8>, String)]) -> Result<Vec<String>, String> {
        match self.stand_ins() {
            Some((p, m)) => self.listen_with(&p, [&m, &m], true, asks),
            None if self.ready() => self.listen_with(&self.server_path(), [&self.extra_path(LISTEN_EARS.0), &self.model_path(&self.sources.models[0])], false, asks),
            None => Err("Listening on this computer isn't set up yet. The person can set it up in Settings, AI model, Hearing.".into()),
        }
    }

    pub(crate) fn listen_with(&self, program: &Path, models: [&Path; 2], lead: bool, asks: &[(Vec<u8>, String)]) -> Result<Vec<String>, String> {
        if self.busy.swap(true, Ordering::AcqRel) {
            return Err("Mobius is already listening to something. Wait for it to finish.".into());
        }
        let work = self.dir.join("work");
        let answers = self.run_listen(program, models, lead, asks, &work);
        let _ = std::fs::remove_dir_all(&work);
        (self.emit)("mobius:listening-now", json!({ "slow": false }));
        self.busy.store(false, Ordering::Release);
        answers
    }

    fn run_listen(&self, program: &Path, models: [&Path; 2], lead: bool, asks: &[(Vec<u8>, String)], work: &Path) -> Result<Vec<String>, String> {
        let _at_work = self.at_work();
        let kept = |e: std::io::Error| format!("The recording could not be made ready to listen to: {e}");
        std::fs::create_dir_all(work).map_err(kept)?;
        let mut command = Command::new(program);
        if lead {
            command.arg(models[0]);
        }
        command.args(models).arg(LISTEN_WORDS.to_string());
        let mut outs = Vec::new();
        for (i, (wav, question)) in asks.iter().enumerate() {
            let [sound, ask, out] = [format!("{i}.wav"), format!("{i}.ask.txt"), format!("{i}.answer.txt")].map(|n| work.join(n));
            std::fs::write(&sound, wav).map_err(kept)?;
            std::fs::write(&ask, question).map_err(kept)?;
            command.arg(sound).arg(ask).arg(&out);
            outs.push(out);
        }
        let slow = self.on_processor();
        if slow {
            command.env("GGML_BACKEND", "CPU");
        }
        // Said while it runs: minutes with no word why would read as stuck.
        (self.emit)("mobius:listening-now", json!({ "slow": slow }));
        // Kept in a file, so a talkative program never waits for its words to be read.
        let log = work.join("log.txt");
        command.current_dir(program.parent().unwrap_or(&self.dir)).stdin(Stdio::null()).stdout(Stdio::null()).stderr(std::fs::File::create(&log).map_err(kept)?);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000); // no console window
        }
        let mut child = command.spawn().map_err(|e| format!("The listening program could not start: {e}"))?;
        let started = Instant::now();
        let status = loop {
            match child.try_wait() {
                Ok(Some(status)) => break status,
                Ok(None) if started.elapsed() < LISTEN_WITHIN => std::thread::sleep(Duration::from_millis(100)),
                Ok(None) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("Listening took too long and was stopped. Ask about a shorter part.".into());
                }
                Err(e) => return Err(format!("The listening program stopped: {e}")),
            }
        };
        if !status.success() {
            let text = String::from_utf8_lossy(&std::fs::read(&log).unwrap_or_default()).into_owned();
            let why = text.lines().map(str::trim).rfind(|l| !l.is_empty()).unwrap_or("it stopped with no word why").to_owned();
            return Err(format!("The recording could not be listened to: {why}"));
        }
        outs.iter()
            .map(|out| {
                let text = String::from_utf8_lossy(&std::fs::read(out).map_err(|e| format!("The answer could not be read: {e}"))?).trim().to_owned();
                if text.is_empty() { Err("The listening model had nothing to say. Ask in other words.".to_owned()) } else { Ok(text) }
            })
            .collect()
    }

    /// Whether [`DeviceSound::sing_part`] has a program and model to sing with.
    #[must_use]
    pub fn can_sing(&self) -> bool {
        self.stand_ins().is_some() || self.ready()
    }

    /// Sings the notes in `target` (SoulX-Singer's target metadata, sing.rs) in the voice of `reference` (a WAV) and
    /// `reference_notes` (its metadata), into `out` (a 24 kHz WAV). The program and model are the ones set up here,
    /// or the stand-ins named by `MOBIUS_VOICE_PROGRAM` and `MOBIUS_VOICE_MODEL` (tests), given first as for a change.
    /// `melody` follows the pitch line in `target` in place of its notes. The window hears `mobius:sing-progress` `{ done }` as it starts and ends. One at a time.
    pub fn sing_part(&self, [target, reference, reference_notes, out]: [&Path; 4], seed: u32, melody: bool) -> Result<(), String> {
        let (program, model, lead) = match self.stand_ins() {
            Some((p, m)) => (p, m, true),
            None if self.ready() => (self.server_path(), self.model_path(&self.sources.models[0]), false),
            None => return Err("Singing needs the singer set up first.".into()),
        };
        if self.busy.swap(true, Ordering::AcqRel) {
            return Err("Another part is being sung. Wait for it to finish.".into());
        }
        (self.emit)("mobius:sing-progress", json!({ "done": 0.0 }));
        let _at_work = self.at_work();
        let backend = if self.on_processor() { "cpu" } else { "best" };
        let threads = std::thread::available_parallelism().map_or(4, std::num::NonZero::get).clamp(1, 16);
        let mut command = Command::new(&program);
        if lead {
            command.arg(&model);
        }
        command.args(["--task", "gen", "--family", "soulx_singer", "--backend", backend, "--threads", &threads.to_string()]);
        command.arg("--model").arg(&model).arg("--voice-ref").arg(reference);
        command.arg("--request-option").arg(format!("reference_metadata_file={}", reference_notes.display()));
        command.arg("--request-option").arg(format!("target_metadata_file={}", target.display()));
        let control = if melody { "control=melody" } else { "control=score" };
        command.args(["--request-option", control, "--request-option", &format!("seed={seed}")]);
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
        let _at_work = self.at_work();
        // Vulkan when the computer has a graphics card with room for it, the processor otherwise (audio.cpp's `best`).
        let backend = if self.on_processor() { "cpu" } else { "best" };
        command.args(["--task", "svc", "--family", "soulx_singer", "--backend", backend, "--threads", &threads.to_string()]);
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

impl Loads for DeviceSound {
    fn name(&self) -> &'static str {
        self.sources.kind.what()
    }

    fn held(&self) -> Option<Held> {
        let working = self.working.load(Ordering::Acquire) > 0;
        // Between two pieces of work one that takes its memory by turns has given nearly all of it back.
        let held = |idle: Option<Duration>| Some(Held { bytes: if idle.is_some() && self.by_turns() { GIB / 2 } else { self.needed() }, idle });
        match self.sources.kind {
            // On the processor.
            Kind::Stems => None,
            Kind::Voice | Kind::Sing | Kind::Listen => working.then(|| held(None)).flatten(),
            Kind::Sound | Kind::Loop | Kind::Studio | Kind::Picture | Kind::Clip | Kind::Model => match self.server.try_lock() {
                // One that stopped by itself holds nothing.
                Ok(mut slot) => slot.as_mut().and_then(|s| (!matches!(s.child.try_wait(), Ok(Some(_)))).then_some(s)).and_then(|s| held((!working).then(|| s.used.elapsed()))),
                Err(std::sync::TryLockError::Poisoned(_)) => None,
                // Its slot is held while it starts.
                Err(std::sync::TryLockError::WouldBlock) => held(None),
            },
        }
    }

    fn rest(&self) -> bool {
        let Ok(mut slot) = self.server.try_lock() else { return false };
        if self.working.load(Ordering::Acquire) > 0 {
            return false;
        }
        // One that would not stop keeps its place: it still holds the memory, and is told again.
        if !slot.as_mut().is_some_and(Server::end) {
            return false;
        }
        *slot = None;
        true
    }

    fn by_turns(&self) -> bool {
        matches!(self.sources.kind, Kind::Picture | Kind::Clip)
    }
}

impl Drop for DeviceSound {
    fn drop(&mut self) {
        self.stop();
    }
}

/// How many files are under `dir`, all the way down (0 when it isn't there).
/// Most the Studio voice reads in one go: about 24 s, so a model that rambles stops.
const STUDIO_MAX_TOKENS: u32 = 300;
/// One seed, so a sentence read twice sounds the same.
const STUDIO_SEED: u32 = 200;
/// The most sound taken from one answer: 30 s of 48 kHz stereo.
const STUDIO_MAX_BYTES: u64 = 30 * 48_000 * 2 * 2;

/// Asks the Studio voice's server at `url` to read `text`, said in words first, as a faded WAV.
fn read_aloud(url: &str, text: &str) -> Result<Vec<u8>, String> {
    let text = crate::sound::numbers::in_words(text);
    let http: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false).timeout_global(Some(Duration::from_secs(60))).build().into();
    let body = json!({ "text": text, "language": "English", "voice": "ref", "response_format": "pcm", "stream": true, "max_new_tokens": STUDIO_MAX_TOKENS, "sampling": { "seed": STUDIO_SEED } });
    let mut response = http.post(&format!("{url}/tts")).header("content-type", "application/json").send(body.to_string().as_bytes()).map_err(|_| "The Studio voice did not answer.".to_owned())?;
    if !response.status().is_success() {
        return Err(format!("The Studio voice could not read that ({}).", response.status().as_u16()));
    }
    let header = |name: &str, or: u32| response.headers().get(name).and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse::<u32>().ok()).unwrap_or(or);
    let (rate, channels) = (header("x-moss-sample-rate", 48_000), header("x-moss-channels", 2));
    if !(8_000..=192_000).contains(&rate) || !(1..=2).contains(&channels) {
        return Err("The Studio voice answered in a form Mobius doesn't play.".into());
    }
    let pcm = response.body_mut().with_config().limit(STUDIO_MAX_BYTES).read_to_vec().map_err(|_| "The Studio voice stopped while reading.".to_owned())?;
    if pcm.len() < 4 {
        return Err("The Studio voice read nothing.".into());
    }
    Ok(faded_wav(pcm, rate, channels))
}

/// 16-bit little-endian PCM as a WAV, with a 10 ms fade in and a 30 ms fade out.
#[must_use]
pub fn faded_wav(mut pcm: Vec<u8>, rate: u32, channels: u32) -> Vec<u8> {
    let frame = 2 * channels as usize;
    pcm.truncate(pcm.len() - pcm.len() % frame);
    let frames = pcm.len() / frame;
    let fade_in = (rate as usize / 100).min(frames / 2).max(1);
    let fade_out = (rate as usize * 3 / 100).min(frames / 2).max(1);
    for (i, chunk) in pcm.chunks_exact_mut(frame).enumerate() {
        let gain = if i < fade_in { i as f32 / fade_in as f32 } else if frames - i <= fade_out { (frames - i - 1) as f32 / fade_out as f32 } else { continue };
        for sample in chunk.chunks_exact_mut(2) {
            #[allow(clippy::cast_possible_truncation)]
            let faded = (f32::from(i16::from_le_bytes([sample[0], sample[1]])) * gain).round() as i16;
            sample.copy_from_slice(&faded.to_le_bytes());
        }
    }
    let len = u32::try_from(pcm.len()).unwrap_or(u32::MAX);
    let mut wav = Vec::with_capacity(44 + pcm.len());
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36u32.saturating_add(len)).to_le_bytes());
    wav.extend_from_slice(b"WAVEfmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes());
    wav.extend_from_slice(&u16::try_from(channels).unwrap_or(2).to_le_bytes());
    wav.extend_from_slice(&rate.to_le_bytes());
    wav.extend_from_slice(&(rate * channels * 2).to_le_bytes());
    wav.extend_from_slice(&u16::try_from(channels * 2).unwrap_or(4).to_le_bytes());
    wav.extend_from_slice(&16u16.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&len.to_le_bytes());
    wav.extend_from_slice(&pcm);
    wav
}

/// Joins `parts`, in order, into `to`, which must then have the SHA-256 `sha`; the parts go once it does. A whole that
/// doesn't match is deleted, parts and all, so the next setup fetches them again.
fn join_checked(parts: &[PathBuf], to: &Path, sha: &str) -> Result<(), String> {
    use sha2::Digest as _;
    use std::io::{Read as _, Write as _};
    let partial = to.with_extension("gguf.part");
    let mut hash = sha2::Sha256::new();
    let joined = (|| -> std::io::Result<()> {
        let mut out = std::io::BufWriter::new(std::fs::File::create(&partial)?);
        let mut buf = vec![0u8; 1 << 20];
        for part in parts {
            let mut from = std::fs::File::open(part)?;
            loop {
                let n = from.read(&mut buf)?;
                if n == 0 {
                    break;
                }
                hash.update(&buf[..n]);
                out.write_all(&buf[..n])?;
            }
        }
        out.into_inner().map_err(std::io::IntoInnerError::into_error)?.sync_all()
    })();
    if let Err(e) = joined {
        let _ = std::fs::remove_file(&partial);
        return Err(e.to_string());
    }
    let got: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if got != sha {
        let _ = std::fs::remove_file(&partial);
        for part in parts {
            let _ = std::fs::remove_file(part);
        }
        return Err("its parts didn't match. Try again.".into());
    }
    std::fs::rename(&partial, to).map_err(|e| e.to_string())?;
    for part in parts {
        let _ = std::fs::remove_file(part);
    }
    Ok(())
}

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
        return Ok(crate::apps::music::sound_make::address(preference));
    }
    match device.url() {
        Some(url) => url,
        None => Ok(crate::apps::music::sound_make::address(preference)),
    }
}

/// Where Make sends its loops: the stand-in when one is set (tests), Mobius's own loop server when it's set up,
/// otherwise the address in Preferences.
pub fn loop_address(device: &DeviceSound, preference: &str) -> Result<String, String> {
    if std::env::var("MOBIUS_LOOP_URL").is_ok_and(|u| !u.is_empty()) {
        return Ok(crate::apps::music::sound_loop::address(preference));
    }
    match device.url() {
        Some(url) => url,
        None => Ok(crate::apps::music::sound_loop::address(preference)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};
    use std::io::{Read, Write};
    use std::net::TcpListener;

    #[test]
    fn the_studio_voice_is_pinned_in_parts_that_make_its_model_on_nvidia_cards_only() {
        let s = Sources::pinned_studio();
        assert_eq!(s.kind, Kind::Studio);
        assert!(s.models.is_empty());
        assert_eq!(STUDIO_PARTS.iter().map(|(_, size, _)| size).sum::<u64>(), STUDIO_MODEL.1);
        assert!(STUDIO_PARTS.iter().all(|(_, size, _)| *size < 2 * 1024 * 1024 * 1024), "GitHub keeps a file to 2 GiB");
        assert_eq!(s.extras.len(), STUDIO_PARTS.len() + STUDIO_FILES.len());
        assert!(s.extras.iter().all(|a| a.url.starts_with(STUDIO_RELEASE) && a.sha256.len() == 64 && a.sha256.chars().all(|c| c.is_ascii_hexdigit())));
        assert_eq!(s.program.is_some(), cfg!(windows) && s.backend == Backend::Cuda12);
        assert_eq!(Kind::Studio.server(), Kind::Sound.server());
        let dir = tempfile::tempdir().unwrap();
        let studio = DeviceSound::serving(dir.path().to_path_buf(), quiet(), s);
        assert_eq!(studio.status()["model"], "studio");
        assert!(!studio.ready() && !studio.running());
    }

    #[test]
    fn models_are_made_by_a_part_of_their_own() {
        let s = Sources::pinned_models();
        assert_eq!(s.complete(), MODEL_MAKER_PROGRAM.is_some() && cfg!(windows));
        #[allow(clippy::cast_precision_loss)]
        let gb = s.bytes() as f64 / 1e9;
        assert!((gb - 6.5).abs() < 0.1, "{gb}");
        let dir = tempfile::tempdir().unwrap();
        let d = DeviceSound::models(dir.path().into(), quiet());
        assert!(d.server_path().ends_with(format!("0.1.0-trellis/trellis/trellis-server{}", std::env::consts::EXE_SUFFIX)));
        // All its files in one folder, as the program wants them.
        let folders: std::collections::HashSet<_> = s.models.iter().map(|f| d.model_path(f).parent().unwrap().to_owned()).collect();
        assert_eq!(folders.len(), 1);
        if !d.available() {
            assert!(Arc::new(d).setup()["message"].as_str().is_some_and(|m| m.contains("3D models")));
        }
    }

    #[test]
    fn pictures_and_shots_share_a_program_and_are_offered_only_once_it_is_published() {
        for kind in [Kind::Picture, Kind::Clip] {
            let s = Sources::pinned_pictures(kind);
            assert_eq!(s.complete(), PICTURE_PROGRAM.is_some() && cfg!(windows));
            assert!(s.extras.iter().all(|a| a.url.contains("/resolve/") && !a.url.contains("/main/") && a.sha256.len() == 64), "each pinned to a commit");
            assert_eq!(s.extras.iter().map(|a| a.name.as_str()).collect::<Vec<_>>(), ["reader.gguf", "vae.safetensors"]);
        }
        let gb = |k| Sources::pinned_pictures(k).bytes() as f64 / 1e9;
        assert!((gb(Kind::Picture) - 7.1).abs() < 0.1 && (gb(Kind::Clip) - 10.5).abs() < 0.1);
        let dir = tempfile::tempdir().unwrap();
        let (a, b) = (DeviceSound::pictures(dir.path().into(), quiet()), DeviceSound::clips(dir.path().into(), quiet()));
        assert_eq!(a.server_path(), b.server_path());
        assert_ne!(a.extra_path("vae.safetensors"), b.extra_path("vae.safetensors"));
    }

    #[test]
    fn listening_is_pinned_and_offered_only_once_its_program_is_published() {
        let s = Sources::pinned_listen();
        assert_eq!(s.program.is_some(), LISTEN_PROGRAM.is_some() && cfg!(windows));
        assert_eq!(s.complete(), s.program.is_some());
        assert_eq!(s.models.len() + s.extras.len(), 2);
        assert!(s.extras[0].url.contains("/resolve/9fe86435") && s.extras[0].url.ends_with("/moss-aud-f16.gguf"), "{}", s.extras[0].url);
        for sha in s.models.iter().filter_map(|m| m.sha256.as_deref()).chain(s.extras.iter().map(|a| a.sha256.as_str())) {
            assert!(sha.len() == 64 && sha.chars().all(|c| c.is_ascii_hexdigit()));
        }
        let dir = tempfile::tempdir().unwrap();
        let ears = DeviceSound::serving(dir.path().join("listening"), quiet(), s);
        assert!(ears.listen(&[(Vec::new(), "What is it?".into())]).unwrap_err().contains("Settings"));
        assert!(ears.url().is_none());
    }

    /// A stand-in program (a shell script) answers each question with its own words; a failing one says why.
    #[cfg(unix)]
    #[test]
    fn each_recording_is_asked_about_and_nothing_is_left_behind() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let script = |name: &str, body: &str| {
            let p = dir.path().join(name);
            std::fs::write(&p, format!("#!/bin/sh\n{body}")).unwrap();
            std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap();
            p
        };
        let ears = DeviceSound::serving(dir.path().join("listening"), quiet(), Sources::pinned_listen());
        let models = [Path::new("ears.gguf"), Path::new("words.gguf")];
        let asks = [(b"one".to_vec(), "Is it catchy?".to_owned()), (b"two".to_vec(), "Is it silly?".to_owned())];
        let good = script("good.sh", "[ \"$1 $2\" = 'ears.gguf words.gguf' ] || exit 3\nshift 3\nwhile [ $# -gt 0 ]; do printf 'heard %s: ' \"$(cat \"$1\")\" | cat - \"$2\" > \"$3\"; shift 3; done\n");
        assert_eq!(ears.listen_with(&good, models, false, &asks).unwrap(), ["heard one: Is it catchy?", "heard two: Is it silly?"]);
        let bad = script("bad.sh", "echo loading >&2\necho 'It needs more memory.' >&2\nexit 1\n");
        assert_eq!(ears.listen_with(&bad, models, false, &asks).unwrap_err(), "The recording could not be listened to: It needs more memory.");
        assert!(ears.listen_with(&script("mute.sh", "shift 3\n: > \"$3\"\n"), models, false, &asks[..1]).unwrap_err().contains("nothing to say"));
        assert!(!dir.path().join("listening/work").exists());
        assert!(!ears.busy.load(Ordering::Acquire));
    }

    #[test]
    fn whether_the_studio_voice_runs_is_answered_at_once_while_it_starts() {
        let dir = tempfile::tempdir().unwrap();
        let studio = Arc::new(DeviceSound::serving(dir.path().to_path_buf(), quiet(), Sources::pinned_studio()));
        let held = lock(&studio.server);
        let asked = Instant::now();
        assert!(!studio.running());
        assert!(asked.elapsed() < Duration::from_millis(100));
        drop(held);
    }

    #[test]
    fn a_studio_voice_answer_becomes_a_wav_that_fades_in_and_out() {
        let samples: Vec<u8> = std::iter::repeat_n(1000i16.to_le_bytes(), 4800 * 2).flatten().collect();
        let wav = faded_wav(samples, 48_000, 2);
        assert_eq!(&wav[..4], b"RIFF");
        assert_eq!(u32::from_le_bytes(wav[24..28].try_into().unwrap()), 48_000);
        assert_eq!(u16::from_le_bytes(wav[22..24].try_into().unwrap()), 2);
        assert_eq!(u32::from_le_bytes(wav[40..44].try_into().unwrap()) as usize, wav.len() - 44);
        let at = |frame: usize| i16::from_le_bytes([wav[44 + frame * 4], wav[45 + frame * 4]]);
        assert_eq!(at(0), 0);
        assert!(at(240) > 400 && at(240) < 600, "half way through the 10 ms fade in: {}", at(240));
        assert_eq!(at(2400), 1000);
        assert_eq!(at(4799), 0);
        // An odd byte left over is dropped, not played as noise.
        assert_eq!(faded_wav(vec![0; 7], 48_000, 1).len(), 44 + 6);
    }

    #[test]
    fn the_studio_voice_is_asked_for_pcm_in_its_one_voice_with_numbers_in_words() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let asked = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut got = Vec::new();
            let mut buf = [0u8; 4096];
            while !String::from_utf8_lossy(&got).contains("}") {
                let n = stream.read(&mut buf).unwrap();
                got.extend_from_slice(&buf[..n]);
            }
            let pcm = [0u8; 400];
            write!(stream, "HTTP/1.1 200 OK\r\nx-moss-sample-rate: 24000\r\nx-moss-channels: 1\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", pcm.len()).unwrap();
            stream.write_all(&pcm).unwrap();
            String::from_utf8_lossy(&got).into_owned()
        });
        let wav = read_aloud(&url, "It costs $5.").unwrap();
        let request = asked.join().unwrap();
        assert!(request.starts_with("POST /tts "));
        let body: Value = serde_json::from_str(&request[request.find('{').unwrap()..]).unwrap();
        assert_eq!((body["voice"].as_str(), body["response_format"].as_str()), (Some("ref"), Some("pcm")));
        assert_eq!(body["text"], "It costs five dollars.");
        assert_eq!(u32::from_le_bytes(wav[24..28].try_into().unwrap()), 24_000);
        assert_eq!(wav.len(), 44 + 400);
    }

    #[test]
    fn parts_join_into_the_model_only_when_the_whole_matches_its_pin() {
        let dir = tempfile::tempdir().unwrap();
        let parts = [dir.path().join("m.gguf.1"), dir.path().join("m.gguf.2")];
        let put = || {
            std::fs::write(&parts[0], b"hello ").unwrap();
            std::fs::write(&parts[1], b"world").unwrap();
        };
        put();
        let to = dir.path().join("m.gguf");
        assert!(join_checked(&parts, &to, &"0".repeat(64)).is_err());
        assert!(!to.exists() && !parts[0].exists() && !parts[1].exists(), "a wrong whole goes, parts and all");
        put();
        join_checked(&parts, &to, &sha(b"hello world")).unwrap();
        assert_eq!(std::fs::read(&to).unwrap(), b"hello world");
        assert!(!parts[0].exists() && !parts[1].exists());
    }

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

    /// A server that is only a program that stays: enough to be held and stopped.
    #[cfg(unix)]
    fn running(sound: &DeviceSound, idle: Duration) {
        let child = Command::new("sleep").arg("60").spawn().unwrap();
        let tied = Tied::to_us(&child);
        *lock(&sound.server) = Some(Server { child, url: "http://127.0.0.1:9".into(), used: Instant::now().checked_sub(idle).unwrap(), ending: false, _tied: tied });
    }

    #[cfg(unix)]
    #[test]
    fn a_loaded_model_gives_up_its_memory_unless_it_is_at_work() {
        let dir = tempfile::tempdir().unwrap();
        let studio = DeviceSound::studio(dir.path().to_path_buf(), quiet());
        assert_eq!(studio.held(), None);
        assert!(!studio.rest(), "nothing to stop");
        assert!((5_000_000_000..5_700_000_000).contains(&studio.needed()), "measured: 5.3 GB");
        running(&studio, Duration::from_secs(50));
        assert!(studio.held().unwrap().idle.unwrap() >= Duration::from_secs(50));
        let at_work = studio.at_work();
        assert_eq!(studio.held().unwrap().idle, None);
        assert!(!studio.rest());
        drop(at_work);
        assert!(studio.rest());
        assert!(!studio.running());
        assert_eq!(studio.held(), None);
    }

    #[cfg(unix)]
    #[test]
    fn a_shot_being_made_is_never_stopped_and_what_would_take_its_memory_waits() {
        use mobius_runtime::fit::Hardware;
        let dir = tempfile::tempdir().unwrap();
        let clips = Arc::new(DeviceSound::clips(dir.path().join("a"), quiet()));
        let listener = DeviceSound::listening(dir.path().join("b"), quiet());
        // Between two parts of the work the whole card looks free.
        let memory = ModelMemory::new(Box::new(|| Hardware { gpu_name: None, vram_total: 12 * GIB, vram_free: 11 * GIB, ram_total: 0, ram_free: 0 }));
        memory.look_after(clips.clone());
        listener.set_memory(&memory);
        let shot = clips.at_work();
        running(&clips, IDLE * 2);
        assert_eq!(clips.held(), Some(Held { bytes: clips.needed(), idle: None }));
        assert!(!clips.rest());
        assert!(listener.job_in_the_way() && listener.on_processor());
        drop(shot);
        assert!(clips.held().unwrap().idle.unwrap() < Duration::from_secs(5), "its rest is counted from the end of the work");
        assert!(!listener.on_processor() && clips.running());
        // One that was told to stop and is still there holds its memory until it has gone.
        lock(&clips.server).as_mut().unwrap().ending = true;
        assert!(clips.held().is_some());
        assert!(clips.rest());
        assert_eq!(clips.held(), None);
    }

    #[cfg(unix)]
    #[test]
    fn a_part_that_runs_once_uses_the_processor_only_when_the_card_has_no_room_even_then() {
        use mobius_runtime::fit::Hardware;
        let dir = tempfile::tempdir().unwrap();
        let (studio, listener) = (Arc::new(DeviceSound::studio(dir.path().join("a"), quiet())), DeviceSound::listening(dir.path().join("b"), quiet()));
        assert!(!listener.on_processor(), "nobody looks after the memory");
        // 12 GB: another program has 3, the Studio voice 5 while it is loaded.
        let voice = Arc::clone(&studio);
        let memory = ModelMemory::new(Box::new(move || Hardware { gpu_name: None, vram_total: 12 * GIB, vram_free: if voice.running() { 4 * GIB } else { 9 * GIB }, ram_total: 0, ram_free: 0 }));
        memory.look_after(studio.clone());
        listener.set_memory(&memory);
        running(&studio, Duration::from_secs(1));
        {
            let _reading = studio.at_work();
            assert!(listener.on_processor(), "the voice is reading, and 4 GB is too little");
        }
        assert!(!listener.on_processor());
        assert!(!studio.running(), "it gave way");
    }

    #[cfg(unix)]
    #[test]
    fn listening_says_when_it_is_slow_and_when_it_is_done() {
        use mobius_runtime::fit::Hardware;
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let program = dir.path().join("listen.sh");
        std::fs::write(&program, "#!/bin/sh\nshift 3\necho \"on ${GGML_BACKEND:-the card}\" > \"$3\"\n").unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        // 12 GB, with `free` of it left by another program.
        let heard = |free: u64| {
            let said = Arc::new(Mutex::new(Vec::new()));
            let keep = Arc::clone(&said);
            let listener = DeviceSound::listening(dir.path().join("b"), Arc::new(move |name: &str, v: Value| lock(&keep).push((name.to_owned(), v["slow"] == true))));
            let memory = ModelMemory::new(Box::new(move || Hardware { gpu_name: None, vram_total: 12 * GIB, vram_free: free, ram_total: 0, ram_free: 0 }));
            listener.set_memory(&memory);
            let answer = listener.listen_with(&program, [&program, &program], false, &[(b"sound".to_vec(), "What is it?".into())]).unwrap();
            let slow: Vec<bool> = lock(&said).iter().filter(|(n, _)| n == "mobius:listening-now").map(|(_, slow)| *slow).collect();
            (answer, slow)
        };
        assert_eq!(heard(2 * GIB), (vec!["on CPU".to_owned()], vec![true, false]));
        assert_eq!(heard(10 * GIB), (vec!["on the card".to_owned()], vec![false, false]));
    }
}
