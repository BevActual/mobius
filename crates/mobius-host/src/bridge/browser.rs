//! The Browser: tabs and pages, downloads, history and bookmarks, what sites ask for, and importing from another browser.
use super::*;

impl Bridge {
    /// Where downloads are saved when the person chose no folder of their own (Settings › Browser › Downloads). Until
    /// this is called they go to a folder inside the data folder.
    pub fn set_downloads_dir(&self, dir: PathBuf) {
        let chosen = lock(&self.browser_settings).download_dir();
        *lock(&self.downloads) = Downloads::new(chosen.unwrap_or_else(|| dir.clone()));
        *lock(&self.default_downloads_dir) = Some(dir);
    }

    pub(super) fn apply_download_dir(&self) {
        let chosen = lock(&self.browser_settings).download_dir();
        if let Some(dir) = chosen.or_else(|| lock(&self.default_downloads_dir).clone()) {
            lock(&self.downloads).set_dir(dir);
        }
    }

    /// The Browser's settings as they are now.
    pub fn browser_settings(&self) -> crate::apps::browser::browser_settings::BrowserSettings {
        lock(&self.browser_settings).clone()
    }

    /// Changes the settings, one change at a time (two at once each keep what the other changed), applies them everywhere
    /// they matter, and tells the windows.
    pub(super) fn change_browser_settings(&self, change: impl FnOnce(crate::apps::browser::browser_settings::BrowserSettings) -> Result<crate::apps::browser::browser_settings::BrowserSettings, String>) -> Result<Value, String> {
        let _turn = lock(&self.browser_settings_turn);
        let next = change(self.browser_settings())?;
        next.save(&self.browser_settings_file);
        *lock(&self.browser_settings) = next.clone();
        self.apply_download_dir();
        self.ad_block.set(next.block_ads, &next.ads_allowed_on);
        if let Some(hooks) = self.browser_hooks.get() {
            (hooks.apply)(next.chromium_prefs());
        }
        (self.emit)("mobius:browser-settings-changed", json!(next));
        Ok(json!(next))
    }

    /// Whether adverts and trackers are blocked at all: asked before anything about a request is worked out.
    pub fn blocks_ads(&self) -> bool {
        self.ad_block.is_on()
    }

    /// Whether the page open in `tab` may not load `url`: an advert or a tracker, while the person has them blocked. The
    /// page engine asks on the thread requests start on, so this never waits; see ad_block.rs.
    pub fn blocks_request(&self, tab: &str, page: &str, url: &str, kind: crate::apps::browser::ad_block::Kind) -> bool {
        self.ad_block.blocks(tab, self.browser.get().is_some_and(|b| b.is_private(tab)), page, url, kind)
    }

    /// Closes the boxes adverts leave in the page a tab is opening, or has `loaded`; see ad_hide.rs. Waits for the page:
    /// call it on a thread of its own.
    pub fn hide_ads(&self, tab: &str, page: &str, loaded: bool) {
        if let Some(browser) = self.browser.get().filter(|_| self.blocks_ads()) {
            crate::apps::browser::ad_hide::hide(&self.ad_block, browser, tab, page, loaded);
        }
    }

    fn page_of(&self, tab: &str) -> Option<(String, bool)> {
        let browser = self.browser.get()?;
        let url = browser.list().into_iter().find(|(id, ..)| id == tab).map(|(_, url, ..)| url)?;
        Some((url, browser.is_private(tab)))
    }

    pub(super) fn blocking_on(&self, tab: &str) -> Value {
        let (page, private) = self.page_of(tab).unwrap_or_default();
        self.ad_block.state(tab, private, &page)
    }

    /// Blocks ads on the site a tab shows, or leaves the site alone. Said in a private tab, it is not written down.
    pub(super) fn block_here(&self, tab: &str, block: bool) -> Value {
        if let Some((page, private)) = self.page_of(tab)
            && let Some(site) = crate::apps::browser::ad_block::site_of(&page)
        {
            if private {
                self.ad_block.set_private(&site, !block);
            } else {
                let _ = self.change_browser_settings(|s| Ok(s.with_ads_on(&site, !block)));
            }
        }
        self.blocking_on(tab)
    }

    /// How the page engine applies the Browser's settings and clears its data (see `BrowserHooks`).
    pub fn set_browser_hooks(&self, hooks: BrowserHooks) {
        let _ = self.browser_hooks.set(hooks);
    }

    /// The person chose another place for the download being saved at `from` (the system's Save As box).
    pub fn download_moved(&self, from: &Path, to: &Path) {
        lock(&self.downloads).moved(from, to);
        self.downloads_changed();
    }

