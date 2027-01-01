//! A buying rule the person wrote ("when a company falls 8% in a week, buy $200, sell after 30 days"): which companies
//! fit it on a day, and what it would have done with past prices beside simply holding a fund.
//!
//! Everything here is worked out from the day's closing price and acted on at the next day's opening one, so a rule never
//! knows what it could not have known. The same code says what fits now, tests the past and runs the rule on practice money.
use std::collections::{BTreeMap, HashMap, HashSet};

use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Serialize};

/// What each purchase and sale is taken to cost, as a part of it: the gap between buying and selling prices.
pub const COST: f64 = 0.001;
/// The last years of a test, looked at apart from the rest.
pub const APART_YEARS: i32 = 3;
/// Growth known for longer than this says nothing of now: a newer report is missing, or written another way.
const SALES_DAYS: i64 = 200;
/// Fewer sales than this say nothing about a rule.
pub const FEW: usize = 30;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Rule {
    pub of: Of,
    pub when: Vec<When>,
    /// Dollars each time.
    pub buy: f64,
    #[serde(default)]
    pub sell: Sell,
    /// Dollars it may have in shares at once.
    pub limit: f64,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Of {
    /// The US companies traded most, in dollars, over the quarter before.
    Traded { most: usize },
    These { symbols: Vec<String> },
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum When {
    /// Up or down by at least so much (percent, below zero for a fall) over so many trading days.
    Moved { by: f64, days: usize },
    /// Its closing price is the highest, or the lowest, of so many trading days.
    Edge { high: bool, days: usize },
    /// Above or below its average price over so many trading days.
    Average { above: bool, days: usize },
    /// Sales grew by more than so much (percent) on a year before, by the last report known.
    Sales { by: f64 },
    /// The first trading day of a month.
    Monthly,
}
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Sell {
    /// After so many days, weekends counted.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub days: Option<i64>,
    /// Once it fell so much (percent) from what was paid.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub down: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub up: Option<f64>,
}
/// Why something was sold.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Why {
    Days,
    Down,
    Up,
    /// The company left the market.
    Gone,
}

impl Rule {
    /// # Errors
    /// What about it can't be followed, in words.
    pub fn check(&self) -> Result<(), String> {
        let days = |d: usize| if (1..=260).contains(&d) { Ok(()) } else { Err("A rule can look back from 1 to 260 trading days.".to_owned()) };
        match &self.of {
            Of::Traded { most } if !(1..=super::history::MEMBERS).contains(most) => return Err(format!("A rule can look at up to {} companies.", super::history::MEMBERS)),
            Of::These { symbols } if symbols.is_empty() || symbols.len() > 100 => return Err("Choose from 1 to 100 companies.".into()),
            _ => {}
        }
        if self.when.is_empty() || self.when.len() > 6 {
            return Err("Say when it buys.".into());
        }
        for w in &self.when {
            match w {
                When::Moved { by, days: d } if by.is_finite() && *by != 0.0 && *by > -100.0 && *by <= 1000.0 => days(*d)?,
                When::Edge { days: d, .. } | When::Average { days: d, .. } => days(*d)?,
                When::Sales { by } if by.is_finite() => {}
                When::Monthly => {}
                _ => return Err("That is not a change a price can make.".into()),
            }
        }
        let money = |n: f64| n.is_finite() && (1.0..=1e7).contains(&n);
        if !money(self.buy) || !money(self.limit) || self.buy > self.limit {
            return Err("What it buys each time has to be at least $1 and fit in its limit.".into());
        }
        let part = |p: Option<f64>, most: f64| p.is_none_or(|p| p.is_finite() && p > 0.0 && p < most);
        if self.sell.days.is_some_and(|d| !(1..=3650).contains(&d)) || !part(self.sell.down, 100.0) || !part(self.sell.up, 10_000.0) {
            return Err("Say when it sells in days, or in percent.".into());
        }
        Ok(())
    }
    /// Bought again while it is still held only when it is a plain monthly purchase.
    fn repeats(&self) -> bool {
        self.when == [When::Monthly]
    }
    pub fn needs_sales(&self) -> bool {
        self.when.iter().any(|w| matches!(w, When::Sales { .. }))
    }
}

/// One company's prices, a place for each day of the market's calendar and NaN where it has none. As if every split and
/// dividend had always been, so a price against an earlier one is what the money did.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Line {
    pub open: Vec<f32>,
    pub close: Vec<f32>,
}
impl Line {
    fn at(prices: &[f32], t: usize) -> Option<f64> {
        prices.get(t).copied().filter(|p| p.is_finite() && *p > 0.0).map(f64::from)
    }
    pub fn close(&self, t: usize) -> Option<f64> {
        Self::at(&self.close, t)
    }
    fn open(&self, t: usize) -> Option<f64> {
        Self::at(&self.open, t)
    }
    /// The last closing price up to a day.
    fn known(&self, t: usize) -> Option<f64> {
        (0..=t).rev().find_map(|i| self.close(i))
    }
    /// Closing prices of the `n` days that end on `t`; None with one missing, since a gap would make a false change.
    fn back(&self, t: usize, n: usize) -> Option<&[f32]> {
        let part = self.close.get((t + 1).checked_sub(n)?..=t)?;
        part.iter().all(|p| p.is_finite() && *p > 0.0).then_some(part)
    }
    fn ends(&self) -> Option<usize> {
        self.close.iter().rposition(|p| p.is_finite())
    }
}

