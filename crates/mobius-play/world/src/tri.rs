//! 3D's objects as triangles: what is drawn, and what ground that was shaped is solid as, so the sines are the same on every
//! computer.
use crate::files::{Object, Shape};
use glam::{Quat, Vec2, Vec3};
use std::f32::consts::{PI, TAU};

/// Corners with their normals and triangles, z up, as 3D has them.
#[derive(Default, Clone)]
pub struct Tri { pub at: Vec<Vec3>, pub out: Vec<Vec3>, pub sides: Vec<[u32; 3]> }

impl Tri {
    fn quad(&mut self, a: u32, b: u32, c: u32, d: u32) { self.sides.extend([[a, b, c], [a, c, d]]) }
    /// Each triangle with corners of its own, so that its edges show.
    fn flat(&self) -> Tri {
        let mut t = Tri::default();
        for side in &self.sides {
            let [a, b, c] = side.map(|i| self.at[i as usize]);
            let out = (b - a).cross(c - a).normalize_or(Vec3::Z);
            let n = t.at.len() as u32;
            t.at.extend([a, b, c]);
            t.out.extend([out; 3]);
            t.sides.push([n, n + 1, n + 2]);
        }
        t
    }
    /// Normals shared at corners.
    pub fn soft(mut self) -> Tri {
        self.out = vec![Vec3::ZERO; self.at.len()];
        for side in &self.sides {
            let [a, b, c] = side.map(|i| self.at[i as usize]);
            for i in side { self.out[*i as usize] += (b - a).cross(c - a) }
        }
        for n in &mut self.out { *n = n.normalize_or(Vec3::Z) }
        self
    }
    fn moved(mut self, o: &Object) -> Tri {
        let (s, pose) = (v3(o.scale), o.pose());
        let turn = Quat::from_xyzw(pose.rotation.x as f32, pose.rotation.y as f32, pose.rotation.z as f32, pose.rotation.w as f32);
        let at = v3(o.at);
        for p in &mut self.at { *p = turn * (*p * s) + at }
        for n in &mut self.out { *n = turn * (*n / s.max(Vec3::splat(1e-6))).normalize_or(Vec3::Z) }
        self
    }
}
pub fn v3(v: [f64; 3]) -> Vec3 { Vec3::new(v[0] as f32, v[1] as f32, v[2] as f32) }

/// An outline, from the top down, gone round the z axis: each point how far out and how high, with which way it faces.
/// `round` shares normals round it.
fn lathe(line: &[(Vec2, Vec2)], around: usize, round: bool) -> Tri {
    let mut t = Tri::default();
    for i in 0..=around {
        let a = i as f32 / around as f32 * TAU;
        for (p, n) in line { t.at.push(Vec3::new(libm::cosf(a) * p.x, libm::sinf(a) * p.x, p.y)); t.out.push(Vec3::new(libm::cosf(a) * n.x, libm::sinf(a) * n.x, n.y).normalize_or(Vec3::Z)) }
    }
    let n = line.len() as u32;
    // Points come in pairs, the two ends of each straight part.
    for i in 0..around as u32 { for k in (0..n - 1).step_by(2) { let (a, b) = (i * n + k, (i + 1) * n + k); t.quad(a, a + 1, b + 1, b) } }
    if round { t } else { t.flat() }
}
/// A line of points as `lathe` takes it: each part with its own normal, or a rounded one's normals shared.
fn line(points: &[Vec2], normals: Option<&[Vec2]>) -> Vec<(Vec2, Vec2)> {
    (0..points.len() - 1).flat_map(|i| {
        let (a, b) = (points[i], points[i + 1]);
        let n = Vec2::new(a.y - b.y, b.x - a.x).normalize_or(Vec2::Y);
        normals.map_or([(a, n), (b, n)], |s| [(a, s[i]), (b, s[i + 1])])
    }).collect()
}

