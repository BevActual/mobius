//! Calls from the window about comments, and a document open in several places.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn open_documents_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        match (namespace, method) {
            // Comments on anything in the workspace, kept per document in `.comments/` (see mobius_workspace::comments).
            ("comments", "list" | "all" | "set") => {
                let store = mobius_workspace::comments::Comments::new(self.data_dir.join("workspace"));
                let s = |i: usize| arg(i).as_str().unwrap_or("");
                let done = match method {
                    "list" => store.list(s(0), s(1)),
                    "all" => store.all(s(0)),
                    _ => store.set(s(0), s(1), arg(2)),
                };
                Ok(match done {
                    Ok(value) => {
                        if method == "set" {
                            (self.emit)("mobius:comments-changed", json!({ "app": s(0) }));
                        }
                        value
                    }
                    Err(e) => failed(e),
                })
            }
            // The live copy of a document open in tabs and windows (live_docs.rs): each window's editor syncs through it.
            ("live", "join" | "seed" | "push" | "since" | "compact" | "file" | "fileIs" | "leave" | "alive") => {
                let now = std::time::Instant::now();
                let s = |i: usize| arg(i).as_str().unwrap_or("").to_owned();
                let n = |i: usize| arg(i).as_u64().unwrap_or(0);
                let tell = |said: Option<crate::sync::live_docs::Said>| if let Some((name, payload)) = said { (self.emit)(name, payload) };
                Ok(match method {
                    "join" => self.live.join(&s(0), now),
                    "seed" => self.live.seed(&s(0), &s(1), n(2), arg(3).clone(), now),
                    "push" => {
                        let steps = arg(3).as_array().cloned().unwrap_or_default();
                        let (answer, said) = self.live.push(&s(0), &s(1), n(2), steps, now);
                        tell(said);
                        answer
                    }
                    "since" => self.live.since(&s(0), n(1)),
                    "compact" => self.live.compact(&s(0), &s(1), n(2), arg(3).clone(), now),
                    "file" => self.live.file(&s(0)),
                    "fileIs" => self.live.file_is(&s(0), s(1)),
                    "leave" => {
                        tell(self.live.leave(&s(0), &s(1)));
                        json!({ "ok": true })
                    }
                    _ => {
                        let clients: Vec<String> = arg(0).as_array().map(|a| a.iter().filter_map(|c| c.as_str().map(str::to_owned)).collect()).unwrap_or_default();
                        for said in self.live.alive(&clients, now) {
                            tell(Some(said));
                        }
                        json!({ "ok": true })
                    }
                })
            }
            _ => not_listed(namespace, method),
        }
    }
}
