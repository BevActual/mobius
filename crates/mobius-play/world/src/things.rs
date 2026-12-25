//! The things in a game: each is a number with parts (its place, its kind, its body), kept so that thousands alike are
//! worked through together. `begin` puts a game in a world, and `step` is everything that happens in a sixtieth of a second.
use crate::files::{Does, Pack, Stands, turned};
use crate::physics::{self, Falls, Physics, Pose, Rotation, Solid, Travelling, Vector};
use crate::player::{self, Keys, Player};
use crate::rules::{self, Happened, Score, Steps, Touching};
use crate::{shapes, squares};
use bevy_ecs::prelude::*;
use bevy_ecs::schedule::{ScheduleLabel, SingleThreadedExecutor};
use rapier3d_f64::prelude::{ColliderBuilder, CoefficientCombineRule, QueryFilter, Ray, RigidBodyBuilder, SharedShape};
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

#[derive(Component, Clone, Copy, Debug, PartialEq)]
pub struct Place { pub at: Vector, pub turn: Rotation }
/// Where a thing that moves was one step ago: what is drawn is between the two.
#[derive(Component, Clone, Copy)]
pub struct Was(pub Place);
#[derive(Component, Clone, Copy)]
pub struct Size(pub f64);
#[derive(Component, Clone)]
pub struct Thing { pub id: Arc<str>, pub kind: usize }
#[derive(Component)]
pub struct Lit;

/// The game being played, as its files have it.
#[derive(Resource, Clone)]
pub struct Playing(pub Arc<Pack>);
#[derive(Resource, Clone)]
pub struct Rules(pub Arc<Steps>);
#[derive(Resource, Default)]
pub struct Clock { pub tick: u64 }
#[derive(Resource, Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum State { #[default] Going, Won }
/// What has changed about a thing since the game's files, so that it is still so when its square comes back.
#[derive(Clone, Copy, Default)]
pub struct Changed { pub lit: bool, pub gone: bool, pub place: Option<Place> }
#[derive(Resource, Default)]
pub struct Known {
    pub changed: HashMap<Arc<str>, Changed>,
    /// How many of each kind there are in the whole game, and how many of them are lit.
    pub all: BTreeMap<usize, i64>,
    pub lit: BTreeMap<usize, i64>,
}
/// Shapes already made, by kind, size and whether it falls: ten thousand trees share one.
#[derive(Resource, Default)]
pub struct Shapes(HashMap<(usize, u64, bool), Arc<[(Pose, SharedShape)]>>);

#[derive(ScheduleLabel, Clone, Debug, PartialEq, Eq, Hash)]
pub struct Step;

/// Starts a game in `world`, which may already hold other things.
pub fn begin(world: &mut World, pack: Arc<Pack>) -> Result<(), String> {
    let steps = rules::compile(&pack)?;
    // Working through many things on every core needs somewhere to do it; the window has made it already.
    bevy_tasks::ComputeTaskPool::get_or_init(bevy_tasks::TaskPool::default);
    world.insert_resource(Rules(Arc::new(steps)));
    world.insert_resource(Playing(pack));
    world.init_resource::<Keys>();
    world.init_resource::<Happened>();
    let mut schedule = Schedule::new(Step);
    // One after another, in this order, every time: the order is part of what a game is.
    schedule.set_executor(SingleThreadedExecutor::new());
    schedule.add_systems((physics::remember, physics::travel, player::go, physics::fall, squares::near, rules::touch, rules::run, tick).chain());
    world.add_schedule(schedule);
    start_again(world);
    Ok(())
}

/// The game from its beginning.
pub fn start_again(world: &mut World) {
    let old: Vec<Entity> = world.query_filtered::<Entity, Or<(With<Thing>, With<Player>)>>().iter(world).collect();
    for e in old { world.despawn(e); }
    let Playing(pack) = world.resource::<Playing>().clone();
    let mut known = Known::default();
    for t in pack.squares.values().flatten() {
        if let Some(k) = pack.kind(&t.kind) { *known.all.entry(k).or_default() += 1 }
    }
    world.insert_resource(known);
    world.insert_resource(Physics::default());
    world.insert_resource(Shapes::default());
    world.insert_resource(Clock::default());
    world.insert_resource(State::Going);
    world.insert_resource(Score::default());
    world.insert_resource(Touching::default());
    world.insert_resource(squares::Squares::default());
    player::enter(world, &pack);
    squares::all_near(world);
}

