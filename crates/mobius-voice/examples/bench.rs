//! Times the voice models on this computer, so a default is picked from numbers rather than guesses
//! (docs/design/voice-models.md). Each run loads one model, so run it once per model:
//!
//! ```text
//! cargo run --release --example bench -- listen <whisper|moonshine|parakeet> <model folder> <silero_vad.onnx> <16 kHz WAV>...
//! cargo run --release --example bench -- speak <kokoro|pocket|supertonic> <model folder> <out folder> [threads]
//! ```
//!
//! It prints one JSON line per recording or sentence, then one for the model: load time, and the most memory the
//! process held (Linux and Windows report it; elsewhere 0).
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, clippy::cast_precision_loss)]

use mobius_voice::{Ear, Listener, MoonshineFiles, ParakeetFiles, WhisperFiles};
use serde_json::json;
use sherpa_onnx::{GenerationConfig, OfflineTts, OfflineTtsConfig};
use std::time::Instant;

/// Sentences of the kinds Mobius reads aloud: a short reply, numbers, a question, a longer explanation.
const SENTENCES: &[&str] = &[
    "Done.",
    "I moved your dentist appointment to Thursday at 3:30 PM.",
    "Would you like me to send the summary to Dana before the meeting starts?",
    "The quarterly report shows revenue of $4.2 million, up 12% from last year, with most of the growth in March.",
    "I found three emails from the landlord about the lease. The newest one asks whether you plan to renew by the first of next month, and mentions a small rent increase.",
];

