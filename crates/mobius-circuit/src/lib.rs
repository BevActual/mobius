//! Circuits: what a circuit's file holds, what is wired to what, what is wrong with it, and what its voltages and
//! currents do over time. The file is `circuits/<folder>/<name>.json` (docs/agent/circuits.md); the parts there are, their
//! pins and settings are in `parts.json`, which the window draws from too, so the two never disagree.
//!
//! Wires join pins by name (`"R1.2"`) or meet at a joint, so what is connected never depends on where a line is drawn.
pub mod board;
mod nets;
mod solve;

pub use nets::{Net, Nets, Problem, Sort, check, nets};
pub use solve::{PATIENT, Run, State, pace, run};

use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::LazyLock;

/// One pin of a kind of part; `loose` ones may be left with nothing on them.
#[derive(Clone, Debug)]
pub struct Pin { pub id: String, pub loose: bool }

/// A kind of part, as `parts.json` has it.
#[derive(Clone, Debug)]
pub struct Kind { pub kind: String, pub name: String, pub pins: Vec<Pin>, pub settings: Vec<(String, Value, Option<(f64, f64)>)>, /** Its pins are the file's own. */ pub named: bool }

static KINDS: LazyLock<HashMap<String, Kind>> = LazyLock::new(|| {
    let table: Value = serde_json::from_str(include_str!("../parts.json")).expect("parts.json is read when this is built and tested");
    let text = |v: &Value| v.as_str().unwrap_or_default().to_owned();
    table["parts"].as_array().into_iter().flatten().map(|p| {
        let kind = Kind {
            kind: text(&p["kind"]), name: text(&p["name"]), named: p["named"] == true,
            pins: p["pins"].as_array().into_iter().flatten().map(|q| Pin { id: text(&q["id"]), loose: q["loose"] == true }).collect(),
            settings: p["settings"].as_array().into_iter().flatten().map(|s| (text(&s["key"]), s["default"].clone(), s["min"].as_f64().zip(s["max"].as_f64()))).collect(),
        };
        (kind.kind.clone(), kind)
    }).collect()
});

pub fn kind(name: &str) -> Option<&'static Kind> { KINDS.get(name) }

