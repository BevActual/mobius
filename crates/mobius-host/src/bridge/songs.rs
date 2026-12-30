//! Whole songs with singing, for Music and for Mobius: made (song_make.rs), split into the voice, drums, bass and the
//! rest when the splitter is set up, and their verses and choruses found, so a song opens as tracks and sections.

use std::path::Path;

use mobius_audio::hear::{self, Focus};
use mobius_audio::wav::Sound;

use super::*;
use crate::apps::music::song_make::{self, Ask, DEVICE, Made, Said};
use crate::apps::music::sound_loop::ReworkAsk;

/// How much of the voice the listener is given at once, in seconds.
const HEARD: f64 = 28.0;

fn sound_of(folder: &Path, file: &str) -> Result<Sound, String> {
    // Only a WAV in the song's own folder, as a clip's sound is.
    mobius_audio::sample::Samples::new().sound(folder, file).map(|s| (*s).clone())
}

impl Bridge {
    /// Whether this computer makes songs: its add-on is here, or the person runs the server.
    fn sings_here(&self) -> bool {
        self.device_loop.ready() || std::env::var("MOBIUS_LOOP_URL").is_ok_and(|u| !u.is_empty()) || lock(&self.preferences).get()["loopUrl"].as_str().is_some_and(|u| !u.is_empty())
    }

    /// Whether the stem splitter is set up here.
    fn splits(&self) -> bool {
        self.device_stems.status()["state"] == "ready"
    }

    pub(super) fn songs_call(&self, method: &str, args: &[Value]) -> Value {
        if method == "songMakers" {
            let makers: Vec<Value> = song_make::MAKERS
                .iter()
                .filter(|m| self.providers.key(m.gateway).is_some())
                .map(|m| json!({ "with": format!("{}|{}", m.gateway, m.id), "label": m.label, "service": crate::model::providers::find(m.gateway).map_or(m.gateway, |g| g.name), "song": m.song }))
                .collect();
            return json!({ "ok": true, "here": self.sings_here(), "makers": makers });
        }
        let ask = args.get(1).unwrap_or(&Value::Null);
        let done = args.first().and_then(Value::as_str).ok_or_else(|| "a song is needed".to_owned()).and_then(|p| {
            let folder = self.songs.folder_of(p)?;
            if method == "makeSong" { self.make_song(p, &folder, ask) } else { self.sing_again(p, &folder, ask) }
        });
        done.unwrap_or_else(|message| json!({ "ok": false, "message": message }))
    }

    /// Where a sound is made from words: on this computer, or the server the person named, if it may be asked.
    pub(super) fn sound_at(&self) -> Result<String, String> {
        let preference = self.preference("soundUrl").as_str().unwrap_or("").to_owned();
        let url = crate::apps::music::sound_make::address_on(&self.device_sound, &preference)?;
        self.only_here.may_ask(&url, "the sound server at another address").map(|()| url)
    }

    /// Where loops and songs are made on the person's side, in the same way.
    pub(super) fn loop_at(&self) -> Result<String, String> {
        let preference = self.preference("loopUrl").as_str().unwrap_or("").to_owned();
        let url = crate::apps::music::sound_loop::address_on(&self.device_loop, &preference)?;
        self.only_here.may_ask(&url, "the loop server at another address").map(|()| url)
    }

    fn song_step(&self, path: &str, step: &str) {
        (self.emit)("mobius:song-making", json!({ "path": path, "step": step }));
    }

    /// Makes the song `ask` describes with `ask.with` (this computer, or a service) and keeps it with the song at `path`.
    fn make_song(&self, path: &str, folder: &Path, ask: &Value) -> Result<Value, String> {
        let with = ask["with"].as_str().unwrap_or(DEVICE);
        let asked = Ask::of(ask)?;
        self.song_step(path, "making");
        let (made, by) = if with == DEVICE {
            let url = self.loop_at()?;
            let made = song_make::here(&url, &asked);
            self.device_loop.touch();
            match made {
                Ok(m) => (m, "ACE-Step 1.5".to_owned()),
                Err(f) => return Ok(json!({ "ok": false, "setup": f.setup, "message": f.message })),
            }
        } else {
            let maker = song_make::find(with).ok_or("That model does not make songs here.")?;
            let to = self.shot_service(maker.gateway, maker.id).map_err(|e| e.replace("video model", "song model"))?;
            (song_make::away(&to, &asked)?, maker.label.to_owned())
        };
        self.keep_song(path, folder, &asked, made, &by, with)
    }

