//! Ad and tracker blocking in the Browser's tabs (docs/design/chromium-patches.md, item 3). Off until the person turns
//! it on, and then nothing is loaded or fetched until a page is opened.
//!
//! What to block comes from EasyList and EasyPrivacy, matched by Brave's `adblock` engine. The lists are fetched from
//! their makers, kept in the data folder and read again every few days; they are never part of Mobius. The page engine
//! asks [`AdBlock::blocks`] about each request a page makes, on the thread the requests start on, so the answer always
//! comes from memory: while the lists are not ready yet, nothing is blocked. A page itself is never blocked, only what
//! it loads.
use std::collections::{HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, RwLock};
use std::time::{Duration, SystemTime};

use adblock::lists::{FilterSet, ParseOptions, RuleTypes};
use adblock::request::Request;
use serde_json::{Value, json};

/// The lists, by the name of the file each is kept in.
const LISTS: [(&str, &str); 2] = [("easylist.txt", "https://easylist.to/easylist/easylist.txt"), ("easyprivacy.txt", "https://easylist.to/easylist/easyprivacy.txt")];
/// The lists ask to be read again after four to six days.
const FRESH_FOR: Duration = Duration::from_secs(4 * 24 * 60 * 60);
/// After a list could not be fetched, how long until it is tried again.
const TRY_AGAIN: Duration = Duration::from_secs(30 * 60);
/// Both lists are under 3 MB; something far larger is not a list.
const MAX_LIST: u64 = 16 * 1024 * 1024;

/// What a page loads, as the lists name it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// The page itself, or a link followed in the tab. Never blocked.
    Page,
    Frame,
    Style,
    Script,
    Image,
    Font,
    Media,
    Object,
    Fetch,
    Ping,
    Other,
}

impl Kind {
    fn name(self) -> &'static str {
        match self {
            Kind::Page => "document",
            Kind::Frame => "subdocument",
            Kind::Style => "stylesheet",
            Kind::Script => "script",
            Kind::Image => "image",
            Kind::Font => "font",
            Kind::Media => "media",
            Kind::Object => "object",
            Kind::Fetch => "xmlhttprequest",
            Kind::Ping => "ping",
            Kind::Other => "other",
        }
    }
}

/// Fetches a list's text from its address.
pub type Fetch = Box<dyn Fn(&str) -> Result<String, String> + Send + Sync>;

#[derive(Default)]
struct Sites {
    /// Sites the person turned blocking off for, by registered name (`news.example`).
    kept: HashSet<String>,
    /// What was said in a private tab instead, true for off: forgotten when Mobius closes, and never written down.
    private: HashMap<String, bool>,
}

pub struct AdBlock {
    dir: PathBuf,
    fetch: Fetch,
    on: AtomicBool,
    /// The lists, once they are read. Gone again when blocking is turned off.
    engine: RwLock<Option<Arc<adblock::Engine>>>,
    /// The lists are being read or fetched now.
    working: AtomicBool,
    /// When the lists were last looked at for being out of date.
    looked: Mutex<Option<SystemTime>>,
    problem: Mutex<Option<String>>,
    sites: RwLock<Sites>,
    /// What each tab's page had blocked, by a hash of its address, with the page's site.
    counts: Mutex<HashMap<String, (String, HashSet<u64>)>>,
}

/// The boxes to close on one page.
pub struct Hides {
    /// What to hide there whatever is in it.
    pub selectors: Vec<String>,
    exceptions: HashSet<String>,
    /// The lists ask that only what is written for this site is hidden on it.
    own_only: bool,
    engine: Arc<adblock::Engine>,
}

impl Hides {
    /// What to hide of the names found in the page: `.class` and `#id`. The lists hold thousands of names, so a page is
    /// only given the ones it uses.
    #[must_use]
    pub fn among(&self, names: &[String]) -> Vec<String> {
        if self.own_only {
            return Vec::new();
        }
        let of = |mark: char| names.iter().filter_map(move |n| n.strip_prefix(mark));
        let mut found = self.engine.hidden_class_id_selectors(of('.'), of('#'), &self.exceptions);
        found.sort_unstable();
        found.dedup();
        found
    }
}

