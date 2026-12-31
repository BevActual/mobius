//! What tests/framed_page.rs runs: a real window, with pages framed in the interface, and its end. Not in a release.
use std::sync::Mutex;
use std::time::Duration;

use crate::native::{self, View, WindowBuilder};

/// Says whether the window's page has its key, and whether anything of the first script is in the pages framed in it: one
/// from the interface's own address, which the page can look into, and one written in place.
const LOOK: &str = r#"(() => {
  if (!document.body) return '';
  if (!window.framesHere) {
    window.framesHere = [document.createElement('iframe'), document.createElement('iframe')];
    window.framesHere[0].src = '/index.html';
    window.framesHere[1].srcdoc = '<p>in place';
    for (const f of window.framesHere) { f.onload = () => { f.there = true; }; document.body.append(f); }
    return '';
  }
  if (!window.framesHere.every((f) => f.there)) return '';
  const has = (w) => w.__MOBIUS_DOOR__ !== undefined || w.__MOBIUS_WINDOW__ !== undefined;
  return `window ${has(window)}, frames ${window.framesHere.map((f) => has(f.contentWindow))}`;
})()"#;

pub fn framed_page() -> ! {
    native::run(
        |app| {
            let window = WindowBuilder::new(app, "main").inner_size(400.0, 300.0).build()?;
            let view = View::interface(&window, crate::web_view_door::script("main", ""))?;
            // Asks the main thread something without a pause, also as Mobius ends, which waits for it (below).
            let asks = std::thread::spawn(move || while window.scale().is_ok() {});
            app.keep(Mutex::new(Some(asks)));
            let app = app.clone();
            std::thread::spawn(move || {
                for _ in 0..300 {
                    std::thread::sleep(Duration::from_millis(100));
                    let told = app.clone();
                    let _ = view.with(move |v| {
                        let _ = v.evaluate_script_with_callback(LOOK, move |said| {
                            if said.contains("window ") {
                                println!("{said}");
                                told.exit(i32::from(!said.contains("window true, frames false,false")));
                            }
                        });
                    });
                }
                println!("the page never answered");
                app.exit(1);
            });
            Ok(())
        },
        |app| {
            std::thread::spawn(|| {
                std::thread::sleep(Duration::from_secs(20));
                println!("a thread that asked as Mobius ended still waits");
                std::process::exit(1);
            });
            if let Some(asks) = app.kept::<Mutex<Option<std::thread::JoinHandle<()>>>>().and_then(|a| a.lock().ok()?.take()) {
                let _ = asks.join();
            }
        },
    )
}
