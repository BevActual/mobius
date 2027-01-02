//! Whether one of Mobius's windows is the one in front: the window the person is working in.
//!
//! On Windows the system is asked itself. tao answers "is the keyboard on the window?", and in Mobius it is on
//! Chromium's page inside the window, so its answer turns to no the moment the person types.

#[cfg(windows)]
pub use windows_front::{back_from, follow, hide, interface_has_keyboard, is, keyboard_back, keyboard_outside_its_page, ours, page_has_keyboard, show_behind, shows_in_front, title_row_pressed, wait_for_change, watch};

/// Whether `window` is the one in front.
#[cfg(not(windows))]
pub fn is(window: &crate::native::Window) -> bool {
    window.is_focused()
}

/// From now on, remember which windows were in front. Only Windows needs it, for `back_from`.
#[cfg(not(windows))]
pub fn follow(_app: &crate::native::App) {}

/// `leaving` are about to go: if one of them is in front, the window the person was in before comes forward. Elsewhere
/// the system sees to it.
#[cfg(not(windows))]
pub fn back_from(_leaving: &[crate::native::Window]) {}

/// Shows a window without it coming to the front.
#[cfg(not(windows))]
pub fn show_behind(window: &crate::native::Window) {
    let _ = window.show();
}

/// Hides a window shown by `show_behind`.
#[cfg(not(windows))]
pub fn hide(window: &crate::native::Window) {
    let _ = window.hide();
}

/// Calls `told` on the main thread each time `window` comes to the front (`true`) or goes behind another (`false`).
#[cfg(not(windows))]
pub fn watch(window: &crate::native::Window, told: impl Fn(bool) + Send + Sync + 'static) {
    window.on_event(move |event| {
        if let crate::native::WindowEvent::Focused(front) = event {
            told(*front);
        }
    });
}