/// A page left open that keeps asking for new addresses is counted no further than this.
const MOST_COUNTED: usize = 9_999;

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The site a page belongs to, as the person means it: `www.news.example` and `m.news.example` are both `news.example`.
/// An address made of numbers, or a name with no public suffix, is its own site.
#[must_use]
pub fn site_of(page: &str) -> Option<String> {
    let url = url::Url::parse(page).ok().filter(|u| matches!(u.scheme(), "http" | "https"))?;
    match url.host()? {
        url::Host::Domain(name) => Some(psl::domain_str(name).unwrap_or(name).to_owned()),
        address => Some(address.to_string()),
    }
}

/// The page a request belongs to: the address its tab shows or, for the moment a new page has taken the old one's place
/// and has no address yet, the origin that asked. Without it, what a page asks for first would never be blocked.
#[must_use]
pub fn page_of<'a>(shown: &'a str, asked_by: &'a str) -> &'a str {
    if site_of(shown).is_some() { shown } else { asked_by }
}

/// Whether a text is a list of filters, not an error page or a sign-in page sent in its place.
fn is_list(text: &str) -> bool {
    text.trim_start().starts_with("[Adblock Plus") && text.lines().filter(|l| !l.starts_with('!')).nth(1).is_some()
}

fn engine_of(lists: Vec<String>) -> adblock::Engine {
    let mut set = FilterSet::new(false);
    for text in lists {
        set.add_filter_list(text, ParseOptions { rule_types: RuleTypes::All, ..ParseOptions::default() });
    }
    adblock::Engine::new_with_filter_set(set)
}

/// Fetches over the network. The end-to-end tests name a server of their own.
pub fn fetch_list(address: &str) -> Result<String, String> {
    let testing = std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1");
    let address = match std::env::var("MOBIUS_TEST_AD_LISTS").ok().filter(|_| testing) {
        Some(base) => format!("{base}{}", address.rsplit('/').next().unwrap_or("")),
        None => address.to_owned(),
    };
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_connect(Some(Duration::from_secs(10))).timeout_global(Some(Duration::from_secs(60))).user_agent("Mozilla/5.0 (compatible; Mobius)").build().into();
    let mut answer = agent.get(&address).call().map_err(|e| e.to_string())?;
    answer.body_mut().with_config().limit(MAX_LIST).read_to_string().map_err(|e| e.to_string())
}

impl AdBlock {
    #[must_use]
    pub fn new(dir: PathBuf, fetch: Fetch) -> Self {
        Self {
            dir,
            fetch,
            on: AtomicBool::new(false),
            engine: RwLock::new(None),
            working: AtomicBool::new(false),
            looked: Mutex::new(None),
            problem: Mutex::new(None),
            sites: RwLock::default(),
            counts: Mutex::default(),
        }
    }

    /// Takes the settings: whether to block, and the sites where it is off. Turned off, the lists leave the memory.
    pub fn set(&self, on: bool, off_for: &[String]) {
        self.sites.write().unwrap_or_else(PoisonError::into_inner).kept = off_for.iter().cloned().collect();
        self.on.store(on, Ordering::Release);
        if !on {
            *self.engine.write().unwrap_or_else(PoisonError::into_inner) = None;
            *lock(&self.looked) = None;
            *lock(&self.problem) = None;
            lock(&self.counts).clear();
        }
    }

    #[must_use]
    pub fn is_on(&self) -> bool {
        self.on.load(Ordering::Acquire)
    }

    fn off_for(&self, site: &str, private: bool) -> bool {
        let sites = self.sites.read().unwrap_or_else(PoisonError::into_inner);
        sites.private.get(site).copied().filter(|_| private).unwrap_or_else(|| sites.kept.contains(site))
    }

    /// Turns blocking off (or on again) for a site, in private tabs only, until Mobius closes.
    pub fn set_private(&self, site: &str, off: bool) {
        self.sites.write().unwrap_or_else(PoisonError::into_inner).private.insert(site.to_owned(), off);
    }

