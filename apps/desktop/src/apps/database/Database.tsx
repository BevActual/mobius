import { FromMobius } from '../../common/between/FromMobius';
import { useIn, useInEntry, type Parcel } from '../../common/between/handing';
import { tableOf } from '../../common/between/hand-table';
import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { onCommand, sendCommand } from '../../common/basics/commands';
import { KEPT_EVENT, keepTurn, keptTurns, turnId } from '../../review/ReviewStrip';
import { TURN_SHOWN_EVENT, turnShown } from '../../review/shown-turn';
import { isNotesFailure, type DbCell, type DbChoice, type DbColumn, type DbResult, type WorkbookInfo } from '@mobius/shared';
import { ChoiceChip, ChoiceInput, ChoicesDialog, choiceColour } from './DbChoices';
import { LinkChip, LinkDialog, LinkInput, linkId } from './DbLinks';
import { pastedCells, databaseFile, databaseLabel, databaseOfFile, isSavedView, calendarColumnFor, coverColumnFor, dayOf, formColumns, monthDays, monthOf, withDay, choiceOf, choicesFrom, choiceValuesQuery, laneValuesQuery, showCell, BOARD_ROWS, boardGroupFor, boardLanes, boardQuery, columnKind, type ColumnKind, COLUMN_TYPES, COND_OPS, SUMMARIES, type Cond, type CondOp, type Summary, columnDecimals, createdQuery, editText, ROWID, typedValue, nextSort, PAGE_ROWS, pageLine, quoteIdent, sheetToCsv, showCellIn, structureQuery, toCsv, type Browse } from './db-view';
import { looksOf, stateColumn, titleColumn, wordsIn, type ColumnLook } from './db-look';
import type { DatabasesState, DbView } from './useDatabases';
import { ownColumns, saysOf } from './db-works';
import { WorkCard } from './DbWorkCard';
import { ReviewActions, WhyThis } from '../../review/ReviewBar';
import { EmptyState } from '../../common/basics/EmptyState';
import { SheetPreview } from '../../common/library/StartChoices';
import { DATABASE_STARTS } from '../../common/library/starts';
import { ContextMenu, type ContextMenuItem } from '../../common/basics/ContextMenu';
import { useFolderSharing } from '../../common/people/folder-sharing';
import { BAR_ICONS, Button, Checkbox, OneBarEnd, OneBarTools, OneTool, useListPlace, useOneBar, ToolbarUndoFrom, type MenuEntry, Dialog, PanelLayout, Popover, PopoverTitle, SidebarSearch, ToolbarControls, UndoToast, ViewSwitch, type PanelSpec } from '../../ui';
import { SideNew } from '../../common/library/SideNew';
import { GuestList } from '../../common/people/GuestList';
import { makeGuest, type Guest } from '../../common/people/guest-pages';
import './database.css';
import { afterPaint } from '../../ui/frame';

/** The empty page's Import asks the sidebar, which holds the file picker. */
const IMPORT_CSV = 'mobius-database-import-csv';

const DbIcon = () => <svg viewBox="0 0 20 20" aria-hidden="true"><ellipse cx="10" cy="5.5" rx="6" ry="2.5" /><path d="M4 5.5v9c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-9M4 10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5" /></svg>;
/** A list: a database a team changes at once. */
const ListIcon = () => <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="4" width="13" height="12" rx="2" /><path d="M6.5 8h.01M9 8h4.5M6.5 12h.01M9 12h4.5" /></svg>;
const ViewIcon = () => <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="3.5" width="5.5" height="5.5" rx="1" /><rect x="11" y="3.5" width="5.5" height="5.5" rx="1" /><rect x="3.5" y="11" width="13" height="5.5" rx="1" /></svg>;
const TableIcon = () => <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="4.5" width="13" height="11" rx="2" /><path d="M3.5 8.5h13M8.5 8.5v7" /></svg>;
const MoreIcon = () => <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="5" cy="10" r="1.2" /><circle cx="10" cy="10" r="1.2" /><circle cx="15" cy="10" r="1.2" /></svg>;

/** Copy text, and say so on the page for a moment. */
function useCopied(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  return [copied, (text) => { void navigator.clipboard?.writeText(text).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); }); }];
}

/** Asks before something that cannot be undone: deleting a database or a table. */
function Confirm({ label, line, onCancel, onConfirm }: { label: string; line: string; onCancel: () => void; onConfirm: () => void }) {
  return (
    <div className="db-confirm" role="alertdialog" aria-label={label} onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); }}>
      <p><b>{label}</b><br />{line}</p>
      <div className="db-confirm-actions">
        <button type="button" className="btn" autoFocus onClick={onCancel}>Cancel</button>
        <button type="button" className="btn danger" onClick={onConfirm}>Delete</button>
      </div>
    </div>
  );
}

type Menu = { x: number; y: number; db: string; table?: string };
type Asking = { db: string; table?: string };

/** The databases, the open one's tables, and making or importing one. */
/** Dashboards (the `views` mode, folded into Database): dashboards of live tiles, listed under the databases. */
export interface SidebarViews { pages: readonly { path: string; title: string }[]; current: string | null; changed?: ReadonlySet<string>; onOpen: (path: string, title: string) => void; onNew: () => void }

/** A table of a database, for another app ("Use in…"). Past what any app has room for, no more is read. */
const tableParcel = (db: DatabasesState, name: string, table: string): Parcel => ({
  from: { title: table },
  table: async () => {
    const all = await db.tableRows(name, table, 3000);
    if (!all) throw new Error(`“${table}” could not be read.`);
    return tableOf([all.columns, ...all.rows.map((r) => r.map(editText))], true);
  },
});