/// What is known of the market: its days, the fund, every company's prices, who was traded most when, and sales.
#[derive(Default)]
pub struct Market {
    pub days: Vec<NaiveDate>,
    pub fund: Line,
    pub lines: BTreeMap<String, Line>,
    /// From a day on, the companies traded most, the most first.
    pub members: Vec<(NaiveDate, Vec<String>)>,
    /// By company: the day a report was sure to be known, and how much (percent) sales grew on a year before.
    pub sales: HashMap<String, Vec<(NaiveDate, f64)>>,
}

impl Market {
    /// The companies a rule looks at on a day.
    fn looked_at<'a>(&'a self, rule: &'a Rule, t: usize) -> &'a [String] {
        match &rule.of {
            Of::These { symbols } => symbols,
            Of::Traded { most } => self.members.iter().rev().find(|(from, _)| *from <= self.days[t]).map_or(&[], |(_, all)| &all[..all.len().min(*most)]),
        }
    }

    /// What one part of a rule comes to for a company on a day: whether it fits, and the number behind it.
    fn part(&self, w: &When, symbol: &str, line: &Line, t: usize) -> Option<(bool, f64)> {
        match w {
            When::Moved { by, days } => {
                let part = line.back(t, days + 1)?;
                let moved = (f64::from(*part.last()?) / f64::from(*part.first()?) - 1.0) * 100.0;
                Some((if *by < 0.0 { moved <= *by } else { moved >= *by }, moved))
            }
            When::Edge { high, days } => {
                let part = line.back(t, *days)?;
                let now = *part.last()?;
                Some((part.iter().all(|p| if *high { *p <= now } else { *p >= now }), f64::from(now)))
            }
            When::Average { above, days } => {
                let part = line.back(t, *days)?;
                #[allow(clippy::cast_precision_loss)]
                let mean = part.iter().map(|p| f64::from(*p)).sum::<f64>() / part.len() as f64;
                let now = f64::from(*part.last()?);
                Some((if *above { now > mean } else { now < mean }, (now / mean - 1.0) * 100.0))
            }
            When::Sales { by } => {
                let (_, grew) = self.sales.get(symbol)?.iter().rev().find(|(known, _)| *known <= self.days[t]).filter(|(known, _)| (self.days[t] - *known).num_days() <= SALES_DAYS)?;
                Some((*grew > *by, *grew))
            }
            When::Monthly => {
                line.close(t)?;
                Some((t == 0 || self.days[t].month() != self.days[t - 1].month(), 0.0))
            }
        }
    }

