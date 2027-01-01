//! Mobius acting in other programs on Windows (mobius_host::computer_use::computer, docs/design/computer-control.md, C2).
//!
//! - Finding a control walks UI Automation's control view as reading does, matching the name the model gave.
//! - A click uses the control's own action where it has one (Invoke, Toggle, Select, Expand), so it lands even if
//!   the window moves and the person's pointer stays put; otherwise, and for points, it is a mouse click sent with
//!   SendInput.
//! - Typing fills a field through its Value pattern, or sends the characters as keyboard input.
//! - The frame and pointer are one click-through, topmost window over the whole desktop, on its own thread.
//! - The person's own hands are heard through low-level mouse and keyboard hooks: Windows marks the input Mobius sends
//!   as injected, so only theirs counts. The hooks only pass news to a worker thread, so input never waits on Mobius.
//! - Mobius's own keys carry a mark (computer_keys.rs). The keyboard hook sees each before Windows gives it out, and
//!   drops it when the window it is for is not in front, so none lands in another program ([`send_keys`]).
//! - Mobius's own pointer: what UI Automation can do (press, menus, lists, values, scrolling) is done without the
//!   person's mouse or keyboard, and the overlay draws Mobius's pointer gliding to it. When a step needs the real
//!   mouse or keyboard (a point, a canvas, keys for a shortcut), Mobius borrows them, unless it is a click or plain
//!   typing in a web page, which takes both without them (computer_behind.rs): it says so on the Live bar, waits
//!   until the person's hands are still, acts, puts the pointer and the window in front back, and says they are the
//!   person's again ([`borrow`]). The person pauses Mobius by clicking or typing in the window it works in, or while it
//!   borrows; moving the mouse elsewhere does not. Esc twice stops it anywhere.
use crate::computer::MAX_DEPTH;
use crate::computer::win::{automation, cache_request, control_of, described, elsewhere, focus, hwnd, with_menus};
use mobius_host::computer_use::computer::{Action, Button, CHOICES, Control, Hand, Mark, PAGE, Person, Target, not_a_field, only_words, takes_keys, takes_text};
use crate::computer_keys::{Burst, landed, mark, ours, typed};
use mobius_host::computer_use::watching::by_hand;
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use serde_json::{Value, json};
use windows::Win32::Foundation::{COLORREF, HINSTANCE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    BeginPaint, CreatePen, CreateSolidBrush, DT_CALCRECT, DT_LEFT, DT_NOPREFIX, DT_SINGLELINE, DT_VCENTER, DeleteObject, DrawTextW, Ellipse, EndPaint, FillRect, GetStockObject, HDC, HGDIOBJ, IntersectClipRect, InvalidateRect,
    NULL_BRUSH, NULL_PEN, PAINTSTRUCT, PS_SOLID, Polygon, Rectangle, RestoreDC, RoundRect, SaveDC, SelectObject, SetBkMode, SetTextColor, TRANSPARENT,
};
use windows::Win32::UI::Accessibility::*;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MOUSE_EVENT_FLAGS, MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_HWHEEL,
    MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MOVE, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_VIRTUALDESK, MOUSEEVENTF_WHEEL, MOUSEINPUT, SendInput,
    VIRTUAL_KEY, VK_BACK, VK_CONTROL, VK_DELETE, VK_DOWN, VK_RMENU, GetAsyncKeyState, GetDoubleClickTime, VK_END, VK_ESCAPE, VK_F1, VK_HOME, VK_INSERT, VK_LEFT, VK_LWIN, VK_MENU, VK_NEXT, VK_PRIOR, VK_RETURN, VK_RIGHT, VK_SHIFT, VK_SPACE,
    VK_TAB, VK_UP, VkKeyScanW,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CS_HREDRAW, CS_VREDRAW, CallNextHookEx, CreateWindowExW, DefWindowProcW, DispatchMessageW, GA_ROOT, GetAncestor, GetCursorPos, GetForegroundWindow, GetMessageW, GetSystemMetrics, HHOOK, KBDLLHOOKSTRUCT,
    LLKHF_INJECTED, LLMHF_INJECTED, LWA_COLORKEY, MSG, MSLLHOOKSTRUCT, PostMessageW, RegisterClassW, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
    SW_HIDE, SW_SHOWNOACTIVATE, SWP_NOACTIVATE, SetForegroundWindow, SetLayeredWindowAttributes, SetTimer, KillTimer, WM_LBUTTONDOWN, WM_MBUTTONDOWN, WM_RBUTTONDOWN, WM_XBUTTONDOWN, SetWindowPos, SetWindowsHookExW, ShowWindow, TranslateMessage, WH_KEYBOARD_LL, WH_MOUSE_LL,
    WM_APP, WM_KEYDOWN, WM_PAINT, WM_SYSKEYDOWN, WM_TIMER, WNDCLASSW, WindowFromPoint, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
    HWND_TOPMOST,
};
use windows::core::{BSTR, w};

const CLOSED: &str = "That window has closed. Use computer.windows to see what is open now.";

/// Where the person's pointer is on the screen, and the window it is over: for "this" and "that". A menu the window has
/// open counts as that menu, which is no window a person switches to, so nothing is said of it.
pub fn pointer() -> Option<((i32, i32), u64)> {
    let mut at = POINT::default();
    // SAFETY: plain queries.
    let over = unsafe {
        GetCursorPos(&mut at).ok()?;
        GetAncestor(WindowFromPoint(at), GA_ROOT)
    };
    (!over.is_invalid()).then_some(((at.x, at.y), over.0 as usize as u64))
}

/// The element under a point, checked to be in the window named (or a menu it has open).
fn element_at(window: u64, x: i32, y: i32) -> Result<IUIAutomationElement, String> {
    let automation = automation()?;
    let failed = |_| "Windows could not read that window.".to_owned();
    let cache = cache_request(&automation).map_err(failed)?;
    // SAFETY: plain queries; the element is checked to be in the window named.
    unsafe {
        let point = POINT { x, y };
        let under = WindowFromPoint(point);
        if !with_menus(hwnd(window)).contains(&GetAncestor(under, GA_ROOT)) {
            return Err(format!("The point {x},{y} on the screen is covered by another window there, or is outside this one. For computer.click_at, measure x and y on this window's picture from computer.look; don't look for another window."));
        }
        automation.ElementFromPointBuildCache(point, &cache).map_err(failed)
    }
}

/// One control matching the target, with the element itself to act on.
fn element_of(window: u64, target: &Target) -> Result<(IUIAutomationElement, Control), String> {
    let automation = automation()?;
    let failed = |_| "Windows could not read that window.".to_owned();
    let cache = cache_request(&automation).map_err(failed)?;
    match target {
        Target::Point { x, y } => {
            let element = element_at(window, *x, *y)?;
            let control = control_of(&element, 0).ok_or_else(|| format!("Nothing can be clicked at {x},{y}."))?;
            Ok((element, control))
        }
        Target::Control { name, role: kind, index } => {
            let wanted = name.trim().to_lowercase();
            let kind = kind.as_deref().map(str::to_lowercase);
            // Every control whose name holds the words, ranked (computer_rank.rs): a button or list item before the
            // sentence that names it, the exact name before a longer one. The walk ends early once enough controls
            // a person acts on are found by the exact name.
            let mut found = Vec::new();
            let mut sure = 0usize;
            let pid = window_pid(window);
            // SAFETY: COM calls on objects owned here; the walk is bounded as reading is.
            unsafe {
                let walker = automation.ControlViewWalker().map_err(failed)?;
                let root = automation.ElementFromHandleBuildCache(hwnd(window), &cache).map_err(|_| CLOSED.to_owned())?;
                // The window first, then the menus and windows it has open (a context menu's items are found by name).
                let mut stack: Vec<(IUIAutomationElement, u16)> = with_menus(hwnd(window)).into_iter().skip(1).rev().filter_map(|menu| automation.ElementFromHandleBuildCache(menu, &cache).ok().map(|e| (e, 0))).collect();
                stack.push((root, 0));
                let mut seen = 0usize;
                while let Some((element, depth)) = stack.pop() {
                    seen += 1;
                    if seen > 3000 || sure >= *index || found.len() >= 200 {
                        break;
                    }
                    if let Some(control) = control_of(&element, depth)
                        && kind.as_deref().is_none_or(|k| control.role == k)
                        && let Some(rank) = crate::computer_rank::rank(&control.name, &control.role, &wanted)
                    {
                        if !rank.0 && !rank.1 {
                            sure += 1;
                        }
                        found.push((rank, element.clone(), control));
                    }
                    if depth >= MAX_DEPTH {
                        continue;
                    }
                    let mut children = Vec::new();
                    let mut child = walker.GetFirstChildElementBuildCache(&element, &cache).ok();
                    while let Some(c) = child {
                        child = walker.GetNextSiblingElementBuildCache(&c, &cache).ok();
                        if !elsewhere(&c, pid) {
                            children.push((c, depth + 1));
                        }
                    }
                    stack.extend(children.into_iter().rev());
                }
            }
            // Stable: controls ranked alike stay in the window's order.
            found.sort_by_key(|(rank, _, _)| *rank);
            found.into_iter().map(|(_, element, control)| (element, control)).nth(index - 1).ok_or_else(|| format!("There is no {} called \"{name}\" in that window{}. Read the window again to see its controls.", kind.as_deref().unwrap_or("control"), if *index > 1 { format!(" (number {index})") } else { String::new() }))
        }
    }
}

/// The field text for `target` goes into: the control itself, or the one it is the label of.
fn field_of(window: u64, target: &Target) -> Result<(IUIAutomationElement, Control), String> {
    let (element, control) = element_of(window, target)?;
    if !only_words(&control) {
        return Ok((element, control));
    }
    labelled(window, &element).ok_or_else(|| not_a_field(&control))
}

/// The one field of the window that says `label` is its label.
fn labelled(window: u64, label: &IUIAutomationElement) -> Option<(IUIAutomationElement, Control)> {
    use windows::Win32::System::Variant::VARIANT;
    let automation = automation().ok()?;
    let cache = cache_request(&automation).ok()?;
    let mut fields = Vec::new();
    // SAFETY: COM calls on objects owned here; Windows itself looks for the fields.
    unsafe {
        let mut kinds = Vec::new();
        for kind in [UIA_EditControlTypeId, UIA_ComboBoxControlTypeId, UIA_DocumentControlTypeId] {
            kinds.push(Some(automation.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(kind.0)).ok()?));
        }
        let any = automation.CreateOrConditionFromNativeArray(&kinds).ok()?;
        for part in with_menus(hwnd(window)) {
            let Ok(root) = automation.ElementFromHandle(part) else { continue };
            let Ok(found) = root.FindAllBuildCache(TreeScope_Subtree, &any, &cache) else { continue };
            for i in 0..found.Length().unwrap_or(0) {
                let Ok(field) = found.GetElement(i) else { continue };
                let its = field.CurrentLabeledBy().is_ok_and(|by| automation.CompareElements(&by, label).is_ok_and(|same| same.as_bool()));
                if its && let Some(control) = control_of(&field, 1) {
                    fields.push((field, control));
                }
            }
        }
    }
    if fields.len() == 1 { fields.pop() } else { None }
}

