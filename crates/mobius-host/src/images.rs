//! Making pictures, for Photo, Design and Slides: the model chosen in Settings, AI model, Pictures, on a gateway that makes
//! them. OpenAI and its kin answer `POST /images/generations` with the picture as base64; OpenRouter makes pictures
//! through chat completions with `modalities: ["image", "text"]` and answers with a `data:` address.

use std::time::Duration;

use serde_json::{Value, json};

/// The most a picture's answer may be: a large PNG as base64, with room to spare.
const MAX_BODY: u64 = 40 * 1024 * 1024;

/// Image models Settings offers for each gateway that makes pictures. The person can only choose a gateway they have a
/// key for.
pub const MODELS: &[(&str, &str, &str)] = &[
    ("openai", "gpt-image-1", "GPT Image"),
    ("openai", "dall-e-3", "DALL·E 3"),
    ("openrouter", "google/gemini-2.5-flash-image", "Gemini Flash Image"),
    ("openrouter", "openai/gpt-5-image-mini", "GPT-5 Image Mini"),
    ("together", "black-forest-labs/FLUX.1-schnell", "FLUX.1 schnell"),
    ("xai", "grok-2-image", "Grok 2 Image"),
];

pub fn tool_descriptions() -> Vec<Value> {
    vec![json!({
        "name": "images.generate",
        "description": "Make a picture from a description, with the image model chosen in Settings, AI model, Pictures, and keep it in the Photo app (album Made by Mobius unless another is named). Answers with the picture's path, such as photos/Made by Mobius/Harbour at dawn.png, to use in a design, a deck or a document. Each picture may cost money on the person's account.",
        "capability": "images.generate",
        "input_schema": { "type": "object", "properties": {
            "prompt": { "type": "string", "description": "What the picture shows, its style and its mood, in a few sentences." },
            "name": { "type": "string", "description": "A short name for the file, without the extension." },
            "album": { "type": "string", "description": "The Photo album to keep it in." },
            "shape": { "type": "string", "enum": ["square", "wide", "tall"], "description": "Square when left out." }
        }, "required": ["prompt"] }
    })]
}

pub fn is_image_tool(name: &str) -> bool {
    name == "images.generate"
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder().max_redirects(0).http_status_as_error(false).timeout_connect(Some(Duration::from_secs(10))).timeout_global(Some(Duration::from_secs(180))).build().into()
}

fn read_json(response: ureq::http::Response<ureq::Body>) -> Result<(u16, Value), String> {
    let status = response.status().as_u16();
    let mut body = Vec::new();
    std::io::Read::read_to_end(&mut std::io::Read::take(response.into_body().into_reader(), MAX_BODY), &mut body).map_err(|e| e.to_string())?;
    Ok((status, serde_json::from_slice(&body).unwrap_or(Value::Null)))
}

fn problem(service: &str, status: u16, body: &Value) -> String {
    let said = body.pointer("/error/message").or_else(|| body.get("error")).and_then(Value::as_str).unwrap_or("");
    let said: String = said.chars().take(300).collect();
    if said.is_empty() { format!("{service} could not make the picture (HTTP {status}).") } else { format!("{service} could not make the picture: {said}") }
}

