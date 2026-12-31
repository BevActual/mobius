//! Making a loop from words (docs/design/sample-generation.md, step 4): Music's Make place asks a loop server on this
//! computer for takes in the song's tempo, key and time signature, cuts each to the bars asked for so it loops in
//! time, and keeps it as a WAV in the song's `Samples/Made` folder with what made it beside it, as Make does for
//! sounds. The server is acestep.cpp's `ace-server` with ACE-Step 1.5 loaded (both MIT). Its jobs are asynchronous
//! (its docs/ARCHITECTURE.md, "ace-server reference"): `POST /lm` turns the words and the song's tempo, key and
//! signature into a full request, `POST /synth` renders that, and each answers a job id that `GET /job?id=N` reports
//! on until `GET /job?id=N&result=1` gives the result. Until Mobius's own add-on starts one, the address is the
//! person's (`loopUrl` in Preferences); `MOBIUS_LOOP_URL` stands in for it when set, as the tests do.

use serde_json::{Value, json};
use std::io::Read;
use std::path::Path;
use std::time::{Duration, Instant};

/// The most bars and takes asked for at once: a loop, and a part (a stretch of the arrangement, made once through).
pub const MAX_BARS: u64 = 16;
pub const MAX_PART_BARS: u64 = 64;
pub const MAX_TAKES: u64 = 4;
/// ACE-Step makes at least 10 seconds and at most 10 minutes.
const SHORTEST: f64 = 10.0;
const LONGEST: f64 = 600.0;
/// A job can wait behind others and take a while on a slow graphics card.
const JOB_TIMEOUT: Duration = Duration::from_secs(600);
const POLL: Duration = Duration::from_millis(500);

/// What was asked for: the words, the song's tempo, key and time signature, how many bars, how many takes, and the
/// first take's seed (each next take adds one, so a set can be made again).
#[derive(Debug, Clone, PartialEq)]
pub struct LoopAsk {
    pub prompt: String,
    pub tempo: u64,
    pub key: String,
    pub signature: (u64, u64),
    pub bars: u64,
    pub takes: u64,
    pub seed: u64,
    /// A part for the arrangement: made once through at its length rather than as a loop played over.
    pub part: bool,
}

impl LoopAsk {
    /// Reads `{ prompt, tempo, key, signature: [num, unit], bars, takes, seed }`, keeping each within what the model
    /// makes.
    pub fn of(v: &Value) -> Result<Self, String> {
        let prompt = v["prompt"].as_str().map(str::trim).unwrap_or("");
        if prompt.is_empty() {
            return Err("Say what the loop is.".into());
        }
        if prompt.chars().count() > 500 || prompt.chars().any(char::is_control) {
            return Err("Keep the words under 500 characters, on one line.".into());
        }
        let tempo = v["tempo"].as_f64().filter(|t| t.is_finite()).unwrap_or(120.0).round().clamp(30.0, 300.0) as u64;
        // ACE-Step's keys are written "C major", "F# minor"; one it can't read is left for it to choose.
        let key = v["key"].as_str().map(str::trim).filter(|k| is_key(k)).unwrap_or("").to_owned();
        let num = v["signature"][0].as_u64().unwrap_or(4).clamp(1, 16);
        let unit = v["signature"][1].as_u64().filter(|u| [2, 4, 8, 16].contains(u)).unwrap_or(4);
        let part = v["part"].as_bool().unwrap_or(false);
        let bars = v["bars"].as_u64().unwrap_or(4).clamp(1, if part { MAX_PART_BARS } else { MAX_BARS });
        let takes = v["takes"].as_u64().unwrap_or(1).clamp(1, MAX_TAKES);
        let seed = v["seed"].as_u64().unwrap_or(1);
        Ok(Self { prompt: prompt.to_owned(), tempo, key, signature: (num, unit), bars, takes, seed, part })
    }

    /// How long the loop is: its bars of beats at the song's tempo (a beat is a quarter note, so 6/8 is three).
    #[must_use]
    pub fn seconds(&self) -> f64 {
        let (num, unit) = self.signature;
        self.bars as f64 * num as f64 * 4.0 / unit as f64 * 60.0 / self.tempo as f64
    }

    /// How long a take to ask for: the loop played over as many times as reach ACE-Step's shortest, so the music
    /// runs in whole loops and the first is cut from it.
    #[must_use]
    pub fn asked_seconds(&self) -> f64 {
        let once = self.seconds();
        if self.part {
            // A part is made once through, at least as long as ACE-Step makes, and cut to its bars.
            return once.clamp(SHORTEST, LONGEST);
        }
        (once * (SHORTEST / once).ceil().max(1.0)).min(LONGEST)
    }
}

