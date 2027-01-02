//! Shaping the ground while building: a round brush that lies on it, as large as it will do. Press and drag to raise it,
//! tread a path, sow grass or fill a hollow with water (play_world::ground); what rests on the ground goes up and down with
//! it. It is drawn as it goes. Let go, one stroke is only said (live.rs), with where what rests on it is now: the files are
//! changed by whoever keeps them, and come back as a change. Trees and rocks are said as places, and are put there by them.
use crate::build::{Building, Hands, Things, line, nearest};
use crate::creature::on_screen;
use crate::gl;
use crate::live::say;
use crate::roads::{self, Chosen, Way};
use crate::show::{Do, Kinds, Origin, Shown, placed};
use bevy::math::DVec2;
use bevy::input::mouse::{AccumulatedMouseScroll, MouseScrollUnit};
use bevy::platform::time::Instant;
use bevy::prelude::*;
use bevy::text::FontSize;
use bevy::window::PrimaryWindow;
use play_world::ground::{Ground, Shaping, Stroke, can};
use play_world::road::Track;
use play_world::{Place, Player, Playing, Shaped, Size, Thing, Vector, Was};
use serde::Deserialize;
use serde_json::json;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Hand { Raise, Lower, Smooth, Path, Grass, Water, Road, Trees, Rocks }
impl Hand {
    fn shapes(self) -> Option<Shaping> {
        Some(match self { Hand::Raise => Shaping::Raise, Hand::Lower => Shaping::Lower, Hand::Smooth => Shaping::Smooth, Hand::Path => Shaping::Path, Hand::Grass => Shaping::Grass, Hand::Water => Shaping::Water, Hand::Road => Shaping::Road, Hand::Trees | Hand::Rocks => return None })
    }
}

/// What the brush does, and what it is doing now.
#[derive(Resource)]
pub struct Brush {
    hand: Option<Hand>,
    /// What it was told to do after what it is doing.
    next: Option<Hand>,
    /// From edge to edge, in metres.
    wide: f64,
    /// Its size was changed once, so how need not be said again.
    sized: bool,
    /// Where it lies, and which way is up there.
    at: Option<(Vector, Vector)>,
    pub doing: Option<Doing>,
    /// The ground it last worked out and what from, for whoever draws it next.
    pub made: Option<(Shaped, Ground)>,
    puts: Vec<(Entity, Vector)>,
}
impl Default for Brush { fn default() -> Self { Brush { hand: None, next: None, wide: 2.0, sized: false, at: None, doing: None, made: None, puts: Vec::new() } } }
impl Brush {
    /// A stroke that was let go of as another tool was taken is still its own.
    pub fn take(&mut self, hand: Option<Hand>) {
        // A road is wider than most of what else is done to ground.
        match (self.next == Some(Hand::Road), hand == Some(Hand::Road)) { (false, true) => self.wide = crate::roads::WIDE, (true, false) if hand.is_some() => self.wide = 2.0, _ => {} }
        self.next = hand; if self.doing.is_none() { self.hand = hand } }
    pub fn hand(&self) -> Option<Hand> { self.hand }
    /// The roads on a thing as they are while it is worked at.
    pub fn tracks(&self, on: Entity) -> Option<Vec<Track>> { match &self.doing { Some(Doing::Shapes(s)) if s.on == on => s.tracks.clone(), _ => None } }
    pub fn on(&self) -> bool { self.hand.is_some() }
    /// The mouse is its own: it is over ground, or at work.
    pub fn works(&self) -> bool { self.doing.is_some() }
    pub fn over(&self) -> bool { self.at.is_some() }
}
pub enum Doing { Shapes(Box<Shapes>), Scatters { /** How far from each other they stand. */ apart: f64, spots: Vec<Vector>, last: Option<Vector>, any: u64, /** What was shaped of the ground it is over. */ known: Option<(Entity, Option<Box<Ground>>)> } }
/// One stroke that is being made on a thing.
pub struct Shapes {
    /// The road it works at, if it is one, and all there are now.
    pub road: Option<Way>, tracks: Option<Vec<Track>>,
    on: Entity, place: Place, size: f64, kind: usize,
    had: Vec<Stroke>, now: Stroke, was: Ground,
    /// What rests on it, and where that is on the ground and was in the game.
    rests: Vec<(Entity, String, [f64; 2], Vector)>,
    start: Option<(Option<Entity>, [f64; 2], Vector)>,
    /// Where the pointer last was: what rises under one that is still is no reason to go on along.
    pointer: Vec2,
    other: bool, drawn: Instant, took: f64,
}
#[derive(Component)]
struct Dot;
#[derive(Component)]
struct Hint;

