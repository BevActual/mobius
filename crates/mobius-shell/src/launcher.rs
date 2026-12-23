//! The launcher from anywhere: its own small window, over whatever app is in front, opened by the launcher's key (Ctrl+Space
//! unless changed). It shows the same interface, which sees the window's label and draws only the launcher. Choosing
//! something hands it to the main window, which comes forward and opens it; closing goes back to the app you were in.
//!
//! The window is made the first time and then hidden and shown, so it opens at once after that. Left unused for a while
//! it is let go: its page holds about 120 MB.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, Window};

use crate::front::{self, Behind};

pub const LABEL: &str = "launcher";
const WIDTH: f64 = 640.0;
const HEIGHT: f64 = 440.0;
/// The most a question from the launcher's window may hold, and the most an answer to it may.
const MAX_QUERY: usize = 2000;
const MAX_ANSWER: usize = 256 * 1024;

/// How long the hidden window is kept, so opening it again soon is instant.
const UNLOAD_AFTER: Duration = Duration::from_secs(10 * 60);

/// Counts the times it was opened or put away, so a wait begun before the last of them ends nothing.
static TURN: AtomicU64 = AtomicU64::new(0);

/// The app the launcher was opened over.
static OVER: Mutex<Option<Behind>> = Mutex::new(None);

/// Puts the launcher away without choosing anything: the app it was opened over has the keyboard again. When another
/// window is in front already (a click there), that one stays.
fn put_away(window: &Window) {
    let over = OVER.lock().unwrap_or_else(PoisonError::into_inner).take();
    if let Some(over) = over.filter(|_| front::holds(window)) {
        over.to_front();
    }
    hide(window);
}

/// Hides the window, and lets it go if it is not opened again for a while.
fn hide(window: &Window) {
    // Hiding is heard as going behind another window, which comes here again: once is enough.
    if !window.is_visible().unwrap_or(true) {
        return;
    }
    let _ = window.hide();
    let turn = TURN.fetch_add(1, Ordering::SeqCst) + 1;
    let app = window.app_handle().clone();
    std::thread::spawn(move || {
        std::thread::sleep(UNLOAD_AFTER);
        if TURN.load(Ordering::SeqCst) == turn {
            unload(&app);
        }
    });
}

/// Lets go of the hidden window and its page; opening the launcher makes it anew.
pub fn unload(app: &AppHandle) {
    if let Some(window) = app.get_window(LABEL).filter(|w| !w.is_visible().unwrap_or(true)) {
        let _ = window.destroy();
    }
}

/// Open the launcher window over the app in front, or put it away when it is already open.
pub fn toggle(app: &AppHandle) {
    TURN.fetch_add(1, Ordering::SeqCst);
    if let Some(window) = app.get_window(LABEL) {
        if window.is_visible().unwrap_or(false) {
            put_away(&window);
            return;
        }
        *OVER.lock().unwrap_or_else(PoisonError::into_inner) = Some(Behind::now());
        place(app, &window);
        let _ = window.show();
        let _ = window.set_focus();
        let _ = app.emit_to(LABEL, "mobius:launcher-shown", ());
        return;
    }
    let over = Behind::now();
    let Ok(window) = build(app) else { return };
    *OVER.lock().unwrap_or_else(PoisonError::into_inner) = Some(over);
    place(app, &window);
    let _ = window.show();
    let _ = window.set_focus();
}

fn build(app: &AppHandle) -> tauri::Result<Window> {
    let window = crate::surface::interface_window!(app, LABEL, String::new(), |window| window
        .title("Mobius launcher")
        .inner_size(WIDTH, HEIGHT)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false))?;
    // Clicking anywhere else puts it away, as a menu does.
    let hidden = window.clone();
    crate::front::watch(&window, move |front| {
        if !front {
            hide(&hidden);
        }
    });
    Ok(window)
}

/// Across the middle of the screen the pointer is on, a little above centre, where the eye already is.
fn place(app: &AppHandle, window: &Window) {
    let pointer = app.cursor_position().ok();
    let monitors = app.available_monitors().unwrap_or_default();
    let monitor = pointer
        .and_then(|p| {
            monitors.iter().find(|m| {
                let (at, size) = (m.position(), m.size());
                p.x >= f64::from(at.x) && p.y >= f64::from(at.y) && p.x < f64::from(at.x) + f64::from(size.width) && p.y < f64::from(at.y) + f64::from(size.height)
            })
        })
        .cloned()
        .or_else(|| app.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else { return };
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let (left, top) = (f64::from(area.position.x) / scale, f64::from(area.position.y) / scale);
    let (across, down) = (f64::from(area.size.width) / scale, f64::from(area.size.height) / scale);
    let x = left + ((across - WIDTH) / 2.0).max(0.0);
    let y = top + (down * 0.22).min((down - HEIGHT).max(0.0));
    let _ = window.set_position(tauri::LogicalPosition::new(x, y));
}

/// The launcher window's calls: put it away, or hand what was chosen to the main window.
pub fn call(app: &AppHandle, method: &str, args: &[Value]) -> Result<Value, Value> {
    match method {
        "hide" => {
            if let Some(window) = app.get_window(LABEL) {
                put_away(&window);
            }
            Ok(Value::Null)
        }
        "run" => {
            let chosen = args.first().cloned().unwrap_or(Value::Null);
            if !chosen.is_object() {
                return Err(serde_json::json!({ "kind": "invalid", "message": "Nothing was chosen." }));
            }
            if let Some(window) = app.get_window(LABEL) {
                hide(&window);
            }
            if let Some(main) = app.get_window("main") {
                let _ = main.unminimize();
                let _ = main.show();
                let _ = main.set_focus();
            }
            let _ = app.emit_to("main", "mobius:launch", chosen);
            Ok(Value::Null)
        }
        // The launcher's window asks the main window what it finds for the words typed; the main window answers.
        // Rust only passes each on, checked for shape and size.
        "find" => {
            let (Some(query), Some(seq)) = (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_u64)) else {
                return Err(serde_json::json!({ "kind": "invalid", "message": "A question needs its words and a number." }));
            };
            if query.len() > MAX_QUERY {
                return Err(serde_json::json!({ "kind": "invalid", "message": "Those words are too long." }));
            }
            let _ = app.emit_to("main", "mobius:launcher-find", serde_json::json!({ "query": query, "seq": seq }));
            Ok(Value::Null)
        }
        "answer" => {
            let answer = args.first().cloned().unwrap_or(Value::Null);
            if !answer.is_object() || answer.to_string().len() > MAX_ANSWER {
                return Err(serde_json::json!({ "kind": "invalid", "message": "Not an answer." }));
            }
            let _ = app.emit_to(LABEL, "mobius:launcher-found", answer);
            Ok(Value::Null)
        }
        _ => Err(serde_json::json!({ "kind": "not_available", "message": "Not a launcher call." })),
    }
}
