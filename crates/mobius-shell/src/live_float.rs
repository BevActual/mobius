//! Mobius Live over other programs (docs/design/mobius-live.md): while Live is on and the Mobius window is not in front,
//! the Live bar shows in a small window of its own at the top of the screen, above whatever is open, without taking the
//! keyboard. It shows the same interface, which sees the window's label and draws only the bar.
//!
//! The main window works the bar out and hands it here (`push`); this keeps the last one and passes it to the bar's
//! window, which only draws it. What is pressed on the bar (`act`) goes back to the main window.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, Window};

pub const LABEL: &str = "live-bar";
const WIDTH: f64 = 600.0;
const HEIGHT: f64 = 76.0;
/// Taller while it asks for an OK, so what would be allowed is read on the bar and never allowed unseen.
const ASKING_HEIGHT: f64 = 144.0;
/// The most a bar may hold: a few short lines of text.
const MAX_STATE: usize = 8 * 1024;
/// What may be pressed on the bar.
const ACTIONS: [&str; 12] = [
    "open",
    "stop",
    "takeOver",
    "handBack",
    "end",
    "countdownStop",
    "countdownGo",
    "borrowLater",
    "borrowSkip",
    "askAllow",
    "askAlways",
    "askDecline",
];

/// The bar's height for what it shows.
fn height_for(state: &Value) -> f64 {
    if state.get("ask").is_some_and(Value::is_object) { ASKING_HEIGHT } else { HEIGHT }
}

/// What a press on the bar tells the main window: the action, and for an answer the request it answers, so a press
/// on a bar drawn a moment ago never answers a newer ask.
fn press(action: &str, ask: Option<&Value>) -> Value {
    match ask.and_then(Value::as_u64) {
        Some(ask) => serde_json::json!({ "action": action, "ask": ask }),
        None => serde_json::json!({ "action": action }),
    }
}

static LAST: Mutex<Value> = Mutex::new(Value::Null);
/// Counts each show and hide, so a closing timer knows whether the bar was shown again since it was put away.
static TURN: AtomicU64 = AtomicU64::new(0);
/// How long a put-away bar stays loaded before its window closes: long enough that going back and forth between
/// Mobius and another program doesn't rebuild it, short enough that the page's memory (about 100 MB) comes back soon
/// after Live ends.
const UNLOAD_AFTER: Duration = Duration::from_secs(60);

fn invalid(message: &str) -> Value {
    serde_json::json!({ "kind": "invalid", "message": message })
}

fn build(app: &AppHandle) -> tauri::Result<Window> {
    let height = height_for(&LAST.lock().unwrap_or_else(std::sync::PoisonError::into_inner));
    crate::surface::interface_window!(app, LABEL, String::new(), |window| window
        .title("Mobius Live")
        .inner_size(WIDTH, height)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        // It never takes the keyboard from the program you are in: Mobius may be typing there.
        .focused(false)
        .focusable(false)
        .visible(false))
}

/// Across the top of the screen the Mobius window is on, clear of the edge, where a call's bar sits.
fn place(app: &AppHandle, window: &Window) {
    let monitor = app
        .get_window("main")
        .and_then(|main| main.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else { return };
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let (left, top) = (f64::from(area.position.x) / scale, f64::from(area.position.y) / scale);
    let across = f64::from(area.size.width) / scale;
    let x = left + ((across - WIDTH) / 2.0).max(0.0);
    let _ = window.set_position(tauri::LogicalPosition::new(x, top + 12.0));
}

/// Puts the bar away.
pub fn hide(app: &AppHandle) {
    let turn = TURN.fetch_add(1, Ordering::SeqCst) + 1;
    if let Some(window) = app.get_window(LABEL) {
        let _ = window.hide();
        // Unloaded a while after it's put away, unless shown again by then; `show` builds it anew.
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(UNLOAD_AFTER);
            if TURN.load(Ordering::SeqCst) == turn {
                if let Some(window) = app.get_window(LABEL) {
                    let _ = window.destroy();
                }
            }
        });
    }
    own_area(None);
}

