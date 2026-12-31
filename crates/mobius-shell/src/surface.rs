//! What draws the interface in a Mobius window: Mobius's own Chromium on Windows (docs/design/cef-window.md), the system
//! web view (WKWebView or WebKitGTK) on macOS and Linux. The rest of the shell says what it wants of the interface here
//! and does not ask which one it is.

#[cfg(windows)]
use std::sync::Arc;

#[cfg(not(windows))]
use crate::native::View;
use crate::native::{App, Window, WindowBuilder};
#[cfg(windows)]
use crate::native::WindowEvent;

/// A window showing the interface: `shape` says what the window is like, and `script` runs before the page's own.
pub fn interface_window(app: &App, label: &str, script: &str, shape: impl FnOnce(WindowBuilder) -> WindowBuilder) -> crate::native::Result<Window> {
    let window = shape(WindowBuilder::new(app, label)).build()?;
    fill(&window, script).inspect_err(|_| {
        let _ = window.destroy();
    })?;
    Ok(window)
}

/// Draws the interface in a new window with the system web view, which keeps to the window by itself.
#[cfg(not(windows))]
fn fill(window: &Window, script: &str) -> crate::native::Result<()> {
    View::interface(window, crate::web_view_door::script(window.label(), script)).map(|_| ())
}

/// Draws the interface in a new window with Chromium, and keeps it filled.
#[cfg(windows)]
fn fill(window: &Window, script: &str) -> crate::native::Result<()> {
    let dark = window.app().kept::<crate::Shell>().and_then(|shell| crate::dark_theme(&shell.bridge.theme()));
    let surface = Surface::chromium(window, script, dark).ok_or_else(|| crate::native::Error::System("Chromium could not draw the window".into()))?;
    let (page, shown) = (surface.clone(), window.clone());
    crate::front::watch(window, move |front| {
        if front {
            page.window_in_front(&shown);
        }
    });
    window.on_event(move |event| match event {
        WindowEvent::Resized => surface.fit(),
        WindowEvent::Moved => surface.moved(),
        _ => {}
    });
    Ok(())
}

#[derive(Clone)]
pub enum Surface {
    #[cfg(not(windows))]
    WebView(View),
    #[cfg(windows)]
    Chromium(Arc<crate::cef_engine::CefEngine>, String),
}

impl Surface {
    /// The surface of the window `label`, if it has one.
    pub fn of(app: &App, label: &str) -> Option<Surface> {
        #[cfg(windows)]
        {
            let _ = app.window(label)?;
            crate::cef_engine::drawing().filter(|e| e.draws(label)).map(|engine| Surface::Chromium(engine, label.to_owned()))
        }
        #[cfg(not(windows))]
        app.view(label).map(Surface::WebView)
    }

    /// Draws the interface in `window` with Chromium; `None` when Chromium cannot.
    #[cfg(windows)]
    pub fn chromium(window: &Window, script: &str, dark: Option<bool>) -> Option<Surface> {
        let engine = crate::cef_engine::drawing()?;
        let label = window.label().to_owned();
        if engine.draw(window, &label, script, dark) {
            return Some(Surface::Chromium(engine, label));
        }
        eprintln!("[window] Chromium could not draw the window");
        None
    }

    /// The window has another size: Chromium reads which. A system web view keeps to its window.
    pub fn fit(&self) {
        #[cfg(windows)]
        {
            let Surface::Chromium(engine, label) = self;
            engine.fit_window(label);
        }
    }

    /// The window moved: its pages are told, on Windows. A system web view follows its window.
    pub fn moved(&self) {
        #[cfg(windows)]
        {
            let Surface::Chromium(engine, label) = self;
            engine.window_moved(label);
        }
    }

    pub fn zoom(&self, factor: f64) {
        match self {
            #[cfg(not(windows))]
            Surface::WebView(view) => view.zoom(factor),
            #[cfg(windows)]
            Surface::Chromium(engine, label) => engine.zoom_window(label, factor),
        }
    }

    /// Gives the page the keyboard.
    pub fn focus(&self) {
        match self {
            #[cfg(not(windows))]
            Surface::WebView(view) => view.focus(),
            #[cfg(windows)]
            Surface::Chromium(engine, label) => engine.focus_window(label),
        }
    }

    /// The window came to the front: the page inside it that had the keyboard gets it back, or else the interface gets
    /// it. A system web view sees to this by itself.
    #[cfg_attr(not(windows), allow(unused_variables, clippy::unused_self))]
    pub fn window_in_front(&self, window: &Window) {
        #[cfg(windows)]
        if !crate::front::keyboard_back(window) {
            self.focus();
        }
    }

    /// Dark, light or (`None`) as the system is. A system web view follows its window.
    #[cfg_attr(not(windows), allow(unused_variables))]
    pub fn theme(&self, dark: Option<bool>) {
        match self {
            #[cfg(not(windows))]
            Surface::WebView(_) => {}
            #[cfg(windows)]
            Surface::Chromium(engine, _) => engine.theme_windows(dark),
        }
    }

    /// The page as a PDF, laid out with its print styles.
    #[cfg(windows)]
    pub fn pdf(&self) -> Option<Vec<u8>> {
        let params = serde_json::json!({ "printBackground": true, "preferCSSPageSize": true });
        let wait = std::time::Duration::from_secs(60);
        let Surface::Chromium(engine, label) = self;
        crate::engine::decoded(engine.window_devtools(label, "Page.printToPDF", params, wait).ok()?)
    }
}
