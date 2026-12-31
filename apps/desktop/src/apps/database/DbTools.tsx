import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { sendCommand } from '../../common/basics/commands';
import { useInEntry, type Parcel } from '../../common/between/handing';
import { tableOf } from '../../common/between/hand-table';
import { BAR_ICONS, Button, Dialog, OneBarEnd, OneBarTools, OneTool, Popover, PopoverTitle, ToolbarControls, ToolbarUndoFrom, useNoSide, useOneBar, useStepBack, ViewSwitch, type MenuEntry } from '../../ui';
import { DbFind } from './DbFind';
import { COND_OPS, editText, isSavedView, type Cond, type CondOp } from './db-view';
import type { DatabasesState, DbView } from './useDatabases';

/** The empty page's Import asks the sidebar, which holds the file picker. */
export const IMPORT_CSV = 'mobius-database-import-csv';

/** A table of a database, for another app ("Use in…"). Past what any app has room for, no more is read. */
export const tableParcel = (db: DatabasesState, name: string, table: string): Parcel => ({
  from: { title: table },
  table: async () => {
    const all = await db.tableRows(name, table, 3000);
    if (!all) throw new Error(`“${table}” could not be read.`);
    return tableOf([all.columns, ...all.rows.map((r) => r.map(editText))], true);
  },
});

