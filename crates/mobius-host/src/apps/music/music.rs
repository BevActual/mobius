//! Music's own sound engine for the window: the `music` bridge namespace.
//!
//! The window hands over the song it has open (`load`), then plays, stops and moves the playhead. While it plays, the
//! position and every track's level go back about 30 times a second as `mobius:music-position`. `render` makes the
//! song into a WAV file in the workspace's Exports folder, with the same engine, so a bounce sounds as playback does.
//! The engine opens the computer's sound output the first time it is needed and keeps it open.

use mobius_audio::engine::Engine;
use mobius_audio::render::Playing;
use mobius_audio::song::Song;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// How often the window hears where playback is: about 30 times a second.
const POSITION_EVERY: Duration = Duration::from_millis(33);
/// The rate a song is rendered to a file at: 44.1 kHz, as the window's export is.
const RENDER_RATE: u32 = 44_100;

pub struct Music {
    engine: Mutex<Option<Arc<Engine>>>,
    /// Audio clips' sounds, read from the song's folder and kept while their files stay the same.
    samples: mobius_audio::sample::Samples,
    /// The loaded song's folder, where recordings are saved (none until the window says which song it is).
    folder: Mutex<Option<std::path::PathBuf>>,
    /// The sound input chosen to record from (none for the computer's default).
    input_device: Mutex<Option<String>>,
    /// The tracks takes are being recorded on, in the order they were started.
    recording: Mutex<Vec<String>>,
    song: Mutex<Option<Song>>,
    /// Where `play` starts when the window gives no beat: the last place it moved the playhead to.
    start: Mutex<f64>,
    /// The loop and click of the last `play`, kept when the playhead moves.
    how: Mutex<Playing>,
    /// The track a keyboard plays, by id: armed again from each song the window sends, so it plays the sound as edited.
    armed: Mutex<Option<String>>,
    /// The audio tracks armed to record their inputs, by id (Live 12, 19.1: any number at once).
    inputs_armed: Mutex<Vec<String>>,
    /// Set while a thread is sending the position, so only one does.
    reporting: Arc<AtomicBool>,
    emit: crate::bridge::Emit,
    /// Counts what `shape` was asked for, so a newer ask stops an older one still rendering.
    shaping: std::sync::atomic::AtomicU64,
    /// Plug-in effects' programs, and the plug-ins found on this computer.
    plugins: crate::apps::music::plugins::Plugins,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn failed(message: impl Into<String>) -> Value {
    json!({ "ok": false, "message": message.into() })
}

/// The song the window sent: the song file's JSON, as an object or as its text.
pub fn song_of(value: &Value) -> Result<Song, String> {
    match value {
        Value::String(text) => Song::parse(text),
        Value::Object(_) => Song::parse(&value.to_string()),
        _ => Err("a song is needed".to_owned()),
    }
}

impl Music {
    pub fn new(emit: crate::bridge::Emit) -> Music {
        Music { engine: Mutex::new(None), samples: mobius_audio::sample::Samples::new(), folder: Mutex::new(None), input_device: Mutex::new(None), recording: Mutex::new(Vec::new()), song: Mutex::new(None), start: Mutex::new(0.0), how: Mutex::new(Playing::default()), armed: Mutex::new(None), inputs_armed: Mutex::new(Vec::new()), reporting: Arc::new(AtomicBool::new(false)), shaping: std::sync::atomic::AtomicU64::new(0), emit, plugins: crate::apps::music::plugins::Plugins::default() }
    }

    /// The engine, opening the sound output the first time.
    fn engine(&self) -> Result<Arc<Engine>, String> {
        let mut engine = lock(&self.engine);
        if let Some(e) = engine.as_ref() {
            return Ok(e.clone());
        }
        // No output (or none the engine opens yet): the engine runs silently, so Music works the same, unheard.
        let opened = Arc::new(Engine::open().unwrap_or_else(|why| {
            eprintln!("[music] playing silently: {why}");
            Engine::silent()
        }));
        // A MIDI keyboard played while stopped: the position (and its meters) is sent while it sounds.
        let (reporting, emit, weak) = (self.reporting.clone(), self.emit.clone(), Arc::downgrade(&opened));
        opened.on_key(Arc::new(move || {
            if let Some(engine) = weak.upgrade() {
                report(&reporting, &emit, engine);
            }
        }));
        // A knob, fader or button on the keyboard: sent to the window, whose MIDI map decides what it moves.
        // A note played on it: sent to the window, so Capture hears what was played (Live 12, 19.10).
        let noted = self.emit.clone();
        opened.on_note(Arc::new(move |pitch, velocity| {
            noted("mobius:music-note", json!({ "pitch": pitch, "velocity": velocity }));
        }));
        // A held key bent, slid or pressed on it: sent to the window, so a recording keeps the note's expression.
        let expressed = self.emit.clone();
        opened.on_expression(Arc::new(move |pitch, bend, slide, pressure| {
            expressed("mobius:music-expression", json!({ "pitch": pitch, "bend": bend, "slide": slide, "pressure": pressure }));
        }));
        let told = self.emit.clone();
        opened.on_control(Arc::new(move |channel, number, value| {
            told("mobius:music-control", json!({ "channel": channel, "number": number, "value": value }));
        }));
        // A song loaded before the engine opened: its Main level is what notes played while stopped go through.
        if let Some(song) = lock(&self.song).as_ref() {
            opened.update(song)?;
        }
        *engine = Some(opened.clone());
        Ok(opened)
    }

