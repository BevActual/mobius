//! Rules at work: testing one on the past, saying what fits it now, and following it day by day with practice money.
//!
//! What a rule may do is kept here, in Mobius's own folder, and not in the book: the book is a file others can change (the
//! assistant, another computer), so a rule changed there does nothing new until the person starts it again in Finance.
//! Orders go through `Broker`, which only knows Alpaca's practice service.
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use chrono::{NaiveDate, Utc};
use mobius_apps::secrets::Secrets;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::broker::{Broker, PRACTICE, number, plain};
use super::history::{FUND_NAME, last_day};
use super::plan::{Market, Match, Rule, Why, sells, test};

type Res<T> = Result<T, String>;
pub type Keys = Arc<dyn Secrets>;

/// Lines of a rule's record that are kept.
const RECORD: usize = 400;
/// Answers to the window's questions kept for when it asks again.
const ANSWERS: usize = 12;
/// How long to leave the market alone after it could not be read.
const REST: Duration = Duration::from_secs(600);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Does {
    Tell,
    Practice,
}

/// One rule the person started.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Run {
    /// The book it was started from, and the rule's id there.
    pub book: String,
    pub id: String,
    pub name: String,
    pub rule: Rule,
    pub does: Does,
    /// Dollars it may be down before it stops by itself.
    pub floor: f64,
    /// Part of every order's name, so an order is never placed twice.
    key: String,
    pub started: NaiveDate,
    /// The last trading day it was worked out for.
    #[serde(default)]
    pub looked: Option<NaiveDate>,
    /// The last day it was asked about, trading day or not.
    #[serde(default)]
    asked: Option<NaiveDate>,
    /// Why it stopped; None while it runs.
    #[serde(default)]
    pub stopped: Option<String>,
    #[serde(default)]
    pub lots: Vec<Lot>,
    /// Dollars made or lost by what was sold.
    #[serde(default)]
    pub gained: f64,
    #[serde(default)]
    pub record: Vec<Entry>,
    /// Day, what its limit's worth of money came to, what the same in the fund did.
    #[serde(default)]
    pub line: Vec<(NaiveDate, f64, f64)>,
    #[serde(default)]
    fund_then: Option<f64>,
    /// What began to fit on the last trading day.
    #[serde(default)]
    pub found: Vec<Found>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Lot {
    pub symbol: String,
    pub name: String,
    pub shares: f64,
    /// Dollars, and a share's price then.
    pub paid: f64,
    pub price: f64,
    pub on: NaiveDate,
    /// What each share was worth when it was last looked at.
    pub now: f64,
    /// Splits are worked in up to this day.
    split: NaiveDate,
    /// The name of an order that waits, and Alpaca's own for it.
    buying: Option<(String, Option<String>)>,
    selling: Option<(String, Why)>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Entry {
    pub at: String,
    /// `bought`, `sold`, `skipped`, `fits`, `note`.
    pub what: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub symbol: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Dollars bought for, or made by a sale.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sum: Option<f64>,
    /// The number behind each part of the rule, for what was bought or fits.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub facts: Vec<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub why: Option<Why>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub words: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Found {
    pub symbol: String,
    pub name: String,
    pub price: Option<f64>,
    pub facts: Vec<f64>,
}

#[derive(Default, Serialize, Deserialize)]
struct Kept {
    #[serde(default)]
    runs: Vec<Run>,
    /// By rule id: every version of it that was tested, so a good result can be weighed by how many were tried.
    #[serde(default)]
    tested: HashMap<String, Vec<String>>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}
/// Held for each change of what is kept, never while asking anyone.
static KEEPING: Mutex<()> = Mutex::new(());
fn file(data_dir: &Path) -> PathBuf {
    data_dir.join("money-rules.json")
}
fn folder(data_dir: &Path) -> PathBuf {
    data_dir.join("money-prices")
}
fn change<T>(data_dir: &Path, with: impl FnOnce(&mut Kept) -> T) -> Res<T> {
    let _held = lock(&KEEPING);
    let mut kept: Kept = mobius_save::read_json(&file(data_dir)).unwrap_or_default();
    let out = with(&mut kept);
    mobius_save::json(&file(data_dir), &kept).map_err(|e| format!("The rules could not be kept on this computer: {e}"))?;
    Ok(out)
}
fn kept(data_dir: &Path) -> Kept {
    let _held = lock(&KEEPING);
    mobius_save::read_json(&file(data_dir)).unwrap_or_default()
}

// ---- Long questions: answered on a thread of their own, with how far along it is until then.

enum Asked {
    Working(f64, String),
    Done(NaiveDate, Value),
}
static ASKED: Mutex<Vec<(String, Asked)>> = Mutex::new(Vec::new());

/// The answer to a question, or how far along it is. The window asks again until it is there.
fn answer(question: String, work: impl FnOnce(&dyn Fn(f64, &str)) -> Res<Value> + Send + 'static) -> Value {
    let today = last_day(Utc::now());
    let mut all = lock(&ASKED);
    if let Some(i) = all.iter().position(|(q, _)| *q == question) {
        match &all[i].1 {
            Asked::Working(part, doing) => return json!({ "working": part, "doing": doing }),
            Asked::Done(day, said) if *day == today => {
                let said = said.clone();
                // A problem is said once; asking again tries again.
                if said["ok"] == false {
                    all.remove(i);
                }
                return said;
            }
            Asked::Done(..) => {
                all.remove(i);
            }
        }
    }
    while all.len() >= ANSWERS {
        let Some(old) = all.iter().position(|(_, a)| matches!(a, Asked::Done(..))) else { break };
        all.remove(old);
    }
    all.push((question.clone(), Asked::Working(0.0, String::new())));
    drop(all);
    let set = |question: &str, to: Asked| if let Some(one) = lock(&ASKED).iter_mut().find(|(q, _)| q == question) { one.1 = to };
    let mine = question.clone();
    let started = std::thread::Builder::new().name("money-rules".into()).spawn(move || {
        let heard = |part: f64, doing: &str| set(&mine, Asked::Working(part, doing.to_owned()));
        let said = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| work(&heard))).unwrap_or_else(|_| Err("Something went wrong working this out.".into()));
        set(&mine, Asked::Done(today, said.unwrap_or_else(|message| json!({ "ok": false, "message": message }))));
    });
    if started.is_err() {
        set(&question, Asked::Done(today, json!({ "ok": false, "message": "This computer is too busy to work this out now." })));
    }
    json!({ "working": 0.0, "doing": "" })
}

