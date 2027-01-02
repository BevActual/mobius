//! What goes on wheels, as it is seen and heard: its body, and its wheels that turn, steer and go up and down; the road
//! with its line, its kerbs, its flags and the line a race ends at; and the numbers of a race over the game.
use crate::build::Building;
use crate::look::{self, Coloured, Drawn, Finish, Finishes, Over, Pictures};
use crate::show::{Do, Kinds, News, Origin, Shown, StandsDrawn, placed};
use crate::words::{Below, Lies, Words, shaded};
use crate::{colour, gl};
use bevy::audio::{AddAudioSource, ChannelCount, Decodable, SampleRate, Source, Volume};
use bevy::prelude::*;
use play_world::drive::Car;
use play_world::files::Kind;
use play_world::race::{Race, Runner, flags};
use play_world::road::{Surface, Track};
use play_world::rules::What;
use play_world::tri::Tri;
use play_world::{Place, Player, Playing, Size, State, Thing};
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};

/// A kind as it is drawn in parts: what stays on it, and each of its wheels.
struct Parts { of: Kind, body: Drawn, wheels: Vec<Drawn> }
#[derive(Resource, Default)]
struct Cars(HashMap<usize, Parts>);
/// One wheel of a car, by its number.
#[derive(Component)]
struct Wheel(usize);

pub fn plugin(app: &mut App) {
    app.init_resource::<Cars>();
    app.add_systems(Update, ((dress, roll).chain().after(StandsDrawn).in_set(Do::Show), (lay_out, tell, count_down, by_the_door).chain().in_set(Do::Show)));
}
/// What is only there where sounds are.
pub fn sounds(app: &mut App) { app.add_audio_source::<Engine>().init_resource::<Hums>().add_systems(Update, hum.in_set(Do::Show)); }

type Bare = (With<Car>, Without<Shown>);
fn dress(mut commands: Commands, playing: Res<Playing>, origin: Res<Origin>, mut cars: ResMut<Cars>, mut kinds: ResMut<Kinds>, mut finishes: ResMut<Finishes>, mut meshes: ResMut<Assets<Mesh>>, mut materials: ResMut<Assets<StandardMaterial>>, mut pictures: (ResMut<Pictures>, ResMut<Assets<Image>>, Res<crate::Models>), all: Query<(Entity, &Car, &Place, Option<&Size>, Has<Thing>), Bare>) {
    for (e, car, place, size, thing) in &all {
        let Some(kind) = playing.0.kinds.get(car.kind) else { continue };
        let mut draw = |kind: &Kind| look::draw(kind, None, None, &mut finishes, &mut meshes, &mut materials, |path| pictures.0.get(path, &pictures.2.0, &mut pictures.1));
        // To be taken hold of while building, it is one thing.
        if thing { kinds.hold(car.kind, || draw(kind)) }
        if cars.0.get(&car.kind).is_none_or(|p| p.of != *kind) {
            let some = |on: &dyn Fn(usize) -> bool| { let mut k = kind.clone(); let mut n = 0; k.look.objects.retain(|_| { n += 1; on(n - 1) }); k };
            let wheel = |n: usize| car.build.wheels.iter().any(|w| w.objects.contains(&n));
            let body = draw(&some(&|n| !wheel(n)));
            let wheels = car.build.wheels.iter().map(|w| { let mut k = some(&|n| w.objects.contains(&n)); k.look.grows.clear(); draw(&k) }).collect();
            cars.0.insert(car.kind, Parts { of: kind.clone(), body, wheels });
        }
        let Some(parts) = cars.0.get(&car.kind) else { continue };
        let size = size.map_or(1.0, |s| s.0);
        commands.entity(e).insert((Shown, placed(place, *origin).with_scale(Vec3::splat(size as f32)), Visibility::Inherited)).with_children(|on| {
            for (mesh, material, _) in &parts.body.parts { on.spawn((Mesh3d(mesh.clone()), MeshMaterial3d(material.clone()))); }
            for b in &parts.body.bulbs { on.spawn((Mesh3d(b.mesh.clone()), MeshMaterial3d(b.on.clone()))); }
            for (n, (w, drawn)) in car.build.wheels.iter().zip(&parts.wheels).enumerate() {
                if drawn.parts.is_empty() { continue }
                let at = middle(w.at / size);
                on.spawn((Wheel(n), Transform::from_translation(at), Visibility::Inherited)).with_children(|turns| { for (mesh, material, _) in &drawn.parts { turns.spawn((Mesh3d(mesh.clone()), MeshMaterial3d(material.clone()), Transform::from_translation(-at))); } });
            }
        });
    }
}
fn middle(v: play_world::Vector) -> Vec3 { gl(Vec3::new(v.x as f32, v.y as f32, v.z as f32)) }

