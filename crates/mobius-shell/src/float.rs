//! The one floating Mobius over other programs (docs/design/floating-mobius.md): a small window at the top of the screen
//! that is a field to ask, find or open with, and grows into the answer. Ctrl+Space (unless changed) opens it; closing
//! goes back to the program you were in. It shows the same interface, which sees the window's label and draws only it.
//!
//! What is chosen in the field is handed to the main window, which comes forward and opens it. A question is answered
//! here: the window then holds the conversation, stays when you go back to your program, and stands in for Mobius Live's
//! bar (live_float.rs), which sits in the same place.
//!
//! The page says how big it is as drawn (`fit`), and the window is no bigger. It is made the first time and then hidden
//! and shown, so it opens at once after that. Left unused for a while it is let go: its page holds about 120 MB.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use serde_json::{Value, json};
use crate::native::{App, Window};

use crate::front;
use crate::live_float::{Screen, top_of, work_monitor};

pub const LABEL: &str = "float";
const WIDTH: f64 = 640.0;
/// The field alone.
const FIELD: f64 = 60.0;
/// The smallest and largest its page may ask for (logical pixels); never taller than the screen has room for, too.
const NARROWEST: f64 = 320.0;
const TALLEST: f64 = 760.0;
/// Its corners, as its page draws them (`.float` in float.css): the field's ends are round, and a taller one's no rounder.
const CORNER: f64 = 30.0;
/// The most a question from the window may hold, and the most an answer to it may.
const MAX_QUERY: usize = 2000;
const MAX_ANSWER: usize = 256 * 1024;

/// How long the hidden window is kept, so opening it again soon is instant.
const UNLOAD_AFTER: Duration = Duration::from_secs(10 * 60);

/// Counts the times it was opened or put away, so a wait begun before the last of them ends nothing.
static TURN: AtomicU64 = AtomicU64::new(0);

/// What the window holds.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shows {
    /// The field, which goes when you click elsewhere, as a menu does.
    Field,
    /// The conversation, which stays until it is closed.
    Chat,
}

impl Shows {
    fn name(self) -> &'static str {
        match self {
            Self::Field => "field",
            Self::Chat => "chat",
        }
    }
}

static SHOWS: Mutex<Shows> = Mutex::new(Shows::Field);
/// Its size as its page last drew it (logical pixels).
static FIT: Mutex<(f64, f64)> = Mutex::new((WIDTH, FIELD));
/// A question to ask as it opens.
static ASKED: Mutex<Option<String>> = Mutex::new(None);
/// The window whose field asked the main one what it finds last: the answer goes back to it.
static FINDER: Mutex<String> = Mutex::new(String::new());
/// The person moved it: it stays there until it is opened again.
static MOVED: AtomicBool = AtomicBool::new(false);
/// It is being opened beside the program the person is in: making its page must not bring it forward either
/// (cef_engine/chromium/interface.rs).
static BESIDE: AtomicBool = AtomicBool::new(false);

#[cfg(windows)]
pub fn opens_beside() -> bool {
    BESIDE.load(Ordering::SeqCst)
}

fn shows() -> Shows {
    *SHOWS.lock().unwrap_or_else(PoisonError::into_inner)
}

fn invalid(message: &str) -> Value {
    json!({ "kind": "invalid", "message": message })
}

/// Whether it is on the screen: while it is, it stands in for Mobius Live's bar.
pub fn showing(app: &App) -> bool {
    app.window(LABEL).is_some_and(|w| w.is_visible())
}

/// The main window hears whether the conversation is open here.
fn tell(app: &App) {
    let _ = app.emit("mobius:float-open", showing(app) && shows() == Shows::Chat);
}

/// Puts it away. If it has the keyboard, the program it was opened over gets it again; when another window is in front
/// already (a click there), that one stays.
pub fn put_away(app: &App) {
    if let Some(window) = app.window(LABEL) {
        let leaving: Vec<Window> = [LABEL, crate::live_float::LABEL].iter().filter_map(|label| app.window(label)).collect();
        front::back_from(&leaving);
        hide(&window);
    }
}

/// Hides the window, and lets it go if it is not opened again for a while.
fn hide(window: &Window) {
    // Hiding is heard as going behind another window, which comes here again: once is enough.
    if !window.is_visible() {
        return;
    }
    // Both ways: shown beside the person's program it is shown by Windows alone, and the window, which believes it is
    // hidden still, would do nothing. It has to know too, or showing it again later would do nothing.
    let _ = window.hide();
    front::hide(window);
    let turn = TURN.fetch_add(1, Ordering::SeqCst) + 1;
    let app = window.app().clone();
    tell(&app);
    crate::live_float::look_now(&app);
    std::thread::spawn(move || {
        std::thread::sleep(UNLOAD_AFTER);
        if TURN.load(Ordering::SeqCst) == turn {
            unload(&app);
        }
    });
}

