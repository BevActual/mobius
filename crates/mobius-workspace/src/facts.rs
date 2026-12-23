//! Mobius checking the facts in what it wrote against themselves (docs/design/agent-skills.md, item 5): a date given
//! with the wrong day of the week, a total row that is not the sum of the rows above it, shares that do not add up to
//! 100%, sums and "12 of 40 (25%)" that are wrong, one amount named two ways, and a person's name spelled two ways.
//! Pure text and numbers, no model: what it finds is certain enough to fix without asking.
use chrono::{Datelike, NaiveDate, Weekday};
use serde_json::{Value, json};

#[derive(Debug, Clone, PartialEq)]
pub struct Fact {
    pub line: usize,
    pub kind: &'static str,
    /// Certain to be wrong, rather than worth a look.
    pub wrong: bool,
    pub said: String,
}

const DAYS: [(&str, Weekday); 14] = [
    ("monday", Weekday::Mon), ("tuesday", Weekday::Tue), ("wednesday", Weekday::Wed), ("thursday", Weekday::Thu), ("friday", Weekday::Fri), ("saturday", Weekday::Sat), ("sunday", Weekday::Sun),
    ("mon", Weekday::Mon), ("tue", Weekday::Tue), ("wed", Weekday::Wed), ("thu", Weekday::Thu), ("fri", Weekday::Fri), ("sat", Weekday::Sat), ("sun", Weekday::Sun),
];
const MONTHS: [&str; 12] = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

fn month(word: &str) -> Option<u32> {
    let w = word.to_lowercase();
    let w = w.trim_end_matches('.');
    if w.len() < 3 {
        return None;
    }
    let full = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
    (0..12).find(|&i| full[i].starts_with(w) && w.starts_with(MONTHS[i]) || (w == "sept" && i == 8)).map(|i| i as u32 + 1)
}

fn day_name(word: &str) -> Option<Weekday> {
    let w = word.to_lowercase();
    let w = w.trim_end_matches(['.', ',']);
    DAYS.iter().find(|(n, _)| *n == w).map(|(_, d)| *d)
}

fn day_number(word: &str) -> Option<u32> {
    let w = word.trim_end_matches([',', '.']);
    let w = w.trim_end_matches("st").trim_end_matches("nd").trim_end_matches("rd").trim_end_matches("th");
    w.parse::<u32>().ok().filter(|d| (1..=31).contains(d))
}

fn year(word: &str) -> Option<i32> {
    word.trim_end_matches([',', '.', ')', ';', '?', '!', ':']).parse::<i32>().ok().filter(|y| (1900..=2200).contains(y))
}

fn weekday_name(d: Weekday) -> &'static str {
    match d {
        Weekday::Mon => "Monday",
        Weekday::Tue => "Tuesday",
        Weekday::Wed => "Wednesday",
        Weekday::Thu => "Thursday",
        Weekday::Fri => "Friday",
        Weekday::Sat => "Saturday",
        Weekday::Sun => "Sunday",
    }
}

/// Words of a line, split on spaces, with punctuation kept on them.
fn words(line: &str) -> Vec<&str> {
    line.split(char::is_whitespace).filter(|w| !w.is_empty()).collect()
}

/// "Monday 15 March 2027", "Mon, March 15, 2027", "Tuesday the 3rd of June": a weekday that does not fall on its date.
/// Without a year, the year most written in the text, else `this_year`.
fn weekdays(lines: &[&str], this_year: i32, out: &mut Vec<Fact>) {
    let mut years: Vec<i32> = lines.iter().flat_map(|l| words(l).into_iter().filter_map(year)).collect();
    years.sort_unstable();
    let common = years.chunk_by(|a, b| a == b).max_by_key(|g| g.len()).and_then(|g| g.first().copied()).unwrap_or(this_year);
    for (n, line) in lines.iter().enumerate() {
        let w = words(line);
        for i in 0..w.len() {
            let Some(wd) = day_name(w[i]) else { continue };
            // Within the next few words: a day and a month, either way round, maybe "the" and "of", then maybe a year.
            let rest: Vec<&str> = w.iter().skip(i + 1).take(6).copied().filter(|x| !matches!(x.to_lowercase().as_str(), "the" | "of" | ",")).collect();
            let (d, m, y_at) = match (rest.first().and_then(|x| day_number(x)), rest.first().and_then(|x| month(x)), rest.get(1).and_then(|x| day_number(x)), rest.get(1).and_then(|x| month(x))) {
                (Some(d), _, _, Some(m)) => (d, m, 2),
                (_, Some(m), Some(d), _) => (d, m, 2),
                _ => continue,
            };
            let y = rest.get(y_at).and_then(|x| year(x)).unwrap_or(common);
            let Some(date) = NaiveDate::from_ymd_opt(y, m, d) else {
                out.push(Fact { line: n + 1, kind: "no-such-date", wrong: true, said: format!("{} {d} has no such day ({} {y}).", MONTHS[m as usize - 1].to_uppercase(), weekday_name(wd)) });
                continue;
            };
            if date.weekday() != wd {
                out.push(Fact { line: n + 1, kind: "wrong-weekday", wrong: true, said: format!("{} is a {}, not a {}.", date.format("%-d %B %Y"), weekday_name(date.weekday()), weekday_name(wd)) });
            }
        }
    }
}

