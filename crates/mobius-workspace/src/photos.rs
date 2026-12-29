//! Photos: albums are folders in `<workspace>/photos`, photos are the image files in them, untouched. Edits are kept
//! beside each photo as `<photo>.edits.json` (adjustments, each to an area of the picture), so the agent changes them
//! with the ordinary file tools and every change can be put back; Export writes a new file next to the photo.
//! A copy of a photo (Lightroom's virtual copy) is a second set of edits for the same picture, `<photo>~1.edits.json`,
//! listed as `album/<photo>~1`: no pixels are copied.
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde_json::{Value, json};

use crate::notes::{file_name_for, write_fresh};

type Res<T> = Result<T, String>;

pub const FOLDER: &str = "photos";
const MAX_PHOTO: u64 = 40 * 1024 * 1024;
/// A raw file may be bigger: a 60-megapixel camera writes about 80 MB.
const MAX_RAW: u64 = 160 * 1024 * 1024;
const MAX_EDITS: usize = 256 * 1024;
const MAX_PHOTOS: usize = 2000;
pub const EDITS_SUFFIX: &str = ".edits.json";

fn modified_ms(path: &Path) -> u64 {
    fs::metadata(path).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

fn media_type(name: &str) -> Option<&'static str> {
    let lower = name.to_lowercase();
    let ext = lower.rsplit_once('.')?.1;
    Some(match ext {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        // A camera's raw file: shown by way of a JPEG (`raw::picture`).
        e if crate::raw::RAW_EXTENSIONS.contains(&e) => "image/x-raw",
        _ => return None,
    })
}

/// `album/photo.jpg`: one safe folder name and one safe image file name; `album/photo.jpg~2` is that photo's copy 2.
fn photo_ok(path: &str) -> Option<(&str, &str)> {
    let (album, file) = path.split_once('/')?;
    (album == file_name_for(album) && !album.starts_with('.') && file == file_name_for(file) && !file.contains('/') && media_type(split_copy(file).0).is_some()).then_some((album, file))
}

/// The most copies one photo may have.
const MAX_COPIES: u32 = 99;

/// `photo.jpg~2` is copy 2 of `photo.jpg`; any other name is itself, with no copy.
pub fn split_copy(file: &str) -> (&str, Option<u32>) {
    match file.rsplit_once('~') {
        Some((base, n)) if (1..=2).contains(&n.len()) && n.bytes().all(|b| b.is_ascii_digit()) && !n.starts_with('0') && media_type(base).is_some() => (base, n.parse().ok()),
        _ => (file, None),
    }
}

/// Pictures made for an album's photos rather than kept as photos (generative fill), in a folder the album hides.
pub const LAYERS: &str = ".layers";

/// `album/.layers/picture.png`: a picture made for a photo in that album, placed over it as `.layers/picture.png`.
fn layer_ok(path: &str) -> Option<(&str, &str)> {
    let (album, rest) = path.split_once('/')?;
    let file = rest.strip_prefix(LAYERS)?.strip_prefix('/')?;
    (album == file_name_for(album) && !album.starts_with('.') && file == file_name_for(file) && !file.starts_with('.') && media_type(file).is_some()).then_some((album, file))
}

/// The person's own filters (looks saved from an adjustment), one JSON file each, in a folder the albums hide.
pub const PRESETS: &str = ".presets";
/// The person's smart albums (rules that pick photos from every album), one file the albums hide.
const SMART: &str = ".smart.json";
const MAX_SMART: usize = 64 * 1024;
const MAX_PRESETS: usize = 200;
const MAX_PRESET: usize = 64 * 1024;

/// Base64, standard alphabet with padding, both ways: the window sends and receives pictures this way.
const B64: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
pub fn base64_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (u32::from(chunk[0]) << 16) | (u32::from(*chunk.get(1).unwrap_or(&0)) << 8) | u32::from(*chunk.get(2).unwrap_or(&0));
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(B64[((n >> (18 - 6 * i)) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}
pub fn base64_decode(text: &str) -> Res<Vec<u8>> {
    let mut out = Vec::with_capacity(text.len() / 4 * 3);
    let mut acc = 0u32;
    let mut bits = 0;
    for c in text.bytes().filter(|c| !c.is_ascii_whitespace()) {
        if c == b'=' {
            break;
        }
        let v = B64.iter().position(|&b| b == c).ok_or("that is not a picture")? as u32;
        acc = (acc << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((acc >> bits) & 0xff) as u8);
        }
    }
    Ok(out)
}

/// The amounts an adjustment sets, each from -100 to 100, in the order Photo writes them.
const AMOUNTS: [&str; 15] = ["exposure", "highlights", "shadows", "contrast", "saturation", "warmth", "tint", "texture", "clarity", "dehaze", "sharpen", "noise", "colorNoise", "vignette", "grain"];
/// Amounts that only go one way, from 0 to 100.
const ONE_WAY: [&str; 4] = ["grain", "sharpen", "noise", "colorNoise"];
/// The colour mixer's bands, as Photo names them (Lightroom's Color Mixer).
const BANDS: [&str; 8] = ["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"];
/// At most this many photos in one `photos.edit`.
const MAX_BATCH: usize = 200;

pub fn tool_descriptions() -> Vec<Value> {
    let amount = |what: &str| json!({ "type": "number", "minimum": -100, "maximum": 100, "description": what });
    let up = |what: &str| json!({ "type": "number", "minimum": 0, "maximum": 100, "description": what });
    // The amounts, built apart so the schema stays within json!'s nesting limit.
    let amounts = json!({
        "exposure": amount("Brighter or darker."), "highlights": amount("The bright parts."), "shadows": amount("The dark parts."), "contrast": amount("Contrast."),
        "saturation": amount("Colour strength."), "warmth": amount("Warmer (yellow) or cooler (blue)."), "tint": amount("Green or magenta."), "texture": amount("Sharper fine detail (or smoother, less noise)."), "clarity": amount("More (or less) local contrast in the middle tones."), "dehaze": amount("Less (or more) haze: clearer distance, deeper colour."), "vignette": amount("Darker (or lighter) corners."), "grain": up("Film grain."), "sharpen": up("Sharpening along edges."), "noise": up("Noise reduction: smooths speckle in brightness, keeping edges."), "colorNoise": up("Colour noise reduction: takes out blotches of colour.")
    });
    let mut tool = json!({ "name": "photos.edit", "description": "Give many photos in the Photo app the same look in one call: one adjustment (a named set of amounts) added to each photo's edits, or put in place of the adjustment of the same name it already has. The photos themselves are never changed; each photo's edits are kept beside it and can be put back. Name an album to edit all its photos, or list the photos.", "capability": "files.write", "resource_arg": "album", "resource_folder": "photos/",
        "input_schema": { "type": "object", "properties": {
            "album": { "type": "string", "description": "An album: every photo in it." },
            "photos": { "type": "array", "items": { "type": "string" }, "description": "Photos as Album/photo.jpg (or file names in `album`); Album/photo.jpg~1 is the photo's copy 1, a second version with edits of its own." },
            "adjustment": { "type": "object", "description": "The look, each amount from -100 to 100 (0 changes nothing).", "properties": {
                "name": { "type": "string", "description": "A short name for it, such as Warm evening." },
                "amounts": "see below",
                "curve": { "type": "object", "description": "A tone curve: keys rgb (all three), r, g or b, each 2 to 16 points [in, out] from 0 to 1, such as { \"rgb\": [[0, 0.05], [0.25, 0.2], [0.75, 0.82], [1, 1]] } for a soft S with lifted blacks." },
                "grade": { "type": "object", "description": "Colour grading: keys shadows, midtones, highlights, each { h, s } with hue h in degrees (0 red, 120 green, 240 blue) and strength s 0 to 100; balance -100 to 100 moves where they meet toward the shadows or highlights; blend 0 to 100 (50 by default) how much they overlap. Such as { \"shadows\": { \"h\": 200, \"s\": 25 }, \"highlights\": { \"h\": 40, \"s\": 20 } } for teal shadows and warm highlights." },
                "mix": { "type": "object", "description": "The colour mixer: one colour at a time. Keys are bands (red, orange, yellow, green, aqua, blue, purple, magenta); each { h, s, l } from -100 to 100 moves that colour's hue, saturation and luminance, such as { \"blue\": { \"s\": 30, \"l\": -20 } } for a deeper sky." },
                "area": { "type": "object", "description": "Where it applies; all of the photo when left out. kind: all, below or above a line (at from 0 top to 1 bottom, soft), or ellipse (cx, cy, rx, ry, soft).", "properties": { "kind": { "type": "string", "enum": ["all", "below", "above", "ellipse"] }, "at": { "type": "number" }, "soft": { "type": "number" }, "cx": { "type": "number" }, "cy": { "type": "number" }, "rx": { "type": "number" }, "ry": { "type": "number" } } }
            }, "required": ["name"] }
        }, "required": ["adjustment"] } });
    if let (Some(props), Some(add)) = (tool.pointer_mut("/input_schema/properties/adjustment/properties").and_then(Value::as_object_mut), amounts.as_object()) {
        props.remove("amounts");
        props.extend(add.clone());
    }
    vec![tool]
}

pub fn is_photo_tool(name: &str) -> bool {
    name == "photos.edit"
}

/// A number clamped to `lo..=hi`, rounded to thousandths, as Photo reads it.
fn amount_in(v: &Value, lo: f64, hi: f64) -> Option<f64> {
    v.as_f64().filter(|n| n.is_finite()).map(|n| ((n * 1000.0).round() / 1000.0).clamp(lo, hi))
}

/// One adjustment as Photo writes it: its id and name, the amounts that are not 0, and its area unless it is all of
/// the photo.
fn adjustment_line(id: &str, given: &Value) -> Res<Value> {
    let name: String = given.get("name").and_then(Value::as_str).map(str::trim).filter(|n| !n.is_empty()).ok_or("the adjustment needs a name")?.chars().take(80).collect();
    let mut out = serde_json::Map::new();
    out.insert("id".into(), json!(id));
    out.insert("name".into(), json!(name));
    for key in AMOUNTS {
        let lo = if ONE_WAY.contains(&key) { 0.0 } else { -100.0 };
        if let Some(n) = given.get(key).and_then(|v| amount_in(v, lo, 100.0)).filter(|n| *n != 0.0) {
            out.insert(key.into(), json!(n));
        }
    }
    let mut mix = serde_json::Map::new();
    for band in BANDS {
        let Some(shift) = given.get("mix").and_then(|m| m.get(band)) else { continue };
        let mut kept = serde_json::Map::new();
        for k in ["h", "s", "l"] {
            if let Some(n) = shift.get(k).and_then(|v| amount_in(v, -100.0, 100.0)).filter(|n| *n != 0.0) {
                kept.insert(k.into(), json!(n));
            }
        }
        if !kept.is_empty() {
            mix.insert(band.into(), Value::Object(kept));
        }
    }
    if !mix.is_empty() {
        out.insert("mix".into(), Value::Object(mix));
    }
    let mut curve = serde_json::Map::new();
    for channel in ["rgb", "r", "g", "b"] {
        let Some(list) = given.get("curve").and_then(|c| c.get(channel)).and_then(Value::as_array) else { continue };
        let mut points: Vec<(f64, f64)> = list.iter().filter_map(|p| Some((amount_in(p.get(0)?, 0.0, 1.0)?, amount_in(p.get(1)?, 0.0, 1.0)?))).collect();
        points.sort_by(|a, b| a.0.total_cmp(&b.0));
        points.dedup_by(|b, a| b.0 - a.0 <= 0.005);
        let straight = points.iter().all(|(x, y)| (x - y).abs() < 1e-6);
        if (2..=16).contains(&points.len()) && !straight {
            curve.insert(channel.into(), json!(points.iter().map(|(x, y)| [*x, *y]).collect::<Vec<_>>()));
        }
    }
    if !curve.is_empty() {
        out.insert("curve".into(), Value::Object(curve));
    }
    // Colour grading: a hue (degrees) and strength (0 to 100) for each range that has one, then balance and blend.
    let mut grade = serde_json::Map::new();
    for zone in ["shadows", "midtones", "highlights"] {
        let Some(tint) = given.get("grade").and_then(|g| g.get(zone)) else { continue };
        let strength = tint.get("s").and_then(|v| amount_in(v, 0.0, 100.0)).unwrap_or(0.0);
        let hue = tint.get("h").and_then(Value::as_f64).filter(|h| h.is_finite()).map_or(0.0, |h| h.rem_euclid(360.0).round());
        if strength > 0.0 {
            grade.insert(zone.into(), json!({ "h": hue, "s": strength }));
        }
    }
    if !grade.is_empty() {
        let g = given.get("grade");
        if let Some(n) = g.and_then(|g| g.get("balance")).and_then(|v| amount_in(v, -100.0, 100.0)).filter(|n| *n != 0.0) {
            grade.insert("balance".into(), json!(n));
        }
        if let Some(n) = g.and_then(|g| g.get("blend")).and_then(|v| amount_in(v, 0.0, 100.0)).filter(|n| *n != 50.0) {
            grade.insert("blend".into(), json!(n));
        }
        out.insert("grade".into(), Value::Object(grade));
    }
    let area = given.get("area").cloned().unwrap_or(Value::Null);
    let num = |k: &str, d: f64, lo: f64, hi: f64| area.get(k).and_then(|v| amount_in(v, lo, hi)).unwrap_or(d);
    match area.get("kind").and_then(Value::as_str) {
        Some(kind @ ("below" | "above")) => {
            out.insert("area".into(), json!({ "kind": kind, "at": num("at", 0.5, 0.0, 1.0), "soft": num("soft", 0.1, 0.0, 1.0) }));
        }
        Some("ellipse") => {
            out.insert("area".into(), json!({ "kind": "ellipse", "cx": num("cx", 0.5, 0.0, 1.0), "cy": num("cy", 0.5, 0.0, 1.0), "rx": num("rx", 0.3, 0.01, 2.0), "ry": num("ry", 0.3, 0.01, 2.0), "soft": num("soft", 0.1, 0.0, 1.0) }));
        }
        _ => {}
    }
    Ok(Value::Object(out))
}

/// A look as a filter keeps it: an adjustment's name, amounts, colour mix and curve, with no area (a filter is all
/// of the photo).
fn look_of(given: &Value) -> Res<Value> {
    let mut line = adjustment_line("look", given)?;
    if let Some(obj) = line.as_object_mut() {
        obj.remove("id");
        obj.remove("area");
    }
    Ok(line)
}

/// A photo's edits with `line` added, or in place of the adjustment of the same name, written as Photo writes them:
/// one adjustment to a line, and any geometry kept.
fn with_adjustment(existing: Option<&str>, given: &Value) -> Res<String> {
    let raw: Value = existing.and_then(|t| serde_json::from_str(t).ok()).unwrap_or(Value::Null);
    let mut list: Vec<Value> = raw.get("adjustments").and_then(Value::as_array).cloned().unwrap_or_default();
    let name = given.get("name").and_then(Value::as_str).map(str::trim).unwrap_or_default();
    match list.iter().position(|a| a.get("name").and_then(Value::as_str) == Some(name)) {
        Some(i) => {
            let id = list[i].get("id").and_then(Value::as_str).unwrap_or("m1").to_owned();
            // An area painted with Photo's brush, or its subject or sky as found in the picture, stays when the new look
            // names no area: it cannot be described here.
            let painted = list[i].get("area").filter(|a| matches!(a.get("kind").and_then(Value::as_str), Some("brush" | "subject" | "sky"))).cloned();
            let mut line = adjustment_line(&id, given)?;
            if let (Some(area), None, Some(obj)) = (painted, given.get("area"), line.as_object_mut()) {
                obj.insert("area".into(), area);
            }
            list[i] = line;
        }
        None => {
            if list.len() >= 50 {
                return Err("a photo has at most 50 adjustments".into());
            }
            let taken: Vec<&str> = list.iter().filter_map(|a| a.get("id").and_then(Value::as_str)).collect();
            let id = (1..).map(|n| format!("m{n}")).find(|id| !taken.contains(&id.as_str())).unwrap_or_default();
            let line = adjustment_line(&id, given)?;
            list.push(line);
        }
    }
    let body: Vec<String> = list.iter().map(|a| format!("    {a}")).collect();
    let lines = if body.is_empty() { String::new() } else { format!("\n{}\n  ", body.join(",\n")) };
    let geometry = raw.get("geometry").filter(|g| g.is_object()).map(|g| format!(",\n  \"geometry\": {g}")).unwrap_or_default();
    let lens = raw.get("lens").filter(|l| l.is_object()).map(|l| format!(",\n  \"lens\": {l}")).unwrap_or_default();
    let list_of = |key: &str| raw.get(key).and_then(Value::as_array).filter(|s| !s.is_empty()).map(|s| format!(",\n  \"{key}\": [\n{}\n  ]", s.iter().map(|p| format!("    {p}")).collect::<Vec<_>>().join(",\n"))).unwrap_or_default();
    let (retouch, images, snapshots) = (list_of("retouch"), list_of("images"), list_of("snapshots"));
    // The photo's stars, flag, keywords, people and snapshots stay as they were.
    let keywords = Some(keywords_of(&raw)).filter(|k| !k.is_empty()).map(|k| format!(",\n  \"keywords\": {}", json!(k))).unwrap_or_default();
    let people = raw.get("people").and_then(Value::as_array).map(|list| format!(",\n  \"people\": [{}]", list.iter().map(|p| format!("\n    {p}")).collect::<Vec<_>>().join(",") + if list.is_empty() { "" } else { "\n  " })).unwrap_or_default();
    let rating = raw.get("rating").and_then(Value::as_u64).filter(|r| (1..=5).contains(r)).map(|r| format!(",\n  \"rating\": {r}")).unwrap_or_default();
    // The words, model and price of a picture Mobius made.
    let made = raw.get("made").filter(|m| m.is_object()).map(|m| format!(",\n  \"made\": {m}")).unwrap_or_default();
    let flag = raw.get("flag").and_then(Value::as_str).filter(|f| matches!(*f, "pick" | "reject")).map(|f| format!(",\n  \"flag\": \"{f}\"")).unwrap_or_default();
    let label = label_of(&raw).map(|l| format!(",\n  \"label\": \"{l}\"")).unwrap_or_default();
    Ok(format!("{{\n  \"version\": 1,\n  \"adjustments\": [{lines}]{geometry}{lens}{retouch}{images}{rating}{flag}{label}{keywords}{people}{snapshots}{made}\n}}\n"))
}

/// A photo's colour label (Lightroom's red, yellow, green, blue or purple), when its edits give a known one.
fn label_of(raw: &Value) -> Option<&'static str> {
    let given = raw.get("label").and_then(Value::as_str)?;
    ["red", "yellow", "green", "blue", "purple"].into_iter().find(|l| *l == given)
}

