//! The Mobius desktop shell on Tauri. It owns the window and the core process and gives the interface one command,
//! `bridge`, which `mobius_host::Bridge` validates. Nothing else is reachable from the page.
//!
//! The shell is a library with two ways in: `src/main.rs`, the plain program (development and the end-to-end tests),
//! and on Windows `RunWinMain`, which CEF's bootstrap program calls when it is installed as mobius-shell.exe beside
//! this library as mobius-shell.dll. Only the bootstrap can start Chromium's sandbox, so the installed app runs its
//! pages sandboxed (docs/design/cef-sandbox.md).
mod work_window;
mod awake;
mod run_log;
mod secrets;
mod tray;
mod clipboard;
#[cfg(windows)]
mod computer;
#[cfg(windows)]
mod computer_act;
#[cfg(windows)]
mod computer_behind;
#[cfg(any(windows, test))]
mod computer_rank;
#[cfg(any(windows, test))]
mod computer_scroll;
mod fonts;
mod system;
mod autostart;
mod default_browser;
mod front;
mod launcher;
mod live_float;
mod recorder;
#[cfg(windows)]
mod recorder_watch;
mod menu;
mod profiles;
mod updater;
mod toast;
mod engine;
#[cfg(not(windows))]
mod web_view_engine;
mod surface;
#[cfg(target_os = "linux")]
mod linux_page;
#[cfg(target_os = "linux")]
mod linux_views;
#[cfg(windows)]
mod cef_engine;
mod cef_prefs;
mod cef_settings;
mod link_times;
#[cfg_attr(not(windows), allow(dead_code))]
mod gpu_watch;
mod hang_watch;
mod chromium_start;
mod mp4_writer;
mod ui_ipc;

use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};

use mobius_host::{Bridge, CoreProcess, Options, Status};
use serde_json::Value;
use mobius_browser::tabs::Browser;
use mobius_host::bridge::Dialogs;
#[cfg(not(windows))]
use tauri::webview::WebviewBuilder;
#[cfg(not(windows))]
use tauri::{LogicalPosition, WebviewUrl};
use tauri::{Emitter, Listener, LogicalSize, Manager, WindowBuilder, WindowEvent};

/// Opening and showing files uses the system's own programs. Choosing a file is not native yet.
/// Global shortcuts through the system registration; a combination another program has is simply refused.
struct GlobalKeys {
    handle: tauri::AppHandle,
}

impl mobius_host::quick_entry::Registrar for GlobalKeys {
    fn register(&mut self, accelerator: &str, on_press: Arc<dyn Fn() + Send + Sync>) -> bool {
        use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
        let Ok(shortcut) = accelerator.parse::<Shortcut>() else { return false };
        self.handle
            .global_shortcut()
            .on_shortcut(shortcut, move |_, _, event| {
                if event.state == ShortcutState::Pressed {
                    on_press();
                }
            })
            .is_ok()
    }

    fn unregister(&mut self, accelerator: &str) {
        use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};
        if let Ok(shortcut) = accelerator.parse::<Shortcut>() {
            let _ = self.handle.global_shortcut().unregister(shortcut);
        }
    }
}

struct SystemDialogs {
    keep_hidden: bool,
    engine: Arc<OnceLock<Arc<dyn engine::PageEngine>>>,
    handle: tauri::AppHandle,
    window: tauri::Window,
}
impl Dialogs for SystemDialogs {
    fn pick_text_file(&self) -> Option<PathBuf> {
        use tauri_plugin_dialog::DialogExt;
        self.handle.dialog().file().add_filter("Text", &["txt", "md", "json", "csv", "log", "rs", "ts", "tsx", "js", "py", "html", "css", "toml", "yaml", "yml"]).blocking_pick_file().and_then(|f| f.into_path().ok())
    }
    fn pick_folder(&self) -> Option<PathBuf> {
        use tauri_plugin_dialog::DialogExt;
        self.handle.dialog().file().blocking_pick_folder().and_then(|f| f.into_path().ok())
    }
    fn pick_vault(&self) -> Option<PathBuf> {
        use tauri_plugin_dialog::DialogExt;
        self.handle.dialog().file().add_filter("KeePass vault", &["kdbx"]).blocking_pick_file().and_then(|f| f.into_path().ok())
    }
    fn pick_password_list(&self) -> Option<PathBuf> {
        use tauri_plugin_dialog::DialogExt;
        self.handle.dialog().file().set_title("Bring in passwords").add_filter("Password list", &["csv"]).blocking_pick_file().and_then(|f| f.into_path().ok())
    }
    fn pick_key_file(&self) -> Option<PathBuf> {
        use tauri_plugin_dialog::DialogExt;
        self.handle.dialog().file().set_title("Choose the vault's key file").blocking_pick_file().and_then(|f| f.into_path().ok())
    }
    fn save_key_file(&self, name: &str) -> Option<PathBuf> {
        use tauri_plugin_dialog::DialogExt;
        self.handle.dialog().file().set_title("Where should the key file go? Keep it apart from the vault, on a USB stick say").set_file_name(format!("{name}.keyx")).add_filter("KeePass key file", &["keyx", "key"]).blocking_save_file().and_then(|f| f.into_path().ok())
    }
    fn open_path(&self, path: &std::path::Path) {
        #[cfg(windows)]
        let _ = std::process::Command::new("explorer").arg(path).spawn();
        #[cfg(target_os = "macos")]
        let _ = std::process::Command::new("open").arg(path).spawn();
        #[cfg(all(unix, not(target_os = "macos")))]
        let _ = std::process::Command::new("xdg-open").arg(path).spawn();
    }
    fn window_focused(&self) -> bool {
        front::is(&self.window)
    }
    fn show_notice(&self, notice: &mobius_host::notify::Notice) {
        #[cfg(windows)]
        toast::show(&self.handle.config().identifier, notice);
        #[cfg(not(windows))]
        {
            use tauri_plugin_notification::NotificationExt;
            let mut builder = self.handle.notification().builder().title(&notice.title).body(&notice.body);
            if !notice.silent {
                builder = builder.sound("default");
            }
            let _ = builder.show();
        }
    }
    fn awake_blocker(&self) -> Box<dyn mobius_host::awake::Blocker> {
        Box::new(awake::SystemBlocker::new())
    }
    fn shortcut_registrar(&self) -> Box<dyn mobius_host::quick_entry::Registrar> {
        Box::new(GlobalKeys { handle: self.handle.clone() })
    }
    fn show_launcher(&self) {
        if !self.keep_hidden {
            launcher::toggle(&self.handle);
        }
    }
    fn bring_forward(&self) {
        if self.keep_hidden {
            return;
        }
        let _ = self.window.unminimize();
        let _ = self.window.show();
        let _ = self.window.set_focus();
    }
    #[cfg(windows)]
    fn window_pdf(&self) -> Option<Vec<u8>> {
        // The window's own page through the DevTools protocol, as the Browser keeps a tab's page: laid out with the
        // page's print styles, so what Docs, Sheets or Slides shows for Print is what the PDF holds.
        surface::Surface::of(&self.handle, "main")?.pdf()
    }
    fn cancel_download(&self, path: &std::path::Path) {
        if let Some(engine) = self.engine.get() {
            engine.cancel_download(path);
        }
    }
    fn show_path(&self, path: &std::path::Path) {
        #[cfg(windows)]
        let _ = std::process::Command::new("explorer").arg(format!("/select,{}", path.display())).spawn();
        #[cfg(target_os = "macos")]
        let _ = std::process::Command::new("open").arg("-R").arg(path).spawn();
        #[cfg(all(unix, not(target_os = "macos")))]
        let _ = path.parent().map(|dir| std::process::Command::new("xdg-open").arg(dir).spawn());
    }
}

