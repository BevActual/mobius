# Layout families

Mobius is one app with many apps inside it. This note asks whether one shared layout serves all of them, looks at
how other products that hold very different tools in one window answer that, measures our own apps, and proposes a
rule: **share the system, let the layout come from the kind of work.** Photo is the first app changed to it
(see "The pilot").

Status: the rule is in use. The list steps aside in Photo, Slides, Canvas and Design; what is left is under
[If the pilot is liked](#if-the-pilot-is-liked).

## The question

Every app sits in the same frame: a two-row top bar (menus and tabs, then tools), a list panel on the left, the work
in the middle, an inspector and Mobius on the right. That frame was drawn for Docs and Sheets. The question is
whether it is right for an app where the work is a picture, a timeline or a mailbox.

## What other products do

Desk research, 14 December 2026. Product pages and vendor posts say what the vendor wants said; they are marked.

| Product | What is the same everywhere | What changes with the work |
| --- | --- | --- |
| Affinity (2025, one app from three) | One file type, one window, one set of panels that can be rearranged | Three "studios" (Vector, Pixel, Layout) each bring their own tools; people build and share their own studios. Vendor's reason: "design, edit, and publish without switching apps or breaking flow" [1, vendor] |
| Blender | Every editor has a header laid out the same way, tools on the left, a sidebar on the right; editors "should all follow the same design patterns" [2] | Workspaces: "a working environment for a specific task", each with its own arrangement of editors [3] |
| DaVinci Resolve | One project and timeline, one row of pages at the foot | Each page (Edit, Color, Fusion, Fairlight, Deliver) is a different layout with only that stage's tools [4] |
| Microsoft 365 | Fluent controls, account, sharing, comments | Word keeps the full ribbon; Outlook moved to a single line of commands because people "enjoyed the smaller command-set" [5, vendor] |
| VS Code (2026 refresh) | Tokens for spacing, size and colour; one shell | The editor and the Agents window are "each optimised for its own purpose"; a density setting came back after people lost room for code [6, vendor] |
| Adobe | Spectrum: apps "should share the same fundamental structure" [7, vendor] | Each app still has its own tool rail, panels and workspace presets |

What goes wrong when one app does everything:

- **The same thing in every surface makes each surface denser.** A market analyst's account of ClickUp: "each new
  surface adds more settings, relationships, and edge cases", and the cure is "hiding complexity behind better
  defaults" [8, analyst's view].
- **Separate layouts need shared behaviour.** Resolve's long-standing complaints are not that the pages look
  different; they are that the same job works differently on two pages and that simple changes need a page
  switch [9, user forum].
- **Consistency is not the goal.** Grudin's "The case against user interface consistency": consistency is what to
  fall back on when the task is not known, and the task should win when it is [10]. Nielsen Norman Group: break a
  convention only when it is "absolutely necessary to the task or will improve efficiency" [11]. Atlassian took a
  uniform card back out when it hid the one number people came for [12].

The pattern across all of them: **the frame, the controls and the behaviour are shared; the arrangement of the work
area is chosen per kind of task, and is remembered.** Nobody who keeps a picture editor and a word processor in one
product gives them the same arrangement.

## Our apps, measured

From the screenshots CI keeps of every app at 1440 by 900 (branch `ci-screens/main`, 12 December 2026) and two taken
for this note. Most CI screenshots show an app empty, so this audit can judge the frame and the bars, and can judge
the work area only where a document was open (Docs, Notes, Slides, Music, Photo).

**The top bar is not the cost.** Both rows together are 76 px, 8% of the window's height. What the second row holds
varies a great deal:

| App | Tools in the second row when open |
| --- | --- |
| Docs, Notes | Full: styles, marks, lists, links |
| Slides, Music | Full: the app's own tools and transport |
| Tasks, Calendar, Files | A few, and they are the right few (New, filter, sort; Today, the view) |
| Mail, Photo's library, Design, Code, Board, Video, Projects, Knowledge, Database, Sheets (nothing open) | Undo, Redo and the overflow button only |

An almost empty second row is a sign that the app's real tools live somewhere else or that nothing is open; it costs
38 px and no more.

**The side panels are the cost.** With a document open:

| App | Work area | Share of the window | What takes the rest |
| --- | --- | --- | --- |
| Docs | Page 826 wide, the text a column inside it | fine: text wants a column | List 247, Mobius 330 |
| Slides | Slide 287 by 161 | 4% | List 247, navigator 190, Format 280, Mobius 330, notes 120 |
| Photo (before) | Photo 434 by 289 | 10% | Albums 247, Adjust 280, Mobius 330, filmstrip 120, wide margins |
| Music | Arrangement 654 wide | under half the width | Browser 416, Mobius 330 |

In Slides and Photo the thing being made gets a tenth of the window or less. (Widths are read off the screenshots, to a few pixels.) The list of other documents stays open
while one of them is being worked on, which is right for Mail and wrong for a photo.

## The proposal

**Shared, in every app** (learned once):

- The frame: title row, tabs and tool row, where Mobius and Comments are, the panel docks and their keys.
- Mobius itself: dashed changes, Keep and Discard, the same composer.
- Files, sharing, comments, history, the launcher, shortcuts.
- Controls, colours, type, motion.

**Chosen by the kind of work** (three families):

| Family | Apps | Arrangement |
| --- | --- | --- |
| Documents | Docs, Sheets, Slides, Notes, Knowledge, Database, Forms | As now: list at the left, tabs with a full tool row, the page in the middle |
| Triage | Mail, Messages, Calendar, Tasks, Files, Reader, Projects | List and detail; a short tool row of the few verbs that matter; the list never hides |
| Studio | Photo, Canvas, Design, Music, Video, Scene, CAD, Code | With something open, the work has the window: the list of other documents steps aside and comes back when the work is closed (in the new look, Photo first, it stays in the left panel, which is there anyway); a neutral stage; tools at the edge of the work; inspector at the right |

The rule that makes this safe is the one Resolve's users ask for: a family changes **where things are**, never **how
they work**. Ctrl+\ shows the list in every family. Mobius is in the same place in every family.

An app with two kinds of work has two layouts and each is remembered on its own (Photo: the library is triage, one
photo is studio). `PanelLayout` takes a `mode` for this.

## The pilot: Photo

One photo open, same window, same panels available:

| | Before | After |
| --- | --- | --- |
| Photo on screen | 434 by 289 | 762 by 508 (3.1 times the area) |
| Album list | Always open | Steps aside while a photo is open; back with the album; shown again with Ctrl+\ and then kept for editing |
| Stage | The theme's paper, wide margins | Neutral grey (no tint, in every theme) to the edges |

Pictures: `/mnt/project-files/screens/photo/studio-layout/before-after.png`.

Not changed in the pilot, on purpose: the top bar, the Adjust panel, the filmstrip, where Mobius sits.

## Slides follows

A deck open is Slides' editing layout, remembered on its own (`slides.edit`): the deck list steps aside, and the
slide navigator, the notes and Format stay. **Decks** at the start of the tool row brings the list back to open
another deck (Ctrl+\ and View do too), and once shown it stays shown. With no deck open the list is there as before.

| At 1440 by 900, Mobius open | Before | After |
|---|---|---|
| Slide on screen | 286 by 161 | 542 by 305 (3.6 times the area) |

Screenshots: `/mnt/project-files/screens/slides/studio-layout/`.

## Canvas and Design follow

The rule is one hook now, `useListAside` (ui/PanelLayout.tsx): it hands back the app's list hidden by default, for a
layout with `mode="edit"`, and a `show` for a button in the tool row (**Pictures**, **Designs**).

| At 1440 by 900, Mobius open | With the list | With the list aside |
|---|---|---|
| Canvas: the painting area | 538 wide | 794 wide |
| Design: the Layers panel | 403 high | 814 high |

In Design the list shared the left dock with Layers, so the canvas is no wider; Layers has the dock to itself.

Video is left alone: its left panel holds the footage the film is cut from, which is the work's own material and not
a list of other documents. The rule is about other documents only.

Screenshots: `/mnt/project-files/screens/canvas/studio-layout/`, `/mnt/project-files/screens/design/studio-layout/`.

## If the pilot is liked

1. Slides: the deck list steps aside while a deck is open (done, above).
2. Canvas and Design: done, above. Scene and CAD: the same rule. Video: not this rule (its panel is footage).
3. Music: the browser's width, and whether the song list should ever show while a song is open.
4. Triage apps: an audit with real data in them (the CI screenshots are empty), then their tool rows.
5. A third screenshot set in CI: each studio app with something open, so this table can be kept honest.

## Sources

1. Canva newsroom, "Introducing the all-new Affinity" (vendor): https://canva.com/newsroom/news/all-new-affinity
2. Blender, Human Interface Guidelines, "Anatomy of an Editor": https://developer.blender.org/docs/features/interface/human_interface_guidelines/editors/
3. Blender, "Blender 2.8 Design Document": https://code.blender.org/2017/10/blender-2-8-design-document/
4. TourBox, "DaVinci Resolve Pages Explained" (sells a controller): https://www.tourboxtech.com/en/news/davinci-resolve-pages-explained.html
5. Microsoft, "Outlook for Windows rolls out its simplified user experience" (vendor): https://techcommunity.microsoft.com/blog/outlook/outlook-for-windows-rolls-out-its-simplified-user-experience/653734
6. VS Code, "Modernizing the VS Code UI" (vendor): https://code.visualstudio.com/blogs/2026/10/15/modern-ui
7. Adobe Spectrum, "Application frame" (vendor; only the page's summary could be read): https://spectrum.adobe.com/page/application-frame
8. Sacra, "ClickUp's one-app complexity tradeoff" (analyst): https://sacra.com/chat/h/0074f22f-f237-420b-96cb-7f45590909f4/
9. Blackmagic forum, "Rethinking How Resolve's Pages Interact 2.0" (users): https://forum.blackmagicdesign.com/viewtopic.php?p=602292
10. Jonathan Grudin, "The case against user interface consistency", Communications of the ACM, 1989: https://www.microsoft.com/en-us/research/wp-content/uploads/2017/01/the-case-against-user-interface-consistency.pdf
11. Nielsen Norman Group, "Maintain Consistency and Adhere to Standards": https://www.nngroup.com/articles/consistency-and-standards/
12. Atlassian Design, "When design consistency is harmful": https://medium.com/designing-atlassian/when-design-consistency-is-harmful-39aa69173848

Nobody was interviewed and nobody outside the project has used Mobius; the measurements are ours and the rest is
other people's published experience.
