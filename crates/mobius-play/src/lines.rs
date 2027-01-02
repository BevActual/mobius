//! The lines of a face: across the forehead when the brows go up, between them when they come down, beside the eyes when they
//! narrow, and from the nose past the mouth in a smile. Worked out from where the brows, eyes and mouth of a face are, drawn once
//! into a picture of four kinds of them, and there only as far as the face makes them (Play's copy of Bevy reads it).
use bevy::asset::RenderAssetUsages;
use bevy::image::{ImageAddressMode, ImageFilterMode, ImageSampler, ImageSamplerDescriptor};
use bevy::mesh::{MeshTag, VertexAttributeValues};
use bevy::prelude::*;
use bevy::render::render_resource::{Extent3d, TextureDimension, TextureFormat};
use std::f32::consts::PI;

const SIZE: usize = 1024;
/// Where things are in a face seen from the front, from the middle of it, in metres of a usual one; and how much larger it is.
#[derive(Clone, Copy, Debug)]
struct Plan { middle: Vec2, size: f32, brow: Vec2, mouth: Vec2, nose: Vec2 }

/// The eyes of most are so far from the middle.
const EYE: f32 = 0.0305;

fn groove(off: f32, wide: f32) -> f32 { (-(off / wide) * (off / wide)).exp() }
/// 1 between two places, and nothing a little outside them.
fn within(v: f32, from: f32, to: f32, soft: f32) -> f32 { ((v - from) / soft + 1.0).clamp(0.0, 1.0) * ((to - v) / soft + 1.0).clamp(0.0, 1.0) }
/// How far from a line of straight parts, and how far along it, 0 to 1.
fn from_line(p: Vec2, line: &[Vec2]) -> (f32, f32) {
    let mut best = (f32::MAX, 0.0);
    for (i, w) in line.windows(2).enumerate() {
        let way = w[1] - w[0];
        let t = ((p - w[0]).dot(way) / way.length_squared()).clamp(0.0, 1.0);
        let off = p.distance(w[0] + way * t);
        if off < best.0 { best = (off, (i as f32 + t) / (line.len() - 1) as f32) }
    }
    best
}
/// A line that bends, through three places.
fn bent(a: Vec2, b: Vec2, c: Vec2) -> [Vec2; 9] { std::array::from_fn(|i| { let t = i as f32 / 8.0; let m = b * 2.0 - (a + c) / 2.0; a * (1.0 - t) * (1.0 - t) + m * 2.0 * t * (1.0 - t) + c * t * t }) }

