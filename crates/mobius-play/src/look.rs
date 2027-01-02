//! How a kind of thing looks: 3D's scene objects as triangles. A kind's objects of one finish are one mesh with their
//! colours in its corners, so a tree is drawn in one go, and ten thousand of them together.
use crate::{colour, gl};
use bevy::asset::RenderAssetUsages;
use bevy::mesh::Indices;
use bevy::prelude::*;
use bevy::render::render_resource::PrimitiveTopology;
use play_world::files::{Grows, Kind, Object};
use play_world::ground::Ground;
use play_world::tri::{Tri, shape, v3};
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;
use std::f32::consts::TAU;

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug, Default)]
pub enum Over { #[default] No, Path, Water }
/// What a surface is besides its colour, rounded so that things alike share it.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Debug)]
pub struct Finish { pub metal: u8, pub rough: u8, pub emit: u16, /** The colour it gives off. */ pub gives: [u8; 3], pub grass: bool, /** What lies over the ground besides. */ pub over: Over, /** The picture over it, by its file. */ pub picture: Option<Arc<str>>, /** The surface it is made of. */ pub made_of: Option<MadeOf> }
/// A surface by its name, with its bumps and its shine in tenths.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Debug)]
pub struct MadeOf { pub id: Arc<str>, pub bumps: u8, pub shine: u8 }

/// Triangles with their colours, as Bevy draws them: y up.
#[derive(Default)]
pub struct Coloured { at: Vec<[f32; 3]>, out: Vec<[f32; 3]>, pub colour: Vec<[f32; 4]>, pub sides: Vec<u32>, /** Where on its picture each corner is; none where there is no picture. */ on: Vec<[f32; 2]>, /** Which way the picture's right is there, for what has bumps. */ right: Vec<[f32; 4]> }
impl Coloured {
    pub fn add(&mut self, t: &Tri, colour: impl Fn(Vec3) -> [f32; 4]) {
        let n = self.at.len() as u32;
        self.at.extend(t.at.iter().map(|p| gl(*p).to_array()));
        self.out.extend(t.out.iter().map(|p| gl(*p).to_array()));
        self.colour.extend(t.at.iter().map(|p| colour(*p)));
        self.sides.extend(t.sides.iter().flatten().map(|i| i + n));
    }
    /// With its picture laid flat on each side from the way that side faces, as if it were papered: straight up on walls, and
    /// the size it says whatever the size of the object.
    fn papered(&mut self, t: &Tri, o: &Object, tint: [f32; 4]) {
        let forth = o.pose().rotation;
        let forth = Quat::from_xyzw(forth.x as f32, forth.y as f32, forth.z as f32, forth.w as f32);
        let back = forth.inverse();
        let across = o.material.covers() as f32;
        // A corner between two sides lies on the picture in two places.
        for side in &t.sides {
            let at = side.map(|i| t.at[i as usize]);
            let way = back * (at[1] - at[0]).cross(at[2] - at[0]);
            let flat = way.abs();
            let right = forth * if flat.z >= flat.x.max(flat.y) { Vec3::X * way.z.signum() } else if flat.x > flat.y { Vec3::Y * way.x.signum() } else { -Vec3::X * way.y.signum() };
            let n = self.at.len() as u32;
            for (i, p) in side.iter().zip(at) {
                let p2 = (back * (p - v3(o.at)) + v3(o.lies)) / across;
                self.on.push(if flat.z >= flat.x.max(flat.y) { [p2.x * way.z.signum(), -p2.y] } else if flat.x > flat.y { [p2.y * way.x.signum(), -p2.z] } else { [-p2.x * way.y.signum(), -p2.z] });
                self.at.push(gl(p).to_array());
                self.out.push(gl(t.out[*i as usize]).to_array());
                self.colour.push(tint);
                self.right.push(gl(right).extend(1.0).to_array());
            }
            self.sides.extend([n, n + 1, n + 2]);
        }
    }
    fn mesh(self) -> Mesh {
        let (on, right) = (self.on, self.right);
        let mesh = Mesh::new(PrimitiveTopology::TriangleList, RenderAssetUsages::RENDER_WORLD)
            .with_inserted_attribute(Mesh::ATTRIBUTE_POSITION, self.at)
            .with_inserted_attribute(Mesh::ATTRIBUTE_NORMAL, self.out)
            .with_inserted_attribute(Mesh::ATTRIBUTE_COLOR, self.colour)
            .with_inserted_indices(Indices::U32(self.sides));
        if on.is_empty() { mesh } else { mesh.with_inserted_attribute(Mesh::ATTRIBUTE_UV_0, on).with_inserted_attribute(Mesh::ATTRIBUTE_TANGENT, right) }
    }
}

/// A part of a thing that changes when it is lit.
#[derive(Clone)]
pub struct Bulb { pub mesh: Handle<Mesh>, pub off: Handle<StandardMaterial>, pub on: Handle<StandardMaterial> }
/// How far in the triangles of its shape a colour goes, what part of the light it gives back, and how much it gives off.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Hue { pub to: usize, pub back: Vec3, pub gives: Vec3, pub lit: Option<Vec3> }
/// A kind, ready to draw.
#[derive(Clone, Default)]
pub struct Drawn {
    pub parts: Vec<(Handle<Mesh>, Handle<StandardMaterial>, bool)>,
    pub bulbs: Vec<Bulb>,
    /// Its shape, z up, to find what is under the pointer, and the box round it. What only grows on it is left out.
    pub shape: std::sync::Arc<Tri>, pub hues: std::sync::Arc<Vec<Hue>>, pub low: Vec3, pub high: Vec3,
    pub tracks: Vec<play_world::road::Track>,
    /// What grows on it, in pieces, each with what it was made of.
    green: Vec<(Piece, u64, Handle<Mesh>)>,
}

/// The finishes made so far, shared by every kind.
#[derive(Resource, Default)]
pub struct Finishes(BTreeMap<Finish, Handle<StandardMaterial>>);
impl Finishes {
    /// What is drawn with a picture that is another now takes it up when the finish is looked at again.
    pub fn look_again(&self, materials: &mut Assets<StandardMaterial>, which: impl Fn(&Finish) -> bool) { for (_, m) in self.0.iter().filter(|(f, _)| which(f)) { if let Some(mut m) = materials.get_mut(m) { m.double_sided = false } } }
}

/// The pictures laid on things, by their files in the game.
#[derive(Resource, Default)]
pub struct Pictures { all: HashMap<(Arc<str>, Lies), Handle<Image>>, pub surfaces: crate::surface::Surfaces }
/// What can lie over a thing: a picture of the game, or one of the three of a surface.
pub enum Cloth<'a> { Picture(&'a Arc<str>), Surface(&'a Arc<str>, crate::surface::Of) }
/// How a picture lies: again and again both ways, again and again along only, once, or once with its dots as they are.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Lies { Over, Along, Once, Dots }
impl Pictures {
    pub fn get(&mut self, what: &Cloth, from: &bevy::asset::io::memory::Dir, images: &mut Assets<Image>) -> Option<Handle<Image>> { match what { Cloth::Picture(path) => self.lying(path, Lies::Over, from, images), Cloth::Surface(id, of) => Some(self.surfaces.get(id, *of, images)) } }
    pub fn lying(&mut self, path: &Arc<str>, lies: Lies, from: &bevy::asset::io::memory::Dir, images: &mut Assets<Image>) -> Option<Handle<Image>> {
        let key = (path.clone(), lies);
        if let Some(had) = self.all.get(&key) { return Some(had.clone()) }
        let made = images.add(picture(from, path, lies)?);
        self.all.insert(key, made.clone());
        Some(made)
    }
    /// One whose file is another now is that wherever it is.
    pub fn again(&self, path: &str, from: &bevy::asset::io::memory::Dir, images: &mut Assets<Image>, finishes: &Finishes, materials: &mut Assets<StandardMaterial>) {
        for ((_, lies), had) in self.all.iter().filter(|((p, _), _)| **p == *path) { if let Some(now) = picture(from, path, *lies) { let _ = images.insert(had, now); } }
        finishes.look_again(materials, |f| f.picture.as_deref() == Some(path));
    }
}
/// A picture that repeats, with smaller ones of itself for further away, or it would shimmer there.
fn picture(from: &bevy::asset::io::memory::Dir, path: &str, lies: Lies) -> Option<Image> {
    use bevy::image::{CompressedImageFormats, ImageAddressMode, ImageFilterMode, ImageSampler, ImageSamplerDescriptor, ImageType};
    use bevy::render::render_resource::{Extent3d, TextureDimension, TextureFormat};
    let file = from.get_asset(std::path::Path::new(path))?;
    let end = path.rsplit('.').next()?;
    let read = if end == "svg" { drawn(file.value(), if lies == Lies::Over { MOST_PICTURE } else { MOST_PICTURE * 2 }).inspect_err(|e| warn!("{path} could not be drawn: {e}")).ok()? } else { Image::from_buffer(file.value(), ImageType::Extension(end), CompressedImageFormats::NONE, true, ImageSampler::Default, RenderAssetUsages::RENDER_WORLD)
        .inspect_err(|e| warn!("{path} could not be read: {e}")).ok()?.convert(TextureFormat::Rgba8UnormSrgb)? };
    let (mut wide, mut high) = (read.width() as usize, read.height() as usize);
    // Larger than this nobody sees on a surface, and small computers cannot hold many. Many drawings side by side may be wider.
    let most = if lies == Lies::Over { MOST_PICTURE } else { MOST_PICTURE * 2 };
    let mut smaller = vec![(read.data?, wide, high)];
    while wide > 1 || high > 1 { let next = smaller.last().map(|(l, w, h)| half(l, *w, *h))?; (wide, high) = (next.1, next.2); smaller.push(next) }
    // Where nothing is seen it has the colour of what is next to it, or dark would show along every edge.
    for i in (0..smaller.len() - 1).rev() {
        let (fine, rough) = smaller.split_at_mut(i + 1);
        let (Some((to, w, h)), Some((of, rw, rh))) = (fine.last_mut(), rough.first()) else { break };
        for y in 0..*h { for x in 0..*w { let at = (y * *w + x) * 4; if to[at + 3] == 0 { let o = ((y / 2).min(rh - 1) * rw + (x / 2).min(rw - 1)) * 4; to[at..at + 3].copy_from_slice(&of[o..o + 3]) } } }
    }
    let kept: Vec<_> = smaller.into_iter().filter(|(_, w, h)| *w.max(h) <= most).take(if lies == Lies::Dots { 1 } else { usize::MAX }).collect();
    let (levels, all) = (kept.len() as u32, kept.into_iter().flat_map(|l| l.0).collect::<Vec<u8>>());
    let first = (read.texture_descriptor.size.width as usize, read.texture_descriptor.size.height as usize);
    let shrunk = (0..).map(|k| ((first.0 >> k).max(1), (first.1 >> k).max(1))).find(|(w, h)| *w.max(h) <= most)?;
    let mut made = Image::new_uninit(Extent3d { width: shrunk.0 as u32, height: shrunk.1 as u32, depth_or_array_layers: 1 }, TextureDimension::D2, TextureFormat::Rgba8UnormSrgb, RenderAssetUsages::RENDER_WORLD);
    made.texture_descriptor.mip_level_count = levels;
    made.data = Some(all);
    made.sampler = ImageSampler::Descriptor(ImageSamplerDescriptor {
        address_mode_u: if matches!(lies, Lies::Over | Lies::Along) { ImageAddressMode::Repeat } else { ImageAddressMode::ClampToEdge }, address_mode_v: if lies == Lies::Over { ImageAddressMode::Repeat } else { ImageAddressMode::ClampToEdge },
        mag_filter: if lies == Lies::Dots { ImageFilterMode::Nearest } else { ImageFilterMode::Linear }, min_filter: if lies == Lies::Dots { ImageFilterMode::Nearest } else { ImageFilterMode::Linear }, mipmap_filter: ImageFilterMode::Linear,
        // Ground seen along itself stays sharp.
        anisotropy_clamp: if lies == Lies::Dots { 1 } else { 8 }, ..default()
    });
    Some(made)
}
const MOST_PICTURE: usize = 2048;
/// How high a drawing that has no dots of its own is made.
const DRAWN_HIGH: f32 = 768.0;
/// An SVG as dots, as large as it is ever seen.
fn drawn(svg: &[u8], most: usize) -> Result<Image, String> {
    use bevy::render::render_resource::{Extent3d, TextureDimension, TextureFormat};
    let tree = play_world::files::drawing(svg)?;
    let (w, h) = (tree.size().width(), tree.size().height());
    let by = (DRAWN_HIGH / h).min(most as f32 / w).max(1e-3);
    let (wide, high) = (((w * by).round() as u32).max(1), ((h * by).round() as u32).max(1));
    let mut on = resvg::tiny_skia::Pixmap::new(wide, high).ok_or("it is too large")?;
    resvg::render(&tree, resvg::tiny_skia::Transform::from_scale(wide as f32 / w, high as f32 / h), &mut on.as_mut());
    Ok(Image::new(Extent3d { width: wide, height: high, depth_or_array_layers: 1 }, TextureDimension::D2, on.take_demultiplied(), TextureFormat::Rgba8UnormSrgb, RenderAssetUsages::RENDER_WORLD))
}
/// Each four dots as one, mixed as light is.
fn half(from: &[u8], wide: usize, high: usize) -> (Vec<u8>, usize, usize) {
    let light: [f32; 256] = std::array::from_fn(|i| (i as f32 / 255.0).powf(2.2));
    let (w, h) = ((wide / 2).max(1), (high / 2).max(1));
    let mut out = Vec::with_capacity(w * h * 4);
    for y in 0..h { for x in 0..w {
        let of = [(0, 0), (1, 0), (0, 1), (1, 1)].map(|(a, b)| ((y * 2 + b).min(high - 1) * wide + (x * 2 + a).min(wide - 1)) * 4);
        // What is not seen does not count for the colour.
        let much = of.map(|i| f32::from(from[i + 3]));
        let whole: f32 = much.iter().sum();
        for c in 0..3 { out.push(if whole > 0.0 { ((of.iter().zip(much).map(|(i, m)| light[from[i + c] as usize] * m).sum::<f32>() / whole).powf(1.0 / 2.2) * 255.0).round() as u8 } else { 0 }) }
        out.push((whole / 4.0) as u8);
    } }
    (out, w, h)
}

fn finish(o: &Object, grass: bool) -> Finish {
    let m = &o.material;
    if let Some(id) = m.made_of.as_deref().filter(|_| !grass) { return Finish { metal: 0, rough: 0, emit: 0, gives: [0; 3], grass, over: Over::No, picture: None, made_of: Some(MadeOf { id: id.into(), bumps: tenths(m.bumps), shine: tenths(m.shine) }) } }
    Finish { metal: (m.metal * 10.0).round() as u8, rough: (m.rough * 10.0).round() as u8, emit: (m.emit * 20.0).round() as u16, gives: if m.emit > 0.0 { colour(&m.colour).to_srgba().to_u8_array_no_alpha() } else { [0; 3] }, grass, over: Over::No, picture: m.picture.as_deref().filter(|_| !grass).map(Arc::from), made_of: None }
}
fn tenths(v: f64) -> u8 { (v.clamp(0.0, 2.0) * 10.0).round() as u8 }

/// Light given off, for a colour with this `emit`, against the brightness the scene is seen at.
pub fn glow(colour: LinearRgba, emit: f64) -> LinearRgba { colour * (emit as f32 * 2.5) }

/// `ground` is what was shaped of it by hand, and `had` how it was drawn before: what grows where nothing changed is kept.
pub fn draw(kind: &Kind, ground: Option<&Ground>, had: Option<&Drawn>, finishes: &mut Finishes, meshes: &mut Assets<Mesh>, materials: &mut Assets<StandardMaterial>, mut picture: impl FnMut(&Cloth) -> Option<Handle<Image>>) -> Drawn {
    let mut parts: BTreeMap<Finish, Coloured> = BTreeMap::new();
    let mut drawn = Drawn::default();
    let mut whole = Tri::default();
    // A model is taken hold of by what it is solid as.
    let shape = |o: &Object| { let t = shape(o); ground.map_or_else(|| t.clone(), |g| g.shaped(&t)) };
    let held = if kind.look.model.is_some() && kind.look.objects.is_empty() { kind.body.solid.as_deref().unwrap_or_default() } else { &kind.look.objects };
    let all: Vec<Tri> = held.iter().map(shape).collect();
    for t in &all {
        let n = whole.at.len() as u32;
        whole.at.extend(&t.at);
        whole.sides.extend(t.sides.iter().map(|s| s.map(|i| i + n)));
    }
    if let Some(d) = &kind.look.drawn {
        // A picture is taken hold of anywhere on it.
        let (w, h, n) = (d.wide as f32 / 2.0, d.high as f32, whole.at.len() as u32);
        whole.at.extend([Vec3::new(-w, 0.0, 0.0), Vec3::new(w, 0.0, 0.0), Vec3::new(w, 0.0, h), Vec3::new(-w, 0.0, h)]);
        whole.sides.extend([[n, n + 1, n + 2], [n, n + 2, n + 3]]);
    }
    (drawn.low, drawn.high) = whole.at.iter().fold((Vec3::INFINITY, Vec3::NEG_INFINITY), |(a, b), p| (a.min(*p), b.max(*p)));
    if kind.look.drawn.is_some() { drawn.low.y -= 0.05; drawn.high.y += 0.05 }
    let mut to = 0;
    drawn.hues = std::sync::Arc::new(held.iter().zip(&all).map(|(o, t)| {
        to += t.sides.len();
        let m = &o.material;
        let real = m.made_of.as_deref().and_then(play_world::surfaces::named);
        let own = real.map(|s| colour(&s.colour)).or_else(|| (m.picture.is_none() && m.made_of.is_none() && kind.look.model.is_none()).then(|| colour(&m.colour))).map_or(Vec3::splat(0.4), |c| c.to_linear().to_vec3());
        let tint = m.tint.as_ref().filter(|_| m.made_of.is_some()).map_or(Vec3::ONE, |t| colour(t).to_linear().to_vec3());
        Hue { to, back: own * tint, gives: glow(colour(&m.colour).to_linear(), m.emit).to_vec3(), lit: o.lit.as_ref().map(|l| glow(colour(&l.colour).to_linear(), l.emit).to_vec3()) }
    }).collect());
    drawn.shape = std::sync::Arc::new(whole);
    for (o, t) in kind.look.objects.iter().zip(&all) {
        if let Some(lit) = &o.lit {
            let mut c = Coloured::default();
            c.add(t, |_| [1.0; 4]);
            let plain = StandardMaterial { base_color: colour(&o.material.colour), metallic: o.material.metal as f32, perceptual_roughness: o.material.rough as f32, ..default() };
            let on = StandardMaterial { emissive: glow(colour(&lit.colour).to_linear(), lit.emit), ..plain.clone() };
            drawn.bulbs.push(Bulb { mesh: meshes.add(c.mesh()), off: materials.add(plain), on: materials.add(on) });
            continue;
        }
        let c = colour(&o.material.colour).to_linear().to_f32_array();
        let part = parts.entry(finish(o, false)).or_default();
        if let Some(f) = o.material.tint.as_ref().filter(|_| o.material.made_of.is_some()) { part.papered(t, o, colour(f).to_linear().to_f32_array()) } else if o.material.picture.is_some() || o.material.made_of.is_some() { part.papered(t, o, [1.0; 4]) } else { part.add(t, |_| c) }
    }
    let mut green = Green::default();
    for grows in &kind.look.grows { if let Some(on) = kind.look.objects.iter().find(|o| o.name == grows.on) { grow(&play_world::tri::shape(on), ground, grows, &mut green) } }
    if let Some(g) = ground && let Some(top) = kind.look.objects.get(g.top).and(all.get(g.top)) { lie_over(kind, g, top, &mut parts, &mut green); for t in &g.roads { crate::drive::road(t, &mut parts) } drawn.tracks.clone_from(&g.roads) }
    let mut material = |f: &Finish| finishes.0.entry(f.clone()).or_insert_with(|| {
        let emit = f64::from(f.emit) / 20.0;
        if f.over != Over::No {
            let water = f.over == Over::Water;
            return materials.add(StandardMaterial { base_color: Color::WHITE, perceptual_roughness: if water { 0.08 } else { 0.95 }, reflectance: if water { 0.6 } else { 0.2 }, alpha_mode: AlphaMode::Blend, depth_bias: if water { 2.0 } else { 1.0 }, ..default() });
        }
        if let Some(MadeOf { id, bumps, shine }) = &f.made_of {
            use crate::surface::Of;
            let mut of = |of| picture(&Cloth::Surface(id, of));
            let light = of(Of::Shine);
            // Twice the shine is nearly polished, and none of it is as dull as can be.
            let s = f32::from(*shine) / 10.0;
            return materials.add(StandardMaterial {
                base_color_texture: of(Of::Colour), normal_map_texture: (*bumps > 0).then(|| of(Of::Bumps(*bumps))).flatten(), occlusion_texture: light.clone(), metallic_roughness_texture: light,
                metallic: 1.0, perceptual_roughness: if s < 1.0 { 1.6 - 0.6 * s } else { 1.0 - 0.7 * (s - 1.0) }, ..default()
            });
        }
        materials.add(StandardMaterial {
            base_color: Color::WHITE, base_color_texture: f.picture.as_ref().and_then(|p| picture(&Cloth::Picture(p))), metallic: f32::from(f.metal) / 10.0, perceptual_roughness: (f32::from(f.rough) / 10.0).max(0.05), reflectance: if f.grass { 0.15 } else { 0.4 },
            // The corners' colours do not reach what is given off, so each colour that glows has a finish of its own.
            emissive: glow(Color::srgb_u8(f.gives[0], f.gives[1], f.gives[2]).to_linear(), emit), cull_mode: if f.grass { None } else { Some(bevy::render::render_resource::Face::Back) }, double_sided: false, ..default()
        })
    }).clone();
    for (f, part) in parts { drawn.parts.push((meshes.add(part.mesh()), material(&f), f.over == Over::No)) }
    for (piece, (made_of, blades)) in green.pieces {
        let mesh = had.and_then(|h| h.green.binary_search_by(|o| o.0.cmp(&piece)).ok().map(|n| &h.green[n])).filter(|o| o.1 == made_of).map_or_else(|| meshes.add(grown(&green.sorts, &blades).mesh()), |o| o.2.clone());
        drawn.parts.push((mesh.clone(), material(&piece.0), false));
        drawn.green.push((piece, made_of, mesh));
    }
    drawn
}

/// Puts small things on the parts of an object that face up, spread by its area, the same way each time.
/// `on` is that object as it was made: where each stands is found on it, and then how high that is now.
fn grow(on: &Tri, ground: Option<&Ground>, grows: &Grows, green: &mut Green) {
    let mut total = 0.0;
    let sides: Vec<(f32, [Vec3; 3])> = on.sides.iter().filter_map(|s| {
        let [a, b, c] = s.map(|i| on.at[i as usize]);
        let n = (b - a).cross(c - a);
        (n.normalize_or_zero().z > 0.9).then(|| { total += n.length(); (total, [a, b, c]) })
    }).collect();
    if sides.is_empty() { return }
    let small: Vec<(Finish, usize)> = grows.objects.iter().map(|o| green.sort(o)).collect();
    let mut mix = grows.seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1;
    let mut any = || { mix ^= mix << 13; mix ^= mix >> 7; mix ^= mix << 17; (mix >> 40) as f32 / 16_777_216.0 };
    for _ in 0..grows.count.min(20_000) {
        let pick = any() * total;
        let [a, b, c] = sides[sides.partition_point(|g| g.0 < pick).min(sides.len() - 1)].1;
        let (mut u, mut v) = (any(), any());
        if u + v > 1.0 { (u, v) = (1.0 - u, 1.0 - v) }
        let (at, turn, size, shade) = (a + (b - a) * u + (c - a) * v, any() * TAU, 0.75 + any() * 0.6, 0.85 + any() * 0.3);
        let Some(at) = (match ground { Some(g) => stands_on(g, at, (shade - 0.85) / 0.3), None => Some(at) }) else { continue };
        for (f, sort) in &small { green.add(f, Blade { sort: *sort, at, turn, size, shade }, ground.is_some()) }
    }
}
/// Where something that grows stands now that the ground was shaped, if neither a path nor water is there.
fn stands_on(g: &Ground, at: Vec3, chance: f32) -> Option<Vec3> {
    let at = at + Vec3::Z * g.up(f64::from(at.x), f64::from(at.y)) as f32;
    (g.path(at) <= 0.1 + chance * 0.6 && g.bare(at) < 0.3 && g.water(at).is_none()).then_some(at)
}
/// One that grows: what it looks like, where it stands, and how it is turned, how large and how bright it is.
struct Blade { sort: usize, at: Vec3, turn: f32, size: f32, shade: f32 }
/// What grows on ground that was shaped is drawn in pieces so wide, in metres: where nothing changes they stay as they are
/// while the rest is shaped, and those out of sight are not drawn.
const PIECE: f32 = 16.0;
type Piece = (Finish, [i32; 2]);
#[derive(Default)]
struct Green { sorts: Vec<([f32; 4], Tri)>, pieces: BTreeMap<Piece, (u64, Vec<Blade>)> }
impl Green {
    fn sort(&mut self, o: &Object) -> (Finish, usize) { self.sorts.push((colour(&o.material.colour).to_linear().to_f32_array(), shape(o))); (finish(o, true), self.sorts.len() - 1) }
    fn add(&mut self, f: &Finish, b: Blade, parted: bool) {
        let at = if parted { [b.at.x, b.at.y].map(|v| (v / PIECE).floor() as i32) } else { [0; 2] };
        let (made_of, all) = self.pieces.entry((f.clone(), at)).or_default();
        // A road moves the land a long way off by less than anybody sees: that is no reason to draw it anew.
        for v in [b.sort as u32, b.at.x.to_bits(), b.at.y.to_bits(), (b.at.z * 50.0).round().to_bits(), b.shade.to_bits()] { *made_of = (made_of.rotate_left(5) ^ u64::from(v)).wrapping_mul(0x517c_c1b7_2722_0a95) }
        all.push(b);
    }
}
fn grown(sorts: &[([f32; 4], Tri)], blades: &[Blade]) -> Coloured {
    let (mut all, mut one) = (Coloured::default(), Tri::default());
    for b in blades {
        let (c, t) = &sorts[b.sort];
        let turn = Quat::from_rotation_z(b.turn);
        one.at.clear(); one.out.clear();
        one.sides.clone_from(&t.sides);
        one.at.extend(t.at.iter().map(|p| turn * (*p * b.size) + b.at));
        // Lit as the ground under it is, or a field of blades is a field of specks; darker at its foot.
        one.out.extend(t.out.iter().map(|n| (turn * *n * 0.25 + Vec3::Z).normalize()));
        all.add(&one, |p| { let k = b.shade * (0.55 + 0.45 * ((p.z - b.at.z) / 0.1).clamp(0.0, 1.0)); [c[0] * k, c[1] * k, c[2] * k, 1.0] });
    }
    all
}

/// Blades in a square metre of grass that was sown, and in one piece of ground at most.
const SOWN: f32 = 110.0;
const MOST_SOWN: f32 = 24_000.0;
/// Trodden earth, and water.
const PATH: &str = "#c4ab82";
const WATER: &str = "#4aa2b6";
/// What was sown, trodden and filled with water.
fn lie_over(kind: &Kind, g: &Ground, top: &Tri, parts: &mut BTreeMap<Finish, Coloured>, green: &mut Green) {
    let over = |over: Over| Finish { metal: 0, rough: 0, emit: 0, gives: [0; 3], grass: false, over, picture: None, made_of: None };
    let (path, much) = g.paths(top);
    if !path.sides.is_empty() {
        let c = colour(PATH).to_linear();
        let part = parts.entry(over(Over::Path)).or_default();
        part.add(&path, |_| [c.red, c.green, c.blue, 1.0]);
        for (c, m) in part.colour.iter_mut().zip(much) { c[3] = m }
    }
    let water = g.waters(top);
    if !water.sides.is_empty() { let c = colour(WATER).to_linear(); parts.entry(over(Over::Water)).or_default().add(&water, |_| [c.red, c.green, c.blue, 0.78]) }
    // As it grows there already, or as grass does.
    static GRASS: std::sync::LazyLock<Vec<Grows>> = std::sync::LazyLock::new(|| serde_json::from_str(include_str!("../assets/grass.json")).unwrap_or_default());
    let had: Vec<&Grows> = kind.look.grows.iter().filter(|w| w.on == kind.look.objects[g.top].name && w.objects.len() == 1).collect();
    let sorts = if had.is_empty() { GRASS.iter().collect() } else { had };
    let small: Vec<(Finish, usize)> = sorts.iter().filter_map(|w| w.objects.first()).map(|o| green.sort(o)).collect();
    if small.is_empty() { return }
    let sides: Vec<([Vec3; 3], f32)> = top.sides.iter().map(|s| s.map(|i| top.at[i as usize])).filter_map(|[a, b, c]| {
        let n = (b - a).cross(c - a);
        let much = g.grass((a + b + c) / 3.0);
        (much > 0.02 && n.normalize_or_zero().z > 0.6).then(|| ([a, b, c], n.length() * 0.5 * much))
    }).collect();
    let all: f32 = sides.iter().map(|s| s.1).sum();
    let thick = SOWN.min(MOST_SOWN / all.max(1e-3));
    for ([a, b, c], area) in sides {
        // Each piece by its own place, so that what is sown elsewhere leaves it as it is.
        let mut mix = u64::from(a.x.to_bits()).wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ u64::from(a.y.to_bits()).wrapping_mul(0xc2b2_ae3d_27d4_eb4f) ^ u64::from(b.x.to_bits()).rotate_left(31) | 1;
        let mut any = || { mix ^= mix << 13; mix ^= mix >> 7; mix ^= mix << 17; (mix >> 40) as f32 / 16_777_216.0 };
        any(); any();
        for _ in 0..(area * thick + any()) as usize {
            let (mut u, mut v) = (any(), any());
            if u + v > 1.0 { (u, v) = (1.0 - u, 1.0 - v) }
            let (at, sort) = (a + (b - a) * u + (c - a) * v, (any() * small.len() as f32) as usize);
            let (turn, size, shade) = (any() * TAU, 0.75 + any() * 0.6, 0.85 + any() * 0.3);
            if g.path(at) > 0.1 + any() * 0.6 || g.bare(at) > 0.3 || g.water(at).is_some() { continue }
            let (f, sort) = &small[sort.min(small.len() - 1)];
            green.add(f, Blade { sort: *sort, at, turn, size, shade }, true);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use play_world::files::Pack;

    /// Every shape is closed the right way out: what it holds, added up from its triangles, is what it should hold.
    #[test]
    fn shapes_are_the_right_size_and_way_out() {
        let of = |json: &str| { let o: Object = serde_json::from_str(json).expect("an object"); let t = shape(&o); assert_eq!(t.at.len(), t.out.len()); t.sides.iter().map(|s| { let [a, b, c] = s.map(|i| t.at[i as usize]); a.dot(b.cross(c)) / 6.0 }).sum::<f32>() };
        for (json, holds, off) in [
            (r#"{"kind":"cube","scale":[1,2,0.5]}"#, 8.0, 0.001),
            (r#"{"kind":"cube","scale":[1,2,0.5],"modifiers":[{"type":"bevel","width":0.1,"segments":3}]}"#, 7.9, 0.1),
            (r#"{"kind":"sphere","smooth":true}"#, 4.19, 0.1),
            (r#"{"kind":"cylinder","scale":[1,1,2]}"#, 12.57, 0.2),
            (r#"{"kind":"cylinder","scale":[1,1,2],"modifiers":[{"type":"bevel","width":0.1}]}"#, 12.4, 0.3),
            (r#"{"kind":"cone","smooth":true}"#, 2.09, 0.05),
            (r#"{"kind":"torus"}"#, 1.23, 0.08),
        ] { let got = of(json); assert!((got - holds).abs() < off, "{json}: {got}") }
    }

    #[test]
    fn everything_on_the_island_is_the_right_way_out() {
        let pack = Pack::read(&crate::built_in()).expect("the island is a good game");
        for kind in &pack.kinds { for o in &kind.look.objects {
            let t = shape(o);
            let middle = t.at.iter().sum::<Vec3>() / t.at.len().max(1) as f32;
            let holds: f32 = t.sides.iter().map(|s| { let [a, b, c] = s.map(|i| t.at[i as usize] - middle); a.dot(b.cross(c)) }).sum();
            assert!(holds > 0.0, "{} {} {holds}", kind.name, o.name);
        } }
    }

    /// No blade stands on a path or in the water, and grass grows where it is sown, the same each time.
    #[test]
    fn grass_keeps_off_paths_and_grows_where_it_is_sown() {
        use play_world::ground::{Shaping, Stroke};
        let pack = Pack::read(&crate::built_in()).expect("the island is a good game");
        let kind = &pack.kinds[pack.kind("start-island").expect("an island")];
        let of = |strokes: &[(Shaping, [f64; 2])]| {
            let g = Ground::of(kind, &strokes.iter().map(|(does, at)| Stroke { does: *does, along: vec![*at], wide: 2.0, by: 0.4, ..Stroke::default() }).collect::<Vec<_>>());
            let top = g.shaped(&shape(&kind.look.objects[g.top]));
            let (mut parts, mut green) = (BTreeMap::new(), Green::default());
            for w in &kind.look.grows { let on = kind.look.objects.iter().find(|o| o.name == w.on).map(shape).expect("what it grows on"); grow(&on, Some(&g), w, &mut green) }
            lie_over(kind, &g, &top, &mut parts, &mut green);
            let all: Vec<[f32; 3]> = green.pieces.values().flat_map(|(_, b)| grown(&green.sorts, b).at).collect();
            let blades = |x: f32, y: f32| all.iter().filter(|p| Vec2::new(p[0] - x, p[2] + y).length() < 0.35).count();
            (blades(0.0, 0.0), [Over::Path, Over::Water].map(|o| parts.iter().filter(|(f, _)| f.over == o).map(|(_, p)| p.sides.len()).sum::<usize>()))
        };
        let (plain, over) = of(&[]);
        assert!(plain > 20 && over == [0, 0], "{plain} {over:?}");
        let (path, over) = of(&[(Shaping::Path, [0.0, 0.0])]);
        assert!(path < plain / 8 && over[0] > 20 && over[1] == 0, "{path} of {plain}, {over:?}");
        let (pond, over) = of(&[(Shaping::Water, [0.0, 0.0])]);
        assert!(pond < plain / 8 && over[1] > 20, "{pond} of {plain}, {over:?}");
        let (sown, over) = of(&[(Shaping::Path, [0.0, 0.0]), (Shaping::Grass, [0.0, 0.0])]);
        assert!(sown > plain && over[0] == 0, "{sown} of {plain}, {over:?}");
        assert_eq!(of(&[(Shaping::Grass, [0.0, 0.0])]), of(&[(Shaping::Grass, [0.0, 0.0])]));
    }

    /// A road bent at one end leaves what grows at the other as it is, and what changed is drawn anew.
    #[test]
    fn what_grows_where_nothing_changed_is_kept() {
        let pack = Pack::read(&play_world::starts::start("coast-road").expect("Coast Road")).expect("a good game");
        let kind = &pack.kinds[pack.kind("land").expect("land")];
        let (mut f, mut m, mut s) = (Finishes::default(), Assets::<Mesh>::default(), Assets::<StandardMaterial>::default());
        let mut of = |x: f64, had: Option<&Drawn>| {
            let road = play_world::ground::Stroke { does: play_world::ground::Shaping::Road, along: vec![[-50.0, 20.0], [0.0, 25.0], [30.0, 20.0], [x, 10.0]], wide: 8.0, ..play_world::ground::Stroke::default() };
            draw(kind, Some(&Ground::of(kind, &[road])), had, &mut f, &mut m, &mut s, |_| None)
        };
        let first = of(60.0, None);
        let then = of(66.0, Some(&first));
        let kept = then.green.iter().filter(|(p, _, mesh)| first.green.iter().any(|(q, _, had)| p == q && mesh == had)).count();
        assert!(kept * 2 > then.green.len() && kept < then.green.len(), "{kept} of {}", then.green.len());
        assert!(of(60.0, Some(&then)).green.iter().zip(&first.green).all(|(a, b)| a.0 == b.0 && a.1 == b.1));
    }

    /// Bricks are the size they say on a wall of any size, upright whichever way it faces, and never mirrored.
    #[test]
    fn a_picture_lies_on_each_side_at_its_own_size() {
        let o: Object = serde_json::from_value(serde_json::json!({ "kind": "cube", "scale": [3.0, 0.1, 1.0], "at": [5.0, 0.0, 1.0], "turn": [0.0, 0.0, 30.0], "material": { "picture": "pictures/bricks.png", "across": 2.0 } })).unwrap();
        let mut part = Coloured::default();
        part.papered(&shape(&o), &o, [1.0; 4]);
        for side in part.sides.chunks(3) {
            let [a, b, c] = [0, 1, 2].map(|i| side[i] as usize);
            let (at, on) = (|i: usize| Vec3::from(part.at[i]), |i: usize| Vec2::from(part.on[i]));
            let real = (at(b) - at(a)).cross(at(c) - at(a)).length() / 2.0;
            let (u, v) = (on(b) - on(a), on(c) - on(a));
            let shown = u.perp_dot(v) / 2.0;
            assert!((shown.abs() * 4.0 - real).abs() < 1e-3, "{real} m2 shows {shown}");
            // A picture's rows go down, so one seen the right way round turns the other way.
            assert!(shown < 0.0, "mirrored");
        }
        let high = part.on.iter().map(|p| p[1]).fold(f32::MIN, f32::max) - part.on.iter().map(|p| p[1]).fold(f32::MAX, f32::min);
        assert!((high - 1.0).abs() < 1e-3, "two metres of wall are one picture high: {high}");
    }

    #[test]
    fn a_smaller_picture_is_mixed_as_light_is() {
        let (small, w, h) = half(&[255, 255, 255, 255, 0, 0, 0, 255], 2, 1);
        assert_eq!((w, h, small[3]), (1, 1, 255));
        assert!((small[0] as i32 - 186).abs() < 3, "{}", small[0]);
    }
}
