//! Recorder's shell side (docs/design/recorder.md): what there is to record, leave to record it, the bar that shows over
//! other programs while a recording runs, and where the mouse was pressed meanwhile.
//!
//! The window records with Chromium's own recorder. Chromium gives a window the whole screen without asking when it
//! wants it, so leave is given here, for a few seconds, only when the person has pressed Record or Screenshot (`allow`),
//! and used up by the first request.

use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, Window};

#[cfg(windows)]
use crate::recorder_watch as watch;

pub const LABEL: &str = "recorder-bar";
const WIDTH: f64 = 340.0;
const HEIGHT: f64 = 60.0;
/// How long leave to record lasts unused: a person choosing what to record is quicker than this.
const LEAVE: Duration = Duration::from_secs(10);
/// The most the bar may be told: a few short lines.
const MAX_STATE: usize = 4 * 1024;
/// What may be pressed on the bar.
const ACTIONS: [&str; 5] = ["stop", "pause", "resume", "discard", "open"];

static ALLOWED: Mutex<Option<Instant>> = Mutex::new(None);
static LAST: Mutex<Value> = Mutex::new(Value::Null);
#[cfg(windows)]
static CLICKS: Mutex<Option<watch::Watch>> = Mutex::new(None);

fn invalid(message: &str) -> Value {
    json!({ "kind": "invalid", "message": message })
}

/// Whether the window may have the screen now, asked once for each time the person said so.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn leave_to_record() -> bool {
    used(&mut ALLOWED.lock().unwrap_or_else(PoisonError::into_inner), Instant::now())
}

fn used(allowed: &mut Option<Instant>, now: Instant) -> bool {
    allowed.take().is_some_and(|until| now < until)
}

fn build(app: &AppHandle) -> tauri::Result<Window> {
    crate::surface::interface_window!(app, LABEL, String::new(), |window| window
        .title("Mobius Recorder")
        .inner_size(WIDTH, HEIGHT)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        // It never takes the keyboard from the program being recorded.
        .focused(false)
        .focusable(false)
        .visible(false))
}

/// Where the bar goes on a screen's work area: the middle of its lower edge, clear of the taskbar, in physical pixels.
fn frame(left: i32, top: i32, width: u32, height: u32, scale: f64) -> ((u32, u32), (i32, i32)) {
    let px = |logical: f64| (logical * scale).round() as i32;
    let (w, h) = (px(WIDTH).min(i32::try_from(width).unwrap_or(i32::MAX)), px(HEIGHT));
    let at = (left + (i32::try_from(width).unwrap_or(0) - w) / 2, top + i32::try_from(height).unwrap_or(0) - h - px(24.0));
    ((u32::try_from(w).unwrap_or(0), u32::try_from(h).unwrap_or(0)), at)
}

/// The bar, on the screen that holds what is recorded.
fn show(app: &AppHandle, middle: Option<(f64, f64)>) -> Result<Window, Value> {
    let window = match app.get_window(LABEL) {
        Some(window) => window,
        None => build(app).map_err(|e| invalid(&format!("Recorder's bar could not open: {e}")))?,
    };
    let monitor = middle.and_then(|(x, y)| app.monitor_from_point(x, y).ok().flatten()).or_else(|| crate::live_float::work_monitor(app));
    if let Some(monitor) = monitor {
        let area = monitor.work_area();
        let ((w, h), (x, y)) = frame(area.position.x, area.position.y, area.size.width, area.size.height, monitor.scale_factor());
        // Moved first, then sized, as the Live bar is: the system sizes a window anew as it crosses to another scale.
        let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
        let _ = window.set_size(tauri::PhysicalSize::new(w, h));
    }
    #[cfg(windows)]
    if let Ok(handle) = window.hwnd() {
        watch::leave_out(handle.0 as usize);
    }
    let _ = window.show();
    Ok(window)
}