    pub fn call(&self, method: &str, args: &[Value], songs: &mobius_workspace::notes::Notes) -> Value {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        let result = match method {
            "engine" => self.engine().map(|e| json!({ "ok": true, "device": e.device(), "silent": e.is_silent(), "sampleRate": e.sample_rate(), "latencyMs": e.latency_ms() })),
            "load" => self.load(arg(0), arg(1).as_str(), songs),
            "play" => self.play(arg(0).as_f64(), cycle_of(arg(1)), arg(2).as_bool().unwrap_or(false)),
            "playSession" => self.play_session(arg(0).as_bool().unwrap_or(false), arg(1)),
            "launch" => match arg(0).as_str() {
                Some(track) => self.launch(track, arg(1)),
                None => Err("a track is needed".to_owned()),
            },
            // What a hand does to the whole song: the pads held by name, and where on Move it is.
            "hand" => self.hand(arg(0), arg(1).as_f64().unwrap_or(0.0), arg(2).as_f64().unwrap_or(0.0)),
            "preview" => match (arg(0), arg(1).as_u64().and_then(|p| u8::try_from(p).ok()).filter(|p| *p < 128)) {
                (Value::String(track), Some(pitch)) => self.preview(track, pitch, arg(2).as_f64().unwrap_or(0.8), arg(3).as_f64().unwrap_or(0.35)),
                // A sound from the Library, on no track: `{ instrument, sound?, kit?, recorded? }`.
                (sound @ Value::Object(_), Some(pitch)) => self.audition(sound, pitch, arg(2).as_f64().unwrap_or(0.8), arg(3).as_f64().unwrap_or(0.35)),
                _ => Err("a track and a pitch are needed".to_owned()),
            },
            "watch" => match (arg(0), arg(1)) {
                (Value::Null, _) | (_, Value::Null) => self.watch(None),
                (Value::String(track), Value::String(fx)) => self.watch(Some((track, fx))),
                _ => Err("a track and an effect, or null, are needed".to_owned()),
            },
            "meterChain" => match arg(0) {
                Value::Null => self.meter_chain(None),
                Value::String(track) => self.meter_chain(Some(track)),
                _ => Err("a track, or null, is needed".to_owned()),
            },
            "midiInputs" => Ok(json!({ "ok": true, "inputs": mobius_audio::midi::inputs(), "listening": lock(&self.engine).as_ref().and_then(|e| e.listening()) })),
            "listen" => self.listen(arg(0).as_str()),
            "arm" => self.arm(arg(0).as_str()),
            "armInputs" => self.arm_inputs(arg(0).as_array().into_iter().flatten().filter_map(|v| v.as_str().map(str::to_owned)).collect()),
            "press" => match arg(0).as_u64().and_then(|p| u8::try_from(p).ok()).filter(|p| *p < 128) {
                Some(pitch) => self.press(pitch, arg(1).as_f64()),
                None => Err("a pitch is needed".to_owned()),
            },
            "countIn" => self.count_in(arg(0).as_u64().and_then(|b| usize::try_from(b).ok()), arg(1).as_f64()),
            // A note as if the keyboard played it (tests without a keyboard): velocity 0 to 127, 0 lifting it.
            "keyboardNote" => match (arg(0).as_u64(), arg(1).as_u64()) {
                (Some(pitch), Some(velocity)) if pitch < 128 && velocity < 128 => {
                    #[allow(clippy::cast_possible_truncation)]
                    self.engine().map(|e| e.keyboard(&[0x90, pitch as u8, velocity as u8])).map(|()| json!({ "ok": true }))
                }
                _ => Err("a pitch and a velocity (0 to 127) are needed".to_owned()),
            },
            // Any MIDI message as if the keyboard sent it (tests without a keyboard): its bytes, each 0 to 255.
            "keyboardMessage" => match arg(0).as_array().map(|a| a.iter().map(|b| b.as_u64().and_then(|b| u8::try_from(b).ok())).collect::<Option<Vec<u8>>>()) {
                Some(Some(bytes)) if (1..=3).contains(&bytes.len()) => self.engine().map(|e| e.keyboard(&bytes)).map(|()| json!({ "ok": true })),
                _ => Err("one to three bytes (0 to 255) are needed".to_owned()),
            },
            // A control change as if the keyboard sent it (on-screen controls, and tests without a keyboard).
            "control" => match (arg(0).as_u64(), arg(1).as_u64(), arg(2).as_u64()) {
                (Some(channel), Some(number), Some(value)) if channel < 16 && number < 128 && value < 128 => {
                    #[allow(clippy::cast_possible_truncation)]
                    self.engine().map(|e| e.control(channel as u8, number as u8, value as u8)).map(|()| json!({ "ok": true }))
                }
                _ => Err("a channel (0 to 15), a controller and a value (0 to 127) are needed".to_owned()),
            },
            // Plug-ins (docs/design/plugins.md): the ones on this computer, and each plug-in effect's program.
            "plugins" => self.plugins.list(arg(0).as_bool() == Some(true)),
            "pluginStart" => match (arg(0).as_str(), arg(1).as_str(), arg(2).as_str()) {
                (Some(fx), Some(file), Some(id)) => self.plugin_start(fx, file, id, arg(3).as_str()),
                _ => Err("an effect, a file and a plug-in id are needed".to_owned()),
            },
            "pluginSave" => match arg(0).as_str() {
                Some(fx) => self.plugins.save(fx),
                None => Err("an effect is needed".to_owned()),
            },
            "pluginWindow" => match (arg(0).as_str(), arg(1).as_bool()) {
                (Some(fx), Some(open)) => self.plugins.window(fx, open, arg(2).as_str().unwrap_or("Plug-in")),
                _ => Err("an effect and whether to open its window are needed".to_owned()),
            },
            "pluginStop" => match arg(0).as_str() {
                Some(fx) => {
                    self.plugins.stop(fx);
                    Ok(json!({ "ok": true }))
                }
                None => Err("an effect is needed".to_owned()),
            },
            "pluginStatus" => Ok(self.plugins.status(&arg(0).as_array().into_iter().flatten().filter_map(|v| v.as_str().map(str::to_owned)).collect::<Vec<_>>())),
            "stop" => self.stop(),
            "record" => self.record(arg(0).as_bool().unwrap_or(false), arg(1).as_array().map(|ids| ids.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect())),
            "inputs" => Ok(json!({
                "ok": true,
                "inputs": mobius_audio::engine::inputs().into_iter().map(|(name, channels)| json!({ "name": name, "channels": channels })).collect::<Vec<_>>(),
                "using": *lock(&self.input_device),
            })),
            "useInput" => self.use_input(arg(0).as_str()),
            // A sound brought to the song (dropped from Files or the Library), saved in its Samples folder.
            "importSample" => match (arg(0).as_str(), arg(1).as_str(), arg(2).as_str()) {
                (Some(path), Some(name), Some(data)) => self.import_sample(path, name, data, songs),
                _ => Err("a song, a name and the sound are needed".to_owned()),
            },
            "samples" => match arg(0).as_str() {
                Some(path) => songs.folder_of(path).map(|folder| json!({ "ok": true, "files": mobius_audio::sample::list(&folder) })),
                None => Err("a song is needed".to_owned()),
            },
            "peaks" => match (arg(0).as_str(), arg(1).as_str()) {
                (Some(path), Some(file)) => self.peaks(path, file, arg(2).as_u64().unwrap_or(256), songs),
                _ => Err("a song and a file are needed".to_owned()),
            },
            "pitchNotes" => match (arg(0).as_str(), arg(1).as_str()) {
                (Some(path), Some(file)) => self.pitch_notes(path, file, songs),
                _ => Err("a song and a file are needed".to_owned()),
            },
            // Live 12 manual, ch. 13: Convert Harmony / Melody to New MIDI Track. The notes heard in a sound (Basic Pitch).
            "heardNotes" => match (arg(0).as_str(), arg(1).as_str()) {
                (Some(path), Some(file)) => self.heard_notes(path, file, songs),
                _ => Err("a song and a file are needed".to_owned()),
            },
            "seek" => match arg(0).as_f64() {
                Some(beat) if beat.is_finite() => self.seek(beat.max(0.0)),
                _ => Err("a beat is needed".to_owned()),
            },
            "position" => Ok(self.position()),
            // Each track, return and Main as its own WAV (Live's All Individual Tracks), in a folder in Exports.
            "balance" => match (arg(0).as_str(), arg(2).as_object()) {
                (Some(path), Some(parts)) => self.balance(arg(1), path, &parts.iter().filter_map(|(id, v)| Some((id.clone(), v.as_f64()?))).collect(), songs),
                _ => Err("a song and how loud each track should be are needed".to_owned()),
            },
            "shape" => match arg(0).as_str() {
                Some(path) => self.shape(arg(1), path, songs),
                None => Err("a song is needed".to_owned()),
            },
            "finish" => match (arg(0).as_str(), arg(2).as_f64()) {
                (Some(path), Some(target)) => self.finish(arg(1), path, target.clamp(-30.0, -5.0), arg(3).as_f64().unwrap_or(-1.0).clamp(-12.0, 0.0), arg(4).as_f64().unwrap_or(0.08).clamp(0.001, 3.0), &arg(5).as_array().map(|a| a.iter().filter_map(Value::as_f64).collect::<Vec<_>>()).unwrap_or_default(), songs),
                _ => Err("a song and how loud it should be are needed".to_owned()),
            },
            "renderStems" => match (arg(0).as_str(), arg(1).as_str()) {
                (Some(path), Some(name)) => self.render_stems(arg(2), path, name, mobius_audio::export::Format::of(arg(3).as_str().unwrap_or("")), songs),
                _ => Err("a song and a name are needed".to_owned()),
            },
            // Freezes a track (Live 12 manual, 38.1.4): renders it into the song's Samples/Processed/Freeze folder.
            "freeze" => match (arg(0).as_str(), arg(1).as_str()) {
                (Some(path), Some(track)) => self.freeze(arg(2), path, track, songs),
                _ => Err("a song and a track are needed".to_owned()),
            },
            // The song as one file: 32-bit float WAV, or 24/16-bit WAV or FLAC and so on (`arg(3)`, mobius_audio::export).
            // For a game it can be a `loop` or sound `once` (`arg(4)`, mobius_audio::game).
            "render" => match (arg(0).as_str(), arg(1).as_str()) {
                (Some(path), Some(name)) => self.render(arg(2), path, name, mobius_audio::export::Format::of(arg(3).as_str().unwrap_or("")), arg(4).as_str(), songs),
                _ => Err("a song, a name and the sound are needed".to_owned()),
            },
            _ => Err(format!("Music's engine has no \"{method}\"")),
        };
        result.unwrap_or_else(failed)
    }

    /// Take the song the window has open, with its audio clips' sounds from its folder when the window says which
    /// song it is (`path`). If it is playing, it goes on from where it is with the change. A sound that cannot be read
    /// is named in `missing`, and its clip is silent.
    /// Starts a plug-in effect's program at the engine's rate, then plays the song on with the effect in its chain.
    fn plugin_start(&self, fx: &str, file: &str, id: &str, state: Option<&str>) -> Result<Value, String> {
        let engine = self.engine()?;
        let started = self.plugins.start(fx, std::path::Path::new(file), id, state, f64::from(engine.sample_rate()), &self.emit)?;
        if let Some(song) = lock(&self.song).as_ref() {
            engine.update(song)?;
        }
        Ok(started)
    }

    fn load(&self, value: &Value, path: Option<&str>, songs: &mobius_workspace::notes::Notes) -> Result<Value, String> {
        let mut song = song_of(value)?;
        if let Some(path) = path {
            *lock(&self.folder) = songs.folder_of(path).ok();
        }
        let missing = self.attach(&mut song, path, songs);
        if let Some(e) = lock(&self.engine).as_ref() {
            e.update(&song)?;
            if let Some(id) = lock(&self.armed).as_deref() {
                e.arm(song.tracks.iter().find(|t| t.id == id), &song.sounds);
            }
            // The armed audio tracks are heard at their volumes and pans, and from their channels, as now edited.
            if e.input_channels() > 0 {
                let _ = e.monitor(&monitored(&song, &lock(&self.inputs_armed)), song.tempo);
            }
        }
        *lock(&self.song) = Some(song);
        Ok(json!({ "ok": true, "missing": missing }))
    }

