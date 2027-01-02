//! Who goes limp when no heart is left: no longer a thing of the game, which has done with it, but a body that falls over
//! the way it was hit, lies there for a while, and is gone.
use crate::files::Pack;
use crate::held;
use crate::minds::Mind;
use crate::physics::{Falls, Physics, Pose, Solid, Vector, rapier::*};
use crate::rules::{Happened, What};
use crate::things::{Place, Playing, Size, Thing, Was};
use crate::{DT, shapes, things};
use bevy_ecs::prelude::*;
use std::sync::Arc;

/// How many lie about at once: the first goes when there is one more.
const MOST: usize = 16;

#[derive(Component, Clone, Debug)]
pub struct Fallen {
    pub kind: usize,
    id: Arc<str>,
    /// How it was pushed, in metres a second: whoever has bones falls by them from this.
    pub push: Vector,
    /// How long it still lies there, in seconds.
    pub left: f64,
}

/// It is no thing any more, and falls.
pub(crate) fn fall(world: &mut World, e: Entity, lies: f64) {
    let Some((Thing { id, kind }, at)) = world.query::<(&Thing, &Place)>().get(world, e).ok().map(|(t, p)| (t.clone(), *p)) else { return };
    let Playing(pack) = world.resource::<Playing>().clone();
    let you = world.query_filtered::<&Place, With<crate::Player>>().iter(world).next().map(|p| p.at);
    let mind = world.get::<Mind>(e).cloned();
    let flat = |v: Vector| Vector::new(v.x, if pack.game.flat.is_some() { 0.0 } else { v.y }, 0.0);
    let away = mind.as_ref().map(|m| flat(m.pushed())).filter(|v| v.length() > 0.5).or_else(|| you.map(|y| flat(at.at - y))).unwrap_or(Vector::ZERO).normalize_or_zero();
    let push = away * 3.4 + Vector::Z * 2.2;
    let size = world.get::<Size>(e).map_or(1.0, |s| s.0);
    things::drop_solid(world, e);
    world.entity_mut(e).remove::<(Solid, Thing, Mind, held::Hung)>();
    let body = body(&mut world.resource_mut::<Physics>(), &pack, kind, size, at, mind.map(|m| (m.wide, m.tall)), push, e);
    world.entity_mut(e).insert((Falls, Was(at), Solid(body), Fallen { kind, id, push, left: lies }));
    let mut all: Vec<(Entity, f64)> = world.query::<(Entity, &Fallen)>().iter(world).filter(|(o, _)| *o != e).map(|(o, f)| (o, f.left)).collect();
    all.sort_by(|a, b| a.1.total_cmp(&b.1));
    for (o, _) in all.iter().take((all.len() + 1).saturating_sub(MOST)) { things::take(world, *o) }
}

#[expect(clippy::too_many_arguments, reason = "all that a body is made from")]
fn body(physics: &mut Physics, pack: &Pack, kind: usize, size: f64, at: Place, large: Option<(f64, f64)>, push: Vector, e: Entity) -> RigidBodyHandle {
    let (k, sheet) = (&pack.kinds[kind], pack.game.flat.is_some());
    let mut parts = if k.look.model.is_some() { Vec::new() } else { shapes::solid(k, size, true) };
    if parts.is_empty() { let (wide, tall) = large.unwrap_or((0.3 * size, 1.0 * size)); let wide = wide * 0.75; parts.push((Pose::IDENTITY, SharedShape::capsule(Vector::Z * wide, Vector::Z * (tall - wide).max(wide + 0.01), wide))) }
    let spin = Vector::Z.cross(push).normalize_or_zero() * 3.2;
    let made = RigidBodyBuilder::dynamic().ccd_enabled(true).angular_damping(1.2).linear_damping(0.2).enabled_translations(true, !sheet, true).enabled_rotations(!sheet, true, !sheet).linvel(push).angvel(spin).pose(Pose::from_parts(at.at, at.turn));
    let body = physics.0.insert_body(made);
    let kg = k.body.kg.unwrap_or(40.0).clamp(1e-3, 1e9) * size.powi(3) / parts.len() as f64;
    for (on, shape) in parts { physics.0.insert_collider(ColliderBuilder::new(shape).position(on).mass(kg).friction(0.9).user_data(u128::from(e.to_bits())).collision_groups(held::limp()), Some(body)); }
    body
}

/// They lie there, and after a while they are gone in a puff.
pub fn lie(world: &mut World) {
    let all: Vec<Entity> = { let mut q = world.query::<(Entity, &mut Fallen)>(); q.iter_mut(world).filter_map(|(e, mut f)| { f.left -= DT; (f.left <= 0.0).then_some(e) }).collect() };
    for e in all {
        if let Some((f, at)) = world.query::<(&Fallen, &Place)>().get(world, e).ok().map(|(f, p)| (f.clone(), p.at)) { world.resource_mut::<Happened>().0.push(What::Ended { what: f.id, kind: f.kind, at, bursts: false }) }
        things::take(world, e);
    }
}

/// Nobody lies there any more: it is another moment, or begins again.
pub(crate) fn clear(world: &mut World) { let all: Vec<Entity> = world.query_filtered::<Entity, With<Fallen>>().iter(world).collect(); for e in all { things::take(world, e) } }
