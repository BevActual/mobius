//! Calls from the window about Design and Type.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn design_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        match (namespace, method) {
            // A design saved as a website, in the person's own web pages, where the Browser opens it.
            ("designs", "saveSite") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str)) {
                (Some(path), _) if let Some(not) = self.site_not_here(path) => not,
                (Some(path), Some(name)) => crate::apps::design::design_site::read_files(args.get(2).unwrap_or(&Value::Null))
                    .and_then(|files| crate::apps::design::design_site::save(&self.data_dir.join("workspace").join(crate::apps::browser::pages::FOLDER), path, name, &files))
                    .unwrap_or_else(|message| json!({ "ok": false, "message": message })),
                _ => json!({ "ok": false, "message": "a design, a name and its pages are needed" }),
            }),
            ("designs", "site") => Ok(args.first().and_then(Value::as_str).map_or(Value::Null, |path| crate::apps::design::design_site::site_of(&self.data_dir.join("workspace").join(crate::apps::browser::pages::FOLDER), path))),
            ("designs", _) => Ok(self.pages_call("designs", method, args)),
            // Type: an exported font (base64) or UFO folder (path -> text) written beside the typeface, taking the place
            // of the last one; a UFO the person picks, read for the window to bring in.
            ("type", "exportFont") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(path), Some(file), Some(data)) if file.ends_with(".ttf") || file.ends_with(".otf") => match mobius_workspace::notes::from_base64(data) {
                    Some(bytes) => match self.typefaces.put_bytes_beside(path, file, &bytes) {
                        Ok(v) => {
                            (self.emit)("mobius:type-changed", json!({ "path": path, "by": "person" }));
                            v
                        }
                        Err(message) => json!({ "ok": false, "message": message }),
                    },
                    None => json!({ "ok": false, "message": "that font could not be read" }),
                },
                _ => json!({ "ok": false, "message": "a typeface, a font file name and the font are needed" }),
            }),
            ("type", "exportUfo") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_object)) {
                (Some(path), Some(folder), Some(files)) if folder.ends_with(".ufo") => {
                    let files: Vec<(String, String)> = files.iter().filter_map(|(k, v)| v.as_str().map(|t| (k.clone(), t.to_owned()))).collect();
                    match self.typefaces.put_folder_beside(path, folder, &files) {
                        Ok(v) => {
                            (self.emit)("mobius:type-changed", json!({ "path": path, "by": "person" }));
                            v
                        }
                        Err(message) => json!({ "ok": false, "message": message }),
                    }
                }
                _ => json!({ "ok": false, "message": "a typeface, a .ufo folder name and its files are needed" }),
            }),
            // A UFO is only ever read from the person's own pick (the end-to-end tests name theirs instead).
            ("type", "readUfo") => Ok({
                let named = std::env::var_os("MOBIUS_TEST_UFO").map(PathBuf::from);
                match named.or_else(|| self.dialogs.get().and_then(|d| d.pick_folder())) {
                    Some(folder) => crate::apps::design::type_files::read_ufo(&folder).unwrap_or_else(|message| json!({ "ok": false, "message": message })),
                    None => json!({ "ok": false, "cancelled": true }),
                }
            }),
            ("type", _) => Ok(self.notes_call(&self.typefaces, "mobius:type-changed", method, args)),
            _ => not_listed(namespace, method),
        }
    }
}
