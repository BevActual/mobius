//! What a web page asks the person in a box of its own: `alert`, `confirm` and `prompt`, "Leave this page?" (a page's
//! `beforeunload`) and a site's sign-in (HTTP authentication, a proxy's too). Chromium would draw each in its own grey
//! Windows box over the page; Mobius shows them in the Browser's strip instead, in its own look, and the page waits for
//! the answer as it would for Chromium's box.
//!
//! One ask per tab: a new one replaces an unanswered earlier one, which is cancelled. A page that keeps asking can be
//! quietened ("Stop this page asking"): its alerts, confirms and prompts are then answered at once (OK, Cancel, no
//! text) until the tab leaves the site, as Chrome's "Prevent this page from creating additional dialogs" does.
use std::collections::{BTreeMap, HashSet};

use serde_json::{Value, json};

/// The longest message shown; a page's longer text is cut, with an ellipsis.
pub const MESSAGE_LIMIT: usize = 1000;
/// The longest text a person can type into a prompt or a sign-in field.
pub const INPUT_LIMIT: usize = 4000;

/// What kind of box a page asked for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// `alert()`: a message and OK.
    Alert,
    /// `confirm()`: OK or Cancel.
    Confirm,
    /// `prompt()`: a line of text, OK or Cancel.
    Prompt,
    /// `beforeunload`: Leave or Stay. `reload` says whether the page is being reloaded rather than left.
    Leave { reload: bool },
    /// A site (or a proxy) wants a user name and password.
    SignIn { proxy: bool },
}

impl Kind {
    fn name(self) -> &'static str {
        match self {
            Kind::Alert => "alert",
            Kind::Confirm => "confirm",
            Kind::Prompt => "prompt",
            Kind::Leave { .. } => "leave",
            Kind::SignIn { .. } => "signIn",
        }
    }
    /// The kinds a quietened page is answered for without asking. Leaving and signing in are always asked.
    fn can_be_quiet(self) -> bool {
        matches!(self, Kind::Alert | Kind::Confirm | Kind::Prompt)
    }
}

/// The person's answer. `ok` is OK, Leave or Sign in; `text` is a prompt's text; `user` and `password` a sign-in's.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Reply {
    pub ok: bool,
    pub text: String,
    pub user: String,
    pub password: String,
}

impl Reply {
    #[must_use]
    pub fn cancel() -> Self {
        Self::default()
    }
}

/// What a page asked: where it is (`url`; for a sign-in the address asked for), what kind of box, who to name when not
/// the page's own host (a proxy's host and port), its words (a sign-in's realm) and a prompt's starting text.
#[derive(Debug, Clone, Copy)]
pub struct Request<'a> {
    pub url: &'a str,
    pub kind: Kind,
    pub site: Option<&'a str>,
    pub message: &'a str,
    pub default: &'a str,
}

/// What to do with the person's answer. Called exactly once: with Cancel when the ask goes away unanswered.
pub type Answer = Box<dyn FnOnce(Reply) + Send>;

/// A page waiting for the person, as the interface shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Asked {
    pub id: u64,
    pub tab: String,
    pub kind: Kind,
    /// Who is asking, as a person reads it: the page's host (with its port when it has one), or the proxy's.
    pub site: String,
    /// The page's own words (cut to `MESSAGE_LIMIT`), or a sign-in's realm.
    pub message: String,
    /// A prompt's text to start from.
    pub default: String,
    /// A sign-in over plain http: the password would travel unencrypted.
    pub insecure: bool,
}

impl Asked {
    /// What Mobius is told when a page it uses waits for the person: in the page's own words, as the page's.
    #[must_use]
    pub fn told(&self) -> String {
        let words = cut(&self.message.split_whitespace().collect::<Vec<_>>().join(" "), 300).replace('"', "'");
        match self.kind {
            Kind::Alert => format!("{} says in a box of its own, \"{words}\", and waits for OK", self.site),
            Kind::Confirm => format!("{} asks in a box of its own, \"{words}\", with OK and Cancel", self.site),
            Kind::Prompt => format!("{} asks in a box of its own, \"{words}\", and wants something typed", self.site),
            Kind::Leave { .. } => format!("{} asks whether to leave the page, as what was entered may be lost", self.site),
            Kind::SignIn { .. } => format!("{} asks for a user name and password", self.site),
        }
    }

