//! The board a circuit is made on: its parts at their real sizes, the copper between them, and what a board maker needs.
//!
//! What the file holds under `board` is where the parts are and the copper as it was last laid. Everything else is worked
//! out: `complete` places what has no place yet, takes away copper that no longer fits the circuit or the parts, and lays
//! what is missing. So a board follows its circuit, and what is right in it stays as it is.
mod letters;
mod make;
mod packages;
mod place;
mod route;
mod shape;

pub use make::{File, files};

use crate::{Circuit, Nets, Problem, nets};
use packages::{P, Package, To};
use serde_json::{Map, Value, json};
use shape::{Shape, far};
use std::collections::HashMap;

/// What every board maker can make, with room to spare: how far copper stays from other copper and from the edge,
/// and how wide it is. In millimeters.
pub const APART: f64 = 0.2;
const EDGE: f64 = 0.3;
const THIN: f64 = 0.3;
const WIDE: f64 = 0.6;
/// A via: a hole that joins the two sides.
const VIA: f64 = 0.6;
const VIA_HOLE: f64 = 0.3;
/// The ground over the back is made of lines this wide, this far apart, so that no sliver of it is thinner.
const POUR: f64 = 0.3;
const POUR_APART: f64 = 0.25;
/// Holes for M3 screws in the corners.
const SCREW: f64 = 3.2;
const SCREW_IN: f64 = 4.0;
const SCREW_ROOM: f64 = 3.2;
const OVER: &str = "over the edge";
const UNDER: &str = "under a screw";

#[derive(Clone, Debug)]
pub struct Place { /** Which of the circuit's parts. */ pub part: usize, pub at: P, pub turn: u16, pub package: Package, /** The person or Mobius chose the package. */ pub chosen: bool }
impl Place {
    /// A place on the part as it stands: turned clockwise.
    pub fn on(&self, [x, y]: P) -> P { let [a, b] = turned([x, y], self.turn); [self.at[0] + a, self.at[1] + b] }
    fn pad(&self, i: usize) -> Shape {
        let p = &self.package.pads[i];
        let [w, h] = if self.turn % 180 == 0 { p.size } else { [p.size[1], p.size[0]] };
        let c = self.on(p.at);
        if p.round { Shape::disc(c, w / 2.0) } else { Shape::Rect([c[0] - w / 2.0, c[1] - h / 2.0], [c[0] + w / 2.0, c[1] + h / 2.0]) }
    }
    fn rect(&self, [a, b]: [P; 2]) -> [P; 2] { let (a, b) = (self.on(a), self.on(b)); [[a[0].min(b[0]), a[1].min(b[1])], [a[0].max(b[0]), a[1].max(b[1])]] }
}
fn turned([x, y]: P, turn: u16) -> P { match turn { 90 => [-y, x], 180 => [-x, -y], 270 => [y, -x], _ => [x, y] } }

#[derive(Clone, Debug, PartialEq)]
pub struct Track { pub net: usize, pub back: bool, pub width: f64, pub points: Vec<P> }
#[derive(Clone, Debug, PartialEq)]
pub struct Via { pub net: usize, pub at: P }

#[derive(Clone, Debug)]
pub struct Board {
    pub size: P, /** The person said how large it is. */ pub sized: bool, pub corner: f64, pub screws: bool, /** Parts with legs, to solder by hand. */ pub by_hand: bool, pub words: String,
    pub places: Vec<Place>, pub tracks: Vec<Track>, pub vias: Vec<Via>,
}

/// One piece of copper.
#[derive(Clone, Debug)]
struct Copper { shape: Shape, front: bool, back: bool, net: Option<usize>, hole: f64, /** The place and pad, when it is one. */ pad: Option<(usize, usize)>, /** Which leg of its part it is: pads of one leg are joined inside it. */ leg: Option<usize>, /** Its track or via, so that one can be taken away. */ laid: Option<Laid> }
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Laid { Track(usize), Via(usize) }

/// What is joined to what on this board: the circuit's nets, and the supplies its gates need.
struct Joined { of: Vec<Vec<usize>>, ground: Option<usize>, power: HashMap<usize, usize>, count: usize, wide: Vec<bool>, problems: Vec<Problem> }

