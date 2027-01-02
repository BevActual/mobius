//! The things in a game: each is a number with parts (its place, its kind, its body), kept so that thousands alike are
//! worked through together. `begin` puts a game in a world, and `step` is everything that happens in a sixtieth of a second.
use crate::files::{Does, Holds, Pack, Stands, turned};
use crate::physics::{self, Falls, Physics, Pose, Rotation, Solid, Travelling, Vector};
use crate::player::{self, Keys, Player};
use crate::rules::{self, Happened, Score, Steps, Touching};
use crate::minds::{self, Mind};
use crate::drive::{self, Car, Roads};
use crate::{DT, doors, fallen, feats, flat, files, held, race, shapes, squares};
use bevy_ecs::prelude::*;
use bevy_ecs::schedule::{ScheduleLabel, SingleThreadedExecutor};
use rapier3d_f64::prelude::{ColliderBuilder, CoefficientCombineRule, InteractionGroups, MassProperties, QueryFilter, Ray, RigidBodyBuilder, SharedShape};
use std::collections::{BTreeMap, HashMap, HashSet};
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
/// Its ground was shaped by hand, by these strokes.
#[derive(Component, Clone, PartialEq)]
pub struct Shaped(pub Arc<[crate::ground::Stroke]>);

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
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Changed { pub lit: bool, pub gone: bool, /** How many of its hearts it has lost. */ pub hurt: u32, pub place: Option<Place>, /** Which mood a rule gave them. */ pub feels: Option<u8> }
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

#[derive(Resource, Default, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Hearts(pub u32);
/// On the way to another level: which, and in how many seconds.
#[derive(Resource, Default, Clone, Debug)]
pub struct Leaving(pub Option<(Arc<str>, f64)>);
/// What was done in the levels that were left.
#[derive(Resource, Default, Clone)]
pub struct Elsewhere(pub BTreeMap<String, Done>);
#[derive(Default, Clone)]
pub struct Done { pub changed: HashMap<Arc<str>, Changed>, pub done: HashSet<(usize, Option<Arc<str>>)> }

#[derive(ScheduleLabel, Clone, Debug, PartialEq, Eq, Hash)]
pub struct Step;

/// Starts a game in `world`, in the level `pack` is at, which may already hold other things.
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
    schedule.add_systems((physics::remember, physics::travel, minds::go, doors::go, feats::go, player::go, drive::go, minds::fly, feats::fly, held::hold, physics::fall, drive::went, squares::near, race::run, rules::touch, rules::run, feats::ends, fallen::lie, leave, tick).chain());
    world.add_schedule(schedule);
    start_level(world);
    Ok(())
}

