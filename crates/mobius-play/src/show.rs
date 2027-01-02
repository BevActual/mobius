//! Puts what is in the game's world on the screen, and runs its steps: sixty a second however fast it draws, with what
//! moves drawn between its last two places. Places are exact numbers in the game and small ones on the card, counted
//! from a point near the camera, so a thing far out in a large world stands as still as one at its middle.
use crate::build::Building;
use crate::creature::Gait;
use crate::live::{Renewed, Resting};
use crate::look::{self, Drawn, Finishes, Pictures};
use crate::{colour, gl};
use bevy::ecs::schedule::ScheduleLabel;
use bevy::light::{NotShadowCaster, NotShadowReceiver};
use bevy::platform::time::Instant;
use bevy::prelude::*;
use play_world::ground::Ground;
use play_world::{DT, Happened, Lit, Place, Playing, Shaped, Size, Thing, Vector, Was};
use std::collections::HashMap;
use std::sync::Arc;

/// The point places are counted from, and how far the camera goes from it before it moves.
#[derive(Resource, Default, Clone, Copy, PartialEq)]
pub struct Origin(pub Vector);
const NEAR_ORIGIN: f64 = 512.0;

/// How far the time drawn is between the last step and the one before.
#[derive(Resource, Default)]
pub struct Between { pub part: f64, left: f64 }
/// What the last frame's steps brought, for everything that shows or sounds it.
#[derive(Resource, Default)]
pub struct News(pub Vec<play_world::rules::What>);
/// How long the steps of the last frame took, in milliseconds, and how long the player that plays by itself thought.
#[derive(Resource, Default, Clone, Copy)]
pub struct StepTime { pub steps: f64, pub thought: f64 }

/// The kinds drawn so far.
#[derive(Resource, Default)]
pub struct Kinds { all: HashMap<usize, Drawn>, /** Those whose ground was shaped, each for itself. */ own: HashMap<Arc<str>, (usize, Shaped, Drawn)> }
impl Kinds { pub fn get(&self, thing: &Thing) -> Option<&Drawn> { self.own.get(&thing.id).map(|o| &o.2).or_else(|| self.all.get(&thing.kind)) }
    /// The roads on a thing that was shaped.
    pub fn tracks(&self, thing: &Thing, by: &Shaped) -> Option<Vec<play_world::road::Track>> { self.own.get(&thing.id).filter(|o| o.1 == *by).map(|o| o.2.tracks.clone()) }
    /// Keeps what is drawn of a kind that is drawn by others, to be found under the pointer.
    pub fn hold(&mut self, kind: usize, draw: impl FnOnce() -> Drawn) { self.all.entry(kind).or_insert_with(draw); }
}
/// When what moves is put where it is now.
#[derive(SystemSet, Debug, Clone, PartialEq, Eq, Hash)]
pub struct StandsDrawn;
/// What is made from a game's files besides its things: run when the engine starts, and again when they change.
#[derive(ScheduleLabel, Debug, Clone, PartialEq, Eq, Hash)]
pub struct Renew;
#[derive(Component)]
struct Bulb(look::Bulb);
#[derive(Component)]
struct Lamp { power: f32, on: f32, spin: Option<f32>, always: bool }
/// Drawn from its kind's shapes, so it can be let go with its thing.
#[derive(Component)]
pub struct Shown;

#[derive(SystemSet, Debug, Clone, PartialEq, Eq, Hash)]
pub enum Do { Keys, Step, Show }

pub fn plugin(app: &mut App) {
    app.init_resource::<Origin>().init_resource::<Between>().init_resource::<News>().init_resource::<StepTime>().init_resource::<Kinds>().init_resource::<Finishes>().init_resource::<Pictures>();
    app.configure_sets(Update, (Do::Keys, Do::Step, Do::Show).chain());
    app.init_schedule(Renew).add_systems(Startup, |world: &mut World| world.run_schedule(Renew)).add_systems(Renew, kept);
    app.add_systems(Update, (steps.in_set(Do::Step), ((dress, dress_you), lamps, stand.in_set(StandsDrawn)).chain().in_set(Do::Show)));
}

