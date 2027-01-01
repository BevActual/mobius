import { useEffect, useId, useRef, useState } from 'react';
import { isNotesFailure, type DbCell, type DbLinked, type DbLinkRow } from '@mobius/shared';
import { Button, Checkbox, Dialog } from '../../ui';
import type { Along, Step } from './DbParts';

/** The rowid a link cell holds, or null for an empty one or anything that is not a row's number. */
export function linkId(v: DbCell): number | null {
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'string' && /^\d+$/.test(v.trim())) return Number(v.trim());
  return null;
}

/** A linked row as a chip with its name, as Airtable and Notion show a linked record; a row that has gone says so, and so does a name no row was found for. */
export function LinkChip({ label, gone, unfound }: { label: string; gone?: boolean; unfound?: boolean }) {
  return <span className="db-link" data-gone={gone || undefined} data-unfound={unfound || undefined} title={unfound ? 'Not linked yet: press Enter to pick its row' : undefined}>{label}</span>;
}

/**
 * A link cell being changed: the other table's rows listed under it by name, narrowed as you type (the core searches).
 * Up and Down move, Enter picks a row, Escape puts the cell back, and Empty clears the link.
 */
export function LinkInput({ database, to, start, typed: first, steps, onDone }: Along & { database: string; to: string; start: number | null; onDone: (rowid: number | null | undefined, byKey: boolean, step?: Step) => void }) {
  const [typed, setTyped] = useState(first ?? '');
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
  const finish = (rowid: number | null | undefined, byKey = false, step?: Step) => { if (!done.current) { done.current = true; onDone(rowid, byKey, step); } };
  const take = (o: (typeof options)[number] | undefined, byKey: boolean, step?: Step) => finish(!o ? undefined : o.kind === 'pick' ? o.row.rowid : null, byKey, step);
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
          else if (e.key === 'Tab' && (steps || typed.trim())) { if (steps) e.preventDefault(); take(typed.trim() ? options[pickAt] : undefined, !!steps, steps ? (e.shiftKey ? -1 : 1) : undefined); }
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

const listed = (names: readonly string[], count = names.length): string => {
  const shown = names.slice(0, 3).map((n) => (n.length > 40 ? `${n.slice(0, 40)}…` : n));
  const more = count - shown.length;
  return more > 0 ? `${shown.join(', ')} and ${more} more` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown[0] ?? '';
};
/** What linking would find, in a sentence or two; nothing for a column that holds no names. */
export function saysFound(f: DbLinked, to: string): string {
  if (f.names === 0) return '';
  const by = f.by ? `, by ${f.by}` : '';
  const found = f.found === f.names ? (f.names === 1 ? `The one name here is in ${to}${by}.` : `All ${f.names} names are in ${to}${by}.`) : f.found === 0 ? `None of the ${f.names === 1 ? 'names' : `${f.names} names`} here is in ${to}.` : `${f.found} of ${f.names} names are in ${to}${by}.`;
  const missing = f.missingCount > 0 && f.found > 0 ? ` Not there: ${listed(f.missing, f.missingCount)}.` : '';
  const twice = f.twice.length > 0 ? ` More than one row is called ${listed(f.twice)}, so ${f.twice.length === 1 ? 'that one waits' : 'those wait'} for you to pick.` : '';
  return found + missing + twice;
}

/**
 * Making a column link to the rows of a table. It starts on the table where most of the column's names are found, and
 * says what is found there before anything changes.
 */
export function LinkDialog({ database, table, column, tables, onDone, onClose }: { database: string; table: string; column: string; tables: string[]; onDone: (to: string, add: boolean) => void; onClose: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [add, setAdd] = useState(false);
  const [found, setFound] = useState<Record<string, DbLinked | string>>({});
  useEffect(() => {
    let live = true;
    void Promise.all(tables.map(async (t) => {
      const got = await window.mobius.databases?.linkNames?.(database, table, column, t, false, false);
      return [t, !got ? '' : isNotesFailure(got) ? got.message : got] as const;
    })).then((all) => { if (live) setFound(Object.fromEntries(all)); });
    return () => { live = false; };
  }, [database, table, column]); // eslint-disable-line react-hooks/exhaustive-deps
  const score = (t: string) => { const f = found[t]; return typeof f === 'object' ? f.found : 0; };
  // Another table before this one, as a column seldom points at its own table's rows.
  const others = [...tables.filter((t) => t !== table), ...tables.filter((t) => t === table)];
  const to = picked ?? [...others].sort((a, b) => score(b) - score(a))[0] ?? '';
  const here = found[to];
  const says = typeof here === 'object' ? saysFound(here, to) : '';
  const missing = typeof here === 'object' ? here.missingCount : 0;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={`Link ${column} to a table`}
      description="Each cell then points at one row of that table, shown by its name. Renaming a row never breaks a link."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!to || typeof here === 'string'} onClick={() => onDone(to, add && missing > 0)}>Link</Button></>}>
      <label className="db-link-pick">
        <span>Table</span>
        <select aria-label="Table to link to" value={to} onChange={(e) => { setPicked(e.target.value); setAdd(false); }}>
          {tables.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      {says && <p className="db-link-found" role="status">{says}</p>}
      {typeof here === 'string' && here && <p className="db-work-problem" role="alert">{here}</p>}
      {missing > 0 && <Checkbox label={missing === 1 ? `Add it to ${to}` : `Add the ${missing} missing names to ${to}`} checked={add} onChange={setAdd} />}
    </Dialog>
  );
}
