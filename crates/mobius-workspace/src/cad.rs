//! Model (docs/design/model.md): a part made of shapes that add to it, cut into it or keep only what overlaps, in
//! order, built with Manifold (the mesh kernel OpenSCAD uses, Apache-2.0). Sizes are millimetres.
//!
//! The part is one JSON file in `cad/<folder>/<name>.json`; `apps/desktop/src/apps/cad/cad-format.ts` reads and writes it. Here
//! it is only built: its triangles for the window to draw, its volume and size, and STL, OBJ and 3MF to export.

use manifold3d::{CrossSection, Manifold};
use serde_json::{Value, json};
use std::f64::consts::PI;
use std::io::Write;

/// The most shapes a part may have.
pub const MAX_SHAPES: usize = 300;
/// The most points an outline may have.
pub const MAX_POINTS: usize = 500;
/// The biggest any length may be: a metre.
const MAX_LEN: f64 = 1000.0;

/// A built part: its triangles, and what could not be made.
pub struct Built {
    /// x, y, z of each corner.
    pub positions: Vec<f32>,
    /// Three corners a triangle, counter-clockwise seen from outside.
    pub triangles: Vec<u32>,
    pub volume: f64,
    pub min: [f64; 3],
    pub max: [f64; 3],
    /// Shapes left out, by id, and why.
    pub problems: Vec<(String, String)>,
    /// How many separate pieces the part is in.
    pub pieces: usize,
    /// An assembly's components, each with its own triangles; none in a part made of one piece.
    pub components: Vec<Component>,
}

/// One component of a built assembly.
pub struct Component {
    /// Its id; empty for the shapes in no component.
    pub id: String,
    /// Its triangles: the first one's number, and how many.
    pub first: usize,
    pub count: usize,
    pub volume: f64,
    pub min: [f64; 3],
    pub max: [f64; 3],
}

/// How far a printer lays plastic across nothing, from one side to the other: over a window in a wall, say. In mm.
const BRIDGE: f64 = 10.0;

/// The undersides that are bridges, flat or arched like the top of a round hole: held up at two sides across from one
/// another, no further apart than [`BRIDGE`]. Given each triangle that hangs over, says which of them are.
fn bridges(b: &Built, hangs: &[usize]) -> std::collections::HashSet<usize> {
    use std::collections::{HashMap, HashSet};
    type Point = [i64; 3];
    /// An edge the wall goes down from: which way it faces, how far out it is, and where along itself it starts and ends.
    struct Held { way: [f64; 2], out: f64, from: f64, to: f64 }
    // Beyond this it is no window: a texture, or a mesh brought in.
    if hangs.is_empty() || hangs.len() > 20_000 { return HashSet::new() }
    let key = |i: u32| -> Point { corner(b, i).map(|x| (f64::from(x) * 1e3).round() as i64) };
    let points = |t: usize| [0, 1, 2].map(|i| key(b.triangles[t * 3 + i]));
    let edges = |t: usize| { let k = points(t); [(k[0], k[1]), (k[1], k[2]), (k[2], k[0])] };
    let levels: HashSet<i64> = hangs.iter().flat_map(|&t| points(t).map(|p| p[2])).collect();
    let owner: HashMap<(Point, Point), usize> = hangs.iter().enumerate().flat_map(|(n, &t)| edges(t).map(|e| (e, n))).collect();
    // Triangles that share an edge are one underside.
    let mut root: Vec<usize> = (0..hangs.len()).collect();
    fn top(root: &mut [usize], mut i: usize) -> usize { while root[i] != i { root[i] = root[root[i]]; i = root[i]; } i }
    for (&(p, q), &n) in &owner { if let Some(&m) = owner.get(&(q, p)) { let (x, y) = (top(&mut root, n), top(&mut root, m)); root[x] = y; } }
    // Only what hangs over less holds the rest up.
    let over: HashSet<usize> = hangs.iter().copied().collect();
    let mut held: HashMap<usize, Vec<Held>> = HashMap::new();
    for t in 0..b.triangles.len() / 3 {
        let k = points(t);
        if over.contains(&t) || !k.iter().any(|p| levels.contains(&p[2])) { continue }
        for i in 0..3 {
            let (p, q, other) = (k[i], k[(i + 1) % 3], k[(i + 2) % 3]);
            if other[2] >= p[2] || p[2] != q[2] { continue }
            let Some(&n) = owner.get(&(q, p)) else { continue };
            // Seen from below the underside runs anticlockwise, so its outside is at the left of (q, p) seen from above.
            let (dx, dy) = ((p[0] - q[0]) as f64 / 1e3, (p[1] - q[1]) as f64 / 1e3);
            let l = dx.hypot(dy);
            if l < 1e-6 { continue }
            let way = [-dy / l, dx / l];
            let along = |c: Point| (way[0] * c[1] as f64 - way[1] * c[0] as f64) / 1e3;
            let out = (way[0] * p[0] as f64 + way[1] * p[1] as f64) / 1e3;
            held.entry(top(&mut root, n)).or_default().push(Held { way, out, from: along(p).min(along(q)), to: along(p).max(along(q)) });
        }
    }
    // Whether a place lies between two such edges: a wide ceiling is no bridge for a narrow spot somewhere in it.
    let between = |sides: &[Held], [x, y]: [f64; 2]| {
        let near: Vec<(&Held, f64)> = sides.iter().filter_map(|s| {
            let (off, along) = (s.out - s.way[0] * x - s.way[1] * y, s.way[0] * y - s.way[1] * x);
            ((-0.01..=BRIDGE + 0.01).contains(&off) && (s.from - 0.01..=s.to + 0.01).contains(&along)).then_some((s, off))
        }).collect();
        near.iter().any(|(a, i)| near.iter().any(|(c, j)| a.way[0] * c.way[0] + a.way[1] * c.way[1] < -0.99 && i + j <= BRIDGE + 0.01))
    };
    (0..hangs.len()).filter(|&n| {
        let Some(sides) = held.get(&top(&mut root, n)).filter(|s| s.len() < 2_000) else { return false };
        let k = points(hangs[n]).map(|p| [p[0] as f64 / 1e3, p[1] as f64 / 1e3]);
        let mid = [0, 1].map(|i| (k[0][i] + k[1][i] + k[2][i]) / 3.0);
        between(sides, mid) && k.iter().all(|p| between(sides, [0, 1].map(|i| p[i] * 0.98 + mid[i] * 0.02)))
    }).map(|n| hangs[n]).collect()
}

/// What a printer would make of a part: faces that hang down steeper than 45° above the floor (they need supports; a
/// short bridge from one side to the other does not), and how much of it sits flat on the floor, both in mm².
pub fn print_areas(b: &Built) -> (f64, f64) {
    let floor = b.min[2];
    let (mut overhang, mut base) = (0.0, 0.0);
    let mut hangs: Vec<(usize, f64)> = Vec::new();
    for (i, t) in b.triangles.chunks(3).enumerate() {
        let (p, q, r) = (corner(b, t[0]), corner(b, t[1]), corner(b, t[2]));
        let u = [(q[0] - p[0]) as f64, (q[1] - p[1]) as f64, (q[2] - p[2]) as f64];
        let v = [(r[0] - p[0]) as f64, (r[1] - p[1]) as f64, (r[2] - p[2]) as f64];
        let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        let twice = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
        if twice == 0.0 { continue }
        let (area, nz) = (twice / 2.0, n[2] / twice);
        let on_floor = [p, q, r].iter().all(|c| (c[2] as f64 - floor).abs() < 0.01);
        if on_floor && nz < -0.999 { base += area } else if nz < -std::f64::consts::FRAC_1_SQRT_2 { overhang += area; hangs.push((i, area)) }
    }
    let bridged = bridges(b, &hangs.iter().map(|f| f.0).collect::<Vec<_>>());
    overhang -= hangs.iter().filter(|(i, _)| bridged.contains(i)).map(|(_, area)| area).sum::<f64>();
    (overhang, base)
}

fn num(v: &Value, key: &str) -> Option<f64> {
    v.get(key).and_then(Value::as_f64).filter(|x| x.is_finite())
}
fn len(v: &Value, key: &str, fallback: f64) -> f64 {
    num(v, key).unwrap_or(fallback).clamp(0.01, MAX_LEN)
}
fn triple(v: &Value, key: &str, fallback: [f64; 3], lo: f64, hi: f64) -> [f64; 3] {
    let arr = v.get(key).and_then(Value::as_array);
    let at = |i: usize| arr.and_then(|a| a.get(i)).and_then(Value::as_f64).filter(|x| x.is_finite()).map_or(fallback[i], |x| x.clamp(lo, hi));
    [at(0), at(1), at(2)]
}
/// A shape's outline and each edge's bulge (0 straight; else an arc, tan of a quarter of the angle it turns through,
/// positive anticlockwise, as DXF has it), taken anticlockwise whichever way it was drawn, as the kernels want.
fn outline(v: &Value) -> Result<(Vec<[f64; 2]>, Vec<f64>), String> {
    let arr = v.get("points").and_then(Value::as_array).ok_or("it has no outline")?;
    let pts: Vec<[f64; 2]> = arr
        .iter()
        .take(MAX_POINTS)
        .filter_map(|p| {
            let p = p.as_array()?;
            let x = p.first()?.as_f64()?;
            let y = p.get(1)?.as_f64()?;
            (x.is_finite() && y.is_finite()).then_some([x.clamp(-MAX_LEN, MAX_LEN), y.clamp(-MAX_LEN, MAX_LEN)])
        })
        .collect();
    if pts.len() < 3 { return Err("its outline needs three points or more".into()) }
    let n = pts.len();
    let given = v.get("bulges").and_then(Value::as_array);
    // Up to a full circle less a hair (a bulge of 1 is a half circle).
    let bulges: Vec<f64> = (0..n).map(|e| given.and_then(|b| b.get(e)).and_then(Value::as_f64).filter(|x| x.is_finite()).map_or(0.0, |x| x.clamp(-100.0, 100.0))).collect();
    let area: f64 = expand(&pts, &bulges).iter().zip(expand(&pts, &bulges).iter().cycle().skip(1)).map(|(a, b)| a[0] * b[1] - b[0] * a[1]).sum();
    if area >= 0.0 { return Ok((pts, bulges)) }
    // Turned round: point i is the old n-1-i, and edge i is the old edge n-2-i run backwards, so it bows the other way.
    let back: Vec<f64> = (0..n).map(|i| -bulges[(2 * n - 2 - i) % n]).collect();
    Ok((pts.into_iter().rev().collect(), back))
}

/// The arc an edge from `a` to `b` makes with `bulge`: centre, radius, start angle, the angle it turns through.
fn arc_of(a: [f64; 2], b: [f64; 2], bulge: f64) -> Option<([f64; 2], f64, f64, f64)> {
    if bulge.abs() < 1e-9 { return None }
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let c = dx.hypot(dy);
    if c < 1e-12 { return None }
    let sweep = 4.0 * bulge.atan();
    let r = c * (1.0 + bulge * bulge) / (4.0 * bulge);
    let s = bulge * c / 2.0;
    let (nx, ny) = (dy / c, -dx / c);
    let centre = [(a[0] + b[0]) / 2.0 - nx * (r - s), (a[1] + b[1]) / 2.0 - ny * (r - s)];
    Some((centre, r.abs(), (a[1] - centre[1]).atan2(a[0] - centre[0]), sweep))
}

/// An outline with its arcs made into short straight pieces, about one every 0.6 mm (4 to 256 an arc), for the mesh kernel.
fn expand(pts: &[[f64; 2]], bulges: &[f64]) -> Vec<[f64; 2]> {
    let mut out = Vec::with_capacity(pts.len());
    for (e, &a) in pts.iter().enumerate() {
        out.push(a);
        let b = pts[(e + 1) % pts.len()];
        let Some((c, r, start, sweep)) = arc_of(a, b, bulges.get(e).copied().unwrap_or(0.0)) else { continue };
        let pieces = ((sweep.abs() * r / 0.6).ceil() as usize).clamp(4, 256);
        for k in 1..pieces {
            let t = start + sweep * k as f64 / pieces as f64;
            out.push([c[0] + r * t.cos(), c[1] + r * t.sin()]);
        }
    }
    out
}
fn points(v: &Value) -> Result<Vec<[f64; 2]>, String> {
    let (pts, bulges) = outline(v)?;
    Ok(expand(&pts, &bulges))
}

/// How many flat sides a curve of radius `r` gets: about one every 0.6 mm, from 24 to 256, or the shape's own `sides`.
fn sides(v: &Value, r: f64) -> i32 {
    if let Some(n) = num(v, "sides") { return n.clamp(3.0, 512.0) as i32 }
    ((2.0 * PI * r / 0.6).ceil() as i32).clamp(24, 256)
}

/// The biggest mesh file a part may bring in, and the most triangles it may have.
const MAX_MESH_BYTES: usize = 64 << 20;
const MAX_MESH_TRIANGLES: usize = 2_000_000;

