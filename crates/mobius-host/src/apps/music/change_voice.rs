//! Music's Change Voice (docs/design/voice-designer.md, "Where it shows"): the stretch of an audio file a clip plays,
//! sung again in the voice of another stretch of sound, by SoulX-Singer's voice conversion (sound_local.rs,
//! `Kind::Voice`). The take goes in the song's `Samples/Processed/Voice` folder, numbered when the name is taken; the
//! window puts it on a new track. The take should be a voice on its own: Separate Stems gives one.

use crate::sound::sound_local::DeviceSound;
use serde_json::{Value, json};
use std::path::Path;

/// The longest take changed at once: SoulX-Singer works through it in pieces, and a long one takes minutes.
const MAX_SECONDS: f64 = 10.0 * 60.0;
/// The most of the voice's sound given as its reference: SoulX-Singer wants a short, clean stretch.
const VOICE_SECONDS: f64 = 30.0;
/// What the take and the voice are written at for the program, and what the new take is kept at.
const RATE: f64 = 44_100.0;

/// A stretch of a file of the song's: from `start` seconds, for `seconds` (to its end when left out).
#[derive(Debug, PartialEq)]
pub struct Stretch {
    pub file: String,
    pub start: f64,
    pub seconds: Option<f64>,
}

impl Stretch {
    fn of(v: &Value, what: &str) -> Result<Stretch, String> {
        Ok(Stretch {
            file: v["file"].as_str().filter(|f| !f.is_empty()).ok_or(format!("{what} is needed"))?.to_owned(),
            start: v["start"].as_f64().filter(|s| s.is_finite()).unwrap_or(0.0).max(0.0),
            seconds: v["seconds"].as_f64().filter(|s| s.is_finite() && *s > 0.0),
        })
    }
}

/// What to change: the `take`, sung in the voice of `voice`, moved `shift` semitones or to the voice's own range
/// (`match_pitch`), the new file named after `name`.
#[derive(Debug, PartialEq)]
pub struct Ask {
    pub take: Stretch,
    pub voice: Stretch,
    pub shift: i32,
    pub match_pitch: bool,
    pub name: String,
}

impl Ask {
    /// From `{ take: { file, start?, seconds? }, voice: { file, start?, seconds? }, shift?, matchPitch?, name? }`.
    ///
    /// # Errors
    /// When the take or the voice has no file.
    pub fn of(v: &Value) -> Result<Ask, String> {
        let name: String = v["name"].as_str().unwrap_or("").chars().filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control()).collect();
        let name = name.trim().trim_matches('.').chars().take(60).collect::<String>();
        Ok(Ask {
            take: Stretch::of(&v["take"], "a take to change")?,
            voice: Stretch::of(&v["voice"], "a voice to sing in")?,
            shift: v["shift"].as_i64().unwrap_or(0).clamp(-24, 24) as i32,
            match_pitch: v["matchPitch"].as_bool().unwrap_or(false),
            name: if name.is_empty() { "Voice".into() } else { name },
        })
    }
}

/// The first `Samples/Processed/Voice/<name>.wav` (then `<name> 2.wav` and on) not yet used.
fn fresh(folder: &Path, name: &str) -> (std::path::PathBuf, String) {
    let base = folder.join("Samples").join("Processed").join("Voice");
    (1..)
        .map(|n| if n == 1 { name.to_owned() } else { format!("{name} {n}") })
        .map(|n| (base.join(format!("{n}.wav")), format!("Samples/Processed/Voice/{n}.wav")))
        .find(|(p, _)| !p.exists())
        .unwrap_or_else(|| (base.join(format!("{name}.wav")), format!("Samples/Processed/Voice/{name}.wav")))
}

/// Changes the voice of the take `ask` names: `{ ok, file }`, the new take in the song's folder.
#[must_use]
pub fn change(device: &DeviceSound, folder: &Path, ask: &Ask) -> Value {
    match change_with(folder, ask, |files| device.change(files[0], files[1], files[2], ask.shift, ask.match_pitch)) {
        Ok(file) => json!({ "ok": true, "file": file }),
        Err(message) => json!({ "ok": false, "message": message }),
    }
}

