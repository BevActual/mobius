//! Past prices for rules: each day's first and last price of the companies a rule may look at, since 2016, read once from
//! Alpaca with the person's own practice key and kept on this computer. After that only the new days are asked for.
//!
//! Who is "traded most" is worked out for each quarter from that time's own trading, with companies that have left the
//! market since: a list of today's largest would only hold those that did well.
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use chrono::{Datelike, NaiveDate, SecondsFormat, Timelike, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::broker::{Broker, LATE_MINUTES, PRACTICE, PRICES, escaped, number, symbol_of, tidy};
use super::plan::{Line, Market, Of, Rule};
use super::sales;

type Res<T> = Result<T, String>;

/// The fund a rule is held against: Vanguard's fund of the whole US market.
pub const FUND: &str = "VTI";
pub const FUND_NAME: &str = "Vanguard Total Stock Market ETF";
const FROM: &str = "2016-01-04";
/// The most companies a rule can look at.
pub const MEMBERS: usize = 500;
/// Companies asked about at once.
const TOGETHER: usize = 200;
/// Free keys may ask 200 times a minute; the window needs some of that for the prices it shows.
const APART: Duration = Duration::from_millis(400);
const EXCHANGES: [&str; 5] = ["NYSE", "NASDAQ", "AMEX", "ARCA", "BATS"];
const TRIES: usize = 5;

/// How far along a long read is, and what it is doing.
pub type Heard<'a> = &'a dyn Fn(f64, &str);

/// One day of one company: opening and closing price.
type Day = (NaiveDate, f32, f32);

/// What is kept: a line of JSON, then each company's days one after another.
#[derive(Default, Serialize, Deserialize)]
struct Kept {
    /// Letters, and how many days follow for them.
    lines: Vec<(String, usize)>,
    members: Vec<(NaiveDate, Vec<String>)>,
    /// The last day every line was read up to.
    upto: Option<NaiveDate>,
}
#[derive(Default)]
struct Store {
    days: BTreeMap<String, Vec<Day>>,
    members: Vec<(NaiveDate, Vec<String>)>,
    upto: Option<NaiveDate>,
}
const DAY_BYTES: usize = 12;

impl Store {
    fn read(file: &Path) -> Store {
        Self::try_read(file).unwrap_or_default()
    }
    fn try_read(file: &Path) -> Option<Store> {
        let mut all = Vec::new();
        std::fs::File::open(file).ok()?.read_to_end(&mut all).ok()?;
        let head = all.iter().position(|b| *b == b'\n')?;
        let kept: Kept = serde_json::from_slice(&all[..head]).ok()?;
        let mut rest = &all[head + 1..];
        if rest.len() != kept.lines.iter().map(|(_, n)| n * DAY_BYTES).sum::<usize>() {
            return None;
        }
        let mut days = BTreeMap::new();
        for (symbol, n) in kept.lines {
            let (mine, after) = rest.split_at(n * DAY_BYTES);
            rest = after;
            let four = |b: &[u8], at: usize| -> Option<[u8; 4]> { b.get(at..at + 4)?.try_into().ok() };
            days.insert(symbol, mine.chunks_exact(DAY_BYTES).map(|b| Some((NaiveDate::from_num_days_from_ce_opt(i32::from_le_bytes(four(b, 0)?))?, f32::from_le_bytes(four(b, 4)?), f32::from_le_bytes(four(b, 8)?)))).collect::<Option<Vec<Day>>>()?);
        }
        Some(Store { days, members: kept.members, upto: kept.upto })
    }
    fn write(&self, file: &Path) -> Res<()> {
        let kept = Kept { lines: self.days.iter().map(|(s, d)| (s.clone(), d.len())).collect(), members: self.members.clone(), upto: self.upto };
        let head = serde_json::to_string(&kept).map_err(|e| e.to_string())?;
        mobius_save::with(file, |out| {
            writeln!(out, "{head}")?;
            for (day, open, close) in self.days.values().flatten() {
                out.write_all(&day.num_days_from_ce().to_le_bytes())?;
                out.write_all(&open.to_le_bytes())?;
                out.write_all(&close.to_le_bytes())?;
            }
            Ok(())
        }).map_err(|e| format!("Past prices could not be kept on this computer: {e}"))
    }
}

/// The last day whose closing prices free keys may read: today once New York has closed a while ago, else the day before.
pub fn last_day(now: chrono::DateTime<Utc>) -> NaiveDate {
    // Four hours behind in summer and five in winter: with five, the day ends no sooner than it does.
    let there = now - chrono::Duration::hours(5);
    let done = there.hour() * 60 + there.minute() >= 16 * 60 + 20;
    if done { there.date_naive() } else { there.date_naive() - chrono::Duration::days(1) }
}

/// Funds, notes and the like are not companies, and Alpaca's list doesn't say which they are but by name.
fn is_company(name: &str) -> bool {
    let low = format!(" {} ", name.to_lowercase().replace([',', '.', '(', ')'], " "));
    !["etf", "etn", "etfs", "fund", "funds", "index", "ishares", "proshares", "spdr", "direxion", "warrant", "warrants", "unit", "units", "right", "rights", "notes", "preferred", "leveraged", "ultrapro", "bitcoin trust", "gold trust", "silver trust", "acquisition"].iter().any(|w| low.contains(&format!(" {w} ")))
}

impl Broker<'_> {
    /// A question among many: spaced out, and asked again after a pause when Alpaca says it was too often.
    fn slowly(&self, service: &str, path: &str) -> Res<Value> {
        let testing = std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1");
        for again in 0..TRIES {
            if !testing {
                std::thread::sleep(APART);
            }
            match self.get(service, path) {
                Err(problem) if again + 1 < TRIES && !testing && (problem.contains("too often") || problem.contains("did not answer") || problem.contains("broke off")) => std::thread::sleep(Duration::from_secs(15)),
                said => return said,
            }
        }
        Err("Alpaca was asked too often. Try again in a minute.".into())
    }

    /// Bars of many companies. One Alpaca does not know spoils an answer for all, so a refused list is asked for in halves.
    fn bars_of(&self, symbols: &[String], ask: &str, take: &mut dyn FnMut(&str, &Value)) -> Res<()> {
        let mut next = String::new();
        loop {
            let said = match self.slowly(PRICES, &format!("/v2/stocks/bars?symbols={}&limit=10000&feed=sip{ask}{next}", escaped(&symbols.join(",")))) {
                Ok(said) => said,
                Err(problem) if problem.to_lowercase().contains("invalid symbol") => {
                    if symbols.len() < 2 {
                        return Ok(());
                    }
                    let (a, b) = symbols.split_at(symbols.len() / 2);
                    self.bars_of(a, ask, take)?;
                    return self.bars_of(b, ask, take);
                }
                Err(problem) => return Err(problem),
            };
            for (symbol, bars) in said["bars"].as_object().into_iter().flatten() {
                for bar in bars.as_array().into_iter().flatten() {
                    take(symbol, bar);
                }
            }
            match said["next_page_token"].as_str() {
                Some(token) => next = format!("&page_token={}", escaped(token)),
                None => return Ok(()),
            }
        }
    }

    /// Every company listed in the US now or since 2016, and its name.
    fn every_company(&self) -> Res<HashMap<String, String>> {
        let mut out = HashMap::new();
        for status in ["inactive", "active"] {
            let said = self.slowly(PRACTICE, &format!("/v2/assets?status={status}&asset_class=us_equity"))?;
            out.extend(said.as_array().into_iter().flatten().filter(|a| a["exchange"].as_str().is_none_or(|e| EXCHANGES.contains(&e))).filter_map(|a| {
                let name = a["name"].as_str().unwrap_or_default();
                Some((symbol_of(&a["symbol"]).filter(|s| s.len() <= 6)?, tidy(name))).filter(|_| is_company(name))
            }));
        }
        Ok(out)
    }

    /// The companies traded most in each quarter, from the quarter after it on.
    fn members(&self, today: NaiveDate, heard: Heard) -> Res<Vec<(NaiveDate, Vec<String>)>> {
        let mut all: Vec<String> = self.every_company()?.into_keys().collect();
        all.sort();
        let mut by: BTreeMap<NaiveDate, Vec<(f64, String)>> = BTreeMap::new();
        let parts = all.chunks(TOGETHER).count().max(1);
        for (i, part) in all.chunks(TOGETHER).enumerate() {
            #[allow(clippy::cast_precision_loss)]
            heard(i as f64 / parts as f64, "Finding which companies were traded most, quarter by quarter");
            self.bars_of(part, &format!("&timeframe=3Month&start={FROM}&end={}&adjustment=raw", ended(today)), &mut |symbol, bar| {
                let (Some(day), Some(shares), Some(price)) = (day_of(bar), number(&bar["v"]), number(&bar["vw"]).or_else(|| number(&bar["c"]))) else { return };
                by.entry(quarter_after(day)).or_default().push((shares * price, symbol.to_owned()));
            })?;
        }
        Ok(by.into_iter().filter(|(from, _)| *from <= today).map(|(from, mut list)| {
            list.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
            (from, list.into_iter().take(MEMBERS).map(|(_, s)| s).collect())
        }).collect())
    }

    /// Everything a rule needs to be worked out, up to the last closing prices. `past` when all days are wanted; without
    /// it, only who is traded most now matters.
    pub fn market(&self, dir: &Path, rule: &Rule, past: bool, heard: Heard) -> Res<Market> {
        static ONE_AT_A_TIME: std::sync::Mutex<()> = std::sync::Mutex::new(());
        let _held = ONE_AT_A_TIME.lock();
        let file: PathBuf = dir.join("prices.bin");
        let today = last_day(Utc::now());
        let mut store = Store::read(&file);
        let mut changed = false;
        let traded = matches!(rule.of, Of::Traded { .. });
        let stale = store.members.last().is_none_or(|(from, _)| *from < quarter_of(today));
        if traded && stale {
            store.members = self.members(today, &|part, doing| heard(part * 0.3, doing))?;
            changed = true;
        }
        let wanted: BTreeSet<String> = std::iter::once(FUND.to_owned()).chain(match &rule.of {
            Of::These { symbols } => symbols.clone(),
            Of::Traded { most } if past => store.members.iter().flat_map(|(_, all)| all.iter().take(*most).cloned()).collect(),
            Of::Traded { most } => store.members.last().map(|(_, all)| all.iter().take(*most).cloned().collect()).unwrap_or_default(),
        }).collect();
        // Those not read before from the start; the rest from the last day they were read up to.
        let new: Vec<String> = wanted.iter().filter(|s| !store.days.contains_key(*s)).cloned().collect();
        if !new.is_empty() {
            let parts = new.chunks(20).count();
            for (i, part) in new.chunks(20).enumerate() {
                #[allow(clippy::cast_precision_loss)]
                heard(0.3 + 0.5 * i as f64 / parts as f64, "Reading past prices, once");
                for s in part {
                    store.days.insert(s.clone(), Vec::new());
                }
                let days = &mut store.days;
                self.bars_of(part, &format!("&timeframe=1Day&start={FROM}&end={}&adjustment=all", ended(today)), &mut |s, bar| if let (Some(list), Some(d)) = (days.get_mut(s), bar_of(bar)) { list.push(d) })?;
            }
            changed = true;
        }
        if store.upto.is_none_or(|upto| upto < today) {
            let old: Vec<String> = store.days.keys().filter(|s| !new.contains(s)).cloned().collect();
            let from = store.upto.unwrap_or(today) - chrono::Duration::days(5);
            let mut fresh: HashMap<String, Vec<Day>> = HashMap::new();
            for part in old.chunks(TOGETHER) {
                heard(0.8, "Reading the newest prices");
                self.bars_of(part, &format!("&timeframe=1Day&start={from}&end={}&adjustment=all", ended(today)), &mut |s, bar| if let Some(d) = bar_of(bar) { fresh.entry(s.to_owned()).or_default().push(d) })?;
            }
            for (symbol, days) in fresh {
                if let Some(list) = store.days.get_mut(&symbol) {
                    join(list, days);
                }
            }
            store.upto = Some(today);
            changed = true;
        }
        if changed {
            store.write(&file)?;
        }
        let sales = if rule.needs_sales() { sales::read(dir, &|part| heard(0.8 + part * 0.2, "Reading how companies' sales grew"))? } else { sales::Sales::new() };
        market_of(&store, &wanted, sales).ok_or_else(|| "There are no past prices to look at.".to_owned())
    }
}

