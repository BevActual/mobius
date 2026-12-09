# Type: typeface files

A typeface is `type/<folder>/<family>.json`. Fonts it exports (`<family>.ttf`, `<family>.otf`, a `<family>.ufo` folder) go beside it in `<family> files/`; never write those yourself, the person exports from Type.

```json
{
  "version": 1,
  "family": "Harbour Sans",
  "style": "Regular",
  "unitsPerEm": 1000, "ascender": 800, "descender": -200, "xHeight": 500, "capHeight": 700,
  "glyphs": [
    {"name":"space","chars":" ","advance":260,"contours":[]},
    {"name":"H","chars":"H","advance":700,"contours":[[[80,0],[170,0],[170,310],[530,310],[530,0],[620,0],[620,700],[530,700],[530,390],[170,390],[170,700],[80,700]]]},
    {"name":"o","chars":"o","advance":560,"contours":[[[280,-10,"s"],[402,-10,"o"],[500,106,"o"],[500,250,"s"],[500,394,"o"],[402,510,"o"],[280,510,"s"],[158,510,"o"],[60,394,"o"],[60,250,"s"],[60,106,"o"],[158,-10,"o"]], [[280,65,"s"],[203,65,"o"],[140,148,"o"],[140,250,"s"],[140,352,"o"],[203,435,"o"],[280,435,"s"],[357,435,"o"],[420,352,"o"],[420,250,"s"],[420,148,"o"],[357,65,"o"]]]}
  ],
  "kerning": [{"left":"H","right":"o","value":-10}]
}
```

- Units are font units (`unitsPerEm` to the em), whole numbers, y up from the baseline (0). Capitals sit from 0 to `capHeight`, lower case from 0 to `xHeight`, ascenders reach `ascender`, descenders go down to `descender` (negative). Round letters overshoot each line by about 1% of the em (O from -10 to 710).
- `family` may be left out (the file's name is used). `style` is Regular, Bold, Italic, Light and so on.
- A glyph: `name` (unique, no spaces: the letter itself for A-Z a-z 0-9, `space`, `period`, `comma`, or `uniXXXX`), `chars` (the characters it draws, usually one), `advance` (its width, side bearings included) and `contours`.
- A contour is closed. Its points are `[x, y]` (a corner on the outline), `[x, y, "s"]` (a smooth point on the outline) or `[x, y, "o"]` (a control point off it). Between two points on the outline: none in between is a straight line, two control points is a cubic curve. Smooth points have their two control points in a straight line through them.
- Outer contours run anticlockwise and holes (the inside of o, e, A) clockwise. Type turns them right on export, but write them so.
- Side bearings are the space left and right of the outline inside the advance: about 80 for straight sides and 60 for round ones at 1000 units.
- `kerning` moves the second glyph of a pair by `value` units (negative is closer); only pairs that look wrong, such as AV, To, Yo, LT.
- A glyph may draw other glyphs in: `"components": [{"glyph":"O","x":0,"y":0},{"glyph":"acute","x":205,"y":770}]` (moved by x and y; no scaling). Build accented letters this way (Ó from O and acute, é from e and acute), with `"contours": []` and the letter's advance; centre the accent over the letter and sit it about 6% of the em above its top. Accent glyphs: `grave` (`), `acute` (´), `circumflex` (ˆ), `tilde` (˜), `dieresis` (¨), `ring` (˚), `cedilla` (¸), `caron` (ˇ), `macron` (¯), `breve` (˘), `dotaccent` (˙), `ogonek` (˛), `hungarumlaut` (˝); í and ì use `dotlessi` (ı). Name the result as fonts do: `Oacute`, `eacute`, `ccedilla`, `scaron`.
- Keep `name` and the points of glyphs you leave alone. Add one glyph per line, in the order the font should list them.
