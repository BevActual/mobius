//! A look at a page with no tab of its own, for what the person asked Mobius to watch. It opens out of sight with their
//! own sign-ins, is read, and closes. Nothing on it is pressed or filled in.
use std::time::{Duration, Instant};

use serde_json::Value;

use crate::tabs::Browser;

/// As much of a page as is read.
const MOST: usize = 3_000_000;
const SCRIPT: &str = "(() => ({ url: location.href, ready: document.readyState, secret: !!document.querySelector('input[type=password]'), html: document.documentElement ? document.documentElement.outerHTML.slice(0, 3000000) : '' }))()";

pub struct Glance {
    pub url: String,
    pub html: String,
    /// It asks for a password.
    pub secret: bool,
}

impl Browser {
    /// Reads a page out of sight, once it has stopped changing. `None` when it did not load in time.
    pub fn glance(&self, url: &str, most: Duration) -> Option<Glance> {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
        if !self.allows_navigation(url) || url.starts_with("data:") {
            return None;
        }
        let tab = format!("glance-{}", NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
        self.engine.open(&tab, url);
        self.engine.mute(&tab, true);
        let began = Instant::now();
        let (mut last, mut same, mut woken) = (None::<Glance>, 0, false);
        while began.elapsed() < most && same < 3 {
            std::thread::sleep(Duration::from_millis(400));
            let got = self.engine.eval(&tab, SCRIPT).ok().filter(|v| v["url"].as_str().is_some_and(|u| u.starts_with("http")) && v["ready"] != "loading");
            let Some(got) = got else {
                // The engine makes no page before the first one is shown: sending it somewhere makes this one.
                if !woken && last.is_none() && began.elapsed() > Duration::from_secs(3) {
                    woken = true;
                    self.engine.navigate(&tab, url);
                }
                continue;
            };
            let text = |k: &str| got[k].as_str().unwrap_or("").to_owned();
            let now = Glance { url: text("url"), html: text("html"), secret: got["secret"] == Value::Bool(true) };
            let still = last.as_ref().is_some_and(|l| l.url == now.url && l.html.len().abs_diff(now.html.len()) < 200);
            same = if still { same + 1 } else { 0 };
            last = Some(now);
        }
        self.engine.close(&tab);
        last.filter(|l| !l.html.is_empty() && l.html.len() <= MOST * 4)
    }
}