    /// Whether the page `page`, open in `tab`, may not load `url`. Answers from memory, at once.
    pub fn blocks(self: &Arc<Self>, tab: &str, private: bool, page: &str, url: &str, kind: Kind) -> bool {
        if !self.is_on() {
            return false;
        }
        if kind == Kind::Page {
            // A page is starting: its count starts again, and the lists are made ready for what it loads.
            lock(&self.counts).remove(tab);
            self.make_ready();
            return false;
        }
        let Some(engine) = self.engine.read().unwrap_or_else(PoisonError::into_inner).clone() else { return false };
        let Some(site) = site_of(page) else { return false };
        if self.off_for(&site, private) {
            return false;
        }
        let Ok(request) = Request::new(url, page, kind.name(), "GET") else { return false };
        let blocked = engine.check_network_request(&request).should_block();
        if blocked {
            let mut counts = lock(&self.counts);
            let count = counts.entry(tab.to_owned()).or_default();
            if count.0 != site {
                *count = (site, HashSet::new());
            }
            // Asked for again, it is still one: Chromium asks for a blocked picture twice, as it looks ahead in the
            // page and as it draws it, and a tracker may keep trying.
            if count.1.len() < MOST_COUNTED {
                let mut hasher = DefaultHasher::new();
                url.hash(&mut hasher);
                count.1.insert(hasher.finish());
            }
        }
        blocked
    }

    /// What is hidden on a page because it only holds adverts, for [`crate::apps::browser::ad_hide`]. None where nothing is blocked.
    #[must_use]
    pub fn hides(&self, private: bool, page: &str) -> Option<Hides> {
        if !self.is_on() || self.off_for(&site_of(page)?, private) {
            return None;
        }
        let engine = self.engine.read().unwrap_or_else(PoisonError::into_inner).clone()?;
        let mut found = engine.url_cosmetic_resources(page);
        let mut selectors: Vec<String> = std::mem::take(&mut found.hide_selectors).into_iter().collect();
        selectors.sort_unstable();
        Some(Hides { selectors, exceptions: found.exceptions, own_only: found.generichide, engine })
    }

    /// A tab closed: nothing about it is kept.
    pub fn forget(&self, tab: &str) {
        lock(&self.counts).remove(tab);
    }

    /// What the Browser shows beside the address: whether blocking is on, off for this page's site, how much was
    /// blocked, and whether the lists are here yet.
    #[must_use]
    pub fn state(&self, tab: &str, private: bool, page: &str) -> Value {
        let site = site_of(page);
        let blocked = lock(&self.counts).get(tab).filter(|c| Some(&c.0) == site.as_ref()).map_or(0, |c| c.1.len());
        json!({
            "on": self.is_on(),
            "site": site,
            "offHere": site.as_deref().is_some_and(|s| self.off_for(s, private)),
            "blocked": blocked,
            "ready": self.engine.read().unwrap_or_else(PoisonError::into_inner).is_some(),
            "problem": *lock(&self.problem),
        })
    }

    /// Reads the lists, or fetches the ones that are missing or old, on a thread of its own. Does nothing while that is
    /// going on, or when it was done a short while ago.
    fn make_ready(self: &Arc<Self>) {
        let missing = self.engine.read().unwrap_or_else(PoisonError::into_inner).is_none();
        let recent = lock(&self.looked).is_some_and(|at| at.elapsed().is_ok_and(|gone| gone < TRY_AGAIN));
        if recent || self.working.swap(true, Ordering::AcqRel) {
            return;
        }
        let this = self.clone();
        std::thread::spawn(move || {
            this.load(missing);
            this.working.store(false, Ordering::Release);
        });
    }

