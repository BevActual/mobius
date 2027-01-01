# Work tabs

> History: the row of tabs and the list of open work are gone (31 December 2026). What still holds is in [What is open](../design/work-tabs.md).

Status: on unless turned off (**View › Show Work Tabs**). Decided 2026-12-14: the tabs go in a row of their own above
the title row. The other arrangement tried (tabs in the title row, with File and the app's tabs sent down beside the
tools) was dropped: it cost the tool row about 330 px in Docs and lost the grey status line.

The [Desk](../design/desk.md) is being built to take this over. It is off, and until it is on for everyone this page stands.

## The idea

People move between pieces of work (a budget, an inbox, a draft), not between apps. Work tabs give each thing open a
tab, across every app, as a browser gives each page one. The launcher (Ctrl+K, the Go button at the start of the row,
or the + after the tabs) is where anything is opened from; a tab is the way back to it.

## The row

Three rows, from the top:

1. **Work tabs** (34 px): the Go button, the tabs, +, and the window's buttons. It is the window's top edge, so its
   empty part drags the window.
2. **App tabs**: File and the app's tabs (Home, Insert…), with the grey status line (Saved, 12 unread) at the end.
   The title is not shown here: the tab says it. It is still in the page for screen readers.
3. **Tools.**

The cost is 34 px of height: about a twentieth of the work area on a 768 px laptop screen.

Pictures: `/mnt/project-files/screens/shell/work-tabs/` (`work-tabs-own-row.png`, `work-tabs-menu.png`,
`work-tabs-pinned.png`, `work-tabs-narrow.png`, `work-tabs-mobius-mark.png`, `work-tabs-off.png`).

## How a tab behaves

- The app showing has a tab. Moving about inside an app (another document from its list) stays in that tab, and the
  tab takes the new name.
- A thing opened as itself (from the launcher, Search, a link, Mobius) gets a tab of its own, beside the one showing.
  Opened again, its tab comes forward; a second one is not made. The same holds when it is chosen from the app's own
  list while another tab shows: a thing that has a tab shows in that tab.
- **A tab goes back to its thing.** Home (a chat), Docs, Notes, Slides, Sheets, Design, Board, Publish and a Tasks
  list say what they show, so the tab reopens that document, not whatever the app shows by then. Other apps' tabs go
  back to the app as it stands, unless the tab was made by opening one thing.
- **A tab keeps your place.** Docs, Notes and Sheets show a document as it was left: how far down it was, and the
  words or cells chosen (`doc-places.ts`, kept while Mobius is open, for the last 200 documents). This holds however
  the document is opened again, not only by its tab.
- **A page in the Browser is a tab.** Each page open has a work tab, under the page's name and icon (`withPages`
  in `work-tabs.ts`). Its tab goes to the Browser at that page; closing the tab closes the page. The Browser's panel
  still lists its pages, with its spaces, pins and bookmarks.
- Click a tab to go to it. × or a middle click closes it. Closing the tab showing shows the next along. Closing the
  last one leaves Home.
- **+** is a new tab at Home: what was open lately, what waits, and Mobius to ask.
- **Keys.** Ctrl+Tab goes to the next tab and Ctrl+Shift+Tab to the one before, round the ends. The close key (Ctrl+W
  unless changed in Settings) closes the tab showing, and Ctrl+Shift+T opens the tab closed last again (the last ten
  are kept while Mobius is open). Ctrl+Tab goes along the row in the Browser too, since its pages are in it; there
  the close key closes the page and Ctrl+Shift+T reopens the page closed last, which is the same thing. With the
  keyboard on the row: arrows move along, Alt+arrow carries the tab, Delete closes it.
- **Drag** a tab along the row to put it elsewhere.
- **Right-click** a tab: Close, Pin, Close other tabs, Close tabs to the right, Move to the start, Move to the end,
  Reopen closed tab.
- **Pinned** tabs sit at the start of the row as icons, have no ×, and stay when the others are closed.
- **Only looked at.** An app for documents (Docs, Sheets, Design, CAD…) that was opened and left with nothing open in it
  loses its tab, unless it is pinned or in a space (`withoutLookedAt`).
- **A full row.** Tabs narrow, then show only their icons; the one showing keeps its name. None is pushed off the row.
- **Mobius.** The tab of a document Mobius changed wears its dashed edge and a dot until Keep or Discard: moving
  while it works there, still when the changes wait. Other tabs of that app are not marked. When Mobius is in an app
  and no tab is known to be the document (Mail, Calendar), that app's tabs carry the dot alone
  (`marksOf` in `work-tabs.ts`).
