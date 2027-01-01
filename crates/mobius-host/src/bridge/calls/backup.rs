//! Calls about backing up everything and going back to a backup (`mobius_save::backup`), and the nights it runs.
use super::super::*;
use chrono::{Datelike as _, TimeZone as _, Timelike as _};
use mobius_save::backup;

/// In the data folder: how the last one went, for when the drive is not connected.
const STATE: &str = "backup.json";
/// When a night's backup is due: after the computer's own updates, before anyone is up.
const AT: (u32, u32) = (2, 10);
/// Without a backup for so long, the window says so.
const LATE: i64 = 7 * 86_400_000;

/// Whether one is due: the last night it should have run is later than the last one made.
fn due(when: &str, last: i64, now: &chrono::DateTime<chrono::Local>) -> bool {
    let Some(tonight) = now.date_naive().and_hms_opt(AT.0, AT.1, 0).and_then(|t| chrono::Local.from_local_datetime(&t).earliest()) else { return false };
    let night = if (now.hour(), now.minute()) >= AT { tonight } else { tonight - chrono::Duration::days(1) };
    let days = match when {
        "night" => 0,
        "week" => i64::from(night.weekday().num_days_from_sunday()),
        _ => return false,
    };
    last < (night - chrono::Duration::days(days)).timestamp_millis()
}

/// A database copied whole while it is open, with what its journal holds.
fn copy_db(from: &Path, to: &Path) -> std::io::Result<()> {
    let failed = |e: rusqlite::Error| std::io::Error::other(e.to_string());
    let db = rusqlite::Connection::open_with_flags(from, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX).map_err(failed)?;
    db.busy_timeout(Duration::from_secs(20)).map_err(failed)?;
    db.execute("VACUUM INTO ?1", [to.to_string_lossy()]).map_err(failed)?;
    Ok(())
}

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

impl Bridge {
    pub(in crate::bridge) fn backup_calls(&self, method: &str, args: &[Value]) -> Out {
        let text = |i: usize| args.get(i).and_then(Value::as_str);
        let refused = |message: String| json!({ "ok": false, "message": message });
        match method {
            "state" => Ok(self.backup_state()),
            // Where it is kept, from the system's folder picker (the end-to-end tests name theirs instead).
            "choose" => {
                let Some(place) = self.pick_backup_place() else { return Ok(self.backup_state()) };
                let when = match lock(&self.preferences).get()["backupWhen"].as_str() { Some("week") => "week", _ => "night" };
                self.call("preferences", "set", &[json!({ "backupTo": place.to_string_lossy(), "backupWhen": when })])?;
                self.back_up_now();
                Ok(self.backup_state())
            }
            "now" => {
                self.back_up_now();
                Ok(self.backup_state())
            }
            "list" => Ok(self.backup_place().map_or_else(|| json!([]), |root| self.backups_in(&root))),
            // A backup made on another computer, or one in a folder that was moved.
            "look" => {
                let Some(place) = self.pick_backup_place() else { return Ok(Value::Null) };
                let found: Vec<Value> = backup::roots(&place).iter().flat_map(|root| self.backups_in(root).as_array().cloned().unwrap_or_default()).collect();
                Ok(if found.is_empty() { refused(format!("There is no Mobius backup in {}.", place.display())) } else { json!({ "ok": true, "backups": found }) })
            }
            // What is here now is backed up first, so the person can come back to it. The window starts Mobius again.
            "goBack" => {
                let (Some(root), Some(id)) = (text(0).map(PathBuf::from), text(1)) else { return Ok(refused("Which backup?".into())) };
                let about = match backup::check(&root, id) { Ok(a) => a, Err(e) => return Ok(refused(e)) };
                if newer(&about.version, &self.version_now()) {
                    return Ok(refused(format!("This backup was made by Mobius {}, which is newer. Update Mobius first.", about.version)));
                }
                if self.backup_place().is_some_and(|mine| mine == root)
                    && let Err(e) = self.back_up()
                {
                    return Ok(refused(format!("What is here now could not be backed up first, so nothing was changed. {e}")));
                }
                Ok(match backup::ask(&self.data_dir, &root, id) {
                    Ok(_) => json!({ "ok": true }),
                    Err(e) => refused(e),
                })
            }
            "open" => {
                let Some(root) = text(0).map(PathBuf::from).or_else(|| self.backup_place()).filter(|r| r.is_dir()) else { return Ok(refused("The drive with the backup is not connected.".into())) };
                if let Some(d) = self.dialogs.get() { d.open_path(&root) }
                Ok(json!({ "ok": true }))
            }
            // What the last going back did, told once.
            "went" => Ok(backup::went(&self.data_dir).unwrap_or(Value::Null)),
            _ => not_listed("backup", method),
        }
    }

