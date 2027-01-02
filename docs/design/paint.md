# Paint

Approved by Andrew on 2026-12-03: "our paint app does both painting and photoshop type things". The Photo lead thread
owns it, one app at a time beside Photo.

## What it is

Paint makes and changes **pictures made of layers**. It covers two jobs:

- **Painting and drawing.** You start from a blank page and use brushes with pressure and tilt, as in Procreate or
  Krita.
- **Pixel editing, as in Photoshop.** You combine pictures, cut things out, retouch, add text and use adjustment
  layers.

Photo does a different job. It is the Lightroom-style library and editor. It keeps every edit beside the photo, never
changes a picture, and works on one picture at a time. When a photo needs pixel work, such as combining two pictures,
painting over them or cutting something out, **Edit in Paint** opens it as a Paint picture. That works like
Lightroom's "Edit in Photoshop". The result is saved back next to the photo as a new file, so the original stays as it
was.

## The file

- A picture is an **OpenRaster** file (`.ora`), kept in `workspace/paint/`.
  - OpenRaster is the open standard that Krita, MyPaint and GIMP read.
  - It is a zip that holds `stack.xml` (the layers, their order, opacity, blend mode and visibility) and one PNG for
    each layer.
  - It also holds a flattened `mergedimage.png` and a thumbnail, so Files and any other app can show it.
- Mobius-only parts go in `stack.xml` under our own namespace, which other apps ignore. These are adjustment
  layers, text that can still be edited, masks and guides.
- **Export** gives PNG, JPEG or WebP with Photo's export settings (format, size and quality).
- **Open** reads PNG, JPEG, WebP and `.ora`. PSD import comes later (see Rounds).

## How it is built

- **Canvas.** A document is a stack of layers. Each layer is an `OffscreenCanvas` the size of the picture, and the
  view composites them with blend modes.
  - Canvas 2D does everything up to and including round 3.
  - WebGL compositing comes in only if very large pictures (8K and up, or many layers) are slow. That is measured
    first, not assumed.
- **Brush engine.** It is our own, written in TypeScript.
  - Each stroke is a run of dabs along the pointer path. Size, opacity and flow follow pressure. Tilt changes the
    shape. Spacing and jitter follow the brush's settings.
  - A stabiliser (a trailing average) smooths shaky lines.
  - Input uses Pointer Events. `getCoalescedEvents` gives the full pen rate, and `pressure` and `tiltX`/`tiltY` come
    through Windows Ink in WebView2.
- **Natural media** (`paint-media.ts`). Oil, watercolor and dry sticks are worked out pixel by pixel in plain arrays, and
  come out as ordinary color and alpha, so layers, masks, selections, undo and the file need nothing new. Paper and
  canvas stay where they are on the picture; the light on thick paint is part of the color, so other apps show it too.
- **Turn into a painting** (`paint-by-hand.ts`) runs in a worker with the same strokes: rounds of smaller and smaller
  brushes, each laid only where the painting is still off (after Hertzmann, 1998), along the picture's own directions.
- **Undo** keeps each step as a snapshot of the tiles that changed (256 px tiles). That way a long session doesn't
  hold a full copy of the picture per step.
- **Rust side** (`crates/mobius-workspace/src/paint.rs`) lists, reads and writes `.ora` files atomically.
  - The `zip` crate is already in the workspace.
  - Layers cross the bridge as PNG data, as Photo's pictures do.

## With the Desk on

The picture is the window. What is needed to paint lies over it on glass, and nothing else is there
([An app, with the Desk on](apps-and-the-desk.md)). With the Desk off, Paint keeps its bar, its list and its column.

- **The picture runs to the window's edges** when it opens, where that hides a fifth of it at most and makes it no more
  than half as large again (`fillZoom`). Otherwise, and with **Ctrl+0**, the whole of it stands clear of the tools.
  **Fill the window**, under the picture's name, puts it back. The bar takes white words on dark glass only while the
  picture is behind all of it.
- **The tools** (`PaintHand.tsx`) are an upright capsule at the left: brush, eraser, smudge, retouch, fill, text, shape,
  select, move. Kinds of one thing share a place, which shows the kind used last.
