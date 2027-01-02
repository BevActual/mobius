//! The Chromium engine (CEF) behind the browser app on Windows: an implementation of
//! `mobius_browser::engine::Engine`: one Chromium everywhere, with real download, permission and key hooks.
//!
//! CEF runs its own UI thread (`multi_threaded_message_loop`); each tab is a child window of the Mobius window. Anything
//! that touches a CEF object is posted to that thread. Events go to the browser app through one ordered queue.
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI32, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, Weak};
use std::time::Duration;

use base64::Engine as _;
use mobius_browser::engine::{Bounds, Engine};
use serde_json::{Value, json};

/// The inner radius, in points, of the frame a page sits in (`--radius-panel` less its border); the native page window is cut to match.
#[cfg_attr(not(windows), allow(dead_code))]
const PAGE_RADIUS: f64 = 7.0;

const CDP_TIMEOUT: Duration = Duration::from_secs(10);

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

type Work = Box<dyn FnOnce() + Send>;

/// One thread runs everything the browser app is told, in the order it happened.
fn later(work: impl FnOnce() + Send + 'static) {
    static QUEUE: OnceLock<Sender<Work>> = OnceLock::new();
    let queue = QUEUE.get_or_init(|| {
        let (send, receive) = channel::<Work>();
        std::thread::spawn(move || {
            for job in receive {
                job();
            }
        });
        send
    });
    let _ = queue.send(Box::new(work));
}

/// Where the engine keeps what it is told about the application.
#[derive(Default)]
pub struct Links {
    tabs: OnceLock<Weak<mobius_browser::tabs::Browser>>,
    bridge: OnceLock<Weak<mobius_host::Bridge>>,
}

impl Links {
    fn tabs(&self) -> Option<Arc<mobius_browser::tabs::Browser>> {
        self.tabs.get().and_then(Weak::upgrade)
    }
    fn bridge(&self) -> Option<Arc<mobius_host::Bridge>> {
        self.bridge.get().and_then(Weak::upgrade)
    }
}

mod chromium {
    use super::*;
    pub mod interface;
    use cef::*;
    type Json = serde_json::Value;

    /// A tab as the engine knows it.
    #[derive(Default)]
    pub struct TabState {
        pub browser: Option<cef::Browser>,
        pub registration: Option<Registration>,
        pub url: String,
        pub can_back: bool,
        pub can_forward: bool,
        /// A tab opened while Chromium is not running yet (the tabs a start restores): its address, until the tab is
        /// first shown or used. Its page is made then, so a start that never opens the Browser never starts Chromium.
        pub pending: Option<String>,
        /// What the tab was told while it had no page yet: its zoom level and whether it is muted, given to the page when it is made.
        pub zoom_level: Option<f64>,
        pub muted: Option<bool>,
        /// Seen in dark or in light whatever Mobius's theme is (Code's preview offers it).
        pub dark: Option<bool>,
        /// The page has finished loading once.
        pub loaded: bool,
        /// A private tab: its page is made in the private request context (`Shared::private`).
        pub private: bool,
        /// Mobius's own script world in the page (its execution context id), made once per document: the agent's reads
        /// and actions then take one call into the page rather than three. Gone when the page navigates.
        pub world: Option<Json>,
    }

    #[derive(Default, Clone)]
    pub struct FindState {
        pub text: String,
        pub active: u64,
        pub step: i64,
    }

    pub struct Shared {
        pub links: Links,
        pub tabs: Mutex<HashMap<String, TabState>>,
        pub by_id: Mutex<HashMap<i32, String>>,
        /// Pages let go so that their tab rests, until they have closed: what they still say is not about the tab any more.
        pub leaving: Mutex<std::collections::HashSet<i32>>,
        pub waiting: Mutex<HashMap<i32, Sender<Result<Json, String>>>>,
        pub next_call: AtomicI32,
        pub downloads: Mutex<HashMap<PathBuf, DownloadItemCallback>>,
        pub download_paths: Mutex<HashMap<u32, PathBuf>>,
        pub shown: Mutex<Vec<(String, Bounds)>>,
        pub window: isize,
        pub scale: Box<dyn Fn() -> f64 + Send + Sync>,
        pub zoom: Mutex<f64>,
        pub ready: AtomicBool,
        pub before_ready: Mutex<Vec<Work>>,
        /// Starts Chromium (on the application's main thread); taken by the first page made.
        pub start: Mutex<Option<Work>>,
        /// Per tab: the text searched for, the match shown last, and which way the next step goes (0 for a new search).
        pub finds: Mutex<HashMap<String, FindState>>,
        /// The extension popup open now (one at a time), and which extension it belongs to.
        pub popup: Mutex<Option<(String, cef::Browser)>>,
        /// Chromium's own extension pages open now, each in a window of its own (by browser id). Closed before CEF
        /// shuts down, which otherwise waits on them for ever.
        pub managers: Mutex<HashMap<i32, cef::Browser>>,
        /// The popup that just closed because the person clicked away from it, and when: a click on its own button is
        /// such a click, and must leave it closed rather than open it again.
        pub popup_away: Mutex<Option<(String, std::time::Instant)>>,
        /// Chromium's profile folder.
        pub cache: PathBuf,
        /// Mobius's own windows, when Chromium draws them too.
        pub interface: interface::Pages,
        /// Chromium was asked to start and could not.
        pub failed: AtomicBool,
        /// Whether Chromium's own download bubble has been turned off in the profile (see `hide_download_bubble`).
        pub bubble_off: AtomicBool,
        /// The private tabs' request context: no folder, so cookies, cache and storage live in memory only. Made with the
        /// first private page and let go when the last private tab closes, so the next private tab starts empty.
        pub private: Mutex<Option<RequestContext>>,
        /// How long each call into a page takes, per DevTools method.
        pub link: crate::link_times::LinkTimes,
    }

    impl Shared {
        pub fn context_ready(&self) {
            self.ready.store(true, Ordering::SeqCst);
            let jobs = std::mem::take(&mut *lock(&self.before_ready));
            for job in jobs {
                job();
            }
        }

        /// Runs on CEF's UI thread, now if already there, and after start-up if CEF is not ready yet.
        pub fn ui(self: &Arc<Self>, work: impl FnOnce() + Send + 'static) {
            if !self.ready.load(Ordering::SeqCst) {
                let mut waiting = lock(&self.before_ready);
                if !self.ready.load(Ordering::SeqCst) {
                    waiting.push(Box::new(move || run_on_ui(work)));
                    return;
                }
            }
            run_on_ui(work);
        }
    }

    fn run_on_ui(work: impl FnOnce() + Send + 'static) {
        if currently_on(ThreadId::UI) != 0 {
            work();
            return;
        }
        post_to_ui(work);
    }

    /// Runs `work` on the UI thread later, even when already on it: for answers given while the bridge holds a lock that
    /// what `work` sets off (Chromium closing a permission prompt calls straight back into the bridge) takes again.
    fn post_to_ui(work: impl FnOnce() + Send + 'static) {
        let mut task = UiTask::new(Arc::new(Mutex::new(Some(Box::new(work) as Work))));
        post_task(ThreadId::UI, Some(&mut task));
    }

    wrap_task! {
        struct UiTask {
            work: Arc<Mutex<Option<Work>>>,
        }
        impl Task {
            fn execute(&self) {
                if let Some(work) = lock(&self.work).take() {
                    work();
                }
            }
        }
    }

    // ---- the application object: tells us when browsers may be created ----
    wrap_app! {
        pub struct MobiusApp {
            shared: Arc<Shared>,
            gpu: bool,
            watch: Arc<crate::gpu_watch::Watch>,
        }
        impl App {
            // Without the GPU (`gpu_watch`: some drivers crash Chromium's GPU process over and over), drawing is done in software.
            // Pages are drawn by a child window; nothing here is graphics-heavy enough to need more.
            fn on_before_command_line_processing(&self, process_type: Option<&CefString>, command_line: Option<&mut CommandLine>) {
                if let Some(line) = command_line {
                    // The GPU process and GPU compositing are kept for H.264 in web pages: Chromium decodes it only on
                    // the GPU, through Windows' D3D11 video decoder, and turns GPU video decoding off whenever compositing
                    // is in software (docs/design/mp4-export.md). Whether they are kept: crate::gpu_watch.
                    if !self.gpu {
                        for switch in ["disable-gpu", "disable-gpu-compositing"] {
                            line.append_switch(Some(&CefString::from(switch)));
                        }
                    }
                    // No background calls to Google that are not about security (crate::cef_prefs::PRIVATE_SWITCHES).
                    for switch in crate::cef_prefs::PRIVATE_SWITCHES {
                        line.append_switch(Some(&CefString::from(switch)));
                    }
                    // A site's (or a proxy's) user name and password are asked on the Browser's strip: CEF's switch that
                    // sends Chrome-style sign-in to the request handler's `auth_credentials` in place of Chromium's box.
                    line.append_switch(Some(&CefString::from("disable-chrome-login-prompt")));
                    // Tests of Mobius's own window ask for a made-up camera and microphone, as they do of WebView2.
                    if std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1")
                        && let Ok(switches) = std::env::var("MOBIUS_CEF_SWITCHES")
                    {
                        for switch in switches.split_whitespace() {
                            match switch.split_once('=') {
                                Some((name, value)) => line.append_switch_with_value(Some(&CefString::from(name)), Some(&CefString::from(value))),
                                None => line.append_switch(Some(&CefString::from(switch))),
                            }
                        }
                    }
                    let browser_process = process_type.is_none_or(|t| t.to_string().is_empty());
                    // Features Chromium is told to leave off (crate::cef_prefs::OFF_FEATURES), added to its own list.
                    if browser_process {
                        let name = CefString::from("disable-features");
                        let had = CefString::from(&line.switch_value(Some(&name))).to_string();
                        line.append_switch_with_value(Some(&name), Some(&CefString::from(crate::cef_prefs::with_features_off(&had).as_str())));
                    }
                    // Tests load a sample extension from a folder, as chrome://extensions's "Load unpacked" would.
                    if browser_process && let Some(folder) = test_extension() {
                        line.append_switch_with_value(Some(&CefString::from("load-extension")), Some(&CefString::from(folder.to_string_lossy().as_ref())));
                    }
                }
            }
            fn browser_process_handler(&self) -> Option<BrowserProcessHandler> {
                Some(MobiusProcessHandler::new(self.shared.clone(), self.watch.clone()))
            }
        }
    }

    wrap_browser_process_handler! {
        struct MobiusProcessHandler {
            shared: Arc<Shared>,
            watch: Arc<crate::gpu_watch::Watch>,
        }
        impl BrowserProcessHandler {
            // Each GPU process start is counted: one that keeps crashing turns GPU drawing off from the next start.
            fn on_before_child_process_launch(&self, command_line: Option<&mut CommandLine>) {
                let Some(line) = command_line else { return };
                let kind = CefString::from(&line.switch_value(Some(&CefString::from("type")))).to_string();
                if kind == "gpu-process" && self.watch.gpu_started(std::time::Instant::now()) {
                    eprintln!("mobius: Chromium's GPU process kept crashing; web tabs draw in software from the next start");
                }
            }

            // Windows Chromium opens by itself get a client of ours: pages open as tabs, and shutdown knows of them.
            fn default_client(&self) -> Option<Client> {
                Some(ForeignClient::new(self.shared.clone()))
            }

            fn on_context_initialized(&self) {
                // Set once here, before any tab exists. The camera, microphone, location and notifications ask (the
                // Browser shows the person a prompt, see TabPermissions; earlier versions blocked them, which this undoes);
                // MIDI's full access stays blocked.
                if let Some(context) = request_context_get_global_context() {
                    use sys::cef_content_setting_types_t as T;
                    use sys::cef_content_setting_values_t as V;
                    for kind in [T::CEF_CONTENT_SETTING_TYPE_GEOLOCATION, T::CEF_CONTENT_SETTING_TYPE_NOTIFICATIONS, T::CEF_CONTENT_SETTING_TYPE_MEDIASTREAM_MIC, T::CEF_CONTENT_SETTING_TYPE_MEDIASTREAM_CAMERA] {
                        context.set_content_setting(None, None, kind.into(), V::CEF_CONTENT_SETTING_VALUE_ASK.into());
                    }
                    context.set_content_setting(None, None, T::CEF_CONTENT_SETTING_TYPE_MIDI_SYSEX.into(), V::CEF_CONTENT_SETTING_VALUE_BLOCK.into());
                }
                hide_download_bubble(&self.shared, false);
                quiet_search_engine();
                if let Some(bridge) = self.shared.links.bridge() {
                    set_prefs(&bridge.browser_settings().chromium_prefs());
                }
                self.shared.context_ready();
            }
        }
    }

    /// Downloads show in Mobius's own Downloads list: Chromium's own bubble ("Recent download history" over the page,
    /// which stayed open a minute or more after each download) is turned off in the profile. Chromium refuses the
    /// setting until the profile is loaded, which can be after its context says it is ready, so it is tried again as
    /// each tab is made until it takes; `log` says when it was refused.
    fn hide_download_bubble(shared: &Shared, log: bool) {
        use cef::{ImplPreferenceManager as _, ImplValue as _};
        if shared.bubble_off.load(Ordering::SeqCst) {
            return;
        }
        let (Some(context), Some(mut off)) = (request_context_get_global_context(), cef::value_create()) else { return };
        off.set_bool(0);
        let mut error = CefString::default();
        if context.set_preference(Some(&CefString::from("download_bubble.partial_view_enabled")), Some(&mut off), Some(&mut error)) == 1 {
            shared.bubble_off.store(true, Ordering::SeqCst);
        } else if log {
            eprintln!("mobius: Chromium kept its download bubble on: {error}");
        }
    }

