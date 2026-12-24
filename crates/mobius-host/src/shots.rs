//! Making shots for Video: a few seconds of film from words, from a picture it starts on, or between two pictures. A
//! service takes the request and works on it for a minute or more, so what was asked is kept in the project (`made.json`)
//! before anything is waited for: a shot paid for is fetched even when Mobius was closed meanwhile.
//!
//! OpenRouter has one address for every maker's models (`POST /videos`, asked again at `/videos/{id}`, the film at
//! `/videos/{id}/content`). xAI has its own (`POST /videos/generations`, asked again at `/videos/{id}`, the film at an
//! address the answer names).

use std::collections::HashSet;
use std::io::Read;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use mobius_workspace::video::Video;
use serde_json::{Value, json};

use crate::images::Service;

/// The most a shot's file may be.
const MAX_FILM: u64 = 400 * 1024 * 1024;
const MAX_ANSWER: u64 = 4 * 1024 * 1024;
/// How long a shot may take before Mobius stops asking after it.
const PATIENCE: Duration = Duration::from_secs(45 * 60);
pub const TOOL: &str = "video.make_shot";

/// A model that makes shots.
pub struct ShotModel {
    pub gateway: &'static str,
    pub id: &'static str,
    pub label: &'static str,
    /// The lengths offered, in seconds; each is one the service takes.
    pub seconds: &'static [u32],
    pub shapes: &'static [&'static str],
    /// About what a second costs in US dollars at 720p, without sound and with it.
    pub silent: f64,
    pub sound: f64,
    /// Whether it can end on a picture as well as start on one.
    pub ends: bool,
}

const LONG: &[u32] = &[4, 6, 8, 10, 15];
const VEO: &[u32] = &[4, 6, 8];
const WIDE_TALL: &[&str] = &["16:9", "9:16"];
const ALL: &[&str] = &["16:9", "9:16", "1:1"];

#[allow(clippy::too_many_arguments)]
const fn model(gateway: &'static str, id: &'static str, label: &'static str, seconds: &'static [u32], shapes: &'static [&'static str], silent: f64, sound: f64, ends: bool) -> ShotModel {
    ShotModel { gateway, id, label, seconds, shapes, silent, sound, ends }
}

/// The models offered, with prices as the services had them in December 2026. The first of a service the person has is
/// used until they choose another.
pub const MODELS: &[ShotModel] = &[
    model("openrouter", "google/veo-3.1-lite", "Veo 3.1 Lite", VEO, WIDE_TALL, 0.03, 0.05, true),
    model("openrouter", "google/gemini-omni-1.2-flash", "Gemini Omni 1.2 Flash", LONG, WIDE_TALL, 0.07, 0.07, true),
    model("openrouter", "google/veo-3.1-fast", "Veo 3.1 Fast", VEO, WIDE_TALL, 0.08, 0.10, true),
    model("openrouter", "google/veo-3.1", "Veo 3.1", VEO, WIDE_TALL, 0.20, 0.40, true),
    model("openrouter", "alibaba/wan-3.0", "Wan 3.0", LONG, ALL, 0.10, 0.10, true),
    model("openrouter", "bytedance/seedance-2.6-flash", "Seedance 2.6 Flash", LONG, ALL, 0.10, 0.10, true),
    model("openrouter", "bytedance/seedance-2.6", "Seedance 2.6", LONG, ALL, 0.25, 0.25, true),
    model("openrouter", "x-ai/grok-imagine-video-1.5-lite", "Grok Imagine 1.5 Lite", LONG, ALL, 0.03, 0.03, false),
    model("openrouter", "x-ai/grok-imagine-video-1.5", "Grok Imagine 1.5", LONG, ALL, 0.14, 0.14, true),
    model("xai", "grok-imagine-video-1.5-lite", "Grok Imagine 1.5 Lite", LONG, ALL, 0.03, 0.03, false),
    model("xai", "grok-imagine-video-1.5", "Grok Imagine 1.5", LONG, ALL, 0.14, 0.14, true),
];

pub fn find(gateway: &str, id: &str) -> Option<&'static ShotModel> {
    MODELS.iter().find(|m| m.gateway == gateway && m.id == id)
}