export function DatabaseSidebar({ db, pin, changed, views, forms, onDatabase }: { /** Forms, kept here with the answers they gather (guest-pages.ts). */ forms?: Guest; db: DatabasesState; pin: ReactNode; changed?: ReadonlySet<string>; views?: SidebarViews; /** A database or table chosen here, while a view is open: back to the tables. */ onDatabase?: () => void }) {
  const choose = (name: string, table?: string) => { onDatabase?.(); return db.choose(name, table); };
  const [formFolder, setFormFolder] = useState(false);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [asList, setAsList] = useState(false);
  const one = useOneBar();
  // Sharing is a folder's: a list in a folder shares that folder; one beside the others first moves into a folder of
  // its own name, which is then shared.
  const sharing = useFolderSharing();
  const shareEntries = (name: string): ContextMenuItem[] => {
    const at = name.indexOf('/');
    if (at > 0) return sharing.entries(`databases/${name.slice(0, at)}`);
    const offered = sharing.entries(`databases/${name}`).find((e) => 'label' in e && e.label === 'Share…');
    if (!offered || !('run' in offered)) return [];
    return [{ label: 'Share…', separated: true, run: () => void db.rename(name, `${name}/${name}`).then((moved) => { if (moved) offered.run(); }) }];
  };
  const [menu, setMenu] = useState<Menu | null>(null);
  const [renaming, setRenaming] = useState<Asking | null>(null);
  const [deleting, setDeleting] = useState<Asking | null>(null);
  const [makingTable, setMakingTable] = useState<string | null>(null);
  useEffect(() => onCommand('new-table', () => { if (db.open) setMakingTable(db.open); }), [db.open]);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { const go = () => file.current?.click(); window.addEventListener(IMPORT_CSV, go); return () => window.removeEventListener(IMPORT_CSV, go); }, []);
  useEffect(() => onCommand('new-database', () => setNaming(true)), []);
  // Import from Sheets: the workbooks and their sheets to choose from.
  const [books, setBooks] = useState<WorkbookInfo[] | null>(null);
  const pickSheet = async () => {
    const got = await window.mobius.sheets?.list();
    setBooks(got && !isNotesFailure(got) ? got : []);
  };
  const importSheet = async (workbook: string, sheet: string) => {
    setBooks(null);
    const got = await window.mobius.sheets?.read(workbook, sheet);
    if (!got || isNotesFailure(got)) { db.setMessage(got ? got.message : 'Sheets is not available.'); return; }
    await db.importFile(new File([sheetToCsv(got.values)], `${sheet}.csv`, { type: 'text/csv' }));
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await db.create(name, asList)) { setNaming(false); setName(''); setAsList(false); }
  };
  const copyTable = async (d: string, t: string) => {
    const csv = await db.tableCsv(d, t);
    if (csv !== null) await navigator.clipboard?.writeText(csv);
  };
  const items = (m: Menu): ContextMenuItem[] => m.table
    ? [
        { action: 'open', label: 'Open', keys: 'Enter', run: () => void choose(m.db, m.table) },
        { action: 'copy', label: 'Copy as CSV', run: () => void copyTable(m.db, m.table!) },
        { label: 'Use in…', run: () => useIn([tableParcel(db, m.db, m.table!)]) },
        { label: 'Export as CSV', run: () => void db.exportTable(m.db, m.table!, 'csv') },
        { label: 'Export as Excel (.xlsx)', run: () => void db.exportTable(m.db, m.table!, 'xlsx') },
        { action: 'rename', label: 'Rename…', keys: 'F2', run: () => setRenaming({ db: m.db, table: m.table }) },
        { action: 'delete', label: 'Delete table…', keys: 'Delete', danger: true, separated: true, run: () => setDeleting({ db: m.db, table: m.table }) },
      ]
    : [
        { label: 'New table…', run: () => setMakingTable(m.db) },
        { label: 'Import a CSV file…', run: () => { if (db.open !== m.db) void choose(m.db).then(() => file.current?.click()); else file.current?.click(); } },
        db.list.find((d) => d.name === m.db)?.list
          ? { label: 'Keep as a plain database', separated: true, run: () => void db.setKind(m.db, false) }
          : { label: 'Keep as a list for a team', separated: true, run: () => void db.setKind(m.db, true) },
        ...(db.list.find((d) => d.name === m.db)?.list ? shareEntries(m.db) : []),
        { label: 'Delete database…', keys: 'Delete', danger: true, separated: true, run: () => setDeleting({ db: m.db }) },
      ];
  const openMenu = (e: React.MouseEvent, at: Omit<Menu, 'x' | 'y'>, fromButton = false) => {
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    setMenu(fromButton ? { ...at, x: r.left, y: r.bottom + 4 } : { ...at, x: e.clientX, y: e.clientY });
  };
  /** Shift+F10 or the menu key opens a row's menu, as right-click does; F2 renames a table, Delete asks to delete. */
  const menuKey = (e: React.KeyboardEvent, at: Omit<Menu, 'x' | 'y'>) => {
    if (e.key === 'F2' && at.table) { e.preventDefault(); setRenaming({ db: at.db, table: at.table }); return; }
    if (e.key === 'Delete') { e.preventDefault(); setDeleting(at.table ? { db: at.db, table: at.table } : { db: at.db }); return; }
    if (!((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu')) return;
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({ ...at, x: r.left + 12, y: r.bottom + 4 });
  };
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const hit = (text: string) => !q || text.toLowerCase().includes(q);
  const shownDbs = db.list.filter((d) => hit(d.name) || d.tables.some((t) => hit(t.name)));
  const rowsIn = (d: string) => db.list.find((x) => x.name === d)?.tables.reduce((n, t) => n + Math.max(0, t.rows), 0) ?? 0;
  return (
    <aside className="side db-side" aria-label="Tables">
      {/* In Views, and with the one-row bar, the list holds its own New row (else the frame gives Database's); then the search every app's list has. */}
      {(one || onDatabase) && <SideNew item="database" onNew={() => { onDatabase?.(); setNaming(true); }} others={[
        ...(forms ? [{ label: 'New form', icon: forms.icon, run: () => void makeGuest(forms, forms.showing ? forms.state.page?.path.split('/')[0] : null) }] : []),
        ...(views ? [{ label: 'New dashboard', icon: <ViewIcon />, run: views.onNew }] : []),
        ...(forms ? [{ label: 'New folder for forms…', icon: BAR_ICONS.newFolder, separated: true, run: () => setFormFolder(true) }] : []),
      ]} />}
      <SidebarSearch label={views ? 'Search databases, forms and dashboards' : 'Search databases and tables'} value={query} onChange={setQuery} />
      <div className="side-head">
        <span className="side-title">Databases</span>
        <span className="side-actions">
          {pin}
          <button type="button" className="strip-btn" aria-label="Import a CSV file" title="Import a CSV file as a table" onClick={() => file.current?.click()}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v9M6.5 8.5 10 12l3.5-3.5M4 14v2.5h12V14" /></svg>
          </button>
          <button type="button" className="strip-btn" aria-label="Import a sheet" title="Import a sheet from Sheets as a table" aria-expanded={books !== null} onClick={() => (books ? setBooks(null) : void pickSheet())}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="4" width="13" height="12" rx="2" /><path d="M3.5 8h13M3.5 12h13M8 4v12" /></svg>
          </button>
        </span>
      </div>
      <input ref={file} type="file" accept=".csv,text/csv" hidden aria-label="CSV file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void db.importFile(f); }} />
      {books !== null && (
        <div className="db-pick" role="group" aria-label="Import a sheet">
          {books.length === 0 && <p className="design-hint">No workbooks in Sheets yet.</p>}
          {books.flatMap((b) => b.sheets.map((s) => (
            <button key={`${b.name}/${s}`} type="button" className="db-table" onClick={() => void importSheet(b.name, s)}>
              <span>{b.name} › {s}</span>
            </button>
          )))}
        </div>
      )}
      {naming && (
        <form className="notes-name" onSubmit={(e) => void submit(e)}>
          <input autoFocus aria-label="Database name" placeholder="Database name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(false); }} />
          <button type="submit" className="btn primary">Create</button>
          <span className="db-as-list" title="A list is kept so that people sharing it can change it at the same time: their rows and cells merge. It holds plain tables only.">
            <Checkbox label="A list a team can edit together" checked={asList} onChange={setAsList} />
          </span>
        </form>
      )}
      {db.list.length === 0 && !naming && (
        <p className="side-empty">No databases yet.</p>
      )}
      <ul className="db-list" aria-label="Databases">
        {q && shownDbs.length === 0 && <li className="db-none">No matches</li>}
        {shownDbs.map((d) => (
          <li key={d.name} className="db-item">
            <div className="db-line">
              <button type="button" className="note-row db-row" aria-current={!onDatabase && db.open === d.name && !db.table ? 'page' : undefined} data-open={db.open === d.name || undefined} data-changed={changed?.has(d.name) || undefined}
                onClick={() => void choose(d.name)} onContextMenu={(e) => openMenu(e, { db: d.name })} onKeyDown={(e) => menuKey(e, { db: d.name })}>
                {d.list ? <ListIcon /> : <DbIcon />}
                <span className="db-name">{databaseLabel(d.name)}</span>{d.list && <span className="db-kind">List</span>}
              </button>
              <button type="button" className="db-more" aria-label={`More for ${d.name}`} aria-haspopup="menu" aria-expanded={menu?.db === d.name && !menu.table} title="More (Shift+F10)" onClick={(e) => openMenu(e, { db: d.name }, true)}><MoreIcon /></button>
            </div>
            {deleting?.db === d.name && !deleting.table && (
              <Confirm label={`Delete “${d.name}”?`} line={`Its ${d.tables.length === 1 ? 'table' : `${d.tables.length} tables`} and ${rowsIn(d.name).toLocaleString()} ${rowsIn(d.name) === 1 ? 'row' : 'rows'} go too. This can’t be undone.`}
                onCancel={() => setDeleting(null)} onConfirm={() => { setDeleting(null); void db.remove(d.name); }} />
            )}
            {makingTable === d.name && (
              <form className="notes-name db-rename" onSubmit={(e) => { e.preventDefault(); const t = String(new FormData(e.currentTarget).get('name') ?? ''); void db.newTable(d.name, t).then((ok) => { if (ok) setMakingTable(null); }); }}>
                <input autoFocus name="name" aria-label="New table name" placeholder="Table name" maxLength={60} onKeyDown={(e) => { if (e.key === 'Escape') setMakingTable(null); }} />
                <button type="submit" className="btn primary">Create</button>
              </form>
            )}
            {(db.open === d.name || (q && d.tables.some((t) => hit(t.name)))) && (
              <ul className="db-tables" aria-label={`Tables in ${d.name}`}>
                {d.tables.length === 0 && <li className="db-none">No tables yet</li>}
                {d.tables.filter((t) => hit(t.name) || hit(d.name)).map((t) => (
                  <li key={t.name}>
                    {renaming?.db === d.name && renaming.table === t.name ? (
                      <form className="notes-name db-rename" onSubmit={(e) => { e.preventDefault(); const to = String(new FormData(e.currentTarget).get('name') ?? ''); void db.renameTable(d.name, t.name, to).then((ok) => { if (ok) setRenaming(null); }); }}>
                        <input autoFocus name="name" aria-label={`New name for ${t.name}`} defaultValue={t.name} maxLength={60} onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null); }} />
                        <button type="submit" className="btn primary">Rename</button>
                      </form>
                    ) : (
                      <div className="db-line">
                        <button type="button" className="db-table" aria-current={!onDatabase && db.table === t.name ? 'page' : undefined} title={t.columns.map((c) => `${c.name} ${c.type}`.trim()).join(', ')}
                          onClick={() => void choose(d.name, t.name)} onContextMenu={(e) => openMenu(e, { db: d.name, table: t.name })} onKeyDown={(e) => menuKey(e, { db: d.name, table: t.name })}>
                          <TableIcon />
                          <span className="db-name">{t.name}</span><span className="db-count">{t.rows < 0 ? '' : t.rows.toLocaleString()}</span>
                        </button>
                        <button type="button" className="db-more" aria-label={`More for ${t.name}`} aria-haspopup="menu" aria-expanded={menu?.table === t.name} title="More (Shift+F10)" onClick={(e) => openMenu(e, { db: d.name, table: t.name }, true)}><MoreIcon /></button>
                      </div>
                    )}
                    {deleting?.db === d.name && deleting.table === t.name && (
                      <Confirm label={`Delete the table “${t.name}”?`} line={`Its ${t.rows === 1 ? 'row goes' : `${Math.max(0, t.rows).toLocaleString()} rows go`} too. This can’t be undone.`}
                        onCancel={() => setDeleting(null)} onConfirm={() => { setDeleting(null); void db.dropTable(d.name, t.name); }} />
                    )}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {forms && <GuestList guest={forms} title="Forms" query={query} naming={formFolder} onNamed={() => setFormFolder(false)} />}
      {views && (
        <>
          <div className="side-head">
            <span className="side-title">Dashboards</span>
            <span className="side-actions">
              <button type="button" className="strip-btn" aria-label="New dashboard" title="New dashboard: live tiles from your other apps" onClick={views.onNew}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" /></svg>
              </button>
            </span>
          </div>
          <ul className="db-list" aria-label="Dashboards">
            {views.pages.length === 0 && <li className="db-none">No dashboards yet</li>}
            {views.pages.filter((v) => hit(v.title)).map((v) => (
              <li key={v.path} className="db-item">
                <button type="button" className="note-row db-row" aria-current={views.current === v.path ? 'page' : undefined} data-changed={views.changed?.has(v.path) || undefined} onClick={() => views.onOpen(v.path, v.title)}>
                  <ViewIcon />
                  <span className="db-name">{v.title || 'Untitled'}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {sharing.problem && <p className="field-error" role="alert">{sharing.problem} <button type="button" className="review-btn" onClick={sharing.clearProblem}>OK</button></p>}
      {sharing.dialogs}
      {menu && createPortal(<ContextMenu x={menu.x} y={menu.y} label={menu.table ?? menu.db} items={items(menu)} onClose={() => setMenu(null)} />, document.body)}
      <FromMobius items={db.list.filter((d) => changed?.has(d.name)).map((d) => ({ key: d.name, name: d.name, current: db.open === d.name, onOpen: () => void choose(d.name) }))} />
    </aside>
  );
}

/** Keep or discard what Mobius changed in a database in its last turn: the whole file goes back. */
function useDbReview(review: { conversation: string } | null | undefined, name: string | null, list: boolean | undefined, problem: (text: string) => void) {
  const [kept, setKept] = useState(false);
  useEffect(() => {
    let live = true;
    const check = async () => {
      if (!review) { setKept(false); return; }
      const last = await window.mobius.changes?.lastTurn(review.conversation).catch(() => null);
      const id = last && 'checkpoint' in last ? turnId(review.conversation, last.checkpoint) : null;
      if (live) setKept(id !== null && keptTurns('database').includes(id));
    };
    void check();
    window.addEventListener(KEPT_EVENT, check);
    // The next turn's changes, with this one's still in front.
    window.addEventListener(TURN_SHOWN_EVENT, check);
    return () => { live = false; window.removeEventListener(KEPT_EVENT, check); window.removeEventListener(TURN_SHOWN_EVENT, check); };
  }, [review?.conversation, name]); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = async () => {
    if (!review) return;
    const id = await turnShown(review.conversation, 'database');
    if (id) keepTurn(id, 'database');
    setKept(true);
  };
  const discard = async () => {
    if (!review || !name) return;
    // Its links and the columns that work themselves out are kept beside it: they go back with the rows, unless those stay.
    const last = await window.mobius.changes.lastTurn(review.conversation).catch(() => null);
    const own = databaseFile(name, list);
    const beside = (last && 'files' in last ? last.files : []).filter((f) => f !== own && f.startsWith('databases/') && databaseOfFile(f.slice('databases/'.length)) === name);
    const paths = last && 'files' in last && beside.length > 0 && !last.files.includes(own) ? beside : [own, ...beside];
    let result: Awaited<ReturnType<typeof window.mobius.changes.undoFile>> | null = null;
    for (const path of paths) {
      result = await window.mobius.changes.undoFile(review.conversation, path).catch(() => null);
      if (!result?.ok) break;
    }
    if (!result || !result.ok) problem(result && 'later' in result ? 'You changed this database after Mobius did, so it stays as it is: putting it back would lose your changes too.' : result ? result.error : 'This database could not be put back. Try once more.');
  };
  return { show: Boolean(review) && !kept, keep, discard };
}

/** What the Data view's grid needs to change its rows: typing a cell's new value, and a cell's menu. */
type At = { row: number; col: number };
interface GridEdit {
  save: (row: number, col: number, text: string) => Promise<boolean>;
  menu: (e: React.MouseEvent | React.KeyboardEvent, row: number, col: number) => void;
  editing: At | null; setEditing: (at: At | null) => void;
  /** The one cell the grid's Tab stop lands on; the arrow keys move it. */
  active: At; setActive: (at: At) => void;
  onKey: (e: React.KeyboardEvent) => void;
  /** Cells pasted from Sheets or Excel (tab-separated text), from the active cell. */
  paste?: (text: string) => void;
  /** A choice typed into a pick-list cell that it did not have yet: added to its column. */
  addChoice?: (col: number, choice: DbChoice) => Promise<boolean>;
  /** A value kept as it is (a linked row's number), not typed. */
  saveValue?: (row: number, col: number, value: DbCell) => Promise<boolean>;
  /** Opens the card of a column that works itself out, in place of typing in its cells. */
  openWork?: (column: string) => void;
}

/** A link column as the grid shows it: the table it points at, and the names of the rows on the page. */
type GridLink = { database: string; to: string; labels: Readonly<Record<string, string>> };

/** A link cell: the linked row's name as a chip, or its number marked as gone when that row is no longer there. */
function LinkCell({ link, v }: { link: GridLink; v: DbCell }) {
  if (v === null || v === '') return null;
  const id = linkId(v);
  const label = id !== null ? link.labels[String(id)] : undefined;
  if (id === null) return <LinkChip label={editText(v)} unfound />;
  return label !== undefined ? <LinkChip label={label} /> : <LinkChip label={`#${editText(v)}`} gone />;
}

/** One cell being typed into: Enter or leaving it keeps the text, Escape puts it back. */
function CellInput({ start, onDone }: { start: string; onDone: (text: string | null, byKey: boolean) => void }) {
  const done = useRef(false);
  const finish = (text: string | null, byKey = false) => { if (!done.current) { done.current = true; onDone(text, byKey); } };
  return (
    <input className="db-cell-input" size={1} autoFocus aria-label="Cell value" defaultValue={start} onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); finish(e.currentTarget.value, true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null, true); } }} />
  );
}

/** Rows as a table. With `onSort`, a column's heading sorts by it; with `edit`, a double-click changes a cell. */
/** What the Data view's grid needs to change its columns: a heading's menu, renaming one in place, and a new one at the end. */
interface GridHead {
  menu: (e: React.MouseEvent, column: string) => void;
  renaming: string | null;
  rename: (from: string, to: string | null) => void;
  /** The new column's name and kind, typed in a heading at the end while it is added. */
  adding: ReactNode;
}

function Grid({ columns, rows, sort, onSort, edit, head, foot, choices = [], links = [], looks = [], works = [], picked, raw }: { /** What each column that works itself out does; undefined for the rest. */ works?: readonly (DbColumn['works'] | undefined)[]; /** The column whose card is open. */ picked?: string | null; /** How each column's values are drawn (db-look.ts); without it, as they are. */ looks?: readonly ColumnLook[]; /** What a statement gave, as the database says it: an empty cell reads NULL. */ raw?: boolean; columns: string[]; rows: DbCell[][]; sort?: Browse['sort']; onSort?: (column: string) => void; edit?: GridEdit; head?: GridHead; foot?: ReactNode; /** Each column's choices, for a pick-list column. */ choices?: readonly (readonly DbChoice[] | undefined)[]; /** Each link column's table and row names. */ links?: readonly (GridLink | undefined)[] }) {
  const decimals = columns.map((_, j) => columnDecimals(rows, j));
  const numbers = columns.map((_, j) => rows.some((r) => typeof r[j] === 'number'));
  const table = useRef<HTMLTableElement>(null);
  // The active cell takes focus when it moves, and again when typing into it ends, if the grid had it.
  const key = edit ? `${edit.active.row}:${edit.active.col}:${edit.editing ? 1 : 0}` : '';
  useEffect(() => {
    if (!edit || edit.editing || !table.current?.contains(document.activeElement)) return;
    table.current.querySelector<HTMLElement>('td[tabindex="0"]')?.focus();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="db-grid-wrap">
      <table ref={table} className="db-grid" data-looks={looks.length > 0 || undefined} aria-label="Rows" role={edit ? 'grid' : undefined} data-editable={edit ? true : undefined} onKeyDown={edit?.onKey}
        onPaste={edit?.paste ? (e) => { if (edit.editing || (e.target as HTMLElement).tagName === 'INPUT') return; const text = e.clipboardData.getData('text/plain'); if (text) { e.preventDefault(); edit.paste!(text); } } : undefined}>
        <thead>
          <tr>{columns.map((c, i) => {
            const by = sort?.column === c ? (sort.desc ? 'descending' : 'ascending') : undefined;
            return (
              <th key={i} scope="col" data-picked={(picked !== null && picked === c) || undefined} data-works={works[i] ? (works[i]!.error ? 'gone' : true) : undefined} title={works[i]?.error} data-look={looks[i]?.look} data-number={numbers[i] || undefined} aria-sort={onSort ? (by ?? 'none') : undefined} onContextMenu={head ? (e) => head.menu(e, c) : undefined}>
                {head?.renaming === c ? (
                  <form className="db-col-form" onSubmit={(e) => { e.preventDefault(); head.rename(c, String(new FormData(e.currentTarget).get('name') ?? '')); }}>
                    <input autoFocus name="name" aria-label={`New name for ${c}`} defaultValue={c} maxLength={60} onFocus={(e) => e.currentTarget.select()}
                      onBlur={(e) => head.rename(c, e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); head.rename(c, null); } }} />
                  </form>
                ) : onSort ? (
                  <button type="button" className="db-sort" title={by === 'ascending' ? `Sort ${c} high to low` : by === 'descending' ? 'Unsorted' : `Sort by ${c}`} onClick={() => onSort(c)}>
                    {works[i] && <i className="db-fx" aria-hidden="true">ƒ</i>}<span>{c}</span>
                    <svg viewBox="0 0 20 20" aria-hidden="true" data-dir={by}><path d="m6.5 8.5 3.5-3.5 3.5 3.5M6.5 11.5l3.5 3.5 3.5-3.5" /></svg>
                  </button>
                ) : c}
              </th>
            );
          })}
          {head?.adding && <th scope="col" className="db-head-add">{head.adding}</th>}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>{row.map((v, j) => {
              const typing = edit?.editing?.row === i && edit.editing.col === j;
              const active = edit?.active.row === i && edit.active.col === j;
              return (
                <td key={j} data-picked={(picked !== null && picked === columns[j]) || undefined} aria-readonly={(edit && works[j]) ? true : undefined} data-look={looks[j]?.look} data-kind={v === null ? 'null' : typeof v} data-editing={typing || undefined} data-active={active || undefined} aria-label={v === null && !raw && !typing ? 'Empty' : undefined} title={typeof v === 'string' && (v.length > 40 || looks[j]?.look === 'date') ? v.slice(0, 2000) : undefined}
                  tabIndex={edit ? (active ? 0 : -1) : undefined}
                  onMouseDown={edit && !typing ? () => edit.setActive({ row: i, col: j }) : undefined}
                  onDoubleClick={edit && !typing ? () => (works[j] ? edit.openWork?.(columns[j]!) : edit.setEditing({ row: i, col: j })) : undefined}
                  onContextMenu={edit ? (e) => { edit.setActive({ row: i, col: j }); edit.menu(e, i, j); } : undefined}>
                  {typing && links[j] ? <LinkInput database={links[j]!.database} to={links[j]!.to} start={linkId(v)} onDone={(id, byKey) => {
                    edit.setEditing(null);
                    if (byKey) afterPaint(() => table.current?.querySelector<HTMLElement>('td[tabindex="0"]')?.focus());
                    if (id !== undefined && id !== linkId(v) && edit.saveValue) void edit.saveValue(i, j, id);
                  }} /> : typing && choices[j] ? <ChoiceInput start={editText(v)} choices={choices[j]!} onDone={(text, byKey, added) => {
                    edit.setEditing(null);
                    if (byKey) afterPaint(() => table.current?.querySelector<HTMLElement>('td[tabindex="0"]')?.focus());
                    if (text === null) return;
                    void (added && edit.addChoice ? edit.addChoice(j, added) : Promise.resolve(true)).then(() => edit.save(i, j, text));
                  }} /> : typing ? <CellInput start={editText(v)} onDone={(text, byKey) => {
                    edit.setEditing(null);
                    // Finished from the keyboard, the cell keeps focus, so the keys go on working in the grid.
                    if (byKey) afterPaint(() => table.current?.querySelector<HTMLElement>('td[tabindex="0"]')?.focus());
                    if (text !== null) void edit.save(i, j, text);
                  }} /> : links[j] ? <LinkCell link={links[j]!} v={v} /> : (() => { const c = choiceOf(looks[j]?.states ?? choices[j], v); return c ? <ChoiceChip choice={c} /> : raw && v === null ? 'NULL' : looks[j] ? wordsIn(v, looks[j]) : showCellIn(v, decimals[j] ?? 0); })()}
                </td>
              );
            })}</tr>
          ))}
        </tbody>
        {foot}
      </table>
    </div>
  );
}

type CellMenu = { x: number; y: number; row: number; col: number };

/** A table's rows: filtered, sorted by a column, a page at a time; in a table with rowids, changed in place. */
/** Grey bars the shape of the rows that are coming: loading never shows a spinner. */
function Loading() {
  return (
    <div className="db-loading" aria-label="Loading rows" role="status">
      {[62, 48, 70, 40, 56, 66, 44, 58].map((w, i) => <span key={i} style={{ '--w': `${w}%` } as React.CSSProperties} />)}
    </div>
  );
}


/** The grid's active row, for the Record panel: each column and its value, and a way to change one. */
type RecordRow = {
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
function RecordPanel({ row }: { row: RecordRow | null }) {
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

function DataView({ db, onRecord }: { db: DatabasesState; onRecord?: (row: RecordRow | null) => void }) {
  const one = useOneBar();
  const [filter, setFilter] = useState(db.browse.filter);
  const [editing, setEditing] = useState<At | null>(null);
  const [active, setActive] = useState<At>({ row: 0, col: 0 });
  const [menu, setMenu] = useState<CellMenu | null>(null);
  useEffect(() => { setFilter(db.browse.filter); setEditing(null); setActive({ row: 0, col: 0 }); }, [db.table]); // eslint-disable-line react-hooks/exhaustive-deps
  // A saved view opened: the filter box says what it filters by.
  useEffect(() => { setFilter(db.browse.filter); }, [db.applied]); // eslint-disable-line react-hooks/exhaustive-deps
  // Typing settles for a moment before the rows are read again.
  useEffect(() => {
    if (filter === db.browse.filter) return undefined;
    const t = window.setTimeout(() => db.setBrowse({ filter }), 200);
    return () => window.clearTimeout(t);
  }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps
  const r = db.rows;
  const shown = r?.ok ? r.rows.length : 0;
  const filtered = db.browse.filter.trim() !== '' || (db.browse.where ?? []).some((c) => !COND_OPS.find((o) => o.op === c.op)?.needsValue || c.value.trim() !== '');
  const last = db.total !== null ? (db.browse.page + 1) * PAGE_ROWS >= db.total : shown < PAGE_ROWS;
  // In a table that can be changed, each row comes with its rowid first; it is kept, not shown.
  const hasId = db.editable && r?.ok === true && r.columns[0] === ROWID;
  const columns = r?.ok ? (hasId ? r.columns.slice(1) : r.columns) : [];
  const rows = r?.ok ? (hasId ? r.rows.map((x) => x.slice(1)) : r.rows) : [];
  const rowid = (i: number) => (r?.ok && hasId ? Number(r.rows[i]?.[0]) : NaN);
  const types = db.list.find((d) => d.name === db.open)?.tables.find((t) => t.name === db.table)?.columns ?? [];
  const typeOf = (c: string) => types.find((t) => t.name === c)?.type ?? '';
  const choicesOf = (c: string) => types.find((t) => t.name === c)?.choices;
  const choices = columns.map(choicesOf);
  const works = columns.map((c) => types.find((t) => t.name === c)?.works);
  /** The card of a column that works itself out: the one being changed, or '' for a new one. */
  const [working, setWorking] = useState<string | null>(null);
  // Link columns: the names of the rows this page points at, read once the page is here.
  const linkTo = columns.map((c) => types.find((t) => t.name === c)?.link);
  const [labels, setLabels] = useState<Record<string, Record<string, string>>>({});
  const linkKey = linkTo.join('\n');
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api?.linkLabels || !db.open || !r?.ok) return undefined;
    let live = true;
    const name = db.open;
    void Promise.all(linkTo.map(async (to, j) => {
      if (!to) return null;
      const ids = [...new Set(rows.map((x) => linkId(x[j] ?? null)).filter((id): id is number => id !== null))];
      if (ids.length === 0) return [to, {}] as const;
      const got = await api.linkLabels!(name, to, ids);
      return [to, isNotesFailure(got) ? {} : got.labels] as const;
    })).then((all) => {
      if (!live) return;
      const next: Record<string, Record<string, string>> = {};
      for (const x of all) if (x) next[x[0]] = { ...next[x[0]], ...x[1] };
      setLabels(next);
    });
    return () => { live = false; };
  }, [r, linkKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const links: (GridLink | undefined)[] = linkTo.map((to) => (to && db.open ? { database: db.open, to, labels: labels[to] ?? {} } : undefined));
  const [linking, setLinking] = useState<string | null>(null);
  const otherTables = (db.list.find((d) => d.name === db.open)?.tables ?? []).map((t) => t.name);
  // A column's choices being edited, and making a column a pick list from the values it holds.
  const [choosing, setChoosing] = useState<string | null>(null);
  const makeChoices = async (column: string) => {
    const api = window.mobius.databases;
    if (!api || !db.open || !db.table) return;
    const got = await api.query(db.open, choiceValuesQuery(db.table, column));
    const list = got.ok ? choicesFrom(got.rows.map((r) => r[0] ?? null)) : [];
    if (list.length > 0) await db.setChoices(column, list); else setChoosing(column);
  };
  const save = (i: number, j: number, text: string) => works[j] ? Promise.resolve(false) : db.setCell(rowid(i), columns[j]!, rows[i]![j] ?? null, typedValue(text, typeOf(columns[j]!)));
  const setNull = (i: number, j: number) => { if (!works[j] && rows[i]?.[j] !== null && rows[i]) void db.setCell(rowid(i), columns[j]!, rows[i]![j] ?? null, null); };
  const removeRow = (i: number) => { if (rows[i]) void db.deleteRow(rowid(i), columns, rows[i]!); };
  /** A cell as it is copied: a link by the name it shows. */
  const copyText = (i: number, j: number) => { const v = rows[i]?.[j] ?? null; return links[j]?.labels[String(linkId(v))] ?? editText(v); };
  /** The grid's keys, as the ARIA grid pattern has them, while no cell is being typed into. */
  const onKey = (e: React.KeyboardEvent) => {
    if (editing || (e.target as HTMLElement).tagName === 'INPUT' || rows.length === 0) return;
    const last = { row: rows.length - 1, col: columns.length - 1 };
    const { row, col } = { row: Math.min(active.row, last.row), col: Math.min(active.col, last.col) };
    const ctrl = e.ctrlKey || e.metaKey;
    const move: Record<string, At | undefined> = {
      ArrowUp: { row: Math.max(0, row - 1), col }, ArrowDown: { row: Math.min(last.row, row + 1), col },
      ArrowLeft: { row, col: Math.max(0, col - 1) }, ArrowRight: { row, col: Math.min(last.col, col + 1) },
      Home: ctrl ? { row: 0, col: 0 } : { row, col: 0 }, End: ctrl ? last : { row, col: last.col },
      PageUp: { row: Math.max(0, row - 10), col }, PageDown: { row: Math.min(last.row, row + 10), col },
    };
    const to = move[e.key];
    if (to) { e.preventDefault(); setActive(to); return; }
    if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); if (works[col]) setWorking(columns[col]!); else setEditing({ row, col }); }
    else if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') { e.preventDefault(); const b = (e.target as HTMLElement).getBoundingClientRect(); setMenu({ x: b.left + 8, y: b.bottom, row, col }); }
    else if (e.key === 'Delete' && ctrl) { e.preventDefault(); removeRow(row); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); setNull(row, col); }
    else if (ctrl && e.key.toLowerCase() === 'c') { e.preventDefault(); void navigator.clipboard?.writeText(copyText(row, col)); }
    else if (ctrl && e.key.toLowerCase() === 'z' && db.undo) { e.preventDefault(); void db.undoLast(); }
  };
  /** A block of cells from Sheets or Excel, from the active cell right and down: rows here are changed, and on the last page rows past the end are added. */
  const paste = async (text: string) => {
    const block = pastedCells(text);
    if (block.length === 0 || columns.length === 0) return;
    const at = { row: Math.min(active.row, Math.max(0, rows.length - 1)), col: Math.min(active.col, columns.length - 1) };
    const width = Math.min(columns.length - at.col, Math.max(...block.map((r) => r.length)));
    // Columns that work themselves out take no values; what was copied for them is passed over.
    const places = Array.from({ length: width }, (_, k) => k).filter((k) => !works[at.col + k]);
    const cols = places.map((k) => columns[at.col + k]!);
    // A name pasted into a link column is the row it names.
    const named = await Promise.all(places.map(async (k) => {
      const to = linkTo[at.col + k];
      const got = to && db.open ? await window.mobius.databases?.rowsNamed?.(db.open, to, [...new Set(block.map((line) => line[k] ?? '').filter((v) => v.trim()))]) : null;
      return got && !isNotesFailure(got) ? got.rows : null;
    }));
    const cells: { rowid: number; column: string; before: DbCell; after: DbCell }[] = [];
    const extra: DbCell[][] = [];
    block.forEach((line, i) => {
      const r = rows.length === 0 ? i + rows.length : at.row + i;
      const values = cols.map((c, n) => { const typed = line[places[n]!] ?? ''; return named[n]?.[typed] ?? typedValue(typed, typeOf(c)); });
      if (r < rows.length) cols.forEach((c, n) => cells.push({ rowid: rowid(r), column: c, before: rows[r]![at.col + places[n]!] ?? null, after: values[n]! }));
      else extra.push(values);
    });
    const adding = last && !db.browse.sort && cols.length > 0 ? extra : [];
    if (cells.length === 0 && adding.length === 0) { db.setMessage(extra.length ? 'Go to the last page to paste rows past the end.' : 'Nothing to paste.'); return; }
    void db.pasteCells(cells, adding.length ? { columns: cols, rows: adding } : null).then((done) => {
      if (done && extra.length > adding.length) db.setMessage(`Pasted what fits; ${extra.length - adding.length} more rows go past this page (sort off and the last page add them).`);
    });
  };
  const edit: GridEdit | undefined = hasId ? {
    save, editing, setEditing, active, setActive, onKey, paste, openWork: db.canWork ? setWorking : undefined,
    addChoice: (j, choice) => db.setChoices(columns[j]!, [...(choices[j] ?? []), choice]),
    saveValue: (i, j, value) => db.setCell(rowid(i), columns[j]!, rows[i]![j] ?? null, value),
    menu: (e, row, col) => { e.preventDefault(); const at = 'clientX' in e ? { x: e.clientX, y: e.clientY } : (() => { const b = e.currentTarget.getBoundingClientRect(); return { x: b.left + 8, y: b.bottom }; })(); setMenu({ ...at, row, col }); },
  } : undefined;
  // Text only, with each item's keys: there is no standard icon for Clear, so none of the items has one.
  const items = (m: CellMenu): ContextMenuItem[] => [
    works[m.col]
      ? { label: `Change how ${columns[m.col]} works out…`, keys: 'Enter', run: () => setWorking(columns[m.col]!) }
      : { label: `Edit ${columns[m.col]}`, keys: 'Enter', run: () => setEditing({ row: m.row, col: m.col }) },
    { label: 'Copy value', keys: 'Ctrl+C', run: () => void navigator.clipboard?.writeText(copyText(m.row, m.col)) },
    { label: 'Clear', keys: 'Delete', disabled: Boolean(works[m.col]) || rows[m.row]![m.col] === null, run: () => setNull(m.row, m.col) },
    { label: 'Delete row', keys: 'Ctrl+Delete', danger: true, separated: true, run: () => removeRow(m.row) },
  ];
  // A new row opens its first cell for typing once it is on the page.
  const [fresh, setFresh] = useState<number | null>(null);
  useEffect(() => {
    if (fresh === null || !r?.ok || !hasId) return;
    const at = r.rows.findIndex((x) => x[0] === fresh);
    if (at >= 0) { const c = Math.max(0, types.findIndex((x) => !x.works && !/^id$/i.test(x.name))); setActive({ row: at, col: c }); setEditing({ row: at, col: c }); setFresh(null); }
  }, [r, fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  // Columns: a heading's menu, renaming one in its heading, adding one at the end, deleting one once asked.
  const [colMenu, setColMenu] = useState<{ x: number; y: number; column: string } | null>(null);
  const [colRenaming, setColRenaming] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [dropping, setDropping] = useState<string | null>(null);
  const [summaryFor, setSummaryFor] = useState<{ x: number; y: number; column: string } | null>(null);
  const renamed = useRef<string | null>(null);
  const numeric = (c: string) => /int|real|floa|doub|num|dec/i.test(typeOf(c)) || rows.some((x) => typeof x[columns.indexOf(c)] === 'number');
  const summarised = columns.some((c) => (db.prefs.summary[c] ?? 'none') !== 'none');
  useEffect(() => { setColRenaming(null); setAdding(false); setDropping(null); setWorking(null); }, [db.table, db.open]);
  const head: GridHead | undefined = hasId ? {
    menu: (e, column) => { e.preventDefault(); setColMenu({ x: e.clientX, y: e.clientY, column }); },
    renaming: colRenaming,
    rename: (from, to) => {
      if (renamed.current === from) return;
      renamed.current = from;
      setColRenaming(null);
      if (to !== null) void db.renameColumn(from, to);
    },
    adding: adding ? <AddColumn db={db} compact onDone={() => setAdding(false)} /> : null,
  } : undefined;
  const colItems = (m: { x: number; y: number; column: string }): ContextMenuItem[] => [
    { label: 'Sort A → Z', run: () => db.setBrowse({ sort: { column: m.column, desc: false } }) },
    { label: 'Sort Z → A', run: () => db.setBrowse({ sort: { column: m.column, desc: true } }) },
    { label: 'Rename column…', separated: true, run: () => { renamed.current = null; setColRenaming(m.column); } },
    ...(works[columns.indexOf(m.column)] ? [{ label: 'Change how it works out…', run: () => setWorking(m.column) }] : []),
    { label: 'Add column…', run: () => setAdding(true) },
    ...(db.canWork ? [{ label: 'Add worked-out column…', run: () => setWorking('') }] : []),
    { label: 'Summarize…', run: () => setSummaryFor({ x: m.x, y: m.y, column: m.column }) },
    ...(db.canChoose && !works[columns.indexOf(m.column)] ? (choicesOf(m.column)
      ? [{ label: 'Edit choices…', separated: true, run: () => setChoosing(m.column) }, { label: 'Make a plain column', run: () => void db.setChoices(m.column, []) }]
      : [{ label: 'Make a pick list', separated: true, run: () => void makeChoices(m.column) }]) : []),
    ...(db.canLink && !choicesOf(m.column) && !works[columns.indexOf(m.column)] ? (linkTo[columns.indexOf(m.column)]
      ? [{ label: 'Unlink column', separated: !db.canChoose, run: () => void db.setLink(m.column, null) }]
      : [{ label: 'Link to a table…', separated: !db.canChoose, run: () => setLinking(m.column) }]) : []),
    { label: 'Delete column…', danger: true, separated: true, disabled: !works[columns.indexOf(m.column)] && ownColumns(types).length <= 1, run: () => setDropping(m.column) },
  ];
  const undo = db.undo && db.undo.db === db.open && db.undo.table === db.table ? db.undo : null;
  // The active row goes to the Record panel whenever it, or the rows, change.
  const at = Math.min(active.row, rows.length - 1);
  useEffect(() => {
    if (!onRecord) return;
    if (at < 0 || !rows[at]) { onRecord(null); return; }
    const name = db.open, table = db.table;
    onRecord({
      key: `${db.table}:${hasId ? rowid(at) : at}`, at: db.browse.page * PAGE_ROWS + at, columns, values: rows[at]!, save: hasId ? (j, text) => void save(at, j, text) : undefined,
      fixed: works.map(Boolean), links, source: hasId && name && table ? { database: name, table, rowid: rowid(at), open: (t) => void db.choose(name, t) } : undefined,
    });
  }, [r, at, db.table, labels]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onRecord?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <DbTools db={db} add={hasId ? [{ label: 'Row', run: () => void db.addRow().then((id) => setFresh(id)) }, { label: 'Column', run: () => setAdding(true) }, ...(db.canWork ? [{ label: 'Worked-out column…', run: () => setWorking('') }] : [])] : NO_ADD}>
        <Conditions db={db} columns={columns} />
        <input className="side-search db-filter" type="search" aria-label="Filter rows" placeholder="Filter rows" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setFilter(''); }} />
        {!one && hasId && (
          <button type="button" className="strip-btn db-add" aria-label="Add row" title="Add a row at the end" onClick={() => void db.addRow().then((id) => setFresh(id))}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
          </button>
        )}
        {!one && hasId && (
          <button type="button" className="strip-btn db-add" aria-label="Add column" title="Add a column at the end" aria-pressed={adding} onClick={() => setAdding((a) => !a)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="4" width="8" height="12" rx="1.5" /><path d="M15 7.5v5M12.5 10h5" /></svg>
          </button>
        )}
      </DbTools>
      <div className="db-result" aria-label="Result">
        {r && !r.ok && <p className="db-error" role="alert">{r.message}</p>}
        {!r && <Loading />}
        {dropping && (
          <Confirm label={`Delete the column “${dropping}”?`} line={types.find((t) => t.name === dropping)?.works ? 'Only what it works out goes. The columns it looks at stay as they are.' : `Its values in every row go too. This can’t be undone.`}
            onCancel={() => setDropping(null)} onConfirm={() => { const c = dropping; setDropping(null); void db.dropColumn(c); }} />
        )}
        {choosing && (
          <ChoicesDialog column={choosing} choices={choicesOf(choosing) ?? []} onClose={() => setChoosing(null)}
            onDone={(list, renames) => {
              const column = choosing;
              setChoosing(null);
              void (async () => {
                // Each rename goes through the rows; the list is kept with the last one, or alone.
                for (const [from, to] of renames) await db.renameChoice(column, from, to, list);
                if (renames.length === 0) await db.setChoices(column, list);
              })();
            }} />
        )}
        {linking && db.open && db.table && (
          <LinkDialog database={db.open!} table={db.table!} column={linking} tables={otherTables} onClose={() => setLinking(null)}
            onDone={(to, add) => { const c = linking; setLinking(null); void db.setLink(c, to, add); }} />
        )}
        {r?.ok && <Grid works={works} picked={working} looks={looksOf(columns, types, rows)} choices={choices} links={links} columns={columns} rows={rows} sort={db.browse.sort} onSort={(c) => db.setBrowse({ sort: nextSort(db.browse.sort, c) })} edit={edit} head={head}
          foot={summarised && (shown > 0 || db.browse.page > 0) ? <SummaryRow db={db} columns={columns} numeric={numeric} /> : undefined} />}
        {r?.ok && shown === 0 && db.browse.page === 0 && (
          <div className="db-empty">
            <p>{filtered ? 'No rows match.' : 'No rows yet.'}</p>
            {!filtered && hasId && <button type="button" className="btn" onClick={() => void db.addRow().then((id) => setFresh(id))}>Add row</button>}
          </div>
        )}
        {r?.ok && shown > 0 && (
          <footer className="db-foot">
            <span className="db-foot-line" role="status">
              {pageLine(db.browse.page, shown, db.total, filtered)}
              {!hasId && db.editable === false && shown > 0 && ' · This table has no rowids, so change it in SQL.'}
            </span>
            {(db.browse.page > 0 || !last) && (
              <span className="db-pager" role="group" aria-label="Pages">
                <button type="button" className="strip-btn" aria-label="Previous rows" title="Previous rows" disabled={db.browse.page === 0} onClick={() => db.setBrowse({ page: db.browse.page - 1 })}>
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 5-5 5 5 5" /></svg>
                </button>
                <button type="button" className="strip-btn" aria-label="Next rows" title="Next rows" disabled={last} onClick={() => db.setBrowse({ page: db.browse.page + 1 })}>
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg>
                </button>
              </span>
            )}
          </footer>
        )}
      </div>
      {working !== null && db.open && db.table && <WorkCard key={`${db.table}:${working}`} db={db} was={working} onClose={() => { setWorking(null); document.querySelector<HTMLElement>('.db-grid td[tabindex="0"]')?.focus(); }} />}
      {undo && <UndoToast text={undo.label} onUndo={() => void db.undoLast()} onDismiss={() => db.setUndo(null)} />}
      {summaryFor && createPortal(<SummaryMenu db={db} at={summaryFor} numeric={numeric(summaryFor.column)} onClose={() => setSummaryFor(null)} />, document.body)}
      {colMenu && createPortal(<ContextMenu x={colMenu.x} y={colMenu.y} label={colMenu.column} items={colItems(colMenu)} onClose={() => setColMenu(null)} />, document.body)}
      {menu && createPortal(<ContextMenu x={menu.x} y={menu.y} label={`Row ${menu.row + 1}`} items={items(menu)} onClose={() => { setMenu(null); document.querySelector<HTMLElement>('.db-grid td[tabindex="0"]')?.focus(); }} />, document.body)}
    </>
  );
}

/** A new column at the end of the open table: its name and kind. */
function AddColumn({ db, onDone, compact = false }: { db: DatabasesState; onDone?: () => void; compact?: boolean }) {
  const [name, setName] = useState('');
  const [type, setType] = useState('TEXT');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void db.addColumn(name, type).then((ok) => { if (ok) { setName(''); onDone?.(); } });
  };
  return (
    <form className={compact ? 'db-add-col compact' : 'db-add-col'} aria-label="Add a column" onSubmit={submit}>
      <input autoFocus={compact} aria-label="Column name" placeholder="New column" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setName(''); onDone?.(); } }} />
      <select aria-label="Column kind" value={type} onChange={(e) => setType(e.target.value)}>
        {COLUMN_TYPES.map((t) => <option key={t.type} value={t.type}>{t.name}</option>)}
      </select>
      <button type="submit" className="btn primary" disabled={!name.trim()}>Add column</button>
    </form>
  );
}

