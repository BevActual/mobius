//! What goes on wheels. Each wheel feels for the ground with a ray and holds the car up on a spring; where it stands it
//! pushes, brakes and holds sideways, as far as it grips there and no further, so a car slides when more is asked of it.
//! Rapier does the rest: what it runs into, and how it flies. A car knows the nearest road, if there is one, to hold better
//! on it and to be put back on it.
use crate::files::{Drive, Kind, Object, Pack, Shape};
use crate::physics::{GRAVITY, Physics, Pose, Rotation, Solid, Vector};
use crate::player::{Keys, Player};
use crate::race::{self, Race};
use crate::road::Track;
use crate::things::{Place, Playing, Size, State, Thing, Was};
use crate::{DT, Moving};
use bevy_ecs::prelude::*;
use rapier3d_f64::prelude::{ColliderBuilder, MassProperties, QueryFilter, Ray, RigidBodyBuilder, RigidBodyHandle, SharedShape};
use std::sync::Arc;

/// What a car weighs when its kind does not say, in kilograms.
const KG: f64 = 850.0;
/// How far a wheel goes down from where it stands at rest, and how far up, as parts of its own size.
const DROOP: f64 = 0.45;
const SQUASH: f64 = 0.75;
/// How far its springs give under its own weight, in metres, and how soon they come to rest.
const GIVES: f64 = 0.09;
const CALMS: f64 = 0.55;
/// What a wheel holds on a good road, for each newton that stands on it, and how much less off every road.
const HOLDS: f64 = 1.55;
const OFF: f64 = 0.72;
/// How hard it brakes, and how much it is slowed by the air and the ground alone, in metres a second each second.
const BRAKES: f64 = 13.0;
const ROLLS: f64 = 0.9;
/// What is left of what its back wheels hold while they are held: so little that the back steps out.
const SLIPS: f64 = 0.3;
/// How far the front wheels turn, in radians, and how quickly the hands turn them.
const TURNS: f64 = 0.56;
const HANDS: f64 = 4.2;
/// On its roof or its side for so long, in seconds, it is put back on its wheels.
const OVER: f64 = 1.8;

/// A wheel: where its middle is, how large it is, and which of its kind's objects turn with it.
#[derive(Clone, Debug, PartialEq)]
pub struct Wheel { pub at: Vector, pub r: f64, pub objects: Vec<usize> }

/// The wheels a kind has: what is round, stands upright along the way it goes and is down at the ground, with everything
/// on the same axle end. They need no names.
pub fn wheels(kind: &Kind) -> Vec<Wheel> {
    let round = |o: &Object| matches!(o.kind, Shape::Cylinder | Shape::Torus | Shape::Sphere | Shape::Cone);
    let across = |o: &Object| (o.pose().rotation * Vector::Z).y.abs() > 0.94;
    // Three's ring is 1.4 times as wide as its number says, tube and all.
    let wide = |o: &Object| o.scale[0].abs().max(o.scale[1].abs()) * if o.kind == Shape::Torus { 1.4 } else { 1.0 };
    let all = &kind.look.objects;
    let mut tires: Vec<(usize, Vector, f64)> = all.iter().enumerate().filter(|(_, o)| matches!(o.kind, Shape::Cylinder | Shape::Torus) && across(o) && wide(o) > 0.06).map(|(n, o)| (n, Vector::from(o.at), wide(o))).collect();
    tires.sort_by(|a, b| b.2.total_cmp(&a.2).then(a.0.cmp(&b.0)));
    let mut found: Vec<Wheel> = Vec::new();
    for (_, at, r) in tires {
        // A hub lies in the tire that was found before it.
        if found.iter().any(|w| (w.at.x - at.x).hypot(w.at.z - at.z) < w.r * 0.6 && (w.at.y - at.y).abs() < w.r * 1.2) { continue }
        found.push(Wheel { at, r, objects: Vec::new() });
    }
    let low = found.iter().map(|w| w.at.z - w.r).fold(f64::INFINITY, f64::min);
    found.retain(|w| w.at.z - w.r < low + w.r * 0.4);
    if found.len() < 2 { return Vec::new() }
    for w in &mut found {
        w.objects = all.iter().enumerate().filter(|(_, o)| {
            let far = (o.at[0] - w.at.x).hypot(o.at[2] - w.at.z);
            let size = if round(o) { wide(o) } else { o.scale.iter().fold(0.0f64, |a, b| a.max(b.abs())) };
            far < w.r * 0.95 && far + size <= w.r * 1.06 && (o.at[1] - w.at.y).abs() < w.r * 0.9
        }).map(|(n, _)| n).collect();
    }
    found.sort_by(|a, b| b.at.x.total_cmp(&a.at.x).then(b.at.y.total_cmp(&a.at.y)));
    found
}

