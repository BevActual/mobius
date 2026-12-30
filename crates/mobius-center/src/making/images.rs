//! Making pictures, for Photo, Design and Slides: the model chosen in Settings, AI model, Pictures, on a gateway that makes
//! them. OpenRouter has one address for every maker's models (`POST /images`, reference pictures in `input_references`,
//! what it cost in `usage.cost`). OpenAI makes new pictures at `/images/generations` and works from others at
//! `/images/edits`; xAI does the same with its own names for the shape and the pictures.

use std::time::Duration;

use serde_json::{Value, json};

/// The most a picture's answer may be: a large PNG as base64, with room to spare.
const MAX_BODY: u64 = 40 * 1024 * 1024;

/// An image model Settings and Photo offer.
pub struct ImageModel {
    pub gateway: &'static str,
    pub id: &'static str,
    pub label: &'static str,
    /// About what one picture costs, in US dollars, at the size asked for here: shown before making, never charged by us.
    pub about: f64,
    /// How many pictures it can be shown to work from.
    pub references: usize,
}

const fn model(gateway: &'static str, id: &'static str, label: &'static str, about: f64, references: usize) -> ImageModel {
    ImageModel { gateway, id, label, about, references }
}

/// Image models offered for each gateway that makes pictures. The person can only choose a gateway they have a key for.
/// Prices as the services had them in December 2026.
pub const MODELS: &[ImageModel] = &[
    model("openai", "gpt-image-2.6-flare", "GPT Image 2.6 Flare", 0.03, 16),
    model("openai", "gpt-image-2.6-sunburst", "GPT Image 2.6 Sunburst", 0.03, 16),
    model("openrouter", "google/gemini-3.1-flash-image", "Gemini 3.1 Flash Image", 0.067, 14),
    model("openrouter", "google/gemini-3.1-flash-lite-image", "Gemini 3.1 Flash Lite Image", 0.034, 14),
    model("openrouter", "google/gemini-3-pro-image", "Gemini 3 Pro Image", 0.134, 14),
    model("openrouter", "openai/gpt-image-2.6-flare", "GPT Image 2.6 Flare", 0.03, 16),
    model("openrouter", "black-forest-labs/flux.2-pro", "FLUX.2 Pro", 0.03, 8),
    model("openrouter", "black-forest-labs/flux.2-klein-4b", "FLUX.2 klein", 0.014, 4),
    model("openrouter", "bytedance-seed/seedream-5-0-lite", "Seedream 5 Lite", 0.035, 14),
    model("openrouter", "recraft/recraft-v4.1", "Recraft 4.1", 0.035, 1),
    model("xai", "grok-imagine-image-2.0", "Grok Imagine 2", 0.04, 3),
];

/// The one that runs on this computer, for nothing (on_card.rs). Offered once it is set up.
pub const HERE: ImageModel = model(crate::making::on_card::HERE, crate::making::on_card::PICTURE_MODEL, "FLUX.2 klein", 0.0, 4);

/// The model to use for one chosen before: services close old models, and a choice kept from then goes to the one that
/// took its place on the same service. Anything else is used as it was chosen.
pub fn current<'a>(gateway: &str, model: &'a str) -> &'a str {
    match (gateway, model) {
        ("openai", "gpt-image-1" | "gpt-image-1-mini" | "gpt-image-1.5" | "dall-e-2" | "dall-e-3") => "gpt-image-2.6-flare",
        ("openrouter", "openai/gpt-5-image-mini") => "openai/gpt-image-2.6-flare",
        ("openrouter", "google/gemini-2.5-flash-image") => "google/gemini-3.1-flash-lite-image",
        ("xai", "grok-2-image") => "grok-imagine-image-2.0",
        _ => model,
    }
}

pub fn find(gateway: &str, id: &str) -> Option<&'static ImageModel> {
    MODELS.iter().chain([&HERE]).find(|m| m.gateway == gateway && m.id == id)
}

