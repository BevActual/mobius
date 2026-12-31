//! Prices on a shop's page: which are old, and what the shop's own label for search engines says. Both are in
//! the page's code and lost once it is plain text, and without them an old price looks like the one to pay.

use serde_json::{json, Value};

/// Class words shops give a price with a line through it. Whole words only: `actual-price-strikethroughable` stands on
/// prices that have no line.
const CROSSED: [&str; 8] = ["strikethrough", "strikethru", "strike", "striked", "stricken", "strikeout", "linethrough", "crossed"];
/// How shops name the element of a price from before a sale, without its dashes. Some shops use such a name for the only
/// price too, so it counts only when another price comes right after it.
const BEFORE_A_SALE: [&str; 6] = ["originalprice", "priceoriginal", "oldprice", "priceold", "wasprice", "pricewas"];
pub const OLD: &str = "[old price: ";
/// Longer than this, a crossed-out part is not a price.
const LONGEST: usize = 90;
const MOST_LABELS: usize = 4;
const CURRENCY: [&str; 13] = ["$", "£", "€", "¥", "￥", "₹", "円", "kr", "zł", "chf", "usd", "eur", "gbp"];

/// The old price in the element that starts at `at` of the lower-case page, if that is what it holds: how it reads in
/// the page's text, and where the page goes on after it. `words` gives a part of the page as plain words.
pub fn old_price(lower: &str, at: usize, words: impl Fn(usize, usize) -> String) -> Option<(String, usize)> {
    let tag = &lower[at + 1..at + lower[at..].find('>')?];
    let crossed = is_crossed(tag);
    if !crossed && !attribute(tag, "class").is_some_and(|c| c.contains("price") && BEFORE_A_SALE.iter().any(|n| c.replace(['-', '_'], "").contains(n))) {
        return None;
    }
    let (from, to, end) = element(lower, at)?;
    let said = words(from, to);
    let number = said.chars().any(|c| c.is_ascii_digit()) && !said.chars().any(char::is_alphabetic);
    if said.chars().count() > LONGEST || !(has_price(&said) || number) || (!crossed && !has_price(&words(end, beside(lower, end)))) {
        return None;
    }
    Some((format!(" {OLD}{}] ", said.replace(['<', '>', ']'], " ").trim()), end))
}

/// The end of what stands beside an element in the same small part of the page.
fn beside(lower: &str, end: usize) -> usize {
    let (mut i, mut depth) = (end, 0);
    while let Some(next) = lower[i..].find('<').map(|n| i + n).filter(|n| n - end < 600) {
        if lower[next..].starts_with("</") {
            depth -= 1;
            if depth < 0 {
                return next;
            }
        } else if !["<br", "<img", "<input", "<hr", "<!--"].iter().any(|t| lower[next..].starts_with(t)) {
            depth += 1;
        }
        i = next + 1;
    }
    end
}

/// Whether an opening tag (lower case, without its brackets) draws a line through what is in it.
fn is_crossed(tag: &str) -> bool {
    let name = tag.split(|c: char| c.is_whitespace() || c == '/').next().unwrap_or("");
    if matches!(name, "del" | "s" | "strike") {
        return true;
    }
    if !matches!(name, "span" | "div" | "p" | "b" | "em" | "small" | "li" | "dd" | "strong" | "bdi" | "td") {
        return false;
    }
    if attribute(tag, "style").is_some_and(|s| s.contains("line-through")) {
        return true;
    }
    attribute(tag, "class").is_some_and(|c| c.contains("line-through") || c.split(|c: char| !c.is_alphanumeric()).any(|w| CROSSED.contains(&w)))
}

fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let mut from = 0;
    while let Some(at) = tag[from..].find(name).map(|i| i + from) {
        from = at + name.len();
        let rest = tag[from..].trim_start();
        if !tag[..at].ends_with(|c: char| c.is_whitespace()) || !rest.starts_with('=') {
            continue;
        }
        let value = rest[1..].trim_start();
        return match value.chars().next() {
            Some(q @ ('"' | '\'')) => value[1..].split(q).next(),
            _ => value.split_whitespace().next(),
        };
    }
    None
}

