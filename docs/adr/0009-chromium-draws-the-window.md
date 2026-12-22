# ADR 0009: Chromium draws Mobius's own window

Status: accepted (2026-12-19). Changes points 1 and 4 of [ADR 0007](0007-tauri-shell-and-rust-apps.md): the system web
view is now the fallback for Mobius's window on Windows, and Tauri is to be left.

## Context

ADR 0007 used Chromium (CEF) for web pages and the system web view for everything else. On Windows that meant two web
engines in one program. Measured side by side, Chromium drew the window with less memory and fewer processes and at much
the same speed ([the numbers](../design/cef-window.md#measured-18-december-2026)).

## Decision

1. **Chromium draws every Mobius window on Windows**, by default. Web pages keep a Chromium profile of their own.
2. **WebView2 stays as the fallback** for now. Settings › General › Window engine chooses it, and Mobius falls back to
   it when Chromium can't start (`crates/mobius-shell/src/ui_engine.rs`). No end date is set.
3. **We build CEF ourselves** ([build-cef.ps1](../../scripts/build-cef.ps1)), with [small patches](../design/chromium-patches.md)
   and no fork.
4. **Tauri goes later**, once Chromium has drawn the window for a release or two without trouble. Mobius then has a thin
   shell of its own ([the plan](../design/tauri-exit.md)).

## Consequences

- One engine to test and fix on Windows once the fallback goes. Until then both must work.
- Chromium's security updates are ours to ship.
- macOS and Linux still use Tauri and the system web view.