/// One answer of the `media` address: `/<project>/<clip>`, with the part of the file the Range header asks for.
fn media_response(bridge: Option<&Bridge>, request: &tauri::http::Request<Vec<u8>>) -> tauri::http::Response<Vec<u8>> {
    use tauri::http::{Response, StatusCode, header};
    let fail = |status: StatusCode| Response::builder().status(status).body(Vec::new()).unwrap_or_default();
    let Some(bridge) = bridge else { return fail(StatusCode::SERVICE_UNAVAILABLE) };
    let path = request.uri().path().trim_start_matches('/');
    let decode = |s: &str| percent_decode(s);
    let Some((project, clip)) = path.split_once('/').map(|(p, c)| (decode(p), decode(c))) else { return fail(StatusCode::NOT_FOUND) };
    // Without a range, the whole clip (the window on Linux reads it once to play from memory).
    let range = request.headers().get(header::RANGE).and_then(|v| v.to_str().ok());
    match bridge.media_part(&project, &clip, range) {
        Ok((bytes, start, len, kind)) => {
            let end = start + bytes.len() as u64;
            Response::builder()
                .status(if range.is_some() { StatusCode::PARTIAL_CONTENT } else { StatusCode::OK })
                .header(header::CONTENT_TYPE, kind)
                .header(header::ACCEPT_RANGES, "bytes")
                // The window reads clips across addresses on Linux (to play them from memory); only its own page may.
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, own_origin(request))
                .header(header::CONTENT_RANGE, format!("bytes {start}-{}/{len}", end.saturating_sub(1)))
                .header(header::CONTENT_LENGTH, bytes.len())
                .body(bytes)
                .unwrap_or_default()
        }
        Err(e) if e.contains("not there") || e.contains("not a clip") => fail(StatusCode::NOT_FOUND),
        Err(_) => fail(StatusCode::RANGE_NOT_SATISFIABLE),
    }
}

/// The interface page's own origin, if the request came from it, else nothing another page could use.
fn own_origin(request: &tauri::http::Request<Vec<u8>>) -> &'static str {
    match request.headers().get(tauri::http::header::ORIGIN).and_then(|v| v.to_str().ok()) {
        Some("tauri://localhost") => "tauri://localhost",
        Some("http://tauri.localhost") => "http://tauri.localhost",
        _ => "null",
    }
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && let Some(b) = s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok())
        {
            out.push(b);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

struct Shell {
    bridge: Arc<Bridge>,
    /// Where Little Mobius keeps its place on the screen between openings.
    mini_place: PathBuf,
    /// The interface's view state, copied out of the web view's storage so it carries over to another engine.
    ui_state: PathBuf,
    /// What the tray shows now, so a change only redraws what changed.
    tray: std::sync::Mutex<Option<tray::Shown>>,
    /// The menus in the macOS menu bar now.
    menu: std::sync::Mutex<Option<Vec<menu::Spec>>>,
    /// The data folder every profile lives in.
    profiles_base: PathBuf,
    /// The script every interface window runs first (`__MOBIUS_SYSTEM__`), so a work window gets what the main one does.
    system_script: String,
}

/// Linux: where every web view keeps its storage (the interface's saved state, pages' cookies), inside Mobius's own
/// data folder, so separate data folders stay separate and Remove all data takes it too.
#[cfg(target_os = "linux")]
static WEB_DATA: OnceLock<PathBuf> = OnceLock::new();

#[cfg(target_os = "linux")]
pub(crate) fn web_data() -> Option<PathBuf> {
    WEB_DATA.get().cloned()
}

/// Little Mobius: a small window that keeps the agent at hand over other apps. It shows the same interface, which sees
/// the window's label and draws only the conversation.
const MINI: &str = "mini";

/// Where a window was last put, in logical pixels, if that spot is still on one of the screens. Its size is kept
/// within `min` and a sensible largest size.
fn kept_place(app: &tauri::AppHandle, file: &std::path::Path, min: (f64, f64)) -> Option<(f64, f64, f64, f64)> {
    let kept = mobius_store::file::read_json(file)?;
    let get = |k: &str| kept.get(k).and_then(Value::as_f64).filter(|v| v.is_finite());
    let (x, y, w, h) = (get("x")?, get("y")?, get("width")?.clamp(min.0, 8000.0), get("height")?.clamp(min.1, 5000.0));
    // Its top-left corner must be well inside a screen, so a screen since unplugged never hides it.
    let on_screen = app.available_monitors().ok()?.iter().any(|m| {
        let scale = m.scale_factor();
        let area = m.work_area();
        let (left, top) = (f64::from(area.position.x) / scale, f64::from(area.position.y) / scale);
        let (right, bottom) = (left + f64::from(area.size.width) / scale, top + f64::from(area.size.height) / scale);
        x >= left && y >= top && x + 80.0 <= right && y + 40.0 <= bottom
    });
    on_screen.then_some((x, y, w, h))
}

fn keep_window_place(window: &tauri::Window, file: &std::path::Path) {
    let maximized = window.is_maximized().unwrap_or(false);
    if maximized || window.is_minimized().unwrap_or(false) {
        let mut kept = mobius_store::file::read_json(file).unwrap_or_else(|| serde_json::json!({}));
        if !maximized || kept.get("maximized") == Some(&Value::Bool(true)) || !kept.is_object() {
            return;
        }
        kept["maximized"] = Value::Bool(true);
        mobius_store::file::write_json(file, &kept);
        return;
    }
    let (Ok(scale), Ok(at), Ok(size)) = (window.scale_factor(), window.outer_position(), window.inner_size()) else { return };
    let (at, size) = (at.to_logical::<f64>(scale), size.to_logical::<f64>(scale));
    mobius_store::file::write_json(file, &serde_json::json!({ "x": at.x, "y": at.y, "width": size.width, "height": size.height, "maximized": false }));
}

/// Shows a window without making it the one in front: the keyboard stays with the program the person is in, until
/// they click in it.
fn show_quietly(window: &tauri::Window) {
    // On Windows, Tauri brings a window that is shown forward again with every change to how it may be used.
    #[cfg(windows)]
    front::show_behind(window);
    #[cfg(not(windows))]
    {
        let _ = window.set_focusable(false);
        let _ = window.show();
        let _ = window.set_focusable(true);
    }
}

/// The card is being opened beside the program the person is in: making its page must not bring it forward either
/// (cef_engine/chromium/interface.rs).
static CARD_BESIDE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[cfg(windows)]
pub(crate) fn card_opens_beside() -> bool {
    CARD_BESIDE.load(std::sync::atomic::Ordering::SeqCst)
}

/// Little Mobius opened from Mobius Live's bar over other programs (live_float.rs): beside the program the person is
/// in, without taking the keyboard until they click in it.
/// With `keys`, it comes to the front with the keyboard in it (asked for by its key, from anywhere).
pub(crate) fn open_card(app: &tauri::AppHandle, keys: bool) -> Result<Value, Value> {
    let Some(shell) = app.try_state::<Shell>() else { return Ok(Value::Null) };
    let result = open_little_mobius(app, &shell.mini_place, true, keys);
    if keys && let Some(card) = app.get_window(MINI) {
        // Asked for by a key pressed in another program: Windows lets the program the person just used in bring a
        // window forward only the supported ways.
        #[cfg(windows)]
        if let Ok(handle) = card.hwnd() {
            let _ = computer::win::bring_forward(windows::Win32::Foundation::HWND(handle.0 as _));
        }
        let _ = card.set_focus();
        if let Some(page) = surface::Surface::of(app, MINI) {
            page.focus();
        }
        let _ = app.emit_to(MINI, "mobius:card-keys", ());
    }
    let _ = app.emit("mobius:mini", app.get_window(MINI).is_some());
    result
}

/// Whether Little Mobius is on the screen: while it is, it stands in for Mobius Live's bar.
pub(crate) fn card_showing(app: &tauri::AppHandle) -> bool {
    app.get_window(MINI).is_some_and(|mini| mini.is_visible().unwrap_or(false) && !mini.is_minimized().unwrap_or(false))
}

pub(crate) const CARD: &str = MINI;

/// Opened from Mobius Live, the card goes on the screen the person is working on: where it was last put if that is on
/// this screen, else this screen's bottom-right corner, clear of the taskbar. In the screen's own pixels, so a screen
/// with another scale gets it at the right place.
fn card_to_work_screen(app: &tauri::AppHandle, card: &tauri::Window) {
    let Some(screen) = live_float::work_monitor(app) else { return };
    let same = |a: &tauri::Monitor, b: &tauri::Monitor| a.position() == b.position() && a.size() == b.size();
    if card.current_monitor().ok().flatten().is_some_and(|on| same(&on, &screen)) {
        return;
    }
    let (Ok(size), area, scale) = (card.outer_size(), screen.work_area(), screen.scale_factor()) else { return };
    let margin = (24.0 * scale).round() as i32;
    let (w, h) = (i32::try_from(size.width).unwrap_or(0), i32::try_from(size.height).unwrap_or(0));
    let (across, down) = (i32::try_from(area.size.width).unwrap_or(0), i32::try_from(area.size.height).unwrap_or(0));
    let x = (area.position.x + across - w - margin).max(area.position.x);
    let y = (area.position.y + down - h - margin).max(area.position.y);
    let _ = card.set_position(tauri::PhysicalPosition::new(x, y));
}

/// With `quiet` it opens beside the program the person is in, which keeps the keyboard; with `keys` too, the caller
/// brings it to the front next.
fn open_little_mobius(app: &tauri::AppHandle, place_file: &std::path::Path, quiet: bool, keys: bool) -> Result<Value, Value> {
    let fail = |message: String| serde_json::json!({ "kind": "invalid", "message": message });
    // Closing it goes back to the program the person was in last.
    front::follow(app);
    if let Some(mini) = app.get_window(MINI) {
        let _ = mini.unminimize();
        if quiet {
            card_to_work_screen(app, &mini);
            show_quietly(&mini);
        } else {
            let _ = mini.show();
            let _ = mini.set_focus();
        }
        return Ok(Value::Null);
    }
    let kept = kept_place(app, place_file, (320.0, 380.0));
    let (width, height) = kept.map_or((380.0, 560.0), |(_, _, w, h)| (w, h));
    // Where it was last put; the first time, the bottom-right corner of the screen Mobius is on, clear of the
    // taskbar, like a chat that pops out.
    let place = if let Some((x, y, _, _)) = kept {
        Some((x, y))
    } else if let Some(monitor) = app.get_window("main").and_then(|main| main.current_monitor().ok().flatten()) {
        let scale = monitor.scale_factor();
        let area = monitor.work_area();
        let (left, top) = (f64::from(area.position.x) / scale, f64::from(area.position.y) / scale);
        let (across, down) = (f64::from(area.size.width) / scale, f64::from(area.size.height) / scale);
        const MARGIN: f64 = 24.0;
        // A title bar and frame sit outside the inner size; leave room for them.
        const FRAME: f64 = 40.0;
        let x = (left + across - width - MARGIN).max(left);
        let y = (top + down - height - FRAME - MARGIN).max(top);
        Some((x, y))
    } else {
        None
    };
    CARD_BESIDE.store(quiet && !keys, std::sync::atomic::Ordering::SeqCst);
    let mini = surface::interface_window!(app, MINI, String::new(), |window| {
        let window = window.title("Little Mobius").inner_size(width, height).min_inner_size(320.0, 380.0).always_on_top(true).focused(!quiet);
        match place {
            Some((x, y)) => window.position(x, y),
            None => window,
        }
    })
    .map_err(|e| fail(format!("Little Mobius could not open: {e}")))?;
    if quiet {
        card_to_work_screen(app, &mini);
    }
    // Its place is kept as it is moved or resized.
    let (placed, file) = (mini.clone(), place_file.to_path_buf());
    let handle = app.clone();
    mini.on_window_event(move |event| {
        // However it is closed (Escape, its X, back to the Live bar): the program the person was in has the keyboard again.
        if let tauri::WindowEvent::CloseRequested { .. } = event {
            front::back_from(&[MINI, live_float::LABEL].iter().filter_map(|label| handle.get_window(label)).collect::<Vec<_>>());
        }
        if !matches!(event, tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_)) {
            return;
        }
        let (Ok(scale), Ok(at), Ok(size)) = (placed.scale_factor(), placed.outer_position(), placed.inner_size()) else { return };
        let (at, size) = (at.to_logical::<f64>(scale), size.to_logical::<f64>(scale));
        mobius_store::file::write_json(&file, &serde_json::json!({ "x": at.x, "y": at.y, "width": size.width, "height": size.height }));
    });
    Ok(Value::Null)
}