    /// Chromium's own search engine off Google, while it runs (crate::cef_prefs::SEARCH_ENGINE_PREF says why): the file
    /// written before start covers the next start, and this the one running now, through Chromium's own preference
    /// service (which keeps the setting's protection in step). An engine the profile already has that is not Google stays.
    fn quiet_search_engine() {
        use cef::{ImplDictionaryValue as _, ImplPreferenceManager as _, ImplValue as _};
        let name = CefString::from(format!("{}.{}", crate::cef_prefs::SEARCH_ENGINE_PREF.0, crate::cef_prefs::SEARCH_ENGINE_PREF.1).as_str());
        let Some(context) = request_context_get_global_context() else { return };
        let current = context.preference(Some(&name)).and_then(|v| v.dictionary()).map(|d| CefString::from(&d.string(Some(&CefString::from("url")))).to_string());
        if current.is_some_and(|url| !url.is_empty() && !url.to_ascii_lowercase().contains("google")) {
            return;
        }
        let (Some(engine), Some(mut value)) = (dictionary_value_create(), cef::value_create()) else { return };
        let wanted = crate::cef_prefs::search_engine();
        for (key, v) in wanted.as_object().into_iter().flatten() {
            let key = CefString::from(key.as_str());
            match v {
                Json::String(text) => engine.set_string(Some(&key), Some(&CefString::from(text.as_str()))),
                Json::Bool(b) => engine.set_bool(Some(&key), i32::from(*b)),
                Json::Number(n) => engine.set_int(Some(&key), n.as_i64().and_then(|n| i32::try_from(n).ok()).unwrap_or(0)),
                _ => 0,
            };
        }
        let mut engine = engine;
        value.set_dictionary(Some(&mut engine));
        let mut error = CefString::default();
        if context.set_preference(Some(&name), Some(&mut value), Some(&mut error)) != 1 {
            eprintln!("mobius: Chromium kept its own search engine: {error}");
        }
    }

    /// A file in the profile folder that says the cached files are to be removed at the next start (Clear browsing data
    /// asked for it while Chromium ran with no page open to clear them through).
    pub const CLEAR_AT_START: &str = "clear-cache-at-start";

    /// The Browser's settings as Chromium profile settings, set while it runs (on its UI thread). Chromium refuses some
    /// until the profile is loaded, or at all in the signed build; those take from the Preferences file at the next start.
    pub fn set_prefs(prefs: &[(String, Json)]) {
        use cef::ImplPreferenceManager as _;
        let Some(context) = request_context_get_global_context() else { return };
        for (name, value) in prefs {
            let Some(mut value) = to_cef(value) else { continue };
            let mut error = CefString::default();
            if context.set_preference(Some(&CefString::from(name.as_str())), Some(&mut value), Some(&mut error)) != 1 {
                eprintln!("mobius: Chromium kept {name} for the next start: {error}");
            }
        }
    }

    /// A JSON value as a CEF value.
    fn to_cef(value: &Json) -> Option<cef::Value> {
        use cef::{ImplDictionaryValue as _, ImplListValue as _, ImplValue as _};
        let out = cef::value_create()?;
        match value {
            Json::Null => out.set_null(),
            Json::Bool(b) => out.set_bool(i32::from(*b)),
            Json::Number(n) => match n.as_i64().and_then(|i| i32::try_from(i).ok()) {
                Some(i) => out.set_int(i),
                None => out.set_double(n.as_f64()?),
            },
            Json::String(text) => out.set_string(Some(&CefString::from(text.as_str()))),
            Json::Array(items) => {
                let mut list = cef::list_value_create()?;
                list.set_size(items.len());
                for (i, item) in items.iter().enumerate() {
                    let mut v = to_cef(item)?;
                    list.set_value(i, Some(&mut v));
                }
                out.set_list(Some(&mut list))
            }
            Json::Object(fields) => {
                let mut dict = cef::dictionary_value_create()?;
                for (key, item) in fields {
                    let mut v = to_cef(item)?;
                    dict.set_value(Some(&CefString::from(key.as_str())), Some(&mut v));
                }
                out.set_dictionary(Some(&mut dict))
            }
        };
        Some(out)
    }

    /// Clear browsing data, while Chromium runs: cookies through its cookie store, cached files through a page's DevTools
    /// (`Network.clearBrowserCache`), or, with no page open, at the next start.
    pub fn clear_running(shared: &Arc<Shared>, cookies: bool, cache: bool) {
        use cef::{ImplBrowser as _, ImplBrowserHost as _, ImplCookieManager as _};
        if cookies {
            shared.ui(|| {
                if let Some(manager) = cookie_manager_get_global_manager(None) {
                    manager.delete_cookies(None, None, None);
                    manager.flush_store(None);
                }
            });
        }
        if cache {
            let browser = lock(&shared.tabs).values().find_map(|t| t.browser.clone());
            match browser {
                Some(browser) => {
                    let id = shared.next_call.fetch_add(1, Ordering::SeqCst);
                    let message = json!({ "id": id, "method": "Network.clearBrowserCache", "params": {} }).to_string();
                    shared.ui(move || {
                        if let Some(host) = browser.host() {
                            host.send_dev_tools_message(Some(message.as_bytes()));
                        }
                    });
                }
                None => {
                    let _ = std::fs::write(shared.cache.join(CLEAR_AT_START), "");
                }
            }
        }
    }

    /// Whether what a page says is still about its tab: not once it was let go for the tab to rest.
    fn speaks_for_tab(shared: &Shared, browser: Option<&cef::Browser>) -> bool {
        !browser.is_some_and(|b| lock(&shared.leaving).contains(&b.identifier()))
    }

    // ---- the pieces of one tab's client ----
    wrap_client! {
        pub struct TabClient {
            shared: Arc<Shared>,
            tab: String,
        }
        impl Client {
            fn display_handler(&self) -> Option<DisplayHandler> {
                Some(TabDisplay::new(self.shared.clone(), self.tab.clone()))
            }
            fn life_span_handler(&self) -> Option<LifeSpanHandler> {
                Some(TabLifeSpan::new(self.shared.clone(), self.tab.clone()))
            }
            fn load_handler(&self) -> Option<LoadHandler> {
                Some(TabLoad::new(self.shared.clone(), self.tab.clone()))
            }
            fn request_handler(&self) -> Option<RequestHandler> {
                Some(TabRequest::new(self.shared.clone(), self.tab.clone()))
            }
            fn download_handler(&self) -> Option<DownloadHandler> {
                Some(TabDownload::new(self.shared.clone()))
            }
            fn keyboard_handler(&self) -> Option<KeyboardHandler> {
                Some(TabKeys::new(self.shared.clone(), self.tab.clone()))
            }
            fn permission_handler(&self) -> Option<PermissionHandler> {
                Some(TabPermissions::new(self.shared.clone(), self.tab.clone()))
            }
            fn find_handler(&self) -> Option<FindHandler> {
                Some(TabFind::new(self.shared.clone(), self.tab.clone()))
            }
            fn focus_handler(&self) -> Option<FocusHandler> {
                Some(TabFocus::new(self.shared.clone(), self.tab.clone()))
            }
            fn jsdialog_handler(&self) -> Option<JsdialogHandler> {
                Some(TabDialogs::new(self.shared.clone(), self.tab.clone()))
            }
            fn context_menu_handler(&self) -> Option<ContextMenuHandler> {
                Some(TabMenu::new(self.shared.clone(), self.tab.clone()))
            }
        }
    }

    // A right-click in a page opens Mobius's own menu (mobius_browser::page_menus), with the items Chromium chose for what
    // was clicked (Back, Copy link, Save image as…, spelling suggestions…). The pick runs as Chromium's own would.
    wrap_context_menu_handler! {
        struct TabMenu {
            shared: Arc<Shared>,
            tab: String,
        }
        impl ContextMenuHandler {
            fn run_context_menu(&self, _browser: Option<&mut cef::Browser>, _frame: Option<&mut Frame>, params: Option<&mut ContextMenuParams>, model: Option<&mut MenuModel>, callback: Option<&mut RunContextMenuCallback>) -> i32 {
                use cef::{ImplContextMenuParams as _, ImplMenuModel as _, ImplRunContextMenuCallback as _};
                eprintln!("mobius: page menu asked");
                let (Some(bridge), Some(params), Some(model), Some(callback)) = (self.shared.links.bridge(), params, model, callback.cloned()) else { return 0 };
                let mut items = Vec::new();
                let mut line = false;
                for at in 0..model.count() {
                    let kind = model.type_at(at);
                    if kind == MenuItemType::SEPARATOR {
                        line = true;
                        continue;
                    }
                    // Chromium's submenus (writing direction, spelling options) are left out: Mobius's menu is one list.
                    if kind == MenuItemType::SUBMENU || model.is_visible_at(at) == 0 {
                        continue;
                    }
                    let label = mobius_browser::page_menus::plain_label(&CefString::from(&model.label_at(at)).to_string());
                    items.push(mobius_browser::page_menus::Item { command: model.command_id_at(at), label, enabled: model.is_enabled_at(at) != 0, checked: model.is_checked_at(at) != 0, separated: line });
                    line = false;
                }
                let items = mobius_browser::page_menus::tidy(items);
                if items.is_empty() {
                    callback.cancel();
                    return 1;
                }
                // Words picked in a field of the page are the field's: the page's own selection does not have them.
                let selected = params.is_editable() == 0 && !CefString::from(&params.selection_text()).to_string().trim().is_empty();
                let menu = mobius_browser::page_menus::Menu { tab: self.tab.clone(), x: f64::from(params.xcoord()), y: f64::from(params.ycoord()), selected, items };
                bridge.page_menu(menu, Box::new(move |command| {
                    post_to_ui(move || match command {
                        Some(command) => callback.cont(command, EventFlags::default()),
                        None => callback.cancel(),
                    });
                }));
                1
            }
        }
    }

    // A page's alert, confirm, prompt and "Leave this page?" are asked on the Browser's strip (mobius_browser::page_asks),
    // not in Chromium's own grey box over the page. The page waits for the answer as it would for that box.
    wrap_jsdialog_handler! {
        struct TabDialogs {
            shared: Arc<Shared>,
            tab: String,
        }
        impl JsdialogHandler {
            fn on_jsdialog(&self, _browser: Option<&mut cef::Browser>, origin_url: Option<&CefString>, dialog_type: JsdialogType, message_text: Option<&CefString>, default_prompt_text: Option<&CefString>, callback: Option<&mut JsdialogCallback>, _suppress_message: Option<&mut i32>) -> i32 {
                let (Some(bridge), Some(callback)) = (self.shared.links.bridge(), callback.cloned()) else { return 0 };
                let kind = if dialog_type == JsdialogType::CONFIRM {
                    mobius_browser::page_asks::Kind::Confirm
                } else if dialog_type == JsdialogType::PROMPT {
                    mobius_browser::page_asks::Kind::Prompt
                } else {
                    mobius_browser::page_asks::Kind::Alert
                };
                let url = origin_url.map(CefString::to_string).unwrap_or_default();
                let message = message_text.map(CefString::to_string).unwrap_or_default();
                let default = default_prompt_text.map(CefString::to_string).unwrap_or_default();
                let request = mobius_browser::page_asks::Request { url: &url, kind, site: None, message: &message, default: &default };
                // Posted, never run in place: the answer can come while the bridge holds its lock.
                bridge.page_asked(&self.tab, &request, Box::new(move |reply| {
                    post_to_ui(move || callback.cont(i32::from(reply.ok), Some(&CefString::from(reply.text.as_str()))));
                }));
                1
            }
            fn on_before_unload_dialog(&self, browser: Option<&mut cef::Browser>, message_text: Option<&CefString>, is_reload: i32, callback: Option<&mut JsdialogCallback>) -> i32 {
                let (Some(bridge), Some(callback)) = (self.shared.links.bridge(), callback.cloned()) else { return 0 };
                let url = browser.and_then(|b| b.main_frame()).map(|f| CefString::from(&f.url()).to_string()).unwrap_or_default();
                let message = message_text.map(CefString::to_string).unwrap_or_default();
                let request = mobius_browser::page_asks::Request { url: &url, kind: mobius_browser::page_asks::Kind::Leave { reload: is_reload != 0 }, site: None, message: &message, default: "" };
                bridge.page_asked(&self.tab, &request, Box::new(move |reply| {
                    post_to_ui(move || callback.cont(i32::from(reply.ok), None));
                }));
                1
            }
            // The page navigated or closed: an ask it left unanswered goes away.
            fn on_reset_dialog_state(&self, _browser: Option<&mut cef::Browser>) {
                if let Some(bridge) = self.shared.links.bridge() {
                    bridge.page_ask_gone(&self.tab);
                }
            }
        }
    }

    // In split view the page clicked last takes the keys, and becomes the active tab.
    wrap_focus_handler! {
        struct TabFocus {
            shared: Arc<Shared>,
            tab: String,
        }
        impl FocusHandler {
            fn on_got_focus(&self, browser: Option<&mut cef::Browser>) {
                crate::front::page_has_keyboard(browser.and_then(|b| b.host()).map(|host| host.window_handle().0 as isize));
                let (shared, id) = (self.shared.clone(), self.tab.clone());
                later(move || {
                    if let Some(b) = shared.links.tabs() {
                        b.focused(&id);
                    }
                });
            }
        }
    }