- **The brush** is the capsule under them: size, strength, eyedropper, color. Its sliders stay in their place when the
  tool in hand has no use for them, so nothing moves under the hand. A press on the brush takes it up; a press on it in
  hand shows the brushes.
- **Shape** (`paint-shape.ts`) drags out an arrow, a box, an oval or a line, to mark something up. On a photo, a screenshot
  or the paper (a layer with nothing see-through) it goes on a new layer, Shapes, which the next ones join; on any other
  layer, and in an animation, it goes on the layer in hand. It is pixels once let go. **QuickShape** makes a held loop a
  box when it kept to the sides of the box around it better than to the ellipse in it.
- **At the foot** is what the tool in hand needs beyond that: which shape to select, a font, how far a fill reaches, and
  what can be done to a selection. The brush needs nothing there, so nothing is there.
- **Adjust**, **Image** and **Guides** are menus in the bar. Animation is a row of Image, and its timeline opens at the
  foot of the window.
- **Layers** are a small card at the lower right: the list, and at its foot a new layer, what can be done to the one
  chosen, its settings, and **Keep open at the side**, which puts them in their column. Paint remembers which. The bar's
  last button puts them away.
- **In a small view** (under 760 px wide or 700 px tall) the tools lie along the foot and the brush's capsule stays at the
  left. Under 900 px wide the layers wait to be asked for.
- **Beside the open thread** Paint keeps to the room the thread leaves, also where the thread slides over the page (under
  1100 px wide), and the layers' column takes its room from the picture while there are 640 px for both.

## Pictures that repeat

For the ground and the walls of a game, wallpaper and cloth: copies laid side by side show no seam (`paint-repeat.ts`).

- **Repeat at the edges**, in **Guides**, is remembered for each picture on this computer, by its name; it is not in the
  file, which is an ordinary picture either way.
- **The brush and the eraser** go over the edges. A dab over an edge is laid again at the other side with the same width,
  turn and scatter. Oil, watercolor and charcoal are worked out on a picture with no edges (`MediaStroke`, `repeats`),
  and their paper is fitted a whole number of times into it, so the grain has no seam either.
- **The copies** round the picture are one fill with it, not pictures side by side, which would show faint lines that are
  not there. A dashed line says where the picture ends.
- **Shift by half**, in **Image**, moves everything by half its size round the edges, so a seam lies in the middle, where
  any tool can mend it. Text becomes pixels, as it may be cut in two. Shifting again puts an even-sized picture back.
- **What stays inside**: the other tools (smudge, clone, heal, liquify, fill, gradient), selections, and a layer's
  shadow and outline. A line over the edges is not kept as a line for in-between drawings.

## What it shares with Photo

| Photo already has | Paint uses it for |
| --- | --- |
| `render()` adjustments (light, colour, curves, grading, detail, effects) | Adjustment layers: the same sliders, applied to the layers below |
| Retouch (heal and clone) | Heal and clone brushes on a layer |
| AI masks (subject via u2netp, sky) | **Select subject** and **Select sky** |
| Generative fill | Fill a selection from a prompt, as a new layer |
| Placed image layers | Pictures dropped in become layers |
| Export settings | Export |
| Lens corrections, crop and straighten | Crop and canvas size, and Transform |

So that both apps can use these pieces, the Photo code they need moves out of `Photo.tsx` into small modules, such
as `picture-render.ts`. Each piece moves in the round that first needs it, not all at once.

## Rounds (one branch and one PR each)

1. **Paint opens.**
   - Paint in the app list (Create group) and a **Pictures** panel that lists `workspace/paint/`.
   - New picture (size presets), `.ora` read and write, and a **Layers** panel: add, delete, reorder, hide,
     opacity, blend mode and rename.
   - A round brush with pressure, an eraser and a colour picker.
   - Undo and redo, zoom and pan (Space to drag, pinch, Ctrl+0 to fit), and export.
2. **Brushes and colour.**
   - Brush presets: pencil, ink, marker, airbrush, soft round and a textured chalk.
   - Settings for size, opacity, flow, spacing, hardness, jitter and stabiliser, with a brush preview stroke.
   - A colour wheel with HSV and a hex field, recent colours and swatches.
   - The eyedropper on Alt, size on `[` and `]`, and the last brush on B.