pub fn find_field(window: u64, target: &Target) -> Result<Control, String> {
    field_of(window, target).map(|(_, control)| control)
}

pub fn find(window: u64, target: &Target) -> Result<Control, String> {
    element_of(window, target).map(|(_, control)| control)
}

/// Bring the window forward and make sure it is: keys and clicks must not land in another program.
pub(crate) fn to_front(window: u64) -> Result<(), String> {
    focus(window)?;
    std::thread::sleep(Duration::from_millis(60));
    // SAFETY: a plain query.
    if unsafe { GetForegroundWindow() } != hwnd(window) {
        return Err("Windows kept another window in front, so Mobius did not act. The person can click the window, then ask again.".into());
    }
    Ok(())
}

fn send(inputs: &[INPUT]) -> Result<(), String> {
    // SAFETY: the inputs are fully formed and live for the call.
    let sent = unsafe { SendInput(inputs, std::mem::size_of::<INPUT>() as i32) };
    if sent as usize != inputs.len() {
        return Err("Windows did not take Mobius's input (a program running as administrator, or a locked screen, blocks it).".into());
    }
    Ok(())
}

fn mouse(flags: MOUSE_EVENT_FLAGS, dx: i32, dy: i32, data: i32) -> INPUT {
    INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: data as u32, dwFlags: flags, time: 0, dwExtraInfo: mark(0) } } }
}

fn key(vk: VIRTUAL_KEY, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 } } }
}

/// A move of the pointer to a point on the desktop, as SendInput takes it (0 to 65535 across all screens). Sent, not
/// set, so Windows marks it as Mobius's and the hooks do not take it for the person's.
fn move_to(x: i32, y: i32) -> INPUT {
    // SAFETY: plain queries.
    let (left, top, width, height) = unsafe { (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN), GetSystemMetrics(SM_CXVIRTUALSCREEN).max(2), GetSystemMetrics(SM_CYVIRTUALSCREEN).max(2)) };
    let nx = ((i64::from(x - left) * 65535) / i64::from(width - 1)) as i32;
    let ny = ((i64::from(y - top) * 65535) / i64::from(height - 1)) as i32;
    mouse(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK, nx, ny, 0)
}

fn center(c: &Control) -> (i32, i32) {
    (c.bounds.0 + c.bounds.2 / 2, c.bounds.1 + c.bounds.3 / 2)
}

fn click_at((x, y): (i32, i32), button: Button, double: bool) -> Result<(), String> {
    // The Live bar is above every program and holds the person's answers (Allow, Go now): a click of Mobius's own that
    // landed there would answer its own ask.
    if in_own_area(x, y) {
        return Err("That spot is under Mobius's own Live bar, which only the person presses. Act on the control by its name instead.".into());
    }
    let (down, up) = match button {
        Button::Left => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP),
        Button::Right => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP),
    };
    // Where the person's pointer was, to put it back after: left where Mobius clicked, it would be off the Live bar,
    // and their next small movement would count as taking over.
    let mut was = POINT::default();
    // SAFETY: plain query into a local.
    let had = unsafe { GetCursorPos(&mut was) }.is_ok();
    let mut inputs = vec![move_to(x, y), mouse(down, 0, 0, 0), mouse(up, 0, 0, 0)];
    if double {
        inputs.extend([mouse(down, 0, 0, 0), mouse(up, 0, 0, 0)]);
    }
    if had {
        inputs.push(move_to(was.x, was.y));
    }
    send(&inputs)
}

/// Whether a field is known to be empty. One that doesn't say what it holds counts as holding something.
fn holds_nothing(element: &IUIAutomationElement, control: &Control) -> bool {
    const A_FEW: i32 = 16;
    let blank = |text: &str| text.chars().all(|c| c.is_whitespace() || matches!(c, '\u{200b}' | '\u{feff}'));
    if let Some(value) = &control.value {
        return blank(value);
    }
    // SAFETY: COM calls on a live element.
    unsafe {
        element
            .GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId)
            .and_then(|text| text.DocumentRange()?.GetText(A_FEW))
            .is_ok_and(|text| blank(&text.to_string()))
    }
}

/// Press a control by its own action, where it has one. False when it has none (a mouse click is needed).
fn press(element: &IUIAutomationElement) -> bool {
    // SAFETY: COM calls on a live element.
    unsafe {
        if let Ok(p) = element.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId) {
            return p.Invoke().is_ok();
        }
        if let Ok(p) = element.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId) {
            return p.Toggle().is_ok();
        }
        if let Ok(p) = element.GetCurrentPatternAs::<IUIAutomationSelectionItemPattern>(UIA_SelectionItemPatternId) {
            return p.Select().is_ok();
        }
        if let Ok(p) = element.GetCurrentPatternAs::<IUIAutomationExpandCollapsePattern>(UIA_ExpandCollapsePatternId) {
            return p.Expand().is_ok();
        }
    }
    false
}

/// Type where the keyboard is, once what has it takes text. Asked here, with the window in front, as one behind can't
/// be asked. A field given the keyboard a moment ago may not have it yet, so a no is asked again for a short while.
fn type_at_keyboard(text: &str) -> Result<(), String> {
    let started = Instant::now();
    let mut field = None;
    while let Some(on) = has_keyboard() {
        match takes_text(&on, text) {
            Ok(()) => {
                field = Some(on);
                break;
            }
            Err(e) if started.elapsed() >= Duration::from_millis(300) => return Err(e),
            Err(_) => std::thread::sleep(Duration::from_millis(30)),
        }
    }
    type_text(text)?;
    field.map_or(Ok(()), |field| shown_in(&field, text))
}

/// How long a field that doesn't show all the text yet may go without changing.
const STUCK: Duration = Duration::from_millis(700);

/// Waits until the field shows what was typed in it, and says so when only the first part came. A program can answer
/// (`taken_in`) while it still has keys to take: a form that waited 100 ms at each took 14 of 47 letters on the PC, and
/// the step said 47. Only a field that gives its text; one that moved or closed meanwhile is left alone.
fn shown_in(field: &Control, text: &str) -> Result<(), String> {
    let Some(before) = field.value.as_deref().filter(|_| matches!(field.role.as_str(), "edit" | "combo box")) else { return Ok(()) };
    let all = text.chars().count();
    let (started, mut changed) = (Instant::now(), Instant::now());
    let mut last = before.to_owned();
    loop {
        let Some(now) = has_keyboard().filter(|c| c.role == field.role && c.name == field.name).and_then(|c| c.value) else { return Ok(()) };
        let shows = landed(text, before, &now);
        if shows == Some(all) || let_go() {
            return Ok(());
        }
        if now != last {
            (last, changed) = (now, Instant::now());
        }
        if changed.elapsed() >= STUCK || started.elapsed() >= TAKES {
            return shows.map_or(Ok(()), |n| Err(format!("The field shows the first {n} of the {all} characters as Mobius typed them. The rest is missing or reads differently: read the field before carrying on.")));
        }
        std::thread::sleep(Duration::from_millis(30));
    }
}

/// The control that has the keyboard, whichever program's it is.
fn has_keyboard() -> Option<Control> {
    let automation = automation().ok()?;
    let cache = cache_request(&automation).ok()?;
    // SAFETY: COM calls on objects owned here.
    unsafe {
        let element = automation.GetFocusedElementBuildCache(&cache).ok()?;
        let mut control = described(&element, 1);
        control.focused = true;
        // Windows gives a list of choices a value as it does a box to type in; only the latter has text to edit.
        if control.role == "combo box" {
            let text = element.GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId).is_ok();
            let fixed = element.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId).and_then(|v| v.CurrentIsReadOnly()).is_ok_and(|r| r.as_bool());
            if !text || fixed {
                control.role = CHOICES.into();
            }
        }
        // A web page itself is a document that says it can't be changed; one that can be written in doesn't.
        if control.role == "document" && element.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId).and_then(|v| v.CurrentIsReadOnly()).is_ok_and(|r| r.as_bool()) {
            control.role = PAGE.into();
        }
        Some(control)
    }
}

/// The control keys go to, while the window is in front.
pub fn keyboard(window: u64) -> Option<Control> {
    // SAFETY: a plain query.
    if unsafe { GetForegroundWindow() } != hwnd(window) {
        return None;
    }
    has_keyboard()
}

fn type_text(text: &str) -> Result<(), String> {
    let mut inputs = Vec::new();
    for unit in text.encode_utf16() {
        // A line break is Enter, as a person types it.
        if unit == u16::from(b'\n') {
            inputs.extend([key(VK_RETURN, 0, KEYBD_EVENT_FLAGS(0)), key(VK_RETURN, 0, KEYEVENTF_KEYUP)]);
        } else if unit != u16::from(b'\r') {
            inputs.extend([key(VIRTUAL_KEY(0), unit, KEYEVENTF_UNICODE), key(VIRTUAL_KEY(0), unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)]);
        }
    }
    send_keys(inputs).map_err(|cut| match cut {
        Cut::Refused(why) => why,
        Cut::After(presses) => format!(
            "{}, so Mobius stopped typing after {} of {} characters. Read the field to see what is there before carrying on.",
            why_cut(),
            typed(text, presses),
            text.chars().count()
        ),
    })
}

/// Why keys stopped part way.
fn why_cut() -> &'static str {
    if let_go() { "The person started using the mouse or keyboard" } else { "Another window came to the front" }
}

/// The keys being sent, counted as the hook sees them pass.
static BURST: Mutex<Burst> = Mutex::new(Burst::new());
/// Whether the keyboard hook hears Mobius's keys. Without it they are sent a few at a time, the front looked at between.
static KEYS_HEARD: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// The window Mobius's keys are for, and the one the person had in front.
static KEYS_FOR: Mutex<Option<(u64, isize)>> = Mutex::new(None);
/// How long the hook may take to hear the next key before it is taken to be gone.
const HEARS: Duration = Duration::from_millis(500);

/// How sending keys ended early.
enum Cut {
    /// Windows took none, or not all of them.
    Refused(String),
    /// Only this many presses reached the window.
    After(usize),
}

