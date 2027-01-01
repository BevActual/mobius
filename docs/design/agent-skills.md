# Agent skills: what makes Mobius's agent more capable

Andrew, 2026-12-18: "Go ahead, we can do research on these types of things. Mobius can be used as an advanced tool to
augment AI." This is the survey and the ranked plan. Audio understanding has its own plan
(`docs/design/audio-understanding.md`) and is not repeated here.

## The idea

A model on its own guesses. It guesses what a slide looks like from its Markdown, guesses an average from a column it
skimmed, and guesses that code works because it reads well. Mobius already holds the apps where the real answer lives:
the renderer, the spreadsheet, the test runner, the files. Each skill below turns one guess into a check the agent can
run and read back, inside the same turn, before the person sees the result. That is what "Mobius augments the AI"
means in practice: the model does the judging, Mobius does the measuring.

Three rules for every skill here:

1. **Measure, don't guess.** A tool gives exact numbers or a real picture, never a model's opinion of itself.
2. **Close the loop in the turn.** Where a write can leave something wrong, the write's own result says so (as the
   five-bullet check in `crowded_slides` already does), so the agent fixes it before it answers.
3. **Local, free and open.** Pure Rust where possible, MIT/Apache/BSD libraries, models optional and off by default,
   nothing that costs money or sends files away without the person turning it on.

## What the agent has today (December 2026)

