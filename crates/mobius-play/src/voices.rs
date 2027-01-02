//! Lines said aloud: where a game has the sound of what somebody says (play_world::voices), it comes from where they stand
//! as the words come over their head, the song goes softer meanwhile, and how loud each moment of it is moves their mouth
//! (face.rs). Without a sound the words are only read, as before.
use crate::build::Building;
use crate::gl;
use crate::live::Resting;
use crate::show::{Do, News};
use crate::sound::Song;
use bevy::audio::{PlaybackMode, PlaybackSettings, Source, SpatialScale, Volume};
use bevy::prelude::*;
use play_world::rules::What;
use play_world::{Mind, Place, Player, Playing, Thing};
use std::collections::HashMap;
use std::sync::Arc;

/// How many times a second the loudness is known.
const OFTEN: f32 = 50.0;
/// How loud a song is, and how loud while somebody speaks.
pub const SONG: f32 = 0.42;
const UNDER: f32 = 0.16;

/// How loud somebody's voice is at each moment of a line, from 0 to 1, and how much of it has been said by then.
pub struct Line { loud: Vec<f32>, so_far: Vec<f32> }
impl Line {
    fn of(samples: impl Iterator<Item = f32>, a_second: f32) -> Line {
        let each = (a_second / OFTEN).max(1.0) as usize;
        let samples: Vec<f32> = samples.collect();
        let mut loud: Vec<f32> = samples.chunks(each).map(|c| (c.iter().map(|s| s * s).sum::<f32>() / c.len() as f32).sqrt()).collect();
        let most = loud.iter().copied().fold(0.0, f32::max).max(1e-4);
        for l in &mut loud { *l = (*l / most * 1.5 - 0.06).clamp(0.0, 1.0) }
        let all = loud.iter().sum::<f32>().max(1e-4);
        let mut sum = 0.0;
        let so_far = loud.iter().map(|l| { sum += l / all; sum }).collect();
        Line { loud, so_far }
    }
    pub fn seconds(&self) -> f32 { self.loud.len() as f32 / OFTEN }
    /// How loud it is, and how much of the line is said; nothing once it is over.
    pub fn at(&self, seconds: f32) -> Option<(f32, f32)> {
        let i = (seconds.max(0.0) * OFTEN) as usize;
        Some((*self.loud.get(i)?, *self.so_far.get(i)?))
    }
}

/// Who is saying something aloud, by their names in the game, and since when.
#[derive(Resource, Default)]
pub struct Voices { now: HashMap<Arc<str>, (Arc<Line>, f32)>, waits: Vec<Waits>, known: HashMap<String, Arc<Line>> }
struct Waits { who: Arc<str>, file: String, sound: Handle<AudioSource>, left: f32 }
impl Voices {
    pub fn of(&self, who: &str) -> Option<(&Line, f32)> { self.now.get(who).map(|(l, t)| (&**l, *t)) }
}
#[derive(Component)]
struct Says(Arc<str>);

/// What plays the sounds is not there when a film is made; the mouths go by them all the same.
pub fn plugin(app: &mut App) { app.init_resource::<Voices>().add_systems(Update, (speak, hush).chain().in_set(Do::Show)); }

