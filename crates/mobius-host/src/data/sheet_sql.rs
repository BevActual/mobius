//! SQL on a workbook: Notebook's `%%sql sheet:<workbook>`. Each sheet the statement names is a table, its first
//! filled row the column names; `"Sheet!A1:D40"` (or `[Sheet!A1:D40]`, `` `Sheet!A1:D40` ``) is a table of just that
//! range. The values are the sheet's worked-out ones, typed (whole numbers, numbers, text; a blank cell is NULL), and
//! sit in an in-memory SQLite that only reads: nothing goes back to the workbook.

use std::time::Duration;

use mobius_workspace::formula::{column_name, parse_cell};
use rusqlite::Connection;
use rusqlite::types::Value as Sql;
use serde_json::Value;

/// How a Notebook SQL cell names a workbook in place of a database: `%%sql sheet:Budget`.
pub const PREFIX: &str = "sheet:";

#[derive(Debug, PartialEq)]
pub struct Table {
    pub name: String,
    pub columns: Vec<String>,
    pub rows: Vec<Vec<String>>,
}

/// The ranges a statement names as tables: quoted names with a `!` and an `A1:B2` after it.
pub fn ranges_in(sql: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut chars = sql.char_indices().peekable();
    while let Some((i, c)) = chars.next() {
        let close = match c {
            '"' => '"',
            '[' => ']',
            '`' => '`',
            // A string literal is not a name: skip it whole.
            '\'' => {
                for (_, d) in chars.by_ref() {
                    if d == '\'' {
                        break;
                    }
                }
                continue;
            }
            _ => continue,
        };
        let start = i + c.len_utf8();
        let mut end = None;
        for (j, d) in chars.by_ref() {
            if d == close {
                end = Some(j);
                break;
            }
        }
        let Some(end) = end else { break };
        let name = &sql[start..end];
        if range_of(name).is_some() && !out.iter().any(|n| n == name) {
            out.push(name.to_owned());
        }
    }
    out
}

/// `Sheet!A1:D40` → the sheet's name and the range's corners (row, column), top-left first.
fn range_of(text: &str) -> Option<(String, (usize, usize), (usize, usize))> {
    let (sheet, cells) = text.rsplit_once('!')?;
    let sheet = sheet.trim();
    let sheet = sheet.strip_prefix('\'').and_then(|s| s.strip_suffix('\'')).unwrap_or(sheet);
    let (a, b) = cells.split_once(':')?;
    let (a, b) = (parse_cell(a)?, parse_cell(b)?);
    (!sheet.is_empty()).then(|| (sheet.to_owned(), (a.0.min(b.0), a.1.min(b.1)), (a.0.max(b.0), a.1.max(b.1))))
}

/// A block of cells as a table: rows with nothing in them are left out, the first one left names the columns (a blank
/// one by its letter, a repeated one numbered), and columns past the last filled one are dropped.
fn table_of(name: &str, grid: &[Vec<String>], first_col: usize) -> Table {
    let filled: Vec<&Vec<String>> = grid.iter().filter(|r| r.iter().any(|v| !v.trim().is_empty())).collect();
    let width = filled.iter().map(|r| r.iter().rposition(|v| !v.trim().is_empty()).map_or(0, |p| p + 1)).max().unwrap_or(0);
    let mut columns: Vec<String> = Vec::new();
    if let Some(head) = filled.first() {
        for c in 0..width {
            let base = head.get(c).map(|v| v.trim()).filter(|v| !v.is_empty()).map_or_else(|| column_name(first_col + c), str::to_owned);
            let mut named = base.clone();
            let mut n = 2;
            while columns.iter().any(|k| k.eq_ignore_ascii_case(&named)) {
                named = format!("{base} {n}");
                n += 1;
            }
            columns.push(named);
        }
    }
    let rows = filled.iter().skip(1).map(|r| (0..width).map(|c| r.get(c).cloned().unwrap_or_default()).collect()).collect();
    Table { name: name.to_owned(), columns, rows }
}

/// The tables a statement reads from a workbook's sheets (name, values): each sheet whose name it mentions, and each
/// range it names.
pub fn tables(sheets: &[(String, Vec<Vec<String>>)], sql: &str) -> Result<Vec<Table>, String> {
    let names = || sheets.iter().map(|(n, _)| n.as_str()).collect::<Vec<_>>().join(", ");
    let lower = sql.to_lowercase();
    let mut out: Vec<Table> = sheets.iter().filter(|(n, _)| lower.contains(&n.to_lowercase())).map(|(n, rows)| table_of(n, rows, 0)).collect();
    for range in ranges_in(sql) {
        let Some((sheet, (r0, c0), (r1, c1))) = range_of(&range) else { continue };
        let Some((_, rows)) = sheets.iter().find(|(n, _)| n.eq_ignore_ascii_case(&sheet)) else {
            return Err(format!("there is no sheet called {sheet} (there are {})", names()));
        };
        let grid: Vec<Vec<String>> = rows.iter().skip(r0).take(r1 - r0 + 1).map(|r| r.iter().skip(c0).take(c1 - c0 + 1).cloned().collect()).collect();
        out.push(table_of(&range, &grid, c0));
    }
    if out.is_empty() {
        return Err(format!("name a sheet to read: {}", names()));
    }
    Ok(out)
}