/// A number as written: `1,234.5`, `€12k`, `45%`, `(12)` for minus. None when the cell is not one number.
pub fn number(cell: &str) -> Option<f64> {
    let t = cell.trim().trim_matches('*').trim();
    if t.is_empty() {
        return None;
    }
    let (neg, t) = match t.strip_prefix('(').and_then(|r| r.strip_suffix(')')) {
        Some(inner) => (true, inner),
        None => (t.starts_with('-') || t.starts_with('−'), t.trim_start_matches(['-', '−'])),
    };
    let t = t.trim_start_matches(['$', '€', '£', '¥']).trim();
    let (t, times) = if let Some(r) = t.strip_suffix(['k', 'K']) { (r, 1_000.0) } else if let Some(r) = t.strip_suffix('m').or_else(|| t.strip_suffix('M')) { (r, 1_000_000.0) } else { (t, 1.0) };
    let t = t.trim_end_matches('%').trim();
    if t.is_empty() || !t.chars().all(|c| c.is_ascii_digit() || c == ',' || c == '.') || !t.chars().any(|c| c.is_ascii_digit()) {
        return None;
    }
    let v: f64 = t.replace(',', "").parse().ok()?;
    Some(if neg { -v } else { v } * times)
}

fn decimals(cell: &str) -> usize {
    cell.trim().trim_end_matches(['%', 'k', 'K', 'm', 'M']).rsplit_once('.').map_or(0, |(_, d)| d.chars().take_while(char::is_ascii_digit).count())
}

fn cells(line: &str) -> Vec<String> {
    let t = line.trim();
    let t = t.strip_prefix('|').unwrap_or(t);
    let t = t.strip_suffix('|').unwrap_or(t);
    t.split('|').map(|c| c.trim().to_owned()).collect()
}

fn is_rule(line: &str) -> bool {
    let t = line.trim().trim_matches('|');
    !t.is_empty() && t.split('|').all(|c| {
        let c = c.trim();
        c.len() >= 3 && c.trim_matches(':').chars().all(|x| x == '-')
    })
}

fn close(a: f64, b: f64, places: usize) -> bool {
    let tolerance = 0.5 * 10f64.powi(-(i32::try_from(places).unwrap_or(0))) + 1e-9;
    (a - b).abs() <= tolerance.max((a.abs().max(b.abs())) * 1e-9)
}

fn show(v: f64) -> String {
    if (v - v.round()).abs() < 1e-9 { format!("{}", v.round() as i64) } else { format!("{:.2}", v).trim_end_matches('0').to_owned() }
}

