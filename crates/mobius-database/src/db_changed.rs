//! What a turn changed in a database, from the file before it and the file it left: which tables, which columns and
//! which rows, for the bar that asks to keep it and the marks on the rows.

use crate::database::Databases;
use crate::db_lists::cell_out;
use rusqlite::Connection;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap};

/// A file larger than this is not compared: the bar then says only that the database changed.
const BIGGEST: usize = 64 << 20;
/// Rows named for their marks, a table at a time; the count is of them all.
const MOST_MARKS: usize = 5000;

/// One table as a file has it. A row's key is its rowid; in a list, its id.
#[derive(Default)]
struct Table {
    columns: Vec<String>,
    /// The kind each column was made with, as `INTEGER`.
    kinds: Vec<String>,
    rows: BTreeMap<String, Vec<Value>>,
}
type Tables = BTreeMap<String, Table>;

/// The tables of a SQLite file's bytes, read in memory: nothing is written, and no file of the person's is opened.
fn of_sqlite(bytes: &[u8]) -> Result<Tables, String> {
    let err = |e: rusqlite::Error| e.to_string();
    let mut conn = Connection::open_in_memory().map_err(err)?;
    if !bytes.is_empty() {
        conn.deserialize_read_exact("main", bytes, bytes.len(), true).map_err(err)?;
    }
    let mut out = Tables::new();
    for name in crate::db_lists::plain_tables(&conn)? {
        let quoted = crate::database::quote(&name);
        let mut stmt = conn.prepare(&format!("PRAGMA table_info({quoted})")).map_err(err)?;
        let about: Vec<(String, String)> = stmt.query_map([], |r| Ok((r.get(1)?, r.get(2)?))).map_err(err)?.flatten().collect();
        let (columns, kinds): (Vec<String>, Vec<String>) = about.into_iter().unzip();
        let mut rows = BTreeMap::new();
        // A table without rowids, or a virtual one, is there by its columns alone.
        let list = columns.iter().map(|c| crate::database::quote(c)).collect::<Vec<_>>().join(", ");
        if let Ok(mut stmt) = conn.prepare(&format!("SELECT rowid, {list} FROM {quoted}")) {
            let mut found = stmt.query([]).map_err(err)?;
            while let Some(row) = found.next().map_err(err)? {
                let key: i64 = row.get(0).map_err(err)?;
                rows.insert(key.to_string(), (1..=columns.len()).map(|i| row.get_ref(i).map_or(Value::Null, cell_out)).collect());
            }
        }
        out.insert(name, Table { columns, kinds, rows });
    }
    Ok(out)
}

/// The tables of a list's file.
fn of_list(bytes: &[u8]) -> Result<Tables, String> {
    if bytes.is_empty() {
        return Ok(Tables::new());
    }
    let doc: Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    let list = |v: &Value| v.as_array().cloned().unwrap_or_default();
    let text = |v: &Value| v.as_str().unwrap_or_default().to_owned();
    Ok(list(&doc["tables"]).iter().map(|t| {
        let described = list(&t["columns"]);
        let columns: Vec<String> = described.iter().map(|c| text(&c["id"])).collect();
        let rows = list(&t["rows"]).iter().map(|r| (text(&r["id"]), columns.iter().map(|c| r["cells"][c.as_str()].clone()).collect())).collect();
        (text(&t["id"]), Table { kinds: described.iter().map(|c| text(&c["type"])).collect(), columns, rows })
    }).collect())
}

/// The one thing in `a` that `b` does not have, when there is exactly one.
fn only<'a>(a: &[&'a String]) -> Option<&'a String> {
    if let [one] = a { Some(one) } else { None }
}

/// Columns of one table: what was added, what went, and a single one in the same place under another name.
fn columns_of(was: &Table, is: &Table) -> (Vec<String>, Vec<String>, Option<(String, String)>) {
    let added: Vec<&String> = is.columns.iter().filter(|c| !was.columns.contains(c)).collect();
    let gone: Vec<&String> = was.columns.iter().filter(|c| !is.columns.contains(c)).collect();
    if let (Some(to), Some(from)) = (only(&added), only(&gone))
        && is.columns.iter().position(|c| c == to) == was.columns.iter().position(|c| c == from)
        && is.columns.len() == was.columns.len()
    {
        return (vec![], vec![], Some((from.clone(), to.clone())));
    }
    (added.into_iter().cloned().collect(), gone.into_iter().cloned().collect(), None)
}

