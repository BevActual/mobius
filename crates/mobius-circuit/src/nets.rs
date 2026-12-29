//! What is wired to what, and what is wrong with it before anything is worked out.
use crate::{Circuit, End};

/// Something to put right (`stops` says the circuit cannot work as drawn), and the part or wire it is about.
#[derive(Clone, Debug, PartialEq)]
pub struct Problem { pub part: Option<String>, pub wire: Option<String>, pub joint: Option<String>, pub says: String, pub stops: bool, pub sort: Sort, /** The legs it is about, where it is about legs with nothing on them. */ pub legs: Vec<String> }

/// What a problem says of the work: that something in it is wrong, that it is not finished, or only how it is counted.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Sort { #[default] Mistake, Unfinished, Fact }

impl Problem {
    pub fn wrong(part: Option<&str>, says: String) -> Problem { Problem { part: part.map(str::to_owned), wire: None, joint: None, says, stops: true, sort: Sort::Mistake, legs: Vec::new() } }
    pub fn note(part: Option<&str>, says: String) -> Problem { Problem { stops: false, ..Problem::wrong(part, says) } }
    fn unfinished(self, legs: &[&str]) -> Problem { Problem { sort: Sort::Unfinished, legs: legs.iter().map(|l| (*l).to_owned()).collect(), ..self } }
    fn fact(self) -> Problem { Problem { sort: Sort::Fact, ..self } }
    /// Whether this was there already in what `old` says: the same, or more legs of the same part left open.
    pub fn was_in(&self, old: &[Problem]) -> bool {
        old.iter().any(|o| o.part == self.part && if self.legs.is_empty() { o.wire == self.wire && o.joint == self.joint && o.says == self.says } else { self.legs.iter().all(|l| o.legs.contains(l)) })
    }
}

/// Everything that is joined together, and so at one voltage.
#[derive(Clone, Debug, Default)]
pub struct Net { pub name: String, pub ground: bool, pub pins: Vec<(usize, usize)>, pub wires: Vec<usize>, pub joints: Vec<usize> }

#[derive(Clone, Debug, Default)]
pub struct Nets { pub list: Vec<Net>, /** The net each part's pins are on. */ pub of: Vec<Vec<usize>> }

fn root(up: &mut [usize], mut i: usize) -> usize { while up[i] != i { up[i] = up[up[i]]; i = up[i]; } i }

/// Follow the wires. Pins with nothing on them are nets of their own.
pub fn nets(c: &Circuit) -> Nets {
    let mut first = Vec::with_capacity(c.parts.len());
    let mut n = 0;
    for p in &c.parts { first.push(n); n += p.pins.len(); }
    let pins = n;
    let mut up: Vec<usize> = (0..pins + c.joints.len()).collect();
    let place = |e: End| match e { End::Pin(p, q) => first[p] + q, End::Joint(j) => pins + j };
    let mut join = |a: usize, b: usize| { let (a, b) = (root(&mut up, a), root(&mut up, b)); if a != b { up[a.max(b)] = a.min(b); } };
    for w in &c.wires { join(place(w.from), place(w.to)); }
    // Every ground is one wire, and so are names that are the same.
    let mut ground = None;
    let mut named: Vec<(&str, usize)> = Vec::new();
    for (i, p) in c.parts.iter().enumerate() {
        match p.kind.kind.as_str() {
            "ground" => { if let Some(g) = ground { join(g, first[i]); } else { ground = Some(first[i]); } }
            "label" => { let name = p.word("net"); if let Some((_, at)) = named.iter().find(|(x, _)| *x == name) { join(*at, first[i]); } else { named.push((name, first[i])); } }
            _ => {}
        }
    }
    let ground = ground.map(|g| root(&mut up, g));
    let mut at = vec![usize::MAX; up.len()];
    let mut list: Vec<Net> = Vec::new();
    let mut of: Vec<Vec<usize>> = c.parts.iter().map(|p| vec![0; p.pins.len()]).collect();
    let mut net_of = |i: usize, list: &mut Vec<Net>| { let r = root(&mut up, i); if at[r] == usize::MAX { at[r] = list.len(); list.push(Net { ground: ground == Some(r), ..Net::default() }); } at[r] };
    for (p, part) in c.parts.iter().enumerate() {
        for q in 0..part.pins.len() { let k = net_of(first[p] + q, &mut list); list[k].pins.push((p, q)); of[p][q] = k; }
    }
    for j in 0..c.joints.len() { let k = net_of(pins + j, &mut list); list[k].joints.push(j); }
    for (w, wire) in c.wires.iter().enumerate() { let k = net_of(place(wire.from), &mut list); list[k].wires.push(w); }
    for net in &mut list {
        let label = net.pins.iter().find(|(p, _)| c.parts[*p].kind.kind == "label").map(|(p, _)| c.parts[*p].word("net").to_owned());
        net.name = if net.ground { "Ground".to_owned() } else if let Some(l) = label { l } else {
            // The pin that says most: a supply's, a chip's output, then the first.
            let best = net.pins.iter().min_by_key(|(p, q)| match (c.parts[*p].kind.kind.as_str(), c.parts[*p].pins[*q].id.as_str()) { ("supply" | "signal", _) => 0, (_, "OUT" | "Y") => 1, (_, id) if id.len() > 1 => 2, _ => 3 });
            best.map(|(p, q)| format!("{}.{}", c.parts[*p].id, c.parts[*p].pins[*q].id)).unwrap_or_default()
        };
    }
    Nets { list, of }
}

