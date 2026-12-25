//! What the person was doing in the program the floating Mobius opens over (docs/design/floating-mobius.md): the words
//! they had selected, which go with what they ask, and whether they were in a box an answer can be put into.
//!
//! Looked at only as the field opens, and only with "Let Mobius use this computer" on, as pointing is. A password field
//! is never read or written, nor is one that shows its letters or is named like one (`mobius_host::computer_use::computer::secret`);
//! what such a field holds is taken out of a selection that runs over it. Nothing leaves this computer until the person
//! asks something with it still attached, and it is forgotten when the field opens again.
//!
//! Insert puts an answer where the person was typing and never sends it: a line break typed as Enter would send a
//! message in most chats, so words with one are pasted.

use serde_json::{Value, json};

/// The most selected words taken along, as an attachment may carry (packages/shared/src/context.ts).
#[cfg(any(windows, test))]
const MOST: usize = 20_000;

/// Whether words can be typed key by key. A line break or a tab would press Enter or move on, so those are pasted.
#[cfg(any(windows, test))]
fn typed_safely(text: &str) -> bool {
    !text.chars().any(char::is_control)
}

/// A command window runs a pasted line at its line break, so only one plain line is put in one.
#[cfg(any(windows, test))]
fn runs_what_it_is_given(app: &str) -> bool {
    let app = app.to_lowercase();
    ["terminal", "command prompt", "cmd", "powershell", "pwsh", "conhost", "wezterm", "alacritty", "mintty", "putty", "bash", "wsl"].iter().any(|name| app.contains(name))
}

/// Cut to what an attachment may carry, counted as JavaScript counts.
#[cfg(any(windows, test))]
fn cut(text: &str) -> String {
    let mut units = 0;
    text.chars()
        .take_while(|c| {
            units += c.len_utf16();
            units <= MOST
        })
        .collect()
}

/// The words between the marks a plain text box gives: where the selection starts and ends, 16 bits each. A box too
/// long for that says -1.
#[cfg(any(windows, test))]
fn between(text: &[u16], marks: usize) -> Option<String> {
    let marks = marks as u32;
    if marks == u32::MAX || text.len() > 0xFFFF {
        return None;
    }
    let (from, to) = ((marks & 0xFFFF) as usize, (marks >> 16) as usize);
    text.get(from..to).filter(|words| !words.is_empty()).map(String::from_utf16_lossy)
}

/// The words without what the password fields among them hold.
#[cfg(any(windows, test))]
fn without(words: String, secrets: &[String]) -> String {
    secrets.iter().map(|s| s.trim()).filter(|s| !s.is_empty()).fold(words, |words, secret| words.replace(secret, "•••"))
}

fn failed(message: &str) -> Value {
    json!({ "ok": false, "error": message })
}

#[cfg(windows)]
pub use on_windows::{insert, note, noted};

/// Only Windows is asked so far: elsewhere nothing is seen and nothing can be put in.
#[cfg(not(windows))]
pub fn note(_allowed: bool) {}

#[cfg(not(windows))]
pub fn noted() -> Value {
    Value::Null
}

#[cfg(not(windows))]
pub fn insert(_text: &str) -> Value {
    failed("Mobius can't put words into other programs on this system yet.")
}

#[cfg(windows)]
mod on_windows {
    use std::sync::mpsc::channel;
    use std::sync::{Mutex, PoisonError};
    use std::time::{Duration, Instant};

    use serde_json::{Value, json};
    use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::Accessibility::{
        IUIAutomation, IUIAutomationCacheRequest, IUIAutomationElement, IUIAutomationTextPattern, IUIAutomationTextRange, IUIAutomationValuePattern, TreeScope_Subtree, UIA_ComboBoxControlTypeId, UIA_ControlTypePropertyId,
        UIA_EditControlTypeId, UIA_TextPatternId, UIA_ValuePatternId,
    };
    use windows::Win32::UI::WindowsAndMessaging::{RealGetWindowClassW, SMTO_ABORTIFHUNG, SendMessageTimeoutW, WM_GETTEXT, WM_GETTEXTLENGTH};

