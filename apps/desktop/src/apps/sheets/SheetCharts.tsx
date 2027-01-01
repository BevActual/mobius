import { useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { arriveGap } from '../../common/basics/arrive';
import { FADE_MS, GROW_MS } from '../../common/basics/motion';
import type { SheetChart } from '@mobius/shared';
import { Chart } from '../../ui';
import { chartSays, type ChartBar } from './sheets-says';
import { chartData, type NumberFormat } from './sheets-view';

/** One value for each name, a row each: the name, its bar, its figure. What Mobius just added grows in, once; a bar that was there glides (sheets.css). */
function Bars({ label, bars, news }: { label: string; bars: readonly ChartBar[]; news: object | null | undefined }) {
  const top = Math.max(...bars.map((b) => b.value));
  const list = useRef<HTMLUListElement>(null);
  const seen = useRef<ReadonlySet<Element>>(new Set());
  const played = useRef<object | null>(null);
  useLayoutEffect(() => {
    const all = [...(list.current?.querySelectorAll<HTMLElement>('i') ?? [])];
    const came = all.map((bar, i) => ({ bar, i })).filter(({ bar }) => !seen.current.has(bar));
    seen.current = new Set(all);
    if (!news || played.current === news) return;
    played.current = news;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const { bar, i } of came) {
      if (calm) { bar.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'linear' }); continue; }
      bar.style.transformOrigin = 'left';
      bar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: GROW_MS, delay: i * arriveGap(all.length), easing: 'cubic-bezier(0.2, 0, 0, 1)', fill: 'backwards' });
    }
  });
  return (
    <ul ref={list} className="sheet-bars" role="list" aria-label={label}>
      {bars.map((b, i) => (
        <li key={`${b.name}${i}`}>
          <span title={b.name}>{b.name}</span>
          <i aria-hidden="true" data-at={i} style={{ ['--part' as string]: top > 0 ? b.value / top : 0 } as CSSProperties} />
          <b>{b.text}</b>
        </li>
      ))}
    </ul>
  );
}

/**
 * A sheet's charts with the Desk on: cards over the grid at its right, each under a sentence that says what it shows
 * (sheets-says.ts). They stand over empty columns; where there are none, they open from the foot.
 */
export function SheetChartCards({ charts, idOf, fresh, chosen, width, cells, values, show, formats, news, onChoose, onCopy, onMenu, onLeave }: {
  charts: readonly SheetChart[];
  idOf: (c: SheetChart) => string;
  /** Those Mobius made or changed, not yet kept. */
  fresh: ReadonlySet<string>;
  chosen: string | null;
  width: number;
  cells: readonly (readonly string[])[];
  values: readonly (readonly string[])[];
  show: (r: number, c: number) => string;
  formats: Readonly<Record<number, NumberFormat>>;
  news: object | null | undefined;
  onChoose: (at: string) => void;
  /** Ctrl+C with a chart in hand. */
  onCopy: (c: SheetChart) => void;
  /** Right-click, or the menu key: what can be done with it. */
  onMenu: (c: SheetChart, x: number, y: number) => void;
  onLeave: () => void;
}) {
  return (
    <div className="sheet-cards" role="group" aria-label="Charts" style={{ ['--card-w' as string]: `${width}px` } as CSSProperties}>
      {charts.map((c) => {
        const drawn = chartData(c.range, values);
        const said = chartSays(c, cells, values, show, formats);
        const name = c.title || `${c.range} chart`;
        const isNew = fresh.has(idOf(c));
        const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onLeave(); else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChoose(c.at); } };
        return (
          <figure key={idOf(c)} className="sheet-chart" data-proposed={isNew || undefined} data-chosen={chosen === c.at || undefined} tabIndex={0} aria-label={`Chart: ${name}`} onClick={() => onChoose(c.at)} onCopy={(e) => { if (window.getSelection()?.isCollapsed === false) return; e.preventDefault(); onCopy(c); }} onContextMenu={(e) => { e.preventDefault(); onChoose(c.at); onMenu(c, e.clientX, e.clientY); }} onKeyDown={key}>
            <figcaption><strong>{said?.says ?? said?.about ?? name}</strong>{said?.says && <span>{said.about}</span>}</figcaption>
            {!drawn ? <p className="note-empty">No numbers in {c.range} to draw.</p>
              : said?.bars ? <Bars label={said.about} bars={said.bars} news={news} />
                : <Chart label={name} kind={c.kind === 'bar' ? 'column' : c.kind} categories={drawn.categories} series={drawn.series.length === 1 ? [{ ...drawn.series[0]!, color: 'green' }] : drawn.series} height={180} proposed={isNew} {...(news === undefined ? {} : { news })} />}
          </figure>
        );
      })}
    </div>
  );
}