/// Markdown tables: a total row that is not the sum of the rows since the last total, and a column of shares that
/// does not come to 100%.
fn tables(lines: &[&str], out: &mut Vec<Fact>) {
    let mut i = 0;
    while i + 1 < lines.len() {
        if !(lines[i].contains('|') && is_rule(lines[i + 1])) {
            i += 1;
            continue;
        }
        let head = cells(lines[i]);
        let start = i + 2;
        let mut end = start;
        while end < lines.len() && lines[end].contains('|') && !lines[end].trim().is_empty() {
            end += 1;
        }
        let rows: Vec<(usize, Vec<String>)> = (start..end).map(|r| (r, cells(lines[r]))).collect();
        let is_total = |row: &[String]| row.first().is_some_and(|c| {
            let c = c.trim_matches('*').trim().to_lowercase();
            c == "total" || c == "sum" || c == "subtotal" || c == "grand total" || c.starts_with("total ")
        });
        for col in 1..head.len() {
            let mut since: Vec<(f64, usize)> = Vec::new();
            for (r, row) in &rows {
                let Some(cell) = row.get(col) else { continue };
                if is_total(row) {
                    if let Some(v) = number(cell)
                        && since.len() >= 2
                    {
                        let sum: f64 = since.iter().map(|(x, _)| x).sum();
                        let places = since.iter().map(|(_, d)| *d).chain([decimals(cell)]).max().unwrap_or(0);
                        if !close(sum, v, places) {
                            out.push(Fact { line: r + 1, kind: "wrong-total", wrong: true, said: format!("The {} under “{}” says {} but the rows above it add up to {}.", row[0].trim_matches('*').trim(), head[col].trim_matches('*').trim(), cell.trim(), show(sum)) });
                        }
                    }
                    since.clear();
                } else if let Some(v) = number(cell) {
                    since.push((v, decimals(cell)));
                }
            }
            // A column of shares, all written with %, without a total row.
            let shares: Vec<f64> = rows.iter().filter(|(_, row)| !is_total(row)).filter_map(|(_, row)| row.get(col)).filter(|c| c.trim().ends_with('%')).filter_map(|c| number(c)).collect();
            let all_pct = rows.iter().filter(|(_, row)| !is_total(row)).all(|(_, row)| row.get(col).is_some_and(|c| c.trim().ends_with('%') || c.trim().is_empty()));
            if all_pct && shares.len() >= 3 {
                let sum: f64 = shares.iter().sum();
                if (85.0..=115.0).contains(&sum) && (sum - 100.0).abs() > 1.0 {
                    out.push(Fact { line: start + 1, kind: "shares", wrong: false, said: format!("The shares under “{}” add up to {}%, not 100%.", head[col].trim_matches('*').trim(), show(sum)) });
                }
            }
        }
        i = end;
    }
}

/// "3 + 4 = 8", "12 × 3 = 36", "12 of 40 (25%)": sums and shares written out that are wrong.
fn arithmetic(lines: &[&str], out: &mut Vec<Fact>) {
    for (n, line) in lines.iter().enumerate() {
        let w = words(line);
        for i in 0..w.len() {
            // a op b = c
            if i + 4 < w.len() && w[i + 3] == "=" {
                let (a, op, b, c) = (number(w[i]), w[i + 1], number(w[i + 2]), number(w[i + 4].trim_end_matches(['.', ',', ';', ')'])));
                if let (Some(a), Some(b), Some(c)) = (a, b, c) {
                    let got = match op {
                        "+" => Some(a + b),
                        "-" | "−" | "–" => Some(a - b),
                        "x" | "×" | "*" => Some(a * b),
                        "/" | "÷" => (b != 0.0).then(|| a / b),
                        _ => None,
                    };
                    let places = decimals(w[i + 4]).max(decimals(w[i])).max(decimals(w[i + 2]));
                    if let Some(got) = got
                        && !close(got, c, places)
                    {
                        out.push(Fact { line: n + 1, kind: "wrong-sum", wrong: true, said: format!("{} {op} {} is {}, not {}.", w[i], w[i + 2], show(got), w[i + 4].trim_end_matches(['.', ',', ';', ')'])) });
                    }
                }
            }
            // a of b (p%)
            if i + 3 < w.len() && w[i + 1].eq_ignore_ascii_case("of") && w[i + 3].starts_with('(') && w[i + 3].contains('%') {
                let p = w[i + 3].trim_start_matches('(').trim_end_matches([')', ',', '.', ';']);
                if let (Some(a), Some(b), Some(p)) = (number(w[i]), number(w[i + 2]), number(p))
                    && b > 0.0
                {
                    let got = a / b * 100.0;
                    // Rounded either way to the places written, or to a whole per cent.
                    let places = decimals(w[i + 3].trim_start_matches('(').trim_end_matches([')', ',', '.', ';']));
                    if !close(got, p, places) && (got - p).abs() >= 1.0 {
                        out.push(Fact { line: n + 1, kind: "wrong-share", wrong: true, said: format!("{} of {} is {}%, not {}%.", w[i], w[i + 2], show((got * 10.0).round() / 10.0), show(p)) });
                    }
                }
            }
        }
    }
}

