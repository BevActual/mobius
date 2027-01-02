//! Skies made by rule (world/src/air.rs says what one is). The card draws them (skymaker.wgsl) on the six sides of what is
//! seen and of what it lights with: one dot of every sixteen each time, so that a change melts in, over and over until it is
//! even. Then it stops, unless the wind blows.
use crate::camera::Sees;
use crate::skies::Dragged;
use crate::sky::{BRIGHT, FACE, SkyPicture, Sunlight};
use crate::{Asked, colour};
use bevy::asset::{RenderAssetUsages, embedded_asset, load_embedded_asset};
use bevy::image::{ImageAddressMode, ImageSampler, ImageSamplerDescriptor};
use bevy::light::{GeneratedEnvironmentMapLight, Skybox};
use bevy::prelude::*;
use bevy::render::render_asset::RenderAssets;
use bevy::render::render_resource::binding_types::{sampler, storage_buffer_sized, texture_3d, texture_storage_2d_array, texture_storage_3d, uniform_buffer_sized};
use bevy::render::render_resource::{BindGroup, BindGroupEntries, BindGroupLayoutDescriptor, BindGroupLayoutEntries, Buffer, BufferDescriptor, BufferInitDescriptor, BufferUsages, CachedComputePipelineId, ComputePassDescriptor, ComputePipelineDescriptor, Extent3d, PipelineCache, SamplerBindingType, ShaderStages, StorageTextureAccess, TextureDimension, TextureFormat, TextureSampleType, TextureUsages, TextureViewDescriptor, TextureViewDimension};
use bevy::render::renderer::{RenderContext, RenderDevice};
use bevy::render::texture::GpuImage;
use bevy::render::{ExtractSchedule, MainWorld, Render, RenderApp, RenderStartup, RenderSystems};
use play_world::air::{MOON, Made, SUN};
use play_world::files::Sky;
use play_world::{Playing, air};

/// How wide each side is, and for a computer without a graphics card.
const WIDE: (u32, u32) = (768, 192);
/// Every dot is drawn once in so many goes, and so many times over until it is even; with wind, the last few count.
const DOTS: u32 = 16;
const EVEN: u32 = 8;
const BLOWN: u32 = 4;
/// How wide the grain that clouds are made of is, in dots each way.
const GRAIN: u32 = 96;
/// How fast the clouds drift in the strongest wind, in kilometres a second: far faster than any, as in a film of a day.
const FAST: f32 = 0.25;

#[derive(Clone, Default, PartialEq)]
struct Now { made: Made, sun: Vec3, time: f32 }
#[derive(Resource, Default)]
pub struct Maker {
    made: Option<Pictures>,
    now: Now,
    /// How often it was drawn since it was last other, in goes, and ever.
    goes: u32, ever: u32,
    /// Goes to be drawn this time.
    asks: u32,
}
#[derive(Clone)]
struct Pictures { seen: Handle<Image>, light: Handle<Image>, grain: Handle<Image>, wide: u32 }
impl Maker {
    /// It is still being drawn for the first time.
    pub fn comes(&self) -> bool { self.made.is_some() && self.goes < DOTS * EVEN }
}

pub fn plugin(app: &mut App) {
    embedded_asset!(app, "skymaker.wgsl");
    app.init_resource::<Maker>().add_systems(Update, tell.after(crate::show::StandsDrawn).in_set(crate::show::Do::Show));
    let Some(render) = app.get_sub_app_mut(RenderApp) else { return };
    render.init_resource::<Given>().add_systems(RenderStartup, ready).add_systems(ExtractSchedule, take).add_systems(Render, work.after(RenderSystems::PrepareBindGroups).before(RenderSystems::Render));
}

