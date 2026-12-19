//! Mobius as the default browser (docs/design/main-browser.md, piece 1): links from other programs open as tabs.
//!
//! Windows lets a program register as a browser but only the person can choose it, in Settings › Default apps. So
//! "Make Mobius your default browser" registers Mobius for this user (no admin needed: HKCU) and opens that page at
//! Mobius. A link opened while Mobius runs reaches it through the single-instance hand-over; one that starts Mobius
//! waits here until the window asks for it.

use std::sync::Mutex;

/// Links that started Mobius, kept until the window takes them.
static WAITING: Mutex<Vec<String>> = Mutex::new(Vec::new());

/// The web addresses and pages among a program's arguments (the first is the program itself): http(s) links as they
/// are, and .htm/.html/.pdf/.svg files that exist as file:/// links.
pub fn links_in(args: &[String]) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter_map(|arg| {
            let arg = arg.trim();
            let lower = arg.to_ascii_lowercase();
            if (lower.starts_with("https://") || lower.starts_with("http://")) && arg.len() <= 8 * 1024 {
                return Some(arg.to_owned());
            }
            if lower.starts_with('-') {
                return None;
            }
            let path = std::path::Path::new(arg);
            let page = path.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase);
            if matches!(page.as_deref(), Some("htm" | "html" | "pdf" | "svg")) && path.is_file() {
                let full = std::fs::canonicalize(path).ok()?;
                return Some(file_link(&full));
            }
            None
        })
        .collect()
}