    /// First what is kept, so that blocking starts at once, then what has to be fetched.
    fn load(&self, missing: bool) {
        if missing && self.is_on() {
            self.use_kept();
        }
        let mut fetched = false;
        let mut problem = None;
        for (name, address) in LISTS {
            let file = self.dir.join(name);
            let fresh = std::fs::metadata(&file).and_then(|m| m.modified()).is_ok_and(|at| at.elapsed().map_or(true, |gone| gone < FRESH_FOR));
            if fresh || !self.is_on() {
                continue;
            }
            match (self.fetch)(address).and_then(|text| if is_list(&text) { Ok(text) } else { Err("what came was not a list".to_owned()) }) {
                Ok(text) => {
                    let part = file.with_extension("part");
                    let kept = std::fs::create_dir_all(&self.dir).and_then(|()| std::fs::write(&part, text)).and_then(|()| std::fs::rename(&part, &file));
                    match kept {
                        Ok(()) => fetched = true,
                        Err(e) => problem = Some(e.to_string()),
                    }
                }
                // The list from last time goes on working.
                Err(e) => problem = Some(e),
            }
        }
        if fetched {
            self.use_kept();
        }
        *lock(&self.problem) = problem;
        *lock(&self.looked) = Some(SystemTime::now());
    }

    fn use_kept(&self) {
        let lists: Vec<String> = LISTS.iter().filter_map(|(name, _)| std::fs::read_to_string(self.dir.join(name)).ok()).filter(|text| is_list(text)).collect();
        if lists.is_empty() {
            return;
        }
        let ready = Arc::new(engine_of(lists));
        let mut engine = self.engine.write().unwrap_or_else(PoisonError::into_inner);
        // Turned off meanwhile: nothing stays in memory.
        if self.is_on() {
            *engine = Some(ready);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    const PAGE: &str = "https://www.news.example/story";
    const EASY: &str = "[Adblock Plus 2.0]\n! Title: Test\n||ads.example^\n@@||ads.example/needed.js\n/banner/*$image,third-party\n";
    const PRIVACY: &str = "[Adblock Plus 2.0]\n! Title: Test\n||count.example^$third-party\n||news.example/pixel\n";

    fn lists(address: &str) -> Result<String, String> {
        Ok(if address.ends_with("easylist.txt") { EASY } else { PRIVACY }.to_owned())
    }

    fn ready(block: &Arc<AdBlock>) {
        assert!(!block.blocks("t1", false, PAGE, PAGE, Kind::Page));
        for _ in 0..400 {
            if !block.working.load(Ordering::Acquire) {
                return;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        panic!("the lists were never ready");
    }

    #[test]
    fn a_page_with_no_address_yet_goes_by_the_origin_that_asks() {
        assert_eq!(page_of(PAGE, "https://frame.example"), PAGE);
        assert_eq!(page_of("", "https://www.news.example"), "https://www.news.example");
        assert_eq!(page_of("about:blank", "https://www.news.example"), "https://www.news.example");
        let dir = tempfile::tempdir().unwrap();
        let block = Arc::new(AdBlock::new(dir.path().join("ads"), Box::new(lists)));
        block.set(true, &[]);
        ready(&block);
        assert!(block.blocks("t1", false, page_of("", "https://www.news.example"), "https://cdn.example/banner/1.png", Kind::Image));
        assert_eq!(block.state("t1", false, PAGE)["blocked"], 1);
        // Off for the site is off for what it asks for first, too.
        block.set(true, &["news.example".to_owned()]);
        assert!(!block.blocks("t1", false, page_of("", "https://www.news.example"), "https://cdn.example/banner/1.png", Kind::Image));
    }

    #[test]
    fn what_the_lists_name_is_blocked_and_counted_and_the_rest_loads() {
        let dir = tempfile::tempdir().unwrap();
        let block = Arc::new(AdBlock::new(dir.path().join("ads"), Box::new(lists)));
        block.set(true, &[]);
        // Before the lists are here, everything loads.
        assert!(!block.blocks("t1", false, PAGE, "https://ads.example/a.js", Kind::Script));
        ready(&block);
        assert!(block.blocks("t1", false, PAGE, "https://ads.example/a.js", Kind::Script));
        assert!(block.blocks("t1", false, PAGE, "https://count.example/hit", Kind::Ping));
        assert!(block.blocks("t1", false, PAGE, "https://www.news.example/pixel?u=1", Kind::Image));
        assert!(block.blocks("t1", false, PAGE, "https://cdn.example/banner/1.png", Kind::Image));
        assert!(!block.blocks("t1", false, PAGE, "https://www.news.example/banner/1.png", Kind::Image), "the site's own");
        assert!(!block.blocks("t1", false, PAGE, "https://ads.example/needed.js", Kind::Script), "the list's own exception");
        assert!(!block.blocks("t1", false, PAGE, "https://cdn.example/app.js", Kind::Script));
        assert_eq!(block.state("t1", false, PAGE)["blocked"], 4);
        assert!(block.blocks("t1", false, PAGE, "https://cdn.example/banner/1.png", Kind::Image));
        assert_eq!(block.state("t1", false, PAGE)["blocked"], 4, "asked for again, it is still one");
        assert_eq!(block.state("t2", false, PAGE)["blocked"], 0);
        // A page is never blocked, not even an address on a list; and its count starts again.
        assert!(!block.blocks("t1", false, "", "https://ads.example/", Kind::Page));
        assert_eq!(block.state("t1", false, PAGE)["blocked"], 0);
    }

    #[test]
    fn off_nothing_is_fetched_read_or_blocked() {
        let dir = tempfile::tempdir().unwrap();
        let asked = Arc::new(AtomicUsize::new(0));
        let count = asked.clone();
        let block = Arc::new(AdBlock::new(dir.path().join("ads"), Box::new(move |a| { count.fetch_add(1, Ordering::SeqCst); lists(a) })));
        ready(&block);
        assert!(!block.blocks("t1", false, PAGE, "https://ads.example/a.js", Kind::Script));
        assert_eq!((asked.load(Ordering::SeqCst), dir.path().join("ads").exists()), (0, false));
        // On, the lists are fetched once; off again, they leave the memory; on again, the kept ones do.
        block.set(true, &[]);
        ready(&block);
        ready(&block);
        assert_eq!(asked.load(Ordering::SeqCst), 2);
        block.set(false, &[]);
        assert!(block.engine.read().unwrap().is_none());
        assert!(!block.blocks("t1", false, PAGE, "https://ads.example/a.js", Kind::Script));
        block.set(true, &[]);
        ready(&block);
        assert!(block.blocks("t1", false, PAGE, "https://ads.example/a.js", Kind::Script));
        assert_eq!(asked.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn the_boxes_adverts_leave_are_named_for_each_page() {
        const HIDING: &str = "[Adblock Plus 2.0]\n! Title: Test\n##.ad-box\n###top-ad\n##.promo > .ad\n##div[data-ad]\nnews.example##.sponsor\nshop.example#@#.ad-box\n@@||plain.example^$generichide\nplain.example##.own\n";
        let dir = tempfile::tempdir().unwrap();
        let block = Arc::new(AdBlock::new(dir.path().join("ads"), Box::new(|a| Ok(if a.ends_with("easylist.txt") { HIDING } else { PRIVACY }.to_owned()))));
        assert!(block.hides(false, PAGE).is_none(), "off");
        block.set(true, &["left.example".to_owned()]);
        assert!(block.hides(false, PAGE).is_none(), "the lists are not here yet");
        ready(&block);
        let names: Vec<String> = [".story", ".ad-box", ".promo", "#top-ad", "#ad-box"].map(str::to_owned).to_vec();
        let news = block.hides(false, PAGE).unwrap();
        assert_eq!(news.selectors, [".sponsor", "div[data-ad]"]);
        assert_eq!(news.among(&names), ["#top-ad", ".ad-box", ".promo > .ad"]);
        let shop = block.hides(false, "https://shop.example/").unwrap();
        assert_eq!(shop.selectors, ["div[data-ad]"]);
        assert_eq!(shop.among(&names), ["#top-ad", ".promo > .ad"], "the list's own exception");
        let plain = block.hides(false, "https://plain.example/").unwrap();
        assert_eq!((plain.selectors.clone(), plain.among(&names)), (vec![".own".to_owned()], Vec::new()));
        assert!(block.hides(false, "https://left.example/").is_none(), "the person allows them there");
        assert!(block.hides(false, "mobius://start").is_none());
    }

    #[test]
    fn a_site_can_be_left_alone_and_a_private_tab_writes_nothing_down() {
        let dir = tempfile::tempdir().unwrap();
        let block = Arc::new(AdBlock::new(dir.path().join("ads"), Box::new(lists)));
        block.set(true, &["news.example".to_owned()]);
        ready(&block);
        let ad = "https://ads.example/a.js";
        assert!(!block.blocks("t1", false, PAGE, ad, Kind::Script));
        assert!(!block.blocks("t1", false, "https://m.news.example/", ad, Kind::Script), "all of the site");
        assert!(block.blocks("t1", false, "https://other.example/", ad, Kind::Script));
        assert_eq!(block.state("t1", false, PAGE)["offHere"], true);
        block.set_private("news.example", false);
        assert!(block.blocks("p1", true, PAGE, ad, Kind::Script), "blocked again, in private tabs only");
        assert!(!block.blocks("t1", false, PAGE, ad, Kind::Script));
        block.set(true, &[]);
        block.set_private("news.example", true);
        assert!(!block.blocks("p1", true, PAGE, ad, Kind::Script));
        assert!(block.blocks("t1", false, PAGE, ad, Kind::Script), "only in private tabs");
        block.set_private("news.example", false);
        assert!(block.blocks("p1", true, PAGE, ad, Kind::Script));
    }

    #[test]
    fn a_list_that_cannot_be_fetched_says_so_and_an_error_page_is_not_kept() {
        let dir = tempfile::tempdir().unwrap();
        let block = Arc::new(AdBlock::new(dir.path().join("ads"), Box::new(|a| if a.ends_with("easylist.txt") { Ok("<html>Sign in to this network</html>".into()) } else { Err("no network".into()) })));
        block.set(true, &[]);
        ready(&block);
        let state = block.state("t1", false, PAGE);
        assert_eq!((state["ready"].clone(), state["problem"].clone()), (json!(false), json!("no network")));
        assert!(!dir.path().join("ads").exists());
        assert!(!block.blocks("t1", false, PAGE, "https://ads.example/a.js", Kind::Script));
    }

    #[test]
    fn a_page_belongs_to_its_registered_name() {
        assert_eq!(site_of("https://www.news.co.uk/a").as_deref(), Some("news.co.uk"));
        assert_eq!(site_of("http://127.0.0.1:8080/").as_deref(), Some("127.0.0.1"));
        assert_eq!(site_of("http://localhost/").as_deref(), Some("localhost"));
        assert_eq!(site_of("mobius://start"), None);
    }

    /// `cargo test -p mobius-host --release ad_block -- --ignored --nocapture`, with the real lists in `AD_LISTS`.
    #[test]
    #[ignore = "measures with the real lists, which are not in the repository"]
    fn how_long_an_answer_takes() {
        let from = PathBuf::from(std::env::var("AD_LISTS").expect("AD_LISTS: a folder with easylist.txt and easyprivacy.txt"));
        let block = Arc::new(AdBlock::new(from, Box::new(|_| Err("not fetched".into()))));
        block.set(true, &[]);
        let began = std::time::Instant::now();
        ready(&block);
        println!("ready in {:?}", began.elapsed());
        let addresses: Vec<String> = (0..20_000).map(|i| format!("https://cdn{}.example.com/assets/{i}/bundle.js", i % 50)).collect();
        let began = std::time::Instant::now();
        for a in &addresses {
            block.blocks("t1", false, PAGE, a, Kind::Script);
        }
        println!("{:?} a request", began.elapsed() / 20_000);
        let began = std::time::Instant::now();
        let hides = block.hides(false, PAGE).unwrap();
        println!("{} selectors for a page in {:?}", hides.selectors.len(), began.elapsed());
    }
}
