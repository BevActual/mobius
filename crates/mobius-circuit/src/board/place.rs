//! Where the parts go: tried over and over, a little less wildly each time, until the wires are short and nothing is in
//! the way of anything else. It starts from how the circuit is drawn, and comes out the same each time.
use super::packages::{self, P};
use super::{Board, Joined, Place, SCREW_IN, SCREW_ROOM};
use crate::Circuit;
use serde_json::Value;

/// Room beside a part for copper, and over it for its name.
const ROOM: P = [0.7, 1.0];
/// How much of the board its parts and the room beside them fill, when it is made to suit them.
const FULL: f64 = 1.75;
/// Parts stand on halves of a millimeter.
const STEP: f64 = 0.5;

struct Dice(u64);
impl Dice {
    fn next(&mut self) -> f64 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; (self.0 >> 11) as f64 / (1u64 << 53) as f64 }
    fn below(&mut self, n: usize) -> usize { ((self.next() * n as f64) as usize).min(n - 1) }
}
fn snap(v: f64) -> f64 { (v / STEP).round() * STEP }

struct Plan<'a> { b: &'a Board, j: &'a Joined, places: Vec<Place>, rooms: Vec<[P; 2]>, /** Each net's pads: place and pad. */ nets: Vec<Vec<(usize, usize)>>, of: Vec<Vec<usize>>, /** These have something plugged into them, so they belong at an edge. */ outside: Vec<bool>, /** The room beside each: more where the board has plenty. */ room: P }

