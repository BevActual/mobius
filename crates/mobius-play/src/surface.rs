//! Surfaces: what a thing is made of, in three pictures (world/src/surfaces.rs). A game's own are at hand when it opens; those
//! that come with the engine lie beside it and are read when something is first made of one. Until then it has their colour.
use crate::look::{Finishes, Pictures};
use crate::{Models, show::Do};
use bevy::asset::io::Reader;
use bevy::asset::{AssetLoader, LoadContext, RenderAssetUsages};
use bevy::image::{CompressedImageFormats, ImageAddressMode, ImageFilterMode, ImageSampler, ImageSamplerDescriptor, ImageType};
use bevy::prelude::*;
use bevy::render::render_resource::{Extent3d, TextureDimension, TextureFormat};
use play_world::surfaces;
use std::collections::HashMap;
use std::sync::{Arc, LazyLock};

/// One of its pictures; the bumps, how deep they look, in tenths.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Of { Colour, Bumps(u8), Shine }
impl Of {
    fn file(self) -> &'static str { surfaces::PICTURES[match self { Of::Colour => 0, Of::Bumps(_) => 1, Of::Shine => 2 }] }
    fn how(self) -> TextureFormat { if self == Of::Colour { TextureFormat::Rgba8UnormSrgb } else { TextureFormat::Rgba8Unorm } }
    /// What stands for it until it is there.
    fn plain(self, id: &str) -> [u8; 4] {
        match self {
            Of::Colour => surfaces::named(id).map_or(Color::srgb_u8(160, 158, 154), |s| crate::colour(&s.colour)).to_srgba().to_u8_array(),
            Of::Bumps(_) => [128, 128, 255, 255],
            Of::Shine => [255, 200, 0, 255],
        }
    }
}

