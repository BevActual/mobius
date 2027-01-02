//! What holds a thing: a hinge it turns on, a rope it hangs on, or something it is fixed to. A held thing always moves
//! freely, whatever its kind says, and is kept by a joint of Rapier's.
use crate::files::{HeldBy, Holds, Pack, Stands, turned};
use crate::physics::{GRAVITY, Physics, Pose, Rotation, Solid, Vector, rapier::*};
use crate::things::{Clock, Known, Place, Thing, Was};
use crate::DT;
use bevy_ecs::prelude::*;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

/// Everything that never moves is of every group but this one, and what turns on a hinge meets only this one: a door does
/// not catch on its own frame or on the floor.
const LOOSE: Group = Group::GROUP_32;
pub(crate) fn still() -> InteractionGroups { InteractionGroups::new(Group::ALL & !LOOSE, Group::ALL, InteractionTestMode::And) }
pub(crate) fn hinged() -> InteractionGroups { InteractionGroups::new(Group::ALL, LOOSE, InteractionTestMode::And) }

/// Who lies there limp stops nobody.
const LIMP: Group = Group::GROUP_31;
pub(crate) fn limp() -> InteractionGroups { InteractionGroups::new(LIMP, Group::ALL, InteractionTestMode::And) }
/// To look for what does stop somebody.
pub(crate) fn stands() -> InteractionGroups { InteractionGroups::new(Group::ALL, Group::ALL & !LIMP, InteractionTestMode::And) }

/// It is held. `joint` is there while the thing that holds it is.
#[derive(Component, Clone)]
pub struct Hung {
    pub by: HeldBy,
    /// Where it was put, and where what holds it was put: the joint is made from these, however far either has moved since.
    rest: Pose,
    other: Option<(Arc<str>, Pose)>,
    size: f64,
    joint: Option<(ImpulseJointHandle, Option<Entity>)>,
    /// What held it is gone.
    loose: bool,
}
impl Hung {
    pub fn new(pack: &Pack, stands: &Stands) -> Option<Hung> {
        let by = stands.held.clone()?;
        let pose = |s: &Stands| Pose::from_parts(Vector::from(s.at), turned(s.turn));
        let other = by.to.as_deref().and_then(|to| pack.stands().find(|s| s.id == to)).map(|s| (Arc::from(s.id.as_str()), pose(s)));
        Some(Hung { by, rest: pose(stands), other, size: stands.size, joint: None, loose: false })
    }
    /// Where on it it is held, from its own place.
    fn own(&self) -> Vector { Vector::from(self.by.at) * self.size }
    /// Where it hangs from, in the world, as it was put.
    fn top(&self) -> Vector { self.rest.translation + Vector::from(self.by.from) }
    /// How long its rope is.
    pub fn long(&self) -> f64 { self.by.long.unwrap_or_else(|| self.top().distance(self.rest * self.own())).max(0.05) }
    fn frame(&self, joint_on: Option<Entity>) -> Pose { match (&self.other, joint_on) { (Some((_, at)), Some(_)) => at.inverse(), _ => Pose::IDENTITY } }
    /// Round what it turns, as it was put.
    fn axis(&self) -> Vector { let a = Vector::from(self.by.axis); if a.length() > 1e-6 { a.normalize() } else { Vector::Z } }

