//! Windows' side of Recorder: which screens and windows there are to record, where each one is, and where the mouse was
//! pressed while one was recorded (the finished film zooms in there).
//!
//! The mouse is listened to only between `watch` and `Watch::end`, on a thread of its own, and only presses are kept:
//! when, and where in what is recorded. Nothing typed is heard: there is no keyboard hook here.

use std::sync::{Mutex, PoisonError};
use std::time::Instant;

use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{DWMWA_EXTENDED_FRAME_BOUNDS, DwmGetWindowAttribute};
use windows::Win32::Graphics::Gdi::{
    BI_RGB, BITMAPINFO, BITMAPINFOHEADER, CreateCompatibleDC, CreateDIBSection, DEVMODEW, DIB_RGB_COLORS, DISPLAY_DEVICE_ATTACHED_TO_DESKTOP, DISPLAY_DEVICE_PRIMARY_DEVICE, DISPLAY_DEVICEW, DeleteDC, DeleteObject, ENUM_CURRENT_SETTINGS,
    EnumDisplayDevicesW, EnumDisplaySettingsExW, GetDC, HALFTONE, HBITMAP, HDC, HGDIOBJ, ReleaseDC, SRCCOPY, SelectObject, SetStretchBltMode, StretchBlt,
};
use windows::Win32::Storage::Xps::{PRINT_WINDOW_FLAGS, PrintWindow};
use windows::Win32::System::Threading::GetCurrentThreadId;
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GA_ROOT, GetAncestor, GetMessageW, GetWindowRect, IsHungAppWindow, IsIconic, IsWindow, LLMHF_INJECTED, MSG, MSLLHOOKSTRUCT, PM_NOREMOVE, PeekMessageW, PostThreadMessageW, SetWindowDisplayAffinity, SetWindowsHookExW,
    TranslateMessage, UnhookWindowsHookEx, WDA_EXCLUDEFROMCAPTURE, WH_MOUSE_LL, WM_LBUTTONDOWN, WM_QUIT, WM_RBUTTONDOWN, WindowFromPoint,
};
use windows::core::PCWSTR;

/// The most presses kept of one recording: hours of clicking.
const MOST: usize = 5_000;

/// A screen, by the number Chromium records it under (`screen:<number>:0`), and where it is in physical pixels.
pub struct Screen {
    pub number: u32,
    pub primary: bool,
    pub area: RECT,
}

/// The screens in use. Chromium numbers them by their place in Windows' list of display devices, counting those that
/// are switched off, so this does too.
pub fn screens() -> Vec<Screen> {
    let mut out = Vec::new();
    for number in 0..64 {
        let mut device = DISPLAY_DEVICEW { cb: std::mem::size_of::<DISPLAY_DEVICEW>() as u32, ..Default::default() };
        // SAFETY: `device` is a local of the size it says it is.
        if !unsafe { EnumDisplayDevicesW(PCWSTR::null(), number, &mut device, 0) }.as_bool() {
            break;
        }
        if (device.StateFlags & DISPLAY_DEVICE_ATTACHED_TO_DESKTOP).0 == 0 {
            continue;
        }
        let mut mode = DEVMODEW { dmSize: std::mem::size_of::<DEVMODEW>() as u16, ..Default::default() };
        // SAFETY: the device's own name, ended by a zero, and a local of the size it says it is.
        if !unsafe { EnumDisplaySettingsExW(PCWSTR(device.DeviceName.as_ptr()), ENUM_CURRENT_SETTINGS, &mut mode, Default::default()) }.as_bool() {
            continue;
        }
        // SAFETY: for a display (not a printer) Windows fills in the position of this union.
        let at = unsafe { mode.Anonymous1.Anonymous2.dmPosition };
        let (width, height) = (i32::try_from(mode.dmPelsWidth).unwrap_or(0), i32::try_from(mode.dmPelsHeight).unwrap_or(0));
        out.push(Screen { number, primary: (device.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE).0 != 0, area: RECT { left: at.x, top: at.y, right: at.x + width, bottom: at.y + height } });
    }
    out
}