    fn pick_backup_place(&self) -> Option<PathBuf> {
        let named = std::env::var_os("MOBIUS_TEST_BACKUP_FOLDER").filter(|_| std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1")).map(PathBuf::from);
        named.or_else(|| self.dialogs.get().and_then(|d| d.pick_folder()))
    }

    /// Where this computer's backups are kept, once a place is chosen.
    fn backup_place(&self) -> Option<PathBuf> {
        let place = lock(&self.preferences).get()["backupTo"].as_str().filter(|p| !p.is_empty()).map(PathBuf::from)?;
        let mut name = mobius_browser::browser_sync::device_name();
        // Each profile has its own.
        if self.data_dir.parent().and_then(Path::file_name).is_some_and(|n| n == "profiles") {
            name = format!("{name} - {}", self.data_dir.file_name().unwrap_or_default().to_string_lossy());
        }
        Some(backup::root(&place, &name))
    }

    fn backups_in(&self, root: &Path) -> Value {
        let computer = root.file_name().unwrap_or_default().to_string_lossy().into_owned();
        backup::all(root).into_iter().map(|b| { let mut v = json!(b); v["root"] = json!(root); v["computer"] = json!(computer); v }).collect()
    }

    fn version_now(&self) -> String {
        mobius_save::read_text(&self.data_dir.join("last-version")).map_or_else(|| env!("CARGO_PKG_VERSION").to_owned(), |v| v.trim().to_owned())
    }

    fn backup_state(&self) -> Value {
        let kept: Value = mobius_save::read_json(&self.data_dir.join(STATE)).unwrap_or_else(|| json!({}));
        let (to, when) = { let p = lock(&self.preferences).get(); (p["backupTo"].as_str().unwrap_or_default().to_owned(), p["backupWhen"].as_str().unwrap_or_default().to_owned()) };
        let root = self.backup_place();
        let last = kept["made"].as_i64().or(kept["since"].as_i64()).unwrap_or_default();
        json!({
            "to": to, "root": root, "there": Path::new(&to).is_dir(), "running": self.backing_up.load(std::sync::atomic::Ordering::Relaxed),
            "made": kept["made"], "files": kept["files"], "bytes": kept["bytes"], "missed": kept["missed"], "error": kept["error"],
            "late": !to.is_empty() && !when.is_empty() && last > 0 && now_ms() - last > LATE,
        })
    }

    /// On a thread of its own; the window hears `mobius:backup-changed` when it starts and when it is done.
    fn back_up_now(&self) {
        let Some(bridge) = self.me.get().and_then(std::sync::Weak::upgrade) else { return };
        let _ = std::thread::Builder::new().name("mobius-backup".into()).spawn(move || { let _ = bridge.back_up(); });
    }

    fn back_up(&self) -> Result<(), String> {
        let (Some(root), to) = (self.backup_place(), lock(&self.preferences).get()["backupTo"].as_str().unwrap_or_default().to_owned()) else { return Err("Choose where to keep it first.".into()) };
        if self.backing_up.swap(true, std::sync::atomic::Ordering::AcqRel) {
            return Err("A backup is being made now. Try again when it is done.".into());
        }
        (self.emit)("mobius:backup-changed", Value::Null);
        let done = if Path::new(&to).is_dir() { backup::save(&self.data_dir, &root, &self.version_now(), &copy_db).map_err(|e| said(&e)) } else { Err(format!("{to} is not connected.")) };
        let file = self.data_dir.join(STATE);
        let mut kept: Value = mobius_save::read_json(&file).unwrap_or_else(|| json!({ "since": now_ms() }));
        match &done {
            Ok(b) => kept = json!({ "made": b.made, "files": b.files, "bytes": b.bytes, "missed": b.missed.len() }),
            Err(e) => {
                eprintln!("[mobius] no backup was made: {e}");
                kept["error"] = json!(e);
            }
        }
        mobius_save::keep(&file, &kept);
        self.backing_up.store(false, std::sync::atomic::Ordering::Release);
        (self.emit)("mobius:backup-changed", Value::Null);
        done.map(|_| ())
    }

    /// Looks every ten minutes whether the night's backup was made. A night the computer was off is made up for the next
    /// time it is on, and a drive that was out is tried again until it is there.
    pub fn start_backups(self: &Arc<Self>) {
        self.look_at_month();
        let weak = Arc::downgrade(self);
        let _ = std::thread::Builder::new().name("mobius-backups".into()).spawn(move || {
            loop {
                // Not in the first minutes: Mobius starts quickly, and the disk is busy.
                std::thread::sleep(Duration::from_secs(600));
                let Some(bridge) = weak.upgrade() else { return };
                bridge.look_at_month();
                let (when, to) = { let p = lock(&bridge.preferences).get(); (p["backupWhen"].as_str().unwrap_or_default().to_owned(), p["backupTo"].as_str().unwrap_or_default().to_owned()) };
                let last = mobius_save::read_json::<Value>(&bridge.data_dir.join(STATE)).and_then(|k| k["made"].as_i64()).unwrap_or_default();
                if !to.is_empty() && due(&when, last, &chrono::Local::now()) {
                    let _ = bridge.back_up();
                }
            }
        });
    }
}

/// What went wrong, for a person.
fn said(e: &std::io::Error) -> String {
    match e.kind() {
        std::io::ErrorKind::StorageFull | std::io::ErrorKind::QuotaExceeded => "The drive is full.".into(),
        std::io::ErrorKind::PermissionDenied | std::io::ErrorKind::ReadOnlyFilesystem => "Mobius may not write there.".into(),
        _ => e.to_string(),
    }
}

/// Whether version `a` comes after `b`.
fn newer(a: &str, b: &str) -> bool {
    let parts = |v: &str| v.split(['.', '-', '+']).map_while(|p| p.parse::<u64>().ok()).collect::<Vec<_>>();
    parts(a) > parts(b)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_night_that_was_missed_is_made_up_for() {
        let at = |d: u32, h: u32, m: u32| chrono::Local.with_ymd_and_hms(2027, 1, d, h, m, 0).unwrap();
        let ms = |t: chrono::DateTime<chrono::Local>| t.timestamp_millis();
        // Friday the 1st. Made tonight: not again until tomorrow night.
        assert!(!due("night", ms(at(8, 2, 12)), &at(8, 23, 0)));
        assert!(!due("night", ms(at(8, 2, 12)), &at(9, 2, 0)));
        assert!(due("night", ms(at(8, 2, 12)), &at(9, 2, 10)));
        // Off for two nights: as soon as it is on.
        assert!(due("night", ms(at(8, 2, 12)), &at(10, 14, 0)));
        // Every week: Sunday's night.
        assert!(!due("week", ms(at(3, 2, 12)), &at(9, 23, 0)));
        assert!(due("week", ms(at(3, 2, 12)), &at(10, 2, 10)));
        assert!(!due("", 0, &at(10, 2, 10)));
    }

    #[test]
    fn a_backup_of_a_newer_mobius_is_known() {
        assert!(newer("0.1.100", "0.1.72") && newer("1.0.0", "0.9.9") && !newer("0.1.72", "0.1.72") && !newer("0.1.9", "0.1.72"));
    }

    #[test]
    fn an_open_database_is_copied_with_what_its_journal_holds() {
        let dir = tempfile::tempdir().unwrap();
        let db = rusqlite::Connection::open(dir.path().join("a.db")).unwrap();
        db.execute_batch("PRAGMA journal_mode=WAL; CREATE TABLE t (x); INSERT INTO t VALUES (7);").unwrap();
        copy_db(&dir.path().join("a.db"), &dir.path().join("b.db")).unwrap();
        let copied: i64 = rusqlite::Connection::open(dir.path().join("b.db")).unwrap().query_row("SELECT x FROM t", [], |r| r.get(0)).unwrap();
        assert_eq!(copied, 7);
    }
}
