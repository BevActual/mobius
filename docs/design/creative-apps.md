# Creative apps: what Mobius could add next

Andrew asked (29 November 2026) which creative apps Mobius should add down the line. This page surveys the creative
categories beyond what Mobius has, tests each one against the app-or-feature rule, and ends with an order to build
them in. It is a plan only: nothing here is built, and Andrew decides each new app.

## Where Mobius stands

The Create group today is Slides, Design, Photo, Music, Video, Code and Canvas (`apps/desktop/src/apps.ts`). The rule
from [shaping-mobius.md](shaping-mobius.md#the-rule-app-or-feature) decides each idea below. A thing is an **app**
when it has its own kind of thing, needs its own main view, is opened on purpose for that work, and no other app's
view would do the job as well. Anything else is a **feature** of the app whose things it works on, or of the shell.

Licences follow [licences.md](../reference/licences.md): Mobius embeds only permissive code (MIT, Apache-2.0, BSD,
ISC, Zlib, MPL-2.0, 0BSD and the like) and never bundles GPL, LGPL or AGPL code. Running a separate program the
person installed themselves, or a part of Windows, is not embedding.

Licences below were checked on 29 November 2026 from the crates.io and npm registry records (which carry each
project's declared licence) and the projects' own licence pages. Reference products are linked to their official
pages; each app's first round reads those pages in full and cites them, as every app round does.

## The shortlist at a glance

| Idea | For | Reference | App or feature | Size |
|---|---|---|---|---|
| **Publish** | Print and PDF layout: magazines, books, flyers, CVs | InDesign, Affinity Publisher | New app | M |
| **Motion** | Animated titles, explainers, logo stings, 2D animation | After Effects, Apple Motion, Rive | New app | L |
| **Model** | CAD for parts: sketch, extrude, fillet, export to print | Fusion, Shapr3D, Onshape | New app | XL |
| Type | Making fonts and icon fonts | Glyphs, FontLab | New app, later | L |
| Play | Small games and interactive pieces | Godot, GDevelop | Not now | XL |
| Painting and layers | Brushes, layers, masks on a picture | Photoshop, Procreate, Krita | Feature of Photo | L |
| Raw and library | Raw files, ratings, flags, keywords | Lightroom | Feature of Photo | M |
| Vector drawing | Pen tool, booleans, SVG, icon export | Illustrator, Affinity Designer | Feature of Design | M |
| Edit by transcript | Cut talk and podcasts by editing the words | Descript, Premiere text editing | Feature of Video | M |
| Screen recording | Record the screen and voice into a Video project | Loom, OBS | Feature of Video (and the shell) | S |
| Audio clean-up | Repair, noise removal, loudness for voice | Audition | Feature of Music's audio clips | M |
| Sheet music | See and edit a part as notation | Dorico, Sibelius | Mode of Music | M |
| DJ decks | Mix tracks live, beat-matched | rekordbox, Serato | Mode of Music, later | M |
| Screenplay and manuscript | Scripts in Fountain, long books in parts | Final Draft, Scrivener | Mode of Docs | S |
| PDF editing | Mark up, fill, sign and reorder PDFs | Acrobat | Feature of Reader/Docs | M |
| 3D viewing | Open glTF, STL, 3MF in Files | Windows 3D Viewer | Feature of Files | S |
| Generated media | Pictures, clips, sounds and voices from a model | Firefly, ElevenLabs | Feature of the shell and each app | S each |

Sizes are rough: S is one round, M two or three, L four to eight, XL more than eight.

## New apps

### Publish (page layout)

- **For:** documents whose look on the page matters as much as the words: a zine, a brochure, a book, a CV, a
  report to print. Fixed pages, frames for text and pictures that text flows between, master pages, a baseline grid,
  styles, and a print-ready PDF.
- **Reference:** [Adobe InDesign](https://www.adobe.com/products/indesign.html),
  [Affinity Publisher](https://affinity.serif.com/publisher/).
- **Why an app:** its own thing (a publication of fixed pages), its own view (spreads with frames), opened on purpose.
  Docs' view is flowing text without pages to place things on, so it would not do the job as well. Docs keeps simple
  documents; a doc can be sent to Publish to lay out.
- **What Mobius adds:** "Lay this out as a four-page brochure" from a doc, notes or a project's files, as dashed pages
  to keep or discard; fit copy to a frame by rewriting a sentence rather than shrinking the type; check a publication
  before print (missing pictures, low resolution, text that runs over, widows).
- **Build on:** [Typst](https://typst.app/) (`typst` and `typst-pdf` crates, Apache-2.0) for type setting and PDF,
  so line breaking, hyphenation and PDF are not ours to write. The view is our own frames on Typst's layout.
- **Avoid embedding:** Scribus (GPL).
- **Size:** M for frames, pages, styles and PDF; more for master pages and threads of text frames.

### Motion (motion graphics and 2D animation)

- **For:** animated titles and lower thirds for Video, a logo that animates, an explainer, an animated icon for a
  site, frame-by-frame or keyframed 2D animation.
- **Reference:** [Adobe After Effects](https://www.adobe.com/products/aftereffects.html),
  [Apple Motion](https://www.apple.com/final-cut-pro/motion/), [Rive](https://rive.app/).
- **Why an app:** its own thing (a composition of layers moving over time), its own view (a canvas over a keyframe
  timeline with curves), opened on purpose. Video's view is a row of shots, not layers with keyframes, so it would not
  do the job as well. This holds for the products too: After Effects and Premiere are separate apps.
- **What Mobius adds:** "Make this title slide in and settle" as dashed keyframes; ease curves named in words; turn a
  Design frame or a Slides slide into a composition; render to Video's timeline, a video file, or a Lottie file for
  the web.
- **Build on:** Design's layers (shared shapes and text), [Lottie](https://lottiefiles.github.io/lottie-docs/) as the
  open file format to export; `velato` (Apache-2.0 or MIT) and `lottie-web` (MIT) can play Lottie files; the Rive
  web runtime (`@rive-app/canvas`, MIT) only if Rive files are wanted.
- **Size:** L.

### Model (CAD)

- **For:** designing parts to 3D print or make: sketch with constraints, extrude, revolve, fillet, holes, a history
  you can go back and change, and export to STL, 3MF and STEP.
- **Reference:** [Autodesk Fusion](https://www.autodesk.com/products/fusion-360/overview),
  [Shapr3D](https://www.shapr3d.com/), [Onshape](https://www.onshape.com/).
- **Why an app:** its own thing (a part or assembly), its own 3D view, opened on purpose; no other app has a 3D view.
- **What Mobius adds:** "A bracket for a 20 mm pipe with two M4 holes" as a dashed part with a feature history you can
  edit; change a dimension in words ("make the wall 3 mm"); check a part for printing (thin walls, overhangs).
- **Build on:** a solid modelling kernel is the hard part. Permissive choices are
  [truck](https://github.com/ricosjp/truck) (Rust B-rep, Apache-2.0, with `truck-stepio` for STEP),
  [Fornjot](https://github.com/hannobraun/fornjot) (Rust, 0BSD, early) and Manifold (`manifold3d` crate, Apache-2.0
  or MIT) for fast mesh booleans; `threemf` (0BSD) for 3MF; three.js (MIT) or our own WebGPU view to draw it.
- **Avoid embedding:** Open CASCADE (LGPL-2.1 with an exception,
  [its licence page](https://dev.opencascade.org/doc/occt-7.7.0/overview/html/occt_public_license.html)), which also
  rules out the MIT `replicad` because it needs `opencascade.js` (LGPL-2.1); FreeCAD (LGPL). PrusaSlicer is AGPL
  ([its repository](https://github.com/prusa3d/prusaslicer)): Model hands a 3MF to the person's own slicer instead of
  slicing.
- **Left out:** Blender-style sculpting, scenes and rendering (Blender is GPL, and a second 3D app is not needed yet).
- **Size:** XL, and the kernel is a risk: truck and Fornjot are less mature than Open CASCADE, so fillets on hard
  edges may fail. The first round should be a spike that proves sketch, extrude, fillet and STEP on truck.

### Later: Type (fonts)

- **For:** drawing a typeface or an icon font, kerning, and exporting OTF, TTF and WOFF2.
- **Reference:** [Glyphs](https://glyphsapp.com/), [FontLab](https://www.fontlab.com/).
- **Why an app:** its own thing (a font), its own view (glyph grid and outline editor). Niche, so later.
- **Build on:** `norad` (UFO sources, MIT or Apache-2.0), `write-fonts` and `skrifa` (Google's fontations, MIT or
  Apache-2.0). Avoid FontForge (GPL).
- **Size:** L.

### Not now: Play (games)

A game maker passes the rule (a game, a scene view, opened on purpose), and [Godot](https://godotengine.org/) is MIT
([its licence page](https://docs.godotengine.org/en/stable/about/complying_with_licenses.html)), so embedding is
allowed. But a game engine is a product the size of Mobius. Small interactive pieces are covered sooner by Design
prototypes, Motion with Rive-style states, and Code with a game template (Bevy, MIT or Apache-2.0). Revisit later.

## Features of apps that exist

### Photo

- **Painting and layers** (Photoshop, [Procreate](https://procreate.com/), Krita): layers, masks, brushes with
  pressure, selections, and a Paint mode for drawing from a blank page. It works on a picture, so it is Photo's,
  not a new app. Generative fill and remove go through the Images model, dashed. Krita is GPL
  ([its licence page](https://krita.org/en/about/license/)), so its code is a reference only. Size L.
- **Raw and library** ([Lightroom](https://www.adobe.com/products/photoshop-lightroom.html)): ratings, flags,
  keywords, faces, search by what is in the picture, and raw files. Every raw decoder found is copyleft: rawloader and
  quickraw (LGPL-2.1), imagepipe (LGPL-3.0), and LibRaw (LGPL-2.1 or CDDL,
  [its licence page](https://www.libraw.org/node/1350)), whose MIT Rust wrappers still pull it in. So Photo reads raw
  through Windows' own codecs ([WIC](https://learn.microsoft.com/en-us/windows/win32/wic/native-wic-codecs)), with
  Microsoft's free [Raw Image Extension](https://apps.microsoft.com/detail/9nctdw2w1bh8) where the camera needs it.
  Size M.

### Design

- **Vector drawing** ([Illustrator](https://www.adobe.com/products/illustrator.html)): pen and curve editing,
  booleans, gradients, SVG import and export, icon sets (ICO, PNG sizes). Build on `kurbo` and `lyon` (MIT or
  Apache-2.0) for curves and `resvg` (Apache-2.0 or MIT) for SVG. Size M.
- **Prototypes** (the part of Adobe XD people used): links between frames and a play mode. Size S.

### Video

- **Edit by transcript** ([Descript](https://www.descript.com/)): a transcript beside the timeline; deleting words
  cuts the footage, "remove the ums" is a dashed edit, captions come from the same text. Speech to text runs on the
  PC with `whisper-rs` (Unlicense) or through the voice gateway. This is how podcasts and talking videos get edited,
  so no separate podcast app. Size M.
- **Screen recording** ([Loom](https://www.loom.com/)): record the screen, a window and the microphone straight into
  a Video project, through Windows Graphics Capture (`windows-capture` crate, MIT). OBS is GPL and is not embedded.
  Size S.
- **Titles from Motion** and colour correction (Premiere, DaVinci Resolve) follow once Motion exists.

### Music

- **Audio clean-up** ([Audition](https://www.adobe.com/products/audition.html)): noise and hum removal, de-click,
  loudness to a target, a spectral view of an audio clip. Size M.
- **Sheet music**: a Score view of a track's notes, as Dorico or Sibelius show them, with MusicXML in and out.
  OpenSheetMusicDisplay (BSD-3-Clause) and VexFlow (MIT) can draw notation; Verovio (LGPL-3.0) and MuseScore (GPL)
  are out. It shows a song's notes, so it is a mode of Music. Size M.
- **DJ decks** ([rekordbox](https://rekordbox.com/)): two decks, beat-matched, with cue points, from a crate of
  tracks. A mode of Music beside Session and Arrange, later. Mixxx is GPL and is not embedded. Size M.

### Docs, Reader, Files, the shell

- **Screenplay and manuscript** (Docs): a script mode that writes the open
  [Fountain](https://fountain.io/) format, and long writing split into parts. Size S.
- **PDF editing** ([Acrobat](https://www.adobe.com/acrobat.html)): mark up, fill forms, sign, reorder and merge
  pages; `pdfjs-dist` (Apache-2.0) draws them. Size M.
- **3D viewing** (Files): open glTF, STL and 3MF to look at, with three.js (MIT) and `gltf` (MIT or Apache-2.0). Ships
  before Model and is reused by it. Size S.
- **Generated media**: pictures, video clips, sounds and voices from the person's chosen models, as dashed results in
  the app that asked. It acts on other apps' things, so it is a shell feature, never an app.

## Recommended order

1. **Features first, one app at a time, in apps people already open:** vector drawing in Design, edit by transcript
   and screen recording in Video, layers and painting in Photo. They make the seven Create apps feel complete before
   the list grows.
2. **Publish.** The cheapest new app because Typst does the hard part, and it turns Docs, Design and Photo work into
   something printed.
3. **Motion.** Builds on Design's layers and feeds Video, so it lands after both have grown.
4. **Model.** The biggest and riskiest; start with a truck spike, and ship 3D viewing in Files first.
5. **Later:** Type, sheet music, DJ decks, PDF editing, raw library. **Not now:** Play.

## Decision for Andrew

Which new apps to approve, and in this order: Publish, then Motion, then Model (names are placeholders). The features
above go to the Apps lead's queue one app at a time unless Andrew says otherwise.
