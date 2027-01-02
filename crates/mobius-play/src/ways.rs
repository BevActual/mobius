//! How people move: many short films of somebody walking, running, turning, starting and stopping (ways/README.md), and
//! which moment of them comes nearest to what one is doing and is about to do. That is asked several times a second, and
//! the film goes on from there (motion matching: Clavet 2016; Holden and others 2020 for what is compared).
use bevy::asset::io::Reader;
use bevy::asset::{AssetLoader, LoadContext};
use bevy::prelude::*;

pub const BONES: usize = 22;
pub const FPS: f32 = 30.0;
/// What is compared: where one is to be and which way one faces in a third of a second, two and three, where each foot is
/// and how it moves, and how the hips do.
pub const FEATURES: usize = 27;
const AHEAD: [usize; 3] = [10, 20, 30];
const WEIGHTS: [f32; 5] = [1.5, 1.2, 1.0, 1.0, 1.0];
/// What each of them is, by its place.
const fn group(f: usize) -> usize { match f { 0..6 => 0, 6..12 => 1, 12..18 => 2, 18..24 => 3, _ => 4 } }
/// How much better another moment has to be than going on.
const HOLDS: f32 = 0.8;

/// A moment of a film. Lengths are in leg lengths, and all is as the ground under one faces: x to the left, z ahead.
#[derive(Clone, Copy, Debug)]
pub struct Moment { /** Across and ahead, in leg lengths a second, and turning to the left. */ pub ground: Vec3, pub hips: Vec3, pub down: [bool; 2], pub turns: [Quat; BONES] }
impl Moment {
    /// The same by the other hand.
    fn mirrored(mut self) -> Self {
        self.ground = Vec3::new(-self.ground.x, self.ground.y, -self.ground.z);
        self.hips.x = -self.hips.x;
        self.down.swap(0, 1);
        let was = self.turns;
        for (b, t) in self.turns.iter_mut().enumerate() { let q = was[other(b)]; *t = Quat::from_xyzw(q.x, -q.y, -q.z, q.w) }
        self
    }
}
/// The bone on the other side.
const fn other(b: usize) -> usize { match b { 6..10 => b + 4, 10..14 => b - 4, 14..18 => b + 4, 18..22 => b - 4, _ => b } }
pub const FEET: [usize; 2] = [16, 20];

#[derive(Asset, TypePath)]
pub struct Way { moments: Vec<Moment>, parts: Vec<[usize; 2]>, rounds: Vec<bool>, /** Where each bone is at rest. */ pub rest: Vec<Vec3>, pub up: Vec<Option<usize>>,
    /** For each moment and the same mirrored, scaled to be compared. */ known: Vec<[f32; FEATURES]>, /** Which may be jumped to. */ open: Vec<u32>, scale: [f32; FEATURES], middle: [f32; FEATURES] }

/// Where in a film one is.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct At { pub part: usize, pub frame: f32, pub mirrored: bool }

/// Each number is how far it is from the one a moment before, all of one kind after each other; the low bytes come first.
fn numbers(bytes: &[u8], wide: usize) -> Vec<f32> {
    let (low, high) = bytes.split_at(bytes.len() / 2);
    let long = low.len() / wide;
    let mut all = vec![0.0; long * wide];
    for w in 0..wide {
        let mut now = 0i16;
        for m in 0..long { now = now.wrapping_add(i16::from_le_bytes([low[w * long + m], high[w * long + m]])); all[m * wide + w] = f32::from(now) }
    }
    all
}

#[derive(serde::Deserialize)]
struct Head { up: Vec<i32>, rest: Vec<[f32; 3]>, parts: Vec<[usize; 3]> }

