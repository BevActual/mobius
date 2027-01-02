//! Photographed skies (world/src/skies.rs). The picture is read when a game first uses it and laid round the world with the
//! game's own sun in it; until then the sky is painted in its colours. And the sun, dragged by a handle while building.
use crate::build::{Building, line};
use crate::camera::Sees;
use crate::colour;
use crate::creature::on_screen;
use crate::live::say;
use crate::show::{Do, Origin};
use crate::sky::{BRIGHT, FACE, SkyPicture, Sunlight, cube};
use crate::surface::File;
use crate::{Models, gl};
use bevy::image::{CompressedImageFormats, ImageSampler, ImageType};
use bevy::asset::RenderAssetUsages;
use bevy::light::{GeneratedEnvironmentMapLight, Skybox};
use bevy::prelude::*;
use bevy::window::PrimaryWindow;
use play_world::files::{Sky, Sun};
use play_world::{Playing, Vector, skies};
use serde_json::json;
use std::sync::{Arc, LazyLock};

/// How wide each of the six sides of what is seen is: as fine as the picture, on a screen as wide as most.
const SEEN: u32 = 768;

/// The picture that was read last, as it lies in its file.
pub struct Photo { id: String, wide: usize, high: usize, dots: Vec<u8> }
impl Photo {
    /// Its light that way, y up, with the way its own sun stood as it was taken.
    fn light(&self, way: Vec3) -> Vec3 {
        static LIGHT: LazyLock<[f32; 1021]> = LazyLock::new(|| std::array::from_fn(|i| { let v = i as f32 / 1020.0; if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) } }));
        // To the right in it is round with the clock, as one sees it from the middle.
        let round = (way.z.atan2(way.x) / std::f32::consts::TAU).rem_euclid(1.0) * self.wide as f32 - 0.5;
        let down = way.y.clamp(-1.0, 1.0).acos() / std::f32::consts::PI * self.high as f32 - 0.5;
        let (x, y) = (round.floor(), down.floor());
        let (u, v) = (round - x, down - y);
        let (x0, x1) = (x.rem_euclid(self.wide as f32) as usize % self.wide, (x + 1.0).rem_euclid(self.wide as f32) as usize % self.wide);
        let (y0, y1) = (y.clamp(0.0, self.high as f32 - 1.0) as usize, (y + 1.0).clamp(0.0, self.high as f32 - 1.0) as usize);
        let at = |x: usize, y: usize| { let i = (y * self.wide + x) * 4; Vec3::new(f32::from(self.dots[i]), f32::from(self.dots[i + 1]), f32::from(self.dots[i + 2])) };
        let c = at(x0, y0).lerp(at(x1, y0), u).lerp(at(x0, y1).lerp(at(x1, y1), u), v);
        let c = c.to_array().map(|v| LIGHT[(v * 4.0) as usize]);
        let bright = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
        Vec3::from(c) / (1.0 - bright).max(1.0 / 64.0)
    }
    /// The colour of the air at the edge of the world, all the way round.
    fn haze(&self) -> Haze {
        let near: Vec<Vec3> = (0..Haze::MANY).map(|i| (1..=6).map(|high| { let (f, h) = ((i as f32 / Haze::MANY as f32 * std::f32::consts::TAU), (high as f32).to_radians()); self.light(Vec3::new(f.cos() * h.cos(), h.sin(), f.sin() * h.cos())).min(Vec3::splat(2.0)) }).sum::<Vec3>() / 6.0).collect();
        let wide = Haze::MANY / 8;
        let ring: Vec<Vec3> = (0..Haze::MANY).map(|i| { let all = (0..=2 * wide).map(|k| (near[(i + Haze::MANY + k - wide) % Haze::MANY], 1.0 - (k as f32 - wide as f32).abs() / (wide + 1) as f32)); let (c, w) = all.fold((Vec3::ZERO, 0.0), |(c, w), (v, much)| (c + v * much, w + much)); c / w }).collect();
        Haze { middle: ring.iter().sum::<Vec3>() / Haze::MANY as f32, ring }
    }
}
struct Haze { ring: Vec<Vec3>, middle: Vec3 }
impl Haze {
    const MANY: usize = 96;
    fn at(&self, to: Vec3) -> Vec3 {
        let round = (to.z.atan2(to.x) / std::f32::consts::TAU).rem_euclid(1.0) * Self::MANY as f32;
        let (i, part) = (round as usize % Self::MANY, round.fract());
        self.ring[i].lerp(self.ring[(i + 1) % Self::MANY], part).lerp(self.middle * 0.8, (-to.y * 1.6).clamp(0.0, 1.0))
    }
}
/// Where in the picture that way is when its sun is lifted from so high to so high: the sky is drawn out under it and pressed
/// together over it, and what is low, as its land is, stays.
fn lifted(to: Vec3, high: f32, was: f32, now: f32) -> Vec3 {
    let low = (was.min(now) * 0.5).min(10.0);
    if high <= low || (was - now).abs() < 0.05 { return to }
    let part = |high: f32| ((high.min(89.0) - low) / (90.0 - low)).max(1e-3);
    // One bend all the way, so that nothing is cut where the sun is.
    let h = (low + ((high - low) / (90.0 - low)).powf(part(was).ln() / part(now).ln()) * (90.0 - low)).to_radians();
    let flat = Vec2::new(to.x, to.z).normalize_or_zero() * h.cos();
    Vec3::new(flat.x, h.sin(), flat.y)
}
#[derive(Resource, Default)]
pub struct Skies { photo: Option<Arc<Photo>>, comes: Option<(String, Handle<File>)>, wrong: Option<String>, /** What was made of it last, which stands for every way the sun is round. */ made: Option<(String, Sun, Handle<Image>, Handle<Image>)> }
impl Skies {
    pub fn comes(&self) -> bool { self.comes.is_some() }
}

