//! Screenshots pinned on top of everything (docs/design/recorder.md): each in a small window of its own, which may only
//! read its own picture, change its size and close.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, PoisonError};

use serde_json::{Value, json};
use tauri::{AppHandle, Manager, Window};

use mobius_host::Bridge;

const PREFIX: &str = "recorder-pin-";
/// The most at once: each is a page of its own in memory.
const MOST: usize = 5;
/// No smaller than this, in logical pixels, so its buttons always fit.
const SMALLEST: f64 = 120.0;
/// The share of the screen's width and height a new one takes at most.
const ROOM: (f64, f64) = (0.4, 0.6);
/// A picture taller than this for its width is a long page (as `markup.ts` has it): it is shown at a width to read, and scrolls.
const LONG: f64 = 1.8;
const LONG_WIDTH: f64 = 460.0;
const STEP: f64 = 1.15;
/// How far each new one is from the last, so none hides another.
const APART: f64 = 28.0;

/// Which screenshot each window shows, by the window's label.
static PINS: Mutex<BTreeMap<String, String>> = Mutex::new(BTreeMap::new());
static NEXT: AtomicU64 = AtomicU64::new(1);

fn pins() -> std::sync::MutexGuard<'static, BTreeMap<String, String>> {
    PINS.lock().unwrap_or_else(PoisonError::into_inner)
}

pub fn is_pin(label: &str) -> bool {
    label.starts_with(PREFIX)
}

fn invalid(message: &str) -> Value {
    json!({ "kind": "invalid", "message": message })
}

/// The screenshot's picture as a `data:` address, with its marks once it has some.
fn picture(bridge: &Bridge, name: &str) -> Option<String> {
    ["Marked up.png", "Screenshot.png"].into_iter().find_map(|file| bridge.call("recordings", "picture", &[json!(name), json!(file)]).ok()?.as_str().map(str::to_owned))
}

/// How big a PNG is, from its first bytes.
fn size_of(address: &str) -> Option<(u32, u32)> {
    use base64::Engine;
    // The signature, the first part's length and name, then the width and height: 24 bytes are 32 characters.
    let start = base64::engine::general_purpose::STANDARD.decode(address.strip_prefix("data:image/png;base64,")?.get(..32)?).ok()?;
    let number = |at: usize| Some(u32::from_be_bytes(start.get(at..at + 4)?.try_into().ok()?));
    let (width, height) = (number(16)?, number(20)?);
    (start.starts_with(b"\x89PNG") && width > 0 && height > 0).then_some((width, height))
}

/// The size a new one opens at, in logical pixels: as the picture was on the screen, or as much of it as there is room for.
fn first_size(picture: (u32, u32), screen: (f64, f64), scale: f64) -> (f64, f64) {
    let (width, height) = (f64::from(picture.0) / scale, f64::from(picture.1) / scale);
    let (most_wide, most_high) = (screen.0 * ROOM.0, screen.1 * ROOM.1);
    if height > width * LONG {
        let wide = width.min(LONG_WIDTH).min(most_wide).max(SMALLEST);
        return (wide, (height * wide / width).min(most_high));
    }
    let by = (most_wide / width).min(most_high / height).min(1.0);
    at_least((width * by, height * by))
}

/// Both sides no shorter than the smallest, the shape kept.
fn at_least((width, height): (f64, f64)) -> (f64, f64) {
    let by = (SMALLEST / width.min(height)).max(1.0);
    (width * by, height * by)
}

/// A step bigger or smaller, no larger than the screen.
fn stepped((width, height): (f64, f64), bigger: bool, screen: (f64, f64)) -> (f64, f64) {
    let by = if bigger { STEP.min(screen.0 / width).min(screen.1 / height).max(1.0) } else { 1.0 / STEP };
    at_least((width * by, height * by))
}

/// Opens one, from the main window.
pub fn pin(app: &AppHandle, bridge: &Bridge, name: &str) -> Result<Value, Value> {
    let failed = |message: &str| Ok(json!({ "ok": false, "message": message }));
    let Some(size) = picture(bridge, name).as_deref().and_then(size_of) else { return failed("That screenshot could not be opened.") };
    let label = format!("{PREFIX}{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let before = {
        let mut pins = pins();
        if pins.len() >= MOST {
            return failed("Five screenshots are pinned already. Close one first.");
        }
        pins.insert(label.clone(), name.to_owned());
        pins.len() - 1
    };
    match open(app, &label, size, before) {
        Ok(()) => Ok(json!({ "ok": true })),
        Err(e) => {
            pins().remove(&label);
            failed(&format!("It could not be pinned: {e}"))
        }
    }
}

