//! Calls from the window about notebooks.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn notebooks_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        match (namespace, method) {
            // Notebook: a cell runs in the notebook's own kernel, in its folder; `lang` is the notebook's kernel name.
            ("notebooks", "run") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(path), Some(lang), Some(code)) => match self.notebook_pages.folder_of(path) {
                    Ok(dir) => self.notebooks.run_in(&dir, &format!("notebooks/{path}"), crate::apps::code::code_notebook::Lang::of(lang), code),
                    Err(e) => json!({ "ok": false, "message": e.to_string() }),
                },
                _ => json!({ "ok": false, "message": "a notebook, its language and a cell are needed" }),
            }),
            ("notebooks", "vars") => Ok(match args.first().and_then(Value::as_str) {
                Some(path) => self.notebooks.vars(&format!("notebooks/{path}")),
                None => json!({ "ok": false, "message": "which notebook?" }),
            }),
            ("notebooks", "stop") => Ok(match args.first().and_then(Value::as_str) {
                Some(path) => self.notebooks.stop(&format!("notebooks/{path}")),
                None => json!({ "ok": false, "message": "which notebook?" }),
            }),
            ("notebooks", _) => Ok(self.notes_call(&self.notebook_pages, "mobius:notebooks-changed", method, args)),
            _ => not_listed(namespace, method),
        }
    }
}
