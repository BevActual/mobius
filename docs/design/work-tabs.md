# What is open

People move between pieces of work (a budget, an inbox, a draft), not between apps. Mobius keeps one list of what is
open, across every app. It is shown on the Desk's **Open** and in the page icon's menu, not as a row of tabs: the row and
the list at the left that came before are [history](../archive/work-tabs.md). The rules are in
`apps/desktop/src/window/work-tabs.ts`; what each app says it shows is in `window/useWorkTabs.tsx`.

## Rules

- **A thing opens once.** Opened again, from wherever, it comes forward at the place and with the undo history it was
  left with (`doc-places.ts`, `KeptStates`, `KeptSteps`, `useUndo`).
- **One thing, one file.** If you'd say "I'm working on this file", it is open as itself. If you'd say "I'm checking my
  mail", it is the app. What is open never quietly turns into another file (Andrew, 16 December 2026).
- **Looking through is not opening.** Notes, Photo and Reader reuse one place while you go through them; typing in it, or
  changing the photo, keeps it.
- **A page in the Browser is open as itself.** Closing it here closes the page.
- **Opened and left with nothing in it**, an app is not listed as open.
- **Pinned** things stay when the others are closed.
- **Kept.** What is open is there the next time Mobius starts. Nothing goes by itself to make room.

Ctrl+Tab goes to the next thing open and Ctrl+Shift+Tab to the one before. Ctrl+W closes what is showing, and Ctrl+Shift+T
opens the last one closed again. Ctrl+T starts something new from the Desk; an address typed there opens the page.

## In a space

With a space chosen, only what is the space's is listed ([spaces](spaces.md)). A thing opened in a space is kept in it. A
space goes to the thing it showed last. The Browser has one space of its own for each of the window's, so a page opened
now is listed there too (`browser-spaces.ts`).

## A window of its own

**Open in new window** takes what is open into a Mobius window of its own (`window.mobius.windows.open`,
`crates/mobius-shell/src/work_window.rs`). It shares the core and the data with the main window. The main window keeps
what there is one of: the tray, reminders, the morning brief and the Browser's pages.

### A document in its own window

A document from Docs or a page from Notes opens alone (`ALONE_APPS` in `work-window.ts`): the document, its bar and
nothing else. There is no way back to the Desk in it.

- **One place at a time.** It is put away in the main window and stays on the Desk, marked as in its own window. Opening
  it from anywhere brings that window forward.
- **It follows.** A new name, or another document opened in its place, shows on the Desk too.
- **Back.** Closing the window puts it back as an ordinary open document. **Move to main window**, under the page icon,
  does that and shows it. What is still being typed is written first.
- **Nothing else opens there.** Another app, or a thing from another app, opens in the main window.
- **Size and place** are kept for each app. A second window opens a little further down and right.