/// What is recorded, as Chromium names it: `screen:0:0` or `window:<handle>:0`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    Screen(u32),
    Window(usize),
}

impl Source {
    pub fn read(id: &str) -> Option<Source> {
        let mut parts = id.split(':');
        let (kind, number) = (parts.next()?, parts.next()?);
        match kind {
            "screen" => number.parse().ok().map(Source::Screen),
            "window" => number.parse().ok().filter(|n| *n != 0).map(Source::Window),
            _ => None,
        }
    }

    /// Where it is now, in physical pixels: a window may have been moved since.
    pub fn area(self) -> Option<RECT> {
        let area = match self {
            Source::Screen(number) => screens().into_iter().find(|s| s.number == number)?.area,
            Source::Window(handle) => {
                let handle = HWND(handle as _);
                let mut area = RECT::default();
                // SAFETY: plain queries on a handle, into a local of the size given.
                unsafe {
                    if !IsWindow(Some(handle)).as_bool() || IsIconic(handle).as_bool() {
                        return None;
                    }
                    // Without the see-through edge Windows adds around a window, as a recording of it is.
                    if DwmGetWindowAttribute(handle, DWMWA_EXTENDED_FRAME_BOUNDS, (&raw mut area).cast(), std::mem::size_of::<RECT>() as u32).is_err() {
                        GetWindowRect(handle, &mut area).ok()?;
                    }
                }
                area
            }
        };
        (area.right > area.left && area.bottom > area.top).then_some(area)
    }
}

/// Where a point is in an area, from 0 to 1 across and down; None outside it.
fn within(area: RECT, x: i32, y: i32) -> Option<(f64, f64)> {
    let (w, h) = (f64::from(area.right - area.left), f64::from(area.bottom - area.top));
    let (x, y) = (f64::from(x - area.left) / w, f64::from(y - area.top) / h);
    ((0.0..1.0).contains(&x) && (0.0..1.0).contains(&y)).then_some((x, y))
}

/// One press of the mouse: milliseconds since listening began, and where in what is recorded (0 to 1).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Click {
    pub at: u64,
    pub x: f64,
    pub y: f64,
}

struct Listening {
    source: Source,
    /// Recorder's own bar: pressing Stop there is not part of the film.
    bar: usize,
    since: Instant,
    clicks: Vec<Click>,
}

static LISTENING: Mutex<Option<Listening>> = Mutex::new(None);