fn joined(c: &Circuit, n: &Nets) -> Joined {
    let supplies: Vec<usize> = (0..c.parts.len()).filter(|i| c.parts[*i].kind.kind == "supply").collect();
    let ground = n.list.iter().position(|x| x.ground).or_else(|| supplies.first().map(|s| n.of[*s][1]));
    let mut j = Joined { of: n.of.clone(), ground, power: HashMap::new(), count: n.list.len(), wide: vec![false; n.list.len()], problems: vec![] };
    if let Some(g) = ground { j.wide[g] = true; }
    for s in &supplies { for k in &n.of[*s] { j.wide[*k] = true; } }
    for (i, p) in c.parts.iter().enumerate().filter(|(_, p)| p.kind.kind == "regulator") { j.wide[n.of[i][p.pins.iter().position(|q| q.id == "OUT").unwrap_or(0)]] = true; }
    for (i, p) in c.parts.iter().enumerate().filter(|(_, p)| matches!(p.kind.kind.as_str(), "not" | "and" | "or" | "nand" | "nor" | "xor")) {
        let v = p.number("value");
        let gives = c.parts.iter().enumerate().find_map(|(k, q)| ((q.number("value") - v).abs() < 0.05 * v).then_some(()).and_then(|()| match q.kind.kind.as_str() { "supply" => Some(n.of[k][0]), "regulator" => q.pins.iter().position(|x| x.id == "OUT").map(|x| n.of[k][x]), _ => None }));
        match gives {
            _ if v > 5.5 => j.problems.push(Problem::wrong(Some(&p.id), format!("{} is made for 5.5 V at most, and it has {v} V.", p.called()))),
            Some(k) => { j.power.insert(i, k); }
            None => j.problems.push(Problem::wrong(Some(&p.id), format!("{} needs {v} V, and nothing here gives it.", p.called()))),
        }
        if ground.is_none() { j.problems.push(Problem::wrong(Some(&p.id), format!("{} needs a ground.", p.called()))); }
    }
    j
}
impl Joined {
    fn pad(&self, place: &Place, pad: usize) -> Option<usize> {
        match &place.package.pads[pad].to { To::Pin(q) => Some(self.of[place.part][*q]), To::Power => self.power.get(&place.part).copied(), To::Ground => self.ground, To::Nothing => None }
    }
}

impl Board {
    fn corners(&self) -> Vec<P> { if !self.screws { return vec![]; } let ([w, h], i) = (self.size, SCREW_IN); vec![[i, i], [w - i, i], [i, h - i], [w - i, h - i]] }
    /// How far inside the board a place is; less than nothing outside.
    fn inside(&self, p: P) -> f64 {
        let ([w, h], r) = (self.size, self.corner);
        let (x, y) = (p[0].min(w - p[0]), p[1].min(h - p[1]));
        if x < r && y < r { r - (r - x).hypot(r - y) } else { x.min(y) }
    }
    fn copper(&self, j: &Joined) -> Vec<Copper> {
        let mut all = Vec::new();
        for (i, place) in self.places.iter().enumerate() {
            for (k, pad) in place.package.pads.iter().enumerate() {
                all.push(Copper { shape: place.pad(k), front: true, back: pad.drill > 0.0, net: j.pad(place, k), hole: pad.drill, pad: Some((i, k)), leg: if let To::Pin(q) = pad.to { Some(q) } else { None }, laid: None });
            }
        }
        // Nothing goes under a screw's head.
        for at in self.corners() { all.push(Copper { shape: Shape::disc(at, SCREW_ROOM), front: true, back: true, net: None, hole: SCREW, pad: None, leg: None, laid: None }); }
        for (i, t) in self.tracks.iter().enumerate() { for w in t.points.windows(2) { all.push(Copper { shape: Shape::Line(w[0], w[1], t.width / 2.0), front: !t.back, back: t.back, net: Some(t.net), hole: 0.0, pad: None, leg: None, laid: Some(Laid::Track(i)) }); } }
        for (i, v) in self.vias.iter().enumerate() { all.push(Copper { shape: Shape::disc(v.at, VIA / 2.0), front: true, back: true, net: Some(v.net), hole: VIA_HOLE, pad: None, leg: None, laid: Some(Laid::Via(i)) }); }
        all
    }
    fn take(&mut self, gone: &[Laid]) {
        let mut i = 0;
        self.tracks.retain(|_| { i += 1; !gone.contains(&Laid::Track(i - 1)) });
        i = 0;
        self.vias.retain(|_| { i += 1; !gone.contains(&Laid::Via(i - 1)) });
    }
}