    pub(super) fn downloads_call(&self, method: &str, id: &Value) -> Out {
        let id = id.as_str().filter(|i| is_download_id(i));
        Ok(match method {
            "get" => lock(&self.downloads).list(),
            "clear" => {
                lock(&self.downloads).clear();
                self.downloads_changed();
                Value::Null
            }
            "cancel" => {
                let place = id.and_then(|i| lock(&self.downloads).cancel(i));
                if let (Some(path), Some(d)) = (place, self.dialogs.get()) {
                    d.cancel_download(&path);
                    self.downloads_changed();
                }
                Value::Null
            }
            "open" | "show" => {
                // Programs are never opened from here; the file is shown in its folder instead.
                let file = id.and_then(|i| lock(&self.downloads).file(i).map(|(p, risky)| (p.to_path_buf(), risky)));
                if let (Some((path, risky)), Some(d)) = (file, self.dialogs.get()) {
                    if method == "open" && !risky {
                        d.open_path(&path);
                    } else if method == "show" {
                        d.show_path(&path);
                    }
                }
                Value::Null
            }
            _ => return Err(BridgeError::NotAvailable(format!("downloads.{method} is not available in this build yet."))),
        })
    }

    pub(super) fn focused(&self) -> bool {
        !self.is_locked() && self.dialogs.get().is_some_and(|d| d.window_focused())
    }

    /// The window was brought to the front. If that follows closely on a notice about a conversation, the person most likely
    /// came for it (not every system tells us a notice was clicked), so the window is told to open it.
    pub fn window_activated(&self, within: Duration) {
        let found = lock(&self.last_notice).take();
        if let Some((conversation, at)) = found
            && at.elapsed() <= within
        {
            (self.emit)("mobius:open-conversation", json!(conversation));
        }
    }

    /// What a click on a notice does: its conversation or its thing opens.
    pub(super) fn on_click(&self, conversation: Option<String>, open: Option<Value>) -> Box<dyn Fn() + Send> {
        let (emit, last) = (self.emit.clone(), self.last_notice.clone());
        Box::new(move || {
            // Known for certain, so coming to the window after it needs no guess.
            lock(&last).take();
            if let Some(c) = &conversation {
                emit("mobius:open-conversation", json!(c));
            } else if let Some(open) = &open {
                emit("mobius:open-notice", open.clone());
            }
        })
    }

    /// Shows a notice; while testing it is recorded instead, because a test window never has the focus and nobody is watching.
    /// Tells something for an app, as the person chose for it; false when it was not shown. `open` is what it is about.
    pub(super) fn tell_for(&self, app: &str, title: String, body: String, open: Option<Value>) -> bool {
        let prefs = lock(&self.preferences).get();
        let told = notify::of_app(&prefs, app)
            .map(|silent| Notice { kind: "reminder", title, body, conversation: None, open, silent })
            .and_then(|n| notify::hush(n, notify::quiet_now(&prefs)));
        if let Some(notice) = &told {
            self.tell(notice);
        }
        told.is_some()
    }

    pub(super) fn tell(&self, notice: &Notice) {
        if let Some(c) = &notice.conversation {
            *lock(&self.last_notice) = Some((c.clone(), std::time::Instant::now()));
        }
        // Who wrote and what they said stay covered with the rest.
        let hidden = (notice.kind == "reminder" && self.is_locked()).then(|| Notice { title: "Mobius".into(), body: "Something new. Open Mobius to see it.".into(), ..notice.clone() });
        let notice = hidden.as_ref().unwrap_or(notice);
        if self.test_hooks.load(std::sync::atomic::Ordering::SeqCst) {
            lock(&self.notices).push(notice.to_json());
        } else if let Some(d) = self.dialogs.get() {
            d.show_notice(notice, self.on_click(notice.conversation.clone(), notice.open.clone()));
        }
    }

    pub(super) fn downloads_changed(&self) {
        let list = lock(&self.downloads).list();
        let before = std::mem::replace(&mut *lock(&self.last_downloads), list.clone());
        let (old, prefs, focused) = (notify::by_id(&before), lock(&self.preferences).get(), self.focused());
        for entry in list.as_array().into_iter().flatten() {
            let previous = entry.get("id").and_then(Value::as_str).and_then(|id| old.get(id));
            if let Some(notice) = notify::decide_download_notice(previous, entry, &prefs, focused).and_then(|n| notify::hush(n, notify::quiet_now(&prefs))) {
                self.tell(&notice);
            }
        }
        (self.emit)("mobius:downloads-state", list);
    }

    /// A page started a download. Returns where to save it, or `None` to refuse.
    /// Says which web engine shows the pages, for the About page.
    pub fn set_engine(&self, name: &str) {
        let _ = self.engine.set(name.to_owned());
    }

    /// A page in `tab` at `url` asks to use `kinds` (camera, microphone, screen, location, notifications). `answer` is
    /// called with what it may use: at once when the person chose before for its site, otherwise once they answer the
    /// prompt the Browser shows for the tab.
    pub fn site_permission_requested(&self, tab: &str, url: &str, kinds: Vec<String>, answer: crate::apps::browser::site_permissions::Answer) {
        let asked = lock(&self.site_permissions).ask(tab, url, kinds, answer);
        if asked.is_some() {
            self.site_permissions_changed();
        }
    }