/// Where the element that starts at `at` in the lower-case page ends: its inside, and the first byte after its end tag.
fn element(lower: &str, at: usize) -> Option<(usize, usize, usize)> {
    let inside = at + lower[at..].find('>')? + 1;
    if lower[at..inside].ends_with("/>") {
        return None;
    }
    let name: String = lower[at + 1..].chars().take_while(|c| c.is_ascii_alphanumeric()).collect();
    let (open, close) = (format!("<{name}"), format!("</{name}"));
    let whole = |i: usize, len: usize| !lower[i + len..].starts_with(|c: char| c.is_ascii_alphanumeric() || c == '-');
    let (mut i, mut depth) = (inside, 1);
    // A price is short: an end tag further off than this belongs to something else.
    while let Some(next) = lower[i..].find('<').map(|n| i + n).filter(|n| n - inside < 4_000) {
        if lower[next..].starts_with(&close) && whole(next, close.len()) {
            depth -= 1;
            if depth == 0 {
                return Some((inside, next, next + lower[next..].find('>')? + 1));
            }
        } else if lower[next..].starts_with(&open) && whole(next, open.len()) {
            depth += 1;
        }
        i = next + 1;
    }
    None
}

/// Whether a line gives an amount of money.
pub fn has_price(line: &str) -> bool {
    let low = line.to_lowercase();
    low.chars().any(|c| c.is_ascii_digit()) && CURRENCY.iter().any(|c| low.contains(c))
}

/// The amounts a text gives, in cents. `1,399.00`, `1.399,00`, `1 399,00` and `1399` are the same.
pub fn amounts(text: &str) -> Vec<i64> {
    let mut out = Vec::new();
    for word in text.split(|c: char| !(c.is_ascii_digit() || c == '.' || c == ',')) {
        out.extend(cents(word));
    }
    // Thousands set apart by a space, and cents set small beside the price: `1 399,00`, `1399 99`.
    let words: Vec<&str> = text.split_whitespace().map(|w| w.trim_matches(|c: char| !c.is_ascii_digit())).collect();
    for pair in words.windows(2).filter(|p| !p[0].is_empty() && p[0].bytes().all(|b| b.is_ascii_digit())) {
        if pair[1].len() == 2 && pair[1].bytes().all(|b| b.is_ascii_digit()) {
            out.extend(cents(&format!("{}.{}", pair[0], pair[1])));
        } else if pair[0].len() <= 3 && pair[1].bytes().take_while(u8::is_ascii_digit).count() == 3 {
            out.extend(cents(&format!("{}{}", pair[0], pair[1])));
        }
    }
    out
}

pub fn cents(word: &str) -> Option<i64> {
    let word = word.trim_matches(['.', ',']);
    let last = word.rfind(['.', ',']);
    let (whole, part) = match last {
        Some(at) if matches!(word.len() - at - 1, 1 | 2) => (&word[..at], &word[at + 1..]),
        _ => (word, ""),
    };
    let whole: String = whole.chars().filter(char::is_ascii_digit).collect();
    if whole.is_empty() || whole.len() > 12 {
        return None;
    }
    let part: i64 = format!("{part:0<2}").parse().ok()?;
    Some(whole.parse::<i64>().ok()? * 100 + part)
}

/// The price a shop gives search engines in its page (schema.org's Product, as JSON-LD), each with whether people see
/// the same price on the page: `yes`, `old price` or `no`.
pub fn labels(html: &str, text: &str) -> Vec<Value> {
    let lower = html.to_ascii_lowercase();
    let mut products = Vec::new();
    let mut i = 0;
    while let Some(at) = lower[i..].find("<script").map(|n| i + n) {
        let Some(open) = lower[at..].find('>').map(|n| at + n + 1) else { break };
        let end = lower[open..].find("</script").map_or(lower.len(), |n| open + n);
        if lower[at..open].contains("application/ld+json") {
            if let Ok(found) = serde_json::from_str::<Value>(html[open..end].trim()) {
                find_products(&found, 0, &mut products);
            }
        }
        i = end;
    }
    let (mut plain, mut crossed) = (String::new(), String::new());
    let mut rest = text;
    while let Some((before, after)) = rest.split_once(OLD) {
        let (old, on) = after.split_once(']').unwrap_or((after, ""));
        plain.push_str(before);
        plain.push('\n');
        crossed.push_str(old);
        crossed.push('\n');
        rest = on;
    }
    plain.push_str(rest);
    let (seen, old) = (amounts(&plain), amounts(&crossed));
    let mut out: Vec<Value> = Vec::new();
    for mut label in products {
        let shown = |key: &str| label[key].as_str().and_then(cents);
        let on_page = match shown("price").or_else(|| shown("from")) {
            Some(p) if seen.contains(&p) => "yes",
            Some(p) if old.contains(&p) => "old price",
            _ => "no",
        };
        label["on_the_page"] = json!(on_page);
        if !out.contains(&label) && out.len() < MOST_LABELS {
            out.push(label);
        }
    }
    out
}

