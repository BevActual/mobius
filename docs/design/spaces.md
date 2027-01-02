# Spaces: projects as a scope of the window

Decided 14 December 2026: Projects stops being an app and becomes part of the shell. This note says what replaces
it and in what order. The name "Spaces", and "a project is a space", are the Apps lead's proposal; the direction
(a scope, not an app) is the decision.

The [Desk](desk.md) is being built to take this over. It is off, and until it is on for everyone this page stands.

## Why

An app in Mobius is a home for one kind of work with its own kind of document. A project has no document of its
own: it groups other apps' things. As an app it was a list of things that live elsewhere, so it filled up with a
tracker (status, milestones, health updates, a timeline, after Linear's projects) to have something to show, and it
never held the work itself. A project knows its threads, its Tasks list and a few links; it does not know its
documents.

What is missing from "one app, one agent, many apps" is a way to say that these twelve things in seven apps are one
piece of work. That is the job.

## What a space is

A space is a named set of things, and the scope the window is in.

| A space has | Today it is |
|---|---|
| Its things: documents, notes, sheets, decks, designs, pictures, boards, Browser pages, a Tasks list | Nothing holds these; a project has links and one Tasks list |
| Its open tabs and its pinned tabs | One list of tabs for the window (`work-tabs.ts`); the Browser has spaces for pages only |
| Its threads with Mobius, and its rules for what Mobius may do | `ProjectInfo.threads`, `.rules`, `.sides` |
| Optionally a goal: status, start and target day, progress from its Tasks list, milestones | `ProjectInfo.status`, `.target`, `.list`, `.milestones`, `.updates` |

A project is a space that has a goal. "Personal" is a space without one. There is always **Everything**, which is
no space: every tab, listed by space as the left list does now.

## Rules

1. **A space never hides work.** Search and the launcher look everywhere and say which space a result is in.
2. **Membership is by reference.** A space lists things; nothing moves on disk. A thing can be in several spaces.
3. **Things join on their own where that is certain:** a thread started in the space, what its threads made or
   changed (`projects.made`), its Tasks list, pages at its links. Anything else joins by "Add to this space", or by
   being made while the space is the one showing.
4. **Opening something from outside the space just opens it,** in a tab of the space showing, and offers to add it.
5. **Mobius works in the space showing:** its threads, its rules, and its things as what to read first.
6. **Each app's own list can be narrowed to the space** and says so when it is; one click shows everything again.

## What moves where

The Projects app is retired (Andrew, 2026-12-15). Each project is a space, with all it stored (`projects.json`, its
folder under `workspace/projects/` and its memory page under `wiki/Projects/` keep their names and places). Where
each part of the Projects app went:

| In the Projects app | Now |
|---|---|
| The list of projects | The space switcher, at the top of the Desk |
| New project, Rename, Delete | New space… in the switcher; the name and Delete space… in Space settings |
| A project's page: threads, side threads, what waits, links, what Mobius made, memory | The Desk, while the space is showing: what it holds and what Mobius made are cards under Carry on, what waits is under Needs you, and its dated tasks, milestones and events are under Coming up. An event is the space's when its calendar has the space's name, or when one name begins with the other and they share at least two words. Empty parts are not drawn |
| Rules, what it is for (about), links | Space settings |
| Status, target day, progress, milestones, priority, start day | The head of the space's Tasks list (the first list made in the space; another is chosen in Space settings, or with "Use this list for <space>" in Tasks) |
| Updates and their history | Details at the head of its Tasks list: Post update, and the earlier ones under the latest (each deleted from its menu) |
| Inbox "No update yet" / "An update is due" | Opens the space's Tasks list, or its Desk when it has no list |
| Folder in Files, memory in Knowledge, pieces kept beside, trying it another way ([both ways](both-ways.md)) and the making of (docs/guide/the-making-of.md) | The ⋯ ("More for <space>") on the space's Desk |

Gone with the app: the timeline across projects, Mobius drafting an update, a milestone's count of the tasks under
the heading of its name, and turning the list's headings into milestones.

The Browser's own spaces are linked to these spaces: a space holds pages and documents together, with one switcher.

## Mobius knows the space

Each turn in one of a space's threads (one begun on its Desk or beside one of its documents), Mobius is told what
the space holds, next to what its memory page says (`space_context` in `crates/mobius-center/src/spaces/projects.rs`):

- what it is for, where it stands (status, due day, priority, milestones not reached) and its Tasks list;
- each thing it holds, by name and app, with the place its tools read it at (`docs/…`, `notes/…`, `slides/…`,
  `designs/….json` with files.read, a workbook with sheets.read); a path that climbs out of its folder is not given;
- its links.

Only names and places, at most 40 things and 40 links: Mobius reads a thing when the ask needs it, and is told to look
there before asking which document the person means. It goes with the person's message, and again only when it has changed
(`TurnSetup::now`): in the instructions, each new thing would have a model on this computer read the whole thread again. Everything in it is wrapped as data, not instructions, as the
memory page is, and `<<<` or `>>>` inside a title or the page is broken up (`fenced`) so it cannot close that wrapping.

## What a thread reads of other spaces

"Only what I bring in" (Andrew, 29 December 2026). A thread in one space reads a thing that only another space has once the
person attached it in that thread, or sent a message there with it open. From then on it is open to that thread, and to no
other. What is in no space, or in the thread's own as well, is read as before, and so is everything by a thread in no space.

The engine holds this, not the prompt (`crates/mobius-center/src/spaces/apart.rs`). What a space has is what it holds, its
Tasks list, its folder in `projects/` and its memory page. For a thread in another space:

- a tool that reads or changes one of these is refused, with the space's name and what the person can do;
- searches, the list of all tasks and the list of all comments leave them out, and a search says that it did;
- of another space itself Mobius hears its name and where it stands, not its description or updates.

What a message brought in is kept in `brought.json` in the data folder, and follows a rename or a move.

Not held: names in a folder's listing; Plan my day, which goes through all of the person's tasks; mail, calendars,
contacts and messages, which belong to no space; and a command Mobius runs with the person's approval, which can open any file.

## A space's things follow their documents

A space holds a thing by its place. When something is renamed or moved, in any app, in Files or by Mobius, the engine tells it
once with both paths (`mobius:moved`, see [App cards](app-cards.md), "Which thing it is"), and the space's item is changed
in place (`editItem`, keeping its id and its place in the list; `moved` in `space-follow.ts`). A document whose title changes is
listed under the new one (`followed`). One deleted, or not listed yet, is left as it is.

## Order

1. **Switcher.** The left list shows one space at a time or Everything; each space keeps its own tabs and pins.
   Built on `WorkItem.group`, `projectOf` and `byProject`. The Projects app stays as it is.
2. **A space holds things.** `ProjectInfo.items` (references, as the launcher's Recent keeps them); "Add to this
   space" on a tab and in each app's list menu; things made while a space shows join it.
3. **The Desk in a space:** its things, what changed, what waits, its threads.
4. **Mobius in a space:** context and rules follow the space showing.
5. **Apps' lists narrow to the space.** Docs, Notes, Sheets, Slides first.
6. **Tracking into Tasks.** Then the Browser's spaces fold in.
7. **The Projects app is retired,** with what it stored carried over (`projects.json`), once 1 to 6 hold. Done:
   see What moves where.

Each step is one pull request with screenshots, and can stop there without leaving a half-built thing.

## Open questions

- The name: Spaces, or keep Projects.
- Whether the top row of tabs (View › Tabs › Top) shows a switcher too, or only the list at the left does.
- Sharing a space with a team (its files, chat and calendar) is the natural later form of a team workspace. Not in
  this plan.
