//! What is heard: the game's song round and round, a sound when a rule says so, and the feet.
use crate::show::{Do, News};
use bevy::audio::{PlaybackMode, PlaybackSettings, Volume};
use bevy::prelude::*;
use play_world::rules::What;
use play_world::{Moving, Player, Playing, State};
use std::collections::HashMap;

/// Each time a sound that counts something plays, it is a note further up, in a scale of five.
const UP: [f32; 8] = [1.0, 1.125, 1.25, 1.5, 1.6667, 2.0, 2.25, 2.5];

#[derive(Resource)]
struct Sounds { all: HashMap<String, Handle<AudioSource>>, song: Option<Handle<AudioSource>>, counted: usize }
#[derive(Component)]
struct Song;

pub fn plugin(app: &mut App) { app.add_systems(crate::show::Renew, fetch).add_systems(Update, (song, hear, feet).in_set(Do::Show)); }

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
    if begun && !still && let Some(song) = sounds.song.take() { commands.spawn((Song, AudioPlayer(song), PlaybackSettings { mode: PlaybackMode::Loop, volume: Volume::Linear(0.42), ..default() })); }
}

fn once(commands: &mut Commands, sounds: &Sounds, name: &str, loud: f32, speed: f32) {
    if let Some(sound) = sounds.all.get(name) { commands.spawn((AudioPlayer(sound.clone()), PlaybackSettings { mode: PlaybackMode::Despawn, volume: Volume::Linear(loud), speed, ..default() })); }
}

fn hear(mut commands: Commands, mut sounds: ResMut<Sounds>, news: Res<News>, state: Res<State>) {
    let counts = news.0.iter().any(|w| matches!(w, What::Counted(_)));
    for what in &news.0 {
        match what {
            What::Sound(name) => once(&mut commands, &sounds, name, 0.8, if counts { UP[sounds.counted % UP.len()] } else { 1.0 }),
            What::Jumped => once(&mut commands, &sounds, "jump", 0.35, 1.0),
            What::Landed(fast) if *fast > 2.0 => once(&mut commands, &sounds, "land", (*fast as f32 / 14.0).min(0.7), 1.0),
            _ => {}
        }
    }
    if counts { sounds.counted += 1 }
    if state.is_changed() && *state == State::Going { sounds.counted = 0 }
}

fn feet(mut commands: Commands, building: Res<crate::build::Building>, resting: Res<crate::live::Resting>, sounds: Res<Sounds>, time: Res<Time>, mut far: Local<f32>, mut left: Local<bool>, who: Query<&Player>) {
    let Some(p) = who.iter().next() else { return };
    if p.moving != Moving::Runs || building.on || resting.0 { *far = 0.5; return }
    *far += (p.speed.x as f32).hypot(p.speed.y as f32) * time.delta_secs();
    if *far > 0.78 { *far = 0.0; *left = !*left; once(&mut commands, &sounds, "step", 0.16, if *left { 0.94 } else { 1.05 }) }
}
