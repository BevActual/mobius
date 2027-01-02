//! A face that is alive: it blinks, its eyes go to who it looks at before its head does, its mouth makes the words it says, and
//! it smiles when you have won. By the names for the shapes of a face that most tools give (jawOpen, eyeBlinkLeft), and the
//! bones LeftEye and RightEye. Who has neither is left as they are.
use crate::alive::{Bones, Every, stands, turn};
use crate::build::Building;
use crate::live::Resting;
use crate::model::Dressed;
use crate::show::News;
use bevy::asset::AssetEventSystems;
use bevy::mesh::MeshTag;
use bevy::mesh::morph::{MeshMorphWeights, MorphAttributes, MorphWeights};
use bevy::prelude::*;
use play_world::rules::What;
use play_world::things::Known;
use play_world::{Mind, Player, Playing, State, Thing};
use std::sync::LazyLock;

/// The shapes of a face that are moved here; the two sides of one are moved as one, but for where the eyes look.
const SHAPES: [&str; 26] = ["jawopen", "mouthfunnel", "mouthpucker", "mouthclose", "mouthsmile", "mouthfrown", "mouthpress", "mouthlowerdown", "mouthupperup", "browinnerup", "browdown", "eyeblink", "eyewide", "eyesquint", "cheeksquint", "eyelookup", "eyelookdown", "eyelookinleft", "eyelookinright", "eyelookoutleft", "eyelookoutright", "tongueout", "mouthstretch", "browouterup", "nosesneer", "mouthshruglower"];
const JAW: usize = 0;
const FUNNEL: usize = 1;
const PUCKER: usize = 2;
const CLOSE: usize = 3;
const SMILE: usize = 4;
const PRESS: usize = 6;
const LOWER: usize = 7;
const UPPER: usize = 8;
const BROW_UP: usize = 9;
const BROW_DOWN: usize = 10;
const BLINK: usize = 11;
const WIDE: usize = 12;
const SQUINT: usize = 13;
const CHEEK: usize = 14;
const UP: usize = 15;
const DOWN: usize = 16;
const STRETCH: usize = 22;
const BROW_OUT: usize = 23;
const SNEER: usize = 24;
type Made = [f32; SHAPES.len()];
/// The faces of the moods (moods.json), in their order.
static MOODS: LazyLock<Vec<Made>> = LazyLock::new(|| play_world::moods::all().iter().map(|m| { let mut made = Made::default(); for (name, much) in &m.face { if let Some(s) = SHAPES.iter().position(|s| s == name) { made[s] = *much } } made }).collect());

/// Which of them a name is.
pub fn shape(name: &str) -> Option<usize> {
    let name = ["_L", "_R", ".L", ".R", "-L", "-R"].iter().find_map(|end| name.strip_suffix(end)).unwrap_or(name);
    let n: String = name.rsplit(['.', ':', '|']).next()?.chars().filter(char::is_ascii_alphabetic).collect::<String>().to_lowercase();
    let find = |n: &str| SHAPES.iter().position(|s| *s == n);
    find(&n).or_else(|| find(n.strip_suffix("left").or_else(|| n.strip_suffix("right"))?))
}

