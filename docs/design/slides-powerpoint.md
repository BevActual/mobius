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
| Pictures | The first on each slide | Built |
| Charts | Later | As a picture |
| Other shapes (arrows, stars, freeform) | A filled one comes in as a rectangle; an unfilled one with words as a text box | - |
| Slide backgrounds, themes and masters, fonts, bold and italic runs, every picture, transitions and other animations, SmartArt | Later | Backgrounds, fonts and transitions go out |

A shape that names no fill of its own takes the one its style gives (PowerPoint's default blue is the theme's first
accent). A fill that is mostly see-through is Slides' own soft fill, so a deck that went out comes back the same.
