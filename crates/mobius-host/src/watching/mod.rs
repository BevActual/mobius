//! Tell me when: something the person asked Mobius to watch for, kept in `watches.json`. What is watched is one plain
//! check that code makes (`look.rs`); a model is only asked what something means, and only about something new. Mobius
//! offers a watch and the person turns it on. docs/design/tell-me-when.md says how it works.
pub mod books;
pub mod look;
pub mod page;

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// As many as one person could follow. Each is a small look, most of them at what is in memory already.
pub const MOST: usize = 100;
/// How long one is kept after it is over, so that its card and the list can say so.
const KEPT_MS: i64 = 7 * DAY_MS;
pub const DAY_MS: i64 = 86_400_000;
/// How long it goes on when nobody said until when.
const USUAL_DAYS: i64 = 90;
/// Rows that wait to be read, over all watches.
const MOST_TOLD: usize = 60;

/// A number passing a mark. One of the two is set.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Mark {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub below: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub above: Option<f64>,
}

impl Mark {
    pub fn is_set(&self) -> bool {
        self.below.is_some() || self.above.is_some()
    }
    pub fn met(&self, n: f64) -> bool {
        self.below.is_some_and(|b| n < b) || self.above.is_some_and(|a| n > a)
    }
}

/// The one plain thing that is looked at.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum What {
    /// A message comes: from someone, about something, or both. `means` is what only reading it can tell.
    Mail { from: String, about: String, means: String },
    /// Nothing has come from someone by a time (local, `YYYY-MM-DDTHH:MM`).
    NoReply { from: String, by: String },
    /// A file arrives in a folder, or one there changes.
    File { folder: String, name: String, ends: String, means: String, changes: bool },
    Page { url: String, price: Mark, in_stock: bool, words: String, gone: bool },
    Cell { workbook: String, sheet: String, cell: String, mark: Mark },
    Row { workbook: String, sheet: String },
    Number { database: String, sql: String, mark: Mark },
    /// So many minutes before something in the calendar, or when it ends.
    Event { about: String, before: Option<i64> },
    /// A bill that is the same each time goes up. Without a payee, any of them.
    Bill { payee: String },
    Balance { account: String, mark: Mark },
}

impl What {
    /// The app it is read from, by its card: that app's level counts for it.
    pub fn app(&self) -> &'static str {
        match self {
            What::Mail { .. } | What::NoReply { .. } => "mail",
            What::File { .. } => "files",
            What::Page { .. } => "browser",
            What::Cell { .. } | What::Row { .. } => "sheets",
            What::Number { .. } => "database",
            What::Event { .. } => "calendar",
            What::Bill { .. } | What::Balance { .. } => "money",
        }
    }

    /// Whether it is about something being so, and not about something new: once it is so, it has to stop being so
    /// before it is told again.
    fn lasts(&self) -> bool {
        matches!(self, What::Page { .. } | What::Cell { .. } | What::Number { .. } | What::Balance { .. })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    /// Mobius offers it; the person has not answered.
    Offered,
    On,
    Paused,
    /// It was told, and was to be told once.
    Told,
    /// Its last day passed, or an answer came before the time it was waited for.
    Over,
    Declined,
}

/// Why something can't be seen now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Trouble {
    pub said: String,
    /// The page wants the person signed in.
    #[serde(default)]
    pub sign_in: bool,
    /// It may be over by itself (no network), so it is only said when it goes on.
    #[serde(default, skip_serializing)]
    pub passing: bool,
}

