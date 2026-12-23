//! The web engine behind the browser app on macOS and Linux: one system web view (WKWebView, WebKitGTK) per tab, stacked
//! in the window. On Windows the pages are Chromium's (`cef_engine`).
use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, Weak};

use mobius_browser::engine::{Bounds, Engine};
use mobius_browser::tabs::Browser;
use serde_json::{Value, json};
use tauri::webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder};
use tauri::{LogicalPosition, LogicalSize, Rect, Webview, WebviewUrl, Window, Wry};

use crate::engine::{PRINT_LATER, PageEngine, fetch_icon};

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

/// Run on another thread: the window toolkit calls our handlers on its own thread, which must never wait for it.
fn later(work: impl FnOnce() + Send + 'static) {
    std::thread::spawn(work);
}

type Job = Box<dyn FnOnce() + Send>;

/// Like `later`, but jobs run one after another in the order they were given, on one thread. A page's events (it
/// started loading, it finished, its title) must land in order: on threads of their own, "finished" could be applied
/// before "started", and the tab stayed loading, so the agent's browser.open waited out its whole time.
fn in_order(work: impl FnOnce() + Send + 'static) {
    static QUEUE: OnceLock<Mutex<std::sync::mpsc::Sender<Job>>> = OnceLock::new();
    let queue = QUEUE.get_or_init(|| {
        let (send, receive) = std::sync::mpsc::channel::<Job>();
        std::thread::spawn(move || {
            for job in receive {
                job();
            }
        });
        Mutex::new(send)
    });
    let _ = lock(queue).send(Box::new(work));
}

pub struct WebViewEngine {
    window: Window<Wry>,
    browser: Arc<OnceLock<Weak<Browser>>>,
    pages: Pages,
    /// How much the window's own interface is zoomed: page areas are placed in the same units.
    zoom: Mutex<f64>,
    finds: Mutex<HashMap<String, String>>,
}

impl WebViewEngine {
    pub fn new(window: Window<Wry>) -> Arc<WebViewEngine> {
        Arc::new(WebViewEngine { window, browser: Arc::new(OnceLock::new()), pages: Arc::default(), zoom: Mutex::new(1.0), finds: Mutex::default() })
    }

    fn page(&self, tab: &str) -> Option<Webview<Wry>> {
        lock(&self.pages).get(tab).cloned()
    }

    /// Runs a script in the page; `answer` waits for what it gives. Only WebKitGTK's pages can be reached so far.
    #[cfg(target_os = "linux")]
    fn run(&self, tab: &str, script: &str, answer: bool) -> Result<Value, String> {
        crate::linux_page::eval(&self.page(tab).ok_or("no such tab")?, script, answer)
    }

    #[cfg(not(target_os = "linux"))]
    fn run(&self, _tab: &str, _script: &str, _answer: bool) -> Result<Value, String> {
        Err("pages cannot be read on this system yet".into())
    }
}

impl PageEngine for WebViewEngine {
    fn name(&self) -> &'static str {
        "System web view"
    }
    fn attach(&self, browser: &Arc<Browser>) {
        let _ = self.browser.set(Arc::downgrade(browser));
    }
    fn attach_downloads(&self, _bridge: &Arc<mobius_host::Bridge>) {}
    fn set_zoom(&self, zoom: f64) {
        *lock(&self.zoom) = zoom;
    }
    fn cancel_download(&self, _path: &std::path::Path) {}
}

fn weak_browser(slot: &Arc<OnceLock<Weak<Browser>>>) -> Option<Arc<Browser>> {
    slot.get().and_then(Weak::upgrade)
}

type Pages = Arc<Mutex<HashMap<String, Webview<Wry>>>>;