    /// A sound file's waveform, for an audio clip to draw: `file` in the folder of the song at `path`, as the lowest
    /// and highest sample over each `per` frames (`[[min, max], ...]`), with the file's rate and length.
    fn peaks(&self, path: &str, file: &str, per: u64, songs: &mobius_workspace::notes::Notes) -> Result<Value, String> {
        let sound = self.samples.sound(&songs.folder_of(path)?, file)?;
        let (per, points) = mobius_audio::sample::peaks(&sound, usize::try_from(per).unwrap_or(usize::MAX));
        Ok(json!({ "ok": true, "rate": sound.rate, "frames": sound.left.len(), "per": per, "peaks": points }))
    }

    /// The notes sung or played in an audio file of the song, one at a time, and the line its pitch takes (the pitch editor).
    fn pitch_notes(&self, path: &str, file: &str, songs: &mobius_workspace::notes::Notes) -> Result<Value, String> {
        let sound = self.samples.sound(&songs.folder_of(path)?, file)?;
        let a = mobius_audio::pitch::analyze(&sound);
        Ok(json!({ "ok": true, "hop": a.hop, "curve": a.curve, "notes": a.notes }))
    }

    fn heard_notes(&self, path: &str, file: &str, songs: &mobius_workspace::notes::Notes) -> Result<Value, String> {
        let sound = self.samples.sound(&songs.folder_of(path)?, file)?;
        let notes = mobius_audio::transcribe::transcribe(&sound.left, &sound.right, sound.rate)?;
        let notes: Vec<Value> = notes.iter().map(|n| json!({ "start": n.start, "end": n.end, "pitch": n.pitch, "velocity": n.velocity })).collect();
        Ok(json!({ "ok": true, "notes": notes }))
    }

    fn import_sample(&self, path: &str, name: &str, data: &str, songs: &mobius_workspace::notes::Notes) -> Result<Value, String> {
        use base64::Engine as _;
        if data.len() > mobius_audio::wav::MAX_READ / 3 * 4 + 8 {
            return Err("That sound is too big.".into());
        }
        let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| "The sound did not arrive whole.".to_owned())?;
        let file = mobius_audio::sample::import(&songs.folder_of(path)?, name, &bytes)?;
        Ok(json!({ "ok": true, "file": file }))
    }

    /// Reads the sounds of the song's audio clips, samplers and drum pads from the folder of the song at `path`.
    fn attach(&self, song: &mut Song, path: Option<&str>, songs: &mobius_workspace::notes::Notes) -> Vec<String> {
        let has_audio = song.tracks.iter().any(|t| Song::is_audio(t) || t.frozen.is_some() || Song::sampler_of(t).is_some() || t.pads.values().any(|p| p.sample.is_some()));
        match path.filter(|_| has_audio).map(|p| songs.folder_of(p)) {
            Some(Ok(folder)) => self.samples.attach(song, &folder),
            Some(Err(why)) => vec![why],
            None => Vec::new(),
        }
    }

    fn play(&self, from: Option<f64>, cycle: Option<(f64, f64)>, click: bool) -> Result<Value, String> {
        let from = match from {
            Some(beat) if beat.is_finite() => beat.max(0.0),
            _ => *lock(&self.start),
        };
        let engine = self.engine()?;
        {
            let song = lock(&self.song);
            let song = song.as_ref().ok_or("load a song first")?;
            let how = Playing { from, cycle, click, session: false };
            engine.play(song, how)?;
            *lock(&self.how) = how;
        }
        *lock(&self.start) = from;
        self.report(engine);
        Ok(json!({ "ok": true, "beat": from }))
    }

    /// Play the Session view, with the clips the window has waiting (`{ trackId: slot or null }`) starting at once.
    fn play_session(&self, click: bool, launches: &Value) -> Result<Value, String> {
        let launches: Vec<(String, Option<usize>)> = launches.as_object().map_or_else(Vec::new, |o| o.iter().filter_map(|(id, slot)| Some((id.clone(), slot_of(slot)?))).collect());
        let engine = self.engine()?;
        {
            let song = lock(&self.song);
            let song = song.as_ref().ok_or("load a song first")?;
            engine.play_session(song, click, &launches)?;
            *lock(&self.how) = Playing { from: 0.0, cycle: None, click, session: true };
        }
        self.report(engine);
        Ok(json!({ "ok": true }))
    }

    /// Start a track's clip in a slot, or stop the track with null, at the next bar line.
    fn launch(&self, track: &str, slot: &Value) -> Result<Value, String> {
        let slot = slot_of(slot).ok_or("a slot or null is needed")?;
        let engine = lock(&self.engine).clone().ok_or("play the Session view first")?;
        engine.launch(track, slot)?;
        Ok(json!({ "ok": true }))
    }

    /// The pads held and where on Move the hand is, played over everything heard until it says otherwise.
    fn hand(&self, held: &Value, x: f64, y: f64) -> Result<Value, String> {
        let mut hand = mobius_audio::perform::Hand { x: x.clamp(-1.0, 1.0), y: y.clamp(0.0, 1.0), ..Default::default() };
        for pad in held.as_array().into_iter().flatten() {
            hand.hold(serde_json::from_value(pad.clone()).map_err(|_| format!("{pad} is not a pad"))?, true);
        }
        lock(&self.engine).clone().ok_or("play the song first")?.hand(hand)?;
        Ok(json!({ "ok": true }))
    }

    /// A note of a track of the loaded song, heard at once as a key is pressed or a note put in.
    fn preview(&self, track: &str, pitch: u8, velocity: f64, seconds: f64) -> Result<Value, String> {
        let engine = self.engine()?;
        let song = lock(&self.song);
        let song = song.as_ref().ok_or("load a song first")?;
        let track = song.tracks.iter().find(|t| t.id == track).ok_or_else(|| format!("No track \"{track}\" in the song."))?;
        engine.preview(track, &song.sounds, pitch, velocity.clamp(0.0, 1.0), seconds.clamp(0.01, 8.0))?;
        self.report(engine);
        Ok(json!({ "ok": true }))
    }

    /// A sound heard on its own, as the Library previews it: an instrument with its sound or kit, at full volume.
    fn audition(&self, sound: &Value, pitch: u8, velocity: f64, seconds: f64) -> Result<Value, String> {
        let mut track = json!({ "id": "preview" });
        for key in ["instrument", "sound", "kit", "recorded"] {
            if let Some(v) = sound.get(key) {
                track[key] = v.clone();
            }
        }
        let song = song_of(&json!({ "version": 2, "tempo": 120, "bars": 1, "tracks": [track] }))?;
        let engine = self.engine()?;
        engine.preview(&song.tracks[0], &song.sounds, pitch, velocity.clamp(0.0, 1.0), seconds.clamp(0.01, 8.0))?;
        self.report(engine);
        Ok(json!({ "ok": true }))
    }

    /// Listen to the MIDI keyboard called `input`, or to none.
    fn listen(&self, input: Option<&str>) -> Result<Value, String> {
        let listening = self.engine()?.listen(input)?;
        Ok(json!({ "ok": true, "listening": listening }))
    }

    /// Play the keyboard (MIDI, or the window's own `press`) on a track of the loaded song, or on none.
    fn arm(&self, track: Option<&str>) -> Result<Value, String> {
        let engine = self.engine()?;
        let song = lock(&self.song);
        // With no song yet it is armed once one comes.
        let found = match (track, song.as_ref()) {
            (Some(id), Some(song)) => Some(song.tracks.iter().find(|t| t.id == id).ok_or_else(|| format!("No track \"{id}\" in the song."))?),
            _ => None,
        };
        engine.arm(found, song.as_ref().map_or(&mobius_audio::song::Sounds::new(), |s| &s.sounds));
        *lock(&self.armed) = track.map(str::to_owned);
        Ok(json!({ "ok": true }))
    }

    /// Arm these audio tracks to record their inputs, or none: each is heard from the channels it picks as its Monitor
    /// says (Live 12, 19.2), and Record records a take on each. With none armed and none on Monitor In, the input
    /// closes. The window calls it again when a track's Monitor changes.
    fn arm_inputs(&self, tracks: Vec<String>) -> Result<Value, String> {
        let engine = self.engine()?;
        *lock(&self.inputs_armed) = tracks;
        self.hear_inputs(&engine)
    }

