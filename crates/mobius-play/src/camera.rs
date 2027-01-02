//! The camera: behind the one you play, turning with the mouse, the right stick or Q and E, swinging in behind by itself
//! while you run, and never inside a wall. When the game is won it draws back to look.
use crate::build::Building;
use crate::live::Renewed;
use crate::show::{Between, Do, News, Origin, between};
use crate::sky::{BRIGHT, SkyPicture, raise, seen};
use crate::{Asked, colour, gl};
use bevy::anti_alias::smaa::Smaa;
use bevy::camera::Hdr;
use bevy::core_pipeline::tonemapping::Tonemapping;
use bevy::input::mouse::AccumulatedMouseMotion;
use bevy::light::{GeneratedEnvironmentMapLight, Skybox};
use bevy::pbr::{ContactShadows, DistanceFog, FogFalloff, ScreenSpaceAmbientOcclusion};
use bevy::post_process::bloom::Bloom;
use bevy::prelude::*;
use play_world::rules::What;
use play_world::{Physics, Place, Player, Playing, State, Thing, Vector, Was};
use rapier::{QueryFilter, Ray};
use play_world::physics::rapier;

/// Where it looks at on a person: near the head.
const HEAD: f64 = 1.25;

#[derive(Resource)]
pub struct Eye { /// Which way it looks along the ground, in radians to the left of +x, and how far down.
    pub way: f32, pub down: f32, back: f32, at: Option<Vector>, by_hand: f32, won: f32,
    /// What the win lit, to look at then, and since when.
    shown: Option<(Vector, f32)>,
    /// How long it still shakes.
    shakes: f32 }

pub fn plugin(app: &mut App) {
    app.add_systems(crate::show::Renew, open.after(raise)).add_systems(Update, (turn.in_set(Do::Keys), follow.in_set(Do::Show)).run_if(|b: Res<Building>| !b.on));
}

impl Eye {
    /// Behind the one you play, as when a level begins.
    pub fn behind(&mut self, facing: f64) { (self.way, self.at, self.by_hand, self.won, self.shown, self.shakes) = (facing as f32, None, 9.0, 0.0, None, 0.0) }
}

fn open(mut commands: Commands, playing: Res<Playing>, renewed: Res<Renewed>, old: Query<Entity, With<Camera3d>>, eye: Option<Res<Eye>>, sky: Res<SkyPicture>, asked: Res<Asked>, mut images: ResMut<Assets<Image>>) {
    let game = &playing.0.game;
    if !renewed.other(&playing.0, |p| (p.game.sky.clone(), p.game.camera, p.game.reach)) { return }
    for e in &old { commands.entity(e).despawn() }
    // Seen from where it was, unless how it is seen is what changed.
    if eye.is_none() || renewed.other(&playing.0, |p| p.game.camera) { commands.insert_resource(Eye { way: (game.facing as f32).to_radians(), down: (game.camera.down as f32).to_radians(), back: game.camera.back as f32, at: None, by_hand: 9.0, won: 0.0, shown: None, shakes: 0.0 }); }
    let far = seen(&game.sky, Vec3::new(0.6, 0.0, 0.8));
    let mut camera = commands.spawn((
        Camera3d::default(), bevy::camera::ShadowLodOrigin, IsDefaultUiCamera, Hdr, Msaa::Off, Smaa::default(), Tonemapping::TonyMcMapface,
        Projection::Perspective(PerspectiveProjection { fov: (game.camera.wide as f32).to_radians(), near: 0.1, far: (game.reach as f32 * 2.0).max(500.0), ..default() }),
        Skybox { image: Some(sky.0.clone()), brightness: BRIGHT * 1.7, ..default() },
        GeneratedEnvironmentMapLight { environment_map: sky.0.clone(), intensity: BRIGHT * game.sky.strength as f32, ..default() },
        DistanceFog { color: Color::linear_rgb(far.x, far.y, far.z), directional_light_color: colour(&game.sky.sun.colour).with_alpha(0.35), directional_light_exponent: 10.0, falloff: FogFalloff::from_visibility_squared(game.sky.clear as f32 * 1.6) },
    ));
    if !asked.plain { camera.insert((Bloom { intensity: 0.12, ..Bloom::NATURAL }, ScreenSpaceAmbientOcclusion::default(), ContactShadows::default())); }
    if asked.film.is_some() {
        let mut image = Image::new_target_texture(asked.size.0, asked.size.1, bevy::render::render_resource::TextureFormat::Rgba8UnormSrgb, None);
        image.asset_usage = bevy::asset::RenderAssetUsages::RENDER_WORLD;
        let image = images.add(image);
        camera.insert(bevy::camera::RenderTarget::Image(image.clone().into()));
        commands.insert_resource(crate::measure::Screen(image));
    }
}

