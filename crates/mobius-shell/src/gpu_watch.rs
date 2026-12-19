//! Whether web tabs draw with the GPU, and turning it off by itself when Chromium's GPU process keeps crashing.
//!
//! GPU drawing is what lets Chromium decode H.264 through Windows (docs/design/mp4-export.md), but on some drivers the
//! GPU process dies over and over and pages then never paint. So once Mobius ships its own Chromium build, GPU drawing
//! is on by default and watched: when the GPU process starts again and again in a short time, a marker file in the
//! profile turns it off from the next start on. MOBIUS_CEF_GPU=1 forces it on, =0 forces it off.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

/// On since Mobius's own Chromium build ships (release.yml, CEF_CUSTOM_URL): it decodes H.264/AAC through the
/// system's decoders, which need the GPU process, so web pages' MP4s play. A machine whose GPU process keeps
/// crashing still falls back to drawing without it (`MARKER`).
pub const GPU_BY_DEFAULT: bool = true;
/// The file in the profile folder that turns GPU drawing off after it kept crashing. Deleting it tries again.
pub const MARKER: &str = "gpu-off";
/// GPU process starts after the first one, within `WINDOW`, that count as "keeps crashing".
pub const RESTARTS: usize = 3;
pub const WINDOW: Duration = Duration::from_secs(120);

/// What this start chose, once Chromium has started: the window asks (`ui_engine::describe`), since without the GPU
/// Chromium says it plays H.264 but shows no picture.
static DRAWING: OnceLock<bool> = OnceLock::new();

/// Notes what this start chose (the first call wins: Chromium starts once).
pub fn record(gpu: bool) {
    let _ = DRAWING.set(gpu);
}

/// Whether Chromium draws with the GPU this start; None before it has started (or with the web view only).
pub fn drawing() -> Option<bool> {
    DRAWING.get().copied()
}

/// Whether this start draws with the GPU, from MOBIUS_CEF_GPU and the marker in the profile at `cache`.
pub fn use_gpu(env: Option<&str>, cache: &Path, by_default: bool) -> bool {
    match env {
        Some("1") => true,
        Some("0") => false,
        _ => by_default && !cache.join(MARKER).exists(),
    }
}

/// Counts GPU process starts; writes the marker when they come too fast.
pub struct Watch {
    marker: Option<PathBuf>,
    starts: Mutex<VecDeque<Instant>>,
}

impl Watch {
    /// `watching` is false when the GPU is off anyway, or forced on with MOBIUS_CEF_GPU=1 (then a crash is the tester's
    /// to see, not ours to hide).
    pub fn new(cache: &Path, watching: bool) -> Watch {
        Watch { marker: watching.then(|| cache.join(MARKER)), starts: Mutex::new(VecDeque::new()) }
    }

    /// Called as each GPU process starts. True when this start made it give up on the GPU (once).
    pub fn gpu_started(&self, now: Instant) -> bool {
        let Some(marker) = &self.marker else { return false };
        let mut starts = self.starts.lock().unwrap_or_else(|e| e.into_inner());
        starts.push_back(now);
        while starts.front().is_some_and(|&t| now.duration_since(t) > WINDOW) {
            starts.pop_front();
        }
        if starts.len() != RESTARTS + 1 || marker.exists() {
            return false;
        }
        let note = "Chromium's GPU process kept crashing, so web tabs draw in software from the next start. Delete this file to try the GPU again.\n";
        std::fs::write(marker, note).is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mobius-gpu-watch-{}-{:?}", std::process::id(), std::thread::current().id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn environment_wins_then_marker_then_default() {
        let dir = folder();
        assert!(use_gpu(Some("1"), &dir, false));
        assert!(!use_gpu(Some("0"), &dir, true));
        assert!(use_gpu(None, &dir, true));
        assert!(!use_gpu(None, &dir, false));
        std::fs::write(dir.join(MARKER), "x").unwrap();
        assert!(!use_gpu(None, &dir, true));
        assert!(use_gpu(Some("1"), &dir, true));
    }

    #[test]
    fn gives_up_after_quick_restarts_only() {
        let dir = folder();
        let watch = Watch::new(&dir, true);
        let t = Instant::now();
        // Restarts spread out over time are fine.
        for i in 0..6 {
            assert!(!watch.gpu_started(t + WINDOW * i + Duration::from_secs(1)));
        }
        assert!(!dir.join(MARKER).exists());
        // Four starts within two minutes are not.
        let later = t + WINDOW * 10;
        for i in 0..RESTARTS as u32 {
            assert!(!watch.gpu_started(later + Duration::from_secs(i.into())));
        }
        assert!(watch.gpu_started(later + Duration::from_secs(10)));
        assert!(dir.join(MARKER).exists());
        assert!(!use_gpu(None, &dir, true));
        // Said once.
        assert!(!watch.gpu_started(later + Duration::from_secs(11)));
    }

    #[test]
    fn not_watching_writes_nothing() {
        let dir = folder();
        let watch = Watch::new(&dir, false);
        let t = Instant::now();
        for i in 0..10 {
            assert!(!watch.gpu_started(t + Duration::from_millis(i)));
        }
        assert!(!dir.join(MARKER).exists());
    }

    #[test]
    fn what_this_start_chose_is_kept_and_the_first_choice_wins() {
        record(false);
        record(true);
        assert_eq!(drawing(), Some(false));
    }
}
