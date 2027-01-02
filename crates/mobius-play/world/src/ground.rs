//! Ground that was shaped by hand. What a brush did is kept as its strokes, on the thing it was done to, in that thing's own
//! metres: so a hill goes with its island, a stroke can be taken back, and Mobius can write one. Worked out here to a small
//! grid of heights, paths, grass and water, which bends the thing's own triangles: what is seen, what is stood on and what
//! a way is planned over are the same. Down where the thing ends nothing moves, so an island never turns inside out.
use crate::files::{Kind, Object, Shape};
use crate::road::{self, Race, Surface, Track};
use crate::tri::{Tri, shape};
use glam::{Vec2, Vec3};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Shaping { Raise, Lower, Smooth, Path, Grass, Water, /** What wheels go on; it lies over everything else that was done. */ Road }
/// One stroke of a brush.
#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Stroke {
    #[serde(rename = "do")]
    pub does: Shaping,
    /// Where it went, from the thing's own place in metres; one point is a dab.
    pub along: Vec<[f64; 2]>,
    /// How wide it is, from edge to edge.
    #[serde(default = "wide")]
    pub wide: f64,
    /// How many metres it raises or lowers in its middle, or how deep its water is.
    #[serde(default = "by")]
    pub by: f64,
    /// Of a road: whether it ends where it begins, what it is made of, and the race that is run along it.
    #[serde(default, skip_serializing_if = "is_not")]
    pub round: bool,
    #[serde(default, skip_serializing_if = "is_usual")]
    pub of: Surface,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub race: Option<Race>,
}
impl Default for Stroke { fn default() -> Self { Stroke { does: Shaping::Smooth, along: Vec::new(), wide: wide(), by: by(), round: false, of: Surface::Asphalt, race: None } } }
fn is_not(v: &bool) -> bool { !v }
fn is_usual(v: &Surface) -> bool { *v == Surface::Asphalt }
fn wide() -> f64 { 2.0 }
fn by() -> f64 { 0.5 }

pub const MOST_STROKES: usize = 2_000;
/// Dots of the grid, and triangles of one thing, at most.
const DOTS: f64 = 250_000.0;
const SIDES: usize = 160_000;
/// Water stands this far under the ground round it.
const UNDER: f32 = 0.07;
/// Paths lie this far over the ground, so that they are seen.
const OVER: f32 = 0.012;

impl Stroke {
    /// What of it cannot be.
    pub fn wrong(&self) -> Option<&'static str> {
        if self.along.is_empty() || self.along.len() > 400 { return Some("goes along from 1 to 400 points") }
        if !self.along.iter().flatten().all(|v| v.is_finite() && v.abs() < 1e4) { return Some("has a point that cannot be") }
        if !(0.1..=200.0).contains(&self.wide) { return Some("is from 0.1 to 200 metres wide") }
        if !(0.0..=100.0).contains(&self.by) { return Some("raises, lowers or is deep by 0 to 100 metres") }
        if self.does != Shaping::Road { return (self.round || self.race.is_some() || self.of != Surface::Asphalt).then_some("is no road, so it has no “round”, “of” or “race”") }
        if self.along.len() < 2 { return Some("goes along 2 points or more when it is a road") }
        if !(2.0..=40.0).contains(&self.wide) { return Some("is from 2 to 40 metres wide when it is a road") }
        if let Some(r) = &self.race && (!(1..=99).contains(&r.laps) || r.flags > 50 || r.others.len() > 11) { return Some("has a race of 1 to 99 laps, with up to 50 flags and 11 others") }
        None
    }
    fn road(&self) -> bool { self.does == Shaping::Road }
    /// How far it reaches to each side of its line.
    fn reach(&self) -> f32 { self.wide as f32 / 2.0 + if self.road() { (self.wide * road::SHOULDER).max(1.5) as f32 } else { 0.0 } }
}
/// What can be shaped: it stays where it is, and is made of objects, one of them wide enough to stand on.
pub fn can(kind: &Kind) -> bool { kind.body.does == crate::files::Does::Stays && kind.mind.is_none() && kind.look.model.is_none() && !kind.look.objects.is_empty() }

