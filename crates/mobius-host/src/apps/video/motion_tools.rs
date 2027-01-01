//! Mobius checking the animations it writes: `motion.check` reads `motion/<folder>/<name>.json` as the Motion app plays
//! it and says, layer by layer, when it shows and where it goes, and what looks wrong: layers that never show or never
//! come onto the stage, keys out of time order or outside the layer's time, missing pictures, text wider than the stage.
use serde_json::{Value, json};

pub const CHECK: &str = "motion.check";
const KINDS: [&str; 4] = ["rect", "ellipse", "text", "picture"];

pub fn is_motion_tool(name: &str) -> bool {
    name == CHECK
}

pub fn tool_descriptions() -> Vec<Value> {
    vec![json!({ "name": CHECK, "capability": "files.read", "resource_arg": "path", "resource_folder": "motion/",
        "description": "Read an animation from the Motion app and say, for each layer, when it shows and where it moves, and what looks wrong: layers that never show, never come onto the stage or stay see-through, keys out of order or outside the layer's time, times past the end, missing pictures, text wider than the stage. Use it after writing or changing an animation, and fix what it finds before saying it is done.",
        "input_schema": { "type": "object", "properties": {
            "path": { "type": "string", "description": "The animation's path in the workspace: motion/<folder>/<name>.json." } }, "required": ["path"] } })]
}

fn num(v: Option<&Value>) -> Option<f64> {
    v.and_then(Value::as_f64).filter(|x| x.is_finite())
}

/// A property's keys as (time, value), or one value held throughout.
fn keys(v: Option<&Value>) -> Vec<(f64, f64)> {
    match v {
        Some(Value::Array(list)) => list.iter().filter_map(|k| Some((num(k.get("t"))?, num(k.get("v"))?))).collect(),
        other => num(other).map(|x| vec![(0.0, x)]).unwrap_or_default(),
    }
}

/// The value at `t`, as the app plays it: held before the first key and after the last, straight between (the ease
/// changes the way, not the ends, so the stage's edges are judged well enough by the straight line).
fn at(k: &[(f64, f64)], t: f64, d: f64) -> f64 {
    let Some(first) = k.first() else { return d };
    if t <= first.0 {
        return first.1;
    }
    for w in k.windows(2) {
        if t <= w[1].0 {
            let span = (w[1].0 - w[0].0).max(1e-9);
            return w[0].1 + (w[1].1 - w[0].1) * (t - w[0].0) / span;
        }
    }
    k.last().map_or(d, |l| l.1)
}

