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
}