    /// Keeps a song just made: its sound first, so nothing later can lose it, then its tracks and its parts.
    fn keep_song(&self, path: &str, folder: &Path, ask: &Ask, made: Made, by: &str, with: &str) -> Result<Value, String> {
        let dir = folder.join("Samples").join("Made");
        let stem = mobius_audio::record::file_stem(&crate::apps::music::sound_make::stem_of(&ask.prompt), "Song");
        let mut about = json!({ "prompt": ask.prompt, "words": song_make::tagged(&made.words), "model": by, "with": with, "seed": ask.seed, "cost": made.cost });
        let file = crate::apps::music::sound_make::save(&dir, &stem, &song_make::wav(&made.sound)?, &about)?;
        let rel = format!("Samples/Made/{file}");
        let seconds = made.sound.left.len() as f64 / made.sound.rate;
        let name = file.trim_end_matches(".wav").to_owned();

        // What the maker did not say of its time is measured.
        let recording = hear::decode::Recording { sound: made.sound, channels: 2, cut: false };
        let heard = hear::analyze(&recording, 0.0, None, Focus::Music, false).ok();
        let rhythm = heard.as_ref().and_then(|h| h.rhythm.as_ref());
        let tempo = made.tempo.or_else(|| rhythm.and_then(|r| r.bpm)).unwrap_or(120.0);
        let key = if made.key.is_empty() { heard.as_ref().and_then(|h| h.key.as_ref()).map(|k| k.key.clone()).unwrap_or_default() } else { made.key };
        let signature = made.signature.unwrap_or((rhythm.map_or(4, |r| if r.beats_per_bar == 3 { 3 } else { 4 }), 4));
        let downbeat = rhythm.and_then(|r| r.first_downbeat).unwrap_or(0.0);

        let stems = self.split_song(path, folder, &rel, &name);
        let voice = stems.iter().find(|s| s["stem"] == "vocals").and_then(|s| s["file"].as_str()).and_then(|f| sound_of(folder, f).ok());
        let said = if made.words.iter().all(|p| p.from.is_some()) { Vec::new() } else { self.hear_words(path, voice.as_ref().unwrap_or(&recording.sound)) };
        let sung = voice.as_ref().map_or((0.0, seconds), song_make::sung);
        let (parts, placed) = song_make::place(&made.words, &said, sung, seconds);

        for (k, v) in [("tempo", json!(tempo)), ("key", json!(key)), ("signature", json!([signature.0, signature.1])), ("seconds", json!(seconds)), ("sections", song_make::listed(&parts))] {
            about[k] = v;
        }
        let _ = mobius_save::whole(dir.join(format!("{file}.json")), about.to_string());
        Ok(json!({
            "ok": true, "file": rel, "name": name, "seconds": seconds, "tempo": (tempo * 100.0).round() / 100.0, "key": key, "signature": [signature.0, signature.1], "downbeat": downbeat,
            "sections": song_make::listed(&parts), "placed": placed, "stems": stems, "splits": self.splits(), "by": by, "with": with, "cost": made.cost, "prompt": ask.prompt,
        }))
    }

    /// The song as its voice, drums, bass and the rest, when the splitter is here; none of them otherwise.
    fn split_song(&self, path: &str, folder: &Path, file: &str, name: &str) -> Vec<Value> {
        if !self.splits() {
            return Vec::new();
        }
        self.song_step(path, "splitting");
        let done = crate::apps::music::stems::separate(&self.device_stems, folder, &crate::apps::music::stems::Ask { file: file.to_owned(), start: 0.0, seconds: None, name: name.to_owned() });
        done["stems"].as_array().cloned().unwrap_or_default()
    }

    /// The words heard in a voice, when Mobius listens on this computer. The song is never sent anywhere to be heard.
    fn hear_words(&self, path: &str, voice: &Sound) -> Vec<Said> {
        if lock(&self.preferences).get()["listenWith"] != "device" {
            return Vec::new();
        }
        self.song_step(path, "listening");
        let (mut left, mut resample) = (Vec::new(), mobius_audio::record::Resample::new(voice.rate, 16_000.0));
        for i in 0..voice.left.len() {
            resample.push(((voice.left[i] + voice.right[i]) / 2.0, 0.0), |(l, _)| left.push(l));
        }
        let mut said = Vec::new();
        for (n, piece) in left.chunks((HEARD * 16_000.0) as usize).enumerate() {
            let from = n as f64 * HEARD;
            let Ok(wav) = song_make::wav(&Sound { rate: 16_000.0, left: piece.to_vec(), right: piece.to_vec() }) else { break };
            let got = self.listen(&wav, "audio/wav", None);
            for s in got["segments"].as_array().into_iter().flatten() {
                if let (Some(a), Some(b), Some(text)) = (s["start"].as_f64(), s["end"].as_f64(), s["text"].as_str()) {
                    said.push(Said { from: from + a, to: from + b, text: text.to_owned() });
                }
            }
        }
        said
    }

