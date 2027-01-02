//! A flat game as it is seen (play_world::flat): pictures that stand on one upright sheet, drawings one after the other for
//! what each of them does, painted ground with its edges, and layers near and far that go by as fast as they are far off.
//! While building, the layers can be looked at from aside, one behind the other (`Depths`).
use crate::build::Building;
use crate::live::{Renewed, Resting, say};
use crate::look::{Lies, Pictures};
use crate::show::{Do, Origin, Renew, placed};
use crate::{Models, gl};
use bevy::asset::RenderAssetUsages;
use bevy::light::{NotShadowCaster, NotShadowReceiver};
use bevy::mesh::Indices;
use bevy::prelude::*;
use bevy::render::render_resource::PrimitiveTopology;
use bevy::window::PrimaryWindow;
use play_world::flat::{At, Layer, Painted, piece, strip};
use play_world::{Lit, Mind, Moving, Pack, Place, Player, Playing, State, Thing, Vector};
use serde_json::json;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::Arc;

/// What one can be seen doing, by the names its drawings may have.
const STAND: &[&str] = &["stand", "idle"];
const WALK: &[&str] = &["walk", "run"];
const RUN: &[&str] = &["run", "walk"];
const RISE: &[&str] = &["jump", "rise", "fall"];
const DROP: &[&str] = &["fall", "drop", "jump"];
const CLIMB: &[&str] = &["climb", "walk", "run"];
const CHEER: &[&str] = &["cheer", "stand"];
/// Nearer to the eye than the sheet, or behind it, by so much that one is drawn over the other.
const BEHIND: f32 = -0.05;
const BEFORE: f32 = 0.05;
const YOU: f32 = 0.1;
/// Squares of ground along that are drawn in one go.
const PIECE: i32 = 32;
/// How far from each other the sheets stand when they are looked at from aside, in parts of how high one sees.
const APART: f32 = 0.42;

/// What the drawings and layers are drawn with, kept while their files are what they are.
#[derive(Resource, Default)]
pub struct Drawn { cloth: HashMap<(Arc<str>, Lies), (Handle<Image>, Handle<StandardMaterial>, f32)>, meshes: HashMap<(usize, String, u32), Handle<Mesh>> }
impl Drawn {
    /// What a picture is drawn with, and how wide it is for its height.
    fn cloth(&mut self, path: &str, lies: Lies, pictures: &mut Pictures, from: &Models, images: &mut Assets<Image>, materials: &mut Assets<StandardMaterial>) -> Option<(Handle<StandardMaterial>, f32)> {
        let key = (Arc::from(path), lies);
        if !self.cloth.contains_key(&key) {
            let image = pictures.lying(&key.0, lies, &from.0, images)?;
            let size = images.get(&image)?.texture_descriptor.size;
            let material = materials.add(StandardMaterial { base_color: Color::WHITE, base_color_texture: Some(image.clone()), unlit: true, alpha_mode: AlphaMode::Blend, cull_mode: None, fog_enabled: false, ..default() });
            self.cloth.insert(key.clone(), (image, material, size.width as f32 / size.height.max(1) as f32));
        }
        self.cloth.get(&key).map(|(_, m, a)| (m.clone(), *a))
    }
    /// A picture that is another now is taken up when what it is drawn with is looked at again.
    pub fn again(&self, path: &str, materials: &mut Assets<StandardMaterial>) {
        for (_, (_, m, _)) in self.cloth.iter().filter(|((p, _), _)| **p == *path) { if let Some(mut m) = materials.get_mut(m) { m.double_sided = false } }
    }
}

/// An upright piece of a picture: from the left, the foot up, and which part of the picture.
fn sheet(at: Rect, on: Rect) -> Mesh { sheets(&[(at, on)]) }
fn sheets(all: &[(Rect, Rect)]) -> Mesh {
    let (mut p, mut uv, mut sides) = (Vec::new(), Vec::new(), Vec::new());
    for (at, on) in all {
        let n = p.len() as u32;
        p.extend([[at.min.x, at.min.y, 0.0], [at.max.x, at.min.y, 0.0], [at.max.x, at.max.y, 0.0], [at.min.x, at.max.y, 0.0]]);
        uv.extend([[on.min.x, on.max.y], [on.max.x, on.max.y], [on.max.x, on.min.y], [on.min.x, on.min.y]]);
        sides.extend([n, n + 1, n + 2, n, n + 2, n + 3]);
    }
    let out = vec![[0.0, 0.0, 1.0]; p.len()];
    Mesh::new(PrimitiveTopology::TriangleList, RenderAssetUsages::RENDER_WORLD).with_inserted_attribute(Mesh::ATTRIBUTE_POSITION, p).with_inserted_attribute(Mesh::ATTRIBUTE_NORMAL, out).with_inserted_attribute(Mesh::ATTRIBUTE_UV_0, uv).with_inserted_indices(Indices::U32(sides))
}

