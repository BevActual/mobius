//! Clicking and typing in a window that may lie behind the person's own, without their mouse or keyboard
//! (docs/design/computer-control.md): the messages a click and typed letters are made of go straight to the control.
//!
//! Only for pages that Chromium draws (Edge, Chrome, and programs made with it). Tried on Andrew's PC on 24 December
//! 2026: Edge takes both, with the person's window still in front. Paint and WPF ignore them and a WinForms button does
//! not count the click, so everywhere else Mobius goes on borrowing the mouse or keyboard. Nothing says whether a
//! message was acted on: what the step changed is read afterwards, as after any step.
use std::time::Duration;

use windows::Win32::Foundation::{HWND, LPARAM, POINT, WPARAM};
use windows::Win32::Graphics::Gdi::ScreenToClient;
use windows::Win32::UI::WindowsAndMessaging::{
    CWP_SKIPINVISIBLE, CWP_SKIPTRANSPARENT, ChildWindowFromPointEx, GetClassNameW, GetWindowThreadProcessId, PostMessageW, WM_CHAR, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MOUSEMOVE,
};

/// The window Chromium takes a page's input in.
const PAGE: &str = "Chrome_RenderWidgetHostHWND";
/// A window inside a window inside a window: never this deep.
const DEEPEST: usize = 30;
/// Longer than this and it is typed the usual way, where the person can stop it.
const MOST_LETTERS: usize = 1000;
const LEFT_IS_DOWN: usize = 1;

fn class_of(window: HWND) -> String {
    let mut name = [0u16; 64];
    // SAFETY: a plain query into a local.
    let length = usize::try_from(unsafe { GetClassNameW(window, &mut name) }).unwrap_or(0);
    String::from_utf16_lossy(&name[..length])
}

/// The page of `window` at a point of the screen, whatever lies over it there. None where that spot is no such page, or
/// is Mobius's own.
fn page_at(window: HWND, (x, y): (i32, i32)) -> Option<HWND> {
    let mut at = window;
    // SAFETY: plain queries on windows, which may be gone.
    unsafe {
        let mut owner = 0u32;
        GetWindowThreadProcessId(window, Some(&mut owner));
        if owner == 0 || owner == std::process::id() {
            return None;
        }
        for _ in 0..DEEPEST {
            let mut point = POINT { x, y };
            if !ScreenToClient(at, &mut point).as_bool() {
                return None;
            }
            let inside = ChildWindowFromPointEx(at, point, CWP_SKIPINVISIBLE | CWP_SKIPTRANSPARENT);
            if inside.0.is_null() || inside == at {
                break;
            }
            at = inside;
        }
    }
    (class_of(at) == PAGE).then_some(at)
}

fn post(to: HWND, message: u32, what: usize, place: isize) -> bool {
    // SAFETY: input messages, which carry no addresses; a window that is gone or belongs to a program running as
    // administrator refuses them.
    unsafe { PostMessageW(Some(to), message, WPARAM(what), LPARAM(place)) }.is_ok()
}

fn press(page: HWND, (x, y): (i32, i32)) -> bool {
    let mut point = POINT { x, y };
    // SAFETY: a plain query into a local.
    if !unsafe { ScreenToClient(page, &mut point) }.as_bool() {
        return false;
    }
    let place = place_of(point.x, point.y);
    let pause = || std::thread::sleep(Duration::from_millis(40));
    if !post(page, WM_MOUSEMOVE, 0, place) {
        return false;
    }
    pause();
    // Once the button is down it is let go of in any case.
    let down = post(page, WM_LBUTTONDOWN, LEFT_IS_DOWN, place);
    pause();
    let up = post(page, WM_LBUTTONUP, 0, place);
    // Time to act on it: what it changed, or brought forward, is looked at next.
    std::thread::sleep(Duration::from_millis(120));
    down && up
}

/// A spot in a window as its mouse messages say it: down in the upper half, across in the lower.
fn place_of(x: i32, y: i32) -> isize {
    ((y as u32 as usize & 0xFFFF) << 16 | (x as u32 as usize & 0xFFFF)) as isize
}

/// Clicks at a point of the screen, in the page of `window` there. False where this can't be done.
pub fn click(window: HWND, at: (i32, i32)) -> bool {
    page_at(window, at).is_some_and(|page| press(page, at))
}

/// Whether text can be sent letter by letter. A line break is a key, not a letter.
fn letters_only(text: &str) -> bool {
    !text.chars().any(char::is_control) && (1..=MOST_LETTERS).contains(&text.encode_utf16().count())
}

/// Clicks in the empty field at a point of the screen, in the page of `window` there, and types in it. False where this
/// can't be done, and then nothing was typed.
pub fn type_into(window: HWND, at: (i32, i32), text: &str) -> Result<bool, String> {
    if !letters_only(text) {
        return Ok(false);
    }
    let Some(page) = page_at(window, at) else { return Ok(false) };
    if !press(page, at) {
        return Ok(false);
    }
    for (typed, unit) in text.encode_utf16().enumerate() {
        if !post(page, WM_CHAR, usize::from(unit), 1) {
            return if typed == 0 { Ok(false) } else { Err("The window stopped taking what Mobius typed part way. Read the field before carrying on.".into()) };
        }
        std::thread::sleep(Duration::from_millis(3));
    }
    std::thread::sleep(Duration::from_millis(60));
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_spot_left_of_or_above_the_window_keeps_its_sign_in_sixteen_bits() {
        assert_eq!(place_of(3, 2), 0x0002_0003);
        assert_eq!(place_of(-1, 2), 0x0002_FFFF);
        assert_eq!(place_of(5, -2), 0xFFFE_0005);
    }

    #[test]
    fn only_plain_letters_are_sent_one_by_one() {
        assert!(letters_only("Hello, Zoë 👋"));
        assert!(!letters_only(""));
        assert!(!letters_only("two\nlines"));
        assert!(!letters_only("a\tb"));
        assert!(!letters_only(&"a".repeat(MOST_LETTERS + 1)));
    }
}
