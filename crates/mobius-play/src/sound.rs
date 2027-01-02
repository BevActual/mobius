//! What is heard: the game's song round and round, a sound when a rule says so, and the feet.
use crate::show::{Do, News};
use bevy::audio::{PlaybackMode, PlaybackSettings, Volume};
use bevy::prelude::*;
use play_world::rules::What;
use play_world::files::Ground;
use play_world::physics::{Solid, rapier::{QueryFilter, Ray}};
use play_world::{Moving, Physics, Place, Player, Playing, State, Thing, Vector};
use std::collections::HashMap;

/// Each time a sound that counts something plays, it is a note further up, in a scale of five.
const UP: [f32; 8] = [1.0, 1.125, 1.25, 1.5, 1.6667, 2.0, 2.25, 2.5];

/// How loud one step is, beside what is found and hit.
const STEP: f32 = 0.2;

#[derive(Resource)]
pub struct Sounds { all: HashMap<String, Handle<AudioSource>>, song: Option<Handle<AudioSource>>, counted: usize }
#[derive(Component)]
pub struct Song;
/// One asked for by its name, to hear what it is.
#[derive(Resource, Default)]
pub struct Hear(pub Option<String>);

pub fn plugin(app: &mut App) { app.init_resource::<Hear>().add_systems(crate::show::Renew, fetch).add_systems(Update, (song, hear, feet).in_set(Do::Show)); }

fn fetch(mut commands: Commands, playing: Res<Playing>, renewed: Res<crate::live::Renewed>, had: Option<Res<Sounds>>, played: Query<Entity, With<Song>>, assets: Res<AssetServer>) {
    let all: HashMap<String, Handle<AudioSource>> = playing.0.sounds.iter().map(|(name, path)| (name.clone(), assets.load(format!("game://{path}")))).collect();
    let another = renewed.other(&playing.0, |p| p.game.music.clone());
    // The same song goes on where it is.
    let song = if another { playing.0.game.music.as_ref().and_then(|m| all.get(m).cloned()) } else { had.as_ref().and_then(|h| h.song.clone()) };
    if another { for e in &played { commands.entity(e).despawn() } }
    commands.insert_resource(Sounds { all, song, counted: if renewed.another { 0 } else { had.map_or(0, |h| h.counted) } });
}

/// The song begins once something is pressed: a web page may make no sound before that.
fn song(mut commands: Commands, building: Res<crate::build::Building>, resting: Res<crate::live::Resting>, playing: Query<&AudioSink, With<Song>>, mut sounds: ResMut<Sounds>, keys: Res<ButtonInput<KeyCode>>, mouse: Res<ButtonInput<MouseButton>>, who: Query<&Player>) {
    let begun = keys.get_pressed().next().is_some() || mouse.get_pressed().next().is_some() || who.iter().any(|p| p.moving == Moving::Runs);
    let still = building.on || resting.0;
    for sink in &playing { if still != sink.is_paused() { if still { sink.pause() } else { sink.play() } } }
    if begun && !still && let Some(song) = sounds.song.take() { commands.spawn((Song, AudioPlayer(song), PlaybackSettings { mode: PlaybackMode::Loop, volume: Volume::Linear(crate::voices::SONG), ..default() })); }
}

fn once(commands: &mut Commands, sounds: &Sounds, name: &str, loud: f32, speed: f32) {
    if let Some(sound) = sounds.all.get(name) { commands.spawn((AudioPlayer(sound.clone()), PlaybackSettings { mode: PlaybackMode::Despawn, volume: Volume::Linear(loud), speed, ..default() })); }
}

/// The same, from where it is: softer further off, and from that side.
pub fn from_there(commands: &mut Commands, sounds: &Sounds, name: &str, loud: f32, speed: f32, at: Vec3) {
    if let Some(sound) = sounds.all.get(name) { commands.spawn((AudioPlayer(sound.clone()), Transform::from_translation(at), PlaybackSettings { mode: PlaybackMode::Despawn, volume: Volume::Linear(loud), speed, spatial: true, spatial_scale: Some(bevy::audio::SpatialScale::new(0.1)), ..default() })); }
}

