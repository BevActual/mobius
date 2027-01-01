//! Every browser tab: which are open, which is showing, what each page is called and where it is. The pages
//! themselves live in the engine; this is the application's side of them.
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use base64::Engine as _;
use serde_json::{Value, json};

use crate::address::{Address, is_web_url, resolve_address};
use crate::engine::{Bounds, Engine, Trail};
use crate::page_actions::{READ_SCRIPT, SELECTION_SCRIPT};

pub const START_PAGE: &str = "data:text/html;charset=utf-8,%3C!doctype%20html%3E%3Cmeta%20charset%3D%22utf-8%22%3E%3Ctitle%3ENew%20tab%3C%2Ftitle%3E%3Cmeta%20name%3D%22color-scheme%22%20content%3D%22light%20dark%22%3E%3Cbody%20style%3D%22font%3A14px%20system-ui%3Bdisplay%3Agrid%3Bplace-items%3Acenter%3Bheight%3A100vh%3Bmargin%3A0%3Bcolor%3A%236e6e73%22%3E%3Cp%3EType%20an%20address%2C%20or%20ask%20a%20question.";

/// Called when a page has finished loading: `(url, title)`.
pub type VisitFn = Box<dyn Fn(&str, &str) + Send + Sync>;

/// Tells the interface something happened: `(event name, payload)`.
pub type Notify = Arc<dyn Fn(&str, Value) + Send + Sync>;

#[derive(Debug, Clone)]
pub(crate) struct Tab {
    pub(crate) id: String,
    pub(crate) url: String,
    title: String,
    pub(crate) loading: bool,
    pub(crate) can_back: bool,
    pub(crate) can_forward: bool,
    pub(crate) icon: Option<String>,
    pub(crate) icon_from: Option<String>,
    pub(crate) pinned: bool,
    /// The page finished loading before it had a title: the first title it gets goes to history too.
    untitled_visit: bool,
    /// Who is using the tab while a task runs: Mobius reading it, Mobius driving it, or the person who took over.
    pub(crate) driver: Option<Driver>,
    /// How much the page's content is scaled: 1 is its own size.
    pub(crate) zoom: f64,
    /// The page is playing sound, and whether the person silenced it.
    pub(crate) audible: bool,
    pub(crate) muted: bool,
    /// The shell itself sent the page somewhere (an address typed, back, forward, reload): not a link to peek at.
    sent: bool,
    /// How the page is told it is shown: a narrower screen and a light or dark preference (Code's Preview).
    pub(crate) emulation: Emulation,
    /// A private tab: nothing it visits is remembered (history, reopen, the kept session), and its page keeps its
    /// cookies and storage apart from the others, in memory only.
    pub(crate) private: bool,
    /// Resting (rest.rs): the tab was out of sight so long that its page was let go. It loads again when it is shown.
    pub(crate) resting: bool,
    /// Loading again after a rest: not a new visit.
    pub(crate) waking: bool,
    /// When the page was last in sight or used.
    pub(crate) seen: Instant,
    /// Something was typed into the page since it opened, by the person or by Mobius: it may be nowhere but there.
    pub(crate) typed: bool,
    /// Asked to rest since it was last in sight, and has something to lose: not asked again until it is seen.
    pub(crate) stays: bool,
    /// Where the page had been before a rest, and how far down it was.
    pub(crate) trail: Trail,
    pub(crate) place: Option<(f64, f64)>,
}

/// A screen the page is told it has, so its media queries answer as they would there. None is the tab's own.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Emulation {
    /// The page's width in CSS pixels, from 200 to 3840; its height stays the tab's own.
    pub width: Option<u32>,
    /// What `prefers-color-scheme` answers.
    pub scheme: Option<Scheme>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scheme {
    Light,
    Dark,
}

impl Scheme {
    pub fn parse(s: &str) -> Option<Scheme> {
        match s {
            "light" => Some(Scheme::Light),
            "dark" => Some(Scheme::Dark),
            _ => None,
        }
    }
    pub fn as_str(self) -> &'static str {
        match self {
            Scheme::Light => "light",
            Scheme::Dark => "dark",
        }
    }
}

/// The widths a page may be told it has.
const EMULATED_WIDTH: (u32, u32) = (200, 3840);

impl Tab {
    fn new(id: String) -> Tab {
        Tab { id, url: String::new(), title: String::new(), loading: true, can_back: false, can_forward: false, icon: None, icon_from: None, pinned: false, untitled_visit: false, driver: None, zoom: 1.0, audible: false, muted: false, sent: false, emulation: Emulation::default(), private: false, resting: false, waking: false, seen: Instant::now(), typed: false, stays: false, trail: Trail::default(), place: None }
    }
}

impl Tab {
    fn used(&mut self) {
        self.seen = Instant::now();
        self.stays = false;
    }
}

fn host_of(url: &str) -> Option<String> {
    url::Url::parse(url).ok()?.host_str().map(|h| h.trim_start_matches("www.").to_ascii_lowercase())
}

/// The page zoom a tab may have, as browsers allow it (25% to 500%).
pub const ZOOM_RANGE: (f64, f64) = (0.25, 5.0);

/// Who is using a tab while a task runs. With none, the tab is simply the person's.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Driver {
    /// Mobius reads it and changes nothing.
    Reading,
    /// Mobius opens, clicks and types in it.
    Mobius,
    /// The person took over from Mobius: the tab is theirs until they hand back.
    Yours,
}

impl Driver {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Driver::Reading => "reading",
            Driver::Mobius => "mobius",
            Driver::Yours => "yours",
        }
    }
}

/// How many closed pages are remembered for reopening.
const MAX_CLOSED: usize = 20;

#[derive(Default)]
pub(crate) struct State {
    pub(crate) tabs: Vec<Tab>,
    active: Option<String>,
    counter: u64,
    bounds: Option<Bounds>,
    /// Mobius is locked: no page shows, wherever the window says its place is.
    covered: bool,
    closed: Vec<String>,
    /// Split view: the tab in the first place and the tab beside it. The active tab is one of the two.
    split: Option<(String, String)>,
    beside_bounds: Option<Bounds>,
    /// Peek: a page opened over the others for a look, not one of the tabs until it is kept.
    peek: Option<Tab>,
    peek_bounds: Option<Bounds>,
    /// The tabs in sight after the last layout.
    in_sight: Vec<String>,
}

fn roomy(bounds: Option<Bounds>) -> Option<Bounds> {
    bounds.filter(|b| b.width > 0 && b.height > 0)
}

impl State {
    /// A tab, or the page being peeked at: what the engine reports about a page goes to either.
    fn page_mut(&mut self, id: &str) -> Option<&mut Tab> {
        match self.tabs.iter_mut().find(|t| t.id == id) {
            Some(tab) => Some(tab),
            None => self.peek.as_mut().filter(|p| p.id == id),
        }
    }

    /// The pages to show and where: the active one, or both halves of a split once the second has its place.
    /// Nothing while the page area is hidden (an overlay is up), so the second page hides with the first.
    pub(crate) fn pages(&self) -> Vec<(String, Bounds)> {
        if self.covered {
            return Vec::new();
        }
        let Some(bounds) = roomy(self.bounds) else { return Vec::new() };
        // A peek shows alone, in its card: the window draws a picture of the pages under it.
        if let (Some(peek), Some(card)) = (&self.peek, roomy(self.peek_bounds)) {
            return vec![(peek.id.clone(), card)];
        }
        let shown: Vec<(String, Bounds)> = match (&self.split, roomy(self.beside_bounds)) {
            (Some((first, second)), Some(beside)) => vec![(first.clone(), bounds), (second.clone(), beside)],
            _ => self.active.iter().map(|id| (id.clone(), bounds)).collect(),
        };
        shown.into_iter().map(|(id, b)| { let b = self.narrowed(&id, b); (id, b) }).collect()
    }

    /// A tab told it has a narrower screen is that wide, centred in its place: the page really is that wide, so its
    /// layout and media queries answer as on that screen, in every engine. A width wider than the place stays the
    /// place's.
    fn narrowed(&self, id: &str, place: Bounds) -> Bounds {
        let Some(tab) = self.tabs.iter().find(|t| t.id == id) else { return place };
        let Some(width) = tab.emulation.width else { return place };
        let wide = (f64::from(width) * tab.zoom).round() as i32;
        if wide >= place.width {
            return place;
        }
        Bounds { x: place.x + (place.width - wide) / 2, width: wide, ..place }
    }
}

pub struct Browser {
    pub(crate) engine: Arc<dyn Engine>,
    pub(crate) state: Mutex<State>,
    notify: Notify,
    /// Called when a page has finished loading in a tab: `(url, title)`.
    on_visit: VisitFn,
}

