//! The one you play: a person that runs and jumps. Its feet are its place. It is moved, not pushed: the keys say where it
//! goes, and Rapier's character controller keeps it out of walls, up steps and on slopes.
use crate::DT;
use crate::drive::{self, Car};
use crate::files::Pack;
use crate::flat::{self, Figure};
use crate::physics::{GRAVITY, Physics, Pose, Rotation, Solid, Travelling, Vector};
use crate::rules::{Happened, What};
use crate::things::{Clock, Place, Playing, State, Was};
use bevy_ecs::prelude::*;
use rapier3d_f64::control::{CharacterAutostep, CharacterLength, KinematicCharacterController};
use rapier3d_f64::prelude::{Collider, ColliderBuilder, ColliderHandle, QueryFilter, Ray, RigidBodyBuilder, SharedShape};

/// Half as wide as it is, and how tall, in metres.
pub const WIDE: f64 = 0.27;
pub const TALL: f64 = 1.6;
/// Metres a second faster each second: on the ground, and in the air, where there is less to push on.
const QUICK: f64 = 38.0;
pub const QUICK_IN_AIR: f64 = 16.0;
/// Going up, coming down, and going up with the key let go: a jump that feels quick, and is as high as it is held for.
pub const RISING: f64 = 20.0;
pub const DROPPING: f64 = 30.0;
const CUT: f64 = 55.0;
const FASTEST_DROP: f64 = 25.0;
/// A jump still counts this long after the edge, and this long before landing, in seconds.
const LATE: f64 = 0.1;
const EARLY: f64 = 0.12;
const KG: f64 = 40.0;