fn place_of(v: &Value) -> Option<P> { let a = v.as_array()?; if a.len() != 2 { return None; } let p = [a[0].as_f64()?, a[1].as_f64()?]; p.iter().all(|n| n.is_finite() && n.abs() < 10_000.0).then_some(p) }

/// The board in a circuit's file, as far as it goes: parts that are gone and copper on nets that are gone are left out.
fn read(file: &Value, c: &Circuit, n: &Nets) -> Board {
    let b = &file["board"];
    let size = place_of(&b["size"]).filter(|s| s.iter().all(|v| (5.0..=500.0).contains(v)));
    let mut board = Board { size: size.unwrap_or([0.0, 0.0]), sized: size.is_some() && b["fit"] != true, corner: b["corner"].as_f64().unwrap_or(2.0).clamp(0.0, 20.0), screws: b["screws"].as_bool().unwrap_or(true), by_hand: b["by_hand"] == true,
        words: b["words"].as_str().unwrap_or_default().chars().take(60).collect(), places: vec![], tracks: vec![], vias: vec![] };
    let none = vec![];
    let list = |key: &str| b[key].as_array().unwrap_or(&none);
    for p in list("parts") {
        let (Some(part), Some(at)) = (p["id"].as_str().and_then(|id| c.parts.iter().position(|x| x.id == id)), place_of(&p["at"])) else { continue };
        if board.places.iter().any(|x| x.part == part) { continue; }
        let asked = p["package"].as_str();
        let Some(package) = packages::pick(&c.parts[part], asked, board.by_hand) else { continue };
        board.places.push(Place { part, at, turn: (((p["turn"].as_f64().unwrap_or(0.0) / 90.0).round() as i64).rem_euclid(4) * 90) as u16, chosen: asked.is_some_and(|a| a == package.id), package });
    }
    // Copper knows its net by a pin that is on it.
    let net = |v: &Value| { let (p, q) = v.as_str()?.split_once('.')?; let i = c.parts.iter().position(|x| x.id == p)?; Some(n.of[i][c.parts[i].pins.iter().position(|x| x.id == q)?]) };
    for t in list("tracks") {
        let points: Vec<P> = t["points"].as_array().unwrap_or(&none).iter().filter_map(place_of).collect();
        if let Some(net) = net(&t["net"]) && points.len() > 1 { board.tracks.push(Track { net, back: t["side"] == "back", width: t["width"].as_f64().unwrap_or(THIN).clamp(0.15, 5.0), points }); }
    }
    for v in list("vias") { if let (Some(net), Some(at)) = (net(&v["net"]), place_of(&v["at"])) { board.vias.push(Via { net, at }); } }
    board
}

fn mm(v: f64) -> f64 { (v * 1000.0).round() / 1000.0 + 0.0 }
fn at([x, y]: P) -> Value { json!([mm(x), mm(y)]) }

impl Board {
    /// As the file holds it.
    fn write(&self, c: &Circuit, n: &Nets) -> Value {
        let pin = |net: usize| n.list[net].pins.iter().find(|(p, _)| !matches!(c.parts[*p].kind.kind.as_str(), "ground" | "label")).or(n.list[net].pins.first()).map(|(p, q)| format!("{}.{}", c.parts[*p].id, c.parts[*p].pins[*q].id));
        let mut v = json!({ "size": at(self.size), "corner": self.corner, "screws": self.screws, "by_hand": self.by_hand,
            "parts": self.places.iter().map(|p| { let mut v = json!({ "id": c.parts[p.part].id, "at": at(p.at), "turn": p.turn }); if p.chosen { v["package"] = json!(p.package.id); } v }).collect::<Vec<_>>(),
            "tracks": self.tracks.iter().map(|t| json!({ "net": pin(t.net), "side": if t.back { "back" } else { "front" }, "width": t.width, "points": t.points.iter().map(|p| at(*p)).collect::<Vec<_>>() })).collect::<Vec<_>>(),
            "vias": self.vias.iter().map(|x| json!({ "net": pin(x.net), "at": at(x.at) })).collect::<Vec<_>>() });
        if !self.sized { v["fit"] = json!(true); }
        if !self.words.is_empty() { v["words"] = json!(self.words); }
        v
    }
}

