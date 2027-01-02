//! Building in a game: it stands still as its files have it. Drag to look round, with the right button or Shift to go
//! along, the wheel to come nearer; press a thing to choose it, and drag it to put it somewhere else: it stands on whatever
//! is under the pointer, or keeps its height where nothing is. Where it was put is only said (live.rs). The files are
//! changed by whoever keeps them, and come back as a change.
use crate::brush::Brush;
use crate::live::say;
use crate::show::{Do, Kinds, Origin, placed};
use crate::gl;
use bevy::input::mouse::{AccumulatedMouseMotion, AccumulatedMouseScroll, MouseScrollUnit};
use bevy::prelude::*;
use bevy::window::PrimaryWindow;
use play_world::{Pack, Place, Player, Playing, Size, Thing, Vector, Was};
use serde_json::json;
use std::sync::Arc;

/// How far the pointer goes, in points, before a press is a drag.
const DRAG: f32 = 4.0;

#[derive(Resource, Default)]
pub struct Building {
    pub on: bool,
    /// What the camera goes round, which way it looks, how far down, and from how far.
    pub about: Vector, way: f64, down: f64, pub far: f64,
    chosen: Option<Arc<str>>,
    /// What is chosen besides, and goes along with it.
    also: Vec<Arc<str>>,
    /// Things come to rest on squares so wide, in metres; 0 for anywhere.
    pub snap: f64,
    /// Where the right button went down, until it is a drag.
    asks: Option<Vec2>,
    press: Option<Press>,
    /// Where the thing that is dragged goes in this frame.
    put: Option<(Entity, Vector)>,
}
struct Press {
    at: Vec2,
    went: bool,
    /// With Shift or Ctrl, one more is chosen, or one less.
    more: bool,
    on: Option<Entity>,
    /// The thing dragged, and from the pointer's place on it to its own.
    holds: Option<(Entity, Vector)>,
}

/// Pressing and dragging while building.
#[derive(SystemSet, Debug, Clone, PartialEq, Eq, Hash)]
pub struct Hands;
impl Building {
    pub fn chosen(&self) -> Option<&Arc<str>> { self.chosen.as_ref() }
    pub fn all(&self) -> Vec<Arc<str>> { self.chosen.iter().chain(&self.also).cloned().collect() }
    /// Something else has the pointer.
    pub fn let_go(&mut self) { (self.press, self.put) = (None, None) }
    /// Something is being dragged to another place.
    pub fn drags(&self) -> bool { self.press.as_ref().is_some_and(|p| p.went && p.holds.is_some()) }
    /// To the right as it is seen, along the ground.
    pub fn right(&self) -> Vector { Vector::new(self.way.sin(), -self.way.cos(), 0.0) }
}

pub fn plugin(app: &mut App) {
    app.init_resource::<Building>().add_systems(Update, ((hold, carry, look_round).chain().in_set(Do::Keys).in_set(Hands), (stand_at, show_mark).chain().in_set(Do::Show)).run_if(|b: Res<Building>| b.on));
    let mut lines = app.world_mut().resource_mut::<GizmoConfigStore>();
    let (how, _) = lines.config_mut::<DefaultGizmoConfigGroup>();
    (how.line.width, how.depth_bias) = (2.5, -1.0);
}

pub fn turn(world: &mut World, on: bool) {
    let pack = world.resource::<Playing>().0.clone();
    let start = pack.game.clone();
    let mut b = world.resource_mut::<Building>();
    if on && b.far == 0.0 { (b.about, b.way, b.down, b.far) = (Vector::from(start.start), start.facing.to_radians(), 0.5, (start.camera.back * 2.6).max(4.0)) }
    (b.on, b.press) = (on, None);
    if on && start.flat.is_some() { square_on(world, &pack) }
}
/// A flat game is looked at straight on, from where one is in it.
fn square_on(world: &mut World, pack: &Pack) {
    let mut b = world.resource_mut::<Building>();
    (b.about, b.way, b.down, b.far) = (crate::camera::over_sheet(pack, Vector::from(pack.game.start), 1.6), std::f64::consts::FRAC_PI_2, 0.0, pack.game.camera.back * 1.15);
}