/// A mesh file (STL, binary or text, or 3MF) as corners and triangles, corners in the same place made one so the
/// kernel sees a closed solid.
pub fn read_mesh_file(name: &str, bytes: &[u8]) -> Result<(Vec<f64>, Vec<u64>), String> {
    if bytes.len() > MAX_MESH_BYTES { return Err("the file is too big (64 MB at most)".into()) }
    let mut corners: Vec<f64> = Vec::new();
    let mut tris: Vec<u64> = Vec::new();
    let mut seen: std::collections::HashMap<[i64; 3], u64> = std::collections::HashMap::new();
    let mut corner = |p: [f64; 3]| -> u64 {
        let key = p.map(|x| (x * 1e5).round() as i64);
        *seen.entry(key).or_insert_with(|| { corners.extend(p); (corners.len() / 3 - 1) as u64 })
    };
    let lower = name.to_ascii_lowercase();
    if lower.ends_with(".3mf") || bytes.starts_with(b"PK\x03\x04") {
        let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(|_| "the 3MF file could not be opened".to_owned())?;
        let mut xml = String::new();
        for i in 0..zip.len() {
            let mut f = zip.by_index(i).map_err(|e| e.to_string())?;
            if f.name().to_ascii_lowercase().ends_with(".model") {
                use std::io::Read;
                if f.size() as usize > MAX_MESH_BYTES * 4 { return Err("the 3MF file is too big".into()) }
                f.read_to_string(&mut xml).map_err(|e| e.to_string())?;
                break;
            }
        }
        if xml.is_empty() { return Err("the 3MF file has no model in it".into()) }
        let attr = |tag: &str, key: &str| -> Option<f64> {
            let at = tag.find(&format!(" {key}=\""))? + key.len() + 3;
            tag[at..].split('"').next()?.parse().ok()
        };
        // Each object's corners are numbered from 0, so its triangles are moved past the objects before it.
        let mut base: Vec<u64> = Vec::new();
        let mut mine: Vec<u64> = Vec::new();
        for piece in xml.split('<').skip(1) {
            if piece.starts_with("mesh") { base.clear() }
            if piece.starts_with("vertex ") {
                let p = [attr(piece, "x").unwrap_or(0.0), attr(piece, "y").unwrap_or(0.0), attr(piece, "z").unwrap_or(0.0)];
                base.push(corner(p));
            } else if piece.starts_with("triangle ") {
                for key in ["v1", "v2", "v3"] {
                    let i = attr(piece, key).ok_or("a triangle in the 3MF file has no corner")? as usize;
                    mine.push(*base.get(i).ok_or("a triangle in the 3MF file names a corner it does not have")?);
                }
                if mine.len() / 3 > MAX_MESH_TRIANGLES { return Err("the mesh has too many triangles (2 million at most)".into()) }
            }
        }
        tris = mine;
    } else if bytes.len() >= 84 && bytes.len() == 84 + 50 * u32::from_le_bytes([bytes[80], bytes[81], bytes[82], bytes[83]]) as usize {
        let n = (bytes.len() - 84) / 50;
        if n > MAX_MESH_TRIANGLES { return Err("the mesh has too many triangles (2 million at most)".into()) }
        for t in 0..n {
            let at = 84 + t * 50 + 12;
            for k in 0..3 {
                let f = |j: usize| f32::from_le_bytes(bytes[at + k * 12 + j * 4..at + k * 12 + j * 4 + 4].try_into().unwrap_or([0; 4])) as f64;
                tris.push(corner([f(0), f(1), f(2)]));
            }
        }
    } else {
        let text = std::str::from_utf8(bytes).map_err(|_| "the file is not an STL or 3MF file Model can read".to_owned())?;
        for line in text.lines() {
            let mut words = line.split_whitespace();
            if words.next() != Some("vertex") { continue }
            let p: Vec<f64> = words.take(3).filter_map(|w| w.parse().ok()).collect();
            if p.len() == 3 { tris.push(corner([p[0], p[1], p[2]])) }
            if tris.len() / 3 > MAX_MESH_TRIANGLES { return Err("the mesh has too many triangles (2 million at most)".into()) }
        }
        tris.truncate(tris.len() / 3 * 3);
    }
    // Triangles that lost a corner to a neighbour (too thin to be one) are left out.
    let tris: Vec<u64> = tris.chunks(3).filter(|t| t[0] != t[1] && t[1] != t[2] && t[0] != t[2]).flatten().copied().collect();
    if tris.is_empty() { return Err("the file has no triangles".into()) }
    Ok((corners, tris))
}

/// A solid a STEP file holds: its name there, its box in the file's own place, and its triangles as a closed solid (or
/// why it has none).
pub struct StepSolid { pub name: String, pub min: [f64; 3], pub max: [f64; 3], pub volume: f64, mesh: Result<Manifold, String> }

/// A STEP file's solids, meshed. The last few files stay read: a part is built again with every change to it, and
/// reading a machine of a few hundred solids takes seconds.
pub fn step_solids(bytes: &[u8]) -> Result<std::sync::Arc<Vec<StepSolid>>, String> {
    use std::hash::{Hash, Hasher};
    type Read = (u64, usize, std::sync::Arc<Vec<StepSolid>>);
    static READ: std::sync::Mutex<Vec<Read>> = std::sync::Mutex::new(Vec::new());
    const KEPT: usize = 6;
    let mut h = std::collections::hash_map::DefaultHasher::new();
    bytes.hash(&mut h);
    let key = h.finish();
    let read = || READ.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if let Some((_, _, s)) = read().iter().find(|(k, n, _)| *k == key && *n == bytes.len()) { return Ok(s.clone()) }
    let k = mobius_occt::kernel()?;
    let mut out = Vec::new();
    let mut triangles_so_far = 0;
    for (s, name) in step_file(k, bytes)? {
        let (min, max) = s.bounds()?;
        let size = (0..3).map(|i| max[i] - min[i]).fold(0.0, f64::max);
        let (positions, triangles, _) = s.mesh((size / 2000.0).clamp(0.004, 0.1))?;
        triangles_so_far += triangles.len() / 3;
        if triangles_so_far > MAX_MESH_TRIANGLES { return Err("the file has too much detail (2 million triangles at most)".into()) }
        let (corners, tris) = welded(&positions, &triangles);
        let tris: Vec<u64> = tris.chunks(3).filter(|t| t[0] != t[1] && t[1] != t[2] && t[0] != t[2]).flatten().copied().collect();
        let mesh = Manifold::from_mesh_f64(&corners, 3, &tris).map_err(|_| "it is not a closed solid in the file".to_owned());
        out.push(StepSolid { name, min, max, volume: s.volume()?, mesh });
    }
    let out = std::sync::Arc::new(out);
    let mut all = read();
    if all.len() >= KEPT { all.remove(0); }
    all.push((key, bytes.len(), out.clone()));
    Ok(out)
}

/// A STEP file's exact solids with their names.
fn step_file<'k>(k: &'k mobius_occt::Kernel, bytes: &[u8]) -> Result<Vec<(mobius_occt::Solid<'k>, String)>, String> {
    if bytes.len() > MAX_MESH_BYTES { return Err("the file is too big (64 MB at most)".into()) }
    if !bytes.windows(12).take(4096).any(|w| w == b"ISO-10303-21") { return Err("the file is not a STEP file".into()) }
    let solids = k.step_from(bytes)?.solids()?;
    if solids.is_empty() { return Err("the file has surfaces but no solid in it".into()) }
    Ok(solids)
}

