# Photo: a photo's edits

A photo's edits are `photos/<album>/<photo>.edits.json`, beside it. Change only that file, never the picture. For the same look on many photos, use `photos.edit`. The person's own filters are looks in `photos/.presets/<name>.json` (a name with amounts, `mix` and `curve`, no id or area): read one to give its look to `photos.edit`. Keep every id you leave alone, and give new things new ids. A copy of a photo (the person's second version of it) is `photos/<album>/<photo>~1.edits.json`: its own edits for the same picture, listed and given to `photos.edit` as `<album>/<photo>~1`.

```json
{ "version": 1,
  "adjustments": [{ "id": "a1", "name": "Warm the hills", "warmth": 25, "area": { "kind": "below", "at": 0.55, "soft": 0.1 } }],
  "geometry": { "turns": 0, "flip": false, "straighten": 0, "crop": { "x": 0, "y": 0, "w": 1, "h": 1 } },
  "retouch": [{ "x": 0.25, "y": 0.23, "r": 0.012, "sx": 0.28, "sy": 0.23 }],
  "images": [{ "id": "i1", "name": "Title", "file": "title.png", "x": 0.75, "y": 0.85, "w": 0.3, "turn": 0, "opacity": 1, "blend": "normal" }] }
```

- **adjustments** apply in order. Amounts are exposure, highlights, shadows, contrast, saturation, warmth, tint, texture (fine detail), clarity (local contrast), dehaze and vignette, each -100 to 100, and grain, sharpen (along edges), noise (smooths speckle) and colorNoise (colour blotches) 0 to 100 (leave out 0). `grade` tints the tones: `{ "shadows": { "h": 200, "s": 25 }, "highlights": { "h": 40, "s": 20 } }` (shadows, midtones, highlights each hue 0 to 360 and strength 0 to 100; optional balance -100 to 100 and blend 0 to 100). `mix` changes one colour at a time: `{ "blue": { "h": 0, "s": 30, "l": -20 } }` (bands red, orange, yellow, green, aqua, blue, purple, magenta; hue, saturation, luminance -100 to 100). `curve` bends tones: `{ "rgb": [[0, 0.05], [0.5, 0.5], [1, 1]] }` (channels rgb, r, g, b; 2 to 16 points [in, out], 0 to 1). `hidden: true` turns one off.
- **area** (left out: all of the photo): `below` or `above` a line (`at` 0 top to 1 bottom, `soft`), `ellipse` (`cx`, `cy`, `rx`, `ry`, `soft`), or `brush`, painted by the person in Photo: keep its `strokes` exactly as they are. Areas are measured on the cropped picture.
- **geometry** (optional): quarter `turns` to the left (0 to 3), `flip`, `straighten` in degrees (-45 to 45), `crop` from 0 to 1.
- **retouch** (optional): spots cleaned up in Photo, in the photo's own coordinates. Keep them as they are.
- **images** (optional): other pictures of the same album placed over the photo, first drawn first. `file` is a plain file name in that album, or `.layers/<name>` for a fill the person made in Photo (keep those as they are); `x`, `y` is its middle on the cropped picture (0 to 1); `w` its width as a share of the picture's width; `turn` degrees clockwise; `opacity` 0 to 1; `blend` one of normal, multiply, screen, overlay, soft-light, darken, lighten, color, luminosity.
- **rating** (optional, 1 to 5 stars) and **flag** (optional, `pick` or `reject`) mark the photo in its album. They are not edits; set them only when asked.
- **keywords** (optional) say what is in the photo, as a list of short words or phrases (`["beach", "golden hour"]`), each once and at most 40 characters, at most 50. They are not edits. Add them when asked to tag or sort photos, keep the ones already there, and reuse keywords the person already has on other photos where they fit.
- **people** (optional) are the faces Photo found in it on this computer: `[{ "name": "Ana Silva", "x": 0.4, "y": 0.2, "w": 0.1, "h": 0.15 }]`, each box on the photo as it came (0 to 1, before any crop), `name` empty until someone says who it is. Present but empty means it was looked at and no faces were found. They are not edits. To find photos of someone, read these names; you may fill in a name the person tells you, but never move or add boxes.
