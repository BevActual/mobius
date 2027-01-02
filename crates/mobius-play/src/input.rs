//! Keys, and gamepads, to what the game is asked: arrows or WASD and Space; a stick and the button under the thumb.
use crate::camera::Eye;
use crate::show::Do;
use bevy::prelude::*;
use play_world::{Keys, State};

/// A gamepad someone holds: a button of it was pressed, or a stick pushed and let go. Some keyboards and other things say
/// they are gamepads, and one whose stick never rests would walk the player off by itself.
#[derive(Component)]
pub struct Real;

pub fn plugin(app: &mut App) { app.add_systems(Update, (real, keys.run_if(|a: Res<crate::Asked>| a.film.is_none() && a.measure.is_none()), again).in_set(Do::Keys)); }

fn real(mut commands: Commands, mut pushed: Local<Vec<Entity>>, pads: Query<(Entity, &Gamepad), Without<Real>>) {
    for (e, pad) in &pads {
        let far = pad.left_stick().length().max(pad.right_stick().length());
        if far > 0.5 && !pushed.contains(&e) { pushed.push(e) }
        if pad.get_just_pressed().next().is_some() || (far < 0.15 && pushed.contains(&e)) { commands.entity(e).insert(Real); }
    }
}

fn keys(playing: Res<play_world::Playing>, held: Res<ButtonInput<KeyCode>>, pads: Query<&Gamepad, With<Real>>, eye: Res<Eye>, mut keys: ResMut<Keys>) {
    let one = |a: KeyCode, b: KeyCode| f32::from(u8::from(held.any_pressed([a, b])));
    let mut go = Vec2::new(one(KeyCode::KeyD, KeyCode::ArrowRight) - one(KeyCode::KeyA, KeyCode::ArrowLeft), one(KeyCode::KeyW, KeyCode::ArrowUp) - one(KeyCode::KeyS, KeyCode::ArrowDown)).normalize_or_zero();
    let mut enter = held.pressed(KeyCode::KeyF);
    let mut jump = held.pressed(KeyCode::Space);
    for pad in &pads {
        let stick = pad.left_stick();
        if stick.length() > 0.15 { go = stick.clamp_length_max(1.0) }
        enter |= pad.pressed(GamepadButton::North);
        jump |= pad.pressed(GamepadButton::South);
    }
    // On a flat sheet up is up.
    if playing.0.game.flat.is_some() { *keys = Keys { go: [f64::from(go.x), 0.0], jump, drive: [f64::from(go.x), f64::from(go.y)], itself: false, enter }; return }
    // Up is away from the camera.
    let (s, c) = eye.way.sin_cos();
    *keys = Keys { go: [f64::from(go.y * c + go.x * s), f64::from(go.y * s - go.x * c)], jump, drive: [f64::from(go.x), f64::from(go.y)], itself: false, enter };
}

/// Enter, once it is won, and R at any time, start it again.
fn again(world: &mut World) {
    if crate::back::stands(world) { return }
    let held = world.resource::<ButtonInput<KeyCode>>();
    let won = *world.resource::<State>() == State::Won;
    let mut asked = held.just_pressed(KeyCode::KeyR) || (won && held.just_pressed(KeyCode::Enter));
    asked |= won && world.query_filtered::<&Gamepad, With<Real>>().iter(world).any(|p| p.just_pressed(GamepadButton::Start));
    if asked { play_world::start_again(world) }
}
