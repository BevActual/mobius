//! What the one you play can do besides running and jumping, each by a key of its own (`files::Can`): throw, swing, dash,
//! block, carry, and make something. And what comes of it: anyone may have hearts (`files::Health`), and what has none
//! left ends. Things that are made while it is played are kept in `Made`, since no file has them.
use crate::DT;
use crate::files::{Ends, Feat, Kind, Stands, Toward};
use crate::flat::Figure;
use crate::minds::{Flies, Mind};
use crate::physics::{Falls, GRAVITY, Physics, Pose, Rotation, Solid, Vector};
use crate::player::{Keys, Player};
use crate::rules::{Happened, Touching, What};
use crate::things::{self, Clock, Known, Leaving, Place, Playing, State, Thing, Was};
use bevy_ecs::prelude::*;
use rapier3d_f64::prelude::{ColliderHandle, QueryFilter, Ray, RigidBodyType};
use std::collections::BTreeMap;
use std::sync::Arc;

/// Before the name of what was made while playing; no file's thing is called so.
pub const MADE: char = '+';
/// How many of them there are at once, at most.
pub const MOST_MADE: usize = 400;
/// How long a dash takes, in seconds.
const DASH: f64 = 0.16;
/// How long it faces where it threw.
const FACES: f64 = 0.35;
/// How far, and how far to the side in radians, somebody is helped to hit who aims nearly right.
const HELPS: f64 = 20.0;
const NEARLY: f64 = 0.16;
/// With no aim of its own (a gamepad, or the keys alone) it looks for somebody ahead.
const AHEAD: f64 = 0.6;
/// How hard what is hit is pushed, in metres a second, and how far off one can pick something up.
const PUSH: f64 = 5.0;
const REACH: f64 = 1.5;

#[derive(Resource, Clone, Default)]
pub struct Made { pub next: u64, pub all: Arc<BTreeMap<Arc<str>, Stands>> }
/// What the one you play is at.
#[derive(Clone, Debug, Default)]
pub struct Feats {
    /// The keys that were down a step ago, and how long each thing it can do still rests.
    was: u32,
    pub rests: Vec<f64>,
    /// How long it still dashes, and how fast.
    pub dash: (f64, Vector),
    pub blocks: bool,
    pub carries: Option<Arc<str>>,
    /// How long it still faces somewhere, and which way.
    pub faces: (f64, f64),
}
/// It is carried, and these of its parts are not solid meanwhile.
#[derive(Component)]
pub struct Carried(Vec<ColliderHandle>);
/// Thrown after it was carried: it hits what it meets for so many seconds.
#[derive(Component)]
pub struct Flung(f64);

fn tell(world: &mut World, what: What) { world.resource_mut::<Happened>().0.push(what) }
pub fn made(id: &str) -> bool { id.starts_with(MADE) }
/// The middle of something, for what is aimed at it.
fn middle(at: Vector, mind: Option<&Mind>) -> (Vector, f64, f64) { let (wide, tall) = mind.map_or((0.5, 1.0), |m| (m.wide, m.tall)); (at + Vector::Z * (tall * 0.5), wide, tall) }

/// How many hearts something has left; `None` for what has none to lose.
pub fn hearts(world: &World, id: &str, kind: usize) -> Option<(u32, u32)> {
    let has = world.resource::<Playing>().0.kinds.get(kind)?.hearts.as_ref()?.has;
    Some((has.saturating_sub(world.resource::<Known>().changed.get(id).map_or(0, |c| c.hurt)), has))
}

/// Puts a new thing of a kind in the game.
pub fn make(world: &mut World, kind: usize, at: Vector, way: f64) -> Option<Entity> {
    if world.resource::<Made>().all.len() >= MOST_MADE { return None }
    let name = world.resource::<Playing>().0.name_of(kind).to_owned();
    let mut made = world.resource_mut::<Made>();
    made.next += 1;
    let id = format!("{MADE}{name} {}", made.next);
    let stands = Stands { turn: [0.0, 0.0, way.to_degrees()], ..Stands::new(&id, &name, at) };
    Arc::make_mut(&mut made.all).insert(id.as_str().into(), stands.clone());
    let e = things::stand(world, &stands)?;
    tell(world, What::Made(id.as_str().into()));
    Some(e)
}
/// Out of the game for good.
pub fn gone(world: &mut World, id: &Arc<str>, e: Option<Entity>) {
    if let Some(e) = e { things::take(world, e) }
    if made(id) {
        Arc::make_mut(&mut world.resource_mut::<Made>().all).remove(id);
        world.resource_mut::<Known>().changed.remove(id);
    } else { world.resource_mut::<Known>().changed.entry(id.clone()).or_default().gone = true }
}
/// How many of a kind there are about.
pub fn count(world: &mut World, kind: usize) -> usize { world.query::<&Thing>().iter(world).filter(|t| t.kind == kind).count() }

