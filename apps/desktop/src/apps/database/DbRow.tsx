import { createContext, useContext, useEffect, useState } from 'react';
import { isNotesFailure, type DbCell } from '@mobius/shared';
import { useIn, type Parcel } from '../../common/between/handing';
import { daysFrom } from '../../common/time/dates';
import { localDate } from '../../common/time/calendar-view';
import { PanelTab } from '../../ui';
import { ChoiceInput, choiceColour } from './DbChoices';
import { LinkChip, LinkInput, linkId } from './DbLinks';
import { CellInput, columnsOf, LinkCell, linkWords, useLinks, type GridLink } from './DbParts';
import { choiceOf, dayOf, editText, laneValuesQuery, quoteIdent, typedValue } from './db-view';
import { DUE, stateColumn, stateMeaning, statesOf, titleColumn, wordsIn, type ColumnLook } from './db-look';
import type { DatabasesState } from './useDatabases';

/** The grid's active row, for the Record panel: each column and its value, and a way to change one. */
export type RecordRow = {
  key: string; at: number; columns: string[]; values: DbCell[]; save?: (col: number, text: string) => void;
  /** Columns that work themselves out: read, not typed in. */
  fixed?: readonly boolean[];
  /** Link columns, shown by the linked row's name. */
  links?: readonly (GridLink | undefined)[];
  /** Where the row is, to list the rows elsewhere that link to it; `open` goes to one of their tables. */
  source?: { database: string; table: string; rowid: number; open: (table: string) => void };
};

type LinkedFrom = { table: string; column: string; rowid: number; label: string };