/// Make one picture. Answers with the picture as base64 (PNG unless the service says otherwise).
pub fn generate(base_url: &str, key: Option<&str>, model: &str, prompt: &str, shape: &str) -> Result<String, String> {
    let base = base_url.trim_end_matches('/');
    let post = |path: &str, body: Value| {
        let mut request = agent().post(&format!("{base}{path}")).header("Content-Type", "application/json");
        if let Some(key) = key {
            request = request.header("Authorization", &format!("Bearer {key}"));
        }
        request.send(body.to_string().as_bytes()).map_err(|e| format!("Could not reach the image service: {e}")).and_then(read_json)
    };
    if base.contains("openrouter.ai") {
        let aspect = match shape { "wide" => "16:9", "tall" => "9:16", _ => "1:1" };
        let (status, body) = post("/chat/completions", json!({ "model": model, "messages": [{ "role": "user", "content": prompt }], "modalities": ["image", "text"], "image_config": { "aspect_ratio": aspect } }))?;
        if status != 200 {
            return Err(problem("OpenRouter", status, &body));
        }
        let url = body.pointer("/choices/0/message/images/0/image_url/url").and_then(Value::as_str).ok_or("OpenRouter answered without a picture. Choose a model that makes pictures in Settings, AI model, Pictures.")?;
        return url.split_once("base64,").map(|(_, b64)| b64.to_owned()).ok_or_else(|| "OpenRouter answered with a picture Mobius cannot keep.".to_owned());
    }
    let size = match (model.starts_with("dall-e-3"), shape) {
        (true, "wide") => "1792x1024",
        (true, "tall") => "1024x1792",
        (false, "wide") => "1536x1024",
        (false, "tall") => "1024x1536",
        _ => "1024x1024",
    };
    let mut request = json!({ "model": model, "prompt": prompt, "n": 1, "size": size });
    // GPT Image always answers with base64; the older models are asked to.
    if !model.starts_with("gpt-image") {
        request["response_format"] = json!("b64_json");
    }
    let (status, body) = post("/images/generations", request)?;
    if status != 200 {
        return Err(problem("The image service", status, &body));
    }
    body.pointer("/data/0/b64_json").and_then(Value::as_str).map(str::to_owned).ok_or_else(|| "The image service answered without a picture.".to_owned())
}

/// Whether a model can fill part of a picture: GPT Image through `/images/edits`, and OpenRouter's picture models, which
/// are shown the picture and the part to change. DALL·E 3, FLUX schnell and Grok only make new pictures.
pub fn can_fill(base_url: &str, model: &str) -> bool {
    base_url.contains("openrouter.ai") || model.starts_with("gpt-image")
}

/// A `multipart/form-data` body: text fields, then PNG files.
fn multipart(boundary: &str, fields: &[(&str, &str)], files: &[(&str, &str, &[u8])]) -> Vec<u8> {
    let mut body = Vec::new();
    for (name, value) in fields {
        body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n").as_bytes());
    }
    for (name, file, bytes) in files {
        body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"; filename=\"{file}\"\r\nContent-Type: image/png\r\n\r\n").as_bytes());
        body.extend_from_slice(bytes);
        body.extend_from_slice(b"\r\n");
    }
    body.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
    body
}

