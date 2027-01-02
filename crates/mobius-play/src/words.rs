//! What is written over the game: what is counted, how to play until you have moved, what a rule says, and the end.
use crate::build::Building;
use crate::show::{Do, News};
use bevy::prelude::*;
use bevy::text::FontSize;
use play_world::files::View;
use play_world::rules::{If, What};
use play_world::things::{Hearts, Known, Leaving};
use play_world::{Player, Playing, Rules, State};

const GOLD: Color = Color::srgb(1.0, 0.80, 0.42);

#[derive(Resource)]
pub struct Words { pub font: Handle<Font>, pub heart: Handle<Image>, /** The kind a rule waits for all of. */ of: Option<usize> }
#[derive(Component)]
struct Dot(i64);
#[derive(Component)]
struct Counted;
#[derive(Component)]
struct Hint(f32);
#[derive(Component)]
pub struct How;
#[derive(Component)]
struct Said(f32);
/// Everything written over the game: out of the way while it is built in.
#[derive(Component)]
pub struct Over;
/// What others write over it, which goes with them.
#[derive(Component)]
pub struct Lies;
pub fn shaded(font: &Handle<Font>, words: impl Into<String>, size: f32) -> impl Bundle { text(font, words, size) }
/// What is counted, at the top: below whatever lies over the game there (`Ask::Below`), in points.
#[derive(Component)]
pub struct AtTop;
#[derive(Resource, Default)]
pub struct Below(pub f32);
const TOP: f32 = 20.0;

pub fn plugin(app: &mut App) {
    app.init_resource::<Below>().add_systems(crate::show::Renew, write).add_systems(Update, (count, hearts, veil, hint, say, over, below).in_set(Do::Show));
}

fn text(font: &Handle<Font>, words: impl Into<String>, size: f32) -> impl Bundle { faded(font, words, size, 1.0) }
fn faded(font: &Handle<Font>, words: impl Into<String>, size: f32, seen: f32) -> impl Bundle {
    (Text::new(words), TextFont { font: font.clone().into(), font_size: FontSize::Px(size), ..default() }, TextColor(Color::WHITE.with_alpha(seen)), TextShadow { offset: Vec2::new(0.0, 1.0), color: Color::BLACK.with_alpha(0.35 * seen) })
}
/// Dark glass, as over the work in Mobius.
pub fn glass() -> BackgroundColor { BackgroundColor(Color::srgba(0.10, 0.10, 0.14, 0.42)) }

fn over(building: Res<Building>, past: Option<Res<play_world::back::Past>>, mut words: Query<(&mut Visibility, Has<How>), With<Over>>) {
    for (mut seen, how) in &mut words {
        // How to play is not for somebody who looks back, and the line to do that by is where it stands.
        let hidden = building.on || (how && past.as_ref().is_some_and(|p| p.stands()));
        seen.set_if_neq(if hidden { Visibility::Hidden } else { Visibility::Inherited });
    }
}

fn below(below: Res<Below>, mut tops: Query<&mut Node, With<AtTop>>) {
    let want = px(TOP + below.0);
    for mut at in &mut tops { if at.top != want { at.top = want } }
}

pub fn write(mut commands: Commands, had: Option<Res<Words>>, old: Query<(Entity, Has<How>), With<Over>>, renewed: Res<crate::live::Renewed>, mut fonts: ResMut<Assets<Font>>, mut images: ResMut<Assets<Image>>, playing: Res<Playing>, rules: Res<Rules>) {
    let heart = had.as_ref().map_or_else(|| images.add(heart()), |w| w.heart.clone());
    let font = had.map_or_else(|| fonts.add(Font::from_bytes(include_bytes!("../assets/Inter-SemiBold.ttf").to_vec())), |w| w.font.clone());
    // How to play is said once for a game, and again only when it is seen, and so looked about in, another way.
    let first = renewed.other(&playing.0, |p| p.game.camera.view);
    for (e, hint) in &old { if !hint || first { commands.entity(e).despawn() } }
    let of = rules.0.rules.iter().find_map(|r| match (r.when, r.only) { (If::AllLit(kind), _) | (If::Touches { .. }, Some(If::AllLit(kind))) => Some(kind), _ => None });
    let all = of.map_or(0, |k| playing.0.squares.values().flatten().filter(|t| playing.0.kind(&t.kind) == Some(k)).count());
    let pill = || (Node { padding: UiRect::axes(px(16), px(10)), column_gap: px(9), align_items: AlignItems::Center, border_radius: BorderRadius::MAX, ..default() }, glass());
    commands.spawn((Over, AtTop, Node { position_type: PositionType::Absolute, top: px(TOP), left: px(20), column_gap: px(10), ..default() })).with_children(|row| {
        // A game that says what is on its screen has that and no more.
        if playing.0.game.screen.is_some() { return }
        if playing.0.game.hearts > 0 { row.spawn(pill()).with_children(|on| { for i in 0..playing.0.game.hearts.min(10) { on.spawn((Heart(i, 1.0), Node { width: px(20), height: px(20), ..default() }, ImageNode::new(heart.clone()))); } }); }
        if all > 0 { row.spawn(pill()).with_children(|on| {
            if all <= 10 { for i in 0..all { on.spawn((Dot(i as i64), Node { width: px(13), height: px(13), border: UiRect::all(px(1.5)), border_radius: BorderRadius::MAX, ..default() }, BorderColor::all(Color::WHITE.with_alpha(0.75)), BackgroundColor(Color::NONE))); } }
            on.spawn((Counted, text(&font, "", 16.0)));
        }); }
    });
    let across = || Node { position_type: PositionType::Absolute, left: px(0), right: px(0), justify_content: JustifyContent::Center, ..default() };
    if first { commands.spawn((Over, How, Node { bottom: px(34), ..across() })).with_children(|on| {
        on.spawn((Hint(1.0), Node { padding: UiRect::axes(px(18), px(11)), border_radius: BorderRadius::MAX, ..default() }, glass())).with_child(text(&font, keys_of(&playing).unwrap_or_else(|| match playing.0.game.camera.view { _ if drives(&playing) => "Arrows or WASD to drive, Space to slide", View::Behind => "Arrows or WASD to run, Space to jump, drag to look around", View::Above | View::Side => "Arrows or WASD to run, Space to jump", View::Eyes => "WASD to walk, Space to jump, press to look around" }.to_owned()), 15.0));
    }); }
    commands.insert_resource(Words { font, heart, of });
}

