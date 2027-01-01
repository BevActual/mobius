//! Calls from the window about Music.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn music_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        match (namespace, method) {
            // Music saves a song rendered in the window as WAV in the workspace's Exports folder, and shows that folder.
            ("songs", "saveExport") => Ok(match (arg(0).as_str(), arg(1).as_str(), arg(2).as_str()) {
                (Some(path), Some(name), Some(data)) => self.songs.save_sound_export(path, name, data),
                _ => Err("a song, a name and the sound are needed".to_owned()),
            }
            .unwrap_or_else(|e| json!({ "ok": false, "message": e }))),
            // Music's library of Workbench devices: the Devices folder beside the songs' folders.
            ("songs", "devices") => Ok(self.songs.devices().map_or_else(|e| json!({ "ok": false, "message": e }), |list| json!({ "ok": true, "devices": list }))),
            ("songs", "saveDevice") => Ok(match arg(0).as_str() {
                Some(text) => self.songs.save_device(text),
                None => Err("a device is needed".to_owned()),
            }
            .map_or_else(|e| json!({ "ok": false, "message": e }), |v| json!({ "ok": true, "file": v["file"], "saved": v["saved"] }))),
            ("songs", "removeDevice") => Ok(self.songs.remove_device(arg(0).as_str().unwrap_or("")).unwrap_or_else(|e| json!({ "ok": false, "message": e }))),
            ("songs", "showExports") => Ok(match self.songs.exports() {
                Ok(dir) => {
                    if let Some(d) = self.dialogs.get() {
                        d.open_path(&dir);
                    }
                    json!({ "ok": true })
                }
                Err(e) => json!({ "ok": false, "message": e }),
            }),
            // Music's Make place: takes from a sound server, saved in the song's Samples/Made (sound_make.rs).
            ("music", "makeSound") => Ok(match args.first().and_then(Value::as_str).map(|p| self.songs.folder_of(p)) {
                Some(Ok(folder)) => match crate::apps::music::sound_make::Ask::of(args.get(1).unwrap_or(&Value::Null)) {
                    Ok(ask) => {
                        let preference = lock(&self.preferences).get()["soundUrl"].as_str().unwrap_or("").to_owned();
                        let _at_work = self.device_sound.at_work();
                        match crate::sound::sound_local::address(&self.device_sound, &preference) {
                            Ok(url) => {
                                let done = crate::apps::music::sound_make::make(&url, &folder, &ask);
                                self.device_sound.touch();
                                done
                            }
                            Err(e) => failed(e),
                        }
                    }
                    Err(e) => failed(e),
                },
                Some(Err(e)) => failed(e),
                None => failed("a song is needed"),
            }),
            // Music's Make place, loops: takes from a loop server in the song's time, saved beside sounds (sound_loop.rs).
            ("music", "makeLoop") => Ok(match args.first().and_then(Value::as_str).map(|p| self.songs.folder_of(p)) {
                Some(Ok(folder)) => match crate::apps::music::sound_loop::LoopAsk::of(args.get(1).unwrap_or(&Value::Null)) {
                    Ok(ask) => {
                        let preference = lock(&self.preferences).get()["loopUrl"].as_str().unwrap_or("").to_owned();
                        let _at_work = self.device_loop.at_work();
                        match crate::sound::sound_local::loop_address(&self.device_loop, &preference) {
                            Ok(url) => {
                                let done = crate::apps::music::sound_loop::make(&url, &folder, &ask);
                                self.device_loop.touch();
                                done
                            }
                            Err(e) => failed(e),
                        }
                    }
                    Err(e) => failed(e),
                },
                Some(Err(e)) => failed(e),
                None => failed("a song is needed"),
            }),
            // Make, on a clip: a stretch of its sound made again, or carried on past its end (sound_loop.rs `rework`).
            ("music", "reworkClip") => Ok(match args.first().and_then(Value::as_str).map(|p| self.songs.folder_of(p)) {
                Some(Ok(folder)) => match crate::apps::music::sound_loop::ReworkAsk::of(args.get(1).unwrap_or(&Value::Null)) {
                    Ok(ask) => {
                        let preference = lock(&self.preferences).get()["loopUrl"].as_str().unwrap_or("").to_owned();
                        let _at_work = self.device_loop.at_work();
                        match crate::sound::sound_local::loop_address(&self.device_loop, &preference) {
                            Ok(url) => {
                                let done = crate::apps::music::sound_loop::rework(&url, &folder, &ask);
                                self.device_loop.touch();
                                done
                            }
                            Err(e) => failed(e),
                        }
                    }
                    Err(e) => failed(e),
                },
                Some(Err(e)) => failed(e),
                None => failed("a song is needed"),
            }),
            // Make, a whole song with singing, and one part of it sung again with other words (bridge/songs.rs).
            ("music", "songMakers" | "makeSong" | "singAgain") => Ok(self.songs_call(method, args)),
            // Separate Stems to New Audio Tracks (Live 12 manual, ch. 22): a clip's stretch of its file, split (stems.rs).
            ("music", "separateStems") => Ok(match args.first().and_then(Value::as_str).map(|p| self.songs.folder_of(p)) {
                Some(Ok(folder)) => match crate::apps::music::stems::Ask::of(args.get(1).unwrap_or(&Value::Null)) {
                    Ok(ask) => crate::apps::music::stems::separate(&self.device_stems, &folder, &ask),
                    Err(e) => failed(e),
                },
                Some(Err(e)) => failed(e),
                None => failed("a song is needed"),
            }),
            // Change Voice (docs/design/voice-designer.md): a clip's take sung in another voice (change_voice.rs).
            ("music", "changeVoice") => Ok(match args.first().and_then(Value::as_str).map(|p| self.songs.folder_of(p)) {
                Some(Ok(folder)) => match crate::apps::music::change_voice::Ask::of(args.get(1).unwrap_or(&Value::Null)) {
                    Ok(ask) => crate::apps::music::change_voice::change(&self.device_singer, &folder, &ask),
                    Err(e) => failed(e),
                },
                Some(Err(e)) => failed(e),
                None => failed("a song is needed"),
            }),
            // Sing (docs/design/voice-designer.md): a MIDI clip's notes sung to a line of lyrics (sing.rs).
            ("music", "sing") => Ok(match args.first().and_then(Value::as_str).map(|p| self.songs.folder_of(p)) {
                Some(Ok(folder)) => match crate::apps::music::sing::Ask::of(args.get(1).unwrap_or(&Value::Null)) {
                    Ok(ask) => crate::apps::music::sing::sing(&self.device_sing, &folder, &ask, |voice, line| self.device_voice.say(line, &voice.name, &voice.tune)),
                    Err(e) => failed(e),
                },
                Some(Err(e)) => failed(e),
                None => failed("a song is needed"),
            }),
            ("music", _) => Ok(self.music.call(method, args, &self.songs)),
            ("songs", _) => Ok(self.notes_call(&self.songs, "mobius:songs-changed", method, args)),
            _ => not_listed(namespace, method),
        }
    }
}
