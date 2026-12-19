//! Which web engine draws Mobius's own window: Chromium (CEF, docs/design/cef-window.md) or the system web view
//! (WebView2 on Windows), and falling back to the web view by itself when Chromium's window keeps failing to start.
//!
//! In order: MOBIUS_UI_ENGINE (`cef` or `webview`) for tests and trials; the fallback marker, written after the
//! Chromium window failed to come up `TRIES` starts in a row; the person's choice in Settings (`ui-engine` in the
//! profile's data folder); then `CHROMIUM_BY_DEFAULT`. The choice is made once, before the main window is built.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// On since the Chromium window passed the release checks on the PC (0.1.38); the web view stays the fallback, chosen
/// in Settings or by itself after failed starts, for a few releases.
pub const CHROMIUM_BY_DEFAULT: bool = true;
/// Whether this build can draw Mobius's own window with Chromium at all (cef_engine/chromium/interface.rs): Settings
/// offers the choice, and Chromium draws the window for whoever picks it. Off, the web view draws it whatever was
/// chosen (only MOBIUS_UI_ENGINE=cef tries Chromium) and no start counts towards falling back.
pub const CHROMIUM_WINDOW: bool = true;
/// The person's choice: `chromium` or `webview`.
pub const CHOICE: &str = "ui-engine";
/// Written when the Chromium window failed to come up too often; deleting it (or choosing Chromium again) tries again.
pub const FALLBACK: &str = "ui-engine-fallback";
/// Chromium window starts that have not yet reached a ready page.
const STARTS: &str = "ui-engine-starts";
/// Starts in a row without a ready page that count as "keeps failing".
pub const TRIES: u32 = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Engine {
    Chromium,
    WebView,
}

impl Engine {
    pub fn name(self) -> &'static str {
        match self {
            Engine::Chromium => "chromium",
            Engine::WebView => "webview",
        }
    }
}

static CHOSEN: OnceLock<(Engine, PathBuf)> = OnceLock::new();

/// What this start uses, from the environment, the files in `data` and the default. Counts a Chromium start, and
/// falls back when the last `TRIES` never got ready.
pub fn choose(env: Option<&str>, data: &Path, by_default: bool) -> Engine {
    match env {
        Some("cef") => return Engine::Chromium,
        Some("webview") => return Engine::WebView,
        _ => {}
    }
    if data.join(FALLBACK).exists() {
        return Engine::WebView;
    }
    let chosen = match std::fs::read_to_string(data.join(CHOICE)).ok().as_deref().map(str::trim) {
        Some("chromium") => Engine::Chromium,
        Some("webview") => Engine::WebView,
        _ if by_default => Engine::Chromium,
        _ => Engine::WebView,
    };
    if chosen == Engine::WebView {
        return chosen;
    }
    let failed: u32 = std::fs::read_to_string(data.join(STARTS)).ok().and_then(|t| t.trim().parse().ok()).unwrap_or(0);
    if failed >= TRIES {
        let note = "Mobius's window on Chromium failed to start several times in a row, so it uses the system web view. Delete this file, or choose Chromium again in Settings, to try again.\n";
        let _ = std::fs::write(data.join(FALLBACK), note);
        let _ = std::fs::remove_file(data.join(STARTS));
        return Engine::WebView;
    }
    let _ = std::fs::write(data.join(STARTS), (failed + 1).to_string());
    Engine::Chromium
}

/// Chooses for this run (once; later calls keep the first answer).
pub fn settle(data: &Path) -> Engine {
    CHOSEN
        .get_or_init(|| {
            let env = std::env::var("MOBIUS_UI_ENGINE").ok();
            // Only Windows builds with Chromium can draw the window with it; everywhere else the web view does, whatever
            // the default or an old choice says.
            let can = cfg!(all(feature = "cef", windows)) && (CHROMIUM_WINDOW || env.as_deref() == Some("cef"));
            let engine = if can { choose(env.as_deref(), data, CHROMIUM_BY_DEFAULT) } else { Engine::WebView };
            (engine, data.to_path_buf())
        })
        .0
}

