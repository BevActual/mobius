//! Light that bounces: what the sun, the sky, the lamps and what glows light lights what is round it again. The card works it
//! out while the game goes on (bounce.wgsl), in a grid round the one you play, from the game's things as coarse blocks of
//! their colours. This side fills those blocks as things come, move and go, and says where the sun and the lamps are.
use crate::build::Building;
use crate::camera::Sees;
use crate::colour;
use crate::look::{Drawn, Hue};
use crate::show::{Kinds, Origin, Shown, StandsDrawn};
use crate::sky::{BRIGHT, SUN, SkyPicture};
use bevy::asset::{RenderAssetUsages, embedded_asset, load_embedded_asset};
use bevy::image::ImageSampler;
use bevy::light::{IrradianceVolume, LightProbe};
use bevy::platform::time::Instant;
use bevy::prelude::*;
use bevy::render::render_asset::RenderAssets;
use bevy::render::render_resource::binding_types::{sampler, storage_buffer_read_only_sized, storage_buffer_sized, texture_cube, texture_storage_3d, uniform_buffer_sized};
use bevy::render::render_resource::{BindGroup, BindGroupEntries, BindGroupLayoutDescriptor, BindGroupLayoutEntries, Buffer, BufferDescriptor, BufferInitDescriptor, BufferUsages, CachedComputePipelineId, ComputePassDescriptor, ComputePipelineDescriptor, Extent3d, PipelineCache, SamplerBindingType, ShaderStages, StorageTextureAccess, TextureDimension, TextureFormat, TextureSampleType, TextureUsages};
use bevy::render::renderer::{RenderContext, RenderDevice, RenderQueue};
use bevy::render::texture::GpuImage;
use bevy::render::{ExtractSchedule, MainWorld, Render, RenderApp, RenderStartup, RenderSystems};
use play_world::files::Does;
use play_world::{Lit, Place, Player, Playing, Size, Thing};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

/// How wide a block of the grid is in metres, and how many cells it has a side.
const WIDE: f64 = 4.0;
const CELLS: usize = 16;
const CELL: f64 = WIDE / CELLS as f64;
/// How many blocks there are each way, y up: 32 metres round, and 12 high.
const BLOCKS: IVec3 = IVec3::new(8, 3, 8);
const SLOTS: usize = (BLOCKS.x * BLOCKS.y * BLOCKS.z) as usize;
const LAMPS: usize = 8;
/// Every place has had its turn after so many times, and has settled after so many turns.
const TURN: u32 = 8;
const SETTLED: u32 = 160;
/// How often it is worked out at most, in times a second: while it begins, or the sun and the sky are other than they were, and
/// after that. Where something near you keeps moving it never comes to rest, and a laptop's card that works it out for every
/// picture gets so hot in a minute that it slows itself to half.
const OFTEN: (f32, f32) = (60.0, 20.0);
/// How long it goes on being worked out so often, in seconds.
const QUICK: f32 = 3.0;
/// How long goes by between looks at what moved, in seconds.
const LOOKS: f32 = 0.1;
/// How many rays go out from a place at most.
const RAYS: u32 = 32;
/// How long a picture may take, in seconds, before there are fewer, and how many there are then at least.
const SLOW: [(f64, u32); 2] = [(0.024, 8), (0.0185, 16)];
/// The light is kept in thousands, so that small numbers hold it.
const THOUSAND: f32 = 1000.0;

