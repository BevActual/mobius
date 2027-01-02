//! What someone alive is made of: skin, which light goes into, and hair, which it goes along. Found by what a model calls its
//! materials. Hair made of strands also gets which way each goes, darker roots, no two quite alike, and fewer and wider ones
//! further away, where a single hair is smaller than a dot of the picture.
use bevy::camera::visibility::VisibilityRange;
use bevy::gltf::GltfMaterialName;
use bevy::mesh::{Indices, VertexAttributeValues};
use bevy::prelude::*;
use std::collections::HashMap;

/// What of someone a material is, as Play's copy of Bevy counts it.
const SKIN: u8 = 1;
const HAIR: u8 = 2;
/// Which of the strands are there, how much wider each is, how many corners it has for one, and from how far to how far away,
/// in metres.
const FAR: [(u32, f32, usize, f32, f32); 3] = [(1, 1.2, 3, 0.0, 1.8), (2, 2.4, 1, 1.8, 5.0), (5, 5.5, 1, 5.0, f32::INFINITY)];

/// The same for hair in locks, each a strip with many fine hairs drawn on it.
const FAR_LOCKS: [(u32, f32, usize, f32, f32); 3] = [(1, 1.0, 2, 0.0, 1.8), (2, 1.7, 1, 1.8, 5.0), (5, 3.4, 1, 5.0, f32::INFINITY)];

/// How much wider strands are that are the same from near and far, and how many make hair.
const NEAR: f32 = 1.7;
const LEAST: usize = 100;

/// What a material is, by the words in its name; nothing for most.
fn is(name: &str) -> u8 {
    let name = name.to_lowercase();
    let has = |words: &[&str]| name.split(|c: char| !c.is_alphabetic()).any(|w| words.contains(&w));
    if has(&["hair", "brow", "brows", "eyebrows", "lash", "lashes", "eyelashes", "beard", "moustache", "fur"]) { HAIR } else if has(&["skin", "face"]) { SKIN } else { 0 }
}

fn eyes(name: &str) -> bool { name.to_lowercase().split(|c: char| !c.is_alphabetic()).any(|w| matches!(w, "eye" | "eyes" | "eyeball" | "eyeballs" | "cornea")) }
/// How rough the wet of an eye is.
const WET: f32 = 0.045;

/// The strands of a mesh, each as its first corner and how many pairs of them it has: ribbons whose sides follow one another.
fn strands(mesh: &Mesh) -> Vec<(u32, u32)> {
    let Some(sides) = mesh.indices() else { return Vec::new() };
    let sides: Vec<u32> = sides.iter().map(|i| i as u32).collect();
    let mut all: Vec<(u32, u32)> = Vec::new();
    // Each part is two triangles; the last, at the tip, can be one.
    let mut last = None;
    for s in sides.as_chunks::<3>().0 {
        let a = s[0];
        if *s == [a, a + 3, a + 2] && last == Some(a) { last = None; continue }
        if *s != [a, a + 1, a + 3] { return Vec::new() }
        last = Some(a);
        match all.last_mut() { Some((first, pairs)) if *first + (*pairs - 1) * 2 == a => *pairs += 1, _ => all.push((a, 2)) }
    }
    all
}

/// What is between the corners of a strand that bends, so that it is round and not cornered: so many more in each part of it.
fn rounder(all: &[(Vec3, Vec3)], parts: usize) -> Vec<(Vec3, Vec3)> {
    let at = |i: isize| all[i.clamp(0, all.len() as isize - 1) as usize];
    let between = |[a, b, c, d]: [Vec3; 4], t: f32| 0.5 * (2.0 * b + (c - a) * t + (2.0 * a - 5.0 * b + 4.0 * c - d) * t * t + (3.0 * b - a - 3.0 * c + d) * t * t * t);
    let mut made = Vec::with_capacity((all.len() - 1) * parts + 1);
    for i in 0..all.len() as isize - 1 {
        for p in 0..parts { let (t, four) = (p as f32 / parts as f32, [at(i - 1), at(i), at(i + 1), at(i + 2)]); made.push((between(four.map(|f| f.0), t), between(four.map(|f| f.1), t))) }
    }
    made.extend(all.last());
    made
}

/// The same for the same number, and anything from 0 to 1.
fn any(n: u32) -> f32 { let n = n.wrapping_mul(0x9E37_79B9); let n = (n ^ (n >> 15)).wrapping_mul(0x85EB_CA6B); ((n ^ (n >> 13)) >> 8) as f32 / 16_777_216.0 }