    /// Opens the input for the armed audio tracks, or closes it with none, and says what it found: `{ input (its name,
    /// or null), inputProblem, channels, inputFrames }`.
    fn hear_inputs(&self, engine: &Arc<Engine>) -> Result<Value, String> {
        let song = lock(&self.song);
        let armed = lock(&self.inputs_armed).clone();
        let heard = song.as_ref().map(|s| monitored(s, &armed)).unwrap_or_default();
        if !song.as_ref().is_some_and(|s| wants_input(s, &armed)) {
            engine.monitor(&[], 120.0)?;
            engine.close_input()?;
            return Ok(json!({ "ok": true, "input": null, "channels": 0 }));
        }
        let found = match engine.open_input(lock(&self.input_device).as_deref()) {
            Ok(name) => match engine.monitor(&heard, song.as_ref().map_or(120.0, |s| s.tempo)) {
                Ok(()) => {
                    // Heard while stopped: its meters go to the window as a preview's do.
                    self.report(engine.clone());
                    json!({ "input": name })
                }
                Err(why) => json!({ "input": name, "inputProblem": why }),
            },
            Err(why) => json!({ "input": null, "inputProblem": why }),
        };
        Ok(json!({ "ok": true, "input": found["input"], "inputProblem": found.get("inputProblem"), "channels": engine.input_channels(), "inputFrames": engine.input_frames() }))
    }

    /// Record from the sound input called `name` (as `inputs` lists them), or the computer's default with none. The
    /// armed audio tracks switch to it at once.
    fn use_input(&self, name: Option<&str>) -> Result<Value, String> {
        *lock(&self.input_device) = name.map(str::to_owned);
        let engine = self.engine()?;
        // Another device: the one open now is closed, so the next opens it.
        engine.close_input()?;
        self.hear_inputs(&engine)
    }

    /// A key pressed on the armed track, held until `press` again with no velocity (0) lifts it.
    fn press(&self, pitch: u8, velocity: Option<f64>) -> Result<Value, String> {
        let engine = self.engine()?;
        match velocity.filter(|v| *v > 0.0) {
            Some(v) => engine.press(pitch, v.clamp(0.0, 1.0))?,
            None => engine.lift(pitch)?,
        }
        self.report(engine);
        Ok(json!({ "ok": true }))
    }

    /// A count-in of `beats` ticks at the song's tempo (or `tempo`), or none to cut one short.
    fn count_in(&self, beats: Option<usize>, tempo: Option<f64>) -> Result<Value, String> {
        let engine = self.engine()?;
        let tempo = tempo.filter(|t| t.is_finite() && *t > 0.0).or_else(|| lock(&self.song).as_ref().map(|s| s.tempo)).ok_or("a tempo is needed")?;
        engine.count_in(tempo, beats)?;
        self.report(engine);
        Ok(json!({ "ok": true }))
    }

    /// Listen to one effect's parts (for the Workbench's cables) while playing, or to none.
    fn watch(&self, target: Option<(&str, &str)>) -> Result<Value, String> {
        let engine = self.engine()?;
        let song = lock(&self.song);
        match song.as_ref() {
            Some(song) => engine.watch(song, target),
            None if target.is_none() => {}
            None => return Err("load a song first".to_owned()),
        }
        Ok(json!({ "ok": true }))
    }

    /// Measure the levels between one track's devices (its Device View is open) while playing, or no track's.
    fn meter_chain(&self, track: Option<&str>) -> Result<Value, String> {
        let engine = self.engine()?;
        let song = lock(&self.song);
        match song.as_ref() {
            Some(song) => engine.meter_chain(song, track),
            None if track.is_none() => {}
            None => return Err("load a song first".to_owned()),
        }
        Ok(json!({ "ok": true }))
    }

    fn stop(&self) -> Result<Value, String> {
        let engine = lock(&self.engine).clone();
        if let Some(e) = engine {
            // Stopping ends a take, as Live's Stop does.
            let take = self.end_takes(&e);
            e.stop()?;
            take?;
        }
        Ok(json!({ "ok": true }))
    }

    /// Record each armed audio track's input while the song plays (`true`), or end the takes (`false`). A take is
    /// saved as `Samples/Recorded/<track> <n>.wav` beside the song, and `mobius:music-take` says where each goes:
    /// `{ track, file, start (beat), offset (seconds into the file at that beat), seconds, lost }`. With `only`, just
    /// those of the armed tracks record (a take into one track's Session slot).
    fn record(&self, on: bool, only: Option<Vec<String>>) -> Result<Value, String> {
        let engine = self.engine()?;
        if !on {
            let takes = self.end_takes(&engine)?;
            return Ok(json!({ "ok": true, "take": takes.first().cloned().unwrap_or(Value::Null), "takes": takes }));
        }
        let tracks: Vec<(String, String, mobius_audio::engine::Pick)> = {
            let song = lock(&self.song);
            let armed = lock(&self.inputs_armed);
            match song.as_ref() {
                Some(s) => s
                    .tracks
                    .iter()
                    .filter(|t| Song::is_audio(t) && armed.contains(&t.id) && only.as_ref().is_none_or(|o| o.contains(&t.id)))
                    .map(|t| Ok((t.id.clone(), t.name.clone().unwrap_or_else(|| "Audio".to_owned()), mobius_audio::engine::pick_of(s, t)?)))
                    .collect::<Result<_, String>>()?,
                None => Vec::new(),
            }
        };
        if tracks.is_empty() {
            return Err("Arm an audio track to record on.".to_owned());
        }
        let folder = lock(&self.folder).clone().ok_or("Open the song before recording, so the take is saved beside it.")?;
        let files = mobius_audio::record::next_takes(&folder, &tracks.iter().map(|(_, name, _)| name.as_str()).collect::<Vec<_>>())?;
        let takes: Vec<_> = tracks.iter().zip(&files).map(|((_, _, pick), (file, _))| (*pick, file.as_path())).collect();
        engine.start_takes(&takes)?;
        *lock(&self.recording) = tracks.into_iter().map(|(id, _, _)| id).collect();
        Ok(json!({ "ok": true, "file": files[0].1, "files": files.iter().map(|(_, r)| r).collect::<Vec<_>>() }))
    }

    /// Ends the takes being recorded, if any, and tells the window where each goes.
    fn end_takes(&self, engine: &Engine) -> Result<Vec<Value>, String> {
        let tracks = std::mem::take(&mut *lock(&self.recording));
        if tracks.is_empty() {
            return Ok(Vec::new());
        }
        let folder = lock(&self.folder).clone().unwrap_or_default();
        let mut told = Vec::new();
        for (track, take) in tracks.into_iter().zip(engine.end_takes()?) {
            let Some(take) = take else { continue };
            let file = take.written.file.strip_prefix(&folder).map_or_else(|_| take.written.file.to_string_lossy().into_owned(), |p| p.to_string_lossy().replace('\\', "/"));
            let value = json!({
                "track": track,
                "file": file,
                "start": take.beat,
                "offset": take.offset,
                "seconds": take.written.frames as f64 / f64::from(take.written.rate),
                "lost": take.lost,
            });
            (self.emit)("mobius:music-take", value.clone());
            told.push(value);
        }
        Ok(told)
    }

    /// Move the playhead. Playing goes on from there; stopped, the next `play` starts there.
    fn seek(&self, beat: f64) -> Result<Value, String> {
        *lock(&self.start) = beat;
        let engine = lock(&self.engine).clone();
        if let Some(e) = engine {
            if e.position().playing && !lock(&self.how).session {
                let song = lock(&self.song);
                if let Some(song) = song.as_ref() {
                    e.play(song, Playing { from: beat, ..*lock(&self.how) })?;
                }
            }
        }
        Ok(json!({ "ok": true, "beat": beat }))
    }

    fn position(&self) -> Value {
        match lock(&self.engine).as_ref() {
            Some(e) => {
                let mut p = position_json(e);
                p["inputFrames"] = json!(e.input_frames());
                p
            }
            None => json!({ "playing": false, "beat": *lock(&self.start), "meters": {} }),
        }
    }

    /// Send the position while playing or while a preview or count-in sounds, from one thread at a time; the last one
    /// says it stopped.
    fn report(&self, engine: Arc<Engine>) {
        report(&self.reporting, &self.emit, engine);
    }

