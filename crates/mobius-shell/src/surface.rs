//! What draws the interface in a Mobius window: the system web view (WebView2, WKWebView or WebKitGTK), or on Windows
//! Mobius's own Chromium when MOBIUS_UI_ENGINE=cef asks for it (docs/design/cef-window.md). The rest of the shell says
//! what it wants of the interface here and does not ask which one it is.
use tauri::{LogicalSize, Webview, Window};

#[cfg(all(feature = "cef", windows))]
use std::sync::Arc;

/// One of Mobius's smaller windows, showing the interface: `interface_window!(app, label, script, |window| window.title(…))`
/// makes the window with the shape given and draws the interface in it, and answers the window. `script` runs before
/// the page's own. (A macro because the two kinds of window are made by two builders with the same methods.)
macro_rules! interface_window {
    ($app:expr, $label:expr, $script:expr, |$window:ident| $shape:expr) => {{
        let (app, label, script): (&tauri::AppHandle, &str, String) = ($app, $label, $script);
        if $crate::surface::chromium_draws() {
            let $window = tauri::WindowBuilder::new(app, label);
            $shape.build().and_then(|made| $crate::surface::fill(made, &script))
        } else {
            let $window = $crate::surface::web_view_window(app, label, &script);
            $shape.build().map(|made| made.as_ref().window())
        }
    }};
}
pub(crate) use interface_window;

/// Whether Chromium draws Mobius's windows in this start.
pub fn chromium_draws() -> bool {
    #[cfg(all(feature = "cef", windows))]
    return crate::cef_engine::drawing().is_some();
    #[cfg(not(all(feature = "cef", windows)))]
    false
}

/// A window with the system web view in it, as every one of Mobius's smaller windows is made.
pub fn web_view_window<'a>(app: &'a tauri::AppHandle, label: &str, script: &str) -> tauri::WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle> {
    // Files dragged in from outside go to the page itself, as in the main window.
    let mut builder = tauri::WebviewWindowBuilder::new(app, label, tauri::WebviewUrl::default()).disable_drag_drop_handler();
    if !script.is_empty() {
        builder = builder.initialization_script(script);
    }
    #[cfg(windows)]
    if let Some(args) = crate::webview2_args() {
        builder = builder.additional_browser_args(&args);
    }
    #[cfg(any(target_os = "linux", windows))]
    if let Some(dir) = crate::web_data() {
        builder = builder.data_directory(dir);
    }
    builder
}

/// Draws the interface in a new window with Chromium, and keeps it filled.
pub fn fill(window: Window, script: &str) -> tauri::Result<Window> {
    use tauri::Manager as _;
    let dark = window.try_state::<crate::Shell>().and_then(|shell| crate::dark_theme(&shell.bridge.theme()));
    let Some(surface) = Surface::chromium(&window, script, dark) else {
        let _ = window.close();
        return Err(tauri::Error::WindowNotFound);
    };
    window.on_window_event(move |event| match event {
        tauri::WindowEvent::Resized(size) => surface.fit(size.to_logical(1.0)),
        tauri::WindowEvent::Focused(true) => surface.window_focused(),
        _ => {}
    });
    Ok(window)
}

#[derive(Clone)]
pub enum Surface {
    WebView(Webview),
    #[cfg(all(feature = "cef", windows))]
    Chromium(Arc<crate::cef_engine::CefEngine>, String),
}

impl Surface {
    /// The surface of the window `label`, if it has one.
    pub fn of(app: &tauri::AppHandle, label: &str) -> Option<Surface> {
        use tauri::Manager as _;
        #[cfg(all(feature = "cef", windows))]
        if let Some(engine) = crate::cef_engine::drawing().filter(|e| e.draws(label)) {
            return Some(Surface::Chromium(engine, label.to_owned()));
        }
        app.get_webview(label).map(Surface::WebView)
    }

    /// Draws the interface in `window` with Chromium when this start does; `None` leaves it to the system web view.
    pub fn chromium(window: &Window, script: &str, dark: Option<bool>) -> Option<Surface> {
        #[cfg(all(feature = "cef", windows))]
        {
            let engine = crate::cef_engine::drawing()?;
            let label = window.label().to_owned();
            if engine.draw(window, &label, script, dark) {
                return Some(Surface::Chromium(engine, label));
            }
            eprintln!("[window] Chromium could not draw the window; using the system web view");
        }
        let _ = (window, script, dark);
        None
    }

    /// The window is `size` now.
    pub fn fit(&self, size: LogicalSize<f64>) {
        match self {
            Surface::WebView(view) => {
                let _ = view.set_size(size);
                #[cfg(target_os = "linux")]
                crate::linux_views::place(view, 0.0, 0.0, size.width, size.height);
            }
            #[cfg(all(feature = "cef", windows))]
            Surface::Chromium(engine, label) => engine.fit_window(label),
        }
    }

    pub fn zoom(&self, factor: f64) {
        match self {
            Surface::WebView(view) => {
                let _ = view.set_zoom(factor);
            }
            #[cfg(all(feature = "cef", windows))]
            Surface::Chromium(engine, label) => engine.zoom_window(label, factor),
        }
    }

    /// Gives the page the keyboard.
    pub fn focus(&self) {
        match self {
            Surface::WebView(view) => {
                let _ = view.set_focus();
            }
            #[cfg(all(feature = "cef", windows))]
            Surface::Chromium(engine, label) => engine.focus_window(label),
        }
    }

    /// The window itself took the keyboard: Chromium's page is told so. A system web view sees to this by itself.
    pub fn window_focused(&self) {
        #[cfg(all(feature = "cef", windows))]
        if let Surface::Chromium(..) = self {
            self.focus();
        }
    }

    /// Dark, light or (`None`) as the system is. A system web view follows its window.
    pub fn theme(&self, dark: Option<bool>) {
        #[cfg(all(feature = "cef", windows))]
        if let Surface::Chromium(engine, _) = self {
            engine.theme_windows(dark);
        }
        let _ = dark;
    }

    /// The page as a PDF, laid out with its print styles.
    #[cfg(windows)]
    pub fn pdf(&self) -> Option<Vec<u8>> {
        let params = serde_json::json!({ "printBackground": true, "preferCSSPageSize": true });
        let wait = std::time::Duration::from_secs(60);
        let answer = match self {
            Surface::WebView(view) => serde_json::from_str(&crate::cdp::call(view, "Page.printToPDF", &params.to_string(), wait).ok()?).ok()?,
            #[cfg(feature = "cef")]
            Surface::Chromium(engine, label) => engine.window_devtools(label, "Page.printToPDF", params, wait).ok()?,
        };
        crate::engine::decoded(answer)
    }
}
