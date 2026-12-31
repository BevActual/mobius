import type { DbCell } from '@mobius/shared';
import { chartNumber } from '../../../ui/Chart';
import type { NbChart, NbTable } from '../code-notebook';

/**
 * Two charts a scientist needs that a chart of names and columns can't give: points where both sides are numbers, with
 * error bars and a line fitted through them, and a map of many cases tried at once. The shapes are worked out here once,
 * and drawn by the app (NotebookPlot.tsx) and on an exported page (notebook-export.ts) alike.
 */

export type FitKind = 'line' | 'zero' | 'power' | 'exp';
export const FITS: Record<FitKind, { name: string; says: string; letters: readonly string[] }> = {
  line: { name: 'Straight line', says: 'y = a + b x', letters: ['a', 'b'] },
  zero: { name: 'Line through zero', says: 'y = b x', letters: ['b'] },
  power: { name: 'Power', says: 'y = a xᵇ', letters: ['a', 'b'] },
  exp: { name: 'Growth or decay', says: 'y = a eᵇˣ', letters: ['a', 'b'] },
};
export interface Point { x: number; y: number; err: number | null }
export interface Fit { kind: FitKind; values: readonly number[]; /** How far off each may be: one standard error. */ off: readonly number[]; at: (x: number) => number }

const FORMS: Record<FitKind, { at: (p: readonly number[], x: number) => number; slopes: (p: readonly number[], x: number) => number[] }> = {
  line: { at: ([a, b], x) => a! + b! * x, slopes: (_, x) => [1, x] },
  zero: { at: ([b], x) => b! * x, slopes: (_, x) => [x] },
  power: { at: ([a, b], x) => a! * x ** b!, slopes: ([a, b], x) => [x ** b!, x > 0 ? a! * x ** b! * Math.log(x) : 0] },
  exp: { at: ([a, b], x) => a! * Math.exp(b! * x), slopes: ([a, b], x) => [Math.exp(b! * x), a! * x * Math.exp(b! * x)] },
};
/** The inverse of a 1 by 1 or 2 by 2 table; null when there is none. */
function inverse(m: readonly (readonly number[])[]): number[][] | null {
  if (m.length === 1) return m[0]![0]! > 0 ? [[1 / m[0]![0]!]] : null;
  const [a, b, c, d] = [m[0]![0]!, m[0]![1]!, m[1]![0]!, m[1]![1]!], det = a * d - b * c;
  return Math.abs(det) > 1e-12 * Math.max(1e-300, Math.abs(a * d)) ? [[d / det, -b / det], [-c / det, a / det]] : null;
}

/**
 * The curve closest to the points, by least squares, each point counting by its error bar when every one has one. The
 * errors given are then taken as they are; without them, how far the points lie from the curve says how sure it is.
 * Null when there are too few points, or none such fits.
 */
export function fitOf(points: readonly Point[], kind: FitKind): Fit | null {
  const n = FITS[kind].letters.length, form = FORMS[kind];
  if (points.length <= n || new Set(points.map((p) => p.x)).size < n) return null;
  if (kind === 'power' && points.some((p) => p.x <= 0)) return null;
  const known = points.every((p) => p.err !== null && p.err > 0), weight = (p: Point) => (known ? 1 / p.err! ** 2 : 1);
  let at: number[] = kind === 'zero' ? [0] : [0, 0];
  if (kind === 'power' || kind === 'exp') {
    // Its logarithm is a straight line, which is close enough to start from.
    const sign = points[0]!.y < 0 ? -1 : 1;
    if (points.some((p) => p.y * sign <= 0)) return null;
    const start = fitOf(points.map((p) => ({ x: kind === 'power' ? Math.log(p.x) : p.x, y: Math.log(p.y * sign), err: null })), 'line');
    if (!start) return null;
    at = [sign * Math.exp(start.values[0]!), start.values[1]!];
  }
  const miss = (p: readonly number[]) => points.reduce((s, q) => s + weight(q) * (q.y - form.at(p, q.x)) ** 2, 0);
  let spread: number[][] | null = null;
  for (let round = 0; round < 50; round += 1) {
    const m = Array.from({ length: n }, () => Array<number>(n).fill(0)), v = Array<number>(n).fill(0);
    for (const p of points) {
      const s = form.slopes(at, p.x), r = p.y - form.at(at, p.x), w = weight(p);
      for (let i = 0; i < n; i += 1) { v[i]! += w * s[i]! * r; for (let j = 0; j < n; j += 1) m[i]![j]! += w * s[i]! * s[j]!; }
    }
    spread = inverse(m);
    if (!spread) return null;
    const by = spread.map((row) => row.reduce((s, x, j) => s + x * v[j]!, 0));
    let share = 1;
    while (share > 1e-4 && !(miss(at.map((a, i) => a + share * by[i]!)) <= miss(at) * (1 + 1e-12))) share /= 2;
    at = at.map((a, i) => a + share * by[i]!);
    if (by.every((d, i) => Math.abs(d) <= 1e-12 * (1 + Math.abs(at[i]!)))) break;
  }
  if (!spread || at.some((a) => !Number.isFinite(a))) return null;
  const scale = known ? 1 : miss(at) / (points.length - n), done = at;
  return { kind, values: done, off: spread.map((row, i) => Math.sqrt(Math.max(0, row[i]! * scale))), at: (x) => form.at(done, x) };
}
/** `4.03 ± 0.02`: the error to two figures when it starts with a 1, else one, and the value to the same place. */
export function withOff(v: number, off: number): string {
  if (!(off > 0) || !Number.isFinite(off)) return String(Number(v.toPrecision(5))).replace('-', '−');
  const big = Math.floor(Math.log10(off)), figures = off / 10 ** big < 1.95 ? 1 : 0, places = Math.max(0, figures - big);
  if (Math.abs(v) >= 1e6 || places > 8) return `${v.toPrecision(4)} ± ${off.toPrecision(2)}`.replaceAll('-', '−');
  return `${v.toFixed(places)} ± ${off.toFixed(places)}`.replace('-', '−');
}

