# Docs: what comes next

The look for the Docs round of 25 November 2026 (one app at a time to a refined state: Settings and Notes are done,
then Voice, Docs and Calendar). The Apps lead builds it in one pull request for the round; this page is what it
should look like. It follows the [design guide](guide.md), with Google Docs and Word as the references and
[Notes](notes.md) as the sister app: where the two editors do the same thing, they do it the same way. Where this
page and the guide disagree, the guide wins.

## The Documents panel

As Notes' Notebooks panel, on the same shared list (`NotesSidebar`), so the two never drift apart.

- **Folders** are headings with ⋯ (Rename, then Move to Trash) and + (New document) at their trailing edge. Rename
  puts the name field at the top of the folder's list, with the name chosen; Enter keeps it and Esc puts it back.
- **A document's menu** (right-click, Shift F10 or the Menu key): Open, one Move to {folder} item per other folder,
  then Move to Trash.
- **Move to Trash never asks**, because nothing is lost. The shared Undo pill says what went ("Moved “Brief” to the
  Trash", Undo).
- **The Trash** is a folded section at the end of the panel, shown only while something is in it, as in Notes:
  grey rows saying where each came from and how long it stays (30 days), Put back and Delete forever in each row's
  menu, and Empty Trash at its heading, which turns into a red Empty button in place before it acts.
- **Each row** is the document's title with the day it was edited in grey at the trailing edge, one line high.

## The Outline

- **The Outline is a panel in the right dock**, named Outline, as in Notes and Code, never a column drawn beside
  the page. It lists the headings under the title, the one in view marked with the grey selected fill, sub-headings
  one step in; clicking one moves the page there.
- **It starts hidden.** The window's ⋯ has Show the outline (and Hide the outline), and the View menu lists it by
  name with its tick. Once shown, it stays shown for that person.
- **Comments** are the Outline's neighbour in the right dock, as now.

### With the Desk on

- **Short lines at the page's left edge** (`DocTicks.tsx`) stand for the title and each heading, the one in view darker;
  pointed at, they show their names. At the top it is always the title.
- **What Mobius changed keeps its place**: the words stay in line with the page's own, the colored edge and tint hang in
  the margin, and the change's answers start where the words do.
- **A comment stands in the margin and the page keeps the middle** where there is room for both; with less, the page gives
  way by as much as the comment needs.
- **What goes on from here is offered where it is** (`doc-tasks.ts`, `DocBeside.tsx`): a checklist's lines have **Make 4 tasks** over them
  when they are chosen, and several lines have **Use in…**. A word or a sentence has neither, so the bar stays short. A right-click on a
  checklist means the whole of it. What is ticked is left out.
- **A document opens where it was left** (`open-at.ts`), its chosen words too, but never with a picture chosen and its bar over the
  page. One with a change that waits for Keep opens at that change the first time, and every time from Look under Needs you (`common/work/look.ts`).
- **A chart is a picture that keeps up** (`DocChart.tsx`, `sheet-chart.ts`): it is drawn as its card in Sheets
  is, with the sentence over it (`chart-says.ts`), and the document offers a new drawing when its numbers change, so the sentence
  stays true. It is a picture so that Word, PDF and other Markdown readers show the same.

## Editing, Suggesting and Viewing

As Google Docs has the three modes: one small menu in the tool row, before Share, that names the mode (muted while
Editing, ink otherwise), each mode with one line saying what it does.

- **Editing** is as before.
- **Suggesting:** what the person types is kept as a suggestion: added words in ink, underlined, on a faint fill;
  removed words stay in the page, struck through in grey. Deleting one's own suggested words takes them out for good.
  It is the person's own suggestion, so it is never dashed; those stay Mobius's.
- **Accept or reject** one suggestion from the page's right-click menu (Accept the addition, Reject the removal), or
  all of them from the Docs menu (Accept all suggestions, with the count, and Reject all suggestions), in one step to
  undo.
- **Kept in the file** in the open [CriticMarkup](https://github.com/CriticMarkup/CriticMarkup-toolkit) notation,
  `{++added++}` and `{--removed--}`, so the document stays plain Markdown that other tools and Mobius read as it is.
- **Viewing:** the page reads only, and the writing tools leave the tool row and its ⋯; Share stays.
- **Later:** a deletion across paragraphs kept as a suggestion (it is made as it is for now); Accept and Reject on
  hover; Mobius's suggestions in Suggesting mode, with the same marks and its dashed Mobius edge; the selection bar's
  Comment while Viewing.

## Page setup

- **Docs › Page setup…** opens a small sheet with three choices: Paper (Letter or A4), Orientation (Portrait or
  Landscape) and Margins (Narrow, Normal or Wide, as Word names them: half an inch, an inch, and two inches at the
  sides), with Done. A choice applies as it is made.
- **The page in the window is as wide as the paper's text**: Letter with Normal margins is the guide's 816px page,
  so 624px of text. Print or save as PDF uses the same paper and margins.
- **It starts on Letter** where Letter is the custom (the United States, Canada, Mexico and the Philippines) and A4
  everywhere else, as Google Docs does.
- **Kept on this device for every document**, so the Markdown files stay plain. Later: a document's own page setup,
  kept beside it.

## Done in this round

| Piece | State |
| --- | --- |
| Documents panel on the shared list: Move to, Trash with Undo, folder Rename | Built |
| Outline as the right dock's panel | Built |
| Editing, Suggesting and Viewing | Built |
| Page setup | Built |

## Word files (fidelity with Microsoft Word)

Docs' files are Markdown, so a Word file is read into Markdown on the way in and written from it on the way out
(`crates/mobius-workspace/src/docx.rs`). What travels, and what is still to come:

| Piece | In from Word | Out to Word |
| --- | --- | --- |
| Headings, lists, tables, links, pictures, footnotes, page breaks, bold and the other marks | Built | Built |
| Tracked changes | Built: added and removed words (and moved ones) become suggestions, `{++ ++}` and `{-- --}` | Built: suggestions are tracked changes, to accept or reject in Word |
| Comments | Built: each becomes the page's comment about the words it marked, under its author's name and time | Built: comments go around the words they are about (the first place they come); one whose words are gone keeps its mark at the end |
| Replies to comments as threads, resolved state | Built: a reply comes in under the comment it answers, and a thread marked done in Word comes in resolved | Built: replies go under their comment and resolved threads go as done (Word 2013 and later show both) |
| Citations and the reference list | Come in as their words; Word's own sources (`w:sdt` citations) are not read as papers yet | Built: written out in the document's style, the list in Word's Bibliography style |
| Paragraph alignment (centre, right, justify) | Built: a paragraph or heading aligned in Word (`w:jc` on the paragraph itself) comes in aligned | Built |
| Text colour, font and size | Built: a word's own colour, font (one of ten common ones) and size come in; the file's default font, colour and size come in plain | Built: words given a font, size or colour in Docs (Home toolbar) keep them in Word |
| The file's own look kept when it goes back | Built: its styles, theme and fonts, its page (paper, margins, columns, a first page of its own) and its headers and footers with their pictures are kept beside the page (`<page> files/Word look.zip`) | Built: a page that came from Word goes back in that look, its headings in the file's own heading styles (a German `Überschrift 1` too); a header or footer that holds more than words, pictures and links is left out. Docs' own page setup applies only to pages that did not come from Word |
| A table's own column widths and table style | Built: a table whose columns aren't even, or that has its own table style, gets a comment line above it in the page (`<!-- table: widths 19 51 29; style GridTable4-Accent1 -->`), and Docs shows the columns in those shares | Built: the widths go back as the table's grid while it has the same number of columns; the style goes back where the file's own styles still have it, else Docs' plain grid |
| A list's own numbering | Built: numbered items carry their real numbers, so a list that starts at 4 or goes on after a paragraph keeps counting; Word's List Number styles become lists; letters or Roman numerals per level go on a comment line above the list (`<!-- list: A. (i) a) -->`), and Docs shows them | Built: each list starts at its own number, and a list with labels gets its own numbering in Word, counted the same way at every level |
| Section breaks (landscape pages, columns, a section on the same page) | Built: each break inside the body becomes a comment line where the new section starts, saying what differs from the page's own setup (`<!-- section break: continuous; landscape; 2 columns -->`); Docs shows it as a dashed line that says so, and Insert › Section break adds one | Built: each break ends its section with Word's own section properties; a kept Word look keeps its first section's page as the page's own |
| A table's row shading and its own lines | Built: a row whose cells are all shaded alike keeps its fill, and a table's own lines (none, outside, across only, or all) are kept, on the table's comment line (`<!-- table: fills 1F4E79 - EDF2F9; borders rows -->`); Docs draws each row's fill, with the words light on a dark one as Word's automatic colour is. Docs still draws its own lines | Built: each cell of a shaded row gets its fill, and the table its own lines |
| A picture's crop, width and place (center, right, or with words beside it) and its description | Built: on a comment line above the picture (see Pictures below); a picture that stands beside the words comes in that way, and pictures older Word versions and text boxes keep are read too. EMF, WMF and TIFF pictures are left behind | Built: the crop is Word's own, so the whole picture can be had back there; words run beside it as they do in Docs |

The list panel's preview line reads a page as it would be with its suggestions taken.

### Pictures

A double-click on a picture, or Crop beside it, crops it: the whole picture shows, with a grip on every side and corner.
Enter or a click elsewhere keeps the crop, Esc puts back what it was, and Whole picture takes it off. The sides move
with the arrow keys too (Shift for more). A chosen picture has a grip on each corner for its width, and Picture place
puts it at the left, the center or the right, or with the words beside it. The file keeps the whole picture; how it
shows is on a comment line above it (`doc-picture.ts`, `picture-crop.ts`, and `docx_picture.rs` for Word):

```markdown
<!-- picture: width 45; crop 10 0 5 20; beside right -->
![The hall](Offsite%20files/hall.png)
```

`width` is in percent of the text's width, and `crop` is what is cut from the left, the top, the right and the bottom,
in percent. The place is `center`, `right`, `beside left` or `beside right`; left when it says none. Inside a table's
cell the comment stands right before the picture. A web page saved from Docs shows the picture the same way.

### Citations

A paper is cited as Pandoc writes it, `[@whittingham2004]`, with a page (`, p. 4275`), several together (`; @b`), or the
year alone (`[-@key]`); a bracket is a citation only when a key comes first in it, or after "see", "e.g." or "cf.". The
reference list is one line that names its style, `<!-- references: apa -->`. The file never holds the list itself: what
both show is worked out from the library (`papers/library.json`, CSL JSON) by `crates/mobius-workspace/src/papers.rs` with
the hayagriva engine, and drawn by `doc-cite.ts`; the cards are `DocCite.tsx`. Styles that cite in footnotes are not
offered yet. Word, Markdown, web, PDF and email copies have the words written out; in Word the list is in its
Bibliography style, and it comes back as plain paragraphs. A paper is looked up at doi.org and Crossref only when asked.
The styles are CC BY-SA, so Mobius does not carry them: the first time one is used its file comes from the Citation Style
Language project (`papers_web::style_file`) into `citation-styles` beside the workspace, and works offline after that.
Where it can't be had, the list says so with **Try again**, and a copy is refused rather than sent with `[@key]` in it.
Drawings: design/looks/105-papers in the project's files.

### Alignment

Home has one Align button that shows how the paragraph sits, with Left, Center, Right and Justify under it. It
applies to the paragraphs and headings of the page itself (not inside a list, a quote or a table). In the file an
aligned block has a comment on the line above it, and nothing else about it changes:

    <!-- align: center -->
    # Offsite plan

Other Markdown readers pass over the comment, and everything that reads a page's title or first line finds them
where they always were (`doc-align.ts`; the list's preview and the Word import's title check skip comment lines).