/// How far a shape has to move something to be kept, in metres, and how many are: of hair, which has many corners, only those that
/// move it well.
const KEPT: [(f32, usize); 2] = [(0.0004, SHAPES.len()), (0.003, 6)];
/// A face with the fifty-two shapes it usually comes with is ten times as large as all the rest of someone, and more than a
/// graphics card takes at once with a beard on it. Those that are moved here stay, both sides as one, where they move anything.
fn less(mesh: &mut Mesh, (least, many): (f32, usize)) {
    let Ok(Some(names)) = mesh.try_morph_target_names() else { return };
    if !names.iter().any(|n| shape(n).is_some()) || names.iter().all(|n| SHAPES.contains(&n.as_str())) { return }
    let which: Vec<Option<usize>> = names.iter().map(|n| shape(n)).collect();
    let Ok(all) = mesh.try_morph_targets() else { return };
    let corners = all.len() / which.len().max(1);
    if corners == 0 { return }
    let mut kept: Vec<(usize, Vec<MorphAttributes>, f32)> = Vec::new();
    for s in 0..SHAPES.len() {
        let mut from = which.iter().zip(all.chunks(corners)).filter(|(w, _)| **w == Some(s)).map(|(_, c)| c);
        let Some(first) = from.next() else { continue };
        let mut made = first.to_vec();
        for more in from { for (a, b) in made.iter_mut().zip(more) { a.position += b.position; a.normal += b.normal; a.tangent += b.tangent; } }
        let far = made.iter().map(|a| a.position.length()).fold(0.0, f32::max);
        kept.push((s, made, far));
    }
    let most = kept.iter().map(|k| k.2).fold(0.0, f32::max);
    let mut far: Vec<f32> = kept.iter().map(|k| k.2).collect();
    far.sort_by(|a, b| b.total_cmp(a));
    let least = least.min(most).max(far.get(many - 1).copied().unwrap_or(0.0));
    kept.retain(|k| k.2 >= least);
    let _ = mesh.try_set_morph_target_names(kept.iter().map(|k| SHAPES[k.0].to_owned()).collect());
    let _ = mesh.try_set_morph_targets(kept.into_iter().flat_map(|k| k.1).collect());
}
/// Before the graphics card hears of it.
fn lighter(mut came: MessageReader<AssetEvent<Mesh>>, mut meshes: ResMut<Assets<Mesh>>, mut weights: Query<&mut MorphWeights, Added<MorphWeights>>) {
    for e in came.read() { if let AssetEvent::Added { id } = e && let Some(mesh) = meshes.get_mut_untracked(*id) && matches!(mesh.try_has_morph_targets(), Ok(true)) {
        let hair = crate::flesh::is_hair(mesh);
        less(mesh, KEPT[usize::from(hair)]);
        if hair && let Some(made) = crate::flesh::beard(mesh) { *mesh = made }
    } }
    for mut w in &mut weights {
        let Some(first) = w.first_mesh().cloned() else { continue };
        let Some(many) = meshes.get(&first).and_then(|m| m.try_morph_target_names().ok().flatten()).map(<[String]>::len) else { continue };
        if many != w.weights().len() && let Ok(made) = MorphWeights::new(vec![0.0; many], Some(first)) { *w = made }
    }
}

/// How long the mouth takes for a letter, in seconds: as fast as people talk.
const LETTER: f32 = 0.064;
/// What the mouth does for a letter.
fn says(c: char) -> Made {
    let mut m = Made::default();
    let set: &[(usize, f32)] = match c.to_ascii_lowercase() {
        'a' | 'á' | 'à' | 'ä' => &[(JAW, 0.52), (LOWER, 0.3)],
        'e' | 'é' | 'è' => &[(JAW, 0.3), (STRETCH, 0.25), (SMILE, 0.18), (LOWER, 0.25)],
        'i' | 'y' => &[(JAW, 0.16), (SMILE, 0.32), (STRETCH, 0.2), (LOWER, 0.2)],
        'o' | 'ö' => &[(JAW, 0.36), (FUNNEL, 0.55)],
        'u' | 'w' | 'q' | 'ü' => &[(JAW, 0.14), (PUCKER, 0.7)],
        'm' | 'b' | 'p' => &[(CLOSE, 0.08), (PRESS, 0.55)],
        'f' | 'v' => &[(JAW, 0.1), (UPPER, 0.28), (PRESS, 0.15)],
        'l' | 't' | 'd' | 'n' => &[(JAW, 0.2), (LOWER, 0.15)],
        's' | 'z' | 'c' | 'x' => &[(JAW, 0.07), (STRETCH, 0.22), (LOWER, 0.28)],
        'r' | 'j' => &[(JAW, 0.16), (FUNNEL, 0.32)],
        'k' | 'g' | 'h' => &[(JAW, 0.24)],
        c if c.is_alphabetic() => &[(JAW, 0.3)],
        _ => &[],
    };
    for (s, much) in set { m[*s] = *much }
    m
}

