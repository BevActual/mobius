//! The agent's browser tools, wired to the real browser.
use std::net::ToSocketAddrs;
use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};

use crate::page_actions::{act_script, look_script};
use crate::tabs::Browser;
use crate::tools::{TabInfo, ToolDeps};

/// The workspace file an address serves, when it is one of the person's own pages.
pub type OwnFile = Box<dyn Fn(&str) -> Option<String> + Send + Sync>;

/// A picture of a page (PNG) drawn over with what was looked at: a `data:` address of it.
pub type DrawOver = Box<dyn Fn(&[u8], &Value) -> Result<String, String> + Send + Sync>;
/// A workspace file to give a page: `{name, type, data}`, or why it may not be given.
pub type FileFor = Box<dyn Fn(&str) -> Result<Value, String> + Send + Sync>;

/// The kind of a file a page is given, by its name.
pub fn kind_of_file(name: &str) -> &'static str {
    crate::pages::content_type(std::path::Path::new(name)).split(';').next().unwrap_or_default()
}

/// How long a page is given to answer a step before it is looked at again, and to load when a step led elsewhere.
const AFTER_STEP: Duration = Duration::from_millis(60);
const AFTER_PRESS: Duration = Duration::from_millis(350);
const LEADS_ELSEWHERE: Duration = Duration::from_secs(12);

pub struct BrowserTools {
    pub browser: Arc<Browser>,
    /// Whether the person has allowed the agent to use addresses on this computer or the local network.
    pub allow_private: Box<dyn Fn() -> bool + Send + Sync>,
    /// The workspace file an address serves, when it is one of the person's own pages served by the shell.
    pub own_file: OwnFile,
    pub draw_over: DrawOver,
    pub file_for: FileFor,
    /// What a page waits for the person to answer in a box of its own.
    pub page_asks: Box<dyn Fn(&str) -> Option<String> + Send + Sync>,
}

impl ToolDeps for BrowserTools {
    fn list(&self) -> Vec<TabInfo> {
        self.browser.list().into_iter().map(|(id, url, title, active)| TabInfo { id, url, title, active }).collect()
    }

    fn allow_private(&self) -> bool {
        (self.allow_private)()
    }

    fn own_file(&self, url: &str) -> Option<String> {
        (self.own_file)(url)
    }

    fn resolve(&self, host: &str) -> Option<Vec<String>> {
        let found = (host, 443).to_socket_addrs().ok()?;
        Some(found.map(|a| a.ip().to_string()).collect())
    }

    fn open(&self, url: &str) -> String {
        self.browser.open_url(Some(url))
    }

    fn wait_for_load(&self, tab: &str, timeout: Duration) -> bool {
        self.browser.wait_for_load(tab, timeout)
    }

    fn asks(&self, tab: &str) -> Option<String> {
        (self.page_asks)(tab)
    }

    fn look(&self, tab: &str, from: usize, most: usize) -> Result<Value, String> {
        let looked = self.browser.eval(tab, &look_script(from, most)).map_err(|e| if e == "no such tab" { e } else { "the page could not be read".to_owned() })?;
        if looked.get("lines").is_some() { Ok(looked) } else { Err("the page could not be read".into()) }
    }

    fn act(&self, tab: &str, step: &Value) -> Result<Value, String> {
        let does = step["do"].as_str().unwrap_or("");
        let leads = matches!(does, "press" | "key" | "tick" | "pick");
        let done = match self.browser.eval(tab, &act_script(step)) {
            Ok(v) => v,
            Err(e) if e == "no such tab" => return Err(e),
            // A box of the page's own holds its script until the person answers.
            Err(_) if leads && self.asks(tab).is_some() => return Ok(json!({ "ok": true, "what": "pressed" })),
            // The page went elsewhere before it could say what was done.
            Err(_) if leads => json!({ "ok": true, "what": "done, and the page moved on" }),
            Err(_) => return Err("the page could not be used".into()),
        };
        std::thread::sleep(if leads { AFTER_PRESS } else { AFTER_STEP });
        if leads && self.asks(tab).is_none() {
            self.browser.wait_for_load(tab, LEADS_ELSEWHERE);
        }
        Ok(done)
    }

    fn picture(&self, tab: &str, looked: &Value) -> Result<String, String> {
        let (_, png) = self.browser.capture(tab).ok_or("the page could not be pictured")?;
        (self.draw_over)(&png, looked)
    }

    fn file(&self, path: &str) -> Result<Value, String> {
        (self.file_for)(path)
    }

    fn read(&self, tab: &str) -> Option<(String, String, String)> {
        self.browser.read(tab)
    }
}
