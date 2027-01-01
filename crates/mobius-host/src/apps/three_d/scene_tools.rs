//! Mobius checking the scene files it writes: `scene.check` reads `scene/<folder>/<name>.json` as the 3D app does
//! (Blender's sizes and turns: metres, z up, a cube 2 m across, R = Rz · Ry · Rx, a camera looking down its own -z with
//! its own y up) and says where each object ends up, what the camera's picture takes in, and what looks wrong, so a
//! chair under the floor or a subject outside the picture is seen before the person opens the scene.
use serde_json::{Value, json};

pub const CHECK: &str = "scene.check";
/// `scene.look`: the scene as a picture, drawn by the window (work-cover-draw.ts and scene-look.ts), for the model to see.
pub const LOOK: &str = "scene.look";
/// The window starts its drawing code, reads the scene's pictures and joins its shapes before it can draw.
pub const LOOK_WAIT: std::time::Duration = std::time::Duration::from_secs(40);

/// The picture F12 takes, as the 3D app's (scene-view.ts PICTURE).
const PICTURE: [f64; 2] = [1920.0, 1080.0];
const KINDS: [&str; 11] = ["cube", "sphere", "cylinder", "cone", "torus", "plane", "text", "line", "mesh", "light", "camera"];

pub fn is_scene_tool(name: &str) -> bool {
    name == CHECK || name == LOOK
}

pub fn tool_descriptions() -> Vec<Value> {
    vec![json!({ "name": CHECK, "capability": "files.read", "resource_arg": "path", "resource_folder": "scene/",
        "description": "Read a scene as the 3D app does and say where each object ends up (its size and height in metres), which objects the scene's camera takes in fully, partly or not at all in its picture, and what looks wrong: objects under the floor, unknown kinds, broken meshes, a missing camera or light. Use it after writing or changing a scene, and fix what it finds before saying it is done.",
        "input_schema": { "type": "object", "properties": {
            "path": { "type": "string", "description": "The scene's path in the workspace: scene/<folder>/<name>.json." } }, "required": ["path"] } }),
        json!({ "name": LOOK, "capability": "files.read", "resource_arg": "path", "resource_folder": "scene/",
            "description": "See a scene yourself: the 3D app draws it and shows you the picture. Look after making or changing a scene, and again after each fix: shapes that float, sink into each other or face the wrong way, holes that did not go through, colours and light that do not suit what was asked for. scene.check gives the exact numbers beside it.",
            "input_schema": { "type": "object", "properties": {
                "path": { "type": "string", "description": "The scene's path in the workspace: scene/<folder>/<name>.json." },
                "from": { "type": "string", "enum": FROM, "description": "camera (the default): through the scene's camera, as its picture will be. around: four views in one picture (from a corner, the front, the right and the top), all of it in sight, to check how things stand." },
                "look": { "type": "string", "enum": ["lit", "solid"], "description": "lit (the default): its own lights and materials. solid: plain shading, to see shapes that are too dark or too bright." },
                "frames": { "type": "array", "items": { "type": "integer" }, "description": "Up to four frames of the animation to see it at, through the camera, side by side: how something moves. Without them, the first frame." } }, "required": ["path"] } })]
}

const FROM: [&str; 2] = ["camera", "around"];

/// What `scene.look` asks the window for.
#[derive(Debug, PartialEq, Eq)]
pub struct Look {
    pub from: &'static str,
    pub look: &'static str,
    /// The frames of its animation to see it at, side by side; none for the first.
    pub frames: Vec<u64>,
}

