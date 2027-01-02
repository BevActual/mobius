//! What is a model made in 3D or brought from elsewhere (glTF), doing what it does: the one you play, what moves by
//! itself, and what only turns or sways where it stands.
use crate::alive::Bones;
use crate::build::Building;
use crate::live::Resting;
use crate::show::{Do, News, Origin, placed};
use bevy::animation::AnimationTargetId;
use bevy::prelude::*;
use bevy::world_serialization::{WorldAssetRoot, WorldInstanceReady};
use play_world::rules::What;
use play_world::{Mind, Moving, Place, Player, Playing, State, Thing};
use std::collections::{BTreeMap, HashMap};

/// How fast a run takes one, in metres a second, when its kind does not say.
const PACE: f32 = 2.35;

/// What one can be seen doing, by the word a game's files have for it, and what its move may be called: 3D's names, and
/// those most other tools give. Those from `THROW` on are done once, over what the legs do.
pub const DOES: [(&str, &[&str]); 12] = [
    ("stand", &["stand", "idle", "breathe"]), ("walk", &["walk", "walking"]), ("run", &["run", "running", "jog", "sprint"]), ("jump", &["rise", "jump", "jumping"]),
    ("fall", &["drop", "air", "fall", "falling"]), ("climb", &["climb", "climbing"]), ("cheer", &["cheer", "dance", "wave", "victory"]), ("block", &["block", "guard", "shield"]),
    ("throw", &["throw", "cast", "shoot", "punch"]), ("swing", &["swing", "sword", "attack", "slash", "punch", "chop"]), ("hurt", &["hurt", "hit", "damage", "react"]), ("dash", &["dash", "roll", "dodge"]),
];
const STAND: usize = 0;
const WALK: usize = 1;
const RUN: usize = 2;
const RISE: usize = 3;
const DROP: usize = 4;
const CLIMB: usize = 5;
const CHEER: usize = 6;
const BLOCK: usize = 7;
pub const THROW: usize = 8;
pub const SWING: usize = 9;
pub const HURT: usize = 10;
const DASH: usize = 11;
/// The bones that are left to the legs while the arms do something once, as the mask of a move has them.
const LEGS: u32 = 0;

/// The models the game's kinds are, by their files.
#[derive(Resource, Default)]
pub struct Models(HashMap<String, Model>);
struct Model { gltf: Handle<Gltf>, does: BTreeMap<String, String>, moves: Option<Moves> }
#[derive(Clone)]
struct Moves { graph: Handle<AnimationGraph>, of: [Option<Move>; DOES.len()], /** Every move it has, to see one. */ all: Vec<(String, Move)>, masked: bool }
#[derive(Clone, Copy)]
struct Move { whole: AnimationNodeIndex, /** With the arms and the head alone. */ above: AnimationNodeIndex, long: f32 }
/// What is drawn as a model: which, and the part of it that is the model.
#[derive(Component)]
pub struct Dressed { model: String, body: Entity }
/// The part of something that plays its moves, and whose they are: how much of each it does, how far through a step it is,
/// and what it does once.
#[derive(Component)]
pub struct Doing { pub whose: Entity, /** How much of it is standing, walking and running: with the legs, and with the arms. */ pub walks: [f32; 2], much: [f32; THROW], step: f32, speed: f32, once: Option<(Move, f32)>, /** One that is looked at while building. */ seen: Option<AnimationNodeIndex> }
/// One of someone's moves is shown by itself for a while: whose, and its name.
#[derive(Resource, Default)]
pub struct Show(pub Option<(std::sync::Arc<str>, String, f32)>);
/// How squashed the one you play is from landing, for a moment.
#[derive(Component, Default)]
pub struct Squash(f32);

pub fn plugin(app: &mut App) { app.init_resource::<Models>().init_resource::<Show>().add_systems(crate::show::Renew, fetch).add_systems(Update, (arrive, act, squash).chain().in_set(Do::Show)); }

fn fetch(playing: Res<Playing>, mut models: ResMut<Models>, assets: Res<AssetServer>) {
    let mut had = std::mem::take(&mut models.0);
    for (path, does) in playing.0.kinds.iter().filter_map(|k| Some((k.look.model.clone()?, &k.look.does))) {
        let mut model = had.remove(&path).unwrap_or_else(|| Model { gltf: assets.load(format!("game://{path}")), does: does.clone(), moves: None });
        if model.does != *does { model.does.clone_from(does); if let Some(m) = &mut model.moves { m.of = chosen(&m.all, does) } }
        models.0.insert(path, model);
    }
}

