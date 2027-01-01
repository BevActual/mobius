# Mobius working out numbers and drawing charts

Andrew (2026-12-18): "Mobius can be used as an advanced tool to augment AI". A model is poor at arithmetic over a
column and makes up forecasts. So Mobius does the arithmetic itself and the model quotes it. These tools are the first
of those skills: statistics and charts on the person's own Sheets and Database data.

## Tools

| Tool | Reads | Capability |
| --- | --- | --- |
| `sheets.analyze` | a workbook: a sheet, a range (`Sales!A1:D40`), or a read-only SQL statement on its sheets | `sheets.read` |
| `sheets.chart` | the same | `sheets.read` |
| `db.analyze` | a database: one read-only query | `db.read` |
| `db.chart` | the same | `db.read` |

They are named by the app they read, not `data.*`, so the person's rules for Sheets and Database apply to them as
they are, and each app's turns already offer them (`APP_TOOLS` lists `sheets` and `db`).

`*.analyze` takes a list of `ops` and answers with exact numbers as JSON. An op that fails gives its error in its place,
and the others still run.

- `describe`: count, blanks, mean, sd, min, q1, median, q3, max and sum of number columns; distinct and most common
  values of text columns, and the first and last date of date columns.
- `group`: groups by one or more columns, with sum, mean, count, median, min, max or sd of the others; sorted if asked.
- `compare`: whether groups' averages really differ (Welch's or a paired t-test for two, one-way ANOVA for more), with the
  difference, its 95% interval and p value. Sheets has the same as Add, Compare groups ([sheets-excel.md](sheets-excel.md)).
- `correlation`: Pearson or Spearman matrix, strongest pairs with n and p value.
- `trend`: least-squares line of y against x (numbers, dates or row order): slope, intercept, r², the slope's standard
  error and p value.
- `forecast`: exponential smoothing chosen by AICc among Holt (linear or damped) and additive Holt-Winters (season
  given, or tried from the step: 12 and 3 for months, 7 for days, 52 and 4 for weeks). The weights come from a grid
  and a finer grid around the best. Intervals use the ETS(A,Ad,A) variance. The periods ahead are named in the data's
  own terms (the next months as dates).
- `outliers`: IQR fences (k 1.5), z score (k 3) or median absolute deviation (k 3.5), with each row's label.

The numbers match a spreadsheet: quantiles interpolate as `PERCENTILE.INC` and sd is the sample one, as `STDEV`. Text
cells such as `1,200`, `$45.50`, `(120)` and `3.2%` count as numbers.

`*.chart` draws line, area, column, bar, scatter or histogram charts (up to 6 series). A line or scatter chart can
have a fitted trend line. A line or area chart can have a forecast with its interval shaded. The picture goes back in
the result's `pictures`, so the model sees it (the engine's `take_pictures`), with the numbers it was drawn from as
text. It is drawn in Rust at twice the size and halved, with a small pixel font, so there are no new dependencies.

## Keeping a chart in the workbook

The chart tools only read. When the sheet's own charts can draw the same thing (a line, area or column chart of the
read block, with x the column just left of the y columns, nothing sorted or cut), `sheets.chart` gives back the
`sheets.write` call that places it two columns right of the data. The model makes that call if the person wants the
chart kept, and it asks like any change.

## Code

- `crates/mobius-host/src/data/data_stats.rs`: the arithmetic.
- `crates/mobius-host/src/data/data_chart.rs`: the drawing.
- `crates/mobius-host/src/data/data_tools.rs`: the tools, reading sources (`sheet_sql::query`, `Databases::query`).

## Next

Other skills of the same kind: pivot tables written back to a sheet, regression with several x columns, seasonal
decomposition, cohort and funnel tables, and charts in Docs and Slides from the same drawing.
