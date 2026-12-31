//! The program around Mobius's windows: the event loop, the windows by name, what the parts of the shell keep for each
//! other, and the events they send each other and the interface.
//!
//! `tao` gives the loop and the windows on every system; `wry` the system web view on macOS and Linux (`view.rs`), where
//! Windows has Chromium (`cef_engine`). Both are asked only on the main thread. An [`App`] and a [`Window`] can be used
//! from any thread: what they are asked goes to the main thread, at once when that is where the asking is done. A
//! question from another thread waits for the answer, so nothing the main thread waits for may ask one.
use std::any::{Any, TypeId};
use std::cell::RefCell;
use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::thread::ThreadId;

use serde::Serialize;
use tao::event::{Event, StartCause};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy, EventLoopWindowTarget};

#[cfg(target_os = "linux")]
mod edges;
#[cfg(target_os = "linux")]
mod room;
#[cfg(not(windows))]
mod view;
mod window;

pub use tao::dpi::{LogicalSize, PhysicalPosition, PhysicalSize};
pub use tao::window::Theme;
#[cfg(not(windows))]
pub use view::{PageHooks, View};
pub use window::{Monitor, Window, WindowBuilder, WindowEvent};

/// What the system knows Mobius by: its folder in the person's application data, its notices, its one running copy.
pub const IDENTIFIER: &str = "app.mobius.shell";
/// The version this program was built as (build.rs).
pub const VERSION: &str = env!("MOBIUS_VERSION");

/// Why something asked of a window could not be done.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    /// The window, or the whole program, is on its way out.
    Gone,
    /// The system would not, and said this.
    System(String),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Gone => f.write_str("the window is closed"),
            Error::System(why) => f.write_str(why),
        }
    }
}
impl std::error::Error for Error {}

pub type Result<T> = std::result::Result<T, Error>;

