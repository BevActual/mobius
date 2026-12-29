//! Pictures, film, sound and type.
use super::*;

impl Bridge {
    /// A Video clip for the window's player (the shell serves it at its `media` address).
    /// The part of it the player asked for (`Range`), where that part starts, the file's length and its media type.
    pub fn media_part(&self, project: &str, clip: &str, range: Option<&str>) -> Result<(Vec<u8>, u64, u64, &'static str), String> {
        let file = self.media_file(project, clip)?;
        let (bytes, start, len) = match range {
            Some(r) => mobius_workspace::video::read_range(&file, Some(r))?,
            None => mobius_workspace::video::read_whole(&file)?,
        };
        let kind = if project == "@media" { crate::apps::media::media_lib::media_kind(clip).map(|(t, _)| t) } else { mobius_workspace::video::media_type(clip) };
        Ok((bytes, start, len, kind.unwrap_or("application/octet-stream")))
    }

    /// The file behind a `media` address: a Video project's clip, a clip on a slide, or a file in Media's folders.
    pub(super) fn media_file(&self, project: &str, clip: &str) -> Result<PathBuf, String> {
        // `@slides/<deck>\n<link>`: a clip on a slide, from the deck's own files.
        Ok(match (project, clip.split_once('\n')) {
            ("@slides", Some((deck, link))) => {
                if mobius_workspace::video::media_type(link).is_none() {
                    return Err("that is not a clip".into());
                }
                self.slides.asset_file(deck, link).ok_or_else(|| "that clip is not there".to_owned())?
            }
            // `@scene/<scene>\n<clip>`: a finished shot of a 3D scene, from the scene's files.
            ("@scene", Some((path, shot))) => self.scene_clip(path, shot)?,
            // `@recorder/<recording>\n<file>`: what was recorded, from the recording's own folder.
            ("@recorder", Some((name, file))) => self.recordings.films().clip_path(name, file)?,
            // `@media` + a library key: a file in one of the folders the person added to Media.
            ("@media", _) => self.media.file(clip)?,
            _ => self.video.clip_path(project, clip)?,
        })
    }

    /// Type: a font file exported beside a typeface (`<family> files/<file>`), for the shell to install. Only a .ttf
    /// or .otf that is there.
    pub fn type_font_file(&self, path: &str, file: &str) -> Option<PathBuf> {
        let lower = file.to_ascii_lowercase();
        if !(lower.ends_with(".ttf") || lower.ends_with(".otf")) || file.contains(['/', '\\']) {
            return None;
        }
        let stem = path.rsplit('/').next().unwrap_or(path).trim_end_matches(".json");
        let reference = format!("{stem} files/{file}").replace('%', "%25").replace(' ', "%20");
        self.typefaces.asset_file(path, &reference)
    }

    /// Media: the library (folders, podcasts, places, playlists), what is in the folders, and podcast episodes.
    pub(super) fn media_call(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let m = &self.media;
        let need = || "which file?".to_owned();
        let result = match method {
            "library" => Ok(m.library()),
            "setLibrary" => text(0).ok_or_else(|| "the library is needed".to_owned()).and_then(|t| m.set_library(t)),
            // A folder is only ever added from the person's own pick (the end-to-end tests name theirs instead).
            "addFolder" => {
                let named = std::env::var_os("MOBIUS_TEST_MEDIA_FOLDER").map(PathBuf::from);
                match named.or_else(|| self.dialogs.get().and_then(|d| d.pick_folder())) {
                    Some(path) => m.add_folder(&path),
                    None => Ok(json!({ "ok": false, "cancelled": true })),
                }
            }
            "removeFolder" => args.first().and_then(Value::as_u64).ok_or_else(|| "which folder?".to_owned()).and_then(|i| m.remove_folder(i as usize)),
            "scan" => Ok(m.scan()),
            "cover" => text(0).ok_or_else(need).and_then(|k| m.cover(k)),
            "subtitles" => text(0).ok_or_else(need).and_then(|k| m.subtitles(k)),
            "chapters" => text(0).ok_or_else(need).and_then(|k| m.chapters(k)),
            "fetchFeed" => text(0).ok_or_else(|| "a feed address is needed".to_owned()).and_then(crate::apps::media::media_lib::MediaLib::fetch_feed),
            "download" => match (text(0), text(1), text(2)) {
                (Some(url), Some(show), Some(name)) => m.download(url, show, name),
                _ => Err("an episode, its show and a name are needed".to_owned()),
            },
            _ => Err(format!("media has no {method}")),
        };
        result.unwrap_or_else(|message| json!({ "ok": false, "message": message }))
    }

