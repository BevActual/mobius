//! What people expect: questions from a prediction market (Polymarket US), how likely the people betting there think each
//! answer is, and how that moved. Read only: it asks a public address without a key or a name, and there is nothing here
//! that could place a bet.
use std::sync::OnceLock;
use std::time::Duration;

use serde_json::{Map, Value, json};

type Res<T> = Result<T, String>;

/// Whether Polymarket has said Mobius may show its prices. Its pages don't say, so until it does nobody sees any of this
/// and nothing is asked. A test's own stand-in turns it on for that test.
const AGREED: bool = false;

const SERVICE: &str = "https://gateway.polymarket.us";
const MOST: u64 = 12 << 20;
/// How many questions one call may ask about.
const SLUGS: usize = 40;
/// Answers shown of one event when looking for something, and in all.
const OF_ONE: usize = 4;
const FOUND: usize = 12;
/// Rules longer than this are cut.
const RULES: usize = 6000;
/// When what buyers offer and what sellers ask are further apart than this, a chance is only a rough one.
const APART: f64 = 0.1;

fn stand_in() -> Option<String> {
    std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1").then(|| std::env::var("MOBIUS_POLYMARKET_URL").ok()).flatten()
}

fn agent() -> &'static ureq::Agent {
    static AGENT: OnceLock<ureq::Agent> = OnceLock::new();
    AGENT.get_or_init(|| ureq::Agent::config_builder().http_status_as_error(false).max_redirects(0).timeout_connect(Some(Duration::from_secs(8))).timeout_global(Some(Duration::from_secs(20))).user_agent("Mobius").build().into())
}

/// What an address answers; None when it knows no such question.
fn get(path: &str) -> Res<Option<Value>> {
    let url = format!("{}{path}", stand_in().unwrap_or_else(|| SERVICE.to_owned()));
    let mut answer = agent().get(&url).header("Accept", "application/json").call().map_err(|_| "Polymarket did not answer. Check the internet connection and try again.".to_owned())?;
    match answer.status().as_u16() {
        200 => {}
        404 => return Ok(None),
        429 => return Err("Polymarket was asked too often. The chances come back in a minute.".into()),
        s => return Err(format!("Polymarket could not answer ({s}).")),
    }
    let text = answer.body_mut().with_config().limit(MOST).read_to_string().map_err(|_| "Polymarket's answer broke off. Try again.".to_owned())?;
    serde_json::from_str(&text).map(Some).map_err(|_| "Polymarket's answer could not be read.".to_owned())
}

fn number(v: &Value) -> Option<f64> {
    v.as_f64().or_else(|| v.as_str()?.parse().ok()).filter(|n| n.is_finite())
}
fn chance_in(v: &Value) -> Option<f64> {
    number(v).filter(|n| (0.0..=1.0).contains(n))
}
fn words(v: &Value) -> Option<&str> {
    v.as_str().map(str::trim).filter(|s| !s.is_empty())
}
/// A question's name in addresses.
fn slug_of(s: &str) -> Option<&str> {
    (!s.is_empty() && s.len() <= 200 && s.bytes().all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c)) && !s.starts_with('.')).then_some(s)
}
fn slugs_of(v: Option<&Value>) -> Res<Vec<String>> {
    let mut all: Vec<String> = v.and_then(Value::as_array).into_iter().flatten().filter_map(|s| slug_of(s.as_str()?)).map(str::to_owned).collect();
    all.sort();
    all.dedup();
    all.truncate(SLUGS);
    if all.is_empty() { Err("which question?".into()) } else { Ok(all) }
}

