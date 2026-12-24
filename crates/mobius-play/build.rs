//! Puts Lantern Island in the program: started without a game, that is what it plays, and a web page has no folder to read.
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
    let game = Path::new(&std::env::var("CARGO_MANIFEST_DIR").unwrap_or_default()).join("games/lantern-island");
    println!("cargo:rerun-if-changed={}", game.display());
    let mut out = String::from("&[\n");
    add(&game, &game, &mut out)?;
    out.push(']');
    std::fs::write(Path::new(&std::env::var("OUT_DIR").unwrap_or_default()).join("game.rs"), out)
}