/// Whether Mobius's keys would land where they are meant to now: in the window, or in what its program opened from it (a
/// menu, a dialog), and the person hasn't taken their keyboard back.
fn keys_may_go() -> bool {
    if let_go() {
        return false;
    }
    let Some((window, theirs)) = *lock(&KEYS_FOR) else { return true };
    // SAFETY: a plain query.
    let front = unsafe { GetForegroundWindow() };
    front == hwnd(window) || (!front.0.is_null() && front.0 as isize != theirs && window_pid(front.0 as usize as u64) == window_pid(window))
}

/// Sends key presses and waits until the hook has let each pass, so that none is still on its way when the front is
/// given back. Stops at the first that would land in another window; the hook drops that one and all after it.
fn send_keys(mut inputs: Vec<INPUT>) -> Result<(), Cut> {
    use std::sync::atomic::Ordering::SeqCst;
    let marked = mark(lock(&BURST).begin());
    for input in &mut inputs {
        input.Anonymous.ki.dwExtraInfo = marked;
    }
    let mut sent = 0;
    for chunk in inputs.chunks(40) {
        let passed = |heard: bool| if heard { lock(&BURST).passed } else { sent / 2 };
        if !keys_may_go() {
            return Err(Cut::After(passed(KEYS_HEARD.load(SeqCst))));
        }
        if let Err(why) = send(chunk) {
            // What was pressed before Windows refused the rest is let go of.
            let ups: Vec<INPUT> = chunk
                .iter()
                .filter(|i| {
                    // SAFETY: every input here is a key.
                    unsafe { i.Anonymous.ki.dwFlags }.contains(KEYEVENTF_KEYUP)
                })
                .copied()
                .collect();
            let _ = send(&ups);
            return Err(Cut::Refused(why));
        }
        sent += chunk.len();
        let (mut seen, mut last) = (0, Instant::now());
        while KEYS_HEARD.load(SeqCst) {
            let now = lock(&BURST).seen;
            if now >= sent {
                break;
            }
            if now > seen {
                (seen, last) = (now, Instant::now());
            } else if last.elapsed() >= HEARS {
                // Windows took the hook out, or another program's hook keeps the keys to itself.
                KEYS_HEARD.store(false, SeqCst);
            }
            std::thread::sleep(Duration::from_millis(2));
        }
        if !KEYS_HEARD.load(SeqCst) {
            std::thread::sleep(Duration::from_millis(50));
        }
        let burst = lock(&BURST);
        if burst.stopped {
            return Err(Cut::After(burst.passed));
        }
    }
    Ok(())
}

/// How long a window must answer at once, time after time, to have taken all its keys.
const QUIET: Duration = Duration::from_millis(150);
/// An answer slower than this had to wait for the program to finish something.
const AT_ONCE: Duration = Duration::from_millis(4);
/// The longest the front is held for a program that is slow with its keys.
const TAKES: Duration = Duration::from_secs(15);

