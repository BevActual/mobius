//! Mobius's tools for Paint (docs/design/paint.md, round 5): `canvas.read` tells the agent what a picture is made of,
//! and `canvas.add_layers` puts new layers on top of it: flat shapes of colour (an underpainting, flats to paint over),
//! text, or an adjustment. Each new layer is marked proposed (`mobius:proposed`, the same token for one call's layers),
//! so Paint shows it dashed until the person keeps or discards it, and an open picture takes in only the new ones. The picture's other layers are copied as they are, never decoded.

use std::io::Write;

use serde_json::{Value, json};

use crate::paint::{MAX_LAYERS, Paint};

type Res<T> = Result<T, String>;

/// The most shapes one layer of flats holds, and the most layers one call adds.
const MAX_SHAPES: usize = 200;
const MAX_NEW: usize = 8;
/// The adjustment layer's sliders, as Paint names them.
const SLIDERS: [&str; 7] = ["exposure", "contrast", "highlights", "shadows", "warmth", "tint", "saturation"];
const FONTS: [&str; 4] = ["sans", "serif", "mono", "hand"];

pub fn tool_descriptions() -> Vec<Value> {
    let shape = json!({ "type": "object", "description": "A shape of flat colour, in the picture's pixels (0, 0 is the top left): shape rect or ellipse with x, y, w, h (the ellipse fills that box), or polygon with points [[x, y], ...] (3 to 64). color #rrggbb; opacity 0 to 1 (1 by default).",
        "properties": { "shape": { "type": "string", "enum": ["rect", "ellipse", "polygon"] }, "x": { "type": "number" }, "y": { "type": "number" }, "w": { "type": "number" }, "h": { "type": "number" }, "points": { "type": "array", "items": { "type": "array", "items": { "type": "number" } } }, "color": { "type": "string" }, "opacity": { "type": "number" } }, "required": ["shape", "color"] });
    let text = json!({ "type": "object", "description": "Words on the picture: text (line breaks allowed), x, y (the top left of the words, or top centre or right by align), size (letter height in pixels, 4 to 800), color #rrggbb, font (sans, serif, mono or hand), bold, italic, align (left, center, right).",
        "properties": { "text": { "type": "string" }, "x": { "type": "number" }, "y": { "type": "number" }, "size": { "type": "number" }, "color": { "type": "string" }, "font": { "type": "string" }, "bold": { "type": "boolean" }, "italic": { "type": "boolean" }, "align": { "type": "string" } }, "required": ["text"] });
    let adjust = json!({ "type": "object", "description": "An adjustment layer: it changes every layer below it. Any of exposure, contrast, highlights, shadows, warmth, tint, saturation, each -100 to 100." });
    vec![
        json!({ "name": "canvas.read", "capability": "files.read", "resource_arg": "picture", "resource_folder": "canvas/",
            "description": "What a picture in the Paint app is made of: its size and its layers, top first, each with its kind (pixels, text with its words, or adjustment with its settings), opacity, blend mode, and whether it is hidden or still waiting for the person to keep it. Without a picture, the pictures there are. Not for a whiteboard: that is a file, boards/<folder>/<board>.json, which files.write makes.",
            "input_schema": { "type": "object", "properties": { "picture": { "type": "string", "description": "The picture's name, as Paint lists it." } } } }),
        json!({ "name": "canvas.add_layers", "capability": "files.write", "resource_arg": "picture", "resource_folder": "canvas/",
            "description": "Add new layers on top of a picture in the Paint app: flats (shapes of flat colour, such as an underpainting or blocked-in areas to paint over), text, or an adjustment that changes the layers below. Read the picture first (canvas.read) for its size. The layers show dashed in Paint until the person keeps or discards them; nothing else in the picture changes.",
            "input_schema": { "type": "object", "properties": {
                "picture": { "type": "string", "description": "The picture's name." },
                "layers": { "type": "array", "description": "The new layers, top first (1 to 8). Give each a name and one of shapes, text or adjust.", "items": { "type": "object", "properties": {
                    "name": { "type": "string" },
                    "shapes": { "type": "array", "items": shape, "description": "Flats: drawn in order, later ones over earlier." },
                    "text": text,
                    "adjust": adjust,
                    "opacity": { "type": "number", "description": "0 to 1, 1 by default." },
                    "blend": { "type": "string", "description": "A blend mode such as multiply, screen, overlay or soft-light; normal by default." }
                }, "required": ["name"] } }
            }, "required": ["picture", "layers"] } }),
    ]
}