    /// Render the song to WAV with this engine and save it in Exports beside the song's other exports.
    /// The song's stems (Live 12 manual, 5.1.3.1 "Selection Options", All Individual Tracks): each heard track's and
    /// each return's post-fader sound, and Main, as 32-bit float WAVs of the same length in a new folder
    /// `Exports/<name> stems`. A track that makes no sound has no file, as in Live.
    fn render_stems(&self, value: &Value, path: &str, name: &str, format: mobius_audio::export::Format, songs: &mobius_workspace::notes::Notes) -> Result<Value, String> {
        use mobius_audio::render::{song_frames, Renderer, MAX_BLOCK};
        let song = match value {
            Value::Null => lock(&self.song).clone().ok_or("load a song first")?,
            v => {
                let mut song = song_of(v)?;
                self.attach(&mut song, Some(path), songs);
                song
            }
        };
        songs.folder_of(path)?;
        let exports = songs.exports()?;
        let stem = mobius_audio::record::file_stem(name.strip_suffix(".wav").or_else(|| name.strip_suffix(".flac")).unwrap_or(name), "Untitled");
        // A folder of its own, never over one there.
        let (folder_name, folder) = (1u32..)
            .map(|n| if n == 1 { format!("{stem} stems") } else { format!("{stem} stems {n}") })
            .map(|f| (f.clone(), exports.join(f)))
            .find(|(_, f)| std::fs::create_dir(f).is_ok())
            .ok_or("The stems folder could not be made.")?;
        let mut renderer = Renderer::new(&song, RENDER_RATE, 0.0).with_stems();
        // Each stem's name: a track's own (or its id), a return's letter as Live names them, a group's name, then Main.
        let mut names: Vec<String> = Vec::new();
        let mut returns = 0u8;
        for id in renderer.track_ids() {
            let label = match song.tracks.iter().find(|t| t.id == id) {
                Some(t) => t.name.clone().unwrap_or_else(|| id.to_owned()),
                // A group track's stem: its name, or "Group" (18.3).
                None if song.groups.iter().any(|g| g.id == id) => song.groups.iter().find(|g| g.id == id).and_then(|g| g.name.clone()).unwrap_or_else(|| "Group".to_owned()),
                None => {
                    returns += 1;
                    format!("Return {}", char::from(b'A' + (returns - 1) % 26))
                }
            };
            let ext = format.extension();
            let mut file = format!("{}.{ext}", mobius_audio::record::file_stem(&label, "Track"));
            let mut n = 2;
            while names.contains(&file) || file == format!("Main.{ext}") {
                file = format!("{} {n}.{ext}", mobius_audio::record::file_stem(&label, "Track"));
                n += 1;
            }
            names.push(file);
        }
        let main = format!("Main.{}", format.extension());
        names.push(main.clone());
        // 32-bit float is written as it renders; 16/24-bit WAV and FLAC are dithered and encoded once each stem is whole.
        let float = format == mobius_audio::export::Format::Float;
        let mut writers = Vec::with_capacity(names.len());
        let mut held: Vec<(Vec<f32>, Vec<f32>)> = Vec::new();
        for file in &names {
            let out = std::fs::OpenOptions::new().write(true).create_new(true).open(folder.join(file)).map_err(|e| format!("A stem could not be saved: {e}"))?;
            if float {
                writers.push(mobius_audio::wav::Writer::new(std::io::BufWriter::new(out), RENDER_RATE).map_err(|e| e.to_string())?);
            } else {
                held.push((Vec::new(), Vec::new()));
            }
        }
        let mut peaks = vec![0f32; names.len()];
        let (mut left, mut right, mut both) = (vec![0f32; MAX_BLOCK], vec![0f32; MAX_BLOCK], vec![0f32; MAX_BLOCK * 2]);
        let total = song_frames(&song, RENDER_RATE);
        let mut done = 0;
        while done < total {
            let n = (total - done).min(MAX_BLOCK);
            renderer.render(&mut left[..n], &mut right[..n]);
            let main = std::iter::once((&left[..n], &right[..n]));
            for (k, (l, r)) in renderer.stems(n).chain(main).enumerate() {
                for i in 0..n {
                    both[i * 2] = l[i];
                    both[i * 2 + 1] = r[i];
                    peaks[k] = peaks[k].max(l[i].abs()).max(r[i].abs());
                }
                if float {
                    writers[k].write(&both[..n * 2]).map_err(|e| e.to_string())?;
                } else {
                    held[k].0.extend_from_slice(l);
                    held[k].1.extend_from_slice(r);
                }
            }
            done += n;
        }
        for writer in writers {
            writer.finish().map_err(|e| e.to_string())?;
        }
        for (k, (l, r)) in held.into_iter().enumerate() {
            if peaks[k] > 0.0 || names[k] == main {
                let seed = u32::try_from(k).unwrap_or(0) + 1;
                mobius_save::whole(folder.join(&names[k]), mobius_audio::export::encode(&l, &r, RENDER_RATE, format, seed)?).map_err(|e| format!("A stem could not be saved: {e}"))?;
            }
        }
        let mut files = Vec::new();
        for (file, peak) in names.iter().zip(&peaks) {
            if *peak == 0.0 && *file != main {
                // Made just now, by this render: a silent track has no stem.
                let _ = std::fs::remove_file(folder.join(file));
            } else {
                files.push(json!({ "file": file, "peakDb": db_of(*peak), "over": *peak > 1.0, "clipped": format.clips() && *peak > 1.0 }));
            }
        }
        Ok(json!({ "ok": true, "path": path, "saved": format!("{}/{folder_name}", mobius_workspace::notes::EXPORTS), "files": files }))
    }

    /// Renders track `id` of the song (its instrument, clips and effects, at full volume in the middle, from the song's
    /// start to its end and tail) into `Samples/Processed/Freeze/<track> Freeze.wav` in the song's folder, numbered if
    /// taken, as Live keeps freeze files, and each of its Session clips, two times round (38.1.4), into
    /// `<track> Freeze Clip <n>.wav`. The window then marks the track `frozen: { file, slots }`, `slots` by slot (null
    /// for an empty one); unfreezing drops it.
    fn freeze(&self, value: &Value, path: &str, id: &str, songs: &mobius_workspace::notes::Notes) -> Result<Value, String> {
        let song = match value {
            Value::Null => lock(&self.song).clone().ok_or("load a song first")?,
            v => {
                let mut song = song_of(v)?;
                self.attach(&mut song, Some(path), songs);
                song
            }
        };
        let alone = song.for_freezing(id).ok_or_else(|| format!("No track \"{id}\" in the song."))?;
        let track = &alone.tracks[0];
        let name = mobius_audio::record::file_stem(track.name.as_deref().unwrap_or(id), "Track");
        let dir = songs.folder_of(path)?.join("Samples").join("Processed").join("Freeze");
        std::fs::create_dir_all(&dir).map_err(|e| format!("The Freeze folder could not be made: {e}"))?;
        let (left, right) = mobius_audio::render::render_song(&alone, RENDER_RATE);
        let seconds = left.len() as f64 / f64::from(RENDER_RATE);
        let file = write_new(&dir, &format!("{name} Freeze"), &left, &right)?;
        let mut slots = Vec::new();
        for k in 0..track.slots.len() {
            let (left, right) = mobius_audio::render::render_slot(&alone, k, RENDER_RATE);
            slots.push(if left.is_empty() { Value::Null } else { Value::from(format!("Samples/Processed/Freeze/{}", write_new(&dir, &format!("{name} Freeze Clip {}", k + 1), &left, &right)?)) });
        }
        // Its length, so the window can flatten it to an audio clip of the right length.
        Ok(json!({ "ok": true, "file": format!("Samples/Processed/Freeze/{file}"), "slots": slots, "seconds": (seconds * 1000.0).round() / 1000.0 }))
    }

    /// The song in `text` (at `path` in Music's folder) rendered as it plays, for Mobius to hear (`audio.analyze`).
    ///
    /// # Errors
    /// When the text is not a song.
    pub fn render_sound(&self, text: &str, path: &str, songs: &mobius_workspace::notes::Notes) -> Result<mobius_audio::wav::Sound, String> {
        let mut song = Song::parse(text)?;
        self.attach(&mut song, Some(path), songs);
        let (left, right) = mobius_audio::render::render_song(&song, RENDER_RATE);
        Ok(mobius_audio::wav::Sound { rate: f64::from(RENDER_RATE), left, right })
    }

    /// How far to turn each track's fader for it to be as loud as `parts` asks (LU against each other), by listening to
    /// the song as it is in the window (mobius-audio mix.rs).
    fn balance(&self, value: &Value, path: &str, parts: &std::collections::BTreeMap<String, f64>, songs: &mobius_workspace::notes::Notes) -> Result<Value, String> {
        let mut song = song_of(value)?;
        self.attach(&mut song, Some(path), songs);
        let sets = mobius_audio::mix::balance(&song, parts);
        if sets.is_empty() {
            return Err("There is nothing to hear yet, so nothing to balance.".to_owned());
        }
        Ok(json!({ "ok": true, "tracks": sets }))
    }

    /// How loud the song is on each beat (mobius-audio mix.rs), for the window to draw its sections by. `loudness` is null
    /// when a newer ask took over or the song has plug-ins.
    fn shape(&self, value: &Value, path: &str, songs: &mobius_workspace::notes::Notes) -> Result<Value, String> {
        let ask = self.shaping.fetch_add(1, Ordering::AcqRel) + 1;
        let mut song = song_of(value)?;
        self.attach(&mut song, Some(path), songs);
        let heard = mobius_audio::mix::shape(&song, || self.shaping.load(Ordering::Acquire) != ask);
        Ok(json!({ "ok": true, "loudness": heard }))
    }

    /// The limiter that makes the song `target` LUFS with no peak over `peak` dBTP, its `sections` as far apart in loudness as
    /// they were (mobius-audio mix.rs).
    fn finish(&self, value: &Value, path: &str, target: f64, peak: f64, release: f64, sections: &[f64], songs: &mobius_workspace::notes::Notes) -> Result<Value, String> {
        let mut song = song_of(value)?;
        self.attach(&mut song, Some(path), songs);
        let made = mobius_audio::mix::finish(&song, target, peak, release, sections).ok_or("There is nothing to hear yet, so nothing to finish.")?;
        Ok(json!({ "ok": true, "made": made }))
    }

