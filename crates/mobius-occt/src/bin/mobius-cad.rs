//! `mobius-cad`: CAD's exact kernel (Open CASCADE) in a program of its own, so that a crash in it, or a part that takes
//! all the memory there is, ends one build and never Mobius (docs/design/cad-and-3d.md). Mobius starts it the first
//! time a part needs it, asks over its standard input and output, and it ends when Mobius does.
//!
//! Usage: `mobius-cad <the shim library>`.

use std::process::ExitCode;

fn main() -> ExitCode {
    let Some(library) = std::env::args_os().nth(1) else {
        eprintln!("usage: mobius-cad <the mobius_occt library>");
        return ExitCode::from(2);
    };
    match mobius_occt::engine::run(std::path::Path::new(&library)) {
        // At once: work still under way has nobody left to hear of it.
        Ok(()) => std::process::exit(0),
        Err(e) => {
            eprintln!("mobius-cad: {e}");
            std::process::exit(1)
        }
    }
}
