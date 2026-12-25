//! A 3D model from a picture, made on this computer for nothing: TRELLIS.2 (Microsoft, MIT) in trellis.cpp's
//! `trellis-server` (MIT), which Mobius downloads on request and runs while it is used (sound_local.rs).
//!
//! `POST /jobs` takes the pictures and what is wanted, `GET /jobs/{id}` says how it is going, and `/jobs/{id}/result` is
//! the model as a `.glb`. The takes are kept with the scene's files, as finished shots are (shots.rs), as `kind: "model"`.
//! Nothing leaves this computer.

use std::io::Read;
use std::time::{Duration, Instant};

use base64::Engine as _;
use mobius_workspace::video::Video;
use serde_json::{Value, json};

use crate::making::images::Service;

/// The biggest picture taken, and the most sides of one thing.
const MAX_PICTURE: usize = 20 * 1024 * 1024;
pub const MAX_PICTURES: usize = 4;
/// The biggest model fetched.
const MAX_MODEL: u64 = 256 * 1024 * 1024;
/// How long one may take, those asked for before it included.
const PATIENCE: Duration = Duration::from_secs(3 * 60 * 60);
const SIDES: [&str; 4] = ["front", "left", "back", "right"];

/// What a model is made from, and how.
#[derive(Debug, Default, PartialEq)]
pub struct Ask {
    pub pictures: Vec<Picture>,
    /// What it is called: the object's name, and the file's.
    pub name: String,
    /// `quick`, `fine` or `finest`.
    pub detail: String,
    /// Few faces, for games.
    pub few: bool,
    /// Given bones once it is kept (the window's work).
    pub bones: bool,
}

#[derive(Debug, PartialEq)]
pub struct Picture {
    pub bytes: Vec<u8>,
    pub jpeg: bool,
    /// Which side of the thing it shows, from [`SIDES`].
    pub side: String,
}

impl Ask {
    /// From the window's `{ pictures: [{ dataUrl, side }], name, detail, few }`.
    pub fn read(v: &Value) -> Result<Ask, String> {
        let mut pictures = Vec::new();
        for (i, p) in v["pictures"].as_array().into_iter().flatten().enumerate() {
            let (head, data) = p["dataUrl"].as_str().and_then(|u| u.split_once(";base64,")).ok_or("A picture has to be a PNG or a JPEG.")?;
            let bytes = base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| "That picture could not be read.")?;
            let jpeg = bytes.starts_with(&[0xff, 0xd8, 0xff]);
            if !head.starts_with("data:image/") || !(jpeg || bytes.starts_with(b"\x89PNG")) {
                return Err("A picture has to be a PNG or a JPEG.".into());
            }
            if bytes.len() > MAX_PICTURE {
                return Err("That picture is too big.".into());
            }
            let side = p["side"].as_str().filter(|s| SIDES.contains(s)).unwrap_or(SIDES[i.min(3)]).to_owned();
            if pictures.iter().any(|q: &Picture| q.side == side) {
                return Err(format!("Two pictures are of the {side}. Say which side each one shows."));
            }
            pictures.push(Picture { bytes, jpeg, side });
        }
        if pictures.is_empty() {
            return Err("Add a picture first.".into());
        }
        if pictures.len() > MAX_PICTURES {
            return Err(format!("It works from {MAX_PICTURES} pictures at most."));
        }
        let text = |k: &str| v[k].as_str().unwrap_or("").trim().to_owned();
        Ok(Ask { pictures, name: text("name").chars().take(80).collect(), detail: text("detail"), few: v["few"] == true, bones: v["bones"] == true })
    }

    /// The size it is made at, how many faces it keeps, and its picture's size. The picture holds the detail that fewer
    /// faces lose, and a shape is still light enough to edit and to keep in the scene's file.
    fn sizes(&self) -> (u32, u32, u32) {
        let (made, faces, picture) = match self.detail.as_str() {
            "quick" => (512, 10_000, 1024),
            "finest" => (1536, 100_000, 2048),
            _ => (1024, 30_000, 2048),
        };
        (made, if self.few { 3_000 } else { faces }, picture)
    }

    fn form(&self, seed: u32) -> (String, Vec<u8>) {
        // Not a line of any picture: the seed and a clock's worth of letters in it.
        let edge = format!("mobius-{seed:08x}-{:x}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos()));
        let (made, faces, picture) = self.sizes();
        let mut body = Vec::new();
        let mut field = |name: &str, value: &str| body.extend(format!("--{edge}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n").into_bytes());
        field("seed", &seed.to_string());
        field("resolution", &made.to_string());
        field("faces", &faces.to_string());
        field("atlas", &picture.to_string());
        field("bg_removal", "auto");
        // Its pictures as PNG: 3D does not read WebP.
        field("webp", "off");
        if self.pictures.len() > 1 {
            field("azimuths", &self.pictures.iter().map(|p| p.side.as_str()).collect::<Vec<_>>().join(","));
        }
        for p in &self.pictures {
            let (ext, kind) = if p.jpeg { ("jpg", "jpeg") } else { ("png", "png") };
            body.extend(format!("--{edge}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{}.{ext}\"\r\nContent-Type: image/{kind}\r\n\r\n", p.side).into_bytes());
            body.extend(&p.bytes);
            body.extend(b"\r\n");
        }
        body.extend(format!("--{edge}--\r\n").into_bytes());
        (format!("multipart/form-data; boundary={edge}"), body)
    }
}

