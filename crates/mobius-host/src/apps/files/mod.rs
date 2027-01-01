//! Files: drives of every kind, keeping a folder in step with one, and a quick look at a file.

pub mod drive_sync;
pub mod drives;
pub mod dropbox;
pub mod google_drive;
pub mod local_drive;
pub mod onedrive;
pub mod peek;
pub mod s3;
pub mod sync_pairs;

use crate::bridge::Emit;
use mobius_workspace::files::Workspace;
use serde_json::{Value, json};

/// A tool Mobius uses in the person's drives, once the core has allowed it.
pub fn drives_tool(kept: &drives::Drives, workspace: &Workspace, emit: &Emit, tool: &str, args: &Value) -> Result<Value, String> {
    let (said, changed) = kept.run(tool, args, workspace)?;
    if let Some((drive, paths)) = changed {
        for path in paths {
            emit("mobius:drives-changed", json!({ "drive": drive, "path": path, "by": "assistant" }));
        }
    }
    Ok(Value::String(said))
}
