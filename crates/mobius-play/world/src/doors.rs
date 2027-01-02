//! Getting into what goes on wheels and out of it again. What one sits in is the one you play until one gets out: it is
//! gone from where it stood, and stands where it was left.
use crate::drive::{self, Car};
use crate::physics::{Physics, Pose, Rotation, Solid, Vector, rapier::{QueryFilter, Ray}};
use crate::player::{self, Keys, Player};
use crate::rules::{Happened, What};
use crate::things::{self, Known, Place, Playing, State, Thing};
use bevy_ecs::prelude::*;
use std::sync::Arc;

/// How near one has to be, in metres from its sides, and how fast it may still go to get out.
const NEAR: f64 = 1.3;
pub const SLOW: f64 = 5.0;

#[derive(Resource, Clone, Debug, Default, PartialEq)]
pub struct Doors {
    /// The thing one sits in, by its name in the game.
    pub inside: Option<Arc<str>>,
    /// Those one got out of, which stand where they were left whatever square that is in.
    pub left: Vec<Arc<str>>,
    held: bool,
}

/// How far somebody at `at` is from the sides of a car, if near enough to get in.
pub fn reach(at: Vector, car: &Car, place: &Place) -> Option<f64> {
    let own = place.turn.inverse() * (at - place.at) - Vector::new(car.build.middle.x, car.build.middle.y, 0.0);
    let (x, y) = ((own.x.abs() - car.build.half.x).max(0.0), (own.y.abs() - car.build.half.y).max(0.0));
    let far = x.hypot(y);
    (far < NEAR && own.z.abs() < 1.5).then_some(far)
}
/// Whether one can get in and out of what is of a kind.
pub fn opens(pack: &crate::Pack, kind: usize) -> bool { pack.kinds[kind].drive.is_some_and(|d| d.enter) }

pub fn go(world: &mut World) {
    let asked = world.resource::<Keys>().enter;
    let mut doors = world.resource_mut::<Doors>();
    let pressed = asked && !doors.held;
    if doors.held != asked { doors.held = asked }
    if !pressed || *world.resource::<State>() != State::Going { return }
    if let Some(id) = world.resource::<Doors>().inside.clone() { get_out(world, &id); return }
    let Playing(pack) = world.resource::<Playing>().clone();
    let Some(at) = world.query_filtered::<&Place, (With<Player>, Without<Car>)>().iter(world).next().map(|p| p.at) else { return };
    let near = world.query_filtered::<(Entity, &Thing, &Place, &Car), Without<Player>>().iter(world).filter(|(_, t, ..)| opens(&pack, t.kind)).filter_map(|(e, t, p, c)| Some((reach(at, c, p)?, e, t.clone(), *p))).min_by(|a, b| a.0.total_cmp(&b.0).then_with(|| a.2.id.cmp(&b.2.id)));
    let Some((_, e, thing, place)) = near else { return };
    let size = world.get::<things::Size>(e).map_or(1.0, |s| s.0);
    things::take(world, e);
    world.resource_mut::<Known>().changed.entry(thing.id.clone()).or_default().gone = true;
    let mut doors = world.resource_mut::<Doors>();
    doors.left.retain(|l| *l != thing.id);
    doors.inside = Some(thing.id);
    seat(world, Some((thing.kind, size)), place);
    world.resource_mut::<Happened>().0.push(What::GotIn);
}

