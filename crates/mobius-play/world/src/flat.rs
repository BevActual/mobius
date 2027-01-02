//! Flat games: everything that counts is on one upright sheet, seen from the side. What is there is pictures (`Drawing`),
//! and the ground is painted square by square as rows of letters (`flat.json`), which a person paints with the pointer and
//! a model writes as it would draw a map. Behind it and before it lie layers, each so far away, which go by as things that
//! far away do.
//!
//! It is the same world as any other: metres, z up, the sheet at y = 0. So rules, minds, travelling, levels and going back in
//! time are what they are everywhere, and something solid made in 3D can stand in a flat game.
use crate::files::{Kind, Pack, Strip};
use crate::physics::{Physics, Vector};
use crate::player;
use crate::things::Playing;
use bevy_ecs::prelude::*;
use rapier3d_f64::prelude::{Capsule, ColliderBuilder, RigidBodyBuilder};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

/// How far what is solid goes to both sides of the sheet: enough to stand on, and no way round.
pub const DEEP: f64 = 0.5;
/// How thick a ledge is that one comes through from below.
const LEDGE: f64 = 0.24;
const MOST_CELLS: usize = 400_000;

/// What a flat game is besides: how wide a square of its painted ground is, and whether its pictures are made of dots that
/// are to stay square.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, default)]
pub struct Flat { pub square: f64, pub dots: bool }
impl Default for Flat { fn default() -> Self { Flat { square: 1.0, dots: false } } }

/// The painted ground of one level, and what lies behind and before it.
#[derive(Clone, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields, default)]
pub struct Sheet {
    pub version: u32,
    /// Which letter is which kind of ground. A space or a dot is nothing.
    pub letters: BTreeMap<String, String>,
    /// Where the first letter of the lowest row is, in squares from 0, 0.
    pub left: i32,
    pub low: i32,
    /// From the top down, as it is seen.
    pub rows: Vec<String>,
    /// From far to near. A level without any has those of the first.
    pub layers: Vec<Layer>,
}
#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Layer {
    pub name: String,
    pub picture: String,
    /// Metres behind the game, or before it when less than 0.
    pub away: f64,
    /// How high it is as it is seen where the level starts, and where its foot is there, in metres.
    pub high: f64,
    #[serde(default)]
    pub low: f64,
    /// One that is there once: how far to the right of the middle it is, where the level starts.
    #[serde(default)]
    pub along: f64,
    /// It is there once, rather than again and again to both sides.
    #[serde(default)]
    pub once: bool,
    /// What it is called in Mobius's Paint, where it is drawn. Only Mobius asks.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub paint: Option<String>,
}
pub const NEAREST: f64 = -10.0;
pub const FURTHEST: f64 = 2000.0;

pub type At = (i32, i32);
/// Painted ground by its squares: along, and up.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Painted(pub BTreeMap<At, usize>);

impl Sheet {
    pub fn read(&self, pack: &Pack) -> Result<Painted, String> {
        let mut kinds = BTreeMap::new();
        for (letter, kind) in &self.letters {
            let mut all = letter.chars();
            let (Some(c), None) = (all.next(), all.next()) else { return Err(format!("“{letter}” is not one letter.")) };
            if c == ' ' || c == '.' { return Err("a space and a dot are nothing, and cannot be a kind of ground.".into()) }
            let Some(k) = pack.kind(kind) else { return Err(format!("“{letter}” is a “{kind}”, and there is no kinds/{kind}.json.")) };
            if pack.kinds[k].look.ground.is_none() { return Err(format!("“{letter}” is a “{kind}”, and kinds/{kind}.json has no “ground” in its look to paint with.")) }
            kinds.insert(c, k);
        }
        let mut painted = Painted::default();
        for (n, row) in self.rows.iter().rev().enumerate() {
            for (i, c) in row.chars().enumerate() {
                if c == ' ' || c == '.' { continue }
                let Some(k) = kinds.get(&c) else { return Err(format!("row {} has “{c}”, which “letters” does not say what it is.", self.rows.len() - n)) };
                painted.0.insert((self.left.saturating_add(i as i32), self.low.saturating_add(n as i32)), *k);
            }
            if painted.0.len() > MOST_CELLS { return Err(format!("a level has up to {MOST_CELLS} squares of painted ground.")) }
        }
        for l in &self.layers {
            if !(NEAREST..=FURTHEST).contains(&l.away) || !(0.1..=1000.0).contains(&l.high) || !(-1000.0..=1000.0).contains(&l.low) || !(-10_000.0..=10_000.0).contains(&l.along) { return Err(format!("the layer “{}” is from {NEAREST} to {FURTHEST} metres away, 0.1 to 1000 high, and its foot is no further than 1000 up or down.", l.name)) }
        }
        Ok(painted)
    }
}

