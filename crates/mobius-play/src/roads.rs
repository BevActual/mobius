//! Drawing a road while building, and bending one: with the brush that makes roads, press and drag over the ground to draw
//! one, drag one of its points to bend it, or press between two points for another there. Its land and what stands on it
//! follow as it goes (brush.rs); let go, the road is only said, to be written by whoever keeps the files.
use crate::build::{Building, Hands, Things};
use crate::brush::{Brush, Doing, Hand};
use crate::creature::on_screen;
use crate::live::say;
use crate::show::{Do, Kinds, Origin};
use crate::gl;
use bevy::prelude::*;
use bevy::text::FontSize;
use play_world::files::Does;
use play_world::ground::{Shaping, Stroke};
use play_world::road::Track;
use play_world::{Place, Playing, Shaped, Size, Thing, Vector};
use serde_json::json;
use std::sync::Arc;

/// How wide a road is that nobody gave a width, and how near the pointer takes hold of a point and of its line.
pub const WIDE: f64 = 8.0;
const TAKES: f32 = 15.0;
const LINE: f32 = 9.0;
const ROUND: f32 = 14.0;
const PINK: Color = Color::srgb(0.784, 0.255, 0.435);

/// The road whose points are shown: the thing it lies on, and its number among what was done to that; and the point that
/// was last taken hold of.
#[derive(Resource, Default)]
pub struct Chosen { pub road: Option<(Arc<str>, usize)>, pub point: Option<usize>, bent: bool, told: Option<(Arc<str>, usize)> }

#[derive(Component)]
struct Handle_(usize);
#[derive(Component)]
struct Hint;

pub fn plugin(app: &mut App) {
    app.init_resource::<Chosen>().add_systems(Update, (choose.in_set(Do::Keys).before(Hands), show.in_set(Do::Show)));
}

/// What is done to the road that is at work.
pub enum Way { /** The line the pointer went so far. */ Draws(Vec<[f64; 2]>), /** One of its points, and whether it is new or went anywhere. */ Bends { n: usize, point: usize, went: bool } }

/// A press with the brush for roads: on a point or on the line of the one that is shown, or on bare ground.
pub fn press(chosen: &mut Chosen, strokes: &[Stroke], id: &Arc<str>, seen: &dyn Fn([f64; 2]) -> Option<Vec2>, pointer: Vec2) -> (Way, Vec<Stroke>) {
    let mut all = strokes.to_vec();
    let near = |s: &Stroke| s.along.iter().enumerate().filter_map(|(k, p)| Some((k, seen(*p)?.distance(pointer)))).filter(|(_, far)| *far < TAKES).min_by(|a, b| a.1.total_cmp(&b.1)).map(|f| f.0);
    // The line between two points, where it is seen.
    let between = |s: &Stroke| {
        let line = play_world::road::line(s);
        let at = line.iter().enumerate().filter_map(|(k, p)| Some((k, seen(*p)?.distance(pointer)))).filter(|(_, far)| *far < LINE).min_by(|a, b| a.1.total_cmp(&b.1))?.0;
        // After which of its points that is: the last that the line went through.
        let after = s.along.iter().filter(|p| line[..=at].iter().any(|l| (l[0] - p[0]).hypot(l[1] - p[1]) < 1e-6)).count().max(1);
        Some((after, [tidy(line[at][0]), tidy(line[at][1])]))
    };
    let mine = chosen.road.clone().filter(|(on, n)| on == id && all.get(*n).is_some_and(|s| s.does == Shaping::Road)).map(|(_, n)| n);
    let order: Vec<usize> = mine.into_iter().chain((0..all.len()).filter(|n| Some(*n) != mine && all[*n].does == Shaping::Road)).collect();
    for n in order {
        let point = if Some(n) == mine { near(&all[n]) } else { None };
        if let Some(point) = point { (chosen.road, chosen.point) = (Some((id.clone(), n)), Some(point)); return (Way::Bends { n, point, went: false }, all) }
        if let Some((after, at)) = between(&all[n]) {
            chosen.road = Some((id.clone(), n));
            if Some(n) != mine { chosen.point = None; return (Way::Bends { n, point: usize::MAX, went: false }, all) }
            if all[n].along.len() >= 400 { continue }
            all[n].along.insert(after, at);
            chosen.point = Some(after);
            return (Way::Bends { n, point: after, went: false }, all);
        }
    }
    (Way::Draws(Vec::new()), all)
}
fn tidy(v: f64) -> f64 { (v * 100.0).round() / 100.0 }