const number = (v: DbCell | undefined): number | null => (v === null || v === undefined || (typeof v === 'string' && !v.trim()) || !Number.isFinite(Number(v)) ? null : Number(v));
export const errColumn = (columns: readonly string[]): string | undefined => columns.find((c) => /^(±|\+\/-|err(or)?|sd|se|sem|std|sigma|uncertainty|off by)$|[_ (±](err(or)?|sd|se|sem|std|uncertainty|±)\)?$/i.test(c.trim()));
/** A table's rows as points, a list for each number column drawn. */
export function pointsOf(t: Pick<NbTable, 'columns' | 'rows'>, chart: NbChart): { name: string; points: Point[] }[] {
  const x = t.columns.indexOf(chart.x), e = chart.err ? t.columns.indexOf(chart.err) : -1;
  return chart.y.flatMap((name) => {
    const y = t.columns.indexOf(name);
    if (x < 0 || y < 0) return [];
    return [{ name, points: t.rows.flatMap((r) => { const px = number(r[x]), py = number(r[y]); return px === null || py === null ? [] : [{ x: px, y: py, err: e < 0 ? null : Math.abs(number(r[e]) ?? 0) || null }]; }) }];
  });
}
/** A table's rows as a map: a value for every pair of two columns. Null when it is not one. */
export interface Cases { across: DbCell[]; down: DbCell[]; at: (number | null)[][]; lo: number; hi: number }
export function casesOf(t: Pick<NbTable, 'columns' | 'rows'>, chart: Pick<NbChart, 'x' | 'y' | 'of'>): Cases | null {
  const [x, y, v] = [chart.x, chart.y[0], chart.of].map((c) => (c === undefined ? -1 : t.columns.indexOf(c))) as [number, number, number];
  if (x < 0 || y < 0 || v < 0 || x === y || v === x || v === y) return null;
  const kinds = (i: number) => { const all = [...new Set(t.rows.map((r) => r[i] ?? null))]; return all.every((c) => number(c) !== null) ? all.sort((a, b) => Number(a) - Number(b)) : all; };
  const across = kinds(x), down = kinds(y);
  if (across.length < 2 || down.length < 2 || across.length > 60 || down.length > 60) return null;
  const at = down.map(() => across.map((): number | null => null));
  for (const r of t.rows) {
    const i = across.indexOf(r[x] ?? null), j = down.indexOf(r[y] ?? null);
    // A pair that comes twice is a list of measurements, not a map of cases.
    if (at[j]![i] !== null) return null;
    at[j]![i] = number(r[v]);
  }
  const all = at.flat().filter((c): c is number => c !== null);
  return all.length < 4 ? null : { across, down, at, lo: Math.min(...all), hi: Math.max(...all) };
}
/** The map a table would make: its first two columns that pair up, and the last number column. */
export function guessCases(t: Pick<NbTable, 'columns' | 'rows'>): NbChart | null {
  const of = [...t.columns].reverse().find((_, k) => t.rows.length > 0 && t.rows.every((r) => { const c = r[t.columns.length - 1 - k]; return c === null || number(c) !== null; }));
  const rest = t.columns.filter((c) => c !== of);
  if (!of || rest.length < 2) return null;
  const chart: NbChart = { kind: 'map', x: rest[0]!, y: [rest[1]!], of };
  return casesOf(t, chart) ? chart : null;
}