type Suns<'w, 's> = Query<'w, 's, &'static mut DirectionalLight, With<Sunlight>>;
type Cameras<'w, 's> = Query<'w, 's, (&'static mut Skybox, &'static mut GeneratedEnvironmentMapLight), With<Sees>>;
fn tell(mut all: ResMut<Maker>, playing: Res<Playing>, dragged: Res<Dragged>, asked: Res<Asked>, time: Res<Time>, mut images: ResMut<Assets<Image>>, mut shown: ResMut<SkyPicture>, mut suns: Suns, mut cameras: Cameras) {
    let sky = &playing.0.game.sky;
    let Some(made) = sky.made.as_ref().filter(|_| playing.0.game.flat.is_none()) else { if all.made.is_some() { *all = Maker::default() } return };
    let all = &mut *all;
    let pictures = all.made.get_or_insert_with(|| {
        let wide = if asked.plain { WIDE.1 } else { WIDE.0 };
        Pictures { seen: images.add(sides(wide)), light: images.add(sides(FACE)), grain: images.add(grain()), wide }
    });
    // While the sun is dragged, the air colours it as it goes.
    let moved = dragged.to().filter(|(from, height)| (*from, *height) != (sky.sun.from, sky.sun.height)).map(|(from, height)| air::sky(made, from, height));
    if let Some(moved) = &moved && let Ok(mut sun) = suns.single_mut() { (sun.color, sun.illuminance) = (colour(&moved.sun.colour), crate::sky::SUN * moved.sun.strength as f32) }
    let now = Now { made: made.clone(), sun: crate::sky::sun_way(moved.as_ref().unwrap_or(sky)), time: all.now.time + if asked.film.is_some() && all.goes < DOTS * EVEN { 0.0 } else { time.delta_secs() * made.wind as f32 * FAST } };
    if (&now.made, now.sun) != (&all.now.made, all.now.sun) { all.goes = 0 }
    let blows = made.wind > 0.0 && made.clouds + made.thin > 0.0 && !asked.plain;
    all.now = now;
    all.asks = if asked.film.is_some() { DOTS } else if all.goes < DOTS * EVEN || blows { 1 } else { 0 };
    // Until the card has drawn it once, the sky is painted in its colours.
    if all.ever > 0 && shown.seen != pictures.seen {
        *shown = SkyPicture { seen: pictures.seen.clone(), light: pictures.light.clone(), turn: Quat::IDENTITY, bright: BRIGHT };
    }
    if all.ever > 0 { for (mut seen, mut light) in &mut cameras { if seen.image.as_ref() != Some(&pictures.seen) { (*seen, *light) = shown.round(sky) } } }
}
/// What `raise` shows of it when the game is read again and it is there already.
pub fn had(sky: &Sky, maker: &Maker) -> Option<SkyPicture> {
    let pictures = maker.made.as_ref().filter(|_| sky.made.is_some() && maker.ever > 0)?;
    Some(SkyPicture { seen: pictures.seen.clone(), light: pictures.light.clone(), turn: Quat::IDENTITY, bright: BRIGHT })
}
fn sides(wide: u32) -> Image {
    let mut image = Image::new_uninit(Extent3d { width: wide, height: wide, depth_or_array_layers: 6 }, TextureDimension::D2, TextureFormat::Rgba16Float, RenderAssetUsages::RENDER_WORLD);
    image.texture_descriptor.usage = TextureUsages::TEXTURE_BINDING | TextureUsages::STORAGE_BINDING;
    image.texture_view_descriptor = Some(TextureViewDescriptor { dimension: Some(TextureViewDimension::Cube), ..default() });
    image
}
fn grain() -> Image {
    let mut image = Image::new_uninit(Extent3d { width: GRAIN, height: GRAIN, depth_or_array_layers: GRAIN }, TextureDimension::D3, TextureFormat::Rgba16Float, RenderAssetUsages::RENDER_WORLD);
    image.texture_descriptor.usage = TextureUsages::TEXTURE_BINDING | TextureUsages::STORAGE_BINDING;
    image.sampler = ImageSampler::Descriptor(ImageSamplerDescriptor { address_mode_u: ImageAddressMode::Repeat, address_mode_v: ImageAddressMode::Repeat, address_mode_w: ImageAddressMode::Repeat, ..ImageSamplerDescriptor::linear() });
    image
}

// ---- On the card -----------------------------------------------------------------------------------------------------