impl Plan {
    /// From the shapes of a face that was made lighter (face.rs): each moves most where it is.
    fn of(mesh: &Mesh) -> Option<Plan> {
        let Some(VertexAttributeValues::Float32x3(at)) = mesh.attribute(Mesh::ATTRIBUTE_POSITION) else { return None };
        let (names, all) = (mesh.try_morph_target_names().ok()??, mesh.try_morph_targets().ok()?);
        if at.is_empty() { return None }
        // The middle of what it moves, by how far, on the left and on the right.
        let find = |name: &str| {
            let n = names.iter().position(|n| n == name)?;
            let moved = all.chunks(at.len()).nth(n)?;
            let most = moved.iter().map(|m| m.position.length()).fold(0.0, f32::max);
            let mut sides = [(Vec2::ZERO, 0.0f32); 2];
            for (p, m) in at.iter().zip(moved) { let w = (m.position.length() / most.max(1e-9) - 0.6).max(0.0); let s = &mut sides[usize::from(p[0] < 0.0)]; s.0 += Vec2::new(p[0], p[1]) * w; s.1 += w; }
            let [l, r] = sides.map(|(sum, w)| (w > 0.0).then(|| sum / w));
            Some((l?, r?))
        };
        let (eyes, brows, mouth) = (find("eyeblink")?, find("browdown")?, find("mouthsmile")?);
        let middle = (eyes.0 + eyes.1) / 2.0;
        let size = (eyes.0.x - eyes.1.x) / 2.0 / EYE;
        if !(0.5..2.0).contains(&size) { return None }
        let half = |(l, r): (Vec2, Vec2)| Vec2::new((l.x - r.x) / 2.0, (l.y + r.y) / 2.0 - middle.y) / size;
        let (brow, mouth) = (half(brows), half(mouth));
        // Without a nose that wrinkles it is between the eyes and the mouth.
        Some(Plan { middle, size, brow, mouth, nose: Vec2::new(0.0165, mouth.y * 0.46) })
    }
    /// How deep each kind of line is at a place, as the face is seen from the front.
    fn at(&self, p: Vec2) -> [f32; 4] {
        let p = (p - self.middle) / self.size;
        let (side, a) = (p.x.signum(), Vec2::new(p.x.abs(), p.y));
        let wave = |k: f32, by: f32| (p.x * k + by).sin();
        // Across the forehead, no two alike, and not quite level.
        let mut forehead = 0.0f32;
        for i in 0..4 {
            let n = i as f32;
            let y = self.brow.y + 0.0165 + n * 0.0105 + 0.0013 * wave(85.0, n * 2.1) + 0.0007 * wave(210.0, n * 4.7) + 0.0035 * (a.x / 0.045).powi(2);
            let long = 0.047 - 0.004 * (n - 1.0).abs();
            forehead = forehead.max(groove(p.y - y, 0.00115) * within(a.x, 0.0, long, 0.012) * (0.72 + 0.28 * wave(60.0 + 13.0 * n, n * 1.7)) * [0.8, 1.0, 0.85, 0.55][i]);
        }
        // Up between the brows, one on each side, the left a little longer; and one across the top of the nose.
        let (low, high) = (self.brow.y - 0.011, self.brow.y + 0.009 + 0.003 * side);
        let over = a.x - 0.0073 - 0.0022 * ((p.y - low) / (high - low)) - 0.0006 * (p.y * 300.0).sin();
        let frown = (groove(over, 0.0012) * within(p.y, low, high, 0.006) * if side > 0.0 { 1.0 } else { 0.8 }).max(0.6 * groove(p.y - (low - 0.003) + 0.0022 * (a.x / 0.008).powi(2), 0.0011) * within(a.x, 0.0, 0.006, 0.005));
        // Beside each eye, and under it.
        let from = a - Vec2::new(EYE + 0.0165, -0.0015);
        let (far, angle) = (from.length(), from.y.atan2(from.x));
        let mut eye = 0.0f32;
        for (i, way) in [0.52f32, 0.12, -0.26, -0.62].into_iter().enumerate() {
            let off = (angle - way - 5.0 * (far - 0.01) * way) * far;
            eye = eye.max(groove(off, 0.0009) * within(far, 0.004, 0.019 - 0.002 * (i as f32 - 1.2).abs(), 0.004) * [0.7, 1.0, 1.0, 0.7][i] * if from.x > 0.0 { 1.0 } else { 0.0 });
        }
        let (off, along) = from_line(a, &bent(Vec2::new(0.016, -0.0105), Vec2::new(EYE, -0.0165), Vec2::new(EYE + 0.0135, -0.0115)));
        eye = eye.max(0.55 * groove(off, 0.0011) * (along * PI).sin());
        // From beside the nose, past the corner of the mouth.
        let (off, along) = from_line(a, &bent(self.nose + Vec2::new(0.001, 0.002), (self.nose + self.mouth) / 2.0 + Vec2::new(0.0085, 0.003), self.mouth + Vec2::new(0.0095, -0.005)));
        let smile = groove(off, 0.0021) * (along * 1.06 * PI).sin().max(0.0).powf(0.55);
        [forehead, frown, eye, smile]
    }
}

/// The picture of the lines of a face, by where its corners are in its own pictures; none for what has no brows, eyes and mouth.
pub fn drawn(mesh: &Mesh) -> Option<Image> {
    let plan = Plan::of(mesh)?;
    let (Some(VertexAttributeValues::Float32x3(at)), Some(VertexAttributeValues::Float32x2(uv)), Some(faces)) = (mesh.attribute(Mesh::ATTRIBUTE_POSITION), mesh.attribute(Mesh::ATTRIBUTE_UV_0), mesh.indices()) else { return None };
    let faces: Vec<usize> = faces.iter().collect();
    let front = plan.middle.y;
    let (low, high) = (front - 0.1 * plan.size, front + 0.1 * plan.size);
    let mut picture = vec![0u8; SIZE * SIZE * 4];
    for t in faces.as_chunks::<3>().0 {
        let p = t.map(|i| Vec3::from(at[i]));
        // The back of the head has none.
        if p.iter().all(|p| p.y < low || p.y > high) || (p[1] - p[0]).cross(p[2] - p[0]).z <= 0.0 { continue }
        let c = t.map(|i| Vec2::from(uv[i]) * SIZE as f32 - 0.5);
        let whole = (c[1] - c[0]).perp_dot(c[2] - c[0]);
        if whole.abs() < 1e-6 { continue }
        let (least, most) = (c[0].min(c[1]).min(c[2]).floor().max(Vec2::ZERO), c[0].max(c[1]).max(c[2]).ceil().min(Vec2::splat(SIZE as f32 - 1.0)));
        for y in least.y as usize..=most.y.max(0.0) as usize { for x in least.x as usize..=most.x.max(0.0) as usize {
            let d = Vec2::new(x as f32, y as f32);
            let (v, w) = ((d - c[0]).perp_dot(c[2] - c[0]) / whole, (c[1] - c[0]).perp_dot(d - c[0]) / whole);
            // A little over its sides, so that no seam is left between two.
            if v < -0.02 || w < -0.02 || v + w > 1.02 { continue }
            let p = p[0] + (p[1] - p[0]) * v + (p[2] - p[0]) * w;
            for (to, deep) in picture[(y * SIZE + x) * 4..][..4].iter_mut().zip(plan.at(p.truncate())) { *to = (deep.clamp(0.0, 1.0) * 255.0) as u8 }
        } }
    }
    // Smaller ones for from further off, each dot the middle of four.
    let (mut all, mut was, mut size, mut levels) = (picture.clone(), picture, SIZE, 1);
    while size > 1 {
        let half = size / 2;
        let next: Vec<u8> = (0..half * half * 4).map(|i| { let (x, y, c) = (i / 4 % half * 2, i / 4 / half * 2, i % 4); let of = |x: usize, y: usize| u32::from(was[(y * size + x) * 4 + c]); ((of(x, y) + of(x + 1, y) + of(x, y + 1) + of(x + 1, y + 1)) / 4) as u8 }).collect();
        all.extend_from_slice(&next);
        (was, size, levels) = (next, half, levels + 1);
    }
    let mut image = Image::new_uninit(Extent3d { width: SIZE as u32, height: SIZE as u32, depth_or_array_layers: 1 }, TextureDimension::D2, TextureFormat::Rgba8Unorm, RenderAssetUsages::RENDER_WORLD);
    image.texture_descriptor.mip_level_count = levels;
    image.data = Some(all);
    image.sampler = ImageSampler::Descriptor(ImageSamplerDescriptor { address_mode_u: ImageAddressMode::ClampToEdge, address_mode_v: ImageAddressMode::ClampToEdge, mag_filter: ImageFilterMode::Linear, min_filter: ImageFilterMode::Linear, mipmap_filter: ImageFilterMode::Linear, ..default() });
    Some(image)
}

