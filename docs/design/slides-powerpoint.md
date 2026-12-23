# Slides and PowerPoint files

A deck is Markdown (`slides-format.ts`). What travels to and from a PowerPoint file (.pptx), in
`crates/mobius-workspace/src/pptx.rs`:

| Piece | In from PowerPoint | Out to PowerPoint |
| --- | --- | --- |
| Title, kicker, bullets, text, presenter notes, hidden slides | Built | Built |
| Bullets that come in one at a time | Built | Built |
| Text boxes | Built: kept in place, with their words' colour and size | Built |
| Rectangles, ellipses, lines | Built: as Slides shapes, with their fill (a gradient gives its first colour), a line's colour and direction, and their words; the file's theme colours are worked out | Built |
| Tables | Built (20 rows of 10) | Built |
| Clips | Built: a clip inside the file | Built |
| Pictures | Built: the first on a slide is the slide's own picture (laid out beside the words); every other comes in as a Picture box where it was. A cropped picture, or one smaller than a tenth of the slide, is always a box, with its crop | Built: the slide's own picture, and each Picture box inside its box, with its crop |
| Grouped shapes | Built: each comes in where it is on the slide, with its words; the group itself is not kept | - |
| Line breaks in words | Built | Built |
| Charts | Built: columns and bars as columns (stacked ones side by side), lines and areas as lines, pies and rings as a pie, with their labels, series and gaps (60 labels, 8 series at most); a chart's title is a text box over it. Scatter, bubble, radar and stock charts are left behind | Built: as PowerPoint's own chart, in the colors on screen, with its numbers in a workbook that Edit Data opens (`pptx_chart.rs`) |
| A title over a chart, table, picture or clip | The title stands at the top when the slide has no other words, clear of the box | The same |
| Other shapes (arrows, stars, freeform) | A filled one comes in as a rectangle; an unfilled one with words as a text box | - |
| Background pictures | Built: a slide's picture background (its own, its layout's or its master's) comes in behind the slide as `<!-- background: link -->` | Built: as the slide's background, cropped to fill it |
| Slide backgrounds | Built: a slide's background colour (its own, its layout's or its master's; a blend gives its first colour) picks the nearest of Slides' palettes for the deck and the slide's style in it (light, dark, warm or accent); a strong colour no palette has becomes the deck's accent | Built |
| Fonts | Built: the theme's heading and body fonts come in as Sans, Serif or Mono | Built: on every run, and as the theme's fonts |
| Bold and italic words | Built: in bullets, body text and box words, as `**bold**` and `*italic*` marks (titles, notes and table cells come in plain) | Built: each marked word is its own run with `b="1"` or `i="1"` |
| How a slide moves on | Built: a push, a cover (Move in), none; any other move is a dissolve | Built |
| Masters and layouts, other animations, SmartArt | Later | - |

A shape that names no fill of its own takes the one its style gives (PowerPoint's default blue is the theme's first
accent). A fill that is mostly see-through is Slides' own soft fill, so a deck that went out comes back the same.

## Bold and italic words

A slide's words are typed in plain fields, so bold and italic are Markdown marks in them: Ctrl+B and Ctrl+I put
`**` or `*` round the chosen words (or take them off), and the slide, the navigator and Play draw the words bold or
italic with the marks taken out (`slides-marks.ts`). A mark opens only before a letter that is not a space and closes
only after one, and a mark left open is just a star, so `2 * 3` stays as typed. `pptx.rs` reads and writes the marks
by the same rules (`word_runs`); a run's spaces stay outside its marks when a file comes in.

## Background pictures

Insert › Background picture… puts a picture behind the whole slide (`Slide.background`, a link into the deck's
files, written as `<!-- background: link -->`). It covers the style's colour and is cropped to fill the slide; the
words keep the style's colours, so a dark picture wants the Dark or Warm style. Remove background takes it off.

## The look

Slides draws a deck from a theme (a palette of four slide styles, two fonts, maybe an accent), not from a colour a
slide. So a PowerPoint file's look is read into that: the plain slides' backgrounds choose the palette (white and
near-black is Paper, cream and navy Classic, and so on), each slide takes the style nearest its background, and a
slide in a strong colour of the file's own is an Accent slide with that colour as the deck's accent. Another app's
file with no such slide gives its theme's first accent colour. A deck Slides wrote comes back in the palette, styles,
fonts and accent it had. A background that is a picture is not read yet.

## Pictures in boxes

A slide has one picture of its own, which its layout places (beside the words, or filling a slide with none). Any
other picture is a Picture box (`{"kind":"picture","src":…}` among the slide's boxes): a file in the deck's files
folder, shown whole inside its box, moved and sized like any box. Insert › Picture, a drop or a paste makes one when
the slide already has its picture; Replace… still swaps the slide's own. In a PowerPoint file a Picture box is named
"Picture box N", so it comes back as a box in its place even on a slide with no picture of its own.
