//! Mobius in the menu bar (macOS) or the notification area (Windows, Linux): the print shows what the agent is doing,
//! even with the window hidden, and its menu opens Mobius, asks it something, or goes straight to a conversation.
//!
//! The interface says what to show (`tray.set`); this only draws it and answers the menu.

use serde_json::{Value, json};
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Runtime};

const ID: &str = "mobius";
const MAX_ITEMS: usize = 8;
const MAX_TITLE: usize = 80;
const MAX_TOOLTIP: usize = 120;

/// What the print says: nothing going on, working, waiting for you, or finished while you were away.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum State {
    Idle,
    Working,
    Needs,
    Done,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Item {
    pub id: String,
    pub title: String,
    pub status: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Shown {
    pub state: State,
    pub tooltip: String,
    pub items: Vec<Item>,
    /// Mobius Live is on: the menu can end it or show its card.
    pub live: bool,
}

fn short(text: &str, max: usize) -> String {
    let text = text.trim();
    if text.chars().count() <= max { text.to_owned() } else { format!("{}…", text.chars().take(max - 1).collect::<String>()) }
}

/// What the interface asked to show, checked. Titles and the tooltip are shortened, not refused.
pub fn parse(v: &Value) -> Option<Shown> {
    let state = match v.get("state")?.as_str()? {
        "idle" => State::Idle,
        "working" => State::Working,
        "needs" => State::Needs,
        "done" => State::Done,
        _ => return None,
    };
    let tooltip = short(v.get("tooltip").and_then(Value::as_str).unwrap_or("Mobius"), MAX_TOOLTIP);
    let items = match v.get("items") {
        None | Some(Value::Null) => Vec::new(),
        Some(Value::Array(list)) => list
            .iter()
            .take(MAX_ITEMS)
            .map(|i| {
                let id = i.get("id")?.as_str().filter(|id| !id.is_empty() && id.len() <= 128 && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_:.".contains(c)))?;
                Some(Item { id: id.to_owned(), title: short(i.get("title")?.as_str()?, MAX_TITLE), status: short(i.get("status").and_then(Value::as_str).unwrap_or(""), 24) })
            })
            .collect::<Option<Vec<_>>>()?,
        Some(_) => return None,
    };
    let live = v.get("live").and_then(Value::as_bool).unwrap_or(false);
    Some(Shown { state, tooltip, items, live })
}

fn icon(state: State) -> Option<Image<'static>> {
    let bytes: &'static [u8] = if cfg!(target_os = "macos") {
        match state {
            State::Idle => include_bytes!("../icons/tray/mac-idle.png"),
            _ => include_bytes!("../icons/tray/mac-busy.png"),
        }
    } else {
        match state {
            State::Idle => include_bytes!("../icons/tray/idle.png"),
            State::Working => include_bytes!("../icons/tray/working.png"),
            State::Needs => include_bytes!("../icons/tray/needs.png"),
            State::Done => include_bytes!("../icons/tray/done.png"),
        }
    };
    Image::from_bytes(bytes).ok()
}