#[derive(Default)]
pub struct Surfaces { had: HashMap<(Arc<str>, Of), Handle<Image>>, wanted: Vec<(Arc<str>, Of)>, files: HashMap<(Arc<str>, &'static str), Handle<File>> }
impl Surfaces {
    pub fn get(&mut self, id: &Arc<str>, of: Of, images: &mut Assets<Image>) -> Handle<Image> {
        self.had.entry((id.clone(), of)).or_insert_with(|| {
            self.wanted.push((id.clone(), of));
            images.add(laid(vec![(of.plain(id).to_vec(), 1, 1)], of))
        }).clone()
    }
    /// The game's own pictures of one are others now.
    pub fn again(&mut self, id: &str) { self.wanted.extend(self.had.keys().filter(|(had, _)| **had == *id).cloned()) }
    pub fn comes(&self) -> bool { !self.wanted.is_empty() }
}

/// A file as it is: what it becomes depends on which of the three it is.
#[derive(Asset, TypePath)]
pub struct File(pub Vec<u8>);
#[derive(Default, TypePath)]
struct Files;
impl AssetLoader for Files {
    type Asset = File;
    type Settings = ();
    type Error = std::io::Error;
    async fn load(&self, reader: &mut dyn Reader, _: &(), _: &mut LoadContext<'_>) -> Result<File, std::io::Error> {
        let mut bytes = Vec::new();
        reader.read_to_end(&mut bytes).await?;
        Ok(File(bytes))
    }
}

pub fn plugin(app: &mut App) { app.init_asset::<File>().init_asset_loader::<Files>().add_systems(Update, bring.before(Do::Keys)); }

/// One at a time, so that a game goes on while they come.
fn bring(mut pictures: ResMut<Pictures>, from: Res<Models>, server: Res<AssetServer>, files: Res<Assets<File>>, mut images: ResMut<Assets<Image>>, mut materials: ResMut<Assets<StandardMaterial>>, finishes: Res<Finishes>) {
    if !pictures.surfaces.comes() { return }
    let all = &mut pictures.surfaces;
    let (mut done, mut made) = (None, None);
    for (n, (id, of)) in all.wanted.iter().enumerate() {
        let own = ["jpg", "png"].iter().find_map(|end| from.0.get_asset(std::path::Path::new(&format!("surfaces/{id}/{}.{end}", of.file()))).map(|f| (f.value().to_vec(), *end)));
        let bytes = match own {
            Some(own) => own,
            None if surfaces::named(id).is_none() => { done = Some(n); break }
            None => {
                let file = all.files.entry((id.clone(), of.file())).or_insert_with(|| server.load(format!("surfaces/{id}/{}.jpg", of.file())));
                if let bevy::asset::LoadState::Failed(why) = server.load_state(&*file) { warn!("The surface {id} is not there: {why}"); done = Some(n); break }
                let Some(file) = files.get(&*file) else { continue };
                (file.0.clone(), "jpg")
            }
        };
        (done, made) = (Some(n), read(&bytes.0, bytes.1, *of).inspect_err(|e| warn!("The surface {id} could not be read: {e}")).ok());
        break;
    }
    let Some(n) = done else { return };
    let (id, of) = all.wanted.remove(n);
    if let Some(made) = made && let Some(had) = all.had.get(&(id.clone(), of)) {
        let _ = images.insert(had, made);
        finishes.look_again(&mut materials, |f| f.made_of.as_ref().is_some_and(|m| m.id == id));
    }
}

const MOST: usize = 2048;
fn read(bytes: &[u8], end: &str, of: Of) -> Result<Image, String> {
    let read = Image::from_buffer(bytes, ImageType::Extension(end), CompressedImageFormats::NONE, of == Of::Colour, ImageSampler::Default, RenderAssetUsages::RENDER_WORLD).map_err(|e| e.to_string())?;
    let read = if read.texture_descriptor.format == of.how() { read } else { read.convert(of.how()).ok_or("it is not a picture with colours")? };
    let (wide, high) = (read.width() as usize, read.height() as usize);
    let mut dots = read.data.ok_or("it is empty")?;
    if let Of::Bumps(deep) = of && deep != 10 { deepen(&mut dots, f32::from(deep) / 10.0) }
    // With smaller ones of itself for further away, or it would shimmer there.
    let mut all = vec![(dots, wide, high)];
    while let Some((last, w, h)) = all.last() && (*w > 1 || *h > 1) { let next = half(last, *w, *h, of); all.push(next) }
    all.retain(|(_, w, h)| *w.max(h) <= MOST);
    Ok(laid(all, of))
}
/// Bumps that lean further from straight up, or less far.
fn deepen(dots: &mut [u8], by: f32) {
    for d in dots.as_chunks_mut::<4>().0 {
        let [x, y, z] = [0, 1, 2].map(|i| f32::from(d[i]) / 127.5 - 1.0);
        let n = Vec3::new(x * by, y * by, z.max(0.05)).normalize();
        for i in 0..3 { d[i] = ((n[i] + 1.0) * 127.5).round() as u8 }
    }
}
/// Each four dots as one; colours mixed as light is.
fn half(from: &[u8], wide: usize, high: usize, of: Of) -> (Vec<u8>, usize, usize) {
    static LIGHT: LazyLock<[u16; 256]> = LazyLock::new(|| std::array::from_fn(|i| ((i as f32 / 255.0).powf(2.2) * 4095.0).round() as u16));
    static BACK: LazyLock<Vec<u8>> = LazyLock::new(|| (0..4096).map(|i| ((i as f32 / 4095.0).powf(1.0 / 2.2) * 255.0).round() as u8).collect());
    let (light, back) = (&*LIGHT, &*BACK);
    let (w, h) = ((wide / 2).max(1), (high / 2).max(1));
    let mut out = Vec::with_capacity(w * h * 4);
    for y in 0..h { for x in 0..w {
        let at = |a: usize, b: usize| ((y * 2 + b).min(high - 1) * wide + (x * 2 + a).min(wide - 1)) * 4;
        let four = [at(0, 0), at(1, 0), at(0, 1), at(1, 1)];
        for c in 0..4 {
            out.push(if of == Of::Colour && c < 3 { back[usize::from(four.iter().map(|i| light[usize::from(from[i + c])]).sum::<u16>() / 4)] } else { (four.iter().map(|i| u16::from(from[i + c])).sum::<u16>() / 4) as u8 });
        }
    } }
    (out, w, h)
}
fn laid(all: Vec<(Vec<u8>, usize, usize)>, of: Of) -> Image {
    let (wide, high) = all.first().map_or((1, 1), |l| (l.1 as u32, l.2 as u32));
    let levels = all.len() as u32;
    let mut made = Image::new_uninit(Extent3d { width: wide, height: high, depth_or_array_layers: 1 }, TextureDimension::D2, of.how(), RenderAssetUsages::RENDER_WORLD);
    made.texture_descriptor.mip_level_count = levels;
    made.data = Some(all.into_iter().flat_map(|l| l.0).collect());
    made.sampler = ImageSampler::Descriptor(ImageSamplerDescriptor {
        address_mode_u: ImageAddressMode::Repeat, address_mode_v: ImageAddressMode::Repeat,
        mag_filter: ImageFilterMode::Linear, min_filter: ImageFilterMode::Linear, mipmap_filter: ImageFilterMode::Linear,
        // Floors seen along themselves stay sharp.
        anisotropy_clamp: 8, ..default()
    });
    made
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn each_picture_is_read_as_what_it_is() {
        for (file, of) in [("colour", Of::Colour), ("bumps", Of::Bumps(15)), ("shine", Of::Shine)] {
            let bytes = std::fs::read(format!("{}/surfaces/old-brick/{file}.jpg", env!("CARGO_MANIFEST_DIR"))).expect("it is here");
            let image = read(&bytes, "jpg", of).expect("a picture");
            assert_eq!((image.width(), image.texture_descriptor.mip_level_count, image.texture_descriptor.format), (1024, 11, of.how()));
            let last = &image.data.as_ref().expect("dots")[image.data.as_ref().map_or(0, Vec::len) - 4..];
            // All of it as one dot: a wall faces outward, and is brick.
            if of == Of::Colour { assert!(last[0] > last[2] + 20, "{last:?}") } else if of != Of::Shine { assert!(last[2] > 160 && last[0].abs_diff(128) < 20, "{last:?}") }
        }
    }
    #[test]
    fn deeper_bumps_lean_further() {
        let mut dots = [170, 128, 245, 255];
        deepen(&mut dots, 2.0);
        assert!(dots[0] > 190 && dots[2] < 245 && dots[1].abs_diff(128) < 2, "{dots:?}");
    }
}
