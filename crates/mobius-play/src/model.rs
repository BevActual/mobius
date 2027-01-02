//! What is a model made in 3D or brought from elsewhere (glTF), doing what it does: the one you play, what moves by
//! itself, and what only turns or sways where it stands.
use crate::build::Building;
use crate::live::Resting;
use crate::show::{Do, News, Origin, placed};
use bevy::prelude::*;
use bevy::world_serialization::{WorldAssetRoot, WorldInstanceReady};
use play_world::rules::What;
use play_world::{Mind, Moving, Place, Player, Playing, State, Thing};
use std::collections::HashMap;
use std::time::Duration;

/// How fast a run takes one, in metres a second, when its kind does not say.
const PACE: f32 = 2.35;

/// What one can be seen doing, and what its move may be called: 3D's names, and those most other tools give.
const DOES: [&[&str]; 6] = [&["stand", "idle", "breathe"], &["walk", "walking"], &["run", "running", "jog", "sprint"], &["rise", "jump", "jumping"], &["drop", "air", "fall", "falling"], &["cheer", "dance", "wave", "victory"]];
const STAND: usize = 0;
const WALK: usize = 1;
const RUN: usize = 2;
const RISE: usize = 3;
const DROP: usize = 4;
const CHEER: usize = 5;

/// The models the game's kinds are, by their files.
#[derive(Resource, Default)]
struct Models(HashMap<String, Model>);
struct Model { gltf: Handle<Gltf>, moves: Option<Moves> }
#[derive(Clone)]
struct Moves { graph: Handle<AnimationGraph>, of: [Option<AnimationNodeIndex>; 6] }
/// What is drawn as a model: which, and the part of it that is the model.
#[derive(Component)]
struct Dressed { model: String, body: Entity }
/// The part of something that plays its moves, and whose they are.
#[derive(Component)]
struct Doing { whose: Entity, now: Option<usize> }
/// How squashed the one you play is from landing, for a moment.
#[derive(Component, Default)]
pub struct Squash(f32);

pub fn plugin(app: &mut App) { app.init_resource::<Models>().add_systems(crate::show::Renew, fetch).add_systems(Update, (arrive, act, squash).chain().in_set(Do::Show)); }

fn fetch(playing: Res<Playing>, mut models: ResMut<Models>, assets: Res<AssetServer>) {
    let mut had = std::mem::take(&mut models.0);
    for path in playing.0.kinds.iter().filter_map(|k| k.look.model.clone()) {
        let model = had.remove(&path).unwrap_or_else(|| Model { gltf: assets.load(format!("game://{path}")), moves: None });
        models.0.insert(path, model);
    }
}

/// The words in a move's name: "Armature|Walk_Loop" is a walk.
fn is(name: &str, called: &[&str]) -> bool { name.to_lowercase().split(|c: char| !c.is_alphabetic()).any(|w| called.contains(&w)) }

fn moves(gltf: &Gltf, graphs: &mut Assets<AnimationGraph>) -> Option<Moves> {
    let mut named: Vec<(&str, &Handle<AnimationClip>)> = gltf.named_animations.iter().map(|(n, c)| (&**n, c)).collect();
    // The plainest name first: "Walk" before "Walk_Backward".
    named.sort_by_key(|(n, _)| (n.len(), *n));
    let found = DOES.map(|called| named.iter().find(|(n, _)| is(n, called)).map(|(_, c)| (*c).clone()));
    // What has one move that none of these names is, a windmill, goes on with it.
    let one = gltf.animations.first().filter(|_| found.iter().all(Option::is_none)).cloned();
    let mut graph = AnimationGraph::new();
    let root = graph.root;
    let mut of = found.map(|clip| clip.map(|c| graph.add_clip(c, 1.0, root)));
    if let Some(clip) = one { of[STAND] = Some(graph.add_clip(clip, 1.0, root)) }
    of.iter().any(Option::is_some).then(|| Moves { graph: graphs.add(graph), of })
}

type Bare<'w, 's> = Query<'w, 's, (Entity, &'static Place, Option<&'static Thing>, Has<Player>, Option<&'static Dressed>, Option<&'static play_world::drive::Car>), Or<(With<Thing>, With<Player>)>>;
fn arrive(mut commands: Commands, playing: Res<Playing>, mut models: ResMut<Models>, gltfs: Res<Assets<Gltf>>, assets: Res<AssetServer>, origin: Res<Origin>, mut graphs: ResMut<Assets<AnimationGraph>>, all: Bare) {
    if models.0.is_empty() { return }
    let pack = &playing.0;
    let you = pack.kind(&pack.game.play);
    for (e, place, thing, player, dressed, car) in &all {
        let want = (if let Some(c) = car { Some(c.kind) } else if player { you } else { thing.map(|t| t.kind) }).and_then(|k| pack.kinds[k].look.model.as_ref());
        if want == dressed.map(|d| &d.model) { continue }
        if let Some(was) = dressed { commands.entity(was.body).despawn(); commands.entity(e).remove::<Dressed>(); }
        let Some((path, model)) = want.and_then(|w| Some((w, models.0.get_mut(w)?))) else { continue };
        if !assets.is_loaded_with_dependencies(&model.gltf) { continue }
        let Some(gltf) = gltfs.get(&model.gltf) else { continue };
        if model.moves.is_none() { model.moves = moves(gltf, &mut graphs) }
        let Some(scene) = gltf.default_scene.clone() else { continue };
        // A model's front is +z, as glTF has it; a game's 0 degrees is +x.
        let body = commands.spawn((ChildOf(e), Transform::from_rotation(Quat::from_rotation_y(std::f32::consts::FRAC_PI_2)), Visibility::Inherited, WorldAssetRoot(scene))).observe(ready).id();
        if player && car.is_none() { commands.entity(body).insert(Squash::default()); commands.entity(e).insert((placed(place, *origin), Visibility::Inherited)); }
        commands.entity(e).insert(Dressed { model: path.clone(), body });
    }
}

