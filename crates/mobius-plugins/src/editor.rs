//! The plug-in's own window, its editor (docs/design/plugins.md, step 4). It belongs to this process, so a plug-in
//! whose window crashes ends one device, like any other crash.
//!
//! On Windows the plug-in is embedded in a window this process makes (most plug-ins offer only that). Elsewhere, and
//! on Windows for a plug-in that offers nothing else, the plug-in floats a window of its own.

use clack_extensions::gui::{GuiApiType, GuiConfiguration, GuiSize, PluginGui};
use clack_host::prelude::*;
use std::ffi::CString;

/// A size for a plug-in that doesn't say its own.
#[cfg(windows)]
const FALLBACK: GuiSize = GuiSize { width: 800, height: 600 };

/// What happened to the window since the last look.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Seen {
    /// The person closed it.
    pub closed: bool,
}

pub struct Editor {
    gui: Option<PluginGui>,
    /// The plug-in's window exists (created and not yet destroyed).
    created: bool,
    floating: bool,
    #[cfg(windows)]
    frame: Option<frame::Frame>,
}

impl Editor {
    pub fn new(gui: Option<PluginGui>) -> Editor {
        Editor {
            gui,
            created: false,
            floating: false,
            #[cfg(windows)]
            frame: None,
        }
    }

    /// Whether the window is open, so the main thread serves it often.
    pub fn open(&self) -> bool {
        self.created
    }

    /// Opens the window with `title`, or brings it to the front when it is open.
    pub fn show(&mut self, plugin: &mut PluginMainThreadHandle, title: &str) -> Result<(), String> {
        let gui = self.gui.ok_or("This plug-in has no window of its own.")?;
        if self.created {
            #[cfg(windows)]
            if let Some(frame) = &self.frame {
                frame.show();
            }
            return gui.show(plugin).map_err(|e| format!("The plug-in's window wouldn't open: {e}"));
        }
        let api = GuiApiType::default_for_current_platform().ok_or("Plug-in windows can't open on this computer.")?;
        #[cfg(windows)]
        if gui.is_api_supported(plugin, GuiConfiguration { api_type: api, is_floating: false }) {
            return self.embed(gui, plugin, api, title);
        }
        let floating = GuiConfiguration { api_type: api, is_floating: true };
        if !gui.is_api_supported(plugin, floating) {
            return Err("This plug-in's window can only open inside Mobius on Windows for now.".into());
        }
        gui.create(plugin, floating).map_err(|e| format!("The plug-in's window wouldn't open: {e}"))?;
        self.created = true;
        self.floating = true;
        if let Ok(title) = CString::new(title) {
            gui.suggest_title(plugin, &title);
        }
        gui.show(plugin).map_err(|e| format!("The plug-in's window wouldn't open: {e}"))
    }

    #[cfg(windows)]
    fn embed(&mut self, gui: PluginGui, plugin: &mut PluginMainThreadHandle, api: GuiApiType, title: &str) -> Result<(), String> {
        gui.create(plugin, GuiConfiguration { api_type: api, is_floating: false }).map_err(|e| format!("The plug-in's window wouldn't open: {e}"))?;
        self.created = true;
        self.floating = false;
        let size = gui.get_size(plugin).unwrap_or(FALLBACK);
        let frame = match frame::Frame::new(title, size.width, size.height, gui.can_resize(plugin)) {
            Ok(frame) => frame,
            Err(e) => {
                self.close(plugin);
                return Err(e);
            }
        };
        // SAFETY: the frame outlives the plug-in's window: `close` destroys the plug-in's window before the frame.
        #[allow(unsafe_code)]
        let parent = unsafe { gui.set_parent(plugin, clack_extensions::gui::Window::from_win32_hwnd(frame.hwnd())) };
        if parent.is_err() {
            self.frame = Some(frame);
            self.close(plugin);
            return Err("The plug-in's window wouldn't open inside Mobius's.".into());
        }
        let _ = gui.show(plugin);
        frame.show();
        self.frame = Some(frame);
        Ok(())
    }

    /// Closes the window, if it is open.
    pub fn close(&mut self, plugin: &mut PluginMainThreadHandle) {
        if let Some(gui) = self.gui.filter(|_| self.created) {
            let _ = gui.hide(plugin);
            gui.destroy(plugin);
        }
        self.created = false;
        #[cfg(windows)]
        {
            self.frame = None;
        }
    }

    /// The plug-in asked for its window to be `size`.
    #[cfg_attr(not(windows), allow(clippy::unused_self))]
    pub fn resize(&self, size: GuiSize) {
        #[cfg(windows)]
        if let Some(frame) = &self.frame {
            frame.resize(size.width, size.height);
        }
        #[cfg(not(windows))]
        let _ = size;
    }

    /// The plug-in said its window was closed: a floating one the person closed, or a window it lost.
    /// A floating window the person closed is only hidden, and opens again with [`Editor::show`].
    pub fn closed(&mut self, plugin: &mut PluginMainThreadHandle, destroyed: bool) {
        if destroyed || !self.floating {
            self.close(plugin);
        }
    }

    /// Serves the window's messages, and follows a resize or close by the person.
    #[cfg_attr(not(windows), allow(clippy::unused_self))]
    pub fn serve(&mut self, plugin: &mut PluginMainThreadHandle) -> Seen {
        #[cfg(not(windows))]
        let _ = plugin;
        #[cfg(windows)]
        {
            let (closed, resized) = frame::pump();
            if closed && self.created {
                self.close(plugin);
                return Seen { closed: true };
            }
            if let (Some((width, height)), Some(gui)) = (resized, self.gui.filter(|_| self.created && !self.floating)) {
                if gui.can_resize(plugin) {
                    let asked = GuiSize { width, height };
                    let size = gui.adjust_size(plugin, asked).unwrap_or(asked);
                    let _ = gui.set_size(plugin, size);
                }
            }
        }
        Seen::default()
    }
}