/** Conditions on columns, all of which a row must meet to show: Airtable's filter, kept per table. */
function Conditions({ db, columns }: { db: DatabasesState; columns: readonly string[] }) {
  const [draft, setDraft] = useState<Cond[]>(db.prefs.where);
  // Another table, or a saved view opened: its conditions.
  useEffect(() => { setDraft(db.prefs.where); }, [db.table, db.applied]); // eslint-disable-line react-hooks/exhaustive-deps
  // Typing settles for a moment before the rows are read again.
  useEffect(() => {
    if (JSON.stringify(draft) === JSON.stringify(db.prefs.where)) return undefined;
    const t = window.setTimeout(() => db.setWhere(draft), 250);
    return () => window.clearTimeout(t);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (i: number, change: Partial<Cond>) => setDraft((d) => d.map((c, j) => (j === i ? { ...c, ...change } : c)));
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
    </Popover>
  );
}

const summaryItems = (db: DatabasesState, column: string, numeric: boolean): ContextMenuItem[] =>
  SUMMARIES.filter((x) => !x.numbers || numeric).map((x) => ({ label: x.name, disabled: (db.prefs.summary[column] ?? 'none') === x.id, run: () => db.setSummary(column, x.id) }));
function SummaryMenu({ db, at, numeric, onClose }: { db: DatabasesState; at: { x: number; y: number; column: string }; numeric: boolean; onClose: () => void }) {
  return <ContextMenu x={at.x} y={at.y} label={`Summarize ${at.column}`} onClose={onClose} items={summaryItems(db, at.column, numeric)} />;
}

/** The row under the grid: a summary for each column, picked from its menu, over every row the filter keeps. */
function SummaryRow({ db, columns, numeric }: { db: DatabasesState; columns: readonly string[]; numeric: (column: string) => boolean }) {
  const [menu, setMenu] = useState<{ x: number; y: number; column: string } | null>(null);
  const values = db.summaryRow;
  return (
    <tfoot>
      <tr className="db-summary">
        {columns.map((c, j) => {
          const pick: Summary = db.prefs.summary[c] ?? 'none';
          const v = pick === 'none' ? null : values?.[j] ?? null;
          const name = SUMMARIES.find((x) => x.id === pick)?.name ?? '';
          const shown = typeof v === 'number' ? (Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: 2 })) : v === null ? '' : String(v);
          return (
            <td key={c}>
              <button type="button" className="db-summary-btn" aria-haspopup="menu" aria-label={pick === 'none' ? `Summarize ${c}` : `${c}: ${name} ${shown}`}
                onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setMenu({ x: b.left, y: b.top - 4, column: c }); }}>
                {pick === 'none' ? <span className="db-summary-pick">Summarize</span> : <><span className="db-summary-name">{name}</span> <span className="db-summary-value">{shown}</span></>}
              </button>
            </td>
          );
        })}
      </tr>
      {menu && createPortal(
        <ContextMenu x={menu.x} y={menu.y} label={`Summarize ${menu.column}`} onClose={() => setMenu(null)}
          items={summaryItems(db, menu.column, numeric(menu.column))} />,
        document.body,
      )}
    </tfoot>
  );
}