/// Lets go of the hidden window and its page; opening it makes it anew.
pub fn unload(app: &App) {
    if let Some(window) = app.window(LABEL).filter(|w| !w.is_visible()) {
        let _ = window.destroy();
    }
}

/// Its key: the field over the program in front, or put away when it is already open with the keyboard in it. A
/// conversation left open beside the program comes forward instead.
pub fn toggle(app: &App) {
    match app.window(LABEL) {
        Some(window) if window.is_visible() => {
            if front::is(&window) {
                put_away(app);
            } else {
                let _ = open(app, shows(), true);
            }
        }
        _ => {
            let _ = open(app, Shows::Field, true);
        }
    }
}

/// Opens it. With `keys` it comes to the front with the keyboard in it; without, it opens beside the program the person
/// is in, which keeps the keyboard until they click here (from Mobius Live's bar).
pub fn open(app: &App, what: Shows, keys: bool) -> Result<Value, Value> {
    TURN.fetch_add(1, Ordering::SeqCst);
    // Closing it goes back to the program the person was in last.
    front::follow(app);
    *SHOWS.lock().unwrap_or_else(PoisonError::into_inner) = what;
    // What the person had selected and whether they were typing, before the field takes the keyboard. Only with their
    // own "Let Mobius use this computer", as pointing.
    if keys {
        crate::float_here::note(app.kept::<crate::Shell>().is_some_and(|shell| shell.bridge.preference("computerUse") == Value::Bool(true)));
    }
    let known = app.window(LABEL);
    let already = known.as_ref().is_some_and(|w| w.is_visible());
    if !already {
        MOVED.store(false, Ordering::SeqCst);
        // The field is always as tall when it opens; a conversation says how tall it is once it is drawn.
        if what == Shows::Field {
            *FIT.lock().unwrap_or_else(PoisonError::into_inner) = (WIDTH, FIELD);
        }
    }
    let window = match known {
        Some(window) => {
            let _ = app.emit_to(LABEL, "mobius:float-shown", json!({ "shows": what.name(), "keys": keys, "here": crate::float_here::noted(), "ask": asked() }));
            window
        }
        None => {
            BESIDE.store(!keys, Ordering::SeqCst);
            build(app, keys).map_err(|e| invalid(&format!("Mobius could not open here: {e}")))?
        }
    };
    if !already {
        place(app, &window);
    }
    if keys {
        let _ = window.show();
        forward(app, &window);
    } else if !already {
        show_quietly(&window);
    }
    tell(app);
    crate::live_float::look_now(app);
    Ok(Value::Null)
}

/// Brings it to the front with the keyboard in its page. Asked for by a key pressed in another program: Windows lets the
/// program the person just used bring a window forward only the supported ways.
pub(crate) fn forward(app: &App, window: &Window) {
    #[cfg(windows)]
    if let Some(handle) = window.hwnd() {
        let _ = crate::computer::win::bring_forward(windows::Win32::Foundation::HWND(handle as _));
    }
    let _ = window.focus();
    if let Some(page) = crate::surface::Surface::of(app, window.label()) {
        page.focus();
        #[cfg(windows)]
        see_to_keyboard(window.clone(), page);
    }
}

/// Just opened to be typed in, a window can be left with the keyboard itself, and its page gets no letters. Looked at a
/// few times while it comes up, and given to the page then.
#[cfg(windows)]
fn see_to_keyboard(window: Window, page: crate::surface::Surface) {
    std::thread::spawn(move || {
        for wait in [150, 350, 1000, 2000] {
            std::thread::sleep(Duration::from_millis(wait));
            if !front::is(&window) {
                return;
            }
            if front::keyboard_outside_its_page(&window) {
                eprintln!("[{}] had the keyboard outside its page; the page gets it", window.label());
                page.focus();
            }
        }
    });
}

/// Shows it without making it the one in front.
fn show_quietly(window: &Window) {
    // On Windows, tao brings a window that is shown forward again with every change to how it may be used.
    #[cfg(windows)]
    front::show_behind(window);
    #[cfg(not(windows))]
    {
        let _ = window.set_focusable(false);
        let _ = window.show();
        let _ = window.set_focusable(true);
    }
}

