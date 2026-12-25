//! Mobius's own window drawn by Chromium (docs/design/cef-window.md): the interface as one more CEF page, a child window
//! that fills the Mobius window with the browser's pages above it.
//!
//! The interface has a Chromium profile of its own, beside the one web pages use, and only that profile knows the
//! interface's addresses: `http://tauri.localhost` (the built files and, under `/__ipc/`, the door into Rust: `ui_ipc.rs`) and
//! `http://media.localhost` (Video's clips), and `http://play.localhost` (the page Play draws a game in, framed). A web page asking for them gets nothing. Inside the window, the door opens
//! only with the key put in the page itself, so a framed page cannot use it either.
use tauri::Manager as _;

use super::*;
use crate::ui_ipc::{IPC_PREFIX, Reply, UiIpc, random_key};

const ORIGIN: &str = "http://tauri.localhost";
const FIRST: &str = include_str!("interface.js");
/// How often a window's page is loaded again after its process ended, within `DEATHS_WITHIN`, before it is left alone.
const MAX_DEATHS: usize = 3;
const DEATHS_WITHIN: Duration = Duration::from_secs(60);

/// One Mobius window drawn by Chromium.
struct Page {
    browser: Option<cef::Browser>,
    /// Kept for as long as the page: dropping it stops the DevTools answers.
    _answers: Option<Registration>,
    /// The native Mobius window it fills.
    parent: isize,
    key: String,
    /// What the window's page runs before its own scripts.
    script: String,
    zoom: f64,
    /// Dark, light or (`None`) as Windows is.
    dark: Option<bool>,
    /// When its page's process ended, lately.
    deaths: Vec<std::time::Instant>,
    /// Answers its page's calls, and passes events on to it.
    ipc: Arc<UiIpc>,
}

#[derive(Default)]
pub struct Pages {
    app: OnceLock<tauri::AppHandle>,
    pages: Mutex<HashMap<String, Page>>,
    /// The interface's own profile, made with the first window.
    context: Mutex<Option<RequestContext>>,
    /// The profile is ready and knows the interface's addresses. Until then windows wait in `before`: a page opened
    /// sooner would look for its address on the network.
    ready: AtomicBool,
    before: Mutex<Vec<Work>>,
    /// Dark, light or (`None`) as Windows is: what the web's pages are told, also those opened later.
    dark: Mutex<Option<bool>>,
}

impl Pages {
    pub fn browsers(&self) -> Vec<cef::Browser> {
        lock(&self.pages).values().filter_map(|p| p.browser.clone()).collect()
    }
    pub fn open(&self) -> bool {
        lock(&self.pages).values().any(|p| p.browser.is_some())
    }
    /// Lets go of the profile, before CEF shuts down.
    pub fn forget(&self) {
        *lock(&self.context) = None;
    }
}

/// Draws the interface in `window`. `script` runs before the page's own.
pub fn show(shared: &Arc<Shared>, app: &tauri::AppHandle, window: isize, label: &str, script: &str, dark: Option<bool>) -> bool {
    let (Some(key), Some(made)) = (random_key(), app.get_window(label)) else { return false };
    let (to, name) = (Arc::downgrade(shared), label.to_owned());
    let ipc = UiIpc::new(app.clone(), made, label, Arc::new(move |code| {
        if let Some(shared) = to.upgrade() {
            run(&shared, &name, &code);
        }
    }));
    let _ = shared.interface.app.set(app.clone());
    *lock(&shared.interface.dark) = dark;
    lock(&shared.interface.pages).insert(label.to_owned(), Page { browser: None, _answers: None, parent: window, key, script: script.to_owned(), zoom: 1.0, dark, deaths: Vec::new(), ipc });
    let (shared, label) = (shared.clone(), label.to_owned());
    let again = shared.clone();
    // As the window is now: Chromium makes the page a moment later.
    let stays_behind = never_in_front(window) || (label == crate::float::LABEL && crate::float::opens_beside());
    let make = move || {
        let Some(mut context) = lock(&shared.interface.context).clone() else { return };
        let (width, height) = client_size(window);
        let info = WindowInfo { runtime_style: RuntimeStyle::ALLOY, ..Default::default() }.set_as_child(sys::HWND(window as *mut _), &Rect { x: 0, y: 0, width, height });
        // Chromium shows a new page by bringing its window to the front, unless told not to.
        let info = if stays_behind { WindowInfo { ex_style: info.ex_style | windows::Win32::UI::WindowsAndMessaging::WS_EX_NOACTIVATE.0, ..info } } else { info };
        let mut client = InterfaceClient::new(shared.clone(), label, stays_behind);
        browser_host_create_browser(Some(&info), Some(&mut client), Some(&CefString::from(format!("{ORIGIN}/").as_str())), Some(&BrowserSettings::default()), None::<&mut DictionaryValue>, Some(&mut context));
    };
    let shared = again.clone();
    again.ui(move || {
        if shared.interface.ready.load(Ordering::SeqCst) {
            make();
            return;
        }
        lock(&shared.interface.before).push(Box::new(make));
        start_profile(&shared, dark);
    });
    true
}

