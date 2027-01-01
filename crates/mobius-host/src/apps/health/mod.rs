//! Health: the tools Mobius logs food with and reads a person's days with. The table and the files are in
//! `mobius_workspace::health`.
use crate::bridge::Emit;
use mobius_workspace::notes::Notes;
use serde_json::{Value, json};

/// A tool Mobius uses, once the core has allowed it. The window hears of a meal that waits for Keep.
pub fn tool(records: &Notes, emit: &Emit, tool: &str, args: &Value) -> Result<Value, String> {
    let (said, changed) = mobius_workspace::health::run(records, tool, args, chrono::Local::now().naive_local())?;
    if let Some(path) = changed {
        emit("mobius:health-changed", json!({ "path": path, "by": "assistant" }));
    }
    Ok(Value::String(said))
}