pub fn is_paint_tool(name: &str) -> bool {
    name == "canvas.read" || name == "canvas.add_layers"
}

/// What a call did: the answer for the agent, and the picture it changed (for the window to read again).
pub struct Ran {
    pub said: String,
    pub changed: Option<String>,
    /// The token the new layers are marked with, so the window takes in those alone.
    pub token: Option<String>,
}

pub fn run(paint: &Paint, tool: &str, args: &Value) -> Res<Ran> {
    let picture = args.get("picture").and_then(Value::as_str).map(str::trim).filter(|p| !p.is_empty());
    match tool {
        "canvas.read" => Ok(Ran { said: read(paint, picture)?, changed: None, token: None }),
        "canvas.add_layers" => {
            let picture = picture.ok_or("name the picture")?;
            let (said, token) = add_layers(paint, picture, args.get("layers").and_then(Value::as_array).ok_or("give the layers to add")?)?;
            Ok(Ran { said, changed: Some(picture.to_owned()), token: Some(token) })
        }
        _ => Err(format!("unknown tool {tool}")),
    }
}

fn read(paint: &Paint, picture: Option<&str>) -> Res<String> {
    let Some(picture) = picture else {
        let list = paint.list()?;
        let lines: Vec<String> = list.as_array().into_iter().flatten().map(|p| format!("- {} ({} × {})", p["name"].as_str().unwrap_or("?"), p["width"], p["height"])).collect();
        return Ok(if lines.is_empty() { "There are no pictures in Paint yet.".into() } else { format!("Pictures in Paint:\n{}", lines.join("\n")) });
    };
    let doc = paint.stack(picture)?;
    let mut out = format!("{} is {} × {} pixels, with {} layers, top first:", doc.name, doc.width, doc.height, doc.layers.len());
    let groups = crate::paint::layer_groups(&doc.stack);
    for (i, l) in doc.layers.iter().enumerate() {
        let attr = |k: &str| l.iter().find(|(n, _)| n == k).map(|(_, v)| v.as_str());
        // A mouth is told once, with how many places it has on frames.
        let mouth = attr("mobius:mouth").is_some();
        if mouth && doc.layers[..i].iter().any(|o| o.iter().any(|(n, v)| n == "src" && Some(v.as_str()) == attr("src"))) {
            continue;
        }
        let mut line = format!("\n- {}", attr("name").unwrap_or("Layer"));
        if let Some(text) = attr("mobius:text") {
            let words = serde_json::from_str::<Value>(text).ok().and_then(|t| t["text"].as_str().map(str::to_owned)).unwrap_or_default();
            line.push_str(&format!(": text \"{}\"", words.chars().take(200).collect::<String>()));
        } else if let Some(adjust) = attr("mobius:adjust") {
            line.push_str(&format!(": adjustment {adjust}"));
        } else {
            line.push_str(": pixels");
        }
        if let Some(op) = attr("composite-op").map(|o| o.trim_start_matches("svg:")).filter(|o| *o != "src-over") {
            line.push_str(&format!(", blend {op}"));
        }
        if let Some(o) = attr("opacity").and_then(|o| o.parse::<f64>().ok()).filter(|o| *o < 0.999) {
            line.push_str(&format!(", opacity {o:.2}"));
        }
        if mouth {
            let times = doc.layers.iter().filter(|o| o.iter().any(|(n, _)| n == "mobius:cel") && o.iter().any(|(n, v)| n == "src" && Some(v.as_str()) == attr("src"))).count();
            line.push_str(&format!(", a mouth, eyes or brows that follow a voice (times used: {times})"));
        } else if attr("visibility") == Some("hidden") {
            line.push_str(", hidden");
        }
        if attr("mobius:mask").is_some() {
            line.push_str(", masked");
        }
        if attr("mobius:clip") == Some("true") {
            line.push_str(", clipped to the layer below");
        }
        if attr("mobius:reference") == Some("true") {
            line.push_str(", the reference layer (the paint bucket and magic wand read its lines)");
        }
        if let Some((at, hold)) = attr("mobius:cel").filter(|_| !mouth).and_then(|c| c.split_once(' ')) {
            line.push_str(&format!(", a drawing of the animation from frame {at}, held for {hold}"));
        }
        if let Some(Some((_, g))) = groups.get(i) {
            let name = g.iter().find(|(n, _)| *n == "name").map_or("Group", |(_, v)| v.as_str());
            line.push_str(&format!(", in group \"{name}\"{}", if g.iter().any(|(n, v)| *n == "visibility" && v == "hidden") { " (hidden)" } else { "" }));
        }
        if attr("mobius:proposed").is_some_and(|t| !t.is_empty()) {
            line.push_str(", added by Mobius and not kept yet");
        }
        out.push_str(&line);
    }
    Ok(out)
}

