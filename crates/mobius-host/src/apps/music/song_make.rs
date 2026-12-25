//! Making a whole song with singing from words, for Music's Make place and for Mobius (`music.make_song`). On this
//! computer ACE-Step 1.5 makes it (sound_loop.rs has the server); a service makes it for money: Lyria 4 through
//! OpenRouter (chat completions with sound out, streamed) or Google Gemini (an interaction, as shots.rs asks for films).
//!
//! What comes back is one sound. So that it opens as a song, not as a recording, bridge/songs.rs has it split into its
//! voice, drums, bass and the rest, and this file works out where its verses and choruses start: from times the maker
//! gave, else from the words as heard in the voice, else by sharing the time out between them.

use std::io::{BufRead, BufReader};
use std::time::{Duration, Instant};

use mobius_audio::wav::Sound;
use serde_json::{Value, json};

use crate::making::images::Service;
use crate::apps::music::sound_loop::{Failed, agent, audio_of, failed, is_key, job};

pub const TOOL: &str = "music.make_song";
/// How long a song may be, in seconds: what every maker makes.
pub const SHORTEST: u64 = 45;
pub const LONGEST: u64 = 300;
/// How long a service may take.
const PATIENCE: Duration = Duration::from_secs(10 * 60);
/// The most a service's answer may hold: five minutes of 48 kHz stereo WAV as base64, with room.
const MAX_ANSWER: u64 = 160 * 1024 * 1024;
/// The value of `with` for this computer.
pub const DEVICE: &str = "device";

/// A model that makes songs on a service, and what one costs in US dollars (read 2026-12-24).
pub struct Maker {
    pub gateway: &'static str,
    pub id: &'static str,
    pub label: &'static str,
    pub song: f64,
}

pub const MAKERS: &[Maker] = &[
    Maker { gateway: "openrouter", id: "google/lyria-4", label: "Lyria 4", song: 0.10 },
    Maker { gateway: "gemini", id: "lyria-4", label: "Lyria 4", song: 0.10 },
];

#[must_use]
pub fn find(with: &str) -> Option<&'static Maker> {
    let (gateway, id) = with.split_once('|')?;
    MAKERS.iter().find(|m| m.gateway == gateway && m.id == id)
}

#[must_use]
pub fn is_song_tool(name: &str) -> bool {
    name == TOOL
}

#[must_use]
pub fn tool_descriptions() -> Vec<Value> {
    vec![json!({
        "name": TOOL,
        "description": "Make a whole song with singing from a description, and lyrics when given. Made on this computer when it is set up there (free), else through a connected service, which costs about $0.10 a song. It takes a minute or more. The song is kept as a WAV in the Music song's folder, split into voice, drums, bass and the rest when the stem splitter is set up. The answer has the files, tempo, key and where each section starts: put the files on audio tracks in the song to use them.",
        "capability": "music.generate",
        "input_schema": { "type": "object", "properties": {
            "song": { "type": "string", "description": "The Music song to keep it with, such as studio/Songs/Two oceans.json." },
            "prompt": { "type": "string", "description": "The style, the instruments, the mood, how fast, and who sings, in a sentence or two." },
            "lyrics": { "type": "string", "description": "The words, each part under its name in brackets on a line of its own: [Verse], [Chorus], [Bridge]. Written by the model when left out." },
            "seconds": { "type": "integer", "description": "How long, 45 to 300. As suits the song when left out." }
        }, "required": ["song", "prompt"] }
    })]
}

/// What the song is to be. The tempo, key and time signature are given when it goes into a song that has music.
#[derive(Debug, Clone, PartialEq)]
pub struct Ask {
    pub prompt: String,
    /// The words to sing, with each part's name in brackets; empty for the model to write them.
    pub words: String,
    pub seconds: Option<u64>,
    pub tempo: Option<u64>,
    pub key: String,
    pub signature: Option<(u64, u64)>,
    pub seed: u64,
}

impl Ask {
    /// # Errors
    /// When it does not say what the song is, or is too long to send.
    pub fn of(v: &Value) -> Result<Self, String> {
        let prompt = v["prompt"].as_str().map(str::trim).unwrap_or("");
        if prompt.is_empty() {
            return Err("Say what the song is.".into());
        }
        if prompt.chars().count() > 1000 {
            return Err("Say what the song is in up to 1000 characters.".into());
        }
        let words = v["words"].as_str().unwrap_or("").replace("\r\n", "\n");
        let words = words.trim();
        if words.chars().count() > 5000 {
            return Err("The words are too long for one song. Keep them under 5000 characters.".into());
        }
        let num = v["signature"][0].as_u64().filter(|n| (1..=16).contains(n));
        let unit = v["signature"][1].as_u64().filter(|u| [2, 4, 8, 16].contains(u));
        Ok(Self {
            prompt: prompt.to_owned(),
            words: if words.is_empty() { String::new() } else { tagged(&read(words)) },
            seconds: v["seconds"].as_u64().filter(|s| *s > 0).map(|s| s.clamp(SHORTEST, LONGEST)),
            tempo: v["tempo"].as_f64().filter(|t| t.is_finite()).map(|t| t.round().clamp(30.0, 300.0) as u64),
            key: v["key"].as_str().map(str::trim).filter(|k| is_key(k)).unwrap_or("").to_owned(),
            signature: num.zip(unit),
            seed: v["seed"].as_u64().unwrap_or(1),
        })
    }

