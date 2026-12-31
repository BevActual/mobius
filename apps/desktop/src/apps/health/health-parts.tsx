import { useMemo, useState, type ReactNode } from 'react';

/** Health's small pictures, 20 × 20, one line. */
const PATHS = {
  food: 'M6 3.500v4a2 2 0 0 0 4 0v-4M8 9.500V17M13.500 17v-6H12V6c0-1.500 1-2.500 1.500-2.500z', lift: 'M6 6v8M3.500 8v4M14 6v8M16.500 8v4M6 10h8', steps: 'M4 13.500V7l3 2c1 1.500 3 2.500 5 2.500 2.500 0 4 1 4 3H4z',
  moon: 'M15.500 12A6.500 6.500 0 0 1 8 4.500a6 6 0 1 0 7.500 7.500z', cup: 'M4.500 6h9v6a3 3 0 0 1-3 3h-3a3 3 0 0 1-3-3zM13.500 7.500H15a1.500 1.500 0 0 1 0 4h-1.500M7 3.500V3M10.500 3.500V3', sun: 'M10 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6M10 3v1.500M10 15.500V17M3 10h1.500M15.500 10H17M5 5l1 1M14 14l1 1M5 15l1-1M14 6l1-1',
  scale: 'M4 4h12v12H4zM7 8.500a4 4 0 0 1 6 0M10 9.500l1.200-1.500', heart: 'M10 16S3.500 12 3.500 7.500a3.300 3.300 0 0 1 6.500-1 3.300 3.300 0 0 1 6.500 1C16.500 12 10 16 10 16z', camera: 'M3.500 6.500h3L7.500 5h5l1 1.500h3v9h-13zM10 13.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5',
  mic: 'M10 3a2.500 2.500 0 0 1 2.500 2.500v4a2.500 2.500 0 0 1-5 0v-4A2.500 2.500 0 0 1 10 3zM4.500 9.500a5.500 5.500 0 0 0 11 0M10 15v2.500', check: 'M5 10.500l3.500 3.500L15.500 6.500', plus: 'M10 4.500v11M4.500 10h11', close: 'M5.500 5.500l9 9M14.500 5.500l-9 9',
} as const;
export type HealthIconName = keyof typeof PATHS;
export function HealthIcon({ name }: { name: HealthIconName }) {
  return <svg className="health-icon" viewBox="0 0 20 20" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}
/** The colors stand for one kind of thing on every page: food, lifting, moving, sleep. */
export type Tone = 'food' | 'lift' | 'go' | 'sleep' | 'plain';
export const Sign = ({ tone, icon }: { tone: Tone; icon: HealthIconName }) => <span className="health-sign" data-tone={tone}><HealthIcon name={icon} /></span>;

/** A soft box with a heading; `more` is the one thing to press at its end. */
export function Box({ title, more, onMore, children, label }: { title: string; more?: string | undefined; onMore?: (() => void) | undefined; children: ReactNode; label?: string }) {
  return (
    <section className="health-box" aria-label={label ?? title}>
      <header><h3>{title}</h3>{more && (onMore ? <button type="button" className="health-link" onClick={onMore}>{more}</button> : <span>{more}</span>)}</header>
      {children}
    </section>
  );
}
export function Line({ tone, icon, name, about, end, onOpen, label }: { tone: Tone; icon: HealthIconName; name: string; about: string; end?: ReactNode; onOpen?: (() => void) | undefined; label?: string }) {
  const words = <><Sign tone={tone} icon={icon} /><span className="health-line-words"><b>{name}</b><small>{about}</small></span></>;
  return (
    <li className="health-line">
      {onOpen ? <button type="button" className="health-line-main" aria-label={label} onClick={onOpen}>{words}{typeof end === 'string' && <b className="health-line-end">{end}</b>}</button> : <div className="health-line-main">{words}{typeof end === 'string' && <b className="health-line-end">{end}</b>}</div>}
      {typeof end !== 'string' && end}
    </li>
  );
}
export const Bar = ({ share, tone = 'lift', faint }: { share: number; tone?: Tone; faint?: boolean | undefined }) => <span className="health-bar" data-tone={tone} data-faint={faint || undefined} aria-hidden="true"><span style={{ width: `${Math.min(100, Math.max(0, share * 100))}%` }} /></span>;

