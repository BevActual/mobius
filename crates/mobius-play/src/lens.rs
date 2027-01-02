//! The lens of the camera a game is seen with, and the film in it: focus, brightness, glow, and the look over it all.
use crate::camera::{Sees, eye_used};
use crate::show::{Do, Origin};
use crate::{Asked, gl};
use bevy::core_pipeline::fullscreen_material::{FullscreenMaterial, FullscreenMaterialBindGroup, FullscreenMaterialPlugin};
use bevy::core_pipeline::{Core3dSystems, tonemapping::tonemapping};
use bevy::asset::embedded_asset;
use bevy::ecs::{schedule::{IntoScheduleConfigs, ScheduleConfigs}, system::BoxedSystem};
use bevy::post_process::auto_exposure::{AutoExposure, AutoExposureCompensationCurve};
use bevy::post_process::bloom::Bloom;
use bevy::post_process::dof::{DepthOfField, DepthOfFieldMode};
use bevy::post_process::motion_blur::MotionBlur;
use bevy::prelude::*;
use bevy::render::{Render, RenderApp, RenderSystems};
use bevy::render::extract_component::{ComponentUniforms, ExtractComponent};
use bevy::render::render_resource::{BufferId, ShaderType};
use bevy::render::view::ColorGrading;
use bevy::shader::ShaderRef;
use play_world::lens::{Focus, Lens, Look, named, stops};
use play_world::{Place, Player, Playing, Thing};

/// The height of the film, in metres: Super 35.
const FILM: f32 = 0.01866;
/// The most a far thing is spread, as a part of the picture's height.
const SPREAD: f64 = 0.045;

/// What film.wgsl reads.
#[derive(Component, ExtractComponent, Clone, Copy, Default, ShaderType, PartialEq, Debug)]
#[extract_app(bevy::render::RenderApp)]
pub struct Film { dark: Vec4, bright: Vec4, more: Vec4 }
impl FullscreenMaterial for Film {
    fn fragment_shader() -> ShaderRef { "embedded://mobius_play/film.wgsl".into() }
    // Two that change the picture at once lose what one of them did, now and then: one after the other, always.
    fn schedule_configs(system: ScheduleConfigs<BoxedSystem>) -> ScheduleConfigs<BoxedSystem> { system.in_set(Core3dSystems::PostProcess).after(tonemapping).after(bevy::anti_alias::smaa::smaa).after(bevy::anti_alias::contrast_adaptive_sharpening::cas) }
}
impl Film {
    /// None where the picture stays as it is.
    pub fn of(lens: &Lens, look: Option<&Look>) -> Option<Film> {
        let m = look.map_or(0.0, |_| lens.much as f32);
        if m <= 0.0 && lens.corners <= 0.0 && lens.grain <= 0.0 { return None }
        let l = look.map_or((Vec3::ZERO, Vec3::ONE, 1.0, 1.0, 0.0), |l| (Vec3::from(l.dark), Vec3::from(l.light), l.colourful, l.hard, l.faded));
        let part = |v: f32| 1.0 + (v - 1.0) * m;
        Some(Film { dark: (l.0 * m).extend(part(l.2)), bright: Vec3::ONE.lerp(l.1, m).extend(part(l.3)), more: Vec4::new(l.4 * m, lens.corners as f32, lens.grain as f32, 0.0) })
    }
}
/// The card of the camera is open: while one builds, too, it is seen as it will be.
#[derive(Resource, Default)]
pub struct Held(pub bool);

pub fn plugin(app: &mut App) {
    embedded_asset!(app, "film.wgsl");
    // Bevy's own is refused by browsers, and the game with it: this is the same with that mended.
    app.world().resource::<bevy::asset::io::embedded::EmbeddedAssetRegistry>().insert_asset(std::path::PathBuf::new(), std::path::Path::new("bevy_post_process/motion_blur/motion_blur.wesl"), include_bytes!("smear.wesl").as_slice());
    if let Some(render) = app.get_sub_app_mut(RenderApp) { render.add_systems(Render, lies_elsewhere.after(RenderSystems::PrepareResources).before(RenderSystems::PrepareBindGroups)); }
    app.add_plugins(FullscreenMaterialPlugin::<Film>::default()).init_resource::<Held>().add_systems(Update, (fit, focus).chain().in_set(Do::Show).after(crate::camera::follow));
}

/// Bevy keeps what its pass reads for each camera, with the place where all of their films lie, until what the camera draws on
/// is another. With one camera more or less that place may be another, and the game's own camera stands elsewhere in it: then
/// it would read past the end of the old one, and the game stops. So what is kept goes whenever the place is not the same.
fn lies_elsewhere(world: &mut World, mut was: Local<Option<BufferId>>) {
    let now = world.resource::<ComponentUniforms<Film>>().uniforms().buffer().map(|b| b.id());
    if *was == now { return }
    *was = now;
    let kept: Vec<Entity> = world.query_filtered::<Entity, With<FullscreenMaterialBindGroup<Film>>>().iter(world).collect();
    for e in kept { world.entity_mut(e).remove::<FullscreenMaterialBindGroup<Film>>(); }
}

