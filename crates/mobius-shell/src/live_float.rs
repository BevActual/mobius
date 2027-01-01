//! Mobius Live over other programs (docs/design/mobius-live.md): while Live is on and the Mobius window is not in front,
//! the Live bar shows in a small window of its own at the top of the screen, above whatever is open, without taking the
//! keyboard. It shows the same interface, which sees the window's label and draws only the bar.
//!
//! The main window works the bar out and hands it here (`push`); this keeps the last one and passes it to the bar's
//! window, which only draws it. What is pressed on the bar (`act`) goes back to the main window.
//!
//! When nothing has happened for a while the main window says the bar rests, and it shrinks to the mark alone at the
//! right side of the screen. While a program is full screen (a film, a game, a slideshow) it is put out of the way,
//! unless something waits on the person.
//!
//! Pressing the mark opens the conversation in the floating Mobius (float.rs), in the same place, beside the program the
//! person is in, with its asks and a message box that takes the keyboard only once clicked. While that shows it stands in
//! for the bar, and it shows Live's state at its top (the same view, sent there too).

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::Value;
use crate::native::{App, Window};

pub const LABEL: &str = "live-bar";
const WIDTH: f64 = 600.0;
const HEIGHT: f64 = 56.0;
/// Taller while it asks for an OK, so what would be allowed is read on the bar and never allowed unseen.
const ASKING_HEIGHT: f64 = 200.0;
/// The tallest an ask gets, with More open.
const TALLEST: f64 = 440.0;
/// The most a bar may hold: a few short lines of text.
const MAX_STATE: usize = 8 * 1024;
/// What may be pressed on the bar.
const ACTIONS: [&str; 19] = [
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
    "wake",
    "card",
    "mute",
    "voice",
    "watchDone",
    "askChoose",
    "using",
];
/// The mark at rest: a small round button near the right edge of the screen, this far across and this far off the edge.
const MARK: f64 = 50.0;
const MARK_GAP: f64 = 10.0;
/// The bar's corners, as its page draws them (`.live-bar` in live.css): half its height, so its ends are round, and no
/// rounder than this when it is taller.
const CORNER: f64 = 26.0;
/// How often a full-screen program is looked for while the bar is up.
const LOOK_EVERY: Duration = Duration::from_millis(800);

/// How far from the top of the screen the bar and the floating Mobius sit.
pub(crate) const TOP: f64 = 12.0;

/// The bar's size and where it goes, for what it shows.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Shape {
    /// Across the top, centred, this wide and tall.
    Bar(f64, f64),
    /// The mark alone, near the right edge.
    Mark,
}

fn shape_of(state: &Value) -> Shape {
    if state.get("rest").and_then(Value::as_bool) == Some(true) { Shape::Mark } else { bar_shape(state, *FIT.lock().unwrap_or_else(std::sync::PoisonError::into_inner)) }
}

/// The bar as big as its page last said it is, if that was drawn for the same kind of bar (asking or not); else as big
/// as such a bar may need.
fn bar_shape(state: &Value, fit: Option<Fit>) -> Shape {
    match fit {
        Some(fit) if fit.asking == asks(state) => Shape::Bar(fit.width, fit.height),
        _ => Shape::Bar(WIDTH, height_for(state)),
    }
}

fn asks(state: &Value) -> bool {
    state.get("ask").is_some_and(Value::is_object)
}

/// The size the bar's page drew it at (logical pixels), and whether it held an ask.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Fit {
    width: f64,
    height: f64,
    asking: bool,
}

/// What the bar's page says its size is, kept to sizes a bar can have: never too small to press, never over the screen.
fn fit_of(args: &[Value]) -> Option<Fit> {
    let size = |i: usize| args.get(i).and_then(Value::as_f64).filter(|n| n.is_finite());
    let (width, height) = (size(0)?, size(1)?);
    let asking = args.get(2).and_then(Value::as_bool)?;
    Some(Fit { width: width.clamp(120.0, WIDTH), height: height.clamp(40.0, TALLEST), asking })
}

static FIT: Mutex<Option<Fit>> = Mutex::new(None);

/// Something waits on the person: the bar shows even over a full-screen program.
fn needs_you(state: &Value) -> bool {
    state.get("needsYou").and_then(Value::as_bool) == Some(true)
}