fn system(why: impl std::fmt::Display) -> Error {
    Error::System(why.to_string())
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

type Work = Box<dyn FnOnce(&Rc<Main>) + Send>;

/// Says on the loop that a message waits for the main thread in [`Inner::messages`]: one for each.
#[derive(Debug, Clone, Copy)]
struct Waits;

/// What reaches the main thread through its loop.
enum Message {
    Do(Work),
    /// Ask the window to close, as its close button does.
    Close(u32),
    /// Close it without asking.
    Destroy(u32),
    /// An item of the menu bar or the tray's menu was chosen.
    Chosen(String),
    /// The print in the tray was clicked.
    TrayClicked,
    Exit(i32),
}

/// What only the main thread may touch.
struct Main {
    #[cfg(not(windows))]
    app: App,
    target: EventLoopWindowTarget<Waits>,
    windows: RefCell<HashMap<u32, window::Kept>>,
    #[cfg(not(windows))]
    views: view::Views,
}

thread_local! {
    /// There on the main thread once the loop has begun.
    static MAIN: RefCell<Option<Rc<Main>>> = const { RefCell::new(None) };
}

fn main_here() -> Option<Rc<Main>> {
    // Not there either while the thread goes, when a window that is let go of may still say something.
    MAIN.try_with(|m| m.borrow().clone()).ok().flatten()
}

/// The payload is JSON, as text.
type Hear = Arc<dyn Fn(&str) + Send + Sync>;

struct Listener {
    event: String,
    /// The window it belongs to: it hears what is sent to that window or to all, and ends with it.
    window: Option<(u32, String)>,
    hear: Hear,
}

/// What waits for the main thread, until the loop has ended: from then on there is nobody to do it.
struct Waiting<T>(Mutex<Option<VecDeque<T>>>);

impl<T> Waiting<T> {
    fn new() -> Self {
        Waiting(Mutex::new(Some(VecDeque::new())))
    }
    fn put(&self, one: T) -> Result<()> {
        lock(&self.0).as_mut().map(|all| all.push_back(one)).ok_or(Error::Gone)
    }
    /// The one that has waited longest.
    fn next(&self) -> Option<T> {
        lock(&self.0).as_mut()?.pop_front()
    }
    /// Throws away what still waits and takes nothing more. Who asked and waits for the answer hears that there is none.
    fn end(&self) {
        let left = lock(&self.0).take();
        // Outside the lock: letting go of a question may say something in turn.
        drop(left);
    }
}

struct Inner {
    messages: Waiting<Message>,
    proxy: Mutex<EventLoopProxy<Waits>>,
    main_thread: ThreadId,
    windows: Mutex<HashMap<String, Window>>,
    #[cfg(not(windows))]
    views: Mutex<HashMap<String, View>>,
    next: AtomicU32,
    kept: Mutex<HashMap<TypeId, Arc<dyn Any + Send + Sync>>>,
    listeners: Mutex<Vec<Listener>>,
    chosen: OnceLock<fn(&App, &str)>,
    tray_clicked: OnceLock<fn(&App)>,
    again: AtomicBool,
}

/// The running Mobius.
#[derive(Clone)]
pub struct App(Arc<Inner>);

impl App {
    fn send(&self, message: Message) -> Result<()> {
        self.0.messages.put(message)?;
        lock(&self.0.proxy).send_event(Waits).map_err(|_| Error::Gone)
    }

    fn next(&self) -> u32 {
        self.0.next.fetch_add(1, Ordering::Relaxed)
    }

    /// Does `work` on the main thread and gives its answer.
    fn ask<R: Send + 'static>(&self, work: impl FnOnce(&Rc<Main>) -> R + Send + 'static) -> Result<R> {
        if std::thread::current().id() == self.0.main_thread {
            return main_here().map(|main| work(&main)).ok_or(Error::Gone);
        }
        let (send, answer) = std::sync::mpsc::channel();
        self.send(Message::Do(Box::new(move |main| {
            let _ = send.send(work(main));
        })))?;
        answer.recv().map_err(|_| Error::Gone)
    }

    /// Does `work` on the main thread: at once when this is it, else soon, without waiting.
    fn tell(&self, work: impl FnOnce(&Rc<Main>) + Send + 'static) -> Result<()> {
        if std::thread::current().id() == self.0.main_thread {
            return main_here().map(|main| work(&main)).ok_or(Error::Gone);
        }
        self.send(Message::Do(Box::new(work)))
    }

    pub fn run_on_main_thread(&self, work: impl FnOnce() + Send + 'static) -> Result<()> {
        self.tell(move |_| work())
    }

    /// As [`App::run_on_main_thread`], and waits for the answer.
    #[cfg(target_os = "macos")]
    pub fn answer_from_main_thread<R: Send + 'static>(&self, work: impl FnOnce() -> R + Send + 'static) -> Result<R> {
        self.ask(move |_| work())
    }

    /// Keeps the one `T` of this program, for [`App::kept`].
    pub fn keep<T: Any + Send + Sync>(&self, thing: T) {
        lock(&self.0.kept).insert(TypeId::of::<T>(), Arc::new(thing));
    }

    pub fn kept<T: Any + Send + Sync>(&self) -> Option<Arc<T>> {
        lock(&self.0.kept).get(&TypeId::of::<T>()).cloned()?.downcast().ok()
    }

    /// Tells everyone listening: every window's interface and the parts of the shell.
    pub fn emit(&self, event: &str, payload: impl Serialize) -> Result<()> {
        self.say(event, &payload, |_| true)
    }

    /// Tells one window's interface.
    pub fn emit_to(&self, label: &str, event: &str, payload: impl Serialize) -> Result<()> {
        self.say(event, &payload, |of| of.is_some_and(|(_, l)| l == label))
    }

    fn say(&self, event: &str, payload: &impl Serialize, to: impl Fn(Option<&(u32, String)>) -> bool) -> Result<()> {
        let payload = serde_json::to_string(payload).map_err(system)?;
        // Told outside the lock: hearing may listen, or say something in turn.
        let hear: Vec<Hear> = lock(&self.0.listeners).iter().filter(|l| l.event == event && to(l.window.as_ref())).map(|l| l.hear.clone()).collect();
        for hear in hear {
            hear(&payload);
        }
        Ok(())
    }

    /// `hear` is given what is said to all under `event`, on the thread that says it.
    pub fn listen(&self, event: &str, hear: impl Fn(&str) + Send + Sync + 'static) {
        lock(&self.0.listeners).push(Listener { event: event.to_owned(), window: None, hear: Arc::new(hear) });
    }

    pub fn window(&self, label: &str) -> Option<Window> {
        lock(&self.0.windows).get(label).cloned()
    }

    pub fn windows(&self) -> HashMap<String, Window> {
        lock(&self.0.windows).clone()
    }

    /// The system web view of this name, in one of the windows.
    #[cfg(not(windows))]
    pub fn view(&self, label: &str) -> Option<View> {
        lock(&self.0.views).get(label).cloned()
    }

    pub fn screens(&self) -> Vec<Monitor> {
        self.ask(|main| main.target.available_monitors().map(|m| Monitor::of(&m)).collect()).unwrap_or_default()
    }

    pub fn first_screen(&self) -> Option<Monitor> {
        self.ask(|main| main.target.primary_monitor().map(|m| Monitor::of(&m))).ok().flatten()
    }

    pub fn screen_at(&self, x: f64, y: f64) -> Option<Monitor> {
        self.ask(move |main| main.target.monitor_from_point(x, y).map(|m| Monitor::of(&m))).ok().flatten()
    }

    /// Where the pointer is, in the screens' own pixels.
    pub fn pointer(&self) -> Option<PhysicalPosition<f64>> {
        self.ask(|main| main.target.cursor_position().ok()).ok().flatten()
    }

    /// Ends Mobius, after its last things are done.
    pub fn exit(&self, code: i32) {
        let _ = self.send(Message::Exit(code));
    }

    /// Ends Mobius and starts it again with what it was started with.
    pub fn restart(&self) {
        self.0.again.store(true, Ordering::SeqCst);
        self.exit(0);
    }

    /// What answers a choice in the menu bar or the tray's menu, and a click on the print.
    pub fn on_menu(&self, chosen: fn(&App, &str), tray_clicked: fn(&App)) {
        let _ = self.0.chosen.set(chosen);
        let _ = self.0.tray_clicked.set(tray_clicked);
    }
}