/// The few points that a line drawn by hand goes through, and whether it goes round.
pub fn points(line: &[[f64; 2]], wide: f64) -> (Vec<[f64; 2]>, bool) {
    let off = |a: [f64; 2], b: [f64; 2]| (a[0] - b[0]).hypot(a[1] - b[1]);
    let long: f64 = line.windows(2).map(|w| off(w[0], w[1])).sum();
    let Some((first, last)) = line.first().copied().zip(line.last().copied()) else { return (Vec::new(), false) };
    let round = long > wide * 7.0 && off(first, last) < wide * 2.5;
    // Of each stretch the place that is furthest off it, until none is far.
    fn part(line: &[[f64; 2]], far: f64, out: &mut Vec<[f64; 2]>) {
        let (a, b) = (line[0], line[line.len() - 1]);
        let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
        let l = dx.hypot(dy);
        let most = line.iter().enumerate().map(|(i, p)| (i, if l < 1e-6 { (p[0] - a[0]).hypot(p[1] - a[1]) } else { ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx).abs() / l })).max_by(|a, b| a.1.total_cmp(&b.1));
        if let Some((i, d)) = most && d > far && i > 0 && i < line.len() - 1 { part(&line[..=i], far, out); part(&line[i..], far, out) } else { out.push(b) }
    }
    let mut out = vec![first];
    if line.len() > 1 { part(line, wide * 0.22, &mut out) }
    // Not closer to each other than a car needs to turn.
    let mut kept: Vec<[f64; 2]> = Vec::new();
    for p in out { if kept.last().is_none_or(|l| off(*l, p) > wide * 0.9) { kept.push(p) } else if p == last && kept.len() > 1 && let Some(l) = kept.last_mut() { *l = p } }
    if round { while kept.len() > 3 && off(kept[0], kept[kept.len() - 1]) < wide * 1.6 { kept.pop(); } }
    (kept.into_iter().map(|p| p.map(tidy)).collect(), round)
}

/// What stood beside the road and is in its way now: it stays where it is otherwise, and is small.
pub fn in_the_way(tracks: (&[Track], &[Track]), rests: &[(Entity, String, [f64; 2], Vector)], playing: &Playing, things: &Things) -> Vec<String> {
    let on = |all: &[Track], p: [f64; 2], r: f64| all.iter().any(|t| { let at = Vector::new(p[0], p[1], 0.0); let i = t.at.iter().enumerate().map(|(i, a)| (i, (a.x - at.x).hypot(a.y - at.y))).min_by(|a, b| a.1.total_cmp(&b.1)); i.is_some_and(|(_, d)| d < t.wide / 2.0 + r) });
    rests.iter().filter(|(e, _, own, _)| {
        things.get(*e).is_ok_and(|(_, t, ..)| playing.0.kinds[t.kind].body.does == Does::Stays && playing.0.kinds[t.kind].mind.is_none()) && on(tracks.1, *own, 0.4) && !on(tracks.0, *own, 0.4)
    }).map(|(_, id, ..)| id.clone()).collect()
}

/// With the brush for roads in hand and none chosen, the one nearest to what is looked at is; whoever shows the game is told.
fn choose(mut chosen: ResMut<Chosen>, building: Res<Building>, brush: Res<Brush>, all: Query<(&Thing, &Place, &Size, &Shaped)>) {
    let makes = building.on && brush.hand() == Some(Hand::Road);
    if !makes { if chosen.road.is_some() || chosen.told.is_some() { (chosen.road, chosen.point, chosen.told) = (None, None, None) } return }
    if brush.works() { return }
    let there = chosen.road.as_ref().is_some_and(|(id, n)| all.iter().any(|(t, _, _, s)| t.id == *id && s.0.get(*n).is_some_and(|s| s.does == Shaping::Road)));
    if !there {
        let about = building.about;
        let roads = all.iter().flat_map(|(t, p, size, s)| s.0.iter().enumerate().filter(|(_, s)| s.does == Shaping::Road).map(move |(n, s)| {
            let far = s.along.iter().map(|q| (p.at + p.turn * Vector::new(q[0], q[1], 0.0) * size.0).distance(about)).fold(f64::INFINITY, f64::min);
            (t.id.clone(), n, far)
        }));
        let now = roads.min_by(|a, b| a.2.total_cmp(&b.2)).map(|(id, n, _)| (id, n));
        if chosen.road != now { (chosen.road, chosen.point) = (now, None) }
    }
    if chosen.told != chosen.road {
        chosen.told = chosen.road.clone();
        say(&json!({ "road": chosen.road.as_ref().map(|(id, n)| json!({ "id": &**id, "n": n })) }));
    }
}

