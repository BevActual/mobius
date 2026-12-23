//! Whether one of Mobius's windows is the one in front: the window the person is working in.
//!
//! On Windows the system is asked itself. Tauri answers "is the keyboard on the window?", and in Mobius it is on
//! Chromium's page inside the window, so Tauri's answer turns to no the moment the person types.

#[cfg(windows)]
pub use windows_front::{Behind, holds, interface_has_keyboard, is, keyboard_back, page_has_keyboard, title_row_pressed, watch};

/// Whether `window` is the one in front.
#[cfg(not(windows))]
pub fn is(window: &tauri::Window) -> bool {
    window.is_focused().unwrap_or(false)
}

/// Whether `window`, or a window that belongs to it, is the one in front.
#[cfg(not(windows))]
pub fn holds(window: &tauri::Window) -> bool {
    is(window)
}

/// The window that was in front before one of Mobius's opened over it. Only Windows needs to be told to go back there.
#[cfg(not(windows))]
#[derive(Clone, Copy)]
pub struct Behind;

#[cfg(not(windows))]
impl Behind {
    pub fn now() -> Self {
        Self
    }

    pub fn to_front(self) {}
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
    use std::time::{Duration, Instant};

    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, GetFocus, SetFocus, VK_LBUTTON, VK_RBUTTON};
    use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        GA_ROOTOWNER, GetAncestor, GetForegroundWindow, GetSystemMetrics, IsChild, IsIconic, IsWindowVisible, PostMessageW, RegisterWindowMessageW, SM_SWAPBUTTON, SetForegroundWindow, WA_INACTIVE, WM_ACTIVATE,
        WM_NCDESTROY, WM_NCLBUTTONDOWN, WM_SHOWWINDOW,
    };
    use windows::core::w;

    /// The window that was in front before one of Mobius's opened over it. Hiding a window leaves it to Windows which one
    /// comes forward, and sometimes none does: the keyboard then stays with the hidden window.
    #[derive(Clone, Copy)]
    pub struct Behind(isize);

    impl Behind {
        pub fn now() -> Self {
            // SAFETY: only asks Windows which window is in front.
            Self(unsafe { GetForegroundWindow() }.0 as isize)
        }

        /// Brings it forward again, if it is still there to be seen. To be called while Mobius's window is still in
        /// front: Windows lets only the program in front choose the next one.
        pub fn to_front(self) {
            let window = HWND(self.0 as *mut _);
            // SAFETY: asks Windows about a window, which may be gone, and to bring it forward.
            unsafe {
                if self.0 != 0 && IsWindowVisible(window).as_bool() && !IsIconic(window).as_bool() {
                    let _ = SetForegroundWindow(window);
                }
            }
        }
    }

    fn say(what: &str) {
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
        // SAFETY: only asks.
        let (focus, front) = unsafe { (GetFocus().0 as isize, GetForegroundWindow().0 as isize) };
        eprintln!("[keys] {now} {what} focus={focus:x} front={front:x} before={:?}", PAGE_BEFORE.lock().map(|p| (p.page.map(|p| format!("{p:x}")), p.taken.map(|t| t.elapsed().as_millis()))).ok());
    }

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

    /// The web page that had the keyboard last, and when Mobius's interface took it from there.
    #[derive(Default, Clone, Copy)]
    struct PageBefore {
        page: Option<isize>,
        taken: Option<Instant>,
    }

    /// The page that gets the keyboard back when the window has been let go of.
    static AFTER_DRAG: Mutex<Option<isize>> = Mutex::new(None);
    static PAGE_BEFORE: Mutex<PageBefore> = Mutex::new(PageBefore { page: None, taken: None });
    /// A press on the title row is heard about this soon after the interface took the keyboard with it, or it took the
    /// keyboard for something else.
    const SAME_PRESS: Duration = Duration::from_secs(1);

    impl PageBefore {
        fn interface_took_it(&mut self, now: Instant) {
            self.taken = self.taken.or(Some(now));
        }

        /// The page the press just took the keyboard from.
        fn before_this_press(self, now: Instant) -> Option<isize> {
            self.page.filter(|_| self.taken.is_some_and(|taken| now.duration_since(taken) < SAME_PRESS))
        }
    }

    /// A web page took the keyboard. Told on Chromium's own thread, which has it; `page` is its window.
    pub fn page_has_keyboard(page: Option<isize>) {
        // SAFETY: only asks Windows which of this thread's windows has the keyboard.
        let holds = unsafe { GetFocus() }.0 as isize;
        *PAGE_BEFORE.lock().unwrap_or_else(PoisonError::into_inner) = PageBefore { page: Some(holds).filter(|h| *h != 0).or(page), taken: None };
        say(&format!("page has it ({page:x?})"));
    }

    /// Mobius's interface took the keyboard, from a web page or from nowhere.
    pub fn interface_has_keyboard() {
        PAGE_BEFORE.lock().unwrap_or_else(PoisonError::into_inner).interface_took_it(Instant::now());
        say("interface has it");
    }

    /// The empty part of the title row was pressed, to move the window or to come back to it. The interface draws that
    /// row, so the press took the keyboard there, where nothing is being typed in: a web page that had it gets it
    /// back, as in any browser. With `drag` the window follows the mouse from here until the button is let go of, and
    /// the page gets the keyboard after that: moving the keyboard in between ends the drag before it has begun.
    pub fn title_row_pressed(window: &tauri::Window, drag: bool) {
        let page = PAGE_BEFORE.lock().unwrap_or_else(PoisonError::into_inner).before_this_press(Instant::now());
        say(&format!("bar pressed drag={drag} down={} page={page:x?}", button_is_down()));
        if drag && button_is_down() {
            *AFTER_DRAG.lock().unwrap_or_else(PoisonError::into_inner) = page;
            return;
        }
        let (Some(page), Some(window_handle)) = (page, handle(window)) else { return };
        let _ = window.run_on_main_thread(move || give_keyboard(HWND(window_handle as *mut _), page));
    }

    fn button_is_down() -> bool {
        // SAFETY: only asks Windows about its settings and the mouse; the answer's top bit says the button is down.
        unsafe {
            let left = if GetSystemMetrics(SM_SWAPBUTTON) == 0 { VK_LBUTTON } else { VK_RBUTTON };
            GetAsyncKeyState(i32::from(left.0)) < 0
        }
    }

    fn give_keyboard(window: HWND, page: isize) {
        let page = HWND(page as *mut _);
        // SAFETY: only asks Windows about windows, then moves the keyboard to one that is still inside this one.
        unsafe {
            if IsChild(window, page).as_bool() && IsWindowVisible(page).as_bool() {
                let done = SetFocus(Some(page));
                say(&format!("gave it to {page:?}: {}", done.is_ok()));
            } else {
                say("page not there");
            }
        }
    }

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

    /// Whether Windows counts `window`, or a window that belongs to it, as the one in front, seen or not.
    pub fn holds(window: &tauri::Window) -> bool {
        // SAFETY: only asks Windows which window is in front, and whose it is.
        handle(window).is_some_and(|window| unsafe { GetAncestor(GetForegroundWindow(), GA_ROOTOWNER) } == HWND(window as *mut _))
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
                say(&format!("activate {} id {id}", w.0 & 0xFFFF));
            }
            if message == 0x0231 || message == 0x0232 || message == 0x0215 || message == 0x001F {
                say(&format!("message {message:x} l={:x}", l.0));
            }
            if message == WM_NCLBUTTONDOWN {
                say(&format!("drag begins id {id}"));
                // Windows moves the window inside this call, and answers when the button is let go of.
                let answer = DefSubclassProc(window, message, w, l);
                say("drag over");
                let page = AFTER_DRAG.lock().unwrap_or_else(PoisonError::into_inner).take();
                if let Some(page) = page {
                    give_keyboard(window, page);
                }
                return answer;
            }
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
        say("keyboard back?");
        // SAFETY: only asks Windows about windows, then moves the keyboard to one that is still inside this one.
        unsafe {
            if IsChild(window, GetFocus()).as_bool() {
                return true;
            }
            let Some(page) = page.map(|page| HWND(page as *mut _)) else { return false };
            IsChild(window, page).as_bool() && IsWindowVisible(page).as_bool() && SetFocus(Some(page)).is_ok()
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn a_press_on_the_title_row_gives_the_keyboard_back_only_to_the_page_it_took_it_from() {
            let start = Instant::now();
            let mut keys = PageBefore::default();
            keys.interface_took_it(start);
            assert_eq!(keys.before_this_press(start), None, "no page had it");
            keys = PageBefore { page: Some(7), taken: None };
            assert_eq!(keys.before_this_press(start), None, "the page still has it");
            keys.interface_took_it(start);
            assert_eq!(keys.before_this_press(start + Duration::from_millis(50)), Some(7));
            // Taken earlier, for something in the interface: a later press leaves it there.
            keys.interface_took_it(start + Duration::from_secs(5));
            assert_eq!(keys.before_this_press(start + Duration::from_secs(5)), None);
        }
    }
}