    use super::{cut, failed, runs_what_it_is_given, typed_safely, without};
    use crate::computer::win::{automation, by_chromium, cache_request, control_of, described, hwnd, in_front};

    /// The program they were in, and what was there.
    #[derive(Clone)]
    struct Here {
        window: u64,
        app: String,
        title: String,
        /// The words they had selected.
        selected: String,
        /// They were in a box that takes words.
        writes: bool,
    }

    /// Asks a plain text box where its selection starts and ends.
    const EM_GETSEL: u32 = 0x00B0;

    static HERE: Mutex<Option<Here>> = Mutex::new(None);
    /// The field waits no longer than this for a program slow to answer: it then opens knowing nothing.
    const WAIT: Duration = Duration::from_millis(350);
    /// How long a browser asked for the first time gets to say what its page holds.
    const WAKES: Duration = Duration::from_millis(250);

    /// What has the keyboard.
    struct Held {
        selected: String,
        writes: bool,
        /// Nothing in it yet: a browser that has only just been asked.
        empty: bool,
    }

    fn here() -> std::sync::MutexGuard<'static, Option<Here>> {
        HERE.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Remembers what the person is doing, before the field takes the keyboard. `allowed` is their own setting.
    pub fn note(allowed: bool) {
        *here() = None;
        if !allowed {
            return;
        }
        let (say, hear) = channel();
        std::thread::spawn(move || {
            let _ = say.send(look());
        });
        // Why nothing was seen, never what was.
        match hear.recv_timeout(WAIT) {
            Ok(Ok(seen)) => *here() = Some(seen),
            Ok(Err(why)) => eprintln!("[float] nothing seen in the program in front: {why}"),
            Err(_) => eprintln!("[float] nothing seen in the program in front: it did not answer in time"),
        }
    }

    /// What it remembered, for the page.
    pub fn noted() -> Value {
        here().as_ref().map_or(Value::Null, |h| json!({ "app": h.app, "title": h.title, "selected": h.selected, "writes": h.writes }))
    }

