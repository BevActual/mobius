//! Things made by rule (makers.json): a barrel is its height, its belly and how worn it is, and another number is another
//! barrel. A kind says only that, as `"look": {"made": {"what": "barrel", "set": {"high": 0.9}}}`, and its shapes are worked out
//! here, the same on every computer. Nothing here knows of games: what comes out are 3D's own objects.
use crate::files::{Material, Mesh, Object, Shape, V3};
use glam::DVec3 as V;
use serde::Deserialize;
use std::collections::BTreeMap;
use std::f64::consts::{PI, TAU};
use std::sync::LazyLock;

/// What a kind says of how it is made.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Recipe {
    pub what: String,
    /// Another number is another one of them.
    #[serde(default = "one")]
    pub another: u32,
    /// What is set of it, by name; the rest is as usual.
    #[serde(default)]
    pub set: BTreeMap<String, f64>,
    /// What its parts are made of, by name; the rest is as usual.
    #[serde(default)]
    pub of: BTreeMap<String, Material>,
}
fn one() -> u32 { 1 }
#[derive(Clone, Debug, Deserialize)]
pub struct Part { pub id: String, pub name: String, pub is: Material }
#[derive(Clone, Debug, Deserialize)]
pub struct Set { pub id: String, pub from: f64, pub to: f64, pub is: f64 }
#[derive(Clone, Debug, Deserialize)]
pub struct Maker { pub id: String, pub name: String, pub parts: Vec<Part>, pub set: Vec<Set>, /** Which of these its height, its length (along x) and its width are: it is pulled at there. */ #[serde(default)] pub high: Option<String>, #[serde(default)] pub long: Option<String>, #[serde(default)] pub wide: Option<String> }
static LIST: LazyLock<Vec<Maker>> = LazyLock::new(|| serde_json::from_str(include_str!("../makers.json")).unwrap_or_default());
pub fn makers() -> &'static [Maker] { &LIST }

/// What was made: how it looks, and what it is solid as, which is simpler.
#[derive(Clone, Debug, Default)]
pub struct Made { pub looks: Vec<Object>, pub solid: Vec<Object> }

thread_local! { static HAD: std::cell::RefCell<BTreeMap<String, Made>> = const { std::cell::RefCell::new(BTreeMap::new()) } }
/// Makes it, or says what is wrong with what is asked. What was made a moment ago is not made again: a game is read at every change.
pub fn make(r: &Recipe) -> Result<Made, String> {
    let key = format!("{r:?}");
    if let Some(had) = HAD.with_borrow(|h| h.get(&key).cloned()) { return Ok(had) }
    let made = anew(r)?;
    HAD.with_borrow_mut(|h| { if h.len() > 80 { h.clear() } h.insert(key, made.clone()); });
    Ok(made)
}
fn anew(r: &Recipe) -> Result<Made, String> {
    let list = |all: &mut dyn Iterator<Item = &str>| all.collect::<Vec<_>>().join(", ");
    let m = LIST.iter().find(|m| m.id == r.what).ok_or_else(|| format!("nothing is made as “{}”. There are: {}.", r.what, list(&mut LIST.iter().map(|m| &*m.id))))?;
    let name = m.name.to_lowercase();
    if let Some(no) = r.set.keys().find(|k| !m.set.iter().any(|s| s.id == **k)) { return Err(format!("a {name} has no “{no}” to set. It has: {}.", list(&mut m.set.iter().map(|s| &*s.id)))) }
    if let Some(no) = r.of.keys().find(|k| !m.parts.iter().any(|p| p.id == **k)) { return Err(format!("a {name} has no part “{no}”. It has: {}.", list(&mut m.parts.iter().map(|p| &*p.id)))) }
    for s in &m.set { if let Some(v) = r.set.get(&s.id) && !(s.from..=s.to).contains(v) { return Err(format!("“{}” of a {name} is from {} to {}.", s.id, s.from, s.to)) } }
    let mut w = Work { r, m, made: Made::default(), seed: u64::from(r.another).wrapping_mul(1009) };
    match &*r.what {
        "barrel" => w.barrel(), "crate" => w.crate_(), "bucket" => w.bucket(), "vase" => w.vase(), "table" => w.table(), "chair" => w.chair(), "bench" => w.bench(), "stool" => w.stool(), "shelf" => w.shelf(),
        "rock" => w.rock(), "fence" => w.fence(), "sign" => w.sign(), "ladder" => w.ladder(), "bridge" => w.bridge(), "wall" => w.wall(), "steps" => w.steps(), _ => w.pillar(),
    }
    Ok(w.made)
}

// ---- Chance, the same everywhere --------------------------------------------------------------------------------------------
struct Chance(u64);
impl Chance {
    fn new(seed: u64) -> Self { Chance(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ 0x1234_5678_9ABC_DEF1) }
    /// From 0 to 1.
    fn next(&mut self) -> f64 { self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15); let z = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9); let z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB); ((z ^ (z >> 31)) >> 40) as f64 / 16_777_216.0 }
    /// From -1 to 1.
    fn way(&mut self) -> f64 { self.next() * 2.0 - 1.0 }
}
fn hash(x: i64, y: i64, z: i64, s: u64) -> f64 { let h = (x as u64).wrapping_mul(0x9E37_79B1_85EB_CA87) ^ (y as u64).wrapping_mul(0xC2B2_AE3D_27D4_EB4F) ^ (z as u64).wrapping_mul(0x1656_67B1_9E37_79F9) ^ s.wrapping_mul(0x27D4_EB2F_1656_67C5); let h = (h ^ (h >> 29)).wrapping_mul(0xBF58_476D_1CE4_E5B9); ((h ^ (h >> 32)) & 0xFF_FFFF) as f64 / 16_777_216.0 }
/// Soft hills and hollows in space, from -1 to 1.
fn noise(p: V, s: u64) -> f64 {
    let f = p.map(libm::floor);
    let t = (p - f).map(|t| t * t * t * (t * (t * 6.0 - 15.0) + 10.0));
    let (i, j, k) = (f.x as i64, f.y as i64, f.z as i64);
    let mut all = 0.0;
    for c in 0..8_i64 {
        let (a, b, d) = (c & 1, (c >> 1) & 1, c >> 2);
        let part = |on: i64, t: f64| if on == 1 { t } else { 1.0 - t };
        all += hash(i + a, j + b, k + d, s) * part(a, t.x) * part(b, t.y) * part(d, t.z);
    }
    all * 2.0 - 1.0
}
fn round(v: V) -> V3 { [v.x, v.y, v.z].map(|x| libm::round(x * 1e4) / 1e4) }
fn on_ring(a: f64) -> V { V::new(libm::cos(a), libm::sin(a), 0.0) }
/// Degrees about x, y and z, in that order, that bring the three axes onto these.
fn turn_of(x: V, y: V, z: V) -> V3 {
    let b = libm::asin((-x.z).clamp(-1.0, 1.0));
    let (a, c) = if x.z.abs() < 0.99999 { (libm::atan2(y.z, z.z), libm::atan2(x.y, x.x)) } else { (libm::atan2(-z.y, y.y), 0.0) };
    [a, b, c].map(|r| libm::round(r.to_degrees() * 1e4) / 1e4)
}
const X: V = V::X;
const Y: V = V::Y;
const Z: V = V::Z;

