import type { CellChange, SheetData, SheetReached } from '@mobius/shared';

/** A sheet's cells with some set. Only the rows they are in are copied, so one cell costs the same in any sheet. */
export function withCells(cells: readonly string[][], changes: readonly CellChange[]): string[][] {
  const grid = [...cells];
  const own = new Set<number>();
  for (const { row, col, text } of changes) {
    while (grid.length <= row) grid.push([]);
    if (!own.has(row)) { grid[row] = [...grid[row]!]; own.add(row); }
    const r = grid[row]!;
    while (r.length <= col) r.push('');
    r[col] = text;
  }
  return grid;
}

/** The sheet after a change, from the sheet before it and what the core says the change reached. */
export function withReached(before: SheetData, changes: readonly CellChange[], got: SheetReached): SheetData {
  // As the core keeps them: line ends as \n, and no empty cells after a row's last or rows after the sheet's last.
  const cells = withCells(before.cells, changes.map((c) => ({ ...c, text: c.text.replaceAll('\r\n', '\n') })));
  for (const { row } of changes) {
    const r = cells[row]!;
    while (r.length > 0 && r[r.length - 1] === '') r.pop();
  }
  cells.length = got.rows;
  // Every row of values is as long as the sheet's longest.
  const values = before.values.slice(0, got.rows).map((r) => (r.length === got.cols ? r : Array.from({ length: got.cols }, (_, c) => r[c] ?? '')));
  while (values.length < got.rows) values.push(new Array<string>(got.cols).fill(''));
  return { ...before, cells, values: withCells(values, got.values.map(([row, col, text]) => ({ row, col, text }))), version: got.version };
}
