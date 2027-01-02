//! Ropes: each a round length from where it hangs to what hangs on it, straight when it is pulled and sagging when not.
use crate::show::{Between, Do, Origin, StandsDrawn};
use crate::{colour, gl};
use bevy::asset::RenderAssetUsages;
use bevy::camera::visibility::NoFrustumCulling;
use bevy::mesh::{Indices, PrimitiveTopology};
use bevy::prelude::*;
use play_world::held::{Hung, Rope, ropes};
use play_world::Vector;
use std::collections::HashMap;

const ALONG: usize = 14;
const ROUND: usize = 7;

/// What is drawn of each, by the thing that hangs on it, and how it lay when that was made.
#[derive(Resource, Default)]
struct Drawn(HashMap<Entity, (Entity, Handle<Mesh>, Rope, Origin)>);

pub fn plugin(app: &mut App) { app.init_resource::<Drawn>().add_systems(Update, draw.in_set(Do::Show).after(StandsDrawn)); }

/// The line it lies in: as deep as a rope of its length hangs, near enough.
fn line(r: &Rope) -> Vec<Vector> {
    let far = r.from.distance(r.to);
    let sag = ((r.long * r.long - far * far).max(0.0) * 3.0 / 16.0).sqrt() * if r.long > far * 1.02 { 1.0 } else { 0.0 };
    (0..=ALONG).map(|i| { let t = i as f64 / ALONG as f64; r.from.lerp(r.to, t) - Vector::Z * (4.0 * t * (1.0 - t) * sag) }).collect()
}

fn mesh(r: &Rope, origin: Origin) -> Mesh {
    let line: Vec<Vec3> = line(r).into_iter().map(|p| { let p = p - origin.0; gl(Vec3::new(p.x as f32, p.y as f32, p.z as f32)) }).collect();
    let thick = r.thick as f32 / 2.0;
    let (mut at, mut out, mut of, mut all) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let mut far = 0.0;
    for (i, p) in line.iter().enumerate() {
        let way = (line[(i + 1).min(ALONG)] - line[i.saturating_sub(1)]).try_normalize().unwrap_or(Vec3::Y);
        let side = way.any_orthonormal_vector();
        let other = way.cross(side);
        if i > 0 { far += p.distance(line[i - 1]) }
        for n in 0..=ROUND {
            let a = n as f32 / ROUND as f32 * std::f32::consts::TAU;
            let o = side * a.cos() + other * a.sin();
            at.push(*p + o * thick);
            out.push(o);
            of.push([n as f32 / ROUND as f32, far]);
        }
    }
    let row = ROUND as u32 + 1;
    for i in 0..ALONG as u32 { for n in 0..ROUND as u32 { let (a, b) = (i * row + n, (i + 1) * row + n); all.extend([a, a + 1, b, a + 1, b + 1, b]) } }
    Mesh::new(PrimitiveTopology::TriangleList, RenderAssetUsages::RENDER_WORLD).with_inserted_attribute(Mesh::ATTRIBUTE_POSITION, at).with_inserted_attribute(Mesh::ATTRIBUTE_NORMAL, out).with_inserted_attribute(Mesh::ATTRIBUTE_UV_0, of).with_inserted_indices(Indices::U32(all))
}

fn draw(world: &mut World) {
    if world.resource::<Drawn>().0.is_empty() && world.query_filtered::<(), With<Hung>>().iter(world).next().is_none() { return }
    let (part, origin) = (world.resource::<Between>().part, *world.resource::<Origin>());
    let now = ropes(world, part);
    let mut had = std::mem::take(&mut world.resource_mut::<Drawn>().0);
    let mut drawn = HashMap::new();
    for (e, rope) in now {
        // One that hangs still is not made again.
        let still = |w: &(Entity, Handle<Mesh>, Rope, Origin)| w.3 == origin && w.2.from.distance(rope.from) + w.2.to.distance(rope.to) < 1e-5 && w.2.long == rope.long;
        let was = match had.remove(&e) { Some(w) if still(&w) => { drawn.insert(e, w); continue } other => other };
        let made = mesh(&rope, origin);
        let (shown, handle) = if let Some((shown, handle, ..)) = was {
            let _ = world.resource_mut::<Assets<Mesh>>().insert(&handle, made);
            (shown, handle)
        } else {
            let hue = world.get::<Hung>(e).and_then(|h| h.by.colour.clone()).map_or(Color::srgb(0.46, 0.34, 0.22), |c| colour(&c));
            let handle = world.resource_mut::<Assets<Mesh>>().add(made);
            let looks = world.resource_mut::<Assets<StandardMaterial>>().add(StandardMaterial { base_color: hue, perceptual_roughness: 0.9, ..default() });
            (world.spawn((Mesh3d(handle.clone()), MeshMaterial3d(looks), NoFrustumCulling)).id(), handle)
        };
        drawn.insert(e, (shown, handle, rope, origin));
    }
    for (shown, ..) in had.into_values() { world.despawn(shown); }
    world.resource_mut::<Drawn>().0 = drawn;
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_rope_that_is_pulled_is_straight_and_a_longer_one_sags() {
        let rope = |long: f64| Rope { thick: 0.05, from: Vector::new(0.0, 0.0, 4.0), to: Vector::new(3.0, 0.0, 4.0), long };
        assert!(line(&rope(3.0)).iter().all(|p| (p.z - 4.0).abs() < 1e-9));
        let low = line(&rope(3.6));
        let long: f64 = low.windows(2).map(|w| w[0].distance(w[1])).sum();
        assert!(low[ALONG / 2].z < 3.3 && (long - 3.6).abs() < 0.15, "{long}");
    }
}
