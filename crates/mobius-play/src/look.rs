//! How a kind of thing looks: 3D's scene objects as triangles. A kind's objects of one finish are one mesh with their
//! colours in its corners, so a tree is drawn in one go, and ten thousand of them together.
use crate::{colour, gl};
use bevy::asset::RenderAssetUsages;
use bevy::mesh::Indices;
use bevy::prelude::*;
use bevy::render::render_resource::PrimitiveTopology;
use play_world::files::{Grows, Kind, Object, Shape};
use std::collections::BTreeMap;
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
    fn soft(mut self) -> Tri {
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
fn v3(v: [f64; 3]) -> Vec3 { Vec3::new(v[0] as f32, v[1] as f32, v[2] as f32) }

/// An outline, from the top down, gone round the z axis: each point how far out and how high, with which way it faces.
/// `round` shares normals round it.
fn lathe(line: &[(Vec2, Vec2)], around: usize, round: bool) -> Tri {
    let mut t = Tri::default();
    for i in 0..=around {
        let a = i as f32 / around as f32 * TAU;
        for (p, n) in line { t.at.push(Vec3::new(a.cos() * p.x, a.sin() * p.x, p.y)); t.out.push(Vec3::new(a.cos() * n.x, a.sin() * n.x, n.y).normalize_or(Vec3::Z)) }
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
            out[axis] = side; out[u] = (ub * PI / 4.0).tan(); out[v] = (vb * PI / 4.0).tan();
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
            let points: Vec<Vec2> = (0..=rows).map(|i| { let a = i as f32 / rows as f32 * PI; Vec2::new(a.sin(), a.cos()) }).collect();
            lathe(&line(&points, Some(&points)), around, o.smooth)
        }
        Shape::Cylinder => {
            let around = round(s.x.max(s.y));
            match bevel {
                Some((w, n)) => {
                    let w = w.min(s.x).min(s.z);
                    let bend = |low: bool| (0..=n).map(move |i| { let a = i as f32 / n as f32 * PI / 2.0; if low { (a.cos(), -a.sin()) } else { (a.sin(), a.cos()) } });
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
            let ring: Vec<Vec2> = (0..=16).map(|i| { let a = i as f32 / 16.0 * TAU; Vec2::new(a.sin(), a.cos()) }).collect();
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

/// What a surface is besides its colour, rounded so that things alike share it.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug)]
pub struct Finish { pub metal: u8, pub rough: u8, pub emit: u16, pub grass: bool }

/// Triangles with their colours, as Bevy draws them: y up.
#[derive(Default)]
struct Coloured { at: Vec<[f32; 3]>, out: Vec<[f32; 3]>, colour: Vec<[f32; 4]>, sides: Vec<u32> }
impl Coloured {
    fn add(&mut self, t: &Tri, colour: impl Fn(Vec3) -> [f32; 4]) {
        let n = self.at.len() as u32;
        self.at.extend(t.at.iter().map(|p| gl(*p).to_array()));
        self.out.extend(t.out.iter().map(|p| gl(*p).to_array()));
        self.colour.extend(t.at.iter().map(|p| colour(*p)));
        self.sides.extend(t.sides.iter().flatten().map(|i| i + n));
    }
    fn mesh(self) -> Mesh {
        Mesh::new(PrimitiveTopology::TriangleList, RenderAssetUsages::RENDER_WORLD)
            .with_inserted_attribute(Mesh::ATTRIBUTE_POSITION, self.at)
            .with_inserted_attribute(Mesh::ATTRIBUTE_NORMAL, self.out)
            .with_inserted_attribute(Mesh::ATTRIBUTE_COLOR, self.colour)
            .with_inserted_indices(Indices::U32(self.sides))
    }
}

/// A part of a thing that changes when it is lit.
#[derive(Clone)]
pub struct Bulb { pub mesh: Handle<Mesh>, pub off: Handle<StandardMaterial>, pub on: Handle<StandardMaterial> }
/// A kind, ready to draw.
#[derive(Clone, Default)]
pub struct Drawn {
    pub parts: Vec<(Handle<Mesh>, Handle<StandardMaterial>, bool)>,
    pub bulbs: Vec<Bulb>,
    /// Its shape, z up, to find what is under the pointer, and the box round it. What only grows on it is left out.
    pub shape: std::sync::Arc<Tri>, pub low: Vec3, pub high: Vec3,
}

/// The finishes made so far, shared by every kind.
#[derive(Resource, Default)]
pub struct Finishes(BTreeMap<Finish, Handle<StandardMaterial>>);

fn finish(o: &Object, grass: bool) -> Finish {
    let m = &o.material;
    Finish { metal: (m.metal * 10.0).round() as u8, rough: (m.rough * 10.0).round() as u8, emit: (m.emit * 20.0).round() as u16, grass }
}

/// Light given off, for a colour with this `emit`, against the brightness the scene is seen at.
pub fn glow(colour: LinearRgba, emit: f64) -> LinearRgba { colour * (emit as f32 * 2.5) }

pub fn draw(kind: &Kind, finishes: &mut Finishes, meshes: &mut Assets<Mesh>, materials: &mut Assets<StandardMaterial>) -> Drawn {
    let mut parts: BTreeMap<Finish, Coloured> = BTreeMap::new();
    let mut drawn = Drawn::default();
    let mut whole = Tri::default();
    // A model is taken hold of by what it is solid as.
    let held = if kind.look.model.is_some() && kind.look.objects.is_empty() { kind.body.solid.as_deref().unwrap_or_default() } else { &kind.look.objects };
    for o in held {
        let t = shape(o);
        let n = whole.at.len() as u32;
        whole.at.extend(t.at);
        whole.sides.extend(t.sides.iter().map(|s| s.map(|i| i + n)));
    }
    (drawn.low, drawn.high) = whole.at.iter().fold((Vec3::INFINITY, Vec3::NEG_INFINITY), |(a, b), p| (a.min(*p), b.max(*p)));
    drawn.shape = std::sync::Arc::new(whole);
    for o in &kind.look.objects {
        if let Some(lit) = &o.lit {
            let mut c = Coloured::default();
            c.add(&shape(o), |_| [1.0; 4]);
            let plain = StandardMaterial { base_color: colour(&o.material.colour), metallic: o.material.metal as f32, perceptual_roughness: o.material.rough as f32, ..default() };
            let on = StandardMaterial { emissive: glow(colour(&lit.colour).to_linear(), lit.emit), ..plain.clone() };
            drawn.bulbs.push(Bulb { mesh: meshes.add(c.mesh()), off: materials.add(plain), on: materials.add(on) });
            continue;
        }
        let c = colour(&o.material.colour).to_linear().to_f32_array();
        parts.entry(finish(o, false)).or_default().add(&shape(o), |_| c);
    }
    for grows in &kind.look.grows { grow(kind, grows, &mut parts) }
    for (f, part) in parts {
        let material = finishes.0.entry(f).or_insert_with(|| {
            let emit = f32::from(f.emit) / 20.0;
            materials.add(StandardMaterial {
                base_color: Color::WHITE, metallic: f32::from(f.metal) / 10.0, perceptual_roughness: (f32::from(f.rough) / 10.0).max(0.05), reflectance: if f.grass { 0.15 } else { 0.4 },
                // The corners' colours do not reach what is given off, so that is white, and only for things nearly so.
                emissive: LinearRgba::WHITE * emit, cull_mode: if f.grass { None } else { Some(bevy::render::render_resource::Face::Back) }, double_sided: false, ..default()
            })
        }).clone();
        drawn.parts.push((meshes.add(part.mesh()), material, !f.grass));
    }
    drawn
}

/// Puts small things on the parts of an object that face up, spread by its area, the same way each time.
fn grow(kind: &Kind, grows: &Grows, parts: &mut BTreeMap<Finish, Coloured>) {
    let Some(on) = kind.look.objects.iter().find(|o| o.name == grows.on).map(shape) else { return };
    let mut total = 0.0;
    let ground: Vec<(f32, [Vec3; 3])> = on.sides.iter().filter_map(|s| {
        let [a, b, c] = s.map(|i| on.at[i as usize]);
        let n = (b - a).cross(c - a);
        (n.normalize_or_zero().z > 0.9).then(|| { total += n.length(); (total, [a, b, c]) })
    }).collect();
    if ground.is_empty() { return }
    let small: Vec<(Finish, [f32; 4], Tri)> = grows.objects.iter().map(|o| (finish(o, true), colour(&o.material.colour).to_linear().to_f32_array(), shape(o))).collect();
    let mut mix = grows.seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1;
    let mut any = || { mix ^= mix << 13; mix ^= mix >> 7; mix ^= mix << 17; (mix >> 40) as f32 / 16_777_216.0 };
    for _ in 0..grows.count.min(20_000) {
        let pick = any() * total;
        let [a, b, c] = ground[ground.partition_point(|g| g.0 < pick).min(ground.len() - 1)].1;
        let (mut u, mut v) = (any(), any());
        if u + v > 1.0 { (u, v) = (1.0 - u, 1.0 - v) }
        let (at, turn, size, shade) = (a + (b - a) * u + (c - a) * v, Quat::from_rotation_z(any() * TAU), 0.75 + any() * 0.6, 0.85 + any() * 0.3);
        for (f, c, t) in &small {
            let mut one = t.clone();
            for p in &mut one.at { *p = turn * (*p * size) + at }
            // Lit as the ground under it is, or a field of blades is a field of specks; darker at its foot.
            for n in &mut one.out { *n = (turn * *n * 0.25 + Vec3::Z).normalize() }
            parts.entry(*f).or_default().add(&one, |p| { let k = shade * (0.55 + 0.45 * ((p.z - at.z) / 0.1).clamp(0.0, 1.0)); [c[0] * k, c[1] * k, c[2] * k, 1.0] });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use play_world::files::Pack;

    /// Every shape is closed the right way out: what it holds, added up from its triangles, is what it should hold.
    #[test]
    fn shapes_are_the_right_size_and_way_out() {
        let of = |json: &str| { let o: Object = serde_json::from_str(json).expect("an object"); let t = shape(&o); assert_eq!(t.at.len(), t.out.len()); t.sides.iter().map(|s| { let [a, b, c] = s.map(|i| t.at[i as usize]); a.dot(b.cross(c)) / 6.0 }).sum::<f32>() };
        for (json, holds, off) in [
            (r#"{"kind":"cube","scale":[1,2,0.5]}"#, 8.0, 0.001),
            (r#"{"kind":"cube","scale":[1,2,0.5],"modifiers":[{"type":"bevel","width":0.1,"segments":3}]}"#, 7.9, 0.1),
            (r#"{"kind":"sphere","smooth":true}"#, 4.19, 0.1),
            (r#"{"kind":"cylinder","scale":[1,1,2]}"#, 12.57, 0.2),
            (r#"{"kind":"cylinder","scale":[1,1,2],"modifiers":[{"type":"bevel","width":0.1}]}"#, 12.4, 0.3),
            (r#"{"kind":"cone","smooth":true}"#, 2.09, 0.05),
            (r#"{"kind":"torus"}"#, 1.23, 0.08),
        ] { let got = of(json); assert!((got - holds).abs() < off, "{json}: {got}") }
    }

    #[test]
    fn everything_on_the_island_is_the_right_way_out() {
        let pack = Pack::read(&crate::built_in()).expect("the island is a good game");
        for kind in &pack.kinds { for o in &kind.look.objects {
            let t = shape(o);
            let middle = t.at.iter().sum::<Vec3>() / t.at.len().max(1) as f32;
            let holds: f32 = t.sides.iter().map(|s| { let [a, b, c] = s.map(|i| t.at[i as usize] - middle); a.dot(b.cross(c)) }).sum();
            assert!(holds > 0.0, "{} {} {holds}", kind.name, o.name);
        } }
    }
}
