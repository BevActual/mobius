# The launcher: what it does

The Go button and Ctrl+K open the launcher. It is how you get anywhere in Mobius now that the rail is gone (panel-layouts.md), so it has to be fast, find everything, and never come up empty. This page covers what it should do, what it does today, and the order to build the rest in.

The [Desk](desk.md) is being built to take this over. It is off, and until it is on for everyone this page stands.

## Its four jobs

| Job | What you do | What it shows |
|---|---|---|
| **Go** | Open an app, a place, or something you had open | Pinned apps, Recent, and the places at the foot (Desk, Activity, Store, Settings) |
| **Find** | Type part of a name or some words | Items from every app: notes, mail, tasks, files, events, songs, chats, tabs |
| **Do** | Type what you want done | Commands: the open app's, every app's "New …", and settings you can flip |
| **Ask** | Type a question | Ask Mobius is always the first row, so a search with no match becomes a question. Only a command or a thing of yours whose whole name is typed stands before it, as Enter opens that; a name that reads as a question is asked |

## Mobius's Raycast

Raycast is the bar for a launcher: one box, everything from the keyboard, commands that take arguments, an actions menu on every row, and extensions anyone can add. Mobius starts with an advantage Raycast lacks, because the apps, their data and the agent all live in one place. So the launcher doesn't call out to the apps. It is the fastest way into them.

| Raycast has | Mobius's version |
|---|---|
| Commands with arguments ("Create event › title, date") | **Commands that read the rest of the line.** "event lunch with Sam fri 1pm" fills in New event, and Enter shows the result before saving it. The same goes for "task …", "mail Sam …", "note …" and "timer 25m". Each app declares its own (`commands` with `args`) |
| Actions panel (⌘K on a row) | Shift+Enter on any row: Open, Ask Mobius about this, Copy link, Pin, Reveal, and the app's own actions |
| Quick AI and AI Chat | **Ask Mobius inline.** A short question gets its answer inside the launcher, with Continue in Mobius to carry it into the panel. Longer work opens the panel right away |
| Calculator, units, time zones | Answered in the Top hit row as you type ("12% of 340", "3pm PT in London", "5 km in miles"). Enter copies the answer |
| Clipboard history | **Clipboard** place: the last 50 copies across Mobius, searchable, kept on this device, never including anything from a password field |
| Snippets | Text you save once and paste with a keyword. Lives in Notes under Snippets, so it syncs like any note |
| Quicklinks | A saved search or address with a blank to fill ("Docs search {query}", "Issue {n}"). Made with Save as quicklink on any search |
| Aliases and hotkeys per command | Right-click any app, command or quicklink to give it a short alias or its own key |
| Fallback commands | When nothing matches, the rows are: Ask Mobius, Search the web, then Search in each pinned app |
| Store and extensions | Abilities. An ability adds a LauncherSource, the same registry the built-in apps use |
| Window management, system settings | Not in the first version. Mobius manages its own panels and layouts (Panels menu, Reset layout) |
| A hotkey that works anywhere on the computer | **Yes** (Andrew, 18 November 2026). One key opens the launcher over any app, even when Mobius is in the background: Mobius stays in the tray, and the launcher opens as the [floating Mobius](floating-mobius.md), which closes back to where you were. Its window is kept hidden for ten minutes after use, so it opens at once, then let go, since its page holds about 120 MB. The key is Ctrl+Space (Andrew), changed in Settings › Keyboard. It is left to a program that fills the screen, unless that is turned off there (Andrew, 1 January 2027). From outside Mobius, "about this" uses what you copied |

What only Mobius can do:

- **Things that are waiting.** Mail to answer, a review to keep, and a meeting about to start show up at the top of an empty launcher, under Ask.
- **"About this".** Whatever is selected in the open app (some text, a cell, a clip) carries into the launcher as context. Typing "summarize" or "translate to French" works on it.
- **Hand it off.** Any command can be handed to Mobius instead of run straight away: Alt+Enter asks Mobius to do it with the same words.

## Where it falls short today (checked on main, fed360ec)

1. **Recent stays empty.** `noteRecentItem` is never called, so nothing gets recorded.
2. **Picking a Recent row opens only the app,** not the thing itself.
3. **Typing never finds items.** `find` isn't passed to the launcher, even though `search-hub.ts` already searches conversations, notes, documents, sheets, mail, tasks and pages, and `openTarget` already opens each of them.
4. **Commands come only from the menus,** so they cover just the open app, plus the "New …" actions. You can't run another app's command, and settings aren't there at all.
5. **Ranking doesn't learn.** The thing you pick every time doesn't rise to the top.
6. **Results that arrive late would move the selection,** because selection is held by position, not by item.