- **Kept.** The tabs, their order and their pins are there the next time Mobius opens (`localStorage`,
  `mobius.work.tabs`). None goes by itself to make room. A page has one pin: pinned in the Browser or in the open work, it is pinned in both.

Rules in `apps/desktop/src/window/work-tabs.ts`; the row in `ui/AppFrame.tsx` (`WorkTabs`); the switch in
`ui/toolbarTabs.ts` (`BarPrefs.work`); what each app says it shows in `window/useWorkTabs.tsx` (`workRef`).

## Tabs on the left

**View › Tabs: Top, Left, Off.** Left is how Mobius starts (decided 2026-12-15): spaces, the things a space holds
and whole names only exist in the list, so the list is the usual place and the row at the top is the choice for
someone who wants the width back. A choice of Top is kept (`loadBar` in `ui/toolbarTabs.ts` reads Left unless Top
was stored). With Left, there is no row at the top (the bar is two rows, with its title, as it was) and the tabs are
a list down the left side, one to a line with its whole name.

- A button at the title row's start, after the Go button, shows and hides the list, as Mobius's button does at the
  right. Ctrl+Shift+, does the same (as vertical tabs in Edge; Ctrl+Shift+\ is split view's).
- **One column, never a third.** The list sits at the head of the app's own left dock, with the app's library
  (Documents, Albums, Lists) under it: open work on top, where to find the next thing below. The dock hands the shell
  the place to draw it (`WorkSideContext` in `ui/PanelLayout.tsx`). It takes at most 45% of the column's height and
  scrolls beyond that. When the app has no left panel showing, the list has a column of its own.
- Everything a tab does in the row it does in the list: click, ×, middle click, drag (up and down), the menu, pins
  (marked with a dot, kept first), Mobius's mark, New tab at the foot. Up and Down move along it.
- Ctrl+Tab works with the list hidden.

**One left panel** (Andrew, 22 December 2026). The open work and the app's own list read as one panel: they sit on the
window's frame with one line between them, in the same row size and colour, and the work beside them is the only card.
Opening Settings, the list moves into the column of Settings' sections at once, even while the app's own column is still
sliding away (`sideSlots` in `ui/AppFrame.tsx`: the newest place has the list).

Against the row: names are whole at any count and the 34 px row is given back, but the app's own list has less
height.

Pictures: `work-tabs-left.png`, `work-tabs-left-hidden.png`.

### By project

At the left the tabs are listed by project: those under no project first, then each project's tabs under its name. A
project's name shows only while it has a tab. The row along the top is not grouped.

A tab is under a project when the project already holds the thing: a conversation that is one of its threads, its
Tasks list, or a Browser page at one of its links (`projectOf` in work-tabs.ts). A project does not hold documents,
so a document is under a project only when it is put there, from the tab's menu (**In (project)**, a tick when it
is; choosing it again takes it out). That choice is kept with the tab and goes when the tab is closed.

Within the list a tab is dragged only among its own group; its menu changes its project.

Open question for the product, not settled here: whether a project should hold documents itself, so that a document
opened later is under its project without being put there again.

## What it does not do yet

- **An app still shows one document at a time.** In Docs and Notes a document left for another keeps its editor state
  (`KeptStates` in `editor-load.ts`, the last 12), so its tab brings back its undo history and selection as well as
  its place; it is read again only if its text changed meanwhile (Mobius, a sync). Sheets and Slides keep each
  sheet's and deck's undo and redo the same way (`KeptSteps` in `kept-steps.ts`, the last 24): they go only when the
  sheet or deck comes back changed by something other than the app's own writes. The editors that write their whole
  file on each change (Board, Design, CAD, Scene, Motion, Publish, Rooms, Forms, Cards, Notebook, Type) keep theirs by
  app and file in `useUndo`, stamped by the file's text: the steps come back with the file unless it changed meanwhile.
  Canvas, Photo, Video, Music and Code keep their own histories, which still start over.
- Slides, Design and the other apps do not keep your place yet; only Docs, Notes and Sheets do.
- The Projects app's own tab is not listed under the project it shows.
- Pages from every Browser space are in the row, not only the space showing.
- Not checked: Ctrl+Tab while a web page itself has the keyboard.
- Split view keeps its two panes; the tabs follow the pane in front.


