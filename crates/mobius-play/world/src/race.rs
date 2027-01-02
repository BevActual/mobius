//! Racing along a road, and driving along one by itself. A race begins with everyone on the grid behind the line and three
//! seconds to wait; a lap counts when the line is crossed after every flag was passed. Those who drive by themselves look
//! ahead along the road, slow down for what comes, and go round who is in their way.
use crate::drive::{self, Asked, Car, Roads};
use crate::files::Pack;
use crate::physics::{GRAVITY, Physics, Solid, Vector};
use crate::player::Player;
use crate::rules::{Happened, What};
use crate::things::{Place, Playing, Size, State, Thing, Was};
use crate::{DT, physics::Falls};
use bevy_ecs::prelude::*;
use std::sync::Arc;

/// Seconds from the grid to go.
pub const WAITS: f64 = 3.0;
/// How far apart two rows of the grid are, in metres.
const ROW: f64 = 6.0;
/// How one in the race is called, which no thing of a game can be.
pub const RACER: &str = "race ";

/// One in the race.
#[derive(Clone, Debug, PartialEq)]
pub struct Runner {
    /// `None` is you.
    pub who: Option<Arc<str>>,
    pub name: String,
    pub lap: u32,
    /// Flags passed in this lap.
    pub flags: u32,
    /// Where on the road it is, and how far it has come in all: what the places go by.
    at: usize,
    pub gone: f64,
    /// When its lap began, its best one, and when it came in.
    began: f64,
    pub best: Option<f64>,
    pub done: Option<f64>,
}
#[derive(Resource, Clone, Debug, Default)]
pub struct Race {
    pub on: bool,
    pub road: usize,
    pub laps: u32,
    pub flags: u32,
    /// Seconds since it began; below nought while it is waited for.
    pub time: f64,
    pub all: Vec<Runner>,
    /// The place you came in at.
    pub came: Option<u32>,
}
impl Race {
    pub fn waits(&self) -> bool { self.on && self.time < 0.0 }
    pub fn you(&self) -> Option<&Runner> { self.all.iter().find(|r| r.who.is_none()) }
    /// Who is where: 1 is first.
    pub fn place(&self, of: &Runner) -> u32 { 1 + self.all.iter().filter(|o| *o != of && ahead(o, of)).count() as u32 }
    /// Seconds of the lap that is driven.
    pub fn lap_time(&self, of: &Runner) -> f64 { (of.done.unwrap_or(self.time) - of.began).max(0.0) }
    /// The one right before you, and how many seconds away that is.
    pub fn before(&self) -> Option<(&Runner, f64)> {
        let you = self.you()?;
        self.all.iter().filter(|o| o.who.is_some() && ahead(o, you)).min_by(|a, b| a.gone.total_cmp(&b.gone)).map(|o| (o, (o.gone - you.gone).max(0.0)))
    }
}
fn ahead(a: &Runner, b: &Runner) -> bool { match (a.done, b.done) { (Some(a), Some(b)) => a < b, (Some(_), None) => true, (None, Some(_)) => false, _ => a.gone > b.gone } }

/// Where on its road each flag is, the first being the line it begins and ends at.
pub fn flags(t: &crate::road::Track, many: u32) -> Vec<usize> {
    if t.round { (0..=many).map(|k| t.index(t.long * f64::from(k) / f64::from(many + 1))).collect() } else { (0..=many + 1).map(|k| t.index(t.long * f64::from(k) / f64::from(many + 1))).collect() }
}