fn ready(what: On<WorldInstanceReady>, mut commands: Commands, models: Res<Models>, whose: Query<(Entity, &Dressed)>, below: Query<&Children>, players: Query<(), With<AnimationPlayer>>) {
    let Some((whose, dressed)) = whose.iter().find(|(_, d)| d.body == what.entity) else { return };
    let Some(moves) = models.0.get(&dressed.model).and_then(|m| m.moves.as_ref()) else { return };
    for e in below.iter_descendants(what.entity).filter(|e| players.contains(*e)) {
        commands.entity(e).insert((AnimationGraphHandle(moves.graph.clone()), AnimationTransitions::new(), Doing { whose, now: None }));
    }
}

/// How fast one of its moves takes a kind, in metres a second.
fn pace(playing: &Playing, kind: Option<usize>, does: usize) -> f32 {
    kind.and_then(|k| playing.0.kinds[k].look.moves.iter().filter(|(n, v)| is(n, DOES[does]) && **v > 0.0).map(|(_, v)| *v as f32).next()).unwrap_or(if does == WALK { PACE * 0.45 } else { PACE })
}

#[expect(clippy::type_complexity, reason = "one look at all that moves")]
fn act(state: Res<State>, playing: Res<Playing>, models: Res<Models>, still: (Res<Building>, Res<Resting>), who: Query<(&Dressed, Option<&Player>, Option<&Mind>, Option<&Thing>)>, mut players: Query<(&mut AnimationPlayer, &mut AnimationTransitions, &mut Doing)>) {
    let you = playing.0.kind(&playing.0.game.play);
    let still = still.0.on || still.1.0;
    for (mut player, mut change, mut doing) in &mut players {
        let Ok((dressed, p, mind, thing)) = who.get(doing.whose) else { continue };
        let Some(moves) = models.0.get(&dressed.model).and_then(|m| m.moves.as_ref()) else { continue };
        let kind = if p.is_some() { you } else { thing.map(|t| t.kind) };
        let speed = p.map_or_else(|| mind.map_or(0.0, |m| m.speed as f32), |p| (p.speed.x as f32).hypot(p.speed.y as f32));
        // It walks while that is nearer to how fast it goes than a run is.
        let goes = if moves.of[WALK].is_some() && speed < (pace(&playing, kind, WALK) * pace(&playing, kind, RUN)).sqrt() { WALK } else { RUN };
        let want = match p.map(|p| p.moving) {
            _ if still => STAND,
            Some(Moving::Rises) => RISE,
            Some(Moving::Drops) => DROP,
            Some(Moving::Stands) if *state == State::Won => CHEER,
            Some(Moving::Stands) => STAND,
            Some(Moving::Runs) => goes,
            Some(Moving::Climbs) => WALK,
            None => if speed > 0.1 { goes } else { STAND },
        };
        // What it has no move for, it does as the nearest it has.
        let near: &[usize] = match want { WALK => &[WALK, RUN, STAND], RUN => &[RUN, WALK, STAND], RISE => &[RISE, DROP, STAND], DROP => &[DROP, RISE, STAND], CHEER => &[CHEER, STAND], _ => &[STAND] };
        let Some(does) = near.iter().copied().find(|d| moves.of[*d].is_some()) else {
            if doing.now.take().is_some() { player.stop_all(); }
            continue;
        };
        let Some(node) = moves.of[does] else { continue };
        if doing.now != Some(does) {
            let over = match does { _ if doing.now.is_none() => 0, RISE => 60, DROP => 180, _ => 130 };
            let play = change.play(&mut player, node, Duration::from_millis(over));
            if !matches!(does, RISE | DROP) { play.repeat(); }
            doing.now = Some(does);
        }
        if matches!(does, WALK | RUN) && let Some(goes) = player.animation_mut(node) { goes.set_speed((speed / pace(&playing, kind, does)).clamp(0.4, 3.0)); }
    }
}

fn squash(time: Res<Time>, news: Res<News>, mut who: Query<(&mut Squash, &mut Transform)>) {
    for (mut s, mut t) in &mut who {
        for what in &news.0 { match what { What::Landed(fast) => s.0 = (*fast as f32 / 60.0).min(0.2), What::Jumped => s.0 = -0.12, _ => {} } }
        s.0 *= (-time.delta_secs() * 11.0).exp();
        t.scale = Vec3::new(1.0 + s.0 * 0.6, 1.0 - s.0, 1.0 + s.0 * 0.6);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_move_is_known_by_the_words_in_its_name() {
        for (name, does) in [("idle", STAND), ("Armature|Walk_Loop", WALK), ("run", RUN), ("Jump_Start", RISE), ("mixamo.com|Falling Idle", DROP), ("air", DROP)] { assert!(is(name, DOES[does]), "{name}") }
        assert!(!is("trunk", DOES[RUN]));
    }
}
