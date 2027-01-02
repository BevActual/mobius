//! What a game says is on the screen while it is played (`files::Piece`): your hearts, bars, counts, words, buttons to press
//! and a small map, each at an edge or a corner, one under the other.
use crate::build::Building;
use crate::camera::{Eye, Sees};
use crate::input::OverButton;
use crate::colour;
use crate::show::Do;
use crate::words::{AtTop, Heart, Words, glass, shaded};
use bevy::prelude::*;
use play_world::files::{BarOf, Corner, Pack, Shows};
use play_world::minds::Doing;
use play_world::{Mind, Place, Player, Playing, Rules, Score, Thing, Vector};
use std::collections::BTreeMap;

#[derive(Component)]
struct OnScreen;
/// Which piece of the game's screen it is.
#[derive(Component)]
struct Is(usize);
/// How full it is drawn, which follows how full it is.
#[derive(Component)]
struct Fill(usize, f32);
#[derive(Component)]
struct Ready(usize);
#[derive(Component)]
struct Tells(String);
#[derive(Component)]
struct Presses(usize);
#[derive(Component)]
struct Map_;
#[derive(Component)]
struct Spot(usize);
const ROUND: f32 = 132.0;
const SPOTS: usize = 24;
/// How far the small map goes, in metres.
const SEES: f64 = 22.0;

pub fn plugin(app: &mut App) { app.add_systems(crate::show::Renew, lay_out.after(crate::words::write)).add_systems(Update, ((fill, tell, map, away).in_set(Do::Show), press.in_set(Do::Keys).before(crate::input::keys))); }

fn lay_out(mut commands: Commands, old: Query<Entity, With<OnScreen>>, playing: Res<Playing>, words: Res<Words>, mut over: ResMut<OverButton>) {
    for e in &old { commands.entity(e).despawn() }
    *over = OverButton::default();
    let pack = &playing.0;
    let mut corners: BTreeMap<Corner, Vec<usize>> = BTreeMap::new();
    for (n, p) in pack.game.screen.iter().flatten().enumerate() { corners.entry(p.at).or_default().push(n) }
    for (corner, pieces) in corners {
        use Corner::*;
        let edge = px(20);
        let mut node = Node { position_type: PositionType::Absolute, flex_direction: FlexDirection::Column, row_gap: px(10), ..default() };
        (node.align_items, node.justify_content) = (match corner { TopLeft | Left | BottomLeft => AlignItems::FlexStart, Top | Bottom => AlignItems::Center, _ => AlignItems::FlexEnd }, JustifyContent::Center);
        match corner { TopLeft | Left | BottomLeft => node.left = edge, TopRight | Right | BottomRight => node.right = edge, _ => (node.left, node.right) = (px(0), px(0)) }
        match corner { TopLeft | Top | TopRight => node.top = edge, BottomLeft | Bottom | BottomRight => node.bottom = edge, _ => (node.top, node.bottom) = (px(0), px(0)) }
        let mut column = commands.spawn((OnScreen, node, Pickable::IGNORE));
        if matches!(corner, TopLeft | Top | TopRight) { column.insert(AtTop); }
        column.with_children(|on| for n in pieces { piece(on, n, corner, pack, &words) });
    }
}

