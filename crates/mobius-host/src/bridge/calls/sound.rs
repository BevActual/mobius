//! Calls from the window about voices, listening and meetings.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn sound_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        match (namespace, method) {
            // Settings, Voice: try the server chosen for listening or speaking, as it is set now.
            ("voice", "test") => Ok(self.voice_test(arg(0).as_str().unwrap_or(""))),
            // Settings, Voice, this computer: whether a speech server answers at the saved address. Nothing is installed.
            ("voice", "local") => Ok(self.voice_local(arg(0).as_str().unwrap_or(""))),
            // Settings, Voice, this computer (free): the program and the chosen model, downloaded and checked against
            // their pinned SHA-256s. Remove takes them all off again.
            // Making sounds on this computer (sound_local.rs): set up from Music's Make place.
            ("sound", "status") => Ok(self.device_sound.status()),
            ("sound", "setup") => Ok(self.device_sound.setup()),
            ("sound", "cancel") => Ok(self.device_sound.cancel()),
            ("sound", "remove") => Ok(self.device_sound.remove()),
            ("sound", "loopStatus") => Ok(self.device_loop.status()),
            ("sound", "loopSetup") => Ok(self.device_loop.setup()),
            ("sound", "loopCancel") => Ok(self.device_loop.cancel()),
            ("sound", "loopRemove") => Ok(self.device_loop.remove()),
            ("sound", "stemsStatus") => Ok(self.device_stems.status()),
            ("sound", "stemsSetup") => Ok(self.device_stems.setup()),
            ("sound", "stemsCancel") => Ok(self.device_stems.cancel()),
            ("sound", "stemsRemove") => Ok(self.device_stems.remove()),
            ("sound", "voiceStatus") => Ok(self.device_singer.status()),
            ("sound", "voiceSetup") => Ok(self.device_singer.setup()),
            ("sound", "voiceCancel") => Ok(self.device_singer.cancel()),
            ("sound", "voiceRemove") => Ok(self.device_singer.remove()),
            ("sound", "singStatus") => Ok(self.device_sing.status()),
            ("sound", "singSetup") => Ok(self.device_sing.setup()),
            ("sound", "singCancel") => Ok(self.device_sing.cancel()),
            ("sound", "singRemove") => Ok(self.device_sing.remove()),
            // Settings, AI model, Hearing, on this computer (docs/design/audio-understanding.md).
            ("sound", "listeningStatus") => Ok(self.device_listener.status()),
            ("sound", "listeningSetup") => Ok(self.device_listener.setup()),
            ("sound", "listeningCancel") => Ok(self.device_listener.cancel()),
            ("sound", "listeningRemove") => Ok(self.device_listener.remove()),
            ("voice", "deviceStatus") if arg(0) == "studio" => Ok(self.device_studio.status()),
            ("voice", "deviceSetup") if arg(0) == "studio" => Ok(self.device_studio.setup()),
            ("voice", "deviceRemove") if arg(0) == "studio" => Ok(self.device_studio.remove()),
            ("voice", "deviceCancel") if arg(0) == "studio" => Ok(self.device_studio.cancel()),
            ("voice", "deviceStatus") => Ok(self.device_voice.status(&self.listen_model(arg(0).as_str()))),
            ("voice", "deviceSetup") => Ok(self.device_voice.setup(&self.listen_model(arg(0).as_str()))),
            ("voice", "deviceRemove") => Ok(self.device_voice.remove(&self.listen_model(arg(0).as_str()))),
            // Notes, Record a meeting: the microphone heard here, in parts. Each part is written down with whoever is
            // chosen for listening when the window asks, and its file deleted then.
            ("meeting", "available") => Ok(self.meetings.available()),
            ("meeting", "start") => Ok(self.meetings.start(arg(0).as_u64())),
            ("meeting", "stop") => Ok(self.meetings.stop()),
            ("meeting", "cancel") => Ok(self.meetings.cancel()),
            ("meeting", "transcribe") => Ok(match self.meetings.take(arg(0).as_u64().unwrap_or(u64::MAX)) {
                Ok((wav, start, seconds)) => crate::apps::notes::meeting::in_meeting(self.listen(&wav, "audio/wav", Some(&self.meetings.number().to_string())), start, seconds),
                Err(error) => json!({ "ok": false, "error": error }),
            }),
            // Read words aloud with the service chosen for speaking: the window gets the sound, never a key.
            ("voice", "speak") => Ok(self.speak(arg(0).as_str().unwrap_or(""))),
            // Talk was turned on: the models on this computer load now, so the first answer isn't kept waiting for them.
            ("voice", "warm") => Ok(self.warm_voice()),
            // Settings, Voice box: a voice from a description, as settings for the window to save (nothing is saved here).
            ("voice", "design") => Ok(crate::sound::voice_design::design(&arg(0).as_str().unwrap_or("").chars().take(400).collect::<String>())),
            // The voice in use, changed by saying so: its voice box and speed now, and the new ones back.
            ("voice", "change") => Ok(crate::sound::voice_design::change(&arg(0).as_str().unwrap_or("").chars().take(400).collect::<String>(), &arg(1), arg(2).as_f64().unwrap_or(1.0))),
            // A new voice made from a description by the voice designer.
            ("voice", "make") => Ok(self.device_voice.make_voice(&arg(0).as_str().unwrap_or("").chars().take(400).collect::<String>())),
            // A voice from the person's own recording, and forgetting one made here.
            ("voice", "fromRecording") => Ok(match base64::Engine::decode(&base64::engine::general_purpose::STANDARD, arg(0).as_str().unwrap_or("")) {
                Ok(wav) => self.device_voice.voice_from(&wav),
                Err(_) => json!({ "ok": false, "error": "The recording did not arrive whole." }),
            }),
            // A line heard in a voice that isn't kept yet, such as a blend for a new singer.
            ("voice", "say") => Ok(match self.device_voice.say(&arg(0).as_str().unwrap_or("").chars().take(300).collect::<String>(), arg(1).as_str().unwrap_or(""), &arg(2)) {
                Ok(wav) => json!({ "ok": true, "audio": format!("data:audio/wav;base64,{}", base64::Engine::encode(&base64::engine::general_purpose::STANDARD, wav)) }),
                Err(e) => json!({ "ok": false, "error": e }),
            }),
            ("voice", "forget") => Ok(self.device_voice.forget_voice(arg(0).as_str().unwrap_or(""))),
            _ => not_listed(namespace, method),
        }
    }
}