    /// The number behind each part of a rule, when every one of them fits.
    pub fn fits(&self, rule: &Rule, symbol: &str, t: usize) -> Option<Vec<f64>> {
        let line = self.lines.get(symbol)?;
        rule.when.iter().map(|w| self.part(w, symbol, line, t).filter(|(ok, _)| *ok).map(|(_, n)| n)).collect()
    }
    /// The companies that fit on a day, the most traded first, and whether each only began to: a rule buys once each time
    /// a company starts to fit, not every day it goes on fitting.
    pub fn matches(&self, rule: &Rule, t: usize) -> Vec<Match> {
        self.looked_at(rule, t).iter().filter_map(|s| {
            let facts = self.fits(rule, s, t)?;
            Some(Match { symbol: s.clone(), facts, fresh: t > 0 && self.fits(rule, s, t - 1).is_none() })
        }).collect()
    }
    pub fn looks_at(&self, rule: &Rule, t: usize) -> usize {
        self.looked_at(rule, t).iter().filter(|s| self.lines.get(*s).is_some_and(|l| l.close(t).is_some())).count()
    }
}
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Match {
    pub symbol: String,
    pub facts: Vec<f64>,
    pub fresh: bool,
}

/// Whether to sell something bought on a day, by what it is worth now against what was paid.
pub fn sells(sell: &Sell, bought: NaiveDate, now: NaiveDate, change: f64) -> Option<Why> {
    if sell.down.is_some_and(|d| change <= -d / 100.0) {
        Some(Why::Down)
    } else if sell.up.is_some_and(|u| change >= u / 100.0) {
        Some(Why::Up)
    } else if sell.days.is_some_and(|d| (now - bought).num_days() >= d) {
        Some(Why::Days)
    } else {
        None
    }
}

/// What a stretch of a test came to, for the rule and for the fund: a gain as a part, and how many sales the rule made in it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Stretch {
    pub from: NaiveDate,
    pub rule: f64,
    pub fund: f64,
    pub sales: usize,
}
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Tested {
    /// Day, what the rule's money was worth, what the same money in the fund was: both begin at the rule's limit.
    pub line: Vec<(NaiveDate, f64, f64)>,
    pub first: Stretch,
    /// The last years, kept apart.
    pub last: Stretch,
    /// The deepest fall from a high, as parts below zero.
    pub worst: (f64, f64),
    pub buys: usize,
    pub sales: usize,
    /// How many sales made money, and how few of the best ones made half of all that was gained.
    pub won: usize,
    pub half: usize,
    pub costs: f64,
    /// Companies looked at in all, and how many of them are no longer traded.
    pub looked: usize,
    pub gone: usize,
}

struct Lot {
    symbol: String,
    shares: f64,
    paid: f64,
    price: f64,
    on: usize,
}

