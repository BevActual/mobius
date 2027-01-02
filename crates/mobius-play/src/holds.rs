//! What holds the chosen thing, by its handles while building: a hinge is dragged to another edge and how far it opens by
//! the ends of its swing, and a rope by its end to what it hangs from. What came of it is only said.
use crate::build::{Building, Things, line, nearest, rounded};
use crate::creature::on_screen;
use crate::gl;
use crate::live::say;
use crate::show::{Do, Kinds, Origin, placed};
use bevy::prelude::*;
use bevy::window::PrimaryWindow;
use play_world::files::{HeldBy, Holds};
use play_world::held::Hung;
use play_world::{Place, Playing, Size, Thing, Vector};
use serde_json::json;
use std::sync::Arc;

const TAKES: f32 = 15.0;
const LINE: Color = Color::linear_rgb(3.0, 3.0, 3.0);

#[derive(Clone, Copy, Debug, PartialEq)]
enum By { Hinge, /** One end of its swing, by its number in `opens`. */ Opens(usize), Rope }
/// The chosen thing that is held, with what is changed of it while it is dragged.
#[derive(Clone)]
struct At { id: Arc<str>, e: Entity, place: Place, size: f64, low: Vector, high: Vector, by: HeldBy }
#[derive(Resource, Default)]
pub struct Holding { at: Option<At>, by: Option<By>, over: Option<By>, /** What a rope that is dragged would hang from. */ on: Option<Entity>, said: Option<(Arc<str>, [f64; 6])> }
impl Holding {
    /// The pointer has one of these handles, or is on one.
    pub fn held(&self) -> bool { self.by.is_some() || self.over.is_some() }
}

impl At {
    fn there(&self, own: Vector) -> Vector { self.place.at + self.place.turn * (own * self.size) }
    fn axis(&self) -> Vector { let a = Vector::from(self.by.axis); if a.length() > 1e-6 { a.normalize() } else { Vector::Z } }
    /// Where along its line a hinge is drawn: over the thing and under it.
    fn ends(&self) -> (Vector, Vector) {
        let (a, at) = (self.axis(), Vector::from(self.by.at));
        let over = |v: Vector| (v - at).dot(a);
        let all: Vec<f64> = (0..8).map(|i| over(Vector::new(if i & 1 == 0 { self.low.x } else { self.high.x }, if i & 2 == 0 { self.low.y } else { self.high.y }, if i & 4 == 0 { self.low.z } else { self.high.z }))).collect();
        let (low, high) = all.iter().fold((f64::MAX, f64::MIN), |(l, h), v| (l.min(*v), h.max(*v)));
        let more = 0.1 / self.size.max(0.01);
        (at + a * (low - more), at + a * (high + more))
    }
    /// From its hinge to the far side of it, where the swing is drawn.
    fn arm(&self) -> Vector {
        let (a, at) = (self.axis(), Vector::from(self.by.at));
        let middle = (self.low + self.high) * 0.5 - at;
        let wide = self.high - self.low;
        // Of the two ways across the line, the one it is longest in, to the side there is more of.
        let ways: Vec<Vector> = [Vector::X, Vector::Y, Vector::Z].into_iter().map(|v| v - a * v.dot(a)).filter(|v| v.length() > 0.5).collect();
        let way = ways.into_iter().max_by(|x, y| x.abs().dot(wide).total_cmp(&y.abs().dot(wide))).unwrap_or(Vector::X).normalize();
        let far = middle.dot(way) + way.abs().dot(wide) * 0.5 * if middle.dot(way) < 0.0 { -1.0 } else { 1.0 };
        way * if far.abs() < 0.05 { 0.3 } else { far }
    }
    /// The end of its arm when it is opened so many degrees.
    fn opened(&self, degrees: f64) -> Vector {
        let low = self.ends().0;
        self.there(low + play_world::physics::Rotation::from_axis_angle(self.axis(), degrees.to_radians()) * self.arm())
    }
    fn top(&self) -> Vector { self.place.at + Vector::from(self.by.from) }
    /// The places a hinge can go to: each edge across its line, and the middle.
    fn edges(&self) -> Vec<Vector> {
        let (a, middle) = (self.axis().abs(), (self.low + self.high) * 0.5);
        let wide = (self.high - self.low) * 0.5;
        let most = wide.max_element();
        let mut all = vec![middle];
        for (i, v) in [Vector::X, Vector::Y, Vector::Z].into_iter().enumerate() { if a[i] < 0.5 && wide[i] > most * 0.12 { all.extend([middle - v * wide[i], middle + v * wide[i]]) } }
        all
    }
}

/// Taking hold of these comes first.
#[derive(SystemSet, Debug, Clone, PartialEq, Eq, Hash)]
pub struct Takes;