    fn render(&self, value: &Value, path: &str, name: &str, format: mobius_audio::export::Format, shape: Option<&str>, songs: &mobius_workspace::notes::Notes) -> Result<Value, String> {
        let song = match value {
            Value::Null => lock(&self.song).clone().ok_or("load a song first")?,
            v => {
                let mut song = song_of(v)?;
                self.attach(&mut song, Some(path), songs);
                song
            }
        };
        let (left, right) = match shape {
            Some("loop") => mobius_audio::game::render_loop(&song, RENDER_RATE),
            Some("once") => mobius_audio::game::render_once(&song, RENDER_RATE),
            _ => mobius_audio::render::render_song(&song, RENDER_RATE),
        };
        if left.is_empty() {
            return Err("There is nothing to hear in it yet.".to_owned());
        }
        let bytes = mobius_audio::export::encode(&left, &right, RENDER_RATE, format, 1)?;
        let stem = name.rsplit_once('.').map_or(name, |(s, _)| s);
        let mut saved = songs.save_sound_bytes(path, &format!("{stem}.{}", format.extension()), &bytes)?;
        // The window is told how loud it got: a 32-bit float file keeps anything over 0 dB, so it can say when the
        // file will clip once made 16 or 24-bit; a 16 or 24-bit one has clipped (`clipped`).
        let (peak, over) = peak_of(&left, &right);
        saved["peakDb"] = json!(peak);
        saved["over"] = json!(over);
        saved["clipped"] = json!(format.clips() && over > 0);
        Ok(saved)
    }
}

/// Sends the position about 30 times a second while it plays or sounds, on a thread of its own (one at a time).
/// The armed audio tracks of `song`, which the engine hears from the input.
/// The audio tracks heard from the sound input: armed ones on Auto, and those on In armed or not (Live 12, 19.2).
fn monitored<'a>(song: &'a Song, armed: &[String]) -> Vec<&'a mobius_audio::song::Track> {
    use mobius_audio::song::Monitor;
    song.tracks.iter().filter(|t| takes_input(t) && match t.monitor { Monitor::Auto => armed.contains(&t.id), Monitor::In => true, Monitor::Off => false }).collect()
}

/// Whether the sound input is wanted open: for a track heard from it, or armed to record it.
fn wants_input(song: &Song, armed: &[String]) -> bool {
    song.tracks.iter().any(|t| takes_input(t) && (armed.contains(&t.id) || t.monitor == mobius_audio::song::Monitor::In))
}

/// An audio track that records from the sound input: one resampling Main, or another track, hears no input.
fn takes_input(t: &mobius_audio::song::Track) -> bool {
    Song::is_audio(t) && !t.resample && t.audio_from.is_none()
}

fn report(reporting: &Arc<AtomicBool>, emit: &crate::bridge::Emit, engine: Arc<Engine>) {
    if reporting.swap(true, Ordering::AcqRel) {
        return;
    }
    let done = reporting.clone();
    let emit = emit.clone();
    let spawned = std::thread::Builder::new().name("mobius-music-position".into()).spawn(move || {
        // The first report can come before the audio thread has taken the song: give it a moment to start.
        let mut grace = 10;
        loop {
            std::thread::sleep(POSITION_EVERY);
            let position = engine.position();
            let playing = position.playing || position.sounding;
            emit("mobius:music-position", position_json_of(&position));
            if !playing {
                if grace == 0 {
                    break;
                }
                grace -= 1;
            } else {
                grace = 0;
            }
        }
        done.store(false, Ordering::Release);
    });
    if spawned.is_err() {
        reporting.store(false, Ordering::Release);
    }
}

/// The loudest sample of a render in dBFS (-120 for silence), and how many samples go over 0 dBFS.
/// A level in dB, at least -120.
fn db_of(peak: f32) -> f64 {
    (20.0 * f64::from(peak).max(1e-6).log10()).max(-120.0)
}

fn peak_of(left: &[f32], right: &[f32]) -> (f64, usize) {
    let peak = left.iter().chain(right).fold(0f32, |p, s| p.max(s.abs()));
    let over = left.iter().chain(right).filter(|s| s.abs() > 1.0).count();
    ((20.0 * f64::from(peak).max(1e-6).log10()).max(-120.0), over)
}

/// A slot the window sent: a number, or null to stop. `None` when it is neither.
fn slot_of(value: &Value) -> Option<Option<usize>> {
    match value {
        Value::Null => Some(None),
        v => v.as_u64().and_then(|n| usize::try_from(n).ok()).map(Some),
    }
}

/// The loop the window sent: `{ start, end }` in beats, or nothing.
fn cycle_of(value: &Value) -> Option<(f64, f64)> {
    let (start, end) = (value.get("start")?.as_f64()?, value.get("end")?.as_f64()?);
    (start.is_finite() && end.is_finite() && end > start).then_some((start, end))
}

fn position_json(engine: &Engine) -> Value {
    position_json_of(&engine.position())
}

fn position_json_of(p: &mobius_audio::engine::Position) -> Value {
    let meters: serde_json::Map<String, Value> = p.meters.iter().map(|(id, [l, r])| (id.clone(), json!([l, r]))).collect();
    // The Workbench's open effect: each part's level, keyed `track/fx/part`.
    let levels: serde_json::Map<String, Value> = p.levels.iter().map(|(key, db)| (key.clone(), json!(db))).collect();
    // The Session view: each track's slot playing and the beat it started on, and the launch waiting (a slot, or
    // "stop"; null when none waits).
    let session: serde_json::Map<String, Value> = p
        .session
        .iter()
        .map(|(id, s)| (id.clone(), json!({ "slot": s.playing.map(|(slot, _)| slot), "start": s.playing.map(|(_, b)| b), "queued": s.queued.map(|q| q.map_or_else(|| json!("stop"), |n| json!(n))) })))
        .collect();
    if session.is_empty() {
        json!({ "playing": p.playing, "sounding": p.sounding, "beat": p.beat, "meters": meters, "levels": levels })
    } else {
        json!({ "playing": p.playing, "sounding": p.sounding, "beat": p.beat, "meters": meters, "levels": levels, "session": session })
    }
}