/// The words in a move's name: "Armature|Walk_Loop" is a walk.
fn is(name: &str, called: &[&str]) -> bool { name.to_lowercase().split(|c: char| !c.is_alphabetic()).any(|w| called.contains(&w)) }

/// Which move is for each thing it does: the one its kind says, or the one whose name does.
fn meant<'a>(named: &[&'a str], does: &BTreeMap<String, String>) -> [Option<&'a str>; DOES.len()] {
    DOES.map(|(word, called)| match does.get(word) {
        Some(name) => named.iter().find(|n| **n == name).copied(),
        None => called.iter().find_map(|c| named.iter().find(|n| is(n, &[c])).copied()),
    })
}

/// Those of its moves that are for something.
fn chosen(all: &[(String, Move)], does: &BTreeMap<String, String>) -> [Option<Move>; DOES.len()] {
    let names: Vec<&str> = all.iter().map(|(n, _)| &**n).collect();
    let mut of = meant(&names, does).map(|name| all.iter().find(|(n, _)| name == Some(n)).map(|(_, m)| *m));
    // What has one move that none of these names is, a windmill, goes on with it.
    if of.iter().all(Option::is_none) && does.is_empty() { of[STAND] = all.first().map(|(_, m)| *m) }
    of
}

fn moves(gltf: &Gltf, does: &BTreeMap<String, String>, graphs: &mut Assets<AnimationGraph>, clips: &Assets<AnimationClip>) -> Option<Moves> {
    let mut named: Vec<(&str, &Handle<AnimationClip>)> = gltf.named_animations.iter().map(|(n, c)| (&**n, c)).collect();
    // The plainest name first: "Walk" before "Walk_Backward".
    named.sort_by_key(|(n, _)| (n.len(), *n));
    let mut graph = AnimationGraph::new();
    let root = graph.root;
    let mut add = |clip: &Handle<AnimationClip>| Move { whole: graph.add_clip(clip.clone(), 1.0, root), above: graph.add_clip_with_mask(clip.clone(), 1 << LEGS, 1.0, root), long: clips.get(clip).map_or(1.0, AnimationClip::duration).max(0.01) };
    let all: Vec<(String, Move)> = named.iter().map(|(n, c)| ((*n).to_owned(), add(c))).collect();
    let mut of = chosen(&all, does);
    // One without a name at all.
    if all.is_empty() { of[STAND] = gltf.animations.first().map(&mut add) }
    (!all.is_empty() || of[STAND].is_some()).then(|| Moves { graph: graphs.add(graph), of, all, masked: false })
}

type Bare<'w, 's> = Query<'w, 's, (Entity, &'static Place, Option<&'static Thing>, Has<Player>, Option<&'static Dressed>, Option<&'static play_world::drive::Car>), Or<(With<Thing>, With<Player>)>>;
fn arrive(mut commands: Commands, playing: Res<Playing>, mut models: ResMut<Models>, gltfs: Res<Assets<Gltf>>, assets: Res<AssetServer>, origin: Res<Origin>, (mut graphs, clips): (ResMut<Assets<AnimationGraph>>, Res<Assets<AnimationClip>>), all: Bare) {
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
        if model.moves.is_none() { model.moves = moves(gltf, &model.does, &mut graphs, &clips) }
        let Some(scene) = gltf.default_scene.clone() else { continue };
        // A model's front is +z, as glTF has it; a game's 0 degrees is +x.
        let body = commands.spawn((ChildOf(e), Transform::from_rotation(Quat::from_rotation_y(std::f32::consts::FRAC_PI_2)), Visibility::Inherited, WorldAssetRoot(scene))).observe(ready).id();
        if player && car.is_none() { commands.entity(body).insert(Squash::default()); commands.entity(e).insert((placed(place, *origin), Visibility::Inherited)); }
        commands.entity(e).insert(Dressed { model: path.clone(), body });
    }
}