pub fn tool_descriptions() -> Vec<Value> {
    vec![json!({
        "name": TOOL,
        "description": "Make a new shot for a Video project from a description, with the video model chosen in Settings, AI model, Video. It costs money on the person's account, by the second. It takes a minute or more: this answers as soon as the shot is being made, and the finished clip arrives in the project's footage (see video.clips), where a cut can use it.",
        "capability": "video.generate",
        "input_schema": { "type": "object", "properties": {
            "project": { "type": "string", "description": "The Video project." },
            "prompt": { "type": "string", "description": "What happens in the shot, how the camera moves, the light and the mood, in a few sentences. One shot, no cuts." },
            "seconds": { "type": "integer", "description": "How long, about. 6 when left out." },
            "shape": { "type": "string", "enum": ["16:9", "9:16", "1:1"], "description": "16:9 when left out." },
            "sound": { "type": "boolean", "description": "Whether it has sound of its own. True when left out." },
            "starts_on": { "type": "string", "description": "A photo it starts on, such as photos/Lisbon/Coastline.jpg. It is sent to the service." },
            "ends_on": { "type": "string", "description": "A photo it ends on, together with starts_on." }
        }, "required": ["project", "prompt"] }
    })]
}

pub fn is_shot_tool(name: &str) -> bool {
    name == TOOL
}

/// What a shot is to be.
pub struct Ask {
    pub words: String,
    pub seconds: u32,
    pub shape: String,
    pub sound: bool,
    /// `data:image/` addresses.
    pub first: Option<String>,
    pub last: Option<String>,
}

impl Ask {
    /// What this model cannot do of it, said before anything is sent or paid for.
    fn check(&self, m: &ShotModel) -> Result<(), String> {
        if self.words.trim().is_empty() && self.first.is_none() {
            return Err("Say what happens in the shot.".into());
        }
        if self.words.len() > 4000 {
            return Err("Say what happens in the shot in up to 4000 characters.".into());
        }
        if [&self.first, &self.last].into_iter().flatten().any(|p| !p.starts_with("data:image/")) {
            return Err("The picture could not be read.".into());
        }
        if self.last.is_some() && self.first.is_none() {
            return Err("A shot that ends on a picture has to start on one too.".into());
        }
        if self.last.is_some() && !m.ends {
            return Err(format!("{} can start on a picture but not end on one. Choose another model.", m.label));
        }
        if !m.shapes.contains(&self.shape.as_str()) {
            return Err(format!("{} makes wide and tall shots, not {} ones. Choose another model, or another shape for the film.", m.label, if self.shape == "1:1" { "square" } else { &self.shape }));
        }
        if !m.seconds.contains(&self.seconds) {
            return Err(format!("{} makes shots of {} seconds.", m.label, m.seconds.iter().map(u32::to_string).collect::<Vec<_>>().join(", ")));
        }
        Ok(())
    }
}

/// About what it will cost, in US dollars.
pub fn about(m: &ShotModel, seconds: u32, sound: bool) -> f64 {
    f64::from(seconds) * if sound { m.sound } else { m.silent }
}

fn agent(whole: Duration) -> ureq::Agent {
    ureq::Agent::config_builder().max_redirects(0).http_status_as_error(false).timeout_connect(Some(Duration::from_secs(15))).timeout_global(Some(whole)).build().into()
}

fn at(to: &Service, path: &str) -> String {
    format!("{}{path}", to.address.trim_end_matches('/'))
}

fn name(to: &Service) -> &'static str {
    crate::providers::find(&to.gateway).map_or("The video service", |g| g.name)
}

fn answer(response: ureq::http::Response<ureq::Body>) -> Result<(u16, Value), String> {
    let status = response.status().as_u16();
    let mut body = Vec::new();
    response.into_body().into_reader().take(MAX_ANSWER).read_to_end(&mut body).map_err(|e| e.to_string())?;
    Ok((status, serde_json::from_slice(&body).unwrap_or(Value::Null)))
}

/// What a service says went wrong: `error` is words, or an object with a message.
fn said(body: &Value) -> String {
    body.pointer("/error/message").or_else(|| body.get("error")).or_else(|| body.get("message")).and_then(Value::as_str).unwrap_or("").chars().take(300).collect()
}

fn problem(to: &Service, status: u16, body: &Value) -> String {
    match said(body) {
        s if s.is_empty() => format!("{} could not make the shot (HTTP {status}).", name(to)),
        s => format!("{} could not make the shot: {s}", name(to)),
    }
}

