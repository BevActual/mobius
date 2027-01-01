//! Painting a flat game's ground while building: the pointer fills the squares it goes over, and takes them away again when
//! it began on ground of that kind. It is drawn as it goes, with its edges, and how far the one you play can jump from the
//! nearest edge is shown, so that a gap is made that can be crossed. Let go, what was painted is only said (live.rs).
use crate::build::{Building, Hands, line};
use crate::creature::{Dotted, Kept, on_screen};
use crate::flat::{Depths, Ground};
use crate::gl;
use crate::live::say;
use crate::show::{Do, Origin};
use bevy::prelude::*;
use bevy::text::FontSize;
use bevy::window::PrimaryWindow;
use play_world::flat::{At, Figure, Painted, reaches};
use play_world::{Pack, Playing, Vector};
use serde_json::json;
use std::collections::BTreeSet;

#[derive(Resource, Default)]
pub struct Paint {
    kind: Option<usize>,
    name: String,
    /// The square under the pointer.
    over: Option<At>,
    doing: Option<Doing>,
}
struct Doing { puts: Option<usize>, last: At, squares: BTreeSet<At> }
impl Paint { pub fn on(&self) -> bool { self.kind.is_some() } }

#[derive(Component)]
struct Says;

pub fn plugin(app: &mut App) {
    app.init_resource::<Paint>().add_systems(crate::show::Renew, again);
    app.add_systems(Update, (work.in_set(Do::Keys).before(Hands), show.in_set(Do::Show)));
}

pub fn take(world: &mut World, with: Option<&str>) -> Result<(), String> {
    let pack = world.resource::<Playing>().0.clone();
    let kind = match with {
        Some(name) => Some(pack.kind(name).filter(|k| pack.kinds[*k].look.ground.is_some() && pack.game.flat.is_some()).ok_or_else(|| format!("“{name}” is no ground to paint with."))?),
        None => None,
    };
    let mut paint = world.resource_mut::<Paint>();
    (paint.kind, paint.name, paint.doing) = (kind, with.unwrap_or_default().to_owned(), None);
    Ok(())
}
/// The kinds may have other numbers now.
fn again(playing: Res<Playing>, mut paint: ResMut<Paint>) { paint.kind = if paint.name.is_empty() { None } else { playing.0.kind(&paint.name).filter(|_| playing.0.game.flat.is_some()) } }

/// The squares from one to another, so that a quick hand leaves no holes.
fn between(a: At, b: At) -> impl Iterator<Item = At> {
    let n = (b.0 - a.0).abs().max((b.1 - a.1).abs()).max(1);
    (0..=n).map(move |i| { let part = |a: i32, b: i32| a + (f64::from((b - a) * i) / f64::from(n)).round() as i32; (part(a.0, b.0), part(a.1, b.1)) })
}

fn work(playing: Res<Playing>, building: Res<Building>, depths: Res<Depths>, mut paint: ResMut<Paint>, mut ground: ResMut<Ground>, origin: Res<Origin>, mouse: Res<ButtonInput<MouseButton>>, windows: Query<&Window, With<PrimaryWindow>>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>) {
    let p = &mut *paint;
    p.over = None;
    let (Some(kind), Some(flat), true, Ok(window), Ok(camera)) = (p.kind, playing.0.game.flat, building.on && depths.part == 0.0, windows.single(), cameras.single()) else { p.doing = None; return };
    if let Some((at, way)) = line(window, camera, *origin) && way.y > 1e-6 {
        let to = at + way * (-at.y / way.y);
        p.over = Some(((to.x / flat.square).floor() as i32, (to.z / flat.square).floor() as i32));
    }
    if mouse.just_pressed(MouseButton::Left) && let Some(over) = p.over { p.doing = Some(Doing { puts: (ground.now.is(over) != Some(kind)).then_some(kind), last: over, squares: BTreeSet::new() }) }
    let Some(d) = &mut p.doing else { return };
    if let Some(over) = p.over.filter(|_| mouse.pressed(MouseButton::Left)) {
        for at in between(d.last, over) {
            // Taking away takes only what is being painted with.
            if d.puts.is_none() && ground.now.is(at) != Some(kind) { continue }
            if ground.put(at, d.puts) { d.squares.insert(at); }
        }
        d.last = over;
    }
    if !mouse.pressed(MouseButton::Left) {
        if !d.squares.is_empty() { say(&json!({ "painted": { "kind": d.puts.map(|_| &*p.name), "squares": d.squares.iter().map(|a| [a.0, a.1]).collect::<Vec<_>>() } })) }
        p.doing = None;
    }
}