impl Way {
    pub fn read(bytes: &[u8]) -> Option<Way> {
        let n = u32::from_le_bytes(bytes.get(..4)?.try_into().ok()?) as usize;
        let head: Head = serde_json::from_slice(bytes.get(4..4 + n)?).ok()?;
        if head.up.len() != BONES || head.rest.len() != BONES { return None }
        let numbers = numbers(&bytes[4 + n..], 7 + 3 * BONES);
        let moments: Vec<Moment> = numbers.chunks_exact(7 + 3 * BONES).map(|r| Moment {
            ground: Vec3::new(r[0], r[1], r[2]) / 2048.0, hips: Vec3::new(r[3], r[4], r[5]) / 16384.0, down: [r[6] as u8 & 1 > 0, r[6] as u8 & 2 > 0],
            turns: std::array::from_fn(|b| { let v = Vec3::from_slice(&r[7 + 3 * b..]) / 8191.0; Quat::from_xyzw(v.x, v.y, v.z, (1.0 - v.length_squared()).max(0.0).sqrt()).normalize() }),
        }).collect();
        if head.parts.iter().any(|[at, long, _]| *long < 2 || at + long > moments.len()) || head.parts.is_empty() { return None }
        let mut way = Way { moments, parts: head.parts.iter().map(|[a, n, _]| [*a, *n]).collect(), rounds: head.parts.iter().map(|p| p[2] > 0).collect(), rest: head.rest.into_iter().map(Vec3::from).collect(), up: head.up.iter().map(|u| usize::try_from(*u).ok()).collect(), known: Vec::new(), open: Vec::new(), scale: [1.0; FEATURES], middle: [0.0; FEATURES] };
        way.know();
        Some(way)
    }

    /// Works out what there is to compare.
    fn know(&mut self) {
        let mut known = vec![[0.0f32; FEATURES]; self.moments.len() * 2];
        for (p, [at, long]) in self.parts.iter().copied().enumerate() {
            let feet: Vec<[Vec3; 2]> = (0..long).map(|f| { let m = &self.moments[at + f]; let j = self.joints(m); FEET.map(|b| j[b]) }).collect();
            for f in 0..long {
                let next = |by: usize| if self.rounds[p] { (f + by) % long } else { (f + by).min(long - 1) };
                let k = &mut known[at + f];
                // The ground goes on under it as the film has it.
                let (mut to, mut turned) = (Vec2::ZERO, 0.0f32);
                for s in 1..=AHEAD[2] {
                    let g = self.moments[at + next(s)].ground;
                    to += Vec2::from_angle(-turned).rotate(Vec2::new(g.x, g.y)) / FPS;
                    turned += g.z / FPS;
                    if let Some(n) = AHEAD.iter().position(|a| *a == s) { (k[n * 2], k[n * 2 + 1], k[6 + n * 2], k[7 + n * 2]) = (to.x, to.y, turned.sin(), turned.cos()) }
                }
                let (a, b) = (if f + 1 < long || self.rounds[p] { f } else { f - 1 }, if f + 1 < long || self.rounds[p] { next(1) } else { f });
                let g = Vec3::new(self.moments[at + f].ground.x, 0.0, self.moments[at + f].ground.y);
                for n in 0..2 {
                    k[12 + n * 3..15 + n * 3].copy_from_slice(&feet[f][n].to_array());
                    k[18 + n * 3..21 + n * 3].copy_from_slice(&((feet[b][n] - feet[a][n]) * FPS + g).to_array());
                }
                k[24..27].copy_from_slice(&((self.moments[at + b].hips - self.moments[at + a].hips) * FPS + g).to_array());
                // A moment too near a film's end leads nowhere.
                if self.rounds[p] || f + 14 < long { self.open.push((at + f) as u32) }
            }
        }
        let half = self.moments.len();
        for i in 0..half { known[half + i] = mirrored(&known[i]) }
        // By how the films differ: the fast runs made besides would make a step back look like standing.
        let filmed: Vec<usize> = self.open.iter().map(|i| *i as usize).filter(|i| !self.rounds[self.parts.partition_point(|[from, _]| from <= i) - 1]).collect();
        let much = filmed.len().max(1) as f32 * 2.0;
        let every = || filmed.iter().flat_map(|i| [*i, *i + half]);
        for i in every() { for (m, v) in self.middle.iter_mut().zip(known[i]) { *m += v / much } }
        let mut wide = [0.0f32; 5];
        for i in every() { for (f, v) in known[i].iter().enumerate() { wide[group(f)] += (v - self.middle[f]).powi(2) / much } }
        for f in 0..FEATURES { let g = group(f); let of = (0..FEATURES).filter(|o| group(*o) == g).count() as f32; self.scale[f] = WEIGHTS[g] / (wide[g] / of).sqrt().max(1e-4) }
        for k in &mut known { for (f, v) in k.iter_mut().enumerate() { *v = (*v - self.middle[f]) * self.scale[f] } }
        self.known = known;
    }