pub fn plugin(app: &mut App) {
    app.init_resource::<Skies>().init_resource::<Dragged>().add_systems(Update, bring.before(Do::Keys));
    app.add_systems(Update, drag.in_set(Do::Keys).before(crate::holds::Takes).run_if(|b: Res<Building>, d: Res<Dragged>| b.on && d.on));
    app.add_systems(Update, draw.in_set(Do::Show).run_if(|b: Res<Building>, d: Res<Dragged>| b.on && d.on));
}

/// How far the picture is turned for its sun to stand where the game's does.
fn turned(sky: &Sky) -> Quat { Quat::from_rotation_y(sky.real.as_deref().and_then(skies::named).map_or(0.0, |s| (sky.sun.from - s.sun.from) as f32).to_radians()) }

/// What is seen of the sky and what it lights with, from its picture if that is there and it has one.
pub fn from_photo(sky: &Sky, had: &mut Skies, images: &mut Assets<Image>) -> Option<SkyPicture> {
    let (real, photo) = (skies::named(sky.real.as_deref()?)?, had.photo.as_ref()?);
    if photo.id != real.id { return None }
    // In the picture the sun stays where it was round, and is as high as the game has it.
    let sun = Sun { from: real.sun.from, ..sky.sun.clone() };
    if let Some((_, _, seen, light)) = had.made.as_ref().filter(|(id, was, ..)| *id == real.id && *was == sun) { return Some(SkyPicture { seen: seen.clone(), light: light.clone(), turn: turned(sky), bright: BRIGHT }) }
    let way = crate::sky::sun_way(&Sky { sun: sun.clone(), ..sky.clone() });
    let hue = colour(&sky.sun.colour).to_linear().to_vec3() * (sky.sun.strength as f32).min(1.0);
    let haze = (real.group == "Sky").then(|| photo.haze());
    let light = |to: Vec3| {
        let high = to.y.clamp(-1.0, 1.0).asin().to_degrees();
        let c = if high > 0.0 { photo.light(lifted(to, high, real.sun.height as f32, sun.height as f32)) } else { photo.light(to) };
        // Under a sky that is nothing but sky is haze: in its picture that half only mirrors the other.
        haze.as_ref().filter(|_| high < 3.0).map_or(c, |ring| c.lerp(ring.at(to), ((3.0 - high) / 4.0).min(1.0)))
    };
    let seen = cube(SEEN, |to| { let near = to.dot(way).max(0.0); light(to) + hue * (near.powf(60.0) * 0.25 + near.powf(900.0) * 2.0 + near.powf(9000.0) * 40.0) });
    let light = cube(FACE, |to| light(to).min(Vec3::splat(12.0)));
    let (seen, light) = (images.add(seen), images.add(light));
    had.made = Some((real.id.clone(), sun, seen.clone(), light.clone()));
    Some(SkyPicture { seen, light, turn: turned(sky), bright: BRIGHT })
}