/// Mobius's folder in the person's application data.
pub fn data_dir() -> Option<PathBuf> {
    dirs::data_dir().map(|dir| dir.join(IDENTIFIER))
}

/// Runs Mobius on this thread, which is the main one from here: `begin` once the loop runs, `end` when it is over. If
/// `begin` fails nothing else is started.
pub fn run(begin: impl FnOnce(&App) -> std::result::Result<(), Box<dyn std::error::Error>> + 'static, end: impl FnOnce(&App) + 'static) -> ! {
    // What the desktop calls the program, in the tray for one.
    #[cfg(target_os = "linux")]
    gtk::glib::set_application_name("Mobius");
    let event_loop = EventLoopBuilder::<Waits>::with_user_event().build();
    let app = App(Arc::new(Inner {
        messages: Waiting::new(),
        proxy: Mutex::new(event_loop.create_proxy()),
        main_thread: std::thread::current().id(),
        windows: Mutex::default(),
        #[cfg(not(windows))]
        views: Mutex::default(),
        next: AtomicU32::new(1),
        kept: Mutex::default(),
        listeners: Mutex::default(),
        chosen: OnceLock::new(),
        tray_clicked: OnceLock::new(),
        again: AtomicBool::new(false),
    }));
    let menus = app.clone();
    muda::MenuEvent::set_event_handler(Some(Arc::new(move |event: muda::MenuEvent| {
        let _ = menus.send(Message::Chosen(event.id.0));
    })));
    let clicks = app.clone();
    tray_icon::TrayIconEvent::set_event_handler(Some(move |event: tray_icon::TrayIconEvent| {
        use tray_icon::{MouseButton, MouseButtonState, TrayIconEvent};
        // The menu is on the other button; on macOS it is on this one, and the print does nothing more.
        if !cfg!(target_os = "macos") && matches!(event, TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. }) {
            let _ = clicks.send(Message::TrayClicked);
        }
    }));
    let main = Rc::new(Main {
        #[cfg(not(windows))]
        app: app.clone(),
        target: (*event_loop).clone(),
        windows: RefCell::default(),
        #[cfg(not(windows))]
        views: view::Views::default(),
    });
    MAIN.with(|m| *m.borrow_mut() = Some(main.clone()));
    let (mut begin, mut end) = (Some(begin), Some(end));
    event_loop.run(move |event, _, flow| {
        if !matches!(flow, ControlFlow::ExitWithCode(_)) {
            *flow = ControlFlow::Wait;
        }
        match event {
            Event::NewEvents(StartCause::Init) => {
                if let Some(Err(error)) = begin.take().map(|begin| begin(&app)) {
                    eprintln!("the Mobius shell could not start: {error}");
                    *flow = ControlFlow::ExitWithCode(1);
                }
            }
            Event::UserEvent(Waits) => match app.0.messages.next() {
                Some(Message::Do(work)) => work(&main),
                Some(Message::Close(id)) => window::asked_to_close(&main, id),
                Some(Message::Destroy(id)) => window::destroy(&main, id),
                Some(Message::Chosen(id)) => {
                    if let Some(chosen) = app.0.chosen.get() {
                        chosen(&app, &id);
                    }
                }
                Some(Message::TrayClicked) => {
                    if let Some(clicked) = app.0.tray_clicked.get() {
                        clicked(&app);
                    }
                }
                Some(Message::Exit(code)) => *flow = ControlFlow::ExitWithCode(code),
                None => {}
            },
            Event::WindowEvent { window_id, event, .. } => {
                // With its last window Mobius ends.
                if window::happened(&main, window_id, &event) {
                    *flow = ControlFlow::ExitWithCode(0);
                }
            }
            // macOS: its icon in the Dock was clicked while no window is on the screen.
            #[cfg(target_os = "macos")]
            Event::Reopen { has_visible_windows: false, .. } => {
                if let Some(clicked) = app.0.tray_clicked.get() {
                    clicked(&app);
                }
            }
            Event::LoopDestroyed => {
                // First, or a thread that asked just before would wait for good, and what ends Mobius may wait for it.
                app.0.messages.end();
                if let Some(end) = end.take() {
                    end(&app);
                }
                // While the thread is still whole: a web view that goes with the thread's own things finds others of them
                // gone already, and on macOS that ends Mobius with a crash as it quits.
                // The rest goes with the loop's own hold on it, next.
                #[cfg(not(windows))]
                {
                    main.views.end();
                    drop(MAIN.with(|m| m.borrow_mut().take()));
                }
                if app.0.again.load(Ordering::SeqCst) {
                    start_again();
                }
            }
            _ => {}
        }
    })
}

