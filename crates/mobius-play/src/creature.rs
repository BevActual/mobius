//! What moves by itself, as it is seen: it bobs as it goes, a mark over its head says that it has seen you, and while
//! building, how far it sees and the round it walks lie on the ground, with handles to change them by.
use crate::build::Building;
use crate::gl;
use crate::live::say;
use crate::show::{Do, News, Origin, StandsDrawn};
use bevy::gizmos::config::GizmoLineStyle;
use bevy::light::{NotShadowCaster, NotShadowReceiver};
use bevy::prelude::*;
use bevy::text::FontSize;
use bevy::window::PrimaryWindow;
use play_world::rules::What;
use play_world::{Mind, Place, Player, Playing, Size, Thing, Vector};
use serde_json::json;
use std::sync::Arc;

const SIGHT: Color = Color::srgb(1.0, 0.87, 0.45);
const ROUND: Color = Color::srgb(0.80, 0.24, 0.42);
/// How near the pointer takes hold of a handle, in points, and how large one is.
const TAKES: f32 = 16.0;
const WIDE: f32 = 16.0;
/// Over the ground, so that grass does not hide it all.
const OVER: f64 = 0.28;

/// How far along its steps it is, and how far up it is now, in its own size.
#[derive(Component, Default)]
pub struct Gait { along: f32, pub up: f32, pub lean: f32, /** Pressed together by a hit, for a moment. */ pub struck: f32 }
#[derive(Component)]
struct Mark { over: Entity, left: f32 }
/// What one says, over its head.
#[derive(Component)]
struct Bubble { over: Entity, who: Arc<str>, left: f32 }
/// How long words stay: a moment, and a little for each letter.
fn reads(words: &str) -> f32 { 1.6 + words.chars().count() as f32 * 0.055 }
#[derive(Component)]
struct Handle_(usize);
#[derive(Component)]
struct Label;
#[derive(Component)]
struct Disc;
#[derive(Resource)]
pub struct Kept { pub font: Handle<Font>, disc: Handle<Mesh>, see: Handle<StandardMaterial> }

/// What is chosen and has a mind, as its files have it or as it is being dragged.
#[derive(Resource, Default)]
pub struct Held { about: Option<(Arc<str>, String)>, at: Vector, sees: f64, round: Vec<Vector>, /** The handle that is dragged: 0 is how far it sees, the others its round. */ pub by: Option<usize>, went: bool }

#[derive(Default, Reflect, GizmoConfigGroup)]
pub struct Dotted;

pub fn plugin(app: &mut App) {
    app.init_resource::<Held>().init_gizmo_group::<Dotted>();
    let mut lines = app.world_mut().resource_mut::<GizmoConfigStore>();
    let (how, _) = lines.config_mut::<Dotted>();
    (how.line.width, how.line.style, how.depth_bias) = (4.0, GizmoLineStyle::Dotted, -1.0);
    app.add_systems(Startup, keep).add_systems(Update, ((read, take).chain().in_set(Do::Keys).before(crate::build::Hands), gait.in_set(Do::Show).before(StandsDrawn), (notice, mark, speak, blink, lay).chain().in_set(Do::Show).after(StandsDrawn)));
}

fn keep(mut commands: Commands, mut fonts: ResMut<Assets<Font>>, mut meshes: ResMut<Assets<Mesh>>, mut materials: ResMut<Assets<StandardMaterial>>) {
    let see = materials.add(StandardMaterial { base_color: SIGHT.with_alpha(0.12), unlit: true, alpha_mode: AlphaMode::Blend, cull_mode: None, fog_enabled: false, depth_bias: 40.0, ..default() });
    commands.insert_resource(Kept { font: fonts.add(Font::from_bytes(include_bytes!("../assets/Inter-SemiBold.ttf").to_vec())), disc: meshes.add(Circle::new(1.0).mesh().resolution(96)), see });
}

type Bobs<'w, 's> = Query<'w, 's, (Entity, Option<(&'static Mind, &'static Thing)>, Option<&'static play_world::Player>, Option<&'static mut Gait>), (Or<(With<Mind>, With<play_world::Player>)>, Without<play_world::drive::Car>)>;
fn gait(mut commands: Commands, time: Res<Time>, building: Res<Building>, playing: Res<Playing>, figure: Res<play_world::flat::Figure>, mut all: Bobs) {
    let you = playing.0.kind(&playing.0.game.play);
    for (e, mind, player, gait) in &mut all {
        let Some((kind, speed, tall)) = mind.map(|(m, t)| (t.kind, m.speed, m.tall)).or_else(|| { let p = player?; Some((you?, if p.grounded { p.speed.truncate().length() } else { 0.0 }, figure.tall)) }) else { continue };
        let Some(mut g) = gait else { commands.entity(e).insert(Gait::default()); continue };
        let speed = if building.on { 0.0 } else { speed as f32 };
        // Two steps to about its own height; the quicker it goes the higher it bobs.
        g.along += speed * time.delta_secs() / (tall as f32 * 0.55).max(0.2) * std::f32::consts::PI;
        // One with moves of its own steps by them.
        let much = if !playing.0.kinds[kind].is_shapes() { 0.0 } else { (speed / 3.0).clamp(0.0, 1.0) };
        let ease = 1.0 - (-time.delta_secs() * 12.0).exp();
        let (up, lean) = (g.along.sin().abs() * 0.10 * much * tall as f32, (g.along).cos() * 0.09 * much);
        g.up += (up - g.up) * ease;
        g.lean += (lean - g.lean) * ease;
        g.struck *= (-time.delta_secs() * 9.0).exp();
    }
}

