//! A window of Mobius, from any thread; see `mod.rs`.
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tao::dpi::{LogicalPosition, PhysicalPosition, PhysicalSize, Position, Size};
use tao::monitor::MonitorHandle;
use tao::window::Theme;

use super::{App, Error, Listener, Main, Message, Result, lock, system};

/// What happened to a window.
#[derive(Debug, Clone)]
pub enum WindowEvent {
    Resized,
    Moved,
    /// The person, or [`Window::close`], asks it to close. It does unless this is refused.
    CloseRequested(CloseRequest),
    Destroyed,
    /// It got the keyboard, or lost it.
    #[cfg_attr(windows, allow(dead_code))]
    Focused(bool),
}

#[derive(Debug, Clone, Default)]
pub struct CloseRequest(Arc<AtomicBool>);

impl CloseRequest {
    pub fn refuse(&self) {
        self.0.store(true, Ordering::SeqCst);
    }
}

/// One screen, in its own pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Monitor {
    /// Its top-left corner among all the screens.
    pub at: PhysicalPosition<i32>,
    pub size: PhysicalSize<u32>,
    pub scale: f64,
    /// What the taskbar, the menu bar and the Dock leave of it.
    pub work: Area,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Area {
    pub position: PhysicalPosition<i32>,
    pub size: PhysicalSize<u32>,
}

impl Monitor {
    pub(super) fn of(monitor: &MonitorHandle) -> Monitor {
        let (position, size) = work_area(monitor).unwrap_or((monitor.position(), monitor.size()));
        Monitor { at: monitor.position(), size: monitor.size(), scale: monitor.scale_factor(), work: Area { position, size } }
    }
}

#[cfg(windows)]
fn work_area(monitor: &MonitorHandle) -> Option<(PhysicalPosition<i32>, PhysicalSize<u32>)> {
    use tao::platform::windows::MonitorHandleExtWindows;
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, HMONITOR, MONITORINFO};
    let mut info = MONITORINFO { cbSize: u32::try_from(std::mem::size_of::<MONITORINFO>()).unwrap_or(0), ..Default::default() };
    // SAFETY: asks Windows about a screen, into a local that says its size.
    unsafe { GetMonitorInfoW(HMONITOR(monitor.hmonitor() as _), &mut info) }.as_bool().then(|| {
        let area = info.rcWork;
        (PhysicalPosition::new(area.left, area.top), PhysicalSize::new((area.right - area.left).unsigned_abs(), (area.bottom - area.top).unsigned_abs()))
    })
}

#[cfg(target_os = "linux")]
fn work_area(monitor: &MonitorHandle) -> Option<(PhysicalPosition<i32>, PhysicalSize<u32>)> {
    use gtk::prelude::MonitorExt;
    use tao::platform::unix::MonitorHandleExtUnix;
    let (area, scale) = (monitor.gdk_monitor().workarea(), monitor.scale_factor());
    let size = tao::dpi::LogicalSize::new(area.width(), area.height()).to_physical(scale);
    Some((LogicalPosition::new(area.x(), area.y()).to_physical(scale), size))
}

#[cfg(target_os = "macos")]
fn work_area(monitor: &MonitorHandle) -> Option<(PhysicalPosition<i32>, PhysicalSize<u32>)> {
    use objc2_app_kit::NSScreen;
    use tao::platform::macos::MonitorHandleExtMacOS;
    let screen = monitor.ns_screen()?;
    // SAFETY: tao gives the NSScreen of this monitor, alive while the monitor handle is; this is the main thread.
    let screen: &NSScreen = unsafe { &*screen.cast() };
    let (whole, free, scale) = (screen.frame(), screen.visibleFrame(), monitor.scale_factor());
    let mut at = monitor.position().to_logical::<f64>(scale);
    at.x += free.origin.x - whole.origin.x;
    // macOS counts from the bottom.
    at.y += (whole.origin.y + whole.size.height) - (free.origin.y + free.size.height);
    Some((at.to_physical(scale), tao::dpi::LogicalSize::new(free.size.width, free.size.height).to_physical(scale)))
}

type Told = Arc<dyn Fn(&WindowEvent) + Send + Sync>;

struct Shared {
    id: u32,
    label: String,
    told: Mutex<Vec<Told>>,
    gone: AtomicBool,
    #[cfg(windows)]
    handle: isize,
}

