//! Calls from the window about Money.
use super::super::*;

impl Bridge {
    pub(in crate::bridge) fn money_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        match (namespace, method) {
            // Money: a book's transactions, one CSV a year beside it (`<book> files/<year>.csv`), read and written whole.
            ("money", "years") => Ok(match args.first().and_then(Value::as_str) {
                Some(path) => match self.money.texts_beside(path, "csv") {
                    Ok(years) => Value::Array(years.into_iter().filter(|(y, _)| y.len() == 4 && y.bytes().all(|b| b.is_ascii_digit())).map(|(year, text)| json!({ "year": year, "text": text })).collect()),
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                None => json!({ "ok": false, "message": "which book?" }),
            }),
            ("money", "setYear") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str), args.get(2).and_then(Value::as_str)) {
                (Some(path), Some(year), Some(text)) if year.len() == 4 && year.bytes().all(|b| b.is_ascii_digit()) => match self.money.put_text_beside(path, &format!("{year}.csv"), text) {
                    Ok(value) => {
                        (self.emit)("mobius:money-changed", json!({ "path": path, "by": "person" }));
                        value
                    }
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                _ => json!({ "ok": false, "message": "a book, a year and its transactions are needed" }),
            }),
            // A receipt dropped on Money: its words, read on this computer, before anything is kept.
            ("money", "readReceipt") => Ok(match (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_str)) {
                (Some(name), Some(data)) => match mobius_workspace::photos::base64_decode(data).map_err(|e| e.to_string()).and_then(|bytes| mobius_workspace::reading::read_bytes(name, &bytes, None)) {
                    Ok(read) => json!({ "lines": read.lines.iter().take(400).map(|l| l.text()).collect::<Vec<_>>() }),
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                _ => json!({ "ok": false, "message": "a file's name and its data are needed" }),
            }),
            // Investing: prices and pretend-money orders, from the person's own practice account (apps/money/broker.rs).
            ("money", _) if let Some(said) = crate::apps::money::broker::Broker::new(self.secrets.as_ref(), &self.data_dir).call(method, args) => Ok(said),
            // Rules: tested on the past, and followed with practice money (apps/money/runs.rs).
            ("money", _) if let Some(said) = crate::apps::money::runs::call(&self.secrets, &self.data_dir, method, args) => {
                if matches!(method, "runRule" | "stopRule" | "stopRules" | "removeRule") {
                    (self.emit)("mobius:money-rules", Value::Null);
                }
                Ok(said)
            }
            // What people expect: a prediction market's questions, read and never bet on (apps/money/expect.rs).
            ("money", _) if let Some(said) = crate::apps::money::expect::call(method, args) => Ok(said),
            ("money", _) => Ok(self.notes_call(&self.money, "mobius:money-changed", method, args)),
            _ => not_listed(namespace, method),
        }
    }
}
