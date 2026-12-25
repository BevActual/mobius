import { useState } from 'react';
import type { NameChange, SheetName } from '@mobius/shared';
import { Button, Dialog, TextField } from '../../ui';

/** Whether `name` can name cells, as Excel's rules have it (the core checks again). */
export function isCellName(name: string): boolean {
  return /^[\p{L}_][\p{L}\p{N}_.]*$/u.test(name) && name.length <= 255 && !/^\$?[A-Za-z]{1,3}\$?\d+$/.test(name) && !/^(true|false)$/i.test(name);
}

/** "Budget!B2:B4" for a name on another sheet, "B2:B4" for one on this sheet. */
export function whereNamed(n: SheetName, sheet: string): string {
  return n.sheet === sheet ? n.range : `${/^[\p{L}\p{N}_]+$/u.test(n.sheet) ? n.sheet : `'${n.sheet.replace(/'/g, "''")}'`}!${n.range}`;
}

/**
 * Formulas › Name manager, as Excel's: every named cell and range of the workbook with where it points, Go to and
 * Remove, and a form to name the chosen cells. A formula uses a name as `=SUM(Costs)` or `=Price*(1+Tax)`.
 */
export function NameManagerDialog({ names, sheet, range, onChange, onGo, onClose }: {
  names: readonly SheetName[];
  sheet: string;
  /** The chosen cells, the new name's cells to begin with. */
  range: string;
  onChange: (changes: NameChange[]) => Promise<boolean>;
  onGo: (n: SheetName) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [where, setWhere] = useState(range);
  const taken = names.some((n) => n.name.toLowerCase() === name.trim().toLowerCase());
  const ready = isCellName(name.trim()) && /^\s*\$?[A-Za-z]{1,3}\$?\d+(:\$?[A-Za-z]{1,3}\$?\d+)?\s*$/.test(where);
  const add = async () => {
    if (!ready) return;
    if (await onChange([{ name: name.trim(), sheet, range: where.trim().toUpperCase() }])) setName('');
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Name manager" className="sheet-names-dialog" wide
      description="Name a cell or a block of cells, then use the name in formulas: =SUM(Costs) or =Price*(1+Tax)."
      actions={<Button kind="primary" onClick={onClose}>Done</Button>}>
      {names.length > 0 ? (
        <ul className="sheet-names-list" aria-label="Names in this workbook">
          {names.map((n) => (
            <li key={n.name} className="sheet-name-row">
              <span className="sheet-name-name">{n.name}</span>
              <span className="sheet-name-where">{whereNamed(n, sheet)}</span>
              <Button kind="quiet" onClick={() => { onGo(n); onClose(); }} aria-label={`Go to ${n.name}`}>Go to</Button>
              <Button kind="quiet" onClick={() => void onChange([{ name: n.name, remove: true }])} aria-label={`Remove ${n.name}`}>Remove</Button>
            </li>
          ))}
        </ul>
      ) : <p className="note-empty">No names in this workbook yet. You can also type a name in the box left of ƒx.</p>}
      <form className="sheet-name-form" aria-label="New name" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <TextField label="Name" value={name} onChange={setName} spellCheck={false} placeholder="Costs" />
        <TextField label="Cells" value={where} onChange={setWhere} spellCheck={false} />
        <div className="sheet-rule-add"><Button type="submit" disabled={!ready}>{taken ? 'Move name here' : 'Add name'}</Button></div>
      </form>
    </Dialog>
  );
}
