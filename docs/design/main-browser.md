# Mobius as your main browser

Andrew, 2026-12-19 07:04 UTC (Launch thread card): "My main browser too". Mobius should be able to replace Chrome, not
only hold web tabs beside its apps. Browser features move up the list, and some app work waits. This round makes the
switch from Chrome painless and then keeps it that way.

What we have: Chromium tabs (our own build, so MP4 plays), extensions from the Web Store (Bitwarden, 1Password) with
native messaging, history in the tabs panel, bookmarks, downloads, recently closed, split view, peek, pinned folders,
zoom, site permissions, "Open in your usual browser", and a Passwords app.

## What stops someone switching today, best first

| # | Piece | What it means | Size |
| --- | --- | --- | --- |
| 1 | **Set as default browser** | The installer registers Mobius as a browser (http, https, .html, .pdf). Settings › Apps › Browser has "Make Mobius your default browser", which opens Windows' Default apps page at Mobius (Windows only lets the person confirm it there). Links from other programs open as a new tab in the Mobius window that's in front, without a new window | 2 PRs |
| 2 | **Bring everything over from Chrome** (also Edge, Brave) | One "Import from Chrome" step, which can be run again: **bookmarks** (and the bookmarks bar), **history**, **open tabs and pinned tabs**, **search engine and start pages**, and a list of **extensions** to re-add in one click each. **Passwords** come through Chrome's own export file into the Passwords app (Chrome locks its saved passwords to Chrome itself, so a file is the only fair way), and the file is deleted after. **Sign-ins (cookies) can't move**: Chrome locks those too, so the import says which sites need signing in again | 3 PRs |
| 3 | **Passwords and autofill in pages** | Mobius's Passwords app offers to save and fill sign-ins in pages (or leaves it to Bitwarden or 1Password when one is added). Chromium's own password manager is turned off so there aren't two. Addresses and payment autofill: Chromium's own, with a switch in Settings | 2 PRs |
| 4 | **History and bookmarks you can manage** | A full History page (search, by day, remove a range, clear browsing data) and a bookmarks manager (folders, drag, the bookmarks bar on or off), with Chrome's keys: Ctrl+H, Ctrl+Shift+O, Ctrl+D, Ctrl+Shift+B, Ctrl+Shift+Delete | 2 PRs |
| 5 | **Settings parity** | Settings › Apps › Browser covers what people change in Chrome: search engine (and adding one), on start (new tab, continue where you left off, set pages), downloads folder and "ask where to save", cookies (block third-party), HTTPS-only, default zoom and fonts, languages and spellcheck, clear on exit. Site settings exist (#1549). **First PR (2026-12-19):** Browser › Privacy (block third-party cookies, always https, clear on exit, Clear browsing data), › Downloads (folder, ask where to save), › General (page zoom, spelling and languages); `mobius_host::browser_settings`, written into Chromium's profile before start (`cef_settings.rs`) and set while it runs. Left: search engine, on start, fonts | 2 PRs |
| 6 | **Private windows** | Ctrl+Shift+N: a window whose tabs keep nothing (an in-memory Chromium profile), clearly marked | Built as private tabs in the Browser (its pages live in the main window): one in-memory request context shared by the private tabs and let go with the last one; no history, reopen or kept session; a mask in the row and a Private chip by the address; links they open stay private; bookmarks, favourites and pinned pages off. e2e/apps/browser/browser-private.spec.ts |
| 7 | **Profiles** | Mobius profiles already keep separate data. Each becomes a browser profile too (own sign-ins and extensions) with a quick switcher and a window per profile, as Chrome does | 1–2 PRs |
| 8 | **Sync between computers** | Bookmarks, history, open tabs, passwords (end-to-end encrypted) and browser settings through the person's Mobius server; phone and web later. **Built:** bookmarks, history and open tabs ride the sync round through the workspace's `browser` folder (browser_sync.rs: only what changed here since the last round is written, so another computer's page is never taken for one removed here); History shows "On <computer>" with its open tabs. **Passwords:** a vault's "Sync with your other computers" moves its KeePass file into the workspace's `passwords` folder (sealed by its own main password as well as by sync); other computers list it by themselves and open it with the same password. A file changed elsewhere is merged with KeePass's own merge (by entry, newest change winning) rather than refused, and the copy sync keeps when two computers saved at once (`Home (2).kdbx`) is merged in and removed. Next: settings | 3+ PRs, after the server's device sync |
| 9 | **Security updates within days** | Chromium security releases ship in Mobius quickly ([chromium-patches.md](chromium-patches.md)): rebuilds on Andrew's PC for now | ongoing |

Small things checked on the way (each a line on Launch's list, fixed where missing): print and print preview, the PDF
viewer, picture-in-picture, F12 developer tools, tab search, reopen closed window, spellcheck, find, page translate
(Mobius can translate a page itself where Google's service is off).

## Built so far

- 1: Make Mobius your default browser, and links from other programs open as tabs (#1667).
- 2: bookmarks and history (#1668), the extensions list with their store pages and how passwords come over (#1670),
  then the **search engine** (one of Mobius's own when it is the same site, else kept as the person's own engine),
  **site searches** with a keyword as launcher quicklinks, and **open tabs** (pinned ones pinned, read from the
  session file) in Settings › Apps › Browser › Bookmarks › Bring over.
- 7 (first part): each Mobius profile already keeps its own Chromium data (sign-ins, extensions, site settings in
  `<profile>/chromium`). A switcher at the top of the open-work list (the profile's initial, shown once there are
  two) switches profile, as Chrome's does; Mobius starts again with it. Next: two profiles open at once, each in its
  own window, which needs one Mobius per profile (single instance, tray and keys per profile).
- Words typed in the address bar search the web with that engine, as other browsers do. Settings › Launcher ›
  Fallbacks › Words in the address bar can send them to Mobius instead.
- 4: bookmarks keep **folders** (a path, "Bookmarks bar/Work"; Chrome's folders and order come over with them) and
  sync with them. The **bookmarks bar** under the address shows the Bookmarks bar folder (its folders as menus, then its
  pages, dragged to reorder); Ctrl+Shift+B shows or hides it, and it shows by itself once it holds something. The
  **bookmarks manager** (Ctrl+Shift+O, Settings › Apps › Browser › Bookmarks) lists pages by folder: move, rename, remove,
  new folder, rename or delete a folder.

## Known gaps, said plainly

- **Netflix, Disney+ and other DRM video** need Widevine, which Google licenses only to signed browsers. Getting that
  signing is a business step (Andrew's call), not code. Until then those sites use "Open in your usual browser".
- **Chrome sign-in and Google sync** aren't available to other browsers. Mobius's own sync (8) replaces them.

## Order

1 and 2 first, because switching starts there. Then 3 and 4, which are daily use. Then 5 and 6, then 7, and 8 once the
server's device sync is in. Launch tries each piece on Andrew's PC as it lands, importing from his real Chrome only with
his OK.