/// Another level is looked at from where one starts in it.
pub fn go_to_start(world: &mut World) {
    let pack = world.resource::<Playing>().0.clone();
    let game = &pack.game;
    let mut b = world.resource_mut::<Building>();
    (b.about, b.way, b.chosen, b.press) = (Vector::from(game.start), game.facing.to_radians(), None, None);
    b.also.clear();
    b.far = (game.camera.back * 2.6).max(4.0);
    if game.flat.is_some() { square_on(world, &pack) }
}
/// The level as one sees it who begins it: how it is seen was changed, and that shows.
pub fn as_seen(world: &mut World) {
    let pack = world.resource::<Playing>().0.clone();
    let (from, way, down) = crate::camera::first(&pack);
    let game = &pack.game;
    let far = game.camera.back.max(4.0);
    let mut b = world.resource_mut::<Building>();
    (b.about, b.way, b.down, b.far) = (from + crate::camera::looks(way, down) * far, way, down, far);
}
/// All of the level at once. What stands for its looks alone (clouds, far islands) may fall outside.
pub fn over(world: &mut World) {
    let Playing(pack) = world.resource::<Playing>().clone();
    let start = Vector::from(pack.game.start);
    if let (Some(flat), Some((low, high))) = (pack.game.flat, pack.painted.ends()) {
        let at = |x: i32, z: i32| Vector::new(f64::from(x), 0.0, f64::from(z)) * flat.square;
        let (low, high) = (at(low.0, low.1), at(high.0 + 1, high.1 + 1));
        let tall = ((high.x - low.x) / 1.6).max(high.z - low.z + 4.0) * 1.08;
        let mut b = world.resource_mut::<Building>();
        (b.about, b.far) = ((low + high) * 0.5, (tall / 2.0 / (pack.game.camera.wide.to_radians() / 2.0).tan()).min(600.0));
        return;
    }
    // Where the rules are about something, and where somebody moves by themselves, is where one goes.
    let about: Vec<&str> = pack.rules.iter().filter_map(|r| match &r.when { play_world::files::When::Touches { what, .. } => Some(&**what), play_world::files::When::AllLit(k) => Some(&**k), _ => None }).collect();
    let (mut low, mut high) = (start, start);
    for t in pack.stands().filter(|t| about.contains(&&*t.kind) || pack.kind(&t.kind).is_some_and(|k| pack.kinds[k].mind.is_some())) { let at = Vector::from(t.at); (low, high) = (low.min(at), high.max(at)) }
    let wide = (high - low).length();
    let mut b = world.resource_mut::<Building>();
    (b.about, b.way, b.down, b.far) = ((low + high) * 0.5, pack.game.facing.to_radians(), 0.5, (wide * 0.9 + 7.0).min(600.0));
}

/// Another game is looked at from its own start.
pub fn forget(world: &mut World) {
    let on = std::mem::take(&mut *world.resource_mut::<Building>()).on;
    turn(world, on);
}

/// As the files have it: millimetres are enough.
pub fn rounded(at: Vector) -> [f64; 3] { [at.x, at.y, at.z].map(|v| (v * 1000.0).round() / 1000.0 + 0.0) }

pub fn choose(world: &mut World, id: Option<&str>, also: &[String], see: bool) {
    let at = id.and_then(|id| world.query::<(&Thing, &Place, &Size)>().iter(world).find(|(t, ..)| &*t.id == id).map(|(t, p, s)| (t.clone(), *p, s.0)));
    // Its middle, and from far enough that what is round it is seen too.
    let sight = at.and_then(|(t, p, size)| world.resource::<Kinds>().get(&t).map(|d| {
        let middle = (d.low + d.high) * 0.5;
        // One that looks about is seen with most of what it sees.
        let sees = world.resource::<Playing>().0.kinds[t.kind].mind.as_ref().map_or(0.0, |m| m.sees);
        (p.at + p.turn * Vector::new(f64::from(middle.x), f64::from(middle.y), f64::from(middle.z)) * size, (f64::from((d.high - d.low).length()) * size).max(sees))
    }));
    let to = sight.filter(|_| see).map(|(middle, wide)| { let far = (wide * 2.6).clamp(6.0, 400.0); (middle, far, clear_way(world, id, middle, far)) });
    let mut b = world.resource_mut::<Building>();
    b.chosen = id.map(Into::into);
    b.also = also.iter().filter(|a| Some(a.as_str()) != id).map(|a| a.as_str().into()).collect();
    if let Some((middle, far, way)) = to { (b.about, b.far, b.way) = (middle, far, way) }
}