/** Board: the table's rows as cards in lanes, one lane for each value of a column; dragging a card to a lane sets it. */
/** What a card says of its row under the title: states and dates as they are, other values after their column's name. */
function CardFields({ columns, looks, row, fields }: { columns: readonly string[]; looks: readonly ColumnLook[]; row: readonly DbCell[]; fields: readonly number[] }) {
  const has = fields.filter((j) => row[j] !== null && row[j] !== undefined && row[j] !== '');
  const marks = has.filter((j) => looks[j]?.look === 'state' || looks[j]?.look === 'date');
  return (
    <>
      {has.filter((j) => !marks.includes(j)).map((j) => <span key={j} className="db-card-field"><span>{columns[j]}</span> <span>{wordsIn(row[j]!, looks[j])}</span></span>)}
      {marks.length > 0 && (
        <span className="db-card-marks">
          {marks.map((j) => { const c = choiceOf(looks[j]?.states, row[j]!); return c ? <ChoiceChip key={j} choice={c} /> : <span key={j} className="db-card-date" title={`${columns[j]}: ${editText(row[j]!)}`}>{wordsIn(row[j]!, looks[j])}</span>; })}
        </span>
      )}
    </>
  );
}

function BoardView({ db }: { db: DatabasesState }) {
  const [got, setGot] = useState<DbResult | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; row: number } | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const types = db.list.find((d) => d.name === db.open)?.tables.find((t) => t.name === db.table)?.columns ?? [];
  const names = types.map((t) => t.name);
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api || !db.open || !db.table) return undefined;
    let live = true;
    void api.query(db.open, boardQuery({ name: db.table, columns: types }, names, db.browse)).then((r) => { if (live) setGot(r); });
    return () => { live = false; };
  }, [db.open, db.table, db.rows, db.browse.filter, JSON.stringify(db.browse.where)]); // eslint-disable-line react-hooks/exhaustive-deps
  // Every value the grouping column holds in the whole table, so each keeps its lane while conditions hide its cards.
  const [known, setKnown] = useState<{ group: string; values: DbCell[] } | null>(null);
  // With no group picked, a pick-list column groups the board, as Airtable's Kanban does with a single select.
  const pickList = types.find((t) => t.choices?.length)?.name ?? null;
  // Else a column of states does, and only then the first whose values repeat.
  const states = got?.ok ? stateColumn(looksOf(got.columns.slice(1), types, got.rows.map((r) => r.slice(1)))) : -1;
  const byState = got?.ok && states >= 0 ? got.columns[states + 1]! : null;
  const shownGroup = got?.ok ? (db.prefs.group && got.columns.includes(db.prefs.group) ? db.prefs.group : pickList ?? byState ?? boardGroupFor(types, got.rows.map((r) => r.slice(1)))) : null;
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api || !db.open || !db.table || !shownGroup) return undefined;
    let live = true;
    const group = shownGroup;
    void api.query(db.open, laneValuesQuery({ name: db.table, columns: types }, group)).then((r) => { if (live && r.ok) setKnown({ group, values: r.rows.map((x) => x[0] ?? null) }); });
    return () => { live = false; };
  }, [db.open, db.table, shownGroup, db.rows]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!got) return <><DbTools db={db}><Conditions db={db} columns={names} /></DbTools><Loading /></>;
  if (!got.ok) return <><DbTools db={db} /><p className="db-error" role="alert">This table can’t be shown as a board: {got.message}</p></>;
  const columns = got.columns.slice(1);
  const rows = got.rows.map((r) => r.slice(1));
  const rowid = (i: number) => Number(got.rows[i]?.[0]);
  const group = db.prefs.group && columns.includes(db.prefs.group) ? db.prefs.group : pickList ?? byState ?? boardGroupFor(types, rows);
  const looks = looksOf(columns, types, rows);
  const g = group ? columns.indexOf(group) : -1;
  const laneChoices = group ? types.find((t) => t.name === group)?.choices : undefined;
  const lanes = g >= 0 ? boardLanes(rows, g, [...(laneChoices ?? []).map((c) => c.name), ...(known?.group === group ? known.values : [])], (laneChoices ?? looks[g]?.states)?.map((c) => c.name)) : [];
  // A card's title is its first text column (not the key, not the grouping); a few more fields go under it.
  const titleCol = titleColumn(columns, types, [g]);
  const extra = columns.map((_, j) => j).filter((j) => j !== g && j !== titleCol && !/^id$/i.test(columns[j]!)).slice(0, 4);
  const toneOf = (v: DbCell) => { const c = choiceOf(looks[g]?.states ?? laneChoices, v); return c ? ({ '--choice': choiceColour(c.colour) } as CSSProperties) : undefined; };
  const laneName = (v: DbCell) => (v === null ? 'Empty' : showCell(v));
  // Cards of a column that works itself out go where it says: they are not moved by hand.
  const fixed = Boolean(types.find((t) => t.name === group)?.works);
  const move = (i: number, to: DbCell) => { if (group && !fixed && rows[i] && rows[i]![g] !== to) void db.setCell(rowid(i), group, rows[i]![g] ?? null, to); };
  const addCard = async (to: DbCell) => {
    const id = await db.addRow();
    if (id !== null && group && !fixed && to !== null) await db.setCell(id, group, null, to);
  };
  return (
    <>
      <DbTools db={db}>
        <Conditions db={db} columns={names} />
        <label className="db-board-group">
          <span>Group by</span>
          <select aria-label="Group by" value={group ?? ''} onChange={(e) => db.setGroup(e.target.value || null)}>
            {columns.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </DbTools>
      <div className="db-board" aria-label="Board">
        {lanes.length === 0 && <div className="db-empty"><p>{rows.length === 0 ? 'No rows yet.' : 'Pick a column to group by.'}</p></div>}
        {lanes.map((lane, li) => (
          <section key={li} className="db-lane" data-tone={toneOf(lane.value) ? true : undefined} style={toneOf(lane.value)} aria-label={`${laneName(lane.value)}, ${lane.rows.length}`} data-over={over === li || undefined}
            onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-mobius-row')) { e.preventDefault(); setOver(li); } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
            onDrop={(e) => { e.preventDefault(); setOver(null); const i = Number(e.dataTransfer.getData('application/x-mobius-row')); if (Number.isInteger(i)) move(i, lane.value); }}>
            <header className="db-lane-head">{(() => { const c = choiceOf(looks[g]?.states ?? laneChoices, lane.value); return c ? <span className="db-lane-name"><ChoiceChip choice={c} /></span> : <span className="db-lane-name" data-empty={lane.value === null || undefined}>{laneName(lane.value)}</span>; })()}<span className="db-count">{lane.rows.length}</span></header>
            <ul className="db-cards">
              {lane.rows.map((i) => (
                <li key={rowid(i)}>
                  <button type="button" className="db-card" draggable={!fixed} aria-label={titleCol >= 0 ? showCell(rows[i]![titleCol] ?? null) || 'Untitled' : `Row ${i + 1}`}
                    onDragStart={(e) => { e.dataTransfer.setData('application/x-mobius-row', String(i)); e.dataTransfer.effectAllowed = 'move'; }}
                    onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, row: i }); }}
                    onKeyDown={(e) => { if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') { e.preventDefault(); const b = e.currentTarget.getBoundingClientRect(); setMenu({ x: b.left + 8, y: b.bottom, row: i }); } }}>
                    <span className="db-card-title">{titleCol >= 0 ? showCell(rows[i]![titleCol] ?? null) || 'Untitled' : `Row ${i + 1}`}</span>
                    <CardFields columns={columns} looks={looks} row={rows[i]!} fields={extra} />
                  </button>
                </li>
              ))}
            </ul>
            {db.editable && <button type="button" className="db-lane-add" onClick={() => void addCard(lane.value)}>Add card</button>}
          </section>
        ))}
      </div>
      {got.rows.length >= BOARD_ROWS && <p className="db-status">The board shows the first {BOARD_ROWS.toLocaleString()} rows. Add a condition to see others.</p>}
      {menu && !fixed && createPortal(
        <ContextMenu x={menu.x} y={menu.y} label="Move card" onClose={() => setMenu(null)}
          items={lanes.filter((l) => l.value !== (rows[menu.row]?.[g] ?? null)).map((l) => ({ label: `Move to ${laneName(l.value)}`, run: () => move(menu.row, l.value) }))} />,
        document.body,
      )}
    </>
  );
}

