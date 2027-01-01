//! CAD.

pub mod cad_tools;

use mobius_workspace::{cad, notes::Notes};
use serde_json::{Value, json};

/// What CAD is given of Mobius: its own files, and a way to keep a file beside a part (which tells the window).
pub struct Cad<'a> {
    pub cad: &'a Notes,
    pub attach: &'a dyn Fn(&str, &str, &[u8]) -> Value,
}

fn failed(message: impl Into<String>) -> Value {
    json!({ "ok": false, "message": message.into() })
}

impl Cad<'_> {
    /// `cad.check` and `cad.export`: the part read from disk (as the agent wrote it) and built with CAD's own kernel.
    pub fn tool(&self, tool: &str, args: &Value) -> Result<Value, String> {
        let path = cad_tools::part_path(args)?;
        let text = self.cad.read(&path)?.get("content").and_then(Value::as_str).unwrap_or_default().to_owned();
        if tool == cad_tools::CHECK {
            let built = cad::build_with(&text, &self.files(Some(&path)))?;
            let mut said = cad_tools::report(&built);
            if !built.components.is_empty() && let Ok(all) = cad::prints(&text, &self.files(Some(&path))) { cad_tools::each(&mut said, &all); }
            if let Some(stress) = cad::stress_words(&text, &self.files(Some(&path))) { said["stress"] = stress; }
            if serde_json::from_str::<Value>(&text).is_ok_and(|v| v.get("mill").is_some()) {
                said["mill"] = cad::mill(&text, &self.files(Some(&path))).map_or_else(|why| json!({ "problem": why }), |job| job.words());
            }
            return Ok(Value::String(said.to_string()));
        }
        let kind = args.get("kind").and_then(Value::as_str).unwrap_or("stl");
        if kind == "gcode" {
            let title = path.rsplit('/').next().unwrap_or(&path).trim_end_matches(".json");
            let saved = self.save_gcode(&path, &cad::mill(&text, &self.files(Some(&path)))?.files(title));
            let Some(files) = saved.get("saved").and_then(Value::as_array) else { return Err(saved.get("message").and_then(Value::as_str).unwrap_or("the G-code could not be saved").to_owned()) };
            let folder = path.rsplit_once('/').map_or("", |(f, _)| f);
            return Ok(Value::String(json!({ "saved": files.iter().filter_map(Value::as_str).map(|f| format!("cad/{folder}/{f}")).collect::<Vec<_>>() }).to_string()));
        }
        let saved = self.export(&path, kind, &text);
        if saved.get("ok") == Some(&Value::Bool(false)) {
            return Err(saved.get("message").and_then(Value::as_str).unwrap_or("the part could not be exported").to_owned());
        }
        let folder = path.rsplit_once('/').map_or("", |(f, _)| f);
        let file = |v: &Value| format!("cad/{folder}/{}", v.get("ref").and_then(Value::as_str).unwrap_or_default().replace("%20", " "));
        let said = saved.get("saved").and_then(Value::as_array).map_or_else(|| json!(file(&saved)), |all| all.iter().map(file).collect());
        Ok(Value::String(json!({ "saved": said }).to_string()))
    }

    /// What the window asks about a part. None for what it asks of any app's files (list, read, save).
    pub fn call(&self, method: &str, args: &[Value]) -> Option<Value> {
        Some(match method {
            // Model: the part built from the window's text (it may not be saved yet), and exported beside it.
            // Mesh files a part brought in are read from its own files folder (`path` is the part), never elsewhere.
            "mesh" => match args.first().and_then(Value::as_str) {
                Some(text) => {
                    let load = self.files(args.get(1).and_then(Value::as_str));
                    cad::build_view(text, &load).map_or_else(failed, |b| cad::mesh_json(&b))
                }
                None => failed("a part is needed"),
            },
            // What there is to print: an assembly's components each by itself, lying as the export for a printer has them.
            "prints" => match args.first().and_then(Value::as_str) {
                Some(text) => cad::prints(text, &self.files(args.get(1).and_then(Value::as_str))).map_or_else(failed, |all| {
                    json!({ "ok": true, "prints": all.iter().map(|p| json!({ "ids": p.ids, "name": p.name, "mesh": cad::mesh_json(&p.built) })).collect::<Vec<_>>() })
                }),
                None => failed("a part is needed"),
            },
            // What a STEP file in the part's files holds (its solids, their names and places), before they are brought in.
            "stepSolids" => match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str)) {
                (Some(path), Some(file)) => match self.files(Some(path))(file) {
                    Some(bytes) => cad::step_json(&bytes).unwrap_or_else(failed),
                    None => failed("that file is not in the part’s files, or is too big (64 MB at most)"),
                },
                _ => failed("a part and one of its files are needed"),
            },
            // The stress check the part's text sets up: seconds of sums, away from the window.
            "stress" => match args.first().and_then(Value::as_str) {
                Some(text) => cad::stress_json(text, &self.files(args.get(1).and_then(Value::as_str))).unwrap_or_else(failed),
                None => failed("a part is needed"),
            },
            // The toolpaths the part's text sets up, and their G-code: seconds too.
            "toolpaths" => match args.first().and_then(Value::as_str) {
                Some(text) => {
                    let path = args.get(1).and_then(Value::as_str);
                    let name = path.map_or("Part", |p| p.rsplit('/').next().unwrap_or(p).trim_end_matches(".json"));
                    cad::mill(text, &self.files(path)).map_or_else(failed, |job| job.json(name))
                }
                None => failed("a part is needed"),
            },
            "saveToolpaths" => match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_array)) {
                (Some(path), Some(files)) if !files.is_empty() && files.len() <= 100 => {
                    let files: Vec<(String, String)> = files.iter().filter_map(|f| Some((f.get("name")?.as_str()?.to_owned(), f.get("text")?.as_str()?.to_owned()))).collect();
                    self.save_gcode(path, &files)
                }
                _ => failed("a part and its G-code files are needed"),
            },
            // A drawing's views (front, top, right, from a corner) on CAD's exact kernel.
            "drawing" => match args.first().and_then(Value::as_str) {
                Some(text) => cad::drawing(text, &self.files(args.get(1).and_then(Value::as_str))).map_or_else(failed, |d| json!({ "ok": true, "drawing": d })),
                None => failed("a part is needed"),
            },
            // A drawing laid out on its sheet, saved beside the part as `<name> drawing.dxf` or `.svg` (the new one
            // taking the old one's place).
            "saveDrawing" => match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(path), Some(kind @ ("dxf" | "svg")), Some(content)) if content.len() <= 32 << 20 => {
                    let name = path.rsplit('/').next().unwrap_or(path).trim_end_matches(".json").to_owned();
                    let file = format!("{name} drawing.{kind}");
                    if let Some(old) = self.cad.asset_file(path, &format!("{name} files/{file}")) {
                        let _ = std::fs::remove_file(old);
                    }
                    (self.attach)(path, &file, content.as_bytes())
                }
                _ => failed("a part, a kind (dxf or svg) and the drawing are needed"),
            },
            "export" => match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(path), Some(kind), Some(text)) => self.export(path, kind, text),
                _ => failed("a part, a kind (stl, obj, 3mf or step) and its text are needed"),
            },
            _ => return None,
        })
    }

    /// Reads the files a CAD part brought in (meshes, STEP), only from that part's own files, 64 MB each at most.
    fn files<'a>(&'a self, part: Option<&'a str>) -> impl Fn(&str) -> Option<Vec<u8>> + 'a {
        move |file| part.and_then(|p| self.cad.asset_file(p, file)).filter(|f| std::fs::metadata(f).is_ok_and(|m| m.len() <= 64 << 20)).and_then(|f| std::fs::read(f).ok())
    }

    /// A CAD part exported beside itself as `<name> files/<name>.<kind>`: STEP from the exact kernel, STL, OBJ or 3MF from
    /// the mesh. Exported again, the new file takes the old one's place, as a CAD app's export does, so the folder keeps
    /// one copy of each kind (and a link to it stays good). The window's Export and Mobius's `cad.export` both come here.
    fn export(&self, path: &str, kind: &str, text: &str) -> Value {
        let name = path.rsplit('/').next().unwrap_or(path).trim_end_matches(".json").to_owned();
        let load = self.files(Some(path));
        let files: Result<Vec<(String, Vec<u8>)>, String> = match kind {
            "step" => cad::step(text, &load).map(|b| vec![(format!("{name}.step"), b)]),
            "obj" => cad::build_with(text, &load).map(|built| vec![(format!("{name}.obj"), cad::obj(&built, &name))]),
            // For a printer, an assembly comes apart: one 3MF with every component side by side, or an STL for each.
            "3mf" => cad::prints(text, &load).and_then(|all| cad::three_mf_plate(&all, &name)).map(|b| vec![(format!("{name}.3mf"), b)]),
            "stl" => cad::prints(text, &load).map(|all| {
                let mut taken: Vec<String> = Vec::new();
                all.iter().map(|p| {
                    if p.ids.is_empty() { return (format!("{name}.stl"), cad::stl(&p.built, &name)) }
                    let own: String = p.name.chars().map(|c| if c.is_control() || "\\/:*?\"<>|%#".contains(c) { ' ' } else { c }).collect();
                    let own = match own.trim().trim_end_matches('.') { "" => "Component", o => o };
                    let mut file = format!("{name} - {own}.stl");
                    let mut k = 2;
                    while taken.contains(&file.to_lowercase()) { file = format!("{name} - {own} {k}.stl"); k += 1; }
                    taken.push(file.to_lowercase());
                    (file, cad::stl(&p.built, &p.name))
                }).collect()
            }),
            _ => Err("the kind is stl, obj, 3mf or step".to_owned()),
        };
        let files = match files { Ok(f) => f, Err(e) => return failed(e) };
        let mut last = failed("there is nothing to export");
        let mut saved = Vec::new();
        for (file, bytes) in &files {
            if let Some(old) = self.cad.asset_file(path, &format!("{name} files/{file}")) {
                let _ = std::fs::remove_file(old);
            }
            last = (self.attach)(path, file, bytes);
            if last.get("ok") == Some(&Value::Bool(false)) { return last }
            saved.push(json!({ "name": last["name"], "ref": last["ref"] }));
        }
        if saved.len() > 1 { last["saved"] = json!(saved); }
        last
    }

    /// Toolpaths' G-code kept with the part's files, each file in the place of an earlier one with its name.
    fn save_gcode(&self, path: &str, files: &[(String, String)]) -> Value {
        let title = path.rsplit('/').next().unwrap_or(path).trim_end_matches(".json");
        let mut saved = Vec::new();
        for (name, text) in files {
            if !name.ends_with(".nc") || name.contains(['/', '\\']) { return failed("G-code files are named .nc") }
            if let Some(old) = self.cad.asset_file(path, &format!("{title} files/{name}")) {
                let _ = std::fs::remove_file(old);
            }
            let got = (self.attach)(path, name, text.as_bytes());
            if got.get("ok") == Some(&Value::Bool(false)) { return got }
            saved.push(got.get("ref").and_then(Value::as_str).unwrap_or(name).replace("%20", " "));
        }
        json!({ "ok": true, "saved": saved })
    }
}
