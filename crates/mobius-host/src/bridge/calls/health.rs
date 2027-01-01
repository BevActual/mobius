//! Calls from the window about Health.
use super::super::*;
use mobius_workspace::health::foods;

/// The files beside a record that a call may name: what they hold, and a year (`food-2026`).
fn is_year_file(name: &str) -> bool {
    name.split_once('-').is_some_and(|(kind, year)| ["food", "sets", "numbers"].contains(&kind) && year.len() == 4 && year.bytes().all(|b| b.is_ascii_digit()))
}

impl Bridge {
    pub(in crate::bridge) fn health_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        match (namespace, method) {
            // What happened, one CSV a year of each kind, read and written whole.
            ("health", "years") => Ok(match text(0) {
                Some(path) => match self.health.texts_beside(path, "csv") {
                    Ok(files) => Value::Array(files.into_iter().filter(|(name, _)| is_year_file(name)).map(|(name, text)| json!({ "name": name, "text": text })).collect()),
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                None => json!({ "ok": false, "message": "which record?" }),
            }),
            ("health", "setYear") => Ok(match (text(0), text(1).filter(|n| is_year_file(n)), text(2)) {
                (Some(path), Some(name), Some(text)) => match self.health.put_text_beside(path, &format!("{name}.csv"), text) {
                    Ok(value) => {
                        (self.emit)("mobius:health-changed", json!({ "path": path, "by": "person" }));
                        value
                    }
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                _ => json!({ "ok": false, "message": "a record, a year and what happened in it are needed" }),
            }),
            // The food table: what words said to have been eaten, foods for words being typed, one food, and what has a lot of something.
            ("health", "readMeal") => Ok(foods::read_meal(&text(0).unwrap_or_default().chars().take(1000).collect::<String>())),
            ("health", "foods") => Ok(Value::Array(foods::search(text(0).unwrap_or_default(), 12))),
            ("health", "food") => Ok(text(0).and_then(foods::food).unwrap_or(Value::Null)),
            ("health", "richIn") => Ok(Value::Array(foods::rich_in(text(0).unwrap_or_default(), 6))),
            ("health", _) => Ok(self.notes_call(&self.health, "mobius:health-changed", method, args)),
            _ => not_listed(namespace, method),
        }
    }
}