/// How likely a market's yes is, from 0 to 1, and whether it is over.
fn chance_of(m: &Value) -> Value {
    let long = m["marketSides"].as_array().into_iter().flatten().find(|s| s["long"] == true).unwrap_or(&Value::Null);
    let (bid, ask) = (chance_in(&m["bestBidQuote"]["value"]), chance_in(&m["bestAskQuote"]["value"]));
    let status = m["status"].as_str().unwrap_or_default();
    let over = m["closed"] == true || matches!(status, "MARKET_STATUS_CLOSED" | "MARKET_STATUS_RESOLVING" | "MARKET_STATUS_RESOLVED");
    // The price Polymarket shows, as its line through time is made of. Its `price` is the last word once it is over; before
    // that it can stand at 0.99 with nobody offering anything, so then only what is offered counts.
    let shown = chance_in(&long["quote"]["value"]);
    let chance = if over { chance_in(&long["price"]).or(shown) } else { shown.or(ask).or(bid) };
    let near = match (bid, ask) {
        (Some(b), Some(a)) => a - b <= APART,
        // Nobody sells what is nearly sure, and nobody buys what is nearly out of the question.
        (Some(b), None) => b >= 1.0 - APART,
        (None, Some(a)) => a <= APART,
        (None, None) => false,
    };
    let result = (status == "MARKET_STATUS_RESOLVED").then_some(chance).flatten().and_then(|c| if c >= 0.99 { Some("yes") } else if c <= 0.01 { Some("no") } else { None });
    let mut out = json!({ "chance": chance, "rough": !over && !near, "over": over, "result": result });
    // Settled as neither: a game that was not played gives each side a part back.
    if status == "MARKET_STATUS_RESOLVED" && result.is_none() && let Some(paid) = chance {
        out["settled"] = json!(paid);
    }
    out
}

/// A market as the window shows it. One that asks more than yes or no of its event ("By March") is named with it.
fn answer_of(m: &Value, event: &Value, alone: bool) -> Option<Value> {
    let slug = slug_of(m["slug"].as_str()?)?;
    let title = words(&event["title"]).or_else(|| words(&m["question"]))?;
    let long = m["marketSides"].as_array().into_iter().flatten().find(|s| s["long"] == true).and_then(|s| words(&s["description"])).filter(|d| !d.eq_ignore_ascii_case("yes"));
    let short = words(&m["title"]).or_else(|| words(&m["titleShort"])).or(long).or_else(|| words(&m["question"])).unwrap_or(title);
    let asked = words(&m["question"]).filter(|q| q.ends_with('?'));
    let name = match (alone, long) {
        // "Chiefs vs Eagles" is no question until it says whose chance it is.
        (true, Some(side)) => format!("{title}: {side}"),
        (true, None) => asked.unwrap_or(title).to_owned(),
        (false, _) => asked.filter(|q| *q != title).map_or_else(|| if short == title { title.to_owned() } else { format!("{}: {short}", title.trim_end_matches('?')) }, str::to_owned),
    };
    let mut out = chance_of(m);
    let o = out.as_object_mut()?;
    o.insert("slug".into(), slug.into());
    o.insert("name".into(), name.into());
    o.insert("answer".into(), short.into());
    Some(out)
}
/// How far from settled an answer is: what is asked of an event is mostly in those nearest to even.
fn doubt(a: &Value) -> f64 {
    a["chance"].as_f64().map_or(1.0, |c| (c - 0.5).abs())
}
fn shown(event: &Value) -> Vec<&Value> {
    event["markets"].as_array().into_iter().flatten().filter(|m| m["hidden"] != true && m["archived"] != true).collect()
}

fn find(said: &str) -> Res<Value> {
    let said: String = said.trim().chars().take(100).collect();
    if said.is_empty() {
        return Ok(json!([]));
    }
    let asked: String = url::form_urlencoded::byte_serialize(said.as_bytes()).collect();
    let got = get(&format!("/v1/search?query={asked}&limit=20"))?.unwrap_or(Value::Null);
    let mut out = Vec::new();
    for event in got["events"].as_array().into_iter().flatten().filter(|e| e["closed"] != true && e["hidden"] != true) {
        let Some(of) = event["slug"].as_str().and_then(slug_of) else { continue };
        let all = shown(event);
        let mut open: Vec<Value> = all.iter().filter_map(|m| answer_of(m, event, all.len() == 1)).filter(|a| a["over"] != true && !a["chance"].is_null()).collect();
        open.sort_by(|a, b| doubt(a).total_cmp(&doubt(b)));
        out.extend(open.into_iter().take(OF_ONE).map(|mut a| {
            a["event"] = of.into();
            a
        }));
    }
    out.truncate(FOUND);
    Ok(out.into())
}