/// Takes hearts from something, and pushes it away from where that came from.
pub fn hurt(world: &mut World, e: Entity, by: u32, from: Option<Vector>) {
    let Some((thing, at)) = world.query::<(&Thing, &Place)>().get(world, e).ok().map(|(t, p)| (t.clone(), p.at)) else { return };
    if let (Some(mut m), Some(from)) = (world.get_mut::<Mind>(e), from) {
        let away = Vector::new(at.x - from.x, at.y - from.y, 0.0);
        m.push(if away.length() > 1e-6 { away.normalize() * PUSH } else { Vector::ZERO });
    }
    let Some((left, _)) = hearts(world, &thing.id, thing.kind) else { return };
    if left == 0 || by == 0 { return }
    world.resource_mut::<Known>().changed.entry(thing.id.clone()).or_default().hurt += by.min(left);
    let left = left.saturating_sub(by);
    tell(world, What::Hurt(thing.id.clone(), left));
    if left == 0 { world.resource_mut::<Touching>().out.push((thing.id, e)) }
}
/// Something you threw or swung met it.
fn hit(world: &mut World, e: Entity, with: Option<usize>, by: Option<u32>, at: Vector, from: Vector) {
    let Some(thing) = world.get::<Thing>(e).cloned() else { return };
    let Playing(pack) = world.resource::<Playing>().clone();
    let takes = by.unwrap_or_else(|| pack.kinds[thing.kind].hearts.as_ref().map_or(0, |h| match with { Some(w) if !h.takes.is_empty() => h.takes.get(pack.name_of(w)).copied().unwrap_or(0), _ => 1 }));
    tell(world, What::Hit { what: thing.id.clone(), with, at });
    world.resource_mut::<Touching>().hits.push((thing.id, e));
    hurt(world, e, takes, Some(from));
}

/// What has no heart left ends, once the rules have had their say.
pub fn ends(world: &mut World) {
    let out = std::mem::take(&mut world.resource_mut::<Touching>().over);
    for (id, e) in out {
        let Some((kind, at)) = world.query::<(&Thing, &Place)>().get(world, e).ok().filter(|(t, _)| t.id == id).map(|(t, p)| (t.kind, *p)) else { continue };
        let Playing(pack) = world.resource::<Playing>().clone();
        let Some(h) = &pack.kinds[kind].hearts else { continue };
        if let Some(k) = h.leaves.as_ref().and_then(|l| pack.kind(l)) { make(world, k, at.at, 0.0); }
        if h.then == Ends::Stays { continue }
        if h.then == Ends::GoesLimp {
            crate::fallen::fall(world, e, h.lies);
            gone(world, &id, None);
            continue;
        }
        tell(world, What::Ended { what: id.clone(), kind, at: at.at, bursts: h.then == Ends::Bursts });
        gone(world, &id, Some(e));
    }
}

/// Whoever has hearts or a mind, where the middle of each is, and how wide and tall it is.
fn others(world: &mut World) -> Vec<(Entity, Vector, f64, f64)> {
    let Playing(pack) = world.resource::<Playing>().clone();
    world.query::<(Entity, &Thing, &Place, Option<&Mind>)>().iter(world).filter(|(_, t, _, m)| m.is_some() || pack.kinds[t.kind].hearts.is_some())
        .map(|(e, _, p, m)| { let (at, wide, tall) = middle(p.at, m); (e, at, wide, tall) }).collect()
}

