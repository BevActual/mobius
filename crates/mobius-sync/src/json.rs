//! JSON files as CRDTs (docs/design/mobius-server.md, stage 2): what most apps keep. Objects merge key by key, so two
//! devices changing different fields of the same file both land. A list of objects that each carry a string `id`
//! (tasks, cards, rows) merges item by item: an item added on each device keeps both, an item edited on one and
//! moved on the other keeps both changes. Words a person writes (the fields in [`PROSE`]) merge as text. Any other
//! value, and any other list, is replaced whole: the last change of it wins. Whatever merges, the file is always valid
//! JSON.
//!
//! Apps number new things in a list, so two people adding at once can give two different things one id (`s3`). Each
//! item is therefore kept under a key of its own, never its id alone: both stay, and the later one shows under an id
//! made longer (`s3x4k2f9`).

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;

use serde_json::{Map as JsonMap, Number, Value};
use similar::{Algorithm, DiffOp};
use yrs::types::ToJson;
use yrs::any::Number as YNumber;
use yrs::{Any, Array, ArrayPrelim, ArrayRef, GetString, In, Map, MapPrelim, MapRef, Out, ReadTxn, TextPrelim, TransactionMut};

/// The key a list of objects with ids is marked with, inside the map it is kept as.
const LIST: &str = "~mobius";
const ITEMS: &str = "items";
const ORDER: &str = "order";
/// Between an item's id and what makes its key its own.
const KEY_MARK: char = '\u{1f}';
/// Fields holding a person's own words, kept as text so two people rewording one sticky note both keep their words.
/// Named one by one: a colour, a kind or a path merged letter by letter would be neither person's.
const PROSE: [&str; 12] = ["text", "body", "note", "notes", "description", "caption", "comment", "question", "answer", "front", "back", "help"];

fn any_of(v: &Value) -> Any {
    match v {
        Value::Null => Any::Null,
        Value::Bool(b) => Any::Bool(*b),
        Value::Number(n) => match n.as_i64() {
            Some(i) => Any::Number(YNumber::Int(i)),
            None => Any::Number(YNumber::Float(n.as_f64().unwrap_or(0.0))),
        },
        Value::String(s) => Any::String(Arc::from(s.as_str())),
        Value::Array(a) => Any::Array(a.iter().map(any_of).collect::<Vec<_>>().into()),
        Value::Object(o) => Any::Map(Arc::new(o.iter().map(|(k, v)| (k.clone(), any_of(v))).collect())),
    }
}

/// Whether this is a whole number the CRDT sends as a float, as it does with every one past 31 bits. Every date kept in
/// milliseconds is such a number: written back as `1798184257897.0`, an app that reads whole numbers can't read it.
fn came_as_float(f: f64) -> bool {
    f.fract() == 0.0 && f.abs() > f64::from(i32::MAX) && f.abs() < i64::MAX as f64
}

/// The value as it comes back from a document: what a file is compared as, so a number laid out another way is no change.
pub fn as_kept(v: &Value) -> Value {
    value_of_any(&any_of(v))
}

fn value_of_any(a: &Any) -> Value {
    match a {
        Any::Null | Any::Undefined => Value::Null,
        Any::Bool(b) => Value::Bool(*b),
        Any::Number(YNumber::Int(i)) => Value::Number((*i).into()),
        Any::Number(YNumber::Float(f)) if came_as_float(*f) => Value::Number((*f as i64).into()),
        Any::Number(YNumber::Float(f)) => Number::from_f64(*f).map_or(Value::Null, Value::Number),
        Any::String(s) => Value::String(s.to_string()),
        Any::Buffer(_) => Value::Null,
        Any::Array(a) => Value::Array(a.iter().map(value_of_any).collect()),
        Any::Map(m) => {
            let sorted: BTreeMap<&String, Value> = m.iter().map(|(k, v)| (k, value_of_any(v))).collect();
            Value::Object(sorted.into_iter().map(|(k, v)| (k.clone(), v)).collect())
        }
    }
}

/// The ids of a list that merges item by item, or `None` when it is a list replaced whole. An empty list counts as
/// one that does, so the first things two people put in it are both kept.
fn ids_of(a: &[Value]) -> Option<Vec<String>> {
    let mut seen = HashSet::new();
    let mut ids = Vec::with_capacity(a.len());
    for v in a {
        let id = v.as_object()?.get("id")?.as_str()?;
        if !seen.insert(id) {
            return None;
        }
        ids.push(id.to_string());
    }
    Some(ids)
}

