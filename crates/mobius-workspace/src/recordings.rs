//! Recorder: each recording is a folder in `<workspace>/recordings` holding what was recorded (`Screen.webm`,
//! `Camera.webm`, `Voice.webm` or `Screenshot.png`), `about.json` (when, how long, where was clicked) and, for a film,
//! `cut.json` in Video's own form, so all of it opens elsewhere and a recording becomes a Video project by copying it.
//!
//! What is being recorded is written as it comes, piece by piece: a long recording is never held in memory, and one
//! that ends badly (the power goes) is still there up to its last second.
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use crate::notes::file_name_for;
use crate::photos::base64_decode;
use crate::video::{CUT, Video, media_type};

type Res<T> = Result<T, String>;

pub const FOLDER: &str = "recordings";
pub const ABOUT: &str = "about.json";
/// What the window may write while recording, and after.
const TRACKS: [&str; 3] = ["Screen.webm", "Camera.webm", "Voice.webm"];
const PICTURES: [&str; 3] = ["Screenshot.png", "Marked up.png", "Cover.jpg"];
const KINDS: [&str; 4] = ["screen", "camera", "voice", "screenshot"];
/// The most written at once: a few seconds of film.
const MAX_PIECE: usize = 64 * 1024 * 1024;
const MAX_ABOUT: usize = 512 * 1024;
/// A track still being recorded, until it is finished.
const PART: &str = "part";

pub struct Recordings {
    root: PathBuf,
    films: Video,
}

fn write_whole(file: &Path, bytes: &[u8]) -> Res<()> {
    let temp = file.with_extension("mobius-tmp");
    fs::write(&temp, bytes).and_then(|()| fs::rename(&temp, file)).map_err(|e| {
        let _ = fs::remove_file(&temp);
        e.to_string()
    })
}

impl Recordings {
    pub fn new(workspace: impl Into<PathBuf>) -> Recordings {
        let workspace = workspace.into();
        Recordings { root: workspace.join(FOLDER), films: Video::in_folder(&workspace, FOLDER) }
    }

    /// Each recording's film, kept and exported as Video keeps its projects.
    pub fn films(&self) -> &Video {
        &self.films
    }