/// A file:/// link for a full path, with what a link can't hold escaped.
fn file_link(path: &std::path::Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    let text = text.strip_prefix("//?/").unwrap_or(&text);
    let mut out = String::from("file:///");
    for byte in text.trim_start_matches('/').bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'/' | b':' | b'-' | b'_' | b'.' | b'~' => out.push(byte as char),
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// Keeps the links this start was given, for the window to take.
pub fn keep_start_links(args: &[String]) {
    let links = links_in(args);
    if !links.is_empty() {
        WAITING.lock().unwrap_or_else(std::sync::PoisonError::into_inner).extend(links);
    }
}

/// The links waiting from the start, once.
pub fn take_links() -> Vec<String> {
    std::mem::take(&mut *WAITING.lock().unwrap_or_else(std::sync::PoisonError::into_inner))
}

#[cfg(windows)]
mod imp {
    use windows::Win32::System::Registry::{HKEY, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ, RegGetValueW, RegSetKeyValueW};
    use windows::core::{HSTRING, PCWSTR};

    pub const AVAILABLE: bool = true;
    /// The name Windows lists Mobius under in Default apps.
    const NAME: &str = "Mobius";
    const PROG_ID: &str = "MobiusHTML";
    const CAPABILITIES: &str = "Software\\Clients\\StartMenuInternet\\Mobius\\Capabilities";

    fn set(root: HKEY, key: &str, name: Option<&str>, value: &str) -> Result<(), String> {
        let (key_w, value_w) = (HSTRING::from(key), HSTRING::from(value));
        let name_w = name.map(HSTRING::from);
        let bytes = u32::try_from((value_w.len() + 1) * 2).map_err(|_| "Too long for the registry.".to_owned())?;
        // SAFETY: wide strings with their ending zero; `bytes` is the value's length as REG_SZ asks.
        let done = unsafe {
            RegSetKeyValueW(root, &key_w, name_w.as_ref().map_or(PCWSTR::null(), |n| PCWSTR(n.as_ptr())), REG_SZ.0, Some(value_w.as_ptr().cast()), bytes)
        };
        if done.is_ok() { Ok(()) } else { Err(format!("Windows would not register Mobius as a browser ({})", done.0)) }
    }

    /// Registers Mobius as a browser for this user: a ProgID that opens links in it, its capabilities, and its entry in
    /// RegisteredApplications, which is what Default apps lists.
    pub fn register() -> Result<(), String> {
        let exe = std::env::current_exe().map_err(|e| format!("Mobius could not find itself: {e}"))?;
        let exe = exe.display().to_string();
        let open = format!("\"{exe}\" \"%1\"");
        let classes = format!("Software\\Classes\\{PROG_ID}");
        set(HKEY_CURRENT_USER, &classes, None, "Mobius web page")?;
        set(HKEY_CURRENT_USER, &format!("{classes}\\DefaultIcon"), None, &format!("{exe},0"))?;
        set(HKEY_CURRENT_USER, &format!("{classes}\\shell\\open\\command"), None, &open)?;
        let client = "Software\\Clients\\StartMenuInternet\\Mobius";
        set(HKEY_CURRENT_USER, client, None, NAME)?;
        set(HKEY_CURRENT_USER, &format!("{client}\\shell\\open\\command"), None, &format!("\"{exe}\""))?;
        set(HKEY_CURRENT_USER, CAPABILITIES, Some("ApplicationName"), NAME)?;
        set(HKEY_CURRENT_USER, CAPABILITIES, Some("ApplicationDescription"), "Every app. One agent. Web pages are one kind of tab.")?;
        set(HKEY_CURRENT_USER, CAPABILITIES, Some("ApplicationIcon"), &format!("{exe},0"))?;
        for scheme in ["http", "https"] {
            set(HKEY_CURRENT_USER, &format!("{CAPABILITIES}\\URLAssociations"), Some(scheme), PROG_ID)?;
        }
        for ext in [".htm", ".html", ".pdf", ".svg"] {
            set(HKEY_CURRENT_USER, &format!("{CAPABILITIES}\\FileAssociations"), Some(ext), PROG_ID)?;
        }
        set(HKEY_CURRENT_USER, "Software\\RegisteredApplications", Some(NAME), CAPABILITIES)
    }

    /// Whether the person chose Mobius for https links.
    pub fn is_default() -> bool {
        let mut buffer = [0u16; 128];
        let mut bytes = u32::try_from(buffer.len() * 2).unwrap_or(0);
        let key = HSTRING::from("Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice");
        // SAFETY: the buffer and its length in bytes are passed together.
        let read = unsafe { RegGetValueW(HKEY_CURRENT_USER, &key, &HSTRING::from("ProgId"), RRF_RT_REG_SZ, None, Some(buffer.as_mut_ptr().cast()), Some(&mut bytes)) };
        if read.is_err() {
            return false;
        }
        let len = buffer.iter().position(|&c| c == 0).unwrap_or(buffer.len());
        String::from_utf16_lossy(&buffer[..len]) == PROG_ID
    }

    /// Windows' Default apps page, at Mobius, where the person makes the choice.
    pub fn open_settings() -> Result<(), String> {
        std::process::Command::new("explorer.exe")
            .arg(format!("ms-settings:defaultapps?registeredAppUser={NAME}"))
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Windows' Default apps page did not open: {e}"))
    }
}

#[cfg(not(windows))]
mod imp {
    pub const AVAILABLE: bool = false;
    pub fn register() -> Result<(), String> {
        Err("Choosing Mobius as the default browser is only on Windows for now.".into())
    }
    pub fn is_default() -> bool {
        false
    }
    pub fn open_settings() -> Result<(), String> {
        register()
    }
}

pub use imp::{AVAILABLE, is_default, open_settings, register};

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| (*s).to_owned()).collect()
    }

    #[test]
    fn links_and_pages_are_taken_from_the_arguments_and_nothing_else() {
        let dir = tempfile::tempdir().unwrap();
        let page = dir.path().join("my page.html");
        std::fs::write(&page, "<p>hi</p>").unwrap();
        let found = links_in(&args(&["mobius.exe", "--hidden", "https://example.com/a?b=1", "notes.txt", page.to_str().unwrap(), "ftp://x", "HTTP://LOUD.example"]));
        assert_eq!(found.len(), 3);
        assert_eq!(found[0], "https://example.com/a?b=1");
        assert!(found[1].starts_with("file:///") && found[1].ends_with("my%20page.html"), "{}", found[1]);
        assert_eq!(found[2], "HTTP://LOUD.example");
        // A page that isn't there is not a link.
        assert!(links_in(&args(&["mobius.exe", "C:\\nope\\gone.html"])).is_empty());
    }

    #[test]
    fn start_links_wait_once() {
        keep_start_links(&args(&["mobius.exe", "https://example.org"]));
        assert_eq!(take_links(), vec!["https://example.org".to_owned()]);
        assert!(take_links().is_empty());
    }
}
