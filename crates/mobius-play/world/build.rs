//! Puts the games a new one can start from into the library (`starts.rs`): the program and the web page have no folder to
//! read, and Mobius makes a new game from one.
use std::fmt::Write;
use std::path::Path;

fn add(root: &Path, folder: &Path, out: &mut String) -> std::io::Result<()> {
    let mut entries: Vec<_> = std::fs::read_dir(folder)?.flatten().map(|e| e.path()).collect();
    entries.sort();
    for path in entries {
        if path.is_dir() { add(root, &path, out)?; continue }
        let Ok(name) = path.strip_prefix(root) else { continue };
        let _ = writeln!(out, "({:?}, include_bytes!({:?})),", name.to_string_lossy().replace('\\', "/"), path);
    }
    Ok(())
}

fn main() -> std::io::Result<()> {
    let games = Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap_or_default()).join("games");
    println!("cargo:rerun-if-changed={}", games.display());
    let mut out = String::from("&[\n");
    let mut names: Vec<_> = std::fs::read_dir(&games)?.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
    names.sort();
    for game in names {
        let _ = writeln!(out, "({:?}, &[", game.file_name().unwrap_or_default().to_string_lossy());
        add(&game, &game, &mut out)?;
        out.push_str("]),\n");
    }
    out.push(']');
    std::fs::write(Path::new(&std::env::var("OUT_DIR").unwrap_or_default()).join("starts.rs"), out)
}
