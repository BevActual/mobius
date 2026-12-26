//! A whole film from one ask (docs/design/film-from-one-ask.md): Mobius sets out what each part of the film would be,
//! and the person sees it with a price for each part, in the chat and in Video, before anything is made. The plan is
//! kept as `.film-plan.json` in the project's folder. The window makes it (film-maker.ts), when the person says so.

use std::path::Path;

use mobius_workspace::video::Video;
use serde_json::{Map, Value, json};

pub const TOOL: &str = "video.plan_film";
const FILE: &str = ".film-plan.json";
const MAX_PARTS: usize = 60;
/// What can be shown, in the film's order, and what is heard over it.
const SHOWN: [&str; 6] = ["footage", "title", "new", "scene", "animation", "picture"];

pub fn is_plan_tool(name: &str) -> bool {
    name == TOOL
}

pub fn tool_descriptions() -> Vec<Value> {
    let text = |d: &str| json!({ "type": "string", "description": d });
    let number = |d: &str| json!({ "type": "number", "description": d });
    vec![json!({
        "name": TOOL,
        "description": "Set out a whole film for the person to look over: its shots in order, its music, what is said and the sounds. They see each part with what it costs, can leave parts out or have them made another way, and press Make it; nothing is made or spent before that, so call this instead of making the parts yourself. Look at video.clips first and use their footage where it fits; for each other shot choose what suits it and costs least: a title card, a picture of theirs with a slow move, an animation (motion/) or 3D scene (scene/) you have built first with the file tools, and a new shot from a video model only for what those cannot do. A new plan for the same project takes the place of the last.",
        "capability": "files.read", "resource_arg": "project", "resource_folder": "video/",
        "input_schema": { "type": "object", "properties": {
            "project": text("The Video project; made when it is not there."),
            "says": text("One or two sentences to the person: what their footage covers and what the rest is."),
            "shape": { "type": "string", "enum": ["16:9", "9:16", "1:1"] },
            "shots": { "type": "array", "description": "In the film's order.", "items": { "type": "object", "properties": {
                "kind": { "type": "string", "enum": SHOWN, "description": "footage: part of a clip; title: a title card; new: made by a video model; scene: a 3D scene's animation through its camera; animation: one made in Motion; picture: a photo." },
                "name": text("Two or three words for it, such as Bay to headland."),
                "seconds": number("How long it lasts in the film. A scene or an animation lasts as long as it is."),
                "clip": text("footage: the clip's name in the project."),
                "in": number("footage: where in the clip it starts, in seconds."),
                "title": text("Words over the shot, or a title card's own words."),
                "color": text("title: the card's color, #rrggbb."),
                "words": text("new: what happens and how the camera moves. scene: with these the scene is made real by a video model, which costs money; without, it is shown as it is, free."),
                "joins": { "type": "boolean", "description": "new: starts on the last picture of the shot before and ends on the first of the next." },
                "file": text("scene, animation or picture: its path, such as scene/Camera.json, motion/Route.json or photos/Cape/Bay.jpg.")
            }, "required": ["kind", "name"] } },
            "music": { "type": "object", "description": "A song made for the film.", "properties": { "words": text("The style, the instruments, the mood and how fast."), "lyrics": text("Words to sing. Without them it has no singing.") }, "required": ["words"] },
            "lines": { "type": "array", "description": "What is read aloud in the person's chosen voice.", "items": { "type": "object", "properties": { "at": number("Seconds into the film."), "text": text("The words.") }, "required": ["at", "text"] } },
            "sounds": { "type": "array", "items": { "type": "object", "properties": { "at": number("Seconds into the film."), "seconds": number("How long, up to 30."), "words": text("What is heard, such as waves on a beach.") }, "required": ["at", "seconds", "words"] } }
        }, "required": ["project", "says", "shots"] }
    })]
}

fn text(v: &Value, key: &str, most: usize) -> Option<String> {
    v[key].as_str().map(str::trim).filter(|t| !t.is_empty()).map(|t| t.chars().take(most).collect())
}