/// The `solid` a STEP shape names (counted from 0), or none: every solid in the file.
fn step_which(v: &Value, count: usize) -> Result<std::ops::Range<usize>, String> {
    match v.get("solid").and_then(Value::as_u64) {
        None => Ok(0..count),
        Some(i) if (i as usize) < count => Ok(i as usize..i as usize + 1),
        Some(i) => Err(format!("its file has no solid number {i} (it has {count})")),
    }
}
/// A STEP file's solids for the window, before it makes shapes or components of them.
pub fn step_json(bytes: &[u8]) -> Result<Value, String> {
    let solids = step_solids(bytes)?;
    Ok(json!({ "ok": true, "solids": solids.iter().map(|s| json!({ "name": s.name, "min": s.min, "max": s.max, "volume": s.volume, "problem": s.mesh.as_ref().err() })).collect::<Vec<_>>() }))
}
fn step_bytes(v: &Value, load: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Vec<u8>, String> {
    let file = v.get("file").and_then(Value::as_str).ok_or("it names no file")?;
    load(file).ok_or_else(|| "its file is not in the part’s files".into())
}
/// How far to move a brought-in shape so it stands on the floor, centred.
fn to_floor(lo: [f64; 3], hi: [f64; 3]) -> [f64; 3] { [-(lo[0] + hi[0]) / 2.0, -(lo[1] + hi[1]) / 2.0, -lo[2]] }

/// A gear shape's numbers: `teeth`, `m` (its module), `h`, `slant` in degrees (`double`: a herringbone), `inside` for a
/// ring gear with its rim's radius in `r`, `pressure` and `play`.
struct Teeth { gear: crate::cad_gear::Gear, h: f64, slant: f64, double: bool, inside: bool, rim: f64 }
impl Teeth {
    fn of(v: &Value) -> Self {
        let gear = crate::cad_gear::Gear {
            teeth: num(v, "teeth").unwrap_or(20.0).clamp(5.0, 300.0) as u32, module: num(v, "m").unwrap_or(1.0).clamp(0.1, 50.0),
            pressure: num(v, "pressure").unwrap_or(20.0).clamp(10.0, 35.0), play: num(v, "play").unwrap_or(0.05).clamp(0.0, 2.0),
        };
        let least = gear.pitch() + 1.25 * gear.module + 0.5;
        Teeth { h: len(v, "h", 10.0), slant: num(v, "slant").unwrap_or(0.0).clamp(-45.0, 45.0), double: v.get("double").and_then(Value::as_bool) == Some(true), inside: v.get("inside").and_then(Value::as_bool) == Some(true), rim: num(v, "r").unwrap_or(0.0).clamp(least, MAX_LEN.max(least)), gear }
    }
    /// How far the teeth turn from the bottom to the top, in degrees.
    fn twist(&self) -> f64 { (self.h * self.slant.to_radians().tan() / self.gear.pitch()).to_degrees() }
}

/// Whether a box is rounded only at its four upright edges, as a case or a plate is: its top and bottom stay flat.
fn upright(v: &Value) -> bool { v.get("edges").and_then(Value::as_str) == Some("upright") }
/// How round a box's edges are: at most half its shortest side (its height does not matter to upright ones).
fn rounding(v: &Value, w: f64, d: f64, h: f64) -> f64 {
    let least = if upright(v) { w.min(d) } else { w.min(d).min(h) };
    num(v, "round").unwrap_or(0.0).clamp(0.0, (least / 2.0 - 0.001).max(0.0))
}
/// A rectangle with round corners as an outline and its bulges: a quarter of a circle at each corner.
fn rounded(w: f64, d: f64, r: f64) -> (Vec<[f64; 2]>, Vec<f64>) {
    let (x, y, quarter) = (w / 2.0, d / 2.0, (PI / 8.0).tan());
    (vec![[-x + r, -y], [x - r, -y], [x, -y + r], [x, y - r], [x - r, y], [-x + r, y], [-x, y - r], [-x, -y + r]], vec![0.0, quarter, 0.0, quarter, 0.0, quarter, 0.0, quarter])
}

/// One shape, its base centre at the origin, before it is turned and placed. `load` reads a file the part brought in.
fn solid(v: &Value, load: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Manifold, String> {
    let kind = v.get("kind").and_then(Value::as_str).unwrap_or("");
    let m = match kind {
        "box" => {
            let [w, d, h] = triple(v, "size", [20.0, 20.0, 20.0], 0.01, MAX_LEN);
            let round = rounding(v, w, d, h);
            if round > 0.005 && upright(v) {
                let (pts, bulges) = rounded(w, d, round);
                Manifold::extrude(&CrossSection::from_simple_polygon(&expand(&pts, &bulges)), h)
            } else if round > 0.005 {
                // Rounded: the hull of a ball in each corner.
                let ball = Manifold::sphere(round, sides(v, round).min(48));
                let (x, y) = (w / 2.0 - round, d / 2.0 - round);
                let corners: Vec<Manifold> = [(x, y), (-x, y), (x, -y), (-x, -y)]
                    .iter()
                    .flat_map(|&(cx, cy)| [ball.translate(cx, cy, round), ball.translate(cx, cy, h - round)])
                    .collect();
                Manifold::batch_hull(&corners)
            } else {
                Manifold::cube(w, d, h, false).translate(-w / 2.0, -d / 2.0, 0.0)
            }
        }
        "cylinder" => {
            let r = len(v, "r", 10.0);
            let r2 = num(v, "r2").map_or(r, |x| x.clamp(0.0, MAX_LEN));
            let h = len(v, "h", 20.0);
            let round = num(v, "round").unwrap_or(0.0).clamp(0.0, (r.min(r2).min(h / 2.0) - 0.001).max(0.0));
            if round > 0.005 {
                // Rounded: the hull of a ring at the bottom and one at the top, each as thick as the rounding.
                let ring = |radius: f64, z: f64| {
                    let tube = CrossSection::circle(round, sides(v, round).min(32)).translate(radius - round, 0.0);
                    Manifold::revolve(&tube, sides(v, radius), 360.0).translate(0.0, 0.0, z)
                };
                Manifold::batch_hull(&[ring(r, round), ring(r2, h - round)])
            } else {
                Manifold::cylinder(h, r, r2, sides(v, r.max(r2)), false)
            }
        }
        "sphere" => {
            let r = len(v, "r", 10.0);
            Manifold::sphere(r, sides(v, r)).translate(0.0, 0.0, r)
        }
        "torus" => {
            let r = len(v, "r", 15.0);
            let tube = len(v, "tube", 4.0).min(r);
            let ring = CrossSection::circle(tube, sides(v, tube).min(96)).translate(r, 0.0);
            Manifold::revolve(&ring, sides(v, r + tube), 360.0).translate(0.0, 0.0, tube)
        }
        "prism" => {
            let h = len(v, "h", 10.0);
            let body = Manifold::extrude(&CrossSection::from_simple_polygon(&points(v)?), h);
            // `down`: pulled the other way from where it sits (drawn on a face, into the part).
            if v.get("down").and_then(Value::as_bool) == Some(true) { body.translate(0.0, 0.0, -h) } else { body }
        }
        "gear" => {
            let g = Teeth::of(v);
            // A slice every few degrees of slant, so slanted teeth are smooth.
            let slices = (g.twist().abs() / 1.5).ceil().min(64.0) as i32;
            let up = |c: &CrossSection, h: f64, twist: f64| if twist.abs() < 1e-9 { Manifold::extrude(c, h) } else { Manifold::extrude_with_options(c, h, slices, twist, 1.0, 1.0) };
            let teeth = CrossSection::from_simple_polygon(&g.gear.outline(g.inside));
            let body = if g.double {
                // Two halves slanted opposite ways, meeting in the middle: the upper one is the lower one seen in a mirror.
                let half = up(&teeth, g.h / 2.0, g.twist() / 2.0);
                let mirrored = half.mirror([0.0, 0.0, 1.0]).translate(0.0, 0.0, g.h);
                half.union(&mirrored)
            } else { up(&teeth, g.h, g.twist()) };
            if g.inside { Manifold::cylinder(g.h, g.rim, g.rim, sides(v, g.rim), false).difference(&body) } else { body }
        }
        "turned" => {
            let outline: Vec<[f64; 2]> = points(v)?.into_iter().map(|[r, z]| [r.max(0.0), z]).collect();
            let r = outline.iter().map(|p| p[0]).fold(1.0, f64::max);
            Manifold::revolve(&CrossSection::from_simple_polygon(&outline), sides(v, r), 360.0)
        }
        "mesh" => {
            let file = v.get("file").and_then(Value::as_str).ok_or("it names no file")?;
            let bytes = load(file).ok_or("its file is not in the part’s files")?;
            let (corners, tris) = read_mesh_file(file, &bytes)?;
            let m = Manifold::from_mesh_f64(&corners, 3, &tris).map_err(|_| "its mesh is not a closed solid, so it cannot be joined or cut (repair it in a slicer first)".to_owned())?;
            let k = num(v, "scale").unwrap_or(1.0).clamp(0.001, 1000.0);
            let m = if (k - 1.0).abs() > 1e-9 { m.scale(k, k, k) } else { m };
            let (lo, hi) = m.bounding_box().map_or(([0.0; 3], [0.0; 3]), |b| (b.min(), b.max()));
            let [x, y, z] = to_floor(lo, hi);
            m.translate(x, y, z)
        }
        "step" => {
            let all = step_solids(&step_bytes(v, load)?)?;
            let chosen = &all[step_which(v, all.len())?];
            let mut solids = Vec::new();
            for s in chosen { solids.push(s.mesh.clone()?) }
            let (lo, hi) = chosen.iter().fold(([f64::MAX; 3], [f64::MIN; 3]), |(lo, hi), s| ([0, 1, 2].map(|i| lo[i].min(s.min[i])), [0, 1, 2].map(|i| hi[i].max(s.max[i]))));
            let [x, y, z] = to_floor(lo, hi);
            Manifold::batch_union(&solids).translate(x, y, z)
        }
        k if is_finish(k) => return Err(mobius_occt::kernel().err().unwrap_or_else(|| mobius_occt::MISSING.into())),
        "" => return Err("it has no kind".into()),
        other => return Err(format!("“{other}” is not a shape Model knows")),
    };
    if m.is_empty() { return Err("its sizes make nothing".into()) }
    let [rx, ry, rz] = triple(v, "turn", [0.0; 3], -3600.0, 3600.0);
    let [x, y, z] = triple(v, "at", [0.0; 3], -MAX_LEN, MAX_LEN);
    let turned = if rx != 0.0 || ry != 0.0 || rz != 0.0 { m.rotate(rx, ry, rz) } else { m };
    Ok(turned.translate(x, y, z))
}

/// The most copies one shape may make by repeating and mirroring.
pub const MAX_COPIES: usize = 400;

/// A shape's copies, made after it is placed: repeated in a row (`repeat` {count, step [x, y, z]}), round the z axis
/// (`around` {count, angle}: the whole circle when the angle is 360, otherwise spread from 0 to it), then mirrored
/// across the planes through the middle (`mirror` ["x"] across x = 0, ["y"] across y = 0, or both).
fn copies(v: &Value, one: Manifold) -> Manifold {
    let mut row = vec![one];
    if let Some(rep) = v.get("repeat") {
        let count = rep.get("count").and_then(Value::as_u64).unwrap_or(1).clamp(1, 100) as usize;
        let [dx, dy, dz] = triple(rep, "step", [10.0, 0.0, 0.0], -MAX_LEN, MAX_LEN);
        let first = row[0].clone();
        row = (0..count).map(|i| first.translate(dx * i as f64, dy * i as f64, dz * i as f64)).collect();
    }
    let mut ring = row.clone();
    if let Some(around) = v.get("around") {
        let count = around.get("count").and_then(Value::as_u64).unwrap_or(1).clamp(1, 100) as usize;
        let angle = num(around, "angle").unwrap_or(360.0).clamp(-360.0, 360.0);
        let step = if (angle.abs() - 360.0).abs() < 1e-9 { angle / count as f64 } else { angle / (count.max(2) - 1) as f64 };
        ring = (0..count).flat_map(|k| row.iter().map(move |m| m.rotate(0.0, 0.0, step * k as f64))).take(MAX_COPIES).collect();
    }
    let mut all = ring;
    let planes = v.get("mirror").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect::<Vec<_>>()).unwrap_or_default();
    for (axis, normal) in [("x", [1.0, 0.0, 0.0]), ("y", [0.0, 1.0, 0.0])] {
        if planes.contains(&axis) && all.len() * 2 <= MAX_COPIES {
            let mirrored: Vec<Manifold> = all.iter().map(|m| m.mirror(normal)).collect();
            all.extend(mirrored);
        }
    }
    if all.len() == 1 { all.pop().unwrap_or_else(Manifold::empty) } else { Manifold::batch_union(&all) }
}

/// The part built from its file's text: its shapes in order, each joined, cut away or kept.
pub fn build(text: &str) -> Result<Built, String> {
    build_with(text, &|_| None)
}

/// The part built, reading the mesh files it brought in with `load` (given the shape's `file`).
pub fn build_with(text: &str, load: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Built, String> {
    let part: Value = serde_json::from_str(text).map_err(|e| format!("the part could not be read: {e}"))?;
    build_value(&part, load, None)
}

/// The part as the view shows it: with its `section` cut away, when it has one (only to look at: it is exported whole).
pub fn build_view(text: &str, load: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Built, String> {
    let part: Value = serde_json::from_str(text).map_err(|e| format!("the part could not be read: {e}"))?;
    let section = Section::of(&part);
    build_value(&part, load, section.as_ref())
}

/// The corner a section takes away: right of `x`, in front of `y` and above `z`, as many of them as are given.
struct Section { x: Option<f64>, y: Option<f64>, z: Option<f64> }
impl Section {
    fn of(part: &Value) -> Option<Self> {
        let s = part.get("section")?;
        let at = |key: &str| num(s, key).map(|v| v.clamp(-MAX_LEN * 2.0, MAX_LEN * 2.0));
        let s = Section { x: at("x"), y: at("y"), z: at("z") };
        (s.x.is_some() || s.y.is_some() || s.z.is_some()).then_some(s)
    }
    fn cut(&self, m: &Manifold) -> Manifold {
        const FAR: f64 = MAX_LEN * 4.0;
        let (x0, y1, z0) = (self.x.unwrap_or(-FAR), self.y.unwrap_or(FAR), self.z.unwrap_or(-FAR));
        m.difference(&Manifold::cube(FAR - x0, y1 + FAR, FAR - z0, false).translate(x0, -FAR, z0))
    }
}

/// The part's shapes by the component each is in (`in`): the ones in none first, then each component in its order.
fn grouped(part: &Value) -> Result<Vec<(Option<&Value>, Vec<&Value>)>, String> {
    let shapes: Vec<&Value> = part.get("shapes").and_then(Value::as_array).ok_or("the part has no shapes list")?.iter().take(MAX_SHAPES).collect();
    let components: Vec<&Value> = part.get("components").and_then(Value::as_array).map(|a| a.iter().take(MAX_COMPONENTS).collect()).unwrap_or_default();
    let id = |v: &Value| v.get("id").and_then(Value::as_str).map(str::to_owned);
    let known: Vec<Option<String>> = components.iter().map(|c| id(c)).collect();
    let home = |s: &Value| s.get("in").and_then(Value::as_str).and_then(|i| known.iter().position(|k| k.as_deref() == Some(i)));
    let mut out = vec![(None, shapes.iter().copied().filter(|s| home(s).is_none()).collect::<Vec<_>>())];
    for (i, c) in components.iter().enumerate() {
        // `like`: the same shapes as another component's, put somewhere else.
        let from = c.get("like").and_then(Value::as_str).and_then(|l| known.iter().position(|k| k.as_deref() == Some(l))).unwrap_or(i);
        out.push((Some(*c), shapes.iter().copied().filter(|s| home(s) == Some(from)).collect()));
    }
    Ok(out)
}
/// The most components an assembly may have.
pub const MAX_COMPONENTS: usize = 200;

fn hidden(v: &Value) -> bool { v.get("hidden").and_then(Value::as_bool) == Some(true) }
fn finished(shapes: &[&Value]) -> bool { shapes.iter().any(|v| !hidden(v) && v.get("kind").and_then(Value::as_str).is_some_and(is_finish)) }

/// Shapes joined, cut away or kept in order, and the ones left out with why.
fn body_of(shapes: &[&Value], load: &dyn Fn(&str) -> Option<Vec<u8>>) -> (Manifold, Vec<(String, String)>) {
    let mut body = Manifold::empty();
    let mut problems = Vec::new();
    for shape in shapes {
        if hidden(shape) { continue }
        match solid(shape, load).map(|m| copies(shape, m)) {
            Ok(m) => {
                body = match shape.get("op").and_then(Value::as_str).unwrap_or("add") {
                    "cut" => body.difference(&m),
                    "keep" => body.intersection(&m),
                    _ => body.union(&m),
                };
            }
            Err(why) => problems.push((shape_id(shape), why)),
        }
    }
    (body, problems)
}
fn shape_id(v: &Value) -> String { v.get("id").and_then(Value::as_str).unwrap_or("").chars().take(40).collect() }

/// A component put in its place: turned about x, y and z, then moved.
fn placed(m: Manifold, c: &Value) -> Manifold {
    let [rx, ry, rz] = triple(c, "turn", [0.0; 3], -3600.0, 3600.0);
    let [x, y, z] = triple(c, "at", [0.0; 3], -MAX_LEN, MAX_LEN);
    let m = if rx != 0.0 || ry != 0.0 || rz != 0.0 { m.rotate(rx, ry, rz) } else { m };
    if x != 0.0 || y != 0.0 || z != 0.0 { m.translate(x, y, z) } else { m }
}

fn build_value(part: &Value, load: &dyn Fn(&str) -> Option<Vec<u8>>, section: Option<&Section>) -> Result<Built, String> {
    let groups = grouped(part)?;
    if groups.len() == 1 {
        let shapes = &groups[0].1;
        // Rounding, bevelling and hollowing are the exact kernel's: with any of them, the part is made there and meshed.
        if finished(shapes) && let Ok(k) = mobius_occt::kernel() {
            let whole = built_exact(&Exact::new(k, load), shapes)?;
            let Some(s) = section else { return Ok(whole) };
            let (cut, problems) = (as_manifold(&whole).map(|m| s.cut(&m)), whole.problems.clone());
            return match cut { Some(m) => meshed(&m, problems), None => Ok(whole) };
        }
        let (body, problems) = body_of(shapes, load);
        return meshed(&section.map_or_else(|| body.clone(), |s| s.cut(&body)), problems);
    }
    // An assembly: each component is a solid of its own, so its cuts take nothing from the others.
    let mut all = Built { positions: Vec::new(), triangles: Vec::new(), volume: 0.0, min: [f64::MAX; 3], max: [f64::MIN; 3], problems: Vec::new(), pieces: 0, components: Vec::new() };
    let mut made: std::collections::HashMap<String, Manifold> = std::collections::HashMap::new();
    for (c, shapes) in &groups {
        if shapes.is_empty() || c.is_some_and(hidden) { continue }
        let key = c.and_then(|c| c.get("like").or(c.get("id"))).and_then(Value::as_str).unwrap_or("").to_owned();
        let body = match made.get(&key) {
            Some(m) => m.clone(),
            None => {
                let (body, problems) = match finished(shapes).then(mobius_occt::kernel) {
                    Some(Ok(k)) => { let b = built_exact(&Exact::new(k, load), shapes)?; (as_manifold(&b).unwrap_or_else(Manifold::empty), b.problems) }
                    _ => body_of(shapes, load),
                };
                all.problems.extend(problems);
                made.insert(key, body.clone());
                body
            }
        };
        let body = c.map_or_else(|| body.clone(), |c| placed(body.clone(), c));
        // Shafts, gears and bolts are left whole in a section, as a draughtsman leaves them.
        let whole = c.and_then(|c| c.get("whole")).and_then(Value::as_bool) == Some(true);
        let body = match section { Some(s) if !whole => s.cut(&body), _ => body };
        let one = meshed(&body, Vec::new())?;
        if one.triangles.is_empty() { continue }
        let from = (all.positions.len() / 3) as u32;
        all.components.push(Component { id: c.and_then(|c| c.get("id")).and_then(Value::as_str).unwrap_or("").to_owned(), first: all.triangles.len() / 3, count: one.triangles.len() / 3, volume: one.volume, min: one.min, max: one.max });
        all.positions.extend(one.positions);
        all.triangles.extend(one.triangles.iter().map(|i| i + from));
        all.volume += one.volume;
        all.pieces += one.pieces;
        for k in 0..3 { all.min[k] = all.min[k].min(one.min[k]); all.max[k] = all.max[k].max(one.max[k]); }
    }
    if all.triangles.is_empty() { (all.min, all.max) = ([0.0; 3], [0.0; 3]) }
    Ok(all)
}

/// How much of two built parts is in the same place, in mm³.
#[cfg(test)]
pub fn overlap(a: &Built, b: &Built) -> f64 {
    match (as_manifold(a), as_manifold(b)) { (Some(a), Some(b)) => a.intersection(&b).volume(), _ => f64::NAN }
}

/// A solid's triangles, size and pieces.
fn meshed(body: &Manifold, problems: Vec<(String, String)>) -> Result<Built, String> {
    body.status().map_err(|e| format!("the part could not be built: {e:?}"))?;
    let (props, n, tris) = body.to_mesh_f64();
    let n = n.max(3);
    let mut positions = Vec::with_capacity(props.len() / n * 3);
    for v in props.chunks(n) { positions.extend(v.iter().take(3).map(|&x| x as f32)) }
    let triangles = tris.iter().map(|&i| i as u32).collect();
    let (min, max) = body.bounding_box().map_or(([0.0; 3], [0.0; 3]), |b| (b.min(), b.max()));
    let pieces = if body.is_empty() { 0 } else { body.decompose().len() };
    Ok(Built { positions, triangles, volume: body.volume(), min, max, problems, pieces, components: Vec::new() })
}

/// A meshed part as one closed solid again, corners in the same place made one; none when it is not closed.
fn as_manifold(b: &Built) -> Option<Manifold> {
    let (corners, welded) = welded(&b.positions, &b.triangles);
    Manifold::from_mesh_f64(&corners, 3, &welded).ok()
}
fn welded(positions: &[f32], triangles: &[u32]) -> (Vec<f64>, Vec<u64>) {
    let mut seen: std::collections::HashMap<[i64; 3], u64> = std::collections::HashMap::new();
    let mut corners: Vec<f64> = Vec::new();
    let tris = triangles.iter().map(|&i| {
        let p = [0, 1, 2].map(|k| f64::from(positions[i as usize * 3 + k]));
        *seen.entry(p.map(|x| (x * 1e4).round() as i64)).or_insert_with(|| { corners.extend(p); (corners.len() / 3 - 1) as u64 })
    }).collect();
    (corners, tris)
}

fn le_bytes(values: &[f32]) -> Vec<u8> { values.iter().flat_map(|v| v.to_le_bytes()).collect() }

/// The built part as the window wants it: corners and triangles as little-endian bytes in base64.
pub fn mesh_json(built: &Built) -> Value {
    let tris: Vec<u8> = built.triangles.iter().flat_map(|v| v.to_le_bytes()).collect();
    json!({
        "positions": crate::photos::base64_encode(&le_bytes(&built.positions)),
        "triangles": crate::photos::base64_encode(&tris),
        "volume": (built.volume * 100.0).round() / 100.0,
        "min": built.min, "max": built.max,
        "pieces": built.pieces,
        "overhang": (print_areas(built).0 * 10.0).round() / 10.0,
        "base": (print_areas(built).1 * 10.0).round() / 10.0,
        "problems": built.problems.iter().map(|(id, why)| json!({ "id": id, "problem": why })).collect::<Vec<_>>(),
        "components": built.components.iter().map(|c| json!({ "id": c.id, "first": c.first, "count": c.count, "volume": (c.volume * 100.0).round() / 100.0, "min": c.min, "max": c.max })).collect::<Vec<_>>(),
    })
}

fn corner(b: &Built, i: u32) -> [f32; 3] {
    let i = i as usize * 3;
    [b.positions[i], b.positions[i + 1], b.positions[i + 2]]
}
fn normal(a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> [f32; 3] {
    let u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let l = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
    if l > 0.0 { [n[0] / l, n[1] / l, n[2] / l] } else { [0.0, 0.0, 1.0] }
}

/// Binary STL, millimetres.
pub fn stl(b: &Built, name: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(84 + b.triangles.len() / 3 * 50);
    let mut head = format!("Mobius Model: {name}").into_bytes();
    head.resize(80, b' ');
    out.extend(head);
    out.extend(((b.triangles.len() / 3) as u32).to_le_bytes());
    for t in b.triangles.chunks(3) {
        let (p, q, r) = (corner(b, t[0]), corner(b, t[1]), corner(b, t[2]));
        for v in [normal(p, q, r), p, q, r] { for x in v { out.extend(x.to_le_bytes()) } }
        out.extend([0, 0]);
    }
    out
}

/// Wavefront OBJ, millimetres.
pub fn obj(b: &Built, name: &str) -> Vec<u8> {
    let mut out = format!("# Mobius Model: {name}\no {}\n", name.replace(['\n', '\r'], " "));
    for v in b.positions.chunks(3) { out.push_str(&format!("v {} {} {}\n", v[0], v[1], v[2])) }
    for t in b.triangles.chunks(3) { out.push_str(&format!("f {} {} {}\n", t[0] + 1, t[1] + 1, t[2] + 1)) }
    out.into_bytes()
}

/// One thing to print: a part of one piece, or one of an assembly's components.
pub struct Print {
    /// The components it stands for: the first, and those that are the same again. None in a part of one piece.
    pub ids: Vec<String>,
    pub name: String,
    /// Lying as it is printed, on z 0 and in the middle.
    pub built: Built,
}

/// What there is to print. A part of one piece is as it was drawn. An assembly's components come each by itself, once
/// for all that are `like` it, turned over where that needs less support; those only there to see the fit (`fit`) and
/// hidden ones are left out.
pub fn prints(text: &str, load: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Vec<Print>, String> {
    let part: Value = serde_json::from_str(text).map_err(|e| format!("the part could not be read: {e}"))?;
    let whole = build_value(&without_fit(part.clone()), load, None)?;
    if grouped(&part)?.len() == 1 { return Ok(vec![Print { ids: Vec::new(), name: String::new(), built: whole }]) }
    let listed = part.get("components").and_then(Value::as_array);
    let about = |id: &str, key: &str| listed.and_then(|l| l.iter().find(|c| c.get("id").and_then(Value::as_str) == Some(id))).and_then(|c| c.get(key)).and_then(Value::as_str).map(str::to_owned);
    let mut out: Vec<(String, Print)> = Vec::new();
    for c in &whole.components {
        let root = about(&c.id, "like").unwrap_or_else(|| c.id.clone());
        if let Some((_, p)) = out.iter_mut().find(|(r, _)| *r == root) { p.ids.push(c.id.clone()); continue }
        let problems = if out.is_empty() { whole.problems.clone() } else { Vec::new() };
        out.push((root, Print { ids: vec![c.id.clone()], name: about(&c.id, "name").unwrap_or_default(), built: laid(&whole, c, problems) }));
    }
    if out.is_empty() { return Err("there is nothing to print: every component is hidden or only there to see the fit".into()) }
    Ok(out.into_iter().map(|(_, p)| p).collect())
}
/// The part without the components that are only there to see the fit.
fn without_fit(mut part: Value) -> Value {
    for c in part.get_mut("components").and_then(Value::as_array_mut).into_iter().flatten() {
        if c.get("fit").and_then(Value::as_bool) == Some(true) { c["hidden"] = json!(true); }
    }
    part
}
/// A component by itself, on the floor: as it stands in the assembly, or on another side where that hangs over less.
fn laid(b: &Built, c: &Component, problems: Vec<(String, String)>) -> Built {
    // Which way each axis goes: as it is, over, and on each of its four sides.
    const SIDES: [[[f32; 3]; 3]; 6] = [
        [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]], [[1.0, 0.0, 0.0], [0.0, -1.0, 0.0], [0.0, 0.0, -1.0]],
        [[1.0, 0.0, 0.0], [0.0, 0.0, -1.0], [0.0, 1.0, 0.0]], [[1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, -1.0, 0.0]],
        [[0.0, 0.0, -1.0], [0.0, 1.0, 0.0], [1.0, 0.0, 0.0]], [[0.0, 0.0, 1.0], [0.0, 1.0, 0.0], [-1.0, 0.0, 0.0]],
    ];
    let own = &b.triangles[c.first * 3..(c.first + c.count) * 3];
    let from = own.iter().min().copied().unwrap_or(0);
    let to = own.iter().max().map_or(from, |m| m + 1);
    let triangles: Vec<u32> = own.iter().map(|i| i - from).collect();
    let stood = |m: &[[f32; 3]; 3]| {
        let mut positions: Vec<f32> = b.positions[from as usize * 3..to as usize * 3].chunks(3).flat_map(|p| [0, 1, 2].map(|k| m[k][0] * p[0] + m[k][1] * p[1] + m[k][2] * p[2])).collect();
        let (mut lo, mut hi) = ([f32::MAX; 3], [f32::MIN; 3]);
        for p in positions.chunks(3) { for k in 0..3 { lo[k] = lo[k].min(p[k]); hi[k] = hi[k].max(p[k]); } }
        let by = [(lo[0] + hi[0]) / 2.0, (lo[1] + hi[1]) / 2.0, lo[2]];
        for p in positions.chunks_mut(3) { for k in 0..3 { p[k] -= by[k]; } }
        Built { positions, triangles: triangles.clone(), volume: c.volume, min: [0, 1, 2].map(|k| f64::from(lo[k] - by[k])), max: [0, 1, 2].map(|k| f64::from(hi[k] - by[k])), problems: Vec::new(), pieces: 1, components: Vec::new() }
    };
    // Hardly standing on anything is as bad as a good deal of support.
    let cost = |b: &Built| { let (over, base) = print_areas(b); over + if base < 10.0 { 500.0 } else { 0.0 } };
    let mut best = stood(&SIDES[0]);
    let mut least = cost(&best);
    for m in &SIDES[1..] {
        if least < 5.0 { break }
        let next = stood(m);
        let costs = cost(&next);
        if costs < least - 5.0 { (best, least) = (next, costs) }
    }
    best.problems = problems;
    best.pieces = as_manifold(&best).map_or(1, |m| m.decompose().len().max(1));
    best
}

/// 3MF, which slicers open with its units: a zip of the model's XML and the two files that say what it is.
pub fn three_mf(b: &Built, name: &str) -> Result<Vec<u8>, String> { three_mf_of(&[(b, name, 1)], name) }

/// Several things in one 3MF, each an object with its name and as many of it as there are, side by side on the plate.
pub fn three_mf_plate(prints: &[Print], name: &str) -> Result<Vec<u8>, String> {
    three_mf_of(&prints.iter().map(|p| (&p.built, if p.name.is_empty() { name } else { p.name.as_str() }, p.ids.len().max(1))).collect::<Vec<_>>(), name)
}

fn three_mf_of(things: &[(&Built, &str, usize)], name: &str) -> Result<Vec<u8>, String> {
    let written = |t: &str| t.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;");
    let b_size: usize = things.iter().map(|(b, _, _)| b.positions.len() + b.triangles.len()).sum();
    let mut model = String::with_capacity(b_size * 12 + 600);
    let title = written(name);
    model.push_str("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<model unit=\"millimeter\" xml:lang=\"en-US\" xmlns=\"http://schemas.microsoft.com/3dmanufacturing/core/2015/02\">\n");
    model.push_str(&format!(" <metadata name=\"Title\">{title}</metadata>\n <metadata name=\"Application\">Mobius Model</metadata>\n <resources>\n"));
    for (i, (b, name, _)) in things.iter().enumerate() {
        model.push_str(&format!("  <object id=\"{}\" type=\"model\" name=\"{}\">\n   <mesh>\n    <vertices>\n", i + 1, written(name)));
        for v in b.positions.chunks(3) { model.push_str(&format!("     <vertex x=\"{}\" y=\"{}\" z=\"{}\"/>\n", v[0], v[1], v[2])) }
        model.push_str("    </vertices>\n    <triangles>\n");
        for t in b.triangles.chunks(3) { model.push_str(&format!("     <triangle v1=\"{}\" v2=\"{}\" v3=\"{}\"/>\n", t[0], t[1], t[2])) }
        model.push_str("    </triangles>\n   </mesh>\n  </object>\n");
    }
    model.push_str(" </resources>\n <build>\n");
    for (i, [x, y]) in side_by_side(things) {
        if x == 0.0 && y == 0.0 { model.push_str(&format!("  <item objectid=\"{}\"/>\n", i + 1)) } else { model.push_str(&format!("  <item objectid=\"{}\" transform=\"1 0 0 0 1 0 0 0 1 {x:.3} {y:.3} 0\"/>\n", i + 1)) }
    }
    model.push_str(" </build>\n</model>\n");
    let types = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"model\" ContentType=\"application/vnd.ms-package.3dmanufacturing-3dmodel+xml\"/></Types>\n";
    let rels = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Target=\"/3D/3dmodel.model\" Id=\"rel0\" Type=\"http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel\"/></Relationships>\n";
    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (path, body) in [("[Content_Types].xml", types.as_bytes()), ("_rels/.rels", rels.as_bytes()), ("3D/3dmodel.model", model.as_bytes())] {
        zip.start_file(path, opts).map_err(|e| e.to_string())?;
        zip.write_all(body).map_err(|e| e.to_string())?;
    }
    Ok(zip.finish().map_err(|e| e.to_string())?.into_inner())
}

/// Where each thing goes on the plate, every copy of it: in rows about as long as they are deep, the deepest first, 5 mm
/// between them. One thing alone stays where it is.
fn side_by_side(things: &[(&Built, &str, usize)]) -> Vec<(usize, [f64; 2])> {
    const GAP: f64 = 5.0;
    let mut all: Vec<usize> = things.iter().enumerate().flat_map(|(i, t)| std::iter::repeat_n(i, t.2)).collect();
    if all.len() < 2 { return all.into_iter().map(|i| (i, [0.0; 2])).collect() }
    let size = |i: usize, k: usize| things[i].0.max[k] - things[i].0.min[k];
    all.sort_by(|a, b| size(*b, 1).total_cmp(&size(*a, 1)));
    let area: f64 = all.iter().map(|&i| (size(i, 0) + GAP) * (size(i, 1) + GAP)).sum();
    let long = all.iter().map(|&i| size(i, 0)).fold(area.sqrt() * 1.15, f64::max);
    let (mut x, mut y, mut deep) = (0.0, 0.0, 0.0f64);
    all.into_iter().map(|i| {
        let (w, d, min) = (size(i, 0), size(i, 1), things[i].0.min);
        if x > 0.0 && x + w > long + 1e-6 { x = 0.0; y += deep + GAP; deep = 0.0; }
        let at = [x - min[0], y - min[1]];
        x += w + GAP;
        deep = deep.max(d);
        (i, at)
    }).collect()
}

/// What a new part holds: nothing yet.
pub fn part_starter(_title: &str) -> String {
    "{\n  \"version\": 1,\n  \"shapes\": []\n}\n".to_owned()
}

// ---- Exact solids: the same part built on Open CASCADE (mobius-occt), for STEP. ----

/// The kernel and the part's files, for one build: each STEP file is read once however many shapes come from it.
struct Exact<'k, 'a> {
    k: &'k mobius_occt::Kernel,
    load: &'a dyn Fn(&str) -> Option<Vec<u8>>,
    files: std::cell::RefCell<std::collections::HashMap<String, StepRead<'k>>>,
    /// How often the kernel stopped on a shape. Once may be another part's doing, built at the same time; twice is not.
    stops: std::cell::RefCell<std::collections::HashMap<*const Value, i32>>,
}
type StepRead<'k> = std::rc::Rc<Vec<(mobius_occt::Solid<'k>, String)>>;
impl<'k, 'a> Exact<'k, 'a> {
    fn new(k: &'k mobius_occt::Kernel, load: &'a dyn Fn(&str) -> Option<Vec<u8>>) -> Self { Exact { k, load, files: Default::default(), stops: Default::default() } }
    fn file(&self, v: &Value) -> Result<StepRead<'k>, String> {
        let name = v.get("file").and_then(Value::as_str).unwrap_or("").to_owned();
        if let Some(f) = self.files.borrow().get(&name) { return Ok(f.clone()) }
        let read = std::rc::Rc::new(step_file(self.k, &step_bytes(v, self.load)?)?);
        self.files.borrow_mut().insert(name, read.clone());
        Ok(read)
    }
}

/// One shape as an exact solid, placed and turned as `solid` places it. Brought-in meshes have no exact form.
fn exact<'k>(e: &Exact<'k, '_>, v: &Value) -> Result<mobius_occt::Solid<'k>, String> {
    let k = e.k;
    let kind = v.get("kind").and_then(Value::as_str).unwrap_or("");
    let s = match kind {
        "box" => {
            let [w, d, h] = triple(v, "size", [20.0, 20.0, 20.0], 0.01, MAX_LEN);
            let round = rounding(v, w, d, h);
            if round > 0.005 && upright(v) { let (pts, bulges) = rounded(w, d, round); k.prism(&pts, &bulges, h)? } else {
                let b = k.cuboid(w, d, h)?;
                if round > 0.005 { b.fillet(round, &[])? } else { b }
            }
        }
        "cylinder" => {
            let r = len(v, "r", 10.0);
            let r2 = num(v, "r2").map_or(r, |x| x.clamp(0.0, MAX_LEN));
            let h = len(v, "h", 20.0);
            let few = num(v, "sides").filter(|n| *n < 24.0 && (r - r2).abs() < 1e-9).map(|n| n.clamp(3.0, 23.0) as usize);
            let c = match few {
                // A few flat sides (a hexagon, say) is what the shape asked for: a prism, as the mesh kernel makes it.
                Some(n) => k.prism(&(0..n).map(|i| { let a = 2.0 * PI * i as f64 / n as f64; [r * a.cos(), r * a.sin()] }).collect::<Vec<_>>(), &[], h)?,
                None => k.cylinder(r, r2, h)?,
            };
            let round = num(v, "round").unwrap_or(0.0).clamp(0.0, (r.min(r2).min(h / 2.0) - 0.001).max(0.0));
            if round > 0.005 { c.fillet(round, &[])? } else { c }
        }
        "sphere" => { let r = len(v, "r", 10.0); k.sphere(r)?.moved(0.0, 0.0, r)? }
        "torus" => {
            let r = len(v, "r", 15.0);
            let tube = len(v, "tube", 4.0).min(r);
            k.torus(r, tube)?.moved(0.0, 0.0, tube)?
        }
        "prism" => {
            let (pts, bulges) = outline(v)?;
            let h = len(v, "h", 10.0);
            let body = k.prism(&pts, &bulges, h)?;
            if v.get("down").and_then(Value::as_bool) == Some(true) { body.moved(0.0, 0.0, -h)? } else { body }
        }
        "turned" => { let (pts, bulges) = outline(v)?; k.revolve(&pts.into_iter().map(|[r, z]| [r.max(0.0), z]).collect::<Vec<_>>(), &bulges)? }
        "gear" => {
            let g = Teeth::of(v);
            if g.slant != 0.0 { return Err("slanted teeth have no exact form yet, so it is left out of STEP, drawings, rounding, bevels and hollowing".into()) }
            let teeth = k.prism(&g.gear.outline(g.inside), &[], g.h)?;
            if g.inside { k.cylinder(g.rim, g.rim, g.h)?.cut(&teeth)? } else { teeth }
        }
        "step" => {
            let all = e.file(v)?;
            let chosen: Vec<(&mobius_occt::Solid<'k>, &str)> = all[step_which(v, all.len())?].iter().map(|(s, n)| (s, n.as_str())).collect();
            let s = k.together(&chosen)?;
            let (lo, hi) = s.bounds()?;
            let [x, y, z] = to_floor(lo, hi);
            s.moved(x, y, z)?
        }
        "mesh" => return Err("a brought-in mesh has no exact form, so it is left out of STEP, rounding, bevels and hollowing".into()),
        "" => return Err("it has no kind".into()),
        other => return Err(format!("“{other}” is not a shape CAD knows")),
    };
    let [rx, ry, rz] = triple(v, "turn", [0.0; 3], -3600.0, 3600.0);
    let [x, y, z] = triple(v, "at", [0.0; 3], -MAX_LEN, MAX_LEN);
    let turned = if rx != 0.0 || ry != 0.0 || rz != 0.0 { s.turned(rx, ry, rz)? } else { s };
    turned.moved(x, y, z)
}

/// A shape's copies as `copies` makes them, joined into one solid.
fn exact_copies<'k>(v: &Value, one: mobius_occt::Solid<'k>) -> Result<mobius_occt::Solid<'k>, String> {
    let mut row = vec![one];
    if let Some(rep) = v.get("repeat") {
        let count = rep.get("count").and_then(Value::as_u64).unwrap_or(1).clamp(1, 100) as usize;
        let [dx, dy, dz] = triple(rep, "step", [10.0, 0.0, 0.0], -MAX_LEN, MAX_LEN);
        let mut more = Vec::new();
        for i in 1..count { more.push(row[0].moved(dx * i as f64, dy * i as f64, dz * i as f64)?) }
        row.extend(more);
    }
    let mut all = Vec::new();
    if let Some(around) = v.get("around") {
        let count = around.get("count").and_then(Value::as_u64).unwrap_or(1).clamp(1, 100) as usize;
        let angle = num(around, "angle").unwrap_or(360.0).clamp(-360.0, 360.0);
        let step = if (angle.abs() - 360.0).abs() < 1e-9 { angle / count as f64 } else { angle / (count.max(2) - 1) as f64 };
        for kth in 0..count { for m in &row { if all.len() < MAX_COPIES { all.push(m.turned(0.0, 0.0, step * kth as f64)?) } } }
    } else {
        all = row;
    }
    let planes = v.get("mirror").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect::<Vec<_>>()).unwrap_or_default();
    for (axis, normal) in [("x", [1.0, 0.0, 0.0]), ("y", [0.0, 1.0, 0.0])] {
        if planes.contains(&axis) && all.len() * 2 <= MAX_COPIES {
            let mut mirrored = Vec::new();
            for m in &all { mirrored.push(m.mirrored(normal)?) }
            all.extend(mirrored);
        }
    }
    let mut it = all.into_iter();
    let mut out = it.next().ok_or("it makes no copies")?;
    for m in it { out = out.join(&m)? }
    Ok(out)
}

