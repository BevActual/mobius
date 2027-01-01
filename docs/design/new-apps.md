# New apps: Rooms, Notebook, Money, Forms, Cards, Media, Passwords, Type

Andrew approved the proposed apps on 9 December 2026: "We can add the proposed apps". This page is the short plan
each one starts from: what it is, what its first round builds, where its files live, what Mobius does in it, what it
competes with, and what code it may use.

They are built as every app is: one at a time, a branch and a pull request per round, with tests and screenshots.

Licences follow [licences.md](../reference/licences.md): only permissive code is embedded. Each round reads the
official pages it cites, and checks a licence again before adding the dependency. There is no Mobius server and
nothing that costs money.

**Order:**
1. Rooms
2. Notebook
3. Money
4. Forms
5. Cards
6. Media
7. Passwords
8. Type

This order comes after CAD's feature timeline, which is already promised.

The same evening also settled what is *not* a new app:

- **Textures** go in Scene: full PBR maps, a CC0 material library, maps from a photo, and a Texture Paint mode.
- **Templates** go in Design: posters, social posts, flyers and invitations that Mobius fills in.
- **Cutters and slicers** go in CAD and Design: SVG/DXF with cut and engrave layers, and "Open in your slicer".
- **RSS and newsletters** go in the Browser's Reader mode.
- **Dashboards**: Database's Views mode is now called Dashboards (#1362).
- **Circuits** was left out here, then taken up on 23 Dec 2026: [circuits.md](circuits.md).
- **Play** (games) was left out here, then taken up on 24 Dec 2026: [play.md](play.md).
- **Not now:** structural engineering (safety and liability).

## Rooms: houses and interiors

**What it is.** Design a home or a room:
- walls, doors, windows, floors, stairs and roofs on levels
- a floor plan that is a 3D model at the same time
- furniture, measured rooms and areas
- a picture or walk-through from 3D's renderer.

**Competes with:** SketchUp, Planner 5D, Sweet Home 3D, and Revit and ArchiCAD for the simple end.

**First round:**
- Levels with a floor height.
- Walls drawn by clicking corners. A wall has a thickness and a height, and corners join cleanly.
- Doors and windows dropped into a wall, which cut it.
- Rooms found from the walls, with name, area and floor finish.
- The plan in 2D with sizes, and the same model in 3D using 3D's view.
- Export: a picture, PDF/SVG of the plan, and glTF of the model.

**Second round (built):** furniture: 18 pieces (living, bedroom, kitchen, bathroom) built from boxes in our own code, so
the plan shows them from above and 3D, glTF and Scene build them; a piece near a wall stands back against it; sized,
turned and coloured in the Inspector.

**Third round (built):** stairs between levels (straight, L, U, spiral), a roof laid over the outer walls (gable, hip, shed,
flat), and the doors and windows as a list in Sheets.

**Later rounds:**
- more furniture, and CC0 models for it
- materials from 3D's library
- IFC export
- Mobius laying out a room from words.

**Files:** `rooms/<folder>/<home>.json`, in metres with z up, like Scene. Walls are lines with thickness, so a plan stays
light and editable rather than a mesh. The 3D model is built from the plan each time.

**Mobius:**
- Reads and writes the file.
- Can check it (rooms without a door, a window lower than its sill rule).
- Answers "how many square metres of flooring?".

**Code:**
- Own geometry for walls and openings, shared with CAD's sketch maths.
- 3D's renderer for 3D.
- IFC written by our own writer: it is a text format. web-ifc is MPL-2.0 if reading is wanted. IfcOpenShell is LGPL, so it is out.

**Size:** L.

## Notebook: notes, code and charts that run

**What it is.** Jupyter-style pages of text, code cells and their output: tables, charts and numbers. Mobius can
do an analysis in one and show its working.

**Competes with:** Jupyter, Hex, Observable, Deepnote.

**First round:**
- Cells of Markdown and code.
- Run one cell, or run all, with the output kept under the cell.
- JavaScript/TypeScript cells run in a sandboxed worker, with no access to the page or the network.
- SQL cells run on Database's tables and Sheets' ranges, read-only.
- Output as tables, plus charts through the shared `ui/Chart`.

**Second round (built):** Jupyter's command-mode keys (A/B, D D, M/Y, C/X/V, I I, 0 0), a cell menu (run above or
below, duplicate, turn into text or code, clear output), run times, a Variables panel (the kernel lists its names, never
started by asking), Clear all outputs, and export as a `# %%` script or one web page (no scripts run in it).

**Third round (built):** SQL cells on Sheets workbooks: `%%sql sheet:<workbook>` makes each sheet the query names a
table (its first filled row the column names, worked-out values typed) and `"Sheet!A1:D40"` a table of that range, in
an in-memory SQLite that only reads. The exported web page draws each charted table as a still SVG above its numbers.