fn little_mobius(app: &tauri::AppHandle, method: &str, place_file: &std::path::Path) -> Result<Value, Value> {
    match method {
        "open" => open_little_mobius(app, place_file, false, true),
        "close" => {
            if let Some(mini) = app.get_window(MINI) {
                let _ = mini.close();
            }
            Ok(Value::Null)
        }
        "isOpen" => Ok(Value::Bool(app.get_window(MINI).is_some())),
        // From Little Mobius back to the full window.
        "showMain" => {
            if let Some(main) = app.get_window("main") {
                let _ = main.unminimize();
                let _ = main.show();
                let _ = main.set_focus();
            }
            Ok(Value::Null)
        }
        "setOnTop" => Ok(Value::Null),
        _ => Err(serde_json::json!({ "kind": "not_available", "message": "Not a Little Mobius call." })),
    }
}

/// The main window as the title row sees it.
fn window_state(window: &tauri::Window) -> Value {
    let platform = if cfg!(windows) { "win32" } else if cfg!(target_os = "macos") { "darwin" } else { "linux" };
    serde_json::json!({
        "maximized": window.is_maximized().unwrap_or(false),
        "fullScreen": window.is_fullscreen().unwrap_or(false),
        "focused": front::is(window),
        "platform": platform,
    })
}

/// Tells `window`'s own page when it is maximised, restored, comes to the front or goes behind: its title row draws
/// maximise or restore, and dims when the window is not in front.
pub(crate) fn tell_window_state(window: &tauri::Window) {
    let (this, last) = (window.clone(), Mutex::new(Value::Null));
    let tell = std::sync::Arc::new(move || {
        let state = window_state(&this);
        let mut last = last.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if *last != state {
            let _ = this.emit_to(this.label(), "mobius:window-state", state.clone());
            *last = state;
        }
    });
    let resized = tell.clone();
    front::watch(window, move |_| tell());
    window.on_window_event(move |event| {
        if let WindowEvent::Resized(_) = event {
            resized();
        }
    });
}

/// The title row's window buttons, and the title the taskbar and Alt+Tab show, for the window the call came from (the
/// main window or a work window). `None` for a call the core answers.
fn window_call(window: &tauri::Window, method: &str, args: &[Value]) -> Option<Result<Value, Value>> {
    let window = window.clone();
    let done = match method {
        "minimize" => window.minimize(),
        "toggleMaximize" => {
            if window.is_maximized().unwrap_or(false) {
                window.unmaximize()
            } else {
                window.maximize()
            }
        }
        // As the system's close button: with the tray, it hides the window (see the window's events).
        "close" => window.close(),
        "setTitle" => window.set_title(args.first().and_then(Value::as_str).filter(|t| !t.trim().is_empty()).unwrap_or("Mobius")),
        "getState" => return Some(Ok(window_state(&window))),
        _ => return None,
    };
    Some(done.map(|()| Value::Null).map_err(|e| serde_json::json!({ "kind": "invalid", "message": e.to_string() })))
}

/// A frame (a JPEG, or H.264 the window encoded) or some sound (16-bit PCM) for a film being made, as raw bytes; the headers say which film
/// (`mobius-job`), which (`mobius-kind`: video, h264 or audio) and when (`mobius-at`, microseconds). It waits while the encoder
/// is behind, so the window cannot run ahead of it.
#[tauri::command]
async fn mp4_part(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let header = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok()).map(str::to_owned);
    let job = header("mobius-job").and_then(|v| v.parse::<u64>().ok()).ok_or("Which film?")?;
    let at = header("mobius-at").and_then(|v| v.parse::<i64>().ok()).ok_or("At what time?")?;
    let kind = header("mobius-kind").unwrap_or_default();
    let key = header("mobius-key").as_deref() == Some("1");
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("A frame or sound comes as bytes.".into()) };
    film_part(job, at, kind, key, bytes.clone()).await
}

