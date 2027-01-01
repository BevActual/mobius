//! Linking a column of names to the rows they name (Database). A link holds a row's number, but a table that came from
//! a sheet says "Veltro": the row called that is found, and the cell points at it from then on. What a person typed is
//! only ever replaced when exactly one row has that name; every other cell stays as it is and is told about.
use std::collections::{HashMap, HashSet};

use rusqlite::Connection;
use rusqlite::types::{Value as Sql, ValueRef};
use serde_json::{Value, json};

use crate::apps::database::database::{Databases, quote};
use crate::apps::database::db_lists;

/// Names told back at most: enough to read, not a whole table.
const MAX_TOLD: usize = 50;

/// What a link column holds, looked at against one column of the other table.
#[derive(Default)]
struct Match {
    /// Cells to change: the row, the row it names, and what it held.
    cells: Vec<(i64, i64, String)>,
    /// How many different names there are, and how many of them are one row's.
    names: usize,
    found: usize,
    /// Names no row has, as first written, with the cells that hold them; and names several rows have.
    missing: Vec<(String, Vec<i64>)>,
    twice: Vec<String>,
}

/// A name as it is compared: without regard to case or to spaces around and between its words.
fn plain(name: &str) -> String {
    name.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

/// Whether a column of this type keeps numbers as numbers, so it holds row numbers and never names.
fn keeps_numbers(kind: &str) -> bool {
    let t = kind.to_ascii_uppercase();
    ["INT", "REAL", "FLOA", "DOUB", "NUM", "DEC"].iter().any(|k| t.contains(k))
}

fn shown(v: ValueRef<'_>) -> Option<String> {
    match v {
        ValueRef::Integer(i) => Some(i.to_string()),
        ValueRef::Real(f) => Some(f.to_string()),
        ValueRef::Text(t) => Some(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Null | ValueRef::Blob(_) => None,
    }
    .filter(|t| !t.trim().is_empty())
}

/// The rows of a table by the name `by` gives them; `None` for a name several rows have.
fn rows_by_name(conn: &Connection, table: &str, by: &str) -> Result<HashMap<String, Option<i64>>, String> {
    let mut stmt = conn.prepare(&format!("SELECT rowid, {} FROM {}", quote(by), quote(table))).map_err(|e| e.to_string())?;
    let mut found = stmt.query([]).map_err(|e| e.to_string())?;
    let mut out: HashMap<String, Option<i64>> = HashMap::new();
    while let Some(row) = found.next().map_err(|e| e.to_string())? {
        let id: i64 = row.get(0).map_err(|e| e.to_string())?;
        if let Some(name) = row.get_ref(1).ok().and_then(shown) {
            out.entry(plain(&name)).and_modify(|x| *x = None).or_insert(Some(id));
        }
    }
    Ok(out)
}

fn matched(held: &[(i64, String)], rows: &HashMap<String, Option<i64>>, ids: &HashSet<i64>, linked: bool) -> Match {
    let mut out = Match::default();
    let mut seen: HashSet<String> = HashSet::new();
    let mut gone: HashMap<String, usize> = HashMap::new();
    for (rowid, text) in held {
        let is_row = text.trim().parse::<i64>().is_ok_and(|n| ids.contains(&n));
        let key = plain(text);
        // A column already linked holds row numbers; in one that is not, a name comes first, whatever it looks like.
        let named = if linked && is_row { None } else { rows.get(&key) };
        if named.is_none() && is_row {
            continue;
        }
        let first = seen.insert(key.clone());
        out.names += usize::from(first);
        match named {
            Some(Some(id)) => {
                out.found += usize::from(first);
                out.cells.push((*rowid, *id, text.clone()));
            }
            Some(None) if first => out.twice.push(text.trim().to_owned()),
            Some(None) => {}
            None => {
                let at = *gone.entry(key).or_insert_with(|| {
                    out.missing.push((text.trim().to_owned(), Vec::new()));
                    out.missing.len() - 1
                });
                out.missing[at].1.push(*rowid);
            }
        }
    }
    out
}

impl Databases {
    /// A table's own columns, by name and type.
    fn own_columns(&self, name: &str, table: &str) -> Result<Vec<(String, String)>, String> {
        let known = self.tables(name)?;
        let here = known.iter().find(|t| t["name"] == table).ok_or_else(|| format!("there is no table called {table}"))?;
        let of = |c: &Value, k: &str| c[k].as_str().unwrap_or_default().to_owned();
        Ok(here["columns"].as_array().into_iter().flatten().filter(|c| c.get("works").is_none()).map(|c| (of(c, "name"), of(c, "type"))).collect())
    }

    /// Changes a database in one go: all of it, or nothing. A list's change is carried into its file.
    fn change<T>(&self, name: &str, with: impl FnOnce(&Connection) -> Result<T, String>) -> Result<T, String> {
        let list = self.list_of(name)?;
        let _held = list.as_ref().map(|_| db_lists::hold());
        if let Some(list) = &list {
            list.bring_in()?;
        }
        let mut conn = self.connect(name, true)?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let out = with(&tx)?;
        tx.commit().map_err(|e| e.to_string())?;
        if let Some(list) = &list {
            self.settle(list, conn)?;
        }
        Ok(out)
    }

    /// Links a column to the rows of `to`, its names becoming the rows they name. With `add`, a name no row has becomes
    /// a new row. Without `keep` nothing changes: only what would be found is told. `was` and `added` are for
    /// `link_back`.
    pub fn link_names(&self, name: &str, table: &str, column: &str, to: &str, add: bool, keep: bool) -> Result<Value, String> {
        let kind = self.own_columns(name, table)?.into_iter().find(|(n, _)| n == column).ok_or_else(|| format!("{table} has no column called {column}"))?.1;
        // The column that names the other table's rows comes first, so it is the one used when others do as well.
        let label = self.label_column(name, to)?;
        let mut by: Vec<String> = vec![label.clone()];
        by.extend(self.own_columns(name, to)?.into_iter().filter(|(n, k)| *n != label && !keeps_numbers(k)).map(|(n, _)| n));
        by.retain(|n| table != to || n != column);
        let linked = self.links(name).get(table).and_then(|t| t.get(column)).is_some_and(|l| l == to);

        let conn = self.open(name, false)?;
        let held: Vec<(i64, String)> = {
            let mut stmt = conn.prepare(&format!("SELECT rowid, {c} FROM {} WHERE {c} IS NOT NULL", quote(table), c = quote(column))).map_err(|e| e.to_string())?;
            let mut found = stmt.query([]).map_err(|e| e.to_string())?;
            let mut out = Vec::new();
            while let Some(row) = found.next().map_err(|e| e.to_string())? {
                // A number in a column of numbers is a row's number already, whether or not that row is still there.
                let number = matches!(row.get_ref(1), Ok(ValueRef::Integer(_) | ValueRef::Real(_)));
                if let Some(text) = row.get_ref(1).ok().and_then(shown).filter(|_| !(number && keeps_numbers(&kind))) {
                    out.push((row.get(0).map_err(|e| e.to_string())?, text));
                }
            }
            out
        };
        let ids: HashSet<i64> = {
            let mut stmt = conn.prepare(&format!("SELECT rowid FROM {}", quote(to))).map_err(|e| e.to_string())?;
            stmt.query_map([], |r| r.get(0)).map_err(|e| e.to_string())?.flatten().collect()
        };
        let mut best: Option<(String, Match)> = None;
        if !held.is_empty() {
            for b in by {
                let m = matched(&held, &rows_by_name(&conn, to, &b)?, &ids, linked);
                if best.as_ref().is_none_or(|(_, was)| m.found > was.found) {
                    best = Some((b, m));
                }
            }
        }
        drop(conn);
        let (by, m) = best.unwrap_or_else(|| (label.clone(), Match::default()));
        let told: Vec<&String> = m.missing.iter().map(|(n, _)| n).take(MAX_TOLD).collect();
        let mut out = json!({ "ok": true, "names": m.names, "found": m.found, "missing": told, "missingCount": m.missing.len(), "twice": m.twice.iter().take(MAX_TOLD).collect::<Vec<_>>() });
        if by != label {
            out["by"] = json!(by);
        }
        if !keep {
            return Ok(out);
        }
        let mut was: Vec<Value> = m.cells.iter().map(|(rowid, _, text)| json!([rowid, text])).collect();
        let mut added: Vec<i64> = Vec::new();
        if !m.cells.is_empty() || (add && !m.missing.is_empty()) {
            added = self.change(name, |tx| {
                let mut put = tx.prepare(&format!("UPDATE {} SET {} = ?1 WHERE rowid = ?2", quote(table), quote(column))).map_err(|e| e.to_string())?;
                for (rowid, id, _) in &m.cells {
                    put.execute([id, rowid]).map_err(|e| e.to_string())?;
                }
                let mut added = Vec::new();
                if add {
                    let mut new = tx.prepare(&format!("INSERT INTO {} ({}) VALUES (?1)", quote(to), quote(&by))).map_err(|e| e.to_string())?;
                    for (missing, cells) in &m.missing {
                        new.execute([missing]).map_err(|e| format!("{missing} could not be added to {to}: {e}"))?;
                        let id = tx.last_insert_rowid();
                        added.push(id);
                        for rowid in cells {
                            put.execute([&id, rowid]).map_err(|e| e.to_string())?;
                        }
                    }
                }
                Ok(added)
            })?;
        }
        if add {
            was.extend(m.missing.iter().flat_map(|(text, cells)| cells.iter().map(move |rowid| json!([rowid, text]))));
        }
        self.set_link(name, table, column, Some(to))?;
        out["was"] = json!(was);
        out["added"] = json!(added);
        Ok(out)
    }

    /// Makes a link column plain again. One that can hold words gets the names of the rows it pointed at, so a column
    /// that held names before it was linked does again; one of numbers keeps the rows' numbers.
    pub fn unlink_names(&self, name: &str, table: &str, column: &str) -> Result<Value, String> {
        let kind = self.own_columns(name, table)?.into_iter().find(|(n, _)| n == column).ok_or_else(|| format!("{table} has no column called {column}"))?.1;
        let to = self.links(name).get(table).and_then(|t| t.get(column)).and_then(Value::as_str).map(str::to_owned);
        let mut was = Vec::new();
        if let Some(to) = to.as_deref().filter(|_| !keeps_numbers(&kind))
            && let Ok(label) = self.label_column(name, to)
        {
            was = self.change(name, |tx| {
                // Joined on the cell as a number: a cell that holds words points at nothing and stays as it is.
                let sql = format!("SELECT a.rowid, a.{c}, b.{} FROM {} AS a JOIN {} AS b ON b.rowid = CAST(a.{c} AS INTEGER) AND CAST(b.rowid AS TEXT) = trim(CAST(a.{c} AS TEXT))", quote(&label), quote(table), quote(to), c = quote(column));
                let mut stmt = tx.prepare(&sql).map_err(|e| e.to_string())?;
                let cells: Vec<(i64, String, String)> = stmt.query_map([], |r| Ok((r.get(0)?, shown(r.get_ref(1)?), shown(r.get_ref(2)?)))).map_err(|e| e.to_string())?.flatten().filter_map(|(id, held, name)| Some((id, held?, name?))).collect();
                let mut put = tx.prepare(&format!("UPDATE {} SET {} = ?1 WHERE rowid = ?2", quote(table), quote(column))).map_err(|e| e.to_string())?;
                for (rowid, _, name) in &cells {
                    put.execute(rusqlite::params![name, rowid]).map_err(|e| e.to_string())?;
                }
                Ok(cells.into_iter().map(|(rowid, held, _)| json!([rowid, held])).collect())
            })?;
        }
        self.set_link(name, table, column, None)?;
        Ok(json!({ "ok": true, "was": was, "to": to }))
    }

    /// Takes back `link_names` or `unlink_names`: the cells hold what they held, rows it added to `from` go, and the
    /// column links to `to` again, or to nothing.
    pub fn link_back(&self, name: &str, table: &str, column: &str, back: &Value) -> Result<Value, String> {
        let cells: Vec<(i64, Sql)> = back["was"].as_array().into_iter().flatten().filter_map(|c| {
            let v = match &c[1] {
                Value::String(s) => Sql::Text(s.clone()),
                Value::Number(n) => n.as_i64().map(Sql::Integer)?,
                _ => return None,
            };
            Some((c[0].as_i64()?, v))
        }).collect();
        let added: Vec<i64> = back["added"].as_array().into_iter().flatten().filter_map(Value::as_i64).collect();
        self.change(name, |tx| {
            let mut put = tx.prepare(&format!("UPDATE {} SET {} = ?1 WHERE rowid = ?2", quote(table), quote(column))).map_err(|e| e.to_string())?;
            for (rowid, v) in &cells {
                put.execute(rusqlite::params![v, rowid]).map_err(|e| e.to_string())?;
            }
            if let Some(from) = back["from"].as_str().filter(|_| !added.is_empty()) {
                let mut drop = tx.prepare(&format!("DELETE FROM {} WHERE rowid = ?1", quote(from))).map_err(|e| e.to_string())?;
                for id in &added {
                    drop.execute([id]).map_err(|e| e.to_string())?;
                }
            }
            Ok(())
        })?;
        self.set_link(name, table, column, back["to"].as_str())
    }

    /// The rows of a table that these names name, for names pasted into a link column: only those one row has.
    pub fn rows_named(&self, name: &str, table: &str, names: &[String]) -> Result<Value, String> {
        let label = self.label_column(name, table)?;
        let rows = rows_by_name(&self.open(name, false)?, table, &label)?;
        let found: serde_json::Map<String, Value> = names.iter().filter_map(|n| Some((n.clone(), json!(rows.get(&plain(n)).copied().flatten()?)))).collect();
        Ok(json!({ "ok": true, "rows": found }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;
    use std::time::Duration;

    fn shop(dir: &Path, list: bool) -> Databases {
        let db = Databases::new(dir);
        if list { db.create_list("Shop").unwrap() } else { db.create("Shop").unwrap() };
        for sql in [
            "CREATE TABLE suppliers (Name TEXT, Email TEXT)",
            "INSERT INTO suppliers VALUES ('Veltro', 'dana@veltro.example'), ('Ardent  Cells', 'sam@ardent.example'), ('Pike', NULL), ('pike', NULL)",
            "CREATE TABLE parts (Part TEXT, Supplier TEXT, Ask TEXT)",
            "INSERT INTO parts VALUES ('Pack', 'Veltro', 'dana@veltro.example'), ('Plate', ' veltro ', 'SAM@ardent.example'), ('Cell', 'ardent cells', NULL), ('Bolt', 'Pike', NULL), ('Glass', 'Lumen', NULL), ('Pane', 'lumen', NULL), ('Odd', NULL, NULL), ('Bare', '', NULL)",
        ] {
            db.query("Shop", sql, true, 10, Duration::from_secs(5)).unwrap();
        }
        db
    }
    fn held(db: &Databases, column: &str) -> Value {
        db.query("Shop", &format!("SELECT {column} FROM parts ORDER BY rowid"), false, 99, Duration::from_secs(5)).unwrap()["rows"].as_array().unwrap().iter().map(|r| r[0].clone()).collect()
    }
    fn link(db: &Databases, column: &str) -> Value {
        db.links("Shop").get("parts").and_then(|t| t.get(column)).cloned().unwrap_or(Value::Null)
    }

    #[test]
    fn a_column_of_names_links_to_the_rows_they_name_and_goes_back() {
        for list in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let db = shop(dir.path(), list);
            let before = held(&db, "Supplier");
            // Only looked at, nothing changes.
            let look = db.link_names("Shop", "parts", "Supplier", "suppliers", false, false).unwrap();
            assert_eq!(look, json!({ "ok": true, "names": 4, "found": 2, "missing": ["Lumen"], "missingCount": 1, "twice": ["Pike"] }));
            assert_eq!((held(&db, "Supplier"), link(&db, "Supplier")), (before.clone(), Value::Null));

            // Linked: a name two rows have, and one no row has, stay as they are.
            let done = db.link_names("Shop", "parts", "Supplier", "suppliers", false, true).unwrap();
            assert_eq!(held(&db, "Supplier"), json!(["1", "1", "2", "Pike", "Lumen", "lumen", null, ""]));
            assert_eq!(link(&db, "Supplier"), "suppliers");
            db.link_back("Shop", "parts", "Supplier", &json!({ "was": done["was"], "added": done["added"], "from": "suppliers", "to": null })).unwrap();
            assert_eq!((held(&db, "Supplier"), link(&db, "Supplier")), (before.clone(), Value::Null));

            // With the missing ones added, each once.
            let done = db.link_names("Shop", "parts", "Supplier", "suppliers", true, true).unwrap();
            assert_eq!(done["added"], json!([5]));
            assert_eq!(held(&db, "Supplier"), json!(["1", "1", "2", "Pike", "5", "5", null, ""]));
            assert_eq!(db.link_labels("Shop", "suppliers", &[5]).unwrap()["labels"], json!({ "5": "Lumen" }));
            assert_eq!(db.linked_from("Shop", "suppliers", 1).unwrap()["rows"].as_array().unwrap().len(), 2);
            // Columns that work themselves out read through it.
            db.set_work("Shop", "suppliers", "", &json!({ "name": "Parts", "kind": "add", "table": "parts", "link": "Supplier", "how": "count" })).unwrap();
            assert_eq!(db.query("Shop", "SELECT Parts FROM suppliers", false, 9, Duration::from_secs(5)).unwrap()["rows"], json!([[2], [1], [0], [0], [2]]));
            // Linking it once more finds nothing to change.
            assert_eq!(db.link_names("Shop", "parts", "Supplier", "suppliers", false, true).unwrap()["was"], json!([]));

            // Unlinked, it holds the names again, and that can be taken back too.
            let undone = db.unlink_names("Shop", "parts", "Supplier").unwrap();
            assert_eq!(held(&db, "Supplier"), json!(["Veltro", "Veltro", "Ardent  Cells", "Pike", "Lumen", "Lumen", null, ""]));
            assert_eq!(link(&db, "Supplier"), Value::Null);
            db.link_back("Shop", "parts", "Supplier", &json!({ "was": undone["was"], "to": undone["to"] })).unwrap();
            assert_eq!(held(&db, "Supplier"), json!(["1", "1", "2", "Pike", "5", "5", null, ""]));
            assert_eq!(link(&db, "Supplier"), "suppliers");
        }
    }

    #[test]
    fn a_teams_list_names_the_linked_row_by_its_id_in_a_column_of_words_too() {
        let dir = tempfile::tempdir().unwrap();
        let db = shop(dir.path(), true);
        db.link_names("Shop", "parts", "Supplier", "suppliers", false, true).unwrap();
        let doc: Value = serde_json::from_str(&std::fs::read_to_string(dir.path().join("databases/Shop.list.json")).unwrap()).unwrap();
        let rows = |t: &str| doc["tables"].as_array().unwrap().iter().find(|x| x["id"] == t).unwrap()["rows"].clone();
        assert_eq!(rows("parts")[0]["cells"]["Supplier"], rows("suppliers")[0]["id"]);
        assert_eq!(rows("parts")[4]["cells"]["Supplier"], "Lumen");
        // Another device reads the names still to be linked, too.
        let other = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(other.path().join("databases")).unwrap();
        std::fs::copy(dir.path().join("databases/Shop.list.json"), other.path().join("databases/Shop.list.json")).unwrap();
        assert_eq!(held(&Databases::new(other.path()), "Supplier"), json!(["1", "1", "2", "Pike", "Lumen", "lumen", null, ""]));
    }

    #[test]
    fn names_are_found_by_another_column_when_it_holds_them() {
        let dir = tempfile::tempdir().unwrap();
        let db = shop(dir.path(), false);
        let done = db.link_names("Shop", "parts", "Ask", "suppliers", false, true).unwrap();
        assert_eq!((done["by"].clone(), done["found"].clone(), done["names"].clone()), (json!("Email"), json!(2), json!(2)));
        assert_eq!(held(&db, "Ask"), json!(["1", "2", null, null, null, null, null, null]));
        assert!(db.link_names("Shop", "parts", "Nope", "suppliers", false, true).is_err());
        assert!(db.link_names("Shop", "parts", "Part", "nope", false, true).is_err());
        assert_eq!(db.rows_named("Shop", "suppliers", &["VELTRO".into(), "Pike".into(), "No one".into()]).unwrap()["rows"], json!({ "VELTRO": 1 }));
    }

    #[test]
    fn a_row_that_cannot_be_added_leaves_everything_as_it_was() {
        let dir = tempfile::tempdir().unwrap();
        let db = shop(dir.path(), false);
        db.query("Shop", "CREATE TABLE makers (Name TEXT, Town TEXT NOT NULL)", true, 9, Duration::from_secs(5)).unwrap();
        db.query("Shop", "INSERT INTO makers VALUES ('Veltro', 'Turin')", true, 9, Duration::from_secs(5)).unwrap();
        let before = held(&db, "Supplier");
        assert!(db.link_names("Shop", "parts", "Supplier", "makers", true, true).unwrap_err().contains("could not be added to makers"));
        assert_eq!((held(&db, "Supplier"), link(&db, "Supplier")), (before, Value::Null));
    }

    #[test]
    fn a_column_of_numbers_keeps_its_row_numbers() {
        let dir = tempfile::tempdir().unwrap();
        let db = shop(dir.path(), false);
        db.query("Shop", "CREATE TABLE orders (What TEXT, Supplier INTEGER)", true, 9, Duration::from_secs(5)).unwrap();
        db.query("Shop", "INSERT INTO orders VALUES ('a', 2), ('b', 99), ('c', 'Veltro')", true, 9, Duration::from_secs(5)).unwrap();
        let read = |db: &Databases| db.query("Shop", "SELECT Supplier FROM orders", false, 9, Duration::from_secs(5)).unwrap()["rows"].clone();
        let done = db.link_names("Shop", "orders", "Supplier", "suppliers", false, true).unwrap();
        assert_eq!((done["names"].clone(), done["found"].clone()), (json!(1), json!(1)));
        assert_eq!(read(&db), json!([[2], [99], [1]]));
        db.unlink_names("Shop", "orders", "Supplier").unwrap();
        assert_eq!(read(&db), json!([[2], [99], [1]]));
    }
}
