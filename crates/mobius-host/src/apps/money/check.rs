//! Looks over a book of Finance's or a year of its transactions (docs/agent/money.md): what the app would leave out,
//! money filed where there is no such place, and a bank's own figures changed. How the files are read is in
//! apps/desktop/src/apps/money/money-format.ts and plan.ts.

use crate::apps::{Changed, looked::{self, Found, list, n, quoted, words}};
use mobius_workspace::sheets::parse_csv;
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};

const KINDS: [&str; 5] = ["checking", "savings", "credit", "cash", "other"];

pub fn after_change(c: &Changed) -> Option<String> {
    if c.path.ends_with(".json") {
        let now = match serde_json::from_str::<Value>(c.now) {
            Ok(v) if v.is_object() => v,
            Ok(_) => return Some(looked::broken("a book", "It is not a JSON object.")),
            Err(e) => return Some(looked::broken("a book", &format!("It is not JSON: {e}."))),
        };
        let old = c.before.and_then(|t| serde_json::from_str::<Value>(t).ok());
        let mut found = look(&now);
        if let Some(old) = &old {
            gone(old, &now, &mut found);
        }
        return looked::tell(found, &old.as_ref().map(look).unwrap_or_default());
    }
    // A year: `<book> files/<year>.csv` beside the book.
    let (folder, name) = c.path.rsplit_once('/')?;
    let year = name.strip_suffix(".csv").filter(|y| y.len() == 4 && y.bytes().all(|b| b.is_ascii_digit()))?;
    let book = std::fs::read_to_string(c.root.join(format!("{}.json", folder.strip_suffix(" files")?))).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok());
    let mut found = look_year(c.now, year, book.as_ref());
    if let Some(before) = c.before {
        banks_figures(before, c.now, &mut found);
    }
    looked::tell(found, &c.before.map(|t| look_year(t, year, book.as_ref())).unwrap_or_default())
}

/// Cents are whole: 12.5 in a book is most likely 12.50 written as in the transactions.
fn cents(v: &Value, field: &str, who: &str, f: &mut Found) {
    if let Some(x) = v.get(field).filter(|x| !x.is_null()) {
        match x.as_f64() {
            Some(a) if a.fract() == 0.0 => {}
            Some(a) => f.wrong(format!("{who}: {field} is {}, and amounts in the book are whole cents. {} is written {}.", n(a), n(a), n((a * 100.0).round()))),
            None => f.wrong(format!("{who}: {field} is {x}, and has to be a whole number of cents.")),
        }
    }
}

fn ids_of<'a>(book: &'a Value, name: &str) -> HashSet<&'a str> {
    list(book, name).iter().map(|x| words(x, "id")).filter(|id| !id.is_empty()).collect()
}