fn menu<R: Runtime>(app: &AppHandle<R>, shown: &Shown) -> tauri::Result<Menu<R>> {
    let menu = Menu::new(app)?;
    menu.append(&MenuItem::with_id(app, "open", "Open Mobius", true, None::<&str>)?)?;
    menu.append(&MenuItem::with_id(app, "ask", "Ask Mobius…", true, None::<&str>)?)?;
    // Mobius Live from the tray: on or off without bringing Mobius forward, and its card over the program you are in.
    menu.append(&CheckMenuItem::with_id(app, "live", "Mobius Live", true, shown.live, None::<&str>)?)?;
    if shown.live {
        menu.append(&MenuItem::with_id(app, "live-card", "Show Mobius Live", true, None::<&str>)?)?;
    }
    if !shown.items.is_empty() {
        menu.append(&PredefinedMenuItem::separator(app)?)?;
        if shown.items.iter().any(|i| i.status == "Working") {
            menu.append(&MenuItem::with_id(app, "stop-all", "Stop All", true, None::<&str>)?)?;
        }
        for item in &shown.items {
            let label = if item.status.is_empty() { item.title.clone() } else { format!("{} — {}", item.title, item.status) };
            menu.append(&MenuItem::with_id(app, format!("c:{}", item.id), label, true, None::<&str>)?)?;
        }
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    if app.try_state::<crate::updater::Updates>().is_some_and(|u| u.is_ready()) {
        menu.append(&MenuItem::with_id(app, "update", "Restart to Update", true, None::<&str>)?)?;
    }
    if crate::autostart::AVAILABLE {
        menu.append(&CheckMenuItem::with_id(app, "autostart", "Start with Windows", true, crate::autostart::enabled(), None::<&str>)?)?;
    }
    menu.append(&MenuItem::with_id(app, "quit", "Quit Mobius", true, None::<&str>)?)?;
    Ok(menu)
}

/// What the installer passes to ask a running Mobius to quit as the tray's Quit does (drafts saved, the core stopped),
/// before it replaces Mobius's files. Started with it while no Mobius runs, Mobius starts nothing and leaves.
pub const QUIT_ARG: &str = "--quit";

/// Whether these arguments (the program's own first) ask Mobius to quit.
pub fn asks_to_quit<S: AsRef<str>>(args: &[S]) -> bool {
    args.iter().skip(1).any(|a| a.as_ref() == QUIT_ARG)
}

/// How long quitting waits for the windows to save what is still being typed before it quits anyway.
pub const QUIT_WAIT: std::time::Duration = std::time::Duration::from_secs(3);
static QUITTING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static SAVED_FOR_QUIT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Quits Mobius, as the tray's Quit and `--quit` (the installer) do: first the main window is told
/// (`mobius:quitting`) so it saves any edit still waiting to be written, and Mobius quits once it says it has
/// ([`saved_for_quit`]) or after [`QUIT_WAIT`], whichever comes first.
pub fn quit<R: Runtime>(app: &AppHandle<R>) {
    use std::sync::atomic::Ordering;
    if QUITTING.swap(true, Ordering::SeqCst) {
        return;
    }
    if app.get_window("main").is_none() || app.emit("mobius:quitting", ()).is_err() {
        app.exit(0);
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let started = std::time::Instant::now();
        while started.elapsed() < QUIT_WAIT && !SAVED_FOR_QUIT.load(Ordering::SeqCst) {
            std::thread::sleep(std::time::Duration::from_millis(25));
        }
        app.exit(0);
    });
}

/// When the tray's Quit last asked first; a second Quit soon after quits, so a window that cannot answer never keeps
/// Mobius running.
static ASKED_AT: std::sync::Mutex<Option<std::time::Instant>> = std::sync::Mutex::new(None);
/// How long a second Quit counts as "quit anyway".
const ASK_AGAIN_AFTER: std::time::Duration = std::time::Duration::from_secs(30);

/// Whether the tray shows a conversation that is still working: quitting would stop it.
pub fn working(shown: Option<&Shown>) -> usize {
    shown.map_or(0, |s| s.items.iter().filter(|i| i.status == "Working").count())
}

/// Whether Quit should ask first: something is working and Quit was not just asked about.
fn should_ask(working: usize, asked: Option<std::time::Instant>, now: std::time::Instant) -> bool {
    working > 0 && asked.is_none_or(|at| now.duration_since(at) >= ASK_AGAIN_AFTER)
}

/// The tray's Quit: while Mobius is working the window comes forward and asks (`mobius:quit-ask`), and its answer
/// quits through `tray.quit`. Otherwise, or on a second Quit, it quits as [`quit`] does.
pub fn ask_to_quit<R: Runtime>(app: &AppHandle<R>) {
    let working = app.try_state::<crate::Shell>().map_or(0, |shell| working(shell.tray.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref()));
    let now = std::time::Instant::now();
    let mut asked = ASKED_AT.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if !should_ask(working, *asked, now) || app.get_window("main").is_none() {
        drop(asked);
        quit(app);
        return;
    }
    *asked = Some(now);
    drop(asked);
    show_main(app);
    if app.emit_to("main", "mobius:quit-ask", json!(working)).is_err() {
        quit(app);
    }
}