/// Kinds that are as they were keep what was drawn of them, under the numbers they have now.
fn kept(renewed: Res<Renewed>, playing: Res<Playing>, mut kinds: ResMut<Kinds>) {
    let Some(was) = &renewed.was else { return };
    let now = &playing.0;
    let same = |k: usize| { let n = now.kind(was.name_of(k))?; (now.kinds[n] == was.kinds[k]).then_some(n) };
    let old = std::mem::take(&mut *kinds);
    kinds.all = old.all.into_iter().filter_map(|(k, drawn)| Some((same(k)?, drawn))).collect();
    let shaped: std::collections::HashSet<&str> = now.stands().filter(|t| !t.ground.is_empty()).map(|t| t.id.as_str()).collect();
    kinds.own = old.own.into_iter().filter(|(id, _)| shaped.contains(&**id)).filter_map(|(id, (k, by, drawn))| Some((id, (same(k)?, by, drawn)))).collect();
}

fn steps(world: &mut World) {
    if world.resource::<Building>().on || world.resource::<Resting>().0 || crate::back::stands(world) {
        world.resource_mut::<News>().0.clear();
        world.resource_mut::<Happened>().0.clear();
        *world.resource_mut::<Between>() = Between { left: 0.0, part: 1.0 };
        return;
    }
    let passed = world.resource::<Time<Real>>().delta_secs_f64();
    let passed = if world.resource::<crate::Asked>().film.is_some() { world.resource::<Time>().delta_secs_f64() } else { passed };
    let passed = world.resource_mut::<crate::feel::Stops>().less(passed);
    // After a long wait (the window was put away) it goes on from where it was rather than catching up.
    let mut left = (world.resource::<Between>().left + passed).min(DT * 6.0);
    let mut took = StepTime::default();
    while left >= DT {
        let began = Instant::now();
        crate::measure::steer(world);
        let thought = Instant::now();
        let before = world.resource::<Happened>().0.len();
        play_world::step(world);
        play_world::back::remember(world, before);
        took.thought += (thought - began).as_secs_f64() * 1e3;
        took.steps += thought.elapsed().as_secs_f64() * 1e3;
        left -= DT;
    }
    *world.resource_mut::<Between>() = Between { left, part: left / DT };
    let news = std::mem::take(&mut world.resource_mut::<Happened>().0);
    world.resource_mut::<News>().0 = news;
    *world.resource_mut::<StepTime>() = took;
}

/// Where something is on the screen's own numbers.
pub fn placed(place: &Place, origin: Origin) -> Transform {
    let at = place.at - origin.0;
    let t = place.turn;
    Transform { translation: gl(Vec3::new(at.x as f32, at.y as f32, at.z as f32)), rotation: Quat::from_xyzw(t.x as f32, t.z as f32, -t.y as f32, t.w as f32), scale: Vec3::ONE }
}
/// A place part of the way from one to another.
pub fn between(was: &Place, now: &Place, part: f64) -> Place { Place { at: was.at.lerp(now.at, part), turn: was.turn.slerp(now.turn, part) } }

