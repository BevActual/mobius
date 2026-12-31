//! A what-if on a sheet: one of its columns as bars, worked out again by the workbook's own formulas as a number behind a
//! bar is tried. Nothing is written; the window writes what was tried as an ordinary, undoable change when the person
//! presses for it (docs/design/made-for-you.md).
use super::*;
use crate::formula::{Book, Calc, Val, number, show_number};

/// The bars shown at most; the smaller ones are given as one number.
const MOST_BARS: usize = 8;
/// How far down the row of headings is looked for.
const HEADINGS_IN: usize = 20;
/// What the column behind a worked-out bar is called when several could be: the price moves, not the count.
const LIKELY: [&str; 6] = ["price", "cost", "rate", "each", "per", "fee"];

/// What to show: columns by their heading (or letter), the limit as a number, or by its cell or the words beside it.
#[derive(Debug, Clone, Default, serde::Deserialize)]
pub struct Asked {
    pub values: String,
    #[serde(default)]
    pub names: Option<String>,
    #[serde(default)]
    pub change: Option<String>,
    #[serde(default)]
    pub limit: Option<String>,
}

type Cell = (usize, usize);

/// A bar: the row it stands for and the typed number behind it, when there is one to try.
struct Bar { row: usize, name: String, behind: Option<Cell> }

/// The cells to change for `moves`: each a row of the sheet and what its number would be.
fn tried(rows: &[Vec<String>], bars: &[Bar], moves: &[(usize, f64)]) -> Vec<(Cell, String)> {
    moves.iter().filter(|(_, to)| to.is_finite()).filter_map(|(row, to)| {
        let at = bars.iter().find(|b| b.row == *row)?.behind?;
        let was = typed(rows, at).trim();
        // "$6,500" stays money, and "12%" a percentage.
        let money: String = was.chars().take_while(|c| "$€£¥".contains(*c)).collect();
        Some((at, if was.ends_with('%') { format!("{}%", show_number(to * 100.0)) } else { format!("{money}{}", show_number(*to)) }))
    }).collect()
}

fn typed(rows: &[Vec<String>], (r, c): Cell) -> &str {
    rows.get(r).and_then(|row| row.get(c)).map_or("", String::as_str)
}

fn value(v: &Val) -> Option<f64> {
    match v { Val::Num(n) => Some(*n), Val::Text(t) => number(t), _ => None }
}

/// A column by its heading, whole or in part, or by its letter.
fn column(heads: &[String], asked: &str) -> Option<usize> {
    let low = asked.trim().to_lowercase();
    if low.is_empty() { return None; }
    let is = |test: &dyn Fn(&str) -> bool| heads.iter().position(|h| test(&h.trim().to_lowercase()));
    is(&|h| h == low).or_else(|| is(&|h| h.len() > 2 && low.len() > 2 && (h.contains(&low) || low.contains(h))))
        .or_else(|| parse_cell(&format!("{low}1")).map(|(_, c)| c).filter(|c| *c < heads.len()))
}

impl Sheets {
    /// The bars, what they come to and the limit, with the numbers in `moves` tried in place of the typed ones.
    pub fn what_if(&self, workbook: &str, sheet: &str, asked: &Asked, moves: &[(usize, f64)]) -> Res<Value> {
        let (held, _) = self.opened(workbook)?;
        let version = held.files.iter().find(|f| f.0 == sheet).map(|f| f.2.clone());
        let made = held.book.typed(sheet).ok_or_else(|| "that sheet is not there".to_owned()).and_then(|rows| {
            let mut made = work(&held.book.book(), held.book.names(), sheet, rows, asked, moves)?;
            let formats = self.views(workbook).get(sheet).map(|v| v["formats"].clone()).unwrap_or_default();
            made["protected"] = json!(self.views(workbook).get(sheet).is_some_and(|v| v["protect"] == true));
            made["format"] = formats[made["column"].to_string()].clone();
            for bar in made["rows"].as_array_mut().into_iter().flatten() {
                if let Some(c) = bar["behind"]["col"].as_u64() { bar["behind"]["format"] = formats[c.to_string()].clone(); }
            }
            Ok(made)
        });
        self.keep(held);
        let mut made = made?;
        made["workbook"] = json!(workbook);
        made["sheet"] = json!(sheet);
        made["version"] = json!(version);
        Ok(made)
    }
}