/// The same for the same number, and anything from 0 to 1.
fn any(n: u32) -> f32 { let n = n.wrapping_mul(0x9E37_79B9); let n = (n ^ (n >> 15)).wrapping_mul(0x85EB_CA6B); ((n ^ (n >> 13)) >> 8) as f32 / 16_777_216.0 }
/// How closed the eyes are, `at` seconds from when they began to close: quickly shut, and slower open.
fn lids(at: f32) -> f32 { if at < 0.0 { 0.0 } else if at < 0.07 { at / 0.07 } else if at < 0.1 { 1.0 } else { (1.0 - (at - 0.1) / 0.13).max(0.0) } }

/// An eye that turns by itself: what it hangs on, which way is ahead of it, and how its bone is when it looks there.
#[derive(Clone, Copy)]
struct Eye { bone: Entity, ahead: Vec3, rest: Quat }
/// The face of someone, on what plays their moves.
#[derive(Component, Default)]
pub struct Face {
    eyes: [Option<Eye>; 2],
    /// What has shapes, and which of them each is.
    moved: Vec<(Entity, Vec<Option<usize>>)>,
    now: Made,
    /** How they feel, which comes and goes slower than what they do. */ feels: Made,
    own: u32, age: f32, blinks: (f32, u32), /** Where the eyes are, left and up, and where they stray to. */ looks: Vec2, strays: (Vec2, f32, u32),
    words: Vec<char>, said: f32, hurt: f32, happy: f32,
}

pub fn plugin(app: &mut App) {
    app.add_systems(Update, (know, again)).add_systems(PostUpdate, lighter.after(AssetEventSystems)).add_systems(PostUpdate, live.after(crate::alive::live).before(TransformSystems::Propagate));
}

/// What moves by shapes is not told to the graphics card in the picture it comes into view in, and Bevy tells it no more unless it
/// changes: then eyebrows stay where they were, or smear. So it counts as changed in the two pictures after.
#[derive(Component)]
struct Told(u8);
#[expect(clippy::type_complexity, reason = "what came into view, and what waits")]
fn again(mut commands: Commands, came: Query<(Entity, &ViewVisibility), (With<MeshMorphWeights>, Changed<ViewVisibility>)>, mut wait: Query<(Entity, &mut Told, &mut Mesh3d)>) {
    for (e, mut told, mut mesh) in &mut wait {
        mesh.set_changed();
        told.0 -= 1;
        if told.0 == 0 { commands.entity(e).remove::<Told>(); }
    }
    for (e, seen) in &came { if seen.get() { commands.entity(e).insert(Told(2)); } }
}

/// Someone came who has a face.
fn know(mut commands: Commands, bodies: Query<Entity, Added<Bones>>, below: Query<&Children>, names: Query<&Name>, shapes: Query<&MorphWeights>, all: Query<(&Transform, Option<&ChildOf>)>, meshes: Res<Assets<Mesh>>) {
    for body in &bodies {
        let mut face = Face { own: body.index_u32().wrapping_mul(7), hurt: 9.0, ..default() };
        for e in below.iter_descendants(body) {
            if let Ok(w) = shapes.get(e) && let Some(mesh) = w.first_mesh().and_then(|m| meshes.get(m)) && let Ok(Some(names)) = mesh.try_morph_target_names() {
                let which: Vec<Option<usize>> = names.iter().map(|n| shape(n)).collect();
                if which.iter().any(Option::is_some) { face.moved.push((e, which)) }
            }
            if let Ok(name) = names.get(e) {
                let side = match name.as_str().rsplit([':', '|']).next().unwrap_or_default().to_lowercase().replace(['_', '.', '-', ' '], "").as_str() { "lefteye" | "eyeleft" | "eyel" => 0, "righteye" | "eyeright" | "eyer" => 1, _ => continue };
                // It was just put there and has not moved yet, so it looks ahead.
                let mut stood = Quat::IDENTITY;
                let mut at = e;
                while at != body && let Ok((t, on)) = all.get(at) { stood = t.rotation * stood; let Some(on) = on else { break }; at = on.0 }
                if face.eyes[side].is_none() && let Ok((t, _)) = all.get(e) { face.eyes[side] = Some(Eye { bone: e, ahead: stood.inverse() * Vec3::Z, rest: t.rotation }) }
            }
        }
        if !face.moved.is_empty() || face.eyes.iter().any(Option::is_some) { commands.entity(body).insert(face); }
    }
}

