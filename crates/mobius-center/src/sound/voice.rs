//! Voice: listening (speech to text) and speaking (text to speech) with the services chosen in Settings, Voice. The
//! chat model's own server listens through `AgentService::transcribe`; this module talks to a speech server on this
//! computer in OpenAI's audio format (faster-whisper, Kokoro) and to ElevenLabs. Keys never leave the host: the window
//! sends sound or words and gets words or sound back.

use std::time::Duration;

use base64::Engine as _;
use serde_json::{Value, json};

/// The most words spoken in one go.
pub const MAX_SPEAK_CHARS: usize = 4000;

/// The text as it is said: each word or name in `rules` (the speakSayAs preference) replaced, as a whole word and in
/// any case, by how to say it. Longer words go first, so "New York" wins over "New".
pub fn say_as(text: &str, rules: &serde_json::Value) -> String {
    let mut pairs: Vec<(&str, &str)> = rules.as_array().into_iter().flatten().filter_map(|r| Some((r.get("word")?.as_str()?.trim(), r.get("say")?.as_str()?.trim()))).filter(|(w, s)| !w.is_empty() && !s.is_empty()).collect();
    if pairs.is_empty() {
        return text.to_owned();
    }
    pairs.sort_by_key(|(w, _)| std::cmp::Reverse(w.chars().count()));
    let rules: Vec<(Vec<char>, &str)> = pairs.iter().map(|(w, say)| (w.chars().map(|c| c.to_lowercase().next().unwrap_or(c)).collect(), *say)).collect();
    let chars: Vec<char> = text.chars().collect();
    let lower: Vec<char> = chars.iter().map(|c| c.to_lowercase().next().unwrap_or(*c)).collect();
    let word = |c: Option<&char>| c.is_some_and(|c| c.is_alphanumeric() || *c == '_');
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while i < chars.len() {
        let starts = i == 0 || !word(chars.get(i - 1)) || !word(chars.get(i));
        let hit = starts.then(|| rules.iter().find(|(w, _)| lower.get(i..i + w.len()) == Some(w.as_slice()) && (!word(chars.get(i + w.len() - 1)) || !word(chars.get(i + w.len()))))).flatten();
        match hit {
            Some((w, say)) => {
                out.push_str(say);
                i += w.len();
            }
            None => {
                out.push(chars[i]);
                i += 1;
            }
        }
    }
    out
}
/// ElevenLabs's own default voice (Rachel), when none is chosen.
const ELEVENLABS_VOICE: &str = "21m00Tcm4TlvDq8ikWAM";

fn failed(message: impl Into<String>) -> Value {
    json!({ "ok": false, "error": message.into() })
}

fn http() -> ureq::Agent {
    ureq::Agent::config_builder()
        .max_redirects(0)
        .http_status_as_error(false)
        .timeout_connect(Some(Duration::from_secs(8)))
        .timeout_global(Some(Duration::from_secs(90)))
        .build()
        .into()
}

/// A recording as a form, the way both OpenAI's format and ElevenLabs take it.
fn form(fields: &[(&str, &str)], bytes: &[u8], mime: &str) -> (String, Vec<u8>) {
    let boundary = format!("----mobius{:x}", bytes.len() ^ 0x5eed_4321);
    let ext = mime.split('/').nth(1).unwrap_or("webm");
    let mut body = Vec::new();
    for (name, value) in fields {
        body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n").as_bytes());
    }
    body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"speech.{ext}\"\r\nContent-Type: {mime}\r\n\r\n").as_bytes());
    body.extend_from_slice(bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    (format!("multipart/form-data; boundary={boundary}"), body)
}

