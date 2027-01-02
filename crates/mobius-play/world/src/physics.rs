//! Falling, touching and travelling, by Rapier in exact large numbers: the same keys give the same game on every computer.
use crate::minds::Ways;
use crate::things::{Clock, Place, Thing, Was};
use crate::{DT, RATE};
use bevy_ecs::prelude::*;
use rapier3d_f64::prelude::{PhysicsWorld, RigidBodyHandle};
pub use rapier3d_f64::prelude::{Pose, Rotation, Vector};
/// For looking through the world with a ray, as the camera does.
pub use rapier3d_f64::prelude as rapier;

pub const GRAVITY: f64 = 9.81;

#[derive(Resource)]
pub struct Physics(pub PhysicsWorld);
impl Default for Physics {
    fn default() -> Self {
        let mut world = PhysicsWorld::new();
        world.gravity = Vector::Z * -GRAVITY;
        world.integration_parameters.dt = DT;
        Physics(world)
    }
}

/// The body of a thing that is solid.
#[derive(Component, Clone, Copy)]
pub struct Solid(pub RigidBodyHandle);
/// It falls, so its place is read from its body after every step.
#[derive(Component)]
pub struct Falls;
/// It goes from `from` by `by` and back, a round in `seconds`.
#[derive(Component, Clone, Copy)]
pub struct Travelling { pub from: Vector, pub by: Vector, pub seconds: f64 }
impl Travelling {
    /// Where it is at one step: slow at both ends.
    pub fn at(&self, tick: u64) -> Vector {
        let part = (tick as f64 / RATE / self.seconds).fract();
        self.from + self.by * (0.5 - 0.5 * libm::cos(part * std::f64::consts::TAU))
    }
}

pub fn remember(mut moving: Query<(&Place, &mut Was)>) {
    for (place, mut was) in &mut moving { was.0 = *place }
}

pub fn travel(clock: Res<Clock>, mut physics: ResMut<Physics>, mut things: Query<(&mut Place, &Travelling, Option<&Solid>), With<Thing>>) {
    for (mut place, travelling, solid) in &mut things {
        place.at = travelling.at(clock.tick);
        if let Some(body) = solid.and_then(|s| physics.0.bodies.get_mut(s.0)) {
            body.set_next_kinematic_position(Pose::from_parts(place.at, place.turn));
            // The step works its speed out again. Until then it has none, or the character controller, which would carry
            // the player by it unevenly, adds to what player.rs carries.
            body.set_linvel(Vector::ZERO, false);
        }
    }
}

pub fn fall(mut physics: ResMut<Physics>, mut ways: ResMut<Ways>, mut things: Query<(&mut Place, &Solid), With<Falls>>) {
    physics.0.step();
    ways.stale = false;
    let bodies = &physics.0.bodies;
    // On every core once there are enough of them for that to be quicker.
    things.par_iter_mut().batching_strategy(bevy_ecs::batching::BatchingStrategy::new().min_batch_size(512)).for_each(|(mut place, solid)| {
        if let Some(body) = bodies.get(solid.0).filter(|b| !b.is_sleeping()) {
            let p = body.position();
            (place.at, place.turn) = (p.translation, p.rotation);
        }
    });
}