/// What to do besides filling in what is missing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Again { No, /** Nothing, unless a part no longer fits on the board: then as `All`. */ Fit, /** Lay all the copper anew. */ Copper, /** Place every part anew, and then the copper. */ All }

/// A board with everything in its place, and what is wrong with it.
pub struct Done<'a> { c: &'a Circuit, n: Nets, j: Joined, pub board: Board, pour: route::Pour, silk: Vec<Print>, missing: Vec<(P, P, usize)>, pub problems: Vec<Problem>, /** It is not as the file has it. */ pub changed: bool }
/// Words or lines printed on the board; `part` is the place they are about.
struct Print { part: Option<usize>, wide: f64, lines: Vec<Vec<P>> }

/// The board of a circuit's file, completed.
pub fn complete<'a>(text: &str, c: &'a Circuit, again: Again) -> Result<Done<'a>, String> {
    let file: Value = serde_json::from_str(text).map_err(|e| format!("The file is not JSON: {e}."))?;
    let n = nets(c);
    let j = joined(c, &n);
    let mut board = read(&file, c, &n);
    let real: Vec<usize> = (0..c.parts.len()).filter(|i| packages::pick(&c.parts[*i], None, board.by_hand).is_some()).collect();
    if real.is_empty() { return Err("There is nothing to put on a board yet: draw the circuit first.".to_owned()); }
    if real.len() > 150 { return Err("A board here holds at most 150 parts.".to_owned()); }
    let again = if again == Again::Fit && check(&board, c, &j, &[]).iter().any(|p| p.says.contains(OVER) || p.says.contains(UNDER)) { Again::All } else { again };
    if again == Again::All || board.places.is_empty() || board.size[0] == 0.0 {
        place::all(&mut board, c, &j, &real, &file);
        // Too tight to lay the copper: a little larger, when nobody said how large.
        for _ in 0..4 {
            route::lay(&mut board, &j);
            if board.sized || missing(&board, &j, &route::pour(&board, &j)).is_empty() { break; }
            board.size = [(board.size[0] * 1.12).ceil(), (board.size[1] * 1.12).ceil()];
            board.sized = true;
            place::all(&mut board, c, &j, &real, &file);
            board.sized = false;
        }
    } else {
        for i in &real { if !board.places.iter().any(|p| p.part == *i) { place::one(&mut board, c, &j, *i); } }
        if again == Again::Copper { board.tracks.clear(); board.vias.clear(); } else { route::clean(&mut board, &j); }
        route::lay(&mut board, &j);
    }
    let changed = board.write(c, &n) != file["board"];
    let pour = route::pour(&board, &j);
    let missing = missing(&board, &j, &pour);
    let silk = print(&board, c);
    let problems = check(&board, c, &j, &missing);
    Ok(Done { c, n, j, board, pour, silk, missing, problems, changed })
}

/// What is not joined yet that should be: a line between the nearest places, for each gap.
fn missing(b: &Board, j: &Joined, pour: &route::Pour) -> Vec<(P, P, usize)> {
    let copper = b.copper(j);
    let mut out = vec![];
    for net in 0..j.count {
        let mut groups = route::groups(&copper, net, pour);
        groups.retain(|g| g.iter().any(|i| copper[*i].pad.is_some()));
        while groups.len() > 1 {
            let first = groups.swap_remove(0);
            let middle = |i: usize| { let [a, b] = copper[i].shape.bounds(); [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0] };
            let (mut best, mut line) = (f64::MAX, None);
            for (g, other) in groups.iter().enumerate() { for a in &first { for k in other { let (p, q) = (middle(*a), middle(*k)); let d = far(p, q); if d < best { best = d; line = Some((p, q, g)); } } } }
            let Some((p, q, g)) = line else { break };
            out.push((p, q, net));
            groups[g].extend(first);
        }
    }
    out
}

