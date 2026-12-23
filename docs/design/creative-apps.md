# Apps to add, and what to build into the apps we have

Andrew asked (29 November 2026) which apps Mobius should add down the line, what each is, why Mobius needs it, what
it competes against, and what should be built into the apps Mobius already has instead. His decision the same day:
**focus on the apps we have; new apps are explored later, and none is approved.** So this page leads with what to
build into each existing app, then keeps the candidate new apps for later.

> Since then he approved Part 2's apps (3, 8 and 9 December) and they are built: see [New apps](new-apps.md),
> [Paint](paint.md), [Publish](publish.md), [Motion](motion.md) and [CAD](model.md). Since then the list may change again: [Recorder](recorder.md) was added in December 2026.

## How each idea is judged

- **App or feature** follows [shaping-mobius.md](shaping-mobius.md#the-rule-app-or-feature). A thing is an app when
  it has its own kind of thing, needs its own main view, is opened on purpose for that work, and no other app's view
  would do the job as well. Anything else is a feature of the app whose things it works on, or of the shell.
- **Licences** follow [licences.md](../reference/licences.md): embed only permissive code (MIT, Apache-2.0, BSD, ISC,
  Zlib, MPL-2.0, 0BSD and the like); never bundle GPL, LGPL or AGPL. Running a program the person installed, or a part
  of Windows, is not embedding. Licences here were checked on 29 November 2026 from crates.io and npm records (each
  project's declared licence) and the projects' own licence pages.
- **Nothing that costs money, and no Mobius server.** Ideas that need a paid API or a hosted service say so.
- **References** link to official pages; each round reads them in full and cites them, as every app round does.
- **Sizes** are rough: S is one round, M two or three, L four to eight, XL more than eight.

## Part 1. Build into the apps we have (the focus now)

One app at a time, as now. Items marked *queued* are already on a lead's list; the rest are new.

| App | Build first | Competes with | Size |
|---|---|---|---|
| **Music** | *Queued:* MIDI effects and modulators, then CLAP and VST3 plugins. Then audio clean-up on audio clips (noise, hum, loudness, a spectral view) and a Score view of a track as sheet music (OpenSheetMusicDisplay BSD-3 or VexFlow MIT; Verovio is LGPL and out). DJ decks later. | Ableton Live, [Audition](https://www.adobe.com/products/audition.html), Dorico, rekordbox | M each |
| **Video** | Edit by transcript: delete words to cut, "remove the ums" as a dashed edit, captions from the same text (`whisper-rs`, Unlicense). Screen recording into a project (`windows-capture`, MIT; OBS is GPL). This covers podcasts, so no podcast app. | Premiere, [Descript](https://www.descript.com/), [Loom](https://www.loom.com/) | M, S |
| **Photo** | Layers, masks and retouching, with generative fill through the Images model, dashed. Then a library: ratings, flags, keywords, faces, and raw files through Windows' codecs ([WIC](https://learn.microsoft.com/en-us/windows/win32/wic/native-wic-codecs) and Microsoft's free [Raw Image Extension](https://apps.microsoft.com/detail/9nctdw2w1bh8)), because every raw decoder found is copyleft: rawloader and quickraw (LGPL-2.1), imagepipe (LGPL-3.0), LibRaw (LGPL-2.1 or CDDL, [its licence page](https://www.libraw.org/node/1350)). | Photoshop, [Lightroom](https://www.adobe.com/products/photoshop-lightroom.html), Apple Photos | L, M |
| **Design** | Vector drawing: pen and curve editing, booleans, gradients, SVG in and out, icon sets (`kurbo`, `lyon`, `resvg`, all MIT or Apache-2.0). Then prototypes: links between frames and a play mode. | Figma, [Illustrator](https://www.adobe.com/products/illustrator.html), Sketch | M, S |
| **Code** | *Queued:* Mobius checks the preview itself. Then a notebook view for `.ipynb`: cells, outputs, charts, run on the person's own Python or a Rust kernel (`evcxr_jupyter`, MIT or Apache-2.0); `@jupyterlab/services` is BSD-3 if the Jupyter protocol is wanted. | VS Code, Cursor, JupyterLab | M |
| **Canvas** | Diagrams: flowcharts, sequence and mind maps that lay themselves out, Mermaid text in and out (`mermaid`, `dagre`, MIT; elkjs is EPL-2.0 or GPL-3.0 and out). | [Miro](https://miro.com/), draw.io, Excalidraw | M |
| **Slides** | Export to PDF and PowerPoint, video and Motion-style builds on a slide, start a deck from a Design frame. | Keynote, PowerPoint, Google Slides | M |
| **Docs** | Screenplay mode in the open [Fountain](https://fountain.io/) format; long writing split into parts; citations from Research. | Word, Google Docs, Final Draft, Scrivener | S each |
| **Notes** | Journal: a page a day, prompts, "on this day", mood and places. A web clipper from Browser. | Apple Notes, Notion, [Day One](https://dayoneapp.com/) | S, S |
| **Tasks** | Habits: a repeat with a streak and a gentle check-in. A board view. A timer that records time against a task. | Things, Todoist, Streaks, [Toggl Track](https://toggl.com/) | S each |
| **Projects** | Time from Tasks rolled up per project, a timeline of target days, and a "bill this" export for Money later. | Linear, Asana, Harvest | M |
| **Calendar** | Places on a map with travel time, trips as a day-by-day itinerary from booking mails, and free-time suggestions. MapLibre (BSD-3) draws maps; the OpenStreetMap tile servers forbid heavy use ([policy](https://operations.osmfoundation.org/policies/tiles/)), so tiles come from an offline PMTiles file (`pmtiles`, MIT or BSD-3) or a key the person brings. | Google Calendar, Fantastical, TripIt | M |
| **Sheets** | Pivot tables and charts in the sheet, bank CSV import with columns recognised, a budget template. | Excel, Google Sheets, Numbers | M |
| **Database** | Forms to add rows (for the person's own entry; sharing a form needs a server, so that waits), and board and gallery views. | [Airtable](https://www.airtable.com/), Google Forms, Notion databases | M |
| **Knowledge** | Flashcards made from pages, reviewed on a schedule (FSRS: `fsrs` BSD-3, `ts-fsrs` MIT). Anki decks can be imported as a format, but Anki's code is AGPL ([its licence](https://github.com/ankitects/anki/blob/main/LICENSE)). | Obsidian, Notion, Anki | M |
| **Browser** | Passwords and passkeys filled from a vault (with the Passwords idea below), translate a page, and send a page to Notes as a clipping. | Chrome, Arc, Safari | M |
| **Mail** | *Known gap:* forwarding attachments. Then snippets, one-click unsubscribe, and a send-later queue view. | [Superhuman](https://superhuman.com/), Gmail | S each |
| **Messages** | Voice and video calls later (LiveKit is Apache-2.0; Element Call is AGPL and out). | Slack, Element, Teams | L |
| **Files** | 3D viewing for glTF, STL and 3MF (three.js MIT, `gltf` MIT or Apache-2.0), scan a paper with OCR (`tesseract.js`, Apache-2.0), PDF preview. | Explorer, Finder, Google Drive | S each |
| **Reader** | PDF mark-up, forms, signing and page reordering (`pdfjs-dist` Apache-2.0, `pdf-lib` MIT); EPUB books (`epubjs`, BSD-2). | [Acrobat](https://www.adobe.com/acrobat.html), Apple Books, Readwise Reader | M |
| **Shell** | Generated media from the person's models (pictures, clips, sounds, voices) dashed in the app that asked; screenshot and mark-up; clipboard history and snippets in the launcher. | Firefly, CleanShot, Raycast | S each |

## Part 2. Candidate new apps (later, none approved)

### Paint

- **What:** drawing and painting from a blank page: brushes with pressure, layers, pixel art, animation frames later.
- **Why:** people draw on tablets and pen laptops; Photo edits pictures that exist, and Design draws shapes, not strokes.
- **Competes with:** [Procreate](https://procreate.com/), Krita, Clip Studio Paint, Photoshop's painting.
- **App or feature:** passes as an app: its own thing (a painting), its own view (a brush canvas), opened on purpose,
  and Photo's view (a library and adjustments) would not do as well. It shares Photo's layer engine, which is why
  layers come to Photo first (Part 1).
- **Mobius adds:** reference boards from a prompt, colour palettes, a dashed underpainting or flats to paint over.
- **Licence:** Krita is GPL ([its licence page](https://krita.org/en/about/license/)), so reference only; Aseprite is
  not open source. Size L.

### Publish

- **What:** page layout for print and PDF: frames that text flows between, master pages, styles, a print-ready PDF.
- **Why:** a brochure, zine, book or CV whose look on the page matters; Docs' view is flowing text without pages to
  place things on.
- **Competes with:** [InDesign](https://www.adobe.com/products/indesign.html),
  [Affinity Publisher](https://affinity.serif.com/publisher/), Canva print.
- **App or feature:** an app (a publication of fixed pages, a spread view).
- **Mobius adds:** "lay this doc out as a four-page brochure" as dashed pages; fit copy by rewriting, not shrinking;
  a pre-print check.
- **Licence:** build on [Typst](https://typst.app/) (`typst`, `typst-pdf`, Apache-2.0). Scribus is GPL. Size M.

### Motion

- **What:** motion graphics and 2D animation: layers moving over a keyframe timeline with curves.
- **Why:** animated titles for Video, logo stings, explainers, animated icons for the web.
- **Competes with:** [After Effects](https://www.adobe.com/products/aftereffects.html),
  [Apple Motion](https://www.apple.com/final-cut-pro/motion/), [Rive](https://rive.app/).
- **App or feature:** an app; Video's view is a row of shots, not layers with keyframes (After Effects and Premiere
  are separate for the same reason).
- **Mobius adds:** "make this title slide in and settle" as dashed keyframes; ease described in words; a Design frame
  or a slide turned into a composition.
- **Licence:** export [Lottie](https://lottiefiles.github.io/lottie-docs/); `velato` (Apache-2.0 or MIT) and
  `lottie-web` (MIT) play it; `@rive-app/canvas` (MIT) for Rive files. Size L.

### Model

- **What:** CAD for parts: constrained sketches, extrude, revolve, fillet, an editable history, STL, 3MF and STEP.
- **Why:** 3D printing and making things; no Mobius app has a 3D view.
- **Competes with:** [Autodesk Fusion](https://www.autodesk.com/products/fusion-360/overview),
  [Shapr3D](https://www.shapr3d.com/), [Onshape](https://www.onshape.com/), FreeCAD.
- **App or feature:** an app.
- **Mobius adds:** "a bracket for a 20 mm pipe with two M4 holes" as a dashed part with history; "make the wall 3 mm";
  a print check (thin walls, overhangs).
- **Licence:** the kernel is the risk. Permissive: truck (Apache-2.0, `truck-stepio` for STEP), Fornjot (0BSD,
  early), Manifold (`manifold3d`, Apache-2.0 or MIT), `threemf` (0BSD). Open CASCADE is LGPL
  ([its licence page](https://dev.opencascade.org/doc/occt-7.7.0/overview/html/occt_public_license.html)), which also
  rules out `replicad`; PrusaSlicer is AGPL ([repository](https://github.com/prusa3d/prusaslicer)), so Model hands a
  3MF to the person's own slicer. Blender-style sculpting is left out. Size XL, starting with a truck spike.

### Money

- **What:** accounts, budgets, spending by category, and invoices to send, from bank exports.
- **Why:** a workspace that holds mail, tasks and projects is where bills, receipts and invoices already arrive.
- **Competes with:** [YNAB](https://www.ynab.com/), [Monarch](https://www.monarchmoney.com/),
  [Actual Budget](https://actualbudget.org/), QuickBooks and FreeAgent for invoices.
- **App or feature:** an app: its own things (accounts and transactions), its own views (a ledger and a budget), opened
  on purpose. A budget alone could be a Sheets template, which is why that ships first (Part 1); the app is for when
  invoices and accounts are wanted.
- **Mobius adds:** categorises spending as dashed rows; finds receipts in Mail and attaches them; drafts an invoice from
  a project's tracked time; "can I afford this" answered with the numbers it used.
- **Licence:** OFX and QIF parsing (`ofx-rs`, `qif_parser`, MIT); Actual Budget is MIT and could be studied or
  reused. hledger and Beancount are GPL. Live bank links (Plaid and the like) cost money, so files first. Size L.

### Media

- **What:** a player and library for the person's music, films, shows and podcasts, with podcast subscriptions.
- **Why:** Files can play a file, but nothing keeps a queue, remembers where you stopped, or follows a podcast.
- **Competes with:** Apple Music and TV, Spotify (local files), [Pocket Casts](https://pocketcasts.com/), Plex and
  Jellyfin.
- **App or feature:** passes as an app (a library and its queue, a now-playing view). Books go to Reader, not here.
- **Mobius adds:** "something for a 40-minute run", podcast summaries with a jump to the moment, chapters found in
  long recordings.
- **Licence:** `symphonia` (MPL-2.0) decodes audio; Jellyfin is GPL. Size M.

### Passwords

- **What:** a local vault for passwords, passkeys and two-factor codes, filled into Browser and Mail sign-ins.
- **Why:** a workspace with its own browser needs a safe place for sign-ins; an agent nearby must never read them.
- **Competes with:** [1Password](https://1password.com/), [Bitwarden](https://bitwarden.com/),
  [KeePassXC](https://keepassxc.org/), Apple Passwords.
- **App or feature:** an app, opened rarely, like Store, but it holds its own things. It could live under Settings;
  Andrew's call when it comes.
- **Mobius adds:** almost nothing on purpose: Mobius sees that a sign-in exists, never its secret. It can point out
  reused or leaked passwords from hashes, as dashed suggestions.
- **Licence:** KeePass's KDBX format through the `keepass` crate (MIT); KeePassXC is GPL. Security review before any
  build. Size L.

### Type

- **What:** making fonts and icon fonts: a glyph grid, an outline editor, kerning, OTF, TTF and WOFF2.
- **Competes with:** [Glyphs](https://glyphsapp.com/), [FontLab](https://www.fontlab.com/).
- **App or feature:** an app, but niche. Builds on `norad`, `write-fonts`, `skrifa` (MIT or Apache-2.0); FontForge is
  GPL. Size L.

### Tested and not apps

- **Notebook (Jupyter-style):** fails the fourth test. Code's editor can show a notebook as VS Code does, so it is a
  view in Code (Part 1).
- **Podcast editor:** Video's edit by transcript does it (Part 1).
- **DJ:** a mode of Music beside Session and Arrange.
- **Forms, diagrams, journal, habits, time tracking, flashcards, maps and trips:** each acts on another app's things,
  so each is a feature (Part 1).
- **Play (games):** passes the rule, and [Godot](https://godotengine.org/) is MIT
  ([licence page](https://docs.godotengine.org/en/stable/about/complying_with_licenses.html)), but an engine is as big
  as Mobius. Not now.

## Recommended order

1. **Part 1, one app at a time**, starting with what people open most and what gives the most joy per round:
   Video's edit by transcript, Design's vector drawing, Photo's layers, Canvas diagrams, Tasks habits and timer,
   Notes journal, then the rest. Music keeps its own queue.
2. **When new apps are explored:** Publish (cheapest, thanks to Typst), Paint (once Photo has layers), Motion (once
   Design and Video have grown), Money, Media, then Model (biggest and riskiest). Passwords and Type only on demand.

## Decision for Andrew, when he wants it

Which Part 1 items go first. New apps stay unapproved until he asks to explore them.
