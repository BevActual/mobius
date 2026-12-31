//! Puts the built interface, the version, and on Windows the icon and manifest into the shell's program.
use std::hash::{Hash, Hasher};
use std::io::Write;
use std::path::{Path, PathBuf};

fn main() {
    println!("cargo::rerun-if-changed=build.rs");
    println!("cargo::rerun-if-env-changed=MOBIUS_VERSION");
    // The release's version (scripts/package.mjs), or that of a build made for trying.
    let version = std::env::var("MOBIUS_VERSION").ok().filter(|v| !v.is_empty()).unwrap_or_else(|| {
        println!("cargo::rerun-if-changed=product.json");
        let product: serde_json::Value = serde_json::from_str(include_str!("product.json")).unwrap_or_default();
        product["version"].as_str().unwrap_or("0.1.0").to_owned()
    });
    println!("cargo::rustc-env=MOBIUS_VERSION={version}");
    if let Err(error) = interface() {
        println!("cargo::error=the interface could not be put into the shell: {error}");
        std::process::exit(1);
    }
    chromium_beside_the_shell();
    if std::env::var("CARGO_CFG_TARGET_OS").is_ok_and(|os| os == "windows") {
        windows_resources(&version);
    }
}

/// The interface's files, made small, as a list for src/interface_files.rs. If it has not been built yet a page that
/// says so keeps the rest of the workspace compiling; `npm run build:tauri -w @mobius/desktop` makes it.
fn interface() -> std::io::Result<()> {
    let dist = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/desktop/dist/tauri");
    if !dist.exists() {
        std::fs::create_dir_all(&dist)?;
        std::fs::write(dist.join("index.html"), "<!doctype html><title>Mobius</title><p>Interface not built yet.")?;
    }
    let dist = dist.canonicalize()?;
    println!("cargo::rerun-if-changed={}", dist.display());
    let mut files = Vec::new();
    files_in(&dist, &mut files)?;
    files.sort();
    let kept = PathBuf::from(std::env::var("OUT_DIR").map_err(std::io::Error::other)?).join("interface");
    std::fs::create_dir_all(&kept)?;
    let release = std::env::var("PROFILE").is_ok_and(|p| p == "release");
    let mut used = std::collections::HashSet::new();
    let mut list = String::from("&[\n");
    for file in files {
        let bytes = std::fs::read(&file)?;
        // What is made small already stays as it is.
        let small = !matches!(file.extension().and_then(|e| e.to_str()), Some("webp" | "woff2" | "mp3" | "jpg" | "png"));
        let mut hash = std::hash::DefaultHasher::new();
        (small && release, &bytes).hash(&mut hash);
        let name = format!("{:016x}-{}", hash.finish(), bytes.len());
        let to = kept.join(&name);
        if !to.exists() {
            let made = if small { smaller(&bytes, if release { 9 } else { 2 })? } else { bytes };
            // Whole or not at all: a build that is stopped here leaves no half file under the name.
            let half = kept.join(format!("{name}.half"));
            std::fs::write(&half, made)?;
            std::fs::rename(&half, &to)?;
        }
        let path = file.strip_prefix(&dist).map_err(std::io::Error::other)?.to_string_lossy().replace('\\', "/");
        list.push_str(&format!("({path:?}, {small}, include_bytes!({:?})),\n", to.display().to_string()));
        used.insert(name);
    }
    list.push(']');
    std::fs::write(kept.with_extension("rs"), list)?;
    for old in std::fs::read_dir(&kept)?.flatten() {
        if !used.contains(old.file_name().to_string_lossy().as_ref()) {
            let _ = std::fs::remove_file(old.path());
        }
    }
    Ok(())
}

fn files_in(folder: &Path, files: &mut Vec<PathBuf>) -> std::io::Result<()> {
    println!("cargo::rerun-if-changed={}", folder.display());
    for entry in std::fs::read_dir(folder)? {
        let path = entry?.path();
        if path.is_dir() { files_in(&path, files)? } else { files.push(path) }
    }
    Ok(())
}

fn smaller(bytes: &[u8], quality: u32) -> std::io::Result<Vec<u8>> {
    let mut out = brotli::CompressorWriter::new(Vec::new(), 4096, quality, 22);
    out.write_all(bytes)?;
    out.flush()?;
    Ok(out.into_inner())
}

