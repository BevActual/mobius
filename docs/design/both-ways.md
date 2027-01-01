# Try it both ways

A space's work tried another way beside the real one ("what if we move the build to March?"), and one of the two kept.
Approved 24 December 2026, as drawn. For people: [the guide](../guide/try-it-both-ways.md).

## Rules

- **Nothing real changes until the person keeps a way**, on the space's Desk (or its Home). There is no tool for keeping one.
- **What was edited meanwhile is never lost.** Keeping joins the two edits: a page line by line, a design or a whiteboard
  thing by thing and field by field, a task list task by task. Where both changed the same place, the person chooses.
- **Keeping can be undone** the same way: what was there before becomes a way of its own.
- **What a way made is not deleted** by putting the other back.
- The switch at the left always says which way the apps show. The drawing left both sides empty on the Desk, but the apps
  beside Home still showed one of the two, so it says which. With the Desk on it is on the space's Desk, and a button beside
  the space's name in every app (`DeskBack.tsx`).
- **Keep** is the one filled button. While two ways are open they stand in place of the rest of the space's Home, and first on its Desk.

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

**Mobius.** `ways.start` makes the copy, for a chat in a space. From then on that chat's `files.edit`, `files.write`,
`sheets.write`, `design.edit` and Tasks tools change the copy, and tools that would change or send anything else are
refused, saying why. `ways.compare` gives Mobius what differs and takes up to four facts for the person's screen. A chat
begun while a way shows works in that way.

**Differences** are what the way changed, counted from `base`, so the person's own later edits are not listed as the way's.
The marks in a page compare with the real page as it is now (`way-marks.ts`), drawn over it with a CSS highlight.

Designs, whiteboards and tasks say what differs in words (`ways_json.rs`): the first words that do, or "2 changed, 1 added".

**Joining.** Things in designs and whiteboards are told apart by their ids. Both apps number new things, so each way can
have made a different one with the same id: this way's gets a longer one, and what points to it follows. A task is known by
its words, so one ticked off for real and given another day this way is a choice, and two different tasks never are.

**Keeping** writes only the files the way changed, each joined with what was edited since (`join`), after a checkpoint.

## Not covered yet

Next, in this order: the calendar, with a draft note to guests; a third way. Marks in Sheets, Slides, Design, Whiteboard and
Tasks. Lists kept on an account's server. Saving a design as a website (it goes among the real web pages). Search and Files
look at the real files only.
