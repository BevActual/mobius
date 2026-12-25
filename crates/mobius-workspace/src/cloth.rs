//! Cloth and rope in a 3D scene: corners held together by threads, worked out in small steps (position based dynamics
//! with compliance, after Macklin and Müller). Called by `falls.rs` once it knows where everything solid is.
use rapier3d_f64::parry::shape::TriMeshFlags;
use rapier3d_f64::prelude::*;
use serde_json::Value;
use std::collections::HashMap;
use std::time::Instant;

use crate::falls::{Ask, G, LONGEST};

const MAX_CORNERS: usize = 20_000;
/// Steps a second: cloth is as stiff as its steps are small.
const STEPS: f64 = 600.0;
/// How often, in steps, it is looked up afresh which parts of the cloth are near each other.
const LOOK: usize = 8;
/// How often the threads are pulled to their length at each step: a sheet held by two corners hangs about 1.5% longer than it is.
const PASSES: usize = 3;

/// Something solid that cloth lands on, and where it is at each frame (the last one stands for those after it).
pub struct Solid {
    pub shape: SharedShape,
    pub poses: Vec<Pose>,
}
impl Solid {
    /// The shape as cloth meets it: triangles know their inside where they close.
    pub fn new(shape: SharedShape, poses: Vec<Pose>) -> Self {
        let shape = match shape.as_trimesh() {
            Some(m) => {
                let flags = TriMeshFlags::ORIENTED | TriMeshFlags::MERGE_DUPLICATE_VERTICES | TriMeshFlags::DELETE_DEGENERATE_TRIANGLES;
                SharedShape::trimesh_with_flags(m.vertices().to_vec(), m.indices().to_vec(), flags).unwrap_or(shape)
            }
            None => shape,
        };
        Self { shape, poses }
    }
    fn at(&self, frame: usize, t: f64) -> Pose {
        let last = self.poses.len() - 1;
        if last == 0 { self.poses[0] } else { self.poses[frame.min(last)].lerp(&self.poses[(frame + 1).min(last)], t) }
    }
}

/// Two corners and how far apart they rest; `soft` is how far a newton stretches it, in metres.
struct Thread {
    a: usize,
    b: usize,
    rest: f64,
    soft: f64,
    /// Whether solids are kept out from between its ends too.
    edge: bool,
}
struct Piece {
    from: usize,
    to: usize,
    triangles: Vec<[usize; 3]>,
    wind: Vector,
    /// How much room there is to be inside it, when it is blown up.
    room: Option<f64>,
    grip: f64,
}
/// A corner that is held, and where it is at each frame.
struct Pin {
    corner: usize,
    path: Vec<Vector>,
}

fn edges(triangles: &[[usize; 3]]) -> HashMap<(usize, usize), Vec<usize>> {
    let mut out: HashMap<(usize, usize), Vec<usize>> = HashMap::new();
    for t in triangles {
        for k in 0..3 {
            let (a, b) = (t[k], t[(k + 1) % 3]);
            out.entry((a.min(b), a.max(b))).or_default().push(t[(k + 2) % 3]);
        }
    }
    out
}
fn room(p: &[Vector], triangles: &[[usize; 3]]) -> f64 {
    let from = p[triangles[0][0]];
    triangles.iter().map(|&[a, b, c]| (p[a] - from).dot((p[b] - from).cross(p[c] - from)) / 6.0).sum()
}
/// Wind that comes and goes, the same way every time.
fn gust(t: f64, x: f64) -> f64 {
    1.0 + 0.35 * (t * 2.1 + x * 0.9).sin() + 0.2 * (t * 5.3 + x * 2.3 + 1.0).sin() + 0.1 * (t * 11.7 + x * 4.1).sin()
}

/**
 * Each cloth's corners at every frame (three numbers a corner), in their order. A cloth is `{ positions, indices, kg,
 * stretch, bend, thick, grip, wind?, puff?, held?, touching? }`, in metres where it is at the first frame; a rope has no
 * `indices`: its corners follow each other. `held` is `[{ corner, path }]`, three numbers a frame; `touching` holds
 * what is no further than that from something solid at the start. `kg` is for a square
 * metre, or for a metre of rope.
 */
