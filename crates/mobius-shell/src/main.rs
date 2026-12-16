#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! The shell as a plain program: development builds and the end-to-end tests start this one. The installer ships CEF's
//! bootstrap program in its place, which starts the same shell from its library with Chromium's sandbox (see lib.rs).
fn main() {
    mobius_shell_lib::run();
}
