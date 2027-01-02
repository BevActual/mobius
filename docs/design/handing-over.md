# Handing work from one app to another

Step 3 of the plan in [app-cards.md](app-cards.md). Andrew agreed to the step on 30 December 2026; the choices are the builder's, with the Desk's.

**Built:** `words` (formatted, in Markdown), into Docs and Notes; `useIn(parcels, { into })` puts them straight into a thing that is open. Under an answer from Mobius the button says where: **Add to Report** with that document open beside it, **Use in…** otherwise. Words selected on a web page (right-click, or Selected text… in the page's menu) go quoted with a link back, and as their `lines` where an app takes those. They are asked for with `stay`: into a document or a note they are written at its end without opening it, so that the next words can be picked where these were, and the Browser's bar says **Added to Report** with **Open** beside it. A new document of them is called "Notes on" and the page's name (`from.fresh`). `lines`, picked in a note, on a whiteboard, in an email (right-click) or as a message, into Docs, Slides, Notes and Whiteboard. Lines become tasks
with the "Make a task" those apps have. `picture`, from Photo, CAD, Circuits, Design, 3D, Paint and Whiteboard into Docs, Slides, Notes and Whiteboard, in a list or from a card on the
Desk. Pictures and lines go into a new email too: a draft with the picture attached or the lines as a list, which the person sends.
Mail takes no `words` yet, as its message box has no tables, and Messages nothing, as it sends a file the moment it is attached. `table`, from cells picked in Sheets, a whole sheet or a table of a database, into Docs, Notes, Slides and Sheets: with its
header, its numbers on the right, and in Sheets on a new sheet as plain numbers. A slide has room for 20 rows; past what a place has room for, it says so and puts nothing in. A table or picked lines go out of Docs (right-click) and Notes (its Table menu) too, and out of
Slides a slide's words, a table, or a chart's numbers. A workbook's chart goes to Slides with its numbers (`chart` of the parcel), and is drawn there as the deck's own; other apps get its picture. Calendar takes `lines` as a new event: the line that says
when is its name, the others its notes, and it waits in its form until the person presses Add. An event and a whole email go out too, as a heading
with their facts in a page. A parcel can have several forms at once; each app is given the first it takes, `words` before `table`, `lines` and `picture`.
A new sheet is taken out again by the first step of undo there, unless it was changed since; a workbook made for it goes to the Trash.
Of a day said with its day of the week, "Monday December 28", the year is the one that fits, also when the day has been; when none fits, the form says so.

`film`, `sound` and `shape`: Video, Motion, 3D and Paint's animations give a film, Music a song, 3D, CAD and Rooms a shape. Video takes a film or a picture at the end of its cut
(the film, of what gives both) and a sound under it, Music a sound on a track of its own, Slides a film, 3D a shape at its true size, and Notes and Mail the files. CAD, Rooms and 3D give
a picture too. These are made only once the person has said where: the dialog says how far it is, and Cancel stops it with nothing changed. A shape
in a new scene takes the place of the cube the scene starts with. A song's MP3 stays in Exports, and a Paint animation with
sounds gives no film, as its film would be silent. Paint's film over Video's shots, Recorder's draft in Mail and "Send to Video" in 3D and Paint stay
as they are: each does something a copy at the end does not.
**Remembers where it came from:** a number copied from Sheets or a notebook's output, a figure a notebook's code drew, and a workbook's chart, into Docs (`number-source.ts`, `notebook-figure.ts`, `sheet-chart.ts`, `doc-from.ts`).
The document offers the new one when the source changes, and changes nothing by itself. Every copy that leaves is without the links. Andrew picked this on 31 December 2026.

**Not yet:** a drag from card to card, and the same for whole tables and the charts Mobius draws from a notebook's table.

## What there is today
Each pair of apps has its own code. Recorder writes a draft in Mail, 3D and Paint write into Video, Rooms makes a 3D scene, the
Browser clips into Notes, Whiteboard, Calendar, Mail and Messages make tasks. Three shared parts exist already and stay:
`pickFromMobius` (ask for a file kept in Mobius), `file-out.ts` (a file as others take it) and `goes-with.ts` (what came from what).
So a pair nobody wrote does not exist. The new person met these:
- A CAD, Photo or Circuits picture can't go on a slide or into a document without the computer's file dialog.
- Three lines picked in Notes became one task, though Whiteboard makes three. A message can't become a task or a note.
- Stickies have no way out to a document, slides or tasks (tasks came since).
- A range put from Sheets into Docs loses its header row and its numbers' side, and has no link back.
- Email works from Docs and Slides, not from CAD, Photo, Notes or Whiteboard.

## The idea
An app says once what it can give and what it can take. Every pair that fits then works, with one menu, one drag and one paste.

**What travels: a parcel.** Where it came from (the thing's key and title, `things.ts`) and what it can be, best first:

| Form | Is | Given by, for example | Taken as |
| --- | --- | --- | --- |
| `lines` | separate short lines, each with a day if it says one | Notes, Whiteboard, Mail, Messages | tasks, stickies, bullets on a slide |
| `text` | written text with headings and lists | Docs, Notes, Mail, Browser | a document, a note, a draft |
| `table` | rows with a header, and what is a number | Sheets, Database, Mail's CSV | a table in Docs or Slides, a sheet |
| `picture` | a picture, with its size | Photo, Paint, Design, CAD, 3D, Circuits, Rooms, charts | on a page, slide, board, layer |
| `film`, `sound` | a clip | 3D, Paint, Motion, Recorder, Music | Video's cut, a Music track, a slide |
| `shape` | a solid or a model | CAD, 3D, Rooms | an object in 3D, a part in Rooms |
| `file` | the file as other programs take it | all that `goesOut` | attached in Mail or Messages, kept in Files |

A person is not a form at first: Contacts has its own ways in, and they work. A time is said in `lines`.

**On the card**: `"gives": ["picture", "file"]` and `"takes": [{ "form": "picture", "as": "On a new slide", "new": "A new deck" }]`.
A test holds that each form named has code, and that an app that gives and takes nothing says why.

A card's `gives` is what a whole thing gives, as from its card on the Desk. What is picked in a thing is given by that app's own menu.

**In the code**, all in `apps/desktop/src/common/between/`:
- `handing.ts`: the parcel, `useIn(parcels)` that asks where, `useInEntry` for an app's Share, and `givesOf`, `takersOf` and `fits`, which answer from the cards.
- `work-picture.ts`: anything kept in the workspace as a parcel, by its path. An app that has something nearer to hand (the view as it is turned, the
  frame that is picked) makes its own parcel.
- `useHanded.ts`: what an app that takes calls. The thing opens first, then its app is given the files or the lines and puts them in as it would its own, so
  its own Ctrl+Z takes them out. What was meant for a thing that did not open is let go after half a minute.

**What the person sees**: one entry, **Use in…**, in the thing's menu, in the bar's Share, and in the menu of what is picked. It lists the
things open beside you first, then a new one in each app that fits. Three at most before "More". The same take answers a drag from one app
or card to another, and a paste.

## Rules
1. It is a copy. It remembers where it came from (`with`, as events do now), so "Goes with this" works both ways. Nothing changes by itself: a number or
   figure whose source changed is offered, and the person keeps it or not.
2. Nothing leaves the computer by it: Mail and Messages take it into a draft, and the person sends.
3. One undo takes the whole of it back, and the app it went to says where it is, with Open.
4. Only the person's own hand does this. Mobius goes on with the tools it has, and its rules about apps and spaces hold as they do. No new tool.
5. An app never reads another app's file. It gets a parcel. `borders.test.ts` then loses the pairs that were only for this.

## Settled with the Desk (30 December 2026)
- The name is **Use in…**. On a card's menu it stands after Pin and "Add to a space", before Close, and only when something fits. In an app it is in Share
  and in the menu of what is picked.
- A parcel holds a list: three photos go into one document. A thread's answer gives too, in several forms at once.
- `fits(forms, takes)` answers at once from the cards alone, so a drag can say what will happen before the drop. Every drag is also in the menu.
- After a take: the thing opens, or a line with Open and Undo.

## Order
1. The parcel, the two card fields, the menu, and `picture` from Photo, CAD, Circuits, Design, 3D and Paint into Docs, Slides, Notes and Whiteboard.
2. `lines` from Notes, Mail, Messages and Whiteboard into Tasks, Notes and Slides.
3. `file` into Mail and Messages, from every app that has something to send.
4. `table` from Sheets and Database into Docs, Slides and Sheets.
5. `film`, `sound` and `shape`, taking over the ways that are there.