/// The middle of the box a mesh is in.
fn middle(mesh: &Mesh) -> Vec3 {
    let Some(VertexAttributeValues::Float32x3(at)) = mesh.attribute(Mesh::ATTRIBUTE_POSITION) else { return Vec3::ZERO };
    let (least, most) = at.iter().fold((Vec3::MAX, Vec3::MIN), |(a, b), p| (a.min((*p).into()), b.max((*p).into())));
    if at.is_empty() { Vec3::ZERO } else { (least + most) / 2.0 }
}

/// Every so manyth strand, so much wider and with so many more corners. What else its corners had, bones above all, is as at the
/// corner it had nearest.
fn combed(mesh: &Mesh, strands: &[(u32, u32)], every: u32, wider: f32, parts: usize) -> Option<Mesh> {
    let Some(VertexAttributeValues::Float32x3(was)) = mesh.attribute(Mesh::ATTRIBUTE_POSITION) else { return None };
    let Some(VertexAttributeValues::Float32x3(out)) = mesh.attribute(Mesh::ATTRIBUTE_NORMAL) else { return None };
    // A lock has its picture, whose first row is at the root.
    let drawn = match mesh.attribute(Mesh::ATTRIBUTE_UV_0) { Some(VertexAttributeValues::Float32x2(uv)) => Some(uv), _ => None };
    let mut picture = Vec::new();
    let (mut at, mut faces, mut ways, mut colours, mut sides, mut from) = (Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new());
    for (n, (first, pairs)) in strands.iter().enumerate().filter(|(n, _)| (*n as u32).is_multiple_of(every)) {
        // The middle of each pair, and how far its second corner is from there.
        let pair: Vec<(Vec3, Vec3)> = (0..*pairs).map(|p| { let (a, b) = (Vec3::from(was[(first + p * 2) as usize]), Vec3::from(was[(first + p * 2 + 1) as usize])); ((a + b) / 2.0, (b - a) / 2.0 * wider) }).collect();
        let pair = rounder(&pair, parts);
        // Some a little lighter, some darker.
        let own = 0.72 + 0.56 * any(n as u32);
        for (i, (middle, side)) in pair.iter().enumerate() {
            let way = (pair[(i + 1).min(pair.len() - 1)].0 - pair[i.saturating_sub(1)].0).normalize_or(Vec3::NEG_Y);
            let along = i as f32 / (pair.len() - 1) as f32;
            let light = own * (0.45 + 0.55 * (along * 3.0).min(1.0));
            let n = at.len() as u32;
            for (end, c) in [(0, *middle - *side), (1, *middle + *side)] {
                let near = first + ((i + parts / 2) / parts) as u32 * 2 + end;
                from.push(near as usize);
                if let Some(uv) = drawn {
                    let (part, over) = ((i / parts) as u32, (i % parts) as f32 / parts as f32);
                    let (here, next) = (Vec2::from(uv[(first + part * 2 + end) as usize]), Vec2::from(uv[(first + (part + 1).min(pairs - 1) * 2 + end) as usize]));
                    picture.push(here.lerp(next, over).to_array());
                }
                at.push(c.to_array());
                faces.push(out[near as usize]);
                ways.push(way.extend(1.0).to_array());
                colours.push([light, light, light, 1.0]);
            }
            if i + 1 < pair.len() { sides.extend([n, n + 1, n + 3, n, n + 3, n + 2]) }
        }
    }
    let mut made = Mesh::new(mesh.primitive_topology(), mesh.asset_usage);
    if let Some(VertexAttributeValues::Uint16x4(had)) = mesh.attribute(Mesh::ATTRIBUTE_JOINT_INDEX) { made.insert_attribute(Mesh::ATTRIBUTE_JOINT_INDEX, VertexAttributeValues::Uint16x4(from.iter().map(|f| had[*f]).collect())) }
    if let Some(VertexAttributeValues::Float32x4(had)) = mesh.attribute(Mesh::ATTRIBUTE_JOINT_WEIGHT) { made.insert_attribute(Mesh::ATTRIBUTE_JOINT_WEIGHT, from.iter().map(|f| had[*f]).collect::<Vec<_>>()) }
    // How each corner goes with the shapes of a face.
    if let (Some(had), Some(names)) = (mesh.morph_targets(), mesh.morph_target_names()) && !was.is_empty() {
        made.set_morph_targets(had.chunks(was.len()).flat_map(|one| from.iter().map(|f| one[*f])).collect());
        made.set_morph_target_names(names.to_vec());
    }
    made.insert_attribute(Mesh::ATTRIBUTE_POSITION, at);
    made.insert_attribute(Mesh::ATTRIBUTE_NORMAL, faces);
    if drawn.is_some() { made.insert_attribute(Mesh::ATTRIBUTE_UV_0, picture); }
    made.insert_attribute(Mesh::ATTRIBUTE_TANGENT, ways);
    made.insert_attribute(Mesh::ATTRIBUTE_COLOR, colours);
    made.insert_indices(Indices::U32(sides));
    Some(made)
}