/// Where a place in the game is on the screen, in points.
pub fn on_screen(at: Vector, origin: Origin, camera: (&Camera, &GlobalTransform)) -> Option<Vec2> {
    let at = at - origin.0;
    camera.0.world_to_viewport(camera.1, gl(Vec3::new(at.x as f32, at.y as f32, at.z as f32))).ok()
}

fn notice(mut commands: Commands, kept: Res<Kept>, news: Res<News>, things: Query<(Entity, &Thing)>) {
    for what in &news.0 {
        let What::Noticed(id) = what else { continue };
        let Some((e, _)) = things.iter().find(|(_, t)| t.id == *id) else { continue };
        commands.spawn((Mark { over: e, left: 1.0 }, Node { position_type: PositionType::Absolute, width: px(40), justify_content: JustifyContent::Center, ..default() }, Visibility::Hidden))
            .with_child((Text::new("!"), TextFont { font: kept.font.clone().into(), font_size: FontSize::Px(38.0), ..default() }, TextColor(SIGHT), TextShadow { offset: Vec2::new(0.0, 2.0), color: Color::BLACK.with_alpha(0.5) }));
    }
}
fn mark(mut commands: Commands, time: Res<Time>, origin: Res<Origin>, building: Res<Building>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, things: Query<(&Place, &Mind)>, mut marks: Query<(Entity, &mut Mark, &mut Node, &mut Visibility)>) {
    let Ok(camera) = cameras.single() else { return };
    for (e, mut m, mut node, mut seen) in &mut marks {
        m.left -= time.delta_secs();
        let over = things.get(m.over).ok().filter(|_| m.left > 0.0 && !building.on);
        let Some((place, mind)) = over else { commands.entity(e).despawn(); continue };
        // It jumps up, and stays a moment.
        let hop = ((1.0 - m.left) * 9.0).min(1.0);
        let Some(at) = on_screen(place.at + Vector::Z * (mind.tall + 0.35), *origin, camera) else { *seen = Visibility::Hidden; continue };
        (node.left, node.top) = (px(at.x - 20.0), px(at.y - 30.0 - 12.0 * hop));
        *seen = Visibility::Inherited;
    }
}

fn speak(mut commands: Commands, time: Res<Time>, kept: Res<Kept>, news: Res<News>, origin: Res<Origin>, building: Res<Building>, windows: Query<&Window>, screen: Option<Res<crate::measure::Screen>>, asked: Res<crate::Asked>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, things: Query<(Entity, &Thing, &Place, Option<&Mind>, Option<&Size>), Without<Player>>, you: Query<(Entity, &Place), With<Player>>, figure: Res<play_world::flat::Figure>, voices: Res<crate::voices::Voices>, mut bubbles: Query<(Entity, &mut Bubble, &mut Node, &mut Visibility, &ComputedNode)>) {
    for what in &news.0 {
        let What::Spoke(id, words) = what else { continue };
        let yours = **id == *play_world::code::YOU;
        let Some(e) = things.iter().find(|(_, t, ..)| t.id == *id).map(|(e, ..)| e).or_else(|| you.iter().next().filter(|_| yours).map(|(e, _)| e)) else { continue };
        for (old, b, ..) in &bubbles { if b.over == e { commands.entity(old).despawn() } }
        commands.spawn((Bubble { over: e, who: id.clone(), left: reads(words) }, Node { position_type: PositionType::Absolute, width: px(300), justify_content: JustifyContent::Center, ..default() }, Visibility::Hidden)).with_children(|on| {
            on.spawn((Node { padding: UiRect::axes(px(14), px(9)), max_width: px(300), border_radius: BorderRadius::all(px(14)), ..default() }, BackgroundColor(Color::srgba(1.0, 1.0, 1.0, 0.94))))
                .with_child((Text::new(words.to_string()), TextFont { font: kept.font.clone().into(), font_size: FontSize::Px(15.0), ..default() }, TextColor(Color::srgb(0.1, 0.1, 0.12)), TextLayout::justify(Justify::Center)));
        });
    }
    let Ok(camera) = cameras.single() else { return };
    // Measured up from the foot of what it is drawn on, so that more words grow upwards.
    let (wide, high) = if screen.is_some() { (asked.size.0 as f32, asked.size.1 as f32) } else { windows.iter().next().map_or((0.0, 0.0), |w| (w.width(), w.height())) };
    for (e, mut b, mut node, mut seen, is) in &mut bubbles {
        // They stay while they are said aloud, and a moment more.
        b.left = (b.left - time.delta_secs()).max(if voices.of(&b.who).is_some() { 0.6 } else { 0.0 });
        let over = things.get(b.over).map(|(_, _, p, mind, size)| (p, mind.map_or_else(|| size.map_or(1.0, |s| s.0), |m| m.tall))).or_else(|_| you.get(b.over).map(|(_, p)| (p, figure.tall))).ok().filter(|_| b.left > 0.0 && !building.on);
        let Some((place, tall)) = over else { commands.entity(e).despawn(); continue };
        let Some(at) = on_screen(place.at + Vector::Z * (tall + 0.25), *origin, camera) else { *seen = Visibility::Hidden; continue };
        // Of somebody who stands close or at the edge, they stay on the screen all the same.
        let tall = is.size().y * is.inverse_scale_factor();
        (node.left, node.bottom) = (px((at.x - 150.0).clamp(8.0, (wide - 308.0).max(8.0))), px((high - at.y).min(high - tall - 12.0)));
        *seen = Visibility::Inherited;
    }
}

