import { useState } from 'react';
import { Button, Dialog, TextField } from '../../ui';
import { cellName, parseRange } from './sheets-view';

/** One cell's name tidied ("b3" gives "B3"), or null when it is not one cell. */
function oneCell(text: string): string | null {
  const g = parseRange(text);
  return g && g.r0 === g.r1 && g.c0 === g.c1 ? cellName(g.r0, g.c0) : null;
}

/**
 * Goal Seek, as Excel's What-If Analysis has it: the cell whose formula should come to a value, the value, and the
 * cell to change. Mobius works the number out without writing; Keep writes it into the cell as one change Undo takes back.
 */
export function GoalSeekDialog({ target, onSeek, onKeep, onClose }: {
  /** The chosen cell, the cell to set to begin with. */
  target: string;
  onSeek: (target: string, want: number, changing: string) => Promise<{ value: number; text: string } | string>;
  onKeep: (changing: string, text: string) => void;
  onClose: () => void;
}) {
  const [set, setSet] = useState(target);
  const [want, setWant] = useState('');
  const [changing, setChanging] = useState('');
  const [found, setFound] = useState<{ cell: string; text: string; target: string; want: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wanted = Number(want.replace(/,/g, '').trim());
  const ready = oneCell(set) !== null && want.trim() !== '' && Number.isFinite(wanted) && oneCell(changing) !== null && !busy;
  const seek = async () => {
    const t = oneCell(set);
    const c = oneCell(changing);
    if (!ready || !t || !c) return;
    setBusy(true);
    setFound(null);
    setProblem(null);
    const r = await onSeek(t, wanted, c);
    setBusy(false);
    if (typeof r === 'string') setProblem(r);
    else setFound({ cell: c, text: r.text, target: t, want: want.trim() });
  };
  const edited = (f: (v: string) => void) => (v: string) => { f(v); setFound(null); setProblem(null); };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Goal seek" className="sheet-goal-dialog"
      description="Find the number for one cell that makes a formula come to the value you want."
      actions={found
        ? <><Button onClick={onClose}>Cancel</Button><Button kind="primary" onClick={() => { onKeep(found.cell, found.text); onClose(); }}>Keep</Button></>
        : <><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ready} onClick={() => void seek()}>Find</Button></>}>
      <form className="sheet-goal-form" aria-label="Goal seek" onSubmit={(e) => { e.preventDefault(); void seek(); }}>
        <TextField label="Set cell" value={set} onChange={edited(setSet)} spellCheck={false} />
        <TextField label="To value" value={want} onChange={edited(setWant)} inputMode="decimal" autoFocus />
        <TextField label="By changing cell" value={changing} onChange={edited(setChanging)} spellCheck={false} />
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
      <p className="sheet-goal-answer" role="status">
        {busy ? 'Working it out…' : found ? `${found.cell} = ${found.text} makes ${found.target} come to ${found.want}.` : problem ?? ''}
      </p>
    </Dialog>
  );
}