const KIND_ICONS: Record<ColumnKind, string> = {
  Text: 'M5 5.5h10M10 5.5v9.5',
  Number: 'M8 4.5 6.5 15.5M13.5 4.5 12 15.5M4.5 8h11.5M4 12h11.5',
  Date: 'M4.5 5.5h11v10h-11zM4.5 8.5h11M7.5 4v2.5M12.5 4v2.5',
  'Yes or no': 'm5 10.5 3.5 3.5L15 6.5',
  Choice: 'M10 5.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M8.5 10l1.2 1.2 2-2.4',
  Link: 'M8.5 11.5a2.5 2.5 0 0 0 3.5 0l2.5-2.5a2.5 2.5 0 0 0-3.5-3.5l-1 1M11.5 8.5a2.5 2.5 0 0 0-3.5 0L5.5 11a2.5 2.5 0 0 0 3.5 3.5l1-1',
};

/** A table's columns in plain words: what each holds, whether it must be filled in, and what a new row starts with. */
function StructureView({ db }: { db: DatabasesState }) {
  const [cols, setCols] = useState<DbResult | null>(null);
  const [editable, setEditable] = useState(false);
  // The first rows, which tell a column of dates or of a few repeated words from plain text, as the table itself does.
  const [first, setFirst] = useState<DbResult | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dropping, setDropping] = useState<string | null>(null);
  const info = db.list.find((d) => d.name === db.open)?.tables.find((t) => t.name === db.table);
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api || !db.open || !db.table) return undefined;
    let live = true;
    void Promise.all([api.query(db.open, structureQuery(db.table)), api.query(db.open, createdQuery(db.table)), api.query(db.open, `SELECT * FROM ${quoteIdent(db.table)} LIMIT ${PAGE_ROWS}`)]).then(([c, m, f]) => {
      if (!live) return;
      setCols(c);
      setFirst(f);
      // A view's columns come from its SELECT, so only a table's can be changed here.
      setEditable(m.ok && typeof m.rows[0]?.[0] === 'string' && /^\s*create\s+table/i.test(m.rows[0][0]));
    });
    return () => { live = false; };
  }, [db.open, db.table, info?.columns.map((c) => `${c.name}:${c.type}`).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const looks = first?.ok && info ? looksOf(first.columns, info.columns, first.rows) : [];
  const look = (name: string) => looks[first?.ok ? first.columns.indexOf(name) : -1]?.look;
  return (
    <div className="db-structure">
      {!cols && <Loading />}
      {cols && !cols.ok && <p className="db-error" role="alert">{cols.message}</p>}
      {cols?.ok && (
        <ul className="db-columns" aria-label="Columns">
          {cols.rows.map(([name, type, notnull, dflt, pk]) => {
            const n = String(name);
            const key = Number(pk) > 0;
            const said = columnKind(info?.columns.find((c) => c.name === n) ?? { type: String(type ?? '') });
            const kind = said !== 'Text' ? said : look(n) === 'date' ? 'Date' : look(n) === 'state' ? 'Choice' : 'Text';
            const more = [key ? 'Tells each row apart' : '', notnull && !key ? 'Always filled in' : '', dflt === null ? '' : `Starts as ${String(dflt).replace(/^'(.*)'$/s, '$1')}`].filter(Boolean).join(' · ');
            return (
              <li key={n}>
                <svg className="db-col-kind" viewBox="0 0 20 20" aria-hidden="true"><path d={KIND_ICONS[kind]} /></svg>
                {renaming === n ? (
                  <form className="db-col-form" onSubmit={(e) => { e.preventDefault(); const to = String(new FormData(e.currentTarget).get('name') ?? ''); void db.renameColumn(n, to).then((ok) => { if (ok) setRenaming(null); }); }}>
                    <input autoFocus name="name" aria-label={`New name for ${n}`} defaultValue={n} maxLength={60} onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null); }} />
                    <button type="submit" className="btn primary">Rename</button>
                  </form>
                ) : <span className="db-col-name">{n}{more && <small>{more}</small>}</span>}
                <span className="db-type">{kind}</span>
                {editable && (
                  <span className="db-col-actions">
                    <button type="button" className="strip-btn" aria-label={`Rename ${n}`} title="Rename column" onClick={() => setRenaming(n)}>
                      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 16h3l8.5-8.5-3-3L4 13v3zM11 6l3 3" /></svg>
                    </button>
                    <button type="button" className="strip-btn" aria-label={`Delete ${n}`} title="Delete column" disabled={cols.rows.length <= 1} onClick={() => setDropping(n)}>
                      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 6h10M8 6V4.5h4V6M6.5 6l.7 9.5h5.6l.7-9.5" /></svg>
                    </button>
                  </span>
                )}
              </li>
            );
          })}
          {info?.columns.filter((c) => c.works).map((c) => (
            <li key={c.name}>
              <i className="db-col-kind db-fx" aria-hidden="true">ƒ</i>
              <span className="db-col-name">{c.name}<small data-gone={c.works!.error ? true : undefined}>{c.works!.error ?? saysOf(c.works!)}</small></span>
              <span className="db-type">Works itself out</span>
              <span className="db-col-actions">
                <button type="button" className="strip-btn" aria-label={`Delete ${c.name}`} title="Delete column" onClick={() => void db.dropColumn(c.name)}>
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 6h10M8 6V4.5h4V6M6.5 6l.7 9.5h5.6l.7-9.5" /></svg>
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {dropping && (
        <Confirm label={`Delete the column “${dropping}”?`} line={`Its values in all ${Math.max(0, info?.rows ?? 0).toLocaleString()} rows go too. This can’t be undone.`}
          onCancel={() => setDropping(null)} onConfirm={() => { const c = dropping; setDropping(null); void db.dropColumn(c); }} />
      )}
      {cols?.ok && editable && <AddColumn db={db} />}
    </div>
  );
}

/** The statement that made the open table, for someone who writes SQL: folded away until asked for. */
function MadeWith({ db }: { db: DatabasesState }) {
  const [made, setMade] = useState('');
  const [copied, copy] = useCopied();
  useEffect(() => {
    setMade('');
    if (!db.open || !db.table) return undefined;
    let live = true;
    void window.mobius.databases?.query(db.open, createdQuery(db.table)).then((m) => { if (live && m.ok && typeof m.rows[0]?.[0] === 'string') setMade(m.rows[0][0]); });
    return () => { live = false; };
  }, [db.open, db.table]);
  if (!made) return null;
  return (
    <details className="db-made">
      <summary>How {db.table} was made</summary>
      <pre className="db-mono">{made}</pre>
      <button type="button" className="btn" onClick={() => copy(made)}>{copied ? 'Copied' : 'Copy'}</button>
    </details>
  );
}

/** A statement of the person's own, with the earlier ones a menu away, and what it gave. */
function SqlView({ db, placeholder }: { db: DatabasesState; placeholder: string }) {
  const [copied, copy] = useCopied();
  const [earlier, setEarlier] = useState<{ x: number; y: number } | null>(null);
  const r = db.result;
  return (
    <>
      <form className="db-editor" onSubmit={(e) => { e.preventDefault(); void db.run(); }}>
        <textarea
          aria-label="SQL"
          spellCheck={false}
          placeholder={placeholder}
          value={db.sql}
          rows={4}
          onChange={(e) => db.setSql(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void db.run(); } }}
        />
        <div className="db-actions">
          <button type="submit" className="btn primary" title="Run (Ctrl+Enter)" aria-keyshortcuts="Control+Enter" disabled={!db.sql.trim() || db.running}>{db.running ? 'Running…' : 'Run'}</button>
          {db.history.length > 0 && (
            <button type="button" className="btn" aria-haspopup="menu" aria-expanded={earlier !== null} onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setEarlier(earlier ? null : { x: b.left, y: b.bottom + 4 }); }}>History</button>
          )}
          {earlier && createPortal(
            <ContextMenu x={earlier.x} y={earlier.y} label="Earlier statements" onClose={() => setEarlier(null)}
              items={db.history.slice(0, 12).map((q) => ({ label: q.replace(/\s+/g, ' ').replace(/^(.{63}).{2,}$/, '$1…'), run: () => db.setSql(q) }))} />,
            document.body,
          )}
          <span className="db-gap" />
          {r?.ok && r.columns.length > 0 && <button type="button" className="btn" onClick={() => copy(toCsv(r.columns, r.rows))}>{copied ? 'Copied' : 'Copy as CSV'}</button>}
        </div>
      </form>
      <div className="db-result" aria-label="Result">
        {!r && <MadeWith db={db} />}
        {r && !r.ok && <p className="db-error" role="alert">{r.message}</p>}
        {r?.ok && r.columns.length === 0 && <p className="db-status" role="status">Done. {r.changed === 1 ? '1 row changed' : `${r.changed} rows changed`}, in {r.ms} ms.</p>}
        {r?.ok && r.columns.length > 0 && (
          <>
            <p className="db-status" role="status">{r.rows.length === 1 ? '1 row' : `${r.rows.length.toLocaleString()} rows`}{r.truncated ? ' (the first ones only)' : ''} · {r.ms} ms</p>
            <Grid raw columns={r.columns} rows={r.rows} />
          </>
        )}
      </div>
    </>
  );
}

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Calendar: the table's rows on a month, by a column of dates, as Airtable's and Notion's calendar views. A card dragged
 * to another day moves its date there (keeping its time); + on a day adds a row on it.
 */
