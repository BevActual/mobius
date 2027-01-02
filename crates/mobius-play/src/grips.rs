//! What is chosen while building is turned, sized and lifted by its handles: the ring round its foot with a dot where its
//! front is, a square across from it, and an arrow over it. All that is chosen goes along. What came of it is only said.
use crate::build::{Building, line, rounded};
use crate::creature::on_screen;
use crate::gl;
use crate::live::say;
use crate::show::{Do, Kinds, Origin, placed};
use bevy::prelude::*;
use bevy::window::PrimaryWindow;
use play_world::{Place, Playing, Size, Thing, Vector, Was};
use serde_json::json;
use std::sync::Arc;

/// How near a handle the pointer takes hold of it, in points.
const TAKES: f32 = 15.0;
/// How far out they stand, in points: apart on a coin, and within reach on an island.
const OUT: std::ops::RangeInclusive<f64> = 46.0..=230.0;
// Over white, since what is drawn is brought down to what a screen can show.
const LINE: Color = Color::linear_rgb(3.0, 3.0, 3.0);

#[derive(Clone, Copy, Debug, PartialEq)]
enum By { Turn, Size, Lift }
/// What is held, and how everything that goes along with it was when it was taken hold of.
#[derive(Resource, Default)]
pub struct Grips { at: Option<Shape>, by: Option<By>, over: Option<By>, was: Vec<(Arc<str>, Place, f64)>, from: Vector, much: f64 }
impl Grips { pub fn held(&self) -> bool { self.by.is_some() } }
/// Where the handles of what is chosen are.
#[derive(Clone, Copy)]
struct Shape { middle: Vector, wide: f64, tall: f64, way: f64 }
impl Shape {
    fn to(&self, way: f64) -> Vector { Vector::new(way.cos(), way.sin(), 0.0) * self.wide }
    fn place(&self, by: By) -> Vector {
        self.middle + match by { By::Turn => self.to(self.way), By::Size => self.to(self.way + std::f64::consts::PI), By::Lift => Vector::Z * self.tall }
    }
}

pub fn plugin(app: &mut App) {
    app.init_resource::<Grips>().add_systems(Update, (find, take).chain().in_set(Do::Keys).before(crate::build::Hands).after(crate::holds::Takes).run_if(|b: Res<Building>, sun: Res<crate::skies::Dragged>| b.on && !sun.held()))
        .add_systems(Update, draw.in_set(Do::Show).run_if(|b: Res<Building>| b.on));
}

fn find(b: Res<Building>, mut grips: ResMut<Grips>, playing: Res<Playing>, kinds: Res<Kinds>, origin: Res<Origin>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, brush: Res<crate::brush::Brush>, paint: Res<crate::paint::Paint>, things: Query<(&Thing, &Place, &Size)>) {
    if grips.held() { return }
    grips.at = b.chosen().filter(|_| !brush.on() && !paint.on() && playing.0.game.flat.is_none()).and_then(|id| things.iter().find(|(t, ..)| t.id == *id)).and_then(|(t, p, s)| {
        let d = kinds.get(t)?;
        let front = p.turn * Vector::X;
        let wide = f64::from([d.low.x, d.low.y, d.high.x, d.high.y].into_iter().fold(0.0f32, |a, v| a.max(v.abs()))) * s.0;
        let point = cameras.single().ok().and_then(|c| Some(1.0 / f64::from(on_screen(p.at, *origin, c)?.distance(on_screen(p.at + b.right(), *origin, c)?)).max(0.01)));
        let out = |far: f64| point.map_or(far, |m| far.clamp(OUT.start() * m, OUT.end() * m));
        Some(Shape { middle: p.at, wide: out(wide.max(0.3) * 1.15 + 0.25), tall: out(f64::from(d.high.z) * s.0 + 0.55), way: front.y.atan2(front.x) })
    });
}

fn round_to(v: f64, step: f64) -> f64 { (v / step).round() * step }

