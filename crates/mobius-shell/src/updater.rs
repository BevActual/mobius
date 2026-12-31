//! Software Update: checks on start and every few hours, downloads quietly, then the window says "restart to install".
//! The rules are in `mobius_host::updates`, and looking, bringing it here and checking its signature in
//! `crate::update_feed`; this says when, and tells the window.
//!
//! Off in development builds, in tests and when MOBIUS_NO_UPDATES is set: the Settings page says so. A test that names a
//! feed of its own (MOBIUS_UPDATE_FEED) has them on, all but starting the installer.

use std::sync::Mutex;
use std::time::Duration;

use mobius_host::updates::{CHECK_EVERY_SECS, Event, State};
use serde_json::Value;
use crate::native::App;

#[cfg(windows)]
use crate::update_feed::Newer;
use crate::{background, update_feed};

pub struct Updates {
    state: Mutex<State>,
    /// The downloaded version, checked against the signature, kept until it is installed.
    ready: Mutex<Option<update_feed::Installer>>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Why updates are off in this build, if they are.
fn off_because(test_mode: bool) -> Option<&'static str> {
    if test_mode && update_feed::address(test_mode) != update_feed::FEED {
        None
    } else if cfg!(debug_assertions) {
        Some("Updates are off in development builds.")
    } else if test_mode {
        Some("Updates are off while Mobius is being tested.")
    } else if std::env::var_os("MOBIUS_NO_UPDATES").is_some() {
        Some("Updates are turned off on this computer.")
    } else {
        None
    }
}

/// How long the feed may take to answer. The download then takes as long as it takes.
const ANSWER_WITHIN: Duration = Duration::from_secs(30);

fn test_mode() -> bool {
    std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1")
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(0))
}

impl Updates {
    pub fn new(test_mode: bool) -> Updates {
        let state = off_because(test_mode).map_or(State::Idle, |why| State::Off { why: why.to_owned() });
        Updates { state: Mutex::new(state), ready: Mutex::new(None) }
    }

    pub fn snapshot(&self) -> Value {
        lock(&self.state).to_json(crate::native::VERSION)
    }

    fn apply(&self, app: &App, event: &Event) {
        let next = lock(&self.state).next(event);
        *lock(&self.state) = next;
        let _ = app.emit("mobius:updates", self.snapshot());
        // With the window closed Mobius keeps running in the tray, so quitting may be days away: the tray's menu
        // offers the restart too.
        if matches!(event, Event::Downloaded | Event::Spoiled { .. }) {
            crate::tray::refresh(app);
        }
    }

    /// A downloaded update is waiting to be installed.
    pub fn is_ready(&self) -> bool {
        lock(&self.ready).is_some()
    }

    /// Look for a newer version and download it, unless one is being checked, downloaded or already waiting.
    pub async fn check(&self, app: &App) {
        if !lock(&self.state).may_check() {
            return;
        }
        self.apply(app, &Event::CheckStarted);
        let (this, current) = (app.clone(), crate::native::VERSION.to_owned());
        // It asks and waits for the network, and then the disk, all the way: on a thread of its own.
        let _ = background::spawn_blocking(move || {
            let Some(updates) = this.kept::<Updates>() else { return };
            let newer = match update_feed::look(&update_feed::address(test_mode()), &current, ANSWER_WITHIN) {
                Ok(Some(newer)) => newer,
                Ok(None) => return updates.apply(&this, &Event::NothingNew { at_ms: now_ms() }),
                Err(error) => return updates.apply(&this, &Event::Failed { error }),
            };
            updates.apply(&this, &Event::Found { version: newer.version.clone() });
            let mut told = 0;
            let here = newer.download(&update_feed::waiting_place(test_mode()), update_feed::KEY, |downloaded, total| {
                // Once for each hundredth, or each megabyte when nobody knows how many there are.
                let step = total.map_or(downloaded >> 20, |total| downloaded.saturating_mul(100) / total.max(1));
                if step != told {
                    told = step;
                    updates.apply(&this, &Event::Progress { downloaded, total });
                }
            });
            match here {
                Ok(installer) => {
                    *lock(&updates.ready) = Some(installer);
                    updates.apply(&this, &Event::Downloaded);
                }
                Err(error) => updates.apply(&this, &Event::Failed { error }),
            }
        })
        .await;
    }

    /// Installs the downloaded version, which ends this Mobius and starts the new one. An answer means it did not.
    pub fn install_and_restart(&self, app: &App) -> Value {
        let mut ready = lock(&self.ready);
        let Some(installer) = ready.take() else {
            return serde_json::json!({ "ok": false, "error": "No update is waiting." });
        };
        match installer.start(update_feed::KEY) {
            Ok(()) => std::process::exit(0),
            Err(error) => {
                if installer.is_whole(update_feed::KEY) {
                    // Still there to be tried again.
                    *ready = Some(installer);
                    drop(ready);
                    self.apply(app, &Event::NotStarted { error: error.clone() });
                } else {
                    // It never will be, so it is brought anew at once.
                    drop(ready);
                    installer.discard();
                    self.apply(app, &Event::Spoiled { error: error.clone() });
                    let app = app.clone();
                    background::spawn(async move {
                        if let Some(updates) = app.kept::<Updates>() {
                            updates.check(&app).await;
                        }
                    });
                }
                serde_json::json!({ "ok": false, "error": error })
            }
        }
    }

    /// At quit: installs the downloaded version, if the person chose to have updates installed by themselves. The rest
    /// of quitting goes on; the installer waits for it.
    pub fn install_on_quit(&self, auto_install: bool) {
        if !lock(&self.state).install_on_quit(auto_install) {
            return;
        }
        if let Some(installer) = lock(&self.ready).take()
            && let Err(e) = installer.start(update_feed::KEY)
        {
            eprintln!("[updates] {} not installed: {e}", installer.version());
        }
    }
}

/// A newer version, looked for now, for when Mobius can't open its window (`chromium_start`). None when updates are off,
/// when there is none, and when the answer takes too long: the person is waiting for the message.
#[cfg(windows)]
pub fn newer(current: &str) -> Option<Newer> {
    if off_because(test_mode()).is_some() {
        return None;
    }
    update_feed::look(&update_feed::address(test_mode()), current, Duration::from_secs(10)).inspect_err(|e| eprintln!("[updates] could not check: {e}")).ok().flatten()
}

/// Start checking: now, and every few hours while Mobius is open.
pub fn start(app: &App) {
    // An installer that has done its work, or that was never used.
    let _ = std::fs::remove_dir_all(update_feed::waiting_place(test_mode()));
    let handle = app.clone();
    background::spawn(async move {
        // A moment after start, so the first check does not slow the window coming up.
        tokio::time::sleep(Duration::from_secs(20)).await;
        loop {
            if let Some(updates) = handle.kept::<Updates>() {
                updates.check(&handle).await;
            }
            tokio::time::sleep(Duration::from_secs(CHECK_EVERY_SECS)).await;
        }
    });
}

/// The window's Software Update calls.
pub async fn call(app: &App, method: &str) -> Result<Value, Value> {
    let Some(updates) = app.kept::<Updates>() else {
        return Err(serde_json::json!({ "kind": "not_available", "message": "Updates are not available." }));
    };
    match method {
        "get" => Ok(updates.snapshot()),
        "check" => {
            updates.check(app).await;
            Ok(updates.snapshot())
        }
        "restart" => Ok(updates.install_and_restart(app)),
        _ => Err(serde_json::json!({ "kind": "not_available", "message": "Not an updates call." })),
    }
}