fn find_products(v: &Value, depth: usize, out: &mut Vec<Value>) {
    if depth > 8 || out.len() >= 20 {
        return;
    }
    match v {
        Value::Array(all) => all.iter().for_each(|x| find_products(x, depth + 1, out)),
        Value::Object(o) => {
            if is_a(v, "Product") || is_a(v, "ProductGroup") {
                if let Some(label) = label_of(v) {
                    out.push(label);
                    return;
                }
            }
            o.values().filter(|x| x.is_object() || x.is_array()).for_each(|x| find_products(x, depth + 1, out));
        }
        _ => {}
    }
}

fn is_a(v: &Value, kind: &str) -> bool {
    let same = |t: &Value| t.as_str().is_some_and(|t| t.rsplit(['/', ':']).next() == Some(kind));
    same(&v["@type"]) || v["@type"].as_array().is_some_and(|all| all.iter().any(same))
}

fn each(v: &Value) -> Vec<&Value> {
    match v {
        Value::Null => Vec::new(),
        Value::Array(all) => all.iter().collect(),
        one => vec![one],
    }
}

fn number(v: &Value) -> Option<String> {
    let said = v.as_str().map(str::trim).map(str::to_owned).or_else(|| v.as_number().map(ToString::to_string))?;
    (said.len() <= 20 && cents(said.trim_matches(|c: char| !c.is_ascii_digit())).is_some_and(|c| c > 0)).then_some(said)
}