fn bring(mut all: ResMut<Skies>, playing: Res<Playing>, from: Res<Models>, server: Res<AssetServer>, files: Res<Assets<File>>, mut images: ResMut<Assets<Image>>, mut shown: ResMut<SkyPicture>, mut cameras: Query<(&mut Skybox, &mut GeneratedEnvironmentMapLight), With<Sees>>) {
    let sky = &playing.0.game.sky;
    let Some(id) = sky.real.as_deref().filter(|_| playing.0.game.flat.is_none()) else { all.comes = None; return };
    if all.photo.as_ref().is_some_and(|p| p.id == id) || all.wrong.as_deref() == Some(id) { all.comes = None; return }
    let path = format!("skies/{id}.jpg");
    // One in the page itself is at hand.
    let own = from.0.get_asset(std::path::Path::new(&path)).map(|f| f.value().to_vec());
    let bytes = match own {
        Some(bytes) => bytes,
        None => {
            if all.comes.as_ref().is_none_or(|(is, _)| is != id) { all.comes = Some((id.to_owned(), server.load(path))) }
            let Some((_, file)) = &all.comes else { return };
            if let bevy::asset::LoadState::Failed(why) = server.load_state(file) { warn!("The sky {id} is not there: {why}"); all.wrong = Some(id.to_owned()); return }
            let Some(file) = files.get(file) else { return };
            file.0.clone()
        }
    };
    all.comes = None;
    match read(id, &bytes) {
        Ok(photo) => all.photo = Some(Arc::new(photo)),
        Err(why) => { warn!("The sky {id} could not be read: {why}"); all.wrong = Some(id.to_owned()); return }
    }
    let Some(now) = from_photo(sky, &mut all, &mut images) else { return };
    for (mut seen, mut light) in &mut cameras { (*seen, *light) = now.round(sky) }
    *shown = now;
}
fn read(id: &str, bytes: &[u8]) -> Result<Photo, String> {
    let image = Image::from_buffer(bytes, ImageType::Extension("jpg"), CompressedImageFormats::NONE, true, ImageSampler::Default, RenderAssetUsages::RENDER_WORLD).map_err(|e| e.to_string())?;
    let (wide, high) = (image.width() as usize, image.height() as usize);
    let dots = image.data.filter(|d| d.len() == wide * high * 4).ok_or("it has other dots than were looked for")?;
    Ok(Photo { id: id.to_owned(), wide, high, dots })
}

/// The sun's handle: on while its card is open.
#[derive(Resource, Default)]
pub struct Dragged { pub on: bool, by: bool, over: bool, to: Option<(f64, f64)> }
impl Dragged {
    /// Another sky is there: where the sun was let go no longer counts.
    pub fn past(&mut self) { if !self.by { self.to = None } }
    pub fn to(&self) -> Option<(f64, f64)> { self.to } pub fn held(&self) -> bool { self.on && (self.by || self.over) } }
const TAKES: f32 = 18.0;
/// The lowest and the highest it can stand, in degrees.
const LOW: f64 = 2.0;
const HIGH: f64 = 89.0;

/// The middle of the ball the sun goes round on, and how far off it goes: both in the picture wherever one looks.
fn ball(camera: &(&Camera, &GlobalTransform), origin: Origin) -> (Vector, f64) {
    let (at, way) = (camera.1.translation(), camera.1.forward().as_vec3());
    let back = |v: Vec3| Vector::new(f64::from(v.x), -f64::from(v.z), f64::from(v.y));
    let far = if way.y < -0.05 { (at.y / -way.y).clamp(6.0, 60.0) } else { 14.0 };
    (back(at + way * far) + origin.0, f64::from(far) * 0.3)
}
fn way_to(from: f64, height: f64) -> Vector { let (f, h) = (from.to_radians(), height.to_radians()); Vector::new(f.cos() * h.cos(), f.sin() * h.cos(), h.sin()) }

fn drag(mut b: ResMut<Building>, mut d: ResMut<Dragged>, mouse: Res<ButtonInput<MouseButton>>, playing: Res<Playing>, origin: Res<Origin>, windows: Query<&Window, With<PrimaryWindow>>, cameras: Query<(&Camera, &GlobalTransform), With<Sees>>, mut suns: Query<&mut Transform, With<Sunlight>>, mut skies: Query<(&mut Skybox, &mut GeneratedEnvironmentMapLight), With<Sees>>) {
    let (Ok(window), Ok(camera)) = (windows.single(), cameras.single()) else { d.by = false; return };
    let (Some(cursor), Some((from, way))) = (window.cursor_position(), line(window, camera, *origin)) else { return };
    let sky = &playing.0.game.sky;
    let (middle, wide) = ball(&camera, *origin);
    let (round, high) = d.to.unwrap_or((sky.sun.from, sky.sun.height));
    if !d.by { d.over = on_screen(middle + way_to(round, high) * wide, *origin, camera).is_some_and(|p| p.distance(cursor) < TAKES) && !b.drags() }
    if mouse.just_pressed(MouseButton::Left) && d.over { d.by = true }
    if !d.by { return }
    b.let_go();
    // Where the pointer is on the ball, on the side of it the sun is on; off it, its nearest edge.
    let gap = from - middle;
    let (along, off) = (-gap.dot(way), gap.length_squared() - wide * wide);
    let inside = along * along - off;
    let now = way_to(round, high);
    let hit = if inside > 0.0 { let s = inside.sqrt(); [along - s, along + s].map(|t| (gap + way * t) / wide).into_iter().filter(|p| p.z > 0.0).max_by(|p, q| p.dot(now).total_cmp(&q.dot(now))) } else { None };
    let to = hit.unwrap_or_else(|| (gap + way * along).normalize_or_zero());
    let (round, high) = (if to.truncate().length() > 1e-3 { to.y.atan2(to.x).to_degrees().rem_euclid(360.0).round() } else { round }, to.z.clamp(-1.0, 1.0).asin().to_degrees().clamp(LOW, HIGH).round());
    d.to = Some((round, high));
    let moved = Sky { sun: Sun { from: round, height: high, ..sky.sun.clone() }, ..sky.clone() };
    for mut sun in &mut suns { *sun = Transform::default().looking_to(-crate::sky::sun_way(&moved), Vec3::Y) }
    if sky.real.is_some() { for (mut seen, mut light) in &mut skies { (seen.rotation, light.rotation) = (turned(&moved), turned(&moved)) } }
    if !mouse.pressed(MouseButton::Left) { say(&json!({ "sun": { "from": round, "height": high } })); d.by = false }
}

