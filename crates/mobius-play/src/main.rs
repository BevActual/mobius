//! Play's engine: plays a game (`play-world` holds what a game is) in a window, in a web page, or with nobody watching.
//!
//! ```text
//! mobius-play [game folder]              plays it; Lantern Island when no game is named
//!   --try [--level <name>]               Mobius plays it without a window, or one level of it, and says whether it can be won
//!   --start <name>                       one of the games that are built in, such as lantern-trail
//!   --measure <seconds> [--out <file>]   plays it by itself in a window and writes how fast it was
//!   --film <folder> [--seconds n] [--fps n] [--from n]   plays it by itself without a window, a picture each frame
//!   --again <seconds>                    starts the game again that often while it is measured, to see what stays behind
//!   --many <count>                       puts that many more things under it, to measure
//!   --size <width>x<height>  --plain     the window's size; without the costlier light
//!   --full                                with it, also where no graphics card draws
//!   --live                               takes what is asked of it, a line each, and says what happens (live.rs)
//! ```
mod alive;
mod back;
mod brush;
mod build;
mod camera;
mod creature;
mod drive;
mod face;
mod feel;
mod flat;
mod flesh;
mod gait;
mod input;
mod lens;
mod limp;
mod lines;
mod live;
mod grips;
mod holds;
mod pulls;
mod look;
mod measure;
mod model;
mod paint;
mod rest;
mod roads;
mod ropes;
mod screen;
mod show;
mod bounce;
mod skies;
mod skymaker;
mod sky;
mod sound;
mod surface;
mod sways;
mod voices;
mod ways;
mod words;

use bevy::asset::io::{AssetSourceBuilder, memory::{Dir, MemoryAssetReader}};
use bevy::prelude::*;
use bevy::window::{ExitCondition, PresentMode, WindowResolution};
use play_world::{Files, Folder, Held, Pack};
use std::path::PathBuf;
use std::sync::Arc;

/// Mobius's files are z up; Bevy draws y up.
pub fn gl(v: Vec3) -> Vec3 { Vec3::new(v.x, v.z, -v.y) }
pub fn colour(hex: &str) -> Color { Srgba::hex(hex).map_or(Color::srgb(0.8, 0.8, 0.8), Color::Srgba) }

/// The game that is played when none is named.
pub fn built_in() -> Held { play_world::starts::start("lantern-island").unwrap_or_default() }

/// What was asked for when it started.
#[derive(Resource, Clone, Default)]
pub struct Asked {
    pub game: Option<PathBuf>,
    pub trial: bool,
    /// One of the finished games it has in it, rather than a folder.
    pub start: Option<String>,
    pub level: Option<String>,
    pub measure: Option<f64>,
    pub out: Option<PathBuf>,
    pub film: Option<PathBuf>,
    pub seconds: Option<f64>,
    pub from: f64,
    pub fps: f64,
    pub many: usize,
    pub again: Option<f64>,
    pub size: (u32, u32),
    /// Without the costlier light: soft shade in corners, glow, and shadows far off.
    pub plain: bool,
    pub full: bool,
    /// Someone shows it and asks things of it while it runs (live.rs).
    pub live: bool,
}
/// Where the game's models and sounds are read from.
#[derive(Resource, Clone)]
pub struct Models(pub Dir);

fn asked(mut args: impl Iterator<Item = String>) -> Result<Asked, String> {
    let mut a = Asked { fps: 30.0, size: (1280, 720), ..Asked::default() };
    while let Some(arg) = args.next() {
        let mut next = || args.next().ok_or_else(|| format!("{arg} needs something after it."));
        fn num<T: std::str::FromStr>(s: &str) -> Result<T, String> { s.parse().map_err(|_| format!("“{s}” is not a number.")) }
        match arg.as_str() {
            "--try" => a.trial = true,
            "--start" => a.start = Some(next()?),
            "--level" => a.level = Some(next()?),
            "--measure" => a.measure = Some(num(&next()?)?),
            "--out" => a.out = Some(next()?.into()),
            "--film" => a.film = Some(next()?.into()),
            "--seconds" => a.seconds = Some(num(&next()?)?),
            "--from" => a.from = num(&next()?)?,
            "--fps" => a.fps = num::<f64>(&next()?)?.clamp(1.0, 240.0),
            "--many" => a.many = num::<usize>(&next()?)?.min(500_000),
            "--again" => a.again = Some(num(&next()?)?),
            "--plain" => a.plain = true,
            "--full" => a.full = true,
            "--live" => a.live = true,
            "--size" => { let s = next()?; let (w, h) = s.split_once('x').ok_or("A size is written as 1920x1080.")?; a.size = (num::<u32>(w)?.clamp(64, 7680), num::<u32>(h)?.clamp(64, 4320)) }
            other if other.starts_with('-') => return Err(format!("“{other}” is not something this can do.")),
            folder => a.game = Some(folder.into()),
        }
    }
    Ok(a)
}