#[derive(Clone)]
pub struct Window {
    app: App,
    shared: Arc<Shared>,
}

/// What the main thread keeps of a window.
pub(super) struct Kept {
    window: Window,
    system_id: tao::window::WindowId,
    /// None once it is closing: the system says when it is gone.
    inner: Option<Rc<tao::window::Window>>,
}

impl Main {
    pub(super) fn window(&self, id: u32) -> Option<Rc<tao::window::Window>> {
        self.windows.borrow().get(&id)?.inner.clone()
    }
}

impl Window {
    pub fn app(&self) -> &App {
        &self.app
    }
    pub fn label(&self) -> &str {
        &self.shared.label
    }
    #[cfg(not(windows))]
    pub(super) fn id(&self) -> u32 {
        self.shared.id
    }

    fn ask<R: Send + 'static>(&self, what: impl FnOnce(&tao::window::Window) -> R + Send + 'static) -> Result<R> {
        let id = self.shared.id;
        self.app.ask(move |main| main.window(id).map(|w| what(&w)))?.ok_or(Error::Gone)
    }
    fn tell(&self, what: impl FnOnce(&tao::window::Window) + Send + 'static) -> Result<()> {
        let id = self.shared.id;
        self.app.tell(move |main| {
            if let Some(window) = main.window(id) {
                what(&window);
            }
        })
    }

    pub fn is_maximized(&self) -> bool {
        self.ask(tao::window::Window::is_maximized).unwrap_or(false)
    }
    pub fn is_minimized(&self) -> bool {
        self.ask(tao::window::Window::is_minimized).unwrap_or(false)
    }
    pub fn is_fullscreen(&self) -> bool {
        self.ask(|w| w.fullscreen().is_some()).unwrap_or(false)
    }
    pub fn is_visible(&self) -> bool {
        self.ask(tao::window::Window::is_visible).unwrap_or(false)
    }
    /// The keyboard is on the window itself. On Windows it is on Chromium's page inside it: see `front.rs`.
    #[cfg(not(windows))]
    pub fn is_focused(&self) -> bool {
        self.ask(tao::window::Window::is_focused).unwrap_or(false)
    }
    pub fn theme(&self) -> Result<Theme> {
        self.ask(tao::window::Window::theme)
    }
    pub fn scale(&self) -> Result<f64> {
        self.ask(tao::window::Window::scale_factor)
    }
    pub fn inner_size(&self) -> Result<PhysicalSize<u32>> {
        self.ask(tao::window::Window::inner_size)
    }
    pub fn inner_position(&self) -> Result<PhysicalPosition<i32>> {
        self.ask(tao::window::Window::inner_position)?.map_err(system)
    }
    /// Its size on the screen, with its frame.
    #[cfg(windows)]
    pub fn outer_size(&self) -> Result<PhysicalSize<u32>> {
        self.ask(|w| w.outer_size())
    }
    pub fn outer_position(&self) -> Result<PhysicalPosition<i32>> {
        self.ask(tao::window::Window::outer_position)?.map_err(system)
    }
    /// The screen it is on.
    pub fn screen(&self) -> Option<Monitor> {
        self.ask(|w| w.current_monitor().map(|m| Monitor::of(&m))).ok().flatten()
    }

    pub fn minimize(&self) -> Result<()> {
        self.tell(|w| w.set_minimized(true))
    }
    pub fn unminimize(&self) -> Result<()> {
        self.tell(|w| w.set_minimized(false))
    }
    pub fn maximize(&self) -> Result<()> {
        self.tell(|w| w.set_maximized(true))
    }
    /// Maximised, or back to the size it had. A window of one size stays as it is.
    pub fn toggle_maximize(&self) -> Result<()> {
        self.tell(|w| {
            if w.is_resizable() {
                w.set_maximized(!w.is_maximized());
            }
        })
    }
    pub fn show(&self) -> Result<()> {
        self.tell(|w| w.set_visible(true))
    }
    pub fn hide(&self) -> Result<()> {
        self.tell(|w| w.set_visible(false))
    }
    pub fn focus(&self) -> Result<()> {
        self.tell(tao::window::Window::set_focus)
    }
    /// Back from the tray or the taskbar, in front, with the keyboard.
    pub fn bring_forward(&self) {
        let _ = self.unminimize();
        let _ = self.show();
        let _ = self.focus();
    }
    #[cfg(not(windows))]
    pub fn set_focusable(&self, focusable: bool) -> Result<()> {
        self.tell(move |w| w.set_focusable(focusable))
    }
    pub fn set_always_on_top(&self, on_top: bool) -> Result<()> {
        self.tell(move |w| w.set_always_on_top(on_top))
    }
    pub fn set_title(&self, title: &str) -> Result<()> {
        let title = title.to_owned();
        self.tell(move |w| w.set_title(&title))
    }
    pub fn set_position(&self, to: PhysicalPosition<i32>) -> Result<()> {
        self.tell(move |w| w.set_outer_position(to))
    }
    pub fn set_size(&self, to: impl Into<Size>) -> Result<()> {
        let to = to.into();
        self.tell(move |w| w.set_inner_size(to))
    }
    /// `None` follows the system.
    pub fn set_theme(&self, theme: Option<Theme>) -> Result<()> {
        self.tell(move |w| w.set_theme(theme))
    }
    /// The window follows the pointer until the button is let go of.
    pub fn start_dragging(&self) -> Result<()> {
        self.tell(|w| {
            let _ = w.drag_window();
        })
    }

    /// The top edge follows the pointer until the button is let go of. A window that has no edge to pull (maximised, or of
    /// one size) is moved instead.
    pub fn start_resizing_top(&self) -> Result<()> {
        self.tell(|w| {
            let _ = if w.is_resizable() && !w.is_maximized() { w.drag_resize_window(tao::window::ResizeDirection::North) } else { w.drag_window() };
        })
    }

    /// Asks it to close, as its close button does.
    pub fn close(&self) -> Result<()> {
        self.app.send(Message::Close(self.shared.id))
    }
    /// Closes it without asking.
    pub fn destroy(&self) -> Result<()> {
        self.app.send(Message::Destroy(self.shared.id))
    }

    /// Windows' own number for it, while it is there.
    #[cfg(windows)]
    pub fn hwnd(&self) -> Option<isize> {
        (!self.shared.gone.load(Ordering::SeqCst)).then_some(self.shared.handle)
    }

    /// `told` is called on the main thread with what happens to it.
    pub fn on_event(&self, told: impl Fn(&WindowEvent) + Send + Sync + 'static) {
        lock(&self.shared.told).push(Arc::new(told));
    }

    /// `hear` is given what is said to this window, or to all, under `event`, for as long as the window is there.
    pub fn listen(&self, event: &str, hear: impl Fn(&str) + Send + Sync + 'static) {
        let mut listeners = lock(&self.app.0.listeners);
        if !self.shared.gone.load(Ordering::SeqCst) {
            listeners.push(Listener { event: event.to_owned(), window: Some((self.shared.id, self.shared.label.clone())), hear: Arc::new(hear) });
        }
    }

    /// Tells its own interface.
    pub fn emit(&self, event: &str, payload: impl Serialize) -> Result<()> {
        self.app.emit_to(&self.shared.label, event, payload)
    }

    fn happened(&self, event: &WindowEvent) {
        // Told outside the lock: what is told may ask to be told more.
        let told = lock(&self.shared.told).clone();
        for told in told {
            told(event);
        }
    }
}