/// The bar's height for what it shows.
fn height_for(state: &Value) -> f64 {
    if asks(state) { ASKING_HEIGHT } else { HEIGHT }
}

/// What a press on the bar tells the main window: the action, and for an answer the request it answers, so a press
/// on a bar drawn a moment ago never answers a newer ask, and which of its choices was pressed.
fn press(action: &str, ask: Option<&Value>, pick: Option<&Value>) -> Value {
    let mut said = serde_json::json!({ "action": action });
    for (name, value) in [("ask", ask), ("pick", pick)] {
        if let Some(number) = value.and_then(Value::as_u64) {
            said[name] = number.into();
        }
    }
    said
}

static LAST: Mutex<Value> = Mutex::new(Value::Null);
/// The main window wants the bar up (Live is on and Mobius is not in front); it may still be out of the way.
static WANTED: AtomicBool = AtomicBool::new(false);
/// The look-out for full-screen programs is running.
static LOOKING: AtomicBool = AtomicBool::new(false);

fn last() -> Value {
    LAST.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone()
}
/// Counts each show and hide, so a closing timer knows whether the bar was shown again since it was put away.
static TURN: AtomicU64 = AtomicU64::new(0);
/// How long a put-away bar stays loaded before its window closes: long enough that going back and forth between
/// Mobius and another program doesn't rebuild it, short enough that the page's memory (about 100 MB) comes back soon
/// after Live ends.
const UNLOAD_AFTER: Duration = Duration::from_secs(60);

fn invalid(message: &str) -> Value {
    serde_json::json!({ "kind": "invalid", "message": message })
}

fn build(app: &App) -> crate::native::Result<Window> {
    crate::surface::interface_window(app, LABEL, "", |window| window
        .title("Mobius Live")
        .inner_size(WIDTH, HEIGHT)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        // It never takes the keyboard from the program you are in: Mobius may be typing there.
        .focused(false)
        .focusable(false)
        .visible(false))
}

/// A screen's work area (clear of the taskbar), in physical pixels, and its scale.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Screen {
    pub left: i32,
    pub top: i32,
    pub width: u32,
    pub height: u32,
    pub scale: f64,
}

impl Screen {
    pub(crate) fn of(monitor: &crate::native::Monitor) -> Self {
        let area = monitor.work;
        Self { left: area.position.x, top: area.position.y, width: area.size.width, height: area.size.height, scale: monitor.scale }
    }
}

/// Where the bar was last put, so it moves only when the screen it belongs on, that screen's scale or its shape
/// changes.
static PLACED: Mutex<Option<(Screen, Shape)>> = Mutex::new(None);

/// The window's size and top-left corner, in the screen's own physical pixels, so a screen with another scale than the
/// last one gets the bar at its own size: across the top, clear of the edge, where a call's bar sits; or at rest, the
/// mark alone near the right edge, a third of the way down.
fn frame(screen: Screen, shape: Shape) -> ((u32, u32), (i32, i32)) {
    match shape {
        Shape::Bar(width, height) => top_of(screen, (width, height)),
        Shape::Mark => {
            let px = |logical: f64| (logical * screen.scale).round() as i32;
            let across = i32::try_from(screen.width).unwrap_or(i32::MAX);
            let down = i32::try_from(screen.height).unwrap_or(i32::MAX);
            let side = u32::try_from(px(MARK)).unwrap_or(0);
            ((side, side), (screen.left + across - px(MARK) - px(MARK_GAP), screen.top + down / 3))
        }
    }
}

/// A window of this size (logical pixels) across the top of the screen, centred and clear of the edge: its size and
/// top-left corner in the screen's own pixels. Never wider than the screen.
pub(crate) fn top_of(screen: Screen, (width, height): (f64, f64)) -> ((u32, u32), (i32, i32)) {
    let px = |logical: f64| (logical * screen.scale).round() as i32;
    let across = i32::try_from(screen.width).unwrap_or(i32::MAX);
    let width = px(width).min(across);
    ((u32::try_from(width).unwrap_or(0), u32::try_from(px(height)).unwrap_or(0)), (screen.left + (across - width) / 2, screen.top + px(TOP)))
}

