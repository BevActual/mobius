//! The system's own windows for choosing a file or folder, and for saying where one goes.
//!
//! macOS and GTK want them opened on the main thread; the answer is waited for on the thread that asked, so Mobius goes
//! on meanwhile. Never ask from the main thread: it would wait for itself.
use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::mpsc;
use std::sync::{Arc, Condvar, Mutex};
use std::task::{Context, Poll, Wake, Waker};

use rfd::{AsyncFileDialog, FileHandle};

type Answer = Pin<Box<dyn Future<Output = Option<FileHandle>> + Send>>;

/// Opens the window `open` makes on the main thread (`on_main` runs work there) and waits for the person. `None` when
/// they chose nothing.
pub fn ask(on_main: impl FnOnce(Box<dyn FnOnce() + Send>), open: impl FnOnce(AsyncFileDialog) -> Answer + Send + 'static) -> Option<PathBuf> {
    let (tell, opened) = mpsc::channel();
    on_main(Box::new(move || {
        let _ = tell.send(open(AsyncFileDialog::new().set_can_create_directories(true)));
    }));
    wait(opened.recv().ok()?).map(|file| file.path().to_path_buf())
}

/// The dialog over one of Mobius's windows: Windows keeps it before that window, which waits for it. Without, a click on
/// Mobius hides the box behind it, and the next press of the same button opens a second one.
#[cfg(windows)]
pub fn over(dialog: AsyncFileDialog, window: isize) -> AsyncFileDialog {
    use raw_window_handle::{DisplayHandle, HandleError, HasDisplayHandle, HasWindowHandle, RawWindowHandle, Win32WindowHandle, WindowHandle};
    struct Over(std::num::NonZeroIsize);
    impl HasWindowHandle for Over {
        fn window_handle(&self) -> Result<WindowHandle<'_>, HandleError> {
            // SAFETY: only the number is read, and handed to Windows, which refuses one whose window has gone.
            Ok(unsafe { WindowHandle::borrow_raw(RawWindowHandle::Win32(Win32WindowHandle::new(self.0))) })
        }
    }
    impl HasDisplayHandle for Over {
        fn display_handle(&self) -> Result<DisplayHandle<'_>, HandleError> {
            Ok(DisplayHandle::windows())
        }
    }
    match std::num::NonZeroIsize::new(window) {
        Some(window) => dialog.set_parent(&Over(window)),
        None => dialog,
    }
}

struct Rung(Mutex<bool>, Condvar);

impl Wake for Rung {
    fn wake(self: Arc<Self>) {
        *self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = true;
        self.1.notify_one();
    }
}

/// Waits for one answer on this thread, whichever thread that is: some callers are inside the background runtime, which
/// refuses to be waited on from within.
fn wait<T>(mut answer: Pin<Box<dyn Future<Output = T> + Send>>) -> T {
    let bell = Arc::new(Rung(Mutex::new(false), Condvar::new()));
    let waker = Waker::from(bell.clone());
    loop {
        if let Poll::Ready(value) = answer.as_mut().poll(&mut Context::from_waker(&waker)) {
            return value;
        }
        let mut rung = bell.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        while !*rung {
            rung = bell.1.wait(rung).unwrap_or_else(std::sync::PoisonError::into_inner);
        }
        *rung = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_answer_that_comes_later_from_another_thread_is_waited_for() {
        let (send, receive) = tokio::sync::oneshot::channel();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(30));
            let _ = send.send(7);
        });
        assert_eq!(wait(Box::pin(receive)), Ok(7));
    }

    #[test]
    fn a_main_thread_that_has_gone_is_no_answer() {
        assert_eq!(ask(drop, |dialog| Box::pin(dialog.pick_file())), None);
    }
}
