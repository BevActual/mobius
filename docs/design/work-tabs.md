# Work tabs (a trial)

Status: a trial behind a switch, off unless chosen. Nothing here is decided. It exists so the two arrangements can be
used and compared, not only looked at.

## The idea

People move between pieces of work (a budget, an inbox, a draft), not between apps. Work tabs give each thing open a
tab, across every app, as a browser gives each page one. The launcher (Ctrl+K, or the + after the tabs) is where
anything is opened from; a tab is the way back to it.

Turn it on in **View › Work tabs**: Off, In the title row, or A row of their own.

## The two arrangements

| | In the title row | A row of their own |
| --- | --- | --- |
| Rows | Two, the height the bar has today | Three: 34 px more |
| Title row | The Go button, then the tabs in the title's place | As today: File, the app's tabs, the title in the middle |
| File and the app's tabs (Home, Insert…) | Down at the start of the tool row, before Undo | Where they are today |
| The grey line beside the title (Saved, 12 unread) | Not shown | Shown |
| Window buttons | Where they are today | In the tabs' row, the window's top edge |
| Cost | The app's tabs take about 330 px of the tool row in Docs, so tools reach the ⋯ menu sooner in a narrow window | A tenth less height for the work on a small laptop |

Pictures: `/mnt/project-files/screens/shell/work-tabs/` (`work-tabs-off.png`, `work-tabs-title-row.png`,
`work-tabs-own-row.png`).

## How a tab behaves

- The app showing has a tab. Moving about inside an app (another document from its list) stays in that tab, and the
  tab takes the new name.
- A thing opened as itself (from the launcher, Search, a link, Mobius) gets a tab of its own, beside the one showing.
  Opened again, its tab comes forward; a second one is not made.
- Click a tab to go to it. × or a middle click closes it; Delete closes the one the keyboard is on. Closing the tab
  showing shows the next along. Closing the last one leaves Home.
- Arrow keys move along the tabs. + opens the launcher.
- Tabs are kept while Mobius is open, not after (a trial).

Rules in `apps/desktop/src/work-tabs.ts`; the bar in `ui/AppFrame.tsx` (`WorkTabs`); the switch in
`ui/toolbarTabs.ts` (`BarPrefs.work`).

## What the trial does not do

- **An app still shows one thing at a time.** A tab is a way back, not a second live copy: two Docs tabs are two
  documents Docs opens in turn. Each app keeping several documents open at once is a larger change.
- A tab made by opening an app (not a thing) goes back to the app as it stands. If another tab of the same app has
  since opened something else, that is what it shows.
- A tab cannot be dragged out to its own window, reordered, or pinned.
- The Browser's own tabs are still in its panel; they are not work tabs.
- Split view keeps its two panes; the tabs follow the pane in front.

## What to judge

1. Does going back to a thing by its tab beat Ctrl+K for the three or four things in play?
2. Title row or own row: is the lost grey status line, or the lost height, the worse cost?
3. Is one tab per app-as-it-stands confusing next to tabs for single things?