/// Waits until the window has fetched the keys it was sent, before another comes to the front: one it hasn't fetched
/// when it loses the keyboard goes to nothing (2 of 19 letters landed on the PC). An empty message is answered between
/// two keys, so while there are keys left a slow program's answers are late, and once there are none they come at once.
fn taken_in(window: u64) -> Result<(), String> {
    use windows::Win32::UI::WindowsAndMessaging::{GUITHREADINFO, GetGUIThreadInfo, IsWindow, SMTO_ABORTIFHUNG, SendMessageTimeoutW, WM_NULL};
    let mut info = GUITHREADINFO { cbSize: std::mem::size_of::<GUITHREADINFO>() as u32, ..Default::default() };
    // The control that has the keyboard: it can be on a thread of its own.
    // SAFETY: a plain query into a local.
    let asked = unsafe { GetGUIThreadInfo(0, &mut info) }.is_ok() && !info.hwndFocus.is_invalid();
    let to = if asked { info.hwndFocus } else { hwnd(window) };
    let started = Instant::now();
    let mut quiet = Instant::now();
    // Not once the person types: their window goes back at once.
    while quiet.elapsed() < QUIET && !let_go() {
        if started.elapsed() >= TAKES {
            return Err("The program is slow and may not have taken everything Mobius typed. Read the field before carrying on.".into());
        }
        let ask = Instant::now();
        // SAFETY: an empty message, with a limit on the wait for its answer.
        let answered = unsafe { SendMessageTimeoutW(to, WM_NULL, WPARAM(0), LPARAM(0), SMTO_ABORTIFHUNG, 1000, None) }.0 != 0;
        // A window the keys closed (Enter in a dialog) has nothing left to take.
        // SAFETY: a plain query.
        if !answered && !unsafe { IsWindow(Some(to)) }.as_bool() {
            return Ok(());
        }
        // One Windows takes to be hung is given up on at once, which is no answer.
        if !answered || ask.elapsed() > AT_ONCE {
            quiet = Instant::now();
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    Ok(())
}

/// The keys to come are for Insert (float_here.rs): the person asked for them, so their own hands don't stop them, and
/// they go to this window or nowhere.
fn for_insert(window: u64) {
    LET_GO.store(false, std::sync::atomic::Ordering::SeqCst);
    *lock(&KEYS_FOR) = Some((window, 0));
}

/// Types these words where the keyboard is in `window`, which is in front.
pub(crate) fn write(window: u64, text: &str) -> Result<(), String> {
    for_insert(window);
    type_text(text)
}

/// Ctrl+V where the keyboard is in `window`, which is in front.
pub(crate) fn paste(window: u64) -> Result<(), String> {
    for_insert(window);
    press_keys(&["ctrl".into(), "v".into()])
}

fn virtual_key(name: &str) -> Option<VIRTUAL_KEY> {
    Some(match name {
        "ctrl" => VK_CONTROL,
        "shift" => VK_SHIFT,
        "alt" => VK_MENU,
        "win" => VK_LWIN,
        "enter" => VK_RETURN,
        "tab" => VK_TAB,
        "esc" | "escape" => VK_ESCAPE,
        "space" => VK_SPACE,
        "backspace" => VK_BACK,
        "delete" => VK_DELETE,
        "home" => VK_HOME,
        "end" => VK_END,
        "pageup" => VK_PRIOR,
        "pagedown" => VK_NEXT,
        "up" => VK_UP,
        "down" => VK_DOWN,
        "left" => VK_LEFT,
        "right" => VK_RIGHT,
        "insert" => VK_INSERT,
        f if f.len() >= 2 && f.starts_with('f') => {
            let n: u16 = f[1..].parse().ok().filter(|n| (1..=12).contains(n))?;
            VIRTUAL_KEY(VK_F1.0 + n - 1)
        }
        one => {
            let c = one.chars().next().filter(|_| one.chars().count() == 1)?;
            // SAFETY: a plain lookup of the key for a character on the current layout.
            let scan = unsafe { VkKeyScanW(c as u16) };
            if scan == -1 {
                return None;
            }
            VIRTUAL_KEY((scan as u16) & 0xff)
        }
    })
}

fn press_keys(keys: &[String]) -> Result<(), String> {
    let vks: Vec<VIRTUAL_KEY> = keys.iter().map(|k| virtual_key(k).ok_or_else(|| format!("\"{k}\" is not a key on this keyboard."))).collect::<Result<_, _>>()?;
    let mut inputs: Vec<INPUT> = vks.iter().map(|vk| key(*vk, 0, KEYBD_EVENT_FLAGS(0))).collect();
    inputs.extend(vks.iter().rev().map(|vk| key(*vk, 0, KEYEVENTF_KEYUP)));
    send_keys(inputs).map_err(|cut| match cut {
        Cut::Refused(why) => why,
        Cut::After(_) => format!("{}, so {} was not pressed.", why_cut(), keys.join("+")),
    })
}

pub fn act(window: u64, action: &Action) -> Result<(), String> {
    hooks();
    listen(window);
    // The window the person had in front, given back after a borrowed step. Acting by UI Automation needs no front:
    // only a step that borrows the mouse or keyboard (or opens a menu) brings the window forward, so the person's
    // typing never lands in it by surprise. A menu still open from the last step keeps their window to give back.
    let theirs = waiting_to_give_back(window).unwrap_or_else(|| {
        // SAFETY: a plain query.
        unsafe { GetForegroundWindow() }
    });
    *TARGET.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(window);
    match action {
        Action::Click { target, button, double } => {
            let (element, control) = element_of(window, target)?;
            if matches!(target, Target::Control { .. }) {
                let pid = window_pid(window);
                let before = shown_windows(pid);
                let by_itself = match (button, double) {
                    // Only a control that can open a menu or drop-down waits for one; a plain button gives the front back at once.
                    (Button::Left, false) => press(&element) && kept_their_front(theirs, window, &before, if may_open_menu(&element) { MENU_WAIT } else { Duration::ZERO }),
                    // A right click is the control's context menu, which needs its window in front to stay open; it
                    // stays until the menu closes. A double click on an item opens it, as Invoke does.
                    (Button::Right, false) => {
                        to_front(window)?;
                        let shown = context_menu(&element);
                        if shown {
                            give_back(theirs, window, &before, MENU_WAIT);
                        }
                        shown
                    }
                    (Button::Left, true) => invoke(&element) && kept_their_front(theirs, window, &before, if may_open_menu(&element) { MENU_WAIT } else { Duration::ZERO }),
                    _ => false,
                };
                if by_itself {
                    glide_to(center(&control));
                    return Ok(());
                }
            }
            let at = match target {
                Target::Point { x, y } => (*x, *y),
                Target::Control { .. } => center(&control),
            };
            // A web page takes the click where it is, also behind the person's window.
            if matches!((button, double), (Button::Left, false)) {
                let before = shown_windows(window_pid(window));
                if crate::computer_behind::click(hwnd(window), at) {
                    kept_their_front(theirs, window, &before, MENU_WAIT);
                    glide_to(at);
                    return Ok(());
                }
            }
            show_at(at);
            borrow(Needs::Mouse, theirs, window, MENU_WAIT, || click_at(at, *button, *double))
        }
        Action::Type { target, text } => {
            if let Some(target) = target {
                let (element, control) = field_of(window, target)?;
                if control.password {
                    return Err("That is a password field. Mobius never types passwords.".into());
                }
                let before = shown_windows(window_pid(window));
                // SAFETY: COM calls on a live element; a field that takes a value is filled, else it gets the keyboard.
                unsafe {
                    if let Ok(value) = element.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId)
                        && !value.CurrentIsReadOnly().is_ok_and(|r| r.as_bool())
                        && value.SetValue(&BSTR::from(text.as_str())).is_ok()
                    {
                        kept_their_front(theirs, window, &before, Duration::ZERO);
                        glide_to(center(&control));
                        return Ok(());
                    }
                    // An empty field in a web page takes the letters where it is, also behind the person's window. One
                    // that holds text is typed in where its cursor is, which a click would move.
                    if holds_nothing(&element, &control)
                        && crate::computer_behind::type_into(hwnd(window), center(&control), text)?
                    {
                        kept_their_front(theirs, window, &before, Duration::ZERO);
                        glide_to(center(&control));
                        return Ok(());
                    }
                    if element.SetFocus().is_err() {
                        // The click itself would press a button.
                        takes_text(&control, text)?;
                        let at = center(&control);
                        show_at(at);
                        return borrow(Needs::Both, theirs, window, MENU_WAIT, || {
                            click_at(at, Button::Left, false)?;
                            type_at_keyboard(text)
                        });
                    }
                }
            }
            borrow(Needs::Keys, theirs, window, Duration::ZERO, || type_at_keyboard(text))
        }
        // Keys can open a menu (Alt, F10, Shift+F10): it is waited for as after a click.
        Action::Keys { keys, asked } => borrow(Needs::Keys, theirs, window, MENU_WAIT, || {
            if !asked && let Some(on) = has_keyboard() {
                takes_keys(&on, keys)?;
            }
            press_keys(keys)
        }),
        Action::Scroll { target, lines, sideways } => {
            // A point scrolls what is under it by itself too, as a named control does (the list it is in, found by
            // walking up): on the PC a point over a list item that isn't a control of its own was refused, and the
            // wheel there went 100 px a line against 40 by name.
            let (element, at) = match target {
                Target::Control { .. } => {
                    let (element, control) = element_of(window, target)?;
                    (Some(element), center(&control))
                }
                Target::Point { x, y } => (element_at(window, *x, *y).ok(), (*x, *y)),
            };
            if let Some(element) = &element {
                let before = shown_windows(window_pid(window));
                if scroll_by_itself(element, *lines, *sideways) {
                    kept_their_front(theirs, window, &before, Duration::ZERO);
                    glide_to(at);
                    return Ok(());
                }
            }
            // The wheel turns up for positive amounts; a positive `lines` scrolls down, or right sideways.
            let (flag, amount) = if *sideways { (MOUSEEVENTF_HWHEEL, lines * 120) } else { (MOUSEEVENTF_WHEEL, -lines * 120) };
            show_at(at);
            // One notch at a time, a moment apart: a browser glides each notch and one huge turn is cut short. A notch
            // goes about 2.5 times as far as a line scrolled by the control itself (100 px against 40 on the PC), so
            // `lines` means about the same distance either way.
            let notches = crate::computer_scroll::notches(*lines);
            let notch = amount.signum() * 120;
            borrow(Needs::Mouse, theirs, window, Duration::ZERO, || {
                send(&[move_to(at.0, at.1)])?;
                for _ in 0..notches {
                    send(&[mouse(flag, 0, 0, notch)])?;
                    std::thread::sleep(Duration::from_millis(16));
                }
                Ok(())
            })
        }
    }
}

/// A control's context menu, by its own action (UI Automation's ShowContextMenu). False where it has none.
///
/// Many controls answer ShowContextMenu with success and show nothing (a WinForms list, a plain Win32 edit, as seen on
/// the PC), so it counts only when a new visible window of the control's program (the menu) comes up within
/// `MENU_WAIT`; otherwise the caller right-clicks with the borrowed mouse.
fn context_menu(element: &IUIAutomationElement) -> bool {
    use windows::core::Interface as _;
    // SAFETY: COM calls on a live element; the window lists are plain queries.
    unsafe {
        let Ok(element) = element.cast::<IUIAutomationElement3>() else { return false };
        let Ok(pid) = element.CurrentProcessId() else { return false };
        let pid = pid as u32;
        let before = shown_windows(pid);
        if element.ShowContextMenu().is_err() {
            return false;
        }
        let until = Instant::now() + MENU_WAIT;
        loop {
            if shown_windows(pid).iter().any(|w| !before.contains(w)) {
                return true;
            }
            if Instant::now() >= until {
                return false;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
    }
}

/// How long a context menu has to come up after ShowContextMenu before it counts as not shown.
const MENU_WAIT: Duration = Duration::from_millis(350);

/// The window the person had in front, waiting to be given back once the menu Mobius opened in `.1` closes; the
/// number tells a newer wait from an older one.
static GIVE_BACK: Mutex<Option<(isize, u64, u64)>> = Mutex::new(None);
/// How long a menu may stay open before the person's window is given back anyway.
const MENU_HELD: Duration = Duration::from_secs(60);

/// The program that owns a window.
pub(crate) fn window_pid(window: u64) -> u32 {
    use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
    let mut pid = 0u32;
    // SAFETY: a plain query on a window handle.
    unsafe { GetWindowThreadProcessId(hwnd(window), Some(&mut pid)) };
    pid
}

/// After a step done by UI Automation alone: some programs bring their window forward when a control is pressed or
/// filled (seen on the PC for press, type and scroll by name). The person did not ask for that and their typing
/// could land there, so their window goes back in front at once (after any menu the step opened, as `give_back`).
/// Always true, so it chains after the step that worked.
fn kept_their_front(theirs: HWND, window: u64, before: &[isize], wait: Duration) -> bool {
    // SAFETY: a plain query.
    let front = unsafe { GetForegroundWindow() };
    if front != theirs && !theirs.0.is_null() && theirs != hwnd(window) {
        let mut owner = 0u32;
        // SAFETY: a plain query on a window handle.
        unsafe { windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId(front, Some(&mut owner)) };
        // Only when it is the program Mobius acted in that came forward, not something the person opened meanwhile.
        if owner == window_pid(window) {
            give_back(theirs, window, before, wait);
        }
    }
    true
}

/// The person's window still to be given back after a menu in `window`, if there is one.
fn waiting_to_give_back(window: u64) -> Option<HWND> {
    lock(&GIVE_BACK).filter(|(_, w, _)| *w == window).map(|(theirs, _, _)| HWND(theirs as *mut core::ffi::c_void))
}

/// Puts the person's window back in front after a step in `window`. When the step left a menu or drop-down open
/// (a window of the program that was not there `before`), giving the front back would close it before the next step
/// can pick from it, so the front goes back once that menu closes (or after `MENU_HELD`), unless the person moved on.
fn give_back(theirs: HWND, window: u64, before: &[isize], wait: Duration) {
    if theirs.0.is_null() || theirs == hwnd(window) {
        *lock(&GIVE_BACK) = None;
        return;
    }
    let pid = window_pid(window);
    // A menu can come up a little after the click that opens it (a Win32 edit's took longer than the click): look
    // for one for up to `wait` before giving the front back.
    let until = Instant::now() + wait;
    let opened: Vec<isize> = loop {
        let opened: Vec<isize> = shown_windows(pid).into_iter().filter(|w| !before.contains(w)).collect();
        if !opened.is_empty() || Instant::now() >= until {
            break opened;
        }
        std::thread::sleep(Duration::from_millis(25));
    };
    if opened.is_empty() {
        *lock(&GIVE_BACK) = None;
        // SAFETY: a plain request about a window handle; a closed one is refused.
        let _ = unsafe { SetForegroundWindow(theirs) };
        return;
    }
    static TURN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let turn = TURN.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
    let theirs = theirs.0 as isize;
    *lock(&GIVE_BACK) = Some((theirs, window, turn));
    std::thread::spawn(move || {
        let until = Instant::now() + MENU_HELD;
        loop {
            std::thread::sleep(Duration::from_millis(100));
            // A newer step took over the wait (or gave the window back itself).
            if !matches!(*lock(&GIVE_BACK), Some((_, _, t)) if t == turn) {
                return;
            }
            let open = shown_windows(pid).iter().any(|w| opened.contains(w));
            if !open || Instant::now() >= until {
                *lock(&GIVE_BACK) = None;
                // Only while the program Mobius works in is still in front: if the person went elsewhere, it stays so.
                // SAFETY: plain queries and a plain request about window handles.
                unsafe {
                    let front = GetForegroundWindow();
                    let mut owner = 0u32;
                    windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId(front, Some(&mut owner));
                    if owner == pid {
                        let _ = SetForegroundWindow(HWND(theirs as *mut core::ffi::c_void));
                    }
                }
                return;
            }
        }
    });
}

/// The visible top-level windows of program `pid` (a context menu is one: `#32768`, or a WinForms drop-down).
fn shown_windows(pid: u32) -> Vec<isize> {
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId, IsWindowVisible};
    use windows::core::BOOL;
    struct Find {
        pid: u32,
        found: Vec<isize>,
    }
    unsafe extern "system" fn each(handle: HWND, find: LPARAM) -> BOOL {
        // SAFETY: `find` is the address of the Find below, alive for the whole of EnumWindows.
        let find = unsafe { &mut *(find.0 as *mut Find) };
        let mut owner = 0u32;
        // SAFETY: plain queries on a window handle EnumWindows passed.
        unsafe {
            GetWindowThreadProcessId(handle, Some(&mut owner));
            if owner == find.pid && IsWindowVisible(handle).as_bool() {
                find.found.push(handle.0 as isize);
            }
        }
        BOOL(1)
    }
    let mut find = Find { pid, found: Vec::new() };
    // SAFETY: the callback only reads handles and writes into `find`, which outlives the call.
    unsafe {
        let _ = EnumWindows(Some(each), LPARAM(&mut find as *mut Find as isize));
    }
    find.found
}

/// A control's own Invoke (an item opened, as a double click opens it). False where it has none.
/// Whether pressing the control can open a menu or drop-down: one that expands, or a menu item, combo box or split
/// button. Only these wait for a menu before the person's window goes back in front.
fn may_open_menu(element: &IUIAutomationElement) -> bool {
    // SAFETY: COM calls on a live element.
    unsafe {
        if element.GetCurrentPatternAs::<IUIAutomationExpandCollapsePattern>(UIA_ExpandCollapsePatternId).is_ok() {
            return true;
        }
        element.CurrentControlType().is_ok_and(|t| t == UIA_MenuItemControlTypeId || t == UIA_ComboBoxControlTypeId || t == UIA_SplitButtonControlTypeId || t == UIA_MenuBarControlTypeId)
    }
}

fn invoke(element: &IUIAutomationElement) -> bool {
    // SAFETY: COM calls on a live element.
    unsafe { element.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId).is_ok_and(|p| p.Invoke().is_ok()) }
}

/// Whether the place `percent` reads moves away from `before` within a moment (a smooth scroll's glide starts at once,
/// but a busy page can take a while). False where it can't be read.
fn moved_from(before: f64, percent: &dyn Fn() -> f64) -> bool {
    if before < 0.0 {
        std::thread::sleep(Duration::from_millis(30));
        return true;
    }
    // Edge answers a later step in 445 to 482 ms (PC, 20 December): up to 0.7 s.
    for _ in 0..58 {
        std::thread::sleep(Duration::from_millis(12));
        if (percent() - before).abs() > f64::EPSILON {
            // Let the glide go on a little, so the next step starts from where this one takes it.
            std::thread::sleep(Duration::from_millis(25));
            return true;
        }
    }
    false
}

/// Scroll a control, or the nearest thing around it that scrolls, by its own Scroll pattern: a line at a time, down or
/// right for positive `lines`. False where nothing around it scrolls that way.
fn scroll_by_itself(element: &IUIAutomationElement, lines: i32, sideways: bool) -> bool {
    let Ok(automation) = automation() else { return false };
    // SAFETY: COM calls on live elements; the walk up is bounded.
    unsafe {
        let Ok(walker) = automation.ControlViewWalker() else { return false };
        let mut at = Some(element.clone());
        for _ in 0..8 {
            let Some(here) = at else { return false };
            if let Ok(scroll) = here.GetCurrentPatternAs::<IUIAutomationScrollPattern>(UIA_ScrollPatternId) {
                let can = if sideways { scroll.CurrentHorizontallyScrollable() } else { scroll.CurrentVerticallyScrollable() };
                if can.is_ok_and(|c| c.as_bool()) {
                    let step = if lines >= 0 { ScrollAmount_SmallIncrement } else { ScrollAmount_SmallDecrement };
                    let percent = || if sideways { scroll.CurrentHorizontalScrollPercent() } else { scroll.CurrentVerticalScrollPercent() }.unwrap_or(-1.0);
                    let steps = lines.unsigned_abs().clamp(1, 50);
                    let one = || if sideways { scroll.Scroll(step, ScrollAmount_NoAmount) } else { scroll.Scroll(ScrollAmount_NoAmount, step) };
                    // A browser scrolls smoothly, and a step sent while the one before still glides replaces it; in
                    // Edge each step after the first also took about half a second to answer (PC, 20 December), so
                    // stepping 50 lines would take half a minute. One step is taken and left to settle, and the rest
                    // of the way is gone in one jump: that step's distance times the lines asked for.
                    let before = percent();
                    if one().is_err() {
                        return false;
                    }
                    let mut reads = Vec::new();
                    for _ in 0..60 {
                        std::thread::sleep(Duration::from_millis(15));
                        reads.push(percent());
                        if reads.last().is_some_and(|p| (p - before).abs() > 1e-6) && crate::computer_scroll::settled(&reads, 4).is_some() {
                            break;
                        }
                    }
                    let first = reads.last().copied().unwrap_or(before);
                    let at_end = if lines >= 0 { before >= 100.0 - 1e-6 } else { (0.0..=1e-6).contains(&before) };
                    if before >= 0.0 && (first - before).abs() <= 1e-6 && !at_end {
                        // The pattern took the step and nothing moved: the wheel is tried instead.
                        return false;
                    }
                    if steps == 1 {
                        return true;
                    }
                    if let Some(goal) = crate::computer_scroll::target(before, first, steps) {
                        const NO_SCROLL: f64 = -1.0;
                        let jumped = if sideways { scroll.SetScrollPercent(goal, NO_SCROLL) } else { scroll.SetScrollPercent(NO_SCROLL, goal) };
                        if jumped.is_ok() {
                            return true;
                        }
                    }
                    // No jump: the rest a step at a time, each waiting for the place to change; one that changes
                    // nothing is the end.
                    for _ in 1..steps {
                        let was = percent();
                        if one().is_err() || !moved_from(was, &percent) {
                            break;
                        }
                    }
                    return true;
                }
            }
            at = walker.GetParentElement(&here).ok();
        }
    }
    false
}

// Borrowing the person's mouse and keyboard.

/// What a step needs of the person's own hands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Needs {
    Mouse,
    Keys,
    Both,
}