/// The ground of one thing, worked out from its strokes.
#[derive(Clone, Debug, PartialEq)]
pub struct Ground {
    low: Vec2, cell: f32, wide: usize, high: usize,
    up: Vec<f32>, path: Vec<f32>, grass: Vec<f32>, wet: Vec<f32>, level: Vec<f32>,
    /// How many dots something was done to there are from the corner up to each.
    done: Vec<u32>,
    /// Where a road lies, so that nothing grows through it, and the roads there are.
    bare: Vec<f32>,
    /// Where a road that was made before lies, so that one made later leaves its land alone.
    laid: Vec<bool>,
    pub roads: Vec<Track>,
    /// How far down the thing goes.
    deep: f32,
    /// Which of its objects is the one on top.
    pub top: usize,
}

fn eased(t: f32) -> f32 { let t = t.clamp(0.0, 1.0); t * t * (3.0 - 2.0 * t) }

impl Ground {
    pub fn of(kind: &Kind, strokes: &[Stroke]) -> Ground {
        let objects: Vec<Tri> = kind.look.objects.iter().map(shape).collect();
        let deep = -objects.iter().flat_map(|t| &t.at).map(|p| p.z).fold(0.0, f32::min);
        let first = strokes.first().and_then(|s| s.along.first()).map_or(Vec2::ZERO, |p| small(*p));
        let wide = |t: &Tri| -> f32 { t.sides.iter().map(|s| { let [a, b, c] = s.map(|i| t.at[i as usize]); (b - a).cross(c - a).z.max(0.0) }).sum() };
        let best = |of: &dyn Fn(&Tri) -> Option<f32>| objects.iter().enumerate().filter_map(|(i, t)| Some((i, of(t)?))).max_by(|a, b| a.1.total_cmp(&b.1)).map(|f| f.0);
        let top = best(&|t| height(t, first)).or_else(|| best(&|t| Some(wide(t)))).unwrap_or(0);
        let mut g = Ground::empty(strokes, deep.max(0.02), top);
        for s in strokes.iter().filter(|s| !s.road()) { g.stroke(s) }
        if strokes.iter().any(Stroke::road) && let Some(top) = objects.get(top) {
            let top = Heights::of(top);
            for s in strokes.iter().filter(|s| s.road()) { g.road(s, &top) }
        }
        g.count();
        g
    }
    fn empty(strokes: &[Stroke], deep: f32, top: usize) -> Ground {
        let (mut low, mut high, mut fine) = (Vec2::INFINITY, Vec2::NEG_INFINITY, 1.0f32);
        for s in strokes { let r = Vec2::splat(s.reach()); fine = fine.min(s.wide as f32 / 10.0); for p in if s.road() { road::line(s) } else { s.along.clone() } { let p = small(p); (low, high) = (low.min(p - r), high.max(p + r)) } }
        if strokes.is_empty() { (low, high) = (Vec2::ZERO, Vec2::ZERO) }
        let size = high - low;
        let cell = fine.max(0.06).max((f64::from(size.x) * f64::from(size.y) / DOTS).sqrt() as f32);
        // Its dots stand at the same places however far it reaches, so that one more stroke leaves the others as they are.
        let low = ((low / cell).floor() - 3.0) * cell;
        let (wide, tall) = (((size.x / cell) as usize) + 8, ((size.y / cell) as usize) + 8);
        let n = wide * tall;
        Ground { low, cell, wide, high: tall, up: vec![0.0; n], path: vec![0.0; n], grass: vec![0.0; n], wet: vec![0.0; n], level: vec![f32::NEG_INFINITY; n], done: Vec::new(), bare: vec![0.0; n], laid: vec![false; n], roads: Vec::new(), deep, top }
    }
    /// The dots within `r` of a line of points, each with how far off it is.
    fn round(&self, along: &[[f64; 2]], r: f32) -> Vec<(usize, f32)> {
        let mut far: std::collections::BTreeMap<usize, f32> = std::collections::BTreeMap::new();
        for i in 0..along.len().max(2) - 1 {
            let (a, b) = (small(along[i]), small(along[(i + 1).min(along.len() - 1)]));
            let (from, to) = ((a.min(b) - r - self.low) / self.cell, (a.max(b) + r - self.low) / self.cell);
            let long = (b - a).length_squared();
            for y in (from.y.max(0.0) as usize)..=(to.y.max(0.0) as usize).min(self.high - 1) { for x in (from.x.max(0.0) as usize)..=(to.x.max(0.0) as usize).min(self.wide - 1) {
                let p = self.low + Vec2::new(x as f32, y as f32) * self.cell;
                let d = p.distance(a + (b - a) * if long > 0.0 { ((p - a).dot(b - a) / long).clamp(0.0, 1.0) } else { 0.0 });
                if d < r { let had = far.entry(y * self.wide + x).or_insert(d); *had = had.min(d) }
            } }
        }
        far.into_iter().collect()
    }
    fn stroke(&mut self, s: &Stroke) {
        let (r, by) = (s.wide as f32 / 2.0, s.by as f32);
        let dots = self.round(&s.along, r);
        // Full in the middle and down to nothing at the edge: a hill, and a way with soft edges.
        let hill = |d: f32| { let k = 1.0 - (d / r) * (d / r); k * k };
        let full = |d: f32, inner: f32| eased((1.0 - d / r) / (1.0 - inner));
        let lowest = -self.deep * 0.8;
        match s.does {
            Shaping::Raise => for (i, d) in dots { self.up[i] += by * hill(d) },
            Shaping::Lower => for (i, d) in dots { self.up[i] = (self.up[i] - by * hill(d)).max(lowest) },
            Shaping::Smooth => {
                let reach = ((r * 0.25 / self.cell) as isize).clamp(1, 6);
                for _ in 0..4 {
                    let was = self.up.clone();
                    for &(i, d) in &dots {
                        let (x, y) = ((i % self.wide) as isize, (i / self.wide) as isize);
                        let (mut all, mut n) = (0.0, 0.0);
                        for (dx, dy) in [(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)] {
                            let (x, y) = (x + dx * reach, y + dy * reach);
                            if x >= 0 && y >= 0 && (x as usize) < self.wide && (y as usize) < self.high { all += was[y as usize * self.wide + x as usize] }
                            n += 1.0;
                        }
                        self.up[i] += (all / n - self.up[i]) * full(d, 0.5);
                    }
                }
            }
            Shaping::Road => {}
            Shaping::Path => for (i, d) in dots { let k = full(d, 0.4); self.path[i] = self.path[i].max(k); self.grass[i] = self.grass[i].min(1.0 - k) },
            Shaping::Grass => {
                // A little past its own edge, so that going over a path again leaves nothing of it.
                for (i, d) in self.round(&s.along, r * 1.25) { self.path[i] = self.path[i].min(1.0 - eased((1.25 - d / r) * 4.0)) }
                for (i, d) in dots { self.grass[i] = self.grass[i].max(full(d, 0.6)) }
            }
            Shaping::Water => {
                let level = s.along.iter().map(|p| self.at(&self.up, small(*p))).fold(f32::INFINITY, f32::min) - UNDER;
                for (i, d) in self.round(&s.along, r + self.cell * 2.5) {
                    let k = full(d, 0.5);
                    let to = level + UNDER - (by + UNDER) * k;
                    if k > 0.0 { self.up[i] = self.up[i].min(to).max(lowest); self.wet[i] = self.wet[i].max(k) }
                    self.level[i] = if self.level[i].is_finite() { self.level[i].min(level) } else { level };
                }
            }
        }
    }
    /// The land is as high as the road where it lies, and comes to its own height beside it.
    fn road(&mut self, s: &Stroke, top: &Heights) {
        let track = Track::of(s, |p| { let p = small(p); let base = top.at(p)?; Some(base + self.at(&self.up, p) * self.much(base)) });
        let (half, reach) = (s.wide as f32 / 2.0 + 0.2, s.reach());
        let mut near: std::collections::BTreeMap<usize, (f32, f32)> = std::collections::BTreeMap::new();
        let n = track.at.len();
        for i in 0..if track.round { n } else { n - 1 } {
            let (a, b) = (track.at[i], track.at[(i + 1) % n]);
            let (p, q, za, zb) = (Vec2::new(a.x as f32, a.y as f32), Vec2::new(b.x as f32, b.y as f32), a.z as f32, b.z as f32);
            let (from, to) = ((p.min(q) - reach - self.low) / self.cell, (p.max(q) + reach - self.low) / self.cell);
            let long = (q - p).length_squared();
            for y in (from.y.max(0.0) as usize)..=(to.y.max(0.0) as usize).min(self.high - 1) { for x in (from.x.max(0.0) as usize)..=(to.x.max(0.0) as usize).min(self.wide - 1) {
                let dot = self.low + Vec2::new(x as f32, y as f32) * self.cell;
                let t = if long > 0.0 { ((dot - p).dot(q - p) / long).clamp(0.0, 1.0) } else { 0.0 };
                let d = dot.distance(p + (q - p) * t);
                if d < reach { let had = near.entry(y * self.wide + x).or_insert((d, za + (zb - za) * t)); if d < had.0 { *had = (d, za + (zb - za) * t) } }
            } }
        }
        // A dot past its edge too: the land between two dots is as high as both.
        let (edge, mut laid) = (half + self.cell * 1.5, Vec::new());
        for (i, (d, z)) in near {
            let Some(base) = top.at(self.low + Vec2::new((i % self.wide) as f32, (i / self.wide) as f32) * self.cell) else { continue };
            let k = eased((reach - d) / (reach - half));
            let to = (z - road::UNDER - base) / self.much(base).max(0.1);
            // Under a road that is there already the land never comes up through it.
            if !self.laid[i] { self.up[i] += (to - self.up[i]) * k } else if d < half { self.up[i] = self.up[i].min(to) }
            if d < edge { laid.push(i) }
            if d < half + 0.3 { self.bare[i] = 1.0; self.path[i] = 0.0; self.grass[i] = 0.0; self.wet[i] = 0.0 }
        }
        for i in laid { self.laid[i] = true }
        self.roads.push(track);
    }
    fn count(&mut self) {
        let n = self.wide;
        self.done = vec![0; n * self.high];
        for y in 0..self.high { let mut row = 0; for x in 0..n {
            let i = y * n + x;
            row += u32::from(self.up[i] != 0.0 || self.path[i] > 0.0 || self.grass[i] > 0.0 || self.wet[i] > 0.0);
            self.done[i] = row + if y > 0 { self.done[i - n] } else { 0 };
        } }
    }
    /// Whether anything was done in a box, or right beside it.
    fn any(&self, low: Vec2, high: Vec2) -> bool {
        let (a, b) = ((low - self.low) / self.cell - 1.0, (high - self.low) / self.cell + 2.0);
        if self.done.is_empty() || b.x < 0.0 || b.y < 0.0 || a.x >= self.wide as f32 || a.y >= self.high as f32 { return false }
        let (x0, y0, x1, y1) = (a.x.max(0.0) as usize, a.y.max(0.0) as usize, (b.x as usize).min(self.wide - 1), (b.y as usize).min(self.high - 1));
        let to = |x: usize, y: usize| if x == 0 || y == 0 { 0 } else { self.done[(y - 1) * self.wide + x - 1] };
        to(x1 + 1, y1 + 1) + to(x0, y0) > to(x0, y1 + 1) + to(x1 + 1, y0)
    }
    /// Between the four dots round a place; nothing outside.
    fn at(&self, of: &[f32], p: Vec2) -> f32 {
        let q = (p - self.low) / self.cell;
        if q.x < 0.0 || q.y < 0.0 || q.x >= (self.wide - 1) as f32 || q.y >= (self.high - 1) as f32 { return 0.0 }
        let (x, y) = (q.x as usize, q.y as usize);
        let (u, v, i) = (q.x - x as f32, q.y - y as f32, y * self.wide + x);
        (of[i] * (1.0 - u) + of[i + 1] * u) * (1.0 - v) + (of[i + self.wide] * (1.0 - u) + of[i + self.wide + 1] * u) * v
    }
    /// How much higher the ground is at a place than it was made.
    pub fn up(&self, x: f64, y: f64) -> f64 { f64::from(self.at(&self.up, Vec2::new(x as f32, y as f32))) }
    /// How much of a path there is, and of grass that was sown, from 0 to 1.
    pub fn path(&self, p: Vec3) -> f32 { self.at(&self.path, p.truncate()) }
    pub fn grass(&self, p: Vec3) -> f32 { self.at(&self.grass, p.truncate()) }
    /// How much of a road lies there, from 0 to 1.
    pub fn bare(&self, p: Vec3) -> f32 { self.at(&self.bare, p.truncate()) }
    /// The water over a place, when it is under any.
    pub fn water(&self, p: Vec3) -> Option<f32> {
        let p2 = p.truncate();
        if self.at(&self.wet, p2) <= 0.0 { return None }
        let level = self.level_at(p2)?;
        (p.z < level).then_some(level)
    }
    fn level_at(&self, p: Vec2) -> Option<f32> {
        let q = ((p - self.low) / self.cell).round();
        if q.x < 0.0 || q.y < 0.0 || q.x >= self.wide as f32 || q.y >= self.high as f32 { return None }
        Some(self.level[q.y as usize * self.wide + q.x as usize]).filter(|l| l.is_finite())
    }
    /// How much of what was done reaches so far down: all of it on top, none where the thing ends.
    fn much(&self, z: f32) -> f32 { (1.0 + z.min(0.0) / self.deep).clamp(0.0, 1.0) }