fn add_layers(paint: &Paint, picture: &str, given: &[Value]) -> Res<(String, String)> {
    if given.is_empty() || given.len() > MAX_NEW {
        return Err(format!("add 1 to {MAX_NEW} layers at once"));
    }
    // From the read to the write, so a save from the window comes before both or after both.
    let _alone = paint.alone();
    let doc = paint.stack(picture)?;
    // A drawing on many frames (a mouth) is one picture, as in Paint.
    let drawn: std::collections::HashSet<_> = doc.layers.iter().map(|l| l.iter().find(|(n, _)| n == "src")).collect();
    if drawn.len() + given.len() > MAX_LAYERS {
        return Err(format!("a picture holds at most {MAX_LAYERS} layers"));
    }
    // Every layer is made before the picture is touched, so a mistake in one changes nothing.
    let token = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_micros()).to_string();
    let mut made = Vec::new();
    for (i, l) in given.iter().enumerate() {
        let name = l.get("name").and_then(Value::as_str).map(str::trim).filter(|n| !n.is_empty()).unwrap_or("Mobius layer").chars().take(120).collect::<String>();
        let opacity = l.get("opacity").and_then(Value::as_f64).filter(|o| o.is_finite()).unwrap_or(1.0).clamp(0.0, 1.0);
        let blend = blend_of(l.get("blend").and_then(Value::as_str))?;
        let (png, x, y, extra, kind) = if let Some(shapes) = l.get("shapes").and_then(Value::as_array) {
            let (png, x, y) = flats(shapes, doc.width, doc.height).map_err(|e| format!("{name}: {e}"))?;
            (png, x, y, String::new(), "flats")
        } else if let Some(text) = l.get("text").filter(|t| t.is_object()) {
            let spec = text_spec(text).map_err(|e| format!("{name}: {e}"))?;
            (png_encode(1, 1, &[0, 0, 0, 0]), 0, 0, format!(" mobius:text=\"{}\"", crate::paint::escape(&spec)), "text")
        } else if let Some(adjust) = l.get("adjust").filter(|a| a.is_object()) {
            let spec = adjust_spec(adjust).map_err(|e| format!("{name}: {e}"))?;
            (png_encode(1, 1, &[0, 0, 0, 0]), 0, 0, format!(" mobius:adjust=\"{}\"", crate::paint::escape(&spec)), "adjustment")
        } else {
            return Err(format!("{name}: give it shapes, text or adjust"));
        };
        made.push((format!("data/mobius-{i}-{}.png", doc.layers.len()), png, format!(
            "  <layer name=\"{}\" src=\"data/mobius-{i}-{}.png\" x=\"{x}\" y=\"{y}\" opacity=\"{opacity:.3}\" visibility=\"visible\" composite-op=\"svg:{blend}\"{extra} mobius:proposed=\"{token}\" />\n",
            crate::paint::escape(&name), doc.layers.len(),
        ), format!("{name} ({kind})")));
    }
    let stack = doc.stack.replacen("<stack>\n", &format!("<stack>\n{}", made.iter().map(|m| m.2.as_str()).collect::<String>()), 1);
    if stack == doc.stack {
        return Err("this picture's layers could not be read".into());
    }
    paint.rewrite(picture, &stack, &made.iter().map(|m| (m.0.as_str(), m.1.as_slice())).collect::<Vec<_>>())?;
    let names: Vec<&str> = made.iter().map(|m| m.3.as_str()).collect();
    Ok((format!("Added {} to {picture}, on top and dashed until the person keeps them: {}.", if names.len() == 1 { "1 layer".to_owned() } else { format!("{} layers", names.len()) }, names.join(", ")), token))
}

