//! What the browser needs from a web engine. One implementation per engine; tests use `fake::FakeEngine`.
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Bounds {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

/// Where Back and Forward lead from a page: `behind` with the nearest last, `ahead` with the nearest first.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Trail {
    pub behind: Vec<String>,
    pub ahead: Vec<String>,
}

pub trait Engine: Send + Sync {
    /// Create a tab's page and load `url` in it. The page starts hidden.
    fn open(&self, tab: &str, url: &str);
    /// Like `open`, for a private tab: its page keeps cookies, cache and storage in memory only, shared with the other
    /// private tabs and gone once the last one closes. False when the engine has no such pages (the tab is not opened).
    fn open_private(&self, _tab: &str, _url: &str) -> bool {
        false
    }
    fn navigate(&self, tab: &str, url: &str);
    fn back(&self, tab: &str);
    fn forward(&self, tab: &str);
    fn reload(&self, tab: &str);
    fn close(&self, tab: &str);
    /// The addresses before and after the page's own in its history, nearest last and nearest first. None when the tab
    /// has no page now (it waits to be shown, or rests), or the engine cannot say.
    fn trail(&self, _tab: &str) -> Option<Trail> {
        None
    }
    /// Lets the tab's page go, and with it its memory. The page is made again at `url`, as `zoom` and `muted` say, when
    /// the tab is next shown or used. False when the engine cannot, or not now (a download is under way).
    fn rest(&self, _tab: &str, _url: &str, _zoom: f64, _muted: bool) -> bool {
        false
    }
    /// Show exactly these pages, each at its place (one, or two side by side in split view); every other page is hidden.
    /// None at all hides them all, which is how overlays get drawn above the native pages.
    fn layout(&self, shown: &[(String, Bounds)]);
    /// Run a script in a world that sees the page's DOM but none of the page's own scripts or globals, and give back
    /// what it returned (waiting for a promise). The script is text built by this crate with JSON-encoded arguments.
    fn eval(&self, tab: &str, script: &str) -> Result<Value, String>;
    /// A picture of the page as JPEG bytes.
    fn picture(&self, tab: &str) -> Option<Vec<u8>>;
    fn find(&self, tab: &str, text: &str, forward: bool, again: bool);
    fn stop_find(&self, tab: &str);
    /// Scale the page's content: 1 is its own size. The tab keeps it as it navigates.
    fn zoom_page(&self, tab: &str, factor: f64);
    /// Silence the page, or let it be heard again.
    fn mute(&self, tab: &str, muted: bool);
    /// Tell the page it has another width or colour scheme; the default gives it back its own. An engine that cannot
    /// does nothing.
    fn emulate(&self, _tab: &str, _emulation: crate::tabs::Emulation) {}
    /// Open the system's print dialog for the page. False when the engine cannot.
    fn print(&self, _tab: &str) -> bool {
        false
    }
    /// The whole page laid out for paper, as PDF bytes; none when the engine cannot.
    fn pdf(&self, _tab: &str) -> Option<Vec<u8>> {
        None
    }
    /// A picture of what the page shows, as PNG bytes; none when the engine cannot.
    fn capture(&self, _tab: &str) -> Option<Vec<u8>> {
        None
    }
    /// The Chrome extensions installed in the engine, for the Browser's toolbar. An engine that has none says so.
    fn extensions(&self) -> Vec<crate::extensions::Extension> {
        Vec::new()
    }
    /// Open an extension's toolbar page (its popup) for the tab's page, just below `at`, the button's place in the
    /// window. False when the engine cannot.
    fn open_extension(&self, _tab: &str, _id: &str, _at: Bounds) -> bool {
        false
    }
    /// Open the engine's own page for an installed extension (Chrome's details page: its permissions, site access, and
    /// Remove) in a window of its own. False when the engine cannot.
    fn manage_extension(&self, _id: &str) -> bool {
        false
    }
}

#[cfg(any(test, feature = "fake"))]
pub mod fake {
    use std::collections::HashMap;
    use std::sync::Mutex;

    use super::{Bounds, Engine, Trail, Value};