/// Which way to throw from a place: where one points, and a little toward who is nearly there.
fn aimed(world: &mut World, from: Vector, facing: f64, at: Toward, keys: &Keys) -> Vector {
    let ahead = Vector::new(libm::cos(facing), libm::sin(facing), 0.0);
    let point = keys.aim.filter(|_| at == Toward::Point).map(Vector::from).map(|p| p - from).filter(|v| v.length() > 0.3);
    let way = point.map_or(ahead, Vector::normalize);
    let nearly = if point.is_some() { NEARLY } else { AHEAD };
    let physics = world.resource::<Physics>().0.query_pipeline_with_filter(QueryFilter::only_fixed().exclude_sensors());
    let free = |to: Vector| { let long = to.length(); physics.cast_ray(&Ray::new(from, to / long), long, true).is_none() };
    let seen: Vec<Vector> = { let all = others_still(world); all.into_iter().map(|at| at - from).filter(|to| (0.3..HELPS).contains(&to.length()) && free(*to)).collect() };
    seen.into_iter().map(|to| (to, libm::acos(to.normalize().dot(way).clamp(-1.0, 1.0)))).filter(|(_, off)| *off < nearly).min_by(|a, b| a.1.total_cmp(&b.1)).map_or(way, |(to, _)| to.normalize())
}
/// The middles of those with hearts left.
fn others_still(world: &World) -> Vec<Vector> {
    let pack = &world.resource::<Playing>().0;
    let Some(mut all) = world.try_query::<(&Thing, &Place, Option<&Mind>)>() else { return Vec::new() };
    all.iter(world).filter(|(t, ..)| pack.kinds[t.kind].hearts.is_some() && hearts(world, &t.id, t.kind).is_some_and(|h| h.0 > 0)).map(|(_, p, m)| middle(p.at, m).0).collect()
}

/// What was asked for by the keys, in this step.
pub fn go(world: &mut World) {
    let Playing(pack) = world.resource::<Playing>().clone();
    let Some((you, at, mut p)) = world.query_filtered::<(Entity, &Place, &Player), Without<crate::drive::Car>>().iter(world).next().map(|(e, a, p)| (e, *a, p.clone())) else { return };
    let can: &[crate::files::Can] = pack.kind(&pack.game.play).map_or(&[], |k| &pack.kinds[k].can);
    let keys = *world.resource::<Keys>();
    let plays = *world.resource::<State>() == State::Going && world.resource::<Leaving>().0.is_none();
    let (held, names) = (if plays { keys.feats } else { 0 }, pack.keys());
    let new = held & !p.feats.was;
    p.feats.was = held;
    world.resource_mut::<Touching>().pressed = (0..names.len()).filter(|n| new >> n & 1 == 1).collect();
    p.feats.rests.resize(can.len(), 0.0);
    for r in &mut p.feats.rests { *r = (*r - DT).max(0.0) }
    for t in [&mut p.feats.dash.0, &mut p.feats.faces.0] { *t = (*t - DT).max(0.0) }
    p.feats.blocks = false;
    let tall = world.resource::<Figure>().tall;
    let hand = at.at + Vector::Z * (tall * 0.6);
    for (n, c) in can.iter().enumerate() {
        let Some(key) = names.iter().position(|k| *k == c.key) else { continue };
        let (down, pressed) = (held >> key & 1 == 1, new >> key & 1 == 1);
        // Held down, it throws again and again, as often as it may.
        let again = matches!(c.to, Feat::Throw { .. } | Feat::Swing { .. });
        if let Feat::Block = c.to { p.feats.blocks = down; continue }
        if !(pressed || down && again) || p.feats.rests[n] > 0.0 { continue }
        let did = match &c.to {
            Feat::Throw { what, speed, at: toward, drops } => {
                let way = aimed(world, hand, p.facing, *toward, &keys);
                if flat(way) > 0.05 { p.feats.faces = (FACES, libm::atan2(way.y, way.x)) }
                let Some(kind) = pack.kind(what) else { continue };
                throw(world, hand + way * 0.45, way * *speed + if *drops { Vector::Z * 2.0 } else { Vector::ZERO }, kind, *drops);
                tell(world, What::Threw(kind, hand));
                true
            }
            Feat::Swing { reach, takes } => {
                let way = aimed(world, hand, p.facing, Toward::Point, &keys);
                let way = Vector::new(way.x, way.y, 0.0).normalize_or_zero();
                if flat(way) > 0.05 { p.feats.faces = (FACES, libm::atan2(way.y, way.x)) }
                tell(world, What::Swung(hand, libm::atan2(way.y, way.x)));
                for (e, to, wide, tall) in others(world) {
                    let gap = to - hand;
                    let far = flat(gap);
                    if far > reach + wide || gap.z.abs() > tall * 0.5 + 1.2 || (far > wide + 0.3 && gap.dot(way) < far * 0.3) { continue }
                    hit(world, e, None, Some(*takes), to, at.at);
                }
                true
            }
            Feat::Dash { far } => {
                let go = Vector::new(keys.go[0], if pack.game.flat.is_some() { 0.0 } else { keys.go[1] }, 0.0);
                let way = if go.length() > 0.1 { go.normalize() } else { Vector::new(libm::cos(p.facing), libm::sin(p.facing), 0.0) };
                p.feats.dash = (DASH, way * (far / DASH));
                tell(world, What::Dashed);
                true
            }
            Feat::Make { what } => {
                let Some(kind) = pack.kind(what) else { continue };
                make(world, kind, at.at + Vector::new(libm::cos(p.facing), libm::sin(p.facing), 0.0) * 1.2 + Vector::Z * 0.05, p.facing).is_some()
            }
            Feat::Carry => { carry(world, you, &at, &mut p); true }
            Feat::Block => false,
        };
        if did { p.feats.rests[n] = c.rest }
    }
    hold(world, &at, &mut p);
    if let Some(mut now) = world.get_mut::<Player>(you) { now.feats = p.feats }
}
fn flat(v: Vector) -> f64 { libm::hypot(v.x, v.y) }

