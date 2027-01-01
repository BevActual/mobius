import type { SheetStyles } from '@mobius/shared';
import { columnName, numberIn, type Range } from './sheets-view';

/**
 * Pivot tables, as Excel's "Summarize with PivotTable": a table (headers in its first row) summed, counted or averaged
 * by the values of one column down the side and, if chosen, another across the top. The pivot is written onto a sheet
 * of its own as formulas (SUMIFS, COUNTIFS and so on) over the table, so its numbers follow later changes to the data;
 * its labels are the values the columns held when it was made.
 */

export type PivotSummary = 'sum' | 'count' | 'average' | 'max' | 'min';
export const PIVOT_SUMMARIES: readonly { id: PivotSummary; label: string }[] = [
  { id: 'sum', label: 'Sum' }, { id: 'count', label: 'Count' }, { id: 'average', label: 'Average' }, { id: 'max', label: 'Max' }, { id: 'min', label: 'Min' },
];
/** At most this many labels down the side, and across the top. */
export const MAX_PIVOT_ROWS = 500;
export const MAX_PIVOT_COLS = 50;

export interface PivotSpec {
  /** The table's columns (0 = its first) for the labels down the side, across the top, and the values summed. */
  rows: number; columns: number | null; value: number | null; summary: PivotSummary;
}

/** The block of filled cells around (r, c): the table a pivot is made from, headers in its first row. */
export function tableAround(cells: readonly (readonly string[])[], r: number, c: number): Range | null {
  const filled = (y: number, x: number) => (cells[y]?.[x] ?? '') !== '';
  if (!filled(r, c)) return null;
  let r0 = r, r1 = r, c0 = c, c1 = c;
  // Grow while a row or column next to the block has anything in it, alongside the block.
  for (let grew = true; grew;) {
    grew = false;
    const rowHas = (y: number) => { for (let x = c0; x <= c1; x++) if (filled(y, x)) return true; return false; };
    const colHas = (x: number) => { for (let y = r0; y <= r1; y++) if (filled(y, x)) return true; return false; };
    if (r0 > 0 && rowHas(r0 - 1)) { r0--; grew = true; }
    if (rowHas(r1 + 1)) { r1++; grew = true; }
    if (c0 > 0 && colHas(c0 - 1)) { c0--; grew = true; }
    if (colHas(c1 + 1)) { c1++; grew = true; }
  }
  return { r0, c0, r1, c1 };
}

/** The table's column names: its first row, with a stand-in for an empty header. */
export function pivotFields(values: readonly (readonly string[])[], table: Range): string[] {
  const out: string[] = [];
  for (let c = table.c0; c <= table.c1; c++) out.push((values[table.r0]?.[c] ?? '').trim() || `Column ${columnName(c)}`);
  return out;
}

/** The distinct labels a column holds below its header, in order: numbers by size, then words A to Z. Empty cells are left out. */
export function pivotLabels(values: readonly (readonly string[])[], table: Range, col: number): string[] {
  const seen = new Map<string, string>();
  for (let r = table.r0 + 1; r <= table.r1; r++) {
    const v = (values[r]?.[table.c0 + col] ?? '').trim();
    if (v !== '' && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v);
  }
  return [...seen.values()].sort((a, b) => {
    const x = numberIn(a), y = numberIn(b);
    if (x !== null && y !== null) return x - y;
    if (x !== null) return -1;
    if (y !== null) return 1;
    return a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
  });
}