fn touch(a: [P; 2], b: [P; 2]) -> bool { a[0][0] < b[1][0] - 0.01 && b[0][0] < a[1][0] - 0.01 && a[0][1] < b[1][1] - 0.01 && b[0][1] < a[1][1] - 0.01 }

fn check(b: &Board, c: &Circuit, j: &Joined, missing: &[(P, P, usize)]) -> Vec<Problem> {
    let mut found = j.problems.clone();
    let id = |i: usize| c.parts[b.places[i].part].id.as_str();
    let rooms: Vec<[P; 2]> = b.places.iter().map(|p| p.rect(p.package.room())).collect();
    for i in 0..rooms.len() {
        for k in 0..i { if touch(rooms[i], rooms[k]) { found.push(Problem::wrong(Some(id(i)), format!("{} and {} are on top of each other.", id(k), id(i)))); } }
        let [p, q] = rooms[i];
        if [p, q, [p[0], q[1]], [q[0], p[1]]].iter().any(|x| b.inside(*x) < -0.01) { found.push(Problem::wrong(Some(id(i)), format!("{} is {OVER} of the board.", id(i)))); }
        else if b.corners().iter().any(|s| Shape::Rect(p, q).from(*s) < SCREW_ROOM - 0.01) { found.push(Problem::wrong(Some(id(i)), format!("{} is {UNDER}.", id(i)))); }
    }
    let copper = b.copper(j);
    let pads: Vec<&Copper> = copper.iter().filter(|x| x.pad.is_some()).collect();
    for (i, x) in pads.iter().enumerate() {
        let (p, _) = x.pad.unwrap_or_default();
        if b.inside(middle_of(x)) >= 0.0 && !clear_of_edge(b, &x.shape) { found.push(Problem::wrong(Some(id(p)), format!("A pad of {} is too close to the edge.", id(p)))); }
        for y in &pads[..i] {
            let (q, _) = y.pad.unwrap_or_default();
            if p != q && !touch(rooms[p], rooms[q]) && (x.net != y.net || x.net.is_none()) && x.shape.apart(&y.shape) < APART - 1e-6 { found.push(Problem::wrong(Some(id(p)), format!("{} and {} are too close together.", id(q), id(p)))); }
        }
    }
    found.dedup();
    if !missing.is_empty() { found.push(Problem::wrong(None, format!("{} could not be laid. Move the parts a little apart, or make the board larger.", if missing.len() == 1 { "One wire".to_owned() } else { format!("{} wires", missing.len()) }))); }
    found
}
fn middle_of(x: &Copper) -> P { let [a, b] = x.shape.bounds(); [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0] }
fn clear_of_edge(b: &Board, s: &Shape) -> bool {
    let [p, q] = s.bounds();
    if let Shape::Line(a, c, r) = *s { return b.inside(a) - r >= EDGE - 1e-6 && b.inside(c) - r >= EDGE - 1e-6; }
    [p, q, [p[0], q[1]], [q[0], p[1]]].iter().all(|x| b.inside(*x) >= EDGE - 1e-6)
}