    /// A tab closed (`now` is `None`) or moved to the address `now`: a prompt from a site it left goes away, refused,
    /// and what it was allowed this time only there is taken back.
    pub fn site_permission_tab_moved(&self, tab: &str, now: Option<&str>) {
        if lock(&self.page_menus).cancel_tab(tab) {
            self.page_menu_changed();
        }
        let asked = lock(&self.page_asks).waiting().iter().any(|a| a.tab == tab);
        lock(&self.page_asks).tab_moved(tab, now);
        if asked && now.is_none() {
            self.page_asks_changed();
        }
        let (changed, undo) = lock(&self.site_permissions).tab_moved(tab, now);
        if changed {
            self.site_permissions_changed();
        }
        self.take_back_grants(undo);
    }

    /// A page in `tab` asks the person something in a box of its own (an alert, a confirm, a prompt, whether to leave,
    /// a sign-in). `answer` gets the reply once the person answers on the Browser's strip, or Cancel when the ask goes
    /// away first; at once for a page the person quietened.
    pub fn page_asked(&self, tab: &str, request: &crate::apps::browser::page_asks::Request<'_>, answer: crate::apps::browser::page_asks::Answer) {
        let asked = lock(&self.page_asks).ask(tab, request, answer);
        if asked.is_some() {
            self.page_asks_changed();
        }
    }

    /// The page in `tab` no longer waits (it navigated, closed, or the engine took its box back): its ask goes away.
    pub fn page_ask_gone(&self, tab: &str) {
        if lock(&self.page_asks).cancel_tab(tab) {
            self.page_asks_changed();
        }
    }

    /// A page in `tab` was right-clicked: its menu shows as Mobius's own, and `pick` runs what the person chose (or
    /// nothing, when the menu closes unpicked or the page moves on first).
    pub fn page_menu(&self, menu: crate::apps::browser::page_menus::Menu, pick: crate::apps::browser::page_menus::Pick) {
        lock(&self.page_menus).open(menu, pick);
        self.page_menu_changed();
    }

    pub(super) fn page_menu_changed(&self) {
        let open = lock(&self.page_menus).to_json();
        (self.emit)("mobius:page-menu", open);
    }

    pub(super) fn page_asks_changed(&self) {
        let waiting: Vec<Value> = lock(&self.page_asks).waiting().iter().map(crate::apps::browser::page_asks::Asked::to_json).collect();
        (self.emit)("mobius:page-asks-waiting", Value::Array(waiting));
    }

    /// The engine took back the prompt it asked for in `tab`: the Browser stops showing it.
    pub fn site_permission_prompt_gone(&self, tab: &str) {
        if lock(&self.site_permissions).prompt_gone(tab) {
            self.site_permissions_changed();
        }
    }

    /// How the page engine takes back what a site was allowed (Chromium keeps every grant it is given).
    pub fn set_grant_taker(&self, take: Box<dyn Fn(&str, &[String]) + Send + Sync>) {
        let _ = self.grant_taker.set(take);
    }

    pub(super) fn take_back_grants(&self, undo: Vec<crate::apps::browser::site_permissions::Undo>) {
        if let Some(take) = self.grant_taker.get() {
            for (origin, kinds) in undo {
                take(&origin, &kinds);
            }
        }
    }

    pub(super) fn site_permissions_changed(&self) {
        let waiting: Vec<Value> = lock(&self.site_permissions).waiting().iter().map(crate::apps::browser::site_permissions::Asked::to_json).collect();
        (self.emit)("mobius:site-permissions-waiting", Value::Array(waiting));
        (self.emit)("mobius:site-permissions-kept", lock(&self.site_permissions).list());
    }

    pub fn download_requested(&self, suggested: &str) -> Option<PathBuf> {
        let accepted = lock(&self.downloads).accept(suggested, 0)?;
        self.downloads_changed();
        Some(accepted.path)
    }

    /// Saves a file an app was sent (a chat's attachment) where the Browser's downloads go, and lists it with them, so it
    /// opens and shows in its folder as they do.
    pub(super) fn save_download(&self, name: &str, bytes: &[u8]) -> Result<Value, String> {
        let accepted = lock(&self.downloads).accept(name, u64::try_from(bytes.len()).unwrap_or(0)).ok_or_else(|| format!("“{name}” could not be saved in your downloads folder."))?;
        let written = mobius_save::whole(&accepted.path, bytes);
        if written.is_err() {
            // Part of a file is worse than none.
            let _ = std::fs::remove_file(&accepted.path);
        }
        self.download_finished(&accepted.path, written.is_ok());
        written.map_err(|e| format!("“{name}” could not be saved: {e}."))?;
        let words = |p: Option<&std::ffi::OsStr>| p.map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let risky = lock(&self.downloads).file(&accepted.id).is_some_and(|(_, risky)| risky);
        Ok(json!({ "ok": true, "id": accepted.id, "name": words(accepted.path.file_name()), "folder": words(accepted.path.parent().and_then(Path::file_name)), "risky": risky }))
    }

    /// Bytes arrived for the download being saved at `path`.
    pub fn download_progress(&self, path: &Path, received: u64, total: u64) {
        let changed = {
            let mut d = lock(&self.downloads);
            d.progress_path(path, received, total)
        };
        if changed {
            self.downloads_changed();
        }
    }

    /// The web view finished a download at `path`.
    pub fn download_finished(&self, path: &Path, success: bool) {
        if lock(&self.downloads).finish_path(path, success) {
            self.downloads_changed();
        }
    }

