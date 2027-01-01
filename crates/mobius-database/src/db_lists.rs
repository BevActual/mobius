//! Lists: a database a team can change at once (docs/design/lists.md). A plain database is one SQLite file, which
//! sync sends whole, so two people changing it at the same time end with two copies. A list is kept as JSON instead,
//! `<name>.list.json`, in the shape sync merges row by row and field by field:
//!
//! ```json
//! { "mobius": "list",
//!   "tables": [{ "id": "clients", "columns": [{ "id": "name", "type": "TEXT" }],
//!                "rows": [{ "id": "r3f9c…", "cells": { "name": "Ana" } }] }],
//!   "choices": { "clients": { "stage": [{ "name": "Won", "colour": "green" }] } },
//!   "links": { "visits": { "client": "clients" } } }
//! ```
//!
//! The Database app still asks in SQL. So each device keeps a SQLite copy of the list beside it, in `.lists/` (a dot
//! folder: it never syncs), with what it last read (`<name>.state.json`: the list as it was, and each row's rowid
//! here). Before a list is read, a changed file is brought into the copy; after a statement changed the copy, only
//! what that statement changed is carried into the file. A link column holds a rowid, which is this device's own
//! number, so the file names the linked row by its id instead.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use rusqlite::types::{Value as Sql, ValueRef};
use rusqlite::Connection;
use serde_json::{json, Map, Value};

pub const EXT: &str = "list.json";
const COPIES: &str = ".lists";
/// More than this and a list is too large to keep as one JSON file.
pub const MAX_ROWS: usize = 20_000;
const MAX_BLOB: usize = 256 * 1024;

static HELD: Mutex<()> = Mutex::new(());

/// One list is read or changed at a time: bringing a file in rebuilds the copy a statement may be running on.
pub fn hold() -> MutexGuard<'static, ()> {
    HELD.lock().unwrap_or_else(|e| e.into_inner())
}

fn quote(ident: &str) -> String {
    format!("\"{}\"", ident.replace('"', "\"\""))
}

/// A column's type as SQL takes it: only what a type is written with.
fn type_ok(t: &str) -> String {
    t.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, ' ' | '_' | '(' | ')' | ',')).take(40).collect()
}

/// A column's default as SQL takes it: a number, a quoted text, or one of SQL's own words. Anything else (an
/// expression) is not kept: the file is other people's to write, and this goes into a statement.
fn default_ok(d: &str) -> Option<String> {
    let d = d.trim();
    let word = matches!(d.to_ascii_uppercase().as_str(), "NULL" | "TRUE" | "FALSE" | "CURRENT_TIMESTAMP" | "CURRENT_DATE" | "CURRENT_TIME");
    let text = d.len() >= 2 && d.starts_with('\'') && d.ends_with('\'') && !d[1..d.len() - 1].replace("''", "").contains('\'');
    let number = d.parse::<f64>().is_ok_and(f64::is_finite);
    (d.len() <= 200 && (word || text || number)).then(|| d.to_owned())
}

/// A table's numbered key: its one INTEGER PRIMARY KEY column, which SQLite numbers itself (it is the rowid).
fn key_of(columns: &[Value]) -> Option<&str> {
    let mut keys = columns.iter().filter(|c| c.get("key") == Some(&Value::Bool(true)));
    let key = keys.next()?;
    (keys.next().is_none() && type_ok(key.get("type").and_then(Value::as_str).unwrap_or("")).eq_ignore_ascii_case("INTEGER")).then(|| id_of(key)).flatten()
}

fn name_ok(n: &str) -> bool {
    !n.is_empty() && n.chars().count() <= 60 && !n.chars().any(|c| c.is_control() || c == '"') && !n.to_ascii_lowercase().starts_with("sqlite_")
}

fn new_id() -> String {
    let mut b = [0u8; 9];
    let _ = getrandom::fill(&mut b);
    format!("r{}", b.iter().map(|x| format!("{x:02x}")).collect::<String>())
}