fn build(app: &App, keys: bool) -> crate::native::Result<Window> {
    let window = crate::surface::interface_window(app, LABEL, "", |window| window
        .title("Mobius")
        .inner_size(WIDTH, FIELD)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(keys)
        .visible(false))?;
    // Clicking anywhere else puts the field away, as a menu does. A conversation stays beside the work.
    let hidden = window.clone();
    front::watch(&window, move |front| {
        if !front && shows() == Shows::Field {
            hide(&hidden);
        }
    });
    // Closed another way (Alt+F4): put away, and kept for next time.
    let handle = app.clone();
    window.on_event(move |event| {
        if let crate::native::WindowEvent::CloseRequested(request) = event {
            request.refuse();
            put_away(&handle);
        }
    });
    Ok(window)
}

/// Opens it with a question asked elsewhere over the same program (the Desk over the screen), to be answered here.
pub fn ask(app: &App, text: &str) -> Result<Value, Value> {
    *ASKED.lock().unwrap_or_else(PoisonError::into_inner) = Some(text.to_owned());
    open(app, Shows::Chat, true)
}

/// That question, for the page to ask once.
fn asked() -> Option<String> {
    ASKED.lock().unwrap_or_else(PoisonError::into_inner).take()
}

/// The window's size and top-left corner in the screen's own pixels: across the top, centred, where Mobius Live's bar
/// sits, and never taller than the screen has room for.
fn frame(screen: Screen, (width, height): (f64, f64)) -> ((u32, u32), (i32, i32)) {
    let room = f64::from(screen.height) / screen.scale - 2.0 * crate::live_float::TOP;
    top_of(screen, (width.clamp(NARROWEST, WIDTH), height.clamp(FIELD, TALLEST.min(room).max(FIELD))))
}

/// Puts it at the top of the screen the person is working on, sized as its page drew it. Moved by the person, it keeps
/// its place and only grows or shrinks.
fn place(app: &App, window: &Window) {
    let monitor = if MOVED.load(Ordering::SeqCst) || window.is_visible() { window.screen() } else { None };
    let Some(screen) = monitor.or_else(|| work_monitor(app)).map(|m| Screen::of(&m)) else { return };
    let fit = *FIT.lock().unwrap_or_else(PoisonError::into_inner);
    let ((width, height), (x, y)) = frame(screen, fit);
    if !MOVED.load(Ordering::SeqCst) {
        let _ = window.set_position(crate::native::PhysicalPosition::new(x, y));
    }
    let _ = window.set_size(crate::native::PhysicalSize::new(width, height));
    #[cfg(windows)]
    {
        let half = i32::try_from(width.min(height) / 2).unwrap_or(0);
        crate::live_float::round_off(window, (width, height), half.min((CORNER * screen.scale).round() as i32));
    }
    #[cfg(not(windows))]
    let _ = CORNER;
}

/// What its page says its size is, kept to numbers.
fn fit_of(args: &[Value]) -> Option<(f64, f64)> {
    let size = |i: usize| args.get(i).and_then(Value::as_f64).filter(|n| n.is_finite() && *n > 0.0);
    Some((size(0)?, size(1)?))
}

/// Things chosen here that the main window does without coming forward.
fn stays_behind(chosen: &Value) -> bool {
    chosen.get("kind").and_then(Value::as_str) == Some("live")
}

fn main_forward(app: &App) {
    if let Some(main) = app.window("main") {
        main.bring_forward();
    }
}

