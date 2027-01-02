//! Going back in time. What may be otherwise a moment later is kept four times a second for about two minutes: where you
//! are, where what moves is and what it is about, what was lit, taken and counted. One can look at any of those moments and
//! play on from it, in the game as its files are by then, so that what was too hard is made easier and tried again from
//! just before.
use crate::files::{Does, Pack};
use crate::minds::{Flies, Mind};
use crate::physics::{Falls, Physics, Pose, Solid, Travelling, Vector};
use crate::player::{self, Player};
use crate::rules::{Later, Score, Steps, Touching, What};
use crate::things::{self, Changed, Clock, Done, Elsewhere, Hearts, Known, Leaving, Lit, Place, Playing, Rules, State, Thing, Was};
use bevy_ecs::prelude::*;
use rapier3d_f64::prelude::{QueryFilter, Ray};
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::Arc;

/// Steps from one moment that is kept to the next, and how many are kept.
const EVERY: u64 = 15;
const KEPT: usize = 480;
/// Places of what falls that are kept in all: with very much of it, one goes less far back.
const LYING: usize = 200_000;

/// What falls, where it lay and how it moved.
type Lies = Arc<Vec<(Arc<str>, Place, Vector, Vector)>>;
struct Moment {
    at: u64,
    pack: Arc<Pack>,
    steps: Arc<Steps>,
    who: (Player, Place),
    tick: u64,
    state: State,
    score: Vec<i64>,
    hearts: u32,
    leaving: Leaving,
    later: Later,
    changed: HashMap<Arc<str>, Changed>,
    done: HashSet<(usize, Option<Arc<str>>)>,
    held: Vec<Arc<str>>,
    elsewhere: std::collections::BTreeMap<String, Done>,
    minds: Vec<(Arc<str>, Mind, Place)>,
    lies: Lies,
    ride: crate::race::Ride,
    made: crate::feats::Made,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Event {
    Counted { what: String, to: i64 },
    Lit(Arc<str>),
    Took(Arc<str>),
    /// Went back by falling, or by being caught; a heart lost alone is being caught too.
    Fell(Fall),
    Caught(Arc<str>),
    Came(Arc<str>),
    Won,
}
impl Event {
    pub fn wrong(&self) -> bool { matches!(self, Event::Fell(_) | Event::Caught(_)) }
}
/// Where one fell, where one jumped off, and what one did not reach.
#[derive(Clone, Debug, PartialEq)]
pub struct Fall { pub at: Vector, pub from: Vector, pub toward: Option<Arc<str>> }
/// Something worth going back to just before.
#[derive(Clone, Debug)]
pub struct Mark { pub at: u64, pub level: String, pub place: Vector, pub what: Event }

/// What is remembered. Nothing is, until it is asked for.
#[derive(Resource, Default)]
pub struct Past {
    /// Steps since it was begun to be remembered, through every level.
    pub now: u64,
    moments: VecDeque<Moment>,
    pub marks: Vec<Mark>,
    /// The moment that is looked at; the game stands still meanwhile.
    shown: Option<usize>,
    /// Where one was a step ago, and where one went lower than the ground one left.
    last: Option<Vector>,
    off: Option<Vector>,
}
impl Past {
    pub fn first(&self) -> u64 { self.moments.front().map_or(self.now, |m| m.at) }
    pub fn shown(&self) -> Option<u64> { self.moments.get(self.shown?).map(|m| m.at) }
    pub fn stands(&self) -> bool { self.shown.is_some() }
    /// Where one went from the moment that is looked at, until `steps` later, the next level, or what went wrong next.
    pub fn way(&self, steps: u64) -> Vec<Vector> {
        let Some((i, from)) = self.shown.and_then(|i| self.moments.get(i).map(|m| (i, m))) else { return Vec::new() };
        let wrong = self.marks.iter().find(|m| m.at > from.at && m.level == from.pack.level && m.what.wrong());
        let to = wrong.map_or(from.at + steps, |m| m.at.min(from.at + steps));
        let way = self.moments.iter().skip(i).take_while(|m| m.at <= to && m.pack.level == from.pack.level).map(|m| m.who.1.at);
        // One that fell went on down; the way is as far as where the ground was missed.
        match wrong.filter(|m| m.at <= from.at + steps) {
            Some(Mark { place, what: Event::Fell(f), .. }) => way.take_while(|p| p.z > place.z.min(f.from.z - 0.3)).chain([*place]).collect(),
            _ => way.collect(),
        }
    }
    /// A little before what last went wrong, and after what went wrong before that; now, when nothing has.
    pub fn before_last(&self, steps: u64) -> u64 {
        let mut wrong = self.marks.iter().rev().filter(|m| m.what.wrong()).map(|m| m.at);
        let Some(last) = wrong.next() else { return self.now.saturating_sub(steps) };
        last.saturating_sub(steps).max(wrong.next().map_or(0, |before| (before + EVERY).min(last)))
    }
}

/// Keeps what this step brought; `from` is how much had happened before it. Called after each step of a game that is remembered.
pub fn remember(world: &mut World, from: usize) {
    if !world.contains_resource::<Past>() { return }
    let news: Vec<What> = world.resource::<crate::Happened>().0.iter().skip(from).cloned().collect();
    let Some((who, at)) = world.query::<(&Player, &Place)>().iter(world).next().map(|(p, at)| (p.clone(), at.at)) else { return };
    let Playing(pack) = world.resource::<Playing>().clone();
    let (now, last, off) = {
        let mut past = world.resource_mut::<Past>();
        past.now += 1;
        // Where it is too low to have been meant: that is where the gap is.
        if who.grounded { past.off = None } else if past.off.is_none() && at.z < who.firm.at.z - 0.35 { past.off = Some(at) }
        (past.now, past.last.replace(at).unwrap_or(at), past.off)
    };
    let counted = news.iter().any(|w| matches!(w, What::Counted(_)));
    let back = news.iter().any(|w| matches!(w, What::WentBack));
    let mut new = Vec::new();
    for what in &news {
        new.push(match what {
            What::Counted(n) => Event::Counted { what: world.resource::<Rules>().0.counts.get(*n).cloned().unwrap_or_default(), to: world.resource::<Score>().0.get(*n).copied().unwrap_or(0) },
            What::Lit(id) if !counted => Event::Lit(id.clone()),
            What::Vanished(id) if !counted => Event::Took(id.clone()),
            What::Came(level) => Event::Came(level.clone()),
            What::Won => Event::Won,
            What::WentBack if !world.resource::<Touching>().met_someone() && off.is_some() => {
                let fell = off.unwrap_or(last);
                Event::Fell(Fall { at: fell, from: who.firm.at, toward: missed(world, &pack, who.firm.at, fell) })
            }
            What::WentBack => Event::Caught(by(world, last)),
            What::Hearts(_, true) if !back => Event::Caught(by(world, last)),
            _ => continue,
        });
    }
    // A light that is lit because another was is not one of its own: one mark for each step is enough, but for a fall.
    new.truncate(1);
    let place = |e: &Event| if let Event::Fell(f) = e { f.at } else { last };
    let marks: Vec<Mark> = new.into_iter().map(|what| Mark { at: now, level: pack.level.clone(), place: place(&what), what }).collect();
    if back { world.resource_mut::<Past>().off = None }
    world.resource_mut::<Past>().marks.extend(marks);
    // Not in its first steps, in which it only comes down onto its feet.
    if now % EVERY == EVERY / 2 { keep(world) }
}

/// Who stands nearest and moves by themselves, or what does.
fn by(world: &mut World, at: Vector) -> Arc<str> {
    world.query_filtered::<(&Thing, &Place), Or<(With<Mind>, With<Flies>)>>().iter(world).min_by(|a, b| a.1.at.distance(at).total_cmp(&b.1.at.distance(at))).map_or_else(|| "".into(), |(t, _)| t.id.clone())
}

/// The ground one did not reach: still, solid, not what one jumped from, and nearest to where one went under, on that side.
fn missed(world: &mut World, pack: &Pack, from: Vector, fell: Vector) -> Option<Arc<str>> {
    let physics = &world.resource::<Physics>().0;
    let still = physics.query_pipeline_with_filter(QueryFilter::only_fixed().exclude_sensors());
    let under = still.cast_ray(&Ray::new(from + Vector::Z * 0.3, -Vector::Z), 1.5, true).map(|(c, _)| physics.colliders[c].user_data);
    let way = Vector::new(fell.x - from.x, fell.y - from.y, 0.0);
    let mut best: Option<(f64, Entity)> = None;
    for (_, c) in physics.colliders.iter() {
        if c.is_sensor() || Some(c.user_data) == under || !c.parent().is_some_and(|b| physics.bodies[b].is_fixed()) { continue }
        let b = c.compute_aabb();
        // What one could stand on, at about that height.
        if (b.maxs.z - from.z).abs() > 2.0 { continue }
        let near = Vector::new(fell.x.clamp(b.mins.x, b.maxs.x), fell.y.clamp(b.mins.y, b.maxs.y), 0.0);
        let gap = Vector::new(near.x - fell.x, near.y - fell.y, 0.0);
        let far = gap.length();
        if far > 5.0 || Vector::new(near.x - from.x, near.y - from.y, 0.0).dot(way) <= 0.0 { continue }
        let Some(e) = Entity::try_from_bits(c.user_data as u64) else { continue };
        // A tree at the edge is not what one jumped to.
        let wide = (b.maxs.x - b.mins.x).min(b.maxs.y - b.mins.y);
        if wide > 0.9 && best.is_none_or(|(d, _)| far < d) { best = Some((far, e)) }
    }
    let e = best?.1;
    let thing = world.get::<Thing>(e)?;
    (pack.kinds[thing.kind].body.does == Does::Stays).then(|| thing.id.clone())
}
/// Everything that stands on a thing, by its name: what goes along when it is moved.
pub fn on_it(world: &mut World, id: &str) -> Vec<Arc<str>> {
    let Some(e) = world.query::<(Entity, &Thing)>().iter(world).find(|(_, t)| &*t.id == id).map(|(e, _)| e) else { return Vec::new() };
    let Playing(pack) = world.resource::<Playing>().clone();
    let all: Vec<(Entity, Arc<str>)> = world.query::<(Entity, &Thing)>().iter(world).filter(|(o, _)| *o != e).map(|(o, t)| (o, t.id.clone())).collect();
    let bodies: HashMap<Arc<str>, Option<rapier3d_f64::prelude::RigidBodyHandle>> = all.into_iter().map(|(o, id)| (id, world.get::<Solid>(o).map(|s| s.0))).collect();
    let physics = &world.resource::<Physics>().0;
    pack.stands().filter(|t| t.id != id).filter_map(|t| {
        let (id, own) = bodies.get_key_value(t.id.as_str())?;
        let mut filter = QueryFilter::only_fixed().exclude_sensors();
        if let Some(own) = own { filter = filter.exclude_rigid_body(*own) }
        let hit = physics.query_pipeline_with_filter(filter).cast_ray(&Ray::new(Vector::from(t.at) + Vector::Z * 0.25, -Vector::Z), 0.8, true)?;
        (physics.colliders[hit.0].user_data as u64 == e.to_bits()).then(|| id.clone())
    }).collect()
}

fn keep(world: &mut World) {
    let Some(who) = world.query::<(&Player, &Place)>().iter(world).next().map(|(p, at)| (p.clone(), *at)) else { return };
    let ride = crate::race::keep(world);
    let minds = world.query_filtered::<(&Thing, &Mind, &Place), Without<Flies>>().iter(world).map(|(t, m, p)| (t.id.clone(), m.clone(), *p)).collect();
    let before = world.resource::<Past>().moments.back().filter(|m| m.pack.level == world.resource::<Playing>().0.level).map(|m| m.lies.clone());
    let bodies = &world.resource::<Physics>().0.bodies;
    let (mut moves, mut count) = (false, 0);
    if let Some(mut falls) = world.try_query_filtered::<&Solid, (With<Falls>, With<Thing>, Without<Flies>)>() { for s in falls.iter(world) { count += 1; moves |= bodies.get(s.0).is_some_and(|b| !b.is_sleeping()) } }
    let lies = match before {
        // Nothing moved since the last one: it is the same list.
        Some(same) if !moves && same.len() == count => same,
        _ => {
            let mut lies = Vec::with_capacity(count);
            if let Some(mut falls) = world.try_query_filtered::<(&Thing, &Place, &Solid), (With<Falls>, With<Thing>, Without<Flies>)>() {
                for (t, p, s) in falls.iter(world) { let (v, w) = bodies.get(s.0).map_or((Vector::ZERO, Vector::ZERO), |b| (b.linvel(), b.angvel())); lies.push((t.id.clone(), *p, v, w)) }
            }
            Arc::new(lies)
        }
    };
    let (Playing(pack), Rules(steps)) = (world.resource::<Playing>().clone(), world.resource::<Rules>().clone());
    let touching = world.resource::<Touching>();
    let moment = Moment {
        at: world.resource::<Past>().now, pack, steps, who, tick: world.resource::<Clock>().tick, state: *world.resource::<State>(), score: world.resource::<Score>().0.clone(), hearts: world.resource::<Hearts>().0,
        leaving: world.resource::<Leaving>().clone(), later: world.resource::<Later>().clone(), changed: world.resource::<Known>().changed.clone(), done: touching.done.clone(), held: touching.held().cloned().collect(), elsewhere: world.resource::<Elsewhere>().0.clone(), minds, lies, ride, made: world.resource::<crate::feats::Made>().clone(),
    };
    let mut past = world.resource_mut::<Past>();
    past.moments.push_back(moment);
    let mut lying = 0;
    let most = past.moments.iter().rev().take_while(|m| { lying += m.lies.len(); lying <= LYING }).count().clamp(1, KEPT);
    while past.moments.len() > most { past.moments.pop_front(); }
    let first = past.first();
    past.marks.retain(|m| m.at >= first);
}

/// Stands still, and shows the game as it was at the last kept moment up to `at`. The newest is now.
pub fn show(world: &mut World, at: u64) -> bool {
    if !world.contains_resource::<Past>() { return false }
    // Now is kept too, to come back to.
    if world.resource::<Past>().shown.is_none() && world.resource::<Past>().moments.back().is_none_or(|m| m.at < world.resource::<Past>().now) { keep(world) }
    let past = world.resource::<Past>();
    let i = past.moments.partition_point(|m| m.at <= at).saturating_sub(1);
    if i >= past.moments.len() { return false }
    if past.shown == Some(i) { return true }
    be(world, i);
    world.resource_mut::<Past>().shown = Some(i);
    true
}
/// Goes on from the moment that is looked at, and what came after it has not been; or, with `now`, from where it was.
pub fn go_on(world: &mut World, now: bool) {
    let Some(mut past) = world.get_resource_mut::<Past>() else { return };
    let Some(i) = past.shown.take() else { return };
    let last = past.moments.len() - 1;
    if now { if i != last { be(world, last) } return }
    past.moments.truncate(i + 1);
    let at = past.moments[i].at;
    (past.now, past.last, past.off) = (at, None, None);
    // Where one fell and was caught is still worth knowing when it is tried again; what one did is not done any more.
    past.marks.retain(|m| m.at <= at);
}
/// Nothing that was is to come back to: another game, or this one from its beginning.
pub fn forget(world: &mut World) { if world.contains_resource::<Past>() { world.insert_resource(Past::default()) } }
/// The moment looked at once more, in the game as its files are now.
pub fn again(world: &mut World) { if let Some(i) = world.get_resource::<Past>().and_then(|p| p.shown) { be(world, i) } }

/// The game is as it was in a moment that is kept.
fn be(world: &mut World, i: usize) {
    let mut past = std::mem::take(&mut *world.resource_mut::<Past>());
    if let Some(m) = past.moments.get(i) { as_then(world, m) }
    past.shown = past.shown.map(|_| i);
    *world.resource_mut::<Past>() = past;
}
fn as_then(world: &mut World, m: &Moment) {
    let Playing(now) = world.resource::<Playing>().clone();
    if now.level != m.pack.level {
        // A level that is gone from the game since cannot be gone back to.
        let Some(there) = now.at(&m.pack.level) else { return };
        things::lay(world, Arc::new(there));
        things::enter(world);
    }
    let Playing(pack) = world.resource::<Playing>().clone();
    let same = Arc::ptr_eq(&pack, &m.pack) || pack.squares == m.pack.squares && pack.kinds == m.pack.kinds;
    let stood = |p: &Pack, id: &str| p.stands().find(|t| t.id == id).cloned();
    // What was put somewhere else, or is something else since, is as the files have it.
    let moved = |id: &Arc<str>| !same && !crate::feats::made(id) && { let (a, b) = (stood(&m.pack, id), stood(&pack, id)); a.is_none() || a != b };

    let thrown: Vec<Entity> = world.query_filtered::<Entity, With<Flies>>().iter(world).collect();
    for e in thrown { things::take(world, e) }
    crate::fallen::clear(world);
    // What was made since is not there yet, and what was there then is again.
    let made: Vec<Entity> = world.query::<(Entity, &Thing)>().iter(world).filter(|(_, t)| crate::feats::made(&t.id) && !m.made.all.contains_key(&t.id)).map(|(e, _)| e).collect();
    for e in made { things::take(world, e) }
    let mut made = m.made.clone();
    if !same { Arc::make_mut(&mut made.all).retain(|_, s| pack.kind(&s.kind).is_some()) }
    world.insert_resource(made);
    let here: Vec<(Entity, Thing)> = world.query::<(Entity, &Thing)>().iter(world).map(|(e, t)| (e, t.clone())).collect();
    let known: HashSet<&Arc<str>> = here.iter().map(|(_, t)| &t.id).collect();
    let gone = |c: &HashMap<Arc<str>, Changed>, id: &Arc<str>| c.get(id).is_some_and(|c| c.gone);
    // Something that was taken since is there again.
    let missing = { let had = &world.resource::<Known>().changed; had.iter().any(|(id, c)| c.gone && !gone(&m.changed, id) && !known.contains(id)) };
    let mut lit = std::collections::BTreeMap::new();
    let changed: HashMap<Arc<str>, Changed> = m.changed.iter().filter(|(id, _)| same || ***id == *crate::code::YOU || stood(&pack, id).is_some() || m.made.all.contains_key(*id)).map(|(id, c)| (id.clone(), if moved(id) { Changed { place: None, ..*c } } else { *c })).collect();
    for t in pack.stands().filter(|t| changed.get(t.id.as_str()).is_some_and(|c| c.lit)) { if let Some(k) = pack.kind(&t.kind) { *lit.entry(k).or_default() += 1 } }
    let set = |world: &mut World| { let mut known = world.resource_mut::<Known>(); (known.changed, known.lit) = (changed.clone(), lit.clone()) };
    world.insert_resource(Clock { tick: m.tick });
    crate::doors::be(world, &m.ride.doors);
    let (who, place) = m.who.clone();
    player::take_over(world, &who, place);
    if missing { set(world); things::stand_anew(world) } else {
        for (e, t) in &here { if gone(&changed, &t.id) { things::take(world, *e) } }
        set(world);
        crate::squares::all_near(world);
        crate::feats::stand_made(world);
    }
    let all: Vec<(Entity, Arc<str>, bool)> = world.query::<(Entity, &Thing, Has<Lit>)>().iter(world).map(|(e, t, lit)| (e, t.id.clone(), lit)).collect();
    for (e, id, was) in &all {
        let now = changed.get(id).is_some_and(|c| c.lit);
        if now && !was { world.entity_mut(*e).insert(Lit); } else if !now && *was { world.entity_mut(*e).remove::<Lit>(); }
    }
    let by: HashMap<&Arc<str>, Entity> = all.iter().map(|(e, id, _)| (id, *e)).collect();
    let mut puts: Vec<(Entity, Place, Vector, Vector)> = m.lies.iter().filter(|l| !moved(&l.0)).filter_map(|(id, p, v, w)| Some((*by.get(id)?, *p, *v, *w))).collect();
    for (id, mind, place) in &m.minds {
        let Some(&e) = by.get(id) else { continue };
        let Some(mut now) = world.get_mut::<Mind>(e) else { continue };
        // One whose ways are others now begins with them, from where it was unless it was put elsewhere.
        if now.same(mind) { *now = mind.clone() }
        if !moved(id) || stood(&pack, id).map(|t| t.at) == stood(&m.pack, id).map(|t| t.at) { puts.push((e, *place, Vector::ZERO, Vector::ZERO)) }
    }
    // What a script had put somewhere.
    let put: Vec<(Entity, Place)> = world.query_filtered::<(Entity, &Thing, &Place), (Without<Mind>, Without<Travelling>, Without<Falls>, With<Was>)>().iter(world).filter_map(|(e, t, p)| {
        let there = changed.get(&t.id).and_then(|c| c.place).or_else(|| stood(&pack, &t.id).map(|s| Place { at: Vector::from(s.at), turn: crate::files::turned(s.turn) }))?;
        (there != *p).then_some((e, there))
    }).collect();
    puts.extend(put.into_iter().map(|(e, p)| (e, p, Vector::ZERO, Vector::ZERO)));
    let travels: Vec<(Entity, Place)> = world.query::<(Entity, &Travelling, &Place)>().iter(world).map(|(e, t, p)| (e, Place { at: t.at(m.tick), turn: p.turn })).collect();
    puts.extend(travels.into_iter().map(|(e, p)| (e, p, Vector::ZERO, Vector::ZERO)));
    for (e, place, along, round) in puts {
        if let Some(mut p) = world.get_mut::<Place>(e) { *p = place }
        if let Some(mut w) = world.get_mut::<Was>(e) { w.0 = place }
        let Some(Solid(body)) = world.get::<Solid>(e).copied() else { continue };
        if let Some(b) = world.resource_mut::<Physics>().0.bodies.get_mut(body) {
            b.set_position(Pose::from_parts(place.at, place.turn), true);
            if b.is_dynamic() { b.set_linvel(along, true); b.set_angvel(round, true) }
        }
    }
    crate::race::again(world, &m.ride);
    let Rules(steps) = world.resource::<Rules>().clone();
    let score = steps.counts.iter().map(|c| m.steps.counts.iter().position(|o| o == c).and_then(|i| m.score.get(i)).copied().unwrap_or(0)).collect();
    let done = if pack.rules == m.pack.rules { m.done.clone() } else { Touching::again(m.done.clone(), std::iter::empty()).carried(&m.pack.rules, &pack.rules).done };
    world.insert_resource(Score(score));
    world.insert_resource(Touching::again(done, m.held.iter().filter_map(|id| Some((id.clone(), *by.get(id)?)))));
    world.insert_resource(m.state);
    world.insert_resource(m.leaving.clone());
    world.insert_resource(if pack.same_rules(&m.pack) { m.later.clone() } else { Later::default() });
    world.insert_resource(Elsewhere(m.elsewhere.clone()));
    world.insert_resource(Hearts(if pack.game.hearts == m.pack.game.hearts { m.hearts } else { pack.game.hearts }));
}