/// Fill part of a picture (generative fill, for Photo): `picture`, `mask` and `marked` are PNGs of one size as base64.
/// `mask` is see-through where the picture is to change (as OpenAI reads it); `marked` is the same part white on black,
/// shown to OpenRouter's models beside the picture. Answers with the whole new picture as base64; Photo keeps only the
/// masked part of it, so a model that changes more than asked changes nothing else.
pub fn fill(base_url: &str, key: Option<&str>, model: &str, picture: &str, mask: &str, marked: &str, prompt: &str) -> Result<String, String> {
    if !can_fill(base_url, model) {
        return Err(format!("{model} cannot fill part of a picture. Choose GPT Image, or a picture model through OpenRouter, in Settings, AI model, Pictures."));
    }
    let base = base_url.trim_end_matches('/');
    let ask = if prompt.trim().is_empty() { "Remove what is in the marked part and fill it with what would be behind it, matching the rest of the picture." } else { prompt.trim() };
    if base.contains("openrouter.ai") {
        let text = format!("Change only the part of the first picture that is white in the second picture, and keep the rest exactly as it is. In that part: {ask}");
        let content = json!([
            { "type": "text", "text": text },
            { "type": "image_url", "image_url": { "url": format!("data:image/png;base64,{picture}") } },
            { "type": "image_url", "image_url": { "url": format!("data:image/png;base64,{marked}") } }
        ]);
        let mut request = agent().post(&format!("{base}/chat/completions")).header("Content-Type", "application/json");
        if let Some(key) = key {
            request = request.header("Authorization", &format!("Bearer {key}"));
        }
        let body = json!({ "model": model, "messages": [{ "role": "user", "content": content }], "modalities": ["image", "text"] });
        let (status, body) = request.send(body.to_string().as_bytes()).map_err(|e| format!("Could not reach the image service: {e}")).and_then(read_json)?;
        if status != 200 {
            return Err(problem("OpenRouter", status, &body));
        }
        let url = body.pointer("/choices/0/message/images/0/image_url/url").and_then(Value::as_str).ok_or("OpenRouter answered without a picture.")?;
        return url.split_once("base64,").map(|(_, b64)| b64.to_owned()).ok_or_else(|| "OpenRouter answered with a picture Mobius cannot keep.".to_owned());
    }
    let picture = mobius_workspace::photos::base64_decode(picture).map_err(|_| "The picture to fill could not be read.".to_owned())?;
    let mask = mobius_workspace::photos::base64_decode(mask).map_err(|_| "The part to fill could not be read.".to_owned())?;
    let boundary = format!("mobius-{:016x}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(7));
    let body = multipart(&boundary, &[("model", model), ("prompt", ask), ("n", "1"), ("size", "auto")], &[("image", "picture.png", &picture), ("mask", "mask.png", &mask)]);
    let mut request = agent().post(&format!("{base}/images/edits")).header("Content-Type", &format!("multipart/form-data; boundary={boundary}"));
    if let Some(key) = key {
        request = request.header("Authorization", &format!("Bearer {key}"));
    }
    let (status, body) = request.send(&body[..]).map_err(|e| format!("Could not reach the image service: {e}")).and_then(read_json)?;
    if status != 200 {
        return Err(problem("The image service", status, &body));
    }
    body.pointer("/data/0/b64_json").and_then(Value::as_str).map(str::to_owned).ok_or_else(|| "The image service answered without a picture.".to_owned())
}

/// A file name for the picture, from its name or the start of its description.
pub fn file_name(name: Option<&str>, prompt: &str) -> String {
    let from = name.map(str::trim).filter(|n| !n.is_empty()).unwrap_or(prompt);
    let words: String = from.chars().filter(|c| c.is_alphanumeric() || *c == ' ' || *c == '-').collect::<String>().split_whitespace().take(8).collect::<Vec<_>>().join(" ");
    let stem: String = words.chars().take(60).collect();
    format!("{}.png", if stem.trim().is_empty() { "Picture" } else { stem.trim() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_is_named_by_its_name_or_its_description() {
        assert_eq!(file_name(Some("Harbour at dawn"), "x"), "Harbour at dawn.png");
        assert_eq!(file_name(None, "A red kite over the hills, at sunset, painted in watercolour with soft edges"), "A red kite over the hills at sunset.png");
        assert_eq!(file_name(Some("../../etc"), "x"), "etc.png");
        assert_eq!(file_name(None, "!!!"), "Picture.png");
        assert!(MODELS.iter().all(|(id, _, _)| crate::providers::find(id).is_some()));
    }

    #[test]
    fn only_models_that_edit_pictures_can_fill_part_of_one() {
        assert!(can_fill("https://api.openai.com/v1", "gpt-image-1"));
        assert!(can_fill("https://openrouter.ai/api/v1", "google/gemini-2.5-flash-image"));
        assert!(!can_fill("https://api.openai.com/v1", "dall-e-3"));
        assert!(!can_fill("https://api.together.xyz/v1", "black-forest-labs/FLUX.1-schnell"));
        let body = String::from_utf8(multipart("b", &[("prompt", "a boat")], &[("image", "p.png", b"PNG")])).unwrap();
        assert_eq!(body, "--b\r\nContent-Disposition: form-data; name=\"prompt\"\r\n\r\na boat\r\n--b\r\nContent-Disposition: form-data; name=\"image\"; filename=\"p.png\"\r\nContent-Type: image/png\r\n\r\nPNG\r\n--b--\r\n");
    }
}
