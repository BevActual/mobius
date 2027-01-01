//! Locking Mobius when the person is away (Settings, Privacy): what it shows is covered until the computer's own way of
//! telling who someone is says yes. It keeps people from looking, it is no encryption, and what Mobius works on goes on.
use super::super::*;
use std::sync::atomic::Ordering;

/// What the computer said when asked who this is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Who {
    Them,
    Refused,
    /// There is nothing to ask any more (it was turned off). Taking it away needs the computer's password, so this opens:
    /// otherwise the person could never come back in.
    NotSetUp,
    /// It could not ask now.
    Busy,
}

/// In the data folder while Mobius is locked, so closing it and opening it again is no way in.
const LOCKED: &str = "locked";

/// Whether to lock: nobody has touched the computer for so long, and it is not showing a film or a call.
fn is_away(after: u64, idle: Duration, watching: bool) -> bool {
    after > 0 && !watching && idle >= Duration::from_secs(after * 60)
}

/// What a test says about the person, in the file its settings name: `{"idle": seconds, "watching": bool, "who": "them"}`.
fn pretend() -> Option<Value> {
    std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1").then(|| std::env::var_os("MOBIUS_TEST_AWAY")).flatten().and_then(|at| mobius_save::read_json(Path::new(&at)))
}

impl Bridge {
    pub(in crate::bridge) fn is_locked(&self) -> bool {
        self.locked.load(Ordering::SeqCst)
    }

    /// Whether this computer can tell who someone is, which opening again needs.
    fn can_ask_who(&self) -> bool {
        pretend().map_or_else(|| self.dialogs.get().is_some_and(|d| d.can_ask_who()), |p| p["who"] != "not-set-up")
    }

    fn ask_who(&self) -> Who {
        match pretend() {
            Some(p) => match p["who"].as_str() { Some("them") => Who::Them, Some("not-set-up") => Who::NotSetUp, Some("busy") => Who::Busy, _ => Who::Refused },
            None => self.dialogs.get().map_or(Who::NotSetUp, |d| d.ask_who("Open Mobius")),
        }
    }

    fn set_locked(&self, on: bool) {
        if self.locked.swap(on, Ordering::SeqCst) == on {
            return;
        }
        let kept = self.data_dir.join(LOCKED);
        let _ = if on { mobius_save::whole(&kept, "") } else { std::fs::remove_file(&kept) };
        // Web pages are drawn over the window, so they are taken away first and come back where they were.
        if let Some(b) = self.browser.get() {
            b.cover(on);
        }
        (self.emit)("mobius:lock-changed", json!(on));
    }

    pub(in crate::bridge) fn lock_calls(&self, method: &str) -> Out {
        match method {
            "state" => Ok(json!({ "locked": self.is_locked(), "can": self.can_ask_who() })),
            "now" => {
                let can = self.can_ask_who();
                if can {
                    self.set_locked(true);
                }
                Ok(json!({ "ok": can }))
            }
            "open" => {
                let who = if self.is_locked() { self.ask_who() } else { Who::Them };
                if matches!(who, Who::Them | Who::NotSetUp) {
                    self.set_locked(false);
                }
                Ok(json!({ "open": !self.is_locked(), "busy": who == Who::Busy }))
            }
            _ => not_listed("lock", method),
        }
    }

    /// Locked as it was when Mobius was closed, then looks every few seconds whether the person is still there.
    pub fn start_lock(self: &Arc<Self>) {
        if self.data_dir.join(LOCKED).exists() {
            self.set_locked(true);
        }
        let weak = Arc::downgrade(self);
        let every = Duration::from_millis(if pretend().is_some() { 200 } else { 10_000 });
        let _ = std::thread::Builder::new().name("mobius-lock".into()).spawn(move || {
            loop {
                std::thread::sleep(every);
                let Some(bridge) = weak.upgrade() else { return };
                let after = bridge.preference("lockAfter").as_u64().unwrap_or(0);
                if after == 0 || bridge.is_locked() {
                    continue;
                }
                let (idle, watching) = match pretend() {
                    Some(p) => (Duration::from_secs(p["idle"].as_u64().unwrap_or(0)), p["watching"] == true),
                    None => bridge.dialogs.get().map_or((Duration::ZERO, false), |d| (d.idle(), d.is_watching())),
                };
                if is_away(after, idle, watching) && bridge.can_ask_who() {
                    bridge.set_locked(true);
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_locks_after_the_minutes_chosen_and_not_during_a_film() {
        let minutes = |n: u64| Duration::from_secs(n * 60);
        assert!(!is_away(0, minutes(600), false), "off");
        assert!(!is_away(15, minutes(14), false));
        assert!(is_away(15, minutes(15), false));
        assert!(!is_away(15, minutes(90), true), "a film or a call");
    }
}
