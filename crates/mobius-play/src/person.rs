//! The one you play, as its model, doing what it does: standing, running, in the air, and glad when it has won.
use crate::show::{Do, News, Origin, placed};
use bevy::prelude::*;
use bevy::world_serialization::{WorldAssetRoot, WorldInstanceReady};
use play_world::rules::What;
use play_world::{Moving, Pack, Place, Player, Playing, State};
use std::time::Duration;

/// How far a round of the run goes, in metres, so that feet stay where they land.
const STRIDE: f32 = 1.55;
const RUN: f32 = 0.66;

#[derive(Resource)]
struct Model { gltf: Handle<Gltf>, graph: Option<(Handle<AnimationGraph>, [AnimationNodeIndex; 5])> }
#[derive(Component)]
struct Doing(usize);
/// How squashed it is from landing, for a moment.
#[derive(Component, Default)]
struct Squash(f32);
#[derive(Component)]
struct Dressed;

pub fn plugin(app: &mut App) { app.add_systems(crate::show::Renew, fetch).add_systems(Update, (arrive, act, squash).chain().in_set(Do::Show)); }

fn fetch(mut commands: Commands, playing: Res<Playing>, renewed: Res<crate::live::Renewed>, assets: Res<AssetServer>) {
    let model = |pack: &Pack| pack.kind(&pack.game.play).and_then(|k| pack.kinds[k].look.model.clone());
    if !renewed.other(&playing.0, model) { return }
    commands.remove_resource::<Model>();
    if let Some(path) = model(&playing.0) { commands.insert_resource(Model { gltf: assets.load(format!("game://{path}")), graph: None }) }
}

fn arrive(mut commands: Commands, model: Option<ResMut<Model>>, gltfs: Res<Assets<Gltf>>, assets: Res<AssetServer>, origin: Res<Origin>, mut graphs: ResMut<Assets<AnimationGraph>>, who: Query<(Entity, &Place), (With<Player>, Without<Dressed>)>) {
    let Some(mut model) = model else { return };
    let (Some((e, place)), true) = (who.iter().next(), assets.is_loaded_with_dependencies(&model.gltf)) else { return };
    let Some(gltf) = gltfs.get(&model.gltf) else { return };
    if model.graph.is_none() {
        let clips = ["stand", "run", "rise", "drop", "cheer"].map(|name| gltf.named_animations.get(name).cloned().unwrap_or_default());
        let (graph, nodes) = AnimationGraph::from_clips(clips);
        let nodes: [AnimationNodeIndex; 5] = std::array::from_fn(|i| nodes[i]);
        model.graph = Some((graphs.add(graph), nodes));
    }
    let Some(scene) = gltf.default_scene.clone() else { return };
    // 3D builds a character facing -y, which is +z here; a game's 0 degrees is +x.
    commands.entity(e).insert((Dressed, placed(place, *origin), Visibility::Inherited)).with_children(|on| {
        on.spawn((Squash::default(), Transform::from_rotation(Quat::from_rotation_y(std::f32::consts::FRAC_PI_2)), Visibility::Inherited, WorldAssetRoot(scene))).observe(ready);
    });
}

fn ready(what: On<WorldInstanceReady>, mut commands: Commands, model: Res<Model>, below: Query<&Children>, mut players: Query<&mut AnimationPlayer>) {
    let Some((graph, nodes)) = &model.graph else { return };
    for e in below.iter_descendants(what.entity) {
        let Ok(mut player) = players.get_mut(e) else { continue };
        let mut change = AnimationTransitions::new();
        change.play(&mut player, nodes[0], Duration::ZERO).repeat();
        commands.entity(e).insert((AnimationGraphHandle(graph.clone()), change, Doing(0)));
    }
}

fn act(state: Res<State>, model: Option<Res<Model>>, who: Query<&Player>, mut players: Query<(&mut AnimationPlayer, &mut AnimationTransitions, &mut Doing)>) {
    let (Some(model), Some(p)) = (model, who.iter().next()) else { return };
    let Some((_, nodes)) = &model.graph else { return };
    let want = match p.moving { Moving::Rises => 2, Moving::Drops => 3, Moving::Runs => 1, Moving::Stands if *state == State::Won => 4, Moving::Stands => 0 };
    let speed = (p.speed.x as f32).hypot(p.speed.y as f32);
    for (mut player, mut change, mut doing) in &mut players {
        if doing.0 != want {
            let over = if want == 2 { 60 } else if want == 3 { 180 } else { 130 };
            let play = change.play(&mut player, nodes[want], Duration::from_millis(over));
            if want < 2 || want == 4 { play.repeat(); }
            doing.0 = want;
        }
        if want == 1 && let Some(run) = player.animation_mut(nodes[1]) { run.set_speed((speed / STRIDE * RUN).clamp(0.4, 3.0)); }
    }
}

fn squash(time: Res<Time>, news: Res<News>, mut who: Query<(&mut Squash, &mut Transform)>) {
    for (mut s, mut t) in &mut who {
        for what in &news.0 { match what { What::Landed(fast) => s.0 = (*fast as f32 / 60.0).min(0.2), What::Jumped => s.0 = -0.12, _ => {} } }
        s.0 *= (-time.delta_secs() * 11.0).exp();
        t.scale = Vec3::new(1.0 + s.0 * 0.6, 1.0 - s.0, 1.0 + s.0 * 0.6);
    }
}
