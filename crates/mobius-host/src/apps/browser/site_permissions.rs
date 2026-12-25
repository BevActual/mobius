//! What web pages may use: the camera, the microphone, the screen, the person's location and notifications. A page
//! that asks is answered from what the person chose for its site before; otherwise the Browser shows a prompt in the
//! tab's strip (Allow on every visit, Allow this time, Don't allow) and the page waits for the answer, as in Chrome.
//! Choices kept "on every visit" are saved per site and can be forgotten from the Browser's settings.
use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;

use serde_json::{Value, json};

/// What a page may ask for, in the names the interface shows.
pub const KINDS: [&str; 5] = ["camera", "microphone", "screen", "location", "notifications"];

/// What to do with a page's request: the kinds allowed (possibly none).
pub type Answer = Box<dyn FnOnce(Vec<String>) + Send>;

struct Pending {
    tab: String,
    origin: String,
    kinds: Vec<String>,
    answer: Answer,
}

/// A request the person has not answered yet, as the interface shows it.
#[derive(Debug, Clone, PartialEq)]
pub struct Asked {
    pub id: u64,
    pub tab: String,
    pub origin: String,
    pub kinds: Vec<String>,
}

impl Asked {
    #[must_use]
    pub fn to_json(&self) -> Value {
        json!({ "id": self.id, "tabId": self.tab, "origin": self.origin, "kinds": self.kinds })
    }
}

pub struct SitePermissions {
    file: Option<PathBuf>,
    /// Per site (scheme, host and port), per kind: allowed or not, as kept on every visit.
    kept: BTreeMap<String, BTreeMap<String, bool>>,
    pending: HashMap<u64, Pending>,
    next: u64,
    /// Allowed this time only, per tab: the site and what it may use until the tab closes or leaves the site. Chromium
    /// keeps every grant it is given, so these are taken back from it then.
    once: Vec<(String, String, Vec<String>)>,
}

/// A grant Chromium was given that must be taken back: the site and the kinds.
pub type Undo = (String, Vec<String>);

/// The site an address belongs to (`https://meet.example.com`), or `None` for anything that is not a web page.
#[must_use]
pub fn origin_of(url: &str) -> Option<String> {
    let parsed = url::Url::parse(url).ok()?;
    if !matches!(parsed.scheme(), "https" | "http") {
        return None;
    }
    let origin = parsed.origin();
    origin.is_tuple().then(|| origin.ascii_serialization())
}

impl SitePermissions {
    /// Kept in `file`; `None` keeps nothing past this run (tests).
    #[must_use]
    pub fn open(file: Option<PathBuf>) -> Self {
        let mut kept = BTreeMap::new();
        if let Some(Value::Object(sites)) = file.as_deref().and_then(mobius_store::file::read_json).map(|v| v["sites"].clone()) {
            for (origin, kinds) in sites {
                let Value::Object(kinds) = kinds else { continue };
                let choices: BTreeMap<String, bool> = kinds.into_iter().filter(|(k, _)| KINDS.contains(&k.as_str())).filter_map(|(k, v)| v.as_bool().map(|b| (k, b))).collect();
                if !choices.is_empty() {
                    kept.insert(origin, choices);
                }
            }
        }
        Self { file, kept, pending: HashMap::new(), next: 1, once: Vec::new() }
    }

    fn save(&self) {
        if let Some(file) = &self.file {
            mobius_store::file::write_json(file, &json!({ "sites": self.kept }));
        }
    }

    /// A page in `tab` at `url` asks for `kinds`. Answered at once when every kind was chosen before for its site (or
    /// is nothing Mobius asks about, or the page is not a web page: then no); otherwise kept until the person answers,
    /// and returned so the interface can ask.
    pub fn ask(&mut self, tab: &str, url: &str, kinds: Vec<String>, answer: Answer) -> Option<Asked> {
        let kinds: Vec<String> = kinds.into_iter().filter(|k| KINDS.contains(&k.as_str())).collect();
        let Some(origin) = origin_of(url).filter(|_| !kinds.is_empty()) else {
            answer(Vec::new());
            return None;
        };
        let site = self.kept.get(&origin);
        if let Some(site) = site.filter(|s| kinds.iter().all(|k| s.contains_key(k))) {
            answer(kinds.iter().filter(|k| site.get(*k) == Some(&true)).cloned().collect());
            return None;
        }
        // One prompt per tab: a page asking again before it was answered replaces its earlier request, which is refused.
        let earlier: Vec<u64> = self.pending.iter().filter(|(_, p)| p.tab == tab).map(|(id, _)| *id).collect();
        for id in earlier {
            if let Some(p) = self.pending.remove(&id) {
                (p.answer)(Vec::new());
            }
        }
        let id = self.next;
        self.next += 1;
        self.pending.insert(id, Pending { tab: tab.to_owned(), origin: origin.clone(), kinds: kinds.clone(), answer });
        Some(Asked { id, tab: tab.to_owned(), origin, kinds })
    }