pub(crate) fn is_key(k: &str) -> bool {
    let mut parts = k.split(' ');
    let (Some(note), Some(scale), None) = (parts.next(), parts.next(), parts.next()) else { return false };
    let mut c = note.chars();
    matches!(c.next(), Some('A'..='G')) && matches!(c.as_str(), "" | "#" | "b") && matches!(scale, "major" | "minor")
}

/// The server's address: the stand-in when one is set, otherwise the person's.
#[must_use]
pub fn address(preference: &str) -> String {
    std::env::var("MOBIUS_LOOP_URL").ok().filter(|u| !u.is_empty()).unwrap_or_else(|| preference.to_owned()).trim_end_matches('/').to_owned()
}

/// Where Make sends its loops: the stand-in when one is set (tests), Mobius's own loop server when it's set up,
/// otherwise the address in Preferences.
pub fn address_on(device: &crate::sound::sound_local::DeviceSound, preference: &str) -> Result<String, String> {
    if std::env::var("MOBIUS_LOOP_URL").is_ok_and(|u| !u.is_empty()) {
        return Ok(address(preference));
    }
    match device.url() {
        Some(url) => url,
        None => Ok(address(preference)),
    }
}

/// Why a step failed: `setup` when no server answered at all, so the window can offer the address.
pub(crate) struct Failed {
    pub(crate) message: String,
    pub(crate) setup: bool,
}

pub(crate) fn failed(message: impl Into<String>) -> Failed {
    Failed { message: message.into(), setup: false }
}

/// One ace-server job: submitted, waited for, and its result with its content type.
pub(crate) fn job(http: &ureq::Agent, url: &str, path: &str, body: &Value) -> Result<(String, Vec<u8>), Failed> {
    job_of(http, url, path, "application/json", body.to_string().into_bytes())
}

/// A job whose body is sent as given, such as a multipart form with the source audio.
fn job_of(http: &ureq::Agent, url: &str, path: &str, kind: &str, body: Vec<u8>) -> Result<(String, Vec<u8>), Failed> {
    let mut answer = http
        .post(&format!("{url}{path}"))
        .header("Content-Type", kind)
        .send(body)
        .map_err(|_| Failed { message: format!("No loop server answered at {url}."), setup: true })?;
    let status = answer.status().as_u16();
    let text = answer.body_mut().read_to_string().unwrap_or_default();
    if status != 200 {
        return Err(failed(said(status, &text)));
    }
    let id = serde_json::from_str::<Value>(&text).ok().and_then(|v| v["id"].as_str().map(str::to_owned).or_else(|| v["id"].as_u64().map(|n| n.to_string())));
    let Some(id) = id.filter(|id| id.chars().all(|c| c.is_ascii_alphanumeric())) else {
        return Err(failed("The loop server did not say which job it started."));
    };
    let started = Instant::now();
    loop {
        let mut poll = http.get(&format!("{url}/job?id={id}")).call().map_err(|e| failed(format!("The loop server stopped answering: {e}")))?;
        let v: Value = serde_json::from_str(&poll.body_mut().read_to_string().unwrap_or_default()).unwrap_or(Value::Null);
        match v["status"].as_str() {
            Some("done") => break,
            Some("failed") => return Err(failed(format!("The loop server could not make it{}.", v["error"].as_str().map(|e| format!(": {e}")).unwrap_or_default()))),
            Some("cancelled") => return Err(failed("The loop was stopped on the loop server.")),
            _ if started.elapsed() > JOB_TIMEOUT => return Err(failed("The loop server took too long.")),
            _ => std::thread::sleep(POLL),
        }
    }
    let mut result = http.get(&format!("{url}/job?id={id}&result=1")).call().map_err(|e| failed(format!("The loop server stopped answering: {e}")))?;
    let status = result.status().as_u16();
    let kind = result.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_owned();
    let mut bytes = Vec::new();
    let read = result.body_mut().as_reader().take(mobius_audio::wav::MAX_READ as u64 + 1).read_to_end(&mut bytes);
    if status != 200 {
        return Err(failed(said(status, &String::from_utf8_lossy(&bytes))));
    }
    if read.is_err() || bytes.len() > mobius_audio::wav::MAX_READ {
        return Err(failed("The loop did not arrive whole."));
    }
    Ok((kind, bytes))
}

fn said(status: u16, text: &str) -> String {
    // Errors come as {"error": "..."}; anything else is shown as sent, cut short.
    let why = serde_json::from_str::<Value>(text).ok().and_then(|v| v["error"].as_str().map(str::to_owned)).unwrap_or_else(|| text.chars().take(300).collect());
    let why = why.trim();
    if why.is_empty() { format!("The loop server said {status}.") } else { format!("The loop server said {status}: {why}") }
}

