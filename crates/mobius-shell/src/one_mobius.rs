//! One Mobius at a time. Started again, Mobius hands what it was started with (a link, a file, `--quit` from the
//! installer) to the one that is running, and leaves.
//!
//! On Windows the names and the message are those of Tauri's single-instance plugin, which Mobius up to 0.1.55 has:
//! an installer's `--quit` must reach a running Mobius whichever of the two it is.

/// What another start was given: its arguments, the program itself first.
pub type OnStart = Box<dyn Fn(Vec<String>) + Send>;

#[cfg(windows)]
pub use on_windows::{first, let_go};

#[cfg(unix)]
pub use on_unix::{first, let_go, told};

/// The message's text: where the start was made from, then its arguments, parted by `|`. A `|` in a link is written as
/// links may write it, so the link arrives whole.
#[cfg(any(windows, test))]
fn message(from: &str, args: &[String]) -> String {
    let args = args.iter().map(|arg| if arg.starts_with("http://") || arg.starts_with("https://") { arg.replace('|', "%7C") } else { arg.clone() });
    std::iter::once(from.to_owned()).chain(args).collect::<Vec<_>>().join("|")
}

#[cfg(any(windows, test))]
fn arguments(message: &str) -> Vec<String> {
    message.split('|').skip(1).map(str::to_owned).collect()
}

#[cfg(windows)]
mod on_windows {
    use std::cell::RefCell;
    use std::path::Path;
    use std::rc::Rc;