/// Follows a rule through the past, day by day. What it buys grows and shrinks with its money, as the fund does: `buy` is
/// its share of `limit`. None when there are not enough days.
pub fn test(market: &Market, rule: &Rule) -> Option<Tested> {
    let days = &market.days;
    let start = (0..days.len()).find(|t| market.fund.close(*t).is_some() && !market.looked_at(rule, *t).is_empty())?;
    let end = days.len().checked_sub(1).filter(|end| *end >= start + 60)?;
    let split = days.iter().position(|d| *d >= years_before(days[end], APART_YEARS)).filter(|s| *s > start + 40);
    let share = rule.buy / rule.limit;
    let mut cash = rule.limit;
    let mut lots: Vec<Lot> = Vec::new();
    let (mut to_buy, mut to_sell): (Vec<String>, Vec<usize>) = (Vec::new(), Vec::new());
    let mut worth = rule.limit;
    let (mut line, mut gains, mut buys, mut costs) = (Vec::with_capacity(end - start + 1), Vec::new(), 0_usize, 0.0);
    let fund_shares = rule.limit * (1.0 - COST) / market.fund.close(start)?;
    let mut sold_by_split = 0;
    for t in start..=end {
        // In the morning, what last evening's prices decided.
        let mut kept = Vec::with_capacity(lots.len());
        for (i, lot) in std::mem::take(&mut lots).into_iter().enumerate() {
            let prices = market.lines.get(&lot.symbol)?;
            // Gone from the market: whoever held it got its last price, or close to it.
            let gone = prices.ends().is_some_and(|last| last < t);
            let price = if gone { prices.known(t) } else if to_sell.contains(&i) { prices.open(t) } else { None };
            match price {
                Some(p) => {
                    let got = lot.shares * p;
                    cash += got * (1.0 - COST);
                    costs += got * COST;
                    gains.push(got * (1.0 - COST) - lot.paid);
                }
                None => kept.push(lot),
            }
        }
        lots = kept;
        for symbol in std::mem::take(&mut to_buy) {
            let much = share * worth;
            let Some(p) = market.lines.get(&symbol).and_then(|l| l.open(t)) else { continue };
            // A purchase that doesn't fit in what is left is not made, as with real money and a limit.
            if much > cash + 1e-6 {
                continue;
            }
            cash -= much;
            costs += much * COST;
            buys += 1;
            lots.push(Lot { symbol, shares: much * (1.0 - COST) / p, paid: much, price: p, on: t });
        }
        // In the evening: what it is all worth, and what to do tomorrow.
        worth = cash + lots.iter().filter_map(|l| Some(l.shares * market.lines.get(&l.symbol)?.known(t)?)).sum::<f64>();
        line.push((days[t], worth, fund_shares * market.fund.known(t)?));
        if split == Some(t) {
            sold_by_split = gains.len();
        }
        to_sell = lots.iter().enumerate().filter(|(_, l)| market.lines.get(&l.symbol).and_then(|p| p.close(t)).is_some_and(|now| sells(&rule.sell, days[l.on], days[t], now / l.price - 1.0).is_some())).map(|(i, _)| i).collect();
        let held: HashSet<&str> = lots.iter().map(|l| l.symbol.as_str()).collect();
        to_buy = market.matches(rule, t).into_iter().filter(|m| m.fresh && (rule.repeats() || !held.contains(m.symbol.as_str()))).map(|m| m.symbol).collect();
    }
    let stretch = |from: usize, to: usize, sales: usize| {
        let (a, b) = (line[from - start], line[to - start]);
        Stretch { from: days[from], rule: b.1 / a.1 - 1.0, fund: b.2 / a.2 - 1.0, sales }
    };
    let cut = split.unwrap_or(start);
    let worst = |pick: fn(&(NaiveDate, f64, f64)) -> f64| line.iter().map(pick).fold((0.0_f64, 0.0_f64), |(high, low), v| { let high = high.max(v); (high, low.min(v / high - 1.0)) }).1;
    let mut best: Vec<f64> = gains.iter().copied().filter(|g| *g > 0.0).collect();
    best.sort_by(|a, b| b.total_cmp(a));
    let (all, mut sum) = (best.iter().sum::<f64>(), 0.0);
    let half = best.iter().position(|g| { sum += g; sum >= all / 2.0 }).map_or(0, |i| i + 1);
    let looked: HashSet<&String> = match &rule.of {
        Of::These { symbols } => symbols.iter().filter(|s| market.lines.contains_key(*s)).collect(),
        Of::Traded { most } => market.members.iter().flat_map(|(_, all)| all.iter().take(*most)).filter(|s| market.lines.contains_key(*s)).collect(),
    };
    let gone = looked.iter().filter(|s| market.lines[**s].ends().is_some_and(|last| last + 5 < end)).count();
    Some(Tested {
        first: stretch(start, cut.max(start), sold_by_split), last: stretch(cut, end, gains.len() - sold_by_split),
        worst: (worst(|l| l.1), worst(|l| l.2)), buys, sales: gains.len(), won: best.len(), half, costs, looked: looked.len(), gone, line,
    })
}
fn years_before(d: NaiveDate, years: i32) -> NaiveDate {
    d.with_year(d.year() - years).unwrap_or(d)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(n: i64) -> NaiveDate {
        NaiveDate::from_ymd_opt(2020, 1, 1).unwrap() + chrono::Duration::days(n)
    }
    /// A market of every calendar day, with prices that open where the day before closed unless said.
    fn market(n: i64, lines: &[(&str, &dyn Fn(usize) -> f32)]) -> Market {
        let n = usize::try_from(n).unwrap();
        let line = |f: &dyn Fn(usize) -> f32| Line { open: (0..n).map(|t| f(t.saturating_sub(1))).collect(), close: (0..n).map(f).collect() };
        Market { days: (0..n).map(|i| day(i64::try_from(i).unwrap())).collect(), fund: line(&|_| 100.0), lines: lines.iter().map(|(s, f)| ((*s).to_owned(), line(f))).collect(), ..Market::default() }
    }
    fn these(symbols: &[&str], when: Vec<When>, sell: Sell) -> Rule {
        Rule { of: Of::These { symbols: symbols.iter().map(|s| (*s).to_owned()).collect() }, when, buy: 1000.0, sell, limit: 1000.0 }
    }
    const FELL: When = When::Moved { by: -10.0, days: 5 };

    #[test]
    fn a_rule_buys_the_morning_after_and_sells_when_it_said() {
        // Falls to 80 on day 50, opens at 80 on day 51, and is 100 again from day 60.
        let m = market(100, &[("AAA", &|t| if (50..60).contains(&t) { 80.0 } else { 100.0 })]);
        let rule = these(&["AAA"], vec![FELL], Sell { up: Some(20.0), ..Sell::default() });
        assert_eq!(m.matches(&rule, 49), []);
        let hit = m.matches(&rule, 50);
        assert!(hit[0].fresh && (hit[0].facts[0] + 20.0).abs() < 1e-6);
        // It still fits the day after, but no longer begins to.
        assert!(!m.matches(&rule, 51)[0].fresh);
        let said = test(&m, &rule).unwrap();
        assert_eq!((said.buys, said.sales, said.won), (1, 1, 1));
        // 1000 at 80 is 12.5 shares, sold at 100, each way a tenth of a percent less.
        let last = said.line.last().unwrap();
        assert!((last.1 - 1250.0 * 0.999 * 0.999).abs() < 1e-6, "{last:?}");
        assert!((last.2 - 999.0).abs() < 1e-6);
        assert!((said.costs - (1.0 + 1250.0 * 0.999 * 0.001)).abs() < 1e-6);
    }

    #[test]
    fn nothing_is_known_before_its_day() {
        // The price jumps on day 70. What the rule did up to then is the same whatever comes after.
        let calm = market(100, &[("AAA", &|t| if t >= 50 { 80.0 } else { 100.0 })]);
        let wild = market(100, &[("AAA", &|t| if t >= 70 { 500.0 } else if t >= 50 { 80.0 } else { 100.0 })]);
        let rule = these(&["AAA"], vec![FELL], Sell { days: Some(30), ..Sell::default() });
        assert_eq!(test(&calm, &rule).unwrap().line[..70], test(&wild, &rule).unwrap().line[..70]);
        // A report counts from the day it was sure to be known.
        let mut m = market(100, &[("AAA", &|_| 100.0)]);
        m.sales.insert("AAA".into(), vec![(day(20), -5.0), (day(60), 12.0)]);
        let grows = these(&["AAA"], vec![When::Sales { by: 0.0 }], Sell::default());
        assert!(m.fits(&grows, "AAA", 10).is_none() && m.fits(&grows, "AAA", 59).is_none());
        assert_eq!(m.fits(&grows, "AAA", 60), Some(vec![12.0]));
        // And no longer once newer ones should have come.
        let mut old = market(300, &[("AAA", &|_| 100.0)]);
        old.sales.insert("AAA".into(), vec![(day(20), 12.0)]);
        assert!(old.fits(&grows, "AAA", 100).is_some() && old.fits(&grows, "AAA", 299).is_none());
    }

    #[test]
    fn a_company_that_left_the_market_is_sold_at_its_last_price() {
        let mut m = market(100, &[("AAA", &|t| if t >= 60 { f32::NAN } else if t >= 50 { 50.0 } else { 100.0 })]);
        m.members = vec![(day(0), vec!["AAA".into()])];
        let rule = Rule { of: Of::Traded { most: 1 }, ..these(&["AAA"], vec![FELL], Sell::default()) };
        let said = test(&m, &rule).unwrap();
        assert_eq!((said.sales, said.looked, said.gone), (1, 1, 1));
        assert!((said.line.last().unwrap().1 - 1000.0 * 0.999 * 0.999).abs() < 1e-6);
    }

    #[test]
    fn who_was_traded_most_is_who_was_then() {
        let mut m = market(100, &[("OLD", &|t| if t == 80 { 50.0 } else { 100.0 }), ("NEW", &|t| if t == 40 { 50.0 } else { 100.0 })]);
        m.members = vec![(day(0), vec!["OLD".into()]), (day(60), vec!["NEW".into()])];
        let rule = Rule { of: Of::Traded { most: 1 }, ..these(&["x"], vec![FELL], Sell { days: Some(3), ..Sell::default() }) };
        // Each one fell while the other was looked at.
        assert_eq!(test(&m, &rule).unwrap().buys, 0);
    }

    #[test]
    fn it_never_spends_more_than_there_is_and_the_last_years_stand_apart() {
        let n = 365 * 5;
        let dips = |k: usize| move |t: usize| if t % 50 == k { 80.0 } else { 100.0 };
        let (a, b, c) = (dips(10), dips(10), dips(10));
        let m = market(n, &[("AAA", &a), ("BBB", &b), ("CCC", &c)]);
        let rule = Rule { buy: 400.0, ..these(&["AAA", "BBB", "CCC"], vec![FELL], Sell { days: Some(5), ..Sell::default() }) };
        let said = test(&m, &rule).unwrap();
        // Two at a time fit in the limit.
        assert_eq!(said.buys, 2 * 37);
        assert_eq!(said.last.from, day(n - 1) - chrono::Duration::days(365 * 3 + 1));
        assert!(((1.0 + said.first.rule) * (1.0 + said.last.rule) - said.line.last().unwrap().1 / said.line[0].1).abs() < 1e-9);
        assert_eq!(said.first.sales + said.last.sales, said.sales);
        assert!(said.worst.0 < 0.0 && said.half > 0 && said.half <= said.won);
    }

    #[test]
    fn a_monthly_purchase_goes_on_while_it_is_held() {
        let m = market(200, &[("FND", &|_| 50.0)]);
        let rule = Rule { buy: 200.0, ..these(&["FND"], vec![When::Monthly], Sell::default()) };
        let said = test(&m, &rule).unwrap();
        // February to June fills the limit; July has nothing left.
        assert_eq!((said.buys, said.sales), (5, 0));
    }

    #[test]
    fn highs_and_averages_are_of_their_days() {
        #[allow(clippy::cast_precision_loss)]
        let m = market(100, &[("UPP", &|t| 100.0 + t as f32), ("GAP", &|t| if t == 95 { f32::NAN } else { 100.0 })]);
        let ask = |w: When, s: &str, t: usize| m.fits(&these(&[s], vec![w], Sell::default()), s, t).is_some();
        assert!(ask(When::Edge { high: true, days: 50 }, "UPP", 80) && !ask(When::Edge { high: false, days: 50 }, "UPP", 80));
        assert!(ask(When::Average { above: true, days: 50 }, "UPP", 80) && !ask(When::Average { above: false, days: 50 }, "UPP", 80));
        // Too few days, or one missing, is no answer.
        assert!(!ask(When::Edge { high: true, days: 50 }, "UPP", 30));
        assert!(!ask(When::Edge { high: true, days: 10 }, "GAP", 99));
    }

    #[test]
    fn a_rule_that_cannot_be_followed_is_refused() {
        let good = these(&["AAA"], vec![FELL], Sell { days: Some(30), down: Some(10.0), up: None });
        assert!(good.check().is_ok());
        for bad in [
            Rule { when: vec![], ..good.clone() },
            Rule { buy: 2000.0, ..good.clone() },
            Rule { limit: f64::NAN, ..good.clone() },
            Rule { of: Of::These { symbols: vec![] }, ..good.clone() },
            Rule { of: Of::Traded { most: 5000 }, ..good.clone() },
            Rule { when: vec![When::Moved { by: 0.0, days: 5 }], ..good.clone() },
            Rule { when: vec![When::Moved { by: -8.0, days: 900 }], ..good.clone() },
            Rule { sell: Sell { down: Some(-10.0), ..Sell::default() }, ..good.clone() },
        ] {
            assert!(bad.check().is_err(), "{bad:?}");
        }
        let text = r#"{"of":{"kind":"traded","most":500},"when":[{"kind":"moved","by":-8,"days":5},{"kind":"sales","by":0},{"kind":"monthly"}],"buy":200,"sell":{"days":30,"down":10},"limit":1000}"#;
        let read: Rule = serde_json::from_str(text).unwrap();
        assert!(read.check().is_ok() && read.needs_sales());
    }
}