/// A board, beam or block: half its length, width and thickness, and which way the first two go.
struct Board<'a> { part: &'a str, at: V, half: V, along: V, side: V, worn: f64, /** How its points are bent: how far along, from -1 to 1, and the point. */ bend: Option<&'a dyn Fn(f64, V) -> V>, solid: bool }
impl Default for Board<'_> { fn default() -> Self { Board { part: "", at: V::ZERO, half: V::splat(0.1), along: X, side: Y, worn: 0.3, bend: None, solid: true } } }

struct Work<'a> { r: &'a Recipe, m: &'static Maker, made: Made, seed: u64 }
impl Work<'_> {
    fn get(&self, id: &str) -> f64 { self.r.set.get(id).copied().or_else(|| self.m.set.iter().find(|s| s.id == id).map(|s| s.is)).unwrap_or_default() }
    fn many(&self, id: &str) -> usize { libm::round(self.get(id)).max(0.0) as usize }
    fn of(&self, part: &str) -> Material { self.r.of.get(part).cloned().or_else(|| self.m.parts.iter().find(|p| p.id == part).map(|p| p.is.clone())).unwrap_or_default() }
    fn another(&mut self) -> u64 { self.seed += 1; self.seed }
    fn chance(&mut self) -> Chance { Chance::new(self.another()) }
    fn put(&mut self, part: &str, at: V, turn: V3, lies: V3, mesh: (Vec<V>, Vec<u32>)) {
        let name = self.m.parts.iter().find(|p| p.id == part).map_or_else(String::new, |p| p.name.clone());
        let positions = mesh.0.iter().flat_map(|p| round(*p)).collect();
        self.made.looks.push(Object { name, kind: Shape::Mesh, at: round(at), turn, material: self.of(part), smooth: true, mesh: Some(Mesh { positions, indices: mesh.1 }), lies, ..Object::default() });
    }
    /// What it is solid as: a box or a round post, by its middle and its halves.
    fn solid(&mut self, kind: Shape, at: V, half: V, turn: V3) { self.made.solid.push(Object { kind, at: round(at), turn, scale: round(half), ..Object::default() }) }

    /// Turns all of it by a quarter, so that its front is where every front is: towards -y.
    fn turn(&mut self, way: f64) { for o in self.made.looks.iter_mut().chain(&mut self.made.solid) { o.at = [-o.at[1] * way, o.at[0] * way, o.at[2]]; o.turn[2] += 90.0 * way } }
    /// Its edges are broken and uneven as worn, it is a little crooked, its grain goes along it, and no two have the same.
    fn board(&mut self, b: &Board) {
        let seed = self.another();
        let (mut any, along) = (Chance::new(seed), b.along.normalize_or(X));
        let side = (b.side - along * b.side.dot(along)).normalize_or(Y);
        let over = along.cross(side);
        let material = self.of(b.part);
        let (up, every) = material.made_of.as_deref().and_then(crate::surfaces::named).map_or((false, None), |s| (s.up, s.board.map(|w| w * material.covers() / s.across)));
        // Along x where the grain goes across the picture, and along z where it goes up.
        let turn = if up { turn_of(side, over, along) } else { turn_of(along, side, over) };
        let (long, wide, thick) = (b.half.x, b.half.y, b.half.z);
        let cut = wide.min(thick).min(0.06) * (0.1 + 0.25 * b.worn);
        let steps = if b.bend.is_some() || b.worn > 0.05 { ((long * 2.0 / (0.09_f64.max(long / 12.0))) as usize).clamp(1, 24) } else { 1 };
        // On the middle of a board of the picture, where it is a picture of boards.
        let (lies_long, lies_wide) = (any.next() * 5.0, if let Some(w) = every { (libm::floor(any.next() * 5.0) + 0.5) * w } else { any.next() * 2.0 });
        let (warp, twist) = (any.way() * 0.008 * b.worn * long * 2.0, any.way() * 0.025 * b.worn);
        let corners = [(1.0, -1.0), (1.0, 1.0), (-1.0, 1.0), (-1.0, -1.0)];
        let mut rows: Vec<Vec<V>> = Vec::new();
        for i in 0..steps + 3 {
            // The ends are broken too.
            let end = i == 0 || i == steps + 2;
            let in_ = 1.0 - (cut / long).min(0.4);
            let t = if i == 0 { -1.0 } else if end { 1.0 } else { -in_ + 2.0 * in_ * (i - 1) as f64 / steps as f64 };
            let less = if end { cut * 0.8 } else { 0.0 };
            let (w0, h0) = (wide - less, thick - less);
            let mut row = Vec::with_capacity(8);
            for (k, (w, h)) in corners.into_iter().enumerate() {
                let way = k as f64;
                let c = cut * (0.55 + 0.45 * (1.0 + noise(V::new(t * long * 9.0, way * 7.3, 0.5), seed)) + b.worn * (noise(V::new(t * long * 22.0, way * 3.1, 4.5), seed) - 0.25).max(0.0) * 3.0);
                let (a, d) = ((w * w0, h * (h0 - c)), (w * (w0 - c), h * h0));
                for (x, y) in if k % 2 == 0 { [d, a] } else { [a, d] } {
                    let tw = twist * t;
                    let p = V::new(t * long, x - y * tw, y + x * tw + warp * (1.0 - t * t));
                    row.push(b.bend.map_or(p, |f| f(t, p)));
                }
            }
            rows.push(row);
        }
        let way = |p: V| if up { V::new(p.y, p.z, p.x) } else { p };
        let mut at: Vec<V> = rows.iter().flatten().map(|p| way(*p)).collect();
        let mut sides = Vec::new();
        for i in 0..rows.len() as u32 - 1 { for k in 0..8 { let (a, c) = (i * 8 + k, i * 8 + (k + 1) % 8); sides.extend([a, c, a + 8, c, c + 8, a + 8]); } }
        // The ends are flat: their corners are their own.
        for (row, far) in [(&rows[0], false), (&rows[rows.len() - 1], true)] {
            let first = at.len() as u32;
            at.extend(row.iter().map(|p| way(*p)));
            for k in 1..7 { sides.extend(if far { [first, first + k, first + k + 1] } else { [first, first + k + 1, first + k] }) }
        }
        let lies = if up { [lies_wide, lies_wide, lies_long] } else { [lies_long, lies_wide, lies_wide] };
        self.put(b.part, b.at, turn, lies, (at, sides));
        if b.solid { self.solid(Shape::Cube, b.at, way(b.half), turn) }
    }
    /// What is turned on a wheel: a line of how far out and how high, from below. `out` changes how far out it is, by the angle.
    fn turned(&mut self, part: &str, line: &[(f64, f64)], round: usize, out: &dyn Fn(f64, f64) -> f64) {
        let (mut at, mut sides, mut rows) = (Vec::new(), Vec::new(), Vec::<(u32, bool)>::new());
        let way = |a: (f64, f64), b: (f64, f64)| libm::atan2(b.1 - a.1, b.0 - a.0);
        for (i, &(r, z)) in line.iter().enumerate() {
            let sharp = i > 0 && i + 1 < line.len() && { let d = way(line[i], line[i + 1]) - way(line[i - 1], line[i]); libm::atan2(libm::sin(d), libm::cos(d)).abs() > 0.9 };
            // Where it turns sharply, each side has corners of its own.
            for twice in 0..=usize::from(sharp) {
                rows.push((at.len() as u32, sharp && twice == 0));
                for k in 0..round { let a = k as f64 / round as f64 * TAU; at.push(on_ring(a) * (r * out(a, z)) + Z * z); }
            }
        }
        let n = round as u32;
        for pair in rows.windows(2) {
            if pair[0].1 { continue }
            for k in 0..n { let (a, b) = (pair[0].0, pair[1].0); let next = (k + 1) % n; sides.extend([a + k, a + next, b + k, a + next, b + next, b + k]); }
        }
        let lies = { let mut any = self.chance(); [any.next(), any.next(), any.next()] };
        self.put(part, V::ZERO, [0.0; 3], lies, (at, sides));
    }
    fn hoop(&mut self, part: &str, z: f64, high: f64, r: &dyn Fn(f64) -> f64) {
        let (low, up, out) = (z - high / 2.0, z + high / 2.0, 0.003 + r(z) * 0.011);
        self.turned(part, &[(r(low) - 0.004, low), (r(low) + out, low), (r(up) + out, up), (r(up) - 0.004, up)], 48, &|_, _| 1.0);
    }
    /// A round floor or lid of boards.
    fn round_boards(&mut self, part: &str, r: f64, z: f64, many: usize, worn: f64) {
        let w = r * 2.0 / many as f64;
        for i in 0..many {
            let y = (i as f64 - (many - 1) as f64 / 2.0) * w;
            // Its ends are cut round.
            let long = |y: f64| libm::sqrt((r * r - y * y).max(r * r * 0.02));
            let most = long((y.abs() - w / 2.0).max(0.0));
            let bend = |t: f64, p: V| V::new(t * long(y + p.y), p.y, p.z);
            self.board(&Board { part, at: V::new(0.0, y, z), half: V::new(most, w / 2.0 - 0.0006, 0.01), worn, bend: Some(&bend), solid: false, ..Board::default() });
        }
    }

    // ---- To keep things in ------------------------------------------------------------------------------------------------
    fn barrel(&mut self) {
        let (high, n, worn) = (self.get("high"), self.many("staves"), self.get("worn"));
        let r0 = high * self.get("wide") / 2.0;
        let (bulge, rings) = (r0 * self.get("belly"), self.many("hoops"));
        let big = r0 + bulge;
        // A stave is bowed, narrower to its ends, and round as the barrel is.
        let bend = |t: f64, p: V| { let r = r0 + bulge * (1.0 - t * t); let y = p.y * r / big; V::new(p.x, y, p.z - bulge * t * t - y * y / (2.0 * r)) };
        for i in 0..n {
            let a = i as f64 / n as f64 * TAU;
            self.board(&Board { part: "wood", at: on_ring(a) * big + Z * (high / 2.0), half: V::new(high / 2.0, PI * big / n as f64 * 1.004, (high * 0.016).max(0.006)), along: Z, side: on_ring(a - PI / 2.0), worn: worn * 0.7, bend: Some(&bend), solid: false });
        }
        let r = |z: f64| { let t = z / high * 2.0 - 1.0; r0 + bulge * (1.0 - t * t) + (high * 0.016).max(0.006) };
        for i in 0..rings {
            // Near the ends, and the others between them, with the belly free.
            let k = (i / 2) as f64 / (rings.div_ceil(2)) as f64;
            let t = (0.87 - 0.87 * k) * if i % 2 == 0 { -1.0 } else { 1.0 };
            let t = if rings % 2 == 1 && i == rings - 1 { 0.0 } else { t };
            self.hoop("hoops", high / 2.0 * (1.0 + t), high * 0.055, &r);
        }
        for z in [high * 0.945, high * 0.055] { self.round_boards("wood", r0 * 0.985, z, 5, worn) }
        self.solid(Shape::Cylinder, Z * (high / 2.0), V::new(r0 + bulge * 0.8, r0 + bulge * 0.8, high / 2.0), [0.0; 3]);
    }
    fn crate_(&mut self) {
        let (size, worn, braces) = (V::new(self.get("long"), self.get("wide"), self.get("high")) / 2.0, self.get("worn"), self.many("braces"));
        let small = size.min_element() * 2.0;
        let (t, fw) = ((small * 0.018).clamp(0.006, 0.02), small * 0.065);
        for (out, up, right) in [(X, Z, Y), (-X, Z, Y), (Y, Z, X), (-Y, Z, X), (Z, Y, X), (-Z, Y, X)] {
            let (h, u, l) = (out.abs().dot(size), up.dot(size), right.dot(size));
            let middle = Z * size.z + out * (h - t);
            let many = (libm::round(u * 2.0 / (small * 0.2)) as usize).clamp(2, 14);
            for i in 0..many { let w = u / many as f64; self.board(&Board { part: "boards", at: middle + up * ((i as f64 * 2.0 + 1.0) * w - u), half: V::new(l - 0.002, w - 0.002, t), along: right, side: up, worn, solid: false, ..Board::default() }) }
            // What lies on the ground has no frame.
            if out.z < 0.0 { continue }
            let on = middle + out * (t * 1.9);
            for e in [-1.0, 1.0] {
                self.board(&Board { part: "frame", at: on + up * (e * (u - fw)), half: V::new(l + t, fw, t), along: right, side: up, worn, solid: false, ..Board::default() });
                self.board(&Board { part: "frame", at: on + right * (e * (l - fw)), half: V::new(u - fw * 2.0, fw, t), along: up, side: right, worn, solid: false, ..Board::default() });
            }
            let (a, b) = (u - fw * 2.0, l - fw * 2.0);
            for e in [1.0, -1.0].into_iter().take(braces) {
                let along = up * a + right * (b * e);
                self.board(&Board { part: "frame", at: on - out * (t * 0.1 * (2.0 - e)), half: V::new(along.length() - fw * 0.7, fw * 0.9, t * 0.9), along, side: up.cross(right).cross(along), worn, solid: false, ..Board::default() });
            }
        }
        self.solid(Shape::Cube, Z * size.z, size + V::new(t, t, 0.0) * 0.8, [0.0; 3]);
    }
    fn bucket(&mut self) {
        let (high, opens, n, worn) = (self.get("high"), self.get("opens"), self.many("staves"), self.get("worn"));
        let r = |z: f64| high * 0.42 * (1.0 + opens * (z / high - 0.5));
        let (middle, th) = (r(high / 2.0), (high * 0.022).max(0.005));
        let bend = |_: f64, p: V| { let r = r(p.x + high / 2.0); let y = p.y * r / middle; V::new(p.x, y, p.z + r - middle - y * y / (2.0 * r)) };
        for i in 0..n { let a = i as f64 / n as f64 * TAU; self.board(&Board { part: "wood", at: on_ring(a) * middle + Z * (high / 2.0), half: V::new(high / 2.0, PI * middle / n as f64 * 1.004, th), along: Z, side: on_ring(a - PI / 2.0), worn: worn * 0.6, bend: Some(&bend), solid: false }) }
        for t in [0.17, 0.8] { self.hoop("hoops", high * t, high * 0.08, &|z| r(z) + th) }
        self.round_boards("wood", r(high * 0.07) * 0.98, high * 0.07, 4, worn);
        if self.get("handle") > 0.5 {
            // It lies over to one side, as a handle does.
            let (top, wide, thick) = (high * 0.9, r(high * 0.9) + th + 0.004, high * 0.014);
            let line: Vec<V> = (0..=20).map(|i| { let a = i as f64 / 20.0 * PI; V::new(libm::sin(a) * wide * 0.96, libm::cos(a) * wide, top + libm::sin(a) * high * 0.16) }).collect();
            self.rod("hoops", &line, thick);
        }
        self.solid(Shape::Cylinder, Z * (high / 2.0), V::new(middle, middle, high / 2.0), [0.0; 3]);
    }
    /// A round rod along a line.
    fn rod(&mut self, part: &str, line: &[V], r: f64) {
        let (mut at, mut sides) = (Vec::new(), Vec::new());
        for (i, p) in line.iter().enumerate() {
            let way = (line[(i + 1).min(line.len() - 1)] - line[i.saturating_sub(1)]).normalize_or(Z);
            let a = way.cross(if way.z.abs() > 0.9 { X } else { Z }).normalize_or(X);
            let b = way.cross(a);
            for k in 0..8 { let t = f64::from(k) / 8.0 * TAU; at.push(*p + (a * libm::cos(t) + b * libm::sin(t)) * r); }
        }
        for i in 0..line.len() as u32 - 1 { for k in 0..8 { let (a, c) = (i * 8 + k, i * 8 + (k + 1) % 8); sides.extend([a, c, a + 8, c, c + 8, a + 8]); } }
        let last = at.len() as u32 - 8;
        for k in 1..7 { sides.extend([0, k + 1, k, last, last + k, last + k + 1]) }
        self.put(part, V::ZERO, [0.0; 3], [0.0; 3], (at, sides));
    }
    fn vase(&mut self) {
        let (high, belly, sits, neck, lip) = (self.get("high"), self.get("belly"), self.get("sits"), self.get("neck"), self.get("lip"));
        let (foot, big, thin) = (high * 0.17, high * (0.17 + 0.3 * belly), high * (0.05 + 0.2 * neck));
        // Out to its belly, in to its neck, and out again at its lip.
        let ease = |t: f64| { let t = t.clamp(0.0, 1.0); t * t * (3.0 - 2.0 * t) };
        let bow = |t: f64| libm::sin(t.clamp(0.0, 1.0) * PI / 2.0);
        let r = |t: f64| (if t < sits { foot + (big - foot) * bow(t / sits) } else { thin + (big - thin) * (1.0 - ease((t - sits) / (0.9 - sits).max(0.08))) }) + high * 0.09 * lip * ((t - 0.86) / 0.14).max(0.0).powi(2);
        let wall = (high * 0.018).max(0.003);
        let mut line = vec![(0.0005, high * 0.012), (foot * 0.8, high * 0.01), (foot * 0.86, 0.0), (foot * 0.98, 0.0)];
        line.extend((1..=36).map(|i| { let t = f64::from(i) / 36.0; (r(t), t * high) }));
        line.push((r(1.0) - wall * 0.5, high + wall * 0.4));
        line.extend((8..=35).rev().map(|i| { let t = f64::from(i) / 36.0; (r(t) - wall, t * high) }));
        line.push((0.0005, high * 0.2));
        let s = self.another();
        self.turned("clay", &line, 56, &|a, z| 1.0 + 0.012 * noise(on_ring(a) * 2.0 + Z * (z / high * 4.0), s));
        for (t, h) in [(0.25, 0.25), (sits.max(0.5), (1.0 - sits.max(0.5)).min(0.5))] { let w = r(t); self.solid(Shape::Cylinder, Z * (high * t), V::new(w, w, high * h), [0.0; 3]) }
    }

    // ---- Furniture --------------------------------------------------------------------------------------------------------
    fn table(&mut self) {
        let (l, w, high, t, leg, n, worn) = (self.get("long") / 2.0, self.get("wide") / 2.0, self.get("high"), self.get("thick") / 2.0, self.get("legs") / 2.0, self.many("boards").max(1), self.get("worn"));
        for i in 0..n { let k = w / n as f64; self.board(&Board { part: "top", at: V::new(0.0, (i as f64 * 2.0 + 1.0) * k - w, high - t), half: V::new(l, k - 0.0008, t), worn, solid: false, ..Board::default() }) }
        self.solid(Shape::Cube, Z * (high - t), V::new(l, w, t), [0.0; 3]);
        let (a, b, under) = (l - leg - l * 0.06, w - leg - w * 0.08, high - t * 2.0);
        for x in [-1.0, 1.0] { for y in [-1.0, 1.0] { self.board(&Board { part: "legs", at: V::new(x * a, y * b, under / 2.0), half: V::new(under / 2.0, leg, leg), along: Z, side: X, worn, ..Board::default() }) } }
        let rail = (leg * 1.3).min(under * 0.15);
        for e in [-1.0, 1.0] {
            self.board(&Board { part: "legs", at: V::new(0.0, e * b, under - rail), half: V::new((a - leg).max(0.02), rail, leg * 0.35), side: Z, worn, solid: false, ..Board::default() });
            self.board(&Board { part: "legs", at: V::new(e * a, 0.0, under - rail), half: V::new((b - leg).max(0.02), rail, leg * 0.35), along: Y, side: Z, worn, solid: false, ..Board::default() });
        }
    }
    fn chair(&mut self) {
        let (high, w, seat, slats, worn) = (self.get("high"), self.get("wide") / 2.0, self.get("sits").min(self.get("high") * 0.8), self.many("slats"), self.get("worn"));
        let (d, l, lean) = (w * 0.95, (w * 0.095).max(0.014), self.get("lean").to_radians());
        let up = V::new(-libm::sin(lean), 0.0, libm::cos(lean));
        for i in 0..4 { let k = (d + l) / 4.0; self.board(&Board { part: "seat", at: V::new((f64::from(i) * 2.0 + 1.0) * k - d, 0.0, seat - 0.012), half: V::new(w + 0.012, k - 0.0008, 0.012), along: Y, side: X, worn, solid: false, ..Board::default() }) }
        self.solid(Shape::Cube, Z * (seat - 0.012), V::new(d, w, 0.012), [0.0; 3]);
        let (under, back) = (seat - 0.024, (high - seat) / up.z / 2.0);
        for y in [-1.0, 1.0] {
            let y = y * (w - l);
            for x in [d - l, -d] { self.board(&Board { part: "frame", at: V::new(x, y, under / 2.0), half: V::new(under / 2.0, l, l), along: Z, side: X, worn, ..Board::default() }) }
            self.board(&Board { part: "frame", at: V::new(-d, y, seat - 0.02) + up * back, half: V::new(back + 0.01, l, l * 0.9), along: up, side: up.cross(Y), worn, solid: false, ..Board::default() });
            for (z, h) in [(under * 0.47, 0.7), (under - 0.026, 1.25)] { self.board(&Board { part: "frame", at: V::new(0.0, y, z), half: V::new(d - l * 2.0, l * h, l * 0.48), side: Z, worn, solid: false, ..Board::default() }) }
        }
        for (x, z, h) in [(d - l, under - 0.026, 1.25), (-d, under - 0.026, 1.25), (d - l, under * 0.6, 0.7)] { self.board(&Board { part: "frame", at: V::new(x, 0.0, z), half: V::new(w - l * 2.0, l * h, l * 0.48), along: Y, side: Z, worn, solid: false, ..Board::default() }) }
        for i in 1..=slats { let top = i == slats; self.board(&Board { part: "frame", at: V::new(-d, 0.0, seat - 0.02) + up * (back * 2.0 * i as f64 / slats as f64 - if top { 0.035 } else { 0.01 }), half: V::new(w - l * 2.0 + 0.004, if top { 0.04 } else { 0.026_f64.min(back * 0.7 / slats as f64) }, l * 0.45), along: Y, side: up, worn, solid: false, ..Board::default() }) }
        let middle = V::new(-d, 0.0, seat) + up * back;
        self.solid(Shape::Cube, middle, V::new(l, w, back), turn_of(Y.cross(up), Y, up));
        self.turn(-1.0);
    }
    fn bench(&mut self) {
        let (l, w, high, back, worn) = (self.get("long") / 2.0, self.get("wide") / 2.0, self.get("high"), self.get("back"), self.get("worn"));
        for i in 0..3 { let k = w / 3.0; self.board(&Board { part: "seat", at: V::new(0.0, (f64::from(i) * 2.0 + 1.0) * k - w, high - 0.02), half: V::new(l, k - 0.004, 0.02), worn, solid: false, ..Board::default() }) }
        self.solid(Shape::Cube, Z * (high - 0.02), V::new(l, w, 0.02), [0.0; 3]);
        let under = high - 0.04;
        for x in [-1.0, 1.0] {
            let x = x * (l - 0.16);
            for y in [-1.0, 1.0] { self.board(&Board { part: "legs", at: V::new(x, y * (w - 0.05), under / 2.0), half: V::new(under / 2.0, 0.045, 0.03), along: Z, side: Y, worn, ..Board::default() }) }
            self.board(&Board { part: "legs", at: V::new(x, 0.0, under - 0.045), half: V::new(w - 0.01, 0.04, 0.022), along: Y, side: Z, worn, solid: false, ..Board::default() });
            if back > 0.08 { self.board(&Board { part: "legs", at: V::new(x, w + 0.035, high + back / 2.0 - 0.1), half: V::new(back / 2.0 + 0.1, 0.04, 0.02), along: V::new(0.0, 0.12, 1.0), side: X, worn, solid: false, ..Board::default() }) }
        }
        self.board(&Board { part: "legs", at: Z * (under * 0.45), half: V::new(l - 0.18, 0.04, 0.018), side: Z, worn, solid: false, ..Board::default() });
        if back > 0.08 {
            let many = ((back / 0.17) as usize).max(1);
            for i in 0..many { let z = back * (i as f64 + 0.75) / many as f64; self.board(&Board { part: "seat", at: V::new(0.0, w + 0.002 + 0.12 * (z - back / 2.0), high + z), half: V::new(l, (back / many as f64 * 0.42).min(0.075), 0.014), side: V::new(0.0, 0.12, 1.0), worn, solid: false, ..Board::default() }) }
            self.solid(Shape::Cube, V::new(0.0, w, high + back / 2.0), V::new(l, 0.03, back / 2.0), [0.0; 3]);
        }
    }
    fn stool(&mut self) {
        let (high, r, n, spread, worn) = (self.get("high"), self.get("wide") / 2.0, self.many("legs").max(3), self.get("spread").to_radians(), self.get("worn"));
        let (t, s) = ((r * 0.18).clamp(0.02, 0.05), self.another());
        // Sat on for years: a hollow in the middle, and no edge as it was.
        let out = |a: f64, z: f64| 1.0 + 0.012 * worn * noise(on_ring(a) * 3.0 + Z * z, s);
        let edge = t * 0.28;
        self.turned("seat", &[(0.0005, high - t), (r - edge, high - t), (r, high - t + edge), (r, high - edge), (r - edge * 0.4, high - edge * 0.3), (r - edge * 1.4, high), (r * 0.6, high - 0.006 * worn), (0.0005, high - 0.011 * worn)], 48, &out);
        self.solid(Shape::Cylinder, Z * (high - t / 2.0), V::new(r, r, t / 2.0), [0.0; 3]);
        for i in 0..n {
            let o = on_ring(i as f64 / n as f64 * TAU + 0.4);
            let (top, way) = (o * (r * 0.62) + Z * (high - t), o * libm::sin(spread) - Z * libm::cos(spread));
            let long = (high - t) / libm::cos(spread) / 2.0;
            self.board(&Board { part: "legs", at: top + way * long, half: V::new(long + 0.004, r * 0.11, r * 0.11), along: way, side: o.cross(Z), worn, ..Board::default() });
        }
    }
    fn shelf(&mut self) {
        let (l, high, d, n, worn) = (self.get("long") / 2.0, self.get("high"), self.get("deep") / 2.0, self.many("shelves").max(1), self.get("worn"));
        let t = 0.011;
        for x in [-1.0, 1.0] { self.board(&Board { part: "boards", at: V::new(x * (l - t), 0.0, high / 2.0), half: V::new(high / 2.0, d, t), along: Z, side: Y, worn, ..Board::default() }) }
        for i in 0..=n { let z = if i == n { high - t * 1.2 } else { 0.07 + (high - 0.09) * i as f64 / n as f64 }; self.board(&Board { part: "boards", at: Z * z, half: V::new(l - t * 2.0, d - 0.003, t), worn, ..Board::default() }) }
        self.board(&Board { part: "boards", at: V::new(0.0, -d + 0.03, 0.03), half: V::new(l - t * 2.0, 0.03, 0.008), side: Z, worn, solid: false, ..Board::default() });
        if self.get("back") > 0.5 {
            let many = ((l * 2.0 / 0.18) as usize).max(1);
            for i in 0..many { let w = (l - t * 2.0) / many as f64; self.board(&Board { part: "back", at: V::new((i as f64 * 2.0 + 1.0) * w - l + t * 2.0, d - 0.004, high / 2.0), half: V::new(high / 2.0 - 0.01, w, 0.004), along: Z, side: X, worn: 0.0, solid: false, ..Board::default() }) }
            self.solid(Shape::Cube, V::new(0.0, d - 0.004, high / 2.0), V::new(l, 0.006, high / 2.0), [0.0; 3]);
        }
    }

    // ---- Outdoors -----------------------------------------------------------------------------------------------------------
    /// A ball that was split along flat planes, then worn by weather.
    fn rock(&mut self) {
        let size = V::new(self.get("long"), self.get("wide"), self.get("high")) / 2.0;
        let (sharp, rough, beds) = (self.get("sharp"), self.get("rough"), self.get("beds"));
        let mut any = self.chance();
        let planes: Vec<(V, f64)> = (0..18).map(|_| (V::new(any.way(), any.way(), any.way() * 0.8).normalize_or(X), 0.5 + any.next() * 0.42)).chain([(-Z, 0.5)]).collect();
        let soft = 0.16 * (1.0 - sharp) + 0.012;
        let s = self.another();
        // Large ones have small bumps of their own size, not larger ones.
        let fine = (size.max_element() * 1.6).clamp(1.0, 5.0);
        let point = |d: V| {
            let mut r = 1.0;
            for (n, far) in &planes { let c = d.dot(*n); if c > 0.05 { let to = far / c; let h = (0.5 + 0.5 * (to - r) / soft).clamp(0.0, 1.0); r = to * (1.0 - h) + r * h - soft * h * (1.0 - h); } }
            let p = d * r;
            let f = |k: f64, at: u64| noise(p * k, s + at);
            let mut more = f(1.7, 1) * 0.12 + rough * (f(4.0, 2) * 0.05 + (0.5 - f(6.0, 3).abs()) * 0.055 + (f(13.0, 4) * 0.018 + f(9.0 * fine, 5) * 0.012 + f(21.0 * fine, 6) * 0.006) / fine.min(2.0));
            if beds > 0.0 { let bed = (p.z + f(1.2, 7) * 0.2) * 7.0; let at = bed - libm::floor(bed); more += beds * ((at * 5.0).min(1.0) - (at * 4.0 - 3.0).max(0.0)) * 0.07 * (0.4 + hash(libm::floor(bed) as i64, 0, 0, s)) }
            (p + d * more) / 0.8 * size
        };
        let whole = ball(5);
        let mut at: Vec<V> = whole.0.iter().map(|d| point(*d)).collect();
        // It lies a little in the ground.
        let low = at.iter().map(|p| p.z).fold(f64::INFINITY, f64::min);
        let down = Z * (-low - size.z * 0.14);
        for p in &mut at { *p += down }
        let lies = [any.next() * 3.0, any.next() * 3.0, any.next() * 3.0];
        self.put("stone", V::ZERO, [0.0; 3], lies, (at, whole.1));
        let small = ball(2);
        let positions = small.0.iter().flat_map(|d| round(point(*d) + down)).collect();
        self.made.solid.push(Object { kind: Shape::Mesh, mesh: Some(Mesh { positions, indices: small.1 }), ..Object::default() });
    }
    fn fence(&mut self) {
        let (long, high, wide, worn) = (self.get("long"), self.get("high"), self.get("picket"), self.get("worn"));
        let n = (libm::round(long / (wide + self.get("gap"))) as usize).max(1);
        let (each, mut any) = (long / n as f64, self.chance());
        for i in 0..n {
            let (k, lean) = (high * (1.0 - worn * 0.13 * any.next()) / 2.0, any.way() * 0.04 * worn);
            self.board(&Board { part: "pickets", at: V::new((i as f64 + 0.5) * each - long / 2.0, -0.03, k + 0.02), half: V::new(k, wide / 2.0, 0.009), along: V::new(lean, 0.0, 1.0), side: X, worn: (worn * 1.3).min(1.0), solid: false, ..Board::default() });
        }
        for z in [0.25, 0.78] { self.board(&Board { part: "frame", at: Z * (high * z), half: V::new(long / 2.0, 0.04, 0.018), side: Z, worn, solid: false, ..Board::default() }) }
        let posts = (long / 2.4) as usize + 1;
        for i in 0..=posts { let x = (long / 2.0 - 0.08) * (i as f64 / posts as f64 * 2.0 - 1.0); self.board(&Board { part: "frame", at: V::new(x, 0.06, high * 0.52), half: V::new(high * 0.54, 0.045, 0.045), along: Z, side: X, worn, solid: false, ..Board::default() }) }
        self.solid(Shape::Cube, V::new(0.0, 0.01, high / 2.0), V::new(long / 2.0, 0.07, high / 2.0), [0.0; 3]);
    }
    fn sign(&mut self) {
        let (high, n, long, crooked, worn) = (self.get("high"), self.many("boards").max(1), self.get("long") / 2.0, self.get("crooked"), self.get("worn"));
        let mut any = self.chance();
        self.board(&Board { part: "post", at: Z * (high / 2.0 - 0.02), half: V::new(high / 2.0 + 0.02, 0.05, 0.05), along: V::new(any.way() * 0.03 * crooked, any.way() * 0.03 * crooked, 1.0), side: X, worn, ..Board::default() });
        for i in 0..n {
            let (way, tilt) = (if i % 2 == 0 { 1.0 } else { -1.0 }, any.way() * 0.13 * crooked);
            let (w, z) = (0.085_f64.min(high * 0.35 / n as f64), high * 0.92 - (i as f64 + 0.5) * (0.23_f64.min(high * 0.75 / n as f64)));
            // It comes to a point where it shows.
            let bend = |t: f64, p: V| { let near = ((t - 0.68) / 0.32).max(0.0); V::new(p.x, p.y * (1.0 - near * 0.94), p.z) };
            let along = V::new(way, any.way() * 0.3 * crooked, tilt);
            self.board(&Board { part: "boards", at: V::new(way * long * 0.45, -0.064, z), half: V::new(long, w, 0.012), along, side: Z, worn, bend: Some(&bend), solid: true });
        }
    }
    fn ladder(&mut self) {
        let (high, w, apart, worn) = (self.get("high"), self.get("wide") / 2.0, self.get("apart"), self.get("worn"));
        for x in [-1.0, 1.0] { self.board(&Board { part: "wood", at: V::new(x * (w - 0.02), 0.0, high / 2.0), half: V::new(high / 2.0, 0.034, 0.018), along: Z, side: Y, worn, solid: false, ..Board::default() }) }
        for i in 0..(((high - 0.15) / apart) as usize).max(1) { self.board(&Board { part: "wood", at: Z * (0.22_f64.min(high * 0.3) + i as f64 * apart), half: V::new(w - 0.03, 0.021, 0.014), worn: worn.max(0.3), solid: false, ..Board::default() }) }
        self.solid(Shape::Cube, Z * (high / 2.0), V::new(w, 0.035, high / 2.0), [0.0; 3]);
    }
    fn bridge(&mut self) {
        let (l, w, worn) = (self.get("long") / 2.0, self.get("wide") / 2.0, self.get("worn"));
        let arch = self.get("arch") * l * 2.0;
        let (z, n) = (|x: f64| arch * (1.0 - (x / l).powi(2)), ((l * 2.0 / 0.17) as usize).max(3));
        let slope = |x: f64| V::new(1.0, 0.0, -2.0 * arch * x / (l * l)).normalize_or(X);
        for i in 0..n {
            let k = l / n as f64;
            let x = (i as f64 * 2.0 + 1.0) * k - l;
            self.board(&Board { part: "planks", at: V::new(x, 0.0, z(x) + 0.16), half: V::new(w, k - 0.006, 0.02), along: Y, side: slope(x), worn, ..Board::default() });
        }
        for y in [-1.0, 1.0] {
            let bend = |_: f64, p: V| V::new(p.x, p.y + z(p.x), p.z);
            self.board(&Board { part: "frame", at: V::new(0.0, y * w * 0.7, 0.07), half: V::new(l, 0.07, 0.05), side: Z, worn, bend: Some(&bend), solid: false, ..Board::default() });
            if self.get("rails") < 0.5 { continue }
            let posts = (l * 2.0 / 1.3) as usize + 1;
            for i in 0..=posts { let x = (l - 0.07) * (i as f64 / posts as f64 * 2.0 - 1.0); self.board(&Board { part: "frame", at: V::new(x, y * (w - 0.05), z(x) + 0.65), half: V::new(0.49, 0.04, 0.04), along: Z, side: X, worn, solid: false, ..Board::default() }) }
            for h in [1.12, 0.68] { let thick = if h > 1.0 { 0.045 } else { 0.03 }; self.board(&Board { part: "frame", at: V::new(0.0, y * (w - 0.05 - 0.05), h), half: V::new(l, thick, 0.018), side: Z, worn, bend: Some(&bend), solid: false, ..Board::default() }) }
            for i in 0..8 { let x = l * (f64::from(i) * 2.0 + 1.0 - 8.0) / 8.0; let along = slope(x); self.solid(Shape::Cube, V::new(x, y * (w - 0.05), z(x) + 0.65), V::new(l / 8.0 * 1.05, 0.05, 0.49), turn_of(along, Y, along.cross(Y))) }
        }
    }

    // ---- To build with ------------------------------------------------------------------------------------------------------
    fn wall(&mut self) {
        let (long, high, thick, stone, uneven, ruined) = (self.get("long"), self.get("high"), self.get("thick") / 2.0, self.get("stone"), self.get("uneven"), self.get("ruined"));
        // No more stones than are quick to draw.
        let stone = stone.max(libm::sqrt(long * high / 260.0));
        let (rows, s) = ((libm::round(high / (stone * 0.72)) as usize).max(1), self.another());
        let (tall, mut any) = (high / rows as f64, self.chance());
        // How high it still stands along its length, highest at one end, and broken in steps.
        let end = if any.next() < 0.5 { 1.0 } else { -1.0 };
        let stands = |x: f64| high * (1.0 - ruined * (0.62 + 0.55 * noise(V::new(x / 1.1 + 7.0, 3.5, 0.5), s) - 0.4 * end * x / long).clamp(0.0, 0.94));
        for row in 0..rows {
            let z = (row as f64 + 0.5) * tall;
            let mut x = -long / 2.0 + if row % 2 == 1 { -stone * 0.5 } else { 0.0 };
            while x < long / 2.0 - 0.02 {
                let wide = stone * (1.0 + uneven * 0.55 * any.way());
                let (from, mut to) = (x.max(-long / 2.0), (x + wide).min(long / 2.0));
                if long / 2.0 - to < stone * 0.3 { to = long / 2.0 }
                x = to.max(x + wide);
                let middle = f64::midpoint(from, to);
                let out = any.way() * 0.02 * uneven;
                if to - from < 0.03 || (row > 0 && z > stands(middle)) { continue }
                let half = V::new((to - from) / 2.0 - 0.005, tall / 2.0 - 0.005, thick + out);
                let bend = |_: f64, p: V| p + V::new(noise(p * 5.0 + V::splat(middle * 7.0), s + row as u64), noise(p * 5.0 + V::splat(middle * 3.0 + 9.0), s + 40 + row as u64), noise(p * 4.0 + V::splat(middle * 5.0), s + 80 + row as u64)) * 0.018 * uneven;
                self.board(&Board { part: "stones", at: V::new(middle, 0.0, z), half, side: Z, worn: 0.4 + uneven * 0.6, bend: Some(&bend), solid: ruined > 0.0, ..Board::default() });
            }
        }
        if ruined <= 0.0 {
            self.board(&Board { part: "mortar", at: Z * (high / 2.0), half: V::new(long / 2.0 - 0.012, high / 2.0 - 0.012, thick - 0.016), side: Z, worn: 0.0, solid: false, ..Board::default() });
            self.solid(Shape::Cube, Z * (high / 2.0), V::new(long / 2.0, thick, high / 2.0), [0.0; 3]);
        }
    }
    fn steps(&mut self) {
        let (high, long, w, n, worn) = (self.get("high"), self.get("long"), self.get("wide") / 2.0, self.many("steps").max(1), self.get("worn"));
        let (rise, run, s) = (high / n as f64, long / n as f64, self.another());
        for i in 0..n {
            let (x, top) = (i as f64 * run - long / 2.0, (i as f64 + 1.0) * rise);
            // Worn hollow where people walk.
            let bend = |_: f64, p: V| { let walked = 1.0 - (p.x / w).powi(2); V::new(p.x, p.y, if p.z > 0.0 { p.z - worn * 0.02 * walked * (0.7 + 0.3 * noise(V::new(p.x * 3.0, i as f64 * 1.7, 0.5), s)) } else { p.z }) };
            self.board(&Board { part: "stone", at: V::new(f64::midpoint(x, long / 2.0), 0.0, top - rise / 2.0), half: V::new(w, (long / 2.0 - x) / 2.0, rise / 2.0), along: Y, side: -X, worn: 0.25 + worn * 0.6, bend: Some(&bend), solid: true });
        }
        self.turn(1.0);
    }
    fn pillar(&mut self) {
        let (high, r, grooves, narrows, broken) = (self.get("high"), self.get("wide") / 2.0, self.many("grooves"), self.get("narrows"), self.get("broken"));
        let (slab, s) = ((r * 0.34).min(high * 0.1), self.another());
        let whole = broken <= 0.0;
        let (low, top) = (slab * 1.9, if whole { high - slab * 1.9 } else { (high * (1.0 - broken * 0.85)).max(slab * 3.0) });
        let at = |z: f64| { let t = ((z - low) / (high - low * 2.0)).clamp(0.0, 1.0); r * 0.8 * (1.0 - narrows * t * t) };
        let mut line = vec![(0.0005, low)];
        line.extend((0..=24).map(|i| { let z = low + (top - low) * f64::from(i) / 24.0; (at(z), z) }));
        line.extend([(at(top) * 0.6, top), (at(top) * 0.3, top), (0.0005, top)]);
        let round = if grooves > 0 { (grooves * 6).min(168) } else { 48 };
        let flat = (top - low) * 0.04;
        self.turned("shaft", &line, round, &|a, z| {
            let groove = if grooves > 0 && z > low + flat && (z < top - flat || !whole) { 1.0 - 0.055 * libm::pow((libm::sin(a * grooves as f64 / 2.0)).abs(), 0.8) } else { 1.0 };
            groove + 0.006 * noise(on_ring(a) * 3.0 + Z * (z * 3.0), s)
        });
        // Where it broke off it is high on one side and rough.
        if !whole && let Some(Object { mesh: Some(m), .. }) = self.made.looks.last_mut() {
            for p in m.positions.as_chunks_mut::<3>().0 {
                let near = ((p[2] - (top - r)) / r).clamp(0.0, 1.0);
                p[2] += near * r * (0.55 * p[0] / r + 0.5 * noise(V::new(p[0] / r * 2.2, p[1] / r * 2.2, 0.5), s + 5) + 0.16 * noise(V::new(p[0] / r * 7.0, p[1] / r * 7.0, 0.5), s + 6));
            }
        }
        for end in [0.0, 1.0].into_iter().take(if whole { 2 } else { 1 }) {
            let place = |z: f64| if end > 0.5 { high - z } else { z };
            let near = if end > 0.5 { at(high - low) } else { r * 0.8 };
            self.board(&Board { part: "ends", at: Z * place(slab / 2.0), half: V::new(r, r, slab / 2.0), worn: 0.5, solid: false, ..Board::default() });
            let mut ring = vec![(0.0005, slab * 0.98), (r * 0.9, slab * 0.98)];
            ring.extend((0..=8).map(|i| { let a = f64::from(i) / 8.0 * PI; (r * 0.9 + libm::sin(a) * slab * 0.2 - (r * 0.9 - near) * f64::from(i) / 8.0, slab + slab * 0.95 * (1.0 - libm::cos(a)) / 2.0) }));
            ring.push((0.0005, slab * 1.96));
            if end > 0.5 { ring = ring.into_iter().rev().map(|(r, z)| (r, high - z)).collect() }
            self.turned("ends", &ring, 48, &|_, _| 1.0);
            self.solid(Shape::Cube, Z * place(slab / 2.0), V::new(r, r, slab / 2.0), [0.0; 3]);
        }
        self.solid(Shape::Cylinder, Z * (top / 2.0), V::new(r * 0.82, r * 0.82, top / 2.0), [0.0; 3]);
    }
}
/// A ball of even triangles: which way each corner is, and the triangles.
fn ball(times: u32) -> (Vec<V>, Vec<u32>) {
    let g = f64::midpoint(1.0, libm::sqrt(5.0));
    let mut at: Vec<V> = [(-1.0, g, 0.0), (1.0, g, 0.0), (-1.0, -g, 0.0), (1.0, -g, 0.0), (0.0, -1.0, g), (0.0, 1.0, g), (0.0, -1.0, -g), (0.0, 1.0, -g), (g, 0.0, -1.0), (g, 0.0, 1.0), (-g, 0.0, -1.0), (-g, 0.0, 1.0)].into_iter().map(|(x, y, z)| V::new(x, y, z).normalize_or(X)).collect();
    let mut sides: Vec<u32> = vec![0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
    for _ in 0..times {
        let (mut had, mut next) = (BTreeMap::new(), Vec::with_capacity(sides.len() * 4));
        for &[a, b, c] in sides.as_chunks::<3>().0 {
            let [d, e, f] = [(a, b), (b, c), (c, a)].map(|(a, b)| *had.entry((a.min(b), a.max(b))).or_insert_with(|| { at.push((at[a as usize] + at[b as usize]).normalize_or(X)); at.len() as u32 - 1 }));
            next.extend([a, d, f, b, e, d, c, f, e, d, e, f]);
        }
        sides = next;
    }
    (at, sides)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn recipe(what: &str, set: &[(&str, f64)], another: u32) -> Recipe { Recipe { what: what.into(), another, set: set.iter().map(|(k, v)| ((*k).to_owned(), *v)).collect(), of: BTreeMap::new() } }
    /// Every corner of it, where it stands.
    fn corners(all: &[Object]) -> Vec<V> { all.iter().flat_map(|o| crate::tri::shape(o).at).map(|p| V::new(f64::from(p.x), f64::from(p.y), f64::from(p.z))).collect() }
    #[test]
    fn everything_there_is_to_make_can_be_made_at_its_least_and_its_most() {
        assert!(makers().len() >= 17);
        for m in makers() {
            for p in &m.parts { assert!(p.is.made_of.as_deref().and_then(crate::surfaces::named).is_some(), "{} {}", m.id, p.id) }
            let sets: [Vec<(&str, f64)>; 3] = [vec![], m.set.iter().map(|s| (&*s.id, s.from)).collect(), m.set.iter().map(|s| (&*s.id, s.to)).collect()];
            for (n, set) in sets.iter().enumerate() {
                let made = make(&recipe(&m.id, set, 3)).expect("it is made");
                let (all, sides) = (corners(&made.looks), made.looks.iter().filter_map(|o| o.mesh.as_ref()).map(|m| m.indices.len() / 3).sum::<usize>());
                assert!(!all.is_empty() && !made.solid.is_empty() && all.iter().all(|p| p.is_finite()), "{} {n}", m.id);
                assert!(sides < 90_000, "{} {n} has {sides} triangles", m.id);
                for o in &made.looks { let g = o.mesh.as_ref().expect("a mesh"); assert!(g.indices.iter().all(|i| (*i as usize) < g.positions.len() / 3)); }
            }
        }
    }
    #[test]
    fn a_thing_is_as_large_as_was_set_and_stands_on_the_ground() {
        for (what, high) in [("barrel", 0.85), ("crate", 0.6), ("bucket", 0.32), ("vase", 0.32), ("table", 0.75), ("chair", 0.95), ("stool", 0.48), ("shelf", 1.9), ("steps", 1.0), ("pillar", 3.0), ("wall", 2.0), ("ladder", 2.6)] {
            let all = corners(&make(&recipe(what, &[], 1)).expect("made").looks);
            let (low, top) = all.iter().fold((9.0_f64, 0.0_f64), |(l, t), p| (l.min(p.z), t.max(p.z)));
            assert!(low.abs() < 0.03 && (top - high).abs() < high * 0.12, "{what}: {low} to {top}");
        }
    }
    #[test]
    fn its_sides_look_outward() {
        // The room inside all triangles, counted with their sides, is more than nothing only when they look out.
        for m in makers() {
            for o in make(&recipe(&m.id, &[], 2)).expect("made").looks {
                let t = crate::tri::shape(&o);
                let room: f32 = t.sides.iter().map(|s| { let [a, b, c] = s.map(|i| t.at[i as usize] - t.at[0]); a.dot(b.cross(c)) }).sum();
                assert!(room > 0.0, "{}: {} looks inward", m.id, o.name);
            }
        }
    }
    #[test]
    fn another_number_is_another_one_and_the_same_number_the_same() {
        let rock = |n| make(&recipe("rock", &[], n)).expect("made").looks;
        assert!(rock(1) == rock(1) && rock(1) != rock(2));
    }
    #[test]
    fn what_is_wrong_is_said_with_what_there_is() {
        assert!(make(&recipe("sofa", &[], 1)).expect_err("none").contains("barrel, crate"));
        assert!(make(&recipe("barrel", &[("long", 1.0)], 1)).expect_err("no such").contains("high, belly"));
        assert_eq!(make(&recipe("barrel", &[("high", 9.0)], 1)).expect_err("too high"), "“high” of a barrel is from 0.3 to 2.");
    }
}