    /// An engine that does nothing but remember what it was asked, and answers scripts from a table.
    #[derive(Default)]
    pub struct FakeEngine {
        pub calls: Mutex<Vec<String>>,
        pub layouts: Mutex<Vec<Vec<(String, Bounds)>>>,
        /// Script text containing the key → the value to answer with.
        pub answers: Mutex<HashMap<String, Result<Value, String>>>,
        pub scripts: Mutex<Vec<(String, String)>>,
        /// The trail of each tab that has a page.
        pub trails: Mutex<HashMap<String, Trail>>,
    }

    impl FakeEngine {
        fn note(&self, what: String) {
            if let Ok(mut c) = self.calls.lock() {
                c.push(what);
            }
        }
        pub fn calls(&self) -> Vec<String> {
            self.calls.lock().map(|c| c.clone()).unwrap_or_default()
        }
        pub fn answer(&self, contains: &str, value: Result<Value, String>) {
            if let Ok(mut a) = self.answers.lock() {
                a.insert(contains.to_owned(), value);
            }
        }
    }

    impl Engine for FakeEngine {
        fn open(&self, tab: &str, url: &str) {
            self.note(format!("open {tab} {url}"));
        }
        fn open_private(&self, tab: &str, url: &str) -> bool {
            self.note(format!("open-private {tab} {url}"));
            true
        }
        fn navigate(&self, tab: &str, url: &str) {
            self.note(format!("navigate {tab} {url}"));
        }
        fn back(&self, tab: &str) {
            self.note(format!("back {tab}"));
        }
        fn forward(&self, tab: &str) {
            self.note(format!("forward {tab}"));
        }
        fn reload(&self, tab: &str) {
            self.note(format!("reload {tab}"));
        }
        fn close(&self, tab: &str) {
            self.note(format!("close {tab}"));
        }
        fn trail(&self, tab: &str) -> Option<Trail> {
            self.trails.lock().ok()?.get(tab).cloned()
        }
        fn rest(&self, tab: &str, url: &str, zoom: f64, muted: bool) -> bool {
            self.note(format!("rest {tab} {url} {zoom} {muted}"));
            self.trails.lock().is_ok_and(|mut t| t.remove(tab).is_some())
        }
        fn layout(&self, shown: &[(String, Bounds)]) {
            if let Ok(mut l) = self.layouts.lock() {
                l.push(shown.to_vec());
            }
        }
        fn eval(&self, tab: &str, script: &str) -> Result<Value, String> {
            if let Ok(mut s) = self.scripts.lock() {
                s.push((tab.to_owned(), script.to_owned()));
            }
            let answers = self.answers.lock().map_err(|_| "poisoned".to_owned())?;
            answers.iter().find(|(k, _)| script.contains(k.as_str())).map_or(Err("no answer".to_owned()), |(_, v)| v.clone())
        }
        fn picture(&self, _tab: &str) -> Option<Vec<u8>> {
            Some(vec![0xff, 0xd8, 0xff])
        }
        fn find(&self, tab: &str, text: &str, forward: bool, again: bool) {
            self.note(format!("find {tab} {text} {forward} {again}"));
        }
        fn stop_find(&self, tab: &str) {
            self.note(format!("stop_find {tab}"));
        }
        fn zoom_page(&self, tab: &str, factor: f64) {
            self.note(format!("zoom {tab} {factor}"));
        }
        fn mute(&self, tab: &str, muted: bool) {
            self.note(format!("mute {tab} {muted}"));
        }
        fn emulate(&self, tab: &str, e: crate::tabs::Emulation) {
            self.note(format!("emulate {tab} {:?} {:?}", e.width, e.scheme));
        }
        fn print(&self, tab: &str) -> bool {
            self.note(format!("print {tab}"));
            true
        }
        fn pdf(&self, tab: &str) -> Option<Vec<u8>> {
            self.note(format!("pdf {tab}"));
            Some(b"%PDF-1.7 fake".to_vec())
        }
        fn capture(&self, tab: &str) -> Option<Vec<u8>> {
            self.note(format!("capture {tab}"));
            Some(vec![0x89, b'P', b'N', b'G'])
        }
    }
}
