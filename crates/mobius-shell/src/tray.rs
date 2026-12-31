//! Mobius in the menu bar (macOS) or the notification area (Windows, Linux): the print shows what the agent is doing,
//! even with the window hidden, and its menu opens Mobius, asks it something, or goes straight to a conversation.
//!
//! The interface says what to show (`tray.set`); this only draws it and answers the menu.

use serde_json::{Value, json};
use muda::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tray_icon::{Icon, TrayIcon, TrayIconBuilder};

use crate::native::App;

thread_local! {
    /// The print, on the main thread, which alone may touch it. None where there is nowhere to put it.
    static PRINT: std::cell::RefCell<Option<TrayIcon>> = const { std::cell::RefCell::new(None) };
}
static THERE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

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

/// Before the interface has said anything.
const NOTHING: Shown = Shown { state: State::Idle, tooltip: String::new(), items: Vec::new(), live: false };

impl Shown {
    fn tooltip(&self) -> &str {
        if self.tooltip.is_empty() { "Mobius" } else { &self.tooltip }
    }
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

fn icon(state: State) -> Option<Icon> {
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
    let print = crate::icon::Picture::png(bytes)?;
    Icon::from_rgba(print.rgba, print.width, print.height).ok()
}

fn menu(app: &App, shown: &Shown) -> Menu {
    let menu = Menu::new();
    let add = |item: &dyn IsMenuItem| {
        if let Err(error) = menu.append(item) {
            eprintln!("[tray] an item is missing from the menu: {error}");
        }
    };
    let item = |id: &str, label: &str| add(&MenuItem::with_id(id, plain(label), true, None));
    item("open", "Open Mobius");
    item("ask", "Ask Mobius…");
    // Mobius Live from the tray: on or off without bringing Mobius forward, and its card over the program you are in.
    add(&CheckMenuItem::with_id("live", "Mobius Live", true, shown.live, None));
    if shown.live {
        item("live-card", "Show Mobius Live");
    }
    if !shown.items.is_empty() {
        add(&PredefinedMenuItem::separator());
        if shown.items.iter().any(|i| i.status == "Working") {
            item("stop-all", "Stop all");
        }
        for one in &shown.items {
            let label = if one.status.is_empty() { one.title.clone() } else { format!("{} · {}", one.title, one.status) };
            item(&format!("c:{}", one.id), &label);
        }
    }
    add(&PredefinedMenuItem::separator());
    if app.kept::<crate::updater::Updates>().is_some_and(|u| u.is_ready()) {
        item("update", "Restart to Update");
    }
    if crate::autostart::AVAILABLE {
        add(&CheckMenuItem::with_id("autostart", "Start with Windows", true, crate::autostart::enabled(), None));
    }
    item("quit", "Quit Mobius");
    menu
}

/// A title as it reads: in a menu a single `&` would underline the letter after it and vanish.
fn plain(title: &str) -> String {
    title.replace('&', "&&")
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
pub fn quit(app: &App) {
    use std::sync::atomic::Ordering;
    if QUITTING.swap(true, Ordering::SeqCst) {
        return;
    }
    if app.window("main").is_none() || app.emit("mobius:quitting", ()).is_err() {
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
pub fn ask_to_quit(app: &App) {
    let working = app.kept::<crate::Shell>().map_or(0, |shell| working(shell.tray.lock().unwrap_or_else(std::sync::PoisonError::into_inner).as_ref()));
    let now = std::time::Instant::now();
    let mut asked = ASKED_AT.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if !should_ask(working, *asked, now) || app.window("main").is_none() {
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

pub fn show_main(app: &App) {
    if let Some(main) = app.window("main") {
        main.bring_forward();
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

/// Puts the print in the menu bar or notification area, on the main thread. False when this computer has nowhere to put
/// it.
pub fn create(app: &App) -> bool {
    if !can_show() {
        eprintln!("[tray] no AppIndicator library: Mobius runs without a tray icon");
        return false;
    }
    let shown = NOTHING;
    let mut print = TrayIconBuilder::new().with_id("mobius").with_tooltip(shown.tooltip()).with_menu(Box::new(menu(app, &shown))).with_menu_on_left_click(cfg!(target_os = "macos"));
    if let Some(icon) = icon(State::Idle) {
        // macOS paints it to suit the menu bar.
        #[cfg(target_os = "macos")]
        let with_icon = print.with_icon_templated(icon);
        #[cfg(not(target_os = "macos"))]
        let with_icon = print.with_icon(icon);
        print = with_icon;
    }
    match print.build() {
        Ok(print) => {
            PRINT.with(|p| *p.borrow_mut() = Some(print));
            THERE.store(true, std::sync::atomic::Ordering::SeqCst);
            true
        }
        Err(error) => {
            eprintln!("[tray] could not be shown: {error}");
            false
        }
    }
}

/// Takes the print away, on the main thread: Mobius ends. Windows would leave it there until the pointer passes over it.
pub fn over() {
    drop(PRINT.with(|p| p.borrow_mut().take()));
}

/// Someone chose an item of the print's menu.
pub fn chosen(app: &App, id: &str) {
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
            // The system ticks it by itself; whether Live is on is the interface's to say, and it may refuse.
            refresh(app);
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
            if let Some(updates) = app.kept::<crate::updater::Updates>() {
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
}

/// Build the menu again from what it shows now, for a change the interface did not ask for (Start with Windows
/// ticked, an update downloaded).
pub fn refresh(app: &App) {
    let Some(shell) = app.kept::<crate::Shell>() else { return };
    let shown = shell.tray.lock().unwrap_or_else(std::sync::PoisonError::into_inner).clone().unwrap_or(NOTHING);
    let to = app.clone();
    let _ = app.run_on_main_thread(move || {
        PRINT.with(|p| {
            if let Some(print) = &*p.borrow() {
                print.set_menu(Some(Box::new(menu(&to, &shown))));
            }
        });
    });
}

/// Show what the interface asked for. Unchanged parts are left alone, so the menu does not flicker.
pub fn set(app: &App, before: &mut Option<Shown>, args: &[Value]) -> Result<Value, Value> {
    let Some(shown) = args.first().and_then(parse) else {
        return Err(json!({ "kind": "invalid", "message": "That is not something the tray can show." }));
    };
    let old = before.clone();
    let (to, now) = (app.clone(), shown.clone());
    if !THERE.load(std::sync::atomic::Ordering::SeqCst) {
        return Ok(json!({ "shown": false }));
    }
    // Not waited for: who asks holds what the tray shows, which the main thread may be about to read.
    let _ = app.run_on_main_thread(move || {
        PRINT.with(|p| {
            let print = p.borrow();
            let Some(print) = &*print else { return };
            let old = old.as_ref();
            if old.map(|o| o.state) != Some(now.state) {
                #[cfg(target_os = "macos")]
                let _ = print.set_icon_templated(icon(now.state));
                #[cfg(not(target_os = "macos"))]
                let _ = print.set_icon(icon(now.state));
            }
            if old.map(|o| &o.tooltip) != Some(&now.tooltip) {
                let _ = print.set_tooltip(Some(now.tooltip()));
            }
            if old.map(|o| (&o.items, o.live)) != Some((&now.items, now.live)) {
                print.set_menu(Some(Box::new(menu(&to, &now))));
            }
        });
    });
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
