//! The camera. Behind the one you play it turns with the mouse, the right stick or Q and E, swings in behind by itself
//! while you run, and is never inside a wall. From above and from the side it keeps its way, so that a key always goes the
//! same way on the screen. Through the eyes of the one you play, a press gives the mouse to the game until Escape. When the
//! game is won it draws back to look.
use crate::build::Building;
use crate::live::Renewed;
use crate::show::{Between, Do, News, Origin, between};
use crate::sky::{SkyPicture, raise, seen};
use crate::{Asked, colour, gl};
use bevy::anti_alias::contrast_adaptive_sharpening::ContrastAdaptiveSharpening;
use bevy::anti_alias::smaa::Smaa;
use bevy::anti_alias::taa::TemporalAntiAliasing;
use bevy::light::ShadowFilteringMethod;
use bevy::camera::Hdr;
use bevy::core_pipeline::tonemapping::Tonemapping;
use bevy::input::mouse::AccumulatedMouseMotion;
use bevy::light::Skybox;
use bevy::pbr::{ContactShadows, DistanceFog, FogFalloff, ScreenSpaceAmbientOcclusion};
use bevy::curve::cubic_splines::LinearSpline;
use bevy::post_process::auto_exposure::{AutoExposure, AutoExposureCompensationCurve, AutoExposurePlugin};
use bevy::render::view::screenshot::{Screenshot, ScreenshotCaptured};
use bevy::prelude::*;
use bevy::window::{CursorGrabMode, CursorOptions, PrimaryWindow};
use play_world::drive::Car;
use play_world::files::View;
use play_world::rules::What;
use play_world::{Game, Pack, Physics, Place, Player, Playing, State, Thing, Vector, Was};
use rapier::{QueryFilter, Ray};
use play_world::physics::rapier;

/// Where it looks at on a person: near the head.
const HEAD: f64 = 1.25;
/// Where its eyes are, over its feet and before its middle.
pub const EYES: f64 = 1.4;
const BEFORE: f64 = 0.2;

/// The camera the game is seen with, and not one that only takes a small picture of it.
#[derive(Component)]
pub struct Sees;

#[derive(Resource)]
pub struct Eye { /// Which way it looks along the ground, in radians to the left of +x, and how far down.
    pub way: f32, pub down: f32, back: f32, at: Option<Vector>, by_hand: f32, won: f32,
    /// What the win lit, to look at then, and since when.
    shown: Option<(Vector, f32)>,
    /// How long it still shakes.
    pub shakes: f32 }

pub fn plugin(app: &mut App) {
    app.add_plugins(AutoExposurePlugin);
    // In a browser the part that measures how bright it is was refused, and the game with it: this is the same with that mended.
    app.world().resource::<bevy::asset::io::embedded::EmbeddedAssetRegistry>().insert_asset(std::path::PathBuf::new(), std::path::Path::new("bevy_post_process/auto_exposure/auto_exposure.wesl"), include_bytes!("eye_used.wesl").as_slice());
    app.add_systems(crate::show::Renew, open.after(raise)).add_systems(Update, (turn.in_set(Do::Keys), follow.in_set(Do::Show)).run_if(|b: Res<Building>| !b.on));
    app.add_systems(Update, take_mouse.in_set(Do::Keys).before(turn));
    app.init_resource::<Glances>().add_systems(Last, glance.run_if(|g: Res<Glances>| !g.left.is_empty()));
}

impl Eye {
    /// As when a level begins: behind the one you play, or through its eyes, whichever way it faces.
    pub fn begin(&mut self, game: &Game, facing: f64) { (self.way, self.at, self.by_hand, self.won, self.shown, self.shakes) = (way(game, facing) as f32, None, 9.0, 0.0, None, 0.0) }
}

