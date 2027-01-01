//! Mobius checking the publications it lays out: `publish.check` reads `publish/<folder>/<name>.json` and says, page by
//! page, what would go wrong in print: pictures that are not there, items off the paper, text frames with no story,
//! stories no frame shows, pages on masters that do not exist, and, story by story, about how much of its frames the
//! words fill (an estimate from the type sizes: the app measures exactly and shows a + on overset frames).
use serde_json::{Value, json};

pub const CHECK: &str = "publish.check";

pub fn is_publish_tool(name: &str) -> bool {
    name == CHECK
}

pub fn tool_descriptions() -> Vec<Value> {
    vec![json!({ "name": CHECK, "capability": "files.read", "resource_arg": "path", "resource_folder": "publish/",
        "description": "Read a publication from the Page layout app and say what would go wrong in print: pictures that are missing, items off the paper or past the bleed, text frames without a story, stories no frame shows, missing masters, and for each story about how full its frames are (an estimate from the type sizes; over 100% means words are cut off, so add a page or frame, make frames bigger or cut words). Use it after writing or changing a publication, and fix what it finds before saying it is done.",
        "input_schema": { "type": "object", "properties": {
            "path": { "type": "string", "description": "The publication's path in the workspace: publish/<folder>/<name>.json." } }, "required": ["path"] } })]
}

/// A file's path inside its app's folder (`app/<folder>/<name>.json` less `app/`).
pub fn path_in(args: &Value, app: &str, what: &str) -> Result<String, String> {
    let path = args.get("path").and_then(Value::as_str).map(str::trim).filter(|p| !p.is_empty()).ok_or_else(|| format!("Say which {what}: {app}/<folder>/<name>.json."))?;
    let inner = path.strip_prefix(&format!("{app}/")).unwrap_or(path);
    if !inner.ends_with(".json") || inner.matches('/').count() != 1 {
        return Err(format!("{path} is not a {what}: they are {app}/<folder>/<name>.json."));
    }
    Ok(inner.to_owned())
}

fn num(v: &Value, key: &str) -> Option<f64> {
    v.get(key).and_then(Value::as_f64).filter(|x| x.is_finite())
}

/// Millimetres in a point.
const PT: f64 = 25.4 / 72.0;

/// The look of one kind of block: size in points and line height, as the app's defaults (publish-format.ts DEFAULT_STYLES) with the file's styles over them.
fn style(doc: &Value, block: &str) -> (f64, f64, f64) {
    let (size, leading, space) = match block {
        "h1" => (26.0, 1.1, 9.0),
        "h2" => (15.0, 1.2, 4.5),
        "h3" => (11.5, 1.25, 3.0),
        _ => (10.5, 1.45, 6.0),
    };
    let s = doc.get("styles").and_then(|s| s.get(block));
    let get = |k: &str, d: f64| s.and_then(|s| num(s, k)).unwrap_or(d);
    (get("size", size).clamp(5.0, 120.0), get("leading", leading).clamp(0.8, 3.0), get("space", space).clamp(0.0, 200.0))
}

/// About how tall a story's words stand set in a column `width` mm wide, in mm.
fn story_height(doc: &Value, markdown: &str, width: f64) -> f64 {
    let mut total = 0.0;
    for block in markdown.split("\n\n").map(str::trim).filter(|b| !b.is_empty()) {
        let (kind, text) = match block {
            b if b.starts_with("### ") => ("h3", &b[4..]),
            b if b.starts_with("## ") => ("h2", &b[3..]),
            b if b.starts_with("# ") => ("h1", &b[2..]),
            b => ("body", b),
        };
        let (size, leading, space) = style(doc, kind);
        // A line of type holds about two characters to each em of its width (an average letter is half an em wide).
        let per_line = (width / (size * PT * 0.5)).max(1.0);
        let lines: f64 = text.lines().map(|l| (l.chars().count() as f64 / per_line).ceil().max(1.0)).sum();
        total += lines * size * leading * PT + space * PT;
    }
    total
}