/// Makes the interface's profile, in a folder beside the pages' one, if it is not being made already. On CEF's UI
/// thread, as is what follows when it is ready.
fn start_profile(shared: &Arc<Shared>, dark: Option<bool>) {
    let mut kept = lock(&shared.interface.context);
    if kept.is_some() {
        return;
    }
    let folder = shared.cache.join(crate::cef_prefs::INTERFACE_PROFILE);
    let settings = RequestContextSettings { cache_path: CefString::from(folder.to_string_lossy().as_ref()), ..Default::default() };
    let mut handler = ProfileReady::new(shared.clone(), dark);
    *kept = request_context_create_context(Some(&settings), Some(&mut handler));
}

wrap_request_context_handler! {
    struct ProfileReady {
        shared: Arc<Shared>,
        dark: Option<bool>,
    }
    impl RequestContextHandler {
        fn on_request_context_initialized(&self, request_context: Option<&mut RequestContext>) {
            let Some(context) = request_context else { return };
            for host in ["tauri.localhost", "media.localhost", "play.localhost"] {
                let mut factory = DoorFactory::new(self.shared.clone());
                context.register_scheme_handler_factory(Some(&CefString::from("http")), Some(&CefString::from(host)), Some(&mut factory));
            }
            set_scheme(context, self.dark);
            // Posted, so that `start_profile` has kept the profile by then even when this is called from inside it.
            let shared = self.shared.clone();
            post_to_ui(move || {
                shared.interface.ready.store(true, Ordering::SeqCst);
                let waiting = std::mem::take(&mut *lock(&shared.interface.before));
                for window in waiting {
                    window();
                }
            });
        }
    }
}

/// Tells a tab's page which colours it is seen in: its own choice (Code's preview has one), or else Mobius's theme.
pub fn tell_scheme(shared: &Shared, host: &BrowserHost, own: Option<bool>) {
    let dark = own.or(*lock(&shared.interface.dark));
    host.send_dev_tools_message(Some(scheme_message(dark).as_bytes()));
}

fn set_scheme(context: &RequestContext, dark: Option<bool>) {
    use sys::cef_color_variant_t as V;
    let variant = match dark {
        Some(true) => V::CEF_COLOR_VARIANT_DARK,
        Some(false) => V::CEF_COLOR_VARIANT_LIGHT,
        None => V::CEF_COLOR_VARIANT_SYSTEM,
    };
    context.set_chrome_color_scheme(variant.into(), 0);
}

/// The call that makes `prefers-color-scheme` light or dark in a page, or (`None`) what Windows says again. The profile's
/// colour scheme reaches neither the interface's pages nor the web's: both follow Windows alone.
fn scheme_message(dark: Option<bool>) -> String {
    let value = dark.map_or("", |dark| if dark { "dark" } else { "light" });
    serde_json::json!({ "id": 1_999_999_998, "method": "Emulation.setEmulatedMedia", "params": { "features": [{ "name": "prefers-color-scheme", "value": value }] } }).to_string()
}

