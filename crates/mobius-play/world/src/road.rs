//! Roads. A road is a stroke on the ground (`ground::Shaping::Road`) whose points are kept to be taken hold of again. It
//! goes smoothly through them, the land is made level for it, and it lies on top as a surface of its own, which is what
//! wheels stand on. What drives by itself keeps to its middle line, and a race is run along it.
use crate::ground::Stroke;
use crate::physics::{Pose, Rotation, Vector};
use crate::tri::Tri;
use glam::Vec3;
use rapier3d_f64::prelude::{SharedShape, TriMeshFlags};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Surface { #[default] Asphalt, Dirt, Gravel }
impl Surface {
    /// How well a wheel holds on it, beside how it does on a dry road.
    pub fn holds(self) -> f64 { match self { Surface::Asphalt => 1.0, Surface::Dirt => 0.78, Surface::Gravel => 0.66 } }
}

/// A race along a road, from its first point: how often round, past how many flags on the way, and which kinds drive
/// against you.
#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields, default)]
pub struct Race { pub laps: u32, pub flags: u32, pub others: Vec<String> }
impl Default for Race { fn default() -> Self { Race { laps: 3, flags: 4, others: Vec::new() } } }

/// How far apart the places of a road's line are, in metres, and how many there are at most.
const APART: f64 = 1.0;
const MOST: usize = 6_000;
/// How far the land beside a road goes from its height to its own, for each metre it is wide.
pub const SHOULDER: f64 = 0.45;
/// The land under it lies so much lower, so that it never shows through.
pub const UNDER: f32 = 0.07;
const SKIRT: f64 = 0.4;

/// The middle line of a road: places about a metre apart with the way ahead at each.
#[derive(Clone, Debug, PartialEq)]
pub struct Track {
    pub at: Vec<Vector>,
    pub ahead: Vec<Vector>,
    /// How far along it each place is, and how long it is in all.
    pub far: Vec<f64>,
    pub long: f64,
    pub round: bool,
    pub wide: f64,
    pub of: Surface,
    pub race: Option<Race>,
}

/// The points a road is drawn by as a smooth line, along the ground. One that goes round ends where it began, which is not
/// said twice.
pub fn line(s: &Stroke) -> Vec<[f64; 2]> {
    let p = &s.along;
    let n = p.len();
    if n < 2 { return p.clone() }
    let round = s.round && n > 2;
    let of = |i: isize| if round { p[i.rem_euclid(n as isize) as usize] } else { p[i.clamp(0, n as isize - 1) as usize] };
    let parts = if round { n } else { n - 1 };
    let all: f64 = (0..parts as isize).map(|i| { let (a, b) = (of(i), of(i + 1)); libm::hypot(b[0] - a[0], b[1] - a[1]) }).sum();
    let apart = APART.min(s.wide * 0.4).max(all * 1.3 / MOST as f64).max(0.05);
    let mut out = Vec::new();
    for i in 0..parts as isize {
        let [a, b, c, d] = [of(i - 1), of(i), of(i + 1), of(i + 2)];
        let k = (libm::hypot(c[0] - b[0], c[1] - b[1]) / apart).ceil().clamp(1.0, 4000.0) as usize;
        for j in 0..k {
            let t = j as f64 / k as f64;
            out.push([0, 1].map(|x| 0.5 * (2.0 * b[x] + (c[x] - a[x]) * t + (2.0 * a[x] - 5.0 * b[x] + 4.0 * c[x] - d[x]) * t * t + (3.0 * b[x] - a[x] - 3.0 * c[x] + d[x]) * t * t * t)));
        }
    }
    if !round { out.push(p[n - 1]) }
    out
}

impl Track {
    /// `high` is how high the land is at a place, where there is any; over a gap a road goes on as a bridge does.
    pub fn of(s: &Stroke, high: impl Fn([f64; 2]) -> Option<f32>) -> Track {
        let line = line(s);
        let n = line.len();
        let round = s.round && s.along.len() > 2;
        let mut z: Vec<Option<f64>> = line.iter().map(|p| high(*p).map(f64::from)).collect();
        // From one side of a gap to the other in a straight line.
        let known: Vec<usize> = (0..n).filter(|i| z[*i].is_some()).collect();
        for i in 0..n {
            if z[i].is_some() { continue }
            let (a, b) = (known.iter().rev().find(|k| **k < i).copied(), known.iter().find(|k| **k > i).copied());
            z[i] = match (a, b) { (Some(a), Some(b)) => { let t = (i - a) as f64 / (b - a) as f64; Some(z[a].unwrap_or(0.0) * (1.0 - t) + z[b].unwrap_or(0.0) * t) } (Some(k), None) | (None, Some(k)) => z[k], _ => Some(0.0) };
        }
        let mut z: Vec<f64> = z.into_iter().map(|z| z.unwrap_or(0.0)).collect();
        // A wheel does not feel each bump of the land.
        for _ in 0..3 {
            let was = z.clone();
            for (i, to) in z.iter_mut().enumerate() {
                let reach = if round { 5 } else { 5.min(i).min(n - 1 - i) } as isize;
                *to = (-reach..=reach).map(|d| was[(i as isize + d).rem_euclid(n as isize) as usize]).sum::<f64>() / (2 * reach + 1) as f64;
            }
        }
        let at: Vec<Vector> = line.iter().zip(&z).map(|(p, z)| Vector::new(p[0], p[1], *z)).collect();
        let mut track = Track { ahead: Vec::new(), far: Vec::new(), long: 0.0, at, round, wide: s.wide, of: s.of, race: s.race.clone() };
        track.measure();
        track
    }
    fn measure(&mut self) {
        let n = self.at.len();
        let of = |i: isize| if self.round { self.at[i.rem_euclid(n as isize) as usize] } else { self.at[i.clamp(0, n as isize - 1) as usize] };
        self.ahead = (0..n as isize).map(|i| { let way = of(i + 1) - of(i - 1); Vector::new(way.x, way.y, 0.0).normalize_or(Vector::X) }).collect();
        self.far = self.at.windows(2).fold(vec![0.0], |mut all, w| { all.push(all[all.len() - 1] + w[0].distance(w[1])); all });
        self.long = self.far[n - 1] + if self.round { self.at[n - 1].distance(self.at[0]) } else { 0.0 };
    }
    /// The same road where its thing stands.
    pub fn placed(&self, at: Vector, turn: Rotation, size: f64) -> Track {
        let mut t = Track { at: self.at.iter().map(|p| at + turn * (*p * size)).collect(), wide: self.wide * size, ..self.clone() };
        t.measure();
        t
    }
    fn step(&self, i: usize, by: isize) -> usize { let n = self.at.len() as isize; let i = i as isize + by; (if self.round { i.rem_euclid(n) } else { i.clamp(0, n - 1) }) as usize }
    /// To the left of its middle, along the ground.
    pub fn left(&self, i: usize) -> Vector { let a = self.ahead[i]; Vector::new(-a.y, a.x, 0.0) }
    /// The place on its line nearest to `at`: near `from`, where one was a moment ago, or anywhere.
    pub fn nearest(&self, at: Vector, from: Option<usize>) -> usize {
        let off = |i: usize| { let d = self.at[i] - at; d.x * d.x + d.y * d.y + 0.25 * d.z * d.z };
        let best = |all: &mut dyn Iterator<Item = usize>| all.min_by(|a, b| off(*a).total_cmp(&off(*b))).unwrap_or(0);
        match from { Some(from) => best(&mut (-8..=12).map(|d| self.step(from.min(self.at.len() - 1), d))), None => best(&mut (0..self.at.len())) }
    }
    /// How far to the left of its middle a place is, which the line comes nearest to at `i`.
    pub fn aside(&self, at: Vector, i: usize) -> f64 { let d = at - self.at[i]; let l = self.left(i); d.x * l.x + d.y * l.y }
    /// The place so many metres further on.
    pub fn on(&self, i: usize, by: f64) -> usize {
        let to = self.far[i] + by;
        if self.round { self.index(to.rem_euclid(self.long)) } else { self.index(to.clamp(0.0, self.long)) }
    }
    pub fn index(&self, far: f64) -> usize { self.far.partition_point(|f| *f <= far).saturating_sub(1) }
    /// How sharply it bends at a place: one over the metres of the circle it is part of, and to the left when over nought.
    pub fn bend(&self, i: usize) -> f64 {
        let (a, b) = (self.step(i, -3), self.step(i, 3));
        let (u, v) = (self.ahead[a], self.ahead[b]);
        let gone = self.at[a].distance(self.at[i]) + self.at[i].distance(self.at[b]);
        if gone < 1e-6 { 0.0 } else { libm::atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y) / gone }
    }
    /// How it stands there: along the road, and up as it goes up.
    pub fn stands(&self, i: usize, aside: f64, over: f64) -> Pose {
        let (a, b) = (self.at[self.step(i, -2)], self.at[self.step(i, 2)]);
        let way = self.ahead[i];
        let rise = libm::atan2(b.z - a.z, libm::hypot(b.x - a.x, b.y - a.y).max(1e-6));
        Pose::from_parts(self.at[i] + self.left(i) * aside + Vector::Z * over, Rotation::from_rotation_z(libm::atan2(way.y, way.x)) * Rotation::from_rotation_y(-rise))
    }

    /// A band along it, from so far left of its middle to so far right, `up` over it; for the parts where `on` is so.
    pub fn band(&self, left: f64, right: f64, up: f64, on: impl Fn(usize) -> bool) -> Tri {
        let n = self.at.len();
        let mut t = Tri::default();
        for i in 0..if self.round { n } else { n - 1 } {
            if !on(i) { continue }
            let k = t.at.len() as u32;
            for j in [i, self.step(i, 1)] { for side in [left, right] { t.at.push(small(self.at[j] + self.left(j) * side + Vector::Z * up)); t.out.push(Vec3::Z) } }
            t.sides.extend([[k, k + 1, k + 2], [k + 1, k + 3, k + 2]]);
        }
        t
    }
    /// All of it with its edges, which go down into the land.
    pub fn whole(&self) -> Tri {
        let half = self.wide / 2.0;
        let mut t = self.band(half, -half, 0.0, |_| true);
        let n = self.at.len();
        for i in 0..if self.round { n } else { n - 1 } {
            let j = self.step(i, 1);
            for side in [1.0, -1.0] {
                let k = t.at.len() as u32;
                for x in [i, j] { for down in [0.0, SKIRT] { t.at.push(small(self.at[x] + self.left(x) * (half + down * 0.25) * side - Vector::Z * down)); t.out.push(small(self.left(x) * side)) } }
                t.sides.extend(if side > 0.0 { [[k, k + 2, k + 1], [k + 1, k + 2, k + 3]] } else { [[k, k + 1, k + 2], [k + 1, k + 3, k + 2]] });
            }
        }
        t
    }
    pub fn solid(&self, size: f64) -> Option<SharedShape> {
        let t = self.whole();
        let at = t.at.iter().map(|p| Vector::new(f64::from(p.x), f64::from(p.y), f64::from(p.z)) * size).collect();
        SharedShape::trimesh_with_flags(at, t.sides, TriMeshFlags::MERGE_DUPLICATE_VERTICES | TriMeshFlags::DELETE_DEGENERATE_TRIANGLES | TriMeshFlags::FIX_INTERNAL_EDGES).ok()
    }
}
fn small(v: Vector) -> Vec3 { Vec3::new(v.x as f32, v.y as f32, v.z as f32) }