    /// The window in front and what has the keyboard in it, or why that is not looked at.
    ///
    /// Its key is answered on the main thread, which waits for this: nothing here may ask anything of a window of
    /// Mobius's own, which would wait for that thread in turn.
    fn look() -> Result<Here, &'static str> {
        let started = Instant::now();
        let window = in_front().filter(|w| !w.minimized).ok_or("no other program's window is in front")?;
        let chromium = by_chromium(hwnd(window.id));
        let held = loop {
            let held = in_hand(window.id);
            let asleep = chromium && held.as_ref().is_ok_and(|h| h.empty);
            if !asleep || started.elapsed() >= WAKES {
                break held?;
            }
            std::thread::sleep(Duration::from_millis(25));
        };
        Ok(Here { window: window.id, app: window.app, title: window.title, selected: held.selected, writes: held.writes })
    }

    /// The words selected in what has the keyboard, and whether it takes words. Refused for a password field.
    fn in_hand(window: u64) -> Result<Held, &'static str> {
        let automation = automation().map_err(|_| "UI Automation did not start")?;
        let cache = cache_request(&automation).map_err(|_| "UI Automation did not start")?;
        // SAFETY: COM calls on objects owned here.
        unsafe {
            let element = automation.GetFocusedElementBuildCache(&cache).map_err(|_| "it did not say what has the keyboard")?;
            let pid = element.CurrentProcessId().ok().and_then(|pid| u32::try_from(pid).ok()).unwrap_or(0);
            if pid == 0 || pid != crate::computer_act::window_pid(window) {
                return Err("what has the keyboard belongs to another program");
            }
            // Asked before anything in it is: an element that does not say whether it is a password field is left alone.
            if element.CachedIsPassword().map_err(|_| "it did not say whether this is a password field")?.as_bool() {
                return Err("a password field");
            }
            let control = control_of(&element, 1).ok_or("what has the keyboard is out of view")?;
            let read_only = element.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId).and_then(|value| value.CurrentIsReadOnly()).is_ok_and(|r| r.as_bool());
            // A web page as a whole says it is read only; a word processor's page does not. A page may have any title.
            let page = control.role == "document" && read_only;
            if !page && mobius_host::computer_use::computer::secret(&control) {
                return Err("a password field");
            }
            let text = element.GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId).ok();
            let ranges = text.as_ref().map(|text| selected_in(text).unwrap_or_default()).unwrap_or_default();
            let mut words = Vec::new();
            for range in &ranges {
                let said = range.GetText(super::MOST as i32).map(|t| t.to_string()).unwrap_or_default();
                if page && !said.is_empty() {
                    let secrets = secrets_in(&automation, &cache, &range.GetEnclosingElement().unwrap_or_else(|_| element.clone())).map_err(|_| "its password fields could not be told")?;
                    words.push(without(said, &secrets));
                } else {
                    words.push(said);
                }
            }
            let mut selected = words.join("\n");
            if selected.is_empty() {
                selected = element.CurrentNativeWindowHandle().ok().and_then(in_plain_box).unwrap_or_default();
            }
            let blank = || text.as_ref().and_then(|text| text.DocumentRange().and_then(|all| all.GetText(1)).ok()).is_none_or(|first| first.is_empty());
            let empty = selected.is_empty() && matches!(control.role.as_str(), "document" | "pane" | "window") && blank();
            let writes = control.enabled && matches!(control.role.as_str(), "edit" | "combo box" | "document") && !read_only;
            Ok(Held { selected: cut(selected.trim()), writes, empty })
        }
    }

    fn selected_in(text: &IUIAutomationTextPattern) -> windows::core::Result<Vec<IUIAutomationTextRange>> {
        // SAFETY: COM calls on a live object.
        unsafe {
            let ranges = text.GetSelection()?;
            (0..ranges.Length()?).map(|i| ranges.GetElement(i)).collect()
        }
    }

    /// What the password fields that show their letters hold, in the part of a page a selection lies in.
    fn secrets_in(automation: &IUIAutomation, cache: &IUIAutomationCacheRequest, part: &IUIAutomationElement) -> windows::core::Result<Vec<String>> {
        // SAFETY: COM calls on live objects.
        unsafe {
            let kind = |id: i32| automation.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(id));
            let fields = automation.CreateOrCondition(&kind(UIA_EditControlTypeId.0)?, &kind(UIA_ComboBoxControlTypeId.0)?)?;
            let found = part.FindAllBuildCache(TreeScope_Subtree, &fields, cache)?;
            let mut secrets = Vec::new();
            for i in 0..found.Length()? {
                let control = described(&found.GetElement(i)?, 0);
                if mobius_host::computer_use::computer::secret(&control) {
                    secrets.extend(control.value);
                }
            }
            Ok(secrets)
        }
    }

    /// The words selected in one of Windows' own plain text boxes, asked of the box itself: older programs' boxes don't
    /// tell UI Automation. The caller has seen that it is not a password field, and Windows refuses those too.
    fn in_plain_box(window: HWND) -> Option<String> {
        let mut class = [0u16; 32];
        // SAFETY: plain messages to a window, each given up on after a moment; Windows copies the text over into `held`,
        // which is as long as the message says and outlives the call.
        unsafe {
            let named = RealGetWindowClassW(window, &mut class) as usize;
            if !String::from_utf16_lossy(&class[..named]).eq_ignore_ascii_case("Edit") {
                return None;
            }
            let ask = |message: u32, wide: usize, long: isize| {
                let mut answer = 0usize;
                let sent = SendMessageTimeoutW(window, message, WPARAM(wide), LPARAM(long), SMTO_ABORTIFHUNG, 60, Some(&raw mut answer));
                (sent.0 != 0).then_some(answer)
            };
            let length = ask(WM_GETTEXTLENGTH, 0, 0)?;
            let marks = ask(EM_GETSEL, 0, 0)?;
            let mut held = vec![0u16; length + 1];
            let got = ask(WM_GETTEXT, held.len(), held.as_mut_ptr() as isize)?;
            super::between(held.get(..got)?, marks)
        }
    }

    /// Puts `text` where the person was typing: their program comes forward, what has the keyboard there is looked at
    /// again, and only a box that takes words, and is not a password field, gets them. The floating Mobius is put away
    /// by then. Enter is never pressed.
    pub fn insert(text: &str) -> Value {
        match put(text.trim()) {
            Ok(()) => json!({ "ok": true }),
            Err(why) => failed(&why),
        }
    }

    fn put(text: &str) -> Result<(), String> {
        const NO_BOX: &str = "Click where it should go, then open Mobius again and press Insert. Copy works too.";
        let Some(Here { window, app, writes: true, .. }) = here().clone() else { return Err(NO_BOX.into()) };
        if text.is_empty() {
            return Err("There is nothing to put in.".into());
        }
        let typed = typed_safely(text);
        if !typed && runs_what_it_is_given(&app) {
            return Err(format!("{app} would run each line of this. Copy it and paste it there yourself."));
        }
        crate::computer_act::to_front(window)?;
        if !in_hand(window).is_ok_and(|held| held.writes) {
            return Err(NO_BOX.into());
        }
        if typed { crate::computer_act::write(window, text) } else { paste(window, text) }
    }

    /// Pastes the words and gives the clipboard back what it held (words or a picture; anything else can't be read back,
    /// so the clipboard is then left holding these words).
    fn paste(window: u64, text: &str) -> Result<(), String> {
        use arboard::SetExtWindows;
        const TAKEN: &str = "Another program is using the clipboard. Try again.";
        let mut clipboard = arboard::Clipboard::new().map_err(|_| TAKEN.to_owned())?;
        let words = clipboard.get_text().ok();
        let picture = if words.is_none() { clipboard.get_image().ok() } else { None };
        clipboard.set().exclude_from_history().exclude_from_cloud().exclude_from_monitoring().text(text.to_owned()).map_err(|_| TAKEN.to_owned())?;
        let done = crate::computer_act::paste(window);
        // The program reads the clipboard when it gets to the key, a moment later.
        std::thread::sleep(Duration::from_millis(400));
        if let Some(words) = words {
            let _ = clipboard.set().exclude_from_history().exclude_from_cloud().exclude_from_monitoring().text(words);
        } else if let Some(picture) = picture {
            let _ = clipboard.set_image(picture);
        }
        done
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_selection_over_a_password_that_shows_goes_without_it() {
        assert_eq!(without("Name Sam Password hunter2 Sign in".into(), &["hunter2".into()]), "Name Sam Password ••• Sign in");
        assert_eq!(without("Nothing to hide".into(), &["".into(), " ".into()]), "Nothing to hide");
    }

    #[test]
    fn words_with_a_line_break_are_never_typed_key_by_key() {
        assert!(typed_safely("Monday at 8:40 works. “Dock 2”, ok?"));
        assert!(!typed_safely("Hi Priya,\nMonday works."));
        assert!(!typed_safely("a\tb"));
        assert!(!typed_safely("a\r\nb"));
    }

    #[test]
    fn a_command_window_is_told_from_other_programs() {
        for app in ["Windows Terminal", "WindowsTerminal", "Command Prompt", "Windows PowerShell", "pwsh"] {
            assert!(runs_what_it_is_given(app), "{app}");
        }
        for app in ["Microsoft Edge", "Word", "Slack", "Notepad"] {
            assert!(!runs_what_it_is_given(app), "{app}");
        }
    }

    #[test]
    fn a_plain_box_gives_the_words_between_its_marks() {
        let text: Vec<u16> = "Monday works".encode_utf16().collect();
        assert_eq!(between(&text, 6 << 16).as_deref(), Some("Monday"));
        assert_eq!(between(&text, (12 << 16) | 7).as_deref(), Some("works"));
        assert_eq!(between(&text, (3 << 16) | 3), None);
        assert_eq!(between(&text, (99 << 16) | 3), None);
        assert_eq!(between(&text, u32::MAX as usize), None);
    }

    #[test]
    fn a_long_selection_is_cut_to_what_goes_with_a_message() {
        assert_eq!(cut("short"), "short");
        assert_eq!(cut(&"a".repeat(MOST + 5)).len(), MOST);
        assert_eq!(cut(&"😀".repeat(MOST)).encode_utf16().count(), MOST);
    }
}
