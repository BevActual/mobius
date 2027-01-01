//! Mobius checking the CAD parts it writes: after writing `cad/<folder>/<name>.json` with the file tools, `cad.check`
//! builds the part with the same kernel the CAD app uses and says what came out (its size, volume, pieces, the shapes
//! that could not be made, and what a printer would make of it), so a mistake is seen before the person opens it.
//! `cad.export` then saves it for a printer or another CAD app beside the part, as CAD's own Export does.
use serde_json::{Value, json};

pub const CHECK: &str = "cad.check";
pub const EXPORT: &str = "cad.export";

pub fn is_cad_tool(name: &str) -> bool {
    name == CHECK || name == EXPORT
}

pub fn tool_descriptions() -> Vec<Value> {
    let path = json!({ "type": "string", "description": "The part's path in the workspace: cad/<folder>/<name>.json." });
    vec![
        json!({ "name": CHECK, "capability": "files.read", "resource_arg": "path", "resource_folder": "cad/",
            "description": "Build a CAD part as the CAD app does and say what came out: its size in mm (width x, depth y, height z), volume, how many separate pieces it is in, each shape that could not be made and why, and for 3D printing how much hangs over steeper than 45° and how much sits on the bed. Use it after writing or changing a part, and fix what it finds before saying the part is done.",
            "input_schema": { "type": "object", "properties": { "path": path }, "required": ["path"] } }),
        json!({ "name": EXPORT, "capability": "files.write", "resource_arg": "path", "resource_folder": "cad/",
            "description": "Save a CAD part as a file for a printer or another CAD app, kept beside the part as `<name> files/<name>.<kind>` (a new export takes the old one's place): stl or 3mf for 3D printing, obj for 3D apps, step for CAD apps (exact curves; needs CAD's kernel), gcode for a milling machine (from the toolpaths set up in the part's `mill`; one file for each tool on a hobby machine). An assembly's components come out each by itself for printing, turned the way they need least support: an stl file for each, or side by side in one 3mf; those marked `fit` are left out. Check the part first.",
            "input_schema": { "type": "object", "properties": {
                "path": path,
                "kind": { "type": "string", "enum": ["stl", "3mf", "obj", "step", "gcode"] } }, "required": ["path", "kind"] } }),
    ]
}

/// The part's path inside CAD's folder: the workspace path less its `cad/`.
pub fn part_path(args: &Value) -> Result<String, String> {
    let path = args.get("path").and_then(Value::as_str).map(str::trim).filter(|p| !p.is_empty()).ok_or("Say which part: cad/<folder>/<name>.json.")?;
    let inner = path.strip_prefix("cad/").unwrap_or(path);
    if !inner.ends_with(".json") || inner.matches('/').count() != 1 {
        return Err(format!("{path} is not a part: parts are cad/<folder>/<name>.json."));
    }
    Ok(inner.to_owned())
}

fn round(x: f64, places: i32) -> f64 {
    let k = 10f64.powi(places);
    (x * k).round() / k
}

/// What `cad.check` says of a built part.
pub fn report(built: &mobius_workspace::cad::Built) -> Value {
    let size: Vec<f64> = (0..3).map(|i| round(built.max[i] - built.min[i], 2)).collect();
    let (overhang, base) = mobius_workspace::cad::print_areas(built);
    let mut notes = Vec::new();
    if built.pieces == 0 {
        notes.push("Nothing is left: the cuts take away everything, or no shape adds.".to_owned());
    } else if built.pieces > 1 && built.components.is_empty() {
        notes.push(format!("The part is in {} separate pieces: shapes that should join do not touch.", built.pieces));
    }
    if !built.problems.is_empty() {
        notes.push("Some shapes were left out (see problems).".to_owned());
    }
    if built.pieces > 0 && base < 1.0 {
        notes.push("Nothing sits flat on the bed (z at its lowest): a printer needs a flat base, or supports.".to_owned());
    }
    let mut said = json!({
        "size_mm": size,
        "lowest_z": round(built.min[2], 2),
        "volume_mm3": round(built.volume, 1),
        "pieces": built.pieces,
        "triangles": built.triangles.len() / 3,
        "problems": built.problems.iter().map(|(id, why)| json!({ "shape": id, "why": why })).collect::<Vec<_>>(),
        "printing": { "overhang_mm2": round(overhang, 0), "on_bed_mm2": round(base, 0) },
        "notes": notes,
    });
    if !built.components.is_empty() {
        said["components"] = built.components.iter().map(|c| json!({ "id": c.id, "volume_mm3": round(c.volume, 1), "size_mm": (0..3).map(|i| round(c.max[i] - c.min[i], 2)).collect::<Vec<_>>(), "from": c.min.map(|v| round(v, 2)) })).collect();
    }
    said
}