/// One event: what is asked, how each answer is decided, and how likely each is; and how much one of them was traded.
fn question(event: &str, slug: &str) -> Res<Value> {
    let of = slug_of(event).ok_or("which question?")?;
    let got = get(&format!("/v1/events/slug/{of}"))?.ok_or("Polymarket no longer has this question.")?;
    let event = &got["event"];
    let all = shown(event);
    let answers: Vec<Value> = all.iter().filter_map(|m| {
        let mut a = answer_of(m, event, all.len() == 1)?;
        let rules = words(&m["description"]).or_else(|| words(&event["description"]));
        a["rules"] = rules.map(|r| r.chars().take(RULES).collect::<String>()).into();
        // What each side costs now: yes at what is asked for it, no at the rest of what is offered for yes.
        let real = |p: f64| (0.001..=0.999).contains(&p).then_some((p * 10_000.0).round() / 10_000.0);
        let open = a["over"] != true;
        a["yes"] = json!(chance_in(&m["bestAskQuote"]["value"]).filter(|_| open).and_then(real));
        a["no"] = json!(chance_in(&m["bestBidQuote"]["value"]).filter(|_| open).and_then(|b| real(1.0 - b)));
        a["ends"] = words(&event["endDate"]).or_else(|| words(&m["endDate"])).into();
        Some(a)
    }).collect();
    // Nice to have: without it the rest still says what it is about.
    let traded = slug_of(slug).and_then(|s| get(&format!("/v1/markets/{s}/bbo")).ok().flatten()).and_then(|b| number(&b["marketData"]["sharesTraded"]));
    Ok(json!({ "title": event["title"], "answers": answers, "traded": traded }))
}

/// Asks about each question in turn. One Polymarket no longer has is left out; a real problem is told.
fn each(slugs: &[String], ask: impl Fn(&str) -> Res<Option<Value>>) -> Res<Value> {
    let mut out = Map::new();
    for slug in slugs {
        if let Some(v) = ask(slug)? {
            out.insert(slug.clone(), v);
        }
    }
    Ok(out.into())
}

/// How likely it was through time, `[time in ms, chance]`, oldest first.
fn line(slug: &str, span: &str) -> Res<Option<Value>> {
    let (interval, minutes) = match span {
        "day" => ("INTERVAL_1D", 5),
        "week" => ("INTERVAL_1W", 180),
        "month" => ("INTERVAL_1M", 180),
        "all" => ("INTERVAL_ALL", 180),
        _ => return Err("that is not a stretch of time".into()),
    };
    let Some(got) = get(&format!("/v1/price-history?symbol={slug}&fixedInterval={interval}&fidelity={minutes}"))? else { return Ok(None) };
    let mut points: Vec<(i64, f64)> = got["history"].as_array().into_iter().flatten().filter_map(|p| Some((number(&p["timestamp"])? as i64 * 1000, chance_in(&p["longPrice"])?))).collect();
    points.sort_by_key(|p| p.0);
    Ok(Some(json!(points)))
}

