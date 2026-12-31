//! Shortcuts that work from anywhere, through the system's own registration. A combination another program has is
//! refused.
//!
//! The registration belongs to the main thread (Windows sends its presses to a window made there, macOS asks for it), so
//! it is kept there and asked from there.
use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock, mpsc};

use global_hotkey::hotkey::HotKey;
use global_hotkey::{GlobalHotKeyEvent, GlobalHotKeyManager, HotKeyState};

type OnPress = Arc<dyn Fn() + Send + Sync>;
/// Runs work on the main thread; at once when called from it.
pub type OnMain = Box<dyn Fn(Box<dyn FnOnce() + Send>) + Send>;

thread_local! {
    static SYSTEM: RefCell<Option<GlobalHotKeyManager>> = const { RefCell::new(None) };
}

fn pressed() -> &'static Mutex<HashMap<u32, OnPress>> {
    static PRESSED: OnceLock<Mutex<HashMap<u32, OnPress>>> = OnceLock::new();
    PRESSED.get_or_init(|| {
        GlobalHotKeyEvent::set_event_handler(Some(|event: GlobalHotKeyEvent| {
            if event.state == HotKeyState::Pressed {
                // Let go of the list first: what a press does may change the shortcuts.
                let on_press = pressed().lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(&event.id).cloned();
                if let Some(on_press) = on_press {
                    on_press();
                }
            }
        }));
        Mutex::default()
    })
}

/// Asks the system on the main thread; false when it refuses or there is no main thread any more.
fn system(on_main: &OnMain, ask: impl FnOnce(&GlobalHotKeyManager) -> bool + Send + 'static) -> bool {
    let (tell, answer) = mpsc::channel();
    on_main(Box::new(move || {
        let _ = tell.send(SYSTEM.with_borrow_mut(|kept| {
            if kept.is_none() {
                *kept = GlobalHotKeyManager::new().inspect_err(|e| eprintln!("[shortcuts] none from anywhere: {e}")).ok();
            }
            kept.as_ref().is_some_and(ask)
        }));
    }));
    answer.recv().unwrap_or(false)
}

pub struct Shortcuts {
    pub on_main: OnMain,
}

impl mobius_host::quick_entry::Registrar for Shortcuts {
    fn register(&mut self, accelerator: &str, on_press: OnPress) -> bool {
        let Ok(key) = accelerator.parse::<HotKey>() else { return false };
        if !system(&self.on_main, move |keys| keys.register(key).is_ok()) {
            return false;
        }
        pressed().lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(key.id(), on_press);
        true
    }

    fn unregister(&mut self, accelerator: &str) {
        let Ok(key) = accelerator.parse::<HotKey>() else { return };
        system(&self.on_main, move |keys| keys.unregister(key).is_ok());
        pressed().lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(&key.id());
    }
}