/// One amount given two values: "budget of €12,000" and later "budget: €15,000".
fn amounts(lines: &[&str], out: &mut Vec<Fact>) {
    const SKIP: [&str; 12] = ["of", "is", "was", "at", "to", "be", "a", "an", "the", "about", "around", "approximately"];
    let mut seen: Vec<(String, String, f64, usize)> = Vec::new();
    for (n, line) in lines.iter().enumerate() {
        if line.contains('|') {
            continue;
        }
        let w = words(line);
        for i in 0..w.len() {
            let raw = w[i].trim_end_matches([',', '.', ';', ')']);
            let money = raw.starts_with(['$', '€', '£', '¥']);
            if !money {
                continue;
            }
            let Some(v) = number(raw) else { continue };
            let mut j = i;
            let mut name = None;
            while j > 0 {
                j -= 1;
                let k = w[j].trim_end_matches([':', ',']).to_lowercase();
                if SKIP.contains(&k.as_str()) || k.is_empty() {
                    continue;
                }
                if k.chars().all(char::is_alphabetic) && k.len() >= 4 {
                    name = Some(k);
                }
                break;
            }
            let Some(name) = name else { continue };
            if let Some((_, other, _, at)) = seen.iter().find(|(k, s, x, _)| *k == name && (x - v).abs() > 1e-9 && s.chars().next() == raw.chars().next()) {
                out.push(Fact { line: n + 1, kind: "two-amounts", wrong: false, said: format!("The {name} is {raw} here but {other} on line {at}.") });
            } else {
                seen.push((name, raw.to_owned(), v, n + 1));
            }
        }
    }
}

pub(crate) fn edits(a: &str, b: &str) -> usize {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for i in 1..=a.len() {
        let mut prev = row[0];
        row[0] = i;
        for j in 1..=b.len() {
            let here = row[j];
            row[j] = (row[j] + 1).min(row[j - 1] + 1).min(prev + usize::from(a[i - 1] != b[j - 1]));
            prev = here;
        }
    }
    row[b.len()]
}

/// A person's full name (two capitalised words) written two ways that differ by a letter or two.
fn names(lines: &[&str], out: &mut Vec<Fact>) {
    let mut found: Vec<(String, usize)> = Vec::new();
    for (n, line) in lines.iter().enumerate() {
        let w = words(line);
        for pair in w.windows(2) {
            let clean = |s: &str| s.trim_matches(|c: char| !c.is_alphabetic()).to_owned();
            let (a, b) = (clean(pair[0]), clean(pair[1]));
            let capital = |s: &str| s.chars().next().is_some_and(char::is_uppercase) && s.chars().skip(1).all(char::is_lowercase) && s.chars().count() >= 3;
            if capital(&a) && capital(&b) && day_name(&a).is_none() && month(&a).is_none() && month(&b).is_none() && !pair[0].ends_with(['.', ',', ':']) {
                let full = format!("{a} {b}");
                if !found.iter().any(|(f, _)| *f == full) {
                    found.push((full, n + 1));
                }
            }
        }
    }
    let mut told = 0;
    for (i, (a, la)) in found.iter().enumerate() {
        for (b, lb) in found.iter().skip(i + 1) {
            let (fa, sa) = a.split_once(' ').unwrap_or((a, ""));
            let (fb, sb) = b.split_once(' ').unwrap_or((b, ""));
            let d = edits(a, b);
            // Same surname and a first name a letter or two off, or the other way round.
            let near = (sa == sb && (1..=2).contains(&edits(fa, fb)) && fa.len() >= 4) || (fa == fb && (1..=2).contains(&edits(sa, sb)) && sa.len() >= 5);
            if near && d <= 2 && told < 5 {
                told += 1;
                out.push(Fact { line: *lb, kind: "two-spellings", wrong: false, said: format!("“{b}” here, but “{a}” on line {la}: the same person spelled two ways?") });
            }
        }
    }
}

/// Every check on a text.
pub fn check(text: &str, this_year: i32) -> Vec<Fact> {
    let lines: Vec<&str> = text.lines().collect();
    let mut out = Vec::new();
    weekdays(&lines, this_year, &mut out);
    tables(&lines, &mut out);
    arithmetic(&lines, &mut out);
    amounts(&lines, &mut out);
    names(&lines, &mut out);
    out.sort_by_key(|f| f.line);
    out
}