/// The screen the person is working on: the one holding the program in front, else the one with the pointer, else the
/// one Mobius is on.
pub(crate) fn work_monitor(app: &App) -> Option<crate::native::Monitor> {
    #[cfg(windows)]
    if let Some((x, y)) = front_program_centre()
        && let Some(monitor) = app.screen_at(x, y)
    {
        return Some(monitor);
    }
    if let Some(at) = app.pointer()
        && let Some(monitor) = app.screen_at(at.x, at.y)
    {
        return Some(monitor);
    }
    app.window("main")
        .and_then(|main| main.screen())
        .or_else(|| app.first_screen())
}

/// The middle of the program in front, in physical pixels, when it is another program's (not Mobius's own card or bar).
#[cfg(windows)]
fn front_program_centre() -> Option<(f64, f64)> {
    use windows::Win32::Foundation::RECT;
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId};
    // SAFETY: plain queries on the window in front, into locals.
    unsafe {
        let front = GetForegroundWindow();
        if front.0.is_null() {
            return None;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(front, Some(&mut pid));
        if pid == std::process::id() {
            return None;
        }
        let mut rect = RECT::default();
        GetWindowRect(front, &mut rect).ok()?;
        Some((f64::from(rect.left + rect.right) / 2.0, f64::from(rect.top + rect.bottom) / 2.0))
    }
}

/// How round the window's corners are for a window of this size, in the same pixels: the mark is a circle, the bar has
/// round ends.
#[cfg_attr(not(windows), allow(dead_code))]
fn corner(scale: f64, shape: Shape, (width, height): (u32, u32)) -> i32 {
    let half = i32::try_from(width.min(height) / 2).unwrap_or(0);
    match shape {
        Shape::Mark => half,
        Shape::Bar(..) => half.min((CORNER * scale).round() as i32),
    }
}

/// Cuts the window to its rounded shape: what is outside it is not Mobius's, to see or to press. Only on Windows; on
/// other systems the window keeps the shape the system gives it.
#[cfg(windows)]
pub(crate) fn round_off(window: &Window, (width, height): (u32, u32), corner: i32) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Gdi::{CreateRoundRectRgn, SetWindowRgn};
    let Some(handle) = window.hwnd() else { return };
    let (Ok(width), Ok(height)) = (i32::try_from(width), i32::try_from(height)) else { return };
    // SAFETY: plain GDI on Mobius's own window; the system owns the region once it is set. A region leaves out its last
    // row and column, so it is made one larger.
    unsafe {
        let region = CreateRoundRectRgn(0, 0, width + 1, height + 1, corner * 2, corner * 2);
        let _ = SetWindowRgn(HWND(handle as _), Some(region), true);
    }
}

/// Puts the bar on the screen the person is working on, sized for what it shows.
fn place(app: &App, window: &Window, shape: Shape) {
    let Some(screen) = work_monitor(app).map(|m| Screen::of(&m)) else { return };
    let ((width, height), (x, y)) = frame(screen, shape);
    // Moved first, then sized: sized on its old screen, a window crossing to one with another scale is resized again by
    // the system as it arrives.
    let _ = window.set_position(crate::native::PhysicalPosition::new(x, y));
    let _ = window.set_size(crate::native::PhysicalSize::new(width, height));
    #[cfg(windows)]
    round_off(window, (width, height), corner(screen.scale, shape, (width, height)));
    *PLACED.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some((screen, shape));
}

/// The bar is where it belongs: on the screen the person is working on, at that screen's scale, in its shape.
fn placed_right(app: &App, shape: Shape) -> bool {
    let now = work_monitor(app).map(|m| Screen::of(&m));
    now.is_none() || *PLACED.lock().unwrap_or_else(std::sync::PoisonError::into_inner) == now.map(|screen| (screen, shape))
}

/// A program fills the screen in front (a film, a game, a presentation): Windows says so to apps that would otherwise
/// show a notification, or its window covers the screen. Windows' own word misses some windows that only cover it.
#[cfg(windows)]
pub(crate) fn full_screen_in_front() -> bool {
    windows_says_full() || covers_its_screen()
}