/// Which way a game is looked at, in radians, when the one you play faces `facing`. From above, up on the screen is the way
/// it faces at the start, and from the side that way is to the right.
pub fn way(game: &Game, facing: f64) -> f64 {
    // A flat game is drawn to be seen from one side.
    if game.flat.is_some() { return std::f64::consts::FRAC_PI_2 }
    match game.camera.view { View::Behind | View::Eyes => facing, View::Above => game.facing.to_radians(), View::Side => game.facing.to_radians() + std::f64::consts::FRAC_PI_2 }
}
/// What a flat game is seen about when one stands there: a little over it, and not past the ends of its ground.
pub fn over_sheet(pack: &Pack, feet: Vector, aspect: f64) -> Vector {
    let high = pack.game.camera.back * (pack.game.camera.wide.to_radians() / 2.0).tan();
    let (wide, mut at) = (high * aspect, Vector::new(feet.x, 0.0, feet.z + high * 0.38));
    let (Some(flat), Some((low, far))) = (pack.game.flat, pack.painted.ends()) else { return at };
    let (left, right, foot) = (f64::from(low.0) * flat.square + wide, f64::from(far.0 + 1) * flat.square - wide, f64::from(low.1) * flat.square + high);
    at.x = if left > right { (left + right) / 2.0 } else { at.x.clamp(left, right) };
    at.z = at.z.max(foot);
    at
}
/// Where the camera stands when a level begins, and which way it looks.
pub fn first(pack: &Pack) -> (Vector, f64, f64) {
    let game = &pack.game;
    if game.flat.is_some() { let way = way(game, 0.0); return (over_sheet(pack, Vector::from(game.start), 1.6) - looks(way, 0.0) * game.camera.back, way, 0.0) }
    let (way, down) = (way(game, game.facing.to_radians()), game.camera.down.to_radians());
    let look = looks(way, down);
    let feet = Vector::from(game.start);
    (if game.camera.view == View::Eyes { feet + Vector::Z * EYES + looks(way, 0.0) * BEFORE } else { feet + Vector::Z * HEAD - look * game.camera.back }, way, down)
}
/// Which way one looks who is turned so, and looks so far down.
pub fn looks(way: f64, down: f64) -> Vector { Vector::new(way.cos() * down.cos(), way.sin() * down.cos(), -down.sin()) }
/// Whether it is seen from inside the head of the one you play, which nobody sees of themselves.
pub fn inside(game: &Game, building: &Building, eye: Option<&Eye>, glances: &Glances) -> bool {
    glances.left.first().is_some_and(|g| match g { Glance::View(v) => *v == View::Eyes, Glance::Look(_) => game.camera.view == View::Eyes }) || (game.camera.view == View::Eyes && !building.on && eye.is_none_or(|e| e.back < 0.7))
}

