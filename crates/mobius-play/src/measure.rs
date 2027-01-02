//! Playing by itself while it is watched: to measure how fast a real computer draws it, or to film it. The keys come
//! from the same player that tries a game without a window (`play_world::trial`).
use crate::Asked;
use crate::show::StepTime;
use bevy::platform::time::Instant;
use bevy::prelude::*;
use bevy::render::renderer::RenderAdapterInfo;
use bevy::render::view::screenshot::{Screenshot, ScreenshotCaptured, save_to_disk};
use bevy::window::PrimaryWindow;
use play_world::trial::Bot;
use play_world::{Keys, Place, Player, State, Thing};
use serde_json::json;

/// What a film is drawn on.
#[derive(Resource)]
pub struct Screen(pub Handle<Image>);
#[derive(Resource, Default)]
struct Itself(Bot);
/// Seconds at the start that do not count: pipelines are being made, and files read.
const WARM: f64 = 4.0;

#[derive(Resource)]
struct Watch { began: Instant, last: Instant, frames: Vec<f64>, steps: Vec<f64>, thought: f64, wins: usize, count: usize, won_for: f64, since: f64, saved: usize }

pub fn plugin(app: &mut App) {
    let now = Instant::now();
    app.init_resource::<Itself>().insert_resource(Watch { began: now, last: now, frames: Vec::new(), steps: Vec::new(), thought: 0.0, wins: 0, count: 0, won_for: 0.0, since: 0.0, saved: 0 });
    app.add_systems(Update, exact.run_if(|a: Res<Asked>, mut n: Local<u32>| { *n += 1; a.measure.is_some() && *n < 30 }));
    app.add_systems(Last, (measure.run_if(|a: Res<Asked>| a.measure.is_some()), film.run_if(|a: Res<Asked>| a.film.is_some())));
}

/// Before each step, when nobody else holds the keys.
pub fn steer(world: &mut World) {
    let asked = world.resource::<Asked>();
    if asked.measure.is_none() && asked.film.is_none() { return }
    let mut bot = std::mem::take(&mut world.resource_mut::<Itself>().0);
    let keys = bot.keys(world);
    *world.resource_mut::<Keys>() = keys;
    world.resource_mut::<Itself>().0 = bot;
}

/// The number `part` of the way up a list, from the least to the most.
fn at(sorted: &[f64], part: f64) -> f64 { sorted.get(((sorted.len() as f64 * part) as usize).min(sorted.len().saturating_sub(1))).copied().unwrap_or(0.0) }
fn round(v: f64) -> f64 { (v * 100.0).round() / 100.0 }

/// The size asked for is in the screen's own dots, whatever it is scaled by, so that two computers can be compared.
fn exact(asked: Res<Asked>, mut windows: Query<&mut Window, (With<PrimaryWindow>, Changed<Window>)>) {
    let (w, h) = asked.size;
    for mut window in &mut windows { if (window.physical_width(), window.physical_height()) != (w, h) { window.resolution.set_physical_resolution(w, h) } }
}

