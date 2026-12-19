//! Whether Chromium itself can start here. A part of it missing or damaged (its ICU data, say) ends the whole program
//! the moment it starts, with nothing to catch: Mobius then closed again each time, also when only a Browser tab needed
//! Chromium. So each start is counted in a file until Chromium says it is up, and after `TRIES` in a row that never
//! did, the Browser's tabs use the system web view. Another version of Mobius tries again (an update brings Chromium's
//! files anew), and so does choosing Chromium in Settings, which deletes the file.

use std::path::Path;

/// In Chromium's folder in the profile: how many starts in a row never got ready, and the version of Mobius they were.
pub const FILE: &str = "mobius-starts";
/// Starts in a row that never got ready before the tabs use the system web view.
pub const TRIES: u32 = 3;

fn read(folder: &Path) -> (u32, String) {
    let text = std::fs::read_to_string(folder.join(FILE)).unwrap_or_default();
    let (count, version) = text.trim().split_once(' ').unwrap_or(("0", ""));
    (count.parse().unwrap_or(0), version.to_owned())
}

/// Whether Chromium kept ending this version of Mobius as it started.
pub fn keeps_failing(folder: &Path, version: &str) -> bool {
    let (count, of) = read(folder);
    count >= TRIES && of == version
}

/// Chromium is about to start.
pub fn starting(folder: &Path, version: &str) {
    let (count, of) = read(folder);
    let count = if of == version { count + 1 } else { 1 };
    let _ = std::fs::write(folder.join(FILE), format!("{count} {version}"));
}

/// Chromium is up, or said itself that it could not start: the program did not end over it.
pub fn settled(folder: &Path) {
    let _ = std::fs::remove_file(folder.join(FILE));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn three_starts_that_never_got_ready_stop_it_until_another_version() {
        let dir = tempfile::tempdir().unwrap();
        for _ in 0..TRIES {
            assert!(!keeps_failing(dir.path(), "0.1.38"));
            starting(dir.path(), "0.1.38");
        }
        assert!(keeps_failing(dir.path(), "0.1.38"));
        assert!(!keeps_failing(dir.path(), "0.1.39"));
        starting(dir.path(), "0.1.39");
        assert!(!keeps_failing(dir.path(), "0.1.39"));
    }

    #[test]
    fn a_start_that_got_ready_does_not_count() {
        let dir = tempfile::tempdir().unwrap();
        for _ in 0..TRIES * 2 {
            starting(dir.path(), "0.1.38");
            settled(dir.path());
        }
        assert!(!keeps_failing(dir.path(), "0.1.38"));
    }

    #[test]
    fn choosing_chromium_again_tries_again() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("chromium");
        std::fs::create_dir_all(&folder).unwrap();
        for _ in 0..TRIES {
            starting(&folder, "0.1.38");
        }
        crate::ui_engine::set_choice(dir.path(), crate::ui_engine::Engine::Chromium).unwrap();
        assert!(!keeps_failing(&folder, "0.1.38"));
    }
}
