# An app, with the Desk on

The Desk is where work starts, is found and is picked up again. An app is the tool that opens around one thing, and
hands you back to the Desk. Andrew, 30 December 2026: "with the desk now the centeral hub shouldnt that change things
for apps?", then "go ahead" to the four parts below, for Docs, Sheets, Slides, Mail and Calendar first. The studio
apps follow once those have been used.

With the Desk off, every app stays as it is. Nothing an app can do goes away: what a page of its own offered has a place
on the Desk or in the app before that page goes.

## 1. Opening

- **An app opens on a thing**, the one last used in the space showing. It has no page of its own for choosing.
- **With nothing to open, or once its last thing was closed, the Desk shows the app's shelf**
  (`window/desk/DeskShelf.tsx`) and the app stays closed: a new one, what a new one can start from (the person's own
  templates first), and what there is, with the field finding among them. What was closed last is first there, and
  doesn't open again by itself. The shelf is also one press away in All apps, under New, and each start is found by its
  name in the field ("Invoice").
- **What is made in a space is the space's**, and is made only when chosen, so looking in an app leaves nothing behind.
- **An app whose list is the work opens on the list**: Mail, Messages, Calendar, Files, Contacts and Passwords. New email and
  New event are in All apps beside the others.
- **In a split, and in a window of its own**, an app with nothing open still says so in its half, as there is no Desk to
  go to without losing the other side. So it does when the thing open was just put in the Trash, where Undo is.

To give an app a shelf: its name in `SHELVES` (`desk-shelf.ts`), its starts and its list in `DeskShelf.tsx`, how one is
made in `startFrom` (`useShortcuts.tsx`), and a row in `desk.spec.ts`.

## 2. Its cards on the Desk

- **The thing itself is the first card**: its picture under Carry on and Open. Every app has that already.
- **A widget is for what is looked at often and rarely opened**: today's events, mail to answer, a list to tick, the numbers
  that matter. It is live, opens the real place, and does the one small thing there is to do (a tick) in place.
- **Only the person puts one there**: by adding it on the Desk, by "Keep on the Desk" in the app, or by keeping a card
  Mobius made. No app adds one by itself, and none moves by itself.
- **Each thing is said once.** What waits for an answer is in Needs you, and what is next is in Today, so a widget is not a
  second copy of those until the person wants one.
- **Add a widget** is in the space's menu and at the end of the row of widgets. It offers what each app can show, then which
  one: which list, whose mail, which day. A widget's menu changes that later, and its name opens the real place.
- **Kept from inside an app**, where the thing is: "Keep its checklist on the Desk" under a document's name, "Keep on the
  Desk" on chosen cells in a sheet. It follows its file when that is renamed or moved, and its cells when rows or columns
  come or go. A tick or a number changed on either side shows on the other. These need a place, so a model can't ask for
  them (`"by": "person"`); it has its own cards.
- **An app says what it can show** on its card, `shows` in `packages/shared/apps/<id>.json`; it is drawn in
  `common/made/MadeParts.tsx`. The same parts serve a widget and a card Mobius makes ([Made for you](made-for-you.md)).

## 3. Passing work on

What is picked in one app goes straight to another: "Use in…", "Make an event…". The rules are in
[Handing work over](handing-over.md). Here it matters that what was handed over opens around the thing it went into, in
the same space, with Undo.

## 4. The tools inside