/// A part of a film, however it came (Tauri's command above, or `ui_ipc` for a window drawn by Chromium).
pub(crate) async fn film_part(job: u64, at: i64, kind: String, key: bool, bytes: Vec<u8>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || match kind.as_str() {
        "video" => mp4_writer::video(job, at, bytes),
        "audio" => mp4_writer::audio(job, at, bytes),
        "h264" => mp4_writer::coded(job, at, key, bytes),
        _ => Err("A part is video or audio.".into()),
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Finishes a film and gives it back as bytes (the app saves it where its exports go); the shell's copy is removed.
#[tauri::command]
async fn mp4_finish(job: u64) -> Result<tauri::ipc::Response, String> {
    film_finish(job).await.map(tauri::ipc::Response::new)
}

/// The finished film's bytes; the shell's copy is removed.
pub(crate) async fn film_finish(job: u64) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = mp4_writer::finish(job)?;
        let film = std::fs::read(&path).map_err(|e| e.to_string());
        let _ = std::fs::remove_file(&path);
        film
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The one door from the interface into Rust (and the two film calls above, which carry bytes).
#[tauri::command]
async fn bridge(app: tauri::AppHandle, webview: tauri::Webview, namespace: String, method: String, args: Vec<Value>) -> Result<Value, Value> {
    bridge_call(app, webview.window(), webview.label().to_owned(), namespace, method, args).await
}

/// What `bridge` does, for the window `window` whose interface is `label`: also called by `ui_ipc` for an interface
/// drawn by Chromium, which has no Tauri web view to name.
pub(crate) async fn bridge_call(app: tauri::AppHandle, window: tauri::Window, label: String, namespace: String, method: String, args: Vec<Value>) -> Result<Value, Value> {
    let shell = app.state::<Shell>();
    // Software Update is the shell's own: it replaces the shell.
    if namespace == "updates" {
        return updater::call(&app, &method).await;
    }
    // MP4 films through Windows' own encoders (docs/design/mp4-export.md). Frames and sound go through `mp4_part`, the
    // finished film comes back through `mp4_finish`; only these two calls are here.
    if namespace == "mp4" {
        return Ok(match method.as_str() {
            "open" => {
                let number = |i: usize| args.first().and_then(|shape| shape.get(["width", "height", "fps", "sampleRate", "channels"][i])).and_then(Value::as_u64).and_then(|v| u32::try_from(v).ok()).unwrap_or(0);
                let coded = args.first().and_then(|shape| shape.get("video")).and_then(Value::as_str) == Some("h264");
                let shape = mp4_writer::Shape { width: number(0), height: number(1), fps: number(2), sample_rate: number(3), channels: number(4), coded };
                match mp4_writer::open_in_temp(shape) {
                    Ok(id) => serde_json::json!({ "ok": true, "id": id }),
                    Err(message) => serde_json::json!({ "ok": false, "message": message }),
                }
            }
            "cancel" => {
                mp4_writer::cancel(args.first().and_then(Value::as_u64).unwrap_or(0));
                serde_json::json!({ "ok": true })
            }
            _ => return Err(serde_json::json!({ "kind": "not_available", "message": "Not an mp4 call." })),
        });
    }
    if namespace == "profiles" {
        let base = &shell.profiles_base;
        let mut profiles = profiles::Profiles::read(base);
        let name = args.get(1).and_then(Value::as_str).unwrap_or("");
        let id = args.first().and_then(Value::as_str).unwrap_or("");
        let changed = match method.as_str() {
            "list" => return Ok(profiles.to_json()),
            "create" => profiles.create(args.first().and_then(Value::as_str).unwrap_or("")).map(|_| ()),
            "rename" => profiles.rename(id, name),
            "remove" => profiles.remove(id),
            "switch" => profiles.switch(id),
            _ => return Err(serde_json::json!({ "kind": "not_available", "message": "Not a profiles call." })),
        };
        return Ok(match changed.and_then(|()| profiles.write(base)) {
            Ok(()) => {
                if method == "switch" {
                    // A different profile is a different set of data: Mobius starts again with it.
                    app.request_restart();
                }
                serde_json::json!({ "ok": true, "profiles": profiles.to_json() })
            }
            Err(error) => serde_json::json!({ "ok": false, "error": error }),
        });
    }
    if namespace == "menu" && method == "set" {
        let mut before = shell.menu.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        return menu::set(&app, &mut before, &args);
    }
    if namespace == "tray" && method == "quit" {
        tray::quit(&app);
        return Ok(Value::Null);
    }
    if namespace == "tray" && method == "savedForQuit" {
        tray::saved_for_quit();
        return Ok(Value::Null);
    }
    if namespace == "tray" && method == "set" {
        let mut before = shell.tray.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        return tray::set(&app, &mut before, &args);
    }
    if namespace == "launcher" {
        return launcher::call(&app, &method, &args);
    }
    if namespace == "liveBar" {
        return live_float::call(&app, &method, &args);
    }
    // Recorder: the screen's side of it. What is recorded is kept by the host (`recorder` calls not named here).
    if namespace == "recording" {
        // Only the main window records; the bar's own window may only read what it shows and say what was pressed.
        let bar = label == recorder::LABEL;
        if bar != matches!(method.as_str(), "last" | "act") || !(bar || label == "main") {
            return Err(serde_json::json!({ "kind": "not_available", "message": "Not a call for this window." }));
        }
        return tauri::async_runtime::spawn_blocking(move || recorder::call(&app, &method, &args)).await.unwrap_or_else(|e| Err(serde_json::json!({ "kind": "failed", "message": e.to_string() })));
    }
    if namespace == "clipboard" {
        return clipboard::call(&app, &method, &args);
    }
    // Passwords (Apps lead): a password goes from the open vault straight to the clipboard, marked private so
    // clipboard history (Windows' and Mobius's own) leaves it out, and is cleared after a while.
    if namespace == "passwords" && method == "copy" {
        let (id, field) = (args.first().and_then(Value::as_str).unwrap_or_default(), args.get(1).and_then(Value::as_str).unwrap_or("password"));
        return match shell.bridge.password_secret(id, field) {
            Ok(secret) => Ok(serde_json::json!({ "ok": clipboard::copy_secret(&secret), "clearsIn": clipboard::SECRET_FOR.as_secs() })),
            Err(message) => Ok(serde_json::json!({ "ok": false, "message": message })),
        };
    }
    // Type (Apps lead): installing an exported font for this Windows user.
    if namespace == "type" && method == "installFont" {
        let (path, file, full) = (args.first().and_then(Value::as_str).unwrap_or_default(), args.get(1).and_then(Value::as_str).unwrap_or_default(), args.get(2).and_then(Value::as_str).unwrap_or_default());
        return Ok(match shell.bridge.type_font_file(path, file) {
            Some(font) if !full.trim().is_empty() => fonts::install(&font, full.trim()),
            _ => serde_json::json!({ "ok": false, "message": "Export the font first." }),
        });
    }
    if namespace == "system" {
        return system::call(&method, &args);
    }
    // The Live bar's answer to Mobius asking for the person's mouse or keyboard.
    if namespace == "borrow" && method == "answer" {
        #[cfg(windows)]
        match args.first().and_then(Value::as_str) {
            Some("skip") => computer_act::answer(computer_act::Answer::Skip),
            Some("later") => computer_act::answer(computer_act::Answer::NotNow),
            _ => return Err(serde_json::json!({ "kind": "invalid", "message": "Skip or later." })),
        }
        return Ok(Value::Null);
    }
    if namespace == "window" && let Some(result) = window_call(&window, &method, &args) {
        return result;
    }
    if namespace == "windows" {
        return work_window::call(&app, &label, &method, &args, &shell.system_script);
    }
    // Whether Chromium draws with the GPU this start: without it no H.264 picture shows. Null before it starts, and on
    // macOS and Linux.
    if namespace == "uiEngine" {
        return match method.as_str() {
            "get" => Ok(serde_json::json!({ "gpu": gpu_watch::drawing() })),
            _ => Err(serde_json::json!({ "kind": "not_available", "message": "Not an engine call." })),
        };
    }
    // Settings › Browser: Mobius as the default browser, and links handed to it by other programs.
    if namespace == "defaultBrowser" {
        let failed = |message: String| serde_json::json!({ "kind": "invalid", "message": message });
        return match method.as_str() {
            "get" => Ok(serde_json::json!({ "available": default_browser::AVAILABLE, "isDefault": default_browser::is_default() })),
            "make" => default_browser::register().and_then(|()| default_browser::open_settings()).map(|()| Value::Null).map_err(failed),
            "takeLinks" => Ok(serde_json::json!(default_browser::take_links())),
            _ => Err(serde_json::json!({ "kind": "not_available", "message": "Not a default browser call." })),
        };
    }
    if namespace == "uiState" {
        return ui_state(&method, &args, &shell.ui_state);
    }
    // Settings › General: start Mobius with Windows, the same Run entry as the tray's tick, which follows.
    if namespace == "startup" {
        return Ok(match method.as_str() {
            "set" => {
                let on = args.first().and_then(Value::as_bool).unwrap_or(false);
                let result = autostart::set(on);
                tray::refresh(&app);
                match result {
                    Ok(()) => serde_json::json!({ "ok": true }),
                    Err(message) => serde_json::json!({ "ok": false, "error": message }),
                }
            }
            _ => serde_json::json!({ "available": autostart::AVAILABLE, "enabled": autostart::enabled() }),
        });
    }
    if namespace == "mini" {
        if method == "setOnTop" && let Some(mini) = app.get_window(MINI) {
            let _ = mini.set_always_on_top(args.first().and_then(Value::as_bool).unwrap_or(true));
        }
        let result = little_mobius(&app, &method, &shell.mini_place);
        if method == "open" || method == "close" {
            let _ = app.emit("mobius:mini", app.get_window(MINI).is_some() && method == "open");
        }
        return result;
    }
    let bridge = Arc::clone(&shell.bridge);
    // Some calls wait for the core for a long time (a search, a download): they get a thread of their own.
    tauri::async_runtime::spawn_blocking(move || bridge.call(&namespace, &method, &args))
        .await
        .map_err(|_| serde_json::json!({ "kind": "invalid", "message": "That did not finish." }))?
        .map_err(|e| serde_json::json!({ "kind": e.kind(), "message": e.message() }))
}

fn daemon_path() -> PathBuf {
    if let Ok(path) = std::env::var("MOBIUS_CORE_BIN") {
        return PathBuf::from(path);
    }
    let name = if cfg!(windows) { "mobius-cored.exe" } else { "mobius-cored" };
    std::env::current_exe().ok().and_then(|exe| exe.parent().map(|dir| dir.join(name))).unwrap_or_else(|| PathBuf::from(name))
}

fn emit_for(handle: &tauri::AppHandle) -> mobius_browser::tabs::Notify {
    let handle = handle.clone();
    Arc::new(move |name, payload| {
        let _ = handle.emit(name, payload);
    })
}

/// Has the Browser's idle pages rest while Mobius runs, looking every few minutes, unless Settings turned that off.
/// `after` is a shorter time out of sight, for tests.
fn rest_tabs(browser: &Arc<Browser>, bridge: &Arc<mobius_host::Bridge>, after: Option<std::time::Duration>) {
    let idle = after.unwrap_or(mobius_browser::rest::REST_AFTER);
    let every = after.map_or(std::time::Duration::from_secs(300), |a| a / 2);
    let (browser, bridge) = (Arc::downgrade(browser), Arc::downgrade(bridge));
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(every);
            let (Some(browser), Some(bridge)) = (browser.upgrade(), bridge.upgrade()) else { return };
            if bridge.browser_settings().rest_tabs {
                let rested = browser.rest_idle(idle);
                if rested > 0 {
                    eprintln!("[mobius] browser: {rested} idle page(s) now rest");
                }
            }
        }
    });
}