fn label_of(product: &Value) -> Option<Value> {
    let mut prices: Vec<(i64, String)> = Vec::new();
    let (mut currency, mut stock, mut listed) = (None, Vec::new(), None);
    for offer in each(&product["offers"]).into_iter().flat_map(|o| if o["price"].is_null() && o["lowPrice"].is_null() && o["priceSpecification"].is_null() { each(&o["offers"]) } else { vec![o] }) {
        let mut found: Vec<&Value> = ["price", "lowPrice", "highPrice"].iter().map(|k| &offer[*k]).filter(|v| !v.is_null()).collect();
        currency = currency.or_else(|| offer["priceCurrency"].as_str());
        for spec in each(&offer["priceSpecification"]) {
            currency = currency.or_else(|| spec["priceCurrency"].as_str());
            // A list price is the one the shop crosses out; a price for each kilo or month is not the price to pay.
            if spec["priceType"].as_str().is_some_and(|t| ["ListPrice", "StrikethroughPrice", "SRP", "MSRP"].iter().any(|k| t.ends_with(k))) {
                listed = listed.or_else(|| number(&spec["price"]));
            } else if found.is_empty() && spec["referenceQuantity"].is_null() && spec["billingDuration"].is_null() {
                found.push(&spec["price"]);
            }
        }
        prices.extend(found.into_iter().filter_map(number).filter_map(|n| cents(&n).map(|c| (c, n))));
        if let Some(s) = offer["availability"].as_str().and_then(|s| s.rsplit('/').next()) {
            if !stock.contains(&s) {
                stock.push(s);
            }
        }
    }
    prices.sort();
    let (low, high) = (prices.first()?, prices.last()?);
    let short = |s: &str, most: usize| s.chars().take(most).collect::<String>();
    let mut label = json!({ "name": short(product["name"].as_str().unwrap_or(""), 120) });
    if low.0 == high.0 {
        label["price"] = json!(low.1);
    } else {
        label["from"] = json!(low.1);
        label["to"] = json!(high.1);
    }
    if let Some(c) = currency {
        label["currency"] = json!(short(c, 8));
    }
    if let Some(l) = listed {
        label["list_price"] = json!(l);
    }
    if let [one] = stock[..] {
        label["availability"] = json!(short(one, 40));
    }
    Some(label)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::assistant::web::{page_text, passages};

    fn page(body: &str) -> String {
        page_text(&format!("<html><head><title>Shop</title></head><body>{body}</body></html>")).1
    }

    #[test]
    fn a_price_with_a_line_through_it_says_so() {
        for old in [
            "<del>$499.00</del>",
            "<s><span>$499.00</span></s>",
            r#"<span class="b-price-value m-strikethrough bfx-price">$499.00</span>"#,
            r#"<span class="pdpprice-row1-reg-price-striked"><span>$499.00</span></span>"#,
            r#"<span style="color:grey; text-decoration: line-through">$499.00</span>"#,
            r#"<span class='text-sm line-through'>$499.00</span>"#,
        ] {
            assert_eq!(page(&format!("<p>Arden Mini {old} <b>$429.00</b></p>")), "Arden Mini [old price: $499.00] $429.00", "{old}");
        }
        // Named as the price from before a sale, with the new one beside it.
        for old in ["discount_original_price", "x_StoreOriginalPrice_1", "price--was price"] {
            assert_eq!(page(&format!(r#"<p><i><span class="{old}">$24.99</span><span>$22.49</span></i></p>"#)), "[old price: $24.99] $22.49", "{old}");
            assert_eq!(page(&format!(r#"<p><i><span class="{old}">$24.99</span></i> Another for $5</p>"#)), "$24.99 Another for $5", "{old}, the only price");
        }
        // Class names that only sound like it, words that are not prices, and tags that begin the same way.
        for plain in [r#"<span class="actual-price-strikethroughable-span">$22.99</span>"#, "<strong>$22.99</strong>", "<span data-class='strike'>$22.99</span>", "<small>$22.99</small>"] {
            assert_eq!(page(&format!("<p>Now {plain}</p>")), "Now $22.99", "{plain}");
        }
        assert_eq!(page("<p>We <s>love</s> like tea</p>"), "We love like tea");
        assert_eq!(page("<p><s>$5 never closed <b>$4</b></p>"), "$5 never closed $4");
    }

    #[test]
    fn the_shops_label_is_read_and_set_against_the_page() {
        let ld = |json: &str, body: &str| {
            let html = format!(r#"<html><head><script type="application/ld+json">{json}</script></head><body>{body}</body></html>"#);
            labels(&html, &page_text(&html).1)
        };
        let one = r#"{"@context":"https://schema.org","@type":"Product","name":"Arden Mini","offers":{"@type":"Offer","price":429,"priceCurrency":"USD","availability":"https://schema.org/InStock"}}"#;
        assert_eq!(ld(one, "<s>$499.00</s> $429.00"), vec![json!({ "name": "Arden Mini", "price": "429", "currency": "USD", "availability": "InStock", "on_the_page": "yes" })]);
        assert_eq!(ld(one, "<s>$429.00</s> $399.00")[0]["on_the_page"], "old price");
        assert_eq!(ld(one, "$199")[0]["on_the_page"], "no", "a price only the label has");
        let graph = r#"{"@graph":[{"@type":"WebSite"},{"@type":["Product","Thing"],"name":"Sofa","offers":[{"price":"1399.00","priceCurrency":"EUR"},{"price":"1599.00"}]}]}"#;
        assert_eq!(ld(graph, "ab 1.399,00 €"), vec![json!({ "name": "Sofa", "from": "1399.00", "to": "1599.00", "currency": "EUR", "on_the_page": "yes" })]);
        let sale = r#"[{"@type":"Product","name":"Mug","offers":{"@type":"Offer","priceSpecification":[{"@type":"UnitPriceSpecification","priceType":"https://schema.org/ListPrice","price":15,"priceCurrency":"USD"},{"@type":"UnitPriceSpecification","price":10,"priceCurrency":"USD"}]}}]"#;
        assert_eq!(ld(sale, "$10"), vec![json!({ "name": "Mug", "price": "10", "currency": "USD", "list_price": "15", "on_the_page": "yes" })]);
        assert!(ld("{ not json", "$10").is_empty());
        assert!(ld(r#"{"@type":"Product","name":"No price"}"#, "$10").is_empty());
    }

    #[test]
    fn amounts_are_the_same_however_they_are_written() {
        for said in ["$1,399.00", "1.399,00 €", "1 399,00 €", "1399", "$ 1399 00"] {
            assert!(amounts(said).contains(&139_900), "{said}: {:?}", amounts(said));
        }
        assert_eq!(cents("12.5"), Some(1250));
        assert_eq!(cents(""), None);
    }

    #[test]
    fn a_price_on_a_line_of_its_own_stays_with_what_it_is_for() {
        let text = page("<h1>Arden Mini espresso machine</h1><div><s>$499.00</s></div><div>$429.00</div><p>Free returns for thirty days on every order.</p>");
        assert_eq!(passages(&text, &["arden".into(), "price".into()]), vec!["Arden Mini espresso machine [old price: $499.00] $429.00"]);
    }
}