    /// Where each bone is at a moment, over the ground it stands on.
    pub fn joints(&self, m: &Moment) -> [Vec3; BONES] {
        let mut j = [m.hips; BONES];
        for b in 1..BONES { if let Some(up) = self.up[b] { j[b] = j[up] + m.turns[up] * (self.rest[b] - self.rest[up]) } }
        j
    }

    /// The moment one is at, between two frames.
    pub fn at(&self, at: At) -> Moment {
        let [from, long] = self.parts[at.part];
        let f = at.frame.max(0.0);
        let (i, u) = (f as usize, f.fract());
        let of = |i: usize| self.moments[from + if self.rounds[at.part] { i % long } else { i.min(long - 1) }];
        let (a, b) = (of(i), of(i + 1));
        let m = Moment { ground: a.ground.lerp(b.ground, u), hips: a.hips.lerp(b.hips, u), down: a.down, turns: std::array::from_fn(|n| a.turns[n].lerp(b.turns[n], u)) };
        if at.mirrored { m.mirrored() } else { m }
    }
    /// A while later, or none where the film ends.
    pub fn on(&self, mut at: At, seconds: f32) -> Option<At> {
        let long = self.parts[at.part][1] as f32;
        at.frame += seconds * FPS;
        if self.rounds[at.part] { at.frame %= long; return Some(at) }
        (at.frame < long - 2.0).then_some(at)
    }
    fn index(&self, at: At) -> usize { let [from, long] = self.parts[at.part]; from + (at.frame as usize).min(long - 1) + if at.mirrored { self.moments.len() } else { 0 } }
    /// How one is held at a moment, as it is compared: the last 15 of a question that goes on from it.
    pub fn held(&self, at: At) -> [f32; FEATURES] { self.known[self.index(at)] }
    /// A question: where one is going (in leg lengths) and will face, from how one is held now.
    pub fn asks(&self, ahead: [(Vec2, f32); 3], held: [f32; FEATURES]) -> [f32; FEATURES] {
        let mut q = held;
        for (n, (to, face)) in ahead.into_iter().enumerate() { for (f, v) in [(n * 2, to.x), (n * 2 + 1, to.y), (6 + n * 2, face.sin()), (7 + n * 2, face.cos())] { q[f] = (v - self.middle[f]) * self.scale[f] } }
        q
    }
    /// The moment that comes nearest, if it is enough better than going on from `now`.
    pub fn nearest(&self, q: &[f32; FEATURES], now: Option<At>) -> Option<At> {
        let now = now.map(|at| self.index(at));
        let mut best = now.map_or(f32::INFINITY, |i| (far(q, &self.known[i], f32::INFINITY) - HOLDS).max(0.0));
        let mut found = None;
        for half in [0, self.moments.len()] {
            for i in &self.open {
                let i = *i as usize + half;
                let d = far(q, &self.known[i], best);
                if d < best { best = d; found = Some(i) }
            }
        }
        // A few frames on or back is the same moment.
        let i = found.filter(|i| now.is_none_or(|n| n.abs_diff(*i) > 5))?;
        let (mirrored, f) = (i >= self.moments.len(), i % self.moments.len());
        let part = self.parts.partition_point(|[from, _]| *from <= f) - 1;
        Some(At { part, frame: (f - self.parts[part][0]) as f32, mirrored })
    }
}

fn mirrored(k: &[f32; FEATURES]) -> [f32; FEATURES] {
    let mut m = *k;
    for f in [0, 2, 4, 6, 8, 10] { m[f] = -k[f] }
    for (a, b) in [(12, 15), (18, 21)] { for c in 0..3 { let s = if c == 0 { -1.0 } else { 1.0 }; (m[a + c], m[b + c]) = (k[b + c] * s, k[a + c] * s) } }
    m[24] = -k[24];
    m
}
/// How unlike two are; given up once it is over the best there is.
fn far(a: &[f32; FEATURES], b: &[f32; FEATURES], most: f32) -> f32 {
    let of = |r: std::ops::Range<usize>| a[r.clone()].iter().zip(&b[r]).map(|(a, b)| (a - b) * (a - b)).sum::<f32>();
    let d = of(0..12);
    if d >= most { return d }
    d + of(12..FEATURES)
}

