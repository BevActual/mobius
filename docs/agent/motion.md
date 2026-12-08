# Motion: an animation's file

An animation is `motion/<folder>/<name>.json`: a stage, then layers whose properties change over time. Lengths are
stage pixels, times are seconds. Pictures sit in a `<name> files` folder beside it.

```json
{
  "version": 1,
  "stage": { "w": 1920, "h": 1080, "fps": 30, "duration": 4, "background": "#101418" },
  "layers": [
    { "id": "l1", "kind": "rect", "name": "Band", "in": 0, "out": 4, "radius": 24,
      "props": { "x": 960, "y": 540, "w": 1200, "h": 220, "scale": 1, "rotation": 0, "opacity": 1, "fill": "#7c5cff" } },
    { "id": "l2", "kind": "text", "name": "Title", "in": 0.5, "out": 4, "text": "Spring fair", "size": 120, "font": "sans", "bold": true,
      "props": { "x": 960, "y": [{ "t": 0.5, "v": 640, "ease": "out" }, { "t": 1, "v": 540 }],
        "opacity": [{ "t": 0.5, "v": 0 }, { "t": 1, "v": 1 }], "w": 1, "h": 1, "scale": 1, "rotation": 0, "fill": "#ffffff" } }
  ]
}
```

- **stage**: `w` × `h` (1920 × 1080 for 16:9, 1080 × 1080 square, 1080 × 1920 tall), `fps` 24, 25, 30 or 60,
  `duration` in seconds, `background` `#rrggbb`.
- **layers**, back to front. `kind` is `rect`, `ellipse`, `text` or `picture`. A layer shows from `in` to `out`
  seconds. Text has `text`, `size` (px), `font` (`sans`, `serif`, `mono`) and `bold`; its box comes from its words, so
  its `w` and `h` are not used. A rectangle may have `radius`; a picture has `src`, a path beside the animation.
- **props**: `x` and `y` are the layer's centre on the stage; `w`, `h`; `scale` (1 is as drawn); `rotation` in degrees
  clockwise; `opacity` 0–1; `fill` `#rrggbb` (a text layer's colour). Each is one value, or a list of keys
  `{ "t": seconds, "v": value, "ease": … }` in time order. Before the first key it holds the first key's value, after
  the last the last one's.
- **ease** says how a key moves on to the next: `linear` (the default, left out), `in` (starts slow), `out` (ends
  slow, the usual one for things arriving), `inout`, or `hold` (stays put, then jumps).
- Keys snap to frames (`t` a multiple of 1/`fps`). Keep keys inside `in`–`out`.

To animate: give the property two or more keys. A move in 0.4–0.6 s with `out` reads as natural; fade with `opacity`
0 → 1; pop with `scale` 0.6 → 1.

The person can export the animation as Lottie (a file in the `<name> files` folder) and bring Lottie files in from
the Motion menu; neither is something to do with files tools.

After writing or changing an animation, run `motion.check` on it: it says when each layer shows and where it moves,
and finds layers that never show or never reach the stage, keys out of order or out of time, and missing pictures.