pub fn plugin(app: &mut App) {
    app.init_resource::<Holding>().add_systems(Update, (find, take).chain().in_set(Takes).in_set(Do::Keys).before(crate::build::Hands).run_if(|b: Res<Building>, sun: Res<crate::skies::Dragged>| b.on && !sun.held()))
        .add_systems(Update, draw.in_set(Do::Show).run_if(|b: Res<Building>| b.on));
}

fn find(b: Res<Building>, mut holding: ResMut<Holding>, playing: Res<Playing>, kinds: Res<Kinds>, brush: Res<crate::brush::Brush>, paint: Res<crate::paint::Paint>, things: Query<(Entity, &Thing, &Place, &Size, Option<&Hung>)>) {
    if holding.by.is_some() { return }
    let Some((e, t, p, s, hung)) = b.chosen().and_then(|id| things.iter().find(|(_, t, ..)| t.id == *id)) else { (holding.at, holding.over, holding.said) = (None, None, None); return };
    let Some(d) = kinds.get(t) else { return };
    let (low, high) = ([d.low.x, d.low.y, d.low.z].map(f64::from), [d.high.x, d.high.y, d.high.z].map(f64::from));
    // Its card names the edges of it, so it is told how large it is.
    let wide = [low[0], low[1], low[2], high[0], high[1], high[2]].map(|v| (v * 1000.0).round() / 1000.0);
    if holding.said.as_ref().is_none_or(|(id, w)| *id != t.id || *w != wide) {
        say(&json!({ "box": { "id": &*t.id, "low": &wide[..3], "high": &wide[3..] } }));
        holding.said = Some((t.id.clone(), wide));
    }
    let shown = !brush.on() && !paint.on() && playing.0.game.flat.is_none() && b.all().len() == 1;
    holding.at = hung.filter(|_| shown).map(|h| At { id: t.id.clone(), e, place: *p, size: s.0, low: low.into(), high: high.into(), by: h.by.clone() });
    if holding.at.is_none() { holding.over = None }
}

fn take(mut b: ResMut<Building>, mut holding: ResMut<Holding>, mouse: Res<ButtonInput<MouseButton>>, keys: Res<ButtonInput<KeyCode>>, kinds: Res<Kinds>, origin: Res<Origin>, windows: Query<&Window, With<PrimaryWindow>>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, things: Things) {
    let Holding { at: Some(at), by, over, on, .. } = &mut *holding else { return };
    let (Ok(window), Ok(camera)) = (windows.single(), cameras.single()) else { *by = None; return };
    let (Some(cursor), Some((from, way))) = (window.cursor_position(), line(window, camera, *origin)) else { return };
    if by.is_none() && (!mouse.pressed(MouseButton::Left) || mouse.just_pressed(MouseButton::Left)) {
        let all: Vec<(By, Vector)> = match at.by.by {
            Holds::Rope => vec![(By::Rope, at.top())],
            Holds::Hinge => { let o = at.by.opens.filter(|_| at.by.spins.is_none()); std::iter::once((By::Hinge, at.there(at.ends().1))).chain(o.into_iter().flat_map(|o| [0, 1].map(|i| (By::Opens(i), at.opened(o[i]))))).collect() }
            Holds::Fixed => Vec::new(),
        };
        *over = all.into_iter().filter_map(|(h, p)| Some((h, on_screen(p, *origin, camera)?.distance(cursor)))).filter(|(_, far)| *far < TAKES).min_by(|a, b| a.1.total_cmp(&b.1)).map(|(h, _)| h);
    }
    if mouse.just_pressed(MouseButton::Left) && over.is_some() { *by = *over }
    let Some(held) = *by else { return };
    b.let_go();
    match held {
        By::Hinge => {
            // To the edge that is nearest to the pointer as it is seen.
            let far = |edge: &Vector| { let (low, high) = At { by: HeldBy { at: (*edge).into(), ..at.by.clone() }, ..at.clone() }.ends(); [low, (low + high) * 0.5, high].iter().filter_map(|p| Some(on_screen(at.there(*p), *origin, camera)?.distance(cursor))).fold(f32::MAX, f32::min) };
            if let Some(edge) = at.edges().into_iter().min_by(|a, b| far(a).total_cmp(&far(b))) { at.by.at = rounded(edge) }
        }
        By::Opens(i) => {
            // Where the pointer is on the level it swings in.
            let (hinge, out) = (at.there(at.ends().0), at.place.turn * at.axis());
            let far = (hinge - from).dot(out) / way.dot(out);
            if way.dot(out).abs() > 1e-3 && far > 0.0 {
                let (to, arm) = ((from + way * far - hinge).normalize_or_zero(), (at.place.turn * at.arm()).normalize_or_zero());
                let d = arm.cross(to).dot(out).atan2(arm.dot(to)).to_degrees();
                let round = if keys.any_pressed([KeyCode::ControlLeft, KeyCode::ControlRight, KeyCode::SuperLeft, KeyCode::SuperRight]) { 1.0 } else { 5.0 };
                // Past the half it goes on in its own way rather than round to the other.
                let d = if (d < 0.0) != (i == 0) && d.abs() > 120.0 { if i == 0 { -180.0 } else { 180.0 } } else { d };
                let d = (d / round).round() * round;
                let mut o = at.by.opens.unwrap_or([0.0; 2]);
                o[i] = if i == 0 { d.clamp(-180.0, 0.0) } else { d.clamp(0.0, 180.0) } + 0.0;
                at.by.opens = Some(o);
            }
        }
        By::Rope => {
            let me = at.e;
            let hit = nearest(&things, &kinds, from, way, &|e, _, _| e != me);
            *on = hit.map(|h| h.0);
            let to = hit.map(|(_, far, _)| from + way * far).or_else(|| {
                // In the air it stays as far off as it was.
                let far = (at.top() - from).dot(way);
                (far > 0.0).then(|| from + way * far)
            });
            if let Some(to) = to { at.by.from = rounded(to - at.place.at) }
        }
    }
    if !mouse.pressed(MouseButton::Left) {
        let mut now = json!({ "id": &*at.id });
        match held {
            By::Hinge => now["at"] = json!(at.by.at),
            By::Opens(_) => now["opens"] = json!(at.by.opens),
            By::Rope => { now["from"] = json!(at.by.from); now["to"] = json!(on.and_then(|e| things.get(e).ok()).map(|(_, t, ..)| t.id.to_string())) }
        }
        say(&json!({ "held": now }));
        (*by, *on) = (None, None);
    }
}