    /// A new recording of this kind, under a name not yet taken. It is on disk from the start, marked as still going.
    pub fn begin(&self, name: &str, kind: &str) -> Res<Value> {
        if !KINDS.contains(&kind) {
            return Err("that is not something Recorder records".into());
        }
        let made = self.films.create_project(name)?;
        let name = made["name"].as_str().unwrap_or_default().to_owned();
        let about = json!({ "version": 1, "kind": kind, "at": chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false), "going": true });
        write_whole(&self.films.folder(&name)?.join(ABOUT), pretty(&about).as_bytes())?;
        Ok(json!({ "name": name }))
    }

    /// The next piece of a track, added to what is there. `at` is how much the window has sent before it: a piece sent
    /// twice, or one that went missing, is refused rather than spoiling the file.
    pub fn append(&self, name: &str, track: &str, at: u64, base64: &str) -> Res<Value> {
        if !TRACKS.contains(&track) {
            return Err("that is not a track of a recording".into());
        }
        if base64.len() > MAX_PIECE / 3 * 4 + 8 {
            return Err("that piece is too big".into());
        }
        let dir = self.films.folder(name)?;
        let bytes = base64_decode(base64)?;
        let part = dir.join(track).with_extension(PART);
        let had = fs::metadata(&part).map_or(0, |m| m.len());
        if had != at {
            return Err("a piece of the recording is missing".into());
        }
        let mut file = OpenOptions::new().create(true).append(true).open(&part).map_err(|e| e.to_string())?;
        file.write_all(&bytes).map_err(|e| e.to_string())?;
        Ok(json!({ "bytes": had + bytes.len() as u64 }))
    }

    /// Every track finished: each says how long it is and can be jumped about in. Answers their lengths in seconds.
    /// One that cannot be finished is kept as it was recorded, since players open that too.
    pub fn end(&self, name: &str) -> Res<Value> {
        let dir = self.films.folder(name)?;
        let mut tracks = serde_json::Map::new();
        for track in TRACKS {
            let part = dir.join(track).with_extension(PART);
            if !part.is_file() {
                continue;
            }
            let (temp, file) = (dir.join(track).with_extension("mobius-tmp"), dir.join(track));
            let length = match crate::webm::finish(&part, &temp) {
                Ok(seconds) => {
                    fs::rename(&temp, &file).map_err(|e| e.to_string())?;
                    let _ = fs::remove_file(&part);
                    json!(seconds)
                }
                Err(_) => {
                    let _ = fs::remove_file(&temp);
                    if fs::metadata(&part).is_ok_and(|m| m.len() == 0) {
                        let _ = fs::remove_file(&part);
                        continue;
                    }
                    fs::rename(&part, &file).map_err(|e| e.to_string())?;
                    Value::Null
                }
            };
            tracks.insert(track.to_owned(), length);
        }
        let mut about = self.about(name);
        if let Some(a) = about.as_object_mut() {
            a.remove("going");
            let longest = tracks.values().filter_map(Value::as_f64).fold(0.0, f64::max);
            if longest > 0.0 {
                a.insert("seconds".into(), json!((longest * 100.0).round() / 100.0));
            }
        }
        write_whole(&dir.join(ABOUT), pretty(&about).as_bytes())?;
        Ok(json!({ "name": name, "tracks": tracks, "about": about }))
    }

    fn about(&self, name: &str) -> Value {
        self.films.folder(name).ok().and_then(|d| fs::read_to_string(d.join(ABOUT)).ok()).and_then(|t| serde_json::from_str::<Value>(&t).ok()).filter(Value::is_object).unwrap_or_else(|| json!({ "version": 1 }))
    }

    /// Changes what is said of a recording: the fields given take the place of the ones there, null takes one away.
    pub fn change_about(&self, name: &str, change: &Value) -> Res<Value> {
        let dir = self.films.folder(name)?;
        let change = change.as_object().ok_or("that is not about a recording")?;
        let mut about = self.about(name);
        if let Some(a) = about.as_object_mut() {
            for (key, value) in change.iter().filter(|(k, _)| !matches!(k.as_str(), "version" | "at" | "going")) {
                if value.is_null() { a.remove(key) } else { a.insert(key.clone(), value.clone()) };
            }
        }
        let text = pretty(&about);
        if text.len() > MAX_ABOUT {
            return Err("that is too much to keep about a recording".into());
        }
        write_whole(&dir.join(ABOUT), text.as_bytes())?;
        Ok(json!({ "name": name, "about": about }))
    }

    /// A screenshot, the same one marked up, or the little picture the library shows.
    pub fn save_picture(&self, name: &str, file: &str, base64: &str) -> Res<Value> {
        if !PICTURES.contains(&file) {
            return Err("that is not a picture of a recording".into());
        }
        if base64.len() > MAX_PIECE / 3 * 4 + 8 {
            return Err("that picture is too big".into());
        }
        let bytes = base64_decode(base64)?;
        let right = if file.ends_with(".png") { bytes.starts_with(b"\x89PNG") } else { bytes.starts_with(&[0xFF, 0xD8]) };
        if !right {
            return Err("that is not a picture".into());
        }
        let dir = self.films.folder(name)?;
        write_whole(&dir.join(file), &bytes)?;
        Ok(json!({ "name": name, "file": file }))
    }

    /// One of a recording's pictures as a `data:` address, or null when it has none.
    pub fn picture(&self, name: &str, file: &str) -> Res<Value> {
        use base64::Engine;
        if !PICTURES.contains(&file) {
            return Err("that is not a picture of a recording".into());
        }
        let path = self.films.folder(name)?.join(file);
        if fs::symlink_metadata(&path).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err("that picture is a link".into());
        }
        let kind = if file.ends_with(".png") { "png" } else { "jpeg" };
        Ok(fs::read(path).map_or(Value::Null, |b| json!(format!("data:image/{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(b)))))
    }

    /// Everything recorded, the newest first.
    pub fn list(&self) -> Res<Value> {
        let mut out: Vec<Value> = Vec::new();
        for film in self.films.projects()?.as_array().into_iter().flatten() {
            let name = film["name"].as_str().unwrap_or_default();
            let dir = self.films.folder(name)?;
            let about = self.about(name);
            // A folder put here by hand is a recording too, when there is something in it.
            let has = |f: &str| dir.join(f).is_file();
            let kind = about["kind"].as_str().filter(|k| KINDS.contains(k)).unwrap_or(if has("Screenshot.png") { "screenshot" } else if has("Voice.webm") { "voice" } else { "screen" });
            let clips: Vec<&str> = film["clips"].as_array().into_iter().flatten().filter_map(|c| c["name"].as_str()).collect();
            let unfinished = TRACKS.iter().any(|t| dir.join(t).with_extension(PART).is_file());
            if clips.is_empty() && !has("Screenshot.png") && !unfinished {
                continue;
            }
            out.push(json!({ "name": name, "kind": kind, "about": about, "clips": clips, "hasCut": film["hasCut"], "unfinished": unfinished, "markedUp": has("Marked up.png") }));
        }
        out.sort_by(|a, b| b["about"]["at"].as_str().cmp(&a["about"]["at"].as_str()));
        Ok(Value::Array(out))
    }

    pub fn rename(&self, name: &str, to: &str) -> Res<Value> {
        let from = self.films.folder(name)?;
        let to = file_name_for(to);
        if to == name {
            return Ok(json!({ "name": name }));
        }
        // On Windows, changing only a name's capitals finds the folder itself.
        if self.root.join(&to).exists() && !to.eq_ignore_ascii_case(name) {
            return Err("there is a recording with that name".into());
        }
        fs::rename(from, self.root.join(&to)).map_err(|e| e.to_string())?;
        Ok(json!({ "name": to }))
    }

    /// A film just made in the window (base64), with its length and where its pictures are written in.
    pub fn whole_film(&self, film: &str) -> Res<Value> {
        let bytes = base64_decode(film)?;
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        let made = self.root.join(".film.webm");
        let done = fs::write(&made, bytes).and_then(|()| crate::webm::finish_in_place(&made)).and_then(|()| fs::read(&made));
        let _ = fs::remove_file(&made);
        Ok(json!({ "film": crate::notes::to_base64(&done.map_err(|e| e.to_string())?) }))
    }

    /// A Video project of this recording: its tracks and its cut, copied, so each can be changed without the other.
    pub fn to_video(&self, name: &str, video: &Video) -> Res<Value> {
        let from = self.films.folder(name)?;
        let made = video.create_project(name)?;
        let project = made["name"].as_str().unwrap_or_default().to_owned();
        let to = video.folder(&project)?;
        for e in fs::read_dir(&from).map_err(|e| e.to_string())?.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_file())) {
            let file = e.file_name().to_string_lossy().into_owned();
            if file == CUT || media_type(&file).is_some() {
                fs::copy(e.path(), to.join(&file)).map_err(|e| e.to_string())?;
            }
        }
        Ok(json!({ "project": project }))
    }
}