fn turn(mut eye: ResMut<Eye>, time: Res<Time>, mouse: Res<ButtonInput<MouseButton>>, moved: Res<AccumulatedMouseMotion>, keys: Res<ButtonInput<KeyCode>>, pads: Query<&Gamepad, With<crate::input::Real>>) {
    let mut by = Vec2::ZERO;
    if mouse.any_pressed([MouseButton::Left, MouseButton::Right]) { by += moved.delta * 0.005 }
    for pad in &pads { let s = pad.right_stick(); if s.length() > 0.15 { by += Vec2::new(s.x, -s.y) * time.delta_secs() * 2.8 } }
    by.x += (f32::from(u8::from(keys.pressed(KeyCode::KeyE))) - f32::from(u8::from(keys.pressed(KeyCode::KeyQ)))) * time.delta_secs() * 2.2;
    eye.way -= by.x;
    eye.down = (eye.down + by.y).clamp(-0.35, 1.35);
    eye.by_hand = if by == Vec2::ZERO { eye.by_hand + time.delta_secs() } else { 0.0 };
}

fn follow(mut eye: ResMut<Eye>, time: Res<Time>, part: Res<Between>, origin: Res<Origin>, state: Res<State>, physics: Res<Physics>, playing: Res<Playing>, news: Res<News>, things: Query<(&Thing, &Place)>, who: Query<(&Place, &Was, &Player)>, mut camera: Query<&mut Transform, With<Camera3d>>) {
    let (Some((place, was, p)), Ok(mut camera)) = (who.iter().next(), camera.single_mut()) else { return };
    let dt = time.delta_secs();
    let now = between(&was.0, place, part.part).at + Vector::Z * HEAD;
    // Along the ground it keeps up; up and down it follows softly, so a jump is seen and not ridden.
    let mut at = eye.at.filter(|a| a.distance(now) < 6.0).unwrap_or(now);
    (at.x, at.y) = (now.x, now.y);
    at.z += (now.z - at.z) * f64::from(1.0 - (-dt * 7.0).exp());
    eye.at = Some(at);
    let ease = |rate: f32| 1.0 - (-dt * rate).exp();
    let speed = Vec2::new(p.speed.x as f32, p.speed.y as f32);
    if eye.by_hand > 1.2 && speed.length() > 1.0 && *state == State::Going {
        // More the more it runs across the view; none when it runs straight at it.
        let across = (speed.y.atan2(speed.x) - eye.way).sin();
        eye.way += across * ease(0.9);
        eye.down += ((playing.0.game.camera.down as f32).to_radians() - eye.down) * ease(0.6);
    }
    eye.won += (f32::from(u8::from(*state == State::Won)) - eye.won) * ease(0.7);
    if news.0.iter().any(|w| matches!(w, What::Won)) {
        let lit = news.0.iter().rev().find_map(|w| match w { What::Lit(id) => things.iter().find(|(t, _)| t.id == *id), _ => None });
        eye.shown = lit.map(|(_, p)| (p.at, 0.0));
    } else if *state == State::Going { eye.shown = None }
    if let Some((at, since)) = &mut eye.shown {
        *since += dt;
        // Round to it, then slowly from side to side.
        let want = ((at.y - now.y) as f32).atan2((at.x - now.x) as f32) + 0.1 + 0.22 * (*since * 0.16).sin();
        if eye.by_hand > 1.2 { let off = want - eye.way; eye.way += off.sin().atan2(off.cos()) * ease(1.3) }
    }
    let down = eye.down + eye.won * 0.06;
    let wanted = playing.0.game.camera.back as f32 * (1.0 + eye.won * 1.5);
    let look = Vector::new(f64::from(eye.way.cos() * down.cos()), f64::from(eye.way.sin() * down.cos()), f64::from(-down.sin()));
    let hit = physics.0.cast_ray(&Ray::new(at, -look), f64::from(wanted) + 0.3, true, QueryFilter::only_fixed().exclude_sensors()).map_or(f32::INFINITY, |(_, far)| far as f32);
    let free = (hit - 0.3).clamp(0.8, wanted);
    // In at once, so that nothing gets between; out again slowly.
    eye.back = if free < eye.back { free } else { eye.back + (free - eye.back) * ease(3.0) };
    let from = at - look * f64::from(eye.back) - origin.0;
    // Shaken, and still again in half a second.
    if news.0.iter().any(|w| matches!(w, What::Shook)) { eye.shakes = 0.5 }
    eye.shakes = (eye.shakes - dt).max(0.0);
    let (hard, t) = (f64::from(eye.shakes * eye.shakes) * 0.9, time.elapsed_secs_f64());
    let from = from + Vector::new((t * 61.0).sin(), (t * 73.0).sin(), (t * 53.0).sin()) * hard;
    let look = gl(Vec3::new(look.x as f32, look.y as f32, look.z as f32));
    *camera = Transform::from_translation(gl(Vec3::new(from.x as f32, from.y as f32, from.z as f32))).looking_to(look, Vec3::Y);
}