/// The eye gets used to a dark room and to bright snow, and only to most of it: a night stays a night. Out of doors by day
/// it does nothing.
pub fn eye_used(curves: &mut Assets<AutoExposureCompensationCurve>) -> AutoExposure {
    // How bright it is, in stops, and how bright that is to be.
    let curve = LinearSpline::new([Vec2::new(-10.0, -4.75), Vec2::new(-2.5, -2.5), Vec2::new(1.0, 1.0), Vec2::new(5.0, 3.0)]);
    AutoExposure { range: -10.0..=5.0, filter: 0.2..=0.95, speed_brighten: 2.0, speed_darken: 1.5, compensation_curve: AutoExposureCompensationCurve::from_curve(curve).map(|c| curves.add(c)).unwrap_or_default(), ..default() }
}
fn open(mut commands: Commands, playing: Res<Playing>, renewed: Res<Renewed>, old: Query<Entity, With<Sees>>, eye: Option<Res<Eye>>, sky: Res<SkyPicture>, asked: Res<Asked>, mut images: ResMut<Assets<Image>>) {
    let game = &playing.0.game;
    if !renewed.other(&playing.0, |p| (p.game.sky.clone(), p.game.camera, p.game.reach, p.game.flat)) { return }
    for e in &old { commands.entity(e).despawn() }
    // Seen from where it was, unless how it is seen is what changed.
    if eye.is_none() || renewed.other(&playing.0, |p| p.game.camera) { commands.insert_resource(Eye { way: way(game, game.facing.to_radians()) as f32, down: (game.camera.down as f32).to_radians(), back: game.camera.back as f32, at: None, by_hand: 9.0, won: 0.0, shown: None, shakes: 0.0 }); }
    let far = seen(&game.sky, Vec3::new(0.6, 0.0, 0.8));
    let mut camera = commands.spawn((
        Sees, SpatialListener::new(0.4), Camera3d::default(), bevy::camera::ShadowLodOrigin, IsDefaultUiCamera, Hdr, Msaa::Off, Tonemapping::TonyMcMapface,
        Projection::Perspective(PerspectiveProjection { fov: (game.camera.wide as f32).to_radians(), near: 0.1, far: if game.flat.is_some() { 5000.0 } else { (game.reach as f32 * 2.0).max(500.0) }, ..default() }),
        sky.round(&game.sky),
        DistanceFog { color: Color::linear_rgb(far.x, far.y, far.z), directional_light_color: colour(&game.sky.sun.colour).with_alpha(0.35), directional_light_exponent: 10.0, falloff: FogFalloff::from_visibility_squared(game.sky.clear as f32 * 1.6) },
    ));
    if game.flat.is_some() {
        // Its pictures are seen in the colours they were drawn in, and behind them is the sky's own.
        camera.remove::<(Skybox, DistanceFog)>().insert((Tonemapping::None, Camera { clear_color: bevy::camera::ClearColorConfig::Custom(colour(&game.sky.middle)), ..default() }));
    } else if !asked.plain {
        // Each picture is a little beside the last and they are put together: hair, grass and the edges of shade come out fine.
        camera.insert((ScreenSpaceAmbientOcclusion::default(), ContactShadows::default(), TemporalAntiAliasing::default(), ContrastAdaptiveSharpening { enabled: true, sharpening_strength: 0.45, denoise: false }, ShadowFilteringMethod::Temporal));
    }
    if game.flat.is_some() || asked.plain { camera.insert(Smaa::default()); }
    if asked.film.is_some() {
        let mut image = Image::new_target_texture(asked.size.0, asked.size.1, bevy::render::render_resource::TextureFormat::Rgba8UnormSrgb, None);
        image.asset_usage = bevy::asset::RenderAssetUsages::RENDER_WORLD;
        let image = images.add(image);
        camera.insert(bevy::camera::RenderTarget::Image(image.clone().into()));
        commands.insert_resource(crate::measure::Screen(image));
    }
}

fn turn(mut eye: ResMut<Eye>, windows: Query<&Window, With<PrimaryWindow>>, time: Res<Time>, mouse: Res<ButtonInput<MouseButton>>, moved: Res<AccumulatedMouseMotion>, keys: Res<ButtonInput<KeyCode>>, pads: Query<&Gamepad, With<crate::input::Real>>, playing: Res<Playing>, cursors: Query<&CursorOptions, With<PrimaryWindow>>) {
    let view = playing.0.game.camera.view;
    if matches!(view, View::Above | View::Side) { return }
    let eyes = view == View::Eyes;
    // What a key of the game's own does comes before looking round with it.
    let own = playing.0.keys();
    let takes = |key: &str| own.contains(&key);
    let mut by = Vec2::ZERO;
    if eyes && cursors.iter().next().is_some_and(held) {
        by += moved.delta * 0.0025;
        // A mouse that stops at the edge turns on from there.
        if free() && let Some((at, wide)) = windows.iter().next().and_then(|w| Some((w.cursor_position()?.x, w.width()))) {
            let edge = (wide * 0.14).max(1.0);
            let far = ((at - (wide - edge)).max(0.0) - (edge - at).max(0.0)) / edge;
            by.x += far * far.abs() * time.delta_secs() * 2.6;
        }
    }
    else if (mouse.pressed(MouseButton::Left) && !takes("left click")) || (mouse.pressed(MouseButton::Right) && !takes("right click")) || mouse.pressed(MouseButton::Middle) { by += moved.delta * 0.005 }
    for pad in &pads { let s = pad.right_stick(); if s.length() > 0.15 { by += Vec2::new(s.x, -s.y) * time.delta_secs() * 2.8 } }
    by.x += (f32::from(u8::from(keys.pressed(KeyCode::KeyE) && !takes("e"))) - f32::from(u8::from(keys.pressed(KeyCode::KeyQ) && !takes("q")))) * time.delta_secs() * 2.2;
    eye.way -= by.x;
    eye.down = if eyes { (eye.down + by.y).clamp(-1.45, 1.45) } else { (eye.down + by.y).clamp(-0.35, 1.35) };
    eye.by_hand = if by == Vec2::ZERO { eye.by_hand + time.delta_secs() } else { 0.0 };
}