fn roll(cars: Query<(&Car, Option<&Size>)>, mut wheels: Query<(&Wheel, &ChildOf, &mut Transform)>) {
    for (w, on, mut at) in &mut wheels {
        let Ok((car, size)) = cars.get(on.parent()) else { continue };
        let Some(wheel) = car.build.wheels.get(w.0) else { continue };
        let size = size.map_or(1.0, |s| s.0);
        let front = wheel.at.x > car.build.middle.x;
        let turned = Quat::from_rotation_y(if front { car.steer as f32 } else { 0.0 }) * Quat::from_rotation_z(-(car.turned[w.0] % std::f64::consts::TAU) as f32);
        let want = Transform { translation: middle((wheel.at + play_world::Vector::Z * car.up[w.0].clamp(-wheel.r * 0.4, wheel.r * 0.35)) / size), rotation: turned, scale: Vec3::ONE };
        if *at != want { *at = want }
    }
}

// ---- The road -----------------------------------------------------------------------------------------------------------

const CREAM: &str = "#efe9dc";
const RED: &str = "#d8452f";
const DARK: &str = "#26262b";
fn matt(rough: u8) -> Finish { Finish { metal: 0, rough, emit: 0, gives: [0; 3], grass: false, over: Over::No, picture: None, made_of: None } }
fn hue(hex: &str) -> [f32; 4] { colour(hex).to_linear().to_f32_array() }
/// Not the same everywhere, as no road is, and the same each time.
fn uneven(p: Vec3) -> f32 { let n = (p.x * 12.9898 + p.y * 78.233).sin() * 43_758.547; 0.94 + 0.12 * (n - n.floor()) }

