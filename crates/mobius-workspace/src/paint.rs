//! Paint (docs/design/paint.md): pictures made of layers, each kept as an OpenRaster file (`.ora`) in `canvas/` (`paint/` before the app was renamed Canvas), the
//! open format Krita, MyPaint and GIMP read. An OpenRaster file is a zip: `mimetype` first and stored, `stack.xml`
//! naming the layers top first, a PNG per layer under `data/`, the picture flattened as `mergedimage.png` and a small
//! `Thumbnails/thumbnail.png`. The window draws and encodes the PNGs; this side only packs and unpacks them.

use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::UNIX_EPOCH;

use serde_json::{Value, json};

use crate::notes::file_name_for;
use crate::photos::{base64_decode, base64_encode};

type Res<T> = Result<T, String>;

pub const FOLDER: &str = "canvas";
/// Where pictures were kept before Paint was renamed Canvas (2026-12-07): moved to FOLDER the first time.
const OLD_FOLDER: &str = "paint";
const EXT: &str = "ora";
const MIMETYPE: &str = "image/openraster";
/// The largest picture, a side, in pixels; and the most layers one picture holds.
pub const MAX_SIDE: u64 = 8192;
pub const MAX_LAYERS: usize = 100;
/// A drawing on several frames (a mouth) is a layer for each, all with one PNG: this many layers in all.
const MAX_PLACES: usize = 1000;
/// The largest file read or written.
const MAX_FILE: u64 = 1024 * 1024 * 1024;
/// The largest part of a file read for its size alone (stack.xml).
const MAX_STACK: u64 = 1024 * 1024;
/// The furthest frame a drawing can be at, and the longest it can be held (paint-timeline.ts has the same).
const MAX_FRAMES: u64 = 9999;
const DELETED: &str = ".deleted";

/// The blend modes Paint draws, as OpenRaster names them (`svg:` plus the canvas's own word).
pub const BLENDS: [&str; 16] = [
    "src-over", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference", "exclusion", "hue", "saturation",
    "color", "luminosity",
];

fn modified_ms(path: &Path) -> u64 {
    fs::metadata(path).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

pub(crate) fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;")
}
fn unescape(text: &str) -> String {
    text.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")
}

/// The attributes of each `<tag …>` in `xml`, in order: enough of XML for stack.xml, which holds only attributes.
fn tags<'a>(xml: &'a str, tag: &str) -> Vec<Vec<(&'a str, String)>> {
    let open = format!("<{tag}");
    let mut out = Vec::new();
    let mut rest = xml;
    while let Some(at) = rest.find(&open) {
        let after = &rest[at + open.len()..];
        // `<layer` but not `<layers`.
        if !after.starts_with(|c: char| c.is_whitespace() || c == '/' || c == '>') {
            rest = after;
            continue;
        }
        let end = after.find('>').unwrap_or(after.len());
        let mut attrs = Vec::new();
        let mut body = &after[..end];
        while let Some(eq) = body.find('=') {
            let name = body[..eq].trim().trim_start_matches('/').trim();
            let value = body[eq + 1..].trim_start();
            let Some(quote) = value.chars().next().filter(|c| *c == '"' || *c == '\'') else { break };
            let Some(close) = value[1..].find(quote) else { break };
            attrs.push((name, unescape(&value[1..1 + close])));
            body = &value[close + 2..];
        }
        out.push(attrs);
        rest = &after[end..];
    }
    out
}
fn attr<'a>(attrs: &'a [(&str, String)], name: &str) -> Option<&'a str> {
    attrs.iter().find(|(n, _)| *n == name).map(|(_, v)| v.as_str())
}