/// The game from its beginning, in its first level.
pub fn start_again(world: &mut World) {
    let Playing(pack) = world.resource::<Playing>().clone();
    if pack.level != files::FIRST && let Some(first) = pack.at(files::FIRST) { lay(world, Arc::new(first)) }
    start_level(world);
}
/// The level that is played, from its beginning, as if nothing had been done before it.
pub fn start_level(world: &mut World) {
    world.insert_resource(Score::default());
    world.insert_resource(Elsewhere::default());
    world.insert_resource(State::Going);
    let hearts = world.resource::<Playing>().0.game.hearts;
    world.insert_resource(Hearts(hearts));
    enter(world);
}
/// One of its levels from its beginning, as if nothing had been done before it.
pub fn start_at(world: &mut World, level: &str) -> bool {
    let Playing(pack) = world.resource::<Playing>().clone();
    if pack.level != level { let Some(there) = pack.at(level) else { return false }; lay(world, Arc::new(there)) }
    start_level(world);
    true
}
/// Puts the one you play on firm ground just out of sight of a thing, facing it, to try that one.
pub fn start_near(world: &mut World, id: &str) -> bool {
    let Playing(pack) = world.resource::<Playing>().clone();
    let Some(thing) = pack.stands().find(|t| t.id == id) else { return false };
    let (at, sees) = (Vector::from(thing.at), pack.kind(&thing.kind).and_then(|k| pack.kinds[k].mind.as_ref()).map_or(3.0, |m| m.sees));
    // What stands there is known once what touches has gone a step.
    step(world);
    let physics = world.resource::<Physics>();
    let (still, shape) = (physics.0.query_pipeline_with_filter(QueryFilter::default().exclude_sensors()), flat::Figure::of(&pack).shape(0.0));
    let flat = pack.game.flat.is_some();
    let found = [1.5, 0.5, -1.0, -2.5].into_iter().map(|more| (sees + more).max(1.6)).flat_map(|far| (0..if flat { 2 } else { 16 }).map(move |i| (far, f64::from(i) * std::f64::consts::TAU / if flat { 2.0 } else { 16.0 }))).find_map(|(far, way)| {
        let top = at + Vector::new(libm::cos(way) * far, libm::sin(way) * far, 2.0);
        let (_, hit) = still.cast_ray_and_get_normal(&Ray::new(top, -Vector::Z), 4.0, true)?;
        let foot = top - Vector::Z * (hit.time_of_impact - 0.05);
        let free = hit.normal.z > 0.8 && still.intersect_shape(Pose::from_translation(foot + Vector::Z * 0.1), &shape).next().is_none();
        free.then(|| Place { at: foot, turn: Rotation::from_rotation_z(way + std::f64::consts::PI) })
    });
    let Some(place) = found else { return false };
    player::put(world, |_| place);
    for mut p in world.query::<&mut Player>().iter_mut(world) { (p.start, p.firm) = (place, place); let a = place.turn * Vector::X; p.facing = libm::atan2(a.y, a.x) }
    true
}
/// Play goes on from a place one points at, a little over the ground.
pub fn start_here(world: &mut World, at: [f64; 3], way: f64) {
    let place = Place { at: Vector::from(at) + Vector::Z * 0.05, turn: Rotation::from_rotation_z(way.to_radians()) };
    player::put(world, |_| place);
    for mut p in world.query::<&mut Player>().iter_mut(world) { (p.start, p.firm, p.facing) = (place, place, way.to_radians()) }
}
/// A level of the game is the one that is played, with its rules; what stands there comes with `enter`.
pub(crate) fn lay(world: &mut World, pack: Arc<Pack>) {
    // A game that was read has rules that can be used, in each of its levels.
    if let Ok(steps) = rules::compile(&pack) { world.insert_resource(Rules(Arc::new(steps))) }
    world.insert_resource(Playing(pack));
}

pub(crate) fn enter(world: &mut World) {
    let old: Vec<Entity> = world.query_filtered::<Entity, Or<(With<Thing>, With<Player>)>>().iter(world).collect();
    for e in old { world.despawn(e); }
    fallen::clear(world);
    let Playing(pack) = world.resource::<Playing>().clone();
    let mut known = Known::default();
    for t in pack.squares.values().flatten() {
        if let Some(k) = pack.kind(&t.kind) { *known.all.entry(k).or_default() += 1 }
    }
    world.insert_resource(known);
    let mut physics = Physics::default();
    world.insert_resource(held::Peg::put(&mut physics));
    world.insert_resource(physics);
    world.insert_resource(Shapes::default());
    world.insert_resource(minds::Ways::default());
    world.insert_resource(Clock::default());
    world.insert_resource(Touching::default());
    world.insert_resource(rules::Later::default());
    world.insert_resource(Leaving::default());
    world.insert_resource(squares::Squares::default());
    world.insert_resource(Roads::default());
    world.insert_resource(doors::Doors::default());
    world.insert_resource(feats::Made::default());
    flat::stand(world);
    player::enter(world, &pack);
    squares::all_near(world);
    race::begin(world);
}

/// What has been done in the level that is played.
pub fn done_here(world: &World) -> Done {
    let mut changed = world.resource::<Known>().changed.clone();
    // What one sits in is back where it stood.
    if let Some(id) = &world.resource::<doors::Doors>().inside { changed.remove(id); }
    // What was made is left behind.
    changed.retain(|id, _| !feats::made(id));
    Done { changed, done: world.resource::<Touching>().done.clone() }
}

