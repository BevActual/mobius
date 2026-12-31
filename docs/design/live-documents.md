# Live documents

Andrew approved this on 2026-12-16: one live copy of each open document, with its undo, used by every tab and window
that shows it. Docs and Notes come first, then Sheets, Slides, Board and Design. It goes with one tab per file
(work-tabs.md) and with idle tabs resting without losing undo.

## What a person sees

- An edit typed in a second window shows in the main window at once. Nobody is asked about "changed elsewhere".
- Ctrl+Z in a window takes back what was typed in that window. Changes from the other window stay.
- Closing either window loses nothing. Visiting another app and coming back keeps the undo history.

## How it works

The host is the authority (`crates/mobius-host/src/sync/live_docs.rs`). It uses ProseMirror's collab model
(prosemirror-collab, MIT).

- **The copy.** A document is a base (the editor's document as JSON, at a version) plus the steps made since, in order.
- **Joining.** The first window to open a file reads it from disk and gives it as the base (`seed`). A later window
  starts from the base and the steps since, so it shows typing that hasn't been saved yet.
- **Pushing steps.** A window pushes its new steps with the version they were made on. They are taken only when that
  is still the latest version. Every window, the sender included, is then told (`mobius:live-steps`), and that is how
  the sender learns they were taken. A window that was turned down reads what it missed (`since`), rebases its own
  steps on it, and pushes again. Each window maps the other windows' steps through its own undo history, so undo
  stays per window.
- **The owner.** The owner is the window that has had the file open longest. It saves the file, and reads it again
  when something outside changes it (Mobius's tools, another program). The other windows only edit. The owner
  passes on when its window leaves the document, or when the window stops sending its keep-alive (every 5 s; the host
  forgets a window after 15 s of quiet). Every window is told (`mobius:live-owner`).
- **Compacting.** Every 200 steps the owner gives the host its document, so a window opening it later doesn't replay
  every step. Steps from before that base are kept for windows that are behind (up to 10,000).
- **Closing.** When the last window leaves, the copy is dropped. From then on the file on disk is the document again.

## For an app

`apps/desktop/src/editor/live-document.ts` holds two things:

- `LiveDocument`, the sync itself, tested in `live-document.test.ts` with two editors and the host's protocol in
  memory.
- `useLiveDocument(editor, path)` for a Tiptap editor, which returns `{ owner, live }`. While `owner` is false, the app
  doesn't save the file and leaves reloads to the owner. The editor should already show the file when the hook
  starts. Outside the app (the preview), the hook does nothing and the editor owns its file.

The bridge is `window.mobius.live`: `join`, `seed`, `push`, `since`, `compact`, `leave`, `alive`, `onSteps` and
`onOwner`. `e2e/sync/live-documents.spec.ts` checks it through the real host.

## Order

1. The store, the bridge and the hook (the Builder).
2. Docs and Notes on it (the Apps lead): the owner saves, and a page changed outside is reloaded by the owner only.
3. Sheets, Slides, Board and Design (the Apps lead). Each needs its own collab model where it isn't ProseMirror.

## Docs and Notes on it

Docs and Notes show one page after another in a single editor, so they don't use `useLiveDocument`. They use
`useLiveLink` (`live-editor.ts`), which they move by hand: `to(null)` before the next page goes into the editor (so
loading it is never an edit of the page being left), and `to('notes/<path>')` or `to('docs/<path>')` once the editor
shows that page. A page in Markdown, and a locked note, stay out of the live copy.

Owning the page is `useNotes`' `follow`:

- **Following** (another window owns the page): typing changes the text here and reaches the owner through the copy,
  but isn't saved here. A change on disk isn't read again here, since the owner does that and its steps arrive.
- **Taking over** (the owner window closed): this window reads the file's version, so its saves go on from there, and
  saves what the file doesn't have yet.
- **Leaving** (another app shown): the page is this window's own again and is read from the file.

Joining a copy another window already has replaces only what differs (`adopt`), so a page you come back to keeps the
undo history kept for it (`editor-load.ts`). `e2e/apps/notes/live-notes.spec.ts` plays the second window with a second client of
the host's copy.

## Decks, boards, designs and the other file apps

Slides, Board, Design, Publish, Motion, CAD, Scene, Rooms, Notebook, Forms, Cards and Type keep each file as one text
(Markdown or JSON) in `useNotes`. They share it through `LiveText` (`live-text.ts`), on the same host and bridge:

- **The copy is a text.** The base is the file's text and each step is one replacement `{ from, to, insert }`, the
  part between what two texts share at the start and at the end. `useNotes` joins `<kind>/<path>` while a page is
  open (`LIVE_TEXT_KINDS`), and any change to its text, typed or read again from the file, goes to the copy.
- **Steps made at once.** Each window keeps the text the host has confirmed and its own steps on top. A step from
  elsewhere is applied to the confirmed text and this window's steps are moved past it (`stepPast`), so every window
  ends on the same text in the host's order. Where both change the very same spot, the step put first wins. If the
  result is not a file the app can read (JSON that doesn't parse), this window's unconfirmed step gives way.
- **Owning the file** is the same `follow` as Docs and Notes: the owner saves, a window that isn't the owner doesn't,
  and the next window owns it when the owner closes.
- **Undo here takes back only what was done here.** These apps keep undo as whole texts (`useUndo`, and Slides' own
  steps). When a change from elsewhere arrives (`cameFrom`), each kept text gets the same change (`carried`): a JSON
  file by its values, with lists of things with ids merged by id, and other text line by line. If one can't be
  carried (the change elsewhere is on the very line this step changed), the history is dropped rather than undo
  putting back the other window's change.

`live-text.test.ts` checks the steps and two windows against the host's protocol in memory; `e2e/sync/live-text.spec.ts`
plays the second window for a board and a deck through the real host. Sheets (cells, not one text) is next.

## A tab at rest keeps its undo

A tab that isn't shown rests: its app's editor goes, and its undo history is kept for it (`KeptStates` for Docs and
Notes in `editor-load.ts`, `KeptSteps` for the rest). Until now that history was dropped if the file changed while
the tab rested (another window, Mobius, a sync), since it would have undone onto something else. Now the change is
brought into it:

- **Docs and Notes.** The kept state comes back, and the page as it is now goes on top of it as one change outside
  the history, only where it differs (`withChange`). The history maps through it, as it does for another window's
  steps.
- **Decks, boards, designs and the rest.** Their steps are whole texts, and each gets the same change (`carried`).
  Where one can't be carried, the history goes as before.

The same is done when a change from another computer reaches a page while it is being typed in: `mergeFile`
(`text-merge.ts`) puts both together from the text they started from, only the blocks that changed are put into the
editor (`withArrived`), so the caret stays in its words, and Undo still takes back only what was typed here.

So Ctrl+Z after coming back takes back what was done in that tab and leaves the other change in place.
`e2e/window/work-tabs.spec.ts` checks it for a note and a board.