#[cfg(windows)]
mod windows_front {
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::{Arc, Condvar, LazyLock, Mutex, PoisonError};
    use std::time::{Duration, Instant};

    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Accessibility::{HWINEVENTHOOK, SetWinEventHook};
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, GetFocus, SetFocus, VK_LBUTTON, VK_RBUTTON};
    use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        EVENT_SYSTEM_FOREGROUND, GA_ROOTOWNER, GUITHREADINFO, GetAncestor, GetForegroundWindow, GetGUIThreadInfo, GetSystemMetrics, GetWindowThreadProcessId, IsChild, IsIconic, IsWindowVisible, PostMessageW, RegisterWindowMessageW, SHOW_WINDOW_CMD, SM_SWAPBUTTON, SW_HIDE, SW_SHOWNOACTIVATE,
        SetForegroundWindow, ShowWindow, WA_INACTIVE, WINEVENT_OUTOFCONTEXT, WM_ACTIVATE, WM_NCDESTROY, WM_NCLBUTTONDOWN, WM_SHOWWINDOW,
    };
    use windows::core::w;

    /// The window that was in front before one of Mobius's opened over it. Hiding a window leaves it to Windows which one
    /// comes forward, and sometimes none does: the keyboard then stays with the hidden window.
    #[derive(Clone, Copy)]
    struct Behind(isize);

    impl Behind {
        /// Brings it forward again, if it is still there to be seen. To be called while Mobius's window is still in
        /// front: Windows lets only the program in front choose the next one.
        fn to_front(self) {
            let window = HWND(self.0 as *mut _);
            // SAFETY: asks Windows about a window, which may be gone, and to bring it forward.
            unsafe {
                if self.0 != 0 && IsWindowVisible(window).as_bool() && !IsIconic(window).as_bool() {
                    let _ = SetForegroundWindow(window);
                }
            }
        }
    }

    /// The windows that were in front, the latest last. More than one is kept, as the latest may be Windows' own
    /// switcher, or have closed since.
    static BEEN: Mutex<Vec<isize>> = Mutex::new(Vec::new());
    const BEEN_MOST: usize = 8;

    fn note(been: &mut Vec<isize>, window: isize) {
        if window == 0 {
            return;
        }
        been.retain(|w| *w != window);
        been.push(window);
        if been.len() > BEEN_MOST {
            been.remove(0);
        }
    }

    /// Another window came to the front since it was last asked.
    static CHANGED: (Mutex<bool>, Condvar) = (Mutex::new(false), Condvar::new());

    /// Waits until another window comes to the front (true), at most this long. For one thread, and after `follow`.
    pub fn wait_for_change(most: Duration) -> bool {
        let (changed, heard) = &CHANGED;
        let (mut now, _) = heard.wait_timeout_while(changed.lock().unwrap_or_else(PoisonError::into_inner), most, |changed| !*changed).unwrap_or_else(PoisonError::into_inner);
        std::mem::take(&mut *now)
    }

    /// Whether the window in front is one of Mobius's own.
    pub fn ours() -> bool {
        let mut pid = 0;
        // SAFETY: only asks Windows which window is in front, and whose it is.
        unsafe { GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut pid)) };
        pid == std::process::id()
    }

    unsafe extern "system" fn came_forward(_: HWINEVENTHOOK, _: u32, window: HWND, _: i32, _: i32, _: u32, _: u32) {
        note(&mut BEEN.lock().unwrap_or_else(PoisonError::into_inner), window.0 as isize);
        *CHANGED.0.lock().unwrap_or_else(PoisonError::into_inner) = true;
        CHANGED.1.notify_all();
    }

    /// From now on, remember which windows were in front, for `back_from`.
    pub fn follow(app: &crate::native::App) {
        static FOLLOWING: AtomicBool = AtomicBool::new(false);
        // SAFETY: only asks Windows which window is in front.
        note(&mut BEEN.lock().unwrap_or_else(PoisonError::into_inner), unsafe { GetForegroundWindow() }.0 as isize);
        if FOLLOWING.swap(true, Ordering::SeqCst) {
            return;
        }
        // On the main thread, whose messages bring the news, for as long as Mobius runs.
        let _ = app.run_on_main_thread(|| {
            // SAFETY: the callback is a plain function that lives as long as the program.
            let hook = unsafe { SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, None, Some(came_forward), 0, 0, WINEVENT_OUTOFCONTEXT) };
            if hook.is_invalid() {
                FOLLOWING.store(false, Ordering::SeqCst);
            }
        });
    }

    /// `leaving` are about to go: if one of them is in front, the window the person was in before comes forward. Left
    /// to Windows it is another of Mobius's own, or none, and what is typed next goes nowhere. Called while they are
    /// still there: Windows lets only the program in front choose the next one.
    pub fn back_from(leaving: &[crate::native::Window]) {
        let leaving: Vec<isize> = leaving.iter().filter_map(handle).collect();
        // SAFETY: only asks Windows which window is in front, and whose it is.
        let front = unsafe { GetAncestor(GetForegroundWindow(), GA_ROOTOWNER) }.0 as isize;
        if !leaving.contains(&front) {
            return;
        }
        let been = BEEN.lock().unwrap_or_else(PoisonError::into_inner).clone();
        // SAFETY: only asks Windows about windows, which may be gone.
        let there = |w: HWND| unsafe { !leaving.contains(&(GetAncestor(w, GA_ROOTOWNER).0 as isize)) && !IsIconic(w).as_bool() } && crate::computer::win::on_this_desktop(w);
        if let Some(before) = been.into_iter().rev().find(|w| there(HWND(*w as *mut _))) {
            Behind(before).to_front();
        }
    }

    /// Shows a window without it coming to the front. Asked through tao, Windows activates it whenever Mobius may
    /// choose the front window, as it may just after a key was pressed in it. tao doesn't know it is shown then, so it
    /// is hidden by `hide`.
    pub fn show_behind(window: &crate::native::Window) {
        show(window, SW_SHOWNOACTIVATE);
    }

    /// Hides a window shown by `show_behind`.
    pub fn hide(window: &crate::native::Window) {
        show(window, SW_HIDE);
    }

    fn show(window: &crate::native::Window, how: SHOW_WINDOW_CMD) {
        if let Some(window) = handle(window) {
            // SAFETY: shows or hides Mobius's own window.
            let _ = unsafe { ShowWindow(HWND(window as *mut _), how) };
        }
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
    }

    /// Mobius's interface took the keyboard, from a web page or from nowhere.
    pub fn interface_has_keyboard() {
        PAGE_BEFORE.lock().unwrap_or_else(PoisonError::into_inner).interface_took_it(Instant::now());
    }

    /// The empty part of the title row was pressed, to move the window or to come back to it. The interface draws that
    /// row, so the press took the keyboard there, where nothing is being typed in: a web page that had it gets it
    /// back, as in any browser. With `drag` the window follows the mouse from here until the button is let go of, and
    /// the page gets the keyboard after that: moving the keyboard in between ends the drag before it has begun.
    pub fn title_row_pressed(window: &crate::native::Window, drag: bool) {
        let page = PAGE_BEFORE.lock().unwrap_or_else(PoisonError::into_inner).before_this_press(Instant::now());
        if drag && button_is_down() {
            *AFTER_DRAG.lock().unwrap_or_else(PoisonError::into_inner) = page;
            return;
        }
        let (Some(page), Some(window_handle)) = (page, handle(window)) else { return };
        let _ = window.app().run_on_main_thread(move || give_keyboard(HWND(window_handle as *mut _), page));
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
                let _ = SetFocus(Some(page));
            }
        }
    }

    fn handle(window: &crate::native::Window) -> Option<isize> {
        window.hwnd()
    }

    /// `is`, for a window known by its number.
    pub fn shows_in_front(window: isize) -> bool {
        in_front(HWND(window as *mut _))
    }

    fn in_front(window: HWND) -> bool {
        // Windows can leave a window that was hidden, as into the tray, as its foreground one: nobody sees it.
        // SAFETY: these only ask Windows about a window; one that is gone is not in front.
        unsafe { GetForegroundWindow() == window && IsWindowVisible(window).as_bool() && !IsIconic(window).as_bool() }
    }

    pub fn is(window: &crate::native::Window) -> bool {
        handle(window).is_some_and(shows_in_front)
    }

    pub fn watch(window: &crate::native::Window, told: impl Fn(bool) + Send + Sync + 'static) {
        let Some(window_handle) = handle(window) else { return };
        let _ = window.app().run_on_main_thread(move || {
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
            if message == WM_NCLBUTTONDOWN {
                // Windows moves the window inside this call, and answers when the button is let go of.
                let answer = DefSubclassProc(window, message, w, l);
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
    pub fn keyboard_back(window: &crate::native::Window) -> bool {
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

    /// The keyboard is on `window` itself or on nothing, so what is typed reaches no page. Asked from any thread.
    pub fn keyboard_outside_its_page(window: &crate::native::Window) -> bool {
        let Some(window) = handle(window).map(|window| HWND(window as *mut _)) else { return false };
        let mut now = GUITHREADINFO { cbSize: size_of::<GUITHREADINFO>() as u32, ..Default::default() };
        // SAFETY: asks Windows about the thread of a window; the answer is written into a value of this frame.
        unsafe { GetGUIThreadInfo(GetWindowThreadProcessId(window, None), &mut now).is_ok() && (now.hwndFocus.is_invalid() || now.hwndFocus == window) }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn the_windows_that_were_in_front_are_kept_once_each_the_latest_last() {
            let mut been = Vec::new();
            for window in [1, 2, 0, 1, 3] {
                note(&mut been, window);
            }
            assert_eq!(been, [2, 1, 3]);
            for window in 10..30 {
                note(&mut been, window);
            }
            assert_eq!((been.len(), been.last()), (BEEN_MOST, Some(&29)));
        }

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
