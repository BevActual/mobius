import { useMemo, useState, type ReactNode } from 'react';
import { AnchoredPopover } from '../../ui';
import { cellName } from './sheets-view';
import { unitIn, unitsOf, withUnit, type ColumnUnit, type Units } from './sheets-units';
import './sheets-units.css';

const NONE: Units = { columns: [], off: new Map() };

/** The units of the open sheet, as its cells show them: a heading's unit in grey, and a cell whose units don't agree. */
export function useUnits(cells: readonly (readonly string[])[] | undefined, header: boolean) {
  const units = useMemo(() => (cells && header ? unitsOf(cells) : NONE), [cells, header]);
  const heads = useMemo(() => new Map(units.columns.map((c) => [c.col, c])), [units]);
  return {
    /** What the cell shows in place of its own words, if anything. */
    cell: (r: number, c: number): ReactNode => {
      const head = r === 0 ? heads.get(c) : undefined, unit = head && (head.said || head.made);
      if (unit) return <>{head.name} <span className="sheet-unit">{unit}</span></>;
      return units.off.get(`${r}:${c}`)?.mixed ? 'Units differ' : null;
    },
    mark: (r: number, c: number) => { const off = units.off.get(`${r}:${c}`); return off ? { 'data-units': off.mixed ? 'mixed' : 'off', title: off.says } : {}; },
  };
}

/** The card about the sheet's units, under the chosen column's heading: each column's unit, how it came about, and what doesn't agree. */
export function SheetUnits({ cells, col, onHeading, onGo, onClose }: {
  cells: readonly (readonly string[])[];
  /** The chosen column. */
  col: number;
  onHeading: (col: number, text: string) => void;
  onGo: (r: number, c: number) => void;
  onClose: () => void;
}) {
  const heading = cells[0]?.[col] ?? '';
  const columns = useMemo(() => unitsOf(cells).columns, [cells]);
  const mine = columns.find((c) => c.col === col), said = mine?.said ?? '';
  const [typed, setTyped] = useState(said);
  const wrong = typed.trim() !== '' && !unitIn(typed);
  const put = () => { if (!wrong && typed.trim() !== said) onHeading(col, withUnit(heading, typed)); };
  const canType = heading.trim() !== '' && !heading.startsWith('=');
  const how = (c: ColumnUnit) => { const unit = c.said || c.made || ''; return c.how ? `${c.how}, ${unit}` : unit; };
  return (
    <AnchoredPopover label="Units" className="sheet-units" onClose={onClose}
      where={() => document.querySelector(`.sheet-page [data-cell="0:${col}"]`)?.getBoundingClientRect() ?? new DOMRect(window.innerWidth / 2, 120, 0, 0)}>
      <div className="sheet-units-head"><h3>Units</h3><span>Kept with the column</span></div>
      {canType && (
        <form className="sheet-units-row" onSubmit={(e) => { e.preventDefault(); put(); }}>
          <label htmlFor="sheet-unit">{mine?.name ?? heading}{mine?.how && <small>{mine.how}</small>}</label>
          <input id="sheet-unit" value={typed} placeholder={mine?.made ?? 'None'} spellCheck={false} autoComplete="off" aria-label={mine?.name ?? heading} aria-invalid={wrong || undefined} aria-describedby={wrong ? 'sheet-unit-wrong' : undefined}
            onChange={(e) => setTyped(e.target.value)} onBlur={put} />
        </form>
      )}
      {wrong && <p id="sheet-unit-wrong" className="sheet-units-note" role="alert">That isn’t a unit Mobius knows. Write it as m, km/h or m/s².</p>}
      {columns.filter((c) => (c.said || c.made) && (c.col !== col || !canType)).map((c) => <div key={c.col} className="sheet-units-row"><span>{c.name}</span><span>{how(c)}</span></div>)}
      {columns.filter((c) => c.off).map((c) => (
        <div key={`off${c.col}`} className="sheet-units-off">
          <p><b>{c.name}{c.off!.cells > 1 ? `, ${c.off!.cells} cells` : ''}</b> {c.off!.says}</p>
          <button type="button" onClick={() => onGo(c.off!.row, c.col)}>Show {cellName(c.off!.row, c.col)}</button>
        </div>
      ))}
      {!columns.some((c) => c.off) && <p className="sheet-units-note">{columns.length ? 'Adding a length to a time says so in the cell, and doesn’t give a number.' : 'Give a column its unit, and what is worked out from it gets its own.'}</p>}
    </AnchoredPopover>
  );
}