impl Trouble {
    pub fn plain(said: impl Into<String>) -> Trouble {
        Trouble { said: said.into(), sign_in: false, passing: false }
    }
    pub fn passing(said: impl Into<String>) -> Trouble {
        Trouble { passing: true, ..Trouble::plain(said) }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Watch {
    pub id: String,
    /// What is waited for, as a short sentence: "The chair costs under $200".
    pub title: String,
    /// What it is about, for a number: "The chair".
    #[serde(default)]
    pub name: String,
    /// What is said once it is so: "Veltro's quote is in".
    #[serde(default)]
    pub said: String,
    pub what: What,
    pub each: bool,
    pub until_ms: i64,
    pub state: State,
    pub made_ms: i64,
    #[serde(default)]
    pub looked_ms: i64,
    /// What was seen at the last look, for the card and the list: "$249".
    #[serde(default)]
    pub saw: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trouble: Option<Trouble>,
    /// How many looks in a row saw nothing.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub missed: u32,
    /// What the last look leaves for the next (look.rs).
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub seen: Value,
    /// What Mobius gets ready when it happens, in the person's words.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub then: String,
    /// The steps of it, for the card.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub steps: Vec<String>,
    /// The agent that does it, by id; Mobius itself without one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bot: Option<String>,
    /// Where it was offered, and the call that did, so the thread can show its card.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub conversation: String,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub asked: Value,
}

#[allow(clippy::trivially_copy_pass_by_ref)]
fn is_zero(n: &u32) -> bool {
    *n == 0
}

/// One time it happened, until the person puts it away.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Told {
    pub id: String,
    pub watch: String,
    pub at: i64,
    pub app: String,
    pub title: String,
    pub line: String,
    /// What it opens: a message, a file, a page (look.rs, `Hit::open`).
    pub open: Value,
    /// Mobius can't see it any more.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub blind: bool,
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Kept {
    watches: Vec<Watch>,
    told: Vec<Told>,
}

pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

fn new_id() -> String {
    let mut bytes = [0u8; 6];
    let _ = getrandom::fill(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// A day as `YYYY-MM-DD`, to its end here.
pub fn end_of(day: &str) -> Option<i64> {
    use chrono::TimeZone;
    let day = chrono::NaiveDate::parse_from_str(day.trim(), "%Y-%m-%d").ok()?;
    chrono::Local.from_local_datetime(&day.and_hms_opt(23, 59, 59)?).latest().map(|t| t.timestamp_millis())
}

/// A time here, `YYYY-MM-DDTHH:MM`; a day alone is its end.
pub fn moment(text: &str) -> Option<i64> {
    use chrono::TimeZone;
    let at = chrono::NaiveDateTime::parse_from_str(text.trim().get(..16)?, "%Y-%m-%dT%H:%M").ok()?;
    chrono::Local.from_local_datetime(&at).latest().map(|t| t.timestamp_millis())
}

/// Of these folders, at most three whose own name has all the words asked for, or is all in them; the shortest first.
pub fn like(asked: &str, folders: Vec<String>) -> Vec<String> {
    let words = |t: &str| t.rsplit(['/', '\\']).next().unwrap_or("").to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).map(str::to_owned).collect::<Vec<_>>();
    let asked = words(asked.trim_end_matches(['/', '\\']));
    let within = |a: &[String], b: &[String]| !a.is_empty() && a.iter().all(|w| b.contains(w));
    let mut close: Vec<String> = folders.into_iter().filter(|f| { let own = words(f); within(&asked, &own) || within(&own, &asked) }).collect();
    close.sort_by_key(|f| (f.len(), f.clone()));
    close.truncate(3);
    close
}

/// A small model leaves out the workbook it has just named in the title ("Zq visitors gets a new row"), or gives half its
/// name, one there is none of: where the title
/// has the name of exactly one, it is that one. The card shows what it sees there before anything is watched.
pub fn with_workbook(args: &Value, books: &[String]) -> Value {
    let mut args = args.clone();
    if matches!(args["kind"].as_str(), Some("cell" | "row")) && !books.iter().any(|b| args["workbook"].as_str().is_some_and(|w| w.trim().eq_ignore_ascii_case(b))) {
        let plain = |t: &str| format!(" {} ", t.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" "));
        let title = plain(args["title"].as_str().unwrap_or(""));
        let named: Vec<&String> = books.iter().filter(|b| !plain(b).trim().is_empty() && title.contains(&plain(b))).collect();
        // "Zq budget" is in "Zq budget 2027" too: the longer name is the one meant.
        if let Some(longest) = named.iter().max_by_key(|b| b.len()).filter(|l| named.iter().all(|b| plain(l).contains(&plain(b)))) {
            args["workbook"] = json!(longest);
        }
    }
    args
}

/// Reads what a model (or the window) asks to watch. What is wrong is said so that it can be put right.
pub fn read(args: &Value, now: i64) -> Result<Watch, String> {
    let text = |k: &str, most: usize| -> Result<String, String> {
        let t = args[k].as_str().unwrap_or("").split_whitespace().collect::<Vec<_>>().join(" ");
        if t.chars().count() > most { Err(format!("{k} is too long: {most} letters at most")) } else { Ok(t) }
    };
    let need = |k: &str, why: &str| text(k, 300).and_then(|t| if t.is_empty() { Err(format!("{k} is missing: {why}")) } else { Ok(t) });
    let yes = |k: &str| args[k].as_bool().unwrap_or(false);
    let number = |k: &str| args[k].as_f64().or_else(|| args[k].as_str().and_then(look::number)).filter(|n| n.is_finite());
    let mark = || Mark { below: number("below"), above: number("above") };
    let marked = || { let m = mark(); if m.is_set() { Ok(m) } else { Err("say below or above, and the number".to_owned()) } };
    let title = need("title", "say what is waited for in a few words, such as The chair costs under $200")?;
    let kind = args["kind"].as_str().unwrap_or(if args["url"].is_string() { "page" } else { "" });
    let what = match kind {
        "mail" => {
            let (from, about, means) = (text("from", 200)?, text("about", 200)?, text("means", 200)?);
            if from.is_empty() && about.is_empty() && means.is_empty() {
                return Err("say who it is from, what it is about, or both".into());
            }
            What::Mail { from, about, means }
        }
        "no_reply" => {
            let by = need("by", "say until when an answer is waited for, as YYYY-MM-DDTHH:MM")?;
            let at = moment(&by).ok_or("by is a time here, as YYYY-MM-DDTHH:MM")?;
            if at <= now {
                return Err(format!("by is {by}, which is over"));
            }
            What::NoReply { from: need("from", "say whose answer is waited for")?, by: by[..16].to_owned() }
        }
        "file" => What::File { folder: need("folder", "say which folder, such as Downloads")?, name: text("name", 200)?, ends: text("ends", 20)?.trim_start_matches('.').to_lowercase(), means: text("means", 200)?, changes: yes("changes") },
        "page" => {
            let url = need("url", "give the page's address")?;
            let parsed = url::Url::parse(&url).map_err(|_| "url is not a web address")?;
            if !matches!(parsed.scheme(), "http" | "https") || parsed.host_str().is_none() {
                return Err("only http and https pages can be watched".into());
            }
            What::Page { url: parsed.into(), price: mark(), in_stock: yes("in_stock"), words: text("words", 200)?, gone: yes("gone") }
        }
        "cell" => What::Cell { workbook: need("workbook", "give the workbook's name")?, sheet: text("sheet", 100)?, cell: need("cell", "give the cell, such as B12")?.to_uppercase(), mark: marked()? },
        "row" => What::Row { workbook: need("workbook", "give the workbook's name")?, sheet: text("sheet", 100)? },
        "number" => What::Number { database: need("database", "give the database's name")?, sql: args["sql"].as_str().map(str::trim).filter(|s| !s.is_empty() && s.len() <= 2000).ok_or("sql is one SELECT that gives one number")?.to_owned(), mark: marked()? },
        "event" => What::Event { about: text("about", 200)?, before: if yes("after") { None } else { Some(number("minutes").map_or(10, |m| m.clamp(0.0, 10_080.0) as i64)) } },
        "bill" => What::Bill { payee: text("payee", 200)? },
        "balance" => What::Balance { account: text("account", 200)?, mark: marked()? },
        other => return Err(format!("kind \"{other}\" is not one that can be watched")),
    };
    let until_ms = match args["until"].as_str().map(str::trim).filter(|d| !d.is_empty()) {
        Some(day) => end_of(day.get(..10).unwrap_or(day)).ok_or("until is a day, YYYY-MM-DD")?,
        None => now + USUAL_DAYS * DAY_MS,
    };
    if until_ms <= now {
        return Err("until is a day that is over".into());
    }
    let until_ms = match &what { What::NoReply { by, .. } => moment(by).unwrap_or(until_ms) + DAY_MS, _ => until_ms };
    let then = args["then"].as_str().unwrap_or("").trim().to_owned();
    if then.chars().count() > 2000 {
        return Err("then is too long".into());
    }
    let steps = args["steps"].as_array().into_iter().flatten().filter_map(Value::as_str).map(|s| s.trim().chars().take(160).collect::<String>()).filter(|s| !s.is_empty()).take(6).collect();
    let bot = args["bot"].as_str().filter(|b| b.len() == 6 && b.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())).map(str::to_owned);
    Ok(Watch {
        id: new_id(), title: title.chars().take(120).collect(), name: text("name_of_it", 80)?, said: text("said", 120)?, what, each: yes("each_time"), until_ms, state: State::Offered, made_ms: now,
        looked_ms: 0, saw: String::new(), trouble: None, missed: 0, seen: Value::Null, then, steps, bot, conversation: String::new(), asked: Value::Null,
    })
}

pub struct Watches {
    file: PathBuf,
    kept: Mutex<Kept>,
}

/// What a look came to, for the bridge to tell or to start.
pub struct Happened {
    pub watch: Watch,
    pub hits: Vec<look::Hit>,
    /// It can't be seen any more: said once.
    pub blind: Option<Trouble>,
}

/// How many looks in a row may miss before that is said: about a day of a page every hour, as the network may be away.
const MAY_MISS: u32 = 24;

impl Watches {
    pub fn open(file: PathBuf) -> Watches {
        // One that a newer Mobius made and this one can't read is left out, not all of them.
        let raw: Value = mobius_save::read_json(&file).unwrap_or_default();
        fn each<T: serde::de::DeserializeOwned>(v: &Value) -> Vec<T> {
            v.as_array().into_iter().flatten().filter_map(|w| serde_json::from_value(w.clone()).ok()).collect()
        }
        Watches { kept: Mutex::new(Kept { watches: each(&raw["watches"]), told: each(&raw["told"]) }), file }
    }