    /// The request in words, for a model that takes nothing else.
    fn told(&self) -> String {
        // Parts with no words under any of them ask for music alone.
        let sung = self.words.is_empty() || read(&self.words).iter().any(|p| !p.words.is_empty());
        let mut said = format!("{}: {}", if sung { "Create a song with singing" } else { "Create an instrumental piece, with no singing or voices" }, self.prompt);
        if !said.ends_with(['.', '!', '?']) {
            said.push('.');
        }
        if let Some(s) = self.seconds {
            said.push_str(&format!(" It is {} long.", length_words(s)));
        }
        if let Some(t) = self.tempo {
            said.push_str(&format!(" {t} BPM."));
        }
        if !self.key.is_empty() {
            said.push_str(&format!(" In {}.", self.key));
        }
        if let Some((n, d)) = self.signature {
            said.push_str(&format!(" In {n}/{d} time."));
        }
        if self.words.is_empty() {
            said.push_str(" Write the lyrics too, and answer with them, each part under its name in brackets, such as [Verse] and [Chorus].");
        } else if sung {
            said.push_str(&format!("\n\nSing exactly these lyrics:\n\n{}", self.words));
        }
        said
    }
}

fn length_words(s: u64) -> String {
    match (s / 60, s % 60) {
        (0, s) => format!("{s} seconds"),
        (m, 0) => format!("{m} minute{}", if m == 1 { "" } else { "s" }),
        (m, s) => format!("{m} minute{} and {s} seconds", if m == 1 { "" } else { "s" }),
    }
}

/// A song made: its sound, its words as sung, and what is known of its time.
pub struct Made {
    pub sound: Sound,
    pub words: Vec<Section>,
    pub tempo: Option<f64>,
    pub key: String,
    pub signature: Option<(u64, u64)>,
    pub cost: Option<f64>,
}

/// A verse, a chorus, a break: its name, its words, and where it starts once that is known.
#[derive(Debug, Clone, PartialEq)]
pub struct Section {
    pub name: String,
    pub words: String,
    pub from: Option<f64>,
}

/// "1:05" as seconds.
fn clock(s: &str) -> Option<f64> {
    let (m, s) = s.trim().split_once(':')?;
    let (m, s) = (m.trim().parse::<f64>().ok()?, s.trim().parse::<f64>().ok()?);
    ((0.0..60.0).contains(&m) && (0.0..60.0).contains(&s)).then_some(m * 60.0 + s)
}

const PARTS: &[&str] = &["intro", "verse", "pre-chorus", "prechorus", "chorus", "post-chorus", "hook", "refrain", "bridge", "outro", "break", "breakdown", "interlude", "instrumental", "solo", "drop", "build", "ending", "coda"];

/// Whether words name a part of a song: "Verse 1", "Final Chorus", "Guitar solo".
fn is_part(name: &str) -> bool {
    let low = name.to_lowercase();
    let words: Vec<&str> = low.split([' ', '/', ':', ',']).filter(|w| !w.is_empty()).collect();
    !words.is_empty() && words.len() <= 4 && words.iter().any(|w| PARTS.contains(w))
}

/// A line that starts a part, with its name and its time when it says one: "[Verse 1]", "[0:12 - 0:30] Chorus:",
/// "Bridge:".
fn heading(line: &str) -> Option<(String, Option<f64>)> {
    let line = line.trim().trim_matches(['*', '#', ' ']);
    let mut at = None;
    let mut rest = line;
    if let Some((inside, after)) = line.strip_prefix(['[', '(']).and_then(|l| l.split_once([']', ')'])) {
        let time = clock(inside.split(['-', '–']).next().unwrap_or(""));
        if time.is_some() {
            at = time;
            rest = after.trim();
            // "[0:12] [Chorus]"
            if let Some((name, "")) = rest.strip_prefix('[').and_then(|l| l.split_once(']')) {
                return Some((capital(name), at));
            }
        } else if after.trim_matches([':', ' ', '*']).is_empty() && line.starts_with('[') {
            // "[Chorus: whispered]" keeps only its name.
            return Some((capital(inside.split([':', '|']).next().unwrap_or(inside)), None));
        } else {
            return None;
        }
    }
    let name = rest.trim_matches([':', ' ', '*']);
    ((at.is_some() || rest.ends_with(':')) && is_part(name)).then(|| (capital(name), at))
}

fn capital(name: &str) -> String {
    let name = name.trim();
    let mut c = name.chars();
    c.next().map(|f| f.to_uppercase().chain(c).take(40).collect()).unwrap_or_default()
}

