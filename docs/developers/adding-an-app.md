# Adding an app

What it takes to add an app to Mobius, from the first screen to the README picture. Whether something should be an
app at all is decided first, by [the rule: app or
feature](../design/shaping-mobius.md#the-rule-app-or-feature), and adding one is the owner's call. This page starts
once the answer is yes.

An app is spread over more places than its own file: the shell needs to know its name and icon, the agent needs to
know its folder and what it may touch, and Review, Rewind and Search need to know how to name its files. Reader
(`apps/desktop/src/apps/browser/reader/Reader.tsx`, files in `reading/`) is a good small app to copy from. Search the code for `'reader'`
and `reading/` to see every place below in a working app.

## Before you start

- [ ] The rule says it is an app, the owner has agreed to it, and it has a page in [Design pages](../design/README.md).
- [ ] Shared data goes in the core, not in the app. If the app holds something another app also needs (people,
  messages, events), the store lives in a crate and the app is one view of it.
- [ ] It uses [Instrument](../design/instrument.md) from the first screen and only the [shared
  controls](shared-controls.md) from `src/ui`. A control the library lacks is added to the library, not built in the
  app.

## Its card

Write what the app is on one card, `packages/shared/apps/<id>.json`, and add it to the lists in `packages/shared/src/apps.ts` and
`crates/mobius-apps/src/lib.rs`. [App cards](../design/app-cards.md) says what each field is. An app with a card needs none of these by
hand: its level in Settings and in a space's rules, sync, Undo and changes from elsewhere telling its window, the names of its
files in Review, Rewind, cards and tabs, its guide for Mobius, and which kinds of tools go with it. Circuits is one to copy from.

`apps/desktop/src/app-lists.test.ts` names any list an app is missing from.

## The app itself

| Step | Where |
| --- | --- |
| Add the id to `AppId` and an entry to `APPS` with its name, group and the other words it is found by (`also`) | `apps/desktop/src/apps.ts` |
| Leave it out of `DEFAULT_APPS`: a new app is added from Store. Add it to `COMPACT_APPS` if it is a pro app | `apps/desktop/src/apps.ts` |
| Its page, its sidebar and all that only it uses, in a folder of its own. One folded into a bigger app goes in a folder inside that app's. What a second app comes to use moves to `common/` (`borders.test.ts` says so when it is forgotten) | `apps/desktop/src/apps/<app>/` |
| Open it: the `in<App>` flag (`usePanes.tsx`), its list at the left (`useSidePanels.tsx`), its page (`paneContentOf.tsx`), and the window's title and subtitle (`App.tsx`) | `apps/desktop/src/window/`, `apps/desktop/src/App.tsx` |
| Its icon, drawn on the 20 px grid like the others | `ICONS` in `apps/desktop/src/common/basics/Rail.tsx` |
| Its tile's colour, one flat value for every theme that white reads on at 3:1 | `--app-<id>` in `apps/desktop/src/tokens.css` |
| Its tile, used by the launcher and the open tabs | One `[data-app="<id>"]` line in `apps/desktop/src/app-tiles.css` |
| Its menu in the menu bar | `apps/desktop/src/window/menus.ts` |
| Its starts in the Mobius panel: two or three things to ask with something open, and one or two with nothing open | `apps/desktop/src/mobius/surface.ts` |
| Its own panels go in the inspector column, or the bottom dock if wide. Never as tabs beside Mobius | [Panel layouts](../design/panel-layouts.md) |

## Its files and the core

| Step | Where |
| --- | --- |
| A folder in the workspace (`reading/`, `photos/`). Plain files people can open elsewhere wherever possible | `crates/mobius-workspace` |
| The store and its calls on the bridge, and the event it sends when files change (`mobius:<app>-changed`), including changes made by another app or by Mobius | The file for its area in `crates/mobius-host/src/bridge/` (or `bridge/calls/`), and one line in `call` in `bridge.rs` |
| The calls in the shared types and the desktop bridge | The file for its area in `packages/shared/src/ipc/` and in `apps/desktop/src/bridge/tauri/` |
| Tell the agent where its files live: `docs/agent/<id>.md`, joined to its card | `crates/mobius-apps/src/lib.rs` |
| What Mobius may read and change in it is on its card. The words of its row in Settings are here | `apps/desktop/src/settings/sections.tsx` |
| New tools, if files alone are not enough (`db.query`, `tasks.write`), read and write kept apart so access can tell them apart. They are described and run in the app's own folder, which is handed only what it needs | `crates/mobius-host/src/apps/<app>/`, `app_tool` in `bridge/tools.rs` |
| A check of what Mobius changed there, that runs by itself | `checks` on its card, `check_of` in `crates/mobius-host/src/apps/mod.rs` |
| Undo: changes go through checkpoints like every app, so Rewind and Keep work with no extra code, and the card says which window hears of it | |
| Sync: a workspace folder synced with a drive includes the app's folder. Check large or binary files against [Drives](drives.md) | `crates/mobius-host/src/apps/files/drive_sync.rs` |

## Where other parts of Mobius name it

The names of its files come from its card (`things.ts`). What is left by hand:

| Place | Where |
| --- | --- |
| Opening it from Search, when it is not kept as `<folder>/<notebook>/<page>` | `search-hub.ts`, `openTarget` in `window/useOpening.tsx` |
| Changed-file marks after a turn | the `add('<id>', turnMarks…)` list in `window/useMobiusState.tsx` |
| Agents and Projects | `bot-view.ts` |
| New items from the plus menu | `createInList` and the new-item list, both in `window/useShortcuts.tsx` |

## Tests, docs and pictures

- [ ] Unit tests beside any logic that is not drawing (`<app>.test.ts`).
- [ ] An end-to-end spec, `apps/desktop/e2e/<app>.spec.ts`, that opens the app, makes something, has Mobius change
  it, and keeps or discards the change. See [Testing](testing.md).
- [ ] Seed files for its demo moment in `demo/workspace/`.
- [ ] A section in the right page under `docs/apps/` (by its group), and a screenshot row in the README. Add it to
  the list in `apps/desktop/e2e/window/screens.spec.ts` so the light and dark pictures are made with the rest.
- [ ] A Learn lesson if it has something to teach (`apps/desktop/src/window/learn/learn.ts`).

## Not built yet

- The "early" label the build plan asks for on a new app in Store does not exist in the code yet. The first new
  app adds it to `AppInfo` in `apps.ts` and shows it in the hub (`AppHub.tsx`).