/// On to another level, which is as it was left when one has been there before.
pub fn go_to(world: &mut World, level: &str) -> bool {
    let Playing(was) = world.resource::<Playing>().clone();
    let Some(pack) = was.at(level) else { return false };
    let here = done_here(world);
    world.resource_mut::<Elsewhere>().0.insert(was.level.clone(), here);
    let there = world.resource_mut::<Elsewhere>().0.remove(level).unwrap_or_default();
    lay(world, Arc::new(pack));
    enter(world);
    as_it_was(world, there);
    true
}
/// What was done in a level before is so again.
pub fn as_it_was(world: &mut World, done: Done) {
    if done.changed.is_empty() && done.done.is_empty() { return }
    let Playing(pack) = world.resource::<Playing>().clone();
    let mut known = world.resource_mut::<Known>();
    for t in pack.stands().filter(|t| done.changed.get(t.id.as_str()).is_some_and(|c| c.lit)) {
        if let Some(k) = pack.kind(&t.kind) { *known.lit.entry(k).or_default() += 1 }
    }
    known.changed = done.changed;
    world.resource_mut::<Touching>().done = done.done;
    stand_anew(world);
}
/// What stands near is put in once more, now that what changed about it is known.
pub(crate) fn stand_anew(world: &mut World) {
    let old: Vec<Entity> = world.query_filtered::<Entity, With<Thing>>().iter(world).collect();
    for e in old { drop_solid(world, e); world.despawn(e); }
    world.insert_resource(squares::Squares::default());
    squares::all_near(world);
    feats::stand_made(world);
    doors::stand_left(world);
    // Those one races against stand there by no file.
    if world.resource::<race::Race>().on { race::begin(world) }
}

fn leave(world: &mut World) {
    let Some((level, left)) = world.resource::<Leaving>().0.clone() else { return };
    if left > 0.0 { world.resource_mut::<Leaving>().0 = Some((level, left - DT)); return }
    world.resource_mut::<Leaving>().0 = None;
    if go_to(world, &level) { world.resource_mut::<Happened>().0.push(rules::What::Came(level)) }
}

/// Puts changed files in the place of the ones being played, and plays on: the player stays where it is, what was lit
/// stays lit, and what was counted stays counted. A thing whose place was changed goes to its new one.
pub fn change(world: &mut World, pack: Arc<Pack>) -> Result<(), String> {
    let Playing(was) = world.resource::<Playing>().clone();
    // In the level one is in, if the game still has it.
    let pack = if was.level == pack.level { pack } else { pack.at(&was.level).map_or(pack, Arc::new) };
    let steps = Arc::new(rules::compile(&pack)?);
    let who = world.query::<(&Player, &Place)>().iter(world).next().map(|(p, at)| (p.clone(), *at));
    let ride = race::keep(world);
    // Taking what falls out of the world is what remembers where it lies.
    let falling: Vec<Entity> = world.query_filtered::<Entity, With<Falls>>().iter(world).collect();
    for e in falling { take(world, e) }
    let mut changed = std::mem::take(&mut world.resource_mut::<Known>().changed);
    let (state, tick) = (*world.resource::<State>(), world.resource::<Clock>().tick);
    let Rules(old) = world.resource::<Rules>().clone();
    let score = std::mem::take(&mut world.resource_mut::<Score>().0);
    let touching = world.resource::<Touching>().carried(&was.rules, &pack.rules);
    // A rule that is another now does not go on with what it was before.
    let later = if was.same_rules(&pack) { std::mem::take(&mut *world.resource_mut::<rules::Later>()) } else { rules::Later::default() };

    let mut made = std::mem::take(&mut *world.resource_mut::<feats::Made>());
    if made.all.values().any(|s| pack.kind(&s.kind).is_none()) { Arc::make_mut(&mut made.all).retain(|_, s| pack.kind(&s.kind).is_some()) }

    world.insert_resource(Rules(steps.clone()));
    world.insert_resource(Playing(pack.clone()));
    enter(world);
    // Hearts that are new in the game are there at once.
    if was.game.hearts != pack.game.hearts { world.insert_resource(Hearts(pack.game.hearts)) }

    let before: HashMap<&str, &Stands> = was.stands().map(|t| (t.id.as_str(), t)).collect();
    let now: HashMap<&str, &Stands> = pack.stands().map(|t| (t.id.as_str(), t)).collect();
    changed.retain(|id, c| {
        if **id == *crate::code::YOU { return true }
        if feats::made(id) { return made.all.contains_key(id) }
        let (Some(a), Some(b)) = (before.get(&**id), now.get(&**id)) else { return false };
        if a.at != b.at || a.turn != b.turn { c.place = None }
        a.kind == b.kind
    });
    let mut known = world.resource_mut::<Known>();
    for (id, c) in &changed {
        if c.lit && let Some(k) = now.get(&**id).and_then(|t| pack.kind(&t.kind)) { *known.lit.entry(k).or_default() += 1 }
    }
    known.changed = changed;
    world.insert_resource(made);
    world.insert_resource(Score(steps.counts.iter().map(|name| old.counts.iter().position(|c| c == name).and_then(|i| score.get(i)).copied().unwrap_or(0)).collect()));
    world.insert_resource(touching);
    world.insert_resource(later);
    world.insert_resource(state);
    world.insert_resource(Clock { tick });
    let who = who.map(|(mut p, at)| {
        // The ground it last stood on may be gone; then it goes back to where the game starts.
        let there = |p: &Place| world.resource::<Physics>().0.cast_ray(&Ray::new(p.at + Vector::Z * 0.2, -Vector::Z), 1.0, true, QueryFilter::only_fixed().exclude_sensors()).is_some();
        let start = Place { at: Vector::from(pack.game.start), turn: Rotation::from_rotation_z(pack.game.facing.to_radians()) };
        if was.game.start != pack.game.start || !there(&p.start) { p.start = start }
        if !there(&p.firm) { p.firm = start }
        (p, at)
    });
    doors::be(world, &ride.doors);
    if let Some((p, at)) = who { player::take_over(world, &p, at) }
    // What stands near was put in before what had changed was known, and from where the game starts.
    stand_anew(world);
    race::again(world, &ride);
    Ok(())
}