type Block = Box<[u32]>;
#[derive(Clone, Copy, Default, PartialEq, Debug)]
struct Glow { at: Vec3, far: f32, hue: Vec3 }
/// What the card is told each time.
#[derive(Clone, Default)]
struct Now { low: Vec3, first: UVec3, sky: Option<Handle<Image>>, turn: Mat3, sun: Vec3, shine: Vec3, gives: f32, lamps: Vec<Glow>, whole: bool, /** How many turns every place had since something changed. */ turns: u32, clock: u32, passes: u32, rays: u32, on: bool }
/// The cells a thing fills, by what it was like when they were filled.
#[derive(Clone, PartialEq)]
struct Was { shape: usize, at: IVec3, turn: IVec4, size: i32, lit: bool }
#[derive(Resource, Default)]
pub struct Bounce {
    grid: Option<(Handle<Image>, Entity)>,
    /// The block each slot holds.
    holds: Vec<Option<IVec3>>,
    fills: HashMap<Entity, (Was, IVec3, IVec3)>,
    stale: HashSet<IVec3>,
    due: f32, /** For how many seconds more it is worked out often. */ quick: f32,
    /// What is on its way to the card: a slot, its cells, and whether its light begins anew.
    sends: Vec<(usize, Block, bool)>,
    now: Now,
    /// The sky it was worked out under.
    sky: Option<play_world::files::Sky>,
    low: IVec3, looks: f32, age: u32,
    /// How many pictures were drawn while it was worked out, and how long they took.
    took: (u32, f64),
}
impl Bounce {
    /// It is still being worked out for the first time.
    pub fn comes(&self) -> bool { self.now.on && self.age < 48 }
}

pub fn plugin(app: &mut App) {
    embedded_asset!(app, "bounce.wgsl");
    app.init_resource::<Bounce>().add_systems(Update, (fill, tell).chain().after(StandsDrawn).in_set(crate::show::Do::Show));
    let Some(render) = app.get_sub_app_mut(RenderApp) else { return };
    render.init_resource::<Given>().add_systems(RenderStartup, ready).add_systems(ExtractSchedule, take).add_systems(Render, work.after(RenderSystems::PrepareBindGroups).before(RenderSystems::Render));
}

/// How much of a time it is worked out is due, after so many seconds more. What was missed is not made up for.
fn due(had: f32, passed: f32, often: f32) -> f32 { (had + passed * often).min(1.9) }
/// How many rays there are after pictures that took so long.
fn fewer(rays: u32, took: f64) -> u32 { SLOW.iter().find(|(slow, _)| took > *slow).map_or(rays, |(_, least)| (rays / 2).max(*least).min(rays)) }
fn slot(block: IVec3) -> usize { let b = block.rem_euclid(BLOCKS); (b.x + (b.y + b.z * BLOCKS.y) * BLOCKS.x) as usize }
/// A place of the game in the grid's own numbers, y up, in metres.
fn up(v: play_world::Vector) -> bevy::math::DVec3 { bevy::math::DVec3::new(v.x, v.z, -v.y) }