fn blend_of(given: Option<&str>) -> Res<&'static str> {
    let Some(b) = given.map(|b| b.trim().to_ascii_lowercase()).filter(|b| !b.is_empty() && b != "normal") else { return Ok("src-over") };
    crate::paint::BLENDS.iter().find(|x| **x == b).copied().ok_or_else(|| format!("there is no blend mode {b}"))
}

fn color_of(v: Option<&Value>) -> Res<[u8; 3]> {
    let s = v.and_then(Value::as_str).map(str::trim).ok_or("each shape needs a color")?;
    let hex = s.strip_prefix('#').filter(|h| h.len() == 6 && h.chars().all(|c| c.is_ascii_hexdigit())).ok_or_else(|| format!("{s} is not a #rrggbb colour"))?;
    let at = |i: usize| u8::from_str_radix(&hex[i..i + 2], 16).unwrap_or(0);
    Ok([at(0), at(2), at(4)])
}

fn text_spec(t: &Value) -> Res<String> {
    let words = t.get("text").and_then(Value::as_str).filter(|w| !w.trim().is_empty()).ok_or("text needs its words")?;
    let num = |k: &str, d: f64| t.get(k).and_then(Value::as_f64).filter(|n| n.is_finite()).unwrap_or(d);
    let font = t.get("font").and_then(Value::as_str).filter(|f| FONTS.contains(f)).unwrap_or("sans");
    let align = t.get("align").and_then(Value::as_str).filter(|a| ["left", "center", "right"].contains(a)).unwrap_or("left");
    let color = color_of(t.get("color").or(Some(&json!("#1f2430"))))?;
    Ok(json!({ "text": words.chars().take(4000).collect::<String>(), "font": font, "size": num("size", 48.0).clamp(4.0, 800.0), "color": format!("#{:02x}{:02x}{:02x}", color[0], color[1], color[2]),
        "bold": t.get("bold").and_then(Value::as_bool).unwrap_or(false), "italic": t.get("italic").and_then(Value::as_bool).unwrap_or(false), "align": align, "x": num("x", 0.0), "y": num("y", 0.0) }).to_string())
}

fn adjust_spec(a: &Value) -> Res<String> {
    // A slider Paint does not have would be left out, and the layer would do nothing.
    if let Some(k) = a.as_object().into_iter().flatten().map(|(k, _)| k.as_str()).find(|k| !SLIDERS.contains(k)) {
        return Err(format!("there is no slider {k}; use {}", SLIDERS.join(", ")));
    }
    let mut out = serde_json::Map::new();
    for k in SLIDERS {
        let v = a.get(k).and_then(Value::as_f64).filter(|n| n.is_finite()).unwrap_or(0.0).clamp(-100.0, 100.0).round();
        out.insert(k.into(), json!(v as i64));
    }
    Ok(Value::Object(out).to_string())
}

