# Mobius interface guidelines

These are Mobius's own interface guidelines: one page that says how Mobius looks, behaves and speaks, so every app
feels like one product. Calm, precise and labeled, with color only from your own work, your apps and Mobius.

They grow. Andrew, 22 December 2026: "we should have our own interface guidelines that we build on and improve", and
"We can also change our established rules and design decisions that we have made if we find a better way to do things".
A rule here is the best way found so far. A better one replaces it here, in the same pull request, with a line in
[What changed and why](#what-changed-and-why).

Nothing else overrides this page. [Instrument](instrument.md) is the detailed reference for the Mobius panel and the
pro controls, and each app's spec says what is particular to it; where one differs from this page, this page is right.
Values live in `apps/desktop/src/tokens.css`, shared pieces in `apps/desktop/src/ui/`. This page names them and says
when to use them. Never set a color, a size or a corner by hand in an app.

**Making or changing a screen?** Read [Principles](#principles), then use [the checklist](#check-your-screen).

## Principles

Eight principles, in priority order. When two pull against each other, the higher one wins. Each has a test a
reviewer can apply to a screenshot.

| # | Principle | What it means in Mobius | The test |
| --- | --- | --- | --- |
| 1 | **The work comes first.** | Controls sit around the content and stay quiet. One tool row. Calm panels. No help text in the frame. | Squint. Is the content the first thing you see? |
| 2 | **Same place in every app.** | The app icon, File, the tabs, the title, Comments and the Mobius icon never move. | Flip between two apps. Does anything in the frame jump? |
| 3 | **One obvious way.** | Each action has one home. Mobius has one icon. No second tool row, no duplicate New. | Can you find two controls that do the same thing? |
| 4 | **Familiar first. Spend the novelty on Mobius.** | Each app works the way its best rival does: Mail like Superhuman, Music like Ableton Live, Browser like Arc. New ideas go into what only Mobius does. | Could a user of the rival work here in the first minute? |
| 5 | **The app shapes the tools. The frame holds.** | Apps differ in their tools, panels and views. Nothing else. | Is the difference inside a panel, or did the app redraw the frame? |
| 6 | **Mobius is beside you, never in the way.** | Three sizes only: full (Home and the Agent app), beside (the Mobius panel, closed until asked for) and in place (verbs on a selection). Every app works fully with Mobius closed. | With Mobius open, can you still see and use everything you could before? |
| 7 | **You are the pilot.** | What Mobius is doing is always visible. What it changed is dashed until you Keep it. Why is one click away. Undo always works. | Can you tell what Mobius did, why, and how to put it back? |
| 8 | **Plain and honest.** | The interface shows what is really there, drawn as simply as it can be. Nothing is decoration. | Can you remove it without losing meaning? If yes, remove it. |

One working rule follows: **fix it once, in the shell.** A problem seen in three apps is a missing shared piece, not
three app fixes. It goes to the Builder.

## Keeping it calm

Mobius keeps gaining apps and features. It must not feel fuller each time (Andrew: "i dont want it to feel cluttered we
need to maintain refinement as we keep building"). A new thing is held to these before it is built:

- **A new app costs one icon**: in All apps and in the Store. It is not pinned, has no row on Home and no page of its own
  in Settings' list until someone uses or pins it.
- **A new feature goes where its kind already is**, and shows up when it is of use. Nothing new is always on screen in
  Home, the launcher, the left panel or the bar unless something there goes, or Andrew has seen it and said yes.
- **A list that grows with the apps shows what is different.** Say what holds for every app once, then list only the
  exceptions. Never one switch, one checkbox or one button for each app on a page.
- **The row is the button.** The same button is not repeated down a list; a button stands in a row only where it does
  something other than open it.
- **Show the first few.** A group on Home shows three rows, then "Show 4 more". A heading with nothing under it goes.
- **A line of explanation has to earn its place.** Leave it out where the name says it already. Otherwise it is one short
  line that is never cut off with "…"; longer help is behind it, not beside it.
- **Judge it full.** Look at the screen with every app added, fifteen things open and a busy day, not with three.

Three rules hold everywhere in Mobius, on any screen that shows a person their work (Andrew, 29 December 2026):

1. **A person's own things never move or change size by themselves.** They move when the person moves, opens or pins them.
2. **Mobius fills one spot only.** What it makes unasked has one place, and goes away unless it is kept.
3. **Each thing is said once.** What is under Needs you is not repeated below it.

Say in the pull request what the change adds to the screen at rest, and what it takes away.

## Setting up and getting help

Mobius should be usable in the first minute and never need a manual.

- **Setup is one thing a screen**, with a default already chosen, Back, and Skip on every screen. It saves as you go,
  and it never comes back by itself; the Guide can always open it.
- **Teach by doing.** The first use of something new explains it there (the first press on Talk), once, in a card with
  what to say or do and one main button. No tours, no arrows over the screen.
- **A download never holds you up.** Say the size, start it on a press, and let work go on.
- **Ask for access when it is first needed**, and say what it is for.
- **The Guide** (Help › Mobius Guide) answers "how do I change…" with short tasks. Each step has **Show me**, which
  opens the real setting with the steps still beside it. A new setting people will look for gets a task there.
- **When words point to a setting, they are a button that opens it**, never a path to follow.
- **An empty app starts you off:** what it is for in one line, New, and up to three starts that show what it makes.

## The frame

The window background is the **frame**. Each area (an app's panels, its content, the Mobius panel) is its own
rounded panel on it, with a hairline edge and an 8px gap. Nothing sits loose on the frame. Settings › Appearance ›
Panels on the frame turns the gaps off for more room.

```
+------------------------------------------------------------------+
| [icon •] File ⌄  Home  View │ Table      Work › Q3 plan · Saved  ◌ Mobius · drafting in Mail |   title row
| ↶ ↷ the chosen tab's tools ⋯       With Mobius… [Plan|3D] [suggestion] Comments  M |   tool row
+---------+------------------------------------------+------+--------+
| left    | content (the current view)               | right| Mobius |
| panels  +------------------------------------------+ panel| (when  |
|         | bottom panels                            | s    | opened)|
+---------+------------------------------------------+------+--------+
```

The top bar is changing from two rows to one, an app at a time: most apps have
[the new look](#the-new-look) and its one row. The drawing above and the two rows below are for the apps still on tabs.

- **Title row:** the app icon (the open app's icon, a dot while something waits anywhere; it opens the command
  window and is not a menu), **File ⌄**, the app's **tabs**, **View**, and a **contextual tab** after a divider while
  something is selected. What is open sits in the middle with its folder in gray ("Work › Q3 plan") and its gray
  save state; the app's name is not repeated there, the icon and the open tab show it. The title is a button where the app gives it
  one: rename in place, Move to…, Versions, Duplicate, and a gray line with where it lives. At the right, only while
  Mobius works somewhere other than what is open, a line with a small turning color ring says what and where
  ("Mobius · drafting 2 replies in Mail") and goes there; it is still with reduced motion. Everything else in the row
  is empty and drags the window.
- **Tool row:** the chosen tab's tools **from the left edge**, with **Undo and Redo pinned at their start** in every
  tab and app, so a tool stays where the hand expects it whichever tab or app is open (Andrew, 2026-12-09). In order:
  the tools that make things, then those that change them, then the app's own commands as **⋯** (named after the app
  for screen readers). At the right end: **With Mobius…** where the app has it, then how the work is shown (Plan/3D,
  Solid/Lit, zoom) and tools about the whole item (Docs' Find and Share). `ToolbarControls` puts a group there with
  `place` (`mobius`, `view`, `end`); groups named Mobius, Show, Look or Zoom go there by themselves. A tab's few main
  tools (four or so, as Rooms' Select, Wall, Door, Window) show their name beside the icon; a row of many (Design's,
  Paint's) keeps icons with names in tooltips. A tool is in one place only: what the Make tab saves is not repeated
  in the Inspector. When the row is short, tools fold into the ⋯ menu last first and less used first; Undo, the ⋯
  commands and the view switches never fold.
  At the trailing end one group, always last: the app's mode where it has one (Docs' "Suggesting", only while it is
  on), Comments and Share where they apply, ⋯ only when a tool did not fit, then the Mobius button. Just before that
  group sits Mobius's suggestion when it has one it is sure of: a dashed Mobius edge, taken with a click or Ctrl Enter,
  × to dismiss.
- **macOS:** the overlay title bar puts the traffic lights at the start of the title row. The system menu bar holds
  Mobius, File, Edit, View, the app's own menu, Window and Help, so the window drops File ⌄ and its own window
  buttons. The rest is the same.
- **Content:** the current view. It is the app's.
- **Docks:** left, right of the content, and bottom. They hold the app's panels. A dock with nothing shown takes no
  space. The bottom dock runs under the content only.
- **Mobius:** always the far right edge, docked, and nothing but Mobius. See [Mobius](#mobius).
- **No command bar on screen.** Ctrl K and the app icon open the command window; see [launcher](launcher.md).
- **Icons for familiar actions, words for modes and values.** Reply, Done, Later, Loop, Mixer and Export are icons
  with a tooltip that names the key ("Mixer (Ctrl Alt M)"). Session and Arrange, Important, Waiting and Other, and
  readouts such as `1.1.1 · 92 bpm · 4/4` stay in words.

A badge (a filled count) means "needs you", and only that. A dot means "Mobius changed something here" and has a
tooltip that says so.

### Narrow windows

| Window width | What happens |
| --- | --- |
| 1440px and up | Everything as placed |
| 980 to 1439px | The right dock and Mobius share one column: whichever was brought forward last shows |
| Under 1200px with Mobius open | An app's left panel starts hidden so the page keeps a readable column; Home keeps its Threads |
| Under 1100px in the new look | The panels at the right slide over the page |
| 720 to 979px | The left dock becomes an overlay; Mobius slides over the content and closes when the content is clicked |
| Under 720px | One thing at a time: content, or one panel full width |

The top bar gives way in this order: the left panel hides, the title moves aside and trims (its folder first), then
tools fold into ⋯. The tabs never fold.

Folding for width never changes the saved layout.

## Open work and spaces

The [Desk](desk.md) is being built to take this over, and [how an app is with it on](apps-and-the-desk.md) is written down. It is off, and until it is on for everyone what is here stands.

People move between pieces of work, not between apps, so what is open is one list across every app
([work tabs](work-tabs.md), [spaces](spaces.md)).

- **The list of open work is at the left**, above the app's own panel, as a browser's side tabs are. It can go to the
  top or away (View). Each row is the app's tile and the thing's name; × closes it; pages in the Browser are rows too.
- **A thing opens once.** Opened again, its tab comes forward, at the place you left it.
- **A row with a dashed edge and a dot** holds a change of Mobius's that waits for you.
- **A space** is a named set of things with its own tabs, threads and rules for Mobius. "Everything" shows all of it. A
  space never hides work: search looks everywhere and says which space a result is in.
- **Home in a space is its front page**: its name and how far it is, *Carry on* (what it holds, as cards that show what is
  inside), *Needs you* beside *Coming up*, then links, threads and memory. Only what is the space's own is there; how much
  waits elsewhere is said beside Show everything.

## The suite

Wherever apps are listed they are in seven groups, in this order: **Communication** (Mail, Calendar, Messages, Contacts),
**Essentials** (Tasks, Notes, Files, Browser, Passwords, Media, Health, Maps), **Business** (Docs, Sheets, Slides, Whiteboard, Finance),
**Engineering and architecture** (CAD, Circuits, Rooms), **Software and data** (Code, Database), **Design and art** (Design, Photo,
Paint, 3D) and **Film and music** (Video, Music). Each app is in one group (`APP_GROUPS` in `apps.ts`), and a smaller app
is in the group of the app it became part of. **Fields of work** in Store cut across the groups: the apps that suit
engineers, architects, developers, scientists, business owners, designers, film makers and musicians, or teachers and
students, to add together (`fields.ts`). A field is named for the people, so it is never mistaken for a group. An app that becomes part of another keeps its name in search (`modeOf` in `apps.ts`).

### Nothing open

With nothing made yet, an app shows `EmptyState`: its icon, one line, one button, things to start from. With pages made
and none open, Docs and Notes show **Carry on** (`CarryOn.tsx`): the latest six as small pictures with their names and when
they changed, then what to start from, on one left edge. A locked note shows no words. An app whose files are looked at
rather than read (Whiteboard, Design, CAD, 3D) shows them all as a wall of pictures (`WorkWall.tsx`), New first.

### Apps that live in another

Knowledge and Cards live in Notes, PDF and Page layout in Docs, Forms and Dashboards in Database, notebooks in
Code, typefaces in Design and animations in Video. The rule is one sentence:
**the thing keeps its own screen and tools; only the list and the app it stands in change.**

- **One list.** A thing stands in the folder of the same name as the bigger app's own, so notes on Spanish and the Spanish
  deck are together. Each row has its kind's gray icon, or its picture, and says what it is. Search, New (the arrow beside it) and the
  Trash cover every kind (`guest-pages.ts`).
- **One app.** Its icon, color and name at the left are the bigger app's. The line under the name says the folder and
  the kind ("Spanish · Study cards").
- **Nothing is lost.** The old name still opens it from Ctrl+K, its links and files don't move, and what had a place of
  its own (Knowledge's graph, recent changes) goes in the menu of its folder.
- **What is about the person is in Settings**, not in an app: What Mobius remembers.

## Layout by the kind of work

The frame is the same in every app. Inside it, the layout comes from the work ([layout families](layout-families.md)).
A family changes where things are, never how they work.

| Family | Apps | The layout |
| --- | --- | --- |
| Documents | Docs, Notes, Sheets, Slides, Notebook, Knowledge, Database, Forms, PDF | The page in the middle, its list aside once one is open, tools above |
| Triage | Mail, Messages, Calendar, Tasks, Contacts, Files, Reader | A list, what is chosen beside it, a short tool row |
| Studio | Music, Photo, Paint, Design, Video, Motion, 3D, CAD, Circuits, Rooms, Type, Code | The canvas as large as it can be, its list hidden while one is open, an inspector at the right, a timeline below |

- The most important thing is at the top left. Nothing essential sits only along the window's bottom edge.
- Show what most people need first, and put the rest one step away: under ⋯, a closed section, or a tab. The main
  tools are never the ones put away.

## The new look

Andrew chose this direction on 22 December 2026 and approved the version with icons alone the same day ("Sure sounds
good"). **Every app has it, on from the start, but Code with Terminal, 3D, CAD, Motion, Whiteboard and the
Research page.** View › New look turns it off. Where it is on the rules here replace "two rows" and "Toolbars and
tabs". Those named are still on tabs, and split view shows two rows whatever is in it. An app moves by drawing `OneBarTools` and adding its name to `NEW_LOOK_APPS` (`new-look.ts`); take
it off the list above in the same change.

Settings has the same bar over every app that has it (over an app still on tabs, or in split view, it keeps the two rows).
It is neutral gray, as it belongs to no app: Back and Forward stand in the bar, its sections at the left, and the tools,
comments and panels of the app underneath wait until it closes.

### Where each thing goes

There is no More button. A tool has one home, and it is beside what it changes:

| What it does | Where it is |
| --- | --- |
| Makes or puts in something | **Add**, first in the bar (or the one thing the app makes: Write in Mail, New thread in Home) |
| Used many times an hour | The bar, as an icon |
| Changes the chosen words, picture or table | A small set of tools **beside it in the page**; the bar stays still |
| Is done to one email, message or file now and then | That thing's own ⋯, and its right-click menu |
| Is done to the whole document or place | **Under its name**: rename, move, page setup, versions, print; a mailbox's rules |
| Is for all of Mobius | Under the app's icon at the top left |
| Changes how the work is shown (Day, Week, List, Sort) | In the work area, over what it changes |

**Ctrl+K finds every tool by name** and runs it on what is chosen, so nothing is lost by leaving the bar. An app gives its
whole list in `tools`; a tool that is only there has to be one that few people need.

### The top bar

- **One row** (`OneBarTools`). At the left: the way back and the page icon with its menu ([the corner](apps-and-the-desk.md#the-corner)), then the
  button that folds the app's list. Then Undo and Redo (not in apps with no history: Mail, Files), dimmed while there is nothing to take back, and the tools. At
  the right, what is for the whole thing: Comments, Ask, Share, all icons of one size, no pills and no filled button.
- **Icons alone.** A tool's name and its keys show when the pointer rests on it, and it is read aloud by name. An icon
  that people don't recognize without its word is the wrong icon, or belongs in a menu.
- **As few as the work needs.** Files has Add. Docs has Add, Style and Review. Mail has Write, Reply, Done, Later and
  Delete. Don't fill the row because there is room.
- **Groups to switch between are for studio apps only** (`modes`): Photo's Adjust, Filters, Crop, Retouch and Fill;
  Music's Session and Arrange; Video's Cut, Look, Titles and Sound; Paint's Draw, Select, Adjust and Image; Design's Draw,
  Prototype and Hand off; Code's Write, Changes and Run; 3D's Build, Look, Animate and Render; CAD's Shape, Check and Drawing. They are words, because they are places to work, not tools. Tools needed in every group stay
  put (`fixed`). A tool's key goes to its group by itself.
- **The words fit at 1317 wide.** Ten icons beside three or four groups are the most that do, so a group with more puts
  the kin behind one icon (Design's Shape, Paint's Selection). How the tool in hand works (a brush's size and color, a
  song's tempo) stands over the work, not in the bar.
- **When the window is small**, groups become one menu and the last tools stand behind a » at the end, which is only
  there while something didn't fit. Add, Undo and Ask never go.
- **The bar doesn't jump.** It changes with what is open, never with where the cursor is.
- **Several things ticked**: the bar says how many ("3 chosen"), then only what can be done to all of them, with Clear
  last. Esc clears too.
- Ctrl+N does what Add's first row does.
- **The Browser's bar** is Back, Forward, Reload and the address, up to 560px wide in the middle, with Reader and the star
  inside it. What is done to the page is under its name: Find, Split view, Zoom, Pin. Share has Copy link, Print and
  saving it. Find takes the address's place while it is open.
- **Web pages are drawn by the system over the window**, so in the Browser the page starts under the bar, and anything
  that opens over it counts itself open (`useMenuCounted`): the page steps aside for it.

### The left panel

- **It runs to the window's edge**, in the same calm grey in every app, with the app's list on it. No box around
  it. The app's color is in its icon and in what is picked, nowhere else, so going from one app to another changes the
  work and not the window.
- **Open work is one row of app icons** at its top, and never a second row: +3 at its end lists the rest by name, and the
  app showing is always among the icons. Each app has one icon, with a count when more than one thing is open there. Resting on one names what is open; pressing it goes there. A dot marks work of Mobius's that waits for you. An icon is dragged to its place, or
  moved with Alt and the arrows; the names open below the icons, never over one. New tab is on
  the space's row above; on a Home where nothing is begun it opens the launcher, as there is no newer Home to go to.
- **The app's list stays under it**, also with something open. Its icons are grey, and what is picked
  stands on a tint of the app's color with its words in ink, so they read in every theme.
- **In the Browser that list is its pages by name**: New tab, search, Pinned, Today, Read later, feeds in Reader, and
  Library (Bookmarks, History). The icons above count the pages; they don't name them a second time.

### Side panels

- In a window under 1100px, **the panels at the right slide over the page** and leave its width alone.
- Mail with nothing open shows your day, and Files opens with recent work as pictures. An empty half of a window should
  say something useful, or not be there.

### Asking Mobius

- **Ask opens a small box under its button**: one field and a few suggestions for what is selected. The selected words
  stay marked in the page while you type.
- **While Mobius works**, the box shows its steps and Stop, and you can keep writing. When it needs a yes, Ask says so.
  When your typing pauses it, Ask says Paused and the box has Resume.
- **When it is done**, the box keeps what Mobius said, with a field for a follow-up under it. Closed and opened again, it
  is still there, until you ask something else, choose other words or open another item. When Mobius changed something,
  Keep and Discard for all of it are under the answer too, since the box can lie over the change's own.
- **What Mobius changed has a colored edge and one light tint**, with Keep and Discard: in a page, in a reply it wrote, in
  a list. Nothing else has that edge. The side panel is for longer talks.
- **What Mobius made can be changed before it is kept.** The order is the same everywhere: Edit, Discard, Try another,
  Keep. Edit is quiet and Keep is the only filled one. Edit opens the thing where it is shown, with the cursor in it;
  there is no separate edit mode, and Keep keeps the person's version. What was typed stays if a pop-up is closed, except
  in a one-line row, which has Cancel. Where the change is already in the work (a cell, a task), typing over it is the
  edit and there is no button. Discard never takes away what the person typed outside the change, and where there is an
  Undo it brings back their version.
- **The message box on Home** keeps +, Show me first, talk, the microphone and Send. The rest is under +.

### Comments

- **Comment is beside the chosen words.** The button at the right of the bar shows how many wait and goes to them.
- **A comment stands beside its words**, and the page makes room only while there are comments.

### Light and depth

- **The work is solid; what lies over it is glass.** Glass is for controls and for what opens over the page: the bar's
  tools, menus, pop-ups, the Ask box, the tools beside chosen words. Never for a page, a list, a table, a card or a docked
  panel, and never glass on glass.
- **The bar has no band and no line.** Its tools float in a few rounded groups, and what scrolls up under them fades away.
- **One recipe** (`--glass`, `--glass-blur` and `--lit-edge` in `new-look.css`; `--float-bg` and `--float-blur` for
  menus): see-through enough to carry the color beneath, blurred enough to read on, lit along its top edge. An app's own
  controls that stand over a picture, a film or a scene wear `.glass-over`. On a canvas, what is chosen has its choices
  in one glass capsule beside it, and a tool in hand has its own at the bottom middle.
  Where what lies under the bar is dark, the app's view says `data-under="dark"` and the bar's glass turns dark with
  light icons.
- **Rounder than what is docked.** Groups in the bar are capsules; menus and pop-ups have `--radius-float`, and their rows
  sit inside that corner evenly.
- **It turns solid** for anyone who asks for less transparency or more contrast, and where there is no graphics card. A web page is drawn by the system over
  the window, so nothing over it can be glass, and in the Browser the page starts under the bar.
- **Color is for finding things**: icons, folders, faces, what is picked. Never behind text you
  read for long. Text on a tint keeps 4.5:1.
- **Say a thing once.** A name in the bar isn't also a heading in the panel, and a button isn't in two places on screen.

## Panels

A panel is a named, self-contained piece of an app: a list of places, an outline, an inspector, a timeline. Each can
be shown or hidden (View menu, its key, or Hide in its header), resized (drag its dock's edge; double-click for the
default size; the edge shows a small grip, and a line on hover), moved to another dock (drag its header, or Move to in
its header's right-click menu; Reset layout puts it back), popped out to float over the page (Pop out in that menu, or
let go of a dragged header away from the docks; move it by its header, size it from its corner, dock it from its menu)
and tabbed with others in a dock. A panel lays itself out by the room it has (`usePanelShape()`: narrow, column or
strip), so it stays useful wherever it is put. A panel in a separate window of its own, as the floating Mobius is, comes
later ([pieces.md](pieces.md)).

- **The header** is one short line (`--panel-head-h`): the panel's name (or its tabs) on the left, its few
  tools and Hide on the right. A panel's own controls go in its body, not the header.
- **Lists inside panels float:** no lines between rows; a selected row is a rounded gray fill.
- **A short list ends with a quiet note** ("That's everything that matters", with counts), not an empty panel.
- **Keys:** Ctrl \\ the left dock, Ctrl Alt \\ the right dock, Ctrl J the bottom dock, Ctrl Shift M Mobius.
- **Layouts** are kept per app. Once a person moves a panel, their layout wins until View › Reset layout.
- An app's inspector-style panels (Inspector, Adjust, Outline, Details) go in its right dock; wide or long ones
  (timelines, filmstrips, mixers, terminals, speaker notes) go in the bottom dock. Never as a column drawn inside the
  content.
- A panel that can't work hidden (Settings' Sections) is fixed: no Hide, and not in the View menu.

### Naming panels

Andrew, 24 November 2026: no panel is called a sidebar; each is named for what it holds, the same way in every app
and in Mobius itself.

- **A panel's name is what it holds, as a plural noun or a place**: Mailboxes, Notebooks, Layers, Mixer. Never
  "Sidebar", "Panel", "Pane" or "List" on its own, and never the app's name (the frame already says which app).
- **One name everywhere**: the panel's header, its Hide button ("Hide Mailboxes"), the View menu, the Panels button on
  macOS, the guide and tooltips all use the same word.
- **The View menu ends with the panels by name**, each with a tick that shows whether it is on screen now, read from
  the panel itself, never from a saved setting. There is no generic "Sidebar" or "Agent panel" item.
- **Mobius is "Mobius"** in menus and tooltips, and "the Mobius panel" in Settings and the guide. Never "agent panel"
  or "chat panel". Its two modes are Docked and Floating.
- Code may keep "side" or "sidebar" in file, class and setting names; the rule is for words people read.

Names in use (a panel not here is in the app's spec):

| Where | Names |
| --- | --- |
| Left | Mailboxes, Conversations, Calendars, Lists (Tasks), Notebooks, Documents, Workbooks, Decks, Tables, Places (Files), Address book, Vaults, Shelves (Media), Books (Finance), Albums, Pictures (Paint), Layers and Assets (Design), Explorer (Code), Browser (Music, as in Live), Sections (Settings, fixed) |
| Right | Outline, Comments, Details, Record, Inspector, Adjust, Format, Layers (Paint) |
| Bottom | Timeline, Filmstrip, Mixer, Presenter notes, Query, Tests, Console |

Daily apps are comfortable. The apps in `COMPACT_APPS` (`apps.ts`) start compact.

Every app also has Mobius at the right edge, closed until asked for, except Home and the Agent app, which are Mobius.

### What an app declares

An app passes its panels to `PanelLayout` as `PanelSpec`s (`apps/desktop/src/ui/PanelLayout.tsx`): `id`, `name` (the
header and every menu use it), `dock`, `shown` (whether it starts open), optional `keys`, `group` (panels that share a
place as tabs), `fixed` and `size`. Mobius is added by the frame; no app can put a panel into it.

## Color and surfaces

- **No accent color; Mobius is ink at rest and color only while it works** (Andrew, 27 November 2026). The interface
  is monochrome: primary buttons are solid ink, selection and hover are gray tints (selected a step stronger), focus
  is a full-strength ink ring, and links are ink and underlined, with a quiet blue (`--link`) kept only in long reading
  (Docs). The Mobius mark and what Mobius made (dashed until kept) are ink at rest. While Mobius works,
  `:root[data-mobius-working]` gives `--mobius` a soft color that goes slowly round the hues (stepped, 24 s a trip),
  and the mark has the app icon's colors, blue round to teal, each in its place, with one light that
  travels the loop. Waiting on you or paused, it rests. With Reduce Motion the color stays still. Errors, warnings and
  "needs you" keep their own colors.
- **Controls and state are ink.** A primary button is ink, inverted. The chosen tool or a pressed button is ink on the
  selected gray (`--sel`), the same in every app; hover is half that (`--hover`). A muted track or a selected clip is
  shown by inverting ink, not by a color.
- **Red means record, error, delete, overdue** and Calendar's current-time line. Nothing else.
- **Color belongs to the person's content**: calendars, labels, tags, folders, tracks and clips, from one palette
  of nine (`--c-amber` to `--c-stone`), shown as a dot, a 3px edge or a soft tint. Text on a content color is
  `#1b1b1a` in every theme. A content color is never a button, a selection or a tool.
- **Surfaces:** `--frame` (the window), `--paper` (panels and content), `--raised` (menus, popovers, dialogs). Text in
  three steps: `--ink`, `--muted`, `--faint` (`--faint` only for disabled text and placeholders). `--sel` for a
  selected row or a pressed control; text on it is ink.
- **Dark:** a near-black frame, panels one step above it, edges as faint white lines (6 to 10 % white) with a thin top
  highlight. **Light:** a light gray frame and white panels, the same structure.
- **Themes:** Light, Mid gray, Dark and Cool dark, from the same token names; Follow the system is on by default. A
  theme may only change token values; it never adds tokens.
- The frame, the left panel and docked panels are solid; what lies over the work is glass (Light and depth, above). Each app's icon is white on
  its own flat color (`app-tiles.css`) where apps are chosen or listed: the command window, the app button and the
  open tabs. Inside an app, icons stay outlines. Home keeps the uncolored Mobius mark.

### Mobius marks

| Thing | How it is drawn |
| --- | --- |
| Something Mobius proposes | 1px dashed `--mobius` edge (dash 4, gap 3), `--mobius-wash` fill |
| A proposed value on a control | A dashed `--mobius` tick on the slider or field; the person's value stays ink |
| A proposed region (mask, cut, range) | Dashed `--mobius` edge with a 45 degree hatch at 12 % `--mobius` |
| Something Mobius made, waiting to be looked at | The gray Mobius mark in the row (Files, From Mobius) |
| The Mobius mark | The trefoil in ink; in the app icon's colors with one light travelling it while Mobius works; a light tint while its panel is open. Its shape never moves |
| The app icon (taskbar, tray, installer) | The same three loops in glass on near-black, every color once round the loop. Large, the loops cross as one band; at 64 px and below they keep the mark's gaps, a little wider |
| Mobius working | The dashed edge moves along its path; still with Reduce Motion |

In [the new look](#the-new-look) that edge is solid, 4px, at the start of the change, over one light tint. The dashed edge marks only what Mobius made or changed that waits for you, and comes first, color second, so it
reads at rest, beside colored content and for people who can't tell the colors apart.

## Type and density

Inter for the interface and Inter Display from 17px up, bundled so every platform looks the same. Weights 400, 500 and
600. Hierarchy comes from size, weight and space before color. Numbers that change in place (times, tempo, meters,
table cells) use tabular figures; the mono face is only for pro readouts and code.

Two densities from the same tokens, set as `data-density` on the root. Each app has a default (see the table above)
and the person can change it.

| | Comfortable | Compact |
| --- | --- | --- |
| Body text (`--fs-md`) | 14px | 13px |
| Rows in a side panel (`--row-side-panel`) | 28px | 28px |
| Rows in a content list (`--row-list`) | 40px | 32px |
| Two-line content rows (`--row-list-2`) | 56px | 48px |
| Controls (`--control-h`) | 28px | 24px |
| Panel header (`--panel-head-h`) | 30px | 26px |
| Tool row (`--toolbar-h`) | 44px | 40px |

- **Side-panel rows are 28px in both densities**, as in Finder, Linear and Live: they hold short names with an outline
  icon, and the whole row is the target, so it still meets the 28px target size. Content lists keep their taller
  rows. This replaces the old 30px and 36px row minimums.
- Reading pages (Home's conversation, a note, a message) use 15px text (`--fs-reading`) and 44px rows where rows are
  read.
- No text is smaller than 11px, and nothing you must read to use the app is smaller than 12px.
- One row height per density in a view. Rows never change height to fit decoration.

### Column widths

| Page | Width |
| --- | --- |
| A reading column: a mail, a note, a conversation in Messages, Tasks' list | 680px |
| A settings page, search results | 720px |
| Home and the Agent app's conversation | 760px |
| A Docs page | 816px (a Letter page) |

## Shape, lines and shadows

- **Corners:** 3px on small things (tags, checkboxes), 6px on fields and rows, 8px on panels, menus and popovers,
  12px on what floats over the window (dialogs, the Live bar's card), 22px on the panel's message box and 26px on the launcher. Use `--radius-small`,
  `--radius-control`, `--radius-panel` and `--radius-sheet`, never a number. A name a stylesheet uses must exist
  (`style-names.test.ts`). Corners are concentric: inner radius = outer radius
  − inset.
- **A button with words is a capsule** (`--radius-pill`) with a soft fill and no line: `--fill`, `--fill-hover` under the
  pointer, `--fill-press` as it is pressed. Pop-up buttons and view switches are the same shape. Only Keep, or the one
  main action, is filled in ink. A field you type in keeps its corners, so the two never look alike.
- **A shortcut is plain gray words** beside its command (Ctrl+N), never keys drawn in boxes.
- **Lines:** 1px hairlines (`--line`) around fields and panels. Rows inside a panel have no lines between them.
- **Shadows show height, in two steps.** A panel docked on the frame has its hairline, a thin light along its top and a
  soft contact shadow (`--panel-card-shadow`), just enough to sit on the frame. Things that float over others (menus,
  popovers, the floating change bar, dialogs, a floating Mobius panel, popped-out panels) have a real shadow
  (`--shadow-2` for menus and popovers, `--shadow-3` for dialogs and windows). Nothing else casts a shadow. With
  Panels on the frame off, docked panels lose theirs.
- **Focus** is a 2px ink ring with a 1px paper gap, in every theme, on the control's own shape.
- Where content scrolls under a bar, fade it with the scroll-edge mask rather than a hard line.

## Toolbars and tabs

The top bar works as Word's ribbon does, kept to two rows: **tabs** in the title row, the chosen tab's **tools** in
the row below. Usability beats the old one-row rules (Andrew, 2026-12-05). Home, Docs, Mail, Files and Messages have
moved on to [the new look](#the-new-look).

- **Tabs.** An app with no tabs of its own has **Home**. An app's round gives it its own tabs from the tab plan
  (`docs/design/toolbar`): Docs has Home, Insert, Layout, Review; Sheets adds Formulas and Data. **View** is the
  shell's, the same in every app: its Panels (each panel by its own name, ticked when shown, then Reset layout),
  Zoom, Window (split view, Floating Mobius, Today beside the work) and Bar (group names, hide tools) groups. An app may
  add a View group of its own.
- **Contextual tabs.** While something is selected that has tools of its own (a table, a picture, a chart), its tab
  appears after a divider with a soft tint and a 2px blue underline, and is chosen; the tools cross-fade. When the
  selection ends, the person goes back to the tab they were on. Reduced motion swaps them at once.
- **Where the old menus went.** File is the one menu in the window (on macOS, the system menu bar keeps them all).
  Undo and Redo are pinned; Cut, Copy, Paste and Select all are on their keys and the right-click menu; Find is in
  Home. View is a tab. Go is the app icon (Ctrl K). Window is View's Window group; Help and Keyboard shortcuts are at
  the foot of File. The app's own menu becomes its tabs; until its round, its items are a menu at the end of Home.
- **Keys.** Holding Alt shows a letter on each tab, and Alt with that letter chooses it; F10 puts the keyboard on the
  tabs, and the arrows move between them. Each app remembers its last tab. Double-clicking a tab hides the tool row;
  the end group then moves up into the title row.
- **Group names.** Every group of tools has a name. It shows as a small tag on hover, or under every group with View
  › Group names on (the tool row is then 54px instead of 44px).
- The tools are for what is open: Aa and Insert in an editor; Day, Week, Month and Today in Calendar; back, forward,
  reload and the address in the Browser; transport in Music. Don't add a second action row inside the content.
- Group related icons with a gap between groups. Every icon has a tooltip with its name and key, and an accessible
  name. Don't mix text and icons in one group.
- At most one primary (filled) action per view.
- When an action doesn't apply, hide it. Never leave an empty or half-filled group.
- Menus and popovers grow out of what opened them. Context menus open on right-click, Shift F10 and the Menu key, and
  their top items match the row's hover actions. A command that can't be used now is dimmed, not missing, so a menu
  keeps its shape. One level of submenu at most.
- Standard actions use the same words, icon and key in every app: Open, Copy, Duplicate (Ctrl D), Rename, Pin, Share,
  Move to…, Delete (the Delete key, with Undo). In a menu, every item of a
  group has an icon or none does, and an icon is there only when it helps to find the item.
- Keys show in menus and tooltips. The one other place is the shared key-hint bar at the foot of a list in a daily app,
  which hides itself once you use the keys.

## Controls

- **One of a few values:** a pop-up button showing the value with chevrons. A segmented control only to switch views,
  and it looks one way everywhere: a gray track with the chosen view on paper (`ViewSwitch`). A pop-up in the tool row
  has no box, like the tools beside it.
- **Along a range:** the shared `Slider`: a thin track, a round knob, its fill in ink from where the range starts. Where the
  two ends mean a color (Warmth, from blue to amber), the track shows them instead of the fill (`tint`).
- **In an inspector, a setting has no box** (`ValueRow` for a number, `TextRow` for words): its name at the left and its
  value at the right, on one line. A soft fill shows as the pointer or the caret comes to the value. A number's name is
  dragged sideways to change it, with Shift for fine steps, as one undo. Use them for any row of settings beside the work;
  a box is for a form that is filled in and sent.
- **A chart says what its lines are above it.** `Chart` makes its own legend from two series up. Give it `legend` only when
  the names also choose what is drawn (a notebook's chart), with the `ui-chart-key` marks, so there is one list and not two.
- **On or off:** a switch at the trailing edge of its row, with no "On" or "Off" next to it.
- **Settings rows:** grouped cards. Name and one gray line on the left, the control on the right, controls sharing one
  width.
- **Saving:** changes in Settings, a popover or an inspector are kept as made. Esc puts back what was there. A sheet
  that creates something can have Cancel and an action button.
- **Destructive actions** are never a one-click inline icon: a context menu, the Delete key with Undo, or red text at
  the end of a sheet. What can't be undone asks first.
- **Undo:** after a change Ctrl Z can take back, the shared Undo pill (`ui/UndoToast`): one line, Undo and ×, at the
  bottom, never covering content and never taking focus. Something made in another place (“Added 3 tasks to
  Inbox”) can have Open before Undo, never something already on screen; two actions is the most a pill has.
- Use the shared controls in `apps/desktop/src/ui/`; don't draw your own.

## Lists, grids and empty states

- **The content comes first** (Andrew, 23 December 2026: "Our other apps need modernization as well"). A page opens on
  one clear thing, large: the month's spending in Finance, the person in Contacts, the film in Media. Color comes from the
  content, never from decoration. Space and size set parts apart; a box or a line is the last resort.
- **A thing opens to be read, then changed.** An event, a contact or a sign-in opens as a page about it, not as a form.
  Pressing a part changes that part, and Edit (Enter) opens all of them.
- **A person has one face everywhere** (`Face.tsx`): their photo from Contacts, else their initials on a color worked out
  from their name. Do not draw initials another way.
- **Press and hold a name to look** (`Peek.tsx`). It works on any name in the page's text and on every `Face`. A quick
  press still does what it did. Put `data-no-peek` on a surface where holding already means something.
- **The past is shown in the thing itself** (`ThroughTime.tsx`): earlier versions are the page as it was, with what
  changed marked, on a slider. A list of versions is the second way in, not the first.
- **Something dropped goes to where it belongs** (`ReceiptCard.tsx`): Mobius does it, shows where it went and why, and
  offers Undo. When it is not sure it asks; it never guesses.
- **What a page waits for comes to it** (`CodeButton` in `Browser.tsx`): one button beside the address that says exactly what it
  will put in, only where it is sure it belongs. The person presses it, and presses the page's own button after.
- **What goes together says so** (`GoesWith.tsx`): each thing by its app's tile, its name and one gray line, opening it.
- Section headers in a panel are sentence case, small, semibold and gray ("Notebooks"). No all-caps, except
  parameter labels in a pro app's panels ("DECAY").
- Rows of a fixed kind (mailboxes, settings sections) have one outline glyph. Rows of the person's content have a
  title and, in content lists, one gray line under it.
- A count is a plain gray number at the trailing edge. One mark per row.
- Search in a panel is the shared field (`SidebarSearch`).
- No help text, storage notes or explanations in a panel. They go in Help, a tooltip or the empty state.
- Overlapping items in a grid (calendar events) sit side by side.
- A grid of data is an ARIA grid: one Tab stop, arrows move, Enter or F2 edits, Esc cancels.
- Numbers are right-aligned with one number of decimals per column, in the regional format.
- An empty view uses the shared empty state: a small gray drawing, one short line, the New action, and up to three
  starts where a blank page is hard to begin. Nothing made up is ever put among the person's own things.
- Loading shows placeholder bars, never a spinner in content.

## Editors

- Text editors use the tool row: **Aa** (styles, formats, lists), then a few inserts (checklist, table, link,
  picture), then history. Notes and Docs share the same Aa.
- The page font is Inter unless the person picks a serif, which changes body and headings together.
- A document's outline is a panel, not a list drawn inside the page.
- Versions show the text as people read it, never the stored Markdown.

## Mobius

- **Three sizes:** full (Home and the Agent app), beside (the Mobius panel) and in place (verbs on a selection, with
  the result dashed where it lands). There is no fourth.
- **The Mobius panel starts closed in every app** (Andrew, 24 November 2026: "the mobius pannel should default to
  staying closed"). The Mobius icon, Ctrl Shift M or a Mobius action in the app opens it, docked right. It is just
  Mobius: the thread, its cards and the composer, never an app's tabs.
- **Once open, it is never an empty column**: it shows **Waiting for you** as real objects (the reply to Priya, the
  Pad idea) with Open or Review, then ideas as chips above the composer.
- **The message box says what Mobius would look at** ("Ask about your mail"); with nothing in particular, "Message
  Mobius".
- **Working is always visible:** numbered steps that name each app, the dot-matrix working indicator, and Stop.
- **Mobius Live** says one thing at a time, on a bar only as wide as that thing. When it needs an answer the bar becomes
  a card: a question, what will happen, and two answers named for what they do ("Don't send", "Send"). Stop and Take
  over show the whole time Mobius works ([Mobius Live](mobius-live.md)).
- **Mobius speaks when you spoke**, and answers in writing when you typed. The speaker in the message box and on the
  Live bar changes that in one press.
- **Results are real objects** (the task, the event, the draft), with Keep all or Discard per turn. Questions and
  approvals are buttons.
- **A change Mobius made stays dashed where it happens**, with one floating **Why · Edit · Discard · Try another · Keep**
  bar near it and the request in one line under it. Keep is in ink and is the primary action. No banners across the top
  and no second copy of the proposal elsewhere.
- **The composer** has four controls: the plus button, Mode (Agent, Ask, Plan and the app's own), Permission (Ask each
  time, Review changes, Apply changes, Auto) and the model. What Mobius asks about each time, and what Auto and Run
  everything change, is in [What always asks](../guide/working-with-mobius.md#what-always-asks). A "never" rule
  always wins.
- An app extends the panel only through the shared slots and cards in [Instrument](instrument.md#the-mobius-panel-shaped-by-the-app).
- Nothing floats over the web page in the Browser: Ask in the bar offers what to do with the page.

## Text, dates and numbers

- Plain words in full sentences, using the names people see.
- **Sentence case everywhere**: menus, right-click menus, Ctrl+K, tips, buttons, labels, titles and messages ("Move to
  Trash", "Bring to front", "Close other tabs"). One tool's name shows on its tip, in a menu and in Ctrl+K, so it is
  written one way. Names keep their capitals: apps, products, and places in Mobius (Trash, Inbox, Recently Deleted). So do
  the names of devices, presets and settings on them in Music. `ui/wording.test.ts` checks the commands.
- An action that opens a dialog ends in one ellipsis character, "…", never three dots.
- Dates and times go through `apps/desktop/src/common/time/dates.ts` and follow the computer's regional format. A screen never
  mixes 13:00 with 1:00 PM.
- Don't show file formats or storage details where a person's word will do.

## Motion

Motion shows what is live (the playhead, meters, Mobius working) or where something came from or went. Nothing else
moves.

- Use the tokens: `--dur-fast` (120ms) for small changes, `--dur-med` (200ms) for panels and views, `--ease` to
  arrive, `--dur-exit` (150ms) with `--ease-exit` to leave. React uses `spring` and `quick` from `motion.tsx`.
- Things leave the way they came, a little faster. Moving through time slides in the direction you moved.
- Changing app: picked with the pointer, the new app settles out of what was clicked (a fade from 98.5%, 180ms, never
  a big scale that blows text up). From the keyboard it only lifts out of a dim in 120ms: a shortcut never waits on
  motion (`switchIn`).
- A dock of panels slides out of its window edge as it opens and back as it closes (200ms in, 150ms out). The panels
  keep their full size while the dock's own size grows, and the app beside it gives up its room smoothly
  (`dockIn`, `dockOut`). Switching app does not slide docks: the whole app settles in instead. Opening or closing
  Settings settles in the same way.
- A new page in the same place (a Settings section, another conversation in the Mobius panel) rises 4px out of a light
  fade in 150ms, as System Settings turns a page (`pageIn`).
- The launcher grows in, and fades out in 120ms as it closes (`popOut`). The focus is back in the app at once, so the
  next keys never wait for it, and it takes no clicks on its way out.
- **What Mobius has just made is seen arriving** (`arrive.ts`), in every app the same way. It grows from where it belongs:
  a row opens its height, an event or a clip opens from its start, a card or a slide settles from 96%, a page's blocks
  come down into place, the words in a table's cells fade in, a chart's bars rise from the axis. Several come one after another, 60ms
  apart or closer, all within 700ms, and a light tint fades after them. Only while Mobius works or has just finished,
  and only what is new: opening an app, scrolling and typing never play it. The thing is real from its first frame, so
  nothing waits, and a number never counts up to its value. With Reduce Motion it is a fade.
- Keep settles a proposal solid in place; Discard fades it out and the space closes.
- Only one thing loops at a time: Mobius working, or the playhead.
- **The logo keeps still.** It never turns, sways or swells: light and color move in it, and only while Mobius listens or
  works.
- What stays on screen while it changes, such as the Live bar, is one body: it stretches to its new size on a soft spring
  with no bounce, what stays in it glides, and its words change through a short blur (`live-flow.ts`).
- Hover and press change color only.
- With Reduce Motion, slides and scales become a short fade and loops stop.

## Icons

One set of outline icons, 1.5px stroke on a 16px grid, in `currentColor`: gray at rest, ink when current or hovered. App
tiles are the one exception: white on the app's color, at least 3:1.

## Accessibility

- Everything works from the keyboard and shows the focus ring.
- Text keeps 4.5:1 contrast and icons 3:1 in every theme.
- Click targets are 28px; small marks inside a row (a tab's ×, a layer's eye) are never under 20px.
- The interface grows to 200% (Settings › Appearance) and still works.
- Nothing is told by color, sound or motion alone: a shape, a word or a tick says it too.
- A message that offers something to press (Undo) stays at least 8 seconds, and what it offers is also somewhere else
  (Ctrl Z). Nothing you must read goes away by itself.
- With Increase Contrast or forced colors, hairlines get stronger and fills become outlines.
- Test with Reduce Motion, Increase Contrast and a narrow window.

## Apple's guidelines as a checklist

We read Apple's Human Interface Guidelines (developer.apple.com/design, read 22 December 2026) as a checklist and keep
what helps a desktop workspace. Mobius keeps its own look, icons and font, and follows Windows for window buttons,
shortcuts and system dialogs. Much of theirs was here already. What we took:

- **Setting up:** teach by doing, not by showing. Setup is short, can be skipped, and never comes back by itself, but
  the Guide can always open it. Good defaults mean most people change nothing. A download never holds up the start.
- **Asking for access:** ask when the thing that needs it is first used, and say what it is for.
- **Settings:** few, and only what is rarely changed. What belongs to one task sits where the task is (the speaker in
  the message box). Never ask for what the computer already knows (dark mode, the time format). When words point to a
  setting, they are a button that opens it, not a path to follow.
- **Feedback:** status sits beside what it is about. Say when something didn't work and what to do next; don't announce
  what was expected. Ask first only when the loss is unexpected and can't be undone.
- **Help:** a tip is one or two sentences about what is in front of you. Don't explain how ordinary buttons work.
- **Words:** a button is a verb ("Send", never "OK" for a choice that does something). An error says how to fix it
  ("Choose a password of at least 8 characters"), without blame, "oops" or "we". "Your" only when it is needed.
- **Motion:** things done all day don't animate beyond their hover, and no one waits for motion to finish.
- **Layout:** the most important thing is at the top left. Nothing essential sits only along the window's bottom edge.
- **Toolbars:** icons without words, at most three groups, ordinary actions first; every tool also reachable another way.
- **Sidebars:** to the window's edge, grey with grey icons, and hidden with one button.

Where we differ on purpose: panels at the side are solid, not glass; no accent color; the command window, File and the
tabs instead of a full menu bar on Windows; and more than three groups in a tool row where the app is a professional
tool. The first three are Andrew's choices, so changing them is his call.

## Check your screen

Before a pull request that changes a screen, look at it in light and dark, at full width, in a narrow window and at
200%, and answer these:

1. Squint: is the work the first thing you see?
2. Is there one main action, and does its label say what happens?
3. Does it use the shared pieces (`ui/`), with corners, colors and sizes only from the tokens?
4. Do hover, pressed, chosen, focus and dimmed look as they do in every other app?
5. Would someone new know what to do next, also when it is empty, loading or has failed?
6. Does everything work from the keyboard, and is nothing told by color alone?
7. Is what Mobius did visible, and can it be put back?
8. Is any word, line or button there that could go?
9. Is it as calm as before with every app added and a busy day ([Keeping it calm](#keeping-it-calm))?

Some of it is checked by tests: `ui/guards.test.ts`, `ui/wording.test.ts`, `style-names.test.ts`, `motion-css.test.ts` and `e2e/window/a11y.spec.ts`.
A rule that a test can check should get one.

## What changed and why

Newest first. The full older pages are in [the archive](../archive/).

| Date | Now | Before | Why |
| --- | --- | --- | --- |
| 24 Dec 2026 | One [floating Mobius](floating-mobius.md) over other programs: a field that grows into the answer | Little Mobius, the launcher's own window and the Live bar's card, each with its own look and place | Andrew: "our old little mobius seemed a bit out dated", and "Yes, as drawn" to one in their place |
| 24 Dec 2026 | Home shows three rows in a group and Foresight's offer as one short card; the Store's rows say what an app is in a few words and show Open under the pointer; What Mobius can do lists only the apps that differ from the permission (Andrew: "Yes, all three") | Five rows, a tall offer, 27 Open buttons beside lines cut off with "…", and a switch for each of 32 apps | Nothing is taken away, and the screens stay calm with every app added |
| 24 Dec 2026 | Undo and Redo are dimmed in every app while there is nothing to take back; + on a new Home opens the launcher; Changes lists each request with space round it and no card | Undo looked ready in an empty app; + did nothing you could see; a box round each request | A button that looks ready does something |
| 24 Dec 2026 | Settings beside the work are rows with no box, whose name is dragged to change a number (`ValueRow`, `TextRow`) | Columns of outlined fields in Design's typefaces, animations and Rooms | The values are read first, and the work is not beside a form |
| 24 Dec 2026 | Ctrl K opens the launcher as the field alone, with three round buttons; the down arrow, or the app's icon in the bar, shows the day and the apps (Andrew chose "The simpler one") | The day, what waits and every pinned app each time | Most of the time you open it to type, and your work stays in view |
| 24 Dec 2026 | The Mobius panel at rest has no boxes: what is open as plain large facts, what waits as rows with the app's tile, listed once. Its message box is rounder and holds +, the permission and Talk, Dictate, Send; mode, model and speaking aloud wait under + unless they are not at their usual (Andrew said yes to the pictures) | Outlined cards, dashed icon squares, a gray dashed strip repeating what waits, and five controls in one row | Space instead of outlines, and choices you rarely change out of the way, as on Home |
| 24 Dec 2026 | The launcher is glass over the page, as tall as what it holds, with the day as plain words; model usage shows there once turned on in Settings (Andrew said yes to the pictures) | A white sheet over a gray window, four stat boxes, an empty lower third | The page stays in view, and tokens and cost are for whoever asks |
| 24 Dec 2026 | Buttons with words, pop-up buttons and view switches are soft capsules with no line; shortcuts are plain gray words; Activity and Changes start below the bar (Andrew: "making apps more apple like", "some things might be dated") | 6px boxes with a hairline; each key in its own box | Round and soft is how the bar, Live and Home already look, so the rest looked older beside them |
| 23 Dec 2026 | What Mobius has just made is seen arriving, one way in every app | It was simply there, or pulsed, or rose, each app its own way | You see what was made and where, without looking for it |
| 2026-12-23 | With no AI chosen, Home keeps the day and the apps and offers the choice as one card; the Ask box says the app works without one | The choice of a model filled Home and hid everything else | The apps work without an AI, and a new person should see that first |
| 23 Dec 2026 | Mobius Live is one glass bar that changes shape, with the icon's colors along its edge; the logo keeps still and only its light moves (Andrew: "something more apple like", "more sleek", "Should the logo just be static", then "Yes, in the icon's colors") | A solid bar replaced by the next one, round gray buttons, and a logo that turned over and blinked | One calm thing to follow; color says how loud you are or how far the work is, and Live matches the icon |
| 23 Dec 2026 | The mark has rounder loops, wider gaps and sits centered by eye; the app icon is that shape in glass, in every color (Andrew chose "Full spectrum") | Narrow loops, thin gaps, set high in its box; a flat white mark on violet | It stays clear when small, and the icon on the taskbar is as rich as the app |
| 23 Dec 2026 | What Mobius made can be edited before it is kept (Andrew: "we have keep and discard but edit would actually be useful as well") | Keep or Discard; Edit in two places, each named its own way | A suggestion that is nearly right is changed, not thrown away |
| 23 Dec 2026 | Every command is in sentence case | Title Case in menus, sentence case on buttons | The same tool stood in both, so its name was written two ways; nine labels in ten already had this one |
| 23 Dec 2026 | Media, Money, Contacts, Messages, Tasks, Passwords and Calendar open on one clear thing, with color from the content (Andrew: "Our other apps need modernization as well") | Tables, boxes and forms from the first line | What matters is seen first; the rest is one press away |
| 23 Dec 2026 | The bar's tools, menus and pop-ups are glass over the work (Andrew: "Lets keep going into that hig liquid glass design") | A solid band across the page, with a line under it | The work runs the full height of the window, and it is plain what is a control and what is yours |
| 23 Dec 2026 | Apps are in seven groups by kind of work, and Store has fields of work whose apps are added together (Andrew: "Seven groups, plus sets by field") | Every day, Work, Studio | Those were too broad: CAD, Code and Music sat side by side, and nothing said what an engineer needs |
| 23 Dec 2026 | Canvas is called Paint, Board Whiteboard, Scene 3D, and Publish Page layout (Andrew: "Rename all four"). Ids, folders and file formats keep the old words, and search finds both | The old names | Canvas and Board sounded alike, Scene did not say 3D, Publish sounded like putting something online |
| 23 Dec 2026 | Knowledge and Cards are in Notes, PDF and Publish in Docs, Forms in Database, notebooks in Code (Andrew: "Yes, all five", "Yes, as drawn") | An app each | Fewer places to look: a thing is found beside the work it belongs to |
| 23 Dec 2026 | Typefaces are in Design and animations in Video (Andrew: "We will go with your recommendation") | An app each | A typeface is drawn for a design, an animation for a cut. Rooms stays its own app: CAD is parts, Rooms is a home |
| 23 Dec 2026 | Home in a space is a front page: cards, then what needs you beside what is coming up | The hello, then one long column that repeated what waits | A project is a place to pick up work, seen at a glance |
| 22 Dec 2026 | The new look's bar is icons alone, with no More; each tool is beside what it changes (Andrew: "we should go icons alone") | Words under the icons, and More with every tool | Calmer, and tools are found where they are used, or by name with Ctrl+K |
| 22 Dec 2026 | The left panel is the same grey in every app, with open apps on one row (Andrew: "Lets go ahead with the redesign and organization") | A tint of the open app's color; icons on as many rows as they needed | One window, not thirty; with 11 apps open the icons took three rows and pushed the app's own list down |
| 22 Dec 2026 | Replaced on 23 December. Apps are in three families: Every day, Work, Studio | Browse and find, Write and plan, Create | Named for when they are used, so each has one obvious place |
| 22 Dec 2026 | Settings opens under the same one-row bar as the app it is opened from | Two rows of its own, whatever the app had | Opening Settings changed the whole frame of the window |
| 22 Dec 2026 | The new look's left panel runs to the edge; open work is a row of app icons | A box on the frame; a list of names over the app's list | Two lists squeezed each other |
| 22 Dec 2026 | Home, Docs, Mail, Files and Messages have one row and an Ask box; Docs has comments beside their words | Two rows, the side panel, a list of comments | Fewer things on screen, and each one where it is needed |
| 22 Dec 2026 | The chosen tool is ink on gray in every app | Inverted black in Design, a gray circle in Canvas | One look for "chosen" |
| 22 Dec 2026 | One look for view switches; no boxes around pop-ups in the tool row | Three looks | The same control should look the same |
| 22 Dec 2026 | An empty app may offer up to three starts | No suggestions at all | A blank page is the hardest place to start |
| 22 Dec 2026 | Apps have a color where they are chosen or listed (Andrew: "Yes, both") | Every icon gray | Apps are found faster by color |
| 22 Dec 2026 | Learn is the Guide: tasks first, then lessons | Lessons only | People ask how to change something, not for a course |
| 22 Dec 2026 | The interface grows to 200% | 150% | Easier to read for more people |
| 22 Dec 2026 | The Browser takes the one-row bar: the address in the middle, its pages by name at the left (Andrew: "Yes, as drawn") | Pages only as rows of the open work; Saved as a second list | The icons above count the pages; names are what people look for |
| 19 Dec 2026 | Mobius Live has its own bar over other programs | Only the panel | Mobius works outside its window too |
| 14 Dec 2026 | Open work in one list at the left; projects are spaces | A list of apps; a Projects app | People move between things, not apps |
| 14 Dec 2026 | Three layouts, by the kind of work | One layout for all | A picture needs more room than a letter |
| 5 Dec 2026 | Two rows, tabs and tools; being easy to use beats this guide | One tool row and a menu bar | Tools can be seen instead of remembered |
| 27 Nov 2026 | Mobius is uncolored at rest, in color while it works | Indigo | The color now says something |
| 24 Nov 2026 | One guide | Five pages that overrode each other | One place to look |

## How these guidelines grow

- **Anyone may improve a rule.** Change it here in the pull request that needs it, with what is better about it, and add
  a line above.
- **Ask Andrew first** when it would replace something he chose himself or change how every app looks. Bring before and
  after pictures. Put his words here with the date when he decides.
- **Fix it at the source.** A problem in three apps is a missing shared piece. The Builder owns the frame, the thread
  leading the look owns this page and the shared styles, and the Apps lead owns what is inside the apps.
- **Drop a rule** nobody could apply to a screenshot.