/// How a kind is built, for going: its wheels and the box of its body, at one size.
#[derive(Clone, Debug, PartialEq)]
pub struct Build { pub drive: Drive, pub wheels: Vec<Wheel>, /** The middle of its body and half its size. */ pub middle: Vector, pub half: Vector, pub kg: f64, /** Where its weight is, and how far its axles are apart. */ weight: Vector, long: f64 }
impl Build {
    pub fn of(kind: &Kind, size: f64) -> Build {
        let (mut low, mut high) = (Vector::splat(f64::INFINITY), Vector::splat(f64::NEG_INFINITY));
        let model = kind.look.model.is_some() && kind.look.objects.is_empty();
        for o in if model { kind.body.solid.as_deref().unwrap_or_default() } else { &kind.look.objects } { for p in &crate::tri::shape(o).at { let p = Vector::new(f64::from(p.x), f64::from(p.y), f64::from(p.z)); (low, high) = (low.min(p), high.max(p)) } }
        if low.x > high.x { (low, high) = (Vector::new(-1.8, -0.8, 0.0), Vector::new(1.8, 0.8, 1.3)) }
        let (long, wide, tall) = (high.x - low.x, high.y - low.y, high.z - low.z);
        let mut wheels = wheels(kind);
        // None to be seen: four where a car has them.
        if wheels.len() < 2 { let r = (tall * 0.24).min(long * 0.12).max(0.08); wheels = [(0.32, 0.42), (0.32, -0.42), (-0.32, 0.42), (-0.32, -0.42)].map(|(x, y)| Wheel { at: Vector::new((low.x + high.x) / 2.0 + x * long, (low.y + high.y) / 2.0 + y * wide, low.z + r), r, objects: Vec::new() }).into() }
        // Two behind each other stand as wide as the body, or it would fall over.
        let r = wheels.iter().map(|w| w.r).fold(0.0, f64::max);
        // Its body is over its axles, and its roof rounded off, so that it lies on neither.
        let (under, top) = (low.z + r * 0.95, (low.z + tall * 0.82).max(low.z + r * 1.5));
        let (front, back) = wheels.iter().fold((f64::NEG_INFINITY, f64::INFINITY), |(a, b), w| (a.max(w.at.x), b.min(w.at.x)));
        for w in &mut wheels { w.at *= size; w.r *= size }
        Build {
            drive: kind.drive.unwrap_or_default(), middle: Vector::new((low.x + high.x) / 2.0, (low.y + high.y) / 2.0, (under + top) / 2.0) * size, half: (Vector::new(long, wide, top - under) / 2.0).max(Vector::splat(0.05)) * size,
            kg: kind.body.kg.unwrap_or(KG).clamp(5.0, 1e5) * size.powi(3), weight: Vector::new((front + back) / 2.0, (low.y + high.y) / 2.0, low.z + r * 0.8) * size, long: (front - back).max(long * 0.3) * size, wheels,
        }
    }
    pub fn shape(&self, grown: f64) -> SharedShape { let h = self.half + Vector::splat(grown); let round = h.min_element() * 0.35; SharedShape::round_cuboid(h.x - round, h.y - round, h.z - round, round) }
    /// How high its eyes are, to be looked at and to look from.
    pub fn eyes(&self) -> f64 { self.middle.z + self.half.z * 0.7 }
}