/// Where the middle of the picture is: on what is seen there, or on the level of the ground.
pub fn say_place(world: &mut World) {
    let (about, way, down, far) = { let b = world.resource::<Building>(); (b.about, b.way, b.down, b.far) };
    let mut at = about;
    if world.resource::<Playing>().0.game.flat.is_none() {
        let look = crate::camera::looks(way, down);
        let from = about - look * far;
        let mut state = bevy::ecs::system::SystemState::<(Things, Res<Kinds>)>::new(world);
        let hit = state.get(world).ok().and_then(|(things, kinds)| nearest(&things, &kinds, from, look, &|_, _, _| true)).map(|(_, far, _)| far);
        // Looked at from so far or so flat that nothing is there, it is what the camera goes round.
        let level = (look.z < -1e-3).then(|| -from.z / look.z).filter(|to| (0.0..far * 3.0).contains(to));
        if let Some(to) = hit.filter(|to| *to < far * 3.0).or(level) { at = from + look * to }
    }
    say(&json!({ "place": { "at": rounded(at), "way": way.to_degrees().round() } }));
}

/// The way to look at a place from so far off with nothing before it: the nearest to how the camera looks now.
fn clear_way(world: &mut World, id: Option<&str>, middle: Vector, far: f64) -> f64 {
    let (way, down) = { let b = world.resource::<Building>(); (b.way, b.down) };
    if world.resource::<Playing>().0.game.flat.is_some() { return way }
    let player = world.query_filtered::<&Place, With<Player>>().iter(world).next().map(|p| p.at);
    let mut state = bevy::ecs::system::SystemState::<(Things, Res<Kinds>)>::new(world);
    let Ok((things, kinds)) = state.get(world) else { return way };
    let own = things.iter().find(|(_, t, ..)| id == Some(&*t.id)).map(|(e, ..)| e);
    [0.0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1, 2.8].into_iter().map(|by| way + by).find(|way| {
        let look = crate::camera::looks(*way, down);
        let from = middle - look * far;
        // Who is played is no thing of the game's squares, and stands about so high and wide.
        let stands = player.is_some_and(|at| [0.4, 1.2].iter().any(|up| { let to = at + Vector::new(0.0, 0.0, *up) - from; let along = to.dot(look); along < far && (to - look * along).length() < 1.4 }));
        !stands && nearest(&things, &kinds, from, look, &|e, _, _| Some(e) != own).is_none_or(|(_, at, _)| at > far)
    }).unwrap_or(way)
}

/// The pointer's line into the game, z up: where from, and which way.
pub fn line(window: &Window, camera: (&Camera, &GlobalTransform), origin: Origin) -> Option<(Vector, Vector)> {
    let ray = camera.0.viewport_to_world(camera.1, window.cursor_position()?).ok()?;
    let up = |v: Vec3| Vector::new(f64::from(v.x), f64::from(-v.z), f64::from(v.y));
    Some((up(ray.origin) + origin.0, up(*ray.direction)))
}

/// How far along a line it meets a triangle, and which way that faces.
fn meets(from: Vec3, way: Vec3, [a, b, c]: [Vec3; 3]) -> Option<(f32, Vec3)> {
    let (u, v) = (b - a, c - a);
    let p = way.cross(v);
    let d = u.dot(p);
    if d.abs() < 1e-9 { return None }
    let t = from - a;
    let x = t.dot(p) / d;
    let q = t.cross(u);
    let y = way.dot(q) / d;
    let far = v.dot(q) / d;
    (x >= 0.0 && y >= 0.0 && x + y <= 1.0 && far > 1e-3).then(|| (far, u.cross(v).normalize_or_zero()))
}
/// Whether a line comes into a box at all.
fn enters(from: Vec3, way: Vec3, low: Vec3, high: Vec3) -> bool {
    let (a, b) = ((low - from) / way, (high - from) / way);
    a.min(b).max_element().max(0.0) <= a.max(b).min_element()
}