/// Passes browser updates on, and when `file` is given keeps the open tabs in it whenever they change.
fn keep_tabs(notify: mobius_browser::tabs::Notify, file: Option<PathBuf>) -> mobius_browser::tabs::Notify {
    let Some(file) = file else { return notify };
    let last = Arc::new(std::sync::Mutex::new(Value::Null));
    Arc::new(move |name, payload| {
        if name == "mobius:browser-state" {
            let session = mobius_browser::session::session_of(&payload);
            let mut kept = last.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            if *kept != session {
                mobius_store::file::write_json(&file, &session);
                *kept = session;
            }
        }
        notify(name, payload);
    })
}

/// Chromium for this window and the Browser's pages, started when the window's interface is first drawn. None when its
/// folder in the profile can't be made.
#[cfg(windows)]
fn chromium(window: &tauri::Window, data_dir: &std::path::Path) -> Option<Arc<cef_engine::CefEngine>> {
    let handle = window.hwnd().ok()?.0 as isize;
    // Chromium starts on the main thread.
    let app = window.app_handle().clone();
    let on_main = move |work: Box<dyn FnOnce() + Send>| {
        let _ = app.run_on_main_thread(work);
    };
    // The scale is read on Chromium's own thread. It must not ask the window through Tauri: that waits for the main
    // thread, and when the main thread is waiting on Chromium's (a message to a page's window) neither moves again.
    cef_engine::CefEngine::new(handle, &data_dir.join("chromium"), move || cef_engine::window_scale(handle), on_main)
}

/// Whether a theme chosen in settings is a dark one; `None` follows the system. Cool dark is a dark theme and Mid grey
/// a light one; the stylesheet paints the difference.
fn dark_theme(theme: &str) -> Option<bool> {
    match theme {
        "dark" | "cool" => Some(true),
        "light" | "mid" => Some(false),
        _ => None,
    }
}

struct Engines(Arc<dyn engine::PageEngine>);