/// Puts the bar away and stops listening to the mouse: a recording ended, failed, or Mobius's window closed.
pub fn over(app: &AppHandle) {
    *ALLOWED.lock().unwrap_or_else(PoisonError::into_inner) = None;
    *LAST.lock().unwrap_or_else(PoisonError::into_inner) = Value::Null;
    #[cfg(windows)]
    drop(CLICKS.lock().unwrap_or_else(PoisonError::into_inner).take());
    if let Some(window) = app.get_window(LABEL) {
        let _ = window.destroy();
    }
}

fn come_forward(app: &AppHandle) {
    let Some(main) = app.get_window("main") else { return };
    let _ = main.unminimize();
    let _ = main.show();
    #[cfg(windows)]
    if let Ok(handle) = main.hwnd() {
        let _ = crate::computer::win::bring_forward(windows::Win32::Foundation::HWND(handle.0 as _));
    }
    let _ = main.set_focus();
    if let Some(page) = crate::surface::Surface::of(app, "main") {
        page.focus();
    }
}

/// How long the list of screens and windows waits for their small pictures. What has none by then is listed without.
#[cfg(windows)]
const PICTURES: Duration = Duration::from_millis(1500);

/// A small picture of each of these, as an address for an image. A window draws its own, and one whose program has
/// stopped answering would never finish, so they are drawn on a thread of their own that is waited for only so long.
#[cfg(windows)]
fn pictures(of: Vec<watch::Source>) -> Vec<Option<String>> {
    use base64::Engine;
    let mut out = vec![None; of.len()];
    let (send, drawn) = std::sync::mpsc::channel();
    let until = Instant::now() + PICTURES;
    let started = std::thread::Builder::new().name("recorder-pictures".into()).spawn(move || {
        for (i, source) in of.into_iter().enumerate() {
            let picture = watch::small_picture(source, 320, 200)
                .and_then(|(w, h, rgba)| mobius_host::computer_use::computer::png(&rgba, w, h).ok())
                .map(|png| format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png)));
            // Nobody waits any more: the rest need not be drawn.
            if Instant::now() > until || send.send((i, picture)).is_err() {
                return;
            }
        }
    });
    if started.is_ok() {
        while let Ok((i, picture)) = drawn.recv_timeout(until.saturating_duration_since(Instant::now())) {
            out[i] = picture;
        }
    }
    out
}

/// The screens and windows that can be recorded, each with a small picture of it as it is now.
#[cfg(windows)]
fn sources() -> Value {
    let screens = watch::screens();
    let windows: Vec<_> = crate::computer::win::windows()
        .unwrap_or_default()
        .into_iter()
        .filter(|w| !w.minimized)
        .take(24)
        .filter_map(|w| {
            let source = watch::Source::Window(usize::try_from(w.id).ok()?);
            let area = source.area()?;
            Some((w, source, area))
        })
        .collect();
    let mut pictures = pictures(screens.iter().map(|s| watch::Source::Screen(s.number)).chain(windows.iter().map(|(_, source, _)| *source)).collect()).into_iter();
    let screens: Vec<Value> = screens
        .iter()
        .enumerate()
        .map(|(i, s)| {
            json!({ "id": format!("screen:{}:0", s.number), "name": format!("Screen {}", i + 1), "main": s.primary,
                "width": s.area.right - s.area.left, "height": s.area.bottom - s.area.top, "picture": pictures.next().flatten() })
        })
        .collect();
    let windows: Vec<Value> = windows
        .iter()
        .map(|(w, _, area)| json!({ "id": format!("window:{}:0", w.id), "name": w.title, "app": w.app, "width": area.right - area.left, "height": area.bottom - area.top, "picture": pictures.next().flatten() }))
        .collect();
    json!({ "ok": true, "screens": screens, "windows": windows })
}

#[cfg(not(windows))]
fn sources() -> Value {
    json!({ "ok": false, "message": "Recording a screen needs Windows for now. The camera and your voice can be recorded here." })
}

