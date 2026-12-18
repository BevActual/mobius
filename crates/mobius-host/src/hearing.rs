//! Mobius hearing sound (docs/design/audio-understanding.md): the `audio.*` tools.
//!
//! - `audio.analyze` hears a recording on this computer and answers with facts with times: loudness, clipping,
//!   stereo, tone, tempo and beats, key, chords, sections, and for a voice its pace, pauses, pitch and tone.
//! - `audio.picture` draws it (spectrogram, waveform or spectrum) with marked times, for a model that reads pictures.
//!
//! Nothing leaves the computer for either. A recording is any sound or video file in the workspace (Music's samples
//! and stems, Video's clips, recordings in Notes or Files), or a Music song (`studio/....json`), rendered first.

use base64::Engine as _;
use mobius_audio::hear::{self, Focus, decode, picture};
use serde_json::{Value, json};

pub const ANALYZE: &str = "audio.analyze";
pub const PICTURE: &str = "audio.picture";
/// The largest file heard: a long WAV recording.
const MAX_BYTES: u64 = 2 * 1024 * 1024 * 1024;
/// The most marks one picture shows.
const MAX_MARKS: usize = 12;

pub fn is_audio_tool(name: &str) -> bool {
    name == ANALYZE || name == PICTURE
}

const PATH_HELP: &str = "The recording: a sound or video file in the workspace (WAV, MP3, M4A, AAC, FLAC, OGG, Opus, WebM, MP4, MOV, AIFF, CAF), such as studio/Songs/Samples/Vocal.wav or video/Trip/interview.mp4; or a Music song (studio/<folder>/<name>.json), heard as it plays.";

pub fn tool_descriptions() -> Vec<Value> {
    vec![
        json!({ "name": ANALYZE, "capability": "files.read", "resource_arg": "path",
            "description": "Listen to a recording on this computer and get what it sounds like, as facts with times (seconds into the file): loudness in LUFS, peaks and where it clips, stereo width and phase, tonal balance and ringing frequencies; for music the tempo and beats, key, chords and the loop they repeat, and its sections (A B A...); for a voice how much they speak, pauses, pace (syllables a second), pitch and how much it moves (flat or lively), whether phrases end rising, and noise; for a sung or played line, held notes off pitch. Use it before saying anything about how a recording sounds, and quote its times. Give from and to to hear a part closely. For a mix problem, look with audio.picture too. To judge one instrument or the vocal in a mix, separate stems in Music first and listen to the stem.",
            "input_schema": { "type": "object", "properties": {
                "path": { "type": "string", "description": PATH_HELP },
                "from": { "type": "number", "description": "Seconds into the file to start (0 when left out)." },
                "to": { "type": "number", "description": "Seconds into the file to stop (the end when left out)." },
                "focus": { "type": "string", "enum": ["auto", "music", "voice"], "description": "What to listen for; auto guesses." },
                "notes": { "type": "boolean", "description": "Also list the notes heard (up to 400), for melodies and parts to write down or turn into MIDI." }
            }, "required": ["path"] } }),
        json!({ "name": PICTURE, "capability": "files.read", "resource_arg": "path",
            "description": "See a recording as a picture, with time across the bottom: spectrogram (pitch up the side from 30 Hz, loudness as colour: bright is loud), waveform (clipping in red), both (the default), or spectrum (the average tone across frequencies, for balance: boomy lows, harsh 2 to 5 kHz, missing air). Mark the stretches you talk about with marks (numbered yellow boxes), so you and the person mean the same place; the person sees the same picture. Good for clipping, harshness, muddiness, noise and hum, sibilance, gaps and edits, and to check what audio.analyze found. Pitch and rhythm are read better from audio.analyze.",
            "input_schema": { "type": "object", "properties": {
                "path": { "type": "string", "description": PATH_HELP },
                "kind": { "type": "string", "enum": ["both", "spectrogram", "waveform", "spectrum"] },
                "from": { "type": "number", "description": "Seconds into the file to start (0 when left out)." },
                "to": { "type": "number", "description": "Seconds into the file to stop (the end when left out). A shorter stretch shows more detail." },
                "marks": { "type": "array", "maxItems": MAX_MARKS, "description": "Stretches to box, each with a short label (a number or a word).", "items": { "type": "object", "properties": {
                    "from": { "type": "number" }, "to": { "type": "number" }, "label": { "type": "string" } }, "required": ["from", "to"] } }
            }, "required": ["path"] } }),
    ]
}

