//! Keys, and gamepads, to what the game is asked: arrows or WASD and Space; a stick and the button under the thumb.
use crate::camera::Eye;
use crate::show::Do;
use bevy::prelude::*;
use play_world::{Keys, State};

/// A gamepad someone holds: a button of it was pressed, or a stick pushed and let go. Some keyboards and other things say
/// they are gamepads, and one whose stick never rests would walk the player off by itself.
#[derive(Component)]
pub struct Real;

pub fn plugin(app: &mut App) { app.init_resource::<OverButton>().add_systems(Update, (real, keys.run_if(|a: Res<crate::Asked>| a.film.is_none() && a.measure.is_none()), again).in_set(Do::Keys)); }

fn real(mut commands: Commands, mut pushed: Local<Vec<Entity>>, pads: Query<(Entity, &Gamepad), Without<Real>>) {
    for (e, pad) in &pads {
        let far = pad.left_stick().length().max(pad.right_stick().length());
        if far > 0.5 && !pushed.contains(&e) { pushed.push(e) }
        if pad.get_just_pressed().next().is_some() || (far < 0.15 && pushed.contains(&e)) { commands.entity(e).insert(Real); }
    }
}

/// The keys of the keyboard that go by a name of `files::KEYS`.
fn codes(name: &str) -> &'static [KeyCode] {
    use KeyCode::*;
    const LETTERS: [KeyCode; 26] = [KeyA, KeyB, KeyC, KeyD, KeyE, KeyF, KeyG, KeyH, KeyI, KeyJ, KeyK, KeyL, KeyM, KeyN, KeyO, KeyP, KeyQ, KeyR, KeyS, KeyT, KeyU, KeyV, KeyW, KeyX, KeyY, KeyZ];
    const DIGITS: [KeyCode; 10] = [Digit0, Digit1, Digit2, Digit3, Digit4, Digit5, Digit6, Digit7, Digit8, Digit9];
    match (name, name.as_bytes()) {
        ("shift", _) => &[ShiftLeft, ShiftRight], ("ctrl", _) => &[ControlLeft, ControlRight], ("tab", _) => &[Tab], ("enter", _) => &[Enter],
        (_, [c @ b'a'..=b'z']) => std::slice::from_ref(&LETTERS[usize::from(c - b'a')]),
        (_, [c @ b'0'..=b'9']) => std::slice::from_ref(&DIGITS[usize::from(c - b'0')]),
        _ => &[],
    }
}
/// What a gamepad has for the first things one can do.
fn pad_button(n: usize) -> Option<GamepadButton> { [GamepadButton::RightTrigger2, GamepadButton::East, GamepadButton::West, GamepadButton::LeftTrigger2, GamepadButton::RightTrigger, GamepadButton::LeftTrigger].get(n).copied() }
/// The pointer is on a button of the game's own screen: which key that is for.
#[derive(Resource, Default)]
pub struct OverButton(pub bool, pub Option<usize>);

/// Where in the game the pointer is: as high as one's chest, or far ahead through one's eyes.
fn point(camera: (&Camera, &GlobalTransform), windows: &Query<&Window>, playing: &play_world::Playing, origin: crate::show::Origin, who: &Query<&play_world::Place, With<play_world::Player>>) -> Option<[f64; 3]> {
    let window = windows.iter().next()?;
    let at = who.iter().next()?.at - origin.0;
    let game = &playing.0.game;
    let middle = Vec2::new(window.width(), window.height()) / 2.0;
    let eyes = game.camera.view == play_world::files::View::Eyes;
    let ray = camera.0.viewport_to_world(camera.1, if eyes { middle } else { window.cursor_position()? }).ok()?;
    let (from, way) = (ray.origin, *ray.direction);
    let back = |v: Vec3| play_world::Vector::new(f64::from(v.x), -f64::from(v.z), f64::from(v.y)) + origin.0;
    if eyes { return Some(back(from + way * 60.0).into()) }
    // On a sheet it is on the sheet; else on a floor as high as one's chest, or as far as one sees toward the sky.
    let far = if game.flat.is_some() { -from.z / way.z } else { (at.z as f32 + 0.9 - from.y) / way.y };
    let far = if far.is_finite() && far > 0.0 { far.min(80.0) } else { 80.0 };
    Some(back(from + way * far).into())
}

type Mice<'w, 's> = (Res<'w, ButtonInput<MouseButton>>, Res<'w, bevy::input::mouse::AccumulatedMouseMotion>, Res<'w, OverButton>, Query<'w, 's, &'static Window>, Query<'w, 's, (&'static Camera, &'static GlobalTransform), With<crate::camera::Sees>>);
#[allow(clippy::too_many_arguments)]
pub fn keys(playing: Res<play_world::Playing>, held: Res<ButtonInput<KeyCode>>, pads: Query<&Gamepad, With<Real>>, eye: Res<Eye>, (mouse, moved, over, windows, points): Mice, origin: Res<crate::show::Origin>, who: Query<&play_world::Place, With<play_world::Player>>, mut aim: Local<Option<[f64; 3]>>, mut keys: ResMut<Keys>) {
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
    let names = playing.0.keys();
    let mut feats = 0;
    if !names.is_empty() {
        for (n, name) in names.iter().enumerate() {
            let button = pad_button(n);
            let down = match *name { "left click" => mouse.pressed(MouseButton::Left) && !over.0, "right click" => mouse.pressed(MouseButton::Right), name => codes(name).iter().any(|c| held.pressed(*c)) };
            if down || over.1 == Some(n) || pads.iter().any(|p| button.is_some_and(|b| p.pressed(b))) { feats |= 1 << n }
        }
        // The pointer is where one throws, until a stick is pushed.
        if pads.iter().any(|p| p.left_stick().length() > 0.3) { *aim = None } else if moved.delta != Vec2::ZERO || aim.is_some() || mouse.get_pressed().next().is_some() { *aim = points.iter().next().and_then(|p| point(p, &windows, &playing, *origin, &who)) }
    }
    // On a flat sheet up is up.
    if playing.0.game.flat.is_some() { *keys = Keys { go: [f64::from(go.x), 0.0], jump, drive: [f64::from(go.x), f64::from(go.y)], itself: false, enter, feats, aim: *aim }; return }
    // Up is away from the camera.
    let (s, c) = eye.way.sin_cos();
    *keys = Keys { go: [f64::from(go.y * c + go.x * s), f64::from(go.y * s - go.x * c)], jump, drive: [f64::from(go.x), f64::from(go.y)], itself: false, enter, feats, aim: *aim };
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