fn number(v: &Value, key: &str, low: f64, high: f64) -> Option<f64> {
    v[key].as_f64().filter(|n| n.is_finite()).map(|n| (n.clamp(low, high) * 100.0).round() / 100.0)
}

fn color(v: &Value) -> String {
    let given = v["color"].as_str().unwrap_or("");
    if given.len() == 7 && given.starts_with('#') && given[1..].chars().all(|c| c.is_ascii_hexdigit()) { given.to_lowercase() } else { "#1d2b53".into() }
}

/// How long a 3D scene's animation or one made in Motion lasts, as its app reads it.
fn own_length(kind: &str, file: &Path) -> Option<f64> {
    let doc: Value = serde_json::from_str(&std::fs::read_to_string(file).ok()?).ok()?;
    let long = if kind == "scene" {
        let (a, n) = (&doc["animation"], |v: &Value, or: f64| v.as_f64().filter(|n| *n > 0.0).unwrap_or(or));
        (n(&a["end"], 120.0) - n(&a["start"], 1.0) + 1.0) / n(&a["fps"], 24.0)
    } else {
        doc["stage"]["duration"].as_f64().unwrap_or(4.0)
    };
    Some((long.clamp(0.1, 60.0) * 100.0).round() / 100.0)
}

/// One shot as asked for, or why it cannot be.
fn shot(asked: &Value, project: &Path, workspace: &Path) -> Result<Map<String, Value>, String> {
    let kind = asked["kind"].as_str().unwrap_or("");
    let name = text(asked, "name", 60).ok_or("Each shot needs a name.")?;
    let mut out = Map::new();
    let mut put = |k: &str, v: Value| { out.insert(k.into(), v); };
    put("kind", json!(kind));
    put("name", json!(name));
    if let Some(title) = text(asked, "title", 200) {
        put("title", json!(title));
    }
    let seconds = number(asked, "seconds", 0.5, 60.0);
    match kind {
        "footage" => {
            let clip = text(asked, "clip", 300).ok_or(format!("{name}: clip must name one of the project's clips."))?;
            let file = project.join(&clip);
            if clip.contains(['/', '\\']) || !file.is_file() {
                return Err(format!("{name}: the project has no clip named {clip}. video.clips lists them."));
            }
            let from = number(asked, "in", 0.0, 86_400.0).unwrap_or(0.0);
            let mut long = seconds.unwrap_or(4.0);
            if let Some(ms) = mobius_workspace::video::duration_ms(&file) {
                let whole = ms as f64 / 1000.0;
                if from >= whole - 0.2 {
                    return Err(format!("{name}: {clip} is {whole:.1} seconds long, so it cannot start at {from}."));
                }
                long = long.min(((whole - from) * 100.0).floor() / 100.0);
            }
            put("clip", json!(clip));
            put("in", json!(from));
            put("seconds", json!(long));
        }
        "title" => {
            put("color", json!(color(asked)));
            put("seconds", json!(seconds.unwrap_or(3.0).min(30.0)));
        }
        "new" => {
            let joins = asked["joins"].as_bool().unwrap_or(false);
            let words = text(asked, "words", 3000);
            if words.is_none() && !joins {
                return Err(format!("{name}: words must say what happens in the shot."));
            }
            put("words", json!(words.unwrap_or_default()));
            put("joins", json!(joins));
            put("seconds", json!(seconds.unwrap_or(4.0).min(15.0)));
        }
        "scene" | "animation" | "picture" => {
            let folder = match kind { "scene" => "scene/", "animation" => "motion/", _ => "photos/" };
            let file = text(asked, "file", 500).ok_or(format!("{name}: file must be its path."))?;
            let file = if file.starts_with(folder) { file } else { format!("{folder}{file}") };
            if file.split(['/', '\\']).any(|p| p.is_empty() || p.starts_with('.')) || !workspace.join(&file).is_file() {
                return Err(format!("{name}: there is no {file}. Make it first, then plan the film."));
            }
            put("file", json!(file));
            if kind == "scene" {
                if let Some(words) = text(asked, "words", 3000) {
                    put("words", json!(words));
                    put("real", json!(true));
                }
            }
            // A scene or an animation lasts as long as it is, unless less of it is wanted.
            let own = if kind == "picture" { None } else { own_length(kind, &workspace.join(&file)) };
            let long = match (seconds, own) {
                (Some(s), Some(own)) => s.min(own),
                (s, own) => s.or(own).unwrap_or(4.0),
            };
            put("seconds", json!(long));
        }
        _ => return Err(format!("{name}: kind must be one of {}.", SHOWN.join(", "))),
    }
    Ok(out)
}

