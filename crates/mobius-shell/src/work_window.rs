//! Work windows (docs/design/work-tabs.md): a work tab taken out into a Mobius window of its own.
//!
//! Each is the same interface as the main window, in a plain web view window, told by `__MOBIUS_WORK_WINDOW__`
//! which window it is and what to open first. The core, its events and its data are shared with the main window: a
//! work window is another view of the same Mobius, not another Mobius. The main window stays the one that owns
//! what there is one of: the tray, the launcher's choices, the Browser's page views and the menus.
//!
//! A window opened `alone` holds one document and nothing else (docs/design/work-tabs.md, A document in its own window).
//! Its tab stays in the main window, marked, so the two tell each other: what the window shows, and that it has gone.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};

/// Work windows' labels start with this; the number after it is never used twice while Mobius runs.
pub const PREFIX: &str = "work-";
static NEXT: AtomicU32 = AtomicU32::new(1);
/// How long a window that is closing may take to write what was typed in it.
const LAST_WORDS: Duration = Duration::from_millis(1500);

/// Whether a window label is a work window's.
pub fn is_work(label: &str) -> bool {
    label.strip_prefix(PREFIX).is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
}

/// The script a work window runs before its page: which window it is and what it opens, beside the system's
/// settings the main window gets too (`system` is that script, already made).
pub fn script(system: &str, label: &str, open: &Value) -> String {
    format!("{system}\nwindow.__MOBIUS_WORK_WINDOW__ = {};", json!({ "id": label, "open": open }))
}

/// Where an app's documents open in windows of their own: the place and size the last one had, kept per app. Tests always
/// get the known size, as the main window does.
fn place_file(app: &AppHandle, of: &str) -> Option<PathBuf> {
    let test = std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1") && !std::env::var("MOBIUS_KEEP_WINDOW").is_ok_and(|v| v == "1");
    if test || of.is_empty() || !of.bytes().all(|b| b.is_ascii_lowercase()) {
        return None;
    }
    Some(app.state::<crate::Shell>().mini_place.parent()?.join(format!("window-{of}.json")))
}

/// What a work window needs while it is open: its place kept, what was typed in it written before it goes, and the main
/// window told when it has gone.
fn look_after(app: &AppHandle, window: &tauri::Window, place: Option<PathBuf>) {
    let (app, this, going) = (app.clone(), window.clone(), Arc::new(AtomicBool::new(false)));
    window.on_window_event(move |event| match event {
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
            if let Some(file) = &place {
                crate::keep_window_place(&this, file);
            }
        }
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            if going.swap(true, Ordering::SeqCst) {
                return;
            }
            // The page writes what is still being typed and answers with `windows.leave`; one that does not answer is
            // closed all the same.
            let _ = app.emit_to(this.label(), "mobius:work-closing", ());
            let late = this.clone();
            std::thread::spawn(move || {
                std::thread::sleep(LAST_WORDS);
                let _ = late.destroy();
            });
        }
        WindowEvent::Destroyed => {
            let _ = app.emit_to("main", "mobius:work-closed", json!({ "id": this.label() }));
        }
        _ => {}
    });
}

/// The work window `args` names, for the main window's calls about one.
fn named(app: &AppHandle, from: &str, args: &[Value]) -> Result<tauri::Window, Value> {
    let id = args.first().and_then(Value::as_str).unwrap_or_default();
    if from != "main" || !is_work(id) {
        return Err(json!({ "kind": "invalid", "message": "Only the main window asks for a work window." }));
    }
    app.get_window(id).ok_or_else(|| json!({ "kind": "not_available", "message": "That window is closed." }))
}

fn main_forward(app: &AppHandle) -> Result<(), Value> {
    let main = app.get_window("main").ok_or_else(|| json!({ "kind": "not_available", "message": "The main window is not open." }))?;
    let _ = main.unminimize();
    let _ = main.show();
    let _ = main.set_focus();
    Ok(())
}