/// The steps that finish the shapes above them: round edges, bevel edges, hollow out. Only the exact kernel makes them.
pub const FINISHES: [&str; 3] = ["fillet", "chamfer", "shell"];
fn is_finish(kind: &str) -> bool { FINISHES.contains(&kind) }

/// A finish applied to the body so far. Edges and faces are chosen by where they are (the top, the bottom, upright),
/// as CadQuery's selectors do, so a finish still finds its edges when a shape above it changes.
fn finish<'k>(body: &mobius_occt::Solid<'k>, v: &Value) -> Result<mobius_occt::Solid<'k>, String> {
    use mobius_occt::PieceKind;
    let (lo, hi) = body.bounds()?;
    let level = |z: f64, at: f64| (z - at).abs() < 1e-4 * (1.0 + at.abs());
    let kind = v.get("kind").and_then(Value::as_str).unwrap_or("");
    if kind == "shell" {
        let open = v.get("open").and_then(Value::as_str).unwrap_or("top");
        let (up, at) = match open { "top" => (1.0, hi[2]), "bottom" => (-1.0, lo[2]), other => return Err(format!("it can be open at the top or the bottom, not “{other}”")) };
        let faces: Vec<i32> = body.faces()?.iter().enumerate().filter(|(_, f)| f.kind == PieceKind::Straight && f.way[2] * up > 0.999 && level(f.middle[2], at)).map(|(i, _)| i as i32).collect();
        if faces.is_empty() { return Err(format!("the part has no flat {open} to leave open")) }
        let t = len(v, "t", 2.0);
        let hollow = body.shell(t, &faces).map_err(|_| format!("the walls could not be made {t} mm thick: try thinner walls, or hollow it before rounding"))?;
        if !hollow.valid() { return Err("hollowing after rounding does not hold together: put Hollow above the rounding".into()) }
        return Ok(hollow);
    }
    let which = v.get("edges").and_then(Value::as_str).unwrap_or("all");
    let edges: Vec<i32> = if which == "all" { Vec::new() } else {
        let pick = |e: &mobius_occt::Piece| match which {
            "top" => level(e.middle[2], hi[2]) && e.way[2].abs() < 1e-6,
            "bottom" => level(e.middle[2], lo[2]) && e.way[2].abs() < 1e-6,
            "upright" => e.kind == PieceKind::Straight && e.way[2].abs() > 0.999,
            _ => false,
        };
        if !["top", "bottom", "upright"].contains(&which) { return Err(format!("“{which}” is not a set of edges CAD knows (all, top, bottom, upright)")) }
        let chosen: Vec<i32> = body.edges()?.iter().enumerate().filter(|(_, e)| pick(e)).map(|(i, _)| i as i32).collect();
        if chosen.is_empty() { return Err(format!("the part has no {which} edges")) }
        chosen
    };
    match kind {
        "fillet" => { let r = len(v, "r", 1.0); body.fillet(r, &edges).map_err(|_| format!("the edges could not be rounded {r} mm: try less")) }
        _ => { let d = len(v, "d", 1.0); body.chamfer(d, &edges).map_err(|_| format!("the edges could not be bevelled {d} mm: try less")) }
    }
}