/// Starts this program once more, with the same arguments.
fn start_again() {
    let args = std::env::args_os().skip(1);
    let Ok(program) = std::env::current_exe() else { return };
    #[cfg(target_os = "macos")]
    if let Some(bundle) = program.ancestors().nth(3).filter(|b| b.extension().is_some_and(|e| e == "app")) {
        // Through the system, so the new one does not hang on this one's output.
        let _ = std::process::Command::new("/usr/bin/open").args(["-n", "-g"]).arg(bundle).arg("--args").args(args).spawn();
        return;
    }
    if let Err(error) = std::process::Command::new(program).args(args).spawn() {
        eprintln!("mobius: could not start again: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn who_asks_while_mobius_ends_hears_that_there_is_nobody() {
        type Work = Box<dyn FnOnce() + Send>;
        let waiting = Arc::new(Waiting::<Work>::new());
        let (over, heard) = std::sync::mpsc::channel();
        for _ in 0..4 {
            let (waiting, over) = (waiting.clone(), over.clone());
            std::thread::spawn(move || {
                let ask = || {
                    let (send, answer) = std::sync::mpsc::channel();
                    waiting.put(Box::new(move || { let _ = send.send(()); })).ok()?;
                    answer.recv().ok()
                };
                while ask().is_some() {}
                let _ = over.send(());
            });
        }
        for _ in 0..1000 {
            if let Some(work) = waiting.next() {
                work();
            }
        }
        waiting.end();
        for _ in 0..4 {
            assert!(heard.recv_timeout(Duration::from_secs(10)).is_ok(), "a thread waits for good");
        }
        assert!(waiting.put(Box::new(|| {})).is_err() && waiting.next().is_none());
    }
}
