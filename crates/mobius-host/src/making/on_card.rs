//! Pictures and short shots made on this computer, for nothing: stable-diffusion.cpp's `sd-server` (MIT), which Mobius
//! downloads on request and runs while it is used (sound_local.rs). FLUX.2 klein 4B (Apache-2.0) makes the pictures, new
//! or from others; FastWan 2.2 5B (Apache-2.0) makes the shots, from words or from the picture they start on.
//!
//! Both are asked in the same way: `POST /sdcpp/v1/img_gen` or `/vid_gen` takes the work, `GET /sdcpp/v1/jobs/{id}` says
//! how it is going and holds what was made, as base64. Nothing leaves this computer.

use std::io::Read;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

/// The gateway's name for this computer in a chosen model (`device|…`), and what people read.
pub const HERE: &str = "device";
pub const HERE_NAME: &str = "On this computer";
pub const PICTURE_MODEL: &str = "flux-2-klein-4b";
pub const SHOT_MODEL: &str = "fastwan-2.2-5b";

/// The most an answer may be: five seconds of film as base64, with room.
const MAX_ANSWER: u64 = 200 * 1024 * 1024;
/// How long one picture may take, those asked for before it included: a card that is short of memory is slow.
const PATIENCE: Duration = Duration::from_secs(30 * 60);
/// FastWan's own: film at 16 pictures a second, made in three steps at these strengths.
pub const SHOT_RATE: u32 = 16;
const SHOT_STEPS: [f64; 4] = [1.0, 0.757, 0.522, 0.0];

fn agent(whole: Duration) -> ureq::Agent {
    ureq::Agent::config_builder().max_redirects(0).http_status_as_error(false).timeout_connect(Some(Duration::from_secs(5))).timeout_global(Some(whole)).build().into()
}

fn read(response: ureq::http::Response<ureq::Body>) -> Result<(u16, Value), String> {
    let status = response.status().as_u16();
    let mut body = Vec::new();
    response.into_body().into_reader().take(MAX_ANSWER).read_to_end(&mut body).map_err(|e| e.to_string())?;
    Ok((status, serde_json::from_slice(&body).unwrap_or(Value::Null)))
}

/// What the program says went wrong, in one line.
fn why(body: &Value) -> String {
    let said: String = body.pointer("/error/message").or_else(|| body.get("error")).or_else(|| body.get("message")).and_then(Value::as_str).unwrap_or("").chars().take(300).collect();
    // The card's memory is the one thing a person can do something about.
    let low = said.to_lowercase();
    if low.contains("memory") || low.contains("alloc") { "the graphics card ran out of memory. Close other programs that use it, and try again.".into() } else if said.is_empty() { "the program did not say why.".into() } else { said }
}

/// Something for a seed: two of the same words are two pictures.
pub(crate) fn seed() -> u32 {
    use std::hash::{BuildHasher, Hasher};
    (std::collections::hash_map::RandomState::new().build_hasher().finish() >> 33) as u32
}

fn submit(address: &str, path: &str, body: &Value) -> Result<String, String> {
    let sent = agent(Duration::from_secs(120)).post(&format!("{address}{path}")).header("Content-Type", "application/json").send(body.to_string().as_bytes());
    let (status, body) = sent.map_err(|e| format!("What makes them on this computer did not answer: {e}")).and_then(read)?;
    match body["id"].as_str() {
        Some(id) if (200..300).contains(&status) && !id.is_empty() => Ok(id.to_owned()),
        _ => Err(format!("It could not be made on this computer: {}", why(&body))),
    }
}

/// How work asked for is going.
#[derive(Debug, PartialEq)]
pub enum Now {
    Making,
    /// What was made, as base64.
    Made(String),
    Failed(String),
}

/// Asks how the work is going. `Err` when nothing answers.
pub fn look(address: &str, job: &str) -> Result<Now, String> {
    let (status, body) = agent(Duration::from_secs(120)).get(&format!("{address}/sdcpp/v1/jobs/{job}")).call().map_err(|e| format!("What makes them on this computer did not answer: {e}")).and_then(read)?;
    if matches!(status, 404 | 410) {
        return Ok(Now::Failed("It was not finished on this computer. Make it again.".into()));
    }
    if !(200..300).contains(&status) {
        return Err(format!("It could not be made on this computer: {}", why(&body)));
    }
    Ok(match body["status"].as_str().unwrap_or("") {
        "completed" => match body.pointer("/result/images/0/b64_json").or_else(|| body.pointer("/result/b64_json")).and_then(Value::as_str) {
            Some(data) if !data.is_empty() => Now::Made(data.to_owned()),
            _ => Now::Failed("Nothing came out of it on this computer. Try again.".into()),
        },
        "failed" | "cancelled" => Now::Failed(format!("It could not be made on this computer: {}", why(&body))),
        _ => Now::Making,
    })
}

/// The size a picture is made at: about a megapixel, as the model was taught.
fn picture_size(shape: &str) -> (u32, u32) {
    match shape {
        "wide" => (1344, 768),
        "tall" => (768, 1344),
        _ => (1024, 1024),
    }
}

/// Makes one picture and waits for it. `references` are `data:` addresses of pictures to work from. Answers a PNG as base64.
pub fn picture(address: &str, prompt: &str, shape: &str, references: &[String]) -> Result<String, String> {
    let (width, height) = picture_size(shape);
    made(address, &json!({
        "prompt": prompt, "width": width, "height": height, "seed": seed(), "batch_count": 1, "ref_images": references,
        "sample_params": { "sample_method": "euler", "sample_steps": 4, "guidance": { "txt_cfg": 1.0 } },
        "output_format": "png", "embed_image_metadata": false,
    }))
}

