# Speed

Mobius has speed budgets for what a person feels: how long it takes to start, to switch apps, to open a long
list, to show a key that is typed, and how much memory it holds after long use. Every pull request measures them in the end-to-end suite
(`apps/desktop/e2e/window/speed.spec.ts`) on the Windows CI machine. A figure over its budget fails the test.

## The measures

| Measure | What it times or counts |
| --- | --- |
| first start | From starting the program to its window drawn with the Go button and shortcuts ready, on a new data folder (the web view makes its profile). On CI Mobius has been started once on the machine before, so Windows has already read and checked its files; the very first start after an install is slower and is not measured |
| start | The same, on the second start with that folder: the start a person has every day |
| open a long list | Opening Notes with a 2,000-page notebook: from the Enter in the launcher to the first frame with the Notebooks panel drawn, scaled by start time as the slowest switch is |
| switch to an app, first visit | Median of the first switch into Tasks, Calendar, Mail, Docs and Files |
| switch apps | Median of 120 switches between six apps already visited (20 rounds), scaled by start time as the slowest switch is |
| switch apps, slowest tenth | The 90th percentile of those 120 |
| switch to the slowest app | The highest of the six apps' own medians over those 120, scaled to a machine that starts Mobius in 1.5 s (on one that takes 3 s, half of it counts), as CI's machines differ about twofold from run to run |
| interface memory after long use | The interface's JavaScript heap after a garbage collection, after the 120 switches |
| interface memory growth over long use | That heap minus the heap before the 120 switches: memory a long session piles up |
| DOM nodes after long use, and their growth | The same for the page's DOM nodes, which show views that are never let go |
| core memory after long use, and its growth | The core process's working set, as the system counts it |
| main program memory after long use, and its growth | The same for the program that holds every app's engine |
| typing in a long document, and its slowest tenth | From a key to the frame that shows it, in a document of 1,000 paragraphs in Docs: the median and the 90th percentile of 66 keys, scaled by start time |
| typing in a message to Mobius, and its slowest tenth | The same in Mobius's message box |
| script read at start | The size of the interface's script that is read at every start, before any app that loads later |

Switch times use the page's own clock: from the key event's time stamp to the first animation frame with the app's
panel visible, so Playwright's polling is not part of the figure. An hour of use is compressed into 120 switches; what
grows across them and is not given back is what an hour would pile up.

## Reading the figures

Each run's figures are in the run summary of the shard that ran `speed.spec.ts` (Actions › Windows end-to-end › the
run › Summary), in a table beside its budget. They come from a debug build on a shared CI machine, so they are slower
than a release build on a person's computer. Compare them with each other, not with a stopwatch at home.

## Budgets

Budgets are in `apps/desktop/e2e/speed-budgets.json`, set from what CI measured with room for the machine's ups and
downs. A budget of 0 is measured only. Lower a budget when a fix makes something faster, so it stays fast; raise one
only with a reason in the pull request.

The test measures in a 1440 × 900 window: the size of a laptop, and wide enough for Mail and Calendar to show their
panels. The budgets (19 November 2026) are about one and a half times the slower of a run's two tries at that size:
start 2.2 to 3.5 s, a 2,000-page notebook 0.25 to 0.35 s, a switch 145 ms at the median and 0.34 to 0.39 s at the
slowest tenth (Notes and Calendar are the slowest to switch to, at 0.23 and 0.19 s), interface heap 25 MB growing
11 MB over the 120 switches, 3,900 DOM nodes growing 860, core 12 MB.

The main program's memory has a budget since 30 December 2026. Three runs on Windows came to 167 MB each, growing 0.7,
1.8 and 1.9 MB over the 120 switches; the budgets are 230 MB, and 10 MB of growth as the core has.

On 21 November 2026, after #711 and #709, the slowest app's median was 89 to 136 ms (Notes, then Calendar) and the
slowest app got a budget of its own, 150 ms. Scaled by start time, the runs so far came to 97 to 127 ms on both the
fast and the slow machines.