    /// A key was pressed while a web page had the keyboard. If it is one of the window's shortcuts the window is told and
    /// the page is not (`true`).
    pub fn page_key(&self, virtual_key: u32, control: bool, alt: bool, shift: bool) -> bool {
        let Some(combo) = mobius_store::keys::combo_of_windows_key(virtual_key, control, alt, shift) else { return false };
        let bindings = lock(&self.preferences).get().get("keybindings").cloned().unwrap_or(Value::Null);
        match mobius_store::keys::window_action_for(&bindings, &combo) {
            Some(shortcut) => {
                (self.emit)("mobius:shortcut", json!(shortcut));
                true
            }
            None => false,
        }
    }

    /// A page finished loading; remembered unless history is off or the address is not a web page.
    /// Where a kept address opens now: a link to one of the person's pages from an earlier start goes to where it is
    /// served this time (which also starts serving them); any other address is left as it is.
    #[must_use]
    pub fn page_now(&self, url: &str) -> String {
        self.pages.current(url).unwrap_or_else(|| url.to_owned())
    }

    pub fn record_visit(&self, url: &str, title: &str) {
        lock(&self.history).visit(url, title);
    }

    /// The theme chosen in settings: `system`, `light`, `mid`, `dark` or `cool`.
    pub fn theme(&self) -> String {
        lock(&self.appearance).get().get("theme").and_then(Value::as_str).unwrap_or("system").to_owned()
    }

    /// How much the interface is zoomed (1.0 when unset).
    pub fn zoom(&self) -> f64 {
        lock(&self.appearance).get().get("zoom").and_then(Value::as_f64).filter(|z| (0.5..=3.0).contains(z)).unwrap_or(1.0)
    }

    /// The first time the app runs with places in Files: the person's Desktop, Documents and Downloads are added as
    /// places ("This computer"). Called by the app, not in tests, so a test's drives start empty. The places are then
    /// watched, so Files shows what other apps change in them.
    pub fn seed_places(&self) {
        self.drives.seed_places(&self.data_dir);
        self.watch_places();
    }

    /// Watches the task lists, so a line another program adds to one shows without the window being left and come back
    /// to. Mobius's own saves are told of too, so it is not a change of its own (`mobius:tasks-changed`): the lists are
    /// only read once more.
    pub fn watch_tasks(&self) {
        let root = self.workspace.root().join("tasks");
        if std::fs::create_dir_all(&root).is_err() {
            return;
        }
        let emit = self.emit.clone();
        *lock(&self.tasks_watcher) = crate::apps::code::code_watch::watch_tree(&root, std::time::Duration::from_millis(300), |_| true, move |paths| {
            if paths.iter().any(|p| p.extension().is_some_and(|e| e == "md")) {
                emit("mobius:tasks-on-disk", json!({}));
            }
        });
    }

    /// Watches the places as they are now (again after one is added or removed): a change made outside Mobius is
    /// announced as `mobius:drives-changed` by "another app".
    pub(super) fn watch_places(&self) {
        let emit = self.emit.clone();
        let watcher = crate::apps::files::local_drive::watch(self.drives.places(), Arc::new(move |drive: &str, path: &str| {
            emit("mobius:drives-changed", json!({ "drive": drive, "path": path, "by": "another app" }));
        }));
        *self.place_watcher.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = watcher;
    }

    /// The browser app and the dialogs are provided by the window system once it exists.

    pub fn attach(&self, browser: Arc<Browser>, dialogs: Arc<dyn Dialogs>) {
        let _ = self.browser.set(browser);
        let blocker = dialogs.awake_blocker();
        let (emit, forward) = (self.emit.clone(), Arc::clone(&dialogs));
        let on_press: Arc<dyn Fn() + Send + Sync> = Arc::new(move || {
            forward.bring_forward();
            emit("mobius:shortcut", json!("quick-entry"));
        });
        let mut quick = QuickEntry::new(dialogs.shortcut_registrar(), on_press);
        let wanted_keys = lock(&self.preferences).get().pointer("/keybindings/quickEntry").and_then(Value::as_str).unwrap_or("").to_owned();
        quick.set(&wanted_keys);
        *lock(&self.quick) = Some(quick);
        // In Mobius the key opens the launcher in the window, as Ctrl+K does; over another app, in its own small window.
        let (emit, shown) = (self.emit.clone(), Arc::clone(&dialogs));
        let on_launcher: Arc<dyn Fn() + Send + Sync> = Arc::new(move || {
            if shown.window_focused() {
                emit("mobius:shortcut", json!("launcher"));
            } else {
                shown.show_launcher();
            }
        });
        *lock(&self.launcher_key) = Some(QuickEntry::new(dialogs.shortcut_registrar(), on_launcher));
        let over = Arc::clone(&dialogs);
        *lock(&self.desk_key) = Some(QuickEntry::new(dialogs.shortcut_registrar(), Arc::new(move || over.show_desk())));
        let preferences = lock(&self.preferences).get();
        self.settle_keys(&preferences);
        // Talk from anywhere: Mobius listens without coming forward, so the person stays in the program it works in.
        let emit = self.emit.clone();
        let mut talk_key = QuickEntry::new(dialogs.shortcut_registrar(), Arc::new(move || emit("mobius:shortcut", json!("talk"))));
        talk_key.set(&binding_in(&lock(&self.preferences).get(), "talkAnywhere"));
        *lock(&self.talk_key) = Some(talk_key);
        // Mobius Live's card from anywhere, with the keyboard in it: the bar over other programs never takes the keyboard.
        let emit = self.emit.clone();
        let mut live_key = QuickEntry::new(dialogs.shortcut_registrar(), Arc::new(move || emit("mobius:shortcut", json!("live-card"))));
        live_key.set(&binding_in(&lock(&self.preferences).get(), "liveAnywhere"));
        *lock(&self.live_key) = Some(live_key);
        let _ = self.dialogs.set(dialogs);
        let wanted = lock(&self.preferences).get().get("stayAwake").and_then(Value::as_str).map(StayAwake::from_word).unwrap_or_default();
        *lock(&self.keep_awake) = Some(KeepAwake::new(blocker, wanted));
    }