/// The parts of a song's words. Words with no part named are verses, one for each stretch between empty lines.
#[must_use]
pub fn read(words: &str) -> Vec<Section> {
    let mut parts: Vec<Section> = Vec::new();
    let mut named = false;
    let mut gap = true;
    for line in words.lines() {
        let line = line.trim();
        if let Some((name, from)) = heading(line) {
            parts.push(Section { name, words: String::new(), from });
            named = true;
        } else if line.is_empty() {
            gap = true;
            continue;
        } else {
            if parts.is_empty() || (gap && !named) {
                parts.push(Section { name: "Verse".into(), words: String::new(), from: None });
            }
            if let Some(last) = parts.last_mut() {
                if !last.words.is_empty() {
                    last.words.push('\n');
                }
                last.words.push_str(line);
            }
        }
        gap = false;
    }
    parts
}

/// The words as every maker reads them: each part's name in brackets over its lines.
#[must_use]
pub fn tagged(parts: &[Section]) -> String {
    parts.iter().map(|p| if p.words.is_empty() { format!("[{}]", p.name) } else { format!("[{}]\n{}", p.name, p.words) }).collect::<Vec<_>>().join("\n\n")
}

/// Makes the song on this computer, through the loop server at `url`.
pub(crate) fn here(url: &str, ask: &Ask) -> Result<Made, Failed> {
    if url.is_empty() {
        return Err(Failed { message: "Nothing on this computer makes songs yet.".into(), setup: true });
    }
    let http = agent(Duration::from_secs(120));
    // What is left out, the planner fills: the words too, when they are empty.
    let mut request = json!({ "caption": ask.prompt, "lyrics": ask.words, "seed": ask.seed, "output_format": "wav16" });
    if let Some(t) = ask.tempo {
        request["bpm"] = json!(t);
    }
    if !ask.key.is_empty() {
        request["keyscale"] = json!(ask.key);
    }
    if let Some((n, _)) = ask.signature {
        request["timesignature"] = json!(n.to_string());
    }
    if let Some(s) = ask.seconds {
        request["duration"] = json!(s);
    }
    let (_, planned) = job(&http, url, "/lm", &request)?;
    let planned: Value = serde_json::from_slice(&planned).map_err(|_| failed("The plan for the song did not arrive whole."))?;
    let mut synth = planned.get(0).filter(|p| p.is_object()).cloned().ok_or_else(|| failed("There was no plan for the song."))?;
    for (k, v) in request.as_object().into_iter().flatten() {
        // The words the planner wrote stay; the caption it made fuller stays too.
        if k != "caption" && !(k == "lyrics" && ask.words.is_empty()) {
            synth[k.as_str()] = v.clone();
        }
    }
    let (kind, bytes) = job(&http, url, "/synth", &synth)?;
    let wav = audio_of(&kind, &bytes).ok_or_else(|| failed("No sound came back."))?;
    let sound = mobius_audio::wav::read(&wav).map_err(|e| failed(format!("The song could not be read ({e}).")))?;
    let number = |k: &str| synth[k].as_f64().or_else(|| synth[k].as_str().and_then(|s| s.parse().ok())).filter(|n| *n > 0.0);
    Ok(Made {
        sound,
        words: read(synth["lyrics"].as_str().unwrap_or("")),
        tempo: number("bpm").filter(|t| (30.0..=300.0).contains(t)),
        key: synth["keyscale"].as_str().filter(|k| is_key(k)).unwrap_or("").to_owned(),
        signature: ask.signature.or_else(|| number("timesignature").map(|n| (n as u64, if n as u64 == 6 { 8 } else { 4 }))),
        cost: None,
    })
}

/// Makes the song with a service.
///
/// # Errors
/// What went wrong, in words.
pub fn away(to: &Service, ask: &Ask) -> Result<Made, String> {
    let (bytes, said, cost) = if to.gateway == "gemini" { gemini(to, ask)? } else { streamed(to, ask)? };
    if bytes.is_empty() {
        return Err(format!("{} answered without a song.", crate::making::shots::name(to)));
    }
    let sound = mobius_audio::hear::decode::read(&bytes, "song.mp3").map_err(|_| format!("The song from {} could not be read.", crate::making::shots::name(to)))?.sound;
    let mut words = read(&said);
    // Text round the words ("Here is your song") is a part of its own before the first named one.
    if words.iter().skip(1).any(|p| is_part(&p.name)) && said.trim_start().chars().next().is_some_and(|c| c != '[') && heading(said.trim_start().lines().next().unwrap_or("")).is_none() {
        words.remove(0);
    }
    // The words given are what was sung; the answer may still say when each part starts.
    if !ask.words.is_empty() {
        let mut given = read(&ask.words);
        if given.len() == words.len() {
            for (g, w) in given.iter_mut().zip(&words) {
                g.from = w.from;
            }
        }
        words = given;
    }
    Ok(Made { sound, words, tempo: ask.tempo.map(|t| t as f64), key: ask.key.clone(), signature: ask.signature, cost })
}