fn throw(world: &mut World, from: Vector, speed: Vector, kind: usize, drops: bool) {
    let Playing(pack) = world.resource::<Playing>().clone();
    let tick = world.resource::<Clock>().tick;
    let id = format!("{MADE}you throw {tick} {kind}");
    let Some(e) = things::stand(world, &Stands::new(&id, pack.name_of(kind), from)) else { return };
    // It meets others by where it goes, and is in nobody's way.
    things::drop_solid(world, e);
    let at = Place { at: from, turn: along(speed) };
    world.entity_mut(e).remove::<(Falls, Solid, Mind)>().insert((at, Was(at), Flies { speed, left: 2.5, yours: true, drops }));
}
/// Turned the way it goes.
pub(crate) fn along(speed: Vector) -> Rotation {
    Rotation::from_rotation_z(libm::atan2(speed.y, speed.x)) * Rotation::from_rotation_y(-libm::atan2(speed.z, flat(speed)))
}

/// What you threw goes on, until it meets somebody or something.
pub fn fly(world: &mut World) {
    let all: Vec<(Entity, usize, Vector, Vector, bool)> = world.query::<(Entity, &Thing, &Place, &Flies)>().iter(world).filter(|(.., f)| f.yours).map(|(e, t, p, f)| (e, t.kind, p.at, f.speed, f.drops)).collect();
    if all.is_empty() { return fling(world) }
    let whom = others(world);
    let you = world.query_filtered::<&Solid, With<Player>>().iter(world).next().map(|s| s.0);
    for (e, kind, at, speed, drops) in all {
        let speed = if drops { speed - Vector::Z * GRAVITY * DT } else { speed };
        let by = speed * DT;
        let met = whom.iter().filter(|(o, ..)| *o != e).filter_map(|(o, mid, wide, tall)| {
            // Where on its way it is nearest to somebody.
            let t = ((*mid - at).dot(by) / by.length_squared().max(1e-12)).clamp(0.0, 1.0);
            let near = at + by * t;
            (flat(near - *mid) < wide + 0.18 && (near.z - mid.z).abs() < tall * 0.5 + 0.18).then_some((t, *o, near))
        }).min_by(|a, b| a.0.total_cmp(&b.0));
        let physics = &mut world.resource_mut::<Physics>().0;
        let mut filter = QueryFilter::default().exclude_sensors().groups(crate::held::stands());
        if let Some(you) = you { filter = filter.exclude_rigid_body(you) }
        let wall = physics.query_pipeline_with_filter(filter).cast_ray(&Ray::new(at, by), 1.0, true);
        let first = met.filter(|m| wall.is_none_or(|(_, t)| m.0 <= t + 0.3));
        if let Some((_, o, near)) = first {
            hit(world, o, Some(kind), None, near, at - speed.normalize_or_zero());
            things::take(world, e);
            continue;
        }
        if let Some((c, t)) = wall {
            // What can fall is knocked on.
            if let Some(b) = physics.colliders.get(c).and_then(|c| c.parent()).and_then(|b| physics.bodies.get_mut(b)).filter(|b| b.is_dynamic()) { let kg = b.mass(); b.apply_impulse_at_point(speed.normalize_or_zero() * (kg * 1.5).min(40.0), at + by * t, true) }
            let what = physics.colliders.get(c).and_then(|c| Entity::try_from_bits(c.user_data as u64)).filter(|e| world.get::<Thing>(*e).is_some());
            if let Some(o) = what { hit(world, o, Some(kind), None, at + by * t, at) }
            things::take(world, e);
            continue;
        }
        let Some((mut f, mut p)) = world.query::<(&mut Flies, &mut Place)>().get_mut(world, e).ok() else { continue };
        (f.speed, f.left, p.at, p.turn) = (speed, f.left - DT, at + by, along(speed));
        if f.left <= 0.0 { things::take(world, e) }
    }
    fling(world);
}