    fn lock(&self) -> MutexGuard<'_, Kept> {
        self.kept.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn save(&self, kept: &mut Kept, now: i64) {
        kept.watches.retain(|w| !matches!(w.state, State::Offered | State::Told | State::Over | State::Declined) || now - w.looked_ms.max(w.made_ms) < KEPT_MS);
        let over = kept.told.len().saturating_sub(MOST_TOLD);
        kept.told.drain(..over);
        mobius_save::keep(&self.file, &json!(kept));
    }

    /// Everything for the window: the watches, and what was told and waits to be read.
    pub fn all(&self) -> Value {
        let kept = self.lock();
        let watches: Vec<Value> = kept.watches.iter().map(|w| {
            let mut v = json!(w);
            if let Some(o) = v.as_object_mut() { o.remove("seen"); }
            v["app"] = json!(w.what.app());
            v["already"] = json!(w.what.lasts() && w.seen["met"] == true);
            v
        }).collect();
        json!({ "watches": watches, "told": kept.told })
    }

    pub fn get(&self, id: &str) -> Option<Watch> {
        self.lock().watches.iter().find(|w| w.id == id).cloned()
    }

    /// Keeps one that Mobius offers. The same one offered again in a thread takes the place of the first.
    pub fn offer(&self, watch: Watch) {
        let mut kept = self.lock();
        kept.watches.retain(|w| !(w.state == State::Offered && w.conversation == watch.conversation && (w.asked == watch.asked || w.title == watch.title)));
        kept.watches.push(watch);
        self.save(&mut kept, now_ms());
    }