pub fn follow(windows: Query<&Window, With<PrimaryWindow>>, mut eye: ResMut<Eye>, time: Res<Time>, part: Res<Between>, origin: Res<Origin>, state: Res<State>, physics: Res<Physics>, playing: Res<Playing>, news: Res<News>, things: Query<(&Thing, &Place)>, who: Query<(&Place, &Was, &Player, Option<&Car>)>, mut camera: Query<&mut Transform, With<Sees>>) {
    let (Some((place, was, p, car)), Ok(mut camera)) = (who.iter().next(), camera.single_mut()) else { return };
    let dt = time.delta_secs();
    let view = playing.0.game.camera.view;
    let eyes = view == View::Eyes;
    if playing.0.game.flat.is_some() {
        let aspect = windows.iter().next().map_or(1.6, |w| f64::from(w.width() / w.height().max(1.0)));
        let feet = between(&was.0, place, part.part).at;
        // Up and down it follows once one stands there, so a jump does not move everything.
        let high = eye.at.filter(|a| (a.z - feet.z).abs() < 12.0).map_or(feet.z, |a| { let want = if p.grounded || p.moving == play_world::Moving::Climbs || feet.z < a.z { feet.z } else { a.z.max(feet.z - 2.6) }; a.z + (want - a.z) * f64::from(1.0 - (-dt * 5.0).exp()) });
        // A little ahead of where one goes.
        let ahead = eye.at.map_or(0.0, |a| a.y) ;
        let ahead = ahead + ((p.speed.x / playing.0.game.moves.speed.max(0.1)).clamp(-1.0, 1.0) * 1.6 - ahead) * f64::from(1.0 - (-dt * 1.6).exp());
        eye.at = Some(Vector::new(feet.x, ahead, high));
        if news.0.iter().any(|w| matches!(w, What::Shook)) { eye.shakes = eye.shakes.max(0.5) }
        eye.shakes = (eye.shakes - dt).max(0.0);
        let (hard, t) = (f64::from(eye.shakes * eye.shakes) * 0.9, time.elapsed_secs_f64());
        let from = over_sheet(&playing.0, Vector::new(feet.x + ahead, 0.0, high), aspect) - Vector::Y * playing.0.game.camera.back + Vector::new((t * 61.0).sin(), 0.0, (t * 53.0).sin()) * hard - origin.0;
        *camera = Transform::from_translation(gl(Vec3::new(from.x as f32, from.y as f32, from.z as f32))).looking_to(Vec3::NEG_Z, Vec3::Y);
        return;
    }
    let now = between(&was.0, place, part.part).at + Vector::Z * match car { Some(c) if eyes => c.build.eyes(), Some(c) => c.build.eyes() * 0.85, None if eyes => EYES, None => HEAD };
    // Along the ground it keeps up; up and down it follows softly, so a jump is seen and not ridden.
    let mut at = eye.at.filter(|a| a.distance(now) < 6.0).unwrap_or(now);
    (at.x, at.y) = (now.x, now.y);
    at.z += (now.z - at.z) * f64::from(1.0 - (-dt * if eyes { 20.0 } else { 7.0 }).exp());
    eye.at = Some(at);
    let ease = |rate: f32| 1.0 - (-dt * rate).exp();
    let speed = Vec2::new(p.speed.x as f32, p.speed.y as f32);
    if let Some(c) = car {
        // Behind a car, where it goes and not quite where it points: so a slide is seen from the side.
        if matches!(view, View::Behind | View::Eyes) && eye.by_hand > 1.2 && *state == State::Going {
            let goes = if c.speed > 3.0 { speed.y.atan2(speed.x) } else { p.facing as f32 };
            let points = p.facing as f32;
            let off = (goes - points).sin().atan2((goes - points).cos()).clamp(-0.7, 0.7);
            let off = (points + if eyes { 0.0 } else { off * 0.6 } - eye.way).sin().atan2((points + if eyes { 0.0 } else { off * 0.6 } - eye.way).cos());
            eye.way += off * ease(if eyes { 14.0 } else { 4.2 });
            eye.down += (if eyes { 0.05 } else { (playing.0.game.camera.down as f32).to_radians() } - eye.down) * ease(1.5);
        }
    } else if view == View::Behind && eye.by_hand > 1.2 && speed.length() > 1.0 && *state == State::Going {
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
        if eye.by_hand > 1.2 && matches!(view, View::Behind | View::Eyes) { let off = want - eye.way; eye.way += off.sin().atan2(off.cos()) * ease(1.3) }
    }
    let down = eye.down + eye.won * 0.06;
    // Through its eyes it stays there, until it is won and the one who won is seen too.
    let wanted = if eyes { if eye.won > 0.02 { 0.8 + eye.won * 4.5 } else { 0.0 } } else { playing.0.game.camera.back as f32 * (1.0 + eye.won * 1.5) };
    let look = looks(f64::from(eye.way), f64::from(down));
    // From above and from the side it does not come nearer for what stands between: the view would jump with each tree.
    let hit = if matches!(view, View::Above | View::Side) { f32::INFINITY } else { physics.0.cast_ray(&Ray::new(at, -look), f64::from(wanted) + 0.3, true, QueryFilter::only_fixed().exclude_sensors()).map_or(f32::INFINITY, |(_, far)| far as f32) };
    let free = (hit - 0.3).clamp(wanted.min(0.8), wanted);
    // In at once, so that nothing gets between; out again slowly.
    eye.back = if free < eye.back { free } else { eye.back + (free - eye.back) * ease(3.0) };
    let from = at - look * f64::from(eye.back) + if eyes { looks(f64::from(eye.way), 0.0) * (BEFORE * f64::from(1.0 - eye.won)) } else { Vector::ZERO } - origin.0;
    // Shaken, and still again in half a second.
    if news.0.iter().any(|w| matches!(w, What::Shook)) { eye.shakes = eye.shakes.max(0.5) }
    eye.shakes = (eye.shakes - dt).max(0.0);
    let (hard, t) = (f64::from(eye.shakes * eye.shakes) * 0.9, time.elapsed_secs_f64());
    let from = from + Vector::new((t * 61.0).sin(), (t * 73.0).sin(), (t * 53.0).sin()) * hard;
    let look = gl(Vec3::new(look.x as f32, look.y as f32, look.z as f32));
    *camera = Transform::from_translation(gl(Vec3::new(from.x as f32, from.y as f32, from.z as f32))).looking_to(look, Vec3::Y);
}

