# Mobius's own window on CEF (the all-CEF trial)

Andrew, 2026-12-19: "Lets get everything on cef". Browser tabs already run on CEF. This trial puts Mobius's own
window (the interface) on the same Chromium, behind `MOBIUS_UI_ENGINE=cef` and off by default. Launch then measures it
on Andrew's PC against WebView2 (start time, idle memory against about 730 MB, typing latency, windows, drag and drop,
the screen reader) before it becomes the default. WebView2 stays as the fallback for a few releases.

## What does what

- **Transport (both engines).** `apps/desktop/src/bridge/transport.ts` gives tauri.ts `invoke` and `listen`. In the
  system web view those are Tauri's own. When the page was served with `window.__MOBIUS_CEF__ = true`, a call is a
  `POST <origin>/__ipc/<command>`: a JSON body, or raw bytes for `mp4_part` with its `mobius-*` headers. The answer is
  JSON (200 for the value, 4xx for the error value, which the transport rejects with, as Tauri does) or
  `application/octet-stream` for `mp4_finish`. `listen` asks Rust once per event name (`/__ipc/listen`,
  `{ "event": name }`) and is handed each event as `window.__mobiusEmit(name, payload)`.
- **`crates/mobius-shell/src/ui_ipc.rs` (no Chromium in it).** `UiIpc::new(app, window, "main", sink)` and then:
  - `handle(command, header, body).await` turns one request into a `Reply { status, mime, body }`. It covers `bridge`,
    which runs the same `bridge_call` Tauri's command does, `mp4_part`, `mp4_finish` and `listen`. `listen` registers
    `listen_any`, so events for the main window and for every window reach the page; work windows stay on WebView2
    for now.
  - `asset(path, first_script)` serves the interface's files from what is built into the program. `index.html` gets
    the first script (`__MOBIUS_SYSTEM__`, the same as Tauri's initialisation script) and `__MOBIUS_CEF__` at the top of
    its head.
  - `sink(script)` is the engine's: it runs the script in the interface's page, on Chromium's UI thread.
- **The CEF glue (Windows; the PC session builds it, as it can compile and run it).**
  - Register the `mobius` scheme as standard, secure, CORS and fetch enabled, in every process.
  - Its scheme handler factory routes `mobius://app/__ipc/<command>` to `UiIpc::handle` (on a thread of its own,
    then continue the callback) and everything else to `UiIpc::asset`.
  - With `MOBIUS_UI_ENGINE=cef`, start Chromium with Mobius rather than with the first page. Make one browser filling
    the main window's client area at `mobius://app/`, skip Tauri's interface web view, and keep it sized with the
    window. Browser tabs stay as child windows above it.