/// Light, dark or (`None`) as Windows is, in every window of the interface and in the web's pages, so a site that has both
/// looks as Mobius does. A page keeps it as it loads again.
pub fn theme(shared: &Arc<Shared>, dark: Option<bool>) {
    *lock(&shared.interface.dark) = dark;
    let browsers: Vec<cef::Browser> = lock(&shared.interface.pages)
        .values_mut()
        .filter_map(|page| {
            page.dark = dark;
            page.browser.clone()
        })
        .collect();
    let again = shared.clone();
    shared.ui(move || {
        if let Some(context) = lock(&again.interface.context).as_ref() {
            set_scheme(context, dark);
        }
        for host in browsers.iter().filter_map(|browser| browser.host()) {
            host.send_dev_tools_message(Some(scheme_message(dark).as_bytes()));
        }
        let tabs: Vec<_> = lock(&again.tabs).values().filter_map(|tab| tab.browser.clone().map(|browser| (browser, tab.dark))).collect();
        for (browser, own) in tabs {
            if let Some(host) = browser.host() {
                tell_scheme(&again, &host, own);
            }
        }
    });
}

/// Whether Chromium draws the window `label`.
pub fn drawn(shared: &Shared, label: &str) -> bool {
    lock(&shared.interface.pages).contains_key(label)
}

/// Whether the window may not come to the front, as a bar over other programs.
fn never_in_front(window: isize) -> bool {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{GWL_EXSTYLE, GetWindowLongPtrW, WS_EX_NOACTIVATE};
    // SAFETY: only reads the style of a window of ours.
    let style = unsafe { GetWindowLongPtrW(HWND(window as *mut _), GWL_EXSTYLE) };
    style & WS_EX_NOACTIVATE.0 as isize != 0
}

fn client_size(window: isize) -> (i32, i32) {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::WindowsAndMessaging::GetClientRect;
    let mut area = RECT::default();
    // SAFETY: reads the size of a window of ours; the rectangle stays empty when it is gone.
    unsafe {
        let _ = GetClientRect(HWND(window as *mut _), &mut area);
    }
    (area.right, area.bottom)
}

fn browser_of(shared: &Shared, label: &str) -> Option<(cef::Browser, isize)> {
    lock(&shared.interface.pages).get(label).and_then(|p| p.browser.clone().map(|b| (b, p.parent)))
}

/// The page Mobius draws in a window.
pub fn browser(shared: &Shared, label: &str) -> Option<cef::Browser> {
    browser_of(shared, label).map(|(browser, _)| browser)
}

/// Fills the window again after its size changed. Called on the application's main thread, which must not wait for
/// Chromium's: Windows is asked to pass the change on rather than to carry it out now.
pub fn fit(shared: &Shared, label: &str) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{HWND_BOTTOM, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SetWindowPos};
    let Some((browser, parent)) = browser_of(shared, label) else { return };
    let Some(host) = browser.host() else { return };
    let (width, height) = client_size(parent);
    if width == 0 || height == 0 {
        return;
    }
    // SAFETY: the window CEF made for this page. Below everything else: the browser's pages and the resize edges.
    unsafe {
        let _ = SetWindowPos(HWND(host.window_handle().0.cast()), Some(HWND_BOTTOM), 0, 0, width, height, SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
    }
}

/// Chromium counts zoom in levels: each one is 20% more (or less) than the one before.
fn level(factor: f64) -> f64 {
    factor.ln() / 1.2f64.ln()
}

pub fn zoom(shared: &Arc<Shared>, label: &str, factor: f64) {
    if let Some(page) = lock(&shared.interface.pages).get_mut(label) {
        page.zoom = factor;
    }
    if let Some((browser, _)) = browser_of(shared, label) {
        shared.ui(move || {
            if let Some(host) = browser.host() {
                host.set_zoom_level(level(factor));
            }
        });
    }
}

pub fn focus(shared: &Arc<Shared>, label: &str) {
    if let Some((browser, _)) = browser_of(shared, label) {
        shared.ui(move || {
            if let Some(host) = browser.host() {
                host.set_focus(1);
            }
        });
    }
}