pub const FACTS: &str = "facts.check";
pub const CALC: &str = "facts.calc";

pub fn is_facts_tool(name: &str) -> bool {
    name == FACTS || name == CALC
}

pub fn tool_descriptions() -> Vec<Value> {
    vec![json!({ "name": FACTS, "capability": "files.read", "resource_arg": "path",
        "description": "Check the facts in a document, deck, note or draft against themselves: dates given with the wrong day of the week, total rows that are not the sum of their table, shares that do not add up to 100%, sums and \"12 of 40 (25%)\" that are wrong, one amount given two values, a person's name spelled two ways. Use it before you hand over anything with dates, numbers or names you wrote or changed, and fix what it finds. Give a file (path) or the text itself (text).",
        "input_schema": { "type": "object", "properties": {
            "path": { "type": "string", "description": "A text file in the workspace, such as docs/Work/Plan.md or slides/Team/Offsite.md." },
            "text": { "type": "string", "description": "Instead of a file: the text to check, such as a mail draft." } } } }),
    json!({ "name": CALC, "capability": "files.read",
        "description": "Work numbers and dates out exactly instead of in your head, with spreadsheet formulas: arithmetic, percentages, SUM/AVERAGE/MEDIAN/STDEV, ROUND, dates (DATE, DAYS, EDATE, EOMONTH, WEEKDAY, NETWORKDAYS and WORKDAY with holidays), loans and returns (PMT, PV, FV, NPER, NPV, IRR), text and lookups. Give one or more formulas; a table (rows of cells, first row A1) lets them refer to cells such as SUM(B2:B9). Use it for any sum, share, date difference, deadline or payment you are going to tell the person.",
        "input_schema": { "type": "object", "required": ["formulas"], "properties": {
            "formulas": { "type": "array", "items": { "type": "string" }, "description": "Formulas, with or without '=', such as \"=PMT(5%/12, 360, -300000)\" or \"NETWORKDAYS(DATE(2027,1,4), DATE(2027,3,31))\"." },
            "table": { "type": "array", "items": { "type": "array", "items": { "type": ["string", "number", "boolean", "null"] } }, "description": "Optional rows of cells the formulas can refer to, the first row being row 1 (A1, B1...). Cells may be formulas themselves." } } } })]
}

fn this_year() -> i32 {
    chrono::Local::now().year()
}

/// Whether a formula refers to cells (B2:B9), leaving out words in quotes and functions such as LOG10(.
fn names_cells(formula: &str) -> bool {
    let bare: String = formula.split('"').step_by(2).collect::<Vec<_>>().join(" ");
    let mut rest = bare.as_str();
    while let Some(at) = rest.find(|c: char| c.is_ascii_alphanumeric() || c == '_') {
        rest = &rest[at..];
        let end = rest.find(|c: char| !(c.is_ascii_alphanumeric() || c == '_')).unwrap_or(rest.len());
        let (word, after) = rest.split_at(end);
        let letters = word.chars().take_while(char::is_ascii_alphabetic).count();
        if (1..=3).contains(&letters) && word.len() > letters && word[letters..].chars().all(|c| c.is_ascii_digit()) && !after.trim_start().starts_with('(') {
            return true;
        }
        rest = after;
    }
    false
}