fn round(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

/// What `motion.check` says of an animation's text. `exists` says whether a picture's `src` is in its files folder.
pub fn report(text: &str, exists: &dyn Fn(&str) -> bool) -> Result<Value, String> {
    let doc: Value = serde_json::from_str(text).map_err(|e| format!("the animation could not be read: {e}"))?;
    let stage = doc.get("stage").cloned().unwrap_or(Value::Null);
    let (sw, sh) = (num(stage.get("w")).unwrap_or(1920.0), num(stage.get("h")).unwrap_or(1080.0));
    let fps = num(stage.get("fps")).unwrap_or(30.0).max(1.0);
    let duration = num(stage.get("duration")).unwrap_or(4.0).max(0.0);
    let layers = doc.get("layers").and_then(Value::as_array).ok_or("the animation has no layers list")?;
    let mut notes: Vec<String> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut shown = Vec::new();
    for l in layers {
        let id = l.get("id").and_then(Value::as_str).unwrap_or("");
        let name = l.get("name").and_then(Value::as_str).filter(|n| !n.is_empty()).unwrap_or(id).to_owned();
        if id.is_empty() || !seen.insert(id.to_owned()) {
            notes.push(format!("{name}: its id is missing or used twice; each layer needs its own id."));
        }
        let kind = l.get("kind").and_then(Value::as_str).unwrap_or("");
        if !KINDS.contains(&kind) {
            notes.push(format!("{name}: \"{kind}\" is not a kind Motion knows ({}).", KINDS.join(", ")));
            continue;
        }
        let (t_in, t_out) = (num(l.get("in")).unwrap_or(0.0), num(l.get("out")).unwrap_or(duration));
        if t_out <= t_in {
            notes.push(format!("{name} never shows: it goes out at {t_out} s, not after it comes in at {t_in} s."));
        }
        if t_in >= duration {
            notes.push(format!("{name} comes in at {t_in} s, after the animation ends at {duration} s."));
        } else if t_out > duration + 1e-6 {
            notes.push(format!("{name} goes out at {t_out} s, past the end at {duration} s; the end cuts it."));
        }
        let props = l.get("props").cloned().unwrap_or(Value::Null);
        for (prop, v) in props.as_object().into_iter().flatten() {
            let Some(list) = v.as_array() else { continue };
            let times: Vec<f64> = list.iter().filter_map(|k| num(k.get("t"))).collect();
            if times.len() != list.len() {
                notes.push(format!("{name}: a key of {prop} has no time t."));
            }
            if times.windows(2).any(|w| w[1] < w[0]) {
                notes.push(format!("{name}: the keys of {prop} are not in time order."));
            }
            if times.iter().any(|t| *t < t_in - 1e-6 || *t > t_out + 1e-6) {
                notes.push(format!("{name}: some keys of {prop} sit outside its time ({t_in}–{t_out} s), so they never play."));
            }
            if times.iter().any(|t| ((t * fps).round() / fps - t).abs() > 1e-3) {
                notes.push(format!("{name}: keys of {prop} fall between frames at {fps} fps; they snap to the nearest frame."));
            }
        }
        if kind == "picture" {
            match l.get("src").and_then(Value::as_str).filter(|s| !s.is_empty()) {
                Some(src) if exists(src) => {}
                Some(src) => notes.push(format!("{name} shows {src}, which is not in the animation's files.")),
                None => notes.push(format!("{name} is a picture layer with no picture.")),
            }
        }
        // Where it is over its time: the box's edges at each key and at its in and out.
        let (x, y, w, h, scale, opacity) = (keys(props.get("x")), keys(props.get("y")), keys(props.get("w")), keys(props.get("h")), keys(props.get("scale")), keys(props.get("opacity")));
        let mut moments: Vec<f64> = [&x, &y, &w, &h, &scale, &opacity].iter().flat_map(|k| k.iter().map(|(t, _)| *t)).filter(|t| *t >= t_in && *t <= t_out).collect();
        moments.extend([t_in, t_out.min(duration).max(t_in)]);
        moments.sort_by(f64::total_cmp);
        let (box_w, box_h) = if kind == "text" {
            let size = num(l.get("size")).unwrap_or(64.0);
            let longest = l.get("text").and_then(Value::as_str).unwrap_or("").lines().map(|s| s.chars().count()).max().unwrap_or(0) as f64;
            (longest * size * 0.55, size * 1.2)
        } else {
            (0.0, 0.0)
        };
        let mut on_stage = false;
        let mut seen_at = false;
        let mut widest: f64 = 0.0;
        for &t in &moments {
            let s = at(&scale, t, 1.0);
            let bw = if kind == "text" { box_w } else { at(&w, t, 100.0) } * s;
            let bh = if kind == "text" { box_h } else { at(&h, t, 100.0) } * s;
            let (cx, cy) = (at(&x, t, sw / 2.0), at(&y, t, sh / 2.0));
            widest = widest.max(bw);
            if cx + bw / 2.0 > 0.0 && cx - bw / 2.0 < sw && cy + bh / 2.0 > 0.0 && cy - bh / 2.0 < sh {
                on_stage = true;
            }
            if at(&opacity, t, 1.0) > 0.02 {
                seen_at = true;
            }
        }
        if t_out > t_in && !on_stage {
            notes.push(format!("{name} never comes onto the {sw} × {sh} stage."));
        }
        if t_out > t_in && !seen_at {
            notes.push(format!("{name} stays see-through (opacity 0) the whole time."));
        }
        if kind == "text" && widest > sw {
            notes.push(format!("{name}: its words are about {} px wide, wider than the {sw} px stage; make the size smaller or break the line.", widest.round()));
        }
        shown.push(json!({ "name": name, "kind": kind, "shows_s": [round(t_in), round(t_out)], "from": [round(at(&x, t_in, sw / 2.0)), round(at(&y, t_in, sh / 2.0))], "to": [round(at(&x, t_out, sw / 2.0)), round(at(&y, t_out, sh / 2.0))] }));
    }
    Ok(json!({ "stage": [sw, sh], "fps": fps, "duration_s": duration, "layers": shown, "notes": notes }))
}

/// What a change to an animation left wrong, for the answer of the tool that changed it.
pub fn after_change(c: &crate::apps::Changed) -> Option<String> {
    let there = crate::apps::looked::files_of(c);
    crate::apps::looked::notes(c, "an animation", |text| report(text, &|src| there(src).is_some()), |note| {
        let meant = ["past the end at", "fall between frames", "with no picture", "never comes onto", "stays see-through", "wider than the"];
        Some(!meant.iter().any(|m| note.contains(m)))
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    fn title() -> serde_json::Value {
        json!({ "version": 1, "stage": { "w": 1920, "h": 1080, "fps": 30, "duration": 4, "background": "#101418" }, "layers": [
            { "id": "l1", "kind": "rect", "name": "Band", "in": 0, "out": 4, "props": { "x": 960, "y": 540, "w": 1200, "h": 220, "scale": 1, "opacity": 1 } },
            { "id": "l2", "kind": "text", "name": "Title", "in": 0.5, "out": 4, "text": "Spring fair", "size": 120,
              "props": { "x": 960, "y": [{ "t": 0.5, "v": 640, "ease": "out" }, { "t": 1, "v": 540 }], "opacity": [{ "t": 0.5, "v": 0 }, { "t": 1, "v": 1 }] } },
        ] })
    }

    #[test]
    fn the_guides_title_checks_clean() {
        let r = super::report(&title().to_string(), &|_| false).unwrap();
        assert_eq!(r["notes"], json!([]), "{r}");
        assert_eq!(r["layers"][1]["from"], json!([960.0, 640.0]));
        assert_eq!(r["layers"][1]["to"], json!([960.0, 540.0]));
    }

    #[test]
    fn layers_that_never_show_or_go_astray_are_found() {
        let mut doc = title();
        let layers = doc["layers"].as_array_mut().unwrap();
        layers.push(json!({ "id": "l3", "kind": "ellipse", "name": "Ball", "in": 0, "out": 4, "props": { "x": [{ "t": 0, "v": -500 }, { "t": 4, "v": -300 }], "y": 540, "w": 100, "h": 100 } }));
        layers.push(json!({ "id": "l4", "kind": "rect", "name": "Ghost", "in": 1, "out": 2, "props": { "opacity": 0 } }));
        layers.push(json!({ "id": "l5", "kind": "text", "name": "Long", "in": 0, "out": 6, "text": "A very long line of words for one stage", "size": 120,
            "props": { "y": [{ "t": 2, "v": 100 }, { "t": 1, "v": 200 }, { "t": 5, "v": 300 }, { "t": 1.01, "v": 1 }] } }));
        layers.push(json!({ "id": "l6", "kind": "picture", "name": "Logo", "in": 3, "out": 2, "src": "Intro files/logo.png" }));
        layers.push(json!({ "id": "l6", "kind": "video", "name": "Clip" }));
        let r = super::report(&doc.to_string(), &|_| false).unwrap();
        let notes = r["notes"].to_string();
        for want in ["Ball never comes onto", "Ghost stays see-through", "Long goes out at 6 s, past the end", "keys of y are not in time order", "fall between frames", "wider than the 1920 px stage", "Logo never shows", "Logo shows Intro files/logo.png, which is not", "Clip: its id is missing or used twice", "\\\"video\\\" is not a kind"] {
            assert!(notes.contains(want), "{want} in {notes}");
        }
    }

    #[test]
    fn a_change_parts_what_is_wrong_from_what_may_be_meant() {
        use crate::apps::looked::tests::changed;
        let (good, mut odd) = (title(), title());
        assert_eq!(super::after_change(&changed("motion/A/B.json", None, &good.to_string())), None);
        odd["layers"][0]["out"] = json!(6);
        odd["layers"][1]["in"] = json!(2);
        let said = super::after_change(&changed("motion/A/B.json", Some(&good.to_string()), &odd.to_string())).unwrap();
        let (wrong, meant) = said.split_once("leave it if it is meant").unwrap();
        assert!(wrong.contains("sit outside its time") && meant.contains("Band goes out at 6 s, past the end"), "{said}");
    }
}