/// Starts Mobius: the window, the core, and (when Chromium starts it again) one of Chromium's helper processes.
pub fn run() {
    // Chromium starts this program again for its helper processes; they do their work and leave.
    #[cfg(windows)]
    if let Some(code) = cef_engine::run_helper_process() {
        std::process::exit(code);
    }
    // A delete Windows refuses in the workspace says which program holds the files.
    #[cfg(windows)]
    let _ = mobius_workspace::notes::FILE_HOLDERS.set(file_holders);
    let mut app = tauri::Builder::default();
    // One Mobius: starting it again while it waits in the tray brings its window back, never a second copy on the same
    // data; started again with --quit (the installer, before it replaces the files), it quits as the tray's Quit does.
    // Tests start many copies at once, each with its own data.
    if !std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1") {
        app = app.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if tray::asks_to_quit(&args) {
                tray::quit(app);
            } else {
                tray::show_main(app);
                // A link opened from another program while Mobius runs: a tab in the window in front.
                let links = default_browser::links_in(&args);
                if !links.is_empty() {
                    let _ = app.emit_to("main", "mobius:open-links", links);
                }
            }
        }));
    }
    let app = app
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![bridge, mp4_part, mp4_finish])
        // Video clips for the window's player, streamed in parts as it asks: only clips in a Video project.
        .register_asynchronous_uri_scheme_protocol("media", |ctx, request, responder| {
            let shell = ctx.app_handle().try_state::<Shell>().map(|s| s.bridge.clone());
            std::thread::spawn(move || responder.respond(media_response(shell.as_deref(), &request)));
        })
        .setup(|app| {
            // Asked to quit with no Mobius running: there is nothing to quit, so start nothing.
            if tray::asks_to_quit(&std::env::args().collect::<Vec<_>>()) {
                app.handle().exit(0);
                return Ok(());
            }
            // A link that started Mobius waits until the window asks for it.
            default_browser::keep_start_links(&std::env::args().collect::<Vec<_>>());
            let test_mode = std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1");
            let base_dir = match std::env::var("MOBIUS_USER_DATA") {
                Ok(dir) if test_mode => PathBuf::from(dir),
                _ => app.path().app_data_dir()?,
            };
            std::fs::create_dir_all(&base_dir)?;
            // The open profile's own folder. Models and the local engine are shared by every profile: they are large,
            // and the same on one computer.
            let data_dir = profiles::Profiles::read(&base_dir).folder(&base_dir);
            std::fs::create_dir_all(&data_dir)?;
            // In the profile's folder, so Remove all data takes it too.
            run_log::keep(&data_dir, &app.package_info().version.to_string());
            // Chromium kept ending Mobius as it started: say so, and start nothing until the person has chosen.
            #[cfg(windows)]
            if chromium_start::keeps_failing(&data_dir, &app.package_info().version.to_string()) {
                chromium_start::say_it_failed(app.handle(), &data_dir);
                return Ok(());
            }
            let handle = app.handle().clone();
            let slot: Arc<OnceLock<Arc<Bridge>>> = Arc::new(OnceLock::new());
            let (status_slot, note_slot, request_slot) = (slot.clone(), slot.clone(), slot.clone());
            let args = mobius_host::start::core_args(&data_dir, &base_dir, test_mode);
            let core = Arc::new(CoreProcess::start(Options {
                binary: daemon_path(),
                args,
                on_status: Arc::new(move |status: Status| {
                    if let Some(b) = status_slot.get() {
                        b.on_core_status(status);
                    }
                }),
                on_notification: Arc::new(move |method, params| {
                    if let Some(b) = note_slot.get() {
                        b.on_core_notification(method, params);
                    }
                }),
                on_request: Some(Arc::new(move |method, params| match request_slot.get() {
                    Some(b) => b.host_request(method, params),
                    None => Err("not ready".to_owned()),
                })),
                log: Arc::new(|line| eprintln!("[core] {line}")),
            }));
            let emit_handle = handle.clone();
            let emit: mobius_host::bridge::Emit = Arc::new(move |name, payload| {
                let _ = emit_handle.emit(name, payload);
            });
            let secret_store: Arc<dyn mobius_host::secrets::Secrets> =
                if std::env::var("MOBIUS_TEST").is_ok_and(|v| v == "1") { Arc::new(mobius_host::secrets::FileSecrets::new(data_dir.join("test-secrets.json"))) } else { Arc::new(mobius_host::secrets::Pieces(secrets::OsSecrets)) };
            let bridge = Arc::new(Bridge::new(core.clone(), data_dir.clone(), emit, secret_store));
            let _ = slot.set(bridge.clone());
            bridge.share_self();
            bridge.start_models();
            bridge.start_schedules();
            // The core may have become ready before the bridge existed.
            bridge.on_core_status(core.status());
            if test_mode {
                mobius_host::start::ready_for_tests(&bridge, &core);
            }
            let quit_handle = handle.clone();
            bridge.set_quit(Arc::new(move || quit_handle.exit(0)));
            // Mobius using other programs (Settings > Safety > Let Mobius use this computer): Windows so far.
            #[cfg(windows)]
            bridge.set_computer(Arc::new(computer::SystemComputer));
            // Mobius borrowing the person's mouse or keyboard: the Live bar says so and offers Not now / Skip this step.
            #[cfg(windows)]
            {
                let borrow_handle = handle.clone();
                computer_act::on_borrow(Arc::new(move |notice| {
                    let _ = borrow_handle.emit("mobius:borrow", notice);
                }));
            }
            app.manage(updater::Updates::new(test_mode));
            app.manage(clipboard::Clipboard::default());
            updater::start(&handle);
            // What the system asks of the interface before it draws: no see-through glass when transparency effects are
            // off (Windows Settings, Personalization, Colors), as prefers-reduced-transparency may not say. And the
            // regional format, which dates and times follow (the web view knows only the display language).
            let system_script = format!(
                "window.__MOBIUS_SYSTEM__ = {{ reducedTransparency: {}, locale: {}, space: {} }};",
                transparency_off(),
                serde_json::to_string(&mobius_host::bridge::system_locale()).unwrap_or_else(|_| "null".to_owned()),
                // Which set of data is open, so the window keeps its view state apart for each profile.
                serde_json::to_string(&profiles::space_id(&data_dir)).unwrap_or_else(|_| "null".to_owned())
            );
            // A hung window leaves a dump to read afterwards (hang_watch.rs). Tests start and kill the app hundreds of times
            // on busy runners; they go without one unless they ask for it.
            if !test_mode || std::env::var("MOBIUS_HANG_DUMPS").is_ok_and(|v| v == "1") {
                let main = app.handle().clone();
                hang_watch::start(move |work| { let _ = main.run_on_main_thread(work); }, &data_dir);
            }
            app.manage(Shell { bridge: bridge.clone(), mini_place: data_dir.join("little-mobius.json"), ui_state: data_dir.join("ui-state.json"), tray: std::sync::Mutex::new(None), menu: std::sync::Mutex::new(None), profiles_base: base_dir.clone(), system_script: system_script.clone() });
            // A choice in the macOS menu bar goes to the interface, which runs it.
            handle.on_menu_event(|app, event| menu::on_event(app, event.id().as_ref()));
            // The print in the menu bar or notification area; the app keeps it, found again by its id. Tests start and
            // kill the app hundreds of times, and each kill leaves a dead icon in the notification area: they go
            // without one unless they ask for it.
            let has_tray = (!test_mode || std::env::var("MOBIUS_TEST_TRAY").is_ok_and(|v| v == "1")) && tray::create(&handle).is_some();
            // Started when the person signed in, Mobius waits in the tray; without a tray it opens as usual.
            let hidden = (test_mode && std::env::var("MOBIUS_HIDE_WINDOW").is_ok_and(|v| v == "1")) || (has_tray && autostart::started_hidden());
            // The window holds the interface as one web view that fills it, and the browser's pages as more views above it.
            // Tests need one known size; a person gets a window that fits the screen they have and opens in the middle of it.
            let (width, height) = if test_mode {
                (1440.0, 900.0)
            } else {
                app.primary_monitor().ok().flatten().map_or((1440.0, 900.0), |monitor| {
                    let size = monitor.size().to_logical::<f64>(monitor.scale_factor());
                    ((size.width * 0.9).min(1440.0), (size.height * 0.85).min(900.0))
                })
            };
            // Where the window was last put, its size, and whether it was maximised; tests always get the known size.
            let window_file = data_dir.join("window.json");
            let keep_window = !test_mode || std::env::var("MOBIUS_KEEP_WINDOW").is_ok_and(|v| v == "1");
            let kept = if keep_window { kept_place(app.handle(), &window_file, (720.0, 480.0)) } else { None };
            let maximised = keep_window && mobius_store::file::read_json(&window_file).is_some_and(|v| v["maximized"] == true);
            let (width, height) = kept.map_or((width, height), |(_, _, w, h)| (w, h));
            let mut builder = WindowBuilder::new(app, "main").title("Mobius").inner_size(width, height).min_inner_size(720.0, 480.0).visible(!hidden);
            // The interface's title row is the window's title bar: no system one on Windows and Linux (the edges still
            // resize, and Windows keeps its shadow); on macOS the traffic lights sit in the row.
            #[cfg(target_os = "macos")]
            {
                builder = builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
            }
            #[cfg(not(target_os = "macos"))]
            {
                builder = builder.decorations(false).shadow(true);
            }
            builder = match kept {
                Some((x, y, _, _)) => builder.position(x, y),
                None => builder.center(),
            };
            let window = builder.build()?;
            if maximised {
                let _ = window.maximize();
            }
            #[cfg(target_os = "linux")]
            let _ = WEB_DATA.set(data_dir.join("webview"));
            // Chromium draws the window and the Browser's pages.
            #[cfg(windows)]
            let (web, interface) = {
                let Some(web) = chromium(&window, &data_dir) else {
                    let _ = window.hide();
                    chromium_start::say_it_failed(&handle, &data_dir);
                    return Ok(());
                };
                let web: Arc<dyn engine::PageEngine> = web;
                let Some(interface) = surface::Surface::chromium(&window, &system_script, dark_theme(&bridge.theme())) else {
                    // Managed, so that what did start of it is shut down as Mobius ends.
                    app.manage(Engines(web));
                    let _ = window.hide();
                    chromium_start::say_it_failed(&handle, &data_dir);
                    return Ok(());
                };
                (web, interface)
            };
            #[cfg(not(windows))]
            let (web, interface) = {
                let web: Arc<dyn engine::PageEngine> = web_view_engine::WebViewEngine::new(window.clone());
                let size = window.inner_size()?.to_logical::<f64>(window.scale_factor()?);
                // Files dragged in from outside go to the page itself.
                let interface_view = WebviewBuilder::new("main", WebviewUrl::default()).initialization_script(&system_script).disable_drag_drop_handler();
                #[cfg(target_os = "linux")]
                let interface_view = match web_data() { Some(dir) => interface_view.data_directory(dir), None => interface_view };
                let interface = window.add_child(interface_view, LogicalPosition::new(0.0, 0.0), size)?;
                #[cfg(target_os = "linux")]
                linux_views::place(&interface, 0.0, 0.0, size.width, size.height);
                (web, surface::Surface::WebView(interface))
            };
            bridge.set_engine(web.name());
            let engine_slot: Arc<OnceLock<Arc<dyn engine::PageEngine>>> = Arc::new(OnceLock::new());
            let _ = engine_slot.set(web.clone());
            app.manage(Engines(web.clone()));
            let visits = bridge.clone();
            // The open tabs are kept as they change, so the next start opens them again. Tests start from a known tab.
            let tabs_file = data_dir.join("tabs.json");
            let restore_tabs = !test_mode || std::env::var("MOBIUS_RESTORE_TABS").is_ok_and(|v| v == "1");
            let notify = keep_tabs(emit_for(&handle), restore_tabs.then(|| tabs_file.clone()));
            let browser = Arc::new(Browser::new(web.clone() as Arc<dyn mobius_browser::engine::Engine>, notify, Box::new(move |url, title| visits.record_visit(url, title))));
            web.attach(&browser);
            web.attach_downloads(&bridge);
            let downloads_dir = std::env::var("MOBIUS_DOWNLOADS_DIR").ok().filter(|_| test_mode).map(PathBuf::from).or_else(|| app.path().download_dir().ok());
            if let Some(dir) = downloads_dir {
                bridge.set_downloads_dir(dir);
            }
            bridge.attach(browser.clone(), Arc::new(SystemDialogs { keep_hidden: hidden, engine: engine_slot, handle: handle.clone(), window: window.clone() }));
            // Tests start on empty data: the runner's own Desktop, Documents and Downloads are left out.
            if !test_mode {
                bridge.seed_places();
            }
            // The first tab: an address given for tests, or a blank page.
            let start = std::env::var("MOBIUS_START_URL").ok().filter(|_| test_mode);
            let reopened = if restore_tabs && start.is_none() {
                mobius_store::file::read_json(&tabs_file).map_or(0, |kept| mobius_browser::session::restore(&browser, &kept, &|url| bridge.page_now(url)))
            } else {
                0
            };
            if reopened == 0 {
                browser.open_url(start.as_deref());
            }
            rest_tabs(&browser, &bridge, std::env::var("MOBIUS_REST_TABS_MS").ok().filter(|_| test_mode).and_then(|v| v.parse().ok()).map(std::time::Duration::from_millis));
            // The interface follows the window's size.
            let (resized, resize_window) = (interface.clone(), window.clone());
            let focus_bridge = bridge.clone();
            let mini_handle = handle.clone();
            tell_window_state(&window);
            let (page, shown) = (interface.clone(), window.clone());
            front::watch(&window, move |front| {
                if front {
                    page.window_in_front(&shown);
                    focus_bridge.window_activated(std::time::Duration::from_secs(120));
                }
            });
            let tray_bridge = bridge.clone();
            window.on_window_event(move |event| {
                // Closing the window hides it: Mobius keeps running in the tray, so the launcher's shortcut works from
                // anywhere and finished work can say so. Quit Mobius in the tray (or the app menu) ends it.
                if has_tray && let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = resize_window.hide();
                    return;
                }
                // Little Mobius belongs to the main window: it goes when the main window does.
                if let WindowEvent::Destroyed = event && let Some(mini) = mini_handle.get_window(MINI) {
                    let _ = mini.close();
                }
                // And so are work windows.
                if let WindowEvent::Destroyed = event {
                    for (label, work) in mini_handle.windows() {
                        if work_window::is_work(&label) {
                            let _ = work.destroy();
                        }
                    }
                }
                // So is the launcher's window, which is only ever hidden: Mobius must not keep running behind it.
                if let WindowEvent::Destroyed = event && let Some(launcher) = mini_handle.get_window(launcher::LABEL) {
                    let _ = launcher.close();
                }
                // And Recorder's bar, with its listening to the mouse.
                if let WindowEvent::Destroyed = event {
                    recorder::over(&mini_handle);
                }
                // And the Live bar's window.
                if let WindowEvent::Destroyed = event && let Some(bar) = mini_handle.get_window(live_float::LABEL) {
                    let _ = bar.close();
                }
                // Minimise to the tray, if chosen: a minimised window leaves the taskbar, and the tray brings it back.
                if has_tray
                    && let WindowEvent::Resized(_) = event
                    && resize_window.is_minimized().unwrap_or(false)
                    && tray_bridge.call("preferences", "get", &[]).ok().is_some_and(|p| p["minimizeToTray"].as_bool() == Some(true))
                {
                    let _ = resize_window.hide();
                    return;
                }
                // The window's place is kept as it moves and resizes; while maximised only that is noted, so the size
                // it goes back to is the one it had.
                if keep_window && matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) {
                    keep_window_place(&resize_window, &window_file);
                }
                if let WindowEvent::Moved(_) = event {
                    resized.moved();
                }
                if let WindowEvent::Resized(_) = event && let (Ok(scale), Ok(size)) = (resize_window.scale_factor(), resize_window.inner_size()) {
                    let size = size.to_logical::<f64>(scale);
                    resized.fit(size);
                }
            });
            // Zoom of the interface is applied to it, and page areas are placed in the same units.
            let zoom_bridge = bridge.clone();
            let zoom_web = web.clone();
            let zoomed = interface.clone();
            handle.listen("mobius:appearance-changed", move |_| {
                let zoom = zoom_bridge.zoom();
                zoom_web.set_zoom(zoom);
                zoomed.zoom(zoom);
            });
            // The window follows the theme chosen in settings (or the system's when none is chosen).
            let theme_bridge = bridge.clone();
            let theme_window = window.clone();
            let themed = interface.clone();
            let apply_theme = move || {
                let dark = dark_theme(&theme_bridge.theme());
                let _ = theme_window.set_theme(dark.map(|dark| if dark { tauri::Theme::Dark } else { tauri::Theme::Light }));
                themed.theme(dark);
            };
            apply_theme();
            let on_theme = apply_theme.clone();
            handle.listen("mobius:appearance-changed", move |_| on_theme());
            if test_mode {
                let probe_window = window.clone();
                let probe_pages = web.clone();
                bridge.set_probe(Arc::new(move |name, arg| match name {
                    "runInPage" => match probe_pages.run_in_page(arg["tab"].as_str().unwrap_or_default(), arg["code"].as_str().unwrap_or_default()) {
                        Ok(value) => serde_json::json!({ "value": value }),
                        Err(error) => serde_json::json!({ "error": error }),
                    },
                    "pageInput" => match probe_pages.page_input(arg["tab"].as_str().unwrap_or_default(), arg["method"].as_str().unwrap_or_default(), arg["params"].clone()) {
                        Ok(value) => serde_json::json!({ "value": value }),
                        Err(error) => serde_json::json!({ "error": error }),
                    },
                    "linkBench" => probe_pages.link_bench(arg["tab"].as_str().unwrap_or_default(), arg["rounds"].as_u64().map_or(20, |n| usize::try_from(n.min(200)).unwrap_or(20))),
                    "clipboard" => serde_json::json!(arboard::Clipboard::new().and_then(|mut c| c.get_text()).unwrap_or_default()),
                    "theme" => serde_json::json!(probe_window.theme().map(|t| if t == tauri::Theme::Dark { "dark" } else { "light" }).unwrap_or("light")),
                    // The launcher from anywhere, as its key opens it over another program.
                    "launcher" => {
                        launcher::toggle(probe_window.app_handle());
                        serde_json::Value::Null
                    }
                    // What happens to its window once it has gone unused for a while.
                    "launcherUnused" => {
                        launcher::unload(probe_window.app_handle());
                        serde_json::Value::Null
                    }
                    // Mobius's windows by name: which are on the screen, and which is in front.
                    "windows" => probe_window.app_handle().windows().iter().map(|(label, w)| (label.clone(), serde_json::json!({ "visible": w.is_visible().unwrap_or(false), "front": front::is(w) }))).collect::<serde_json::Map<_, _>>().into(),
                    // Where the main window is on the screen, in pixels, as Windows says it.
                    "windowAt" => probe_window.inner_position().map_or(serde_json::Value::Null, |p| serde_json::json!({ "x": p.x, "y": p.y })),
                    "moveWindow" => {
                        let at = |k: &str| arg[k].as_i64().and_then(|n| i32::try_from(n).ok()).unwrap_or(0);
                        let _ = probe_window.set_position(tauri::PhysicalPosition::new(at("x"), at("y")));
                        serde_json::Value::Null
                    }
                    "setSize" => {
                        let (w, h) = (arg["width"].as_f64().unwrap_or(1000.0), arg["height"].as_f64().unwrap_or(700.0));
                        let _ = probe_window.set_size(LogicalSize::new(w, h));
                        serde_json::Value::Null
                    }
                    _ => serde_json::Value::Null,
                }));
            }
            let zoom = bridge.zoom();
            web.set_zoom(zoom);
            interface.zoom(zoom);
            Ok(())
        })
        .build(tauri::generate_context!());
    match app {
        Ok(app) => app.run(|handle, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                if let Some(engines) = handle.try_state::<Engines>() {
                    let shut_down = end_anyway(handle, QUIT_WITHIN);
                    engines.0.shutdown();
                    drop(shut_down);
                }
                finish(handle);
            }
        }),
        Err(error) => eprintln!("the Mobius shell could not start: {error}"),
    }
}