pub(crate) fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

/// What the window knows of a tab: only plain web addresses are shown.
fn shown_url(url: &str) -> &str {
    if is_web_url(url) { url } else { "" }
}

impl Browser {
    pub fn new(engine: Arc<dyn Engine>, notify: Notify, on_visit: VisitFn) -> Browser {
        Browser { engine, state: Mutex::new(State::default()), notify, on_visit }
    }

    pub(crate) fn publish(&self) {
        (self.notify)("mobius:browser-state", self.state());
    }

    pub fn state(&self) -> Value {
        let s = lock(&self.state);
        let tabs: Vec<Value> = s
            .tabs
            .iter()
            .map(|t| {
                let url = shown_url(&t.url);
                json!({
                    "id": t.id, "url": url, "title": if t.title.is_empty() { if url.is_empty() { "New tab" } else { url } } else { t.title.as_str() },
                    "loading": t.loading, "canGoBack": t.can_back || !t.trail.behind.is_empty(), "canGoForward": t.can_forward || !t.trail.ahead.is_empty(), "pinned": t.pinned, "active": s.active.as_deref() == Some(t.id.as_str()), "icon": t.icon, "driver": t.driver.map(Driver::as_str),
                    "zoom": t.zoom, "audible": t.audible, "muted": t.muted, "private": t.private, "resting": t.resting,
                    "emulation": if t.emulation == Emulation::default() { Value::Null } else { json!({ "width": t.emulation.width, "colorScheme": t.emulation.scheme.map(Scheme::as_str) }) },
                })
            })
            .collect();
        let split = s.split.as_ref().map(|(first, second)| json!({ "first": first, "second": second }));
        let peek = s.peek.as_ref().map(|p| json!({ "url": shown_url(&p.url), "title": if p.title.is_empty() { shown_url(&p.url) } else { p.title.as_str() }, "loading": p.loading }));
        json!({ "tabs": tabs, "activeId": s.active, "beside": s.split.as_ref().map(|(_, second)| second), "split": split, "peek": peek })
    }

    pub(crate) fn layout(&self) {
        let pages = {
            let mut s = lock(&self.state);
            let pages = s.pages();
            let now: Vec<String> = pages.iter().map(|(id, _)| id.clone()).collect();
            let before = std::mem::replace(&mut s.in_sight, now);
            for tab in &mut s.tabs {
                if before.contains(&tab.id) || pages.iter().any(|(id, _)| *id == tab.id) {
                    tab.used();
                }
            }
            pages
        };
        self.engine.layout(&pages);
    }

    /// Opens a new tab (on the start page when there is no address) and makes it the active one.
    pub fn open_url(&self, url: Option<&str>) -> String {
        let id = {
            let mut s = lock(&self.state);
            s.counter += 1;
            let id = format!("tab-{}", s.counter);
            s.tabs.push(Tab::new(id.clone()));
            id
        };
        self.engine.open(&id, url.unwrap_or(START_PAGE));
        self.activate(&id);
        id
    }

    /// Opens a private tab (on the start page when there is no address) and makes it the active one. None when the
    /// engine has no private pages.
    pub fn open_private(&self, url: Option<&str>) -> Option<String> {
        let id = {
            let mut s = lock(&self.state);
            s.counter += 1;
            let id = format!("tab-{}", s.counter);
            let mut tab = Tab::new(id.clone());
            tab.private = true;
            s.tabs.push(tab);
            id
        };
        if !self.engine.open_private(&id, url.unwrap_or(START_PAGE)) {
            lock(&self.state).tabs.retain(|t| t.id != id);
            return None;
        }
        self.activate(&id);
        Some(id)
    }

    /// Whether a tab is private (see `open_private`).
    #[must_use]
    pub fn is_private(&self, id: &str) -> bool {
        lock(&self.state).tabs.iter().any(|t| t.id == id && t.private)
    }

    /// A page asked for a new window or tab: it opens as a tab, a private one when it came from a private tab (so the
    /// page it opens shares its sign-in, and is not remembered either).
    pub fn new_window_from(&self, opener: &str, url: &str) {
        if !self.is_private(opener) {
            return self.new_window(url);
        }
        if let Address::Url(u) = resolve_address(url) {
            self.open_private(Some(&u));
        }
    }

    /// The address bar's "new tab" button and the launcher: an address opens it, a question or nothing opens a blank tab.
    pub fn open(&self, input: Option<&str>) -> Option<String> {
        match input.map(str::trim).filter(|i| !i.is_empty()) {
            Some(text) => match resolve_address(text) {
                Address::Url(url) => Some(self.open_url(Some(&url))),
                _ => None,
            },
            None => Some(self.open_url(None)),
        }
    }

    /// Opens the page that was closed last, if one is remembered.
    pub fn reopen_closed(&self) -> Option<String> {
        let url = lock(&self.state).closed.pop()?;
        Some(self.open_url(Some(&url)))
    }

    /// Another tab on the same page, right after this one. A blank tab gives a blank tab.
    pub fn duplicate(&self, id: &str) -> Option<String> {
        let (url, private) = lock(&self.state).tabs.iter().find(|t| t.id == id).map(|t| (t.url.clone(), t.private))?;
        let url = is_web_url(&url).then_some(url.as_str());
        let copy = if private { self.open_private(url)? } else { self.open_url(url) };
        {
            let mut s = lock(&self.state);
            if let (Some(from), Some(at)) = (s.tabs.iter().position(|t| t.id == id), s.tabs.iter().position(|t| t.id == copy)) {
                let tab = s.tabs.remove(at);
                s.tabs.insert(from + 1, tab);
            }
        }
        self.publish();
        Some(copy)
    }

    /// Pinned tabs stay at the front. Pinning moves a tab to the end of the pinned ones; unpinning to the front of the others.
    pub fn pin(&self, id: &str, pinned: bool) {
        {
            let mut s = lock(&self.state);
            let Some(at) = s.tabs.iter().position(|t| t.id == id) else { return };
            if s.tabs[at].pinned == pinned {
                return;
            }
            let mut tab = s.tabs.remove(at);
            tab.pinned = pinned;
            let front = s.tabs.iter().take_while(|t| t.pinned).count();
            s.tabs.insert(front, tab);
        }
        self.publish();
    }

    /// Moves a tab to a place in the strip, but never across the line between pinned and ordinary tabs.
    pub fn move_tab(&self, id: &str, to: usize) {
        {
            let mut s = lock(&self.state);
            let Some(at) = s.tabs.iter().position(|t| t.id == id) else { return };
            let tab = s.tabs.remove(at);
            let pinned = s.tabs.iter().filter(|t| t.pinned).count();
            let (low, high) = if tab.pinned { (0, pinned) } else { (pinned, s.tabs.len()) };
            s.tabs.insert(to.clamp(low, high), tab);
        }
        self.publish();
    }

    pub fn activate(&self, id: &str) {
        {
            let mut s = lock(&self.state);
            if !s.tabs.iter().any(|t| t.id == id) {
                return;
            }
            // A tab outside the split ends it; one of its two pages only takes the keys, and both stay where they are.
            if s.split.as_ref().is_some_and(|(first, second)| first != id && second != id) {
                s.split = None;
            }
            s.active = Some(id.to_owned());
        }
        self.layout();
        self.publish();
    }

    /// Shows `id` beside the active tab (split view), or ends the split with `None`. A tab that is not open, or is the
    /// active one, ends it too.
    pub fn show_beside(&self, id: Option<&str>) {
        {
            let mut s = lock(&self.state);
            let active = s.active.clone();
            s.split = match (active, id) {
                (Some(active), Some(id)) if active != id && s.tabs.iter().any(|t| t.id == id) => Some((active, id.to_owned())),
                _ => None,
            };
        }
        self.layout();
        self.publish();
    }

    /// Where the page beside goes in split view; `None` until the window has drawn its place.
    pub fn set_beside_bounds(&self, bounds: Option<Bounds>) {
        lock(&self.state).beside_bounds = bounds;
        self.layout();
    }

    /// Scales a tab's page; the factor is kept within `ZOOM_RANGE` (anything else, or not a number, is refused).
    pub fn set_zoom(&self, id: &str, factor: f64) {
        if !factor.is_finite() {
            return;
        }
        let factor = factor.clamp(ZOOM_RANGE.0, ZOOM_RANGE.1);
        if !self.has_tab(id) {
            return;
        }
        self.update(id, |t| t.zoom = factor);
        self.engine.zoom_page(id, factor);
        self.layout();
    }