    wrap_display_handler! {
        struct TabDisplay {
            shared: Arc<Shared>,
            tab: String,
        }
        impl DisplayHandler {
            fn on_address_change(&self, browser: Option<&mut cef::Browser>, frame: Option<&mut Frame>, url: Option<&CefString>) {
                if !speaks_for_tab(&self.shared, browser.as_deref()) {
                    return;
                }
                let main = frame.is_some_and(|f| f.is_main() != 0);
                let Some(url) = url.map(CefString::to_string).filter(|_| main) else { return };
                let (back, forward) = {
                    let mut tabs = lock(&self.shared.tabs);
                    let state = tabs.entry(self.tab.clone()).or_default();
                    state.url.clone_from(&url);
                    // A new document has a new script world; a same-page move keeps it, but making it again is cheap.
                    state.world = None;
                    (state.can_back, state.can_forward)
                };
                if let Some(bridge) = self.shared.links.bridge() {
                    bridge.site_permission_tab_moved(&self.tab, Some(&url));
                }
                let (links, id) = (self.shared.clone(), self.tab.clone());
                later(move || {
                    if let Some(b) = links.links.tabs() {
                        b.navigated(&id, &url, back, forward);
                    }
                });
            }
            fn on_title_change(&self, browser: Option<&mut cef::Browser>, title: Option<&CefString>) {
                if !speaks_for_tab(&self.shared, browser.as_deref()) {
                    return;
                }
                let title = title.map(CefString::to_string).unwrap_or_default();
                let (shared, id) = (self.shared.clone(), self.tab.clone());
                later(move || {
                    if let Some(b) = shared.links.tabs() {
                        b.titled(&id, &title);
                    }
                });
            }
        }
    }

    wrap_load_handler! {
        struct TabLoad {
            shared: Arc<Shared>,
            tab: String,
        }
        impl LoadHandler {
            // A new document in the tab: what was typed into the last one is gone with it.
            fn on_load_start(&self, browser: Option<&mut cef::Browser>, frame: Option<&mut Frame>, _transition_type: TransitionType) {
                let Some(frame) = frame.filter(|f| f.is_main() != 0) else { return };
                if !speaks_for_tab(&self.shared, browser.as_deref()) {
                    return;
                }
                // CEF draws the page see-through over a window of its own, whatever color it is asked for.
                frame.execute_java_script(Some(&CefString::from(mobius_browser::page_actions::canvas_script().as_str())), None, 0);
                let (shared, id) = (self.shared.clone(), self.tab.clone());
                later(move || {
                    if let Some(b) = shared.links.tabs() {
                        b.new_page(&id);
                    }
                });
                hide_ads(&self.shared, &self.tab, CefString::from(&frame.url()).to_string(), false);
            }
            fn on_loading_state_change(&self, browser: Option<&mut cef::Browser>, is_loading: i32, can_go_back: i32, can_go_forward: i32) {
                if !speaks_for_tab(&self.shared, browser.as_deref()) {
                    return;
                }
                let url = {
                    let mut tabs = lock(&self.shared.tabs);
                    let state = tabs.entry(self.tab.clone()).or_default();
                    state.can_back = can_go_back != 0;
                    state.can_forward = can_go_forward != 0;
                    if is_loading == 0 {
                        state.loaded = true;
                    }
                    state.url.clone()
                };
                let (shared, id) = (self.shared.clone(), self.tab.clone());
                let (back, forward, loading) = (can_go_back != 0, can_go_forward != 0, is_loading != 0);
                later(move || {
                    let Some(b) = shared.links.tabs() else { return };
                    if loading {
                        b.loading(&id, true);
                        return;
                    }
                    b.navigated(&id, &url, back, forward);
                    b.finished(&id);
                    hide_ads(&shared, &id, url.clone(), true);
                    let page_url = url.clone();
                    std::thread::spawn(move || {
                        b.back_to_place(&id);
                        crate::engine::fetch_icon(&b, &id, &page_url);
                    });
                });
            }
        }
    }

    /// Closes the boxes adverts leave in the tab's page, while the person has them blocked (mobius_host's ad_hide.rs).
    /// Nothing happens otherwise, not even a thread.
    fn hide_ads(shared: &Arc<Shared>, tab: &str, page: String, loaded: bool) {
        if let Some(bridge) = shared.links.bridge().filter(|b| b.blocks_ads()) {
            let tab = tab.to_owned();
            std::thread::spawn(move || bridge.hide_ads(&tab, &page, loaded));
        }
    }

    /// What a request is for, as the lists of what to block name it.
    fn kind_of(resource: ResourceType, navigation: bool) -> mobius_browser::ad_block::Kind {
        use mobius_browser::ad_block::Kind;
        use sys::cef_resource_type_t as Type;
        match *resource.as_ref() {
            Type::RT_SUB_FRAME | Type::RT_NAVIGATION_PRELOAD_SUB_FRAME => Kind::Frame,
            Type::RT_MAIN_FRAME | Type::RT_NAVIGATION_PRELOAD_MAIN_FRAME => Kind::Page,
            _ if navigation => Kind::Page,
            Type::RT_STYLESHEET => Kind::Style,
            Type::RT_SCRIPT => Kind::Script,
            Type::RT_IMAGE | Type::RT_FAVICON => Kind::Image,
            Type::RT_FONT_RESOURCE => Kind::Font,
            Type::RT_MEDIA => Kind::Media,
            Type::RT_OBJECT | Type::RT_PLUGIN_RESOURCE => Kind::Object,
            Type::RT_XHR => Kind::Fetch,
            Type::RT_PING | Type::RT_CSP_REPORT => Kind::Ping,
            _ => Kind::Other,
        }
    }

    // Cancels the one request it was made for: an advert or a tracker.
    wrap_resource_request_handler! {
        struct Blocked;
        impl ResourceRequestHandler {
            fn on_before_resource_load(&self, _browser: Option<&mut cef::Browser>, _frame: Option<&mut Frame>, _request: Option<&mut Request>, _callback: Option<&mut Callback>) -> ReturnValue {
                ReturnValue::CANCEL
            }
        }
    }

    wrap_request_handler! {
        struct TabRequest {
            shared: Arc<Shared>,
            tab: String,
        }
        impl RequestHandler {
            fn on_before_browse(&self, _browser: Option<&mut cef::Browser>, frame: Option<&mut Frame>, request: Option<&mut Request>, user_gesture: i32, is_redirect: i32) -> i32 {
                let Some(request) = request else { return 0 };
                let url = CefString::from(&request.url()).to_string();
                let main = frame.is_some_and(|f| f.is_main() != 0);
                // A link clicked that leaves a pinned tab's site opens in a peek; the tab stays where it is.
                if main && let Some(b) = self.shared.links.tabs()
                    && b.allows_navigation(&url)
                {
                    match b.peek_refusal(&self.tab, &url, Some(user_gesture != 0 && is_redirect == 0)) {
                        None => {
                            later(move || b.peek(Some(&url)));
                            return 1;
                        }
                        // A pinned tab's link to another site that loads in the tab: say why (the e2e log shows it).
                        Some(why) if !matches!(why, "not a pinned web tab" | "the same site" | "not a web address") => {
                            eprintln!("[peek] {url} not peeked: {why} (gesture {user_gesture}, redirect {is_redirect})");
                        }
                        Some(_) => {}
                    }
                }
                let allowed = self.shared.links.tabs().is_none_or(|b| b.allows_navigation(&url));
                i32::from(!allowed)
            }

            // Asked on the IO thread before each request the tab makes. Only a request that is to be blocked gets a
            // handler, which cancels it; every other one goes on as if this were not here (mobius_browser::ad_block).
            fn resource_request_handler(&self, browser: Option<&mut cef::Browser>, _frame: Option<&mut Frame>, request: Option<&mut Request>, is_navigation: i32, _is_download: i32, request_initiator: Option<&CefString>, _disable_default_handling: Option<&mut i32>) -> Option<ResourceRequestHandler> {
                let bridge = self.shared.links.bridge().filter(|b| b.blocks_ads())?;
                let request = request?;
                let kind = kind_of(request.resource_type(), is_navigation != 0);
                let url = CefString::from(&request.url()).to_string();
                let page = browser.and_then(|b| b.main_frame()).map(|f| CefString::from(&f.url()).to_string()).unwrap_or_default();
                let asked_by = request_initiator.map(CefString::to_string).unwrap_or_default();
                bridge.blocks_request(&self.tab, mobius_browser::ad_block::page_of(&page, &asked_by), &url, kind).then(|| Blocked::new())
            }

            // A site (or a proxy) that wants a user name and password asks on the Browser's strip, not in Chromium's box.
            fn auth_credentials(&self, browser: Option<&mut cef::Browser>, origin_url: Option<&CefString>, is_proxy: i32, host: Option<&CefString>, port: i32, realm: Option<&CefString>, _scheme: Option<&CefString>, callback: Option<&mut AuthCallback>) -> i32 {
                eprintln!("mobius: page sign-in asked by {} (proxy {is_proxy})", host.map(CefString::to_string).unwrap_or_default());
                let (Some(bridge), Some(callback)) = (self.shared.links.bridge(), callback.cloned()) else { return 0 };
                let page = browser.and_then(|b| b.main_frame()).map(|f| CefString::from(&f.url()).to_string()).unwrap_or_default();
                let url = origin_url.map(CefString::to_string).filter(|u| !u.is_empty()).unwrap_or(page);
                let realm = realm.map(CefString::to_string).unwrap_or_default();
                let proxy = (is_proxy != 0).then(|| format!("{}:{port}", host.map(CefString::to_string).unwrap_or_default()));
                let request = mobius_browser::page_asks::Request { url: &url, kind: mobius_browser::page_asks::Kind::SignIn { proxy: is_proxy != 0 }, site: proxy.as_deref(), message: &realm, default: "" };
                bridge.page_asked(&self.tab, &request, Box::new(move |reply| {
                    post_to_ui(move || {
                        if reply.ok {
                            callback.cont(Some(&CefString::from(reply.user.as_str())), Some(&CefString::from(reply.password.as_str())));
                        } else {
                            callback.cancel();
                        }
                    });
                }));
                1
            }
        }
    }

    wrap_life_span_handler! {
        struct TabLifeSpan {
            shared: Arc<Shared>,
            tab: String,
        }
        impl LifeSpanHandler {
            fn on_before_popup(&self, _browser: Option<&mut cef::Browser>, _frame: Option<&mut Frame>, _popup_id: i32, target_url: Option<&CefString>, _target_frame_name: Option<&CefString>, target_disposition: WindowOpenDisposition, _user_gesture: i32, _popup_features: Option<&PopupFeatures>, _window_info: Option<&mut WindowInfo>, _client: Option<&mut Option<Client>>, _settings: Option<&mut BrowserSettings>, _extra_info: Option<&mut Option<DictionaryValue>>, _no_javascript_access: Option<&mut i32>) -> i32 {
                if let Some(target) = target_url.map(CefString::to_string) {
                    let (shared, tab) = (self.shared.clone(), self.tab.clone());
                    // Shift+click asks for a new window: it opens in a peek instead.
                    let peek = target_disposition == WindowOpenDisposition::from(sys::cef_window_open_disposition_t::CEF_WOD_NEW_WINDOW);
                    later(move || {
                        if let Some(b) = shared.links.tabs() {
                            // A peek's page would be an ordinary one: from a private tab, the link opens as a private tab.
                            if peek && !b.is_private(&tab) { b.new_window_peek(&target) } else { b.new_window_from(&tab, &target) }
                        }
                    });
                }
                // The page never gets a window of its own: the target opens as a tab.
                1
            }

            // The page has really closed (after close_browser): it is no longer one of the open pages, so shutting down
            // waits only as long as closing takes.
            fn on_before_close(&self, browser: Option<&mut cef::Browser>) {
                if let Some(browser) = browser {
                    lock(&self.shared.by_id).remove(&browser.identifier());
                    lock(&self.shared.leaving).remove(&browser.identifier());
                }
            }

            fn on_after_created(&self, browser: Option<&mut cef::Browser>) {
                // By the first tab the profile is loaded, so the setting that failed at start takes now.
                hide_download_bubble(&self.shared, true);
                let Some(browser) = browser.cloned() else { return };
                let id = browser.identifier();
                lock(&self.shared.by_id).insert(id, self.tab.clone());
                let registration = browser.host().and_then(|host| {
                    any_size(&host);
                    let mut observer = TabDevTools::new(self.shared.clone());
                    host.add_dev_tools_message_observer(Some(&mut observer))
                });
                {
                    let mut tabs = lock(&self.shared.tabs);
                    let state = tabs.entry(self.tab.clone()).or_default();
                    state.browser = Some(browser.clone());
                    state.registration = registration;
                    // What the tab was told before it had a page.
                    if let Some(host) = browser.host() {
                        if let Some(level) = state.zoom_level.take() {
                            host.set_zoom_level(level);
                        }
                        if let Some(muted) = state.muted.take() {
                            host.set_audio_muted(i32::from(muted));
                        }
                        interface::tell_scheme(&self.shared, &host, state.dark);
                    }
                }
                // A page asking what it may do is told "denied", not "ask me", except for what the person is asked about.
                if let Some(host) = lock(&self.shared.tabs).get(&self.tab).and_then(|s| s.browser.as_ref()).and_then(|b| b.host()) {
                    for name in crate::engine::DENIED_PERMISSIONS.into_iter().filter(|n| !ASKED_PERMISSIONS.contains(n)) {
                        let id = self.shared.next_call.fetch_add(1, Ordering::SeqCst);
                        let message = serde_json::json!({ "id": id, "method": "Browser.setPermission", "params": { "permission": { "name": name }, "setting": "denied" } }).to_string();
                        host.send_dev_tools_message(Some(message.as_bytes()));
                    }
                }
                apply_layout(&self.shared);
            }
        }
    }

    wrap_dev_tools_message_observer! {
        struct TabDevTools {
            shared: Arc<Shared>,
        }
        impl DevToolsMessageObserver {
            fn on_dev_tools_method_result(&self, _browser: Option<&mut cef::Browser>, message_id: i32, success: i32, result: Option<&[u8]>) {
                let text = result.map(|r| String::from_utf8_lossy(r).into_owned()).unwrap_or_default();
                let outcome = if success != 0 { serde_json::from_str::<Json>(&text).map_err(|_| "the page answered with something unreadable".to_owned()) } else { Err("the page refused".to_owned()) };
                if let Some(sender) = lock(&self.shared.waiting).remove(&message_id) {
                    let _ = sender.send(outcome);
                }
            }
        }
    }

