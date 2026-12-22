//! What the shell asks of the engine behind the browser app's pages: Chromium on Windows (`cef_engine`), the system web
//! view on macOS and Linux (`web_view_engine`).
use std::sync::Arc;
use std::time::Duration;

#[cfg(windows)]
use base64::Engine as _;
use mobius_browser::engine::Engine;
use mobius_browser::tabs::Browser;
use serde_json::Value;

/// Opens the page's print dialog once the call that asks for it has returned.
pub(crate) const PRINT_LATER: &str = "setTimeout(() => window.print(), 0)";

/// The bytes in a DevTools answer's `data` (a PDF or a picture), when there are any.
#[cfg(windows)]
pub(crate) fn decoded(answer: Value) -> Option<Vec<u8>> {
    base64::engine::general_purpose::STANDARD.decode(answer.get("data")?.as_str()?).ok().filter(|b| !b.is_empty())
}

/// What the shell needs from an engine beyond the browser's own `Engine`: both engines fit it.
pub trait PageEngine: Engine {
    fn attach(&self, browser: &Arc<Browser>);
    fn attach_downloads(&self, bridge: &Arc<mobius_host::Bridge>);
    fn set_zoom(&self, zoom: f64);
    fn cancel_download(&self, path: &std::path::Path);
    /// Called as the application ends.
    fn shutdown(&self) {}
    /// What shows the pages, for the About page.
    fn name(&self) -> &'static str;
    /// For tests: how long the calls into pages take (crate::link_times), measured on `tab`. Null where not measured.
    fn link_bench(&self, _tab: &str, _rounds: usize) -> Value {
        Value::Null
    }
    /// For tests: a mouse or key event sent to the page as real input (DevTools' `Input.*`), as a person's would be.
    fn page_input(&self, _tab: &str, _method: &str, _params: Value) -> Result<Value, String> {
        Err("this engine is driven from outside".into())
    }
    /// For tests: runs a statement in the page itself (its own world), as if typed in its console.
    fn run_in_page(&self, _tab: &str, _code: &str) -> Result<Value, String> {
        Err("this engine is driven from outside".into())
    }
}

/// The Escape key's virtual key code.
#[cfg(windows)]
pub(crate) const ESCAPE: u32 = 0x1B;

/// What a page may never do, in the names the web platform gives them.
#[cfg(windows)]
pub(crate) const DENIED_PERMISSIONS: [&str; 10] = ["geolocation", "notifications", "midi", "camera", "microphone", "clipboard-read", "background-sync", "persistent-storage", "screen-wake-lock", "idle-detection"];

/// The icons a page offers, as absolute addresses; the site's default is last.
const ICON_SCRIPT: &str = r#"(() => {
  const found = [...document.querySelectorAll('link[rel~="icon" i], link[rel="shortcut icon" i], link[rel="apple-touch-icon" i]')].map((l) => l.href).filter(Boolean);
  found.push(new URL('/favicon.ico', location.href).href);
  return found;
})()"#;

/// Asks the page for its icon and fetches it, then tells the browser. A page without a usable icon just shows the plain tab.
pub(crate) fn fetch_icon(browser: &Arc<Browser>, id: &str, page_url: &str) {
    use mobius_browser::favicon::{MAX_ICON_BYTES, icon_data_url};
    use mobius_browser::net_rules::{UrlCheck, check_agent_url};
    let Ok(Value::Array(found)) = browser.eval(id, ICON_SCRIPT) else { return };
    let offered: Vec<String> = found.into_iter().filter_map(|v| v.as_str().map(str::to_owned)).collect();
    let Some(url) = browser.icon_offered(id, &offered) else { return };
    // An icon from another host is fetched only if that host is a public one: a page cannot aim this at the local network.
    let host_of = |u: &str| url::Url::parse(u).ok().and_then(|u| u.host_str().map(str::to_lowercase));
    if host_of(&url) != host_of(page_url) {
        let resolve = |host: &str| {
            use std::net::ToSocketAddrs;
            (host, 443).to_socket_addrs().ok().map(|a| a.map(|s| s.ip().to_string()).collect::<Vec<_>>())
        };
        if !matches!(check_agent_url(&url, resolve), UrlCheck::Ok) {
            return;
        }
    }
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(5))).build().into();
    let Ok(mut response) = agent.get(&url).call() else { return };
    let content_type = response.headers().get("content-type").and_then(|v| v.to_str().ok()).map(str::to_owned);
    let Ok(bytes) = response.body_mut().with_config().limit(MAX_ICON_BYTES as u64).read_to_vec() else { return };
    browser.icon(id, &url, icon_data_url(content_type.as_deref(), &bytes));
}