/// Its calls, from its own window, from the main one, and from the field in the Desk over the screen.
pub fn call(app: &App, label: &str, method: &str, args: &[Value]) -> Result<Value, Value> {
    match method {
        // The main window: the conversation, over other programs.
        "open" => open(app, Shows::Chat, true),
        "hide" => {
            if label == crate::desk_over::LABEL {
                crate::desk_over::put_away(app);
            } else {
                put_away(app);
            }
            Ok(Value::Null)
        }
        "isOpen" => Ok(Value::Bool(showing(app) && shows() == Shows::Chat)),
        // Its page, just made: what it is to show.
        "shows" => Ok(json!({ "shows": shows().name(), "keys": !BESIDE.load(Ordering::SeqCst), "here": crate::float_here::noted(), "ask": asked() })),
        // A question was asked in the field: it holds the conversation from now on.
        "chat" => {
            *SHOWS.lock().unwrap_or_else(PoisonError::into_inner) = Shows::Chat;
            tell(app);
            Ok(Value::Null)
        }
        "fit" => {
            let Some(fit) = fit_of(args) else { return Err(invalid("Not a size.")) };
            let before = std::mem::replace(&mut *FIT.lock().unwrap_or_else(PoisonError::into_inner), fit);
            if before != fit
                && let Some(window) = app.window(LABEL)
            {
                place(app, &window);
            }
            Ok(Value::Null)
        }
        // An answer goes into the box the person was typing in. It is put away first, so their program has the keyboard;
        // when it could not be put in, it comes back and says why.
        "insert" => {
            let Some(text) = args.first().and_then(Value::as_str).filter(|t| t.len() <= MAX_ANSWER) else { return Err(invalid("No words to put in.")) };
            put_away(app);
            let done = crate::float_here::insert(text);
            if done["ok"] != true {
                let _ = open(app, Shows::Chat, true);
            }
            Ok(done)
        }
        "moved" => {
            MOVED.store(true, Ordering::SeqCst);
            Ok(Value::Null)
        }
        "setOnTop" => {
            if let Some(window) = app.window(LABEL) {
                let _ = window.set_always_on_top(args.first().and_then(Value::as_bool).unwrap_or(true));
            }
            Ok(Value::Null)
        }
        // From the conversation here back to the full window.
        "showMain" => {
            put_away(app);
            main_forward(app);
            Ok(Value::Null)
        }
        "run" => {
            let chosen = args.first().cloned().unwrap_or(Value::Null);
            if !chosen.is_object() {
                return Err(invalid("Nothing was chosen."));
            }
            if stays_behind(&chosen) {
                crate::desk_over::put_away(app);
                put_away(app);
            } else {
                crate::desk_over::hide(app);
                if let Some(window) = app.window(LABEL) {
                    hide(&window);
                }
                main_forward(app);
            }
            let _ = app.emit_to("main", "mobius:launch", chosen);
            Ok(Value::Null)
        }
        // The field asks the main window what it finds for the words typed; the main window answers. Rust only passes
        // each on, checked for shape and size.
        "find" => {
            let (Some(query), Some(seq)) = (args.first().and_then(Value::as_str), args.get(1).and_then(Value::as_u64)) else {
                return Err(invalid("A question needs its words and a number."));
            };
            if query.len() > MAX_QUERY {
                return Err(invalid("Those words are too long."));
            }
            *FINDER.lock().unwrap_or_else(PoisonError::into_inner) = label.to_owned();
            let _ = app.emit_to("main", "mobius:launcher-find", json!({ "query": query, "seq": seq }));
            Ok(Value::Null)
        }
        "answer" => {
            let answer = args.first().cloned().unwrap_or(Value::Null);
            if !answer.is_object() || answer.to_string().len() > MAX_ANSWER {
                return Err(invalid("Not an answer."));
            }
            let asker = FINDER.lock().unwrap_or_else(PoisonError::into_inner).clone();
            let _ = app.emit_to(&asker, "mobius:launcher-found", answer);
            Ok(Value::Null)
        }
        _ => Err(json!({ "kind": "not_available", "message": "Not a call of the floating Mobius." })),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_sits_at_the_top_as_big_as_its_page_drew_it() {
        let plain = Screen { left: 0, top: 0, width: 1920, height: 1040, scale: 1.0 };
        assert_eq!(frame(plain, (640.0, 60.0)), ((640, 60), (640, 12)));
        assert_eq!(frame(plain, (640.0, 300.4)).0, (640, 300));
        // A second screen to the left, at 150%.
        let sharp = Screen { left: -3840, top: 0, width: 3840, height: 2100, scale: 1.5 };
        assert_eq!(frame(sharp, (640.0, 60.0)), ((960, 90), (-3840 + 1440, 18)));
    }

    #[test]
    fn it_never_grows_past_the_screen_or_too_small_to_press() {
        let low = Screen { left: 0, top: 0, width: 1280, height: 500, scale: 1.0 };
        assert_eq!(frame(low, (9000.0, 9000.0)).0, (640, 476));
        assert_eq!(frame(low, (1.0, 1.0)).0, (320, 60));
        assert!(fit_of(&[json!("wide"), json!(60)]).is_none());
        assert!(fit_of(&[json!(640)]).is_none());
        assert_eq!(fit_of(&[json!(640), json!(60)]), Some((640.0, 60.0)));
    }

    #[test]
    fn only_starting_live_leaves_the_main_window_behind() {
        assert!(stays_behind(&json!({ "kind": "live" })));
        assert!(!stays_behind(&json!({ "kind": "app", "app": "mail" })));
    }
}