/// A cell's text as SQLite sees it: blank is NULL, then a whole number, a number, or text.
fn typed(v: &str) -> Sql {
    let t = v.trim();
    if t.is_empty() {
        Sql::Null
    } else if let Ok(i) = t.parse::<i64>() {
        Sql::Integer(i)
    } else if let Some(f) = t.parse::<f64>().ok().filter(|f| f.is_finite()) {
        Sql::Real(f)
    } else {
        Sql::Text(v.to_owned())
    }
}

fn quoted(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

/// One read-only statement on a workbook's sheets.
pub fn query(sheets: &[(String, Vec<Vec<String>>)], sql: &str, rows: usize, time: Duration) -> Result<Value, String> {
    let tables = tables(sheets, sql)?;
    let mut conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
    conn.set_limit(rusqlite::limits::Limit::SQLITE_LIMIT_ATTACHED, 0).map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    for t in &tables {
        if t.columns.is_empty() {
            tx.execute_batch(&format!("CREATE TABLE {} (\"A\")", quoted(&t.name))).map_err(|e| e.to_string())?;
            continue;
        }
        let cols: Vec<String> = t.columns.iter().map(|c| quoted(c)).collect();
        tx.execute_batch(&format!("CREATE TABLE {} ({})", quoted(&t.name), cols.join(", "))).map_err(|e| e.to_string())?;
        let marks = vec!["?"; cols.len()].join(", ");
        let mut put = tx.prepare(&format!("INSERT INTO {} VALUES ({marks})", quoted(&t.name))).map_err(|e| e.to_string())?;
        for r in &t.rows {
            put.execute(rusqlite::params_from_iter(r.iter().map(|v| typed(v)))).map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    conn.pragma_update(None, "query_only", true).map_err(|e| e.to_string())?;
    crate::apps::database::database::run(&conn, sql, false, rows, time)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn grid(rows: &[&[&str]]) -> Vec<Vec<String>> {
        rows.iter().map(|r| r.iter().map(|v| (*v).to_owned()).collect()).collect()
    }

    fn book() -> Vec<(String, Vec<Vec<String>>)> {
        vec![
            ("Spending".to_owned(), grid(&[&["Item", "Kind", "Cost", ""], &["", "", "", ""], &["Rent", "Home", "1200", ""], &["Food", "Home", "310.5", ""], &["Bus", "Travel", "45", ""]])),
            ("Notes".to_owned(), grid(&[&["x", "y"], &["1", "2"]])),
        ]
    }

    #[test]
    fn a_sheet_is_a_table_with_its_first_row_for_names() {
        let got = query(&book(), "SELECT Kind, SUM(Cost) AS total FROM Spending GROUP BY Kind ORDER BY total DESC", 100, Duration::from_secs(2)).unwrap();
        assert_eq!(got["columns"], serde_json::json!(["Kind", "total"]));
        assert_eq!(got["rows"], serde_json::json!([["Home", 1510.5], ["Travel", 45]]));
    }

    #[test]
    fn a_range_is_a_table_of_its_own() {
        let sql = "SELECT Item FROM \"Spending!A1:C4\" WHERE Cost > 300";
        assert_eq!(ranges_in(sql), vec!["Spending!A1:C4"]);
        let got = query(&book(), sql, 100, Duration::from_secs(2)).unwrap();
        assert_eq!(got["rows"], serde_json::json!([["Rent"], ["Food"]]));
        // Without a row of names, the range's first row names the columns all the same.
        let got = query(&book(), "SELECT * FROM `Spending!B4:C5`", 100, Duration::from_secs(2)).unwrap();
        assert_eq!(got["columns"], serde_json::json!(["Home", "310.5"]));
        assert_eq!(got["rows"], serde_json::json!([["Travel", 45]]));
        // A string literal with a `!` in it is not a range.
        assert!(ranges_in("SELECT 'Spending!A1:B2' FROM Spending").is_empty());
    }

    #[test]
    fn it_only_reads_and_says_what_is_missing() {
        assert!(query(&book(), "DELETE FROM Spending", 100, Duration::from_secs(2)).is_err());
        assert!(query(&book(), "SELECT 1", 100, Duration::from_secs(2)).unwrap_err().contains("Spending, Notes"));
        assert!(query(&book(), "SELECT * FROM [Other!A1:B2]", 100, Duration::from_secs(2)).unwrap_err().contains("no sheet called Other"));
        let blank = table_of("t", &grid(&[&["", "b", "b"], &["1", "2", "3"]]), 2);
        assert_eq!(blank.columns, vec!["C", "b", "b 2"]);
    }
}