/// `facts.calc`: formulas worked out by the Sheets engine, so a number Mobius says is a number it computed.
pub fn calc(args: &Value) -> Result<String, String> {
    let formulas: Vec<&str> = match args.get("formulas") {
        Some(Value::Array(a)) => a.iter().filter_map(Value::as_str).collect(),
        Some(Value::String(s)) => vec![s.as_str()],
        _ => Vec::new(),
    };
    if formulas.is_empty() {
        return Err("give one or more formulas".into());
    }
    if formulas.len() > 50 {
        return Err("give at most 50 formulas at a time".into());
    }
    let cell = |v: &Value| match v {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    };
    let table: Vec<Vec<String>> = args.get("table").and_then(Value::as_array).map(|rows| rows.iter().map(|r| r.as_array().map(|r| r.iter().map(cell).collect()).unwrap_or_default()).collect()).unwrap_or_default();
    if table.len() > 5000 || table.iter().any(|r| r.len() > 200) {
        return Err("that table is too big to work out here; put it in a sheet and use sheets.analyze".into());
    }
    if table.is_empty()
        && let Some(f) = formulas.iter().find(|f| names_cells(f))
    {
        return Err(format!("{f} refers to cells, and no table was given: give the rows as table, or write the numbers in the formula. For a workbook in Sheets, use sheets.analyze"));
    }
    let mut book = crate::formula::Book::new();
    book.insert("Data", table.as_slice());
    let mut c = crate::formula::Calc::new(&book);
    let mut lines = Vec::new();
    let results: Vec<Value> = formulas
        .iter()
        .map(|f| {
            let v = c.formula("Data", f);
            let shown = v.show();
            let mut out = json!({ "formula": f.trim(), "value": shown });
            match &v {
                crate::formula::Val::Err(e) => out["error"] = json!(match *e {
                    "#NAME?" => "a function or name it does not know",
                    "#DIV/0!" => "a division by zero",
                    "#NUM!" => "no answer for these numbers",
                    "#REF!" => "a cell that is not in the table",
                    "#CYCLE!" => "cells that refer to each other in a circle",
                    _ => "a value of the wrong kind, or a formula it cannot read",
                }),
                crate::formula::Val::Num(n) => {
                    out["number"] = json!(n);
                    // A date: a function whose answer is a day, shown as one too.
                    let upper = f.to_ascii_uppercase();
                    if ["DATE(", "EDATE(", "EOMONTH(", "WORKDAY(", "TODAY("].iter().any(|d| upper.trim_start_matches('=').trim_start().starts_with(d)) && (1.0..2_958_466.0).contains(n) {
                        let (y, m, d) = crate::formula::civil_from_serial(n.floor() as i64);
                        if let Some(day) = chrono::NaiveDate::from_ymd_opt(y as i32, m as u32, d as u32) {
                            out["date"] = json!(day.format("%A %-d %B %Y").to_string());
                        }
                    }
                }
                _ => {}
            }
            lines.push(format!("{} = {}", f.trim().trim_start_matches('='), out.get("date").and_then(Value::as_str).map_or(shown.clone(), |d| d.to_owned())));
            out
        })
        .collect();
    Ok(json!({ "text": lines.join("\n"), "results": results }).to_string())
}

/// The tool. `root` is the workspace.
pub fn run(root: &std::path::Path, args: &Value) -> Result<String, String> {
    let text = match (args.get("text").and_then(Value::as_str), args.get("path").and_then(Value::as_str)) {
        (Some(t), _) => t.to_owned(),
        (None, Some(p)) => {
            let p = p.trim().replace('\\', "/");
            if p.split('/').any(|x| x == ".." || x.is_empty()) {
                return Err("that is not a file in the workspace".into());
            }
            let file = root.join(&p);
            if std::fs::metadata(&file).map_err(|_| format!("there is no file {p}"))?.len() > 1024 * 1024 {
                return Err("that file is too big to check here".into());
            }
            std::fs::read_to_string(&file).map_err(|_| format!("{p} is not a text file"))?
        }
        (None, None) => return Err("give a path or the text to check".into()),
    };
    let found = check(&text, this_year());
    let wrong = found.iter().filter(|f| f.wrong).count();
    let summary = if found.is_empty() { "No dates, sums or names that disagree.".to_owned() } else { format!("{wrong} thing{} wrong and {} worth a look.", if wrong == 1 { "" } else { "s" }, found.len() - wrong) };
    Ok(json!({ "text": summary, "found": found.iter().map(|f| json!({ "line": f.line, "kind": f.kind, "wrong": f.wrong, "said": f.said })).collect::<Vec<_>>() }).to_string())
}

/// A draft message (mail, chat) Mobius wrote: what is certainly wrong in it, with what to do about it.
pub fn in_draft(text: &str) -> Option<String> {
    let wrong: Vec<Fact> = check(text, this_year()).into_iter().filter(|f| f.wrong).collect();
    if wrong.is_empty() {
        return None;
    }
    let lines: Vec<String> = wrong.iter().take(6).map(|f| f.said.clone()).collect();
    Some(format!("Mobius checked the numbers and dates in the draft and {} wrong: {} Fix the draft now, before you tell the person it is ready.", if wrong.len() == 1 { "one is".to_owned() } else { format!("{} are", wrong.len()) }, lines.join(" ")))
}