fn rule_of(v: Option<&Value>) -> Res<Rule> {
    let rule: Rule = serde_json::from_value(v.cloned().unwrap_or_default()).map_err(|_| "This rule can't be read. Change it, or write it again.".to_owned())?;
    rule.check()?;
    Ok(rule)
}
fn text_of(rule: &Rule) -> String {
    serde_json::to_string(rule).unwrap_or_default()
}
fn names(broker: &Broker) -> HashMap<String, (String, bool)> {
    broker.companies().unwrap_or_default().into_iter().map(|(s, n, parts)| (s, (n, parts))).collect()
}

/// Money's calls about rules; None when `method` is not one.
pub fn call(keys: &Keys, data_dir: &Path, method: &str, args: &[Value]) -> Option<Value> {
    let text = |i: usize| args.get(i).and_then(Value::as_str).unwrap_or_default();
    let (keys, dir) = (keys.clone(), data_dir.to_path_buf());
    let done = match method {
        "ruleMatches" => rule_of(args.first()).map(|rule| answer(format!("fits {}", text_of(&rule)), move |heard| {
            let broker = Broker::new(keys.as_ref(), &dir);
            let market = broker.market(&folder(&dir), &rule, false, heard)?;
            let t = market.days.len() - 1;
            let names = names(&broker);
            let list: Vec<Value> = market.matches(&rule, t).into_iter().map(|m| json!({ "name": names.get(&m.symbol).map_or(&m.symbol, |n| &n.0), "price": market.lines[&m.symbol].close(t), "symbol": m.symbol, "facts": m.facts, "fresh": m.fresh })).collect();
            Ok(json!({ "on": market.days[t], "looked": market.looks_at(&rule, t), "matches": list }))
        })),
        "ruleTest" => rule_of(args.get(1)).map(|rule| {
            let (id, words) = (text(0).to_owned(), text_of(&rule));
            answer(format!("test {id} {words}"), move |heard| {
                let broker = Broker::new(keys.as_ref(), &dir);
                let market = broker.market(&folder(&dir), &rule, true, heard)?;
                heard(1.0, "Following the rule through the years");
                let said = test(&market, &rule).ok_or("There are too few days of prices to test this.")?;
                let tried = change(&dir, |k| {
                    let all = k.tested.entry(id).or_default();
                    if !all.contains(&words) {
                        all.push(words);
                    }
                    all.len()
                })?;
                Ok(told(&said, tried))
            })
        }),
        "rulesRunning" => Ok(json!(kept(data_dir).runs.iter().filter(|r| text(0).is_empty() || r.book == text(0)).map(shown).collect::<Vec<_>>())),
        "runRule" => start(&keys, data_dir, args.first().unwrap_or(&Value::Null)),
        "stopRule" => stop(&keys, data_dir, |r| r.book == text(0) && r.id == text(1)),
        "stopRules" => stop(&keys, data_dir, |_| true),
        "removeRule" => stop(&keys, data_dir, |r| r.book == text(0) && r.id == text(1)).and_then(|_| change(data_dir, |k| k.runs.retain(|r| !(r.book == text(0) && r.id == text(1))))).map(|()| json!({ "ok": true })),
        _ => return None,
    };
    Some(done.unwrap_or_else(|message| json!({ "ok": false, "message": message })))
}