fn text_from(response: &mut ureq::http::Response<ureq::Body>, who: &str) -> Value {
    let status = response.status().as_u16();
    if status == 401 || status == 403 {
        return failed(format!("{who} did not accept the key."));
    }
    if !(200..300).contains(&status) {
        return failed(format!("{who} did not accept the recording ({status})."));
    }
    let parsed = response.body_mut().with_config().limit(1024 * 1024).read_to_string().ok().and_then(|t| serde_json::from_str::<Value>(&t).ok());
    let Some(text) = parsed.as_ref().and_then(|p| p.get("text")).and_then(Value::as_str) else { return failed(format!("{who} answered with something Mobius could not read.")) };
    let text: String = text.trim().chars().take(5000).collect();
    if text.is_empty() { failed("No speech was heard.") } else { json!({ "ok": true, "text": text }) }
}

/// Listening with a speech server on this computer, in OpenAI's audio format.
pub fn transcribe_local(base: &str, model: &str, bytes: &[u8], mime: &str) -> Value {
    let (kind, body) = form(&[("model", model), ("response_format", "json")], bytes, mime);
    match http().post(&format!("{}/audio/transcriptions", base.trim_end_matches('/'))).header("content-type", kind).send(&body[..]) {
        Ok(mut r) => text_from(&mut r, "The speech server on this computer"),
        Err(_) => failed(format!("Mobius could not reach the speech server at {base}.")),
    }
}

/// Listening with ElevenLabs. A Whisper model name means ElevenLabs's own model.
pub fn transcribe_elevenlabs(base: &str, key: &str, model: &str, bytes: &[u8], mime: &str) -> Value {
    let model = if model.starts_with("whisper") { "scribe_v1" } else { model };
    let (kind, body) = form(&[("model_id", model)], bytes, mime);
    match http().post(&format!("{}/speech-to-text", base.trim_end_matches('/'))).header("content-type", kind).header("xi-api-key", key).send(&body[..]) {
        Ok(mut r) => text_from(&mut r, "ElevenLabs"),
        Err(_) => failed("Mobius could not reach ElevenLabs."),
    }
}