fn hear(mut commands: Commands, mut sounds: ResMut<Sounds>, news: Res<News>, state: Res<State>, mut asked: ResMut<Hear>) {
    if asked.0.is_some() && let Some(name) = asked.0.take() { once(&mut commands, &sounds, &name, 0.8, 1.0) }
    let counts = news.0.iter().any(|w| matches!(w, What::Counted(_)));
    for what in &news.0 {
        match what {
            What::Sound(name) => once(&mut commands, &sounds, name, 0.8, if counts { UP[sounds.counted % UP.len()] } else { 1.0 }),
            What::GotIn => once(&mut commands, &sounds, "door-close", 0.5, 1.15),
            What::GotOut => once(&mut commands, &sounds, "door-open", 0.45, 1.15),
            What::Waits(_) => once(&mut commands, &sounds, "button", 0.7, 0.8),
            What::Went => once(&mut commands, &sounds, "button", 0.9, 1.6),
            What::Flag => once(&mut commands, &sounds, "checkpoint", 0.3, 1.25),
            What::Lap(_) => once(&mut commands, &sounds, "checkpoint", 0.6, 1.0),
            What::Finished(n) if !news.0.iter().any(|w| matches!(w, What::Sound(_))) => once(&mut commands, &sounds, if *n == 1 { "win" } else { "checkpoint" }, 0.7, 1.0),
            What::Jumped => once(&mut commands, &sounds, "jump", 0.35, 1.0),
            What::Landed(fast) if *fast > 2.0 => once(&mut commands, &sounds, "land", (*fast as f32 / 14.0).min(0.7), 1.0),
            // A rule that makes a sound of its own for it says enough.
            What::Hearts(_, true) if !news.0.iter().any(|w| matches!(w, What::Sound(_))) => once(&mut commands, &sounds, "hurt", 0.7, 1.0),
            _ => {}
        }
    }
    if counts { sounds.counted += 1 }
    if state.is_changed() && *state == State::Going { sounds.counted = 0 }
}

fn feet(mut commands: Commands, building: Res<crate::build::Building>, resting: Res<crate::live::Resting>, past: Option<Res<play_world::back::Past>>, sounds: Res<Sounds>, time: Res<Time>, playing: Res<Playing>, physics: Res<Physics>, things: Query<&Thing>, mut far: Local<f32>, mut left: Local<bool>, who: Query<(&Player, &Place, &Solid)>) {
    let Some((p, at, own)) = who.iter().next() else { return };
    if p.moving != Moving::Runs || building.on || resting.0 || past.is_some_and(|p| p.stands()) { *far = 0.5; return }
    *far += (p.speed.x as f32).hypot(p.speed.y as f32) * time.delta_secs();
    if *far <= 0.78 { return }
    (*far, *left) = (0.0, !*left);
    let under = physics.0.cast_ray(&Ray::new(at.at + Vector::Z * 0.3, -Vector::Z), 0.8, true, QueryFilter::default().exclude_sensors().exclude_rigid_body(own.0));
    let under = under.and_then(|(c, _)| Some(physics.0.colliders.get(c)?.user_data));
    let kind = under.and_then(|tag| play_world::flat::kind_of(tag).or_else(|| Some(things.get(Entity::try_from_bits(tag as u64)?).ok()?.kind)));
    let ground = kind.and_then(|k| playing.0.kinds[k].body.ground);
    let (name, loud, speed) = match ground { None => ("step", 0.16, 1.0), Some(Ground::Grass) => ("step-grass", STEP, 1.0), Some(Ground::Stone) => ("step-stone", STEP, 1.0), Some(Ground::Wood) => ("step-wood", STEP, 1.0), Some(Ground::Snow) => ("step-snow", STEP, 1.0) };
    // A game that brings a step of its own has it everywhere else.
    once(&mut commands, &sounds, if sounds.all.contains_key(name) { name } else { "land" }, loud, speed * if *left { 0.94 } else { 1.05 });
}
