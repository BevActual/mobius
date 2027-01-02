# Sheets and Excel files

A workbook is a folder of CSV sheets with a few files beside them. What travels to and from an Excel file (.xlsx), in
`crates/mobius-workspace/src/xlsx.rs`:

| Piece | In from Excel | Out to Excel |
| --- | --- | --- |
| Cells, formulas, sheet names, dates, times | Built: a time as `17:30`, or `5:30 PM` where Excel shows it so; hours past 24 as `42:30` | Built: a typed date, time, money (`$1,200`, `€40`) or percentage is a number in Excel, shown as it was typed; a code such as `01234` or a 16-digit number stays text |
| Tables | Built: as cells. A formula that names a table's column (`SUM(Costs[Total])`) names its cells, and the header row takes the table's color; the stripes and the table itself are not kept | As cells |
| Cell looks: bold, italic, underline, fill, text colour, alignment, borders | Built: colors to the tone of their hue, also the theme's colors with their tints and older files' numbered ones | Built |
| Dropdowns | Built: a list in the rule, or in cells on this or another sheet, or a name for them; those choices are copied as they are when the file opens | Built: choices with a comma, or more than 255 characters of them, are kept on a hidden sheet, Mobius lists |
| Number formats: Number, Currency, Percentage, Date | Built: a column takes the format most of its numbers have; money and percentages in a column of another kind, and euros, pounds and yen, are written with their sign in the cell | Built: on each number in the column (Currency is Excel's region currency) |
| Column widths | Built | Built |
| Header row, frozen first column | Built: a frozen top row is the header row | Built: frozen panes |
| Conditional formatting | Built: greater, less, between, equal, not equal, contains, blank, not blank and two-colour scales become rules; icon sets, data bars and rules that compare with another cell are left behind | Built: each rule with its fill and text colour; Sheets' last rule is Excel's first priority |
| Charts | Built: column (and bar), line and area charts whose series are the columns of one block of the sheet, named along its first row; pies, scatter charts, charts of another sheet's cells and series that skip a column are left behind | Built: a real Excel chart at its cell, reading the sheet's cells, with its title; a legend when it has more than one series |
| Comments on cells | Built: Excel's notes, and a comment thread as newer Excel leaves it for older readers (the comment and its replies as one), become comments on their cells, kept for people, with who wrote them; one a cell, 200 a sheet | Built: each open comment is a note on its cell with who wrote it (Mobius's answer under it; two on one cell are one note); a resolved comment stays behind |
| Merged cells | Built: kept in the sheet's view (`"merges": ["A1:C1"]`); a block that overlaps one before it is left out | Built (`<mergeCells>`) |
| Row heights | Built: rows Excel gives a height of their own (`customHeight`), in the view as `"heights": {"0": 40}` (pixels) | Built (`ht` in points) |
| Fonts and sizes, pivot tables | Later | Later |

## Dates and times in formulas

A date typed in a cell stays as typed in the file and counts as Excel's day number in formulas (`when.rs`; the window's
reader is `common/library/sheet-when.ts`, keep them in step). A date plus or minus a number is a date, a date less a date is a number
of days, and times add up to a time. What a formula comes to shows as a date in an Automatic column. Different from
Excel: days before March 1900 are words, `12/6/2026` is month first unless it cannot be, a time less a later one is
a negative time instead of `####`.

SUBTOTAL leaves out other subtotals and the rows a filter hides, for 1 to 11 and 101 to 111 alike, as in Excel. A filter
is one window's, so what it changes is worked out beside the kept workbook (`Workbook::filtered`) and laid over the
sheet in that window (`sheets-filtered.ts`). The window also sends the filters it keeps for the workbook's other sheets,
so a sheet that counts a filtered one counts the rows in view, as in Excel. An export, SQL and the agent see every row
counted.

## Formulas follow rows, columns and names

Putting in or taking out a row or column moves the references of every formula in the workbook that names that sheet
(`sheet_refs.rs`), and with them the kept names, conditional formatting and charts. As in Excel, a range grows with a row
put in inside it, not with one put in just after it; a cell taken out reads `#REF!`. A new name for a sheet goes into the
formulas that name it, in quotes where it needs them. What taking a row out broke can't be told from what is left, so
the core answers it as `lost`; the window keeps it with the step and hands it back on Undo, which restores it only where
nothing else has changed since.

## Comparing groups

Add, Compare groups makes a sheet that says whether the averages of two or more groups really differ
(`sheets-compare.ts`): in words first, then each group's average with its 95% interval, the test and its p value, and
under them what each was worked out from. All of it is formulas Excel has, so it follows the data and works there too.
Two groups take Welch's t-test, or a paired one when each row is one thing measured twice; more take a one-way analysis
of variance. The formulas (`T.TEST`, `F.TEST`, `CHISQ.TEST`, `CONFIDENCE.T` and the rest) and Mobius's own `compare` in
`sheets.analyze` and `db.analyze` share one set of sums, `crates/mobius-workspace/src/stats.rs`, checked against SciPy.
Rows added past the table's end are not in the comparison, as with a pivot table; a new group is not either.

## What stands out