#[expect(clippy::too_many_arguments, reason = "who speaks, with what, and where they are")]
fn speak(mut commands: Commands, time: Res<Time>, still: (Res<Building>, Res<Resting>), news: Res<News>, playing: Res<Playing>, files: Res<AssetServer>, mut sounds: Option<ResMut<Assets<AudioSource>>>, mut voices: ResMut<Voices>, who: Query<(Entity, &Thing, &Place, Option<&Mind>)>, you: Query<(Entity, &Place), With<Player>>, saying: Query<(Entity, &Says)>) {
    let voices = &mut *voices;
    if still.0.on {
        // Nobody goes on talking while one builds.
        voices.now.clear();
        voices.waits.clear();
        for (e, _) in &saying { commands.entity(e).despawn() }
        return;
    }
    if still.1.0 { return }
    voices.now.retain(|_, (line, t)| { *t += time.delta_secs(); *t < line.seconds() });
    for what in &news.0 {
        let What::Spoke(id, words) = what else { continue };
        // Their last words end as they say something else, aloud or not.
        for (e, s) in &saying { if s.0 == *id { commands.entity(e).despawn() } }
        voices.now.remove(id);
        voices.waits.retain(|w| w.who != *id);
        let kind = if **id == *play_world::code::YOU { playing.0.kind(&playing.0.game.play) } else { who.iter().find(|(_, t, ..)| t.id == *id).map(|(_, t, ..)| t.kind) };
        let Some(file) = kind.and_then(|k| playing.0.kinds[k].voice.as_ref()).map(|v| v.file(words)).filter(|f| playing.0.voices.contains(f)) else { continue };
        voices.waits.push(Waits { who: id.clone(), sound: files.load(format!("game://{file}")), file, left: 1.0 });
    }
    let Some(sounds) = &mut sounds else { voices.waits.clear(); return };
    for mut w in std::mem::take(&mut voices.waits) {
        let Some(sound) = sounds.get(&w.sound) else {
            // One that does not come within a second would be late.
            w.left -= time.delta_secs();
            if w.left > 0.0 { voices.waits.push(w) }
            continue;
        };
        let line = voices.known.entry(w.file.clone()).or_insert_with(|| {
            let d = bevy::audio::Decodable::decoder(sound);
            let a_second = d.sample_rate().get() as f32 * f32::from(d.channels().get());
            Arc::new(Line::of(d, a_second))
        }).clone();
        let mut says = commands.spawn((Says(w.who.clone()), AudioPlayer(w.sound), PlaybackSettings { mode: PlaybackMode::Despawn, volume: Volume::Linear(1.0), ..default() }));
        // From where they stand: softer further off, and from that side. Your own voice is with you.
        if let Some((_, _, place, mind)) = who.iter().find(|(_, t, ..)| t.id == w.who) {
            let at = place.at + play_world::Vector::Z * mind.map_or(1.5, |m| m.tall * 0.9);
            says.insert((Transform::from_translation(gl(Vec3::new(at.x as f32, at.y as f32, at.z as f32))), PlaybackSettings { mode: PlaybackMode::Despawn, volume: Volume::Linear(1.0), spatial: true, spatial_scale: Some(SpatialScale::new(0.1)), ..default() }));
        } else if you.is_empty() { says.despawn(); continue }
        info!("{} says {} aloud for {:.2} s", w.who.trim_start_matches('\u{1}'), w.file, line.seconds());
        voices.now.insert(w.who, (line, 0.0));
    }
}

/// The song goes softer while somebody speaks, and comes back after.
fn hush(time: Res<Time>, voices: Res<Voices>, resting: Res<Resting>, mut songs: Query<&mut AudioSink, With<Song>>, says: Query<(Option<&AudioSink>, Option<&SpatialAudioSink>), (With<Says>, Without<Song>)>, mut was: Local<bool>, mut loud: Local<Option<f32>>) {
    let now = loud.get_or_insert(SONG);
    let to = if voices.now.is_empty() { SONG } else { UNDER };
    if (*now - to).abs() > 0.002 {
        *now += (to - *now) * (1.0 - (-time.delta_secs() * if to < *now { 9.0 } else { 2.5 }).exp());
        for mut s in &mut songs { s.set_volume(Volume::Linear(*now)) }
    }
    if *was != resting.0 {
        *was = resting.0;
        for (a, b) in &says {
            if let Some(s) = a { if *was { s.pause() } else { s.play() } }
            if let Some(s) = b { if *was { s.pause() } else { s.play() } }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_line_is_as_loud_as_it_sounds_and_is_over_when_it_ends() {
        // Half a second of nothing, half a second of a tone, and as much again that is softer.
        let sound = (0..24_000).map(|i| (i as f32 * 0.3).sin() * if i < 8000 { 0.0 } else if i < 16_000 { 0.6 } else { 0.2 });
        let line = Line::of(sound, 16_000.0);
        assert!((line.seconds() - 1.5).abs() < 0.03);
        let at = |t| line.at(t).expect("it still goes on");
        assert_eq!(at(0.25), (0.0, 0.0));
        assert!(at(0.75).0 > 0.9 && at(1.25).0 > 0.2 && at(1.25).0 < 0.6);
        assert!(at(0.75).1 < at(1.25).1 && at(1.45).1 > 0.95);
        assert!(line.at(1.6).is_none());
    }
}