    /// A program fills the screen in front, or no longer does. While one does, the launcher's keys are the program's own
    /// (unless the person turned that off), and the Desk's key lays the Desk over it.
    pub fn set_full_screen(&self, on: bool) {
        if self.full_screen.swap(on, std::sync::atomic::Ordering::SeqCst) != on {
            let preferences = lock(&self.preferences).get();
            self.settle_keys(&preferences);
        }
    }

    /// Takes or gives back the keys that depend on whether a program fills the screen.
    pub(super) fn settle_keys(&self, preferences: &Value) {
        let full = self.full_screen.load(std::sync::atomic::Ordering::SeqCst);
        let launcher = if full && preferences["leaveKeysInFullScreen"] != json!(false) { String::new() } else { launcher_binding_in(preferences) };
        let desk = if full { binding_in(preferences, "desk") } else { String::new() };
        for (name, key, wanted) in [("launcher", &self.launcher_key, launcher), ("Desk", &self.desk_key, desk)] {
            if let Some(key) = lock(key).as_mut()
                && key.requested() != wanted
            {
                let taken = key.set(&wanted);
                eprintln!("[keys] the {name}'s, from anywhere: {}", if wanted.is_empty() { "let go".to_owned() } else { format!("{wanted} {}", if taken { "taken" } else { "refused" }) });
            }
        }
    }