    wrap_download_handler! {
        struct TabDownload {
            shared: Arc<Shared>,
        }
        impl DownloadHandler {
            fn can_download(&self, _browser: Option<&mut cef::Browser>, _url: Option<&CefString>, _request_method: Option<&CefString>) -> i32 {
                1
            }
            fn on_before_download(&self, _browser: Option<&mut cef::Browser>, item: Option<&mut DownloadItem>, suggested_name: Option<&CefString>, callback: Option<&mut BeforeDownloadCallback>) -> i32 {
                let (Some(item), Some(callback)) = (item, callback) else { return 0 };
                let name = suggested_name.map(CefString::to_string).unwrap_or_default();
                let path = self.shared.links.bridge().and_then(|bridge| bridge.download_requested(&name));
                match path {
                    Some(path) => {
                        lock(&self.shared.download_paths).insert(item.id(), path.clone());
                        // "Ask where to save each file": the system's Save As box, starting at the name and folder Mobius chose.
                        let ask = self.shared.links.bridge().is_some_and(|b| b.browser_settings().ask_where_to_save);
                        callback.cont(Some(&CefString::from(path.to_string_lossy().as_ref())), i32::from(ask));
                    }
                    None => {
                        // Nothing is saved: the callback is dropped without a path, which cancels the download.
                    }
                }
                1
            }
            fn on_download_updated(&self, _browser: Option<&mut cef::Browser>, item: Option<&mut DownloadItem>, callback: Option<&mut DownloadItemCallback>) {
                let Some(item) = item else { return };
                let Some(mut path) = lock(&self.shared.download_paths).get(&item.id()).cloned() else { return };
                let bridge = self.shared.links.bridge();
                // Saved somewhere else than Mobius chose (the person picked the place): the list follows it.
                let full = PathBuf::from(CefString::from(&item.full_path()).to_string());
                if !full.as_os_str().is_empty() && full != path {
                    lock(&self.shared.download_paths).insert(item.id(), full.clone());
                    if let Some(callback) = lock(&self.shared.downloads).remove(&path) {
                        lock(&self.shared.downloads).insert(full.clone(), callback);
                    }
                    if let Some(bridge) = &bridge {
                        bridge.download_moved(&path, &full);
                    }
                    path = full;
                }
                if item.is_complete() != 0 || item.is_canceled() != 0 || (item.is_in_progress() == 0 && item.is_valid() != 0) {
                    let done = item.is_complete() != 0;
                    lock(&self.shared.download_paths).remove(&item.id());
                    lock(&self.shared.downloads).remove(&path);
                    if let Some(bridge) = bridge {
                        later(move || bridge.download_finished(&path, done));
                    }
                    return;
                }
                if let Some(callback) = callback {
                    lock(&self.shared.downloads).insert(path.clone(), callback.clone());
                }
                let (got, total) = (u64::try_from(item.received_bytes()).unwrap_or(0), u64::try_from(item.total_bytes()).unwrap_or(0));
                if let Some(bridge) = bridge {
                    later(move || bridge.download_progress(&path, got, total));
                }
            }
        }
    }

    wrap_keyboard_handler! {
        struct TabKeys {
            shared: Arc<Shared>,
            tab: String,
        }
        impl KeyboardHandler {
            fn on_pre_key_event(&self, _browser: Option<&mut cef::Browser>, event: Option<&KeyEvent>, _os_event: Option<&mut sys::MSG>, _is_keyboard_shortcut: Option<&mut i32>) -> i32 {
                let Some(event) = event else { return 0 };
                if event.type_ != KeyEventType::from(sys::cef_key_event_type_t::KEYEVENT_RAWKEYDOWN) {
                    return 0;
                }
                // Escape in a peek closes it.
                if u32::try_from(event.windows_key_code).ok() == Some(crate::engine::ESCAPE)
                    && let Some(b) = self.shared.links.tabs().filter(|b| b.is_peek(&self.tab))
                {
                    later(move || b.peek(None));
                    return 1;
                }
                let (control, alt, shift) = (event.modifiers & 4 != 0, event.modifiers & 8 != 0, event.modifiers & 2 != 0);
                let key = u32::try_from(event.windows_key_code).unwrap_or(0);
                // Something typed into a field (a character, or Ctrl+V): the page may hold the only copy, so it never rests.
                if event.focus_on_editable_field != 0 && !alt && (!control || key == u32::from(b'V')) && (key == 0x20 || key >= 0x30) {
                    let (shared, id) = (self.shared.clone(), self.tab.clone());
                    later(move || {
                        if let Some(b) = shared.links.tabs() {
                            b.typed(&id);
                        }
                    });
                }
                // Ctrl+Shift+N opens a private tab, as in Chrome (whose own incognito window it would otherwise open).
                if control && shift && !alt && key == u32::from(b'N')
                    && let Some(b) = self.shared.links.tabs()
                {
                    later(move || {
                        b.open_private(None);
                    });
                    return 1;
                }
                let Some(bridge) = self.shared.links.bridge() else { return 0 };
                i32::from(bridge.page_key(key, control, alt, shift))
            }
        }
    }

    /// What the person is asked about rather than refused, in the web platform's names.
    const ASKED_PERMISSIONS: [&str; 4] = ["geolocation", "notifications", "camera", "microphone"];

    /// Chromium's prompt kinds, as the Browser names them. Anything else is refused without asking.
    const PROMPT_KINDS: [(u32, &str); 4] = [
        (sys::cef_permission_request_types_t::CEF_PERMISSION_TYPE_CAMERA_STREAM as u32, "camera"),
        (sys::cef_permission_request_types_t::CEF_PERMISSION_TYPE_MIC_STREAM as u32, "microphone"),
        (sys::cef_permission_request_types_t::CEF_PERMISSION_TYPE_GEOLOCATION as u32, "location"),
        (sys::cef_permission_request_types_t::CEF_PERMISSION_TYPE_NOTIFICATIONS as u32, "notifications"),
    ];
    /// getUserMedia's kinds: the screen's picture and sound are one choice, "screen".
    const MEDIA_KINDS: [(u32, &str); 4] = [
        (sys::cef_media_access_permission_types_t::CEF_MEDIA_PERMISSION_DEVICE_VIDEO_CAPTURE as u32, "camera"),
        (sys::cef_media_access_permission_types_t::CEF_MEDIA_PERMISSION_DEVICE_AUDIO_CAPTURE as u32, "microphone"),
        (sys::cef_media_access_permission_types_t::CEF_MEDIA_PERMISSION_DESKTOP_VIDEO_CAPTURE as u32, "screen"),
        (sys::cef_media_access_permission_types_t::CEF_MEDIA_PERMISSION_DESKTOP_AUDIO_CAPTURE as u32, "screen"),
    ];

    fn kinds_of(bits: u32, table: &[(u32, &str)]) -> Vec<String> {
        let mut kinds: Vec<String> = Vec::new();
        for (bit, kind) in table {
            if bits & bit != 0 && !kinds.iter().any(|k| k == kind) {
                kinds.push((*kind).to_owned());
            }
        }
        kinds
    }

    /// Takes back what `origin` was allowed for `kinds`: Chromium keeps every grant it is given, so one allowed this time
    /// only, or forgotten in the Browser's settings, is set back to asking.
    pub fn take_back(shared: &Arc<Shared>, origin: &str, kinds: &[String]) {
        use sys::cef_content_setting_types_t as T;
        let types: Vec<T> = kinds
            .iter()
            .filter_map(|k| match k.as_str() {
                "camera" => Some(T::CEF_CONTENT_SETTING_TYPE_MEDIASTREAM_CAMERA),
                "microphone" => Some(T::CEF_CONTENT_SETTING_TYPE_MEDIASTREAM_MIC),
                "location" => Some(T::CEF_CONTENT_SETTING_TYPE_GEOLOCATION),
                "notifications" => Some(T::CEF_CONTENT_SETTING_TYPE_NOTIFICATIONS),
                _ => None,
            })
            .collect();
        if types.is_empty() {
            return;
        }
        let url = format!("{origin}/");
        shared.ui(move || {
            if let Some(context) = request_context_get_global_context() {
                let url = CefString::from(url.as_str());
                for kind in types {
                    context.set_content_setting(Some(&url), Some(&url), kind.into(), sys::cef_content_setting_values_t::CEF_CONTENT_SETTING_VALUE_DEFAULT.into());
                }
            }
        });
    }

    wrap_permission_handler! {
        struct TabPermissions {
            shared: Arc<Shared>,
            tab: String,
        }
        impl PermissionHandler {
            // Location and notifications (and, in Chrome's style, the camera and microphone): the Browser asks the person,
            // or answers from what they chose for the site before. Anything else a page asks for is refused.
            fn on_show_permission_prompt(&self, _browser: Option<&mut cef::Browser>, _prompt_id: u64, requesting_origin: Option<&CefString>, requested_permissions: u32, callback: Option<&mut PermissionPromptCallback>) -> i32 {
                let Some(callback) = callback.cloned() else { return 1 };
                let known: u32 = PROMPT_KINDS.iter().map(|(bit, _)| bit).fold(0, |a, b| a | b);
                let bridge = self.shared.links.bridge().filter(|_| requested_permissions & !known == 0);
                let (Some(bridge), Some(origin)) = (bridge, requesting_origin.map(CefString::to_string)) else {
                    callback.cont(sys::cef_permission_request_result_t::CEF_PERMISSION_RESULT_DENY.into());
                    return 1;
                };
                let kinds = kinds_of(requested_permissions, &PROMPT_KINDS);
                let wanted = kinds.len();
                // Posted, never run in place: the answer comes while the bridge holds its permissions lock, and closing the
                // prompt calls on_dismiss_permission_prompt, which takes it again.
                bridge.site_permission_requested(&self.tab, &origin, kinds, Box::new(move |allowed| {
                    post_to_ui(move || {
                        use sys::cef_permission_request_result_t as R;
                        callback.cont(if allowed.len() == wanted { R::CEF_PERMISSION_RESULT_ACCEPT.into() } else { R::CEF_PERMISSION_RESULT_DENY.into() });
                    });
                }));
                1
            }
            fn on_dismiss_permission_prompt(&self, _browser: Option<&mut cef::Browser>, _prompt_id: u64, _result: PermissionRequestResult) {
                if let Some(bridge) = self.shared.links.bridge() {
                    bridge.site_permission_prompt_gone(&self.tab);
                }
            }
            // The camera, microphone and screen for getUserMedia and getDisplayMedia: asked or answered as above, and
            // only what was allowed is given.
            fn on_request_media_access_permission(&self, _browser: Option<&mut cef::Browser>, _frame: Option<&mut Frame>, requesting_origin: Option<&CefString>, requested_permissions: u32, callback: Option<&mut MediaAccessCallback>) -> i32 {
                let Some(callback) = callback.cloned() else { return 1 };
                let (Some(bridge), Some(origin)) = (self.shared.links.bridge(), requesting_origin.map(CefString::to_string)) else {
                    callback.cancel();
                    return 1;
                };
                bridge.site_permission_requested(&self.tab, &origin, kinds_of(requested_permissions, &MEDIA_KINDS), Box::new(move |allowed| {
                    let mask = MEDIA_KINDS.iter().filter(|(_, kind)| allowed.iter().any(|a| a == kind)).map(|(bit, _)| bit).fold(0, |a, b| a | b) & requested_permissions;
                    post_to_ui(move || if mask == 0 { callback.cancel() } else { callback.cont(mask) });
                }));
                1
            }
        }
    }

    wrap_find_handler! {
        struct TabFind {
            shared: Arc<Shared>,
            tab: String,
        }
        impl FindHandler {
            fn on_find_result(&self, _browser: Option<&mut cef::Browser>, _identifier: i32, count: i32, _selection_rect: Option<&Rect>, _active_match_ordinal: i32, final_update: i32) {
                if final_update == 0 {
                    return;
                }
                let (shared, id) = (self.shared.clone(), self.tab.clone());
                let matches = u64::try_from(count).unwrap_or(0);
                // Chromium's own number for the current match runs a step behind when the page is out of sight, so the number is
                // worked out here: a new search starts at the first match, and each step moves one along (wrapping round).
                let active = {
                    let mut finds = lock(&self.shared.finds);
                    let state = finds.entry(self.tab.clone()).or_default();
                    let now = mobius_browser::find::current_match(matches, state.active, state.step);
                    state.active = now;
                    now
                };
                later(move || {
                    if let Some(b) = shared.links.tabs() {
                        b.found(&id, active, matches);
                    }
                });
            }
        }
    }

    /// Moves every tab's window to where it belongs: the shown one at its place, the rest out of sight.
    pub fn apply_layout(shared: &Arc<Shared>) {
        // A tab shown for the first time gets its page now.
        let shown: Vec<String> = lock(&shared.shown).iter().map(|(id, _)| id.clone()).collect();
        for id in shown {
            make_page(shared, &id);
        }
        let shared = shared.clone();
        let again = shared.clone();
        again.ui(move || {
            use windows::Win32::Foundation::HWND;
            use windows::Win32::Graphics::Gdi::{CreateRoundRectRgn, SetWindowRgn};
            use windows::Win32::UI::WindowsAndMessaging::{HWND_TOP, IsWindowVisible, SW_HIDE, SW_SHOW, SWP_NOACTIVATE, SetWindowPos, ShowWindow};
            let shown = lock(&shared.shown).clone();
            let (zoom, scale) = (*lock(&shared.zoom), (shared.scale)());
            let holes: Vec<Bounds> = shown.iter().map(|(_, b)| *b).collect();
            cut_hole_in_interface(shared.window, &holes, zoom * scale);
            let tabs = lock(&shared.tabs);
            for (id, state) in tabs.iter() {
                let Some(host) = state.browser.as_ref().and_then(|b| b.host()) else { continue };
                let handle = HWND(host.window_handle().0.cast());
                match shown.iter().find(|(s, _)| s == id).map(|(_, b)| *b) {
                    Some(b) => {
                        let to_pixels = |v: i32| (f64::from(v) * zoom * scale).round() as i32;
                        // SAFETY: `handle` is the window CEF made for this tab; the calls only move and show it.
                        let was_shown = unsafe { IsWindowVisible(handle) }.as_bool();
                        // SAFETY: as above.
                        unsafe {
                            // On top: the interface's own view fills the window and would otherwise hide the page.
                            let _ = SetWindowPos(handle, Some(HWND_TOP), to_pixels(b.x), to_pixels(b.y), to_pixels(b.width), to_pixels(b.height), SWP_NOACTIVATE);
                            // The page sits in a rounded frame: its own corners are cut to match (the frame's inner radius is 7 points: `--radius-panel` less its 1-point border).
                            let radius = (PAGE_RADIUS * zoom * scale * 2.0).round() as i32;
                            let region = CreateRoundRectRgn(0, 0, to_pixels(b.width) + 1, to_pixels(b.height) + 1, radius, radius);
                            SetWindowRgn(handle, Some(region), true);
                            let _ = ShowWindow(handle, SW_SHOW);
                        }
                        host.was_resized();
                        // Mobius's window may have moved while this page was out of sight.
                        if !was_shown {
                            host.notify_move_or_resize_started();
                        }
                    }
                    // SAFETY: as above.
                    _ => unsafe {
                        let _ = ShowWindow(handle, SW_HIDE);
                    },
                }
            }
        });
    }