fn measure(world: &mut World) {
    let StepTime { steps: step, thought } = *world.resource::<StepTime>();
    let won = *world.resource::<State>() == State::Won;
    let often = world.resource::<Asked>().again;
    let mut watch = world.resource_mut::<Watch>();
    let frame = watch.last.elapsed().as_secs_f64();
    watch.last = Instant::now();
    let since = watch.began.elapsed().as_secs_f64();
    if since > WARM { watch.frames.push(frame * 1e3); watch.steps.push(step); watch.thought = watch.thought.max(thought) }
    watch.won_for = if won { watch.won_for + frame } else { 0.0 };
    // Won: a moment to look, then from the beginning again.
    watch.since += frame;
    let won = watch.won_for > 6.0;
    let again = won || often.is_some_and(|s| watch.since > s);
    if won { watch.wins += 1 }
    if again { watch.won_for = 0.0; watch.since = 0.0 }
    let asked = world.resource::<Asked>().clone();
    if again { world.resource_mut::<Itself>().0 = Bot::default(); play_world::start_again(world) }
    if since < WARM + asked.measure.unwrap_or(30.0) { return }

    let (mut frames, mut steps) = { let mut w = world.resource_mut::<Watch>(); (std::mem::take(&mut w.frames), std::mem::take(&mut w.steps)) };
    let total: f64 = frames.iter().sum();
    let late = frames.iter().filter(|f| **f > 1000.0 / 60.0).count();
    frames.sort_by(f64::total_cmp);
    steps.sort_by(f64::total_cmp);
    let things = world.query::<&Thing>().iter(world).count();
    let size = world.query_filtered::<&Window, With<PrimaryWindow>>().iter(world).next().map(|w| (w.physical_width(), w.physical_height()));
    let card = world.get_resource::<RenderAdapterInfo>().map(|i| json!({ "name": i.name, "through": format!("{:?}", i.backend), "kind": format!("{:?}", i.device_type), "driver": i.driver_info }));
    let report = json!({
        "engine": env!("CARGO_PKG_VERSION"), "card": card, "size": size, "plain": asked.plain, "things": things, "seconds": round(total / 1e3), "frames": frames.len(),
        "frames_a_second": round(frames.len() as f64 / (total / 1e3).max(1e-9)),
        "frame_ms": { "half": round(at(&frames, 0.5)), "95 in 100": round(at(&frames, 0.95)), "99 in 100": round(at(&frames, 0.99)), "longest": round(at(&frames, 1.0)) },
        "over_a_sixtieth": late, "step_ms": { "half": round(at(&steps, 0.5)), "99 in 100": round(at(&steps, 0.99)), "longest": round(at(&steps, 1.0)) },
        "longest_thought_ms": round(world.resource::<Watch>().thought), "won": world.resource::<Watch>().wins, "stuck": world.resource::<Itself>().0.stuck,
    });
    let text = format!("{report:#}\n");
    if let Some(out) = &asked.out && let Err(e) = std::fs::write(out, &text) { eprintln!("{}: {e}", out.display()) }
    print!("{text}");
    world.write_message(AppExit::Success);
}

fn film(mut commands: Commands, asked: Res<Asked>, screen: Res<Screen>, mut watch: ResMut<Watch>, mut waited: Local<usize>, mut cameras: Query<&mut Camera>, who: Query<&Children, (With<Player>, With<Place>)>, pictures: Res<crate::look::Pictures>, (skies, maker, bounce): (Res<crate::skies::Skies>, Res<crate::skymaker::Maker>, Res<crate::bounce::Bounce>), mut exit: MessageWriter<AppExit>) {
    // Nothing is filmed before the one you play is there, and what things are made of.
    if (who.is_empty() || pictures.surfaces.comes() || skies.comes() || maker.comes() || bounce.comes()) && watch.count == 0 {
        // Drawing what is not kept would only make the wait longer.
        for mut c in &mut cameras { if c.is_active { c.is_active = false } }
        return
    }
    let Some(folder) = &asked.film else { return };
    watch.count += 1;
    let (first, last) = ((asked.from * asked.fps) as usize, ((asked.from + asked.seconds.unwrap_or(10.0)) * asked.fps) as usize);
    // What comes before the part asked for is played but not drawn, but for a moment for the light to settle.
    for mut c in &mut cameras { let on = watch.count + 4 > first; if c.is_active != on { c.is_active = on } }
    if watch.count > first && watch.count <= last {
        commands.spawn(Screenshot::image(screen.0.clone())).observe(save_to_disk(folder.join(format!("{:05}.png", watch.count - first)))).observe(|_: On<ScreenshotCaptured>, mut watch: ResMut<Watch>| watch.saved += 1);
    } else if watch.count > last {
        *waited += 1;
        if watch.saved >= last - first { exit.write(AppExit::Success); }
        else if *waited > 600 { eprintln!("Only {} of {} pictures came back.", watch.saved, last - first); exit.write(AppExit::error()); }
    }
}