**Later rounds:**
- Python through Jupyter's kernel protocol, for kernels the person already has (R, Julia). Mobius installs nothing.
- Mobius writing cells as dashed suggestions.

**Files:** `notebooks/<folder>/<name>.ipynb`. Jupyter's format is open and documented, so a notebook opens in Jupyter
or VS Code as it is.

**Mobius:** writes and runs cells, explains output, and turns a question about the person's data into a notebook.

**Code:**
- The page is our own.
- The Jupyter message protocol is documented.
- Pyodide is MPL-2.0 but needs wasm, which the shell's CSP does not allow, so Python goes through the person's own install.

**Size:** L.

## Finance (Money until 31 December 2026): accounts, budgets, receipts

**What it is.** Personal money, kept locally:
- accounts and transactions from the bank's export files
- categories and budgets
- recurring subscriptions found for you
- receipts attached to a transaction
- simple reports.

**Competes with:** YNAB, Monarch, Quicken, Actual Budget.

**First round:**
- Import CSV, OFX and QFX from a bank, guessing columns with a preview, and skipping duplicates.
- Accounts and balances.
- Categories, with rules ("Starbucks → Coffee") learned from what you change.
- Monthly budgets with what's left.
- Subscriptions found from repeats.
- Charts.

**Later rounds:**
- receipts from Mail or photos matched to transactions
- split transactions
- goals
- a yearly report for taxes.

There is no bank sign-in. Bank-feed services cost money, and they would hold the person's bank access.