    /// Tells the pages of a window that it moved. Windows says so only to the window itself, not to what is inside it:
    /// a page would go on believing it is where it was, and open its own menus and lists there.
    pub fn moved(shared: &Arc<Shared>, label: &str) {
        let shown: Vec<String> = if label == "main" { lock(&shared.shown).iter().map(|(id, _)| id.clone()).collect() } else { Vec::new() };
        let pages: Vec<cef::Browser> = {
            let tabs = lock(&shared.tabs);
            shown.iter().filter_map(|id| tabs.get(id)?.browser.clone()).chain(interface::browser(shared, label)).collect()
        };
        shared.ui(move || {
            for host in pages.iter().filter_map(|b| b.host()) {
                host.notify_move_or_resize_started();
            }
        });
    }

    /// Lets a page be as large as the Mobius window. Windows keeps every window with a frame style, Chromium's included,
    /// to about the size of the whole desktop, so in a Mobius window larger than that the page stopped short of its
    /// edges. Called on CEF's UI thread, which the page's windows belong to.
    pub fn any_size(host: &BrowserHost) {
        use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
        use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
        use windows::Win32::UI::WindowsAndMessaging::{GW_CHILD, GW_HWNDNEXT, GetWindow, MINMAXINFO, WM_GETMINMAXINFO};
        unsafe extern "system" fn unlimited(window: HWND, message: u32, w: WPARAM, l: LPARAM, _id: usize, _data: usize) -> LRESULT {
            // SAFETY: passes the message on, then changes the structure Windows sent with it, which is ours to fill in.
            unsafe {
                let answer = DefSubclassProc(window, message, w, l);
                if message == WM_GETMINMAXINFO && let Some(limits) = (l.0 as *mut MINMAXINFO).as_mut() {
                    limits.ptMaxTrackSize.x = i32::from(i16::MAX);
                    limits.ptMaxTrackSize.y = i32::from(i16::MAX);
                }
                answer
            }
        }
        let page = HWND(host.window_handle().0.cast());
        // A tab's window is Chromium's own; the interface's is CEF's, with Chromium's inside it.
        // SAFETY: windows of this thread that CEF just made; Windows drops the subclass with each window.
        unsafe {
            let _ = SetWindowSubclass(page, Some(unlimited), 2, 0);
            let mut inside = GetWindow(page, GW_CHILD).ok();
            while let Some(window) = inside {
                let _ = SetWindowSubclass(window, Some(unlimited), 2, 0);
                inside = GetWindow(window, GW_HWNDNEXT).ok();
            }
        }
    }

    /// Closes a tab's page. CEF answers a close by telling the top-level window above the page to close, and that would be
    /// the Mobius window: so the page is first moved under a throwaway hidden window that takes the message instead.
    pub fn close_page(host: &cef::BrowserHost) {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{CreateWindowExW, SetParent, WS_EX_TOOLWINDOW, WS_POPUP};
        use windows::core::w;
        let page = HWND(host.window_handle().0.cast());
        // SAFETY: a hidden window of a system class, made only to receive the close message; the page window is ours.
        unsafe {
            if let Ok(catcher) = CreateWindowExW(WS_EX_TOOLWINDOW, w!("STATIC"), w!(""), WS_POPUP, 0, 0, 0, 0, None, None, None, None) {
                let _ = SetParent(page, Some(catcher));
            }
        }
        host.close_browser(1);
    }

    /// The interface's own web view fills the window and is drawn above every other child window, whatever their order. So
    /// the part of it where a page goes is cut away (a window region), and the page shows through. No page: the view is whole again.
    fn cut_hole_in_interface(parent: isize, holes: &[Bounds], scale: f64) {
        use windows::Win32::Foundation::{HWND, LPARAM, RECT};
        use windows::core::BOOL;
        use windows::Win32::Graphics::Gdi::{CombineRgn, CreateRectRgn, CreateRoundRectRgn, DeleteObject, HGDIOBJ, RGN_DIFF, SetWindowRgn};
        use windows::Win32::UI::WindowsAndMessaging::{EnumChildWindows, GetClassNameW, GetClientRect};

        unsafe extern "system" fn find(window: HWND, found: LPARAM) -> BOOL {
            let mut name = [0u16; 32];
            // SAFETY: `name` is a buffer we own; `found` points at the `Option<HWND>` passed in below, alive for the whole call.
            unsafe {
                let length = usize::try_from(GetClassNameW(window, &mut name)).unwrap_or(0);
                if String::from_utf16_lossy(&name[..length]) == "WRY_WEBVIEW" {
                    *(found.0 as *mut Option<HWND>) = Some(window);
                    return BOOL(0);
                }
            }
            BOOL(1)
        }

        let mut interface: Option<HWND> = None;
        // SAFETY: the parent is the Mobius window; the callback only reads window class names and writes `interface`.
        unsafe {
            let _ = EnumChildWindows(Some(HWND(parent as *mut _)), Some(find), LPARAM(&mut interface as *mut _ as isize));
        }
        let Some(interface) = interface else { return };
        let _ = scale;
        // SAFETY: regions are created here and handed to the system (which owns the outer one afterwards); the hole is freed.
        unsafe {
            if holes.is_empty() {
                let _ = SetWindowRgn(interface, None, true);
                return;
            }
            let mut client = RECT::default();
            if GetClientRect(interface, &mut client).is_err() {
                return;
            }
            let to_px = |v: i32| (f64::from(v) * scale).round() as i32;
            let outer = CreateRectRgn(0, 0, client.right, client.bottom);
            // Rounded like the page itself, so the frame's own (dark) corners show instead of the window's.
            let radius = (PAGE_RADIUS * scale * 2.0).round() as i32;
            // One hole per page showing: two in split view.
            for hole in holes {
                let cut = CreateRoundRectRgn(to_px(hole.x), to_px(hole.y), to_px(hole.x) + to_px(hole.width) + 1, to_px(hole.y) + to_px(hole.height) + 1, radius, radius);
                CombineRgn(Some(outer), Some(outer), Some(cut), RGN_DIFF);
                let _ = DeleteObject(HGDIOBJ(cut.0));
            }
            SetWindowRgn(interface, Some(outer), true);
        }
    }

    /// Whether Chromium has been started (by the first page made).
    pub fn started(shared: &Shared) -> bool {
        lock(&shared.start).is_none()
    }

    /// Opens a tab. While Chromium is not running yet and the tab is not shown, its page waits (`TabState::pending`):
    /// the tabs a start restores cost nothing until the Browser shows them, as Chrome restores tabs.
    pub fn open(shared: &Arc<Shared>, tab: &str, url: &str) {
        let shown = lock(&shared.shown).iter().any(|(id, _)| id == tab);
        lock(&shared.tabs).entry(tab.to_owned()).or_default().pending = Some(url.to_owned());
        if started(shared) || shown {
            make_page(shared, tab);
            return;
        }
        // Not loading anything: the tab says so, with the address it will open.
        let (shared, id, url) = (shared.clone(), tab.to_owned(), url.to_owned());
        later(move || {
            if let Some(b) = shared.links.tabs() {
                b.navigated(&id, &url, false, false);
                b.loading(&id, false);
            }
        });
    }

    /// Opens a private tab: as `open`, and its page is made in the private request context.
    pub fn open_private(shared: &Arc<Shared>, tab: &str, url: &str) {
        lock(&shared.tabs).entry(tab.to_owned()).or_default().private = true;
        open(shared, tab, url);
    }

    /// The private tabs' request context, made the first time (on Chromium's UI thread). An empty `cache_path` is what
    /// makes it keep everything in memory: Chrome's off-the-record profile.
    fn private_context(shared: &Shared) -> Option<RequestContext> {
        let mut private = lock(&shared.private);
        if private.is_none() {
            *private = request_context_create_context(Some(&RequestContextSettings::default()), None::<&mut RequestContextHandler>);
        }
        private.clone()
    }

    /// A tab closed: once no private tab is left, the private context is let go, and with it every cookie and cache
    /// entry the private tabs had.
    pub fn private_closed(shared: &Shared) {
        if !lock(&shared.tabs).values().any(|t| t.private) {
            lock(&shared.private).take();
        }
    }

    /// Makes the page of a tab that is waiting for one (see `open`), starting Chromium first if it is not running yet.
    pub fn make_page(shared: &Arc<Shared>, tab: &str) {
        let Some((url, private)) = lock(&shared.tabs).get_mut(tab).and_then(|s| s.pending.take().map(|u| (u, s.private))) else { return };
        let start = lock(&shared.start).take();
        if let Some(start) = start {
            start();
        }
        let (shared, tab) = (shared.clone(), tab.to_owned());
        let again = shared.clone();
        again.ui(move || {
            let mut client = TabClient::new(shared.clone(), tab);
            let info = WindowInfo { runtime_style: RuntimeStyle::CHROME, ..Default::default() }.set_as_child(sys::HWND(shared.window as *mut _), &Rect { x: 0, y: 0, width: 1, height: 1 });
            let info = WindowInfo { style: info.style & !windows::Win32::UI::WindowsAndMessaging::WS_VISIBLE.0, ..info };
            let mut context = if private { private_context(&shared) } else { None };
            if private && context.is_none() {
                // Never an ordinary page for a private tab: it stays empty rather than keep what it visits.
                eprintln!("mobius: the private request context could not be made");
                return;
            }
            browser_host_create_browser(Some(&info), Some(&mut client), Some(&CefString::from(url.as_str())), Some(&BrowserSettings::default()), None::<&mut DictionaryValue>, context.as_mut());
        });
    }