/// How each of an assembly's components prints by itself: together they never do.
pub fn each(said: &mut Value, all: &[mobius_workspace::cad::Print]) {
    said["printing"] = all.iter().map(|p| {
        let (overhang, base) = mobius_workspace::cad::print_areas(&p.built);
        json!({ "component": p.name, "count": p.ids.len(), "size_mm": (0..3).map(|i| round(p.built.max[i] - p.built.min[i], 2)).collect::<Vec<_>>(), "pieces": p.built.pieces, "overhang_mm2": round(overhang, 0), "on_bed_mm2": round(base, 0) })
    }).collect();
    if let Some(notes) = said["notes"].as_array_mut() {
        notes.retain(|n| !n.as_str().is_some_and(|n| n.starts_with("Nothing sits flat")));
        for p in all.iter().filter(|p| p.built.pieces > 1) { notes.push(json!(format!("{} is in {} separate pieces: shapes that should join do not touch.", p.name, p.built.pieces))); }
    }
}

/// What a change to a part left wrong, for the answer of the tool that changed it: the part is built as CAD builds it.
/// How it prints is for `cad.check`, as not every part is printed.
pub fn after_change(c: &crate::apps::Changed) -> Option<String> {
    use crate::apps::looked::{Found, broken, files_of, tell};
    let there = files_of(c);
    let load = |file: &str| there(file).filter(|f| std::fs::metadata(f).is_ok_and(|m| m.len() <= 64 << 20)).and_then(|f| std::fs::read(f).ok());
    let found = |text: &str| mobius_workspace::cad::build_with(text, &load).map(|built| {
        let mut f = Found::default();
        for (id, why) in &built.problems {
            f.wrong(format!("The shape {id} is left out: {}.", why.trim_end_matches('.')));
        }
        if built.pieces == 0 {
            f.open("Nothing is left of the part: no shape adds, or the cuts take away everything.");
        } else if built.pieces > 1 && built.components.is_empty() {
            f.open(format!("The part is in {} separate pieces: shapes that should join do not touch.", built.pieces));
        }
        f
    });
    match found(c.now) {
        // Building takes time, so the part as it was is only built when there is something to hold against it.
        Ok(now) if now == Found::default() => None,
        Ok(now) => tell(now, &c.before.and_then(|t| found(t).ok()).unwrap_or_default()),
        Err(why) => Some(broken("a part", &format!("It says: {}.", why.trim_end_matches('.')))),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    #[test]
    fn a_part_is_found_by_its_workspace_path() {
        assert_eq!(super::part_path(&json!({ "path": "cad/Desk/Bracket.json" })).as_deref(), Ok("Desk/Bracket.json"));
        assert_eq!(super::part_path(&json!({ "path": "Desk/Bracket.json" })).as_deref(), Ok("Desk/Bracket.json"));
        assert!(super::part_path(&json!({ "path": "cad/Bracket.json" })).is_err());
        assert!(super::part_path(&json!({ "path": "cad/Desk/Bracket.step" })).is_err());
        assert!(super::part_path(&json!({})).is_err());
    }

    #[test]
    fn a_check_says_the_size_the_pieces_and_what_was_left_out() {
        let part = json!({ "version": 1, "shapes": [
            { "id": "s1", "kind": "box", "size": [60, 40, 5], "at": [0, 0, 0] },
            { "id": "s2", "kind": "cylinder", "r": 3, "h": 5, "at": [0, 0, 0], "op": "cut" },
            { "id": "s3", "kind": "box", "size": [10, 10, 10], "at": [100, 0, 20] },
            { "id": "s4", "kind": "prism", "points": [[0, 0]], "h": 5 },
        ] });
        let built = mobius_workspace::cad::build(&part.to_string()).unwrap();
        let r = super::report(&built);
        assert_eq!(r["size_mm"], json!([135.0, 40.0, 30.0]));
        assert_eq!(r["pieces"], 2);
        assert_eq!(r["problems"][0]["shape"], "s4");
        let volume = r["volume_mm3"].as_f64().unwrap();
        assert!((volume - (60.0 * 40.0 * 5.0 - std::f64::consts::PI * 9.0 * 5.0 + 1000.0)).abs() < 20.0, "{volume}");
        assert!(r["notes"].as_array().unwrap().iter().any(|n| n.as_str().unwrap().contains("2 separate pieces")));
        assert!(r["printing"]["on_bed_mm2"].as_f64().unwrap() > 2000.0);
    }

    #[test]
    fn a_change_says_which_shape_is_left_out_and_what_came_apart() {
        use crate::apps::looked::tests::changed;
        let one = json!({ "version": 1, "shapes": [{ "id": "s1", "kind": "box", "at": [0, 0, 0], "size": [10, 10, 10] }] });
        let mut two = one.clone();
        two["shapes"].as_array_mut().unwrap().push(json!({ "id": "s2", "kind": "box", "at": [30, 0, 0], "size": [10, 10, 10] }));
        two["shapes"].as_array_mut().unwrap().push(json!({ "id": "s3", "kind": "lump" }));
        assert_eq!(super::after_change(&changed("cad/A/B.json", None, &one.to_string())), None);
        let said = super::after_change(&changed("cad/A/B.json", Some(&one.to_string()), &two.to_string())).unwrap();
        assert!(said.contains("The shape s3 is left out") && said.contains("in 2 separate pieces"), "{said}");
        assert_eq!(super::after_change(&changed("cad/A/B.json", Some(&two.to_string()), &two.to_string())), None);
    }
}
