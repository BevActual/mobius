# The Desk

One place to start from, and to come back to. It takes over from Home, from the list of open work at the left and from
the launcher's window, which each did a part of the same job. The Desk is also the name of what is in no space yet,
which was called Everything.

**State: what Mobius opens to, for everyone.** Andrew, 31 December 2026: "We dont need the old home". There is no way back to
it, and a choice of it kept by an earlier version is not read. Its code went on the same day, with the two-row toolbar.
What came before is in [Home](../archive/home.md) and [work tabs](../archive/work-tabs.md). The Desk's code is in `apps/desktop/src/window/desk`.

## Rules

The first two are the calm rules that hold for [all of Mobius](guide.md#keeping-it-calm).

- **The person's own things never move or change size by themselves.** They are in the order they were pinned and
  opened, or last used. Mobius fills one place only, Made for you.
- **Each thing is said once.** What needs you is a row in Needs you and a mark on its card, and nowhere else. A thing in
  a space is on that space's Open, not on the Desk's.
- **A change waits until it is kept or discarded,** whichever thread made it and wherever that thread is now: its card
  says Needs you, and its app has Keep and Discard when it is opened (`useWaiting`, mobius/useWaiting.ts). Opening it is
  not an answer. One that nobody answers stops being said after seven days; a newer thread's change to the same thing
  takes its place. A card whose app Mobius was in, with nothing left to keep, says Changed until it is looked at.
  Needs you lists the same changes, an app at a time, also after Mobius was started again; in a space, those in the
  things it holds or has open (`fileInSpace`, window/work-tabs.ts).
- **A card is the thing itself**: the page, the picture, the last answer. Its app's icon and its name are under it, and on
  the Desk's own Overview the space it is kept in.
  A web page shows its site's icon.
- **A conversation with Mobius is a thread** in every word on the Desk. "Chat" is for talking with people, in Messages.
- **Nothing flashes.** Everything that moves uses one spring that doesn't bounce, for about half a second. With Reduce
  Motion, things only fade.
- **What can be done with the mouse can be done with the keys.** What shows on pointing at a row is there for the
  keyboard too.

## What is on it

- **The name**, top left: the space you are in. Pressing it lists the Desk and your spaces, how many things need you in
  each, New space, and the space's own settings. The Desk's number is all of them, as its Overview shows all of them.
  A swipe sideways goes to the space beside it. Past twelve spaces it lists those last used, and "Find a space" for the
  rest: Ctrl+K finds each space by its name.
- **What you look at decides the space.** Opening something that is kept in a space takes the window to that space, so
  the name at the top left is always the one the thing belongs to.
- **An app opened in a space shows that space's own.** Pressing Docs opens the document last used there, never another
  space's. With none there yet it opens with nothing in it. What is made there is the space's, in the folder its others
  are in, or in one with the space's name. The Browser shows the page used last there, or a new tab, and a page opened
  while the space shows is the space's.
  This holds for every app that keeps files: a photo, a picture, a film, a song, a workbook, a database, a code project.
  An app that opens something by itself (the newest design, the last song) opens nothing from outside the space, and
  what it shows with nothing open is the space's own ("Boards in Alder Cafe"). Everything else is one press away, in the
  list under the name. A photo looked at is not the space's until it is changed, pinned or put there, as with a note.
  A thing given another name or moved stays in its spaces.
  An event made there from words in an email or a note is in the space's Coming up, whichever calendar it went in.
- **A list of tasks is a space's** when it is the space's own list or among the things it holds (`listsOf`): what is due
  in it is on that space's Desk as well as on the whole one.
- **Overview and Open**, top right: two views of the same space. The Desk starts on Overview and a space on Open, and
  each remembers the one it was left in. Going between them, a card that is in both goes from one place to the other.
- **Overview**: Needs you (with the one button that answers each row, and the rest behind its menu), Today, or Coming
  up in a space, what Mobius is working on, or does next, the space's widgets, Carry on, and Made for you ([while you were away](#while-you-were-away), else the morning brief, and a card Mobius made:
  [Made for you](made-for-you.md)). Three rows show, and the rest on
  asking. A row of Needs you with something to see first (an email, a reply ready to go, what a job changed, what a thread
  wants to do) opens where it is: who it goes to, its words or its files, and the buttons that finish it. The other rows
  step out and give it their room, so nothing else on the Desk moves, and come back when it is done or closed (Esc, the
  cross or its name). Words Mobius wrote are changed there, behind Edit. Open goes to the thing itself. Carry on starts with what was used last, and
  says where you stopped in it ("Pricing: … first ten people", "Slide 3 of 12", "Page 40 of 96"): it opens there, after a
  restart too. What is said is kept on this computer (`src/common/pages/where-stopped.ts`), never for a locked note, and
  nothing is said of a thing at its start. The top cards are as tall
  as what they hold, so none stands half empty. A card shows what is inside: words, a first page, a picture, a song's
  tracks, a home's plan (an app says how its files are drawn in `src/covers.ts`). Mail's card says what is new
  in the inbox, whichever folder Mail was left in. A thread that stopped without an answer waits under Needs you, to be
  tried again or put away; work that only finished comes after what waits for an answer.
