//! Whether Chromium, which draws Mobius's windows and web pages on Windows, can start here, and what a person gets when
//! it can't. A damaged part of it (its ICU data, say) ends the whole program the moment it starts, with nothing to
//! catch. So each start is counted in a file until the window's page is up; after `TRIES` in a row that never got there,
//! the next start says so before it touches Chromium, and offers a newer Mobius when there is one. A start that fails in
//! a way Mobius can see gets the same message at once. Another version of Mobius begins its count afresh.
#![cfg_attr(not(windows), allow(dead_code))]

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// In the profile's folder: how many starts in a row never got ready, and the version of Mobius they were.
const FILE: &str = "chromium-starts";
/// Starts in a row that never got ready before Mobius says so instead of trying again.
const TRIES: u32 = 2;
/// What versions up to 0.1.44 kept about the choice between Chromium and the system web view (WebView2).
const OLD: [&str; 4] = ["ui-engine", "ui-engine-fallback", "ui-engine-starts", "chromium/mobius-starts"];

static COUNTED: OnceLock<PathBuf> = OnceLock::new();

/// Whether Chromium kept failing to bring up this version of Mobius. When it did not, this start is counted.
pub fn keeps_failing(data: &Path, version: &str) -> bool {
    for old in OLD {
        let _ = std::fs::remove_file(data.join(old));
    }
    let file = data.join(FILE);
    let text = std::fs::read_to_string(&file).unwrap_or_default();
    let failed = text.trim().split_once(' ').filter(|(_, of)| *of == version).and_then(|(count, _)| count.parse::<u32>().ok()).unwrap_or(0);
    if failed >= TRIES {
        return true;
    }
    let _ = std::fs::write(&file, format!("{} {version}", failed + 1));
    let _ = COUNTED.set(file);
    false
}

/// The window's page is up: this start does not count as a failure.
pub fn ready() {
    if let Some(file) = COUNTED.get() {
        forget(file);
    }
}

fn forget(file: &Path) {
    let _ = std::fs::remove_file(file);
}

/// What the message says, and what its buttons do.
#[derive(Debug, PartialEq, Eq)]
struct Words {
    text: String,
    /// Yes installs the newer version, No tries again, Cancel quits; otherwise Retry and Cancel.
    update: bool,
}

/// `newer` is the version there is to install; `problem` is why installing it just failed.
fn words(newer: Option<&str>, problem: Option<&str>) -> Words {
    let what = match problem {
        Some(problem) => format!("The update could not be installed: {problem}"),
        None => "Mobius could not open its window. Chromium, the part of Mobius that draws it, did not start.\n\nYour files and conversations are still there.".to_owned(),
    };
    match newer {
        Some(version) => Words {
            text: format!("{what}\n\nMobius {version} is available and may fix this. Install it now? The download can take a few minutes, and Mobius then opens by itself.\n\nYes: install it\nNo: try again without it\nCancel: quit Mobius"),
            update: true,
        },
        None => Words {
            text: format!("{what}\n\nTry again. If this keeps happening, restart the computer, or install Mobius again from github.com/BevActual/mobius/releases, which keeps everything you have in it."),
            update: false,
        },
    }
}

/// Says Mobius can't open its window and does what the person chooses: install a newer version, try again, or quit.
/// On a thread of its own, so the rest of Mobius (the installer asking it to quit, too) still gets answers.
#[cfg(windows)]
pub fn say_it_failed(app: &tauri::AppHandle, data: &Path) {
    use crate::update_feed;
    use windows::Win32::UI::WindowsAndMessaging::{IDNO, IDRETRY, IDYES, MB_ICONWARNING, MB_RETRYCANCEL, MB_SETFOREGROUND, MB_TOPMOST, MB_YESNOCANCEL, MessageBoxW};
    use windows::core::{HSTRING, w};
    eprintln!("[window] Chromium could not start; saying so");
    let (app, count) = (app.clone(), data.join(FILE));
    std::thread::spawn(move || {
        let newer = crate::updater::newer(&app.package_info().version.to_string());
        let mut problem = None;
        loop {
            let words = words(newer.as_ref().map(|u| u.version.as_str()), problem.as_deref());
            let buttons = if words.update { MB_YESNOCANCEL } else { MB_RETRYCANCEL };
            // SAFETY: a message box with no owner; both texts outlive the call.
            let chosen = unsafe { MessageBoxW(None, &HSTRING::from(words.text), w!("Mobius"), buttons | MB_ICONWARNING | MB_SETFOREGROUND | MB_TOPMOST) };
            if chosen == IDYES && let Some(update) = newer.clone() {
                // The installer starts the new version once this one has ended; coming back here means it was not started.
                match update.download(&update_feed::waiting_place(false), update_feed::KEY, |_, _| {}).and_then(|here| here.start(update_feed::KEY)) {
                    Ok(()) => std::process::exit(0),
                    Err(e) => problem = Some(e),
                }
                continue;
            }
            if chosen == IDNO || chosen == IDRETRY {
                let _ = std::fs::remove_file(&count);
                app.restart();
            }
            app.exit(0);
            return;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starts_that_never_got_ready_stop_it_until_another_version() {
        let dir = tempfile::tempdir().unwrap();
        for _ in 0..TRIES {
            assert!(!keeps_failing(dir.path(), "0.1.45"));
        }
        assert!(keeps_failing(dir.path(), "0.1.45"));
        assert!(keeps_failing(dir.path(), "0.1.45"), "until the person tries again");
        assert!(!keeps_failing(dir.path(), "0.1.46"));
        std::fs::remove_file(dir.path().join(FILE)).unwrap();
        assert!(!keeps_failing(dir.path(), "0.1.45"), "trying again clears the count");
    }

    #[test]
    fn a_start_that_got_ready_does_not_count() {
        let dir = tempfile::tempdir().unwrap();
        for _ in 0..TRIES * 2 {
            assert!(!keeps_failing(dir.path(), "0.1.45"));
            // What `ready` does, on this test's own folder: the one `ready` knows may be another test's.
            forget(&dir.path().join(FILE));
        }
    }

    #[test]
    fn an_old_choice_of_the_system_web_view_is_forgotten() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("ui-engine"), "webview").unwrap();
        std::fs::write(dir.path().join("ui-engine-fallback"), "failed").unwrap();
        assert!(!keeps_failing(dir.path(), "0.1.45"));
        assert!(!dir.path().join("ui-engine").exists() && !dir.path().join("ui-engine-fallback").exists());
    }

    #[test]
    fn the_message_offers_a_newer_version_only_when_there_is_one() {
        let plain = words(None, None);
        assert!(!plain.update && plain.text.contains("Try again") && plain.text.contains("releases"));
        let newer = words(Some("0.1.46"), None);
        assert!(newer.update && newer.text.contains("Mobius 0.1.46") && newer.text.contains("No: try again"));
        let failed = words(Some("0.1.46"), Some("no connection"));
        assert!(failed.update && failed.text.starts_with("The update could not be installed: no connection"));
    }
}