export interface Point { date: string; value: number }
/** Readings over time, spaced by their days: the dots are the readings, the line what `line` makes of them. */
export function LineGraph({ label, points, line, from, to, tone, tall, words }: { label: string; points: readonly Point[]; line: readonly Point[]; from?: string; to?: string; tone: Tone; tall?: boolean; words: (p: Point) => string }) {
  const [at, setAt] = useState<number | null>(null);
  const shape = useMemo(() => {
    const day = (d: string) => Date.parse(`${d}T12:00:00Z`);
    const all = [...points, ...line].map((p) => p.value);
    const lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo || Math.max(1, hi * 0.02)) * 0.12;
    const first = day(from ?? points[0]?.date ?? '2000-01-01'), last = day(to ?? points.at(-1)?.date ?? '2000-01-01'), wide = last - first || 1;
    return (p: Point) => ({ x: points.length === 1 && !from ? 50 : ((day(p.date) - first) / wide) * 100, y: 100 - ((p.value - lo + pad) / (hi - lo + pad * 2 || 1)) * 100 });
  }, [points, line, from, to]);
  if (!points.length) return null;
  const drawn = line.map(shape), end = drawn.at(-1)!, d = drawn.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join('');
  const near = at === null ? null : points[at]!;
  return (
    <div className="health-graph" data-tone={tone} data-tall={tall || undefined} role="img" aria-label={label} onPointerLeave={() => setAt(null)}
      onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * 100; let best = 0; points.forEach((p, i) => { if (Math.abs(shape(p).x - x) < Math.abs(shape(points[best]!).x - x)) best = i; }); setAt(best); }}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {tall && drawn.length > 1 && <path data-area d={`${d}L${end.x} 100L${drawn[0]!.x} 100Z`} />}
        <path d={d} />
      </svg>
      {tall && points.map((p, i) => { const s = shape(p); return <i key={i} data-dot aria-hidden="true" style={{ left: `${s.x}%`, top: `${s.y}%` }} />; })}
      <i data-end aria-hidden="true" style={{ left: `${end.x}%`, top: `${end.y}%` }} />
      {near && <span className="health-graph-tip" aria-hidden="true" style={{ left: `${Math.min(88, Math.max(12, shape(near).x))}%`, top: `${shape(near).y}%` }}>{words(near)}</span>}
    </div>
  );
}
/** One bar a day; a day with nothing written down has none. */
export function DayBars({ label, days, tone, words }: { label: string; days: readonly { date: string; value: number | null }[]; tone: Tone; words: (p: Point) => string }) {
  const most = Math.max(1, ...days.map((d) => d.value ?? 0));
  return <div className="health-daybars" data-tone={tone} role="img" aria-label={label}>{days.map((d, i) => <span key={d.date} data-last={i === days.length - 1 || undefined} title={d.value === null ? undefined : words({ date: d.date, value: d.value })} style={{ height: `${((d.value ?? 0) / most) * 100}%` }} />)}</div>;
}
/** A number to type over. It is kept when the field is left or Enter is pressed; Esc puts the old one back. */
export function Amount({ label, value, onSet, placeholder, wide, list }: { label: string; value: number | undefined; onSet: (v: number | undefined) => void; placeholder?: string; wide?: boolean; list?: string }) {
  const [text, setText] = useState<string | null>(null);
  const said = value === undefined ? '' : String(Number(value.toFixed(2)));
  const done = () => { if (text === null) return; const t = text.trim().replace(/,(?=\d{3}\b)/g, '').replace(',', '.'), n = Number(t); setText(null); if (t === said) return; if (!t) onSet(undefined); else if (Number.isFinite(n) && n >= 0) onSet(n); };
  return <input className="health-amount" data-wide={wide || undefined} inputMode="decimal" autoComplete="off" aria-label={label} list={list} placeholder={placeholder} value={text ?? said} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setText(e.target.value)} onBlur={done}
    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } if (e.key === 'Escape' && text !== null) { e.stopPropagation(); setText(null); } }} />;
}