/// The point that was last taken hold of is taken away.
pub fn less(world: &mut World) {
    if world.resource::<Brush>().works() { return }
    let chosen = world.resource::<Chosen>();
    let (Some((id, n)), Some(point)) = (chosen.road.clone(), chosen.point) else { return };
    let Some(mut s) = world.query::<(&Thing, &Shaped)>().iter(world).find(|(t, _)| t.id == id).and_then(|(_, s)| s.0.get(n).cloned()) else { return };
    if s.along.len() <= if s.round { 3 } else { 2 } || point >= s.along.len() { return }
    s.along.remove(point);
    world.resource_mut::<Chosen>().point = None;
    say(&json!({ "paved": { "id": &*id, "n": n, "stroke": s, "moved": [], "start": null, "cleared": [] } }));
}

type Nodes<'w, 's, T, N> = Query<'w, 's, (Entity, &'static T, &'static mut Node, &'static mut BackgroundColor, &'static mut BorderColor), Without<N>>;
#[expect(clippy::too_many_arguments, reason = "a system takes what it reads")]
fn show(mut commands: Commands, mut chosen: ResMut<Chosen>, building: Res<Building>, brush: Res<Brush>, origin: Res<Origin>, kept: Res<crate::creature::Kept>, kinds: Res<Kinds>, things: Things, all: Query<(Entity, &Thing, &Place, &Size, &Shaped)>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, windows: Query<&Window>, mut lines: Gizmos, mut handles: Nodes<Handle_, Hint>, mut hints: Query<(Entity, &mut Node), (With<Hint>, Without<Handle_>)>) {
    let clear = |commands: &mut Commands, handles: &Nodes<Handle_, Hint>, hints: &Query<(Entity, &mut Node), (With<Hint>, Without<Handle_>)>| { for (e, ..) in handles { commands.entity(e).despawn() } for (e, _) in hints { commands.entity(e).despawn() } };
    let makes = building.on && brush.hand() == Some(Hand::Road);
    let works = match &brush.doing { Some(Doing::Shapes(s)) => s.road.as_ref(), _ => None };
    if let Some(Way::Bends { went: true, .. }) = works { chosen.bent = true }
    let drawing = matches!(works, Some(Way::Draws(_)));
    let shown = chosen.road.as_ref().filter(|_| makes && !drawing).and_then(|(id, n)| all.iter().find(|(_, t, ..)| t.id == *id).and_then(|(e, _, p, size, s)| Some((e, p, size.0, s.0.get(*n).filter(|s| s.does == Shaping::Road)?.clone()))));
    let (Some((own, place, size, s)), Ok(camera)) = (shown, cameras.single()) else { clear(&mut commands, &handles, &hints); return };
    // Where the ground is, as it is drawn now.
    let Some((_, _, _, _, shaped)) = all.iter().find(|a| a.0 == own) else { return };
    let Ok((_, thing, ..)) = things.get(own) else { return };
    let Some(ground) = brush.tracks(own).or_else(|| kinds.tracks(thing, shaped)) else { return };
    let Some(t) = ground.iter().find(|t| t.of == s.of && t.round == (s.round && s.along.len() > 2) && s.along.first().is_some_and(|p| t.at.iter().any(|a| (a.x - p[0]).hypot(a.y - p[1]) < 0.2))) else { return };
    let put = |p: Vector| place.at + place.turn * (p * size);
    let small = |v: Vector| { let v = v - origin.0; gl(Vec3::new(v.x as f32, v.y as f32, v.z as f32)) };
    let mut line: Vec<Vec3> = t.at.iter().map(|p| small(put(*p + Vector::Z * 0.06))).collect();
    if t.round { line.push(line[0]) }
    lines.linestrip(line, Color::WHITE);
    let at = |k: usize| { let p = s.along.get(k)?; let i = t.at.iter().enumerate().min_by(|a, b| ((a.1.x - p[0]).hypot(a.1.y - p[1])).total_cmp(&((b.1.x - p[0]).hypot(b.1.y - p[1]))))?.0; on_screen(put(t.at[i] + Vector::Z * 0.06), *origin, camera) };
    let pointer = windows.iter().next().and_then(Window::cursor_position);
    let held = match works { Some(Way::Bends { point, .. }) => Some(*point), _ => None };
    let over = held.or_else(|| pointer.and_then(|c| (0..s.along.len()).filter_map(|k| Some((k, at(k)?.distance(c)))).filter(|(_, d)| *d < TAKES).min_by(|a, b| a.1.total_cmp(&b.1)).map(|f| f.0)));
    for (e, h, mut node, mut fill, mut edge) in &mut handles {
        if h.0 >= s.along.len() { commands.entity(e).despawn(); continue }
        let hot = over == Some(h.0) || chosen.point == Some(h.0);
        let wide = if hot { ROUND + 5.0 } else { ROUND };
        match at(h.0) { Some(p) => (node.left, node.top, node.width, node.height, node.display) = (px(p.x - wide / 2.0), px(p.y - wide / 2.0), px(wide), px(wide), Display::Flex), None => node.display = Display::None }
        fill.set_if_neq(BackgroundColor(if hot { PINK } else { Color::WHITE }));
        edge.set_if_neq(BorderColor::all(if hot { Color::WHITE } else { Color::BLACK.with_alpha(0.35) }));
        if node.border != UiRect::all(px(if hot { 2.5 } else { 1.0 })) { node.border = UiRect::all(px(if hot { 2.5 } else { 1.0 })) }
    }
    for k in handles.iter().count()..s.along.len() {
        commands.spawn((Handle_(k), Node { position_type: PositionType::Absolute, width: px(ROUND), height: px(ROUND), border: UiRect::all(px(1)), border_radius: BorderRadius::MAX, display: Display::None, ..default() }, BackgroundColor(Color::WHITE), BorderColor::all(Color::BLACK.with_alpha(0.35))));
    }
    // Said once: by the point that is furthest down, where it is looked at.
    let (wide, high) = windows.iter().next().map_or((0.0, 0.0), |w| (w.width(), w.height()));
    let by = (0..s.along.len()).filter_map(&at).filter(|p| p.y < high - 190.0 && p.y > 120.0 && p.x > 110.0 && p.x < wide - 110.0).max_by(|a, b| a.y.total_cmp(&b.y)).filter(|_| !chosen.bent);
    match (hints.iter_mut().next(), by) {
        (Some((e, _)), None) => commands.entity(e).despawn(),
        (Some((_, mut node)), Some(p)) => (node.left, node.top) = (px(p.x - 100.0), px(p.y - 48.0)),
        (None, Some(_)) => { commands.spawn((Hint, Node { position_type: PositionType::Absolute, width: px(200), left: px(-999), justify_content: JustifyContent::Center, padding: UiRect::axes(px(0), px(8)), border_radius: BorderRadius::MAX, ..default() }, BackgroundColor(Color::srgba(0.10, 0.10, 0.14, 0.78)))).with_child((Text::new("Drag to bend the road"), TextFont { font: kept.font.clone().into(), font_size: FontSize::Px(13.0), ..default() }, TextColor(Color::WHITE))); }
        _ => {}
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn new(along: Vec<[f64; 2]>, wide: f64, round: bool) -> Stroke { Stroke { does: Shaping::Road, along, wide, round, ..Stroke::default() } }
    #[test]
    fn a_line_by_hand_becomes_a_few_points() {
        let ring: Vec<[f64; 2]> = (0..200).map(|i| { let a = f64::from(i) / 199.0 * 6.1; [a.cos() * 40.0 + (f64::from(i) * 1.7).sin() * 0.2, a.sin() * 25.0] }).collect();
        let (few, round) = points(&ring, 8.0);
        assert!(round && (6..24).contains(&few.len()), "{} {round}", few.len());
        let straight: Vec<[f64; 2]> = (0..60).map(|i| [f64::from(i), 0.0]).collect();
        let (few, round) = points(&straight, 8.0);
        assert!(!round && few == [[0.0, 0.0], [59.0, 0.0]], "{few:?}");
        assert_eq!(points(&[[1.0, 1.0]], 8.0), (vec![[1.0, 1.0]], false));
    }
    #[test]
    fn a_point_is_taken_and_one_is_made_between() {
        let all = [new(vec![[0.0, 0.0], [40.0, 0.0], [40.0, 40.0]], 8.0, true)];
        let seen = |p: [f64; 2]| Some(Vec2::new(p[0] as f32 * 10.0, p[1] as f32 * 10.0));
        let id: Arc<str> = "land".into();
        let mut c = Chosen { road: Some((id.clone(), 0)), ..Chosen::default() };
        assert!(matches!(press(&mut c, &all, &id, &seen, Vec2::new(403.0, 2.0)).0, Way::Bends { n: 0, point: 1, .. }));
        let line = play_world::road::line(&all[0]);
        let mid = seen(line[line.len() / 2]).unwrap();
        let (way, now) = press(&mut c, &all, &id, &seen, mid);
        assert!(matches!(way, Way::Bends { n: 0, point: 2, .. }) && now[0].along.len() == 4, "{:?}", now[0].along);
        assert!(matches!(press(&mut c, &all, &id, &seen, Vec2::new(-400.0, 300.0)).0, Way::Draws(_)));
    }
}
