//! Keys, and gamepads, to what the game is asked: arrows or WASD and Space; a stick and the button under the thumb.
use crate::camera::Eye;
use crate::show::Do;
use bevy::prelude::*;
use play_world::{Keys, State};

pub fn plugin(app: &mut App) { app.add_systems(Update, (keys.run_if(|a: Res<crate::Asked>| a.film.is_none() && a.measure.is_none()), again).in_set(Do::Keys)); }

fn keys(held: Res<ButtonInput<KeyCode>>, pads: Query<&Gamepad>, eye: Res<Eye>, mut keys: ResMut<Keys>) {
    let one = |a: KeyCode, b: KeyCode| f32::from(u8::from(held.any_pressed([a, b])));
    let mut go = Vec2::new(one(KeyCode::KeyD, KeyCode::ArrowRight) - one(KeyCode::KeyA, KeyCode::ArrowLeft), one(KeyCode::KeyW, KeyCode::ArrowUp) - one(KeyCode::KeyS, KeyCode::ArrowDown)).normalize_or_zero();
    let mut jump = held.pressed(KeyCode::Space);
    for pad in &pads {
        let stick = pad.left_stick();
        if stick.length() > 0.15 { go = stick.clamp_length_max(1.0) }
        jump |= pad.pressed(GamepadButton::South);
    }
    // Up is away from the camera.
    let (s, c) = eye.way.sin_cos();
    *keys = Keys { go: [f64::from(go.y * c + go.x * s), f64::from(go.y * s - go.x * c)], jump };
}

/// Enter, once it is won, and R at any time, start it again.
fn again(world: &mut World) {
    let held = world.resource::<ButtonInput<KeyCode>>();
    let won = *world.resource::<State>() == State::Won;
    let mut asked = held.just_pressed(KeyCode::KeyR) || (won && held.just_pressed(KeyCode::Enter));
    asked |= won && world.query::<&Gamepad>().iter(world).any(|p| p.just_pressed(GamepadButton::Start));
    if asked { play_world::start_again(world) }
}