/// The keys of a game that has chosen some of its own.
fn keys_of(playing: &Playing) -> Option<String> {
    use play_world::files::Feat;
    let pack = &playing.0;
    let can = &pack.kinds[pack.kind(&pack.game.play)?].can;
    if can.is_empty() || drives(playing) { return None }
    let all = can.iter().take(4).map(|c| format!("{} to {}", crate::screen::called(&c.key), match &c.to { Feat::Throw { .. } => "throw".into(), Feat::Swing { .. } => "swing".into(), Feat::Dash { .. } => "dash".into(), Feat::Block => "block".into(), Feat::Carry => "carry".into(), Feat::Make { what } => pack.kind(what).map_or_else(|| "make".into(), |k| format!("make {}", pack.kinds[k].name.to_lowercase())) }));
    Some(["WASD to run".to_owned()].into_iter().chain((pack.game.moves.jump > 0.0).then(|| "Space to jump".to_owned())).chain(all).collect::<Vec<_>>().join(", "))
}

fn count(words: Res<Words>, known: Res<Known>, playing: Res<Playing>, mut dots: Query<(&Dot, &mut BackgroundColor, &mut BorderColor)>, mut said: Query<&mut Text, With<Counted>>) {
    let Some(kind) = words.of else { return };
    let (lit, all) = (known.lit.get(&kind).copied().unwrap_or(0), known.all.get(&kind).copied().unwrap_or(0));
    for (dot, mut fill, mut edge) in &mut dots {
        let on = dot.0 < lit;
        fill.set_if_neq(BackgroundColor(if on { GOLD } else { Color::NONE }));
        edge.set_if_neq(BorderColor::all(if on { GOLD } else { Color::WHITE.with_alpha(0.75) }));
    }
    for mut t in &mut said {
        let now = format!("{lit} of {all} {}s", playing.0.kinds[kind].name.to_lowercase());
        if t.0 != now { t.0 = now }
    }
}

/// One of the hearts, and how much larger it is for a moment after it was lost or won back.
#[derive(Component)]
pub struct Heart(u32, f32);
impl Heart { pub fn new(n: u32) -> Heart { Heart(n, 1.0) } }
const RED: Color = Color::srgb(1.0, 0.36, 0.42);
/// A heart, white, to be coloured where it is shown.
fn heart() -> Image {
    use bevy::render::render_resource::{Extent3d, TextureDimension, TextureFormat};
    const N: u32 = 96;
    let inside = |x: f32, y: f32| { let a = x * x + y * y - 1.0; a * a * a - x * x * y * y * y < 0.0 };
    let data = (0..N * N).flat_map(|i| {
        let hits = (0..16).filter(|k| { let at = |v: u32, k: u32| ((v as f32 + (k as f32 + 0.5) / 4.0) / N as f32 * 2.0 - 1.0) * 1.22; inside(at(i % N, k % 4), -at(i / N, k / 4) + 0.1) }).count();
        [255, 255, 255, (hits * 255 / 16) as u8]
    }).collect();
    Image::new(Extent3d { width: N, height: N, depth_or_array_layers: 1 }, TextureDimension::D2, data, TextureFormat::Rgba8UnormSrgb, bevy::asset::RenderAssetUsages::RENDER_WORLD)
}
fn hearts(time: Res<Time>, now: Res<Hearts>, news: Res<News>, mut all: Query<(&mut Heart, &mut ImageNode, &mut UiTransform)>) {
    let changed = news.0.iter().any(|w| matches!(w, What::Hearts(..)));
    for (mut h, mut image, mut at) in &mut all {
        let want = if h.0 < now.0 { RED } else { Color::WHITE.with_alpha(0.28) };
        if image.color != want { image.color = want; if changed { h.1 = 1.7 } }
        h.1 += (1.0 - h.1) * (1.0 - (-time.delta_secs() * 7.0).exp());
        at.scale = Vec2::splat(h.1);
    }
}