pub fn look_of(args: &Value, path: &str) -> Result<Look, String> {
    let from = args.get("from").and_then(Value::as_str).unwrap_or("camera");
    let from = FROM.into_iter().find(|f| *f == from).ok_or_else(|| format!("{path} can be seen from \"camera\" or \"around\", not \"{from}\"."))?;
    let look = match args.get("look").and_then(Value::as_str) {
        None | Some("lit") => "lit",
        Some("solid") => "solid",
        Some(other) => return Err(format!("A scene can be drawn \"lit\" or \"solid\", not \"{other}\".")),
    };
    let frames: Vec<u64> = args.get("frames").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_u64).take(4).collect()).unwrap_or_default();
    Ok(Look { from, look, frames })
}

/// The window's answer as the model gets it: words, and the picture beside them.
pub fn looked(path: &str, ask: &Look, seen: &Value) -> Result<String, String> {
    let picture = seen.get("picture").and_then(Value::as_str).filter(|p| p.starts_with("data:image/"));
    let Some(picture) = picture else {
        return Err(seen.get("message").and_then(Value::as_str).unwrap_or("The scene could not be drawn.").to_owned());
    };
    let what = if ask.from == "around" { "from a corner (top left), the front (top right), the right (bottom left) and above (bottom right)" } else { "through its camera" };
    let when = if ask.frames.is_empty() { String::new() } else { format!(", at frame{} {}", if ask.frames.len() == 1 { "" } else { "s" }, ask.frames.iter().map(u64::to_string).collect::<Vec<_>>().join(", ")) };
    let notes: Vec<&str> = seen.get("notes").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
    let said = if notes.is_empty() { String::new() } else { format!(" {}", notes.join(" ")) };
    Ok(json!({ "text": format!("scene/{path}, {}, {what}{when}, is shown to you below as a picture.{said}", ask.look), "pictures": [picture] }).to_string())
}

/// The scene's path inside 3D's folder: the workspace path less its `scene/`.
pub fn scene_path(args: &Value) -> Result<String, String> {
    let path = args.get("path").and_then(Value::as_str).map(str::trim).filter(|p| !p.is_empty()).ok_or("Say which scene: scene/<folder>/<name>.json.")?;
    let inner = path.strip_prefix("scene/").unwrap_or(path);
    if !inner.ends_with(".json") || inner.matches('/').count() != 1 {
        return Err(format!("{path} is not a scene: scenes are scene/<folder>/<name>.json."));
    }
    Ok(inner.to_owned())
}

type V3 = [f64; 3];

fn vec3(v: Option<&Value>, d: V3) -> V3 {
    match v.and_then(Value::as_array) {
        Some(a) if a.len() == 3 => [0, 1, 2].map(|i| a[i].as_f64().filter(|x| x.is_finite()).unwrap_or(d[i])),
        _ => d,
    }
}

/// The object's three axes in the world (columns of R = Rz · Ry · Rx, each scaled), as scene-format.ts matrixOf.
fn axes(o: &Value) -> [V3; 3] {
    let [x, y, z] = vec3(o.get("turn"), [0.0; 3]).map(f64::to_radians);
    let s = vec3(o.get("scale"), [1.0; 3]);
    let (cx, sx, cy, sy, cz, sz) = (x.cos(), x.sin(), y.cos(), y.sin(), z.cos(), z.sin());
    [
        [cz * cy * s[0], sz * cy * s[0], -sy * s[0]],
        [(cz * sy * sx - sz * cx) * s[1], (sz * sy * sx + cz * cx) * s[1], cy * sx * s[1]],
        [(cz * sy * cx + sz * sx) * s[2], (sz * sy * cx - cz * sx) * s[2], cy * cx * s[2]],
    ]
}

