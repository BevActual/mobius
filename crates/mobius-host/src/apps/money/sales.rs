//! How a company's sales grew, from the reports every US company files with the SEC, which gives them to anyone for free.
//!
//! One answer there holds one number of one quarter (or year) for every company. It does not say on which day a report
//! came out, so a number counts as known only 90 days after its quarter ended: the slowest a yearly report may be. That
//! way a test on the past never uses a report before it was there.
use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use std::sync::OnceLock;
use std::time::Duration;

use chrono::{Datelike, NaiveDate, Utc};
use serde_json::Value;

type Res<T> = Result<T, String>;
/// By company: the day a report was sure to be known, and how much (percent) sales grew on the same quarter or year before.
pub type Sales = HashMap<String, Vec<(NaiveDate, f64)>>;

const FACTS: &str = "https://data.sec.gov";
const LETTERS: &str = "https://www.sec.gov";
/// The SEC answers only programs that say whose they are and where to write: the name and the address on Mobius's own
/// website, never anything of the person.
const CONTACT: &str = "Mobius hello@mobiusworkspace.com";
const FROM: i32 = 2015;
/// Companies call their sales by one of these; what they write under more than one is the largest, the whole.
const NAMES: [&str; 4] = ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "SalesRevenueNet", "RevenuesNetOfInterestExpense"];
const KNOWN_DAYS: i64 = 90;
const WEEK: u64 = 7;
const MOST: u64 = 32 << 20;
/// The SEC asks for no more than ten questions a second.
const APART: Duration = Duration::from_millis(180);

fn agent() -> &'static ureq::Agent {
    static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
    AGENT.get_or_init(|| ureq::Agent::config_builder().http_status_as_error(false).max_redirects(0).timeout_connect(Some(Duration::from_secs(8))).timeout_global(Some(Duration::from_secs(40))).user_agent(CONTACT).build().into())
}
fn stand_in() -> Option<String> {
    std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1").then(|| std::env::var("MOBIUS_SEC_URL").ok()).flatten()
}
fn get(service: &str, path: &str) -> Res<Option<Value>> {
    let own = stand_in();
    if own.is_none() {
        std::thread::sleep(APART);
    }
    let mut answer = agent().get(format!("{}{path}", own.as_deref().unwrap_or(service))).header("Accept", "application/json").call().map_err(|_| "The SEC, which has every company's reports, did not answer. Try again in a minute.".to_owned())?;
    match answer.status().as_u16() {
        200 => {}
        404 => return Ok(None),
        s => return Err(format!("The SEC, which has every company's reports, could not answer ({s}).")),
    }
    let text = answer.body_mut().with_config().limit(MOST).read_to_string().map_err(|_| "The SEC's answer broke off. Try again.".to_owned())?;
    serde_json::from_str(&text).map(Some).map_err(|_| "The SEC's answer could not be read.".to_owned())
}

/// Every company's sales growth, kept on this computer and read again each week. `heard` is told how far along it is.
pub fn read(dir: &Path, heard: &dyn Fn(f64)) -> Res<Sales> {
    let file = dir.join("sales.json");
    let kept = || mobius_save::read_json::<Sales>(&file).filter(|s| !s.is_empty());
    let fresh = std::fs::metadata(&file).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age < Duration::from_secs(WEEK * 86_400));
    if fresh && let Some(sales) = kept() {
        return Ok(sales);
    }
    match ask(heard) {
        Ok(sales) => {
            mobius_save::keep(&file, &sales);
            Ok(sales)
        }
        // Last week's reports are better than none.
        Err(problem) => kept().ok_or(problem),
    }
}

