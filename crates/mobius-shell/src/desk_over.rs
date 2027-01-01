//! The Desk over other programs (docs/design/desk.md, "Over other programs"). Two windows: one that only
//! dims the whole screen, and over it one with the Desk's page, cut to its cards, so the program stays to be seen
//! between them. Neither touches the program under it.
//!
//! Its key works from anywhere only while a program fills the screen (`watch`): elsewhere the key stays the programs'
//! own, and the button in the floating field opens it. What it shows, and what a press does, is the main window's: it
//! sends plain data, and hears the presses. Shown and hidden; left unused for a while it is let go.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use serde_json::{Value, json};

use crate::front;
use crate::native::{App, PhysicalSize, Window};

pub const LABEL: &str = "desk-over";
const DIM: &str = "desk-over-dim";
/// How dark the screen gets under it, of 255.
#[cfg(windows)]
const DARK: u8 = 150;
/// The most the main window may send to be shown, and a press may say.
const MAX_DATA: usize = 1024 * 1024;
const MAX_PRESS: usize = 16 * 1024;
/// The most cards it is cut to.
const MAX_CARDS: usize = 64;
const MAX_QUESTION: usize = 20_000;
const UNLOAD_AFTER: Duration = Duration::from_secs(5 * 60);

static ON: AtomicBool = AtomicBool::new(false);
/// Counts the times it was opened or put away, so a wait begun before the last of them ends nothing.
static TURN: AtomicU64 = AtomicU64::new(0);
/// When it was opened, and when its cards could first be seen: a press before that, or just after, was meant for the
/// program, and doesn't put it away.
static OPENED: Mutex<Option<(Instant, Option<Instant>)>> = Mutex::new(None);
const SETTLES: Duration = Duration::from_millis(500);
/// A page that shows nothing for this long can be put away all the same.
const COMES: Duration = Duration::from_secs(3);
/// What the main window sent last, for a page that is only now being made.
static LAST: Mutex<Value> = Mutex::new(Value::Null);

fn invalid(message: &str) -> Value {
    json!({ "kind": "invalid", "message": message })
}

pub fn showing() -> bool {
    ON.load(Ordering::SeqCst)
}

fn both(app: &App) -> Vec<Window> {
    [LABEL, DIM].iter().filter_map(|label| app.window(label)).collect()
}

/// Its key: over what is in front, or away again.
pub fn toggle(app: &App) {
    if showing() {
        put_away(app);
    } else if let Err(e) = open(app) {
        eprintln!("[desk] {e}");
    }
}

pub fn open(app: &App) -> Result<Value, Value> {
    // Locked, there is nothing to lay out: Mobius comes forward with its lock.
    let locked = app.kept::<crate::Shell>().is_some_and(|shell| shell.bridge.call("lock", "state", &[]).is_ok_and(|s| s["locked"] == true));
    if locked {
        main_forward(app);
        return Ok(Value::Null);
    }
    TURN.fetch_add(1, Ordering::SeqCst);
    // Closing it goes back to the program the person was in.
    front::follow(app);
    let Some(screen) = crate::live_float::work_monitor(app) else { return Err(invalid("There is no screen to show it on.")) };
    let failed = |e: crate::native::Error| invalid(&format!("The Desk could not open here: {e}"));
    let dim = match app.window(DIM) {
        Some(window) => window,
        None => build_dim(app).map_err(failed)?,
    };
    let desk = match app.window(LABEL) {
        Some(window) => window,
        None => build(app).map_err(failed)?,
    };
    for window in [&dim, &desk] {
        let _ = window.set_position(screen.at);
        let _ = window.set_size(PhysicalSize::new(screen.size.width, screen.size.height));
    }
    ON.store(true, Ordering::SeqCst);
    *OPENED.lock().unwrap_or_else(PoisonError::into_inner) = Some((Instant::now(), None));
    // Nothing of it shows until its page says where its cards are, each time: an empty page would cover the program, and
    // the cards of last time could be pressed before the page knows it is open.
    cut(&desk, &[]);
    front::show_behind(&dim);
    let _ = desk.show();
    crate::float::forward(app, &desk);
    eprintln!("[desk] laid over the program in front");
    tell(app, true);
    let _ = app.emit_to(LABEL, "mobius:desk-over-shown", Value::Null);
    Ok(Value::Null)
}

/// Everyone hears: the main window sends what it shows only while it is open.
fn tell(app: &App, on: bool) {
    let _ = app.emit("mobius:desk-over-open", on);
    // Live's bar steps aside for it, unless it needs the person, and comes back.
    crate::live_float::look_now(app);
}

/// Away, and the program it was opened over has the keyboard again.
pub fn put_away(app: &App) {
    if showing() {
        front::back_from(&both(app));
        hide(app);
    }
}