    /// The person answered request `id`: `allow` or not, and `keep` to remember it for the site on every visit.
    /// Returns whether there was such a request.
    pub fn answer(&mut self, id: u64, allow: bool, keep: bool) -> bool {
        let Some(p) = self.pending.remove(&id) else { return false };
        if allow && !keep {
            self.once.push((p.tab.clone(), p.origin.clone(), p.kinds.clone()));
        }
        if keep {
            let site = self.kept.entry(p.origin.clone()).or_default();
            for kind in &p.kinds {
                site.insert(kind.clone(), allow);
            }
            self.save();
        }
        (p.answer)(if allow { p.kinds } else { Vec::new() });
        true
    }

    /// A tab closed (`now` is `None`) or moved to the address `now`: an unanswered request from another site is refused,
    /// and what that tab was allowed this time only on a site it left is returned, to take back from Chromium (unless
    /// another tab still uses it, or it is kept for the site). The first value says whether the waiting list changed.
    pub fn tab_moved(&mut self, tab: &str, now: Option<&str>) -> (bool, Vec<Undo>) {
        let here = now.and_then(origin_of);
        let stays = |origin: &str| here.as_deref() == Some(origin);
        let ids: Vec<u64> = self.pending.iter().filter(|(_, p)| p.tab == tab && !stays(&p.origin)).map(|(id, _)| *id).collect();
        for id in &ids {
            if let Some(p) = self.pending.remove(id) {
                (p.answer)(Vec::new());
            }
        }
        let (gone, kept): (Vec<_>, Vec<_>) = std::mem::take(&mut self.once).into_iter().partition(|(t, origin, _)| t == tab && !stays(origin));
        self.once = kept;
        let mut undo: Vec<Undo> = Vec::new();
        for (_, origin, kinds) in gone {
            let still = |k: &String| self.once.iter().any(|(_, o, ks)| *o == origin && ks.contains(k)) || self.kept.get(&origin).and_then(|s| s.get(k)) == Some(&true);
            let kinds: Vec<String> = kinds.into_iter().filter(|k| !still(k)).collect();
            if !kinds.is_empty() {
                undo.push((origin, kinds));
            }
        }
        (!ids.is_empty(), undo)
    }

    /// Chromium took back the prompt it asked `tab` for (the page went away or stopped asking): an unanswered request
    /// from that tab is refused. Returns whether there was one.
    pub fn prompt_gone(&mut self, tab: &str) -> bool {
        let ids: Vec<u64> = self.pending.iter().filter(|(_, p)| p.tab == tab).map(|(id, _)| *id).collect();
        for id in &ids {
            if let Some(p) = self.pending.remove(id) {
                (p.answer)(Vec::new());
            }
        }
        !ids.is_empty()
    }

    /// The requests waiting for an answer, oldest first.
    #[must_use]
    pub fn waiting(&self) -> Vec<Asked> {
        let mut out: Vec<Asked> = self.pending.iter().map(|(id, p)| Asked { id: *id, tab: p.tab.clone(), origin: p.origin.clone(), kinds: p.kinds.clone() }).collect();
        out.sort_by_key(|a| a.id);
        out
    }

    /// Every site with a kept choice, for the Browser's settings.
    #[must_use]
    pub fn list(&self) -> Value {
        Value::Array(self.kept.iter().map(|(origin, kinds)| json!({ "origin": origin, "kinds": kinds })).collect())
    }

