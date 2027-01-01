# Leaving Tauri: Mobius's own shell

Andrew, 2026-12-30: "We will do it anyway and start getting everything to where we want it now." It goes into the same
release as every app in the new design. First planned 2026-12-19; this page replaces that plan.

## In short

Tauri is a framework around a few smaller libraries. Mobius already goes past it for most of what matters: Chromium
draws every window on Windows, and the page talks to Rust over our own `/__ipc/`. We take the framework out and use
those smaller libraries ourselves, on **every system**, macOS and Linux included. Nobody's Mobius should look or behave
differently for it.

The libraries for windows (`tao`) and for the system's web view (`wry`) are written by the Tauri project too. We
keep them because they are what makes Mobius's windows today: the same borders, resizing, snapping and shadows, already tried. What goes is
the framework: its runtime, plugins, commands, permission files, code generator, command-line tool and bundler.

## Why not winit, as first planned

- On Linux, WebKitGTK can only draw inside a GTK window, which `tao` makes and `winit` does not. With `winit`, macOS and
  Linux would have had to stay on Tauri until Chromium draws there: two shells to look after.
- On Windows `tao` makes the very windows we have now. `winit` would mean finding again every edge case of a window
  without a system frame.

All windows are made in one folder of the shell (`src/native/`, step 5), so changing `tao` for something else later touches only that.

## What Tauri does today, and what takes its place

| Job | Today | In its place |
| --- | --- | --- |
| Windows and the event loop | `tauri::Window`, `WindowBuilder` | `tao` (Apache-2.0) behind our own `Window` and `App` |
| The page on Windows | our Chromium | unchanged |
| The page on macOS and Linux | Tauri's web view | `wry` (MIT/Apache-2.0), not built on Windows at all |
| Page to Rust | `/__ipc/` on Windows, `invoke` elsewhere | `/__ipc/` everywhere, so there is one way |
| Rust to page, and between parts | `emit`, `emit_to`, `listen` | our own small list of listeners |
| The interface's files | Tauri's generated code | the built interface embedded by our own build script, with the same Content-Security-Policy |
| Tray and menus | `tauri::tray`, `tauri::menu` | `tray-icon` and `muda` (MIT/Apache-2.0) |
| Shortcuts from anywhere | plugin | `global-hotkey` (MIT/Apache-2.0) |
| Notices | plugin (not on Windows) | `tauri-winrt-notification` on Windows, which tells when one is clicked, and `notify-rust` elsewhere (both MIT/Apache-2.0) |
| Choosing files | plugin | `rfd` (MIT) |
| One Mobius at a time | plugin | our own, with the same names as today |
| Background work | `tauri::async_runtime` | `tokio` (MIT) |
| Updates | plugin | our own: the same `latest.json`, the same key, checked with `minisign-verify` (MIT) |
| Installer, `.app`, `.dmg`, `.deb`, AppImage | Tauri's bundler | our own NSIS script; `scripts/pack.mjs` for the others: an app and disk image, a `.deb` and a `.tar.gz` |
| The updater's signature in a release | `tauri signer` | our own small program with the same key and the same form |
| Icon, version and manifest in the program | `tauri-build` | a resource step in our build script |

All but `tokio`'s users above are what Tauri itself is built on and already in the lock file.

## Order

Each step is one or more commits that work by themselves, with Tauri running Mobius until step 5.

1. **Small parts out:** choosing files, shortcuts, notices, background work, one Mobius at a time.
2. **Our own updater.** Same feed, key and way of starting the installer.
3. **The installer's script in our repository.** The script Tauri generates today, unchanged, built by `makensis`. A
   difference in what it does would be a mistake. Done: `crates/mobius-shell/windows/installer/`, run by
   `scripts/installer.mjs`. With the same files it gave the same installer as Tauri's bundler, to the last byte.
   After that its pages were redrawn: Mobius's picture and icon, one page over a Mobius that is there, no more offer to
   uninstall it first, and an uninstaller that asks Mobius to quit and says what deleting the work means.
4. **One way between page and Rust.** Done: `/__ipc/` on macOS and Linux too (`web_view_door.rs`), at the address the
   page has always had there, so what it keeps stays. `@tauri-apps/api` left package.json. 5. **Our own windows, event loop, tray and menus.** The last and largest step, on its own, with its own full run of the
   Windows tests. Written: `src/native/` (loop, windows, web views), `src/icon.rs`, `src/interface_files.rs` with
   `build.rs` (the built interface, packed with brotli), `tray.rs` on `tray-icon`, `menu.rs` on `muda`. `tauri` and
   `tauri-build` left Cargo.toml. Better than before: on Linux the window is resized at its edges, a second start hands
   over what it was given before anything is opened, and the tray no longer asks a question while it holds what the main
   thread may need. `tests/framed_page.rs` holds that a page framed in the window gets no key.
6. **Packing and signing without Tauri's tool.** Written: `crates/mobius-sign` (the updater's signature, tried against
   Tauri's with a throwaway key both ways) and `scripts/pack.mjs` (macOS: app and disk image; Linux: `.deb` and
   `.tar.gz` in place of Tauri's `.deb` and AppImage, which no release ever had). `product.json` replaces Tauri's two
   configuration files, and `@tauri-apps/cli` left package.json.

Changes to release.yml, package.mjs and the CI files are shown to the Builder before they are joined. Launch tries step 5
on a PC as soon as it opens a window and loads a profile, however rough.

## What must not change

People have versions back to 0.1.37, and those decide how they update. A fresh install is acceptable to Andrew if it had
to be, but keeping these costs little and serves everyone who downloaded a public release:

- `latest.json` at the same address and in the same form; the signature by the **same key**, with the version in its comment.
- The installer is an `.exe` that understands `/P`, `/S`, `/UPDATE`, `/R` and `/ARGS`, installs for this person only, in
  the folder and under the uninstall entry there now.
- The program is called `mobius-shell.exe`, and `--quit`, `--hidden`, links and files as arguments work as now. An
  installer's `--quit` reaches a running copy of either kind, which is why the single-instance names stay.
- The identifier `app.mobius.shell`: the data folder, the saved passwords, the notices' name and the taskbar pin hang on it.
- Chromium's profile and the addresses the interface is served from (`http://tauri.localhost`, and `tauri://localhost` on
  macOS and Linux): what the interface keeps in its own storage belongs to that address. The name stays although Tauri goes.
- Quitting saves what is still being typed first, and always ends.
- `front.rs` keeps its rules for which window is in front.
- Every program in the installer is signed, and the hooks run.

## Rules while it is built

- `unsafe` only in `mobius-shell`. New libraries only under MIT, Apache, BSD, ISC, Zlib or MPL.
- No change to `apps/desktop` beyond `bridge/transport.ts`.
- A step that touches a system we cannot run here is type-checked for it, and what was not tried is written down.
  macOS has no window tests, so there the tray, menus and web view are only known to build.

## Risks

- **The window step** touches 40 or so places at once. The names our own `Window` and `App` offer stay close to Tauri's, so
  each place changes little and can be compared.
- **Locks.** Asking a window something from another thread waits for the main thread, as in Tauri. A main thread that
  waits for that other thread would hang; `hang_watch.rs` records it and the tests on Windows quit from every state.
- **macOS** runners are scarce, so its build may come back late.