fn ask(heard: &dyn Fn(f64)) -> Res<Sales> {
    let letters = get(LETTERS, "/files/company_tickers.json")?.ok_or("The SEC no longer has its list of companies there.")?;
    // One company may have several kinds of shares, each with letters of its own.
    let mut of: HashMap<u64, Vec<String>> = HashMap::new();
    for one in letters.as_object().into_iter().flat_map(|o| o.values()) {
        if let (Some(id), Some(symbol)) = (one["cik_str"].as_u64(), one["ticker"].as_str()) {
            of.entry(id).or_default().push(symbol.replace('-', "."));
        }
    }
    let today = Utc::now().date_naive();
    let spans = spans(today);
    let mut found: HashMap<(u64, String), (NaiveDate, f64)> = HashMap::new();
    let all = spans.len() * NAMES.len();
    for (i, (span, name)) in spans.iter().flat_map(|s| NAMES.iter().map(move |n| (s, n))).enumerate() {
        #[allow(clippy::cast_precision_loss)]
        heard(i as f64 / all as f64);
        let Some(said) = get(FACTS, &format!("/api/xbrl/frames/us-gaap/{name}/USD/{span}.json"))? else { continue };
        for one in said["data"].as_array().into_iter().flatten() {
            let (Some(id), Some(end), Some(value)) = (one["cik"].as_u64(), one["end"].as_str().and_then(|d| d.parse::<NaiveDate>().ok()), one["val"].as_f64()) else { continue };
            if !of.contains_key(&id) {
                continue;
            }
            let was = found.entry((id, span.clone())).or_insert((end, value));
            if value > was.1 {
                *was = (end, value);
            }
        }
    }
    Ok(grown(&of, &found))
}

/// The quarters and years to ask about: "CY2024Q3", "CY2024".
fn spans(today: NaiveDate) -> Vec<String> {
    let mut out = Vec::new();
    for year in FROM..=today.year() {
        for quarter in 1..=4_u32 {
            if NaiveDate::from_ymd_opt(year, quarter * 3 - 2, 1).is_some_and(|d| d < today) {
                out.push(format!("CY{year}Q{quarter}"));
            }
        }
        // This year too: many a company's own year has ended before December.
        out.push(format!("CY{year}"));
    }
    out
}
/// The same quarter or year, one year before.
fn before(span: &str) -> Option<String> {
    let year: i32 = span.get(2..6)?.parse().ok()?;
    Some(format!("CY{}{}", year - 1, &span[6..]))
}

fn grown(of: &HashMap<u64, Vec<String>>, found: &HashMap<(u64, String), (NaiveDate, f64)>) -> Sales {
    // By the day known; a year that ends with its last quarter counts for both, and the quarter says more of now.
    let mut by: HashMap<u64, BTreeMap<(NaiveDate, usize), f64>> = HashMap::new();
    for ((id, span), (end, value)) in found {
        let Some((_, was)) = before(span).and_then(|b| found.get(&(*id, b))) else { continue };
        if *was <= 0.0 {
            continue;
        }
        by.entry(*id).or_default().insert((*end + chrono::Duration::days(KNOWN_DAYS), span.len()), ((value / was - 1.0) * 10_000.0).round() / 100.0);
    }
    let mut out = Sales::new();
    for (id, all) in by {
        let list: Vec<(NaiveDate, f64)> = all.into_iter().map(|((known, _), grew)| (known, grew)).collect();
        for symbol in of.get(&id).into_iter().flatten() {
            out.insert(symbol.clone(), list.clone());
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn growth_is_on_the_same_quarter_a_year_before_and_known_ninety_days_after() {
        let d = |s: &str| s.parse::<NaiveDate>().unwrap();
        let of = HashMap::from([(1, vec!["HBR".to_owned(), "HBR.B".to_owned()]), (2, vec!["NEW".to_owned()])]);
        let found = HashMap::from([
            ((1, "CY2023Q3".to_owned()), (d("2023-09-30"), 100.0)), ((1, "CY2024Q3".to_owned()), (d("2024-09-30"), 112.0)),
            ((1, "CY2022".to_owned()), (d("2022-12-31"), 400.0)), ((1, "CY2023".to_owned()), (d("2023-12-31"), 380.0)),
            ((2, "CY2024Q3".to_owned()), (d("2024-09-30"), 5.0)),
        ]);
        let sales = grown(&of, &found);
        assert_eq!(sales["HBR"], [(d("2024-03-30"), -5.0), (d("2024-12-29"), 12.0)]);
        assert_eq!(sales["HBR.B"], sales["HBR"]);
        assert!(!sales.contains_key("NEW"));
        let all = spans(d("2016-05-02"));
        assert_eq!(all, ["CY2015Q1", "CY2015Q2", "CY2015Q3", "CY2015Q4", "CY2015", "CY2016Q1", "CY2016Q2", "CY2016"]);
    }
}
