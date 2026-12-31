//! What draws the interface in a Mobius window: Mobius's own Chromium on Windows (docs/design/cef-window.md), the system
//! web view (WKWebView or WebKitGTK) on macOS and Linux. The rest of the shell says what it wants of the interface here
//! and does not ask which one it is.
use tauri::LogicalSize;
#[cfg(not(windows))]
use tauri::Webview;
#[cfg(windows)]
use tauri::Window;

#[cfg(windows)]
use std::sync::Arc;

/// One of Mobius's smaller windows, showing the interface: `interface_window!(app, label, script, |window| window.title(…))`
/// makes the window with the shape given and draws the interface in it, and answers the window. `script` runs before
/// the page's own. (A macro because the two kinds of window are made by two builders with the same methods.)
macro_rules! interface_window {
    ($app:expr, $label:expr, $script:expr, |$window:ident| $shape:expr) => {{
        let (app, label, script): (&tauri::AppHandle, &str, String) = ($app, $label, $script);
        #[cfg(windows)]
        let made = {
            let $window = tauri::WindowBuilder::new(app, label);
            $shape.build().and_then(|made| $crate::surface::fill(made, &script))
        };
        #[cfg(not(windows))]
        let made = {
            let $window = $crate::surface::web_view_window(app, label, &script);
            $shape.build().map(|made| made.as_ref().window())
        };
        made
    }};
}
pub(crate) use interface_window;

/// A window with the system web view in it, as every one of Mobius's smaller windows is made on macOS and Linux.
#[cfg(not(windows))]
pub fn web_view_window<'a>(app: &'a tauri::AppHandle, label: &str, script: &str) -> tauri::WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle> {
    // Files dragged in from outside go to the page itself, as in the main window.
    let builder = tauri::WebviewWindowBuilder::new(app, label, tauri::WebviewUrl::default()).disable_drag_drop_handler();
    let mut builder = builder.initialization_script(crate::web_view_door::script(label, script));
    #[cfg(target_os = "linux")]
    if let Some(dir) = crate::web_data() {
        builder = builder.data_directory(dir);
    }
    builder
}

/// Draws the interface in a new window with Chromium, and keeps it filled.
#[cfg(windows)]
pub fn fill(window: Window, script: &str) -> tauri::Result<Window> {
    use tauri::Manager as _;
    let dark = window.try_state::<crate::Shell>().and_then(|shell| crate::dark_theme(&shell.bridge.theme()));
    let Some(surface) = Surface::chromium(&window, script, dark) else {
        let _ = window.close();
        return Err(tauri::Error::WindowNotFound);
    };
    let (page, shown) = (surface.clone(), window.clone());
    crate::front::watch(&window, move |front| {
        if front {
            page.window_in_front(&shown);
        }
    });
    window.on_window_event(move |event| match event {
        tauri::WindowEvent::Resized(size) => surface.fit(size.to_logical(1.0)),
        tauri::WindowEvent::Moved(_) => surface.moved(),
        _ => {}
    });
    Ok(window)
}

#[derive(Clone)]
pub enum Surface {
    #[cfg(not(windows))]
    WebView(Webview),
    #[cfg(windows)]
    Chromium(Arc<crate::cef_engine::CefEngine>, String),
}

impl Surface {
    /// The surface of the window `label`, if it has one.
    pub fn of(app: &tauri::AppHandle, label: &str) -> Option<Surface> {
        use tauri::Manager as _;
        #[cfg(windows)]
        {
            let _ = app.get_window(label)?;
            crate::cef_engine::drawing().filter(|e| e.draws(label)).map(|engine| Surface::Chromium(engine, label.to_owned()))
        }
        #[cfg(not(windows))]
        app.get_webview(label).map(Surface::WebView)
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

    /// The window is `size` now. Chromium reads the window's own size.
    #[cfg_attr(windows, allow(unused_variables))]
    pub fn fit(&self, size: LogicalSize<f64>) {
        match self {
            #[cfg(not(windows))]
            Surface::WebView(view) => {
                let _ = view.set_size(size);
                #[cfg(target_os = "linux")]
                crate::linux_views::place(view, 0.0, 0.0, size.width, size.height);
            }
            #[cfg(windows)]
            Surface::Chromium(engine, label) => engine.fit_window(label),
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
            Surface::WebView(view) => {
                let _ = view.set_zoom(factor);
            }
            #[cfg(windows)]
            Surface::Chromium(engine, label) => engine.zoom_window(label, factor),
        }
    }

    /// Gives the page the keyboard.
    pub fn focus(&self) {
        match self {
            #[cfg(not(windows))]
            Surface::WebView(view) => {
                let _ = view.set_focus();
            }
            #[cfg(windows)]
            Surface::Chromium(engine, label) => engine.focus_window(label),
        }
    }

    /// The window came to the front: the page inside it that had the keyboard gets it back, or else the interface gets
    /// it. A system web view sees to this by itself.
    #[cfg_attr(not(windows), allow(unused_variables, clippy::unused_self))]
    pub fn window_in_front(&self, window: &tauri::Window) {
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
