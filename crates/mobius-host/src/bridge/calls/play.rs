//! Calls from the window about Play, answered in its own part (crate::apps::play).
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn play_calls(&self, method: &str, args: &[Value]) -> Out {
        match method {
            // Whether somebody's lines can be made aloud here, and one of them made.
            "voiceReady" => return Ok(json!({ "ok": true, "ready": self.device_voice.ready(crate::sound::voice_local::NANO_MODEL) })),
            "voice" => return Ok(self.play_line(args).unwrap_or_else(|message| json!({ "ok": false, "message": message }))),
            _ => {}
        }
        Ok(self.play_app().call(method, args).unwrap_or_else(|| self.notes_call(&self.play, "mobius:play-changed", method, args)))
    }
    /// A line said in the voice somebody in a game has, on this computer, as the file the game keeps it in.
    fn play_line(&self, args: &[Value]) -> Result<Value, String> {
        use base64::Engine as _;
        let words = args.first().and_then(Value::as_str).unwrap_or_default();
        let voice: play_world::voices::Voice = serde_json::from_value(args.get(1).cloned().unwrap_or_default()).map_err(|e| format!("That is not a voice: {e}"))?;
        if let Some(wrong) = voice.wrong() { return Err(wrong) }
        if words.trim().is_empty() || words.chars().count() > play_world::voices::LONGEST { return Err("A line is one to 300 letters long.".to_owned()) }
        #[allow(clippy::cast_possible_truncation)]
        let wav = self.device_voice.say_at(words, &format!("nano:{}", voice.of), &voice.tune(), voice.pace as f32)?;
        let ogg = mobius_audio::export::spoken(&mobius_audio::wav::read(&wav)?)?;
        Ok(json!({ "ok": true, "file": voice.file(words), "base64": base64::engine::general_purpose::STANDARD.encode(ogg) }))
    }
}