/// From a photo's edits file: whether it changes the picture (adjustments, a crop or turn, spots, placed pictures), its
/// stars (0 to 5), its flag ("pick" or "reject") and its keywords. Stars, a flag and keywords alone are not edits.
fn marks_of(text: Option<&str>) -> (bool, u64, Option<&'static str>, Vec<String>) {
    let Some(raw) = text.and_then(|t| serde_json::from_str::<Value>(t).ok()) else { return (text.is_some(), 0, None, Vec::new()) };
    let some = |k: &str| raw.get(k).and_then(Value::as_array).is_some_and(|a| !a.is_empty());
    let geometry = raw.get("geometry").and_then(Value::as_object).is_some_and(|g| {
        let crop = g.get("crop");
        g.get("turns").and_then(Value::as_f64).unwrap_or(0.0) != 0.0
            || g.get("flip").and_then(Value::as_bool).unwrap_or(false)
            || g.get("straighten").and_then(Value::as_f64).unwrap_or(0.0) != 0.0
            || ["x", "y"].iter().any(|k| crop.and_then(|c| c.get(*k)).and_then(Value::as_f64).unwrap_or(0.0) != 0.0)
            || ["w", "h"].iter().any(|k| crop.and_then(|c| c.get(*k)).and_then(Value::as_f64).unwrap_or(1.0) != 1.0)
    });
    // Lens corrections change the picture when any of them but the midpoint is set.
    let lens = raw.get("lens").and_then(Value::as_object).is_some_and(|l| ["distortion", "vignette", "vertical", "horizontal"].iter().any(|k| l.get(*k).and_then(Value::as_f64).unwrap_or(0.0) != 0.0));
    let edited = some("adjustments") || some("retouch") || some("images") || geometry || lens;
    let rating = raw.get("rating").and_then(Value::as_u64).filter(|r| *r <= 5).unwrap_or(0);
    let flag = match raw.get("flag").and_then(Value::as_str) {
        Some("pick") => Some("pick"),
        Some("reject") => Some("reject"),
        _ => None,
    };
    (edited, rating, flag, keywords_of(&raw))
}

/// The names of the people in a photo (faces named in Photo's People), each once whatever its case.
/// A photo as the album lists it: its marks and people read from its edits (`edits`, the file's text).
fn listed(path: &str, name: &str, modified: u64, taken: Option<&str>, edits: Option<&str>) -> Value {
    let (edited, rating, flag, keywords) = marks_of(edits);
    let raw = edits.and_then(|t| serde_json::from_str::<Value>(t).ok());
    let people = raw.as_ref().map(people_of).unwrap_or_default();
    let label = raw.as_ref().and_then(label_of);
    let mut photo = json!({ "path": path, "name": name, "modified": modified, "edited": edited });
    if let Some(taken) = taken {
        photo["taken"] = json!(taken);
    }
    if rating > 0 {
        photo["rating"] = json!(rating);
    }
    if let Some(flag) = flag {
        photo["flag"] = json!(flag);
    }
    if let Some(label) = label {
        photo["label"] = json!(label);
    }
    if !keywords.is_empty() {
        photo["keywords"] = json!(keywords);
    }
    if !people.is_empty() {
        photo["people"] = json!(people);
    }
    photo
}

fn people_of(raw: &Value) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for face in raw.get("people").and_then(Value::as_array).into_iter().flatten().take(100) {
        let name: String = face.get("name").and_then(Value::as_str).unwrap_or_default().split_whitespace().collect::<Vec<_>>().join(" ").chars().take(60).collect();
        if !name.is_empty() && !out.iter().any(|x| x.to_lowercase() == name.to_lowercase()) {
            out.push(name);
        }
    }
    out
}

/// A photo's keywords as Photo keeps them: trimmed, spaces joined, at most 40 characters, each once whatever its case,
/// at most 50.
fn keywords_of(raw: &Value) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for k in raw.get("keywords").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) {
        let k: String = k.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(40).collect::<String>().trim().to_owned();
        if !k.is_empty() && !out.iter().any(|x| x.to_lowercase() == k.to_lowercase()) {
            out.push(k);
        }
        if out.len() >= 50 {
            break;
        }
    }
    out
}

pub struct Photos {
    root: PathBuf,
    /// When each photo was taken, as last read from it, with the file's modified time it was read at.
    taken: std::sync::Mutex<std::collections::HashMap<PathBuf, (u64, Option<String>)>>,
}

/// What a photo's camera wrote in it (its EXIF), as Photo shows it: when it was taken (`2025-07-14T18:22:05`, the
/// camera's own clock), the camera and lens, and how (f-number, exposure in seconds, ISO, focal length in mm). Only
/// what is there; empty for a picture with none.
pub fn camera_info(reader: &mut (impl std::io::BufRead + std::io::Seek)) -> Value {
    use exif::{In, Tag};
    let Ok(found) = exif::Reader::new().read_from_container(reader) else { return json!({}) };
    let field = |tag: Tag| found.get_field(tag, In::PRIMARY);
    let text = |tag: Tag| {
        field(tag).and_then(|f| match &f.value {
            exif::Value::Ascii(parts) => parts.first().map(|b| String::from_utf8_lossy(b).trim().trim_end_matches('\0').trim().to_owned()),
            _ => None,
        })
        .filter(|s| !s.is_empty())
    };
    let number = |tag: Tag| {
        field(tag).and_then(|f| match &f.value {
            exif::Value::Rational(v) => v.first().filter(|r| r.denom != 0).map(|r| r.to_f64()),
            exif::Value::SRational(v) => v.first().filter(|r| r.denom != 0).map(|r| r.to_f64()),
            _ => f.value.get_uint(0).map(f64::from),
        })
        .filter(|n| n.is_finite() && *n > 0.0)
    };
    let mut out = serde_json::Map::new();
    if let Some(taken) = text(Tag::DateTimeOriginal).or_else(|| text(Tag::DateTime)).and_then(|t| taken_of(&t)) {
        out.insert("taken".into(), json!(taken));
    }
    let make = text(Tag::Make).unwrap_or_default();
    let model = text(Tag::Model).unwrap_or_default();
    let camera = if model.to_lowercase().starts_with(&make.to_lowercase()) { model } else { format!("{make} {model}").trim().to_owned() };
    if !camera.is_empty() {
        out.insert("camera".into(), json!(camera.chars().take(80).collect::<String>()));
    }
    if let Some(lens) = text(Tag::LensModel) {
        out.insert("lens".into(), json!(lens.chars().take(80).collect::<String>()));
    }
    let r = |n: f64, places: i32| (n * 10f64.powi(places)).round() / 10f64.powi(places);
    for (key, tag, places) in [("fNumber", Tag::FNumber, 1), ("exposure", Tag::ExposureTime, 6), ("iso", Tag::PhotographicSensitivity, 0), ("focal", Tag::FocalLength, 1)] {
        if let Some(n) = number(tag) {
            out.insert(key.into(), json!(r(n, places)));
        }
    }
    Value::Object(out)
}