/// The shape of a window to be made; what is not said is as the system has it.
pub struct WindowBuilder {
    app: App,
    label: String,
    /// Made on the main thread: on macOS tao's own builder may not leave the thread it is on.
    shape: Shape,
    centered: bool,
}

type Shape = Box<dyn FnOnce(tao::window::WindowBuilder) -> tao::window::WindowBuilder + Send>;

impl WindowBuilder {
    pub fn new(app: &App, label: &str) -> WindowBuilder {
        WindowBuilder { app: app.clone(), label: label.to_owned(), shape: Box::new(|w| w), centered: false }
    }

    fn plain() -> tao::window::WindowBuilder {
        let inner = tao::window::WindowBuilder::new().with_title("Mobius").with_focused(true);
        #[cfg(windows)]
        let inner = {
            use tao::platform::windows::WindowBuilderExtWindows;
            inner.with_window_classname("Mobius Window")
        };
        #[cfg(target_os = "macos")]
        let inner = {
            use tao::platform::macos::WindowBuilderExtMacOS;
            // The page reaches under the title bar, and macOS makes no tabs of Mobius's windows.
            inner.with_fullsize_content_view(true).with_automatic_window_tabbing(false)
        };
        inner
    }

    fn shaped(mut self, how: impl FnOnce(tao::window::WindowBuilder) -> tao::window::WindowBuilder + Send + 'static) -> Self {
        let before = self.shape;
        self.shape = Box::new(move |w| how(before(w)));
        self
    }