/// The audio in a synth result: a multipart/mixed answer holds one audio part and one latent part per take; a plain
/// one is the audio itself.
pub(crate) fn audio_of(kind: &str, bytes: &[u8]) -> Option<Vec<u8>> {
    let Some(boundary) = kind.split(';').map(str::trim).find_map(|p| p.strip_prefix("boundary=")).map(|b| b.trim_matches('"')) else {
        return Some(bytes.to_vec());
    };
    let marker = format!("--{boundary}").into_bytes();
    let mut parts = Vec::new();
    let mut at = 0;
    while let Some(i) = find(&bytes[at..], &marker) {
        parts.push(at + i + marker.len());
        at += i + marker.len();
    }
    parts.windows(2).find_map(|w| {
        let part = &bytes[w[0]..w[1] - marker.len()];
        let split = find(part, b"\r\n\r\n")?;
        let headers = String::from_utf8_lossy(&part[..split]).to_ascii_lowercase();
        let body = &part[split + 4..];
        let body = body.strip_suffix(b"\r\n").unwrap_or(body);
        (headers.contains("content-type: audio/") || body.starts_with(b"RIFF")).then(|| body.to_vec())
    })
}

fn find(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

/// The first loop of a take, exactly the loop's length (silence after a take that falls short), as a WAV.
fn cut(wav: &[u8], seconds: f64) -> Result<Vec<u8>, String> {
    let sound = mobius_audio::wav::read(wav)?;
    let n = (seconds * sound.rate).round() as usize;
    let mut left = sound.left;
    let mut right = sound.right;
    left.resize(n, 0.0);
    right.resize(n, 0.0);
    let mut out = Vec::new();
    mobius_audio::wav::write(&mut out, &left, &right, sound.rate.round() as u32).map_err(|e| e.to_string())?;
    Ok(out)
}

/// Makes the takes and saves them in `folder`/Samples/Made, named from the words. Answers `{ ok, files }`, or
/// `{ ok: false, message, setup }` with `setup` true when no server answered, so the window can offer the address.
pub fn make(url: &str, folder: &Path, ask: &LoopAsk) -> Value {
    if url.is_empty() {
        return json!({ "ok": false, "setup": true, "message": "No loop server is set up yet." });
    }
    let http = agent(Duration::from_secs(60));
    let dir = folder.join("Samples").join("Made");
    let stem = mobius_audio::record::file_stem(&crate::apps::music::sound_make::stem_of(&ask.prompt), if ask.part { "Part" } else { "Loop" });
    let mut files: Vec<String> = Vec::new();
    for k in 0..ask.takes {
        let seed = ask.seed.wrapping_add(k);
        match take(&http, url, ask, seed) {
            Ok(wav) => {
                let about = json!({ "prompt": ask.prompt, "tempo": ask.tempo, "key": ask.key, "signature": [ask.signature.0, ask.signature.1], "bars": ask.bars, "seed": seed, "part": ask.part, "model": "ACE-Step 1.5" });
                match crate::apps::music::sound_make::save(&dir, &stem, &wav, &about) {
                    Ok(file) => files.push(format!("Samples/Made/{file}")),
                    Err(e) => return json!({ "ok": false, "files": files, "message": e }),
                }
            }
            Err(f) if f.setup && files.is_empty() => return json!({ "ok": false, "setup": true, "message": f.message }),
            Err(f) => {
                let message = if files.is_empty() { f.message } else { format!("{} ({} of {} takes made.)", f.message, files.len(), ask.takes) };
                return json!({ "ok": false, "files": files, "message": message });
            }
        }
    }
    json!({ "ok": true, "files": files })
}

/// One take: the words and the song's settings through `/lm`, its request through `/synth`, cut to the loop.
fn take(http: &ureq::Agent, url: &str, ask: &LoopAsk, seed: u64) -> Result<Vec<u8>, Failed> {
    let request = json!({
        "caption": ask.prompt,
        // A loop has no singing; with lyrics given, the planner only fills what is missing.
        "lyrics": "[Instrumental]",
        "bpm": ask.tempo,
        "keyscale": ask.key,
        "timesignature": ask.signature.0.to_string(),
        "duration": ask.asked_seconds(),
        "seed": seed,
        "output_format": "wav16",
    });
    let (_, planned) = job(http, url, "/lm", &request)?;
    let planned: Value = serde_json::from_slice(&planned).map_err(|_| failed("The loop server's plan did not arrive whole."))?;
    let mut synth = planned.get(0).filter(|p| p.is_object()).cloned().ok_or_else(|| failed("The loop server sent no plan."))?;
    // The plan keeps what was asked; these are set again so the take is what was asked for whatever it filled in.
    synth["seed"] = json!(seed);
    synth["output_format"] = json!("wav16");
    synth["bpm"] = json!(ask.tempo);
    synth["duration"] = json!(ask.asked_seconds());
    let (kind, bytes) = job(http, url, "/synth", &synth)?;
    let wav = audio_of(&kind, &bytes).ok_or_else(|| failed("The loop server sent no audio."))?;
    cut(&wav, ask.seconds()).map_err(|why| failed(format!("The loop server did not send a WAV ({why}).")))
}

/// A stretch of a clip's sound made again from words (ACE-Step's repaint), or its sound carried on past its end (the
/// same, with the stretch running past the end, which ace-server fills after the source: its docs/ARCHITECTURE.md,
/// "Repaint"). `file` is the clip's WAV in the song's folder; `from` and `to` are seconds of that file.
#[derive(Debug, Clone, PartialEq)]
pub struct ReworkAsk {
    pub prompt: String,
    pub tempo: u64,
    pub key: String,
    pub signature: (u64, u64),
    pub file: String,
    pub from: f64,
    pub to: f64,
    pub seed: u64,
}

impl ReworkAsk {
    /// Reads `{ prompt, tempo, key, signature, file, from, to, seed }`. The file must be a WAV inside the song's folder.
    pub fn of(v: &Value) -> Result<Self, String> {
        let time = LoopAsk::of(&json!({ "prompt": v["prompt"], "tempo": v["tempo"], "key": v["key"], "signature": v["signature"] }))
            .map_err(|e| if e.starts_with("Say") { "Say what the new music is.".to_owned() } else { e })?;
        let file = v["file"].as_str().unwrap_or("").replace('\\', "/");
        let inside = !file.is_empty()
            && !file.starts_with('/')
            && !file.contains(':')
            && file.split('/').all(|p| !p.is_empty() && p != "." && p != "..")
            && file.to_ascii_lowercase().ends_with(".wav");
        if !inside {
            return Err("Choose an audio clip whose sound is in the song's folder.".into());
        }
        let from = v["from"].as_f64().filter(|x| x.is_finite()).unwrap_or(-1.0);
        let to = v["to"].as_f64().filter(|x| x.is_finite()).unwrap_or(-1.0);
        if from < 0.0 || to <= from + 0.05 {
            return Err("Choose a stretch of the clip to make again.".into());
        }
        if to > LONGEST {
            return Err("The clip can be made again up to 10 minutes in.".into());
        }
        Ok(Self { prompt: time.prompt, tempo: time.tempo, key: time.key, signature: time.signature, file, from, to, seed: v["seed"].as_u64().unwrap_or(1) })
    }
}

/// A form with the request and the source audio, as ace-server's `/synth` takes them (parts `request` and `audio`).
fn form(request: &Value, audio: &[u8]) -> (String, Vec<u8>) {
    let boundary = "mobius-sound-form-7f3a9c";
    let mut body = Vec::with_capacity(audio.len() + 1024);
    body.extend(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"request\"\r\nContent-Type: application/json\r\n\r\n").as_bytes());
    body.extend(request.to_string().as_bytes());
    body.extend(format!("\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"audio\"; filename=\"source.wav\"\r\nContent-Type: audio/wav\r\n\r\n").as_bytes());
    body.extend(audio);
    body.extend(format!("\r\n--{boundary}--\r\n").as_bytes());
    (format!("multipart/form-data; boundary={boundary}"), body)
}