    /// The Video app: projects of clips in `video/`, and each project's cut.
    pub(super) fn video_call(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let result = match (method, text(0)) {
            // Make a shot: asked for here, made by the service over a minute or more, then with the project's footage.
            ("makeShot", Some(project)) => {
                let ask = &args.get(1).cloned().unwrap_or(Value::Null);
                let field = |k: &str| ask[k].as_str().filter(|t| !t.is_empty()).map(str::to_owned);
                let ask = crate::making::shots::Ask {
                    words: field("words").unwrap_or_default(),
                    seconds: ask["seconds"].as_u64().and_then(|s| u32::try_from(s).ok()).unwrap_or(0),
                    shape: field("shape").unwrap_or_else(|| "16:9".to_owned()),
                    sound: ask["sound"].as_bool().unwrap_or(true),
                    first: field("first"),
                    last: field("last"),
                };
                self.make_shot(project, &ask, "person").map(|take| json!({ "ok": true, "take": take }))
            }
            ("takes", Some(project)) => self.shot_takes(project),
            ("keepTake" | "forgetTake", Some(project)) => match text(1) {
                Some(id) => (if method == "keepTake" { crate::making::shots::keep(&self.video, project, id) } else { crate::making::shots::forget(&self.video, project, id) }).map(|()| {
                    (self.emit)("mobius:shots-changed", json!({ "project": project }));
                    (self.emit)("mobius:video-changed", json!({ "project": project, "by": "person" }));
                    json!({ "ok": true })
                }),
                None => Err("which shot?".to_owned()),
            },
            // A whole film from one ask (film_plan.rs): what is planned, and the sounds made for it.
            ("plan", Some(project)) => crate::apps::video::film_plan::read(&self.video, project).map(|plan| json!({ "ok": true, "plan": plan })),
            ("savePlan", Some(project)) => crate::apps::video::film_plan::save(&self.video, project, args.get(1).unwrap_or(&Value::Null)).map(|()| {
                (self.emit)("mobius:film-plan", json!({ "project": project }));
                json!({ "ok": true })
            }),
            ("makeSound", Some(project)) => self.film_sound(project, args.get(1).unwrap_or(&Value::Null)),
            ("bringSong", Some(project)) => self.bring_song(project, text(1).unwrap_or(""), text(2).unwrap_or("")),
            _ => return self.film_call(&self.video, "mobius:video-changed", method, args),
        };
        result.unwrap_or_else(|message| json!({ "ok": false, "message": message }))
    }

    /// A sound for a film, made on this computer from words and put with the project's footage.
    fn film_sound(&self, project: &str, ask: &Value) -> Result<Value, String> {
        let folder = self.video.project(project)?;
        let ask = crate::apps::music::sound_make::Ask::of(ask)?;
        let preference = lock(&self.preferences).get()["soundUrl"].as_str().unwrap_or("").to_owned();
        let url = crate::sound::sound_local::address(&self.device_sound, &preference)?;
        let done = crate::apps::music::sound_make::make(&url, &folder, &ask);
        self.device_sound.touch();
        let file = done["files"][0].as_str().ok_or_else(|| done["message"].as_str().unwrap_or("The sound could not be made.").to_owned())?;
        // Sounds are made into Samples/Made, as in a song. A film's stands with its footage.
        let made = folder.join(file);
        let bytes = std::fs::read(&made).map_err(|e| e.to_string())?;
        let clip = self.video.keep_clip(project, made.file_name().and_then(|n| n.to_str()).unwrap_or("Sound.wav"), &bytes)?;
        let _ = std::fs::remove_file(&made);
        let _ = std::fs::remove_file(made.with_extension("wav.json"));
        let _ = std::fs::remove_dir(folder.join("Samples").join("Made"));
        let _ = std::fs::remove_dir(folder.join("Samples"));
        (self.emit)("mobius:video-changed", json!({ "project": project, "by": "person" }));
        Ok(json!({ "ok": true, "clip": clip }))
    }

    /// A sound of a Music song (a WAV in its Samples), copied to a film's footage.
    fn bring_song(&self, project: &str, song: &str, file: &str) -> Result<Value, String> {
        let folder = self.songs.folder_of(song)?.join("Samples");
        let from = self.songs.folder_of(song)?.join(file);
        let (folder, from) = (folder.canonicalize().map_err(|e| e.to_string())?, from.canonicalize().map_err(|_| "That song has no such sound.".to_owned())?);
        if !from.starts_with(&folder) || from.extension().is_none_or(|e| e != "wav") {
            return Err("That is not one of the song's sounds.".into());
        }
        let bytes = std::fs::read(&from).map_err(|e| e.to_string())?;
        let clip = self.video.keep_clip(project, from.file_name().and_then(|n| n.to_str()).unwrap_or("Song.wav"), &bytes)?;
        (self.emit)("mobius:video-changed", json!({ "project": project, "by": "person" }));
        Ok(json!({ "ok": true, "clip": clip }))
    }