impl Needs {
    fn mouse(self) -> bool {
        self != Needs::Keys
    }
    fn keys(self) -> bool {
        self != Needs::Mouse
    }
    fn words(self) -> &'static str {
        match self {
            Needs::Mouse => "the mouse",
            Needs::Keys => "the keyboard",
            Needs::Both => "the mouse and keyboard",
        }
    }
    fn covers(self, other: Needs) -> bool {
        self == Needs::Both || self == other
    }
}

/// Where a borrow stands: asked for, in use, or given back with leave to take again for a little while.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Borrowed {
    No,
    Asking { needs: Needs, since: Instant },
    Using(Needs),
    Lent { needs: Needs, until: Instant },
}

/// How Mobius's ask was answered on the Live bar.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Answer {
    NotNow,
    Skip,
}

static BORROW: Mutex<Borrowed> = Mutex::new(Borrowed::No);
static ANSWER: Mutex<Option<Answer>> = Mutex::new(None);
/// The person moved or typed while Mobius had their hands: it lets go at once.
static LET_GO: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// When the person last moved the mouse, and last pressed a key, themselves.
static LAST_MOUSE: Mutex<Option<Instant>> = Mutex::new(None);
static LAST_KEY: Mutex<Option<Instant>> = Mutex::new(None);
/// The window Mobius works in now: a click or typing there is the person taking over.
static TARGET: Mutex<Option<u64>> = Mutex::new(None);
/// What the Live bar is told (`mobius:borrow`), set by the shell.
static NOTICE: OnceLock<Arc<dyn Fn(Value) + Send + Sync>> = OnceLock::new();

/// How still the person's hands must be before Mobius takes them.
const STILL_MOUSE: Duration = Duration::from_millis(1000);
const STILL_KEYS: Duration = Duration::from_millis(1500);
/// How long one step waits for that before it gives the model something else to do.
const WAIT: Duration = Duration::from_secs(8);
/// After giving them back, Mobius may take them again without asking for this long, while the person stays still: a
/// group of steps asks once.
const LEND: Duration = Duration::from_secs(20);