/// A box with rounded edges, `h` half its size and `w` how wide its edges are, in metres.
fn rounded_box(h: Vec3, w: f32, segments: usize) -> Tri {
    let w = w.min(h.min_element()).max(0.0);
    if w <= 1e-5 { return block(h) }
    let mut t = Tri::default();
    // Along each axis: the bend at one end, then at the other.
    let bend: Vec<(f32, f32)> = (0..=segments).map(|i| (-1.0, -(1.0 - i as f32 / segments as f32))).chain((0..=segments).map(|i| (1.0, i as f32 / segments as f32))).collect();
    let n = bend.len() as u32;
    for axis in 0..3 { for side in [-1.0f32, 1.0] {
        let first = t.at.len() as u32;
        for &(ux, ub) in &bend { for &(vx, vb) in &bend {
            let mut centre = Vec3::ZERO; let mut out = Vec3::ZERO;
            let (u, v) = ((axis + 1) % 3, (axis + 2) % 3);
            centre[axis] = side * (h[axis] - w); centre[u] = ux * (h[u] - w); centre[v] = vx * (h[v] - w);
            out[axis] = side; out[u] = libm::tanf(ub * PI / 4.0); out[v] = libm::tanf(vb * PI / 4.0);
            let out = out.normalize();
            t.at.push(centre + out * w);
            t.out.push(out);
        } }
        for i in 0..n - 1 { for j in 0..n - 1 { let (a, b, c, d) = (first + i * n + j, first + (i + 1) * n + j, first + (i + 1) * n + j + 1, first + i * n + j + 1); if side > 0.0 { t.quad(a, b, c, d) } else { t.quad(a, d, c, b) } } }
    } }
    t
}
fn block(h: Vec3) -> Tri {
    let mut t = Tri::default();
    for axis in 0..3 { for side in [-1.0f32, 1.0] {
        let n = t.at.len() as u32;
        for (a, b) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
            let mut p = Vec3::ZERO; p[axis] = side; p[(axis + 1) % 3] = a; p[(axis + 2) % 3] = b;
            t.at.push(p * h);
            let mut out = Vec3::ZERO; out[axis] = side; t.out.push(out);
        }
        if side > 0.0 { t.quad(n, n + 1, n + 2, n + 3) } else { t.quad(n, n + 3, n + 2, n + 1) }
    } }
    t
}

/// One of 3D's objects as triangles, where it is in its kind.
pub fn shape(o: &Object) -> Tri {
    let s = v3(o.scale);
    // Small things need fewer corners to look round.
    let round = |r: f32| ((r.abs().sqrt() * 44.0) as usize).clamp(8, 48);
    let bevel = o.bevel().map(|(w, n)| (w as f32, n as usize));
    let unscaled = |mut t: Tri| { for p in &mut t.at { *p /= s.max(Vec3::splat(1e-6)) } for n in &mut t.out { *n = (*n * s).normalize_or(Vec3::Z) } t };
    let made = match o.kind {
        Shape::Cube => bevel.map_or_else(|| block(Vec3::ONE), |(w, n)| unscaled(rounded_box(s, w, n))),
        Shape::Plane => { let mut t = block(Vec3::new(1.0, 1.0, 0.0)); t.sides.truncate(12); t }
        Shape::Sphere => {
            let around = round(s.max_element()); let rows = (around / 2).max(5);
            let points: Vec<Vec2> = (0..=rows).map(|i| { let a = i as f32 / rows as f32 * PI; Vec2::new(libm::sinf(a), libm::cosf(a)) }).collect();
            lathe(&line(&points, Some(&points)), around, o.smooth)
        }
        Shape::Cylinder => {
            let around = round(s.x.max(s.y));
            match bevel {
                Some((w, n)) => {
                    let w = w.min(s.x).min(s.z);
                    let bend = |low: bool| (0..=n).map(move |i| { let a = i as f32 / n as f32 * PI / 2.0; if low { (libm::cosf(a), -libm::sinf(a)) } else { (libm::sinf(a), libm::cosf(a)) } });
                    let mut points = vec![(Vec2::new(0.0, s.z), Vec2::Y)];
                    points.extend(bend(false).map(|(x, y)| (Vec2::new(s.x - w + x * w, s.z - w + y * w), Vec2::new(x, y))));
                    points.extend(bend(true).map(|(x, y)| (Vec2::new(s.x - w + x * w, -s.z + w + y * w), Vec2::new(x, y))));
                    points.push((Vec2::new(0.0, -s.z), Vec2::NEG_Y));
                    let (p, n): (Vec<Vec2>, Vec<Vec2>) = points.into_iter().unzip();
                    let mut t = lathe(&line(&p, Some(&n)), around, o.smooth);
                    for p in &mut t.at { p.y *= s.y / s.x }
                    unscaled(t)
                }
                None => lathe(&line(&[Vec2::new(0.0, 1.0), Vec2::ONE, Vec2::new(1.0, -1.0), Vec2::new(0.0, -1.0)], None), around, o.smooth),
            }
        }
        Shape::Cone => lathe(&line(&[Vec2::new(0.0, 1.0), Vec2::new(1.0, -1.0), Vec2::new(0.0, -1.0)], None), round(s.x), o.smooth),
        Shape::Torus => {
            let ring: Vec<Vec2> = (0..=16).map(|i| { let a = i as f32 / 16.0 * TAU; Vec2::new(libm::sinf(a), libm::cosf(a)) }).collect();
            let points: Vec<Vec2> = ring.iter().map(|p| Vec2::X + *p * 0.25).collect();
            lathe(&line(&points, Some(&ring)), round(s.x), o.smooth)
        }
        Shape::Mesh => {
            let Some(m) = &o.mesh else { return Tri::default() };
            let t = Tri { at: m.positions.as_chunks::<3>().0.iter().map(|&p| v3(p)).collect(), out: Vec::new(), sides: m.indices.as_chunks::<3>().0.to_vec() };
            if o.smooth { t.soft() } else { t.flat() }
        }
    };
    made.moved(o)
}