By 22 November 2026 it had failed three times in a day (152, 156 and 168 ms) while the passing runs came to 105 to
143 ms. In all but one of them Notes was the slowest, at 1.6 to 2 times the median switch, and nothing in the app had
doubled. Notes mounts its editor on every visit, and setting `contenteditable` on it forces about 10 ms of style work in
a local profile, work the frame would otherwise do anyway. The one outlier (Calendar at 239 ms, its usual being
100 to 190 ms) came alone. So the budget is now 180 ms: above the spread of runs without a change, and still below
what twice the work gives (about 240 ms scaled).

On 25 November 2026 the slowest-app budget failed four times in 38 CI runs (186 to 205 ms; median 118, slowest
tenth 172), Notes the slowest app in all but one. A local A/B (the speed test twice before the Notes round, at
f4ea62b6, and twice after) gave Notes 49 and 61 ms before and 58 and 63 ms after, the other apps 29 to 38 ms: the
round made Notes no slower, and it is still about 1.7 times the rest. With Notes' page left out it came to 50 ms, so
the editor made afresh on each visit costs about 15 ms and Notes' panels and state about as much again. Making the
editor a frame later did not help (72 ms): the switch is timed to the frame after the panels show, and the page then
lands in it. The budget stays at 180 ms.

On 28 November 2026 that idea was built and measured (#993, closed). Notes was kept, hidden, after its first visit,
and its editor and list were made once for the whole run. Even so, switching to Notes in the test's cycle stayed at
65 to 78 ms locally and 168 to 323 ms on the runners, so making Notes afresh was not the cost. Placing the cursor on
arrival was not the cost either. Drawing no rows of the 2,000-page notebook brought Notes to 46 ms, the same as the
other apps: its rows were the cost. The first 30 rows are drawn with the page, and the other 70 of the first hundred
used to come two frames later, still inside the switch. They now come 350 ms on, once the switch has played, or at
once if the list is scrolled to them sooner. Locally, switching to Notes went from 79 ms to 54 to 57 ms (the other
apps 31 to 41 ms).

On 9 December 2026 "open a long list" went over its budget on a slow runner for the fourth time that month (587 ms
measured, 411 scaled). Measured locally with 10 pages in the notebook instead of 2,000 it was the same (99 to 122 ms
against 102 to 160 ms), so the rows were no longer the cost: Notes' first visit is, chiefly making its editor (the
extensions and the page read from Markdown, about 50 ms of the profile). The editor is now made two frames after the
visit's first, once the notebooks are drawn (one frame later lands in the timed frame, as found above). Locally the
long list went from 99 to 160 ms to 36 to 59 ms (one run of eight at 139 ms).

It came back three times on main on 9 December (383 to 442 ms scaled, 561 to 693 ms measured). A trace with the CPU
slowed fourfold, as CI's runners are, showed why: set from the second frame, the editor was made before that frame was
drawn, so the timed frame still waited on it (about 300 ms there). The editor now waits for the main thread to be idle
after those two frames (at most 150 ms more). With the CPU slowed fourfold the long list went from 570 to 1,224 ms to
175 to 352 ms; unslowed, 119 ms.

On 16 December 2026 Notes was the slowest app again on main (376 and 452 ms measured on a slow runner, Tasks about
220). A trace of the switch to Notes found three costs that the other apps do not have, or have less of:

- Tiptap put its few base rules in a `<style>` of its own when an editor opened and took it out when the last one
  closed. Every visit to Notes (and Docs, and a Mail reply) added a stylesheet, which styles the whole window again;
  its `@keyframes` alone touched every animated element. The rules are now in `editor-base.css`, always loaded, and
  the editors are made with `injectCSS: false`. The editor's late arrival went from about 22 to 16 ms locally, its
  style work from 8 to 4 ms.
