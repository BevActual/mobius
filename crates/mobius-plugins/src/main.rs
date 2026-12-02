//! `mobius-plugins`: hosts CLAP and VST3 plug-ins for Music, one process per plug-in, so a crash ends one device and never
//! the song or the app (docs/design/plugins.md).
//!
//! - `mobius-plugins scan <file.clap|file.vst3>` prints the plug-ins in a file as one line of JSON, then exits. The engine runs
//!   it once per file, so a file that crashes while loading is named and skipped.
//! - `mobius-plugins run --bundle <file.clap|file.vst3> --id <plugin id> --block <file> --rate <hz>` loads one plug-in,
//!   prints a hello line (its name, parameters and delay), then processes blocks from the shared block and answers
//!   save, load and quit on its standard input until the engine says quit or goes away.

mod editor;
mod host;
mod vst3;

use clack_host::prelude::*;
use mobius_plugin_link::Found;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

/// Opens a plug-in file. Every plug-in is someone else's native code, and this is the one place it is loaded.
#[allow(unsafe_code)]
fn load(bundle: &Path) -> Result<PluginEntry, String> {
    // SAFETY: loading a library runs its initialisers, which no Rust code can check. That is why this program exists:
    // whatever the plug-in does happens in this process, and the engine treats an early exit as "Stopped working".
    unsafe { PluginEntry::load(bundle) }.map_err(|e| format!("Couldn't load {}: {e}", bundle.display()))
}

fn scan(file: &Path) -> Result<Vec<Found>, String> {
    let entry = load(file)?;
    let factory = entry.get_plugin_factory().ok_or("It has no plug-ins in it.")?;
    let text = |s: Option<&std::ffi::CStr>| s.map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    Ok(factory
        .plugin_descriptors()
        .filter_map(|d| {
            let id = text(d.id());
            (!id.is_empty()).then(|| Found {
                id,
                name: text(d.name()),
                vendor: text(d.vendor()),
                version: text(d.version()),
                features: d.features().map(|f| f.to_string_lossy().into_owned()).collect(),
            })
        })
        .collect())
}

fn flag(args: &[String], name: &str) -> Option<String> {
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned()
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("scan") => {
            let Some(file) = args.get(1) else {
                eprintln!("usage: mobius-plugins scan <file.clap|file.vst3>");
                return ExitCode::from(2);
            };
            let path = Path::new(file);
            let found = if mobius_plugin_link::is_vst3(path) { vst3::scan(path) } else { scan(path) };
            let answer = match found {
                Ok(plugins) => serde_json::json!({ "ok": true, "plugins": plugins }),
                Err(message) => serde_json::json!({ "ok": false, "message": message }),
            };
            println!("{answer}");
            ExitCode::SUCCESS
        }
        Some("run") => {
            let (Some(bundle), Some(id), Some(block), Some(rate)) =
                (flag(&args, "--bundle"), flag(&args, "--id"), flag(&args, "--block"), flag(&args, "--rate").and_then(|r| r.parse::<f64>().ok()))
            else {
                eprintln!("usage: mobius-plugins run --bundle <file.clap|file.vst3> --id <id> --block <file> --rate <hz>");
                return ExitCode::from(2);
            };
            let (bundle, block) = (PathBuf::from(bundle), PathBuf::from(block));
            let ran = if mobius_plugin_link::is_vst3(&bundle) {
                vst3::run(&bundle, &id, &block, rate)
            } else {
                host::run(&bundle, &id, &block, rate)
            };
            match ran {
                Ok(()) => ExitCode::SUCCESS,
                Err(message) => {
                    eprintln!("{message}");
                    ExitCode::FAILURE
                }
            }
        }
        _ => {
            eprintln!("usage: mobius-plugins scan <file.clap|file.vst3> | run --bundle <file.clap|file.vst3> --id <id> --block <file> --rate <hz>");
            ExitCode::from(2)
        }
    }
}