/// A part in a circuit, with every setting filled in.
#[derive(Clone, Debug)]
pub struct Part { pub id: String, pub kind: &'static Kind, pub name: Option<String>, pub pins: Vec<Pin>, settings: HashMap<String, Value> }

impl Part {
    pub fn number(&self, key: &str) -> f64 { self.settings.get(key).and_then(number).unwrap_or(0.0) }
    pub fn word(&self, key: &str) -> &str { self.settings.get(key).and_then(Value::as_str).unwrap_or_default() }
    pub fn on(&self) -> bool { self.settings.get("on").and_then(Value::as_bool).unwrap_or(false) }
    /// "R2" or "U1 (Timer)": as the person sees it.
    pub fn called(&self) -> String { self.name.as_ref().map_or_else(|| self.id.clone(), |n| format!("{} ({n})", self.id)) }
}

/// Where a wire ends: the pin of a part, or a joint, by their places in the lists.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum End { Pin(usize, usize), Joint(usize) }

#[derive(Clone, Debug)]
pub struct Wire { pub id: String, pub from: End, pub to: End }

#[derive(Clone, Debug, Default)]
pub struct Circuit { pub parts: Vec<Part>, pub joints: Vec<String>, pub wires: Vec<Wire>, /** What could not be read, and was left out. */ pub left_out: Vec<Problem> }

/// A value as a number, or as people write it: `10k`, `4k7`, `100n`, `4.7uF`, `1meg`. `m` is milli and `M` mega.
pub fn number(v: &Value) -> Option<f64> {
    if let Some(n) = v.as_f64() { return Some(n); }
    let text: String = v.as_str()?.chars().filter(|c| !c.is_whitespace()).collect();
    let digits = text.find(|c: char| !(c.is_ascii_digit() || ".+-".contains(c))).unwrap_or(text.len());
    let (head, tail) = text.split_at(digits);
    // An exponent: 1e-5.
    if let Some(rest) = tail.strip_prefix(['e', 'E']) {
        let end = rest.char_indices().find(|(i, c)| !(c.is_ascii_digit() || *i == 0 && "+-".contains(*c))).map_or(rest.len(), |(i, _)| i);
        if let Ok(n) = format!("{head}e{}", &rest[..end]).parse::<f64>() { return Some(n); }
    }
    let n: f64 = head.parse().ok()?;
    let mut rest = tail.chars();
    let by = if tail.to_lowercase().starts_with("meg") { rest = tail[3..].chars(); 1e6 } else {
        match rest.next() {
            Some('p') => 1e-12, Some('n') => 1e-9, Some('u' | 'µ' | 'μ') => 1e-6, Some('m') => 1e-3,
            Some('k' | 'K') => 1e3, Some('M') => 1e6, Some('G') => 1e9,
            Some('R' | 'r') => 1.0,
            _ => { rest = "".chars(); 1.0 }
        }
    };
    // 4k7: the letter stands where the point goes.
    let after: String = rest.take_while(char::is_ascii_digit).collect();
    let n = if after.is_empty() || head.contains('.') { n } else { format!("{head}.{after}").parse().ok()? };
    Some(n * by)
}

/// Read a circuit's file. Whatever cannot be read in it is left out and said, so one slip does not hide the rest.
pub fn read(text: &str) -> Result<Circuit, String> {
    let file: Value = serde_json::from_str(text).map_err(|e| format!("This is not a circuit: the file is not JSON ({e})."))?;
    if !file.is_object() { return Err("This is not a circuit: the file holds no object.".to_owned()); }
    let mut c = Circuit::default();
    let none = Vec::new();
    let list = |key: &str| file[key].as_array().unwrap_or(&none);
    let mut places: HashMap<String, usize> = HashMap::new();
    for (i, p) in list("parts").iter().enumerate() {
        let Some(id) = p["id"].as_str().map(str::trim).filter(|s| !s.is_empty()) else { c.left_out.push(Problem::wrong(None, format!("Part {} has no id.", i + 1))); continue };
        let Some(kind) = p["kind"].as_str().and_then(kind) else { c.left_out.push(Problem::wrong(Some(id), format!("{id} is no kind of part there is: {}.", p["kind"]))); continue };
        if id.contains('.') || places.contains_key(id) { c.left_out.push(Problem::wrong(Some(id), if id.contains('.') { format!("{id}: a part's id cannot have a point in it.") } else { format!("There are two parts called {id}.") })); continue; }
        let pins = if kind.named { p["pins"].as_array().unwrap_or(&none).iter().filter_map(Value::as_str).map(|id| Pin { id: id.to_owned(), loose: true }).collect() } else { kind.pins.clone() };
        let mut settings = HashMap::new();
        for (key, usual, range) in &kind.settings {
            let given = &p[key.as_str()];
            let mut v = match usual { Value::Number(_) => number(given).map(Value::from), Value::Bool(_) => given.as_bool().map(Value::from), _ => given.as_str().map(Value::from) };
            if v.is_none() && !given.is_null() { c.left_out.push(Problem::wrong(Some(id), format!("{id}: {given} is no {key}; {usual} is used."))); }
            if let (Some(n), Some((lo, hi))) = (v.as_ref().and_then(Value::as_f64), range) && !(*lo..=*hi).contains(&n) {
                c.left_out.push(Problem::wrong(Some(id), format!("{id}: {key} {n} is outside {lo} to {hi}.")));
                v = Some(Value::from(n.clamp(*lo, *hi)));
            }
            settings.insert(key.clone(), v.unwrap_or_else(|| usual.clone()));
        }
        places.insert(id.to_owned(), c.parts.len());
        c.parts.push(Part { id: id.to_owned(), kind, name: p["name"].as_str().filter(|n| !n.is_empty()).map(str::to_owned), pins, settings });
    }
    let mut joints: HashMap<String, usize> = HashMap::new();
    for j in list("joints") {
        if let Some(id) = j["id"].as_str() && !joints.contains_key(id) { joints.insert(id.to_owned(), c.joints.len()); c.joints.push(id.to_owned()); }
    }
    for (i, w) in list("wires").iter().enumerate() {
        let id = w["id"].as_str().map_or_else(|| format!("#{}", i + 1), str::to_owned);
        let end = |key: &str| -> Result<End, String> {
            let at = w[key].as_str().ok_or_else(|| format!("A wire ({id}) has no `{key}`."))?;
            if let Some(j) = joints.get(at) { return Ok(End::Joint(*j)); }
            let (part, pin) = at.split_once('.').ok_or_else(|| format!("A wire ({id}) goes to {at}, which is no joint and no pin (a pin is R1.2)."))?;
            let p = *places.get(part).ok_or_else(|| format!("A wire ({id}) goes to {at}, and there is no {part}."))?;
            let q = c.parts[p].pins.iter().position(|x| x.id == pin).ok_or_else(|| format!("A wire ({id}) goes to {at}, and {part} has no pin {pin}: it has {}.", c.parts[p].pins.iter().map(|x| x.id.as_str()).collect::<Vec<_>>().join(", ")))?;
            Ok(End::Pin(p, q))
        };
        match (end("from"), end("to")) {
            (Ok(from), Ok(to)) => c.wires.push(Wire { id, from, to }),
            (Err(e), _) | (_, Err(e)) => c.left_out.push(Problem { wire: Some(id), ..Problem::wrong(None, e) }),
        }
    }
    Ok(c)
}

/// What the window draws a circuit by: what is joined to what, and what is wrong with it.
pub fn look(text: &str) -> Result<Value, String> {
    let c = read(text)?;
    let n = nets(&c);
    let list: Vec<Value> = n.list.iter().map(|net| json!({
        "name": net.name, "ground": net.ground,
        "pins": net.pins.iter().map(|(p, q)| format!("{}.{}", c.parts[*p].id, c.parts[*p].pins[*q].id)).collect::<Vec<_>>(),
        "wires": net.wires.iter().map(|w| &c.wires[*w].id).collect::<Vec<_>>(), "joints": net.joints.iter().map(|j| &c.joints[*j]).collect::<Vec<_>>(),
    })).collect();
    Ok(json!({ "nets": list, "problems": check(&c, &n).iter().map(Problem::json).collect::<Vec<_>>() }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_are_read_as_people_write_them() {
        let close = |s: &str, n: f64| { let got = number(&json!(s)).unwrap(); assert!((got - n).abs() <= n.abs() * 1e-12, "{s}: {got}"); };
        for (s, n) in [("10k", 1e4), ("4k7", 4700.0), ("4.7uF", 4.7e-6), ("100 nF", 1e-7), ("2R2", 2.2), ("1meg", 1e6), ("1M", 1e6), ("5m", 5e-3), ("330", 330.0), ("1e-5", 1e-5), ("12 V", 12.0), ("22pF", 22e-12), ("-3", -3.0)] { close(s, n); }
        assert_eq!(number(&json!(330)), Some(330.0));
        assert_eq!(number(&json!("lots")), None);
    }

    #[test]
    fn what_cannot_be_read_is_said_and_the_rest_stays() {
        let c = read(&json!({ "version": 1, "parts": [
            { "id": "R1", "kind": "resistor", "value": "10k" }, { "id": "R1", "kind": "led" }, { "id": "X", "kind": "flux capacitor" },
            { "id": "R2", "kind": "resistor", "value": -5 }, { "id": "U1", "kind": "chip", "pins": ["VCC", "GND"] },
        ], "wires": [{ "id": "a", "from": "R1.1", "to": "U1.VCC" }, { "id": "b", "from": "R1.3", "to": "U1.GND" }, { "id": "c", "from": "R9.1", "to": "R1.1" }] }).to_string()).unwrap();
        assert_eq!(c.parts.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), ["R1", "R2", "U1"]);
        assert_eq!(c.parts[0].number("value"), 10_000.0);
        assert_eq!(c.wires.len(), 1);
        let said: Vec<&str> = c.left_out.iter().map(|p| p.says.as_str()).collect();
        assert!(said.iter().any(|s| s.contains("two parts called R1")) && said.iter().any(|s| s.contains("flux")) && said.iter().any(|s| s.contains("outside")) && said.iter().any(|s| s.contains("has no pin 3: it has 1, 2")) && said.iter().any(|s| s.contains("no R9")), "{said:?}");
        assert!(read("not json").is_err());
    }
}