export type Shape =
  | { is: 'line'; as: 'grid' | 'zero' | 'err'; x1: number; y1: number; x2: number; y2: number; series?: number }
  | { is: 'dot'; x: number; y: number; series: number }
  | { is: 'path'; d: string; series: number }
  | { is: 'cell'; x: number; y: number; w: number; h: number; /** How strong its color is, 0 to 1; below zero, the other color. */ share: number }
  | { is: 'text'; as: 'tick' | 'name'; x: number; y: number; text: string; anchor: 'start' | 'middle' | 'end' };
export interface Plot { shapes: Shape[]; width: number; height: number; /** What a pointer finds: a point or a case. */ spots: { x: number; y: number; w?: number; h?: number; rows: [string, string][] }[] }

/** Round ticks around the values: they need not begin at zero. */
export function ticksAround(min: number, max: number, count: number): number[] {
  if (min === max) { const by = Math.abs(min) || 1; return [min - by, min, min + by]; }
  const raw = (max - min) / count, pow = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw * (1 - 1e-9))!;
  const out: number[] = [];
  for (let k = Math.floor(min / step + 1e-9); k * step < max + step * (1 - 1e-9); k += 1) out.push(Number((k * step).toPrecision(12)));
  return out;
}
/** An axis figure with the decimals its ticks need. */
const tick = (v: number, all: readonly number[]): string => {
  const step = Math.abs((all[1] ?? 1) - (all[0] ?? 0));
  return step < 0.01 || Math.abs(v) >= 1e4 ? (Math.abs(v) >= 1e4 ? chartNumber(v) : String(Number(v.toPrecision(4))).replace('-', '−')) : v.toLocaleString('en-US', { maximumFractionDigits: 3 }).replace('-', '−');
};
export const plain = (v: number): string => (v !== 0 && (Math.abs(v) >= 1e7 || Math.abs(v) < 1e-4) ? v.toExponential(3) : Number(v.toPrecision(5)).toLocaleString('en-US', { maximumFractionDigits: 10 })).replace('-', '−');
const LETTER = 6.5, TOP = 10, FOOT = 40;

export function pointsPlot(series: readonly { name: string; points: readonly Point[] }[], fits: readonly (Fit | null)[], names: { x: string; y: string }, width: number, height: number): Plot | null {
  const all = series.flatMap((s) => s.points);
  if (!all.length) return null;
  const xs = ticksAround(Math.min(...all.map((p) => p.x)), Math.max(...all.map((p) => p.x)), Math.max(3, Math.min(8, Math.floor(width / 110))));
  // Close to zero, zero is worth showing; far from it, it only squeezes the points together.
  const lows = all.map((p) => p.y - (p.err ?? 0)), highs = all.map((p) => p.y + (p.err ?? 0)), low = Math.min(...lows), high = Math.max(...highs);
  const ys = ticksAround(low > 0 && low < (high - low) * 0.5 ? 0 : low, high < 0 && -high < (high - low) * 0.5 ? 0 : high, 5);
  const words = ys.map((v) => tick(v, ys)), left = Math.max(...words.map((w) => w.length)) * LETTER + 14, right = width - 12, bottom = height - FOOT;
  const [x0, x1, y0, y1] = [xs[0]!, xs.at(-1)!, ys[0]!, ys.at(-1)!];
  const X = (v: number) => left + ((v - x0) / (x1 - x0)) * (right - left), Y = (v: number) => bottom - ((v - y0) / (y1 - y0)) * (bottom - TOP - 14);
  const shapes: Shape[] = [{ is: 'text', as: 'name', x: 0, y: TOP, text: names.y, anchor: 'start' }, { is: 'text', as: 'name', x: right, y: height - 4, text: names.x, anchor: 'end' }];
  ys.forEach((v, i) => shapes.push({ is: 'line', as: v === 0 ? 'zero' : 'grid', x1: left, x2: right, y1: Y(v), y2: Y(v) }, { is: 'text', as: 'tick', x: left - 8, y: Y(v) + 4, text: words[i]!, anchor: 'end' }));
  xs.forEach((v) => shapes.push({ is: 'text', as: 'tick', x: X(v), y: bottom + 18, text: tick(v, xs), anchor: 'middle' }));
  const spots: Plot['spots'] = [];
  series.forEach((s, k) => {
    const f = fits[k];
    if (f) {
      const d: string[] = []; let pen = false;
      for (let i = 0; i <= 120; i += 1) { const v = x0 + ((x1 - x0) * i) / 120, h = f.at(v), on = Number.isFinite(h) && h >= y0 - 1e-9 && h <= y1 + 1e-9; if (on) d.push(`${pen ? 'L' : 'M'}${X(v).toFixed(1)} ${Y(h).toFixed(1)}`); pen = on; }
      if (d.length > 1) shapes.push({ is: 'path', d: d.join(' '), series: k });
    }
    for (const p of s.points) if (p.err) { const [px, a, b] = [X(p.x), Y(p.y - p.err), Y(p.y + p.err)]; shapes.push({ is: 'line', as: 'err', series: k, x1: px, x2: px, y1: a, y2: b }, { is: 'line', as: 'err', series: k, x1: px - 4, x2: px + 4, y1: a, y2: a }, { is: 'line', as: 'err', series: k, x1: px - 4, x2: px + 4, y1: b, y2: b }); }
    for (const p of s.points) { shapes.push({ is: 'dot', x: X(p.x), y: Y(p.y), series: k }); spots.push({ x: X(p.x), y: Y(p.y), rows: [[names.x, plain(p.x)], [s.name, `${plain(p.y)}${p.err ? ` ± ${plain(p.err)}` : ''}`]] }); }
  });
  return { shapes, width, height, spots };
}