/// The plan as kept, from what Mobius asked for.
fn plan_of(args: &Value, project: &Path, workspace: &Path, now: u64) -> Result<Value, String> {
    let list = |key: &str| args[key].as_array().cloned().unwrap_or_default();
    let mut parts = Vec::new();
    for asked in list("shots") {
        parts.push(shot(&asked, project, workspace)?);
    }
    if parts.is_empty() {
        return Err("shots must have at least one shot.".into());
    }
    let whole: f64 = parts.iter().map(|p| p.get("seconds").and_then(Value::as_f64).unwrap_or(4.0)).sum();
    let part = |v: Value| v.as_object().cloned().unwrap_or_default();
    if let Some(words) = text(&args["music"], "words", 900) {
        let mut song = part(json!({ "kind": "song", "name": "Song", "words": words, "seconds": (whole * 100.0).round() / 100.0 }));
        if let Some(lyrics) = text(&args["music"], "lyrics", 5000) {
            song.insert("lyrics".into(), json!(lyrics));
        }
        parts.push(song);
    }
    for line in list("lines") {
        let said = text(&line, "text", 1000).ok_or("Each line needs its text.")?;
        parts.push(part(json!({ "kind": "line", "name": said.chars().take(60).collect::<String>(), "text": said, "at": number(&line, "at", 0.0, whole).unwrap_or(0.0) })));
    }
    for sound in list("sounds") {
        let words = text(&sound, "words", 400).ok_or("Each sound needs its words.")?;
        parts.push(part(json!({ "kind": "sound", "name": words.chars().take(60).collect::<String>(), "words": words, "at": number(&sound, "at", 0.0, whole).unwrap_or(0.0), "seconds": number(&sound, "seconds", 0.5, 30.0).unwrap_or(4.0) })));
    }
    if parts.len() > MAX_PARTS {
        return Err(format!("A plan can have {MAX_PARTS} parts at most."));
    }
    for (i, p) in parts.iter_mut().enumerate() {
        p.insert("id".into(), json!(format!("p{}", i + 1)));
    }
    let shape = args["shape"].as_str().filter(|s| ["16:9", "9:16", "1:1"].contains(s));
    let mut plan = json!({ "version": 1, "at": now, "state": "plan", "says": text(args, "says", 600).unwrap_or_default(), "parts": parts });
    if let Some(shape) = shape {
        plan["shape"] = json!(shape);
    }
    Ok(plan)
}

/// Keeps a new plan for a project. Answers the project's name, and what to tell the agent.
pub fn plan(video: &Video, workspace: &Path, args: &Value) -> Result<(String, String), String> {
    let project = text(args, "project", 120).ok_or("project must name a Video project")?;
    video.make_project(&project)?;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    let folder = video.project(&project)?;
    if read(video, &project)?.is_some_and(|p| p["state"] == "making") {
        return Err(format!("{project} is being made now. Wait until it is done, then plan again."));
    }
    let plan = plan_of(args, &folder, workspace, now)?;
    save(video, &project, &plan)?;
    let said = format!("The plan is in front of the person, here and in Video, with what each of its {} parts costs. Nothing has been made or spent. They choose what to make and press Make it themselves, so do not make any of it, change the cut or ask for a go-ahead; end with a short word on what you chose and why.", plan["parts"].as_array().map_or(0, Vec::len));
    Ok((project, said))
}

pub fn read(video: &Video, project: &str) -> Result<Option<Value>, String> {
    let file = video.project(project)?.join(FILE);
    Ok(std::fs::read_to_string(file).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).filter(|p| p["version"] == 1 && p["parts"].is_array()))
}