/// Money's calls about what people expect; None when `method` is not one.
pub fn call(method: &str, args: &[Value]) -> Option<Value> {
    let text = |i: usize| args.get(i).and_then(Value::as_str).unwrap_or_default();
    let on = AGREED || stand_in().is_some();
    let done = match method {
        "questions" => return Some(json!({ "on": on })),
        "findQuestions" | "question" | "chances" | "chanceLines" if !on => Err("What people expect is not in this version.".into()),
        "findQuestions" => find(text(0)),
        "question" => question(text(0), text(1)),
        "chances" => slugs_of(args.first()).and_then(|s| each(&s, |slug| Ok(get(&format!("/v1/market/slug/{slug}"))?.map(|m| chance_of(&m["market"]))))),
        "chanceLines" => slugs_of(args.first()).and_then(|s| each(&s, |slug| line(slug, text(1)))),
        _ => return None,
    };
    Some(done.unwrap_or_else(|message| json!({ "ok": false, "message": message })))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn market(more: Value) -> Value {
        let mut m = json!({ "slug": "fed-march", "question": "Will the Fed cut rates by March?", "title": "By March",
            "bestBidQuote": { "value": "0.61", "currency": "USD" }, "bestAskQuote": { "value": "0.62", "currency": "USD" },
            "marketSides": [{ "long": false, "description": "No", "price": "0.39" }, { "long": true, "description": "Yes", "quote": { "value": "0.62", "currency": "USD" } }] });
        for (k, v) in more.as_object().unwrap() {
            m[k] = v.clone();
        }
        m
    }

    #[test]
    fn a_chance_is_the_price_of_yes() {
        assert_eq!(chance_of(&market(json!({}))), json!({ "chance": 0.62, "rough": false, "over": false, "result": null }));
        // Far apart, or nobody on one side: only a rough idea.
        assert_eq!(chance_of(&market(json!({ "bestBidQuote": { "value": "0.30" } })))["rough"], true);
        assert_eq!(chance_of(&market(json!({ "bestBidQuote": null })))["rough"], true);
        // Nothing offered: a price left standing is nobody's.
        let bare = |bid: Value, ask: Value| chance_of(&market(json!({ "bestBidQuote": bid, "bestAskQuote": ask, "marketSides": [{ "long": true, "description": "Yes", "price": "0.99" }] })));
        assert_eq!(bare(Value::Null, Value::Null), json!({ "chance": null, "rough": true, "over": false, "result": null }));
        assert_eq!(bare(json!({ "value": "0.99" }), Value::Null), json!({ "chance": 0.99, "rough": false, "over": false, "result": null }));
        assert_eq!(bare(Value::Null, json!({ "value": "0.01" }))["rough"], false);
        assert_eq!(chance_of(&json!({}))["chance"], Value::Null);
        let done = |price: &str, status: &str| chance_of(&market(json!({ "status": status, "marketSides": [{ "long": true, "price": price }] })));
        assert_eq!(done("1.00", "MARKET_STATUS_RESOLVED"), json!({ "chance": 1.0, "rough": false, "over": true, "result": "yes" }));
        assert_eq!(done("0", "MARKET_STATUS_RESOLVED")["result"], "no");
        assert_eq!(done("0.5", "MARKET_STATUS_RESOLVED")["settled"], 0.5);
        assert_eq!(done("0.5", "MARKET_STATUS_RESOLVING")["settled"], Value::Null);
        // Closed but not settled says neither.
        assert_eq!(done("0.99", "MARKET_STATUS_RESOLVING")["result"], Value::Null);
    }

    #[test]
    fn a_question_says_what_it_asks() {
        let name = |m: Value, title: &str, alone: bool| answer_of(&m, &json!({ "title": title }), alone).unwrap()["name"].as_str().unwrap().to_owned();
        assert_eq!(name(market(json!({ "question": "Rate at the end of 2027?", "title": "3.25% Or Above" })), "Rate at the end of 2027?", false), "Rate at the end of 2027: 3.25% Or Above");
        assert_eq!(name(market(json!({ "question": "Who will win the match?", "title": null, "marketSides": [{ "long": true, "description": "Ana Ruiz" }] })), "Ana Ruiz vs. Bo Lind", true), "Ana Ruiz vs. Bo Lind: Ana Ruiz");
        assert_eq!(name(market(json!({})), "Fed cut", true), "Will the Fed cut rates by March?");
        assert_eq!(name(market(json!({ "question": "Fed cut" })), "Fed cut", false), "Fed cut: By March");
        assert_eq!(name(market(json!({ "question": "Chiefs vs Eagles", "title": null, "marketSides": [{ "long": true, "description": "Chiefs", "price": "0.5" }] })), "KC at PHI", true), "KC at PHI: Chiefs");
        assert!(answer_of(&market(json!({ "slug": "../v1/orders" })), &json!({ "title": "x" }), true).is_none());
    }

    #[test]
    fn nothing_is_asked_until_polymarket_agrees() {
        assert!(!AGREED, "Polymarket's yes belongs beside this: who gave it, and when");
        assert_eq!(call("questions", &[]).unwrap(), json!({ "on": false }));
        for method in ["findQuestions", "question", "chances", "chanceLines"] {
            assert_eq!(call(method, &[json!("fed")]).unwrap()["ok"], false, "{method}");
        }
        assert!(call("quotes", &[]).is_none());
    }

    #[test]
    fn it_can_only_look() {
        // Reading is all this file does: no other kind of request, and not the address that takes orders.
        let source = include_str!("expect.rs");
        for not in [["agent()", ".post("].concat(), ["agent()", ".run("].concat(), ["https://api", ".polymarket"].concat()] {
            assert!(!source.contains(&not), "{not}");
        }
    }
}