/// Hurt a moment ago, it comes and goes.
fn blink(time: Res<Time>, building: Res<Building>, playing: Res<Playing>, eye: Option<Res<crate::camera::Eye>>, glances: Res<crate::camera::Glances>, mut who: Query<(&Player, &mut Visibility)>) {
    let inside = crate::camera::inside(&playing.0.game, &building, eye.as_deref(), &glances);
    for (p, mut seen) in &mut who {
        let hidden = p.safe > 0.0 && !building.on && ((time.elapsed_secs() * 9.0) as u32).is_multiple_of(2);
        seen.set_if_neq(if hidden || inside { Visibility::Hidden } else { Visibility::Inherited });
    }
}

// ---- While building -----------------------------------------------------------------------------------------------------

fn read(mut held: ResMut<Held>, building: Res<Building>, playing: Res<Playing>, things: Query<(&Thing, &Place, &Mind)>) {
    if held.by.is_some() && building.on { return }
    let now = building.chosen().filter(|_| building.on).and_then(|id| things.iter().find(|(t, ..)| t.id == *id)).and_then(|(t, place, _)| {
        let mind = playing.0.kinds[t.kind].mind.as_ref()?;
        let stands = playing.0.stands().find(|s| s.id == *t.id)?;
        Some(Held { about: Some((t.id.clone(), stands.kind.clone())), at: place.at, sees: mind.sees, round: if mind.alone == play_world::files::Alone::Round { stands.round.iter().map(|p| place.at + Vector::from(*p)).collect() } else { Vec::new() }, by: None, went: false })
    });
    *held = now.unwrap_or_default();
}
impl Held {
    /// Where a handle is: the one of its sight to the right of it as it is seen, the others at their places.
    fn place(&self, n: usize, right: Vector) -> Vector { Vector::Z * OVER + if n == 0 { self.at + right * self.sees } else { self.round[n - 1] } }
}

fn take(mut held: ResMut<Held>, mouse: Res<ButtonInput<MouseButton>>, building: Res<Building>, origin: Res<Origin>, windows: Query<&Window, With<PrimaryWindow>>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>) {
    let (Some((id, kind)), Ok(window), Ok(camera)) = (held.about.clone(), windows.single(), cameras.single()) else { return };
    let right = building.right();
    let Some(cursor) = window.cursor_position() else { return };
    if mouse.just_pressed(MouseButton::Left) {
        held.by = (0..=held.round.len()).filter_map(|n| Some((n, on_screen(held.place(n, right), *origin, camera)?.distance(cursor)))).filter(|(_, far)| *far < TAKES).min_by(|a, b| a.1.total_cmp(&b.1)).map(|(n, _)| n);
        held.went = false;
    }
    let Some(n) = held.by else { return };
    // On the level of what it belongs to.
    let level = if n == 0 { held.at.z } else { held.round[n - 1].z } + OVER;
    if mouse.pressed(MouseButton::Left) && let Some((from, way)) = crate::build::line(window, camera, *origin) && way.z < -1e-3 {
        let to = from + way * ((level - from.z) / way.z);
        let far = (to - held.at).length();
        if far < 300.0 && to.distance(held.place(n, right)) > 0.02 {
            held.went = true;
            if n == 0 { held.sees = (far * 2.0).round().clamp(1.0, 120.0) / 2.0 } else { held.round[n - 1] = Vector::new(to.x, to.y, level - OVER) }
        }
    }
    if mouse.just_released(MouseButton::Left) || !mouse.pressed(MouseButton::Left) {
        if held.went {
            let round = |v: f64| (v * 100.0).round() / 100.0;
            if n == 0 { say(&json!({ "sees": { "kind": kind, "to": held.sees } })) }
            else { say(&json!({ "round": { "id": &*id, "to": held.round.iter().map(|p| { let p = *p - held.at; [round(p.x), round(p.y), round(p.z)] }).collect::<Vec<_>>() } })) }
        }
        held.by = None;
    }
}

