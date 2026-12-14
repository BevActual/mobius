# Work tabs

Status: built behind a switch, off unless chosen (**View › Show Work Tabs**). Decided 2026-12-14: the tabs go in a row
of their own above the title row. The other arrangement tried (tabs in the title row, with File and the app's tabs
sent down beside the tools) was dropped: it cost the tool row about 330 px in Docs and lost the grey status line.
Turning the row on for everyone is a separate change, once the tests that count on a two-row bar are sorted.

## The idea

People move between pieces of work (a budget, an inbox, a draft), not between apps. Work tabs give each thing open a
tab, across every app, as a browser gives each page one. The launcher (Ctrl+K, the Go button at the start of the row,
or the + after the tabs) is where anything is opened from; a tab is the way back to it.

## The row

Three rows, from the top:

1. **Work tabs** (34 px): the Go button, the tabs, +, and the window's buttons. It is the window's top edge, so its
   empty part drags the window.
2. **Title row**, as before without the Go button and window buttons: File, the app's tabs (Home, Insert…), the title
   in the middle, the status at the end.
3. **Tools.**

The cost is 34 px of height: about a twentieth of the work area on a 768 px laptop screen.

Pictures: `/mnt/project-files/screens/shell/work-tabs/` (`work-tabs-off.png`, `work-tabs-own-row.png`,
`work-tabs-menu.png`).

## How a tab behaves

- The app showing has a tab. Moving about inside an app (another document from its list) stays in that tab, and the
  tab takes the new name.
- A thing opened as itself (from the launcher, Search, a link, Mobius) gets a tab of its own, beside the one showing.
  Opened again, its tab comes forward; a second one is not made. The same holds when it is chosen from the app's own
  list while another tab shows: a thing that has a tab shows in that tab.
- **A tab goes back to its thing.** Docs, Notes, Slides, Sheets, Design, Board, Publish and a Tasks list say what
  they show, so the tab reopens that document, not whatever the app shows by then. Other apps' tabs go back to the app
  as it stands, unless the tab was made by opening one thing.
- Click a tab to go to it. × or a middle click closes it. Closing the tab showing shows the next along. Closing the
  last one leaves Home.
- **Keys.** Ctrl+Tab goes to the next tab and Ctrl+Shift+Tab to the one before, round the ends. The close key (Ctrl+W
  unless changed in Settings) closes the tab showing; in the Browser it still closes the page. With the keyboard on
  the row: arrows move along, Alt+arrow carries the tab, Delete closes it.
- **Drag** a tab along the row to put it elsewhere.
- **Right-click** a tab: Close, Close Other Tabs, Close Tabs to the Right, Move to the Start, Move to the End.
- **Mobius.** A tab whose app Mobius is working in has a moving dot and a faint Mobius edge; a tab whose app has
  changes waiting for Keep or Discard has a still dot. The tip names the app and says which.
- **Kept.** The tabs and their order are there the next time Mobius opens (`localStorage`, `mobius.work.tabs`), at
  most 24.

Rules in `apps/desktop/src/work-tabs.ts`; the row in `ui/AppFrame.tsx` (`WorkTabs`); the switch in
`ui/toolbarTabs.ts` (`BarPrefs.work`); what each app says it shows in `App.tsx` (`workRef`).

## What it does not do yet

- **An app still shows one thing at a time.** A tab is a way back, not a second live copy: two Docs tabs are two
  documents Docs opens in turn, so a tab's scroll place and selection are not kept. Each app keeping several documents
  alive at once is a larger change.
- Mobius's mark is per app, not per document: with two Docs tabs, both show it.
- A tab cannot be dragged out to a window of its own, or pinned.
- The Browser's own tabs are still in its panel; they are not work tabs.
- Split view keeps its two panes; the tabs follow the pane in front.
- Not checked: whether Ctrl+Tab reaches the shell while a web page in the Browser has the keyboard.