/// Calls the DevTools protocol on a window's page.
pub fn devtools(shared: &Arc<Shared>, label: &str, method: &str, params: Json, wait: Duration) -> Result<Json, String> {
    let (browser, _) = browser_of(shared, label).ok_or("no such window")?;
    let id = shared.next_call.fetch_add(1, Ordering::SeqCst);
    let (send, receive) = channel();
    lock(&shared.waiting).insert(id, send);
    let message = serde_json::json!({ "id": id, "method": method, "params": params }).to_string();
    shared.ui(move || {
        if let Some(host) = browser.host() {
            host.send_dev_tools_message(Some(message.as_bytes()));
        }
    });
    let outcome = receive.recv_timeout(wait).map_err(|_| "the page did not answer".to_owned());
    lock(&shared.waiting).remove(&id);
    outcome?
}

/// Runs a script in a window's page. Scripts sent to a frame run in the order they were sent.
fn run(shared: &Shared, label: &str, code: &str) {
    if let Some(frame) = browser_of(shared, label).and_then(|(b, _)| b.main_frame()) {
        frame.execute_java_script(Some(&CefString::from(code)), None, 0);
    }
}

// ---- the window's client ----
wrap_client! {
    struct InterfaceClient {
        shared: Arc<Shared>,
        label: String,
        stays_behind: bool,
    }
    impl Client {
        fn life_span_handler(&self) -> Option<LifeSpanHandler> {
            Some(InterfaceLifeSpan::new(self.shared.clone(), self.label.clone()))
        }
        fn request_handler(&self) -> Option<RequestHandler> {
            Some(InterfaceRequest::new(self.shared.clone(), self.label.clone()))
        }
        fn download_handler(&self) -> Option<DownloadHandler> {
            Some(TabDownload::new(self.shared.clone()))
        }
        fn permission_handler(&self) -> Option<PermissionHandler> {
            Some(InterfacePermissions::new())
        }
        fn load_handler(&self) -> Option<LoadHandler> {
            Some(InterfaceLoad::new())
        }
        fn focus_handler(&self) -> Option<FocusHandler> {
            Some(InterfaceFocus::new(self.label.clone(), self.stays_behind))
        }
        fn context_menu_handler(&self) -> Option<ContextMenuHandler> {
            Some(InterfaceMenu::new())
        }
    }
}

// Mobius may play a sound without a press first (a reply read aloud, the Live bar), as its WebView2 windows may. The
// switch for that would let every web page do so too, so the interface's page is told it has been pressed instead.
wrap_load_handler! {
    struct InterfaceLoad {
    }
    impl LoadHandler {
        fn on_load_end(&self, browser: Option<&mut cef::Browser>, frame: Option<&mut Frame>, _http_status_code: i32) {
            if frame.is_some_and(|f| f.is_main() != 0) && let Some(host) = browser.and_then(|b| b.host()) {
                let message = r#"{"id":1999999999,"method":"Runtime.evaluate","params":{"expression":"0","userGesture":true}}"#;
                host.send_dev_tools_message(Some(message.as_bytes()));
            }
        }
    }
}

// The Live bar and Recorder's bar never take the keyboard from the program the person is in, not even as their page loads.
// The floating Mobius opened beside that program doesn't as its page loads, and does once clicked.
wrap_focus_handler! {
    struct InterfaceFocus {
        label: String,
        stays_behind: bool,
    }
    impl FocusHandler {
        fn on_set_focus(&self, _browser: Option<&mut cef::Browser>, source: FocusSource) -> i32 {
            let loading = source == FocusSource::NAVIGATION;
            i32::from((loading && self.stays_behind) || self.label == crate::live_float::LABEL || self.label == crate::recorder::LABEL)
        }

        fn on_got_focus(&self, _browser: Option<&mut cef::Browser>) {
            crate::front::interface_has_keyboard();
        }
    }
}