/// Asks for a shot. Answers with the service's own name for the work, to ask after it by.
fn submit(to: &Service, ask: &Ask) -> Result<String, String> {
    let words = if ask.words.trim().is_empty() { "The picture comes to life with small, natural movement." } else { ask.words.trim() };
    let mut body = json!({ "model": to.model, "prompt": words, "duration": ask.seconds, "resolution": "720p", "aspect_ratio": ask.shape, "generate_audio": ask.sound });
    let path = if to.gateway == "xai" {
        for (field, picture) in [("image", &ask.first), ("last_frame", &ask.last)] {
            if let Some(url) = picture {
                body[field] = json!({ "url": url });
            }
        }
        "/videos/generations"
    } else {
        let frames: Vec<Value> = [("first_frame", &ask.first), ("last_frame", &ask.last)]
            .into_iter()
            .filter_map(|(kind, picture)| picture.as_ref().map(|url| json!({ "type": "image_url", "image_url": { "url": url }, "frame_type": kind })))
            .collect();
        if !frames.is_empty() {
            body["frame_images"] = Value::Array(frames);
        }
        "/videos"
    };
    let mut request = agent(Duration::from_secs(120)).post(&at(to, path)).header("Content-Type", "application/json");
    if let Some(key) = &to.key {
        request = request.header("Authorization", &format!("Bearer {key}"));
    }
    let (status, body) = request.send(body.to_string().as_bytes()).map_err(|e| format!("Could not reach the video service: {e}")).and_then(answer)?;
    if !(200..300).contains(&status) {
        return Err(problem(to, status, &body));
    }
    let job = body.get("id").or_else(|| body.get("request_id")).and_then(Value::as_str).unwrap_or("");
    if job_ok(job) { Ok(job.to_owned()) } else { Err(format!("{} did not say how to ask after the shot.", name(to))) }
}

/// A service's name for its work goes into an address, so it holds nothing an address would read as something else.
fn job_ok(job: &str) -> bool {
    !job.is_empty() && job.len() <= 200 && job.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ':')) && !job.contains("..")
}

#[derive(Debug, PartialEq)]
enum Now {
    Making,
    /// Where the film is, and what it cost when the service says.
    Made { film: String, cost: Option<f64> },
    Failed(String),
}

fn get(to: &Service, url: &str, whole: Duration) -> Result<ureq::http::Response<ureq::Body>, String> {
    let mut request = agent(whole).get(url);
    // The key goes to the service's own address and nowhere else.
    if let (Some(key), true) = (&to.key, url.starts_with(&at(to, "/"))) {
        request = request.header("Authorization", &format!("Bearer {key}"));
    }
    request.call().map_err(|e| format!("Could not reach the video service: {e}"))
}

/// `Err` is a moment's trouble (no network, a busy service): worth asking again.
fn look(to: &Service, job: &str) -> Result<Now, String> {
    let (status, body) = get(to, &at(to, &format!("/videos/{job}")), Duration::from_secs(60)).and_then(answer)?;
    if status == 429 || status >= 500 {
        return Err(problem(to, status, &body));
    }
    if !(200..300).contains(&status) {
        return Ok(Now::Failed(problem(to, status, &body)));
    }
    Ok(match body["status"].as_str().unwrap_or("") {
        "completed" | "done" => {
            let film = if to.gateway == "xai" { body.pointer("/video/url").and_then(Value::as_str).unwrap_or("").to_owned() } else { at(to, &format!("/videos/{job}/content?index=0")) };
            let cost = body.pointer("/usage/cost").and_then(Value::as_f64).or_else(|| body.pointer("/usage/cost_in_usd_ticks").and_then(Value::as_f64).map(|t| t / 1e10)).filter(|c| c.is_finite() && *c >= 0.0);
            if film.is_empty() { Now::Failed(format!("{} finished without a film.", name(to))) } else { Now::Made { film, cost } }
        }
        "failed" | "cancelled" | "expired" | "error" => Now::Failed(problem(to, status, &body)),
        _ => Now::Making,
    })
}

/// Fetches the film. It may be passed on to where it is stored: over https, or at the service's own address.
fn fetch(to: &Service, film: &str) -> Result<Vec<u8>, String> {
    let own = at(to, "/");
    let mut url = film.to_owned();
    for _ in 0..4 {
        if !url.starts_with("https://") && !url.starts_with(&own) {
            return Err("The shot is at an address Mobius does not open.".into());
        }
        let response = get(to, &url, Duration::from_secs(600))?;
        let status = response.status().as_u16();
        if (300..400).contains(&status) {
            url = response.headers().get("location").and_then(|l| l.to_str().ok()).ok_or("The shot could not be fetched.")?.to_owned();
            continue;
        }
        if status != 200 {
            let body = answer(response)?.1;
            return Err(problem(to, status, &body));
        }
        let mut bytes = Vec::new();
        response.into_body().into_reader().take(MAX_FILM + 1).read_to_end(&mut bytes).map_err(|e| format!("The shot could not be fetched: {e}"))?;
        return if bytes.len() as u64 > MAX_FILM { Err("The shot is too big to keep.".into()) } else { Ok(bytes) };
    }
    Err("The shot could not be fetched.".into())
}