fn work(book: &Book<'_>, names: &Names, sheet: &str, rows: &[Vec<String>], asked: &Asked, moves: &[(usize, f64)]) -> Res<Value> {
    let headings = || rows.iter().take(HEADINGS_IN).flatten().map(|h| h.trim()).filter(|h| !h.is_empty() && number(h).is_none()).take(12).collect::<Vec<_>>().join(", ");
    // The row of headings: the first that has the column's own, else the first row with a heading a letter can stand for.
    let (top, col) = rows.iter().take(HEADINGS_IN).enumerate().find_map(|(r, row)| {
        let c = column(row, &asked.values)?;
        (number(&row[c]).is_none() && !row[c].trim().is_empty()).then_some((r, c))
    }).ok_or_else(|| format!("there is no column \"{}\"; the sheet has: {}", asked.values.trim(), headings()))?;
    let named = match &asked.names {
        Some(n) if !n.trim().is_empty() => column(&rows[top], n).ok_or_else(|| format!("there is no column \"{}\"; the sheet has: {}", n.trim(), headings()))?,
        _ => (0..rows[top].len()).find(|c| *c != col && rows.iter().skip(top + 1).any(|r| r.get(*c).is_some_and(|t| !t.trim().is_empty() && !t.starts_with('=') && number(t).is_none()))).ok_or("no column has the rows' names")?,
    };
    let change = match &asked.change {
        Some(c) if !c.trim().is_empty() => Some(column(&rows[top], c).ok_or_else(|| format!("there is no column \"{}\"; the sheet has: {}", c.trim(), headings()))?),
        _ => None,
    };
    let mut now = Calc::with_names(book, names);
    let (mut bars, mut sum): (Vec<Bar>, Option<(usize, String)>) = (Vec::new(), None);
    for row in top + 1..rows.len() {
        let name = now.cell(sheet, row, named).show().trim().to_owned();
        if rows[row].iter().all(|c| c.trim().is_empty()) {
            if bars.is_empty() { continue }
            break;
        }
        if value(&now.cell(sheet, row, col)).is_none() { continue }
        let low = name.to_lowercase();
        if low.starts_with("total") || low.starts_with("sum") || typed(rows, (row, col)).to_uppercase().starts_with("=SUM(") {
            sum = Some((row, if name.is_empty() { "Total".into() } else { name }));
            break;
        }
        if name.is_empty() { continue }
        bars.push(Bar { row, name, behind: behind(book, names, sheet, rows, &rows[top], (row, col), change) });
    }
    if bars.is_empty() {
        return Err(format!("the column \"{}\" has no numbers with a name beside them", asked.values.trim()));
    }
    let limit = match asked.limit.as_deref().map(str::trim).filter(|l| !l.is_empty()) {
        None => None,
        Some(l) => Some(match number(l) {
            Some(n) => Limit::Said(n),
            None => limit_at(&mut now, sheet, rows, l).map(|(name, at)| Limit::At(name, at)).ok_or_else(|| format!("there is no number for the limit \"{l}\"; give the number, or its cell, such as B12"))?,
        }),
    };

    // The same workbook with what is tried typed into it.
    let cells = tried(rows, &bars, moves);
    let mut copy = rows.to_vec();
    for ((r, c), text) in &cells { copy[*r][*c].clone_from(text); }
    let mut with: Book = book.clone();
    with.insert(sheet, copy.as_slice());
    let mut calc = Calc::with_names(&with, names);
    let mut at = |(r, c): Cell| value(&calc.cell(sheet, r, c));

    let mut shown: Vec<(usize, Value, f64)> = bars.iter().map(|b| {
        let v = at((b.row, col)).unwrap_or(0.0);
        let behind = b.behind.map(|(r, c)| json!({ "row": r, "col": c, "name": rows[top].get(c).map_or("", |h| h.trim()), "value": at((r, c)) }));
        (b.row, json!({ "row": b.row, "name": b.name, "value": v, "behind": behind }), v)
    }).collect();
    let all: f64 = shown.iter().map(|b| b.2).sum();
    let total = match &sum {
        Some((row, name)) => Some(json!({ "name": name, "value": at((*row, col)) })),
        None => (shown.len() > 1).then(|| json!({ "name": "Total", "value": all })),
    };
    let limit = limit.map(|limit| match limit {
        Limit::Said(n) => json!({ "name": "Limit", "value": n }),
        Limit::At(name, cell) => json!({ "name": name, "value": at(cell) }),
    });
    // The largest, in the sheet's order. By what they were, so that no bar comes or goes while another is dragged.
    let rest = (shown.len() > MOST_BARS).then(|| {
        let mut was: Vec<(usize, f64)> = bars.iter().map(|b| (b.row, value(&now.cell(sheet, b.row, col)).unwrap_or(0.0).abs())).collect();
        was.sort_by(|a, b| b.1.total_cmp(&a.1));
        let kept: Vec<usize> = was.iter().take(MOST_BARS).map(|b| b.0).collect();
        let (count, gone) = shown.iter().filter(|b| !kept.contains(&b.0)).fold((0, 0.0), |(n, s), b| (n + 1, s + b.2));
        shown.retain(|b| kept.contains(&b.0));
        json!({ "count": count, "value": gone })
    });
    let money = bars.iter().filter_map(|b| b.behind).chain(bars.iter().map(|b| (b.row, col))).find_map(|at| typed(rows, at).trim().chars().next().filter(|c| "$€£¥".contains(*c)));
    Ok(json!({
        "money": money, "values": rows[top][col].trim(), "column": col, "rows": shown.into_iter().map(|b| b.1).collect::<Vec<_>>(), "rest": rest, "total": total, "limit": limit,
        "cells": cells.iter().map(|((r, c), text)| json!({ "row": r, "col": c, "text": text, "was": typed(rows, (*r, *c)) })).collect::<Vec<_>>(),
    }))
}

