//! Where each part's name is printed: beside it, clear of every part, pad, screw and other name, so that it can still be
//! read once the parts are on.
use super::packages::P;
use super::shape::{Shape, far};
use super::{Board, SCREW_ROOM, letters, touch};
use crate::Circuit;

/// How high names are, in millimeters: the smaller one, which every maker still prints well, only where the other has no room.
const HIGH: [f64; 2] = [1.0, 0.8];
/// How far from its part a name still reads as the part's own.
const REACH: f64 = 3.0;
const STEP: f64 = 0.25;

pub struct Name { pub at: P, pub high: f64, /** It runs upward. */ pub up: bool, pub room: [P; 2], pub lines: Vec<Vec<P>> }
struct Spot { at: P, high: f64, up: bool, room: [P; 2], cost: f64 }

/// Between two boxes; nothing where they touch.
fn gap([a, b]: [P; 2], [c, d]: [P; 2]) -> f64 { (c[0] - b[0]).max(a[0] - d[0]).max(0.0).hypot((c[1] - b[1]).max(a[1] - d[1]).max(0.0)) }

/// The board's names, by place, clear of the `marks` printed already. None where there is no room for one.
pub fn places(b: &Board, c: &Circuit, pads: &[Shape], marks: &[Shape]) -> Vec<Option<Name>> {
    let rooms: Vec<[P; 2]> = b.places.iter().map(|p| p.rect(p.package.room())).collect();
    let mut open: Vec<(usize, Vec<Spot>)> = (0..rooms.len()).map(|i| (i, spots(b, &rooms, marks, i, &c.parts[b.places[i].part].id))).collect();
    let mut out: Vec<Option<Name>> = rooms.iter().map(|_| None).collect();
    // The one with the fewest places left goes first, so that it is not shut in by one that could go elsewhere.
    while let Some(k) = (0..open.len()).min_by_key(|k| (open[*k].1.len(), open[*k].0)) {
        let (i, spots) = open.swap_remove(k);
        let name = &c.parts[b.places[i].part].id;
        let best = spots.into_iter().reduce(|a, b| if b.cost < a.cost - 1e-9 { b } else { a }).or_else(|| inside(b, pads, &rooms, i, name));
        if let Some(s) = best {
            for (_, l) in &mut open { l.retain(|o| !touch(o.room, s.room)); }
            let lines = letters::write(name, s.high, [0.0; 2]).into_iter().map(|l| l.into_iter().map(|[x, y]| if s.up { [s.at[0] + y, s.at[1] - x] } else { [s.at[0] + x, s.at[1] + y] }).collect()).collect();
            out[i] = Some(Name { at: s.at, high: s.high, up: s.up, room: s.room, lines });
        }
    }
    out
}

fn spot(name: &str, at: P, high: f64, up: bool, cost: f64) -> Spot {
    let (l, t) = (letters::width(name, high) / 2.0 + 0.15, high / 2.0 + 0.15);
    let [x, y] = if up { [t, l] } else { [l, t] };
    Spot { at, high, up, room: [[at[0] - x, at[1] - y], [at[0] + x, at[1] + y]], cost }
}

/// Every place beside the part where its name has room among the parts, the nearer ones cheaper.
fn spots(b: &Board, rooms: &[[P; 2]], marks: &[Shape], i: usize, name: &str) -> Vec<Spot> {
    let [a, z] = rooms[i];
    let m = [f64::midpoint(a[0], z[0]), f64::midpoint(a[1], z[1])];
    let reach = letters::width(name, HIGH[0]) + REACH;
    let near: Vec<[P; 2]> = rooms.iter().enumerate().filter(|(k, r)| *k != i && gap(**r, rooms[i]) < reach + 1.0).map(|(_, r)| *r).collect();
    let marks: Vec<&Shape> = marks.iter().filter(|m| m.apart(&Shape::Rect(a, z)) < reach + 1.0).collect();
    let mut all = vec![];
    for (high, small) in [(HIGH[0], 0.0), (HIGH[1], 1.5)] {
        for up in [false, true] {
            let half = spot(name, [0.0; 2], high, up, 0.0).room[1];
            // Close beside it on each side, and on from there.
            let line = |lo: f64, hi: f64, half: f64| { let (from, to) = (lo - half - REACH, hi + half + REACH); let n = ((to - from) / STEP) as usize; (0..=n).map(move |k| from + k as f64 * STEP).chain([lo - half - 0.3, f64::midpoint(lo, hi), hi + half + 0.3]) };
            for x in line(a[0], z[0], half[0]) { for y in line(a[1], z[1], half[1]) {
                let mut s = spot(name, [x, y], high, up, 0.0);
                let r = s.room;
                let own = gap(r, rooms[i]);
                if !(0.1..=REACH).contains(&own) || near.iter().any(|o| gap(*o, r) < 0.1) { continue; }
                if [r[0], r[1], [r[0][0], r[1][1]], [r[1][0], r[0][1]]].iter().any(|p| b.inside(*p) < 0.2) || b.corners().iter().any(|q| Shape::Rect(r[0], r[1]).from(*q) < SCREW_ROOM) { continue; }
                if marks.iter().any(|m| m.apart(&Shape::Rect(r[0], r[1])) < 0.05) { continue; }
                // Nearer to another part than to its own, it would be read as that one's.
                let others = near.iter().map(|o| gap(*o, r)).fold(f64::MAX, f64::min);
                let mistaken = if others < own + 0.1 { 4.0 } else { 0.0 };
                // Over the part first, then under it, then beside it; and in line with its middle.
                let over = if y < a[1] { 0.0 } else if y > z[1] { 0.2 } else { 0.5 };
                s.cost = small + mistaken + over + (own - 0.3).max(0.0) * 2.0 + if up { 0.8 } else { 0.0 } + 0.3 * if y < a[1] || y > z[1] { (x - m[0]).abs() } else { (y - m[1]).abs() };
                all.push(s);
            } }
        }
    }
    all
}

/// Under its own part, where it can be read until that is put on: only for one that is large enough.
fn inside(b: &Board, pads: &[Shape], rooms: &[[P; 2]], i: usize, name: &str) -> Option<Spot> {
    let [a, z] = b.places[i].rect(b.places[i].package.body);
    let m = [f64::midpoint(a[0], z[0]), f64::midpoint(a[1], z[1])];
    let mut found: Vec<Spot> = vec![];
    for high in HIGH { for up in [false, true] { for dx in -8..=8 { for dy in -8..=8 {
        let at = [m[0] + (z[0] - a[0]) * f64::from(dx) / 20.0, m[1] + (z[1] - a[1]) * f64::from(dy) / 20.0];
        let s = spot(name, at, high, up, far(at, m) + if up { 0.5 } else { 0.0 } + (HIGH[0] - high) * 10.0);
        let r = s.room;
        if r[0][0] > a[0] && r[0][1] > a[1] && r[1][0] < z[0] && r[1][1] < z[1] && pads.iter().all(|p| p.apart(&Shape::Rect(r[0], r[1])) > 0.1) && rooms.iter().enumerate().all(|(k, o)| k == i || !touch(*o, r)) && b.inside(r[0]) > 0.2 && b.inside(r[1]) > 0.2 { found.push(s); }
    } } } }
    found.into_iter().reduce(|a, b| if b.cost < a.cost - 1e-9 { b } else { a })
}