**Files:** `money/<folder>/<book>.json` for the accounts, rules and budgets. Transactions are kept beside it in
`money/<folder>/<book> files/<year>.csv` (the same files folder every app's items use), so they open in Sheets or any
spreadsheet. Round 1 built this (see [the app guide](../apps/write-and-plan.md#finance)).

**Mobius:** answers "what did we spend on food last month?", suggests categories as dashed changes, and flags odd
charges. It never moves money.

**Code:**
- Our own OFX/QFX reader. OFX is a documented SGML/XML format.
- hledger and Ledger are GPL, so we use none of their code.

**Size:** M.

## Forms: surveys, sign-ups, quizzes, checklists

**What it is.** Build a form and collect its answers in a Sheets range or a Database table.

**Competes with:** Google Forms, Typeform, Microsoft Forms, Jotform.

**First round:**
- Questions: short and long text, one-of, many-of, scale, date, number, file, and yes/no.
- Required questions, and branching ("if No, skip to…").
- Fill a form in Mobius: intake forms, checklists and inspections. Each answer is a row.
- Quizzes with right answers and a score.
- A standalone HTML file of the form, to send or host anywhere, that gives its answers back as a file to import.

Collecting answers from strangers over the web needs a server. Mobius has none and stays solo, so live web collection
waits until there is an open way to do it (for example, the person's own WebDAV or a mail address that answers arrive at).

**Files:** `forms/<folder>/<form>.json`. Answers are kept beside it in `forms/<folder>/<form> files/answers.csv`, and
also go to the Sheets sheet or Database table the form names, if it names one. Round 1 built this (see
[the app guide](../apps/write-and-plan.md#forms)); the web page sends answers back as a file to bring in.

**Mobius:** drafts the questions from a sentence, and summarises the answers.

**Code:** our own.

**Size:** M.

## Cards: flashcards that come back when you're about to forget

**What it is.** Decks of flashcards with spaced repetition. Mobius makes cards from your Notes, Docs and Knowledge pages.

**Competes with:** Anki, Quizlet, RemNote.

**First round:**
- Decks and cards: front and back, cloze, pictures.
- Review with Again, Hard, Good and Easy, scheduled by FSRS (the open algorithm Anki now uses; fsrs-rs is BSD-3, to check).
- Today's count shown on Home.

**Second round (built):** Anki `.apkg`/`.colpkg` bring-in, read by our own code in the host (`cards_anki.rs`: SQLite
through rusqlite; newer packages' zstd through ruzstd, MIT; the media list's protobuf by hand), one deck per Anki deck
with cloze, tags and pictures; Progress gains days in a row, reviews a day and the cards forgotten most.

**Later rounds:**
- Anki's review history carried over (its revlog into FSRS), and sounds.
- Audio cards.
- Mobius suggesting cards while you read.

**Files:** `cards/<folder>/<deck>.json` for the cards, with the review history beside them in
`<deck> files/reviews.csv`. Round 1 built this (see [the app guide](../apps/write-and-plan.md#cards)); FSRS is our
own code from the published formulas, so no fsrs-rs dependency.

**Size:** M.

## Media: your own movies, music, podcasts and audiobooks

**What it is.** One library and player for media files the person owns, plus podcast feeds. Music here is for
listening; making music stays in Music.

**Competes with:** Plex, Apple Music/iTunes, VLC, Pocket Casts.

**First round:**
- Folders to watch.
- Library by kind: films and shows with posters from the file's own tags, music by artist and album, podcasts by feed, audiobooks with chapters.
- A player that remembers where you were, queues, and handles subtitles.
- Podcast subscriptions by RSS.

There is no DRM and no streaming service, and playback uses the web view's codecs.

**Files:** the media stays where it is; `media/library.json` holds what Media knows about it (podcasts, where each
item was left, playlists). Round 1 built this (see [the app guide](../apps/browse-and-find.md#media)). The folders
themselves are kept in Mobius's own data, not the workspace, so only the person's pick adds one and only audio and
video inside them is ever played. Audiobook chapters are the book's files in order, or (round 2) the chapters inside one `.m4b` or MP3; round 2
also added a sleep timer and the system's media keys. Transcripts wait for a later round, as do Mobius's "find the episode where…", posters from the web and live streams.

**Mobius:** "play something calm", "find the episode where they talk about X" (using transcripts made locally, as Video's are).

**Size:** M.

## Passwords: a vault of your own

**What it is.** Passwords, passkeys, one-time codes and secure notes, in an encrypted file only the person can open.
It fills in the Browser.

**Competes with:** 1Password, Bitwarden, KeePassXC.

The Browser's Chrome extensions already let people use their existing manager, so this is for people who want one
built in.

**First round:**
- A vault in the KeePass `.kdbx` format, so it opens in KeePassXC and other KeePass apps, opened with a main password and Windows Hello.
- Entries, a generator, and one-time codes.
- Fill in the Browser.
- Locks after a set time.

**Later rounds:**
- Passkeys.
- Breach checks through the k-anonymity API (free, sends no password).
- Import from other managers' CSV files.

**Mobius never sees a password.** The agent's tools can find that an entry exists, but they can never read its secret.

**Code:** the `keepass` crate (MIT, checked: 0.18.7; its crypto crates are MIT/Apache) for kdbx. KeePassXC is GPL,
so we use none of its code.

**Round 1 built** (see [the app guide](../apps/browse-and-find.md#passwords)): vaults (KDBX 4, Argon2id at 64 MiB),
entries and groups, the generator, one-time codes, copying from the host with the clipboard marked private and
cleared after 30 seconds, locking by hand, after a set time and on quit, and refusing to save over a vault changed
elsewhere. Filling in the Browser and imports came next. **Round 2:** the security check (weak, reused, and breached by
k-anonymity range lookups, only when asked) and the recycle bin. **Round 3:** key files (KeePass's XML 2.0, made where the
person chooses; its place is kept in Mobius's own settings, never the workspace). Still to come: Windows Hello to
unlock and passkeys.

**Size:** M, with a careful security review before it ships.

## Type: design fonts

**What it is.** Draw the letters of a typeface, space and kern them, and export a font that installs.

**Competes with:** Glyphs, FontLab, FontForge.

**First round:**
- Glyphs drawn with Design's pen and curves.
- Metrics: ascender, descender, side bearings.
- Kerning pairs.
- A test line in the font as you draw.
- Export OTF/TTF with `write-fonts` (Google's fontations, MIT/Apache-2.0, to check).
- UFO in and out.

**Later rounds:** variable fonts, components and accents, and an icon font from Design's icons.

**Files:** `type/<folder>/<family>.json`, one glyph a line, like every Mobius app's own file. UFO (an open format
that is a folder of small files) is what Type exports and brings in, not what it keeps: one JSON file is what Mobius
reads and writes well, and what file history shows one change at a time.

**Round 1 built** (see [the app guide](../apps/create.md#type)): glyphs drawn with a pen and point editing, metric
lines and side bearings, kerning pairs, a test line set in the font itself, TrueType export written by our own
compiler (type-ttf.ts, from the OpenType spec, checked with OTS and fontTools; we did not need `write-fonts`), and UFO 3
out and in. OTF (CFF outlines) waits for a later round.

**Size:** M. FontForge is GPL, so we use none of its code.

## What each first round ships with

Every new app ships with these, as Publish, Motion, CAD and Scene did:
- an AppId, folder and launcher entry
- the two-row toolbar with tabs (tools on the tab they belong to)
- an agent guide in `docs/agent/<app>.md`
- check tools where they help
- a docs/apps section
- unit tests and an e2e that walks the round
- screenshots in the pull request.