fn made(address: &str, body: &Value) -> Result<String, String> {
    let job = submit(address, "/sdcpp/v1/img_gen", body)?;
    let since = Instant::now();
    let mut quiet = 0;
    while since.elapsed() < PATIENCE {
        std::thread::sleep(Duration::from_millis(if cfg!(debug_assertions) { 50 } else { 400 }));
        match look(address, &job) {
            Ok(Now::Made(data)) => return Ok(data),
            Ok(Now::Failed(e)) => return Err(e),
            Ok(Now::Making) => quiet = 0,
            // The program is on this computer: when it does not answer three times running, it has stopped.
            Err(e) if quiet >= 2 => return Err(e),
            Err(_) => quiet += 1,
        }
    }
    Err("It took more than half an hour on this computer, so Mobius stopped waiting.".into())
}

/// Asks for a shot. Answers with the program's name for the work.
pub fn shot(address: &str, words: &str, seconds: u32, shape: &str, first: Option<&str>) -> Result<String, String> {
    let (width, height) = match shape { "9:16" => (480, 832), "1:1" => (640, 640), _ => (832, 480) };
    submit(address, "/sdcpp/v1/vid_gen", &json!({
        "prompt": words, "width": width, "height": height, "seed": seed(), "init_image": first,
        // One more than whole groups of four, as the model makes them.
        "video_frames": seconds * SHOT_RATE + 1, "fps": SHOT_RATE,
        "sample_params": { "sample_method": "lcm", "sample_steps": SHOT_STEPS.len() - 1, "custom_sigmas": SHOT_STEPS, "guidance": { "txt_cfg": 1.0 } },
        // Its pictures are put together in pieces, or a card with 12 GB runs out at the very end.
        "vae_tiling_params": { "enabled": true, "tile_size_w": 256, "tile_size_h": 256 },
        "output_format": "webm", "output_compression": 95,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    /// A stand-in program: keeps what it was sent and gives each answer in turn.
    fn program(answers: Vec<(u16, Value)>) -> (String, Arc<Mutex<Vec<(String, Value)>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let asked = Arc::new(Mutex::new(Vec::new()));
        let keep = Arc::clone(&asked);
        std::thread::spawn(move || {
            for (status, answer) in answers {
                let (mut s, _) = listener.accept().unwrap();
                let mut from = BufReader::new(s.try_clone().unwrap());
                let (mut first, mut line, mut length) = (String::new(), String::new(), 0);
                from.read_line(&mut first).unwrap();
                while from.read_line(&mut line).is_ok() && line.trim() != "" {
                    if let Some(n) = line.to_lowercase().strip_prefix("content-length:") {
                        length = n.trim().parse().unwrap();
                    }
                    line.clear();
                }
                let mut body = vec![0; length];
                from.read_exact(&mut body).unwrap();
                keep.lock().unwrap().push((first.trim().trim_end_matches(" HTTP/1.1").to_owned(), serde_json::from_slice(&body).unwrap_or(Value::Null)));
                let text = answer.to_string();
                let _ = write!(s, "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{text}", text.len());
            }
        });
        (address, asked)
    }

    #[test]
    fn a_picture_is_asked_for_and_waited_for() {
        let (at, asked) = program(vec![
            (202, json!({ "id": "job_1" })),
            (200, json!({ "status": "queued", "result": null })),
            (200, json!({ "status": "generating" })),
            (200, json!({ "status": "completed", "result": { "images": [{ "index": 0, "b64_json": "iVBORw0KGgo=" }] } })),
        ]);
        assert_eq!(picture(&at, "a kite", "wide", &["data:image/png;base64,AA".into()]), Ok("iVBORw0KGgo=".into()));
        let asked = asked.lock().unwrap();
        assert_eq!(asked[0].0, "POST /sdcpp/v1/img_gen");
        assert_eq!((&asked[0].1["width"], &asked[0].1["height"], &asked[0].1["ref_images"][0]), (&json!(1344), &json!(768), &json!("data:image/png;base64,AA")));
        assert_eq!(asked[0].1["sample_params"]["sample_steps"], 4);
        assert_eq!(asked[1].0, "GET /sdcpp/v1/jobs/job_1");
    }

    #[test]
    fn what_goes_wrong_is_said_in_words() {
        let (at, _) = program(vec![(202, json!({ "id": "j" })), (200, json!({ "status": "failed", "error": { "code": "x", "message": "ggml: failed to allocate buffer" } }))]);
        assert!(picture(&at, "a", "square", &[]).unwrap_err().contains("ran out of memory"));
        let (at, _) = program(vec![(503, json!({ "error": "No current model is configured" }))]);
        assert_eq!(picture(&at, "a", "square", &[]).unwrap_err(), "It could not be made on this computer: No current model is configured");
        let (at, _) = program(vec![(404, json!({}))]);
        assert_eq!(look(&at, "j"), Ok(Now::Failed("It was not finished on this computer. Make it again.".into())));
        assert!(look("http://127.0.0.1:9", "j").is_err());
    }

    #[test]
    fn a_shot_is_asked_for_in_frames_the_model_makes() {
        let (at, asked) = program(vec![(202, json!({ "id": "v1" })), (200, json!({ "status": "completed", "result": { "b64_json": "GkXf", "mime_type": "video/webm" } }))]);
        assert_eq!(shot(&at, "waves", 5, "9:16", Some("data:image/jpeg;base64,AA")), Ok("v1".into()));
        assert_eq!(look(&at, "v1"), Ok(Now::Made("GkXf".into())));
        let sent = &asked.lock().unwrap()[0].1;
        assert_eq!((&sent["video_frames"], &sent["fps"], &sent["width"]), (&json!(81), &json!(16), &json!(480)));
        assert_eq!(sent["sample_params"]["custom_sigmas"], json!([1.0, 0.757, 0.522, 0.0]));
    }
}
