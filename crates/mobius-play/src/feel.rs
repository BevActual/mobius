//! How it feels when something happens: small bright or soft dots that fly, a shake, a moment in which all stands still, and
//! a sound from where it was (`files::Feel`). What a kind does not say is as usual, so a game feels alive before anyone
//! thinks of it. All the dots are two shapes made anew each frame: those that shine and those that do not.
use crate::build::Building;
use crate::camera::{Eye, Sees};
use crate::creature::{Gait, on_screen};
use crate::{colour, gl};
use crate::show::{Do, News, Origin};
use crate::sound::{Sounds, from_there};
use bevy::asset::RenderAssetUsages;
use bevy::camera::visibility::NoFrustumCulling;
use bevy::light::{NotShadowCaster, NotShadowReceiver};
use bevy::mesh::{Indices, PrimitiveTopology};
use bevy::prelude::*;
use bevy::render::render_resource::{Extent3d, TextureDimension, TextureFormat};
use play_world::files::{BarOf, Effect, Feel, Kind, Moment, Shows};
use play_world::rules::What;
use play_world::{Mind, Place, Player, Playing, Thing, Vector};
use std::sync::Arc;

/// How many dots there are at once, at most, and how far from the one you play something still burns and smokes.
const MOST: usize = 3000;
const FAR: f64 = 45.0;

/// How long everything still stands still, in seconds.
#[derive(Resource, Default)]
pub struct Stops(f64);
impl Stops {
    /// What is left of the time that passed.
    pub fn less(&mut self, passed: f64) -> f64 { let took = self.0.min(passed); self.0 -= took; passed - took }
}

#[derive(Clone)]
struct Dot { at: Vector, speed: Vector, falls: f32, drag: f32, age: f32, lasts: f32, size: [f32; 2], from: Vec4, to: Vec4, shines: bool }
#[derive(Resource)]
struct Dots { all: Vec<Dot>, luck: u32, meshes: [Handle<Mesh>; 2], owed: f32, empty: bool }
impl Dots {
    /// From 0 to 1.
    fn luck(&mut self) -> f32 { self.luck ^= self.luck << 13; self.luck ^= self.luck >> 17; self.luck ^= self.luck << 5; (self.luck >> 8) as f32 / (1u32 << 24) as f32 }
    fn between(&mut self, low: f32, high: f32) -> f32 { low + (high - low) * self.luck() }
    /// Some way, all round, with so much of it up.
    fn way(&mut self, up: f32) -> Vector { let (a, z) = (self.luck() * std::f32::consts::TAU, self.between(-1.0, 1.0)); let r = (1.0 - z * z).sqrt(); Vector::new(f64::from(a.cos() * r), f64::from(a.sin() * r), f64::from(z * (1.0 - up) + up)) }
}

pub fn plugin(app: &mut App) {
    app.init_resource::<Stops>().add_systems(Startup, keep).add_systems(Update, (happen, burn, fly, heads).chain().in_set(Do::Show).after(crate::show::StandsDrawn));
}

fn keep(mut commands: Commands, mut meshes: ResMut<Assets<Mesh>>, mut images: ResMut<Assets<Image>>, mut materials: ResMut<Assets<StandardMaterial>>) {
    const N: u32 = 48;
    // Full in the middle and soft at its edge.
    let data = (0..N * N).flat_map(|i| { let at = |v: u32| (v as f32 + 0.5) / N as f32 * 2.0 - 1.0; let far = at(i % N).hypot(at(i / N)); let a = (1.0 - far).clamp(0.0, 0.45) / 0.45; [255, 255, 255, (a * a * (3.0 - 2.0 * a) * 255.0) as u8] }).collect();
    let round = images.add(Image::new(Extent3d { width: N, height: N, depth_or_array_layers: 1 }, TextureDimension::D2, data, TextureFormat::Rgba8UnormSrgb, RenderAssetUsages::RENDER_WORLD));
    let made = [true, false].map(|shines| {
        let mesh = meshes.add(drawn(&[], shines, Vec3::X, Vec3::Y, Origin::default()));
        let material = materials.add(StandardMaterial { base_color_texture: Some(round.clone()), unlit: true, alpha_mode: if shines { AlphaMode::Add } else { AlphaMode::Blend }, cull_mode: None, fog_enabled: false, depth_bias: 4.0, ..default() });
        commands.spawn((Mesh3d(mesh.clone()), MeshMaterial3d(material), NoFrustumCulling, NotShadowCaster, NotShadowReceiver));
        mesh
    });
    commands.insert_resource(Dots { all: Vec::new(), luck: 0x2545_f491, meshes: made, owed: 0.0, empty: true });
}