impl Engine for WebViewEngine {
    fn open(&self, tab: &str, url: &str) {
        let Ok(parsed) = url.parse() else { return };
        let id = tab.to_owned();
        let slot = self.browser.clone();
        let (nav_slot, load_slot, title_slot, window_slot) = (slot.clone(), slot.clone(), slot.clone(), slot);
        let (nav_id, load_id, title_id) = (id.clone(), id.clone(), id.clone());
        let builder = WebviewBuilder::new(&id, WebviewUrl::External(parsed))
            .on_navigation(move |target| {
                let allowed = weak_browser(&nav_slot).is_none_or(|b| b.allows_navigation(target.as_str()));
                if allowed && let Some(b) = weak_browser(&nav_slot) {
                    let (id, url) = (nav_id.clone(), target.to_string());
                    in_order(move || {
                        b.navigated(&id, &url, false, false);
                        b.loading(&id, true);
                    });
                }
                allowed
            })
            .on_page_load(move |webview, payload| {
                let Some(b) = weak_browser(&load_slot) else { return };
                let (id, url, finished) = (load_id.clone(), payload.url().to_string(), payload.event() == PageLoadEvent::Finished);
                in_order(move || {
                    #[cfg(target_os = "linux")]
                    let (back, forward) = crate::linux_page::history(&webview);
                    #[cfg(not(target_os = "linux"))]
                    let (back, forward) = (false, false);
                    b.navigated(&id, &url, back, forward);
                    if finished {
                        b.finished(&id);
                        // Reading the page and fetching its icon can take a while: not in the queue.
                        later(move || fetch_icon(&b, &id, &url));
                    } else {
                        b.loading(&id, true);
                    }
                });
            })
            .on_document_title_changed(move |_, title| {
                if let Some(b) = weak_browser(&title_slot) {
                    let id = title_id.clone();
                    in_order(move || b.titled(&id, &title));
                }
            })
            .on_new_window(move |target, _| {
                if let Some(b) = weak_browser(&window_slot) {
                    let target = target.to_string();
                    in_order(move || b.new_window(&target));
                }
                NewWindowResponse::Deny
            });
        #[cfg(target_os = "linux")]
        let builder = match crate::web_data() { Some(dir) => builder.data_directory(dir), None => builder };
        // A page starts out of the way; `layout` places it.
        match self.window.add_child(builder, LogicalPosition::new(0.0, 0.0), LogicalSize::new(1.0, 1.0)) {
            Ok(webview) => {
                let _ = webview.hide();
                lock(&self.pages).insert(id, webview);
            }
            Err(error) => eprintln!("[browser] could not open a page: {error}"),
        }
    }

    fn navigate(&self, tab: &str, url: &str) {
        if let (Some(page), Ok(parsed)) = (self.page(tab), url::Url::parse(url)) {
            if let Err(error) = page.navigate(parsed) {
                eprintln!("[browser] could not navigate: {error}");
            }
        }
    }

    fn back(&self, tab: &str) {
        let _ = self.run(tab, "history.back()", false);
    }

    fn forward(&self, tab: &str) {
        let _ = self.run(tab, "history.forward()", false);
    }

    fn reload(&self, tab: &str) {
        if let Some(page) = self.page(tab) {
            let _ = page.reload();
        }
    }

    fn close(&self, tab: &str) {
        let page = lock(&self.pages).remove(tab);
        if let Some(page) = page {
            let _ = page.close();
        }
        lock(&self.finds).remove(tab);
    }

    fn zoom_page(&self, tab: &str, factor: f64) {
        if let Some(page) = self.page(tab) {
            let _ = page.set_zoom(factor);
        }
    }

    fn mute(&self, _tab: &str, _muted: bool) {}

