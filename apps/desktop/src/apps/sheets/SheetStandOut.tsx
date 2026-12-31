import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, Dialog } from '../../ui';
import { cellName, type Range } from './sheets-view';
import { canPlan, planName, planSheet } from './sheets-plan';
import { StandOutPicture } from './StandOutPicture';
import { findName, findSay, leftSay, lookedSay, sizeSay, standsOut, STATES, type Find, type StandsOut } from './sheets-standout';
import './sheets-standout.css';

type Made = Pick<ReturnType<typeof planSheet>, 'cells' | 'styles' | 'view'>;
/** At most this many rows are listed under a find. */
const LISTED = 200;

const MARKS: Record<Find['state'], ReactNode> = {
  held: <svg viewBox="0 0 20 20"><path d="m4.5 10.5 3.5 3.5 7.5-8" /></svg>, unsure: '?', gone: '!',
};

/**
 * Add › What stands out: every pair of columns in the table looked at, and what looks like something checked in rows
 * kept back (sheets-standout.ts). A find opens to its picture, how big it is, its rows, and a plan for testing it.
 */
export function SheetStandOutDialog({ sheet, cells, values, table, show, onGo, onPlan, onClose }: {
  sheet: string;
  cells: readonly (readonly string[])[];
  values: readonly (readonly string[])[];
  /** The table around the chosen cell. */
  table: Range | null;
  /** A cell as the grid shows it. */
  show: (r: number, c: number) => string;
  onGo: (r: number, c: number) => void;
  /** Puts the plan on a new sheet; false when that failed (the message is shown by the app). */
  onPlan: (name: string, made: Made) => Promise<boolean>;
  onClose: () => void;
}) {
  // The table as it was when this was opened, looked at once the window has drawn: a long one takes a moment.
  const [start] = useState(() => ({ cells, values, table }));
  const [out, setOut] = useState<StandsOut | { error: string } | null>(null);
  useEffect(() => { const t = setTimeout(() => setOut(standsOut(start.cells, start.values, start.table)), 30); return () => clearTimeout(t); }, [start]);
  const [open, setOpen] = useState(0);
  const [rowsOf, setRowsOf] = useState<Find | null>(null);
  const found = out && !('error' in out) ? out : null;
  const c0 = table?.c0 ?? 0;
  const plan = async (f: Find) => { if (await onPlan(planName(f), planSheet(f))) onClose(); };

  const body = (f: Find) => {
    const size = sizeSay(f), shown = rowsOf === f;
    return (
      <div className="stand-out-find">
        <StandOutPicture find={f} />
        <div>
          <p className="stand-out-says">{findSay(f)}</p>
          {size && <p>{size}</p>}
          <p>{f.state === 'held' ? 'Found in two thirds of the rows, then checked on the third kept back. It says that they go together, not why.'
            : f.state === 'unsure' ? 'It looks much the same in the rows kept back, but there are too few of them to rule out chance.'
              : 'It was there in two thirds of the rows and not in the third kept back, so it was most likely chance.'}</p>
          {f.but && f.state !== 'gone' && <p className="stand-out-but">{f.but}</p>}
          <div className="stand-out-do">
            {canPlan(f) && <Button kind="primary" onClick={() => void plan(f)}>Plan a test</Button>}
            <Button kind="quiet" aria-expanded={shown} onClick={() => setRowsOf(shown ? null : f)}>{shown ? 'Hide the rows' : 'Show the rows'}</Button>
          </div>
        </div>
        {shown && found && <FindRows find={f} first={found.first} c0={c0} show={show} onGo={onGo} />}
      </div>
    );
  };

  return (
    <Dialog open wide onOpenChange={(o) => { if (!o) onClose(); }} title={`What stands out in ${sheet}`} className="stand-out"
      description={found ? lookedSay(found) : out ? undefined : 'Looking at every pair of columns…'}
      actions={<Button onClick={onClose}>Done</Button>}>
      {out && 'error' in out && <p role="alert">{out.error}</p>}
      {found && found.looked > 0 && found.finds.length === 0 && <p>Nothing stands out. That doesn’t mean there is nothing: something small needs more rows to show.</p>}
      {found && found.finds.length > 0 && (
        <ol className="stand-out-finds" aria-label="What stands out">
          {found.finds.map((f, i) => (
            <li key={`${f.a.at}:${f.b.at}`} data-state={f.state}>
              <button type="button" className="stand-out-head" aria-expanded={open === i} onClick={() => { setOpen(open === i ? -1 : i); setRowsOf(null); }}>
                <span className="stand-out-mark" aria-hidden="true">{MARKS[f.state]}</span>
                <span>{findName(f)}</span>
                <span className="stand-out-state">{STATES[f.state]}</span>
              </button>
              {open === i && body(f)}
            </li>
          ))}
        </ol>
      )}
      {found && leftSay(found) && <p className="stand-out-left">{leftSay(found)}</p>}
    </Dialog>
  );
}

/** The rows a find was read from, as numbers: each leads to its place in the sheet. */
function FindRows({ find, first, c0, show, onGo }: { find: Find; first: number; c0: number; show: (r: number, c: number) => string; onGo: (r: number, c: number) => void }) {
  const { a, b, claim } = find;
  const rows = useMemo(() => find.rows.filter((r) => claim.is !== 'apart' || a.values[r.row] === claim.high || a.values[r.row] === claim.low), [find, a, claim]);
  return (
    <div className="stand-out-rows" tabIndex={0} role="group" aria-label="The rows">
      <table>
        <thead><tr><th scope="col">Row</th><th scope="col">{a.name}</th><th scope="col">{b.name}</th><th scope="col">Used to</th></tr></thead>
        <tbody>
          {rows.slice(0, LISTED).map((r) => {
            const at = first + r.row;
            return <tr key={r.row}><td><button type="button" aria-label={`Go to row ${at + 1}`} title={`Go to ${cellName(at, c0 + b.at)}`} onClick={() => onGo(at, c0 + b.at)}>{at + 1}</button></td><td>{show(at, c0 + a.at)}</td><td>{show(at, c0 + b.at)}</td><td>{r.kept ? 'Check' : 'Find'}</td></tr>;
          })}
        </tbody>
      </table>
      {rows.length > LISTED && <p>The first {LISTED} of {rows.length.toLocaleString()} rows.</p>}
    </div>
  );
}