- The note editor measured the page on every move of the caret, also when no bar was to show, and opening a page puts
  the caret back where it was left: a forced layout in the middle of each visit. It (and Docs) now measures only when
  the bar shows.
- The first frame drew 30 two-line rows of the long notebook, about two screenfuls; it now draws a screenful for the
  window's height (18 at 900 px), each row being about a third of a millisecond.

Every app's switch also asked `Intl` for the computer's first day of the week on each draw of the window (Calendar's
state is kept in App), about 7 ms a switch in the profile; the answer is now kept. Locally, the switch to Notes went
from 62 to 70 ms to 55 to 60, and the median switch from 51 to 43 to 45 ms.

On 23 December 2026 large sheets and long documents stopped costing more with every row and paragraph. Measured in a
Linux container, a sheet of 5,000 rows by 12 columns with a formula in each row, before and after:

| | Before | After |
| --- | --- | --- |
| Opening it | 7.8 s | 0.86 s |
| An arrow key | 2,200 ms | 50 ms |
| Enter until the total shows | 8.4 s | 0.15 s |
| One edit in the host | 60 ms | 2.7 ms |

- The host keeps the last few workbooks worked out (`Workbook`, in `crates/mobius-workspace/src/workbook.rs`), and an
  edit works out only the cells that look at it. The files stay the truth: they are read on every edit, and what is kept
  is used only while their text is what it was made from.
- The window is told only the cells an edit reached (`sheets-change.ts`), not the whole sheet.
- A sheet of more than 150 rows draws those in view and a little either side (`sheets-rows.ts`). A test that needs a far
  row scrolls to it first.
- Docs and Notes keep each block's Markdown and headings with it, so a key works out only the paragraph typed in
  (`editor-markdown.ts`). Counts and tags are read when typing rests (`use-when-paused.ts`). Script time for a key in a
  document of 1,000 paragraphs went from 22 to 12 ms.

On 23 November 2026 the DOM growth budget came down from 1,500 to 400 nodes. Every visit to Docs or Notes had kept its
editor's Markdown reader in the shared `marked` instance (about 105 nodes a visit), which the old budget let through
until a long run on calendar-look went over it. #846 gives each editor its own reader; main then grew 169 nodes over
the 120 switches, so a leak of that size now fails CI.

Notes drew every page of a long notebook each time it opened, which took 0.84 s for 2,000 pages in a smaller window.
It now draws the first 100 and more as the list scrolls. Next is switching itself, which costs over 100 ms even
between simple apps at this size.

## Where switching spends its time

The test also profiles two rounds of switching (12 switches) and prints where the time went, as `[speed profile]`
lines in the log. It maps the time back to source files through the build's source maps. The first profile
(19 November 2026, about 100 ms per switch at 1440 × 900) showed:

- **React and the app's own code** take about 11 ms a switch.
- **The browser's own work** (style, layout and paint, shown as "(program)") takes about 60 ms a switch.
- **Notes** adds about 25 ms to mount its editor (ProseMirror).
- **Playwright's injected script** (`visitNode`, `query`, `getBoundingClientRect` from its locators) makes up much of
  the rest. That is the test's cost, and it falls outside the measured window.

So switching is mostly the price of drawing a whole new app.

**An option, not taken (19 November 2026).** The way to cut switching further is to keep apps the person has visited
mounted but hidden (for example with `content-visibility: hidden`), so going back skips most of the style and layout
work. That would change every app's lifecycle: hidden apps keep their effects running, focus and keys need care, and
memory goes up. All that for a few tens of milliseconds, when about 100 ms is already at the edge of feeling instant.
It stays an option, to revisit if Andrew or a polish pass feels the switch.

The switch budget is 200 ms. The runners vary about twofold: on 19 November 2026 the same code measured a 74 ms
median on one runner and 163 ms on another, which failed a budget of 150 ms. 200 ms sits above the slowest runner yet
below what a real regression (twice the work) gives on it.

