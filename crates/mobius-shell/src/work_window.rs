//! Work windows (docs/design/work-tabs.md): a work tab taken out into a Mobius window of its own.
//!
//! Each is the same interface as the main window, in a plain web view window, told by `__MOBIUS_WORK_WINDOW__`
//! which window it is and what to open first. The core, its events and its data are shared with the main window: a
//! work window is another view of the same Mobius, not another Mobius. The main window stays the one that owns
//! what there is one of: the tray, the launcher's choices, the Browser's page views and the menus.

use std::sync::atomic::{AtomicU32, Ordering};

use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl};

/// Work windows' labels start with this; the number after it is never used twice while Mobius runs.
pub const PREFIX: &str = "work-";
static NEXT: AtomicU32 = AtomicU32::new(1);

/// Whether a window label is a work window's.
pub fn is_work(label: &str) -> bool {
    label.strip_prefix(PREFIX).is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
}

/// The script a work window runs before its page: which window it is and what it opens, beside the system's
/// settings the main window gets too (`system` is that script, already made).
pub fn script(system: &str, label: &str, open: &Value) -> String {
    format!("{system}\nwindow.__MOBIUS_WORK_WINDOW__ = {};", json!({ "id": label, "open": open }))
}

/// `windows.open(target, title?)`: a new work window showing `target` (what the interface keeps as a work tab's
/// place, passed through as it is). Answers `{ id }`. `windows.back(target)`, from a work window (`from`): the main
/// window opens `target` as a tab again and comes forward, and the work window closes.
pub fn call(app: &AppHandle, from: &str, method: &str, args: &[Value], system: &str) -> Result<Value, Value> {
    match method {
        "back" => {
            let target = args.first().cloned().unwrap_or(Value::Null);
            if !is_work(from) || !target.is_object() {
                return Err(json!({ "kind": "invalid", "message": "Only a work window's tab goes back to the main window." }));
            }
            let main = app.get_webview_window("main").ok_or_else(|| json!({ "kind": "not_available", "message": "The main window is not open." }))?;
            let _ = app.emit_to("main", "mobius:work-back", target);
            let _ = main.unminimize();
            let _ = main.show();
            let _ = main.set_focus();
            if let Some(this) = app.get_webview_window(from) {
                let _ = this.close();
            }
            Ok(Value::Null)
        }
        "open" => {
            let open = args.first().cloned().unwrap_or(Value::Null);
            if !open.is_object() && !open.is_string() {
                return Err(json!({ "kind": "invalid", "message": "Nothing to open in a window." }));
            }
            let title = args.get(1).and_then(Value::as_str).map(str::trim).filter(|t| !t.is_empty()).unwrap_or("Mobius");
            let label = format!("{PREFIX}{}", NEXT.fetch_add(1, Ordering::Relaxed));
            let mut builder = tauri::WebviewWindowBuilder::new(app, &label, WebviewUrl::default()).initialization_script(script(system, &label, &open));
            #[cfg(windows)]
            if let Some(args) = crate::webview2_args() {
                builder = builder.additional_browser_args(&args);
            }
            #[cfg(any(target_os = "linux", windows))]
            if let Some(dir) = crate::web_data() {
                builder = builder.data_directory(dir);
            }
            builder = builder.title(title).inner_size(1100.0, 760.0).min_inner_size(720.0, 480.0);
            // As the main window: the interface's title row is the title bar.
            #[cfg(target_os = "macos")]
            {
                builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
            }
            #[cfg(not(target_os = "macos"))]
            {
                builder = builder.decorations(false).shadow(true);
            }
            // A little down and across from the main window, as a new document window opens.
            if let Some(main) = app.get_window("main")
                && let (Ok(scale), Ok(at)) = (main.scale_factor(), main.outer_position())
            {
                let at = at.to_logical::<f64>(scale);
                let step = 32.0 * f64::from(NEXT.load(Ordering::Relaxed) % 6);
                builder = builder.position(at.x + step, at.y + step);
            }
            let made = builder.build().map_err(|e| json!({ "kind": "invalid", "message": format!("The window could not open: {e}") }))?;
            // Its title row draws maximise or restore and dims when it is not in front, from its own state only.
            let (state_window, last) = (made.clone(), std::sync::Mutex::new(Value::Null));
            made.on_window_event(move |event| {
                if matches!(event, tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Focused(_)) {
                    let state = crate::window_state(&state_window.as_ref().window());
                    let mut was = last.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                    if *was != state {
                        let _ = state_window.emit_to(state_window.label(), "mobius:window-state", state.clone());
                        *was = state;
                    }
                }
            });
            Ok(json!({ "id": label }))
        }
        "list" => Ok(Value::Array(app.webview_windows().keys().filter(|l| is_work(l)).map(|l| Value::String(l.clone())).collect())),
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