    /// One part of a made song sung again with other words, on this computer. Everything outside it stays the sound it
    /// was, in the song and in each of its tracks.
    fn sing_again(&self, path: &str, folder: &Path, ask: &Value) -> Result<Value, String> {
        let words = ask["words"].as_str().map(str::trim).filter(|w| !w.is_empty() && w.chars().count() <= 5000).ok_or("The words are needed.")?;
        let again = ReworkAsk::of(ask)?;
        let old = sound_of(folder, &again.file)?;
        let length = old.left.len() as f64 / old.rate;
        let to = again.to.min(length);
        let from = again.from.min(to);
        let url = self.loop_at()?;
        if url.is_empty() {
            return Ok(json!({ "ok": false, "setup": true, "message": "Singing a part again happens on this computer, which is not set up for it yet." }));
        }
        self.song_step(path, "making");
        let sung = crate::apps::music::sound_loop::repaint(&url, &ReworkAsk { to, ..again.clone() }, words, from, &song_make::wav(&old)?, length);
        self.device_loop.touch();
        let new = match sung {
            Ok(w) => mobius_audio::wav::read(&w)?,
            Err(f) => return Ok(json!({ "ok": false, "setup": f.setup, "message": f.message.replace("loop server", "song maker") })),
        };
        let whole = song_make::splice(&old, &new, from, to);
        let name = again.file.rsplit('/').next().unwrap_or("Song").trim_end_matches(".wav").to_owned();
        let stem = mobius_audio::record::file_stem(&name, "Song");
        let about = json!({ "prompt": again.prompt, "words": words, "source": again.file, "from": from, "to": to, "seed": again.seed, "model": "ACE-Step 1.5" });
        let file = crate::apps::music::sound_make::save(&folder.join("Samples").join("Made"), &stem, &song_make::wav(&whole)?, &about)?;
        let rel = format!("Samples/Made/{file}");
        // Each track keeps its own sound outside the part too.
        let mut stems = self.split_song(path, folder, &rel, file.trim_end_matches(".wav"));
        for s in &stems {
            let (Some(kind), Some(made)) = (s["stem"].as_str(), s["file"].as_str()) else { continue };
            let Some(was) = ask["stems"][kind].as_str() else { continue };
            let spliced = song_make::splice(&sound_of(folder, was)?, &sound_of(folder, made)?, from, to);
            mobius_save::whole(folder.join(made), song_make::wav(&spliced)?).map_err(|e| format!("The part could not be saved: {e}"))?;
        }
        stems.retain(|s| s["file"].is_string());
        Ok(json!({ "ok": true, "file": rel, "from": from, "to": to, "stems": stems }))
    }

    /// Mobius making a song when asked: on this computer when it can, else with the service connected.
    pub(super) fn song_tool(&self, args: &Value) -> Result<String, String> {
        let given = args["song"].as_str().ok_or("song is the Music song to keep it with")?.trim_start_matches('/');
        let path = given.strip_prefix("studio/").unwrap_or(given);
        let folder = self.songs.folder_of(path)?;
        let with = if self.sings_here() {
            DEVICE.to_owned()
        } else {
            song_make::MAKERS.iter().find(|m| self.providers.key(m.gateway).is_some()).map(|m| format!("{}|{}", m.gateway, m.id)).ok_or("Nothing here makes songs yet. The person can set it up on this computer in Music, Make, Song, or add a key for OpenRouter or Google Gemini in Settings, AI services.")?
        };
        let done = self.make_song(path, &folder, &json!({ "with": with, "prompt": args["prompt"], "words": args["lyrics"], "seconds": args["seconds"], "seed": args["seed"] }))?;
        if done["ok"] != true {
            return Err(done["message"].as_str().unwrap_or("The song could not be made.").to_owned());
        }
        let mut said = done;
        if let Some(o) = said.as_object_mut() {
            o.remove("ok");
            o.remove("splits");
        }
        Ok(said.to_string())
    }
}