pub fn hang(cloths: &[Value], solids: &[Solid], floor: Option<f64>, fps: f64, frames: usize, began: Instant) -> Result<Vec<Vec<f64>>, String> {
    let (mut p, mut mass, mut thick, mut of): (Vec<Vector>, Vec<f64>, Vec<f64>, Vec<usize>) = Default::default();
    let (mut threads, mut pieces, mut pins): (Vec<Thread>, Vec<Piece>, Vec<Pin>) = Default::default();
    for cloth in cloths {
        let cloth = Ask(cloth);
        let from = p.len();
        p.extend(cloth.list("positions").as_chunks::<3>().0.iter().map(|&[x, y, z]| Vector::new(x, y, z)));
        let to = p.len();
        if to > MAX_CORNERS {
            return Err("This cloth is too fine to work out. A coarser one would do it.".into());
        }
        let known = |t: &[usize; 3]| t.iter().all(|&i| i < to) && t[0] != t[1] && t[1] != t[2] && t[0] != t[2];
        let triangles: Vec<[usize; 3]> = cloth.list("indices").as_chunks::<3>().0.iter().map(|t| t.map(|i| from + i as usize)).filter(known).collect();
        let (kg, stretch, bend) = (cloth.num("kg", 0.2).clamp(1e-3, 100.0), cloth.num("stretch", 0.0).max(0.0), cloth.num("bend", 0.005).max(0.0));
        mass.resize(to, 0.0);
        thick.resize(to, cloth.num("thick", 0.005).clamp(1e-4, 0.5));
        of.resize(to, pieces.len());
        let first = threads.len();
        let mut add = |a: usize, b: usize, edge: bool| threads.push(Thread { a, b, rest: p[a].distance(p[b]), soft: 0.0, edge });
        if triangles.is_empty() {
            for i in from..to.saturating_sub(1) {
                add(i, i + 1, true);
                let m = p[i].distance(p[i + 1]) * kg / 2.0;
                mass[i] += m;
                mass[i + 1] += m;
            }
            for i in from..to.saturating_sub(2) {
                add(i, i + 2, false);
            }
        } else {
            for &[a, b, c] in &triangles {
                let m = (p[b] - p[a]).cross(p[c] - p[a]).length() * kg / 6.0;
                for i in [a, b, c] {
                    mass[i] += m;
                }
            }
            // In a fixed order, so that it hangs the same every time.
            let mut all: Vec<_> = edges(&triangles).into_iter().collect();
            all.sort_unstable();
            for ((a, b), _) in &all {
                add(*a, *b, true);
            }
            for (_, over) in &all {
                if let [a, b] = over[..] && a != b {
                    add(a, b, false);
                }
            }
        }
        let puff = cloth.num("puff", 0.0);
        let room = (puff > 0.0 && !triangles.is_empty()).then(|| room(&p, &triangles) * puff);
        for held in cloth.0.get("held").and_then(Value::as_array).map(Vec::as_slice).unwrap_or_default() {
            let held = Ask(held);
            let path: Vec<Vector> = held.list("path").as_chunks::<3>().0.iter().map(|&[x, y, z]| Vector::new(x, y, z)).collect();
            let corner = from + held.num("corner", 0.0).max(0.0) as usize;
            if corner < to && !path.is_empty() {
                pins.push(Pin { corner, path });
            }
        }
        // What it touches as it starts holds it, and takes it along.
        let reach = cloth.num("touching", 0.0).min(1.0);
        if reach > 0.0 {
            for corner in from..to {
                let near = |s: &&Solid| s.shape.distance_to_point(&s.poses[0], p[corner], true) <= reach;
                if let Some(solid) = solids.iter().find(near) {
                    let on = solid.poses[0].inverse_transform_point(p[corner]);
                    pins.push(Pin { corner, path: solid.poses.iter().map(|at| at.transform_point(on)).collect() });
                }
            }
        }
        // How soft it is goes by its own weight, so that a finer cloth of the same stuff hangs the same: `bend` is how far a
        // corner's weight pulls two corners across a fold, in metres; `stretch` the share all of it hung on one thread would add.
        let all: f64 = mass[from..to].iter().sum::<f64>().max(1e-9) * G;
        for t in &mut threads[first..] {
            t.soft = if t.edge { stretch * t.rest / all } else { bend * (to - from) as f64 / all };
        }
        pieces.push(Piece { from, to, triangles, wind: cloth.vector("wind"), room, grip: cloth.num("grip", 0.5).clamp(0.0, 2.0) });
    }
    let light: Vec<f64> = {
        let mut w: Vec<f64> = mass.iter().map(|m| if *m > 0.0 { 1.0 / m } else { 0.0 }).collect();
        for pin in &pins {
            w[pin.corner] = 0.0;
        }
        w
    };
    let start = p.clone();
    let steps = (STEPS / fps).ceil().max(1.0) as usize;
    let dt = 1.0 / (fps * steps as f64);
    let (mut v, mut was) = (vec![Vector::ZERO; p.len()], p.clone());
    let mut near: Vec<(usize, usize, f64)> = Vec::new();
    let mut out: Vec<Vec<f64>> = pieces.iter().map(|c| Vec::with_capacity((c.to - c.from) * 3 * frames)).collect();
    for frame in 0..frames {
        for (piece, out) in pieces.iter().zip(&mut out) {
            out.extend(p[piece.from..piece.to].iter().flat_map(|q| [q.x, q.y, q.z]).map(|x| (x * 1e4).round() / 1e4));
        }
        if frame + 1 == frames {
            break;
        }
        for step in 0..steps {
            let (t0, t1) = (step as f64 / steps as f64, (step + 1) as f64 / steps as f64);
            let now = (frame as f64 + t0) / fps;
            // Air: it holds a face back, and wind carries it.
            for piece in &pieces {
                let blow = |x: Vector| piece.wind * gust(now, x.x + x.y);
                for &[a, b, c] in &piece.triangles {
                    let n = (p[b] - p[a]).cross(p[c] - p[a]);
                    let twice = n.length();
                    if twice < 1e-12 {
                        continue;
                    }
                    let past = blow(p[a]) - (v[a] + v[b] + v[c]) / 3.0;
                    let through = past.dot(n) / twice;
                    // Half the air's weight times the face, shared by its three corners.
                    let push = n * (0.6 * through * through.abs() / 6.0 * dt);
                    for i in [a, b, c] {
                        // Never faster than the air itself.
                        let add = push * light[i];
                        let most = through.abs() * 0.15;
                        v[i] += if add.length() > most { add * (most / add.length()) } else { add };
                    }
                }
                if piece.triangles.is_empty() && piece.wind != Vector::ZERO {
                    for i in piece.from..piece.to {
                        if light[i] > 0.0 {
                            let past = blow(p[i]) - v[i];
                            v[i] += past * (1.5 * dt).min(1.0);
                        }
                    }
                }
            }
            for i in 0..p.len() {
                was[i] = p[i];
                if light[i] > 0.0 {
                    v[i] = (v[i] - Vector::Z * (G * dt)) * (1.0 - 0.4 * dt);
                    p[i] += v[i] * dt;
                }
            }
            for pin in &pins {
                let last = pin.path.len() - 1;
                p[pin.corner] = pin.path[frame.min(last)].lerp(pin.path[(frame + 1).min(last)], t1);
            }
            let mut pull = |t: &Thread| {
                let (d, w) = (p[t.a] - p[t.b], light[t.a] + light[t.b]);
                let l = d.length();
                if w <= 0.0 || l < 1e-12 {
                    return;
                }
                let s = d * ((l - t.rest) / l / (w + t.soft / (dt * dt)));
                p[t.a] -= s * light[t.a];
                p[t.b] += s * light[t.b];
            };
            // Always in the same order: turning it round each time sets the cloth shaking until it bursts.
            for _ in 0..PASSES {
                threads.iter().for_each(&mut pull);
            }
            for piece in &pieces {
                let Some(want) = piece.room else { continue };
                let mut way = vec![Vector::ZERO; piece.to - piece.from];
                for &[a, b, c] in &piece.triangles {
                    way[a - piece.from] += p[b].cross(p[c]) / 6.0;
                    way[b - piece.from] += p[c].cross(p[a]) / 6.0;
                    way[c - piece.from] += p[a].cross(p[b]) / 6.0;
                }
                let w: f64 = way.iter().enumerate().map(|(i, g)| g.length_squared() * light[piece.from + i]).sum();
                if w > 1e-15 {
                    let s = (want - room(&p, &piece.triangles)) / w * 0.3;
                    for (i, g) in way.iter().enumerate() {
                        p[piece.from + i] += *g * (s * light[piece.from + i]);
                    }
                }
            }
            // The cloth and itself, and other cloth.
            if step % LOOK == 0 {
                near = nearby(&p, &thick, &of, &start);
            }
            for &(a, b, apart) in &near {
                let (d, w) = (p[a] - p[b], light[a] + light[b]);
                let l = d.length();
                if l >= apart || l < 1e-12 || w <= 0.0 {
                    continue;
                }
                let s = d * ((apart - l) / l / w);
                p[a] += s * light[a];
                p[b] -= s * light[b];
                // They hold on to each other a little.
                let slide = ((p[a] - was[a]) - (p[b] - was[b])) * (0.2 / w);
                p[a] -= slide * light[a];
                p[b] += slide * light[b];
            }
            for solid in solids {
                let (before, at) = (solid.at(frame, t0), solid.at(frame, t1));
                let most = thick.iter().copied().fold(0.0, f64::max);
                let bounds = solid.shape.compute_aabb(&at).loosened(most);
                let inside = |x: Vector| x.cmpge(bounds.mins).all() && x.cmple(bounds.maxs).all();
                // How far a point must go to be out of it, and which way.
                let out = |x: Vector, thick: f64| -> Option<(Vector, f64)> {
                    if !inside(x) {
                        return None;
                    }
                    let q = solid.shape.project_point(&at, x, false);
                    let d = x - q.point;
                    let l = d.length();
                    if l < 1e-9 || (!q.is_inside && l >= thick) {
                        return None;
                    }
                    Some(if q.is_inside { (-d / l, l + thick) } else { (d / l, thick - l) })
                };
                let went = |x: Vector| at.transform_point(before.inverse_transform_point(x)) - x;
                for i in 0..p.len() {
                    if light[i] > 0.0 && let Some((n, deep)) = out(p[i], thick[i]) {
                        p[i] += n * deep;
                        hold(&mut p[i], was[i], went(was[i]), n, deep, pieces[of[i]].grip);
                    }
                }
                // The middle of each thread too, so that corners do not poke through between its ends.
                for t in threads.iter().filter(|t| t.edge) {
                    let w = light[t.a] + light[t.b];
                    if w > 0.0 && let Some((n, deep)) = out((p[t.a] + p[t.b]) / 2.0, thick[t.a] * 0.8) {
                        // What moves both ends by its share moves the middle by half of theirs together.
                        for i in [t.a, t.b] {
                            p[i] += n * (deep * light[i] / w).min(thick[i]);
                        }
                    }
                }
            }
            // Last, so that nothing presses it into the floor.
            if let Some(z) = floor {
                for i in 0..p.len() {
                    if light[i] > 0.0 && p[i].z < z + thick[i] {
                        let deep = z + thick[i] - p[i].z;
                        p[i].z += deep;
                        hold(&mut p[i], was[i], Vector::ZERO, Vector::Z, deep, pieces[of[i]].grip);
                    }
                }
            }
            for i in 0..p.len() {
                v[i] = (p[i] - was[i]) / dt;
            }
        }
        if began.elapsed() > LONGEST {
            return Err("This cloth is too much to work out in good time. A coarser one, or fewer frames, would do it.".into());
        }
    }
    Ok(out)
}