/// A key for a new item: its id, and a random part no other item has.
fn new_key(id: &str) -> String {
    let mut b = [0u8; 5];
    // Without randomness the id alone is the key, as it was before keys had one.
    if getrandom::fill(&mut b).is_err() {
        return id.to_string();
    }
    let own: String = b.iter().map(|x| char::from(b"0123456789abcdefghijklmnopqrstuv"[usize::from(x % 32)])).collect();
    format!("{id}{KEY_MARK}{own}")
}

/// How a value is kept: an object as a map, a list with ids as a marked map of items and an order, a person's words as
/// text, anything else as it is. `field` is the name it is kept under.
fn input(field: &str, v: &Value) -> In {
    match v {
        Value::Object(o) if !o.contains_key(LIST) => In::Map(o.iter().map(|(k, v)| (k.as_str(), input(k, v))).collect::<MapPrelim>()),
        Value::String(s) if PROSE.contains(&field) => In::Text(TextPrelim::new(s.as_str()).into()),
        Value::Array(a) => match ids_of(a) {
            Some(ids) => {
                let keys: Vec<String> = ids.iter().map(|id| new_key(id)).collect();
                let items: MapPrelim = keys.iter().zip(a).map(|(key, v)| (key.as_str(), input("", v))).collect();
                let order: ArrayPrelim = keys.iter().map(|key| Any::String(Arc::from(key.as_str()))).collect();
                In::Map(MapPrelim::from([(LIST, In::Any(Any::String("list".into()))), (ITEMS, In::Map(items)), (ORDER, In::Array(order))]))
            }
            None => In::Any(any_of(v)),
        },
        other => In::Any(any_of(other)),
    }
}

fn is_list<T: ReadTxn>(m: &MapRef, txn: &T) -> bool {
    matches!(m.get(txn, LIST), Some(Out::Any(Any::String(s))) if s.as_ref() == "list")
}

/// A list's items in order, each with its key and as it shows. Things given one id on two devices at once are told
/// apart here, the same way on every device: the first key keeps the id, the others' get longer.
fn list_items<T: ReadTxn>(m: &MapRef, txn: &T) -> Vec<(String, Value)> {
    let Some(Out::YMap(items)) = m.get(txn, ITEMS) else { return vec![] };
    let order: Vec<String> = match m.get(txn, ORDER) {
        Some(Out::YArray(a)) => a.iter(txn).filter_map(|o| if let Out::Any(Any::String(s)) = o { Some(s.to_string()) } else { None }).collect(),
        _ => vec![],
    };
    let mut seen = HashSet::new();
    let mut out: Vec<(String, Value)> = Vec::new();
    for key in order {
        if seen.insert(key.clone())
            && let Some(v) = items.get(txn, &key)
        {
            let v = read(&v, txn);
            out.push((key, v));
        }
    }
    // An item whose place was lost in a merge goes at the end, the same on every device.
    let mut rest: Vec<(String, Out)> = items.iter(txn).filter(|(k, _)| !seen.contains(*k)).map(|(k, v)| (k.to_string(), v)).collect();
    rest.sort_by(|a, b| a.0.cmp(&b.0));
    out.extend(rest.into_iter().map(|(k, v)| (k, read(&v, txn))));

    let id = |v: &Value| v.get("id").and_then(Value::as_str).map(str::to_string);
    let mut holders: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for (i, (_, v)) in out.iter().enumerate() {
        if let Some(id) = id(v) {
            holders.entry(id).or_default().push(i);
        }
    }
    let mut taken: HashSet<String> = holders.keys().cloned().collect();
    let mut twice = HashSet::new();
    for (id, mut at) in holders {
        if at.len() < 2 {
            continue;
        }
        at.sort_by(|a, b| out[*a].0.cmp(&out[*b].0));
        for &i in &at[1..] {
            if out[i].1 == out[at[0]].1 {
                // The very same thing added on both: one is enough.
                twice.insert(i);
                continue;
            }
            let own = out[i].0.rsplit(KEY_MARK).next().unwrap_or_default().to_string();
            let mut longer = format!("{id}x{own}");
            while !taken.insert(longer.clone()) {
                longer.push('x');
            }
            out[i].1["id"] = Value::String(longer);
        }
    }
    let mut i = 0;
    out.retain(|_| {
        i += 1;
        !twice.contains(&(i - 1))
    });
    out
}