/// What a row is called: its text in the column rows go by, or nothing when it has none.
fn called(table: &Table, row: &[Value], by: Option<&str>) -> Option<String> {
    let text = |i: usize| match &row[i] {
        Value::String(s) if !s.trim().is_empty() => Some(s.trim().chars().take(120).collect::<String>()),
        _ => None,
    };
    let numeric = |kind: &str| ["INT", "REAL", "NUM", "DEC", "FLOA", "DOUB"].iter().any(|k| kind.to_uppercase().contains(k));
    let at = by.and_then(|b| table.columns.iter().position(|c| c == b)).or_else(|| (0..table.columns.len()).find(|&i| !numeric(&table.kinds[i]) && !table.columns[i].eq_ignore_ascii_case("id")))?;
    text(at)
}

/// Both files compared. `by` is the column a table's rows go by; `number` a row's rowid on this device.
fn compare(was: &Tables, is: &Tables, by: &dyn Fn(&str) -> Option<String>, number: &dyn Fn(&str, &str) -> Option<i64>) -> Value {
    let mut made: Vec<&String> = is.keys().filter(|t| !was.contains_key(*t)).collect();
    let mut gone: Vec<&String> = was.keys().filter(|t| !is.contains_key(*t)).collect();
    let mut pairs: Vec<(&String, &String)> = is.keys().filter(|t| was.contains_key(*t)).map(|t| (t, t)).collect();
    // One table gone and one like it there: it has another name.
    if let (Some(to), Some(from)) = (only(&made), only(&gone))
        && is[to].columns == was[from].columns
        && was[from].rows.keys().any(|k| is[to].rows.contains_key(k))
    {
        pairs.push((from, to));
        made.clear();
        gone.clear();
    }
    let mut out = Vec::new();
    for (from, to) in pairs {
        let (a, b) = (&was[from], &is[to]);
        let (added_columns, gone_columns, renamed) = columns_of(a, b);
        // Where each of today's columns was; a column of the turn's own has no before, and filling it is not a change to the row.
        let places: Vec<Option<usize>> = b.columns.iter().map(|c| {
            let old = renamed.as_ref().filter(|(_, n)| n == c).map_or(c, |(o, _)| o);
            a.columns.iter().position(|x| x == old)
        }).collect();
        let by = by(to);
        let (mut added, mut changed, mut removed) = ((0usize, None), (0usize, None), (0usize, None));
        let (mut new_rows, mut cells) = (Vec::new(), Map::new());
        for (key, row) in &b.rows {
            let count = match a.rows.get(key) {
                None => {
                    if let Some(n) = number(to, key).filter(|_| new_rows.len() < MOST_MARKS) {
                        new_rows.push(n);
                    }
                    &mut added
                }
                Some(old) => {
                    let other: Vec<&String> = places.iter().enumerate().filter(|(j, at)| at.is_some_and(|i| old[i] != row[*j])).map(|(j, _)| &b.columns[j]).collect();
                    if other.is_empty() {
                        continue;
                    }
                    if let Some(n) = number(to, key).filter(|_| cells.len() < MOST_MARKS) {
                        cells.insert(n.to_string(), json!(other));
                    }
                    &mut changed
                }
            };
            count.0 += 1;
            if count.0 == 1 {
                count.1 = called(b, row, by.as_deref());
            }
        }
        for (_, row) in a.rows.iter().filter(|(k, _)| !b.rows.contains_key(*k)) {
            removed.0 += 1;
            if removed.0 == 1 {
                removed.1 = called(a, row, by.as_deref());
            }
        }
        if from == to && added.0 + changed.0 + removed.0 + added_columns.len() + gone_columns.len() == 0 && renamed.is_none() {
            continue;
        }
        out.push(json!({
            "table": to, "was": if from == to { Value::Null } else { json!(from) },
            "columns": { "added": added_columns, "gone": gone_columns, "renamed": renamed },
            "added": { "count": added.0, "name": added.1, "rows": new_rows },
            "changed": { "count": changed.0, "name": changed.1, "cells": cells },
            "removed": { "count": removed.0, "name": removed.1 },
        }));
    }
    json!({ "ok": true, "made": made.iter().map(|t| json!({ "table": t, "rows": is[*t].rows.len() })).collect::<Vec<_>>(), "gone": gone, "tables": out })
}

