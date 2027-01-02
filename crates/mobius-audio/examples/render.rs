//! Renders a song file to WAV with the engine, for comparing with the window's export:
//! `cargo run -p mobius-audio --example render -- song.json out.wav`.
//! For a game, `--loop` makes an Ogg that goes round with no gap and `--once` one short sound; of a folder, every song in it:
//! `cargo run -p mobius-audio --example render -- --once songs/ sounds/`.

use mobius_audio::{export, game, render};
use std::path::Path;

fn main() -> Result<(), String> {
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    let shape = args.first().filter(|a| matches!(a.as_str(), "--loop" | "--once")).cloned();
    if shape.is_some() {
        args.remove(0);
    }
    let [input, output] = args.as_slice() else {
        return Err("usage: render [--loop | --once] <song.json or folder> <out.wav, out.ogg or folder>".to_owned());
    };
    let (input, output) = (Path::new(input), Path::new(output));
    if !input.is_dir() {
        return one(input, output, shape.as_deref());
    }
    let mut songs: Vec<_> = std::fs::read_dir(input).map_err(|e| e.to_string())?.filter_map(|e| Some(e.ok()?.path())).filter(|p| p.extension().is_some_and(|e| e == "json")).collect();
    songs.sort();
    for song in songs {
        let name = song.with_extension(if shape.is_some() { "ogg" } else { "wav" });
        one(&song, &output.join(name.file_name().unwrap_or_default()), shape.as_deref())?;
    }
    Ok(())
}

fn one(input: &Path, output: &Path, shape: Option<&str>) -> Result<(), String> {
    let text = std::fs::read_to_string(input).map_err(|e| e.to_string())?;
    let mut song = mobius_audio::song::Song::parse(&text).map_err(|e| format!("{}: {e}", input.display()))?;
    // Its audio clips' and samplers' files, from the song's own folder.
    let folder = input.parent().unwrap_or_else(|| Path::new("."));
    for problem in mobius_audio::sample::Samples::new().attach(&mut song, folder) {
        eprintln!("{problem}");
    }
    let (left, right) = match shape {
        Some("--loop") => game::render_loop(&song, 44_100),
        Some(_) => game::render_once(&song, 44_100),
        None => render::render_song(&song, 44_100),
    };
    let format = if shape.is_some() { export::Format::Ogg } else { export::Format::Float };
    std::fs::write(output, export::encode(&left, &right, 44_100, format, 1)?).map_err(|e| e.to_string())
}