/// The typed number behind a bar: the cell itself when it holds one, else the one in its row that its formula uses,
/// from the column asked for or the likeliest.
fn behind(book: &Book<'_>, names: &Names, sheet: &str, rows: &[Vec<String>], heads: &[String], at: Cell, change: Option<usize>) -> Option<Cell> {
    let (row, col) = at;
    if !typed(rows, at).starts_with('=') {
        return Some(at);
    }
    let cell = |v: usize| (row, v);
    let mut could: Vec<usize> = (0..rows[row].len()).filter(|c| *c != col && !typed(rows, cell(*c)).starts_with('=') && number(typed(rows, cell(*c))).is_some()).collect();
    if let Some(c) = change { could.retain(|x| *x == c); }
    let likely = |c: &usize| { let head = heads.get(*c).map(|h| h.to_lowercase()).unwrap_or_default(); LIKELY.iter().position(|w| head.contains(w)).unwrap_or(LIKELY.len()) };
    could.sort_by_key(likely);
    let was = value(&Calc::with_names(book, names).cell(sheet, row, col))?;
    could.into_iter().map(cell).find(|c| {
        let mut copy = rows.to_vec();
        copy[c.0][c.1] = show_number(number(typed(rows, *c)).unwrap_or(0.0) * 1.5 + 1.0);
        let mut with: Book = book.clone();
        with.insert(sheet, copy.as_slice());
        value(&Calc::with_names(&with, names).cell(sheet, row, col)).is_some_and(|v| (v - was).abs() > f64::EPSILON)
    })
}

/// What the total should stay under: a number the person said, or one in the sheet with what it is called.
enum Limit { Said(f64), At(String, Cell) }

