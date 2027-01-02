//! The sky, the light it gives, the sun, and the air between here and far away.
use crate::colour;
use crate::live::Renewed;
use bevy::asset::RenderAssetUsages;
use bevy::light::{GeneratedEnvironmentMapLight, Skybox, CascadeShadowConfigBuilder, DirectionalLightShadowMap};
use bevy::prelude::*;
use bevy::render::render_resource::{Extent3d, TextureDimension, TextureFormat, TextureViewDescriptor, TextureViewDimension};
use bevy::render::renderer::RenderDevice;
use play_world::Playing;
use play_world::files::Sky;

pub const FACE: u32 = 128;
/// How bright the sky is where its colour is white, in candela a square metre: about right for the camera's usual exposure.
pub const BRIGHT: f32 = 1100.0;
pub const SUN: f32 = 11_000.0;

#[derive(Resource, Clone)]
pub struct SkyPicture { pub seen: Handle<Image>, /** What it lights with, without the sun itself. */ pub light: Handle<Image>, pub turn: Quat, pub bright: f32 }
impl SkyPicture {
    /// As a camera has it round it.
    pub fn round(&self, sky: &Sky) -> (Skybox, GeneratedEnvironmentMapLight) {
        (Skybox { image: Some(self.seen.clone()), brightness: self.bright, rotation: self.turn }, GeneratedEnvironmentMapLight { environment_map: self.light.clone(), intensity: BRIGHT * sky.strength as f32, rotation: self.turn, ..default() })
    }
}
#[derive(Component)]
pub struct Sunlight;

pub fn plugin(app: &mut App) {
    app.insert_resource(DirectionalLightShadowMap { size: 2048 });
    app.add_systems(crate::show::Renew, raise);
}

/// Towards the sun, y up.
pub fn sun_way(sky: &Sky) -> Vec3 {
    let (from, height) = ((sky.sun.from as f32).to_radians(), (sky.sun.height as f32).to_radians());
    Vec3::new(from.cos() * height.cos(), height.sin(), -from.sin() * height.cos())
}

/// The sky's colour one way.
pub fn seen(sky: &Sky, way: Vec3) -> Vec3 {
    let c = |hex: &str| colour(hex).to_linear().to_vec3();
    let up = way.y;
    let base = if up >= 0.0 {
        // The colours change quickest near the horizon, as in the air.
        let t = up.powf(0.55);
        if t < 0.45 { c(&sky.horizon).lerp(c(&sky.middle), smooth(t / 0.45)) } else { c(&sky.middle).lerp(c(&sky.top), smooth((t - 0.45) / 0.55)) }
    } else { c(&sky.horizon).lerp(c(&sky.below), smooth(-up * 1.7)) };
    let near = way.dot(sun_way(sky)).max(0.0);
    base + c(&sky.sun.colour) * (near.powf(6.0) * 0.18 + near.powf(60.0) * 0.5 + near.powf(1800.0) * 14.0)
}
fn smooth(t: f32) -> f32 { let t = t.clamp(0.0, 1.0); t * t * (3.0 - 2.0 * t) }

/// IEEE's half of a 32-bit number, for what a colour can be.
fn half(v: f32) -> u16 {
    let bits = v.clamp(0.0, 60_000.0).to_bits();
    let e = ((bits >> 23) & 0xff) as i32 - 112;
    if e <= 0 { 0 } else { ((e as u32) << 10 | (bits >> 13) & 0x3ff) as u16 }
}

/// Six pictures of what is seen each way, y up.
pub fn cube(face_wide: u32, seen: impl Fn(Vec3) -> Vec3) -> Image {
    let mut data = Vec::with_capacity((face_wide * face_wide * 48) as usize);
    for face in 0..6 { for y in 0..face_wide { for x in 0..face_wide {
        let (u, v) = ((x as f32 + 0.5) / face_wide as f32 * 2.0 - 1.0, (y as f32 + 0.5) / face_wide as f32 * 2.0 - 1.0);
        let way = match face { 0 => Vec3::new(1.0, -v, -u), 1 => Vec3::new(-1.0, -v, u), 2 => Vec3::new(u, 1.0, v), 3 => Vec3::new(u, -1.0, -v), 4 => Vec3::new(u, -v, 1.0), _ => Vec3::new(-u, -v, -1.0) }.normalize();
        // Cube maps are left-handed: Bevy looks them up with z the other way.
        let c = seen(Vec3::new(way.x, way.y, -way.z));
        for v in [c.x, c.y, c.z, 1.0] { data.extend(half(v).to_le_bytes()) }
    } } }
    let mut image = Image::new(Extent3d { width: face_wide, height: face_wide, depth_or_array_layers: 6 }, TextureDimension::D2, data, TextureFormat::Rgba16Float, RenderAssetUsages::RENDER_WORLD);
    image.texture_view_descriptor = Some(TextureViewDescriptor { dimension: Some(TextureViewDimension::Cube), ..default() });
    image
}

pub fn raise(mut commands: Commands, playing: Res<Playing>, renewed: Res<Renewed>, old: Query<Entity, With<Sunlight>>, asked: Res<crate::Asked>, card: Res<RenderDevice>, mut photos: ResMut<crate::skies::Skies>, maker: Res<crate::skymaker::Maker>, mut dragged: ResMut<crate::skies::Dragged>, mut images: ResMut<Assets<Image>>) {
    if !renewed.other(&playing.0, |p| p.game.sky.clone()) { return }
    dragged.past();
    for e in &old { commands.entity(e).despawn() }
    let sky = &playing.0.game.sky;
    commands.insert_resource(crate::skies::from_photo(sky, &mut photos, &mut images).or_else(|| crate::skymaker::had(sky, &maker)).unwrap_or_else(|| {
        let painted = images.add(cube(FACE, |way| seen(sky, way)));
        SkyPicture { seen: painted.clone(), light: painted, turn: Quat::IDENTITY, bright: BRIGHT * 1.7 }
    }));
    // Where the card cannot work out the sky's light, as some browsers', one even light of its colour stands for it.
    let middle = seen(sky, Vec3::Y) * 0.5 + seen(sky, Vec3::X) * 0.5;
    commands.insert_resource(if card.limits().max_storage_textures_per_shader_stage < 6 { GlobalAmbientLight { color: Color::linear_rgb(middle.x, middle.y, middle.z), brightness: BRIGHT * sky.strength as f32, ..default() } } else { GlobalAmbientLight::NONE });
    commands.spawn((
        Sunlight,
        DirectionalLight { color: colour(&sky.sun.colour), illuminance: SUN * sky.sun.strength as f32, shadow_maps_enabled: true, contact_shadows_enabled: !asked.plain, shadow_depth_bias: 0.02, shadow_normal_bias: 1.2, ..default() },
        Transform::default().looking_to(-sun_way(sky), Vec3::Y),
        // The first one is small, so that an edge up close is a line and not a comb.
        CascadeShadowConfigBuilder { num_cascades: if asked.plain { 2 } else { 4 }, minimum_distance: 0.5, first_cascade_far_bound: if asked.plain { 11.0 } else { 5.0 }, maximum_distance: if asked.plain { 45.0 } else { 90.0 }, overlap_proportion: 0.2 }.build(),
    ));
}