pub fn tool_descriptions() -> Vec<Value> {
    vec![json!({
        "name": "images.generate",
        "description": "Make a picture from a description, with the image model chosen in Settings, AI model, Pictures, and keep it in the Photo app (album Made by Mobius unless another is named). Answers with the picture's path, such as photos/Made by Mobius/Harbour at dawn.png, to use in a design, a deck or a document, and what it cost when the service says. Each picture may cost money on the person's account, unless the model chosen runs on this computer.",
        "capability": "images.generate",
        "input_schema": { "type": "object", "properties": {
            "prompt": { "type": "string", "description": "What the picture shows, its style and its mood, in a few sentences." },
            "name": { "type": "string", "description": "A short name for the file, without the extension." },
            "album": { "type": "string", "description": "The Photo album to keep it in." },
            "shape": { "type": "string", "enum": ["square", "wide", "tall"], "description": "Square when left out." },
            "like": { "type": "array", "items": { "type": "string" }, "description": "Photos to work from, such as photos/Lisbon/Coastline.jpg: to keep to the same person or thing, or to change a picture as the prompt says. They are sent to the image service, if the model is on one." }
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

/// Where a request goes: the gateway, its address and its key.
#[derive(Clone)]
pub struct Service {
    pub gateway: String,
    pub address: String,
    pub key: Option<String>,
    pub model: String,
}

impl Service {
    fn send(&self, path: &str, kind: &str, body: &[u8]) -> Result<Value, String> {
        let mut request = agent().post(&format!("{}{path}", self.address.trim_end_matches('/'))).header("Content-Type", kind);
        if let Some(key) = &self.key {
            request = request.header("Authorization", &format!("Bearer {key}"));
        }
        let (status, body) = request.send(body).map_err(|e| format!("Could not reach the image service: {e}")).and_then(read_json)?;
        let name = crate::model::providers::find(&self.gateway).map_or("The image service", |g| g.name);
        if status == 200 { Ok(body) } else { Err(problem(name, status, &body)) }
    }

    fn post(&self, path: &str, body: &Value) -> Result<Value, String> {
        self.send(path, "application/json", body.to_string().as_bytes())
    }
}

/// A picture made: its bytes as base64, the ending its file takes, and what it cost in US dollars when the service says.
#[derive(Debug, PartialEq)]
pub struct Made {
    pub data: String,
    pub ext: &'static str,
    pub cost: Option<f64>,
}

/// What kind of picture base64 holds, by its first bytes: services name the format in different ways, or not at all.
fn ending(base64: &str) -> Option<&'static str> {
    [("iVBORw0KGgo", "png"), ("/9j/", "jpg"), ("UklGR", "webp"), ("R0lGOD", "gif")].iter().find(|(start, _)| base64.starts_with(start)).map(|(_, ext)| *ext)
}

/// What the answer says it cost: OpenRouter in dollars, xAI in ten-billionths of one, OpenAI in tokens of each kind.
fn cost(model: &str, usage: &Value) -> Option<f64> {
    let number = |at: &str| usage.pointer(at).and_then(Value::as_f64);
    let made = number("/cost").or_else(|| number("/cost_in_usd_ticks").map(|t| t / 1e10)).or_else(|| {
        // GPT Image 2.6, a million tokens: $5 for words in, $8 for pictures in, $30 out.
        let out = model.starts_with("gpt-image-2.6").then(|| number("/output_tokens"))??;
        let pictures = number("/input_tokens_details/image_tokens").unwrap_or(0.0);
        let words = number("/input_tokens_details/text_tokens").unwrap_or(0.0);
        Some((words * 5.0 + pictures * 8.0 + out * 30.0) / 1e6)
    })?;
    (made.is_finite() && made >= 0.0).then_some(made)
}

fn made(model: &str, body: &Value) -> Result<Made, String> {
    let data = body.pointer("/data/0/b64_json").and_then(Value::as_str).filter(|d| !d.is_empty()).ok_or("The image service answered without a picture. Choose a model that makes pictures in Settings, AI model, Pictures.")?;
    let ext = ending(data).ok_or("The image service answered with a kind of picture Mobius cannot keep.")?;
    Ok(Made { data: data.to_owned(), ext, cost: cost(model, &body["usage"]) })
}

/// Make one picture. `references` are pictures to work from, as `data:` addresses: the same person or thing again, or the
/// picture to make another like.
pub fn generate(to: &Service, prompt: &str, shape: &str, references: &[String]) -> Result<Made, String> {
    let most = find(&to.gateway, &to.model).map_or(16, |m| m.references);
    if references.len() > most {
        return Err(match most {
            1 => "This model works from one picture. Take the others away, or choose another model.".to_owned(),
            _ => format!("This model works from {most} pictures at most. Take some away, or choose another model."),
        });
    }
    if to.gateway == crate::making::on_card::HERE {
        let data = crate::making::on_card::picture(&to.address, prompt, shape, references)?;
        let ext = ending(&data).ok_or("What came out of it on this computer is not a picture.")?;
        return Ok(Made { data, ext, cost: Some(0.0) });
    }
    let aspect = match shape { "wide" => "16:9", "tall" => "9:16", _ => "1:1" };
    let model = to.model.as_str();
    let body = match to.gateway.as_str() {
        "openrouter" => {
            let mut body = json!({ "model": model, "prompt": prompt, "aspect_ratio": aspect });
            if !references.is_empty() {
                body["input_references"] = references.iter().map(|url| json!({ "type": "image_url", "image_url": { "url": url } })).collect();
            }
            // Left to itself this maker picks how much work a picture is worth, and so what it costs.
            if model.starts_with("openai/") {
                body["quality"] = json!("medium");
            }
            to.post("/images", &body)?
        }
        "xai" => {
            let mut body = json!({ "model": model, "prompt": prompt, "aspect_ratio": aspect, "response_format": "b64_json" });
            if references.is_empty() {
                to.post("/images/generations", &body)?
            } else {
                body["images"] = references.iter().map(|url| json!({ "url": url })).collect();
                to.post("/images/edits", &body)?
            }
        }
        _ => {
            let size = match shape { "wide" => "1536x1024", "tall" => "1024x1536", _ => "1024x1024" };
            let mut body = json!({ "model": model, "prompt": prompt, "n": 1, "size": size });
            // GPT Image always answers with base64; other models are asked to.
            if model.starts_with("gpt-image") {
                body["quality"] = json!("medium");
            } else {
                body["response_format"] = json!("b64_json");
            }
            if references.is_empty() {
                to.post("/images/generations", &body)?
            } else {
                body["images"] = references.iter().map(|url| json!({ "image_url": url })).collect();
                to.post("/images/edits", &body)?
            }
        }
    };
    made(model, &body)
}

/// Whether a model can fill part of a picture: GPT Image through `/images/edits`, and OpenRouter's and xAI's, which are
/// shown the picture and the part to change.
pub fn can_fill(gateway: &str, model: &str) -> bool {
    matches!(gateway, "openrouter" | "xai") || model.starts_with("gpt-image")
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
/// shown to the other services beside the picture. Answers with the whole new picture as base64; Photo keeps only the
/// masked part of it, so a model that changes more than asked changes nothing else.
pub fn fill(to: &Service, picture: &str, mask: &str, marked: &str, prompt: &str) -> Result<String, String> {
    let model = to.model.as_str();
    if !can_fill(&to.gateway, model) {
        return Err(format!("{model} cannot fill part of a picture. Choose another picture model in Settings, AI model, Pictures."));
    }
    let ask = if prompt.trim().is_empty() { "Remove what is in the marked part and fill it with what would be behind it, matching the rest of the picture." } else { prompt.trim() };
    if to.gateway != "openai" {
        let text = format!("Change only the part of the first picture that is white in the second picture, and keep the rest exactly as it is. In that part: {ask}");
        let shown = [picture, marked].map(|p| format!("data:image/png;base64,{p}"));
        let body = if to.gateway == "xai" {
            to.post("/images/edits", &json!({ "model": model, "prompt": text, "response_format": "b64_json", "images": shown.map(|url| json!({ "url": url })) }))?
        } else {
            to.post("/images", &json!({ "model": model, "prompt": text, "input_references": shown.map(|url| json!({ "type": "image_url", "image_url": { "url": url } })) }))?
        };
        return made(model, &body).map(|m| m.data);
    }
    let picture = mobius_workspace::photos::base64_decode(picture).map_err(|_| "The picture to fill could not be read.".to_owned())?;
    let mask = mobius_workspace::photos::base64_decode(mask).map_err(|_| "The part to fill could not be read.".to_owned())?;
    let boundary = format!("mobius-{:016x}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(7));
    let form = multipart(&boundary, &[("model", model), ("prompt", ask), ("n", "1"), ("size", "auto")], &[("image", "picture.png", &picture), ("mask", "mask.png", &mask)]);
    let body = to.send("/images/edits", &format!("multipart/form-data; boundary={boundary}"), &form)?;
    made(model, &body).map(|m| m.data)
}

/// The words, model and price a picture was made with, as its edits file keeps them, so it can be made again or another
/// made like it.
pub fn made_note(to: &Service, prompt: &str, shape: &str, cost: Option<f64>) -> String {
    let mut note = json!({ "words": prompt, "model": to.model, "service": to.gateway, "shape": shape });
    if let Some(cost) = cost {
        note["cost"] = json!((cost * 1e4).round() / 1e4);
    }
    format!("{{\n  \"version\": 1,\n  \"adjustments\": [],\n  \"made\": {note}\n}}\n")
}

/// A file name for the picture, from its name or the start of its description.
pub fn file_name(name: Option<&str>, prompt: &str, ext: &str) -> String {
    let from = name.map(str::trim).filter(|n| !n.is_empty()).unwrap_or(prompt);
    let words: String = from.chars().filter(|c| c.is_alphanumeric() || *c == ' ' || *c == '-').collect::<String>().split_whitespace().take(8).collect::<Vec<_>>().join(" ");
    let stem: String = words.chars().take(60).collect();
    format!("{}.{ext}", if stem.trim().is_empty() { "Picture" } else { stem.trim() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_is_named_by_its_name_or_its_description() {
        assert_eq!(file_name(Some("Harbour at dawn"), "x", "png"), "Harbour at dawn.png");
        assert_eq!(file_name(None, "A red kite over the hills, at sunset, painted in watercolour with soft edges", "png"), "A red kite over the hills at sunset.png");
        assert_eq!(file_name(Some("../../etc"), "x", "png"), "etc.png");
        assert_eq!(file_name(None, "!!!", "png"), "Picture.png");
        assert_eq!(file_name(None, "A kite", "jpg"), "A kite.jpg");
    }

    #[test]
    fn only_models_that_edit_pictures_can_fill_part_of_one() {
        assert!(can_fill("openai", "gpt-image-2.6-flare"));
        assert!(can_fill("openrouter", "google/gemini-3.1-flash-image"));
        assert!(can_fill("xai", "grok-imagine-image-2.0"));
        assert!(!can_fill("openai", "another-model"));
        let body = String::from_utf8(multipart("b", &[("prompt", "a boat")], &[("image", "p.png", b"PNG")])).unwrap();
        assert_eq!(body, "--b\r\nContent-Disposition: form-data; name=\"prompt\"\r\n\r\na boat\r\n--b\r\nContent-Disposition: form-data; name=\"image\"; filename=\"p.png\"\r\nContent-Type: image/png\r\n\r\nPNG\r\n--b--\r\n");
    }

    #[test]
    fn a_model_a_service_has_closed_goes_to_the_one_that_took_its_place() {
        assert!(MODELS.iter().all(|m| crate::model::providers::find(m.gateway).is_some() && m.about > 0.0 && m.references > 0));
        for (gateway, old) in [("openai", "gpt-image-1"), ("openai", "dall-e-3"), ("openrouter", "google/gemini-2.5-flash-image"), ("openrouter", "openai/gpt-5-image-mini"), ("xai", "grok-2-image")] {
            assert!(find(gateway, old).is_none() && find(gateway, current(gateway, old)).is_some(), "{old}");
        }
        assert!(MODELS.iter().all(|m| current(m.gateway, m.id) == m.id));
        assert_eq!(current("openrouter", "someone/their-own"), "someone/their-own");
    }

    #[test]
    fn a_pictures_cost_and_kind_are_read_from_each_services_answer() {
        assert_eq!(cost("google/gemini-3.1-flash-image", &json!({ "cost": 0.0672 })), Some(0.0672));
        assert_eq!(cost("grok-imagine-image-2.0", &json!({ "cost_in_usd_ticks": 400_000_000u64 })), Some(0.04));
        let tokens = json!({ "output_tokens": 1000, "input_tokens_details": { "text_tokens": 200, "image_tokens": 1000 } });
        assert!((cost("gpt-image-2.6-flare", &tokens).unwrap() - 0.039).abs() < 1e-9);
        assert_eq!(cost("another", &tokens), None, "no price is made up for a model whose price is not known");
        assert_eq!(cost("a", &Value::Null), None);
        assert_eq!(made("a", &json!({ "data": [{ "b64_json": "/9j/4AAQ" }] })), Ok(Made { data: "/9j/4AAQ".into(), ext: "jpg", cost: None }));
        assert!(made("a", &json!({ "data": [{ "b64_json": "PHN2Zz4=" }] })).unwrap_err().contains("cannot keep"));
        assert!(made("a", &json!({ "data": [] })).unwrap_err().contains("without a picture"));
    }
}