- **The bar has what is used all day**, as icons, in the one order ([Apps without a side bar](desk.md#apps-without-a-side-bar)).
- **What fits the thing picked stands beside it** and goes with it: words, a picture, a table, a cell, a slide's box.
- **The full set is one press away and can stay open** at the side for heavy work. The app remembers that. A tool's small
  panel says "Keep open at the side" (`side` on a `BarTool`): there it is one column with everything the panel had
  behind a second step, it stays through any number of choices, and the keys stay in the page or the cells. The same tool
  puts it away.
- **What is done to the whole thing is under its name**: other things of the kind, earlier versions, page, other formats.

### The parts

Shared by every app (`src/ui`), so none makes its own:

- **Settings beside what is chosen** (`beside` on `PanelTab`): a card over the work at its right that comes with the choice,
  has the thing's name on it and goes when nothing is chosen. Put away, it comes again with the next thing. Its first
  button keeps it in a column at the side, where it stays and shows what the whole file has while nothing is chosen.
  What it is made of is in `BesideCard.tsx`, in one order: small pictures to press (`Pictures`), colors (`Colors`), the two or
  three settings used most as thin sliders, the rest one press away, and last a field to say what to change (`onSay`, with
  `sayHint` where "Say what to change" doesn't fit). What is said there goes to Mobius with the thing it is about.
- **Tools at the foot** (`FootTools`) on a canvas: what makes things. People look for these there, and the bar keeps what
  is for the whole file. With `words`, names stand under things few know by their picture (a resistor, a shelf).
- **One field at the foot** (`FootField`) where an app takes words: to add in Tasks and Calendar, to find in Files and
  Database. In it stands an example of what can be said. `SayField` is the same field with a
  microphone in it, so what is said is typed there. The last row ends above it (`--foot-room`).
- **A step back of the app's own** (`useStepBack`): an open note goes back to all notes first. The arrow at the top left
  then goes there and says so when pointed at; the keys for the Desk still go to the Desk, which is also a row in the app icon's menu.
- **A name the app draws itself** (`OneBarName`): the Browser's address opens the menu of the page, and the app icon has only what else is open.
  A list that opens over the page can ask for its own width (`overWidth`).

- **The open thread** stands beside the app. From 861 to 1100 px the app ends where the thread begins (`foot.css`), so nothing
  in it has to know; in a smaller window the thread slides over it, and what floats at the foot keeps to `--covered`.

A tool that moves to the foot stays in the list Ctrl+K finds tools in. With the Desk off (`useNoSide()` is false) the tools are in the bar and
the settings in their column, as before.

### The corner

Andrew, 31 December 2026: "we have this desk button and the title of what we sre working on should we simplify that with
buttons", then "Id go c" to three drawings: no name in any app. The same evening, to the app's own icon in color in place of a page: "C but
maybe that icon seperated from the back button".

- **Two buttons**: a round one with an arrow back, and one with the app's own icon, in its color as on the Desk, and a small
  arrow down. They are as wide in every app and with every file, so the tools after them never move.
- **The arrow** goes one step back: inside the app (`useStepBack`), else to the space or the Desk. Its tip says where.
- **The app icon** says the name when pointed at and to a screen reader ("File: Build brief"). Its menu starts with the name, the
  folder and whether it is saved; then **Also open** (five at most), the Desk, and Find or open; then what is done to the whole thing, without what can't be done now.
- **Trouble shows by itself**: "Not saved" and "Changed elsewhere" stand beside the icon in words. Saved says nothing.
- **The window's own title** keeps the name, for the taskbar.
- A thread keeps its name in its own bar: it is a page of the Desk, not an app.
- **In code**: `corner` of `AppFrame`, `DeskBack` with a `page`, `deskPlaces`.

### The window's own buttons

Andrew, 31 December 2026: "Should we shift minimize open close up so it dosent interfere with our top row", then "A thin strip
of their own, on top".

- On Windows and Linux minimize, maximize and close stand in a strip of 28 px over the tools, in every app, in Settings and on the
  Desk. Nothing else goes in it; it moves the window, and close reaches the very corner. On a Mac the system's own stay where they are.
- **In code** the strip is part of the bar (`data-strip` in `new-look.css`): `--bar-h` holds both, so a page runs up under them and
  starts below them as it did below the bar. Nothing measures from the top of the window with a number of its own.

### The list at the left

Andrew, 31 December 2026: "should we identify other apps we need this in", "We can look at making it a collapsable as well", then
"All six". It replaces the rule that only Mail, Messages, Contacts and Passwords keep a list.

- **It stands where a person goes between many places of their own**: Notes' notebooks, Tasks' lists, Files' places, Code's files,
  Photo's albums while no photo is open, Finance's accounts, Database's tables once there are two, Music's sounds and
  loops. Where one stays in one thing (a document, a picture) it only takes room, and the Desk already finds the next thing.
  Mail, Messages, Contacts and Passwords have theirs as before.
- **The Browser's tabs too** (Andrew, 1 January 2027: "the side tabs should feel like the other apps"). While the list stands, the bar
  has the open page's address alone; folded, the other pages come back beside it (`PageRow.tsx`). Beside another app the tabs open over
  the page, so it keeps the pane's room.
- **On the page's own ground**: no gray column, no header, no line. What is chosen is `--row-pick`.
- **It folds away in one way**: the button after the name in the bar, Alt+L or Ctrl+\ (in Code Ctrl+\ splits an open
  file; in Mail, Contacts and Passwords it opens the places over the page, as before). The
  page takes the room, and the choice is kept with the app's layout, so Reset layout brings the list back. A list that is
  the only thing on the page never folds. The page says itself what was chosen in the list, for when it is folded.
- **Below 800 px** (`LIST_FITS`), a split half included, the same button and keys open the list over the page; it goes once
  something in it is chosen.
- **In code**: an app's list panel takes `stands` (`useLayout.tsx`) and `PanelLayout.tsx` does the rest; an app that draws its own
  list calls `useSideList` (Notes) or `useListFolded` (Mail, Contacts, Passwords). Looking for something brings a folded
  list back until the search is closed. An app's Search that is in its list goes there with `panels.seek('list')`, so it
  never folds the list by mistake.

### The look

Photo and Paint are the measure: Andrew, 31 December 2026, "Photo seems the most modern with its controls", then "We need to
look at how we would make the other apps feel more modern as well", and "Yes, all of it" to the drawings.

- **Ground and space part things, not lines.** The light theme is a neutral white and gray. The chosen row is `--row-pick`, a
  group of things is `--group`; neither has an edge. A line is left only where the eye has to follow it: a table of numbers,
  the hours of a day.
- **Color says what kind a thing is, or how it stands**: a list's circle, a calendar's event, a budget's tile, a state's
  label. It is a light ground of the color with the word nearly in ink on it. The bar, the text and the main button stay
  without color.
- **One thing on a page is large**: the day, what is left this month, a subject. The rest is of two sizes.
- **Lists are rows of 60 to 76 px** with a face, a picture or a sign of 40 to 42 px, the name in ink and one quiet line under it.
- **One dark button** where there is one main thing to do; the others are soft.
- **What Mobius changed** has a thin mark at its side and a light tint on what is new.

A field on a card that already has a ground of its own says so with the class `bare`, so it gets no second one.

## Where each app is

| App | Opening | Cards | Tools |
| --- | --- | --- | --- |
| Docs | Shelf | A document's list to tick | Style can stay open at the side |
| Sheets | Shelf | Chosen cells | Style can stay open at the side; sums and charts at the foot |
| Slides | Shelf | The deck itself | Font, size and color beside the chosen box; Format can stay open at the side |
| Mail | On its list: what needs an answer, then the rest | Mail to answer | The reply at an email's foot |
| Rooms | On its last home | The home itself | Tools and furniture at the foot, settings beside the piece |
| Calendar | On its days, today the widest | A day, the next seven days | A sentence at the foot adds an event |
| 3D | On its last scene | The scene itself | Tools at the left, three looks and the timeline in the bar, the picture at the foot; what is chosen in a card whose row of icons shows one part of it at a time; what is in the scene in a small card below it (either can stay open at the side) |
| Design | On its last design | As before | Drawing tools at the foot, settings beside the layer, Try it in the bar |
| Circuits | On its last circuit | As before | Parts at the foot, Run beside them, and a card with what it does while it runs |
| Finance | On the month | As before | A sentence at the foot adds what was spent |
| Page layout | On its last pages | As before | Pages in a strip at the foot, settings beside what is chosen |
| Browser | On its open pages | As before | The tabs stand at the left and fold away; folded, the pages stand in the bar, the open one as its address |
| Contacts | On who you were in touch with lately | As before | How to reach them first on the card |
| Passwords | On the logins used lately | None, on purpose | Open and sign in first on the card |
| Notes | On all its notes, as a wall of cards; a card, a tab, search or a link goes straight to the note | The note itself | Text tools at the foot; notebooks at the left, beside the wall and the open note (Andrew, December 31), under the name in a small window |
| Code | On its last file, or the project | As before | Run, the tests, changes and Terminal in one capsule at the foot; files and branches at the left; Mobius's changes answered under their own lines; the list, Changes and the bottom panels can stay open |
| Video | On its last film | None yet | Cut, words, voice and Add over the timeline, the shot's settings beside it, words to cross out once what was said is known. An empty film offers a title card, a file from this computer and work from Mobius; files dropped on the timeline are shots where they fall |
| Motion | On its last animation | None yet | Text, shapes and Add over the timeline, the chosen move's line, bounce and length beside the stage |
| Recorder | On what will be recorded, with the newest at the foot; the list, a tab or search goes straight to a recording | None yet | One row under the picture: what, camera, voice, sound, Record; marks at the foot of a screenshot; the rest under the name |
| Play | On what you want to play, with two games that already play; then on its last game | None yet | Build, Rules and Play in the bar; what the game is made of at the foot while building; what is chosen in a card beside it; the game to the window's edge |