fn draw(holding: Res<Holding>, b: Res<Building>, kinds: Res<Kinds>, origin: Res<Origin>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, things: Things, mut lines: Gizmos) {
    let (Some(at), Ok(camera)) = (&holding.at, cameras.single()) else { return };
    if b.drags() { return }
    let small = |v: Vector| { let v = v - origin.0; gl(Vec3::new(v.x as f32, v.y as f32, v.z as f32)) };
    let face = Quat::from_mat3a(&camera.1.affine().matrix3);
    let right = b.right();
    let dot = |lines: &mut Gizmos, p: Vector, strong: bool| {
        let (Some(x), Some(y)) = (on_screen(p, *origin, camera), on_screen(p + right, *origin, camera)) else { return };
        let wide = if strong { 9.0 } else { 7.0 } / x.distance(y).max(1.0);
        for i in 1..=6 { lines.circle(Isometry3d::new(small(p), face), wide * i as f32 / 6.0, LINE).resolution(20); }
    };
    let strong = |by: By| holding.by == Some(by) || holding.by.is_none() && holding.over == Some(by);
    match at.by.by {
        Holds::Fixed => {}
        Holds::Rope => {
            let (top, end) = (at.top(), at.there(Vector::from(at.by.at)));
            lines.line(small(top), small(end), LINE.with_alpha(0.7));
            dot(&mut lines, top, strong(By::Rope));
            // What it would hang from.
            if let Some((_, t, p, s)) = holding.on.and_then(|e| things.get(e).ok()) && let Some(d) = kinds.get(t) {
                let (there, size) = (placed(p, *origin), s.0 as f32);
                let wide = (d.high - d.low) * size + Vec3::splat(0.08);
                lines.cube(Transform { translation: there.translation + there.rotation * gl((d.low + d.high) * 0.5 * size), rotation: there.rotation, scale: Vec3::new(wide.x, wide.z, wide.y) }, Color::linear_rgb(3.0, 0.3, 0.9));
            }
        }
        Holds::Hinge => {
            let (low, high) = at.ends();
            lines.line(small(at.there(low)), small(at.there(high)), LINE);
            if strong(By::Hinge) { for e in at.edges() { let o = At { by: HeldBy { at: e.into(), ..at.by.clone() }, ..at.clone() }; let (l, h) = o.ends(); lines.line(small(at.there(l)), small(at.there(h)), LINE.with_alpha(0.25)) } }
            dot(&mut lines, at.there(high), strong(By::Hinge));
            let hinge = at.there(low);
            let [from, to] = at.by.opens.filter(|_| at.by.spins.is_none()).unwrap_or([-180.0, 180.0]);
            const N: usize = 40;
            let arc: Vec<Vector> = (0..=N).map(|i| at.opened(from + (to - from) * i as f64 / N as f64)).collect();
            lines.linestrip(arc.iter().map(|p| small(*p)), LINE);
            if at.by.spins.is_none() && at.by.opens.is_some() {
                for (i, d) in [from, to].into_iter().enumerate() { lines.line(small(hinge), small(at.opened(d)), LINE.with_alpha(0.5)); dot(&mut lines, at.opened(d), strong(By::Opens(i))) }
            }
        }
    }
}