## What it should do

### Nothing typed

This works as it does today, with a working Recent:

- Ask Mobius.
- The pinned apps, with waiting dots.
- Recent: up to eight items, newest first, deduplicated. Items that no longer exist are dropped.
- The places.

### All apps

Pinned shows only some apps, so every app also needs a place you can browse without typing:

- The pinned row ends with an **All apps** tile (a grid mark). Clicking it, choosing it with the keys, or pressing Ctrl+K a second time switches the launcher to the All apps view.
- **All apps** shows every app you have, as tiles in a grid, A to Z. Each tile carries its waiting dot and its key if it is pinned. The last tile is **Get more apps**, which opens Abilities.
- **Pinning from the grid:** drag a tile up onto the pinned row, or right-click it to pin or unpin it.
- **Typing** in this view filters the grid. Backspace on an empty field, or Escape, goes back to the start.
- **Remembered:** the launcher reopens in whichever view you left it in until you close Mobius.

### Typing

The sections come in this order. Each one is left out when it has nothing to show.

1. **Ask Mobius:** "…your words…".
2. **Top hit:** the single best match of any kind, if it is clearly ahead of the rest.
3. **Apps and places.**
4. **Items:** at most eight, each showing its app and when it changed. The last row is "Show all in Search", which opens Search with the same words.
5. **Commands:** with their keys.
6. **Settings:** for example "Dark theme" or "Density: compact". A switch flips right there in the row, and anything else opens the Settings section.
7. **Open tabs.**
8. **Close in meaning**, and **Photos**: documents that say it in other words and photos by what is in them, once that is turned on, or the row that offers it. Enter never opens one of these unasked. See [Small helpers](small-helpers.md).

### Narrowing to one app

Type an app's name and press Tab. The field then shows a chip ("Mail ›"), and everything below comes from that app alone: its items first, then its commands. Backspace on an empty field removes the chip.

Starting the text with `>` shows commands only.

### Acting on a row

| Key | Effect |
|---|---|
| Enter | Opens it, or runs it |
| Ctrl+Enter | Opens it beside what you have now, where the app supports that |
| Alt+Enter | Ask Mobius about this: opens Mobius with the item attached |
| Shift+Enter or → | A short menu of actions: Open, Ask Mobius about this, Copy link, Pin (for an app), Reveal in Files (for a file) |

### Ranking

- **Matching** is fuzzy on word starts, so "q3 bud" finds "Q3 budget".
- **Exact and prefix matches** come before fuzzy ones.
- **Learning:** what you picked for these same first letters rises. This choice memory is kept per profile on this device. It is never sent anywhere.
- **Recent items** get a lift over older ones.

### It must not break

- **Speed:** it opens in one frame. Every local source answers within 50 ms or is skipped. Slow sources (drives, mail on a server) stream in below.
- **Stable selection:** the selection follows the item, not the row number, so late results never move it. Enter always acts on what is highlighted.
- **Sources fail quietly:** a source that fails or times out is left out with no error row. The rest still show.
- **Never empty:** the Ask row is always there.
- **Escape** clears the text first, then closes.
- **IME:** text from an input method is not searched until it is committed.
- **Stale entries:** Recent and pinned entries for an app that was removed from Abilities are skipped, not shown broken.

## Look and feel

This section comes from reviewing the reference sheet's launcher, light and dark, at 1440×900.