/// Puts everybody on the grid, when a race is run on one of the roads and you drive.
pub fn begin(world: &mut World) {
    world.insert_resource(Race::default());
    let roads = world.resource::<Roads>().0.clone();
    let Some((road, track)) = roads.iter().enumerate().find(|(_, t)| t.race.is_some()) else { return };
    let Some(how) = track.race.clone() else { return };
    let Some(you) = world.query_filtered::<Entity, (With<Player>, With<Car>)>().iter(world).next() else { return };
    let Playing(pack) = world.resource::<Playing>().clone();
    let many = how.others.len();
    // You begin last, and the one named first is in front.
    let spot = |n: usize| {
        let side = if n.is_multiple_of(2) { 1.0 } else { -1.0 } * if many == 0 { 0.0 } else { track.wide * 0.22 };
        // Past the start of a road that does not go round there is nothing to stand on: the last stands at its start.
        let (rows, row) = (many / 2, n / 2);
        let i = if track.round { track.on(0, -4.0 - row as f64 * ROW) } else { track.on(0, 3.0 + (rows - row) as f64 * ROW) };
        let p = track.stands(i, side, 0.12);
        (Place { at: p.translation, turn: p.rotation }, i)
    };
    let mut race = Race { on: true, road, laps: if track.round { how.laps } else { 1 }, flags: how.flags, time: -WAITS, ..Race::default() };
    let runner = |who: Option<Arc<str>>, name: String, at: usize| Runner { who, name, lap: 0, flags: how.flags, at, gone: if track.round { track.far[at] - track.long } else { track.far[at] }, began: 0.0, best: None, done: None };
    for (n, kind) in how.others.iter().enumerate() {
        let Some(kind) = pack.kind(kind) else { continue };
        let (place, at) = spot(n);
        let id = racer(n);
        let same = how.others[..n].iter().filter(|o| pack.kind(o) == Some(kind)).count();
        let (name, more) = (&pack.kinds[kind].name, how.others.iter().filter(|o| pack.kind(o) == Some(kind)).count() > 1);
        race.all.push(runner(Some(id.clone()), if more { format!("{name} {}", same + 1) } else { name.clone() }, at));
        let mut car = Car::new(kind, &pack, 1.0);
        car.road = Some((road, at));
        join(world, id, car, place);
    }
    let (place, at) = spot(many);
    race.all.push(runner(None, pack.kinds[world.get::<Car>(you).map_or(0, |c| c.kind)].name.clone(), at));
    // One that does not go round has its line at its start, and is in its first lap from there.
    if !track.round { for r in &mut race.all { (r.lap, r.flags) = (1, 0) } }
    crate::player::put(world, |_| place);
    for (mut p, mut c) in world.query::<(&mut Player, &mut Car)>().iter_mut(world) { (p.start, p.firm) = (place, place); c.road = Some((road, at)) }
    world.insert_resource(race);
}

fn racer(n: usize) -> Arc<str> { format!("{RACER}{}", n + 1).into() }
/// One of those you race against is there.
fn join(world: &mut World, id: Arc<str>, car: Car, place: Place) -> Entity {
    let (kind, build) = (car.kind, car.build.clone());
    let e = world.spawn((place, Was(place), Size(1.0), Thing { id, kind }, Falls, car)).id();
    let body = drive::body(&mut world.resource_mut::<Physics>(), &build, place, u128::from(e.to_bits()));
    world.entity_mut(e).insert(Solid(body));
    e
}

/// Everything on wheels and the race, as they are in a moment.
#[derive(Clone, Debug, Default)]
pub struct Ride { pub(crate) doors: crate::doors::Doors, race: Race, roads: Roads, cars: Vec<(Option<Arc<str>>, Car, Place, Vector, Vector)> }
pub fn keep(world: &mut World) -> Ride {
    let bodies = &world.resource::<Physics>().0.bodies;
    let cars = world.try_query::<(&Car, &Place, &Solid, Option<&Thing>)>().map(|mut q| q.iter(world).filter_map(|(c, p, s, t)| { let b = bodies.get(s.0)?; Some((t.map(|t| t.id.clone()), c.clone(), *p, b.linvel(), b.angvel())) }).collect()).unwrap_or_default();
    Ride { doors: world.resource::<crate::doors::Doors>().clone(), race: world.resource::<Race>().clone(), roads: world.resource::<Roads>().clone(), cars }
}
/// As it was then, in the game as it is now. On another road, or against others, a race begins anew.
pub fn again(world: &mut World, ride: &Ride) {
    if ride.cars.is_empty() { return }
    let roads = world.resource::<Roads>().clone();
    if ride.race.on || world.resource::<Race>().on {
        if roads.0 != ride.roads.0 { return begin(world) }
        let others: Vec<Entity> = world.query_filtered::<(Entity, &Thing), With<Car>>().iter(world).filter(|(_, t)| t.id.starts_with(RACER)).map(|(e, _)| e).collect();
        for e in others { crate::things::take(world, e) }
        let Playing(pack) = world.resource::<Playing>().clone();
        let names = roads.0.get(ride.race.road).and_then(|t| t.race.as_ref()).map(|r| r.others.clone()).unwrap_or_default();
        for (n, name) in names.iter().enumerate() {
            let id = racer(n);
            if let (Some(kind), Some((_, _, place, ..))) = (pack.kind(name), ride.cars.iter().find(|c| c.0.as_ref() == Some(&id))) { join(world, id, Car::new(kind, &pack, 1.0), *place); }
        }
        world.insert_resource(ride.race.clone());
    }
    for (id, was, place, v, w) in &ride.cars {
        let Some(e) = world.query_filtered::<(Entity, Option<&Thing>), With<Car>>().iter(world).find(|(_, t)| t.map(|t| &t.id) == id.as_ref()).map(|(e, _)| e) else { continue };
        if let Some(mut c) = world.get_mut::<Car>(e) { let (kind, build, n) = (c.kind, c.build.clone(), c.build.wheels.len()); *c = Car { kind, build, ..was.clone() }; c.turned.resize(n, 0.0); c.up.resize(n, 0.0) }
        if let Some(mut p) = world.get_mut::<Place>(e) { *p = *place }
        if let Some(mut p) = world.get_mut::<Was>(e) { p.0 = *place }
        let Some(Solid(body)) = world.get::<Solid>(e).copied() else { continue };
        let mut physics = world.resource_mut::<Physics>();
        drive::set(&mut physics, body, *place);
        if let Some(b) = physics.0.bodies.get_mut(body) { b.set_linvel(*v, true); b.set_angvel(*w, true) }
    }
}