/// Where the recordings come from: a file's bytes by workspace path, and a Music song rendered.
pub trait Source {
    /// The bytes of the file at a workspace path.
    fn bytes(&self, path: &str, limit: u64) -> Result<Vec<u8>, String>;
    /// The song at a workspace path (`studio/....json`), rendered, at its rate.
    fn song(&self, path: &str) -> Result<mobius_audio::wav::Sound, String>;
}

fn is_song(path: &str) -> bool {
    path.starts_with("studio/") && path.to_ascii_lowercase().ends_with(".json")
}

fn recording(source: &dyn Source, path: &str) -> Result<decode::Recording, String> {
    if is_song(path) {
        let sound = source.song(path)?;
        let cut = sound.left.len() as f64 > decode::MAX_SECONDS * sound.rate;
        return Ok(decode::Recording { sound, channels: 2, cut });
    }
    let name = path.rsplit('/').next().unwrap_or(path);
    if !decode::is_sound_name(name) {
        return Err(format!("{path} is not a sound or video file Mobius can hear (WAV, MP3, M4A, AAC, FLAC, OGG, Opus, WebM, MP4, MOV, AIFF or CAF)."));
    }
    let bytes = source.bytes(path, MAX_BYTES)?;
    decode::read(&bytes, name)
}

fn number(args: &Value, key: &str) -> Option<f64> {
    args.get(key).and_then(Value::as_f64).filter(|v| v.is_finite())
}

fn path_of(args: &Value) -> Result<String, String> {
    args.get("path").and_then(Value::as_str).map(|p| p.trim().trim_start_matches('/').to_owned()).filter(|p| !p.is_empty()).ok_or_else(|| "Say which recording: its path in the workspace.".to_owned())
}

/// Runs an `audio.*` tool. The answer is the tool's result as the model reads it: JSON text, and for a picture a JSON
/// object with `text` and `pictures` (the engine gives those to the model as a picture).
pub fn run(tool: &str, args: &Value, source: &dyn Source) -> Result<String, String> {
    let path = path_of(args)?;
    let rec = recording(source, &path)?;
    let from = number(args, "from").unwrap_or(0.0).max(0.0);
    let to = number(args, "to");
    match tool {
        ANALYZE => {
            let focus = Focus::of(args.get("focus").and_then(Value::as_str).unwrap_or("auto"));
            let notes = args.get("notes").and_then(Value::as_bool).unwrap_or(false);
            let report = hear::analyze(&rec, from, to, focus, notes)?;
            let mut out = serde_json::to_value(&report).map_err(|e| e.to_string())?;
            out["path"] = json!(path);
            out["heard"] = json!("on this computer; nothing was sent anywhere");
            Ok(out.to_string())
        }
        PICTURE => {
            let whole = rec.sound.left.len() as f64 / rec.sound.rate;
            let from = from.min(whole);
            let to = to.unwrap_or(whole).clamp(from, whole);
            if to - from < 0.05 {
                return Err("That stretch is too short to draw: give at least a twentieth of a second.".into());
            }
            let kind = picture::Kind::of(args.get("kind").and_then(Value::as_str).unwrap_or("both"));
            let marks: Vec<picture::Mark> = args
                .get("marks")
                .and_then(Value::as_array)
                .map(|list| {
                    list.iter()
                        .take(MAX_MARKS)
                        .enumerate()
                        .filter_map(|(i, m)| {
                            let (a, z) = (number(m, "from")?, number(m, "to")?);
                            let label = m.get("label").and_then(Value::as_str).map(str::trim).filter(|l| !l.is_empty()).map_or_else(|| (i + 1).to_string(), |l| l.chars().take(8).collect());
                            Some(picture::Mark { from: a.min(z), to: a.max(z), label })
                        })
                        .collect()
                })
                .unwrap_or_default();
            let drawn = picture::draw(&rec.sound, kind, from, to, &marks);
            let png = png_of(&drawn.rgb, drawn.width as u32, drawn.height as u32)?;
            let url = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(&png));
            let what = match kind {
                picture::Kind::Spectrogram => "a spectrogram (frequency up the side on a log scale from 30 Hz, time across, bright is loud)",
                picture::Kind::Waveform => "a waveform (0 dB at the top and bottom edges, the -6 dB lines dotted, red where it reaches full scale)",
                picture::Kind::Both => "a spectrogram (frequency up the side from 30 Hz, bright is loud) over a waveform (red where it reaches full scale)",
                picture::Kind::Spectrum => "the average spectrum (frequency across from 20 Hz, level up in dB from the loudest)",
            };
            let marked = if marks.is_empty() { String::new() } else { format!(" Marked: {}.", marks.iter().map(|m| format!("{} {}-{}", m.label, picture::clock(m.from, true), picture::clock(m.to, true))).collect::<Vec<_>>().join(", ")) };
            let text = format!("{path} from {} to {}: {what}, {}x{} pixels.{marked}", picture::clock(from, true), picture::clock(to, true), drawn.width, drawn.height);
            Ok(json!({ "text": text, "pictures": [url] }).to_string())
        }
        _ => Err("unknown tool".into()),
    }
}

