//! What a watch reads off a web page: its price, whether it can be bought, words on it, or what is new.
use std::collections::BTreeSet;

use serde_json::{Value, json};

use super::{Mark, Trouble, look::{Hit, Look}};
use crate::assistant::shop;
use crate::assistant::web::Page;

const NOT_NOW: [&str; 9] = ["out of stock", "sold out", "currently unavailable", "temporarily unavailable", "notify me when", "email me when", "back in stock soon", "not available", "coming soon"];
const CAN_BUY: [&str; 9] = ["add to cart", "add to basket", "add to bag", "add to trolley", "buy now", "in stock", "buy tickets", "book now", "get tickets"];
/// Words beside an amount that is not what the thing costs: "Free shipping over $35".
const NOT_THE_PRICE: [&str; 14] = ["shipping", "delivery", "free", "over", "save", "off", "month", "mo", "gift", "card", "coupon", "orders", "points", "deposit"];
/// A shorter line than this is a button or a menu, and comes and goes.
const A_LINE: usize = 25;
const MOST_LINES: usize = 600;

/// A price on the page: what stands before it, which finds it again, how it is written, and its cents.
#[derive(Debug, Clone, PartialEq)]
struct Price {
    near: String,
    written: String,
    cents: i64,
}

/// A line without its numbers, to know it by when they change.
fn bare(line: &str) -> String {
    line.to_lowercase().split(|c: char| !c.is_alphabetic()).filter(|w| !w.is_empty()).take(12).collect::<Vec<_>>().join(" ")
}

/// The first amount of money in a line, as it is written there. Crossed-out prices are left out before.
fn written(line: &str) -> Option<(String, i64)> {
    for (i, c) in line.char_indices() {
        if !matches!(c, '$' | '£' | '€' | '¥' | '₹') { continue; }
        let after = &line[i + c.len_utf8()..];
        let number: String = after.trim_start().chars().take_while(|d| d.is_ascii_digit() || matches!(d, '.' | ',')).collect();
        let number = number.trim_end_matches(['.', ',']);
        if let Some(n) = shop::cents(number).filter(|_| !number.is_empty()) { return Some((format!("{c}{number}"), n)); }
        // `1 399,00 €`: the sign comes after.
        let before = line[..i].trim_end();
        let number: String = before.chars().rev().take_while(|d| d.is_ascii_digit() || matches!(d, '.' | ',')).collect::<String>().chars().rev().collect();
        if let Some(n) = shop::cents(&number).filter(|_| !number.is_empty()) { return Some((format!("{number} {c}"), n)); }
    }
    None
}

fn without_old(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some((before, after)) = rest.split_once(shop::OLD) {
        out.push_str(before);
        rest = after.split_once(']').map_or("", |(_, r)| r);
    }
    out + rest
}

fn prices(page: &Page) -> Vec<Price> {
    let text = without_old(&page.text);
    let mut near = String::new();
    let mut out = Vec::new();
    for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
        if let Some((written, cents)) = written(line) {
            let own = bare(line);
            out.push(Price { near: if own.is_empty() { near.clone() } else { own }, written, cents });
        } else {
            near = bare(line);
        }
    }
    out
}

/// The price the shop gives search engines, where people see the same one on the page.
fn label(page: &Page) -> Option<i64> {
    page.labels.iter().filter(|l| l["on_the_page"] == "yes").find_map(|l| l["price"].as_str().or(l["from"].as_str()).and_then(shop::cents))
}

/// The price to follow: the shop's own, else the one found last time by what stands before it, else the first.
fn price(page: &Page, before: &Value) -> Option<(Price, bool)> {
    let all = prices(page);
    if let Some(n) = label(page) {
        let shown = all.iter().find(|p| p.cents == n).cloned();
        return Some((shown.unwrap_or_else(|| Price { near: String::new(), written: super::books::money(n, "USD"), cents: n }), true));
    }
    match before["near"].as_str() {
        // Another price would be read as this one having changed, so without it there is none.
        Some(near) => all.into_iter().find(|p| !near.is_empty() && p.near == near).map(|p| (p, false)),
        None => all.into_iter().find(|p| !p.near.split(' ').any(|w| NOT_THE_PRICE.contains(&w))).map(|p| (p, false)),
    }
}