fn agent(whole: Duration) -> ureq::Agent {
    ureq::Agent::config_builder().max_redirects(0).http_status_as_error(false).timeout_connect(Some(Duration::from_secs(5))).timeout_global(Some(whole)).build().into()
}

const SILENT: &str = "What makes models on this computer did not answer";

fn json_of(response: ureq::http::Response<ureq::Body>) -> Result<(u16, Value), String> {
    let status = response.status().as_u16();
    let mut body = Vec::new();
    response.into_body().into_reader().take(1024 * 1024).read_to_end(&mut body).map_err(|e| e.to_string())?;
    // What is wrong with a request is said in plain words, everything else as JSON.
    Ok((status, serde_json::from_slice(&body).unwrap_or_else(|_| json!({ "error": String::from_utf8_lossy(&body).trim() }))))
}

/// What the program says went wrong, in words.
fn why(body: &Value) -> String {
    let said: String = body["error"].as_str().unwrap_or("").chars().take(300).collect();
    let low = said.to_lowercase();
    if low.contains("memory") || low.contains("alloc") {
        "The graphics card ran out of memory. Close other programs that use it, or choose Quick.".into()
    } else if said.is_empty() {
        "The model could not be made on this computer.".into()
    } else {
        format!("The model could not be made on this computer: {said}")
    }
}

/// Asks for a model and keeps that it was asked. Answers with the take, as the scene's `takes` lists it.
pub fn start(video: &Video, project: &str, address: &str, ask: &Ask) -> Result<Value, String> {
    let seed = crate::making::on_card::seed();
    let here = Service { gateway: crate::making::on_card::HERE.to_owned(), address: address.to_owned(), key: None, model: "trellis-2".into() };
    let about = json!({ "kind": "model", "words": ask.name, "detail": if ask.detail.is_empty() { "fine" } else { &ask.detail }, "few": ask.few, "bones": ask.bones });
    crate::making::shots::begin(video, project, &here, "TRELLIS.2", &about, || {
        let (kind, body) = ask.form(seed);
        let sent = agent(Duration::from_secs(120)).post(&format!("{address}/jobs")).header("Content-Type", &kind).send(&body[..]);
        let (status, body) = sent.map_err(|e| format!("{SILENT}: {e}")).and_then(json_of)?;
        match body["id"].as_str() {
            Some(id) if (200..300).contains(&status) => Ok(id.to_owned()),
            _ => Err(why(&body)),
        }
    })
}