/// How far each has come.
pub fn run(mut race: ResMut<Race>, roads: Res<Roads>, mut state: ResMut<State>, playing: Res<Playing>, mut happened: ResMut<Happened>, cars: Query<(&Car, &Place, Option<&Thing>, Has<Player>)>) {
    if !race.on || *state == State::Won { return }
    let was = race.time;
    race.time += DT;
    if was < 0.0 && race.time >= 0.0 { happened.0.push(What::Went) } else if race.time < 0.0 && libm::ceil(-was) > libm::ceil(-race.time) { happened.0.push(What::Waits((-race.time).ceil() as u32)) }
    let Some(t) = roads.0.get(race.road).cloned() else { return };
    let flags = flags(&t, race.flags);
    let (time, laps, many) = (race.time, race.laps, race.flags);
    for r in &mut race.all {
        if r.done.is_some() { continue }
        let Some((_, place, ..)) = cars.iter().find(|(_, _, thing, you)| match &r.who { None => *you, Some(id) => thing.is_some_and(|t| t.id == *id) }) else { continue };
        let now = t.nearest(place.at, Some(r.at));
        let was = std::mem::replace(&mut r.at, now);
        // Off by far it has not passed anything, and comes back to where it left the road.
        if t.at[now].distance(place.at) > t.wide * 1.5 + 4.0 { continue }
        let n = t.at.len() as isize;
        let moved = { let d = now as isize - was as isize; if t.round { (d + n / 2).rem_euclid(n) - n / 2 } else { d } };
        let past = |flag: usize| moved > 0 && { let d = flag as isize - was as isize; let d = if t.round { d.rem_euclid(n) } else { d }; d > 0 && d <= moved };
        if let Some(next) = flags.get(r.flags as usize + 1) && r.flags < many && r.lap > 0 && past(*next) {
            r.flags += 1;
            if r.who.is_none() { happened.0.push(What::Flag) }
        }
        let end = if t.round { past(0) || (moved > 0 && now < was) } else { now + 2 >= t.at.len() };
        if end && r.flags == many {
            if r.lap > 0 { let took = time - r.began; r.best = Some(r.best.map_or(took, |b| b.min(took))) }
            r.began = if r.lap == 0 { 0.0 } else { time };
            (r.lap, r.flags) = (r.lap + 1, 0);
            if r.lap > laps { r.done = Some(time); r.lap = laps }
            else if r.who.is_none() && r.lap > 1 { happened.0.push(What::Lap(r.lap)) }
        }
        let laps = f64::from(r.lap) - 1.0;
        // Just before the line in a new lap, or just behind it in the old one, is no whole lap.
        let far = t.far[now];
        let far = if t.round && r.flags == 0 && far > t.long * 0.75 { far - t.long } else if t.round && r.flags == many && far < t.long * 0.25 { far + t.long } else { far };
        r.gone = laps * t.long + far;
    }
    if race.came.is_none() && let Some(you) = race.you().filter(|r| r.done.is_some()) {
        let place = race.place(you);
        race.came = Some(place);
        happened.0.push(What::Finished(place));
        // Without a rule for it, coming in is the end of the game.
        if !playing.0.rules.iter().any(|r| matches!(r.when, crate::files::When::Finishes(_))) { *state = State::Won; happened.0.push(What::Won) }
    }
}