fn piece(on: &mut ChildSpawnerCommands, n: usize, corner: Corner, pack: &Pack, words: &Words) {
    let Some(p) = pack.game.screen.as_ref().and_then(|s| s.get(n)) else { return };
    let pill = || (Is(n), Node { padding: UiRect::axes(px(15), px(9)), column_gap: px(9), align_items: AlignItems::Center, border_radius: BorderRadius::all(px(16)), ..default() }, glass());
    let hue = |usual: &str| colour(p.colour.as_deref().unwrap_or(usual));
    match &p.show {
        Shows::Hearts => { on.spawn(pill()).with_children(|row| for i in 0..pack.game.hearts.min(20) { row.spawn((Heart::new(i), Node { width: px(21), height: px(21), ..default() }, ImageNode::new(words.heart.clone()))); }); }
        Shows::Bar(of) => {
            let long = if matches!(corner, Corner::Top | Corner::Bottom) { 380.0 } else { 172.0 };
            on.spawn((Is(n), Node { flex_direction: FlexDirection::Column, row_gap: px(7), padding: UiRect::axes(px(15), px(11)), border_radius: BorderRadius::all(px(16)), ..default() }, glass())).with_children(|all| {
                if let Some(name) = &p.name {
                    all.spawn(Node { width: px(long), justify_content: if matches!(of, BarOf::Rest(_)) { JustifyContent::SpaceBetween } else if long > 200.0 { JustifyContent::Center } else { JustifyContent::FlexStart }, ..default() }).with_children(|row| {
                        row.spawn(shaded(&words.font, name.clone(), 15.0));
                        if matches!(of, BarOf::Rest(_)) { row.spawn((Ready(n), shaded(&words.font, "", 15.0))); }
                    });
                }
                all.spawn((Node { width: px(long), height: px(11), border_radius: BorderRadius::MAX, ..default() }, BackgroundColor(Color::WHITE.with_alpha(0.22)))).with_child((Fill(n, 1.0), Node { width: percent(100), height: percent(100), border_radius: BorderRadius::MAX, ..default() }, BackgroundColor(hue(match of { BarOf::Hearts(_) => "#e8638f", BarOf::Rest(_) => "#7fb2ff", BarOf::Count { .. } => "#f4c350" }))));
            });
        }
        Shows::Number(what) => { on.spawn(pill()).with_children(|row| {
            row.spawn((Node { width: px(17), height: px(17), border_radius: BorderRadius::MAX, ..default() }, BackgroundColor(hue("#f4c350"))));
            row.spawn((Tells(format!("{{{what}}}")), shaded(&words.font, "", 22.0)));
            if let Some(name) = &p.name { row.spawn(shaded(&words.font, name.clone(), 15.0)); }
        }); }
        Shows::Words(said) => { on.spawn((Is(n), Tells(said.clone()), shaded(&words.font, "", 18.0))); }
        Shows::Button { key } => { if let Some(k) = pack.keys().iter().position(|k| k == key) { on.spawn((pill(), Presses(k))).with_children(|row| {
            row.spawn((Node { padding: UiRect::axes(px(8), px(2)), border_radius: BorderRadius::all(px(6)), ..default() }, BackgroundColor(Color::WHITE.with_alpha(0.9)))).with_child((Text::new(called(key)), TextFont { font: words.font.clone().into(), font_size: bevy::text::FontSize::Px(13.0), ..default() }, TextColor(Color::srgb(0.1, 0.1, 0.13))));
            if let Some(name) = &p.name { row.spawn(shaded(&words.font, name.clone(), 15.0)); }
        }); } }
        Shows::Map => { on.spawn((Is(n), Map_, Node { width: px(ROUND), height: px(ROUND), border_radius: BorderRadius::MAX, overflow: Overflow::clip(), ..default() }, glass())).with_children(|all| {
            for i in 0..SPOTS { all.spawn((Spot(i), Node { position_type: PositionType::Absolute, width: px(9), height: px(9), border_radius: BorderRadius::MAX, ..default() }, BackgroundColor(Color::srgb(1.0, 0.42, 0.5)), Visibility::Hidden)); }
            all.spawn((Node { position_type: PositionType::Absolute, left: px(ROUND / 2.0 - 6.0), top: px(ROUND / 2.0 - 6.0), width: px(12), height: px(12), border: UiRect::all(px(2)), border_radius: BorderRadius::MAX, ..default() }, BorderColor::all(Color::WHITE), BackgroundColor(hue("#3f7be0"))));
        }); }
    }
}
/// A key as it is written on a keyboard.
pub fn called(key: &str) -> String { let mut all = key.chars(); all.next().map_or_else(String::new, |c| c.to_uppercase().collect::<String>() + all.as_str()) }