/// The ending a film's file takes, by its first bytes.
fn ending(bytes: &[u8]) -> Option<&'static str> {
    if bytes.get(4..8) == Some(b"ftyp") {
        Some("mp4")
    } else if bytes.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) {
        Some("webm")
    } else {
        None
    }
}

/// Several shots are made at once, and each writes to the same file.
static WRITING: Mutex<()> = Mutex::new(());
/// The shots being asked after now, by project and id, so none is followed twice.
static FOLLOWED: LazyLock<Mutex<HashSet<(String, String)>>> = LazyLock::new(Mutex::default);

fn held<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// The shots made for a project, the newest first.
pub fn takes(video: &Video, project: &str) -> Result<Vec<Value>, String> {
    let text = video.read_made(project)?;
    let read: Value = text.and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
    Ok(read["takes"].as_array().cloned().unwrap_or_default().into_iter().filter(|t| t["id"].is_string()).collect())
}

fn change(video: &Video, project: &str, edit: impl FnOnce(&mut Vec<Value>)) -> Result<(), String> {
    let _one = held(&WRITING);
    let mut all = takes(video, project)?;
    edit(&mut all);
    let lines = all.iter().map(|t| format!("    {t}")).collect::<Vec<_>>().join(",\n");
    video.save_made(project, &format!("{{\n  \"version\": 1,\n  \"takes\": [\n{lines}\n  ]\n}}\n"))
}

fn set(video: &Video, project: &str, id: &str, with: &Value) -> Result<(), String> {
    change(video, project, |all| {
        if let (Some(take), Some(with)) = (all.iter_mut().find(|t| t["id"] == id), with.as_object()) {
            for (k, v) in with {
                take[k] = v.clone();
            }
        }
    })
}

/// Asks for a shot and keeps that it was asked. Answers with the take, as `takes` lists it.
pub fn start(video: &Video, project: &str, to: &Service, ask: &Ask) -> Result<Value, String> {
    let model = find(&to.gateway, &to.model).ok_or("That model does not make shots here. Choose another.")?;
    ask.check(model)?;
    // Before anything is paid for: the project is there and can be written to.
    change(video, project, |_| ())?;
    let job = submit(to, ask)?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    let mut take = Value::Null;
    change(video, project, |all| {
        let mut n = all.len() + 1;
        while all.iter().any(|t| t["id"] == format!("t{n}")) {
            n += 1;
        }
        take = json!({
            "id": format!("t{n}"), "state": "making", "words": ask.words.trim(), "service": to.gateway, "model": to.model, "label": model.label, "job": job,
            "seconds": ask.seconds, "shape": ask.shape, "sound": ask.sound, "about": (about(model, ask.seconds, ask.sound) * 1e4).round() / 1e4, "at": now,
        });
        all.insert(0, take.clone());
    })?;
    Ok(take)
}

/// Asks after a shot until it is made or has failed, then keeps the film with the project's footage. `changed` is told
/// whenever something about it is new. Does nothing for one already being followed.
pub fn follow(video: &Video, project: &str, take: &Value, to: &Service, every: Duration, changed: &dyn Fn()) {
    let (Some(id), Some(job)) = (take["id"].as_str(), take["job"].as_str().filter(|j| job_ok(j))) else { return };
    let key = (project.to_owned(), id.to_owned());
    if !held(&FOLLOWED).insert(key.clone()) {
        return;
    }
    let result = wait(to, job, every);
    // Taken off the list meanwhile, or fetched by Mobius's helper program: nothing is kept twice.
    if !takes(video, project).is_ok_and(|all| all.iter().any(|t| t["id"] == id && t["state"] == "making")) {
        held(&FOLLOWED).remove(&key);
        return;
    }
    let with = match result.and_then(|(bytes, cost)| {
        let ext = ending(&bytes).ok_or("The service answered with a kind of film Mobius cannot play.")?;
        let clip = video.keep_clip(project, &crate::images::file_name(None, take["words"].as_str().unwrap_or(""), ext).replace("Picture.", "Shot."), &bytes)?;
        Ok((clip, cost))
    }) {
        Ok((clip, cost)) => json!({ "state": "made", "clip": clip, "cost": cost }),
        Err(message) => json!({ "state": "failed", "message": message }),
    };
    let _ = set(video, project, id, &with);
    held(&FOLLOWED).remove(&key);
    changed();
}