    /// A 3D scene's finished shots.
    pub(super) fn scene_shots(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let result = match (method, text(0), text(1)) {
            ("finish", Some(path), Some(model)) => {
                let ask = args.get(2).cloned().unwrap_or(Value::Null);
                let field = |k: &str| ask[k].as_str().unwrap_or("").to_owned();
                let film = crate::making::shots::Film { words: field("words"), film: field("film"), seconds: ask["seconds"].as_f64().unwrap_or(0.0), pictures: ask["pictures"].as_array().into_iter().flatten().filter_map(|p| p.as_str().map(str::to_owned)).collect() };
                self.finish_shot(path, model, &film, &json!({ "scene": path, "camera": field("camera") })).map(|take| json!({ "ok": true, "take": take }))
            }
            ("makeModel", Some(path), _) => crate::apps::three_d::model_make::Ask::read(args.get(1).unwrap_or(&Value::Null)).and_then(|ask| self.make_model(path, &ask)).map(|take| json!({ "ok": true, "take": take })),
            ("modelFile", Some(path), Some(file)) => self.model_file(path, file),
            ("takes", Some(path), _) => self.scene_takes(path),
            ("forgetTake", Some(path), Some(id)) => self.forget_scene_take(path, id),
            ("takeTo", Some(path), Some(id)) => text(2).ok_or_else(|| "which project?".to_owned()).and_then(|project| self.scene_take_to(path, id, project)),
            _ => Err("a scene is needed".to_owned()),
        };
        result.unwrap_or_else(|message| json!({ "ok": false, "message": message }))
    }

    /// Recorder (docs/design/recorder.md): what was recorded, in `recordings/`. A recording's film is kept as a Video
    /// project is, so what is not Recorder's own goes to the same calls.
    pub(super) fn recordings_call(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let r = &self.recordings;
        let need = || "which recording?".to_owned();
        let result = match method {
            "list" => r.list(),
            "begin" => match (text(0), text(1)) {
                (Some(name), Some(kind)) => r.begin(name, kind),
                _ => Err("a name and what is recorded are needed".to_owned()),
            },
            "append" => match (text(0), text(1), args.get(2).and_then(Value::as_u64), text(3)) {
                (Some(name), Some(track), Some(at), Some(piece)) => r.append(name, track, at, piece),
                _ => Err("a recording, a track and a piece of it are needed".to_owned()),
            },
            "end" => text(0).ok_or_else(need).and_then(|n| r.end(n)),
            "changeAbout" => match (text(0), args.get(1)) {
                (Some(name), Some(change)) => r.change_about(name, change),
                _ => Err(need()),
            },
            "savePicture" => match (text(0), text(1), text(2)) {
                (Some(name), Some(file), Some(data)) => r.save_picture(name, file, data),
                _ => Err("a recording and a picture are needed".to_owned()),
            },
            "picture" => match (text(0), text(1)) {
                (Some(name), Some(file)) => r.picture(name, file),
                _ => Err(need()),
            },
            "rename" => match (text(0), text(1)) {
                (Some(name), Some(to)) => r.rename(name, to),
                _ => Err("a recording and a name are needed".to_owned()),
            },
            "toVideo" => text(0).ok_or_else(need).and_then(|n| r.to_video(n, &self.video)).inspect(|made| {
                (self.emit)("mobius:video-changed", json!({ "project": made["project"], "by": "person" }));
            }),
            "wholeFilm" => text(0).ok_or_else(|| "which film?".to_owned()).and_then(|film| r.whole_film(film)),
            "readCut" | "saveCut" | "saveExport" | "showExports" | "showFolder" | "peaks" | "spoken" | "writeDown" | "doneListening" => return self.film_call(r.films(), "mobius:recordings-changed", method, args),
            _ => Err(format!("Recorder has no {method}")),
        };
        match result {
            Ok(value) => {
                if matches!(method, "begin" | "end" | "changeAbout" | "savePicture" | "rename") {
                    (self.emit)("mobius:recordings-changed", json!({ "name": value["name"], "by": "person" }));
                }
                value
            }
            Err(message) => json!({ "ok": false, "message": message }),
        }
    }