/// The most memory this process has held, in MB.
fn peak_mb() -> u64 {
    std::fs::read_to_string("/proc/self/status").ok().and_then(|s| s.lines().find(|l| l.starts_with("VmHWM:")).and_then(|l| l.split_whitespace().nth(1)).and_then(|k| k.parse::<u64>().ok())).map_or(0, |kb| kb / 1024)
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let at = |dir: &str, f: &str| format!("{dir}/{f}");
    match args.first().map(String::as_str) {
        Some("listen") => {
            let (kind, dir, vad) = (args[1].as_str(), args[2].as_str(), args[3].as_str());
            let ear = match kind {
                "whisper" => {
                    let pick = |end: &str| {
                        std::fs::read_dir(dir).unwrap().filter_map(Result::ok).map(|e| e.path().to_string_lossy().into_owned()).filter(|p| p.ends_with(end)).min_by_key(|p| u8::from(!p.contains("int8"))).unwrap()
                    };
                    Ear::Whisper(WhisperFiles { encoder: pick("encoder.int8.onnx"), decoder: pick("decoder.int8.onnx"), tokens: pick("tokens.txt") })
                }
                "moonshine" => Ear::Moonshine(MoonshineFiles { encoder: at(dir, "encoder_model.ort"), decoder: at(dir, "decoder_model_merged.ort"), tokens: at(dir, "tokens.txt") }),
                _ => Ear::Parakeet(ParakeetFiles { encoder: at(dir, "encoder.int8.onnx"), decoder: at(dir, "decoder.int8.onnx"), joiner: at(dir, "joiner.int8.onnx"), tokens: at(dir, "tokens.txt") }),
            };
            let cores = std::thread::available_parallelism().map_or(2, std::num::NonZero::get);
            let mut listener = Listener::new(cores);
            let start = Instant::now();
            // The first recording also loads the model; it is timed again once loaded.
            let _ = listener.transcribe(&args[4], &ear, vad, None, None).expect("loads");
            let load_ms = start.elapsed().as_millis();
            for wav in &args[4..] {
                let t = Instant::now();
                let (seconds, segments) = listener.transcribe(wav, &ear, vad, None, None).expect("writes down");
                let ms = t.elapsed().as_millis();
                let text: Vec<String> = segments.iter().map(|s| s.text.trim().to_owned()).collect();
                println!("{}", json!({ "wav": wav, "seconds": seconds, "ms": ms, "rtf": ms as f32 / 1000.0 / seconds, "text": text.join(" ") }));
            }
            println!("{}", json!({ "model": kind, "first_ms": load_ms, "peak_mb": peak_mb() }));
        }
        Some("speak") => {
            let (kind, dir, out) = (args[1].as_str(), args[2].as_str(), args[3].as_str());
            let threads: i32 = args.get(4).and_then(|t| t.parse().ok()).unwrap_or(4);
            let mut config = OfflineTtsConfig::default();
            config.model.num_threads = threads;
            config.max_num_sentences = 1;
            let mut lexicon = None;
            match kind {
                "kokoro" => {
                    config.model.kokoro.model = Some(at(dir, "model.onnx"));
                    config.model.kokoro.voices = Some(at(dir, "voices.bin"));
                    config.model.kokoro.tokens = Some(at(dir, "tokens.txt"));
                    lexicon = Some(mobius_voice::g2p::Lexicon::parse(&std::fs::read_to_string(at(dir, "lexicon-us-en.txt")).unwrap()));
                }
                "pocket" => {
                    let m = &mut config.model.pocket;
                    m.lm_flow = Some(at(dir, "lm_flow.int8.onnx"));
                    m.lm_main = Some(at(dir, "lm_main.int8.onnx"));
                    m.encoder = Some(at(dir, "encoder.onnx"));
                    m.decoder = Some(at(dir, "decoder.int8.onnx"));
                    m.text_conditioner = Some(at(dir, "text_conditioner.onnx"));
                    m.vocab_json = Some(at(dir, "vocab.json"));
                    m.token_scores_json = Some(at(dir, "token_scores.json"));
                    m.voice_embedding_cache_capacity = 4;
                }
                _ => {
                    let m = &mut config.model.supertonic;
                    m.duration_predictor = Some(at(dir, "duration_predictor.int8.onnx"));
                    m.text_encoder = Some(at(dir, "text_encoder.int8.onnx"));
                    m.vector_estimator = Some(at(dir, "vector_estimator.int8.onnx"));
                    m.vocoder = Some(at(dir, "vocoder.int8.onnx"));
                    m.tts_json = Some(at(dir, "tts.json"));
                    m.unicode_indexer = Some(at(dir, "unicode_indexer.bin"));
                    m.voice_style = Some(at(dir, "voice.bin"));
                }
            }
            let start = Instant::now();
            let tts = OfflineTts::create(&config).expect("loads");
            let load_ms = start.elapsed().as_millis();
            let reference = (kind == "pocket").then(|| sherpa_onnx::Wave::read(&std::env::var("POCKET_VOICE").unwrap_or_else(|_| at(dir, "test_wavs/bria.wav"))).expect("voice clip"));
            let generation = |text: &str| {
                let sid = std::env::var("SID").ok().and_then(|s| s.parse().ok()).unwrap_or(if kind == "kokoro" { 3 } else { 0 });
                let mut g = GenerationConfig { sid, ..GenerationConfig::default() };
                match kind {
                    "kokoro" => {
                        let lexicon = lexicon.as_ref().unwrap();
                        let numbers = text.to_owned();
                        g.phoneme_codepoints = Some(mobius_voice::g2p::sentences(lexicon, &numbers).iter().map(|s| s.chars().map(|c| u32::from(c) as i32).collect()).collect());
                    }
                    "pocket" => {
                        let r = reference.as_ref().unwrap();
                        g.reference_audio = Some(r.samples().to_vec());
                        g.reference_sample_rate = r.sample_rate();
                        g.num_steps = std::env::var("STEPS").ok().and_then(|s| s.parse().ok()).unwrap_or(2);
                    }
                    _ => {
                        g.num_steps = std::env::var("STEPS").ok().and_then(|s| s.parse().ok()).unwrap_or(8);
                        g.extra = Some([("lang".to_owned(), json!("en"))].into_iter().collect());
                    }
                }
                g
            };
            // Warm up once, as Mobius does when Talk is turned on.
            let _ = tts.generate_with_config(&if kind == "kokoro" { String::new() } else { "Ready.".to_owned() }, &generation("Ready."), None::<fn(&[f32], f32) -> bool>);
            // SENTENCES_FILE (one per line) and SID make a test set for listening.
            let own: Vec<String> = std::env::var("SENTENCES_FILE").ok().map(|f| std::fs::read_to_string(f).unwrap().lines().filter(|l| !l.trim().is_empty()).map(str::to_owned).collect()).unwrap_or_default();
            let sentences: Vec<&str> = if own.is_empty() { SENTENCES.to_vec() } else { own.iter().map(String::as_str).collect() };
            for (n, sentence) in sentences.iter().enumerate() {
                let t = Instant::now();
                let first = std::sync::Arc::new(std::sync::Mutex::new(None::<u128>));
                let seen = first.clone();
                let callback = move |_: &[f32], _: f32| {
                    let mut f = seen.lock().unwrap();
                    if f.is_none() {
                        *f = Some(t.elapsed().as_millis());
                    }
                    true
                };
                // Supertonic is given numbers in words, as the program does.
                let said = if kind == "supertonic" { mobius_voice::numbers::in_words(sentence) } else { (*sentence).to_owned() };
                let text = if kind == "kokoro" { "" } else { said.as_str() };
                let audio = tts.generate_with_config(text, &generation(sentence), Some(callback)).expect("speaks");
                let ms = t.elapsed().as_millis();
                let seconds = audio.samples().len() as f32 / audio.sample_rate() as f32;
                let path = format!("{out}/{kind}-{n}.wav");
                audio.save(&path);
                println!("{}", json!({ "sentence": n, "ms": ms, "first_ms": *first.lock().unwrap(), "seconds": seconds, "rtf": ms as f32 / 1000.0 / seconds, "wav": path }));
            }
            println!("{}", json!({ "model": kind, "load_ms": load_ms, "threads": threads, "peak_mb": peak_mb() }));
        }
        _ => eprintln!("usage: bench listen|speak …"),
    }
}