/// The edge one would jump from towards what is being painted, and which way: the nearest to it.
fn edge(pack: &Pack, ground: &Painted, near: At) -> Option<(At, f64)> {
    let hard = |at: At| ground.is(at).is_some_and(|k| !pack.kinds[k].body.climb);
    let stands = |at: At| hard(at) && !hard((at.0, at.1 + 1));
    let mut best: Option<(i32, At, f64)> = None;
    for x in -7i32..=7 { for z in -5i32..=3 {
        let at = (near.0 + x, near.1 + z);
        // Right from one on the left of the pointer, and left from one on its right.
        let way = if x <= 0 { 1 } else { -1 };
        let next = (at.0 + way, at.1);
        if !stands(at) || hard(next) || hard((next.0, next.1 + 1)) || hard((next.0, next.1 - 1)) { continue }
        let far = x.abs() * 2 + z.abs() * 3;
        if best.is_none_or(|b| far < b.0) { best = Some((far, at, f64::from(way))) }
    } }
    best.map(|(_, at, way)| (at, way))
}

fn show(mut commands: Commands, playing: Res<Playing>, figure: Res<Figure>, paint: Res<Paint>, ground: Res<Ground>, origin: Res<Origin>, kept: Res<Kept>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, mut lines: Gizmos, mut dots: Gizmos<Dotted>, mut says: Query<(Entity, &mut Node), With<Says>>) {
    let (Some(over), Some(flat), Ok(camera)) = (paint.over, playing.0.game.flat, cameras.single()) else { for (e, _) in &says { commands.entity(e).despawn() } return };
    let s = flat.square;
    let at = |x: f64, z: f64| { let p = Vector::new(x, -0.2, z) - origin.0; gl(Vec3::new(p.x as f32, p.y as f32, p.z as f32)) };
    let corner = |x: i32, z: i32| at(f64::from(x) * s, f64::from(z) * s);
    // The squares round the pointer, fainter the further off.
    for x in -5i32..=6 { for z in -5i32..=6 {
        let far = (f64::from(x) - 0.5).hypot(f64::from(z) - 0.5) / 5.5;
        if far > 1.0 { continue }
        let (c, d) = (corner(over.0 + x, over.1 + z), 0.07 * s as f32);
        let hue = Color::WHITE.with_alpha(0.55 * (1.0 - far as f32));
        lines.line(c - Vec3::X * d, c + Vec3::X * d, hue);
        lines.line(c - Vec3::Y * d, c + Vec3::Y * d, hue);
    } }
    lines.linestrip([corner(over.0, over.1), corner(over.0 + 1, over.1), corner(over.0 + 1, over.1 + 1), corner(over.0, over.1 + 1), corner(over.0, over.1)], Color::WHITE);
    let found = edge(&playing.0, &ground.now, over).and_then(|(from, way)| {
        let foot = Vector::new((f64::from(from.0) + if way > 0.0 { 1.0 } else { 0.0 }) * s, 0.0, f64::from(from.1 + 1) * s);
        reaches(&playing.0, &ground.now, foot, way, *figure)
    });
    let Some((along, lands)) = found else { for (e, _) in &says { commands.entity(e).despawn() } return };
    dots.linestrip(along.iter().map(|p| at(p.x, p.z)), Color::WHITE);
    if lands && let Some(end) = along.last() {
        let here = Isometry3d::from_translation(at(end.x, end.z));
        for r in [0.05, 0.10, 0.14] { lines.circle(here, r * s as f32, Color::srgb(0.55, 0.9, 0.5)).resolution(20); }
        lines.circle(here, 0.17 * s as f32, Color::WHITE).resolution(24);
    }
    // Said over where it rises, which is nearer to the pointer than its highest place.
    let Some(top) = along[..along.len().div_ceil(3)].iter().max_by(|a, b| a.z.total_cmp(&b.z)).and_then(|p| on_screen(*p, *origin, camera)) else { return };
    if let Some((_, mut node)) = says.iter_mut().next() { (node.left, node.top) = (px(top.x - 120.0), px((top.y - 42.0).max(70.0))) } else {
        let name = &playing.0.kind(&playing.0.game.play).map_or("", |k| &playing.0.kinds[k].name);
        commands.spawn((Says, Node { position_type: PositionType::Absolute, left: px(top.x - 120.0), top: px((top.y - 42.0).max(70.0)), width: px(240), justify_content: JustifyContent::Center, ..default() })).with_children(|on| {
            on.spawn((Node { padding: UiRect::axes(px(12), px(6)), border_radius: BorderRadius::MAX, ..default() }, BackgroundColor(Color::srgba(0.10, 0.10, 0.14, 0.78))))
                .with_child((Text::new(format!("{name} can jump this far")), TextFont { font: kept.font.clone().into(), font_size: FontSize::Px(13.0), ..default() }, TextColor(Color::WHITE)));
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_quick_hand_leaves_no_holes() {
        let all: Vec<At> = between((0, 0), (4, -2)).collect();
        assert_eq!((all.first(), all.last(), all.len()), (Some(&(0, 0)), Some(&(4, -2)), 5));
        assert!(all.windows(2).all(|w| (w[0].0 - w[1].0).abs() <= 1 && (w[0].1 - w[1].1).abs() <= 1));
    }
}