    /// Projects of clips and each one's cut, for Video and for Recorder.
    fn film_call(&self, v: &mobius_workspace::video::Video, changed: &str, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let need = || "a project is needed".to_owned();
        let result = match method {
            "projects" => v.projects(),
            "createProject" => text(0).ok_or_else(|| "a name is needed".to_owned()).and_then(|n| v.create_project(n)),
            "readCut" => text(0).ok_or_else(need).and_then(|p| v.read_cut(p)),
            "saveCut" => match (text(0), text(1), args.get(2).unwrap_or(&Value::Null)) {
                (Some(p), Some(t), base @ (Value::Null | Value::Number(_))) => v.save_cut(p, t, base.as_u64()),
                _ => Err("that cut cannot be saved".to_owned()),
            },
            "readWords" => text(0).ok_or_else(need).and_then(|p| v.read_words(p)),
            "saveWords" => match (text(0), text(1)) {
                (Some(p), Some(t)) => v.save_words(p, t),
                _ => Err("a project and its words are needed".to_owned()),
            },
            "addClip" => match (text(0), text(1), text(2)) {
                (Some(p), Some(n), Some(d)) => v.add_clip(p, n, d),
                _ => Err("a project, a name and a clip are needed".to_owned()),
            },
            "showFolder" => text(0).ok_or_else(need).and_then(|p| v.folder(p)).map(|dir| {
                if let Some(d) = self.dialogs.get() {
                    d.open_path(&dir);
                }
                json!({ "ok": true })
            }),
            "saveExport" => match (text(0), text(1), text(2)) {
                (Some(p), Some(n), Some(d)) => v.save_export(p, n, d),
                _ => Err("a project, a name and a film are needed".to_owned()),
            },
            "peaks" => match (text(0), text(1)) {
                (Some(p), Some(c)) => v.clip_path(p, c).and_then(|file| video_peaks(&file, c)),
                _ => Err("a project and a clip are needed".to_owned()),
            },
            // Captions from what is said: where someone speaks in a clip, then each stretch written down by the listener
            // chosen in Settings.
            "spoken" | "writeDown" => match (text(0), text(1), args.get(2).and_then(Value::as_f64), args.get(3).and_then(Value::as_f64)) {
                (Some(p), Some(c), Some(from), Some(to)) => v.clip_path(p, c).and_then(|file| {
                    if method == "spoken" {
                        return Ok(json!({ "ok": true, "stretches": self.clip_sound.stretches(&file, c, from, to, args.get(4).and_then(Value::as_bool) == Some(true))? }));
                    }
                    Ok(self.listen(&self.clip_sound.wav(&file, c, from, to)?, "audio/wav", None))
                }),
                _ => Err("a project, a clip and a part of it are needed".to_owned()),
            },
            "doneListening" => {
                self.clip_sound.forget();
                Ok(json!({ "ok": true }))
            }
            "showExports" => text(0).ok_or_else(need).and_then(|p| v.exports(p)).map(|dir| {
                if let Some(d) = self.dialogs.get() {
                    d.open_path(&dir);
                }
                json!({ "ok": true })
            }),
            _ => return json!({ "ok": false, "message": "unknown" }),
        };
        match result {
            Ok(value) => {
                if matches!(method, "createProject" | "saveCut" | "addClip") {
                    (self.emit)(changed, json!({ "project": value.get("project").or_else(|| value.get("name")), "by": "person" }));
                }
                value
            }
            Err(message) => json!({ "ok": false, "conflict": message == "changed elsewhere", "message": message }),
        }
    }