impl<'a> Plan<'a> {
    fn new(b: &'a Board, c: &Circuit, j: &'a Joined, places: Vec<Place>) -> Plan<'a> {
        let mut nets = vec![vec![]; j.count];
        for (i, p) in places.iter().enumerate() { for k in 0..p.package.pads.len() { if let Some(n) = j.pad(p, k) { nets[n].push((i, k)); } } }
        let of = (0..places.len()).map(|i| (0..j.count).filter(|n| nets[*n].len() > 1 && nets[*n].iter().any(|x| x.0 == i)).collect()).collect();
        let outside = places.iter().map(|p| matches!(c.parts[p.part].kind.kind.as_str(), "supply" | "signal" | "connector" | "lamp")).collect();
        let used = places.iter().map(|p| { let [a, z] = p.package.room(); (z[0] - a[0] + 2.0 * ROOM[0]) * (z[1] - a[1] + 2.0 * ROOM[1]) }).sum::<f64>();
        let more = ((b.size[0] * b.size[1] - if b.screws { 196.0 } else { 0.0 }) / (used * FULL).max(1.0)).sqrt().clamp(1.0, 2.5);
        let mut plan = Plan { b, j, room: [ROOM[0] * more, ROOM[1] * more], rooms: vec![[[0.0; 2]; 2]; places.len()], places, nets, of, outside };
        for i in 0..plan.places.len() { plan.settle(i); }
        plan
    }
    fn settle(&mut self, i: usize) { let p = &self.places[i]; let [a, z] = p.rect(p.package.room()); self.rooms[i] = [[a[0] - self.room[0], a[1] - self.room[1]], [z[0] + self.room[0], z[1] + self.room[1]]]; }
    fn wires(&self, i: usize) -> f64 {
        self.of[i].iter().map(|n| {
            let (mut a, mut z) = ([f64::MAX; 2], [f64::MIN; 2]);
            for (p, k) in &self.nets[*n] { let at = self.places[*p].on(self.places[*p].package.pads[*k].at); a = [a[0].min(at[0]), a[1].min(at[1])]; z = [z[0].max(at[0]), z[1].max(at[1])]; }
            // The back is ground: its pads need not be near each other.
            (z[0] - a[0] + z[1] - a[1]) * if Some(*n) == self.j.ground { 0.1 } else { 1.0 }
        }).sum()
    }
    /// How much of it lies on others, on a screw or off the board.
    fn clash(&self, i: usize) -> f64 {
        let ([a, z], [w, h]) = (self.rooms[i], self.b.size);
        let over = |[p, q]: [P; 2]| { let (x, y) = (z[0].min(q[0]) - a[0].max(p[0]), z[1].min(q[1]) - a[1].max(p[1])); if x > 1e-9 && y > 1e-9 { x.min(y) + x * y * 0.2 } else { 0.0 } };
        // Its own room, not the space beside it, must be on the board.
        let off = |low: f64, high: f64, end: f64, room: f64| (0.5 - low - room).max(0.0) + (high - room - end + 0.5).max(0.0);
        let mut sum = off(a[0], z[0], w, self.room[0]) + off(a[1], z[1], h, self.room[1]);
        for (k, r) in self.rooms.iter().enumerate() { if k != i { sum += over(*r); } }
        for s in self.b.corners() { sum += over([[s[0] - SCREW_ROOM, s[1] - SCREW_ROOM], [s[0] + SCREW_ROOM, s[1] + SCREW_ROOM]]); }
        sum
    }
    fn cost(&self, i: usize) -> f64 {
        let ([a, z], [w, h]) = (self.rooms[i], self.b.size);
        let edge = if self.outside[i] {
            // A screw terminal takes its wires on one side, and that side looks out over the edge.
            let beside = [h - z[1], a[0], a[1], w - z[0]];
            let (near, pull) = if self.places[i].package.id == "terminal" { (beside[usize::from(self.places[i].turn / 90)], 6.0) } else { (beside.into_iter().fold(f64::MAX, f64::min), 2.5) };
            (near + self.room[0] - 0.5).max(0.0) * pull
        } else { ((a[0] + z[0] - w).abs() + (a[1] + z[1] - h).abs()) * 0.04 };
        self.wires(i) + edge + self.clash(i) * 25.0
    }
    fn settled(&self) -> bool { (0..self.places.len()).all(|i| self.clash(i) < 1e-6) }
    fn shake(&mut self) {
        let (n, [w, h]) = (self.places.len(), self.b.size);
        let rounds = (n * 6000).clamp(12_000, 260_000);
        let mut dice = Dice(0x9E37_79B9_7F4A_7C15);
        for r in 0..rounds {
            let done = r as f64 / rounds as f64;
            let (heat, reach) = (12.0 * 0.004f64.powf(done), (w.max(h) * 0.6 * (1.0 - done)).max(1.0));
            let i = dice.below(n);
            let kind = dice.next();
            let other = (kind < 0.12 && n > 1).then(|| (i + 1 + dice.below(n - 1)) % n);
            let both = |s: &Self| s.cost(i) + other.map_or(0.0, |k| s.cost(k));
            let before = both(self);
            let (was, was_other) = (self.places[i].clone(), other.map(|k| self.places[k].clone()));
            if let Some(k) = other { let at = self.places[k].at; self.places[k].at = self.places[i].at; self.places[i].at = at; self.settle(k); }
            else if kind < 0.3 { self.places[i].turn = (self.places[i].turn + 90 * (1 + dice.below(3) as u16)) % 360; }
            else { let at = self.places[i].at; self.places[i].at = [snap(at[0] + (dice.next() - 0.5) * 2.0 * reach).clamp(0.0, w), snap(at[1] + (dice.next() - 0.5) * 2.0 * reach).clamp(0.0, h)]; }
            self.settle(i);
            let worse = both(self) - before;
            if worse > 0.0 && dice.next() >= (-worse / heat).exp() {
                self.places[i] = was; self.settle(i);
                if let (Some(k), Some(p)) = (other, was_other) { self.places[k] = p; self.settle(k); }
            }
        }
    }
}