/// What is solid of a thing goes where the thing was put.
pub(crate) fn move_solid(world: &mut World, e: Entity, to: Place) {
    let Some(Solid(body)) = world.get::<Solid>(e).copied() else { return };
    let mut still = false;
    if let Some(b) = world.resource_mut::<Physics>().0.bodies.get_mut(body) { b.set_position(Pose::from_parts(to.at, to.turn), true); still = b.is_fixed() }
    if still && let Some(mut ways) = world.get_resource_mut::<minds::Ways>() { ways.forget() }
}
pub(crate) fn drop_solid(world: &mut World, e: Entity) {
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
    if changed.gone || doors::is_left(world, &id) { return None }
    let place = changed.place.unwrap_or(Place { at: Vector::from(stands.at), turn: turned(stands.turn) });
    let drives = (race::itself(&pack, k) || doors::opens(&pack, k)) && stands.travels.is_none() && kind.mind.is_none();
    let hung = (!drives).then(|| held::Hung::new(&pack, stands)).flatten();
    let falls = !drives && (kind.body.does == Does::Falls || hung.is_some()) && stands.travels.is_none() && kind.mind.is_none();
    let mut e = world.spawn((place, Size(stands.size), Thing { id, kind: k }));
    if falls { e.insert((Falls, Was(place))); }
    let (held, turns, goes) = (hung.is_some(), hung.as_ref().is_some_and(|h| h.by.by == Holds::Hinge), hung.as_ref().is_some_and(|h| h.by.spins.is_some() || h.by.swings.is_some()));
    if let Some(h) = hung { e.insert(h); }
    let travelling = stands.travels.map(|t| Travelling { from: place.at, by: Vector::from(t.by), seconds: t.seconds });
    if let Some(t) = travelling { e.insert((t, Was(place))); }
    if let Some(mind) = &kind.mind { e.insert((Mind::new(mind, kind, stands, place, pack.game.flat.is_some()), Was(place))); }
    if changed.lit { e.insert(Lit); }
    if !stands.ground.is_empty() { e.insert(Shaped(stands.ground.as_slice().into())); }
    let e = e.id();
    if drives {
        let car = Car::new(k, &pack, stands.size);
        let body = drive::body(&mut world.resource_mut::<Physics>(), &car.build, place, u128::from(e.to_bits()));
        world.entity_mut(e).insert((Falls, Was(place), car, Solid(body)));
        return Some(e);
    }
    // One that moves by itself can always be met.
    let near = kind.body.near.or((kind.body.does == Does::Nothing && kind.mind.is_some()).then_some(0.8));
    if kind.body.does == Does::Nothing && near.is_none() && !held { return Some(e) }

    let shaped = (!stands.ground.is_empty()).then(|| {
        let g = crate::ground::Ground::of(kind, &stands.ground);
        world.resource_mut::<Roads>().add(&stands.id, g.roads.iter().map(|t| t.placed(place.at, place.turn, stands.size)));
        let roads = g.roads.iter().filter_map(|t| Some((Pose::IDENTITY, t.solid(stands.size)?)));
        kind.body.solid.as_ref().unwrap_or(&kind.look.objects).iter().filter_map(|o| Some((Pose::IDENTITY, g.solid(o, stands.size)?))).chain(roads).collect::<Arc<[_]>>()
    });
    let parts = if let Some(parts) = shaped { parts } else { world.resource_mut::<Shapes>().0.entry((k, stands.size.to_bits(), falls)).or_insert_with(|| if kind.body.does == Does::Nothing { Arc::new([]) } else { shapes::solid(kind, stands.size, falls).into() }).clone() };
    let tag = if kind.body.from_below { flat::through(u128::from(e.to_bits())) } else { u128::from(e.to_bits()) };
    let on_sheet = pack.game.flat.is_some();
    let pose = Pose::from_parts(place.at, place.turn);
    let mut physics = world.resource_mut::<Physics>();
    let body = if falls { RigidBodyBuilder::dynamic().ccd_enabled(true).angular_damping(0.3).linear_damping(0.05).enabled_translations(true, !on_sheet, true).enabled_rotations(!on_sheet, true, !on_sheet) } else if travelling.is_some() || kind.mind.is_some() { RigidBodyBuilder::kinematic_position_based() } else { RigidBodyBuilder::fixed() };
    let body_stays = !falls && travelling.is_none() && kind.mind.is_none();
    let all = kind.body.kg.unwrap_or(10.0).clamp(1e-3, 1e9) * stands.size.powi(3);
    // What nothing touches still has a weight when it hangs.
    let body = if held && parts.is_empty() { body.additional_mass_properties(MassProperties::from_ball(all / 4.0, 0.5)) } else { body };
    let handle = physics.0.insert_body(body.can_sleep(!goes).pose(pose));
    let kg = all / parts.len().max(1) as f64;
    let groups = if turns { held::hinged() } else if body_stays { held::still() } else { InteractionGroups::all() };
    for (at, shape) in parts.iter() {
        let made = ColliderBuilder::new(shape.clone()).position(*at).user_data(tag).collision_groups(groups).friction(kind.body.grip.unwrap_or(0.7).clamp(0.0, 2.0)).restitution(kind.body.bounce.unwrap_or(0.1).clamp(0.0, 1.0)).restitution_combine_rule(CoefficientCombineRule::Max);
        physics.0.insert_collider(if falls { made.mass(kg) } else { made }, Some(handle));
    }
    if let Some(near) = near { physics.0.insert_collider(ColliderBuilder::ball(near.clamp(0.01, 1e3) * stands.size).sensor(true).user_data(tag), Some(handle)); }
    if body_stays && !parts.is_empty() && let Some(mut ways) = world.get_resource_mut::<minds::Ways>() { ways.forget() }
    world.entity_mut(e).insert(Solid(handle));
    Some(e)
}

/// Takes a thing out of the world. When only its square has gone, it is remembered where it is.
pub fn take(world: &mut World, e: Entity) {
    let Ok(entity) = world.get_entity(e) else { return };
    let fell = entity.contains::<Falls>().then(|| entity.get::<Place>().copied()).flatten();
    if let (Some(place), Some(id)) = (fell, entity.get::<Thing>().map(|t| t.id.clone()).filter(|id| !id.starts_with(race::RACER))) { world.resource_mut::<Known>().changed.entry(id).or_default().place = Some(place) }
    let stood = world.get::<Solid>(e).is_some_and(|s| { let p = &world.resource::<Physics>().0; p.bodies.get(s.0).is_some_and(|b| b.is_fixed() && b.colliders().iter().any(|c| p.colliders.get(*c).is_some_and(|c| !c.is_sensor()))) });
    drop_solid(world, e);
    if stood && let Some(mut ways) = world.get_resource_mut::<minds::Ways>() { ways.forget() }
    world.despawn(e);
}