pub fn plugin(app: &mut App) {
    app.init_resource::<Brush>().add_systems(Update, ((work, lift).chain().in_set(Do::Keys).before(Hands), show.in_set(Do::Show)).run_if(|b: Res<Building>| b.on))
        .add_systems(Update, put_away.in_set(Do::Show).run_if(|b: Res<Building>| !b.on));
}

/// Ground is what stays, is wide, and is made of parts: not a rock or a step that lies on it.
fn ground(playing: &Playing, kinds: &Kinds, thing: &Thing, size: f64) -> bool {
    let kind = &playing.0.kinds[thing.kind];
    can(kind) && kinds.get(thing).is_some_and(|d| { let wide = d.high - d.low; f64::from(wide.x.min(wide.y)) * size >= 2.5 })
}
fn round(v: f64, to: f64) -> f64 { (v * to).round() / to }

type Mouse<'w> = (Res<'w, ButtonInput<MouseButton>>, Res<'w, ButtonInput<KeyCode>>, Res<'w, AccumulatedMouseScroll>);
#[expect(clippy::too_many_arguments, reason = "a system takes what it reads")]
fn work(mut commands: Commands, mut brush: ResMut<Brush>, mut chosen: ResMut<Chosen>, time: Res<Time>, (mouse, keys, wheel): Mouse, playing: Res<Playing>, kinds: Res<Kinds>, origin: Res<Origin>, windows: Query<&Window, With<PrimaryWindow>>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, things: Things, shaped: Query<&Shaped>, player: Query<(Entity, &Place), With<Player>>) {
    let b = &mut *brush;
    b.puts.clear();
    if b.doing.is_none() { b.hand = b.next }
    let (Some(hand), Ok(window), Ok(camera)) = (b.hand, windows.single(), cameras.single()) else { b.at = None; return };
    let ray = line(window, camera, *origin);
    // It keeps to what it began on, and goes over whatever stands there.
    let only = if let Some(Doing::Shapes(s)) = &b.doing { Some(s.on) } else { None };
    let is = |e: Entity, t: &Thing, size: f64| only.map_or_else(|| ground(&playing, &kinds, t, size), |o| o == e);
    let hit = ray.and_then(|(from, way)| nearest(&things, &kinds, from, way, &is).map(|(e, far, out)| (e, from + way * far, out)));
    let hit = hit.filter(|(_, _, out)| out.z > 0.2);
    // It leans with the ground, and not with every stone of it.
    let lean = |out: Vector| (out + Vector::Z * 1.5).normalize_or(Vector::Z);
    let ease = 1.0 - (-time.delta_secs_f64() * 18.0).exp();
    b.at = hit.map(|(_, at, out)| (at, b.at.map_or(lean(out), |(_, had)| had.lerp(lean(out), ease).normalize_or(Vector::Z))));
    if hit.is_some() && wheel.delta.y != 0.0 && !keys.any_pressed([KeyCode::ControlLeft, KeyCode::ControlRight, KeyCode::SuperLeft, KeyCode::SuperRight]) {
        let turned = f64::from(wheel.delta.y) * if wheel.unit == MouseScrollUnit::Line { 0.14 } else { 0.0018 };
        (b.wide, b.sized) = ((b.wide * turned.exp()).clamp(0.4, 60.0), true);
    }
    if mouse.just_pressed(MouseButton::Left) && !keys.any_pressed([KeyCode::ShiftLeft, KeyCode::ShiftRight]) && let Some((e, ..)) = hit && let Ok((_, thing, place, size)) = things.get(e) {
        b.doing = Some(match hand.shapes() {
            None => Doing::Scatters { apart: if hand == Hand::Trees { 1.5 } else { 1.1 }, spots: Vec::new(), last: None, any: time.elapsed().as_micros() as u64 | 1, known: None },
            Some(does) => {
                let kind = &playing.0.kinds[thing.kind];
                let had: Vec<Stroke> = shaped.get(e).map(|s| s.0.to_vec()).unwrap_or_default();
                let wide = b.wide / size.0;
                let by = match does { Shaping::Raise | Shaping::Lower => wide * 0.1, Shaping::Water => (b.wide * 0.2).clamp(0.3, 1.5) / size.0, _ => 0.5 };
                // What stands or hangs a little over it, by where its own place is.
                let back = place.turn.inverse();
                let rests = |at: Vector| -> Option<[f64; 2]> {
                    let (from, down) = (at + Vector::Z * 0.6, Vector::NEG_Z);
                    let (_, far, _) = nearest(&things, &kinds, from, down, &|x, _, _| x == e)?;
                    (far < 3.2).then(|| { let own = back * (at - place.at) / size.0; [own.x, own.y] })
                };
                let mut on: Vec<_> = things.iter().filter(|(x, t, _, s)| *x != e && !ground(&playing, &kinds, t, s.0)).filter_map(|(x, t, p, _)| Some((x, t.id.to_string(), rests(p.at)?, p.at))).collect();
                let begin = Vector::from(playing.0.game.start);
                // In a race one stands in its row, and not where the level starts.
                let you = player.iter().next().filter(|(_, p)| p.at.distance(begin) < 0.6 || !p.at.is_finite());
                if you.is_none() && let Some((e, p)) = player.iter().next() && let Some(own) = rests(p.at) { on.push((e, format!("{}you", play_world::race::RACER), own, p.at)) }
                let start = rests(begin).map(|own| (you.map(|p| p.0), own, begin));
                let was = Ground::of(kind, &had);
                let (road, had) = if does == Shaping::Road {
                    let high = |p: [f64; 2]| was.roads.iter().flat_map(|t| &t.at).min_by(|a, b| (a.x - p[0]).hypot(a.y - p[1]).total_cmp(&(b.x - p[0]).hypot(b.y - p[1]))).map_or(0.0, |a| a.z);
                    let seen = |p: [f64; 2]| crate::creature::on_screen(place.at + place.turn * (Vector::new(p[0], p[1], high(p) + 0.06) * size.0), *origin, camera);
                    let (way, had) = roads::press(&mut chosen, &had, &thing.id, &seen, window.cursor_position().unwrap_or_default());
                    (Some(way), had)
                } else { (None, had) };
                Doing::Shapes(Box::new(Shapes { road, tracks: None, on: e, place: *place, size: size.0, kind: thing.kind, had, was, rests: on, start, pointer: Vec2::INFINITY, other: true, drawn: Instant::now(), took: 0.0, now: Stroke { does, along: Vec::new(), wide: round(wide, 1000.0), by: round(by, 1000.0), ..Stroke::default() } }))
            }
        });
    }
    let held = mouse.pressed(MouseButton::Left);
    match &mut b.doing {
        None => {}
        Some(Doing::Shapes(s)) => {
            let mut still = true;
            let pointer = window.cursor_position().unwrap_or(s.pointer);
            let went = pointer.distance(s.pointer) > 1.0;
            if s.road.is_some() {
                let own = hit.map(|(_, at, _)| { let own = s.place.turn.inverse() * (at - s.place.at) / s.size; [round(own.x, 100.0), round(own.y, 100.0)] });
                if held && went && let Some(own) = own {
                    match &mut s.road {
                        Some(Way::Draws(line)) => if line.last().is_none_or(|p| (p[0] - own[0]).hypot(p[1] - own[1]) > s.now.wide * 0.12) && line.len() < 4000 { line.push(own); s.other = true },
                        // A press that goes nowhere moves nothing.
                        Some(Way::Bends { n, point, went }) => if let Some(p) = s.had.get_mut(*n).and_then(|r| r.along.get_mut(*point)) && (*went || s.pointer.is_finite()) { *p = own; (*went, s.other) = (true, true) },
                        None => {}
                    }
                    s.pointer = pointer;
                }
                if let Some(Way::Draws(line)) = &s.road && s.other { (s.now.along, s.now.round) = roads::points(line, s.now.wide) }
            }
            else if held && went && let Some((_, at, _)) = hit {
                s.pointer = pointer;
                let own = s.place.turn.inverse() * (at - s.place.at) / s.size;
                let own = [round(own.x, 100.0), round(own.y, 100.0)];
                let far = s.now.along.last().map_or(f64::INFINITY, |p| (p[0] - own[0]).hypot(p[1] - own[1]));
                if far > s.now.wide * 0.12 {
                    (still, s.other) = (false, true);
                    s.now.along.push(own);
                    // A very long one says every other of its points.
                    if s.now.along.len() > 380 { let mut n = 0; s.now.along.retain(|_| { n += 1; n % 2 == 1 }) }
                }
            }
            // Held still, it goes on rising or sinking.
            if held && still && matches!(s.now.does, Shaping::Raise | Shaping::Lower) && !s.now.along.is_empty() {
                let to = round((s.now.by + s.now.wide * 0.22 * time.delta_secs_f64()).min(s.now.wide * 0.6), 10_000.0);
                if to > s.now.by { (s.now.by, s.other) = (to, true) }
            }
            let end = !held;
            // What was made is said once it is let go, and is drawn as it is said.
            if end { (s.now.by, s.other) = (round(s.now.by, 1000.0), true) }
            // Drawn again as often as leaves time for the rest.
            let draws = matches!(s.road, Some(Way::Draws(_)));
            let nothing = match &s.road { Some(Way::Draws(_)) => s.now.along.len() < 2, Some(Way::Bends { went, .. }) => !went, None => s.now.along.is_empty() };
            if s.other && !nothing && (end || s.took == 0.0 || s.drawn.elapsed().as_secs_f64() > (s.took * 2.5).max(0.05)) {
                let began = Instant::now();
                let mut all = s.had.clone();
                if s.road.is_none() || draws { all.push(s.now.clone()) }
                let now = Ground::of(&playing.0.kinds[s.kind], &all);
                let gone = |own: [f64; 2]| (now.up(own[0], own[1]) - s.was.up(own[0], own[1])) * s.size;
                // Only what the stroke reached: the rest stays to the last thousandth where it was.
                let reach = s.now.wide * 0.55;
                let near = |own: &[f64; 2]| s.now.along.iter().zip(s.now.along.iter().skip(1).chain(s.now.along.last())).any(|(a, b)| {
                    let (a, b, p) = (DVec2::from(*a), DVec2::from(*b), DVec2::from(*own));
                    let long = (b - a).length_squared();
                    p.distance(a + (b - a) * if long > 0.0 { ((p - a).dot(b - a) / long).clamp(0.0, 1.0) } else { 0.0 }) < reach
                });
                let gone = |own: [f64; 2]| if s.road.is_some() || near(&own) { gone(own) } else { 0.0 };
                let moved: Vec<(&String, Vector)> = s.rests.iter().filter_map(|(e, id, own, at)| {
                    let by = gone(*own);
                    let to = *at + s.place.turn * Vector::Z * by;
                    let to = Vector::new(round(to.x, 1000.0), round(to.y, 1000.0), round(to.z, 1000.0));
                    b.puts.push((*e, if by.abs() > 0.004 { to } else { *at }));
                    (by.abs() > 0.004).then_some((id, to))
                }).collect();
                let start = s.start.and_then(|(e, own, at)| { let to = at + Vector::Z * round(gone(own), 1000.0); if let Some(e) = e { b.puts.push((e, to)) } (to != at).then_some(to) });
                if end && let Some(road) = &s.road {
                    let n = match road { Way::Bends { n, .. } => Some(*n), Way::Draws(_) => None };
                    let stroke = n.and_then(|n| s.had.get(n)).unwrap_or(&s.now);
                    let id = things.get(s.on).map_or_else(|_| "".into(), |t| t.1.id.clone());
                    let cleared = roads::in_the_way((&s.was.roads, &now.roads), &s.rests, &playing, &things);
                    say(&json!({ "paved": { "id": &*id, "n": n, "stroke": stroke, "moved": moved.iter().filter(|(id, _)| !cleared.contains(id) && !id.starts_with(play_world::race::RACER)).map(|(id, at)| json!({ "id": id, "at": [at.x, at.y, at.z] })).collect::<Vec<_>>(), "start": start.map(|at| [at.x, at.y, round(at.z, 1000.0)]), "cleared": cleared } }));
                    if n.is_none() { (chosen.road, chosen.point) = (Some((id, s.had.len())), None) }
                } else if end {
                    say(&json!({ "shaped": { "id": things.get(s.on).map_or("", |t| &t.1.id), "stroke": &s.now, "moved": moved.iter().map(|(id, at)| json!({ "id": id, "at": [at.x, at.y, at.z] })).collect::<Vec<_>>(), "start": start.map(|at| [at.x, at.y, round(at.z, 1000.0)]) } }));
                }
                s.tracks = Some(now.roads.clone());
                let all = Shaped(all.into());
                b.made = Some((all.clone(), now));
                commands.entity(s.on).insert(all).remove::<Shown>().despawn_related::<Children>();
                // Making what is drawn of it comes after this, and takes about as long again and more.
                (s.other, s.drawn, s.took) = (false, began, began.elapsed().as_secs_f64() * 4.0 + 1e-6);
            }
        }
        Some(Doing::Scatters { apart, spots, last, any, known }) => {
            if held && let Some((_, at, _)) = hit && last.is_none_or(|l| l.distance(at) > b.wide * 0.15) && spots.len() < 200 {
                let first = last.is_none();
                *last = Some(at);
                let mut next = || { *any ^= *any << 13; *any ^= *any >> 7; *any ^= *any << 17; (*any >> 12) as f64 / (1u64 << 52) as f64 };
                for n in 0..if first { 24 } else { 8 } {
                    // The first stands where it was pressed.
                    let (r, a) = (if first && n == 0 { 0.0 } else { next().sqrt() * b.wide / 2.0 }, next() * std::f64::consts::TAU);
                    let from = at + Vector::new(a.cos() * r, a.sin() * r, b.wide.max(3.0));
                    let Some((e, far, out)) = nearest(&things, &kinds, from, Vector::NEG_Z, &is) else { continue };
                    let to = from - Vector::Z * far;
                    if out.z < 0.7 || (to.z - at.z).abs() > 0.15 + r * 0.4 || spots.iter().any(|s| s.distance(to) < *apart) { continue }
                    if things.iter().any(|(_, t, p, s)| (p.at - to).truncate().length() < *apart * 0.6 && (p.at.z - to.z).abs() < 1.5 && !ground(&playing, &kinds, t, s.0)) { continue }
                    if (Vector::from(playing.0.game.start) - to).length() < 1.0 { continue }
                    let Ok((_, t, place, size)) = things.get(e) else { continue };
                    if known.as_ref().is_none_or(|k| k.0 != e) { *known = Some((e, shaped.get(e).ok().map(|s| Box::new(Ground::of(&playing.0.kinds[t.kind], &s.0))))) }
                    let own = place.turn.inverse() * (to - place.at) / size.0;
                    let own = Vec3::new(own.x as f32, own.y as f32, own.z as f32);
                    if known.as_ref().and_then(|k| k.1.as_ref()).is_some_and(|g| g.path(own) > 0.2 || g.water(own).is_some()) { continue }
                    spots.push(to);
                }
            }
            if !held && !spots.is_empty() { say(&json!({ "scattered": { "what": if hand == Hand::Trees { "trees" } else { "rocks" }, "at": spots.iter().map(|s| [round(s.x, 1000.0), round(s.y, 1000.0), round(s.z, 1000.0)]).collect::<Vec<_>>() } })) }
        }
    }
    if !held { b.doing = None }
}