/// What `publish.check` says of a publication's text. `exists` says whether a picture's `src` is in its files folder.
pub fn report(text: &str, exists: &dyn Fn(&str) -> bool) -> Result<Value, String> {
    let doc: Value = serde_json::from_str(text).map_err(|e| format!("the publication could not be read: {e}"))?;
    let page = doc.get("page").cloned().unwrap_or(Value::Null);
    let (pw, ph) = (num(&page, "w").unwrap_or(210.0), num(&page, "h").unwrap_or(297.0));
    let bleed = num(&page, "bleed").unwrap_or(0.0);
    let pages = doc.get("pages").and_then(Value::as_array).ok_or("the publication has no pages list")?;
    let masters: Vec<&str> = doc.get("masters").and_then(Value::as_array).map(|m| m.iter().filter_map(|m| m.get("id").and_then(Value::as_str)).collect()).unwrap_or_default();
    let stories = doc.get("stories").and_then(Value::as_object).cloned().unwrap_or_default();
    let mut notes: Vec<String> = Vec::new();
    // Each story's frames: the area its words have, as columns of a width and a height.
    let mut space: std::collections::BTreeMap<String, Vec<(f64, f64)>> = std::collections::BTreeMap::new();
    for (n, p) in pages.iter().enumerate() {
        let at = format!("Page {}", n + 1);
        if let Some(m) = p.get("master").and_then(Value::as_str)
            && !masters.contains(&m)
        {
            notes.push(format!("{at} is on master {m}, which the publication does not have."));
        }
        for item in p.get("items").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default() {
            let id = item.get("id").and_then(Value::as_str).unwrap_or("?");
            let kind = item.get("kind").and_then(Value::as_str).unwrap_or("");
            let (x, y, w, h) = (num(item, "x").unwrap_or(0.0), num(item, "y").unwrap_or(0.0), num(item, "w").unwrap_or(0.0), num(item, "h").unwrap_or(0.0));
            let (x0, x1, y0, y1) = (x.min(x + w), x.max(x + w), y.min(y + h), y.max(y + h));
            if x1 <= 0.0 || y1 <= 0.0 || x0 >= pw || y0 >= ph {
                notes.push(format!("{at}: {kind} {id} is off the paper."));
            } else if x0 < -bleed - 0.5 || y0 < -bleed - 0.5 || x1 > pw + bleed + 0.5 || y1 > ph + bleed + 0.5 {
                notes.push(format!("{at}: {kind} {id} runs past the {bleed} mm bleed; it is cut there."));
            }
            match kind {
                "text" => match item.get("story").and_then(Value::as_str) {
                    Some(s) if stories.contains_key(s) => {
                        let cols = num(item, "columns").unwrap_or(1.0).clamp(1.0, 4.0);
                        let gutter = num(item, "gutter").unwrap_or(5.0).max(0.0);
                        let col_w = ((w.abs() - gutter * (cols - 1.0)) / cols).max(1.0);
                        for _ in 0..cols as usize {
                            space.entry(s.to_owned()).or_default().push((col_w, h.abs()));
                        }
                    }
                    Some(s) => notes.push(format!("{at}: text frame {id} shows story {s}, which is not in stories.")),
                    None => notes.push(format!("{at}: text frame {id} has no story, so it prints empty.")),
                },
                "picture" => match item.get("src").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                    Some(src) if exists(src) => {}
                    Some(src) => notes.push(format!("{at}: picture {id} shows {src}, which is not in the publication's files.")),
                    None => notes.push(format!("{at}: picture frame {id} has no picture.")),
                },
                "shape" | "line" | "number" => {}
                other => notes.push(format!("{at}: {id} is a \"{other}\", which Page layout does not know.")),
            }
        }
    }
    let mut fill = serde_json::Map::new();
    for (id, words) in &stories {
        let Some(frames) = space.get(id) else {
            notes.push(format!("Story {id} is in no text frame, so none of it prints."));
            continue;
        };
        let markdown = words.as_str().unwrap_or("");
        // Set across the frames' columns in turn: the share of their height the words need.
        let need: f64 = frames.iter().map(|(w, _)| story_height(&doc, markdown, *w)).sum::<f64>() / frames.len() as f64;
        let have: f64 = frames.iter().map(|(_, h)| h).sum();
        let share = (need / have.max(1.0) * 100.0).round();
        if share > 100.0 {
            notes.push(format!("Story {id} likely needs about {share}% of its frames: the end is cut off. Add a page or frame on it, make its frames bigger, or cut words."));
        }
        fill.insert(id.clone(), json!(format!("about {share}%")));
    }
    Ok(json!({ "pages": pages.len(), "paper_mm": [pw, ph], "stories_fill": fill, "notes": notes }))
}

