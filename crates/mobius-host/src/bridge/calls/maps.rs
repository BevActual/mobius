//! Calls from the window about Maps.
use super::super::*;
use base64::Engine as _;

impl Bridge {
    pub(in crate::bridge) fn maps_calls(&self, namespace: &str, method: &str, args: &[Value]) -> Out {
        let number = |i: usize| args.get(i).and_then(Value::as_u64).and_then(|n| u32::try_from(n).ok());
        match (namespace, method) {
            // One tile of the streets, as it is looked at.
            ("maps", "tile") => Ok(match (number(0), number(1), number(2)) {
                (Some(z), Some(x), Some(y)) => match self.streets.tile(z, x, y) {
                    Ok(bytes) => json!({ "ok": true, "base64": base64::engine::general_purpose::STANDARD.encode(bytes) }),
                    Err(message) => json!({ "ok": false, "message": message }),
                },
                _ => json!({ "ok": false, "message": "which part of the map?" }),
            }),
            // The world's cities, which come with Mobius.
            ("maps", "cities") => Ok(Value::String(crate::apps::maps::cities().to_owned())),
            // Only when the person pressed Enter on it: the words go to OpenStreetMap.
            ("maps", "find") => Ok(match self.streets.look_up(args.first().and_then(Value::as_str).unwrap_or_default()) {
                Ok(places) => json!({ "ok": true, "places": places }),
                Err(message) => json!({ "ok": false, "message": message }),
            }),
            ("maps", "kept") => Ok(json!(self.streets.kept())),
            ("maps", "forget") => Ok(match self.streets.forget() {
                Ok(()) => json!({ "ok": true }),
                Err(message) => json!({ "ok": false, "message": message }),
            }),
            ("maps", _) => Ok(self.notes_call(&self.maps, "mobius:maps-changed", method, args)),
            _ => not_listed(namespace, method),
        }
    }
}
