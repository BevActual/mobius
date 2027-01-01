//! Video, with Motion.

pub mod cut_check;
pub mod film_plan;
pub mod motion_tools;
pub mod video_listen;

use crate::bridge::Emit;
use mobius_workspace::{notes::Notes, video::{self, Video}};
use serde_json::{Value, json};
use std::path::Path;

pub fn is_tool(name: &str) -> bool {
    film_plan::is_plan_tool(name) || video::is_video_tool(name)
}

/// A tool Mobius uses, once the core has allowed it.
pub fn tool(kept: &Video, workspace: &Path, emit: &Emit, tool: &str, args: &Value) -> Result<Value, String> {
    if film_plan::is_plan_tool(tool) {
        let (project, said) = film_plan::plan(kept, workspace, args)?;
        emit("mobius:video-changed", json!({ "project": project, "by": "assistant" }));
        emit("mobius:film-plan", json!({ "project": project }));
        return Ok(Value::String(said));
    }
    kept.run(tool, args).map(Value::String)
}

/// A tool Mobius uses in Motion, once the core has allowed it: what is wrong with one, and what is in it.
pub fn motion_tool(kept: &Notes, args: &Value) -> Result<Value, String> {
    let path = crate::apps::docs::publish_tools::path_in(args, "motion", "animation")?;
    let text = kept.read(&path)?.get("content").and_then(Value::as_str).unwrap_or_default().to_owned();
    motion_tools::report(&text, &|src: &str| kept.asset_file(&path, src).is_some()).map(|v| Value::String(v.to_string()))
}