/// The object's shape in its own space, as a box: Blender's sizes (a cube 2 m across, a sphere of radius 1…).
fn own_box(o: &Value, kind: &str) -> Result<Option<(V3, V3)>, String> {
    Ok(Some(match kind {
        "cube" | "sphere" | "cylinder" | "cone" => ([-1.0; 3], [1.0; 3]),
        "plane" => ([-1.0, -1.0, 0.0], [1.0, 1.0, 0.0]),
        "torus" => ([-1.25, -1.25, -0.25], [1.25, 1.25, 0.25]),
        "text" => {
            let made = mobius_workspace::letters::make(o.get("letters").ok_or("text with no letters")?)?;
            return own_box(&json!({ "mesh": made }), "mesh");
        }
        // Through its points and half its thickness round them: near enough for where it stands.
        "line" => {
            let line = o.get("line").ok_or("a line with no points")?;
            let points: Vec<V3> = line.get("points").and_then(Value::as_array).into_iter().flatten().map(|p| vec3(Some(p.get("at").unwrap_or(p)), [0.0; 3])).collect();
            if points.len() < 2 {
                return Err("a line needs two points or more".into());
            }
            let (lo, hi) = points.iter().fold(([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]), |(lo, hi), p| ([0, 1, 2].map(|i| lo[i].min(p[i])), [0, 1, 2].map(|i| hi[i].max(p[i]))));
            let thick = line.get("thick").and_then(Value::as_f64).unwrap_or(0.1);
            match line.get("form").and_then(Value::as_str) {
                Some("turned") => {
                    let r = points.iter().map(|p| p[0].hypot(p[1])).fold(0.0, f64::max);
                    ([-r, -r, lo[2]], [r, r, hi[2]])
                }
                Some("flat") => ([lo[0], lo[1], 0.0], [hi[0], hi[1], thick]),
                Some("ribbon") => (lo.map(|v| v - thick / 2.0), hi.map(|v| v + thick / 2.0)),
                // A pipe's ends are flat: only across it does it reach further than its points.
                _ => ([0, 1, 2].map(|i| lo[i] - thick / 2.0), [0, 1, 2].map(|i| hi[i] + thick / 2.0)),
            }
        }
        "mesh" => {
            let mesh = o.get("mesh").ok_or("a mesh with no corners")?;
            let p: Vec<f64> = mesh.get("positions").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_f64).collect()).unwrap_or_default();
            let n = p.len() / 3;
            if n == 0 || p.len() % 3 != 0 {
                return Err("its corners are not x y z three at a time".into());
            }
            let idx = mesh.get("indices").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default();
            if idx.len() % 3 != 0 || idx.iter().any(|i| i.as_u64().is_none_or(|i| i as usize >= n)) {
                return Err(format!("its triangles name corners it does not have (it has {n})"));
            }
            let mut lo = [f64::INFINITY; 3];
            let mut hi = [f64::NEG_INFINITY; 3];
            for c in p.chunks(3) {
                for i in 0..3 {
                    lo[i] = lo[i].min(c[i]);
                    hi[i] = hi[i].max(c[i]);
                }
            }
            (lo, hi)
        }
        _ => return Ok(None),
    }))
}

/// The eight corners of the object's own box, where they are in the world.
fn corners(o: &Value, (lo, hi): (V3, V3)) -> Vec<V3> {
    let at = vec3(o.get("at"), [0.0; 3]);
    let ax = axes(o);
    (0..8)
        .map(|k| {
            let p = [if k & 1 == 0 { lo[0] } else { hi[0] }, if k & 2 == 0 { lo[1] } else { hi[1] }, if k & 4 == 0 { lo[2] } else { hi[2] }];
            [0, 1, 2].map(|i| at[i] + ax[0][i] * p[0] + ax[1][i] * p[1] + ax[2][i] * p[2])
        })
        .collect()
}