/// The window a plug-in is embedded in, on Windows.
#[cfg(windows)]
#[allow(unsafe_code)]
pub mod frame {
    use std::cell::Cell;
    use std::ffi::c_void;
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        AdjustWindowRectEx, CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, LoadCursorW, PeekMessageW,
        RegisterClassW, SetForegroundWindow, SetWindowPos, ShowWindow, TranslateMessage, CW_USEDEFAULT, IDC_ARROW, MSG,
        PM_REMOVE, SIZE_MINIMIZED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOZORDER, SW_SHOW, WINDOW_STYLE, WM_CLOSE, WM_SIZE,
        WNDCLASSW, WS_MAXIMIZEBOX, WS_OVERLAPPEDWINDOW, WS_THICKFRAME,
    };

    thread_local! {
        static CLOSED: Cell<bool> = const { Cell::new(false) };
        static RESIZED: Cell<Option<(u32, u32)>> = const { Cell::new(None) };
    }

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(Some(0)).collect()
    }

    unsafe extern "system" fn on_message(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        match msg {
            WM_CLOSE => {
                CLOSED.with(|c| c.set(true));
                0
            }
            WM_SIZE => {
                if wparam != SIZE_MINIMIZED as WPARAM {
                    let (width, height) = ((lparam & 0xffff) as u32, ((lparam >> 16) & 0xffff) as u32);
                    RESIZED.with(|r| r.set(Some((width, height))));
                }
                0
            }
            // SAFETY: the default handling, with the arguments Windows gave.
            _ => unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) },
        }
    }

    pub struct Frame {
        hwnd: HWND,
        style: WINDOW_STYLE,
    }

    impl Frame {
        /// A window whose inside is `width` by `height`, titled `title`, hidden until [`Frame::show`].
        pub fn new(title: &str, width: u32, height: u32, resizable: bool) -> Result<Frame, String> {
            let class = wide("MobiusPluginWindow");
            let title = wide(title);
            let style = if resizable { WS_OVERLAPPEDWINDOW } else { WS_OVERLAPPEDWINDOW & !(WS_THICKFRAME | WS_MAXIMIZEBOX) };
            // SAFETY: plain Win32 calls; every string is nul-terminated and outlives the call that reads it.
            unsafe {
                let instance = GetModuleHandleW(null());
                let wc = WNDCLASSW {
                    style: 0,
                    lpfnWndProc: Some(on_message),
                    cbClsExtra: 0,
                    cbWndExtra: 0,
                    hInstance: instance,
                    hIcon: null_mut(),
                    hCursor: LoadCursorW(null_mut(), IDC_ARROW),
                    hbrBackground: null_mut(),
                    lpszMenuName: null(),
                    lpszClassName: class.as_ptr(),
                };
                // A second registration fails because the class exists, which is fine.
                RegisterClassW(&wc);
                let mut rect = RECT { left: 0, top: 0, right: width as i32, bottom: height as i32 };
                AdjustWindowRectEx(&mut rect, style, 0, 0);
                let hwnd = CreateWindowExW(
                    0,
                    class.as_ptr(),
                    title.as_ptr(),
                    style,
                    CW_USEDEFAULT,
                    CW_USEDEFAULT,
                    rect.right - rect.left,
                    rect.bottom - rect.top,
                    null_mut(),
                    null_mut(),
                    instance,
                    null(),
                );
                if hwnd.is_null() {
                    return Err("Couldn't make a window for the plug-in.".into());
                }
                Ok(Frame { hwnd, style })
            }
        }

        pub fn hwnd(&self) -> *mut c_void {
            self.hwnd
        }

        pub fn show(&self) {
            // SAFETY: the window is this frame's own, alive until it drops.
            unsafe {
                ShowWindow(self.hwnd, SW_SHOW);
                SetForegroundWindow(self.hwnd);
            }
        }

        /// Makes the inside `width` by `height`.
        pub fn resize(&self, width: u32, height: u32) {
            let mut rect = RECT { left: 0, top: 0, right: width as i32, bottom: height as i32 };
            // SAFETY: as in `show`.
            unsafe {
                AdjustWindowRectEx(&mut rect, self.style, 0, 0);
                SetWindowPos(self.hwnd, null_mut(), 0, 0, rect.right - rect.left, rect.bottom - rect.top, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
            }
        }
    }

    impl Drop for Frame {
        fn drop(&mut self) {
            // SAFETY: as in `show`; the plug-in's window inside it is destroyed first.
            unsafe {
                DestroyWindow(self.hwnd);
            }
            CLOSED.with(|c| c.set(false));
        }
    }

    /// Serves the window messages waiting on this thread, the plug-in's own windows' too. Says whether the person
    /// closed the window, and its new inside size when it changed.
    pub fn pump() -> (bool, Option<(u32, u32)>) {
        // SAFETY: the standard message loop, over messages for windows on this thread.
        unsafe {
            let mut msg: MSG = std::mem::zeroed();
            while PeekMessageW(&mut msg, null_mut(), 0, 0, PM_REMOVE) != 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
        (CLOSED.with(Cell::take), RESIZED.with(Cell::take))
    }
}
