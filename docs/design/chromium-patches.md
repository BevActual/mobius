# Improving Chromium for Mobius

Andrew, 2026-12-19: "Would we be able to improve chromium for our uses?", then "Sure" to a shortlist. We build our own
CEF now ([scripts/build-cef.ps1](../../scripts/build-cef.ps1), four media patches in `scripts/cef-patches/`), so small
changes are possible. The rules: small, targeted changes, no fork, and never Blink's core or the sandbox, so the monthly
rebuild stays a rebuild and not a project.

## First: security updates

Shipping our own Chromium makes us responsible for its security fixes. Chromium ships them more often than monthly, and
some fix holes already being exploited. So before the improvements, the cadence: **a Chromium security release goes out
in Mobius within days** (target: 3 days for one already exploited, the next release otherwise). A rebuild takes 6 to 10
hours. Andrew, 2026-12-19: build on his PC for now (Launch runs it, at lower load than the -j32 that preceded a
bluescreen); a rented machine comes back to him before the wide launch. Every patch below has to rebase cleanly in that window, which is one more reason to keep them few.

Most of what we want doesn't need a patch at all. CEF already gives us a hook for it, or Chromium has a switch or a build
setting. Those cost nothing on each update. Real source patches come last and are kept to a handful.

**Cost per update** = the expected work when Chromium moves a version: *none* (a CEF API or a switch, which is stable),
*low* (a build setting, sometimes renamed), *medium* (a patch in code that changes now and then).

## The shortlist, best value first

| # | What | How | Size | Cost per update |
| --- | --- | --- | --- | --- |
| 1 | **Our own prompts and pop-ups** (permissions, downloads, page dialogs, file pickers, right-click menu, the "leave page?" ask) in Mobius's look | CEF handlers: permission (done, #1549), download (done: Mobius's Downloads list, Chromium's bubble off), page boxes (done: alert, confirm, prompt, Leave this page?, in the strip; `mobius_host::page_asks`), HTTP and proxy sign-in (done, in the strip: CEF's `disable-chrome-login-prompt` switch sends Chrome-style sign-in to GetAuthCredentials, so no Chromium patch), the right-click menu (done: Chromium's items in Mobius's menu, `mobius_host::page_menus`), file dialog stays the system's (Andrew, 2026-12-20) | 2–3 PRs, Rust + React, no Chromium change | none |
| 2 | **Privacy defaults**: no Google phone-home that isn't security | Switches: `--disable-domain-reliability`, `--no-pings`, `--disable-field-trial-config`, metrics off; build `use_official_google_api_keys=false`. **Kept**: Safe Browsing (malware and phishing lists) and the component updates that carry security data (certificate revocation lists, the Safe Browsing lists). Only components Mobius doesn't use are turned off one by one. Check with a packet capture on a fresh profile that what remains is only those | 1 PR + a check on the PC. **Done** (switches in `cef_prefs::PRIVATE_SWITCHES`, profile settings in `cef_prefs::QUIET_PREFS`: Translate, the online spelling service, link-doctor error pages, search suggestions, prefetch and URL-keyed data collection off; Safe Browsing standard). Mobius's own window has the same settings since 0.1.45, and asking Google what a form's fields are for is off everywhere (`cef_prefs::OFF_FEATURES`). `e2e/apps/browser/browser-privacy.spec.ts` lists every host a fresh profile contacts in 45 s and fails on anything but the page and the security hosts | none to low |
| 3 | **Ad and tracker blocking** (optional, off by default, per-site off switch) | CEF's request handler in Rust with Brave's `adblock-rust` engine (MPL-2.0) and EasyList/EasyPrivacy, updated like other downloads. Cosmetic hiding through a small injected stylesheet | 2 PRs. **First built** (`mobius_host::ad_block`, asked from `resource_request_handler`): requests from tabs, 7 µs each and about 10 MB with both lists; service workers' own requests are not asked about. **Second built** (`mobius_host::ad_hide`): the boxes adverts leave are hidden by a style sheet from Mobius's own script world, which is given only the names the page uses; not in frames | none |
| 4 | **A direct agent channel** for reading and acting on pages | CEF's in-process DevTools messages (`SendDevToolsMessage`, no debugging port open to other programs) plus its accessibility tree events, in place of today's CDP over a port. More reliable (no port, no connection drops) and safer | 2 PRs in mobius-shell. **Already in-process** (`SendDevToolsMessage` + a message observer, no port). Measured and cut 2026-12-19: each agent read made a new script world (3 calls in, and a world left behind per read); the world is now kept per document, so a read is 1 call. Times per method in `link_times.rs`; `e2e/apps/browser/browser-link.spec.ts` prints them | none |
| 5 | **Faster start, less memory**: strip what Mobius never uses | Build settings: no remoting, no background mode, no hangout services, no service discovery/mDNS, no supervised users, no spellcheck service download (we ship dictionaries), no Chrome sign-in or sync. Then measure start and idle memory on the PC against today's build | 1 PR to build-cef.ps1 + a PC measure | low |
| 6 | **Idle tabs rest** | Mostly Mobius's own job: tabs that rest are hidden (`WasHidden`) and, after a while, closed and reopened from their saved state (live tabs already keep state). Switches for background timer throttling. No patch | 1–2 PRs | none |
| 7 | **Clean fallback when hardware video decode fails** | When the GPU process is off or decode fails, H.264 drops to Windows' software decoder in place of showing a black frame. A small patch in `media/gpu/windows` next to our existing media patches | ~50–150 lines | medium |
| 8 | **Live's capture path**: lower latency pictures of a tab for the agent | CEF's off-screen frame callback for the tab being looked at (no screenshot round trip). Only if #4's pictures prove too slow | 1 PR | none |

## Not doing

- Anything in Blink's core (layout, style, the JavaScript engine) or the sandbox.
- Rebranding Chromium's own internal pages: Mobius hides them (no `chrome://` pages for the person).
- Our own codec work beyond Windows' decoders: licences (see [cef-window.md](cef-window.md)).

## Order

1, 2 and 4 first: they're visible to Andrew (nothing looks like Chrome, nothing phones home, the agent stops losing pages)
and need no Chromium change. Then 5 with a PC measure, 3 as a Settings option, 6, and 7 only if Launch sees black frames
on real machines. Each lands as its own PR; patches go in `scripts/cef-patches/` with a line in build-cef.ps1 saying why.

## Wanted in the next build of our own

- **Pages that hold the mouse** (pointer lock, for first person games in Play). Mobius's own windows are Alloy style, and
  there every request is refused with `UnknownError`. `WebContentsDelegate::RequestPointerLock` does that unless it is
  overridden, and CEF's Alloy host seems not to (read from the outside, not yet in its source). The patch would answer yes for
  Mobius's own pages only. Until then Play follows the free mouse.
- **A page's own background.** CEF calls `SetBackgroundVisible(false)` for Chrome style tabs, so a page that sets none shows
  the window behind it. `page_canvas.js` makes up for it; without that line it would not be needed.