fn drawn(all: &[Dot], shines: bool, right: Vec3, up: Vec3, origin: Origin) -> Mesh {
    let (mut at, mut uv, mut colours, mut sides) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    for d in all.iter().filter(|d| d.shines == shines) {
        let t = (d.age / d.lasts).clamp(0.0, 1.0);
        let (size, c, n) = (d.size[0] + (d.size[1] - d.size[0]) * t, d.from.lerp(d.to, t), at.len() as u32);
        let p = d.at - origin.0;
        let p = gl(Vec3::new(p.x as f32, p.y as f32, p.z as f32));
        for (x, y) in [(-1.0f32, -1.0f32), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] { at.push((p + (right * x + up * y) * size).to_array()); uv.push([x * 0.5 + 0.5, 0.5 - y * 0.5]); colours.push(c.to_array()) }
        sides.extend([n, n + 1, n + 2, n, n + 2, n + 3]);
    }
    // A shape of nothing at all is none: one dot of no size.
    if at.is_empty() { at = vec![[0.0; 3]; 3]; uv = vec![[0.0; 2]; 3]; colours = vec![[0.0; 4]; 3]; sides = vec![0, 1, 2] }
    let normals = vec![[0.0, 1.0, 0.0]; at.len()];
    Mesh::new(PrimitiveTopology::TriangleList, RenderAssetUsages::RENDER_WORLD).with_inserted_attribute(Mesh::ATTRIBUTE_POSITION, at).with_inserted_attribute(Mesh::ATTRIBUTE_NORMAL, normals).with_inserted_attribute(Mesh::ATTRIBUTE_UV_0, uv).with_inserted_attribute(Mesh::ATTRIBUTE_COLOR, colours).with_inserted_indices(Indices::U32(sides))
}

/// The colour most of a kind has.
fn own(kind: &Kind) -> Color {
    let large = |o: &&play_world::files::Object| (o.scale[0] * o.scale[1] * o.scale[2]).abs();
    kind.look.objects.iter().max_by(|a, b| large(a).total_cmp(&large(b))).map_or(Color::WHITE, |o| colour(&o.material.colour))
}
fn top(kind: &Kind) -> f64 { 
    let high = |o: &play_world::files::Object| o.scale[2].abs() * o.mesh.as_ref().map_or(1.0, |m| m.positions.iter().skip(2).step_by(3).copied().fold(0.0, f64::max));
    // What is solid is simpler, and is as high.
    kind.body.solid.as_ref().unwrap_or(&kind.look.objects).iter().map(|o| o.at[2] + high(o)).fold(0.0, f64::max)
}