fn take(mut b: ResMut<Building>, mut grips: ResMut<Grips>, (holds, pulls): (Res<crate::holds::Holding>, Res<crate::pulls::Pulls>), mouse: Res<ButtonInput<MouseButton>>, keys: Res<ButtonInput<KeyCode>>, playing: Res<Playing>, origin: Res<Origin>, windows: Query<&Window, With<PrimaryWindow>>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, mut things: Query<(&Thing, &mut Place, &mut Size, &mut Transform, Option<&mut Was>)>) {
    let (Some(at), Ok(window), Ok(camera)) = (grips.at, windows.single(), cameras.single()) else { grips.by = None; return };
    let (Some(cursor), Some((from, way))) = (window.cursor_position(), line(window, camera, *origin)) else { return };
    if grips.by.is_none() { grips.over = [By::Turn, By::Size, By::Lift].into_iter().filter_map(|by| Some((by, on_screen(at.place(by), *origin, camera)?.distance(cursor)))).filter(|(_, far)| *far < TAKES).min_by(|a, b| a.1.total_cmp(&b.1)).map(|(by, _)| by) }
    // Where the pointer is on the level of its foot, or along the line straight up from it.
    let point = |by: By| -> Option<Vector> {
        if by == By::Lift {
            // The nearest place on that line to the pointer's own.
            let side = way.cross(Vector::Z);
            let flat = side.length_squared();
            if flat < 1e-6 { return None }
            let gap = at.middle - from;
            Some(at.middle + Vector::Z * gap.cross(way).dot(Vector::Z.cross(way)).mul_add(-1.0 / flat, 0.0))
        } else {
            let far = (at.middle.z - from.z) / way.z;
            (way.z.abs() > 1e-3 && far > 0.0 && far < 3000.0).then(|| from + way * far)
        }
    };
    // A handle of what holds it lies over these.
    if (holds.held() || pulls.held()) && grips.by.is_none() { grips.over = None; return }
    if mouse.just_pressed(MouseButton::Left) && let Some(by) = grips.over && let Some(p) = point(by) {
        let all = b.all();
        (grips.by, grips.from, grips.much) = (Some(by), p, 0.0);
        grips.was = things.iter().filter(|(t, ..)| all.contains(&t.id)).map(|(t, p, s, ..)| (t.id.clone(), *p, s.0)).collect();
    }
    let Some(by) = grips.by else { return };
    b.let_go();
    let steps = (b.snap > 0.0) != keys.any_pressed([KeyCode::ControlLeft, KeyCode::ControlRight, KeyCode::SuperLeft, KeyCode::SuperRight]);
    let grid = if b.snap > 0.0 { b.snap } else { 0.5 };
    if let Some(p) = point(by) {
        let (a, c) = (grips.from - at.middle, p - at.middle);
        grips.much = match by {
            By::Turn => { let d = (a.x * c.y - a.y * c.x).atan2(a.x * c.x + a.y * c.y).to_degrees(); round_to(d, if steps { 15.0 } else { 1.0 }) }
            By::Size => { let d = (c.truncate().length() / a.truncate().length().max(0.01)).clamp(0.05, 20.0); round_to(d, if steps { 0.25 } else { 0.01 }).max(0.05) }
            By::Lift => round_to(c.z - a.z, if steps { grid } else { 0.01 }),
        };
    } else if grips.much == 0.0 && by == By::Size { grips.much = 1.0 }
    let much = grips.much;
    let other = |p: &Place, size: f64| -> (Place, f64) {
        let off = p.at - at.middle;
        match by {
            By::Turn => { let turn = play_world::physics::Rotation::from_rotation_z(much.to_radians()); (Place { at: at.middle + turn * off, turn: turn * p.turn }, size) }
            By::Size => (Place { at: at.middle + off * much, turn: p.turn }, (size * much).clamp(0.02, 50.0)),
            By::Lift => (Place { at: p.at + Vector::Z * much, turn: p.turn }, size),
        }
    };
    for (t, mut place, mut size, mut seen, was) in &mut things {
        let Some((_, p, s)) = grips.was.iter().find(|w| w.0 == t.id) else { continue };
        let (now, large) = other(p, *s);
        (*place, size.0) = (now, large);
        if let Some(mut was) = was { was.0 = now }
        *seen = placed(&now, *origin).with_scale(Vec3::splat(large as f32));
    }
    if by == By::Turn { let w = at.way; if let Some(s) = &mut grips.at { s.way = w } }
    if !mouse.pressed(MouseButton::Left) {
        if much != if by == By::Size { 1.0 } else { 0.0 } {
            let all: Vec<_> = grips.was.iter().map(|(id, p, s)| {
                let (now, large) = other(p, *s);
                let mut say = json!({ "id": &**id });
                if by != By::Turn || now.at.distance(p.at) > 1e-4 { say["at"] = json!(rounded(now.at)) }
                if by == By::Turn { let turn = playing.0.stands().find(|t| t.id == **id).map_or([0.0; 3], |t| t.turn); say["turn"] = json!([turn[0], turn[1], ((turn[2] + much + 540.0).rem_euclid(360.0) - 180.0).round()]) }
                if by == By::Size { say["size"] = json!((large * 100.0).round() / 100.0) }
                say
            }).collect();
            say(&json!({ "placed": all }));
        }
        grips.by = None;
    }
}