    /// The Paint app (docs/design/paint.md): pictures made of layers, kept as OpenRaster files in `canvas/`.
    pub(super) fn paint_call(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let p = &self.paint;
        let result = match method {
            "list" => p.list(),
            "freshName" => Ok(json!({ "ok": true, "name": p.fresh_name(text(0).unwrap_or("")) })),
            "read" => text(0).ok_or_else(|| "a picture is needed".to_owned()).and_then(|n| p.read(n)),
            "thumbnail" => text(0).ok_or_else(|| "a picture is needed".to_owned()).and_then(|n| p.thumbnail(n)),
            "save" => match (text(0), args.get(1), args.get(2).unwrap_or(&Value::Null)) {
                (Some(n), Some(doc), base @ (Value::Null | Value::Number(_))) => p.save(n, doc, base.as_u64()),
                _ => Err("that picture cannot be saved".to_owned()),
            },
            // A sound to draw to, as it is heard: one just picked, sent whole, or one kept in a picture, given back too.
            "hear" => match (text(0), text(1)) {
                (Some(file), Some(data)) if data.len() <= 70 * 1024 * 1024 => {
                    use base64::Engine;
                    base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| "That sound could not be read.".to_owned()).and_then(|bytes| paint_sound(&bytes, file))
                }
                (Some(_), Some(_)) => Err("A sound can be up to 50 MB.".to_owned()),
                _ => Err("a sound is needed".to_owned()),
            },
            "sound" => match (text(0), text(1)) {
                (Some(n), Some(id)) => p.sound(n, id).and_then(|(bytes, file)| {
                    use base64::Engine;
                    // `true` third: its bytes alone, for playing it in Video.
                    let mut heard = if args.get(2) == Some(&json!(true)) { json!({ "ok": true }) } else { paint_sound(&bytes, &file)? };
                    heard["data"] = json!(base64::engine::general_purpose::STANDARD.encode(&bytes));
                    Ok(heard)
                }),
                _ => Err("a picture and a sound are needed".to_owned()),
            },
            // What is said in a voice under a picture's animation, as Video hears its clips: where someone speaks, then
            // each stretch written down by the listener chosen in Settings.
            "spoken" | "writeDown" => match (text(0), text(1), args.get(2).and_then(Value::as_f64), args.get(3).and_then(Value::as_f64)) {
                (Some(n), Some(id), Some(from), Some(to)) => {
                    let key = std::path::Path::new("paint:").join(n).join(id);
                    let held = if self.clip_sound.holds(&key) { Ok(()) } else { p.sound(n, id).and_then(|(bytes, file)| self.clip_sound.hold(&key, &file, &bytes)) };
                    held.and_then(|()| {
                        if method == "spoken" {
                            return Ok(json!({ "ok": true, "stretches": self.clip_sound.stretches(&key, n, from, to, true)? }));
                        }
                        Ok(self.listen(&self.clip_sound.wav(&key, n, from, to)?, "audio/wav", None))
                    })
                }
                _ => Err("a picture, a sound and a part of it are needed".to_owned()),
            },
            "doneListening" => {
                self.clip_sound.forget();
                Ok(json!({ "ok": true }))
            }
            "rename" => match (text(0), text(1)) {
                (Some(n), Some(to)) => p.rename(n, to),
                _ => Err("a picture and a name are needed".to_owned()),
            },
            "delete" => text(0).ok_or_else(|| "a picture is needed".to_owned()).and_then(|n| p.delete(n)),
            "recover" => text(0).ok_or_else(|| "a picture is needed".to_owned()).and_then(|n| p.recover(n)),
            // Export: the picture flattened, kept in Photo's "Paint" album, where it can be edited and shared further.
            "export" => match (text(0), text(1)) {
                (Some(file), Some(data)) => {
                    // The album was called Canvas when the app was: one kept from then is still the one used.
                    let albums = self.photos.albums().unwrap_or(Value::Null);
                    let has = |name: &str| albums.as_array().is_some_and(|a| a.iter().any(|x| x["name"] == name));
                    let album = if has("Canvas") { "Canvas" } else { "Paint" };
                    (if has(album) { Ok(Value::Null) } else { self.photos.create_album(album) }).and_then(|_| self.photos.add(album, file, data)).inspect(|v| {
                        (self.emit)("mobius:photos-changed", json!({ "path": v.get("path"), "by": "person" }));
                    })
                }
                _ => Err("a name and a picture are needed".to_owned()),
            },
            // A PSD with the layers, made in the window: into the workspace's Exports, as Docs' Word copies go.
            // The picture flattened as PNG, JPEG or WebP, made in the window: into the workspace's Exports.
            "exportImage" => match (text(0), text(1), text(2)) {
                (Some(name), Some(ext @ ("png" | "jpg" | "webp")), Some(data)) if data.len() <= 200 * 1024 * 1024 => {
                    use base64::Engine;
                    base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| "That picture could not be made.".to_owned())
                        .and_then(|bytes| save_export(&self.data_dir.join("workspace"), name, ext, &bytes)).map(|path| json!({ "path": path }))
                }
                (Some(_), Some("png" | "jpg" | "webp"), Some(_)) => Err("That picture is too big to export.".to_owned()),
                _ => Err("a name, a kind of picture (png, jpg or webp) and the picture are needed".to_owned()),
            },
            "exportPsd" => match (text(0), text(1)) {
                (Some(name), Some(data)) if data.len() <= 400 * 1024 * 1024 => {
                    use base64::Engine;
                    base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| "That PSD could not be made.".to_owned())
                        .and_then(|bytes| save_export(&self.data_dir.join("workspace"), name, "psd", &bytes)).map(|path| json!({ "path": path }))
                }
                (Some(_), Some(_)) => Err("That picture is too big to save as a PSD.".to_owned()),
                _ => Err("a name and a picture are needed".to_owned()),
            },
            // Edit in Paint: the picture flattened, kept beside the photo it came from (over the one saved before).
            "saveBack" => match (text(0), text(2)) {
                (Some(source), Some(data)) => self.photos.save_paint_edit(source, text(1), data).inspect(|v| {
                    (self.emit)("mobius:photos-changed", json!({ "path": v.get("path"), "by": "person" }));
                }),
                _ => Err("a photo and a picture are needed".to_owned()),
            },
            _ => return json!({ "ok": false, "message": "unknown" }),
        };
        match result {
            Ok(value) => value,
            Err(message) => json!({ "ok": false, "conflict": message == "changed elsewhere", "message": message }),
        }
    }

    /// The Photo app: albums of pictures in `photos/`, each photo's edits beside it, and exports.
    pub(super) fn photos_call(&self, method: &str, args: &[Value]) -> Value {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let p = &self.photos;
        let result = match method {
            "albums" => p.albums(),
            "createAlbum" => text(0).ok_or_else(|| "a name is needed".to_owned()).and_then(|n| p.create_album(n)),
            // A thumbnail asks for `small`: a raw file then shows its embedded JPEG, which is quick.
            "read" => text(0).ok_or_else(|| "a photo is needed".to_owned()).and_then(|f| p.read_as(f, args.get(1).and_then(Value::as_bool).unwrap_or(false))),
            "saveEdits" => match (text(0), text(1), args.get(2).unwrap_or(&Value::Null)) {
                (Some(f), Some(t), base @ (Value::Null | Value::Number(_))) => p.save_edits(f, t, base.as_u64()),
                _ => Err("those edits cannot be saved".to_owned()),
            },
            "add" => match (text(0), text(1), text(2)) {
                (Some(album), Some(name), Some(data)) => p.add(album, name, data),
                _ => Err("an album, a name and a picture are needed".to_owned()),
            },
            // Generative fill: the picture as shown, the part to change, and what goes there, sent to the image model
            // chosen in Settings, AI model, Pictures. Photo keeps the answer as a picture placed over the photo.
            "fill" => match (text(0), text(1), text(2), text(3).unwrap_or("")) {
                (Some(picture), Some(mask), Some(marked), prompt) if prompt.len() <= 4000 => self
                    .image_model()
                    .and_then(|to| crate::making::images::fill(&to, picture, mask, marked, prompt))
                    .map(|data| json!({ "ok": true, "data": data })),
                _ => Err("a picture, the part to fill and a short description are needed".to_owned()),
            },
            // Make pictures: one picture from words, and from the pictures given with them, with the image model chosen. It is
            // kept in the album Made by Mobius as soon as it is made; the window asks once for each picture it wants.
            "make" => match (text(0).map(str::trim), text(1).unwrap_or("square"), args.get(2).and_then(Value::as_array)) {
                (Some(prompt), shape, references) if !prompt.is_empty() && prompt.len() <= 4000 => {
                    let references: Vec<String> = references.into_iter().flatten().filter_map(Value::as_str).map(str::to_owned).collect();
                    if references.iter().any(|r| !r.starts_with("data:image/")) {
                        Err("a picture to work from could not be read".to_owned())
                    } else {
                        self.make_picture(prompt, None, shape, "Made by Mobius", &references, "person").map(|(path, cost)| json!({ "ok": true, "path": path, "cost": cost }))
                    }
                }
                _ => Err("say what the picture shows, in up to 4000 characters".to_owned()),
            },
            "addLayer" => match (text(0), text(1), text(2)) {
                (Some(album), Some(name), Some(data)) => p.add_layer(album, name, data),
                _ => Err("an album, a name and a picture are needed".to_owned()),
            },
            "deleteLayer" => text(0).ok_or_else(|| "a layer is needed".to_owned()).and_then(|f| p.delete_layer(f)),
            // People: faces found on this computer by the built-in face model; the picture never leaves it.
            "faces" => match (text(0), args.get(1).and_then(Value::as_u64), args.get(2).and_then(Value::as_u64)) {
                (Some(data), Some(w), Some(h)) => mobius_workspace::photos::base64_decode(data)
                    .and_then(|rgb| crate::apps::photo::faces::find(&rgb, w as usize, h as usize))
                    .map(|faces| json!({ "ok": true, "faces": faces.iter().map(|f| json!({ "x": f.x, "y": f.y, "w": f.w, "h": f.h, "score": f.score })).collect::<Vec<_>>() })),
                _ => Err("a picture and its size are needed".to_owned()),
            },
            // Select subject: the main subject of a picture, found on this computer by the built-in model.
            "subject" => match (text(0), args.get(1).and_then(Value::as_u64), args.get(2).and_then(Value::as_u64)) {
                (Some(data), Some(w), Some(h)) => mobius_workspace::photos::base64_decode(data)
                    .and_then(|rgb| crate::apps::photo::subject::find(&rgb, w as usize, h as usize))
                    .map(|mask| json!({ "ok": true, "mask": mobius_workspace::photos::base64_encode(&mask) })),
                _ => Err("a picture and its size are needed".to_owned()),
            },
            "presets" => p.presets().map(|list| json!({ "ok": true, "presets": list })),
            "smartAlbums" => p.smart_albums(),
            "saveSmartAlbums" => text(0).ok_or_else(|| "the smart albums are needed".to_owned()).and_then(|t| p.save_smart_albums(t)),
            "savePreset" => text(0).ok_or_else(|| "a filter is needed".to_owned()).and_then(|t| p.save_preset(t)),
            "removePreset" => text(0).ok_or_else(|| "a filter is needed".to_owned()).and_then(|f| p.remove_preset(f)),
            "export" => match (text(0), text(1)) {
                (Some(f), Some(data)) => p.export(f, data, text(2)),
                _ => Err("a photo and a picture are needed".to_owned()),
            },
            // The folder on this computer exports can go to. It is only ever the person's own pick, kept here, so nothing
            // the window sends can name another (the end-to-end tests name theirs instead).
            "exportFolder" => Ok(json!({ "folder": self.photo_folder() })),
            "chooseExportFolder" => {
                let named = std::env::var_os("MOBIUS_TEST_PHOTO_FOLDER").filter(|_| std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1")).map(PathBuf::from);
                match named.or_else(|| self.dialogs.get().and_then(|d| d.pick_folder())) {
                    Some(folder) => mobius_save::whole(self.photo_folder_file(), json!({ "folder": folder }).to_string()).map_err(|e| e.to_string()).map(|()| json!({ "folder": folder })),
                    None => Ok(json!({ "folder": null })),
                }
            }
            "exportToFolder" => match (text(0), text(1), self.photo_folder()) {
                (Some(_), Some(_), Some(folder)) if !folder.is_dir() => Err(format!("The folder {} is not there any more. Choose another in Export.", folder.display())),
                (Some(f), Some(data), Some(folder)) => p.export_to(f, data, text(2), &folder).map(|name| json!({ "file": name })),
                (Some(_), Some(_), None) => Err("Choose a folder in Export first.".to_owned()),
                _ => Err("a photo and a picture are needed".to_owned()),
            },
            // A photo made to go on an email: Mail takes it from Exports (`attachMade`), which leaves nothing behind.
            "exportToSend" => match (text(0), text(1)) {
                (Some(f), Some(data)) => {
                    let dir = self.data_dir.join("workspace").join("Exports");
                    std::fs::create_dir_all(&dir).map_err(|e| e.to_string()).and_then(|()| p.export_to(f, data, text(2), &dir)).map(|name| json!({ "file": format!("Exports/{name}") }))
                }
                _ => Err("a photo and a picture are needed".to_owned()),
            },
            // Photo app: managing the library (Photo thread).
            "rename" => match (text(0), text(1)) {
                (Some(f), Some(name)) => p.rename(f, name),
                _ => Err("a photo and a name are needed".to_owned()),
            },
            "move" => match (text(0), text(1)) {
                (Some(f), Some(album)) => p.move_to(f, album),
                _ => Err("a photo and an album are needed".to_owned()),
            },
            "delete" => text(0).ok_or_else(|| "a photo is needed".to_owned()).and_then(|f| p.delete(f)),
            "duplicate" => text(0).ok_or_else(|| "a photo is needed".to_owned()).and_then(|f| p.duplicate(f)),
            "deleted" => p.deleted(),
            "readDeleted" => text(0).ok_or_else(|| "a photo is needed".to_owned()).and_then(|f| p.read_deleted(f)),
            "recover" => text(0).ok_or_else(|| "a photo is needed".to_owned()).and_then(|f| p.recover(f)),
            "emptyDeleted" => p.empty_deleted(),
            "renameAlbum" => match (text(0), text(1)) {
                (Some(a), Some(name)) => p.rename_album(a, name),
                _ => Err("an album and a name are needed".to_owned()),
            },
            "deleteAlbum" => text(0).ok_or_else(|| "an album is needed".to_owned()).and_then(|a| p.delete_album(a)),
            _ => return json!({ "ok": false, "message": "unknown" }),
        };
        match result {
            Ok(value) => {
                if matches!(method, "createAlbum" | "saveEdits" | "add" | "export" | "rename" | "move" | "delete" | "duplicate" | "recover" | "emptyDeleted" | "renameAlbum" | "deleteAlbum") {
                    (self.emit)("mobius:photos-changed", json!({ "path": value.get("path"), "by": "person" }));
                }
                value
            }
            Err(message) => json!({ "ok": false, "conflict": message == "changed elsewhere", "message": message }),
        }
    }
}