fn could_not(to: &Service, status: u16, body: &Value) -> String {
    let why = crate::making::shots::said(body);
    if why.is_empty() { format!("{} could not make the song (HTTP {status}).", crate::making::shots::name(to)) } else { format!("{} could not make the song: {why}", crate::making::shots::name(to)) }
}

fn decoded(base64: &str) -> Option<Vec<u8>> {
    mobius_workspace::photos::base64_decode(base64).ok()
}

/// OpenRouter: sound comes in pieces as server-sent events, with the words beside it.
fn streamed(to: &Service, ask: &Ask) -> Result<(Vec<u8>, String, Option<f64>), String> {
    let body = json!({
        "model": to.model, "stream": true, "modalities": ["text", "audio"], "audio": { "format": "mp3" },
        "messages": [{ "role": "user", "content": ask.told() }], "usage": { "include": true },
    });
    let mut request = crate::making::shots::agent(PATIENCE).post(&crate::making::shots::at(to, "/chat/completions")).header("Content-Type", "application/json");
    if let Some((name, key)) = crate::making::shots::key_of(to) {
        request = request.header(name, &key);
    }
    let response = request.send(body.to_string().as_bytes()).map_err(|e| format!("Could not reach {}: {e}", crate::making::shots::name(to)))?;
    let status = response.status().as_u16();
    let mut from = BufReader::new(std::io::Read::take(response.into_body().into_reader(), MAX_ANSWER));
    if status != 200 {
        let mut all = String::new();
        let _ = std::io::Read::read_to_string(&mut from, &mut all);
        return Err(could_not(to, status, &serde_json::from_str(&all).unwrap_or(Value::Null)));
    }
    let (mut pieces, mut said, mut heard, mut cost) = (Vec::<String>::new(), String::new(), String::new(), None);
    let mut line = String::new();
    loop {
        line.clear();
        if from.read_line(&mut line).map_err(|e| format!("The song did not arrive whole: {e}"))? == 0 {
            break;
        }
        let Some(data) = line.trim().strip_prefix("data:").map(str::trim) else { continue };
        if data == "[DONE]" {
            break;
        }
        let Ok(event) = serde_json::from_str::<Value>(data) else { continue };
        if !event["error"].is_null() {
            return Err(could_not(to, status, &event));
        }
        if let Some(c) = event.pointer("/usage/cost").and_then(Value::as_f64).filter(|c| c.is_finite() && *c >= 0.0) {
            cost = Some(c);
        }
        let piece = event.pointer("/choices/0/delta").or_else(|| event.pointer("/choices/0/message")).unwrap_or(&Value::Null);
        if let Some(d) = piece.pointer("/audio/data").and_then(Value::as_str).filter(|d| !d.is_empty()) {
            pieces.push(d.to_owned());
        }
        heard.push_str(piece.pointer("/audio/transcript").and_then(Value::as_str).unwrap_or(""));
        said.push_str(piece["content"].as_str().unwrap_or(""));
    }
    // Pieces of one long base64 text, or each a text of its own.
    let sound = decoded(&pieces.concat()).or_else(|| pieces.iter().map(|p| decoded(p)).collect::<Option<Vec<_>>>().map(|v| v.concat())).ok_or("The song did not arrive whole.")?;
    Ok((sound, if heard.trim().is_empty() { said } else { heard }, cost))
}

/// Google Gemini: an interaction in the background, asked after until it is done.
fn gemini(to: &Service, ask: &Ask) -> Result<(Vec<u8>, String, Option<f64>), String> {
    let body = json!({ "model": to.model, "input": [{ "type": "text", "text": ask.told() }], "response_format": { "type": "audio", "mime_type": "audio/wav" } });
    let job = crate::making::shots::interact(to, &body).map_err(|e| e.replace("the shot", "the song").replace("video service", "service"))?;
    let started = Instant::now();
    let url = crate::making::shots::at(to, &format!("/interactions/{job}"));
    let mut wait = Duration::from_millis(if cfg!(debug_assertions) { 300 } else { 3000 });
    loop {
        // A moment's trouble is asked past: the song is being made, and paid for, all the same.
        if let Ok(response) = crate::making::shots::get(to, &url, Duration::from_secs(300)) {
            let status = response.status().as_u16();
            let mut bytes = Vec::new();
            let whole = std::io::Read::read_to_end(&mut std::io::Read::take(response.into_body().into_reader(), MAX_ANSWER), &mut bytes).is_ok();
            let body: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
            if (400..500).contains(&status) && status != 429 {
                return Err(could_not(to, status, &body));
            }
            match body["status"].as_str().unwrap_or("") {
                "completed" if whole => return gemini_song(to, &body),
                "failed" | "cancelled" => return Err(could_not(to, status, &body)),
                _ => {}
            }
        }
        if started.elapsed() > PATIENCE {
            return Err(format!("{} is taking too long over the song.", crate::making::shots::name(to)));
        }
        std::thread::sleep(wait);
        wait = (wait * 3 / 2).min(Duration::from_secs(15));
    }
}