/// How many dots of an effect there are at once, when it happens once.
fn many(effect: Effect, much: f32) -> f32 { match effect { Effect::Nothing => 0.0, Effect::Sparks => 8.0 + 44.0 * much, Effect::Burst => 8.0 + 24.0 * much, Effect::Smoke => 4.0 + 16.0 * much, Effect::Dust => 5.0 + 14.0 * much, Effect::Splash => 8.0 + 34.0 * much, Effect::Fire => 12.0 + 36.0 * much } }
/// One dot of an effect.
fn dot(dots: &mut Dots, effect: Effect, at: Vector, c: Option<Color>, much: f32) -> Dot {
    let lin = |c: Color, a: f32| { let c = c.to_linear(); Vec4::new(c.red, c.green, c.blue, a) };
    let (hard, v) = (0.5 + much, |x: f32| f64::from(x));
    let plain = Dot { at, speed: Vector::ZERO, falls: 0.0, drag: 0.0, age: 0.0, lasts: 0.5, size: [0.1, 0.0], from: Vec4::ONE, to: Vec4::ONE, shines: false };
    match effect {
        Effect::Nothing => plain,
        Effect::Sparks => {
            let (c, way, fast) = (lin(c.unwrap_or(Color::srgb(1.0, 0.72, 0.3)), 1.0), dots.way(0.25), dots.between(1.5, 7.0) * hard);
            Dot { speed: way * v(fast), falls: 9.0, drag: 2.2, lasts: dots.between(0.22, 0.6), size: [dots.between(0.03, 0.085), 0.0], from: (c * 3.2 + Vec4::splat(0.6)).with_w(1.0), to: (c * 1.6).with_w(1.0), shines: true, ..plain }
        }
        Effect::Burst => {
            let (c, way, fast) = (c.unwrap_or(Color::WHITE), dots.way(0.35), dots.between(1.5, 4.8) * hard);
            let light = dots.between(0.75, 1.35);
            let mut from = lin(c, 1.0) * light; from.w = 1.0;
            Dot { speed: way * v(fast), falls: 12.0, drag: 0.6, lasts: dots.between(0.4, 0.85), size: [dots.between(0.07, 0.21), 0.02], from, to: from, ..plain }
        }
        Effect::Smoke => {
            let (c, way) = (c.unwrap_or(Color::srgb(0.72, 0.70, 0.78)), dots.way(0.3));
            Dot { at: at + way * 0.15, speed: way * v(dots.between(0.2, 0.9) * hard) + Vector::Z * 0.7, drag: 1.5, lasts: dots.between(0.7, 1.5), size: [dots.between(0.12, 0.22), dots.between(0.4, 0.8)], from: lin(c, 0.42), to: lin(c, 0.0), ..plain }
        }
        Effect::Dust => {
            let (c, way) = (c.unwrap_or(Color::srgb(0.80, 0.72, 0.60)), dots.way(0.0));
            Dot { at: at + Vector::Z * 0.08, speed: Vector::new(way.x, way.y, 0.12) * v(dots.between(0.8, 2.6) * hard), drag: 3.4, lasts: dots.between(0.3, 0.7), size: [dots.between(0.06, 0.13), dots.between(0.2, 0.4)], from: lin(c, 0.45), to: lin(c, 0.0), ..plain }
        }
        Effect::Splash => {
            let (c, way) = (c.unwrap_or(Color::srgb(0.66, 0.86, 1.0)), dots.way(0.0));
            Dot { speed: Vector::new(way.x * 1.6, way.y * 1.6, v(dots.between(2.0, 5.2))) * v(hard), falls: 12.0, lasts: dots.between(0.4, 0.8), size: [dots.between(0.03, 0.1), 0.02], from: lin(c, 0.9), to: lin(c, 0.5), ..plain }
        }
        Effect::Fire => {
            let (c, way) = (lin(c.unwrap_or(Color::srgb(1.0, 0.55, 0.16)), 1.0), dots.way(0.0));
            let wide = v(0.05 + 0.16 * much);
            let out = Vector::new(way.x, way.y, 0.0);
            Dot { at: at + out * wide, speed: out * -0.25 + Vector::Z * v(dots.between(0.7, 1.7) * (0.6 + much)), drag: 0.4, lasts: dots.between(0.3, 0.75), size: [dots.between(0.16, 0.28) * (0.6 + much), 0.03], from: (c * 1.2).with_w(0.5), to: Vec4::new(c.x * 1.1, c.y * 0.45, c.z * 0.1, 0.35), shines: true, ..plain }
        }
    }
}
fn show(dots: &mut Dots, effect: Effect, at: Vector, c: Option<Color>, much: f32) {
    for _ in 0..many(effect, much) as usize { if dots.all.len() >= MOST { break } let d = dot(dots, effect, at, c, much); dots.all.push(d) }
    // A flash in the middle of it.
    if matches!(effect, Effect::Sparks | Effect::Burst) && dots.all.len() < MOST {
        let c = c.unwrap_or(Color::srgb(1.0, 0.8, 0.5)).to_linear();
        let c = Vec4::new(c.red + 0.3, c.green + 0.3, c.blue + 0.3, 0.9);
        dots.all.push(Dot { at, speed: Vector::ZERO, falls: 0.0, drag: 0.0, age: 0.0, lasts: 0.11, size: [0.2 + much * 0.3, 0.5 + much * 0.9], from: c, to: c.with_w(0.0), shines: true });
    }
}