/// The limit's number: a cell, or the number after the words it is written beside. With what it is called.
fn limit_at(calc: &mut Calc<'_>, sheet: &str, rows: &[Vec<String>], asked: &str) -> Option<(String, Cell)> {
    let mut number_at = |at: Cell| value(&calc.cell(sheet, at.0, at.1)).is_some();
    if let Some(at) = parse_cell(asked) {
        let beside = (0..at.1).rev().map(|c| typed(rows, (at.0, c)).trim()).find(|t| !t.is_empty() && number(t).is_none()).unwrap_or("the limit");
        return number_at(at).then(|| (beside.to_owned(), at));
    }
    let low = asked.to_lowercase();
    let mut said: Vec<(Cell, &str)> = rows.iter().enumerate().flat_map(|(r, row)| row.iter().enumerate().map(move |(c, t)| ((r, c), t.trim()))).filter(|(_, t)| !t.is_empty() && t.to_lowercase().contains(&low)).collect();
    said.sort_by_key(|(_, t)| t.len());
    said.into_iter().find_map(|((r, c), t)| (c + 1..rows[r].len()).map(|c| (r, c)).chain([(r + 1, c)]).find(|at| number_at(*at)).map(|at| (t.to_owned(), at)))
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    fn budget() -> (tempfile::TempDir, Sheets) {
        let dir = tempfile::tempdir().unwrap();
        let s = Sheets::new(dir.path().join("workspace"), dir.path().join("checkpoints"));
        s.run("sheets.write", &json!({ "workbook": "P2 budget", "cells": {
            "A1": "P2 budget", "A3": "Item", "B3": "Count", "C3": "Unit price", "D3": "Cost",
            "A4": "Battery packs", "B4": "8", "C4": "$6,000", "D4": "=B4*C4", "A5": "Sled hire", "D5": "6500", "A6": "Jigs", "B6": "2", "C6": "=480", "D6": "=C6*2",
            "A7": "Contingency", "D7": "=D4*10%", "A8": "Total", "D8": "=SUM(D4:D7)", "A10": "Set aside", "D10": "62000" } })).unwrap();
        (dir, s)
    }
    fn ask(values: &str) -> Asked { Asked { values: values.into(), ..Asked::default() } }

    #[test]
    fn a_number_tried_is_worked_out_by_the_workbooks_own_formulas_and_nothing_is_written() {
        let (_d, s) = budget();
        let asked = Asked { limit: Some("set aside".into()), ..ask("cost") };
        let now = s.what_if("P2 budget", "Sheet 1", &asked, &[]).unwrap();
        assert_eq!(now["rows"].as_array().unwrap().iter().map(|r| r["name"].as_str().unwrap()).collect::<Vec<_>>(), ["Battery packs", "Sled hire", "Jigs", "Contingency"]);
        assert_eq!((&now["total"]["value"], &now["limit"]), (&json!(60260.0), &json!({ "name": "Set aside", "value": 62000.0 })));
        // The price behind the packs, not their count; a typed cell is its own; one that is all formulas can't be moved.
        assert_eq!((&now["rows"][0]["behind"]["name"], &now["money"], &now["protected"]), (&json!("Unit price"), &json!("$"), &json!(false)));
        assert_eq!(now["rows"][1]["behind"]["name"], "Cost");
        assert!(now["rows"][2]["behind"].is_null() && now["rows"][3]["behind"].is_null());
        let tried = s.what_if("P2 budget", "Sheet 1", &asked, &[(3, 6500.0), (5, 1.0)]).unwrap();
        assert_eq!((&tried["rows"][0]["value"], &tried["rows"][3]["value"], &tried["total"]["value"]), (&json!(52000.0), &json!(5200.0), &json!(64660.0)));
        assert_eq!(tried["cells"], json!([{ "row": 3, "col": 2, "text": "$6500", "was": "$6,000" }]));
        assert_eq!(s.read("P2 budget", "Sheet 1").unwrap()["cells"][3][2], "$6,000");
        assert_eq!(tried["version"], s.read("P2 budget", "Sheet 1").unwrap()["version"]);
        // A limit is also a number as a person says it.
        for said in ["61,000", "$61000"] {
            assert_eq!(s.what_if("P2 budget", "Sheet 1", &Asked { limit: Some(said.into()), ..ask("cost") }, &[]).unwrap()["limit"], json!({ "name": "Limit", "value": 61000.0 }));
        }
        // Asked for by name, the count moves.
        assert_eq!(s.what_if("P2 budget", "Sheet 1", &Asked { change: Some("Count".into()), ..ask("D") }, &[]).unwrap()["rows"][0]["behind"]["name"], "Count");
    }

    #[test]
    fn what_is_not_there_is_said_with_what_is() {
        let (_d, s) = budget();
        assert!(s.what_if("P2 budget", "Sheet 1", &ask("Weight"), &[]).unwrap_err().contains("Unit price"));
        assert!(s.what_if("P2 budget", "Sheet 1", &Asked { limit: Some("Loan".into()), ..ask("Cost") }, &[]).unwrap_err().contains("limit"));
        assert!(s.what_if("P2 budget", "Costs", &ask("Cost"), &[]).is_err());
    }

    #[test]
    fn a_long_column_shows_its_largest_and_the_rest_as_one() {
        let (_d, s) = budget();
        let cells: serde_json::Map<String, Value> = (0..12).flat_map(|i| [(format!("A{}", i + 2), json!(format!("Part {i}"))), (format!("B{}", i + 2), json!((i + 1).to_string()))]).chain([("A1".into(), json!("Part")), ("B1".into(), json!("Price"))]).collect();
        s.run("sheets.write", &json!({ "workbook": "Parts", "cells": cells })).unwrap();
        let made = s.what_if("Parts", "Sheet 1", &ask("Price"), &[]).unwrap();
        assert_eq!((made["rows"].as_array().unwrap().len(), &made["rows"][0]["name"], &made["rest"], &made["total"]["value"]), (8, &json!("Part 4"), &json!({ "count": 4, "value": 10.0 }), &json!(78.0)));
    }
}
