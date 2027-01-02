//! What was made by rule is pulled at while building: a dot on its top, its end and its side, each for what its maker sets
//! there. The thing is made again as it is pulled, by whoever has its files: here it is only said.
use crate::build::{Building, line};
use crate::creature::on_screen;
use crate::gl;
use crate::live::say;
use crate::show::{Do, Kinds, Origin};
use bevy::prelude::*;
use bevy::window::PrimaryWindow;
use play_world::make::{Maker, makers};
use play_world::{Place, Playing, Size, Thing, Vector};
use serde_json::json;
use std::sync::Arc;

const TAKES: f32 = 15.0;
const LINE: Color = Color::linear_rgb(3.0, 3.0, 3.0);
/// How often what is pulled is made again, in seconds.
const EVERY: f32 = 0.08;

#[derive(Clone, Copy, Debug, PartialEq)]
enum By { High, Long, Wide }
#[derive(Clone)]
struct At { id: Arc<str>, place: Place, size: f64, low: Vector, high: Vector, maker: &'static Maker }
impl At {
    fn sets(&self, by: By) -> Option<&'static str> { match by { By::High => self.maker.high.as_deref(), By::Long => self.maker.long.as_deref(), By::Wide => self.maker.wide.as_deref() } }
    /// Where the dot is, and which way it is pulled.
    fn dot(&self, by: By) -> (Vector, Vector) {
        let z = (self.low.z + self.high.z) * 0.5;
        let (own, way) = match by { By::High => (Vector::new(0.0, 0.0, self.high.z), Vector::Z), By::Long => (Vector::new(self.high.x, 0.0, z), Vector::X), By::Wide => (Vector::new(0.0, self.low.y, z), Vector::NEG_Y) };
        (self.place.at + self.place.turn * (own * self.size), self.place.turn * way)
    }
}
#[derive(Resource, Default)]
pub struct Pulls { at: Option<At>, by: Option<By>, over: Option<By>, /** What it was, and how far along its way it was taken hold of. */ from: (f64, f64), to: f64, rests: f32 }
impl Pulls { pub fn held(&self) -> bool { self.by.is_some() || self.over.is_some() } }

pub fn plugin(app: &mut App) {
    app.init_resource::<Pulls>().add_systems(Update, (find, take).chain().in_set(crate::holds::Takes).in_set(Do::Keys).before(crate::build::Hands).run_if(|b: Res<Building>, sun: Res<crate::skies::Dragged>| b.on && !sun.held()))
        .add_systems(Update, draw.in_set(Do::Show).run_if(|b: Res<Building>| b.on));
}

fn find(b: Res<Building>, mut pulls: ResMut<Pulls>, playing: Res<Playing>, kinds: Res<Kinds>, brush: Res<crate::brush::Brush>, paint: Res<crate::paint::Paint>, things: Query<(&Thing, &Place, &Size)>) {
    let now = b.chosen().filter(|_| !brush.on() && !paint.on() && b.all().len() == 1).and_then(|id| things.iter().find(|(t, ..)| t.id == *id)).and_then(|(t, p, s)| {
        let (d, recipe) = (kinds.get(t)?, playing.0.kinds[t.kind].look.made.as_ref()?);
        let maker = makers().iter().find(|m| m.id == recipe.what)?;
        Some(At { id: t.id.clone(), place: *p, size: s.0.max(0.01), low: Vector::from([d.low.x, d.low.y, d.low.z].map(f64::from)), high: Vector::from([d.high.x, d.high.y, d.high.z].map(f64::from)), maker })
    });
    // While it is pulled it is made again and again, and is gone for a moment each time.
    if now.is_some() || pulls.by.is_none() { pulls.at = now }
    if pulls.at.is_none() { pulls.over = None }
}

/// How far along a line from `at` the pointer's own line comes nearest to it.
fn along(at: Vector, on: Vector, from: Vector, way: Vector) -> Option<f64> {
    let (b, gap) = (on.dot(way), at - from);
    let less = 1.0 - b * b;
    (less > 1e-4).then(|| (b * way.dot(gap) - on.dot(gap)) / less)
}

fn take(mut b: ResMut<Building>, mut pulls: ResMut<Pulls>, playing: Res<Playing>, time: Res<Time>, mouse: Res<ButtonInput<MouseButton>>, origin: Res<Origin>, windows: Query<&Window, With<PrimaryWindow>>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, things: Query<&Thing>) {
    let Some(at) = pulls.at.clone() else { return };
    let (Ok(window), Ok(camera)) = (windows.single(), cameras.single()) else { pulls.by = None; return };
    let (Some(cursor), Some((from, way))) = (window.cursor_position(), line(window, camera, *origin)) else { return };
    if pulls.by.is_none() && (!mouse.pressed(MouseButton::Left) || mouse.just_pressed(MouseButton::Left)) {
        pulls.over = [By::High, By::Long, By::Wide].into_iter().filter(|by| at.sets(*by).is_some()).filter_map(|by| Some((by, on_screen(at.dot(by).0, *origin, camera)?.distance(cursor)))).filter(|(_, far)| *far < TAKES).min_by(|a, b| a.1.total_cmp(&b.1)).map(|(by, _)| by);
    }
    let set = |by: By| at.sets(by).and_then(|id| at.maker.set.iter().find(|s| s.id == id));
    // From its foot, or its middle: where it is pulled from does not move as it grows.
    let far = |by: By| along(at.place.at, at.dot(by).1, from, way);
    if mouse.just_pressed(MouseButton::Left) && let Some(by) = pulls.over && let (Some(s), Some(p)) = (set(by), far(by)) {
        let now = things.iter().find(|t| t.id == at.id).and_then(|t| playing.0.kinds[t.kind].look.made.as_ref()).and_then(|r| r.set.get(&s.id).copied()).unwrap_or(s.is);
        (pulls.by, pulls.from, pulls.to, pulls.rests) = (Some(by), (now, p), now, 0.0);
    }
    let Some(by) = pulls.by else { return };
    b.let_go();
    let Some(s) = set(by) else { pulls.by = None; return };
    pulls.rests -= time.delta_secs();
    let done = !mouse.pressed(MouseButton::Left);
    let to = far(by).map_or(pulls.to, |p| { let more = (p - pulls.from.1) / at.size * if by == By::High { 1.0 } else { 2.0 }; ((pulls.from.0 + more).clamp(s.from, s.to) * 100.0).round() / 100.0 });
    if done || (pulls.rests <= 0.0 && (to - pulls.to).abs() > 1e-6) {
        say(&json!({ "pulled": { "id": &*at.id, "set": s.id, "to": to, "done": done } }));
        (pulls.to, pulls.rests) = (to, EVERY);
    }
    if done { (pulls.by, pulls.over) = (None, None) }
}

fn draw(pulls: Res<Pulls>, b: Res<Building>, origin: Res<Origin>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, mut lines: Gizmos) {
    let (Some(at), Ok(camera)) = (&pulls.at, cameras.single()) else { return };
    if b.drags() { return }
    let face = Quat::from_mat3a(&camera.1.affine().matrix3);
    for by in [By::High, By::Long, By::Wide] {
        if at.sets(by).is_none() { continue }
        let p = at.dot(by).0;
        let (Some(x), Some(y)) = (on_screen(p, *origin, camera), on_screen(p + b.right(), *origin, camera)) else { continue };
        let strong = pulls.by == Some(by) || pulls.by.is_none() && pulls.over == Some(by);
        let (v, wide) = (p - origin.0, if strong { 9.0 } else { 7.0 } / x.distance(y).max(1.0));
        let small = gl(Vec3::new(v.x as f32, v.y as f32, v.z as f32));
        for i in 1..=6 { lines.circle(Isometry3d::new(small, face), wide * i as f32 / 6.0, LINE).resolution(20); }
    }
}