/// What rests on the ground goes with it.
fn lift(mut brush: ResMut<Brush>, origin: Res<Origin>, mut all: Query<(&mut Place, &mut Transform, Option<&Size>, Option<&mut Was>)>) {
    for (e, to) in std::mem::take(&mut brush.puts) {
        let Ok((mut place, mut seen, size, was)) = all.get_mut(e) else { continue };
        if place.at == to { continue }
        place.at = to;
        if let Some(mut was) = was { was.0 = *place }
        *seen = placed(&place, *origin).with_scale(size.map_or(seen.scale, |s| Vec3::splat(s.0 as f32)));
    }
}

const WIDE: f32 = 10.0;
type Lies<'w, 's, T> = Query<'w, 's, (Entity, &'static mut Node), T>;
#[expect(clippy::too_many_arguments, reason = "a system takes what it reads")]
fn show(mut commands: Commands, brush: Res<Brush>, origin: Res<Origin>, kept: Res<crate::creature::Kept>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>, mut lines: Gizmos, mut dots: Lies<(With<Dot>, Without<Hint>)>, mut hints: Lies<(With<Hint>, Without<Dot>)>) {
    // One of a road's points is taken hold of as it is, not with a brush.
    let bends = matches!(&brush.doing, Some(Doing::Shapes(s)) if matches!(s.road, Some(crate::roads::Way::Bends { .. })));
    let at = brush.at.filter(|_| !bends).zip(cameras.single().ok());
    let Some(((at, up), camera)) = at else { for (e, _) in dots.iter().chain(&hints) { commands.entity(e).despawn() } return };
    let small = |v: Vector| gl(Vec3::new(v.x as f32, v.y as f32, v.z as f32));
    let lie = |at: Vector, up: Vector| Isometry3d::new(small(at + up * 0.05 - origin.0), Quat::from_rotation_arc(Vec3::Z, small(up).normalize_or(Vec3::Y)));
    lines.circle(lie(at, up), (brush.wide / 2.0) as f32, Color::WHITE).resolution(64);
    if let Some(Doing::Scatters { spots, apart, .. }) = &brush.doing { for s in spots { lines.circle(lie(*s, Vector::Z), (apart * 0.22) as f32, Color::WHITE).resolution(20); } }
    let there = on_screen(at, *origin, camera);
    let put = |node: &mut Node, off: Vec2| match there { Some(p) => (node.left, node.top, node.display) = (px(p.x + off.x), px(p.y + off.y), Display::Flex), None => node.display = Display::None };
    if let Some((_, mut node)) = dots.iter_mut().next() { put(&mut node, Vec2::splat(-WIDE / 2.0)) } else {
        commands.spawn((Dot, Node { position_type: PositionType::Absolute, width: px(WIDE), height: px(WIDE), border: UiRect::all(px(2)), border_radius: BorderRadius::MAX, display: Display::None, ..default() }, BackgroundColor(Color::WHITE), BorderColor::all(Color::srgb(0.1, 0.1, 0.12))));
    }
    if let Some((e, mut node)) = hints.iter_mut().next() {
        if brush.sized { commands.entity(e).despawn() } else {
            // Over the ring's far edge.
            let far = on_screen(at + Vector::Z * (brush.wide * 0.3), *origin, camera).zip(there).map_or(30.0, |(a, b)| (b.y - a.y).clamp(14.0, 160.0));
            put(&mut node, Vec2::new(-100.0, -far - 42.0));
        }
    } else if !brush.sized {
        commands.spawn((Hint, Node { position_type: PositionType::Absolute, width: px(200), justify_content: JustifyContent::Center, padding: UiRect::axes(px(0), px(8)), border_radius: BorderRadius::MAX, display: Display::None, ..default() }, BackgroundColor(Color::srgba(0.10, 0.10, 0.14, 0.78))))
            .with_child((Text::new("Scroll to make it larger"), TextFont { font: kept.font.clone().into(), font_size: FontSize::Px(13.0), ..default() }, TextColor(Color::WHITE)));
    }
}
fn put_away(mut commands: Commands, mut brush: ResMut<Brush>, all: Query<Entity, Or<(With<Dot>, With<Hint>)>>) {
    if brush.at.is_some() || brush.doing.is_some() { (brush.at, brush.doing) = (None, None) }
    for e in &all { commands.entity(e).despawn() }
}
