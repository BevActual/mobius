/** The lines Investing draws: a price or what is held through time, large with what it needs to be read, or small in a row. */
import { useMemo, useState } from 'react';
import { roundLines, type Point, type Range } from './invest';

const W = 1000, H = 100;
/** More points than this are not seen apart. */
const MOST = 700;
const said = (t: number, how: Intl.DateTimeFormatOptions, utc: boolean) => new Date(t).toLocaleString('en-US', { ...how, ...(utc ? { timeZone: 'UTC' } : {}) });
/** Prices of whole days are for the exchange's day; within a day they are said in the person's own time. */
function pointed(t: number, range: Range, end: boolean): string {
  if (end) return 'Now';
  if (range === '1D') return said(t, { hour: 'numeric', minute: '2-digit' }, false);
  if (range === '1W') return said(t, { weekday: 'short', hour: 'numeric', minute: '2-digit' }, false);
  return said(t, { month: 'short', day: 'numeric', ...(range === '1M' ? {} : { year: 'numeric' }) }, true);
}
const along = (t: number, range: Range) => range === '1D' ? said(t, { hour: 'numeric' }, false) : range === '1W' ? said(t, { weekday: 'short' }, false) : range === '1M' ? said(t, { month: 'short', day: 'numeric' }, true) : range === 'All' ? said(t, { year: 'numeric' }, true) : said(t, { month: 'short' }, true);

function thin(points: readonly Point[]): Point[] {
  if (points.length <= MOST) return [...points];
  const step = (points.length - 1) / (MOST - 1);
  return Array.from({ length: MOST }, (_, i) => points[Math.round(i * step)]!);
}

export interface Mark { t: number; label: string }
export function InvestLine({ name, points: all, range, format, full, across, marks = [], between, live }: {
  /** What it is, for a screen reader. */
  name: string; points: readonly Point[]; range: Range; format: (v: number) => string;
  /** With its scale, volume and dates: one company's chart. */
  full?: boolean;
  /** A dotted line at a price, with its words. */
  across?: { v: number; label: string } | null;
  marks?: readonly Mark[];
  /** A scale of its own, whatever the line does: chances go from 0 to 100. */
  between?: readonly [number, number];
  /** Whether the last point is the price now. */
  live?: boolean;
}) {
  const [at, setAt] = useState<number | null>(null);
  const points = useMemo(() => thin(all), [all]);
  const last = points.length - 1;
  if (last < 1) return null;
  const values = points.map((p) => p.v), bottom = Math.min(...values), peak = Math.max(...values);
  // A price far from everything shown would press the line flat: then it is left out.
  const near = across && Math.max(peak, across.v) - Math.min(bottom, across.v) <= (peak - bottom) * 2.5 ? across : null;
  const least = Math.min(bottom, near?.v ?? bottom), most = Math.max(peak, near?.v ?? peak), room = (most - least || Math.abs(most) * 0.02 || 1) * 0.06;
  const low = between?.[0] ?? least - room, high = between?.[1] ?? most + room;
  const x = (i: number) => (i / last) * W, y = (v: number) => H - ((v - low) / (high - low)) * H;
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.v).toFixed(2)}`).join('');
  const end = Math.min(at ?? last, last), here = points[end]!;
  const busiest = Math.max(1, ...points.map((p) => p.volume ?? 0)), bars = full && points.some((p) => p.volume);
  // The first point of each hour, day or month, thinned so their names stand apart.
  const by = range === 'All' && points[last]!.t - points[0]!.t < 500 * 86_400_000 ? '1Y' : range;
  const turns = points.flatMap((p, i) => (i > 0 && along(p.t, by) !== along(points[i - 1]!.t, by) ? [i] : []));
  const every = Math.ceil(turns.length / 7), dates = turns.filter((_, i) => i % every === 0).filter((i) => i > last * 0.03 && i < last * 0.94);
  // A mark stands on the last point of its day or before it.
  const placed = marks.flatMap((m) => { if (m.t < points[0]!.t - 86_400_000) return []; let i = points.findLastIndex((p) => p.t <= m.t); if (i < 0) i = 0; return [{ ...m, i }]; });
  const start = points[0]!, done = points[last]!;
  return (
    <div className="invest-line" data-full={full || undefined} data-bare={!bars || undefined} role="img" aria-label={`${name}: ${format(start.v)} on ${pointed(start.t, range, false)}, ${format(done.v)} ${live ? 'now' : `on ${pointed(done.t, range, false)}`}`}>
      <div className="invest-plot" onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(last, Math.round(((e.clientX - r.left) / r.width) * last)))); }} onPointerLeave={() => setAt(null)}>
        {full && roundLines(low, high, between ? 4 : 3).map((v) => <span key={v} className="invest-grid" style={{ top: `${y(v)}%` }}><small>{format(v).replace(/\.00$/, '')}</small></span>)}
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <path data-area d={`${line}L${W} ${H}L0 ${H}Z`} />
          <path data-line d={line} />
        </svg>
        {near && <span className="invest-across" data-under={y(near.v) < 12 || undefined} style={{ top: `${y(near.v)}%` }}><small>{near.label}</small></span>}
        {placed.map((m, n) => { const p = points[m.i]!; return <span key={n} className="invest-mark" data-end={m.i > last * 0.9 || undefined} data-start={m.i < last * 0.1 || undefined} data-up={y(p.v) > 78 || undefined} style={{ left: `${(x(m.i) / W) * 100}%`, top: `${y(p.v)}%` }}><small>{m.label}</small></span>; })}
        {at !== null && <span className="invest-at" style={{ left: `${(x(end) / W) * 100}%` }} />}
        <i style={{ left: `${(x(end) / W) * 100}%`, top: `${y(here.v)}%` }} />
        {at !== null && <b data-end={end > last * 0.85 || undefined} data-start={end < last * 0.15 || undefined} style={{ left: `${(x(end) / W) * 100}%`, top: `${y(here.v)}%` }}>{pointed(here.t, range, !!live && end === last)} · {format(here.v)}</b>}
      </div>
      {bars && <svg className="invest-volume" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">{points.map((p, i) => (p.volume ? <rect key={i} x={(i / points.length) * W} width={(W / points.length) * 0.7} y={H - (p.volume / busiest) * H} height={(p.volume / busiest) * H} /> : null))}</svg>}
      {full && <p className="invest-dates">{dates.map((i) => <small key={i} style={{ left: `${(i / last) * 100}%` }}>{along(points[i]!.t, by)}</small>)}</p>}
    </div>
  );
}

/** The last month, small: only whether it went up or down, and how. */
export function Spark({ values, plain }: { values: readonly number[]; /** Neither good nor bad. */ plain?: boolean }) {
  if (values.length < 2) return <span className="invest-spark" />;
  const low = Math.min(...values), high = Math.max(...values), last = values.length - 1;
  return (
    <svg className="invest-spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true" data-plain={plain || undefined} data-down={(!plain && values[last]! < values[0]!) || undefined}>
      <path d={values.map((v, i) => `${i ? 'L' : 'M'}${((i / last) * 100).toFixed(1)} ${(22 - ((v - low) / (high - low || 1)) * 20).toFixed(1)}`).join('')} />
    </svg>
  );
}