    use windows::Win32::Foundation::{CloseHandle, ERROR_ALREADY_EXISTS, GetLastError, HANDLE, HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::DataExchange::COPYDATASTRUCT;
    use windows::Win32::System::Threading::CreateMutexW;
    use windows::Win32::UI::WindowsAndMessaging::{
        AllowSetForegroundWindow, CreateWindowExW, DefWindowProcW, DestroyWindow, FindWindowW, GetWindowThreadProcessId, RegisterClassW, SMTO_NORMAL, SendMessageTimeoutW, WM_COPYDATA, WNDCLASSW,
        WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP,
    };
    use windows::core::HSTRING;

    use super::OnStart;

    /// Marks the message as another start's.
    const ANOTHER_START: usize = 1542;
    /// How long the running Mobius may take to say it has the message: it may be busy, but never so long that a second
    /// start waits unseen for good.
    const HEAR_WITHIN_MS: u32 = 10_000;

    struct Held {
        mutex: HANDLE,
        window: HWND,
        on_start: Rc<dyn Fn(Vec<String>)>,
    }

    thread_local! {
        /// On the main thread, where the window that hears of other starts lives.
        static HELD: RefCell<Option<Held>> = const { RefCell::new(None) };
    }

    /// Whether this is the only Mobius; from then on `on_start` hears of every other start, on the main thread. When
    /// there is one already it has been told, and this one should leave. Call it on the main thread.
    pub fn first(identifier: &str, _data: &Path, on_start: OnStart) -> bool {
        let named = |end: &str| HSTRING::from(format!("{identifier}-{end}"));
        let (class, name) = (named("sic"), named("siw"));
        // SAFETY: a mutex known by name alone; the name outlives the call.
        let made = unsafe { CreateMutexW(None, true, &named("sim")) };
        // SAFETY: reads what the call just before left.
        let already = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
        let Ok(mutex) = made else { return true };
        if already {
            // SAFETY: both names outlive the call.
            let there = unsafe { FindWindowW(&class, &name) };
            if let Ok(window) = there {
                tell(window);
                return false;
            }
            // One that is only starting, or has just let go: this one starts, as it always has.
            // SAFETY: the handle made above, closed once.
            let _ = unsafe { CloseHandle(mutex) };
            return true;
        }
        let shape = WNDCLASSW { lpfnWndProc: Some(hear), lpszClassName: windows::core::PCWSTR(class.as_ptr()), ..Default::default() };
        // SAFETY: the class and its name outlive the calls; `hear` is a window procedure. The window is never shown.
        let window = unsafe {
            RegisterClassW(&shape);
            CreateWindowExW(WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW, &class, &name, WS_POPUP, 0, 0, 0, 0, None, None, None, None)
        };
        match window {
            Ok(window) => HELD.set(Some(Held { mutex, window, on_start: Rc::new(on_start) })),
            Err(e) => eprintln!("[start] other starts can't reach this one: {e}"),
        }
        true
    }

    fn tell(window: HWND) {
        let from = std::env::current_dir().unwrap_or_default();
        let mut text = super::message(&from.to_string_lossy(), &std::env::args().collect::<Vec<_>>()).into_bytes();
        text.push(0);
        let Ok(length) = u32::try_from(text.len()) else { return };
        let data = COPYDATASTRUCT { dwData: ANOTHER_START, cbData: length, lpData: text.as_mut_ptr().cast() };
        // SAFETY: `data` and `text` live until the message has been taken or given up on; Windows copies them across.
        unsafe {
            // This start may bring a window forward, having just been asked for; the running one may not. Hand that on.
            let mut process = 0;
            GetWindowThreadProcessId(window, Some(&mut process));
            if process != 0 {
                let _ = AllowSetForegroundWindow(process);
            }
            SendMessageTimeoutW(window, WM_COPYDATA, WPARAM(0), LPARAM(std::ptr::from_ref(&data) as isize), SMTO_NORMAL, HEAR_WITHIN_MS, None);
        }
    }

    unsafe extern "system" fn hear(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        if message != WM_COPYDATA {
            // SAFETY: passes on what this window was sent.
            return unsafe { DefWindowProcW(window, message, wparam, lparam) };
        }
        // SAFETY: Windows gives WM_COPYDATA a COPYDATASTRUCT that is valid until this returns.
        let Some(data) = (unsafe { (lparam.0 as *const COPYDATASTRUCT).as_ref() }) else { return LRESULT(0) };
        if data.dwData == ANOTHER_START && !data.lpData.is_null() {
            // SAFETY: lpData holds cbData bytes, copied into this process by Windows.
            let bytes = unsafe { std::slice::from_raw_parts(data.lpData.cast::<u8>(), data.cbData as usize) };
            let text = String::from_utf8_lossy(bytes.split(|b| *b == 0).next().unwrap_or_default());
            // Not called while HELD is borrowed: what it does may run other messages, and Mobius may let go in one of them.
            if let Some(on_start) = HELD.with_borrow(|held| held.as_ref().map(|held| held.on_start.clone())) {
                on_start(super::arguments(&text));
            }
        }
        LRESULT(1)
    }

    /// Mobius is leaving: the next start is the first again.
    pub fn let_go() {
        // Taken out before the window goes, as its going calls `hear`.
        if let Some(held) = HELD.take() {
            // SAFETY: the window and the mutex made in `first`, on the same thread, once.
            unsafe {
                let _ = DestroyWindow(held.window);
                let _ = CloseHandle(held.mutex);
            }
        }
    }
}

#[cfg(unix)]
mod on_unix {
    use std::io::{Read, Write};
    use std::os::unix::net::{UnixListener, UnixStream};
    use std::path::{Path, PathBuf};
    use std::sync::Mutex;
    use std::time::Duration;

    use super::OnStart;

    static SOCKET: Mutex<Option<PathBuf>> = Mutex::new(None);
    /// More than any start is given; what is longer is cut.
    const LONGEST: u64 = 1024 * 1024;

    /// Whether this is the only Mobius on `data`; from then on `on_start` hears of every other start, on a thread of its
    /// own. When there is one already it has been told, and this one should leave.
    /// Whether a Mobius runs already, and has been told what this one was started with.
    pub fn told(identifier: &str, data: &Path) -> bool {
        tell(&place(identifier, data), &std::env::args().collect::<Vec<_>>())
    }