/// Whether the mouse is the game's. A page is asked, because Escape gives it back there without a word.
fn held(cursor: &CursorOptions) -> bool {
    #[cfg(target_arch = "wasm32")]
    {
        if free() { return cursor.grab_mode == CursorGrabMode::Locked }
        let page = js_sys::Reflect::get(&js_sys::global(), &"document".into()).and_then(|d| js_sys::Reflect::get(&d, &"pointerLockElement".into()));
        page.is_ok_and(|e| !e.is_null() && !e.is_undefined())
    }
    #[cfg(not(target_arch = "wasm32"))]
    { cursor.grab_mode == CursorGrabMode::Locked }
}

/// The browser never gives the mouse: it is looked round with where it is (web/play.js).
fn free() -> bool {
    #[cfg(target_arch = "wasm32")]
    { js_sys::Reflect::get(&js_sys::global(), &"playFree".into()).is_ok_and(|v| v.is_truthy()) }
    #[cfg(not(target_arch = "wasm32"))]
    { false }
}

/// Through the eyes of the one you play, a press gives the mouse to the game, and Escape or anything else that is not
/// playing gives it back.
fn take_mouse(playing: Res<Playing>, building: Res<Building>, resting: Res<crate::live::Resting>, past: Option<Res<play_world::back::Past>>, state: Res<State>, mouse: Res<ButtonInput<MouseButton>>, keys: Res<ButtonInput<KeyCode>>, mut windows: Query<(&Window, &mut CursorOptions), With<PrimaryWindow>>) {
    let Ok((window, mut cursor)) = windows.single_mut() else { return };
    let plays = playing.0.game.camera.view == View::Eyes && !building.on && !resting.0 && past.is_none_or(|p| !p.stands()) && *state == State::Going && window.focused;
    let (mut want, had) = (cursor.grab_mode == CursorGrabMode::Locked, held(&cursor));
    if !plays || keys.just_pressed(KeyCode::Escape) { want = false }
    else if mouse.just_pressed(MouseButton::Left) {
        // Given back without a word: let go of first, so that it is asked for again at the next press of the same kind.
        want = !want || had;
        if !want { cursor.grab_mode = CursorGrabMode::None; want = true }
    }
    let to = if want { CursorGrabMode::Locked } else { CursorGrabMode::None };
    if cursor.grab_mode != to {
        cursor.grab_mode = to;
        // The page keeps Escape for the game while it has the mouse.
        #[cfg(target_arch = "wasm32")]
        let _ = js_sys::Reflect::set(&js_sys::global(), &"playHolds".into(), &want.into());
    }
    if cursor.visible == want { cursor.visible = !want }
}