    /// Tells a tab's page it is shown on another screen: a width (kept within 200 to 3840) and a light or dark
    /// preference. `Emulation::default()` gives the page back its own. The tab keeps it as it navigates.
    pub fn emulate(&self, id: &str, emulation: Emulation) {
        if !self.has_tab(id) {
            return;
        }
        let emulation = Emulation { width: emulation.width.map(|w| w.clamp(EMULATED_WIDTH.0, EMULATED_WIDTH.1)), ..emulation };
        self.update(id, |t| t.emulation = emulation);
        self.engine.emulate(id, emulation);
        self.layout();
    }

    /// Silences a tab's page, or lets it be heard again.
    pub fn mute(&self, id: &str, muted: bool) {
        if !self.has_tab(id) {
            return;
        }
        self.update(id, |t| t.muted = muted);
        self.engine.mute(id, muted);
    }

    /// The page's zoom changed on its own (Ctrl and the mouse wheel): the tab says the new factor.
    pub fn zoomed(&self, id: &str, factor: f64) {
        if !factor.is_finite() {
            return;
        }
        let changed = lock(&self.state).tabs.iter().any(|t| t.id == id && (t.zoom - factor).abs() > 1e-6);
        if changed {
            self.update(id, |t| t.zoom = factor);
        }
    }

    /// The engine says whether a tab's page is playing sound now.
    pub fn audible(&self, id: &str, audible: bool) {
        let changed = lock(&self.state).tabs.iter().any(|t| t.id == id && t.audible != audible);
        if changed {
            self.update(id, |t| t.audible = audible);
        }
    }

    /// A page took the keyboard (the person clicked in it): in a split, it becomes the active tab where it stands.
    pub fn focused(&self, id: &str) {
        {
            let mut s = lock(&self.state);
            let in_split = s.split.as_ref().is_some_and(|(first, second)| first == id || second == id);
            if !in_split || s.active.as_deref() == Some(id) {
                return;
            }
            s.active = Some(id.to_owned());
        }
        self.publish();
    }

    pub fn close(&self, id: &str) {
        let next = {
            let mut s = lock(&self.state);
            let Some(index) = s.tabs.iter().position(|t| t.id == id) else { return };
            let gone = s.tabs.remove(index);
            if is_web_url(&gone.url) && !gone.private {
                s.closed.push(gone.url);
                if s.closed.len() > MAX_CLOSED {
                    s.closed.remove(0);
                }
            }
            // Closing one half of a split leaves the other, on its own.
            if let Some((first, second)) = s.split.take_if(|(first, second)| first == id || second == id) {
                s.active = Some(if first == id { second } else { first });
            } else if s.active.as_deref() == Some(id) {
                s.active = s.tabs.get(index).or_else(|| index.checked_sub(1).and_then(|i| s.tabs.get(i))).map(|t| t.id.clone());
            }
            s.active.clone()
        };
        self.engine.close(id);
        match next {
            None => {
                self.open_url(None);
            }
            Some(n) => self.activate(&n),
        }
    }