type Filling<'w, 's> = Query<'w, 's, (Entity, &'static Thing, &'static Place, &'static Size, Has<Lit>), (With<Shown>, Without<Player>)>;
fn fill(mut all: ResMut<Bounce>, playing: Res<Playing>, kinds: Res<Kinds>, building: Res<Building>, (asked, eases, time): (Res<crate::Asked>, Res<crate::eases::Eases>, Res<Time<Real>>), card: Res<RenderDevice>, you: Query<&Place, With<Player>>, things: Filling, mut images: ResMut<Assets<Image>>, mut commands: Commands) {
    let wants = !asked.plain && eases.step < 1 && playing.0.game.flat.is_none() && playing.0.game.sky.bounces && card.limits().max_storage_textures_per_shader_stage >= 6;
    if !wants {
        if let Some((_, probe)) = all.grid.take() { commands.entity(probe).despawn(); *all = Bounce::default() }
        return;
    }
    let all = &mut *all;
    if all.grid.is_none() {
        let n = BLOCKS.as_uvec3() * CELLS as u32;
        let mut seen = Image::new_uninit(Extent3d { width: n.x, height: n.y * 2, depth_or_array_layers: n.z * 3 }, TextureDimension::D3, TextureFormat::Rgba16Float, RenderAssetUsages::RENDER_WORLD);
        seen.texture_descriptor.usage = TextureUsages::TEXTURE_BINDING | TextureUsages::STORAGE_BINDING;
        seen.sampler = ImageSampler::linear();
        let seen = images.add(seen);
        let probe = commands.spawn((LightProbe { falloff: Vec3::splat(0.15) }, IrradianceVolume { voxels: seen.clone(), intensity: THOUSAND, ..default() }, Transform::from_scale((BLOCKS.as_dvec3() * WIDE).as_vec3()))).id();
        *all = Bounce { grid: Some((seen, probe)), holds: vec![None; SLOTS], now: Now { rays: RAYS, ..default() }, quick: QUICK, ..default() };
    }
    // More of it is over the ground than under.
    let about = if building.on { building.about } else { you.iter().next().map_or(building.about, |p| p.at) };
    let middle = up(about) / WIDE;
    let want = (middle - bevy::math::DVec3::new(4.0, 1.0, 4.0)).round().as_ivec3();
    // It goes along once one is well out of its middle, and not back and forth over an edge.
    let off = (middle - bevy::math::DVec3::new(4.0, 1.0, 4.0) - all.low.as_dvec3()).abs();
    if all.now.clock == 0 || (off.max_element() > 0.8 && all.low != want) { (all.low, all.now.whole) = (want, true) }
    // What came, went or is other than it was.
    all.looks += time.delta_secs();
    if all.looks >= LOOKS || all.now.whole || all.now.clock == 0 || asked.film.is_some() {
        all.looks = 0.0;
        let reach = (all.low.as_dvec3() * WIDE, (all.low + BLOCKS).as_dvec3() * WIDE);
        let mut still = HashSet::new();
        for (e, thing, place, size, lit) in &things {
            let kind = &playing.0.kinds[thing.kind];
            // What walks about, and what is only sky, has no light of its own to give back.
            if kind.mind.is_some() || kind.body.does == Does::Nothing { continue }
            let Some(drawn) = kinds.get(thing).filter(|d| !d.shape.sides.is_empty()) else { continue };
            let (low, high) = round(place, size.0, drawn);
            if low.cmpgt(reach.1).any() || high.cmplt(reach.0).any() { continue }
            still.insert(e);
            let was = Was { shape: Arc::as_ptr(&drawn.shape) as usize, at: (up(place.at) * 12.0).round().as_ivec3(), turn: (Vec4::new(place.turn.x as f32, place.turn.y as f32, place.turn.z as f32, place.turn.w as f32) * 40.0).round().as_ivec4(), size: (size.0 * 50.0) as i32, lit };
            let (from, to) = ((low / WIDE).floor().as_ivec3(), (high / WIDE).floor().as_ivec3());
            let had = all.fills.get(&e);
            if had.is_some_and(|h| h.0 == was) { continue }
            if let Some((_, a, b)) = had { mark(&mut all.stale, *a, *b) }
            mark(&mut all.stale, from, to);
            all.fills.insert(e, (was, from, to));
        }
        let stale = &mut all.stale;
        all.fills.retain(|e, (_, a, b)| still.contains(e) || { mark(stale, *a, *b); false });
    }
    // The blocks that are new or stale are filled again, for as long as there is time.
    let (began, hurry) = (Instant::now(), asked.film.is_some());
    for i in 0..SLOTS as i32 {
        let block = all.low + IVec3::new(i % BLOCKS.x, i / BLOCKS.x % BLOCKS.y, i / (BLOCKS.x * BLOCKS.y));
        let to = slot(block);
        let new = all.holds[to] != Some(block);
        if !new && !all.stale.contains(&block) { continue }
        if !hurry && began.elapsed().as_secs_f64() > 0.003 { break }
        let mut cells: Block = vec![0u32; CELLS * CELLS * CELLS].into();
        for (e, (was, ..)) in all.fills.iter().filter(|(_, (_, a, b))| a.cmple(block).all() && b.cmpge(block).all()) {
            if let Ok((_, thing, place, size, _)) = things.get(*e) && let Some(drawn) = kinds.get(thing) { solid(&mut cells, block, place, size.0, drawn, was.lit) }
        }
        all.stale.remove(&block);
        all.holds[to] = Some(block);
        all.sends.push((to, cells, new));
        // What is new is worked out while the rest stays; what moves changes the light round it, and not all there is.
        all.now.turns = all.now.turns.min(if new { SETTLED / 2 } else { 12 });
    }
    let low = all.low;
    all.stale.retain(|b| b.cmpge(low).all() && b.cmplt(low + BLOCKS).all());
}
fn mark(stale: &mut HashSet<IVec3>, a: IVec3, b: IVec3) {
    // What is as large as the world is only marked where the grid can be.
    if (b - a).max_element() > 64 { let m = (a + b) / 2; return mark(stale, a.max(m - 30), b.min(m + 30)) }
    for x in a.x..=b.x { for y in a.y..=b.y { for z in a.z..=b.z { stale.insert(IVec3::new(x, y, z)); } } }
}
/// The box round a thing, in the grid's numbers.
fn round(place: &Place, size: f64, d: &Drawn) -> (bevy::math::DVec3, bevy::math::DVec3) {
    let (mut low, mut high) = (bevy::math::DVec3::MAX, bevy::math::DVec3::MIN);
    for i in 0..8 {
        let p = Vec3::new(if i & 1 == 0 { d.low.x } else { d.high.x }, if i & 2 == 0 { d.low.y } else { d.high.y }, if i & 4 == 0 { d.low.z } else { d.high.z });
        let p = up(place.at + place.turn * (play_world::Vector::new(f64::from(p.x), f64::from(p.y), f64::from(p.z)) * size));
        (low, high) = (low.min(p), high.max(p));
    }
    (low, high)
}

fn solid(cells: &mut [u32], block: IVec3, place: &Place, size: f64, d: &Drawn, lit: bool) {
    let corner = block.as_dvec3() * WIDE;
    let at: Vec<Vec3> = d.shape.at.iter().map(|p| ((up(place.at + place.turn * (play_world::Vector::new(f64::from(p.x), f64::from(p.y), f64::from(p.z)) * size)) - corner) / CELL).as_vec3()).collect();
    let mut hues = d.hues.iter();
    let mut hue = hues.next();
    let mut what = hue.map_or(1, |h| said(h, lit));
    for (n, side) in d.shape.sides.iter().enumerate() {
        while hue.is_some_and(|h| n >= h.to) { hue = hues.next(); what = hue.map_or(1, |h| said(h, lit)) }
        side_in(cells, side.map(|i| at[i as usize]), what);
    }
}
/// What a cell of it says: its colour as its root, and how much it gives off.
fn said(h: &Hue, lit: bool) -> u32 {
    let gives = h.lit.filter(|_| lit).unwrap_or(h.gives);
    let most = gives.max_element();
    let (hue, last) = if most > 0.1 { (gives / most, 2 + ((most.log2() + 4.0) * 16.0).clamp(0.0, 253.0) as u32) } else { (h.back, 1) };
    let [r, g, b] = (hue.clamp(Vec3::ZERO, Vec3::splat(0.95)).powf(0.5) * 255.0).to_array().map(|v| v.round() as u32);
    r | g << 8 | b << 16 | last << 24
}
/// Fills the cells a triangle goes through: along the way it faces most, one for each place it covers, so that no ray that
/// goes from cell to cell gets by.
fn side_in(cells: &mut [u32], t: [Vec3; 3], what: u32) {
    let n = (t[1] - t[0]).cross(t[2] - t[0]);
    let Some(way) = n.try_normalize() else { return };
    // A little into what it is the side of: a floor at 0 is under 0.
    let t = t.map(|p| p - way * 0.06);
    let (low, high, most) = (t[0].min(t[1]).min(t[2]), t[0].max(t[1]).max(t[2]), CELLS as f32);
    if high.min_element() < 0.0 || low.cmpgt(Vec3::splat(most)).any() { return }
    let flat = way.abs();
    let c = if flat.x >= flat.y && flat.x >= flat.z { 0 } else if flat.y >= flat.z { 1 } else { 2 };
    let (a, b) = ((c + 1) % 3, (c + 2) % 3);
    let p = t.map(|p| Vec2::new(p[a], p[b]));
    let spin = (p[1] - p[0]).perp_dot(p[2] - p[0]).signum();
    let thin = (0.5 - Vec2::new(high[a] - low[a], high[b] - low[b]) * 0.5).max(Vec2::splat(0.02));
    let first = |v: f32| (v.floor().max(0.0)) as usize;
    let last = |v: f32| (v.floor().min(most - 1.0)).max(-1.0) as isize;
    for u in first(low[a]) as isize..=last(high[a]) { for v in first(low[b]) as isize..=last(high[b]) {
        let m = Vec2::new(u as f32 + 0.5, v as f32 + 0.5);
        // Its middle is in it, or near enough that what is thinner than a cell fills one.
        let out = (0..3).any(|i| { let e = p[(i + 1) % 3] - p[i]; e.perp_dot(m - p[i]) * spin < -(e.y.abs() * thin.x + e.x.abs() * thin.y) });
        if out { continue }
        let deep = t[0][c] - ((m.x - t[0][a]) * way[a] + (m.y - t[0][b]) * way[b]) / way[c];
        let deep = deep.clamp(low[c], high[c]).floor();
        if !(0.0..most).contains(&deep) { continue }
        let mut i = [0usize; 3];
        (i[a], i[b], i[c]) = (u as usize, v as usize, deep as usize);
        let cell = &mut cells[i[0] + (i[1] + i[2] * CELLS) * CELLS];
        // What gives light is not hidden by what stands in the same place.
        if *cell >> 24 < 2 || what >> 24 >= 2 { *cell = what }
    } }
}

fn tell(mut all: ResMut<Bounce>, playing: Res<Playing>, origin: Res<Origin>, sky: Option<Res<SkyPicture>>, asked: Res<crate::Asked>, time: Res<Time<Real>>, suns: Query<&GlobalTransform, With<crate::sky::Sunlight>>, skies: Query<&bevy::light::GeneratedEnvironmentMapLight, With<Sees>>, lamps: Query<(&PointLight, &GlobalTransform)>, mut probes: Query<&mut Transform, With<IrradianceVolume>>) {
    let all = &mut *all;
    let (Some((_, probe)), Some(sky), Ok(sun)) = (&all.grid, sky, suns.single()) else { all.now.on = false; return };
    let low = (all.low.as_dvec3() * WIDE - up(origin.0)).as_vec3();
    if let Ok(mut t) = probes.get_mut(*probe) { let at = low + (BLOCKS.as_dvec3() * WIDE / 2.0).as_vec3(); if t.translation != at { t.translation = at } }
    let said = &playing.0.game.sky;
    let mut glow: Vec<Glow> = lamps.iter().filter(|(l, _)| l.intensity > 0.0).map(|(l, at)| Glow { at: at.translation(), far: l.range, hue: l.color.to_linear().to_vec3() * l.intensity / (4.0 * std::f32::consts::PI * THOUSAND) }).filter(|g| { let m = g.at - low; m.cmpgt(Vec3::splat(-g.far)).all() && m.cmplt((BLOCKS.as_dvec3() * WIDE).as_vec3() + g.far).all() }).collect();
    let middle = low + (BLOCKS.as_dvec3() * WIDE / 2.0).as_vec3();
    glow.sort_by(|a, b| a.at.distance_squared(middle).total_cmp(&b.at.distance_squared(middle)));
    glow.truncate(LAMPS);
    let now = &mut all.now;
    let sun = -sun.forward().as_vec3();
    let turn = Mat3::from_quat(skies.iter().next().map_or(sky.turn, |s| s.rotation).inverse());
    let shine = colour(&said.sun.colour).to_linear().to_vec3() * SUN * said.sun.strength as f32 / THOUSAND;
    let gives = BRIGHT * said.strength as f32 / THOUSAND;
    // Light that is other is seen at once, and settles after.
    let moved = |a: &[Glow], b: &[Glow]| a.len() != b.len() || a.iter().zip(b).any(|(a, b)| a.at.distance(b.at) > 0.02 || a.hue.distance(b.hue) > 0.1 * a.hue.length());
    if now.sun.distance(sun) > 1e-3 || now.shine != shine || now.gives != gives || now.sky.as_ref() != Some(&sky.light) || all.sky.as_ref() != Some(said) || moved(&now.lamps, &glow) { now.turns = now.turns.min(3); now.lamps = glow; all.sky = Some(said.clone()) }
    // A lamp that goes about is no other light.
    if now.shine != shine || now.gives != gives || now.sun.distance(sun) > 1e-3 || now.sky.as_ref() != Some(&sky.light) { all.quick = QUICK }
    now.on = true;
    (now.sun, now.shine, now.gives, now.turn, now.sky, now.low) = (sun, shine, gives, turn, Some(sky.light.clone()), low);
    now.first = all.low.rem_euclid(BLOCKS).as_uvec3();
    all.due = due(all.due, time.delta_secs(), if all.quick > 0.0 { OFTEN.0 } else { OFTEN.1 });
    all.quick -= time.delta_secs();
    // Where the grid went along, what is seen of it goes along in the same picture.
    now.passes = if asked.film.is_some() { 4 } else if now.whole || (now.turns < SETTLED && all.due >= 1.0) { all.due = (all.due - 1.0).max(0.0); 1 } else { 0 };
    // A card that is too slow for all of it sends fewer rays: the light is as bright, and takes longer to be even.
    if asked.film.is_none() && now.passes > 0 && all.age > TURN {
        all.took = (all.took.0 + 1, all.took.1 + time.delta_secs_f64().min(0.2)); // A page out of sight draws nothing for long.
        if all.took.0 == 60 { now.rays = fewer(now.rays, all.took.1 / 60.0); all.took = (0, 0.0) }
    }
}

// ---- On the card -----------------------------------------------------------------------------------------------------

#[derive(Resource, Default)]
struct Given { now: Now, seen: Option<Handle<Image>>, sends: Vec<(usize, Block, bool)>, cells: Option<Buffer>, light: Option<Buffer> }
#[derive(Resource)]
struct Work { layout: BindGroupLayoutDescriptor, bounce: CachedComputePipelineId, whole: CachedComputePipelineId }
const SAID: u64 = 48 * 2 + 16 * 5 + 32 * LAMPS as u64;
const MANY: u64 = (SLOTS * CELLS * CELLS * CELLS) as u64;

fn ready(mut commands: Commands, cache: Res<PipelineCache>, server: Res<AssetServer>) {
    let layout = BindGroupLayoutDescriptor::new("bounce", &BindGroupLayoutEntries::sequential(ShaderStages::COMPUTE, (
        uniform_buffer_sized(false, std::num::NonZero::new(SAID)), storage_buffer_read_only_sized(false, None), storage_buffer_sized(false, None),
        texture_storage_3d(TextureFormat::Rgba16Float, StorageTextureAccess::WriteOnly), texture_cube(TextureSampleType::Float { filterable: true }), sampler(SamplerBindingType::Filtering),
    )));
    let shader = load_embedded_asset!(server.as_ref(), "bounce.wgsl");
    let of = |name: &'static str| cache.queue_compute_pipeline(ComputePipelineDescriptor { label: Some(name.into()), layout: vec![layout.clone()], shader: shader.clone(), entry_point: Some(name.into()), ..default() });
    let (bounce, whole) = (of("bounce"), of("whole"));
    commands.insert_resource(Work { layout, bounce, whole });
}
fn take(mut main: ResMut<MainWorld>, mut given: ResMut<Given>) {
    let Some(mut all) = main.get_resource_mut::<Bounce>() else { return };
    if all.grid.is_none() { *given = Given::default(); return }
    given.seen = all.grid.as_ref().map(|g| g.0.clone());
    let whole = given.now.whole;
    given.now = all.now.clone();
    given.now.whole |= whole;
    given.sends.append(&mut all.sends);
    all.now.whole = false;
    let passes = all.now.passes;
    all.now.clock = all.now.clock.wrapping_add(passes);
    if all.now.clock % TURN < passes { (all.now.turns, all.age) = (all.now.turns + 1, all.age + 1) }
}
/// Everything as the card reads it, sixteen bytes at a time.
fn said_now(now: &Now, clock: u32) -> Vec<u8> {
    // The rays are turned another way each turn, alike for every place.
    let t = (clock / TURN) as f32;
    let turn = Mat3::from_euler(EulerRot::XYZ, t * 1.324_718, t * 2.236_068, t * 0.754_877_7);
    let mut f: Vec<f32> = Vec::with_capacity(SAID as usize / 4);
    for m in [turn, now.turn] { for c in m.to_cols_array_2d() { f.extend(c); f.push(0.0) } }
    f.extend(now.sun.to_array()); f.push(CELL as f32);
    f.extend(now.shine.to_array()); f.push(now.gives);
    f.extend(now.low.to_array()); f.push(0.0);
    let mut bytes: Vec<u8> = f.iter().flat_map(|v| v.to_le_bytes()).collect();
    for v in [now.first.x, now.first.y, now.first.z, clock, 0, (now.turns + 2).min(96 * RAYS / now.rays.max(1)), now.rays, now.lamps.len() as u32] { bytes.extend(v.to_le_bytes()) }
    for l in 0..LAMPS { let l = now.lamps.get(l).copied().unwrap_or_default(); for v in [l.at.x, l.at.y, l.at.z, l.far, l.hue.x, l.hue.y, l.hue.z, 0.0] { bytes.extend(v.to_le_bytes()) } }
    bytes
}
fn work(mut given: ResMut<Given>, work: Option<Res<Work>>, cache: Res<PipelineCache>, device: Res<RenderDevice>, queue: Res<RenderQueue>, images: Res<RenderAssets<GpuImage>>, mut ctx: RenderContext) {
    let (Some(work), true) = (work, given.now.on) else { return };
    let given = &mut *given;
    let (cells, light) = (given.cells.get_or_insert_with(|| device.create_buffer(&BufferDescriptor { label: Some("bounce cells"), size: MANY * 4, usage: BufferUsages::STORAGE | BufferUsages::COPY_DST, mapped_at_creation: false })), given.light.get_or_insert_with(|| device.create_buffer(&BufferDescriptor { label: Some("bounce light"), size: MANY * 48, usage: BufferUsages::STORAGE | BufferUsages::COPY_DST, mapped_at_creation: false })));
    let size = (CELLS * CELLS * CELLS) as u64;
    for (slot, block, new) in given.sends.drain(..) {
        let bytes: Vec<u8> = block.iter().flat_map(|v| v.to_le_bytes()).collect();
        queue.write_buffer(cells, slot as u64 * size * 4, &bytes);
        if new { ctx.command_encoder().clear_buffer(light, slot as u64 * size * 48, Some(size * 48)) }
    }
    if crate::live::making() { return }
    let (Some(bounce), Some(whole)) = (cache.get_compute_pipeline(work.bounce), cache.get_compute_pipeline(work.whole)) else { return };
    let (Some(seen), Some(sky)) = (given.seen.as_ref().and_then(|h| images.get(h)), given.now.sky.as_ref().and_then(|h| images.get(h))) else { return };
    let layout = cache.get_bind_group_layout(&work.layout);
    let groups: Vec<BindGroup> = (0..given.now.passes).map(|p| {
        let said = device.create_buffer_with_data(&BufferInitDescriptor { label: Some("bounce now"), contents: &said_now(&given.now, given.now.clock + p), usage: BufferUsages::UNIFORM });
        device.create_bind_group("bounce", &layout, &BindGroupEntries::sequential((said.as_entire_binding(), cells.as_entire_binding(), light.as_entire_binding(), &seen.texture_view, &sky.texture_view, &sky.sampler)))
    }).collect();
    let n = BLOCKS.as_uvec3() * CELLS as u32;
    let mut pass = ctx.command_encoder().begin_compute_pass(&ComputePassDescriptor { label: Some("bounce"), timestamp_writes: None });
    for group in &groups {
        pass.set_bind_group(0, group, &[]);
        pass.set_pipeline(bounce);
        pass.dispatch_workgroups(n.x / 8, n.y / 8, n.z / 8);
    }
    if given.now.whole && let Some(group) = groups.first() {
        pass.set_bind_group(0, group, &[]);
        pass.set_pipeline(whole);
        pass.dispatch_workgroups(n.x / 4, n.y / 4, n.z / 4);
        given.now.whole = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_fast_screen_works_the_light_out_no_more_often() {
        let times = |fast: u32| { let (mut had, mut n) = (0.0, 0); for _ in 0..fast * 10 { had = due(had, 1.0 / fast as f32, 60.0); if had >= 1.0 { had -= 1.0; n += 1 } } n };
        assert!((595..=600).contains(&times(240)) && (595..=600).contains(&times(144)) && (595..=600).contains(&times(61)), "{} {} {}", times(240), times(144), times(61));
        assert!((298..=300).contains(&times(30)), "each picture, where there are fewer");
    }
    #[test]
    fn a_card_that_misses_pictures_sends_fewer_rays() {
        assert_eq!([0.008, 0.0167, 0.018].map(|t| fewer(32, t)), [32; 3]);
        assert_eq!((fewer(32, 0.021), fewer(16, 0.021), fewer(8, 0.021)), (16, 16, 8));
        assert_eq!((fewer(32, 0.03), fewer(16, 0.03), fewer(8, 0.03)), (16, 8, 8));
    }
    #[test]
    fn a_side_fills_every_cell_it_goes_through() {
        let mut cells = vec![0u32; CELLS * CELLS * CELLS];
        // A floor at 8, and a slope over it that no ray gets through.
        for t in [[Vec3::new(-9.0, 8.0, -9.0), Vec3::new(-9.0, 8.0, 99.0), Vec3::new(99.0, 8.0, -9.0)], [Vec3::new(-9.0, 2.0, -9.0), Vec3::new(-9.0, 9.0, 99.0), Vec3::new(99.0, 14.0, -9.0)]] { side_in(&mut cells, t, 1 << 24) }
        for x in 0..CELLS { for z in 0..CELLS {
            assert!(cells[x + (7 + z * CELLS) * CELLS] != 0 && (0..CELLS).filter(|y| cells[x + (y + z * CELLS) * CELLS] != 0).count() <= 2, "{x} {z}");
        } }
        assert_eq!(slot(IVec3::new(-1, -1, -1)), SLOTS - 1);
        let lamp = said(&Hue { to: 1, back: Vec3::ONE, gives: Vec3::ZERO, lit: Some(Vec3::new(4.0, 2.0, 0.0)) }, true);
        assert!(lamp >> 24 == 2 + 6 * 16 && lamp & 255 > 240);
        assert_eq!(said_now(&Now::default(), 3).len() as u64, SAID);
    }
}
