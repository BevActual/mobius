# Saving

What people make in Mobius is files on their own computer. Three rules keep them safe: a file is written whole or not at
all, a new version copies what was there before it opens it, and a file that can't be read is never written over.

## Writing a file

Use `crates/mobius-save` for every file that holds something of a person's:

| Call | For |
| --- | --- |
| `whole(path, bytes)` | Any file |
| `with(path, \|out\| …)` | A large file, written a piece at a time |
| `json(path, &value)`, `json_pretty` | JSON |
| `keep(path, &value)` | JSON where there is no one to tell when it fails; the log says so |
| `read_json(path)`, `read_text(path)` | Reading it back |

The bytes go to a hidden file beside the target, are put on the disk, and only then get its name. A crash, a full disk
or a power cut leaves the old file or the new one. The unfinished file ends in `.mobius-tmp`, which lists, checkpoints and
sync leave out.

`read_json` and `read_text` give nothing when the file can't be understood, and remember that: the next write moves the
old file aside as `<name>.unreadable-<time>`, so nobody's list is lost to one bad byte.

`crates/mobius-save/tests/one_way.rs` fails when what ships writes a file with `fs::write` or `File::create`. Its list
names the places that may, with why half a file does no harm there: logs, temporary files, checked downloads. The counts
may only go down.

## A file that is renamed while it is open

What is open goes on in the file where it is now, and the old file is not made again. Two sides see to it:

- The engine remembers what moved while it runs (`bridge/moved.rs`). A save or a read from a window that still names the old
  path goes to the new one (`follows`), if nothing is at the old path and the thing is at the new one. A save and a move take
  turns (`saving::turn`), so neither falls between the other's steps.
- The window hears `files.onMoved` and the open page, sheet, file, database, picture or photo takes its new name in place, with
  its caret, what is typed and not saved, and its undo (`common/library/moved.ts`, `followTo` in `useNotes.ts`).

An app that keeps something open by its path or name listens to `onMoved`, and is added to `named_by` in `moved.rs` when its
calls name things in a way of their own. `e2e/window/renamed-while-open.spec.ts` renames in each app while something is open.

## A file another program changes while it is open

Nobody tells Mobius: the workspace is not watched. A save carries the date of the version its text was made from, never the
file's newest, so the engine refuses one made from an older version, and the window then puts the two together from the
words both started from (`mergeIn` in `useNotes.ts`, `text-merge.ts`; a deck slide by slide where its words cannot tell).
Where both changed the same words, the person chooses, and the one not chosen is kept. What they typed is
written down as soon as the question appears (`setAside`), so a crash meanwhile costs nothing: among the page's versions in
Notes and Docs, elsewhere as a copy beside it, which goes again if they keep their own. Coming back to the window reads the
open page again. An app that holds on to what is being typed (a slide in Slides) lets go of it when the text becomes one it
did not write, or the next key puts the words from before back over theirs.

A save that went through can still be written over a moment later, by a program that had read the file before it. So before
the file's words take the place of the page's, what was typed here since the page was read is looked for in them
(`keepOverwritten`): when some of it is missing, the page as it was saved goes among its versions, or beside it as a copy, and one line says so with
a button that shows it (`window/WordsKept.tsx`). The question of which version to keep is asked over the page in Notes,
Docs and Slides; for the other apps on `useNotes` the same file asks it, and an app new to it is added to its list in `App.tsx`.

A page open live (`docs/design/live-documents.md`) is a copy in the engine that can outlive the page that made it, over a
reload or into another window. The owner tells the engine what the file held each time it reads or writes it
(`live.fileIs`); a window taking the copy over goes on from that (`live.file`, `follow` in `useNotes.ts`), so only what
was typed and not saved counts as a change, and the file is looked at before it is written. `e2e/window/changed-outside.spec.ts`
has the cases.

## What belongs to a file goes with it

Some apps keep things beside a file, under its name: a photo's edits, a page's pictures, comments and versions, a database's
choices and links. A file renamed or moved by its path, in Files or with Mobius's file tools, takes them along
(`files/along.rs`), and Discard brings them back. A file that was only renamed and
written on since gets its old name back with the newer words. One whose old name is taken stays where it is, with all that belongs
to it, and the answer names it under `kept` (`assistant/going_back.rs`, which every way of putting back goes through: a turn's Undo, a
step's, Discard, Rewind and its Undo, a job's). What goes back is written before anything is taken away. What a card names in `beside` follows, is left out of Files' lists, and needs
nothing more. A workbook moved into a folder of `sheets`, where Sheets would not find it, is refused with a sentence that says
why. Edits left behind before 0.1.53 stay in the album; nothing says for sure whose
they were, so they come back only when a photo of that name does.