| What it does now | Change |
|---|---|
| Its height jumps: tall with nothing typed, then it shrinks to two rows as you type | Keep one height while it is open, the height it has with nothing typed. Results scroll inside it, and the field never moves |
| It opens on its own, apart from the button | It opens centred in the window, whether from Go or Ctrl+K (Andrew, 19 November 2026), growing in from the middle in 120 ms (none with reduced motion) |
| Section labels are in capitals ("PINNED", "APPLICATIONS") | Sentence case, as in every other list: "Pinned", "Recent", "Apps" (not "Applications") |
| An app row's detail says "Pinned" | Show its key ("Ctrl+3"), or nothing |
| Typing doesn't show why a row matched | The matched letters are drawn in ink at medium weight, and the rest in the row's own colour |
| Two footers: the places row, and the key hints under it | One footer. The places sit on the left, and on the right one hint for the selected row ("↵ Open", or "↵ Ask" on the Ask row). The full key list moves to the actions menu (Shift+Enter) |
| "Right-click an app to pin or unpin it" stays in the footer | Gone. Pinning lives in the actions menu and the right-click menu |
| Pinned tiles are 18 px marks in 72 px tiles, and up to 7 fit | 24 px marks. Up to 9 fit, matching Ctrl+1 to 9. A tile shows its key on hover |
| Rows are 40 px in every density | Rows follow the density: 36 px comfortable, 30 px compact, like every other list (instrument.md) |
| Nothing found | One quiet line under Ask: "Nothing in your apps matches. Press Enter to ask Mobius." |
| Slow sources | A thin progress line under the field while they load. No spinner, and nothing jumps when they arrive |
| A Recent row shows its kind's icon | It shows its app's icon, so the column of icons tells you where each item lives |