    fn layout(&self, shown: &[(String, Bounds)]) {
        let zoom = *lock(&self.zoom);
        let pages: Vec<(String, Webview<Wry>)> = lock(&self.pages).iter().map(|(k, v)| (k.clone(), v.clone())).collect();
        for (id, page) in pages {
            match shown.iter().find(|(s, _)| *s == id).map(|(_, b)| *b) {
                Some(b) => {
                    let rect = Rect {
                        position: LogicalPosition::new(f64::from(b.x) * zoom, f64::from(b.y) * zoom).into(),
                        size: LogicalSize::new(f64::from(b.width) * zoom, f64::from(b.height) * zoom).into(),
                    };
                    let _ = page.set_bounds(rect);
                    #[cfg(target_os = "linux")]
                    crate::linux_views::place(&page, f64::from(b.x) * zoom, f64::from(b.y) * zoom, f64::from(b.width) * zoom, f64::from(b.height) * zoom);
                    let _ = page.show();
                }
                _ => {
                    let _ = page.hide();
                }
            }
        }
    }

    fn eval(&self, tab: &str, script: &str) -> Result<Value, String> {
        self.run(tab, script, true)
    }

    #[cfg(target_os = "linux")]
    fn picture(&self, tab: &str) -> Option<Vec<u8>> {
        crate::linux_page::picture(&self.page(tab)?)
    }

    #[cfg(not(target_os = "linux"))]
    fn picture(&self, _tab: &str) -> Option<Vec<u8>> {
        None
    }

    fn find(&self, tab: &str, text: &str, forward: bool, again: bool) {
        let Some(browser) = weak_browser(&self.browser) else { return };
        let (id, text) = (tab.to_owned(), text.to_owned());
        let repeat = again && lock(&self.finds).get(tab).is_some_and(|t| *t == text);
        lock(&self.finds).insert(id.clone(), text.clone());
        let script = format!("({FIND_SCRIPT})({},{},{})", json!(text), json!(forward), json!(repeat));
        if let Ok(result) = self.eval(tab, &script) {
            let active = result.get("active").and_then(Value::as_u64).unwrap_or(0);
            let matches = result.get("matches").and_then(Value::as_u64).unwrap_or(0);
            browser.found(&id, active, matches);
        }
    }

    fn print(&self, tab: &str) -> bool {
        // Later, so the call does not wait on the dialog.
        self.page(tab).is_some() && self.run(tab, PRINT_LATER, false).is_ok()
    }

    fn capture(&self, tab: &str) -> Option<Vec<u8>> {
        self.picture(tab)
    }

    fn stop_find(&self, tab: &str) {
        lock(&self.finds).remove(tab);
        let _ = self.eval(tab, "(() => { getSelection()?.removeAllRanges(); return true; })()");
    }
}

/// Moves the selection to the next (or first) match of the text and counts the matches. Case does not matter.
const FIND_SCRIPT: &str = r#"((text, forward, again) => {
  const needle = text.toLowerCase();
  const nodes = [];
  const walker = document.createTreeWalker(document.body ?? document.documentElement, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (!parent || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(parent.tagName)) continue;
    const style = getComputedStyle(parent);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    nodes.push(n);
  }
  const matches = [];
  for (const node of nodes) {
    const hay = node.data.toLowerCase();
    for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + Math.max(needle.length, 1))) matches.push({ node, at });
  }
  if (matches.length === 0) { getSelection()?.removeAllRanges(); return { active: 0, matches: 0 }; }
  const sel = getSelection();
  let current = -1;
  if (again && sel && sel.rangeCount > 0) {
    const r = sel.getRangeAt(0);
    current = matches.findIndex((m) => m.node === r.startContainer && m.at === r.startOffset);
  }
  const next = current < 0 ? (forward ? 0 : matches.length - 1) : (current + (forward ? 1 : -1) + matches.length) % matches.length;
  const m = matches[next];
  const range = document.createRange();
  range.setStart(m.node, m.at);
  range.setEnd(m.node, m.at + needle.length);
  sel.removeAllRanges();
  sel.addRange(range);
  (m.node.parentElement ?? document.body).scrollIntoView({ block: 'center' });
  return { active: next + 1, matches: matches.length };
})"#;