/// The shapes drawn into the smallest box that holds them (inside the picture): its PNG and where it goes. Each pixel
/// is sampled 4 × 4 times, so edges are smooth.
fn flats(shapes: &[Value], width: u64, height: u64) -> Res<(Vec<u8>, i64, i64)> {
    if shapes.is_empty() || shapes.len() > MAX_SHAPES {
        return Err(format!("give 1 to {MAX_SHAPES} shapes"));
    }
    enum Kind {
        Rect,
        Ellipse,
        Poly(Vec<(f64, f64)>),
    }
    struct Shape {
        kind: Kind,
        b: (f64, f64, f64, f64),
        rgb: [u8; 3],
        alpha: f64,
    }
    let num = |s: &Value, k: &str| s.get(k).and_then(Value::as_f64).filter(|n| n.is_finite());
    let mut list = Vec::new();
    for s in shapes {
        let rgb = color_of(s.get("color"))?;
        let alpha = num(s, "opacity").unwrap_or(1.0).clamp(0.0, 1.0);
        let (kind, b) = match s.get("shape").and_then(Value::as_str) {
            Some(k @ ("rect" | "ellipse")) => {
                let (Some(x), Some(y), Some(w), Some(h)) = (num(s, "x"), num(s, "y"), num(s, "w"), num(s, "h")) else { return Err(format!("a {k} needs x, y, w and h")) };
                let (x0, x1) = if w < 0.0 { (x + w, x) } else { (x, x + w) };
                let (y0, y1) = if h < 0.0 { (y + h, y) } else { (y, y + h) };
                (if k == "rect" { Kind::Rect } else { Kind::Ellipse }, (x0, y0, x1, y1))
            }
            Some("polygon") => {
                let pts: Vec<(f64, f64)> = s.get("points").and_then(Value::as_array).into_iter().flatten().filter_map(|p| Some((p.get(0)?.as_f64()?, p.get(1)?.as_f64()?))).filter(|(x, y)| x.is_finite() && y.is_finite()).collect();
                if pts.len() < 3 || pts.len() > 64 {
                    return Err("a polygon needs 3 to 64 points".into());
                }
                let b = pts.iter().fold((f64::MAX, f64::MAX, f64::MIN, f64::MIN), |b, p| (b.0.min(p.0), b.1.min(p.1), b.2.max(p.0), b.3.max(p.1)));
                (Kind::Poly(pts), b)
            }
            _ => return Err("each shape is a rect, ellipse or polygon".into()),
        };
        list.push(Shape { kind, b, rgb, alpha });
    }
    let (w, h) = (width as f64, height as f64);
    let bx0 = list.iter().map(|s| s.b.0).fold(f64::MAX, f64::min).floor().max(0.0);
    let by0 = list.iter().map(|s| s.b.1).fold(f64::MAX, f64::min).floor().max(0.0);
    let bx1 = list.iter().map(|s| s.b.2).fold(f64::MIN, f64::max).ceil().min(w);
    let by1 = list.iter().map(|s| s.b.3).fold(f64::MIN, f64::max).ceil().min(h);
    if bx1 <= bx0 || by1 <= by0 {
        return Err("the shapes are outside the picture".into());
    }
    let (ox, oy) = (bx0 as usize, by0 as usize);
    let (bw, bh) = ((bx1 - bx0) as usize, (by1 - by0) as usize);
    // Straight colour and alpha, as floats, composited shape by shape.
    let mut px = vec![[0f32; 4]; bw * bh];
    const N: usize = 4;
    for s in &list {
        let sx0 = (s.b.0.floor().max(bx0) as usize).saturating_sub(ox);
        let sy0 = (s.b.1.floor().max(by0) as usize).saturating_sub(oy);
        let sx1 = ((s.b.2.ceil().min(bx1)) as usize).saturating_sub(ox).min(bw);
        let sy1 = ((s.b.3.ceil().min(by1)) as usize).saturating_sub(oy).min(bh);
        for py in sy0..sy1 {
            for pxi in sx0..sx1 {
                let mut hit = 0usize;
                for sy in 0..N {
                    for sx in 0..N {
                        let x = (ox + pxi) as f64 + (sx as f64 + 0.5) / N as f64;
                        let y = (oy + py) as f64 + (sy as f64 + 0.5) / N as f64;
                        let inside = match &s.kind {
                            Kind::Rect => x >= s.b.0 && x < s.b.2 && y >= s.b.1 && y < s.b.3,
                            Kind::Ellipse => {
                                let (rx, ry) = ((s.b.2 - s.b.0) / 2.0, (s.b.3 - s.b.1) / 2.0);
                                rx > 0.0 && ry > 0.0 && ((x - s.b.0 - rx) / rx).powi(2) + ((y - s.b.1 - ry) / ry).powi(2) <= 1.0
                            }
                            Kind::Poly(pts) => {
                                let mut odd = false;
                                let mut j = pts.len() - 1;
                                for i in 0..pts.len() {
                                    let (a, b) = (pts[i], pts[j]);
                                    if (a.1 > y) != (b.1 > y) && x < (b.0 - a.0) * (y - a.1) / (b.1 - a.1) + a.0 {
                                        odd = !odd;
                                    }
                                    j = i;
                                }
                                odd
                            }
                        };
                        hit += usize::from(inside);
                    }
                }
                if hit == 0 {
                    continue;
                }
                let a = (s.alpha * hit as f64 / (N * N) as f64) as f32;
                let d = &mut px[py * bw + pxi];
                let out_a = a + d[3] * (1.0 - a);
                for c in 0..3 {
                    d[c] = if out_a > 0.0 { (f32::from(s.rgb[c]) * a + d[c] * d[3] * (1.0 - a)) / out_a } else { 0.0 };
                }
                d[3] = out_a;
            }
        }
    }
    let rgba: Vec<u8> = px.iter().flat_map(|p| [p[0].round() as u8, p[1].round() as u8, p[2].round() as u8, (p[3] * 255.0).round() as u8]).collect();
    Ok((png_encode(bw as u32, bh as u32, &rgba), ox as i64, oy as i64))
}