pub fn plugin(app: &mut App) {
    app.init_resource::<Drawn>().init_resource::<Ground>().init_resource::<Depths>();
    app.add_systems(Renew, (again, spread).chain());
    app.add_systems(Update, ((arrive, act).chain(), lay, (turn_aside, layers, clip, frames).chain()).in_set(Do::Show).run_if(|p: Res<Playing>| p.0.game.flat.is_some()));
    app.add_systems(Update, pick.in_set(Do::Keys).run_if(|d: Res<Depths>| d.on));
}

fn again(playing: Res<Playing>, mut drawn: ResMut<Drawn>, mut depths: ResMut<Depths>) { drawn.meshes.clear(); if playing.0.game.flat.is_none() { *depths = Depths::default() } }

// ---- What stands there ----------------------------------------------------------------------------------------------------

/// The part of something that is its picture, and what it does now.
#[derive(Component)]
struct Plays { whose: Entity, kind: usize, now: Option<(&'static [&'static str], String)>, since: f32, frame: u32, near: f32 }
#[derive(Component)]
struct Dressed;

type Bare<'w, 's> = Query<'w, 's, (Entity, &'static Place, Option<&'static Thing>, Has<Player>, Has<Mind>), (Or<(With<Thing>, With<Player>)>, Without<Dressed>)>;
fn arrive(mut commands: Commands, playing: Res<Playing>, origin: Res<Origin>, all: Bare) {
    for (e, place, thing, player, mind) in &all {
        let Some(k) = thing.map(|t| t.kind).or_else(|| if player { playing.0.kind(&playing.0.game.play) } else { None }) else { continue };
        let kind = &playing.0.kinds[k];
        if kind.look.drawn.is_none() { continue }
        let near = if player { YOU } else if mind || kind.body.does != play_world::files::Does::Nothing || kind.body.near.is_some() { BEFORE } else { BEHIND };
        // Each a hair from the next, so that two in one place do not change places.
        let near = near + thing.map_or(0.0, |t| (t.id.bytes().fold(0u32, |n, b| n.wrapping_mul(31).wrapping_add(u32::from(b))) % 997) as f32 * 2e-5);
        if player { commands.entity(e).insert((placed(place, *origin), Visibility::Inherited)); }
        commands.entity(e).insert(Dressed).with_child((Plays { whose: e, kind: k, now: None, since: 0.0, frame: 0, near }, Transform::from_xyz(0.0, 0.0, near), Visibility::Inherited, NotShadowCaster, NotShadowReceiver));
    }
}

