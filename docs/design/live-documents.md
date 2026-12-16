# Live documents

Andrew approved this on 2026-12-16: one live copy of each open document, with its undo, used by every tab and window
that shows it. Docs and Notes come first, then Sheets, Slides, Board and Design. It goes with one tab per file
(work-tabs.md) and with idle tabs resting without losing undo.

## What a person sees

- An edit typed in a second window shows in the main window at once. Nobody is asked about "changed elsewhere".
- Ctrl+Z in a window takes back what was typed in that window. Changes from the other window stay.
- Closing either window loses nothing. Visiting another app and coming back keeps the undo history.

## How it works

The host is the authority (`crates/mobius-host/src/live_docs.rs`). It uses ProseMirror's collab model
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

`apps/desktop/src/live-document.ts` holds two things:

- `LiveDocument`, the sync itself, tested in `live-document.test.ts` with two editors and the host's protocol in
  memory.
- `useLiveDocument(editor, path)` for a Tiptap editor, which returns `{ owner, live }`. While `owner` is false, the app
  doesn't save the file and leaves reloads to the owner. The editor should already show the file when the hook
  starts. Outside the app (the preview), the hook does nothing and the editor owns its file.

The bridge is `window.mobius.live`: `join`, `seed`, `push`, `since`, `compact`, `leave`, `alive`, `onSteps` and
`onOwner`. `e2e/live-documents.spec.ts` checks it through the real host.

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
undo history kept for it (`editor-load.ts`). `e2e/live-notes.spec.ts` plays the second window with a second client of
the host's copy.