pub fn save(video: &Video, project: &str, plan: &Value) -> Result<(), String> {
    if plan["version"] != 1 || !plan["parts"].is_array() {
        return Err("that is not a plan".into());
    }
    let folder = video.project(project)?;
    let fresh = folder.join(".film-plan.json.new");
    std::fs::write(&fresh, plan.to_string()).and_then(|()| std::fs::rename(&fresh, folder.join(FILE))).map_err(|e| format!("The plan could not be kept: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace() -> (tempfile::TempDir, Video) {
        let dir = tempfile::tempdir().unwrap();
        let video = Video::new(dir.path());
        video.make_project("Cape").unwrap();
        std::fs::write(dir.path().join("video/Cape/bay.webm"), b"x").unwrap();
        std::fs::create_dir_all(dir.path().join("scene")).unwrap();
        std::fs::write(dir.path().join("scene/Camera.json"), b"{}").unwrap();
        (dir, video)
    }

    #[test]
    fn a_plan_is_kept_with_its_parts_in_order_and_nothing_made() {
        let (dir, video) = workspace();
        let asked = json!({ "project": "Cape", "says": "Two of yours.", "shape": "16:9", "shots": [
            { "kind": "title", "name": "Title", "title": "The Last Cape", "seconds": 2.5, "color": "nonsense" },
            { "kind": "footage", "name": "Bay", "clip": "bay.webm", "in": 1, "seconds": 4 },
            { "kind": "new", "name": "Headland", "joins": true, "seconds": 90 },
            { "kind": "scene", "name": "The camera", "file": "Camera.json", "words": "A real camera on a table" }
        ], "music": { "words": "Slow guitar" }, "lines": [{ "at": 400, "text": "We drove south." }], "sounds": [{ "at": 0, "seconds": 4, "words": "waves" }] });
        let (project, said) = plan(&video, dir.path(), &asked).unwrap();
        assert!(project == "Cape" && said.contains("Nothing has been made"));
        let kept = read(&video, "Cape").unwrap().unwrap();
        let kinds: Vec<&str> = kept["parts"].as_array().unwrap().iter().map(|p| p["kind"].as_str().unwrap()).collect();
        assert_eq!(kinds, ["title", "footage", "new", "scene", "song", "line", "sound"]);
        assert_eq!((&kept["state"], &kept["parts"][0]["color"], &kept["parts"][2]["seconds"], &kept["parts"][3]["file"], &kept["parts"][3]["real"]), (&json!("plan"), &json!("#1d2b53"), &json!(15.0), &json!("scene/Camera.json"), &json!(true)));
        // A line is never after the film's end: 2.5 + 4 + 15 seconds and the scene's own 5.
        assert_eq!(kept["parts"][5]["at"], 26.5);
        assert!(!dir.path().join("video/Cape/cut.json").exists());
    }

    #[test]
    fn what_is_not_there_is_said() {
        let (dir, video) = workspace();
        let ask = |shot: Value| plan(&video, dir.path(), &json!({ "project": "Cape", "says": "", "shots": [shot] })).unwrap_err();
        assert!(ask(json!({ "kind": "footage", "name": "Reef", "clip": "reef.mp4" })).contains("no clip named reef.mp4"));
        assert!(ask(json!({ "kind": "scene", "name": "S", "file": "../secret.json" })).contains("there is no"));
        assert!(ask(json!({ "kind": "new", "name": "N" })).contains("words must say"));
        assert!(ask(json!({ "kind": "hologram", "name": "N" })).contains("kind must be one of"));
        assert!(plan(&video, dir.path(), &json!({ "project": "Cape", "shots": [] })).unwrap_err().contains("at least one"));
        let mut kept = json!({ "version": 1, "state": "making", "parts": [] });
        save(&video, "Cape", &kept).unwrap();
        assert!(ask(json!({ "kind": "title", "name": "T" })).contains("being made now"));
        kept["version"] = json!(2);
        assert!(save(&video, "Cape", &kept).is_err());
    }
}
