//! Calls from the window about Forms.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn forms_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        match (namespace, method) {
            // Forms: the answers, one CSV beside the form (`<form> files/answers.csv`), read and written whole.
            ("forms", "answers") => Ok(match args.first().and_then(Value::as_str) {
                Some(path) => match self.forms.texts_beside(path, "csv") {
                    Ok(files) => json!({ "text": files.into_iter().find(|(name, _)| name == "answers").map(|(_, text)| text).unwrap_or_default() }),
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                None => json!({ "ok": false, "message": "which form?" }),
            }),
            ("forms", "setAnswers") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str)) {
                (Some(path), Some(text)) => match self.forms.put_text_beside(path, "answers.csv", text) {
                    Ok(value) => {
                        (self.emit)("mobius:forms-changed", json!({ "path": path, "by": "person" }));
                        value
                    }
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                _ => json!({ "ok": false, "message": "a form and its answers are needed" }),
            }),
            // A file someone attached to an answer: kept with the form's files under a name of its own.
            ("forms", "keep") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(path), Some(file), Some(data)) if !file.is_empty() && !file.contains(['/', '\\']) && !file.starts_with('.') && !file.eq_ignore_ascii_case("answers.csv") => {
                    self.notes_call(&self.forms, "mobius:forms-changed", "attach", &[json!(path), json!(file), json!(data)])
                }
                _ => json!({ "ok": false, "message": "a form, a file name and its data are needed" }),
            }),
            ("forms", _) => Ok(self.notes_call(&self.forms, "mobius:forms-changed", method, args)),
            _ => not_listed(namespace, method),
        }
    }
}