fn day_of(bar: &Value) -> Option<NaiveDate> {
    bar["t"].as_str()?.get(..10)?.parse().ok()
}
fn bar_of(bar: &Value) -> Option<Day> {
    #[allow(clippy::cast_possible_truncation)]
    let price = |k: &str| number(&bar[k]).filter(|p| *p > 0.0).map(|p| p as f32);
    Some((day_of(bar)?, price("o")?, price("c")?))
}
/// Up to the end of a day, or as late as a free key may ask.
fn ended(day: NaiveDate) -> String {
    let late = Utc::now() - chrono::Duration::minutes(LATE_MINUTES);
    let end = day.and_hms_opt(23, 59, 0).map_or(late, |d| d.and_utc()).min(late);
    escaped(&end.to_rfc3339_opts(SecondsFormat::Secs, true))
}
fn quarter_of(d: NaiveDate) -> NaiveDate {
    NaiveDate::from_ymd_opt(d.year(), (d.month0() / 3) * 3 + 1, 1).unwrap_or(d)
}
fn quarter_after(d: NaiveDate) -> NaiveDate {
    quarter_of(quarter_of(d) + chrono::Duration::days(100))
}

/// New days after old ones. A split or dividend since changes how all earlier prices are said, by one factor: the last
/// day both have tells it.
fn join(list: &mut Vec<Day>, new: Vec<Day>) {
    let Some(&(last, _, close)) = list.last() else {
        *list = new;
        return;
    };
    let Some(same) = new.iter().find(|d| d.0 == last) else {
        list.extend(new.into_iter().filter(|d| d.0 > last));
        return;
    };
    let times = same.2 / close;
    if (times - 1.0).abs() > 1e-6 {
        for d in list.iter_mut() {
            d.1 *= times;
            d.2 *= times;
        }
    }
    list.extend(new.into_iter().filter(|d| d.0 > last));
}

