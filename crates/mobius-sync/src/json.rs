//! JSON files as CRDTs (docs/design/mobius-server.md, stage 2): what most apps keep. Objects merge key by key, so two
//! devices changing different fields of the same file both land. A list of objects that each carry a string `id`
//! (tasks, cards, rows) merges item by item: an item added on each device keeps both, an item edited on one and
//! moved on the other keeps both changes. Any other value, and any other list, is replaced whole: the last change of
//! it wins. Whatever merges, the file is always valid JSON.

use std::collections::{BTreeMap, HashSet};
use std::sync::Arc;

use serde_json::{Map as JsonMap, Number, Value};
use similar::{Algorithm, DiffOp};
use yrs::types::ToJson;
use yrs::any::Number as YNumber;
use yrs::{Any, Array, ArrayPrelim, ArrayRef, In, Map, MapPrelim, MapRef, Out, ReadTxn, TransactionMut};

/// The key a list of objects with ids is marked with, inside the map it is kept as.
const LIST: &str = "~mobius";
const ITEMS: &str = "items";
const ORDER: &str = "order";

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

fn value_of_any(a: &Any) -> Value {
    match a {
        Any::Null | Any::Undefined => Value::Null,
        Any::Bool(b) => Value::Bool(*b),
        Any::Number(YNumber::Int(i)) => Value::Number((*i).into()),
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

/// The ids of a list that merges item by item, or `None` when it is a list replaced whole.
fn ids_of(a: &[Value]) -> Option<Vec<String>> {
    if a.is_empty() {
        return None;
    }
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

/// How a value is kept: an object as a map, a list with ids as a marked map of items and an order, anything else
/// as it is.
fn input(v: &Value) -> In {
    match v {
        Value::Object(o) if !o.contains_key(LIST) => In::Map(o.iter().map(|(k, v)| (k.as_str(), input(v))).collect::<MapPrelim>()),
        Value::Array(a) => match ids_of(a) {
            Some(ids) => {
                let items: MapPrelim = ids.iter().zip(a).map(|(id, v)| (id.as_str(), input(v))).collect();
                let order: ArrayPrelim = ids.iter().map(|id| Any::String(Arc::from(id.as_str()))).collect();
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

/// Reads a kept value back as JSON. Keys come out sorted, so every device writes the same bytes.
pub fn read<T: ReadTxn>(out: &Out, txn: &T) -> Value {
    match out {
        Out::Any(a) => value_of_any(a),
        Out::YMap(m) if is_list(m, txn) => {
            let Some(Out::YMap(items)) = m.get(txn, ITEMS) else { return Value::Array(vec![]) };
            let order: Vec<String> = match m.get(txn, ORDER) {
                Some(Out::YArray(a)) => a.iter(txn).filter_map(|o| if let Out::Any(Any::String(s)) = o { Some(s.to_string()) } else { None }).collect(),
                _ => vec![],
            };
            let mut seen = HashSet::new();
            let mut out = Vec::new();
            for id in order {
                if seen.insert(id.clone())
                    && let Some(v) = items.get(txn, &id)
                {
                    out.push(read(&v, txn));
                }
            }
            // An item whose place was lost in a merge goes at the end, the same on every device.
            let mut rest: Vec<(String, Out)> = items.iter(txn).filter(|(k, _)| !seen.contains(*k)).map(|(k, v)| (k.to_string(), v)).collect();
            rest.sort_by(|a, b| a.0.cmp(&b.0));
            out.extend(rest.iter().map(|(_, v)| read(v, txn)));
            Value::Array(out)
        }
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
            let items = match m.get(txn, ITEMS) {
                Some(Out::YMap(items)) => items,
                _ => m.insert(txn, ITEMS, MapPrelim::default()),
            };
            let keep: HashSet<&str> = ids.iter().map(String::as_str).collect();
            let gone: Vec<String> = items.keys(txn).filter(|k| !keep.contains(*k)).map(str::to_string).collect();
            for k in gone {
                items.remove(txn, &k);
            }
            for (id, v) in ids.iter().zip(a) {
                merge(&items, txn, id, v);
            }
            let order = match m.get(txn, ORDER) {
                Some(Out::YArray(order)) => order,
                _ => m.insert(txn, ORDER, ArrayPrelim::default()),
            };
            set_order(&order, txn, &ids);
        }
        (Some(old), _) if read(old, txn) == *new => {}
        _ => {
            map.insert(txn, key, input(new));
        }
    }
}

/// Edits a list's order (ids) into `ids`: only the ids that moved, came or went are touched.
fn set_order(order: &ArrayRef, txn: &mut TransactionMut, ids: &[String]) {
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