/// The main window has saved everything for a quit.
pub fn saved_for_quit() {
    SAVED_FOR_QUIT.store(true, std::sync::atomic::Ordering::SeqCst);
}

pub fn show_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(main) = app.get_window("main") {
        let _ = main.unminimize();
        let _ = main.show();
        let _ = main.set_focus();
    }
}

/// On Linux the notification area needs the AppIndicator library, which is loaded when first used and panics if it
/// is missing: look for it first, and go without a tray when it is not there.
#[cfg(target_os = "linux")]
fn can_show() -> bool {
    ["libayatana-appindicator3.so.1", "libappindicator3.so.1", "libayatana-appindicator3.so", "libappindicator3.so"]
        .iter()
        .any(|name| unsafe { libloading::Library::new(name) }.is_ok())
}
#[cfg(not(target_os = "linux"))]
fn can_show() -> bool {
    true
}

/// Puts the print in the menu bar or notification area. None when this computer has nowhere to put it.
pub fn create<R: Runtime>(app: &AppHandle<R>) -> Option<TrayIcon<R>> {
    if !can_show() {
        eprintln!("[tray] no AppIndicator library: Mobius runs without a tray icon");
        return None;
    }
    let shown = Shown { state: State::Idle, tooltip: "Mobius".into(), items: Vec::new(), live: false };
    let built = TrayIconBuilder::with_id(ID)
        .icon(icon(State::Idle)?)
        .icon_as_template(cfg!(target_os = "macos"))
        .tooltip(&shown.tooltip)
        .menu(&menu(app, &shown).ok()?)
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            match id {
                "open" => show_main(app),
                "ask" => {
                    show_main(app);
                    let _ = app.emit_to("main", "mobius:shortcut", json!("quick-entry"));
                }
                "quit" => ask_to_quit(app),
                // As the talk-from-anywhere key does: Live starts or ends, and Mobius stays where it is.
                "live" => {
                    let _ = app.emit_to("main", "mobius:shortcut", json!("talk"));
                }
                // As its key from anywhere does: the card, ready to type in.
                "live-card" => {
                    let _ = app.emit_to("main", "mobius:shortcut", json!("live-card"));
                }
                "autostart" => {
                    if let Err(e) = crate::autostart::set(!crate::autostart::enabled()) {
                        eprintln!("[tray] {e}");
                    }
                    // The check mark shows what Windows now has, whatever the click did to it.
                    refresh(app);
                }
                "update" => {
                    if let Some(updates) = app.try_state::<crate::updater::Updates>() {
                        let answer = updates.install_and_restart(app);
                        eprintln!("[tray] update not installed: {answer}");
                        refresh(app);
                    }
                }
                "stop-all" => {
                    let _ = app.emit_to("main", "mobius:tray-stop-all", Value::Null);
                }
                _ => {
                    if let Some(conversation) = id.strip_prefix("c:") {
                        show_main(app);
                        let _ = app.emit_to("main", "mobius:tray-conversation", json!(conversation));
                    }
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            // Windows: a click on the print brings the window back; the menu is on the other button.
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        })
        .build(app);
    match built {
        Ok(tray) => Some(tray),
        Err(error) => {
            eprintln!("[tray] could not be shown: {error}");
            None
        }
    }
}

/// Build the menu again from what it shows now, for a change the interface did not ask for (Start with Windows
/// ticked, an update downloaded).
pub fn refresh<R: Runtime>(app: &AppHandle<R>) {
    if let (Some(tray), Some(shell)) = (app.tray_by_id(ID), app.try_state::<crate::Shell>()) {
        let now = shell.tray.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone();
        let shown = now.unwrap_or(Shown { state: State::Idle, tooltip: "Mobius".into(), items: Vec::new(), live: false });
        if let Ok(m) = menu(app, &shown) {
            let _ = tray.set_menu(Some(m));
        }
    }
}