/// Shapes made on the exact kernel and meshed for the view, printing and export.
fn built_exact(e: &Exact<'_, '_>, shapes: &[&Value]) -> Result<Built, String> {
    let (body, problems) = exact_shapes(e, shapes)?;
    let body = body.ok_or_else(|| nothing(&problems))?;
    let (lo, hi) = body.bounds()?;
    let size = (0..3).map(|i| hi[i] - lo[i]).fold(1.0, f64::max);
    let (positions, triangles, _) = body.mesh((size / 2000.0).clamp(0.005, 0.1))?;
    let (corners, tris) = welded(&positions, &triangles);
    let pieces = Manifold::from_mesh_f64(&corners, 3, &tris).map_or(1, |m| m.decompose().len().max(1));
    Ok(Built { positions, triangles, volume: body.volume()?, min: lo, max: hi, problems, pieces, components: Vec::new() })
}
fn nothing(problems: &[(String, String)]) -> String {
    problems.first().map_or("the part has no shapes to make".to_owned(), |(_, why)| format!("nothing could be made: {why}"))
}

/// The part as exact solids (true circles, true roundings), and the shapes left out with why. An assembly's components
/// are made each on its own and stay solids of their own, named as they are in the part.
pub fn exact_part<'k>(k: &'k mobius_occt::Kernel, text: &str, load: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<(mobius_occt::Solid<'k>, Vec<(String, String)>), String> {
    let part: Value = serde_json::from_str(text).map_err(|e| format!("the part could not be read: {e}"))?;
    let e = Exact::new(k, load);
    // When the kernel stops on one component, those made before it are gone too: all are made again, without what it
    // stopped on.
    for _ in 0..3 {
        match exact_components(&e, &part) {
            Err(why) if why == mobius_occt::STOPPED => e.files.borrow_mut().clear(),
            made => return made,
        }
    }
    Err(mobius_occt::STOPPED.into())
}

#[allow(clippy::type_complexity)]
fn exact_components<'k>(e: &Exact<'k, '_>, part: &Value) -> Result<(mobius_occt::Solid<'k>, Vec<(String, String)>), String> {
    let mut all: Vec<(mobius_occt::Solid<'k>, String)> = Vec::new();
    let mut problems: Vec<(String, String)> = Vec::new();
    for (c, shapes) in grouped(part)? {
        if shapes.is_empty() || c.is_some_and(hidden) { continue }
        let (body, left_out) = exact_shapes(e, &shapes)?;
        for p in left_out { if !problems.contains(&p) { problems.push(p) } }
        let Some(mut body) = body else { continue };
        if let Some(c) = c {
            let [rx, ry, rz] = triple(c, "turn", [0.0; 3], -3600.0, 3600.0);
            let [x, y, z] = triple(c, "at", [0.0; 3], -MAX_LEN, MAX_LEN);
            if rx != 0.0 || ry != 0.0 || rz != 0.0 { body = body.turned(rx, ry, rz)? }
            if x != 0.0 || y != 0.0 || z != 0.0 { body = body.moved(x, y, z)? }
        }
        all.push((body, c.and_then(|c| c.get("name")).and_then(Value::as_str).unwrap_or("").to_owned()));
    }
    let body = match all.len() {
        0 => return Err(nothing(&problems)),
        1 if all[0].1.is_empty() => all.remove(0).0,
        _ => e.k.together(&all.iter().map(|(s, n)| (s, n.as_str())).collect::<Vec<_>>())?,
    };
    Ok((body, problems))
}

/// Shapes as one exact solid (none when nothing adds), and the ones left out with why. A shape the kernel stops on (it
/// runs in a program of its own) takes what was made so far with it: the rest is made again without that shape.
#[allow(clippy::type_complexity)]
fn exact_shapes<'k>(e: &Exact<'k, '_>, shapes: &[&Value]) -> Result<(Option<mobius_occt::Solid<'k>>, Vec<(String, String)>), String> {
    loop {
        match exact_shapes_but(e, shapes) {
            Ok(made) => return Ok(made),
            Err((shape, slow)) => {
                e.files.borrow_mut().clear();
                let mut stops = e.stops.borrow_mut();
                *stops.entry(shape).or_default() += if slow { 2 } else { 1 };
                if stops.values().sum::<i32>() > 12 { return Err(mobius_occt::STOPPED.into()) }
            }
        }
    }
}

/// [`exact_shapes`] without those the kernel stopped on twice; or the shape it stops on now, and whether that was after
/// so long that trying again is no use.
#[allow(clippy::type_complexity)]
fn exact_shapes_but<'k>(e: &Exact<'k, '_>, shapes: &[&Value]) -> Result<(Option<mobius_occt::Solid<'k>>, Vec<(String, String)>), (*const Value, bool)> {
    let mut body: Option<mobius_occt::Solid<'k>> = None;
    let mut problems = Vec::new();
    for &shape in shapes {
        let id = shape_id(shape);
        if hidden(shape) { continue }
        if e.stops.borrow().get(&std::ptr::from_ref(shape)).is_some_and(|&n| n >= 2) { problems.push((id, "CAD’s engine stopped working on it, so it is left out: try other sizes".into())); continue }
        let began = std::time::Instant::now();
        let stopped = |body: &Option<mobius_occt::Solid<'k>>, why: &str| (why == mobius_occt::STOPPED || body.as_ref().is_some_and(mobius_occt::Solid::gone)).then(|| (std::ptr::from_ref(shape), began.elapsed().as_secs() > 60));
        if shape.get("kind").and_then(Value::as_str).is_some_and(is_finish) {
            match body.as_ref().map(|b| finish(b, shape)) {
                Some(Ok(next)) => body = Some(next),
                Some(Err(why)) => match stopped(&body, &why) { Some(stop) => return Err(stop), None => problems.push((id, why)) },
                None => problems.push((id, "there is nothing above it to finish".into())),
            }
            continue;
        }
        let op = shape.get("op").and_then(Value::as_str).unwrap_or("add");
        let made = exact(e, shape).and_then(|m| exact_copies(shape, m)).and_then(|m| match (&body, op) {
            (None, "cut" | "keep") => Ok(None),
            (None, _) => Ok(Some(m)),
            (Some(b), "cut") => b.cut(&m).map(Some),
            (Some(b), "keep") => b.keep(&m).map(Some),
            (Some(b), _) => b.join(&m).map(Some),
        });
        match made {
            Ok(Some(next)) => body = Some(next),
            Ok(None) => {}
            Err(why) => match stopped(&body, &why) { Some(stop) => return Err(stop), None => problems.push((id, why)) },
        }
    }
    Ok((body, problems))
}