fn audio_from(response: &mut ureq::http::Response<ureq::Body>, who: &str) -> Value {
    let status = response.status().as_u16();
    if status == 401 || status == 403 {
        return failed(format!("{who} did not accept the key."));
    }
    if !(200..300).contains(&status) {
        return failed(format!("{who} could not speak that ({status})."));
    }
    let kind = response.headers().get("content-type").and_then(|v| v.to_str().ok()).map(|v| v.split(';').next().unwrap_or("").trim().to_owned()).filter(|v| v.starts_with("audio/")).unwrap_or_else(|| "audio/mpeg".to_owned());
    let Ok(bytes) = response.body_mut().with_config().limit(25 * 1024 * 1024).read_to_vec() else { return failed(format!("{who} answered with something Mobius could not play.")) };
    if bytes.is_empty() {
        return failed(format!("{who} sent no sound."));
    }
    json!({ "ok": true, "audio": format!("data:{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)) })
}

/// Speaking with a speech server on this computer, in OpenAI's audio format.
pub fn speak_local(base: &str, model: &str, voice: &str, text: &str, speed: f32) -> Value {
    let body = json!({ "model": model, "input": text, "voice": if voice.is_empty() { "af_heart" } else { voice }, "response_format": "mp3", "speed": speed.clamp(0.25, 4.0) });
    match http().post(&format!("{}/audio/speech", base.trim_end_matches('/'))).header("content-type", "application/json").send(body.to_string().as_bytes()) {
        Ok(mut r) => audio_from(&mut r, "The speech server on this computer"),
        Err(_) => failed(format!("Mobius could not reach the speech server at {base}.")),
    }
}

/// Speaking with ElevenLabs. Its voices are ids; a Kokoro model name means ElevenLabs's own model.
/// ElevenLabs takes speeds from 0.7 to 1.2 only.
pub fn speak_elevenlabs(base: &str, key: &str, model: &str, voice: &str, text: &str, speed: f32) -> Value {
    let voice = if voice.is_empty() { ELEVENLABS_VOICE } else { voice };
    let model = if model == "kokoro" || model.is_empty() { "eleven_multilingual_v2" } else { model };
    let mut body = json!({ "text": text, "model_id": model });
    // Only a changed pace is sent: the voice's own settings stay as its owner saved them otherwise.
    if (speed - 1.0).abs() > 0.01 {
        body["voice_settings"] = json!({ "speed": speed.clamp(0.7, 1.2) });
    }
    let url = format!("{}/text-to-speech/{}", base.trim_end_matches('/'), urlencode(voice));
    match http().post(&url).header("content-type", "application/json").header("accept", "audio/mpeg").header("xi-api-key", key).send(body.to_string().as_bytes()) {
        Ok(mut r) => audio_from(&mut r, "ElevenLabs"),
        Err(_) => failed("Mobius could not reach ElevenLabs."),
    }
}

fn urlencode(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// Whether the chat model's server may turn speech into text. The window says why not, from the same list
/// (settings/voice-status.ts, `chatCannotListen`).
#[must_use]
pub fn chat_may_listen(address: &str) -> bool {
    let address = address.trim().to_lowercase();
    let own_llama = ["http://", "https://"].iter().filter_map(|s| address.strip_prefix(s)).any(|a| ["127.0.0.1:8080", "localhost:8080"].iter().any(|h| a.strip_prefix(h).is_some_and(|rest| !rest.starts_with(|c: char| c.is_alphanumeric()))));
    !(address.is_empty() || address.contains("anthropic.com") || address.starts_with("claude-code://") || address.starts_with("chatgpt://") || own_llama)
}

/// The services to try for a job, in order: the chosen one, then its fallback, without "off" or a repeat.
#[must_use]
pub fn order<'a>(first: &'a str, fallback: &'a str) -> Vec<&'a str> {
    let mut out = Vec::new();
    for s in [first, fallback] {
        if s != "off" && !out.contains(&s) {
            out.push(s);
        }
    }
    out
}

#[cfg(test)]
mod say_as_tests {
    use super::say_as;
    use serde_json::json;

    #[test]
    fn words_are_said_as_set_whole_and_in_any_case() {
        let rules = json!([{ "word": "Nguyen", "say": "Win" }, { "word": "SQL", "say": "sequel" }, { "word": "New York", "say": "Noo York" }, { "word": "New", "say": "Gnu" }]);
        assert_eq!(say_as("Ask nguyen about the SQL query in New York.", &rules), "Ask Win about the sequel query in Noo York.");
        assert_eq!(say_as("SQLite is new", &rules), "SQLite is Gnu", "only whole words");
        assert_eq!(say_as("C++ and .NET", &json!([{ "word": "C++", "say": "C plus plus" }, { "word": ".NET", "say": "dot net" }])), "C plus plus and dot net");
        assert_eq!(say_as("unchanged", &json!([])), "unchanged");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_order_is_the_choice_then_its_fallback_never_off_never_twice() {
        assert_eq!(order("local", "elevenlabs"), ["local", "elevenlabs"]);
        assert_eq!(order("chat", "chat"), ["chat"]);
        assert_eq!(order("off", "local"), ["local"]);
        assert!(order("off", "off").is_empty());
    }

    #[test]
    fn servers_that_never_turn_speech_into_text_are_known() {
        for no in ["", " ", "https://api.anthropic.com/v1", "claude-code://subscription", "chatgpt://subscription", "http://127.0.0.1:8080/v1", "http://localhost:8080"] {
            assert!(!chat_may_listen(no), "{no}");
        }
        for yes in ["https://api.openai.com/v1", "http://127.0.0.1:8000/v1", "http://127.0.0.1:80801/v1"] {
            assert!(chat_may_listen(yes), "{yes}");
        }
    }

    #[test]
    fn a_voice_id_is_safe_in_the_address() {
        assert_eq!(urlencode("a b/../c"), "a%20b%2F..%2Fc");
    }
}