    /// A tab about to be used (read, pictured, printed): its page is made if it was waiting, and has loaded, within `wait`.
    pub fn wake(shared: &Arc<Shared>, tab: &str, wait: Duration) {
        let was_waiting = lock(&shared.tabs).get(tab).is_some_and(|s| s.pending.is_some());
        if !was_waiting {
            return;
        }
        make_page(shared, tab);
        let began = std::time::Instant::now();
        while began.elapsed() < wait {
            let ready = lock(&shared.tabs).get(tab).is_none_or(|s| s.browser.is_some() && s.loaded);
            if ready {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    // ---- an extension's popup: its toolbar page in a small window of its own below its button ----
    wrap_client! {
        pub struct PopupClient {
            shared: Arc<Shared>,
            extension: String,
        }
        impl Client {
            fn life_span_handler(&self) -> Option<LifeSpanHandler> {
                Some(PopupLifeSpan::new(self.shared.clone(), self.extension.clone()))
            }
            fn keyboard_handler(&self) -> Option<KeyboardHandler> {
                Some(PopupKeys::new())
            }
        }
    }

    wrap_life_span_handler! {
        struct PopupLifeSpan {
            shared: Arc<Shared>,
            extension: String,
        }
        impl LifeSpanHandler {
            fn on_after_created(&self, browser: Option<&mut cef::Browser>) {
                if let Some(browser) = browser.cloned() {
                    let window = browser.host().map(|host| top_window(&host));
                    *lock(&self.shared.popup) = Some((self.extension.clone(), browser));
                    if let Some(window) = window {
                        close_on_click_away(&self.shared, window);
                    }
                }
            }
            fn on_before_close(&self, browser: Option<&mut cef::Browser>) {
                let Some(browser) = browser else { return };
                let mut popup = lock(&self.shared.popup);
                if popup.as_ref().is_some_and(|(_, b)| b.identifier() == browser.identifier()) {
                    *popup = None;
                }
            }
        }
    }

    // ---- Chromium's own page for an extension, in a window of its own (and any window Chromium opens by itself): only
    // kept track of, to close it at the end ----
    wrap_client! {
        pub struct ManagerClient {
            shared: Arc<Shared>,
        }
        impl Client {
            fn life_span_handler(&self) -> Option<LifeSpanHandler> {
                Some(ManagerLifeSpan::new(self.shared.clone()))
            }
        }
    }

    wrap_life_span_handler! {
        struct ManagerLifeSpan {
            shared: Arc<Shared>,
        }
        impl LifeSpanHandler {
            fn on_after_created(&self, browser: Option<&mut cef::Browser>) {
                if let Some(browser) = browser.cloned() {
                    lock(&self.shared.managers).insert(browser.identifier(), browser);
                }
            }
            fn on_before_close(&self, browser: Option<&mut cef::Browser>) {
                if let Some(browser) = browser {
                    lock(&self.shared.managers).remove(&browser.identifier());
                }
            }
        }
    }

    // Escape closes the popup, as in Chrome.
    wrap_keyboard_handler! {
        struct PopupKeys {
        }
        impl KeyboardHandler {
            fn on_pre_key_event(&self, browser: Option<&mut cef::Browser>, event: Option<&KeyEvent>, _os_event: Option<&mut sys::MSG>, _is_keyboard_shortcut: Option<&mut i32>) -> i32 {
                let Some(event) = event else { return 0 };
                if event.type_ != KeyEventType::from(sys::cef_key_event_type_t::KEYEVENT_RAWKEYDOWN) || u32::try_from(event.windows_key_code).ok() != Some(crate::engine::ESCAPE) {
                    return 0;
                }
                if let Some(host) = browser.and_then(|b| b.host()) {
                    host.close_browser(1);
                }
                1
            }
        }
    }

    /// Opens `url` (an extension's popup page) in a borderless window below the button at `at` (points in the Mobius
    /// window), its right edge lined up with the button's. Opening it again while it shows closes it, like the button
    /// in Chrome. Another extension's popup takes its place.
    pub fn open_popup(shared: &Arc<Shared>, extension: &str, url: &str, at: Bounds) {
        // A popup needs Chromium running, as a page does.
        let start = lock(&shared.start).take();
        if let Some(start) = start {
            start();
        }
        let (shared, extension, url) = (shared.clone(), extension.to_owned(), url.to_owned());
        let again = shared.clone();
        again.ui(move || {
            use windows::Win32::Foundation::{HWND, POINT};
            use windows::Win32::Graphics::Gdi::ClientToScreen;
            use windows::Win32::UI::WindowsAndMessaging::{WS_BORDER, WS_CLIPCHILDREN, WS_EX_TOOLWINDOW, WS_POPUP, WS_VISIBLE};
            // A click on the open popup's own button first takes the focus from the popup, which closes it: that click
            // only closes it, as in Chrome.
            let away = lock(&shared.popup_away).take();
            if away.is_some_and(|(was, when)| was == extension && when.elapsed() < Duration::from_millis(500)) {
                return;
            }
            if let Some((was, browser)) = lock(&shared.popup).take() {
                if let Some(host) = browser.host() {
                    host.close_browser(1);
                }
                if was == extension {
                    return;
                }
            }
            let scale = (shared.scale)();
            let px = |v: i32| (f64::from(v) * scale).round() as i32;
            let (width, height) = (px(360), px(540));
            let mut corner = POINT { x: px(at.x + at.width) - width, y: px(at.y + at.height) + px(4) };
            // SAFETY: turns a point in the Mobius window into one on the screen; the window is ours and alive.
            unsafe {
                let _ = ClientToScreen(HWND(shared.window as *mut _), &mut corner);
            }
            // Alloy style, so the popup is not a tab of its own: in Chrome style it would be the "active tab" an
            // extension asks for, and a password manager would try to fill its own popup instead of the page.
            let info = WindowInfo { runtime_style: RuntimeStyle::ALLOY, ..Default::default() }.set_as_popup(sys::HWND(shared.window as *mut _), "");
            let info = WindowInfo {
                style: (WS_POPUP | WS_BORDER | WS_CLIPCHILDREN | WS_VISIBLE).0,
                ex_style: WS_EX_TOOLWINDOW.0,
                bounds: Rect { x: corner.x.max(0), y: corner.y, width, height },
                ..info
            };
            let mut client = PopupClient::new(shared.clone(), extension);
            browser_host_create_browser(Some(&info), Some(&mut client), Some(&CefString::from(url.as_str())), Some(&BrowserSettings::default()), None::<&mut DictionaryValue>, None::<&mut RequestContext>);
        });
    }

    /// The top-level window a browser's page is in.
    fn top_window(host: &cef::BrowserHost) -> isize {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{GA_ROOT, GetAncestor};
        // SAFETY: asks Windows about a window CEF made and still has open.
        unsafe { GetAncestor(HWND(host.window_handle().0.cast()), GA_ROOT).0 as isize }
    }

    /// Chrome closes an extension's popup as soon as the person clicks anywhere else; so does this one, when its window
    /// stops being the active one. It is made the active one first, so that it can stop being it.
    fn close_on_click_away(shared: &Arc<Shared>, window: isize) {
        use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
        use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
        use windows::Win32::UI::WindowsAndMessaging::{SetForegroundWindow, WA_INACTIVE, WM_ACTIVATE};
        static SHARED: OnceLock<Weak<Shared>> = OnceLock::new();
        let _ = SHARED.set(Arc::downgrade(shared));

        unsafe extern "system" fn away(window: HWND, message: u32, w: WPARAM, l: LPARAM, _id: usize, _data: usize) -> LRESULT {
            if message == WM_ACTIVATE && (w.0 & 0xFFFF) as u32 == WA_INACTIVE
                && let Some(shared) = SHARED.get().and_then(Weak::upgrade)
            {
                close_popup_away(&shared, window.0 as isize);
            }
            // SAFETY: hands the message on to the window's own procedure, with what it came with.
            unsafe { DefSubclassProc(window, message, w, l) }
        }

        // SAFETY: the popup's window is alive (it was just made, on this thread); the procedure only reads `SHARED`.
        unsafe {
            let window = HWND(window as *mut _);
            let _ = SetWindowSubclass(window, Some(away), 1, 0);
            let _ = SetForegroundWindow(window);
        }
    }

    /// The popup in `window` lost the focus: it closes, unless another popup has already taken its place.
    fn close_popup_away(shared: &Arc<Shared>, window: isize) {
        let mut popup = lock(&shared.popup);
        let current = popup.as_ref().and_then(|(_, b)| b.host()).is_some_and(|host| top_window(&host) == window);
        if !current {
            return;
        }
        let Some((extension, browser)) = popup.take() else { return };
        drop(popup);
        *lock(&shared.popup_away) = Some((extension, std::time::Instant::now()));
        // Closed after this message is handled, not from inside it.
        let mut task = UiTask::new(Arc::new(Mutex::new(Some(Box::new(move || {
            if let Some(host) = browser.host() {
                host.close_browser(1);
            }
        }) as Work))));
        post_task(ThreadId::UI, Some(&mut task));
    }

    /// Closes the popup if its extension is no longer among the `installed` ones (removed or turned off).
    pub fn close_popup_unless(shared: &Arc<Shared>, installed: &[String]) {
        let gone = {
            let mut popup = lock(&shared.popup);
            if popup.as_ref().is_some_and(|(extension, _)| !installed.contains(extension)) { popup.take() } else { None }
        };
        if let Some((_, browser)) = gone {
            shared.ui(move || {
                if let Some(host) = browser.host() {
                    host.close_browser(1);
                }
            });
        }
    }

    // ---- a window Chromium opens by itself (an extension's chrome.tabs.create, such as a welcome page after install) ----
    wrap_client! {
        pub struct ForeignClient {
            shared: Arc<Shared>,
        }
        impl Client {
            fn life_span_handler(&self) -> Option<LifeSpanHandler> {
                Some(ManagerLifeSpan::new(self.shared.clone()))
            }
            fn request_handler(&self) -> Option<RequestHandler> {
                Some(ForeignRequest::new(self.shared.clone()))
            }
        }
    }

    wrap_request_handler! {
        struct ForeignRequest {
            shared: Arc<Shared>,
        }
        impl RequestHandler {
            // A web page opens as a Mobius tab instead, and the window closes. Chromium's empty new tab page (which
            // an install from the Web Store can leave behind, as "New Tab - Chromium") closes too: Mobius has its own.
            // Anything else (an extension's own page) stays in its window, which is closed before CEF shuts down.
            fn on_before_browse(&self, browser: Option<&mut cef::Browser>, frame: Option<&mut Frame>, request: Option<&mut Request>, _user_gesture: i32, _is_redirect: i32) -> i32 {
                let (Some(browser), Some(request)) = (browser, request) else { return 0 };
                let url = CefString::from(&request.url()).to_string();
                let main = frame.is_some_and(|f| f.is_main() != 0);
                let web = url.starts_with("https://") || url.starts_with("http://");
                let empty = is_new_tab_page(&url);
                if !main || !(web || empty) {
                    return 0;
                }
                if web {
                    let Some(tabs) = self.shared.links.tabs() else { return 0 };
                    later(move || tabs.new_window(&url));
                }
                let browser = browser.clone();
                let mut task = UiTask::new(Arc::new(Mutex::new(Some(Box::new(move || {
                    if let Some(host) = browser.host() {
                        host.close_browser(1);
                    }
                }) as Work))));
                post_task(ThreadId::UI, Some(&mut task));
                1
            }
        }
    }

    /// Chromium's own new tab page, empty in Mobius.
    fn is_new_tab_page(url: &str) -> bool {
        ["chrome://newtab", "chrome://new-tab-page", "chrome-search://local-ntp"].iter().any(|p| url.starts_with(p))
    }

    /// Opens Chromium's own details page for an extension (its permissions, site access, and Remove) in an ordinary
    /// window of its own. Chrome style, as the page is one of Chrome's; it is never a tab,
    /// so Mobius's tools cannot reach it.
    pub fn open_manager(shared: &Arc<Shared>, extension: &str) {
        let start = lock(&shared.start).take();
        if let Some(start) = start {
            start();
        }
        let url = format!("chrome://extensions/?id={extension}");
        let (shared, again) = (shared.clone(), shared.clone());
        again.ui(move || {
            let scale = (shared.scale)();
            let px = |v: i32| (f64::from(v) * scale).round() as i32;
            // Not owned by the Mobius window: Windows destroys owned windows with their owner, behind Chromium's back,
            // and CEF then waits for ever on shutdown for a window it never saw close. Shutdown closes it properly.
            let info = WindowInfo { runtime_style: RuntimeStyle::CHROME, ..Default::default() }.set_as_popup(sys::HWND(std::ptr::null_mut()), "Extension");
            let info = WindowInfo { bounds: Rect { x: px(120), y: px(80), width: px(900), height: px(720) }, ..info };
            let mut client = ManagerClient::new(shared.clone());
            browser_host_create_browser(Some(&info), Some(&mut client), Some(&CefString::from(url.as_str())), Some(&BrowserSettings::default()), None::<&mut DictionaryValue>, None::<&mut RequestContext>);
        });
    }

    pub fn with_browser<T>(shared: &Shared, tab: &str, f: impl FnOnce(&cef::Browser) -> T) -> Option<T> {
        lock(&shared.tabs).get(tab).and_then(|s| s.browser.as_ref()).map(f)
    }

    pub fn initialize_cef(shared: &Arc<Shared>, cache: &Path) -> bool {
        let args = cef::args::Args::new();
        crate::cef_prefs::quiet_profiles_on_disk(cache);
        // The Browser's settings, in the profile before Chromium reads it; and what "clear when Mobius closes" (or a
        // Clear browsing data that came while no page was open) left to remove, if Mobius closed before it could.
        if let Some(bridge) = shared.links.bridge() {
            let settings = bridge.browser_settings();
            crate::cef_settings::write_prefs_on_disk(cache, &settings.chromium_prefs());
            let marked = cache.join(CLEAR_AT_START).exists();
            if settings.clear_on_exit || marked {
                crate::cef_settings::clear_on_disk(cache, settings.clear_on_exit, true);
                let _ = std::fs::remove_file(cache.join(CLEAR_AT_START));
            }
        }
        let cache_text = cache.to_string_lossy().into_owned();
        // Its log, in the profile; the last start's is kept beside it (a hang restarted before anyone looked).
        let log = crate::hang_watch::keep_previous_log(cache).to_string_lossy().into_owned();
        let sandbox = super::sandbox_info();
        let settings = Settings {
            // Pages run in Chromium's sandbox when Mobius was started through CEF's bootstrap program (the installed
            // app); a plain build of the shell (development, the end-to-end tests) has no sandbox to hand over.
            no_sandbox: i32::from(sandbox.is_null()),
            multi_threaded_message_loop: 1,
            remote_debugging_port: std::env::var("MOBIUS_REMOTE_DEBUGGING_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(0),
            root_cache_path: CefString::from(cache_text.as_str()),
            cache_path: CefString::from(cache_text.as_str()),
            log_file: CefString::from(log.as_str()),
            ..Default::default()
        };
        let env = std::env::var("MOBIUS_CEF_GPU").ok();
        // Mobius's own window draws 3D models and films, which want the GPU, as the system web view uses it.
        let gpu = crate::gpu_watch::use_gpu(env.as_deref(), cache, crate::gpu_watch::GPU_BY_DEFAULT);
        crate::gpu_watch::record(gpu);
        let watch = Arc::new(crate::gpu_watch::Watch::new(cache, gpu && env.as_deref() != Some("1")));
        let mut app = MobiusApp::new(shared.clone(), gpu, watch);
        initialize(Some(args.as_main_args()), Some(&settings), Some(&mut app), sandbox) == 1
    }
}

use chromium::{Shared, interface};

/// The engine that draws Mobius's own windows, once it is made.
pub fn drawing() -> Option<Arc<CefEngine>> {
    DRAWING.get().and_then(Weak::upgrade)
}
static DRAWING: OnceLock<Weak<CefEngine>> = OnceLock::new();

pub struct CefEngine {
    shared: Arc<Shared>,
    /// Chromium's profile folder: installed extensions live in it.
    cache: PathBuf,
}

/// How many pixels make one point in `window` now, asked of Windows directly, so any thread may ask without waiting
/// for the thread that owns the window.
pub fn window_scale(window: isize) -> f64 {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::HiDpi::GetDpiForWindow;
    // SAFETY: `window` is the Mobius window's handle; the call only reads its DPI (0 when the window is gone).
    let dpi = unsafe { GetDpiForWindow(HWND(window as *mut _)) };
    if dpi == 0 { 1.0 } else { f64::from(dpi) / 96.0 }
}

/// A folder holding an extension to load at start (MOBIUS_TEST_EXTENSION), for the end-to-end tests.
/// The extensions installed in the profile at `cache`, turned-off ones left out.
fn installed_extensions(cache: &Path) -> Vec<mobius_browser::extensions::Extension> {
    // CEF keeps the profile in the cache folder itself; Chrome would keep it in Default below it.
    let profiles = [cache.to_owned(), cache.join("Default")];
    let disabled: Vec<String> = profiles.iter().flat_map(|p| mobius_browser::extensions::disabled_in(p)).collect();
    let mut unpacked: Vec<(String, PathBuf)> = profiles.iter().flat_map(|p| mobius_browser::extensions::unpacked_in(p)).collect();
    if let Some(folder) = test_extension()
        && let Some(id) = mobius_browser::extensions::id_of(&folder)
    {
        unpacked.push((id, folder));
    }
    mobius_browser::extensions::installed(&profiles, &unpacked, &disabled, &person_language())
}

/// Extensions change in Chromium's own windows (the Web Store's install dialog, chrome://extensions), which tell us
/// nothing. So the profile's files are looked at once a second; when the extensions themselves changed, the toolbar is
/// told, and the popup of one that is gone or turned off is closed.
fn watch_extensions(shared: Weak<Shared>) {
    fn stamp(cache: &Path) -> Vec<Option<std::time::SystemTime>> {
        [cache.to_owned(), cache.join("Default")]
            .iter()
            .flat_map(|p| ["Preferences", "Secure Preferences", "Extensions"].map(|n| p.join(n)))
            .map(|f| std::fs::metadata(f).and_then(|m| m.modified()).ok())
            .collect()
    }
    fn listed(cache: &Path) -> Vec<(String, Option<String>)> {
        installed_extensions(cache).into_iter().map(|e| (e.id, e.popup)).collect()
    }
    let Some(cache) = shared.upgrade().map(|s| s.cache.clone()) else { return };
    std::thread::spawn(move || {
        let (mut files, mut extensions) = (stamp(&cache), listed(&cache));
        loop {
            std::thread::sleep(Duration::from_secs(1));
            let Some(shared) = shared.upgrade() else { return };
            let now = stamp(&cache);
            if now == files {
                continue;
            }
            files = now;
            let now = listed(&cache);
            if now == extensions {
                continue;
            }
            extensions = now;
            let ids: Vec<String> = extensions.iter().map(|(id, _)| id.clone()).collect();
            chromium::close_popup_unless(&shared, &ids);
            if let Some(browser) = shared.links.tabs() {
                browser.extensions_changed();
            }
        }
    });
}

fn test_extension() -> Option<PathBuf> {
    std::env::var_os("MOBIUS_TEST_EXTENSION").map(PathBuf::from).filter(|p| p.join("manifest.json").is_file())
}

/// The person's language as Windows has it ("en-GB"), for extension names; English when Windows does not say.
fn person_language() -> String {
    use windows::Win32::Globalization::GetUserDefaultLocaleName;
    let mut name = [0u16; 85];
    // SAFETY: writes at most the buffer's length into a buffer we own.
    let written = unsafe { GetUserDefaultLocaleName(&mut name) };
    usize::try_from(written).ok().filter(|n| *n > 1).map_or_else(|| "en".to_owned(), |n| String::from_utf16_lossy(&name[..n - 1]))
}

/// The sandbox CEF's bootstrap program made, set once by `RunWinMain` before anything starts; null when the shell was
/// started as a plain program, which runs pages without the sandbox.
static SANDBOX_INFO: std::sync::atomic::AtomicPtr<u8> = std::sync::atomic::AtomicPtr::new(std::ptr::null_mut());

/// Keeps the sandbox information CEF's bootstrap program hands the shell, for `initialize_cef` and the helpers.
pub fn set_sandbox_info(info: *mut u8) {
    SANDBOX_INFO.store(info, Ordering::SeqCst);
}

fn sandbox_info() -> *mut u8 {
    SANDBOX_INFO.load(Ordering::SeqCst)
}

/// Run first thing in `main`: CEF starts the same program again for its helper processes, and those must do their work
/// and leave without starting the application. Returns the exit code to leave with, or `None` for the real start.
pub fn run_helper_process() -> Option<i32> {
    use cef::*;
    let _ = api_hash(sys::CEF_API_VERSION_LAST, 0);
    let args = cef::args::Args::new();
    let code = execute_process(Some(args.as_main_args()), None::<&mut App>, sandbox_info());
    (code >= 0).then_some(code)
}

impl CefEngine {
    /// `window` is the native handle of the Mobius window; `scale` says how many pixels make one point right now.
    /// `on_main` runs work on the application's main thread, where Chromium must be started; it is started when
    /// the first window's interface is drawn (`draw`).
    pub fn new(window: isize, cache: &Path, scale: impl Fn() -> f64 + Send + Sync + 'static, on_main: impl Fn(Work) + Send + Sync + 'static) -> Option<Arc<CefEngine>> {
        let shared = Arc::new(Shared {
            links: Links::default(),
            tabs: Mutex::default(),
            by_id: Mutex::default(),
            leaving: Mutex::default(),
            waiting: Mutex::default(),
            next_call: AtomicI32::new(1),
            downloads: Mutex::default(),
            download_paths: Mutex::default(),
            shown: Mutex::new(Vec::new()),
            window,
            scale: Box::new(scale),
            zoom: Mutex::new(1.0),
            ready: AtomicBool::new(false),
            before_ready: Mutex::default(),
            start: Mutex::default(),
            finds: Mutex::default(),
            popup: Mutex::default(),
            managers: Mutex::default(),
            popup_away: Mutex::default(),
            cache: cache.to_path_buf(),
            interface: Default::default(),
            failed: AtomicBool::new(false),
            bubble_off: AtomicBool::new(false),
            private: Mutex::default(),
            link: crate::link_times::LinkTimes::default(),
        });
        std::fs::create_dir_all(cache).ok()?;
        let (to_start, profile, main) = (Arc::downgrade(&shared), cache.to_owned(), std::thread::current().id());
        *lock(&shared.start) = Some(Box::new(move || {
            let start: Work = Box::new(move || {
                let Some(shared) = to_start.upgrade() else { return };
                if chromium::initialize_cef(&shared, &profile) {
                    watch_extensions(Arc::downgrade(&shared));
                } else {
                    shared.failed.store(true, Ordering::SeqCst);
                    eprintln!("[browser] Chromium could not start");
                }
            });
            // Already on the main thread (a call from it may wait for the page): start now, not after this call.
            if std::thread::current().id() == main { start() } else { on_main(start) }
        }));
        let engine = Arc::new(CefEngine { shared, cache: cache.to_path_buf() });
        let _ = DRAWING.set(Arc::downgrade(&engine));
        Some(engine)
    }

    /// Draws the interface in `window`, starting Chromium if it is not running. On the application's main thread.
    pub fn draw(&self, window: &crate::native::Window, label: &str, script: &str, dark: Option<bool>) -> bool {
        let start = lock(&self.shared.start).take();
        if let Some(start) = start {
            start();
        }
        let Some(handle) = window.hwnd() else { return false };
        !self.shared.failed.load(Ordering::SeqCst) && interface::show(&self.shared, window.app(), handle, label, script, dark)
    }
    pub fn draws(&self, label: &str) -> bool {
        interface::drawn(&self.shared, label)
    }
    pub fn fit_window(&self, label: &str) {
        interface::fit(&self.shared, label);
    }
    pub fn window_moved(&self, label: &str) {
        chromium::moved(&self.shared, label);
    }
    pub fn zoom_window(&self, label: &str, factor: f64) {
        interface::zoom(&self.shared, label, factor);
    }
    pub fn focus_window(&self, label: &str) {
        interface::focus(&self.shared, label);
    }
    pub fn theme_windows(&self, dark: Option<bool>) {
        interface::theme(&self.shared, dark);
    }
    pub fn window_devtools(&self, label: &str, method: &str, params: Value, wait: Duration) -> Result<Value, String> {
        interface::devtools(&self.shared, label, method, params, wait)
    }

    pub fn attach(&self, browser: &Arc<mobius_browser::tabs::Browser>) {
        let _ = self.shared.links.tabs.set(Arc::downgrade(browser));
    }

    pub fn attach_downloads(&self, bridge: &Arc<mobius_host::Bridge>) {
        let _ = self.shared.links.bridge.set(Arc::downgrade(bridge));
        let shared = Arc::downgrade(&self.shared);
        bridge.set_grant_taker(Box::new(move |origin, kinds| {
            if let Some(shared) = shared.upgrade() {
                chromium::take_back(&shared, origin, kinds);
            }
        }));
        let (applying, clearing) = (Arc::downgrade(&self.shared), Arc::downgrade(&self.shared));
        bridge.set_browser_hooks(mobius_host::bridge::BrowserHooks {
            apply: Box::new(move |prefs| {
                let Some(shared) = applying.upgrade() else { return };
                if chromium::started(&shared) {
                    shared.ui(move || chromium::set_prefs(&prefs));
                } else {
                    crate::cef_settings::write_prefs_on_disk(&shared.cache, &prefs);
                }
            }),
            clear: Box::new(move |what| {
                let shared = clearing.upgrade().ok_or_else(|| "Chromium is closing.".to_owned())?;
                if chromium::started(&shared) {
                    chromium::clear_running(&shared, what.cookies, what.cache);
                    Ok(())
                } else {
                    // Chromium has not started this run: its files are free to remove.
                    let left = crate::cef_settings::clear_on_disk(&shared.cache, what.cookies, what.cache);
                    if left.is_empty() { Ok(()) } else { Err(format!("Some browsing data could not be removed: {}.", left.join(", "))) }
                }
            }),
        });
    }

    pub fn set_zoom(&self, zoom: f64) {
        *lock(&self.shared.zoom) = zoom;
        chromium::apply_layout(&self.shared);
    }

    pub fn cancel_download(&self, path: &Path) {
        if let Some(callback) = lock(&self.shared.downloads).get(path).cloned() {
            use cef::ImplDownloadItemCallback;
            self.shared.ui(move || callback.cancel());
        }
    }

    fn cdp(&self, tab: &str, method: &str, params: Value) -> Result<Value, String> {
        chromium::wake(&self.shared, tab, CDP_TIMEOUT);
        let began = std::time::Instant::now();
        let outcome = self.cdp_now(tab, method, params);
        self.shared.link.record(method, began.elapsed());
        outcome
    }

    /// One DevTools call into the page, in process (no debugging port): posted to Chromium's UI thread, answered
    /// through the tab's message observer.
    fn cdp_now(&self, tab: &str, method: &str, params: Value) -> Result<Value, String> {
        use cef::{ImplBrowser, ImplBrowserHost};
        let id = self.shared.next_call.fetch_add(1, Ordering::SeqCst);
        let (send, receive) = channel();
        lock(&self.shared.waiting).insert(id, send);
        let message = json!({ "id": id, "method": method, "params": params }).to_string();
        let browser = chromium::with_browser(&self.shared, tab, Clone::clone).ok_or("no such tab")?;
        self.shared.ui(move || {
            if let Some(host) = browser.host() {
                host.send_dev_tools_message(Some(message.as_bytes()));
            }
        });
        let outcome = receive.recv_timeout(CDP_TIMEOUT).map_err(|_| "the page did not answer".to_owned());
        lock(&self.shared.waiting).remove(&id);
        outcome?
    }

    /// Makes Mobius's script world in the tab's page and keeps it for the document.
    fn make_world(&self, tab: &str) -> Result<Value, String> {
        let frame = self.cdp(tab, "Page.getFrameTree", json!({}))?;
        let frame_id = frame.pointer("/frameTree/frame/id").and_then(Value::as_str).ok_or("the page has no frame")?.to_owned();
        let world = self.cdp(tab, "Page.createIsolatedWorld", json!({ "frameId": frame_id, "worldName": "mobius" }))?;
        let context = world.get("executionContextId").cloned().ok_or("the page could not be reached")?;
        if let Some(state) = lock(&self.shared.tabs).get_mut(tab) {
            state.world = Some(context.clone());
        }
        Ok(context)
    }

    /// For tests: how long calls into pages took, per method, and a measure of the agent's read path on `tab` (`rounds`
    /// reads of a small script in Mobius's world, against the same number of bare calls into the page).
    pub fn link_bench(&self, tab: &str, rounds: usize) -> Value {
        let time = |f: &dyn Fn() -> bool| {
            let mut times = Vec::new();
            for _ in 0..rounds {
                let began = std::time::Instant::now();
                if !f() {
                    return Err(());
                }
                times.push(began.elapsed());
            }
            Ok(crate::link_times::summarise(times))
        };
        let worlds = self.shared.link.count("Page.createIsolatedWorld");
        let read = time(&|| Engine::eval(self, tab, "document.title.length").is_ok());
        let worlds = self.shared.link.count("Page.createIsolatedWorld").saturating_sub(worlds);
        let bare = time(&|| self.cdp(tab, "Runtime.evaluate", json!({ "expression": "1", "returnByValue": true })).is_ok());
        json!({ "read": read.unwrap_or(Value::Null), "worldsMade": worlds, "bare": bare.unwrap_or(Value::Null), "methods": self.shared.link.summary() })
    }

    /// Closes every page, and shuts CEF down. Called as the application ends.
    pub fn shutdown(&self) {
        use cef::{ImplBrowser, ImplBrowserHost};
        let tabs: Vec<cef::Browser> = lock(&self.shared.tabs).values().filter_map(|t| t.browser.clone()).chain(self.shared.interface.browsers()).collect();
        for browser in tabs {
            self.shared.ui(move || {
                if let Some(host) = browser.host() {
                    chromium::close_page(&host);
                }
            });
        }
        // The popup and Chromium's extension pages too: CEF does not shut down while any window is open.
        let others: Vec<cef::Browser> = lock(&self.shared.popup).iter().map(|(_, b)| b.clone()).chain(lock(&self.shared.managers).values().cloned()).collect();
        for browser in others {
            self.shared.ui(move || {
                if let Some(host) = browser.host() {
                    host.close_browser(1);
                }
            });
        }
        if !chromium::started(&self.shared) {
            return;
        }
        let open = || !lock(&self.shared.by_id).is_empty() || lock(&self.shared.popup).is_some() || !lock(&self.shared.managers).is_empty() || self.shared.interface.open();
        let start = std::time::Instant::now();
        while open() && start.elapsed() < Duration::from_secs(3) {
            wait_answering(Duration::from_millis(50));
        }
        self.shared.interface.forget();
        // The private context is let go before CEF goes: held past shutdown, letting it go later would touch freed memory.
        lock(&self.shared.private).take();
        cef::shutdown();
        // "Clear cookies and site data when Mobius closes": Chromium has let go of its files now.
        if self.shared.links.bridge().is_some_and(|b| b.browser_settings().clear_on_exit) {
            crate::cef_settings::clear_on_disk(&self.shared.cache, true, true);
        }
    }
}

/// Waits a moment on the main thread, still answering what Windows sends its windows. Closing a page while one of
/// Chromium's tooltips shows (a window the Mobius window owns) sends the Mobius window a message and waits for the
/// answer: asleep, this thread would wait for Chromium's and Chromium's for this one, for ever. Only messages another
/// thread waits on are answered; nothing queued (a click, a key) is carried out.
fn wait_answering(time: Duration) {
    use windows::Win32::UI::WindowsAndMessaging::{MSG, MWMO_INPUTAVAILABLE, MsgWaitForMultipleObjectsEx, PM_NOREMOVE, PM_QS_SENDMESSAGE, PeekMessageW, QS_SENDMESSAGE};
    // SAFETY: waits on no handles, for this thread's own messages; `message` is ours and is not read.
    unsafe {
        MsgWaitForMultipleObjectsEx(None, u32::try_from(time.as_millis()).unwrap_or(50), QS_SENDMESSAGE, MWMO_INPUTAVAILABLE);
        let mut message = MSG::default();
        let _ = PeekMessageW(&mut message, None, 0, 0, PM_NOREMOVE | PM_QS_SENDMESSAGE);
    }
}

impl crate::engine::PageEngine for CefEngine {
    fn name(&self) -> &'static str {
        "Chromium (CEF 156)"
    }
    fn attach(&self, browser: &Arc<mobius_browser::tabs::Browser>) {
        CefEngine::attach(self, browser);
    }
    fn attach_downloads(&self, bridge: &Arc<mobius_host::Bridge>) {
        CefEngine::attach_downloads(self, bridge);
    }
    fn set_zoom(&self, zoom: f64) {
        CefEngine::set_zoom(self, zoom);
    }
    fn cancel_download(&self, path: &Path) {
        CefEngine::cancel_download(self, path);
    }
    fn shutdown(&self) {
        CefEngine::shutdown(self);
    }
    fn link_bench(&self, tab: &str, rounds: usize) -> Value {
        CefEngine::link_bench(self, tab, rounds)
    }
    fn page_input(&self, tab: &str, method: &str, params: Value) -> Result<Value, String> {
        if !method.starts_with("Input.") {
            return Err("only input".into());
        }
        self.cdp(tab, method, params)
    }
    fn run_in_page(&self, tab: &str, code: &str) -> Result<Value, String> {
        let answer = self.cdp(tab, "Runtime.evaluate", json!({ "expression": code, "awaitPromise": true, "returnByValue": true, "userGesture": true }))?;
        if let Some(problem) = answer.pointer("/exceptionDetails/exception/description").and_then(Value::as_str) {
            return Err(problem.to_owned());
        }
        Ok(answer.pointer("/result/value").cloned().unwrap_or(Value::Null))
    }
}

/// Chromium counts zoom in levels: each one is 20% more (or less) than the one before.
fn zoom_level(factor: f64) -> f64 {
    factor.ln() / 1.2f64.ln()
}

impl Engine for CefEngine {
    fn open(&self, tab: &str, url: &str) {
        chromium::open(&self.shared, tab, url);
    }

    fn open_private(&self, tab: &str, url: &str) -> bool {
        chromium::open_private(&self.shared, tab, url);
        true
    }

    fn extensions(&self) -> Vec<mobius_browser::extensions::Extension> {
        installed_extensions(&self.cache)
    }

    fn open_extension(&self, _tab: &str, id: &str, at: Bounds) -> bool {
        let Some(popup) = self.extensions().into_iter().find(|e| e.id == id).and_then(|e| e.popup) else { return false };
        chromium::open_popup(&self.shared, id, &popup, at);
        true
    }

    fn manage_extension(&self, id: &str) -> bool {
        chromium::open_manager(&self.shared, id);
        true
    }

    fn navigate(&self, tab: &str, url: &str) {
        use cef::{ImplBrowser, ImplFrame};
        // A tab still waiting for its page: the page is made now, at the new address.
        let waiting = lock(&self.shared.tabs).get_mut(tab).and_then(|s| s.pending.as_mut().map(|p| *p = url.to_owned())).is_some();
        if waiting {
            chromium::make_page(&self.shared, tab);
            return;
        }
        if let Some(browser) = chromium::with_browser(&self.shared, tab, Clone::clone) {
            let url = url.to_owned();
            self.shared.ui(move || {
                if let Some(frame) = browser.main_frame() {
                    frame.load_url(Some(&cef::CefString::from(url.as_str())));
                }
            });
        }
    }

    fn back(&self, tab: &str) {
        use cef::ImplBrowser;
        if let Some(browser) = chromium::with_browser(&self.shared, tab, Clone::clone) {
            self.shared.ui(move || browser.go_back());
        }
    }

    fn forward(&self, tab: &str) {
        use cef::ImplBrowser;
        if let Some(browser) = chromium::with_browser(&self.shared, tab, Clone::clone) {
            self.shared.ui(move || browser.go_forward());
        }
    }

    fn reload(&self, tab: &str) {
        use cef::ImplBrowser;
        if let Some(browser) = chromium::with_browser(&self.shared, tab, Clone::clone) {
            self.shared.ui(move || browser.reload());
        }
    }

    fn close(&self, tab: &str) {
        use cef::ImplBrowser;
        if let Some(bridge) = self.shared.links.bridge() {
            bridge.site_permission_tab_moved(tab, None);
        }
        let state = lock(&self.shared.tabs).remove(tab);
        lock(&self.shared.finds).remove(tab);
        if state.as_ref().is_some_and(|s| s.private) {
            chromium::private_closed(&self.shared);
        }
        if let Some(browser) = state.and_then(|s| s.browser) {
            let (shared, id) = (self.shared.clone(), browser.identifier());
            self.shared.ui(move || {
                if let Some(host) = browser.host() {
                    chromium::close_page(&host);
                }
                lock(&shared.by_id).remove(&id);
            });
        }
    }

    fn trail(&self, tab: &str) -> Option<mobius_browser::engine::Trail> {
        if lock(&self.shared.tabs).get(tab).is_none_or(|s| s.browser.is_none()) {
            return None;
        }
        let history = self.cdp_now(tab, "Page.getNavigationHistory", json!({})).ok()?;
        let at = usize::try_from(history["currentIndex"].as_i64()?).ok()?;
        let urls: Vec<String> = history["entries"].as_array()?.iter().map(|e| e["url"].as_str().unwrap_or_default().to_owned()).collect();
        let (behind, rest) = urls.split_at_checked(at)?;
        Some(mobius_browser::engine::Trail { behind: behind.to_vec(), ahead: rest.get(1..)?.to_vec() })
    }

    // The tab goes back to what it is before it is first shown: an address waiting for a page (`TabState::pending`).
    fn rest(&self, tab: &str, url: &str, zoom: f64, muted: bool) -> bool {
        use cef::ImplBrowser;
        // A download is told of through the page it came from, and it is not known here which page that is.
        if !lock(&self.shared.download_paths).is_empty() {
            return false;
        }
        let page = {
            let mut tabs = lock(&self.shared.tabs);
            let Some(state) = tabs.get_mut(tab) else { return false };
            let Some(browser) = state.browser.take() else { return false };
            lock(&self.shared.leaving).insert(browser.identifier());
            *state = chromium::TabState { pending: Some(url.to_owned()), zoom_level: ((zoom - 1.0).abs() > 1e-6).then(|| zoom_level(zoom)), muted: muted.then_some(true), dark: state.dark, private: state.private, ..Default::default() };
            browser
        };
        lock(&self.shared.finds).remove(tab);
        // Later: the Browser holds its tabs while it calls this, and what the page still asked may be answered here.
        let (links, moved) = (self.shared.clone(), tab.to_owned());
        later(move || {
            if let Some(bridge) = links.links.bridge() {
                bridge.site_permission_tab_moved(&moved, None);
            }
        });
        let (shared, id) = (self.shared.clone(), page.identifier());
        self.shared.ui(move || {
            if let Some(host) = page.host() {
                chromium::close_page(&host);
            }
            lock(&shared.by_id).remove(&id);
        });
        true
    }

    fn layout(&self, shown: &[(String, Bounds)]) {
        *lock(&self.shared.shown) = shown.to_vec();
        chromium::apply_layout(&self.shared);
    }

    fn eval(&self, tab: &str, script: &str) -> Result<Value, String> {
        // A world of its own sees the page's DOM but none of the page's scripts or globals. It is made once per document
        // and kept (TabState::world): one call per read, where making it each time took three and left a world behind.
        let kept = lock(&self.shared.tabs).get(tab).and_then(|s| s.world.clone());
        let evaluate = |context: &Value| self.cdp(tab, "Runtime.evaluate", json!({ "expression": script, "contextId": context, "awaitPromise": true, "returnByValue": true }));
        let answer = match kept.as_ref().map(evaluate) {
            Some(Ok(answer)) => answer,
            // A page that did not answer in time is not asked twice.
            Some(Err(e)) if e == "the page did not answer" => return Err(e),
            // None kept, or the one kept is gone (the page moved on before Mobius heard): made again, once.
            _ => {
                let context = self.make_world(tab)?;
                evaluate(&context)?
            }
        };
        if answer.get("exceptionDetails").is_some() {
            return Err("the page script failed".into());
        }
        Ok(answer.pointer("/result/value").cloned().unwrap_or(Value::Null))
    }

    fn picture(&self, tab: &str) -> Option<Vec<u8>> {
        let shot = self.cdp(tab, "Page.captureScreenshot", json!({ "format": "jpeg", "quality": 70 })).ok()?;
        base64::engine::general_purpose::STANDARD.decode(shot.get("data")?.as_str()?).ok()
    }

    fn print(&self, tab: &str) -> bool {
        self.cdp(tab, "Runtime.evaluate", json!({ "expression": crate::engine::PRINT_LATER })).is_ok()
    }

    fn pdf(&self, tab: &str) -> Option<Vec<u8>> {
        crate::engine::decoded(self.cdp(tab, "Page.printToPDF", json!({ "printBackground": true, "preferCSSPageSize": true })).ok()?)
    }

    fn capture(&self, tab: &str) -> Option<Vec<u8>> {
        crate::engine::decoded(self.cdp(tab, "Page.captureScreenshot", json!({ "format": "png" })).ok()?)
    }

    fn find(&self, tab: &str, text: &str, forward: bool, again: bool) {
        use cef::ImplBrowserHost;
        let Some(browser) = chromium::with_browser(&self.shared, tab, Clone::clone) else { return };
        let repeat = {
            let mut finds = lock(&self.shared.finds);
            let state = finds.entry(tab.to_owned()).or_default();
            let repeat = again && state.text == text;
            if !repeat {
                state.active = 0;
            }
            state.text = text.to_owned();
            state.step = if repeat { if forward { 1 } else { -1 } } else { 0 };
            repeat
        };
        let text = text.to_owned();
        self.shared.ui(move || {
            use cef::ImplBrowser;
            if let Some(host) = browser.host() {
                host.find(Some(&cef::CefString::from(text.as_str())), i32::from(forward), 0, i32::from(repeat));
            }
        });
    }

    fn stop_find(&self, tab: &str) {
        use cef::{ImplBrowser, ImplBrowserHost};
        lock(&self.shared.finds).remove(tab);
        if let Some(browser) = chromium::with_browser(&self.shared, tab, Clone::clone) {
            self.shared.ui(move || {
                if let Some(host) = browser.host() {
                    host.stop_finding(1);
                }
            });
        }
    }

    fn zoom_page(&self, tab: &str, factor: f64) {
        use cef::{ImplBrowser, ImplBrowserHost};
        let level = zoom_level(factor);
        if let Some(state) = lock(&self.shared.tabs).get_mut(tab).filter(|s| s.browser.is_none()) {
            state.zoom_level = Some(level);
        }
        if let Some(browser) = chromium::with_browser(&self.shared, tab, Clone::clone) {
            self.shared.ui(move || {
                if let Some(host) = browser.host() {
                    host.set_zoom_level(level);
                }
            });
        }
    }

    // The width is the page's real width (Browser lays the page out that wide), so only the colours are left to tell.
    fn emulate(&self, tab: &str, emulation: mobius_browser::tabs::Emulation) {
        use cef::ImplBrowser;
        let own = emulation.scheme.map(|scheme| scheme == mobius_browser::tabs::Scheme::Dark);
        if let Some(state) = lock(&self.shared.tabs).get_mut(tab) {
            state.dark = own;
        }
        if let Some(browser) = chromium::with_browser(&self.shared, tab, Clone::clone) {
            let shared = self.shared.clone();
            self.shared.ui(move || {
                if let Some(host) = browser.host() {
                    interface::tell_scheme(&shared, &host, own);
                }
            });
        }
    }

    // Whether a page plays sound is not reported here: CEF's audio handler takes the sound instead of playing it.
    fn mute(&self, tab: &str, muted: bool) {
        use cef::{ImplBrowser, ImplBrowserHost};
        if let Some(state) = lock(&self.shared.tabs).get_mut(tab).filter(|s| s.browser.is_none()) {
            state.muted = Some(muted);
        }
        if let Some(browser) = chromium::with_browser(&self.shared, tab, Clone::clone) {
            self.shared.ui(move || {
                if let Some(host) = browser.host() {
                    host.set_audio_muted(i32::from(muted));
                }
            });
        }
    }
}