/// The window in front has no title bar and covers its whole screen, the taskbar too. The desktop and the system's own
/// sheets (Start, the switch between windows) do as well, and are no program.
#[cfg(windows)]
pub(crate) fn covers_its_screen() -> bool {
    use windows::Win32::Foundation::RECT;
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow};
    use windows::Win32::UI::WindowsAndMessaging::{GWL_STYLE, GetClassNameW, GetForegroundWindow, GetShellWindow, GetWindowLongPtrW, GetWindowRect, GetWindowThreadProcessId, WS_CAPTION};
    // SAFETY: plain questions about the window in front, each written into a value of this frame.
    unsafe {
        let front = GetForegroundWindow();
        if front.is_invalid() || GetWindowLongPtrW(front, GWL_STYLE) as u32 & WS_CAPTION.0 == WS_CAPTION.0 {
            return false;
        }
        let (mut its, mut shells) = (0, 0);
        GetWindowThreadProcessId(front, Some(&mut its));
        let shell = GetShellWindow();
        if !shell.is_invalid() {
            GetWindowThreadProcessId(shell, Some(&mut shells));
        }
        let mut name = [0u16; 64];
        let long = GetClassNameW(front, &mut name).max(0) as usize;
        if (shells != 0 && its == shells) || String::from_utf16_lossy(&name[..long]) == "Windows.UI.Core.CoreWindow" {
            return false;
        }
        let (mut at, mut screen) = (RECT::default(), MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() });
        if GetWindowRect(front, &mut at).is_err() || !GetMonitorInfoW(MonitorFromWindow(front, MONITOR_DEFAULTTONEAREST), &mut screen).as_bool() {
            return false;
        }
        let all = screen.rcMonitor;
        at.left <= all.left && at.top <= all.top && at.right >= all.right && at.bottom >= all.bottom
    }
}

#[cfg(windows)]
pub(crate) fn windows_says_full() -> bool {
    use windows::Win32::UI::Shell::{QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN, SHQueryUserNotificationState};
    // SAFETY: a plain query with no arguments.
    unsafe { SHQueryUserNotificationState() }.is_ok_and(|state| [QUNS_BUSY, QUNS_RUNNING_D3D_FULL_SCREEN, QUNS_PRESENTATION_MODE].contains(&state))
}

#[cfg(not(windows))]
fn full_screen_in_front() -> bool {
    false
}

/// Whether the bar should be off the screen now, though it is wanted: the card stands in for it, or a program is full
/// screen and nothing waits on the person.
fn in_the_way(full_screen: bool, card: bool, state: &Value) -> bool {
    card || (full_screen && !needs_you(state))
}

fn out_of_the_way(app: &App, state: &Value) -> bool {
    in_the_way(full_screen_in_front() || crate::desk_over::showing(), crate::float::showing(app), state)
}

/// While the bar is wanted: put it out of the way while a program is full screen, and back when it no longer is.
fn keep_out_of_the_way(app: &App) {
    if LOOKING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        while WANTED.load(Ordering::SeqCst) {
            std::thread::sleep(LOOK_EVERY);
            if !WANTED.load(Ordering::SeqCst) {
                break;
            }
            look(&app);
        }
        LOOKING.store(false, Ordering::SeqCst);
        // Wanted again just as this ended: look on.
        if WANTED.load(Ordering::SeqCst) {
            keep_out_of_the_way(&app);
        }
    });
}

/// Off the screen or back on it, and on the right screen, for what is in front now.
fn look(app: &App) {
    let away = out_of_the_way(app, &last());
    let Some(window) = app.window(LABEL) else { return };
    let shown = window.is_visible();
    // The person moved to a program on another screen, or a screen's scale or size changed: it follows.
    if shown && !away && !placed_right(app, shape_of(&last())) {
        place(app, &window, shape_of(&last()));
        own_area(Some(&window));
    }
    if away && shown {
        crate::front::hide(&window);
        own_area(None);
    } else if !away && !shown {
        place(app, &window, shape_of(&last()));
        crate::front::show_behind(&window);
        own_area(Some(&window));
    }
}

/// The floating Mobius just opened or closed in the bar's place: the bar steps aside, or comes back, at once.
pub fn look_now(app: &App) {
    if WANTED.load(Ordering::SeqCst) {
        look(app);
    }
}