/// A test's answer for the window: a line of at most some hundred points.
fn told(said: &super::plan::Tested, tried: usize) -> Value {
    let step = (said.line.len() / 520).max(1);
    let line: Vec<_> = said.line.iter().enumerate().filter(|(i, _)| i % step == 0 || *i + 1 == said.line.len()).map(|(_, l)| l).collect();
    let mut out = serde_json::to_value(said).unwrap_or_default();
    out["line"] = json!(line);
    out["tried"] = tried.into();
    out["fund"] = FUND_NAME.into();
    out
}
fn shown(run: &Run) -> Value {
    json!({
        "book": run.book, "id": run.id, "name": run.name, "rule": run.rule, "does": run.does, "floor": run.floor, "started": run.started, "looked": run.looked, "stopped": run.stopped,
        "used": used(run), "made": made(run), "line": run.line, "record": run.record.iter().rev().collect::<Vec<_>>(), "found": run.found,
        "holds": run.lots.iter().map(|l| json!({ "symbol": l.symbol, "name": l.name, "shares": l.shares, "paid": l.paid, "worth": l.shares * l.now, "on": l.on, "waits": l.buying.is_some() })).collect::<Vec<_>>(),
    })
}
/// Dollars it has in shares, or promised to orders that wait.
fn used(run: &Run) -> f64 {
    run.lots.iter().map(|l| l.paid).sum()
}
/// Dollars made or lost so far.
fn made(run: &Run) -> f64 {
    run.gained + run.lots.iter().filter(|l| l.buying.is_none()).map(|l| l.shares * l.now - l.paid).sum::<f64>()
}

fn note(run: &mut Run, entry: Entry) {
    run.record.push(entry);
    let over = run.record.len().saturating_sub(RECORD);
    run.record.drain(..over);
}
fn entry(what: &str) -> Entry {
    Entry { at: Utc::now().to_rfc3339(), what: what.into(), symbol: None, name: None, sum: None, facts: Vec::new(), why: None, words: None }
}
fn said(words: impl Into<String>) -> Entry {
    Entry { words: Some(words.into()), ..entry("note") }
}
fn about(what: &str, lot: &Lot) -> Entry {
    Entry { symbol: Some(lot.symbol.clone()), name: Some(lot.name.clone()), ..entry(what) }
}

