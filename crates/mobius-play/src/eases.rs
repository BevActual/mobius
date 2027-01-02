//! A graphics card that is too slow for all of the light gives up its costliest parts one after another, until a game goes
//! smoothly: first the light that bounces, which costs most and above all while one moves, then the fine shade in corners and
//! under things, then the edges that are made fine from several pictures. Where that brings nothing, as on a screen that shows thirty pictures a second, all of it comes back.
use crate::Asked;
use crate::camera::Sees;
use crate::live::Resting;
use bevy::anti_alias::smaa::Smaa;
use bevy::anti_alias::taa::TemporalAntiAliasing;
use bevy::camera::Camera3d;
use bevy::light::{DirectionalLightShadowMap, ShadowFilteringMethod};
use bevy::pbr::{ContactShadows, ScreenSpaceAmbientOcclusion};
use bevy::prelude::*;
use bevy::render::camera::{MipBias, TemporalJitter};
use bevy::time::Real;

/// How long a picture may take, in seconds, before something is given up.
const SLOW: f64 = 1.0 / 34.0;
/// How many pictures go by while things come, the card gets ready and the light that bounces tries it with fewer rays (bounce.rs),
/// and how many are then counted.
const READY: u32 = 240;
/// Where pictures come slowly it does not wait for all of them, but for so many seconds.
const LONG: f64 = 6.0;
const COUNTED: u32 = 60;
const LAST: u8 = 3;
/// What is left of the time a picture took, at most, for it to have been worth it.
const WORTH: f64 = 0.85;

/// How much was given up: 0 is nothing. The camera, the sun and the light that bounces go by it.
#[derive(Resource, Default)]
pub struct Eases { pub step: u8, /** What is waited for before pictures are counted: how many more, and how long. */ waits: Option<(u32, f64)>, pictures: u32, took: f64, /** How long one took with nothing given up. */ first: f64, settled: bool }
impl Eases {
    /// One more picture, and how long it took. Whether something else is given up now.
    fn count(&mut self, took: f64) -> bool {
        // Nobody saw it for a while, or something large was read.
        if self.settled || took > 0.5 { return false }
        let (many, long) = self.waits.unwrap_or((READY, LONG));
        if many > 0 && long > 0.0 { self.waits = Some((many - 1, long - took)); return false }
        (self.pictures, self.took) = (self.pictures + 1, self.took + took);
        if self.pictures < COUNTED { return false }
        let one = self.took / f64::from(COUNTED);
        (self.pictures, self.took) = (0, 0.0);
        if self.step == 0 { self.first = one }
        if one <= SLOW { return false }
        self.waits = None;
        if self.step < LAST { self.step += 1; return true }
        self.settled = true;
        if one > self.first * WORTH { self.step = 0; return true }
        false
    }
}

pub fn plugin(app: &mut App) { app.init_resource::<Eases>().add_systems(First, (watch, give_up).chain()); }

fn watch(mut eases: ResMut<Eases>, asked: Res<Asked>, resting: Res<Resting>, time: Res<Time<Real>>) {
    if let Some(step) = asked.eased { if eases.step != step { eases.step = step } return }
    if asked.film.is_some() || asked.measure.is_some() || asked.plain || resting.0 { return }
    if eases.bypass_change_detection().count(time.delta_secs_f64()) { eases.set_changed(); info!("A picture took longer than it should: so much of the light is given up now: {} of {LAST}", eases.step) }
}
type Camera<'w, 's> = Query<'w, 's, (Entity, Has<TemporalAntiAliasing>, Has<ScreenSpaceAmbientOcclusion>, Has<Smaa>), (With<Sees>, With<Camera3d>)>;
/// The camera is made anew now and then, so it is looked at each time and not only when something is given up.
fn give_up(mut commands: Commands, eases: Res<Eases>, asked: Res<Asked>, playing: Res<play_world::Playing>, cameras: Camera, mut suns: Query<&mut DirectionalLight>, mut map: ResMut<DirectionalLightShadowMap>) {
    if asked.plain || playing.0.game.flat.is_some() { return }
    let (corners, several) = (eases.step < 2, eases.step < 3);
    for (e, is_several, has_corners, plainer) in &cameras {
        let mut camera = commands.entity(e);
        if corners != has_corners { if corners { camera.insert((ScreenSpaceAmbientOcclusion::default(), ContactShadows::default())); } else { camera.remove::<(ScreenSpaceAmbientOcclusion, ContactShadows)>(); } }
        if several && !is_several { camera.remove::<Smaa>().insert((TemporalAntiAliasing::default(), ShadowFilteringMethod::Temporal)); }
        if !several && (is_several || !plainer) { camera.remove::<(TemporalAntiAliasing, TemporalJitter, MipBias)>().insert((Smaa::default(), ShadowFilteringMethod::Gaussian)); }
    }
    for mut sun in &mut suns { if sun.contact_shadows_enabled != corners { sun.contact_shadows_enabled = corners } }
    let size = if several { 2048 } else { 1024 };
    if map.size != size { map.size = size }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Plays so many pictures, each taking what the step it is at takes, and says where it ends.
    fn plays(takes: [f64; 4], pictures: u32) -> Eases { let mut e = Eases::default(); for _ in 0..pictures { e.count(takes[usize::from(e.step)]); } e }

    #[test]
    fn a_slow_card_gives_up_as_much_as_it_must() {
        assert_eq!(plays([0.016; 4], 5000).step, 0, "fast enough");
        assert_eq!(plays([0.050, 0.040, 0.025, 0.010], 5000).step, 2, "no further than it must");
        assert_eq!(plays([0.300, 0.250, 0.200, 0.100], 5000).step, 3, "all of it, where that helps and is not enough");
    }
    #[test]
    fn where_it_brings_nothing_all_of_it_comes_back() {
        let e = plays([0.0333; 4], 5000);
        assert!(e.step == 0 && e.settled);
    }
    #[test]
    fn a_pause_is_not_a_slow_picture() {
        let mut e = Eases::default();
        for n in 0..5000 { e.count(if n % 50 == 0 { 2.0 } else { 0.01 }); }
        assert_eq!(e.step, 0);
    }
}