    pub(super) fn browser_call(&self, method: &str, args: &[Value]) -> Out {
        let Some(b) = self.browser.get() else { return Err(BridgeError::NotAvailable("The browser is not ready yet.".into())) };
        let arg = |i: usize| args.get(i).unwrap_or(&Value::Null);
        let tab = || arg(0).as_str().filter(|t| is_tab_id(t));
        Ok(match method {
            "getState" => b.state(),
            // A link to one of the person's pages from an earlier start goes to where it is served now.
            "open" => {
                let moved = arg(0).as_str().and_then(|input| self.pages.current(input));
                b.open(moved.as_deref().or(arg(0).as_str())).map_or(Value::Null, |id| json!(id))
            }
            "activate" => {
                if let Some(t) = tab() {
                    b.activate(t);
                }
                Value::Null
            }
            // Peek: a page over the others for a look (the browser opens only web addresses), or none to close it.
            "peek" => {
                b.peek(arg(0).as_str().filter(|u| u.len() <= 4096));
                Value::Null
            }
            "keepPeek" => b.keep_peek().map_or(Value::Null, |id| json!(id)),
            // Split view: a tab beside the active one, or none to end it.
            "showBeside" => {
                b.show_beside(tab());
                Value::Null
            }
            "close" => {
                if let Some(t) = tab() {
                    b.close(t);
                }
                Value::Null
            }
            "navigate" => match (tab(), arg(1).as_str()) {
                (Some(t), Some(input)) => json!(b.navigate(t, self.pages.current(input).as_deref().unwrap_or(input))),
                _ => json!("blocked"),
            },
            "back" | "forward" | "reload" | "stopFind" => {
                if let Some(t) = tab() {
                    match method {
                        "back" => b.back(t),
                        "forward" => b.forward(t),
                        "reload" => b.reload(t),
                        _ => b.stop_find(t),
                    }
                }
                Value::Null
            }
            "find" => {
                let r = arg(0);
                let text = r.get("text").and_then(Value::as_str).filter(|t| !t.is_empty() && t.chars().count() <= 200);
                let id = r.get("tabId").and_then(Value::as_str).filter(|t| is_tab_id(t));
                if let (Some(id), Some(text)) = (id, text) {
                    let flag = |name: &str, default: bool| r.get(name).and_then(Value::as_bool).unwrap_or(default);
                    b.find(id, text, flag("forward", true), flag("again", false));
                }
                Value::Null
            }
            // Open in your usual browser: the tab's page, in the browser the computer uses for links.
            "openElsewhere" => {
                let url = tab().and_then(|t| b.state()["tabs"].as_array().and_then(|tabs| tabs.iter().find(|x| x["id"] == t)).and_then(|x| x["url"].as_str().map(str::to_owned)));
                match url.as_deref().map(crate::open_elsewhere::open) {
                    Some(Ok(())) => json!({ "ok": true }),
                    Some(Err(message)) => json!({ "ok": false, "message": message }),
                    None => json!({ "ok": false, "message": "That tab is gone." }),
                }
            }
            "reopenClosed" => b.reopen_closed().map_or(Value::Null, |id| json!(id)),
            // A private tab (Ctrl+Shift+N): an address opens in it, or the start page. Null where the engine has none.
            "openPrivate" => {
                let url = arg(0).as_str().map(str::trim).filter(|u| !u.is_empty()).and_then(|u| match mobius_browser::address::resolve_address(u) {
                    mobius_browser::address::Address::Url(url) => Some(url),
                    _ => None,
                });
                b.open_private(url.as_deref()).map_or(Value::Null, |id| json!(id))
            }
            "duplicate" => tab().and_then(|t| b.duplicate(t)).map_or(Value::Null, |id| json!(id)),
            "pin" => {
                if let (Some(t), Some(on)) = (tab(), arg(1).as_bool()) {
                    b.pin(t, on);
                }
                Value::Null
            }
            // Page zoom: the browser keeps the factor within 25% to 500%.
            "setZoom" => {
                if let (Some(t), Some(factor)) = (tab(), arg(1).as_f64()) {
                    b.set_zoom(t, factor);
                }
                Value::Null
            }
            // Another screen for the page (Code's Preview): { width?, colorScheme?: "light" | "dark" }; {} or null gives
            // the page back its own.
            "emulate" => {
                if let Some(t) = tab() {
                    let o = arg(1);
                    let width = o.get("width").and_then(Value::as_u64).and_then(|w| u32::try_from(w).ok());
                    let scheme = o.get("colorScheme").and_then(Value::as_str).and_then(mobius_browser::tabs::Scheme::parse);
                    b.emulate(t, mobius_browser::tabs::Emulation { width, scheme });
                }
                Value::Null
            }
            "mute" => {
                if let (Some(t), Some(muted)) = (tab(), arg(1).as_bool()) {
                    b.mute(t, muted);
                }
                Value::Null
            }
            "moveTab" => {
                if let (Some(t), Some(to)) = (tab(), arg(1).as_u64().and_then(|n| usize::try_from(n).ok()).filter(|n| *n < 1000)) {
                    b.move_tab(t, to);
                }
                Value::Null
            }
            "snapshot" => b.picture().map_or(Value::Null, |p| json!(p)),
            // The page in a tab printed, kept as a PDF, or kept as a picture. Kept into Exports in the workspace, as
            // Calendar's .ics and Paint's pictures are, so it shows in Files.
            "print" => json!(tab().is_some_and(|t| b.print(t))),
            // Chrome extensions (Chromium only): the toolbar's buttons, and one's popup opened below its button.
            "extensions" => json!(b.extensions()),
            "openExtension" => {
                let id = arg(1).as_str().filter(|id| id.len() == 32 && id.bytes().all(|c| (b'a'..=b'p').contains(&c)));
                json!(match (tab(), id, parse_bounds(&arg(2))) {
                    (Some(t), Some(id), Some(at)) => b.open_extension(t, id, at),
                    _ => false,
                })
            }
            // An extension's own details page from Chromium (permissions, site access, Remove), in a window of its own.
            "manageExtension" => {
                let id = arg(0).as_str().filter(|id| id.len() == 32 && id.bytes().all(|c| (b'a'..=b'p').contains(&c)));
                json!(id.is_some_and(|id| b.manage_extension(id)))
            }
            "savePdf" | "capture" => {
                let (got, ext, cannot) = if method == "savePdf" {
                    (tab().and_then(|t| b.pdf(t)), "pdf", "This page could not be saved as a PDF here.")
                } else {
                    (tab().and_then(|t| b.capture(t)), "png", "A picture of this page could not be taken here.")
                };
                match got.map(|(name, bytes)| save_export(&self.data_dir.join("workspace"), &name, ext, &bytes)) {
                    Some(Ok(path)) => json!({ "ok": true, "path": path }),
                    Some(Err(error)) => json!({ "ok": false, "error": error }),
                    None => json!({ "ok": false, "error": cannot }),
                }
            }
            // A workspace page (pages/…) opens in a tab at the address the shell serves it on.
            "openPage" => {
                let url = self.pages.url(arg(0).as_str().unwrap_or("")).map_err(BridgeError::Invalid)?;
                b.open(Some(&url)).map_or(Value::Null, |id| json!(id))
            }
            _ => return Err(BridgeError::NotAvailable(format!("browser.{method} is not available in this build yet."))),
        })
    }

