# Motion

Andrew asked for Motion on 2026-12-08 ("We should add publish motion and model"). This is the short plan the app is
built from. The survey that proposed it is `docs/design/creative-apps.md`.

## What it is

Motion graphics and 2D animation: shapes, words and pictures on a stage, each with properties that change over time on
a keyframe timeline, eased. It is for animated titles for Video, logo stings, short explainers and animated icons for
the web. It competes with After Effects, Apple Motion and Rive, at the size most people use them.

It is an app, not part of Video: Video is a row of shots; Motion is layers with keyframes (After Effects and Premiere are
separate for the same reason). Not Design either: Design is still frames and components.

## The file

A composition is one JSON file in `workspace/motion/<folder>/<name>.json`, its pictures in a files folder beside it.
Lengths are pixels on the stage; times are seconds.

```json
{
  "version": 1,
  "stage": { "w": 1920, "h": 1080, "fps": 30, "duration": 4, "background": "#101418" },
  "layers": [
    { "id": "l1", "kind": "text", "name": "Title", "text": "Spring fair", "size": 120, "color": "#ffffff", "in": 0, "out": 4,
      "props": { "x": 960, "y": [{ "t": 0, "v": 620, "ease": "out" }, { "t": 0.8, "v": 540 }], "opacity": [{ "t": 0, "v": 0 }, { "t": 0.6, "v": 1 }],
                 "scale": 1, "rotation": 0 } }
  ]
}
```

- **Layers** are `rect`, `ellipse`, `text` and `picture`, back to front. Each shows from `in` to `out`.
- **Properties** are `x`, `y` (the layer's centre), `w`, `h`, `scale`, `rotation` (degrees), `opacity` (0 to 1) and
  `fill`. A property is a value, or a list of keyframes `{ t, v, ease }`. Between two keys the value moves by the first
  key's `ease`: `linear`, `in`, `out`, `inout` (cubic) or `hold`; before the first and after the last it stays put.
- The format is plain enough for Mobius to read and write, and maps onto Lottie's transform (`p`, `s`, `r`, `o`) for
  export.

## How it is built

- **Store.** The same store as Board and Publish (`Notes::in_folder(.., "motion").of_files("json", ..)`).
- **Stage.** SVG at the zoom, drawn for the time under the playhead by one pure function, `frameAt(comp, t)`, which the
  timeline, the thumbnails, export and the tests share.
- **Timeline.** A row per layer with its bar from in to out (drag to move or trim), and under an opened layer a row per
  animated property with its keys as diamonds (drag to retime, Delete to remove, right-click for the ease). The playhead
  scrubs; Space plays and stops; the work area loops.
- **Keying.** Each property has a stopwatch in the inspector. Once it is animated, changing it (by dragging on the
  stage or typing) sets a key at the playhead; otherwise it changes the value for the whole time.
- **Presets.** Fade in, Slide in (from any side), Pop, Spin, Fade out: keys added at the playhead, so a title is two
  clicks.

## With the Desk

Without a side bar ([Apps and the Desk](apps-and-the-desk.md)) Motion has the same places as Video: the stage large, play
in a capsule over the timeline, and text, shapes and Add at its right end. Each move is a bar in the layer's color: press
it to choose it, drag it to another time, pull its end to make it longer. The chosen move has a card beside the stage:

- its line, drawn from the layer's own keys: how far along it is over the time it takes;
- **Bounce**, for a pop: how far it goes past its size before it settles (the middle key of its scale);
- how long it takes and when it starts, and the kinds of move as buttons. Look and All settings are a press further.

A layer whose keys are not one of the known moves keeps its line in the timeline.

## Parts, one PR each

1. **The app.** Compositions, the four layer kinds, the stage, the timeline with keys and eases, play and scrub, the
   inspector with stopwatches, presets. The agent guide `docs/agent/motion.md`.
2. **Lottie.** Export to Lottie JSON (shape and text layers, transforms with eased keys), so the animation plays on the
   web with lottie-web; import of simple Lottie files back. Built in `motion-lottie.ts`: shapes as `rc`/`el` groups, words as text layers, pictures embedded, a solid for the background, x and y split, sizes keyed at the union of width and height keys; import maps handles to the nearest ease and leaves paths, precomps, masks and effects out.
3. **Mobius and the way in.** Animate in words ("make the title slide in and settle") as a change kept or discarded;
   a slide or a Design frame made into a composition. Built: Animate with Mobius (motion-from.ts animatePrompt, sent with the animation as context) and Start from a slide (fromSlide); a Design frame waits.
4. **Into Video.** Render the composition to frames for Video as a shot (a title over the cut). Built (motion-render.ts): drawn on a canvas in real time and recorded with MediaRecorder (MP4 where the window can, else WebM), added with video.addClip and put at the end of the cut; laying it over shots waits for Video overlays (app/video-overlay).

## What it is not

- Not a vector drawing tool: paths and the pen come later, if asked for; shapes are rectangles and ellipses.
- No 3D layers, expressions, masks or effects in parts 1 to 4.