/// Reads a kept value back as JSON. Keys come out sorted, so every device writes the same bytes.
pub fn read<T: ReadTxn>(out: &Out, txn: &T) -> Value {
    match out {
        Out::Any(a) => value_of_any(a),
        Out::YText(t) => Value::String(t.get_string(txn)),
        Out::YMap(m) if is_list(m, txn) => Value::Array(list_items(m, txn).into_iter().map(|(_, v)| v).collect()),
        Out::YMap(m) => {
            let sorted: BTreeMap<String, Value> = m.iter(txn).map(|(k, v)| (k.to_string(), read(&v, txn))).collect();
            Value::Object(sorted.into_iter().collect::<JsonMap<_, _>>())
        }
        Out::YArray(a) => Value::Array(a.iter(txn).map(|o| read(&o, txn)).collect()),
        other => value_of_any(&other.to_json(txn)),
    }
}

/// Makes `map[key]` say `new` with as few changes as it can.
pub fn merge(map: &MapRef, txn: &mut TransactionMut, key: &str, new: &Value) {
    let now = map.get(txn, key);
    match (&now, new) {
        (Some(Out::YMap(m)), Value::Object(o)) if !is_list(m, txn) && !o.contains_key(LIST) => {
            let gone: Vec<String> = m.keys(txn).filter(|k| !o.contains_key(*k)).map(str::to_string).collect();
            for k in gone {
                m.remove(txn, &k);
            }
            for (k, v) in o {
                merge(m, txn, k, v);
            }
        }
        (Some(Out::YMap(m)), Value::Array(a)) if is_list(m, txn) && ids_of(a).is_some() => {
            let ids = ids_of(a).unwrap_or_default();
            let mut keys: HashMap<String, String> =
                list_items(m, txn).into_iter().filter_map(|(key, v)| Some((v.get("id")?.as_str()?.to_string(), key))).collect();
            let at: Vec<String> = ids.into_iter().map(|id| keys.remove(&id).unwrap_or_else(|| new_key(&id))).collect();
            let items = match m.get(txn, ITEMS) {
                Some(Out::YMap(items)) => items,
                _ => m.insert(txn, ITEMS, MapPrelim::default()),
            };
            let keep: HashSet<&str> = at.iter().map(String::as_str).collect();
            let gone: Vec<String> = items.keys(txn).filter(|k| !keep.contains(*k)).map(str::to_string).collect();
            for k in gone {
                items.remove(txn, &k);
            }
            for (key, v) in at.iter().zip(a) {
                merge(&items, txn, key, v);
            }
            let order = match m.get(txn, ORDER) {
                Some(Out::YArray(order)) => order,
                _ => m.insert(txn, ORDER, ArrayPrelim::default()),
            };
            set_order(&order, txn, &at);
        }
        (Some(old), _) if read(old, txn) == *new => {}
        (Some(Out::YText(t)), Value::String(new)) => {
            let old = t.get_string(txn);
            crate::doc::apply_edits(t, txn, &old, new);
        }
        _ => {
            map.insert(txn, key, input(key, new));
        }
    }
}

/// Edits a list's order (its items' keys) into `ids`: only the ones that moved, came or went are touched.
pub(crate) fn set_order(order: &ArrayRef, txn: &mut TransactionMut, ids: &[String]) {
    let old: Vec<String> = order.iter(txn).map(|o| if let Out::Any(Any::String(s)) = o { s.to_string() } else { String::new() }).collect();
    if old == ids {
        return;
    }
    let ops = similar::capture_diff_slices(Algorithm::Myers, &old, ids);
    // From the end back, so the places still to come stay right.
    for op in ops.iter().rev() {
        let (at, remove, insert) = match *op {
            DiffOp::Equal { .. } => continue,
            DiffOp::Delete { old_index, old_len, .. } => (old_index, old_len, &ids[0..0]),
            DiffOp::Insert { old_index, new_index, new_len } => (old_index, 0, &ids[new_index..new_index + new_len]),
            DiffOp::Replace { old_index, old_len, new_index, new_len } => (old_index, old_len, &ids[new_index..new_index + new_len]),
        };
        if remove > 0 {
            order.remove_range(txn, at as u32, remove as u32);
        }
        if !insert.is_empty() {
            order.insert_range(txn, at as u32, insert.iter().map(|s| Any::String(Arc::from(s.as_str()))));
        }
    }
}