/// Asks after a model until it is made or has failed, then keeps it with the scene's files.
pub fn follow(video: &Video, project: &str, take: &Value, address: &str, every: Duration, changed: &dyn Fn()) {
    crate::making::shots::follow_with(video, project, take, changed, |job| {
        let bytes = wait(address, job, every)?;
        let name: String = take["words"].as_str().unwrap_or("").chars().filter(|c| !"\\/:*?\"<>|".contains(*c)).collect();
        Ok((format!("{}.glb", if name.trim().is_empty() { "Model" } else { name.trim() }), bytes, Some(0.0)))
    });
}

fn wait(address: &str, job: &str, every: Duration) -> Result<Vec<u8>, String> {
    let (since, mut quiet) = (Instant::now(), 0);
    while since.elapsed() < PATIENCE {
        std::thread::sleep(every);
        match agent(Duration::from_secs(60)).get(&format!("{address}/jobs/{job}")).call().map_err(|e| format!("{SILENT}: {e}")).and_then(json_of) {
            Ok((404, _)) => return Err("It was not finished on this computer. Make it again.".into()),
            Ok((_, body)) => match body["status"].as_str().unwrap_or("") {
                "done" => return result(address, job),
                "error" => return Err(why(&body)),
                _ => quiet = 0,
            },
            // The program is on this computer: when it does not answer five times running, it has stopped.
            Err(e) if quiet >= 4 => return Err(e),
            Err(_) => quiet += 1,
        }
    }
    Err("It took more than three hours on this computer, so Mobius stopped waiting.".into())
}

