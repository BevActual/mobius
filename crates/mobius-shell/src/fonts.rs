//! Type (Apps lead): installing a font Type made, for this Windows user only, as Windows' own Install does for
//! someone who is not an administrator. The file is copied to `%LOCALAPPDATA%\Microsoft\Windows\Fonts`, named in
//! `HKCU\Software\Microsoft\Windows NT\CurrentVersion\Fonts`, added for this session and announced, so other apps
//! see it without signing out. Installing it again takes the place of the version before.

use serde_json::{Value, json};
use std::path::Path;

/// The start of every font file name Mobius puts in the fonts folder.
#[cfg_attr(not(windows), allow(dead_code))]
const PREFIX: &str = "Mobius - ";

/// Installs `file` (a .ttf or .otf) under the font's full name (`Harbour Sans`, `Harbour Sans Bold`).
pub fn install(file: &Path, full_name: &str) -> Value {
    #[cfg(windows)]
    {
        match windows_install(file, full_name) {
            Ok(()) => json!({ "ok": true }),
            Err(message) => json!({ "ok": false, "message": message }),
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (file, full_name);
        json!({ "ok": false, "message": "Installing a font from Mobius works on Windows. Here, open the font file beside the typeface to install it." })
    }
}

#[cfg(windows)]
fn windows_install(file: &Path, full_name: &str) -> Result<(), String> {
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    use windows::Win32::Graphics::Gdi::{AddFontResourceW, RemoveFontResourceW};
    use windows::Win32::System::Registry::{HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ, RegGetValueW, RegSetKeyValueW};
    use windows::Win32::UI::WindowsAndMessaging::{HWND_BROADCAST, SMTO_ABORTIFHUNG, SendMessageTimeoutW, WM_FONTCHANGE};
    use windows::core::{HSTRING, w};

    let ext = file.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).unwrap_or_default();
    if ext != "ttf" && ext != "otf" {
        return Err("Only .ttf and .otf fonts are installed.".into());
    }
    let local = std::env::var_os("LOCALAPPDATA").ok_or("Windows did not say where this user's fonts go.")?;
    let dir = Path::new(&local).join("Microsoft").join("Windows").join("Fonts");
    std::fs::create_dir_all(&dir).map_err(|e| format!("The fonts folder could not be made ({e})."))?;
    let key = w!("Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts");
    let kind = if ext == "otf" { "OpenType" } else { "TrueType" };
    let mut value = HSTRING::from(format!("{full_name} ({kind})"));

    // The version installed before, if any: taken out of this session so its file can be replaced.
    let mut old = vec![0u16; 1024];
    let mut size = u32::try_from(old.len() * 2).unwrap_or(2048);
    // SAFETY: `old` has `size` bytes of room for a REG_SZ string, as RRF_RT_REG_SZ asks.
    let had = unsafe { RegGetValueW(HKEY_CURRENT_USER, key, &value, RRF_RT_REG_SZ, None, Some(old.as_mut_ptr().cast()), Some(&mut size)) }.is_ok();
    if had {
        let end = old.iter().position(|&c| c == 0).unwrap_or(old.len());
        let path = String::from_utf16_lossy(&old[..end]);
        let ours = Path::new(&path).file_name().is_some_and(|n| n.to_string_lossy().starts_with(PREFIX));
        if ours {
            // SAFETY: a NUL-terminated wide string that lives for the call.
            let _ = unsafe { RemoveFontResourceW(&HSTRING::from(path.as_str())) };
        } else {
            // A font of the same name that Mobius did not install: leave its registration alone, beside ours.
            value = HSTRING::from(format!("{full_name} (Mobius) ({kind})"));
        }
    }

    // Files Mobius copies carry its prefix, so no font someone installed otherwise is written over.
    let name = format!("{PREFIX}{}", file.file_name().ok_or("That is not a font file.")?.to_string_lossy());
    let mut dest = dir.join(&name);
    if std::fs::copy(file, &dest).is_err() {
        // Still held by a program that had it open: the new version goes beside it under a name of its own.
        let stem = file.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "Font".into());
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        dest = dir.join(format!("{PREFIX}{stem} {stamp}.{ext}"));
        std::fs::copy(file, &dest).map_err(|e| format!("The font could not be copied to the fonts folder ({e})."))?;
    }
    let text: Vec<u16> = dest.display().to_string().encode_utf16().chain(Some(0)).collect();
    let bytes = u32::try_from(text.len() * 2).map_err(|_| "The font's path is too long.".to_owned())?;
    // SAFETY: the data points at `bytes` bytes of a NUL-terminated UTF-16 string, as REG_SZ asks.
    unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, key, &value, REG_SZ.0, Some(text.as_ptr().cast()), bytes) }
        .ok()
        .map_err(|e| format!("Windows did not take the font ({e})."))?;
    // SAFETY: a NUL-terminated wide string that lives for the call.
    let added = unsafe { AddFontResourceW(&HSTRING::from(dest.display().to_string())) };
    if added == 0 {
        return Err("Windows could not read the font.".into());
    }
    // SAFETY: a broadcast with no pointers in it; it gives up on windows that do not answer within a second.
    unsafe { SendMessageTimeoutW(HWND_BROADCAST, WM_FONTCHANGE, WPARAM(0), LPARAM(0), SMTO_ABORTIFHUNG, 1000, None) };
    Ok(())
}