/// A car as it is now.
#[derive(Component, Clone, Debug)]
pub struct Car {
    pub kind: usize,
    pub build: Arc<Build>,
    /// How far its front wheels are turned, in radians to the left.
    pub steer: f64,
    /// For each wheel, how far it is round, and how far up it is now from where its look has it.
    pub turned: Vec<f64>,
    pub up: Vec<f64>,
    /// How fast it goes the way it points, in metres a second, and how much of its grip is gone: over 1 it slides.
    pub speed: f64,
    pub slides: f64,
    /// How hard it is driven, from -1 to 1, for how it sounds.
    pub pulls: f64,
    /// How many of its wheels stand on something.
    pub stands: usize,
    pub(crate) lies: f64,
    /// The road it is on or was last, by its number, and where along it.
    pub road: Option<(usize, usize)>,
    /// How long it has not got anywhere though it should.
    pub(crate) stuck: f64,
}
/// The roads of the level, as they lie.
#[derive(Resource, Default, Clone, Debug)]
pub struct Roads(pub Vec<Arc<Track>>, /** What each lies on. */ Vec<Arc<str>>);
impl Roads {
    /// The roads on a thing. They stay known while its square is far away.
    pub fn add(&mut self, on: &str, roads: impl Iterator<Item = Track>) {
        if self.1.iter().any(|o| &**o == on) { return }
        for t in roads { self.0.push(Arc::new(t)); self.1.push(on.into()) }
    }
}

/// What a car is asked to do: to the left and ahead from -1 to 1, and whether its back wheels are held.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Asked { pub left: f64, pub ahead: f64, pub holds: bool, /** Nobody is in it. */ pub stays: bool }

impl Car {
    pub fn new(kind: usize, pack: &Pack, size: f64) -> Car {
        let build = Build::of(&pack.kinds[kind], size);
        let n = build.wheels.len();
        Car { kind, build: Arc::new(build), steer: 0.0, turned: vec![0.0; n], up: vec![0.0; n], speed: 0.0, slides: 0.0, pulls: 0.0, stands: 0, lies: 0.0, road: None, stuck: 0.0 }
    }
}

/// Puts a car's body in the world.
pub fn body(physics: &mut Physics, build: &Build, place: Place, tag: u128) -> RigidBodyHandle {
    let (h, kg) = (build.half, build.kg);
    // As a box of its size would turn, and a little slower about its length, so that it does not roll over at once.
    let turns = Vector::new((h.y * h.y + h.z * h.z) * 1.6, h.x * h.x + h.z * h.z, h.x * h.x + h.y * h.y) * (kg / 3.0);
    let handle = physics.0.insert_body(RigidBodyBuilder::dynamic().pose(Pose::from_parts(place.at, place.turn)).ccd_enabled(true).linear_damping(0.0).angular_damping(0.4).can_sleep(false).additional_mass_properties(MassProperties::new(build.weight, kg, turns)));
    physics.0.insert_collider(ColliderBuilder::new(build.shape(0.0)).position(Pose::from_translation(build.middle)).user_data(tag).density(0.0).friction(0.25).restitution(0.15), Some(handle));
    handle
}
/// The one you play, as a car.
pub fn enter(world: &mut World, pack: &Pack, kind: usize, size: f64, place: Place) -> Entity {
    let car = Car::new(kind, pack, size);
    let handle = body(&mut world.resource_mut::<Physics>(), &car.build, place, u128::MAX);
    world.spawn((place, Was(place), Size(size), Solid(handle), car)).id()
}

/// Which way something is turned along the ground, and nothing else of how it stands.
pub fn level(turn: Rotation) -> Rotation { let a = turn * Vector::X; Rotation::from_rotation_z(libm::atan2(a.y, a.x)) }

