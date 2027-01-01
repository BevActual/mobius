//! The balances and the bills of the books in Finance, as far as a watch needs them. The window works out the rest
//! (`money-logic.ts`); the files are `money/<folder>/<book>.json` and a CSV a year in `<book> files/`.
use std::collections::BTreeMap;
use std::path::Path;

use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Txn {
    pub id: String,
    pub date: String,
    pub account: String,
    pub payee: String,
    /// Cents; money out is negative.
    pub amount: i64,
}

#[derive(Debug, Clone)]
pub struct Book {
    /// Its path in the workspace.
    pub path: String,
    pub currency: String,
    /// Id, name, and the balance before the first transaction.
    pub accounts: Vec<(String, String, i64)>,
    /// By date.
    pub txns: Vec<Txn>,
}

/// An amount as the book's own currency is written, short: `$1,240`, `$15.49`.
pub fn money(cents: i64, currency: &str) -> String {
    let sign = match currency { "USD" | "" => "$", "EUR" => "€", "GBP" => "£", "JPY" => "¥", "INR" => "₹", _ => "" };
    let (whole, part) = (cents.unsigned_abs() / 100, cents.unsigned_abs() % 100);
    let digits = whole.to_string();
    let mut grouped = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 { grouped.push(','); }
        grouped.push(c);
    }
    let part = if part == 0 { String::new() } else { format!(".{part:02}") };
    format!("{}{sign}{grouped}{part}{}", if cents < 0 { "-" } else { "" }, if sign.is_empty() { format!(" {currency}") } else { String::new() })
}

/// Decimal text as cents, without going through a fraction a computer can't hold.
fn cents(text: &str) -> Option<i64> {
    let t = text.trim();
    let (minus, t) = t.strip_prefix('-').map_or((false, t), |r| (true, r));
    let (whole, part) = t.split_once('.').unwrap_or((t, ""));
    let n = whole.parse::<i64>().ok()?.checked_mul(100)? + format!("{:0<2}", part.get(..2).unwrap_or(part)).parse::<i64>().ok()?;
    Some(if minus { -n } else { n })
}

fn txns(csv: &str) -> Vec<Txn> {
    let rows = mobius_workspace::sheets::parse_csv(csv);
    let Some(head) = rows.first() else { return Vec::new() };
    let at = |name: &str| head.iter().position(|h| h.trim().eq_ignore_ascii_case(name));
    let (Some(id), Some(date), Some(account), Some(payee), Some(amount)) = (at("id"), at("date"), at("account"), at("payee"), at("amount")) else { return Vec::new() };
    let get = |r: &[String], i: usize| r.get(i).map(|c| c.trim().to_owned()).unwrap_or_default();
    rows.iter().skip(1).filter_map(|r| Some(Txn { id: get(r, id), date: get(r, date), account: get(r, account), payee: get(r, payee), amount: cents(&get(r, amount))? })).filter(|t| !t.id.is_empty()).collect()
}

/// Every book in the workspace. One that can't be read is left out.
pub fn books(workspace: &Path) -> Vec<Book> {
    let mut out = Vec::new();
    let folders = |dir: &Path| std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).collect::<Vec<_>>();
    for folder in folders(&workspace.join("money")) {
        for file in folders(&folder).into_iter().filter(|f| f.extension().is_some_and(|e| e == "json")) {
            let Some(raw) = std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) else { continue };
            let accounts = raw["accounts"].as_array().into_iter().flatten().filter_map(|a| Some((a["id"].as_str()?.to_owned(), a["name"].as_str().unwrap_or_default().to_owned(), a["opening"].as_f64().unwrap_or(0.0).round() as i64))).collect();
            let beside = file.with_file_name(format!("{} files", file.file_stem().unwrap_or_default().to_string_lossy()));
            let mut all: Vec<Txn> = folders(&beside).into_iter().filter(|f| f.extension().is_some_and(|e| e == "csv")).filter_map(|f| std::fs::read_to_string(f).ok()).flat_map(|t| txns(&t)).collect();
            all.sort_by(|a, b| a.date.cmp(&b.date));
            let path = file.strip_prefix(workspace).unwrap_or(&file).components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/");
            out.push(Book { path, currency: raw["currency"].as_str().unwrap_or("USD").to_owned(), accounts, txns: all });
        }
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    out
}

impl Book {
    pub fn balance(&self, account: &str) -> Option<i64> {
        let opening = self.accounts.iter().find(|a| a.0 == account)?.2;
        Some(opening + self.txns.iter().filter(|t| t.account == account).map(|t| t.amount).sum::<i64>())
    }

    /// Bills that went up: a payee that took the same twice running (within one in a hundred) and then more. Each is the
    /// charge that did it, and what it was before.
    pub fn rises(&self, payee: &str) -> Vec<(Txn, i64)> {
        let wanted = payee.to_lowercase();
        let mut by: BTreeMap<String, Vec<&Txn>> = BTreeMap::new();
        for t in self.txns.iter().filter(|t| t.amount < 0 && t.payee.to_lowercase().contains(&wanted)) {
            by.entry(key(&t.payee)).or_default().push(t);
        }
        let near = |a: i64, b: i64| (a - b).abs() * 100 <= b.abs();
        by.values().flat_map(|all| all.windows(3)).filter(|w| near(w[0].amount, w[1].amount) && !near(w[2].amount, w[1].amount) && w[2].amount < w[1].amount).map(|w| (w[2].clone(), w[1].amount)).collect()
    }
}

/// A payee without the numbers a bank adds to it.
fn key(payee: &str) -> String {
    payee.to_lowercase().split(|c: char| !c.is_alphabetic()).filter(|w| w.len() > 1).collect::<Vec<_>>().join(" ")
}