/// The sound with `from` to `ask.to` made again, singing `lyrics` ("[Instrumental]" for no singing), `length` seconds
/// long, as a WAV.
pub(crate) fn repaint(url: &str, ask: &ReworkAsk, lyrics: &str, from: f64, sound: &[u8], length: f64) -> Result<Vec<u8>, Failed> {
    let request = json!({
        "task_type": "repaint",
        "caption": ask.prompt,
        "lyrics": lyrics,
        "bpm": ask.tempo,
        "keyscale": ask.key,
        "timesignature": ask.signature.0.to_string(),
        "repainting_start": from,
        "repainting_end": ask.to,
        "seed": ask.seed,
        "output_format": "wav16",
    });
    let (kind, body) = form(&request, sound);
    let (kind, bytes) = job_of(&agent(Duration::from_secs(120)), url, "/synth", &kind, body)?;
    let wav = audio_of(&kind, &bytes).ok_or_else(|| failed("The loop server sent no audio."))?;
    cut(&wav, length).map_err(|why| failed(format!("The loop server did not send a WAV ({why}).")))
}

/// What asks the server: each request within `whole`, though a job is waited for by asking after it many times.
pub(crate) fn agent(whole: Duration) -> ureq::Agent {
    ureq::Agent::config_builder()
        .max_redirects(0)
        .http_status_as_error(false)
        .timeout_connect(Some(Duration::from_secs(4)))
        .timeout_global(Some(whole))
        .build()
        .into()
}

