//! Paint.

use crate::bridge::Emit;
use mobius_workspace::{paint::Paint, paint_tools};
use serde_json::{Value, json};

/// A tool Mobius uses, once the core has allowed it.
pub fn tool(kept: &Paint, emit: &Emit, tool: &str, args: &Value) -> Result<Value, String> {
    let ran = paint_tools::run(kept, tool, args)?;
    if let Some(name) = ran.changed {
        // Paint reads the picture again and shows the new layers dashed.
        emit("mobius:paint-changed", json!({ "name": name, "token": ran.token, "by": "assistant" }));
    }
    Ok(Value::String(ran.said))
}