/// The engine this run uses. Before `settle` has run (code that starts before the profile is known) only
/// MOBIUS_UI_ENGINE=cef says Chromium, so a forced trial is never split between engines.
pub fn current() -> Engine {
    CHOSEN.get().map_or_else(
        || if std::env::var("MOBIUS_UI_ENGINE").is_ok_and(|v| v == "cef") { Engine::Chromium } else { Engine::WebView },
        |(engine, _)| *engine,
    )
}

/// The Chromium window's page came up: this start doesn't count as a failure.
pub fn window_ready() {
    if let Some((Engine::Chromium, data)) = CHOSEN.get() {
        let _ = std::fs::remove_file(data.join(STARTS));
    }
}

/// Settings' choice, used from the next start. Choosing Chromium also clears an earlier fallback, of the tabs too.
pub fn set_choice(data: &Path, engine: Engine) -> std::io::Result<()> {
    if engine == Engine::Chromium {
        let _ = std::fs::remove_file(data.join(FALLBACK));
        let _ = std::fs::remove_file(data.join(STARTS));
        let _ = std::fs::remove_file(data.join("chromium").join(crate::engine_starts::FILE));
    }
    std::fs::write(data.join(CHOICE), engine.name())
}

/// What Settings shows: the choice, what this run uses, and whether it fell back.
/// Whether Chromium draws with the GPU this start, where Chromium runs (Windows).
#[cfg(all(feature = "cef", windows))]
fn drawing_with_gpu() -> Option<bool> {
    crate::gpu_watch::drawing()
}
#[cfg(not(all(feature = "cef", windows)))]
fn drawing_with_gpu() -> Option<bool> {
    None
}

pub fn describe(data: &Path) -> serde_json::Value {
    let choice = std::fs::read_to_string(data.join(CHOICE)).ok().map(|t| t.trim().to_owned()).filter(|t| t == "chromium" || t == "webview");
    serde_json::json!({
        "choice": choice.unwrap_or_else(|| "auto".to_owned()),
        "running": current().name(),
        "fellBack": data.join(FALLBACK).exists(),
        "chromiumByDefault": CHROMIUM_BY_DEFAULT,
        // Only Windows has the Chromium window so far.
        "available": cfg!(all(feature = "cef", windows)) && CHROMIUM_WINDOW,
        // Whether Chromium draws with the GPU this start (null before it starts): without it no H.264 picture shows.
        "gpu": drawing_with_gpu(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_environment_wins_then_the_choice_then_the_default() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(choose(None, dir.path(), false), Engine::WebView);
        assert_eq!(choose(Some("cef"), dir.path(), false), Engine::Chromium);
        set_choice(dir.path(), Engine::Chromium).unwrap();
        assert_eq!(choose(None, dir.path(), false), Engine::Chromium);
        assert_eq!(choose(Some("webview"), dir.path(), true), Engine::WebView);
        set_choice(dir.path(), Engine::WebView).unwrap();
        assert_eq!(choose(None, dir.path(), true), Engine::WebView);
    }

    #[test]
    fn three_starts_that_never_get_ready_fall_back_until_chosen_again() {
        let dir = tempfile::tempdir().unwrap();
        for _ in 0..TRIES {
            assert_eq!(choose(None, dir.path(), true), Engine::Chromium);
        }
        assert_eq!(choose(None, dir.path(), true), Engine::WebView);
        assert!(dir.path().join(FALLBACK).exists());
        assert_eq!(choose(None, dir.path(), true), Engine::WebView);
        set_choice(dir.path(), Engine::Chromium).unwrap();
        assert_eq!(choose(None, dir.path(), true), Engine::Chromium);
    }

    #[test]
    fn a_start_that_got_ready_does_not_count() {
        let dir = tempfile::tempdir().unwrap();
        for _ in 0..TRIES * 2 {
            assert_eq!(choose(None, dir.path(), true), Engine::Chromium);
            let _ = std::fs::remove_file(dir.path().join(STARTS));
        }
    }
}