/// Makes the stretch again and saves the whole sound, the rest as it was, beside the other takes in Samples/Made
/// ("<name> repainted", or "<name> extended" when it runs past the end). Answers `{ ok, file, seconds, extended }`, or
/// `{ ok: false, message, setup }` as `make` does.
pub fn rework(url: &str, folder: &Path, ask: &ReworkAsk) -> Value {
    if url.is_empty() {
        return json!({ "ok": false, "setup": true, "message": "No loop server is set up yet." });
    }
    let source = folder.join(&ask.file);
    let bytes = match std::fs::metadata(&source) {
        Ok(m) if m.len() as usize <= mobius_audio::wav::MAX_READ => std::fs::read(&source).map_err(|e| e.to_string()),
        Ok(_) => Err("The clip's sound is too long to send.".into()),
        Err(_) => Err(format!("{} is not in the song's folder.", ask.file)),
    };
    let bytes = match bytes {
        Ok(b) => b,
        Err(e) => return json!({ "ok": false, "message": e }),
    };
    let sound = match mobius_audio::wav::read(&bytes) {
        Ok(s) => s,
        Err(e) => return json!({ "ok": false, "message": format!("The clip's sound could not be read ({e}).") }),
    };
    let length = sound.left.len() as f64 / sound.rate;
    // Past the end, the new music starts where the sound stops, never after a gap.
    let from = ask.from.min(length);
    let extended = ask.to > length + 0.01;
    // The whole sound: as long as it was, or to the new end when carried on.
    let wav = match repaint(url, ask, "[Instrumental]", from, &bytes, length.max(ask.to)) {
        Ok(w) => w,
        Err(f) => return json!({ "ok": false, "setup": f.setup, "message": f.message }),
    };
    let name = ask.file.rsplit('/').next().unwrap_or("Clip");
    let name = name.get(..name.len().saturating_sub(4)).unwrap_or(name);
    let stem = mobius_audio::record::file_stem(&format!("{name} {}", if extended { "extended" } else { "repainted" }), "Clip");
    let about = json!({ "prompt": ask.prompt, "source": ask.file, "from": from, "to": ask.to, "tempo": ask.tempo, "key": ask.key, "seed": ask.seed, "task": if extended { "extend" } else { "repaint" }, "model": "ACE-Step 1.5" });
    match crate::apps::music::sound_make::save(&folder.join("Samples").join("Made"), &stem, &wav, &about) {
        Ok(file) => json!({ "ok": true, "file": format!("Samples/Made/{file}"), "seconds": length.max(ask.to), "extended": extended }),
        Err(e) => json!({ "ok": false, "message": e }),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::sync::mpsc::{Receiver, channel};

    type Answer = (u16, &'static str, Vec<u8>);

    /// A stand-in ace-server: answers each request with `answer(method and path, body)`, and keeps what it was sent.
    fn serve(answer: fn(&str, &Value) -> Answer) -> (String, Receiver<(String, Value)>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let (tx, rx) = channel();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut first = String::new();
                reader.read_line(&mut first).unwrap();
                let mut length = 0;
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if line.trim().is_empty() { break; }
                    if let Some(v) = line.to_ascii_lowercase().strip_prefix("content-length:") { length = v.trim().parse().unwrap(); }
                }
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                // A form (the source audio) is kept as its text, so a test can look for its parts.
                let body: Value = serde_json::from_slice(&body).unwrap_or_else(|_| Value::String(String::from_utf8_lossy(&body).into_owned()));
                let call = first.split(' ').take(2).collect::<Vec<_>>().join(" ");
                let (status, kind, out) = answer(&call, &body);
                let _ = tx.send((call, body));
                write!(stream, "HTTP/1.1 {status} X\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", out.len()).unwrap();
                stream.write_all(&out).unwrap();
            }
        });
        (url, rx)
    }

    fn tone(seconds: f64) -> Vec<u8> {
        let left: Vec<f32> = (0..(seconds * 48_000.0) as usize).map(|i| (i as f32 * 0.05).sin() * 0.5).collect();
        let mut bytes = Vec::new();
        mobius_audio::wav::write(&mut bytes, &left, &left, 48_000).unwrap();
        bytes
    }

    /// As ace-server answers: the plan echoes the request with its codes, and the take comes as multipart/mixed with
    /// its latent after it.
    fn ace(call: &str, body: &Value) -> Answer {
        match call {
            "POST /lm" => (200, "application/json", br#"{"id":"1"}"#.to_vec()),
            "POST /synth" => (200, "application/json", br#"{"id":"2"}"#.to_vec()),
            c if c.starts_with("GET /job?id=1&result=1") => {
                (200, "application/json", serde_json::to_vec(&json!([{ "caption": "enriched", "bpm": 0, "audio_codes": "1,2,3", "duration": 11.0 }])).unwrap())
            }
            c if c.starts_with("GET /job?id=2&result=1") => {
                let mut out = b"--b0\r\nContent-Type: audio/wav\r\n\r\n".to_vec();
                out.extend(tone(12.0));
                out.extend(b"\r\n--b0\r\nContent-Type: application/octet-stream\r\n\r\n");
                out.extend([0u8; 256]);
                out.extend(b"\r\n--b0--\r\n");
                (200, "multipart/mixed; boundary=b0", out)
            }
            c if c.starts_with("GET /job") => (200, "application/json", br#"{"status":"done"}"#.to_vec()),
            _ => (404, "application/json", serde_json::to_vec(&json!({ "error": format!("no {call} {body}") })).unwrap()),
        }
    }

    #[test]
    fn reads_the_ask_within_what_the_model_makes() {
        let a = LoopAsk::of(&json!({ "prompt": " dusty breakbeat ", "tempo": 92.4, "key": "F# minor", "signature": [6, 8], "bars": 40, "takes": 9 })).unwrap();
        assert_eq!(a, LoopAsk { prompt: "dusty breakbeat".into(), tempo: 92, key: "F# minor".into(), signature: (6, 8), bars: MAX_BARS, takes: MAX_TAKES, seed: 1, part: false });
        assert_eq!(LoopAsk::of(&json!({ "prompt": "x", "key": "H dorian", "signature": [4, 3] })).unwrap().key, "");
        assert_eq!(LoopAsk::of(&json!({ "prompt": "x", "signature": [4, 3] })).unwrap().signature, (4, 4));
        assert!(LoopAsk::of(&json!({ "prompt": "" })).is_err());
    }

    #[test]
    fn a_loop_is_asked_for_in_whole_loops_of_at_least_ten_seconds() {
        let ask = |tempo: u64, bars: u64, signature: (u64, u64)| LoopAsk { prompt: "x".into(), tempo, key: String::new(), signature, bars, takes: 1, seed: 1, part: false };
        // Four bars of 4/4 at 120 is 8 seconds: asked for twice over.
        assert!((ask(120, 4, (4, 4)).seconds() - 8.0).abs() < 1e-9);
        assert!((ask(120, 4, (4, 4)).asked_seconds() - 16.0).abs() < 1e-9);
        // Two bars of 6/8 at 90 (three beats each) is 4 seconds: asked for three times over.
        assert!((ask(90, 2, (6, 8)).asked_seconds() - 12.0).abs() < 1e-9);
        // Long enough already: asked for once.
        assert!((ask(60, 4, (4, 4)).asked_seconds() - 16.0).abs() < 1e-9);
    }

    #[test]
    fn makes_each_take_in_the_songs_time_and_cuts_it_to_the_loop() {
        let (url, sent) = serve(ace);
        let dir = tempfile::tempdir().unwrap();
        let ask = LoopAsk { prompt: "warm rhodes chords".into(), tempo: 120, key: "C minor".into(), signature: (4, 4), bars: 2, takes: 2, seed: 5, part: false };
        let done = make(&url, dir.path(), &ask);
        assert_eq!(done["ok"], true, "{done}");
        assert_eq!(done["files"], json!(["Samples/Made/warm rhodes chords.wav", "Samples/Made/warm rhodes chords 2.wav"]));
        let calls: Vec<(String, Value)> = sent.try_iter().collect();
        let lm = &calls.iter().find(|(c, _)| c == "POST /lm").unwrap().1;
        assert_eq!((lm["bpm"].as_u64(), lm["keyscale"].as_str(), lm["timesignature"].as_str(), lm["lyrics"].as_str()), (Some(120), Some("C minor"), Some("4"), Some("[Instrumental]")));
        // Two bars at 120 is 4 seconds, asked for three times over to reach ten.
        assert_eq!(lm["duration"].as_f64(), Some(12.0));
        // The plan goes to synth with the take's own seed, tempo and length put back.
        let synths: Vec<&Value> = calls.iter().filter(|(c, _)| c == "POST /synth").map(|(_, b)| b).collect();
        assert_eq!(synths.len(), 2);
        assert_eq!((synths[0]["audio_codes"].as_str(), synths[0]["seed"].as_u64(), synths[0]["bpm"].as_u64()), (Some("1,2,3"), Some(5), Some(120)));
        assert_eq!(synths[1]["seed"], 6);
        // Each take is exactly the loop: two bars at 120, 4 seconds.
        let take = mobius_audio::wav::read(&std::fs::read(dir.path().join("Samples/Made/warm rhodes chords.wav")).unwrap()).unwrap();
        assert_eq!(take.left.len(), 4 * 48_000);
        let about: Value = serde_json::from_str(&std::fs::read_to_string(dir.path().join("Samples/Made/warm rhodes chords 2.wav.json")).unwrap()).unwrap();
        assert_eq!((about["seed"].as_u64(), about["bars"].as_u64(), about["tempo"].as_u64()), (Some(6), Some(2), Some(120)));
        assert_eq!(mobius_audio::sample::list(dir.path()).len(), 2);
    }

    #[test]
    fn says_what_went_wrong() {
        let dir = tempfile::tempdir().unwrap();
        let ask = LoopAsk { prompt: "drums".into(), tempo: 120, key: String::new(), signature: (4, 4), bars: 1, takes: 1, seed: 1, part: false };
        assert_eq!(make("", dir.path(), &ask)["setup"], true);
        let closed = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
        let none = make(&format!("http://{closed}"), dir.path(), &ask);
        assert_eq!((none["setup"].as_bool(), none["message"].as_str()), (Some(true), Some(format!("No loop server answered at http://{closed}.").as_str())));
        let (url, _) = serve(|_, _| (503, "application/json", br#"{"error":"no DiT model loaded"}"#.to_vec()));
        assert_eq!(make(&url, dir.path(), &ask)["message"], "The loop server said 503: no DiT model loaded");
        let (url, _) = serve(|call, _| match call {
            "POST /lm" => (200, "application/json", br#"{"id":"1"}"#.to_vec()),
            _ => (200, "application/json", br#"{"status":"failed"}"#.to_vec()),
        });
        assert_eq!(make(&url, dir.path(), &ask)["message"], "The loop server could not make it.");
        assert!(mobius_audio::sample::list(dir.path()).is_empty());
    }

    #[test]
    fn finds_the_audio_in_a_mixed_answer() {
        let wav = tone(0.1);
        let mut mixed = b"--x\r\nContent-Type: application/octet-stream\r\n\r\nLATENT\r\n--x\r\nContent-Type: audio/wav\r\n\r\n".to_vec();
        mixed.extend(&wav);
        mixed.extend(b"\r\n--x--\r\n");
        assert_eq!(audio_of("multipart/mixed; boundary=\"x\"", &mixed), Some(wav.clone()));
        assert_eq!(audio_of("audio/wav", &wav), Some(wav));
        assert_eq!(audio_of("multipart/mixed; boundary=x", b"--x\r\nContent-Type: text/plain\r\n\r\nhi\r\n--x--"), None);
    }

    #[test]
    fn a_part_is_made_once_through_and_cut_to_its_bars() {
        let a = LoopAsk::of(&json!({ "prompt": "string swell", "part": true, "bars": 40 })).unwrap();
        assert_eq!((a.part, a.bars), (true, 40));
        assert_eq!(LoopAsk::of(&json!({ "prompt": "x", "part": true, "bars": 400 })).unwrap().bars, MAX_PART_BARS);
        // Eight bars at 120 is 16 seconds: asked for once; two bars is 4 seconds, asked for as 10 and cut.
        let part = |bars| LoopAsk { prompt: "x".into(), tempo: 120, key: String::new(), signature: (4, 4), bars, takes: 1, seed: 1, part: true };
        assert!((part(8).asked_seconds() - 16.0).abs() < 1e-9);
        assert!((part(2).asked_seconds() - 10.0).abs() < 1e-9);
        let (url, _) = serve(ace);
        let dir = tempfile::tempdir().unwrap();
        let done = make(&url, dir.path(), &part(2));
        assert_eq!(done["files"], json!(["Samples/Made/x.wav"]), "{done}");
        let take = mobius_audio::wav::read(&std::fs::read(dir.path().join("Samples/Made/x.wav")).unwrap()).unwrap();
        assert_eq!(take.left.len(), 4 * 48_000);
    }

    #[test]
    fn reads_a_rework_only_for_a_wav_in_the_songs_folder() {
        let ok = ReworkAsk::of(&json!({ "prompt": "a brighter chorus", "tempo": 100, "file": "Samples/Made/pad.wav", "from": 2.0, "to": 4.0 })).unwrap();
        assert_eq!((ok.file.as_str(), ok.from, ok.to, ok.tempo), ("Samples/Made/pad.wav", 2.0, 4.0, 100));
        for file in ["../out.wav", "/etc/x.wav", "C:/x.wav", "Samples/x.mp3", "", "a//b.wav"] {
            assert!(ReworkAsk::of(&json!({ "prompt": "x", "file": file, "from": 0.0, "to": 1.0 })).is_err(), "{file}");
        }
        assert!(ReworkAsk::of(&json!({ "prompt": "x", "file": "a.wav", "from": 3.0, "to": 2.0 })).is_err());
        assert!(ReworkAsk::of(&json!({ "prompt": "", "file": "a.wav", "from": 0.0, "to": 2.0 })).is_err());
    }

    /// As ace-server answers a repaint: the whole sound back, as long as the stretch asked for reaches.
    fn painter(call: &str, body: &Value) -> Answer {
        match call {
            "POST /synth" => {
                let text = body.as_str().unwrap_or("");
                let end = text.split("\"repainting_end\":").nth(1).and_then(|r| r.split([',', '}']).next()).and_then(|n| n.parse::<f64>().ok()).unwrap_or(0.0);
                SEEN.lock().unwrap().replace(end);
                (200, "application/json", br#"{"id":"7"}"#.to_vec())
            }
            c if c.starts_with("GET /job?id=7&result=1") => {
                let end = SEEN.lock().unwrap().unwrap_or(0.0);
                (200, "audio/wav", tone(end.max(3.0)))
            }
            c if c.starts_with("GET /job") => (200, "application/json", br#"{"status":"done"}"#.to_vec()),
            _ => (404, "application/json", b"{}".to_vec()),
        }
    }
    static SEEN: std::sync::Mutex<Option<f64>> = std::sync::Mutex::new(None);

    #[test]
    fn repaints_a_stretch_or_carries_the_sound_on() {
        let (url, sent) = serve(painter);
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("Samples")).unwrap();
        mobius_save::whole(dir.path().join("Samples/pad.wav"), tone(3.0)).unwrap();
        let ask = |from: f64, to: f64| ReworkAsk { prompt: "airy strings".into(), tempo: 120, key: "C minor".into(), signature: (4, 4), file: "Samples/pad.wav".into(), from, to, seed: 9 };
        let done = rework(&url, dir.path(), &ask(1.0, 2.0));
        assert_eq!((done["ok"].as_bool(), done["file"].as_str(), done["extended"].as_bool()), (Some(true), Some("Samples/Made/pad repainted.wav"), Some(false)), "{done}");
        let (_, form) = sent.try_iter().find(|(c, _)| c == "POST /synth").unwrap();
        let form = form.as_str().unwrap();
        assert!(form.contains("name=\"request\"") && form.contains("name=\"audio\"; filename=\"source.wav\"") && form.contains("RIFF"));
        assert!(form.contains("\"task_type\":\"repaint\"") && form.contains("\"repainting_start\":1.0") && form.contains("\"caption\":\"airy strings\""));
        // Repainted, the sound keeps its length.
        let back = mobius_audio::wav::read(&std::fs::read(dir.path().join("Samples/Made/pad repainted.wav")).unwrap()).unwrap();
        assert_eq!(back.left.len(), 3 * 48_000);
        // Carried on two seconds past its end: from its end, never after a gap, and two seconds longer.
        let more = rework(&url, dir.path(), &ask(4.0, 5.0));
        assert_eq!((more["file"].as_str(), more["extended"].as_bool(), more["seconds"].as_f64()), (Some("Samples/Made/pad extended.wav"), Some(true), Some(5.0)), "{more}");
        let (_, form) = sent.try_iter().find(|(c, _)| c == "POST /synth").unwrap();
        assert!(form.as_str().unwrap().contains("\"repainting_start\":3.0"));
        let long = mobius_audio::wav::read(&std::fs::read(dir.path().join("Samples/Made/pad extended.wav")).unwrap()).unwrap();
        assert_eq!(long.left.len(), 5 * 48_000);
        // A file that isn't there is said plainly.
        assert_eq!(rework(&url, dir.path(), &ReworkAsk { file: "Samples/none.wav".into(), ..ask(0.0, 1.0) })["message"], "Samples/none.wav is not in the song's folder.");
    }
}