fn gemini_song(to: &Service, body: &Value) -> Result<(Vec<u8>, String, Option<f64>), String> {
    let parts: Vec<&Value> = body["steps"].as_array().into_iter().flatten().filter(|s| s["type"] == "model_output").flat_map(|s| s["content"].as_array().into_iter().flatten()).collect();
    let said = parts.iter().filter(|c| c["type"] == "text").filter_map(|c| c["text"].as_str()).collect::<Vec<_>>().join("\n");
    let sound = parts.iter().find(|c| c["type"] == "audio").ok_or_else(|| format!("{} finished without a song.", crate::making::shots::name(to)))?;
    let bytes = match (sound["data"].as_str(), sound["uri"].as_str()) {
        (Some(data), _) if !data.is_empty() => decoded(data).ok_or("The song did not arrive whole.")?,
        (_, Some(uri)) if uri.starts_with("https://") || uri.starts_with(&crate::making::shots::at(to, "/")) => {
            let mut bytes = Vec::new();
            let response = crate::making::shots::get(to, uri, PATIENCE)?;
            std::io::Read::read_to_end(&mut std::io::Read::take(response.into_body().into_reader(), MAX_ANSWER), &mut bytes).map_err(|_| "The song did not arrive whole.")?;
            bytes
        }
        _ => return Err(format!("{} finished without a song.", crate::making::shots::name(to))),
    };
    let cost = find(&format!("{}|{}", to.gateway, to.model)).map(|m| m.song);
    Ok((bytes, said, cost))
}

/// Words said between two moments, as the listener wrote them down.
pub struct Said {
    pub from: f64,
    pub to: f64,
    pub text: String,
}

fn plain(text: &str) -> Vec<String> {
    text.to_lowercase().split(|c: char| !c.is_alphanumeric() && c != '\'').filter(|w| !w.is_empty()).map(str::to_owned).collect()
}

/// Where each part starts, in seconds, and whether that was heard or told rather than shared out. A part whose first
/// line is heard starts there; the ones between share the time between by how many lines they have. `sung` is where
/// the singing starts and ends.
#[must_use]
pub fn place(parts: &[Section], said: &[Said], sung: (f64, f64), seconds: f64) -> (Vec<Section>, bool) {
    let mut out = parts.to_vec();
    if out.is_empty() {
        return (out, false);
    }
    let told = out.iter().all(|p| p.from.is_some_and(|f| f < seconds)) && out.windows(2).all(|w| w[0].from < w[1].from);
    if !told {
        for p in &mut out {
            p.from = None;
        }
        let mut next = 0;
        for p in &mut out {
            let line = plain(p.words.lines().next().unwrap_or(""));
            if line.len() < 2 {
                continue;
            }
            // The line may be heard as one stretch or run into the next.
            let hit = (next..said.len()).find(|&i| {
                let mut heard = plain(&said[i].text);
                let own = heard.len();
                if let Some(after) = said.get(i + 1) {
                    heard.extend(plain(&after.text));
                }
                let found = line.iter().filter(|w| heard.contains(w)).count() as f64 / line.len() as f64;
                let begins = line.iter().filter(|w| heard[..own].contains(w)).count() * 3 >= line.len();
                found >= 0.6 && begins
            });
            if let Some(i) = hit {
                p.from = Some(said[i].from);
                next = i + 1;
            }
        }
    }
    let placed = out.iter().filter(|p| !p.words.is_empty()).all(|p| p.from.is_some());
    // Singing that starts after a while has music of its own before it.
    let first = out[0].from.unwrap_or(if out[0].words.is_empty() { 0.0 } else { sung.0 });
    if !out[0].words.is_empty() && first > 4.0 {
        out[0].from = Some(first);
        out.insert(0, Section { name: "Intro".into(), words: String::new(), from: Some(0.0) });
    } else {
        out[0].from = Some(0.0);
    }
    let weight = |p: &Section| p.words.lines().count().max(2) as f64;
    let mut i = 0;
    while i < out.len() {
        let end = (i + 1..out.len()).find(|&k| out[k].from.is_some()).unwrap_or(out.len());
        let from = out[i].from.unwrap_or(0.0);
        // The last words end where the singing does, unless a part with none follows them.
        let to = out.get(end).and_then(|p| p.from).unwrap_or(if out[out.len() - 1].words.is_empty() { seconds } else { sung.1.clamp(from + 1.0, seconds.max(from + 1.0)) });
        let all: f64 = out[i..end].iter().map(weight).sum();
        let mut at = from;
        for k in i..end {
            out[k].from = Some(at);
            at += (to - from) * weight(&out[k]) / all;
        }
        i = end;
    }
    (out, placed)
}

