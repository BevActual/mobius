# Design: a design's file

A design is `designs/<folder>/<design>.json`. Keep every id you leave alone, and give new things new ids. Anything left out takes a plain default, so a short hand-written file still opens.

```json
{ "version": 1,
  "styles": [{ "name": "Primary", "color": "#5856d6" }],
  "textStyles": [{ "name": "Heading", "font": "Inter", "size": 28, "weight": 700, "lineHeight": 1.2, "letter": -0.5 }],
  "frames": [{ "id": "f1", "name": "Home", "x": 0, "y": 0, "w": 393, "h": 852, "fill": "#ffffff", "radius": 0,
    "children": [
      { "id": "n1", "type": "text", "name": "Title", "x": 24, "y": 80, "w": 345, "h": 40, "text": "Lisbon offsite", "textStyle": "Heading", "color": "style:Primary" },
      { "id": "n2", "type": "rect", "name": "Button", "x": 24, "y": 760, "w": 345, "h": 48, "fill": "style:Primary", "radius": 12, "link": "f2", "pin": { "x": "both", "y": "bottom" } }] }] }
```

- **Colours** are `#rrggbb` (or `#rrggbbaa`) or `style:<name>`, one of the design's `styles`.
- **Frames** sit on the canvas: `id`, `name`, `x`, `y`, `w`, `h`, `fill`, `radius`, and optional `stroke` and `strokeWidth` (a border drawn inside the edge). Their `children` are layers placed inside them, first drawn first.
- **Layers** have `id`, `type`, `name`, `x`, `y`, `w`, `h` (inside the frame), `fill`, `radius`, `opacity` (0 to 1), `stroke`, `strokeWidth`, and optionally `"hidden": true` or `"locked": true`. Types:
  - `rect`, `ellipse`.
  - `text`: `text`, `size`, `weight`, `color`, `align` (left, center, right), `font` (Inter, JetBrains Mono, System UI, Arial, Helvetica, Georgia, Times New Roman, Verdana, Trebuchet MS, Courier New), `lineHeight` (times the size, 1.25 when left out), `letter` (spacing in px), `decoration` (underline, strike), `case` (upper, lower). With `"textStyle": "<name>"`, that text style's type wins.
  - `line`: drawn corner to corner across its box in its `stroke`, from the top left (or the bottom left with `"flip": true`), `"dash": true` for dashed, `"ends": "end" | "both"` for arrowheads.
  - `image`: `"src": "<design> files/<picture>"` (URL-encoded), a picture kept beside the design, filling and cropped to its box.
  - `path` (the pen tool): `"points"`, each a fraction of the layer's box, `[x, y]` for a corner or `[x, y, inX, inY, outX, outY]` for a smooth point with its two handles; `"closed": true` fills it, an open one is drawn in its `stroke`.
  - `instance`: a copy of the component frame `"of": "<frame id>"`, drawn as that component is now and scaled to its box, with `"overrides": { "<layer id>": { "text", "fill", "color" } }`.
- **Effects** (layers; `shadow` and `gradient` also on frames): `"rotate": 15` (degrees about the middle), `"shadow": { "x": 0, "y": 4, "blur": 12, "spread": 0, "color": "#00000033" }`, `"blur": 4` (px, the layer itself), and `"gradient": { "angle": 90, "from": "#ff7a59", "to": "style:Primary" }` in place of the fill (90 runs left to right, 180 top to bottom).
- **Groups**: layers of one frame with the same `"group": "<id>"` move together; the frame names them in `"groups": [{ "id": "g1", "name": "Card" }]`. A group with `"op": "union" | "subtract" | "intersect" | "exclude"` draws its rectangles, ellipses and paths as one shape, in the fill and effects of its back-most layer (subtract takes the others away from that one).
- **Auto layout**: a frame with `"layout": { "dir": "row" | "column", "gap": 8, "pad": 16, "align": "start" | "center" | "end", "hug": true }` places its shown layers one after another in order, `gap` apart and `pad` in from its edges; a group counts as one, and with `hug` the frame fits around them. Mobius sets their `x` and `y`.
- **Nested groups and cards**: a group can sit inside another, `{ "id": "g2", "name": "Row", "parent": "g1" }`; its layers name the innermost group they are in. A group can have its own `"layout"` (as a frame's) and a `"box": "<layer id>"`, one of its own layers (usually a rectangle named Background) drawn behind the rest: the others are placed `pad` inside it, and it fits around them with `hug` or keeps its size. Without a box they are placed from where they start.
- **Fill**: a layer or group in an auto layout can have `"stretch": "w" | "h" | "both"` to fill the room the layout gives it: along the layout, stretching layers share what the others leave; across, they take the full width or height. A side that hugs has no room to share, so they keep their size there.
- **Constraints**: a layer's `"pin": { "x": "left" | "right" | "both" | "center" | "scale", "y": "top" | "bottom" | "both" | "center" | "scale" }` says what it keeps when its frame is resized (left and top when left out).
- **Components**: a frame with `"component": true`; changing it changes every copy. Component frames with the same `"variant": { "set": "Button", "props": { "State": "Hover" } }` set are versions of one component.
- **Grids and guides**: a frame's `"grids": [{ "type": "columns" | "rows", "count": 4, "gutter": 16, "margin": 16 } | { "type": "grid", "size": 8 }]` are drawn over it and layers snap to them; `"guides": [{ "axis": "x", "at": 120 }]` are lines (x: vertical, `at` px from its left; y: horizontal, from its top). Use a frame's grid to place layers on its columns.
- **Masks, fills, fit**: a group with `"mask": true` is clipped by its back-most own rectangle, ellipse or path, which is not drawn. A rectangle, ellipse or path can have `"fills": [{ "color": "#00000040" }, { "gradient": { … } }]`, drawn over its own fill in order. An image can have `"fit": "contain" | "stretch"` (`cover`, cropped to fill its box, when left out).
- **Modes**: `"modes": ["Light", "Dark"]` at the top gives colour styles a colour in each mode: `{ "name": "Paper", "color": "#ffffff", "modes": { "Dark": "#1c1c1e" } }` (`color` is the first mode's; a style with none for a mode keeps `color`). A frame with `"mode": "Dark"` shows its layers' (and its copies') style colours in that mode. For a dark version of a screen, prefer a mode on the frame over a second set of colours.
- **Libraries**: a design with `"library": true` at the top shares its components and styles with other designs. A component brought in from one keeps `"from": { "design": "<library's path under designs/>", "id": "<its id there>" }`, sits on a page named Library, and its layers' ids are its own id, a dash, and their id in the library. To change it, change the library; the person takes the update in Assets.
- **Prototype**: a layer with `"link": "<frame id>"` goes to that frame when clicked in Present; `"link": "back"` goes back. A link can have `"transition": "instant" | "slide" | "slide-up"` (a fade when left out) and `"overlay": true` (its frame opens over this one, as a menu or sheet). A frame with `"screen": 852` is shown in Present in a screen that tall, the rest scrolling.
- **Pages**: `"pages": [{ "id": "p1", "name": "Screens" }, { "id": "p2", "name": "Ideas" }]`; a frame with `"page": "p2"` is on that page, one with none on the first.