fn result(address: &str, job: &str) -> Result<Vec<u8>, String> {
    let at = format!("{address}/jobs/{job}");
    let response = agent(Duration::from_secs(120)).get(&format!("{at}/result")).call().map_err(|e| format!("{SILENT}: {e}"))?;
    if response.status().as_u16() != 200 {
        return Err(json_of(response).map_or_else(|e| e, |(_, body)| why(&body)));
    }
    let mut bytes = Vec::new();
    response.into_body().into_reader().take(MAX_MODEL + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    let _ = agent(Duration::from_secs(5)).delete(&at).call();
    if !bytes.starts_with(b"glTF") || bytes.len() as u64 > MAX_MODEL {
        return Err("What came out on this computer is not a model Mobius can read. Try again.".into());
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    type Asked = Arc<Mutex<Vec<(String, Vec<u8>)>>>;
    /// A stand-in program: keeps what it was sent and gives each answer in turn.
    fn program(answers: Vec<(u16, Vec<u8>)>) -> (String, Asked) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let asked: Asked = Arc::default();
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
                keep.lock().unwrap().push((first.trim().trim_end_matches(" HTTP/1.1").to_owned(), body));
                let _ = write!(s, "HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", answer.len());
                let _ = s.write_all(&answer);
            }
        });
        (address, asked)
    }
    fn said(v: &Value) -> Vec<u8> {
        v.to_string().into_bytes()
    }
    fn picture(side: &str) -> Value {
        json!({ "dataUrl": format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(b"\x89PNG\r\n\x1a\nxx")), "side": side })
    }
    fn home() -> (tempfile::TempDir, Video) {
        let dir = tempfile::tempdir().unwrap();
        let video = Video::new(dir.path().to_owned());
        video.make_project("Toy").unwrap();
        (dir, video)
    }

    #[test]
    fn what_is_asked_for_is_checked() {
        assert_eq!(Ask::read(&json!({})).unwrap_err(), "Add a picture first.");
        assert!(Ask::read(&json!({ "pictures": [{ "dataUrl": "data:image/gif;base64,R0lG" }] })).unwrap_err().contains("PNG or a JPEG"));
        assert!(Ask::read(&json!({ "pictures": [picture("back"), picture("back")] })).unwrap_err().contains("of the back"));
        let five: Vec<_> = (0..5).map(|_| picture("front")).collect();
        assert!(Ask::read(&json!({ "pictures": five })).is_err());
        let ask = Ask::read(&json!({ "pictures": [picture("")], "name": " Goblin ", "detail": "finest", "few": true })).unwrap();
        assert_eq!((ask.name.as_str(), ask.sizes(), ask.pictures[0].side.as_str()), ("Goblin", (1536, 3_000, 2048), "front"));
    }

    #[test]
    fn a_model_is_asked_for_waited_for_and_kept_with_the_scene() {
        let (at, asked) = program(vec![(202, said(&json!({ "id": "1-ab" }))), (200, said(&json!({ "status": "running", "elapsed": 3.0 }))), (200, said(&json!({ "status": "done" }))), (200, b"glTF....".to_vec()), (200, said(&json!({ "ok": true })))]);
        let (_dir, video) = home();
        let ask = Ask::read(&json!({ "pictures": [picture("front"), picture("back")], "name": "My: goblin", "detail": "quick" })).unwrap();
        let take = start(&video, "Toy", &at, &ask).unwrap();
        assert_eq!((&take["kind"], &take["state"], &take["service"], &take["detail"]), (&json!("model"), &json!("making"), &json!("device"), &json!("quick")));
        let told = std::cell::Cell::new(0);
        follow(&video, "Toy", &take, &at, Duration::from_millis(5), &|| told.set(told.get() + 1));
        let kept = crate::making::shots::takes(&video, "Toy").unwrap();
        assert_eq!((&kept[0]["state"], &kept[0]["clip"], told.get()), (&json!("made"), &json!("My goblin.glb"), 1));
        assert_eq!(std::fs::read(video.made_path("Toy", "My goblin.glb").unwrap()).unwrap(), b"glTF....");
        let asked = asked.lock().unwrap();
        let form = String::from_utf8_lossy(&asked[0].1).into_owned();
        for part in ["name=\"resolution\"\r\n\r\n512", "name=\"faces\"\r\n\r\n10000", "name=\"azimuths\"\r\n\r\nfront,back", "name=\"webp\"\r\n\r\noff", "filename=\"back.png\""] {
            assert!(form.contains(part), "{part}");
        }
        assert_eq!(asked.iter().map(|a| a.0.as_str()).collect::<Vec<_>>(), ["POST /jobs", "GET /jobs/1-ab", "GET /jobs/1-ab", "GET /jobs/1-ab/result", "DELETE /jobs/1-ab"]);
        // Discarded, it is out of the list and its file set aside.
        drop(asked);
        crate::making::shots::forget(&video, "Toy", take["id"].as_str().unwrap()).unwrap();
        assert!(crate::making::shots::takes(&video, "Toy").unwrap().is_empty() && video.made_path("Toy", "My goblin.glb").is_err());
        assert!(video.made_path("Toy", "../My goblin.glb").is_err());
    }

    #[test]
    fn what_goes_wrong_is_said_in_words() {
        let (_dir, video) = home();
        let ask = Ask::read(&json!({ "pictures": [picture("front")] })).unwrap();
        let (at, _) = program(vec![(400, b"bad image\n".to_vec())]);
        assert!(start(&video, "Toy", &at, &ask).unwrap_err().ends_with("bad image"));
        let (at, _) = program(vec![(202, said(&json!({ "id": "j" }))), (200, said(&json!({ "status": "error", "error": "failed to allocate buffer" })))]);
        let take = start(&video, "Toy", &at, &ask).unwrap();
        follow(&video, "Toy", &take, &at, Duration::from_millis(5), &|| ());
        assert!(crate::making::shots::takes(&video, "Toy").unwrap()[0]["message"].as_str().unwrap().contains("out of memory"));
        // Nothing answers any more.
        assert!(wait("http://127.0.0.1:9", "j", Duration::from_millis(1)).unwrap_err().starts_with(SILENT));
    }
}
