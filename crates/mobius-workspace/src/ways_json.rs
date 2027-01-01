//! Try it both ways (ways.rs) for designs, whiteboards and task lists: joining two versions of one, and saying how they
//! differ in a person's words.
use std::collections::{BTreeMap, BTreeSet};

use serde_json::{Map, Value};

use super::{first_difference, short};
use crate::tasks::{Task, parse_line};

type Items<'a> = Vec<(&'a str, &'a Value)>;

/// A list whose things each have an id of their own, by it. `None` for any other list.
fn by_id(list: &[Value]) -> Option<Items<'_>> {
    let out: Items = list.iter().map(|v| v.get("id").and_then(Value::as_str).map(|id| (id, v))).collect::<Option<_>>()?;
    (out.iter().map(|(id, _)| id).collect::<BTreeSet<_>>().len() == out.len()).then_some(out)
}

fn find<'a>(list: &Items<'a>, id: &str) -> Option<&'a Value> {
    list.iter().find(|(i, _)| *i == id).map(|(_, v)| *v)
}

struct Merge {
    mine: bool,
    clashes: usize,
}

impl Merge {
    /// One value three times over. What only one side changed comes from that side; things in a list are told apart by
    /// their ids, and their fields one by one. `None` is a value that is not there.
    fn value(&mut self, base: Option<&Value>, this: Option<&Value>, real: Option<&Value>) -> Option<Value> {
        if this == base {
            return real.cloned();
        }
        if real == base || this == real {
            return this.cloned();
        }
        match (this, real) {
            (Some(Value::Object(t)), Some(Value::Object(r))) => {
                let b = base.and_then(Value::as_object);
                let keys: BTreeSet<&String> = t.keys().chain(r.keys()).collect();
                let out: Map<String, Value> = keys.into_iter().filter_map(|k| Some((k.clone(), self.value(b.and_then(|b| b.get(k)), t.get(k), r.get(k))?))).collect();
                return Some(Value::Object(out));
            }
            (Some(Value::Array(t)), Some(Value::Array(r))) => {
                let empty = Vec::new();
                let b = base.and_then(Value::as_array).unwrap_or(&empty);
                if let (Some(b), Some(t), Some(r)) = (by_id(b), by_id(t), by_id(r)) {
                    return Some(Value::Array(self.list(&b, &t, &r)));
                }
            }
            _ => {}
        }
        self.clashes += 1;
        if self.mine { real.cloned() } else { this.cloned() }
    }

    fn list(&mut self, b: &Items, t: &Items, r: &Items) -> Vec<Value> {
        let order = |of: &Items, other: &Items| -> Vec<String> { of.iter().filter(|(id, _)| find(other, id).is_some()).map(|(id, _)| (*id).to_owned()).collect() };
        // The order is the side's that changed it, and then what only the other side has goes after what it followed there.
        let (lead, other) = if order(t, b) == order(b, t) { (r, t) } else { (t, r) };
        let mut out: Vec<(&str, Value)> = lead.iter().filter_map(|(id, _)| Some((*id, self.value(find(b, id), find(t, id), find(r, id))?))).collect();
        for (n, (id, _)) in other.iter().enumerate() {
            if find(lead, id).is_none()
                && let Some(v) = self.value(find(b, id), find(t, id), find(r, id))
            {
                let at = other[..n].iter().rev().find_map(|(before, _)| out.iter().position(|(i, _)| i == before)).map_or(0, |i| i + 1);
                out.insert(at, (*id, v));
            }
        }
        out.into_iter().map(|(_, v)| v).collect()
    }
}

/// Everything with an id, wherever it is.
fn things<'a>(v: &'a Value, out: &mut BTreeMap<&'a str, &'a Value>) {
    match v {
        Value::Object(o) => {
            if let Some(id) = v.get("id").and_then(Value::as_str) {
                out.entry(id).or_insert(v);
            }
            o.values().for_each(|v| things(v, out));
        }
        Value::Array(a) => a.iter().for_each(|v| things(v, out)),
        _ => {}
    }
}

/// `v` with every id in `new` changed, where a thing has it and where another points to it. A person's words stay.
fn renamed(v: &Value, new: &BTreeMap<String, String>) -> Value {
    let name = |s: &String| new.get(s).unwrap_or(s).clone();
    match v {
        Value::String(s) => Value::String(name(s)),
        Value::Array(a) => Value::Array(a.iter().map(|v| renamed(v, new)).collect()),
        Value::Object(o) => Value::Object(o.iter().map(|(k, v)| (name(k), if matches!(k.as_str(), "text" | "name") { v.clone() } else { renamed(v, new) })).collect()),
        other => other.clone(),
    }
}