| Area | Have | Gap |
|---|---|---|
| Files, notes, docs, decks, designs | `files.*`, `notes.search`, `search.everything` (FTS5, cited), `design.edit`, five-bullet check on decks | it never sees what it made |
| Sheets, Database | `sheets.read/write` (formulas, styles), `db.query/execute`, SQL on sheets | no statistics, trends, forecasts or charts it can read |
| Code | `code.test` (person's command), `code.run`/`code.start` (asked every time), git, search, preview, LSP, debugger | failures come back as raw output; no "fix until green" loop; can't read the Terminal |
| Web | `web.search`, `web.read`, browser tools, Research mode | no multi-page compare-and-cite skill |
| Pictures | `images.generate`, Photo edits, computer screenshots | no understanding of photos/video (objects, faces, scenes, shots) |
| Memory and habits | `memory.remember/forget`, Abilities offer after multi-step jobs | no learned style or keep/discard habits |
| Sound | PR 1629: `audio.analyze`, `audio.picture` | (own plan) |

## What others do, and what holds up

- **Rendered self-check beats self-reflection.** DeepPresenter (arXiv 2602.22839) renders each slide with a headless
  browser, has the agent inspect it for overflow, overlap, low contrast and broken images, and revise. Removing that
  grounded loop lowered quality scores for both a frontier model and a 9B model; a check against the render found
  ~45% more layout defects than the model reflecting on its own code. Univer's AI tools ship the same pair: screenshots
  of the rendered sheet/doc/slide, and a "layout lint" for text off the page, text escaping its container and text
  overlapping text.
- **Test feedback matters more than test writing.** A study of 5,000 SWE-agent runs (arXiv 2602.07900) found that
  how many tests an agent *writes* barely tracks success, while running the project's real tests and reading the
  failures is what the strong loops share. Aider, OpenHands and Claude Code all run lint and tests after each edit and
  feed the failures back; the useful part is a short, structured list of what failed where.
- **Analysis agents compute.** Excel Agent Mode, ChatGPT's data analysis and OpenAI's in-house data agent all run real
  code over the data and chart it, and show the numbers they used. The failure they fix is a model averaging a column
  in its head.
- **Visual understanding of photos and video** (CLIP-style embeddings, detectors, shot detection) is now cheap enough
  to run locally (ONNX via `tract`/`ort`), which is how "find the clip where she laughs" and "photos like this" work.
- **OCR and document reading** in pure Rust exists (`ocrs`, MIT/Apache), which turns scans, receipts and forms into
  rows without a cloud service.

## The ranked plan

Ranked by how much more reliable the agent becomes across apps, per unit of work.

| # | Skill | Why it ranks here | State |
|---|---|---|---|
| 1 | **Visual self-check** (`look.check` + automatic check on design/deck writes) | Every design, deck and doc the agent makes gets better, in every turn | Built, PR 1631 |
| 2 | **Data analysis** (`sheets.analyze`, `db.analyze`, `sheets.chart`, `db.chart`) | Sheets, Database, Money, Lists answers become exact | PR 1630 |
| 3 | **Code test-and-fix loop** (structured failures, `only`, `terminal.read`, Fix with Mobius) | Code work finishes green instead of "should work" | PR 1632 |
| 4 | **Document reading** (OCR + table and form extraction from PDFs and photos into Sheets/Database) | Receipts, invoices, scanned forms: very common asks, today impossible | Built (`files.read_document`) |
| 5 | **Fact and consistency check** (dates, sums, names and numbers that disagree across a doc, deck or email; a sum that does not add up) | Catches the errors people notice first; pure text + numbers, cheap | Built (`facts.check`; `facts.calc` works numbers out exactly) |
| 6 | **Research compare-and-cite** (read several pages, table the claims, cite each into Docs or Knowledge) | Turns web reading into checked answers; builds on `web.read` | Built (`web.compare`) |
| 7 | **Image and video understanding** (local embeddings: "photos like this", find a moment in video, shots and cuts) | Unlocks Photo, Video, Media search by meaning; needs an optional model download | First step built: `look.picture` shows a picture to the model itself; search by meaning planned (model off by default) |
| 8 | **Similar-item search** (songs, photos, docs "like this") on the one index | Uses 7's embeddings plus audio features | First step built: `search.similar` for text and photos, no model |
| 9 | **Memory of you** (style, people, what you keep or discard, learned from Keep/Discard) | Makes every suggestion fit; must stay readable and editable | Built: a Discard asks why and keeps the answer as learned memory |
| 10 | **Mix and master suggestions** from the audio facts | Builds on PR 1629 | Planned (with audio thread) |
| 11 | **Photo and Canvas**: auto cut-out, colour match, style transfer | Creative quality; needs a segmentation model | Later |
| 12 | **3D checks**: measure, wall thickness, printability | CAD/Scene quality; OCCT already measures | Partly have (`cad.check`: size, volume, pieces, overhang); wall thickness later |

Saved Abilities ("Save this as an Ability" after a multi-step job) already exist (`ability-offer.ts`), so they are not
on the list; each new skill above should be usable inside an Ability.

## 1. Visual self-check (built)

`crates/mobius-workspace/src/look/`. A design (`designs/…/*.json`) or deck (`slides/…/*.md`) is laid out here as the
apps lay it out: Design's boxes, text styles, modes, component copies with their overrides; the slide face's padding,
its centred column of kicker, title, bullets and text in their em sizes, the side or full picture, and free boxes. Then:

- **overflow**: words need more lines than their box holds (auto-size boxes are exempt);
- **too-much**: a slide's column is taller than the slide, so the bottom is cut off;
- **word-breaks**: a word wider than its box;
- **overlap**: words on words, or on a chart or table;
- **cut-off / off-page**: content past the frame's edge, or wholly outside it;
- **low-contrast**: WCAG ratio of the words against what is actually behind them (the top shape there, else the page);
- **small-text**, **missing-picture**, **empty-text**, and **nearly-aligned** (left edges 1 to 3 px apart).

Documents get **ragged-table**, **heading-skip**, **empty-heading**, **missing-picture** and **long-paragraph**.

`look.check` returns the problems (with layer ids to fix) and up to two PNGs drawn with tiny-skia and the computer's own
font (Segoe UI, Arial, DejaVu or Inter), each problem ringed in red and numbered, so a model that sees can judge the
rest. `design.edit` and `files.write`/`files.edit` on a deck or design add only the problems the change *brought* to
their result, with "fix it now, before you tell the person", so the loop closes without an extra step. The tool is
offered in every app (`EVERYDAY_TOOLS`), needs only `files.read`, and changes nothing.

Not yet: the real web renderer (a screenshot of the app's own view, which would also cover Docs' page layout and
Sheets' column widths). That needs the window to render a file it does not have open; worth doing once live documents
(`docs/design/live-documents.md`) let a hidden view load any file.

## 5. Fact and consistency check (built)

`crates/mobius-workspace/src/facts.rs`, no model. `facts.check` reads a file or a text (a mail draft) and finds: a
weekday that does not fall on its date (no year: the year the text gives most, else this year), a date that does not
exist, a table's Total row that is not the sum of the rows since the last total (to the decimals written), a column of
shares that comes to 85 to 115% but not 100, `a + b = c` and `12 of 40 (25%)` that are wrong, one money amount named
two ways ("budget €12,000" then "budget of €15,000"), and a full name spelled two ways a letter or two apart. A write
to a Markdown file in docs, notes, slides, wiki, research or publish adds what is certainly wrong in the change to its
result ("Fact check: … Fix it now"), as the layout check does.

A mail draft Mobius writes (`mail.draft`) is checked the same way; what is certainly wrong comes back in the result's
`factCheck`, so the agent fixes the draft before it says it is ready.

## 4. Document reading (built)

`crates/mobius-workspace/src/reading/`. `files.read_document` reads a PDF from its own text (pdf-extract, MIT, each
character with where it sits) or a photo or scan of a page through Windows' own OCR (`Windows.Media.Ocr`, nothing
downloaded, the person's installed languages). Words become lines (same baseline), lines split into cells at gaps wider
than about a space and a half, runs of three or more lines whose cells line up become tables, and label/value lines
("Invoice no: 1042", "Total    124.00") become fields. The agent then writes exact values into Sheets or a database.
A PDF that is only pictures of pages says so; a Mac's Vision framework is the next OCR source.

## 6. Research compare-and-cite (built)

`web.compare` (in `crates/mobius-center/src/assistant/web.rs`) reads 2 to 6 pages at once, each in its own thread, keeps from each
only the passages that hold the question's words (at most six of 600 characters), numbers them as sources with the
figures each gives, and lists pages it could not read. One step instead of six, and a fraction of the text, so the
model compares and cites `[n](address)` instead of skimming. It asks as `web.read` does (once per question).
A shop's page keeps what its plain text would lose: an old price reads `[old price: $499]`, and `shop_label` is the price
the shop gives search engines, with whether people see the same one on the page (`assistant/shop.rs`).

## Exact numbers (`facts.calc`, built)

Models are poor at arithmetic and at calendars: work days between two dates, the last day of a month, a loan payment.
`facts.calc` takes formulas (and an optional table they can refer to as A1, B2:B9) and works them out with the Sheets
formula engine, so Mobius and Sheets give the same answers. The engine gained EOMONTH, NETWORKDAYS and WORKDAY (with
holidays), and PMT, PV, FV, NPER, NPV and IRR, which Sheets cells can now use too. Answers that are days come back as a
day ("Monday 4 January 2027"). The tool's description asks the agent to use it for any sum, share, date difference,
deadline or payment it is going to tell the person.

## Sheet self-check (built)

The visual check's twin for Sheets. After every `sheets.write` that changes cells, Mobius reads the sheet over the way a
careful person would, and the result's `check` names only what the change made wrong: a formula that came out as an
error (with why: divides by zero, names a missing cell, unknown function), a formula unlike the ones above and below it
(compared in relative form, as Excel's "inconsistent formula" does), a typed number among formulas, a `SUM` on a Total
row that stops short of the rows right above it, and a typed total that is not the sum of its column
(`crates/mobius-workspace/src/sheet_check.rs`).

## Seeing pictures (`look.picture`, built)

Until now the agent could not see a photo at all: `files.read` refused anything that was not text. `look.picture` gives
the model a picture in the workspace (PNG, JPEG, WebP, GIF, or a Canvas `.ora` painting's flattened image), one or two
at a time, the same way `look.check` gives its drawings, so a vision model can say what is in a photo, read a chart or
screenshot, or compare a photo before and after its edit. Big PNGs are made smaller first; formats models cannot take
(HEIC, raw, TIFF) are refused with what to do instead. Nothing is downloaded. `files.read` on a picture or a PDF now
points the agent at `look.picture` or `files.read_document`.

Search by meaning ("photos like this", "the beach ones") still needs a local embedding model and stays planned.

## Learning from Discard (built)

A Discard says something is wrong but not what. After a plain Discard (not Try another), one quiet pill at the bottom
of the page asks "Discarded. Why?" with a field, Remember, Don't ask and ×; it goes by itself after 12 seconds unless
the person starts typing. What they write is kept in `memory.md` as a learned fact ("In Docs: keep my plan lines as
they are", source "a Discard in Docs"), so every later turn's instructions carry it. Nothing is kept unless they write
it, and nothing is guessed from a bare Discard. Settings > Memory now shows learned facts with where they came from,
Keep, Edit and Forget, plus the switch for asking. Code: `review-learn.ts`, `DiscardWhy.tsx`, the Discard in
`ReviewActions` and Docs' change blocks, host `memory.learn`.

## More like this (`search.similar`, built, no model)

"Anything related to this?" and "find the other shots of this" without the right words. A note, document, Knowledge
page, deck or task list finds the others that share its telling words: the words it uses often that the rest of the
workspace seldom does (tf × idf over files, on the same SQLite FTS5 index as `search.everything`), with the words they
share. A photo finds the photos that look like it: 64-bit difference hashes left-right and top-bottom (shapes in
light and dark) and a softly binned 4 × 4 × 4 colour histogram, kept per photo in the index file so each photo is
read once (JPEG via zune-jpeg, MIT/Apache/Zlib; PNG via tiny-skia). Results above 0.93 alike are marked near copies,
for finding duplicates. It works by shapes and colours, not by meaning; the tool says so and points at `look.picture`.

Search by meaning ("the beach ones", "songs like this") needs an embedding model: a CLIP-style image/text model
(~150 MB) and audio features from the hearing work. That stays planned behind a Settings download, off by default,
and needs testing on a PC with the model, which this environment cannot download.

## 2. Data analysis (helper thread)

PR 1630. `sheets.analyze` and `db.analyze` over a Sheets range or a Database read query: describe (count, mean,
median, spread, quantiles), group-by, correlation, linear trend with r², forecast with intervals, outliers; exact
numbers back as JSON. `sheets.chart` and `db.chart` return a PNG the model sees, plus a ready `sheets.write` call to
keep the chart in the workbook. Named per app, not `data.*`, so the person's Sheets and Database rules apply as they
are.

## 3. Code test-and-fix loop (helper thread, PR 1632)

Failures from cargo, jest/vitest, pytest, go test, tsc, eslint and rustc parsed into "name, file:line, message" at the
top of `code.test`'s result; `code.test` `only` runs just the failing tests (made safe by `narrowing`); `terminal.read`
lets the agent see a Terminal tab's last output; "Fix with Mobius" in Code's test results and after a failed command
loops edit then test until green, at most six tries, then reports.

## Sources

- DeepPresenter: environment-grounded reflection for slide generation, arXiv 2602.22839.
- Univer AI, Visual inspection: https://docs.univer.ai/ai/visual-inspection
- Rethinking the value of agent-generated tests, arXiv 2602.07900.
- Textual-to-visual iterative self-verification for slide generation, arXiv 2502.15412.
