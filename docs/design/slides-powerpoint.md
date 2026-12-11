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
| Pictures | Built: the first on a slide is the slide's own picture (laid out beside the words); every other comes in as a Picture box where it was | Built: the slide's own picture, and each Picture box whole inside its box |
| Charts | Later | As a picture |
| Other shapes (arrows, stars, freeform) | A filled one comes in as a rectangle; an unfilled one with words as a text box | - |
| Slide backgrounds, themes and masters, fonts, bold and italic runs, transitions and other animations, SmartArt | Later | Backgrounds, fonts and transitions go out |

A shape that names no fill of its own takes the one its style gives (PowerPoint's default blue is the theme's first
accent). A fill that is mostly see-through is Slides' own soft fill, so a deck that went out comes back the same.

## Pictures in boxes

A slide has one picture of its own, which its layout places (beside the words, or filling a slide with none). Any
other picture is a Picture box (`{"kind":"picture","src":…}` among the slide's boxes): a file in the deck's files
folder, shown whole inside its box, moved and sized like any box. Insert › Picture, a drop or a paste makes one when
the slide already has its picture; Replace… still swaps the slide's own. In a PowerPoint file a Picture box is named
"Picture box N", so it comes back as a box in its place even on a slide with no picture of its own.