/// `windows.open(target, title?)`: a new work window showing `target` (what the interface keeps as a work tab's
/// place, passed through as it is). Answers `{ id }`. `windows.back(target)`, from a work window (`from`): the main
/// window opens `target` as a tab again and comes forward, and the work window closes. `windows.send(target)`: the same,
/// and the work window stays. `windows.shows(target)`: what the work window shows now, for its tab in the main window.
/// `windows.leave()`: it has written what was typed and may go. From the main window, `windows.front(id)` brings a work
/// window forward and `windows.close(id)` closes it.
pub fn call(app: &AppHandle, from: &str, method: &str, args: &[Value], system: &str) -> Result<Value, Value> {
    match method {
        "back" | "send" | "shows" => {
            let mut target = args.first().cloned().unwrap_or(Value::Null);
            if !is_work(from) || !target.is_object() {
                return Err(json!({ "kind": "invalid", "message": "Only a work window's tab goes back to the main window." }));
            }
            if method == "shows" {
                target["id"] = json!(from);
                let _ = app.emit_to("main", "mobius:work-shows", target);
                return Ok(Value::Null);
            }
            if method == "back" {
                target["from"] = json!(from);
            }
            let _ = app.emit_to("main", "mobius:work-back", target);
            main_forward(app)?;
            if method == "back" && let Some(this) = app.get_window(from) {
                let _ = this.close();
            }
            Ok(Value::Null)
        }
        "leave" => {
            if is_work(from) && let Some(this) = app.get_window(from) {
                let _ = this.destroy();
            }
            Ok(Value::Null)
        }
        "front" => {
            let window = named(app, from, args)?;
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
            Ok(Value::Null)
        }
        "close" => {
            let _ = named(app, from, args)?.close();
            Ok(Value::Null)
        }
        "open" => {
            let open = args.first().cloned().unwrap_or(Value::Null);
            if !open.is_object() && !open.is_string() {
                return Err(json!({ "kind": "invalid", "message": "Nothing to open in a window." }));
            }
            let title = args.get(1).and_then(Value::as_str).map(str::trim).filter(|t| !t.is_empty()).unwrap_or("Mobius");
            let label = format!("{PREFIX}{}", NEXT.fetch_add(1, Ordering::Relaxed));
            let alone = open.get("alone") == Some(&Value::Bool(true));
            let least = if alone { (420.0, 360.0) } else { (720.0, 480.0) };
            let file = if alone { place_file(app, open.get("app").and_then(Value::as_str).unwrap_or_default()) } else { None };
            // Where the app's last one was, moved on from any that stands there now.
            let kept = file.as_ref().and_then(|f| crate::kept_place(app, f, least)).map(|(mut x, mut y, w, h)| {
                while app.windows().iter().any(|(l, o)| {
                    is_work(l) && o.scale_factor().ok().zip(o.outer_position().ok()).is_some_and(|(s, at)| { let at = at.to_logical::<f64>(s); (at.x - x).abs() < 8.0 && (at.y - y).abs() < 8.0 })
                }) {
                    x += 32.0;
                    y += 32.0;
                }
                (x, y, w, h)
            });
            let size = kept.map_or(if alone { (900.0, 780.0) } else { (1100.0, 760.0) }, |(_, _, w, h)| (w, h));
            // A little down and across from the main window, as a new document window opens.
            let place = if let Some((x, y, _, _)) = kept {
                Some((x, y))
            } else if let Some(main) = app.get_window("main")
                && let (Ok(scale), Ok(at)) = (main.scale_factor(), main.outer_position())
            {
                let at = at.to_logical::<f64>(scale);
                let step = 32.0 * f64::from(NEXT.load(Ordering::Relaxed) % 6);
                Some((at.x + step, at.y + step))
            } else {
                None
            };
            let made = crate::surface::interface_window!(app, &label, script(system, &label, &open), |window| {
                let window = window.title(title).inner_size(size.0, size.1).min_inner_size(least.0, least.1);
                // As the main window: the interface's title row is the title bar.
                #[cfg(target_os = "macos")]
                let window = window.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
                #[cfg(not(target_os = "macos"))]
                let window = window.decorations(false).shadow(true);
                match place {
                    Some((x, y)) => window.position(x, y),
                    None => window,
                }
            })
            .map_err(|e| json!({ "kind": "invalid", "message": format!("The window could not open: {e}") }))?;
            // Its title row draws maximise or restore and dims when it is not in front, from its own state only.
            crate::tell_window_state(&made);
            look_after(app, &made, file);
            Ok(json!({ "id": label }))
        }
        "list" => Ok(Value::Array(app.windows().keys().filter(|l| is_work(l)).map(|l| Value::String(l.clone())).collect())),
        _ => Err(json!({ "kind": "not_available", "message": "Not a windows call." })),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_numbered_work_labels_are_work_windows() {
        assert!(is_work("work-1") && is_work("work-23"));
        assert!(!is_work("main") && !is_work("mini") && !is_work("work-") && !is_work("work-1a") && !is_work("launcher"));
    }

    #[test]
    fn the_script_says_which_window_and_what_it_opens() {
        let s = script("window.__MOBIUS_SYSTEM__ = {};", "work-2", &json!({ "app": "docs", "path": "docs/a\"b.md" }));
        assert!(s.starts_with("window.__MOBIUS_SYSTEM__ = {};\n"));
        let made = s.split_once("window.__MOBIUS_WORK_WINDOW__ = ").unwrap().1.trim_end_matches(';');
        let v: Value = serde_json::from_str(made).unwrap();
        assert_eq!(v["id"], "work-2");
        assert_eq!(v["open"]["path"], "docs/a\"b.md");
    }
}
