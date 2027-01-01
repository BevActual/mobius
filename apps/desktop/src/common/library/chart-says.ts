import type { SheetChart } from '@mobius/shared';
import { chartData, numberIn, parseRange } from './sheet-cells';
import { formatted, statNumber, type NumberFormat } from './sheet-shown';
import { whenIn } from './sheet-when';

/* What a sheet's chart says in words and how it is drawn, for its card in Sheets and its picture in a document. */
type Grid = readonly (readonly string[])[];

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
/** What a PivotTable calls the rows with nothing in the column it goes by. */
export const NOTHING_IN_IT = '(empty)';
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
      if (adds && most.length === 1) {
        // A count is of the rows themselves: "Half are Tasks", not "Half of Count is Tasks".
        const share = upper(shareWords(top / total)), name = categories[most[0]!.i]!, none = name === NOTHING_IN_IT && by !== '';
        if (first.name.toLowerCase() === 'count') return `${share} ${none ? `have no ${by}` : `are ${name}`}`;
        return `${share} of ${first.name} ${none ? `has no ${by}` : `is ${name}`}`;
      }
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
