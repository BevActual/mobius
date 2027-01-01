//! Real web pages for `npm run e2e:local`, where there is no window to hold them: each tab's page is a page in the
//! test's own Chromium (apps/desktop/e2e/web-pages.ts), reached over 127.0.0.1. So what Mobius does on a website is
//! tried from the question to the page and back, off Windows too. Development only.
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock, Weak};
use std::time::Duration;

use base64::Engine as _;
use mobius_browser::engine::{Bounds, Engine};
use mobius_browser::tabs::Browser;
use serde_json::{Value, json};

use crate::awake::Blocker;
use crate::bridge::{Dialogs, Emit};
use crate::Bridge;
use crate::notify::Notice;
use crate::quick_entry::Registrar;

pub struct Pages {
    at: String,
    http: ureq::Agent,
}

impl Pages {
    fn ask(&self, what: Value) -> Result<Value, String> {
        let mut answer = self.http.post(&self.at).content_type("application/json").send(what.to_string().as_bytes()).map_err(|e| e.to_string())?;
        let said: Value = serde_json::from_str(&answer.body_mut().read_to_string().map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        match said.get("error").and_then(Value::as_str) {
            Some(why) => Err(why.to_owned()),
            None => Ok(said["ok"].clone()),
        }
    }
    fn tell(&self, does: &str, tab: &str) {
        let _ = self.ask(json!({ "do": does, "tab": tab }));
    }
}

impl Engine for Pages {
    fn open(&self, tab: &str, url: &str) {
        let _ = self.ask(json!({ "do": "go", "tab": tab, "url": url }));
    }
    fn navigate(&self, tab: &str, url: &str) {
        self.open(tab, url);
    }
    fn back(&self, tab: &str) {
        self.tell("back", tab);
    }
    fn forward(&self, tab: &str) {
        self.tell("forward", tab);
    }
    fn reload(&self, tab: &str) {
        self.tell("reload", tab);
    }
    fn close(&self, tab: &str) {
        self.tell("close", tab);
    }
    fn layout(&self, _: &[(String, Bounds)]) {}
    fn eval(&self, tab: &str, script: &str) -> Result<Value, String> {
        self.ask(json!({ "do": "eval", "tab": tab, "script": script }))
    }
    fn picture(&self, _: &str) -> Option<Vec<u8>> {
        None
    }
    fn find(&self, _: &str, _: &str, _: bool, _: bool) {}
    fn stop_find(&self, _: &str) {}
    fn zoom_page(&self, _: &str, _: f64) {}
    fn mute(&self, _: &str, _: bool) {}
    fn capture(&self, tab: &str) -> Option<Vec<u8>> {
        let png = self.ask(json!({ "do": "capture", "tab": tab })).ok()?;
        base64::engine::general_purpose::STANDARD.decode(png.as_str()?).ok()
    }
}

/// The browser's tabs follow their pages, as the shell's engines tell them.
fn follow(pages: &Arc<Pages>, browser: &Weak<Browser>) {
    while let Some(browser) = browser.upgrade() {
        for page in pages.ask(json!({ "do": "state" })).ok().and_then(|v| v.as_array().cloned()).unwrap_or_default() {
            let text = |k: &str| page[k].as_str().unwrap_or("").to_owned();
            let (tab, url) = (text("tab"), text("url"));
            if browser.list().iter().any(|t| t.0 == tab && t.1 != url) {
                browser.navigated(&tab, &url, true, false);
            }
            browser.titled(&tab, &text("title"));
            browser.loading(&tab, page["loading"] == true);
        }
        std::thread::sleep(Duration::from_millis(60));
    }
}

/// What the window does beside showing pages: nothing here.
struct NoWindow;

impl Dialogs for NoWindow {
    fn pick_text_file(&self) -> Option<PathBuf> {
        None
    }
    fn open_path(&self, _: &Path) {}
    fn show_path(&self, _: &Path) {}
    fn cancel_download(&self, _: &Path) {}
    fn window_focused(&self) -> bool {
        true
    }
    fn show_notice(&self, _: &Notice, _: Box<dyn Fn() + Send>) {}
    fn awake_blocker(&self) -> Box<dyn Blocker> {
        Box::new(Awake)
    }
    fn shortcut_registrar(&self) -> Box<dyn Registrar> {
        Box::new(NoKeys)
    }
    fn bring_forward(&self) {}
}

struct Awake;
impl Blocker for Awake {
    fn start(&mut self) {}
    fn stop(&mut self) {}
}

struct NoKeys;
impl Registrar for NoKeys {
    fn register(&mut self, _: &str, _: Arc<dyn Fn() + Send + Sync>) -> bool {
        false
    }
    fn unregister(&mut self, _: &str) {}
}

/// Gives the bridge a browser whose pages are at `at`.
pub fn attach(bridge: &Arc<Bridge>, at: String, emit: Emit) {
    static BROWSER: OnceLock<Arc<Browser>> = OnceLock::new();
    let pages = Arc::new(Pages { at, http: ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(30))).build().into() });
    let browser = Arc::new(Browser::new(pages.clone(), Arc::new(move |name, value| emit(name, value)), Box::new(|_, _| {})));
    bridge.attach(browser.clone(), Arc::new(NoWindow));
    browser.open_url(None);
    let weak = Arc::downgrade(BROWSER.get_or_init(|| browser));
    std::thread::spawn(move || follow(&pages, &weak));
}
