//! The interface's address in the system's web view (macOS and Linux): `tauri://localhost`, where the built files are and,
//! under `/__ipc/`, the door into Rust (`ui_ipc.rs`). On Windows Chromium serves both (`cef_engine/chromium/interface.rs`).
//!
//! The address is the one Tauri gives its pages, and stays: what the page keeps (its storage) belongs to it. The door
//! opens only with the key put in the window's own page, so neither a page framed in it nor a web page in the Browser,
//! which shares the web view's address book on Linux, can use it.
use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex, PoisonError};

use tauri::http::{Request, Response};
use tauri::{AppHandle, Manager as _};

use crate::ui_ipc::{Asked, HEADERS, IPC_PREFIX, Reply, UiIpc, asset, first_script, random_key};

/// The scheme of the interface's address.
pub const SCHEME: &str = "tauri";

struct Door {
    key: String,
    /// Made with the page's first call: the window is there by then.
    ipc: Option<Arc<UiIpc>>,
}

/// The door of each window, by its label. A window opened again under the same label gets a new one.
static DOORS: LazyLock<Mutex<HashMap<String, Door>>> = LazyLock::new(Mutex::default);

fn doors() -> std::sync::MutexGuard<'static, HashMap<String, Door>> {
    DOORS.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What the page of the window `label`, about to be made, runs first: its key and name, and then `then`.
pub fn script(label: &str, then: &str) -> String {
    // Without randomness the key is empty and opens nothing: the window says that Mobius does not answer.
    let key = random_key().unwrap_or_default();
    let script = first_script(label, &key, false, then);
    doors().insert(label.to_owned(), Door { key, ipc: None });
    script
}

/// The window whose key it is.
fn behind(app: &AppHandle, key: &str) -> Option<Arc<UiIpc>> {
    let mut doors = doors();
    let (label, door) = doors.iter_mut().find(|(_, d)| !d.key.is_empty() && d.key == key)?;
    if door.ipc.is_none() {
        let (to, name, key) = (app.clone(), label.clone(), key.to_owned());
        let sink = Arc::new(move |code: String| {
            // Not to a window opened since under the same label.
            if self::doors().get(&name).is_some_and(|d| d.key == key) && let Some(view) = to.get_webview(&name) {
                let _ = view.eval(code);
            }
        });
        door.ipc = Some(UiIpc::new(app.clone(), app.get_window(label)?, label, sink));
    }
    door.ipc.clone()
}

/// Answers a request to the interface's address, on another thread.
pub fn serve(app: &AppHandle, request: Request<Vec<u8>>, give: impl FnOnce(Response<Vec<u8>>) + Send + 'static) {
    let give = move |reply: Reply| give(response(reply));
    let path = request.uri().path().to_owned();
    let app = app.clone();
    let Some(command) = path.strip_prefix(IPC_PREFIX) else {
        std::thread::spawn(move || give(asset(&app, &path, None)));
        return;
    };
    let headers = HEADERS.into_iter().filter_map(|n| Some((n.to_owned(), request.headers().get(n)?.to_str().ok()?.to_owned()))).collect();
    let asked = Asked { url: request.uri().to_string(), method: request.method().to_string(), headers, body: request.into_body() };
    let ipc = asked.header("mobius-door").filter(|_| asked.method == "POST").and_then(|key| behind(&app, &key));
    let Some(ipc) = ipc else { return give(Reply::empty(403)) };
    let command = command.to_owned();
    crate::background::spawn(async move { give(ipc.answer(&command, asked).await) });
}

fn response(reply: Reply) -> Response<Vec<u8>> {
    let mut response = Response::builder().status(reply.status);
    for (name, value) in reply.headers {
        response = response.header(name, value);
    }
    response.body(reply.body).unwrap_or_default()
}