fn start(keys: &Keys, data_dir: &Path, asked: &Value) -> Res<Value> {
    let rule = rule_of(asked.get("rule"))?;
    let (Some(book), Some(id)) = (asked["book"].as_str(), asked["id"].as_str()) else { return Err("Which rule?".into()) };
    let does: Does = serde_json::from_value(asked["does"].clone()).map_err(|_| "Should it tell you, or place practice orders?".to_owned())?;
    let floor = asked["floor"].as_f64().filter(|f| f.is_finite() && *f > 0.0 && *f <= rule.limit).unwrap_or(rule.limit * 0.1);
    if Broker::new(keys.as_ref(), data_dir).call("broker", &[]).is_none_or(|b| b["connected"] != true) {
        return Err("Connect a practice account first.".into());
    }
    let words = text_of(&rule);
    let name: String = asked["name"].as_str().unwrap_or("Rule").chars().take(120).collect();
    change(data_dir, |kept| {
        if does == Does::Practice && !kept.tested.get(id).is_some_and(|all| all.contains(&words)) {
            return Err("Test the rule on past years first.".to_owned());
        }
        match kept.runs.iter_mut().find(|r| r.book == book && r.id == id) {
            Some(run) => {
                let changed = run.rule != rule;
                if run.stopped.is_some() || changed || run.does != does {
                    note(run, said(if run.stopped.is_some() { "Started again." } else if changed { "Goes on with the changed rule." } else if does == Does::Tell { "From now on it only tells you." } else { "From now on it places practice orders." }));
                }
                (run.name, run.rule, run.does, run.floor) = (name, rule, does, floor);
                // Asked about at once, but what it missed while it stood still is not made up for.
                (run.stopped, run.asked) = (None, None);
                Ok(shown(run))
            }
            None => {
                let mut run = Run { book: book.into(), id: id.into(), name, rule, does, floor, key: uuid::Uuid::new_v4().simple().to_string()[..12].to_owned(), started: Utc::now().date_naive(), looked: None, asked: None, stopped: None, lots: Vec::new(), gained: 0.0, record: Vec::new(), line: Vec::new(), fund_then: None, found: Vec::new() };
                note(&mut run, said("Started."));
                let out = shown(&run);
                kept.runs.push(run);
                Ok(out)
            }
        }
    })?
}

/// Stops rules at once: no more orders, and those that wait are taken back. What they bought stays where it is.
fn stop(keys: &Keys, data_dir: &Path, which: impl Fn(&Run) -> bool) -> Res<Value> {
    let waiting: Vec<String> = change(data_dir, |kept| kept.runs.iter_mut().filter(|r| which(r)).flat_map(|run| {
        if run.stopped.is_none() {
            run.stopped = Some("You stopped it.".into());
            note(run, said("Stopped by you."));
        }
        run.lots.iter().filter_map(|l| l.buying.as_ref()?.1.clone()).collect::<Vec<_>>()
    }).collect())?;
    let broker = Broker::new(keys.as_ref(), data_dir);
    let mut problem = None;
    for id in waiting {
        if let Err(message) = broker.send("DELETE", PRACTICE, &format!("/v2/orders/{id}"), None) {
            problem = Some(message);
        }
    }
    // An order that went through a moment before is only seen when it is next looked for, so this is said and not hidden.
    Ok(json!({ "ok": true, "problem": problem }))
}

/// Looks whether any rule has something to do, and does it; called every minute.
pub fn look(keys: &Keys, data_dir: &Path) -> Vec<Told> {
    static BUSY: AtomicBool = AtomicBool::new(false);
    static RESTS: Mutex<Option<Instant>> = Mutex::new(None);
    if lock(&RESTS).is_some_and(|t| t.elapsed() < REST) || BUSY.swap(true, Ordering::SeqCst) {
        return Vec::new();
    }
    let out = look_now(keys, data_dir);
    BUSY.store(false, Ordering::SeqCst);
    out.unwrap_or_else(|_| {
        *lock(&RESTS) = Some(Instant::now());
        Vec::new()
    })
}
/// How often to look: every minute, and in a test's own window every second.
pub fn every() -> Duration {
    if std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1") && std::env::var("MOBIUS_ALPACA_URL").is_ok() { Duration::from_secs(1) } else { Duration::from_secs(60) }
}
/// What a look came to for one rule: how many companies began to fit, and how many orders it placed.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Told {
    pub book: String,
    pub id: String,
    pub name: String,
    pub does: Does,
    pub fits: usize,
    pub orders: usize,
}

