import { useEffect, useId, useRef, useState } from 'react';
import { isNotesFailure, type DbCell, type DbLinkRow } from '@mobius/shared';
import { Button, Dialog } from './ui';

/** The rowid a link cell holds, or null for an empty one or anything that is not a row's number. */
export function linkId(v: DbCell): number | null {
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'string' && /^\d+$/.test(v.trim())) return Number(v.trim());
  return null;
}

/** A linked row as a chip with its name, as Airtable and Notion show a linked record; a row that has gone says so. */
export function LinkChip({ label, gone }: { label: string; gone?: boolean }) {
  return <span className="db-link" data-gone={gone || undefined}>{label}</span>;
}

/**
 * A link cell being changed: the other table's rows listed under it by name, narrowed as you type (the core searches).
 * Up and Down move, Enter picks a row, Escape puts the cell back, and Empty clears the link.
 */
export function LinkInput({ database, to, start, onDone }: { database: string; to: string; start: number | null; onDone: (rowid: number | null | undefined, byKey: boolean) => void }) {
  const [typed, setTyped] = useState('');
  const [found, setFound] = useState<DbLinkRow[]>([]);
  const [at, setAt] = useState(0);
  const done = useRef(false);
  const list = useId();
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api?.linkRows) return undefined;
    let live = true;
    const t = window.setTimeout(() => {
      void api.linkRows!(database, to, typed).then((r) => {
        if (!live || isNotesFailure(r)) return;
        setFound(r.rows);
        setAt((i) => (typed ? 0 : Math.max(0, r.rows.findIndex((x) => x.rowid === start), i)));
      });
    }, typed ? 120 : 0);
    return () => { live = false; window.clearTimeout(t); };
  }, [database, to, typed]); // eslint-disable-line react-hooks/exhaustive-deps
  const options: ({ kind: 'pick'; row: DbLinkRow } | { kind: 'clear' })[] = [...found.map((row) => ({ kind: 'pick' as const, row })), ...(start !== null && !typed ? [{ kind: 'clear' as const }] : [])];
  // `undefined`: nothing changes; null: the link is cleared.
  const finish = (rowid: number | null | undefined, byKey = false) => { if (!done.current) { done.current = true; onDone(rowid, byKey); } };
  const take = (o: (typeof options)[number] | undefined, byKey: boolean) => finish(!o ? undefined : o.kind === 'pick' ? o.row.rowid : null, byKey);
  const pickAt = Math.min(at, options.length - 1);
  return (
    <div className="db-choose">
      <input className="db-cell-input" size={1} autoFocus aria-label="Cell value" role="combobox" aria-expanded="true" aria-controls={list} aria-autocomplete="list"
        aria-activedescendant={options.length ? `${list}-${pickAt}` : undefined} placeholder={`Find in ${to}`} value={typed}
        onChange={(e) => { setTyped(e.target.value); setAt(0); }}
        onBlur={() => finish(undefined)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(options.length - 1, i + 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
          else if (e.key === 'Enter') { e.preventDefault(); take(options[pickAt], true); }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(undefined, true); }
        }} />
      <ul className="db-choose-list" id={list} role="listbox" aria-label={`Rows of ${to}`}>
        {options.map((o, i) => (
          <li key={o.kind === 'pick' ? o.row.rowid : 'clear'} id={`${list}-${i}`} role="option" aria-selected={i === pickAt} data-on={i === pickAt || undefined}
            onMouseDown={(e) => { e.preventDefault(); take(o, false); }} onMouseEnter={() => setAt(i)}>
            {o.kind === 'pick' ? <LinkChip label={o.row.label} /> : <span className="db-choose-clear">Empty</span>}
          </li>
        ))}
        {options.length === 0 && <li className="db-choose-none" role="presentation">{typed ? 'No rows match.' : `${to} has no rows yet.`}</li>}
      </ul>
    </div>
  );
}

/** Making a column link to the rows of a table: which table, picked from the database's tables. */
export function LinkDialog({ column, tables, onDone, onClose }: { column: string; tables: string[]; onDone: (to: string) => void; onClose: () => void }) {
  const [to, setTo] = useState(tables[0] ?? '');
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={`Link ${column} to a table`}
      description="Each cell then points at one row of that table, shown by its name. Rows keep their number, so renaming a row never breaks a link."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!to} onClick={() => onDone(to)}>Link</Button></>}>
      <label className="db-link-pick">
        <span>Table</span>
        <select aria-label="Table to link to" value={to} onChange={(e) => setTo(e.target.value)}>
          {tables.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
    </Dialog>
  );
}