/// Puts changed files in the place of the ones being played, and plays on: the player stays where it is, what was lit
/// stays lit, and what was counted stays counted. A thing whose place was changed goes to its new one.
pub fn change(world: &mut World, pack: Arc<Pack>) -> Result<(), String> {
    let steps = Arc::new(rules::compile(&pack)?);
    let Playing(was) = world.resource::<Playing>().clone();
    let who = world.query::<(&Player, &Place)>().iter(world).next().map(|(p, at)| (p.clone(), *at));
    // Taking what falls out of the world is what remembers where it lies.
    let falling: Vec<Entity> = world.query_filtered::<Entity, With<Falls>>().iter(world).collect();
    for e in falling { take(world, e) }
    let mut changed = std::mem::take(&mut world.resource_mut::<Known>().changed);
    let (state, tick) = (*world.resource::<State>(), world.resource::<Clock>().tick);
    let Rules(old) = world.resource::<Rules>().clone();
    let score = std::mem::take(&mut world.resource_mut::<Score>().0);
    let touching = world.resource::<Touching>().carried(&was.rules, &pack.rules);

    world.insert_resource(Rules(steps.clone()));
    world.insert_resource(Playing(pack.clone()));
    start_again(world);

    let before: HashMap<&str, &Stands> = was.stands().map(|t| (t.id.as_str(), t)).collect();
    let now: HashMap<&str, &Stands> = pack.stands().map(|t| (t.id.as_str(), t)).collect();
    changed.retain(|id, c| {
        let (Some(a), Some(b)) = (before.get(&**id), now.get(&**id)) else { return false };
        if a.at != b.at || a.turn != b.turn { c.place = None }
        a.kind == b.kind
    });
    let mut known = world.resource_mut::<Known>();
    for (id, c) in &changed {
        if c.lit && let Some(k) = now.get(&**id).and_then(|t| pack.kind(&t.kind)) { *known.lit.entry(k).or_default() += 1 }
    }
    known.changed = changed;
    world.insert_resource(Score(steps.counts.iter().map(|name| old.counts.iter().position(|c| c == name).and_then(|i| score.get(i)).copied().unwrap_or(0)).collect()));
    world.insert_resource(touching);
    world.insert_resource(state);
    world.insert_resource(Clock { tick });
    let who = who.map(|(mut p, at)| {
        // The ground it last stood on may be gone; then it goes back to where the game starts.
        let there = |p: &Place| world.resource::<Physics>().0.cast_ray(&Ray::new(p.at + Vector::Z * 0.2, -Vector::Z), 1.0, true, QueryFilter::only_fixed().exclude_sensors()).is_some();
        if !there(&p.firm) { p.firm = Place { at: Vector::from(pack.game.start), turn: Rotation::from_rotation_z(pack.game.facing.to_radians()) } }
        (p, at)
    });
    if let Some((p, at)) = who { player::take_over(world, &p, at) }
    // What stands near was put in before what had changed was known, and from where the game starts.
    let old: Vec<Entity> = world.query_filtered::<Entity, With<Thing>>().iter(world).collect();
    for e in old { drop_solid(world, e); world.despawn(e); }
    world.insert_resource(squares::Squares::default());
    squares::all_near(world);
    Ok(())
}

fn drop_solid(world: &mut World, e: Entity) {
    if let Some(Solid(body)) = world.get::<Solid>(e).copied() { world.resource_mut::<Physics>().0.remove_body(body); }
}

/// Moves the game on by one step.
pub fn step(world: &mut World) { world.run_schedule(Step) }

fn tick(mut clock: ResMut<Clock>) { clock.tick += 1 }

/// Puts one thing in the world. `None` when it is gone from the game.
pub fn stand(world: &mut World, stands: &Stands) -> Option<Entity> {
    let Playing(pack) = world.resource::<Playing>().clone();
    let k = pack.kind(&stands.kind)?;
    let kind = &pack.kinds[k];
    let id: Arc<str> = stands.id.as_str().into();
    let changed = world.resource::<Known>().changed.get(&id).copied().unwrap_or_default();
    if changed.gone { return None }
    let place = changed.place.unwrap_or(Place { at: Vector::from(stands.at), turn: turned(stands.turn) });
    let falls = kind.body.does == Does::Falls && stands.travels.is_none();
    let mut e = world.spawn((place, Size(stands.size), Thing { id, kind: k }));
    if falls { e.insert((Falls, Was(place))); }
    let travelling = stands.travels.map(|t| Travelling { from: place.at, by: Vector::from(t.by), seconds: t.seconds });
    if let Some(t) = travelling { e.insert((t, Was(place))); }
    if changed.lit { e.insert(Lit); }
    let e = e.id();
    if kind.body.does == Does::Nothing && kind.body.near.is_none() { return Some(e) }

    let parts = world.resource_mut::<Shapes>().0.entry((k, stands.size.to_bits(), falls)).or_insert_with(|| if kind.body.does == Does::Nothing { Arc::new([]) } else { shapes::solid(kind, stands.size, falls).into() }).clone();
    let tag = u128::from(e.to_bits());
    let pose = Pose::from_parts(place.at, place.turn);
    let mut physics = world.resource_mut::<Physics>();
    let body = if falls { RigidBodyBuilder::dynamic().ccd_enabled(true).angular_damping(0.3).linear_damping(0.05) } else if travelling.is_some() { RigidBodyBuilder::kinematic_position_based() } else { RigidBodyBuilder::fixed() };
    let handle = physics.0.insert_body(body.pose(pose));
    let kg = kind.body.kg.unwrap_or(10.0).clamp(1e-3, 1e9) * stands.size.powi(3) / parts.len().max(1) as f64;
    for (at, shape) in parts.iter() {
        let made = ColliderBuilder::new(shape.clone()).position(*at).user_data(tag).friction(kind.body.grip.unwrap_or(0.7).clamp(0.0, 2.0)).restitution(kind.body.bounce.unwrap_or(0.1).clamp(0.0, 1.0)).restitution_combine_rule(CoefficientCombineRule::Max);
        physics.0.insert_collider(if falls { made.mass(kg) } else { made }, Some(handle));
    }
    if let Some(near) = kind.body.near { physics.0.insert_collider(ColliderBuilder::ball(near.clamp(0.01, 1e3) * stands.size).sensor(true).user_data(tag), Some(handle)); }
    world.entity_mut(e).insert(Solid(handle));
    Some(e)
}

/// Takes a thing out of the world. When only its square has gone, it is remembered where it is.
pub fn take(world: &mut World, e: Entity) {
    let Ok(entity) = world.get_entity(e) else { return };
    let fell = entity.contains::<Falls>().then(|| entity.get::<Place>().copied()).flatten();
    if let (Some(place), Some(id)) = (fell, entity.get::<Thing>().map(|t| t.id.clone())) { world.resource_mut::<Known>().changed.entry(id).or_default().place = Some(place) }
    drop_solid(world, e);
    world.despawn(e);
}