fn crc32(parts: &[&[u8]]) -> u32 {
    let mut table = [0u32; 256];
    for (i, t) in table.iter_mut().enumerate() {
        let mut c = i as u32;
        for _ in 0..8 {
            c = if c & 1 == 1 { 0xedb8_8320 ^ (c >> 1) } else { c >> 1 };
        }
        *t = c;
    }
    let mut c = 0xffff_ffffu32;
    for part in parts {
        for b in *part {
            c = table[((c ^ u32::from(*b)) & 0xff) as usize] ^ (c >> 8);
        }
    }
    c ^ 0xffff_ffff
}

/// An RGBA picture as a PNG.
pub fn png_encode(w: u32, h: u32, rgba: &[u8]) -> Vec<u8> {
    let mut raw = Vec::with_capacity(rgba.len() + h as usize);
    for row in rgba.chunks(w as usize * 4) {
        raw.push(0);
        raw.extend_from_slice(row);
    }
    let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
    let _ = z.write_all(&raw);
    let idat = z.finish().unwrap_or_default();
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut chunk = |kind: &[u8], data: &[u8]| {
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        out.extend_from_slice(kind);
        out.extend_from_slice(data);
        out.extend_from_slice(&crc32(&[kind, data]).to_be_bytes());
    };
    let mut ihdr = Vec::new();
    ihdr.extend_from_slice(&w.to_be_bytes());
    ihdr.extend_from_slice(&h.to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
    chunk(b"IHDR", &ihdr);
    chunk(b"IDAT", &idat);
    chunk(b"IEND", &[]);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn picture(dir: &std::path::Path) -> Paint {
        let paint = Paint::new(dir);
        let blank = crate::photos::base64_encode(&png_encode(4, 4, &[255; 64]));
        paint.save("Field", &json!({ "width": 200, "height": 100, "layers": [{ "name": "Paper", "data": blank }], "merged": blank }), None).unwrap();
        paint
    }

    /// The window saves while Mobius adds layers: the picture opens after every change, whichever came first.
    #[test]
    fn layers_added_while_the_window_saves_leave_a_picture_that_opens() {
        let dir = tempfile::tempdir().unwrap();
        let paint = picture(dir.path());
        let blank = crate::photos::base64_encode(&png_encode(4, 4, &[255; 64]));
        let of = |n: usize| {
            let layers: Vec<Value> = (0..n).map(|i| json!({ "name": format!("Layer {i}"), "data": blank })).collect();
            json!({ "width": 200, "height": 100, "layers": layers, "merged": blank })
        };
        std::thread::scope(|s| {
            let saves = s.spawn(|| {
                for i in 0..60 {
                    paint.save("Field", &of(if i % 2 == 0 { 8 } else { 1 }), None).unwrap();
                }
            });
            while !saves.is_finished() {
                run(&paint, "canvas.add_layers", &json!({ "picture": "Field", "layers": [
                    { "name": "Sky", "shapes": [{ "shape": "rect", "x": 0, "y": 0, "w": 200, "h": 50, "color": "#3060d0" }] },
                ] })).unwrap();
                paint.read("Field").unwrap();
            }
        });
    }

    #[test]
    fn adds_flats_text_and_adjustment_on_top_proposed_and_reads_them_back() {
        let dir = tempfile::tempdir().unwrap();
        let paint = picture(dir.path());
        let said = run(&paint, "canvas.add_layers", &json!({ "picture": "Field", "layers": [
            { "name": "Sky", "shapes": [{ "shape": "rect", "x": 0, "y": 0, "w": 200, "h": 50, "color": "#88aadd" }, { "shape": "ellipse", "x": 150, "y": 10, "w": 20, "h": 20, "color": "#ffeeaa" }] },
            { "name": "Title", "text": { "text": "Field", "x": 10, "y": 60, "size": 24 } },
            { "name": "Warmer", "adjust": { "warmth": 30 }, "opacity": 0.5 }
        ] })).unwrap();
        assert_eq!(said.changed.as_deref(), Some("Field"));
        assert!(said.token.is_some());
        assert!(said.said.contains("Sky (flats)") && said.said.contains("Title (text)"), "{}", said.said);
        let doc = paint.read("Field").unwrap();
        let layers = doc["layers"].as_array().unwrap();
        assert_eq!(layers.iter().map(|l| l["name"].as_str().unwrap()).collect::<Vec<_>>(), ["Sky", "Title", "Warmer", "Paper"]);
        assert_eq!(layers.iter().map(|l| l["proposed"].is_string()).collect::<Vec<_>>(), [true, true, true, false]);
        assert_eq!(layers[0]["proposed"], layers[2]["proposed"]);
        // Flats sit where the shapes are, at the size they need.
        assert_eq!((layers[0]["x"].as_i64(), layers[0]["y"].as_i64()), (Some(0), Some(0)));
        assert!(layers[1]["text"].as_str().unwrap().contains("\"text\":\"Field\""));
        assert!(layers[2]["adjust"].as_str().unwrap().contains("\"warmth\":30"));
        assert!((layers[2]["opacity"].as_f64().unwrap() - 0.5).abs() < 1e-6);
        // The picture's own layer is unchanged, and canvas.read says what is there.
        assert_eq!(layers[3]["name"], "Paper");
        let read = run(&paint, "canvas.read", &json!({ "picture": "Field" })).unwrap().said;
        assert!(read.contains("200 × 100") && read.contains("- Title: text \"Field\", added by Mobius and not kept yet") && read.contains("- Paper: pixels"), "{read}");
        assert!(run(&paint, "canvas.read", &json!({})).unwrap().said.contains("- Field (200 × 100)"));
        // Saved again by Paint, the layers stay proposed until kept.
        let mut again = doc.clone();
        again["layers"][0]["x"] = json!(0);
        paint.save("Field", &again, None).unwrap();
        assert_eq!(paint.read("Field").unwrap()["layers"][1]["proposed"], doc["layers"][1]["proposed"]);
    }

    #[test]
    fn a_bad_layer_changes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let paint = picture(dir.path());
        let before = fs::read(dir.path().join("canvas/Field.ora")).unwrap();
        assert!(run(&paint, "canvas.add_layers", &json!({ "picture": "Field", "layers": [{ "name": "Ok", "shapes": [{ "shape": "rect", "x": 0, "y": 0, "w": 5, "h": 5, "color": "#000000" }] }, { "name": "Bad", "shapes": [{ "shape": "rect", "x": 0, "y": 0, "w": 5, "h": 5, "color": "red" }] }] })).is_err());
        assert!(run(&paint, "canvas.add_layers", &json!({ "picture": "Field", "layers": [{ "name": "Off", "shapes": [{ "shape": "rect", "x": 500, "y": 500, "w": 5, "h": 5, "color": "#000000" }] }] })).is_err());
        // A slider Paint does not have is named, and not left out in silence.
        let why = run(&paint, "canvas.add_layers", &json!({ "picture": "Field", "layers": [{ "name": "Warmer", "adjust": { "brightness": 5 } }] })).err().unwrap();
        assert!(why.contains("there is no slider brightness"), "{why}");
        assert!(run(&paint, "canvas.add_layers", &json!({ "picture": "Nowhere", "layers": [{ "name": "A", "adjust": {} }] })).is_err());
        assert_eq!(fs::read(dir.path().join("canvas/Field.ora")).unwrap(), before);
    }

    #[test]
    fn flats_are_drawn_with_smooth_edges_inside_their_box() {
        let (png, x, y) = flats(&[json!({ "shape": "polygon", "points": [[10, 10], [30, 10], [20, 30]], "color": "#ff0000" })], 100, 100).unwrap();
        assert_eq!((x, y), (10, 10));
        assert!(png.starts_with(b"\x89PNG"));
        // 20 × 20 pixels: the PNG's header says so.
        assert_eq!(&png[16..24], &[0, 0, 0, 20, 0, 0, 0, 20]);
    }
}