## Changing how something is kept

- **JSON**: read the old shape as well as the new one (`#[serde(default)]`, or an enum of both), and write the new one.
- **SQLite**: every step of an upgrade in one transaction, with `user_version` set in the same one.
- **Documents**: never rewritten because the version changed, only when the person or Mobius changes them.

## Work in the middle

What writes many files at once can be cut off half way by a power cut. `under-way.json` (`assistant/under_way.rs`) says
what has begun: each step of a turn, until what it wrote is on the turn's list, and an Undo, Discard or Rewind, until all
of it is back. The next start (`Bridge::finish_cut_off`) ends the turns that never ended, with their changes offered to
keep or discard, and finishes what was being put back.

## Before a new version

`mobius_save::before_update::look` runs at start, before anything is opened. When another version had the data folder
last, it copies the settings, accounts, lists and databases into `backups/<time> before <version>`, with a note that says
how to go back. The last three copies are kept. The workspace gets a checkpoint, "Before Mobius <version>". The copy holds
`last-version` as it was, so after going back the next update makes a copy again.

When the copy can't be made (a full disk), Mobius starts all the same, says so at the top of the window, and tries again
the next time. That later copy holds what the new version has already changed, so it is called `<time> after opening in
<version>` and its note says so. `opened-uncopied` names the version until there is a copy.

Left out of the copy: documents, the search index (made again from them), models, mail that the server has too, logs, and the pages the person visited, since
clearing the history must clear all of it. A new file of a person's in a subfolder of the data folder needs a line in
`INNER` in `before_update.rs`.

## Backing up everything

`mobius_save::backup` copies what is in Mobius to a folder the person chooses, every night or every week, and goes back to
one (Settings › Storage and backup; the calls and the clock are in `bridge/calls/backup.rs`).

```
<chosen>/Mobius backup/<computer>/
  Files/            the workspace, as it was the last time
  Mobius/           the files the copy before a new version also takes: settings, lists, databases
  Earlier/<id>/     what backup <id> replaced or found gone, in the same two folders
  Lists/<id>.json   what belongs to backup <id>: every file with its size and time. Written last
```

- A file as it was in a backup is in the first `Earlier` folder after it that holds the file, or else in `Files` or `Mobius`.
  So nothing is copied twice, a backup cut off half way spoils none before it, and the folder can be read without Mobius.
- Databases are copied with `VACUUM INTO` while they are open. 30 backups are kept.
- Never copied: vaults (`passwords`, `.kdbx`), anything named after a secret or a key, sign-ins and ties to other computers
  (`TIES`), values typed as `env` or `headers` in `mcp.json`, visited pages, models and `node_modules`. A new file in the
  data folder that holds a key needs a line in `TIES`. Keys belong in the system's own store, which is not in the folder.
- Going back happens at the next start, before anything is opened and before the copy for a new version (`start.rs`). All of
  it is first copied into `.going-back` in the data folder; only then does each file take its place, and what was there moves
  to `backups/<time> before going back`, a new folder each time, which `whole.json` names and no later copy takes away. A start
  that is cut off goes on with it at the next one. Files made since stay. What is there now is backed up before the person is
  asked to restart, so they can come back to it; not when the backup is from another folder or computer, where that folder
  in `backups` is all there is.
- A folder that can't be read is missed, not gone: the files the last backup has of it stay in the next one.
- After a week without one while they are on, the window says so (`NoBackupNotice`).

## Data from released versions

`crates/mobius-host/tests/fixtures/older/<version>/` holds a small data folder that a released version made, and what it
answered about it. `cargo test -p mobius-host --test older_data` opens each with the Mobius of today, twice, and checks
that every answer is still there, that nothing was found unreadable, and that the copy goes back.

To add a version, after a release that changed how something is kept:

```bash
git worktree add --detach ../mobius-0.1.47 v0.1.47
(cd ../mobius-0.1.47 && cargo build -p mobius-cored && cargo build -p mobius-host --bin mobius-dev-bridge --features dev-bridge)
node scripts/older-data.mjs ../mobius-0.1.47/target/debug/mobius-dev-bridge 0.1.47
```

An app that keeps something new gets a call in `scripts/older-data.mjs`.