/// What is printed: each part's outline and name, + and a light's band, the first pin of a chip, and the board's words.
fn print(b: &Board, c: &Circuit) -> Vec<Print> {
    const LINE: f64 = 0.15;
    let pads: Vec<Shape> = b.places.iter().flat_map(|p| (0..p.package.pads.len()).map(|k| p.pad(k))).chain(b.corners().into_iter().map(|s| Shape::disc(s, SCREW_ROOM - 0.4))).collect();
    let mut out: Vec<Print> = Vec::new();
    // A line in pieces, without what would lie on a pad or off the board.
    let cut = |a: P, z: P| -> Vec<Vec<P>> {
        let steps = (far(a, z) / 0.1).ceil().max(1.0) as usize;
        let on = |i: usize| -> P { let t = i as f64 / steps as f64; [a[0] + (z[0] - a[0]) * t, a[1] + (z[1] - a[1]) * t] };
        let mut runs: Vec<(usize, usize)> = vec![];
        for i in 0..=steps { let p = on(i); if b.inside(p) > 0.2 && pads.iter().all(|s| s.from(p) > 0.2) { match runs.last_mut() { Some(r) if r.1 + 1 == i => r.1 = i, _ => runs.push((i, i)) } } }
        runs.into_iter().filter(|(i, k)| k > i && far(on(*i), on(*k)) > 0.25).map(|(i, k)| vec![on(i), on(k)]).collect()
    };
    for (i, p) in b.places.iter().enumerate() {
        let k = &p.package;
        let [a, z] = p.rect(k.body);
        // A small part's outline lies just clear of its pads, on its two long sides.
        let more = if k.flat && k.pads.len() == 2 { 0.25 } else { 0.1 };
        let (a, z) = ([a[0] - more, a[1] - more], [z[0] + more, z[1] + more]);
        let mut lines: Vec<Vec<P>> = if k.round {
            let r = (z[0] - a[0]) / 2.0;
            let on = |i: usize| { let t = std::f64::consts::TAU * i as f64 / 48.0; [p.at[0] + r * t.cos(), p.at[1] + r * t.sin()] };
            (0..48).flat_map(|i| cut(on(i), on(i + 1))).collect()
        } else { [(a, [z[0], a[1]]), ([z[0], a[1]], z), (z, [a[0], z[1]]), ([a[0], z[1]], a)].into_iter().flat_map(|(p, q)| cut(p, q)).collect() };
        let outward = |pad: P, by: f64| -> P { let [x, y] = pad; let l = x.hypot(y).max(1e-6); p.on([x + x / l * by, y + y / l * by]) };
        if let Some(at) = k.plus {
            let r = k.pads.iter().find(|q| q.at == at).map_or(1.0, |q| q.size[0] / 2.0);
            // Beside the row for a terminal, whose + is not at its end.
            let m = if k.id == "terminal" || k.id == "header" { p.on([at[0], k.body[1][1] + 0.9]) } else { outward(at, r + 0.75) };
            for (p, q) in [([m[0] - 0.4, m[1]], [m[0] + 0.4, m[1]]), ([m[0], m[1] - 0.4], [m[0], m[1] + 0.4])] { lines.extend(cut(p, q)); }
        }
        if let Some(at) = k.band {
            let r = k.pads.iter().find(|q| q.at == at).map_or(0.5, |q| q.size[0] / 2.0);
            let h = (k.body[1][1] - k.body[0][1]) / 2.0;
            let (x, h) = if k.round { (k.body[1][0] + 0.3, h * 0.45) } else if k.id == "axial" { (k.body[1][0] - 0.7, h) } else { (at[0] + r + 0.35, h) };
            lines.extend(cut(p.on([x, -h]), p.on([x, h])));
        }
        if k.dot { let q = &k.pads[0]; let m = p.on([q.at[0], q.at[1] - q.size[1] / 2.0 - 0.55]); if !cut([m[0] - 0.13, m[1]], [m[0] + 0.13, m[1]]).is_empty() { let r = 0.09; lines.push([[-r, -r], [r, -r], [r, r], [-r, r], [-r, -r]].map(|[x, y]| [m[0] + x, m[1] + y]).to_vec()); } }
        out.push(Print { part: Some(i), wide: LINE, lines });
    }
    // Names where there is room for them, over the part first.
    let bodies: Vec<[P; 2]> = b.places.iter().map(|p| p.rect(p.package.room())).collect();
    let mut taken: Vec<[P; 2]> = vec![];
    for (i, p) in b.places.iter().enumerate() {
        let name = &c.parts[p.part].id;
        let ([a, z], high) = (bodies[i], 1.0_f64);
        let (w, m) = (letters::width(name, high), [f64::midpoint(a[0], z[0]), f64::midpoint(a[1], z[1])]);
        let mut spots = vec![[m[0], a[1] - 0.95], [m[0], z[1] + 0.95], [z[0] + 0.5 + w / 2.0, m[1]], [a[0] - 0.5 - w / 2.0, m[1]]];
        // Then along each side, where the next part leaves room.
        for t in [-1.0, 1.0, -0.5, 0.5] {
            let (x, y) = (m[0] + t * (z[0] - a[0]) / 2.0, m[1] + t * (z[1] - a[1]) / 2.0);
            spots.extend([[x, a[1] - 0.95], [x, z[1] + 0.95], [z[0] + 0.5 + w / 2.0, y], [a[0] - 0.5 - w / 2.0, y]]);
        }
        for d in [0.6, 1.2, 2.0] { spots.extend([[m[0], a[1] - 0.95 - d], [m[0], z[1] + 0.95 + d], [z[0] + 0.5 + d + w / 2.0, m[1]], [a[0] - 0.5 - d - w / 2.0, m[1]], [a[0] + w / 2.0, a[1] - 0.95 - d / 2.0], [z[0] - w / 2.0, z[1] + 0.95 + d / 2.0]]); }
        let worst = |[x, y]: P| -> f64 {
            let r = [[x - w / 2.0 - 0.15, y - 0.65], [x + w / 2.0 + 0.15, y + 0.65]];
            let mut bad = 0.0;
            for p in [r[0], r[1], [r[0][0], r[1][1]], [r[1][0], r[0][1]]] { if b.inside(p) < 0.2 { bad += 5.0; } if b.corners().iter().any(|s| far(*s, p) < SCREW_ROOM) { bad += 5.0; } }
            bad + bodies.iter().filter(|o| touch(**o, r)).count() as f64 * 3.0 + taken.iter().filter(|o| touch(**o, r)).count() as f64 * 4.0
        };
        // Inside a part large enough, when there is nowhere beside it.
        let best = spots.iter().map(|s| (worst(*s), *s)).fold((f64::MAX, m), |a, b| if b.0 < a.0 - 1e-9 { b } else { a });
        let s = if best.0 >= 3.0 && z[0] - a[0] > w + 0.6 && z[1] - a[1] > 2.0 && !pads.iter().any(|q| q.from(m) < 1.0) { m } else { best.1 };
        taken.push([[s[0] - w / 2.0, s[1] - 0.5], [s[0] + w / 2.0, s[1] + 0.5]]);
        let lines = letters::write(name, high, s).into_iter().filter(|l| best.0 < 1.0 || !l.iter().any(|p| b.inside(*p) < 0.2 || pads.iter().any(|q| q.from(*p) < 0.1))).collect();
        out.push(Print { part: Some(i), wide: LINE, lines });
    }
    if !b.words.trim().is_empty() {
        // As large as there is room for, low on the board and near its middle first.
        for high in [1.5, 1.2, 1.0] {
            let w = letters::width(&b.words, high);
            let mut spots: Vec<P> = (0..=(b.size[0] * 2.0) as usize).flat_map(|i| (0..=(b.size[1] * 2.0) as usize).map(move |k| [i as f64 * 0.5, k as f64 * 0.5])).collect();
            let far_off = |p: &P| (b.size[1] - 1.7 - p[1]).abs().min((p[1] - 1.7).abs() + 0.1) * 4.0 + (p[0] - b.size[0] / 2.0).abs();
            spots.sort_by(|p, q| far_off(p).total_cmp(&far_off(q)));
            let spot = spots.into_iter().find(|[x, y]| {
                let r = [[x - w / 2.0 - 0.4, y - high / 2.0 - 0.4], [x + w / 2.0 + 0.4, y + high / 2.0 + 0.4]];
                r[0][0] > 0.3 && r[0][1] > 0.3 && r[1][0] < b.size[0] - 0.3 && r[1][1] < b.size[1] - 0.3 && !bodies.iter().chain(&taken).any(|o| touch(*o, r)) && b.corners().iter().all(|s| Shape::Rect(r[0], r[1]).from(*s) > SCREW_ROOM)
            });
            if let Some(s) = spot { out.push(Print { part: None, wide: if high > 1.2 { 0.2 } else { 0.15 }, lines: letters::write(&b.words, high, s) }); break; }
        }
    }
    out
}