    /// The person's own change: `state` is `on`, `paused` or `declined`; `each` and `until` as on the card.
    pub fn set(&self, id: &str, change: &Value, now: i64) -> Result<Watch, String> {
        let mut kept = self.lock();
        let on = kept.watches.iter().filter(|w| matches!(w.state, State::On | State::Paused)).count();
        let w = kept.watches.iter_mut().find(|w| w.id == id).ok_or("Mobius is not watching for that any more.")?;
        if let Some(each) = change["each"].as_bool() {
            w.each = each;
        }
        if let Some(day) = change["until"].as_str() {
            w.until_ms = end_of(day).filter(|t| *t > now).ok_or("Choose a day that is still to come.")?;
        }
        match change["state"].as_str() {
            Some("on") => {
                if !matches!(w.state, State::On | State::Paused) && on >= MOST {
                    return Err(format!("Mobius can watch for {MOST} things. Stop one first."));
                }
                if w.until_ms <= now {
                    w.until_ms = now + USUAL_DAYS * DAY_MS;
                }
                // What came while it was paused is not news, but what became so then and still is, such as a price, is.
                if w.state == State::Paused && w.what.lasts() {
                    w.looked_ms = 0;
                } else if w.state != State::Offered {
                    w.seen = Value::Null;
                }
                w.state = State::On;
                w.missed = 0;
            }
            Some("paused") => w.state = State::Paused,
            Some("declined") => w.state = State::Declined,
            Some(_) => return Err("that is not something a watch can be".into()),
            None => {}
        }
        let out = w.clone();
        self.save(&mut kept, now);
        Ok(out)
    }