wrap_life_span_handler! {
    struct InterfaceLifeSpan {
        shared: Arc<Shared>,
        label: String,
    }
    impl LifeSpanHandler {
        fn on_after_created(&self, browser: Option<&mut cef::Browser>) {
            let Some(browser) = browser.cloned() else { return };
            let Some(host) = browser.host() else { return };
            any_size(&host);
            let mut observer = TabDevTools::new(self.shared.clone());
            let registration = host.add_dev_tools_message_observer(Some(&mut observer));
            let (factor, dark, window) = {
                let mut pages = lock(&self.shared.interface.pages);
                let Some(page) = pages.get_mut(&self.label) else { return };
                page.browser = Some(browser);
                page._answers = registration;
                (page.zoom, page.dark, page.parent)
            };
            host.set_zoom_level(level(factor));
            if dark.is_some() {
                host.send_dev_tools_message(Some(scheme_message(dark).as_bytes()));
            }
            // The window came to the front before it had a page to give the keyboard to.
            if crate::front::shows_in_front(window) {
                host.set_focus(1);
            }
            // The window may have changed size while its page was being made.
            fit(&self.shared, &self.label);
        }

        // A link to the web opens as a tab of the Browser; the interface never gets a second window this way.
        fn on_before_popup(&self, _browser: Option<&mut cef::Browser>, _frame: Option<&mut Frame>, _popup_id: i32, target_url: Option<&CefString>, _target_frame_name: Option<&CefString>, _target_disposition: WindowOpenDisposition, _user_gesture: i32, _popup_features: Option<&PopupFeatures>, _window_info: Option<&mut WindowInfo>, _client: Option<&mut Option<Client>>, _settings: Option<&mut BrowserSettings>, _extra_info: Option<&mut Option<DictionaryValue>>, _no_javascript_access: Option<&mut i32>) -> i32 {
            open_on_the_web(&self.shared, &target_url.map(CefString::to_string).unwrap_or_default());
            1
        }

        fn on_before_close(&self, _browser: Option<&mut cef::Browser>) {
            lock(&self.shared.interface.pages).remove(&self.label);
        }
    }
}

fn open_on_the_web(shared: &Arc<Shared>, url: &str) {
    let web = (url.starts_with("https://") || url.starts_with("http://")) && !url.starts_with(ORIGIN);
    if web && let Some(tabs) = shared.links.tabs() {
        let url = url.to_owned();
        later(move || tabs.new_window(&url));
    }
}

wrap_request_handler! {
    struct InterfaceRequest {
        shared: Arc<Shared>,
        label: String,
    }
    impl RequestHandler {
        // The window shows the interface and nothing else: a file dropped beside a drop target, or a plain link, must
        // not replace it.
        fn on_before_browse(&self, _browser: Option<&mut cef::Browser>, frame: Option<&mut Frame>, request: Option<&mut Request>, _user_gesture: i32, _is_redirect: i32) -> i32 {
            let Some(request) = request else { return 0 };
            if frame.is_none_or(|f| f.is_main() == 0) {
                return 0;
            }
            let url = CefString::from(&request.url()).to_string();
            if url.strip_prefix(ORIGIN).is_some_and(|rest| rest.starts_with('/')) {
                return 0;
            }
            open_on_the_web(&self.shared, &url);
            1
        }

        // Without its process the window is blank for good, so its page is loaded again, and the reason is logged.
        fn on_render_process_terminated(&self, browser: Option<&mut cef::Browser>, status: TerminationStatus, error_code: std::os::raw::c_int, error_string: Option<&CefString>) {
            let why = error_string.map(CefString::to_string).unwrap_or_default();
            eprintln!("mobius: the page of the window {} ended: {:?}, {error_code} {why}", self.label, status.as_ref());
            let again = lock(&self.shared.interface.pages).get_mut(&self.label).is_some_and(|page| {
                page.deaths.retain(|at| at.elapsed() < DEATHS_WITHIN);
                page.deaths.push(std::time::Instant::now());
                page.deaths.len() <= MAX_DEATHS
            });
            if let (true, Some(browser)) = (again, browser.cloned()) {
                post_to_ui(move || browser.reload());
            }
        }
    }
}

