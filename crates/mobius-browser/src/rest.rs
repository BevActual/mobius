//! Tabs that rest: a page out of sight for a long time is let go, as Chrome's Memory Saver and Edge's sleeping tabs do,
//! and loads again when its tab is next shown or used, as far down as it was and with Back and Forward leading where
//! they did. A page with anything to lose stays: one that is pinned, private, playing, in a call, typed into, or that
//! would ask before it is left.
use std::time::Duration;

use serde_json::Value;

use crate::address::is_web_url;
use crate::tabs::{Browser, Emulation, Tab, lock};

/// How long a page is out of sight before it rests (Edge's own default).
pub const REST_AFTER: Duration = Duration::from_secs(2 * 60 * 60);

/// Whether the page has something to lose (`stay`), and how far down it is. Run where the page's own scripts are out of
/// reach. It asks the page as leaving it would ("Leave this page?"), which is how an editor says it has unsaved work.
const MAY_REST: &str = r#"(async () => {
  const playing = [...document.querySelectorAll('video, audio')].some((m) => m.srcObject || (!m.paused && !m.ended && !m.muted && m.volume > 0));
  const edited = (f) => f.matches('select') ? [...f.options].some((o) => o.selected !== o.defaultSelected) && !(f.selectedIndex === 0 && ![...f.options].some((o) => o.defaultSelected))
    : f.type === 'checkbox' || f.type === 'radio' ? f.checked !== f.defaultChecked
    : f.type === 'file' ? f.files.length > 0
    : f.type !== 'hidden' && f.value !== f.defaultValue;
  const written = [...document.querySelectorAll('input, textarea, select')].some(edited);
  const uses = await Promise.all(['camera', 'microphone', 'notifications'].map((name) => navigator.permissions.query({ name }).then((p) => p.state === 'granted', () => false)));
  if (playing || written || uses.some(Boolean) || document.pictureInPictureElement) return { stay: true };
  const leave = document.createEvent('BeforeUnloadEvent');
  leave.initEvent('beforeunload', false, true);
  window.dispatchEvent(leave);
  return { stay: leave.defaultPrevented || !!leave.returnValue, x: scrollX, y: scrollY };
})()"#;

/// Scrolls the page back to where it was, waiting a few seconds for it to be long enough, unless the person scrolls first.
const BACK_TO_PLACE: &str = r#"(async (x, y) => {
  let set = scrollY;
  for (let i = 0; i < 25 && Math.abs(scrollY - set) < 2; i++) {
    scrollTo({ left: x, top: y, behavior: 'instant' });
    if (Math.abs(scrollY - y) < 2) return;
    set = scrollY;
    await new Promise((done) => setTimeout(done, 200));
  }
})"#;

/// A page served by this computer: something being built (Code's preview), or one of the person's own pages. Its state
/// is often nowhere but in the page, and loading it again may not work.
fn is_local(url: &str) -> bool {
    url::Url::parse(url).ok().is_none_or(|u| match u.host() {
        Some(url::Host::Domain(name)) => name == "localhost",
        Some(url::Host::Ipv4(ip)) => ip.is_loopback(),
        Some(url::Host::Ipv6(ip)) => ip.is_loopback(),
        None => true,
    })
}

impl Tab {
    /// Whether the tab may rest, as far as the tab itself tells; the page is asked after that.
    fn may_rest(&self, idle: Duration) -> bool {
        !(self.resting || self.stays || self.typed || self.pinned || self.private || self.loading || self.audible || self.driver.is_some())
            && self.emulation == Emulation::default()
            && self.seen.elapsed() >= idle
            && is_web_url(&self.url)
            && !is_local(&self.url)
    }
}

impl Browser {
    /// Lets the page of every tab rest that has been out of sight for `idle` and has nothing to lose. Returns how many.
    /// Asks the pages, so not on a thread anything waits for.
    pub fn rest_idle(&self, idle: Duration) -> usize {
        let ready: Vec<String> = {
            let s = lock(&self.state);
            let shown = s.pages();
            s.tabs.iter().filter(|t| t.may_rest(idle) && !shown.iter().any(|(id, _)| *id == t.id)).map(|t| t.id.clone()).collect()
        };
        ready.iter().filter(|id| self.rest(id, idle)).count()
    }