/// A face that has no lines yet.
#[derive(Component)]
pub struct Bare;
pub fn plugin(app: &mut App) { app.add_systems(Update, draw); }

fn draw(mut commands: Commands, bare: Query<(Entity, &Mesh3d, &MeshMaterial3d<StandardMaterial>), With<Bare>>, meshes: Res<Assets<Mesh>>, mut materials: ResMut<Assets<StandardMaterial>>, mut pictures: ResMut<Assets<Image>>) {
    for (e, mesh, material) in &bare {
        let Some(m) = meshes.get(&mesh.0) else { continue };
        let names = m.try_morph_target_names().ok().flatten().unwrap_or_default();
        // It has all its shapes still, and gets fewer in a moment (face.rs).
        if !names.iter().any(|n| n == "eyeblink") && names.iter().any(|n| crate::face::shape(n).is_some()) { continue }
        commands.entity(e).remove::<Bare>();
        if materials.get(&material.0).is_none_or(|m| m.occlusion_texture.is_some()) { commands.entity(e).insert(tag([0.0; 4])); continue }
        let Some(made) = drawn(m) else { continue };
        if let Some(mut m) = materials.get_mut(&material.0) { m.occlusion_texture = Some(pictures.add(made)); }
        commands.entity(e).insert(tag([0.0; 4]));
    }
}

/// How much there is of each kind, as the shader takes it.
pub fn tag(much: [f32; 4]) -> MeshTag { MeshTag::new(u32::from_le_bytes(much.map(|m| (m.clamp(0.0, 1.0) * 255.0) as u8))) }

#[cfg(test)]
mod tests {
    use super::*;
    const PLAN: Plan = Plan { middle: Vec2::ZERO, size: 1.0, brow: Vec2::new(0.03, 0.02), mouth: Vec2::new(0.025, -0.065), nose: Vec2::new(0.0165, -0.03) };

    #[test]
    fn each_line_is_where_it_belongs() {
        let most = |kind: usize, x: (f32, f32), y: (f32, f32)| (0..80).flat_map(|i| (0..80).map(move |j| Vec2::new(x.0 + (x.1 - x.0) * i as f32 / 79.0, y.0 + (y.1 - y.0) * j as f32 / 79.0))).map(|p| PLAN.at(p)[kind]).fold(0.0, f32::max);
        // The forehead's are on it and not at the chin; the frown's are between the brows; the eye's beside it; the smile's on the cheek.
        assert!(most(0, (-0.03, 0.03), (0.03, 0.07)) > 0.8 && most(0, (-0.05, 0.05), (-0.09, 0.02)) < 0.05);
        assert!(most(1, (0.004, 0.012), (0.01, 0.03)) > 0.8 && most(1, (0.025, 0.05), (-0.1, 0.1)) < 0.05);
        assert!(most(2, (0.05, 0.07), (-0.02, 0.02)) > 0.8 && most(2, (-0.01, 0.01), (-0.1, 0.1)) < 0.05);
        assert!(most(3, (0.015, 0.045), (-0.07, -0.02)) > 0.8 && most(3, (-0.01, 0.01), (-0.1, 0.1)) < 0.05);
        assert_eq!(tag([1.0, 0.0, 2.0, -1.0]).value, 0x00FF_00FF);
    }
}