/** Gallery: a card to a row, as Airtable's and Notion's galleries: its picture on top, its title and a few fields under it. */
function GalleryView({ db }: { db: DatabasesState }) {
  const [got, setGot] = useState<DbResult | null>(null);
  const [covers, setCovers] = useState<{ key: string; urls: Record<string, string> }>({ key: '', urls: {} });
  const [open, setOpen] = useState<number | null>(null);
  const undo = db.undo && db.undo.db === db.open && db.undo.table === db.table ? db.undo : null;
  const types = db.list.find((d) => d.name === db.open)?.tables.find((t) => t.name === db.table)?.columns ?? [];
  const names = types.map((t) => t.name);
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api || !db.open || !db.table) return undefined;
    let live = true;
    void api.query(db.open, boardQuery({ name: db.table, columns: types }, names, db.browse)).then((r) => { if (live) setGot(r); });
    return () => { live = false; };
  }, [db.open, db.table, db.rows, db.browse.filter, JSON.stringify(db.browse.where)]); // eslint-disable-line react-hooks/exhaustive-deps
  const columns = got?.ok ? got.columns.slice(1) : [];
  const rows = got?.ok ? got.rows.map((r) => r.slice(1)) : [];
  const rowid = (i: number) => Number(got?.ok ? got.rows[i]?.[0] : NaN);
  const cover = db.prefs.cover === '' ? null : db.prefs.cover && columns.includes(db.prefs.cover) ? db.prefs.cover : coverColumnFor(types, rows);
  const coverKey = got?.ok && cover ? `${db.open}/${db.table}/${cover}/${got.rows.map((r) => r[0]).join(',')}` : '';
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api?.covers || !db.open || !db.table || !cover || !got?.ok) return undefined;
    let live = true;
    const key = coverKey;
    const ids = got.rows.map((r) => Number(r[0])).filter(Number.isInteger).slice(0, 200);
    void api.covers(db.open, db.table, cover, ids).then((r) => { if (live && !isNotesFailure(r)) setCovers({ key, urls: r.covers }); });
    return () => { live = false; };
  }, [coverKey]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!got) return <><DbTools db={db}><Conditions db={db} columns={names} /></DbTools><Loading /></>;
  if (!got.ok) return <><DbTools db={db} /><p className="db-error" role="alert">This table can’t be shown as a gallery: {got.message}</p></>;
  const c = cover ? columns.indexOf(cover) : -1;
  const titleCol = titleColumn(columns, types, [c]);
  const looks = looksOf(columns, types, rows);
  const extra = columns.map((_, j) => j).filter((j) => j !== c && j !== titleCol && !/^id$/i.test(columns[j]!)).slice(0, 5);
  const title = (i: number) => (titleCol >= 0 ? showCell(rows[i]![titleCol] ?? null) : '') || 'Untitled';
  const urls = covers.key === coverKey ? covers.urls : {};
  const typeOf = (x: string) => types.find((t) => t.name === x)?.type ?? '';
  const at = open === null ? -1 : rows.findIndex((_, i) => rowid(i) === open);
  const shownRow: RecordRow | null = at >= 0 ? {
    key: `${db.table}:${open}`, at, columns, values: rows[at]!,
    fixed: columns.map((x) => Boolean(types.find((t) => t.name === x)?.works)),
    save: db.editable ? (j, text) => void db.setCell(open!, columns[j]!, rows[at]![j] ?? null, typedValue(text, typeOf(columns[j]!))) : undefined,
  } : null;
  return (
    <>
      <DbTools db={db}>
        <Conditions db={db} columns={names} />
        <label className="db-board-group">
          <span>Pictures from</span>
          <select aria-label="Pictures from" value={cover ?? ''} onChange={(e) => db.setCover(e.target.value)}>
            <option value="">None</option>
            {columns.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </label>
      </DbTools>
      <div className="db-gallery" aria-label="Gallery">
        {rows.length === 0 && <div className="db-empty"><p>No rows yet.</p></div>}
        <ul className="db-gallery-cards">
          {rows.map((r, i) => {
            const url = urls[String(rowid(i))];
            return (
              <li key={rowid(i)}>
                <button type="button" className="db-gallery-card" aria-label={title(i)} onClick={() => setOpen(rowid(i))}>
                  {cover && <span className="db-gallery-cover" data-empty={!url || undefined}>{url ? <img src={url} alt="" draggable={false} /> : null}</span>}
                  <span className="db-card-title">{title(i)}</span>
                  <CardFields columns={columns} looks={looks} row={r} fields={extra} />
                </button>
              </li>
            );
          })}
          {db.editable && <li><button type="button" className="db-gallery-add" onClick={() => void db.addRow().then((id) => { if (id !== null) setOpen(id); })}>Add a row</button></li>}
        </ul>
      </div>
      {shownRow && (
        <Dialog open onOpenChange={(o) => { if (!o) setOpen(null); }} title={title(at)} className="db-gallery-record"
          actions={<Button kind="primary" onClick={() => setOpen(null)}>Done</Button>}>
          {urls[String(open)] && <img className="db-gallery-picture" src={urls[String(open)]} alt="" />}
          <RecordPanel row={shownRow} />
        </Dialog>
      )}
      {undo && <UndoToast text={undo.label} onUndo={() => void db.undoLast()} onDismiss={() => db.setUndo(null)} />}
      {got.rows.length >= BOARD_ROWS && <p className="db-status">The gallery shows the first {BOARD_ROWS.toLocaleString()} rows. Add a condition to see others.</p>}
    </>
  );
}