/// Whether a text is a row's id, as `new_id` writes one.
fn is_id(t: &str) -> bool {
    t.len() == 19 && t.starts_with('r') && t[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

pub(crate) fn cell_out(v: ValueRef<'_>) -> Value {
    use base64::Engine as _;
    match v {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(i) => json!(i),
        ValueRef::Real(f) => serde_json::Number::from_f64(f).map_or(Value::Null, Value::Number),
        ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(b) if b.len() <= MAX_BLOB => json!({ "b64": base64::engine::general_purpose::STANDARD.encode(b) }),
        ValueRef::Blob(_) => Value::Null,
    }
}

fn cell_in(v: &Value) -> Sql {
    use base64::Engine as _;
    match v {
        Value::Null => Sql::Null,
        Value::Bool(b) => Sql::Integer(i64::from(*b)),
        Value::Number(n) => n.as_i64().map_or_else(|| Sql::Real(n.as_f64().unwrap_or(0.0)), Sql::Integer),
        Value::String(s) => Sql::Text(s.clone()),
        Value::Object(o) => match o.get("b64").and_then(Value::as_str).and_then(|t| base64::engine::general_purpose::STANDARD.decode(t).ok()) {
            Some(bytes) => Sql::Blob(bytes),
            None => Sql::Text(v.to_string()),
        },
        Value::Array(_) => Sql::Text(v.to_string()),
    }
}

/// An empty list's file.
pub fn empty() -> Value {
    json!({ "mobius": "list", "tables": [], "choices": {}, "links": {} })
}

fn tables_of(doc: &Value) -> &[Value] {
    doc.get("tables").and_then(Value::as_array).map_or(&[], Vec::as_slice)
}

fn id_of(v: &Value) -> Option<&str> {
    v.get("id").and_then(Value::as_str)
}

fn rows_of(table: &Value) -> &[Value] {
    table.get("rows").and_then(Value::as_array).map_or(&[], Vec::as_slice)
}

/// Each table's link columns and the table each points at.
fn links_of(doc: &Value) -> HashMap<(String, String), String> {
    let mut out = HashMap::new();
    for (table, columns) in doc.get("links").and_then(Value::as_object).into_iter().flatten() {
        for (column, to) in columns.as_object().into_iter().flatten() {
            if let Some(to) = to.as_str() {
                out.insert((table.clone(), column.clone()), to.to_owned());
            }
        }
    }
    out
}

/// Each row's rowid on this device, by table and row id.
type Rowids = BTreeMap<String, BTreeMap<String, i64>>;

/// One list: its file, and this device's copy of it.
pub struct List {
    file: PathBuf,
    copy: PathBuf,
    state: PathBuf,
}

struct State {
    /// The file's size and time when it was last read or written here.
    stamp: (u64, u128),
    /// The list as this device's copy holds it.
    base: Value,
    rows: Rowids,
}

fn stamp_of(file: &Path) -> (u64, u128) {
    std::fs::metadata(file).map_or((0, 0), |m| (m.len(), m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_nanos())))
}

impl List {
    /// The list called `stem` in `dir`.
    pub fn at(dir: &Path, stem: &str) -> List {
        let copies = dir.join(COPIES);
        List { file: dir.join(format!("{stem}.{EXT}")), copy: copies.join(format!("{stem}.sqlite")), state: copies.join(format!("{stem}.state.json")) }
    }

    pub fn file(&self) -> &Path {
        &self.file
    }

    /// This device's SQLite copy: what the Database app opens.
    pub fn copy(&self) -> &Path {
        &self.copy
    }

    pub fn exists(&self) -> bool {
        self.file.is_file() && !self.file.is_symlink()
    }

    /// The file as it is now. A file that is not a list's reads as an error, never as an empty list (which would
    /// then be written over it).
    pub fn read(&self) -> Result<Value, String> {
        let text = std::fs::read_to_string(&self.file).map_err(|e| format!("could not read the list: {e}"))?;
        let doc: Value = serde_json::from_str(&text).map_err(|_| "that list's file is not readable".to_owned())?;
        if doc.get("mobius").and_then(Value::as_str) != Some("list") {
            return Err("that file is not a list".into());
        }
        Ok(doc)
    }

    fn write(&self, doc: &Value) -> Result<(), String> {
        mobius_save::json(&self.file, doc).map_err(|e| format!("could not save the list: {e}"))
    }

    fn load_state(&self) -> Option<State> {
        let v: Value = serde_json::from_str(&std::fs::read_to_string(&self.state).ok()?).ok()?;
        let stamp = (v["size"].as_u64()?, v["time"].as_str()?.parse().ok()?);
        let rows = v["rows"].as_object()?.iter().map(|(t, ids)| (t.clone(), ids.as_object().into_iter().flatten().filter_map(|(id, n)| Some((id.clone(), n.as_i64()?))).collect())).collect();
        Some(State { stamp, base: v.get("base")?.clone(), rows })
    }

    fn save_state(&self, base: &Value, rows: &Rowids) -> Result<(), String> {
        let stamp = stamp_of(&self.file);
        let v = json!({ "size": stamp.0, "time": stamp.1.to_string(), "base": base, "rows": rows });
        mobius_save::whole(&self.state, v.to_string()).map_err(|e| format!("could not save the list's state: {e}"))
    }

    /// Each row's number in this device's copy, by table and row id.
    pub(crate) fn numbers(&self) -> HashMap<String, BTreeMap<String, i64>> {
        self.load_state().map(|s| s.rows.into_iter().collect()).unwrap_or_default()
    }

    fn connect(&self) -> Result<Connection, String> {
        if let Some(dir) = self.copy.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        Connection::open(&self.copy).map_err(|e| e.to_string())
    }

    /// Makes the copy say what the file says, when the file changed since it was last read (or there is no copy
    /// yet). Call it holding `hold()`.
    pub fn bring_in(&self) -> Result<(), String> {
        let state = self.load_state();
        if let Some(s) = &state
            && self.copy.is_file()
            && s.stamp == stamp_of(&self.file)
        {
            return Ok(());
        }
        let doc = self.read()?;
        let mut rows = state.map(|s| s.rows).unwrap_or_default();
        let mut conn = self.connect()?;
        fill(&mut conn, &doc, &mut rows)?;
        self.save_state(&doc, &rows)
    }

    /// Carries what a statement changed in the copy into the file. Call it holding `hold()`, after `bring_in`.
    pub fn send_out(&self, conn: &Connection) -> Result<(), String> {
        let Some(mut state) = self.load_state() else { return Err("the list was not read first".into()) };
        let mine = snapshot(conn, &state.base, &mut state.rows)?;
        if mine["tables"] == state.base["tables"] {
            return self.save_state_keeping(&state);
        }
        // The file changed under the statement (a sync round wrote it): only this statement's changes go onto it,
        // and the copy is made again from the result.
        let moved = state.stamp != stamp_of(&self.file);
        let out = if moved { carry(&state.base, &mine, &self.read()?) } else { mine };
        self.write(&out)?;
        if moved {
            let mut conn = self.connect()?;
            fill(&mut conn, &out, &mut state.rows)?;
        }
        self.save_state(&out, &state.rows)
    }

    /// Row ids given while reading (nothing else changed) are kept, with the stamp as it was.
    fn save_state_keeping(&self, state: &State) -> Result<(), String> {
        let v = json!({ "size": state.stamp.0, "time": state.stamp.1.to_string(), "base": state.base, "rows": state.rows });
        mobius_save::whole(&self.state, v.to_string()).map_err(|e| format!("could not save the list's state: {e}"))
    }

    /// A part of the file beside its tables (`choices`, `links` or `views`), set whole. Call it holding `hold()`. The copy's
    /// cells are then written as the new links read them: a column that now links names rows by id, and one that no
    /// longer does holds this device's plain numbers.
    pub fn set_part(&self, part: &str, value: Value) -> Result<(), String> {
        self.bring_in()?;
        let mut state = self.load_state().ok_or("the list was not read first")?;
        state.base[part] = value;
        let conn = self.connect()?;
        let doc = snapshot(&conn, &state.base, &mut state.rows)?;
        self.write(&doc)?;
        self.save_state(&doc, &state.rows)
    }

    /// A list from a plain database's file: its tables and rows, with the choices and links kept beside it.
    pub fn make_from(&self, sqlite: &Path, choices: Value, links: Value) -> Result<(), String> {
        if self.file.exists() {
            return Err("there is already a list with that name".into());
        }
        let conn = Connection::open_with_flags(sqlite, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| e.to_string())?;
        let other: i64 = conn.query_row("SELECT count(*) FROM sqlite_schema WHERE type IN ('view', 'trigger') AND name NOT LIKE 'sqlite_%'", [], |r| r.get(0)).map_err(|e| e.to_string())?;
        if other > 0 {
            return Err("a list keeps tables only, and this database has views or triggers".into());
        }
        let mut rows = Rowids::new();
        let mut base = empty();
        base["choices"] = if choices.is_object() { choices } else { json!({}) };
        base["links"] = if links.is_object() { links } else { json!({}) };
        let doc = snapshot(&conn, &base, &mut rows)?;
        let plain: i64 = conn.query_row("SELECT count(*) FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'", [], |r| r.get(0)).map_err(|e| e.to_string())?;
        if tables_of(&doc).len() as i64 != plain {
            return Err("a list keeps ordinary tables only, and one of this database's tables has no row numbers".into());
        }
        drop(conn);
        self.write(&doc)?;
        let mut conn = self.connect()?;
        fill(&mut conn, &doc, &mut rows)?;
        self.save_state(&doc, &rows)
    }

    /// The copy as a plain database at `sqlite`, and the list gone. Gives the choices and links to keep beside it.
    pub fn make_plain(&self, sqlite: &Path) -> Result<(Value, Value), String> {
        if sqlite.exists() {
            return Err("there is already a database with that name".into());
        }
        self.bring_in()?;
        let doc = self.read()?;
        std::fs::copy(&self.copy, sqlite).map_err(|e| e.to_string())?;
        self.remove();
        Ok((doc["choices"].clone(), doc["links"].clone()))
    }

    /// The list's file moved to be `to`'s (another name or folder). This device's copy is made again there.
    pub fn move_to(&self, to: &List) -> Result<(), String> {
        if to.file.exists() {
            return Err("there is already a list with that name".into());
        }
        if let Some(dir) = to.file.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        std::fs::rename(&self.file, &to.file).map_err(|e| format!("could not move the list: {e}"))?;
        self.remove();
        Ok(())
    }

    /// The list and this device's copy, gone.
    pub fn remove(&self) {
        let _ = std::fs::remove_file(&self.file);
        let _ = std::fs::remove_file(&self.state);
        for extra in ["", "-journal", "-wal", "-shm"] {
            let mut p = self.copy.clone().into_os_string();
            p.push(extra);
            let _ = std::fs::remove_file(PathBuf::from(p));
        }
        if let Some(dir) = self.copy.parent() {
            let _ = std::fs::remove_dir(dir);
        }
    }
}

/// The copy's ordinary tables, in name order.
pub(crate) fn plain_tables(conn: &Connection) -> Result<Vec<String>, String> {
    let mut stmt = conn.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map_err(|e| e.to_string())?;
    let names: Vec<String> = stmt.query_map([], |r| r.get(0)).map_err(|e| e.to_string())?.flatten().collect();
    Ok(names)
}

/// The copy as a list's file: every ordinary table and its rows. Rows keep the place they have in `base`, new ones
/// follow; a row not seen before gets a new id (noted in `rowids`). `choices` and `links` are `base`'s.
fn snapshot(conn: &Connection, base: &Value, rowids: &mut Rowids) -> Result<Value, String> {
    let links = links_of(base);
    let names = plain_tables(conn)?;
    // Rows need ids before a link can name them: every table's first.
    let mut numbers: HashMap<String, Vec<i64>> = HashMap::new();
    let mut total = 0usize;
    for table in &names {
        let Ok(mut stmt) = conn.prepare(&format!("SELECT rowid FROM {} ORDER BY rowid", quote(table))) else { continue };
        let found: Vec<i64> = stmt.query_map([], |r| r.get(0)).map_err(|e| e.to_string())?.flatten().collect();
        total += found.len();
        if total > MAX_ROWS {
            return Err(format!("a list holds at most {MAX_ROWS} rows"));
        }
        let ids = rowids.entry(table.clone()).or_default();
        let here: HashSet<i64> = found.iter().copied().collect();
        ids.retain(|_, n| here.contains(n));
        let known: HashSet<i64> = ids.values().copied().collect();
        for n in &found {
            if !known.contains(n) {
                ids.insert(new_id(), *n);
            }
        }
        numbers.insert(table.clone(), found);
    }
    rowids.retain(|t, _| numbers.contains_key(t));
    let by_number: HashMap<&str, HashMap<i64, &str>> = rowids.iter().map(|(t, ids)| (t.as_str(), ids.iter().map(|(id, n)| (*n, id.as_str())).collect())).collect();

    let mut tables = Vec::new();
    for table in names.iter().filter(|t| numbers.contains_key(*t)) {
        let mut info = conn.prepare(&format!("PRAGMA table_info({})", quote(table))).map_err(|e| e.to_string())?;
        let described: Vec<(String, String, Option<String>, i64)> = info.query_map([], |r| Ok((r.get(1)?, r.get(2)?, r.get(4)?, r.get(5)?))).map_err(|e| e.to_string())?.flatten().collect();
        let one_key = described.iter().filter(|c| c.3 > 0).count() == 1;
        let columns: Vec<(String, Value)> = described
            .into_iter()
            .map(|(name, kind, default, pk)| {
                let mut c = json!({ "id": name, "type": kind });
                if pk > 0 && one_key && kind.eq_ignore_ascii_case("INTEGER") {
                    c["key"] = json!(true);
                }
                if let Some(d) = default.as_deref().and_then(default_ok) {
                    c["default"] = json!(d);
                }
                (name, c)
            })
            .collect();
        let mut stmt = conn.prepare(&format!("SELECT rowid, * FROM {}", quote(table))).map_err(|e| e.to_string())?;
        let mut found = stmt.query([]).map_err(|e| e.to_string())?;
        let mut rows: HashMap<&str, Value> = HashMap::new();
        while let Some(row) = found.next().map_err(|e| e.to_string())? {
            let number: i64 = row.get(0).map_err(|e| e.to_string())?;
            let Some(id) = by_number.get(table.as_str()).and_then(|m| m.get(&number)) else { continue };
            let mut cells = Map::new();
            for (i, (column, _)) in columns.iter().enumerate() {
                let mut v = row.get_ref(i + 1).map_or(Value::Null, cell_out);
                // A link is written as the other row's id: its rowid is only this device's number for it.
                // A column of words holds that number as words; words that are no row's number stay as they are.
                if let Some(to) = links.get(&(table.clone(), column.clone())) {
                    let row = |n: i64| by_number.get(to.as_str()).and_then(|m| m.get(&n)).map(|id| json!(id));
                    if let Some(n) = v.as_i64() {
                        v = row(n).unwrap_or(Value::Null);
                    } else if let Some(id) = v.as_str().and_then(|t| t.trim().parse().ok()).and_then(row) {
                        v = id;
                    }
                }
                if !v.is_null() {
                    cells.insert(column.clone(), v);
                }
            }
            rows.insert(id, json!({ "id": id, "cells": cells }));
        }
        let mut ordered = Vec::with_capacity(rows.len());
        let before = tables_of(base).iter().find(|t| id_of(t) == Some(table));
        for id in before.map(rows_of).unwrap_or_default().iter().filter_map(id_of) {
            if let Some(row) = rows.remove(id) {
                ordered.push(row);
            }
        }
        for n in &numbers[table] {
            if let Some(row) = by_number.get(table.as_str()).and_then(|m| m.get(n)).and_then(|id| rows.remove(id)) {
                ordered.push(row);
            }
        }
        let columns: Vec<Value> = columns.into_iter().map(|(_, c)| c).collect();
        tables.push(json!({ "id": table, "columns": columns, "rows": ordered }));
    }
    // Everything else the file holds (choices, links, the team's views, parts a later version adds) stays as it is.
    let mut doc = base.as_object().cloned().unwrap_or_default();
    doc.insert("mobius".into(), json!("list"));
    doc.insert("tables".into(), Value::Array(tables));
    for part in ["choices", "links"] {
        if !doc.get(part).is_some_and(Value::is_object) {
            doc.insert(part.into(), json!({}));
        }
    }
    Ok(Value::Object(doc))
}

/// Makes the copy hold what `doc` says. A row keeps the rowid it had here; a new one gets the next.
fn fill(conn: &mut Connection, doc: &Value, rowids: &mut Rowids) -> Result<(), String> {
    let links = links_of(doc);
    let tables: Vec<&Value> = tables_of(doc).iter().filter(|t| id_of(t).is_some_and(name_ok)).collect();
    let names: HashSet<&str> = tables.iter().filter_map(|t| id_of(t)).collect();
    rowids.retain(|t, _| names.contains(t.as_str()));
    for table in &tables {
        let ids = rowids.entry(id_of(table).unwrap_or_default().to_owned()).or_default();
        let here: HashSet<&str> = rows_of(table).iter().filter_map(id_of).collect();
        ids.retain(|id, _| here.contains(id.as_str()));
        if let Some(key) = key_of(table.get("columns").and_then(Value::as_array).map_or(&[], Vec::as_slice)) {
            // A numbered key is the rowid, and every device must give a row the same number: the row's own, in the
            // file's order; of two rows with one number (each added on another device), the later takes the next.
            ids.clear();
            let mut taken = HashSet::new();
            let mut waiting = Vec::new();
            for row in rows_of(table) {
                let Some(id) = id_of(row).filter(|id| !ids.contains_key(*id)) else { continue };
                match row.get("cells").and_then(|c| c.get(key)).and_then(Value::as_i64).filter(|n| *n > 0 && taken.insert(*n)) {
                    Some(n) => {
                        ids.insert(id.to_owned(), n);
                    }
                    None => waiting.push(id),
                }
            }
            let mut next = taken.iter().copied().max().unwrap_or(0) + 1;
            for id in waiting {
                ids.insert(id.to_owned(), next);
                next += 1;
            }
            continue;
        }
        let mut next = ids.values().copied().max().unwrap_or(0) + 1;
        for id in rows_of(table).iter().filter_map(id_of) {
            if !ids.contains_key(id) {
                ids.insert(id.to_owned(), next);
                next += 1;
            }
        }
    }
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    for old in plain_tables(&tx)? {
        tx.execute(&format!("DROP TABLE {}", quote(&old)), []).map_err(|e| e.to_string())?;
    }
    for table in &tables {
        let name = id_of(table).unwrap_or_default();
        let mut seen = HashSet::new();
        let described = table.get("columns").and_then(Value::as_array).map_or(&[][..], Vec::as_slice);
        let key = key_of(described);
        let all: Vec<(&str, String)> = described
            .iter()
            .filter_map(|c| {
                let id = id_of(c)?;
                let mut def = type_ok(c.get("type").and_then(Value::as_str).unwrap_or(""));
                if key == Some(id) {
                    def.push_str(" PRIMARY KEY");
                }
                if let Some(d) = c.get("default").and_then(Value::as_str).and_then(default_ok) {
                    def.push_str(&format!(" DEFAULT {d}"));
                }
                Some((id, def))
            })
            .filter(|(c, _)| name_ok(c) && seen.insert(c.to_lowercase()))
            .collect();
        if all.is_empty() {
            continue;
        }
        let defs: Vec<String> = all.iter().map(|(c, t)| format!("{} {t}", quote(c))).collect();
        tx.execute(&format!("CREATE TABLE {} ({})", quote(name), defs.join(", ")), []).map_err(|e| e.to_string())?;
        // The numbered key is the rowid: it is not written a second time.
        let columns: Vec<&(&str, String)> = all.iter().filter(|(c, _)| key != Some(*c)).collect();
        let marks = vec!["?"; columns.len() + 1].join(", ");
        let cols: Vec<String> = std::iter::once("rowid".to_owned()).chain(columns.iter().map(|(c, _)| quote(c))).collect();
        let mut insert = tx.prepare(&format!("INSERT INTO {} ({}) VALUES ({marks})", quote(name), cols.join(", "))).map_err(|e| e.to_string())?;
        let mut done = HashSet::new();
        for row in rows_of(table) {
            let Some(id) = id_of(row).filter(|id| done.insert(*id)) else { continue };
            let Some(number) = rowids.get(name).and_then(|m| m.get(id)) else { continue };
            let mut values = vec![Sql::Integer(*number)];
            for (column, _) in &columns {
                let v = row.get("cells").and_then(|c| c.get(*column)).unwrap_or(&Value::Null);
                values.push(match (links.get(&(name.to_owned(), (*column).to_owned())), v.as_str()) {
                    // A row that has gone is nothing; words that never named a row (a name still to be linked) stay.
                    (Some(to), Some(other)) => rowids.get(to).and_then(|m| m.get(other)).map_or_else(|| if is_id(other) { Sql::Null } else { cell_in(v) }, |n| Sql::Integer(*n)),
                    _ => cell_in(v),
                });
            }
            insert.execute(rusqlite::params_from_iter(values)).map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())
}

/// `theirs` with what changed from `base` to `mine`: tables and rows that came or went, cells that changed, and a
/// table's columns when they changed. A row `theirs` no longer has stays gone.
fn carry(base: &Value, mine: &Value, theirs: &Value) -> Value {
    let find = |doc: &Value, id: &str| tables_of(doc).iter().find(|t| id_of(t) == Some(id)).cloned();
    let mut out = theirs.clone();
    let mut tables: Vec<Value> = tables_of(theirs).to_vec();
    // Tables that went here go there.
    tables.retain(|t| id_of(t).is_none_or(|id| find(base, id).is_none() || find(mine, id).is_some()));
    for my in tables_of(mine) {
        let Some(id) = id_of(my) else { continue };
        let Some(was) = find(base, id) else {
            if !tables.iter().any(|t| id_of(t) == Some(id)) {
                tables.push(my.clone());
            }
            continue;
        };
        let Some(their) = tables.iter_mut().find(|t| id_of(t) == Some(id)) else { continue };
        if my["columns"] != was["columns"] {
            their["columns"] = my["columns"].clone();
        }
        let before: HashMap<&str, &Value> = rows_of(&was).iter().filter_map(|r| Some((id_of(r)?, r))).collect();
        let now: HashMap<&str, &Value> = rows_of(my).iter().filter_map(|r| Some((id_of(r)?, r))).collect();
        let mut rows: Vec<Value> = rows_of(their).to_vec();
        rows.retain(|r| id_of(r).is_none_or(|id| !before.contains_key(id) || now.contains_key(id)));
        for row in &mut rows {
            let Some((b, m)) = id_of(row).and_then(|id| Some((*before.get(id)?, *now.get(id)?))) else { continue };
            let (empty_b, empty_m) = (Map::new(), Map::new());
            let (b, m) = (b["cells"].as_object().unwrap_or(&empty_b), m["cells"].as_object().unwrap_or(&empty_m));
            if !row["cells"].is_object() {
                row["cells"] = json!({});
            }
            let Some(cells) = row["cells"].as_object_mut() else { continue };
            for (k, v) in m {
                if b.get(k) != Some(v) {
                    cells.insert(k.clone(), v.clone());
                }
            }
            for k in b.keys().filter(|k| !m.contains_key(*k)) {
                cells.remove(k);
            }
        }
        let there: HashSet<String> = rows.iter().filter_map(id_of).map(str::to_owned).collect();
        for row in rows_of(my) {
            if id_of(row).is_some_and(|id| !before.contains_key(id) && !there.contains(id)) {
                rows.push(row.clone());
            }
        }
        their["rows"] = Value::Array(rows);
    }
    out["tables"] = Value::Array(tables);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(list: &List, sql: &str) {
        let _held = hold();
        list.bring_in().unwrap();
        let conn = Connection::open(list.copy()).unwrap();
        conn.execute(sql, []).unwrap();
        list.send_out(&conn).unwrap();
    }

    fn all(list: &List, sql: &str) -> Vec<String> {
        let _held = hold();
        list.bring_in().unwrap();
        let conn = Connection::open(list.copy()).unwrap();
        let mut stmt = conn.prepare(sql).unwrap();
        let n = stmt.column_count();
        let rows = stmt.query_map([], |r| Ok((0..n).map(|i| cell_out(r.get_ref(i).unwrap()).to_string()).collect::<Vec<_>>().join("|"))).unwrap();
        rows.flatten().collect()
    }

    fn new_list(dir: &Path, stem: &str) -> List {
        let list = List::at(dir, stem);
        std::fs::write(list.file(), empty().to_string()).unwrap();
        list
    }

    #[test]
    fn a_statement_changes_the_file_and_a_changed_file_changes_what_statements_see() {
        let dir = tempfile::tempdir().unwrap();
        let list = new_list(dir.path(), "Clients");
        run(&list, "CREATE TABLE clients (name TEXT, visits INTEGER)");
        run(&list, "INSERT INTO clients VALUES ('Ana', 2), ('Ben', NULL)");
        let doc = list.read().unwrap();
        assert_eq!(doc["tables"][0]["columns"], json!([{ "id": "name", "type": "TEXT" }, { "id": "visits", "type": "INTEGER" }]));
        assert_eq!(doc["tables"][0]["rows"][0]["cells"], json!({ "name": "Ana", "visits": 2 }));
        assert_eq!(doc["tables"][0]["rows"][1]["cells"], json!({ "name": "Ben" }));
        let ana = doc["tables"][0]["rows"][0]["id"].as_str().unwrap().to_owned();

        // Reading changes nothing: the file is not written again.
        let before = std::fs::read(list.file()).unwrap();
        assert_eq!(all(&list, "SELECT name FROM clients ORDER BY rowid"), ["\"Ana\"", "\"Ben\""]);
        assert_eq!(std::fs::read(list.file()).unwrap(), before);

        // Another device's change arrives in the file (as sync writes it): a new row first, and Ana's visits.
        let mut theirs = doc.clone();
        theirs["tables"][0]["rows"][0]["cells"]["visits"] = json!(3);
        theirs["tables"][0]["rows"].as_array_mut().unwrap().insert(0, json!({ "id": "rother", "cells": { "name": "Cy" } }));
        std::fs::write(list.file(), serde_json::to_string_pretty(&theirs).unwrap()).unwrap();
        assert_eq!(all(&list, "SELECT rowid, name, visits FROM clients ORDER BY rowid"), ["1|\"Ana\"|3", "2|\"Ben\"|null", "3|\"Cy\"|null"]);

        // A change here keeps every row's id and the order the file had.
        run(&list, "UPDATE clients SET visits = 9 WHERE name = 'Cy'");
        let doc = list.read().unwrap();
        let ids: Vec<&str> = doc["tables"][0]["rows"].as_array().unwrap().iter().filter_map(id_of).collect();
        assert_eq!(ids[0], "rother");
        assert_eq!(ids[1], ana);
        assert_eq!(doc["tables"][0]["rows"][0]["cells"]["visits"], 9);
        run(&list, "DELETE FROM clients WHERE name = 'Ana'");
        run(&list, "ALTER TABLE clients ADD COLUMN city TEXT");
        let doc = list.read().unwrap();
        assert_eq!(doc["tables"][0]["rows"].as_array().unwrap().len(), 2);
        assert_eq!(doc["tables"][0]["columns"][2], json!({ "id": "city", "type": "TEXT" }));

        // Parts of the file this code does not know stay through a change here.
        let mut later = doc.clone();
        later["views"] = json!([{ "id": "v1", "table": "clients", "name": "Regulars" }]);
        later["future"] = json!({ "x": 1 });
        std::fs::write(list.file(), later.to_string()).unwrap();
        run(&list, "UPDATE clients SET city = 'Faro'");
        let doc = list.read().unwrap();
        assert_eq!(doc["views"][0]["name"], "Regulars");
        assert_eq!(doc["future"], json!({ "x": 1 }));
    }

    #[test]
    fn a_link_names_the_other_row_by_its_id_whatever_its_number_is_on_each_device() {
        let dir = tempfile::tempdir().unwrap();
        let list = new_list(dir.path(), "Trips");
        run(&list, "CREATE TABLE hotels (name TEXT)");
        run(&list, "CREATE TABLE stays (who TEXT, hotel INTEGER)");
        run(&list, "INSERT INTO hotels VALUES ('Casa Amora'), ('LX Hotel')");
        run(&list, "INSERT INTO stays VALUES ('Ana', 2)");
        {
            let _held = hold();
            list.set_part("links", json!({ "stays": { "hotel": "hotels" } })).unwrap();
        }
        let doc = list.read().unwrap();
        let hotels = tables_of(&doc).iter().find(|t| id_of(t) == Some("hotels")).unwrap();
        let lx = hotels["rows"][1]["id"].as_str().unwrap();
        let stays = tables_of(&doc).iter().find(|t| id_of(t) == Some("stays")).unwrap();
        assert_eq!(stays["rows"][0]["cells"]["hotel"], lx);

        // A second device reads the same file with the hotels in another order: its numbers differ, the link holds.
        let other = tempfile::tempdir().unwrap();
        let there = List::at(other.path(), "Trips");
        let mut turned = doc.clone();
        let t = turned["tables"].as_array_mut().unwrap().iter_mut().find(|t| id_of(t) == Some("hotels")).unwrap();
        t["rows"].as_array_mut().unwrap().reverse();
        std::fs::write(there.file(), turned.to_string()).unwrap();
        assert_eq!(all(&there, "SELECT h.name FROM stays s JOIN hotels h ON h.rowid = s.hotel"), ["\"LX Hotel\""]);
        assert_eq!(all(&there, "SELECT hotel FROM stays"), ["1"]);
    }

    #[test]
    fn a_numbered_key_keeps_numbering_and_two_rows_with_one_number_get_the_same_two_on_every_device() {
        let dir = tempfile::tempdir().unwrap();
        let list = new_list(dir.path(), "Jobs");
        run(&list, "CREATE TABLE jobs (id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT 'New', due TEXT DEFAULT (date('now')))");
        run(&list, "INSERT INTO jobs (name) VALUES ('Roof'), ('Door')");
        let doc = list.read().unwrap();
        // The key and a plain default are kept; an expression is not, nor NOT NULL (a merge must never be refused).
        assert_eq!(doc["tables"][0]["columns"], json!([{ "id": "id", "type": "INTEGER", "key": true }, { "id": "name", "type": "TEXT", "default": "'New'" }, { "id": "due", "type": "TEXT" }]));
        assert_eq!(doc["tables"][0]["rows"][1]["cells"]["id"], 2);

        // Two devices each added a third job; the file sync made holds both, each numbered 3.
        let mut merged = doc.clone();
        let rows = merged["tables"][0]["rows"].as_array_mut().unwrap();
        rows.push(json!({ "id": "ra", "cells": { "id": 3, "name": "Gate" } }));
        rows.push(json!({ "id": "rb", "cells": { "id": 3, "name": "Wall" } }));
        for device in ["one", "two"] {
            let there = tempfile::tempdir().unwrap();
            let l = List::at(there.path(), device);
            std::fs::write(l.file(), merged.to_string()).unwrap();
            assert_eq!(all(&l, "SELECT id, name FROM jobs ORDER BY id"), ["1|\"Roof\"", "2|\"Door\"", "3|\"Gate\"", "4|\"Wall\""]);
            // The key still numbers new rows, and the next change writes Wall's new number.
            run(&l, "INSERT INTO jobs DEFAULT VALUES");
            assert_eq!(all(&l, "SELECT id, name FROM jobs WHERE id = 5"), ["5|\"New\""]);
            let after = l.read().unwrap();
            assert_eq!(after["tables"][0]["rows"][3]["cells"]["id"], 4);
        }
        assert_eq!(default_ok("1; DROP TABLE x"), None);
        assert_eq!(default_ok("'it''s'").as_deref(), Some("'it''s'"));
        assert_eq!(default_ok("'a' || 'b'"), None);
    }

    #[test]
    fn a_change_made_while_the_file_moved_lands_on_top_of_what_arrived() {
        let base = json!({ "mobius": "list", "choices": {}, "links": {}, "tables": [{ "id": "t", "columns": [{ "id": "a", "type": "TEXT" }, { "id": "b", "type": "TEXT" }], "rows": [
            { "id": "r1", "cells": { "a": "one", "b": "x" } }, { "id": "r2", "cells": { "a": "two" } }, { "id": "r3", "cells": { "a": "three" } }] }] });
        // Here: r1.a changed, r1.b cleared, r2 deleted, r4 added, table u added.
        let mut mine = base.clone();
        mine["tables"][0]["rows"] = json!([{ "id": "r1", "cells": { "a": "ONE" } }, { "id": "r3", "cells": { "a": "three" } }, { "id": "r4", "cells": { "a": "four" } }]);
        mine["tables"].as_array_mut().unwrap().push(json!({ "id": "u", "columns": [{ "id": "n", "type": "" }], "rows": [] }));
        // There: r1 gained nothing, r3 deleted, r5 added first, choices set.
        let mut theirs = base.clone();
        theirs["tables"][0]["rows"] = json!([{ "id": "r5", "cells": { "a": "five" } }, { "id": "r1", "cells": { "a": "one", "b": "x" } }, { "id": "r2", "cells": { "a": "two" } }]);
        theirs["choices"] = json!({ "t": { "a": [{ "name": "one", "colour": "red" }] } });
        let out = carry(&base, &mine, &theirs);
        assert_eq!(out["tables"][0]["rows"], json!([{ "id": "r5", "cells": { "a": "five" } }, { "id": "r1", "cells": { "a": "ONE" } }, { "id": "r4", "cells": { "a": "four" } }]));
        assert_eq!(out["tables"][1]["id"], "u");
        assert_eq!(out["choices"], theirs["choices"]);
        // Nothing changed here: what arrived stays as it is.
        assert_eq!(carry(&base, &base, &theirs), theirs);
    }

    #[test]
    fn a_database_becomes_a_list_and_a_plain_database_again() {
        let dir = tempfile::tempdir().unwrap();
        let sqlite = dir.path().join("Shop.sqlite");
        {
            let conn = Connection::open(&sqlite).unwrap();
            conn.execute_batch("CREATE TABLE items (name TEXT, price REAL, pic BLOB); INSERT INTO items VALUES ('Mug', 9.5, X'0102'), ('Cup', 4, NULL);").unwrap();
        }
        let list = List::at(dir.path(), "Shop");
        list.make_from(&sqlite, json!({ "items": { "name": [{ "name": "Mug", "colour": "green" }] } }), Value::Null).unwrap();
        assert!(list.make_from(&sqlite, Value::Null, Value::Null).is_err());
        std::fs::remove_file(&sqlite).unwrap();
        let doc = list.read().unwrap();
        assert_eq!(doc["choices"]["items"]["name"][0]["name"], "Mug");
        assert_eq!(doc["tables"][0]["rows"][0]["cells"], json!({ "name": "Mug", "price": 9.5, "pic": { "b64": "AQI=" } }));
        assert_eq!(all(&list, "SELECT name, price, hex(pic) FROM items ORDER BY rowid"), ["\"Mug\"|9.5|\"0102\"", "\"Cup\"|4.0|\"\""]);

        let (choices, links) = { let _held = hold(); list.make_plain(&sqlite).unwrap() };
        assert_eq!(choices["items"]["name"][0]["colour"], "green");
        assert_eq!(links, json!({}));
        assert!(!list.exists() && !dir.path().join(".lists").exists());
        let conn = Connection::open(&sqlite).unwrap();
        assert_eq!(conn.query_row("SELECT count(*) FROM items", [], |r| r.get::<_, i64>(0)).unwrap(), 2);

        // Views and tables without row numbers stay a plain database.
        conn.execute_batch("CREATE VIEW v AS SELECT 1").unwrap();
        drop(conn);
        assert!(List::at(dir.path(), "Shop").make_from(&sqlite, Value::Null, Value::Null).unwrap_err().contains("views"));
        // A file that is not a list's is never read as one.
        std::fs::write(dir.path().join("Odd.list.json"), "{\"tables\": 3}").unwrap();
        assert!(List::at(dir.path(), "Odd").bring_in().is_err());
    }
}