    pub fn title(self, title: &str) -> Self {
        let title = title.to_owned();
        self.shaped(move |w| w.with_title(title))
    }
    pub fn inner_size(self, width: f64, height: f64) -> Self {
        self.shaped(move |w| w.with_inner_size(tao::dpi::LogicalSize::new(width, height)))
    }
    pub fn min_inner_size(self, width: f64, height: f64) -> Self {
        self.shaped(move |w| w.with_min_inner_size(tao::dpi::LogicalSize::new(width, height)))
    }
    pub fn position(self, x: f64, y: f64) -> Self {
        self.shaped(move |w| w.with_position(LogicalPosition::new(x, y)))
    }
    /// In the middle of the first screen.
    pub fn center(mut self) -> Self {
        self.centered = true;
        self
    }
    pub fn resizable(self, resizable: bool) -> Self {
        self.shaped(move |w| w.with_resizable(resizable))
    }
    pub fn maximizable(self, maximizable: bool) -> Self {
        self.shaped(move |w| w.with_maximizable(maximizable))
    }
    pub fn decorations(self, decorations: bool) -> Self {
        self.shaped(move |w| w.with_decorations(decorations))
    }
    pub fn always_on_top(self, on_top: bool) -> Self {
        self.shaped(move |w| w.with_always_on_top(on_top))
    }
    pub fn focused(self, focused: bool) -> Self {
        self.shaped(move |w| w.with_focused(focused))
    }
    /// Whether it can have the keyboard at all.
    pub fn focusable(self, focusable: bool) -> Self {
        self.shaped(move |w| w.with_focusable(focusable))
    }
    pub fn visible(self, visible: bool) -> Self {
        self.shaped(move |w| w.with_visible(visible))
    }
    #[cfg_attr(target_os = "macos", allow(unused_variables))]
    pub fn skip_taskbar(self, skip: bool) -> Self {
        #[cfg(windows)]
        use tao::platform::windows::WindowBuilderExtWindows;
        #[cfg(target_os = "linux")]
        use tao::platform::unix::WindowBuilderExtUnix;
        #[cfg(not(target_os = "macos"))]
        return self.shaped(move |w| w.with_skip_taskbar(skip));
        #[cfg(target_os = "macos")]
        self
    }
    /// The interface's title row is the window's title bar. Windows and Linux draw none (the edges still resize, and
    /// Windows keeps its shadow); on macOS the traffic lights sit in the row.
    pub fn own_title_row(self) -> Self {
        #[cfg(windows)]
        {
            use tao::platform::windows::WindowBuilderExtWindows;
            self.shaped(|w| w.with_decorations(false).with_undecorated_shadow(true))
        }
        #[cfg(target_os = "macos")]
        {
            use tao::platform::macos::WindowBuilderExtMacOS;
            self.shaped(|w| w.with_titlebar_transparent(true).with_title_hidden(true))
        }
        #[cfg(target_os = "linux")]
        self.decorations(false)
    }

    pub fn build(self) -> Result<Window> {
        let app = self.app.clone();
        app.ask(move |main| self.build_here(main))?
    }