impl Done<'_> {
    fn net_name(&self, net: Option<usize>) -> Value { net.map_or(Value::Null, |n| json!(self.n.list[n].name)) }
    /// How it stands, as the window ticks it off before it is made.
    pub fn ready(&self) -> Value {
        let any = |words: &[&str]| self.problems.iter().any(|p| words.iter().any(|w| p.says.contains(w)));
        json!([
            { "says": "Every wire is laid", "ok": self.missing.is_empty() && self.j.problems.is_empty() },
            { "says": "Nothing is too close together", "ok": !any(&["on top of", "too close"]) },
            { "says": "Every part is on the board", "ok": !any(&[OVER, UNDER]) },
        ])
    }
    /// The board as the window draws it, with what the file should hold.
    #[must_use]
    pub fn json(&self) -> Value {
        let b = &self.board;
        let line = |l: &Vec<P>| l.iter().map(|p| at(*p)).collect::<Vec<_>>();
        let parts: Vec<Value> = b.places.iter().enumerate().map(|(i, p)| {
            let part = &self.c.parts[p.part];
            json!({ "id": part.id, "at": at(p.at), "turn": p.turn, "package": p.package.id, "words": p.package.words, "flat": p.package.flat, "round": p.package.round, "body": [at(p.package.body[0]), at(p.package.body[1])],
                "packages": packages::packages(part).iter().map(|k| json!({ "id": k.id, "words": k.words })).collect::<Vec<_>>(),
                "pads": p.package.pads.iter().enumerate().map(|(k, q)| json!({ "at": at(q.at), "size": at(q.size), "round": q.round, "drill": q.drill, "net": self.net_name(self.j.pad(p, k)), "name": match &q.to { To::Pin(x) => part.pins[*x].id.clone(), To::Power => "VCC".to_owned(), To::Ground => "GND".to_owned(), To::Nothing => String::new() } })).collect::<Vec<_>>(),
                "print": self.silk.iter().filter(|s| s.part == Some(i)).flat_map(|s| s.lines.iter().map(line)).collect::<Vec<_>>() })
        }).collect();
        let mut v = json!({ "board": b.write(self.c, &self.n), "changed": self.changed, "size": at(b.size), "corner": b.corner, "screws": b.corners().iter().map(|p| at(*p)).collect::<Vec<_>>(), "screw": SCREW, "parts": parts,
            "tracks": b.tracks.iter().map(|t| json!({ "net": self.net_name(Some(t.net)), "back": t.back, "width": t.width, "points": line(&t.points) })).collect::<Vec<_>>(),
            "vias": b.vias.iter().map(|x| json!({ "net": self.net_name(Some(x.net)), "at": at(x.at) })).collect::<Vec<_>>(), "via": [VIA, VIA_HOLE],
            "words": self.silk.iter().filter(|s| s.part.is_none()).flat_map(|s| s.lines.iter().map(line)).collect::<Vec<_>>(),
            "missing": self.missing.iter().map(|(p, q, n)| json!({ "from": at(*p), "to": at(*q), "net": self.net_name(Some(*n)) })).collect::<Vec<_>>(),
            "problems": self.problems.iter().map(Problem::json).collect::<Vec<_>>(), "ready": self.ready() });
        v["pour"] = json!({ "width": POUR, "net": self.net_name(self.j.ground), "runs": self.pour.runs().iter().map(|[a, b]| json!([mm(a[0]), mm(a[1]), mm(b[0])])).collect::<Vec<_>>(), "spokes": self.pour.spokes.iter().map(|(a, b)| json!([at(*a), at(*b)])).collect::<Vec<_>>() });
        v
    }
    /// A few words for Mobius.
    #[must_use]
    pub fn told(&self) -> Value {
        let b = &self.board;
        let nets: Map<String, Value> = self.missing.iter().map(|(p, q, n)| (self.n.list[*n].name.clone(), json!([at(*p), at(*q)]))).collect();
        json!({ "size_mm": at(b.size), "parts": b.places.iter().map(|p| (self.c.parts[p.part].id.clone(), json!({ "at": at(p.at), "turn": p.turn, "package": p.package.id, "is": p.package.words, "can_be": packages::packages(&self.c.parts[p.part]).iter().map(|k| k.id).collect::<Vec<_>>() }))).collect::<Map<_, _>>(),
            "tracks": b.tracks.len(), "vias": b.vias.len(), "not_laid": nets, "problems": self.problems.iter().map(|p| &p.says).collect::<Vec<_>>(), "ready_to_make": self.problems.iter().all(|p| !p.stops) })
    }
}

/// What the window draws a board by.
pub fn look(text: &str, again: Again) -> Result<Value, String> {
    let c = crate::read(text)?;
    Ok(complete(text, &c, again)?.json())
}