#[allow(clippy::type_complexity)]
fn fill(time: Res<Time>, playing: Res<Playing>, known: Res<play_world::things::Known>, score: Res<Score>, rules: Res<Rules>, you: Query<(&Player, &Place)>, things: Query<(&Thing, &Place, Option<&Mind>)>, mut fills: Query<(&mut Fill, &mut Node), Without<Is>>, mut boxes: Query<(&Is, &mut Node), Without<Fill>>, mut ready: Query<(&Ready, &mut Text)>) {
    let pack = &playing.0;
    let Some((p, at)) = you.iter().next() else { return };
    let mut full: BTreeMap<usize, Option<f32>> = BTreeMap::new();
    for (n, piece) in pack.game.screen.iter().flatten().enumerate() {
        let Shows::Bar(of) = &piece.show else { continue };
        full.insert(n, match of {
            BarOf::Hearts(k) => pack.kind(k).and_then(|k| {
                let has = pack.kinds[k].hearts.as_ref()?.has;
                let hurt = |t: &Thing| known.changed.get(&t.id).map_or(0, |c| c.hurt);
                things.iter().filter(|(t, _, m)| t.kind == k && (piece.always || hurt(t) > 0 || m.is_some_and(|m| m.doing == Doing::Acts))).min_by(|a, b| a.1.at.distance(at.at).total_cmp(&b.1.at.distance(at.at))).map(|(t, ..)| has.saturating_sub(hurt(t)) as f32 / has as f32)
            }),
            BarOf::Rest(key) => {
                let can = pack.kind(&pack.game.play).map(|k| &pack.kinds[k].can);
                Some(can.and_then(|c| c.iter().position(|c| c.key == *key).map(|i| (i, c[i].rest))).map_or(1.0, |(i, rest)| if rest > 0.0 { 1.0 - (p.feats.rests.get(i).copied().unwrap_or(0.0) / rest) as f32 } else { 1.0 }))
            }
            BarOf::Count { what, full } => Some((rules.0.counts.iter().position(|c| c == what).and_then(|i| score.0.get(i)).copied().unwrap_or(0) as f32 / *full as f32).clamp(0.0, 1.0)),
        });
    }
    let ease = 1.0 - (-time.delta_secs() * 14.0).exp();
    for (mut f, mut node) in &mut fills {
        let Some(Some(want)) = full.get(&f.0) else { f.1 = 1.0; continue };
        if (f.1 - want).abs() > 0.001 { f.1 += (want - f.1) * ease; node.width = percent(f.1 * 100.0) }
    }
    for (is, mut node) in &mut boxes {
        let Some(now) = full.get(&is.0) else { continue };
        let want = if now.is_some() { Display::Flex } else { Display::None };
        if node.display != want { node.display = want }
    }
    for (r, mut text) in &mut ready { let now = if full.get(&r.0).is_some_and(|f| f.is_some_and(|f| f >= 1.0)) { "Ready" } else { "" }; if text.0 != now { text.0 = now.into() } }
}

fn tell(rules: Res<Rules>, score: Res<Score>, mut all: Query<(&Tells, &mut Text)>) {
    for (t, mut text) in &mut all {
        let mut now = t.0.clone();
        for (c, n) in rules.0.counts.iter().zip(score.0.iter().copied().chain(std::iter::repeat(0))) { let name = format!("{{{c}}}"); if now.contains(&name) { now = now.replace(&name, &n.to_string()) } }
        if text.0 != now { text.0 = now }
    }
}

fn map(eye: Option<Res<Eye>>, maps: Query<(), With<Map_>>, you: Query<&Place, With<Player>>, things: Query<(&Place, &Mind)>, mut spots: Query<(&Spot, &mut Node, &mut Visibility)>) {
    if maps.is_empty() { return }
    let (Some(at), Some(eye)) = (you.iter().next().map(|p| p.at), eye) else { return };
    let (s, c) = f64::from(eye.way).sin_cos();
    let mut near: Vec<(f64, Vec2)> = things.iter().map(|(p, _)| p.at - at).filter(|v| v.x.hypot(v.y) < SEES).map(|v: Vector| (v.x.hypot(v.y), Vec2::new((v.x * s - v.y * c) as f32, -(v.x * c + v.y * s) as f32))).collect();
    near.sort_by(|a, b| a.0.total_cmp(&b.0));
    for (i, mut node, mut seen) in &mut spots {
        let Some((_, to)) = near.get(i.0) else { seen.set_if_neq(Visibility::Hidden); continue };
        let to = *to / SEES as f32 * (ROUND / 2.0 - 6.0) + Vec2::splat(ROUND / 2.0 - 4.5);
        (node.left, node.top) = (px(to.x), px(to.y));
        seen.set_if_neq(Visibility::Inherited);
    }
}

fn press(windows: Query<&Window>, mouse: Res<ButtonInput<MouseButton>>, touches: Res<Touches>, buttons: Query<(&Presses, &ComputedNode, &UiGlobalTransform)>, mut over: ResMut<OverButton>) {
    let now = windows.iter().next().filter(|_| !buttons.is_empty()).map_or((false, None), |w| {
        let on = |at: Vec2| buttons.iter().find(|(_, node, place)| node.contains_point(**place, at * w.scale_factor())).map(|(p, ..)| p.0);
        let (pointed, touched) = (w.cursor_position().and_then(on), touches.iter().find_map(|t| on(t.position())));
        (pointed.is_some() || touched.is_some(), touched.or(pointed.filter(|_| mouse.pressed(MouseButton::Left))))
    });
    if (over.0, over.1) != now { *over = OverButton(now.0, now.1) }
}

/// Out of the way while the game is built in, and through the eye of a small picture.
fn away(building: Res<Building>, _: Query<(), With<Sees>>, mut all: Query<&mut Visibility, With<OnScreen>>) {
    for mut seen in &mut all { seen.set_if_neq(if building.on { Visibility::Hidden } else { Visibility::Inherited }); }
}