3. **Selections and transform.**
   - Rectangle, ellipse, lasso and magic wand, plus **Select subject** (from Photo).
   - Move, scale, rotate and flip a selection or a layer, then fill and gradient.
   - Copy and paste between layers and pictures.
4. **Photoshop-style editing.**
   - Layer masks and clipping masks.
   - Adjustment layers (from Photo), heal and clone, and text layers.
   - Crop and canvas size.
5. **Photo and Paint together.**
   - **Edit in Paint** from Photo, with the result saved back beside the photo.
   - Generative fill in a selection.
   - Mobius tools: read a picture's layers, add a layer it proposes (dashed, with Keep or Discard as in every app),
     and paint an underpainting or flats to paint over.
6. **Later, in an order picked then.**
   - Symmetry and perspective guides (perspective: 1-, 2- or 3-point, draggable points, strokes snap to the lines).
   - Smudge and blending brushes.
   - Filters (blur, sharpen, noise) and layer styles (shadow, stroke).
   - Animation frames with onion skin (round 7: layers as frames, Play, animated PNG export; replaced by the timeline,
     see Animation below). A pixel-art mode later.
   - PSD import.

## Animation

Frame-by-frame drawing, on a timeline under the picture. Andrew approved it on 24 December 2026, in this order, each a
pull request of its own:

1. **The timeline** (done): drawings held for as many frames as they need, rows of them over still layers, onion skin by
   the number before and after, painting on an empty frame.
2. **Into Video** (done): an animation as a see-through clip that follows its picture, and as a film.
3. **Sound** (done) under the drawings, with the beats marked, in Paint and in the film.
4. **In-between drawings** (done) made from the strokes of the two either side, to keep or discard.
5. **Mouths** (done) picked to follow a voice.

How step 5 is built:

- **Each mouth is drawn once** and is one canvas, however many frames it is on: the layers on frames share it, so a change
  to one shows on all. As drawn, it is a layer with `pose` and no `cel` (`isMaster` in paint-timeline.ts), which shows on
  no frame but while it is being drawn on. In the file it is one PNG that several layers name, each with `mobius:mouth`;
  another app sees the drawings on frames and the ones as drawn hidden. The limit of 100 layers counts pictures, so a long
  speech fits (1,000 places in all, `roomIn`).
- **What is said** is written down by the listener chosen in Settings, a phrase at a time, with the calls Video uses
  (`paint.spoken`, `paint.writeDown`), or is typed. It is kept with the sound (`said`). The panel says who the sound goes
  to when the listener is not on this computer.
- **When it is said** is worked out here (paint-mouths.ts, no model): the words are turned into mouths by how English is
  spelled, with a list of common exceptions, then fitted to the sound's loudness so the vowels fall on the loud parts and
  closed lips on the quiet. It is close, not exact: a listener that gave each word's time would be better, and other
  languages follow the same spelling rules for now.
- **On frames**, closed lips and teeth on the lip win over what is beside them, a mouth is seen just before it is heard,
  and none flickers past in a single frame at 20 a second or more. A mouth not drawn is stood in for by the nearest one
  that is. Blinks fall at the ends of phrases, brows on the loudest word of each.
- Placed mouths are tried like in-betweens (`Mouthing` beside `Between` in usePaint.ts). Placing again takes the place of
  the mouths there, and leaves a drawing of the person's own where it is.

How step 4 is built:

- **A drawing keeps what it is made of** (paint-marks.ts) beside its pixels: each line as it was drawn, with its brush, and
  each area filled, with its outline. In the file it is `data/marks0.json`, named by the layer's `mobius:marks`. Moving,
  sizing or turning the whole drawing moves its lines too. Anything that isn't drawing (a filter, smudge, painting inside
  a selection, another app) drops them, and Paint then says there is nothing to follow.
- **No model** (paint-between.ts): each line is paired with the one it became, whatever the order or the way they were
  drawn, along with the turn and growth of the whole that make the pairs closest. Between the two, the whole goes along
  the path, turning as it goes, while each line changes from its one shape to its other. Lines that meet in both
  drawings go on meeting. A line only one drawing has is there for that half.
- **The path** carries on the way the drawings before and after go, so a leap is an arc. A dot dragged takes it through there.
- paint-replay.ts paints the lines with their own brushes. A filled area is filled again where the lines still hold it in,
  and is its own outline, moved, where they have come apart.
