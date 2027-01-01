//! Calls from the window about CAD.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn cad_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        match (namespace, method) {
            // Model: the part built from the window's text (it may not be saved yet), and exported beside it.
            // Mesh files a part brought in are read from its own files folder (`path` is the part), never elsewhere.
            ("cad", "mesh") => Ok(match args.first().and_then(Value::as_str) {
                Some(text) => {
                    let load = self.cad_files(args.get(1).and_then(Value::as_str));
                    mobius_workspace::cad::build_view(text, &load).map_or_else(cad_failed, |b| mobius_workspace::cad::mesh_json(&b))
                }
                None => cad_failed("a part is needed"),
            }),
            // What there is to print: an assembly's components each by itself, lying as the export for a printer has them.
            ("cad", "prints") => Ok(match args.first().and_then(Value::as_str) {
                Some(text) => mobius_workspace::cad::prints(text, &self.cad_files(args.get(1).and_then(Value::as_str))).map_or_else(cad_failed, |all| {
                    json!({ "ok": true, "prints": all.iter().map(|p| json!({ "ids": p.ids, "name": p.name, "mesh": mobius_workspace::cad::mesh_json(&p.built) })).collect::<Vec<_>>() })
                }),
                None => cad_failed("a part is needed"),
            }),
            // What a STEP file in the part's files holds (its solids, their names and places), before they are brought in.
            ("cad", "stepSolids") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str)) {
                (Some(path), Some(file)) => match self.cad_files(Some(path))(file) {
                    Some(bytes) => mobius_workspace::cad::step_json(&bytes).unwrap_or_else(cad_failed),
                    None => cad_failed("that file is not in the part’s files, or is too big (64 MB at most)"),
                },
                _ => cad_failed("a part and one of its files are needed"),
            }),
            // The stress check the part's text sets up: seconds of sums, away from the window.
            ("cad", "stress") => Ok(match args.first().and_then(Value::as_str) {
                Some(text) => mobius_workspace::cad::stress_json(text, &self.cad_files(args.get(1).and_then(Value::as_str))).unwrap_or_else(cad_failed),
                None => cad_failed("a part is needed"),
            }),
            // The toolpaths the part's text sets up, and their G-code: seconds too.
            ("cad", "toolpaths") => Ok(match args.first().and_then(Value::as_str) {
                Some(text) => {
                    let path = args.get(1).and_then(Value::as_str);
                    let name = path.map_or("Part", |p| p.rsplit('/').next().unwrap_or(p).trim_end_matches(".json"));
                    mobius_workspace::cad::mill(text, &self.cad_files(path)).map_or_else(cad_failed, |job| job.json(name))
                }
                None => cad_failed("a part is needed"),
            }),
            ("cad", "saveToolpaths") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_array)) {
                (Some(path), Some(files)) if !files.is_empty() && files.len() <= 100 => {
                    let files: Vec<(String, String)> = files.iter().filter_map(|f| Some((f.get("name")?.as_str()?.to_owned(), f.get("text")?.as_str()?.to_owned()))).collect();
                    self.save_gcode(path, &files)
                }
                _ => cad_failed("a part and its G-code files are needed"),
            }),
            // A drawing's views (front, top, right, from a corner) on CAD's exact kernel.
            ("cad", "drawing") => Ok(match args.first().and_then(Value::as_str) {
                Some(text) => mobius_workspace::cad::drawing(text, &self.cad_files(args.get(1).and_then(Value::as_str))).map_or_else(cad_failed, |d| json!({ "ok": true, "drawing": d })),
                None => cad_failed("a part is needed"),
            }),
            // A drawing laid out on its sheet, saved beside the part as `<name> drawing.dxf` or `.svg` (the new one
            // taking the old one's place).
            ("cad", "saveDrawing") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(path), Some(kind @ ("dxf" | "svg")), Some(content)) if content.len() <= 32 << 20 => {
                    let name = path.rsplit('/').next().unwrap_or(path).trim_end_matches(".json").to_owned();
                    let file = format!("{name} drawing.{kind}");
                    if let Some(old) = self.cad.asset_file(path, &format!("{name} files/{file}")) {
                        let _ = std::fs::remove_file(old);
                    }
                    self.notes_call(&self.cad, "mobius:cad-changed", "attach", &[json!(path), json!(file), json!(mobius_workspace::photos::base64_encode(content.as_bytes()))])
                }
                _ => cad_failed("a part, a kind (dxf or svg) and the drawing are needed"),
            }),
            ("cad", "export") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(path), Some(kind), Some(text)) => self.cad_export(path, kind, text),
                _ => cad_failed("a part, a kind (stl, obj, 3mf or step) and its text are needed"),
            }),
            ("cad", _) => Ok(self.notes_call(&self.cad, "mobius:cad-changed", method, args)),
            _ => not_listed(namespace, method),
        }
    }
}
