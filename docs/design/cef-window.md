# Mobius's own window on CEF

Status: how every Mobius window is drawn on Windows. On by default since 0.1.38, and the only way since 0.1.45, when
WebView2 was removed ([ADR 0009](../adr/0009-chromium-draws-the-window.md)). The measurements below, against WebView2, are
why.

Andrew, 2026-12-19: "Lets get everything on cef".

## When Chromium can't start

`crates/mobius-shell/src/chromium_start.rs`. A damaged part of Chromium can end the whole program as it starts, so each
start is counted in the profile (`chromium-starts`) until the window's page makes its first call. After two in a row that
never got there, the next start shows a Windows message before it touches Chromium. A failure Mobius can see shows it at
once. The message looks for a newer version first and offers to install it, to try again, or to quit. Another version of
Mobius starts its count afresh. To see the message, put a file named `chromium` where the profile's `chromium` folder
should be.

## What does what

- **Transport (every system).** `apps/desktop/src/bridge/transport.ts` gives tauri.ts `invoke` and `listen`. What a
  window's page runs first (`crates/mobius-shell/src/first.js`) leaves `window.__MOBIUS_DOOR__`, a key made for that
  window, and `window.__MOBIUS_WINDOW__`, its name. A call is a `POST <origin>/__ipc/<command>` carrying the key in
  `mobius-door`, and one without it is refused, so a page framed in the window cannot call Rust: a JSON body, or raw
  bytes for `mp4_part` with its `mobius-*` headers. The answer is JSON (200 for the value, 4xx for the error value,
  which the transport rejects with) or `application/octet-stream` for `mp4_finish`. `listen` asks Rust once per event
  name (`/__ipc/listen`, `{ "event": name }`) and is handed each event as `window.__mobiusEmit(name, payload)`.
- **`crates/mobius-shell/src/ui_ipc.rs` (nothing of what draws the window in it).** `UiIpc::new(app, window, label,
  sink)`, one for each window, and then:
  - `answer(command, asked).await` turns one request into a `Reply`. It covers `bridge` (`bridge_call`), `mp4_part`,
    `mp4_finish`, `listen`, and `drag` and `maximize` for the title row. Events sent to that window, or to every
    window, reach its page; those sent to another window do not.
  - Events and answers reach the page by different ways. Each event has a number and each answer says how many were sent
    before it (`mobius-events`), so the page takes those in first.
  - `asset(path, first_script)` serves the interface's files from what is built into the program, with the page's own
    Content-Security-Policy. The first script is let in by a number used once.
  - `sink(script)` is the engine's: it runs the script in the window's page.
- **`crates/mobius-shell/src/surface.rs`.** What the rest of the shell asks of a window's interface (fit, zoom, focus,
  theme, print to PDF), whichever engine draws it: Chromium on Windows, the system web view on macOS and Linux.
- **`crates/mobius-shell/src/cef_engine/chromium/interface.rs` (Windows).** Each Mobius window (the main one, work
  windows, the floating Mobius, the Live bar) gets an Alloy-style CEF page as a child window filling it, under
  the Browser's pages.
  - The interface has a Chromium profile of its own, beside the one web pages use. Only that profile answers
    `http://tauri.localhost` (the files and `/__ipc/`) and `http://media.localhost` (Video's clips). These are the
    addresses the interface had on Windows from the start (Tauri's), so what it keeps there stays, and no scheme has to be registered in
    every process. A web page asking for them gets nothing.
  - Its main page never goes anywhere else: a link to the web opens as a tab of the Browser.
  - Chromium draws with the graphics card when it draws the window, watched by `gpu_watch`.
  - If the process behind a window's page ends, the reason is logged and the page is loaded again, up to three times a
    minute.

## Measured (18 December 2026)

On Andrew's PC, a release build in the sandbox, five rounds of each in turn, on new data holding one long document and
500 notes. Middle values. Memory is private memory without Mobius's core.

| | WebView2 | Chromium |
|---|---|---|
| Memory idle / after use | 225 / 427 MB | 173 / 371 MB |
| Processes | 12 | 7 |
| First start / later start, to first paint | 1267 / 1186 ms | 1377 / 1137 ms |
| Switch to an app opened before | 32 ms | 37 ms |
| Key to frame in a long document, middle / 95th | 6.2 / 16.2 ms | 7.6 / 17.0 ms |
| A small call into Rust | 1.3 ms | 1.0 ms |
| Processor in the video test (cores) | 0.21 | 0.35 |

Starts varied by 300 ms and more between rounds, so neither engine is shown to start faster. The video test records a
moving picture and plays it back; Chromium recorded more frames in the same time, which is part of its extra work.

App tests with Chromium drawing the windows: 1,042 passed, 37 failed, 2 skipped. Repeated on both engines, 8 of the 37
failed on each, 7 of them the same tests.

## Tried on a PC (19 December 2026)

With made-up data, on both engines:

- Open tabs and layout follow from one engine to the other and back (`view-state-carry.ts`, with the fix that lets the
  engine used last win).
- Pictures of every app, light and dark: the same fonts, scrollbars, focus rings and controls.
- A file dragged from Explorer with the mouse arrives in Files. The system web view ignored it until Tauri's own drop
  handling was turned off.
- Windows UI Automation, which Narrator reads, has the same named controls; none is without a name.
- The release programs and the files the installer ships, run from a folder of their own.

## Found on the way

- Quitting with one of Chromium's own tooltips showing hung: the main thread slept while it waited for the pages to
  close, and closing one waits for an answer from the Mobius window. It answers now as it waits, and after 10 seconds
  Mobius ends without the engine whatever is stuck (`lib.rs`, `end_anyway`).
- In a window larger than the whole desktop the page stopped at about the desktop's size, Windows' limit for any window
  with a frame style. Chromium's windows no longer have that limit (`cef_engine.rs`, `any_size`).
- Its page crashed once in the app tests, opening a project in Code, and not again in 213 repeats. The cause is not
  known; the reason is logged now.
- Still to be tried: an installed and updated Mobius, and Narrator itself.
- macOS and Linux still use the system web view.