    fn rest(&self, id: &str, idle: Duration) -> bool {
        // Asked first: a tab that has no page yet (kept from the last start, not shown since) must not get one for this.
        let Some(trail) = self.engine.trail(id) else { return false };
        // A page that does not answer is not let go: it may be waiting for the person in a box of its own.
        let said = self.engine.eval(id, MAY_REST);
        if !said.as_ref().is_ok_and(|a| a["stay"] == Value::Bool(false)) {
            eprintln!("[mobius] browser: an idle page stays ({said:?})");
        }
        let answer = said.ok().filter(|a| a["stay"] == Value::Bool(false));
        let rested = {
            let mut s = lock(&self.state);
            let shown = s.pages().iter().any(|(shown, _)| shown == id);
            let Some(tab) = s.tabs.iter_mut().find(|t| t.id == id) else { return false };
            let Some(answer) = answer else {
                tab.stays = true;
                return false;
            };
            // It may have been shown or used while its page answered.
            if shown || !tab.may_rest(idle) {
                return false;
            }
            tab.resting = self.engine.rest(id, &tab.url, tab.zoom, tab.muted);
            if tab.resting {
                tab.trail.behind.extend(trail.behind);
                tab.trail.ahead.splice(0..0, trail.ahead);
                tab.can_back = false;
                tab.can_forward = false;
                tab.waking = true;
                tab.place = Some((answer["x"].as_f64().unwrap_or(0.0), answer["y"].as_f64().unwrap_or(0.0)));
            }
            tab.resting
        };
        if rested {
            // Shown in the meantime: its page is made again at once.
            self.layout();
            self.publish();
        }
        rested
    }

    /// Back or Forward from a page that came back from a rest, to where it had been before: the page is made anew there,
    /// so the engine's own history does not say the way back is forward.
    pub(crate) fn along_trail(&self, id: &str, forward: bool) {
        let Some(own) = self.engine.trail(id) else { return };
        {
            let mut s = lock(&self.state);
            let Some(tab) = s.tabs.iter_mut().find(|t| t.id == id) else { return };
            let to = if forward { (!tab.trail.ahead.is_empty()).then(|| tab.trail.ahead.remove(0)) } else { tab.trail.behind.pop() };
            let Some(to) = to else { return };
            let from = std::mem::replace(&mut tab.url, to);
            if !self.engine.rest(id, &tab.url, tab.zoom, tab.muted) {
                let to = std::mem::replace(&mut tab.url, from);
                if forward { tab.trail.ahead.insert(0, to) } else { tab.trail.behind.push(to) }
                return;
            }
            tab.trail.behind.extend(own.behind);
            tab.trail.ahead.splice(0..0, own.ahead);
            if forward { tab.trail.behind.push(from) } else { tab.trail.ahead.insert(0, from) }
            tab.can_back = false;
            tab.can_forward = false;
            tab.loading = true;
            tab.icon = None;
            tab.icon_from = None;
            tab.place = None;
        }
        self.layout();
        self.publish();
    }