- While tried, they are in the timeline but not in the file (`Between` in usePaint.ts). Any other change keeps them first,
  as a step of its own. Kept, they are drawings like any other, with lines of their own to go between.
- **Where it stops**: it works for poses near each other. A body that turns round, or a line drawn as one in one drawing
  and as three in the next, needs another drawing between. "Try another" from the drawn design is left out, as the
  same two drawings always give the same result; the path and the spacing are what there is to change.

How step 3 is built:

- **A sound is kept in the picture**: its file is an entry beside the layers, `data/sound-a1.wav`, and `mobius:sounds` on
  the image says, as JSON, its name, the frame it starts on (`at`), how many seconds into itself (`from`), and its
  volume. It is sent to the core once; later saves name it, and the core copies the entry from the file as it was.
- **Beats** come from the listening Mobius already does for Music (`paint.hear`): on this computer, nothing sent. What it
  hears as a voice gets no beats and a teal row. `paint-sound.ts` turns seconds into frames, all pure.
- **Playing** (paint-sound-player.ts) starts the sounds against the audio clock when the animation starts or comes round
  again; the drawings go by the clock too, so neither waits for the other. Stepping a frame plays that frame's bit.
- **In Video**, a drawing's sounds are placed in the film as sounds (`soundsUnder`), again on each loop, so the viewer
  and the export hear them as they hear any other. Sent as a film, each becomes a sound of the cut.

How step 2 is built:

- **The cut names the picture, not a film of it**: a clip over the shots whose `clip` is `@paint/The leap`
  (paint-link.ts). Nothing is encoded, so it stays see-through, and a drawing changed in Paint changes in the film. A
  picture renamed in Paint is renamed in every cut. One deleted shows nothing, and the panel says so.
- **What it looks like at a moment** is behind one interface, `ClipPicture` (clip-picture.ts): `at(t)` gives the picture
  and where it goes. The viewer, Save still frame and the export draw it with the same `drawPicture`. Paint's side
  (paint-clip.ts) puts each run of frames that look the same together once, cut down to its painted part. Motion and 3D
  can be drawn over the shots the same way later.
- Its place is the overlay's own `scale`, `x` and `y` (shares of the film), with `loop`, `shadow` and `whole`. Without
  `whole`, only the drawings and what is clipped to them show; still layers are left out.
- As a film, the whole picture is drawn frame by frame through the recorder Motion uses (`recordDrawn`), on white.

How step 1 is built:

- **A drawing is a layer** with `mobius:cel="25 2"`: it starts on frame 25 (they count from 1) and is held for 2. A layer
  without it is still and shows on every frame. **A row is a layer group** (an OpenRaster nested stack), so nothing new is
  needed for its name, eye, order and opacity, and another app opens the picture with every drawing there.
- How it plays is `mobius:animation` on the image, as JSON: `fps`, `before` and `after` (onion skin), `hold` (for new
  drawings), `loop`, and `length` when it was set. A file without `hold` is a flipbook from before the timeline; it
  opens as a row of drawings and is written that way once it is changed.
- `paint-timeline.ts` is where drawings go and what shows on a frame, all pure. The drawings of other frames are taken
  out of the stack, not hidden, so a layer clipped to a row is clipped to the drawing showing.
- `paint-playhead.ts` holds the frame showing, outside React's state, and plays by the clock: a slow frame is skipped,
  so it keeps time.
- A layer is as large as the picture, so 100 of them at 1920 × 1080 take about 800 MB. Keeping only the part drawn on
  would lift the limit of 100; that is for when someone reaches it.

## Licences

- **Krita** (GPL) and **GIMP** (GPL) are reference only. We read their documentation, never their code.
- **MyPaint's libmypaint** is ISC, which is permissive. Its brush maths may be ported with its notice kept if our
  own engine falls short.
- **OpenRaster** is an open specification.
- **ag-psd** (MIT, with pako and base64-js, both permissive) reads PSD files for **Open PSD or image…** (round 6). It
  is loaded only when a PSD is opened.
- No new model: Select subject reuses the u2netp model Photo ships (Apache-2.0).

## Not now

- Accounts, sharing or live collaboration (Mobius is solo for now).
- Running Photoshop or Krita plugins.
- Vector drawing, which stays in Design.