/// An EXIF date (`2025:07:14 18:22:05`) as Photo keeps it (`2025-07-14T18:22:05`); None when it is not one.
fn taken_of(text: &str) -> Option<String> {
    let b = text.as_bytes();
    let digits = |r: std::ops::Range<usize>| b.get(r).is_some_and(|s| s.iter().all(u8::is_ascii_digit));
    let ok = b.len() >= 19 && digits(0..4) && digits(5..7) && digits(8..10) && digits(11..13) && digits(14..16) && digits(17..19) && &text[0..4] != "0000";
    ok.then(|| format!("{}-{}-{}T{}", &text[0..4], &text[5..7], &text[8..10], &text[11..19]))
}

impl Photos {
    pub fn new(workspace: impl Into<PathBuf>) -> Photos {
        Photos { root: workspace.into().join(FOLDER), taken: Default::default() }
    }

    fn photo(&self, path: &str) -> Res<PathBuf> {
        let (album, _) = photo_ok(path).or_else(|| layer_ok(path)).ok_or("that is not a photo")?;
        let dir = self.root.join(album);
        if fs::symlink_metadata(&dir).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err("that album is a link, which Photo does not follow".into());
        }
        // A copy shows its photo's picture.
        let file = match photo_ok(path) {
            Some((album, name)) => {
                let (base, copy) = split_copy(name);
                if copy.is_some() && !self.edits_of(path).is_file() {
                    return Err("that copy is not there".into());
                }
                self.root.join(album).join(base)
            }
            None => self.root.join(path),
        };
        if fs::symlink_metadata(&file).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err("that photo is a link, which Photo does not follow".into());
        }
        Ok(file)
    }

    /// Where photo `path`'s edits are kept (a copy's are its own).
    fn edits_of(&self, path: &str) -> PathBuf {
        PathBuf::from(format!("{}{EDITS_SUFFIX}", self.root.join(path).display()))
    }

    /// Every album with its photos, albums by name, photos by name.
    pub fn albums(&self) -> Res<Value> {
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        let mut dirs: Vec<_> = fs::read_dir(&self.root).map_err(|e| e.to_string())?.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).collect();
        dirs.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());
        let mut count = 0;
        let mut out = Vec::new();
        for dir in dirs {
            let album = dir.file_name().to_string_lossy().into_owned();
            if album != file_name_for(&album) || album.starts_with('.') {
                continue;
            }
            let mut photos: Vec<Value> = Vec::new();
            let mut files: Vec<_> = fs::read_dir(dir.path()).map_err(|e| e.to_string())?.flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_file())).collect();
            files.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());
            // Each photo's copies, by number: their edits files are all there is of them.
            let mut copies: std::collections::HashMap<String, Vec<u32>> = Default::default();
            for f in &files {
                let name = f.file_name().to_string_lossy().into_owned();
                if let Some((base, Some(n))) = name.strip_suffix(EDITS_SUFFIX).map(split_copy) {
                    copies.entry(base.to_owned()).or_default().push(n);
                }
            }
            for f in &files {
                let name = f.file_name().to_string_lossy().into_owned();
                let path = format!("{album}/{name}");
                if photo_ok(&path).is_none() || split_copy(&name).1.is_some() || count >= MAX_PHOTOS {
                    continue;
                }
                let modified = modified_ms(&f.path());
                let taken = self.taken_at(&f.path(), modified);
                let mut numbers = copies.remove(&name).unwrap_or_default();
                numbers.sort_unstable();
                for n in std::iter::once(None).chain(numbers.into_iter().map(Some)) {
                    if count >= MAX_PHOTOS {
                        break;
                    }
                    count += 1;
                    let (path, shown) = match n {
                        Some(n) => (format!("{path}~{n}"), format!("{name} (copy {n})")),
                        None => (path.clone(), name.clone()),
                    };
                    let edits = fs::read_to_string(self.edits_of(&path)).ok();
                    let mut photo = listed(&path, &shown, modified, taken.as_deref(), edits.as_deref());
                    if let Some(n) = n {
                        photo["copy"] = json!(n);
                    }
                    photos.push(photo);
                }
            }
            out.push(json!({ "name": album, "photos": photos }));
        }
        Ok(Value::Array(out))
    }

    /// Makes a copy of photo `path` (Lightroom's virtual copy): the same picture with edits of its own, starting as
    /// the photo's are now. Nothing of the picture is copied.
    pub fn duplicate(&self, path: &str) -> Res<Value> {
        let (album, name) = photo_ok(path).ok_or("that is not a photo")?;
        if !self.photo(path)?.is_file() {
            return Err("that photo is not there".into());
        }
        let dir = self.album_dir(album)?;
        let base = split_copy(name).0;
        let n = (1..=MAX_COPIES).find(|n| !dir.join(format!("{base}~{n}{EDITS_SUFFIX}")).exists()).ok_or("that photo has as many copies as it can")?;
        let copy = format!("{album}/{base}~{n}");
        let text = fs::read_to_string(self.edits_of(path)).unwrap_or_else(|_| "{\n  \"version\": 1,\n  \"adjustments\": []\n}\n".to_owned());
        fs::write(self.edits_of(&copy), text).map_err(|e| e.to_string())?;
        Ok(json!({ "path": copy }))
    }

    pub fn create_album(&self, name: &str) -> Res<Value> {
        let name = file_name_for(name);
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        let mut chosen = name.clone();
        let mut n = 2;
        while self.root.join(&chosen).exists() {
            chosen = format!("{name} {n}");
            n += 1;
        }
        fs::create_dir(self.root.join(&chosen)).map_err(|e| e.to_string())?;
        Ok(json!({ "name": chosen }))
    }

    /// The photo as a data URL, with its edits (the file's text, or null) and when each last changed.
    pub fn read(&self, path: &str) -> Res<Value> {
        self.read_as(path, false)
    }

    /// `read`, where `small` (a thumbnail) lets a raw file show its embedded JPEG rather than be read in full.
    pub fn read_as(&self, path: &str, small: bool) -> Res<Value> {
        let file = self.photo(path)?;
        let raw = crate::raw::is_raw(split_copy(path).0);
        let meta = fs::metadata(&file).map_err(|_| "that photo is not there".to_owned())?;
        if meta.len() > if raw { MAX_RAW } else { MAX_PHOTO } {
            return Err("that photo is too big to open here".into());
        }
        let bytes = fs::read(&file).map_err(|e| e.to_string())?;
        let info = camera_info(&mut std::io::Cursor::new(&bytes));
        // A raw file shows as a JPEG; the file itself is never changed.
        let (kind, shown) = if raw { ("image/jpeg", crate::raw::picture(&bytes, small)?) } else { (media_type(split_copy(path).0).unwrap_or("image/jpeg"), bytes) };
        let edits_file = self.edits_of(path);
        let edits = fs::read_to_string(&edits_file).ok();
        Ok(json!({ "path": path, "dataUrl": format!("data:{kind};base64,{}", base64_encode(&shown)), "raw": raw, "edits": edits, "modified": modified_ms(&file), "editsModified": if edits.is_some() { json!(modified_ms(&edits_file)) } else { Value::Null }, "info": info }))
    }

    /// When a photo was taken, from its EXIF, read once for each time the file changes.
    fn taken_at(&self, file: &Path, modified: u64) -> Option<String> {
        let mut known = self.taken.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some((_, taken)) = known.get(file).filter(|(at, _)| *at == modified) {
            return taken.clone();
        }
        let taken = fs::File::open(file).ok().and_then(|f| camera_info(&mut std::io::BufReader::new(f))["taken"].as_str().map(str::to_owned));
        known.insert(file.to_owned(), (modified, taken.clone()));
        taken
    }

    /// Writes a photo's edits; `base` is the `editsModified` read (null for none yet), refused if they changed since.
    pub fn save_edits(&self, path: &str, text: &str, base: Option<u64>) -> Res<Value> {
        let _turn = crate::saving::turn();
        if text.len() > MAX_EDITS {
            return Err("those edits are too long".into());
        }
        let file = self.photo(path)?;
        if !file.is_file() {
            return Err("that photo is not there".into());
        }
        let edits = self.edits_of(path);
        let now = edits.is_file().then(|| modified_ms(&edits));
        if base != now {
            return Err("changed elsewhere".into());
        }
        let temp = PathBuf::from(format!("{}.mobius-tmp", edits.display()));
        fs::write(&temp, text).map_err(|e| e.to_string())?;
        fs::rename(&temp, &edits).map_err(|e| {
            let _ = fs::remove_file(&temp);
            e.to_string()
        })?;
        Ok(json!({ "path": path, "editsModified": modified_ms(&edits) }))
    }

    /// The agent's Photo tools. `photos.edit` gives each photo the same adjustment; the photos are never changed.
    pub fn run(&self, tool: &str, args: &Value) -> Res<String> {
        if tool != "photos.edit" {
            return Err(format!("unknown tool {tool}"));
        }
        let adjustment = args.get("adjustment").filter(|a| a.is_object()).ok_or("say the adjustment to make")?;
        let album = args.get("album").and_then(Value::as_str).map(str::trim).filter(|a| !a.is_empty());
        let listed: Vec<String> = args.get("photos").and_then(Value::as_array).map(|l| l.iter().filter_map(Value::as_str).map(str::to_owned).collect()).unwrap_or_default();
        let paths: Vec<String> = if listed.is_empty() {
            let album = album.ok_or("name an album or list the photos")?;
            let albums = self.albums()?;
            let found = albums.as_array().into_iter().flatten().find(|a| a["name"].as_str().is_some_and(|n| n.eq_ignore_ascii_case(album))).ok_or_else(|| format!("there is no album {album}"))?;
            found["photos"].as_array().into_iter().flatten().filter_map(|p| p["path"].as_str().map(str::to_owned)).collect()
        } else {
            listed.iter().map(|p| match album {
                Some(a) if !p.contains('/') => format!("{a}/{p}"),
                _ => p.trim_start_matches("photos/").to_owned(),
            }).collect()
        };
        if paths.is_empty() {
            return Err("there are no photos there".into());
        }
        if paths.len() > MAX_BATCH {
            return Err(format!("at most {MAX_BATCH} photos at once"));
        }
        // Every photo is checked before any is changed, so a wrong name changes nothing.
        let mut files = Vec::new();
        for path in &paths {
            let file = self.photo(path)?;
            if !file.is_file() {
                return Err(format!("{path} is not there"));
            }
            files.push((path, self.edits_of(path)));
        }
        for (_, edits) in &files {
            let text = with_adjustment(fs::read_to_string(edits).ok().as_deref(), adjustment)?;
            let temp = PathBuf::from(format!("{}.mobius-tmp", edits.display()));
            fs::write(&temp, text).map_err(|e| e.to_string())?;
            fs::rename(&temp, edits).map_err(|e| {
                let _ = fs::remove_file(&temp);
                e.to_string()
            })?;
        }
        let name = adjustment.get("name").and_then(Value::as_str).unwrap_or_default().trim();
        let n = files.len();
        Ok(format!("Gave {n} photo{} the adjustment \"{name}\": {}. The photos themselves are unchanged.", if n == 1 { "" } else { "s" }, paths.join(", ")))
    }

    /// Adds a picture to an album (a file dropped on the window), under a name not yet taken.
    pub fn add(&self, album: &str, name: &str, base64: &str) -> Res<Value> {
        let dir = self.root.join(album);
        if album != file_name_for(album) || !dir.is_dir() {
            return Err("that album is not there".into());
        }
        let name = file_name_for(name);
        if base64.len() as u64 > if crate::raw::is_raw(&name) { MAX_RAW } else { MAX_PHOTO } / 3 * 4 + 8 {
            return Err("that photo is too big".into());
        }
        media_type(&name).ok_or("Photo opens JPEG, PNG, WebP and GIF pictures, and raw files from cameras")?;
        let bytes = base64_decode(base64)?;
        let (stem, ext) = name.rsplit_once('.').unwrap_or((&name, "jpg"));
        let mut chosen = name.clone();
        let mut n = 2;
        while dir.join(&chosen).exists() {
            chosen = format!("{stem} {n}.{ext}");
            n += 1;
        }
        fs::write(dir.join(&chosen), bytes).map_err(|e| e.to_string())?;
        Ok(json!({ "path": format!("{album}/{chosen}") }))
    }

    /// Keeps a picture edited in Paint from photo `source` beside it (`<name>-edit.png`, as Lightroom's Edit in
    /// Photoshop does). Saved again, it writes over `previous` (the one it made before) when that is still a PNG in the
    /// same album; otherwise a new one is added, never over another photo.
    pub fn save_paint_edit(&self, source: &str, previous: Option<&str>, base64: &str) -> Res<Value> {
        let (album, name) = photo_ok(source).ok_or("that is not a photo")?;
        if let Some((pa, pn)) = previous.and_then(photo_ok) {
            let file = self.root.join(pa).join(pn);
            let link = fs::symlink_metadata(&file).map(|m| m.file_type().is_symlink()).unwrap_or(true);
            if pa == album && pn.ends_with(".png") && split_copy(pn).1.is_none() && file.is_file() && !link {
                if base64.len() as u64 > MAX_PHOTO / 3 * 4 + 8 {
                    return Err("that photo is too big".into());
                }
                fs::write(&file, base64_decode(base64)?).map_err(|e| e.to_string())?;
                return Ok(json!({ "path": format!("{pa}/{pn}") }));
            }
        }
        let base = split_copy(name).0;
        let stem = base.rsplit_once('.').map_or(base, |(s, _)| s);
        self.add(album, &format!("{stem}-edit.png"), base64)
    }

    /// Keeps a picture made for a photo in `album` (a fill) in the album's hidden layers folder, never over another;
    /// `file` is how the photo's edits place it (`.layers/<name>`).
    pub fn add_layer(&self, album: &str, name: &str, base64: &str) -> Res<Value> {
        let dir = self.root.join(album);
        if album != file_name_for(album) || album.starts_with('.') || !dir.is_dir() {
            return Err("that album is not there".into());
        }
        if base64.len() as u64 > MAX_PHOTO / 3 * 4 + 8 {
            return Err("that picture is too big".into());
        }
        let name = file_name_for(name);
        if name.starts_with('.') || media_type(&name).is_none() {
            return Err("a layer is a JPEG, PNG, WebP or GIF picture".into());
        }
        let bytes = base64_decode(base64)?;
        let layers = dir.join(LAYERS);
        if fs::symlink_metadata(&layers).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err("that album's layers folder is a link, which Photo does not follow".into());
        }
        fs::create_dir_all(&layers).map_err(|e| e.to_string())?;
        let chosen = free_name(&layers, &name);
        fs::write(layers.join(&chosen), bytes).map_err(|e| e.to_string())?;
        Ok(json!({ "path": format!("{album}/{LAYERS}/{chosen}"), "file": format!("{LAYERS}/{chosen}") }))
    }

    /// Deletes a picture made for a photo that was not kept (a fill discarded); photos themselves go to Recently Deleted.
    pub fn delete_layer(&self, path: &str) -> Res<Value> {
        layer_ok(path).ok_or("that is not a layer")?;
        let file = self.photo(path)?;
        fs::remove_file(&file).map_err(|_| "that layer is not there".to_owned())?;
        Ok(json!({ "path": path }))
    }

    /// Writes an exported picture (the photo with its edits, made by the window) next to the photo, as `<name> edited`.
    /// Saves a picture made from photo `path` (its edits drawn in) beside it as `<stem> edited.<ext>`: `ext` is jpg
    /// (left out), png or webp.
    pub fn export(&self, path: &str, base64: &str, ext: Option<&str>) -> Res<Value> {
        let (album, _) = photo_ok(path).ok_or("that is not a photo")?;
        self.add(album, &self.export_name(path, ext)?, base64)
    }

    /// Saves a picture made from photo `path` in `dir`, a folder outside the albums, named as [`Photos::export`] names it.
    /// Answers with the file's name; one already there is never written over.
    pub fn export_to(&self, path: &str, base64: &str, ext: Option<&str>, dir: &Path) -> Res<String> {
        let name = self.export_name(path, ext)?;
        if base64.len() as u64 > MAX_PHOTO / 3 * 4 + 8 {
            return Err("that photo is too big".into());
        }
        let bytes = base64_decode(base64)?;
        let chosen = free_name(dir, &name);
        let mut file = fs::File::create_new(dir.join(&chosen)).map_err(|e| e.to_string())?;
        std::io::Write::write_all(&mut file, &bytes).map_err(|e| e.to_string())?;
        Ok(chosen)
    }

    /// The name an exported picture of photo `path` gets: `<name> edited.<ext>`.
    fn export_name(&self, path: &str, ext: Option<&str>) -> Res<String> {
        let (_, file) = photo_ok(path).ok_or("that is not a photo")?;
        self.photo(path)?;
        let (base, copy) = split_copy(file);
        let ext = match ext.unwrap_or("jpg") {
            e @ ("jpg" | "png" | "webp") => e,
            _ => return Err("a picture is exported as jpg, png or webp".into()),
        };
        let stem = base.rsplit_once('.').map_or(base, |s| s.0);
        Ok(match copy {
            Some(n) => format!("{stem} copy {n} edited.{ext}"),
            None => format!("{stem} edited.{ext}"),
        })
    }
}

