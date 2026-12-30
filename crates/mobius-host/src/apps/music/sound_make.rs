//! Making a sound from words (docs/design/sample-generation.md): Music's Make place asks a sound server on this
//! computer for takes and keeps each as a WAV in the song's `Samples/Made` folder, with its words and seed beside it
//! in `<take>.json`. The server speaks openmoss's `moss-tts-server` API with MOSS-SoundEffect v2.0 loaded (Apache-2.0):
//! `POST /sfx` with `{ prompt, seconds, seed }`, answered with the WAV itself. Until Mobius's own `mobius-sound`
//! add-on starts one, the address is the person's (`soundUrl` in Preferences); `MOBIUS_SOUND_URL` stands in for it
//! when set, as the tests do.

use serde_json::{Value, json};
use std::io::Read;
use std::path::Path;
use std::time::Duration;

/// The longest take MOSS-SoundEffect makes, and the most takes asked for at once.
pub const MAX_SECONDS: f64 = 30.0;
pub const MAX_TAKES: u64 = 4;
/// A take can take a while on a slow graphics card: 100 steps of two passes each.
const TAKE_TIMEOUT: Duration = Duration::from_secs(300);

/// What was asked for: the words, each take's length, how many takes, and the first take's seed (each next take
/// adds one, so a set can be made again).
#[derive(Debug, Clone, PartialEq)]
pub struct Ask {
    pub prompt: String,
    pub seconds: f64,
    pub takes: u64,
    pub seed: u64,
}

impl Ask {
    /// Reads `{ prompt, seconds, takes, seed }`, keeping each within what the model makes.
    pub fn of(v: &Value) -> Result<Self, String> {
        let prompt = v["prompt"].as_str().map(str::trim).unwrap_or("");
        if prompt.is_empty() {
            return Err("Say what the sound is.".into());
        }
        if prompt.chars().count() > 500 || prompt.chars().any(char::is_control) {
            return Err("Keep the words under 500 characters, on one line.".into());
        }
        let seconds = v["seconds"].as_f64().filter(|s| s.is_finite()).unwrap_or(4.0).clamp(0.5, MAX_SECONDS);
        let takes = v["takes"].as_u64().unwrap_or(1).clamp(1, MAX_TAKES);
        let seed = v["seed"].as_u64().unwrap_or(1);
        Ok(Self { prompt: prompt.to_owned(), seconds, takes, seed })
    }
}

/// The server's address: the stand-in when one is set, otherwise the person's.
#[must_use]
pub fn address(preference: &str) -> String {
    std::env::var("MOBIUS_SOUND_URL").ok().filter(|u| !u.is_empty()).unwrap_or_else(|| preference.to_owned()).trim_end_matches('/').to_owned()
}

/// Where Make sends its takes: the stand-in when one is set (tests), Mobius's own server when it's set up, otherwise
/// the address in Preferences. Err when the add-on is set up but its server would not start.
pub fn address_on(device: &crate::sound::sound_local::DeviceSound, preference: &str) -> Result<String, String> {
    if std::env::var("MOBIUS_SOUND_URL").is_ok_and(|u| !u.is_empty()) {
        return Ok(address(preference));
    }
    match device.url() {
        Some(url) => url,
        None => Ok(address(preference)),
    }
}

/// Makes the takes and saves them in `folder`/Samples/Made, named from the words. Answers `{ ok, files }`, or
/// `{ ok: false, message, setup }` with `setup` true when no server answered, so the window can offer the address.
pub fn make(url: &str, folder: &Path, ask: &Ask) -> Value {
    if url.is_empty() {
        return json!({ "ok": false, "setup": true, "message": "No sound server is set up yet." });
    }
    let http: ureq::Agent = ureq::Agent::config_builder()
        .max_redirects(0)
        .http_status_as_error(false)
        .timeout_connect(Some(Duration::from_secs(4)))
        .timeout_global(Some(TAKE_TIMEOUT))
        .build()
        .into();
    let dir = folder.join("Samples").join("Made");
    let stem = mobius_audio::record::file_stem(&stem_of(&ask.prompt), "Sound");
    let mut files = Vec::new();
    for k in 0..ask.takes {
        let seed = ask.seed.wrapping_add(k);
        let body = json!({ "prompt": ask.prompt, "seconds": ask.seconds, "seed": seed, "response_format": "wav" });
        let mut answer = match http.post(&format!("{url}/sfx")).header("Content-Type", "application/json").send(body.to_string()) {
            Ok(a) => a,
            Err(_) if files.is_empty() => return json!({ "ok": false, "setup": true, "message": format!("No sound server answered at {url}.") }),
            Err(e) => return json!({ "ok": false, "files": files, "message": format!("The sound server stopped answering after {} of {} takes: {e}", files.len(), ask.takes) }),
        };
        let status = answer.status().as_u16();
        let mut bytes = Vec::new();
        let read = answer.body_mut().as_reader().take(mobius_audio::wav::MAX_READ as u64 + 1).read_to_end(&mut bytes);
        if status != 200 {
            let why = String::from_utf8_lossy(&bytes[..bytes.len().min(300)]).trim().to_owned();
            return json!({ "ok": false, "files": files, "message": if why.is_empty() { format!("The sound server said {status}.") } else { format!("The sound server said {status}: {why}") } });
        }
        if read.is_err() || bytes.len() > mobius_audio::wav::MAX_READ {
            return json!({ "ok": false, "files": files, "message": "The sound did not arrive whole." });
        }
        if let Err(why) = mobius_audio::wav::read(&bytes) {
            return json!({ "ok": false, "files": files, "message": format!("The sound server did not send a WAV ({why}).") });
        }
        match save(&dir, &stem, &bytes, &json!({ "prompt": ask.prompt, "seconds": ask.seconds, "seed": seed, "model": "MOSS-SoundEffect v2.0" })) {
            Ok(file) => files.push(format!("Samples/Made/{file}")),
            Err(e) => return json!({ "ok": false, "files": files, "message": e }),
        }
    }
    json!({ "ok": true, "files": files })
}