/// What is held down now. `go` is along the ground, at most 1 long; the camera's way is already worked in.
#[derive(Resource, Clone, Copy, Debug, Default, PartialEq)]
pub struct Keys { pub go: [f64; 2], pub jump: bool, /** The same as they are held, to the right and ahead: how something on wheels is driven. */ pub drive: [f64; 2], /** Nobody holds them, and what has wheels finds its own way. */ pub itself: bool, /** To get in or out. */ pub enter: bool, /** What else is held, a bit for each of `Pack::keys`. */ pub feats: u32, /** Where one points, in the game. */ pub aim: Option<[f64; 3]> }

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Moving { #[default] Stands, Runs, Rises, Drops, Climbs }

#[derive(Component, Clone, Debug)]
pub struct Player {
    pub speed: Vector,
    pub moving: Moving,
    pub grounded: bool,
    /// Which way it faces, in radians to the left of +x.
    pub facing: f64,
    /// Seconds since it stood on something, and since the jump key went down.
    off: f64,
    asked: f64,
    held: bool,
    /// Where it last stood on firm ground, and for how long it has.
    pub firm: Place,
    pub(crate) stood: f64,
    /// Where it goes back to: the level's start, or the last place kept.
    pub start: Place,
    /// Seconds in which nothing hurts, after something did.
    pub safe: f64,
    /// Thrown up by a script, and still rising: as high as it said, whatever the keys do.
    thrown: bool,
    /// Jumps left before it stands again.
    jumps: u32,
    climbing: bool,
    /// What else it is at (feats.rs).
    pub feats: crate::feats::Feats,
}

impl Player {
    /// Whether the time in which nothing hurts ended in this step.
    pub fn just_unsafe(&self) -> bool { self.safe <= 0.0 && self.safe > -DT }
}
/// How long nothing hurts after something did, and how it is thrown back: along the ground and up, in metres a second.
const SAFE: f64 = 1.4;
const BACK: f64 = 4.6;
const UP: f64 = 4.2;

pub fn enter(world: &mut World, pack: &Pack) {
    let facing = pack.game.facing.to_radians();
    let place = Place { at: Vector::from(pack.game.start), turn: Rotation::from_rotation_z(facing) };
    let player = Player { speed: Vector::ZERO, moving: Moving::Stands, grounded: false, facing, off: 1.0, asked: 1.0, held: false, firm: place, stood: 0.0, start: place, safe: -1.0, thrown: false, jumps: 0, climbing: false, feats: Default::default() };
    make(world, pack, None, place, player);
}
/// The one you play is there: in the car one got into, or as what the game says one plays.
pub(crate) fn make(world: &mut World, pack: &Pack, car: Option<(usize, f64)>, place: Place, player: Player) {
    if let Some((kind, size)) = car.or_else(|| Some((pack.kind(&pack.game.play).filter(|k| pack.kinds[*k].drive.is_some())?, 1.0))) {
        let e = drive::enter(world, pack, kind, size, place);
        world.entity_mut(e).insert(player);
        return;
    }
    let figure = Figure::of(pack);
    let mut physics = world.resource_mut::<Physics>();
    let handle = physics.0.insert_body(RigidBodyBuilder::kinematic_position_based().pose(Pose::from_parts(place.at, Rotation::IDENTITY)));
    physics.0.insert_collider(ColliderBuilder::new(SharedShape::new(figure.shape(0.0))).friction(0.0).user_data(u128::MAX), Some(handle));
    world.spawn((place, Was(place), Solid(handle), player));
}

/// How high so many jumps are after a time: each begins where the one before is highest.
pub fn arc(moves: crate::files::Moves, jumps: u32, t: f64) -> f64 {
    let rise = (2.0 * RISING * moves.jump).sqrt() / RISING;
    let n = ((t / rise).floor()).min(f64::from(jumps));
    if n < f64::from(jumps) { let t = t - n * rise; n * moves.jump + RISING * (rise * t - t * t / 2.0) } else { f64::from(jumps) * moves.jump - DROPPING * (t - f64::from(jumps) * rise).powi(2) / 2.0 }
}

fn controller(snap: bool) -> KinematicCharacterController {
    KinematicCharacterController {
        up: Vector::Z,
        offset: CharacterLength::Absolute(0.02),
        autostep: Some(CharacterAutostep { max_height: CharacterLength::Absolute(0.3), min_width: CharacterLength::Absolute(0.12), include_dynamic_bodies: false }),
        max_slope_climb_angle: 50f64.to_radians(),
        min_slope_slide_angle: 55f64.to_radians(),
        snap_to_ground: snap.then_some(CharacterLength::Absolute(0.25)),
        ..Default::default()
    }
}

/// The part of the way from one angle to another, the short way round.
pub fn turn_to(from: f64, to: f64, part: f64) -> f64 {
    use std::f64::consts::{PI, TAU};
    from + ((to - from + PI).rem_euclid(TAU) - PI) * part
}

pub fn go(keys: Res<Keys>, state: Res<State>, clock: Res<Clock>, playing: Res<Playing>, figure: Res<Figure>, mut happened: ResMut<Happened>, mut physics: ResMut<Physics>, mut who: Query<(&mut Player, &mut Place, &Solid), Without<Car>>, travelling: Query<&Travelling>) {
    let moves = playing.0.game.moves;
    for (mut p, mut place, solid) in &mut who {
        let keys = if *state == State::Going { *keys } else { Keys::default() };
        let on_sheet = playing.0.game.flat.is_some();
        let go = Vector::new(keys.go[0], if on_sheet { 0.0 } else { keys.go[1] }, 0.0);
        let go = if go.length_squared() > 1.0 { go.normalize() } else { go };
        // On the sheet, up is a jump where there is nothing to climb.
        let over = on_sheet && flat::climbs(&playing.0, place.at + Vector::Z * (figure.tall * 0.5));
        let ups = on_sheet && keys.drive[1] > 0.5;
        let pressed = (keys.jump || ups && !over) && !p.held;
        let keys = Keys { jump: keys.jump || ups && !over && !p.climbing, ..keys };
        p.asked = if pressed { 0.0 } else { p.asked + DT };
        p.held = keys.jump || ups;
        if p.safe > -1.0 { p.safe -= DT }

        let flat = Vector::new(p.speed.x, p.speed.y, 0.0);
        let dashes = p.feats.dash.0 > 0.0;
        let more = go * moves.speed - flat;
        let most = if p.grounded { QUICK } else { QUICK_IN_AIR } * DT;
        let flat = flat + if more.length() > most { more.normalize() * most } else { more };
        let mut flat = if dashes { p.feats.dash.1 } else if flat.length() > moves.speed * 1.6 && !p.thrown && p.safe <= 0.0 { flat.normalize() * moves.speed } else { flat };
        // On the ground the controller's own hold on it is enough: pushing down as well makes it catch on what it walks over.
        let mut up = if p.grounded { 0.0 } else { p.speed.z - DT * if p.speed.z <= 0.0 { DROPPING } else if keys.jump || p.thrown { RISING } else { CUT } }.max(-FASTEST_DROP);
        if dashes { up = 0.0 }
        p.thrown &= up > 0.0;
        if p.grounded { p.jumps = moves.jumps }
        // Up, or down through what one stands on, takes hold of what can be climbed.
        let ladder = on_sheet && (over || (keys.drive[1] < 0.0 || p.climbing) && flat::climbs(&playing.0, place.at - Vector::Z * 0.05));
        p.climbing = ladder && up <= 1.0 && (p.climbing && !(p.grounded && keys.drive[1] <= 0.0) || keys.drive[1].abs() > 0.5 && !(p.grounded && keys.drive[1] < 0.0 && !flat::climbs(&playing.0, place.at - Vector::Z * 0.05)));
        if p.climbing { up = keys.drive[1].clamp(-1.0, 1.0) * moves.speed * 0.7; p.off = 0.0; p.jumps = moves.jumps }
        // Once more from the air, when it has one left; the first is for the ground.
        let again = p.off >= LATE && p.jumps.min(moves.jumps - 1) > 0 && p.asked == 0.0;
        if p.asked < EARLY && (p.off < LATE || again) && moves.jump > 0.0 {
            p.jumps = if again { p.jumps.min(moves.jumps - 1) - 1 } else { moves.jumps - 1 };
            (p.climbing, p.thrown) = (false, false);
            up = (2.0 * RISING * moves.jump).sqrt();
            (p.asked, p.off) = (1.0, 1.0);
            happened.0.push(What::Jumped);
        }

        let world = &mut physics.0;
        let (feet, down) = (place.at.z, on_sheet && keys.drive[1] < -0.5);
        let solid_now = move |_: ColliderHandle, c: &Collider| !flat::lets(c.user_data, c.compute_aabb().maxs.z, feet, down);
        let filter = QueryFilter::default().exclude_rigid_body(solid.0).exclude_sensors().groups(crate::held::stands()).predicate(&solid_now);
        // What it stands on may travel, and takes it along.
        let mut carried = Vector::ZERO;
        let mut firm = false;
        if p.grounded && let Some((under, _)) = world.query_pipeline_with_filter(filter).cast_ray(&Ray::new(place.at + Vector::Z * 0.2, -Vector::Z), 0.6, true) {
            let under = &world.colliders[under];
            firm = under.parent().is_some_and(|b| world.bodies[b].is_fixed());
            if let Some(t) = Entity::try_from_bits(under.user_data as u64).and_then(|e| travelling.get(e).ok()) { carried = t.at(clock.tick) - t.at(clock.tick.saturating_sub(1)) }
            // So does what hangs or turns, which feels one's weight as well.
            else if let Some(b) = under.parent().filter(|b| world.impulse_joints.attached_joints(*b).next().is_some()) {
                let b = &mut world.bodies[b];
                carried = b.velocity_at_point(place.at) * DT;
                b.apply_impulse_at_point(-Vector::Z * KG * GRAVITY * DT, place.at, true);
            }
        }

        let shape = figure.shape(0.0);
        // And what swings into one pushes one along, or throws one.
        if let Some(push) = crate::held::pushes(world, solid.0, &figure.shape(0.03), place.at) {
            let (along, throws) = (Vector::new(push.along.x, push.along.y, 0.0), push.throws);
            if throws && !p.thrown { flat = along * 1.15; up = UP * 0.7; (p.thrown, p.grounded, p.off) = (true, false, 1.0) } else { carried += along * DT }
        }
        // A hair off the ground, which it is put back on: from right on it, the controller now and then takes the ground it
        // slides along for a wall.
        let from = place.at + carried + if p.grounded { Vector::Z * 0.002 } else { Vector::ZERO };
        let wanted = (flat + Vector::Z * up) * DT;
        let control = controller(p.grounded && up <= 0.0);
        let mut hits = Vec::new();
        let moved = control.move_shape(DT, &world.query_pipeline_with_filter(filter), &shape, &Pose::from_translation(from), wanted, |hit| hits.push(hit));
        control.solve_character_collision_impulses(DT, &mut world.broad_phase.as_query_pipeline_mut(world.narrow_phase.query_dispatcher(), &mut world.bodies, &mut world.colliders, filter), &shape, KG, &hits);

        let landed = moved.grounded && !p.grounded && up <= 0.0;
        if landed { happened.0.push(What::Landed(-p.speed.z)) }
        p.grounded = moved.grounded && up <= 0.0;
        let went = moved.translation / DT;
        // A wall or a ceiling takes the speed away; a step up does not add any.
        let kept = Vector::new(went.x, went.y, 0.0);
        let kept = if kept.length() > flat.length() { flat } else { kept };
        p.speed = kept + Vector::Z * if p.grounded || (up > 0.0 && went.z < up * 0.5) || p.climbing { 0.0 } else { up };
        p.off = if p.grounded { 0.0 } else { p.off + DT };
        place.at = from + moved.translation;
        if on_sheet { place.at.y = 0.0 }
        if p.feats.faces.0 > 0.0 { p.facing = turn_to(p.facing, p.feats.faces.1, 1.0 - libm::exp(-30.0 * DT)) }
        else if go.length_squared() > 0.01 { p.facing = turn_to(p.facing, libm::atan2(go.y, go.x), if on_sheet { 1.0 } else { 1.0 - libm::exp(-16.0 * DT) }) }
        place.turn = Rotation::from_rotation_z(p.facing);
        p.moving = if p.climbing { Moving::Climbs } else if !p.grounded { if p.speed.z > 0.0 { Moving::Rises } else { Moving::Drops } } else if kept.length() > 0.3 { Moving::Runs } else { Moving::Stands };
        // Firm once it has stood there a moment, so going back never puts it on the edge it slipped from.
        p.stood = if p.grounded && firm { p.stood + DT } else { 0.0 };
        if p.stood > 0.35 { p.stood = 0.0; p.firm = *place }
        if let Some(body) = world.bodies.get_mut(solid.0) { body.set_next_kinematic_position(Pose::from_parts(place.at, Rotation::IDENTITY)) }
    }
}

/// The one that plays now takes over from the one before a change: where it was, how fast, and its last firm ground.
pub fn take_over(world: &mut World, was: &Player, at: Place) {
    put(world, |_| at);
    if let Some(mut p) = world.query::<&mut Player>().iter_mut(world).next() { *p = was.clone(); }
}

/// From here on it goes back to where it last stood firmly.
pub fn keep(world: &mut World) { for mut p in world.query::<&mut Player>().iter_mut(world) { p.start = p.firm } }

/// Something hurt it, and throws it back from there. Not when something just did.
pub fn hurt(world: &mut World, from: Option<Vector>) -> bool {
    let mut did = false;
    for (mut p, at) in world.query::<(&mut Player, &Place)>().iter_mut(world) {
        if p.safe > 0.0 { continue }
        (p.safe, did) = (SAFE, true);
        let away = from.map(|f| Vector::new(at.at.x - f.x, at.at.y - f.y, 0.0)).filter(|v| v.length() > 1e-3).map_or(Vector::ZERO, Vector::normalize);
        p.speed = away * BACK + Vector::Z * UP;
        p.grounded = false;
    }
    did
}
/// Up again from what it came down on.
pub fn bounce(world: &mut World) {
    let jump = world.resource::<Playing>().0.game.moves.jump.clamp(0.5, 3.0);
    for mut p in world.query::<&mut Player>().iter_mut(world) { p.speed.z = (2.0 * RISING * jump * 0.7).sqrt(); p.grounded = false; p.off = 1.0 }
}

/// Up into the air, so many metres.
pub fn launch(world: &mut World, high: f64) {
    for mut p in world.query::<&mut Player>().iter_mut(world) { p.speed.z = (2.0 * RISING * high).sqrt(); p.grounded = false; p.off = 1.0; p.thrown = true }
}

/// Puts it somewhere else, standing still.
pub fn put(world: &mut World, to: impl Fn(&Player) -> Place) {
    let mut who = world.query::<(&mut Player, &mut Place, &mut Was, &Solid, Option<&mut Car>)>();
    let (mut bodies, mut cars) = (Vec::new(), Vec::new());
    for (mut p, mut place, mut was, solid, car) in who.iter_mut(world) {
        let to = to(&p);
        if let Some(mut car) = car {
            let to = Place { at: to.at + Vector::Z * 0.1, ..to };
            (*place, was.0, p.speed, car.steer, car.speed) = (to, to, Vector::ZERO, 0.0, 0.0);
            cars.push((solid.0, to));
            continue;
        }
        (*place, was.0) = (to, to);
        p.speed = Vector::ZERO;
        p.grounded = false;
        bodies.push((solid.0, to.at));
    }
    for (body, to) in cars { drive::set(&mut world.resource_mut::<Physics>(), body, to) }
    for (body, at) in bodies {
        if let Some(b) = world.resource_mut::<Physics>().0.bodies.get_mut(body) { b.set_position(Pose::from_parts(at, Rotation::IDENTITY), true) }
    }
}
