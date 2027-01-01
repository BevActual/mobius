# Notebook files

Notebooks are Jupyter notebooks (nbformat 4.5) in `notebooks/<folder>/<name>.ipynb`. Write them as Jupyter does, so
they open in Jupyter and VS Code too. The person runs the cells; you write them.

```json
{
 "cells": [
  {"id": "intro", "cell_type": "markdown", "metadata": {}, "source": ["# Sales by month\n", "What sold, month by month."]},
  {"id": "load", "cell_type": "code", "metadata": {}, "execution_count": null, "outputs": [],
   "source": ["import pandas as pd\n", "df = pd.read_csv('sales.csv')\n", "df.head()"]},
  {"id": "months", "cell_type": "code", "metadata": {"mobius": {"chart": {"kind": "line", "x": "month", "y": ["total"]}}},
   "execution_count": null, "outputs": [],
   "source": ["%%sql shop\n", "SELECT strftime('%Y-%m', sold) AS month, SUM(price) AS total FROM orders GROUP BY month ORDER BY month"]}
 ],
 "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"}, "language_info": {"name": "python"}},
 "nbformat": 4,
 "nbformat_minor": 5
}
```

- `source` is a list of lines, each but the last ending in `\n`. Every cell has an `id` (letters, digits, `-`, `_`),
  unique in the notebook; keep the ids of cells you leave alone.
- New code cells have `"execution_count": null` and `"outputs": []`. Leave outputs of cells you do not change as they are.
- The language is the kernelspec: Python (`python3`, above) or JavaScript run by Node.js
  (`{"name": "javascript", "display_name": "JavaScript (Node.js)", "language": "javascript"}`, and
  `"language_info": {"name": "javascript"}`). All code cells are in that language.
- Python and Node run in the notebook's folder: `open('sales.csv')` reads `notebooks/<folder>/sales.csv`. Cells share
  variables in order. A cell's last expression is shown; a pandas DataFrame or a list of dicts shows as a table.
  matplotlib figures show as pictures. Use only what the person has installed; say what a cell needs (`pip install`).
- JavaScript cells run one after another in one context: `const` and `function` stay for later cells, `require`
  works, a promise as the last value is awaited (no top-level `await`; end with `(async () => { ... })()`).
- **Numbers to play with**: put the numbers a person may want to change in a cell of their own, one to a line, each with a
  comment that names it and ends in its range: `rate = 4  # percent a year, 0 to 12`. Such a cell (nothing but numbers and
  comments) shows sliders, and the cells that use them run again as one is dragged; keep those quick.
- `"metadata": {"jupyter": {"source_hidden": true}}` folds a cell's code away and shows what it gives.
- **SQL cells** are code cells whose first line is `%%sql <database>` (a Database app database's name), then one
  read-only query (SQLite). Their rows show as a table. Use db.query first to see the tables and columns.
  `%%sql sheet:<workbook>` reads a Sheets workbook instead: each sheet the query names is a table called as the sheet,
  its first filled row the column names, its worked-out values typed (numbers, text, blank = NULL); a quoted range
  such as `"Spending!A1:D40"` is a table of that range alone. Nothing is written back.
- **Math**: write equations in Markdown cells as `$x^2$` in a line and `$$ … $$` on lines of their own. Equations one right
  after the other are a derivation: Mobius checks each against the ones above it and shows the first that doesn't follow.
  Write every step, and put a fact that isn't a step under words of its own, not in the row.
- **Known answers**: before a simulation or a long calculation is relied on, try it where the answer is known. A cell whose
  value is a list of dicts with the keys `case`, `should be`, `got` and (optional) `within`, a share such as 0.01 for 1%,
  shows each case as right or not. Never write `got` in by hand: it is what the code gives.
- **Charts**: a table cell's `metadata.mobius.chart` = `{"kind": "column"|"line"|"area", "x": <column along the
  bottom>, "y": [<number columns>]}` draws its table as a chart.
  Measurements: `{"kind": "points", "x": <numbers>, "y": [<numbers>], "err": <column of error bars>, "fit":
  "line"|"zero"|"power"|"exp"}` draws points with a fitted line and says its values with their standard errors.
  Many cases: `{"kind": "map", "x": <column>, "y": [<column>], "of": <value column>}` colors a value for every pair.
- One step per cell, with a Markdown cell before it saying what it does and why. Explain results in Markdown after
  the person has run the cells, not before.
