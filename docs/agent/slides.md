# Slides: a deck's file

A deck is `slides/<folder>/<deck>.md`, plain Markdown. Slides are split by a line `---`. In each slide, in this order:

```markdown
<!-- style: dark -->
<!-- transition: push -->
### Offsite 2027
## Lisbon, together
- Three days, eight people
- No laptops on day two

![](Kickoff files/site.jpg)

Body text, as plain lines.

<!-- box: {"kind":"text","x":8,"y":72,"w":40,"h":12,"text":"Doors at 9","size":1.5} -->
<!-- box: {"kind":"rect","x":62,"y":18,"w":28,"h":40,"fill":"#ffcc00","text":"New"} -->

Notes:
What to say on this slide.
```

- **Theme** (the whole deck): one line before the first slide, `<!-- theme: {"palette":"ocean","heading":"serif",
  "body":"sans","accent":"#0a84ff"} -->`. `palette` is `classic` (the default), `paper`, `ocean`, `forest`, `ember` or
  `mono` and colours all four styles; `heading` (kicker and title) and `body` are `sans`, `serif` or `mono`; `accent`
  (`#rrggbb`) replaces the Accent style's colour; `minutes` is how long the talk may take, which the presenter's view
  keeps time by (set it only when the person says how long they have). Leave out what stays default; with nothing left, leave out the line.
- **Style** `<!-- style: light|dark|warm|accent -->`, light when left out. Accent opens a deck, dark marks a section.
- **Transition** `<!-- transition: none|dissolve|push|move-in -->`, dissolve when left out. `<!-- skip -->` leaves a slide out of Play. `<!-- build -->` brings the slide's bullets in one at a time in Play (and in PowerPoint, as a fade on each bullet per click): use it for a slide whose points are talked through in turn.
- `### kicker` above the `##` title, `-` bullets, a picture `![](path)` on its own line (kept beside the deck), other lines body text.
- **Boxes**: text boxes and shapes over the layout, one comment line each, back to front. `x`, `y`, `w`, `h` are percent
  of the slide's width and height (0–100). `kind` is `text`, `rect`, `ellipse` or `line` (a line runs from its box's top
  left to bottom right; `"flip": true` runs it bottom left to top right; `h: 0` is level). `text` is the words (shapes may
  hold words too, centred), `size` their size against body text (1 when left out, 0.3–12), `font` `sans`, `serif` or
  `mono` when it is not the deck's own, `fill` a shape's or line's
  colour and `color` the words' colour, both `#rrggbb`. Leave both out to take the slide style's colour.
- **Charts** are boxes of `kind` `chart` with their numbers: `<!-- box: {"kind":"chart","x":20,"y":22,"w":60,"h":64,
  "chart":{"type":"column","labels":["Q1","Q2","Q3"],"series":[{"name":"Sales","values":[12,18,15]}]}} -->`. `type` is
  `column`, `line` or `pie` (a pie draws the first series only, one slice a label). One value a label in each series;
  `null` leaves a gap. At most 60 labels and 8 series. Colours are the chart colours, so leave `fill` out.
- **Tables** are boxes of `kind` `table` with their cells, row by row: `<!-- box: {"kind":"table","x":15,"y":28,"w":70,
  "h":44,"table":{"rows":[["Day","Where"],["Mon","Lisbon"]],"header":true}} -->`. The first row is a bold header unless
  `header` is false; `fill` tints the header row, `color` the words, `size` their size. At most 20 rows of 10 cells,
  200 characters a cell; short rows are padded. Use a table for words in rows and columns, a chart for numbers to compare.
- **Pictures** beyond the slide's own are boxes of `kind` `picture`: `<!-- box: {"kind":"picture","x":60,"y":20,"w":30,
  "h":50,"src":"Deck%20files/hall.png"} -->`, shown whole inside the box. `"crop": [10, 0, 5, 20]` cuts that many percent
  from its left, top, right and bottom.
- **Videos** are boxes of `kind` `video` playing a clip from the deck's files folder (as a picture is linked):
  `<!-- box: {"kind":"video","x":26,"y":26,"w":48,"h":48,"src":"Deck%20files/demo.mp4"} -->`. `autoplay` true starts
  it when the slide comes up in Play, `loop` true plays it round. MP4, WebM or QuickTime, put there by the person
  (Insert › Video); never link a web address or a file outside the deck's folder. w 48 by h 48 is a 16:9 frame.
- Keep boxes off the title and bullets unless the slide is built from boxes alone (an empty title is fine).
- `Notes:` then the presenter notes, last.