fn look_now(keys: &Keys, data_dir: &Path) -> Res<Vec<Told>> {
    let today = last_day(Utc::now());
    let runs = kept(data_dir).runs;
    let waits = |r: &Run| r.lots.iter().any(|l| l.buying.is_some() || l.selling.is_some());
    let due = |r: &Run| r.stopped.is_none() && r.asked != Some(today);
    if !runs.iter().any(|r| waits(r) || due(r)) {
        return Ok(Vec::new());
    }
    let broker = Broker::new(keys.as_ref(), data_dir);
    let names = names(&broker);
    let mut out = Vec::new();
    for run in runs {
        if !waits(&run) && !due(&run) {
            continue;
        }
        let before = serde_json::to_string(&run).unwrap_or_default();
        let mut one = Look { broker: &broker, data_dir, names: &names, run, fits: 0, orders: 0 };
        one.settle()?;
        if due(&one.run) {
            let market = broker.market(&folder(data_dir), &one.run.rule, false, &|_, _| {})?;
            one.day(&market, today)?;
        }
        if serde_json::to_string(&one.run).unwrap_or_default() != before && one.save()? {
            out.push(Told { book: one.run.book, id: one.run.id, name: one.run.name, does: one.run.does, fits: one.fits, orders: one.orders });
        }
    }
    Ok(out)
}