    #[must_use]
    pub fn to_json(&self) -> Value {
        let mut v = json!({ "id": self.id, "tabId": self.tab, "kind": self.kind.name(), "site": self.site, "message": self.message });
        match self.kind {
            Kind::Prompt => v["default"] = json!(self.default),
            Kind::Leave { reload } => v["reload"] = json!(reload),
            Kind::SignIn { proxy } => {
                v["proxy"] = json!(proxy);
                v["insecure"] = json!(self.insecure);
            }
            Kind::Alert | Kind::Confirm => {}
        }
        v
    }
}

struct Pending {
    asked: Asked,
    /// The site the tab was on when it asked (scheme://host:port), for quietening it.
    origin: Option<String>,
    answer: Answer,
}

#[derive(Default)]
pub struct PageAsks {
    pending: BTreeMap<u64, Pending>,
    next: u64,
    /// Tabs whose page was quietened, with the site they were on.
    quiet: HashSet<(String, String)>,
}

/// The host a person reads for an address (`bank.example`, `127.0.0.1:8080`), or the address itself when it has none.
#[must_use]
pub fn site_of(url: &str) -> String {
    match url::Url::parse(url) {
        Ok(u) => match (u.host_str(), u.port()) {
            (Some(host), Some(port)) => format!("{host}:{port}"),
            (Some(host), None) => host.to_owned(),
            _ => url.to_owned(),
        },
        Err(_) => url.to_owned(),
    }
}

fn cut(text: &str, limit: usize) -> String {
    if text.chars().count() <= limit {
        return text.to_owned();
    }
    let mut out: String = text.chars().take(limit).collect();
    out.push('…');
    out
}

impl PageAsks {
    #[must_use]
    pub fn new() -> Self {
        Self { pending: BTreeMap::new(), next: 1, quiet: HashSet::new() }
    }

    /// A page in `tab` asks the person. Returns the ask for the interface to show, or `None` when it was answered at once
    /// (a quietened page).
    pub fn ask(&mut self, tab: &str, request: &Request<'_>, answer: Answer) -> Option<Asked> {
        let Request { url, kind, site, message, default } = *request;
        let origin = crate::site_permissions::origin_of(url);
        if kind.can_be_quiet() && origin.as_ref().is_some_and(|o| self.quiet.contains(&(tab.to_owned(), o.clone()))) {
            answer(Reply::cancel_for(kind));
            return None;
        }
        self.cancel_tab(tab);
        let id = self.next;
        self.next += 1;
        let insecure = matches!(kind, Kind::SignIn { proxy: false }) && url::Url::parse(url).is_ok_and(|u| u.scheme() == "http") && !is_loopback(url);
        let asked = Asked {
            id,
            tab: tab.to_owned(),
            kind,
            site: site.map_or_else(|| site_of(url), str::to_owned),
            message: cut(message.trim_end(), MESSAGE_LIMIT),
            default: cut(default, INPUT_LIMIT),
            insecure,
        };
        self.pending.insert(id, Pending { asked: asked.clone(), origin, answer });
        Some(asked)
    }

    /// The person answered ask `id`. With `quiet`, the page's further alerts, confirms and prompts are answered without
    /// asking until its tab leaves the site. Returns whether there was such an ask.
    pub fn answer(&mut self, id: u64, mut reply: Reply, quiet: bool) -> bool {
        let Some(p) = self.pending.remove(&id) else { return false };
        if quiet && p.asked.kind.can_be_quiet()
            && let Some(origin) = p.origin
        {
            self.quiet.insert((p.asked.tab.clone(), origin));
        }
        reply.text = cut(&reply.text, INPUT_LIMIT);
        reply.user = cut(&reply.user, INPUT_LIMIT);
        reply.password = cut(&reply.password, INPUT_LIMIT);
        if !matches!(p.asked.kind, Kind::Prompt) {
            reply.text.clear();
        }
        if !matches!(p.asked.kind, Kind::SignIn { .. }) {
            reply.user.clear();
            reply.password.clear();
        }
        (p.answer)(reply);
        true
    }

    /// The page went away or stopped waiting (it navigated, closed, or Chromium took its box back): its ask is cancelled.
    /// Returns whether there was one.
    pub fn cancel_tab(&mut self, tab: &str) -> bool {
        let ids: Vec<u64> = self.pending.iter().filter(|(_, p)| p.asked.tab == tab).map(|(id, _)| *id).collect();
        for id in &ids {
            if let Some(p) = self.pending.remove(id) {
                (p.answer)(Reply::cancel_for(p.asked.kind));
            }
        }
        !ids.is_empty()
    }

