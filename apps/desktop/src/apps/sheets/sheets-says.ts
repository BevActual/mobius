import type { SheetName } from '@mobius/shared';
import { whenIn } from '../../common/library/sheet-when';
import { changedCells, columnName, numberIn, parseRange } from './sheets-view';
// The sentence over a chart is also in its picture in a document.
export { chartSays, inTime, shareWords, type ChartBar, type ChartSays } from '../../common/library/chart-says';

/**
 * What Sheets says in words with the Desk on: the sentence over a chart (common/library/chart-says.ts), the sums at the foot, and what Mobius changed.
 * Each is worked out from the cells, so it is always so; where nothing sure can be said there is no sentence.
 */
type Grid = readonly (readonly string[])[];

// ---------- The foot ----------

export interface FootSum { id: string; label: string; text: string; r: number; c: number }

/**
 * The sums that matter in a sheet: those in its row of totals, by their columns' names (one alone by its row's own),
 * and the cells the person named ("Left_to_pay").
 */
export function footSums(cells: Grid, values: Grid, footer: number, header: boolean, names: readonly SheetName[], sheet: string, show: (r: number, c: number) => string): FootSum[] {
  const out: FootSum[] = [];
  const row = footer > 0 ? cells[footer] ?? [] : [];
  const sums = row.flatMap((t, c) => (/^=\s*(SUM|SUBTOTAL)\(/i.test(t) && numberIn(values[footer]?.[c] ?? '') !== null ? [c] : []));
  const own = row.find((t) => t.trim() && !t.startsWith('=') && numberIn(t) === null)?.trim();
  for (const c of sums) {
    const head = header ? (values[0]?.[c] ?? '').trim() : '';
    out.push({ id: `sum:${head || columnName(c)}`, label: sums.length === 1 ? own ?? (head || 'Total') : head || `Column ${columnName(c)}`, text: show(footer, c), r: footer, c });
  }
  for (const n of names) {
    const g = n.sheet === sheet ? parseRange(n.range.replace(/\$/g, '')) : null;
    if (!g || g.r0 !== g.r1 || g.c0 !== g.c1 || numberIn(values[g.r0]?.[g.c0] ?? '') === null) continue;
    const label = n.name.replace(/_+/g, ' ').trim();
    const same = out.findIndex((x) => x.r === g.r0 && x.c === g.c0);
    const sum = { id: `name:${n.name}`, label, text: show(g.r0, g.c0), r: g.r0, c: g.c0 };
    // A total with a name of its own goes by that.
    if (same >= 0) out[same] = sum; else out.push(sum);
  }
  return out;
}

/** The ones that show: what the person ticked, and up to three until they say otherwise. The ones they named go first
 *  for the room, but stand where they stand. */
export function shownSums(all: readonly FootSum[], picked: Readonly<Record<string, boolean>>): FootSum[] {
  const on = new Set(all.filter((x) => picked[x.id] === true).map((x) => x.id));
  const free = all.filter((x) => picked[x.id] === undefined);
  // One total always has its place, then the named ones, then the other totals.
  const totals = free.filter((x) => x.id.startsWith('sum:'));
  for (const x of [...totals.slice(0, 1), ...free.filter((y) => y.id.startsWith('name:')), ...totals.slice(1)]) if (on.size < 3) on.add(x.id);
  return all.filter((x) => on.has(x.id));
}

// ---------- What Mobius changed ----------

export interface ChangeSays {
  text: string;
  /** Whole rows or columns that are new, marked across the table and not only where something is written. */
  rows?: [number, number];
  cols?: [number, number];
}

const trimmed = (grid: Grid): string[][] => {
  const rows = grid.map((r) => { const out = [...r]; while (out.length && !out[out.length - 1]) out.pop(); return out; });
  while (rows.length && rows[rows.length - 1]!.length === 0) rows.pop();
  return rows;
};
const turned = (grid: Grid): string[][] => {
  const n = grid.reduce((m, r) => Math.max(m, r.length), 0);
  return trimmed(Array.from({ length: n }, (_, c) => grid.map((r) => r[c] ?? '')));
};
/** Where whole rows were put in: the rows before and after them are as they were (a formula may follow what moved). */
function putIn(before: string[][], after: string[][]): [number, number] | null {
  const more = after.length - before.length;
  if (more <= 0 || before.length === 0) return null;
  const same = (a: string[], b: string[]) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i] ?? '', b[i] ?? '']).every(([x, y]) => x === y || (x!.startsWith('=') && y!.startsWith('=')));
  let top = 0;
  while (top < before.length && same(before[top]!, after[top]!)) top++;
  for (let i = top; i < before.length; i++) if (!same(before[i]!, after[i + more]!)) return null;
  // With nothing moved, a formula that reads otherwise was changed too.
  if (top === before.length && before.some((r, i) => r.some((t, c) => t !== (after[i]![c] ?? '')))) return null;
  return [top, top + more - 1];
}
const word = (t: string | undefined) => { const s = (t ?? '').trim(); return s && !s.startsWith('=') && numberIn(s) === null && whenIn(s) === null && s.length <= 40 ? s : null; };

/** What differs between the sheet before Mobius's turn and after it, in a few words. `before` is null for a new sheet. */
export function changeSays(before: Grid | null, after: Grid, header: boolean): ChangeSays | null {
  if (before === null || trimmed(before).length === 0) return trimmed(after).length ? { text: before === null ? 'Made this sheet' : 'Filled in this sheet' } : null;
  const [a, b] = [trimmed(before), trimmed(after)];
  const rows = putIn(a, b);
  if (rows) {
    const n = rows[1] - rows[0] + 1;
    const label = b[rows[0]]!.map(word).find((x) => x) ?? null;
    return { rows, text: n > 1 ? `Added ${n} rows` : label && /^(grand |sub)?total$/i.test(label) ? `Added the ${label.toLowerCase()} row` : label ? `Added the “${label}” row` : `Added row ${rows[0] + 1}` };
  }
  const cols = putIn(turned(a), turned(b));
  if (cols) {
    const n = cols[1] - cols[0] + 1;
    const label = header ? word(b[0]?.[cols[0]]) : null;
    return { cols, text: n > 1 ? `Added ${n} columns` : label ? `Added the “${label}” column` : `Added column ${columnName(cols[0])}` };
  }
  const out = putIn(b, a);
  if (out) return { text: out[0] === out[1] ? `Took out row ${out[0] + 1}` : `Took out ${out[1] - out[0] + 1} rows` };
  const outCols = putIn(turned(b), turned(a));
  if (outCols) return { text: outCols[0] === outCols[1] ? `Took out column ${columnName(outCols[0])}` : `Took out ${outCols[1] - outCols[0] + 1} columns` };
  const cells = [...changedCells(a, b)].map((k) => k.split(':').map(Number) as [number, number]);
  if (cells.length === 0) return null;
  const [r, c] = cells[0]!;
  if (cells.length === 1) return { text: `${!a[r]?.[c] ? 'Filled in' : !b[r]?.[c] ? 'Cleared' : 'Changed'} ${columnName(c)}${r + 1}` };
  const verb = cells.every(([y, x]) => !a[y]?.[x]) ? 'Filled in' : cells.every(([y, x]) => !b[y]?.[x]) ? 'Cleared' : 'Changed';
  const one = cells.every(([, x]) => x === c);
  const label = one ? (header ? word(b[0]?.[c]) : null) : null;
  return { text: `${verb} ${cells.length} cells${one ? ` in ${label ? `“${label}”` : `column ${columnName(c)}`}` : cells.every(([y]) => y === r) ? ` in row ${r + 1}` : ''}` };
}
