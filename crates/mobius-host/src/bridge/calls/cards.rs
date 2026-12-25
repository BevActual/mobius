//! Calls from the window about Cards.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn cards_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        match (namespace, method) {
            // Cards: every review one row of a CSV beside the deck (`<deck> files/reviews.csv`), read and written whole.
            ("cards", "reviews") => Ok(match args.first().and_then(Value::as_str) {
                Some(path) => match self.cards.texts_beside(path, "csv") {
                    Ok(files) => json!({ "text": files.into_iter().find(|(name, _)| name == "reviews").map(|(_, text)| text).unwrap_or_default() }),
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                None => json!({ "ok": false, "message": "which deck?" }),
            }),
            ("cards", "setReviews") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str)) {
                (Some(path), Some(text)) => match self.cards.put_text_beside(path, "reviews.csv", text) {
                    Ok(value) => {
                        (self.emit)("mobius:cards-changed", json!({ "path": path, "by": "person" }));
                        value
                    }
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                _ => json!({ "ok": false, "message": "a deck and its reviews are needed" }),
            }),
            // An Anki package (base64), each of its decks made a deck of its own in `folder` (Anki when not given).
            ("cards", "bringAnki") => Ok(match args.first().and_then(Value::as_str) {
                Some(data) if data.len() <= 400 * 1024 * 1024 => {
                    let folder = args.get(1).and_then(Value::as_str).filter(|f| !f.trim().is_empty()).unwrap_or("Anki");
                    match base64::Engine::decode(&base64::engine::general_purpose::STANDARD, data) {
                        Ok(bytes) => self.bring_anki(&bytes, folder),
                        Err(_) => json!({ "ok": false, "message": "that file could not be read" }),
                    }
                }
                Some(_) => json!({ "ok": false, "message": "that package is too big (300 MB at most)" }),
                None => json!({ "ok": false, "message": "an Anki package is needed" }),
            }),
            ("cards", _) => Ok(self.notes_call(&self.cards, "mobius:cards-changed", method, args)),
            _ => not_listed(namespace, method),
        }
    }
}