    /// The tab moved to `now` (or closed, `None`): a quietened page that is no longer there may ask again.
    pub fn tab_moved(&mut self, tab: &str, now: Option<&str>) {
        let here = now.and_then(crate::site_permissions::origin_of);
        self.quiet.retain(|(t, origin)| t != tab || here.as_deref() == Some(origin.as_str()));
        if now.is_none() {
            self.cancel_tab(tab);
        }
    }

    /// What the page in `tab` waits for, when it does.
    #[must_use]
    pub fn of_tab(&self, tab: &str) -> Option<&Asked> {
        self.pending.values().map(|p| &p.asked).find(|a| a.tab == tab)
    }

    /// The asks waiting for the person, oldest first.
    #[must_use]
    pub fn waiting(&self) -> Vec<Asked> {
        self.pending.values().map(|p| p.asked.clone()).collect()
    }
}

impl Reply {
    /// What a box closed without an answer says: OK for an alert (it has nothing else), Cancel for the rest.
    #[must_use]
    pub fn cancel_for(kind: Kind) -> Self {
        Self { ok: matches!(kind, Kind::Alert), ..Self::default() }
    }
}

fn is_loopback(url: &str) -> bool {
    url::Url::parse(url).is_ok_and(|u| match u.host() {
        Some(url::Host::Ipv4(ip)) => ip.is_loopback(),
        Some(url::Host::Ipv6(ip)) => ip.is_loopback(),
        Some(url::Host::Domain(d)) => d == "localhost",
        None => false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    fn catcher() -> (Arc<Mutex<Option<Reply>>>, Answer) {
        let got = Arc::new(Mutex::new(None));
        let to = got.clone();
        (got, Box::new(move |r| *to.lock().unwrap() = Some(r)))
    }

    #[test]
    fn a_prompt_waits_for_the_person_and_gets_what_they_typed() {
        let mut asks = PageAsks::new();
        let (got, answer) = catcher();
        let asked = asks.ask("t1", &Request { url: "https://shop.example:8443/cart", kind: Kind::Prompt, site: None, message: "Your name?\n", default: "Ann" }, answer).unwrap();
        assert_eq!(asked.site, "shop.example:8443");
        assert_eq!(asked.message, "Your name?");
        assert_eq!(asked.to_json()["default"], "Ann");
        assert_eq!(asked.to_json()["kind"], "prompt");
        assert!(got.lock().unwrap().is_none(), "the page waits");
        assert_eq!(asks.waiting(), vec![asked.clone()]);
        assert_eq!(asks.of_tab("t1").map(Asked::told).as_deref(), Some("shop.example:8443 asks in a box of its own, \"Your name?\", and wants something typed"));
        assert!(asks.of_tab("t2").is_none());
        let reply = Reply { ok: true, text: "Bea".into(), user: "not for a prompt".into(), password: "x".into() };
        assert!(asks.answer(asked.id, reply, false));
        assert_eq!(got.lock().unwrap().clone(), Some(Reply { ok: true, text: "Bea".into(), ..Reply::default() }));
        assert!(!asks.answer(asked.id, Reply::default(), false), "answered once");
        assert!(asks.waiting().is_empty());
    }

    #[test]
    fn a_new_ask_replaces_the_tabs_unanswered_one_and_a_closed_tab_cancels_its_ask() {
        let mut asks = PageAsks::new();
        let (first, answer) = catcher();
        asks.ask("t1", &Request { url: "https://a.example/", kind: Kind::Confirm, site: None, message: "Sure?", default: "" }, answer).unwrap();
        let (alert, answer) = catcher();
        let b = asks.ask("t1", &Request { url: "https://a.example/", kind: Kind::Alert, site: None, message: "Hi", default: "" }, answer).unwrap();
        assert_eq!(first.lock().unwrap().clone(), Some(Reply::cancel()), "the confirm is cancelled");
        assert_eq!(asks.waiting().iter().map(|a| a.id).collect::<Vec<_>>(), vec![b.id]);
        // Another tab's ask is its own.
        let (_, answer) = catcher();
        asks.ask("t2", &Request { url: "https://b.example/", kind: Kind::Alert, site: None, message: "Other", default: "" }, answer).unwrap();
        asks.tab_moved("t1", None);
        assert_eq!(alert.lock().unwrap().clone(), Some(Reply { ok: true, ..Reply::default() }), "an alert closed unanswered is OK");
        assert_eq!(asks.waiting().len(), 1);
        assert!(!asks.cancel_tab("t1"));
        assert!(asks.cancel_tab("t2"));
    }

    #[test]
    fn a_quietened_page_is_answered_without_asking_until_its_tab_leaves_the_site() {
        let mut asks = PageAsks::new();
        let (_, answer) = catcher();
        let a = asks.ask("t1", &Request { url: "https://spam.example/1", kind: Kind::Alert, site: None, message: "Win!", default: "" }, answer).unwrap();
        asks.answer(a.id, Reply { ok: true, ..Reply::default() }, true);
        let (got, answer) = catcher();
        assert!(asks.ask("t1", &Request { url: "https://spam.example/2", kind: Kind::Confirm, site: None, message: "Really?", default: "" }, answer).is_none());
        assert_eq!(got.lock().unwrap().clone(), Some(Reply::cancel()), "Cancel, without asking");
        let (got, answer) = catcher();
        assert!(asks.ask("t1", &Request { url: "https://spam.example/2", kind: Kind::Alert, site: None, message: "Again", default: "" }, answer).is_none());
        assert_eq!(got.lock().unwrap().as_ref().map(|r| r.ok), Some(true));
        // Leaving is always asked, and so is another tab on the same site.
        let (_, answer) = catcher();
        assert!(asks.ask("t1", &Request { url: "https://spam.example/2", kind: Kind::Leave { reload: false }, site: None, message: "", default: "" }, answer).is_some());
        let (_, answer) = catcher();
        assert!(asks.ask("t2", &Request { url: "https://spam.example/", kind: Kind::Alert, site: None, message: "x", default: "" }, answer).is_some());
        // Staying on the site keeps it quiet; leaving lets it ask again.
        asks.tab_moved("t1", Some("https://spam.example/3"));
        let (_, answer) = catcher();
        assert!(asks.ask("t1", &Request { url: "https://spam.example/3", kind: Kind::Alert, site: None, message: "x", default: "" }, answer).is_none());
        asks.tab_moved("t1", Some("https://news.example/"));
        asks.tab_moved("t1", Some("https://spam.example/"));
        let (_, answer) = catcher();
        assert!(asks.ask("t1", &Request { url: "https://spam.example/", kind: Kind::Alert, site: None, message: "x", default: "" }, answer).is_some());
    }

    #[test]
    fn a_sign_in_names_the_site_or_proxy_warns_over_plain_http_and_keeps_only_its_fields() {
        let mut asks = PageAsks::new();
        let (got, answer) = catcher();
        let a = asks.ask("t1", &Request { url: "http://intranet.example/wiki", kind: Kind::SignIn { proxy: false }, site: None, message: "Staff only", default: "" }, answer).unwrap();
        assert!(a.insecure);
        assert_eq!(a.to_json()["kind"], "signIn");
        assert_eq!(a.to_json()["insecure"], true);
        asks.answer(a.id, Reply { ok: true, text: "dropped".into(), user: "ann".into(), password: "pw".into() }, true);
        assert_eq!(got.lock().unwrap().clone(), Some(Reply { ok: true, text: String::new(), user: "ann".into(), password: "pw".into() }));
        // Signing in is never quietened.
        let (_, answer) = catcher();
        let b = asks.ask("t1", &Request { url: "https://intranet.example/", kind: Kind::SignIn { proxy: false }, site: None, message: "", default: "" }, answer).unwrap();
        assert!(!b.insecure, "https");
        let (_, answer) = catcher();
        assert!(!asks.ask("t1", &Request { url: "http://127.0.0.1:9000/", kind: Kind::SignIn { proxy: false }, site: None, message: "", default: "" }, answer).unwrap().insecure, "this computer");
        let (_, answer) = catcher();
        let p = asks.ask("t1", &Request { url: "http://site.example/", kind: Kind::SignIn { proxy: true }, site: Some("proxy.corp:3128"), message: "Proxy", default: "" }, answer).unwrap();
        assert_eq!(p.site, "proxy.corp:3128");
        assert_eq!(p.to_json()["proxy"], true);
    }

    #[test]
    fn long_messages_are_cut() {
        let mut asks = PageAsks::new();
        let (_, answer) = catcher();
        let long = "x".repeat(MESSAGE_LIMIT + 50);
        let a = asks.ask("t1", &Request { url: "https://a.example/", kind: Kind::Alert, site: None, message: &long, default: "" }, answer).unwrap();
        assert_eq!(a.message.chars().count(), MESSAGE_LIMIT + 1);
        assert!(a.message.ends_with('…'));
        assert_eq!(site_of("not a url"), "not a url");
    }
}