/// Where deleted photos wait, album by album, until they are recovered or the person empties it.
const DELETED: &str = ".deleted";

/// A name not yet taken in `dir`: `name`, else `stem 2.ext`, `stem 3.ext`…
fn free_name(dir: &Path, name: &str) -> String {
    let (stem, ext) = name.rsplit_once('.').map_or((name, String::new()), |(s, e)| (s, format!(".{e}")));
    let mut chosen = name.to_owned();
    let mut n = 2;
    while dir.join(&chosen).exists() || dir.join(format!("{chosen}{EDITS_SUFFIX}")).exists() {
        chosen = format!("{stem} {n}{ext}");
        n += 1;
    }
    chosen
}

/// Moves a photo and its edits (when it has them) to `to`, with its copies.
fn move_with_edits(from: &Path, to: &Path) -> Res<()> {
    fs::rename(from, to).map_err(|e| e.to_string())?;
    let edits = PathBuf::from(format!("{}{EDITS_SUFFIX}", from.display()));
    if edits.is_file() {
        fs::rename(&edits, format!("{}{EDITS_SUFFIX}", to.display())).map_err(|e| e.to_string())?;
    }
    let (Some(dir), Some(old)) = (from.parent(), from.file_name().map(|n| n.to_string_lossy().into_owned())) else { return Ok(()) };
    for f in fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        let name = f.file_name().to_string_lossy().into_owned();
        if let Some((base, Some(n))) = name.strip_suffix(EDITS_SUFFIX).map(split_copy) {
            if base == old {
                fs::rename(f.path(), format!("{}~{n}{EDITS_SUFFIX}", to.display())).map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(())
}

/// Rewrites the edits at `edits` (moved from `from` into `to`): each picture they place by `file` (a layer, or another
/// photo of the old album) is copied into `to`'s layers folder, once (`brought` keeps what was), and named there.
fn bring_layers(edits: &Path, from: &Path, to: &Path, brought: &mut std::collections::HashMap<String, String>) -> Res<()> {
    let Ok(text) = fs::read_to_string(edits) else { return Ok(()) };
    let Ok(mut v) = serde_json::from_str::<Value>(&text) else { return Ok(()) };
    let mut changed = false;
    fn walk(v: &mut Value, from: &Path, to: &Path, brought: &mut std::collections::HashMap<String, String>, changed: &mut bool) -> Res<()> {
        match v {
            Value::Array(a) => a.iter_mut().try_for_each(|x| walk(x, from, to, brought, changed)),
            Value::Object(o) => {
                if let Some(Value::String(file)) = o.get("file") {
                    let name = file.strip_prefix(&format!("{LAYERS}/")).unwrap_or(file);
                    let safe = !name.is_empty() && !name.starts_with('.') && !name.contains(['/', '\\']) && media_type(name).is_some();
                    let source = from.join(file.as_str());
                    if safe && source.is_file() && !fs::symlink_metadata(&source).is_ok_and(|m| m.file_type().is_symlink()) {
                        let placed = match brought.get(file.as_str()) {
                            Some(p) => p.clone(),
                            None => {
                                let layers = to.join(LAYERS);
                                if fs::symlink_metadata(&layers).is_ok_and(|m| m.file_type().is_symlink()) {
                                    return Err("that album's layers folder is a link, which Photo does not follow".into());
                                }
                                fs::create_dir_all(&layers).map_err(|e| e.to_string())?;
                                let chosen = free_name(&layers, name);
                                fs::copy(&source, layers.join(&chosen)).map_err(|e| e.to_string())?;
                                let placed = format!("{LAYERS}/{chosen}");
                                brought.insert(file.clone(), placed.clone());
                                placed
                            }
                        };
                        o.insert("file".into(), Value::String(placed));
                        *changed = true;
                    }
                }
                o.values_mut().try_for_each(|x| walk(x, from, to, brought, changed))
            }
            _ => Ok(()),
        }
    }
    walk(&mut v, from, to, brought, &mut changed)?;
    if changed {
        fs::write(edits, serde_json::to_string_pretty(&v).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Refuses a copy where only a photo will do (renaming and moving: a copy goes with its photo).
fn not_a_copy(name: &str, doing: &str) -> Res<()> {
    match split_copy(name).1 {
        Some(_) => Err(format!("a copy keeps its photo's name and album: {doing} the photo and its copies go with it")),
        None => Ok(()),
    }
}

impl Photos {
    /// The photos in Recently Deleted, in albums as they were.
    fn bin(&self) -> Photos {
        Photos { root: self.root.join(DELETED), taken: Default::default() }
    }

    fn album_dir(&self, album: &str) -> Res<PathBuf> {
        let dir = self.root.join(album);
        if album != file_name_for(album) || album.starts_with('.') || !dir.is_dir() {
            return Err("that album is not there".into());
        }
        if fs::symlink_metadata(&dir).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err("that album is a link, which Photo does not follow".into());
        }
        Ok(dir)
    }

    /// Renames a photo in its album, keeping its kind of file and its edits.
    pub fn rename(&self, path: &str, name: &str) -> Res<Value> {
        let (album, old) = photo_ok(path).ok_or("that is not a photo")?;
        not_a_copy(old, "rename")?;
        let file = self.photo(path)?;
        if !file.is_file() {
            return Err("that photo is not there".into());
        }
        let ext = old.rsplit_once('.').map_or("jpg", |e| e.1);
        let mut wanted = file_name_for(name.trim());
        if wanted.is_empty() {
            return Err("a name is needed".into());
        }
        if media_type(&wanted).is_none() {
            wanted = format!("{wanted}.{ext}");
        }
        if wanted == old {
            return Ok(json!({ "path": path }));
        }
        let dir = self.album_dir(album)?;
        let chosen = free_name(&dir, &wanted);
        move_with_edits(&file, &dir.join(&chosen))?;
        Ok(json!({ "path": format!("{album}/{chosen}"), "from": path }))
    }

    /// Moves a photo, with its edits, into another album.
    pub fn move_to(&self, path: &str, album: &str) -> Res<Value> {
        let (from, name) = photo_ok(path).ok_or("that is not a photo")?;
        not_a_copy(name, "move")?;
        let file = self.photo(path)?;
        if !file.is_file() {
            return Err("that photo is not there".into());
        }
        if from == album {
            return Ok(json!({ "path": path }));
        }
        let dir = self.album_dir(album)?;
        let chosen = free_name(&dir, name);
        move_with_edits(&file, &dir.join(&chosen))?;
        // The pictures its edits place over it (a fill, a logo) are in the album it came from: copies of them come
        // along into this album's layers, so it looks the same here (another photo there may still use them).
        let from_dir = self.root.join(from);
        let mut brought = std::collections::HashMap::new();
        for f in fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
            let n = f.file_name().to_string_lossy().into_owned();
            if n.strip_suffix(EDITS_SUFFIX).is_some_and(|b| split_copy(b).0 == chosen) {
                bring_layers(&f.path(), &from_dir, &dir, &mut brought)?;
            }
        }
        Ok(json!({ "path": format!("{album}/{chosen}"), "from": path }))
    }

    /// Moves a photo, with its edits, to Recently Deleted; `deleted` is where it waits there.
    pub fn delete(&self, path: &str) -> Res<Value> {
        let (album, name) = photo_ok(path).ok_or("that is not a photo")?;
        let file = self.photo(path)?;
        if !file.is_file() {
            return Err("that photo is not there".into());
        }
        let dir = self.root.join(DELETED).join(album);
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        // A copy waits there as a photo of its own (its picture and its edits), and comes back as one.
        if let (base, Some(n)) = split_copy(name) {
            let (stem, ext) = base.rsplit_once('.').unwrap_or((base, "jpg"));
            let chosen = free_name(&dir, &format!("{stem} copy {n}.{ext}"));
            fs::copy(&file, dir.join(&chosen)).map_err(|e| e.to_string())?;
            if let Err(e) = fs::rename(self.edits_of(path), dir.join(format!("{chosen}{EDITS_SUFFIX}"))) {
                let _ = fs::remove_file(dir.join(&chosen));
                return Err(e.to_string());
            }
            return Ok(json!({ "path": path, "deleted": format!("{album}/{chosen}") }));
        }
        let chosen = free_name(&dir, name);
        move_with_edits(&file, &dir.join(&chosen))?;
        Ok(json!({ "path": path, "deleted": format!("{album}/{chosen}") }))
    }

    /// The photos in Recently Deleted, each with the album it came from.
    pub fn deleted(&self) -> Res<Value> {
        let albums = self.bin().albums()?;
        let mut out = Vec::new();
        for a in albums.as_array().into_iter().flatten() {
            for p in a["photos"].as_array().into_iter().flatten() {
                let mut p = p.clone();
                p["album"] = a["name"].clone();
                out.push(p);
            }
        }
        Ok(Value::Array(out))
    }

    /// A photo in Recently Deleted, read as `read` reads one in an album.
    pub fn read_deleted(&self, path: &str) -> Res<Value> {
        self.bin().read(path)
    }

    /// Puts a photo from Recently Deleted back in its album, making the album again if it has gone.
    pub fn recover(&self, path: &str) -> Res<Value> {
        let (album, name) = photo_ok(path).ok_or("that is not a photo")?;
        let file = self.bin().photo(path)?;
        if !file.is_file() {
            return Err("that photo is not in Recently Deleted".into());
        }
        let dir = self.root.join(album);
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let dir = self.album_dir(album)?;
        let chosen = free_name(&dir, name);
        move_with_edits(&file, &dir.join(&chosen))?;
        let _ = fs::remove_dir(self.root.join(DELETED).join(album));
        Ok(json!({ "path": format!("{album}/{chosen}") }))
    }

    /// Deletes everything in Recently Deleted for good.
    pub fn empty_deleted(&self) -> Res<Value> {
        let bin = self.root.join(DELETED);
        if fs::symlink_metadata(&bin).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err("Recently Deleted is a link, which Photo does not follow".into());
        }
        if bin.is_dir() {
            fs::remove_dir_all(&bin).map_err(|e| e.to_string())?;
        }
        Ok(json!({ "emptied": true }))
    }

    pub fn rename_album(&self, album: &str, name: &str) -> Res<Value> {
        let dir = self.album_dir(album)?;
        let wanted = file_name_for(name.trim());
        if wanted.is_empty() || wanted.starts_with('.') {
            return Err("a name is needed".into());
        }
        if wanted == album {
            return Ok(json!({ "name": album }));
        }
        let mut chosen = wanted.clone();
        let mut n = 2;
        while self.root.join(&chosen).exists() {
            chosen = format!("{wanted} {n}");
            n += 1;
        }
        fs::rename(&dir, self.root.join(&chosen)).map_err(|e| e.to_string())?;
        Ok(json!({ "name": chosen, "from": album }))
    }

    /// The folder of the person's own filters, made if it is not there yet; refused when it is a link.
    fn presets_dir(&self) -> Res<PathBuf> {
        let folder = self.root.join(PRESETS);
        if fs::symlink_metadata(&folder).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err("the filters folder is a link, which Photo does not follow".into());
        }
        fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        Ok(folder)
    }

    /// The person's own filters by name: each file and its look (an adjustment's name and amounts, colour mix and
    /// curve, as `photos.edit` takes them). A file that is not a look is left out.
    pub fn presets(&self) -> Res<Value> {
        let folder = self.presets_dir()?;
        let mut rows = Vec::new();
        for entry in fs::read_dir(&folder).map_err(|e| e.to_string())?.filter_map(Result::ok).take(MAX_PRESETS) {
            let file = entry.file_name().to_string_lossy().into_owned();
            if !entry.file_type().is_ok_and(|t| t.is_file()) || file.starts_with('.') || !file.ends_with(".json") || entry.metadata().map_or(true, |m| m.len() > MAX_PRESET as u64) {
                continue;
            }
            let Ok(given) = serde_json::from_str::<Value>(&fs::read_to_string(entry.path()).unwrap_or_default()) else { continue };
            let Ok(look) = look_of(&given) else { continue };
            rows.push(json!({ "file": file, "look": look }));
        }
        // By name, then by file ("Warm film" before "Warm film 2"): two filters can share a name, and the folder's own
        // order differs between file systems.
        rows.sort_by_key(|r| {
            let file = r["file"].as_str().unwrap_or_default();
            (r["look"]["name"].as_str().unwrap_or_default().to_lowercase(), file.strip_suffix(".json").unwrap_or(file).to_lowercase())
        });
        Ok(Value::Array(rows))
    }

    /// Keeps a look (JSON text) as one of the person's filters, under its name, or its name with a number when that
    /// is taken.
    pub fn save_preset(&self, text: &str) -> Res<Value> {
        if text.len() > MAX_PRESET {
            return Err("that filter is too big to keep".into());
        }
        let given: Value = serde_json::from_str(text).map_err(|_| "that is not a filter".to_owned())?;
        let look = look_of(&given)?;
        let name = look["name"].as_str().unwrap_or_default();
        let pretty = serde_json::to_string_pretty(&look).map_err(|e| e.to_string())? + "\n";
        let file = write_fresh(&self.presets_dir()?, &file_name_for(name), "json", pretty.as_bytes())?;
        Ok(json!({ "file": file, "look": look }))
    }

    /// The person's smart albums: the text of `photos/.smart.json` (a list of names, how to match and rules, read by the
    /// window), or `[]` when there are none.
    pub fn smart_albums(&self) -> Res<Value> {
        let file = self.root.join(SMART);
        if fs::symlink_metadata(&file).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err("the smart albums file is a link, which Photo does not follow".into());
        }
        let text = fs::read_to_string(&file).ok().filter(|t| t.len() <= MAX_SMART && serde_json::from_str::<Value>(t).is_ok_and(|v| v.is_array()));
        Ok(json!({ "text": text.unwrap_or_else(|| "[]".to_owned()) }))
    }

    /// Keeps the smart albums (the whole list, as JSON text).
    pub fn save_smart_albums(&self, text: &str) -> Res<Value> {
        if text.len() > MAX_SMART {
            return Err("those smart albums are too long to keep".into());
        }
        if !serde_json::from_str::<Value>(text).is_ok_and(|v| v.is_array()) {
            return Err("those are not smart albums".into());
        }
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        let file = self.root.join(SMART);
        if fs::symlink_metadata(&file).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err("the smart albums file is a link, which Photo does not follow".into());
        }
        let temp = self.root.join(format!("{SMART}.mobius-tmp"));
        fs::write(&temp, text).map_err(|e| e.to_string())?;
        fs::rename(&temp, &file).map_err(|e| {
            let _ = fs::remove_file(&temp);
            e.to_string()
        })?;
        Ok(json!({ "saved": true }))
    }

    /// Takes one of the person's filters away, by its file's name.
    pub fn remove_preset(&self, file: &str) -> Res<Value> {
        if file != file_name_for(file) || !file.ends_with(".json") || file.starts_with('.') {
            return Err("that is not a filter file".into());
        }
        let path = self.presets_dir()?.join(file);
        if !path.is_file() {
            return Err("that filter is not there".into());
        }
        fs::remove_file(path).map_err(|e| e.to_string())?;
        Ok(json!({ "file": file }))
    }

    /// Deletes an album: its photos go to Recently Deleted. Refused when it holds files Photo does not show.
    pub fn delete_album(&self, album: &str) -> Res<Value> {
        let dir = self.album_dir(album)?;
        let mut photos = Vec::new();
        for f in fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
            let name = f.file_name().to_string_lossy().into_owned();
            if name == LAYERS && f.file_type().is_ok_and(|t| t.is_dir()) {
                continue;
            }
            let is_photo = f.file_type().is_ok_and(|t| t.is_file()) && split_copy(&name).1.is_none() && photo_ok(&format!("{album}/{name}")).is_some();
            // A photo's edits, or a copy's: they go with the photo.
            let is_edits = name.strip_suffix(EDITS_SUFFIX).map(|p| split_copy(p).0).is_some_and(|p| dir.join(p).is_file() && photo_ok(&format!("{album}/{p}")).is_some());
            if is_photo {
                photos.push(name);
            } else if !is_edits {
                return Err("that album holds other files too, so it is kept: see it in Files".into());
            }
        }
        for name in &photos {
            self.delete(&format!("{album}/{name}"))?;
        }
        // The album's layers go to Recently Deleted with its photos, beside them.
        let layers = dir.join(LAYERS);
        if layers.is_dir() {
            let bin = self.root.join(DELETED).join(album).join(LAYERS);
            fs::create_dir_all(&bin).map_err(|e| e.to_string())?;
            for f in fs::read_dir(&layers).map_err(|e| e.to_string())?.flatten() {
                let name = f.file_name().to_string_lossy().into_owned();
                fs::rename(f.path(), bin.join(free_name(&bin, &name))).map_err(|e| e.to_string())?;
            }
            fs::remove_dir(&layers).map_err(|e| e.to_string())?;
        }
        fs::remove_dir(&dir).map_err(|e| e.to_string())?;
        Ok(json!({ "name": album, "deleted": photos.len() }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_paint_edit_is_kept_beside_its_photo_and_saved_over_after() {
        let dir = tempfile::tempdir().unwrap();
        let photos = Photos::new(dir.path());
        photos.create_album("Trip").unwrap();
        let png = base64_encode(b"\x89PNG\r\n\x1a\none");
        let first = photos.save_paint_edit("Trip/beach.jpg", None, &png).unwrap();
        assert_eq!(first["path"], "Trip/beach-edit.png");
        let again = photos.save_paint_edit("Trip/beach.jpg", Some("Trip/beach-edit.png"), &base64_encode(b"\x89PNG\r\n\x1a\ntwo")).unwrap();
        assert_eq!(again["path"], "Trip/beach-edit.png");
        assert_eq!(fs::read(dir.path().join("photos/Trip/beach-edit.png")).unwrap(), b"\x89PNG\r\n\x1a\ntwo");
        // Never over a photo of another album, or a photo it didn't make.
        let other = photos.save_paint_edit("Trip/beach.jpg", Some("Else/x.png"), &png).unwrap();
        assert_eq!(other["path"], "Trip/beach-edit 2.png");
        assert!(photos.save_paint_edit("../x.jpg", None, &png).is_err());
    }

    #[test]
    fn an_adjustment_can_set_texture_and_clarity() {
        let line = adjustment_line("m1", &json!({ "name": "Crisp", "texture": 40, "clarity": -250, "vignette": 0 })).unwrap();
        assert_eq!(line, json!({ "id": "m1", "name": "Crisp", "texture": 40.0, "clarity": -100.0 }));
    }

    #[test]
    fn colour_grading_keeps_ranges_with_a_strength_and_wraps_hues() {
        let line = adjustment_line("m1", &json!({ "name": "Teal and orange", "grade": { "shadows": { "h": 560, "s": 25 }, "midtones": { "h": 10, "s": 0 }, "highlights": { "h": 40, "s": 140 }, "balance": 20, "blend": 50 } })).unwrap();
        assert_eq!(line["grade"], json!({ "shadows": { "h": 200.0, "s": 25.0 }, "highlights": { "h": 40.0, "s": 100.0 }, "balance": 20.0 }));
        let none = adjustment_line("m1", &json!({ "name": "Plain", "grade": { "balance": 30 } })).unwrap();
        assert!(none.get("grade").is_none());
    }

    #[test]
    fn sharpening_and_noise_reduction_only_go_up() {
        let line = adjustment_line("m1", &json!({ "name": "Clean", "sharpen": 40, "noise": -20, "colorNoise": 150 })).unwrap();
        assert_eq!(line, json!({ "id": "m1", "name": "Clean", "sharpen": 40.0, "colorNoise": 100.0 }));
        let tools = tool_descriptions();
        assert_eq!(tools[0].pointer("/input_schema/properties/adjustment/properties/sharpen/minimum"), Some(&json!(0)));
        assert!(tools[0].pointer("/input_schema/properties/adjustment/properties/exposure").is_some());
        assert!(tools[0].pointer("/input_schema/properties/adjustment/properties/amounts").is_none());
    }

    #[test]
    fn an_adjustment_can_dehaze_and_add_grain_but_never_take_grain_away() {
        let line = adjustment_line("m1", &json!({ "name": "Clear", "dehaze": 35, "grain": -20 })).unwrap();
        assert_eq!(line, json!({ "id": "m1", "name": "Clear", "dehaze": 35.0 }));
        let line = adjustment_line("m1", &json!({ "name": "Film", "dehaze": -150, "grain": 30 })).unwrap();
        assert_eq!(line, json!({ "id": "m1", "name": "Film", "dehaze": -100.0, "grain": 30.0 }));
    }

    #[test]
    fn a_look_is_kept_as_a_filter_hidden_from_the_albums_and_taken_away_again() {
        let dir = tempfile::tempdir().unwrap();
        let p = Photos::new(dir.path());
        p.create_album("Trips").unwrap();
        let saved = p.save_preset(r#"{ "name": "Warm film", "warmth": 30, "grain": 20, "id": "m3", "area": { "kind": "below", "at": 0.5 }, "hidden": true }"#).unwrap();
        assert_eq!(saved["file"], "Warm film.json");
        assert_eq!(saved["look"], json!({ "name": "Warm film", "warmth": 30.0, "grain": 20.0 }));
        assert_eq!(p.save_preset(r#"{ "name": "Warm film", "warmth": 10 }"#).unwrap()["file"], "Warm film 2.json");
        assert!(p.save_preset(r#"{ "warmth": 10 }"#).is_err());
        assert!(p.save_preset("not json").is_err());
        fs::write(dir.path().join("photos/.presets/broken.json"), "{").unwrap();
        let list = p.presets().unwrap();
        assert_eq!(list.as_array().unwrap().len(), 2);
        assert_eq!(list[1]["look"], json!({ "name": "Warm film", "warmth": 10.0 }));
        assert_eq!(p.albums().unwrap().as_array().unwrap().len(), 1);
        assert!(p.remove_preset("../Trips").is_err());
        p.remove_preset("Warm film 2.json").unwrap();
        assert!(p.remove_preset("Warm film 2.json").is_err());
        assert_eq!(p.presets().unwrap().as_array().unwrap().len(), 1);
    }

    #[test]
    fn an_adjustment_can_bend_its_tone_curve() {
        let line = adjustment_line("m1", &json!({ "name": "Soft S", "curve": { "rgb": [[1, 1], [0, 0.05], [0.5, 0.5], [0.501, 0.9], "x"], "r": [[0, 0], [1, 1]], "g": [[0.5, 0.5]], "q": [[0, 1], [1, 0]] } })).unwrap();
        assert_eq!(line, json!({ "id": "m1", "name": "Soft S", "curve": { "rgb": [[0.0, 0.05], [0.5, 0.5], [1.0, 1.0]] } }));
    }

    #[test]
    fn an_adjustment_can_mix_one_colour_at_a_time() {
        let line = adjustment_line("m1", &json!({ "name": "Deep sky", "mix": { "blue": { "s": 30, "l": -20, "h": 0 }, "teal": { "s": 5 }, "red": { "h": 400 }, "green": { "s": 0 } } })).unwrap();
        assert_eq!(line, json!({ "id": "m1", "name": "Deep sky", "mix": { "red": { "h": 100.0 }, "blue": { "s": 30.0, "l": -20.0 } } }));
        assert!(adjustment_line("m1", &json!({ "name": "Plain", "mix": { "blue": {} } })).unwrap().get("mix").is_none());
    }

    #[test]
    fn a_moved_photo_brings_the_pictures_its_edits_place_over_it() {
        let dir = tempfile::tempdir().unwrap();
        let p = Photos::new(dir.path());
        p.create_album("Lisbon").unwrap();
        p.create_album("Porto").unwrap();
        p.add("Lisbon", "coast.png", &base64_encode(b"photo")).unwrap();
        p.add("Lisbon", "logo.png", &base64_encode(b"logo")).unwrap();
        p.add_layer("Lisbon", "coast fill.png", &base64_encode(b"fill")).unwrap();
        let album = dir.path().join("photos/Lisbon");
        let edits = r#"{"version":1,"images":[{"id":"i1","file":".layers/coast fill.png"},{"id":"i2","file":"logo.png"}],"snapshots":[{"name":"A","look":{"images":[{"id":"i1","file":".layers/coast fill.png"}]}}]}"#;
        fs::write(album.join("coast.png.edits.json"), edits).unwrap();
        fs::write(album.join("coast.png~2.edits.json"), r#"{"version":1,"images":[{"id":"i9","file":"../escape.png"}]}"#).unwrap();
        p.move_to("Lisbon/coast.png", "Porto").unwrap();
        let porto = dir.path().join("photos/Porto");
        let moved: Value = serde_json::from_str(&fs::read_to_string(porto.join("coast.png.edits.json")).unwrap()).unwrap();
        assert_eq!(moved["images"][0]["file"], ".layers/coast fill.png");
        assert_eq!(moved["images"][1]["file"], ".layers/logo.png");
        assert_eq!(moved["snapshots"][0]["look"]["images"][0]["file"], ".layers/coast fill.png");
        assert_eq!(fs::read(porto.join(".layers/coast fill.png")).unwrap(), b"fill");
        assert_eq!(fs::read(porto.join(".layers/logo.png")).unwrap(), b"logo");
        // The old album keeps its own (another photo may use them), and nothing outside an album is followed.
        assert!(album.join(".layers/coast fill.png").is_file() && album.join("logo.png").is_file());
        let copy = fs::read_to_string(porto.join("coast.png~2.edits.json")).unwrap();
        assert!(copy.contains("../escape.png"));
    }

    #[test]
    fn a_fill_is_kept_in_the_albums_hidden_layers_folder_and_deleted_when_not_kept() {
        let dir = tempfile::tempdir().unwrap();
        let p = Photos::new(dir.path());
        p.create_album("Lisbon").unwrap();
        p.add("Lisbon", "coast.png", &base64_encode(b"photo")).unwrap();
        let made = p.add_layer("Lisbon", "coast fill.png", &base64_encode(b"fill")).unwrap();
        assert_eq!(made, json!({ "path": "Lisbon/.layers/coast fill.png", "file": ".layers/coast fill.png" }));
        assert_eq!(p.add_layer("Lisbon", "coast fill.png", &base64_encode(b"again")).unwrap()["file"], ".layers/coast fill 2.png");
        // The album lists its photos only; the layer reads like a photo.
        assert_eq!(p.albums().unwrap()[0]["photos"].as_array().unwrap().len(), 1);
        assert!(p.read("Lisbon/.layers/coast fill.png").unwrap()["dataUrl"].as_str().unwrap().starts_with("data:image/png;base64,"));
        assert!(p.add_layer("Nowhere", "x.png", "").is_err());
        assert!(p.read("Lisbon/.layers/../coast.png").is_err());
        assert!(p.delete("Lisbon/.layers/coast fill 2.png").is_err(), "layers are not photos");
        p.delete_layer("Lisbon/.layers/coast fill 2.png").unwrap();
        assert!(!dir.path().join("photos/Lisbon/.layers/coast fill 2.png").exists());
        assert!(p.delete_layer("Lisbon/coast.png").is_err());
        // Deleting the album takes its layers to Recently Deleted too.
        p.delete_album("Lisbon").unwrap();
        assert!(!dir.path().join("photos/Lisbon").exists());
        assert!(dir.path().join("photos/.deleted/Lisbon/.layers/coast fill.png").is_file());
    }

    #[test]
    fn one_edit_gives_a_whole_album_the_same_look_and_never_touches_the_photos() {
        let dir = tempfile::tempdir().unwrap();
        let photos = Photos::new(dir.path());
        let album = dir.path().join("photos/Coast");
        fs::create_dir_all(&album).unwrap();
        for name in ["a.jpg", "b.jpg", "c.png"] {
            fs::write(album.join(name), b"picture").unwrap();
        }
        // One photo already has an edit of its own, and a crop.
        fs::write(album.join("b.jpg.edits.json"), r#"{"version":1,"adjustments":[{"id":"a1","name":"Lift","shadows":20}],"geometry":{"turns":1,"flip":false,"straighten":0,"crop":{"x":0,"y":0,"w":1,"h":1}}}"#).unwrap();
        let look = json!({ "name": "Warm evening", "warmth": 30, "exposure": -5.5, "contrast": 0, "vignette": 400 });
        let said = photos.run("photos.edit", &json!({ "album": "coast", "adjustment": look })).unwrap();
        assert!(said.starts_with("Gave 3 photos the adjustment \"Warm evening\""), "{said}");
        for name in ["a.jpg", "b.jpg", "c.png"] {
            assert_eq!(fs::read(album.join(name)).unwrap(), b"picture", "{name} itself is unchanged");
        }
        let a: Value = serde_json::from_str(&fs::read_to_string(album.join("a.jpg.edits.json")).unwrap()).unwrap();
        assert_eq!(a["adjustments"], json!([{ "id": "m1", "name": "Warm evening", "exposure": -5.5, "warmth": 30.0, "vignette": 100.0 }]));
        let b: Value = serde_json::from_str(&fs::read_to_string(album.join("b.jpg.edits.json")).unwrap()).unwrap();
        assert_eq!(b["adjustments"][0]["name"], "Lift", "its own edit stays, first");
        assert_eq!(b["adjustments"][1]["name"], "Warm evening");
        assert_eq!(b["geometry"]["turns"], 1, "its crop and turn stay");
        // Again with the same name: put in place, not added twice.
        photos.run("photos.edit", &json!({ "album": "Coast", "photos": ["a.jpg"], "adjustment": { "name": "Warm evening", "warmth": 10 } })).unwrap();
        let a: Value = serde_json::from_str(&fs::read_to_string(album.join("a.jpg.edits.json")).unwrap()).unwrap();
        assert_eq!(a["adjustments"], json!([{ "id": "m1", "name": "Warm evening", "warmth": 10.0 }]));
        // A wrong name changes nothing at all.
        let before = fs::read_to_string(album.join("c.png.edits.json")).unwrap();
        assert!(photos.run("photos.edit", &json!({ "photos": ["Coast/c.png", "Coast/nope.jpg"], "adjustment": { "name": "Cool", "warmth": -20 } })).is_err());
        assert_eq!(fs::read_to_string(album.join("c.png.edits.json")).unwrap(), before);
        assert!(photos.run("photos.edit", &json!({ "album": "Nowhere", "adjustment": { "name": "x" } })).is_err());
        assert!(photos.run("photos.edit", &json!({ "album": "Coast", "adjustment": { "warmth": 5 } })).is_err(), "it needs a name");
    }

    #[test]
    fn a_new_look_keeps_retouched_spots_placed_pictures_and_a_painted_area() {
        let before = r#"{"version":1,"adjustments":[{"id":"a1","name":"Sky","exposure":-20,"area":{"kind":"brush","strokes":[{"r":0.04,"soft":0.5,"amount":1,"points":[0.2,0.3]}]}}],"retouch":[{"x":0.25,"y":0.23,"r":0.012,"sx":0.28,"sy":0.23}],"images":[{"id":"i1","name":"Logo","file":"logo.png","x":0.8,"y":0.9,"w":0.2}]}"#;
        let out: Value = serde_json::from_str(&with_adjustment(Some(before), &json!({ "name": "Sky", "exposure": -30 })).unwrap()).unwrap();
        assert_eq!(out["retouch"][0]["x"], 0.25, "the spots stay");
        assert_eq!(out["images"][0]["file"], "logo.png", "the placed pictures stay");
        assert_eq!(out["adjustments"][0]["exposure"], -30.0);
        assert_eq!(out["adjustments"][0]["area"]["kind"], "brush", "the painted area stays when no area is named");
        let out: Value = serde_json::from_str(&with_adjustment(Some(before), &json!({ "name": "Sky", "area": { "kind": "above", "at": 0.4 } })).unwrap()).unwrap();
        assert_eq!(out["adjustments"][0]["area"]["kind"], "above", "a named area replaces it");
    }

    #[test]
    fn stars_and_a_flag_are_listed_and_kept_but_are_not_edits() {
        assert_eq!(marks_of(None), (false, 0, None, vec![]));
        assert_eq!(marks_of(Some(r#"{"version":1,"adjustments":[],"rating":4,"flag":"pick"}"#)), (false, 4, Some("pick"), vec![]));
        assert_eq!(marks_of(Some(r#"{"version":1,"adjustments":[{"id":"a1"}],"rating":9,"flag":"maybe"}"#)), (true, 0, None, vec![]));
        assert!(marks_of(Some(r#"{"version":1,"adjustments":[],"geometry":{"turns":1,"crop":{"x":0,"y":0,"w":1,"h":1}}}"#)).0);
        assert!(!marks_of(Some(r#"{"version":1,"adjustments":[],"geometry":{"turns":0,"flip":false,"straighten":0,"crop":{"x":0,"y":0,"w":1,"h":1}}}"#)).0);
        assert!(marks_of(Some("not json")).0, "a file that can't be read still shows as edited");
        let out: Value = serde_json::from_str(&with_adjustment(Some(r#"{"version":1,"adjustments":[],"rating":3,"flag":"reject","label":"green"}"#), &json!({ "name": "Warm" })).unwrap()).unwrap();
        assert_eq!(out["label"], "green");
        assert_eq!(listed("A/x.jpg", "x.jpg", 0, None, Some(r#"{"version":1,"adjustments":[],"label":"blue"}"#))["label"], "blue");
        assert!(listed("A/x.jpg", "x.jpg", 0, None, Some(r#"{"version":1,"adjustments":[],"label":"pink"}"#)).get("label").is_none());
        assert_eq!((out["rating"].as_u64(), out["flag"].as_str()), (Some(3), Some("reject")));
        let snap = r#"{"version":1,"adjustments":[],"snapshots":[{"name":"Before","at":1,"look":{"version":1,"adjustments":[]}}]}"#;
        let out: Value = serde_json::from_str(&with_adjustment(Some(snap), &json!({ "name": "Warm" })).unwrap()).unwrap();
        assert_eq!(out["snapshots"][0]["name"], "Before", "snapshots stay");
        let made: Value = serde_json::from_str(&with_adjustment(Some(r#"{"version":1,"adjustments":[],"made":{"words":"a kite","cost":0.03}}"#), &json!({ "name": "Warm" })).unwrap()).unwrap();
        assert_eq!(made["made"], json!({ "words": "a kite", "cost": 0.03 }), "what a picture was made from stays");
        let lensed = r#"{"version":1,"adjustments":[],"lens":{"distortion":20,"vignette":0,"midpoint":50,"vertical":0,"horizontal":0}}"#;
        assert!(marks_of(Some(lensed)).0, "lens corrections are edits");
        assert!(!marks_of(Some(r#"{"version":1,"adjustments":[],"lens":{"midpoint":80}}"#)).0);
        let out: Value = serde_json::from_str(&with_adjustment(Some(lensed), &json!({ "name": "Warm" })).unwrap()).unwrap();
        assert_eq!(out["lens"]["distortion"], 20, "lens corrections stay");

        let dir = tempfile::tempdir().unwrap();
        let photos = Photos::new(dir.path());
        photos.create_album("Lisbon").unwrap();
        photos.add("Lisbon", "a.png", &base64_encode(b"\x89PNG fake")).unwrap();
        photos.save_edits("Lisbon/a.png", r#"{"version":1,"adjustments":[],"rating":5}"#, None).unwrap();
        let a = &photos.albums().unwrap()[0]["photos"][0];
        assert_eq!((a["edited"].as_bool(), a["rating"].as_u64(), a.get("flag")), (Some(false), Some(5), None));
    }

    /// An 8 × 6 JPEG with the EXIF a camera writes: a FUJIFILM X-T5, 2025-07-14 18:22:05, f/2.8, 1/250 s, ISO 200, 35 mm.
    const EXIF_JPEG: &str = "/9j/4AAQSkZJRgABAQAAAQABAAD/4QDSRXhpZgAATU0AKgAAAAgAAwEPAAIAAAAJAAAAMgEQAAIAAAAFAAAAPIdpAAQAAAABAAAAQgAAAABGVUpJRklMTQAAWC1UNQAAAAaCmgAFAAAAAQAAAJCCnQAFAAAAAQAAAJiIJwADAAAAAQDIAACQAwACAAAAFAAAAKCSCgAFAAAAAQAAALSkNAACAAAADQAAALwAAAAAAAAAAQAAAPoAAAAOAAAABTIwMjU6MDc6MTQgMTg6MjI6MDUAAAAAIwAAAAFYRjM1bW1GMS40IFIAAP/bAEMABgQFBgUEBgYFBgcHBggKEAoKCQkKFA4PDBAXFBgYFxQWFhodJR8aGyMcFhYgLCAjJicpKikZHy0wLSgwJSgpKP/bAEMBBwcHCggKEwoKEygaFhooKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKP/AABEIAAYACAMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgv/xAC1EAACAQMDAgQDBQUEBAAAAX0BAgMABBEFEiExQQYTUWEHInEUMoGRoQgjQrHBFVLR8CQzYnKCCQoWFxgZGiUmJygpKjQ1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4eLj5OXm5+jp6vHy8/T19vf4+fr/xAAfAQADAQEBAQEBAQEBAAAAAAAAAQIDBAUGBwgJCgv/xAC1EQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/AJaKKK+rPnT/2Q==";

    #[test]
    fn when_and_how_a_photo_was_taken_is_read_from_it_and_a_picture_without_says_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let photos = Photos::new(dir.path());
        photos.create_album("Lisbon").unwrap();
        fs::write(dir.path().join("photos/Lisbon/a.jpg"), base64_decode(EXIF_JPEG).unwrap()).unwrap();
        fs::write(dir.path().join("photos/Lisbon/b.png"), b"not a picture").unwrap();
        let read = photos.read("Lisbon/a.jpg").unwrap();
        assert_eq!(read["info"], json!({ "taken": "2025-07-14T18:22:05", "camera": "FUJIFILM X-T5", "lens": "XF35mmF1.4 R", "fNumber": 2.8, "exposure": 0.004, "iso": 200.0, "focal": 35.0 }));
        assert_eq!(photos.read("Lisbon/b.png").unwrap()["info"], json!({}));
        let list = photos.albums().unwrap()[0]["photos"].clone();
        assert_eq!(list[0]["taken"], "2025-07-14T18:22:05");
        assert!(list[1].get("taken").is_none());
        assert_eq!(taken_of("0000:00:00 00:00:00"), None);
        assert_eq!(taken_of("2024:01:02 03:04:05"), Some("2024-01-02T03:04:05".to_owned()));
    }

    #[test]
    fn people_named_in_a_photo_are_listed_once_each_kept_by_a_look_and_are_not_edits() {
        let dir = tempfile::tempdir().unwrap();
        let photos = Photos::new(dir.path());
        photos.create_album("Lisbon").unwrap();
        fs::write(dir.path().join("photos/Lisbon/a.png"), b"x").unwrap();
        let text = r#"{"version":1,"adjustments":[],"people":[{"name":"Ana  Silva","x":0.1,"y":0.1,"w":0.2,"h":0.3},{"name":"","x":0.5,"y":0.1,"w":0.2,"h":0.3},{"name":"ana silva","x":0.7,"y":0.1,"w":0.1,"h":0.1}]}"#;
        photos.save_edits("Lisbon/a.png", text, None).unwrap();
        let list = photos.albums().unwrap()[0]["photos"].clone();
        assert_eq!(list[0]["people"], json!(["Ana Silva"]));
        assert_eq!(list[0]["edited"], json!(false));
        let out: Value = serde_json::from_str(&with_adjustment(Some(text), &json!({ "name": "Warm", "warmth": 10 })).unwrap()).unwrap();
        assert_eq!(out["people"].as_array().unwrap().len(), 3, "a look given by Mobius keeps them");
        let none: Value = serde_json::from_str(&with_adjustment(Some(r#"{"version":1,"adjustments":[],"people":[]}"#), &json!({ "name": "Warm", "warmth": 10 })).unwrap()).unwrap();
        assert_eq!(none["people"], json!([]), "looked for and none found stays so");
    }

    #[test]
    fn keywords_are_listed_cleaned_and_kept_but_are_not_edits() {
        let long = "x".repeat(60);
        let text = format!(r#"{{"version":1,"adjustments":[],"keywords":["  Beach ", "beach", "golden   hour", "", 3, "{long}"]}}"#);
        let (edited, _, _, keywords) = marks_of(Some(&text));
        assert!(!edited);
        assert_eq!(keywords, vec!["Beach".to_owned(), "golden hour".to_owned(), "x".repeat(40)]);
        let out: Value = serde_json::from_str(&with_adjustment(Some(&text), &json!({ "name": "Warm" })).unwrap()).unwrap();
        assert_eq!(out["keywords"], json!(["Beach", "golden hour", "x".repeat(40)]), "a look given by Mobius keeps them");

        let dir = tempfile::tempdir().unwrap();
        let photos = Photos::new(dir.path());
        photos.create_album("Lisbon").unwrap();
        photos.add("Lisbon", "a.png", &base64_encode(b"\x89PNG fake")).unwrap();
        photos.add("Lisbon", "b.png", &base64_encode(b"\x89PNG fake")).unwrap();
        photos.save_edits("Lisbon/a.png", r#"{"version":1,"adjustments":[],"keywords":["tram"]}"#, None).unwrap();
        let list = &photos.albums().unwrap()[0]["photos"];
        assert_eq!(list[0]["keywords"], json!(["tram"]));
        assert!(list[1].get("keywords").is_none(), "a photo with none lists none");
    }

    #[test]
    fn base64_goes_both_ways() {
        for bytes in [&b""[..], b"f", b"fo", b"foo", b"foob", b"fooba", b"foobar", &[0, 255, 128, 7]] {
            assert_eq!(base64_decode(&base64_encode(bytes)).unwrap(), bytes);
        }
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert!(base64_decode("@@").is_err());
    }

    #[test]
    fn albums_photos_and_edits_beside_them() {
        let dir = tempfile::tempdir().unwrap();
        let photos = Photos::new(dir.path());
        assert_eq!(photos.create_album("Lisbon").unwrap()["name"], "Lisbon");
        let png = base64_encode(b"\x89PNG fake");
        assert_eq!(photos.add("Lisbon", "coast.png", &png).unwrap()["path"], "Lisbon/coast.png");
        assert_eq!(photos.add("Lisbon", "coast.png", &png).unwrap()["path"], "Lisbon/coast 2.png");
        assert!(photos.add("Lisbon", "notes.txt", &png).is_err());
        assert!(photos.add("Nope", "a.png", &png).is_err());
        let read = photos.read("Lisbon/coast.png").unwrap();
        assert!(read["dataUrl"].as_str().unwrap().starts_with("data:image/png;base64,iVBORyBmYWtl"));
        assert_eq!(read["edits"], Value::Null);
        let saved = photos.save_edits("Lisbon/coast.png", "{\"version\":1,\"adjustments\":[]}", None).unwrap();
        assert!(photos.save_edits("Lisbon/coast.png", "{}", None).is_err(), "edits made since are not overwritten");
        photos.save_edits("Lisbon/coast.png", r#"{"version":1,"adjustments":[{"id":"a1","warmth":10}]}"#, saved["editsModified"].as_u64()).unwrap();
        let albums = photos.albums().unwrap();
        assert_eq!(albums[0]["photos"].as_array().unwrap().len(), 2);
        let coast = albums[0]["photos"].as_array().unwrap().iter().find(|p| p["name"] == "coast.png").unwrap();
        assert_eq!(coast["edited"], true);
        assert_eq!(photos.export("Lisbon/coast.png", &base64_encode(b"jpeg"), None).unwrap()["path"], "Lisbon/coast edited.jpg");
        assert_eq!(photos.export("Lisbon/coast.png", &base64_encode(b"png"), Some("png")).unwrap()["path"], "Lisbon/coast edited.png");
        assert_eq!(photos.export("Lisbon/coast.png", &base64_encode(b"webp"), Some("webp")).unwrap()["path"], "Lisbon/coast edited.webp");
        assert!(photos.export("Lisbon/coast.png", &base64_encode(b"x"), Some("exe")).is_err());
        // Into a folder of the person's: named the same, and never over what is there.
        let out = tempfile::tempdir().unwrap();
        assert_eq!(photos.export_to("Lisbon/coast.png", &base64_encode(b"one"), None, out.path()).unwrap(), "coast edited.jpg");
        assert_eq!(photos.export_to("Lisbon/coast.png", &base64_encode(b"two"), None, out.path()).unwrap(), "coast edited 2.jpg");
        assert_eq!(fs::read(out.path().join("coast edited.jpg")).unwrap(), b"one");
        assert!(photos.export_to("Lisbon/coast.png", &base64_encode(b"x"), Some("exe"), out.path()).is_err());
        assert!(photos.export_to("Lisbon/coast.png", &base64_encode(b"x"), None, &out.path().join("gone")).is_err());
        for bad in ["../x.png", "Lisbon/../x.png", "Lisbon/a.txt", "x.png", "Lisbon/sub/x.png"] {
            assert!(photos.read(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn photos_are_renamed_moved_deleted_and_recovered_with_their_edits() {
        let dir = tempfile::tempdir().unwrap();
        let photos = Photos::new(dir.path());
        photos.create_album("Lisbon").unwrap();
        photos.create_album("Porto").unwrap();
        let png = base64_encode(b"\x89PNG fake");
        photos.add("Lisbon", "coast.png", &png).unwrap();
        photos.add("Lisbon", "tram.png", &png).unwrap();
        photos.save_edits("Lisbon/coast.png", "{}", None).unwrap();

        assert_eq!(photos.rename("Lisbon/coast.png", "Shore").unwrap()["path"], "Lisbon/Shore.png");
        assert_eq!(photos.rename("Lisbon/Shore.png", "tram").unwrap()["path"], "Lisbon/tram 2.png", "a name taken gets a number");
        assert!(photos.read("Lisbon/tram 2.png").unwrap()["edits"].is_string(), "the edits go with it");
        assert_eq!(photos.rename("Lisbon/tram 2.png", "../x").unwrap()["path"], "Lisbon/x.png", "a name never leaves its album");
        photos.rename("Lisbon/x.png", "tram 2.png").unwrap();

        assert_eq!(photos.move_to("Lisbon/tram 2.png", "Porto").unwrap()["path"], "Porto/tram 2.png");
        assert!(photos.read("Porto/tram 2.png").unwrap()["edits"].is_string());
        assert!(photos.move_to("Porto/tram 2.png", "Nope").is_err());
        assert!(photos.move_to("Porto/tram 2.png", ".deleted").is_err());

        assert_eq!(photos.delete("Porto/tram 2.png").unwrap()["deleted"], "Porto/tram 2.png");
        assert!(photos.read("Porto/tram 2.png").is_err());
        let gone = photos.deleted().unwrap();
        assert_eq!(gone[0]["album"], "Porto");
        assert!(photos.read_deleted("Porto/tram 2.png").unwrap()["edits"].is_string());
        assert_eq!(photos.albums().unwrap().as_array().unwrap().len(), 2, "Recently Deleted is not an album");

        assert_eq!(photos.delete_album("Porto").unwrap()["deleted"], 0);
        assert_eq!(photos.recover("Porto/tram 2.png").unwrap()["path"], "Porto/tram 2.png", "the album is made again");
        assert!(photos.read("Porto/tram 2.png").unwrap()["edits"].is_string());

        assert_eq!(photos.rename_album("Porto", "Lisbon").unwrap()["name"], "Lisbon 2");
        std::fs::write(dir.path().join("photos/Lisbon/notes.txt"), "x").unwrap();
        assert!(photos.delete_album("Lisbon").is_err(), "other files keep the album");
        assert_eq!(photos.delete_album("Lisbon 2").unwrap()["deleted"], 1);
        assert_eq!(photos.deleted().unwrap().as_array().unwrap().len(), 1);
        photos.empty_deleted().unwrap();
        assert_eq!(photos.deleted().unwrap().as_array().unwrap().len(), 0);
    }

    #[test]
    fn a_copy_is_the_same_picture_with_edits_of_its_own() {
        let dir = tempfile::tempdir().unwrap();
        let photos = Photos::new(dir.path());
        photos.create_album("Lisbon").unwrap();
        photos.create_album("Porto").unwrap();
        let png = base64_encode(b"\x89PNG fake");
        photos.add("Lisbon", "coast.png", &png).unwrap();
        photos.save_edits("Lisbon/coast.png", r#"{"version":1,"rating":3,"adjustments":[{"id":"a1","warmth":10}]}"#, None).unwrap();

        assert_eq!(photos.duplicate("Lisbon/coast.png").unwrap()["path"], "Lisbon/coast.png~1");
        assert_eq!(photos.duplicate("Lisbon/coast.png~1").unwrap()["path"], "Lisbon/coast.png~2", "a copy of a copy is the photo's next");
        let copy = photos.read("Lisbon/coast.png~1").unwrap();
        assert_eq!(copy["dataUrl"], photos.read("Lisbon/coast.png").unwrap()["dataUrl"]);
        assert!(copy["edits"].as_str().unwrap().contains("warmth"), "it starts with the photo's edits");
        photos.save_edits("Lisbon/coast.png~1", r#"{"version":1,"adjustments":[]}"#, copy["editsModified"].as_u64()).unwrap();
        assert!(photos.read("Lisbon/coast.png").unwrap()["edits"].as_str().unwrap().contains("warmth"), "the photo keeps its own");
        let listed: Vec<Value> = photos.albums().unwrap()[0]["photos"].as_array().unwrap().clone();
        assert_eq!(listed.iter().map(|p| p["path"].as_str().unwrap()).collect::<Vec<_>>(), ["Lisbon/coast.png", "Lisbon/coast.png~1", "Lisbon/coast.png~2"]);
        assert_eq!(listed[1]["name"], "coast.png (copy 1)");
        assert_eq!(listed[1]["copy"], 1);
        assert_eq!(listed[1]["edited"], false);
        assert_eq!(listed[2]["rating"], 3);
        assert!(photos.read("Lisbon/coast.png~3").is_err(), "a copy not made is not there");
        assert!(photos.save_edits("Lisbon/coast.png~3", "{}", None).is_err());
        assert!(photos.rename("Lisbon/coast.png~1", "x").is_err());
        assert!(photos.move_to("Lisbon/coast.png~1", "Porto").is_err());
        assert_eq!(photos.export("Lisbon/coast.png~2", &base64_encode(b"jpeg"), None).unwrap()["path"], "Lisbon/coast copy 2 edited.jpg");

        // The photo's copies go with it.
        assert_eq!(photos.rename("Lisbon/coast.png", "Shore").unwrap()["path"], "Lisbon/Shore.png");
        assert_eq!(photos.move_to("Lisbon/Shore.png", "Porto").unwrap()["path"], "Porto/Shore.png");
        assert!(photos.read("Porto/Shore.png~2").unwrap()["edits"].as_str().unwrap().contains("warmth"));

        // A copy deleted waits as a photo of its own; the photo deleted takes its copies.
        assert_eq!(photos.delete("Porto/Shore.png~1").unwrap()["deleted"], "Porto/Shore copy 1.png");
        assert!(photos.read("Porto/Shore.png~1").is_err());
        assert_eq!(photos.recover("Porto/Shore copy 1.png").unwrap()["path"], "Porto/Shore copy 1.png");
        photos.delete("Porto/Shore.png").unwrap();
        assert_eq!(photos.deleted().unwrap().as_array().unwrap().len(), 2, "the photo and its copy 2");
        assert_eq!(photos.recover("Porto/Shore.png").unwrap()["path"], "Porto/Shore.png");
        assert!(photos.read("Porto/Shore.png~2").is_ok());
        assert_eq!(photos.delete_album("Porto").unwrap()["deleted"], 2, "a copy's edits never keep an album");

        // A file named like a copy is not a photo.
        std::fs::write(dir.path().join("photos/Lisbon/odd.png~1"), "x").unwrap();
        assert!(photos.albums().unwrap()[0]["photos"].as_array().unwrap().iter().all(|p| !p["path"].as_str().unwrap().contains("odd")));
    }

    #[test]
    fn a_raw_file_is_listed_and_shows_the_jpeg_inside_it_unchanged() {
        let dir = tempfile::tempdir().unwrap();
        let photos = Photos::new(dir.path());
        photos.create_album("Lisbon").unwrap();
        // A baseline JPEG 64 × 48 inside some "sensor data".
        let mut jpeg = vec![0xFF, 0xD8, 0xFF, 0xDB, 0x00, 0x43, 0x00];
        jpeg.extend([1u8; 64]);
        jpeg.extend([0xFF, 0xC0, 0x00, 0x11, 0x08, 0, 48, 0, 64, 0x03, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
        jpeg.extend([0xFF, 0xDA, 0x00, 0x0C, 0x03, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3F, 0, 0x12, 0xFF, 0xD9]);
        let mut raw = b"II*\0 sensor ".to_vec();
        raw.extend(&jpeg);
        raw.extend(b" more sensor data");
        assert_eq!(photos.add("Lisbon", "DSC_0042.NEF", &base64_encode(&raw)).unwrap()["path"], "Lisbon/DSC_0042.NEF");
        assert_eq!(photos.albums().unwrap()[0]["photos"][0]["name"], "DSC_0042.NEF");
        let read = photos.read_as("Lisbon/DSC_0042.NEF", true).unwrap();
        assert_eq!(read["raw"], true);
        assert_eq!(read["dataUrl"], format!("data:image/jpeg;base64,{}", base64_encode(&jpeg)));
        assert_eq!(std::fs::read(dir.path().join("photos/Lisbon/DSC_0042.NEF")).unwrap(), raw, "the raw file is never changed");
        photos.save_edits("Lisbon/DSC_0042.NEF", r#"{"version":1,"adjustments":[]}"#, None).unwrap();
        assert_eq!(photos.export("Lisbon/DSC_0042.NEF", &base64_encode(b"jpeg"), None).unwrap()["path"], "Lisbon/DSC_0042 edited.jpg");
        photos.add("Lisbon", "empty.dng", &base64_encode(b"II*\0 nothing to show")).unwrap();
        assert!(photos.read("Lisbon/empty.dng").is_err());
    }

    #[test]
    fn smart_albums_are_kept_in_one_hidden_file() {
        let dir = tempfile::tempdir().unwrap();
        let photos = Photos::new(dir.path());
        assert_eq!(photos.smart_albums().unwrap()["text"], "[]");
        let text = r#"[{"name":"Best","match":"all","rules":[{"field":"rating","value":"4"}]}]"#;
        photos.save_smart_albums(text).unwrap();
        assert_eq!(photos.smart_albums().unwrap()["text"], text);
        assert!(photos.save_smart_albums("{}").is_err());
        assert!(photos.save_smart_albums("not json").is_err());
        assert_eq!(photos.albums().unwrap().as_array().unwrap().len(), 0, "the file is no album");
    }
}