fn lock<T>(m: &'static Mutex<T>) -> std::sync::MutexGuard<'static, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Where the Live bar hears of borrowing: `{ state: "asking" | "using" | "given" | "none", needs, text }`.
pub fn on_borrow(notice: Arc<dyn Fn(Value) + Send + Sync>) {
    let _ = NOTICE.set(notice);
}

fn notify(state: &str, needs: Option<Needs>, text: &str) {
    if let Some(notice) = NOTICE.get() {
        notice(json!({ "state": state, "needs": needs.map(|n| match n { Needs::Mouse => "mouse", Needs::Keys => "keys", Needs::Both => "both" }), "text": text }));
    }
}

/// The person's answer to the ask, from the Live bar's Not now and Skip this step.
pub fn answer(answer: Answer) {
    if matches!(*lock(&BORROW), Borrowed::Asking { .. }) {
        *lock(&ANSWER) = Some(answer);
    }
}

fn let_go() -> bool {
    LET_GO.load(std::sync::atomic::Ordering::SeqCst)
}

fn still(last: &'static Mutex<Option<Instant>>, enough: Duration) -> bool {
    lock(last).is_none_or(|at| at.elapsed() >= enough)
}

/// Whether the person's hands have been still long enough for `needs`.
fn hands_still(needs: Needs) -> bool {
    (!needs.mouse() || still(&LAST_MOUSE, STILL_MOUSE)) && (!needs.keys() || still(&LAST_KEY, STILL_KEYS))
}

/// Do `work` with the person's mouse and/or keyboard: ask on the Live bar, wait until their hands are still, act, then
/// put the pointer and the window they had in front back and say so. A group of steps close together asks once.
fn borrow(needs: Needs, theirs: HWND, window: u64, menu_wait: Duration, work: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
    let now = Instant::now();
    let lent = matches!(*lock(&BORROW), Borrowed::Lent { needs: had, until } if had.covers(needs) && now < until);
    if !lent {
        {
            let mut state = lock(&BORROW);
            // Asked already (a step that gave up waiting, tried again): the ask stands, and so does its time.
            if !matches!(*state, Borrowed::Asking { needs: asked, .. } if asked.covers(needs)) {
                *state = Borrowed::Asking { needs, since: now };
                *lock(&ANSWER) = None;
            }
        }
        notify("asking", Some(needs), &format!("I need {} for a moment", needs.words()));
        let waited = Instant::now();
        loop {
            if let Some(answer) = lock(&ANSWER).take() {
                *lock(&BORROW) = Borrowed::No;
                notify("none", None, "");
                return Err(match answer {
                    Answer::Skip => "The person chose to skip this step. Carry on without it, or say what is left for them to do.".into(),
                    Answer::NotNow => format!("The person said not now: they are using {}. Do the steps that need neither, then try this one again later, or find another way.", needs.words()),
                });
            }
            // The window comes forward for a click too, and what the person is typing elsewhere would land in it.
            // SAFETY: a plain query.
            let in_front = unsafe { GetForegroundWindow() } == hwnd(window);
            if hands_still(needs) && (in_front || still(&LAST_KEY, STILL_KEYS)) {
                break;
            }
            if waited.elapsed() >= WAIT {
                // The bar is on the screen only while Live is on.
                let asked = if lock(&OWN_AREA).is_some() { "the Live bar is asking them" } else { "tell them what you are waiting for" };
                return Err(format!("Waiting for the person to let go of {}: {asked}. Do the steps that need neither, then try this one again.", needs.words()));
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }
    *lock(&KEYS_FOR) = Some((window, theirs.0 as isize));
    // Their hands are still (or lent): the window comes forward only now, for the borrowed step.
    to_front(window)?;
    let before = shown_windows(window_pid(window));
    let mut was = POINT::default();
    // SAFETY: a plain query into a local.
    let had_pointer = unsafe { GetCursorPos(&mut was) }.is_ok();
    LET_GO.store(false, std::sync::atomic::Ordering::SeqCst);
    *lock(&BORROW) = Borrowed::Using(needs);
    notify("using", Some(needs), &format!("Using {}", needs.words()));
    let mut done = work();
    if needs.keys() && !theirs.0.is_null() && theirs != hwnd(window) {
        done = done.and(taken_in(window));
    }
    // Give back: the pointer where it was, and the window they had in front (unless it was the one Mobius works in, or
    // Mobius's own, which stay as they are).
    if needs.mouse() && had_pointer {
        let _ = send(&[move_to(was.x, was.y)]);
    }
    give_back(theirs, window, &before, menu_wait);
    let stopped = let_go();
    *lock(&BORROW) = if stopped { Borrowed::No } else { Borrowed::Lent { needs, until: Instant::now() + LEND } };
    notify("given", Some(needs), "It's yours again");
    done
}

/// The person used their own mouse (`mouse`) or keyboard while a borrow was asked for, in use or lent.
fn person_used(mouse: bool) {
    *lock(if mouse { &LAST_MOUSE } else { &LAST_KEY }) = Some(Instant::now());
    let mut state = lock(&BORROW);
    match *state {
        Borrowed::Using(needs) if (mouse && needs.mouse()) || (!mouse && needs.keys()) => LET_GO.store(true, std::sync::atomic::Ordering::SeqCst),
        // Using their hands again ends the leave: the next step asks.
        Borrowed::Lent { .. } => *state = Borrowed::No,
        _ => {}
    }
}

/// Whether Mobius has the keyboard now.
fn borrowing_keys() -> bool {
    matches!(*lock(&BORROW), Borrowed::Using(needs) if needs.keys())
}

/// Whether `point` is on the window Mobius works in.
fn on_target(point: POINT) -> bool {
    let Some(window) = *lock(&TARGET) else { return false };
    // SAFETY: plain queries.
    unsafe { GetAncestor(WindowFromPoint(point), GA_ROOT) == hwnd(window) }
}

/// Whether the window in front is the one Mobius works in.
fn target_in_front() -> bool {
    let Some(window) = *lock(&TARGET) else { return false };
    // SAFETY: a plain query.
    unsafe { GetForegroundWindow() == hwnd(window) }
}

// The frame and pointer.

/// What the overlay draws, and when it was last asked to: it hides by itself a short while after.
static SHOWN: Mutex<Option<(Mark, Instant)>> = Mutex::new(None);
/// The overlay window, made on first use on its own thread.
static OVERLAY: OnceLock<usize> = OnceLock::new();
const REDRAW: u32 = WM_APP + 7;
/// How long the frame stays after Mobius last acted.
const LINGER: Duration = Duration::from_secs(3);
/// Mobius's colour on the screen (a violet, as BGR), and the colour the overlay leaves see-through.
const MOBIUS: COLORREF = COLORREF(0x00F2_6C7C);
const SEE_THROUGH: COLORREF = COLORREF(0x00FF_00FF);
const LABEL_BACK: COLORREF = COLORREF(0x0020_1A1A);

fn shown() -> std::sync::MutexGuard<'static, Option<(Mark, Instant)>> {
    SHOWN.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

pub fn show(mark: Option<&Mark>) {
    *shown() = mark.map(|m| (m.clone(), Instant::now()));
    if mark.is_some() {
        overlay();
    }
    redraw();
}

/// Move Mobius's drawn pointer to where it is about to act, and wait for it to arrive: a step that borrows the
/// person's mouse or keyboard waits, so they see where Mobius is about to act before it does.
fn show_at(point: (i32, i32)) {
    glide_to(point);
    std::thread::sleep(GLIDE_TIME);
}

/// Start Mobius's drawn pointer gliding to where it acted, from where it was drawn last, without waiting for it: a
/// step done by UI Automation has already happened, so the glide plays while Mobius looks at what changed.
fn glide_to(point: (i32, i32)) {
    {
        let mut glide = lock(&GLIDE);
        let from = glide.map(|g| g.now()).or_else(|| shown().as_ref().and_then(|(m, _)| m.point)).unwrap_or(point);
        *glide = Some(Glide { from, to: point, started: Instant::now() });
    }
    if let Some((mark, at)) = shown().as_mut() {
        mark.point = Some(point);
        *at = Instant::now();
    }
    if let Some(window) = OVERLAY.get() {
        // SAFETY: a timer on the overlay window, which lives as long as the process; it is stopped when the glide ends.
        let _ = unsafe { SetTimer(Some(HWND(*window as *mut core::ffi::c_void)), GLIDE_TIMER, 15, None) };
    }
    redraw();
}

/// Mobius's drawn pointer on its way from one place to the next.
#[derive(Debug, Clone, Copy)]
struct Glide {
    from: (i32, i32),
    to: (i32, i32),
    started: Instant,
}

impl Glide {
    /// Where it is now: eased out, so it slows as it arrives.
    fn now(&self) -> (i32, i32) {
        let t = (self.started.elapsed().as_secs_f64() / GLIDE_TIME.as_secs_f64()).min(1.0);
        let eased = 1.0 - (1.0 - t).powi(3);
        let along = |a: i32, b: i32| a + ((f64::from(b - a)) * eased).round() as i32;
        (along(self.from.0, self.to.0), along(self.from.1, self.to.1))
    }
    fn arrived(&self) -> bool {
        self.started.elapsed() >= GLIDE_TIME
    }
}

static GLIDE: Mutex<Option<Glide>> = Mutex::new(None);
const GLIDE_TIME: Duration = Duration::from_millis(220);
const GLIDE_TIMER: usize = 2;

fn redraw() {
    if let Some(window) = OVERLAY.get() {
        // SAFETY: posting to the overlay window, which lives as long as the process.
        let _ = unsafe { PostMessageW(Some(HWND(*window as *mut core::ffi::c_void)), REDRAW, WPARAM(0), LPARAM(0)) };
    }
}

/// The overlay window: made once, on a thread of its own that runs its messages.
fn overlay() {
    if OVERLAY.get().is_some() {
        return;
    }
    let (made, wait) = channel::<usize>();
    let _ = std::thread::Builder::new().name("mobius-computer-overlay".into()).spawn(move || {
        // SAFETY: the window class and window are made and used on this thread only; the loop runs for the process.
        unsafe {
            let class = WNDCLASSW { style: CS_HREDRAW | CS_VREDRAW, lpfnWndProc: Some(overlay_proc), hInstance: HINSTANCE::default(), lpszClassName: w!("MobiusComputerOverlay"), ..Default::default() };
            RegisterClassW(&class);
            let (left, top, width, height) = (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN), GetSystemMetrics(SM_CXVIRTUALSCREEN), GetSystemMetrics(SM_CYVIRTUALSCREEN));
            let Ok(window) = CreateWindowExW(
                WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                w!("MobiusComputerOverlay"),
                w!("Mobius is using the computer"),
                WS_POPUP,
                left,
                top,
                width,
                height,
                None,
                None,
                None,
                None,
            ) else {
                return;
            };
            let _ = SetLayeredWindowAttributes(window, SEE_THROUGH, 0, LWA_COLORKEY);
            SetTimer(Some(window), 1, 250, None);
            let _ = made.send(window.0 as usize);
            let mut message = MSG::default();
            while GetMessageW(&mut message, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&message);
                DispatchMessageW(&message);
            }
        }
    });
    if let Ok(window) = wait.recv_timeout(Duration::from_secs(2)) {
        let _ = OVERLAY.set(window);
    }
}

/// The Live bar's colors, left to right (live.css, --live-colors), as red, green, blue.
const SPECTRUM: [(u8, u8, u8); 7] = [(38, 132, 255), (145, 92, 255), (226, 62, 196), (250, 92, 84), (248, 172, 60), (150, 212, 84), (46, 208, 196)];
/// How many strips the ring's color changes in.
const STRIPS: i32 = 28;

/// A color `along` (0 to 1) the spectrum.
fn spectrum(along: f32) -> COLORREF {
    let at = along.clamp(0.0, 1.0) * (SPECTRUM.len() - 1) as f32;
    let i = (at as usize).min(SPECTRUM.len() - 2);
    let t = at - i as f32;
    let mix = |a: u8, b: u8| (f32::from(a) + (f32::from(b) - f32::from(a)) * t).round() as u32;
    let (a, b) = (SPECTRUM[i], SPECTRUM[i + 1]);
    COLORREF(mix(a.0, b.0) | mix(a.1, b.1) << 8 | mix(a.2, b.2) << 16)
}

/// A rounded ring round what the person pointed at, with its name in the corner.
///
/// # Safety
/// `dc` must be a device context being painted. Every object made here is deleted before returning.
unsafe fn ring_meant(dc: HDC, (x, y, w, h): (i32, i32, i32, i32), name: &str, latest: bool) {
    let (l, t, r, b) = (x - 6, y - 6, x + w + 6, y + h + 6);
    let round = |color: COLORREF| {
        // SAFETY: as the function's own.
        unsafe {
            let pen = CreatePen(PS_SOLID, if latest { 4 } else { 2 }, color);
            let before = SelectObject(dc, HGDIOBJ(pen.0));
            let _ = RoundRect(dc, l, t, r, b, 28, 28);
            SelectObject(dc, before);
            let _ = DeleteObject(HGDIOBJ(pen.0));
        }
    };
    if !latest {
        round(COLORREF(0x008C_8C8C));
        return;
    }
    let (from, wide) = (l - 4, r - l + 8);
    for i in 0..STRIPS {
        // SAFETY: as the function's own; the clip is put back after each strip.
        unsafe {
            let saved = SaveDC(dc);
            IntersectClipRect(dc, from + wide * i / STRIPS, t - 4, from + wide * (i + 1) / STRIPS, b + 4);
            round(spectrum(i as f32 / (STRIPS - 1) as f32));
            let _ = RestoreDC(dc, saved);
        }
    }
    let mut text: Vec<u16> = name.encode_utf16().collect();
    if text.is_empty() {
        return;
    }
    // SAFETY: as the function's own.
    unsafe {
        let mut size = RECT::default();
        DrawTextW(dc, &mut text, &mut size, DT_CALCRECT | DT_SINGLELINE | DT_NOPREFIX);
        let (tall, long) = (size.bottom + 8, size.right + 20);
        // Above the ring, or under it at the top of the screen, so it never covers what it names.
        let top = if t - tall - 5 < 0 { b + 5 } else { t - tall - 5 };
        let mut place = RECT { left: l + 16, top, right: l + 16 + long, bottom: top + tall };
        let back = CreateSolidBrush(LABEL_BACK);
        let before = SelectObject(dc, HGDIOBJ(back.0));
        let before_pen = SelectObject(dc, GetStockObject(NULL_PEN));
        let _ = RoundRect(dc, place.left, place.top, place.right, place.bottom, tall, tall);
        SelectObject(dc, before_pen);
        SelectObject(dc, before);
        let _ = DeleteObject(HGDIOBJ(back.0));
        SetBkMode(dc, TRANSPARENT);
        SetTextColor(dc, COLORREF(0x00FF_FFFF));
        place.left += 10;
        DrawTextW(dc, &mut text, &mut place, DT_LEFT | DT_SINGLELINE | DT_VCENTER | DT_NOPREFIX);
    }
}

unsafe extern "system" fn overlay_proc(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match message {
        WM_TIMER if wparam.0 == GLIDE_TIMER => {
            let arrived = lock(&GLIDE).is_none_or(|g| g.arrived());
            // SAFETY: calls on the overlay's own window, on its own thread.
            unsafe {
                if arrived {
                    let _ = KillTimer(Some(window), GLIDE_TIMER);
                }
                let _ = InvalidateRect(Some(window), None, true);
            }
            LRESULT(0)
        }
        REDRAW | WM_TIMER => {
            let showing = {
                let mut now = shown();
                if now.as_ref().is_some_and(|(mark, at)| at.elapsed() > mark.hold.unwrap_or(LINGER)) {
                    *now = None;
                }
                now.is_some()
            };
            // SAFETY: calls on the overlay's own window, on its own thread.
            unsafe {
                if showing {
                    let _ = SetWindowPos(window, Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOACTIVATE | windows::Win32::UI::WindowsAndMessaging::SWP_NOMOVE | windows::Win32::UI::WindowsAndMessaging::SWP_NOSIZE);
                    let _ = ShowWindow(window, SW_SHOWNOACTIVATE);
                    if message == REDRAW {
                        let _ = InvalidateRect(Some(window), None, true);
                    }
                } else {
                    let _ = ShowWindow(window, SW_HIDE);
                }
            }
            LRESULT(0)
        }
        WM_PAINT => {
            // SAFETY: painting the overlay's own window between BeginPaint and EndPaint; every object made is deleted.
            unsafe {
                let mut paint = PAINTSTRUCT::default();
                let dc = BeginPaint(window, &mut paint);
                let mut whole = RECT::default();
                let _ = windows::Win32::UI::WindowsAndMessaging::GetClientRect(window, &mut whole);
                let clear = CreateSolidBrush(SEE_THROUGH);
                FillRect(dc, &whole, clear);
                let _ = DeleteObject(HGDIOBJ(clear.0));
                let mark = shown().as_ref().map(|(m, _)| m.clone());
                if let Some(mark) = mark {
                    let (left, top) = (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN));
                    let pen = CreatePen(PS_SOLID, 4, MOBIUS);
                    let old_pen = SelectObject(dc, HGDIOBJ(pen.0));
                    let old_brush = SelectObject(dc, GetStockObject(NULL_BRUSH));
                    // The frame round the whole desktop while Mobius acts; none while it only points something out.
                    if mark.hold.is_none() {
                        let _ = Rectangle(dc, whole.left + 2, whole.top + 2, whole.right - 2, whole.bottom - 2);
                    }
                    // A ring round what it points at, a little outside the control.
                    if let Some((x, y, w, h)) = mark.area {
                        let (x, y) = (x - left, y - top);
                        let _ = Ellipse(dc, x - 10, y - 8, x + w + 10, y + h + 8);
                    }
                    // What the person meant by "this", in the Live bar's colors; what came before it, quieter.
                    for (i, (area, name)) in mark.meant.iter().enumerate() {
                        ring_meant(dc, (area.0 - left, area.1 - top, area.2, area.3), name, i + 1 == mark.meant.len());
                    }
                    if let Some(point) = mark.point {
                        let (x, y) = lock(&GLIDE).map_or(point, |g| g.now());
                        let (x, y) = (x - left, y - top);
                        // Mobius's pointer: an arrow of its own colour with a white edge, tip on the spot.
                        let arrow = [(0, 0), (0, 22), (6, 17), (10, 26), (14, 24), (10, 16), (17, 16)].map(|(dx, dy)| POINT { x: x + dx, y: y + dy });
                        let fill = CreateSolidBrush(MOBIUS);
                        let edge = CreatePen(PS_SOLID, 2, COLORREF(0x00FF_FFFF));
                        let before = SelectObject(dc, HGDIOBJ(fill.0));
                        let before_pen = SelectObject(dc, HGDIOBJ(edge.0));
                        let _ = Polygon(dc, &arrow);
                        SelectObject(dc, before_pen);
                        SelectObject(dc, before);
                        let _ = DeleteObject(HGDIOBJ(fill.0));
                        let _ = DeleteObject(HGDIOBJ(edge.0));
                        // The label beside the pointer: what Mobius is doing.
                        let mut text: Vec<u16> = mark.label.chars().take(80).collect::<String>().encode_utf16().collect();
                        let mut place = RECT { left: x + 22, top: y - 14, right: x + 22 + 9 * text.len() as i32 + 20, bottom: y + 14 };
                        let back = CreateSolidBrush(LABEL_BACK);
                        let before = SelectObject(dc, HGDIOBJ(back.0));
                        let _ = RoundRect(dc, place.left, place.top, place.right, place.bottom, 12, 12);
                        SelectObject(dc, before);
                        let _ = DeleteObject(HGDIOBJ(back.0));
                        SetBkMode(dc, TRANSPARENT);
                        SetTextColor(dc, COLORREF(0x00FF_FFFF));
                        place.left += 10;
                        DrawTextW(dc, &mut text, &mut place, DT_LEFT | DT_SINGLELINE | DT_VCENTER | DT_NOPREFIX);
                    }
                    SelectObject(dc, old_brush);
                    SelectObject(dc, old_pen);
                    let _ = DeleteObject(HGDIOBJ(pen.0));
                }
                let _ = EndPaint(window, &paint);
            }
            LRESULT(0)
        }
        // SAFETY: the default handling of every other message.
        _ => unsafe { DefWindowProcW(window, message, wparam, lparam) },
    }
}