    fn build_here(self, main: &Rc<Main>) -> Result<Window> {
        let WindowBuilder { app, label, shape, centered } = self;
        let mut inner = shape(WindowBuilder::plain());
        if lock(&app.0.windows).contains_key(&label) {
            return Err(Error::System(format!("there is a window {label} already")));
        }
        if centered && let Some(screen) = main.target.primary_monitor() {
            let (scale, screen) = (screen.scale_factor(), Monitor::of(&screen));
            let size = inner.window.inner_size.map_or(PhysicalSize::new(800, 600), |s| s.to_physical::<u32>(scale));
            let middle = |from: i32, room: u32, size: u32| from + (i32::try_from(room).unwrap_or(0) - i32::try_from(size).unwrap_or(0)) / 2;
            let at = PhysicalPosition::new(middle(screen.work.position.x, screen.work.size.width, size.width), middle(screen.work.position.y, screen.work.size.height, size.height));
            // Said in logical pixels: the window has no screen yet whose own pixels would count.
            inner = inner.with_position(at.to_logical::<f64>(scale));
        }
        #[cfg(not(target_os = "macos"))]
        {
            inner = inner.with_window_icon(icon());
        }
        #[cfg_attr(not(target_os = "macos"), allow(unused_variables))]
        let place: Option<Position> = inner.window.position;
        let made = inner.build(&main.target).map_err(system)?;
        // macOS puts the inside of the window there, and its title bar above that.
        #[cfg(target_os = "macos")]
        if let Some(place) = place {
            made.set_outer_position(place);
        }
        let id = app.next();
        #[cfg(windows)]
        let handle = {
            use tao::platform::windows::WindowExtWindows;
            made.hwnd()
        };
        let window = Window {
            app: app.clone(),
            shared: Arc::new(Shared {
                id,
                label: label.clone(),
                told: Mutex::default(),
                gone: AtomicBool::new(false),
                #[cfg(windows)]
                handle,
            }),
        };
        #[cfg(target_os = "linux")]
        main.views.make_room(id, &made);
        main.windows.borrow_mut().insert(id, Kept { window: window.clone(), system_id: made.id(), inner: Some(Rc::new(made)) });
        lock(&app.0.windows).insert(label, window.clone());
        Ok(window)
    }
}

/// Mobius's icon for a window, in the size its title bar and the taskbar use.
#[cfg(not(target_os = "macos"))]
fn icon() -> Option<tao::window::Icon> {
    #[cfg(windows)]
    let size = {
        use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXICON};
        // SAFETY: asks Windows for a size.
        u32::try_from(unsafe { GetSystemMetrics(SM_CXICON) }).unwrap_or(32)
    };
    #[cfg(not(windows))]
    let size = 256;
    let picture = crate::icon::Picture::app(size)?;
    tao::window::Icon::from_rgba(picture.rgba, picture.width, picture.height).ok()
}

/// The window is asked to close, and closes unless someone refuses.
pub(super) fn asked_to_close(main: &Rc<Main>, id: u32) {
    let Some(window) = main.windows.borrow().get(&id).filter(|k| k.inner.is_some()).map(|k| k.window.clone()) else { return };
    let request = CloseRequest::default();
    window.happened(&WindowEvent::CloseRequested(request.clone()));
    if !request.0.load(Ordering::SeqCst) {
        destroy(main, id);
    }
}

pub(super) fn destroy(main: &Rc<Main>, id: u32) {
    // Let go of outside the borrow: the system may say at once that it is gone.
    let inner = main.windows.borrow_mut().get_mut(&id).and_then(|kept| kept.inner.take());
    drop(inner);
}

/// Passes on what the system says of a window. True when that was the last one going.
pub(super) fn happened(main: &Rc<Main>, system_id: tao::window::WindowId, event: &tao::event::WindowEvent<'_>) -> bool {
    use tao::event::WindowEvent as System;
    let found = main.windows.borrow().iter().find(|(_, k)| k.system_id == system_id).map(|(id, k)| (*id, k.window.clone(), k.inner.clone()));
    let Some((id, window, inner)) = found else { return false };
    match event {
        System::Resized(_) => {
            // On Linux the room its views share tells them.
            #[cfg(target_os = "macos")]
            if let Some(inner) = &inner {
                main.views.fill(id, inner.inner_size().to_logical(inner.scale_factor()));
            }
            window.happened(&WindowEvent::Resized);
        }
        System::Moved(_) => window.happened(&WindowEvent::Moved),
        System::Focused(focused) => window.happened(&WindowEvent::Focused(*focused)),
        System::CloseRequested => {
            drop(inner);
            asked_to_close(main, id);
        }
        System::Destroyed => {
            window.shared.gone.store(true, Ordering::SeqCst);
            {
                let mut windows = lock(&window.app.0.windows);
                if windows.get(window.label()).is_some_and(|w| w.shared.id == id) {
                    windows.remove(window.label());
                }
            }
            #[cfg(not(windows))]
            main.views.over(&window.app, id);
            window.happened(&WindowEvent::Destroyed);
            lock(&window.app.0.listeners).retain(|l| l.window.as_ref().is_none_or(|(of, _)| *of != id));
            main.windows.borrow_mut().remove(&id);
            return main.windows.borrow().is_empty();
        }
        _ => {}
    }
    false
}