// The interface is Mobius itself: what its own page asks for (the microphone, the camera, the clipboard) is allowed, as
// the person has already pressed the button for it. A page framed inside it gets nothing.
wrap_permission_handler! {
    struct InterfacePermissions {
    }
    impl PermissionHandler {
        fn on_show_permission_prompt(&self, _browser: Option<&mut cef::Browser>, _prompt_id: u64, requesting_origin: Option<&CefString>, _requested_permissions: u32, callback: Option<&mut PermissionPromptCallback>) -> i32 {
            use sys::cef_permission_request_result_t as R;
            if let Some(callback) = callback {
                callback.cont(if ours(requesting_origin) { R::CEF_PERMISSION_RESULT_ACCEPT.into() } else { R::CEF_PERMISSION_RESULT_DENY.into() });
            }
            1
        }
        fn on_request_media_access_permission(&self, _browser: Option<&mut cef::Browser>, _frame: Option<&mut Frame>, requesting_origin: Option<&CefString>, requested_permissions: u32, callback: Option<&mut MediaAccessCallback>) -> i32 {
            if let Some(callback) = callback {
                // The screen only just after the person pressed Record or Screenshot, and once for each press.
                // Chromium shows no picker here, so this refuses a request that Recorder did not prepare. It is no
                // guard against a script in Mobius's own page, which can call `recording.allow` itself.
                let screen = sys::cef_media_access_permission_types_t::CEF_MEDIA_PERMISSION_DESKTOP_VIDEO_CAPTURE as u32 | sys::cef_media_access_permission_types_t::CEF_MEDIA_PERMISSION_DESKTOP_AUDIO_CAPTURE as u32;
                if ours(requesting_origin) && (requested_permissions & screen == 0 || crate::recorder::leave_to_record()) { callback.cont(requested_permissions) } else { callback.cancel() }
            }
            1
        }
    }
}

fn ours(origin: Option<&CefString>) -> bool {
    origin.is_some_and(|o| o.to_string().trim_end_matches('/') == ORIGIN)
}

// Cut, copy, paste and spelling in text. Elsewhere there is no menu: a browser's own (Back, Print, View source) has no
// place in Mobius's window.
wrap_context_menu_handler! {
    struct InterfaceMenu {
    }
    impl ContextMenuHandler {
        fn on_before_context_menu(&self, _browser: Option<&mut cef::Browser>, _frame: Option<&mut Frame>, params: Option<&mut ContextMenuParams>, model: Option<&mut MenuModel>) {
            let (Some(params), Some(model)) = (params, model) else { return };
            if params.is_editable() == 0 && CefString::from(&params.selection_text()).to_string().is_empty() {
                model.clear();
            }
        }
    }
}

// ---- the interface's addresses ----
/// An answer on its way to the page, and how much of it has gone.
#[derive(Default)]
struct Answer {
    status: u16,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
    sent: usize,
}

impl Answer {
    fn new(status: u16, kind: &str, body: Vec<u8>) -> Answer {
        Answer { status, headers: vec![("Content-Type".into(), kind.into())], body, sent: 0 }
    }
    fn empty(status: u16) -> Answer {
        Answer::new(status, "text/plain", Vec::new())
    }
}

impl From<Reply> for Answer {
    fn from(reply: Reply) -> Answer {
        let mut answer = Answer::new(reply.status, &reply.mime, reply.body);
        answer.headers.extend(reply.policy.map(|p| ("Content-Security-Policy".to_owned(), p)));
        answer
    }
}

/// What the page asked for, taken out of CEF's request so that another thread can answer.
struct Asked {
    url: String,
    method: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
    main_page: bool,
}