/** Whether a column of numbers only tells rows apart (an id, or 1, 2, 3 down the side), so a sum of it says nothing. */
function onlyNames(field: string, filled: readonly string[]): boolean {
  if (/^(#|no\.?|nr\.?|row)$|(^|[\s_-])id$/i.test(field) || /[a-z]I[Dd]$/.test(field)) return true;
  const n = filled.map(numberIn);
  return n.length > 2 && n.every((v, i) => v !== null && Number.isInteger(v) && (i === 0 || v === n[i - 1]! + 1));
}

/**
 * What to begin with. Down the side: the chosen column when its values repeat, else the first column of words that
 * repeat, else one of words. Summed: the chosen column when it is a column of amounts, else the last of those; with
 * none, the rows are counted. `at` is the chosen column of the table.
 */
export function pivotGuess(values: readonly (readonly string[])[], table: Range, at: number): PivotSpec {
  const fields = pivotFields(values, table), all = fields.map((_, c) => c);
  const filled = all.map((c) => values.slice(table.r0 + 1, table.r1 + 1).map((row) => (row[table.c0 + c] ?? '').trim()).filter(Boolean));
  const numbers = (c: number) => filled[c]!.length > 0 && filled[c]!.filter((v) => numberIn(v) !== null).length > filled[c]!.length / 2;
  const words = all.filter((c) => filled[c]!.length > 0 && !numbers(c));
  const amounts = all.filter((c) => numbers(c) && !onlyNames(fields[c]!, filled[c]!));
  const repeats = (c: number) => pivotLabels(values, table, c).length < filled[c]!.length;
  const rows = (words.includes(at) && repeats(at) ? at : undefined) ?? words.find(repeats) ?? (words.includes(at) ? at : undefined) ?? words[0] ?? Math.max(0, all.findIndex((c) => !amounts.includes(c)));
  const value = (amounts.includes(at) ? at : amounts.at(-1)) ?? null;
  return { rows, columns: null, value: value === rows ? null : value, summary: value === null || value === rows ? 'count' : 'sum' };
}

/** A whole column of the table's data (below its header) as an absolute reference on `sheet`. */
export function dataRef(sheet: string, table: Range, col: number): string {
  const letters = columnName(table.c0 + col);
  return `'${sheet}'!$${letters}$${table.r0 + 2}:$${letters}$${table.r1 + 1}`;
}

/** The pivot's title: what is worked out, by what. */
export function pivotTitle(fields: readonly string[], spec: PivotSpec): string {
  const what = spec.summary === 'count' || spec.value === null ? 'Count' : `${PIVOT_SUMMARIES.find((s) => s.id === spec.summary)!.label} of ${fields[spec.value]}`;
  return `${what} by ${fields[spec.rows]}${spec.columns !== null ? ` and ${fields[spec.columns]}` : ''}`;
}

/**
 * The pivot's cells, top left at A1: the title, a header row (the side column's name, the labels across the top, then
 * Total), a row for each label down the side, and a Total row. Null with a reason when it can't be made.
 */
export function pivotCells(sheet: string, values: readonly (readonly string[])[], table: Range, spec: PivotSpec): string[][] | { error: string } {
  if (sheet.includes("'")) return { error: 'Pivot tables need a sheet name without an apostrophe.' };
  if (table.r1 <= table.r0) return { error: 'The table needs a header row and at least one row below it.' };
  const width = table.c1 - table.c0 + 1;
  const ok = (c: number | null) => c === null || (c >= 0 && c < width);
  if (!ok(spec.rows) || !ok(spec.columns) || !ok(spec.value)) return { error: 'That column is not in the table.' };
  const counting = spec.summary === 'count' || spec.value === null;
  if (!counting && spec.value === null) return { error: 'Choose the column to work out.' };
  const fields = pivotFields(values, table);
  const down = pivotLabels(values, table, spec.rows);
  const across = spec.columns !== null ? pivotLabels(values, table, spec.columns) : [];
  if (down.length === 0) return { error: `${fields[spec.rows]} has nothing in it to group by.` };
  if (down.length > MAX_PIVOT_ROWS) return { error: `${fields[spec.rows]} has ${down.length} different values: a pivot table takes up to ${MAX_PIVOT_ROWS} down the side.` };
  if (across.length > MAX_PIVOT_COLS) return { error: `${fields[spec.columns!]} has ${across.length} different values: a pivot table takes up to ${MAX_PIVOT_COLS} across the top.` };
  const rowsRef = dataRef(sheet, table, spec.rows);
  const colsRef = spec.columns !== null ? dataRef(sheet, table, spec.columns) : '';
  const valRef = spec.value !== null ? dataRef(sheet, table, spec.value) : '';
  const fn = { sum: 'SUMIFS', count: 'COUNTIFS', average: 'AVERAGEIFS', max: 'MAXIFS', min: 'MINIFS' }[counting ? 'count' : spec.summary];
  /** The summary over the rows passing `tests` (range, criterion pairs). */
  const over = (tests: string[]) => {
    const f = counting ? `COUNTIFS(${tests.join(',')})` : `${fn}(${valRef},${tests.join(',')})`;
    // An average of nothing is left empty, not #DIV/0!.
    return spec.summary === 'average' && !counting ? `=IFERROR(${f},"")` : `=${f}`;
  };
  const head = 3; // Title, a gap, then the header row (row 3); labels from row 4.
  const out: string[][] = [[pivotTitle(fields, spec)], [], [fields[spec.rows]!, ...across, across.length ? 'Total' : (counting ? 'Count' : `${PIVOT_SUMMARIES.find((s) => s.id === spec.summary)!.label} of ${fields[spec.value!]}`)]];
  const totalCol = columnName(across.length + 1);
  down.forEach((label, i) => {
    const r = head + 1 + i;
    const side = `$A${r}`;
    out.push([label, ...across.map((_, j) => over([rowsRef, side, colsRef, `${columnName(j + 1)}$${head}`])), over([rowsRef, side])]);
  });
  const last = head + down.length;
  const whole = (col: string) => {
    // The total of a column: summed counts and sums; the average, max or min of the data itself.
    if (counting || spec.summary === 'sum') return `=SUM(${col}${head + 1}:${col}${last})`;
    const tests = col === totalCol || spec.columns === null ? null : [colsRef, `${col}$${head}`];
    if (tests) return over(tests);
    return spec.summary === 'average' ? `=IFERROR(AVERAGE(${valRef}),"")` : `=${spec.summary.toUpperCase()}(${valRef})`;
  };
  out.push(['Total', ...across.map((_, j) => whole(columnName(j + 1))), whole(totalCol)]);
  return out;
}

/** How a pivot looks: its title in bold, its headings on a tint over a line, their numbers' at the right, as the numbers are. */
export function pivotStyles(cells: readonly (readonly string[])[]): SheetStyles {
  const styles: SheetStyles = { A1: { b: true } };
  (cells[2] ?? []).forEach((_, c) => { styles[`${columnName(c)}3`] = { b: true, fill: 'stone', border: 'b', ...(c > 0 ? { align: 'right' as const } : {}) }; });
  return styles;
}