/// Two versions of a JSON file that came from one, joined thing by thing. Where both changed the same field of the same
/// thing, `this` (or `real`, when `mine`) is taken, and the number of such places is given. `None` when one is not JSON.
pub fn join_json(path: &str, base: &str, this: &str, real: &str, mine: bool) -> Option<(String, usize)> {
    let read = |t: &str| serde_json::from_str::<Value>(t).ok();
    let (base, mut this, real) = (read(base)?, read(this)?, read(real)?);
    // Apps number new things, so each side can have made a different one with the same id: both are kept.
    let new: BTreeMap<String, String> = {
        let (mut b, mut t, mut r) = (BTreeMap::new(), BTreeMap::new(), BTreeMap::new());
        things(&base, &mut b);
        things(&this, &mut t);
        things(&real, &mut r);
        let mut taken: BTreeSet<String> = t.keys().chain(r.keys()).map(|id| (*id).to_owned()).collect();
        t.iter().filter(|(id, v)| !b.contains_key(*id) && r.get(*id).is_some_and(|o| o != *v)).map(|(id, _)| {
            let mut longer = format!("{id}w");
            while !taken.insert(longer.clone()) {
                longer.push('w');
            }
            ((*id).to_owned(), longer)
        }).collect()
    };
    if !new.is_empty() {
        this = renamed(&this, &new);
    }
    let mut merge = Merge { mine, clashes: 0 };
    let doc = merge.value(Some(&base), Some(&this), Some(&real))?;
    let text = if path.starts_with("designs/") && doc.is_object() {
        crate::design::write(&doc)
    } else if let (true, Some(items)) = (path.starts_with("boards/"), doc["items"].as_array()) {
        // As Whiteboard writes it: a thing to a line.
        let rest: String = doc.as_object().into_iter().flatten().filter(|(k, _)| *k != "items").map(|(k, v)| format!("  {}: {v},\n", Value::String(k.clone()))).collect();
        let lines: Vec<String> = items.iter().map(|i| format!("    {i}")).collect();
        format!("{{\n{rest}  \"items\": [\n{}\n  ]\n}}\n", lines.join(",\n"))
    } else {
        serde_json::to_string_pretty(&doc).ok()? + "\n"
    };
    Some((text, merge.clashes))
}

/// A task list's lines, each known by its task's words (a task's notes and subtasks by its too), so that a task ticked
/// off or given another day is still that task.
fn task_lines(text: &str) -> Vec<(String, Value)> {
    let mut seen: BTreeMap<String, usize> = BTreeMap::new();
    let mut under = String::new();
    text.lines().map(|line| {
        let task = parse_line(line);
        let what = task.as_ref().map_or(line, |t| t.text.as_str());
        let inside = line.starts_with([' ', '\t']);
        let key = if inside { format!("{under}\n{what}") } else { what.to_owned() };
        if task.is_some() && !inside {
            under.clone_from(&key);
        }
        let n = seen.entry(key.clone()).or_default();
        *n += 1;
        (format!("{key}\n{n}"), Value::String(line.to_owned()))
    }).collect()
}

fn keyed(of: &[(String, Value)]) -> Items<'_> {
    of.iter().map(|(k, v)| (k.as_str(), v)).collect()
}

/// Two versions of a task list that came from one, joined task by task, with the places both changed as in `join_json`.
pub fn join_tasks(base: &str, this: &str, real: &str, mine: bool) -> (String, usize) {
    let (b, t, r) = (task_lines(base), task_lines(this), task_lines(real));
    let mut merge = Merge { mine, clashes: 0 };
    let lines = merge.list(&keyed(&b), &keyed(&t), &keyed(&r));
    let mut lines: Vec<String> = lines.iter().filter_map(Value::as_str).map(str::to_owned).collect();
    still_after(&mut lines, &[reworded(base, this), reworded(base, real)]);
    (lines.iter().map(|l| format!("{l}\n")).collect(), merge.clashes)
}

/// The tasks one version reworded, by their old words: as many in the same place.
fn reworded(base: &str, other: &str) -> BTreeMap<String, String> {
    let words = |t: &str| -> Vec<String> { t.lines().filter_map(parse_line).map(|t| t.text).collect() };
    let (a, b) = (words(base), words(other));
    let pairs = similar::capture_diff_slices(similar::Algorithm::Myers, &a, &b).into_iter().filter(|op| op.old_range().len() == op.new_range().len() && !matches!(op, similar::DiffOp::Equal { .. }));
    pairs.flat_map(|op| a[op.old_range()].iter().cloned().zip(b[op.new_range()].iter().cloned()).collect::<Vec<_>>()).filter(|(_, new)| !a.contains(new)).collect()
}

/// A task that waits for one the other version reworded still waits for it, under its new words.
fn still_after(lines: &mut [String], renamed: &[BTreeMap<String, String>]) {
    let there: BTreeSet<String> = lines.iter().filter_map(|l| parse_line(l)).map(|t| t.text).collect();
    for line in lines {
        for old in parse_line(line).map(|t| t.after).unwrap_or_default() {
            if let Some(new) = renamed.iter().filter_map(|r| r.get(&old)).find(|new| !there.contains(&old) && there.contains(*new)) {
                *line = line.replace(&format!(" (after \"{old}\")"), &format!(" (after \"{new}\")"));
            }
        }
    }
}

