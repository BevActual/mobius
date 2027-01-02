# Browser: History in the tabs panel

The Browser round of 25 November 2026 (one app at a time). Browser's panel-look review (Spaces, Today clearing itself,
favourites, Ask about this page) and the second design pass (close × on hover, middle-click, Reader) were already in.
What every browser has and Mobius's did not show in the Browser itself is History: it was only in Settings. Chrome's
and Edge's History (Ctrl+H) and Safari's History sidebar are the references; Arc keeps its archive in the sidebar too.

## History

- **Where:** in the tabs panel, in place of the tabs, with the way back as its head ("‹ History"). Ctrl+H opens and
  closes it, as in Chrome and Edge; History is also first in the panel's ⋯. Escape clears the search, then goes back.
- **What:** a search (every word typed, in the title or the address), then the pages visited under Today, Yesterday
  and each earlier day by name, newest first. A page visited several times in a day is listed once, at its latest
  visit, with that time at the row's end.
- **Acting on a page:** a click goes there in the open tab, as Chrome and Safari do; a middle-click opens a new tab.
  Right-click: Open, Open in new tab, Copy address, Remove from history.
- **Clear history…** at the foot asks first and says what stays (tabs, bookmarks, Read later).
- **With history turned off** in Settings › Apps › Browser, the panel says so and where to turn it on.
- **Searching tabs** (Ctrl+Shift+A) also lists up to eight pages visited before under History, after Bookmarks,
  leaving out what is already open or bookmarked, as Arc's and Chrome's search do.

## Recently closed (round 2)

As Chrome's History › Recently closed and Arc's Archived Tabs (resources.arc.net, "Archived Tabs"): each web tab that
closes, by you or by Today clearing itself, is remembered (the last 25, on this computer). History opens with the ten
latest under **Recently closed**, above the days; one Today closed says "Cleared by Today" in place of its time. A click
opens it again in a new tab. Clear history forgets these too.

## A link to words on a page

A link to a page that is already open brings its tab forward, at the place the link names (`#prices`, or `#:~:text=` and
the words), without loading the page again (`placeIn`, `common/between/web-link.ts`). The same goes for an
answer's sources and a report's. Ctrl+click in Notes and Mail has the page ready at its place and stays in the app; in
Docs, where a plain press only places the caret, it goes to the page. Words the page no longer has leave it
where it opens. When Mobius writes a link whose place is a number of `browser.look`'s (a link that ends in `#29`), which is no
place on the page, the link is saved leading to the words it stands beside (`files/page_numbers.rs`).

## Copy the address (round 2)

Ctrl+Shift+C copies the page's address and says "Copied the link", as Arc's Copy URL (Cmd+Shift+C) does.

## Split view (round 2)

