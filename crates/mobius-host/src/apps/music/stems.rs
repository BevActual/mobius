//! Music's Separate Stems to New Audio Tracks (Live 12 manual, ch. 22 "Stem Separation"): the stretch of an audio
//! file a clip plays, split by Demucs into vocals, drums, bass and the rest (sound_local.rs, `Kind::Stems`). The stems
//! go in the song's `Samples/Processed/Stems/<name>` folder, numbered when the name is taken, as Live keeps them in
//! the project's Samples > Processed > Stems; the window puts them on new tracks.

use crate::sound::sound_local::{DeviceSound, STEMS};
use serde_json::{Value, json};
use std::path::Path;

/// The longest stretch split at once: a long song takes minutes on a processor.
const MAX_SECONDS: f64 = 15.0 * 60.0;
/// Demucs works at 44,100 Hz.
const RATE: f64 = 44_100.0;

/// What to split: a file of the song's, from `start` seconds for `seconds` (to its end when left out), the stems
/// named after `name`.
#[derive(Debug, PartialEq)]
pub struct Ask {
    pub file: String,
    pub start: f64,
    pub seconds: Option<f64>,
    pub name: String,
}

impl Ask {
    /// # Errors
    /// When there is no file.
    pub fn of(v: &Value) -> Result<Ask, String> {
        let file = v["file"].as_str().filter(|f| !f.is_empty()).ok_or("a sound to split is needed")?.to_owned();
        let name: String = v["name"].as_str().unwrap_or("").chars().filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control()).collect();
        let name = name.trim().trim_matches('.').chars().take(60).collect::<String>();
        Ok(Ask {
            file,
            start: v["start"].as_f64().filter(|s| s.is_finite()).unwrap_or(0.0).max(0.0),
            seconds: v["seconds"].as_f64().filter(|s| s.is_finite() && *s > 0.0),
            name: if name.is_empty() { "Stems".into() } else { name },
        })
    }
}

/// The first `Samples/Processed/Stems/<name>` folder (then `<name> 2`, `<name> 3` and on) not yet used.
fn fresh(folder: &Path, name: &str) -> (std::path::PathBuf, String) {
    let base = folder.join("Samples").join("Processed").join("Stems");
    (1..)
        .map(|n| if n == 1 { name.to_owned() } else { format!("{name} {n}") })
        .map(|n| (base.join(&n), format!("Samples/Processed/Stems/{n}")))
        .find(|(p, _)| !p.exists())
        .unwrap_or_else(|| (base.join(name), format!("Samples/Processed/Stems/{name}")))
}

/// Splits the stretch `ask` names into stems: `{ ok, stems: [{ stem, name, file }] }` in Live's order (Vocals,
/// Drums, Bass, Others), each file in the song's folder.
#[must_use]
pub fn separate(device: &DeviceSound, folder: &Path, ask: &Ask) -> Value {
    match split(folder, ask, |input, out| device.split(input, out)) {
        Ok(stems) => json!({ "ok": true, "stems": stems }),
        Err(message) => json!({ "ok": false, "message": message }),
    }
}

