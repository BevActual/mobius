import type { SheetChart, SheetName } from '@mobius/shared';
import { changedCells, chartData, columnName, formatted, numberIn, parseRange, statNumber, type NumberFormat } from './sheets-view';
import { whenIn } from './sheets-when';

/**
 * What Sheets says in words with the Desk on: the sentence over a chart, the sums at the foot, and what Mobius changed.
 * Each is worked out from the cells, so it is always so; where nothing sure can be said there is no sentence.
 */
type Grid = readonly (readonly string[])[];

// ---------- A chart ----------

export interface ChartBar { name: string; value: number; text: string }
export interface ChartSays {
  /** What the numbers come to, in one sentence; null when they say nothing sure. */
  says: string | null;
  /** What is drawn: "Cost by Item", or the name the chart was given. */
  about: string;
  /** One value for each name, drawn as a row each, for a bar chart. Null is drawn as columns or a line, in the order of the sheet. */
  bars: ChartBar[] | null;
}

const MONTH = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)\.?( '?\d{2,4})?$/i;
const TIME = /^((19|20)\d{2}|q[1-4]( '?\d{2,4})?|(week|wk|day|month|year) ?\d+|(mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?|sun)(day)?)$/i;
/** Names that follow one another in time, so what matters is where the line went. */
export const inTime = (names: readonly string[]): boolean => names.length > 1 && names.every((n) => { const t = n.trim(); return MONTH.test(t) || TIME.test(t) || whenIn(t) !== null; });

/** A part of a whole in words where it is near one people say, else as a percentage. */
export function shareWords(part: number): string {
  const near = ([[3 / 4, 'three quarters'], [2 / 3, 'two thirds'], [1 / 2, 'half'], [1 / 3, 'a third'], [1 / 4, 'a quarter']] as const).find(([f]) => Math.abs(part - f) < 0.02);
  if (!near) return `${Math.round(part * 100)}%`;
  return Math.abs(part - near[0]) < 0.0005 ? near[1] : `about ${near[1]}`;
}
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Rows of a chart that adds up: this many, the rest together. One that does not add up can't be put together. */
const ROWS = 6;
const ROWS_ALONE = 10;

/**
 * A chart in words. `cells` are as typed and `values` as worked out; `show` writes a cell as the sheet does. A share is
 * only spoken of where the sheet itself adds the column up (a price for one can't be), and a rise only over time.
 */
export function chartSays(chart: Pick<SheetChart, 'range' | 'kind' | 'title'>, cells: Grid, values: Grid, show: (r: number, c: number) => string, formats: Readonly<Record<number, NumberFormat>>): ChartSays | null {
  const g = parseRange(chart.range);
  const drawn = g && chartData(chart.range, values);
  if (!g || !drawn) return null;
  const { categories, series } = drawn;
  const by = (values[g.r0]?.[g.c0] ?? '').trim();
  const about = chart.title || `${series.length > 2 ? `${series.length} columns` : series.map((s) => s.name).join(' and ')}${by ? ` by ${by}` : ''}`;
  const time = inTime(categories);
  const text = (i: number, s: number) => show(g.r0 + 1 + i, g.c0 + 1 + s);
  const named = categories.every((n) => n.trim() !== '');
  const got = series.map((s) => s.values.map((v, i) => ({ v, i })).filter((x): x is { v: number; i: number } => x.v !== null));
  const first = series[0]!;
  const nums = got[0]!;

  // The sheet adds this column up: a sum in it that comes to what is drawn.
  const total = nums.reduce((a, x) => a + x.v, 0);
  const col = g.c0 + 1;
  const adds = series.length === 1 && total > 0 && nums.every((x) => x.v >= 0) && cells.some((row, r) => (r < g.r0 || r > g.r1) && /^=\s*(SUM|SUBTOTAL)\(/i.test(row[col] ?? '') && Math.abs((numberIn(values[r]?.[col] ?? '') ?? NaN) - total) <= Math.abs(total) * 1e-6);

  let bars: ChartBar[] | null = null;
  if (chart.kind === 'bar' && series.length === 1 && named && nums.every((x) => x.v >= 0) && total > 0) {
    const all = nums.map((x) => ({ name: categories[x.i]!, value: x.v, text: text(x.i, 0) }));
    if (all.length <= (adds ? ROWS : ROWS_ALONE)) bars = all;
    else if (adds) {
      const order = [...all].sort((a, b) => b.value - a.value);
      const rest = order.slice(ROWS - 1).reduce((a, x) => a + x.value, 0);
      const sign = /^[$€£¥]/.exec(order[0]!.text)?.[0] ?? '';
      bars = [...order.slice(0, ROWS - 1), { name: 'Everything else', value: rest, text: formats[col] && formats[col] !== 'auto' ? formatted(String(rest), formats[col]) : `${sign}${statNumber(rest)}` }];
    }
  }

  const says = ((): string | null => {
    if (!named) return null;
    if (series.length === 1) {
      if (nums.length < 2) return null;
      const top = Math.max(...nums.map((x) => x.v));
      const most = nums.filter((x) => x.v === top);
      if (time) {
        const a = nums[0]!, b = nums[nums.length - 1]!;
        const [from, to] = [categories[a.i]!, categories[b.i]!];
        if (nums.every((x) => x.v === a.v)) return `${first.name} stayed at ${text(a.i, 0)}, ${from} to ${to}`;
        if (a.v === b.v) return `${first.name} is ${text(a.i, 0)} in ${from} and again in ${to}`;
        return `${first.name} ${b.v > a.v ? 'rose' : 'fell'} from ${text(a.i, 0)} to ${text(b.i, 0)}, ${from} to ${to}`;
      }
      if (most.length === nums.length) return `${first.name} is ${text(most[0]!.i, 0)} for each`;
      if (adds && most.length === 1) return `${upper(shareWords(top / total))} of ${first.name} is ${categories[most[0]!.i]}`;
      if (most.length > 2) return `${most.length} share the highest ${first.name}, ${text(most[0]!.i, 0)}`;
      return `Highest ${first.name}: ${most.map((x) => categories[x.i]).join(' and ')}, ${text(most[0]!.i, 0)}`;
    }
    if (series.length === 2 && got[0]!.length && got[1]!.length) {
      const [p, q] = [got[0]!.map((x) => x.v), got[1]!.map((x) => x.v)];
      // Two columns of the same kind of thing: how many and how much (Qty beside Cost) are not told apart by size.
      if (Math.max(...p) >= Math.min(...q) && Math.max(...q) >= Math.min(...p)) {
        const both = categories.map((_, i) => [first.values[i], series[1]!.values[i]] as const).filter((x): x is readonly [number, number] => typeof x[0] === 'number' && typeof x[1] === 'number');
        const up = both.filter(([a, b]) => a > b).length, down = both.filter(([a, b]) => b > a).length;
        if (both.length > 1 && up === 0 && down === 0) return `${first.name} and ${series[1]!.name} are the same throughout`;
        if (up !== down) return `${up > down ? first.name : series[1]!.name} is higher than ${up > down ? series[1]!.name : first.name} in ${Math.max(up, down)} of ${both.length}`;
      }
    }
    const every = got.flatMap((s, i) => s.map((x) => ({ ...x, s: i })));
    const top = Math.max(...every.map((x) => x.v));
    const most = every.filter((x) => x.v === top);
    return most.length === 1 && every.length > 1 ? `Highest: ${series[most[0]!.s]!.name}, ${categories[most[0]!.i]}, ${text(most[0]!.i, most[0]!.s)}` : null;
  })();
  return { says, about, bars };
}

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