    pub fn first(identifier: &str, data: &Path, on_start: OnStart) -> bool {
        if told(identifier, data) {
            return false;
        }
        let socket = place(identifier, data);
        // Nobody answers there: what is left is from one that ended without letting go.
        let _ = std::fs::remove_file(&socket);
        let _ = std::fs::create_dir_all(data);
        match UnixListener::bind(&socket) {
            Ok(listener) => {
                *SOCKET.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(socket);
                std::thread::spawn(move || {
                    for start in listener.incoming().flatten() {
                        let _ = start.set_read_timeout(Some(Duration::from_secs(5)));
                        let mut text = String::new();
                        if start.take(LONGEST).read_to_string(&mut text).is_ok() && !text.is_empty() {
                            on_start(text.split('\0').map(str::to_owned).collect());
                        }
                    }
                });
            }
            Err(e) => eprintln!("[start] other starts can't reach this one: {e}"),
        }
        true
    }

    /// Where a running Mobius listens: its data folder, which only this person can open. A folder too deep for a
    /// socket's name (about 100 bytes) has it in the person's runtime or temporary folder.
    fn place(identifier: &str, data: &Path) -> PathBuf {
        let here = data.join("running.sock");
        if here.as_os_str().len() <= 100 {
            return here;
        }
        std::env::var_os("XDG_RUNTIME_DIR").map_or_else(std::env::temp_dir, PathBuf::from).join(format!("{identifier}.sock"))
    }

    fn tell(socket: &Path, args: &[String]) -> bool {
        UnixStream::connect(socket).is_ok_and(|mut running| running.write_all(args.join("\0").as_bytes()).is_ok())
    }

    /// Mobius is leaving: the next start is the first again.
    pub fn let_go() {
        if let Some(socket) = SOCKET.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take() {
            let _ = std::fs::remove_file(socket);
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn a_second_start_tells_the_first_and_one_that_let_go_or_died_leaves_room() {
            let data = tempfile::tempdir().unwrap();
            let (heard, starts) = std::sync::mpsc::channel();
            let heard_too = heard.clone();
            // What a Mobius that died leaves behind: a socket nobody answers.
            drop(UnixListener::bind(place("app.test", data.path())).unwrap());
            assert!(first("app.test", data.path(), Box::new(move |args| heard.send(args).unwrap())));
            assert!(!first("app.test", data.path(), Box::new(move |args| heard_too.send(args).unwrap())));
            assert_eq!(starts.recv_timeout(Duration::from_secs(5)).unwrap(), std::env::args().collect::<Vec<_>>());
            assert!(tell(&place("app.test", data.path()), &["mobius".into(), "https://a.example/?q=a|b".into(), "two words.pdf".into()]));
            assert_eq!(starts.recv_timeout(Duration::from_secs(5)).unwrap(), ["mobius", "https://a.example/?q=a|b", "two words.pdf"]);
            let_go();
            assert!(!place("app.test", data.path()).exists());
        }

        #[test]
        fn a_deep_data_folder_still_has_a_place_to_listen() {
            assert!(place("app.test", Path::new(&format!("/{}", "deep/".repeat(40)))).as_os_str().len() <= 100);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_a_start_was_given_arrives_as_every_mobius_writes_it() {
        let args: Vec<String> = ["C:\\Mobius\\mobius-shell.exe", "--quit"].map(str::to_owned).into();
        assert_eq!(message("C:\\", &args), "C:\\|C:\\Mobius\\mobius-shell.exe|--quit");
        assert_eq!(arguments("C:\\|C:\\Mobius\\mobius-shell.exe|--quit"), args);
        // A link that holds the mark between arguments stays one link.
        assert_eq!(arguments(&message("/", &["m".into(), "https://a.example/?q=a|b".into()])), ["m", "https://a.example/?q=a%7Cb"]);
    }
}
