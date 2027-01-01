//! Design, with Type.

pub mod design_site;
pub mod type_check;
pub mod type_files;

use crate::bridge::Emit;
use mobius_workspace::{design::Designs, look};
use serde_json::{Value, json};
use std::path::Path;

/// A tool Mobius uses, once the core has allowed it.
pub fn tool(root: &Path, emit: &Emit, tool: &str, args: &Value) -> Result<Value, String> {
    let path = args.get("design").and_then(Value::as_str).map(|d| format!("{}.json", d.trim().trim_start_matches("designs/").trim_end_matches(".json")));
    let before = path.as_ref().and_then(|p| std::fs::read_to_string(root.join("designs").join(p)).ok());
    let mut result = Designs::new(root).run(tool, args);
    if let (Ok(said), Some(p)) = (result.as_mut(), path.as_ref()) {
        // Mobius looks at what it made: problems the change brought come back with the result, to fix now.
        if let Some(seen) = look::after_change(root, &format!("designs/{p}"), before.as_deref(), look::text::shared()) {
            said.push_str(&seen);
        }
    }
    if result.is_ok() {
        emit("mobius:designs-changed", json!({ "path": path, "by": "assistant" }));
    }
    result.map(Value::String)
}