/// Puts the bar away.
pub fn hide(app: &App) {
    WANTED.store(false, Ordering::SeqCst);
    // Mobius is in front again, or Live ended: the card no longer shows Live's state.
    *LAST.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Value::Null;
    let _ = app.emit_to(crate::float::LABEL, "mobius:live-bar", Value::Null);
    let turn = TURN.fetch_add(1, Ordering::SeqCst) + 1;
    if let Some(window) = app.window(LABEL) {
        crate::front::hide(&window);
        // Unloaded a while after it's put away, unless shown again by then; `show` builds it anew.
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(UNLOAD_AFTER);
            if TURN.load(Ordering::SeqCst) == turn {
                if let Some(window) = app.window(LABEL) {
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
pub fn call(app: &App, method: &str, args: &[Value]) -> Result<Value, Value> {
    match method {
        "show" => {
            TURN.fetch_add(1, Ordering::SeqCst);
            let window = match app.window(LABEL) {
                Some(window) => window,
                None => build(app).map_err(|e| invalid(&format!("The Live bar could not open: {e}")))?,
            };
            WANTED.store(true, Ordering::SeqCst);
            keep_out_of_the_way(app);
            let state = last();
            if !window.is_visible() && !out_of_the_way(app, &state) {
                place(app, &window, shape_of(&state));
                crate::front::show_behind(&window);
                own_area(Some(&window));
            }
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
            let shape = shape_of(&state);
            let before = std::mem::replace(&mut *LAST.lock().unwrap_or_else(std::sync::PoisonError::into_inner), state.clone());
            if let Some(window) = app.window(LABEL) {
                if shape_of(&before) != shape {
                    place(app, &window, shape);
                }
                // Something now waits on the person: shown at once, even over a full-screen program.
                let shown = window.is_visible();
                if WANTED.load(Ordering::SeqCst) && !shown && !out_of_the_way(app, &state) {
                    place(app, &window, shape);
                    crate::front::show_behind(&window);
                }
                own_area(window.is_visible().then_some(&window));
            }
            let _ = app.emit_to(LABEL, "mobius:live-bar", state.clone());
            let _ = app.emit_to(crate::float::LABEL, "mobius:live-bar", state);
            Ok(Value::Null)
        }
        // The bar's page has drawn itself: its window is that big, so nothing beside it is covered.
        "fit" => {
            let Some(fit) = fit_of(args) else { return Err(invalid("Not a size.")) };
            let state = last();
            let before = shape_of(&state);
            *FIT.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(fit);
            let shape = shape_of(&state);
            if shape != before
                && let Some(window) = app.window(LABEL)
                && window.is_visible()
            {
                place(app, &window, shape);
                own_area(Some(&window));
            }
            Ok(Value::Null)
        }
        // The keyboard's way to the bar: its card, in front with the keyboard in it.
        "card" => {
            if let Some(window) = app.window(LABEL) {
                crate::front::hide(&window);
            }
            own_area(None);
            crate::float::open(app, crate::float::Shows::Chat, true)
        }
        "last" => Ok(LAST.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone()),
        "act" => {
            let Some(action) = args.first().and_then(Value::as_str).filter(|a| ACTIONS.contains(a)) else {
                return Err(invalid("Not something the Live bar does."));
            };
            // The card: the bar steps aside for it (still wanted), and nothing is sent to the main window.
            if action == "card" {
                if let Some(window) = app.window(LABEL) {
                    crate::front::hide(&window);
                }
                own_area(None);
                return crate::float::open(app, crate::float::Shows::Chat, false);
            }
            // What a step is using opens in Mobius too, so Mobius comes forward for both.
            if action == "open" || action == "using" {
                hide(app);
                if let Some(main) = app.window("main") {
                    let _ = main.unminimize();
                    let _ = main.show();
                    // The bar never takes focus, so Mobius is not the program in front when Open is pressed, and Windows
                    // refuses a plain request to come forward; bring_forward works around that the supported ways.
                    #[cfg(windows)]
                    if let Some(handle) = main.hwnd() {
                        let _ = crate::computer::win::bring_forward(windows::Win32::Foundation::HWND(handle as _));
                    }
                    let _ = main.focus();
                }
                // The window coming forward is not enough: on Windows the keyboard stays with the outer window until the
                // page inside it is focused too, and keys typed then go nowhere.
                if let Some(page) = crate::surface::Surface::of(app, "main") {
                    page.focus();
                }
            }
            let _ = app.emit_to("main", "mobius:live-bar-act", press(action, args.get(1), args.get(2)));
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
        assert_eq!(super::press("askAllow", Some(&json!(12)), None), json!({ "action": "askAllow", "ask": 12 }));
        assert_eq!(super::press("stop", None, None), json!({ "action": "stop" }));
        assert_eq!(super::press("askChoose", Some(&json!(12)), Some(&json!(1))), json!({ "action": "askChoose", "ask": 12, "pick": 1 }));
        // Anything but a request number is left out, and the main window then answers nothing.
        assert_eq!(super::press("askAllow", Some(&json!("12")), None), json!({ "action": "askAllow" }));
    }

    #[test]
    fn it_rests_as_a_mark_and_stays_out_of_a_full_screen_program_unless_needed() {
        use super::{Shape, in_the_way, shape_of};
        assert_eq!(shape_of(&json!({ "rest": true })), Shape::Mark);
        assert_eq!(super::bar_shape(&json!({ "rest": false }), None), Shape::Bar(super::WIDTH, super::HEIGHT));
        assert!(in_the_way(true, false, &json!({ "needsYou": false })));
        assert!(!in_the_way(true, false, &json!({ "needsYou": true })));
        assert!(!in_the_way(false, false, &json!({})));
        // The card stands in for the bar, asks and all: it shows them itself.
        assert!(in_the_way(false, true, &json!({ "needsYou": true })));
    }

    #[test]
    fn it_is_placed_in_the_screen_s_own_pixels() {
        use super::{Screen, Shape, frame};
        let plain = Screen { left: 0, top: 0, width: 1920, height: 1040, scale: 1.0 };
        assert_eq!(frame(plain, Shape::Bar(600.0, 76.0)), ((600, 76), (660, 12)));
        // A second screen to the left, at 150%: twice the pixels across, the bar 1.5 times as many.
        let sharp = Screen { left: -3840, top: 0, width: 3840, height: 2100, scale: 1.5 };
        assert_eq!(frame(sharp, Shape::Bar(600.0, 76.0)), ((900, 114), (-3840 + 1470, 18)));
        assert_eq!(frame(sharp, Shape::Mark), ((75, 75), (-75 - 15, 700)));
        // Never wider than a small screen.
        let tiny = Screen { left: 0, top: 0, width: 500, height: 400, scale: 1.0 };
        assert_eq!(frame(tiny, Shape::Bar(600.0, 76.0)).0, (500, 76));
    }

    #[test]
    fn its_ends_are_round_and_a_taller_one_has_the_same_corners() {
        use super::{Shape, corner};
        assert_eq!(corner(1.0, Shape::Mark, (50, 50)), 25);
        assert_eq!(corner(1.0, Shape::Bar(232.0, 52.0), (232, 52)), 26);
        assert_eq!(corner(1.0, Shape::Bar(420.0, 240.0), (420, 240)), 26);
        assert_eq!(corner(1.5, Shape::Bar(420.0, 240.0), (630, 360)), 39);
    }

    #[test]
    fn it_is_as_big_as_its_page_drew_it_for_what_it_shows_now() {
        use super::{Fit, Shape, bar_shape, fit_of};
        let small = fit_of(&[json!(232), json!(54), json!(false)]).unwrap();
        assert_eq!(small, Fit { width: 232.0, height: 54.0, asking: false });
        assert_eq!(bar_shape(&json!({ "ask": null }), Some(small)), Shape::Bar(232.0, 54.0));
        // An ask arrives: until its page says how big it is, it gets all the room an ask may need.
        assert_eq!(bar_shape(&json!({ "ask": { "id": 1 } }), Some(small)), Shape::Bar(super::WIDTH, super::ASKING_HEIGHT));
        // Never too small to press or bigger than a bar, whatever the page says.
        assert_eq!(fit_of(&[json!(1), json!(9000), json!(true)]).unwrap(), Fit { width: 120.0, height: super::TALLEST, asking: true });
        assert!(fit_of(&[json!("wide"), json!(54), json!(false)]).is_none());
        assert!(fit_of(&[]).is_none());
    }

    #[test]
    fn the_bar_grows_while_it_asks() {
        assert!(super::height_for(&json!({ "ask": { "id": 1 } })) > super::height_for(&json!({ "ask": null })));
    }
}