type Nodes<'w, 's, T> = Query<'w, 's, (Entity, &'static T, &'static mut Node)>;
fn lay(mut commands: Commands, held: Res<Held>, kept: Res<Kept>, building: Res<Building>, origin: Res<Origin>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, things: Query<(&Thing, &Size)>, mut discs: Query<(Entity, &mut Transform), With<Disc>>, mut handles: Nodes<Handle_>, mut labels: Query<(Entity, &mut Node, &Children), (With<Label>, Without<Handle_>)>, mut texts: Query<&mut Text>, mut lines: Gizmos, mut dots: Gizmos<Dotted>) {
    let shown = held.about.is_some() && building.on && !things.is_empty();
    let (Ok(camera), true) = (cameras.single(), shown) else {
        for (e, _) in &discs { commands.entity(e).despawn() }
        for (e, ..) in &handles { commands.entity(e).despawn() }
        for (e, ..) in &labels { commands.entity(e).despawn() }
        return;
    };
    let small = |v: Vector| { let v = v + Vector::Z * OVER - origin.0; gl(Vec3::new(v.x as f32, v.y as f32, v.z as f32)) };
    let sees = held.sees as f32;
    let flat = Quat::from_rotation_x(-std::f32::consts::FRAC_PI_2);
    if sees > 0.0 {
        lines.circle(Isometry3d::new(small(held.at), flat), sees, SIGHT).resolution(96);
        let there = Transform { translation: small(held.at), rotation: flat, scale: Vec3::splat(sees) };
        if let Some((_, mut t)) = discs.iter_mut().next() { *t = there } else { commands.spawn((Disc, Mesh3d(kept.disc.clone()), MeshMaterial3d(kept.see.clone()), there, NotShadowCaster, NotShadowReceiver)); }
    }
    if !held.round.is_empty() {
        let all: Vec<Vec3> = std::iter::once(held.at).chain(held.round.iter().copied()).chain([held.at]).map(small).collect();
        dots.linestrip(all, Color::WHITE);
    }
    let many = held.round.len() + 1;
    for (e, h, mut node) in &mut handles {
        if h.0 >= many { commands.entity(e).despawn(); continue }
        match on_screen(held.place(h.0, building.right()), *origin, camera) { Some(at) => (node.left, node.top, node.display) = (px(at.x - WIDE / 2.0), px(at.y - WIDE / 2.0), Display::Flex), None => node.display = Display::None }
    }
    for n in handles.iter().count()..many {
        let (fill, edge) = if n == 0 { (SIGHT, Color::WHITE) } else { (Color::WHITE, ROUND) };
        commands.spawn((Handle_(n), Node { position_type: PositionType::Absolute, width: px(WIDE), height: px(WIDE), border: UiRect::all(px(3)), border_radius: BorderRadius::MAX, display: Display::None, ..default() }, BackgroundColor(fill), BorderColor::all(edge)));
    }
    let words = format!("Sees {} m", (held.sees * 10.0).round() / 10.0);
    let at = on_screen(held.place(0, building.right()), *origin, camera);
    if let Some((_, mut node, below)) = labels.iter_mut().next() {
        match at { Some(at) => (node.left, node.top, node.display) = (px(at.x - 44.0), px(at.y + 14.0), Display::Flex), None => node.display = Display::None }
        for c in below { if let Ok(mut t) = texts.get_mut(*c) && t.0 != words { t.0.clone_from(&words) } }
    } else {
        commands.spawn((Label, Node { position_type: PositionType::Absolute, width: px(88), justify_content: JustifyContent::Center, padding: UiRect::axes(px(0), px(6)), border_radius: BorderRadius::MAX, display: Display::None, ..default() }, BackgroundColor(Color::srgba(0.10, 0.10, 0.14, 0.78))))
            .with_child((Text::new(words), TextFont { font: kept.font.clone().into(), font_size: FontSize::Px(13.0), ..default() }, TextColor(Color::WHITE)));
    }
}
