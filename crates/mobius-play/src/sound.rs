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

pub fn plugin(app: &mut App) { app.add_systems(Startup, fetch).add_systems(Update, (song, hear, feet).in_set(Do::Show)); }

fn fetch(mut commands: Commands, playing: Res<Playing>, assets: Res<AssetServer>) {
    let all: HashMap<String, Handle<AudioSource>> = playing.0.sounds.iter().map(|(name, path)| (name.clone(), assets.load(format!("game://{path}")))).collect();
    let song = playing.0.game.music.as_ref().and_then(|m| all.get(m).cloned());
    commands.insert_resource(Sounds { all, song, counted: 0 });
}

/// The song begins once something is pressed: a web page may make no sound before that.
fn song(mut commands: Commands, mut sounds: ResMut<Sounds>, keys: Res<ButtonInput<KeyCode>>, mouse: Res<ButtonInput<MouseButton>>, who: Query<&Player>) {
    let begun = keys.get_pressed().next().is_some() || mouse.get_pressed().next().is_some() || who.iter().any(|p| p.moving == Moving::Runs);
    if begun && let Some(song) = sounds.song.take() { commands.spawn((AudioPlayer(song), PlaybackSettings { mode: PlaybackMode::Loop, volume: Volume::Linear(0.42), ..default() })); }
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

fn feet(mut commands: Commands, sounds: Res<Sounds>, time: Res<Time>, mut far: Local<f32>, mut left: Local<bool>, who: Query<&Player>) {
    let Some(p) = who.iter().next() else { return };
    if p.moving != Moving::Runs { *far = 0.5; return }
    *far += (p.speed.x as f32).hypot(p.speed.y as f32) * time.delta_secs();
    if *far > 0.78 { *far = 0.0; *left = !*left; once(&mut commands, &sounds, "step", 0.16, if *left { 0.94 } else { 1.05 }) }
}
