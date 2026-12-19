//! Mobius's own window drawn by Chromium instead of the system web view (the all-CEF trial, `MOBIUS_UI_ENGINE=cef`).
//!
//! The interface talks to Rust the same way in both: `invoke` and `listen` (apps/desktop/src/bridge/transport.ts). With
//! Tauri's web view those are Tauri's own. With Chromium the page is served from Mobius's own scheme, so its calls are
//! requests to `<origin>/__ipc/<command>` that the engine's scheme handler hands to [`UiIpc::handle`], and events come
//! back as script run in the page (`window.__mobiusEmit(name, payload)`) through the sink the engine gives.
//!
//! This part knows nothing of Chromium: the engine serves the requests and runs the script.
#![cfg_attr(not(all(feature = "cef", windows)), allow(dead_code))]
use std::collections::HashSet;
use std::sync::{Arc, Mutex};

use serde_json::{Value, json};
use tauri::{AppHandle, Listener};

/// Whether Mobius's own window is drawn by Chromium this run (crate::ui_engine chooses, once, before the main window
/// is built; MOBIUS_UI_ENGINE=cef still forces it).
pub fn chromium_draws_the_window() -> bool {
    crate::ui_engine::current() == crate::ui_engine::Engine::Chromium
}

/// Where the interface's calls go, under the page's own origin.
pub const IPC_PREFIX: &str = "/__ipc/";

/// An answer to one request from the page.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reply {
    pub status: u16,
    pub mime: String,
    pub body: Vec<u8>,
    /// The Content-Security-Policy the page is served with, as Tauri serves it.
    pub policy: Option<String>,
}

impl Reply {
    fn json(status: u16, value: &Value) -> Reply {
        Reply { status, mime: "application/json".into(), body: serde_json::to_vec(value).unwrap_or_default(), policy: None }
    }
    fn bytes(body: Vec<u8>) -> Reply {
        Reply { status: 200, mime: "application/octet-stream".into(), body, policy: None }
    }
    pub fn failed(status: u16, message: &str) -> Reply {
        Reply::json(status, &json!({ "kind": "invalid", "message": message }))
    }
}

/// Runs script in the interface's page. Called from any thread; the engine moves it to Chromium's.
pub type Sink = Arc<dyn Fn(String) + Send + Sync>;

pub struct UiIpc {
    app: AppHandle,
    window: tauri::Window,
    label: String,
    sink: Sink,
    /// The events the page listens for: one Rust listener each, however many listeners the page has.
    listening: Mutex<HashSet<String>>,
    /// How many events this page has been sent. Each carries its number and each answer the number so far, so the page
    /// can take in what was sent before an answer first: events and answers reach it by different ways.
    sent: Arc<Mutex<u64>>,
}

impl UiIpc {
    pub fn new(app: AppHandle, window: tauri::Window, label: &str, sink: Sink) -> Arc<UiIpc> {
        Arc::new(UiIpc { app, window, label: label.to_owned(), sink, listening: Mutex::new(HashSet::new()), sent: Arc::default() })
    }

    /// One call from the page: `command` is what follows [`IPC_PREFIX`], `header` reads the request's headers and
    /// `body` is what was posted (JSON for every command but `mp4_part`, whose body is the frame or sound itself).
    pub async fn handle(self: &Arc<Self>, command: &str, header: impl Fn(&str) -> Option<String>, body: Vec<u8>) -> Reply {
        // The page is up and calling: this Chromium start counts as a good one (crate::ui_engine's fallback).
        static READY: std::sync::Once = std::sync::Once::new();
        READY.call_once(crate::ui_engine::window_ready);
        match command {
            "bridge" => {
                let Ok(call) = serde_json::from_slice::<Value>(&body) else { return Reply::failed(400, "That is not a call.") };
                let (Some(namespace), Some(method)) = (call["namespace"].as_str(), call["method"].as_str()) else { return Reply::failed(400, "Which call?") };
                let args = call["args"].as_array().cloned().unwrap_or_default();
                match crate::bridge_call(self.app.clone(), self.window.clone(), self.label.clone(), namespace.to_owned(), method.to_owned(), args).await {
                    Ok(value) => Reply::json(200, &value),
                    // Tauri rejects with the error value itself; the page's transport does the same with this.
                    Err(error) => Reply::json(422, &error),
                }
            }
            "mp4_part" => {
                let (Some(job), Some(at)) = (header("mobius-job").and_then(|v| v.parse().ok()), header("mobius-at").and_then(|v| v.parse().ok())) else {
                    return Reply::failed(400, "Which film, at what time?");
                };
                let key = header("mobius-key").as_deref() == Some("1");
                match crate::film_part(job, at, header("mobius-kind").unwrap_or_default(), key, body).await {
                    Ok(()) => Reply::json(200, &Value::Null),
                    Err(message) => Reply::json(422, &json!(message)),
                }
            }
            "mp4_finish" => {
                let job = serde_json::from_slice::<Value>(&body).ok().and_then(|v| v["job"].as_u64());
                let Some(job) = job else { return Reply::failed(400, "Which film?") };
                match crate::film_finish(job).await {
                    Ok(film) => Reply::bytes(film),
                    Err(message) => Reply::json(422, &json!(message)),
                }
            }
            "listen" => {
                let event = serde_json::from_slice::<Value>(&body).ok().and_then(|v| v["event"].as_str().map(str::to_owned));
                match event.filter(|e| is_event_name(e)) {
                    Some(event) => {
                        self.listen(event);
                        Reply::json(200, &Value::Null)
                    }
                    None => Reply::failed(400, "Which event?"),
                }
            }
            _ => Reply::failed(404, "There is no such call."),
        }
    }