    /// The window's page as a PDF, kept as `Saved/<name>.pdf` in the PDF app (numbered when the name is taken).
    pub(super) fn pdf_from_window(&self, name: &str) -> Value {
        let Some(bytes) = self.dialogs.get().and_then(|d| d.window_pdf()).filter(|b| b.starts_with(b"%PDF")) else {
            return json!({ "ok": false, "message": "Saving as PDF is not available here." });
        };
        let folder = self.data_dir.join("workspace").join("pdf").join(SAVED_PDFS);
        if let Err(e) = std::fs::create_dir_all(&folder) {
            return json!({ "ok": false, "message": e.to_string() });
        }
        let name: String = name.chars().filter(|c| !c.is_control()).take(120).collect();
        match self.pdfs.add_bytes(SAVED_PDFS, if name.trim().is_empty() { "Untitled" } else { name.trim() }, &bytes) {
            Ok(v) => {
                (self.emit)("mobius:pdf-changed", json!({ "path": v["path"], "by": "person" }));
                json!({ "ok": true, "path": v["path"] })
            }
            Err(message) => json!({ "ok": false, "message": message }),
        }
    }

    /// The page saved is always the open tab as the browser knows it, never an address the window names.
    pub(super) fn toggle_bookmark(&self) -> Value {
        let Some(b) = self.browser.get() else { return json!(false) };
        let Some((_, url, title, _)) = b.list().into_iter().find(|t| t.3) else { return json!(false) };
        let saved = lock(&self.bookmarks).toggle(&url, &title);
        (self.emit)("mobius:bookmarks-changed", Value::Null);
        json!(saved)
    }

    pub(super) fn context_page(&self) -> Value {
        let nothing = || failed("There is no web page open to attach.");
        let Some(b) = self.browser.get() else { return nothing() };
        let Some((id, url, tab_title, _)) = b.list().into_iter().find(|t| t.3) else { return nothing() };
        if !mobius_browser::address::is_web_url(&url) {
            return nothing();
        }
        let Some((page_url, title, text)) = b.read(&id) else { return failed("That page has no text Mobius could read.") };
        if text.trim().is_empty() {
            return failed("That page has no text Mobius could read.");
        }
        let title: String = if title.is_empty() { if tab_title.is_empty() { url.clone() } else { tab_title } } else { title }.chars().take(120).collect();
        let source: String = page_url.chars().take(500).collect();
        json!({ "ok": true, "item": { "kind": "page", "title": title, "source": source, "text": crate::assistant::context_file::cut(&text) } })
    }

    /// The text selected on the page that is showing, as something to attach: on-canvas actions for the web.
    pub(super) fn context_selection(&self) -> Value {
        let nothing = || failed("Select some text on the page first.");
        let Some(b) = self.browser.get() else { return nothing() };
        let Some((id, url, tab_title, _)) = b.list().into_iter().find(|t| t.3) else { return nothing() };
        if !mobius_browser::address::is_web_url(&url) {
            return nothing();
        }
        let Some((page_url, title, text)) = b.selection(&id) else { return nothing() };
        if text.trim().is_empty() {
            return nothing();
        }
        let name = if title.is_empty() { if tab_title.is_empty() { url.clone() } else { tab_title } } else { title };
        let title: String = format!("Selected on {name}").chars().take(120).collect();
        let source: String = page_url.chars().take(500).collect();
        json!({ "ok": true, "item": { "kind": "page", "title": title, "source": source, "text": crate::assistant::context_file::cut(&text) } })
    }

    pub(super) fn context_file(&self) -> Value {
        // Tests choose the file without a window opening.
        let chosen = std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1").then(|| std::env::var("MOBIUS_TEST_PICK_FILE").ok()).flatten().map(PathBuf::from);
        let file = chosen.or_else(|| self.dialogs.get().and_then(|d| d.pick_text_file()));
        match file {
            Some(f) => crate::assistant::context_file::read_text_file(&f),
            None => json!({ "ok": true, "item": null }),
        }
    }

    /// Code's preview served for a project (or where it already is): its pages report as `mobius:code-preview`.
    pub(super) fn serve_preview(&self, project: &str) -> Result<String, String> {
        let dir = self.code.project_dir(project)?;
        let emit = self.emit.clone();
        self.code_previews.serve(project, &dir, Arc::new(move |report| emit("mobius:code-preview", report)))
    }

    /// `code.preview`: Mobius looks at a project's page itself. The page shows in the Browser (its tab reloaded when
    /// the preview already shows it there), and what it reported while loading comes back with its text. Code hears
    /// that Mobius checked, so its preview follows saves from then on.
    pub(super) fn check_preview(&self, args: &Value, conversation: &str) -> Result<String, String> {
        let project = args.get("project").and_then(Value::as_str).unwrap_or("");
        let base = self.serve_preview(project)?;
        let page = args.get("page").and_then(Value::as_str).filter(|p| !p.trim().is_empty());
        let url = crate::apps::code::code_preview::page_url(&base, page)?;
        let browser = self.browser.get().ok_or("no window is open")?.clone();
        let mark = self.code_previews.mark(project).unwrap_or(0);
        let same = |a: &str| a.split(['?', '#']).next() == url.split(['?', '#']).next() || (a.trim_end_matches("index.html") == url.trim_end_matches("index.html"));
        let tab = match browser.list().into_iter().find(|t| same(&t.1)) {
            Some((id, ..)) => {
                browser.reload(&id);
                // The reload starts on the page's own thread: give it a moment to begin before waiting for it.
                std::thread::sleep(Duration::from_millis(150));
                id
            }
            None => browser.open_url(Some(&url)),
        };
        let loaded = browser.wait_for_load(&tab, Duration::from_secs(15));
        // Errors from the page's first scripts and timers arrive just after it loads.
        std::thread::sleep(Duration::from_millis(800));
        let reports = self.code_previews.since(project, mark);
        let (title, text) = browser.read(&tab).map(|(_, title, text)| (title, text)).unwrap_or_default();
        self.mark_driver(&browser, "browser.read", &json!({ "tabId": tab }), "", conversation);
        let shown = page.map_or("index.html", |p| p.trim().trim_start_matches('/'));
        (self.emit)("mobius:code-preview", json!({ "project": project, "kind": "checked", "url": base, "page": shown, "errors": crate::apps::code::code_preview::error_count(&reports) }));
        Ok(crate::apps::code::code_preview::check_text(shown, loaded, &reports, &title, &text))
    }