fn draw(grips: Res<Grips>, origin: Res<Origin>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, b: Res<Building>, mut lines: Gizmos) {
    let (Some(at), Ok(camera)) = (grips.at, cameras.single()) else { return };
    if b.drags() { return }
    let small = |v: Vector| { let v = v - origin.0; gl(Vec3::new(v.x as f32, v.y as f32, v.z as f32)) };
    let lift = Vector::Z * if grips.by == Some(By::Lift) { grips.much } else { 0.0 };
    let wide = at.wide * if grips.by == Some(By::Size) { grips.much } else { 1.0 };
    let way = at.way + if grips.by == Some(By::Turn) { grips.much.to_radians() } else { 0.0 };
    let foot = at.middle + lift + Vector::Z * 0.04;
    let strong = |by: By| grips.by == Some(by) || grips.by.is_none() && grips.over == Some(by);
    let colour = |by: By| LINE.with_alpha(if strong(by) { 1.0 } else { 0.62 });
    lines.circle(Isometry3d::new(small(foot), Quat::from_rotation_x(std::f32::consts::FRAC_PI_2)), wide as f32, colour(By::Turn)).resolution(72);
    // As large on the screen wherever it is.
    let sized = |p: Vector, points: f32| -> f32 { let right = b.right(); let (Some(x), Some(y)) = (on_screen(p, *origin, camera), on_screen(p + right, *origin, camera)) else { return 0.05 }; points / x.distance(y).max(1.0) };
    let knob = foot + Vector::new(way.cos(), way.sin(), 0.0) * wide;
    let face = Quat::from_mat3a(&camera.1.affine().matrix3);
    for i in 1..=6 { lines.circle(Isometry3d::new(small(knob), face), sized(knob, if strong(By::Turn) { 9.0 } else { 7.0 }) * i as f32 / 6.0, LINE).resolution(20); }
    let square = foot - Vector::new(way.cos(), way.sin(), 0.0) * wide;
    for i in 1..=6 { lines.rect(Isometry3d::new(small(square), face), Vec2::splat(sized(square, if strong(By::Size) { 17.0 } else { 13.0 }) * i as f32 / 6.0), LINE); }
    let top = at.middle + lift + Vector::Z * at.tall;
    let much = f64::from(sized(top, if strong(By::Lift) { 15.0 } else { 12.0 }));
    lines.line(small(top - Vector::Z * (at.tall * 0.5).min(0.45)), small(top), colour(By::Lift));
    let right = b.right() * (much * 0.55);
    for i in 0..=6 { let t = f64::from(i) / 6.0; lines.line(small(top + right * t), small(top + Vector::Z * much), LINE); lines.line(small(top - right * t), small(top + Vector::Z * much), LINE); }
}
