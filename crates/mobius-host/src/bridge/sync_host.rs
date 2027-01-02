//! What sync (with drives and with a Mobius server) needs from the rest of Mobius.
use super::*;

/// The Browser's stores, which sync rounds carry through the workspace's `browser` folder (browser_sync.rs).
pub(super) struct BrowserPages {
    pub(super) history: Arc<Mutex<History>>,
    pub(super) bookmarks: Arc<Mutex<Bookmarks>>,
    pub(super) browser: Arc<OnceLock<Arc<Browser>>>,
    /// What the stores held as the round began: put back after it only if they still hold that.
    pub(super) started: Mutex<Option<(Vec<mobius_store::bookmarks::Bookmark>, Option<Vec<mobius_store::history::Entry>>)>>,
}

pub(super) struct SyncHost {
    /// What each finished turn still waiting for Keep changed, by the checkpoints around it.
    pub(super) ended_turns: Mutex<std::collections::HashMap<(String, String), Vec<String>>>,
    pub(super) browser_pages: BrowserPages,
    pub(super) data_dir: PathBuf,
    pub(super) drives: Arc<crate::apps::files::drives::Drives>,
    pub(super) contact_accounts: Arc<crate::apps::contacts::contact_accounts::ContactAccounts>,
    pub(super) turn_history: Arc<crate::assistant::turn_history::TurnHistory>,
    pub(super) emit: Emit,
    pub(super) changed_outside: crate::assistant::mcp_server::Changed,
    /// The bridge, once this computer runs agent jobs (`mobius-runner`): jobs start through it.
    pub(super) runner: Arc<std::sync::OnceLock<std::sync::Weak<Bridge>>>,
    pub(super) calendar_accounts: Arc<crate::apps::calendar::calendar_accounts::Accounts>,
    /// Messages' accounts, for the team's chat that each sync round keeps.
    pub(super) messages: Arc<crate::apps::messages::messages::Accounts>,
}

impl SyncHost {
    fn workspace(&self) -> mobius_workspace::files::Workspace {
        mobius_workspace::files::Workspace::new(self.data_dir.join("workspace"), self.data_dir.join("checkpoints"))
    }
}

impl crate::apps::files::sync_pairs::SyncHost for SyncHost {
    fn drive(&self, id: &str) -> Result<Box<dyn crate::apps::files::drives::Drive>, String> {
        // A CardDAV address book syncs like a drive folder.
        if id.starts_with(crate::apps::contacts::contact_accounts::PREFIX) {
            return self.contact_accounts.drive(id);
        }
        self.drives.open(id)
    }
    fn drive_name(&self, id: &str) -> Option<String> {
        if id.starts_with(crate::apps::contacts::contact_accounts::PREFIX) {
            return self.contact_accounts.name(id);
        }
        self.drives.name(id)
    }
    fn root(&self) -> Result<PathBuf, String> {
        let root = self.data_dir.join("workspace");
        std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
        Ok(root)
    }
    fn held(&self, folder: &str, since: u64) -> Result<std::collections::HashSet<String>, String> {
        let workspace = self.workspace();
        let waiting: Vec<crate::assistant::turn_history::Turn> = self.turn_history.waiting(since).into_iter().map(|(_, t)| t).collect();
        crate::apps::files::drive_sync::held_paths(&waiting, folder, &|t| match (&t.wrote, &t.end) {
            (Some(_), _) => hands::changes_of(&workspace, t).map(|c| c.files()),
            (None, Some(end)) => workspace.changed_between(&t.start, end),
            (None, None) => workspace.changed_since(&t.start),
        })
    }
    fn checkpoint(&self, reason: &str) -> Result<(), String> {
        self.workspace().mark(reason).map(|_| ())
    }
    fn changed(&self, pair: &crate::apps::files::sync_pairs::SyncPair, status: &crate::apps::files::sync_pairs::Status) {
        (self.emit)("mobius:drive-sync", json!({ "pair": pair.id, "status": status }));
    }
    fn brought_in(&self, paths: &[String]) {
        for path in paths {
            (self.changed_outside)(path);
        }
    }
}