/// Where a voice on its own starts and ends: the first and last tenth of a second within 30 dB of its loudest.
#[must_use]
pub fn sung(voice: &Sound) -> (f64, f64) {
    let step = (voice.rate / 10.0) as usize;
    let loud: Vec<f64> = voice.left.chunks(step.max(1)).map(|c| c.iter().map(|v| f64::from(v * v)).sum::<f64>() / c.len() as f64).collect();
    let floor = loud.iter().fold(0.0, |a: f64, b| a.max(*b)) / 1000.0;
    let at = |i: usize| i as f64 / 10.0;
    match (loud.iter().position(|l| *l > floor), loud.iter().rposition(|l| *l > floor)) {
        (Some(a), Some(b)) => (at(a), at(b + 1)),
        _ => (0.0, voice.left.len() as f64 / voice.rate),
    }
}

/// `old` with `from` to `to` seconds taken from `new`, passing from one to the other over a few hundredths of a second.
#[must_use]
pub fn splice(old: &Sound, new: &Sound, from: f64, to: f64) -> Sound {
    const FADE: f64 = 0.04;
    let side = |a: &[f32], b: &[f32]| -> Vec<f32> {
        let gain = |t: f64| ((t - from) / FADE).clamp(0.0, 1.0).min(((to - t) / FADE).clamp(0.0, 1.0)) as f32;
        a.iter().enumerate().map(|(i, x)| { let g = gain(i as f64 / old.rate); x + (b.get(i).copied().unwrap_or(0.0) - x) * g }).collect()
    };
    let new = if (new.rate - old.rate).abs() < 1.0 { new.clone() } else {
        let (mut left, mut right) = (Vec::new(), Vec::new());
        let mut resample = mobius_audio::record::Resample::new(new.rate, old.rate);
        for i in 0..new.left.len() {
            resample.push((new.left[i], new.right[i]), |(l, r)| { left.push(l); right.push(r); });
        }
        Sound { rate: old.rate, left, right }
    };
    Sound { rate: old.rate, left: side(&old.left, &new.left), right: side(&old.right, &new.right) }
}

/// A sound as the bytes of a WAV.
///
/// # Errors
/// When it cannot be written.
pub fn wav(sound: &Sound) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    mobius_audio::wav::write(&mut out, &sound.left, &sound.right, sound.rate.round() as u32).map_err(|e| e.to_string())?;
    Ok(out)
}