    /// A page has loaded: one back from a rest goes to where it was scrolled. Asks the page, so not on a thread anything
    /// waits for.
    pub fn back_to_place(&self, id: &str) {
        let place = lock(&self.state).tabs.iter_mut().find(|t| t.id == id).and_then(|t| t.place.take());
        if let Some((x, y)) = place.filter(|p| p.0 > 0.0 || p.1 > 0.0) {
            let _ = self.engine.eval(id, &format!("{BACK_TO_PLACE}({x}, {y})"));
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use serde_json::json;

    use super::*;
    use crate::engine::fake::FakeEngine;
    use crate::engine::{Bounds, Trail};
    use crate::tabs::Driver;

    const NOW: Duration = Duration::ZERO;
    const PLACE: Bounds = Bounds { x: 0, y: 0, width: 800, height: 600 };

    /// Two loaded tabs, the second in sight; the engine lets a page rest that says it has nothing to lose.
    fn two() -> (Browser, Arc<FakeEngine>, String, String) {
        let engine = Arc::new(FakeEngine::default());
        let b = Browser::new(engine.clone(), Arc::new(|_, _| {}), Box::new(|_, _| {}));
        b.set_bounds(Some(PLACE));
        let (one, two) = (b.open_url(Some("https://a.example/2")), b.open_url(Some("https://b.example/")));
        b.navigated(&one, "https://a.example/2", true, true);
        b.navigated(&two, "https://b.example/", false, false);
        b.finished(&one);
        b.finished(&two);
        page(&engine, &one, &["https://a.example/1"], &["https://a.example/3"]);
        page(&engine, &two, &[], &[]);
        engine.answer("beforeunload", Ok(json!({ "stay": false, "x": 0, "y": 640 })));
        (b, engine, one, two)
    }
    fn page(engine: &FakeEngine, tab: &str, behind: &[&str], ahead: &[&str]) {
        let own = |list: &[&str]| list.iter().map(|u| (*u).to_owned()).collect();
        engine.trails.lock().unwrap().insert(tab.to_owned(), Trail { behind: own(behind), ahead: own(ahead) });
    }
    fn rests(engine: &FakeEngine) -> Vec<String> {
        engine.calls().into_iter().filter(|c| c.starts_with("rest ")).collect()
    }
    fn tab(b: &Browser, id: &str) -> Value {
        b.state()["tabs"].as_array().unwrap().iter().find(|t| t["id"] == id).unwrap().clone()
    }

    #[test]
    fn a_page_out_of_sight_rests_and_its_tab_stays_as_it_was() {
        let (b, engine, one, _) = two();
        b.titled(&one, "Second page");
        assert_eq!(b.rest_idle(Duration::from_secs(60)), 0, "only after its time");
        assert_eq!(b.rest_idle(NOW), 1, "the one in sight stays");
        assert_eq!(rests(&engine), [format!("rest {one} https://a.example/2 1 false")]);
        let t = tab(&b, &one);
        assert_eq!((&t["resting"], &t["title"], &t["url"]), (&json!(true), &json!("Second page"), &json!("https://a.example/2")));
        assert_eq!((&t["canGoBack"], &t["canGoForward"]), (&json!(true), &json!(true)));
        assert_eq!(b.rest_idle(NOW), 0, "it rests once");
        assert_eq!(b.list().into_iter().find(|t| t.0 == one).unwrap().1, "https://a.example/2");
    }

    #[test]
    fn a_page_with_something_to_lose_stays() {
        let (b, engine, one, _) = two();
        let stays = |why: &str| assert_eq!(b.rest_idle(NOW), 0, "{why}");
        b.pin(&one, true);
        stays("pinned");
        b.pin(&one, false);
        b.set_driver(&one, Some(Driver::Reading));
        stays("in use by Mobius");
        b.set_driver(&one, None);
        b.typed(&one);
        stays("typed into");
        b.new_page(&one);
        b.loading(&one, true);
        stays("loading");
        b.loading(&one, false);
        b.navigated(&one, "http://127.0.0.1:5173/", false, false);
        stays("served by this computer");
        b.navigated(&one, "https://a.example/2", false, false);
        engine.answer("beforeunload", Ok(json!({ "stay": true })));
        stays("the page says so");
        engine.answer("beforeunload", Ok(json!({ "stay": false })));
        let asked = engine.scripts.lock().unwrap().len();
        stays("asked once, until it is seen again");
        assert_eq!(engine.scripts.lock().unwrap().len(), asked);
        b.read(&one);
        assert_eq!(b.rest_idle(NOW), 1);
        assert_eq!(rests(&engine).len(), 1);
    }

    #[test]
    fn a_page_that_does_not_answer_or_was_never_made_is_left_alone() {
        let (b, engine, one, _) = two();
        engine.answer("beforeunload", Err("the page did not answer".into()));
        assert_eq!(b.rest_idle(NOW), 0);
        b.read(&one);
        engine.trails.lock().unwrap().clear();
        let asked = engine.scripts.lock().unwrap().len();
        assert_eq!(b.rest_idle(NOW), 0);
        assert_eq!(engine.scripts.lock().unwrap().len(), asked, "asking would make its page");
    }

    #[test]
    fn a_page_that_comes_back_goes_to_its_place_and_is_no_new_visit() {
        let engine = Arc::new(FakeEngine::default());
        let visits = Arc::new(std::sync::Mutex::new(0));
        let seen = visits.clone();
        let b = Browser::new(engine.clone(), Arc::new(|_, _| {}), Box::new(move |_, _| *seen.lock().unwrap() += 1));
        let id = b.open_url(Some("https://a.example/"));
        b.navigated(&id, "https://a.example/", false, false);
        b.finished(&id);
        page(&engine, &id, &[], &[]);
        engine.answer("beforeunload", Ok(json!({ "stay": false, "x": 0, "y": 640 })));
        assert_eq!((b.rest_idle(NOW), *visits.lock().unwrap()), (1, 1));
        b.set_bounds(Some(PLACE));
        b.loading(&id, true);
        assert_eq!(tab(&b, &id)["resting"], false);
        b.finished(&id);
        assert_eq!(*visits.lock().unwrap(), 1);
        b.back_to_place(&id);
        b.back_to_place(&id);
        let scrolls = engine.scripts.lock().unwrap().iter().filter(|(_, s)| s.ends_with("(0, 640)")).count();
        assert_eq!(scrolls, 1, "once");
        b.finished(&id);
        assert_eq!(*visits.lock().unwrap(), 2, "the next load is a visit again");
    }

    #[test]
    fn back_and_forward_lead_where_they_did_after_a_rest() {
        let (b, engine, one, _) = two();
        b.rest_idle(NOW);
        // Shown again: a page with no history of its own, on the address it was on.
        page(&engine, &one, &[], &[]);
        b.navigated(&one, "https://a.example/2", false, false);
        b.back(&one);
        page(&engine, &one, &[], &[]);
        b.navigated(&one, "https://a.example/1", false, false);
        let t = tab(&b, &one);
        assert_eq!((&t["canGoBack"], &t["canGoForward"]), (&json!(false), &json!(true)));
        b.back(&one);
        for to in ["https://a.example/2", "https://a.example/3"] {
            b.forward(&one);
            page(&engine, &one, &[], &[]);
            b.navigated(&one, to, false, false);
        }
        assert_eq!(tab(&b, &one)["canGoForward"], false);
        let went: Vec<String> = rests(&engine).iter().filter_map(|c| c.split(' ').nth(2).map(str::to_owned)).collect();
        assert_eq!(went, ["https://a.example/2", "https://a.example/1", "https://a.example/2", "https://a.example/3"]);
        // A link followed from there: the engine knows the way back to that page, and before it the trail goes on.
        b.navigated(&one, "https://a.example/4", true, false);
        b.back(&one);
        assert!(engine.calls().contains(&format!("back {one}")));
        b.navigated(&one, "https://a.example/3", false, true);
        assert_eq!(tab(&b, &one)["canGoBack"], true);
        b.back(&one);
        assert_eq!(rests(&engine).last().unwrap(), &format!("rest {one} https://a.example/2 1 false"));
    }

    #[test]
    fn a_link_followed_after_coming_back_drops_what_was_ahead() {
        let (b, engine, one, _) = two();
        b.rest_idle(NOW);
        page(&engine, &one, &[], &[]);
        b.navigated(&one, "https://a.example/2", false, false);
        assert_eq!(tab(&b, &one)["canGoForward"], true);
        b.navigated(&one, "https://a.example/other", true, false);
        let t = tab(&b, &one);
        assert_eq!((&t["canGoBack"], &t["canGoForward"]), (&json!(true), &json!(false)));
    }
}