    /// Triangles of the thing as they are now: cut small where something was done, and bent.
    pub fn shaped(&self, t: &Tri) -> Tri {
        let mut t = self.cut(t);
        let (dx, dy) = (Vec2::new(self.cell, 0.0), Vec2::new(0.0, self.cell));
        for (p, n) in t.at.iter_mut().zip(&mut t.out) {
            let p2 = p.truncate();
            if !self.any(p2, p2) { continue }
            let (up, much) = (self.at(&self.up, p2), self.much(p.z));
            let rises = Vec2::new(self.at(&self.up, p2 + dx) - self.at(&self.up, p2 - dx), self.at(&self.up, p2 + dy) - self.at(&self.up, p2 - dy)) / (self.cell * 2.0) * much;
            // What is bent by so much faces as far the other way.
            let z = n.z / (1.0 + if p.z < 0.0 { up / self.deep } else { 0.0 }).max(0.05);
            *n = Vec3::new(n.x - rises.x * z, n.y - rises.y * z, z).normalize_or(Vec3::Z);
            p.z += up * much;
        }
        t
    }
    /// An edge is cut or not by its own two ends alone, so two triangles that share it stay together.
    fn cut(&self, t: &Tri) -> Tri {
        let mut t = t.clone();
        let fine = (self.cell * 1.8).max(0.1);
        let long = |a: Vec3, b: Vec3| {
            let most = fine * (1.0 + 4.0 * (1.0 - self.much(a.z.max(b.z))));
            a.distance_squared(b) > most * most && self.any(a.truncate().min(b.truncate()), a.truncate().max(b.truncate()))
        };
        for _ in 0..12 {
            if t.sides.len() > SIDES { break }
            let mut sides = Vec::with_capacity(t.sides.len() * 2);
            let mut mid: std::collections::HashMap<(u32, u32), u32> = std::collections::HashMap::new();
            let mut more = false;
            for side in std::mem::take(&mut t.sides) {
                let [a, b, c] = side;
                let mut half = |i: u32, j: u32| {
                    let (p, q) = (t.at[i as usize], t.at[j as usize]);
                    long(p, q).then(|| *mid.entry((i.min(j), i.max(j))).or_insert_with(|| { t.at.push((p + q) * 0.5); let n = (t.out[i as usize] + t.out[j as usize]).normalize_or(Vec3::Z); t.out.push(n); t.at.len() as u32 - 1 }))
                };
                let halves = [half(a, b), half(b, c), half(c, a)];
                more |= halves.iter().any(Option::is_some);
                match halves {
                    [None, None, None] => sides.push(side),
                    [Some(x), Some(y), Some(z)] => sides.extend([[a, x, z], [x, b, y], [z, y, c], [x, y, z]]),
                    [Some(x), None, None] => sides.extend([[a, x, c], [x, b, c]]),
                    [None, Some(y), None] => sides.extend([[a, b, y], [a, y, c]]),
                    [None, None, Some(z)] => sides.extend([[a, b, z], [z, b, c]]),
                    [Some(x), Some(y), None] => sides.extend([[a, x, c], [x, y, c], [x, b, y]]),
                    [None, Some(y), Some(z)] => sides.extend([[a, b, z], [b, y, z], [z, y, c]]),
                    [Some(x), None, Some(z)] => sides.extend([[a, x, z], [x, b, z], [b, c, z]]),
                }
            }
            t.sides = sides;
            if !more { break }
        }
        t
    }
    /// The paths on a surface that was shaped, a hair over it, and how much there is of them at each corner.
    pub fn paths(&self, t: &Tri) -> (Tri, Vec<f32>) {
        let mut out = self.part(t, |p| self.path(p) > 0.004);
        let much = out.at.iter().map(|p| self.path(*p)).collect();
        for p in &mut out.at { p.z += OVER }
        (out, much)
    }
    /// The water over a surface that was shaped.
    pub fn waters(&self, t: &Tri) -> Tri {
        let mut out = self.part(t, |p| self.water(p).is_some());
        for p in &mut out.at { if let Some(level) = self.level_at(p.truncate()) { p.z = level } }
        for n in &mut out.out { *n = Vec3::Z }
        out
    }
    /// The triangles that look up and have a corner for which `of` is so.
    fn part(&self, t: &Tri, of: impl Fn(Vec3) -> bool) -> Tri {
        let mut out = Tri::default();
        let so: Vec<bool> = t.at.iter().map(|p| of(*p)).collect();
        let mut now = vec![u32::MAX; t.at.len()];
        for s in &t.sides {
            if !s.iter().any(|i| so[*i as usize]) { continue }
            let [a, b, c] = s.map(|i| t.at[i as usize]);
            if (b - a).cross(c - a).normalize_or_zero().z < 0.25 { continue }
            out.sides.push(s.map(|i| { let n = &mut now[i as usize]; if *n == u32::MAX { *n = out.at.len() as u32; out.at.push(t.at[i as usize]); out.out.push(t.out[i as usize]) } *n }));
        }
        out
    }
    /// What is solid of an object of the thing, as it is now.
    pub fn solid(&self, o: &Object, size: f64) -> Option<rapier3d_f64::prelude::SharedShape> {
        use rapier3d_f64::prelude::{SharedShape, TriMeshFlags, Vector};
        let t = self.shaped(&if o.kind == Shape::Mesh { shape(&Object { smooth: true, ..o.clone() }) } else { shape(o) });
        let at = t.at.iter().map(|p| Vector::new(f64::from(p.x), f64::from(p.y), f64::from(p.z)) * size).collect();
        SharedShape::trimesh_with_flags(at, t.sides, TriMeshFlags::MERGE_DUPLICATE_VERTICES | TriMeshFlags::DELETE_DEGENERATE_TRIANGLES).ok()
    }
}
fn small(p: [f64; 2]) -> Vec2 { Vec2::new(p[0] as f32, p[1] as f32) }
/// How high the top of some triangles is over a place.
fn height(t: &Tri, p: Vec2) -> Option<f32> {
    t.sides.iter().filter_map(|s| over(t, s, p)).max_by(f32::total_cmp)
}
/// How high one triangle that looks up is over a place, when it is over it.
fn over(t: &Tri, s: &[u32; 3], p: Vec2) -> Option<f32> {
    let [a, b, c] = s.map(|i| t.at[i as usize]);
    let (u, v, w) = ((b - a).truncate(), (c - a).truncate(), p - a.truncate());
    let d = u.perp_dot(v);
    if d <= 1e-9 { return None }
    let (x, y) = (w.perp_dot(v) / d, u.perp_dot(w) / d);
    (x >= -1e-5 && y >= -1e-5 && x + y <= 1.0 + 1e-5).then_some(a.z + (b.z - a.z) * x + (c.z - a.z) * y)
}