## Work windows

What follows is for every app but Docs and Notes, whose documents open alone (the next section).

Open in new window, on a tab's menu, takes the tab out into a Mobius window of its own (`window.mobius.windows.open`,
`crates/mobius-shell/src/work_window.rs`). The tab goes from the row it came from. The new window is the same
interface, told before its page runs which window it is (`__MOBIUS_WORK_WINDOW__`, `work-<n>`) and what to open, and
it shares the core, the data and every change event with the main window. Its own work tabs last while it is open and
are not kept for next time. Its title-row buttons move and close only itself.

The main window keeps what there is one of. The tray, the menu bar, the launcher's choices and the tray's
conversations go to it, and quitting waits only for its save. The Browser's pages are drawn in the main window, so a
work window never moves them. Closing the main window for good (Quit) closes the work windows too.

A tab can also be pulled out. Held and pulled more than 32 px clear of the row, above or below, it lifts; let go
there and it opens in its own window, as Open in new window does. Brought back to the row before letting go, it
stays, and sideways it still only changes place. In the list at the left it is the other way round: up and down
changes place, and sideways clear of the list pulls it out. The window opens where the shell puts it, not under the pointer.

Not yet: the Browser's pages in a work window.

### A document in its own window

A document from Docs or a page from Notes opens alone (`ALONE_APPS` in `work-window.ts`): the window has the document,
its bar and nothing else, with no left side and no open work. The ways out are Open in new window on its tab's menu and under the
document's name (after Duplicate, with the icon the mark repeats), and pulling its tab out.

