//! Prices and pretend-money orders for Money's Investing, from Alpaca, with a key the person makes for a practice
//! account of their own (free, and no money in it). The key is kept in the computer's own key store and is never told
//! to the window or to Mobius.
//!
//! Only the practice service is known here (`paper-api.alpaca.markets`), so nothing in this file can place an order with
//! real money. Orders come from the window alone: there is no tool for the assistant.
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use chrono::{SecondsFormat, Utc};
use mobius_apps::secrets::Secrets;
use serde_json::{Map, Value, json};

type Res<T> = Result<T, String>;

const SECRET: &str = "alpaca-practice";
pub(super) const PRACTICE: &str = "https://paper-api.alpaca.markets";
pub(super) const PRICES: &str = "https://data.alpaca.markets";
const MOST: u64 = 24 << 20;
/// How many companies one call may ask about.
const SYMBOLS: usize = 100;
/// Alpaca gives at most 10,000 points an answer; more than this many answers is not worth waiting for.
const PAGES: usize = 16;
const FOUND: usize = 8;
/// How old the list of companies may be before it is asked for again.
const LIST_DAYS: u64 = 7;
/// Free keys may read every exchange's prices once they are this old, and only one exchange's (IEX) until then.
pub(super) const LATE_MINUTES: i64 = 16;

const REFUSED: &str = "Alpaca did not accept that key. Make one in its practice account (it says Paper), and copy both parts.";

pub struct Broker<'a> {
    secrets: &'a dyn Secrets,
    list: PathBuf,
}

struct Key {
    id: String,
    secret: String,
}

/// The services; a test puts its own in their place.
fn base(service: &str) -> String {
    match std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1").then(|| std::env::var("MOBIUS_ALPACA_URL").ok()).flatten() {
        Some(url) => url.trim_end_matches('/').to_owned(),
        None => service.to_owned(),
    }
}

fn agent() -> &'static ureq::Agent {
    static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
    // Never sent on to another address: the key goes with every request.
    AGENT.get_or_init(|| ureq::Agent::config_builder().http_status_as_error(false).max_redirects(0).timeout_connect(Some(Duration::from_secs(8))).timeout_global(Some(Duration::from_secs(25))).user_agent("Mobius").build().into())
}

pub(super) fn escaped(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect()
}

/// A company's letters as an exchange writes them ("BRK.B").
pub(super) fn symbol_of(v: &Value) -> Option<String> {
    let s = v.as_str()?.trim().to_ascii_uppercase();
    (!s.is_empty() && s.len() <= 12 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '.') && s.starts_with(|c: char| c.is_ascii_alphabetic())).then_some(s)
}
fn symbols_of(v: Option<&Value>) -> Res<Vec<String>> {
    let mut all: Vec<String> = v.and_then(Value::as_array).into_iter().flatten().filter_map(symbol_of).collect();
    all.sort();
    all.dedup();
    if all.is_empty() {
        return Err("which company?".into());
    }
    all.truncate(SYMBOLS);
    Ok(all)
}

/// Alpaca writes amounts as text in accounts and orders, and as numbers in prices.
pub(super) fn number(v: &Value) -> Option<f64> {
    v.as_f64().or_else(|| v.as_str()?.parse().ok()).filter(|n| n.is_finite())
}

/// "Harbor Semiconductors, Inc. Common Stock" said as people say it: "Harbor Semiconductors, Inc."
pub(super) fn tidy(name: &str) -> String {
    let mut s = name.trim();
    for end in [" Common Stock", " Common Shares", " Ordinary Shares", " Ordinary Share", " American Depositary Shares", " Capital Stock"] {
        if let Some(at) = s.find(end).filter(|at| *at > 0) {
            s = &s[..at];
        }
    }
    let s = s.trim_end_matches([',', ' ']);
    if s.is_empty() { name.trim().to_owned() } else { s.to_owned() }
}