/// Picks up what lies before one, or lets go of what one has: thrown when one runs, put down when one stands.
fn carry(world: &mut World, _: Entity, at: &Place, p: &mut Player) {
    if let Some(id) = p.feats.carries.take() {
        let Some(e) = find(world, &id) else { return };
        let runs = flat(p.speed) > 0.5;
        let ahead = Vector::new(libm::cos(p.facing), libm::sin(p.facing), 0.0);
        let_go(world, e, if runs { ahead * (flat(p.speed) + 6.0) + Vector::Z * 3.5 } else { Vector::ZERO });
        if runs { world.entity_mut(e).insert(Flung(1.5)); }
        tell(world, What::LetGo(id));
        return;
    }
    let ahead = at.at + Vector::new(libm::cos(p.facing), libm::sin(p.facing), 0.0) * 0.7;
    let near = world.query_filtered::<(Entity, &Thing, &Place), (With<Falls>, Without<crate::drive::Car>, Without<crate::held::Hung>)>().iter(world).filter(|(_, _, o)| flat(o.at - ahead) < REACH && (o.at.z - at.at.z).abs() < REACH).min_by(|a, b| a.2.at.distance(ahead).total_cmp(&b.2.at.distance(ahead))).map(|(e, t, _)| (e, t.id.clone()));
    let Some((e, id)) = near else { return };
    let Some(Solid(body)) = world.get::<Solid>(e).copied() else { return };
    let physics = &mut world.resource_mut::<Physics>().0;
    let parts: Vec<ColliderHandle> = physics.bodies.get(body).map(|b| b.colliders().to_vec()).unwrap_or_default().into_iter().filter(|c| physics.colliders.get(*c).is_some_and(|c| !c.is_sensor())).collect();
    for c in &parts { if let Some(c) = physics.colliders.get_mut(*c) { c.set_sensor(true) } }
    if let Some(b) = physics.bodies.get_mut(body) { b.set_body_type(RigidBodyType::KinematicPositionBased, true) }
    world.entity_mut(e).insert(Carried(parts));
    p.feats.carries = Some(id.clone());
    tell(world, What::PickedUp(id));
}
fn find(world: &mut World, id: &str) -> Option<Entity> { world.query::<(Entity, &Thing)>().iter(world).find(|(_, t)| &*t.id == id).map(|(e, _)| e) }
fn let_go(world: &mut World, e: Entity, speed: Vector) {
    let (Some(Solid(body)), Some(Carried(parts))) = (world.get::<Solid>(e).copied(), world.entity_mut(e).take::<Carried>()) else { return };
    let physics = &mut world.resource_mut::<Physics>().0;
    for c in parts { if let Some(c) = physics.colliders.get_mut(c) { c.set_sensor(false) } }
    if let Some(b) = physics.bodies.get_mut(body) { b.set_body_type(RigidBodyType::Dynamic, true); b.set_linvel(speed, true); b.set_angvel(Vector::ZERO, true) }
}
/// What is carried is before one's chest. What was carried in another moment, and is not now, lies down.
fn hold(world: &mut World, at: &Place, p: &mut Player) {
    let all: Vec<(Entity, Arc<str>)> = world.query_filtered::<(Entity, &Thing), With<Carried>>().iter(world).map(|(e, t)| (e, t.id.clone())).collect();
    for (e, id) in &all { if p.feats.carries.as_ref() != Some(id) { let_go(world, *e, Vector::ZERO) } }
    let Some(id) = p.feats.carries.clone() else { return };
    let Some((e, _)) = all.into_iter().find(|(_, i)| *i == id) else { p.feats.carries = None; return };
    let turn = Rotation::from_rotation_z(p.facing);
    let to = Place { at: at.at + Vector::new(libm::cos(p.facing), libm::sin(p.facing), 0.0) * 0.75 + Vector::Z * 0.75 + p.speed * DT, turn };
    let Some(Solid(body)) = world.get::<Solid>(e).copied() else { return };
    if let Some(b) = world.resource_mut::<Physics>().0.bodies.get_mut(body) { b.set_next_kinematic_position(Pose::from_parts(to.at, to.turn)) }
}
/// What was flung after it was carried hits who it meets, once.
fn fling(world: &mut World) {
    let all: Vec<(Entity, usize, Vector)> = world.query_filtered::<(Entity, &Thing, &Place), With<Flung>>().iter(world).map(|(e, t, p)| (e, t.kind, p.at)).collect();
    if all.is_empty() { return }
    let whom = others(world);
    for (e, kind, at) in all {
        let met = whom.iter().find(|(o, mid, wide, tall)| *o != e && flat(at - *mid) < wide + 0.45 && (at.z - mid.z).abs() < tall * 0.5 + 0.4).map(|m| m.0);
        if let Some(o) = met { hit(world, o, Some(kind), None, at, at) }
        let left = world.get::<Flung>(e).map_or(0.0, |f| f.0) - DT;
        if met.is_some() || left <= 0.0 { world.entity_mut(e).remove::<Flung>(); } else { world.entity_mut(e).insert(Flung(left)); }
    }
}