export function casesPlot(c: Cases, names: { x: string; y: string; of: string }, width: number): Plot {
  const words = (v: DbCell) => (number(v) !== null ? plain(Number(v)) : String(v ?? ''));
  const side = c.down.map(words), left = Math.min(width * 0.3, Math.max(...side.map((w) => w.length)) * LETTER + 14), most = Math.floor((left - 14) / LETTER) + 1;
  const w = Math.min(72, (width - left) / c.across.length), h = Math.max(14, Math.min(34, w, 420 / c.down.length)), top = TOP + 16, bottom = top + h * c.down.length, height = bottom + FOOT;
  const shapes: Shape[] = [{ is: 'text', as: 'name', x: 0, y: TOP, text: names.y, anchor: 'start' }, { is: 'text', as: 'name', x: left + w * c.across.length, y: height - 4, text: names.x, anchor: 'end' }], spots: Plot['spots'] = [];
  // The largest at the top, as on any axis.
  const rows = c.down.every((d) => number(d) !== null) ? c.down.map((_, j) => c.down.length - 1 - j) : c.down.map((_, j) => j);
  const both = c.lo < 0 && c.hi > 0, far = Math.max(Math.abs(c.lo), Math.abs(c.hi)) || 1, share = (v: number) => (both ? v / far : c.hi === c.lo ? 0.5 : (v - c.lo) / (c.hi - c.lo));
  rows.forEach((j, r) => {
    const y = top + r * h;
    if (h >= 14) shapes.push({ is: 'text', as: 'tick', x: left - 8, y: y + h / 2 + 4, text: side[j]!.length > most ? `${side[j]!.slice(0, most - 1)}…` : side[j]!, anchor: 'end' });
    c.across.forEach((a, i) => {
      const v = c.at[j]![i];
      if (v === null || v === undefined) return;
      shapes.push({ is: 'cell', x: left + i * w, y, w: w - 2, h: h - 2, share: share(v) });
      spots.push({ x: left + i * w, y, w, h, rows: [[names.x, words(a)], [names.y, side[j]!], [names.of, plain(v)]] });
    });
  });
  const longest = Math.max(...c.across.map((a) => words(a).length)) * LETTER + 8, every = Math.max(1, Math.ceil(longest / w));
  c.across.forEach((a, i) => { if (i % every === 0) shapes.push({ is: 'text', as: 'tick', x: left + (i + 0.5) * w - 1, y: bottom + 16, text: words(a), anchor: 'middle' }); });
  return { shapes, width, height, spots };
}
/** What stands out of a map without looking hard: a column that makes no difference to it. */
export function casesSay(c: Cases, names: { x: string; y: string; of: string }): string | null {
  const span = c.hi - c.lo;
  if (!(span > 0) || c.at.some((r) => r.some((v) => v === null))) return null;
  const same = (lines: (number | null)[][]) => Math.max(...lines.map((l) => { const v = l as number[]; return Math.max(...v) - Math.min(...v); })) < span * 0.01;
  if (same(c.across.map((_, i) => c.at.map((r) => r[i]!)))) return `${names.y} makes no difference to ${names.of} here. Only ${names.x} does.`;
  if (same(c.at)) return `${names.x} makes no difference to ${names.of} here. Only ${names.y} does.`;
  return null;
}