// The person's own hands.

static PERSON: OnceLock<Sender<Person>> = OnceLock::new();
/// When the person last pressed Esc themselves, for Esc twice.
static LAST_ESCAPE: Mutex<Option<Instant>> = Mutex::new(None);
/// When the person's input was last passed on, so a stream of mouse moves is passed on a few times a second at most.
static LAST_SENT: Mutex<Option<Instant>> = Mutex::new(None);
const ESCAPE_TWICE: Duration = Duration::from_millis(600);
/// Where on the screen Mobius's own Live bar is, in physical pixels (left, top, right, bottom): moving the pointer there
/// to press Stop or Go now is not taking over.
static OWN_AREA: Mutex<Option<(i32, i32, i32, i32)>> = Mutex::new(None);

/// Says where the Live bar is on the screen, or that it is not showing.
pub fn set_own_area(area: Option<(i32, i32, i32, i32)>) {
    *OWN_AREA.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = area;
}

fn in_own_area(x: i32, y: i32) -> bool {
    OWN_AREA
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .is_some_and(|(left, top, right, bottom)| x >= left && x < right && y >= top && y < bottom)
}

fn tell(person: Person) {
    if person == Person::TookOver {
        let mut last = LAST_SENT.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if last.is_some_and(|at| at.elapsed() < Duration::from_millis(300)) {
            return;
        }
        *last = Some(Instant::now());
    }
    if let Some(sender) = PERSON.get() {
        let _ = sender.send(person);
    }
}

unsafe extern "system" fn mouse_hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 {
        // SAFETY: for WH_MOUSE_LL, lparam points at an MSLLHOOKSTRUCT for the length of the call.
        let event = unsafe { &*(lparam.0 as *const MSLLHOOKSTRUCT) };
        let hand = !ours(event.dwExtraInfo) && by_hand(event.flags & LLMHF_INJECTED != 0);
        if hand && !in_own_area(event.pt.x, event.pt.y) {
            person_used(true);
            // Moving the mouse is not taking over; clicking in the window Mobius works in is.
            let press = matches!(wparam.0 as u32, WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN | WM_XBUTTONDOWN);
            if press && on_target(event.pt) {
                tell(Person::TookOver);
            }
        }
        if matches!(wparam.0 as u32, WM_LBUTTONDOWN | WM_RBUTTONDOWN) && hand && !in_own_area(event.pt.x, event.pt.y) {
            shown_click(event.pt, wparam.0 as u32 == WM_RBUTTONDOWN, event.time);
        }
    }
    // SAFETY: passing the event on, as every hook must.
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

unsafe extern "system" fn keyboard_hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    let down = wparam.0 as u32 == WM_KEYDOWN || wparam.0 as u32 == WM_SYSKEYDOWN;
    if code >= 0 {
        // SAFETY: for WH_KEYBOARD_LL, lparam points at a KBDLLHOOKSTRUCT for the length of the call.
        let event = unsafe { &*(lparam.0 as *const KBDLLHOOKSTRUCT) };
        if ours(event.dwExtraInfo) {
            KEYS_HEARD.store(true, std::sync::atomic::Ordering::SeqCst);
            let may_go = !down || keys_may_go();
            if !lock(&BURST).key(event.dwExtraInfo, (event.vkCode, event.scanCode), down, may_go) {
                // Not passed on, so it reaches no window.
                return LRESULT(1);
            }
        } else if down && by_hand(event.flags.0 & LLKHF_INJECTED.0 != 0) {
            shown_key(event.vkCode);
            if event.vkCode == u32::from(VK_ESCAPE.0) {
                let mut last = LAST_ESCAPE.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                if last.is_some_and(|at| at.elapsed() <= ESCAPE_TWICE) {
                    *last = None;
                    tell(Person::Stopped);
                } else {
                    *last = Some(Instant::now());
                }
            } else {
                // Typing is taking over only in the window Mobius works in, or while Mobius has the keyboard.
                let borrowed = borrowing_keys();
                person_used(false);
                if borrowed || target_in_front() {
                    tell(Person::TookOver);
                }
            }
        }
    }
    // SAFETY: passing the event on, as every hook must.
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

/// Where news of the person's hands goes. Nothing is heard until Mobius first acts (`hooks`).
pub fn watch(on_person: Arc<dyn Fn(Person) + Send + Sync>) {
    let (sender, news) = channel::<Person>();
    if PERSON.set(sender).is_err() {
        return;
    }
    let _ = std::thread::Builder::new().name("mobius-computer-person".into()).spawn(move || {
        for person in news {
            on_person(person);
        }
    });
}

type OnHand = Arc<dyn Fn(Hand) + Send + Sync>;
/// Who hears what the person does while they show Mobius a job. Empty at every other time.
static SHOWN_TO: Mutex<Option<OnHand>> = Mutex::new(None);
/// The last left click shown: where and when, to tell a double click.
static LAST_CLICK: Mutex<Option<(POINT, u32)>> = Mutex::new(None);

/// Tell `on_hand` what the person does with the mouse and keyboard, or stop.
pub fn record(on_hand: Option<OnHand>) {
    if on_hand.is_some() {
        hooks();
    }
    *LAST_CLICK.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
    *SHOWN_TO.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = on_hand;
}

fn shown_to() -> Option<OnHand> {
    SHOWN_TO.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone()
}

fn shown_click(at: POINT, right: bool, time: u32) {
    let Some(tell) = shown_to() else { return };
    // SAFETY: plain queries.
    let (over, quick) = unsafe { (GetAncestor(WindowFromPoint(at), GA_ROOT), GetDoubleClickTime()) };
    let mut last = LAST_CLICK.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let double = !right && last.is_some_and(|(was, when)| time.wrapping_sub(when) <= quick && (was.x - at.x).abs() <= 4 && (was.y - at.y).abs() <= 4);
    // A third click starts again, as Windows counts them.
    *last = (!right && !double).then_some((at, time));
    drop(last);
    if !over.is_invalid() {
        tell(Hand::Click { at: (at.x, at.y), window: over.0 as usize as u64, right, double });
    }
}

