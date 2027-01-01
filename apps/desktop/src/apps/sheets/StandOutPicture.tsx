import { useId, type ReactNode } from 'react';
import { ticksAround } from '../../ui';
import { serialDate } from './sheets-view';
import { findSay, plainName, type Column, type Find } from './sheets-standout';

const W = 340, RIGHT = W - 10, LETTER = 6.2;
/** At most this many rows are drawn: more is a smear. */
const DRAWN = 400;

const spread = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
/** The figures of an axis, no closer together than their words are wide. */
function axis(c: Column, values: readonly number[], room: number): { v: number; say: string }[] {
  const lo = Math.min(...values), hi = Math.max(...values);
  const say = (v: number) => (c.when ? serialDate(v) : v.toLocaleString('en-US', { maximumFractionDigits: 6 }).replace('-', '−'));
  for (let n = 5; n > 1; n--) { const t = ticksAround(lo, hi, n).map((v) => ({ v, say: say(v) })); if (t.length * (Math.max(...t.map((x) => x.say.length)) * LETTER + 14) <= room) return t; }
  const all = ticksAround(lo, hi, 2);
  return [all[0]!, all.at(-1)!].map((v) => ({ v, say: say(v) }));
}
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A find as a small picture: dots for each row, or shares when both columns are names. The rows it was checked in are the strong ones. */
export function StandOutPicture({ find }: { find: Find }) {
  const title = useId(), { a, b, claim } = find;
  const some = find.rows.length > DRAWN ? find.rows.filter((_, i) => Math.floor((i * DRAWN) / find.rows.length) !== Math.floor(((i - 1) * DRAWN) / find.rows.length)) : find.rows;
  const y = (r: { row: number }) => b.values[r.row]!, x = (r: { row: number }) => a.values[r.row]!;
  const dots = (at: (r: { row: number }) => [number, number]): ReactNode => [...some].sort((p, q) => Number(p.kept) - Number(q.kept)).map((r) => { const [cx, cy] = at(r); return <circle key={r.row} className="stand-out-dot" data-kept={r.kept || undefined} cx={cx} cy={cy} r={3.5} />; });
  let height = 0, inside: ReactNode;

  if (claim.is === 'along') {
    height = 230;
    const ys = axis(b, some.map(y), Infinity), left = Math.min(110, Math.max(...ys.map((t) => t.say.length)) * LETTER + 12), xs = axis(a, some.map(x), RIGHT - left);
    const X = (v: number) => left + ((v - xs[0]!.v) / (xs.at(-1)!.v - xs[0]!.v)) * (RIGHT - left - 6), Y = (v: number) => 190 - ((v - ys[0]!.v) / (ys.at(-1)!.v - ys[0]!.v)) * 162;
    inside = <>
      <text className="ui-chart-cat" x={0} y={11}>{cut(b.name, 50)}</text>
      {ys.map((t) => <g key={t.v}><line className="ui-chart-grid" x1={left} x2={RIGHT} y1={Y(t.v)} y2={Y(t.v)} /><text className="ui-chart-tick" x={left - 8} y={Y(t.v)} dy="0.32em" textAnchor="end">{t.say}</text></g>)}
      {xs.map((t) => <text key={t.v} className="ui-chart-tick" x={X(t.v)} y={208} textAnchor="middle">{t.say}</text>)}
      <text className="ui-chart-cat" x={RIGHT} y={226} textAnchor="end">{cut(a.name, 50)}</text>
      {dots((r) => [X(x(r)), Y(y(r))])}
    </>;
  } else {
    const groups = a.names!.flatMap((_, g) => (find.rows.some((r) => x(r) === g) ? [g] : []));
    const left = Math.min(120, Math.max(...groups.map((g) => a.names![g]!.length)) * 7 + 12), row = 36, foot = groups.length * row + 8;
    height = foot + 36;
    const name = (g: number, i: number) => <text key={g} className="ui-chart-cat" x={0} y={i * row + 22} data-on={(claim.is === 'apart' ? g === claim.high || g === claim.low : g === claim.where) || undefined}>{cut(a.names![g]!, 16)}</text>;
    if (claim.is === 'apart') {
      const xs = axis(b, some.map(y), RIGHT - left), X = (v: number) => left + 6 + ((v - xs[0]!.v) / (xs.at(-1)!.v - xs[0]!.v)) * (RIGHT - left - 18);
      inside = <>
        {xs.map((t) => <g key={t.v}><line className="ui-chart-grid" x1={X(t.v)} x2={X(t.v)} y1={2} y2={foot} /><text className="ui-chart-tick" x={X(t.v)} y={foot + 15} textAnchor="middle">{t.say}</text></g>)}
        <text className="ui-chart-cat" x={RIGHT} y={foot + 32} textAnchor="end">{cut(b.name, 50)}</text>
        {groups.map(name)}
        {dots((r) => [X(y(r)), groups.indexOf(x(r)) * row + 9 + spread(r.row) * 18])}
      </>;
    } else {
      // Where both are names: how often it is so in each group, in every row.
      const share = (g: number) => { const of = find.rows.filter((r) => x(r) === g); return of.filter((r) => y(r) === claim.more).length / of.length; };
      const room = RIGHT - left - 40;
      inside = <>
        {groups.map(name)}
        {groups.map((g, i) => <g key={g}><rect className="stand-out-bar" data-on={g === claim.where || undefined} x={left} y={i * row + 10} width={Math.max(1, share(g) * room)} height={16} rx={3} /><text className="ui-chart-tick" x={left + Math.max(1, share(g) * room) + 8} y={i * row + 22}>{Math.round(share(g) * 100)}%</text></g>)}
        <text className="ui-chart-cat" x={left} y={foot + 14}>{cut(`${plainName(b)} is ${b.names![claim.more]}`, 40)}</text>
      </>;
    }
  }
  return (
    <figure className="stand-out-picture">
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-labelledby={title}><title id={title}>{findSay(find)}</title>{inside}</svg>
      {claim.is !== 'often' && <figcaption><span><i /> Found in</span><span><i data-kept="" /> Kept back</span></figcaption>}
    </figure>
  );
}