#[expect(clippy::type_complexity, clippy::too_many_arguments, reason = "one look at who is there")]
fn live(time: Res<Time>, still: (Res<Building>, Res<Resting>), (playing, known): (Res<Playing>, Res<Known>), (state, voices): (Res<State>, Res<crate::voices::Voices>), news: Res<News>, mut faces: Query<(Entity, &Bones, &mut Face)>, mut bodies: ParamSet<(Every, Query<(Entity, &Transform), With<Bones>>)>, who: Query<(Option<&Player>, Option<&Thing>, Option<&Mind>), With<Dressed>>, (mut shapes, mut tags, below): (Query<&mut MorphWeights>, Query<&mut MeshTag>, Query<&Children>)) {
    let dt = time.delta_secs().min(0.1);
    let still = still.0.on || still.1.0;
    let held: Vec<(Entity, Transform)> = bodies.p1().iter().map(|(e, t)| (e, *t)).collect();
    let mut all = bodies.p0();
    for (body, bones, mut f) in &mut faces {
        let Ok((player, thing, mind)) = who.get(bones.whose) else { continue };
        let (Ok((root, _)), Some((_, held))) = (all.get(bones.whose), held.iter().find(|(e, _)| *e == body)) else { continue };
        let whole = (body, *root * *held);
        f.age += dt;
        f.said += dt;
        f.hurt += dt;
        for what in &news.0 {
            match what {
                What::Spoke(id, words) if if player.is_some() { **id == *play_world::code::YOU } else { thing.is_some_and(|t| t.id == *id) } => { f.words = words.chars().collect(); f.said = -0.12; }
                What::Hurt(id, _) if thing.is_some_and(|t| t.id == *id) => f.hurt = 0.0,
                What::Hearts(_, true) if player.is_some() => f.hurt = 0.0,
                _ => {}
            }
        }
        f.happy += (f32::from(u8::from(player.is_some() && *state == State::Won)) - f.happy) * (1.0 - (-dt * 5.0).exp());

        // Every few seconds, no two people at once.
        let (next, n) = f.blinks;
        if f.age > next + 0.3 { f.blinks = (f.age + 1.4 + 4.2 * any(f.own.wrapping_add(n)), n + 1) }
        let shut = lids(f.age - next);

        // The eyes stray a little, and sooner than the head turns they are on whoever it looks at.
        let (_, until, n) = f.strays;
        if f.age > until {
            let (a, b, c) = (any(f.own ^ (n * 3 + 1)), any(f.own ^ (n * 3 + 2)), any(f.own ^ (n * 3 + 3)));
            let far = if bones.sees.is_some() { 0.035 } else { 0.16 };
            f.strays = (Vec2::new(a - 0.5, (b - 0.5) * 0.6) * 2.0 * far, f.age + 0.35 + 2.2 * c, n + 1);
        }
        let mut to = f.strays.0;
        if let Some(Eye { bone, ahead, rest }) = f.eyes[0].or(f.eyes[1]) {
            if let Ok((mut t, _)) = all.get_mut(bone) { t.rotation = rest }
            let at = stands(bone, &all, whole);
            if let Some(sees) = bones.sees.filter(|_| !still) {
                let front = at.rotation * ahead;
                let side = Vec3::Y.cross(front).normalize_or(Vec3::X);
                let way = (sees - at.translation).normalize_or(front);
                let over = front.cross(side);
                to += Vec2::new(way.dot(side).atan2(way.dot(front)), way.dot(over).asin());
            }
        }
        let to = to.clamp(Vec2::new(-0.52, -0.38), Vec2::new(0.52, 0.34));
        let (was, quick) = (f.looks, 1.0 - (-dt * 38.0).exp());
        f.looks = was + (to - was) * quick;
        let looks = f.looks;
        for Eye { bone, ahead, rest } in f.eyes.into_iter().flatten() {
            if let Ok((mut t, _)) = all.get_mut(bone) { t.rotation = rest }
            let at = stands(bone, &all, whole);
            let front = at.rotation * ahead;
            let side = Vec3::Y.cross(front).normalize_or(Vec3::X);
            let over = front.cross(side);
            turn(bone, &mut all, whole, Quat::from_axis_angle(over, looks.x) * Quat::from_axis_angle(side, -looks.y) * at.rotation);
        }
        if f.moved.is_empty() { continue }

        // What it says, a letter going over into the next.
        let mut want = Made::default();
        // Aloud, the letters go by how much of it is said, and the mouth opens as far as it is loud.
        let aloud = voices.of(if player.is_some() { play_world::code::YOU } else { thing.map_or("", |t| &*t.id) }).and_then(|(line, t)| line.at(t));
        if let Some((_, far)) = aloud { f.said = (far * f.words.len() as f32).max(0.01) * LETTER }
        let letter = f.said / LETTER;
        if letter > 0.0 && letter < f.words.len() as f32 + 1.0 {
            let of = |i: usize| f.words.get(i).map_or(Made::default(), |c| says(*c));
            let (a, b, t) = (of(letter as usize), of(letter as usize + 1), letter.fract());
            // Not every one is said as loudly, and a word that matters lifts the brows.
            let loud = aloud.map_or_else(|| 0.75 + 0.45 * any(f.own ^ (letter as u32 / 5)), |(loud, _)| 0.35 + 1.2 * loud);
            for (i, w) in want.iter_mut().enumerate() { *w = (a[i] * (1.0 - t) + b[i] * t) * loud }
            // A voice that is loud comes from an open mouth, whatever the letter, unless that one needs the lips.
            if let Some((loud, _)) = aloud { let open = loud * (1.0 - 1.6 * want[PRESS]).max(0.0); want[JAW] = want[JAW].max(0.5 * open); want[LOWER] = want[LOWER].max(0.3 * open); want[UPPER] = want[UPPER].max(0.16 * open) }
            want[BROW_UP] += 0.3 * (any(f.own ^ (letter as u32 / 17 + 99)) - 0.45).max(0.0);
        } else if letter >= f.words.len() as f32 + 1.0 { f.words.clear() }
        // A rule's word goes before what they are doing, and that before how they are.
        let told = known.changed.get(thing.map_or(play_world::code::YOU, |t| &*t.id)).and_then(|c| c.feels).map(usize::from);
        let called = |name: &str| play_world::moods::named(name).ok().map(usize::from);
        let kind = if player.is_some() { playing.0.kind(&playing.0.game.play) } else { thing.map(|t| t.kind) };
        let own = kind.and_then(|k| playing.0.kinds[k].look.mood.as_deref()).and_then(called);
        let shows = mind.filter(|_| !still).and_then(Mind::shows);
        let mood = told.or_else(|| shows.filter(|s| s.1).and_then(|s| called(s.0))).or(own).or_else(|| shows.and_then(|s| called(s.0)));
        let feels = mood.and_then(|m| MOODS.get(m)).copied().unwrap_or_default();
        let speaks = !f.words.is_empty() && f.said > 0.0;
        let slow = 1.0 - (-dt * 4.5).exp();
        for (now, to) in f.feels.iter_mut().zip(feels) { *now += (to - *now) * slow }
        // While they speak the mouth is for the words, and the rest of the face for how they are.
        for (s, w) in want.iter_mut().enumerate() { *w += f.feels[s] * if speaks && matches!(s, JAW | FUNNEL | PUCKER | PRESS | LOWER | UPPER | STRETCH) { 0.3 } else { 1.0 } }
        let pain = (1.0 - f.hurt / 0.55).clamp(0.0, 1.0);
        want[BROW_DOWN] += pain * 0.8;
        want[SQUINT] += pain * 0.7;
        want[STRETCH] += pain * 0.5;
        want[SMILE] += f.happy * 0.65 + 0.04;
        want[CHEEK] += f.happy * 0.4;
        // Awake, and more so with someone to look at.
        want[WIDE] += (looks.y * 0.8).max(0.0) + if bones.sees.is_some() { 0.3 } else { 0.12 };
        let quick = 1.0 - (-dt * if aloud.is_some() { 38.0 } else { 26.0 }).exp();
        for (now, w) in f.now.iter_mut().zip(want) { *now += (w - *now) * quick }
        let mut now = f.now;
        now[BLINK] = shut.max(now[BLINK]);
        // The lids go with the eyes.
        now[UP] = (looks.y / 0.45).clamp(0.0, 1.0);
        now[DOWN] = f.feels[DOWN] + (-looks.y / 0.45).clamp(0.0, 1.0);
        let (left, right) = ((looks.x / 0.5).clamp(0.0, 1.0), (-looks.x / 0.5).clamp(0.0, 1.0));
        // To its own left the left eye goes out and the right one in.
        (now[17], now[18], now[19], now[20]) = (right, left, left, right);
        // The lines a face gets by it, deeper in someone old.
        let old = kind.and_then(|k| playing.0.kinds[k].look.person.as_ref()).and_then(|p| p.get("age")?.as_f64()).map_or(0.8, |a| 0.5 + 0.8 * ((a as f32 - 18.0) / 55.0).clamp(0.0, 1.0));
        let lines = [0.75 * now[BROW_OUT] + 0.6 * now[BROW_UP], now[BROW_DOWN] + 0.35 * now[SNEER] + 0.2 * now[BROW_UP], 0.9 * now[SQUINT] + 0.7 * now[CHEEK] + 0.25 * now[SMILE], 0.95 * now[SMILE] + 0.6 * now[SNEER] + 0.3 * now[UPPER]].map(|l| l * old);
        for (e, which) in &f.moved {
            // What is drawn hangs on what has the shapes.
            for part in below.get(*e).into_iter().flatten() { if let Ok(mut t) = tags.get_mut(*part) { t.set_if_neq(crate::lines::tag(lines)); } }
            let Ok(mut w) = shapes.get_mut(*e) else { continue };
            for (w, s) in w.weights_mut().iter_mut().zip(which) { if let Some(s) = s { *w = now[*s].clamp(0.0, 1.0) } }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_shapes_of_a_face_are_known_by_their_names() {
        for (name, is) in [("jawOpen", Some("jawopen")), ("eyeBlinkLeft", Some("eyeblink")), ("eyeBlink_R", Some("eyeblink")), ("mouthSmileRight", Some("mouthsmile")), ("Face.browInnerUp", Some("browinnerup")), ("eyeLookInLeft", Some("eyelookinleft")), ("eyeLookDownRight", Some("eyelookdown")), ("Key 1", None)] {
            assert_eq!(shape(name).map(|s| SHAPES[s]), is, "{name}");
        }
    }
    #[test]
    fn a_face_keeps_the_shapes_that_are_moved_both_sides_as_one() {
        let to = |x: f32| MorphAttributes::new(Vec3::X * x, Vec3::ZERO, Vec3::ZERO);
        let mut mesh = Mesh::new(bevy::render::render_resource::PrimitiveTopology::TriangleList, default());
        mesh.set_morph_target_names(["eyeBlinkLeft", "cheekPuff", "eyeBlinkRight", "jawOpen", "mouthPucker"].map(str::to_owned).to_vec());
        mesh.set_morph_targets([0.01, 0.0, 0.5, 0.5, 0.0, 0.02, 0.03, 0.03, 0.0, 0.0001].map(to).to_vec());
        less(&mut mesh, KEPT[0]);
        assert_eq!(mesh.morph_target_names().unwrap(), ["jawopen", "eyeblink"]);
        assert_eq!(mesh.morph_targets().unwrap().iter().map(|a| a.position.x).collect::<Vec<_>>(), [0.03, 0.03, 0.01, 0.02]);
    }
    #[test]
    fn a_mouth_opens_for_an_a_and_shuts_for_an_m() {
        assert!(says('a')[JAW] > 0.4 && says('M')[JAW] == 0.0 && says('m')[PRESS] > 0.4 && says('o')[FUNNEL] > 0.4);
        assert_eq!(says(' '), Made::default());
        assert!(lids(-1.0) == 0.0 && lids(0.08) == 1.0 && lids(0.17) > 0.0 && lids(0.4) == 0.0);
    }
}