    /// `navigated`, `ask`, `blocked` or `empty`.
    pub fn navigate(&self, id: &str, input: &str) -> &'static str {
        match resolve_address(input) {
            Address::Ask(_) => "ask",
            Address::Empty => "empty",
            Address::Blocked(_) => "blocked",
            Address::Url(url) => {
                match lock(&self.state).tabs.iter_mut().find(|t| t.id == id) {
                    Some(t) => t.sent = true,
                    None => return "blocked",
                }
                self.engine.navigate(id, &url);
                "navigated"
            }
        }
    }

    /// Marks a tab as sent somewhere by the shell, if `may` allows it; says whether it did.
    fn send(&self, id: &str, may: impl Fn(&Tab) -> bool) -> bool {
        let mut s = lock(&self.state);
        match s.tabs.iter_mut().find(|t| t.id == id && may(t)) {
            Some(t) => {
                t.sent = true;
                true
            }
            None => false,
        }
    }

    pub fn back(&self, id: &str) {
        if self.send(id, |t| t.can_back) {
            self.engine.back(id);
        } else {
            self.along_trail(id, false);
        }
    }

    pub fn forward(&self, id: &str) {
        if self.send(id, |t| t.can_forward) {
            self.engine.forward(id);
        } else {
            self.along_trail(id, true);
        }
    }

    pub fn reload(&self, id: &str) {
        if self.send(id, |_| true) {
            self.engine.reload(id);
        }
    }

    /// `None` hides the page, which is how overlays (launcher, menus) get drawn above the native view.
    pub fn set_bounds(&self, bounds: Option<Bounds>) {
        lock(&self.state).bounds = bounds;
        self.layout();
    }

    /// Takes every page out of sight, and back where it was.
    pub fn cover(&self, on: bool) {
        lock(&self.state).covered = on;
        self.layout();
    }

    /// A picture of the showing page as a JPEG data address, or none when there is none to take.
    pub fn picture(&self) -> Option<String> {
        let id = lock(&self.state).active.clone()?;
        let bytes = self.engine.picture(&id)?;
        (!bytes.is_empty()).then(|| format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
    }

    /// The tab's title (or its address when it has none) and what the engine gives back for it, when the tab is there.
    fn of_tab<T>(&self, id: &str, get: impl FnOnce(&str) -> Option<T>) -> Option<(String, T)> {
        let name = {
            let s = lock(&self.state);
            let tab = s.tabs.iter().find(|t| t.id == id)?;
            [&tab.title, &tab.url].into_iter().map(|t| t.trim()).find(|t| !t.is_empty()).unwrap_or("Page").to_owned()
        };
        get(id).map(|got| (name, got))
    }

    /// Open the print dialog for a tab's page. False when there is no such tab or the engine cannot print.
    pub fn print(&self, id: &str) -> bool {
        lock(&self.state).tabs.iter().any(|t| t.id == id) && self.engine.print(id)
    }

    /// The Chrome extensions the engine has installed, for the toolbar.
    pub fn extensions(&self) -> Vec<crate::extensions::Extension> {
        self.engine.extensions()
    }

    /// Open an extension's popup for a tab's page, below the button at `at`. False when there is no such tab or the
    /// engine cannot.
    pub fn open_extension(&self, id: &str, extension: &str, at: Bounds) -> bool {
        lock(&self.state).tabs.iter().any(|t| t.id == id) && self.engine.extensions().iter().any(|e| e.id == extension && e.popup.is_some()) && self.engine.open_extension(id, extension, at)
    }

    /// Open the engine's own page for an installed extension, where it can be looked over or removed. False when no
    /// such extension is installed or the engine cannot.
    /// The engine saw extensions added, removed, turned on or off (in Chromium's own windows): the toolbar asks again.
    pub fn extensions_changed(&self) {
        (self.notify)("mobius:browser-extensions", Value::Null);
    }

    pub fn manage_extension(&self, extension: &str) -> bool {
        self.engine.extensions().iter().any(|e| e.id == extension) && self.engine.manage_extension(extension)
    }

    /// A tab's page as PDF, with the name to keep it under.
    pub fn pdf(&self, id: &str) -> Option<(String, Vec<u8>)> {
        self.of_tab(id, |t| self.engine.pdf(t).filter(|b| !b.is_empty()))
    }

    /// A PNG picture of what a tab's page shows, with the name to keep it under.
    pub fn capture(&self, id: &str) -> Option<(String, Vec<u8>)> {
        self.of_tab(id, |t| self.engine.capture(t).filter(|b| !b.is_empty()))
    }

    pub fn find(&self, id: &str, text: &str, forward: bool, again: bool) {
        if !text.is_empty() && lock(&self.state).tabs.iter().any(|t| t.id == id) {
            self.engine.find(id, text, forward, again);
        }
    }

    pub fn stop_find(&self, id: &str) {
        if lock(&self.state).tabs.iter().any(|t| t.id == id) {
            self.engine.stop_find(id);
        }
    }

    // ---- what the engine reports ----

    fn update(&self, id: &str, change: impl FnOnce(&mut Tab)) {
        {
            let mut s = lock(&self.state);
            let Some(tab) = s.page_mut(id) else { return };
            change(tab);
        }
        self.publish();
    }

    /// The page moved: a new address (and what back and forward can do now).
    pub fn navigated(&self, id: &str, url: &str, can_back: bool, can_forward: bool) {
        self.update(id, |t| {
            if t.url != url {
                // A new page has its own icon (or none): the old one goes, and the new one arrives with the page.
                t.icon = None;
                t.icon_from = None;
            }
            t.url = url.to_owned();
            t.can_back = can_back;
            t.can_forward = can_forward;
            t.sent = false;
            // Somewhere new from the page a rest came back to: what was ahead of that page is gone, as in any browser.
            if can_back {
                t.trail.ahead.clear();
            }
        });
    }

    pub fn titled(&self, id: &str, title: &str) {
        let title: String = title.chars().take(300).collect();
        // Once per load: a visit kept under its address learns its title. Later changes (a count in the title) do not.
        let revisit = {
            let mut s = lock(&self.state);
            s.page_mut(id).filter(|t| t.untitled_visit && !t.private && !title.trim().is_empty()).map(|t| {
                t.untitled_visit = false;
                t.url.clone()
            })
        };
        if let Some(url) = &revisit {
            (self.on_visit)(url, &title);
        }
        self.update(id, |t| t.title = title);
    }

    /// A new document takes the page's place: what was typed into the one before went with it.
    pub fn new_page(&self, id: &str) {
        if let Some(tab) = lock(&self.state).page_mut(id) {
            tab.typed = false;
        }
    }

    /// The person typed into a field of the page.
    pub fn typed(&self, id: &str) {
        if let Some(tab) = lock(&self.state).page_mut(id) {
            tab.typed = true;
        }
    }

    pub fn loading(&self, id: &str, loading: bool) {
        self.update(id, |t| {
            t.loading = loading;
            t.resting &= !loading;
        });
    }

    /// A page finished loading.
    pub fn finished(&self, id: &str) {
        self.loading(id, false);
        let page = {
            let mut s = lock(&self.state);
            s.page_mut(id).and_then(|t| (!std::mem::take(&mut t.waking) && !t.private).then_some(t)).map(|t| {
                t.untitled_visit = t.title.trim().is_empty();
                (t.url.clone(), t.title.clone())
            })
        };
        if let Some((url, title)) = page {
            (self.on_visit)(&url, &title);
        }
    }

    /// An icon fetched for the tab, as a data address. `from` is the address it came from.
    pub fn icon(&self, id: &str, from: &str, icon: Option<String>) {
        self.update(id, |t| {
            if t.icon_from.as_deref() == Some(from) {
                t.icon = icon;
            }
        });
    }

    /// The page offers an icon at this address. Returns it if it is one to fetch (a web address not already fetched).
    pub fn icon_offered(&self, id: &str, offered: &[String]) -> Option<String> {
        let url = crate::favicon::choose_icon(offered)?.clone();
        let mut s = lock(&self.state);
        let tab = s.page_mut(id)?;
        if tab.icon_from.as_deref() == Some(url.as_str()) {
            return None;
        }
        tab.icon_from = Some(url.clone());
        Some(url)
    }

    /// A page asked for a new window. It gets a new tab, but only for web addresses.
    pub fn new_window(&self, url: &str) {
        if let Address::Url(u) = resolve_address(url) {
            self.open_url(Some(&u));
        }
    }

    /// A link the person Shift+clicked (a new window, in other browsers): it opens in a peek.
    pub fn new_window_peek(&self, url: &str) {
        self.peek(Some(url));
    }

    // ---- peek ----

    /// Opens a page over the others for a look (a second call sends the same peek elsewhere), or closes it with `None`.
    /// Only web addresses open. The window shows it once it says where its card is (`set_peek_bounds`).
    pub fn peek(&self, url: Option<&str>) {
        let url = url.and_then(|u| match resolve_address(u) {
            Address::Url(u) => Some(u),
            _ => None,
        });
        enum Then {
            Open(String, String),
            Navigate(String, String),
            Close(String),
            Nothing,
        }
        let then = {
            let mut s = lock(&self.state);
            match (url, s.peek.as_ref().map(|p| (p.id.clone(), p.url.clone()))) {
                // The same link asked for twice (one click can report more than once): it is already on its way.
                (Some(url), Some((_, at))) if at == url => Then::Nothing,
                (Some(url), Some((id, _))) => {
                    if let Some(p) = s.peek.as_mut() {
                        p.url.clone_from(&url);
                    }
                    Then::Navigate(id, url)
                }
                (Some(url), None) => {
                    s.counter += 1;
                    let id = format!("tab-{}", s.counter);
                    s.peek = Some(Tab { url: url.clone(), ..Tab::new(id.clone()) });
                    Then::Open(id, url)
                }
                (None, Some((id, _))) => {
                    s.peek = None;
                    Then::Close(id)
                }
                (None, None) => Then::Nothing,
            }
        };
        match then {
            Then::Open(id, url) => self.engine.open(&id, &url),
            Then::Navigate(id, url) => self.engine.navigate(&id, &url),
            Then::Close(id) => {
                self.engine.close(&id);
                self.layout();
            }
            Then::Nothing => return,
        }
        self.publish();
    }

    /// Where the peek's card is; `None` until the window has drawn it.
    pub fn set_peek_bounds(&self, bounds: Option<Bounds>) {
        lock(&self.state).peek_bounds = bounds;
        self.layout();
    }

    /// Keeps the page being peeked at as a tab of its own, next to the active one, and makes it active.
    pub fn keep_peek(&self) -> Option<String> {
        let id = {
            let mut s = lock(&self.state);
            let peek = s.peek.take()?;
            let id = peek.id.clone();
            let at = s.active.as_ref().and_then(|a| s.tabs.iter().position(|t| t.id == *a)).map_or(s.tabs.len(), |i| i + 1);
            let at = at.max(s.tabs.iter().take_while(|t| t.pinned).count());
            s.tabs.insert(at, peek);
            id
        };
        self.activate(&id);
        Some(id)
    }

    #[must_use]
    pub fn is_peek(&self, id: &str) -> bool {
        lock(&self.state).peek.as_ref().is_some_and(|p| p.id == id)
    }

    /// Whether a page's own move to `url` should open in a peek instead (`None`): a link that leaves a pinned tab's site,
    /// as Arc does. Otherwise why not, for the shell's log. Not while the page is still loading (a redirect) unless the
    /// engine knows it was a click, not where the shell sent it, and not when the engine knows it was no click
    /// (`clicked` false). The caller opens the peek and stops the tab's own navigation.
    #[must_use]
    pub fn peek_refusal(&self, id: &str, url: &str, clicked: Option<bool>) -> Option<&'static str> {
        if !is_web_url(url) {
            return Some("not a web address");
        }
        let s = lock(&self.state);
        let Some(tab) = s.tabs.iter().find(|t| t.id == id) else { return Some("no such tab") };
        if !tab.pinned || !is_web_url(&tab.url) {
            return Some("not a pinned web tab");
        }
        if host_of(&tab.url) == host_of(url) {
            return Some("the same site");
        }
        if clicked == Some(false) {
            return Some("no click (the engine says no user gesture, or a redirect)");
        }
        // A redirect has no user gesture; a click the engine vouches for is a click even while some of the page
        // still loads (an image, a font), so it is peeked.
        if tab.loading && clicked != Some(true) {
            return Some("the tab is still loading");
        }
        if tab.sent {
            return Some("the shell sent the tab there");
        }
        None
    }

    pub fn found(&self, id: &str, active: u64, matches: u64) {
        (self.notify)("mobius:browser-found", json!({ "tabId": id, "active": active, "matches": matches }));
    }

    /// Only plain web addresses may be loaded by a page itself (a redirect to `file:` or `javascript:` is refused).
    pub fn allows_navigation(&self, url: &str) -> bool {
        is_web_url(url) || url == START_PAGE
    }

    // ---- for the agent's tools ----

    pub fn list(&self) -> Vec<(String, String, String, bool)> {
        let s = lock(&self.state);
        s.tabs.iter().map(|t| (t.id.clone(), shown_url(&t.url).to_owned(), t.title.clone(), s.active.as_deref() == Some(t.id.as_str()))).collect()
    }

    pub fn has_tab(&self, id: &str) -> bool {
        lock(&self.state).tabs.iter().any(|t| t.id == id)
    }

    /// The tab that is showing and where, or none while the page is hidden.
    pub fn shown(&self) -> Option<(String, Bounds)> {
        let s = lock(&self.state);
        let active = s.active.clone()?;
        s.pages().into_iter().find(|(id, _)| *id == active)
    }

    /// Every page showing and where: one, or two in split view.
    pub fn showing(&self) -> Vec<(String, Bounds)> {
        lock(&self.state).pages()
    }

    /// Who is using a tab now (none: the person's, as usual).
    #[must_use]
    pub fn driver(&self, id: &str) -> Option<Driver> {
        lock(&self.state).tabs.iter().find(|t| t.id == id).and_then(|t| t.driver)
    }

    /// Something was done with the tab: it does not rest for a while.
    fn used(&self, id: &str) {
        if let Some(tab) = lock(&self.state).page_mut(id) {
            tab.used();
        }
    }

    /// Say who is using a tab; the window shows it on the tab.
    pub fn set_driver(&self, id: &str, driver: Option<Driver>) {
        let changed = {
            let mut s = lock(&self.state);
            match s.tabs.iter_mut().find(|t| t.id == id) {
                Some(t) if t.driver != driver => {
                    t.driver = driver;
                    t.typed |= driver == Some(Driver::Mobius);
                    t.used();
                    true
                }
                _ => false,
            }
        };
        if changed {
            self.publish();
        }
    }

    pub fn active_id(&self) -> Option<String> {
        lock(&self.state).active.clone()
    }

    /// True once the tab has finished loading; false if it was still loading after `timeout`.
    pub fn wait_for_load(&self, id: &str, timeout: Duration) -> bool {
        let deadline = Instant::now() + timeout;
        while Instant::now() < deadline {
            let found = lock(&self.state).tabs.iter().find(|t| t.id == id).map(|t| (t.loading, t.url.clone()));
            match found {
                None => return false,
                Some((false, url)) if !url.is_empty() && url != "about:blank" => return !url.starts_with("chrome-error:") && !url.starts_with("edge:"),
                _ => std::thread::sleep(Duration::from_millis(40)),
            }
        }
        false
    }

    /// The visible text of a tab, with its address and title. Read in a world that sees none of the page's own scripts.
    pub fn read(&self, id: &str) -> Option<(String, String, String)> {
        if !self.has_tab(id) {
            return None;
        }
        self.used(id);
        let value = self.engine.eval(id, READ_SCRIPT).ok()?;
        let text = value.get("text").and_then(Value::as_str).unwrap_or("").to_owned();
        let url = value.get("url").and_then(Value::as_str).unwrap_or("").to_owned();
        let title = value.get("title").and_then(Value::as_str).unwrap_or("").to_owned();
        Some((url, title, text))
    }

    /// The text selected in a tab, with its address and title. Empty text when nothing is selected.
    pub fn selection(&self, id: &str) -> Option<(String, String, String)> {
        if !self.has_tab(id) {
            return None;
        }
        let value = self.engine.eval(id, SELECTION_SCRIPT).ok()?;
        let text = value.get("text").and_then(Value::as_str).unwrap_or("").to_owned();
        let url = value.get("url").and_then(Value::as_str).unwrap_or("").to_owned();
        let title = value.get("title").and_then(Value::as_str).unwrap_or("").to_owned();
        Some((url, title, text))
    }

    pub fn eval(&self, id: &str, script: &str) -> Result<Value, String> {
        if !self.has_tab(id) {
            return Err("no such tab".into());
        }
        self.used(id);
        self.engine.eval(id, script)
    }

    /// The same for what Mobius does to a page by itself: the tab is no more in use for it, so it still rests in time.
    pub fn look_in(&self, id: &str, script: &str) -> Result<Value, String> {
        if !self.has_tab(id) {
            return Err("no such tab".into());
        }
        self.engine.eval(id, script)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::fake::FakeEngine;

    type Seen = Arc<Mutex<Vec<(String, Value)>>>;
    type Visits = Arc<Mutex<Vec<(String, String)>>>;

    fn browser() -> (Browser, Arc<FakeEngine>, Seen, Visits) {
        let engine = Arc::new(FakeEngine::default());
        let seen: Seen = Arc::default();
        let visits = Arc::new(Mutex::new(Vec::new()));
        let (s, v) = (seen.clone(), visits.clone());
        let b = Browser::new(engine.clone(), Arc::new(move |n, p| s.lock().unwrap().push((n.to_owned(), p))), Box::new(move |u, t| v.lock().unwrap().push((u.to_owned(), t.to_owned()))));
        (b, engine, seen, visits)
    }

    fn ids(b: &Browser) -> Vec<String> {
        b.state()["tabs"].as_array().unwrap().iter().map(|t| t["id"].as_str().unwrap().to_owned()).collect()
    }

    #[test]
    fn a_private_tab_is_marked_and_remembers_nothing_and_what_it_opens_is_private_too() {
        let (b, engine, _, visits) = browser();
        let id = b.open_private(Some("https://a.example/")).unwrap();
        assert!(engine.calls().contains(&format!("open-private {id} https://a.example/")));
        assert_eq!(b.state()["activeId"], id.as_str());
        assert_eq!(b.state()["tabs"][0]["private"], true);
        b.navigated(&id, "https://a.example/", false, false);
        b.titled(&id, "");
        b.finished(&id);
        b.titled(&id, "A");
        assert!(visits.lock().unwrap().is_empty(), "no history");
        assert_eq!(crate::session::session_of(&b.state())["tabs"], json!([]), "not kept for the next start");
        b.new_window_from(&id, "https://b.example/");
        let opened = engine.calls().into_iter().filter(|c| c.starts_with("open")).collect::<Vec<_>>();
        assert_eq!(opened.last().unwrap(), "open-private tab-2 https://b.example/", "a page a private tab opens is private");
        let copy = b.duplicate(&id).unwrap();
        assert!(b.is_private(&copy));
        b.close(&id);
        assert!(b.reopen_closed().is_none(), "a closed private tab cannot be reopened");
        let plain = b.open_url(Some("https://c.example/"));
        assert!(!b.is_private(&plain));
        b.new_window_from(&plain, "https://d.example/");
        assert!(engine.calls().contains(&"open tab-5 https://d.example/".to_owned()));
    }

    #[test]
    fn a_page_prints_saves_as_pdf_and_is_captured_under_its_title_and_an_unknown_tab_is_not() {
        let (b, engine, _, _) = browser();
        let id = b.open(Some("example.com")).unwrap();
        assert_eq!(b.pdf(&id).unwrap().0, "Page", "nothing known yet");
        b.navigated(&id, "https://example.com/", false, false);
        assert_eq!(b.pdf(&id).unwrap().0, "https://example.com/", "no title yet: the address");
        b.titled(&id, "Example Domain");
        let (name, bytes) = b.pdf(&id).unwrap();
        assert_eq!((name.as_str(), &bytes[..4]), ("Example Domain", &b"%PDF"[..]));
        let (_, png) = b.capture(&id).unwrap();
        assert_eq!(&png[1..4], b"PNG");
        assert!(b.print(&id));
        assert!(b.pdf("tab-9").is_none() && b.capture("tab-9").is_none() && !b.print("tab-9"));
        let calls = engine.calls();
        assert!(calls.contains(&format!("print {id}")) && !calls.iter().any(|c| c.ends_with("tab-9")));
    }

    #[test]
    fn a_new_tab_is_active_and_a_blank_one_shows_new_tab_with_no_address() {
        let (b, engine, _, _) = browser();
        let id = b.open(None).unwrap();
        assert_eq!(id, "tab-1");
        let state = b.state();
        assert_eq!((state["activeId"].clone(), state["tabs"][0]["title"].clone(), state["tabs"][0]["url"].clone(), state["tabs"][0]["active"].clone()), (json!("tab-1"), json!("New tab"), json!(""), json!(true)));
        assert_eq!(engine.calls(), vec![format!("open tab-1 {START_PAGE}")]);
    }

    #[test]
    fn an_address_opens_a_page_and_a_question_or_junk_does_not() {
        let (b, engine, _, _) = browser();
        assert!(b.open(Some("example.com/x")).is_some());
        assert!(engine.calls().contains(&"open tab-1 https://example.com/x".to_owned()));
        for no in ["what is rust", "javascript:alert(1)", "file:///c:/x", "https://u:p@a.example"] {
            assert!(b.open(Some(no)).is_none(), "{no}");
        }
        assert_eq!(ids(&b), vec!["tab-1"]);
        assert!(b.open(Some("   ")).is_some(), "blank input is a blank tab");
    }

    #[test]
    fn closing_the_active_tab_activates_its_neighbour_and_the_last_tab_is_replaced() {
        let (b, _, _, _) = browser();
        for _ in 0..3 {
            b.open(None);
        }
        b.activate("tab-2");
        b.close("tab-2");
        assert_eq!(b.state()["activeId"], json!("tab-3"), "the one after");
        b.close("tab-3");
        assert_eq!(b.state()["activeId"], json!("tab-1"), "no one after, so the one before");
        b.close("tab-1");
        assert_eq!(ids(&b), vec!["tab-4"], "closing the last tab opens a fresh one");
        b.close("tab-9");
        b.activate("tab-9");
        assert_eq!(b.state()["activeId"], json!("tab-4"), "unknown tabs change nothing");
    }

    #[test]
    fn closing_a_tab_that_is_not_active_keeps_the_active_one() {
        let (b, engine, _, _) = browser();
        for _ in 0..3 {
            b.open(None);
        }
        b.close("tab-1");
        assert_eq!(b.state()["activeId"], json!("tab-3"));
        assert!(engine.calls().contains(&"close tab-1".to_owned()));
    }

    #[test]
    fn navigating_answers_what_happened() {
        let (b, engine, _, _) = browser();
        b.open(None);
        assert_eq!(b.navigate("tab-1", "example.com"), "navigated");
        assert_eq!(b.navigate("tab-1", "what is it"), "ask");
        assert_eq!(b.navigate("tab-1", "  "), "empty");
        assert_eq!(b.navigate("tab-1", "javascript:alert(1)"), "blocked");
        assert_eq!(b.navigate("tab-9", "example.com"), "blocked");
        assert_eq!(engine.calls().iter().filter(|c| c.starts_with("navigate")).count(), 1);
    }

    #[test]
    fn back_and_forward_only_happen_when_there_is_somewhere_to_go() {
        let (b, engine, _, _) = browser();
        b.open(None);
        b.back("tab-1");
        b.forward("tab-1");
        assert!(!engine.calls().iter().any(|c| c.starts_with("back") || c.starts_with("forward")));
        b.navigated("tab-1", "https://a.example/", true, true);
        b.back("tab-1");
        b.forward("tab-1");
        b.reload("tab-1");
        b.reload("tab-9");
        let calls = engine.calls();
        assert!(calls.contains(&"back tab-1".to_owned()) && calls.contains(&"forward tab-1".to_owned()));
        assert_eq!(calls.iter().filter(|c| c.starts_with("reload")).count(), 1);
    }

    #[test]
    fn only_the_active_tab_is_shown_and_only_when_there_is_room_for_it() {
        let (b, engine, _, _) = browser();
        b.open(None);
        b.open(None);
        let area = Bounds { x: 10, y: 20, width: 300, height: 200 };
        b.set_bounds(Some(area));
        b.set_bounds(None);
        b.set_bounds(Some(Bounds { width: 0, ..area }));
        b.activate("tab-1");
        let last = engine.layouts.lock().unwrap().clone();
        assert!(last.contains(&vec![("tab-2".into(), area)]));
        assert!(last.iter().filter(|shown| shown.is_empty()).count() >= 3, "hidden when there are no bounds or no room: {last:?}");
        assert_eq!(last.last().unwrap(), &vec![]);
    }

    fn last_layout(engine: &FakeEngine) -> Vec<(String, Bounds)> {
        engine.layouts.lock().unwrap().last().cloned().unwrap_or_default()
    }

    #[test]
    fn a_tab_beside_shows_next_to_the_active_one_once_it_has_a_place() {
        let (b, engine, _, _) = browser();
        b.open(None);
        b.open(None);
        b.open(None);
        b.activate("tab-1");
        let (left, right) = (Bounds { x: 0, y: 0, width: 300, height: 200 }, Bounds { x: 300, y: 0, width: 300, height: 200 });
        b.set_bounds(Some(left));
        b.show_beside(Some("tab-2"));
        assert_eq!(last_layout(&engine), vec![("tab-1".into(), left)], "only the first until the second has its place");
        b.set_beside_bounds(Some(right));
        assert_eq!(last_layout(&engine), vec![("tab-1".into(), left), ("tab-2".into(), right)]);
        let state = b.state();
        assert_eq!(state["beside"], "tab-2");
        assert_eq!(state["split"], json!({ "first": "tab-1", "second": "tab-2" }));
        assert_eq!(b.showing().len(), 2);
        b.set_bounds(None);
        assert_eq!(last_layout(&engine), vec![], "an overlay hides both");
        b.set_bounds(Some(left));
        b.show_beside(None);
        assert_eq!(last_layout(&engine), vec![("tab-1".into(), left)]);
        assert_eq!(b.state()["split"], Value::Null);
        assert_eq!(b.state()["beside"], Value::Null);
    }

    #[test]
    fn only_another_open_tab_can_go_beside() {
        let (b, _, _, _) = browser();
        b.open(None);
        b.show_beside(Some("tab-1"));
        assert_eq!(b.state()["split"], Value::Null, "not the active tab itself");
        b.show_beside(Some("tab-9"));
        assert_eq!(b.state()["split"], Value::Null, "not a tab that is not open");
    }

    #[test]
    fn the_page_clicked_last_is_active_and_the_pages_stay_where_they_are() {
        let (b, engine, _, _) = browser();
        b.open(None);
        b.open(None);
        b.open(None);
        b.activate("tab-1");
        let (left, right) = (Bounds { x: 0, y: 0, width: 300, height: 200 }, Bounds { x: 300, y: 0, width: 300, height: 200 });
        b.set_bounds(Some(left));
        b.set_beside_bounds(Some(right));
        b.show_beside(Some("tab-2"));
        b.focused("tab-2");
        assert_eq!(b.active_id().as_deref(), Some("tab-2"));
        assert_eq!(b.shown(), Some(("tab-2".into(), right)), "the active page, where it is");
        b.focused("tab-3");
        assert_eq!(b.active_id().as_deref(), Some("tab-2"), "a page outside the split taking focus changes nothing");
        b.activate("tab-1");
        assert_eq!(last_layout(&engine), vec![("tab-1".into(), left), ("tab-2".into(), right)], "same places");
        b.activate("tab-3");
        assert_eq!(b.state()["split"], Value::Null, "a tab outside the split ends it");
        assert_eq!(last_layout(&engine), vec![("tab-3".into(), left)]);
    }

    #[test]
    fn a_page_can_be_zoomed_within_bounds_and_a_tab_says_so() {
        let (b, engine, _, _) = browser();
        b.open(None);
        assert_eq!(b.state()["tabs"][0]["zoom"], 1.0);
        b.set_zoom("tab-1", 1.25);
        b.set_zoom("tab-1", 9.0);
        b.set_zoom("tab-1", f64::NAN);
        b.set_zoom("tab-9", 2.0);
        assert_eq!(b.state()["tabs"][0]["zoom"], 5.0, "kept within 25% to 500%");
        let zooms: Vec<String> = engine.calls().into_iter().filter(|c| c.starts_with("zoom")).collect();
        assert_eq!(zooms, vec!["zoom tab-1 1.25", "zoom tab-1 5"], "nothing for a bad factor or a tab that is not open");
    }

    #[test]
    fn a_page_can_be_told_another_width_and_colour_scheme_and_given_its_own_back() {
        let (b, engine, _, _) = browser();
        b.open(None);
        assert_eq!(b.state()["tabs"][0]["emulation"], Value::Null);
        b.emulate("tab-1", Emulation { width: Some(390), scheme: Some(Scheme::Dark) });
        assert_eq!(b.state()["tabs"][0]["emulation"], json!({ "width": 390, "colorScheme": "dark" }));
        b.emulate("tab-1", Emulation { width: Some(20), scheme: None });
        assert_eq!(b.state()["tabs"][0]["emulation"], json!({ "width": 200, "colorScheme": null }), "kept within 200 to 3840");
        b.emulate("tab-9", Emulation { width: Some(390), scheme: None });
        b.emulate("tab-1", Emulation::default());
        assert_eq!(b.state()["tabs"][0]["emulation"], Value::Null);
        let area = Bounds { x: 10, y: 20, width: 700, height: 500 };
        b.set_bounds(Some(area));
        b.emulate("tab-1", Emulation { width: Some(390), scheme: None });
        assert_eq!(last_layout(&engine), vec![("tab-1".into(), Bounds { x: 165, y: 20, width: 390, height: 500 })], "that wide, centred in the place");
        b.emulate("tab-1", Emulation { width: Some(1440), scheme: None });
        assert_eq!(last_layout(&engine), vec![("tab-1".into(), area)], "no wider than the place");
        b.emulate("tab-1", Emulation::default());
        assert_eq!(last_layout(&engine), vec![("tab-1".into(), area)]);
        let calls: Vec<String> = engine.calls().into_iter().filter(|c| c.starts_with("emulate")).collect();
        assert_eq!(calls, vec!["emulate tab-1 Some(390) Some(Dark)", "emulate tab-1 Some(200) None", "emulate tab-1 None None", "emulate tab-1 Some(390) None", "emulate tab-1 Some(1440) None", "emulate tab-1 None None"], "nothing for a tab that is not open");
    }

    #[test]
    fn a_tab_says_when_its_page_makes_sound_and_can_be_silenced() {
        let (b, engine, _, _) = browser();
        b.open(None);
        assert_eq!((b.state()["tabs"][0]["audible"].clone(), b.state()["tabs"][0]["muted"].clone()), (json!(false), json!(false)));
        b.audible("tab-1", true);
        b.mute("tab-1", true);
        b.mute("tab-9", true);
        assert_eq!((b.state()["tabs"][0]["audible"].clone(), b.state()["tabs"][0]["muted"].clone()), (json!(true), json!(true)));
        assert!(engine.calls().contains(&"mute tab-1 true".to_owned()));
        assert!(!engine.calls().iter().any(|c| c.contains("tab-9")));
        b.audible("tab-1", false);
        assert_eq!(b.state()["tabs"][0]["audible"], false);
    }

    #[test]
    fn a_zoom_the_page_made_itself_shows_on_its_tab() {
        let (b, engine, _, _) = browser();
        b.open(None);
        b.zoomed("tab-1", 1.1);
        b.zoomed("tab-1", f64::INFINITY);
        assert_eq!(b.state()["tabs"][0]["zoom"], 1.1);
        assert!(!engine.calls().iter().any(|c| c.starts_with("zoom")), "the page already has it");
    }

    #[test]
    fn a_peek_opens_over_the_pages_alone_and_closes() {
        let (b, engine, _, _) = browser();
        b.open(None);
        let (area, card) = (Bounds { x: 0, y: 0, width: 600, height: 400 }, Bounds { x: 50, y: 30, width: 500, height: 340 });
        b.set_bounds(Some(area));
        b.peek(Some("example.com"));
        assert_eq!(b.state()["peek"]["loading"], true);
        assert_eq!(ids(&b), vec!["tab-1"], "a peek is not one of the tabs");
        assert!(engine.calls().contains(&"open tab-2 https://example.com/".to_owned()));
        assert_eq!(last_layout(&engine), vec![("tab-1".into(), area)], "the page shows until the card is drawn");
        b.set_peek_bounds(Some(card));
        assert_eq!(last_layout(&engine), vec![("tab-2".into(), card)], "then the peek alone, in its card");
        b.navigated("tab-2", "https://example.com/", false, false);
        b.titled("tab-2", "Example");
        assert_eq!(b.state()["peek"], json!({ "url": "https://example.com/", "title": "Example", "loading": true }));
        b.peek(Some("other.example"));
        assert!(engine.calls().contains(&"navigate tab-2 https://other.example/".to_owned()), "one peek at a time");
        b.peek(Some("https://other.example/"));
        assert_eq!(engine.calls().iter().filter(|c| c.contains("other.example")).count(), 1, "the same link twice loads once");
        b.peek(None);
        assert!(engine.calls().contains(&"close tab-2".to_owned()));
        assert_eq!(b.state()["peek"], Value::Null);
        assert_eq!(last_layout(&engine), vec![("tab-1".into(), area)]);
        b.peek(Some("what is a peek"));
        assert_eq!(b.state()["peek"], Value::Null, "only web addresses");
    }

    #[test]
    fn a_kept_peek_becomes_the_active_tab_next_to_the_one_it_came_from() {
        let (b, engine, _, _) = browser();
        b.open(None);
        b.open(None);
        b.activate("tab-1");
        b.peek(Some("example.com"));
        assert_eq!(b.keep_peek().as_deref(), Some("tab-3"));
        assert_eq!(ids(&b), vec!["tab-1", "tab-3", "tab-2"]);
        assert_eq!(b.active_id().as_deref(), Some("tab-3"));
        assert_eq!(b.state()["peek"], Value::Null);
        assert!(!engine.calls().contains(&"close tab-3".to_owned()), "the same page, not loaded again");
        assert_eq!(b.keep_peek(), None);
    }

    #[test]
    fn a_link_that_leaves_a_pinned_tabs_site_peeks_and_nothing_else_does() {
        let (b, _, _, _) = browser();
        let peeks = |url: &str, clicked| b.peek_refusal("tab-1", url, clicked).is_none();
        b.open(Some("mail.example"));
        b.navigated("tab-1", "https://mail.example/inbox", false, false);
        b.finished("tab-1");
        assert!(!peeks("https://news.example/", None), "not a pinned tab");
        b.pin("tab-1", true);
        assert!(peeks("https://news.example/", None));
        assert!(peeks("https://news.example/", Some(true)));
        assert!(!peeks("https://news.example/", Some(false)), "the engine knows it was no click");
        assert!(!peeks("https://www.mail.example/sent", None), "the same site");
        assert!(!peeks("javascript:alert(1)", None));
        assert_eq!(b.navigate("tab-1", "news.example"), "navigated");
        assert!(!peeks("https://news.example/", None), "where the shell sent it");
        b.navigated("tab-1", "https://news.example/", true, false);
        b.loading("tab-1", true);
        assert!(!peeks("https://login.example/", None), "a redirect while loading");
        assert!(peeks("https://login.example/", Some(true)), "a click while the page still loads");
    }

    #[test]
    fn closing_one_half_of_a_split_leaves_the_other() {
        let (b, _, _, _) = browser();
        b.open(None);
        b.open(None);
        b.open(None);
        b.activate("tab-1");
        b.show_beside(Some("tab-3"));
        b.close("tab-1");
        assert_eq!(b.active_id().as_deref(), Some("tab-3"), "not the neighbour: the other half");
        assert_eq!(b.state()["split"], Value::Null);
        b.activate("tab-2");
        b.show_beside(Some("tab-3"));
        b.close("tab-3");
        assert_eq!(b.active_id().as_deref(), Some("tab-2"));
        assert_eq!(b.state()["split"], Value::Null);
    }

    fn titles(b: &Browser) -> Vec<String> {
        b.state()["tabs"].as_array().unwrap().iter().map(|t| format!("{}{}", t["id"].as_str().unwrap(), if t["pinned"] == json!(true) { "*" } else { "" })).collect()
    }

    #[test]
    fn a_closed_page_can_be_reopened_newest_first_and_only_web_pages_are_kept() {
        let (b, engine, _, _) = browser();
        b.open(Some("https://a.example/"));
        b.navigated("tab-1", "https://a.example/", false, false);
        b.open(Some("https://b.example/"));
        b.navigated("tab-2", "https://b.example/", false, false);
        b.open(None);
        b.close("tab-3");
        b.close("tab-1");
        b.close("tab-2");
        let opened = || engine.calls().into_iter().rfind(|c| c.starts_with("open")).unwrap();
        let first = b.reopen_closed().unwrap();
        assert_eq!(opened(), format!("open {first} https://b.example/"), "the last closed comes back first");
        let second = b.reopen_closed().unwrap();
        assert_eq!(opened(), format!("open {second} https://a.example/"));
        assert!(b.reopen_closed().is_none(), "a blank tab is not remembered");
    }

    #[test]
    fn only_the_last_twenty_closed_pages_are_remembered() {
        let (b, _, _, _) = browser();
        for i in 0..25 {
            let id = b.open_url(Some(&format!("https://p{i}.example/")));
            b.navigated(&id, &format!("https://p{i}.example/"), false, false);
        }
        for i in 1..=25 {
            b.close(&format!("tab-{i}"));
        }
        let mut n = 0;
        while b.reopen_closed().is_some() {
            n += 1;
        }
        assert_eq!(n, 20);
    }

    #[test]
    fn pinned_tabs_stay_at_the_front_and_move_only_among_themselves() {
        let (b, _, _, _) = browser();
        for _ in 0..4 {
            b.open(None);
        }
        b.pin("tab-3", true);
        assert_eq!(titles(&b), vec!["tab-3*", "tab-1", "tab-2", "tab-4"]);
        b.pin("tab-4", true);
        assert_eq!(titles(&b), vec!["tab-3*", "tab-4*", "tab-1", "tab-2"]);
        b.move_tab("tab-3", 3);
        assert_eq!(titles(&b), vec!["tab-4*", "tab-3*", "tab-1", "tab-2"], "a pinned tab stops at the end of the pinned ones");
        b.move_tab("tab-2", 0);
        assert_eq!(titles(&b), vec!["tab-4*", "tab-3*", "tab-2", "tab-1"], "an ordinary tab stops after the pinned ones");
        b.pin("tab-3", false);
        assert_eq!(titles(&b), vec!["tab-4*", "tab-3", "tab-2", "tab-1"], "unpinned goes to the front of the others");
        b.pin("tab-9", true);
        b.move_tab("tab-9", 0);
        assert_eq!(titles(&b).len(), 4);
    }

    #[test]
    fn a_tab_can_be_duplicated_next_to_itself() {
        let (b, engine, _, _) = browser();
        b.open(Some("https://a.example/"));
        b.navigated("tab-1", "https://a.example/", false, false);
        b.open(None);
        let copy = b.duplicate("tab-1").unwrap();
        assert_eq!(titles(&b), vec!["tab-1".to_owned(), copy.clone(), "tab-2".to_owned()]);
        assert!(engine.calls().contains(&format!("open {copy} https://a.example/")));
        assert_eq!(b.state()["activeId"], json!(copy));
        assert!(b.duplicate("tab-9").is_none());
        let blank = b.open(None).unwrap();
        assert!(b.duplicate(&blank).is_some(), "a blank tab duplicates to a blank tab");
    }

    #[test]
    fn the_window_only_sees_web_addresses_and_a_title_falls_back_to_the_address() {
        let (b, _, seen, _) = browser();
        b.open(None);
        b.navigated("tab-1", "https://a.example/page", false, false);
        assert_eq!(b.state()["tabs"][0]["title"], json!("https://a.example/page"));
        b.titled("tab-1", "A page");
        assert_eq!(b.state()["tabs"][0]["title"], json!("A page"));
        b.navigated("tab-1", "chrome-error://chromewebdata/", false, false);
        assert_eq!(b.state()["tabs"][0]["url"], json!(""));
        b.navigated("tab-1", "data:text/html,x", false, false);
        assert_eq!(b.state()["tabs"][0]["url"], json!(""));
        b.titled("tab-1", &"t".repeat(500));
        assert_eq!(b.state()["tabs"][0]["title"].as_str().unwrap().chars().count(), 300);
        assert!(seen.lock().unwrap().iter().all(|(n, _)| n == "mobius:browser-state"));
    }

    #[test]
    fn a_finished_page_is_a_visit_and_loading_is_tracked() {
        let (b, _, _, visits) = browser();
        b.open(Some("https://a.example/"));
        assert_eq!(b.state()["tabs"][0]["loading"], json!(true));
        b.navigated("tab-1", "https://a.example/", false, false);
        b.titled("tab-1", "A");
        b.finished("tab-1");
        assert_eq!(b.state()["tabs"][0]["loading"], json!(false));
        assert_eq!(visits.lock().unwrap().clone(), vec![("https://a.example/".to_owned(), "A".to_owned())]);
        b.finished("tab-9");
        assert_eq!(visits.lock().unwrap().len(), 1);
    }

    #[test]
    fn a_title_that_comes_after_the_page_loaded_goes_to_history_once() {
        let (b, _, _, visits) = browser();
        b.open(Some("https://b.example/"));
        b.navigated("tab-1", "https://b.example/", false, false);
        b.finished("tab-1");
        b.titled("tab-1", "B");
        b.titled("tab-1", "(1) B");
        let seen = visits.lock().unwrap().clone();
        assert_eq!(seen, vec![("https://b.example/".into(), String::new()), ("https://b.example/".into(), "B".into())]);
    }

    #[test]
    fn an_icon_belongs_to_the_page_it_was_fetched_for() {
        let (b, _, _, _) = browser();
        b.open(None);
        assert_eq!(b.icon_offered("tab-1", &["file:///x.ico".into(), "https://a.example/f.png".into()]), Some("https://a.example/f.png".into()));
        assert_eq!(b.icon_offered("tab-1", &["https://a.example/f.png".into()]), None, "already being fetched");
        b.icon("tab-1", "https://a.example/f.png", Some("data:image/png;base64,AA".into()));
        assert_eq!(b.state()["tabs"][0]["icon"], json!("data:image/png;base64,AA"));
        b.icon("tab-1", "https://other.example/old.png", Some("data:image/png;base64,BB".into()));
        assert_eq!(b.state()["tabs"][0]["icon"], json!("data:image/png;base64,AA"), "a late answer for an old address is ignored");
        b.navigated("tab-1", "https://a.example/next", false, false);
        assert_eq!(b.state()["tabs"][0]["icon"], json!(null), "a new page starts without the old icon");
        b.navigated("tab-1", "https://a.example/next", false, false);
    }

    #[test]
    fn a_page_that_asks_for_a_new_window_gets_a_tab_only_for_web_addresses() {
        let (b, _, _, _) = browser();
        b.open(None);
        b.new_window("https://pop.example/");
        b.new_window("javascript:alert(1)");
        b.new_window("file:///c:/x");
        b.new_window("not a url");
        assert_eq!(ids(&b), vec!["tab-1", "tab-2"]);
        assert_eq!(b.state()["activeId"], json!("tab-2"));
    }

    #[test]
    fn pages_may_only_load_web_addresses() {
        let (b, _, _, _) = browser();
        assert!(b.allows_navigation("https://a.example/") && b.allows_navigation("http://127.0.0.1:1/") && b.allows_navigation(START_PAGE));
        for no in ["file:///c:/x", "javascript:1", "chrome://settings", "data:text/html,<script>1</script>", "ftp://a.example/", "about:blank"] {
            assert!(!b.allows_navigation(no), "{no}");
        }
    }

    #[test]
    fn find_needs_text_and_a_real_tab() {
        let (b, engine, seen, _) = browser();
        b.open(None);
        b.find("tab-1", "", true, false);
        b.find("tab-9", "apple", true, false);
        b.find("tab-1", "apple", false, true);
        b.stop_find("tab-1");
        b.stop_find("tab-9");
        assert_eq!(engine.calls().into_iter().filter(|c| c.starts_with("find") || c.starts_with("stop_find")).collect::<Vec<_>>(), vec!["find tab-1 apple false true", "stop_find tab-1"]);
        b.found("tab-1", 2, 5);
        assert_eq!(seen.lock().unwrap().last().unwrap(), &("mobius:browser-found".to_owned(), json!({ "tabId": "tab-1", "active": 2, "matches": 5 })));
    }

    #[test]
    fn what_is_showing_is_the_active_tab_with_room_and_nothing_otherwise() {
        let (b, _, _, _) = browser();
        assert_eq!(b.shown(), None);
        b.open(None);
        assert_eq!(b.shown(), None, "no area given yet");
        let area = Bounds { x: 1, y: 2, width: 30, height: 40 };
        b.set_bounds(Some(area));
        assert_eq!(b.shown(), Some(("tab-1".to_owned(), area)));
        b.set_bounds(Some(Bounds { width: 0, ..area }));
        assert_eq!(b.shown(), None);
        b.set_bounds(None);
        assert_eq!(b.shown(), None);
    }

    #[test]
    fn a_picture_comes_as_a_data_address_and_only_when_a_tab_is_showing() {
        let (b, _, _, _) = browser();
        assert!(b.picture().is_none());
        b.open(None);
        assert_eq!(b.picture().unwrap(), "data:image/jpeg;base64,/9j/");
    }

    #[test]
    fn reading_a_page_returns_its_text_and_only_for_open_tabs() {
        let (b, engine, _, _) = browser();
        b.open(None);
        engine.answer("innerText", Ok(json!({ "text": "Hello", "title": "T", "url": "https://a.example/" })));
        assert_eq!(b.read("tab-1"), Some(("https://a.example/".into(), "T".into(), "Hello".into())));
        assert_eq!(b.read("tab-9"), None);
        engine.answer("innerText", Err("gone".into()));
        assert_eq!(b.read("tab-1"), None);
        assert!(b.eval("tab-9", "1").is_err());
    }

    #[test]
    fn the_selected_text_is_read_only_for_open_tabs() {
        let (b, engine, _, _) = browser();
        b.open(None);
        engine.answer("getSelection", Ok(json!({ "text": "a quote", "title": "T", "url": "https://a.example/" })));
        assert_eq!(b.selection("tab-1"), Some(("https://a.example/".into(), "T".into(), "a quote".into())));
        assert_eq!(b.selection("tab-9"), None);
    }

    #[test]
    fn waiting_for_a_load_ends_when_the_page_is_done_or_gone() {
        let (b, _, _, _) = browser();
        b.open(Some("https://a.example/"));
        assert!(!b.wait_for_load("tab-1", Duration::from_millis(120)), "still loading");
        b.navigated("tab-1", "https://a.example/", false, false);
        b.loading("tab-1", false);
        assert!(b.wait_for_load("tab-1", Duration::from_millis(500)));
        b.navigated("tab-1", "chrome-error://chromewebdata/", false, false);
        assert!(!b.wait_for_load("tab-1", Duration::from_millis(500)), "an error page is not a loaded page");
        assert!(!b.wait_for_load("tab-9", Duration::from_millis(100)));
    }
}