    fn data(&self, on: Option<Entity>) -> GenericJoint {
        let base = self.frame(on);
        match self.by.by {
            Holds::Rope => RopeJointBuilder::new(self.long()).local_anchor1(base * self.top()).local_anchor2(self.own()).contacts_enabled(true).into(),
            Holds::Fixed => FixedJointBuilder::new().local_frame1(base * self.rest).local_frame2(Pose::IDENTITY).contacts_enabled(false).into(),
            Holds::Hinge => {
                let own = Pose::from_parts(self.own(), Rotation::from_rotation_arc(Vector::X, self.axis()));
                let mut joint = GenericJointBuilder::new(JointAxesMask::LOCKED_REVOLUTE_AXES).local_frame1(base * self.rest * own).local_frame2(own).contacts_enabled(false);
                if let Some([from, to]) = self.by.opens.filter(|_| self.by.spins.is_none()) { joint = joint.limits(JointAxis::AngX, [from.to_radians(), to.to_radians()]) }
                // Stiff ones take longer to push, and stop sooner.
                let hard = self.by.hard.clamp(0.0, 1.0);
                joint = if let Some(spins) = self.by.spins { joint.motor_velocity(JointAxis::AngX, spins * std::f64::consts::TAU / 60.0, 40.0) }
                    else if self.by.shuts { joint.motor_position(JointAxis::AngX, 0.0, 7.0, 3.2 + 12.0 * hard) }
                    else { joint.motor_velocity(JointAxis::AngX, 0.0, 0.25 + 12.0 * hard) };
                joint.build()
            }
        }
    }
}

/// What tips on a hinge only so far, and is walked over: a seesaw, a drawbridge that is down.
pub(crate) fn tips(world: &World) -> HashSet<RigidBodyHandle> {
    let Some(mut q) = world.try_query::<(&Hung, &Solid)>() else { return HashSet::new() };
    q.iter(world).filter(|(h, _)| h.by.by == Holds::Hinge && !h.loose && h.by.opens.is_some() && h.by.spins.is_none() && h.by.swings.is_none() && h.axis().z.abs() < 0.3).map(|(_, s)| s.0).collect()
}

/// The body everything hangs from that hangs from the world itself.
#[derive(Resource, Clone, Copy)]
pub struct Peg(RigidBodyHandle);
impl Peg { pub(crate) fn put(physics: &mut Physics) -> Peg { Peg(physics.0.insert_body(RigidBodyBuilder::fixed())) } }