/// Writes a WAV of `left` and `right` into `dir` as `<stem>.wav`, or `<stem> 2.wav` and so on when that is taken, and
/// gives its name.
fn write_new(dir: &std::path::Path, stem: &str, left: &[f32], right: &[f32]) -> Result<String, String> {
    let mut bytes = Vec::with_capacity(left.len() * 8 + 64);
    mobius_audio::wav::write(&mut bytes, left, right, RENDER_RATE).map_err(|e| e.to_string())?;
    for n in 1u32.. {
        let file = if n == 1 { format!("{stem}.wav") } else { format!("{stem} {n}.wav") };
        match std::fs::OpenOptions::new().write(true).create_new(true).open(dir.join(&file)) {
            Ok(mut out) => {
                std::io::Write::write_all(&mut out, &bytes).map_err(|e| format!("The track could not be frozen: {e}"))?;
                return Ok(file);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(format!("The track could not be frozen: {e}")),
        }
    }
    Err("The track could not be frozen.".into())
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    const SONG: &str = r#"{"version":2,"tempo":120,"bars":1,"tracks":[{"id":"t1","instrument":"bass","clips":[{"start":0,"length":4,"notes":[{"pitch":36,"start":0,"length":1,"velocity":0.8}]}]}]}"#;

    #[test]
    fn each_audio_tracks_monitor_says_when_its_input_is_heard() {
        let song = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[{"id":"a","kind":"audio"},{"id":"i","kind":"audio","monitor":"in"},{"id":"o","kind":"audio","monitor":"off"},{"id":"r","kind":"audio","monitor":"in","resample":true}]}"#).unwrap();
        let ids = |armed: &[&str]| monitored(&song, &armed.iter().map(|s| (*s).to_owned()).collect::<Vec<_>>()).iter().map(|t| t.id.clone()).collect::<Vec<_>>();
        // In is heard unarmed; Auto once armed; Off never; a track resampling Main hears no input at all.
        assert_eq!(ids(&[]), ["i"]);
        assert_eq!(ids(&["a", "o", "r"]), ["a", "i"]);
        // The input stays open for an armed Off track, which still records; nothing armed and nothing on In closes it.
        let off_only = Song::parse(r#"{"version":2,"tempo":120,"bars":1,"tracks":[{"id":"o","kind":"audio","monitor":"off"}]}"#).unwrap();
        assert!(wants_input(&off_only, &["o".to_owned()]));
        assert!(!wants_input(&off_only, &[]));
        assert!(wants_input(&song, &[]));
    }

    fn music() -> Music {
        Music::new(Arc::new(|_: &str, _: Value| {}))
    }

    #[test]
    fn a_render_says_how_loud_it_got() {
        let (peak, over) = peak_of(&[0.5, -1.5], &[1.0, 0.0]);
        assert!((peak - 3.5218).abs() < 1e-3);
        assert_eq!(over, 1);
        assert_eq!(peak_of(&[0.0], &[0.0]), (-120.0, 0));
    }

    #[test]
    fn a_song_comes_as_its_object_or_its_text() {
        let object: Value = serde_json::from_str(SONG).unwrap();
        assert_eq!(song_of(&object).unwrap().tempo, 120.0);
        assert_eq!(song_of(&Value::String(SONG.to_owned())).unwrap().tempo, 120.0);
        assert!(song_of(&Value::Null).is_err());
    }

    #[test]
    fn the_playhead_moves_while_stopped_and_play_needs_a_song() {
        let m = music();
        let dir = tempfile::tempdir().unwrap();
        let songs = mobius_workspace::notes::Notes::in_folder(dir.path().join("w"), dir.path().join("c"), "studio");
        assert_eq!(m.call("seek", &[json!(8)], &songs)["beat"], 8.0);
        assert_eq!(m.call("position", &[], &songs)["beat"], 8.0);
        assert_eq!(m.call("seek", &[json!("x")], &songs)["ok"], false);
        assert_eq!(m.call("nope", &[], &songs)["ok"], false);
        if cfg!(not(any(windows, target_os = "macos"))) {
            // No output here: the engine plays silently, and says so.
            let engine = m.call("engine", &[], &songs);
            assert!(engine["ok"] == true && engine["silent"] == true, "{engine}");
            // A Library sound is heard on no track; a track's needs a song.
            assert_eq!(m.call("preview", &[json!({ "instrument": "piano" }), json!(60)], &songs)["ok"], true);
            assert_eq!(m.call("preview", &[json!("keys"), json!(60)], &songs)["ok"], false);
            assert_eq!(m.call("play", &[], &songs)["ok"], false);
        }
    }

    #[test]
    fn a_songs_audio_clips_are_read_from_its_folder() {
        let m = music();
        let dir = tempfile::tempdir().unwrap();
        let songs = mobius_workspace::notes::Notes::in_folder(dir.path().join("w"), dir.path().join("c"), "studio");
        let folder = dir.path().join("w/studio/Songs");
        std::fs::create_dir_all(folder.join("Samples/Recorded")).unwrap();
        mobius_save::whole(folder.join("Song.md"), SONG).unwrap();
        let mut wav = Vec::new();
        mobius_audio::wav::write(&mut wav, &[0.5; 4], &[0.5; 4], 48_000).unwrap();
        mobius_save::whole(folder.join("Samples/Recorded/Vocal 1.wav"), wav).unwrap();
        let song = json!({ "version": 2, "tempo": 120, "bars": 1, "tracks": [{ "id": "v", "kind": "audio", "clips": [
            { "start": 0, "length": 4, "audio": { "file": "Samples/Recorded/Vocal 1.wav" } },
            { "start": 0, "length": 4, "audio": { "file": "Samples/Recorded/Vocal 2.wav" } }] }] });
        let loaded = m.call("load", &[song.clone(), json!("Songs/Song.md")], &songs);
        assert_eq!(loaded["ok"], true, "{loaded}");
        assert_eq!(loaded["missing"].as_array().unwrap().len(), 1, "{loaded}");
        assert_eq!(lock(&m.song).as_ref().unwrap().sounds.len(), 1);
        // Its waveform, for the clip to draw; a file outside the song's folder is refused.
        let peaks = m.call("peaks", &[json!("Songs/Song.md"), json!("Samples/Recorded/Vocal 1.wav"), json!(2)], &songs);
        assert_eq!(peaks["peaks"], json!([[0.5, 0.5], [0.5, 0.5]]), "{peaks}");
        assert_eq!(m.call("peaks", &[json!("Songs/Song.md"), json!("../../x.wav")], &songs)["ok"], false);
        // Without the song's page, no files are read.
        assert_eq!(m.call("load", &[song], &songs)["missing"], json!([]));
        assert!(lock(&m.song).as_ref().unwrap().sounds.is_empty());
    }

    #[test]
    fn stems_are_each_heard_track_its_returns_and_main_in_a_folder_of_their_own() {
        let m = music();
        let dir = tempfile::tempdir().unwrap();
        let songs = mobius_workspace::notes::Notes::in_folder(dir.path().join("w"), dir.path().join("c"), "studio");
        let folder = dir.path().join("w/studio/Songs");
        std::fs::create_dir_all(&folder).unwrap();
        mobius_save::whole(folder.join("Song.md"), SONG).unwrap();
        let song = json!({ "version": 2, "tempo": 120, "bars": 1, "returns": [{ "id": "r", "volume": 1 }], "tracks": [
            { "id": "a", "name": "Lead", "instrument": "lead", "sends": { "r": 0.5 }, "clips": [{ "id": "c", "start": 0, "length": 4, "notes": [{ "pitch": 60, "start": 0, "length": 1, "velocity": 1 }] }] },
            { "id": "b", "name": "Lead", "instrument": "bass", "clips": [{ "id": "c", "start": 0, "length": 4, "notes": [{ "pitch": 40, "start": 0, "length": 1, "velocity": 1 }] }] },
            { "id": "q", "name": "Quiet", "instrument": "piano" }] });
        let made = m.call("renderStems", &[json!("Songs/Song.md"), json!("Song.wav"), song.clone()], &songs);
        assert_eq!(made["saved"], "Exports/Song stems", "{made}");
        let files: Vec<&str> = made["files"].as_array().unwrap().iter().map(|f| f["file"].as_str().unwrap()).collect();
        // The silent track has no stem; two tracks of one name are numbered.
        assert_eq!(files, ["Lead.wav", "Lead 2.wav", "Return A.wav", "Main.wav"]);
        let read = |f: &str| mobius_audio::wav::read(&std::fs::read(dir.path().join("w/Exports/Song stems").join(f)).unwrap()).unwrap();
        let (lead, main) = (read("Lead.wav"), read("Main.wav"));
        assert_eq!(lead.left.len(), main.left.len());
        assert!(lead.left.iter().any(|s| s.abs() > 0.01));
        // Again, into a new folder rather than over the first.
        assert_eq!(m.call("renderStems", &[json!("Songs/Song.md"), json!("Song.wav"), song.clone()], &songs)["saved"], "Exports/Song stems 2");
        // As FLAC: the same stems, each a FLAC file, the silent one still left out.
        let flac = m.call("renderStems", &[json!("Songs/Song.md"), json!("Song.wav"), song.clone(), json!("flac16")], &songs);
        let files: Vec<&str> = flac["files"].as_array().unwrap().iter().map(|f| f["file"].as_str().unwrap()).collect();
        assert_eq!(files, ["Lead.flac", "Lead 2.flac", "Return A.flac", "Main.flac"]);
        let main = std::fs::read(dir.path().join("w/Exports/Song stems 3/Main.flac")).unwrap();
        assert_eq!(&main[..4], b"fLaC");
        assert!(!dir.path().join("w/Exports/Song stems 3/Quiet.flac").exists());
        // The whole song as 24-bit WAV and as FLAC, named for their format.
        let wav = m.call("render", &[json!("Songs/Song.md"), json!("Song.wav"), song.clone(), json!("wav24")], &songs);
        assert_eq!(wav["saved"], "Exports/Song.wav", "{wav}");
        assert_eq!(mobius_audio::wav::read(&std::fs::read(dir.path().join("w/Exports/Song.wav")).unwrap()).unwrap().left.len(), lead.left.len());
        let flac = m.call("render", &[json!("Songs/Song.md"), json!("Song.wav"), song.clone(), json!("flac24")], &songs);
        assert_eq!(flac["saved"], "Exports/Song.flac", "{flac}");
        // And as MP3, at Live's 320 kbps: frames from the first byte.
        let mp3 = m.call("render", &[json!("Songs/Song.md"), json!("Song.mp3"), song.clone(), json!("mp3")], &songs);
        assert_eq!(mp3["saved"], "Exports/Song.mp3", "{mp3}");
        assert_eq!(std::fs::read(dir.path().join("w/Exports/Song.mp3")).unwrap()[0], 0xFF);
        // For a game: an Ogg that goes round, and one sound alone; of a song with nothing to hear, the reason.
        for (name, shape) in [("Song loop.ogg", "loop"), ("Song sound.ogg", "once")] {
            let ogg = m.call("render", &[json!("Songs/Song.md"), json!(name), song.clone(), json!("ogg"), json!(shape)], &songs);
            assert_eq!(ogg["saved"], format!("Exports/{name}"), "{ogg}");
            assert_eq!(&std::fs::read(dir.path().join("w/Exports").join(name)).unwrap()[..4], b"OggS");
        }
        let mut quiet = song;
        quiet["tracks"] = json!([]);
        let none = m.call("render", &[json!("Songs/Song.md"), json!("None.ogg"), quiet, json!("ogg"), json!("once")], &songs);
        assert!(none.to_string().contains("nothing to hear"), "{none}");
    }

    #[test]
    fn a_frozen_track_is_rendered_beside_the_song_and_played_from_its_file() {
        let m = music();
        let dir = tempfile::tempdir().unwrap();
        let songs = mobius_workspace::notes::Notes::in_folder(dir.path().join("w"), dir.path().join("c"), "studio");
        let folder = dir.path().join("w/studio/Songs");
        std::fs::create_dir_all(&folder).unwrap();
        mobius_save::whole(folder.join("Song.md"), SONG).unwrap();
        let mut song = json!({ "version": 2, "tempo": 120, "bars": 1, "tracks": [
            { "id": "a", "name": "Lead", "instrument": "lead", "clips": [{ "id": "c", "start": 0, "length": 4, "notes": [{ "pitch": 60, "start": 0, "length": 1, "velocity": 1 }] }],
              "slots": [null, { "bars": 1, "notes": [{ "pitch": 64, "start": 0, "length": 1, "velocity": 1 }] }] }] });
        let frozen = m.call("freeze", &[json!("Songs/Song.md"), json!("a"), song.clone()], &songs);
        assert_eq!(frozen["file"], "Samples/Processed/Freeze/Lead Freeze.wav", "{frozen}");
        // Each Session clip, two times round (38.1.4).
        assert_eq!(frozen["slots"], json!([null, "Samples/Processed/Freeze/Lead Freeze Clip 2.wav"]));
        let clip = mobius_audio::wav::read(&std::fs::read(folder.join("Samples/Processed/Freeze/Lead Freeze Clip 2.wav")).unwrap()).unwrap();
        assert_eq!(clip.left.len(), (4.0 * f64::from(RENDER_RATE)) as usize);
        assert_eq!(m.call("freeze", &[json!("Songs/Song.md"), json!("a"), song.clone()], &songs)["file"], "Samples/Processed/Freeze/Lead Freeze 2.wav");
        assert_eq!(m.call("freeze", &[json!("Songs/Song.md"), json!("nope"), song.clone()], &songs)["ok"], false);
        song["tracks"][0]["frozen"] = json!({ "file": "Samples/Processed/Freeze/Lead Freeze.wav", "slots": frozen["slots"] });
        let loaded = m.call("load", &[song, json!("Songs/Song.md")], &songs);
        assert_eq!(loaded["missing"], json!([]), "{loaded}");
        assert_eq!(lock(&m.song).as_ref().unwrap().sounds.len(), 2);
    }

    #[test]
    fn a_song_is_balanced_and_finished_by_listening_to_it() {
        let m = music();
        let dir = tempfile::tempdir().unwrap();
        let songs = mobius_workspace::notes::Notes::in_folder(dir.path().join("w"), dir.path().join("c"), "studio");
        let notes = |pitch: u8| json!([{ "start": 0, "length": 16, "notes": (0..16).map(|b| json!({ "pitch": pitch, "start": b, "length": 0.9, "velocity": 0.8 })).collect::<Vec<_>>() }]);
        let song = json!({ "version": 2, "tempo": 120, "bars": 4, "tracks": [
            { "id": "a", "instrument": "lead", "volume": 0.5, "clips": notes(60) }, { "id": "b", "instrument": "lead", "volume": 0.05, "clips": notes(67) }] });
        let path = json!("Songs/Song.json");
        let balanced = m.call("balance", &[path.clone(), song.clone(), json!({ "a": 0, "b": -3 })], &songs);
        let sets = balanced["tracks"].as_array().unwrap();
        assert_eq!(sets.len(), 2, "{balanced}");
        // The quiet one comes up against the other.
        assert!(sets[1]["by"].as_f64().unwrap() / sets[0]["by"].as_f64().unwrap() > 3.0, "{balanced}");
        let finished = m.call("finish", &[path.clone(), song.clone(), json!(-14), json!(-1), json!(0.08), json!([0, 8])], &songs);
        assert!((finished["made"]["lufs"].as_f64().unwrap() + 14.0).abs() < 0.5, "{finished}");
        assert!(finished["made"]["true_peak"].as_f64().unwrap() <= -0.9, "{finished}");
        // Its shape has a level for each beat.
        let shape = m.call("shape", &[path.clone(), song.clone()], &songs);
        assert_eq!(shape["loudness"].as_array().map(Vec::len), Some(16), "{shape}");
        // Nothing to hear, and nothing asked for, are said.
        let empty = json!({ "version": 2, "tempo": 120, "bars": 4, "tracks": [] });
        assert_eq!(m.call("finish", &[path.clone(), empty.clone(), json!(-14)], &songs)["ok"], false);
        assert_eq!(m.call("balance", &[path.clone(), empty, json!({})], &songs)["ok"], false);
        assert_eq!(m.call("finish", &[path, song], &songs)["ok"], false);
    }

    #[test]
    fn a_sound_brought_to_a_song_is_saved_in_its_samples_and_its_sampler_reads_it() {
        use base64::Engine as _;
        let m = music();
        let dir = tempfile::tempdir().unwrap();
        let songs = mobius_workspace::notes::Notes::in_folder(dir.path().join("w"), dir.path().join("c"), "studio");
        let folder = dir.path().join("w/studio/Songs");
        std::fs::create_dir_all(&folder).unwrap();
        mobius_save::whole(folder.join("Song.md"), SONG).unwrap();
        let mut wav = Vec::new();
        mobius_audio::wav::write(&mut wav, &[0.5; 4], &[0.5; 4], 48_000).unwrap();
        let data = base64::engine::general_purpose::STANDARD.encode(&wav);
        let saved = m.call("importSample", &[json!("Songs/Song.md"), json!("Kick.wav"), json!(data)], &songs);
        assert_eq!(saved["file"], "Samples/Kick.wav", "{saved}");
        assert_eq!(m.call("importSample", &[json!("Songs/Song.md"), json!("x.wav"), json!("aGVsbG8=")], &songs)["ok"], false);
        assert_eq!(m.call("samples", &[json!("Songs/Song.md")], &songs)["files"], json!(["Samples/Kick.wav"]));
        // A sampler track and a pad that name it have it read.
        let song = json!({ "version": 2, "tempo": 120, "bars": 1, "tracks": [
            { "id": "s", "kind": "sampler", "sampler": { "file": "Samples/Kick.wav" } },
            { "id": "d", "instrument": "drums", "pads": { "36": { "tune": 0, "decay": 1, "level": 1, "pan": 0, "sample": { "file": "Samples/Kick.wav" } } } }] });
        let loaded = m.call("load", &[song, json!("Songs/Song.md")], &songs);
        assert_eq!(loaded["missing"], json!([]), "{loaded}");
        assert_eq!(lock(&m.song).as_ref().unwrap().sounds.len(), 1);
    }

    #[test]
    fn recording_needs_an_armed_audio_track_and_ending_none_is_fine() {
        let m = music();
        let dir = tempfile::tempdir().unwrap();
        let songs = mobius_workspace::notes::Notes::in_folder(dir.path().join("w"), dir.path().join("c"), "studio");
        assert_eq!(m.call("record", &[json!(false)], &songs)["take"], Value::Null);
        assert_eq!(m.call("record", &[json!(true)], &songs)["ok"], false);
        m.call("load", &[json!({ "tempo": 120, "bars": 1, "tracks": [{ "id": "v", "kind": "audio" }, { "id": "k", "instrument": "piano" }] })], &songs);
        m.call("arm", &[json!("k")], &songs);
        assert_eq!(m.call("record", &[json!(true)], &songs)["ok"], false);
        // A MIDI track armed to record its input hears none: only audio tracks do.
        let none = m.call("armInputs", &[json!(["k"])], &songs);
        assert_eq!((none["ok"].clone(), none["input"].clone()), (json!(true), Value::Null), "{none}");
        assert!(none.get("inputProblem").is_none(), "{none}");
        let armed = m.call("armInputs", &[json!(["v", "k"])], &songs);
        assert_eq!(armed["ok"], true, "{armed}");
        // Inputs to choose from (none here off Windows and macOS); choosing one re-arms the armed tracks.
        assert!(m.call("inputs", &[], &songs)["inputs"].is_array());
        assert_eq!(m.call("useInput", &[json!("USB Mic")], &songs)["ok"], true);
        assert_eq!(m.call("inputs", &[], &songs)["using"], "USB Mic");
        m.call("useInput", &[Value::Null], &songs);
        // No song folder yet: nowhere to save the take.
        assert_eq!(m.call("record", &[json!(true)], &songs)["ok"], false);
        if cfg!(not(any(windows, target_os = "macos"))) {
            assert!(armed["inputProblem"].is_string(), "{armed}");
        }
        // Disarmed, the input closes.
        assert_eq!(m.call("armInputs", &[json!([])], &songs)["channels"], 0);
    }
}