fn lines(text: &str) -> BTreeSet<String> {
    without_old(text).lines().map(str::trim).filter(|l| l.chars().count() >= A_LINE).map(bare).filter(|l| !l.is_empty()).take(MOST_LINES).collect()
}

/// Whether the page is a way in, and not what was asked for.
pub fn wants_sign_in(asked: &str, page: &Page) -> bool {
    let path = |u: &str| url::Url::parse(u).map(|u| u.path().to_lowercase()).unwrap_or_default();
    let way_in = |p: &str| p.split(['/', '-', '_', '.']).any(|w| matches!(w, "login" | "signin" | "logon" | "auth" | "sso")) || p.contains("sign-in") || p.contains("log-in");
    way_in(&path(&page.url)) && !way_in(&path(asked))
}

pub fn look(asked: (&str, &Mark, bool, &str, bool), page: &Page, name: &str, before: &Value) -> Result<Look, Trouble> {
    let (url, mark, in_stock, words, gone) = asked;
    if wants_sign_in(url, page) {
        return Err(Trouble { sign_in: true, ..Trouble::plain("Can’t see the page: it asks you to sign in") });
    }
    let open = json!({ "url": url });
    let was_met = before["met"] == true;
    let low = page.text.to_lowercase();
    // A state the page is in: told as it comes to be so, not at the first look.
    let state = |met: bool, saw: String, title: Option<String>, line: String, mut seen: Value| {
        seen["met"] = json!(met);
        let hits = if met && !was_met && !before.is_null() { vec![Hit { title, line, open: open.clone(), about: Value::Null }] } else { Vec::new() };
        Look { saw, seen, hits, over: false }
    };
    if mark.is_set() {
        let Some((p, label)) = price(page, before) else { return Err(Trouble::plain("Can’t find the price on the page")) };
        let n = p.cents as f64 / 100.0;
        let was = before["written"].as_str().filter(|w| *w != p.written).map(|w| format!("It was {w}")).unwrap_or_default();
        let title = (!name.is_empty()).then(|| format!("{name} is {}", p.written));
        let line = if title.is_some() { was } else { format!("It is {}. {was}", p.written).trim().to_owned() };
        return Ok(state(mark.met(n), p.written.clone(), title, line, json!({ "near": p.near, "label": label, "written": p.written })));
    }
    if in_stock {
        let said = page.labels.iter().find_map(|l| l["availability"].as_str()).map(str::to_lowercase);
        let can = said.as_ref().map_or_else(|| CAN_BUY.iter().any(|w| low.contains(w)) && !NOT_NOW.iter().any(|w| low.contains(w)), |s| s.contains("instock") || s.contains("in stock") || s.contains("limited"));
        if said.is_none() && !can && !NOT_NOW.iter().any(|w| low.contains(w)) {
            return Err(Trouble::plain("The page doesn’t say whether it can be bought"));
        }
        return Ok(state(can, if can { "It can be bought now".into() } else { "Not to be had yet".into() }, None, "The page says it can be bought now".into(), json!({})));
    }
    if !words.is_empty() {
        let on = low.split_whitespace().collect::<Vec<_>>().join(" ").contains(&words.to_lowercase());
        let saw = if on { format!("“{words}” is on the page") } else { format!("“{words}” is not on the page") };
        return Ok(state(on != gone, saw.clone(), None, saw, json!({})));
    }
    let now = lines(&page.text);
    if now.is_empty() {
        return Err(Trouble::plain("There are no words on the page to follow"));
    }
    let known: BTreeSet<String> = before["lines"].as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_owned).collect();
    let fresh = without_old(&page.text).lines().map(str::trim).find(|l| l.chars().count() >= A_LINE && { let b = bare(l); !b.is_empty() && now.contains(&b) && !known.contains(&b) }).map(|l| l.chars().take(140).collect::<String>());
    let hits = match &fresh {
        Some(line) if !before.is_null() => vec![Hit { title: None, line: format!("New there: {line}"), open, about: Value::Null }],
        _ => Vec::new(),
    };
    // What was there before is known for good: a page that shows its parts in turn is not new each time.
    let mut all: Vec<&String> = now.iter().chain(known.iter().filter(|k| !now.contains(*k))).collect();
    all.truncate(MOST_LINES * 2);
    Ok(Look { saw: if page.title.is_empty() { "The page is there".into() } else { page.title.chars().take(80).collect() }, seen: json!({ "lines": all }), hits, over: false })
}