    /// Forgets the kept choices for `origin` (its pages ask again). Returns what to take back from Chromium.
    pub fn forget(&mut self, origin: &str) -> Option<Undo> {
        let kinds = self.kept.remove(origin)?;
        self.save();
        Some((origin.to_owned(), kinds.into_keys().collect()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    fn catcher() -> (Arc<Mutex<Option<Vec<String>>>>, Answer) {
        let got = Arc::new(Mutex::new(None));
        let to = got.clone();
        (got, Box::new(move |kinds| *to.lock().unwrap() = Some(kinds)))
    }

    fn kinds(k: &[&str]) -> Vec<String> {
        k.iter().map(|s| (*s).to_owned()).collect()
    }

    #[test]
    fn a_page_waits_for_the_person_and_a_choice_kept_answers_the_next_visit_at_once() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("site-permissions.json");
        let mut perms = SitePermissions::open(Some(file.clone()));
        let (got, answer) = catcher();
        let asked = perms.ask("t1", "https://meet.example.com/room/1", kinds(&["camera", "microphone"]), answer).unwrap();
        assert_eq!(asked.origin, "https://meet.example.com");
        assert!(got.lock().unwrap().is_none(), "the page waits");
        assert!(perms.answer(asked.id, true, true));
        assert_eq!(got.lock().unwrap().clone(), Some(kinds(&["camera", "microphone"])));
        // Another start, another page on the same site: answered from what was kept, nobody asked.
        let mut again = SitePermissions::open(Some(file));
        let (got, answer) = catcher();
        assert!(again.ask("t2", "https://meet.example.com/other", kinds(&["microphone"]), answer).is_none());
        assert_eq!(got.lock().unwrap().clone(), Some(kinds(&["microphone"])));
        // Something not chosen before for that site is asked.
        let (_, answer) = catcher();
        assert!(again.ask("t2", "https://meet.example.com/other", kinds(&["location"]), answer).is_some());
    }

    #[test]
    fn allowed_this_time_is_not_kept_and_dont_allow_on_every_visit_refuses_without_asking() {
        let mut perms = SitePermissions::open(None);
        let (got, answer) = catcher();
        let asked = perms.ask("t1", "https://a.example/", kinds(&["camera"]), answer).unwrap();
        perms.answer(asked.id, true, false);
        assert_eq!(got.lock().unwrap().clone(), Some(kinds(&["camera"])));
        let (_, answer) = catcher();
        let asked = perms.ask("t1", "https://a.example/", kinds(&["camera"]), answer).expect("asked again");
        perms.answer(asked.id, false, true);
        let (got, answer) = catcher();
        assert!(perms.ask("t1", "https://a.example/x", kinds(&["camera"]), answer).is_none());
        assert_eq!(got.lock().unwrap().clone(), Some(Vec::new()));
        assert_eq!(perms.forget("https://a.example"), Some(("https://a.example".to_owned(), kinds(&["camera"]))));
        let (_, answer) = catcher();
        assert!(perms.ask("t1", "https://a.example/x", kinds(&["camera"]), answer).is_some(), "forgotten: asked again");
    }

    #[test]
    fn pages_that_are_not_on_the_web_and_kinds_mobius_does_not_ask_about_are_refused_and_a_closed_tab_refuses_its_request() {
        let mut perms = SitePermissions::open(None);
        let (got, answer) = catcher();
        assert!(perms.ask("t1", "file:///C:/x.html", kinds(&["camera"]), answer).is_none());
        assert_eq!(got.lock().unwrap().clone(), Some(Vec::new()));
        let (got, answer) = catcher();
        assert!(perms.ask("t1", "https://a.example/", kinds(&["midi"]), answer).is_none());
        assert_eq!(got.lock().unwrap().clone(), Some(Vec::new()));
        let (got, answer) = catcher();
        let asked = perms.ask("t1", "https://a.example/", kinds(&["notifications"]), answer).unwrap();
        assert_eq!(perms.waiting(), vec![asked.clone()]);
        assert_eq!(perms.tab_moved("t1", None), (true, Vec::new()));
        assert_eq!(got.lock().unwrap().clone(), Some(Vec::new()));
        assert!(!perms.answer(asked.id, true, true), "already gone");
        assert!(perms.waiting().is_empty());
        let (got, answer) = catcher();
        perms.ask("t1", "https://a.example/", kinds(&["location"]), answer).unwrap();
        assert!(perms.prompt_gone("t1"));
        assert_eq!(got.lock().unwrap().clone(), Some(Vec::new()));
        assert!(!perms.prompt_gone("t1"));
    }

    #[test]
    fn a_page_asking_again_replaces_its_unanswered_request() {
        let mut perms = SitePermissions::open(None);
        let (first, answer) = catcher();
        let a = perms.ask("t1", "https://a.example/", kinds(&["camera"]), answer).unwrap();
        let (_, answer) = catcher();
        let b = perms.ask("t1", "https://a.example/", kinds(&["microphone"]), answer).unwrap();
        assert_eq!(first.lock().unwrap().clone(), Some(Vec::new()));
        assert_eq!(perms.waiting().iter().map(|w| w.id).collect::<Vec<_>>(), vec![b.id]);
        assert_ne!(a.id, b.id);
    }

    #[test]
    fn allowed_this_time_is_taken_back_when_the_tab_leaves_the_site_but_not_while_it_stays() {
        let mut perms = SitePermissions::open(None);
        let (_, answer) = catcher();
        let asked = perms.ask("t1", "https://meet.example/a", kinds(&["camera", "microphone"]), answer).unwrap();
        perms.answer(asked.id, true, false);
        assert_eq!(perms.tab_moved("t1", Some("https://meet.example/b")), (false, Vec::new()), "same site: still allowed");
        let (_, answer) = catcher();
        let other = perms.ask("t2", "https://meet.example/c", kinds(&["microphone"]), answer).unwrap();
        perms.answer(other.id, true, false);
        // The first tab leaves: its camera goes back, the microphone stays while the second tab still uses it.
        assert_eq!(perms.tab_moved("t1", Some("https://news.example/")), (false, vec![("https://meet.example".to_owned(), kinds(&["camera"]))]));
        assert_eq!(perms.tab_moved("t2", None), (false, vec![("https://meet.example".to_owned(), kinds(&["microphone"]))]));
    }
}