fn look(book: &Value) -> Found {
    let mut f = Found::default();
    if book.get("currency").is_some_and(|c| c.as_str().is_none_or(|c| c.len() != 3 || !c.bytes().all(|b| b.is_ascii_uppercase()))) {
        f.wrong(format!("currency is {}, so the book shows in USD. Use a three-letter code such as EUR.", book["currency"]));
    }
    for name in ["accounts", "categories", "goals", "things", "trades", "plans"] {
        let mut seen = HashSet::new();
        for (i, x) in list(book, name).iter().enumerate() {
            let id = words(x, "id");
            if id.is_empty() {
                f.wrong(format!("The {} entry in {name} has no id, so it is left out.", looked::nth(i)));
            } else if !seen.insert(id) {
                f.wrong(format!("The id {id} is used twice in {name}: give each its own."));
            }
        }
    }
    for a in list(book, "accounts") {
        looked::one_of(a, "kind", &KINDS, &format!("Account {}", words(a, "id")), &mut f);
        cents(a, "opening", &format!("Account {}", words(a, "id")), &mut f);
    }
    for c in list(book, "categories") {
        cents(c, "budget", &format!("Category {}", words(c, "id")), &mut f);
    }
    let (accounts, categories) = (ids_of(book, "accounts"), ids_of(book, "categories"));
    for r in list(book, "rules") {
        let (m, c) = (words(r, "match"), words(r, "category"));
        if m.is_empty() || c.is_empty() {
            f.wrong(format!("The rule {r} needs a match and a category, so it is left out."));
        } else if !categories.contains(c) {
            f.wrong(format!("The rule for {} files under {c}, which is no category in the book.", quoted(m)));
        }
    }
    for g in list(book, "goals") {
        let who = format!("Goal {}", quoted(words(g, "name")));
        if g["target"].as_f64().is_none_or(|t| t <= 0.0) {
            f.wrong(format!("{who} has no target above zero, so it is left out."));
        }
        cents(g, "target", &who, &mut f);
        if let Some(by) = g["by"].as_str().filter(|b| !(b.len() == 7 && looked::is_day(&format!("{b}-01")))) {
            f.wrong(format!("{who}: by is {}, and has to be a month such as 2027-06.", quoted(by)));
        }
        if let Some(a) = g["account"].as_str().filter(|a| !a.is_empty() && !accounts.contains(a)) {
            f.wrong(format!("{who} fills from account {a}, which is not in the book."));
        }
    }
    for t in list(book, "things") {
        let who = format!("{} in things", quoted(words(t, "name")));
        let worth = list(t, "worth");
        if worth.is_empty() {
            f.wrong(format!("{who} has no worth on any day, so it is left out."));
        }
        for w in worth {
            if !looked::is_day(words(w, "on")) || w["amount"].as_f64().is_none_or(|a| a < 0.0) {
                f.wrong(format!("{who}: the worth {w} needs a day (2027-01-31) and an amount that is not below zero; what is owed has \"owe\":true."));
            }
        }
    }
    for t in list(book, "trades") {
        let who = format!("Trade {}", words(t, "id"));
        if !looked::is_day(words(t, "on")) || words(t, "symbol").is_empty() || t["shares"].as_f64().is_none_or(|s| s <= 0.0) || t["amount"].as_f64().is_none_or(|a| a < 0.0) {
            f.wrong(format!("{who} needs a day, a symbol, shares above zero and an amount, so it is left out. A sale has \"sold\":true, not a minus."));
        }
        cents(t, "amount", &who, &mut f);
    }
    for p in list(book, "plans") {
        if let Some(why) = plan(p) {
            f.wrong(format!("The buying rule {} is left out: {why}.", quoted(words(p, "name"))));
        }
    }
    f
}

/// Why Finance can't read a buying rule (plan.ts, `readPlans`).
fn plan(p: &Value) -> Option<String> {
    let num = |v: &Value| v.as_f64();
    let (buy, limit) = (num(&p["buy"]).unwrap_or(0.0), num(&p["limit"]).unwrap_or(0.0));
    if buy < 100.0 { return Some("buy has to be 100 cents or more".into()); }
    if limit < buy { return Some("limit can't be less than buy".into()); }
    match words(&p["of"], "kind") {
        "these" => {}
        "traded" if num(&p["of"]["most"]).is_some_and(|m| (1.0..=500.0).contains(&m)) => {}
        _ => return Some("of has to be traded with most from 1 to 500, or these with companies".into()),
    }
    let when = list(p, "when");
    if when.is_empty() { return Some("it has nothing in when".into()); }
    when.iter().find_map(|w| {
        let days = num(&w["days"]).is_some_and(|d| (1.0..=260.0).contains(&d));
        let ok = match words(w, "kind") {
            "moved" => days && num(&w["by"]).is_some_and(|b| b != 0.0 && b > -100.0 && b <= 1000.0),
            "edge" => days && w["high"].is_boolean(),
            "average" => days && w["above"].is_boolean(),
            "sales" | "monthly" => true,
            _ => false,
        };
        (!ok).then(|| format!("{w} in when is not a part Finance reads"))
    })
}

/// What only the person knows, and is no longer in the book.
fn gone(old: &Value, now: &Value, f: &mut Found) {
    for (name, what) in [("accounts", "account"), ("things", "thing owned or owed"), ("trades", "trade"), ("bets", "practice bet"), ("goals", "goal")] {
        let kept = ids_of(now, name);
        let lost: Vec<&str> = list(old, name).iter().map(|x| words(x, "id")).filter(|id| !id.is_empty() && !kept.contains(id)).collect();
        if !lost.is_empty() {
            f.open(format!("{} {what}{} no longer in the book: {}. Put back what you were not asked to take out.", lost.len(), if lost.len() == 1 { " is" } else { "s are" }, lost.iter().take(6).copied().collect::<Vec<_>>().join(", ")));
        }
    }
}

