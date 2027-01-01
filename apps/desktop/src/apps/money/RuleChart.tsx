/** Two lines on one scale: what a rule's money was worth, and the same money in a fund. The years kept apart are shaded. */
import { useMemo, useState } from 'react';
import { roundLines } from './invest';

const W = 1000, H = 100;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function RuleChart({ line, apart, format, small, name }: { line: readonly (readonly [string, number, number])[]; /** The first day of the years kept apart. */ apart?: string | undefined; format: (v: number) => string; small?: boolean; name: string }) {
  const [at, setAt] = useState<number | null>(null);
  const last = line.length - 1;
  const { low, high, paths } = useMemo(() => {
    const all = line.flatMap((l) => [l[1], l[2]]), least = Math.min(...all), most = Math.max(...all), room = (most - least || Math.abs(most) * 0.02 || 1) * 0.07;
    const lo = least - room, hi = most + room;
    const draw = (k: 1 | 2) => line.map((l, i) => `${i ? 'L' : 'M'}${((i / (line.length - 1)) * W).toFixed(1)} ${(H - ((l[k] - lo) / (hi - lo)) * H).toFixed(2)}`).join('');
    return { low: lo, high: hi, paths: { rule: draw(1), fund: draw(2) } };
  }, [line]);
  if (last < 1) return null;
  const y = (v: number) => 100 - ((v - low) / (high - low)) * 100, end = Math.min(at ?? last, last), here = line[end]!, left = (end / last) * 100;
  const cut = apart ? line.findIndex((l) => l[0] >= apart) : -1;
  const turns = line.flatMap((l, i) => (i > 0 && l[0].slice(0, 4) !== line[i - 1]![0].slice(0, 4) ? [i] : [])), every = Math.ceil(turns.length / 8), years = turns.filter((_, i) => i % every === 0).filter((i) => i > last * 0.03 && i < last * 0.96);
  const first = line[0]!, done = line[last]!;
  return (
    <div className="rule-chart" data-small={small || undefined} role="img" aria-label={`${name}: from ${format(first[1])} on ${day(first[0])} to ${format(done[1])}. The fund came to ${format(done[2])}.`}>
      <div className="invest-plot" onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(last, Math.round(((e.clientX - r.left) / r.width) * last)))); }} onPointerLeave={() => setAt(null)}>
        {cut > 0 && <span className="rule-apart" style={{ left: `${(cut / last) * 100}%` }}><small>The last three years</small></span>}
        {!small && roundLines(low, high, 4).map((v) => <span key={v} className="invest-grid" style={{ top: `${y(v)}%` }}><small>{format(v)}</small></span>)}
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true"><path data-fund d={paths.fund} /><path data-rule d={paths.rule} /></svg>
        {at !== null && <span className="invest-at" style={{ left: `${left}%` }} />}
        <i data-fund style={{ left: `${left}%`, top: `${y(here[2])}%` }} /><i style={{ left: `${left}%`, top: `${y(here[1])}%` }} />
        {at !== null && <b data-end={end > last * 0.8 || undefined} data-start={end < last * 0.2 || undefined} style={{ left: `${left}%`, top: `${Math.min(y(here[1]), y(here[2]))}%` }}>{day(here[0])} · rule {format(here[1])} · fund {format(here[2])}</b>}
      </div>
      {!small && <p className="invest-dates">{years.map((i) => <small key={i} style={{ left: `${(i / last) * 100}%` }}>{line[i]![0].slice(0, 4)}</small>)}</p>}
    </div>
  );
}