impl Bridge {
    fn photo_folder_file(&self) -> PathBuf {
        self.data_dir.join("photo-export.json")
    }

    /// The folder on this computer the person last chose for exported photos.
    fn photo_folder(&self) -> Option<PathBuf> {
        let kept: Value = serde_json::from_slice(&std::fs::read(self.photo_folder_file()).ok()?).ok()?;
        kept["folder"].as_str().map(PathBuf::from)
    }
}

/// How many heights a second a sound under Paint's timeline is drawn with: more than any animation has frames.
const SOUND_HEIGHTS: f64 = 60.0;
/// How much of a sound is listened to for its beat, in seconds.
const SOUND_HEARD: f64 = 600.0;

/// A sound as Paint's timeline draws it: how long it is, its loudness as heights 0 to 100 ([`SOUND_HEIGHTS`] a second),
/// and where its beats fall, the first of each bar apart; none for a voice, or music without a steady one.
fn paint_sound(bytes: &[u8], file: &str) -> Result<Value, String> {
    use mobius_audio::hear::{decode, frames, rhythm, slice, voice};
    let sound = decode::read(bytes, file)?.sound;
    let seconds = sound.left.len() as f64 / sound.rate;
    if seconds <= 0.0 {
        return Err("There is no sound in that file.".to_owned());
    }
    let (_, points) = mobius_audio::sample::peaks(&sound, ((sound.rate / SOUND_HEIGHTS) as usize).max(1));
    let heights: Vec<f32> = points.iter().map(|[lo, hi]| lo.abs().max(hi.abs())).collect();
    let most = heights.iter().copied().fold(0.0_f32, f32::max).max(1e-6);
    let heights: Vec<u32> = heights.iter().map(|h| (h / most * 100.0).round() as u32).collect();
    let heard = frames::read(&frames::mono(&slice(&sound, 0.0, SOUND_HEARD.min(seconds))));
    let rhythm = rhythm::find(&heard);
    let kind = voice::kind(&heard, rhythm.confidence);
    let steady = rhythm.bpm.is_some() && kind != "speech" && (kind == "music" || rhythm.confidence >= 0.35);
    let beats: &[f64] = if steady { &rhythm.beats } else { &[] };
    let first = rhythm.first_downbeat.and_then(|d| beats.iter().position(|b| (b - d).abs() < 0.03)).unwrap_or(0);
    let bar = usize::from(rhythm.beats_per_bar.max(1));
    let bars: Vec<f64> = beats.iter().enumerate().filter(|(i, _)| i % bar == first % bar).map(|(_, b)| *b).collect();
    Ok(json!({ "ok": true, "seconds": seconds, "rate": SOUND_HEIGHTS, "heights": heights, "beats": beats, "bars": bars, "voice": kind == "speech" }))
}

