import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CHART_ORDER } from '../../../ui/Chart';
import type { NbChart, NbTable } from '../code-notebook';
import { casesOf, casesPlot, casesSay, FITS, fitOf, plain, pointsOf, pointsPlot, withOff, type Plot, type Shape } from './notebook-plot';
import './notebook-plot.css';

const color = (series: number | undefined) => CHART_ORDER[(series ?? 0) % CHART_ORDER.length];
function shape(s: Shape, i: number): ReactNode {
  switch (s.is) {
    case 'line': return <line key={i} className={s.as === 'err' ? 'nb-plot-err' : 'ui-chart-grid'} data-zero={s.as === 'zero' || undefined} data-color={s.as === 'err' ? color(s.series) : undefined} x1={s.x1} x2={s.x2} y1={s.y1} y2={s.y2} />;
    case 'dot': return <circle key={i} className="ui-chart-dot" data-color={color(s.series)} cx={s.x} cy={s.y} r={4.5} />;
    case 'path': return <path key={i} className="ui-chart-line" data-color={color(s.series)} d={s.d} />;
    case 'cell': return <rect key={i} className="nb-plot-cell" data-color={s.share < 0 ? 'coral' : 'blue'} style={{ '--share': `${Math.round(6 + 94 * Math.abs(s.share))}%` } as React.CSSProperties} x={s.x} y={s.y} width={s.w} height={s.h} rx={3} />;
    case 'text': return <text key={i} className={s.as === 'name' ? 'ui-chart-cat' : 'ui-chart-tick'} x={s.x} y={s.y} textAnchor={s.anchor}>{s.text}</text>;
  }
}

/** The shapes, with what is under the pointer said beside it; the arrow keys go from one to the next. */
function Drawn({ label, make, children }: { label: string; make: (width: number) => Plot | null; children?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), says = useId();
  const [width, setWidth] = useState(640);
  const [on, setOn] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const read = () => setWidth(Math.max(220, Math.round(el.getBoundingClientRect().width)));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const plot = useMemo(() => make(width), [make, width]);
  if (!plot) return <p className="nb-plot-none">There are no numbers here to draw.</p>;
  const spot = on === null ? undefined : plot.spots[on];
  const find = (x: number, y: number): number | null => {
    let best: number | null = null, near = 24;
    plot.spots.forEach((s, i) => { const d = s.w ? (x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h! ? 0 : Infinity) : Math.hypot(s.x - x, s.y - y); if (d < near) { near = d; best = i; } });
    return best;
  };
  const keys = (e: KeyboardEvent) => {
    const to = e.key === 'ArrowRight' ? (on ?? -1) + 1 : e.key === 'ArrowLeft' ? (on ?? plot.spots.length) - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? plot.spots.length - 1 : null;
    if (to === null) return;
    e.preventDefault(); e.stopPropagation();
    setOn(Math.max(0, Math.min(plot.spots.length - 1, to)));
  };
  return (
    <figure className="ui-chart nb-plot" aria-label={label}>
      <div ref={box} className="ui-chart-plot" tabIndex={0} role="group" aria-label={`${label}. Arrow keys read each one`} aria-describedby={says} style={{ height: plot.height }} onKeyDown={keys} onBlur={() => setOn(null)} onPointerLeave={() => setOn(null)}
        onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setOn(find(e.clientX - r.left, e.clientY - r.top)); }}>
        <svg width={plot.width} height={plot.height} aria-hidden="true">
          {plot.shapes.map(shape)}
          {spot && (spot.w ? <rect className="nb-plot-on" x={spot.x - 1} y={spot.y - 1} width={spot.w} height={spot.h} rx={4} /> : <circle className="nb-plot-on" cx={spot.x} cy={spot.y} r={9} />)}
        </svg>
        {spot && (
          <div className="ui-chart-tip" data-side={spot.x > width * 0.6 ? 'left' : 'right'} style={{ left: spot.x + (spot.w && spot.x <= width * 0.6 ? spot.w : 0), top: Math.max(0, spot.y - 12) }} aria-live="polite">
            {spot.rows.map(([name, value], i) => <div key={i} className="ui-chart-tip-row"><span className="ui-chart-tip-name">{name}</span><span className="ui-chart-tip-value">{value}</span></div>)}
          </div>
        )}
      </div>
      <div id={says}>{children}</div>
    </figure>
  );
}

/** Points with their error bars, and what the line fitted through them says. */
export function PointsChart({ table, chart, label }: { table: NbTable; chart: NbChart; label: string }) {
  const series = useMemo(() => pointsOf(table, chart), [table, chart]);
  const fits = useMemo(() => series.map((s) => (chart.fit ? fitOf(s.points, chart.fit) : null)), [series, chart.fit]);
  const make = useMemo(() => (width: number) => pointsPlot(series, fits, { x: chart.x, y: chart.y.length === 1 ? chart.y[0]! : '' }, width, 340), [series, fits, chart]);
  return (
    <Drawn label={label} make={make}>
      {chart.fit && series.map((s, k) => {
        const f = fits[k];
        return (
          <p key={s.name} className="nb-plot-fit">
            {series.length > 1 && <><span className="ui-chart-key" data-kind="line" data-color={color(k)} /> {s.name}</>}
            {f ? <><span className="nb-plot-form">{FITS[f.kind].says}</span>{FITS[f.kind].letters.map((l, i) => <span key={l}>{l} = {withOff(f.values[i]!, f.off[i]!)}</span>)}</> : <span>These points can’t have that line.</span>}
          </p>
        );
      })}
    </Drawn>
  );
}

/** Many cases tried at once: a value for every pair, the stronger its color the larger. */
export function CasesMap({ table, chart, label }: { table: NbTable; chart: NbChart; label: string }) {
  const cases = useMemo(() => casesOf(table, chart), [table, chart]);
  const names = useMemo(() => ({ x: chart.x, y: chart.y[0] ?? '', of: chart.of ?? '' }), [chart]);
  const make = useMemo(() => (width: number) => (cases ? casesPlot(cases, names, width) : null), [cases, names]);
  if (!cases) return <p className="nb-plot-none">A map needs one value for each pair. Choose other columns.</p>;
  const both = cases.lo < 0 && cases.hi > 0, says = casesSay(cases, names);
  return (
    <Drawn label={label} make={make}>
      <p className="nb-plot-scale"><span>{names.of}</span><span>{plain(cases.lo)}</span><i data-both={both || undefined} /><span>{plain(cases.hi)}</span></p>
      {says && <p className="nb-plot-says">{says}</p>}
    </Drawn>
  );
}