/// The parts as the window and the file beside the song have them.
#[must_use]
pub fn listed(parts: &[Section]) -> Value {
    parts.iter().map(|p| json!({ "name": p.name, "words": p.words, "from": p.from.map(|f| (f * 100.0).round() / 100.0) })).collect()
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::net::TcpListener;
    use std::sync::mpsc::{Receiver, channel};

    /// A stand-in service: answers each request with `answer(method and path, body)`, and keeps what it was sent.
    fn serve(answer: fn(&str, &Value) -> (&'static str, Vec<u8>)) -> (String, Receiver<(String, Value)>) {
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
                std::io::Read::read_exact(&mut reader, &mut body).unwrap();
                let body = serde_json::from_slice(&body).unwrap_or(Value::Null);
                let call = first.split(' ').take(2).collect::<Vec<_>>().join(" ");
                let (kind, out) = answer(&call, &body);
                let _ = tx.send((call, body));
                write!(stream, "HTTP/1.1 200 X\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", out.len()).unwrap();
                stream.write_all(&out).unwrap();
            }
        });
        (url, rx)
    }

    fn tone(seconds: f64) -> Vec<u8> {
        let left: Vec<f32> = (0..(seconds * 8_000.0) as usize).map(|i| (i as f32 * 0.05).sin() * 0.5).collect();
        wav(&Sound { rate: 8_000.0, right: left.clone(), left }).unwrap()
    }

    fn to(gateway: &str, address: &str) -> Service {
        Service { gateway: gateway.into(), address: address.into(), key: Some("k".into()), model: "lyria-4".into() }
    }

    fn names(parts: &[Section]) -> Vec<(&str, Option<f64>)> {
        parts.iter().map(|p| (p.name.as_str(), p.from)).collect()
    }

    #[test]
    fn words_are_read_into_their_parts_however_they_are_written() {
        let parts = read("[Verse 1]\nMorning on the grey water\nBoats going out\n\n[Chorus: loud]\nWhere the two oceans meet\n\n[Outro]");
        assert_eq!(names(&parts), [("Verse 1", None), ("Chorus", None), ("Outro", None)]);
        assert_eq!(parts[0].words, "Morning on the grey water\nBoats going out");
        assert_eq!(tagged(&parts), "[Verse 1]\nMorning on the grey water\nBoats going out\n\n[Chorus]\nWhere the two oceans meet\n\n[Outro]");
        // With times, as a service answers.
        let timed = read("[0:00 - 0:10] Intro: \n[0:10 - 0:32] **Verse 1:**\nMorning on the water\n**[1:05] [Chorus]**\nWhere they meet");
        assert_eq!(names(&timed), [("Intro", Some(0.0)), ("Verse 1", Some(10.0)), ("Chorus", Some(65.0))]);
        // No parts named: each stretch between empty lines is a verse. A line in brackets of its own is still sung.
        let plain = read("One line\nTwo lines\n\nAnother verse\n(ooh, ooh)");
        assert_eq!(names(&plain), [("Verse", None), ("Verse", None)]);
        assert_eq!(plain[1].words, "Another verse\n(ooh, ooh)");
        assert!(read("I said this:\nnothing").iter().all(|p| p.name == "Verse"));
    }

    fn part(name: &str, words: &str) -> Section {
        Section { name: name.into(), words: words.into(), from: None }
    }

    #[test]
    fn a_part_starts_where_its_first_line_is_heard_and_the_rest_share_the_time() {
        let parts = [part("Verse", "Morning on the grey water\nBoats going out one by one"), part("Chorus", "Where the two oceans meet\nThat is where I will be"), part("Verse", "Hold the light a little longer\nLet the evening take its time")];
        let said = |from: f64, text: &str| Said { from, to: from + 4.0, text: text.into() };
        let heard = [said(8.0, "Morning on the grey water"), said(14.0, "both going out one by one"), said(24.0, "Where the two oceans"), said(26.0, "meet, that is where I'll be"), said(41.0, "Hold the light a little longer")];
        let (out, placed) = place(&parts, &heard, (8.0, 58.0), 64.0);
        assert!(placed);
        assert_eq!(names(&out), [("Intro", Some(0.0)), ("Verse", Some(8.0)), ("Chorus", Some(24.0)), ("Verse", Some(41.0))]);
        // One not heard goes between the two that were.
        let (out, placed) = place(&parts, &[said(2.0, "Morning on the grey water"), said(40.0, "Hold the light a little longer")], (2.0, 58.0), 64.0);
        assert!(!placed);
        assert_eq!(names(&out), [("Verse", Some(0.0)), ("Chorus", Some(20.0)), ("Verse", Some(40.0))]);
        // Nothing heard: shared between where the singing starts and ends.
        let (out, placed) = place(&parts, &[], (10.0, 40.0), 64.0);
        assert!(!placed);
        assert_eq!(names(&out), [("Intro", Some(0.0)), ("Verse", Some(10.0)), ("Chorus", Some(20.0)), ("Verse", Some(30.0))]);
        // Times the maker gave are kept.
        let told: Vec<Section> = parts.iter().zip([0.0, 12.0, 30.0]).map(|(p, t)| Section { from: Some(t), ..p.clone() }).collect();
        assert!(place(&told, &[], (0.0, 60.0), 64.0).1);
        assert_eq!(names(&place(&told, &[], (0.0, 60.0), 64.0).0)[1], ("Chorus", Some(12.0)));
        assert_eq!(place(&[], &[], (0.0, 1.0), 1.0).0, []);
    }

    #[test]
    fn a_part_sung_again_leaves_the_rest_as_it_was() {
        let flat = |v: f32, rate: f64| Sound { rate, left: vec![v; (rate * 4.0) as usize], right: vec![v; (rate * 4.0) as usize] };
        let out = splice(&flat(0.1, 8_000.0), &flat(0.9, 8_000.0), 1.0, 2.0);
        assert_eq!((out.left[7_999], out.left[12_000], out.left[16_001], out.left.len()), (0.1, 0.9, 0.1, 32_000));
        // Never a jump from one to the other.
        assert!(out.left.windows(2).all(|w| (w[1] - w[0]).abs() < 0.01));
        // Another rate is brought to the song's.
        let other = splice(&flat(0.1, 8_000.0), &flat(0.9, 16_000.0), 1.0, 2.0);
        assert!((other.left[12_000] - 0.9).abs() < 1e-3 && other.left.len() == 32_000);
        let mut voice = flat(0.0, 8_000.0);
        voice.left[8_000..16_000].fill(0.5);
        assert_eq!(sung(&voice), (1.0, 2.0));
    }

    #[test]
    fn on_this_computer_the_planner_writes_what_is_left_out() {
        let (url, sent) = serve(|call, _| match call {
            "POST /lm" => ("application/json", br#"{"id":"1"}"#.to_vec()),
            "POST /synth" => ("application/json", br#"{"id":"2"}"#.to_vec()),
            c if c.starts_with("GET /job?id=1&result") => ("application/json", br#"[{"caption":"fuller","lyrics":"[Verse]\nWritten for you","bpm":84,"keyscale":"G major","timesignature":"4","duration":60,"audio_codes":"1,2"}]"#.to_vec()),
            c if c.starts_with("GET /job?id=2&result") => ("audio/wav", tone(2.0)),
            _ => ("application/json", br#"{"status":"done"}"#.to_vec()),
        });
        let ask = Ask::of(&json!({ "prompt": "a warm folk song" })).unwrap();
        let made = here(&url, &ask).unwrap_or_else(|f| panic!("{}", f.message));
        assert_eq!((made.tempo, made.key.as_str(), made.signature, made.words[0].words.as_str()), (Some(84.0), "G major", Some((4, 4)), "Written for you"));
        let calls: Vec<(String, Value)> = sent.try_iter().collect();
        let lm = &calls.iter().find(|(c, _)| c == "POST /lm").unwrap().1;
        assert_eq!((lm["lyrics"].as_str(), lm.get("bpm"), lm.get("duration")), (Some(""), None, None));
        let synth = &calls.iter().find(|(c, _)| c == "POST /synth").unwrap().1;
        assert_eq!((synth["lyrics"].as_str(), synth["caption"].as_str(), synth["audio_codes"].as_str()), (Some("[Verse]\nWritten for you"), Some("fuller"), Some("1,2")));
        assert!(here("", &ask).is_err_and(|f| f.setup));
    }

    #[test]
    fn openrouter_sends_the_song_in_pieces_with_its_words() {
        let (url, sent) = serve(|_, _| {
            let sound = mobius_workspace::photos::base64_encode(&tone(1.0));
            let (a, b) = sound.split_at(1001);
            let event = |v: Value| format!("data: {v}\n\n");
            let mut out = ": keep alive\n\n".to_owned();
            out.push_str(&event(json!({ "choices": [{ "delta": { "content": "Here is your song.\n\n[Verse]\nMorning\n\n[Chorus]\nOceans" } }] })));
            out.push_str(&event(json!({ "choices": [{ "delta": { "audio": { "data": a } } }] })));
            out.push_str(&event(json!({ "choices": [{ "delta": { "audio": { "data": b } } }], "usage": { "cost": 0.1 } })));
            out.push_str("data: [DONE]\n\n");
            ("text/event-stream", out.into_bytes())
        });
        let made = away(&to("openrouter", &url), &Ask::of(&json!({ "prompt": "a warm folk song", "seconds": 90, "tempo": 84, "key": "G major" })).unwrap()).unwrap();
        assert_eq!((made.sound.left.len(), made.cost), (8_000, Some(0.1)));
        assert_eq!(names(&made.words), [("Verse", None), ("Chorus", None)]);
        let (call, body) = sent.recv().unwrap();
        assert_eq!((call.as_str(), body["stream"].as_bool()), ("POST /chat/completions", Some(true)));
        let told = body["messages"][0]["content"].as_str().unwrap();
        assert!(told.contains("1 minute and 30 seconds") && told.contains("84 BPM") && told.contains("In G major") && told.contains("Write the lyrics too"), "{told}");
    }

    #[test]
    fn gemini_makes_the_song_in_the_background() {
        static ASKED: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let (url, sent) = serve(|call, _| {
            if call.starts_with("POST") || ASKED.fetch_add(1, std::sync::atomic::Ordering::SeqCst) == 0 {
                return ("application/json", br#"{"id":"v1_x","status":"in_progress"}"#.to_vec());
            }
            let sound = mobius_workspace::photos::base64_encode(&tone(1.0));
            ("application/json", json!({ "status": "completed", "steps": [{ "type": "model_output", "content": [{ "type": "text", "text": "[0:00 - 0:20] Verse:\nMorning\n[0:20 - 0:40] Chorus:\nOceans" }, { "type": "audio", "data": sound }] }] }).to_string().into_bytes())
        });
        let made = away(&to("gemini", &format!("{url}/v1beta/openai")), &Ask::of(&json!({ "prompt": "folk", "words": "[Verse]\nMorning light\n\n[Chorus]\nTwo oceans" })).unwrap()).unwrap();
        // The words given are the ones kept, with the times it answered.
        assert_eq!(names(&made.words), [("Verse", Some(0.0)), ("Chorus", Some(20.0))]);
        assert_eq!((made.words[0].words.as_str(), made.cost), ("Morning light", Some(0.10)));
        let (call, body) = sent.recv().unwrap();
        assert_eq!(call, "POST /v1beta/interactions");
        assert!(body["input"][0]["text"].as_str().unwrap().ends_with("Sing exactly these lyrics:\n\n[Verse]\nMorning light\n\n[Chorus]\nTwo oceans"));
    }

    #[test]
    fn an_ask_is_kept_within_what_can_be_made() {
        assert!(Ask::of(&json!({ "prompt": " " })).is_err());
        assert!(Ask::of(&json!({ "prompt": "x", "words": "la ".repeat(3000) })).is_err());
        let a = Ask::of(&json!({ "prompt": "x", "words": "just lines", "seconds": 900, "tempo": 83.7, "key": "H", "signature": [3, 4] })).unwrap();
        assert_eq!((a.words.as_str(), a.seconds, a.tempo, a.key.as_str(), a.signature), ("[Verse]\njust lines", Some(LONGEST), Some(84), "", Some((3, 4))));
    }
}