Later, if it earns its place: a preview of the selected item to the right of the list, as wide as the list (a note's first lines, a mail's sender and first line, an event's time).

## The mockup, and what is built of it

The screens are in `/mnt/project-files/design/mockups/launcher/` (Andrew, 19 November 2026: "go harder with competing with Raycast"). Built so far:

- **Centred** in the window, from Go and Ctrl+K alike.
- **By its key it is the field alone** (Andrew chose it, 24 December 2026), with All apps, Desk and Activity as round buttons beside it. The down arrow brings the day, what waits and the pinned apps; Go opens with them. Nothing is chosen while nothing shows, so Enter waits. Over other programs (Ctrl+Space) it is the same field inside the [floating Mobius](floating-mobius.md).
- **A preview beside the list.** A found item can carry `preview` (`title`, `meta`, `body`, `rows`), shown to the right of the list for the chosen row; hidden below 900 px. Mail and Calendar results have one.
- **Commands that read the rest of the line.** A found item can carry `fields` (`label`, `value`): what it read, shown as named parts under the field so a wrong reading shows before Enter, and it comes before anything else found. "task call Maya tomorrow 3pm" and "event lunch with Sam fri 1pm" work this way.

- **Ask inline.** A question (ending in "?", or starting with what, when, how and the like) is answered in the launcher when you press Enter on Ask: read-only, with the quick model, in a conversation of its own, with the apps it read under the answer. Continue in Mobius opens that conversation in the panel; Copy the answer copies it. If Mobius wants to change something or ask you back, the answer says so and Continue takes it to the panel. Anything that isn't a question still goes straight to the panel. (`launcher-ask.ts`)

- **The empty launcher as a home.** With nothing typed it lists, under Ask, up to three things Waiting for you (chats that need your answer, apps with changes not kept yet) and up to three Agents at work (each named agent working now, with its character). Enter on an empty launcher still opens the first pinned app; these rows are a glance, picked with the arrows or the mouse. (`home` prop, filled in `App.tsx`)

- **About this, with AI commands.** Text selected in the open app (or in a field) when the launcher opens shows as a chip under the field. With nothing typed, About the selection lists Summarize, Explain, Fix spelling and grammar, Make it shorter, Draft a reply and Translate to…; "translate to French" is read as one command. Anything else typed is asked about the selection. Each is answered inline, with Copy the answer and Continue in Mobius. The chip's x, or Backspace with nothing typed, leaves the selection out. (`selectionNow`, `AI_COMMANDS` in `launcher-ask.ts`)

- **Commands you save yourself.** After a question about the selection is answered, Save as a command keeps it under a name taken from its first line, listed with the AI commands as Yours (on this computer, at most 30). Shift+Enter on one shows Run and Remove this command. (`launcher-commands.ts`)

- **Quicklinks and snippets.** Typing "quicklink maps maps.example/?q={query}" offers Create quicklink, with Name and Address read under the field. Typing "maps cafe" then opens that address with "cafe" in it, in the Browser. "snippet sig: Best, Andrew" makes a snippet; typing its name and Enter copies it. Shift+Enter on either shows Remove. Kept on this computer, at most 100 each. (`launcher-commands.ts`)

- **Clipboard history.** Off until turned on: typing "clipboard" (or "clip", "cb") offers Turn on clipboard history. Then the same word lists the last 50 copies made anywhere on the computer, newest first, with the whole text beside the list; words after it narrow the list ("cb invoice"). Enter copies one again. Clear and Turn off are there too; turning it off forgets what was kept. Copies a password manager marks as private are never kept. In memory only, by the desktop app (`window.mobius.clipboard`, #640; `launcher-clipboard.ts`).

- **The computer's own apps and commands.** Typing finds the Start menu's apps under On this computer, below Mobius's own (so "notes" still opens Notes), and Lock the computer, Put the computer to sleep and Empty the Recycle Bin (also by "lock", "sleep", "trash" or "bin"). Read once each time the launcher opens, in both Ctrl+K and the Ctrl+Space window. (`launcher-system.ts`, on `window.mobius.system` from #643)

- **Files on disk.** A moment after typing stops (two letters or more), files whose names hold every word, from Desktop, Documents, Downloads, Pictures, Music and Videos, show under Files with the folder they are in. Enter opens one; Shift+Enter offers Show in folder and Copy path. Programs, scripts and installers are never listed. (`system.files` from #645)

- **Aliases and keys of your own.** Shift+Enter on an app, place, command, quicklink or snippet offers Add an alias and Set a key. An alias is one short word ("m"): typed alone, what it stands for comes first after Ask, under Your alias, and Enter opens it. A key needs Ctrl or Alt with one more of Ctrl, Alt or Shift, and a letter, number or F-key (Ctrl+Alt+M), so it never takes typing or an app's own Ctrl+letter; it is taken as it is pressed, and works anywhere in the window. An alias or key given to a second thing moves to it. Change and Remove are in the same actions. Kept on this computer, at most 100. (`launcher-shortcuts.ts`)

- **Date math.** "days until christmas", "how many days since 2026-01-01", "weeks until march 1", "in 10 days", "3 weeks from today", "christmas + 3 days" and "what day is new year's eve" are answered as you type, like sums. A day without a year is the next one; Enter copies the number of days, or the date as 2026-12-28. (`dateMath` in `quick-answers.ts`)

All of the plan above is built. The Raycast round of December 2026 adds to it: see [Settings and launcher round](settings-launcher-round.md).

## How apps take part

Each app registers what the launcher can find and do in it, the same way it declares its panels (`PanelLayout`). This works whether or not the app is open:

```ts
interface LauncherSource {
  app: AppId;
  /** Items matching the words, best first. Synchronous over what is already loaded; async allowed. */
  find?: (query: string, signal: AbortSignal) => FoundItem[] | Promise<FoundItem[]>;
  /** Commands that work from anywhere: "New event", "Compose", "Start timer". */
  commands?: () => LauncherCommand[];
}
```

Every app's work is also found by its file's name, whether or not that app has been opened (`fileRows` in app-launcher.ts, through Files' own search of the workspace). It opens in its app, and a file no app opens is shown in its folder in Files. A thing its app has found already is listed once.

The Apps lead's apps view uses the same registry: it lets you jump to any item in any app and run any app's commands.

## Build order

1. **Recent and Find** (Builder). Record a Recent item inside `openTarget`, and open Recent rows through it. Pass `find`, built from `hubResults`, and open its results through `openTarget`. This fixes gaps 1 to 3 with code that already exists.
2. **Look and feel** (above), **selection by item, sections, Top hit, "Show all in Search", Settings rows** (Design lead, in Launcher.tsx and launcher.css).
3. **The source registry** (Builder, built: `apps/desktop/src/launcher/launcher-sources.ts`, with `useLauncherSource` for an app to register while it is mounted), then each app's `find` and `commands` (Apps lead).
4. **Narrowing to an app with Tab, `>`, and the actions menu** (Design lead).
5. **Choice memory in ranking** (Design lead).
6. **System-wide key** (Builder): the global shortcut and the launcher in the [floating Mobius](floating-mobius.md) are built. Hold to talk moved to Ctrl+Shift+Space (hold to talk, tap to toggle) so Ctrl+Space is free. Find and Commands work in the floating window too: it asks the main window as you type, and what is chosen goes back by id. Closing the window now leaves Mobius running in the tray (Quit Mobius in the tray ends it), opening Mobius again brings the same copy back, and the tray's **Start with Windows** (off until the person turns it on) starts it in the tray when they sign in.
7. **Raycast set:** commands with arguments and quick answers (Design lead, plus each app's `args`), then inline Ask, Clipboard, Snippets and Quicklinks, aliases and per-command keys (Builder and Design lead).

Each step lands with unit tests for ranking and selection, and with an e2e test: Ctrl+K, type part of a note's name, press Enter, and the note is open.