/// Sees that everything held is held by what should hold it, and keeps going what goes by itself. What held it and is gone
/// from the game lets it fall; what is only too far away to be there is stood in for by the world.
pub fn hold(world: &mut World) {
    let hung: Vec<(Entity, RigidBodyHandle)> = { let mut q = world.query_filtered::<(Entity, &Solid), With<Hung>>(); q.iter(world).map(|(e, s)| (e, s.0)).collect() };
    if hung.is_empty() { return }
    let wanted: HashMap<Arc<str>, Entity> = {
        let names: HashSet<Arc<str>> = { let mut q = world.query::<&Hung>(); q.iter(world).filter_map(|h| h.other.as_ref().map(|o| o.0.clone())).collect() };
        let mut q = world.query_filtered::<(Entity, &Thing), With<Solid>>();
        q.iter(world).filter(|(_, t)| names.contains(&t.id)).map(|(e, t)| (t.id.clone(), e)).collect()
    };
    let (tick, peg) = (world.resource::<Clock>().tick, world.resource::<Peg>().0);
    for (e, body) in hung {
        let Some(mut h) = world.get::<Hung>(e).cloned() else { continue };
        let gone = h.other.as_ref().is_some_and(|(id, _)| world.resource::<Known>().changed.get(id).is_some_and(|c| c.gone));
        let on = h.other.as_ref().and_then(|(id, _)| wanted.get(id).copied());
        let to = on.and_then(|o| world.get::<Solid>(o)).map_or(peg, |s| s.0);
        let physics = &mut world.resource_mut::<Physics>().0;
        let now = h.joint.filter(|(j, _)| physics.impulse_joints.get(*j).is_some());
        if gone {
            if let Some((j, _)) = now { physics.remove_impulse_joint(j); }
            h.joint = None;
            if !std::mem::replace(&mut h.loose, true) { world.entity_mut(e).insert(h); }
            continue;
        }
        if now.is_none_or(|(_, was)| was != on) {
            if let Some((j, _)) = now { physics.remove_impulse_joint(j); }
            let fresh = h.joint.is_none() && !h.loose;
            h.loose = false;
            h.joint = Some((physics.insert_impulse_joint(to, body, h.data(on)), on));
            // What swings by itself is on its way at once, from the lowest point.
            if fresh && h.by.by == Holds::Rope && let Some(far) = h.by.swings && let Some(b) = physics.bodies.get_mut(body) && b.linvel().length() < 0.1 { let long = h.top().distance(b.center_of_mass()); b.set_linvel(h.ahead() * fast(long, far), true) }
            world.entity_mut(e).insert(h.clone());
        }
        let Some(far) = h.by.swings else { continue };
        let Some((joint, _)) = h.joint else { continue };
        let physics = &mut world.resource_mut::<Physics>().0;
        match h.by.by {
            // A pendulum that gets back what it loses, and nothing more.
            Holds::Rope => {
                let top = physics.bodies[to].position() * (h.frame(on) * h.top());
                let Some(b) = physics.bodies.get_mut(body) else { continue };
                let (long, v) = ((h.long() + (b.mass_properties().local_mprops.local_com - h.own()).length()).max(0.3), b.linvel());
                let low = (b.center_of_mass() - top).z + long;
                let (has, wants) = (v.length_squared() / 2.0 + GRAVITY * low.max(0.0), fast(long, far).powi(2) / 2.0);
                let flat = Vector::new(v.x, v.y, 0.0);
                let ahead = h.ahead();
                let along = if flat.length() > 0.15 { flat.normalize() } else if low < long * 0.02 { ahead } else { continue };
                let kg = b.mass();
                // Sideways it comes to rest, so that it goes on in its own line.
                let side = flat - ahead * flat.dot(ahead);
                b.apply_impulse((along * ((wants - has) / long).clamp(-3.0, 3.0) - side * 0.6) * kg * DT, true);
            }
            // To and fro by the clock: as long as a pendulum of its length takes.
            Holds::Hinge => {
                let Some(b) = physics.bodies.get(body) else { continue };
                let arm = (b.mass_properties().local_mprops.local_com - h.own()).length().max(0.1);
                let round = std::f64::consts::TAU * (arm / GRAVITY).sqrt();
                let at = far.to_radians() * libm::sin(tick as f64 * DT / round * std::f64::consts::TAU);
                if let Some(j) = physics.impulse_joints.get_mut(joint, true) { j.data.set_motor_position(JointAxis::AngX, at, 400.0, 40.0); }
            }
            Holds::Fixed => {}
        }
    }
}
/// The line it swings in: its own front.
impl Hung { fn ahead(&self) -> Vector { let a = self.rest.rotation * Vector::X; let a = Vector::new(a.x, a.y, 0.0); if a.length() > 1e-6 { a.normalize() } else { Vector::X } } }
/// How fast something on a rope is at its lowest when it swings so many degrees to each side.
fn fast(long: f64, far: f64) -> f64 { (2.0 * GRAVITY * long * (1.0 - libm::cos(far.clamp(0.0, 90.0).to_radians()))).sqrt() }

/// A rope as it is now.
#[derive(Clone, Copy, Debug)]
pub struct Rope { pub thick: f64, pub from: Vector, pub to: Vector, pub long: f64 }
/// Every rope that is there, `part` of the way from the step before to this one.
pub fn ropes(world: &mut World, part: f64) -> Vec<(Entity, Rope)> {
    let mut q = world.query::<(Entity, &Hung, &Place, Option<&Was>)>();
    let found: Vec<_> = q.iter(world).filter(|(_, h, ..)| h.by.by == Holds::Rope && !h.loose).map(|(e, h, p, w)| (e, h.clone(), between(p, w, part), h.joint.and_then(|j| j.1))).collect();
    found.into_iter().map(|(e, h, at, on)| {
        let base = on.and_then(|o| Some(between(world.get::<Place>(o)?, world.get::<Was>(o), part))).unwrap_or(Pose::IDENTITY);
        (e, Rope { thick: h.by.thick, from: base * (h.frame(on) * h.top()), to: at * h.own(), long: h.long() })
    }).collect()
}
fn between(now: &Place, was: Option<&Was>, part: f64) -> Pose {
    let was = was.map_or(*now, |w| w.0);
    Pose::from_parts(was.at.lerp(now.at, part), was.turn.slerp(now.turn, part))
}