unsafe extern "system" fn pressed(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 && matches!(wparam.0 as u32, WM_LBUTTONDOWN | WM_RBUTTONDOWN) {
        // SAFETY: for WH_MOUSE_LL, lparam points at an MSLLHOOKSTRUCT for the length of the call.
        let event = unsafe { &*(lparam.0 as *const MSLLHOOKSTRUCT) };
        // A press another program made up (Mobius itself, using the computer) is not the person's.
        if event.flags & LLMHF_INJECTED == 0 {
            keep(event.pt);
        }
    }
    // SAFETY: passing the event on, as every hook must.
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

fn keep(at: POINT) {
    let mut listening = LISTENING.lock().unwrap_or_else(PoisonError::into_inner);
    let Some(now) = listening.as_mut().filter(|l| l.clicks.len() < MOST) else { return };
    // SAFETY: plain queries about the window at a point.
    let on = unsafe { GetAncestor(WindowFromPoint(at), GA_ROOT) }.0 as usize;
    if on != 0 && on == now.bar {
        return;
    }
    // Another window lying over the recorded one is not in the film.
    if matches!(now.source, Source::Window(w) if w != on) {
        return;
    }
    if let Some((x, y)) = now.source.area().and_then(|area| within(area, at.x, at.y)) {
        now.clicks.push(Click { at: u64::try_from(now.since.elapsed().as_millis()).unwrap_or(u64::MAX), x, y });
    }
}

/// Listening to the mouse, until `end` (or until this is let go of, when a recording fails).
pub struct Watch {
    thread: u32,
    joined: Option<std::thread::JoinHandle<()>>,
}

/// Begins listening for presses in `source`. None when Windows would not let it: the film then has no zooms of its own.
pub fn watch(source: Source, bar: usize) -> Option<Watch> {
    *LISTENING.lock().unwrap_or_else(PoisonError::into_inner) = Some(Listening { source, bar, since: Instant::now(), clicks: Vec::new() });
    let (say, ready) = std::sync::mpsc::channel();
    let joined = std::thread::Builder::new()
        .name("mobius-recorder-clicks".into())
        .spawn(move || {
            // SAFETY: the hook is set, heard and taken off on this thread, whose message loop runs until WM_QUIT.
            unsafe {
                let mut message = MSG::default();
                // Makes this thread's queue, so a stop sent early is not lost.
                let _ = PeekMessageW(&mut message, None, 0, 0, PM_NOREMOVE);
                let Ok(hook) = SetWindowsHookExW(WH_MOUSE_LL, Some(pressed), None, 0) else {
                    let _ = say.send(None);
                    return;
                };
                let _ = say.send(Some(GetCurrentThreadId()));
                while GetMessageW(&mut message, None, 0, 0).0 > 0 {
                    let _ = TranslateMessage(&message);
                    DispatchMessageW(&message);
                }
                let _ = UnhookWindowsHookEx(hook);
            }
        })
        .ok()?;
    match ready.recv().ok().flatten() {
        Some(thread) => Some(Watch { thread, joined: Some(joined) }),
        None => {
            *LISTENING.lock().unwrap_or_else(PoisonError::into_inner) = None;
            None
        }
    }
}

impl Watch {
    /// Stops listening, and gives what was heard.
    pub fn end(mut self) -> Vec<Click> {
        self.stop()
    }

    fn stop(&mut self) -> Vec<Click> {
        if let Some(joined) = self.joined.take() {
            // SAFETY: a message to a thread this started, which ends its loop.
            let told = unsafe { PostThreadMessageW(self.thread, WM_QUIT, WPARAM(0), LPARAM(0)) };
            if told.is_ok() {
                let _ = joined.join();
            }
        }
        LISTENING.lock().unwrap_or_else(PoisonError::into_inner).take().map(|l| l.clicks).unwrap_or_default()
    }
}

impl Drop for Watch {
    fn drop(&mut self) {
        self.stop();
    }
}

/// Keeps one of Mobius's own windows (Recorder's bar) out of every recording, so it can show over what is recorded.
pub fn leave_out(window: usize) {
    // SAFETY: a plain call on a window of this program.
    let _ = unsafe { SetWindowDisplayAffinity(HWND(window as _), WDA_EXCLUDEFROMCAPTURE) };
}

/// A small picture of a screen or window, for choosing it: its width, height and pixels (red, green, blue, alpha).
pub fn small_picture(source: Source, widest: i32, tallest: i32) -> Option<(u32, u32, Vec<u8>)> {
    let area = source.area()?;
    let (mut w, mut h) = (area.right - area.left, area.bottom - area.top);
    let mut from = (area.left, area.top);
    // SAFETY: drawing between bitmaps made and let go of here; the pixels are read while theirs is alive.
    unsafe {
        let screen = GetDC(None);
        let mut whole = None;
        if let Source::Window(handle) = source {
            let handle = HWND(handle as _);
            // It draws itself when asked, and one whose program has stopped answering would be waited for.
            if IsHungAppWindow(handle).as_bool() {
                ReleaseDC(None, screen);
                return None;
            }
            // The window draws itself with its see-through edge, so that is measured too.
            let mut outer = RECT::default();
            if GetWindowRect(handle, &mut outer).is_ok() && (1..=16_384).contains(&(outer.right - outer.left)) && (1..=16_384).contains(&(outer.bottom - outer.top)) {
                if let Some(page) = Page::new(screen, outer.right - outer.left, outer.bottom - outer.top) {
                    // 2 is PW_RENDERFULLCONTENT: windows drawn by the graphics card come out too.
                    if PrintWindow(handle, page.dc, PRINT_WINDOW_FLAGS(2)).as_bool() {
                        from = (area.left - outer.left, area.top - outer.top);
                        whole = Some(page);
                    }
                }
            }
        }
        let scale = (f64::from(widest) / f64::from(w)).min(f64::from(tallest) / f64::from(h)).min(1.0);
        let (sw, sh) = (((f64::from(w) * scale) as i32).max(1), ((f64::from(h) * scale) as i32).max(1));
        let small = Page::new(screen, sw, sh);
        let out = small.and_then(|small| {
            SetStretchBltMode(small.dc, HALFTONE);
            let drawn = StretchBlt(small.dc, 0, 0, sw, sh, Some(whole.as_ref().map_or(screen, |p| p.dc)), from.0, from.1, w, h, SRCCOPY).as_bool();
            (w, h) = (sw, sh);
            drawn.then(|| std::slice::from_raw_parts(small.bits, w as usize * h as usize * 4).chunks_exact(4).flat_map(|p| [p[2], p[1], p[0], 255]).collect::<Vec<u8>>())
        });
        drop(whole);
        ReleaseDC(None, screen);
        out.map(|rgba| (w as u32, h as u32, rgba))
    }
}

/// A picture in memory to draw on.
struct Page {
    dc: HDC,
    bitmap: HBITMAP,
    old: HGDIOBJ,
    bits: *const u8,
}

impl Page {
    /// # Safety
    /// `like` must be a device context that is alive.
    unsafe fn new(like: HDC, width: i32, height: i32) -> Option<Page> {
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER { biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32, biWidth: width, biHeight: -height, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() },
            ..Default::default()
        };
        let mut bits = std::ptr::null_mut();
        // SAFETY: as this function asks; everything made is kept in the Page, which lets go of it.
        unsafe {
            let dc = CreateCompatibleDC(Some(like));
            let Ok(bitmap) = CreateDIBSection(Some(dc), &info, DIB_RGB_COLORS, &mut bits, None, 0) else {
                let _ = DeleteDC(dc);
                return None;
            };
            let old = SelectObject(dc, bitmap.into());
            Some(Page { dc, bitmap, old, bits: bits.cast() })
        }
    }
}