/// A file name from the words: as many whole words as fit in 40 characters.
pub(crate) fn stem_of(prompt: &str) -> String {
    let mut stem = String::new();
    for word in prompt.split_whitespace() {
        let longer = if stem.is_empty() { word.to_owned() } else { format!("{stem} {word}") };
        if longer.chars().count() > 40 {
            break;
        }
        stem = longer;
    }
    if stem.is_empty() { prompt.chars().take(40).collect() } else { stem }
}

/// Writes `<stem>.wav`, or `<stem> 2.wav` and on, never over a file there, with what made it in `<file>.json`.
pub(crate) fn save(dir: &Path, stem: &str, bytes: &[u8], about: &Value) -> Result<String, String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("The Made folder could not be made: {e}"))?;
    for n in 1u32.. {
        let file = if n == 1 { format!("{stem}.wav") } else { format!("{stem} {n}.wav") };
        match std::fs::OpenOptions::new().write(true).create_new(true).open(dir.join(&file)) {
            Ok(mut out) => {
                std::io::Write::write_all(&mut out, bytes).map_err(|e| format!("The sound could not be saved: {e}"))?;
                // What made it, so the same take can be asked for again; losing it loses nothing else.
                let _ = mobius_save::whole(dir.join(format!("{file}.json")), about.to_string());
                return Ok(file);
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(format!("The sound could not be saved: {e}")),
        }
    }
    Err("The sound could not be saved.".into())
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;

    /// A stand-in server: answers each request with `answer(body)`, and keeps the bodies it was sent.
    fn serve(answers: usize, answer: fn(&Value) -> (u16, Vec<u8>)) -> (String, std::sync::mpsc::Receiver<Value>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            for stream in listener.incoming().take(answers) {
                let mut stream = stream.unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut length = 0;
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if line.trim().is_empty() { break; }
                    if let Some(v) = line.to_ascii_lowercase().strip_prefix("content-length:") { length = v.trim().parse().unwrap(); }
                }
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                let body: Value = serde_json::from_slice(&body).unwrap();
                let (status, out) = answer(&body);
                let _ = tx.send(body);
                write!(stream, "HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", out.len()).unwrap();
                stream.write_all(&out).unwrap();
            }
        });
        (url, rx)
    }

    fn tone(_: &Value) -> (u16, Vec<u8>) {
        let left: Vec<f32> = (0..4800).map(|i| (i as f32 * 0.05).sin() * 0.5).collect();
        let mut bytes = Vec::new();
        mobius_audio::wav::write(&mut bytes, &left, &left, 48_000).unwrap();
        (200, bytes)
    }

    #[test]
    fn reads_the_ask_within_what_the_model_makes() {
        let a = Ask::of(&json!({ "prompt": "  rain on a tin roof ", "seconds": 90, "takes": 9 })).unwrap();
        assert_eq!(a, Ask { prompt: "rain on a tin roof".into(), seconds: MAX_SECONDS, takes: MAX_TAKES, seed: 1 });
        assert!(Ask::of(&json!({ "prompt": " " })).is_err());
        assert!(Ask::of(&json!({ "prompt": "a\nb" })).is_err());
    }

    #[test]
    fn keeps_each_take_with_what_made_it() {
        let (url, sent) = serve(2, tone);
        let dir = tempfile::tempdir().unwrap();
        let done = make(&url, dir.path(), &Ask { prompt: "a deep dusty kick drum with a long tail".into(), seconds: 2.0, takes: 2, seed: 7 });
        assert_eq!(done["ok"], true, "{done}");
        assert_eq!(done["files"], json!(["Samples/Made/a deep dusty kick drum with a long tail.wav", "Samples/Made/a deep dusty kick drum with a long tail 2.wav"]));
        let first = sent.recv().unwrap();
        assert_eq!((first["prompt"].as_str(), first["seconds"].as_f64(), first["seed"].as_u64()), (Some("a deep dusty kick drum with a long tail"), Some(2.0), Some(7)));
        assert_eq!(sent.recv().unwrap()["seed"], 8);
        let about: Value = serde_json::from_str(&std::fs::read_to_string(dir.path().join("Samples/Made/a deep dusty kick drum with a long tail 2.wav.json")).unwrap()).unwrap();
        assert_eq!(about["seed"], 8);
        // The takes are samples of the song like any other.
        assert_eq!(mobius_audio::sample::list(dir.path()).len(), 2);
    }

    #[test]
    fn says_what_went_wrong() {
        let dir = tempfile::tempdir().unwrap();
        let ask = Ask { prompt: "thunder".into(), seconds: 1.0, takes: 1, seed: 1 };
        assert_eq!(make("", dir.path(), &ask)["setup"], true);
        // Nothing listening there.
        let closed = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
        assert_eq!(make(&format!("http://{closed}"), dir.path(), &ask)["setup"], true);
        let (url, _) = serve(1, |_| (400, b"seconds must be > 0".to_vec()));
        assert_eq!(make(&url, dir.path(), &ask)["message"], "The sound server said 400: seconds must be > 0");
        let (url, _) = serve(1, |_| (200, b"not audio".to_vec()));
        assert!(make(&url, dir.path(), &ask)["message"].as_str().unwrap().starts_with("The sound server did not send a WAV"));
        assert!(mobius_audio::sample::list(dir.path()).is_empty());
    }
}