Add, What stands out looks at every pair of columns in two thirds of the rows and tries what it finds in the third kept back
(`sheets-standout.ts`; for people, [the guide](../guide/what-stands-out.md)). It runs in the window on the values already
there, with its own small set of sums (`sheets-chance.ts`), since it needs places and shuffling, which `stats.rs` has not.
Three things must stay so: which rows are kept back depends only on how many there are, the number looked at is always
shown, and nothing read from the rows a lead was found in is given as its size. `sheets-standout.test.ts` tries it on 150
tables with nothing in them. A plan (`sheets-plan.ts`) is a sheet of formulas like a comparison, whose answer waits for
the last row.

## Units

A column's unit is what its heading says in brackets, so nothing is kept beside the workbook (`sheets-units.ts`; for people,
[the guide](../guide/units.md)). The window works it out from the formulas for the first row's headings; the core's values are
not touched, so a sum over a cell that shows "Units differ" still has its number. A formula it can't follow is silent.

A sheet made whole (a PivotTable, a comparison, a table from "Use in…") starts with one step of undo: its making. Undo takes
the sheet out and goes back to the one it was made from; there is no Redo of it, and a sheet changed since by anyone else stays.

A sheet another program changes is read again when the person comes back to Mobius, and every few
seconds while it is on screen, but never under a cell being typed in. Undo steps that would put an older value over
one of its changes go. A value typed over one the person had not seen (it changed while they typed) takes its
place, one line says what was there, and Undo brings that back (`sheets-steps.ts`).

## How a sheet is shown is kept with the workbook

Number formats, column widths, the header row and the frozen first column used to be remembered per device. They are
now in the workbook's `.view.json` (by sheet: `formats` and `widths` by column from 0, `header`, `freeze`), so they are
the same on every device, for everyone a shared workbook is shared with (the file syncs), and in Excel. A workbook
with no `.view.json` yet shows what the device remembered, and the first change writes the whole view into the
workbook. Filters stay per device: what one person hides should not hide it for the rest.

Not yet: an agent or host change that puts in or takes out a column does not move the formats and widths along (the
window does when a person does it).

## Words half typed

What is being typed in a cell goes in it on every way out of the sheet, also when the grid is taken away without its
editor losing the focus (another tab chosen, the tab closed, Quit from the tray): `leave` in `Sheets.tsx`. It is written
to the sheet it was typed in, whichever is open when its turn comes. Words that can't go in (the cell was protected
meanwhile, or the write failed) are kept on this device and are there, still being typed, when the sheet is next shown.

## A full sheet

Looked at with a household budget (26 lines by 12 months, totals, currency and percent columns, header row and
frozen first column), 2026-12-11.

- **The frozen first column has an edge.** Its right side is drawn as strongly as the header row's underline, so a
  half-scrolled column beside it reads as passing under it, not as a glitch.
- **The bar at chosen cells goes when the cells cannot be seen.** It used to stay while its block was scrolled
  under the letters, the header row, the row numbers or the frozen column, covering other cells' values.

## Merged cells

A merged block shows as its top-left cell spanning the rest (`sheets-merge.ts`). A click or a selection that touches a
block takes in all of it, and the arrow keys and Tab step past its far edge, as in Excel. Home › Align and the cell's
menu have Merge cells (two or more cells chosen) and Unmerge cells (a block is in the selection). The cells under a
block keep what they held, out of sight, so unmerging gives it back; Excel keeps such values too. A block whose top
row a filter hides is drawn as plain cells until the row shows again.

## Row heights

The edge under a row's number drags its height (16 to 400 pixels); a double-click puts the usual height back. The
height is kept in the sheet's view with the workbook, and goes to Excel as the row's own height (a point is 3/4 of a
pixel). Heights Excel works out from a font are not brought in, only the ones a person set.


## With the Desk on

Drawn in `123-app-redesigns/sheets.png`; the rules for every app are in [An app, with the Desk on](apps-and-the-desk.md).
With the Desk off nothing here applies. What is said in words is worked out in `sheets-says.ts`, by rule and from the
cells, never by a model; where nothing sure can be said, nothing is.

- **A chart is a card over the grid's empty columns**, under a sentence on what it shows (`SheetCharts.tsx`). A share of
  the whole ("About two thirds of Cost is Battery packs") is only spoken of where the sheet itself adds that column up;
  a rise or fall only over days, months or years; else it names the highest. The chart's own name, or "Cost by Item",
  stands under the sentence. A bar chart is a row for each name, the small ones together as "Everything else" in a
  column that adds up; a column chart stands, as in Excel. Bars take one short column of numbers. Mobius is told to use them there.
  A PivotTable gives rows with nothing in its column a line, "(empty)", so its total is the table's.
  Copy, "Use in…" and Remove chart are in a chart's own menu, and Ctrl+C with a chart chosen copies it: a picture that a
  document keeps up with (`common/between/sheet-chart.ts`).
- **It never lies over the table by itself.** With no room beside it (a wide table, a small window, Style at the side)
  "1 chart" stands at the foot and opens it. "Show charts" under the workbook's name puts the cards away.
- **The foot has the sheet's own sums**: the row of totals, by its columns' names, and cells the person named
  (`Left_to_pay` reads "Left to pay"; "Keep at the foot…" on a cell). Three show until others are ticked, per sheet and
  on this device. Chosen cells show their sum, average and count there, and the figures can be ticked too.
- **What Mobius changed is tinted**, a new row or column across the whole table, and answered under it: what it did
  ("Added the total row and a chart"), Why, Undo and Keep. Try another is under Why. Undo takes back the charts of that
  turn too, also with the Desk off, where Discard used to leave them.