/// Away, leaving which window comes forward to others.
pub fn hide(app: &App) {
    // Hiding is heard as going behind another window, which comes here again: once is enough.
    if !ON.swap(false, Ordering::SeqCst) {
        return;
    }
    eprintln!("[desk] put away");
    for window in both(app) {
        // Both ways, as the floating Mobius (float.rs): one shown by Windows alone is hidden so too.
        let _ = window.hide();
        front::hide(&window);
    }
    *LAST.lock().unwrap_or_else(PoisonError::into_inner) = Value::Null;
    tell(app, false);
    let (turn, app) = (TURN.fetch_add(1, Ordering::SeqCst) + 1, app.clone());
    std::thread::spawn(move || {
        std::thread::sleep(UNLOAD_AFTER);
        if TURN.load(Ordering::SeqCst) == turn {
            over(&app);
        }
    });
}

/// Lets both windows go: unused for a while, or Mobius is ending.
pub fn over(app: &App) {
    ON.store(false, Ordering::SeqCst);
    for window in both(app) {
        let _ = window.destroy();
    }
}

fn build(app: &App) -> crate::native::Result<Window> {
    let window = crate::surface::interface_window(app, LABEL, "", |window| window.title("Mobius").inner_size(800.0, 600.0).resizable(false).decorations(false).always_on_top(true).skip_taskbar(true).visible(false))?;
    goes_behind(app, &window);
    Ok(window)
}

fn build_dim(app: &App) -> crate::native::Result<Window> {
    let window = crate::native::WindowBuilder::new(app, DIM).title("Mobius").inner_size(800.0, 600.0).resizable(false).decorations(false).always_on_top(true).skip_taskbar(true).focused(false).visible(false).build()?;
    #[cfg(windows)]
    if let Some(handle) = window.hwnd() {
        use windows::Win32::Foundation::{COLORREF, HWND};
        use windows::Win32::UI::WindowsAndMessaging::{GWL_EXSTYLE, GetWindowLongPtrW, LWA_ALPHA, SetLayeredWindowAttributes, SetWindowLongPtrW, WS_EX_LAYERED};
        let handle = HWND(handle as _);
        // SAFETY: changes how Mobius's own window is drawn. Nothing is painted in it, so it is black all over.
        unsafe {
            SetWindowLongPtrW(handle, GWL_EXSTYLE, GetWindowLongPtrW(handle, GWL_EXSTYLE) | WS_EX_LAYERED.0 as isize);
            let _ = SetLayeredWindowAttributes(handle, COLORREF(0), DARK, LWA_ALPHA);
        }
    }
    goes_behind(app, &window);
    Ok(window)
}

/// Another program comes to the front (a switch to it, a notice): the Desk goes. A press beside its cards lands on the
/// dimmed screen, which goes back to the program. Closed another way (Alt+F4), it is put away and kept.
fn goes_behind(app: &App, window: &Window) {
    if window.label() == LABEL {
        let handle = app.clone();
        front::watch(window, move |front| {
            if front {
                return;
            }
            // Told while Windows is still going from one window to the other: which one it became is known a moment later.
            let app = handle.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(50));
                let is = |label: &str| app.window(label).is_some_and(|w| front::is(&w));
                let early = OPENED.lock().unwrap_or_else(PoisonError::into_inner).is_some_and(|(opened, seen)| seen.map_or(opened.elapsed() < COMES, |at| at.elapsed() < SETTLES + Duration::from_millis(50)));
                if is(DIM) && early {
                    if let Some(desk) = app.window(LABEL) {
                        crate::float::forward(&app, &desk);
                    }
                } else if is(DIM) {
                    put_away(&app);
                } else if !is(LABEL) {
                    hide(&app);
                }
            });
        });
    }
    let handle = app.clone();
    window.on_event(move |event| {
        if let crate::native::WindowEvent::CloseRequested(request) = event {
            request.refuse();
            put_away(&handle);
        }
    });
}

/// One card of the page, in the screen's own pixels: left, top, width, height and how round its corners are.
type Card = [i32; 5];

/// What the page says its cards are, kept to whole numbers that can be on a screen.
fn cards_of(said: &Value) -> Option<Vec<Card>> {
    let cards = said.as_array().filter(|a| a.len() <= MAX_CARDS)?;
    cards.iter().map(|card| {
        let n = card.as_array().filter(|a| a.len() == 5)?;
        let mut out = [0; 5];
        for (to, from) in out.iter_mut().zip(n) {
            *to = from.as_f64().filter(|n| n.is_finite() && n.abs() <= 65_536.0)?.round() as i32;
        }
        (out[2] > 0 && out[3] > 0 && out[4] >= 0).then_some(out)
    }).collect()
}

/// Cuts the window to its cards: what is between them is the program's, to see, and the dimmed screen's, to press.
#[cfg(windows)]
fn cut(window: &Window, cards: &[Card]) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::Graphics::Gdi::{CombineRgn, CreateRectRgn, CreateRoundRectRgn, DeleteObject, RGN_OR, SetWindowRgn};
    let Some(handle) = window.hwnd() else { return };
    // SAFETY: plain GDI on Mobius's own window; the system owns the whole region once it is set, and each part is let go
    // here. A region leaves out its last row and column, so each is made one larger.
    unsafe {
        let whole = CreateRectRgn(0, 0, 0, 0);
        for [x, y, w, h, round] in cards {
            let part = CreateRoundRectRgn(*x, *y, x + w + 1, y + h + 1, round * 2, round * 2);
            let _ = CombineRgn(Some(whole), Some(whole), Some(part), RGN_OR);
            let _ = DeleteObject(part.into());
        }
        let _ = SetWindowRgn(HWND(handle as _), Some(whole), true);
    }
}