impl Asked {
    fn of(request: &Request) -> Asked {
        let header = |name: &str| CefString::from(&request.header_by_name(Some(&CefString::from(name)))).to_string();
        let names = ["range", "origin", "mobius-door", "mobius-job", "mobius-kind", "mobius-at", "mobius-key"];
        let mut body = Vec::new();
        if let Some(data) = request.post_data() {
            let mut parts = vec![None; data.element_count()];
            data.elements(Some(&mut parts));
            for part in parts.into_iter().flatten() {
                let (from, count) = (body.len(), part.bytes_count());
                body.resize(from + count, 0);
                let got = part.bytes(count, body[from..].as_mut_ptr());
                body.truncate(from + got);
            }
        }
        Asked {
            url: CefString::from(&request.url()).to_string(),
            method: CefString::from(&request.method()).to_string(),
            headers: names.into_iter().map(|n| (n.to_owned(), header(n))).filter(|(_, v)| !v.is_empty()).collect(),
            body,
            main_page: request.resource_type() == sys::cef_resource_type_t::RT_MAIN_FRAME.into(),
        }
    }
    fn header(&self, name: &str) -> Option<String> {
        self.headers.get(name).cloned()
    }
}

wrap_scheme_handler_factory! {
    struct DoorFactory {
        shared: Arc<Shared>,
    }
    impl SchemeHandlerFactory {
        fn create(&self, browser: Option<&mut cef::Browser>, _frame: Option<&mut Frame>, _scheme_name: Option<&CefString>, _request: Option<&mut Request>) -> Option<ResourceHandler> {
            Some(DoorHandler::new(self.shared.clone(), browser.map(|b| b.identifier()), Arc::default()))
        }
    }
}

wrap_resource_handler! {
    struct DoorHandler {
        shared: Arc<Shared>,
        browser: Option<i32>,
        answer: Arc<Mutex<Answer>>,
    }
    impl ResourceHandler {
        fn open(&self, request: Option<&mut Request>, handle_request: Option<&mut i32>, callback: Option<&mut Callback>) -> i32 {
            let (Some(request), Some(handle), Some(callback)) = (request, handle_request, callback.cloned()) else { return 0 };
            *handle = 0;
            let kept = self.answer.clone();
            answer(&self.shared, self.browser, Asked::of(request), move |answer| {
                *lock(&kept) = answer;
                callback.cont();
            });
            1
        }
        fn response_headers(&self, response: Option<&mut Response>, response_length: Option<&mut i64>, _redirect_url: Option<&mut CefString>) {
            let answer = lock(&self.answer);
            if let Some(response) = response {
                response.set_status(i32::from(answer.status));
                for (name, value) in &answer.headers {
                    if name.eq_ignore_ascii_case("content-type") {
                        let kind = value.split(';').next().unwrap_or(value).trim();
                        response.set_mime_type(Some(&CefString::from(kind)));
                        if kind.starts_with("text/") || kind == "application/json" {
                            response.set_charset(Some(&CefString::from("utf-8")));
                        }
                    } else {
                        response.set_header_by_name(Some(&CefString::from(name.as_str())), Some(&CefString::from(value.as_str())), 1);
                    }
                }
            }
            if let Some(length) = response_length {
                *length = i64::try_from(answer.body.len()).unwrap_or(-1);
            }
        }
        // A part of a clip is answered as that part already, so there is nothing to pass over.
        fn skip(&self, bytes_to_skip: i64, bytes_skipped: Option<&mut i64>, _callback: Option<&mut ResourceSkipCallback>) -> i32 {
            let mut answer = lock(&self.answer);
            if answer.status != 206 {
                answer.sent = usize::try_from(bytes_to_skip).unwrap_or(0).min(answer.body.len());
            }
            if let Some(skipped) = bytes_skipped {
                *skipped = bytes_to_skip;
            }
            1
        }
        fn read(&self, data_out: *mut u8, bytes_to_read: i32, bytes_read: Option<&mut i32>, _callback: Option<&mut ResourceReadCallback>) -> i32 {
            let mut answer = lock(&self.answer);
            let count = usize::try_from(bytes_to_read).unwrap_or(0).min(answer.body.len() - answer.sent);
            if let Some(read) = bytes_read {
                *read = i32::try_from(count).unwrap_or(0);
            }
            if count == 0 {
                return 0;
            }
            // SAFETY: CEF gives a buffer of `bytes_to_read` bytes, and `count` is no more than that or than what is left.
            unsafe { std::ptr::copy_nonoverlapping(answer.body[answer.sent..].as_ptr(), data_out, count) };
            answer.sent += count;
            1
        }
    }
}