/// The views a drawing is made from: the way it looks, and the page's right. Front looks back along +y, top looks down,
/// right looks in from +x; the last is a view from above the front right corner.
pub const DRAWING_VIEWS: [(&str, [f64; 3], [f64; 3]); 4] = [
    ("front", [0.0, 1.0, 0.0], [1.0, 0.0, 0.0]),
    ("top", [0.0, 0.0, -1.0], [1.0, 0.0, 0.0]),
    ("right", [-1.0, 0.0, 0.0], [0.0, 1.0, 0.0]),
    ("iso", [-0.577_350_269_189_625_8, 0.577_350_269_189_625_8, -0.577_350_269_189_625_8], [0.707_106_781_186_547_6, 0.707_106_781_186_547_6, 0.0]),
];

/// Hidden lines that lie under seen ones (a bottom edge right below a top edge, seen from above) left out, as a draughtsman
/// would: drawn dashed under a solid line they only clutter it, and a DXF would hold both.
fn drop_covered(lines: Vec<(bool, Vec<[f64; 2]>)>, near: f64) -> Vec<(bool, Vec<[f64; 2]>)> {
    let seen: Vec<([f64; 2], [f64; 2])> = lines.iter().filter(|(h, _)| !h).flat_map(|(_, p)| p.windows(2).map(|w| (w[0], w[1]))).collect();
    let on_seen = |q: [f64; 2]| seen.iter().any(|&(a, b)| {
        let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
        let l2 = dx * dx + dy * dy;
        let t = if l2 > 0.0 { (((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2).clamp(0.0, 1.0) } else { 0.0 };
        (q[0] - a[0] - t * dx).hypot(q[1] - a[1] - t * dy) <= near
    });
    // Its ends and its middle on a seen line: the whole line is (lines meet only at their ends).
    let covered = |p: &[[f64; 2]]| {
        let mid = |a: [f64; 2], b: [f64; 2]| [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
        p.windows(2).all(|w| on_seen(w[0]) && on_seen(w[1]) && on_seen(mid(w[0], w[1])))
    };
    if seen.len() > 20_000 { return lines }
    lines.into_iter().filter(|(h, p)| !*h || !covered(p)).collect()
}

/// The part drawn from the front, top, right and above a corner, on CAD's exact kernel: each view's lines (seen, or
/// hidden behind the part) in mm on the page, with its box; the part's size; and the shapes left out.
pub fn drawing(text: &str, load: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Value, String> {
    let k = mobius_occt::kernel()?;
    let (body, problems) = exact_part(k, text, load)?;
    let (lo, hi) = body.bounds()?;
    let size = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
    let tolerance = (size.iter().fold(1.0, |a: f64, &b| a.max(b)) / 2000.0).clamp(0.002, 0.1);
    let r4 = |x: f64| (x * 1e4).round() / 1e4;
    let mut views = serde_json::Map::new();
    for (name, look, right) in DRAWING_VIEWS {
        let lines = drop_covered(body.drawing(look, right, tolerance)?, tolerance * 2.0 + 1e-6);
        let (mut min, mut max) = ([f64::MAX; 2], [f64::MIN; 2]);
        for p in lines.iter().flat_map(|(_, p)| p) { for i in 0..2 { min[i] = min[i].min(p[i]); max[i] = max[i].max(p[i]); } }
        if lines.is_empty() { (min, max) = ([0.0; 2], [0.0; 2]) }
        let lines: Vec<Value> = lines.into_iter().map(|(hidden, p)| json!({ "hidden": hidden, "points": p.iter().flat_map(|q| [r4(q[0]), r4(q[1])]).collect::<Vec<_>>() })).collect();
        views.insert(name.into(), json!({ "lines": lines, "min": min.map(r4), "max": max.map(r4) }));
    }
    Ok(json!({ "views": views, "size": size.map(r4), "problems": problems.iter().map(|(id, why)| json!({ "id": id, "problem": why })).collect::<Vec<_>>() }))
}

/// The stress check a part's file sets up in `stress`: `material` {`e`, `nu`, `yields`}, `held` and `loads` [{`at`,
/// `way`, `force`}], and in an assembly `of`, the component checked (one solid at a time; the first when left out).
fn stressed(text: &str, load: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<(mobius_stress::Answer, mobius_stress::Material), String> {
    use mobius_stress::{BRICKS, Body, Material, Place};
    let mut part: Value = serde_json::from_str(text).map_err(|e| format!("the part could not be read: {e}"))?;
    let setup = part.get("stress").cloned().ok_or("the part has no stress check set up")?;
    only_one(&mut part, &setup);
    let built = build_value(&part, load, None)?;
    let three = |v: &Value, key: &str| -> [f64; 3] { triple(v, key, [0.0; 3], -1e9, 1e9) };
    let places = |key: &str| -> Vec<Place> { setup.get(key).and_then(Value::as_array).map(|a| a.iter().take(50).map(|v| Place { at: three(v, "at"), way: three(v, "way"), force: three(v, "force") }).collect()).unwrap_or_default() };
    let number = |key: &str, lo: f64, hi: f64| setup.get("material").and_then(|m| num(m, key)).filter(|v| *v >= lo && *v <= hi).ok_or_else(|| format!("the stress check’s material has no {key} that makes sense"));
    let m = Material { e: number("e", 0.1, 2e6)?, nu: number("nu", 0.0, 0.49)?, yields: number("yields", 0.01, 1e5)? };
    let body = Body { positions: &built.positions, triangles: &built.triangles, volume: built.volume, min: built.min, max: built.max };
    Ok((mobius_stress::check(&body, m, &places("held"), &places("loads"), BRICKS)?, m))
}
/// The stress check for the window: the surface with each corner's stress (MPa) and move (mm), and what it comes to.
pub fn stress_json(text: &str, load: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Value, String> {
    let (a, m) = stressed(text, load)?;
    let tris: Vec<u8> = a.triangles.iter().flat_map(|v| v.to_le_bytes()).collect();
    let floats = |v: &[f32]| crate::photos::base64_encode(&le_bytes(v));
    Ok(json!({ "ok": true, "positions": floats(&a.positions), "triangles": crate::photos::base64_encode(&tris), "stress": floats(&a.stress), "moved": floats(&a.moved),
        "most": a.most, "mostAt": a.most_at, "furthest": a.furthest, "safety": m.yields / a.most.max(1e-12) }))
}
/// The same in a few numbers, for Mobius's own check of a part; nothing when none is set up.
pub fn stress_words(text: &str, load: &dyn Fn(&str) -> Option<Vec<u8>>) -> Option<Value> {
    serde_json::from_str::<Value>(text).ok()?.get("stress")?;
    Some(match stressed(text, load) {
        Ok((a, m)) => json!({ "highest_mpa": (a.most * 100.0).round() / 100.0, "at": a.most_at.map(|v| (v * 10.0).round() / 10.0), "yields_at_mpa": m.yields, "times_to_spare": (m.yields / a.most.max(1e-12) * 100.0).round() / 100.0, "moves_mm": (a.furthest * 1e4).round() / 1e4 }),
        Err(why) => json!({ "problem": why }),
    })
}

/// The one solid a part's shapes make, whole, whatever component is chosen to be worked on having been picked already.
pub(crate) fn whole(text: &str, load: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Manifold, String> {
    let part: Value = serde_json::from_str(text).map_err(|e| format!("the part could not be read: {e}"))?;
    as_manifold(&build_value(&part, load, None)?).ok_or_else(|| "the part has gaps in its surface, so it can’t be cut out".into())
}
/// In an assembly, only the component `setup` names in `of` (the first when left out) is worked on; the rest is hidden.
fn only_one(part: &mut Value, setup: &Value) {
    let Some(components) = part.get_mut("components").and_then(Value::as_array_mut) else { return };
    let id = |c: &Value| c.get("id").and_then(Value::as_str).map(str::to_owned);
    let of = setup.get("of").and_then(Value::as_str).map(str::to_owned).filter(|of| components.iter().any(|c| id(c).as_ref() == Some(of))).or_else(|| components.first().and_then(id));
    for c in components { c["hidden"] = json!(id(c) != of); }
}
/// The toolpaths a part's file sets up in `mill` (cad_mill.rs).
pub fn mill(text: &str, load: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<crate::cad_mill::Job, String> {
    let mut part: Value = serde_json::from_str(text).map_err(|e| format!("the part could not be read: {e}"))?;
    let setup = part.get("mill").cloned().ok_or("the part has no toolpaths set up: `mill` in its file")?;
    only_one(&mut part, &setup);
    crate::cad_mill::plan(whole(&part.to_string(), load)?, &setup)
}

/// The part as a STEP file (millimetres), for other CAD programs, on CAD's exact kernel.
pub fn step(text: &str, load: &dyn Fn(&str) -> Option<Vec<u8>>) -> Result<Vec<u8>, String> {
    let k = mobius_occt::kernel()?;
    let (body, _) = exact_part(k, text, load)?;
    body.step()
}

#[cfg(test)]
mod tests {
    /// Runs only where CAD's exact kernel is built (MOBIUS_OCCT names it).
    #[test]
    fn exact_parts_match_the_mesh_kernel_and_write_step() {
        let Ok(k) = mobius_occt::kernel() else { return };
        let holed = r#"{"version":1,"shapes":[{"id":"s1","kind":"box","size":[60,40,5]},{"id":"s2","kind":"cylinder","r":3,"h":5,"at":[-22,-12,0],"op":"cut","repeat":{"count":2,"step":[44,0,0]},"mirror":["y"]}]}"#;
        let (body, problems) = super::exact_part(k, holed, &|_| None).unwrap_or_else(|e| unreachable!("{e}"));
        assert!(problems.is_empty());
        let exact = body.volume().unwrap_or_default();
        assert!((exact - (60.0 * 40.0 * 5.0 - 4.0 * std::f64::consts::PI * 9.0 * 5.0)).abs() < 0.01, "{exact}");
        let meshed = super::build(holed).map(|b| b.volume).unwrap_or_default();
        assert!((exact - meshed).abs() / exact < 0.002, "{exact} vs {meshed}");
        // Rounded, turned and placed as the mesh kernel does it.
        let round = r#"{"shapes":[{"kind":"box","size":[20,20,20],"round":3,"at":[5,0,0],"turn":[0,0,45]},{"kind":"sphere","r":4,"at":[5,0,20]},{"kind":"mesh","id":"m","file":"x"}]}"#;
        let (b, problems) = super::exact_part(k, round, &|_| None).unwrap_or_else(|e| unreachable!("{e}"));
        assert_eq!(problems.len(), 1);
        let (lo, hi) = b.bounds().unwrap_or_default();
        assert!((lo[2]).abs() < 1e-3 && (hi[2] - 28.0).abs() < 1e-3, "{lo:?} {hi:?}");
        let step = super::step(holed, &|_| None).unwrap_or_default();
        assert!(step.starts_with(b"ISO-10303-21"));
    }

    use super::*;

    fn volume(text: &str) -> f64 { build(text).map(|b| b.volume).unwrap_or(-1.0) }

    /// A drawing: each view's lines and box, the hole hidden from the front and seen from the top.
    #[test]
    fn a_drawing_has_four_views_of_the_part() {
        let plate = r#"{"shapes":[{"kind":"box","size":[40,30,5]},{"kind":"cylinder","r":4,"h":5,"op":"cut"}]}"#;
        let Ok(_) = mobius_occt::kernel() else { assert_eq!(drawing(plate, &|_| None).err().as_deref(), Some(mobius_occt::MISSING)); return };
        let d = drawing(plate, &|_| None).unwrap_or_else(|e| unreachable!("{e}"));
        assert_eq!(d["size"], json!([40.0, 30.0, 5.0]));
        assert_eq!(d["views"]["front"]["min"], json!([-20.0, 0.0]));
        assert_eq!(d["views"]["front"]["max"], json!([20.0, 5.0]));
        assert_eq!(d["views"]["top"]["max"], json!([20.0, 15.0]));
        assert_eq!(d["views"]["right"]["max"], json!([15.0, 5.0]));
        let lines = |v: &str, hidden: bool| d["views"][v]["lines"].as_array().map_or(0, |l| l.iter().filter(|x| x["hidden"] == json!(hidden)).count());
        assert!(lines("front", true) >= 2 && lines("top", false) >= 5 && lines("iso", false) > 8);
        assert_eq!(lines("top", true), 0);
    }

    /// Finishes: hollowed open at the top, then the upright edges rounded and the top edges bevelled, on the exact
    /// kernel; without it they are named as left out and the rest is built.
    #[test]
    fn finishes_round_bevel_and_hollow_the_shapes_above() {
        let tray = r#"{"shapes":[{"id":"s1","kind":"box","size":[40,30,20]},{"id":"f1","kind":"shell","t":2},{"id":"f2","kind":"fillet","r":1,"edges":"upright"},{"id":"f3","kind":"chamfer","d":0.5,"edges":"top"}]}"#;
        let Ok(k) = mobius_occt::kernel() else {
            let b = build(tray).unwrap_or_else(|e| unreachable!("{e}"));
            assert_eq!(b.problems.iter().map(|(id, _)| id.as_str()).collect::<Vec<_>>(), ["f1", "f2", "f3"]);
            assert!((b.volume - 24000.0).abs() < 0.5);
            return;
        };
        let walls = 24000.0 - 36.0 * 26.0 * 18.0;
        let (hollow, problems) = exact_part(k, r#"{"shapes":[{"kind":"box","size":[40,30,20]},{"kind":"shell","t":2}]}"#, &|_| None).unwrap_or_else(|e| unreachable!("{e}"));
        assert!(problems.is_empty());
        assert!((hollow.volume().unwrap_or_default() - walls).abs() < 1e-6);
        let b = build(tray).unwrap_or_else(|e| unreachable!("{e}"));
        assert!(b.problems.is_empty(), "{:?}", b.problems);
        assert!(b.volume < walls && b.volume > walls - 200.0, "{}", b.volume);
        assert_eq!(b.pieces, 1);
        assert!((b.max[2] - 20.0).abs() < 1e-6);
        // The mesh holds the same amount as the exact solid.
        let mut v = 0.0;
        for t in b.triangles.chunks(3) {
            let [a, p, q] = [t[0], t[1], t[2]].map(|i| corner(&b, i).map(f64::from));
            v += (a[0] * (p[1] * q[2] - p[2] * q[1]) - a[1] * (p[0] * q[2] - p[2] * q[0]) + a[2] * (p[0] * q[1] - p[1] * q[0])) / 6.0;
        }
        assert!((v - b.volume).abs() / b.volume < 0.01, "{v} vs {}", b.volume);
        // Said plainly when it cannot be done.
        let b = build(r#"{"shapes":[{"id":"r","kind":"fillet","r":1},{"id":"s1","kind":"sphere"},{"id":"f","kind":"fillet","edges":"upright"},{"id":"g","kind":"shell","open":"sideways"}]}"#).unwrap_or_else(|e| unreachable!("{e}"));
        assert_eq!(b.problems.iter().map(|(id, _)| id.as_str()).collect::<Vec<_>>(), ["r", "f", "g"]);
        assert!(step(tray, &|_| None).is_ok_and(|s| s.starts_with(b"ISO-10303-21")));
    }

    /// An outline's arcs, drawn either way round, in both kernels: a square with a half circle out of one side.
    #[test]
    fn outlines_with_arcs_either_way_round() {
        let want = (100.0 + PI * 12.5) * 2.0;
        let ccw = r#"{"shapes":[{"kind":"prism","points":[[0,0],[10,0],[10,10],[0,10]],"bulges":[0,1,0,0],"h":2}]}"#;
        // The same drawn clockwise: the arc's edge runs the other way, so it bows out with the bulge turned over.
        let cw = r#"{"shapes":[{"kind":"prism","points":[[0,10],[10,10],[10,0],[0,0]],"bulges":[0,-1,0,0],"h":2}]}"#;
        for t in [ccw, cw] { assert!((volume(t) - want).abs() / want < 0.002, "{}", volume(t)); }
        // A half disc turned round is a ball.
        let ball = r#"{"shapes":[{"kind":"turned","points":[[0,5],[0,0],[0,-5]],"bulges":[0,0,1]}]}"#;
        let v = volume(ball);
        assert!((v - 4.0 / 3.0 * PI * 125.0).abs() / v < 0.01, "{v}");
        let Ok(k) = mobius_occt::kernel() else { return };
        for t in [ccw, cw] {
            let (b, _) = exact_part(k, t, &|_| None).unwrap_or_else(|e| unreachable!("{e}"));
            assert!((b.volume().unwrap_or_default() - want).abs() < 1e-6);
        }
        let (b, _) = exact_part(k, ball, &|_| None).unwrap_or_else(|e| unreachable!("{e}"));
        assert!((b.volume().unwrap_or_default() - 4.0 / 3.0 * PI * 125.0).abs() < 1e-3);
    }

    #[test]
    fn shapes_join_cut_and_keep_in_order() {
        let plate = r#"{"version":1,"shapes":[{"id":"s1","kind":"box","size":[60,40,5],"at":[0,0,0]}]}"#;
        assert!((volume(plate) - 12000.0).abs() < 0.5);
        // A hole right through, flush with both faces: the cut people make most, and the one B-rep kernels fail.
        let holed = r#"{"version":1,"shapes":[{"id":"s1","kind":"box","size":[60,40,5]},{"id":"s2","kind":"cylinder","r":3,"h":5,"at":[-22,-12,0],"op":"cut","sides":64}]}"#;
        let hole = PI * 9.0 * 5.0;
        assert!((volume(holed) - (12000.0 - hole)).abs() < 2.0, "{}", volume(holed));
        let kept = r#"{"version":1,"shapes":[{"id":"s1","kind":"box","size":[20,20,20]},{"id":"s2","kind":"box","size":[20,20,20],"at":[10,0,0],"op":"keep"}]}"#;
        assert!((volume(kept) - 4000.0).abs() < 0.5);
        let joined = r#"{"version":1,"shapes":[{"id":"s1","kind":"box","size":[20,20,20]},{"id":"s2","kind":"sphere","r":8,"at":[0,0,14]}]}"#;
        let v = volume(joined);
        assert!(v > 8000.0 && v < 8000.0 + 4.0 / 3.0 * PI * 512.0, "{v}");
    }

    /// A machine written as STEP comes back as its solids, named and where they were; one of them alone stands on the
    /// floor, can be cut, and goes out exact again.
    #[test]
    fn step_files_come_back_in_as_solids() {
        let machine = r#"{"components":[{"id":"c1","name":"Plate"},{"id":"c2","name":"Pin","at":[10,0,5]}],"shapes":[{"kind":"box","size":[40,40,5],"in":"c1"},{"kind":"cylinder","r":3,"h":20,"in":"c2"}]}"#;
        let alone = r#"{"shapes":[{"id":"s1","kind":"step","file":"f"}]}"#;
        let Ok(k) = mobius_occt::kernel() else {
            let b = build_with(alone, &|_| Some(b"ISO-10303-21;".to_vec())).unwrap();
            assert_eq!(b.problems, [("s1".to_owned(), mobius_occt::MISSING.to_owned())]);
            return;
        };
        let file = step(machine, &|_| None).unwrap();
        let solids = step_solids(&file).unwrap();
        assert_eq!(solids.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["Plate", "Pin"]);
        assert!((solids[1].min[0] - 7.0).abs() < 1e-3 && (solids[1].max[2] - 25.0).abs() < 1e-3);
        let load = |f: &str| (f == "f").then(|| file.clone());
        let whole = build_with(alone, &load).unwrap();
        assert!(whole.problems.is_empty(), "{:?}", whole.problems);
        assert!((whole.volume - 8000.0 - PI * 180.0).abs() < 5.0 && whole.max[2] > 24.99, "{}", whole.volume);
        let cut = r#"{"shapes":[{"kind":"step","file":"f","solid":1,"at":[0,0,2]},{"kind":"box","size":[10,10,5],"at":[0,0,2],"op":"cut"}]}"#;
        let b = build_with(cut, &load).unwrap();
        assert!((b.volume - PI * 9.0 * 15.0).abs() < 2.0 && (b.min[2] - 7.0).abs() < 1e-3 && b.max[0] < 3.01, "{} {:?}", b.volume, b.min);
        let (exact, _) = exact_part(k, cut, &load).unwrap();
        assert!((exact.volume().unwrap() - PI * 9.0 * 15.0).abs() < 1e-6);
        for (shape, why) in [(r#""file":"f","solid":2"#, "no solid number 2"), (r#""file":"g""#, "not in the part"), (r#""solid":0"#, "names no file")] {
            let b = build_with(&format!(r#"{{"shapes":[{{"kind":"step",{shape}}}]}}"#), &load).unwrap();
            assert!(b.problems[0].1.contains(why), "{:?}", b.problems);
        }
        assert!(step_solids(b"solid of another kind").is_err());
    }

    /// The set-up in the file is what is checked: a plate with a hole pulled gathers about three times the stress beside
    /// it (Kirsch), in an assembly only the component named.
    #[test]
    fn a_stress_check_set_up_in_the_file() {
        let shapes = r#"{"kind":"box","size":[100,50,4],"in":"a"},{"kind":"cylinder","r":5,"h":4,"op":"cut","sides":64,"in":"a"},{"kind":"box","size":[9,9,9],"at":[0,0,4],"in":"b"}"#;
        let setup = r#""material":{"e":210000,"nu":0.3,"yields":235},"held":[{"at":[-50,0,2],"way":[-1,0,0]}],"loads":[{"at":[50,0,2],"way":[1,0,0],"force":[2000,0,0]}]"#;
        let machine = format!(r#"{{"components":[{{"id":"b"}},{{"id":"a"}}],"stress":{{"of":"a",{setup}}},"shapes":[{shapes}]}}"#);
        let said = stress_words(&machine, &|_| None).unwrap();
        let most = said["highest_mpa"].as_f64().unwrap_or(0.0);
        assert!(most > 26.0 && most < 34.0, "{said}");
        assert!(said["at"][0].as_f64().unwrap().abs() < 2.5 && said["at"][1].as_f64().unwrap().abs() < 6.0, "{said}");
        let all = stress_json(&machine, &|_| None).unwrap();
        assert!((all["safety"].as_f64().unwrap() - 235.0 / most).abs() < 0.1);
        assert_eq!(stress_words(r#"{"shapes":[]}"#, &|_| None), None);
        assert!(stress_words(r#"{"shapes":[{"kind":"box"}],"stress":{}}"#, &|_| None).unwrap()["problem"].as_str().unwrap().contains("material"));
    }

    /// Components are solids of their own: a cut in one takes nothing from another, a copy stands where it is put, and
    /// a section opens those not left whole, only to look at.
    #[test]
    fn an_assembly_is_built_a_component_at_a_time() {
        let text = r#"{"components":[{"id":"c1","name":"Case"},{"id":"c2","name":"Pin","whole":true},{"id":"c3","name":"Pin 2","like":"c2","at":[0,0,30]},{"id":"c4","hidden":true}],"section":{"x":0,"y":0},"shapes":[
            {"id":"s1","kind":"box","size":[20,20,10],"in":"c1"},{"id":"s2","kind":"box","size":[4,4,10],"op":"cut","in":"c1"},
            {"id":"s3","kind":"box","size":[4,4,10],"in":"c2"},{"id":"s4","kind":"box","in":"c4"}]}"#;
        let b = build(text).unwrap();
        assert_eq!(b.components.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["c1", "c2", "c3"]);
        assert!((b.volume - (4000.0 - 160.0 + 320.0)).abs() < 1e-6, "{}", b.volume);
        assert_eq!(b.max[2], 40.0);
        assert_eq!(b.components.iter().map(|c| c.count).sum::<usize>(), b.triangles.len() / 3);
        // Seen in section: a quarter of the case is gone (right of x 0, in front of y 0), the pins are whole.
        let v = build_view(text, &|_| None).unwrap();
        assert!((v.components[0].volume - 3840.0 * 0.75).abs() < 1e-6, "{}", v.components[0].volume);
        assert!((v.components[1].volume - 160.0).abs() < 1e-6);
        // A part of one piece, in section too.
        let one = build_view(r#"{"section":{"z":4},"shapes":[{"kind":"box","size":[10,10,10]}]}"#, &|_| None).unwrap();
        assert!((one.volume - 400.0).abs() < 1e-6 && one.components.is_empty());
    }

    /// What is cut away to look inside is still there in every file that leaves CAD.
    #[test]
    fn a_section_changes_no_export() {
        let cut = r#""section":{"x":0,"y":0,"z":4},"#;
        for rest in [r#""shapes":[{"id":"a","kind":"box","size":[20,20,20]}]}"#, r#""components":[{"id":"c1","name":"Case"}],"shapes":[{"id":"a","kind":"box","size":[20,20,20],"in":"c1"}]}"#] {
            let (with, without) = (format!("{{{cut}{rest}"), format!("{{{rest}"));
            assert!(build_view(&with, &|_| None).unwrap().volume < 7000.0);
            let files = |text: &str| {
                let all = prints(text, &|_| None).unwrap();
                assert!((all[0].built.volume - 8000.0).abs() < 1e-6);
                (stl(&all[0].built, "p"), three_mf_plate(&all, "p").unwrap(), obj(&build(text).unwrap(), "p"))
            };
            assert!(files(&with) == files(&without));
            if mobius_occt::kernel().is_ok() {
                let bounds = |text: &str| { let b = step_solids(&step(text, &|_| None).unwrap()).unwrap(); b.len() };
                assert_eq!(bounds(&with), bounds(&without));
                assert_eq!(drawing(&with, &|_| None).unwrap(), drawing(&without, &|_| None).unwrap());
            }
        }
    }

    #[test]
    fn gears_straight_slanted_and_inside() {
        let g = |more: &str| build(&format!(r#"{{"shapes":[{{"kind":"gear","teeth":20,"m":2,"h":10{more}}}]}}"#)).unwrap();
        let straight = g("");
        assert!((straight.max[0] - 22.0).abs() < 0.01, "{}", straight.max[0]);
        // About as much as a disc on its pitch circle.
        assert!((straight.volume / (PI * 400.0 * 10.0) - 0.97).abs() < 0.04, "{}", straight.volume);
        for more in [r#","slant":20"#, r#","slant":25,"double":true"#] { let s = g(more); assert_eq!(s.pieces, 1); assert!((s.volume - straight.volume).abs() / straight.volume < 0.01, "{more}: {}", s.volume); }
        let ring = g(r#","inside":true,"r":30"#);
        assert_eq!(ring.pieces, 1);
        assert!((ring.max[0] - 30.0).abs() < 0.01 && ring.volume < PI * 900.0 * 10.0 - PI * 324.0 * 10.0);
    }

    #[test]
    fn a_part_says_its_pieces_overhangs_and_base() {
        let b = build(r#"{"shapes":[{"kind":"box","size":[10,10,10]},{"kind":"box","size":[4,4,4],"at":[20,0,0]}]}"#).unwrap();
        assert_eq!(b.pieces, 2);
        let (overhang, base) = print_areas(&b);
        assert!(overhang < 0.01 && (base - 116.0).abs() < 0.01, "{overhang} {base}");
        // A T: the bar's underside hangs out over nothing.
        let t = build(r#"{"shapes":[{"kind":"box","size":[4,4,10]},{"kind":"box","size":[20,4,2],"at":[0,0,10]}]}"#).unwrap();
        let (overhang, base) = print_areas(&t);
        assert_eq!(t.pieces, 1);
        assert!((overhang - 64.0).abs() < 0.01 && (base - 16.0).abs() < 0.01, "{overhang} {base}");
    }

    #[test]
    fn stl_and_3mf_come_back_in_as_solids() {
        let cube = build(r#"{"shapes":[{"kind":"box","size":[10,20,30],"at":[100,0,0]}]}"#).unwrap();
        let stl_bytes = stl(&cube, "cube");
        let mf = three_mf(&cube, "cube").unwrap();
        let text = format!("solid c\n{}endsolid c\n", cube.triangles.chunks(3).map(|t| format!("facet normal 0 0 0\nouter loop\n{}endloop\nendfacet\n", t.iter().map(|&i| { let c = corner(&cube, i); format!("vertex {} {} {}\n", c[0], c[1], c[2]) }).collect::<String>())).collect::<String>());
        for (name, bytes) in [("c.stl", stl_bytes.clone()), ("c.3mf", mf), ("c.stl", text.into_bytes())] {
            let load = |f: &str| (f == "c%20files/thing").then(|| bytes.clone());
            let b = build_with(r#"{"shapes":[{"kind":"mesh","file":"c%20files/thing","scale":2}]}"#, &|f| load(f)).map_err(|e| format!("{name}: {e}")).unwrap();
            assert!(b.problems.is_empty(), "{name}: {:?}", b.problems);
            assert!((b.volume - 6000.0 * 8.0).abs() < 1.0, "{name}: {}", b.volume);
            // Brought in standing on the floor, centred, whatever its place in the file.
            assert!(b.min[2].abs() < 1e-6 && (b.min[0] + 10.0).abs() < 1e-6, "{name}: {:?}", b.min);
            let (c, t) = read_mesh_file(name, &bytes).unwrap();
            assert_eq!((c.len() / 3, t.len() / 3), (8, 12), "{name}");
        }
        let missing = build_with(r#"{"shapes":[{"id":"m","kind":"mesh","file":"x"}]}"#, &|_| None).unwrap();
        assert_eq!(missing.problems[0].0, "m");
        assert!(read_mesh_file("bad.stl", b"not a mesh").is_err());
    }

    #[test]
    fn rounded_shapes_lose_their_corners() {
        let sharp = volume(r#"{"shapes":[{"kind":"box","size":[20,20,20]}]}"#);
        let round = volume(r#"{"shapes":[{"kind":"box","size":[20,20,20],"round":3}]}"#);
        assert!(round < sharp && round > sharp * 0.9, "{round}");
        let b = build(r#"{"shapes":[{"kind":"box","size":[20,20,20],"round":3}]}"#).unwrap();
        assert!((b.max[2] - 20.0).abs() < 0.01 && b.min[2].abs() < 0.01);
        let can = volume(r#"{"shapes":[{"kind":"cylinder","r":10,"h":20,"round":2}]}"#);
        assert!(can < PI * 100.0 * 20.0 && can > PI * 100.0 * 20.0 * 0.9, "{can}");
    }

    #[test]
    fn shapes_repeat_in_a_row_round_a_circle_and_mirror() {
        let one = volume(r#"{"shapes":[{"kind":"box","size":[2,2,2]}]}"#);
        let row = volume(r#"{"shapes":[{"kind":"box","size":[2,2,2],"repeat":{"count":5,"step":[4,0,0]}}]}"#);
        assert!((row - 5.0 * one).abs() < 0.01, "{row}");
        let ring = build(r#"{"shapes":[{"kind":"cylinder","r":1,"h":2,"at":[10,0,0],"around":{"count":6,"angle":360}}]}"#).unwrap();
        assert!((ring.min[0] + 11.0).abs() < 0.2 && (ring.max[0] - 11.0).abs() < 0.01, "{:?}", ring.min);
        let both = build(r#"{"shapes":[{"kind":"box","size":[2,2,2],"at":[5,5,0],"mirror":["x","y"]}]}"#).unwrap();
        assert!((both.volume - 4.0 * one).abs() < 0.01);
        assert!((both.min[0] + 6.0).abs() < 0.01 && (both.min[1] + 6.0).abs() < 0.01);
        // Holes in a plate: one cylinder that cuts, repeated.
        let plate = volume(r#"{"shapes":[{"kind":"box","size":[40,10,2]},{"kind":"cylinder","r":1,"h":2,"at":[-15,0,0],"op":"cut","sides":64,"repeat":{"count":4,"step":[10,0,0]}}]}"#);
        assert!((plate - (800.0 - 4.0 * PI * 2.0)).abs() < 0.3, "{plate}");
    }

    #[test]
    fn every_kind_builds_and_sits_on_its_base() {
        for shape in [
            r#"{"kind":"box","size":[10,20,30]}"#,
            r#"{"kind":"cylinder","r":5,"h":10}"#,
            r#"{"kind":"cylinder","r":5,"r2":0,"h":10}"#,
            r#"{"kind":"sphere","r":5}"#,
            r#"{"kind":"torus","r":10,"tube":2}"#,
            r#"{"kind":"prism","points":[[0,0],[10,0],[0,10]],"h":4}"#,
            r#"{"kind":"turned","points":[[0,0],[6,0],[4,10],[0,10]]}"#,
            r#"{"kind":"turned","points":[[0,10],[4,10],[6,0],[0,0]]}"#,
            r#"{"kind":"prism","points":[[0,10],[10,0],[0,0]],"h":4}"#,
        ] {
            let b = build(&format!(r#"{{"version":1,"shapes":[{shape}]}}"#)).expect(shape);
            assert!(b.volume > 0.0, "{shape}");
            assert!(b.min[2].abs() < 1e-6, "{shape} starts at {}", b.min[2]);
        }
    }

    #[test]
    fn turned_and_placed_shapes_go_where_they_are_put() {
        let b = build(r#"{"version":1,"shapes":[{"kind":"box","size":[10,20,30],"at":[100,0,5],"turn":[0,0,90]}]}"#).expect("built");
        assert!((b.min[0] - 90.0).abs() < 1e-6 && (b.max[0] - 110.0).abs() < 1e-6, "{:?} {:?}", b.min, b.max);
        assert!((b.min[1] + 5.0).abs() < 1e-6 && (b.min[2] - 5.0).abs() < 1e-6);
    }

    #[test]
    fn a_shape_drawn_on_a_face_and_pulled_down_cuts_into_the_part() {
        // A 10 × 4 pocket 5 deep in the front face (y = -20) of a 60 × 40 × 10 plate: drawn on the face, turned so its
        // own z runs out of the face, and pulled down into the plate.
        let part = r#"{"version":1,"shapes":[{"kind":"box","size":[60,40,10]},
            {"kind":"prism","points":[[-5,-2],[5,-2],[5,2],[-5,2]],"h":5,"at":[0,-20,5],"turn":[90,0,0],"down":true,"op":"cut"}]}"#;
        let b = build(part).expect("built");
        assert!((b.volume - (24000.0 - 200.0)).abs() < 1e-6, "{}", b.volume);
        assert!((b.min[1] + 20.0).abs() < 1e-6, "{:?}", b.min);
        // Without `down` it reaches out of the face into the air, cutting nothing.
        let out = build(&part.replace(r#""down":true,"#, "")).expect("built");
        assert!((out.volume - 24000.0).abs() < 1e-6, "{}", out.volume);
        let Ok(k) = mobius_occt::kernel() else { return };
        let (solid, problems) = exact_part(k, part, &|_| None).expect("exact");
        assert!(problems.is_empty());
        assert!((solid.volume().expect("volume") - 23800.0).abs() < 1e-3);
    }

    #[test]
    fn a_shape_that_cannot_be_made_is_named_and_the_rest_built() {
        let b = build(r#"{"version":1,"shapes":[{"id":"s1","kind":"box"},{"id":"s2","kind":"teapot"},{"id":"s3","kind":"prism","points":[[0,0]]}]}"#).expect("built");
        assert_eq!(b.problems.iter().map(|(id, _)| id.as_str()).collect::<Vec<_>>(), ["s2", "s3"]);
        assert!(b.volume > 7999.0);
        assert!(build("not json").is_err());
        assert!(build(r#"{"version":1}"#).is_err());
        let empty = build(r#"{"version":1,"shapes":[]}"#).expect("empty");
        assert!(empty.triangles.is_empty());
    }

    #[test]
    fn exports_say_what_they_are() {
        let b = build(r#"{"version":1,"shapes":[{"kind":"box","size":[10,10,10]}]}"#).expect("built");
        let s = stl(&b, "Cube");
        assert_eq!(s.len(), 84 + 12 * 50);
        assert_eq!(u32::from_le_bytes([s[80], s[81], s[82], s[83]]), 12);
        let o = String::from_utf8(obj(&b, "Cube")).expect("text");
        assert_eq!(o.lines().filter(|l| l.starts_with("v ")).count(), 8);
        assert_eq!(o.lines().filter(|l| l.starts_with("f ")).count(), 12);
        let z = three_mf(&b, "Cube & co").expect("3mf");
        let mut read = zip::ZipArchive::new(std::io::Cursor::new(z)).expect("zip");
        let mut model = String::new();
        std::io::Read::read_to_string(&mut read.by_name("3D/3dmodel.model").expect("model"), &mut model).expect("read");
        assert!(model.contains("unit=\"millimeter\"") && model.contains("Cube &amp; co") && model.matches("<triangle ").count() == 12);
        assert!(read.by_name("[Content_Types].xml").is_ok() && read.by_name("_rels/.rels").is_ok());
    }

    /// A base, a tray lying upside down as a lid does, two of the same pin, and a block only there to see the fit.
    fn kit() -> String {
        json!({ "version": 1,
            "components": [{ "id": "a", "name": "Base" }, { "id": "b", "name": "Lid" }, { "id": "c", "name": "Pin" }, { "id": "d", "name": "Pin 2", "like": "c", "at": [10, 0, 0] }, { "id": "e", "name": "Board", "fit": true }],
            "shapes": [
                { "id": "s1", "kind": "box", "size": [40, 30, 5], "in": "a" },
                { "id": "s2", "kind": "box", "size": [40, 30, 6], "at": [0, 0, 20], "in": "b" }, { "id": "s3", "kind": "box", "size": [36, 26, 4], "at": [0, 0, 20], "op": "cut", "in": "b" },
                { "id": "s4", "kind": "cylinder", "r": 2, "h": 9, "at": [0, 0, 6], "in": "c" },
                { "id": "s5", "kind": "box", "size": [30, 20, 2], "at": [0, 0, 10], "in": "e" }
            ] }).to_string()
    }

    #[test]
    fn an_assembly_is_printed_as_its_components_each_lying_where_it_hangs_over_least() {
        let all = prints(&kit(), &|_| None).unwrap();
        assert_eq!(all.iter().map(|p| (p.name.as_str(), p.ids.len())).collect::<Vec<_>>(), [("Base", 1), ("Lid", 1), ("Pin", 2)]);
        for p in &all {
            assert!(p.built.min[2].abs() < 1e-3 && (p.built.min[0] + p.built.max[0]).abs() < 1e-3, "{}", p.name);
            assert!(print_areas(&p.built).0 < 1.0, "{} needs no supports", p.name);
        }
        assert!((print_areas(&all[1].built).1 - 1200.0).abs() < 1.0, "the lid lies on its top");
        // Turned over, not turned inside out.
        assert!((as_manifold(&all[1].built).unwrap().volume() - all[1].built.volume).abs() < 0.5);
        // A part of one piece stays as it was drawn, wherever that is.
        let one = prints(&json!({ "shapes": [{ "id": "s1", "kind": "box", "at": [50, 0, 7] }] }).to_string(), &|_| None).unwrap();
        assert!(one.len() == 1 && one[0].ids.is_empty() && (one[0].built.min[2] - 7.0).abs() < 1e-6);
        assert!(prints(&json!({ "components": [{ "id": "a", "fit": true }], "shapes": [{ "id": "s1", "kind": "box", "in": "a" }] }).to_string(), &|_| None).is_err());
    }

    #[test]
    fn a_plate_of_several_things_has_each_by_name_and_none_on_another() {
        use std::io::Read;
        let bytes = three_mf_plate(&prints(&kit(), &|_| None).unwrap(), "Kit").unwrap();
        let mut xml = String::new();
        zip::ZipArchive::new(std::io::Cursor::new(&bytes)).unwrap().by_name("3D/3dmodel.model").unwrap().read_to_string(&mut xml).unwrap();
        for name in ["Base", "Lid", "Pin"] { assert!(xml.contains(&format!("name=\"{name}\"")), "{name}"); }
        assert_eq!((xml.matches("<object ").count(), xml.matches("<item ").count()), (3, 4));
        let all = prints(&kit(), &|_| None).unwrap();
        let things: Vec<(&Built, &str, usize)> = all.iter().map(|p| (&p.built, p.name.as_str(), p.ids.len())).collect();
        let boxes: Vec<[f64; 4]> = side_by_side(&things).into_iter().map(|(i, [x, y])| { let b = things[i].0; [b.min[0] + x, b.min[1] + y, b.max[0] + x, b.max[1] + y] }).collect();
        for (i, a) in boxes.iter().enumerate() { for b in &boxes[i + 1..] { assert!(a[2] + 4.9 < b[0] || b[2] + 4.9 < a[0] || a[3] + 4.9 < b[1] || b[3] + 4.9 < a[1], "{a:?} {b:?}"); } }
    }

    #[test]
    fn a_window_a_printer_can_bridge_needs_no_supports_and_a_shelf_does() {
        let over = |cut: Value| print_areas(&build(&json!({ "shapes": [{ "id": "s1", "kind": "box", "size": [60, 3, 30] }, cut] }).to_string()).unwrap()).0;
        assert!(over(json!({ "id": "s2", "kind": "box", "size": [9, 3, 8], "at": [0, 0, 10], "op": "cut" })) < 0.01, "a narrow window");
        assert!((over(json!({ "id": "s2", "kind": "box", "size": [25, 3, 8], "at": [0, 0, 10], "op": "cut" })) - 75.0).abs() < 0.1, "a wide one");
        // As narrow, but held at one side only.
        assert!((over(json!({ "id": "s2", "kind": "box", "size": [9, 8, 4], "at": [0, 5.5, 10] })) - 72.0).abs() < 0.1, "a shelf");
        // Round: its top is an arch, too wide for one at the larger size.
        assert!(over(json!({ "id": "s2", "kind": "cylinder", "r": 4, "h": 5, "at": [0, 2.5, 15], "turn": [90, 0, 0], "op": "cut" })) < 0.01, "a round window");
        let wide = over(json!({ "id": "s2", "kind": "cylinder", "r": 12, "h": 5, "at": [0, 2.5, 15], "turn": [90, 0, 0], "op": "cut" }));
        assert!(wide > 50.0, "a wide round one: {wide}");
    }

    #[test]
    fn a_wide_ceiling_with_a_narrow_place_in_it_still_needs_supports() {
        // A 40 mm room under a roof, with a wall in it 5 mm from one side.
        let shapes = json!([{ "id": "s1", "kind": "box", "size": [44, 30, 12] }, { "id": "s2", "kind": "box", "size": [40, 32, 10], "op": "cut" }, { "id": "s3", "kind": "box", "size": [2, 30, 10], "at": [-14, 0, 0] }]);
        let hangs = print_areas(&build(&json!({ "shapes": shapes }).to_string()).unwrap()).0;
        assert!(hangs > 33.0 * 30.0 - 1.0, "{hangs}");
    }

    #[test]
    fn a_box_can_be_round_at_its_upright_corners_alone() {
        let text = json!({ "shapes": [{ "id": "s1", "kind": "box", "size": [40, 30, 4], "round": 5, "edges": "upright" }] }).to_string();
        let area = 40.0 * 30.0 - (4.0 - PI) * 25.0;
        let b = build(&text).unwrap();
        // More than half its height, which rounding all its edges could not be.
        assert!((b.volume - area * 4.0).abs() < 5.0, "{}", b.volume);
        assert!((print_areas(&b).1 - area).abs() < 2.0);
        let Ok(k) = mobius_occt::kernel() else { return };
        let (exact, _) = exact_part(k, &text, &|_| None).unwrap();
        assert!((exact.volume().unwrap() - area * 4.0).abs() < 1e-6);
    }
}