/// Tells computer control where the bar is, so reaching for its buttons does not count as taking over.
fn own_area(window: Option<&Window>) {
    #[cfg(windows)]
    {
        let area = window.and_then(|w| {
            let (at, size) = (w.outer_position().ok()?, w.outer_size().ok()?);
            let (w, h) = (i32::try_from(size.width).ok()?, i32::try_from(size.height).ok()?);
            Some((at.x, at.y, at.x + w, at.y + h))
        });
        crate::computer_act::set_own_area(area);
    }
    #[cfg(not(windows))]
    let _ = window;
}

/// The Live bar's calls: from the main window `show`, `hide` and `push`; from the bar's window `last` and `act`.
pub fn call(app: &AppHandle, method: &str, args: &[Value]) -> Result<Value, Value> {
    match method {
        "show" => {
            TURN.fetch_add(1, Ordering::SeqCst);
            let window = match app.get_window(LABEL) {
                Some(window) => window,
                None => build(app).map_err(|e| invalid(&format!("The Live bar could not open: {e}")))?,
            };
            if !window.is_visible().unwrap_or(false) {
                place(app, &window);
                let _ = window.show();
            }
            own_area(Some(&window));
            Ok(Value::Null)
        }
        "hide" => {
            hide(app);
            Ok(Value::Null)
        }
        "push" => {
            let state = args.first().cloned().unwrap_or(Value::Null);
            if !state.is_object() || state.to_string().len() > MAX_STATE {
                return Err(invalid("Not a Live bar."));
            }
            let taller = height_for(&state);
            let before = std::mem::replace(&mut *LAST.lock().unwrap_or_else(std::sync::PoisonError::into_inner), state.clone());
            if (height_for(&before) - taller).abs() > f64::EPSILON
                && let Some(window) = app.get_window(LABEL)
            {
                let _ = window.set_size(tauri::LogicalSize::new(WIDTH, taller));
                own_area(window.is_visible().unwrap_or(false).then_some(&window));
            }
            let _ = app.emit_to(LABEL, "mobius:live-bar", state);
            Ok(Value::Null)
        }
        "last" => Ok(LAST.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone()),
        "act" => {
            let Some(action) = args.first().and_then(Value::as_str).filter(|a| ACTIONS.contains(a)) else {
                return Err(invalid("Not something the Live bar does."));
            };
            if action == "open" {
                hide(app);
                if let Some(main) = app.get_window("main") {
                    let _ = main.unminimize();
                    let _ = main.show();
                    // The bar never takes focus, so Mobius is not the program in front when Open is pressed, and Windows
                    // refuses a plain request to come forward; bring_forward works around that the supported ways.
                    #[cfg(windows)]
                    if let Ok(handle) = main.hwnd() {
                        let _ = crate::computer::win::bring_forward(windows::Win32::Foundation::HWND(handle.0 as _));
                    }
                    let _ = main.set_focus();
                }
                // The window coming forward is not enough: on Windows the keyboard stays with the outer window until the
                // page inside it is focused too, and keys typed then go nowhere.
                if let Some(page) = crate::surface::Surface::of(app, "main") {
                    page.focus();
                }
            }
            let _ = app.emit_to("main", "mobius:live-bar-act", press(action, args.get(1)));
            Ok(Value::Null)
        }
        _ => Err(serde_json::json!({ "kind": "not_available", "message": "Not a Live bar call." })),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    #[test]
    fn the_bar_does_only_what_its_buttons_say() {
        assert!(super::ACTIONS.contains(&"stop"));
        assert!(super::ACTIONS.contains(&"askAllow"));
        assert!(!super::ACTIONS.contains(&"send"));
    }

    #[test]
    fn an_answer_names_the_ask_it_answers() {
        assert_eq!(super::press("askAllow", Some(&json!(12))), json!({ "action": "askAllow", "ask": 12 }));
        assert_eq!(super::press("stop", None), json!({ "action": "stop" }));
        // Anything but a request number is left out, and the main window then answers nothing.
        assert_eq!(super::press("askAllow", Some(&json!("12"))), json!({ "action": "askAllow" }));
    }

    #[test]
    fn the_bar_grows_while_it_asks() {
        assert!(super::height_for(&json!({ "ask": { "id": 1 } })) > super::height_for(&json!({ "ask": null })));
    }
}
