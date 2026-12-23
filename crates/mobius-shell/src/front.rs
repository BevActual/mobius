//! Whether one of Mobius's windows is the one in front: the window the person is working in.
//!
//! On Windows the system is asked itself. Tauri answers "is the keyboard on the window?", and in Mobius it is on
//! Chromium's page inside the window, so Tauri's answer turns to no the moment the person types.

#[cfg(windows)]
pub use windows_front::{is, keyboard_back, watch};

/// Whether `window` is the one in front.
#[cfg(not(windows))]
pub fn is(window: &tauri::Window) -> bool {
    window.is_focused().unwrap_or(false)
}

/// Calls `told` on the main thread each time `window` comes to the front (`true`) or goes behind another (`false`).
#[cfg(not(windows))]
pub fn watch(window: &tauri::Window, told: impl Fn(bool) + Send + Sync + 'static) {
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::Focused(front) = event {
            told(*front);
        }
    });
}

#[cfg(windows)]
mod windows_front {
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::{Arc, LazyLock, Mutex, PoisonError};

    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetFocus, SetFocus};
    use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, IsChild, IsIconic, IsWindowVisible, PostMessageW, RegisterWindowMessageW, WA_INACTIVE, WM_ACTIVATE, WM_NCDESTROY,
        WM_SHOWWINDOW,
    };
    use windows::core::w;

    struct Watch {
        told: Box<dyn Fn(bool) + Send + Sync>,
        front: AtomicBool,
    }

    /// Posted by a window to itself when it is activated, stops being active, is shown or is hidden: the answer is
    /// read, and told, once Windows has finished moving the activation.
    // SAFETY: only asks Windows for a message number of our own.
    static LOOK: LazyLock<u32> = LazyLock::new(|| unsafe { RegisterWindowMessageW(w!("Mobius::Front")) });
    /// Each watch on a window is a subclass with a number of its own (the ones in cef_engine.rs are 1 and 2).
    static NEXT: AtomicUsize = AtomicUsize::new(100);
    /// Per window, the page inside it that held the keyboard when it went behind another.
    static KEYBOARD: Mutex<Option<HashMap<isize, isize>>> = Mutex::new(None);

    fn handle(window: &tauri::Window) -> Option<isize> {
        window.hwnd().ok().map(|h| h.0 as isize)
    }

    fn in_front(window: HWND) -> bool {
        // Windows can leave a window that was hidden, as into the tray, as its foreground one: nobody sees it.
        // SAFETY: these only ask Windows about a window; one that is gone is not in front.
        unsafe { GetForegroundWindow() == window && IsWindowVisible(window).as_bool() && !IsIconic(window).as_bool() }
    }

    pub fn is(window: &tauri::Window) -> bool {
        handle(window).is_some_and(|window| in_front(HWND(window as *mut _)))
    }

    pub fn watch(window: &tauri::Window, told: impl Fn(bool) + Send + Sync + 'static) {
        let Some(window_handle) = handle(window) else { return };
        let _ = window.run_on_main_thread(move || {
            let window = HWND(window_handle as *mut _);
            let watch = Arc::into_raw(Arc::new(Watch { told: Box::new(told), front: AtomicBool::new(in_front(window)) }));
            // SAFETY: on the thread that owns the window, as this needs. `changed` frees the watch with the window; if it
            // was never put in place, it is freed here.
            unsafe {
                if !SetWindowSubclass(window, Some(changed), NEXT.fetch_add(1, Ordering::Relaxed), watch as usize).as_bool() {
                    drop(Arc::from_raw(watch));
                }
            }
        });
    }

    unsafe extern "system" fn changed(window: HWND, message: u32, w: WPARAM, l: LPARAM, id: usize, data: usize) -> LRESULT {
        let watch = data as *const Watch;
        // SAFETY: `data` is the watch made in `watch`, held until the window's last message below.
        unsafe {
            if message == WM_ACTIVATE {
                if (w.0 & 0xFFFF) as u32 == WA_INACTIVE {
                    keep_keyboard(window);
                }
                let _ = PostMessageW(Some(window), *LOOK, WPARAM(0), LPARAM(0));
            } else if message == WM_SHOWWINDOW {
                let _ = PostMessageW(Some(window), *LOOK, WPARAM(0), LPARAM(0));
            } else if message == *LOOK {
                // Held for the call: what is told may close the window, and that lets go of the watch.
                Arc::increment_strong_count(watch);
                let watch = Arc::from_raw(watch);
                let front = in_front(window);
                if watch.front.swap(front, Ordering::SeqCst) != front {
                    (watch.told)(front);
                }
            } else if message == WM_NCDESTROY {
                let _ = RemoveWindowSubclass(window, Some(changed), id);
                drop(Arc::from_raw(watch));
                if let Some(kept) = KEYBOARD.lock().unwrap_or_else(PoisonError::into_inner).as_mut() {
                    kept.remove(&(window.0 as isize));
                }
            }
            DefSubclassProc(window, message, w, l)
        }
    }

    /// Notes which page inside `window` has the keyboard. Windows says a window goes behind before it takes it away.
    fn keep_keyboard(window: HWND) {
        // SAFETY: both only ask Windows about windows.
        let page = unsafe { Some(GetFocus()).filter(|page| IsChild(window, *page).as_bool()) };
        let mut kept = KEYBOARD.lock().unwrap_or_else(PoisonError::into_inner);
        let kept = kept.get_or_insert_default();
        match page {
            Some(page) => kept.insert(window.0 as isize, page.0 as isize),
            None => kept.remove(&(window.0 as isize)),
        };
    }

    /// `window` came to the front: the page inside it that had the keyboard gets it back, so a web page someone was
    /// typing in still has it after Alt+Tab. `false` when there is none, and the caller chooses.
    pub fn keyboard_back(window: &tauri::Window) -> bool {
        let Some(window) = handle(window) else { return false };
        let page = KEYBOARD.lock().unwrap_or_else(PoisonError::into_inner).as_ref().and_then(|kept| kept.get(&window).copied());
        let window = HWND(window as *mut _);
        // SAFETY: only asks Windows about windows, then moves the keyboard to one that is still inside this one.
        unsafe {
            if IsChild(window, GetFocus()).as_bool() {
                return true;
            }
            let Some(page) = page.map(|page| HWND(page as *mut _)) else { return false };
            IsChild(window, page).as_bool() && IsWindowVisible(page).as_bool() && SetFocus(Some(page)).is_ok()
        }
    }
}