type Cars<'w, 's> = Query<'w, 's, (Entity, &'static mut Car, &'static mut Place, &'static Solid, Option<&'static mut Player>, Option<&'static Thing>)>;
/// Before the physics: what each wheel does.
pub fn go(keys: Res<Keys>, state: Res<State>, roads: Res<Roads>, race: Res<Race>, playing: Res<Playing>, mut physics: ResMut<Physics>, mut cars: Cars) {
    if cars.is_empty() { return }
    let all: Vec<(Entity, Vector, Vector)> = cars.iter().filter_map(|(e, _, p, s, ..)| Some((e, p.at, physics.0.bodies.get(s.0)?.linvel()))).collect();
    for (e, mut car, place, solid, player, thing) in &mut cars {
        let car = &mut *car;
        find_road(car, place.at, &roads);
        let you = player.is_some();
        let mut asked = if *state == State::Won && you && race.came.is_some() { race::drives(e, car, &place, &roads, &race, &all, "") }
            else if *state == State::Won && you { Asked { ahead: 0.0, holds: true, ..Asked::default() } }
            else if you && !keys.itself { Asked { left: -keys.drive[0], ahead: keys.drive[1], holds: keys.jump, stays: false } }
            else if thing.is_some_and(|t| !t.id.starts_with(race::RACER) && !race::itself(&playing.0, t.kind)) { Asked { stays: true, ..Asked::default() } }
            else { race::drives(e, car, &place, &roads, &race, &all, thing.map_or("", |t| &t.id)) };
        if race.waits() { asked = Asked { holds: true, left: asked.left, ahead: 0.0, stays: asked.stays } }
        let Some(body) = physics.0.bodies.get(solid.0) else { continue };
        let (pose, v, w, com) = (*body.position(), body.linvel(), body.angvel(), body.center_of_mass());
        let b = car.build.clone();
        let (d, n) = (b.drive, b.wheels.len() as f64);
        let (ahead, up) = (pose.rotation * Vector::X, pose.rotation * Vector::Z);
        car.speed = v.dot(ahead);
        car.pulls += (asked.ahead - car.pulls) * (DT * 8.0);
        // The faster it goes, the less the same hands turn it: no more than it can hold, and a little over.
        let hold = HOLDS * d.grip * GRAVITY;
        let most = TURNS.min(libm::atan(hold * 1.25 * b.long / (v.length_squared() + 1.0)) + 0.02 + d.slides * 0.03);
        let want = asked.left.clamp(-1.0, 1.0) * most;
        car.steer += (want - car.steer).clamp(-HANDS * DT, HANDS * DT);
        let on = car.road.filter(|(r, i)| roads.0.get(*r).is_some_and(|t| t.aside(pose.translation, *i).abs() < t.wide / 2.0 + 0.2)).and_then(|(r, _)| roads.0.get(r)).map(|t| t.of.holds());
        let ground = on.unwrap_or(OFF);

        let filter = QueryFilter::default().exclude_rigid_body(solid.0).exclude_sensors().groups(crate::held::stands());
        let query = physics.0.query_pipeline_with_filter(filter);
        let (mut pushes, mut stands, mut gone) = (Vec::with_capacity(b.wheels.len()), 0usize, 0.0f64);
        let spring = b.kg * GRAVITY / n / GIVES;
        let calm = 2.0 * CALMS * libm::sqrt(spring * b.kg / n);
        for (i, wheel) in b.wheels.iter().enumerate() {
            let front = wheel.at.x > b.weight.x;
            let (high, low) = (wheel.r * SQUASH, wheel.r * DROOP);
            let from = pose.transform_point(wheel.at + Vector::Z * high);
            let most_far = high + low + wheel.r;
            let hit = query.cast_ray_and_get_normal(&Ray::new(from, -up), most_far, true).filter(|(_, h)| h.normal.dot(up) > 0.25 && h.time_of_impact > 1e-9);
            let wheel_up = hit.map_or(-low, |(_, h)| high + wheel.r - h.time_of_impact);
            car.up[i] += (wheel_up - car.up[i]) * if wheel_up > car.up[i] { 1.0 } else { 0.25 };
            let (s, c) = (libm::sin(car.steer), libm::cos(car.steer));
            let way = if front { ahead * c + (pose.rotation * Vector::Y) * s } else { ahead };
            let Some((_, h)) = hit else { car.turned[i] += (car.speed + asked.ahead * 6.0) / wheel.r * DT; continue };
            stands += 1;
            let at = from - up * h.time_of_impact;
            let moves = v + w.cross(at - com);
            // At rest it is pressed in by as much as its weight takes.
            let pressed = wheel_up + GIVES;
            let down = (spring * pressed - calm * moves.dot(h.normal)).clamp(0.0, b.kg * GRAVITY * 1.8);
            let way = (way - h.normal * way.dot(h.normal)).normalize_or(ahead);
            let side = h.normal.cross(way);
            let (along, across) = (moves.dot(way), moves.dot(side));
            let held = asked.stays || asked.holds && !front;
            let grip = HOLDS * d.grip * ground * down * if front { 1.06 } else { 1.0 - d.slides * 0.16 } * if held && !asked.stays { SLIPS } else { 1.0 };
            let part = b.kg / n;
            // It pushes less the nearer it is to the fastest it goes, and backwards at a third of that.
            let pull = if held { -along.clamp(-1.0, 1.0) * part * BRAKES * if asked.stays { 0.7 } else { 0.22 } }
                else if asked.ahead * along < 0.0 && along.abs() > 0.6 { asked.ahead * part * BRAKES }
                else if asked.ahead > 0.0 { asked.ahead * part * d.quick * (1.0 - libm::pow((along / d.speed).clamp(0.0, 1.5), 2.0)) }
                else if asked.ahead < 0.0 { asked.ahead * part * d.quick * (1.0 - (-along / (d.speed * 0.3)).clamp(0.0, 1.5)) }
                // Let go, it rolls out, and stands still on a slope.
                else { (-along / DT * 0.5).clamp(-ROLLS, ROLLS) * part };
            let drag = if on.is_none() { -along * part * 0.16 } else { -along * part * 0.012 };
            let hold = -across * part / DT * 0.55;
            let (pull, hold) = (pull + drag, hold);
            let asks = pull.hypot(hold);
            let much = if asks > grip { grip / asks } else { 1.0 };
            gone = gone.max(if grip > 1.0 { hold.abs() / grip } else { 0.0 });
            // Pushed a good way up towards where its weight is, so that it leans and does not fall over.
            let lifted = at + up * ((com - at).dot(up) * 0.75);
            pushes.push((h.normal * down, at));
            pushes.push(((way * pull + side * hold) * much, lifted));
            car.turned[i] += if held { 0.0 } else { along / wheel.r * DT };
        }
        car.stands = stands;
        car.slides += (gone - car.slides) * 0.2;
        let on_ground = stands as f64 / n;
        // How its nose follows the wheels: a good driver's hands do the rest, and the more it slides the less.
        let (nose, lean) = (w.dot(up), w - up * w.dot(up));
        let want = car.speed * libm::tan(car.steer) / b.long;
        let want = want.clamp(-hold / car.speed.abs().max(3.0) * 1.3, hold / car.speed.abs().max(3.0) * 1.3);
        let turns = b.kg * (b.half.x * b.half.x + b.half.y * b.half.y) / 3.0;
        let mut twist = up * ((want - nose) * turns * on_ground * (9.0 - 5.0 * d.slides) * if asked.holds { 0.35 } else { 1.0 });
        if stands < 2 {
            // In the air it comes level.
            let tips = up.cross(Vector::Z);
            twist += (tips * 7.0 - lean * 1.6) * turns;
        }
        car.lies = if up.z < 0.35 && v.length() < 2.0 || (stands == 0 && v.length() < 0.3) { car.lies + DT } else { 0.0 };
        let Some(body) = physics.0.bodies.get_mut(solid.0) else { continue };
        body.reset_forces(true);
        body.reset_torques(true);
        for (force, at) in pushes { body.add_force_at_point(force, at, true) }
        // The air holds it down a little when it is fast.
        body.add_force(-up * (v.length_squared() * b.kg * 0.0035 * on_ground), true);
        body.add_torque(twist, true);
        let lies = car.lies > OVER || (car.stuck > 3.0 && !you);
        if lies {
            (car.lies, car.stuck) = (0.0, 0.0);
            let to = back_on(car, &roads, Place { at: pose.translation, turn: pose.rotation });
            set(&mut physics, solid.0, to);
        }
    }
}

/// How far off its road, in metres, it is still put back on it.
const STRAYS: f64 = 60.0;
/// Where the car you drive was last on firm ground, on the road that is near.
pub(crate) fn nearest_road(world: &mut World) -> Option<Place> {
    let (firm, wide) = world.query::<(&Player, &Car)>().iter(world).next().map(|(p, c)| (p.firm.at, c.build.half.y))?;
    let (t, i, far) = world.resource::<Roads>().0.iter().map(|t| { let i = t.nearest(firm, None); (t, i, t.at[i].distance(firm)) }).min_by(|a, b| a.2.total_cmp(&b.2))?;
    let most = (t.wide / 2.0 - wide - 0.3).max(0.0);
    (far < STRAYS).then(|| { let p = t.stands(i, t.aside(firm, i).clamp(-most, most), 0.05); Place { at: p.translation, turn: p.rotation } })
}

/// On its wheels: where it is, or on its road when that is near.
pub fn back_on(car: &Car, roads: &Roads, at: Place) -> Place {
    if let Some((r, i)) = car.road && let Some(t) = roads.0.get(r) {
        let aside = t.aside(at.at, i);
        if aside.abs() < t.wide * 2.5 { let p = t.stands(i, aside.clamp(-t.wide * 0.3, t.wide * 0.3), 0.15); return Place { at: p.translation, turn: p.rotation } }
    }
    Place { at: at.at + Vector::Z * (car.build.half.y + 0.3), turn: level(at.turn) }
}
pub fn set(physics: &mut Physics, body: RigidBodyHandle, to: Place) {
    if let Some(b) = physics.0.bodies.get_mut(body) { b.set_position(Pose::from_parts(to.at, to.turn), true); b.set_linvel(Vector::ZERO, true); b.set_angvel(Vector::ZERO, true) }
}

fn find_road(car: &mut Car, at: Vector, roads: &Roads) {
    if let Some((r, i)) = car.road && let Some(t) = roads.0.get(r) {
        let i = t.nearest(at, Some(i));
        car.road = Some((r, i));
        if t.at[i].distance(at) < t.wide * 3.0 { return }
    }
    // Far off it: any that is nearer.
    let near = roads.0.iter().enumerate().map(|(r, t)| { let i = t.nearest(at, None); (r, i, t.at[i].distance(at)) }).min_by(|a, b| a.2.total_cmp(&b.2));
    if let Some((r, i, far)) = near && (car.road.is_none() || far < roads.0[r].wide * 2.0) { car.road = Some((r, i)) }
}

/// After the physics: where each car is now.
pub fn went(physics: Res<Physics>, mut cars: Query<(&Car, &mut Place, &Solid, Option<&mut Player>)>) {
    for (car, mut place, solid, player) in &mut cars {
        let Some(body) = physics.0.bodies.get(solid.0) else { continue };
        let p = body.position();
        *place = Place { at: p.translation, turn: p.rotation };
        let Some(mut you) = player else { continue };
        let ahead = p.rotation * Vector::X;
        you.speed = body.linvel();
        you.grounded = car.stands * 2 >= car.build.wheels.len();
        you.moving = Moving::Stands;
        if ahead.x.hypot(ahead.y) > 0.2 { you.facing = libm::atan2(ahead.y, ahead.x) }
        you.stood = if car.stands == car.build.wheels.len() && (p.rotation * Vector::Z).z > 0.85 { you.stood + DT } else { 0.0 };
        if you.stood > 0.5 { you.stood = 0.0; you.firm = Place { at: place.at, turn: level(place.turn) } }
        if you.safe > -1.0 { you.safe -= DT }
    }
}