/// What is usual when a kind does not say.
fn usual(show: Effect, much: f64, shakes: f64, stops: f64, play: Option<&str>) -> Feel { Feel { show, much, shakes, stops, play: play.map(str::to_owned), colour: None } }

#[allow(clippy::too_many_arguments)]
fn happen(mut commands: Commands, news: Res<News>, playing: Res<Playing>, origin: Res<Origin>, sounds: Option<Res<Sounds>>, mut dots: ResMut<Dots>, mut stops: ResMut<Stops>, mut eye: Option<ResMut<Eye>>, things: Query<(Entity, &Thing, &Place, Option<&Mind>)>, mut gaits: Query<&mut Gait>, you: Query<(Entity, &Place, &Player)>, bars: Query<(Entity, &HeadBar)>) {
    let pack = &playing.0;
    let me = pack.kind(&pack.game.play).map(|k| &pack.kinds[k]);
    let Some((body, feet, p)) = you.iter().next().map(|(e, at, p)| (e, at.at, p)) else { return };
    let of = |k: Option<&Kind>, m: Moment, usual: Feel| k.and_then(|k| k.feels.get(&m)).cloned().unwrap_or(usual);
    let find = |id: &Arc<str>| things.iter().find(|(_, t, ..)| t.id == *id);
    for what in &news.0 {
        // What to show, where, in which colour when it says none, and how high its sound is.
        let (feel, at, c, pitch) = match what {
            What::Hit { with, at, .. } => match with.map(|w| &pack.kinds[w]) {
                Some(k) => (of(Some(k), Moment::Hits, usual(Effect::Sparks, 0.4, 0.12, 0.03, Some("hit"))), *at, Some(own(k)), 1.1),
                None => (of(me, Moment::Hits, usual(Effect::Sparks, 0.35, 0.16, 0.05, Some("hit"))), *at, None, 1.0),
            },
            What::Hurt(id, left) => {
                let Some((e, t, at, mind)) = find(id) else { continue };
                if let Ok(mut g) = gaits.get_mut(e) { g.struck = 1.0 }
                let kind = &pack.kinds[t.kind];
                let on_screen_already = pack.game.screen.iter().flatten().any(|p| matches!(&p.show, Shows::Bar(BarOf::Hearts(k)) if pack.kind(k) == Some(t.kind)));
                if *left > 0 && !on_screen_already && let Some(h) = &kind.hearts {
                    for (old, b) in &bars { if b.over == e { commands.entity(old).despawn() } }
                    commands.spawn((HeadBar { over: e, left: 2.6, tall: mind.map_or(top(kind), |m| m.tall) }, Node { position_type: PositionType::Absolute, width: px(50), height: px(8), padding: UiRect::all(px(1.5)), border_radius: BorderRadius::MAX, ..default() }, BackgroundColor(Color::srgba(0.08, 0.07, 0.13, 0.72)), Visibility::Hidden))
                        .with_child((Node { width: percent(f32::max(*left as f32 / h.has as f32 * 100.0, 8.0)), height: percent(100), border_radius: BorderRadius::MAX, ..default() }, BackgroundColor(Color::srgb(1.0, 0.36, 0.45))));
                }
                let mid = at.at + Vector::Z * (mind.map_or(1.0, |m| m.tall) * 0.5);
                (of(Some(kind), Moment::Hurt, usual(Effect::Nothing, 0.0, 0.0, 0.0, None)), mid, Some(own(kind)), 1.0)
            }
            What::Ended { kind, at, bursts, .. } => {
                let k = &pack.kinds[*kind];
                let as_usual = if *bursts { usual(Effect::Burst, 0.6, 0.22, 0.045, Some("break")) } else { usual(Effect::Smoke, 0.3, 0.0, 0.0, None) };
                (of(Some(k), Moment::Ends, as_usual), *at + Vector::Z * (top(k) * 0.5), Some(own(k)), 1.35)
            }
            What::Threw(_, at) => { if let Ok(mut g) = gaits.get_mut(body) { g.struck = 0.45 } (of(me, Moment::Throws, usual(Effect::Nothing, 0.0, 0.0, 0.0, Some("swing"))), *at, None, 1.5) }
            What::Swung(at, way) => {
                // Along the way the hand goes.
                for i in 0..26 { let (a, far) = (*way + (f64::from(i) / 25.0 - 0.5) * 2.2, 1.15 + 0.3 * f64::from(dots.luck())); let out = Vector::new(a.cos(), a.sin(), 0.0); dots.all.push(Dot { at: *at + out * far, speed: Vector::new(-out.y, out.x, 0.0) * 1.5, falls: 0.0, drag: 3.0, age: 0.0, lasts: 0.08 + i as f32 * 0.006, size: [0.11, 0.02], from: Vec4::new(1.1, 1.15, 1.3, 0.7), to: Vec4::new(0.5, 0.6, 0.9, 0.0), shines: true }) }
                (of(me, Moment::Swings, usual(Effect::Nothing, 0.0, 0.0, 0.0, Some("swing"))), *at, None, 1.0)
            }
            What::Dashed => (of(me, Moment::Dashes, usual(Effect::Dust, 0.6, 0.0, 0.0, Some("swing"))), feet, None, 0.75),
            What::Blocked => (usual(Effect::Sparks, 0.25, 0.1, 0.03, Some("hit")), feet + Vector::new(p.facing.cos() * 0.5, p.facing.sin() * 0.5, 0.9), Some(Color::srgb(0.75, 0.88, 1.0)), 1.7),
            What::Landed(fast) if *fast > 5.0 => (of(me, Moment::Lands, usual(Effect::Dust, (*fast / 30.0).min(0.6), 0.0, 0.0, None)), feet, None, 1.0),
            What::Made(id) => { let Some((_, t, at, _)) = find(id) else { continue }; let k = &pack.kinds[t.kind]; (of(Some(k), Moment::Comes, usual(Effect::Smoke, 0.15, 0.0, 0.0, None)), at.at + Vector::Z * (top(k) * 0.5), None, 1.0) }
            What::Hearts(_, true) => (usual(Effect::Nothing, 0.0, 0.35, 0.06, None), feet, None, 1.0),
            _ => continue,
        };
        let c = feel.colour.as_ref().map(|c| colour(c)).or(c);
        show(&mut dots, feel.show, at, c, feel.much as f32);
        stops.0 = stops.0.max(feel.stops);
        // `shakes` is squared on its way to the picture.
        if let Some(eye) = &mut eye && feel.shakes > 0.0 { eye.shakes = eye.shakes.max((feel.shakes as f32 * 0.4).sqrt().min(0.63)) }
        if let (Some(sounds), Some(name)) = (&sounds, &feel.play) {
            let to = at - origin.0;
            let pitch = pitch * dots.between(0.94, 1.06);
            from_there(&mut commands, sounds, name, if name == "swing" { 0.22 } else { 0.5 }, pitch, gl(Vec3::new(to.x as f32, to.y as f32, to.z as f32)));
        }
    }
}