As Arc's Split View (resources.arc.net, "Split View"): two tabs side by side in the page panel. A tab's menu has
**Open in split view** (that tab beside the one showing) and, on a tab in the split, **End split view**; Ctrl+Shift+=
splits with the tab seen last and, again, ends it. Above each page sits its title (a click makes it the active tab,
the address bar's) and an End split button that keeps that page. The divider drags, moves 5% with the arrow keys and
goes back to half on a double click; the share is kept across restarts. Both rows show "split" in the tabs panel. The
split ends when either page closes or a tab outside it is chosen. The shell places both native pages
(`browser.showBeside`, `surface.setBesideBounds`).

## Folders of pinned tabs (round 2)

As Arc's Folders (resources.arc.net, "Folders"): pinned tabs can be kept in folders, per space. A tab's menu has
**New folder with tab** (named in place), **Add to <folder>** and **Remove from folder**; Tabs options has **New
folder**. A tab put in a folder is pinned, and unpinning one takes it out. A folder opens and closes in place with its
count beside the name; closed, it still shows the tab you are on, as Arc's does. Folders come back after a restart: each folder tab's address is kept, since the shell restores pinned tabs with new ids. Right-click a folder to rename or
delete it; deleting keeps its tabs pinned. A search shows the tabs without folders.

## Page zoom (round 2)

As Chrome's zoom (support.google.com/chrome, "Change text, image & video sizes"): Ctrl+= and Ctrl+- step through
Chrome's levels (25% to 500%), Ctrl+0 goes back to 100%, and each says the new size. The size is kept per site, so the
site opens at it in every tab and after a restart. Away from 100% the address field shows it; a click resets it. The
shell sets and keeps each tab's zoom (`browser.setZoom`); a zoom the page reports itself becomes the site's.

## Tab sound (round 2)

As Chrome's and Arc's speaker: a tab playing sound shows a speaker in its row, and a muted tab a crossed one; a click
on it (its own button, first of the row's buttons and shown at rest too) mutes or unmutes the tab, and the tab's menu has **Mute tab** / **Unmute tab** (`browser.mute`). Only WebView2
reports sound playing; on Chromium the speaker shows once a tab is muted.

## Air Traffic Control (round 3)

As Arc's Air Traffic Control (resources.arc.net, "Air Traffic Control"): a site can be set to open in a space. With
two or more spaces, a web tab's menu has **Always open <site> in <space>** (its own space), or **Stop opening …**
once set. From then on a tab that opens already on that site (a link from Mail, another app or a page) goes to that
space, and the space shows; a site's subdomains follow it. Tabs already placed are never moved, and a new tab you type
into stays where you are. **Tabs options** lists each route, ticked; choosing one stops it. Deleting a space drops its
routes.

## Peek (round 3)

As Arc's Peek (resources.arc.net, "Peek"): a link that leaves a pinned tab's site (once the tab has loaded, so sign-in
redirects stay put) or a Shift+click on any link opens in a card over the page panel, not a new tab. The card shows
the page's title and site, **Open as tab** (keeps it as a tab beside the active one, without reloading) and Close.
Escape, Close or a click outside closes it. Only the peek page is drawn while it is open, so the pages under it show
as a dimmed picture taken just before. The shell routes the links and places the page (`browser.peek`,
`browser.keepPeek`, `surface.setPeekBounds`).

Peeks are on Windows: with the system web views of macOS and Linux, a pinned tab's links open in the tab and Shift+click
opens a new tab.

## Camera, microphone and more (2026-12-16)

A page that asks to use the camera, microphone, screen, location or notifications waits for the person, as in Chrome, so web calls work. The prompt sits in the strip, because the page is drawn above the window: "meet.example.com wants to use your camera and microphone", with three answers.

- **Allow on every visit.** The choice is kept for the site in `site-permissions.json`. Settings › Apps › Browser › Sites lists the sites with a kept choice, and Forget makes a site ask again.
- **Allow this time.** The site may use it while the tab stays on that site. Leaving the site or closing the tab takes it back. Chromium keeps every grant it is given, so the engine sets the grant back to asking.
- **Don't allow.** Refuses this once.

The host decides (`crates/mobius-browser/src/site_permissions.rs`). The Chromium engine (`cef_engine.rs`, `TabPermissions`) asks the host and passes on its answer. Anything else a page asks for is still refused without asking (MIDI, the clipboard, background sync and the rest). The system web view (macOS and Linux) still refuses everything.

## Tabs that rest (2026-12-23)

As Chrome's Memory Saver and Edge's sleeping tabs (whose two hours this uses): a page out of sight for two hours is closed and its tab stays, with a gray icon. Shown or read again, the page is loaded at its address and scrolled to where it was. This is on by default; Settings › Apps › Browser › Rest idle tabs turns it off.

- **What never rests:** the page in sight, beside it or in a peek; pinned and private tabs; pages loading or making sound; pages Mobius is reading or has worked on; pages typed into; pages allowed the camera, microphone or notifications; pages that ask before they are left; pages served by this computer; every page while a file downloads. A page that does not answer is left alone too.
- **Back and Forward** lead where they did. Chromium's own history goes with the page, so the tab keeps the addresses (`Trail`), and a step to one of them loads the page anew.
- **The tab keeps its id, address and title,** and listing the tabs does not wake it. Coming back is not a new visit in History.
- **What is lost:** what a page kept only in its scripts, such as a filter chosen by click.

The rules are in `crates/mobius-browser/src/rest.rs`; the page is let go and made in `cef_engine.rs` (`rest`, `trail`). The system web view (macOS and Linux) does not rest pages.

## Later

- Separate sign-ins per space.