/// The days the fund was traded are the market's days; every company's prices are laid on them.
fn market_of(store: &Store, wanted: &BTreeSet<String>, sales: sales::Sales) -> Option<Market> {
    let days: Vec<NaiveDate> = store.days.get(FUND)?.iter().map(|d| d.0).collect();
    if days.is_empty() {
        return None;
    }
    let lay = |list: &[Day]| {
        let mut line = Line { open: vec![f32::NAN; days.len()], close: vec![f32::NAN; days.len()] };
        for (day, open, close) in list {
            if let Ok(t) = days.binary_search(day) {
                line.open[t] = *open;
                line.close[t] = *close;
            }
        }
        line
    };
    let lines = wanted.iter().filter_map(|s| Some((s.clone(), store.days.get(s).filter(|l| !l.is_empty())?))).map(|(s, l)| (s, lay(l))).collect();
    Some(Market { fund: lay(&store.days[FUND]), lines, members: store.members.clone(), sales, days })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(s: &str) -> NaiveDate {
        s.parse().unwrap()
    }

    #[test]
    fn what_is_kept_is_read_back_and_a_broken_file_is_read_again() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("prices.bin");
        let store = Store { days: BTreeMap::from([("HBR".into(), vec![(d("2026-01-02"), 10.5, 11.25), (d("2026-01-05"), 11.0, 12.0)]), ("ZZZ".into(), vec![])]), members: vec![(d("2026-01-01"), vec!["HBR".into()])], upto: Some(d("2026-01-05")) };
        store.write(&file).unwrap();
        let back = Store::read(&file);
        assert_eq!((back.days, back.members, back.upto), (store.days, store.members, store.upto));
        let bytes = std::fs::read(&file).unwrap();
        std::fs::write(&file, &bytes[..bytes.len() - 5]).unwrap();
        assert!(Store::read(&file).days.is_empty());
    }

    #[test]
    fn a_split_since_changes_every_earlier_price() {
        let mut list = vec![(d("2026-01-02"), 100.0, 110.0), (d("2026-01-05"), 110.0, 120.0)];
        join(&mut list, vec![(d("2026-01-05"), 11.0, 12.0), (d("2026-01-06"), 12.0, 13.0)]);
        assert_eq!(list.len(), 3);
        assert!((list[0].1 - 10.0).abs() < 1e-4 && (list[0].2 - 11.0).abs() < 1e-4 && (list[2].2 - 13.0).abs() < 1e-6);
    }

    #[test]
    fn a_day_is_over_after_new_york_has_closed() {
        let at = |s: &str| last_day(s.parse().unwrap());
        assert_eq!(at("2026-01-06T20:00:00Z"), d("2026-01-05"));
        assert_eq!(at("2026-01-06T21:30:00Z"), d("2026-01-06"));
        assert_eq!(at("2026-01-07T03:00:00Z"), d("2026-01-06"));
    }

    #[test]
    fn a_quarter_decides_who_is_looked_at_in_the_next() {
        assert_eq!(quarter_after(d("2025-10-01")), d("2026-01-01"));
        assert_eq!(quarter_after(d("2026-02-14")), d("2026-04-01"));
        assert_eq!(quarter_of(d("2026-12-31")), d("2026-10-01"));
    }

    #[test]
    fn funds_are_not_companies() {
        for no in ["Vanguard Total Stock Market ETF", "iShares Silver Trust", "ProShares UltraPro QQQ", "SPDR S&P 500 ETF Trust", "Churchill Capital Corp Units", "Harbor Acquisition Corp."] {
            assert!(!is_company(no), "{no}");
        }
        for yes in ["Northern Trust Corporation", "Harbor Semiconductors, Inc. Common Stock", "Realty Income Corporation", "United Rentals, Inc."] {
            assert!(is_company(yes), "{yes}");
        }
    }
}