pub type Things<'w, 's> = Query<'w, 's, (Entity, &'static Thing, &'static Place, &'static Size)>;
/// The nearest thing on a line, of those that count: how far, and which way it faces there.
pub fn nearest(things: &Things, kinds: &Kinds, from: Vector, way: Vector, counts: &dyn Fn(Entity, &Thing, f64) -> bool) -> Option<(Entity, f64, Vector)> {
    let mut best: Option<(Entity, f64, Vector)> = None;
    for (e, thing, place, size) in things {
        if !counts(e, thing, size.0) { continue }
        let Some(drawn) = kinds.get(thing) else { continue };
        // In the thing's own numbers, where its shape is.
        let back = place.turn.inverse();
        let own = |v: Vector| { let v = back * v; Vec3::new(v.x as f32, v.y as f32, v.z as f32) };
        let (f, w) = (own(from - place.at) / size.0 as f32, own(way));
        if !enters(f, w, drawn.low, drawn.high) { continue }
        for side in &drawn.shape.sides {
            let Some((far, out)) = meets(f, w, side.map(|i| drawn.shape.at[i as usize])) else { continue };
            let far = f64::from(far) * size.0;
            if best.as_ref().is_none_or(|b| far < b.1) { best = Some((e, far, place.turn * Vector::new(f64::from(out.x), f64::from(out.y), f64::from(out.z)))) }
        }
    }
    best
}

/// Presses, drags and lets go: what is chosen, and where a thing that is dragged goes.
fn hold(playing: Res<Playing>, paint: Res<crate::paint::Paint>, depths: Res<crate::flat::Depths>, mut b: ResMut<Building>, brush: Res<Brush>, handles: Res<crate::creature::Held>, (grips, holds, pulls, sun): (Res<crate::grips::Grips>, Res<crate::holds::Holding>, Res<crate::pulls::Pulls>, Res<crate::skies::Dragged>), mouse: Res<ButtonInput<MouseButton>>, keys: Res<ButtonInput<KeyCode>>, kinds: Res<Kinds>, origin: Res<Origin>, windows: Query<&Window, With<PrimaryWindow>>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, things: Things, you: Query<&Place, With<Player>>, figure: Res<play_world::flat::Figure>) {
    let (Ok(window), Ok(camera)) = (windows.single(), cameras.single()) else { return };
    // A handle on the ground is dragged, and nothing else.
    if handles.by.is_some() || grips.held() || holds.held() || pulls.held() || sun.held() || brush.on() || paint.on() || depths.part > 0.0 { (b.press, b.put) = (None, None); return }
    let (cursor, ray) = (window.cursor_position(), line(window, camera, *origin));
    if mouse.just_pressed(MouseButton::Left) && let (Some(at), Some((from, way))) = (cursor, ray) {
        let hit = nearest(&things, &kinds, from, way, &|_, _, _| true);
        // Only what is already chosen is dragged, so that looking round never moves the ground.
        let holds = hit.and_then(|(e, far, _)| { let (_, t, p, _) = things.get(e).ok()?; (b.chosen.as_ref() == Some(&t.id) || b.also.contains(&t.id)).then(|| (e, p.at - (from + way * far))) });
        let more = keys.any_pressed([KeyCode::ShiftLeft, KeyCode::ShiftRight, KeyCode::ControlLeft, KeyCode::ControlRight, KeyCode::SuperLeft, KeyCode::SuperRight]);
        b.press = Some(Press { at, went: false, more, holds, on: hit.map(|h| h.0) });
    }
    if let (Some(press), Some(at)) = (&mut b.press, cursor) { press.went |= press.at.distance(at) > DRAG }
    // The one you play is no thing of the game's squares: a line up its middle, and how near the pointer's comes to it.
    let at_you = playing.0.game.flat.is_none() && mouse.just_released(MouseButton::Left) && ray.zip(you.iter().next()).is_some_and(|((from, way), p)| {
        let before = nearest(&things, &kinds, from, way, &|_, _, _| true).map_or(f64::INFINITY, |h| h.1);
        (1..8).any(|i| { let to = p.at + Vector::Z * (figure.tall * f64::from(i) / 8.0) - from; let along = to.dot(way); along > 0.0 && along < before + 0.2 && (to - way * along).length() < figure.wide + 0.1 })
    });
    // The right button pressed and let go in one place asks what can be done there.
    if mouse.just_pressed(MouseButton::Right) { b.asks = cursor }
    if b.asks.zip(cursor).is_some_and(|(a, c)| a.distance(c) > DRAG) { b.asks = None }
    if mouse.just_released(MouseButton::Right) && let (Some(at), Some((from, way))) = (b.asks.take(), ray) {
        let hit = nearest(&things, &kinds, from, way, &|_, _, _| true);
        let on = hit.and_then(|(e, ..)| things.get(e).ok()).map(|(_, t, ..)| t.id.clone());
        let ground = hit.map(|(_, far, _)| from + way * far).or_else(|| { let far = -from.z / way.z; (way.z < -1e-3 && far < 2000.0).then(|| from + way * far) });
        say(&json!({ "menu": { "at": [at.x, at.y], "id": on.as_deref(), "place": ground.map(rounded), "way": b.way.to_degrees().round() } }));
    }
    if mouse.just_released(MouseButton::Left) && let Some(press) = b.press.take() {
        if press.went {
            if let Some((_, t, p, _)) = press.holds.and_then(|(e, _)| things.get(e).ok()) {
                if b.also.is_empty() { say(&json!({ "moved": { "id": &*t.id, "at": rounded(p.at) } })) } else {
                    let all = b.all();
                    say(&json!({ "placed": things.iter().filter(|(_, t, ..)| all.contains(&t.id)).map(|(_, t, p, _)| json!({ "id": &*t.id, "at": rounded(p.at) })).collect::<Vec<_>>() }));
                }
            }
        } else {
            let on = press.on.filter(|_| !at_you).and_then(|e| things.get(e).ok()).map(|(_, t, ..)| t.id.clone());
            if press.more && b.chosen.is_some() {
                if let Some(on) = on {
                    let mut all = b.all();
                    if let Some(n) = all.iter().position(|a| *a == on) { all.remove(n); } else { all.insert(0, on) }
                    b.chosen = all.first().cloned();
                    b.also = all.into_iter().skip(1).collect();
                }
            } else { b.chosen = on; b.also.clear() }
            say(&json!({ "chosen": b.chosen.as_deref(), "also": b.also.iter().map(|a| &**a).collect::<Vec<_>>() }));
            if at_you { say(&json!({ "you": true })) }
            // In a flat game the one you play is a drawing like the others, and has a card.
            if playing.0.game.flat.is_some() && b.chosen.is_none() && let (Some((from, way)), Ok(p)) = (ray, you.single()) {
                let to = from + way * ((p.at.y - from.y) / way.y) - p.at;
                if to.x.abs() < figure.wide * 2.0 && (0.0..figure.tall * 1.1).contains(&to.z) { say(&json!({ "you": true })) }
            }
        }
    }
    b.put = None;
    if let (Some(Press { went: true, holds: Some((e, off)), .. }), Some((from, way))) = (&b.press, ray) && let Ok((_, _, place, _)) = things.get(*e) {
        // On what is under the pointer, when that is ground to stand on; or along at the height it has.
        let level = |z: f64| { let far = (z - from.z) / way.z; (way.z < -1e-3 && far > 0.0 && far < 2000.0).then(|| from + way * far) };
        let to = if let Some(flat) = playing.0.game.flat {
            // Along its own sheet, to the nearest half square; with Ctrl or Alt just where it is put.
            let far = (place.at.y - from.y) / way.y;
            let to = from + way * far + *off;
            let round = |v: f64| if keys.any_pressed([KeyCode::ControlLeft, KeyCode::ControlRight, KeyCode::AltLeft, KeyCode::AltRight]) { v } else { (v / flat.square * 2.0).round() / 2.0 * flat.square };
            Some(Vector::new(round(to.x), place.at.y, round(to.z)))
        } else { 
            let all = b.all();
            let to = match nearest(&things, &kinds, from, way, &|x, t, _| x != *e && !all.contains(&t.id)) {
                Some((_, far, out)) if out.z > 0.7 => Some(from + way * far),
                _ => level(place.at.z - off.z).map(|p| Vector::new(p.x + off.x, p.y + off.y, place.at.z)),
            };
            // On the squares of the grid; with Ctrl it is the other way about.
            let steps = (b.snap > 0.0) != keys.any_pressed([KeyCode::ControlLeft, KeyCode::ControlRight, KeyCode::SuperLeft, KeyCode::SuperRight]);
            let grid = if b.snap > 0.0 { b.snap } else { 0.5 };
            to.map(|p| if steps { Vector::new((p.x / grid).round() * grid, (p.y / grid).round() * grid, p.z) } else { p })
        };
        b.put = to.map(|to| (*e, to));
    }
}

fn carry(b: Res<Building>, origin: Res<Origin>, mut things: Query<(&Thing, &mut Place, &mut Transform, &Size, Option<&mut Was>)>) {
    let Some((e, to)) = b.put else { return };
    let Ok(by) = things.get(e).map(|t| to - t.1.at) else { return };
    let all = b.all();
    for (_, mut place, mut seen, size, was) in things.iter_mut().filter(|(t, ..)| all.contains(&t.id)) {
        place.at += by;
        if let Some(mut was) = was { was.0 = *place }
        *seen = placed(&place, *origin).with_scale(Vec3::splat(size.0 as f32));
    }
}

fn look_round(playing: Res<Playing>, windows: Query<&Window, With<PrimaryWindow>>, paint: Res<crate::paint::Paint>, depths: Res<crate::flat::Depths>, mut b: ResMut<Building>, brush: Res<Brush>, (handles, grips, held, pulls, sun): (Res<crate::creature::Held>, Res<crate::grips::Grips>, Res<crate::holds::Holding>, Res<crate::pulls::Pulls>, Res<crate::skies::Dragged>), time: Res<Time>, mouse: Res<ButtonInput<MouseButton>>, keys: Res<ButtonInput<KeyCode>>, moved: Res<AccumulatedMouseMotion>, wheel: Res<AccumulatedMouseScroll>) {
    let along = mouse.any_pressed([MouseButton::Right, MouseButton::Middle]) || (mouse.pressed(MouseButton::Left) && keys.any_pressed([KeyCode::ShiftLeft, KeyCode::ShiftRight]));
    let holds = brush.works() || handles.by.is_some() || grips.held() || held.held() || pulls.held() || sun.held() || b.press.as_ref().is_some_and(|p| p.holds.is_some());
    let by = moved.delta;
    let (ahead, right) = (Vector::new(b.way.cos(), b.way.sin(), 0.0), Vector::new(b.way.sin(), -b.way.cos(), 0.0));
    if playing.0.game.flat.is_some() {
        // It is gone along, and never round: what was under the pointer stays there.
        let drags = along || (mouse.pressed(MouseButton::Left) && !holds && !paint.on());
        if drags && depths.part == 0.0 && let Ok(window) = windows.single() {
            let much = b.far * (playing.0.game.camera.wide.to_radians() / 2.0).tan() * 2.0 / f64::from(window.height().max(1.0));
            b.about += Vector::new(-f64::from(by.x), 0.0, f64::from(by.y)) * much;
        }
    } else if along {
        let much = b.far * 0.0014;
        b.about = b.about - right * (f64::from(by.x) * much) + ahead * (f64::from(by.y) * much);
    } else if mouse.pressed(MouseButton::Left) && !holds {
        b.way -= f64::from(by.x) * 0.006;
        b.down = (b.down + f64::from(by.y) * 0.006).clamp(-0.2, 1.55);
    }
    // A wheel says how many lines, a touchpad how many points.
    let zooms = !brush.over() || keys.any_pressed([KeyCode::ControlLeft, KeyCode::ControlRight, KeyCode::SuperLeft, KeyCode::SuperRight]);
    let turned = f64::from(u8::from(zooms)) * f64::from(wheel.delta.y) * if wheel.unit == MouseScrollUnit::Line { 0.12 } else { 0.0016 };
    b.far = (b.far * (-turned).exp()).clamp(1.0, 2000.0);
    let one = |a: KeyCode, b: KeyCode| f64::from(u8::from(keys.any_pressed([a, b])));
    if keys.any_pressed([KeyCode::ControlLeft, KeyCode::ControlRight, KeyCode::SuperLeft, KeyCode::SuperRight]) { return }
    let much = b.far * time.delta_secs_f64() * 0.8;
    if depths.part > 0.0 { return }
    let ahead = if playing.0.game.flat.is_some() { Vector::Z } else { ahead };
    b.about = b.about + ahead * ((one(KeyCode::KeyW, KeyCode::ArrowUp) - one(KeyCode::KeyS, KeyCode::ArrowDown)) * much) + right * ((one(KeyCode::KeyD, KeyCode::ArrowRight) - one(KeyCode::KeyA, KeyCode::ArrowLeft)) * much);
}

fn stand_at(depths: Res<crate::flat::Depths>, b: Res<Building>, origin: Res<Origin>, mut camera: Query<&mut Transform, With<crate::camera::Sees>>) {
    let Ok(mut camera) = camera.single_mut() else { return };
    // From aside the sheets of a flat game are seen one behind the other, from further off.
    let t = f64::from(depths.part); let t = t * t * (3.0 - 2.0 * t);
    let look = crate::camera::looks(b.way + 0.82 * t, b.down + 0.16 * t);
    let from = b.about + Vector::new(0.0, b.far * 0.35, 0.0) * t - look * (b.far * (1.0 + 1.1 * t)) - origin.0;
    let small = |v: Vector| gl(Vec3::new(v.x as f32, v.y as f32, v.z as f32));
    *camera = Transform::from_translation(small(from)).looking_to(small(look), Vec3::Y);
}

/// The edges of a box round what is chosen, seen through whatever stands before it.
fn show_mark(b: Res<Building>, brush: Res<Brush>, kinds: Res<Kinds>, origin: Res<Origin>, things: Things, mut lines: Gizmos) {
    if brush.on() { return }
    for (_, t, place, size) in things.iter().filter(|(_, t, ..)| b.chosen.as_ref() == Some(&t.id) || b.also.contains(&t.id)) {
    let (Some(drawn), size) = (kinds.get(t), size.0 as f32) else { continue };
    let there = placed(place, *origin);
    let (middle, wide) = (gl((drawn.low + drawn.high) * 0.5 * size), (drawn.high - drawn.low) * size + Vec3::splat(0.06));
    lines.cube(Transform { translation: there.translation + there.rotation * middle, rotation: there.rotation, scale: Vec3::new(wide.x, wide.z, wide.y) }, Color::linear_rgb(3.0, 3.0, 3.0).with_alpha(if b.chosen.as_ref() == Some(&t.id) { 1.0 } else { 0.6 }));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_line_meets_a_triangle_where_it_is() {
        let floor = [Vec3::ZERO, Vec3::X, Vec3::Y];
        let hit = meets(Vec3::new(0.2, 0.2, 3.0), Vec3::NEG_Z, floor).expect("it is under");
        assert!((hit.0 - 3.0).abs() < 1e-5 && hit.1 == Vec3::Z);
        assert!(meets(Vec3::new(0.8, 0.8, 3.0), Vec3::NEG_Z, floor).is_none() && meets(Vec3::new(0.2, 0.2, 3.0), Vec3::Z, floor).is_none());
        assert!(enters(Vec3::new(0.0, 0.0, 5.0), Vec3::NEG_Z, Vec3::splat(-1.0), Vec3::ONE) && !enters(Vec3::new(0.0, 0.0, 5.0), Vec3::Z, Vec3::splat(-1.0), Vec3::ONE));
    }
}