fn wait(to: &Service, job: &str, every: Duration) -> Result<(Vec<u8>, Option<f64>), String> {
    let since = Instant::now();
    let mut trouble = String::new();
    while since.elapsed() < PATIENCE {
        std::thread::sleep(every);
        match look(to, job) {
            Ok(Now::Making) => trouble.clear(),
            Ok(Now::Failed(why)) => return Err(why),
            Ok(Now::Made { film, cost }) => match fetch(to, &film) {
                Ok(bytes) => return Ok((bytes, cost)),
                Err(why) => trouble = why,
            },
            Err(why) => trouble = why,
        }
    }
    Err(if trouble.is_empty() { format!("{} was still not done after 45 minutes.", name(to)) } else { trouble })
}

/// The person has kept a take in the film: what it was made from stays known, and it is no longer one to choose from.
pub fn keep(video: &Video, project: &str, id: &str) -> Result<(), String> {
    set(video, project, id, &json!({ "kept": true }))
}

/// Takes one off the list. Its film goes out of the footage into the project's `Discarded` folder.
pub fn forget(video: &Video, project: &str, id: &str) -> Result<(), String> {
    let clip = takes(video, project)?.iter().find(|t| t["id"] == id).and_then(|t| t["clip"].as_str().map(str::to_owned));
    if let Some(clip) = clip {
        video.discard_clip(project, &clip)?;
    }
    change(video, project, |all| all.retain(|t| t["id"] != id))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask() -> Ask {
        Ask { words: "Waves".into(), seconds: 6, shape: "16:9".into(), sound: true, first: None, last: None }
    }

    #[test]
    fn every_model_offered_can_be_asked_for() {
        assert!(MODELS.iter().all(|m| crate::providers::find(m.gateway).is_some() && m.silent > 0.0 && m.sound >= m.silent && m.seconds.contains(&6) && m.shapes.contains(&"16:9")));
        let veo = find("openrouter", "google/veo-3.1-fast").unwrap();
        assert!((about(veo, 4, true) - 0.4).abs() < 1e-9 && (about(veo, 4, false) - 0.32).abs() < 1e-9);
    }

    #[test]
    fn what_a_model_cannot_do_is_said_before_it_is_asked() {
        let veo = find("openrouter", "google/veo-3.1-lite").unwrap();
        let lite = find("xai", "grok-imagine-video-1.5-lite").unwrap();
        let picture = Some("data:image/jpeg;base64,AA".to_owned());
        assert!(ask().check(veo).is_ok());
        assert!(Ask { words: String::new(), ..ask() }.check(veo).is_err());
        assert!(Ask { words: String::new(), first: picture.clone(), ..ask() }.check(veo).is_ok());
        assert!(Ask { shape: "1:1".into(), ..ask() }.check(veo).unwrap_err().contains("square"));
        assert!(Ask { seconds: 5, ..ask() }.check(veo).unwrap_err().contains("4, 6, 8"));
        assert!(Ask { last: picture.clone(), ..ask() }.check(veo).unwrap_err().contains("start on one"));
        assert!(Ask { first: picture.clone(), last: picture.clone(), ..ask() }.check(lite).unwrap_err().contains("not end on one"));
        assert!(Ask { first: Some("https://example.com/a.jpg".into()), ..ask() }.check(veo).is_err());
    }

    #[test]
    fn a_services_name_for_its_work_cannot_change_the_address() {
        assert!(job_ok("vid_01-ab.c:9") && !job_ok("") && !job_ok("../models") && !job_ok("a/b") && !job_ok("a?b") && !job_ok("a..b"));
        assert_eq!((ending(b"\0\0\0\x18ftypmp42"), ending(&[0x1a, 0x45, 0xdf, 0xa3]), ending(b"<html>")), (Some("mp4"), Some("webm"), None));
        assert_eq!((said(&json!({ "error": "no" })), said(&json!({ "error": { "message": "why" } })), said(&Value::Null)), ("no".into(), "why".into(), String::new()));
    }
}