/// How high a surface is, asked at many places: its triangles by where they lie.
struct Heights<'a> { of: &'a Tri, low: Vec2, cell: f32, wide: usize, high: usize, here: Vec<Vec<u32>> }
impl Heights<'_> {
    fn of(t: &Tri) -> Heights<'_> {
        let (low, high) = t.at.iter().fold((Vec2::INFINITY, Vec2::NEG_INFINITY), |(a, b), p| (a.min(p.truncate()), b.max(p.truncate())));
        let size = (high - low).max(Vec2::splat(0.01));
        let cell = (size.x * size.y / (t.sides.len().clamp(1, 60_000) as f32)).sqrt().max(0.05).max(size.max_element() / 1000.0);
        let (wide, tall) = ((size.x / cell) as usize + 1, (size.y / cell) as usize + 1);
        let mut here = vec![Vec::new(); wide * tall];
        for (n, s) in t.sides.iter().enumerate() {
            let c = s.map(|i| t.at[i as usize].truncate());
            let (a, b) = ((c[0].min(c[1]).min(c[2]) - low) / cell, (c[0].max(c[1]).max(c[2]) - low) / cell);
            for y in a.y as usize..=(b.y as usize).min(tall - 1) { for x in a.x as usize..=(b.x as usize).min(wide - 1) { here[y * wide + x].push(n as u32) } }
        }
        Heights { of: t, low, cell, wide, high: tall, here }
    }
    fn at(&self, p: Vec2) -> Option<f32> {
        let q = (p - self.low) / self.cell;
        if q.x < 0.0 || q.y < 0.0 || q.x >= self.wide as f32 || q.y >= self.high as f32 { return None }
        self.here[q.y as usize * self.wide + q.x as usize].iter().filter_map(|n| over(self.of, &self.of.sides[*n as usize], p)).max_by(f32::total_cmp)
    }
}
