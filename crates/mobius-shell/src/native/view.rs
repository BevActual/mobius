//! The system web view in a Mobius window, on macOS (WKWebView) and Linux (WebKitGTK): the interface, and the Browser's
//! pages above it. From any thread; see `mod.rs`.
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use tao::dpi::{LogicalPosition, LogicalSize};
use wry::http::{Request, Response};
use wry::{PageLoadEvent, Rect, RequestAsyncResponder, WebContext, WebView, WebViewBuilder};

use super::{App, Error, Main, Result, Window, lock, system};

/// What a page of the Browser says as it goes about. All but `allows` may wait until later.
pub struct PageHooks {
    /// The page wants to go to this address: may it?
    pub allows: Box<dyn Fn(&str) -> bool + Send>,
    /// It began loading this address (`false`), or has it (`true`).
    pub loads: Box<dyn Fn(&View, &str, bool) + Send>,
    pub titled: Box<dyn Fn(&str) + Send>,
    /// It asks for another window with this address. None is made.
    pub opens: Box<dyn Fn(&str) + Send>,
}

#[derive(Clone)]
pub struct View {
    app: App,
    id: u32,
    label: String,
}

struct Kept {
    window: u32,
    label: String,
    /// It takes the whole window.
    fills: bool,
    inner: Rc<WebView>,
}

/// What the main thread keeps of the web views.
#[derive(Default)]
pub(super) struct Views {
    all: RefCell<HashMap<u32, Kept>>,
    /// What the pages keep on disk, and on Linux the addresses Mobius answers itself. One for all: they share a folder.
    context: RefCell<Option<WebContext>>,
    #[cfg(target_os = "linux")]
    rooms: RefCell<HashMap<u32, super::room::Room>>,
}

fn area(x: f64, y: f64, width: f64, height: f64) -> Rect {
    Rect { position: LogicalPosition::new(x.round(), y.round()).into(), size: LogicalSize::new(width.round().max(1.0), height.round().max(1.0)).into() }
}

/// Where the pages keep what they keep. On macOS that is the system's to say.
fn kept_in() -> Option<std::path::PathBuf> {
    #[cfg(target_os = "linux")]
    return crate::web_data();
    #[cfg(not(target_os = "linux"))]
    None
}

impl Views {
    /// Lets go of every one of them.
    pub(super) fn end(&self) {
        let all = self.all.take();
        drop(all);
    }

    #[cfg(target_os = "linux")]
    pub(super) fn make_room(&self, window: u32, inner: &tao::window::Window) {
        use gtk::prelude::{BoxExt, WidgetExt};
        use tao::platform::unix::WindowExtUnix;
        let Some(within) = inner.default_vbox() else { return };
        let room = super::room::Room::new(move |width, height| {
            if let Some(main) = super::main_here() {
                main.views.fill(window, LogicalSize::new(f64::from(width), f64::from(height)));
            }
        });
        within.pack_start(&room, true, true, 0);
        room.show();
        self.rooms.borrow_mut().insert(window, room);
    }

    /// The window has this much room now.
    pub(super) fn fill(&self, window: u32, room: LogicalSize<f64>) {
        let filling: Vec<Rc<WebView>> = self.all.borrow().values().filter(|k| k.window == window && k.fills).map(|k| k.inner.clone()).collect();
        for view in filling {
            let _ = view.set_bounds(area(0.0, 0.0, room.width, room.height));
        }
    }

    /// The window is gone, and its views with it.
    pub(super) fn over(&self, app: &App, window: u32) {
        let going: Vec<(u32, Kept)> = self.all.borrow_mut().extract_if(|_, k| k.window == window).collect();
        let mut views = lock(&app.0.views);
        for (id, kept) in &going {
            if views.get(&kept.label).is_some_and(|v| v.id == *id) {
                views.remove(&kept.label);
            }
        }
        drop(views);
        drop(going);
        #[cfg(target_os = "linux")]
        self.rooms.borrow_mut().remove(&window);
    }

    fn get(&self, id: u32) -> Option<Rc<WebView>> {
        self.all.borrow().get(&id).map(|k| k.inner.clone())
    }
}

type Answering = fn(&App, Request<Vec<u8>>, Box<dyn FnOnce(Response<Vec<u8>>) + Send>);

fn answers(app: &App, how: Answering) -> impl Fn(&str, Request<Vec<u8>>, RequestAsyncResponder) + 'static {
    let app = app.clone();
    move |_, request, responder| how(&app, request, Box::new(move |response| responder.respond(response)))
}

impl View {
    /// The interface, filling `window`: `script` runs before anything of the page's own.
    pub fn interface(window: &Window, script: String) -> Result<View> {
        let app = window.app().clone();
        let (to_nav, to_new) = (app.clone(), app.clone());
        View::make(window, window.label().to_owned(), true, move |builder| {
            builder
                .with_url("tauri://localhost")
                .with_initialization_script_for_main_only(script, true)
                // The interface stays where it is. A link to the web opens in the Browser.
                .with_navigation_handler(move |url| {
                    let own = ["tauri:", "about:", "blob:", "data:"].iter().any(|s| url.starts_with(s));
                    if !own {
                        to_the_browser(&to_nav, &url);
                    }
                    own
                })
                .with_new_window_req_handler(move |url, _| {
                    to_the_browser(&to_new, &url);
                    wry::NewWindowResponse::Deny
                })
        })
    }