/// What burns or smokes all the time does, near the one you play; and what flies leaves a little of itself behind.
fn burn(time: Res<Time>, playing: Res<Playing>, mut dots: ResMut<Dots>, things: Query<(&Thing, &Place, &play_world::Size, Has<play_world::minds::Flies>)>, you: Query<&Place, With<Player>>, still: (Res<Building>, Res<crate::live::Resting>)) {
    let Some(at) = you.iter().next().map(|p| p.at) else { return };
    if still.0.on || still.1.0 || !playing.0.kinds.iter().any(|k| k.feels.contains_key(&Moment::Always)) { return }
    dots.owed += time.delta_secs().min(0.1);
    while dots.owed > 1.0 / 30.0 {
        dots.owed -= 1.0 / 30.0;
        for (t, p, size, flies) in &things {
            let kind = &playing.0.kinds[t.kind];
            let Some(f) = kind.feels.get(&Moment::Always).filter(|_| p.at.distance(at) < FAR) else { continue };
            let n = many(f.show, f.much as f32) / 24.0;
            let from = p.at + if flies { Vector::ZERO } else { Vector::Z * (top(kind) * size.0 * 0.92) };
            for _ in 0..n as usize + usize::from(dots.luck() < n.fract()) { if dots.all.len() < MOST { let d = dot(&mut dots, f.show, from, f.colour.as_ref().map(|c| colour(c)), f.much as f32); dots.all.push(d) } }
        }
    }
}