fn round(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn unit(a: V3) -> V3 {
    let l = dot(a, a).sqrt().max(1e-12);
    a.map(|x| x / l)
}

/// How much of a box the camera's picture takes in: "in", "partly", "outside" or "behind".
fn in_picture(cam: &Value, pts: &[V3]) -> &'static str {
    let at = vec3(cam.get("at"), [0.0; 3]);
    let ax = axes(cam);
    let (right, up, back) = (unit(ax[0]), unit(ax[1]), unit(ax[2]));
    let lens = cam.get("camera").and_then(|c| c.get("lens")).and_then(Value::as_f64).unwrap_or(50.0).clamp(1.0, 500.0);
    // The picture's width spans a 36 mm sensor, its height the same share of the picture's shape.
    let half_w = 18.0 / lens;
    let half_h = half_w * PICTURE[1] / PICTURE[0];
    let (mut inside, mut ahead) = (0, 0);
    let (mut lo, mut hi) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
    for p in pts {
        let d = [p[0] - at[0], p[1] - at[1], p[2] - at[2]];
        let depth = -dot(d, back);
        if depth <= 1e-6 {
            continue;
        }
        ahead += 1;
        let (x, y) = (dot(d, right) / depth / half_w, dot(d, up) / depth / half_h);
        if x.abs() <= 1.0 && y.abs() <= 1.0 {
            inside += 1;
        }
        lo = [lo[0].min(x), lo[1].min(y)];
        hi = [hi[0].max(x), hi[1].max(y)];
    }
    if ahead == 0 {
        "behind"
    } else if inside == pts.len() {
        "in"
    } else if ahead == pts.len() && (hi[0] < -1.0 || lo[0] > 1.0 || hi[1] < -1.0 || lo[1] > 1.0) {
        "outside"
    } else {
        "partly"
    }
}

/// What `scene.check` says of a scene's text.
pub fn report(text: &str) -> Result<Value, String> {
    let doc: Value = serde_json::from_str(text).map_err(|e| format!("the scene could not be read: {e}"))?;
    let objects = doc.get("objects").and_then(Value::as_array).ok_or("the scene has no objects list")?;
    let mut notes: Vec<String> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut shown = Vec::new();
    let mut boxes: Vec<(String, Vec<V3>)> = Vec::new();
    for o in objects {
        let id = o.get("id").and_then(Value::as_str).unwrap_or("");
        let name = o.get("name").and_then(Value::as_str).filter(|n| !n.is_empty()).unwrap_or(id).to_owned();
        if id.is_empty() || !seen.insert(id.to_owned()) {
            notes.push(format!("{name}: its id is missing or used twice; each object needs its own id."));
        }
        let kind = o.get("kind").and_then(Value::as_str).unwrap_or("");
        if !KINDS.contains(&kind) {
            notes.push(format!("{name}: \"{kind}\" is not a kind 3D knows ({}); it is left out.", KINDS.join(", ")));
            continue;
        }
        let hidden = o.get("hidden").and_then(Value::as_bool) == Some(true);
        match own_box(o, kind) {
            Err(why) => notes.push(format!("{name}: {why}; it is left out.")),
            Ok(None) => {
                let at = vec3(o.get("at"), [0.0; 3]).map(round);
                shown.push(json!({ "name": name, "kind": kind, "at": at }));
            }
            Ok(Some(b)) => {
                let pts = corners(o, b);
                let lo = [0, 1, 2].map(|i| pts.iter().map(|p| p[i]).fold(f64::INFINITY, f64::min));
                let hi = [0, 1, 2].map(|i| pts.iter().map(|p| p[i]).fold(f64::NEG_INFINITY, f64::max));
                if hi[2] < -0.001 {
                    notes.push(format!("{name} is wholly under the floor (its top is at z = {}).", round(hi[2])));
                }
                if o.get("modifiers").and_then(Value::as_array).is_some_and(|m| !m.is_empty()) {
                    notes.push(format!("{name}: its size is before its modifiers (an array, a mirror or a shape joined to it makes it bigger, a cut smaller)."));
                }
                let size = [0, 1, 2].map(|i| round(hi[i] - lo[i]));
                let middle = [0, 1, 2].map(|i| round((lo[i] + hi[i]) / 2.0));
                shown.push(json!({ "name": name, "kind": kind, "size_m": size, "lowest_z": round(lo[2]), "highest_z": round(hi[2]), "middle": middle, "hidden": hidden }));
                if !hidden {
                    boxes.push((name, pts));
                }
            }
        }
    }
    let camera_id = doc.get("camera").and_then(Value::as_str);
    let camera = objects.iter().find(|o| camera_id.is_some_and(|c| o.get("id").and_then(Value::as_str) == Some(c))).or_else(|| objects.iter().find(|o| o.get("kind").and_then(Value::as_str) == Some("camera")));
    let picture = camera.map(|cam| {
        let mut sorted = json!({ "camera": cam.get("name").and_then(Value::as_str).unwrap_or("Camera"), "in": [], "partly": [], "outside": [], "behind": [] });
        for (name, pts) in &boxes {
            if let Some(list) = sorted[in_picture(cam, pts)].as_array_mut() {
                list.push(json!(name));
            }
        }
        if !boxes.is_empty() && sorted["in"].as_array().is_some_and(Vec::is_empty) && sorted["partly"].as_array().is_some_and(Vec::is_empty) {
            notes.push("The camera's picture takes in none of the objects: turn or move the camera.".into());
        }
        sorted
    });
    if camera.is_none() {
        notes.push("There is no camera: a picture (F12) or a film needs one.".into());
    }
    if !objects.iter().any(|o| o.get("kind").and_then(Value::as_str) == Some("light")) {
        notes.push("There is no light: in Lit view only the world's light shows the scene.".into());
    }
    Ok(json!({ "objects": shown, "picture": picture, "notes": notes }))
}