fn pretty(value: &Value) -> String {
    serde_json::to_string_pretty(value).unwrap_or_default() + "\n"
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, Recordings) {
        let dir = tempfile::tempdir().unwrap();
        let r = Recordings::new(dir.path());
        (dir, r)
    }
    fn b64(bytes: &[u8]) -> String {
        use base64::Engine;
        base64::engine::general_purpose::STANDARD.encode(bytes)
    }

    #[test]
    fn a_recording_is_written_piece_by_piece_and_none_is_lost_or_doubled() {
        let (dir, r) = store();
        let name = r.begin("How the board works", "screen").unwrap()["name"].as_str().unwrap().to_owned();
        assert_eq!(r.append(&name, "Screen.webm", 0, &b64(b"abc")).unwrap()["bytes"], 3);
        assert!(r.append(&name, "Screen.webm", 0, &b64(b"abc")).is_err(), "sent twice");
        assert!(r.append(&name, "Screen.webm", 9, &b64(b"xyz")).is_err(), "one is missing");
        assert!(r.append(&name, "../Screen.webm", 0, &b64(b"x")).is_err());
        assert!(r.append(&name, "Screen.exe", 0, &b64(b"x")).is_err());
        assert_eq!(r.append(&name, "Screen.webm", 3, &b64(b"def")).unwrap()["bytes"], 6);
        // Still there, and marked as cut off, if Mobius ended now.
        let list = r.list().unwrap();
        assert_eq!((list[0]["unfinished"].as_bool(), list[0]["about"]["going"].as_bool()), (Some(true), Some(true)));
        // What cannot be finished is kept as it is.
        let done = r.end(&name).unwrap();
        assert!(done["tracks"]["Screen.webm"].is_null() && done["about"]["going"].is_null());
        assert_eq!(fs::read(dir.path().join("recordings").join(&name).join("Screen.webm")).unwrap(), b"abcdef");
        assert_eq!(r.list().unwrap()[0]["clips"], json!(["Screen.webm"]));
    }

    #[test]
    fn what_is_said_of_it_changes_field_by_field() {
        let (_dir, r) = store();
        r.begin("One", "voice").unwrap();
        let at = r.about("One")["at"].clone();
        r.change_about("One", &json!({ "words": "Hello", "clicks": [], "at": "1999" })).unwrap();
        let about = r.change_about("One", &json!({ "words": null, "collection": "Work" })).unwrap()["about"].clone();
        assert_eq!((about["at"].clone(), about["words"].clone(), about["collection"].clone()), (at, Value::Null, json!("Work")));
        assert!(r.change_about("One", &json!("x")).is_err());
        assert!(r.change_about("Two", &json!({})).is_err());
    }

    #[test]
    fn a_screenshot_is_a_picture_and_is_listed() {
        let (_dir, r) = store();
        r.begin("Shot", "screenshot").unwrap();
        assert_eq!(r.list().unwrap(), json!([]), "nothing in it yet");
        assert!(r.save_picture("Shot", "Screenshot.png", &b64(b"MZ")).is_err());
        assert!(r.save_picture("Shot", "other.png", &b64(b"\x89PNG")).is_err());
        r.save_picture("Shot", "Screenshot.png", &b64(b"\x89PNG1")).unwrap();
        assert!(r.picture("Shot", "Screenshot.png").unwrap().as_str().unwrap().starts_with("data:image/png;base64,"));
        assert!(r.picture("Shot", "Cover.jpg").unwrap().is_null());
        assert_eq!(r.list().unwrap()[0]["kind"], "screenshot");
    }

    #[test]
    fn it_is_renamed_and_becomes_a_video_project_of_its_own() {
        let (dir, r) = store();
        r.begin("One", "screen").unwrap();
        r.append("One", "Screen.webm", 0, &b64(b"abc")).unwrap();
        r.end("One").unwrap();
        r.films().save_cut("One", "{}", None).unwrap();
        r.begin("Two", "voice").unwrap();
        assert!(r.rename("One", "Two").is_err());
        assert_eq!(r.rename("One", "A/B").unwrap()["name"], file_name_for("A/B"));
        let name = file_name_for("A/B");
        let video = Video::new(dir.path());
        let project = r.to_video(&name, &video).unwrap()["project"].as_str().unwrap().to_owned();
        let made = video.projects().unwrap();
        assert_eq!((made[0]["name"].as_str(), made[0]["hasCut"].as_bool(), made[0]["clips"][0]["name"].as_str()), (Some(project.as_str()), Some(true), Some("Screen.webm")));
        assert!(!dir.path().join("video").join(&project).join(ABOUT).exists());
        assert_eq!(r.list().unwrap().as_array().unwrap().len(), 1, "the recording stays");
    }
}
