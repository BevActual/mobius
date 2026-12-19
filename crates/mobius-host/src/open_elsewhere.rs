//! "Open in your usual browser": a page that does not work in Mobius (a video it cannot play, a site that turns away
//! browsers it does not know, a sign-in that wants the person's own browser) opens in the browser the computer uses
//! for links. Only web addresses go: anything else could start a program.

/// The address to hand to the system, or `None` when it is not a plain web address.
#[must_use]
pub fn web_address(input: &str) -> Option<String> {
    let input = input.trim();
    if input.len() > 4096 || input.chars().any(char::is_whitespace) {
        return None;
    }
    let url = url::Url::parse(input).ok()?;
    (matches!(url.scheme(), "https" | "http") && url.host_str().is_some_and(|h| !h.is_empty())).then(|| url.to_string())
}

/// Opens `url` in the person's usual browser. Tests (MOBIUS_TEST=1) open nothing: the address is written to the file
/// MOBIUS_TEST_OPENED names, for the test to read.
pub fn open(url: &str) -> Result<(), String> {
    let url = web_address(url).ok_or_else(|| "Only a web address can open in another browser.".to_owned())?;
    if std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1") {
        if let Ok(file) = std::env::var("MOBIUS_TEST_OPENED") {
            std::fs::write(file, &url).map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    // The handler Windows uses for links, given the address as one argument (no shell between, so nothing in it runs).
    #[cfg(windows)]
    let mut command = {
        let mut c = std::process::Command::new("rundll32.exe");
        c.arg("url.dll,FileProtocolHandler").arg(&url);
        c
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut c = std::process::Command::new("open");
        c.arg(&url);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(&url);
        c
    };
    command.spawn().map(|_| ()).map_err(|e| format!("The usual browser did not open: {e}"))
}

/// Opens a sound or film file in the computer's own player, for a clip the window cannot play itself (an MP4 where the
/// window has no H.264 decoder). Only sound and film files go, judged by their ending, so nothing that runs can start.
/// Tests (MOBIUS_TEST=1) open nothing: the file's path is written to the file MOBIUS_TEST_OPENED names.
pub fn open_media(path: &std::path::Path) -> Result<(), String> {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if crate::media_lib::media_kind(name).is_none() || !path.is_file() {
        return Err("Only a sound or film file can open in your player.".to_owned());
    }
    if std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1") {
        if let Ok(file) = std::env::var("MOBIUS_TEST_OPENED") {
            std::fs::write(file, path.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
        }
        return Ok(());
    }
    // The file as one argument to the system's opener (no shell between): its own app for that kind of file plays it.
    #[cfg(windows)]
    let mut command = {
        let mut c = std::process::Command::new("rundll32.exe");
        c.arg("url.dll,FileProtocolHandler").arg(path);
        c
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut c = std::process::Command::new("open");
        c.arg(path);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(path);
        c
    };
    command.spawn().map(|_| ()).map_err(|e| format!("Your player did not open: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_web_addresses_go_to_the_usual_browser() {
        assert_eq!(web_address("https://www.youtube.com/watch?v=x").as_deref(), Some("https://www.youtube.com/watch?v=x"));
        assert_eq!(web_address(" http://127.0.0.1:8080/a ").as_deref(), Some("http://127.0.0.1:8080/a"));
        for refused in ["file:///C:/Windows/notepad.exe", "ms-settings:privacy", "javascript:alert(1)", "https://a.example/ & calc", "mobius://app", "https://", "about:blank", ""] {
            assert_eq!(web_address(refused), None, "{refused}");
        }
    }

    #[test]
    fn only_sound_and_film_files_open_in_the_player() {
        let dir = std::env::temp_dir().join(format!("mobius-open-media-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for name in ["run.exe", "notes.bat", "clip.mp4.lnk", "page.html"] {
            let p = dir.join(name);
            std::fs::write(&p, b"x").unwrap();
            assert!(open_media(&p).is_err(), "{name}");
        }
        assert!(open_media(&dir.join("missing.mp4")).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