/// One look at one rule. It works on a copy; `save` puts it back unless the person changed or stopped it meanwhile, when
/// only what became of its orders is kept.
struct Look<'a> {
    broker: &'a Broker<'a>,
    data_dir: &'a Path,
    names: &'a HashMap<String, (String, bool)>,
    run: Run,
    fits: usize,
    orders: usize,
}
impl Look<'_> {
    fn save(&self) -> Res<bool> {
        let mine = &self.run;
        change(self.data_dir, |kept| {
            let Some(there) = kept.runs.iter_mut().find(|r| r.book == mine.book && r.id == mine.id && r.key == mine.key) else { return false };
            let theirs = there.clone();
            *there = mine.clone();
            (there.name, there.rule, there.does, there.floor) = (theirs.name, theirs.rule, theirs.does, theirs.floor);
            if theirs.stopped.is_some() && mine.stopped.is_none() {
                there.stopped = theirs.stopped;
                if let Some(last) = theirs.record.last() {
                    note(there, last.clone());
                }
            }
            true
        })
    }
    /// Whether the person stopped it since this look began.
    fn stopped(&self) -> bool {
        kept(self.data_dir).runs.iter().find(|r| r.key == self.run.key).is_none_or(|r| r.stopped.is_some())
    }

    /// What became of an order: how it stands, shares, and the price of each. None when Alpaca has no such order.
    fn order(&self, name: &str) -> Res<Option<(String, f64, f64)>> {
        match self.broker.get(PRACTICE, &format!("/v2/orders:by_client_order_id?client_order_id={name}")) {
            Ok(o) => Ok(Some((o["status"].as_str().unwrap_or_default().to_owned(), number(&o["filled_qty"]).unwrap_or(0.0), number(&o["filled_avg_price"]).unwrap_or(0.0)))),
            Err(problem) if problem.to_lowercase().contains("not found") => Ok(None),
            Err(problem) => Err(problem),
        }
    }
    fn settle(&mut self) -> Res<()> {
        let mut lots = std::mem::take(&mut self.run.lots);
        let mut kept = Vec::with_capacity(lots.len());
        for mut lot in lots.drain(..) {
            if let Some((name, _)) = &lot.buying {
                match self.order(name)? {
                    Some((how, shares, price)) if over(&how) && shares > 0.0 => {
                        (lot.shares, lot.price, lot.paid, lot.now, lot.buying) = (shares, price, shares * price, price, None);
                        let mut e = Entry { sum: Some(lot.paid), ..about("bought", &lot) };
                        e.facts = self.run.found.iter().find(|f| f.symbol == lot.symbol).map(|f| f.facts.clone()).unwrap_or_default();
                        note(&mut self.run, e);
                    }
                    Some((how, ..)) if !over(&how) => {}
                    _ => {
                        note(&mut self.run, Entry { words: Some("The order did not go through.".into()), ..about("skipped", &lot) });
                        continue;
                    }
                }
            } else if let Some((name, why)) = lot.selling.clone() {
                match self.order(&name)? {
                    Some((how, shares, price)) if over(&how) && shares > 0.0 => {
                        let part = (shares / lot.shares).min(1.0);
                        let gain = shares * price - lot.paid * part;
                        self.run.gained += gain;
                        note(&mut self.run, Entry { sum: Some(gain), why: Some(why), ..about("sold", &lot) });
                        if part > 0.999_999 {
                            continue;
                        }
                        (lot.shares, lot.paid, lot.selling) = (lot.shares - shares, lot.paid * (1.0 - part), None);
                    }
                    Some((how, ..)) if !over(&how) => {}
                    // Tried again on the next trading day.
                    _ => lot.selling = None,
                }
            }
            kept.push(lot);
        }
        self.run.lots = kept;
        Ok(())
    }

    /// A new day's closing prices: what is held is weighed, then sold or added to.
    fn day(&mut self, market: &Market, today: NaiveDate) -> Res<()> {
        let t = market.days.len() - 1;
        let on = market.days[t];
        self.run.asked = Some(today);
        if self.run.looked == Some(on) {
            return Ok(());
        }
        let missed = self.run.looked.map_or(0, |l| market.days.iter().filter(|d| **d > l && **d < on).count());
        if missed > 0 {
            note(&mut self.run, said(format!("Mobius was not open for {missed} trading {}, so what began to fit then was missed.", if missed == 1 { "day" } else { "days" })));
        }
        self.weigh(on)?;
        let fund = market.fund.close(t);
        let then = *self.run.fund_then.get_or_insert_with(|| fund.unwrap_or(1.0));
        let worth = self.run.rule.limit + made(&self.run);
        self.run.line.push((on, worth, self.run.rule.limit * fund.unwrap_or(then) / then));
        self.run.looked = Some(on);
        let down = self.run.rule.limit - worth;
        if self.run.does == Does::Practice && down >= self.run.floor {
            self.run.stopped = Some(format!("It was down ${down:.0}, more than you allow."));
            note(&mut self.run, said(format!("Stopped by itself: it was down ${down:.0}.")));
            return Ok(());
        }
        let fresh: Vec<Match> = market.matches(&self.run.rule, t).into_iter().filter(|m| m.fresh).collect();
        self.fits = fresh.len();
        self.run.found = fresh.iter().map(|m| Found { symbol: m.symbol.clone(), name: self.name(&m.symbol), price: market.lines[&m.symbol].close(t), facts: m.facts.clone() }).collect();
        if self.run.does == Does::Tell {
            for f in self.run.found.clone() {
                note(&mut self.run, Entry { symbol: Some(f.symbol), name: Some(f.name), facts: f.facts, ..entry("fits") });
            }
            return Ok(());
        }
        self.sell(on)?;
        self.buy(on)
    }
    fn name(&self, symbol: &str) -> String {
        self.names.get(symbol).map_or_else(|| symbol.to_owned(), |n| n.0.clone())
    }

    /// Splits since, and today's prices, for what is held.
    fn weigh(&mut self, on: NaiveDate) -> Res<()> {
        let mut symbols: Vec<String> = self.run.lots.iter().map(|l| l.symbol.clone()).collect();
        symbols.sort();
        symbols.dedup();
        let Some(first) = self.run.lots.iter().map(|l| l.split).min() else { return Ok(()) };
        let splits = self.broker.splits(&symbols, &first.to_string())?;
        let quotes = self.broker.quotes(&symbols)?;
        for lot in &mut self.run.lots {
            for s in splits.as_array().into_iter().flatten().filter(|s| s["symbol"] == lot.symbol.as_str()) {
                if let (Some(day), Some(times)) = (s["on"].as_str().and_then(|d| d.parse::<NaiveDate>().ok()), s["times"].as_f64())
                    && day > lot.split
                {
                    (lot.shares, lot.price) = (lot.shares * times, lot.price / times);
                }
            }
            lot.split = on.max(lot.split);
            if let Some(price) = quotes[&lot.symbol]["price"].as_f64() {
                lot.now = price;
            }
        }
        Ok(())
    }

    fn sell(&mut self, on: NaiveDate) -> Res<()> {
        for i in 0..self.run.lots.len() {
            let lot = &self.run.lots[i];
            if lot.buying.is_some() || lot.selling.is_some() {
                continue;
            }
            let Some(why) = sells(&self.run.rule.sell, lot.on, on, lot.now / lot.price - 1.0) else { continue };
            if self.stopped() {
                return Ok(());
            }
            let name = format!("r-{}-{}-{on}-s", self.run.key, lot.symbol.replace('.', "-"));
            let body = json!({ "symbol": lot.symbol, "side": "sell", "type": "market", "time_in_force": "day", "qty": plain(lot.shares), "client_order_id": name });
            self.run.lots[i].selling = Some((name, why));
            self.save()?;
            match self.broker.send("POST", PRACTICE, "/v2/orders", Some(&body)) {
                Ok(_) => self.orders += 1,
                Err(problem) => {
                    self.run.lots[i].selling = None;
                    let e = Entry { words: Some(format!("It could not be sold. {problem}")), ..about("skipped", &self.run.lots[i]) };
                    note(&mut self.run, e);
                }
            }
        }
        Ok(())
    }

    fn buy(&mut self, on: NaiveDate) -> Res<()> {
        let much = self.run.rule.buy;
        let monthly = self.run.rule.when == [super::plan::When::Monthly];
        for found in self.run.found.clone() {
            if !monthly && self.run.lots.iter().any(|l| l.symbol == found.symbol) {
                continue;
            }
            let price = found.price.unwrap_or(0.0);
            let mut lot = Lot { symbol: found.symbol.clone(), name: found.name.clone(), shares: 0.0, paid: much, price, on, now: price, split: on, buying: None, selling: None };
            if used(&self.run) + much > self.run.rule.limit + 0.005 {
                let words = Some(format!("It would have gone over your ${:.0} limit.", self.run.rule.limit));
                note(&mut self.run, Entry { facts: found.facts, words, ..about("skipped", &lot) });
                continue;
            }
            let name = format!("r-{}-{}-{on}-b", self.run.key, found.symbol.replace('.', "-"));
            let mut body = json!({ "symbol": found.symbol, "side": "buy", "type": "market", "time_in_force": "day", "client_order_id": name });
            if self.names.get(&found.symbol).is_some_and(|n| n.1) {
                body["notional"] = format!("{much:.2}").into();
            } else if price > 0.0 && (much / price).floor() >= 1.0 {
                body["qty"] = plain((much / price).floor()).into();
            } else {
                note(&mut self.run, Entry { words: Some(format!("It is only sold in whole shares, and one costs more than ${much:.0}.")), ..about("skipped", &lot) });
                continue;
            }
            if self.stopped() {
                return Ok(());
            }
            // Written down first: were Mobius to end here, the order would still be looked for.
            lot.buying = Some((name, None));
            self.run.lots.push(lot);
            self.save()?;
            let at = self.run.lots.len() - 1;
            match self.broker.send("POST", PRACTICE, "/v2/orders", Some(&body)) {
                Ok(order) => {
                    if let Some((_, id)) = &mut self.run.lots[at].buying {
                        *id = order["id"].as_str().map(str::to_owned);
                    }
                    self.orders += 1;
                    self.save()?;
                }
                Err(problem) => {
                    let lot = self.run.lots.remove(at);
                    note(&mut self.run, Entry { words: Some(problem), ..about("skipped", &lot) });
                }
            }
        }
        Ok(())
    }
}
/// Whether an order is done with, one way or another.
fn over(status: &str) -> bool {
    matches!(status, "filled" | "canceled" | "expired" | "rejected" | "done_for_day")
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::plan::{Of, Sell, When};
    use mobius_apps::secrets::MemorySecrets;

    fn rule() -> Rule {
        Rule { of: Of::These { symbols: vec!["HBR".into()] }, when: vec![When::Moved { by: -8.0, days: 5 }], buy: 200.0, sell: Sell { days: Some(30), ..Sell::default() }, limit: 1000.0 }
    }
    fn connected() -> Keys {
        let keys = MemorySecrets::new(true);
        keys.put("alpaca-practice", r#"{"id":"PKTEST1234","secret":"hidden"}"#);
        Arc::new(keys)
    }

    #[test]
    fn a_rule_places_nothing_until_it_was_tested_and_started() {
        let dir = tempfile::tempdir().unwrap();
        let ask = |rule: &Rule, does: &str| json!({ "book": "b.json", "id": "p1", "name": "Bad week", "rule": rule, "does": does });
        let none: Keys = Arc::new(MemorySecrets::new(true));
        assert_eq!(call(&none, dir.path(), "runRule", &[ask(&rule(), "tell")]).unwrap()["message"], "Connect a practice account first.");
        let keys = connected();
        assert_eq!(call(&keys, dir.path(), "runRule", &[ask(&rule(), "practice")]).unwrap()["message"], "Test the rule on past years first.");
        change(dir.path(), |k| k.tested.insert("p1".into(), vec![text_of(&rule())])).unwrap();
        let on = call(&keys, dir.path(), "runRule", &[ask(&rule(), "practice")]).unwrap();
        assert_eq!((&on["does"], &on["floor"], &on["stopped"]), (&json!("practice"), &json!(100.0), &Value::Null));
        // The same rule with a bigger limit is another rule: it has to be tested too, and the one that runs stays as it was.
        let bigger = Rule { limit: 50_000.0, ..rule() };
        assert_eq!(call(&keys, dir.path(), "runRule", &[ask(&bigger, "practice")]).unwrap()["ok"], false);
        assert_eq!(kept(dir.path()).runs[0].rule, rule());
        assert_eq!(call(&keys, dir.path(), "stopRules", &[]).unwrap()["ok"], true);
        let all = call(&keys, dir.path(), "rulesRunning", &[json!("b.json")]).unwrap();
        assert_eq!((&all[0]["stopped"], &all[0]["record"][0]["words"]), (&json!("You stopped it."), &json!("Stopped by you.")));
        assert_eq!(call(&keys, dir.path(), "rulesRunning", &[json!("other.json")]).unwrap(), json!([]));
        call(&keys, dir.path(), "removeRule", &[json!("b.json"), json!("p1")]);
        assert!(kept(dir.path()).runs.is_empty());
    }

    #[test]
    fn what_the_person_did_while_a_look_went_on_stands() {
        let dir = tempfile::tempdir().unwrap();
        let keys = connected();
        call(&keys, dir.path(), "runRule", &[json!({ "book": "b.json", "id": "p1", "name": "Bad week", "rule": rule(), "does": "tell" })]);
        let broker = Broker::new(keys.as_ref(), dir.path());
        let names = HashMap::new();
        let look = Look { broker: &broker, data_dir: dir.path(), names: &names, run: kept(dir.path()).runs.remove(0), fits: 0, orders: 0 };
        assert!(!look.stopped());
        call(&keys, dir.path(), "stopRule", &[json!("b.json"), json!("p1")]);
        assert!(look.stopped());
        assert!(look.save().unwrap());
        let after = kept(dir.path()).runs.remove(0);
        assert_eq!(after.stopped.as_deref(), Some("You stopped it."));
        assert_eq!(after.record.last().unwrap().words.as_deref(), Some("Stopped by you."));
        // One that was removed does not come back.
        call(&keys, dir.path(), "removeRule", &[json!("b.json"), json!("p1")]);
        assert!(!look.save().unwrap() && look.stopped() && kept(dir.path()).runs.is_empty());
    }

    #[test]
    fn a_rule_that_cannot_be_read_says_so() {
        let dir = tempfile::tempdir().unwrap();
        let bad = call(&connected(), dir.path(), "ruleTest", &[json!("p1"), json!({ "when": "often" })]).unwrap();
        assert_eq!(bad["message"], "This rule can't be read. Change it, or write it again.");
    }
}