#[cfg(test)]
mod paint_sound_tests {
    use super::paint_sound;

    /// A 16-bit WAV, one channel, `rate` samples a second.
    fn wav(samples: &[f32], rate: u32) -> Vec<u8> {
        let data = samples.len() as u32 * 2;
        let mut out = Vec::new();
        out.extend(b"RIFF");
        out.extend((36 + data).to_le_bytes());
        out.extend(b"WAVEfmt ");
        out.extend(16u32.to_le_bytes());
        out.extend(1u16.to_le_bytes());
        out.extend(1u16.to_le_bytes());
        out.extend(rate.to_le_bytes());
        out.extend((rate * 2).to_le_bytes());
        out.extend(2u16.to_le_bytes());
        out.extend(16u16.to_le_bytes());
        out.extend(b"data");
        out.extend(data.to_le_bytes());
        for s in samples {
            out.extend(((s * 32_000.0) as i16).to_le_bytes());
        }
        out
    }

    #[test]
    fn a_drum_loop_is_heard_with_its_beats_where_they_fall() {
        // A kick every half second (120 a minute), the first of four louder.
        let rate = 44_100_u32;
        let mut x = vec![0.0_f32; rate as usize * 8];
        for beat in 0..16 {
            let loud = if beat % 4 == 0 { 0.9 } else { 0.5 };
            for i in 0..8_000 {
                let t = i as f32 / rate as f32;
                x[beat * rate as usize / 2 + i] = loud * (-t * 25.0).exp() * (t * 60.0 * std::f32::consts::TAU).sin();
            }
        }
        let heard = paint_sound(&wav(&x, rate), "loop.wav").unwrap();
        assert!((heard["seconds"].as_f64().unwrap() - 8.0).abs() < 0.01, "{heard}");
        assert_eq!(heard["heights"].as_array().unwrap().len(), 480);
        let beats: Vec<f64> = heard["beats"].as_array().unwrap().iter().map(|b| b.as_f64().unwrap()).collect();
        assert!(beats.len() >= 13, "{beats:?}");
        for b in &beats {
            assert!((b * 2.0 - (b * 2.0).round()).abs() < 0.08, "off the beat at {b}: {beats:?}");
        }
        let bars = heard["bars"].as_array().unwrap();
        assert!((3..=5).contains(&bars.len()), "{bars:?}");
        assert!(paint_sound(b"not a sound", "x.wav").is_err());
    }
}