#[derive(Resource, Default)]
struct Given { made: Option<Pictures>, now: Now, goes: u32, asks: u32, /** How many were drawn since the last time the game was told. */ drew: u32, ever: u32, keeps: Option<Keeps>, /** The haze the air was reckoned with. */ air: Option<f64> }
struct Keeps { grain: Handle<Image>, lut: Buffer, had: [Buffer; 2], grained: bool }
#[derive(Resource)]
struct Work { layouts: [BindGroupLayoutDescriptor; 3], first: CachedComputePipelineId, second: CachedComputePipelineId, grains: CachedComputePipelineId, draw: CachedComputePipelineId }
const SAID: u64 = 16 * 6;
const LUT: u64 = (128 * 48 + 32 * 32) * 16;

fn ready(mut commands: Commands, cache: Res<PipelineCache>, server: Res<AssetServer>) {
    let said = || uniform_buffer_sized(false, std::num::NonZero::new(SAID));
    let air = BindGroupLayoutDescriptor::new("sky air", &BindGroupLayoutEntries::with_indices(ShaderStages::COMPUTE, ((0, said()), (1, storage_buffer_sized(false, None)))));
    let grain = BindGroupLayoutDescriptor::new("sky grain", &BindGroupLayoutEntries::with_indices(ShaderStages::COMPUTE, ((2, texture_storage_3d(TextureFormat::Rgba16Float, StorageTextureAccess::WriteOnly)),)));
    let draws = BindGroupLayoutDescriptor::new("sky", &BindGroupLayoutEntries::with_indices(ShaderStages::COMPUTE, (
        (0, said()), (1, storage_buffer_sized(false, None)), (3, texture_3d(TextureSampleType::Float { filterable: true })), (4, sampler(SamplerBindingType::Filtering)),
        (5, texture_storage_2d_array(TextureFormat::Rgba16Float, StorageTextureAccess::WriteOnly)), (6, storage_buffer_sized(false, None)),
    )));
    let shader = load_embedded_asset!(server.as_ref(), "skymaker.wgsl");
    let of = |name: &'static str, layout: &BindGroupLayoutDescriptor| cache.queue_compute_pipeline(ComputePipelineDescriptor { label: Some(format!("sky {name}").into()), layout: vec![layout.clone()], shader: shader.clone(), entry_point: Some(name.into()), ..default() });
    let (first, second, grains, draw) = (of("first", &air), of("second", &air), of("grains", &grain), of("draw", &draws));
    commands.insert_resource(Work { layouts: [air, grain, draws], first, second, grains, draw });
}
fn take(mut main: ResMut<MainWorld>, mut given: ResMut<Given>) {
    let Some(mut all) = main.get_resource_mut::<Maker>() else { return };
    let Some(made) = all.made.clone() else { if given.made.is_some() { *given = Given::default() } return };
    (all.goes, all.ever) = (all.goes + given.drew, all.ever + given.drew);
    (given.made, given.now, given.goes, given.asks, given.ever, given.drew) = (Some(made), all.now.clone(), all.goes, all.asks, all.ever, 0);
}
/// Everything as the card reads it; `go` counts from when it was last other.
fn said(now: &Now, wide: u32, go: u32, first: bool, disc: bool) -> Vec<u8> {
    let m = &now.made;
    let v = |v: f64| v as f32;
    let blows = m.wind > 0.0;
    let turn = (go / DOTS).min(if blows { BLOWN } else { EVEN });
    let floats = [now.sun.x, now.sun.y, now.sun.z, v(if m.night() { MOON } else { SUN }), v(m.haze), 0.05, now.time, (m.seed % 997) as f32, v(m.clouds), v(m.low), v(m.tall), v(1.0 + 0.8 * ((m.clouds - 0.8) * 5.0).clamp(0.0, 1.0)), v(m.thin), 1.0, 0.4, if m.night() { 1.0 } else { 0.0 }];
    let mut bytes: Vec<u8> = floats.iter().flat_map(|v| v.to_le_bytes()).collect();
    for v in [wide, go % DOTS, turn, u32::from(first)] { bytes.extend(v.to_le_bytes()) }
    for v in [if disc { 1.0f32 } else { 0.0 }, if disc { 60.0 } else { 12.0 }, 0.0, 0.0] { bytes.extend(v.to_le_bytes()) }
    bytes
}
fn work(mut given: ResMut<Given>, work: Option<Res<Work>>, cache: Res<PipelineCache>, device: Res<RenderDevice>, images: Res<RenderAssets<GpuImage>>, mut ctx: RenderContext) {
    let given = &mut *given;
    if crate::live::making() { return }
    let (Some(work), Some(made), true) = (work, given.made.clone(), given.asks > 0) else { return };
    let [Some(first), Some(second), Some(grains), Some(draw)] = [work.first, work.second, work.grains, work.draw].map(|p| cache.get_compute_pipeline(p)) else { return };
    let (Some(seen), Some(light), Some(grain)) = (images.get(&made.seen), images.get(&made.light), images.get(&made.grain)) else { return };
    if given.keeps.as_ref().is_none_or(|k| k.grain != made.grain) {
        let keep = |label, size| device.create_buffer(&BufferDescriptor { label: Some(label), size, usage: BufferUsages::STORAGE, mapped_at_creation: false });
        given.keeps = Some(Keeps { grain: made.grain.clone(), lut: keep("sky air", LUT), had: [made.wide, FACE].map(|w| keep("sky had", u64::from(w * w) * 6 * 8)), grained: false });
        given.air = None;
    }
    let Some(keeps) = &mut given.keeps else { return };
    let tells = |bytes: Vec<u8>| device.create_buffer_with_data(&BufferInitDescriptor { label: Some("sky says"), contents: &bytes, usage: BufferUsages::UNIFORM });
    let layouts = work.layouts.each_ref().map(|l| cache.get_bind_group_layout(l));
    let mut pass = ctx.command_encoder().begin_compute_pass(&ComputePassDescriptor { label: Some("sky"), timestamp_writes: None });
    if !keeps.grained {
        pass.set_bind_group(0, &device.create_bind_group("sky grain", &layouts[1], &BindGroupEntries::with_indices(((2, &grain.texture_view),))), &[]);
        pass.set_pipeline(grains);
        pass.dispatch_workgroups(GRAIN / 4, GRAIN / 4, GRAIN / 4);
        keeps.grained = true;
    }
    if given.air.is_none_or(|haze| haze != given.now.made.haze) {
        let says = tells(said(&given.now, made.wide, 0, false, false));
        pass.set_bind_group(0, &device.create_bind_group("sky air", &layouts[0], &BindGroupEntries::with_indices(((0, says.as_entire_binding()), (1, keeps.lut.as_entire_binding())))), &[]);
        pass.set_pipeline(first);
        pass.dispatch_workgroups(16, 6, 1);
        pass.set_pipeline(second);
        pass.dispatch_workgroups(4, 4, 1);
        given.air = Some(given.now.made.haze);
    }
    pass.set_pipeline(draw);
    for go in given.goes..given.goes + given.asks {
        for (image, wide, had, disc) in [(seen, made.wide, &keeps.had[0], true), (light, FACE, &keeps.had[1], false)] {
            let says = tells(said(&given.now, wide, go, given.ever + go - given.goes == 0, disc));
            let out = image.texture.create_view(&TextureViewDescriptor { dimension: Some(TextureViewDimension::D2Array), ..default() });
            let group: BindGroup = device.create_bind_group("sky", &layouts[2], &BindGroupEntries::with_indices(((0, says.as_entire_binding()), (1, keeps.lut.as_entire_binding()), (3, &grain.texture_view), (4, &grain.sampler), (5, &out), (6, had.as_entire_binding()))));
            pass.set_bind_group(0, &group, &[]);
            pass.dispatch_workgroups(wide.div_ceil(32), wide.div_ceil(32), 6);
        }
    }
    given.drew += given.asks;
    given.asks = 0;
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_card_is_told_as_much_as_it_reads() {
        let now = Now { made: Made { wind: 0.5, ..Made::default() }, ..Now::default() };
        let told = said(&now, 768, 16 * 20 + 3, false, true);
        assert_eq!(told.len() as u64, SAID);
        let n = |k: usize| u32::from_le_bytes(told[64 + k * 4..68 + k * 4].try_into().expect("four"));
        assert_eq!((n(0), n(1), n(2), n(3)), (768, 3, BLOWN, 0));
    }
}