/// How long the page engine may take to shut down before Mobius ends without it.
const QUIT_WITHIN: std::time::Duration = std::time::Duration::from_secs(10);

/// The last things Mobius does, once, whichever thread gets here first; another waits until they are done.
fn finish(handle: &tauri::AppHandle) {
    static LAST: std::sync::Once = std::sync::Once::new();
    LAST.call_once(|| {
        let Some(shell) = handle.try_state::<Shell>() else { return };
        // A downloaded update is installed as Mobius quits, if the person chose that.
        if let Some(updates) = handle.try_state::<updater::Updates>() {
            let auto = shell.bridge.call("preferences", "get", &[]).ok().and_then(|p| p["autoUpdate"].as_bool()).unwrap_or(true);
            updates.install_on_quit(auto);
        }
        shell.bridge.stop_core();
    });
}

/// Quitting always ends: if the page engine has not shut down `within` this long, the last things are done without it
/// and the process ends. Left running unseen, it would hold the person's files and stop an update. Dropping what this
/// returns says the engine is down, and the time no longer counts.
fn end_anyway(handle: &tauri::AppHandle, within: std::time::Duration) -> std::sync::mpsc::Sender<()> {
    let handle = handle.clone();
    let (shut_down, wait) = std::sync::mpsc::channel::<()>();
    std::thread::spawn(move || {
        if wait.recv_timeout(within) != Err(std::sync::mpsc::RecvTimeoutError::Timeout) {
            return;
        }
        eprintln!("mobius: the page engine did not shut down in {} s; ending without it", within.as_secs());
        finish(&handle);
        end_now();
    });
    shut_down
}