/// Show what the interface asked for. Unchanged parts are left alone, so the menu does not flicker.
pub fn set<R: Runtime>(app: &AppHandle<R>, before: &mut Option<Shown>, args: &[Value]) -> Result<Value, Value> {
    let Some(shown) = args.first().and_then(parse) else {
        return Err(json!({ "kind": "invalid", "message": "That is not something the tray can show." }));
    };
    let Some(tray) = app.tray_by_id(ID) else { return Ok(json!({ "shown": false })) };
    let old = before.as_ref();
    if old.map(|o| o.state) != Some(shown.state) {
        let _ = tray.set_icon(icon(shown.state));
        let _ = tray.set_icon_as_template(cfg!(target_os = "macos"));
    }
    if old.map(|o| &o.tooltip) != Some(&shown.tooltip) {
        let _ = tray.set_tooltip(Some(&shown.tooltip));
    }
    if old.map(|o| &o.items) != Some(&shown.items)
        && let Ok(m) = menu(app, &shown)
    {
        let _ = tray.set_menu(Some(m));
    }
    *before = Some(shown);
    Ok(json!({ "shown": true }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_quit_argument_asks_to_quit() {
        assert!(asks_to_quit(&["mobius-shell.exe", "--quit"]));
        assert!(asks_to_quit(&["mobius-shell.exe", "--hidden", "--quit"]));
        assert!(!asks_to_quit(&["mobius-shell.exe"]));
        assert!(!asks_to_quit(&["mobius-shell.exe", "--hidden"]));
        // The program's own path is not an argument, whatever it is called.
        assert!(!asks_to_quit(&["--quit"]));
    }

    #[test]
    fn quit_asks_only_while_working_and_only_once() {
        let now = std::time::Instant::now();
        let busy = parse(&json!({ "state": "working", "items": [{ "id": "a", "title": "Trip", "status": "Working" }, { "id": "b", "title": "Mail", "status": "Needs you" }] })).unwrap();
        assert_eq!(working(Some(&busy)), 1);
        assert_eq!(working(None), 0);
        assert!(should_ask(1, None, now));
        assert!(!should_ask(0, None, now));
        // A second Quit soon after quits; one much later asks again.
        assert!(!should_ask(1, Some(now), now + std::time::Duration::from_secs(5)));
        assert!(should_ask(1, Some(now), now + ASK_AGAIN_AFTER));
    }

    #[test]
    fn what_the_tray_shows_is_checked_and_shortened() {
        let shown = parse(&json!({ "state": "needs", "tooltip": "Mobius needs you", "items": [{ "id": "c-1", "title": "Lisbon offsite", "status": "Needs you" }] })).unwrap();
        assert_eq!(shown.state, State::Needs);
        assert_eq!(shown.items, vec![Item { id: "c-1".into(), title: "Lisbon offsite".into(), status: "Needs you".into() }]);
        let long = parse(&json!({ "state": "idle", "items": [{ "id": "c", "title": "x".repeat(200) }] })).unwrap();
        assert_eq!(long.items[0].title.chars().count(), MAX_TITLE);
        assert_eq!(long.tooltip, "Mobius");
        assert!(!long.live, "Live is off unless said");
        assert!(parse(&json!({ "state": "idle", "live": true })).unwrap().live);
        let many = parse(&json!({ "state": "working", "items": (0..20).map(|i| json!({ "id": format!("c{i}"), "title": "t" })).collect::<Vec<_>>() })).unwrap();
        assert_eq!(many.items.len(), MAX_ITEMS);
        for bad in [json!({}), json!({ "state": "busy" }), json!({ "state": "idle", "items": "x" }), json!({ "state": "idle", "items": [{ "id": "../x", "title": "t" }] }), json!({ "state": "idle", "items": [{ "id": "c" }] })] {
            assert!(parse(&bad).is_none(), "{bad}");
        }
    }
}
