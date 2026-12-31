//! A page framed in Mobius's window (a site's preview, a game) must not get the window's key into Rust. Tried in the
//! system's own web view, so it needs a screen; on Linux without one it says so and passes (CI gives it Xvfb). Windows has
//! no system web view: there Chromium gives the first script to the window's own page alone (`cef_engine`).
//!
//! It has no test harness, because macOS makes windows only on a program's first thread.
fn main() {
    #[cfg(all(not(windows), debug_assertions))]
    {
        if cfg!(target_os = "linux") && std::env::var_os("DISPLAY").is_none() && std::env::var_os("WAYLAND_DISPLAY").is_none() {
            println!("no screen here: not tried");
            return;
        }
        mobius_shell_lib::tried::framed_page();
    }
}