/// Whether what comes from there is stopped: it is held off, or one is gone past it in a dash.
pub fn stops(world: &mut World, from: Option<Vector>) -> bool {
    let Some((p, at)) = world.query::<(&Player, &Place)>().iter(world).next() else { return false };
    if p.feats.dash.0 > 0.0 { return true }
    let Some(from) = from.filter(|_| p.feats.blocks) else { return false };
    let to = Vector::new(from.x - at.at.x, from.y - at.at.y, 0.0).normalize_or_zero();
    let held = to.dot(Vector::new(libm::cos(p.facing), libm::sin(p.facing), 0.0)) > 0.2;
    if held { tell(world, What::Blocked) }
    held
}

/// Where something that is made by a rule comes: at a thing, or out of its front when it is solid.
pub fn comes_from(world: &World, e: Entity, pack: &crate::files::Pack) -> Option<(Vector, f64)> {
    let (place, thing) = (world.get::<Place>(e)?, world.get::<Thing>(e)?);
    let ahead = place.turn * Vector::X;
    let kind: &Kind = &pack.kinds[thing.kind];
    let out = if kind.body.does == crate::files::Does::Stays && kind.mind.is_none() { ahead * 1.2 } else { Vector::ZERO };
    Some((place.at + out + Vector::Z * 0.05, libm::atan2(ahead.y, ahead.x)))
}
/// One of a kind that is about, by chance.
pub fn any(world: &mut World, kind: usize, mix: u64) -> Option<Entity> {
    let mut all: Vec<(Arc<str>, Entity)> = world.query::<(Entity, &Thing)>().iter(world).filter(|(_, t)| t.kind == kind).map(|(e, t)| (t.id.clone(), e)).collect();
    all.sort();
    let n = (crate::rules::luck(world, mix) * all.len() as f64) as usize;
    all.get(n).map(|a| a.1)
}
/// After a change or a look back: what was made stands there again, and nothing else that was.
pub fn stand_made(world: &mut World) {
    let all = world.resource::<Made>().all.clone();
    let here: std::collections::HashSet<Arc<str>> = world.query::<&Thing>().iter(world).filter(|t| made(&t.id)).map(|t| t.id.clone()).collect();
    for (id, s) in all.iter() { if !here.contains(id) { things::stand(world, s); } }
}