fn split(folder: &Path, ask: &Ask, run: impl FnOnce(&Path, &Path) -> Result<(), String>) -> Result<Vec<Value>, String> {
    let sound = mobius_audio::sample::Samples::new().sound(folder, &ask.file)?;
    let from = ((ask.start * sound.rate) as usize).min(sound.left.len());
    let to = ask.seconds.map_or(sound.left.len(), |s| (from + (s * sound.rate) as usize).min(sound.left.len()));
    if (to - from) as f64 / sound.rate < 0.5 {
        return Err("That clip is too short to split into stems.".into());
    }
    if (to - from) as f64 / sound.rate > MAX_SECONDS {
        return Err("Stems can be separated from up to 15 minutes at a time. Shorten the clip first.".into());
    }
    let (mut left, mut right) = (Vec::with_capacity(((to - from) as f64 * RATE / sound.rate) as usize + 4), Vec::new());
    right.reserve(left.capacity());
    let mut resample = mobius_audio::record::Resample::new(sound.rate, RATE);
    for i in from..to {
        resample.push((sound.left[i], sound.right[i]), |(l, r)| {
            left.push(l);
            right.push(r);
        });
    }
    let (dir, rel) = fresh(folder, &ask.name);
    std::fs::create_dir_all(&dir).map_err(|e| format!("The stems folder could not be made: {e}"))?;
    let input = dir.join(".mix.wav");
    let written = std::fs::File::create(&input).map(std::io::BufWriter::new).and_then(|mut f| mobius_audio::wav::write(&mut f, &left, &right, RATE as u32));
    if let Err(e) = written {
        let _ = std::fs::remove_dir_all(&dir);
        return Err(format!("The sound could not be made ready to split: {e}"));
    }
    let done = run(&input, &dir);
    let _ = std::fs::remove_file(&input);
    if let Err(e) = done {
        let _ = std::fs::remove_dir_all(&dir);
        return Err(e);
    }
    let stems: Vec<Value> = STEMS.iter().filter(|(stem, _)| dir.join(format!("{stem}.wav")).is_file()).map(|(stem, name)| json!({ "stem": stem, "name": name, "file": format!("{rel}/{stem}.wav") })).collect();
    if stems.is_empty() {
        let _ = std::fs::remove_dir_all(&dir);
        return Err("The stem splitter finished without writing any stems.".into());
    }
    Ok(stems)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_ask_names_a_file_and_keeps_its_name_safe() {
        let ask = Ask::of(&json!({ "file": "Samples/mix.wav", "start": 1.5, "seconds": 8, "name": "My/Song: take*1" })).unwrap();
        assert_eq!(ask, Ask { file: "Samples/mix.wav".into(), start: 1.5, seconds: Some(8.0), name: "MySong take1".into() });
        assert_eq!(Ask::of(&json!({ "file": "a.wav", "name": " .. " })).unwrap().name, "Stems");
        assert!(Ask::of(&json!({})).is_err());
    }

    #[test]
    fn each_split_gets_a_folder_of_its_own() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(fresh(dir.path(), "Vox").1, "Samples/Processed/Stems/Vox");
        std::fs::create_dir_all(dir.path().join("Samples/Processed/Stems/Vox")).unwrap();
        assert_eq!(fresh(dir.path(), "Vox").1, "Samples/Processed/Stems/Vox 2");
    }

    /// A stand-in splitter (a shell script) writes each stem as a copy of what it was given.
    #[cfg(unix)]
    #[test]
    fn a_clips_stretch_is_split_into_stems_in_the_songs_folder() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let song = dir.path().join("song");
        std::fs::create_dir_all(song.join("Samples")).unwrap();
        // Two seconds at 48 kHz.
        let n = 96_000;
        let tone: Vec<f32> = (0..n).map(|i| (i as f32 * 0.05).sin() * 0.5).collect();
        mobius_audio::wav::write(&mut std::fs::File::create(song.join("Samples/mix.wav")).unwrap(), &tone, &tone, 48_000).unwrap();
        let program = dir.path().join("split.sh");
        std::fs::write(&program, "#!/bin/sh\necho '[THREAD 0] ( 50.000%) half'\nfor s in vocals drums bass other; do cp \"$2\" \"$3/$s.wav\"; done\n").unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let model = dir.path().join("model.bin");
        std::fs::write(&model, b"x").unwrap();
        let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let heard = seen.clone();
        let emit: crate::bridge::Emit = std::sync::Arc::new(move |event: &str, v: Value| heard.lock().unwrap().push((event.to_owned(), v)));
        let device = DeviceSound::stems(dir.path().join("sound"), emit);
        let ask = Ask::of(&json!({ "file": "Samples/mix.wav", "start": 0.5, "seconds": 1.0, "name": "Mix" })).unwrap();
        let got = json!(split(&song, &ask, |input, out| device.split_with(&program, &model, input, out)).unwrap());
        // Not set up, and no stand-in: it says so.
        assert_eq!(separate(&device, &song, &ask)["ok"], false);
        let files: Vec<&str> = got.as_array().unwrap().iter().map(|s| s["file"].as_str().unwrap()).collect();
        assert_eq!(files, ["Samples/Processed/Stems/Mix/vocals.wav", "Samples/Processed/Stems/Mix/drums.wav", "Samples/Processed/Stems/Mix/bass.wav", "Samples/Processed/Stems/Mix/other.wav"]);
        assert_eq!(got[3]["name"], "Others");
        // One second of the file, at 44,100 Hz, given to the splitter; its working copy is gone.
        let stem = mobius_audio::wav::read(&std::fs::read(song.join(files[0])).unwrap()).unwrap();
        assert_eq!(stem.rate, 44_100.0);
        assert!((stem.left.len() as i64 - 44_100).abs() <= 2, "{}", stem.left.len());
        assert!(!song.join("Samples/Processed/Stems/Mix/.mix.wav").exists());
        assert!(seen.lock().unwrap().iter().any(|(e, v)| e == "mobius:stems-progress" && v["done"] == 1.0));
    }
}
