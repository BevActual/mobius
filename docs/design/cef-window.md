# Mobius's own window on CEF (the all-CEF trial)

Andrew, 2026-12-19: "Lets get everything on cef". Browser tabs already run on CEF. This trial puts Mobius's own
window (the interface) on the same Chromium, behind `MOBIUS_UI_ENGINE=cef` and off by default. Launch then measures it
on Andrew's PC against WebView2 (start time, idle memory against about 730 MB, typing latency, windows, drag and drop,
the screen reader) before it becomes the default. WebView2 stays as the fallback for a few releases.

## What does what

- **Transport (both engines).** `apps/desktop/src/bridge/transport.ts` gives tauri.ts `invoke` and `listen`. In the
  system web view those are Tauri's own. When the page was served with `window.__MOBIUS_CEF__` (a key made for that window), a call is a
  `POST <origin>/__ipc/<command>` carrying that key in `mobius-door`, and one without it is refused, so a page framed
  in the window cannot call Rust: a JSON body, or raw bytes for `mp4_part` with its `mobius-*` headers. The answer is
  JSON (200 for the value, 4xx for the error value, which the transport rejects with, as Tauri does) or
  `application/octet-stream` for `mp4_finish`. `listen` asks Rust once per event name (`/__ipc/listen`,
  `{ "event": name }`) and is handed each event as `window.__mobiusEmit(name, payload)`.
- **`crates/mobius-shell/src/ui_ipc.rs` (no Chromium in it).** `UiIpc::new(app, window, label, sink)`, one for each
  window, and then:
  - `handle(command, header, body).await` turns one request into a `Reply`. It covers `bridge`, which runs the same
    `bridge_call` Tauri's command does, `mp4_part`, `mp4_finish` and `listen`. Events sent to that window, or to every
    window, reach its page; those sent to another window do not.
  - Events and answers reach the page by different ways. Each event has a number and each answer says how many were sent
    before it (`mobius-events`), so the page takes those in first, as Tauri's order has it.
  - `asset(path, first_script)` serves the interface's files from what is built into the program, with the page's own
    Content-Security-Policy. The first script is let in by a number used once.
  - `sink(script)` is the engine's: it runs the script in the window's page.
- **`crates/mobius-shell/src/surface.rs`.** What the rest of the shell asks of a window's interface (fit, zoom, focus,
  theme, print to PDF), whichever engine draws it. If Chromium cannot start, the system web view draws the window.
- **`crates/mobius-shell/src/cef_engine/chromium/interface.rs` (Windows).** Each Mobius window (the main one, work
  windows, Little Mobius, the launcher, the Live bar) gets an Alloy-style CEF page as a child window filling it, under
  the Browser's pages.
  - The interface has a Chromium profile of its own, beside the one web pages use. Only that profile answers
    `http://tauri.localhost` (the files and `/__ipc/`) and `http://media.localhost` (Video's clips). These are the
    addresses WebView2 uses, so nothing in the interface depends on the engine, and no scheme has to be registered in
    every process. A web page asking for them gets nothing.
  - Its main page never goes anywhere else: a link to the web opens as a tab of the Browser.
  - Chromium draws with the graphics card when it draws the window, watched by `gpu_watch`.

## Before it can be the default

- What the interface keeps in its web storage (open tabs, view state) is in WebView2's folder today. A switch has to
  bring it over, or people start with nothing open.
- macOS and Linux still use the system web view.