- **One place at a time.** Its icon stays in the main window with a small mark, and its list says Own window
  (`WorkItem.away` holds the window's name), and the document is put away there. Its icon, its row in the app's list, and anything else that opens it
  bring its window forward. The app shows its next open document, or the window goes to the next tab, or Home.
- **It follows.** The window tells the main one what it shows (`windows.shows`), so a new name or another document
  opened in its place is on the icon too.
- **Back.** Closing the window puts the document's tab back as an ordinary one. Move to main window, under its name,
  does that and shows it. The window writes what is still being typed before it goes; the shell waits at most 1.5
  seconds for that (`look_after` in `work_window.rs`).
- **Nothing else opens there.** Another app, or a thing from another app, opens in the main window, which comes forward.
- **Size and place** are kept for each app (`window-docs.json`, `window-notes.json`); a second window of the same app
  opens a little further down and right.
- **Said once.** Reminders, a meeting's start, the morning brief and the tray are the main window's alone.

Closing the document's tab closes its window too. After a restart the document is an ordinary tab.

## One space at a time

The first step of [spaces](../design/spaces.md). With the tabs at the left and at least one project, the list has the space
it shows at its head: **Everything**, or a project's name. The name opens the list of spaces.

- **Everything** is the list as above: every tab, each project's under its name.
- **A space** lists its own tabs, the pinned tabs that are under no space (those are yours everywhere), and the tab
  on screen even when it is from outside. A tab from outside is written in grey italics and the list offers
  "Add to <space>" under it; when another tab is chosen it leaves the list, and is still in Everything.
- A tab opened while a space shows is the space's (`joined`). What was open before the space was chosen stays where
  it was, and a tab another project already holds stays that project's.
- Choosing a space goes to the tab it showed last, else its first tab; a space with no tab changes nothing on screen.
- Ctrl+Tab steps among the tabs the list shows.
- The space is kept between one opening of Mobius and the next (`mobius.work.space`). A space whose project is
  deleted is Everything again.

The row along the top has no switcher and always shows every tab; whether it gets one is open. The rules are
`inSpace`, `joined` and `spaceTab` in `work-tabs.ts`. It is the tab that belongs to the space here; the thing itself
belonging (so that it is the space's when its tab is closed) is the next step.

## A space holds things

The second step of [spaces](../design/spaces.md). A project keeps a list of things by reference (`items` in `projects.json`:
the app, the reference that opens the thing as the launcher's Recent keeps it, and its name). Nothing moves on
disk, and a thing can be in several spaces.

- "Add to <space>" under the list, or "In <space>" in a tab's menu, puts the tab in the space and has the space keep
  its thing: a document, note, sheet, deck, design and so on. A Browser page is kept as one of the project's links.
  A conversation and an app's own tab (Mail, Calendar) have no thing to keep, so only the tab is placed.
- A tab whose thing a space holds is that space's without being placed, in every space that holds it.
- With a space showing, its things that have no tab open are listed under the tabs ("Also in <space>"), quieter. A
  click opens one in a tab; its menu removes it from the space. The thing itself is never touched.
- Taking a tab out of its space ("In <space>" again) also takes its thing out.

A thing opened in a tab of the space is held by it from then on, as if added (since 2026-12-15, after the first try on
a real PC: a document opened in the space and closed again was gone from it, which read as losing it). Taking it out
of the space's list in its app ("Remove from <space>") takes its tab out of the space too.

Not yet: a kept thing's name does not follow a rename, and one that was deleted stays listed until it is removed.
Home for a space (the next step) is where a space's things get a proper page.

## Home in a space

The third step of [spaces](../design/spaces.md). While a space is the one showing, Home (a new tab) has the space first: its
name, one line on its goal when it has one ("In progress · due Jan 12"), then what it holds (a click opens it), its
threads with Mobius, newest first, and its links. An empty space says how things get into it. "Show everything"
leaves the space, on Home and in the list. The rest of Home (Inbox, In your apps, Continue) is not narrowed yet.
The rows come from `spaceOnHome` in `projects-view.ts`.

## Mobius in a space

The fourth step of [spaces](../design/spaces.md). A chat with Mobius begun on Home while a space shows becomes that space's
thread with its first message: the project's rules (Ask first, Propose, Act, by app) and its memory page are then
the ones Mobius works by, as for a thread started from the Projects app. Before anything is sent the message box
reads "Message Mobius in <space>", and "Show everything" on Home is the way to ask outside the space.

A new chat asked beside the work joins the same way (decided 2026-12-15): with a document, a sheet or a list of the
space on screen, the first message makes the chat the space's thread. The message box keeps what it suggests asking
about and adds the space ("Ask about this document, in <space>"). Beside a tab from outside the space (the one the
list offers to add) the chat stays nobody's: that work is not the space's, so the space's rules do not reach it.
Adding the tab to the space first is the way to ask about it in the space. In Settings a chat never joins.

A chat that is already going and one with another agent stay as they are.

Before that first message the Permission control in the message box shows it too: the space's rule for the app the
chat starts in ("Auto · from <space>"), or the usual permission with "<space> rules" where the space has no rule
for that app. Its tip lists the space's rules, and it is in Mobius's colour when any of them is Auto. Choosing
another permission there changes the one setting for every chat, as it always has: it is not a setting of this
chat. The space's rules are counted beside it (an Ask in either holds, an allow in either allows), so one chat
cannot switch its space's rules off; leaving the space ("Show everything") before starting the chat is the way.

## An app's list in a space

The fifth step of [spaces](../design/spaces.md), for Docs and Notes. While a space shows, the app's own list has "Only
<space>" under Search. One click lists only the documents (or notes) the space holds, under the space's name, and
the × there shows everything again. The choice is one for every list and is kept (`mobius.space.only`). Search
always looks everywhere. A document's menu in the list has "Add to <space>" or "Remove from <space>", so a thing
joins a space without being opened. Sheets, Slides and the other apps' lists follow the same way.

## A space's goal in Tasks

The sixth step of [spaces](../design/spaces.md), first half. A Tasks list that belongs to a project has the project's goal at
its head: its status, its target day (red once it has passed), how many of the list's tasks are done, and its
milestones, each ticked there when it is reached. "Add milestone" adds one. These are the same values the Projects
app's page shows, so both can be used until that app is retired. A list that is no project's is unchanged.
Not moved yet: the timeline across projects, health updates, priority, the start day, renaming or deleting a
milestone, and linking a list to a space from Tasks.

## The Browser's spaces go with the window's

The Browser had spaces of its own before the window did (Personal, and any the person made). They are not thrown
away and not merged: each of the window's spaces gets one Browser space, made the first time the space is chosen and
named after it from then on (`Space.project` in `browser-spaces.ts`).

- Choosing a space for the window makes its Browser space the current one, so a page opened now is listed there in
  the Browser too. Nothing is shown or opened by this: the window decides what is on screen. Until now the Browser's
  current space always followed the page on screen; a space the window chose stays current while that same page
  shows (`hold`), and the old rule is back as soon as another page shows.
- Going back to Everything gives the Browser its own space shown last (Personal at first).
- Choosing a space in the Browser's panel, with the letters at its foot, the menu or the keys, chooses for the window
  too: a project's space there is that space here, and one of the Browser's own is Everything. The page stays on
  screen; the window does not jump to the space's last tab as it does from its own switcher.

Not done: a page moved with "Move to <space>" in the Browser does not change which of the window's spaces its tab is
listed under; a Browser space is not removed when its project is deleted (it stays as a space of the Browser's own
name, and is made again if needed); the Browser's favourites and Today clock are still one for all spaces.

## Sheets and Slides lists in a space

The Workbooks list and the Decks list narrow as the Docs and Notes lists do: "Only <space>" at the head, the space's
name over the narrowed list with × to show everything, and "Add to <space>" / "Remove from <space>" in a row's menu.
The choice to narrow is the same one for every list. A workbook is held whole, by its name: a tab's reference names
the sheet showing too, and things are compared without it, so the workbook's tab is the space's whichever sheet shows.
A search still looks through every workbook.

A chosen space whose project has gone is forgotten once the projects are read, so the Browser is not left waiting to
follow a space that no longer exists.

## The rest of a project's tracking, in Tasks

The goal at the head of a project's Tasks list stays one line. "Details" opens what is set less often: priority, the
day work starts, and the latest update (how it is going, in a sentence, saved with the tasks done just then; "Post
update" adds one). A milestone's own menu renames or deletes it. In a space that has no Tasks list yet, any list
offers "Use this list for <space>" at its head, which is how a space gets its goal without the Projects app.

Left with the Projects page until it is retired: the timeline of every project, the history of earlier updates and
Mobius drafting one, the description, and links.

## A space made and kept from the switcher

The switcher is at the head of the list whether or not a space exists yet. Its menu ends with "New space…" (a name,
then the window goes to the space) and, in a space, "Space settings…": the name, what the space is for, how much
Mobius may do in each app there, its links, and "Delete space…", which asks first and deletes nothing the space
holds. The sheet reuses the Projects page's own parts (`ProjectAbout`, `ProjectRules`, `ProjectLinks`), so both say
the same until the page is retired. With this, nothing about a space needs the Projects app except the timeline of
every project and the history of earlier updates.

## After the first try on a real PC (2026-12-15)

Mobius was built and used on a Windows PC (1317 x 777 at 175%), with throwaway data, real web pages and a tab dragged
out to its own window. What that changed:

- **A document chosen from its app's list gets a tab of its own** while the document in the tab showing is still
  there, as one found in the launcher always did. Before, choosing a second document in Docs' list turned the tab
  showing into it, so the first one's tab was gone (and, from outside a space, gone from Everything too). This is so
  for Docs, Slides, Sheets (a workbook; its sheets stay in one tab), Design, Board and Publish. Notes and the list
  apps (Tasks, Mail) still move about in one tab: a note is often a glance. A document moved, renamed or deleted
  leaves its tab to what its app shows next (`showing(..., still)` in `work-tabs.ts`).
- **Web pages' tabs come back after a restart as they were**: their names until each page loads (they read as raw
  addresses), their place, their space and their pin. The Browser gives its pages new ids each time Mobius starts, so a
  tab whose page is gone takes the page that comes back at its address (`withPages`, `pagesKept`).
- **The tab showing is kept in sight** in the list at the left, and a tab's tip stays inside the list
  (`data-tip-within` on the list; a web page beside it would cover the tip).
- **Ctrl+T and Ctrl+L in the Browser bring its tools back** when the View tab is showing, so the address box is
  there to type in (`SHOW_TOOLS` in `ui/AppFrame.tsx`). Mobius's suggestion is not shown on the View tab, which needs
  the row's room for the bar's own switches (it covered Tabs: Top, Left, Off at that width).
- The empty message box no longer draws a scroll bar at 175% (it scrolls only at its tallest).

Still open from that try: the Browser's own list of tabs under the list of open work repeats much of it; whether the
Browser's list should start hidden while the tabs are at the left is not decided.

## Home is the space's overview

On Home in a space, under the things the space holds, is the space's own page (`SpaceOverview`, the Projects page's
parts in their lean form): what waits on you there, its threads (with New thread, a bot's side threads, and moving a
chat in), and then only what has something in it: its links, what Mobius made in its threads, and what it remembers.
"New thread" is in the tool row, and a small menu beside the summary opens Space settings, the space's folder in Files
and its memory in Knowledge. The name, description, rules, goal, milestones and updates are not repeated on Home: they
are in Space settings and at the head of the space's Tasks list. An empty space shows one line and the threads.

## One list of pages in the Browser

With the open work at the left, the Browser's own list of tabs showed the same pages a second time, under a second
switcher of spaces (the first try on a PC, 15 December 2026, finding 13). Now, while that list is showing:

- The Browser's list starts hidden, so the open work is the one list of pages, as the vertical tabs are in Arc or
  Edge. It is still in the Panels menu, as **Saved**.
- Shown, Saved keeps what the open work does not: favourites, pinned tabs and their folders, Read later and Feeds,
  From Mobius, History and Downloads. Today, its New tab and the Browser's space name and letters are left out: the
  pages and New tab are in the open work, and the switcher at its head chooses the space. Its search still finds
  open tabs, bookmarks and pages visited before. With nothing saved it says where the pages are.
- With the open work hidden (its button, or Ctrl+Shift+,) or as a row at the top, the Browser's list is its Tabs again,
  Today, spaces and all, and a space chosen there still chooses for the window.

The bar's switches are said on the window as they change (`BAR_CHANGED` in `toolbarTabs.ts`), so the Browser's list
follows at once. Tests of the Browser's own list launch with the open work at the top (`tabsAt: 'top'` in the e2e
harness), the arrangement they were written for.

## One kind of new tab

Andrew, 15 December 2026: "shouldn't a new browser tab just be like a new tab with the rest of our apps". With the work
tabs on, there is one new tab, wherever it is asked for: the list's +, Ctrl+T (in the Browser too), and New tab in the
launcher all open Home in a tab of its own (`homeTab` in `window/useMobiusPanel.tsx`). Home's message box takes an address as well as a
question: a first message that is plainly a web address (`addressOf` in `web-address.ts`: `https://…`, a host name
such as `example.com/path`, `localhost:5173`, an IP address; never words, a file name like `plan.md` or another
scheme) opens the page instead of asking Mobius, and the page's tab takes the new tab's place in the list. Anything
else is a message to Mobius, as before.

With the work tabs off, Ctrl+T is the Browser's own new page, as it was. The Browser's own New tab button, in its list
of tabs, still opens a page there.

## Documents apps tuck their own list away

Andrew, 15 December 2026, chose "Documents apps only" for: with the tabs at the left, should each app's own list start
tucked away? With the open work at the left and something open, Docs, Notes and Sheets start with their own list
hidden (`tucked` in `window/useLayout.tsx`): the open work is how you go between files there, and two lists stacked in one column
squeezed each other at Andrew's 1317 px window. A row under New tab, **All documents** (All notes, All workbooks),
brings the list back (the panel's `reveal`); once shown it stays as the person leaves it, as any panel does. With
nothing open the list shows, so there is always a way in. Mail, Calendar, Tasks and the other apps keep their lists:
there the list is the work. With the open work on top or off, the lists are as before; the Docs, Notes and Sheets
specs launch that way (`tabsAt: 'top'`).

## One tab, one file (2026-12-16)

Andrew agreed the rule on 16 December 2026. If you'd say "I'm working on this file", it gets a tab. If you'd say "I'm checking my mail", it's the app's one tab. A tab never quietly turns into another file. The app's own list is only a way to open a file, and a file that already has a tab opens in that tab.

- **Document apps** (Docs, Slides, Design, Board, Publish) already gave each document chosen from their list a tab of its own, apart from the one the app opens on its own (`passing`).
- **Notes** looked through its notes in one tab that changed file. It now has a **temporary tab** (`PREVIEW_APPS` in `work-tabs.ts`), like VS Code's preview tab. Clicking through notes reuses that one tab, which shows its name in italics. Typing in it or pinning it keeps it, and the next note chosen gets a new temporary tab. Choosing the temporary tab in the row doesn't keep it.
- **Photo** and **Reader** are looked through the same way, so they have a temporary tab too: going through an album leaves one tab, and changing a photo keeps it.
- **Paint, Video, Music, Database, Research and Dashboards** say what they show, so each picture, project, song or database has a tab of its own, and goes back to it.
- **Sheets** keeps one tab per workbook, since its sheets belong together. **Code** now keeps one tab per project, named after the project. A project is many files, and they stay in Code's own tabs.
- **Collection apps** (Mail, Calendar, Tasks, Contacts, Files and the rest) stay one tab each.

Next: each open file gets one live copy with its undo history, shared by every tab and window. The Builder's store is `live-document.ts`, and Docs and Notes move onto it first. After that, tabs not in use rest without losing undo.