/// A year's rows, each by its column's name.
fn rows(text: &str) -> Vec<BTreeMap<String, String>> {
    let all = parse_csv(text);
    let Some(head) = all.first() else { return Vec::new() };
    let head: Vec<String> = head.iter().map(|h| h.trim().to_lowercase()).collect();
    all[1..].iter().filter(|r| r.iter().any(|c| !c.trim().is_empty())).map(|r| head.iter().cloned().zip(r.iter().map(|c| c.trim().to_owned())).collect()).collect()
}

fn look_year(text: &str, year: &str, book: Option<&Value>) -> Found {
    let mut f = Found::default();
    let all = parse_csv(text);
    let head: Vec<String> = all.first().map(|h| h.iter().map(|c| c.trim().to_lowercase()).collect()).unwrap_or_default();
    if let Some(missing) = ["id", "date", "account", "payee", "amount", "category"].iter().find(|c| !head.iter().any(|h| h == *c)) {
        f.wrong(format!("The first line has no {missing} column. It has to be id,date,account,payee,amount,category,memo,ref,splits,receipt."));
        return f;
    }
    for r in all.iter().skip(1).filter(|r| r.len() > head.len()) {
        f.wrong(format!("The row {} has {} cells and the first line {}: put a cell with a comma in quotes.", r[0], r.len(), head.len()));
    }
    let accounts = book.map(|b| ids_of(b, "accounts"));
    let categories = book.map(|b| ids_of(b, "categories"));
    let mut seen = HashSet::new();
    for r in rows(text) {
        let get = |c: &str| r.get(c).map_or("", String::as_str);
        let (id, date) = (get("id"), get("date"));
        let who = format!("Row {id} ({})", get("payee"));
        if id.is_empty() {
            f.wrong(format!("The row of {date}, {}, has no id.", get("payee")));
        } else if !seen.insert(id.to_owned()) {
            f.wrong(format!("The id {id} is used twice in {year}: give each row its own."));
        }
        if !looked::is_day(date) {
            f.wrong(format!("{who}: {} is not a day written YYYY-MM-DD, so the row is left out.", quoted(date)));
        } else if !date.starts_with(year) {
            f.wrong(format!("{who} is of {date}: it belongs in {}.csv.", &date[..4]));
        }
        let amount = get("amount").parse::<f64>().ok().filter(|a| a.is_finite());
        if amount.is_none() {
            f.wrong(format!("{who}: {} is not an amount such as -12.40, so the row is left out.", quoted(get("amount"))));
        }
        if accounts.as_ref().is_some_and(|a| !a.contains(get("account"))) {
            f.wrong(format!("{who}: account {} is not in the book.", quoted(get("account"))));
        }
        let category = get("category");
        if !category.is_empty() && categories.as_ref().is_some_and(|c| !c.contains(category)) {
            f.wrong(format!("{who} is filed under {}, which is no category in the book. Use one of its ids, or add it to the book.", quoted(category)));
        }
        let mut parts = 0.0;
        for part in get("splits").split(';').filter(|p| !p.trim().is_empty()) {
            match part.rsplit_once(':').and_then(|(c, a)| Some((c.trim(), a.trim().parse::<f64>().ok()?))) {
                Some((c, a)) => {
                    parts += a;
                    if categories.as_ref().is_some_and(|all| !all.contains(c)) {
                        f.wrong(format!("{who}: its part {} is under {}, which is no category in the book.", quoted(part), quoted(c)));
                    }
                }
                None => f.wrong(format!("{who}: the part {} is not written category:amount.", quoted(part))),
            }
        }
        if let Some(a) = amount && parts != 0.0 && (parts.signum() != a.signum() || parts.abs() > a.abs() + 0.004) {
            f.wrong(format!("{who}: its parts come to {}, and the payment is {}. They can't be more than it, and have its sign.", n(parts), n(a)));
        }
    }
    f
}