    /// A page of the Browser in `window`, out of sight until it is placed and shown.
    pub fn page(window: &Window, label: &str, url: &str, hooks: PageHooks) -> Result<View> {
        let url = url.to_owned();
        let (app, name) = (window.app().clone(), label.to_owned());
        let view = View::make(window, label.to_owned(), false, move |builder| {
            let PageHooks { allows, loads, titled, opens } = hooks;
            builder
                .with_url(url)
                .with_bounds(area(0.0, 0.0, 1.0, 1.0))
                .with_navigation_handler(move |url| allows(&url))
                .with_on_page_load_handler(move |event, url| {
                    if let Some(view) = app.view(&name) {
                        loads(&view, &url, matches!(event, PageLoadEvent::Finished));
                    }
                })
                .with_document_title_changed_handler(move |title| titled(&title))
                .with_new_window_req_handler(move |url, _| {
                    opens(&url);
                    wry::NewWindowResponse::Deny
                })
        })?;
        view.show(false);
        Ok(view)
    }

    fn make(window: &Window, label: String, fills: bool, shape: impl for<'a> FnOnce(WebViewBuilder<'a>) -> WebViewBuilder<'a> + Send + 'static) -> Result<View> {
        let (app, of) = (window.app().clone(), window.id());
        let view = View { app: app.clone(), id: app.next(), label };
        let made = view.clone();
        app.ask(move |main| view.make_here(main, of, fills, shape))??;
        Ok(made)
    }

    fn make_here(self, main: &Rc<Main>, of: u32, fills: bool, shape: impl for<'a> FnOnce(WebViewBuilder<'a>) -> WebViewBuilder<'a>) -> Result<()> {
        let window = main.window(of).ok_or(Error::Gone)?;
        let mut context = main.views.context.borrow_mut();
        let first = context.is_none();
        let context = context.get_or_insert_with(|| WebContext::new(kept_in()));
        let mut builder = WebViewBuilder::new_with_web_context(context).with_id(&self.label).with_devtools(cfg!(debug_assertions));
        if fills {
            let size = window.inner_size().to_logical::<f64>(window.scale_factor());
            builder = builder.with_bounds(area(0.0, 0.0, size.width, size.height));
        }
        // Mobius's own addresses. On Linux they belong to what the views share, and are said once.
        if if cfg!(target_os = "linux") { first } else { fills } {
            builder = builder
                .with_asynchronous_custom_protocol(crate::web_view_door::SCHEME.into(), answers(&self.app, crate::web_view_door::serve))
                .with_asynchronous_custom_protocol("media".into(), answers(&self.app, crate::serve_clip))
                .with_asynchronous_custom_protocol("play".into(), answers(&self.app, crate::serve_engine));
        }
        // The process that draws a page can end by itself; the page is loaded again.
        #[cfg(target_os = "macos")]
        {
            use wry::WebViewBuilderExtDarwin;
            let (app, id) = (self.app.clone(), self.id);
            builder = builder.with_on_web_content_process_terminate_handler(move || {
                let _ = app.send(super::Message::Do(Box::new(move |main| {
                    if let Some(view) = main.views.get(id) {
                        let _ = view.reload();
                    }
                })));
            });
        }
        builder = shape(builder);
        #[cfg(target_os = "linux")]
        let made = {
            use wry::WebViewBuilderExtUnix;
            let room = main.views.rooms.borrow().get(&of).cloned().ok_or(Error::Gone)?;
            builder.build_gtk(&room)
        };
        #[cfg(not(target_os = "linux"))]
        let made = builder.build_as_child(&*window);
        let made = Rc::new(made.map_err(system)?);
        #[cfg(target_os = "linux")]
        super::edges::hold(&wry::WebViewExtUnix::webview(&*made));
        main.views.all.borrow_mut().insert(self.id, Kept { window: of, label: self.label.clone(), fills, inner: made });
        let app = self.app.clone();
        lock(&app.0.views).insert(self.label.clone(), self);
        Ok(())
    }

    /// Does `work` with the web view on the main thread: soon, without waiting.
    pub fn with(&self, work: impl FnOnce(&WebView) + Send + 'static) -> Result<()> {
        let id = self.id;
        self.app.tell(move |main| {
            if let Some(view) = main.views.get(id) {
                work(&view);
            }
        })
    }

    pub fn eval(&self, script: String) -> Result<()> {
        self.with(move |v| {
            let _ = v.evaluate_script(&script);
        })
    }
    pub fn navigate(&self, url: &str) -> Result<()> {
        let url = url.to_owned();
        self.with(move |v| {
            if let Err(error) = v.load_url(&url) {
                eprintln!("[browser] could not navigate: {error}");
            }
        })
    }
    pub fn reload(&self) {
        let _ = self.with(|v| {
            let _ = v.reload();
        });
    }
    pub fn zoom(&self, factor: f64) {
        let _ = self.with(move |v| {
            let _ = v.zoom(factor);
        });
    }
    pub fn focus(&self) {
        let _ = self.with(|v| {
            let _ = v.focus();
        });
    }
    pub fn show(&self, shown: bool) {
        let _ = self.with(move |v| {
            let _ = v.set_visible(shown);
        });
    }
    /// Its place in the window, in logical pixels.
    pub fn place(&self, x: f64, y: f64, width: f64, height: f64) {
        let _ = self.with(move |v| {
            let _ = v.set_bounds(area(x, y, width, height));
        });
    }
    pub fn close(&self) {
        let (id, label) = (self.id, self.label.clone());
        let _ = self.app.tell(move |main| {
            let gone = main.views.all.borrow_mut().remove(&id);
            let mut views = lock(&main.app.0.views);
            if views.get(&label).is_some_and(|v| v.id == id) {
                views.remove(&label);
            }
            drop(views);
            drop(gone);
        });
    }
}

fn to_the_browser(app: &App, url: &str) {
    if url.starts_with("http://") || url.starts_with("https://") {
        let _ = app.emit_to("main", "mobius:open-links", [url]);
    }
}
