//! Music: its engine, plug-ins, singers, and making sounds and songs.

pub mod bass;
pub mod change_voice;
#[allow(clippy::module_inception)]
pub mod music;
pub mod plugins;
pub mod sing;
pub mod singer;
pub mod song_check;
pub mod song_make;
pub mod sound_loop;
pub mod sound_make;
pub mod stems;

use crate::bridge::Emit;
use mobius_workspace::files::Workspace;
use serde_json::{Value, json};

/// Music's tool that adds a bass and a warmer pad to a song.
pub fn tool(workspace: &Workspace, emit: &Emit, args: &Value) -> Result<Value, String> {
    // Music's demo ask: the bass and the warmer pad are worked out in code and written as one change.
    let given = args.get("path").and_then(Value::as_str).ok_or("path is the song file")?.trim_start_matches('/');
    // Music names a song from its own folder (Songs/Demo.json); the workspace keeps it under studio/.
    let path = if given.starts_with("studio/") { given.to_owned() } else { format!("studio/{given}") };
    let read: Value = serde_json::from_str(&workspace.run("files.read", &json!({ "path": path }))?).unwrap_or(Value::Null);
    let text = read["content"].as_str().ok_or("that song could not be read")?;
    let song: Value = serde_json::from_str(text).map_err(|_| "that file is not a song".to_owned())?;
    let (new, line) = bass::bass_and_pad(&song)?;
    let content = if text.contains("\n  ") { serde_json::to_string_pretty(&new) } else { serde_json::to_string(&new) }.map_err(|e| e.to_string())?;
    workspace.run("files.write", &json!({ "path": path, "content": content }))?;
    if let Some(song) = path.strip_prefix("studio/") {
        emit("mobius:songs-changed", json!({ "path": song, "by": "assistant" }));
    }
    Ok(Value::String(json!({ "path": path, "line": line }).to_string()))
}