function CalendarView({ db }: { db: DatabasesState }) {
  const [got, setGot] = useState<DbResult | null>(null);
  const [month, setMonth] = useState<{ year: number; month: number } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const undo = db.undo && db.undo.db === db.open && db.undo.table === db.table ? db.undo : null;
  const types = db.list.find((d) => d.name === db.open)?.tables.find((t) => t.name === db.table)?.columns ?? [];
  const names = types.map((t) => t.name);
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api || !db.open || !db.table) return undefined;
    let live = true;
    void api.query(db.open, boardQuery({ name: db.table, columns: types }, names, db.browse)).then((r) => { if (live) setGot(r); });
    return () => { live = false; };
  }, [db.open, db.table, db.rows, db.browse.filter, JSON.stringify(db.browse.where)]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!got) return <><DbTools db={db}><Conditions db={db} columns={names} /></DbTools><Loading /></>;
  if (!got.ok) return <><DbTools db={db} /><p className="db-error" role="alert">This table can’t be shown on a calendar: {got.message}</p></>;
  const columns = got.columns.slice(1);
  const rows = got.rows.map((r) => r.slice(1));
  const rowid = (i: number) => Number(got.rows[i]?.[0]);
  const dateCol = db.prefs.dateCol && columns.includes(db.prefs.dateCol) ? db.prefs.dateCol : calendarColumnFor(types, rows);
  const d = dateCol ? columns.indexOf(dateCol) : -1;
  const titleCol = titleColumn(columns, types, [d]);
  // A row's state, when the table has one, colors its card.
  const looks = looksOf(columns, types, rows);
  const s = stateColumn(looks);
  const toneOf = (i: number) => { const c = s >= 0 ? choiceOf(looks[s]!.states, rows[i]![s] ?? null) : null; return c ? { name: c.name, style: { '--choice': choiceColour(c.colour) } as CSSProperties } : null; };
  const title = (i: number) => (titleCol >= 0 ? showCell(rows[i]![titleCol] ?? null) : '') || 'Untitled';
  const byDay = new Map<string, number[]>();
  let undated = 0;
  rows.forEach((r, i) => { const day = d >= 0 ? dayOf(r[d] ?? null)?.day : undefined; if (day) byDay.set(day, [...(byDay.get(day) ?? []), i]); else undated++; });
  // The month shown: as chosen, else this month when it has rows (or nothing does), else the month of the first dated row.
  const now = today();
  const firstDay = [...byDay.keys()].sort()[0];
  const shown = month ?? (firstDay && ![...byDay.keys()].some((k) => k.slice(0, 7) === now.slice(0, 7)) ? monthOf(firstDay) : monthOf(now));
  const key = `${shown.year}-${String(shown.month + 1).padStart(2, '0')}`;
  const days = monthDays(shown.year, shown.month);
  const label = new Date(shown.year, shown.month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const fixed = Boolean(types.find((t) => t.name === dateCol)?.works);
  const moveTo = (i: number, day: string) => { if (dateCol && !fixed && rows[i]) { const was = rows[i]![d] ?? null; const to = withDay(was, day); if (to !== was) void db.setCell(rowid(i), dateCol, was, to); } };
  const addOn = async (day: string) => { const id = await db.addRow(); if (id !== null && dateCol) await db.setCell(id, dateCol, null, day); };
  return (
    <>
      <DbTools db={db}>
        <Conditions db={db} columns={names} />
        <label className="db-board-group">
          <span>Dates from</span>
          <select aria-label="Dates from" value={dateCol ?? ''} onChange={(e) => db.setDateCol(e.target.value || null)}>
            {!dateCol && <option value="">None</option>}
            {columns.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </DbTools>
      <div className="db-calendar" aria-label="Calendar">
        <header className="db-cal-head">
          <button type="button" className="strip-btn" aria-label="Previous month" onClick={() => setMonth(monthOf(`${key}-01`, -1))}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5" /></svg></button>
          <button type="button" className="db-cal-today" onClick={() => setMonth(monthOf(now))}>Today</button>
          <button type="button" className="strip-btn" aria-label="Next month" onClick={() => setMonth(monthOf(`${key}-01`, 1))}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5l5 5-5 5" /></svg></button>
          <h2 className="db-cal-month">{label}</h2>
          {undated > 0 && <span className="db-status">{undated === 1 ? '1 row has' : `${undated} rows have`} no date{dateCol ? ` in ${dateCol}` : ''}</span>}
        </header>
        {d < 0 ? <div className="db-empty"><p>Pick the column that holds dates.</p></div> : (
          <div className="db-cal-grid" role="grid" aria-label={label}>
            {WEEKDAYS.map((w) => <div key={w} className="db-cal-weekday" role="columnheader">{w}</div>)}
            {days.map((day) => {
              const here = byDay.get(day) ?? [];
              const n = Number(day.slice(8));
              return (
                <div key={day} role="gridcell" aria-label={`${day}, ${here.length === 1 ? '1 row' : `${here.length} rows`}`} className="db-cal-day" data-other={day.slice(0, 7) !== key || undefined} data-today={day === now || undefined} data-over={over === day || undefined}
                  onDragOver={(e) => { if (e.dataTransfer.types.includes('application/x-mobius-row')) { e.preventDefault(); setOver(day); } }}
                  onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
                  onDrop={(e) => { e.preventDefault(); setOver(null); const i = Number(e.dataTransfer.getData('application/x-mobius-row')); if (Number.isInteger(i)) moveTo(i, day); }}>
                  <div className="db-cal-date"><span>{n}</span>{db.editable && !fixed && <button type="button" className="db-cal-add" aria-label={`Add a row on ${day}`} title="Add a row on this day" onClick={() => void addOn(day)}>+</button>}</div>
                  <ul className="db-cal-cards">
                    {here.map((i) => (
                      <li key={rowid(i)}>
                        <button type="button" className="db-cal-card" draggable={!fixed} data-tone={toneOf(i) ? true : undefined} style={toneOf(i)?.style} title={[title(i), toneOf(i)?.name].filter(Boolean).join(', ')}
                          onDragStart={(e) => { e.dataTransfer.setData('application/x-mobius-row', String(i)); e.dataTransfer.effectAllowed = 'move'; }}>{title(i)}</button>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {undo && <UndoToast text={undo.label} onUndo={() => void db.undoLast()} onDismiss={() => db.setUndo(null)} />}
      {got.rows.length >= BOARD_ROWS && <p className="db-status">The calendar shows the first {BOARD_ROWS.toLocaleString()} rows. Add a condition to see others.</p>}
    </>
  );
}

/** Form: a new row typed into a form, one field to a column, as Airtable's forms; Add row keeps it and clears the form. */
function FormView({ db }: { db: DatabasesState }) {
  const types = db.list.find((d) => d.name === db.open)?.tables.find((t) => t.name === db.table)?.columns ?? [];
  const fields = formColumns(types);
  const [values, setValues] = useState<Record<string, string>>({});
  const [added, setAdded] = useState(0);
  const undo = db.undo && db.undo.db === db.open && db.undo.table === db.table ? db.undo : null;
  const filled = fields.filter((f) => (values[f.name] ?? '').trim() !== '');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!db.editable || filled.length === 0) return;
    const id = await db.insertRow(filled.map((f) => ({ column: f.name, value: typedValue(values[f.name]!, f.type) })));
    if (id !== null) { setValues({}); setAdded((n) => n + 1); }
  };
  return (
    <form className="db-form" aria-label={`New row in ${db.table}`} onSubmit={(e) => void submit(e)}>
      
      {fields.map((f) => (
        <label key={f.name} className="db-form-field">
          <span>{f.name}</span>
          {f.choices?.length ? (
            <select aria-label={f.name} value={values[f.name] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}>
              <option value="">None</option>
              {f.choices.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
          ) : /date/i.test(f.type) ? (
            <input type="date" aria-label={f.name} value={values[f.name] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))} />
          ) : /int|real|floa|doub|num|dec/i.test(f.type) ? (
            <input type="text" inputMode="decimal" aria-label={f.name} value={values[f.name] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))} />
          ) : /note|desc|about|comment/i.test(f.name) ? (
            <textarea aria-label={f.name} rows={3} value={values[f.name] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))} />
          ) : (
            <input type="text" aria-label={f.name} value={values[f.name] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))} />
          )}
        </label>
      ))}
      <div className="db-form-foot">
        <Button type="submit" kind="primary" disabled={!db.editable || filled.length === 0}>Add row</Button>
        {added > 0 && <span className="db-status" role="status">{added === 1 ? 'Added 1 row' : `Added ${added} rows`}.</span>}
        {!db.editable && <span className="db-status">This database is read-only.</span>}
      </div>
      {undo && <UndoToast text={undo.label} onUndo={() => void db.undoLast()} onDismiss={() => db.setUndo(null)} />}
    </form>
  );
}

/** The ways a table shows, switched between all day. */
const VIEWS: { id: DbView; name: string }[] = [{ id: 'data', name: 'Data' }, { id: 'board', name: 'Board' }, { id: 'gallery', name: 'Gallery' }, { id: 'calendar', name: 'Calendar' }];
/** Pages of a table opened now and then, from its name: each takes the place of the views until Done. */
const PAGES: { id: DbView; name: string; row: string }[] = [{ id: 'structure', name: 'Columns', row: 'Columns…' }, { id: 'form', name: 'New row', row: 'Fill in a form…' }, { id: 'sql', name: 'SQL', row: 'Work in SQL…' }];

/** The views saved for the open table: open one, save what is on screen under a name, or remove one. A list's are its team's. */
function SavedViews({ db }: { db: DatabasesState }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const mine = db.views.filter((v) => v.table === db.table);
  const current = mine.find((v) => isSavedView(v, db.view, db.browse, db.prefs));
  const shared = db.list.find((d) => d.name === db.open)?.list === true;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (await db.saveView(name)) { setName(''); setOpen(false); }
  };
  return (
    <Popover label="Saved views" className="db-saved" open={open} onOpenChange={setOpen}
      trigger={
        <button type="button" className="strip-btn bar-tool-btn db-saved-btn" aria-label={current ? `Saved views, showing ${current.name}` : 'Saved views'} title="Open a saved view, or save this one" data-on={current !== undefined || undefined}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 3.5h9v13L10 13.5l-4.5 3z" /></svg>
          <span>{current ? current.name : 'Views'}</span>
        </button>
      }>
      <PopoverTitle>{shared ? 'Views your team shares' : 'Saved views'}</PopoverTitle>
      {mine.length === 0 && <p className="db-cond-none">None yet. Set a filter, conditions or a sort, then save it here.</p>}
      <ul className="db-saved-list" aria-label="Saved views">
        {mine.map((v) => (
          <li key={v.id}>
            <button type="button" className="db-saved-open" aria-current={current?.id === v.id ? 'true' : undefined} onClick={() => { db.openView(v.id); setOpen(false); }}>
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
    </Popover>
  );
}

const NO_ADD: readonly MenuEntry[] = [];
/** The open table's controls: how it shows, and that view's own tools. On one of its pages, the page's name and the way back. */
function DbTools({ db, children, add = NO_ADD, from = 'data' }: { db: DatabasesState; children?: ReactNode; /** The way of showing the table that Done goes back to. */ from?: DbView; /** What Add makes here, first: a row, a column. */ add?: readonly MenuEntry[] }) {
  const one = useOneBar();
  const page = PAGES.find((p) => p.id === db.view);
  const back = page && <button type="button" className="btn db-page-done" onClick={() => db.show(from)}>Done</button>;
  const rows = db.view === 'data' || db.view === 'board' || db.view === 'gallery' || db.view === 'calendar';
  // The one-row bar has Add and Share; how the table shows, and what of it, stands over the table.
  if (one) {
    const send = (format: 'csv' | 'xlsx') => () => { if (db.open && db.table) void db.exportTable(db.open, db.table, format); };
    const share: MenuEntry[] = [useInEntry(() => (db.open && db.table ? tableParcel(db, db.open, db.table) : null), { detail: 'The table, with all its rows' }), { label: 'Export as Excel', run: send('xlsx') }, { label: 'Export as CSV', run: send('csv') }];
    return <>
      {db.undo && <ToolbarUndoFrom undo={() => void db.undoLast()} canRedo={false} />}
      {db.table && <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: export this table', icon: BAR_ICONS.share, menu: share }} /></OneBarEnd>}
      <OneBarTools app="database" add={[...add, { label: 'Table…', separated: add.length > 0, run: () => sendCommand('new-table') }, { label: 'Import a CSV file…', run: () => window.dispatchEvent(new Event(IMPORT_CSV)) }]} 
        name={db.table ? PAGES.map((p) => ({ label: p.row, run: () => db.show(p.id) })) : undefined}
        tools={[{ label: 'View', entries: VIEWS.map((v) => ({ label: `${v.name} view`, checked: db.view === v.id, run: () => db.show(v.id) })) }]} />
      <div className="db-over" role="group" aria-label="How the table shows">
        {page ? <h2 className="db-page-name">{page.name}</h2> : <ViewSwitch label="View" views={VIEWS} value={db.view} onChange={db.show} />}
        <span className="db-over-own">{back}{children}{db.table && rows && db.canSaveViews && <SavedViews db={db} />}</span>
      </div>
    </>;
  }
  return (
    <ToolbarControls label="Database">
      {children}
      {db.table && rows && db.canSaveViews && <SavedViews db={db} />}
      {children && <span className="db-tools-sep" aria-hidden="true" />}
      <ViewSwitch label="View" views={[...VIEWS, ...PAGES]} value={db.view} onChange={db.show} />
    </ToolbarControls>
  );
}

/** The toolbar's title for Database: the open table, or the database when no table is open. */
export const databasePlace = (db: DatabasesState): string | null => (db.open ? db.table ?? db.open : null);

/** The toolbar's grey line: which database the table is in, and how many columns it has. */
export function databaseSub(db: DatabasesState): string | undefined {
  const table = db.list.find((d) => d.name === db.open)?.tables.find((t) => t.name === db.table);
  if (!db.open || !table) return undefined;
  return `${db.open} · ${table.columns.length === 1 ? '1 column' : `${table.columns.length} columns`}`;
}

/** The open database: a table's rows or columns, or a statement to run, and what it gave. */
export function DatabasePage({ db, review, listPanels = [] }: { db: DatabasesState; review?: { conversation: string } | null; /** The app's list, from the frame: its left panel. */ listPanels?: readonly PanelSpec[] }) {
  const { show, keep, discard } = useDbReview(review, db.open, db.list.find((d) => d.name === db.open)?.list, db.setMessage);
  const [record, setRecord] = useState<RecordRow | null>(null);
  // The way the table last showed, which a page opened from its name goes back to.
  const daily = useRef<DbView>('data');
  if (VIEWS.some((v) => v.id === db.view)) daily.current = db.view;
  const listPlace = useListPlace();
  if (!db.open) {
    return (
      <PanelLayout app="database" panels={listPanels}>
      <section className="db-page empty" aria-label="Database">
        <EmptyState app="database" label="No database open" title={db.list.length ? 'No database open' : 'No databases yet'}
          line={db.list.length ? `Choose one ${listPlace}, or start a new one.` : 'Keep lists of things and what you know about them, as a table, a board, cards or a calendar. Ask Mobius about them in words.'}
          action={{ label: 'New database', run: () => sendCommand('new-database') }}
          also={{ label: 'Import a spreadsheet (CSV)…', run: () => window.dispatchEvent(new Event(IMPORT_CSV)) }}
          starts={DATABASE_STARTS.map((s) => ({ id: s.id, name: s.name, preview: <SheetPreview cells={s.rows} />, run: () => void db.startDatabase(s) }))} />
      </section>
      </PanelLayout>
    );
  }
  const info = db.list.find((d) => d.name === db.open);
  const table = info?.tables.find((t) => t.name === db.table);
  const view: DbView = table ? db.view : 'sql';
  const placeholder = info?.tables[0] ? `SELECT * FROM ${info.tables[0].name} LIMIT 100;` : 'CREATE TABLE …';
  // Query (bottom dock, hidden until asked for): a statement and what it gave, under the table's rows or columns.
  const queryPanel: PanelSpec = { id: 'query', name: 'Query', dock: 'bottom', shown: false, render: () => <div className="db-query"><SqlView db={db} placeholder={placeholder} /></div> };
  // Record (right dock, hidden until asked for): the grid's active row, one column to a line.
  const recordPanel: PanelSpec = { id: 'record', name: 'Record', dock: 'right', shown: false, render: () => <RecordPanel row={record} /> };
  const panels = !table || view === 'sql' ? listPanels : view === 'data' ? [...listPanels, recordPanel, queryPanel] : [...listPanels, queryPanel];
  return (
    <PanelLayout app="database" panels={panels}>
    <section className="db-page" aria-label="Database">
      {show && (
        <div className="note-review db-review" role="status">
          <span className="review-dot" aria-hidden="true" />
          <span className="note-review-text">Mobius changed this database in its last turn.{review && <WhyThis conversation={review.conversation} />}</span>
          <ReviewActions onKeep={keep} onDiscard={discard} />
        </div>
      )}
      {/* The table's name and its line are the toolbar's title (databasePlace); its views and tools sit in the toolbar's middle. */}
      {table && view !== 'data' && view !== 'board' && view !== 'gallery' && view !== 'calendar' && <DbTools db={db} from={daily.current} />}
      {db.message && <p className="db-message" role="alert">{db.message}</p>}
      {db.notice && !db.message && <p className="db-notice" role="status">{db.notice}</p>}
      {view === 'data' && <DataView db={db} onRecord={setRecord} />}
      {view === 'board' && <BoardView db={db} />}
      {view === 'gallery' && <GalleryView db={db} />}
      {view === 'calendar' && <CalendarView db={db} />}
      {view === 'form' && <FormView db={db} />}
      {view === 'structure' && <StructureView db={db} />}
      {view === 'sql' && <SqlView db={db} placeholder={placeholder} />}
    </section>
    </PanelLayout>
  );
}
