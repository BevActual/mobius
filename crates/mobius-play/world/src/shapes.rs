//! What a kind of thing is solid as: Rapier's shapes for 3D's objects. A cube, sphere, cylinder or cone is that shape;
//! a mesh is its own triangles when it stays and a rounded lump round it when it falls.
use crate::files::{Kind, Object, Shape};
use crate::physics::{Pose, Vector};
use rapier3d_f64::prelude::SharedShape;
use std::f64::consts::FRAC_PI_2;

/// Corners of a cone, or of a cylinder that is wider one way: enough that feet do not feel them.
const ROUND: usize = 24;

fn one(o: &Object, size: f64, falls: bool) -> Option<(Pose, SharedShape)> {
    let s = Vector::from(o.scale).abs().max(Vector::splat(1e-4)) * size;
    let mut pose = o.pose();
    pose.translation *= size;
    // Rapier's cylinders stand along y; 3D's along z.
    let stood = |p: Pose| p * Pose::rotation(Vector::X * FRAC_PI_2);
    let ring = |z: f64| (0..ROUND).map(move |i| { let a = i as f64 / ROUND as f64 * FRAC_PI_2 * 4.0; Vector::new(a.cos() * s.x, a.sin() * s.y, z) });
    let round = (s.x - s.y).abs() < 1e-6;
    Some(match o.kind {
        Shape::Cube => (pose, SharedShape::cuboid(s.x, s.y, s.z)),
        Shape::Plane => (pose, SharedShape::cuboid(s.x, s.y, 0.01)),
        Shape::Sphere if round && (s.x - s.z).abs() < 1e-6 => (pose, SharedShape::ball(s.x)),
        Shape::Cylinder if round => (stood(pose), SharedShape::cylinder(s.z, s.x)),
        Shape::Cone if round => (stood(pose), SharedShape::cone(s.z, s.x)),
        Shape::Cylinder => (pose, SharedShape::convex_hull(&ring(-s.z).chain(ring(s.z)).collect::<Vec<_>>())?),
        Shape::Cone => (pose, SharedShape::convex_hull(&ring(-s.z).chain([Vector::Z * s.z]).collect::<Vec<_>>())?),
        Shape::Sphere => {
            let rows = (1..8).flat_map(|k| { let a = (f64::from(k) / 8.0 - 0.5) * FRAC_PI_2 * 2.0; ring(a.sin() * s.z).map(move |p| Vector::new(p.x * a.cos(), p.y * a.cos(), p.z)) });
            (pose, SharedShape::convex_hull(&rows.chain([Vector::Z * s.z, Vector::Z * -s.z]).collect::<Vec<_>>())?)
        }
        // Three's ring has a tube two fifths as thick as it is wide; a hull is near enough to stand on.
        Shape::Torus => (pose, SharedShape::convex_hull(&ring(-0.4 * s.z).chain(ring(0.4 * s.z)).map(|p| Vector::new(p.x * 1.4, p.y * 1.4, p.z)).collect::<Vec<_>>())?),
        Shape::Mesh => {
            let m = o.mesh.as_ref()?;
            let corners: Vec<Vector> = m.positions.as_chunks::<3>().0.iter().map(|&p| Vector::from(p) * s).collect();
            let shape = if falls { SharedShape::convex_hull(&corners)? } else { SharedShape::trimesh(corners, m.indices.as_chunks::<3>().0.to_vec()).ok()? };
            (pose, shape)
        }
    })
}

/// The solid parts of a kind at one size, each where it is from the thing's own place.
pub fn solid(kind: &Kind, size: f64, falls: bool) -> Vec<(Pose, SharedShape)> {
    // A picture is solid nearly to its edges, as one sees it.
    if kind.body.solid.is_none() && kind.look.objects.is_empty() && let Some(d) = &kind.look.drawn {
        let (wide, high, deep) = (d.wide * size * 0.45, d.high * size * 0.475, crate::flat::DEEP);
        return vec![(Pose::from_translation(Vector::Z * high), SharedShape::cuboid(wide, deep, high))];
    }
    kind.body.solid.as_ref().unwrap_or(&kind.look.objects).iter().filter_map(|o| one(o, size, falls)).collect()
}