/// What a change to a publication left wrong, for the answer of the tool that changed it. How full a story's frames are
/// is worked out, not measured, so it is never said to be certain.
pub fn after_change(c: &crate::apps::Changed) -> Option<String> {
    let there = crate::apps::looked::files_of(c);
    crate::apps::looked::notes(c, "a publication", |text| report(text, &|src| there(src).is_some()), |note| {
        let meant = ["is off the paper", "mm bleed; it is cut", "has no picture", "likely needs about"];
        Some(!meant.iter().any(|m| note.contains(m)))
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    fn flyer(words: &str) -> serde_json::Value {
        json!({ "version": 1, "page": { "w": 210, "h": 297, "bleed": 3 }, "masters": [{ "id": "A", "items": [] }],
            "pages": [{ "master": "A", "items": [
                { "id": "t1", "kind": "text", "story": "s1", "x": 15, "y": 15, "w": 180, "h": 120, "columns": 2, "gutter": 5 },
                { "id": "p1", "kind": "picture", "x": 15, "y": 140, "w": 180, "h": 100, "src": "Flyer files/green.jpg" },
                { "id": "r1", "kind": "shape", "x": -3, "y": 270, "w": 216, "h": 30 },
            ] }],
            "stories": { "s1": words } })
    }

    #[test]
    fn a_short_flyer_with_its_picture_checks_clean() {
        let r = super::report(&flyer("# Spring fair\n\nOn the green, ten until four.").to_string(), &|s| s == "Flyer files/green.jpg").unwrap();
        assert_eq!(r["notes"], json!([]), "{r}");
        let fill = r["stories_fill"]["s1"].as_str().unwrap();
        let share: f64 = fill.trim_start_matches("about ").trim_end_matches('%').parse().unwrap();
        assert!(share < 20.0, "{fill}");
    }

    #[test]
    fn too_many_words_a_missing_picture_and_stray_items_are_found() {
        let long = "A paragraph of plain words that goes on for a while to fill the frame. ".repeat(12);
        let mut doc = flyer(&vec![long; 20].join("\n\n"));
        let items = doc["pages"][0]["items"].as_array_mut().unwrap();
        items.push(json!({ "id": "t2", "kind": "text", "x": 15, "y": 250, "w": 50, "h": 10 }));
        items.push(json!({ "id": "r2", "kind": "shape", "x": 400, "y": 10, "w": 10, "h": 10 }));
        items.push(json!({ "id": "r3", "kind": "shape", "x": -10, "y": 10, "w": 20, "h": 10 }));
        doc["pages"].as_array_mut().unwrap().push(json!({ "master": "B", "items": [] }));
        doc["stories"]["s9"] = json!("Never shown.");
        let r = super::report(&doc.to_string(), &|_| false).unwrap();
        let notes = r["notes"].to_string();
        for want in ["Story s1 likely needs about", "picture p1 shows Flyer files/green.jpg, which is not", "text frame t2 has no story", "shape r2 is off the paper", "shape r3 runs past the 3 mm bleed", "Page 2 is on master B", "Story s9 is in no text frame"] {
            assert!(notes.contains(want), "{want} in {notes}");
        }
    }

    #[test]
    fn a_path_is_inside_its_app() {
        assert_eq!(super::path_in(&json!({ "path": "publish/Fair/Flyer.json" }), "publish", "publication").as_deref(), Ok("Fair/Flyer.json"));
        assert!(super::path_in(&json!({ "path": "publish/Flyer.json" }), "publish", "publication").is_err());
    }

    #[test]
    fn a_change_finds_a_picture_kept_beside_the_page() {
        use crate::apps::Changed;
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("publish/Fair/Flyer files")).unwrap();
        std::fs::write(dir.path().join("publish/Fair/Flyer files/green.jpg"), "x").unwrap();
        let now = flyer("Ten until four.");
        let says = |now: &str| super::after_change(&Changed { root: dir.path(), path: "publish/Fair/Flyer.json", before: None, now });
        assert_eq!(says(&now.to_string()), None);
        let said = says(&now.to_string().replace("green.jpg", "blue.jpg")).unwrap();
        assert!(said.contains("left 1 thing wrong") && said.contains("blue.jpg, which is not in"), "{said}");
    }
}