type Who<'w, 's> = Query<'w, 's, (Option<&'static Player>, Option<&'static Mind>, Has<Lit>, &'static Transform), Without<Plays>>;
#[expect(clippy::too_many_arguments, reason = "a system takes what it reads")]
fn act(mut commands: Commands, time: Res<Time>, playing: Res<Playing>, state: Res<State>, still: (Res<Building>, Res<Resting>), who: Who, mut drawn: ResMut<Drawn>, mut pictures: ResMut<Pictures>, from: Res<Models>, mut images: ResMut<Assets<Image>>, mut materials: ResMut<Assets<StandardMaterial>>, mut meshes: ResMut<Assets<Mesh>>, mut all: Query<(Entity, &mut Plays, &mut Transform)>) {
    let pack = &playing.0;
    let lies = if pack.game.flat.is_some_and(|f| f.dots) { Lies::Dots } else { Lies::Once };
    let (building, rests) = (still.0.on, still.1.0);
    for (e, mut plays, mut at) in &mut all {
        let Ok((p, mind, lit, stands)) = who.get(plays.whose) else { continue };
        let Some(kind) = pack.kinds.get(plays.kind) else { continue };
        let Some(of) = &kind.look.drawn else { continue };
        let want = match (p.map(|p| p.moving), mind) {
            _ if building => STAND,
            (Some(Moving::Rises), _) => RISE,
            (Some(Moving::Drops), _) => DROP,
            (Some(Moving::Runs), _) => RUN,
            (Some(Moving::Climbs), _) => CLIMB,
            (Some(Moving::Stands), _) if *state == State::Won => CHEER,
            (None, Some(m)) if m.speed > 0.1 => if m.speed > 2.0 { RUN } else { WALK },
            _ => STAND,
        };
        let name = |called: &[&str]| called.iter().find_map(|c| of.moves.keys().find(|n| n.eq_ignore_ascii_case(c)));
        let lights = lit.then(|| of.moves.keys().find(|n| n.eq_ignore_ascii_case("lit"))).flatten();
        let Some(does) = lights.or_else(|| name(want)).or_else(|| name(STAND)).or_else(|| of.moves.keys().next()) else { continue };
        let Some(shown) = strip(kind, &[does]) else { continue };
        let fresh = plays.now.as_ref().is_none_or(|(w, n)| *w != want || n != does);
        // Held still on a ladder, its drawing stays.
        let goes = !rests && !p.is_some_and(|p| p.moving == Moving::Climbs && p.speed.z.abs() < 0.1 && p.speed.x.abs() < 0.1);
        plays.since = if fresh { 0.0 } else if goes { plays.since + time.delta_secs() } else { plays.since };
        let n = (plays.since * shown.a_second as f32) as u32;
        // A jump is gone through once, and the rest again and again.
        let frame = if want == RISE || want == DROP { n.min(shown.drawings - 1) } else { n % shown.drawings };
        if fresh || frame != plays.frame {
            let Some((material, _)) = drawn.cloth(&shown.picture, lies, &mut pictures, &from, &mut images, &mut materials) else { continue };
            let mesh = drawn.meshes.entry((plays.kind, does.clone(), frame)).or_insert_with(|| {
                let (wide, one) = (of.wide as f32, 1.0 / shown.drawings as f32);
                meshes.add(sheet(Rect::new(-wide / 2.0, 0.0, wide / 2.0, of.high as f32), Rect::new(frame as f32 * one, 0.0, (frame + 1) as f32 * one, 1.0)))
            }).clone();
            if fresh { commands.entity(e).insert((Mesh3d(mesh), MeshMaterial3d(material))); } else { commands.entity(e).insert(Mesh3d(mesh)); }
            (plays.now, plays.frame) = (Some((want, does.clone())), frame);
        }
        // Who looks about is drawn from the side it goes to, and always towards the eye.
        let now = if p.is_some() || mind.is_some() {
            let left = (stands.rotation * Vec3::X).x < -1e-3;
            let back = stands.rotation.inverse();
            Transform { translation: back * Vec3::new(0.0, 0.0, plays.near), rotation: back, scale: Vec3::new(if left { -1.0 } else { 1.0 }, 1.0, 1.0) }
        } else { Transform::from_xyz(0.0, 0.0, plays.near) };
        if *at != now { *at = now }
    }
}

// ---- Painted ground ---------------------------------------------------------------------------------------------------------

/// The ground as it is drawn: what the files have, or what is being painted.
#[derive(Resource, Default)]
pub struct Ground { pub now: Painted, /** Pieces that are to be drawn again. */ other: BTreeSet<i32>, drawn: HashMap<i32, Vec<Entity>>, clip: Option<[f64; 4]> }
impl Ground {
    pub fn put(&mut self, at: At, kind: Option<usize>) -> bool {
        if self.now.is(at) == kind { return false }
        match kind { Some(k) => { self.now.0.insert(at, k); } None => { self.now.0.remove(&at); } }
        self.other.extend([at.0 - 1, at.0, at.0 + 1].map(|x| x.div_euclid(PIECE)));
        true
    }
    fn all(&mut self) { let all: Vec<i32> = self.now.0.keys().map(|a| a.0.div_euclid(PIECE)).chain(self.drawn.keys().copied()).collect(); self.other.extend(all) }
}
fn spread(playing: Res<Playing>, mut ground: ResMut<Ground>, renewed: Res<Renewed>) {
    if !renewed.other(&playing.0, |p| (p.painted.clone(), p.game.flat, p.kinds.clone())) { return }
    ground.now = (*playing.0.painted).clone();
    ground.all();
}
#[expect(clippy::too_many_arguments, reason = "a system takes what it reads")]
fn lay(mut commands: Commands, playing: Res<Playing>, origin: Res<Origin>, mut had: Local<Origin>, mut ground: ResMut<Ground>, mut drawn: ResMut<Drawn>, mut pictures: ResMut<Pictures>, from: Res<Models>, mut images: ResMut<Assets<Image>>, mut materials: ResMut<Assets<StandardMaterial>>, mut meshes: ResMut<Assets<Mesh>>) {
    let Some(flat) = playing.0.game.flat else { return };
    if *had != *origin { *had = *origin; ground.all() }
    let (s, lies) = (flat.square, if flat.dots { Lies::Dots } else { Lies::Once });
    for n in std::mem::take(&mut ground.other) {
        for e in ground.drawn.remove(&n).unwrap_or_default() { commands.entity(e).despawn() }
        let mut of: BTreeMap<usize, Vec<(Rect, Rect)>> = BTreeMap::new();
        let middle = f64::from(n * PIECE) * s;
        for (&(x, z), &k) in ground.now.0.range((n * PIECE, i32::MIN)..((n + 1) * PIECE, i32::MIN)) {
            let Some(tiles) = playing.0.kinds.get(k).and_then(|k| k.look.ground.as_ref()) else { continue };
            let (w, h) = (1.0 / tiles.squares[0] as f32, 1.0 / tiles.squares[1] as f32);
            for (right, top) in [(false, false), (true, false), (false, true), (true, true)] {
                let [a, b] = piece(&ground.now, (x, z), k, tiles.squares, right, top);
                let side = |on: bool| if on { 0.5 } else { 0.0 };
                let low = Vec2::new((f64::from(x) * s - middle) as f32 + side(right) * s as f32, (f64::from(z) * s) as f32 + side(top) * s as f32);
                // A hair inside its own square of the picture, so that the next one does not show through.
                let on = Vec2::new((a as f32 + side(right)) * w, (b as f32 + side(!top)) * h);
                let (thin, half) = (Vec2::new(w, h) * 0.004, Vec2::new(w, h) * 0.5);
                let (mut lies, mut on) = (Rect { min: low, max: low + Vec2::splat(s as f32 * 0.5) }, Rect { min: on + thin, max: on + half - thin });
                if let Some([a, b, c, d]) = ground.clip {
                    let part = lies.intersect(Rect::new((a - middle) as f32, b as f32, (c - middle) as f32, d as f32));
                    if part.is_empty() { continue }
                    let (of, size) = (lies.size(), on.size());
                    // The picture goes down where the sheet goes up.
                    on = Rect { min: on.min + Vec2::new(part.min.x - lies.min.x, lies.max.y - part.max.y) / of * size, max: on.max - Vec2::new(lies.max.x - part.max.x, part.min.y - lies.min.y) / of * size };
                    lies = part;
                }
                of.entry(k).or_default().push((lies, on));
            }
        }
        let mut made = Vec::new();
        for (k, all) in of {
            let Some(tiles) = playing.0.kinds.get(k).and_then(|k| k.look.ground.as_ref()) else { continue };
            let Some((material, _)) = drawn.cloth(&tiles.picture, lies, &mut pictures, &from, &mut images, &mut materials) else { continue };
            // What is climbed or come through stands behind what is solid.
            let back = if playing.0.kinds[k].body.climb { -0.03 } else if playing.0.kinds[k].body.from_below { -0.02 } else { 0.0 };
            let at = Vector::new(middle, 0.0, 0.0) - origin.0;
            made.push(commands.spawn((Mesh3d(meshes.add(sheets(&all))), MeshMaterial3d(material), Transform::from_translation(gl(Vec3::new(at.x as f32, at.y as f32, at.z as f32)) + Vec3::Z * back), Visibility::Inherited, NotShadowCaster, NotShadowReceiver)).id());
        }
        ground.drawn.insert(n, made);
    }
}

// ---- Near and far -------------------------------------------------------------------------------------------------------------

/// The layers are looked at from aside, each on a sheet of its own.
#[derive(Resource, Default)]
pub struct Depths { pub on: bool, /** How far aside, from 0 to 1. */ pub part: f32, pub chosen: Option<usize> , press: Option<Vec2> }

#[derive(Component)]
struct Lain { n: usize, of: Layer, aspect: f32, /** Times it is drawn beside itself, or none for the sheet of it that is seen from aside. */ times: f32, aside: bool }

/// How far off the eye is from the sheet, and where it is over when the level starts.
fn eye(pack: &Pack) -> (f64, Vector) { (pack.game.camera.back, crate::camera::over_sheet(pack, Vector::from(pack.game.start), 1.6)) }
/// What one sees of the sheet: half as wide and high, from so far.
fn seen(pack: &Pack, far: f64, aspect: f64) -> (f64, f64) { let high = far * (pack.game.camera.wide.to_radians() / 2.0).tan(); (high * aspect, high) }

fn page(windows: &Query<&Window, With<PrimaryWindow>>) -> f64 { windows.iter().next().map_or(1.6, |w| f64::from(w.width() / w.height().max(1.0))) }

#[expect(clippy::too_many_arguments, reason = "a system takes what it reads")]
fn layers(mut commands: Commands, playing: Res<Playing>, building: Res<Building>, depths: Res<Depths>, origin: Res<Origin>, windows: Query<&Window, With<PrimaryWindow>>, cameras: Query<&Transform, (With<crate::camera::Sees>, Without<Lain>)>, mut drawn: ResMut<Drawn>, mut pictures: ResMut<Pictures>, from: Res<Models>, mut images: ResMut<Assets<Image>>, mut materials: ResMut<Assets<StandardMaterial>>, mut meshes: ResMut<Assets<Mesh>>, mut all: Query<(Entity, &Lain, &mut Transform, &mut Visibility)>) {
    let pack = &playing.0;
    let want = &pack.sheet.layers;
    let (back, start) = eye(pack);
    let aside = depths.part > 0.0;
    let Ok(camera) = cameras.single() else { return };
    let at = if building.on { building.about } else { Vector::new(f64::from(camera.translation.x), 0.0, f64::from(camera.translation.y)) + Vector::new(origin.0.x, 0.0, origin.0.z) };
    let far = if building.on { building.far } else { back };
    let aspect = page(&windows);
    let (half_wide, half_high) = seen(pack, far, aspect);
    for (n, layer) in want.iter().enumerate() {
        let had = all.iter().find(|(_, l, ..)| l.n == n).map(|(e, l, ..)| (e, l.of == *layer && l.aside == aside, l.aspect, l.times));
        // As large as it is further off, so that it is seen in the size it says.
        let k = (back + layer.away) / back;
        let needs = |aspect: f32| if layer.once || aside { 1.0 } else { ((half_wide * 2.0 * (far + layer.away) / far) / (layer.high * k * f64::from(aspect)).max(0.01)).ceil() as f32 + 2.0 };
        if let Some((_, true, aspect, times)) = had && (aside || times >= needs(aspect)) { continue }
        if let Some((e, ..)) = had { commands.entity(e).despawn() }
        let Some((material, wide)) = drawn.cloth(&layer.picture, if layer.once { Lies::Once } else { Lies::Along }, &mut pictures, &from, &mut images, &mut materials) else { continue };
        let times = (needs(wide) * 1.5).ceil().min(4000.0);
        let (w, h) = (layer.high as f32 * wide, layer.high as f32);
        let mesh = if aside {
            // What is seen of it where one is now, cut to the sheet.
            let middle = (at.x - start.x - layer_x(layer, at, start, k)) as f32;
            let up = (at.z - layer_z(layer, at, start, k)) as f32;
            let (a, b) = (half_wide as f32, half_high as f32);
            let mut page = Rect::new(-a, -b, a, b);
            if layer.once { page = page.intersect(Rect::new(-middle - w / 2.0, -up, -middle + w / 2.0, h - up)) }
            let on = |p: Vec2| Vec2::new((p.x + middle) / w + 0.5, 1.0 - (p.y + up) / h);
            let (low, high) = (on(page.min), on(page.max));
            sheet(page, Rect { min: Vec2::new(low.x, high.y), max: Vec2::new(high.x, low.y) })
        } else if layer.once { sheet(Rect::new(-w / 2.0, 0.0, w / 2.0, h), Rect::new(0.0, 0.0, 1.0, 1.0)) } else {
            // Over its top and under its foot it goes on as it ends there.
            sheet(Rect::new(-w * times / 2.0, -h * 4.0, w * times / 2.0, h * 5.0), Rect::new(-(times - 1.0) / 2.0, -4.0, (times + 1.0) / 2.0, 5.0))
        };
        commands.spawn((Lain { n, of: layer.clone(), aspect: wide, times, aside }, Mesh3d(meshes.add(mesh)), MeshMaterial3d(material), Transform::default(), Visibility::Inherited, NotShadowCaster, NotShadowReceiver, bevy::camera::visibility::NoFrustumCulling));
    }
    for (e, l, mut stands, mut seen) in &mut all {
        if l.n >= want.len() { commands.entity(e).despawn(); continue }
        // What is before the game would be in the way of building in it.
        seen.set_if_neq(if building.on && !aside && l.of.away < 0.0 { Visibility::Hidden } else { Visibility::Inherited });
        let k = (back + l.of.away) / back;
        let now = if aside {
            let t = depths.part;
            let y = f64::from((l.of.away as f32).lerp(rank(want, l.n) as f32 * APART * 2.0 * half_high as f32, t));
            let size = (1.0 + l.of.away / far) as f32;
            let size = size.lerp(1.0, t);
            let p = Vector::new(at.x, y, at.z) - origin.0;
            Transform::from_translation(gl(Vec3::new(p.x as f32, p.y as f32, p.z as f32))).with_scale(Vec3::new(size, size, 1.0))
        } else {
            // It stands still in the world. One that goes on and on is put where the eye is, by whole pictures.
            let wide = l.of.high * f64::from(l.aspect) * k;
            let x = start.x + if l.of.once { l.of.along * k } else { ((at.x - start.x) / wide).round() * wide };
            let z = start.z + (l.of.low - start.z) * k;
            let p = Vector::new(x, l.of.away, z) - origin.0;
            Transform::from_translation(gl(Vec3::new(p.x as f32, p.y as f32, p.z as f32))).with_scale(Vec3::new(k as f32, k as f32, 1.0))
        };
        if *stands != now { *stands = now }
    }
}
/// Where the middle and the foot of a layer are seen on the sheet from where one is, from where the level starts and from 0.
fn layer_x(l: &Layer, at: Vector, start: Vector, k: f64) -> f64 { let gone = at.x - start.x; gone * (1.0 - 1.0 / k) + if l.once { l.along } else { 0.0 } }
fn layer_z(l: &Layer, at: Vector, start: Vector, k: f64) -> f64 { at.z + (start.z + (l.low - start.z) * k - at.z) / k }
/// Which sheet it is counted from the game, behind it or before it.
fn rank(all: &[Layer], n: usize) -> i32 {
    let one = &all[n];
    if one.away >= 0.0 { all.iter().enumerate().filter(|(i, l)| l.away >= 0.0 && (l.away < one.away || (l.away == one.away && *i > n))).count() as i32 + 1 } else { -(all.iter().filter(|l| l.away < 0.0 && l.away > one.away).count() as i32) - 1 }
}

/// Goes to the side and back over a moment.
fn turn_aside(time: Res<Time>, playing: Res<Playing>, building: Res<Building>, mut depths: ResMut<Depths>, mut cameras: Query<&mut Camera, With<crate::camera::Sees>>) {
    let want = f32::from(u8::from(depths.on && building.on));
    if depths.part == want { return }
    let to = depths.part + (want - depths.part).signum() * time.delta_secs() / 0.5;
    depths.part = if (to - want) * (want - depths.part) >= 0.0 || !building.on { want } else { to };
    // What is round the sheets is dark, so that they are what one sees.
    let sky = &playing.0.game.sky;
    let round = Color::from(crate::colour(&sky.middle).to_srgba().mix(&(crate::colour(&sky.top).to_srgba() * 0.62).with_alpha(1.0), depths.part));
    for mut c in &mut cameras { c.clear_color = bevy::camera::ClearColorConfig::Custom(round) }
}
/// From aside, only what is on the sheet one sees is there.
fn clip(playing: Res<Playing>, building: Res<Building>, depths: Res<Depths>, windows: Query<&Window, With<PrimaryWindow>>, mut ground: ResMut<Ground>, mut things: Query<(&Place, &mut Visibility), Or<(With<Thing>, With<Player>)>>) {
    if playing.0.game.flat.is_none() { return }
    let want = (depths.part > 0.0).then(|| {
        let (w, h) = seen(&playing.0, building.far, page(&windows));
        [building.about.x - w, building.about.z - h, building.about.x + w, building.about.z + h]
    });
    if ground.clip == want { return }
    ground.clip = want;
    ground.all();
    for (p, mut seen) in &mut things {
        let here = want.is_none_or(|[a, b, c, d]| (a..=c).contains(&p.at.x) && (b..=d).contains(&p.at.z));
        seen.set_if_neq(if here { Visibility::Inherited } else { Visibility::Hidden });
    }
}

/// Each sheet's corners as they are now, from far to near; the one of the game itself has no number.
fn pages(pack: &Pack, building: &Building, depths: &Depths, aspect: f64) -> Vec<(Option<usize>, [Vector; 4])> {
    let (w, h) = seen(pack, building.far, aspect);
    let all = &pack.sheet.layers;
    let mut pages: Vec<(Option<usize>, f64, f64)> = (0..all.len()).map(|n| (Some(n), all[n].away, f64::from(rank(all, n)))).collect();
    pages.push((None, 0.0, 0.0));
    pages.sort_by(|a, b| b.2.total_cmp(&a.2));
    pages.into_iter().map(|(n, away, rank)| {
        let t = f64::from(depths.part);
        let (y, s) = (away * (1.0 - t) + rank * f64::from(APART) * 2.0 * h * t, (1.0 + away / building.far) * (1.0 - t) + t);
        (n, [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)].map(|(a, b)| Vector::new(building.about.x + a * w * s, y, building.about.z + b * h * s)))
    }).collect()
}
fn frames(playing: Res<Playing>, building: Res<Building>, depths: Res<Depths>, origin: Res<Origin>, windows: Query<&Window, With<PrimaryWindow>>, mut lines: Gizmos) {
    if depths.part <= 0.0 { return }
    for (n, corners) in pages(&playing.0, &building, &depths, page(&windows)) {
        let chosen = n == depths.chosen;
        let colour = if chosen { Color::srgb(0.90, 0.28, 0.48) } else { Color::WHITE.with_alpha(0.35) }.with_alpha(depths.part * if chosen { 1.0 } else { 0.35 });
        lines.linestrip(corners.iter().chain(&corners[..1]).map(|c| { let c = *c - origin.0; gl(Vec3::new(c.x as f32, c.y as f32, c.z as f32)) }), colour);
    }
}
/// A press on a sheet chooses it.
fn pick(playing: Res<Playing>, building: Res<Building>, mut depths: ResMut<Depths>, origin: Res<Origin>, mouse: Res<ButtonInput<MouseButton>>, windows: Query<&Window, With<PrimaryWindow>>, cameras: Query<(&Camera, &GlobalTransform), With<crate::camera::Sees>>) {
    let (Ok(window), Ok(camera)) = (windows.single(), cameras.single()) else { return };
    if mouse.just_pressed(MouseButton::Left) { depths.press = window.cursor_position() }
    if !mouse.just_released(MouseButton::Left) { return }
    let (Some(from), Some(to)) = (depths.press.take(), window.cursor_position()) else { return };
    let Some((at, way)) = crate::build::line(window, camera, *origin).filter(|_| from.distance(to) < 4.0) else { return };
    // The nearest one that is pressed: the last of them from far to near.
    let hit = pages(&playing.0, &building, &depths, page(&windows)).into_iter().rev().find(|(_, c)| {
        if way.y.abs() < 1e-6 { return false }
        let p = at + way * ((c[0].y - at.y) / way.y);
        p.x >= c[0].x && p.x <= c[2].x && p.z >= c[0].z && p.z <= c[2].z
    });
    let Some((n, _)) = hit else { return };
    depths.chosen = n;
    say(&json!({ "layer": n }));
}