/// What is wrong with how a thing is held, if anything.
pub fn wrong(pack: &Pack, t: &Stands) -> Option<String> {
    let h = t.held.as_ref()?;
    let fine = |v: &[f64; 3]| v.iter().all(|n| n.is_finite() && n.abs() < 1e4);
    let kind = pack.kind(&t.kind).map(|k| &pack.kinds[k])?;
    if kind.mind.is_some() || kind.drive.is_some() { return Some("is held, and what has a mind or is driven cannot be".into()) }
    if t.travels.is_some() { return Some("is held, so it cannot travel as well".into()) }
    if !t.ground.is_empty() { return Some("is held, and ground that is shaped cannot be".into()) }
    if let Some(to) = &h.to {
        if *to == t.id { return Some("is held by itself".into()) }
        if !pack.stands().any(|s| s.id == *to) { return Some(format!("is held by “{to}”, and there is no such thing")) }
    }
    if h.by == Holds::Fixed && h.to.is_none() { return Some("is fixed, and says no “to”: what it is fixed to".into()) }
    if !fine(&h.at) || !fine(&h.axis) || !fine(&h.from) || h.axis.iter().all(|n| n.abs() < 1e-6) { return Some("is held at a place or round a line that cannot be".into()) }
    if h.opens.is_some_and(|[a, b]| !(-180.0..=0.0).contains(&a) || !(0.0..=180.0).contains(&b)) { return Some("opens from -180 to 0 degrees one way and 0 to 180 the other".into()) }
    if h.long.is_some_and(|l| !(0.05..=500.0).contains(&l)) { return Some("hangs on a rope of 0.05 to 500 metres".into()) }
    if h.spins.is_some_and(|s| !s.is_finite() || s.abs() > 600.0) { return Some("spins up to 600 times a minute".into()) }
    if h.swings.is_some_and(|s| !(1.0..=90.0).contains(&s)) { return Some("swings 1 to 90 degrees to each side".into()) }
    if !(0.002..=2.0).contains(&h.thick) { return Some("hangs on a rope 0.002 to 2 metres thick".into()) }
    if !(0.0..=1.0).contains(&h.hard) { return Some("is “hard” to move from 0 to 1".into()) }
    None
}

/// What a held thing that moves does to somebody who stands in its way or on it, in metres a second.
pub(crate) struct Push { pub along: Vector, pub throws: bool }
pub(crate) fn pushes(physics: &PhysicsWorld, me: RigidBodyHandle, shape: &dyn Shape, at: Vector) -> Option<Push> {
    let filter = QueryFilter::only_dynamic().exclude_rigid_body(me).exclude_sensors();
    let pose = Pose::from_translation(at);
    let mut all = Vector::ZERO;
    for (_, c) in physics.query_pipeline_with_filter(filter).intersect_shape(pose, shape) {
        let Some(body) = c.parent().filter(|b| physics.impulse_joints.attached_joints(*b).next().is_some()) else { continue };
        let b = &physics.bodies[body];
        let Ok(Some(hit)) = rapier3d_f64::parry::query::contact(&pose, shape, c.position(), c.shape(), 0.05) else { continue };
        let away = hit.normal2;
        let v = b.velocity_at_point(hit.point2).dot(away);
        if v > 0.2 { all += away * v * (b.mass() / (b.mass() + 12.0)) }
    }
    let speed = all.length();
    (speed > 0.15).then_some(Push { along: all, throws: speed > 3.5 })
}