/// Only keys that do something by themselves, or with Ctrl, Alt or the Windows key. Letters being typed are never told.
fn shown_key(code: u32) {
    let Some(tell) = shown_to() else { return };
    // SAFETY: plain queries of whether a key is down.
    let down = |key: VIRTUAL_KEY| unsafe { GetAsyncKeyState(i32::from(key.0)) } < 0;
    let (ctrl, alt, win) = (down(VK_CONTROL), down(VK_MENU), down(VK_LWIN));
    // Ctrl and Alt together with the right Alt key is AltGr, which types letters such as @ and €.
    let chord = (ctrl || alt || win) && !(ctrl && down(VK_RMENU));
    let Some(name) = key_shown(code, chord) else { return };
    let mut keys: Vec<String> = [(ctrl, "ctrl"), (alt, "alt"), (win, "win"), (down(VK_SHIFT), "shift")].into_iter().filter(|(held, _)| *held).map(|(_, name)| name.to_owned()).collect();
    keys.push(name);
    tell(Hand::Keys(keys));
}

/// A key's name as `keys` steps write it, when it is one to tell.
fn key_shown(code: u32, chord: bool) -> Option<String> {
    let code = u16::try_from(code).ok()?;
    let name = match VIRTUAL_KEY(code) {
        VK_RETURN => "enter",
        VK_TAB => "tab",
        VK_ESCAPE => "esc",
        VK_DELETE => "delete",
        _ if (VK_F1.0..VK_F1.0 + 12).contains(&code) => return Some(format!("f{}", code - VK_F1.0 + 1)),
        // The codes of A to Z and 0 to 9 are their letters.
        _ if chord => return u8::try_from(code).ok().filter(u8::is_ascii_alphanumeric).filter(|c| !c.is_ascii_lowercase()).map(|c| char::from(c).to_ascii_lowercase().to_string()),
        _ => return None,
    };
    Some(name.to_owned())
}

static HOOKED: OnceLock<()> = OnceLock::new();

// What the program acted in has told Windows since the last step began: Windows' accessibility events (a control
// made, shown, hidden, renamed, its value or state changed), heard out of process for every program and kept only
// for the one acted in. The wait after a step ends shortly after the last of them, rather than polling the window
// tree until it holds still (on the PC an Edge click's last event came at about 0.22 s while the poll waited 0.72 s).
static LISTEN_PID: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
/// Milliseconds after `HEARD_BASE` of the last event heard, plus one; 0 for none since the step began.
static LAST_HEARD: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static HEARD_BASE: OnceLock<Instant> = OnceLock::new();
static HEARING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Start hearing a window's program afresh, as a step begins.
fn listen(window: u64) {
    use std::sync::atomic::Ordering::Relaxed;
    LISTEN_PID.store(window_pid(window), Relaxed);
    LAST_HEARD.store(0, Relaxed);
}

/// Whether events are being heard (the hook is in): until then the wait polls as before.
pub fn hearing() -> bool {
    HEARING.load(std::sync::atomic::Ordering::Relaxed)
}

/// When the program acted in last told Windows something changed, since its step began.
pub fn last_heard() -> Option<Instant> {
    let ms = LAST_HEARD.load(std::sync::atomic::Ordering::Relaxed);
    let base = *HEARD_BASE.get()?;
    (ms > 0).then(|| base + Duration::from_millis(ms - 1))
}

unsafe extern "system" fn heard(_hook: HWINEVENTHOOK, _event: u32, window: HWND, object: i32, _child: i32, _thread: u32, _time: u32) {
    use std::sync::atomic::Ordering::Relaxed;
    // The caret and the pointer move all the time and say nothing about the window changing.
    const OBJID_CARET: i32 = -8;
    const OBJID_CURSOR: i32 = -9;
    if object == OBJID_CARET || object == OBJID_CURSOR {
        return;
    }
    let wanted = LISTEN_PID.load(Relaxed);
    if wanted == 0 || window.is_invalid() {
        return;
    }
    let mut pid = 0u32;
    // SAFETY: a plain query on the handle Windows passed.
    unsafe { windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId(window, Some(&mut pid)) };
    if pid != wanted {
        return;
    }
    let base = HEARD_BASE.get_or_init(Instant::now);
    LAST_HEARD.store(u64::try_from(base.elapsed().as_millis()).unwrap_or(u64::MAX - 1) + 1, Relaxed);
}

/// Start hearing the person's own mouse and keyboard, the first time Mobius acts or is shown a job (not before: a
/// computer where neither happens carries no hooks). They run on a thread with its own message loop (Windows calls them there)
/// and only hand news to a worker, which tells Mobius.
fn hooks() {
    if HOOKED.set(()).is_err() {
        return;
    }
    // The first step waits until they are in, so that its keys are seen too.
    let (ready, set) = channel::<()>();
    let _ = std::thread::Builder::new().name("mobius-computer-hooks".into()).spawn(move || {
        // SAFETY: the hooks are set on this thread, whose message loop runs for the life of the process.
        unsafe {
            let mouse: Option<HHOOK> = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_hook), None, 0).ok();
            let keys: Option<HHOOK> = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_hook), None, 0).ok();
            KEYS_HEARD.store(keys.is_some(), std::sync::atomic::Ordering::SeqCst);
            // Object events from every program but Mobius (its own frame and pointer change all the time), heard
            // on this thread's message loop.
            use windows::Win32::UI::WindowsAndMessaging::{EVENT_OBJECT_CONTENTSCROLLED, EVENT_OBJECT_CREATE, WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS};
            HEARD_BASE.get_or_init(Instant::now);
            let events = SetWinEventHook(EVENT_OBJECT_CREATE, EVENT_OBJECT_CONTENTSCROLLED, None, Some(heard), 0, 0, WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
            if !events.is_invalid() {
                HEARING.store(true, std::sync::atomic::Ordering::Relaxed);
            }
            if mouse.is_none() && keys.is_none() && events.is_invalid() {
                return;
            }
            let _ = ready.send(());
            let mut message = MSG::default();
            while GetMessageW(&mut message, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&message);
                DispatchMessageW(&message);
            }
        }
    });
    let _ = set.recv_timeout(HEARS);
}

/// The control that has the keyboard, when it is in the window's program: UI Automation's own answer, not the
/// focused flag read from the tree, which in Edge marks the page rather than the box being typed in (PC, 20 December).
pub fn focused(window: u64) -> Option<Control> {
    let automation = automation().ok()?;
    let cache = cache_request(&automation).ok()?;
    // SAFETY: COM calls on objects owned here.
    unsafe {
        let element = automation.GetFocusedElementBuildCache(&cache).ok()?;
        let pid = u32::try_from(element.CurrentProcessId().ok()?).ok()?;
        if pid == 0 || pid != window_pid(window) {
            return None;
        }
        let mut control = control_of(&element, 1)?;
        control.focused = true;
        Some(control)
    }
}

/// The one control in the window named `name` (any case), found even where it is scrolled out of view or not yet
/// made (a long list makes only the rows it shows), scrolled into view and read again. `None` when there is not
/// exactly one, or it can't be brought into view: on the bench's Inventory, a row 68 down was never found because
/// reading leaves out what is off the screen.
pub fn reveal(window: u64, name: &str) -> Option<Control> {
    let wanted = name.trim().to_lowercase();
    if wanted.is_empty() {
        return None;
    }
    let automation = automation().ok()?;
    let cache = cache_request(&automation).ok()?;
    // SAFETY: COM calls on objects owned here; the walk is bounded; the VARIANT made here is cleared before it goes.
    unsafe {
        let walker = automation.ControlViewWalker().ok()?;
        let root = automation.ElementFromHandleBuildCache(hwnd(window), &cache).ok()?;
        let mut stack: Vec<(IUIAutomationElement, u16)> = vec![(root, 0)];
        let mut found: Vec<IUIAutomationElement> = Vec::new();
        let mut lists: Vec<IUIAutomationElement> = Vec::new();
        let pid = window_pid(window);
        let mut seen = 0usize;
        while let Some((element, depth)) = stack.pop() {
            seen += 1;
            if seen > 5000 || found.len() > 1 {
                break;
            }
            if element.CachedName().is_ok_and(|n| n.to_string().trim().to_lowercase() == wanted) {
                found.push(element.clone());
            }
            // Only lists are asked for their item finder: each ask is a call into the other program.
            let kind = element.CachedControlType().unwrap_or_default();
            if [UIA_ListControlTypeId, UIA_DataGridControlTypeId, UIA_TreeControlTypeId, UIA_TableControlTypeId, UIA_ComboBoxControlTypeId].contains(&kind)
                && element.GetCurrentPatternAs::<IUIAutomationItemContainerPattern>(UIA_ItemContainerPatternId).is_ok()
            {
                lists.push(element.clone());
            }
            if depth >= MAX_DEPTH {
                continue;
            }
            let mut child = walker.GetFirstChildElementBuildCache(&element, &cache).ok();
            while let Some(c) = child {
                child = walker.GetNextSiblingElementBuildCache(&c, &cache).ok();
                if !elsewhere(&c, pid) {
                    stack.push((c, depth + 1));
                }
            }
        }
        // Not made yet: a list that makes its rows as they show can still find one by name (exactly as written).
        if found.is_empty() && !lists.is_empty() {
            let mut value = windows::Win32::System::Variant::VARIANT::default();
            (*value.Anonymous.Anonymous).vt = windows::Win32::System::Variant::VT_BSTR;
            (*value.Anonymous.Anonymous).Anonymous.bstrVal = std::mem::ManuallyDrop::new(BSTR::from(name.trim()));
            for list in &lists {
                let Ok(items) = list.GetCurrentPatternAs::<IUIAutomationItemContainerPattern>(UIA_ItemContainerPatternId) else { continue };
                if let Ok(item) = items.FindItemByProperty(None, UIA_NamePropertyId, &value) {
                    if let Ok(made) = item.GetCurrentPatternAs::<IUIAutomationVirtualizedItemPattern>(UIA_VirtualizedItemPatternId) {
                        let _ = made.Realize();
                    }
                    found.push(item);
                }
            }
            let _ = windows::Win32::System::Variant::VariantClear(&mut value);
        }
        let [element] = found.as_slice() else { return None };
        if let Ok(scroll) = element.GetCurrentPatternAs::<IUIAutomationScrollItemPattern>(UIA_ScrollItemPatternId) {
            let _ = scroll.ScrollIntoView();
        }
        // Read again once it shows (a list glides into place).
        for _ in 0..8 {
            if let Ok(fresh) = element.BuildUpdatedCache(&cache)
                && let Some(control) = control_of(&fresh, 1)
            {
                return Some(control);
            }
            std::thread::sleep(std::time::Duration::from_millis(40));
        }
        None
    }
}