/// A stretch of a file of the song's, at [`RATE`], as one channel: what SoulX-Singer hears.
fn mono(folder: &Path, stretch: &Stretch, longest: f64) -> Result<Vec<f32>, String> {
    let sound = mobius_audio::sample::Samples::new().sound(folder, &stretch.file)?;
    let from = ((stretch.start * sound.rate) as usize).min(sound.left.len());
    let most = (from + (longest * sound.rate) as usize).min(sound.left.len());
    let to = stretch.seconds.map_or(most, |s| (from + (s * sound.rate) as usize).min(most));
    let mut out = Vec::with_capacity(((to - from) as f64 * RATE / sound.rate) as usize + 4);
    let mut resample = mobius_audio::record::Resample::new(sound.rate, RATE);
    for i in from..to {
        let m = 0.5 * (sound.left[i] + sound.right[i]);
        resample.push((m, m), |(l, _)| out.push(l));
    }
    Ok(out)
}

fn change_with(folder: &Path, ask: &Ask, run: impl FnOnce(&[&Path; 3]) -> Result<(), String>) -> Result<String, String> {
    let take = mono(folder, &ask.take, MAX_SECONDS + 1.0)?;
    if (take.len() as f64) < 0.5 * RATE {
        return Err("That clip is too short to change its voice.".into());
    }
    if take.len() as f64 > MAX_SECONDS * RATE {
        return Err("A voice can be changed for up to 10 minutes at a time. Shorten the clip first.".into());
    }
    let voice = mono(folder, &ask.voice, VOICE_SECONDS)?;
    if (voice.len() as f64) < 2.0 * RATE {
        return Err("The voice to sing in needs at least two seconds of sound.".into());
    }
    let (out, rel) = fresh(folder, &ask.name);
    let dir = out.parent().unwrap_or(folder).to_path_buf();
    std::fs::create_dir_all(&dir).map_err(|e| format!("The voice folder could not be made: {e}"))?;
    // The program reads 16-bit WAV; Mobius's own export makes it, dithered.
    let work = |name: &str, sound: &[f32]| -> Result<std::path::PathBuf, String> {
        let path = dir.join(name);
        let bytes = mobius_audio::export::encode(sound, sound, RATE as u32, mobius_audio::export::Format::Wav(16), 1)?;
        std::fs::write(&path, bytes).map_err(|e| format!("The sound could not be made ready: {e}"))?;
        Ok(path)
    };
    let (take_file, voice_file, made) = (dir.join(".take.wav"), dir.join(".voice.wav"), dir.join(".made.wav"));
    let cleanup = || {
        for f in [&take_file, &voice_file, &made] {
            let _ = std::fs::remove_file(f);
        }
    };
    let done = work(".take.wav", &take)
        .and_then(|_| work(".voice.wav", &voice))
        .and_then(|_| run(&[&take_file, &voice_file, &made]))
        .and_then(|()| {
            // Kept as the song's own sounds are: 32-bit float stereo at 44.1 kHz.
            let sound = mobius_audio::wav::read(&std::fs::read(&made).map_err(|e| format!("The changed take could not be read: {e}"))?)?;
            let (mut left, mut right) = (Vec::new(), Vec::new());
            let mut resample = mobius_audio::record::Resample::new(sound.rate, RATE);
            for (l, r) in sound.left.iter().zip(&sound.right) {
                resample.push((*l, *r), |(l, r)| {
                    left.push(l);
                    right.push(r);
                });
            }
            let mut file = std::fs::File::create(&out).map(std::io::BufWriter::new).map_err(|e| format!("The changed take could not be saved: {e}"))?;
            mobius_audio::wav::write(&mut file, &left, &right, RATE as u32).map_err(|e| format!("The changed take could not be saved: {e}"))
        });
    cleanup();
    done.map(|()| rel)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn an_ask_names_a_take_and_a_voice() {
        let ask = Ask::of(&json!({ "take": { "file": "Samples/vox.wav", "start": 2, "seconds": 4 }, "voice": { "file": "Samples/ref.wav" }, "shift": 40, "name": "Lead: alto" })).unwrap();
        assert_eq!(ask.take, Stretch { file: "Samples/vox.wav".into(), start: 2.0, seconds: Some(4.0) });
        assert_eq!(ask.voice.seconds, None);
        assert_eq!((ask.shift, ask.match_pitch, ask.name.as_str()), (24, false, "Lead alto"));
        assert!(Ask::of(&json!({ "take": { "file": "a.wav" } })).is_err());
    }

    #[test]
    fn each_take_gets_a_name_of_its_own() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(fresh(dir.path(), "Vox").1, "Samples/Processed/Voice/Vox.wav");
        std::fs::create_dir_all(dir.path().join("Samples/Processed/Voice")).unwrap();
        std::fs::write(dir.path().join("Samples/Processed/Voice/Vox.wav"), b"").unwrap();
        assert_eq!(fresh(dir.path(), "Vox").1, "Samples/Processed/Voice/Vox 2.wav");
    }

    /// A stand-in changer (a shell script) writes its take as a copy of what it was given, at 24 kHz as SoulX-Singer
    /// does: the new take is kept at 44.1 kHz, as long as the clip's stretch, and the working files are gone.
    #[cfg(unix)]
    #[test]
    fn a_clips_take_is_sung_in_another_voice_in_the_songs_folder() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let song = dir.path().join("song");
        std::fs::create_dir_all(song.join("Samples")).unwrap();
        let tone: Vec<f32> = (0..96_000).map(|i| (i as f32 * 0.05).sin() * 0.5).collect();
        mobius_audio::wav::write(&mut std::fs::File::create(song.join("Samples/vox.wav")).unwrap(), &tone, &tone, 48_000).unwrap();
        let low: Vec<f32> = (0..144_000).map(|i| (i as f32 * 0.02).sin() * 0.5).collect();
        mobius_audio::wav::write(&mut std::fs::File::create(song.join("Samples/ref.wav")).unwrap(), &low, &low, 48_000).unwrap();
        let made: Vec<f32> = (0..24_000).map(|i| (i as f32 * 0.05).sin() * 0.4).collect();
        let canned = dir.path().join("made.wav");
        mobius_audio::wav::write(&mut std::fs::File::create(&canned).unwrap(), &made, &made, 24_000).unwrap();
        let program = dir.path().join("svc.sh");
        // Its arguments, then the take copied to --out.
        std::fs::write(&program, format!("#!/bin/sh\necho \"$@\" > \"{}\"\nwhile [ \"$1\" != --out ]; do shift; done\ncp \"{}\" \"$2\"\n", dir.path().join("args").display(), canned.display())).unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let model = dir.path().join("svc.gguf");
        std::fs::write(&model, b"x").unwrap();
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let heard = seen.clone();
        let emit: crate::bridge::Emit = std::sync::Arc::new(move |event: &str, v: Value| heard.lock().unwrap().push((event.to_owned(), v)));
        let device = DeviceSound::voice(dir.path().join("sound"), emit);
        let ask = Ask::of(&json!({ "take": { "file": "Samples/vox.wav", "start": 0.5, "seconds": 1.0 }, "voice": { "file": "Samples/ref.wav" }, "matchPitch": true, "name": "Vox" })).unwrap();
        // Not set up, and no stand-in: it says so.
        assert_eq!(change(&device, &song, &ask)["ok"], false);
        let file = change_with(&song, &ask, |f| device.change_with(&program, &model, f, ask.shift, ask.match_pitch, false)).unwrap();
        assert_eq!(file, "Samples/Processed/Voice/Vox.wav");
        let kept = mobius_audio::wav::read(&std::fs::read(song.join(&file)).unwrap()).unwrap();
        assert_eq!(kept.rate, 44_100.0);
        assert!((kept.left.len() as i64 - 44_100).abs() < 50, "{}", kept.left.len());
        let names: Vec<String> = std::fs::read_dir(song.join("Samples/Processed/Voice")).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        assert_eq!(names, ["Vox.wav"]);
        let args = std::fs::read_to_string(dir.path().join("args")).unwrap();
        assert!(args.contains("--task svc --family soulx_singer --backend best"), "{args}");
        assert!(args.contains("auto_pitch_shift=true"), "{args}");
        let events: Vec<String> = seen.lock().unwrap().iter().map(|(e, v)| format!("{e} {}", v["done"])).collect();
        assert_eq!(events, ["mobius:voice-progress 0.0", "mobius:voice-progress 1.0"]);
        // A voice under two seconds is refused.
        let short = Ask::of(&json!({ "take": { "file": "Samples/vox.wav" }, "voice": { "file": "Samples/ref.wav", "seconds": 1 } })).unwrap();
        assert!(change_with(&song, &short, |_| Ok(())).unwrap_err().contains("two seconds"));
    }
}