/// How one that drives by itself does it.
pub(crate) fn drives(own: Entity, car: &mut Car, place: &Place, roads: &Roads, race: &Race, all: &[(Entity, Vector, Vector)], id: &str) -> Asked {
    let Some((r, i)) = car.road else { return Asked { holds: true, ..Asked::default() } };
    let Some(t) = roads.0.get(r) else { return Asked::default() };
    let runner = race.all.iter().position(|o| match &o.who { Some(w) => &**w == id, None => id.is_empty() }).filter(|_| race.on && race.road == r);
    // Each goes a little differently, and always the same: none of them quite as well as it could be done.
    let n = runner.unwrap_or(id.len() + id.bytes().map(usize::from).sum::<usize>());
    let skill = if id.is_empty() { 0.9 } else { 0.9 - 0.045 * ((n * 5) % 4) as f64 };
    let speed = car.speed.abs();
    let end = !t.round && t.far[i] > t.long - (4.0 + speed * 1.2);
    if runner.is_some_and(|n| race.all[n].done.is_some()) && !t.round || (end && runner.is_none()) { return Asked { holds: speed < 1.0, ahead: if speed > 1.0 { -0.6 } else { 0.0 }, left: 0.0, stays: false } }
    let here = place.at;
    let ahead = place.turn * Vector::X;
    // Its own line: near the middle, and to the inside of what comes.
    let look = 3.0 + speed * 0.42;
    let to = t.on(i, look);
    let bend = t.bend(t.on(i, look * 1.4));
    let most = (t.wide / 2.0 - car.build.half.y - 0.5).max(0.0);
    let mut aside = (bend * 30.0).clamp(-0.8, 0.8) * most + if n.is_multiple_of(2) { 0.18 } else { -0.18 } * most;
    // Round who is in front and slower.
    let mut eases = 1.0f64;
    for (e, at, v) in all {
        if *e == own { continue }
        let d = *at - here;
        let (far, off) = (d.dot(ahead), d.dot(t.left(i)));
        if (0.0..8.0 + speed * 0.5).contains(&far) && off.abs() < car.build.half.y * 2.4 && v.length() < speed + 2.0 {
            let j = t.nearest(*at, Some(i));
            let theirs = t.aside(*at, j);
            aside = if theirs > 0.0 { theirs - car.build.half.y * 2.0 - 0.7 } else { theirs + car.build.half.y * 2.0 + 0.7 }.clamp(-most, most);
            if far < 5.0 && off.abs() < car.build.half.y * 1.6 { eases = eases.min(0.35) }
        }
    }
    let goal = t.at[to] + t.left(to) * aside;
    let gap = goal - here;
    let (along, across) = (gap.dot(ahead), gap.dot(place.turn * Vector::Y));
    let off = libm::atan2(across, along);
    // As fast as the sharpest bend it can still slow down for lets it.
    let hold = 1.55 * car.build.drive.grip * t.of.holds() * GRAVITY * skill * skill;
    let mut fast = car.build.drive.speed * (0.8 + 0.2 * skill);
    let mut far = 0.0;
    while far < 6.0 + speed * speed / 16.0 {
        let k = t.bend(t.on(i, far)).abs();
        if k > 1e-4 { fast = fast.min(libm::sqrt(hold * 0.62 / k + 2.0 * 6.5 * far)) }
        far += 2.0;
    }
    car.stuck = if speed < 0.7 && !race.waits() { car.stuck + DT } else { 0.0 };
    let asks = ((fast * if eases < 1.0 { 0.85 } else { 1.0 } - car.speed) * 0.5).clamp(-1.0, 1.0);
    Asked { left: (off * 2.4).clamp(-1.0, 1.0), ahead: if along < 0.0 { 0.35 } else if asks < 0.0 && asks > -0.15 { 0.0 } else { asks }, holds: false, stays: false }
}

/// Things that drive by themselves, along the nearest road.
pub fn itself(pack: &Pack, kind: usize) -> bool { pack.kinds[kind].drive.is_some_and(|d| d.itself) }