    pub fn remove(&self, id: &str) -> Option<Watch> {
        let mut kept = self.lock();
        let at = kept.watches.iter().position(|w| w.id == id)?;
        let gone = kept.watches.remove(at);
        kept.told.retain(|t| t.watch != id || !t.blind);
        self.save(&mut kept, now_ms());
        Some(gone)
    }

    /// An agent is gone, and with it what started it. Whether there was any.
    pub fn forget_bot(&self, bot: &str) -> bool {
        let mut kept = self.lock();
        let before = kept.watches.len();
        kept.watches.retain(|w| w.bot.as_deref() != Some(bot));
        let any = kept.watches.len() != before;
        if any {
            self.save(&mut kept, now_ms());
        }
        any
    }

    /// Undo of Stop: the watch as it was.
    pub fn put_back(&self, watch: &Value) -> bool {
        let Ok(w) = serde_json::from_value::<Watch>(watch.clone()) else { return false };
        let mut kept = self.lock();
        if kept.watches.iter().any(|x| x.id == w.id) || kept.watches.len() >= MOST * 2 {
            return false;
        }
        kept.watches.push(w);
        self.save(&mut kept, now_ms());
        true
    }

    /// Takes a told one away: it was opened, or put away.
    pub fn read_told(&self, id: &str) -> bool {
        let mut kept = self.lock();
        let before = kept.told.len();
        kept.told.retain(|t| t.id != id);
        let gone = kept.told.len() != before;
        if gone {
            self.save(&mut kept, now_ms());
        }
        gone
    }

    pub fn tell(&self, watch: &Watch, title: String, line: String, open: Value, blind: bool) -> Told {
        let told = Told { id: new_id(), watch: watch.id.clone(), at: now_ms(), app: watch.what.app().to_owned(), title, line, open, blind };
        let mut kept = self.lock();
        kept.told.push(told.clone());
        self.save(&mut kept, told.at);
        told
    }

    /// Ends what is past its day. Gives whether any was.
    pub fn end_due(&self, now: i64) -> bool {
        let mut kept = self.lock();
        let mut any = false;
        for w in kept.watches.iter_mut().filter(|w| matches!(w.state, State::On | State::Paused) && w.until_ms <= now) {
            w.state = State::Over;
            w.looked_ms = now;
            any = true;
        }
        if any {
            self.save(&mut kept, now);
        }
        any
    }

    /// Those to look at now: a page each hour (`pages_every`), the rest at every look.
    pub fn due(&self, now: i64, pages_every: i64) -> Vec<Watch> {
        self.lock().watches.iter().filter(|w| w.state == State::On && (!matches!(w.what, What::Page { .. }) || now - w.looked_ms >= pages_every)).cloned().collect()
    }