/// Answers a request of the interface, on another thread when it takes time.
fn answer(shared: &Arc<Shared>, browser: Option<i32>, asked: Asked, give: impl FnOnce(Answer) + Send + 'static) {
    let Some(app) = shared.interface.app.get().cloned() else { return give(Answer::empty(503)) };
    let Ok(url) = url::Url::parse(&asked.url) else { return give(Answer::empty(400)) };
    let from: Option<Serves> = match url.host_str() {
        Some("media.localhost") => Some(crate::media_response),
        Some("play.localhost") => Some(crate::play_response),
        _ => None,
    };
    if let Some(from) = from {
        std::thread::spawn(move || give(served(&app, &asked, from)));
        return;
    }
    if let Some(command) = url.path().strip_prefix(IPC_PREFIX) {
        // Which window is calling: the one whose key it is.
        let key = asked.header("mobius-door").unwrap_or_default();
        let ipc = lock(&shared.interface.pages).values().find(|p| p.key == key).map(|p| p.ipc.clone());
        let Some(ipc) = ipc.filter(|_| asked.method == "POST") else { return give(Answer::empty(403)) };
        let command = command.to_owned();
        tauri::async_runtime::spawn(async move { give(called(&ipc, &command, asked).await) });
        return;
    }
    // The interface's files are the same for every window; a window's own page also gets what it runs first.
    let (ipc, script) = {
        let pages = lock(&shared.interface.pages);
        let own = pages.iter().find(|(_, p)| browser.is_some() && p.browser.as_ref().map(|b| b.identifier()) == browser);
        let script = own.filter(|_| asked.main_page).map(|(label, p)| first_script(label, p));
        (own.map(|(_, p)| p).or_else(|| pages.values().next()).map(|p| p.ipc.clone()), script)
    };
    let Some(ipc) = ipc else { return give(Answer::empty(503)) };
    let path = url.path().to_owned();
    std::thread::spawn(move || give(ipc.asset(&path, script.as_deref()).into()));
}

fn first_script(label: &str, page: &Page) -> String {
    let text = |s: &str| serde_json::to_string(s).unwrap_or_default();
    format!("{}({}, {});\n{}", FIRST.trim_end(), text(label), text(&page.key), page.script)
}

/// What answers an address that is not the interface's own: clips, and Play's engine.
type Serves = fn(Option<&mobius_host::Bridge>, &tauri::http::Request<Vec<u8>>) -> tauri::http::Response<Vec<u8>>;
fn served(app: &tauri::AppHandle, asked: &Asked, from: Serves) -> Answer {
    let mut request = tauri::http::Request::builder().uri(&asked.url);
    for name in ["range", "origin"] {
        if let Some(value) = asked.header(name) {
            request = request.header(name, value);
        }
    }
    let Ok(request) = request.body(Vec::new()) else { return Answer::empty(400) };
    let bridge = app.try_state::<crate::Shell>().map(|s| s.bridge.clone());
    let response = from(bridge.as_deref(), &request);
    Answer {
        status: response.status().as_u16(),
        headers: response.headers().iter().filter_map(|(n, v)| Some((n.as_str().to_owned(), v.to_str().ok()?.to_owned()))).collect(),
        body: response.into_body(),
        sent: 0,
    }
}

/// A call from a window's page. Dragging and maximising are the window's own; `ui_ipc` answers the rest.
async fn called(ipc: &Arc<UiIpc>, command: &str, asked: Asked) -> Answer {
    let window = ipc.window();
    match command {
        "drag" => {
            crate::front::title_row_pressed(window, true);
            let _ = window.start_dragging();
            Answer::empty(204)
        }
        "maximize" => {
            crate::front::title_row_pressed(window, false);
            let _ = if window.is_maximized().unwrap_or(false) { window.unmaximize() } else { window.maximize() };
            Answer::empty(204)
        }
        _ => {
            let headers = asked.headers;
            let mut answer: Answer = ipc.handle(command, |name| headers.get(name).cloned(), asked.body).await.into();
            answer.headers.push(("mobius-events".into(), ipc.sent().to_string()));
            answer
        }
    }
}