fn draw(mut d: ResMut<Dragged>, playing: Res<Playing>, origin: Res<Origin>, cameras: Query<(&Camera, &GlobalTransform), With<Sees>>, mut lines: Gizmos) {
    let Ok(camera) = cameras.single() else { return };
    let sun = &playing.0.game.sky.sun;
    // What was let go is shown until the game has it.
    if !d.by && d.to.is_some_and(|(from, height)| ((from - sun.from + 180.0).rem_euclid(360.0) - 180.0).abs() < 0.6 && (height - sun.height).abs() < 0.6) { d.to = None }
    let (round, high) = d.to.unwrap_or((sun.from, sun.height));
    let (middle, wide) = ball(&camera, *origin);
    let small = |v: Vector| { let v = v - origin.0; gl(Vec3::new(v.x as f32, v.y as f32, v.z as f32)) };
    let (white, gold) = (Color::linear_rgb(3.0, 3.0, 3.0), Color::linear_rgb(6.0, 2.6, 0.15));
    const N: usize = 48;
    // Over the sky and down on the other side, dotted, and the edge of the world.
    for i in 0..N { lines.line(small(middle + way_to(round, 180.0 * i as f64 / N as f64) * wide), small(middle + way_to(round, 180.0 * (i as f64 + 0.5) / N as f64) * wide), white.with_alpha(0.7)) }
    lines.linestrip((0..=N).map(|i| small(middle + way_to(360.0 * i as f64 / N as f64, 0.0) * wide)), white.with_alpha(0.25));
    let at = middle + way_to(round, high) * wide;
    lines.line(small(middle), small(at), gold);
    let (face, right) = (Quat::from_mat3a(&camera.1.affine().matrix3), { let r = camera.1.right(); Vector::new(f64::from(r.x), -f64::from(r.z), f64::from(r.y)) });
    let Some(point) = on_screen(at, *origin, camera).zip(on_screen(at + right, *origin, camera)).map(|(a, b)| a.distance(b).max(1.0)) else { return };
    let out = if d.by || d.over { 15.0 } else { 12.0 } / point;
    for i in 1..=8 { lines.circle(Isometry3d::new(small(at), face), out * i as f32 / 8.0, if i == 8 { white } else { gold }).resolution(28); }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_picture_is_light_again() {
        let real = skies::named("clear-day").expect("one of them");
        let bytes = std::fs::read(format!("{}/skies/clear-day.jpg", env!("CARGO_MANIFEST_DIR"))).expect("it is here");
        let photo = read("clear-day", &bytes).expect("a picture");
        let light = |from: f64, height: f64| { let v = way_to(from, height); photo.light(gl(Vec3::new(v.x as f32, v.y as f32, v.z as f32))) };
        // Brightest where its sun stood, which is where the list says, and blue on the other side.
        let (sun, away) = (light(real.sun.from, real.sun.height), light(real.sun.from + 180.0, 50.0));
        assert!(sun.x > 4.0 && away.z > away.x * 1.2 && away.z < 1.5, "{sun} {away}");
        // Its sun goes along when it is lifted, and what is at its foot stays.
        let (high, foot) = (lifted(Vec3::new(0.5, 0.75f32.sqrt(), 0.0), 60.0, 20.0, 60.0), Vec3::new(5f32.to_radians().cos(), 5f32.to_radians().sin(), 0.0));
        assert!((high.y.asin().to_degrees() - 20.0).abs() < 0.01 && lifted(foot, 5.0, 20.0, 60.0) == foot);
        // The same from both sides of where its ends meet.
        assert!(light(0.05, 20.0).distance(light(-0.05, 20.0)) < 0.05);
    }
}