    /// Keeps what a look saw. None when the watch is gone, paused, or looked at anew since it was taken for this look.
    pub fn looked(&self, before: &Watch, got: Result<look::Look, Trouble>, now: i64) -> Option<Happened> {
        let mut kept = self.lock();
        let w = kept.watches.iter_mut().find(|w| w.id == before.id && w.state == before.state && w.seen == before.seen)?;
        w.looked_ms = now;
        let changed;
        let happened = match got {
            Ok(mut l) => {
                changed = w.saw != l.saw || w.seen != l.seen || w.trouble.is_some() || w.missed > 0;
                (w.saw, w.seen, w.trouble, w.missed) = (l.saw, l.seen, None, 0);
                if !w.each {
                    l.hits.truncate(1);
                }
                if w.state == State::On && l.over {
                    w.state = State::Over;
                } else if w.state == State::On && !w.each && !l.hits.is_empty() {
                    w.state = State::Told;
                }
                Happened { watch: w.clone(), hits: l.hits, blind: None }
            }
            Err(t) => {
                w.missed = w.missed.saturating_add(1);
                let say = w.trouble.is_none() && (!t.passing || w.missed >= MAY_MISS);
                changed = say;
                if say {
                    w.trouble = Some(t.clone());
                }
                Happened { watch: w.clone(), hits: Vec::new(), blind: say.then_some(t) }
            }
        };
        // A look that saw the same is only kept in memory: a page's hour counts from when Mobius opened, and nothing is
        // written to the disk every half minute for it.
        if changed || matches!(happened.watch.what, What::Page { .. }) {
            self.save(&mut kept, now);
        }
        Some(happened)
    }
}

pub const ADD: &str = "watch.add";
pub const PAGE: &str = "watch.page";
pub const LIST: &str = "watch.list";

pub fn is_watch_tool(name: &str) -> bool {
    matches!(name, ADD | PAGE | LIST)
}

pub fn tool_descriptions() -> Vec<Value> {
    let shared = |own: Value, needed: &[&str]| {
        let mut p = json!({
            "title": { "type": "string", "description": "What is waited for, as the person would say it, in a few words: The chair costs under $200." },
            "said": { "type": "string", "description": "What to say once it is so: Veltro's quote is in." },
            "each_time": { "type": "boolean", "description": "Tell them every time. Without it, once." },
            "until": { "type": "string", "description": "The last day to look, YYYY-MM-DD, when they say one." },
            "then": { "type": "string", "description": "Only when they ask for something to be done when it happens: what to do then, whole, as a request to you. Leave it out when they only want to know." },
            "steps": { "type": "array", "items": { "type": "string" }, "description": "With then: each thing you will do, in a few words, such as Add a row to P2 budget." } });
        if let (Some(p), Some(own)) = (p.as_object_mut(), own.as_object()) {
            p.extend(own.clone());
        }
        json!({ "type": "object", "properties": p, "required": needed })
    };
    let (below, above) = (json!({ "type": "number", "description": "Tell them when it is under this." }), json!({ "type": "number", "description": "Tell them when it is over this." }));
    let about_number = json!({ "type": "string", "description": "For a price or a number: what it is the number of, such as The chair." });
    vec![
        json!({ "name": ADD, "capability": "watch.add",
            "description": "For \"tell me when\" and \"let me know if\" about the person's own things: offers to watch for it. Kinds: mail (from, about, and means for what only reading it can tell, such as a price quote), no_reply (from, by), file (folder, name, ends, means, changes), cell or row in a workbook, number (one SELECT on a database), event (about, minutes before, or after for when it ends), bill (payee; the bill goes up), balance (account). For a web page use watch.page; for something at a set time use schedules.add. It looks once now and shows the person a card with what it sees; nothing is watched until they press Watch for it on the card.",
            "input_schema": shared(json!({
                "kind": { "type": "string", "enum": ["mail", "no_reply", "file", "cell", "row", "number", "event", "bill", "balance"] },
                "from": { "type": "string", "description": "A name or address." }, "about": { "type": "string", "description": "Words it has to have, few." }, "means": { "type": "string", "description": "What it has to be, for a model to judge: a price quote." },
                "by": { "type": "string", "description": "YYYY-MM-DDTHH:MM, local time." },
                "folder": { "type": "string", "description": "Downloads, Desktop, Documents, a place linked in Files, or a folder in Files." }, "name": { "type": "string", "description": "Words in the file's name, all of those the person gave: Veltro lease, not Veltro alone." }, "ends": { "type": "string", "description": "pdf" }, "changes": { "type": "boolean", "description": "When a file there changes, in place of when one arrives." },
                "workbook": { "type": "string", "description": "For a cell or a row, always: the workbook's name." }, "sheet": { "type": "string" }, "cell": { "type": "string", "description": "B12" }, "database": { "type": "string", "description": "For a number, always: the database's name, with sql." }, "sql": { "type": "string" },
                "minutes": { "type": "integer" }, "after": { "type": "boolean" }, "payee": { "type": "string" }, "account": { "type": "string" },
                "below": below, "above": above, "name_of_it": about_number }), &["kind", "title"]) }),
        json!({ "name": PAGE, "capability": "web.read", "resource_arg": "url",
            "description": "For \"tell me when\" about a web page: offers to look at it every hour. Give below or above for its price, in_stock for when it can be bought, words for when they are on the page (gone for when they no longer are), or none of these for any change. It looks once now and shows the person a card with what it sees; nothing is watched until they press Watch for it on the card.",
            "input_schema": shared(json!({
                "url": { "type": "string", "description": "The page's own address, http or https, from their tab or a search." },
                "below": below, "above": above, "in_stock": { "type": "boolean" }, "words": { "type": "string" }, "gone": { "type": "boolean" }, "name_of_it": about_number }), &["url", "title"]) }),
        json!({ "name": LIST, "capability": "watch.add",
            "description": "What Mobius is watching for, each with what it saw last.",
            "input_schema": { "type": "object", "properties": {} } }),
    ]
}

#[cfg(test)]
mod tests;