    /// A task's tabs change hands: Take over makes the tabs Mobius drives the person's, Hand back gives them back, and
    /// the end of the task makes every tab it used plain again.
    pub(super) fn hand_tabs(&self, conversation: &str, change: TabChange) {
        use mobius_browser::tabs::Driver;
        let Some(browser) = self.browser.get() else { return };
        let mut drivers = lock(&self.tab_drivers);
        let tabs: Vec<String> = drivers.iter().filter(|(_, c)| c.as_str() == conversation).map(|(t, _)| t.clone()).collect();
        for tab in tabs {
            match (change, browser.driver(&tab)) {
                (TabChange::TakeOver, Some(Driver::Mobius)) => browser.set_driver(&tab, Some(Driver::Yours)),
                (TabChange::HandBack, Some(Driver::Yours)) => browser.set_driver(&tab, Some(Driver::Mobius)),
                (TabChange::End, _) => {
                    drivers.remove(&tab);
                    browser.set_driver(&tab, None);
                }
                _ => {}
            }
        }
    }

    /// Runs `act` with a plausible address (a string of at most 2048 characters) and tells the interface.
    /// Reads the chosen profile's bookmarks and/or history and adds them, and reads its search engines and open tabs
    /// for the window. A part that fails is reported, the other parts still come over.
    pub(super) fn import_from_browser(&self, browser: &str, folder: &str, what: &Value) -> Value {
        let dir = match crate::apps::browser::browser_import::profile_dir(browser, folder) {
            Ok(dir) => dir,
            Err(message) => return json!({ "ok": false, "message": message }),
        };
        let wants = |key: &str| what.get(key).and_then(Value::as_bool).unwrap_or(false);
        let mut out = json!({ "ok": true });
        let mut problems = Vec::new();
        if wants("bookmarks") {
            match crate::apps::browser::browser_import::read_bookmarks(&dir.join("Bookmarks")) {
                Ok(rows) => {
                    out["found"]["bookmarks"] = json!(rows.len());
                    out["bookmarks"] = json!(lock(&self.bookmarks).import(&rows));
                    (self.emit)("mobius:bookmarks-changed", Value::Null);
                }
                Err(e) => problems.push(e),
            }
        }
        if wants("history") {
            match crate::apps::browser::browser_import::read_history(&dir.join("History"), &self.data_dir.join("import")) {
                Ok(rows) => {
                    out["found"]["history"] = json!(rows.len());
                    out["history"] = json!(lock(&self.history).import(&rows));
                    (self.emit)("mobius:history-changed", Value::Null);
                }
                Err(e) => problems.push(e),
            }
        }
        // Search engines and open tabs are handed to the window, which keeps the engine and opens the tabs.
        if wants("search") {
            match crate::apps::browser::browser_import::read_search_engines(&dir, &self.data_dir.join("import")) {
                Ok(rows) => out["search"] = json!(rows.iter().map(|e| json!({ "name": e.name, "keyword": e.keyword, "url": e.url, "default": e.default })).collect::<Vec<_>>()),
                Err(e) => problems.push(e),
            }
        }
        if wants("tabs") {
            match crate::apps::browser::browser_import::read_open_tabs(&dir) {
                Ok(rows) => out["tabs"] = json!(rows.iter().map(|t| json!({ "url": t.url, "title": t.title, "pinned": t.pinned, "window": t.window })).collect::<Vec<_>>()),
                Err(e) => problems.push(e),
            }
        }
        if !problems.is_empty() {
            out["problems"] = json!(problems);
            if ["bookmarks", "history", "search", "tabs"].iter().all(|k| out.get(*k).is_none()) {
                out["ok"] = json!(false);
                out["message"] = json!(problems.join(" "));
            }
        }
        out
    }

    pub(super) fn with_url(&self, v: &Value, act: impl FnOnce(&str), event: &str) -> Value {
        if let Some(url) = v.as_str().filter(|u| u.len() <= 2048) {
            act(url);
            (self.emit)(&format!("mobius:{event}"), Value::Null);
        }
        Value::Null
    }

    /// The visited page is remembered (if history is on).
    pub fn visit(&self, url: &str, title: &str) {
        lock(&self.history).visit(url, title);
        (self.emit)("mobius:history-changed", Value::Null);
    }
}