/// The game, and the files its models and sounds are in.
fn open(asked: &Asked) -> Result<(Pack, Dir, Held), String> {
    #[cfg(target_arch = "wasm32")]
    let now = Held(live::door::first().into_iter().filter_map(|(path, bytes)| Some((path, bytes?))).collect());
    #[cfg(not(target_arch = "wasm32"))]
    let now = if asked.live && asked.game.is_none() { built_in() } else { Held::default() };
    let files: Box<dyn Files> = match &asked.game { Some(folder) => Box::new(Folder(folder.clone())), None if asked.start.is_some() => Box::new(play_world::starts::start(asked.start.as_deref().unwrap_or_default()).ok_or("There is no game of that name to start.")?), None if !now.0.is_empty() => Box::new(now.clone()), None => Box::new(built_in()) };
    let mut pack = Pack::read(files.as_ref())?;
    let held = Dir::default();
    live::hold(&held, &pack, files.as_ref())?;
    if asked.many > 0 { pack = play_world::many::many(&pack, asked.many, 10); pack.check()? }
    Ok((pack, held, now))
}

fn main() {
    let done = asked(std::env::args().skip(1)).and_then(start);
    if let Err(why) = done {
        eprintln!("{why}");
        std::process::exit(2);
    }
}

fn start(asked: Asked) -> Result<(), String> {
    #[cfg(target_arch = "wasm32")]
    let asked = Asked { live: true, ..asked };
    let (pack, held, now) = open(&asked)?;
    let pack = Arc::new(match &asked.level { Some(name) => pack.at(name).ok_or_else(|| format!("There is no level called “{name}”."))?, None => pack });
    if asked.trial {
        let longest = asked.seconds.unwrap_or(600.0);
        let report = match &asked.level { Some(_) => play_world::trial::play_level(pack.clone(), longest)?, None => play_world::trial::play(pack, longest)? };
        println!("{}", serde_json::to_string(&report).map_err(|e| e.to_string())?);
        if !report.won { std::process::exit(1) }
        return Ok(());
    }

    let mut app = App::new();
    app.insert_resource(Models(held.clone())).insert_resource(live::Now(now));
    app.register_asset_source("game", AssetSourceBuilder::new(move || Box::new(MemoryAssetReader { root: held.clone() })));
    let window = Window {
        title: pack.game.name.clone(),
        resolution: WindowResolution::new(asked.size.0, asked.size.1),
        // Measured without waiting for the screen, so that what is left over shows.
        present_mode: if asked.measure.is_some() { PresentMode::AutoNoVsync } else { PresentMode::AutoVsync },
        canvas: Some("#play".into()), fit_canvas_to_parent: true,
        ..default()
    };
    let plugins = DefaultPlugins.set(AssetPlugin { meta_check: bevy::asset::AssetMetaCheck::Never, file_path: String::new(), ..default() });
    if asked.film.is_some() {
        // A film waits for every way of drawing to be ready; a person sees the rest of it meanwhile.
        let plugins = plugins.set(bevy::render::RenderPlugin { synchronous_pipeline_compilation: true, ..default() });
        app.add_plugins(plugins.set(WindowPlugin { primary_window: None, exit_condition: ExitCondition::DontExit, ..default() }).disable::<bevy::winit::WinitPlugin>().disable::<bevy::audio::AudioPlugin>());
        app.add_plugins(bevy::app::ScheduleRunnerPlugin::run_loop(std::time::Duration::ZERO));
        // Nothing is heard in it, and mouths go by what would be.
        app.init_asset::<bevy::audio::AudioSource>().init_asset_loader::<bevy::audio::AudioLoader>();
        app.insert_resource(bevy::time::TimeUpdateStrategy::ManualDuration(std::time::Duration::from_secs_f64(1.0 / asked.fps)));
    } else {
        app.add_plugins(plugins.set(WindowPlugin { primary_window: Some(window), ..default() }));
        app.add_plugins((sound::plugin, drive::sounds, rest::plugin));
    }
    play_world::begin(app.world_mut(), pack)?;
    app.insert_resource(asked);
    app.add_systems(PreStartup, |mut asked: ResMut<Asked>, card: Option<Res<bevy::render::renderer::RenderAdapterInfo>>| {
        // A computer that draws without a graphics card: the costlier light is slow there, and its driver gives up over it.
        if card.is_some_and(|c| format!("{:?}", c.device_type) == "Cpu") && !asked.full { asked.plain = true }
    });
    app.add_plugins((live::plugin, build::plugin, brush::plugin, show::plugin, sky::plugin, model::plugin, alive::plugin, camera::plugin, input::plugin, words::plugin, measure::plugin, creature::plugin, back::plugin, drive::plugin, roads::plugin));
    app.add_plugins((flat::plugin, flesh::plugin, face::plugin, paint::plugin, feel::plugin, grips::plugin, holds::plugin, pulls::plugin, limp::plugin, ropes::plugin, screen::plugin, surface::plugin, skies::plugin, skymaker::plugin, bounce::plugin));
    app.add_plugins((ways::plugin, gait::plugin, sways::plugin, lines::plugin, voices::plugin));
    app.add_plugins(lens::plugin);
    app.run();
    Ok(())
}