type Undressed = (With<Thing>, Without<Shown>, Without<play_world::drive::Car>);
fn dress(mut commands: Commands, playing: Res<Playing>, origin: Res<Origin>, mut kinds: ResMut<Kinds>, mut brush: ResMut<crate::brush::Brush>, mut finishes: ResMut<Finishes>, mut meshes: ResMut<Assets<Mesh>>, mut materials: ResMut<Assets<StandardMaterial>>, mut pictures: (ResMut<Pictures>, ResMut<Assets<Image>>, Res<crate::Models>), things: Query<(Entity, &Thing, &Place, &Size, Has<Lit>, Option<&Shaped>), Undressed>) {
    for (e, thing, place, size, lit, shaped) in &things {
        let kind = &playing.0.kinds[thing.kind];
        let mut draw = |ground: Option<&Ground>, had: Option<&Drawn>| look::draw(kind, ground, had, &mut finishes, &mut meshes, &mut materials, |path| pictures.0.get(path, &pictures.2.0, &mut pictures.1));
        let kinds = &mut *kinds;
        if let Some(by) = shaped && kinds.own.get(&thing.id).is_none_or(|(k, had, _)| *k != thing.kind || had != by) { let had = kinds.own.remove(&thing.id).filter(|o| o.0 == thing.kind); let ground = brush.made.take().filter(|m| m.0 == *by).map_or_else(|| Ground::of(kind, &by.0), |m| m.1); let now = draw(Some(&ground), had.as_ref().map(|o| &o.2)); kinds.own.insert(thing.id.clone(), (thing.kind, by.clone(), now)); }
        let drawn = match (shaped, kinds.own.get(&thing.id)) { (Some(_), Some(own)) => &own.2, _ => { kinds.own.remove(&thing.id); kinds.all.entry(thing.kind).or_insert_with(|| draw(None, None)) } };
        // What nothing touches and is large is sky and distance: it neither throws shade nor takes any.
        let far = kind.body.does == play_world::files::Does::Nothing;
        commands.entity(e).insert((Shown, placed(place, *origin).with_scale(Vec3::splat(size.0 as f32)), Visibility::Inherited)).with_children(|on| {
            for (mesh, material, shade) in &drawn.parts {
                let mut part = on.spawn((Mesh3d(mesh.clone()), MeshMaterial3d(material.clone())));
                if far || !shade { part.insert(NotShadowCaster); }
                if far { part.insert(NotShadowReceiver); }
            }
            for bulb in &drawn.bulbs { on.spawn((Mesh3d(bulb.mesh.clone()), MeshMaterial3d(if lit { &bulb.on } else { &bulb.off }.clone()), NotShadowCaster, Bulb(bulb.clone()))); }
            if let Some(lamp) = &kind.look.light {
                // 3D gives a lamp's power in watts, as Blender does; Bevy in lumens.
                let (at, power) = (gl(Vec3::new(lamp.at[0] as f32, lamp.at[1] as f32, lamp.at[2] as f32)), lamp.power as f32 * 683.0);
                let hue = colour(&lamp.colour);
                match lamp.beam {
                    None => { on.spawn((PointLight { color: hue, intensity: 0.0, range: lamp.far as f32, radius: 0.12, shadow_maps_enabled: false, ..default() }, Transform::from_translation(at), Lamp { power, on: 0.0, spin: None, always: lamp.always })); }
                    Some(turns) => {
                        let beam = meshes.add(beam(lamp.far as f32 * 0.8));
                        let air = materials.add(StandardMaterial { base_color: hue.with_alpha(0.5), unlit: true, alpha_mode: AlphaMode::Add, cull_mode: None, fog_enabled: false, ..default() });
                        on.spawn((Transform::from_translation(at), Visibility::Hidden, Lamp { power, on: 0.0, spin: Some(turns as f32), always: lamp.always })).with_children(|both| {
                            for side in [0.0, std::f32::consts::PI] {
                                both.spawn((SpotLight { color: hue, intensity: power, range: lamp.far as f32, radius: 0.2, outer_angle: 0.16, inner_angle: 0.06, shadow_maps_enabled: false, ..default() }, Transform::from_rotation(Quat::from_rotation_y(side) * Quat::from_rotation_x(-0.07)), Visibility::Inherited))
                                    .with_child((Mesh3d(beam.clone()), MeshMaterial3d(air.clone()), NotShadowCaster, NotShadowReceiver));
                            }
                        });
                    }
                }
            }
        });
    }
}

type Bare = (With<play_world::Player>, Without<Shown>, Without<play_world::drive::Car>);
/// The one you play, when it is made of shapes as things are, and has no model and no drawing.
fn dress_you(mut commands: Commands, playing: Res<Playing>, origin: Res<Origin>, mut kinds: ResMut<Kinds>, mut finishes: ResMut<Finishes>, mut meshes: ResMut<Assets<Mesh>>, mut materials: ResMut<Assets<StandardMaterial>>, mut pictures: (ResMut<Pictures>, ResMut<Assets<Image>>, Res<crate::Models>), you: Query<(Entity, &Place), Bare>) {
    for (e, place) in &you {
        let Some((n, kind)) = playing.0.kind(&playing.0.game.play).map(|k| (k, &playing.0.kinds[k])).filter(|(_, k)| k.is_shapes()) else { continue };
        let drawn = kinds.all.entry(n).or_insert_with(|| look::draw(kind, None, None, &mut finishes, &mut meshes, &mut materials, |path| pictures.0.get(path, &pictures.2.0, &mut pictures.1)));
        commands.entity(e).insert((Shown, placed(place, *origin), Visibility::Inherited)).with_children(|on| {
            on.spawn((crate::model::Squash::default(), Transform::default(), Visibility::Inherited)).with_children(|body| {
                for (mesh, material, shade) in &drawn.parts {
                    let mut part = body.spawn((Mesh3d(mesh.clone()), MeshMaterial3d(material.clone())));
                    if !shade { part.insert(NotShadowCaster); }
                }
                for bulb in &drawn.bulbs { body.spawn((Mesh3d(bulb.mesh.clone()), MeshMaterial3d(bulb.on.clone()), NotShadowCaster)); }
            });
        });
    }
}

