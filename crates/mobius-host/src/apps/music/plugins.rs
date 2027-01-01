//! Music's plug-ins on the host side (docs/design/plugins.md): finding them, and starting each plug-in effect's
//! program. The engine runs the audio half ([`mobius_audio::plugin`]); this keeps the control half, for saving and
//! loading its state, and ends the program when the effect goes.

use mobius_plugin_link::{scan_all, standard_folders, Note, Plugin, Scanned};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

/// How long one file may take to be read when scanning.
const SCAN_WAIT: Duration = Duration::from_secs(15);
/// The engine's blocks are never longer than this (`mobius_audio::fx::QUANTUM`).
const MAX_FRAMES: usize = mobius_audio::fx::QUANTUM;

#[derive(Default)]
pub struct Plugins {
    running: Mutex<HashMap<String, Plugin>>,
    scanned: Mutex<Vec<Scanned>>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// The `mobius-plugins` program: beside Mobius's own, or where `MOBIUS_PLUGINS_EXE` says (development and tests).
pub fn program() -> PathBuf {
    if let Some(path) = std::env::var_os("MOBIUS_PLUGINS_EXE") {
        return PathBuf::from(path);
    }
    let name = format!("mobius-plugins{}", std::env::consts::EXE_SUFFIX);
    std::env::current_exe().ok().and_then(|exe| exe.parent().map(|dir| dir.join(&name))).unwrap_or_else(|| PathBuf::from(name))
}

impl Plugins {
    /// Every plug-in in the standard folders (and `CLAP_PATH`), files that couldn't be read named apart. A file is
    /// read again only once it changes, unless `fresh`.
    pub fn list(&self, fresh: bool) -> Result<Value, String> {
        let program = program();
        if !program.exists() {
            return Err(format!("Mobius's plug-in program isn't installed ({}).", program.display()));
        }
        let known = if fresh { Vec::new() } else { lock(&self.scanned).clone() };
        let scanned = scan_all(&program, &standard_folders(), &known, SCAN_WAIT);
        *lock(&self.scanned) = scanned.clone();
        let plugins: Vec<Value> = scanned
            .iter()
            .flat_map(|s| s.plugins.iter().map(move |p| json!({ "file": s.path, "id": p.id, "name": p.name, "vendor": p.vendor, "version": p.version, "features": p.features })))
            .collect();
        let broken: Vec<Value> = scanned.iter().filter_map(|s| Some(json!({ "file": s.path, "message": s.error.as_ref()? }))).collect();
        Ok(json!({ "ok": true, "plugins": plugins, "broken": broken }))
    }

    /// Starts effect `fx`'s plug-in `id` from `file` at `rate`, restoring `state` (base64) when given, and hands its
    /// audio to the engine. Says `missing` when the file isn't on this computer, so the device keeps its state and
    /// reads "Not installed here".
    pub fn start(&self, fx: &str, file: &Path, id: &str, state: Option<&str>, rate: f64, emit: &crate::bridge::Emit) -> Result<Value, String> {
        if !file.exists() {
            return Ok(json!({ "ok": false, "missing": true, "message": "Not installed here." }));
        }
        let mut plugin = Plugin::start(&program(), file, id, rate, MAX_FRAMES)?;
        if let Some(state) = state.filter(|s| !s.is_empty()) {
            plugin.load(state)?;
        }
        let audio = plugin.take_audio().ok_or("The plug-in has no audio.")?;
        // What happens in the plug-in's own window goes to the window that shows the device.
        let (emit, key) = (emit.clone(), fx.to_owned());
        plugin.listen(move |note| emit("mobius:music-plugin", note_json(&key, &note)));
        mobius_audio::plugin::insert_late(fx, Box::new(audio), plugin.hello.latency);
        let hello = json!({ "ok": true, "name": plugin.hello.name, "params": plugin.hello.params, "latency": plugin.hello.latency });
        lock(&self.running).insert(fx.to_owned(), plugin);
        Ok(hello)
    }

    /// Effect `fx`'s plug-in state, as base64 for the song.
    pub fn save(&self, fx: &str) -> Result<Value, String> {
        let mut running = lock(&self.running);
        let plugin = running.get_mut(fx).ok_or("That plug-in isn't running.")?;
        Ok(json!({ "ok": true, "state": plugin.save()? }))
    }

    /// Opens effect `fx`'s plug-in's own window titled `title` (or brings it to the front), or closes it.
    pub fn window(&self, fx: &str, open: bool, title: &str) -> Result<Value, String> {
        let mut running = lock(&self.running);
        let plugin = running.get_mut(fx).ok_or("That plug-in isn't running.")?;
        if open { plugin.show(title)? } else { plugin.hide()? }
        Ok(json!({ "ok": true }))
    }

    /// Ends effect `fx`'s plug-in (removed from the song, or the song closed).
    pub fn stop(&self, fx: &str) {
        mobius_audio::plugin::remove(fx);
        lock(&self.running).remove(fx);
    }

    /// How each of `ids`' plug-ins is doing: "absent", "running", "late" or "stopped".
    pub fn status(&self, ids: &[String]) -> Value {
        use mobius_audio::plugin::Status;
        let map: serde_json::Map<String, Value> = ids
            .iter()
            .map(|id| {
                let status = match mobius_audio::plugin::status(id) {
                    Status::Absent => "absent",
                    Status::Running => "running",
                    Status::Late => "late",
                    Status::Stopped => "stopped",
                };
                (id.clone(), json!(status))
            })
            .collect();
        json!({ "ok": true, "status": map })
    }
}

/// A note from effect `fx`'s plug-in window, as the page reads it.
fn note_json(fx: &str, note: &Note) -> Value {
    match note {
        Note::Param { id, value } => json!({ "fx": fx, "event": "param", "id": id, "value": value }),
        Note::Dirty => json!({ "fx": fx, "event": "dirty" }),
        Note::Closed => json!({ "fx": fx, "event": "closed" }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_note_names_its_effect() {
        assert_eq!(note_json("t1:fx2", &Note::Param { id: 3, value: 0.5 }), json!({ "fx": "t1:fx2", "event": "param", "id": 3, "value": 0.5 }));
        assert_eq!(note_json("t1:fx2", &Note::Closed)["event"], "closed");
    }
}