type Parts<'w, 's> = Query<'w, 's, (&'static Name, Option<&'static AnimationTargetId>)>;
#[expect(clippy::too_many_arguments, reason = "one look at what came")]
fn ready(what: On<WorldInstanceReady>, mut commands: Commands, mut models: ResMut<Models>, mut graphs: ResMut<Assets<AnimationGraph>>, whose: Query<(Entity, &Dressed)>, below: Query<&Children>, players: Query<(), With<AnimationPlayer>>, parts: Parts, skins: Query<&bevy::mesh::skinning::SkinnedMesh>, held: Query<(Option<&Name>, &Transform)>) {
    let Some((whose, dressed)) = whose.iter().find(|(_, d)| d.body == what.entity) else { return };
    let named: Vec<(Entity, &str)> = below.iter_descendants(what.entity).filter_map(|e| Some((e, parts.get(e).ok()?.0.as_str()))).collect();
    // Where it has bones, a shape called a head is not the head that turns.
    let joints: std::collections::HashSet<Entity> = below.iter_descendants(what.entity).filter_map(|e| skins.get(e).ok()).flat_map(|s| s.joints.iter().copied()).collect();
    let bones = Bones::of(whose, &named.into_iter().filter(|(e, _)| joints.is_empty() || joints.contains(e)).collect::<Vec<_>>());
    let Some(moves) = models.0.get_mut(&dressed.model).and_then(|m| m.moves.as_mut()) else { return };
    if !moves.masked && let Some(mut graph) = graphs.get_mut(&moves.graph) {
        moves.masked = true;
        // All but what hangs on the lowest bone of its back.
        let back = bones.as_ref().and_then(|b| b.back);
        let above: Vec<Entity> = back.into_iter().chain(back.into_iter().flat_map(|b| below.iter_descendants(b))).collect();
        for e in below.iter_descendants(what.entity).filter(|e| back.is_some() && !above.contains(e)) { if let Ok((_, Some(id))) = parts.get(e) { graph.add_target_to_mask_group(*id, LEGS) } }
    }
    for e in below.iter_descendants(what.entity).filter(|e| players.contains(*e)) {
        commands.entity(e).insert((AnimationGraphHandle(moves.graph.clone()), Doing { whose, walks: [1.0; 2], much: [0.0; THROW], step: 0.0, speed: 0.0, once: None, seen: None }));
    }
    if let Some(bones) = bones { commands.entity(what.entity).insert(bones); if let Some(rig) = crate::gait::Rig::of(what.entity, &below, &held) { commands.entity(what.entity).insert(rig); } }
}

/// Whether someone has a move of their own for this.
pub fn has(models: &Models, who: &Dressed, does: usize) -> bool { models.0.get(&who.model).and_then(|m| m.moves.as_ref()).is_some_and(|m| m.of[does].is_some()) }

/// How fast one of its moves takes a kind, in metres a second.
fn pace(playing: &Playing, kind: Option<usize>, does: usize) -> f32 {
    let usual = if does == WALK { PACE * 0.45 } else { PACE };
    let Some(look) = kind.map(|k| &playing.0.kinds[k].look) else { return usual };
    let name = meant(&look.moves.keys().map(String::as_str).collect::<Vec<_>>(), &look.does)[does];
    name.and_then(|n| look.moves.get(n)).filter(|v| **v > 0.0).map_or(usual, |v| *v as f32)
}

/// How much one stands, walks and runs at a speed, when walking and running take it so fast; a run or a walk alone does for both.
fn shares(speed: f32, walk: Option<f32>, run: Option<f32>) -> [f32; 3] {
    let Some(slow) = walk.or(run) else { return [1.0, 0.0, 0.0] };
    let goes = (speed / (slow * 0.6)).clamp(0.0, 1.0);
    let runs = match (walk, run) { (Some(w), Some(r)) if r > w => ((speed - w) / (r - w)).clamp(0.0, 1.0), (None, _) => 1.0, _ => 0.0 };
    [1.0 - goes, goes * (1.0 - runs), goes * runs]
}