/// Place every part. The board gets a size that suits them, unless the person gave it one.
pub fn all(b: &mut Board, c: &Circuit, j: &Joined, real: &[usize], file: &Value) {
    b.tracks.clear();
    b.vias.clear();
    let had = std::mem::take(&mut b.places);
    let mut places: Vec<Place> = real.iter().filter_map(|i| {
        let was = had.iter().find(|p| p.part == *i && p.chosen);
        Some(Place { part: *i, at: [0.0; 2], turn: 0, package: packages::pick(&c.parts[*i], was.map(|p| p.package.id), b.by_hand)?, chosen: was.is_some() })
    }).collect();
    let rooms: Vec<P> = places.iter().map(|p| { let [a, z] = p.package.room(); [z[0] - a[0] + 2.0 * ROOM[0], z[1] - a[1] + 2.0 * ROOM[1]] }).collect();
    if !b.sized {
        let area = rooms.iter().map(|r| r[0] * r[1]).sum::<f64>() * FULL + if b.screws { 4.0 * 49.0 } else { 0.0 };
        let long = rooms.iter().map(|r| r[0].max(r[1])).fold(0.0, f64::max);
        let least = if b.screws { 4.0 * SCREW_IN } else { 8.0 };
        let w = (area * 1.5).sqrt().max(long + 3.0).max(least + 4.0).ceil();
        b.size = [w, (area / w).max(least).max(rooms.iter().map(|r| r[0].min(r[1])).fold(0.0, f64::max) + 3.0).ceil()];
    }
    // As the circuit is drawn, shrunk to the board.
    let drawn = |i: usize| super::place_of(&file["parts"].as_array().and_then(|l| l.iter().find(|p| p["id"] == c.parts[i].id.as_str())).map_or(Value::Null, |p| p["at"].clone())).unwrap_or([0.0; 2]);
    let at: Vec<P> = places.iter().map(|p| drawn(p.part)).collect();
    let (lo, hi) = at.iter().fold(([f64::MAX; 2], [f64::MIN; 2]), |(a, z), p| ([a[0].min(p[0]), a[1].min(p[1])], [z[0].max(p[0]), z[1].max(p[1])]));
    let grown = b.sized;
    for _ in 0..8 {
        for (p, d) in places.iter_mut().zip(&at) { for x in 0..2 { let t = if hi[x] - lo[x] < 1e-6 { 0.5 } else { (d[x] - lo[x]) / (hi[x] - lo[x]) }; p.at[x] = snap(b.size[x] * (0.15 + 0.7 * t)); } p.turn = 0; }
        let mut plan = Plan::new(b, c, j, places);
        plan.shake();
        let fine = plan.settled();
        places = plan.places;
        if fine || grown { break; }
        b.size = [(b.size[0] * 1.08).ceil(), (b.size[1] * 1.08).ceil()];
    }
    b.places = places;
}

/// Put one part that is new where there is room for it, near what it is wired to; beside the board when there is none.
pub fn one(b: &mut Board, c: &Circuit, j: &Joined, part: usize) {
    let Some(package) = packages::pick(&c.parts[part], None, b.by_hand) else { return };
    let mut places = b.places.clone();
    places.push(Place { part, at: [0.0; 2], turn: 0, package, chosen: false });
    let i = places.len() - 1;
    let mut plan = Plan::new(b, c, j, places);
    // The others stand where they were put, closer than this one would.
    plan.room = ROOM;
    for k in 0..=i { plan.settle(k); }
    let (mut best, mut at) = (f64::MAX, None);
    for turn in [0, 90, 180, 270] { for y in 0..=(b.size[1] / STEP) as usize { for x in 0..=(b.size[0] / STEP) as usize {
        plan.places[i].at = [x as f64 * STEP, y as f64 * STEP];
        plan.places[i].turn = turn;
        plan.settle(i);
        if plan.clash(i) > 1e-6 { continue; }
        let cost = plan.cost(i);
        if cost < best - 1e-9 { best = cost; at = Some((plan.places[i].at, turn)); }
    } } }
    let mut p = plan.places.swap_remove(i);
    // Beside the others that found no room either.
    let below = b.places.iter().filter(|q| q.at[0] > b.size[0]).map(|q| q.rect(q.package.room())[1][1]).fold(0.0, f64::max);
    let [a, _] = p.package.room();
    (p.at, p.turn) = at.unwrap_or(([snap(b.size[0] + 2.0 - a[0]), snap(below + 2.0 - a[1])], 0));
    b.places.push(p);
}