fn get_out(world: &mut World, id: &Arc<str>) {
    let Some((place, car)) = world.query_filtered::<(&Place, &Car), With<Player>>().iter(world).next().map(|(p, c)| (*p, c.clone())) else { return };
    if car.speed.abs() > SLOW { return }
    let b = &car.build;
    let figure = *world.resource::<crate::flat::Figure>();
    let own = world.query_filtered::<&Solid, With<Player>>().iter(world).next().map(|s| s.0);
    let physics = world.resource::<Physics>();
    let filter = QueryFilter::default().exclude_sensors();
    let still = physics.0.query_pipeline_with_filter(if let Some(own) = own { filter.exclude_rigid_body(own) } else { filter });
    // To its left, as most get out, or wherever there is room.
    let sides = [(0.0, b.half.y + 0.65), (0.0, -b.half.y - 0.65), (-b.half.x - 0.7, 0.0), (b.half.x + 0.7, 0.0)];
    let found = sides.into_iter().find_map(|(x, y)| {
        let top = place.at + place.turn * (Vector::new(b.middle.x + x, b.middle.y + y, 0.0)) + Vector::Z * 1.6;
        let (_, far) = still.cast_ray(&Ray::new(top, -Vector::Z), 4.0, true)?;
        let foot = top - Vector::Z * (far - 0.05);
        still.intersect_shape(Pose::from_translation(foot + Vector::Z * 0.1), &figure.shape(0.0)).next().is_none().then_some(foot)
    });
    let foot = found.unwrap_or(place.at + Vector::Z * (b.middle.z + b.half.z + 0.1));
    {
        let mut known = world.resource_mut::<Known>();
        let was = known.changed.entry(id.clone()).or_default();
        (was.gone, was.place) = (false, Some(place));
    }
    let mut doors = world.resource_mut::<Doors>();
    doors.inside = None;
    if !doors.left.contains(id) { doors.left.push(id.clone()) }
    seat(world, None, Place { at: foot, turn: drive::level(place.turn) });
    stand_left(world);
    world.resource_mut::<Happened>().0.push(What::GotOut);
}

/// What one got out of stands where that was, unless it does already.
pub(crate) fn stand_left(world: &mut World) {
    let Playing(pack) = world.resource::<Playing>().clone();
    for id in world.resource::<Doors>().left.clone() {
        if stands(world, &id) { continue }
        if let Some(t) = pack.stands().find(|t| t.id == *id) { things::stand(world, t); }
    }
}
/// One that was left is not put in again by the square it came from.
pub(crate) fn is_left(world: &mut World, id: &Arc<str>) -> bool { world.get_resource::<Doors>().is_some_and(|d| d.left.contains(id)) && stands(world, id) }
fn stands(world: &mut World, id: &Arc<str>) -> bool { world.query::<&Thing>().iter(world).any(|t| t.id == *id) }

/// The one you play is in a car of this kind and size, or as the game has it.
fn seat(world: &mut World, car: Option<(usize, f64)>, place: Place) {
    let Playing(pack) = world.resource::<Playing>().clone();
    let Some((e, mut p)) = world.query::<(Entity, &Player)>().iter(world).next().map(|(e, p)| (e, p.clone())) else { return };
    if let Some(Solid(body)) = world.get::<Solid>(e).copied() { world.resource_mut::<Physics>().0.remove_body(body); }
    world.despawn(e);
    let a = place.turn * Vector::X;
    (p.speed, p.firm, p.facing) = (Vector::ZERO, Place { at: place.at, turn: Rotation::from_rotation_z(libm::atan2(a.y, a.x)) }, libm::atan2(a.y, a.x));
    player::make(world, &pack, car, place, p);
}
/// As it was in a moment: in the same one, or in none.
pub(crate) fn be(world: &mut World, was: &Doors) {
    let Playing(pack) = world.resource::<Playing>().clone();
    let now = world.resource::<Doors>().inside.clone();
    if now != was.inside {
        let to = was.inside.as_ref().and_then(|id| pack.stands().find(|t| t.id == **id)).and_then(|t| Some((pack.kind(&t.kind).filter(|k| opens(&pack, *k))?, t.size)));
        let at = world.query_filtered::<&Place, With<Player>>().iter(world).next().copied();
        if let Some(at) = at { seat(world, to, at) }
        let inside = was.inside.clone().filter(|_| to.is_some());
        *world.resource_mut::<Doors>() = Doors { inside, ..was.clone() };
    } else { *world.resource_mut::<Doors>() = was.clone() }
}
