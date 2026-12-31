# ADR 0009: Chromium draws Mobius's own window

Status: accepted (2026-12-19), point 2 replaced on 2026-12-22. Changes points 1 and 4 of
[ADR 0007](0007-tauri-shell-and-rust-apps.md): Chromium is Mobius's only engine on Windows, and Tauri is to be left.

## Context

ADR 0007 used Chromium (CEF) for web pages and the system web view for everything else. On Windows that meant two web
engines in one program. Measured side by side, Chromium drew the window with less memory and fewer processes and at much
the same speed ([the numbers](../design/cef-window.md#measured-18-december-2026)).

## Decision

1. **Chromium draws every Mobius window on Windows**, by default. Web pages keep a Chromium profile of their own.
2. **There is no other engine on Windows.** WebView2 stayed as a fallback, chosen in Settings or by itself after failed
   starts, up to 0.1.44; Andrew chose on 2026-12-22 to remove it in the next release. When Chromium can't start, a Windows
   message says so and offers a newer Mobius if there is one, another try, or to quit
   (`crates/mobius-shell/src/chromium_start.rs`).
3. **We build CEF ourselves** ([build-cef.ps1](../../scripts/build-cef.ps1)), with [small patches](../design/chromium-patches.md)
   and no fork.
4. **Tauri goes later**, once Chromium has drawn the window for a release or two without trouble. Mobius then has a thin
   shell of its own ([the plan](../design/tauri-exit.md)).

## Consequences

- One engine to test and fix on Windows.
- A computer where Chromium can't start can't open Mobius. The message is how such a computer gets a repaired version.
- Moving from WebView2 keeps the open tabs, layout and pane widths (`view-state-carry.ts`). Sites signed in to while the
  Browser's own tabs were on WebView2 (Chromium could not start there) ask to sign in again.
- Chromium's security updates are ours to ship.
- macOS and Linux still use the system web view. Tauri went from every system at the end of December 2026.
