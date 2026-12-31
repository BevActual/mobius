# Publish

Approved by Andrew on 2026-12-08: "We should add publish motion and model". The Apps lead builds it, one PR per part,
before Motion and Model (see `creative-apps.md` for the survey and the order).

## What it is

Publish lays out **pages for print and PDF**: a flyer, a brochure, a zine, a newsletter, a CV, a booklet. You place
frames on fixed pages, and text flows from one frame to the next, page after page, as in InDesign and Affinity
Publisher.

The other apps do different jobs:

- **Docs** is writing that flows. It has no pages to place things on.
- **Design** is screens and prototypes: frames that resize, components and auto layout. It has no pages, no text
  that flows between frames, and no print.
- **Slides** is one idea a slide, shown on a screen.

A Docs document becomes a publication with **Lay out in Publish**, and a Design frame or a picture can be placed in
one. The publication is the place where the look on paper is settled.

## The file

A publication is one JSON file in `workspace/publish/<folder>/<name>.json`, with its pictures in a files folder beside
it (as Board keeps its pictures). Lengths are millimetres, so the numbers mean the same on any screen.

```json
{
  "version": 1,
  "page": { "w": 210, "h": 297, "facing": true, "margins": { "top": 15, "bottom": 18, "inside": 18, "outside": 15 }, "bleed": 3 },
  "masters": [{ "id": "A", "name": "Body", "items": [{ "id": "m1", "kind": "number", "x": 100, "y": 284, "w": 10, "h": 6 }] }],
  "pages": [{ "master": "A", "items": [{ "id": "t1", "kind": "text", "story": "s1", "x": 18, "y": 15, "w": 177, "h": 120, "columns": 2 }] }],
  "stories": { "s1": "# A title\n\nThe words, as Markdown." }
}
```

- **Items** are `text`, `picture`, `shape` (rectangle or ellipse, fill and line), `line` and `number` (the page's
  number, on a master).
- **Stories** are the words. A story is Markdown, so it is the same text Docs writes, and Mobius reads and writes it
  like any other page. The text frames that share a story are its **thread**: the words fill the first frame, then
  carry on in the next, in the order of the pages and then the frames' `order`.
- **Masters** hold what repeats: page numbers, a running head, a band of colour. A page shows its master's items under
  its own.
- **Styles** (part 2) are paragraph looks: font, size, leading, space after, colour, alignment and bold, for body
  text and three levels of heading. A story's blocks take their style by kind, so Markdown stays plain; only what
  differs from the defaults is written.

## How it is built

- **Store.** The Rust side is the same store as Whiteboard's (`Notes::in_folder(.., "publish").of_files("json", ..)`),
  so listing, folders, saving with conflict checks, Trash and attached pictures are already there.
- **Pages** are drawn as HTML at the zoom, a millimetre being 96/25.4 CSS pixels at 100%. Frames are placed absolutely
  on the page.
- **Text flow** is our own (`publish-flow.ts`). The story's Markdown is made into blocks; each frame takes blocks
  while they fit, measured in a hidden box of the frame's width; a paragraph that does not fit is split at the last
  word that does. Words left over when the thread ends are **overset**: a red mark on the last frame, as InDesign has.
- **Print and PDF** use the window's print, with `@page` set to the page size, and each page its own printed page.
  Chromium's own Save as PDF writes it. The pictures are printed at their full size.
- **Typst** (Apache-2.0) stays an option for a print-ready PDF later (CMYK, crop marks set by the PDF), if Chromium's
  PDF is not enough. It is not needed for part 1.

## With the Desk on

Drawn in looks/123 (page-layout.png), built 2026-12-31. With the Desk off the app is as above.

- **A spread fills the desk**, which runs to the window's edges. It fits by height and width, and stands clear of where
  the settings come, also while nothing is chosen, so a click never moves the page under the pointer (a double-click
  has to land on the same picture twice). The next spread is just out of view; the desk settles on one as it scrolls.
- **The pages are a strip at the foot**, in their spreads, the one in hand outlined in ink. It follows the desk.
- **The settings of what is chosen stand beside it** (`beside` on `PanelTab`): what is changed most first, place and size
  folded. They go when the page they are for goes out of view.
- **The bar has no tools of its own.** What is drawn is in Add, with its keys; the rest is under the name; Ctrl+K has
  all of it. Drawing says so in a line at the foot, as no button shows what is in the hand.
- **A small window** (860 px or less) shows a page at a time, with the chosen thing's tools where the strip was.
- **Not there, though drawn:** Space and Words flow, as words don't run around a picture yet (`publish-flow.ts` fills
  plain frames).

## Parts, one PR each

1. **The app.** A list of publications, New publication (paper size, pages, facing pages), the pages in a strip at
   the left, frames drawn and moved on the page (text, picture, shape, line), text that flows between frames with a
   Story panel to write it, overset marks, undo, Print or save as PDF.
2. **Masters and styles.** Masters with page numbers and running heads (mirrored on left-hand pages), paragraph
   styles for body text and three headings (character looks stay Markdown's bold and italic), a baseline grid to
   line things up by. Columns in a frame and spreads side by side came with part 1.
3. **Mobius and the way in.** (Built: the agent guide came with part 1; Lay out a doc; Fit the copy asks Mobius to
   rewrite a story shorter, its change kept or discarded in the review strip; the check runs before Print.)
   Planned as: **Mobius and the way in.** The agent guide (`docs/agent/publish.md`), **Lay out in Publish** from Docs (headings,
   pictures and text placed on pages from a template), **Fit the copy** (Mobius rewrites a story shorter or longer to
   fill its frames, as dashed changes), and a **pre-print check**: overset text, pictures below 150 dpi at their size,
   items in the bleed or past the margins, missing pictures.
4. **Templates and export.** (Built: the five templates and crop marks with the bleed when printing. Pages as PNG wait
   for a way to save pictures from the window; print to PDF covers sharing for now.) Planned as: **Templates and export.** Flyer, tri-fold brochure, zine, newsletter and CV templates; pages as PNG; bleed and
   crop marks when printing.

## What it is not

- Not a word processor: long writing stays in Docs and comes in as a story.
- Not Design: no components, auto layout or prototypes.
- No CMYK colour management in part 1 to 4; colours are sRGB, as Chromium prints them.