/// How large a small picture of a view is, and how many frames the first one waits for what it is drawn with.
const SMALL: (u32, u32) = (288, 180);
const SETTLES: u8 = 8;

/// A small picture: from a view, or as it is seen now with a film look over it.
#[derive(Clone, Copy)]
enum Glance { View(View), Look(&'static play_world::lens::Look) }
/// The small pictures that are still to be taken, one after the other, by a camera nobody looks through.
#[derive(Resource, Default)]
pub struct Glances { left: Vec<Glance>, by: Option<(Entity, Handle<Image>)>, waits: u8, /** The one before it was taken, which is read once the frame is drawn. */ taken: bool }
impl Glances {
    pub fn ask(&mut self) { (self.left, self.waits, self.taken) = (View::ALL.into_iter().map(Glance::View).chain(play_world::lens::LOOKS.iter().map(Glance::Look)).collect(), SETTLES, false) }
}

fn glance(mut commands: Commands, mut g: ResMut<Glances>, playing: Res<Playing>, origin: Res<Origin>, main: Query<(&Tonemapping, &DistanceFog, &Skybox, Option<&bevy::light::EnvironmentMapLight>), With<Sees>>, mut images: ResMut<Assets<Image>>, mut own: Query<(&mut Transform, &mut Projection), Without<Sees>>) {
    let (Some(what), Some((tones, fog, sky, light))) = (g.left.first().copied(), main.iter().next()) else { return };
    let mut pack = Pack::clone(&playing.0);
    let game = &mut pack.game;
    let (view, film) = match what { Glance::View(v) => (v, None), Glance::Look(l) => (game.camera.view, crate::lens::Film::of(&play_world::lens::Lens::default(), Some(l))) };
    // The one it has is as it was set; the others are as usual.
    if view != game.camera.view { game.camera = view.usual() }
    let (from, way, down) = first(&pack);
    let game = &pack.game;
    let (from, look) = (from - origin.0, looks(way, down));
    let small = |v: Vector| gl(Vec3::new(v.x as f32, v.y as f32, v.z as f32));
    let stands = Transform::from_translation(small(from)).looking_to(small(look), Vec3::Y);
    let lens = Projection::Perspective(PerspectiveProjection { fov: (game.camera.wide as f32).to_radians(), near: 0.1, far: (game.reach as f32 * 2.0).max(500.0), ..default() });
    let Some((e, image)) = g.by.clone() else {
        let mut image = Image::new_target_texture(SMALL.0, SMALL.1, bevy::render::render_resource::TextureFormat::Rgba8UnormSrgb, None);
        image.asset_usage = bevy::asset::RenderAssetUsages::RENDER_WORLD;
        let image = images.add(image);
        let mut camera = commands.spawn((Camera3d::default(), Camera { order: -1, ..default() }, bevy::camera::RenderTarget::Image(image.clone().into()), Hdr, Msaa::Off, *tones, lens, stands, fog.clone(), sky.clone()));
        if let Some(light) = light { camera.insert(light.clone()); }
        g.by = Some((camera.id(), image));
        return;
    };
    if let Ok((mut at, mut through)) = own.get_mut(e) { (*at, *through) = (stands, lens); if let Some(film) = film { commands.entity(e).insert(film); } }
    if g.waits > 0 { g.waits -= 1; return }
    if g.taken {
        (g.taken, g.waits) = (false, 2);
        g.left.remove(0);
        if g.left.is_empty() { commands.entity(e).despawn(); g.by = None }
        return;
    }
    commands.spawn(Screenshot::image(image)).observe(move |got: On<ScreenshotCaptured>| {
        if let Some(dots) = &got.image.data { crate::live::say(&serde_json::json!({ "view": if let Glance::View(v) = what { Some(v) } else { None }, "look": if let Glance::Look(l) = what { Some(l.id) } else { None }, "wide": SMALL.0, "high": SMALL.1, "dots": base64(dots) })) }
    });
    (g.taken, g.waits) = (true, 2);
}

/// Bytes as a page reads them from words.
fn base64(bytes: &[u8]) -> String {
    const LETTERS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for three in bytes.chunks(3) {
        let all = three.iter().chain([&0, &0]).take(3).fold(0u32, |n, b| n << 8 | u32::from(*b));
        for i in 0..4 { out.push(if i <= three.len() { char::from(LETTERS[(all >> (18 - 6 * i) & 63) as usize]) } else { '=' }) }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bytes_become_words() {
        assert_eq!([&b"M"[..], b"Ma", b"Man", b"Mango"].map(base64), ["TQ==", "TWE=", "TWFu", "TWFuZ28="]);
    }
    #[test]
    fn each_view_begins_where_it_should() {
        let pack = play_world::Pack::read(&play_world::Folder(concat!(env!("CARGO_MANIFEST_DIR"), "/world/games/lantern-island").into())).unwrap();
        let game = pack.game.clone();
        let ahead = looks(game.facing.to_radians(), 0.0);
        let feet = Vector::from(game.start);
        let seen = |view: View| { let mut pack = pack.clone(); pack.game.camera = view.usual(); first(&pack) };
        let (behind, ..) = seen(View::Behind);
        assert!((behind - feet).dot(ahead) < -6.0 && behind.z > feet.z + 3.0);
        let (above, ..) = seen(View::Above);
        assert!(above.z > feet.z + 12.0);
        // From the side, the way it faces is to the right.
        let (_, way, down) = seen(View::Side);
        let look = looks(way, down);
        assert!(Vector::new(look.y, -look.x, 0.0).normalize().dot(ahead) > 0.99);
        let (eyes, way, down) = seen(View::Eyes);
        assert!((eyes - feet).length() < 1.5 && looks(way, down).dot(ahead) > 0.99);
    }
}