/// The things of a design or a whiteboard in order, each without the things inside it, which come after it.
fn parts<'a>(v: &'a Value, id: &'a str, out: &mut Vec<(&'a str, Value)>) {
    let Some(o) = v.as_object() else { return };
    let inside = |v: &'a Value| v.as_array().filter(|a| !a.is_empty()).and_then(|a| by_id(a));
    // An empty list is left out too, so that the first thing put in it is not also a change of what holds it.
    let own = o.iter().filter(|(_, v)| !v.as_array().is_some_and(Vec::is_empty) && inside(v).is_none()).map(|(k, v)| (k.clone(), v.clone())).collect();
    out.push((id, Value::Object(own)));
    for (id, v) in o.values().filter_map(inside).flatten() {
        parts(v, id, out);
    }
}

/// How two versions of a design or a whiteboard differ: the first words that do, else what was done to it; and how
/// many things differ.
pub fn json_difference(planned: &str, this: &str) -> Option<(String, String, usize)> {
    let (planned, this): (Value, Value) = (serde_json::from_str(planned).ok()?, serde_json::from_str(this).ok()?);
    let (mut a, mut b) = (Vec::new(), Vec::new());
    parts(&planned, "", &mut a);
    parts(&this, "", &mut b);
    let had: BTreeMap<&str, &Value> = a.iter().map(|(id, v)| (*id, v)).collect();
    let has: BTreeMap<&str, &Value> = b.iter().map(|(id, v)| (*id, v)).collect();
    let added = has.keys().filter(|id| !had.contains_key(*id)).count();
    let gone = had.keys().filter(|id| !has.contains_key(*id)).count();
    let changed = has.iter().filter(|(id, v)| had.get(*id).is_some_and(|o| o != *v)).count();
    let count = added + gone + changed;
    let words = |of: &[(&str, Value)]| of.iter().filter_map(|(_, v)| v["text"].as_str()).collect::<Vec<_>>().join("\n");
    if let Some((one, other, _)) = first_difference(&words(&a), &words(&b)) {
        return Some((one, other, count));
    }
    let said: Vec<String> = [(added, "added"), (changed, "changed"), (gone, "taken out")].iter().filter(|(n, _)| *n > 0).map(|(n, what)| format!("{n} {what}")).collect();
    (count > 0).then(|| ("As it was".to_owned(), said.join(", "), 1))
}

/// A task as a person says it: "Order the packs, due March 11".
fn said(task: &Task, year: bool) -> String {
    let day = |d: &str| chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d").map_or_else(|_| d.to_owned(), |d| d.format(if year { "%B %-d %Y" } else { "%B %-d" }).to_string());
    let mut out = short(&task.text);
    if let Some(due) = &task.due {
        out.push_str(&format!(", due {}", day(due)));
        if let Some(time) = &task.time {
            out.push_str(&format!(" {time}"));
        }
    }
    if let Some(start) = &task.start {
        out.push_str(&if start == crate::tasks::SOMEDAY { ", someday".to_owned() } else { format!(", planned for {}", day(start)) });
    }
    if let Some(every) = &task.repeat {
        out.push_str(&format!(", every {every}"));
    }
    for after in &task.after {
        out.push_str(&format!(", after {}", short(after)));
    }
    for (on, word) in [(task.flagged, ", flagged"), (task.done, ", done")] {
        if on {
            out.push_str(word);
        }
    }
    out
}

/// How two versions of a task list differ: the first task that does, and how many.
pub fn tasks_difference(planned: &str, this: &str) -> Option<(String, String, usize)> {
    let read = |t: &str| -> Vec<Task> { t.lines().filter_map(parse_line).collect() };
    let (mut gone, mut added, mut changed) = (read(planned), Vec::new(), Vec::new());
    for task in read(this) {
        match gone.iter().position(|g| g.text == task.text) {
            Some(i) => {
                let was = gone.remove(i);
                if was != task {
                    changed.push((was, task));
                }
            }
            None => added.push(task),
        }
    }
    let count = changed.len() + added.len().max(gone.len());
    if let Some((was, now)) = changed.first() {
        let (one, other) = (said(was, false), said(now, false));
        return Some(if one == other { (said(was, true), said(now, true), count) } else { (one, other, count) });
    }
    // Reworded, when the two share a word; else one was only added, or only taken out.
    let alike = |a: &Task, b: &Task| a.text.split_whitespace().any(|w| b.text.split_whitespace().any(|v| v.eq_ignore_ascii_case(w)));
    match (gone.first(), added.first()) {
        (Some(a), Some(b)) if alike(a, b) => Some((said(a, false), said(b, false), count)),
        (_, Some(b)) => Some((String::new(), said(b, false), count)),
        (Some(a), None) => Some((said(a, false), String::new(), count)),
        (None, None) => None,
    }
}