impl crate::sync::server_sync::Host for SyncHost {
    fn root(&self) -> Result<PathBuf, String> {
        crate::apps::files::sync_pairs::SyncHost::root(self)
    }
    fn held(&self, folder: &str, since: u64) -> Result<std::collections::HashSet<String>, String> {
        crate::apps::files::sync_pairs::SyncHost::held(self, folder, since)
    }
    /// Reads what each waiting turn changed once, not once for each folder: a round runs at every save.
    fn held_everywhere(&self, since: u64) -> Result<std::collections::HashSet<String>, String> {
        let workspace = self.workspace();
        let waiting: Vec<crate::assistant::turn_history::Turn> = self.turn_history.waiting(since).into_iter().map(|(_, t)| t).collect();
        let mut ended = lock(&self.ended_turns);
        ended.retain(|(start, end), _| waiting.iter().any(|t| t.start == *start && t.end.as_ref() == Some(end)));
        let mut held = std::collections::HashSet::new();
        for turn in &waiting {
            let files = match (&turn.wrote, &turn.end) {
                (Some(_), _) => hands::changes_of(&workspace, turn)?.files(),
                // What a finished turn changed stays the same.
                (None, Some(end)) => {
                    let key = (turn.start.clone(), end.clone());
                    if !ended.contains_key(&key) {
                        ended.insert(key.clone(), workspace.changed_between(&turn.start, end)?);
                    }
                    ended[&key].clone()
                }
                (None, None) => workspace.changed_since(&turn.start)?,
            };
            held.extend(files.into_iter().map(|p| p.replace('\\', "/")).filter(|p| !turn.kept(p)));
        }
        Ok(held)
    }
    fn checkpoint(&self, reason: &str) -> Result<(), String> {
        crate::apps::files::sync_pairs::SyncHost::checkpoint(self, reason)
    }
    fn changed(&self, status: &Value) {
        (self.emit)("mobius:server-sync", status.clone());
    }
    fn brought_in(&self, paths: &[String]) {
        crate::apps::files::sync_pairs::SyncHost::brought_in(self, paths);
    }
    fn present(&self, presence: &Value) {
        (self.emit)("mobius:presence", presence.clone());
    }
    fn before_round(&self, root: &std::path::Path) {
        let p = &self.browser_pages;
        let bookmarks = lock(&p.bookmarks).list(usize::MAX);
        let history = { let h = lock(&p.history); h.enabled().then(|| h.list(usize::MAX)) };
        let tabs: Vec<(String, String)> = p.browser.get().map(|b| b.list().into_iter().map(|(_, url, title, _)| (url, title)).collect()).unwrap_or_default();
        let sync = crate::apps::browser::browser_sync::Sync::new(root, &self.data_dir);
        let device = crate::apps::browser::browser_sync::device_id(&self.data_dir);
        match sync.send(&bookmarks, history.as_deref(), &device, &crate::apps::browser::browser_sync::device_name(), &tabs, now_ms()) {
            Ok(()) => *lock(&p.started) = Some((bookmarks, history)),
            Err(e) => eprintln!("[sync] the Browser's pages weren't written for the round: {e}"),
        }
    }
    fn after_round(&self, root: &std::path::Path) {
        let p = &self.browser_pages;
        let Some((bookmarks_then, history_then)) = lock(&p.started).take() else { return };
        let sync = crate::apps::browser::browser_sync::Sync::new(root, &self.data_dir);
        let Ok((bookmarks, history)) = sync.take(&bookmarks_then, history_then.as_deref()) else { return };
        // A store changed while the round ran keeps its change; the next round sends it and brings the rest.
        {
            let mut store = lock(&p.bookmarks);
            if store.list(usize::MAX) == bookmarks_then && store.replace(&bookmarks) {
                (self.emit)("mobius:bookmarks-changed", Value::Null);
            }
        }
        if let (Some(history), Some(then)) = (history, history_then) {
            let mut store = lock(&p.history);
            if store.list(usize::MAX) == then && store.replace(&history) {
                (self.emit)("mobius:history-changed", Value::Null);
            }
        }
    }
    /// Busy times from every calendar the person has here, the ones mirrored from their accounts too.
    fn busy_times(&self, name: &str, account: &str) -> Option<String> {
        let calendar = mobius_workspace::calendar::Calendar::new(self.data_dir.join("workspace"), self.data_dir.join("checkpoints"));
        calendar.set_mirrors(self.calendar_accounts.mirrors(&calendar.local_calendars()));
        calendar.busy_ics(name, account, crate::sync::server_sync::BUSY_DAYS, chrono::Local::now().date_naive()).ok()
    }
    fn team_chat(&self, chat: &crate::apps::messages::team_chat::TeamChat) -> Result<Option<String>, String> {
        self.messages.team_chat(chat)
    }
    fn left_team_chat(&self, user: &str) {
        self.messages.leave_team_chat(user);
    }
    fn start_job(&self, id: &str, job: &mobius_sync::job::Job) -> Result<Option<String>, String> {
        let bridge = self.runner.get().and_then(std::sync::Weak::upgrade).ok_or("This computer doesn't run jobs.")?;
        bridge.start_job(id, job)
    }
    fn undo_job(&self, job: &mobius_sync::job::Job) -> Result<(), String> {
        let checkpoint = job.checkpoint.as_deref().ok_or("nothing was kept from before it")?;
        if job.changed.is_empty() {
            return Ok(());
        }
        let workspace = self.workspace();
        // Only what the job left, as it left it: what came after it stays.
        let Some(turn) = self.turn_history.from(checkpoint).filter(|t| t.wrote.is_some()) else {
            return workspace.restore_paths(checkpoint, &job.changed);
        };
        let changes = hands::changes_of(&workspace, &turn)?;
        let mut moves = going_back::moves_of(&workspace, &turn, &changes);
        if let Some(bridge) = self.runner.get().and_then(std::sync::Weak::upgrade) {
            moves = bridge.went_on(moves, &turn.start);
        }
        let done = going_back::put_back(&workspace, &changes.wrote, &moves, &changes.moved, &|_| true)?;
        if done.back.is_empty() && !done.kept.is_empty() {
            return Err(done.said.unwrap_or_else(|| "what it changed was changed again since".into()));
        }
        Ok(())
    }
}