/// What a change to a scene left wrong, for the answer of the tool that changed it.
pub fn after_change(c: &crate::apps::Changed) -> Option<String> {
    crate::apps::looked::notes(c, "a scene", report, |note| match note {
        n if n.contains("its size is before its modifiers") => None,
        n if n.starts_with("There is no ") || n.starts_with("The camera's picture") || n.contains("wholly under the floor") => Some(false),
        _ => Some(true),
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    #[test]
    fn a_scene_is_found_by_its_workspace_path() {
        assert_eq!(super::scene_path(&json!({ "path": "scene/Room/Desk.json" })).as_deref(), Ok("Room/Desk.json"));
        assert!(super::scene_path(&json!({ "path": "scene/Desk.json" })).is_err());
        assert!(super::scene_path(&json!({ "path": "scene/Room/Desk.glb" })).is_err());
    }

    /// Blender's start: the cube on the floor, a light, and the camera at (7.4, -6.9, 5) turned (68.4, 0, 47).
    fn start() -> serde_json::Value {
        json!({ "version": 1, "world": { "colour": "#404040", "strength": 1 }, "camera": "camera", "objects": [
            { "id": "cube", "name": "Cube", "kind": "cube", "at": [0, 0, 1], "turn": [0, 0, 0], "scale": [1, 1, 1] },
            { "id": "light", "name": "Light", "kind": "light", "at": [4, 1, 6], "turn": [0, 0, 0], "scale": [1, 1, 1] },
            { "id": "camera", "name": "Camera", "kind": "camera", "at": [7.4, -6.9, 5.0], "turn": [68.4, 0, 47], "scale": [1, 1, 1], "camera": { "lens": 50 } },
        ] })
    }

    #[test]
    fn a_look_is_asked_for_and_told_in_words_with_its_picture() {
        assert_eq!(super::look_of(&json!({}), "a/b.json"), Ok(super::Look { from: "camera", look: "lit", frames: vec![] }));
        assert_eq!(super::look_of(&json!({ "frames": [1, 24, 48] }), "a/b.json").unwrap().frames, [1, 24, 48]);
        assert!(super::look_of(&json!({ "from": "below" }), "a/b.json").is_err());
        assert!(super::look_of(&json!({ "look": "rendered" }), "a/b.json").is_err());
        let around = super::look_of(&json!({ "from": "around", "look": "solid" }), "a/b.json").unwrap();
        let told: serde_json::Value = serde_json::from_str(&super::looked("a/b.json", &around, &json!({ "picture": "data:image/jpeg;base64,AA", "notes": ["Cup: open."] })).unwrap()).unwrap();
        assert_eq!(told["pictures"], json!(["data:image/jpeg;base64,AA"]));
        assert!(told["text"].as_str().unwrap().ends_with("Cup: open."));
        assert_eq!(super::looked("a/b.json", &around, &json!({ "message": "Nothing to see." })).unwrap_err(), "Nothing to see.");
    }

    #[test]
    fn blenders_camera_takes_in_the_cube() {
        let r = super::report(&start().to_string()).unwrap();
        assert_eq!(r["picture"]["in"], json!(["Cube"]));
        assert_eq!(r["objects"][0]["size_m"], json!([2.0, 2.0, 2.0]));
        assert_eq!(r["objects"][0]["lowest_z"], 0.0);
        assert_eq!(r["notes"], json!([]));
    }

    #[test]
    fn the_check_finds_what_is_out_of_the_picture_under_the_floor_or_broken() {
        let mut s = start();
        let objects = s["objects"].as_array_mut().unwrap();
        objects.push(json!({ "id": "far", "name": "Far", "kind": "sphere", "at": [-40, 40, 1], "turn": [0, 0, 0], "scale": [1, 1, 1] }));
        objects.push(json!({ "id": "back", "name": "Back", "kind": "cube", "at": [20, -20, 10], "turn": [0, 0, 0], "scale": [1, 1, 1] }));
        objects.push(json!({ "id": "sunk", "name": "Sunk", "kind": "torus", "at": [0, 0, -2], "turn": [0, 0, 0], "scale": [1, 1, 1] }));
        objects.push(json!({ "id": "bad", "name": "Bad", "kind": "mesh", "at": [0, 0, 0], "turn": [0, 0, 0], "scale": [1, 1, 1], "mesh": { "positions": [0, 0, 0, 1, 0, 0, 0, 1, 0], "indices": [0, 1, 3] } }));
        objects.push(json!({ "id": "cube", "name": "Chair", "kind": "chair", "at": [0, 0, 0] }));
        objects.retain(|o| o["kind"] != "light");
        let r = super::report(&s.to_string()).unwrap();
        assert_eq!(r["picture"]["in"], json!(["Cube"]));
        assert_eq!(r["picture"]["outside"], json!(["Far"]));
        assert_eq!(r["picture"]["behind"], json!(["Back"]));
        let notes = r["notes"].to_string();
        for want in ["Sunk is wholly under the floor", "Bad: its triangles name corners it does not have (it has 3)", "Chair: its id is missing or used twice", "\\\"chair\\\" is not a kind", "There is no light"] {
            assert!(notes.contains(want), "{want} in {notes}");
        }
    }

    #[test]
    fn a_long_lens_crops_the_cube() {
        let mut s = start();
        s["objects"][2]["camera"]["lens"] = json!(400);
        let r = super::report(&s.to_string()).unwrap();
        assert_eq!(r["picture"]["partly"], json!(["Cube"]));
    }

    #[test]
    fn a_change_says_only_what_it_left_wrong() {
        use crate::apps::looked::tests::changed;
        let (good, mut odd) = (start(), start());
        assert_eq!(super::after_change(&changed("scene/A/B.json", None, &good.to_string())), None);
        odd["objects"][0]["modifiers"] = json!([{ "kind": "bevel", "size": 0.02 }]);
        odd["objects"][0]["at"] = json!([0, 0, -4]);
        let said = super::after_change(&changed("scene/A/B.json", Some(&good.to_string()), &odd.to_string())).unwrap();
        assert!(said.contains("look at this, and leave it if it is meant") && said.contains("under the floor") && !said.contains("before its modifiers"), "{said}");
    }
}