    /// From now on `event` reaches the page. Asked once per name; later asks change nothing.
    fn listen(self: &Arc<Self>, event: String) {
        if !self.listening.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert(event.clone()) {
            return;
        }
        let sink = self.sink.clone();
        let name = event.clone();
        // What Rust sends this window, or every window, reaches this page; what it sends another window does not.
        let sent = self.sent.clone();
        self.window.listen(event, move |e| {
            // Held while the script is handed over, so the numbers arrive in order.
            let mut sent = sent.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            *sent += 1;
            sink(emit_script(&name, e.payload(), *sent));
        });
    }

    /// A file of the interface, from what is built into the program (or the dev server's build, in development).
    /// A window's own page is asked for with the script it runs first.
    pub fn asset(&self, path: &str, first_script: Option<&str>) -> Reply {
        let path = if path.is_empty() || path == "/" { "/index.html" } else { path };
        let Some(asset) = self.app.asset_resolver().get_for_scheme(path.to_owned(), false) else { return Reply::failed(404, "Not part of Mobius.") };
        let mut policy = asset.csp_header;
        let mut body = asset.bytes;
        if let Some(script) = first_script {
            // The page's rules allow no script written in the page, so this one is let in by a number used once.
            let Some(nonce) = random_key() else { return Reply::failed(500, "Windows gave no random number.") };
            policy = policy.map(|p| p.replacen("script-src ", &format!("script-src 'nonce-{nonce}' "), 1));
            body = with_first_script(&body, &nonce, script);
        }
        Reply { status: 200, mime: asset.mime_type, body, policy }
    }

    /// How many events the page has been sent up to now.
    pub fn sent(&self) -> u64 {
        *self.sent.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    pub fn window(&self) -> &tauri::Window {
        &self.window
    }
}

/// Event names are Tauri's: letters, digits, `-`, `/`, `:` and `_`.
fn is_event_name(name: &str) -> bool {
    !name.is_empty() && name.len() <= 128 && name.chars().all(|c| c.is_ascii_alphanumeric() || "-/:_".contains(c))
}

/// The script that hands one event to the page. `payload` is JSON already (Tauri keeps it as text), which is a script
/// expression as it stands; anything else becomes null rather than script.
pub fn emit_script(name: &str, payload: &str, number: u64) -> String {
    let payload = if serde_json::from_str::<Value>(payload).is_ok() { payload } else { "null" };
    format!("window.__mobiusEmit&&window.__mobiusEmit({},{payload},{number})", json!(name))
}

/// A key no page can guess; `None` when the system gives no randomness.
pub fn random_key() -> Option<String> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).ok()?;
    Some(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// The interface's page with the first script at the top of its head, so it runs before anything of the page's own, as
/// Tauri's initialisation script does.
pub fn with_first_script(page: &[u8], nonce: &str, script: &str) -> Vec<u8> {
    let page = String::from_utf8_lossy(page);
    // Data in the script may hold the words that would end it.
    let script = script.replace("</", "<\\/").replace("<!--", "<\\!--");
    let tag = format!("<script nonce=\"{nonce}\">{script}</script>");
    match page.find("<head>") {
        Some(at) => format!("{}{tag}{}", &page[..at + 6], &page[at + 6..]).into_bytes(),
        None => format!("{tag}{page}").into_bytes(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn events_become_a_call_into_the_page_and_never_more_script() {
        assert_eq!(emit_script("mobius:tray-stop-all", "null", 1), r#"window.__mobiusEmit&&window.__mobiusEmit("mobius:tray-stop-all",null,1)"#);
        assert_eq!(emit_script("a", r#"{"x":"</script>"}"#, 2), r#"window.__mobiusEmit&&window.__mobiusEmit("a",{"x":"</script>"},2)"#);
        // Not JSON: nothing of it runs.
        assert!(emit_script("a", "alert(1)", 3).ends_with("(\"a\",null,3)"));
    }

    #[test]
    fn only_tauri_event_names_are_listened_for() {
        assert!(is_event_name("mobius:core-status"));
        assert!(is_event_name("tauri://focus"));
        for bad in ["", "a b", "a\"b", "x);alert(1", &"a".repeat(129)] {
            assert!(!is_event_name(bad), "{bad}");
        }
    }

    #[test]
    fn the_first_script_comes_before_the_page_own_and_cannot_end_itself() {
        let page = with_first_script(b"<!doctype html><html><head><title>Mobius</title></head></html>", "n1", "window.__MOBIUS_SYSTEM__={}");
        let page = String::from_utf8(page).unwrap();
        assert!(page.starts_with("<!doctype html><html><head><script nonce=\"n1\">window.__MOBIUS_SYSTEM__={}</script><title>"), "{page}");
        let odd = String::from_utf8(with_first_script(b"<head></head>", "n1", "x='</script>'")).unwrap();
        assert_eq!(odd.matches("</script>").count(), 1);
    }
}
