//! 3D.

pub mod model_make;
pub mod scene_tools;

use crate::bridge::Emit;
use mobius_workspace::notes::Notes;
use serde_json::{Value, json};
use std::{collections::HashMap, sync::{Mutex, PoisonError, atomic::{AtomicU64, Ordering}, mpsc}};

/// The pictures of scenes Mobius asked the window for and has not had yet, by their number.
pub type Looks = Mutex<HashMap<String, mpsc::Sender<Value>>>;

/// Numbers the pictures of scenes Mobius asks the window for.
static LOOK: AtomicU64 = AtomicU64::new(1);

/// A tool Mobius uses, once the core has allowed it.
pub fn tool(kept: &Notes, looks: &Looks, emit: &Emit, tool: &str, args: &Value) -> Result<Value, String> {
    let path = scene_tools::scene_path(args)?;
    let text = kept.read(&path)?.get("content").and_then(Value::as_str).unwrap_or_default().to_owned();
    if tool == scene_tools::LOOK {
        // Only the window draws in 3D, so it draws the scene as the person would see it and sends the picture back.
        let ask = scene_tools::look_of(args, &path)?;
        let id = format!("{:x}", LOOK.fetch_add(1, Ordering::Relaxed));
        let (send, seen) = mpsc::channel();
        looks.lock().unwrap_or_else(PoisonError::into_inner).insert(id.clone(), send);
        emit("mobius:scene-look", json!({ "id": id, "path": path, "from": ask.from, "look": ask.look, "frames": ask.frames }));
        let got = seen.recv_timeout(scene_tools::LOOK_WAIT);
        looks.lock().unwrap_or_else(PoisonError::into_inner).remove(&id);
        let seen = got.map_err(|_| "Mobius's window did not draw the scene in time (it draws only while it is open). Use scene.check for its numbers instead.")?;
        return scene_tools::looked(&path, &ask, &seen).map(Value::String);
    }
    scene_tools::report(&text).map(|v| Value::String(v.to_string()))
}