impl Painted {
    pub fn is(&self, at: At) -> Option<usize> { self.0.get(&at).copied() }
    /// The squares it is in, from the lowest left to the highest right.
    pub fn ends(&self) -> Option<(At, At)> {
        self.0.keys().fold(None, |ends, &(x, z)| Some(ends.map_or(((x, z), (x, z)), |((a, b), (c, d)): (At, At)| ((a.min(x), b.min(z)), (c.max(x), d.max(z))))))
    }
    /// Squares of one sort as few boxes as can be: along first, so that one never catches on a seam in the ground.
    fn boxes(&self, of: impl Fn(usize) -> bool, tall: bool) -> Vec<(At, At)> {
        let mut rows: BTreeMap<i32, Vec<(i32, i32)>> = BTreeMap::new();
        for (&(x, z), k) in &self.0 {
            if !of(*k) { continue }
            let row = rows.entry(z).or_default();
            match row.last_mut() { Some(r) if r.1 + 1 == x => r.1 = x, _ => row.push((x, x)) }
        }
        let mut done: Vec<(At, At)> = Vec::new();
        let mut open: BTreeMap<(i32, i32), usize> = BTreeMap::new();
        for (z, runs) in rows {
            let mut now = BTreeMap::new();
            for r in runs {
                let n = match open.get(&r).filter(|n| tall && done[**n].1.1 + 1 == z) { Some(&n) => { done[n].1.1 = z; n } None => { done.push(((r.0, z), (r.1, z))); done.len() - 1 } };
                now.insert(r, n);
            }
            open = now;
        }
        done
    }
}

/// How large the one you play is to the touch: half as wide as it is, and how tall.
#[derive(Resource, Clone, Copy, Debug, PartialEq)]
pub struct Figure { pub wide: f64, pub tall: f64 }
impl Default for Figure { fn default() -> Self { Figure { wide: player::WIDE, tall: player::TALL } } }
impl Figure {
    /// As large as its picture, when it is one.
    pub fn of(pack: &Pack) -> Figure {
        let Some(d) = pack.kind(&pack.game.play).and_then(|k| pack.kinds[k].look.drawn.as_ref()) else { return Figure::default() };
        let tall = (d.high * 0.9).clamp(0.2, 20.0);
        Figure { wide: (d.wide * 0.24).clamp(0.08, tall * 0.49), tall }
    }
    /// The shape it has, `grown` by some metres all round, from its feet.
    pub fn shape(self, grown: f64) -> Capsule { Capsule::new(Vector::Z * self.wide, Vector::Z * (self.tall - self.wide), self.wide + grown) }
}

// What is painted is no thing: what is solid of it says by its number what it is.
const THROUGH: u128 = 1 << 64;
const PAINTED: u128 = (1 << 65) | u64::MAX as u128;
/// The mark of something solid that is come through from below.
pub fn through(tag: u128) -> u128 { tag | THROUGH }
/// Whether one is let through something solid: from below, and down again when asked.
pub fn lets(tag: u128, top: f64, feet: f64, down: bool) -> bool { tag != u128::MAX && tag & THROUGH != 0 && (down || feet < top - 0.06) }
/// The kind of painted ground that something solid is.
pub fn kind_of(tag: u128) -> Option<usize> { (tag != u128::MAX && tag & (1 << 65) != 0).then_some((tag >> 66) as usize) }

/// What is solid of the painted ground.
pub fn stand(world: &mut World) {
    let Playing(pack) = world.resource::<Playing>().clone();
    world.insert_resource(Figure::of(&pack));
    let Some(flat) = pack.game.flat else { return };
    if let Some(mut ways) = world.get_resource_mut::<crate::minds::Ways>() { ways.forget() }
    let physics = &mut world.resource_mut::<Physics>().0;
    let body = physics.insert_body(RigidBodyBuilder::fixed());
    let s = flat.square;
    let mut put = |low: Vector, high: Vector, tag: u128, grip: f64| {
        let (middle, half) = ((low + high) * 0.5, (high - low) * 0.5);
        physics.insert_collider(ColliderBuilder::cuboid(half.x, half.y, half.z).translation(middle).user_data(tag).collision_groups(crate::held::still()).friction(grip), Some(body));
    };
    let used: BTreeSet<usize> = pack.painted.0.values().copied().collect();
    for k in used {
        let kind = &pack.kinds[k];
        let (climbs, below) = (kind.body.climb, kind.body.from_below);
        let tag = PAINTED | (k as u128) << 66;
        let grip = kind.body.grip.unwrap_or(0.7).clamp(0.0, 2.0);
        for (low, high) in pack.painted.boxes(|other| other == k, !below) {
            let (x, z) = ((f64::from(low.0) * s, f64::from(high.0 + 1) * s), (f64::from(low.1) * s, f64::from(high.1 + 1) * s));
            // One stands on the top of a ladder, and climbs down through it.
            if climbs || below { put(Vector::new(x.0, -DEEP, z.1 - LEDGE * s), Vector::new(x.1, DEEP, z.1), through(tag), grip) }
            else { put(Vector::new(x.0, -DEEP, z.0), Vector::new(x.1, DEEP, z.1), tag, grip) }
        }
    }
}