/// What is wrong with the drawing: loose ends, legs with nothing on them, shorts, nothing to drive it.
pub fn check(c: &Circuit, nets: &Nets) -> Vec<Problem> {
    let mut found = c.left_out.clone();
    if c.parts.is_empty() { return found; }
    let mut joined = vec![0; c.joints.len()];
    for w in &c.wires { for e in [w.from, w.to] { if let End::Joint(j) = e { joined[j] += 1; } } }
    for (j, n) in joined.iter().enumerate() {
        if *n == 1 {
            let wire = c.wires.iter().find(|w| w.from == End::Joint(j) || w.to == End::Joint(j)).map(|w| w.id.clone());
            found.push(Problem { wire, joint: Some(c.joints[j].clone()), ..Problem::wrong(None, "A wire ends in the open.".to_owned()).unfinished(&[]) });
        }
    }
    let drives = |k: &str| k == "supply" || k == "signal";
    if !c.parts.iter().any(|p| drives(&p.kind.kind)) { found.push(Problem::wrong(None, "Nothing gives it power: add a power supply.".to_owned()).unfinished(&[])); }
    else if !nets.list.iter().any(|n| n.ground) { found.push(Problem::note(None, "There is no ground, so voltages are counted from the first supply's −.".to_owned()).fact()); }
    for (i, p) in c.parts.iter().enumerate() {
        // On with nothing else: a net this pin has to itself. Names and grounds alone on a wire say nothing about it.
        let alone: Vec<&str> = p.pins.iter().enumerate().filter(|(q, pin)| !pin.loose && !nets.list[nets.of[i][*q]].pins.iter().any(|(o, r)| (*o, *r) != (i, *q) && !(c.parts[*o].kind.kind == "label" && c.parts[*o].word("net") != p.word("net")))).map(|(_, pin)| pin.id.as_str()).collect();
        let called = p.called();
        if p.kind.kind == "label" { if !alone.is_empty() { found.push(Problem::note(Some(&p.id), format!("The name {} is on nothing.", p.word("net"))).unfinished(&[])); } continue; }
        if p.kind.kind == "ground" { if nets.list[nets.of[i][0]].pins.len() == 1 { found.push(Problem::note(Some(&p.id), "A ground is on nothing.".to_owned()).unfinished(&[])); } continue; }
        if !p.pins.is_empty() && alone.len() == p.pins.len() { found.push(Problem::note(Some(&p.id), format!("{called} is not wired to anything.")).unfinished(&alone)); continue; }
        if !alone.is_empty() { found.push(Problem::wrong(Some(&p.id), if p.pins.len() == 2 && alone[0].len() == 1 { format!("One leg of {called} is not wired.") } else { format!("{called}: {} {} not wired.", alone.join(", "), if alone.len() == 1 { "is" } else { "are" }) }).unfinished(&alone)); }
        if p.pins.len() == 2 && nets.of[i][0] == nets.of[i][1] {
            found.push(if drives(&p.kind.kind) { Problem::wrong(Some(&p.id), format!("{called} is shorted: a wire joins its + to its −.")) } else { Problem::note(Some(&p.id), format!("{called} does nothing: both its legs are on the same wire.")) });
        }
        if p.kind.named { found.push(Problem::note(Some(&p.id), format!("What {called} does is not worked out.")).fact()); }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn wires_joints_grounds_and_names_make_nets() {
        let c = crate::read(&json!({ "parts": [
            { "id": "J1", "kind": "supply" }, { "id": "R1", "kind": "resistor" }, { "id": "D1", "kind": "led" }, { "id": "G1", "kind": "ground" }, { "id": "G2", "kind": "ground" },
            { "id": "N1", "kind": "label", "net": "5V" }, { "id": "N2", "kind": "label", "net": "5V" },
        ], "joints": [{ "id": "j1", "at": [0, 0] }], "wires": [
            { "from": "J1.+", "to": "N1.1" }, { "from": "N2.1", "to": "R1.1" }, { "from": "R1.2", "to": "j1" }, { "from": "j1", "to": "D1.A" }, { "from": "D1.K", "to": "G1.1" }, { "from": "J1.-", "to": "G2.1" },
        ] }).to_string()).unwrap();
        let n = nets(&c);
        assert_eq!(n.list.iter().map(|x| x.name.as_str()).collect::<Vec<_>>(), ["5V", "Ground", "R1.2"]);
        assert_eq!(n.of[0], [0, 1]);
        assert_eq!(n.list[2].wires, [2, 3]);
        assert!(check(&c, &n).is_empty(), "{:?}", check(&c, &n));
    }

    #[test]
    fn mistakes_are_said_plainly() {
        let c = crate::read(&json!({ "parts": [
            { "id": "J1", "kind": "supply" }, { "id": "R1", "kind": "resistor" }, { "id": "R2", "kind": "resistor" }, { "id": "U1", "kind": "timer", "name": "Timer" }, { "id": "G1", "kind": "ground" },
        ], "joints": [{ "id": "j1", "at": [0, 0] }], "wires": [
            { "from": "J1.+", "to": "J1.-" }, { "from": "J1.-", "to": "G1.1" }, { "from": "R1.1", "to": "J1.+" }, { "from": "U1.VCC", "to": "J1.+" }, { "id": "w9", "from": "U1.OUT", "to": "j1" },
        ] }).to_string()).unwrap();
        let said = check(&c, &nets(&c)).into_iter().map(|p| p.says).collect::<Vec<_>>();
        for says in ["A wire ends in the open.", "J1 is shorted: a wire joins its + to its −.", "One leg of R1 is not wired.", "R2 is not wired to anything.", "U1 (Timer): GND, TRG, OUT, RST, THR are not wired."] { assert!(said.iter().any(|s| s == says), "{says} not in {said:?}"); }
    }
}