/// After a write to a text the person reads (docs, notes, slides, wiki, research): what is certainly wrong in what the
/// change added, as a line for its result. Only facts that were not there before are told.
pub fn after_change(rel: &str, before: Option<&str>, now: &str) -> Option<String> {
    let rel = rel.replace('\\', "/");
    let watched = ["docs/", "notes/", "slides/", "wiki/", "research/", "publish/"].iter().any(|p| rel.starts_with(p)) && rel.ends_with(".md");
    if !watched {
        return None;
    }
    let year = this_year();
    let had: Vec<String> = before.map(|b| check(b, year).into_iter().map(|f| f.said).collect()).unwrap_or_default();
    let new: Vec<Fact> = check(now, year).into_iter().filter(|f| f.wrong && !had.contains(&f.said)).collect();
    if new.is_empty() {
        return None;
    }
    let lines: Vec<String> = new.iter().take(6).map(|f| format!("- line {}: {}", f.line, f.said)).collect();
    Some(format!("\n\nFact check (Mobius checked the numbers and dates): {} thing{} in this change {} wrong:\n{}\nFix {} now, before you tell the person it is done.", new.len(), if new.len() == 1 { "" } else { "s" }, if new.len() == 1 { "is" } else { "are" }, lines.join("\n"), if new.len() == 1 { "it" } else { "them" }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kinds(text: &str) -> Vec<&'static str> {
        check(text, 2027).into_iter().map(|f| f.kind).collect()
    }

    #[test]
    fn a_weekday_must_fall_on_its_date() {
        assert!(kinds("Kick-off is Monday 15 March 2027, lunch Tuesday 16 March.").is_empty());
        assert_eq!(kinds("Kick-off is Friday 15 March 2027."), vec!["wrong-weekday"]);
        assert_eq!(check("Kick-off is Friday 15 March 2027.", 2027)[0].said, "15 March 2027 is a Monday, not a Friday.");
        assert_eq!(kinds("Kick-off is Fri, March 15, 2027."), vec!["wrong-weekday"]);
        assert_eq!(kinds("Kick-off is Tuesday the 15th of March"), vec!["wrong-weekday"], "no year: this year's");
        assert!(kinds("Written in 2026. Flights land Mon 16 Mar.").is_empty(), "no year: the year the text gives most");
        assert_eq!(kinds("Meet on Wednesday 31 June 2027"), vec!["no-such-date"]);
        assert!(kinds("Monday 15 people came").is_empty());
    }

    #[test]
    fn totals_and_shares_must_add_up() {
        let t = "| Item | Cost | Share |\n|---|---|---|\n| Flights | €1,200 | 40% |\n| Hotel | €900.50 | 30% |\n| Food | €400 | 20% |\n| **Total** | **€2,400** | |\n";
        let found = check(t, 2027);
        assert_eq!(found.iter().map(|f| f.kind).collect::<Vec<_>>(), vec!["shares", "wrong-total"], "{found:?}");
        assert!(found[1].said.contains("add up to 2500.5"), "{}", found[1].said);
        let right = "| Item | Cost |\n|---|---|\n| A | 1.25 |\n| B | 2.5 |\n| Total | 3.75 |\n";
        assert!(kinds(right).is_empty());
        let rounded = "| Item | Share |\n|---|---|\n| A | 33.3% |\n| B | 33.3% |\n| C | 33.3% |\n";
        assert!(kinds(rounded).is_empty(), "99.9% is rounding");
    }

    #[test]
    fn sums_and_shares_written_out_must_be_right() {
        assert_eq!(kinds("So 3 + 4 = 8 people."), vec!["wrong-sum"]);
        assert!(kinds("So 3 + 4 = 7 people, and 2.5 x 4 = 10.").is_empty());
        assert_eq!(kinds("Of those, 12 of 40 (25%) said yes."), vec!["wrong-share"]);
        assert!(kinds("Of those, 12 of 40 (30%) said yes, 1 of 3 (33%) no.").is_empty());
    }

    #[test]
    fn one_amount_has_one_value_and_one_person_one_spelling() {
        assert_eq!(kinds("The budget is €12,000.\nLater: a budget of €15,000 was agreed."), vec!["two-amounts"]);
        assert!(kinds("The budget is €12,000 and the deposit €2,000.").is_empty());
        assert_eq!(kinds("Andrea Rossi leads.\nAsk Andria Rossi about rooms."), vec!["two-spellings"]);
        assert!(kinds("Andrea Rossi and Marco Rossi lead.").is_empty());
    }

    #[test]
    fn numbers_are_read_as_written() {
        assert_eq!(number("€1,234.50"), Some(1234.5));
        assert_eq!(number("(12)"), Some(-12.0));
        assert_eq!(number("12k"), Some(12_000.0));
        assert_eq!(number("45%"), Some(45.0));
        assert_eq!(number("**3**"), Some(3.0));
        assert_eq!(number("Q3"), None);
        assert_eq!(number("1.2.3"), None);
    }

    #[test]
    fn a_change_is_told_only_what_it_got_wrong() {
        let before = "Kick-off is Friday 15 March 2027.";
        assert_eq!(after_change("docs/Work/Plan.md", Some(before), before), None, "already there");
        let now = format!("{before}\nSo 3 + 4 = 8.");
        let said = after_change("docs/Work/Plan.md", Some(before), &now).unwrap();
        assert!(said.contains("line 2: 3 + 4 is 7, not 8.") && !said.contains("Friday"), "{said}");
        assert_eq!(after_change("code/app/main.rs", None, &now), None);
        let out: Value = serde_json::from_str(&run(std::path::Path::new("."), &json!({ "text": now })).unwrap()).unwrap();
        assert_eq!(out["found"].as_array().unwrap().len(), 2);
        assert!(run(std::path::Path::new("."), &json!({ "path": "../x" })).is_err());
    }

    #[test]
    fn calc_works_out_dates_loans_and_tables_exactly() {
        let out: Value = serde_json::from_str(&calc(&json!({ "formulas": [
            "=ROUND(PMT(5%/12, 360, -300000), 2)",
            "NETWORKDAYS(DATE(2027,1,4), DATE(2027,1,15))",
            "NETWORKDAYS(DATE(2027,1,4), DATE(2027,1,15), C1:C2)",
            "WORKDAY(DATE(2027,1,1), 1)",
            "EOMONTH(DATE(2027,1,31), 1)",
            "ROUND(IRR(B1:B3), 4)",
            "ROUND(NPV(10%, 100), 3)",
            "FV(0, 10, -100)",
            "ROUND(NPER(0.01, -100, 1000), 2)",
            "SUM(B2:B3)/0",
            "NOSUCH(1)"
        ], "table": [["Start", -100, "2027-01-06"], ["Year 1", 60, "2027-01-07"], ["Year 2", 60, null]] })).unwrap()).unwrap();
        let r = out["results"].as_array().unwrap();
        let v = |i: usize| r[i]["value"].as_str().unwrap().to_owned();
        assert_eq!(v(0), "1610.46");
        assert_eq!(v(1), "10");
        assert_eq!(v(2), "8");
        assert_eq!(r[3]["date"], "Monday 4 January 2027");
        assert_eq!(r[4]["date"], "Sunday 28 February 2027");
        assert_eq!(v(5), "0.1307");
        assert_eq!(v(6), "90.909");
        assert_eq!(v(7), "1000");
        assert_eq!(v(8), "10.59");
        assert_eq!(r[9]["error"], "a division by zero");
        assert_eq!(r[10]["error"], "a function or name it does not know");
        assert!(out["text"].as_str().unwrap().starts_with("ROUND(PMT(5%/12, 360, -300000), 2) = 1610.46"));
        assert!(calc(&json!({ "formulas": [] })).is_err());
    }

    #[test]
    fn formulas_about_cells_need_the_cells() {
        let why = calc(&json!({ "formulas": ["SUM(B8:B13)/SUM(B2:B13)"] })).unwrap_err();
        assert!(why.contains("no table"), "{why}");
        for fine in ["LOG10(100)", "1E3+2", "DATE(2027,1,4)", "\"Q3\"&\"x\""] {
            assert!(calc(&json!({ "formulas": [fine] })).is_ok(), "{fine}");
        }
        assert!(calc(&json!({ "formulas": ["SUM(A1:A2)"], "table": [[1], [2]] })).unwrap().contains("= 3"));
    }

    #[test]
    fn a_draft_is_told_what_is_wrong_in_it() {
        let said = in_draft("Hi Sam,\n\nCan we meet on Tuesday 15 March 2027? The two quotes come to 40 + 25 = 75.\n").unwrap();
        assert!(said.contains("2 are wrong"), "{said}");
        assert!(in_draft("See you Monday 15 March 2027.").is_none());
    }
}
