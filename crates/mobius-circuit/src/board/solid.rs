//! The board as a thing: how high each part stands, how far its legs come out below, and where something has to reach it
//! from outside. CAD makes a case from it (`mobius-workspace`, cad_case.rs), in the board's own directions: millimeters
//! from its top left corner, x to the right and y down.
use super::packages::{P, Package};
use super::{Board, Done, SCREW, touch};
use crate::Part;
use serde_json::{Value, json};

/// The usual board, and how far legs are left standing out below it.
const THICK: f64 = 1.6;
const LEGS: f64 = 2.0;
/// Wires come in through the wall when the terminal is this near to it.
const REACH: f64 = 10.0;

/// How high it stands on the board: the usual part of each package, the higher one where they differ.
fn high(p: &Part, k: &Package) -> f64 {
    let wide = k.body[1][0] - k.body[0][0];
    match k.id {
        "0805" => 1.3, "1206" => 1.7, "1210" => 2.6, "sod-123" => 1.4, "sot-23" => 1.2, "sot-23-5" => 1.5, "sot-223" => 1.8,
        "soic" => if wide > 5.0 { 2.7 } else { 1.8 },
        "dip" => 5.1, "can" => 7.7,
        "axial" => (k.body[1][1] - k.body[0][1]) + 0.5,
        "radial" if p.kind.kind == "electrolytic" => if wide < 7.0 { 12.5 } else if wide < 11.0 { 21.0 } else { 33.0 },
        "radial" => 10.0,
        "ldr" => 5.0, "led-5" => 9.7, "led-3" => 6.3, "to-92" => 9.0, "to-220" => 20.0, "fuse-holder" => 12.0, "button" | "button-flat" => 5.0, "slide" => 9.0, "trimmer" => 10.5, "buzzer" => 9.7, "terminal" => 10.2, "header" => 8.7,
        _ => 10.0,
    }
}

/// What has to be reached from above: what for, where on the part before it is turned, how large, and whether it is round.
fn lid(p: &Part, k: &Package) -> Option<(&'static str, P, P, bool)> {
    let whole = [k.body[1][0] - k.body[0][0], k.body[1][1] - k.body[0][1]];
    let middle = [f64::midpoint(k.body[0][0], k.body[1][0]), f64::midpoint(k.body[0][1], k.body[1][1])];
    Some(match (p.kind.kind.as_str(), k.id) {
        ("led", "led-5") => ("light", [0.0; 2], [5.0; 2], true),
        ("led", _) => ("light", [0.0; 2], [3.0; 2], true),
        ("button", _) => ("press", [0.0; 2], [3.5; 2], true),
        ("switch", _) => ("slide", [0.0; 2], [4.5, 2.0], false),
        ("pot", _) => ("turn", [k.body[1][0] - 1.4, 0.0], [2.5; 2], true),
        ("light-sensor", _) => ("sense", [0.0; 2], [5.1; 2], true),
        ("temperature-sensor", _) => ("sense", [0.0; 2], [3.0; 2], true),
        ("buzzer", _) => ("sound", [0.0; 2], [8.0; 2], true),
        (_, "header" | "terminal") => ("plug", middle, whole, false),
        _ => return None,
    })
}

/// A screw terminal's wires, when they come straight in over the board's edge with nothing in their way.
fn wires(b: &Board, i: usize, highs: &[f64]) -> Option<Value> {
    let p = &b.places[i];
    if p.package.id != "terminal" { return None; }
    let ([a, z], [w, h]) = (p.rect(p.package.body), b.size);
    // The side its wires come in on is below it before it is turned.
    let (side, far, way) = match p.turn { 90 => ("left", a[0], [[0.0, a[1]], [a[0], z[1]]]), 180 => ("top", a[1], [[a[0], 0.0], [z[0], a[1]]]), 270 => ("right", w - z[0], [[z[0], a[1]], [w, z[1]]]), _ => ("bottom", h - z[1], [[a[0], z[1]], [z[0], h]]) };
    if far > REACH || b.places.iter().enumerate().any(|(k, o)| k != i && highs[k] > 2.0 && touch(o.rect(o.package.body), way)) { return None; }
    let along = usize::from(matches!(side, "left" | "right"));
    Some(json!({ "side": side, "at": [super::mm(f64::midpoint(a[along], z[along])), 3.5], "size": [super::mm(z[along] - a[along] - 1.0), 5.0], "round": false, "kind": "plug" }))
}

impl Done<'_> {
    /// What a case is made round. The board has to have every part in its place.
    pub fn solid(&self, name: &str) -> Result<Value, String> {
        let b = &self.board;
        if let Some(p) = self.problems.iter().find(|p| p.stops) { return Err(format!("The board is not ready for a case yet. {}", p.says)); }
        let part = |i: usize| &self.c.parts[b.places[i].part];
        let highs: Vec<f64> = b.places.iter().enumerate().map(|(i, p)| high(part(i), &p.package)).collect();
        let mut openings = vec![];
        for (i, p) in b.places.iter().enumerate() {
            let mut o = if let Some(o) = wires(b, i, &highs) { o } else {
                let Some((kind, at, size, round)) = lid(part(i), &p.package) else { continue };
                json!({ "side": "lid", "at": super::at(p.on(at)), "size": if p.turn % 180 == 0 { size } else { [size[1], size[0]] }, "round": round, "kind": kind })
            };
            o["name"] = json!(part(i).called());
            openings.push(o);
        }
        Ok(json!({ "name": name, "size": super::at(b.size), "corner": b.corner, "thick": THICK,
            "holes": b.corners().iter().map(|p| json!({ "at": super::at(*p), "d": SCREW })).collect::<Vec<_>>(),
            "parts": b.places.iter().enumerate().map(|(i, p)| { let [a, z] = p.rect(p.package.body); json!({ "name": part(i).called(), "box": [super::at(a), super::at(z)], "high": highs[i], "round": p.package.round, "under": if p.package.flat { 0.0 } else { LEGS } }) }).collect::<Vec<_>>(),
            "openings": openings }))
    }
}
