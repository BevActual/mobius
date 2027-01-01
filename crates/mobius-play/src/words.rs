//! What is written over the game: what is counted, how to play until you have moved, what a rule says, and the end.
use crate::build::Building;
use crate::show::{Do, News};
use bevy::prelude::*;
use bevy::text::FontSize;
use play_world::rules::{If, What};
use play_world::things::Known;
use play_world::{Player, Playing, Rules, State};

const GOLD: Color = Color::srgb(1.0, 0.80, 0.42);

#[derive(Resource)]
struct Words { font: Handle<Font>, /** The kind a rule waits for all of. */ of: Option<usize> }
#[derive(Component)]
struct Dot(i64);
#[derive(Component)]
struct Counted;
#[derive(Component)]
struct Hint(f32);
#[derive(Component)]
struct How;
#[derive(Component)]
struct Said(f32);
/// Everything written over the game: out of the way while it is built in.
#[derive(Component)]
struct Over;
/// What is counted, at the top: below whatever lies over the game there (`Ask::Below`), in points.
#[derive(Component)]
struct AtTop;
#[derive(Resource, Default)]
pub struct Below(pub f32);
const TOP: f32 = 20.0;

pub fn plugin(app: &mut App) {
    app.init_resource::<Below>().add_systems(crate::show::Renew, write).add_systems(Update, (count, hint, say, over, below).in_set(Do::Show));
}

fn text(font: &Handle<Font>, words: impl Into<String>, size: f32) -> impl Bundle { faded(font, words, size, 1.0) }
fn faded(font: &Handle<Font>, words: impl Into<String>, size: f32, seen: f32) -> impl Bundle {
    (Text::new(words), TextFont { font: font.clone().into(), font_size: FontSize::Px(size), ..default() }, TextColor(Color::WHITE.with_alpha(seen)), TextShadow { offset: Vec2::new(0.0, 1.0), color: Color::BLACK.with_alpha(0.35 * seen) })
}
/// Dark glass, as over the work in Mobius.
fn glass() -> BackgroundColor { BackgroundColor(Color::srgba(0.10, 0.10, 0.14, 0.42)) }

fn over(building: Res<Building>, mut words: Query<&mut Visibility, With<Over>>) {
    let want = if building.on { Visibility::Hidden } else { Visibility::Inherited };
    for mut seen in &mut words { seen.set_if_neq(want); }
}

fn below(below: Res<Below>, mut tops: Query<&mut Node, With<AtTop>>) {
    let want = px(TOP + below.0);
    for mut at in &mut tops { if at.top != want { at.top = want } }
}

fn write(mut commands: Commands, had: Option<Res<Words>>, old: Query<(Entity, Has<How>), With<Over>>, renewed: Res<crate::live::Renewed>, mut fonts: ResMut<Assets<Font>>, playing: Res<Playing>, rules: Res<Rules>) {
    let font = had.map_or_else(|| fonts.add(Font::from_bytes(include_bytes!("../assets/Inter-SemiBold.ttf").to_vec())), |w| w.font.clone());
    // How to play is said once for a game, and not again when it is changed.
    let first = renewed.was.is_none() || renewed.another;
    for (e, hint) in &old { if !hint || first { commands.entity(e).despawn() } }
    let of = rules.0.rules.iter().find_map(|(when, _)| match when { If::AllLit(kind) => Some(*kind), _ => None });
    let all = of.map_or(0, |k| playing.0.squares.values().flatten().filter(|t| playing.0.kind(&t.kind) == Some(k)).count());
    if all > 0 {
        commands.spawn((Over, AtTop, Node { position_type: PositionType::Absolute, top: px(TOP), left: px(20), padding: UiRect::axes(px(16), px(10)), column_gap: px(9), align_items: AlignItems::Center, border_radius: BorderRadius::MAX, ..default() }, glass())).with_children(|on| {
            if all <= 10 { for i in 0..all { on.spawn((Dot(i as i64), Node { width: px(13), height: px(13), border: UiRect::all(px(1.5)), border_radius: BorderRadius::MAX, ..default() }, BorderColor::all(Color::WHITE.with_alpha(0.75)), BackgroundColor(Color::NONE))); } }
            on.spawn((Counted, text(&font, "", 16.0)));
        });
    }
    let across = || Node { position_type: PositionType::Absolute, left: px(0), right: px(0), justify_content: JustifyContent::Center, ..default() };
    if first { commands.spawn((Over, How, Node { bottom: px(34), ..across() })).with_children(|on| {
        on.spawn((Hint(1.0), Node { padding: UiRect::axes(px(18), px(11)), border_radius: BorderRadius::MAX, ..default() }, glass())).with_child(text(&font, "Arrows or WASD to run, Space to jump, drag to look around", 15.0));
    }); }
    commands.insert_resource(Words { font, of });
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