#[derive(Default, TypePath)]
struct Ways;
impl AssetLoader for Ways {
    type Asset = Way;
    type Settings = ();
    type Error = std::io::Error;
    async fn load(&self, reader: &mut dyn Reader, _: &(), _: &mut LoadContext<'_>) -> Result<Way, std::io::Error> {
        let mut bytes = Vec::new();
        reader.read_to_end(&mut bytes).await?;
        Way::read(&bytes).ok_or_else(|| std::io::Error::other("it is not a way to move"))
    }
    fn extensions(&self) -> &[&str] { &["way"] }
}
pub fn plugin(app: &mut App) { app.init_asset::<Way>().init_asset_loader::<Ways>(); }

#[cfg(test)]
mod tests {
    use super::*;
    fn relaxed() -> Way { Way::read(include_bytes!("../ways/relaxed.way")).expect("a way") }
    /// Somebody who goes this fast (in leg lengths a second) and turns so, for some seconds: how the ground went by at last.
    fn goes(way: &Way, speed: Vec2, turns: f32) -> (Vec3, usize) {
        let ahead = [1.0f32, 2.0, 3.0].map(|n| { let t = n / 3.0; let (mut at, mut a) = (Vec2::ZERO, 0.0f32); for _ in 0..10 { at += Vec2::from_angle(-a).rotate(speed) * t / 10.0; a += turns * t / 10.0 } (at, a) });
        let mut at = way.nearest(&way.asks(ahead, [0.0; FEATURES]), None).expect("one");
        let (mut ground, mut jumps) = (Vec3::ZERO, 0);
        for n in 0..90 {
            let on = way.on(at, 1.0 / FPS);
            if n % 4 == 0 || on.is_none() { if let Some(to) = way.nearest(&way.asks(ahead, way.held(at)), on) { at = to; jumps += 1 } else { at = on.unwrap_or(at) } } else if let Some(on) = on { at = on }
            if n >= 30 { ground += way.at(at).ground / 60.0 }
        }
        (ground, jumps)
    }
    #[test]
    fn it_finds_films_that_go_the_way_one_goes() {
        let way = relaxed();
        for (speed, turns) in [(Vec2::ZERO, 0.0), (Vec2::new(0.0, 1.0), 0.0), (Vec2::new(0.0, 1.8), 0.0), (Vec2::new(0.0, 4.5), 0.0), (Vec2::new(0.0, 7.0), 0.0), (Vec2::new(0.0, 1.0), 1.2), (Vec2::new(0.0, 1.0), -1.2), (Vec2::new(0.0, -0.8), 0.0), (Vec2::new(0.9, 0.0), 0.0), (Vec2::new(-0.9, 0.0), 0.0)] {
            let (g, jumps) = goes(&way, speed, turns);
            println!("{speed:?} {turns}: {g:?} {jumps}");
            assert!((Vec2::new(g.x, g.y) - speed).length() < 0.25 + speed.length() * 0.2 && (g.z - turns).abs() < 0.5, "{speed:?} {turns}: {g:?}");
            assert!(jumps < 20, "{speed:?} {turns}: {jumps} jumps");
        }
    }
    #[test]
    fn every_way_goes_where_one_goes() {
        for w in play_world::ways::built_in() {
            let bytes = std::fs::read(format!("{}/ways/{}.way", env!("CARGO_MANIFEST_DIR"), w.id)).expect("a file");
            let way = Way::read(&bytes).expect("a way");
            for (speed, turns) in [(Vec2::ZERO, 0.0), (Vec2::new(0.0, 1.0), 0.0), (Vec2::new(0.0, 1.0), 1.0), (Vec2::new(0.0, 4.5), 0.0), (Vec2::new(0.0, 7.0), 0.0)] {
                let (g, _) = goes(&way, speed, turns);
                assert!((Vec2::new(g.x, g.y) - speed).length() < 0.4 + speed.length() * 0.25, "{} {speed:?} {turns}: {g:?}", w.id);
            }
        }
    }
    #[test]
    fn mirrored_twice_is_as_it_was() {
        let way = relaxed();
        let m = way.at(At { part: 0, frame: 10.0, mirrored: false });
        let twice = m.mirrored().mirrored();
        assert!(m.turns.iter().zip(twice.turns).all(|(a, b)| a.angle_between(b) < 1e-3) && m.hips.distance(twice.hips) < 1e-6);
        let (a, b) = (way.joints(&m), way.joints(&m.mirrored()));
        for n in 0..BONES { assert!((a[n] * Vec3::new(-1.0, 1.0, 1.0)).distance(b[other(n)]) < 0.02, "{n}") }
    }
}