/// Light in the air: a long cone along -z that fades as it goes.
fn beam(long: f32) -> Mesh {
    use bevy::{asset::RenderAssetUsages, mesh::Indices, render::render_resource::PrimitiveTopology};
    const AROUND: u32 = 28;
    let (mut at, mut out, mut shade, mut sides) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    for ring in 0..6u32 {
        let t = ring as f32 / 5.0;
        for i in 0..AROUND {
            let (s, c) = (i as f32 / AROUND as f32 * std::f32::consts::TAU).sin_cos();
            let r = 0.3 + t * long * 0.075;
            at.push([c * r, s * r, -t * long]); out.push([c, s, 0.0]); shade.push([1.0, 1.0, 1.0, 0.7 * (1.0 - t).powi(2)]);
            if ring < 5 { let (a, b) = (ring * AROUND + i, ring * AROUND + (i + 1) % AROUND); sides.extend([a, a + AROUND, b, b, a + AROUND, b + AROUND]) }
        }
    }
    Mesh::new(PrimitiveTopology::TriangleList, RenderAssetUsages::RENDER_WORLD).with_inserted_attribute(Mesh::ATTRIBUTE_POSITION, at).with_inserted_attribute(Mesh::ATTRIBUTE_NORMAL, out).with_inserted_attribute(Mesh::ATTRIBUTE_COLOR, shade).with_inserted_indices(Indices::U32(sides))
}

/// Lights come up, and go down, over a moment.
fn lamps(time: Res<Time>, lit: Query<Has<Lit>>, mut bulbs: Query<(&Bulb, &ChildOf, &mut MeshMaterial3d<StandardMaterial>)>, mut lamps: Query<(&mut Lamp, &ChildOf, &mut Transform, Option<&mut PointLight>, Option<&mut Visibility>)>) {
    for (bulb, on, mut material) in &mut bulbs {
        let want = if lit.get(on.parent()).unwrap_or(false) { &bulb.0.on } else { &bulb.0.off };
        if material.0 != *want { material.0 = want.clone() }
    }
    for (mut lamp, on, mut at, point, seen) in &mut lamps {
        let want = f32::from(u8::from(lamp.always || lit.get(on.parent()).unwrap_or(false)));
        if lamp.on == want && (want == 0.0 || lamp.spin.is_none()) { continue }
        lamp.on += (want - lamp.on).clamp(-time.delta_secs() * 3.0, time.delta_secs() * 3.0);
        // A little over, then settling, as a flame catches.
        if let Some(mut p) = point { p.intensity = lamp.power * lamp.on * (1.0 + 0.8 * (lamp.on * std::f32::consts::PI).sin()) }
        if let Some(turns) = lamp.spin {
            at.rotation = Quat::from_rotation_y(time.elapsed_secs() * turns / 60.0 * std::f32::consts::TAU);
            if let Some(mut seen) = seen { seen.set_if_neq(if lamp.on > 0.0 { Visibility::Inherited } else { Visibility::Hidden }); }
        }
    }
}

/// What moves goes to where it is now; the rest only when the point places are counted from does.
fn stand(mut origin: ResMut<Origin>, part: Res<Between>, building: Res<Building>, who: Query<&Place, With<play_world::Player>>, mut moving: Query<(&Place, &Was, &mut Transform, Option<&Size>, Option<&Gait>)>, mut still: Query<(&Place, &mut Transform, &Size), Without<Was>>) {
    if let Some(at) = if building.on { Some(building.about) } else { who.iter().next().map(|p| p.at) } && at.distance(origin.0) > NEAR_ORIGIN {
        origin.0 = Vector::new(at.x.round(), at.y.round(), 0.0);
        still.par_iter_mut().for_each(|(place, mut t, size)| *t = placed(place, *origin).with_scale(Vec3::splat(size.0 as f32)));
    }
    let (origin, part) = (*origin, part.part);
    moving.par_iter_mut().for_each(|(place, was, mut t, size, gait)| {
        let mut now = placed(&between(&was.0, place, part), origin).with_scale(Vec3::splat(size.map_or(1.0, |s| s.0 as f32)));
        if let Some(g) = gait { now.translation.y += g.up; now.rotation *= Quat::from_rotation_x(g.lean); if g.struck > 0.005 { now.scale *= Vec3::new(1.0 + g.struck * 0.3, 1.0 - g.struck * 0.4, 1.0 + g.struck * 0.3) } }
        if *t != now { *t = now }
    });
}
