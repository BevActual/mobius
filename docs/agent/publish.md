# Page layout: a publication's file

A publication is `publish/<folder>/<name>.json`: pages of frames, sizes in millimetres, and its words as Markdown
stories. Pictures sit in a `<name> files` folder beside it.

```json
{
  "version": 1,
  "page": { "w": 210, "h": 297, "facing": false, "margins": { "top": 15, "bottom": 18, "inside": 15, "outside": 15 }, "bleed": 3 },
  "styles": { "body": { "size": 11, "align": "justify" }, "h1": { "color": "#1f4e79" } },
  "masters": [{ "id": "A", "name": "Body", "items": [{ "id": "n1", "kind": "number", "x": 180, "y": 285, "w": 12, "h": 6 }] }],
  "pages": [
    { "master": "A", "items": [
      { "id": "t1", "kind": "text", "story": "s1", "x": 15, "y": 15, "w": 180, "h": 120, "columns": 2, "gutter": 5 },
      { "id": "p1", "kind": "picture", "x": 15, "y": 140, "w": 180, "h": 100, "src": "Flyer files/green.jpg", "fit": "fill" },
      { "id": "r1", "kind": "shape", "shape": "rect", "x": 0, "y": 270, "w": 210, "h": 27, "fill": "#1f4e79" },
      { "id": "l1", "kind": "line", "x": 15, "y": 137, "w": 180, "h": 0, "stroke": "#1a1a1a", "weight": 0.75 }
    ] }
  ],
  "stories": { "s1": "# Spring fair\n\nOn the green, ten until four." }
}
```

- **page** is the paper for every page: `w` and `h` in mm (A4 210 × 297, A5 148 × 210, Letter 215.9 × 279.4, DL 99 ×
  210), `facing` for pages in pairs (then `inside` is the margin by the spine), `bleed` in mm, and `"marks": true` to
  print with crop marks. Something meant to run off the edge goes `bleed` mm past it (a band at `x: -3` on 3 mm bleed).
- **Items**, back to front on their page. `x`, `y`, `w`, `h` in mm from the page's top left. `kind`:
  - `text`: a frame showing its `story`. Frames that share a story are one thread: the words flow from frame to frame
    in page order, then in the order they sit on the page. `columns` 1–4, `gutter` mm between them.
  - `picture`: `src` a path beside the publication, `fit` `fill` (cropped to the frame) or `fit` (all of it shows).
    `zoom` 1–5 crops in, `focus` `{"x": 0–1, "y": 0–1}` is the part that shows (0 its left or top edge).
    `radius` rounds its corners, in mm.
  - `shape`: `shape` `rect` or `ellipse`, `fill` and `stroke` `#rrggbb`, `weight` the line in points,
    `radius` rounds a `rect`'s corners in mm.
  - `line`: from (`x`, `y`) to (`x + w`, `y + h`); `w` or `h` may be negative.
  - `number`: the page's number.
- **masters**: what repeats. A page with `"master": "A"` shows master A's items under its own. On facing pages a
  master's items are mirrored on left-hand pages (`x` measured from the other edge), so put a number at the outside
  of a right-hand page. A text frame on a master shows its whole story on every page (a running head) and is not part
  of a thread.
- **styles**: how stories look, by Markdown block: `body`, `h1` (`#`, the title), `h2` (`##`), `h3` (`###`). Each may
  set `font` (`serif`, `sans`, `mono`), `size` (pt, 5–120), `leading` (line height times the size, 0.8–3), `space` (pt
  after), `color` (`#rrggbb`), `align` (`left`, `justify`, `center`, `right`) and `bold`. Write only what differs from
  the defaults: body serif 10.5 pt, 1.45, 6 pt after; headings sans and bold, 26, 15 and 11.5 pt.
- **stories**: id to Markdown. `#` to `###` headings, paragraphs, lists, **bold** and *italic*. Pictures go in picture
  frames, not in stories.
- Up to 200 pages and 300 items a page. Keep the ids of what you leave alone; new items and stories get new ids.
- When the words are too many for the frames, the app shows a **+** on the last frame: add a page with a text frame in
  the margins on the same story, or make the frames bigger.

After writing or changing a publication, run `publish.check` on it: it finds missing pictures, items off the paper,
empty frames, unshown stories and missing masters, and estimates how full each story's frames are. Fix what it finds.