/// Ends the process without running the libraries' own clean-up, which could wait for the engine that is stuck.
fn end_now() -> ! {
    #[cfg(windows)]
    {
        use windows::Win32::System::Threading::{GetCurrentProcess, TerminateProcess};
        // SAFETY: ends this process; nothing runs after it.
        unsafe {
            let _ = TerminateProcess(GetCurrentProcess(), 0);
        }
    }
    std::process::exit(0)
}

/// Transparency effects are off in Windows (or MOBIUS_REDUCE_TRANSPARENCY=1 says so, for tests).
fn transparency_off() -> bool {
    if std::env::var("MOBIUS_REDUCE_TRANSPARENCY").is_ok_and(|v| v == "1") {
        return true;
    }
    #[cfg(windows)]
    {
        use windows::Win32::System::Registry::{HKEY_CURRENT_USER, RRF_RT_REG_DWORD, RegGetValueW};
        use windows::core::w;
        let mut value: u32 = 1;
        let mut size = u32::try_from(std::mem::size_of::<u32>()).unwrap_or(4);
        // SAFETY: value and size point at a u32 and its size, as RRF_RT_REG_DWORD asks.
        let read = unsafe { RegGetValueW(HKEY_CURRENT_USER, w!("Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"), w!("EnableTransparency"), RRF_RT_REG_DWORD, None, Some(std::ptr::from_mut(&mut value).cast()), Some(&mut size)) };
        read.is_ok() && value == 0
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// The programs holding any of these files open, as "name (pid)", from Windows' Restart Manager: what a refused delete
/// in the workspace reports (see mobius_workspace::notes::FILE_HOLDERS). Declared here rather than through the windows
/// crate, whose Restart Manager feature makes rustc overflow its stack on the crates that depend on it.
#[cfg(windows)]
fn file_holders(files: &[std::path::PathBuf]) -> Vec<String> {
    use std::os::windows::ffi::OsStrExt;
    #[repr(C)]
    #[derive(Clone, Copy)]
    struct UniqueProcess { pid: u32, start_low: u32, start_high: u32 }
    #[repr(C)]
    #[derive(Clone, Copy)]
    struct ProcessInfo { process: UniqueProcess, app_name: [u16; 256], service: [u16; 64], app_type: i32, status: u32, session: u32, restartable: i32 }
    #[link(name = "rstrtmgr")]
    unsafe extern "system" {
        fn RmStartSession(session: *mut u32, flags: u32, key: *mut u16) -> u32;
        fn RmRegisterResources(session: u32, nfiles: u32, files: *const *const u16, napps: u32, apps: *const UniqueProcess, nservices: u32, services: *const *const u16) -> u32;
        fn RmGetList(session: u32, needed: *mut u32, count: *mut u32, list: *mut ProcessInfo, reasons: *mut u32) -> u32;
        fn RmEndSession(session: u32) -> u32;
    }
    if files.is_empty() {
        return Vec::new();
    }
    let mut session = 0u32;
    let mut key = [0u16; 33];
    // SAFETY: the key buffer is CCH_RM_SESSION_KEY + 1 wide characters, as Restart Manager asks; the session is ended below.
    if unsafe { RmStartSession(&mut session, 0, key.as_mut_ptr()) } != 0 {
        return Vec::new();
    }
    let wide: Vec<Vec<u16>> = files.iter().map(|p| p.as_os_str().encode_wide().chain([0]).collect()).collect();
    let names: Vec<*const u16> = wide.iter().map(|w| w.as_ptr()).collect();
    let mut out = Vec::new();
    // SAFETY: the names point into `wide`, alive for these calls; the list is read only up to the count returned.
    unsafe {
        if RmRegisterResources(session, u32::try_from(names.len()).unwrap_or(0), names.as_ptr(), 0, std::ptr::null(), 0, std::ptr::null()) == 0 {
            let (mut needed, mut count, mut reasons) = (0u32, 0u32, 0u32);
            let _ = RmGetList(session, &mut needed, &mut count, std::ptr::null_mut(), &mut reasons);
            if needed > 0 {
                let blank = ProcessInfo { process: UniqueProcess { pid: 0, start_low: 0, start_high: 0 }, app_name: [0; 256], service: [0; 64], app_type: 0, status: 0, session: 0, restartable: 0 };
                let mut list = vec![blank; needed as usize];
                count = needed;
                if RmGetList(session, &mut needed, &mut count, list.as_mut_ptr(), &mut reasons) == 0 {
                    for p in list.iter().take(count as usize) {
                        let end = p.app_name.iter().position(|c| *c == 0).unwrap_or(p.app_name.len());
                        out.push(format!("{} ({})", String::from_utf16_lossy(&p.app_name[..end]), p.process.pid));
                    }
                }
            }
        }
        let _ = RmEndSession(session);
    }
    out
}

#[cfg(all(test, windows))]
mod holder_tests {
    #[test]
    fn a_file_held_open_is_said_to_be_held_by_the_program_holding_it() {
        let dir = std::env::temp_dir().join(format!("mobius-holders-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("cell.png");
        std::fs::write(&file, b"png").unwrap();
        let held = std::fs::File::open(&file).unwrap();
        let names = super::file_holders(std::slice::from_ref(&file));
        assert!(names.iter().any(|n| n.contains(&format!("({})", std::process::id()))), "{names:?}");
        drop(held);
        let _ = std::fs::remove_dir_all(&dir);
    }
}

/// What CEF's bootstrap program (installed as mobius-shell.exe) calls once it has loaded this library: the sandbox it
/// made comes in, and Mobius starts as the plain program would, with its pages in that sandbox. The other arguments
/// (the instance, command line and show state) are the ones Windows gave the bootstrap; Mobius reads its own.
#[cfg(windows)]
#[allow(non_snake_case)]
#[unsafe(no_mangle)]
pub extern "system" fn RunWinMain(_instance: *mut std::ffi::c_void, _command_line: *mut u16, _show: i32, sandbox_info: *mut std::ffi::c_void, _version: *mut std::ffi::c_void) -> i32 {
    cef_engine::set_sandbox_info(sandbox_info.cast());
    run();
    0
}

/// The most view state kept: the web view's own storage holds about 5 MB.
const UI_STATE_MAX: usize = 6 * 1024 * 1024;

/// `uiState.save` writes the interface's view state (string keys to string values) to the profile's data folder, whole
/// or not at all; `uiState.load` reads it back, or null when there is none.
fn ui_state(method: &str, args: &[Value], file: &std::path::Path) -> Result<Value, Value> {
    let invalid = |message: &str| serde_json::json!({ "kind": "invalid", "message": message });
    match method {
        "save" => {
            let state = args.first().and_then(Value::as_object).ok_or_else(|| invalid("Not view state."))?;
            if state.values().any(|v| !v.is_string()) {
                return Err(invalid("View state is text only."));
            }
            let text = serde_json::to_string(state).map_err(|e| invalid(&e.to_string()))?;
            if text.len() > UI_STATE_MAX {
                return Err(invalid("Too much view state to keep."));
            }
            let part = file.with_extension("json.part");
            std::fs::write(&part, text).and_then(|()| std::fs::rename(&part, file)).map_err(|e| invalid(&format!("The view state could not be saved: {e}")))?;
            Ok(Value::Null)
        }
        "load" => Ok(std::fs::read_to_string(file)
            .ok()
            .and_then(|text| serde_json::from_str::<Value>(&text).ok())
            .filter(Value::is_object)
            .unwrap_or(Value::Null)),
        _ => Err(serde_json::json!({ "kind": "not_available", "message": "Not a view state call." })),
    }
}

#[cfg(test)]
mod ui_state_tests {
    use super::ui_state;
    use serde_json::json;

    #[test]
    fn view_state_saves_whole_and_comes_back() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("ui-state.json");
        assert_eq!(ui_state("load", &[], &file).unwrap(), serde_json::Value::Null);
        ui_state("save", &[json!({ "mobius.tabs": "[1,2]", "mobius.space": "a" })], &file).unwrap();
        assert_eq!(ui_state("load", &[], &file).unwrap()["mobius.tabs"], "[1,2]");
        assert!(ui_state("save", &[json!({ "mobius.n": 3 })], &file).is_err());
        assert!(ui_state("save", &[json!("text")], &file).is_err());
        // A refused save leaves the last good one.
        assert_eq!(ui_state("load", &[], &file).unwrap()["mobius.space"], "a");
    }
}