/// Recorder's shell calls. From the main window: `sources`, `allow`, `aside`, `begin`, `push`, `end`, `forward`; from the bar's: `last`, `act`.
pub fn call(app: &AppHandle, method: &str, args: &[Value]) -> Result<Value, Value> {
    let text = |i: usize| args.get(i).and_then(Value::as_str);
    match method {
        "sources" => Ok(sources()),
        "allow" => {
            *ALLOWED.lock().unwrap_or_else(PoisonError::into_inner) = Some(Instant::now() + LEAVE);
            Ok(Value::Null)
        }
        // For a screenshot: Mobius steps out of the picture, and `forward` brings it back.
        "aside" => {
            if let Some(main) = app.get_window("main") {
                let _ = main.minimize();
            }
            Ok(Value::Null)
        }
        // A screen or window is about to be recorded: the bar shows, Mobius steps aside, and presses are noted, unless the
        // third says not to: a long page is only looked at.
        "begin" => {
            #[cfg(windows)]
            let source = text(0).and_then(watch::Source::read).ok_or_else(|| invalid("That cannot be recorded."))?;
            #[cfg(windows)]
            let middle = source.area().map(|a| (f64::from(a.left + a.right) / 2.0, f64::from(a.top + a.bottom) / 2.0));
            #[cfg(not(windows))]
            let middle = text(0).and(None);
            let bar = show(app, middle)?;
            if let Some(main) = app.get_window("main").filter(|_| args.get(1).and_then(Value::as_bool) == Some(true)) {
                let _ = main.minimize();
            }
            #[cfg(windows)]
            if args.get(2).and_then(Value::as_bool) != Some(false) {
                let handle = bar.hwnd().map_or(0, |h| h.0 as usize);
                *CLICKS.lock().unwrap_or_else(PoisonError::into_inner) = watch::watch(source, handle);
            }
            #[cfg(not(windows))]
            let _ = bar;
            Ok(Value::Null)
        }
        "push" => {
            let state = args.first().cloned().unwrap_or(Value::Null);
            if !state.is_object() || state.to_string().len() > MAX_STATE {
                return Err(invalid("Not Recorder's bar."));
            }
            *LAST.lock().unwrap_or_else(PoisonError::into_inner) = state.clone();
            let _ = app.emit_to(LABEL, "mobius:recorder-bar", state);
            Ok(Value::Null)
        }
        "last" => Ok(LAST.lock().unwrap_or_else(PoisonError::into_inner).clone()),
        // The recording is over: what was pressed while it ran, in milliseconds since `begin`.
        "end" => {
            #[cfg(windows)]
            let clicks: Vec<Value> = CLICKS.lock().unwrap_or_else(PoisonError::into_inner).take().map(watch::Watch::end).unwrap_or_default().into_iter().map(|c| json!({ "at": c.at, "x": c.x, "y": c.y })).collect();
            #[cfg(not(windows))]
            let clicks: Vec<Value> = Vec::new();
            over(app);
            Ok(json!(clicks))
        }
        "forward" => {
            come_forward(app);
            Ok(Value::Null)
        }
        "act" => {
            let Some(action) = text(0).filter(|a| ACTIONS.contains(a)) else { return Err(invalid("Not something Recorder's bar does.")) };
            if action == "open" {
                come_forward(app);
            }
            let _ = app.emit_to("main", "mobius:recorder-bar-act", action);
            Ok(Value::Null)
        }
        _ => Err(json!({ "kind": "not_available", "message": "Not a Recorder call." })),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leave_to_record_is_used_once_and_does_not_last() {
        let now = Instant::now();
        let mut allowed = None;
        assert!(!used(&mut allowed, now), "never without the person's press");
        allowed = Some(now + LEAVE);
        assert!(used(&mut allowed, now));
        assert!(!used(&mut allowed, now), "once for each press");
        allowed = Some(now + LEAVE);
        assert!(!used(&mut allowed, now + LEAVE + Duration::from_millis(1)));
    }

    #[test]
    fn the_bar_sits_at_the_bottom_of_the_screen_recorded() {
        assert_eq!(frame(0, 0, 1920, 1040, 1.0), ((340, 60), (790, 956)));
        assert_eq!(frame(-3840, 0, 3840, 2100, 1.5), ((510, 90), (-2175, 1974)));
    }

    #[test]
    fn the_bar_does_only_what_its_buttons_say() {
        assert!(ACTIONS.contains(&"stop") && !ACTIONS.contains(&"begin"));
    }
}