/// Dark from one level to the next.
#[derive(Component)]
struct Veil(f32);
const DARK: f32 = 0.45;
fn veil(mut commands: Commands, time: Res<Time>, leaving: Res<Leaving>, news: Res<News>, mut veils: Query<(Entity, &mut Veil, &mut BackgroundColor)>) {
    let want = leaving.0.as_ref().map_or(0.0, |(_, left)| (1.0 - *left as f32 / DARK).clamp(0.0, 1.0));
    if veils.is_empty() {
        if want > 0.0 || news.0.iter().any(|w| matches!(w, What::Came(_))) { commands.spawn((Veil(want), GlobalZIndex(50), Node { position_type: PositionType::Absolute, width: percent(100), height: percent(100), ..default() }, BackgroundColor(Color::BLACK.with_alpha(want)))); }
        return;
    }
    for (e, mut v, mut back) in &mut veils {
        // As dark as it is on the way out; light again over half a second.
        v.0 = if want > 0.0 { want } else { v.0 - time.delta_secs() * 2.0 };
        if v.0 <= 0.0 { commands.entity(e).despawn(); continue }
        back.0 = Color::BLACK.with_alpha(v.0);
    }
}

fn drives(playing: &Playing) -> bool { playing.0.kind(&playing.0.game.play).is_some_and(|k| playing.0.kinds[k].drive.is_some()) }

/// How to play goes once you have.
fn hint(mut commands: Commands, time: Res<Time>, who: Query<&Player>, mut hints: Query<(Entity, &mut Hint, &mut BackgroundColor, &Children)>, mut colours: Query<&mut TextColor>) {
    let moved = who.iter().any(|p| p.speed.x.hypot(p.speed.y) > 1.0);
    for (e, mut h, mut back, below) in &mut hints {
        if !moved && h.0 >= 1.0 { continue }
        h.0 -= time.delta_secs() * 0.5;
        if h.0 <= 0.0 { commands.entity(e).despawn(); continue }
        let seen = (h.0 * 2.0).min(1.0);
        back.0 = glass().0.with_alpha(0.42 * seen);
        for c in below { if let Ok(mut t) = colours.get_mut(*c) { t.0 = Color::WHITE.with_alpha(seen) } }
    }
}

/// What a rule says comes up in the middle, and stays when the game is won.
fn say(mut commands: Commands, words: Res<Words>, time: Res<Time>, news: Res<News>, state: Res<State>, mut said: Query<(Entity, &mut Said, &Children)>, mut colours: Query<(&mut TextColor, &mut TextShadow)>) {
    let mut fresh = None;
    for what in &news.0 { if let What::Said(w) = what { fresh = Some(w.clone()) } }
    if fresh.is_some() || (state.is_changed() && *state == State::Going) {
        for (e, ..) in &said { commands.entity(e).despawn() }
        if fresh.is_none() { return }
    }
    if let Some(w) = fresh {
        let column = Node { position_type: PositionType::Absolute, bottom: percent(12), left: px(0), right: px(0), flex_direction: FlexDirection::Column, align_items: AlignItems::Center, row_gap: px(16), ..default() };
        commands.spawn((Over, Said(0.0), column)).with_children(|on| {
            on.spawn(faded(&words.font, w.to_string(), 46.0, 0.0));
            if *state == State::Won { on.spawn((Node { padding: UiRect::axes(px(18), px(11)), border_radius: BorderRadius::MAX, ..default() }, glass())).with_child(text(&words.font, "Press Enter to play again", 15.0)); }
        });
        return;
    }
    for (e, mut s, below) in &mut said {
        s.0 += time.delta_secs();
        let gone = if *state == State::Won { 1.0 } else { (4.0 - s.0).clamp(0.0, 1.0) };
        if gone <= 0.0 { commands.entity(e).despawn(); continue }
        for c in below { if let Ok((mut t, mut shade)) = colours.get_mut(*c) { let seen = (s.0 * 1.6).min(1.0) * gone; t.0 = Color::WHITE.with_alpha(seen); shade.color = Color::BLACK.with_alpha(0.35 * seen) } }
    }
}
