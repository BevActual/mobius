# Leaving Tauri: Mobius's own thin shell

Andrew, 2026-12-19: "Should we switch off tauri at that point?" … "Sure" to planning it now and building it once
Chromium has drawn Mobius's window by default, without trouble, for a release or two.

## Why

Once Chromium (CEF) draws the window ([cef-window.md](cef-window.md), [ui_engine.rs](../../crates/mobius-shell/src/ui_engine.rs)),
Tauri no longer draws anything on Windows. It still holds the windows, the tray, the menus, global shortcuts,
notifications, dialogs, the updater and single instance. That is a large framework kept for small jobs, and it gets in
the way in three places:

- **Two web engines in one program.** Tauri brings WebView2 (wry) along even when no window uses it. Dropping it removes
  a runtime, its processes and its update cycle from every install.
- **Our window, our rules.** Live's own windows (bar, resting mark, open card), click-through areas, no-focus windows and
  full-screen hiding all fight Tauri's window model (`focusable(false)`, `always_on_top`, plus raw Win32 underneath).
- **One bridge.** The page talks to Rust over `/__ipc/` on CEF already (transport.ts, ui_ipc.rs). Under Tauri the same
  calls go through `invoke`. Two paths mean two kinds of bugs.

## What Tauri does for us today

| Job | Tauri piece | Replacement |
| --- | --- | --- |
| Windows (main, work windows, Little Mobius, launcher, Live bar) | `WebviewWindowBuilder`, window events | `winit` (Apache/MIT) windows hosting CEF browsers, our own event loop |
| Page ↔ Rust calls and events | `invoke`, `emit_to`, `listen` | `/__ipc/` on the `mobius://` scheme and `window.__mobiusEmit` (built: PR 1653) |
| Serving the interface | asset protocol, `generate_context` | `UiIpc::asset` from files embedded with `include_dir` |
| Tray | `tauri::tray`, `tauri::menu` | `tray-icon` + `muda` (MIT/Apache, the crates Tauri itself uses) |
| App menus (macOS bar) | `tauri::menu` | `muda` |
| Global shortcuts | `tauri-plugin-global-shortcut` | `global-hotkey` (the crate under that plugin) |
| Notifications | `tauri-plugin-notification` | Windows toasts through `windows` (we already draw our own toast window, toast.rs) |
| Open/save dialogs | `tauri-plugin-dialog` | `rfd` (MIT) |
| Single instance + deep links | `tauri-plugin-single-instance` | a named mutex and pipe on Windows, a lock file and socket elsewhere |
| Updates | `tauri-plugin-updater` reading `latest.json` | our own: same `latest.json`, same minisign key, same NSIS installer run |
| Installer and signing | Tauri bundler (NSIS) | keep NSIS with our `.nsi` script (scripts/package.mjs already stages the files) and the same signing |
| Async runtime | `tauri::async_runtime` | `tokio`, which it already is underneath |

All of these are crates Tauri is built on, so the swap is mostly a change of glue, not of behaviour.

## Order

Each step ships on its own, behind the switch, with Tauri still able to start Mobius until the last one.

1. **Bridge only through `/__ipc/`.** Under CEF the page already uses it. Make every remaining `invoke`-only call (film
   parts, raw bytes) go through `UiIpc`, and delete the duplicate under CEF. Test: the full e2e suite on CEF.
2. **Our own windows.** A `shell::window` module on `winit` that hosts a CEF browser, with what the windows need: size and
   place kept, no-focus and click-through windows, always on top, drag areas, resize edges, Windows 11 snap layouts. Live's
   bar and the launcher move first (small and self-contained), then work windows, then the main window.
3. **Tray, menus, shortcuts, dialogs, notifications** on the crates above, one PR each.
4. **Single instance and deep links** (`mobius://` from the browser, files opened from Explorer).
5. **Updater.** Read the same `latest.json`, check the same signature, run the NSIS installer the same way, so a Tauri
   build updates to the new one and on from there. Launch tests updating 0.1.N → 0.1.N+1 on the PC before this ships.
6. **Installer.** NSIS script of our own (shortcuts, uninstall, per-user install, the WebView2 bootstrapper removed),
   signed the same way. Remove `tauri`, `tauri-build` and the plugins from Cargo.toml.

## What stays the same for the person

The installer, the install folder, the data folder, signing, the updater's feed and key. Settings, tabs and layout
(they live in the data folder and in Chromium's storage, which doesn't change). The only visible change should be a
smaller download and fewer processes.

## macOS and Linux

They still draw with WKWebView and WebKitGTK under Tauri. They stay on Tauri until CEF draws there too (CEF builds for
both exist; the glue, signing and notarisation don't yet). The thin shell is written so those can follow, but leaving
Tauri on Windows doesn't wait for them.

## When

After Chromium has been the default on Windows for a release or two with no fallback reports (Settings › General ›
Window engine shows when it fell back). Step 1 can start sooner, because it only removes a duplicate path.

## Risks

- **Window edge cases** that Tauri handles for us: DPI changes between monitors, snap layouts, minimise/restore, the
  title bar's double-click. Each gets an e2e test before the main window moves.
- **Updating across the change.** The first thin-shell release must be installable by the Tauri updater. Step 5 keeps
  the same feed format and installer arguments for exactly that.
- **Accessibility.** The screen reader reads the page through Chromium either way, and winit's window doesn't change it.
  Launch checks with Narrator before the main window moves.