fn open(app: &AppHandle, label: &str, picture: (u32, u32), before: usize) -> tauri::Result<()> {
    let window: Window = crate::surface::interface_window!(app, label, String::new(), |window| window
        .title("Pinned screenshot")
        .resizable(false)
        .maximizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(false))?;
    let gone = label.to_owned();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            pins().remove(&gone);
        }
    });
    if let Some(monitor) = crate::live_float::work_monitor(app) {
        let (area, scale) = (monitor.work_area(), monitor.scale_factor());
        let (width, height) = first_size(picture, (f64::from(area.size.width) / scale, f64::from(area.size.height) / scale), scale);
        let px = |logical: f64| (logical * scale).round() as i32;
        // At the upper right, clear of the edge, each a little further in than the one before.
        let off = px(APART * (before as f64 + 1.0));
        let across = i32::try_from(area.size.width).unwrap_or(i32::MAX);
        // Moved first, then sized: the system sizes a window anew as it crosses to another scale.
        let _ = window.set_position(tauri::PhysicalPosition::new(area.position.x + (across - px(width) - off).max(0), area.position.y + off));
        let _ = window.set_size(tauri::PhysicalSize::new(px(width).unsigned_abs(), px(height).unsigned_abs()));
    }
    // Left out of recordings and screenshots, as Recorder's bar is.
    #[cfg(windows)]
    if let Ok(handle) = window.hwnd() {
        crate::recorder_watch::leave_out(handle.0 as usize);
    }
    window.show()
}

/// A pinned window's own calls, and the only ones it has. It never says which picture: that goes by its label.
pub fn call(app: &AppHandle, bridge: &Bridge, label: &str, namespace: &str, method: &str, args: &[Value]) -> Result<Value, Value> {
    let refused = || json!({ "kind": "not_available", "message": "Not a call for this window." });
    if namespace != "recording" {
        return Err(refused());
    }
    let window = app.get_window(label).ok_or_else(|| invalid("That window is closed."))?;
    match method {
        "pinned" => {
            let name = pins().get(label).cloned();
            Ok(name.and_then(|name| picture(bridge, &name).map(|picture| json!({ "name": name, "picture": picture }))).unwrap_or(Value::Null))
        }
        "sizePin" => {
            let bigger = args.first().and_then(Value::as_i64).unwrap_or(0) > 0;
            if let (Ok(size), Ok(at), Ok(Some(monitor))) = (window.inner_size(), window.outer_position(), window.current_monitor()) {
                let (scale, area) = (monitor.scale_factor(), monitor.work_area());
                let (width, height) = stepped((f64::from(size.width) / scale, f64::from(size.height) / scale), bigger, (f64::from(area.size.width) / scale, f64::from(area.size.height) / scale));
                let to = tauri::PhysicalSize::new((width * scale).round() as u32, (height * scale).round() as u32);
                // The corner with the buttons stays under the pointer.
                let _ = window.set_position(tauri::PhysicalPosition::new(at.x + size.width as i32 - to.width as i32, at.y));
                let _ = window.set_size(to);
            }
            Ok(Value::Null)
        }
        "closePin" => {
            pins().remove(label);
            let _ = window.destroy();
            Ok(Value::Null)
        }
        _ => Err(refused()),
    }
}

/// Closes them all: Mobius's window is gone.
pub fn over(app: &AppHandle) {
    let labels: Vec<String> = std::mem::take(&mut *pins()).into_keys().collect();
    for label in labels {
        if let Some(window) = app.get_window(&label) {
            let _ = window.destroy();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_says_how_big_it_is() {
        use base64::Engine;
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        png.extend([0, 0, 5, 0, 0, 0, 2, 208, 8, 6, 0, 0, 0, 1, 2, 3, 4]);
        let address = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(&png));
        assert_eq!(size_of(&address), Some((1280, 720)));
        assert_eq!(size_of("data:image/png;base64,AAAA"), None);
        assert_eq!(size_of("data:image/jpeg;base64,AAAA"), None);
    }

    #[test]
    fn it_opens_as_it_was_on_the_screen_or_as_big_as_there_is_room() {
        let screen = (1920.0, 1040.0);
        assert_eq!(first_size((400, 300), screen, 1.0), (400.0, 300.0));
        assert_eq!(first_size((800, 600), screen, 2.0), (400.0, 300.0));
        assert_eq!(first_size((1920, 1080), screen, 1.0), (768.0, 432.0));
        assert_eq!(first_size((60, 30), screen, 1.0), (240.0, 120.0));
        // A long page is wide enough to read, and scrolls.
        assert_eq!(first_size((1200, 9000), screen, 1.0), (460.0, 624.0));
    }

    #[test]
    fn it_grows_to_the_screen_and_shrinks_to_its_buttons() {
        let screen = (1000.0, 800.0);
        let (mut big, mut small) = ((400.0, 300.0), (400.0, 300.0));
        for _ in 0..40 {
            big = stepped(big, true, screen);
            small = stepped(small, false, screen);
        }
        assert!((big.0 - 1000.0).abs() < 0.01 && (big.1 - 750.0).abs() < 0.01, "{big:?}");
        assert!((small.0 - 160.0).abs() < 0.01 && (small.1 - 120.0).abs() < 0.01, "{small:?}");
    }

    #[test]
    fn only_a_pin_s_window_is_one() {
        assert!(is_pin("recorder-pin-3"));
        assert!(!is_pin("main") && !is_pin("recorder-bar"));
    }
}