/// Whether it is strands that were not combed yet.
pub fn is_hair(mesh: &Mesh) -> bool { mesh.attribute(Mesh::ATTRIBUTE_COLOR).is_none() && strands(mesh).len() >= LEAST }
/// Hair that moves with a face, combed as it comes: once, and the same from wherever one sees it.
pub fn beard(mesh: &Mesh) -> Option<Mesh> { combed(mesh, &strands(mesh), 1, if in_locks(mesh) { 1.0 } else { NEAR }, 1) }
fn in_locks(mesh: &Mesh) -> bool { mesh.contains_attribute(Mesh::ATTRIBUTE_UV_0) }

pub fn plugin(app: &mut App) { app.init_resource::<Combed>().add_systems(Update, know); }

/// Hair that is on a head or the like, and moves as one with it unless it hangs (sways.rs).
#[derive(Component)]
pub struct Strands;
/// Hair that was combed already, by the mesh it was, and where its middle is.
#[derive(Resource, Default)]
struct Combed(HashMap<AssetId<Mesh>, (Vec3, Vec<Handle<Mesh>>)>);

fn know(mut commands: Commands, mut combed_: ResMut<Combed>, mut meshes: ResMut<Assets<Mesh>>, mut materials: ResMut<Assets<StandardMaterial>>, new: Query<(Entity, &GltfMaterialName, &MeshMaterial3d<StandardMaterial>, &Mesh3d, &ChildOf, &Transform), Added<GltfMaterialName>>) {
    for (e, name, material, mesh, on, stands) in &new {
        let what = is(&name.0);
        // An eye is wet, and its white is no white paper.
        if eyes(&name.0) && let Some(mut m) = materials.get_mut(&material.0) && m.clearcoat_perceptual_roughness != WET {
            (m.clearcoat, m.clearcoat_perceptual_roughness) = (1.0, WET);
            m.base_color = m.base_color.to_linear().with_luminance(m.base_color.luminance() * 0.72).into();
        }
        if what == 0 { continue }
        if let Some(mut m) = materials.get_mut(&material.0) && m.alive != what {
            m.alive = what;
            if what == SKIN { m.reflectance = 0.42 } else { (m.double_sided, m.cull_mode) = (true, None) }
        }
        if what == SKIN && meshes.get(&mesh.0).is_some_and(|m| m.morph_targets().is_some()) { commands.entity(e).insert(crate::lines::Bare); }
        if what != HAIR { continue }
        // What moves with a face was combed when it came.
        if meshes.get(&mesh.0).is_none_or(|m| m.morph_targets().is_some()) { continue }
        // What hangs on many bones, like the hair of an arm, is small: it is the same from wherever one sees it, and wide enough to be seen from further off.
        let bones = meshes.get(&mesh.0).is_some_and(|m| m.attribute(Mesh::ATTRIBUTE_JOINT_WEIGHT).is_some());
        let (middle, levels) = match combed_.0.get(&mesh.id()) {
            Some(had) => had.clone(),
            None => {
                let made = meshes.get(&mesh.0).and_then(|m| {
                    let all = strands(m);
                    if all.len() < LEAST { return None }
                    let middle = if bones { Vec3::ZERO } else { middle(m) };
                    let (far, near) = if in_locks(m) { (FAR_LOCKS, 1.0) } else { (FAR, NEAR) };
                    Some((middle, far.iter().take(if bones { 1 } else { far.len() }).filter_map(|(every, wider, parts, ..)| Some(combed(m, &all, *every, if bones { near } else { *wider }, *parts)?.translated_by(-middle))).collect::<Vec<_>>()))
                });
                let (middle, made) = made.unwrap_or_default();
                let made: (Vec3, Vec<Handle<Mesh>>) = (middle, made.into_iter().map(|m| meshes.add(m)).collect());
                combed_.0.insert(mesh.id(), made.clone());
                made
            }
        };
        if bones { if let Some(one) = levels.first() { commands.entity(e).insert(Mesh3d(one.clone())); } continue }
        let far = if levels.first().and_then(|l| meshes.get(l)).is_some_and(in_locks) { FAR_LOCKS } else { FAR };
        // How far off it is counts from where its middle is.
        let there = *stands * Transform::from_translation(middle);
        for (n, (level, (_, _, _, from, to))) in levels.iter().zip(far).enumerate() {
            let range = VisibilityRange { start_margin: if n == 0 { -2.0..-1.0 } else { from * 0.9..from * 1.1 }, end_margin: if to.is_finite() { to * 0.9..to * 1.1 } else { 1.0e6..1.1e6 }, use_aabb: false };
            if n == 0 { commands.entity(e).insert((Mesh3d(level.clone()), range, there, Strands)); } else { commands.spawn((Mesh3d(level.clone()), MeshMaterial3d(material.0.clone()), range, there, Strands, ChildOf(on.0))); }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn skin_and_hair_are_known_by_their_names() {
        for (name, what) in [("Skin material", SKIN), ("Face material", SKIN), ("Hair.001", HAIR), ("Lashes material", HAIR), ("Eyes material", 0), ("T-shirt material", 0), ("Surface", 0), ("Chair", 0)] { assert_eq!(is(name), what, "{name}") }
    }
    #[test]
    fn strands_are_found_and_fewer_are_wider() {
        let at: Vec<[f32; 3]> = (0..4).flat_map(|s| (0..3).flat_map(move |p| [[s as f32, -p as f32, 0.0], [s as f32 + 0.1, -p as f32, 0.0]])).collect();
        let sides = (0..4u32).flat_map(|s| (0..2u32).flat_map(move |p| { let a = s * 6 + p * 2; [a, a + 1, a + 3, a, a + 3, a + 2] })).collect();
        let mesh = Mesh::new(bevy::render::render_resource::PrimitiveTopology::TriangleList, default()).with_inserted_attribute(Mesh::ATTRIBUTE_NORMAL, vec![[0.0, 0.0, 1.0]; at.len()]).with_inserted_attribute(Mesh::ATTRIBUTE_POSITION, at).with_inserted_indices(Indices::U32(sides));
        let all = strands(&mesh);
        assert_eq!(all, [(0, 3), (6, 3), (12, 3), (18, 3)]);
        let mut one = mesh.clone();
        let Some(Indices::U32(sides)) = one.indices_mut() else { panic!() };
        sides.truncate(sides.len() - 3);
        assert_eq!(strands(&one), all);
        // A small mesh counts its corners in fewer bytes.
        let few = Indices::U16(one.indices().unwrap().iter().map(|i| i as u16).collect());
        assert_eq!(strands(&one.with_inserted_indices(few)), all);
        let half = combed(&mesh, &all, 2, 3.0, 2).unwrap();
        assert_eq!(half.indices().unwrap().len(), 48);
        let Some(VertexAttributeValues::Float32x3(at)) = half.attribute(Mesh::ATTRIBUTE_POSITION) else { panic!() };
        assert!((at[1][0] - at[0][0] - 0.3).abs() < 1e-5);
        let Some(VertexAttributeValues::Float32x4(way)) = half.attribute(Mesh::ATTRIBUTE_TANGENT) else { panic!() };
        assert!(way[2][1] < -0.99);
        // A lock keeps its picture, root first.
        let places: Vec<[f32; 2]> = (0..24).map(|i| [(i % 2) as f32, (i / 2 % 3) as f32 / 2.0]).collect();
        let locks = combed(&mesh.with_inserted_attribute(Mesh::ATTRIBUTE_UV_0, places), &all, 2, 1.0, 2).unwrap();
        let Some(VertexAttributeValues::Float32x2(uv)) = locks.attribute(Mesh::ATTRIBUTE_UV_0) else { panic!() };
        assert_eq!(uv[0], [0.0, 0.0]);
        assert!((uv[3][0] - 1.0).abs() < 1e-4 && (uv[3][1] - 0.25).abs() < 1e-3);
    }
}