type Parts<'w> = (Entity, Option<&'w mut Film>);
fn fit(mut commands: Commands, mut had: Local<Option<(Entity, Lens)>>, mut curves: ResMut<Assets<AutoExposureCompensationCurve>>, playing: Res<Playing>, asked: Res<Asked>, time: Res<Time>, mut cameras: Query<Parts, With<Sees>>) {
    let Ok((camera, film)) = cameras.single_mut() else { return };
    let lens = &playing.0.game.lens;
    if let Some(mut film) = film && lens.grain > 0.0 { film.more.w = (time.elapsed_secs_f64() * 24.0).floor() as f32 }
    if had.as_ref().is_some_and(|(e, l)| (*e, l) == (camera, lens)) { return }
    *had = Some((camera, lens.clone()));
    let mut camera = commands.entity(camera);
    match Film::of(lens, lens.look.as_deref().and_then(named)) { Some(film) => { camera.insert(film); } None => { camera.remove::<Film>(); } }
    let mut graded = ColorGrading::default();
    graded.global.exposure = lens.bright as f32;
    camera.insert(graded);
    if asked.plain || playing.0.game.flat.is_some() { return }
    if lens.glow > 0.0 { camera.insert(Bloom { intensity: lens.glow as f32 * 0.4, ..Bloom::NATURAL }); } else { camera.remove::<Bloom>(); }
    if lens.adapts { camera.insert(eye_used(&mut curves)); } else { camera.remove::<AutoExposure>(); }
}

type Cameras<'w, 's> = Query<'w, 's, (Entity, &'static Transform, &'static Camera, Option<&'static mut DepthOfField>, Has<MotionBlur>), With<Sees>>;
fn focus(mut commands: Commands, mut near: Local<f32>, held: Res<Held>, building: Res<crate::build::Building>, asked: Res<Asked>, playing: Res<Playing>, origin: Res<Origin>, time: Res<Time>, things: Query<(&Thing, &Place)>, who: Query<&Place, With<Player>>, physics: Res<play_world::Physics>, mut cameras: Cameras) {
    let Ok((e, stands, camera, blurs, smears)) = cameras.single_mut() else { return };
    let game = &playing.0.game;
    // While one builds, everything is sharp.
    let on = !asked.plain && game.flat.is_none() && (!building.on || held.0);
    let smear = game.lens.smear as f32;
    if on && smear > 0.0 { commands.entity(e).insert(MotionBlur { shutter_angle: smear, samples: 4 }); } else if smears { commands.entity(e).remove::<MotionBlur>(); }
    let Some(of) = game.lens.focus.as_ref().filter(|_| on && game.lens.blur > 0.0) else { if blurs.is_some() { commands.entity(e).remove::<DepthOfField>(); *near = 0.0 } return };
    // How far off, straight ahead, as the picture counts it.
    let off = |at: play_world::Vector| { let v = at - origin.0; (gl(Vec3::new(v.x as f32, v.y as f32, v.z as f32)) - stands.translation).dot(*stands.forward()) };
    let you = || {
        // Through one's own eyes, what one looks at.
        if game.camera.view == play_world::files::View::Eyes && !building.on { return ahead(stands, &origin, &physics) }
        who.iter().next().map(|p| off(p.at + play_world::Vector::Z * 1.1))
    };
    let want = match of {
        Focus::At(far) => Some(*far as f32),
        Focus::On(id) if id != "you" => things.iter().find(|(t, _)| *t.id == **id).map(|(_, p)| off(p.at + play_world::Vector::Z * 0.5)).or_else(you),
        Focus::On(_) => you(),
    }.unwrap_or(8.0).max(0.4);
    // It takes a moment to find it, as an eye does.
    *near = if *near <= 0.0 { want } else { *near + (want - *near) * (1.0 - (-time.delta_secs() * 6.0).exp()) };
    let high = camera.physical_target_size().map_or(720.0, |s| s.y as f32);
    let spread = game.lens.blur * game.lens.blur * SPREAD;
    let set = DepthOfField { mode: DepthOfFieldMode::Bokeh, focal_distance: *near, sensor_height: FILM, aperture_f_stops: stops(spread, f64::from(*near), game.camera.wide.to_radians(), f64::from(FILM)) as f32, max_circle_of_confusion_diameter: (high * spread as f32 * 1.5).clamp(2.0, 64.0), max_depth: 2000.0 };
    match blurs { Some(mut blurs) => *blurs = set, None => { commands.entity(e).insert(set); } }
}
/// How far it is to what stands in the middle of the picture.
fn ahead(stands: &Transform, origin: &Origin, physics: &play_world::Physics) -> Option<f32> {
    use play_world::physics::rapier::{QueryFilter, Ray};
    let (at, way) = (stands.translation, stands.forward());
    let back = |v: Vec3| play_world::Vector::new(f64::from(v.x), f64::from(-v.z), f64::from(v.y));
    physics.0.cast_ray(&Ray::new(back(at) + origin.0, back(*way)), 300.0, true, QueryFilter::default().exclude_sensors()).map(|(_, far)| far as f32).filter(|far| *far > 0.5).or(Some(300.0))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_film_is_as_much_of_a_look_as_is_asked() {
        let lens = |json: &str| serde_json::from_str::<Lens>(json).expect("a lens");
        assert_eq!(Film::of(&Lens::default(), None), None);
        assert_eq!(Film::of(&lens(r#"{"much":0}"#), named("golden")), None);
        let (half, all) = (Film::of(&lens(r#"{"much":0.5}"#), named("black-and-white")).expect("half"), Film::of(&Lens::default(), named("black-and-white")).expect("all"));
        assert_eq!((half.dark.w, all.dark.w), (0.5, 0.0));
        let corners = Film::of(&lens(r#"{"corners":0.5}"#), None).expect("corners");
        assert_eq!((corners.bright, corners.dark, corners.more.y), (Vec4::ONE, Vec4::new(0.0, 0.0, 0.0, 1.0), 0.5));
    }
}