/// The order Alpaca is sent for what the person pressed. Whole and part shares both go "at the market"; an order that
/// waits for a price is in whole shares, and every order is good for one day.
fn order_body(said: &Value) -> Res<Value> {
    let symbol = symbol_of(&said["symbol"]).ok_or("which company?")?;
    let side = said["side"].as_str().filter(|s| ["buy", "sell"].contains(s)).ok_or("buy or sell?")?;
    let id = said["id"].as_str().filter(|s| (8..=64).contains(&s.len()) && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')).ok_or("the order needs an id")?;
    let kind = said["kind"].as_str().unwrap_or("now");
    let mut body = Map::new();
    let mut put = |k: &str, v: String| body.insert(k.into(), v.into());
    put("symbol", symbol);
    put("side", side.into());
    put("time_in_force", "day".into());
    put("client_order_id", id.into());
    let shares = said["shares"].as_f64().filter(|n| n.is_finite() && *n > 0.0 && *n < 1e9);
    let dollars = said["dollars"].as_f64().filter(|n| n.is_finite() && *n >= 1.0 && *n < 1e9);
    match kind {
        "now" => {
            put("type", "market".into());
            match (shares, dollars) {
                (Some(n), None) => put("qty", plain(n)),
                (None, Some(d)) => put("notional", format!("{d:.2}")),
                _ => return Err("say how many shares, or how many dollars (at least $1)".into()),
            };
        }
        "limit" | "stop" => {
            let price = said["price"].as_f64().filter(|n| n.is_finite() && *n > 0.0 && *n < 1e7).ok_or("at what price?")?;
            let n = shares.filter(|n| n.fract() == 0.0).ok_or("an order that waits for a price is in whole shares")?;
            put("type", kind.into());
            put("qty", plain(n));
            // Prices under a dollar may have four decimals; the rest have two.
            put(if kind == "limit" { "limit_price" } else { "stop_price" }, if price < 1.0 { format!("{price:.4}") } else { format!("{price:.2}") });
        }
        _ => return Err("that is not a kind of order".into()),
    }
    Ok(Value::Object(body))
}
/// Up to nine decimals, as Alpaca keeps shares, rounded down so a sale never asks for more than there is.
pub(super) fn plain(n: f64) -> String {
    let s = format!("{n:.12}");
    let cut = &s[..s.len() - 3];
    cut.trim_end_matches('0').trim_end_matches('.').to_owned()
}

/// One order as the window shows it.
fn order_of(o: &Value) -> Value {
    json!({
        "id": o["id"], "symbol": o["symbol"], "side": o["side"], "status": o["status"],
        "kind": match o["type"].as_str() { Some("limit") => "limit", Some("stop" | "stop_limit") => "stop", _ => "now" },
        "shares": number(&o["qty"]), "dollars": number(&o["notional"]), "price": number(&o["limit_price"]).or_else(|| number(&o["stop_price"])),
        "filled": number(&o["filled_qty"]).unwrap_or(0.0), "filledAt": number(&o["filled_avg_price"]), "at": o["submitted_at"], "done": o["filled_at"],
    })
}
/// Whether an order still waits.
fn open(o: &Value) -> bool {
    !matches!(o["status"].as_str(), Some("filled" | "canceled" | "expired" | "rejected" | "replaced" | "done_for_day"))
}

impl<'a> Broker<'a> {
    pub fn new(secrets: &'a dyn Secrets, data_dir: &Path) -> Broker<'a> {
        Broker { secrets, list: data_dir.join("money-companies.json") }
    }

    fn key(&self) -> Option<Key> {
        let kept: Value = serde_json::from_str(&self.secrets.get(SECRET)?).ok()?;
        Some(Key { id: kept["id"].as_str()?.to_owned(), secret: kept["secret"].as_str()?.to_owned() })
    }

    fn ask(key: &Key, method: &str, service: &str, path: &str, body: Option<&Value>) -> Res<(u16, Value)> {
        let mut request = ureq::http::Request::builder().method(method).uri(format!("{}{path}", base(service))).header("APCA-API-KEY-ID", &key.id).header("APCA-API-SECRET-KEY", &key.secret).header("Accept", "application/json");
        if body.is_some() {
            request = request.header("Content-Type", "application/json");
        }
        let sent = body.map(Value::to_string).unwrap_or_default();
        let request = request.body(sent).map_err(|_| "that key has characters a key cannot have".to_owned())?;
        let mut answer = agent().run(request).map_err(|_| "Alpaca did not answer. Check the internet connection and try again.".to_owned())?;
        let status = answer.status().as_u16();
        let text = answer.body_mut().with_config().limit(MOST).read_to_string().map_err(|_| "Alpaca's answer broke off. Try again.".to_owned())?;
        Ok((status, serde_json::from_str(&text).unwrap_or(Value::Null)))
    }

    pub(super) fn get(&self, service: &str, path: &str) -> Res<Value> {
        self.send("GET", service, path, None)
    }
    pub(super) fn send(&self, method: &str, service: &str, path: &str, body: Option<&Value>) -> Res<Value> {
        let key = self.key().ok_or("Connect a practice account first.")?;
        let (status, said) = Self::ask(&key, method, service, path, body)?;
        match status {
            200..=299 => Ok(said),
            401 => Err("Alpaca no longer accepts this key. Connect again with a new one.".into()),
            429 => Err("Alpaca was asked too often. Prices come back in a minute.".into()),
            _ => Err(match said["message"].as_str() {
                Some(m) => format!("Alpaca said: {}", m.chars().take(200).collect::<String>()),
                None => format!("Alpaca could not answer ({status})."),
            }),
        }
    }

    /// Whether a practice account is connected, and the end of its key's name to know it by.
    fn state(&self) -> Value {
        match self.key() {
            Some(k) => json!({ "connected": true, "key": k.id.chars().skip(k.id.chars().count().saturating_sub(4)).collect::<String>() }),
            None => json!({ "connected": false }),
        }
    }

    fn connect(&self, id: &str, secret: &str) -> Res<Value> {
        let key = Key { id: id.trim().to_owned(), secret: secret.trim().to_owned() };
        if key.id.is_empty() || key.secret.is_empty() {
            return Err("Paste both parts of the key.".into());
        }
        let (status, said) = Self::ask(&key, "GET", PRACTICE, "/v2/account", None)?;
        match status {
            200 if number(&said["cash"]).is_some() => {}
            401 | 403 => return Err(REFUSED.into()),
            _ => return Err(format!("Alpaca could not answer ({status}). Try again in a minute.")),
        }
        if !self.secrets.put(SECRET, &json!({ "id": key.id, "secret": key.secret }).to_string()) {
            return Err("This computer's key store could not keep the key, so it was not connected.".into());
        }
        Ok(self.state())
    }

    /// The latest prices, by company: now, what it closed at the day before, and when.
    pub(super) fn quotes(&self, symbols: &[String]) -> Res<Value> {
        let said = self.get(PRICES, &format!("/v2/stocks/snapshots?symbols={}&feed=iex", escaped(&symbols.join(","))))?;
        // Newer answers may hold the companies under `snapshots`.
        let by = said["snapshots"].as_object().or_else(|| said.as_object()).cloned().unwrap_or_default();
        Ok(by.iter().filter_map(|(symbol, s)| {
            let price = number(&s["latestTrade"]["p"]).or_else(|| number(&s["dailyBar"]["c"]))?;
            Some((symbol.clone(), json!({ "price": price, "before": number(&s["prevDailyBar"]["c"]), "at": s["latestTrade"]["t"].as_str().or_else(|| s["dailyBar"]["t"].as_str()), "day": s["dailyBar"]["t"] })))
        }).collect::<Map<_, _>>().into())
    }

    /// Prices over a stretch of time, by company: `[time, close, shares traded]`, oldest first, as if every split had
    /// always been.
    fn bars(&self, symbols: &[String], every: &str, from: &str) -> Res<Value> {
        if !["5Min", "30Min", "1Day"].contains(&every) || chrono::NaiveDate::parse_from_str(from, "%Y-%m-%d").is_err() {
            return Err("that is not a stretch of time".into());
        }
        let end = (Utc::now() - chrono::Duration::minutes(LATE_MINUTES)).to_rfc3339_opts(SecondsFormat::Secs, true);
        let ask = format!("/v2/stocks/bars?symbols={}&timeframe={every}&start={from}&end={}&limit=10000&adjustment=split&feed=sip", escaped(&symbols.join(",")), escaped(&end));
        let mut out: Map<String, Value> = Map::new();
        let mut next = String::new();
        for _ in 0..PAGES {
            let said = self.get(PRICES, &format!("{ask}{next}"))?;
            for (symbol, bars) in said["bars"].as_object().into_iter().flatten() {
                let list = out.entry(symbol.clone()).or_insert_with(|| json!([]));
                if let Some(list) = list.as_array_mut() {
                    list.extend(bars.as_array().into_iter().flatten().filter_map(|b| Some(json!([b["t"].as_str()?, number(&b["c"])?, number(&b["v"]).unwrap_or(0.0)]))));
                }
            }
            match said["next_page_token"].as_str() {
                Some(token) => next = format!("&page_token={}", escaped(token)),
                None => return Ok(out.into()),
            }
        }
        Err("That is too much to draw at once. Choose a shorter stretch of time.".into())
    }

    /// The days a company's shares were split since a date, and how many each became.
    pub(super) fn splits(&self, symbols: &[String], from: &str) -> Res<Value> {
        if chrono::NaiveDate::parse_from_str(from, "%Y-%m-%d").is_err() {
            return Err("since when?".into());
        }
        let ask = format!("/v1/corporate-actions?symbols={}&types=forward_split,reverse_split&start={from}&end={}&limit=1000", escaped(&symbols.join(",")), Utc::now().format("%Y-%m-%d"));
        let mut out = Vec::new();
        let mut next = String::new();
        for _ in 0..PAGES {
            let said = self.get(PRICES, &format!("{ask}{next}"))?;
            for list in ["forward_splits", "reverse_splits"] {
                out.extend(said["corporate_actions"][list].as_array().into_iter().flatten().filter_map(|s| {
                    let (new, old) = (number(&s["new_rate"])?, number(&s["old_rate"])?);
                    (new > 0.0 && old > 0.0).then(|| json!({ "symbol": s["symbol"], "on": s["ex_date"], "times": new / old }))
                }));
            }
            match said["next_page_token"].as_str() {
                Some(token) => next = format!("&page_token={}", escaped(token)),
                None => return Ok(out.into()),
            }
        }
        // Part of the list would make a holding look right and be wrong.
        Err("Alpaca's list of splits is too long to read at once.".into())
    }

    /// Every US share and fund Alpaca knows, as `[letters, name, whether parts of a share can be bought]`; kept on this
    /// computer and asked for again each week.
    pub(super) fn companies(&self) -> Res<Vec<(String, String, bool)>> {
        static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
        let _held = ONE_AT_A_TIME.lock();
        let kept = || mobius_save::read_json::<Vec<(String, String, bool)>>(&self.list).filter(|l| !l.is_empty());
        let fresh = std::fs::metadata(&self.list).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age < Duration::from_secs(LIST_DAYS * 86_400));
        if fresh && let Some(list) = kept() {
            return Ok(list);
        }
        let said = match self.get(PRACTICE, "/v2/assets?status=active&asset_class=us_equity") {
            Ok(said) => said,
            Err(problem) => return kept().ok_or(problem),
        };
        let list: Vec<(String, String, bool)> = said.as_array().into_iter().flatten().filter(|a| a["tradable"] == true)
            .filter_map(|a| Some((symbol_of(&a["symbol"])?, tidy(a["name"].as_str().unwrap_or_default()), a["fractionable"] == true))).collect();
        if let Ok(text) = serde_json::to_string(&list) {
            let _ = mobius_save::whole(&self.list, text);
        }
        Ok(list)
    }

    fn find(&self, words: &str) -> Res<Value> {
        Ok(best(&self.companies()?, words).into_iter().map(|(s, n, parts)| json!({ "symbol": s, "name": n, "parts": parts })).collect())
    }

    /// The practice account: what is in it, what it holds, its orders, and whether the market is open.
    fn practice(&self) -> Res<Value> {
        let account = self.get(PRACTICE, "/v2/account")?;
        let positions = self.get(PRACTICE, "/v2/positions")?;
        let orders = self.get(PRACTICE, "/v2/orders?status=all&limit=500&direction=desc")?;
        let clock = self.get(PRACTICE, "/v2/clock").unwrap_or(Value::Null);
        // A name is nice to have: without the list the letters stand for the company.
        let names: std::collections::HashMap<String, String> = self.companies().unwrap_or_default().into_iter().map(|(s, n, _)| (s, n)).collect();
        let list = |v: &Value| v.as_array().cloned().unwrap_or_default();
        Ok(json!({
            "worth": number(&account["equity"]), "cash": number(&account["cash"]), "before": number(&account["last_equity"]),
            "blocked": account["trading_blocked"] == true || account["account_blocked"] == true,
            "holds": list(&positions).iter().filter(|p| p["asset_class"].as_str().is_none_or(|c| c == "us_equity")).map(|p| json!({
                "symbol": p["symbol"], "name": p["symbol"].as_str().and_then(|s| names.get(s)), "shares": number(&p["qty"]), "paid": number(&p["cost_basis"]),
                "worth": number(&p["market_value"]), "price": number(&p["current_price"]), "before": number(&p["lastday_price"]),
            })).collect::<Vec<_>>(),
            "waiting": list(&orders).iter().filter(|o| open(o)).map(order_of).collect::<Vec<_>>(),
            "orders": list(&orders).iter().filter(|o| !open(o)).map(order_of).collect::<Vec<_>>(),
            "open": clock["is_open"], "opens": clock["next_open"], "closes": clock["next_close"],
        }))
    }

    /// What the practice account was worth over a stretch of time: `[time, worth]`.
    fn practice_line(&self, range: &str) -> Res<Value> {
        let ask = match range {
            "1D" => "period=1D&timeframe=5Min",
            "1W" => "period=1W&timeframe=1H",
            "1M" => "period=1M&timeframe=1D",
            "6M" => "period=6M&timeframe=1D",
            "1Y" => "period=1A&timeframe=1D",
            _ => "period=all&timeframe=1D",
        };
        let said = self.get(PRACTICE, &format!("/v2/account/portfolio/history?{ask}"))?;
        let (at, worth) = (said["timestamp"].as_array().cloned().unwrap_or_default(), said["equity"].as_array().cloned().unwrap_or_default());
        // Before the account was made its worth is 0 or nothing at all.
        Ok(at.iter().zip(&worth).filter_map(|(t, w)| Some(json!([t.as_i64()? * 1000, number(w).filter(|w| *w > 0.0)?]))).collect())
    }

    /// Money's calls about investing; None when `method` is not one.
    pub fn call(&self, method: &str, args: &[Value]) -> Option<Value> {
        let text = |i: usize| args.get(i).and_then(Value::as_str).unwrap_or_default();
        let done = match method {
            "broker" => Ok(self.state()),
            "connectBroker" => self.connect(text(0), text(1)),
            "disconnectBroker" => {
                self.secrets.delete(SECRET);
                Ok(self.state())
            }
            "quotes" => symbols_of(args.first()).and_then(|s| self.quotes(&s)),
            "bars" => symbols_of(args.first()).and_then(|s| self.bars(&s, text(1), text(2))),
            "splits" => symbols_of(args.first()).and_then(|s| self.splits(&s, text(1))),
            "findCompanies" => self.find(text(0)),
            "practice" => self.practice(),
            "practiceLine" => self.practice_line(text(0)),
            "practiceOrder" => order_body(args.first().unwrap_or(&Value::Null)).and_then(|body| self.send("POST", PRACTICE, "/v2/orders", Some(&body))).map(|o| order_of(&o)),
            "cancelPractice" => match text(0) {
                "" => self.send("DELETE", PRACTICE, "/v2/orders", None).map(|_| json!({ "ok": true })),
                id if id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') => self.send("DELETE", PRACTICE, &format!("/v2/orders/{id}"), None).map(|_| json!({ "ok": true })),
                _ => Err("which order?".into()),
            },
            _ => return None,
        };
        Some(done.unwrap_or_else(|message| json!({ "ok": false, "message": message })))
    }
}

/// The companies that fit some words best: the letters themselves, then letters or a name that start so, then a name
/// with a word that does.
fn best(list: &[(String, String, bool)], words: &str) -> Vec<(String, String, bool)> {
    let words = words.trim().to_lowercase();
    if words.is_empty() {
        return Vec::new();
    }
    let mut fits: Vec<(u8, usize, &(String, String, bool))> = list.iter().filter_map(|c| {
        let (symbol, name) = (c.0.to_lowercase(), c.1.to_lowercase());
        let rank = if symbol == words { 0 } else if name.starts_with(&words) { 1 } else if symbol.starts_with(&words) { 2 } else if name.contains(&format!(" {words}")) { 3 } else { return None };
        Some((rank, name.len(), c))
    }).collect();
    fits.sort_by(|a, b| (a.0, a.1, &a.2.0).cmp(&(b.0, b.1, &b.2.0)));
    fits.into_iter().take(FOUND).map(|(_, _, c)| c.clone()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use mobius_apps::secrets::MemorySecrets;

    #[test]
    fn only_the_practice_service_is_known() {
        assert!(PRACTICE.starts_with("https://paper-api."));
        // The address real orders go to, written apart so this line is not the one that is found.
        assert!(!include_str!("broker.rs").contains(&["https://", "api.alpaca"].concat()));
    }

    #[test]
    fn an_order_says_what_the_person_pressed() {
        let ask = |v: Value| order_body(&v);
        assert_eq!(ask(json!({ "id": "o-1234567", "symbol": "hbr", "side": "buy", "kind": "now", "dollars": 500 })).unwrap(), json!({ "symbol": "HBR", "side": "buy", "time_in_force": "day", "client_order_id": "o-1234567", "type": "market", "notional": "500.00" }));
        assert_eq!(ask(json!({ "id": "o-1234567", "symbol": "HBR", "side": "sell", "kind": "now", "shares": 2.3325 })).unwrap()["qty"], "2.3325");
        let waits = ask(json!({ "id": "o-1234567", "symbol": "HBR", "side": "buy", "kind": "limit", "shares": 2, "price": 190.456 })).unwrap();
        assert_eq!((&waits["type"], &waits["qty"], &waits["limit_price"]), (&json!("limit"), &json!("2"), &json!("190.46")));
        assert_eq!(ask(json!({ "id": "o-1234567", "symbol": "HBR", "side": "sell", "kind": "stop", "shares": 20, "price": 0.51234 })).unwrap()["stop_price"], "0.5123");
        for bad in [
            json!({ "id": "o-1234567", "symbol": "HBR", "side": "buy", "kind": "now" }),
            json!({ "id": "o-1234567", "symbol": "HBR", "side": "buy", "kind": "now", "dollars": 0.5 }),
            json!({ "id": "o-1234567", "symbol": "HBR", "side": "buy", "kind": "now", "dollars": 5, "shares": 5 }),
            json!({ "id": "o-1234567", "symbol": "HBR", "side": "buy", "kind": "limit", "shares": 1.5, "price": 5 }),
            json!({ "id": "o-1234567", "symbol": "HBR", "side": "buy", "kind": "limit", "shares": 1 }),
            json!({ "id": "o-1234567", "symbol": "HBR", "side": "give", "kind": "now", "shares": 1 }),
            json!({ "id": "o-1234567", "symbol": "HBR", "side": "sell", "kind": "now", "shares": -1 }),
            json!({ "id": "o-1234567", "symbol": "H/../R", "side": "sell", "kind": "now", "shares": 1 }),
            json!({ "symbol": "HBR", "side": "sell", "kind": "now", "shares": 1 }),
        ] {
            assert!(order_body(&bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn shares_are_never_rounded_up() {
        assert_eq!(plain(48.0), "48");
        assert_eq!(plain(100.0), "100");
        assert_eq!(plain(0.052), "0.052");
        assert_eq!(plain(1.999_999_999_9), "1.999999999");
    }

    #[test]
    fn companies_are_found_by_letters_and_by_name() {
        let list: Vec<(String, String, bool)> = [("HBR", "Harbor Semiconductors"), ("HB", "Hilltop Bank"), ("ALDR", "Alder Foods"), ("HAR", "Old Harbor Lines"), ("ZH", "Harb")].map(|(s, n)| (s.into(), n.into(), true)).into();
        let found = |w: &str| best(&list, w).into_iter().map(|c| c.0).collect::<Vec<_>>();
        assert_eq!(found("hb"), ["HB", "HBR"]);
        assert_eq!(found("Harbor"), ["HBR", "HAR"]);
        assert_eq!(found("foods"), ["ALDR"]);
        assert!(found(" ").is_empty() && found("zzz").is_empty());
        assert_eq!(tidy("Harbor Semiconductors, Inc. Class A Common Stock"), "Harbor Semiconductors, Inc. Class A");
        assert_eq!(tidy("Common Stock Fund"), "Common Stock Fund");
    }

    #[test]
    fn nothing_is_asked_without_a_key_and_the_key_is_not_told() {
        let dir = tempfile::tempdir().unwrap();
        let secrets = MemorySecrets::new(true);
        let b = Broker::new(&secrets, dir.path());
        assert_eq!(b.call("broker", &[]).unwrap(), json!({ "connected": false }));
        assert_eq!(b.call("practice", &[]).unwrap()["message"], "Connect a practice account first.");
        secrets.put(SECRET, r#"{"id":"PKTEST1234","secret":"hidden"}"#);
        let said = b.call("broker", &[]).unwrap();
        assert_eq!(said, json!({ "connected": true, "key": "1234" }));
        assert!(b.call("list", &[]).is_none());
        b.call("disconnectBroker", &[]);
        assert!(secrets.get(SECRET).is_none());
    }
}