fn png_of(rgb: &[u8], w: u32, h: u32) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, w, h);
        encoder.set_color(png::ColorType::Rgb);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(rgb).map_err(|e| e.to_string())?;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Files(std::collections::HashMap<String, Vec<u8>>);

    impl Source for Files {
        fn bytes(&self, path: &str, _: u64) -> Result<Vec<u8>, String> {
            self.0.get(path).cloned().ok_or_else(|| "not there".into())
        }
        fn song(&self, _: &str) -> Result<mobius_audio::wav::Sound, String> {
            let x: Vec<f32> = (0..88_200).map(|i| (i as f32 * 0.0627).sin() * 0.3).collect();
            Ok(mobius_audio::wav::Sound { rate: 44_100.0, left: x.clone(), right: x })
        }
    }

    fn files() -> Files {
        let x: Vec<f32> = (0..132_300).map(|i| if (i / 4_410) % 2 == 0 { (i as f32 * 0.0627).sin() * 0.5 } else { 0.0 }).collect();
        let mut wav = Vec::new();
        mobius_audio::wav::write(&mut wav, &x, &x, 44_100).unwrap();
        Files([("video/Trip/voice.wav".to_owned(), wav)].into_iter().collect())
    }

    #[test]
    fn analyzes_a_file_and_a_song() {
        let f = files();
        let out: Value = serde_json::from_str(&run(ANALYZE, &json!({ "path": "video/Trip/voice.wav" }), &f).unwrap()).unwrap();
        assert!(out["loudness"]["integrated_lufs"].is_number(), "{out}");
        assert_eq!(out["path"], "video/Trip/voice.wav");
        assert!(out["notices"].as_array().is_some_and(|n| !n.is_empty()));
        let part: Value = serde_json::from_str(&run(ANALYZE, &json!({ "path": "video/Trip/voice.wav", "from": 1.0, "to": 2.0 }), &f).unwrap()).unwrap();
        assert_eq!(part["from"], 1.0);
        let song: Value = serde_json::from_str(&run(ANALYZE, &json!({ "path": "studio/Songs/Demo.json" }), &f).unwrap()).unwrap();
        assert_eq!(song["channels"], 2);
        assert!(run(ANALYZE, &json!({ "path": "docs/notes.md" }), &f).unwrap_err().contains("not a sound"));
        assert!(run(ANALYZE, &json!({}), &f).is_err());
    }

    #[test]
    fn a_picture_goes_to_the_model_as_a_picture() {
        let f = files();
        let out = run(PICTURE, &json!({ "path": "video/Trip/voice.wav", "kind": "waveform", "from": 0.5, "marks": [{ "from": 1.0, "to": 1.2, "label": "1" }] }), &f).unwrap();
        let v: Value = serde_json::from_str(&out).unwrap();
        assert!(v["pictures"][0].as_str().unwrap().starts_with("data:image/png;base64,iVBORw0KGgo"));
        assert!(v["text"].as_str().unwrap().contains("Marked: 1 0:01.0-0:01.2"), "{v}");
        assert!(mobius_agent::engine::image_ok(v["pictures"][0].as_str().unwrap()), "small enough for a tool picture");
        assert!(run(PICTURE, &json!({ "path": "video/Trip/voice.wav", "from": 2.0, "to": 2.01 }), &f).is_err());
    }
}