/** The rows in other tables whose link columns point at this one, grouped by table and column. */
function LinkedFromList({ source }: { source: NonNullable<RecordRow['source']> }) {
  const [rows, setRows] = useState<LinkedFrom[] | null>(null);
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api?.linkedFrom) { setRows([]); return undefined; }
    let live = true;
    void api.linkedFrom(source.database, source.table, source.rowid).then((r) => { if (live) setRows(isNotesFailure(r) ? [] : r.rows); });
    return () => { live = false; };
  }, [source.database, source.table, source.rowid]);
  if (!rows || rows.length === 0) return null;
  const groups = new Map<string, LinkedFrom[]>();
  for (const r of rows) { const k = `${r.table}\n${r.column}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  return (
    <section className="db-linked" aria-label="Linked from">
      <h3 className="db-record-line">Linked from</h3>
      {[...groups.values()].map((g) => (
        <div key={`${g[0]!.table}:${g[0]!.column}`} className="db-linked-group">
          <button type="button" className="db-linked-head" title={`Open ${g[0]!.table}`} onClick={() => source.open(g[0]!.table)}>{g[0]!.table} · {g[0]!.column}<span className="db-count">{g.length}</span></button>
          <span className="db-linked-rows">{g.map((r) => <LinkChip key={r.rowid} label={r.label} />)}</span>
        </div>
      ))}
    </section>
  );
}

/** Record (right dock, hidden until asked for): the active row, one column to a line, each changed in place. */
export function RecordPanel({ row }: { row: RecordRow | null }) {
  if (!row) return <div className="db-record empty"><p>Pick a row to see it here.</p></div>;
  return (
    <form className="db-record" aria-label={`Row ${row.at + 1}`} onSubmit={(e) => e.preventDefault()}>
      <p className="db-record-line">Row {row.at + 1}</p>
      {row.columns.map((c, j) => {
        const v = row.values[j] ?? null;
        const link = row.links?.[j];
        if (link) return (
          <div key={`${row.key}:${j}`} className="db-record-field">
            <span>{c}</span>
            <span className="db-record-link">{v === null || v === '' ? <span className="db-record-none">No {link.to} row</span> : <LinkCell link={link} v={v} />}</span>
          </div>
        );
        return (
          <label key={`${row.key}:${j}:${editText(v)}`} className="db-record-field">
            <span>{c}</span>
            <input defaultValue={editText(v)} placeholder={v === null ? 'Empty' : undefined} readOnly={!row.save || row.fixed?.[j]} data-kind={v === null ? 'null' : typeof v}
              onBlur={(e) => { if (row.save && !row.fixed?.[j] && e.currentTarget.value !== editText(v)) row.save(j, e.currentTarget.value); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } else if (e.key === 'Escape') { e.currentTarget.value = editText(v); } }} />
          </label>
        );
      })}
      {row.source && <LinkedFromList source={row.source} />}
    </form>
  );
}

/** A row chosen in the table, on the board, among the pictures or on the calendar. */
export interface ChosenRow {
  /** NaN in a table whose rows can't be changed. */
  rowid: number; at: number; columns: readonly string[]; values: readonly DbCell[]; looks: readonly ColumnLook[];
  picture?: string | undefined;
}

/** How long ago a row was due, when it has a state, a day that has passed, and is not done: "due 6 days ago". */
export function dueSaid(row: Pick<ChosenRow, 'columns' | 'values' | 'looks'>, now = Date.now()): string | null {
  const s = stateColumn(row.looks);
  if (s < 0 || row.values[s] === null || stateMeaning(editText(row.values[s] ?? null)) === 'green') return null;
  const day = dayOf(row.values[row.columns.findIndex((c, j) => row.looks[j]?.look === 'date' && DUE.test(c))] ?? null)?.day;
  const ago = day ? -daysFrom(localDate(day), now) : 0;
  return ago < 1 ? null : ago === 1 ? 'due yesterday' : `due ${ago} days ago`;
}

/** The state that says a row is done, when it has not got there: what "Mark as received" sets. */
export function doneState(row: Pick<ChosenRow, 'values' | 'looks'>): string | null {
  const s = stateColumn(row.looks);
  const now = s < 0 ? null : row.values[s] ?? null;
  if (s < 0 || (now !== null && stateMeaning(editText(now)) === 'green')) return null;
  return row.looks[s]!.states!.filter((c) => stateMeaning(c.name) === 'green').at(-1)?.name ?? null;
}

export const titleOf = (row: ChosenRow, db: DatabasesState): string => {
  const t = titleColumn(row.columns, columnsOf(db));
  return (t >= 0 ? editText(row.values[t] ?? null).trim() : '') || `Row ${row.at + 1}`;
};

/** Asks Mobius about the chosen row; null where nothing can be asked. */
export const AskOfRow = createContext<((prompt: string) => void) | null>(null);

/** The chosen row as a card beside the work (the Desk on): what it is and where it stands, what else is known, and what to do with it. */
export function RowBeside({ db, row, named, onEmail }: { db: DatabasesState; row: ChosenRow | null; /** Starts a message to an address. */ onEmail?: ((to: string) => void) | undefined; /** With a line for the name itself, where the row can be renamed nowhere else. */ named?: boolean }) {
  const ask = useContext(AskOfRow);
  return (
    <PanelTab id="record" name="Record" shown={false} beside={row ? titleOf(row, db) : null}
      onSay={ask && row ? (words) => ask(`About “${titleOf(row, db)}”, a row of the table “${db.table}” in my database “${db.open}”: ${words}`) : undefined}>
      {row ? <RowCard key={`${db.open}/${db.table}/${row.rowid || row.at}`} db={db} row={row} name={titleOf(row, db)} named={named === true} onEmail={onEmail} /> : <div className="db-record empty"><p>Pick a row to see it here.</p></div>}
    </PanelTab>
  );
}

const ADDRESS = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
const addressIn = (values: readonly DbCell[]): string | null => { const v = values.find((x) => typeof x === 'string' && ADDRESS.test(x.trim())); return typeof v === 'string' ? v.trim() : null; };

/** Who a row is about, when there is an address to write to: its own, or the one of a row it links to (a part's supplier). */
function useWho(db: DatabasesState, row: ChosenRow, links: readonly (GridLink | undefined)[], name: string): { name: string; address: string } | null {
  const own = addressIn(row.values);
  const [linked, setLinked] = useState<Record<string, string>>({});
  const points = links.flatMap((l, j) => { const id = l ? linkId(row.values[j] ?? null) : null; return l && id !== null ? [{ to: l.to, id, name: l.labels[String(id)] }] : []; });
  const key = points.map((p) => `${p.to}/${p.id}`).join('\n');
  useEffect(() => {
    const api = window.mobius.databases;
    if (own || !api || !db.open || !key) return undefined;
    let live = true;
    const open = db.open;
    void Promise.all(points.map(async (p) => {
      const got = await api.query(open, `SELECT * FROM ${quoteIdent(p.to)} WHERE rowid = ${p.id}`);
      const address = got.ok && got.rows[0] ? addressIn(got.rows[0]) : null;
      return address ? [[`${p.to}/${p.id}`, address]] : [];
    })).then((all) => { if (live) setLinked(Object.fromEntries(all.flat()) as Record<string, string>); });
    return () => { live = false; };
  }, [db.open, key, own]); // eslint-disable-line react-hooks/exhaustive-deps
  if (own) return { name, address: own };
  const p = points.find((x) => x.name && linked[`${x.to}/${x.id}`]);
  return p ? { name: p.name!, address: linked[`${p.to}/${p.id}`]! } : null;
}

/** A row for another app ("Use in…"): its name, then a line for each thing known of it. */
export const rowParcel = (name: string, row: Pick<ChosenRow, 'columns' | 'looks'>, words: (j: number) => string): Parcel => ({
  from: { title: name }, lines: [name, ...row.columns.flatMap((c, j) => (words(j) && words(j) !== name && row.looks[j]?.look !== 'key' ? [`${c}: ${words(j)}`] : []))],
});

/** The row's looks with every state its table has, not only those among the rows that show: a row can go to any of them. */
function useEveryState(db: DatabasesState, row: ChosenRow): readonly ColumnLook[] {
  const s = stateColumn(row.looks), column = s < 0 ? null : row.columns[s]!;
  const [all, setAll] = useState<{ column: string; values: DbCell[] } | null>(null);
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api || !db.open || !db.table || !column) return undefined;
    let live = true;
    void api.query(db.open, laneValuesQuery({ name: db.table, columns: columnsOf(db) }, column)).then((r) => { if (live && r.ok) setAll({ column, values: r.rows.map((x) => x[0] ?? null) }); });
    return () => { live = false; };
  }, [db.open, db.table, column, row.values]); // eslint-disable-line react-hooks/exhaustive-deps
  const type = columnsOf(db).find((t) => t.name === column);
  const states = all && all.column === column && type ? statesOf(type, all.values) : undefined;
  return states ? row.looks.map((l, j) => (j === s ? { ...l, states } : l)) : row.looks;
}

function RowCard({ db, row: given, name, named, onEmail }: { db: DatabasesState; row: ChosenRow; name: string; named: boolean; onEmail: ((to: string) => void) | undefined }) {
  const types = columnsOf(db);
  const row = { ...given, looks: useEveryState(db, given) };
  const { columns, values, looks } = row;
  const typeOf = (j: number) => types.find((t) => t.name === columns[j]);
  const links = useLinks(db, columns, [values as DbCell[]], values);
  const who = useWho(db, row, links, name);
  const [editing, setEditing] = useState<number | null>(null);
  const title = titleColumn(columns, types), s = stateColumn(looks);
  const can = (j: number) => Number.isFinite(row.rowid) && !typeOf(j)?.works;
  const put = (j: number, v: DbCell) => db.setCell(row.rowid, columns[j]!, values[j] ?? null, v);
  const words = (j: number) => { const v = values[j] ?? null; return v === null || v === '' ? '' : links[j] ? linkWords(links[j]!, v) : wordsIn(v, looks[j]); };
  const state = s >= 0 ? choiceOf(looks[s]!.states, values[s] ?? null) : null;
  const due = dueSaid(row), done = s >= 0 && can(s) ? doneState(row) : null;
  // The name and the state are the head; the key is of use to few, so it comes last.
  const order = columns.map((_, j) => j).filter((j) => j !== s && j !== title && looks[j]?.look !== 'key');
  const last = columns.map((_, j) => j).filter((j) => looks[j]?.look === 'key');
  const field = (j: number, start: DbCell) => {
    const states = looks[j]?.states;
    if (links[j]) return <LinkInput database={links[j]!.database} to={links[j]!.to} start={linkId(start)} onDone={(id) => { setEditing(null); if (id !== undefined && id !== linkId(start)) void put(j, id); }} />;
    if (states) return <ChoiceInput start={editText(start)} choices={states} onDone={(text, _key, added) => {
      setEditing(null);
      if (text === null) return;
      const own = typeOf(j)?.choices;
      void (added && own?.length ? db.setChoices(columns[j]!, [...own, added]) : Promise.resolve(true)).then(() => put(j, typedValue(text, typeOf(j)?.type ?? '')));
    }} />;
    return <CellInput start={editText(start)} onDone={(text) => { setEditing(null); if (text !== null && text !== editText(start)) void put(j, typedValue(text, typeOf(j)?.type ?? '')); }} />;
  };
  const value = (j: number, said: React.ReactNode, className = 'db-one-value', color?: string) => {
    const tint = color ? { 'data-state': true, style: { '--choice': color } as React.CSSProperties } : {};
    if (editing === j) return <span className="db-one-value" data-editing>{field(j, values[j] ?? null)}</span>;
    return can(j)
      ? <button type="button" className={className} {...tint} aria-label={`Change ${columns[j]}: ${words(j) || 'empty'}`} data-empty={!words(j) || undefined} onClick={() => setEditing(j)}>{said}</button>
      : <span className={className} {...tint} data-empty={!words(j) || undefined}>{said}</span>;
  };
  const line = (j: number) => <div key={columns[j]} className="db-one-line" data-key={looks[j]?.look === 'key' || undefined}><dt>{columns[j]}</dt><dd>{value(j, words(j) || 'Empty')}</dd></div>;
  const source = Number.isFinite(row.rowid) && db.open && db.table ? { database: db.open, table: db.table, rowid: row.rowid, open: (t: string) => void db.choose(db.open!, t) } : undefined;
  return (
    <section className="db-one" aria-label={name}>
      {row.picture && <img className="db-one-picture" src={row.picture} alt="" />}
      {s >= 0 && (
        <p className="db-one-state">
          {value(s, <>{state && <i aria-hidden="true" />}{words(s) || `No ${columns[s]!.toLowerCase()}`}</>, 'db-one-where', state ? choiceColour(state.colour) ?? undefined : undefined)}
          {due && editing !== s && <span>{due}</span>}
        </p>
      )}
      <dl>
        {named && title >= 0 && line(title)}
        {order.map(line)}
        {last.map(line)}
      </dl>
      <div className="db-one-acts">
        {who && onEmail && <button type="button" className="one-pill" data-main title={who.address} onClick={() => onEmail(who.address)}>Email {who.name}</button>}
        {done && <button type="button" className="one-pill" data-main={!(who && onEmail) || undefined} onClick={() => void put(s, done)}>Mark as {done.toLowerCase()}</button>}
        {!(done && who && onEmail) && <button type="button" className="one-pill" onClick={() => useIn([rowParcel(name, row, words)])}>Use in…</button>}
      </div>
      {source && <LinkedFromList source={source} />}
    </section>
  );
}