/** Conditions on columns, all of which a row must meet to show: Airtable's filter, kept per table. */
function ConditionRows({ db, columns }: { db: DatabasesState; columns: readonly string[] }) {
  const [draft, setDraft] = useState<Cond[]>(db.prefs.where);
  // Another table, or a saved view opened: its conditions.
  useEffect(() => { setDraft(db.prefs.where); }, [db.table, db.applied]); // eslint-disable-line react-hooks/exhaustive-deps
  // Typing settles for a moment before the rows are read again.
  useEffect(() => {
    if (JSON.stringify(draft) === JSON.stringify(db.prefs.where)) return undefined;
    const t = window.setTimeout(() => db.setWhere(draft), 250);
    return () => window.clearTimeout(t);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  // Closed before it settled: what was typed counts all the same.
  const last = useRef({ draft, db });
  last.current = { draft, db };
  useEffect(() => () => { const { draft: now, db: at } = last.current; if (JSON.stringify(now) !== JSON.stringify(at.prefs.where)) at.setWhere(now); }, []);
  const set = (i: number, change: Partial<Cond>) => setDraft((d) => d.map((c, j) => (j === i ? { ...c, ...change } : c)));
  return (
    <>
      {draft.length === 0 && <p className="db-cond-none">No conditions. Every row shows.</p>}
      {draft.map((c, i) => {
        const needs = COND_OPS.find((o) => o.op === c.op)?.needsValue ?? true;
        return (
          <div key={i} className="db-cond" role="group" aria-label={`Condition ${i + 1}`}>
            <span className="db-cond-and">{i === 0 ? 'Where' : 'and'}</span>
            <select aria-label="Column" value={c.column} onChange={(e) => set(i, { column: e.target.value })}>
              {columns.map((col) => <option key={col} value={col}>{col}</option>)}
            </select>
            <select aria-label="Test" value={c.op} onChange={(e) => set(i, { op: e.target.value as CondOp })}>
              {COND_OPS.map((o) => <option key={o.op} value={o.op}>{o.name}</option>)}
            </select>
            {needs ? <input aria-label="Value" placeholder="Value" value={c.value} onChange={(e) => set(i, { value: e.target.value })} /> : <span className="db-cond-gap" />}
            <button type="button" className="strip-btn" aria-label={`Remove condition ${i + 1}`} title="Remove" onClick={() => setDraft((d) => d.filter((_, j) => j !== i))}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" /></svg>
            </button>
          </div>
        );
      })}
      <div className="db-cond-foot">
        <button type="button" className="btn" disabled={columns.length === 0 || draft.length >= 20} onClick={() => setDraft((d) => [...d, { column: columns[0]!, op: 'contains', value: '' }])}>Add condition</button>
        {draft.length > 0 && <button type="button" className="btn" onClick={() => setDraft([])}>Clear all</button>}
      </div>
    </>
  );
}

/** The conditions from their button over the table, with how many are on. */
export function Conditions({ db, columns }: { db: DatabasesState; columns: readonly string[] }) {
  const active = db.prefs.where.filter((c) => columns.includes(c.column) && (!COND_OPS.find((o) => o.op === c.op)?.needsValue || c.value.trim() !== '')).length;
  return (
    <Popover label="Conditions" className="db-conds"
      trigger={
        <button type="button" className="strip-btn db-cond-btn" aria-label={active ? `Conditions, ${active} on` : 'Conditions'} title="Show only rows that meet conditions" data-on={active > 0 || undefined}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 5h13l-5 6v4.5l-3 1.5v-6z" /></svg>
          {active > 0 && <span className="db-cond-count">{active}</span>}
        </button>
      }>
      <PopoverTitle>Show rows where</PopoverTitle>
      <ConditionRows db={db} columns={columns} />
    </Popover>
  );
}

/** The ways a table shows, switched between all day. */
export const VIEWS: { id: DbView; name: string }[] = [{ id: 'data', name: 'Data' }, { id: 'board', name: 'Board' }, { id: 'gallery', name: 'Gallery' }, { id: 'calendar', name: 'Calendar' }];
/** The same with the Desk on, in the bar and in words for what is seen. */
const DESK_VIEWS: readonly { id: DbView; label: string; title: string }[] = [
  { id: 'data', label: 'Table', title: 'Table: a row to a line' }, { id: 'board', label: 'Board', title: 'Board: a card to a row, in lanes' },
  { id: 'gallery', label: 'Pictures', title: 'Pictures: a card to a row, its picture on top' }, { id: 'calendar', label: 'Calendar', title: 'Calendar: the rows on their days' },
];
/** Pages of a table opened now and then, from its name: each takes the place of the views until Done. */
export const PAGES: { id: DbView; name: string; row: string }[] = [{ id: 'structure', name: 'Columns', row: 'Columns…' }, { id: 'form', name: 'New row', row: 'Fill in a form…' }, { id: 'sql', name: 'SQL', row: 'Work in SQL…' }];

const savedHere = (db: DatabasesState) => {
  const mine = db.views.filter((v) => v.table === db.table);
  return { mine, current: mine.find((v) => isSavedView(v, db.view, db.browse, db.prefs)) };
};

/** The views saved for the open table: open one, save what is on screen under a name, or remove one. */
function SavedList({ db, onDone }: { db: DatabasesState; onDone: () => void }) {
  const [name, setName] = useState('');
  const { mine, current } = savedHere(db);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (await db.saveView(name)) { setName(''); onDone(); }
  };
  return (
    <>
      {mine.length === 0 && <p className="db-cond-none">None yet. Set a filter, conditions or a sort, then save it here.</p>}
      <ul className="db-saved-list" aria-label="Saved views">
        {mine.map((v) => (
          <li key={v.id}>
            <button type="button" className="db-saved-open" aria-current={current?.id === v.id ? 'true' : undefined} onClick={() => { db.openView(v.id); onDone(); }}>
              <span className="db-name">{v.name}</span><span className="db-count">{[...VIEWS, ...PAGES].find((x) => x.id === v.show)?.name}</span>
            </button>
            <button type="button" className="strip-btn" aria-label={`Remove the view ${v.name}`} title="Remove" onClick={() => void db.removeView(v.id)}>
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" /></svg>
            </button>
          </li>
        ))}
      </ul>
      <form className="db-saved-new" onSubmit={(e) => void save(e)}>
        <input aria-label="Name for this view" placeholder="Name for this view" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn primary" disabled={!name.trim()}>Save</button>
      </form>
    </>
  );
}

/** A list's views are its team's. */
const savedTitle = (db: DatabasesState) => (db.list.find((d) => d.name === db.open)?.list === true ? 'Views your team shares' : 'Saved views');

/** The saved views from their button over the table. */
function SavedViews({ db }: { db: DatabasesState }) {
  const [open, setOpen] = useState(false);
  const { current } = savedHere(db);
  return (
    <Popover label="Saved views" className="db-saved" open={open} onOpenChange={setOpen}
      trigger={
        <button type="button" className="strip-btn bar-tool-btn db-saved-btn" aria-label={current ? `Saved views, showing ${current.name}` : 'Saved views'} title="Open a saved view, or save this one" data-on={current !== undefined || undefined}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 3.5h9v13L10 13.5l-4.5 3z" /></svg>
          <span>{current ? current.name : 'Views'}</span>
        </button>
      }>
      <PopoverTitle>{savedTitle(db)}</PopoverTitle>
      <SavedList db={db} onDone={() => setOpen(false)} />
    </Popover>
  );
}

/** The one column a way of showing the table goes by: a board's groups, the pictures, the calendar's days. */
export interface ColumnPick { label: string; value: string | null; columns: readonly string[]; /** Whether it can go by none. */ none: boolean; pick: (column: string) => void }

const NO_ADD: readonly MenuEntry[] = [];
/**
 * The open table's controls: how it shows, and that view's own tools. On one of its pages, the page's name and the way back.
 * With the Desk on, the ways of showing it are in the bar, everything else is under its name, and rows are found in
 * words at the foot.
 */
export function DbTools({ db, children, by, add = NO_ADD, from = 'data' }: { db: DatabasesState; children?: ReactNode; by?: ColumnPick; /** The way of showing the table that Done goes back to. */ from?: DbView; /** What Add makes here, first: a row, a column. */ add?: readonly MenuEntry[] }) {
  const one = useOneBar(), desk = useNoSide();
  const [ask, setAsk] = useState<'conditions' | 'saved' | 'column' | null>(null);
  const page = PAGES.find((p) => p.id === db.view);
  // With the Desk on the way back is the button at the top left, which says the table's name.
  useStepBack('database', desk && page && db.table ? { label: db.table, run: () => db.show(from) } : null);
  const back = page && !desk && <button type="button" className="btn db-page-done" onClick={() => db.show(from)}>Done</button>;
  const rows = VIEWS.some((v) => v.id === db.view);
  const names = db.list.find((d) => d.name === db.open)?.tables.find((t) => t.name === db.table)?.columns.map((c) => c.name) ?? [];
  const own = rows && <>
    <Conditions db={db} columns={names} />
    {by && (
      <label className="db-board-group">
        <span>{by.label}</span>
        <select aria-label={by.label} value={by.value ?? ''} onChange={(e) => by.pick(e.target.value)}>
          {by.none && <option value="">None</option>}
          {by.columns.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
    )}
    {children}
  </>;
  // The one-row bar has Add and Share; how the table shows, and what of it, stands over the table.
  if (one) {
    const send = (format: 'csv' | 'xlsx') => () => { if (db.open && db.table) void db.exportTable(db.open, db.table, format); };
    const share: MenuEntry[] = [useInEntry(() => (db.open && db.table ? tableParcel(db, db.open, db.table) : null), { detail: 'The table, with all its rows' }), { label: 'Export as Excel', run: send('xlsx') }, { label: 'Export as CSV', run: send('csv') }];
    const pages: MenuEntry[] = PAGES.map((p) => ({ label: p.row, run: () => db.show(p.id) }));
    const { mine, current } = savedHere(db);
    const under: MenuEntry[] = !desk ? pages : [
      ...pages,
      ...(rows ? [{ label: 'Conditions…', separated: true, run: () => setAsk('conditions') }] : []),
      ...(rows && by ? [{ label: `${by.label}…`, ...(by.value ? { detail: by.value } : {}), run: () => setAsk('column') }] : []),
      ...(rows && db.canSaveViews ? [...mine.map((v, i): MenuEntry => ({ label: v.name, checked: current?.id === v.id, separated: i === 0, run: () => db.openView(v.id) })), { label: 'Saved views…', run: () => setAsk('saved') }] : []),
      // Named as in the window's own menu, which has them too, so each is there once.
      { ...share[0]!, separated: true }, { label: 'Export table as CSV', run: send('csv') }, { label: 'Export table as Excel (.xlsx)', run: send('xlsx') },
    ];
    return <>
      {db.undo && <ToolbarUndoFrom undo={() => void db.undoLast()} canRedo={false} />}
      {db.table && !desk && <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: export this table', icon: BAR_ICONS.share, menu: share }} /></OneBarEnd>}
      <OneBarTools app="database" add={[...add, { label: 'Table…', separated: add.length > 0, run: () => sendCommand('new-table') }, { label: 'Import a CSV file…', run: () => window.dispatchEvent(new Event(IMPORT_CSV)) }]}
        {...(desk && db.table && rows ? { modes: { label: 'View', now: db.view, items: DESK_VIEWS, choose: (id: string) => db.show(id as DbView) } } : {})}
        name={db.table ? under : undefined}
        tools={[{ label: 'View', entries: (desk ? DESK_VIEWS.map((v) => ({ id: v.id, name: v.label })) : VIEWS).map((v) => ({ label: `${v.name} view`, checked: db.view === v.id, run: () => db.show(v.id) })) }]} />
      {(!desk || page) && <div className="db-over" role="group" aria-label="How the table shows">
        {page ? <h2 className="db-page-name">{page.name}</h2> : <ViewSwitch label="View" views={VIEWS} value={db.view} onChange={db.show} />}
        <span className="db-over-own">{back}{own}{db.table && rows && db.canSaveViews && <SavedViews db={db} />}</span>
      </div>}
      {desk && db.table && rows && <DbFind key={`${db.open}/${db.table}`} db={db} onEdit={() => setAsk('conditions')} />}
      {ask === 'conditions' && <Dialog open onOpenChange={(o) => { if (!o) setAsk(null); }} title="Show rows where" className="db-ask" actions={<Button kind="primary" onClick={() => setAsk(null)}>Done</Button>}><ConditionRows db={db} columns={names} /></Dialog>}
      {ask === 'saved' && <Dialog open onOpenChange={(o) => { if (!o) setAsk(null); }} title={savedTitle(db)} className="db-ask" actions={<Button onClick={() => setAsk(null)}>Done</Button>}><SavedList db={db} onDone={() => setAsk(null)} /></Dialog>}
      {ask === 'column' && by && (
        <Dialog open onOpenChange={(o) => { if (!o) setAsk(null); }} title={by.label} className="db-ask" actions={<Button onClick={() => setAsk(null)}>Cancel</Button>}>
          <ul className="db-saved-list" aria-label={by.label}>
            {[...(by.none ? [''] : []), ...by.columns].map((c) => <li key={c}><button type="button" className="db-saved-open" aria-current={(by.value ?? '') === c ? 'true' : undefined} onClick={() => { by.pick(c); setAsk(null); }}><span className="db-name">{c || 'None'}</span></button></li>)}
          </ul>
        </Dialog>
      )}
    </>;
  }
  return (
    <ToolbarControls label="Database">
      {own}
      {db.table && rows && db.canSaveViews && <SavedViews db={db} />}
      {rows && <span className="db-tools-sep" aria-hidden="true" />}
      <ViewSwitch label="View" views={[...VIEWS, ...PAGES]} value={db.view} onChange={db.show} />
    </ToolbarControls>
  );
}