/// A date or amount that came from the bank and reads otherwise now, and rows that are gone.
fn banks_figures(before: &str, now: &str, f: &mut Found) {
    let now = rows(now);
    let mut lost = Vec::new();
    for old in rows(before) {
        let get = |r: &BTreeMap<String, String>, c: &str| r.get(c).cloned().unwrap_or_default();
        let id = get(&old, "id");
        let Some(new) = now.iter().find(|r| get(r, "id") == id) else {
            lost.push(id);
            continue;
        };
        for c in ["date", "amount"] {
            let (was, is) = (get(&old, c), get(new, c));
            if was == is || was.parse::<f64>().ok().zip(is.parse::<f64>().ok()).is_some_and(|(a, b)| (a - b).abs() < 0.001) {
                continue;
            }
            let says = format!("Row {id} ({}): its {c} was {was} and is now {is}.", get(&old, "payee"));
            // What came from the bank has the bank's own id.
            if get(&old, "ref").is_empty() { f.open(says) } else { f.wrong(format!("{says} The bank gave it: put it back.")) }
        }
    }
    if !lost.is_empty() {
        f.open(format!("{} no longer there: {}. Put back what you were not asked to take out.", if lost.len() == 1 { "1 row is".to_owned() } else { format!("{} rows are", lost.len()) }, lost.iter().take(6).cloned().collect::<Vec<_>>().join(", ")));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apps::looked::tests::{changed, example};
    use serde_json::json;

    const GUIDE: &str = include_str!("../../../../../docs/agent/money.md");

    fn year() -> &'static str {
        GUIDE.split_once("```csv\n").unwrap().1.split_once("```").unwrap().0
    }

    #[test]
    fn what_the_guide_shows_passes_but_for_what_it_leaves_out() {
        // The example is cut short: its goal's account is not among the accounts it shows.
        assert_eq!(look(&example(GUIDE)).wrong, ["Goal \"Holiday\" fills from account a2, which is not in the book."]);
        let found = look_year(year(), "2026", None);
        assert_eq!(found, Found::default());
        // The buying rule the guide gives.
        let rule = GUIDE.split_once("\n  `{\"id\":\"p1\"").map(|(_, r)| format!("{{\"id\":\"p1\"{}", r.split_once('`').unwrap().0)).unwrap();
        assert_eq!(plan(&serde_json::from_str(&rule).unwrap()), None);
    }

    #[test]
    fn a_book_that_loses_or_misfiles_is_told() {
        let book = json!({ "currency": "euro", "accounts": [{ "id": "a1", "kind": "current", "opening": 1250.5 }], "categories": [{ "id": "food", "budget": 45000 }],
            "rules": [{ "match": "shop", "category": "groceries" }], "goals": [{ "id": "g1", "name": "Trip", "target": 1000, "by": "June" }],
            "trades": [{ "id": "s1", "on": "2026-03-02", "symbol": "VTI", "shares": -2, "amount": 100 }],
            "plans": [{ "id": "p1", "name": "Dip", "of": { "kind": "traded", "most": 500 }, "when": [{ "kind": "dropped", "by": -8 }], "buy": 20000, "limit": 100_000 }] });
        let all = look(&book).wrong.join("\n");
        for part in ["shows in USD", "kind can't be \"current\"", "1250.5 is written 125050", "under groceries, which is no category", "by is \"June\"", "Trade s1 needs", "rule \"Dip\" is left out"] {
            assert!(all.contains(part), "{part}\n{all}");
        }
        let (before, now) = (json!({ "trades": [{ "id": "s1", "on": "2026-03-02", "symbol": "VTI", "shares": 2, "amount": 100 }] }).to_string(), json!({ "trades": [] }).to_string());
        assert!(after_change(&changed("money/Home/Home.json", Some(&before), &now)).unwrap().contains("1 trade is no longer in the book: s1"));
    }

    #[test]
    fn a_year_keeps_the_banks_figures() {
        let book = json!({ "accounts": [{ "id": "a1" }], "categories": [{ "id": "groceries" }, { "id": "salary" }, { "id": "eating-out" }] });
        assert_eq!(look_year(year(), "2026", Some(&book)), Found::default());
        let now = year().replace("3000.00", "3100.00").replace("-30.00", "-130.00").replace("t2,2026-03-02", "t2,2025-03-02").replace(",groceries,milk and bread", ",food,milk, bread and eggs");
        let mut f = look_year(&now, "2026", Some(&book));
        banks_figures(year(), &now, &mut f);
        let all = f.wrong.join("\n");
        for part in ["its amount was 3000.00 and is now 3100.00. The bank gave it", "its parts come to -130", "belongs in 2025.csv", "filed under \"food\"", "11 cells"] {
            assert!(all.contains(part), "{part}\n{all}");
        }
        assert!(f.open[0].contains("its date was 2026-03-02"), "{f:?}");
    }
}