impl Databases {
    /// What changed between two versions of the database kept in `file` (as `Work/Clients.sqlite`), each its bytes or
    /// nothing where it was not there.
    pub fn changed_between(&self, file: &str, was: Option<&[u8]>, is: Option<&[u8]>) -> Result<Value, String> {
        let (was, is) = (was.unwrap_or_default(), is.unwrap_or_default());
        if was.len().max(is.len()) > BIGGEST {
            return Err("that database is too large to compare".into());
        }
        let list = file.strip_suffix(&format!(".{}", crate::db_lists::EXT));
        let name = list.or_else(|| file.strip_suffix(".sqlite")).ok_or("that is not a database")?;
        let by = |table: &str| self.label_column(name, table).ok();
        if list.is_none() {
            return Ok(compare(&of_sqlite(was)?, &of_sqlite(is)?, &by, &|_, key| key.parse().ok()));
        }
        // A list's rows have numbers of this device's own, in its copy.
        let numbers: HashMap<String, BTreeMap<String, i64>> = {
            let _held = crate::db_lists::hold();
            match self.list_of(name)? {
                Some(list) => {
                    list.bring_in()?;
                    list.numbers()
                }
                None => HashMap::new(),
            }
        };
        Ok(compare(&of_list(was)?, &of_list(is)?, &by, &|table, key| numbers.get(table)?.get(key).copied()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    const TIME: Duration = Duration::from_secs(5);

    /// The database before and after `sql`, compared.
    fn after(list: bool, sql: &[&str]) -> Value {
        let dir = tempfile::tempdir().unwrap();
        let db = Databases::new(dir.path());
        if list { db.create_list("Trial").unwrap() } else { db.create("Trial").unwrap() };
        for s in ["CREATE TABLE Findings (id INTEGER PRIMARY KEY, Name TEXT, App TEXT)", "INSERT INTO Findings (Name, App) VALUES ('One', 'Docs'), ('Two', 'Mail'), ('Three', NULL)"] {
            db.query("Trial", s, true, 10, TIME).unwrap();
        }
        let file = if list { "Trial.list.json" } else { "Trial.sqlite" };
        let bytes = || std::fs::read(dir.path().join("databases").join(file)).unwrap();
        let was = bytes();
        for s in sql {
            db.query("Trial", s, true, 10, TIME).unwrap();
        }
        db.changed_between(file, Some(&was), Some(&bytes())).unwrap()
    }

    #[test]
    fn a_turns_rows_are_told_apart_by_what_happened_to_them() {
        for list in [false, true] {
            let got = after(list, &["INSERT INTO Findings (Name, App) VALUES ('Typing opens Settings', 'Code')", "UPDATE Findings SET App = 'Maps' WHERE Name = 'Two'", "DELETE FROM Findings WHERE Name = 'One'"]);
            let t = &got["tables"][0];
            assert_eq!((got["tables"].as_array().unwrap().len(), &t["table"], &t["was"]), (1, &json!("Findings"), &Value::Null), "{got}");
            assert_eq!(t["added"], json!({ "count": 1, "name": "Typing opens Settings", "rows": [4] }), "{got}");
            assert_eq!(t["changed"], json!({ "count": 1, "name": "Two", "cells": { "2": ["App"] } }), "{got}");
            assert_eq!(t["removed"], json!({ "count": 1, "name": "One" }), "{got}");
        }
    }

    #[test]
    fn tables_and_columns_made_renamed_and_gone_are_said() {
        for list in [false, true] {
            let got = after(list, &["ALTER TABLE Findings ADD COLUMN Done TEXT", "UPDATE Findings SET Done = 'no'", "CREATE TABLE Apps (Name TEXT)", "INSERT INTO Apps VALUES ('Docs')"]);
            assert_eq!(got["made"], json!([{ "table": "Apps", "rows": 1 }]), "{got}");
            assert_eq!((&got["tables"][0]["columns"]["added"], &got["tables"][0]["changed"]["count"]), (&json!(["Done"]), &json!(0)), "{got}");
            let got = after(list, &["DROP TABLE Findings"]);
            assert_eq!((&got["gone"], &got["tables"]), (&json!(["Findings"]), &json!([])), "{got}");
        }
        let got = after(false, &["ALTER TABLE Findings RENAME TO Notes"]);
        assert_eq!((&got["tables"][0]["table"], &got["tables"][0]["was"], &got["made"]), (&json!("Notes"), &json!("Findings"), &json!([])), "{got}");
        let got = after(false, &["ALTER TABLE Findings RENAME COLUMN App TO Place"]);
        assert_eq!((&got["tables"][0]["columns"]["renamed"], &got["tables"][0]["changed"]["count"]), (&json!(["App", "Place"]), &json!(0)), "{got}");
        assert_eq!(after(false, &["UPDATE Findings SET App = App"])["tables"], json!([]));
    }

    #[test]
    fn a_database_the_turn_made_has_only_new_tables_and_a_broken_one_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let db = Databases::new(dir.path());
        db.create("New").unwrap();
        db.query("New", "CREATE TABLE T (A TEXT)", true, 1, TIME).unwrap();
        let bytes = std::fs::read(dir.path().join("databases/New.sqlite")).unwrap();
        assert_eq!(db.changed_between("New.sqlite", None, Some(&bytes)).unwrap()["made"], json!([{ "table": "T", "rows": 0 }]));
        assert!(db.changed_between("New.sqlite", Some(b"not a database at all"), Some(&bytes)).is_err());
        assert!(db.changed_between("New.txt", None, None).is_err());
    }
}