On 29 November 2026 the long list failed its 550 ms budget twice in a day on slow runners (618 ms with start 3,784 ms,
on main; 589 ms with start 3,838 ms), while fast runners (start about 1.5 s) open it in 190 to 220 ms. It is now scaled
by start time like the slowest switch. Scaled, ten runs came to 142 to 245 ms, and the budget is 350 ms (about one and a
half times the highest).

## Work that has piled up

The budgets above time small files. On 1 January 2027 every app was opened on a workspace with years in it (3,000
contacts, 1,500 tasks, 60 weekly events, a document of 3,000 paragraphs, a sheet of 20,000 rows, a code file of 20,000
lines), in the browser on Linux, where the figures compare before with after only:

| | Before | After |
| --- | --- | --- |
| A key in a sheet of 20,000 rows | 3,640 ms | 50 ms |
| Opening that sheet | 9,400 ms | 340 ms |
| A key in a code file of 20,000 lines | 706 ms | 41 ms |
| Calendar's Year view | 6,850 ms | 50 ms |
| Opening Tasks | 2,090 ms | 210 ms |
| Opening Contacts | 1,550 ms | no wait |
| Opening a document of 3,000 paragraphs | 1,700 ms | 570 ms |
| Opening a song of 41,000 notes | 5,720 ms | 860 ms |
| Opening the list of 2,000 notes in 20 notebooks | 770 ms | no wait |

What was behind them, to look for first in something new:

- **A search inside a search.** Each row, block or event looked through all the others again: the table round a cell
  (`regionAround`), where a Markdown block ends (`ownMarked`), which events stand on a day (`daysOfEvents`), which task
  an event is for (`calendar-tasks.ts`). Index the list once (a `WeakMap` by the list itself), or look only as far as the
  answer can be.
- **Every row drawn.** A list that can grow goes through `common/library/LongRows.tsx`: up to 150 rows it draws as
  before, past that only what is near the view.
- **An element for each small mark.** A clip's notes in Music were 41,000 elements, laid out three times before the song
  showed. They are one SVG path a clip now (`ClipNotes`).
- **A hidden field with the whole file.** The browser lays out all a text field holds at each change, seen or not. Code's
  field holds the lines round the cursor in a file of over 1,000 lines (`fieldPart`).
- **Measuring at every key.** Reading a size makes the browser lay out the page there and then: return first when there is
  nothing to place.

`e2e/window/big-files.spec.ts` keeps watch: it types in such a sheet and code file, and counts what long lists draw. Quick
already, so left alone: a database table of 100,000 rows, a film of 200 shots, a deck of 200 slides, 14,400 entries in
Finance, a folder of 4,000 files. Memory levels off after going round eight apps again and again.

## How long a file of code may be

A file of code has 1,500 lines at most (`apps/desktop/src/file-size.test.ts`, part of `npm test`). A longer one is harder to change safely, for a
person and for Mobius. The 47 files that were longer when the limit came are in `file-sizes.json` with a limit of
their own, a little over what they had on 25 December 2026. Split a file that reaches its limit by what its parts do; when it has become shorter,
bring its limit down with it. Raise a limit only with a reason in the pull request.

## What loads at start

The creative apps (Music, Design, Photo, Canvas, Board, Video, Publish, Motion, CAD, Scene) load the first time they
are opened, through `apps/desktop/src/lazy-apps.tsx`; their screens stay plainly empty for the moment their script
takes to arrive. On 8 December 2026 this took the main script from 5.5 MB to 3.1 MB and local start from about 690–760
ms to 560–620 ms. A new app with a big screen should go there too: import its parts in `window/` from `lazy-apps`, and
keep anything the window needs besides the components (constants, helpers, hooks) in a module of its own.