/// The icon, the version and the manifest Windows reads from the program.
fn windows_resources(version: &str) {
    for file in ["windows/app.manifest", "icons/icon.ico"] {
        println!("cargo::rerun-if-changed={file}");
    }
    let mut numbers = version.split('-').next().unwrap_or_default().split('.').map(|n| n.parse::<u16>().unwrap_or(0));
    let mut next = || numbers.next().unwrap_or(0);
    let numbers = format!("{},{},{},0", next(), next(), next());
    let here = |file: &str| Path::new(env!("CARGO_MANIFEST_DIR")).join(file).display().to_string().replace('\\', "/");
    let said = [("CompanyName", "Mobius"), ("FileDescription", "Mobius"), ("FileVersion", version), ("LegalCopyright", "MIT License"), ("ProductName", "Mobius"), ("ProductVersion", version)];
    let said: String = said.iter().map(|(name, value)| format!("      VALUE \"{name}\", \"{value}\"\n")).collect();
    let resources = format!(
        "#pragma code_page(65001)\n32512 ICON \"{}\"\n1 24 \"{}\"\n1 VERSIONINFO\nFILEVERSION {numbers}\nPRODUCTVERSION {numbers}\nFILEOS 0x40004\nFILETYPE 0x1\nBEGIN\n  BLOCK \"StringFileInfo\"\n  BEGIN\n    BLOCK \"040904b0\"\n    BEGIN\n{said}    END\n  END\n  BLOCK \"VarFileInfo\"\n  BEGIN\n    VALUE \"Translation\", 0x409, 1200\n  END\nEND\n",
        here("icons/icon.ico"),
        here("windows/app.manifest"),
    );
    let file = PathBuf::from(std::env::var("OUT_DIR").unwrap_or_default()).join("mobius-shell.rc");
    let made = std::fs::write(&file, resources).map_err(|e| e.to_string()).and_then(|()| embed_resource::compile(&file, embed_resource::NONE).manifest_required().map_err(|e| e.to_string()));
    if let Err(error) = made {
        println!("cargo::error=the icon, version and manifest could not be made: {error}");
        std::process::exit(1);
    }
}

/// Chromium's runtime files (libcef.dll and the rest) must sit beside the shell's program. cef-dll-sys copies them three
/// folders above its OUT_DIR, which was the profile folder (target/debug) until Cargo's newer build-dir layout put
/// OUT_DIR one level deeper (build/<package>/<hash>/out); then they land in target/debug/build and the shell cannot
/// start (0xC0000135). So the shell copies them itself, from the CEF folder cef-dll-sys reports, into the profile
/// folder: the parent of the nearest `build` folder above this crate's OUT_DIR, in either layout.
fn chromium_beside_the_shell() {
    println!("cargo::rerun-if-env-changed=DEP_CEF_DLL_WRAPPER_CEF_DIR");
    let Ok(cef_dir) = std::env::var("DEP_CEF_DLL_WRAPPER_CEF_DIR") else { return };
    let cef_dir = PathBuf::from(cef_dir);
    let Ok(out_dir) = std::env::var("OUT_DIR") else { return };
    let Some(profile) = Path::new(&out_dir).ancestors().find(|dir| dir.file_name().is_some_and(|n| n == "build")).and_then(|build| build.parent()) else {
        println!("cargo::warning=no build folder above {out_dir}: Chromium's files are not copied beside the shell");
        return;
    };
    let copy = |from: &Path, to: &Path| -> std::io::Result<()> {
        std::fs::create_dir_all(to)?;
        for entry in std::fs::read_dir(from)? {
            let path = entry?.path();
            if path.is_file() {
                let dest = to.join(path.file_name().unwrap_or_default());
                let same = std::fs::metadata(&dest).ok().zip(std::fs::metadata(&path).ok()).is_some_and(|(a, b)| a.len() == b.len() && a.modified().ok() >= b.modified().ok());
                if !same {
                    std::fs::copy(&path, &dest)?;
                }
            }
        }
        Ok(())
    };
    if let Err(e) = copy(&cef_dir, profile).and_then(|()| copy(&cef_dir.join("locales"), &profile.join("locales"))) {
        println!("cargo::warning=Chromium's files could not be copied beside the shell: {e}");
    }
}