/// Grip: what was pressed out by `deep` slides that much less, times how well it holds, and not at all when it holds enough.
fn hold(p: &mut Vector, was: Vector, went: Vector, n: Vector, deep: f64, grip: f64) {
    let d = *p - was - went;
    let along = d - n * d.dot(n);
    let l = along.length();
    if l > 1e-12 {
        *p -= along * (grip * deep / l).min(1.0);
    }
}

/// Corners that are close, or will be before it is looked up again, and how far apart they must stay.
fn nearby(p: &[Vector], thick: &[f64], of: &[usize], start: &[Vector]) -> Vec<(usize, usize, f64)> {
    let size = thick.iter().copied().fold(0.0, f64::max) * 3.0;
    let cell = |q: Vector| ((q.x / size).floor() as i64, (q.y / size).floor() as i64, (q.z / size).floor() as i64);
    let mut cells: HashMap<(i64, i64, i64), Vec<usize>> = HashMap::with_capacity(p.len());
    for (i, q) in p.iter().enumerate() {
        cells.entry(cell(*q)).or_default().push(i);
    }
    let mut out = Vec::new();
    for (i, q) in p.iter().enumerate() {
        let (x, y, z) = cell(*q);
        for (dx, dy, dz) in (-1..=1).flat_map(|a| (-1..=1).flat_map(move |b| (-1..=1).map(move |c| (a, b, c)))) {
            for &j in cells.get(&(x + dx, y + dy, z + dz)).map(Vec::as_slice).unwrap_or_default() {
                if j <= i || q.distance_squared(p[j]) > size * size {
                    continue;
                }
                // Never further than they were made: neighbours in a fine cloth are closer than it is thick.
                let apart = (thick[i] + thick[j]).min(if of[i] == of[j] { start[i].distance(start[j]) * 0.9 } else { f64::INFINITY });
                out.push((i, j, apart));
            }
        }
    }
    out
}
