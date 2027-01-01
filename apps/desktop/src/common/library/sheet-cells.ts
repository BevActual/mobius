/* A sheet's cells by name and worth, for every app that reads one: Sheets itself, and a chart put in a document. */

/** Column letters as spreadsheets name them: A..Z, AA..AZ, and on. */
export function columnName(col: number): string {
  let n = col;
  let out = '';
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

/** A shown value that is a number (so it lines up on the right), as spreadsheets do. */
export const isNumeric = (shown: string) => /^-?[$€£¥]?\d[\d,]*(\.\d+)?%?$|^-?\d+(\.\d+)?e[+-]?\d+$/i.test(shown.trim());

/** A number as a cell shows it (`$1,200`, `12%`), or null. */
export function numberIn(shown: string): number | null {
  const t = shown.trim();
  if (!isNumeric(t)) return null;
  const pct = t.endsWith('%');
  const n = Number(t.replace(/[$€£¥,%]/g, ''));
  return Number.isFinite(n) ? (pct ? n / 100 : n) : null;
}

/** A block of cells, top-left to bottom-right, whichever way it was dragged. */
export interface Range { r0: number; c0: number; r1: number; c1: number }
export const rangeOf = (a: { r: number; c: number }, b: { r: number; c: number }): Range => ({ r0: Math.min(a.r, b.r), c0: Math.min(a.c, b.c), r1: Math.max(a.r, b.r), c1: Math.max(a.c, b.c) });

/** Column letters back to a number: A is 0. */
export function columnIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** A range written as A1:C7 (or one cell), or null when it is not one. */
export function parseRange(text: string): Range | null {
  const m = /^\s*\$?([A-Za-z]{1,3})\$?(\d+)(?::\$?([A-Za-z]{1,3})\$?(\d+))?\s*$/.exec(text);
  if (!m) return null;
  const a = { r: Number(m[2]) - 1, c: columnIndex(m[1]!) };
  const b = m[3] ? { r: Number(m[4]) - 1, c: columnIndex(m[3]) } : a;
  return a.r < 0 || b.r < 0 ? null : rangeOf(a, b);
}

/**
 * A sheet chart's numbers, read from the sheet's shown values: the range's first column names the categories and its
 * first row the series, as sheets.write describes. Null when the range holds no numbers to draw.
 */
export function chartData(range: string, values: readonly (readonly string[])[]): { categories: string[]; series: { name: string; values: (number | null)[] }[] } | null {
  const g = parseRange(range);
  if (!g || g.r1 <= g.r0 || g.c1 <= g.c0) return null;
  const at = (r: number, c: number) => values[r]?.[c] ?? '';
  const categories: string[] = [];
  for (let r = g.r0 + 1; r <= g.r1; r++) categories.push(at(r, g.c0));
  const series: { name: string; values: (number | null)[] }[] = [];
  for (let c = g.c0 + 1; c <= g.c1; c++) {
    const nums: (number | null)[] = [];
    for (let r = g.r0 + 1; r <= g.r1; r++) nums.push(numberIn(at(r, c)));
    series.push({ name: at(g.r0, c) || columnName(c), values: nums });
  }
  return series.some((s) => s.values.some((v) => v !== null)) ? { categories, series } : null;
}
