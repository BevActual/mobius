# Publish: a publication's file

A publication is `publish/<folder>/<name>.json`: pages of frames, sizes in millimetres, and its words as Markdown
stories. Pictures sit in a `<name> files` folder beside it.

```json
{
  "version": 1,
  "page": { "w": 210, "h": 297, "facing": false, "margins": { "top": 15, "bottom": 18, "inside": 15, "outside": 15 }, "bleed": 3 },
  "masters": [],
  "pages": [
    { "items": [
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
  210), `facing` for pages in pairs (then `inside` is the margin by the spine), `bleed` in mm.
- **Items**, back to front on their page. `x`, `y`, `w`, `h` in mm from the page's top left. `kind`:
  - `text`: a frame showing its `story`. Frames that share a story are one thread: the words flow from frame to frame
    in page order, then in the order they sit on the page. `columns` 1–4, `gutter` mm between them.
  - `picture`: `src` a path beside the publication, `fit` `fill` (cropped to the frame) or `fit` (all of it shows).
  - `shape`: `shape` `rect` or `ellipse`, `fill` and `stroke` `#rrggbb`, `weight` the line in points.
  - `line`: from (`x`, `y`) to (`x + w`, `y + h`); `w` or `h` may be negative.
  - `number`: the page's number.
- **stories**: id to Markdown. `#` to `###` headings, paragraphs, lists, **bold** and *italic*. Pictures go in picture
  frames, not in stories.
- Up to 200 pages and 300 items a page. Keep the ids of what you leave alone; new items and stories get new ids.
- When the words are too many for the frames, the app shows a **+** on the last frame: add a page with a text frame in
  the margins on the same story, or make the frames bigger.
