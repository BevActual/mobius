# Try it both ways

A space's work tried another way beside the real one ("what if we move the build to March?"), and one of the two kept.
Approved 24 December 2026, as drawn. For people: [the guide](../guide/try-it-both-ways.md).

## Rules

- **Nothing real changes until the person keeps a way**, on the space's Desk (or its Home). There is no tool for keeping one.
- **What was edited meanwhile is never lost.** Keeping joins the two edits: a page line by line, a design or a whiteboard
  thing by thing and field by field, a task list task by task. Where both changed the same place, the person chooses,
  and their own is chosen in advance: a quick Keep never takes the way's words over theirs.
- **Nobody outside hears of it by itself.** Emails go in Drafts, and only once the way is kept. An event with guests in an
  online calendar, whose server writes to them, changes only when the person says so in the Keep window.
- **What is not Calendar asks about the real calendar**: alerts, reminders, meetings starting, an email's event, checks.
- **Keeping can be undone** the same way: what was there before becomes a way of its own.
- **What a way made is not deleted** by putting the other back.
- The switch at the left always says which way the apps show. The drawing left both sides empty on the Desk, but the apps
  beside Home still showed one of the two, so it says which. With the Desk on it is on the space's Desk, and a button beside
  the space's name in every app (`DeskBack.tsx`).
- **Keep** is the one filled button, and with three ways none is: no way is better than another by itself. While ways are
  open they stand in place of the rest of the space's Home, and first on its Desk.

## How it works

A way is a small second workspace (`crates/mobius-workspace/src/ways.rs`), in `<data>/ways/<id>/`:

| Folder | Holds |
| --- | --- |
| `now` | The things as they are this way, at the same paths as in the workspace |
| `base` | The same things as they were when copied (or as last joined) |

`<data>/ways/ways.json` lists them: the space, both names, the state (`open`, `kept` or `aside`), what it holds, and the
facts Mobius gave. A thing is a document, a note, a deck, a design, a whiteboard, a whole workbook or a task
list (the space's own list too, where its goal is). One the way does not hold is copied when Mobius first changes it.

**The window.** The host keeps which way shows, one for all windows (`bridge/ways.rs`). The calls of Docs, Notes, Sheets,
Slides, Design, Whiteboard and Tasks go to the copy for the things it holds, and to the workspace for the rest. An answer
from the copy carries `way`, and in the window a page is known by its path and its way (`pageKey` in `useNotes.ts`), so undo
history and the live copy ([live documents](live-documents.md)) are never shared between the two. What is typed is saved
before a switch. A save that still comes late is refused as changed elsewhere, because the copies are written with fresh
dates.

A switch also tells every window that tasks changed, so the calendar, Home and a space's goal show the dates of the way that
is chosen. A page in a list carries `way` too, so its small picture is drawn again.

**Events** (`calendar_over.rs`) are not copied. A way keeps only the ones it changed, each with everything under its id, in
`now/calendar` and `base/calendar`, and `Calendar::over` lays them over the real calendars. So what comes in meanwhile, from
a sync too, still shows, with clashes. Nothing goes to an account's server. The window's Calendar asks through
`calendar.shown`; every other caller gets the real events.

**Mobius.** `ways.start` makes the copy, for a chat in a space. From then on that chat's `files.edit`, `files.write`,
`sheets.write`, `design.edit`, Tasks and Calendar tools change the copy, `mail.draft` leaves its email with the way, and tools that would change or send anything else are
refused, saying why. `ways.compare` gives Mobius what differs and takes up to four facts for the person's screen. A chat
begun while a way shows works in that way.

**From the menu** ("Try it another way…") the way does not wait for the model. The message carries `way: true`, a chip above
the box says so, and the host makes the copy before the model is asked (`give_way`), named from the person's words. A small
model on this computer never calls `ways.start` by itself, and changed the real files. The model's own `ways.start` in that
turn only names the way. A message that is not taken leaves no way behind, and one sent while Mobius works waits for a turn
of its own. Typed by hand, "what if" and "another way" bring in the `ways` tools.

**Differences** are what the way changed, counted from `base`, so the person's own later edits are not listed as the way's.
The marks in a page compare with the real page as it is now (`way-marks.ts`), drawn over it with a CSS highlight.

Designs, whiteboards and tasks say what differs in words (`ways_json.rs`): the first words that do, or "2 changed, 1 added".

**Joining.** Things in designs and whiteboards are told apart by their ids. Both apps number new things, so each way can
have made a different one with the same id: this way's gets a longer one, and what points to it follows. A task is known by
its words, so one ticked off for real and given another day this way is a choice, and two different tasks never are.

An event is joined field by field, its start and end as one.

**Keeping** writes only what the way changed, each thing joined with what was edited since (`join`), after a checkpoint. Events
go first, online ones before the rest: a server that cannot be reached stops it before anything else has changed. The copy
becomes the other way only when all of it is written, so a try that failed can be made again.

**Emails.** Those Mobius wrote for the way are saved as suggested drafts. A moved event of this computer's own calendars whose
guests got none gets a short one.

**A third way.** Up to two are open in a space beside the real one, which has one name beside both. A new one starts from the
real files, or as a copy of one being tried (`from`), with its events and drafts. Keeping one puts the others aside, now
beside the one kept: joined with it when tried again, they bring only what they have beyond it. What differs is said
against the real work as it is now, so what was kept from one way is no difference in another, and its guests are not
written to again.

## Not covered yet

Marks in Sheets, Slides, Design, Whiteboard and
Tasks. Lists kept on an account's server. Saving a design as a website (it goes among the real web pages). Search and Files
look at the real files only.
