import type { CSSProperties, KeyboardEvent } from 'react';
import type { SheetChart } from '@mobius/shared';
import { Chart } from '../../ui';
import { chartSays, type ChartBar } from './sheets-says';
import { chartData, type NumberFormat } from './sheets-view';

/** One value for each name, a row each: the name, its bar, its figure. */
function Bars({ label, bars }: { label: string; bars: readonly ChartBar[] }) {
  const top = Math.max(...bars.map((b) => b.value));
  return (
    <ul className="sheet-bars" role="list" aria-label={label}>
      {bars.map((b, i) => (
        <li key={`${b.name}${i}`}>
          <span title={b.name}>{b.name}</span>
          <i aria-hidden="true" style={{ ['--part' as string]: top > 0 ? b.value / top : 0 } as CSSProperties} />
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
export function SheetChartCards({ charts, idOf, fresh, chosen, width, cells, values, show, formats, news, onChoose, onLeave }: {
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
          <figure key={idOf(c)} className="sheet-chart" data-proposed={isNew || undefined} data-chosen={chosen === c.at || undefined} tabIndex={0} aria-label={`Chart: ${name}`} onClick={() => onChoose(c.at)} onKeyDown={key}>
            <figcaption><strong>{said?.says ?? said?.about ?? name}</strong>{said?.says && <span>{said.about}</span>}</figcaption>
            {!drawn ? <p className="note-empty">No numbers in {c.range} to draw.</p>
              : said?.bars ? <Bars label={said.about} bars={said.bars} />
                : <Chart label={name} kind={c.kind} categories={drawn.categories} series={drawn.series.length === 1 ? [{ ...drawn.series[0]!, color: 'green' }] : drawn.series} height={180} proposed={isNew} {...(news === undefined ? {} : { news })} />}
          </figure>
        );
      })}
    </div>
  );
}