- **Widgets**: what the person kept, in one row, each space its own and the Desk its own. Keep on a card Mobius made puts
  it at the end of the row, where it goes on being live. A card's menu makes it wider, moves it or takes it off, and Undo
  brings it back; nothing else moves them. Four fit, or three beside Made for you, and the rest are behind Show all. The
  row is a dashboard's file (`views/`), so the dashboard pinned to Home is the Desk's row. With widgets, Carry on is a line
  of small pictures under them. Add a widget, at the row's end and in the menu under the space's name, brings one from an
  app ([Its cards on the Desk](apps-and-the-desk.md#2-its-cards-on-the-desk)).
- **Open**: what is open in the space, pinned things first, then one line that counts the rest of what it holds. A
  card's menu, or a right click, pins it, puts it in a space or closes it. Delete closes the card the keys are on.
  An app that was only looked in has no card, since All apps opens it just as well.
  A message being written has one in the space it is written in, though Mail itself is in none.
  The button beside the switch makes Open a compact list, a line a thing; each space remembers which it was.
- **How it moves** (Andrew, 30 December 2026: smoother and more fluid, "futuristic and useful"): everything goes from where
  it is to where it belongs on one spring (`desk-glide.ts`), whatever rearranged the page, and turns midway without
  stopping. Nothing appears or goes in a single frame: what is new comes up, what has gone leaves, a kept card travels
  into the row, the field becomes an answer's message box, and a card asked about widens into its answer and back (`about.ts`). No glow, blur or color bursts. A new part of the
  Overview gets `data-glide` with a name of its own. With Reduce Motion things only fade.
- **The field**, at the foot: the launcher's own list, opening upward. It finds, opens, does and asks. The same
  question typed again is asked again; its old thread is in the list above. In an app, Ctrl+K answers in the thread beside
  it. Typing anywhere
  on the Desk goes to it, and so does Ctrl+K.
  With no AI chosen yet, asking opens setup, and the words stay in the field until they are asked, changed or put away with
  Esc, also after Mobius was opened again (`launcher/unasked.ts`).
- **All apps**, the one button beside the field (Andrew, 30 December 2026: "just one button would do"; there was a row of
  the person's apps before): every app by name, with the field finding among them, and Activity,
  Changes, the Store and Settings at its foot. An app opened from a space opens in that space. New, at its top, starts a
  document, a workbook or a deck, an email or an event. An app with nothing in the space yet shows its shelf here
  instead of opening empty ([An app, with the Desk on](apps-and-the-desk.md)).
- **The first morning** has nothing to show, so there is a greeting, the field in the middle, All apps, and what is
  left to set up.

In a window under about 1,100 px the Overview has two columns, and under about 760 px the field takes the whole width.

## While you were away

Back after two hours or more without a key or the pointer in any window of Mobius (`window/desk/away.ts`), the person
finds one card in Made for you, on the Desk itself and not in a space, if anything happened in that time.

- **Only their own things:** what Mobius finished, what it changed or has ready, what waits for a yes, and mail to answer.
  Plain code gathers it from what the Desk has; no model writes it. No news, tips or suggestions, and no card on a quiet day.
- **What needs a yes comes first**, four rows at most. What only finished folds into one line. One that needs a yes and doesn't
  fit stays under Needs you, so nothing that waits is hidden, and nothing is in both places.
- **Seen before said yes to:** Send, Keep all and Allow are there only once the reply, the changed files or the request is open in
  its row. Over a reply's words is who it goes to, To and Cc, and it goes to nobody else; with nobody known there is no
  Send. Send waits as Mail's own does, with Undo.
- It has the morning brief's place, with the brief a press away.
- **Done** puts what is left under Needs you. It is also gone once everything on it is dealt with, or by the next time away.

## Stepping back and forward

- **Alt+Home** goes to the Desk from anywhere, a web page too, and from the Desk back to where you were: the same tab,
  the same thread beside it, the same space. It can be changed in Settings › Keyboard and shortcuts, and works as going
  Home while the Desk is off. Ctrl+K stays find, everywhere. From Settings it leads back to the page of Settings left.
- **The keys go back where they were**, so the arrows go on from the same cell or row without a click first.
- **Esc** on the Desk with nothing typed or open goes back too.
- **The corner** at the top left of every app is an arrow back, with a dot when something needs you, and the app's icon. What is
  open in the space, and the space itself, are the last rows of that icon's menu, so nothing depends on pointing
  ([the corner](apps-and-the-desk.md#the-corner)).
- **The real thing moves.** A picture of the app as it was shrinks into its card, over a Desk that is all there from the
  first frame: what it said last shows until it is read again. A card opened fades while it is small and the page itself
  comes up from its place. When the thing has no card in view, its picture fades where it is. With Reduce Motion the Desk is
  simply there.
- **From answer to page to panel** it is one thread. The answer lies above the field; opened as a page, what it used goes
  from the Desk to beside it; a thing opened from there grows out of its card, and the thread goes to the panel at the right.
- **What was being typed stays.** A cell, a reply or a message half written is there again on coming back.
- **It appears at once.** `desk.spec.ts` prints how long the Desk takes from the press to its first picture.

## Threads

A conversation with Mobius is a thread, and there is one in hand at a time.

- **Asked on the Desk, answered on the Desk.** The field becomes the thread, over a Desk that steps back; what the
  answer is about stays clear. The arrows open it as a page. Esc, the cross or a press on the Desk puts it away. One
  still working goes on, and is under Needs you when it is done.
- **A card grows into its answer.** The mark on a widget or on a card Mobius made asks about it, and so does a question
  that names it: its whole title, or a word of it that no other card has. The card opens up from its place into the top of
  the answer, whole and live, its place empty meanwhile, and goes along with the question. An answer that changes the card
  shows the change there, not as a second card, and it is only looked at until **Change the card**; then it is so on the
  Desk, with Undo. **Leave it as it was** puts it back. Put away, it folds back into its place. Opened as a page, the card
  is back in its place. A widget of an app's own goes along with what it shows, and is changed in its app.
- **A card pressed under an answer** opens, with the thread beside it. A press anywhere else there puts the answer away.
- **Mobius never splits the Desk.** What it writes meanwhile is marked, and stands beside the thread's page as a card. A split
  the Desk was opened from comes back with either of its apps.
- **As a page** it has the space's button, its name, and a new one at the right. Beside the messages stand up to six
  things it looked at or changed, what it changed first; under about 1,100 px they are left out.
- **Its name lists every thread** by space, this space's first, with a field to find one. Beside a document that has a
  thread of its own, that one is at the top.
- **It comes along.** Opening anything from a thread puts the thread beside it, and it stays there from app to app,
  the Browser too, until it is closed or you go back to the Desk. Without one in hand each document shows its own
  thread, as before. The arrows make it a page again; Pop out and Float are under its name.
- **There is one list of messages and one message box**, wherever it shows (`ChatPanel`), so a draft, a question and
  Live are the same in each.
- **What is in the box belongs to its thread** (`message-box.ts`): the words, what is attached, pictures and messages
  waiting to go come along from page to panel to Desk, and never show in another thread. What waited when a turn ended
  with the thread put away stays for the person to send. The words and what is attached are still there after Mobius is
  closed and started again; pictures and waiting messages are not. Words typed before a thread has begun go along to the one shown
  next.

## What Mobius is doing

- **A job opens where it is.** Pressing one under Mobius is working on opens the panel over what lies beside it, and
  nothing else moves: its steps by name, "Tell it something", Pause, Stop, and Open for the whole thread. What is next,
  with its time, stands under it. Esc or a press elsewhere folds it, unless something is typed there.
- **Told, it goes on.** It hears what it was told before its next step, without starting over; while it is paused, when
  it goes on.
- **Pause** stops it at its next safe step, and is the same pause as Take over in the thread: Resume hands it back, and
  it reads again what may have changed. Pause all shows once there are two jobs, and is then Resume all.
- **One that needs an answer** is under Needs you and not here, so it is in one place.
- **Trouble is said only when it needs the person**: a mail or calendar account that no longer lets Mobius in, and work
  that didn't finish, are rows of Needs you. An account that could not be reached is tried again and not said.
- **A job shared between helpers**, when there is one, shows its parts as the steps, by the names they have on the
  job's page, and what is told goes to the whole job; one part is told or stopped only on that page. Pause all pauses
  whole jobs.

## Over other programs

The Desk can lie over the program you are in, such as a game that fills the screen, without leaving it. Andrew approved
it on 1 January 2027 ("Yes, build both").

- **It comes only when asked.** Its key (Alt+Home) is held for the whole computer only while a program fills the screen;
  elsewhere the key is the programs' own (a browser's home page), and the Desk button in the
  [floating field](floating-mobius.md) opens it. The same key puts it away, as do Esc and a press beside the cards.
- **What is on it**: Needs you, Today, the first row of widgets and the field. Carry on, Made for you and a row that opens
  in place stay on the Desk in Mobius: a row that is read first opens there.
- **Done there, or in Mobius.** A button that does the thing (Allow, Done, a tick) does it and you stay in your program,
  with Undo. Anything that opens something goes on in Mobius, which comes forward. A question is answered by the floating
  Mobius, over the same program.
- **Answered as read.** A press says what its row said. When the row asks for something else by now, nothing is done.
- **A stray click answers nothing.** The cards come up under a mouse that may be clicking fast in a game. So no card takes
  a press of the mouse until half a second after it can be seen, and again when another row takes its place; a press
  beside the cards in that time doesn't put the Desk away either. The keys work at once.
- **An Undo goes with it.** Put away while an Undo shows, the Desk does not bring it back.
- **Two windows, and nothing in the program.** One dims the screen; the other holds the page and is cut to its cards, so
  they are solid, with no shadow and no blur, and nothing is written between them. A program that has the screen to itself
  (exclusive full screen) is taken out of it by Windows, as by any window that comes over it.
- **The main window does the work.** It sends plain data while the Desk is open there (`OverFeed.tsx`), the page draws it
  (`DeskOver.tsx`), and the shell carries both and owns the windows (`crates/mobius-shell/src/desk_over.rs`).

Windows only, so far. In a browser, `?view=desk-over` is its page.

## Apps without a side bar

Every app (`NO_SIDE_APPS`). Taking an app's name out of that list gives it its side bar back. Nothing that was in the side
bar is gone.

- **What is open** is the arrow beside the space's name.
- **The app's list** (All documents, All workbooks, All decks; a list of places keeps its name: Mailboxes, Places) is the first row under the file's name, and Alt+L or Ctrl+\\. It
  opens over the page with its search ready, and goes when something is chosen, on Esc or on a press elsewhere. Its pin
  keeps it open at the side, in that app, until it is hidden (`over` in `PanelLayout`).
- **The tools stay in the bar**, in the same order in every app: back, name, Undo and Redo, Add, the app's tools, and at
  the end Comments, Play, Mobius and Share. Nothing a person works with all day is moved behind a menu.
- **Docs** shows a short line for each heading at the page's left edge. Pointed at, they are the headings by name.
- **Sheets** has the cell and what is in it in the bar, or on a line over the grid in a window under 1,160 px. The sheets
  and the sums float over the grid's foot, and the last rows scroll clear of them.
- **Slides** has its slides in a strip at the foot, what to say in one line under the slide, and Format closed until
  asked for. The wall of decks is Decks as pictures, under the name.
- **Mail** keeps its list of mail, since going from one to the next is the work. Folders, labels and accounts open from
  the name, and Search in the bar opens them with the search ready.
- **Calendar** has Today, back and forward, and the views in the bar, or over the calendar in a window under 1,000 px.
  The small month and the calendars open from the name, and stay open while calendars are turned on and off.
- **Photo** has the album's photos in a strip at the foot, on the same surround as the photo. Albums open from the name;
  the histogram, layers and settings stay beside the photo.
- **Messages** keeps its conversations beside the open one, as Mail keeps its mail, until they are hidden.
- **Contacts and Passwords** keep the list of people or logins; address books, groups and vaults open from the name.
- **3D, CAD, Music, Video, Paint, Design, Circuits, Rooms, Browser and Code** have the list under the name, and keep the
  panels they have today (layers, objects, sounds, settings). Which of those float is decided app by app, later.
- What a drawing shows that Mobius can't do yet is left out: Mail's groups by what needs an answer and a reply written
  ahead; Calendar's wider today, free time in words and adding by a sentence at the foot; Photo's parts found in the
  picture, as thumbnails.
- **Settings, Activity, Changes and Agents** have their own sections or filters at the left, and nothing else there. The
  Desk's button and Alt+Home lead from them to the Desk, and back.
- In a split each app keeps the tabs of tools it has there, and its list still opens over the page.

## Build order

1. **The Desk itself.** Opening something goes to today's Mobius, with its list at the left.
2. **Stepping back and forward** (this page), and Open as a compact list.
3. **One thread, and the open job** (this page).
4. The shared groundwork, settled with the architecture work: what identifies a thing and draws its live card, what each
   app remembers, the thread that moves, how changes wait for Keep, and what Mobius may read in each space. Then Docs,
   Sheets and Slides without a side bar, and Andrew tries it.
   Those three are built (this page, Apps without a side bar); the groundwork is under way.
5. The Desk tried full: many spaces, hundreds of things, several agents. Then the other apps.
   Beside it, what an app is now that the Desk is the hub: Docs, Sheets and Slides, then Mail and Calendar
   ([An app, with the Desk on](apps-and-the-desk.md)).
6. Panels from the same parts, floating or docked, one remembered choice for each app: Photo, Paint, Video and Design
   start floating; 3D, CAD, Code and Music start docked.
7. The Desk for everyone (done). The old Home has no way in since 31 December 2026; taking out its code, with the
   launcher's window and the list at the left, comes after the tests written for them are moved over.

Not here yet: what happened while you were away, in one card, and when an AI plan is about to run out (nothing tells
Mobius that yet); dragging a card onto a space, putting away what has not been touched for two weeks (with a
place to browse it), and pictures of web pages on their cards.
