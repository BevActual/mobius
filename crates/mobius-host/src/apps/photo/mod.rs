//! Photo: finding faces and the subject of a picture.

pub mod check;
pub mod faces;
pub mod subject;

use crate::bridge::Emit;
use mobius_workspace::photos::Photos;
use serde_json::{Value, json};

/// A tool Mobius uses, once the core has allowed it.
pub fn tool(kept: &Photos, emit: &Emit, tool: &str, args: &Value) -> Result<Value, String> {
    let result = kept.run(tool, args).map(Value::String);
    if result.is_ok() {
        // Photo reads the album again; the turn's marks say which photos changed.
        emit("mobius:photos-changed", json!({ "path": null, "by": "assistant" }));
    }
    result
}