#[expect(clippy::type_complexity, clippy::too_many_arguments, reason = "one look at all that moves")]
fn act(time: Res<Time>, state: Res<State>, playing: Res<Playing>, models: Res<Models>, news: Res<News>, still: (Res<Building>, Res<Resting>), mut show: ResMut<Show>, who: Query<(&Dressed, Option<&Player>, Option<&Mind>, Option<&Thing>)>, mut players: Query<(&mut AnimationPlayer, &mut Doing)>) {
    let you = playing.0.kind(&playing.0.game.play);
    let still = still.0.on || still.1.0;
    let dt = time.delta_secs();
    if let Some((_, _, left)) = &mut show.0 { *left -= dt; if *left <= 0.0 { show.0 = None } }
    for (mut player, mut doing) in &mut players {
        let Ok((dressed, p, mind, thing)) = who.get(doing.whose) else { continue };
        let Some(moves) = models.0.get(&dressed.model).and_then(|m| m.moves.as_ref()) else { continue };
        let kind = if p.is_some() { you } else { thing.map(|t| t.kind) };
        // One is looked at by itself.
        let seen = show.0.as_ref().filter(|(id, ..)| still && thing.map_or(&**id == "you", |t| t.id == *id)).and_then(|(_, name, _)| moves.all.iter().find(|(n, _)| n == name)).map(|(_, m)| m.whole);
        if seen != doing.seen || seen.is_some() {
            if seen != doing.seen { player.stop_all(); (doing.seen, doing.much, doing.once) = (seen, [0.0; THROW], None); }
            if let Some(node) = seen { doing.walks = [0.0; 2]; player.play(node).set_weight(1.0).repeat(); continue }
        }
        let speed = if still { 0.0 } else { p.map_or_else(|| mind.map_or(0.0, |m| m.speed as f32), |p| (p.speed.x as f32).hypot(p.speed.y as f32)) };
        doing.speed += (speed - doing.speed) * (1.0 - (-dt * 16.0).exp());
        let (walk, run) = (pace(&playing, kind, WALK), pace(&playing, kind, RUN));
        let mut want = [0.0; THROW];
        // What it has no move for, it does as the nearest it has.
        let nearest = |ways: &[usize]| ways.iter().copied().find(|d| moves.of[*d].is_some());
        let in_air = match p.map(|p| p.moving) { _ if still => None, Some(Moving::Rises) => nearest(&[RISE, DROP]), Some(Moving::Drops) => nearest(&[DROP, RISE]), Some(Moving::Climbs) => nearest(&[CLIMB, WALK, RUN]), Some(Moving::Stands) if *state == State::Won => nearest(&[CHEER]), _ => None };
        if let Some(does) = in_air { want[does] = 1.0 } else {
            let [a, b, c] = shares(doing.speed, moves.of[WALK].map(|_| walk), moves.of[RUN].map(|_| run));
            (want[STAND], want[WALK], want[RUN]) = (a, b, c);
            if moves.of[STAND].is_none() && a < 1.0 { want[STAND] = 0.0 }
            if p.is_some_and(|p| p.feats.blocks) && moves.of[BLOCK].is_some() && speed < 0.5 { want = [0.0; THROW]; want[BLOCK] = 1.0 }
        }
        // Up it goes at once; the rest flows over.
        let quick = if want[RISE] > 0.0 { 32.0 } else if want[DROP] > 0.0 { 9.0 } else { 15.0 };
        let ease = if doing.much.iter().all(|m| *m == 0.0) { 1.0 } else { 1.0 - (-dt * quick).exp() };
        for (m, w) in doing.much.iter_mut().zip(want) { *m += (w - *m) * ease; if *m < 0.004 && w == 0.0 { *m = 0.0 } }
        // Both feet are where they are in a walk and in a run, so that one can become the other halfway.
        let long = |does: usize| moves.of[does].map_or(1.0, |m| m.long);
        let (w, r) = (doing.much[WALK], doing.much[RUN]);
        let stride = if w + r > 0.0 { (w * walk * long(WALK) + r * run * long(RUN)) / (w + r) } else { run * long(RUN) };
        let climbs = p.is_some_and(|p| p.moving == Moving::Climbs);
        let quick = if climbs { p.map_or(0.0, |p| p.speed.z.abs() as f32) } else { doing.speed };
        doing.step = (doing.step + (quick / stride.max(0.05)).min(4.0) * dt).fract();
        // Once: with the arms alone while the legs have something to do.
        let named = |id: &std::sync::Arc<str>| thing.is_some_and(|t| t.id == *id);
        for what in &news.0 {
            let does = match what { What::Threw(..) if p.is_some() => THROW, What::Swung(..) if p.is_some() => SWING, What::Dashed if p.is_some() => DASH, What::Hearts(_, true) if p.is_some() => HURT, What::Hurt(id, _) if named(id) => HURT, _ => continue };
            if let Some(m) = moves.of[does] {
                if let Some((was, _)) = doing.once { player.stop(was.whole); player.stop(was.above); }
                doing.once = Some((m, 0.0));
            }
        }
        if p.is_some() && news.0.contains(&What::Jumped) && let Some(m) = moves.of[RISE] { player.stop(m.whole); }
        let arms = speed > 0.4 || in_air.is_some();
        let mut over = 0.0;
        if let Some((m, mut at)) = doing.once {
            // No longer than one waits for it: a long one is done quicker.
            at += dt * (m.long / 0.7).clamp(1.0, 2.5);
            over = (at / 0.07).min((m.long - at) / 0.16).clamp(0.0, 1.0) * 0.985;
            doing.once = if at >= m.long { None } else { Some((m, at)) };
            for (node, much) in [(m.above, if arms { over } else { 0.0 }), (m.whole, if arms { 0.0 } else { over })] {
                if doing.once.is_none() || much == 0.0 { player.stop(node); } else { player.play(node).set_weight(much).set_speed(0.0).set_seek_time(at); }
            }
        }
        // What it stands, walks and runs with, of all it does now.
        let all: f32 = doing.much.iter().sum();
        let legs = if all > 0.0 { (doing.much[STAND] + doing.much[WALK] + doing.much[RUN]) / all } else { 1.0 };
        doing.walks = [if arms { legs } else { legs * (1.0 - over) }, legs * (1.0 - over)];
        for (does, much) in doing.much.iter().enumerate() {
            let Some(m) = moves.of[does] else { continue };
            // Two names can be one move, which then goes by the one it is most.
            if doing.much.iter().enumerate().any(|(other, o)| other != does && moves.of[other].is_some_and(|n| n.whole == m.whole) && (*o > *much || *o == *much && other < does)) { continue }
            if *much <= 0.0 { if doing.once.is_none_or(|(o, _)| o.whole != m.whole) { player.stop(m.whole); } continue }
            if doing.once.is_some_and(|(o, _)| o.whole == m.whole) { continue }
            let steps = matches!(does, WALK | RUN | CLIMB);
            let fresh = !player.is_playing_animation(m.whole);
            let one = if fresh { player.start(m.whole) } else { player.play(m.whole) };
            one.set_weight(much * (1.0 - over));
            if steps { one.set_speed(0.0).set_seek_time(doing.step * m.long); }
            if !matches!(does, RISE | DROP) { one.repeat(); }
        }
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
        for (name, does) in [("idle", STAND), ("Armature|Walk_Loop", WALK), ("run", RUN), ("Jump_Start", RISE), ("mixamo.com|Falling Idle", DROP), ("air", DROP)] { assert!(is(name, DOES[does].1), "{name}") }
        assert!(!is("trunk", DOES[RUN].1));
        let all = ["Idle", "Stroll", "Jog"];
        assert_eq!(meant(&all, &BTreeMap::new())[..3], [Some("Idle"), None, Some("Jog")]);
        assert_eq!(DOES.map(|(word, _)| word), play_world::files::DOES);
        let said = BTreeMap::from([("walk".to_owned(), "Stroll".to_owned()), ("run".to_owned(), String::new())]);
        assert_eq!(meant(&all, &said)[..3], [Some("Idle"), Some("Stroll"), None]);
    }
    #[test]
    fn standing_walking_and_running_flow_into_each_other() {
        for speed in [0.0f32, 0.3, 1.0, 2.0, 3.0, 9.0] { assert!((shares(speed, Some(1.2), Some(3.0)).iter().sum::<f32>() - 1.0).abs() < 1e-5) }
        assert_eq!(shares(0.0, Some(1.2), Some(3.0)), [1.0, 0.0, 0.0]);
        assert_eq!(shares(1.2, Some(1.2), Some(3.0)), [0.0, 1.0, 0.0]);
        assert_eq!(shares(3.0, Some(1.2), Some(3.0)), [0.0, 0.0, 1.0]);
        assert_eq!(shares(3.0, None, None), [1.0, 0.0, 0.0]);
        assert!(shares(0.5, None, Some(3.0))[2] > 0.2);
    }
}