fn fly(time: Res<Time>, mut dots: ResMut<Dots>, origin: Res<Origin>, mut meshes: ResMut<Assets<Mesh>>, cameras: Query<&Transform, With<Sees>>, building: Res<Building>, past: Option<Res<play_world::back::Past>>) {
    if building.on || past.is_some_and(|p| p.stands()) { dots.all.clear() }
    let dt = time.delta_secs().min(0.1);
    dots.all.retain_mut(|d| {
        d.age += dt;
        d.speed = d.speed * f64::from((-d.drag * dt).exp()) - Vector::Z * f64::from(d.falls * dt);
        d.at += d.speed * f64::from(dt);
        d.age < d.lasts
    });
    if dots.all.is_empty() && dots.empty { return }
    let Ok(camera) = cameras.single() else { return };
    dots.empty = dots.all.is_empty();
    for (n, shines) in [true, false].into_iter().enumerate() {
        let mesh = drawn(&dots.all, shines, *camera.right(), *camera.up(), *origin);
        let _ = meshes.insert(dots.meshes[n].id(), mesh);
    }
}

/// How many hearts somebody has left who was just hurt, over its head.
#[derive(Component)]
struct HeadBar { over: Entity, left: f32, tall: f64 }
fn heads(mut commands: Commands, time: Res<Time>, origin: Res<Origin>, building: Res<Building>, cameras: Query<(&Camera, &GlobalTransform), With<Sees>>, things: Query<&Place, With<Thing>>, mut bars: Query<(Entity, &mut HeadBar, &mut Node, &mut Visibility)>) {
    let Ok(camera) = cameras.single() else { return };
    for (e, mut b, mut node, mut seen) in &mut bars {
        b.left -= time.delta_secs();
        let Some(place) = things.get(b.over).ok().filter(|_| b.left > 0.0 && !building.on) else { commands.entity(e).despawn(); continue };
        let Some(at) = on_screen(place.at + Vector::Z * (b.tall + 0.3), *origin, camera) else { *seen = Visibility::Hidden; continue };
        (node.left, node.top) = (px(at.x - 25.0), px(at.y - 8.0));
        *seen = Visibility::Inherited;
    }
}
