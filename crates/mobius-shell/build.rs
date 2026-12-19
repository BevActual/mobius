fn main() {
    // Tauri embeds the interface at compile time. If it has not been built yet, an empty folder keeps the rest of the
    // workspace compiling; `npm run build:tauri -w @mobius/desktop` fills it.
    let dist = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/desktop/dist/tauri");
    if !dist.exists() {
        let _ = std::fs::create_dir_all(&dist);
        let _ = std::fs::write(dist.join("index.html"), "<!doctype html><title>Mobius</title><p>Interface not built yet.");
    }
    chromium_beside_the_shell();
    println!("cargo::rerun-if-changed=windows/app.manifest");
    let windows = tauri_build::WindowsAttributes::new().app_manifest(include_str!("windows/app.manifest"));
    if let Err(e) = tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(windows)) {
        println!("cargo::error={e:#}");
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
    let cef_dir = std::path::PathBuf::from(cef_dir);
    let Ok(out_dir) = std::env::var("OUT_DIR") else { return };
    let Some(profile) = std::path::Path::new(&out_dir).ancestors().find(|dir| dir.file_name().is_some_and(|n| n == "build")).and_then(|build| build.parent()) else {
        println!("cargo::warning=no build folder above {out_dir}: Chromium's files are not copied beside the shell");
        return;
    };
    let copy = |from: &std::path::Path, to: &std::path::Path| -> std::io::Result<()> {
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