/// For each `<layer` of a stack.xml, in order: the group it is in, as the attributes of its outermost `<stack>` below
/// the picture's own (OpenRaster's layer groups; a group inside a group counts as the outer one), and that group's
/// number, counted from 1 in the order groups open.
pub(crate) fn layer_groups<'a>(xml: &'a str) -> Vec<Option<(usize, Vec<(&'a str, String)>)>> {
    let mut out = Vec::new();
    // The stacks open now: the picture's own first.
    let mut open: Vec<Option<(usize, Vec<(&'a str, String)>)>> = Vec::new();
    let mut count = 0;
    let mut at = 0;
    while let Some(lt) = xml[at..].find('<') {
        let from = at + lt;
        let rest = &xml[from + 1..];
        let end = rest.find('>').map_or(xml.len(), |e| from + 1 + e + 1);
        let word = |w: &str| rest.starts_with(w) && rest[w.len()..].starts_with(|c: char| c.is_whitespace() || c == '/' || c == '>');
        if word("/stack") {
            open.pop();
        } else if word("stack") {
            let attrs = tags(&xml[from..end], "stack").into_iter().next().unwrap_or_default();
            let closed = xml[..end].ends_with("/>");
            if !closed {
                let group = if open.is_empty() {
                    None
                } else if let Some(Some(outer)) = open.get(1) {
                    Some(outer.clone())
                } else {
                    count += 1;
                    Some((count, attrs))
                };
                open.push(group);
            }
        } else if word("layer") {
            out.push(open.get(1).cloned().flatten());
        }
        at = end.max(from + 1);
    }
    out
}

/// When a drawing shows (`mobius:cel="25 2"`): its first frame, from 1, and how many frames it is held for. None when it
/// says no such thing, and the layer is a still one.
fn cel_of(text: &str) -> Option<(u64, u64)> {
    let mut parts = text.split(' ').map(|p| p.parse::<u64>().ok().filter(|n| (1..=MAX_FRAMES).contains(n)));
    let cel = (parts.next()??, parts.next()??);
    parts.next().is_none().then_some(cel)
}

/// The size a stack.xml gives its picture.
fn size_of(stack: &str) -> Option<(u64, u64)> {
    let image = tags(stack, "image").into_iter().next()?;
    Some((attr(&image, "w")?.parse().ok()?, attr(&image, "h")?.parse().ok()?))
}

/// The most a drawing's lines take in the file, as text.
const MAX_MARKS: u64 = 8 * 1024 * 1024;
/// The most sounds an animation has, and how large each may be.
const MAX_SOUNDS: usize = 8;
/// The mouths, eyes and brows Paint puts on frames to follow a voice (paint-mouths.ts).
const POSES: [&str; 10] = ["mbp", "ah", "ee", "oh", "oo", "fv", "lth", "rest", "blink", "brows"];
const MAX_SOUND: u64 = 50 * 1024 * 1024;

/// An animation's sounds as `mobius:sounds` keeps them on the image (JSON: `{ id, name, file, at, from, volume, muted }`,
/// `at` a frame, `from` seconds into the sound), each checked. The sound itself is `data/sound-<id>.<ending>` in the
/// picture; `file` is the name it came with, whose ending says what it is.
fn sounds_of(list: &Value) -> Vec<Value> {
    let mut ids = std::collections::HashSet::new();
    list.as_array().into_iter().flatten().filter_map(|s| {
        let id = s["id"].as_str().filter(|id| (1..=16).contains(&id.len()) && id.chars().all(|c| c.is_ascii_alphanumeric()))?;
        let file: String = s["file"].as_str()?.chars().take(120).collect();
        ending_of(&file)?;
        ids.insert(id.to_owned()).then(|| json!({
            "id": id,
            "name": s["name"].as_str().unwrap_or("Sound").chars().take(80).collect::<String>(),
            "file": file,
            "at": s["at"].as_u64().unwrap_or(1).clamp(1, MAX_FRAMES),
            "from": s["from"].as_f64().filter(|f| f.is_finite()).unwrap_or(0.0).clamp(0.0, 36_000.0),
            "volume": s["volume"].as_f64().filter(|f| f.is_finite()).unwrap_or(1.0).clamp(0.0, 1.0),
            "muted": s["muted"].as_bool() == Some(true),
            "beats": s["beats"].as_bool() != Some(false),
            "said": said_of(&s["said"]),
        }))
    }).take(MAX_SOUNDS).collect()
}
/// What is said in a voice, a phrase at a time (`[from, to, words]`, in seconds): heard, or typed. Null when nothing is known.
fn said_of(list: &Value) -> Value {
    let Some(list) = list.as_array() else { return Value::Null };
    Value::from(list.iter().filter_map(|p| {
        let (from, to) = (p[0].as_f64()?, p[1].as_f64()?);
        let words: String = p[2].as_str()?.chars().take(400).collect();
        (from >= 0.0 && to > from && to <= 36_000.0 && !words.trim().is_empty()).then(|| json!([from, to, words]))
    }).take(1000).collect::<Vec<_>>())
}
/// A sound file's ending, lower case, when it is a plain one.
fn ending_of(file: &str) -> Option<String> {
    let ending = file.rsplit_once('.')?.1.to_ascii_lowercase();
    ((1..=5).contains(&ending.len()) && ending.chars().all(|c| c.is_ascii_alphanumeric())).then_some(ending)
}
fn sound_entry(sound: &Value) -> Option<String> {
    Some(format!("data/sound-{}.{}", sound["id"].as_str()?, ending_of(sound["file"].as_str()?)?))
}

/// How long a stack.xml's animation plays, in seconds; none for a still picture. It is as long as it was set to be, or
/// as its drawings need; a flipbook from before the timeline has a frame for each layer but its background.
fn seconds_of(stack: &str) -> Option<f64> {
    let image = tags(stack, "image").into_iter().next()?;
    let how: Value = serde_json::from_str(attr(&image, "mobius:animation")?).ok()?;
    let layers = tags(stack, "layer");
    let (plain, frames) = if how["hold"].is_null() {
        (8, (layers.len() as u64).saturating_sub(u64::from(how["background"] != json!(false))))
    } else {
        let end = layers.iter().filter_map(|l| cel_of(attr(l, "mobius:cel")?)).map(|(at, hold)| at + hold - 1).max().unwrap_or(0);
        (12, end.max(how["length"].as_u64().unwrap_or(0).min(MAX_FRAMES)))
    };
    let fps = how["fps"].as_u64().unwrap_or(plain).clamp(1, 60);
    Some((frames.max(1) as f64 / fps as f64 * 1000.0).round() / 1000.0)
}

fn read_entry(zip: &mut zip::ZipArchive<fs::File>, name: &str, max: u64) -> Res<Vec<u8>> {
    let entry = zip.by_name(name).map_err(|_| format!("this picture has no {name}"))?;
    if entry.size() > max {
        return Err("this picture is too big".into());
    }
    let mut bytes = Vec::with_capacity(usize::try_from(entry.size()).unwrap_or(0));
    entry.take(max).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    Ok(bytes)
}

fn small_picture(zip: &mut zip::ZipArchive<fs::File>) -> Res<Vec<u8>> {
    read_entry(zip, "Thumbnails/thumbnail.png", 4 * 1024 * 1024).or_else(|_| read_entry(zip, "mergedimage.png", MAX_FILE))
}

/// The small picture (a PNG) an OpenRaster file carries of itself, for Files.
pub fn look_of(path: &Path) -> Option<Vec<u8>> {
    small_picture(&mut zip::ZipArchive::new(fs::File::open(path).ok()?).ok()?).ok()
}

/// A picture's stack, as `Paint::stack` reads it.
pub struct Stack {
    pub name: String,
    pub width: u64,
    pub height: u64,
    pub stack: String,
    pub layers: Vec<Vec<(String, String)>>,
}

pub struct Paint {
    root: PathBuf,
    /// Held while a picture's file is changed, and by a change that first reads it (see `alone`).
    changing: Mutex<()>,
}

impl Paint {
    pub fn new(workspace: impl Into<PathBuf>) -> Paint {
        let workspace = workspace.into();
        let (old, root) = (workspace.join(OLD_FOLDER), workspace.join(FOLDER));
        if old.is_dir() && !root.exists() {
            let _ = fs::rename(&old, &root);
        }
        Paint { root, changing: Mutex::new(()) }
    }

    /// Nothing else reads or changes a picture's file until this is dropped. The window saves while Mobius adds layers:
    /// a save landing between the read and the write would leave the old list of layers with the new file's pictures,
    /// which can't be opened. `read`, `save`, `rename`, `delete` and `recover` take it themselves.
    pub(crate) fn alone(&self) -> MutexGuard<'_, ()> {
        self.changing.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// `name`'s file, when `name` is a plain picture name.
    fn file(&self, name: &str) -> Res<PathBuf> {
        let name = name.trim();
        if name.is_empty() || name != file_name_for(name) || name.starts_with('.') {
            return Err("that picture is not there".into());
        }
        Ok(self.root.join(format!("{name}.{EXT}")))
    }

    fn open(&self, name: &str) -> Res<(PathBuf, zip::ZipArchive<fs::File>)> {
        let path = self.file(name)?;
        let file = fs::File::open(&path).map_err(|_| "that picture is not there".to_owned())?;
        if file.metadata().map(|m| m.len()).unwrap_or(0) > MAX_FILE {
            return Err("this picture is too big".into());
        }
        let zip = zip::ZipArchive::new(file).map_err(|_| "this is not an OpenRaster picture".to_owned())?;
        Ok((path, zip))
    }

    /// Every picture, newest first: its name, size and when it last changed.
    pub fn list(&self) -> Res<Value> {
        let Ok(entries) = fs::read_dir(&self.root) else { return Ok(json!([])) };
        let mut list: Vec<(u64, Value)> = entries
            .flatten()
            .filter_map(|e| {
                let file = e.file_name().to_string_lossy().into_owned();
                let name = file.strip_suffix(&format!(".{EXT}"))?.to_owned();
                if name.starts_with('.') || !e.path().is_file() {
                    return None;
                }
                let modified = modified_ms(&e.path());
                let stack = self.open(&name).ok().and_then(|(_, mut zip)| read_entry(&mut zip, "stack.xml", MAX_STACK).ok());
                let stack = stack.map(|s| String::from_utf8_lossy(&s).into_owned()).unwrap_or_default();
                let size = size_of(&stack);
                let mut info = json!({ "name": name, "modified": modified, "width": size.map(|s| s.0), "height": size.map(|s| s.1) });
                if let Some(seconds) = seconds_of(&stack) {
                    info["animation"] = json!(seconds);
                    if tags(&stack, "image").first().is_some_and(|i| attr(i, "mobius:sounds").is_some()) {
                        info["sound"] = json!(true);
                    }
                }
                Some((modified, info))
            })
            .collect();
        list.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1["name"].as_str().cmp(&b.1["name"].as_str())));
        Ok(Value::Array(list.into_iter().map(|(_, v)| v).collect()))
    }

    /// A name for a new picture: `name`, or `name 2` and so on when that is taken.
    pub fn fresh_name(&self, name: &str) -> String {
        let base = file_name_for(if name.trim().is_empty() { "Untitled picture" } else { name });
        let base = base.trim_start_matches('.').to_owned();
        let mut chosen = base.clone();
        let mut n = 2;
        while self.root.join(format!("{chosen}.{EXT}")).exists() {
            chosen = format!("{base} {n}");
            n += 1;
        }
        chosen
    }

    /// The picture's layers, top first, each with its PNG as base64.
    pub fn read(&self, name: &str) -> Res<Value> {
        let _alone = self.alone();
        let (path, mut zip) = self.open(name)?;
        let stack = String::from_utf8_lossy(&read_entry(&mut zip, "stack.xml", MAX_STACK)?).into_owned();
        let (w, h) = size_of(&stack).ok_or("this picture has no size")?;
        if w == 0 || h == 0 || w > MAX_SIDE || h > MAX_SIDE {
            return Err("Paint opens pictures up to 8192 pixels a side".into());
        }
        let mut layers = Vec::new();
        let mut srcs = std::collections::HashMap::new();
        let groups = layer_groups(&stack);
        for (i, l) in tags(&stack, "layer").into_iter().enumerate().take(MAX_PLACES) {
            let Some(src) = attr(&l, "src") else { continue };
            // A drawing that is there already, on other frames: its picture is sent once.
            let same = srcs.get(src).copied();
            let data = if same.is_some() { Vec::new() } else { read_entry(&mut zip, src, MAX_FILE)? };
            srcs.entry(src.to_owned()).or_insert(layers.len());
            let blend = attr(&l, "composite-op").map_or("src-over", |op| op.trim_start_matches("svg:"));
            let blend = BLENDS.iter().find(|b| **b == blend).copied().unwrap_or(if blend == "plus" { "lighter" } else { "src-over" });
            // A layer mask is Mobius's own (OpenRaster has none): its PNG's alpha is how much of the layer shows.
            let mask = match attr(&l, "mobius:mask") {
                Some(m) => Some(base64_encode(&read_entry(&mut zip, m, MAX_FILE)?)),
                None => None,
            };
            let mut layer = json!({
                "name": attr(&l, "name").unwrap_or("Layer"),
                "x": attr(&l, "x").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0),
                "y": attr(&l, "y").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0),
                "opacity": attr(&l, "opacity").and_then(|v| v.parse::<f64>().ok()).unwrap_or(1.0).clamp(0.0, 1.0),
                "visible": attr(&l, "visibility") != Some("hidden"),
                "locked": attr(&l, "edit-locked") == Some("true"),
                "blend": blend,
                "data": base64_encode(&data),
            });
            if let Some(same) = same {
                layer["same"] = json!(same);
            }
            // Which mouth it is, for mouths that follow a voice (Mobius's own).
            if let Some(pose) = attr(&l, "mobius:mouth").filter(|p| POSES.contains(p)) {
                layer["pose"] = json!(pose);
            }
            // A text layer keeps its words (Mobius's own; other apps see its pixels).
            if let Some(text) = attr(&l, "mobius:text") {
                layer["text"] = json!(text);
            }
            // An adjustment layer's settings, and a layer clipped to the one below it (Mobius's own too).
            if let Some(adjust) = attr(&l, "mobius:adjust") {
                layer["adjust"] = json!(adjust);
            }
            // A drop shadow and outline (Mobius's own; other apps see the layer plain).
            if let Some(style) = attr(&l, "mobius:style") {
                layer["style"] = json!(style);
            }
            if attr(&l, "mobius:clip") == Some("true") {
                layer["clip"] = json!(true);
            }
            // Added by Mobius and not kept yet: Paint shows it dashed.
            if let Some(token) = attr(&l, "mobius:proposed").filter(|t| !t.is_empty() && t.len() <= 64) {
                layer["proposed"] = json!(token);
            }
            // The reference layer: the paint bucket and magic wand read its lines (Mobius's own).
            if attr(&l, "mobius:reference") == Some("true") {
                layer["reference"] = json!(true);
            }
            if let Some((at, hold)) = attr(&l, "mobius:cel").and_then(cel_of) {
                layer["cel"] = json!({ "at": at, "hold": hold });
            }
            // One that can't be read is only missed by in-between drawings: the picture still opens.
            if let Some(marks) = attr(&l, "mobius:marks").and_then(|m| read_entry(&mut zip, m, MAX_MARKS).ok()).and_then(|b| String::from_utf8(b).ok()) {
                layer["marks"] = json!(marks);
            }
            // A layer group (OpenRaster's nested stack): its name, whether it shows, its opacity, and whether its
            // layers are folded away in the list.
            if let Some(Some((n, g))) = groups.get(i) {
                layer["group"] = json!({
                    "id": format!("g{n}"),
                    "name": attr(g, "name").unwrap_or("Group").chars().take(120).collect::<String>(),
                    "visible": attr(g, "visibility") != Some("hidden"),
                    "opacity": attr(g, "opacity").and_then(|v| v.parse::<f64>().ok()).unwrap_or(1.0).clamp(0.0, 1.0),
                    "closed": attr(g, "mobius:closed") == Some("true"),
                });
            }
            if let Some(mask) = mask {
                layer["mask"] = json!(mask);
                layer["maskOff"] = json!(attr(&l, "mobius:mask-off") == Some("true"));
            }
            layers.push(layer);
        }
        let mut doc = json!({ "ok": true, "name": name.trim(), "width": w, "height": h, "modified": modified_ms(&path), "layers": layers });
        // A picture opened from Photo (Edit in Paint) remembers the photo, and the picture it saved back beside it.
        if let Some(image) = tags(&stack, "image").into_iter().next() {
            if let Some(source) = attr(&image, "mobius:source") {
                doc["source"] = json!(source);
            }
            if let Some(saved) = attr(&image, "mobius:saved-to") {
                doc["savedTo"] = json!(saved);
            }
            // Animation (Mobius's own): its frames per second, length, onion skin and looping.
            if let Some(anim) = attr(&image, "mobius:animation").filter(|t| t.len() <= 256) {
                doc["animation"] = json!(anim);
            }
            let mut sounds = attr(&image, "mobius:sounds").and_then(|s| serde_json::from_str(s).ok()).map(|s| sounds_of(&s)).unwrap_or_default();
            // How large each is, so one read before is known to be the same.
            for s in &mut sounds {
                let bytes = sound_entry(s).and_then(|e| zip.by_name(&e).ok().map(|f| f.size()));
                s["bytes"] = json!(bytes);
            }
            if !sounds.is_empty() {
                doc["sounds"] = json!(sounds);
            }
        }
        Ok(doc)
    }

    /// The picture's stack as written (for Mobius's tools): its size, `stack.xml` and each layer's attributes, top
    /// first.
    pub fn stack(&self, name: &str) -> Res<Stack> {
        let (_, mut zip) = self.open(name)?;
        let stack = String::from_utf8_lossy(&read_entry(&mut zip, "stack.xml", MAX_STACK)?).into_owned();
        let (width, height) = size_of(&stack).ok_or("this picture has no size")?;
        let layers = tags(&stack, "layer").into_iter().map(|l| l.into_iter().map(|(k, v)| (k.to_owned(), v)).collect()).collect();
        Ok(Stack { name: name.trim().to_owned(), width, height, stack, layers })
    }

    /// The picture with `stack` in place of its `stack.xml` and `added` files put in, every other file copied as it
    /// is. Written beside and moved into place, as `save` does. The caller holds `alone` from when it read `stack`.
    pub(crate) fn rewrite(&self, name: &str, stack: &str, added: &[(&str, &[u8])]) -> Res<()> {
        let (path, mut zip) = self.open(name)?;
        let part = path.with_extension("ora.part");
        let written = (|| -> Res<()> {
            let z = |e: zip::result::ZipError| e.to_string();
            let mut out = zip::ZipWriter::new(fs::File::create(&part).map_err(|e| e.to_string())?);
            let stored = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
            let deflated = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
            for i in 0..zip.len() {
                let file = zip.by_index_raw(i).map_err(z)?;
                if file.name() == "stack.xml" {
                    drop(file);
                    out.start_file("stack.xml", deflated).map_err(z)?;
                    out.write_all(stack.as_bytes()).map_err(|e| e.to_string())?;
                    for (src, data) in added {
                        out.start_file(*src, stored).map_err(z)?;
                        out.write_all(data).map_err(|e| e.to_string())?;
                    }
                } else if !added.iter().any(|(src, _)| *src == file.name()) {
                    out.raw_copy_file(file).map_err(z)?;
                }
            }
            out.finish().map_err(z)?;
            Ok(())
        })();
        if let Err(e) = written {
            let _ = fs::remove_file(&part);
            return Err(e);
        }
        fs::rename(&part, &path).map_err(|e| e.to_string())
    }

    /// The bytes of sound `id` in the picture's animation, and the name it came with.
    pub fn sound(&self, name: &str, id: &str) -> Res<(Vec<u8>, String)> {
        let (_, mut zip) = self.open(name)?;
        let stack = String::from_utf8_lossy(&read_entry(&mut zip, "stack.xml", MAX_STACK)?).into_owned();
        let kept = tags(&stack, "image").first().and_then(|i| attr(i, "mobius:sounds").and_then(|s| serde_json::from_str(s).ok())).map(|s| sounds_of(&s)).unwrap_or_default();
        let sound = kept.iter().find(|s| s["id"] == id).ok_or("that sound is not in the picture")?;
        let bytes = read_entry(&mut zip, &sound_entry(sound).ok_or("that sound is not in the picture")?, MAX_SOUND)?;
        Ok((bytes, sound["file"].as_str().unwrap_or("sound").to_owned()))
    }

    /// The picture's thumbnail (`Thumbnails/thumbnail.png`), as base64.
    pub fn thumbnail(&self, name: &str) -> Res<Value> {
        let (_, mut zip) = self.open(name)?;
        let data = small_picture(&mut zip)?;
        Ok(json!({ "ok": true, "data": base64_encode(&data) }))
    }

    /// Keeps the picture `doc` (`{ width, height, layers: [{ name, x, y, opacity, visible, locked, blend, data }],
    /// merged, thumbnail }`, layers top first, PNGs as base64) as `name`. `base` is when the window read it: a file
    /// changed since then is not written over. Written beside and then moved into place, so a picture is never half
    /// written.
    pub fn save(&self, name: &str, doc: &Value, base: Option<u64>) -> Res<Value> {
        let _turn = crate::saving::turn();
        let _alone = self.alone();
        let path = self.file(name)?;
        if let Some(base) = base
            && path.exists()
            && modified_ms(&path) != base
        {
            return Err("changed elsewhere".into());
        }
        let (Some(w), Some(h)) = (doc["width"].as_u64(), doc["height"].as_u64()) else { return Err("a picture needs its size".into()) };
        if w == 0 || h == 0 || w > MAX_SIDE || h > MAX_SIDE {
            return Err("Paint keeps pictures up to 8192 pixels a side".into());
        }
        let layers = doc["layers"].as_array().ok_or("a picture needs its layers")?;
        if layers.is_empty() || layers.len() > MAX_PLACES || layers.iter().filter(|l| l["same"].is_null()).count() > MAX_LAYERS {
            return Err("a picture has 1 to 100 layers".into());
        }
        // One that is the same drawing as another names that one, which comes before it and has the picture.
        let drawn_at = |i: usize| layers[i]["same"].as_u64().map_or(Some(i), |j| usize::try_from(j).ok().filter(|j| *j < i && layers[*j]["same"].is_null()));
        if (0..layers.len()).any(|i| drawn_at(i).is_none()) {
            return Err("a layer names a drawing that is not there".into());
        }
        // Its sounds: new ones come with their bytes (`data`); the others are taken over from the file as it is.
        let sounds = sounds_of(&doc["sounds"]);
        let sent = |id: &Value| doc["sounds"].as_array().and_then(|a| a.iter().find(|s| s["id"] == *id)).and_then(|s| s["data"].as_str());
        let mut had = if sounds.iter().any(|s| sent(&s["id"]).is_none()) { self.open(name).ok().map(|(_, zip)| zip) } else { None };
        for s in &sounds {
            let there = match sent(&s["id"]) {
                Some(data) => data.len() as u64 / 4 * 3 <= MAX_SOUND + 3,
                None => sound_entry(s).is_some_and(|e| had.as_mut().is_some_and(|zip| zip.by_name(&e).is_ok())),
            };
            if !there {
                return Err(if sent(&s["id"]).is_some() { "a sound can be up to 50 MB" } else { "a sound is not in the file yet" }.into());
            }
        }
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        let part = path.with_extension("ora.part");
        let written = (|| -> Res<()> {
            let file = fs::File::create(&part).map_err(|e| e.to_string())?;
            let mut zip = zip::ZipWriter::new(file);
            let stored = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
            let deflated = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
            let z = |e: zip::result::ZipError| e.to_string();
            zip.start_file("mimetype", stored).map_err(z)?;
            zip.write_all(MIMETYPE.as_bytes()).map_err(|e| e.to_string())?;
            let mut stack = format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<image version=\"0.0.6\" w=\"{w}\" h=\"{h}\" xres=\"72\" yres=\"72\" xmlns:mobius=\"https://mobiusworkspace.com/ns/ora\"{}{}{}{}>\n <stack>\n",
                doc["source"].as_str().filter(|t| t.len() <= 1024).map(|t| format!(" mobius:source=\"{}\"", escape(t))).unwrap_or_default(),
                doc["savedTo"].as_str().filter(|t| t.len() <= 1024).map(|t| format!(" mobius:saved-to=\"{}\"", escape(t))).unwrap_or_default(),
                doc["animation"].as_str().filter(|t| t.len() <= 256).map(|t| format!(" mobius:animation=\"{}\"", escape(t))).unwrap_or_default(),
                if sounds.is_empty() { String::new() } else { format!(" mobius:sounds=\"{}\"", escape(&json!(sounds).to_string())) });
            for s in &sounds {
                let entry = sound_entry(s).ok_or("a sound has no name")?;
                match sent(&s["id"]) {
                    Some(data) => {
                        zip.start_file(&entry, stored).map_err(z)?;
                        zip.write_all(&base64_decode(data)?).map_err(|e| e.to_string())?;
                    }
                    None => zip.raw_copy_file(had.as_mut().ok_or("a sound is not in the file yet")?.by_name(&entry).map_err(z)?).map_err(z)?,
                }
            }
            // A run of layers with the same group id is written as one nested stack.
            let mut in_group: Option<&str> = None;
            for (i, l) in layers.iter().enumerate() {
                let group = l["group"]["id"].as_str().filter(|g| !g.is_empty());
                if group != in_group {
                    if in_group.is_some() {
                        stack.push_str("  </stack>\n");
                    }
                    if group.is_some() {
                        let g = &l["group"];
                        stack.push_str(&format!(
                            "  <stack name=\"{}\" opacity=\"{:.3}\" visibility=\"{}\" isolation=\"auto\"{}>\n",
                            escape(&g["name"].as_str().unwrap_or("Group").chars().take(120).collect::<String>()),
                            g["opacity"].as_f64().unwrap_or(1.0).clamp(0.0, 1.0),
                            if g["visible"].as_bool() == Some(false) { "hidden" } else { "visible" },
                            if g["closed"].as_bool() == Some(true) { " mobius:closed=\"true\"" } else { "" },
                        ));
                    }
                    in_group = group;
                }
                let src = format!("data/layer{}.png", drawn_at(i).unwrap_or(i));
                if l["same"].is_null() {
                    let data = base64_decode(l["data"].as_str().ok_or("a layer has no picture")?)?;
                    if !data.starts_with(b"\x89PNG") {
                        return Err("a layer's picture is not a PNG".into());
                    }
                    // PNGs are compressed already.
                    zip.start_file(&src, stored).map_err(z)?;
                    zip.write_all(&data).map_err(|e| e.to_string())?;
                }
                let mut mask = String::new();
                if let Some(m) = l["mask"].as_str() {
                    let png = base64_decode(m)?;
                    if !png.starts_with(b"\x89PNG") {
                        return Err("a layer's mask is not a PNG".into());
                    }
                    let msrc = format!("data/mask{i}.png");
                    zip.start_file(&msrc, stored).map_err(z)?;
                    zip.write_all(&png).map_err(|e| e.to_string())?;
                    mask = format!(" mobius:mask=\"{msrc}\"{}", if l["maskOff"].as_bool() == Some(true) { " mobius:mask-off=\"true\"" } else { "" });
                }
                if let Some(text) = l["text"].as_str().filter(|t| t.len() <= 64 * 1024) {
                    mask.push_str(&format!(" mobius:text=\"{}\"", escape(text)));
                }
                if let Some(adjust) = l["adjust"].as_str().filter(|t| t.len() <= 16 * 1024) {
                    mask.push_str(&format!(" mobius:adjust=\"{}\"", escape(adjust)));
                }
                if let Some(style) = l["style"].as_str().filter(|t| t.len() <= 4 * 1024) {
                    mask.push_str(&format!(" mobius:style=\"{}\"", escape(style)));
                }
                if l["clip"].as_bool() == Some(true) {
                    mask.push_str(" mobius:clip=\"true\"");
                }
                if let Some(token) = l["proposed"].as_str().filter(|t| !t.is_empty() && t.len() <= 64) {
                    mask.push_str(&format!(" mobius:proposed=\"{}\"", escape(token)));
                }
                if l["reference"].as_bool() == Some(true) {
                    mask.push_str(" mobius:reference=\"true\"");
                }
                if let (Some(at), Some(hold)) = (l["cel"]["at"].as_u64(), l["cel"]["hold"].as_u64()) {
                    if let Some((at, hold)) = cel_of(&format!("{at} {hold}")) {
                        mask.push_str(&format!(" mobius:cel=\"{at} {hold}\""));
                    }
                }
                if let Some(pose) = l["pose"].as_str().filter(|p| POSES.contains(p)) {
                    mask.push_str(&format!(" mobius:mouth=\"{pose}\""));
                }
                // The lines a drawing is made of, in a file of their own: Paint works out in-between drawings from them.
                if let Some(marks) = l["marks"].as_str().filter(|t| t.len() as u64 <= MAX_MARKS) {
                    let msrc = format!("data/marks{i}.json");
                    zip.start_file(&msrc, deflated).map_err(z)?;
                    zip.write_all(marks.as_bytes()).map_err(|e| e.to_string())?;
                    mask.push_str(&format!(" mobius:marks=\"{msrc}\""));
                }
                let blend = l["blend"].as_str().filter(|b| BLENDS.contains(b) || *b == "lighter").unwrap_or("src-over");
                let op = if blend == "lighter" { "svg:plus".to_owned() } else { format!("svg:{blend}") };
                stack.push_str(&format!(
                    "  <layer name=\"{}\" src=\"{src}\" x=\"{}\" y=\"{}\" opacity=\"{:.3}\" visibility=\"{}\" composite-op=\"{op}\"{}{mask} />\n",
                    escape(&l["name"].as_str().unwrap_or("Layer").chars().take(120).collect::<String>()),
                    l["x"].as_i64().unwrap_or(0),
                    l["y"].as_i64().unwrap_or(0),
                    l["opacity"].as_f64().unwrap_or(1.0).clamp(0.0, 1.0),
                    if l["visible"].as_bool() == Some(false) { "hidden" } else { "visible" },
                    if l["locked"].as_bool() == Some(true) { " edit-locked=\"true\"" } else { "" },
                ));
            }
            if in_group.is_some() {
                stack.push_str("  </stack>\n");
            }
            stack.push_str(" </stack>\n</image>\n");
            zip.start_file("stack.xml", deflated).map_err(z)?;
            zip.write_all(stack.as_bytes()).map_err(|e| e.to_string())?;
            for (key, file) in [("merged", "mergedimage.png"), ("thumbnail", "Thumbnails/thumbnail.png")] {
                if let Some(data) = doc[key].as_str() {
                    zip.start_file(file, stored).map_err(z)?;
                    zip.write_all(&base64_decode(data)?).map_err(|e| e.to_string())?;
                }
            }
            zip.finish().map_err(z)?;
            Ok(())
        })();
        if let Err(e) = written {
            let _ = fs::remove_file(&part);
            return Err(e);
        }
        fs::rename(&part, &path).map_err(|e| e.to_string())?;
        Ok(json!({ "ok": true, "name": name.trim(), "path": format!("{}.{EXT}", name.trim()), "modified": modified_ms(&path) }))
    }

    pub fn rename(&self, name: &str, to: &str) -> Res<Value> {
        let _alone = self.alone();
        let from = self.file(name)?;
        if !from.is_file() {
            return Err("that picture is not there".into());
        }
        let to = file_name_for(to);
        let target = self.file(&to)?;
        if target.exists() && !to.eq_ignore_ascii_case(name.trim()) {
            return Err("there is a picture with that name".into());
        }
        fs::rename(&from, &target).map_err(|e| e.to_string())?;
        Ok(json!({ "ok": true, "name": to }))
    }

    /// Moves the picture to `canvas/.deleted/`, where it waits; never deleted for good from here.
    pub fn delete(&self, name: &str) -> Res<Value> {
        let _alone = self.alone();
        let from = self.file(name)?;
        if !from.is_file() {
            return Err("that picture is not there".into());
        }
        let bin = self.root.join(DELETED);
        fs::create_dir_all(&bin).map_err(|e| e.to_string())?;
        let mut target = bin.join(format!("{}.{EXT}", name.trim()));
        let mut n = 2;
        while target.exists() {
            target = bin.join(format!("{} {n}.{EXT}", name.trim()));
            n += 1;
        }
        fs::rename(&from, &target).map_err(|e| e.to_string())?;
        Ok(json!({ "ok": true }))
    }

    /// Puts back the picture deleted last under `name` (Undo after Delete).
    pub fn recover(&self, name: &str) -> Res<Value> {
        let _alone = self.alone();
        let back = self.file(name)?;
        let kept = self.root.join(DELETED).join(format!("{}.{EXT}", name.trim()));
        if !kept.is_file() {
            return Err("that picture is not in the deleted pictures".into());
        }
        let chosen = if back.exists() { self.fresh_name(name) } else { name.trim().to_owned() };
        fs::rename(&kept, self.file(&chosen)?).map_err(|e| e.to_string())?;
        Ok(json!({ "ok": true, "name": chosen }))
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn pictures_from_before_the_rename_move_from_paint_to_canvas() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("paint")).unwrap();
        fs::write(dir.path().join("paint/Old.ora"), b"x").unwrap();
        let _ = Paint::new(dir.path());
        assert!(dir.path().join("canvas/Old.ora").exists() && !dir.path().join("paint").exists());
        // Once there is a canvas folder, a paint folder made later is left alone.
        fs::create_dir_all(dir.path().join("paint")).unwrap();
        let _ = Paint::new(dir.path());
        assert!(dir.path().join("paint").exists() && dir.path().join("canvas/Old.ora").exists());
    }

    use super::*;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n not really the rest of one";

    fn doc(layers: &[(&str, &str, bool)]) -> Value {
        json!({
            "width": 64, "height": 48,
            "layers": layers.iter().map(|(n, b, v)| json!({ "name": n, "blend": b, "visible": v, "opacity": 0.5, "x": 0, "y": 0, "data": base64_encode(PNG) })).collect::<Vec<_>>(),
            "merged": base64_encode(PNG), "thumbnail": base64_encode(PNG),
        })
    }

    #[test]
    fn a_picture_is_kept_as_openraster_and_read_back() {
        let dir = tempfile::tempdir().unwrap();
        let paint = Paint::new(dir.path());
        assert_eq!(paint.list().unwrap(), json!([]));
        let name = paint.fresh_name("Sketch <1>");
        assert_eq!(name, "Sketch 1");
        let saved = paint.save(&name, &doc(&[("Ink & line", "multiply", true), ("Paper", "src-over", false)]), None).unwrap();
        let file = dir.path().join("canvas/Sketch 1.ora");
        // OpenRaster: the mimetype first and stored, so other apps know the file by its first bytes.
        let bytes = fs::read(&file).unwrap();
        assert_eq!(&bytes[30..38], b"mimetype");
        assert_eq!(&bytes[38..54], MIMETYPE.as_bytes());
        let back = paint.read(&name).unwrap();
        assert_eq!((back["width"].as_u64(), back["height"].as_u64()), (Some(64), Some(48)));
        assert_eq!(back["layers"][0]["name"], "Ink & line");
        assert_eq!(back["layers"][0]["blend"], "multiply");
        assert_eq!(back["layers"][1]["visible"], false);
        assert_eq!(back["layers"][0]["opacity"], 0.5);
        assert_eq!(base64_decode(back["layers"][0]["data"].as_str().unwrap()).unwrap(), PNG);
        assert_eq!(paint.list().unwrap()[0]["width"], 64);
        assert_eq!(base64_decode(paint.thumbnail(&name).unwrap()["data"].as_str().unwrap()).unwrap(), PNG);
        // A file changed since it was read is not written over.
        assert_eq!(paint.save(&name, &doc(&[("A", "src-over", true)]), Some(saved["modified"].as_u64().unwrap() + 5)).unwrap_err(), "changed elsewhere");
        assert!(paint.save("../x", &doc(&[("A", "src-over", true)]), None).is_err());
        assert!(paint.save("x", &json!({ "width": 9000, "height": 10, "layers": [] }), None).is_err());
        assert_eq!(paint.fresh_name("Sketch 1"), "Sketch 1 2");
        // Renamed, deleted to the bin and put back.
        assert_eq!(paint.rename(&name, "Final").unwrap()["name"], "Final");
        paint.delete("Final").unwrap();
        assert!(!dir.path().join("canvas/Final.ora").exists());
        assert_eq!(paint.list().unwrap(), json!([]));
        assert_eq!(paint.recover("Final").unwrap()["name"], "Final");
        assert!(paint.read("Final").is_ok());
    }

    #[test]
    fn animation_settings_are_kept_on_the_image() {
        let dir = tempfile::tempdir().unwrap();
        let paint = Paint::new(dir.path());
        let mut d = doc(&[("Frame 1", "src-over", true), ("Paper", "src-over", true)]);
        d["animation"] = json!(r#"{"fps":12,"onion":2,"background":true}"#);
        paint.save("Walk", &d, None).unwrap();
        assert_eq!(paint.read("Walk").unwrap()["animation"], r#"{"fps":12,"onion":2,"background":true}"#);
        paint.save("Still", &doc(&[("A", "src-over", true)]), None).unwrap();
        assert!(paint.read("Still").unwrap().get("animation").is_none());
        // The list says how long each one plays, so Video can offer it.
        let listed = |name: &str| paint.list().unwrap().as_array().unwrap().iter().find(|p| p["name"] == name).unwrap()["animation"].clone();
        assert_eq!((listed("Walk"), listed("Still")), (json!(0.083), Value::Null));
        let mut d = doc(&[("One", "src-over", true), ("Two", "src-over", true), ("Paper", "src-over", true)]);
        d["animation"] = json!(r#"{"fps":24,"before":2,"after":1,"hold":2,"loop":true,"length":30}"#);
        d["layers"][0]["cel"] = json!({ "at": 1, "hold": 2 });
        d["layers"][1]["cel"] = json!({ "at": 25, "hold": 12 });
        paint.save("Leap", &d, None).unwrap();
        assert_eq!(listed("Leap"), json!(1.5));
    }

    #[test]
    fn an_animations_sounds_are_kept_in_the_picture_and_sent_once() {
        let dir = tempfile::tempdir().unwrap();
        let paint = Paint::new(dir.path());
        let mut d = doc(&[("One", "src-over", true)]);
        d["animation"] = json!(r#"{"fps":24,"before":2,"after":1,"hold":2,"loop":true}"#);
        d["sounds"] = json!([{ "id": "a1", "name": "Drums & bass", "file": "Loop.WAV", "at": 5, "from": 0.25, "volume": 0.5, "said": [[0.5, 1.0, "Hey <moon>"], [2.0, 1.0, "back"], "no"], "data": base64_encode(b"RIFFsound") }]);
        paint.save("Beat", &d, None).unwrap();
        let kept = json!([{ "id": "a1", "name": "Drums & bass", "file": "Loop.WAV", "at": 5, "from": 0.25, "volume": 0.5, "muted": false, "beats": true, "said": [[0.5, 1.0, "Hey <moon>"]], "bytes": 9 }]);
        assert_eq!(paint.read("Beat").unwrap()["sounds"], kept);
        assert_eq!(paint.sound("Beat", "a1").unwrap(), (b"RIFFsound".to_vec(), "Loop.WAV".to_owned()));
        // Saved again without its bytes, moved: they are taken over from the file.
        d["sounds"][0].as_object_mut().unwrap().remove("data");
        d["sounds"][0]["at"] = json!(9);
        paint.save("Beat", &d, None).unwrap();
        assert_eq!(paint.read("Beat").unwrap()["sounds"][0]["at"], 9);
        assert_eq!(paint.sound("Beat", "a1").unwrap().0, b"RIFFsound");
        // A new file has to be sent them, and nothing is written without.
        assert_eq!(paint.save("Other", &d, None).unwrap_err(), "a sound is not in the file yet");
        assert!(paint.read("Other").is_err());
        // Taken away, it is gone from the file; names that are no sound's are never kept.
        d["sounds"] = json!([{ "id": "../x", "file": "a.wav", "data": "" }, { "id": "b", "file": "noending", "data": "" }]);
        paint.save("Beat", &d, None).unwrap();
        assert!(paint.read("Beat").unwrap().get("sounds").is_none());
        assert!(paint.sound("Beat", "a1").is_err());
    }

    #[test]
    fn a_drawing_keeps_its_place_in_the_timeline() {
        let dir = tempfile::tempdir().unwrap();
        let paint = Paint::new(dir.path());
        let mut d = doc(&[("Two", "src-over", true), ("One", "src-over", true), ("Paper", "src-over", true)]);
        d["layers"][0]["cel"] = json!({ "at": 25, "hold": 2 });
        d["layers"][1]["cel"] = json!({ "at": 0, "hold": 4 });
        d["layers"][0]["marks"] = json!(r#"{"v":1,"b":[],"m":[]}"#);
        paint.save("Fox", &d, None).unwrap();
        assert!(paint.stack("Fox").unwrap().stack.contains("mobius:cel=\"25 2\""));
        let back = paint.read("Fox").unwrap();
        assert_eq!(back["layers"][0]["cel"], json!({ "at": 25, "hold": 2 }));
        // What it is made of is a file of its own beside its picture.
        assert_eq!(back["layers"][0]["marks"], r#"{"v":1,"b":[],"m":[]}"#);
        assert!(paint.stack("Fox").unwrap().stack.contains("mobius:marks=\"data/marks0.json\""));
        assert!(back["layers"][1].get("marks").is_none());
        // Frames count from 1: a drawing with no such place stays a still layer.
        assert!(back["layers"][1].get("cel").is_none());
        assert!(back["layers"][2].get("cel").is_none());
        for bad in ["", "3", "0 2", "3 0", "a b", "3 2 1", "99999 1"] {
            assert_eq!(cel_of(bad), None, "{bad}");
        }
    }

    #[test]
    fn a_mouth_on_many_frames_is_one_picture_in_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let paint = Paint::new(dir.path());
        let mut d = doc(&[("Ah", "src-over", true), ("Ah", "src-over", true), ("Rest", "src-over", true), ("Ah", "src-over", true), ("Paper", "src-over", true)]);
        for (i, (pose, at)) in [("ah", 9), ("ah", 3), ("rest", 1), ("ah", 0)].into_iter().enumerate() {
            d["layers"][i]["pose"] = json!(pose);
            if at > 0 {
                d["layers"][i]["cel"] = json!({ "at": at, "hold": 2 });
            }
        }
        for i in [1, 3] {
            d["layers"][i]["same"] = json!(0);
            d["layers"][i]["data"] = json!("");
        }
        paint.save("Talk", &d, None).unwrap();
        let stack = paint.stack("Talk").unwrap().stack;
        assert_eq!(stack.matches("src=\"data/layer0.png\"").count(), 3);
        assert_eq!(stack.matches("mobius:mouth=\"ah\"").count(), 3);
        let back = paint.read("Talk").unwrap();
        assert_eq!((&back["layers"][1]["same"], &back["layers"][1]["data"], &back["layers"][1]["pose"]), (&json!(0), &json!(""), &json!("ah")));
        assert!(back["layers"][0].get("same").is_none() && back["layers"][3].get("cel").is_none());
        let told = crate::paint_tools::run(&paint, "canvas.read", &json!({ "picture": "Talk" })).unwrap();
        assert_eq!(told.said.matches("- Ah").count(), 1, "{}", told.said);
        assert!(told.said.contains("(times used: 2)"));
        // Past a hundred places it is still only as many pictures; one that names a drawing after it is refused.
        let many: Vec<Value> = std::iter::once(d["layers"][0].clone()).chain((1..400).map(|_| d["layers"][1].clone())).collect();
        d["layers"] = json!(many);
        paint.save("Talk", &d, None).unwrap();
        assert_eq!(paint.read("Talk").unwrap()["layers"].as_array().unwrap().len(), 400);
        d["layers"][0]["same"] = json!(1);
        assert!(paint.save("Talk", &d, None).is_err());
    }

    #[test]
    fn a_layer_mask_is_kept_beside_its_layer() {
        let dir = tempfile::tempdir().unwrap();
        let paint = Paint::new(dir.path());
        let mut d = doc(&[("Photo", "src-over", true), ("Paper", "src-over", true)]);
        d["layers"][0]["mask"] = json!(base64_encode(PNG));
        d["layers"][0]["maskOff"] = json!(true);
        d["layers"][1]["text"] = json!(r#"{"text":"a \"b\" <c> & d\nline"}"#);
        paint.save("Masked", &d, None).unwrap();
        let back = paint.read("Masked").unwrap();
        assert_eq!(base64_decode(back["layers"][0]["mask"].as_str().unwrap()).unwrap(), PNG);
        assert_eq!(back["layers"][0]["maskOff"], true);
        assert!(back["layers"][1].get("mask").is_none());
        assert_eq!(back["layers"][1]["text"], r#"{"text":"a \"b\" <c> & d\nline"}"#);
        assert!(back["layers"][0].get("clip").is_none());
        d["layers"][0]["adjust"] = json!(r#"{"exposure":20}"#);
        d["layers"][0]["style"] = json!(r#"{"shadow":{"distance":8,"blur":10,"opacity":40}}"#);
        d["layers"][0]["clip"] = json!(true);
        paint.save("Masked", &d, None).unwrap();
        let back = paint.read("Masked").unwrap();
        assert_eq!(back["layers"][0]["adjust"], r#"{"exposure":20}"#);
        assert_eq!(back["layers"][0]["style"], r#"{"shadow":{"distance":8,"blur":10,"opacity":40}}"#);
        assert_eq!(back["layers"][0]["clip"], true);
        d["layers"][0]["mask"] = json!(base64_encode(b"not a png"));
        assert!(paint.save("Masked", &d, None).is_err());
    }

    #[test]
    fn layer_groups_are_nested_stacks_and_the_reference_layer_is_kept() {
        let dir = tempfile::tempdir().unwrap();
        let paint = Paint::new(dir.path());
        let mut d = doc(&[("Eyes", "src-over", true), ("Face", "src-over", true), ("Lines", "src-over", true), ("Paper", "src-over", true)]);
        let head = json!({ "id": "x7", "name": "Head & hair", "visible": false, "opacity": 0.5, "closed": true });
        d["layers"][0]["group"] = head.clone();
        d["layers"][1]["group"] = head;
        d["layers"][2]["reference"] = json!(true);
        paint.save("Grouped", &d, None).unwrap();
        let back = paint.read("Grouped").unwrap();
        let g = &back["layers"][0]["group"];
        assert_eq!((g["id"].as_str(), g["name"].as_str(), g["visible"].as_bool(), g["opacity"].as_f64(), g["closed"].as_bool()), (Some("g1"), Some("Head & hair"), Some(false), Some(0.5), Some(true)));
        assert_eq!(back["layers"][1]["group"], *g);
        assert!(back["layers"][2].get("group").is_none());
        assert_eq!(back["layers"][2]["reference"], true);
        assert!(back["layers"][3].get("reference").is_none());
        // Other apps see an OpenRaster group.
        let xml = paint.stack("Grouped").unwrap().stack;
        assert!(xml.contains("<stack name=\"Head &amp; hair\" opacity=\"0.500\" visibility=\"hidden\""), "{xml}");
        assert_eq!(xml.matches("</stack>").count(), 2);
    }

    #[test]
    fn groups_from_other_apps_are_read_with_inner_groups_folded_into_the_outer() {
        let xml = r#"<image w="4" h="4"><stack><layer src="a"/><stack name="Outer"><layer src="b"/><stack name="Inner" visibility="hidden"><layer src="c"/></stack><layer src="d"/></stack><stack name="Empty"/><stack name="Next"><layer src="e"/></stack><layer src="f"/></stack></image>"#;
        let names: Vec<Option<(usize, String)>> = layer_groups(xml).into_iter().map(|g| g.map(|(n, a)| (n, attr(&a, "name").unwrap_or("").to_owned()))).collect();
        assert_eq!(names, vec![None, Some((1, "Outer".into())), Some((1, "Outer".into())), Some((1, "Outer".into())), Some((2, "Next".into())), None]);
    }

    #[test]
    fn stack_xml_from_other_apps_is_read() {
        let xml = r#"<image w="10" h="20"><stack><layer name="a &amp; b" src="data/1.png" composite-op="svg:plus" visibility='hidden'/><layers/><layer src="data/2.png"/></stack></image>"#;
        assert_eq!(size_of(xml), Some((10, 20)));
        let layers = tags(xml, "layer");
        assert_eq!(layers.len(), 2);
        assert_eq!(attr(&layers[0], "name"), Some("a & b"));
        assert_eq!(attr(&layers[0], "visibility"), Some("hidden"));
        assert_eq!(attr(&layers[1], "src"), Some("data/2.png"));
    }
}