pub fn road(t: &Track, parts: &mut BTreeMap<Finish, Coloured>) {
    let half = t.wide / 2.0;
    let base = hue(match t.of { Surface::Asphalt => "#4b4a50", Surface::Dirt => "#a07c52", Surface::Gravel => "#98928a" });
    let much = match t.of { Surface::Asphalt => 0.5, Surface::Dirt => 1.0, Surface::Gravel => 1.9 };
    let on = parts.entry(matt(9)).or_default();
    // Where most wheels go it is worn: smoother and darker.
    let strips = 12usize;
    for k in 0..strips {
        let side = |k: usize| half - t.wide * k as f64 / strips as f64;
        let worn = |k: usize| { let off = (side(k).abs() / half - 0.42).abs(); 1.0 - 0.13 * (1.0 - (off / 0.25).min(1.0)) as f32 };
        let band = t.band(side(k), side(k + 1), 0.0, |_| true);
        let from = on.colour.len();
        on.add(&band, |p| { let n = 1.0 + (uneven(p) - 1.0) * much; [base[0] * n, base[1] * n, base[2] * n, 1.0] });
        for (i, c) in on.colour[from..].iter_mut().enumerate() { let w = worn(k + i % 2); for v in &mut c[..3] { *v *= w } }
    }
    let whole = t.whole();
    let edges = Tri { sides: whole.sides.iter().filter(|s| whole.out[s[0] as usize].z < 0.5).copied().collect(), ..whole };
    on.add(&edges, |_| [base[0] * 0.8, base[1] * 0.8, base[2] * 0.8, 1.0]);
    if t.of == Surface::Asphalt {
        on.add(&t.band(0.08, -0.08, 0.015, |i| i % 4 < 2), |_| hue(CREAM));
        // Kerbs where it bends sharply, a little before and after.
        let sharp: Vec<bool> = (0..t.at.len()).map(|i| (-3..=3).any(|d: isize| { let n = t.at.len() as isize; let j = i as isize + d; t.bend(if t.round { j.rem_euclid(n) } else { j.clamp(0, n - 1) } as usize).abs() > 0.034 })).collect();
        for (c, odd) in [(RED, 0), (CREAM, 1)] { for (a, b) in [(half + 0.05, half - 0.42), (0.42 - half, -half - 0.05)] { on.add(&t.band(a, b, 0.035, |i| sharp[i] && i % 2 == odd), |_| hue(c)) } }
    }
    let Some(race) = &t.race else { return };
    let places = flags(t, race.flags);
    let last = if t.round { 0 } else { places.len() - 1 };
    for (n, i) in places.iter().enumerate() { if n == last { finish_line(t, *i, on) } else if n > 0 { flag(t, *i, on) } }
}
/// A box that stands on the road, by where its middle is along it, to the left of it and over it, and half its size.
fn piece(t: &Track, i: usize, at: [f64; 3], half: [f64; 3], c: [f32; 4], on: &mut Coloured) {
    static CUBE: std::sync::LazyLock<Option<Tri>> = std::sync::LazyLock::new(|| serde_json::from_str(r#"{"kind":"cube"}"#).ok().map(|o| play_world::tri::shape(&o)));
    let Some(cube) = CUBE.as_ref() else { return };
    let (ahead, left, up) = (small(t.ahead[i]), small(t.left(i)), Vec3::Z);
    let turn = |p: Vec3| ahead * p.x + left * p.y + up * p.z;
    let (at, half) = (at.map(|v| v as f32), half.map(|v| v as f32));
    let middle = small(t.at[i]) + turn(Vec3::from(at));
    on.add(&Tri { at: cube.at.iter().map(|p| middle + turn(*p * Vec3::from(half))).collect(), out: cube.out.iter().map(|n| turn(*n)).collect(), sides: cube.sides.clone() }, |_| c);
}
fn small(v: play_world::Vector) -> Vec3 { Vec3::new(v.x as f32, v.y as f32, v.z as f32) }
fn flag(t: &Track, i: usize, on: &mut Coloured) {
    let off = t.wide / 2.0 + 0.55;
    for side in [1.0, -1.0] {
        piece(t, i, [0.0, off * side, 1.3], [0.06, 0.06, 1.5], hue(CREAM), on);
        // The flag itself, seen from both ways.
        let (ahead, at) = (small(t.ahead[i]), small(t.at[i] + t.left(i) * off * side));
        let corners = [Vec3::Z * 2.8, Vec3::Z * 2.1, Vec3::Z * 2.45 - ahead * 0.95].map(|p| at + p);
        let out = small(t.left(i));
        on.add(&Tri { at: corners.iter().chain(&corners).copied().collect(), out: [[out; 3], [-out; 3]].concat(), sides: vec![[0, 1, 2], [3, 5, 4]] }, |_| hue("#f2b632"));
    }
}
fn finish_line(t: &Track, i: usize, on: &mut Coloured) {
    let off = t.wide / 2.0 + 0.6;
    for side in [1.0, -1.0] { piece(t, i, [0.0, off * side, 2.2], [0.13, 0.13, 2.4], hue(CREAM), on) }
    piece(t, i, [0.0, 0.0, 4.25], [0.07, off + 0.13, 0.42], hue(RED), on);
    let many = (t.wide / 0.5) as usize;
    let apart = t.wide / many as f64;
    for n in 0..many { for row in 0..2usize {
        let c = hue(if (n + row).is_multiple_of(2) { CREAM } else { DARK });
        let side = -t.wide / 2.0 + apart * (n as f64 + 0.5);
        piece(t, i, [apart * (row as f64 - 0.5), side, 0.012], [apart / 2.0, apart / 2.0, 0.008], c, on);
        piece(t, i, [0.0, side, 4.15 + 0.2 * row as f64], [0.085, apart / 2.0, 0.1], c, on);
    } }
}

// ---- What is written over a race -----------------------------------------------------------------------------------------

/// What one of the numbers over the game says.
#[derive(Component, Clone, Copy, PartialEq, Eq)]
enum Says { Place, Th, Lap, Time, Best, Before, Speed }
/// All of them, and whether they were laid out with a race.
#[derive(Component)]
struct Board(bool);
/// Round who is before you, when somebody is.
#[derive(Component)]
struct Before;
#[derive(Component)]
struct AtTop(f32);
/// The number before it begins.
#[derive(Component)]
struct Beat(f32);

fn lay_out(mut commands: Commands, words: Option<Res<Words>>, race: Res<Race>, building: Res<Building>, below: Res<Below>, you: Query<(), (With<Player>, With<Car>)>, boards: Query<(Entity, &Board)>, mut tops: Query<(&AtTop, &mut Node)>) {
    let Some(words) = words else { return };
    let want = !you.is_empty() && !building.on;
    for (e, b) in &boards { if !want || b.0 != race.on { commands.entity(e).despawn() } }
    for (t, mut node) in &mut tops { let top = px(t.0 + below.0); if node.top != top { node.top = top } }
    if !want || boards.iter().any(|(_, b)| b.0 == race.on) { return }
    let font = &words.font;
    let corner = |left: bool| Node { position_type: PositionType::Absolute, flex_direction: FlexDirection::Column, align_items: if left { AlignItems::FlexStart } else { AlignItems::FlexEnd }, ..default() };
    // On dark glass, or they are lost over a light sky.
    let all = |node: Node| (Board(race.on), Lies, crate::words::glass(), Node { padding: UiRect::axes(px(16), px(9)), border_radius: BorderRadius::all(px(18)), ..node });
    commands.spawn(all(Node { right: px(20), bottom: px(18), ..corner(false) })).with_children(|on| {
        on.spawn((Says::Speed, shaded(font, "0", 52.0)));
        on.spawn(shaded(font, "km/h", 15.0));
    });
    if !race.on { return }
    let top = 16.0;
    commands.spawn((AtTop(top), all(Node { left: px(20), top: px(top + below.0), ..corner(true) }))).with_children(|on| {
        on.spawn(Node { align_items: AlignItems::Baseline, ..default() }).with_children(|on| { on.spawn((Says::Place, shaded(font, "", 40.0))); on.spawn((Says::Th, shaded(font, "", 20.0))); });
        on.spawn((Says::Lap, shaded(font, "", 15.0)));
    });
    commands.spawn((AtTop(top), all(Node { right: px(20), top: px(top + below.0), ..corner(false) }))).with_children(|on| { on.spawn((Says::Time, shaded(font, "", 26.0))); on.spawn((Says::Best, shaded(font, "", 15.0))); });
    commands.spawn((AtTop(top + 54.0), Board(race.on), Lies, Node { left: px(0), right: px(0), top: px(top + 54.0 + below.0), align_items: AlignItems::Center, ..corner(true) }))
        .with_child((Before, crate::words::glass(), Node { padding: UiRect::axes(px(16), px(8)), border_radius: BorderRadius::MAX, display: Display::None, ..default() }, children![(Says::Before, shaded(font, "", 15.0))]));
}
pub fn th(n: u32) -> &'static str { match (n % 10, n % 100) { (_, 11..=13) => "th", (1, _) => "st", (2, _) => "nd", (3, _) => "rd", _ => "th" } }
/// 1:02.3
pub fn clock(seconds: f64) -> String { let tenths = (seconds.max(0.0) * 10.0).floor() as u64; format!("{}:{:02}.{}", tenths / 600, tenths / 10 % 60, tenths % 10) }

fn tell(race: Res<Race>, time: Res<Time>, mut looked: Local<(f32, String)>, you: Query<&Car, With<Player>>, mut all: Query<(&Says, &mut Text)>, mut round: Query<&mut Node, With<Before>>) {
    let Some(car) = you.iter().next() else { return };
    let me: Option<&Runner> = race.you();
    // Who is before you changes too often to read at each step.
    looked.0 -= time.delta_secs();
    if looked.0 <= 0.0 {
        // Seconds at a good pace: from the grid, or in a sharp bend, they would be far too many.
        let speed = car.speed.abs().max(car.build.drive.speed * 0.6);
        looked.0 = 0.5;
        looked.1 = race.before().filter(|(o, gap)| race.time > 4.0 && o.done.is_none() && *gap < 200.0 && me.is_some_and(|m| m.done.is_none())).map_or(String::new(), |(o, gap)| format!("{} is {:.1} s ahead", o.name, gap / speed));
    }
    for mut node in &mut round { let want = if looked.1.is_empty() { Display::None } else { Display::Flex }; if node.display != want { node.display = want } }
    let place = me.map_or(0, |m| race.came.unwrap_or_else(|| race.place(m)));
    for (says, mut text) in &mut all {
        let now = match says {
            Says::Speed => format!("{:.0}", (car.speed.abs() * 3.6).floor()),
            // Alone there is no place to be at.
            Says::Place => if race.all.len() > 1 { place.to_string() } else { me.map_or(String::new(), |m| format!("{}", m.lap.clamp(1, race.laps))) },
            Says::Th => if race.all.len() > 1 { th(place).into() } else { format!(" of {}", race.laps) },
            Says::Lap => if race.all.len() > 1 { me.map_or(String::new(), |m| format!("Lap {} of {}", m.lap.clamp(1, race.laps), race.laps)) } else { if race.laps == 1 { "Lap" } else { "Laps" }.into() },
            Says::Time => clock(me.and_then(|m| m.done).unwrap_or(race.time)),
            Says::Best => me.and_then(|m| m.best).map_or(String::new(), |b| format!("Best lap {}", clock(b))),
            Says::Before => looked.1.clone(),
        };
        if text.0 != now { text.0 = now }
    }
}

/// Three, two, one, and off; and where you came in.
fn count_down(mut commands: Commands, words: Option<Res<Words>>, time: Res<Time>, news: Res<News>, building: Res<Building>, state: Res<State>, race: Res<Race>, mut beats: Query<(Entity, &mut Beat, &Children)>, mut looks: Query<(&mut TextColor, &mut TextShadow, &mut UiTransform)>) {
    let Some(words) = words else { return };
    let fresh = news.0.iter().rev().find_map(|w| match w { What::Waits(n) => Some((n.to_string(), 120.0)), What::Went => Some(("Go".to_owned(), 120.0)), What::Lap(n) if *n == race.laps => Some(("Last lap".to_owned(), 54.0)), What::Finished(n) if race.all.len() > 1 => Some((format!("You came {n}{}", th(*n)), 64.0)), What::Finished(_) => Some((race.you().and_then(|y| y.done).map_or("Done".to_owned(), clock), 64.0)), _ => None });
    let stays = *state == State::Won;
    if fresh.is_some() || building.on || (state.is_changed() && !stays) { for (e, ..) in &beats { commands.entity(e).despawn() } }
    if let Some((says, size)) = fresh.filter(|_| !building.on) {
        commands.spawn((Beat(0.0), Lies, Node { position_type: PositionType::Absolute, left: px(0), right: px(0), top: percent(26), flex_direction: FlexDirection::Column, align_items: AlignItems::Center, row_gap: px(14), ..default() })).with_children(|on| {
            on.spawn((shaded(&words.font, says, size), UiTransform::default()));
            if stays { on.spawn((shaded(&words.font, "Press Enter to race again", 15.0), UiTransform::default())); }
        });
        return;
    }
    for (e, mut b, below) in &mut beats {
        b.0 += time.delta_secs();
        let seen = if stays { 1.0 } else { (1.5 - b.0 * 1.5).clamp(0.0, 1.0) };
        if seen <= 0.0 { commands.entity(e).despawn(); continue }
        for c in below { if let Ok((mut t, mut shade, mut at)) = looks.get_mut(*c) { t.0 = Color::WHITE.with_alpha(seen); shade.color = Color::BLACK.with_alpha(0.35 * seen); at.scale = Vec2::splat(1.0 + 0.25 * (-b.0 * 12.0).exp()) } }
    }
}

/// What to press beside one that can be got into.
/// What one is told by a door: how to get in or out, or that it goes too fast for that.
#[derive(Component, Clone, Copy, PartialEq)]
struct Door(&'static str);
fn by_the_door(mut commands: Commands, words: Option<Res<Words>>, playing: Res<Playing>, building: Res<Building>, doors: Res<play_world::doors::Doors>, (mut since, mut fast): (Local<f32>, Local<f32>), time: Res<Time>, keys: Res<play_world::Keys>, you: Query<&Place, (With<Player>, Without<Car>)>, driven: Query<&Car, With<Player>>, cars: Query<(&Car, &Place, &Thing)>, said: Query<(Entity, &Door)>) {
    let Some(words) = words else { return };
    // Once in, how to get out is said for a moment.
    *since = if doors.inside.is_some() { *since + time.delta_secs() } else { 0.0 };
    let near = you.iter().next().is_some_and(|me| cars.iter().any(|(c, at, t)| play_world::doors::opens(&playing.0, t.kind) && play_world::doors::reach(me.at, c, at).is_some()));
    let inside = doors.inside.is_some();
    *fast = if inside && keys.enter && driven.iter().any(|c| c.speed.abs() > play_world::doors::SLOW) { 1.6 } else { (*fast - time.delta_secs()).max(0.0) };
    let want = if building.on { None } else if *fast > 0.0 && inside { Some("Slow down to get out") } else if inside && *since < 4.0 { Some("F to get out") } else if near { Some("F to get in") } else { None };
    if said.iter().next().map(|(_, d)| d.0) == want { return }
    for (e, _) in &said { commands.entity(e).despawn() }
    let Some(want) = want else { return };
    commands.spawn((Door(want), Lies, Node { position_type: PositionType::Absolute, left: px(0), right: px(0), bottom: px(92), justify_content: JustifyContent::Center, ..default() })).with_children(|on| {
        on.spawn((Node { padding: UiRect::axes(px(18), px(11)), border_radius: BorderRadius::MAX, ..default() }, crate::words::glass())).with_child(shaded(&words.font, want, 15.0));
    });
}

// ---- What is heard of it -------------------------------------------------------------------------------------------------

/// An engine and its tires, made as they are heard: how fast it turns, how hard it pulls, and how much the tires slide.
#[derive(Asset, TypePath, Clone, Default)]
struct Engine(Arc<[AtomicU32; 3]>);
impl Engine {
    fn set(&self, turns: f32, pulls: f32, slides: f32) { for (to, v) in self.0.iter().zip([turns, pulls, slides]) { to.store(v.to_bits(), Ordering::Relaxed) } }
}
const RATE: u32 = 24_000;
struct Made { of: Engine, now: [f32; 3], along: f32, count: u32, noise: u32, low: f32, band: [f32; 2] }
impl Decodable for Engine {
    type Decoder = Made;
    fn decoder(&self) -> Made { Made { of: self.clone(), now: [0.0; 3], along: 0.0, count: 0, noise: 0x2545_f491, low: 0.0, band: [0.0; 2] } }
}
impl Iterator for Made {
    type Item = f32;
    fn next(&mut self) -> Option<f32> {
        // It follows what the car does a little behind, so that nothing clicks.
        for (now, want) in self.now.iter_mut().zip(self.of.0.iter()) { *now += (f32::from_bits(want.load(Ordering::Relaxed)) - *now) * 0.0012 }
        let [turns, pulls, slides] = self.now;
        self.along += turns / RATE as f32;
        if self.along >= 1.0 { self.along -= 1.0; self.count = self.count.wrapping_add(1) }
        self.noise ^= self.noise << 13; self.noise ^= self.noise >> 17; self.noise ^= self.noise << 5;
        let noise = self.noise as f32 / u32::MAX as f32 * 2.0 - 1.0;
        // Each of four strokes a little other than the last, or it would be an organ.
        let odd = [1.0, 0.82, 0.94, 0.76][(self.count % 4) as usize];
        let t = self.along * std::f32::consts::TAU;
        let bright = 0.25 + pulls * 0.55;
        let tone = (t.sin() + 0.55 * (t * 2.0).sin() + bright * (0.5 * (t * 3.0).sin() + 0.35 * (t * 5.0).sin() + 0.2 * (t * 7.0).sin())) * odd;
        let puff = noise * (1.0 - self.along).powi(3) * (0.10 + 0.22 * pulls);
        self.low += ((tone * 0.5 + puff) - self.low) * (0.12 + 0.25 * pulls);
        // Tires: noise through a narrow gap, high up.
        let gap = 0.34;
        self.band[0] += gap * (noise - self.band[0] * 0.28 - self.band[1]);
        self.band[1] += gap * self.band[0];
        Some((self.low * (0.5 + 0.5 * pulls)).tanh() * 0.5 + self.band[0] * 0.10 * slides)
    }
}
impl Source for Made {
    fn current_span_len(&self) -> Option<usize> { None }
    fn channels(&self) -> ChannelCount { ChannelCount::MIN }
    fn sample_rate(&self) -> SampleRate { SampleRate::new(RATE).unwrap_or(SampleRate::MIN) }
    fn total_duration(&self) -> Option<std::time::Duration> { None }
}

/// Yours, and the nearest other one.
#[derive(Resource, Default)]
struct Hums([Option<(Entity, Engine)>; 2]);
const LOUD: [f32; 2] = [0.34, 0.26];
/// How fast an engine turns at a speed: it changes up as it goes faster, and is never quite still.
fn turns(speed: f32, top: f32) -> f32 {
    let at = (speed / top.max(1.0)).clamp(0.0, 1.15) * 5.0;
    let gear = at.floor().min(4.0);
    let part = at - gear;
    34.0 + gear * 5.0 + part * if gear < 1.0 { 62.0 } else { 46.0 } + if gear >= 1.0 { 18.0 } else { 0.0 }
}
fn hum(mut commands: Commands, mut hums: ResMut<Hums>, mut engines: ResMut<Assets<Engine>>, still: (Res<Building>, Res<crate::live::Resting>, Option<Res<play_world::back::Past>>), keys: Res<ButtonInput<KeyCode>>, mut begun: Local<bool>, mut sinks: Query<&mut AudioSink>, cars: Query<(&Car, &Place, Has<Player>)>) {
    *begun |= keys.get_pressed().next().is_some();
    let quiet = !*begun || still.0.on || still.1.0 || still.2.is_some_and(|p| p.stands());
    let you = cars.iter().find(|c| c.2).filter(|_| !quiet);
    let other = you.and_then(|(_, at, _)| cars.iter().filter(|c| !c.2).map(|c| (c.0, c.1.at.distance(at.at))).min_by(|a, b| a.1.total_cmp(&b.1))).filter(|(_, far)| *far < 45.0);
    let heard = [you.map(|(c, ..)| (c, 1.0f32)), other.map(|(c, far)| (c, (1.0 - far as f32 / 45.0).powi(2)))];
    for (n, want) in heard.into_iter().enumerate() {
        let hum = &mut hums.0[n];
        if hum.is_none() && want.is_some() {
            let engine = Engine::default();
            let e = commands.spawn((AudioPlayer(engines.add(engine.clone())), PlaybackSettings { volume: Volume::Linear(0.0), ..PlaybackSettings::LOOP })).id();
            *hum = Some((e, engine));
        }
        let Some((e, engine)) = hum else { continue };
        let Ok(mut sink) = sinks.get_mut(*e) else { continue };
        if want.is_none() != sink.is_paused() { if want.is_none() { sink.pause() } else { sink.play() } }
        let Some((car, near)) = want else { continue };
        let top = car.build.drive.speed as f32;
        // The wheels in the air, or spinning, let it turn faster.
        let free = if car.stands == 0 { 24.0 } else { 0.0 };
        engine.set((turns(car.speed.abs() as f32, top) + free) * if n == 0 { 1.0 } else { 1.12 }, car.pulls.abs() as f32, if car.stands > 0 && car.speed.abs() > 3.0 { ((car.slides as f32 - 0.95) * 1.6).clamp(0.0, 1.0) } else { 0.0 });
        sink.set_volume(Volume::Linear(LOUD[n] * near));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn places_and_times_are_said_as_people_do() {
        assert_eq!([1, 2, 3, 4, 11, 12, 21].map(th), ["st", "nd", "rd", "th", "th", "th", "st"]);
        assert_eq!([0.0, 9.96, 62.34, 600.0].map(clock), ["0:00.0", "0:09.9", "1:02.3", "10:00.0"]);
    }
    #[test]
    fn an_engine_is_heard_and_never_too_loud() {
        let e = Engine::default();
        for (turns_, pulls, slides) in [(40.0, 0.0, 0.0), (turns(20.0, 25.0), 1.0, 0.0), (110.0, 1.0, 1.0)] {
            e.set(turns_, pulls, slides);
            let all: Vec<f32> = e.decoder().skip(6_000).take(12_000).collect();
            let loud = (all.iter().map(|v| v * v).sum::<f32>() / all.len() as f32).sqrt();
            assert!(all.iter().all(|v| v.is_finite() && v.abs() < 0.98) && (0.02..0.5).contains(&loud), "{turns_}: {loud}");
        }
    }
    #[test]
    fn a_race_has_its_line_and_its_flags() {
        use play_world::ground::{Shaping, Stroke};
        let road_of = |race: Option<play_world::road::Race>| { let s = Stroke { does: Shaping::Road, along: vec![[0.0, 0.0], [40.0, 0.0], [40.0, 30.0], [0.0, 30.0]], wide: 7.0, round: true, race, ..Stroke::default() }; let t = Track::of(&s, |_| Some(0.0)); let mut parts = BTreeMap::new(); road(&t, &mut parts); parts.values().map(|p| p.sides.len()).sum::<usize>() };
        let bare = road_of(None);
        let (one, four) = (road_of(Some(play_world::road::Race { flags: 1, ..Default::default() })), road_of(Some(play_world::road::Race::default())));
        assert!(bare > 1000 && one > bare && four > one, "{bare} {one} {four}");
    }
}