impl Drop for Page {
    fn drop(&mut self) {
        // SAFETY: objects this Page made, let go of once.
        unsafe {
            SelectObject(self.dc, self.old);
            let _ = DeleteObject(self.bitmap.into());
            let _ = DeleteDC(self.dc);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_recorded_is_read_from_chromium_s_name_for_it() {
        assert_eq!(Source::read("screen:0:0"), Some(Source::Screen(0)));
        assert_eq!(Source::read("window:327814:0"), Some(Source::Window(327_814)));
        for bad in ["", "screen", "screen:-3:0", "window:0:0", "tab:1:0"] {
            assert_eq!(Source::read(bad), None, "{bad}");
        }
    }

    #[test]
    fn a_press_is_placed_in_what_is_recorded() {
        let area = RECT { left: -1920, top: 100, right: 0, bottom: 1180 };
        assert_eq!(within(area, -960, 640), Some((0.5, 0.5)));
        assert_eq!(within(area, 10, 640), None);
        assert_eq!(within(area, -1920, 100), Some((0.0, 0.0)));
    }

    #[test]
    fn this_computer_s_screens_can_be_seen() {
        for s in screens() {
            assert!(s.area.right > s.area.left);
            assert_eq!(Source::Screen(s.number).area().map(|a| a.left), Some(s.area.left));
        }
    }

    #[test]
    fn listening_begins_and_ends() {
        if let Some(watch) = watch(Source::Screen(0), 0) {
            assert!(watch.end().is_empty());
        }
        assert!(LISTENING.lock().unwrap().is_none());
    }
}
