//! Calls from the window about Files.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn files_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        match (namespace, method) {
            // The person looking through their own workspace: read only, and inside it.
            ("files", "list") => Ok(self.workspace.browse(arg(0).as_str().unwrap_or("")).unwrap_or_else(|error| json!({ "error": error }))),
            // The person's own actions in Files. The agent has none of these: it only reads, writes and edits.
            ("files", "newFolder" | "rename" | "move" | "copy" | "trash" | "putBack") => {
                let text = |i: usize| arg(i).as_str().unwrap_or("").to_owned();
                let done = match method {
                    "newFolder" => self.workspace.new_folder(&text(0), &text(1)),
                    "rename" => self.workspace.rename(&text(0), &text(1)),
                    "move" => self.workspace.move_to(&text(0), &text(1)),
                    "copy" => self.workspace.copy_to(&text(0), &text(1)),
                    "trash" => self.workspace.trash(&text(0)),
                    _ => self.workspace.put_back(&text(0), &text(1)),
                };
                // A file opened from Google Drive keeps its way back there when it moves.
                if let (Ok(path), "rename" | "move") = (&done, method) {
                    let _ = lock(&self.google_drive).moved(&text(0), path);
                }
                Ok(match done {
                    Ok(path) => json!({ "ok": true, "path": path }),
                    Err(error) => json!({ "ok": false, "error": error }),
                })
            }
            // Recents and Search everywhere: across the whole workspace, newest first or by name.
            ("files", "recent") => Ok(self.workspace.recent(arg(0).as_u64().map_or(100, |n| n as usize)).unwrap_or_else(|error| json!({ "error": error }))),
            ("files", "find") => Ok(self.workspace.find_named(arg(0).as_str().unwrap_or(""), arg(1).as_u64().map_or(200, |n| n as usize)).unwrap_or_else(|error| json!({ "error": error }))),
            // A file as other people and programs take it, for the person to attach, send or paste: a document or a note
            // as Word, a workbook as Excel, a deck as PowerPoint (drawn by the window, in `deck`), anything else as it is.
            ("files", "copyOut") => {
                let path = arg(0).as_str().unwrap_or("").to_owned();
                let most = arg(1).as_u64().unwrap_or(200 * 1024 * 1024).min(200 * 1024 * 1024);
                let (top, inner) = path.split_once('/').unwrap_or(("", &path));
                let made = match top {
                    "docs" if inner.ends_with(".md") => self.docs.word_copy(inner, None),
                    "notes" if inner.ends_with(".md") => self.notes.word_copy(inner, None),
                    "sheets" if inner.ends_with(".csv") && inner.matches('/').count() == 1 => self.sheets.excel_copy(inner.split('/').next().unwrap_or("")),
                    "slides" if inner.ends_with(".md") => match arg(2).as_str() {
                        Some(deck) => self.slides.powerpoint_copy(inner, deck),
                        None => Err("a deck has to be drawn first".to_owned()),
                    },
                    _ => self.workspace.file_copy(&path, most),
                };
                Ok(match made {
                    Ok((name, bytes)) if bytes.len() as u64 <= most => json!({ "ok": true, "name": name, "base64": base64::Engine::encode(&base64::engine::general_purpose::STANDARD, bytes) }),
                    Ok(_) => json!({ "ok": false, "error": format!("it is bigger than {} MB", most / (1024 * 1024)) }),
                    Err(error) => json!({ "ok": false, "error": error }),
                })
            }
            // The person's own: files from this computer added to a folder, and .zip archives made and unpacked.
            ("files", "addFile" | "compress" | "extract") => {
                let text = |i: usize| arg(i).as_str().unwrap_or("").to_owned();
                let done = match method {
                    "addFile" => {
                        let data = arg(2).as_str().unwrap_or("");
                        if data.len() > 280 * 1024 * 1024 {
                            Err("that file is too big to add here (limit 200 MB)".to_owned())
                        } else {
                            base64::Engine::decode(&base64::engine::general_purpose::STANDARD, data)
                                .map_err(|_| "that file could not be read".to_owned())
                                .and_then(|bytes| self.workspace.add_file(&text(0), &text(1), &bytes))
                        }
                    }
                    "compress" => {
                        let paths: Vec<String> = arg(0).as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect()).unwrap_or_default();
                        self.workspace.compress(&paths, &text(1))
                    }
                    _ => self.workspace.extract(&text(0)),
                };
                Ok(match done {
                    Ok(path) => json!({ "ok": true, "path": path }),
                    Err(error) => json!({ "ok": false, "error": error }),
                })
            }
            ("files", "trashList") => Ok(self.workspace.trash_list().unwrap_or_else(|error| json!({ "error": error }))),
            // Deleting for good: only ever from the person's own Empty Trash or Delete Immediately, after they confirm.
            ("files", "emptyTrash") => Ok(match self.workspace.empty_trash(arg(0).as_str().unwrap_or("")) {
                Ok(gone) => json!({ "ok": true, "gone": gone }),
                Err(error) => json!({ "ok": false, "error": error }),
            }),
            // Space in Files: a look at the file, read only (the person's own, not the agent's).
            ("files", "peek") => Ok(match self.workspace.locate(arg(0).as_str().unwrap_or("")) {
                Ok(path) => crate::apps::files::peek::peek(&path),
                Err(error) => json!({ "kind": "none", "reason": error }),
            }),
            ("files", "show") => {
                if let (Ok(path), Some(d)) = (self.workspace.locate(arg(0).as_str().unwrap_or("")), self.dialogs.get()) {
                    d.show_path(&path);
                }
                Ok(Value::Null)
            }
            _ => not_listed(namespace, method),
        }
    }
}