/// Whether there is something to climb at a place.
pub fn climbs(pack: &Pack, at: Vector) -> bool {
    let Some(flat) = pack.game.flat else { return false };
    pack.painted.is(((at.x / flat.square).floor() as i32, (at.z / flat.square).floor() as i32)).is_some_and(|k| pack.kinds[k].body.climb)
}

/// The way one goes who jumps off an edge as far as can be, and whether that ends on ground.
pub fn reaches(pack: &Pack, painted: &Painted, from: Vector, way: f64, figure: Figure) -> Option<(Vec<Vector>, bool)> {
    let (flat, moves) = (pack.game.flat?, pack.game.moves);
    if moves.jump <= 0.0 { return None }
    let hard = |x: f64, z: f64| painted.is(((x / flat.square).floor() as i32, (z / flat.square).floor() as i32)).filter(|k| !pack.kinds[*k].body.climb);
    let mut all = vec![from];
    for n in 1..400 {
        // Nobody leaves at the last moment at full speed every time: a little less than can be.
        let t = f64::from(n) * 0.02;
        let at = from + Vector::new(way * moves.speed * 0.94 * t, 0.0, player::arc(moves, moves.jumps, t));
        let was = all.last().copied().unwrap_or(from);
        // Down onto something, with the middle of its feet.
        if at.z < was.z && let Some(k) = hard(at.x, at.z) {
            let top = ((at.z / flat.square).floor() + 1.0) * flat.square;
            if was.z >= top - 1e-6 { all.push(Vector::new(at.x, 0.0, top)); return Some((all, true)) }
            if !pack.kinds[k].body.from_below { return Some((all, false)) }
        }
        let stops = |z: f64| hard(at.x + way * figure.wide, z).is_some_and(|k| !pack.kinds[k].body.from_below);
        if at.z > was.z && (stops(at.z + 0.05) || stops(at.z + figure.tall)) { return Some((all, false)) }
        if at.z < from.z - 9.0 { return Some((all, false)) }
        all.push(at);
    }
    Some((all, false))
}

/// What a picture of ground is made of: as many squares along and up as it says. The outer ones are edges and corners, and
/// those inside go on and on. Which of them a quarter of a square is: along and down, in squares of the picture.
pub fn piece(painted: &Painted, at: At, kind: usize, tiles: [u32; 2], right: bool, top: bool) -> [u32; 2] {
    let same = |dx: i32, dz: i32| painted.is((at.0 + dx, at.1 + dz)) == Some(kind);
    let one = |ends: bool, last: bool, n: i32, of: u32| {
        if of < 3 { return if ends && last { of - 1 } else { 0 } }
        if ends { if last { of - 1 } else { 0 } } else { 1 + n.rem_euclid(of as i32 - 2) as u32 }
    };
    [one(!same(if right { 1 } else { -1 }, 0), right, at.0, tiles[0]), one(!same(0, if top { 1 } else { -1 }), !top, -at.1, tiles[1])]
}

/// The first of its moves that has one of these names.
pub fn strip<'a>(kind: &'a Kind, called: &[&str]) -> Option<&'a Strip> {
    let moves = &kind.look.drawn.as_ref()?.moves;
    called.iter().find_map(|c| moves.iter().find(|(n, _)| n.eq_ignore_ascii_case(c))).map(|(_, s)| s)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn of(rows: &[&str]) -> Painted {
        let mut p = Painted::default();
        for (z, row) in rows.iter().rev().enumerate() { for (x, c) in row.chars().enumerate() { if c == '#' { p.0.insert((x as i32, z as i32), 0); } } }
        p
    }
    #[test]
    fn ground_is_few_boxes_and_has_no_seam_along_its_top() {
        let p = of(&["..##..", "######", "######", "#....#"]);
        let boxes = p.boxes(|_| true, true);
        assert_eq!(boxes, vec![((0, 0), (0, 0)), ((5, 0), (5, 0)), ((0, 1), (5, 2)), ((2, 3), (3, 3))]);
        assert_eq!(p.ends(), Some(((0, 0), (5, 3))));
    }
    #[test]
    fn edges_and_corners_fit_by_themselves() {
        let p = of(&[".#.", "###", "###"]);
        let at = |at, right, top| piece(&p, at, 0, [3, 3], right, top);
        assert_eq!([at((1, 2), false, true), at((1, 2), true, true)], [[0, 0], [2, 0]]);
        assert_eq!(at((1, 1), false, true), [1, 1]);
        assert_eq!([at((0, 1), false, true), at((2, 0), true, false)], [[0, 0], [2, 2]]);
        // A wider picture goes on through what it has inside.
        assert_eq!([0, 1, 2, 3].map(|x| piece(&of(&["#######"]), (x + 1, 0), 0, [5, 3], false, true)[0]), [2, 3, 1, 2]);
    }
}