The Guide is there too since January 2027: its pages (400 kB of words) were read and sorted at every start. Moving
Settings, Code, Sheets and Database as well was tried on 1 January 2027 and left out: 1.1 MB less script (5.9 to 4.8 MB)
took about 10 ms off a start of 600 ms and 8 MB off the memory, for an empty moment the first time each is opened.

Builds keep source maps (the profile above needs them). A release leaves them out with `MOBIUS_SOURCEMAP=0`: the shell
carries every file in `dist/tauri` inside itself, and the maps were 21 MB of it.

On 15 December "switch apps" tipped unrelated PRs red on slow Windows runners (200.8 and 203.2 ms against 200, start
about 4 s) while a fast runner (start 1.8 s) measured 80 ms. It is now scaled by start time like the slowest switch,
and its budget is 150 ms: the slow runs come to about 75 ms scaled, so a real doubling still fails.

On 17 December 2026 the two scaled figures sat at their budgets on main itself (the long list 329 and 335 ms against
350, the slowest app 176.7 ms against 180), and went over on six pull requests in a day that changed nothing they
measure (a Rust test, the speech splitter, the say-as list): long list 358 to 374 ms, slowest app 191 to 194 ms, on
both tries. The budgets are now 400 and 200 ms, about a tenth above the highest passing figure on main, so a slow
runner no longer fails unrelated work while a real slowdown of a tenth or more still does. Runs past 450 (two on one
PR with fast starts, 1.7 and 2.2 s) stay failures to look at: on a fast start the scaling counts nearly all of a slow
list.

On 22 December 2026 the slowest switch had gone over again on main (Notes 545 ms as measured beside 160 to 240 for the
others). Three causes, the first in the measurement itself:

- Playwright's trace recorder (`retain-on-failure`) walks the whole page around every key it presses, inside the time
  measured. It showed in CI's own profiles as `visitNode` (480 to 690 ms over 12 switches), and cost most in the app with
  the most on screen. Locally the median switch came to 69 ms with it and 49 without, Notes to 90 and 67. The speed test
  now runs without a trace; figures from before this are not comparable with later ones.
- Going from an app without a left dock to one with (Files to Notes, in the test's order), the open-work list moves into
  the dock a moment after the first draw. Two CSS rules turned that into styling the whole window a second time:
  `.app[data-work-side] > *` and `.ui-panels:not(:has(…)) …`. When what such a rule asks about changes, the browser styles
  everything under it again, so Notes' rows were styled twice in one switch. The rules are now plain ones, and the two
  passes went from 602 and 601 elements to 335 and 85. Avoid `[state] > *` and `:has()` on `.app`, `.body` and
  `.ui-panels`: put an attribute on the element, and name the class it changes.
- The launcher's search went on after it closed. An app's name typed quickly and chosen started its searches (notes, docs,
  decks, mail, contacts, calendar, history, bookmarks) about 0.1 s later, as the app was opening. Closing now drops them.

Locally, two runs each without the trace: the median switch went from 62 and 65 ms to 55 and 49, Notes from 69 and 78 to
69 and 64. The budgets stay until CI has a few days of the new figures.

The same day, a heap snapshot before and after 60 more switches showed about 0.1 MB kept for good by each one, half
of it by the launcher and most of the rest by the local tests' own stand-in for Tauri. The launcher is always in the window and had nine `useCallback`s that change at different times. Functions made in one draw
share that draw's variables, so each kept one held an earlier draw, and that one the draw before it, back to the start.
They now use `useFreshCallback` (`src/useFreshCallback.ts`), which holds only the newest draw. Prefer it in anything that
is always on screen and draws often. Locally, growth over the 120 switches went from 17 to 21 MB to 5.5 MB; much of what
is left is the test's own scripts. Part of the local figure, and all of its DOM growth (3,000 to 4,200 nodes against 132
on CI), was the dev bridge keeping listeners Tauri lets go, also fixed, so the speed test passes locally again.