#[cfg(not(windows))]
fn cut(_window: &Window, _cards: &[Card]) {}

fn main_forward(app: &App) {
    if let Some(main) = app.window("main") {
        main.bring_forward();
    }
}

/// Its calls: what it shows comes from the main window, what is pressed from its own.
pub fn call(app: &App, label: &str, method: &str, args: &[Value]) -> Result<Value, Value> {
    let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
    let here = label == LABEL;
    match method {
        "isOpen" => Ok(Value::Bool(showing())),
        // From the floating field, over any program.
        "open" if label == crate::float::LABEL => {
            crate::float::put_away(app);
            open(app)
        }
        "send" if label == "main" => {
            if arg(0).to_string().len() > MAX_DATA {
                return Err(invalid("That is too much to show."));
            }
            if showing() {
                *LAST.lock().unwrap_or_else(PoisonError::into_inner) = arg(0).clone();
                let _ = app.emit_to(LABEL, "mobius:desk-over-data", arg(0).clone());
            }
            Ok(Value::Null)
        }
        "last" if here => Ok(LAST.lock().unwrap_or_else(PoisonError::into_inner).clone()),
        "cards" if here => {
            let Some(cards) = cards_of(arg(0)) else { return Err(invalid("Not cards.")) };
            if let Some(window) = app.window(LABEL) {
                cut(&window, &cards);
            }
            if !cards.is_empty()
                && let Some((_, seen)) = OPENED.lock().unwrap_or_else(PoisonError::into_inner).as_mut()
            {
                seen.get_or_insert_with(Instant::now);
            }
            Ok(Value::Null)
        }
        "hide" if here => {
            put_away(app);
            Ok(Value::Null)
        }
        // Something of it was pressed. One that opens something goes on in the main window, which comes forward.
        "press" if here => {
            if !arg(0).is_object() || arg(0).to_string().len() > MAX_PRESS {
                return Err(invalid("Not a press."));
            }
            if arg(1) == &Value::Bool(true) {
                hide(app);
                main_forward(app);
            }
            let _ = app.emit_to("main", "mobius:desk-over-press", arg(0).clone());
            Ok(Value::Null)
        }
        // A question is answered by the floating Mobius, over the same program.
        "ask" if here => {
            let Some(text) = arg(0).as_str().filter(|t| !t.trim().is_empty() && t.len() <= MAX_QUESTION) else { return Err(invalid("No question.")) };
            put_away(app);
            crate::float::ask(app, text)
        }
        _ => Err(json!({ "kind": "not_available", "message": "Not a call for this window." })),
    }
}

/// Keeps the bridge told whether a program fills the screen, which decides whose the keys are. Looked at when another
/// window comes to the front, and every two seconds, as a program may fill the screen while it stays in front.
#[cfg(windows)]
pub fn watch(app: &App, bridge: std::sync::Arc<mobius_host::bridge::Bridge>) {
    const LOOK_EVERY: Duration = Duration::from_secs(2);
    /// A program brought forward fills the screen a moment later.
    const SETTLES: Duration = Duration::from_millis(300);
    front::follow(app);
    let mut was = None;
    let started = std::thread::Builder::new().name("full-screen".into()).spawn(move || {
        loop {
            // The Desk itself fills the screen while it is open: what was so before it still is.
            if !showing() {
                let full = crate::live_float::full_screen_in_front() && !front::ours();
                if was != Some(full) {
                    was = Some(full);
                    eprintln!("[desk] a program fills the screen: {full} (Windows says {}, its window covers the screen {})", crate::live_float::windows_says_full(), crate::live_float::covers_its_screen());
                }
                bridge.set_full_screen(full);
            }
            if front::wait_for_change(LOOK_EVERY) {
                std::thread::sleep(SETTLES);
            }
        }
    });
    if let Err(e) = started {
        eprintln!("[desk] full screen is not looked for: {e}");
    }
}

/// Where Mobius cannot tell, the keys stay as they are.
#[cfg(not(windows))]
pub fn watch(_app: &App, _bridge: std::sync::Arc<mobius_host::bridge::Bridge>) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_s_cards_are_whole_numbers_that_can_be_on_a_screen() {
        assert_eq!(cards_of(&json!([[10.4, 20, 300, 200, 18]])), Some(vec![[10, 20, 300, 200, 18]]));
        assert_eq!(cards_of(&json!([])), Some(vec![]));
        for bad in [json!("all"), json!([[1, 2, 3]]), json!([[0, 0, 0, 10, 1]]), json!([[0, 0, 1e9, 10, 1]]), json!([["a", 0, 1, 1, 1]])] {
            assert!(cards_of(&bad).is_none(), "{bad}");
        }
        assert!(cards_of(&json!(vec![[0, 0, 1, 1, 0]; MAX_CARDS + 1])).is_none());
    }
}
