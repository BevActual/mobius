import { FromMobius } from '../../common/between/FromMobius';
import { useIn } from '../../common/between/handing';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { onCommand, sendCommand } from '../../common/basics/commands';
import { KEPT_EVENT, fileKept, turnId } from '../../review/ReviewStrip';
import { TURN_SHOWN_EVENT, keepShown } from '../../review/shown-turn';
import { isNotesFailure, type DbCell, type DbResult, type WorkbookInfo } from '@mobius/shared';
import { ChoicesDialog } from './DbChoices';
import { LinkDialog, linkId } from './DbLinks';
import { Grid, type GridEdit, type GridHead } from './DbGrid';
import { columnsOf, Loading, useLinks, type At, type CellMenu, type Step } from './DbParts';
import { AskOfRow, RowBeside, rowParcel, titleOf, type ChosenRow } from './DbRow';
import { DbStart, useListAnswers } from './DbStart';
import { DbTools, IMPORT_CSV, tableParcel, VIEWS } from './DbTools';
import { BoardView, CalendarView, GalleryView } from './DbCards';
import { type Summary, pastedCells, databaseFile, databaseLabel, databaseOfFile, formColumns, choicesFrom, choiceValuesQuery, columnKind, type ColumnKind, COLUMN_TYPES, COND_OPS, SUMMARIES, createdQuery, editText, ROWID, typedValue, nextCell, nextSort, PAGE_ROWS, pageLine, quoteIdent, sheetToCsv, structureQuery, toCsv } from './db-view';
import { databaseChangeSaid, MarksHere, marksIn, NO_MARKS, useMarks, useTurnInDatabase } from './db-changed';
import { looksOf } from './db-look';
import type { DatabasesState, DbView } from './useDatabases';
import { ownColumns, saysOf } from './db-works';
import { WorkCard } from './DbWorkCard';
import { ReviewActions, WhyThis } from '../../review/ReviewBar';
import { EmptyState } from '../../common/basics/EmptyState';
import { SheetPreview } from '../../common/library/StartChoices';
import { DATABASE_STARTS } from '../../common/library/starts';
import { ContextMenu, type ContextMenuItem } from '../../common/basics/ContextMenu';
import { useFolderSharing } from '../../common/people/folder-sharing';
import { BAR_ICONS, Button, Checkbox, useListPlace, useShowPanelTab, PanelLayout, SidebarSearch, UndoToast, type PanelSpec } from '../../ui';
import { SideNew } from '../../common/library/SideNew';
import { GuestList } from '../../common/people/GuestList';
import { makeGuest, type Guest } from '../../common/people/guest-pages';
import './database.css';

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

export function DatabaseSidebar({ db, pin, changed, views, forms, onDatabase }: { /** Forms, kept here with the answers they gather (guest-pages.ts). */ forms?: Guest; db: DatabasesState; pin: ReactNode; changed?: ReadonlySet<string>; views?: SidebarViews; /** A database or table chosen here, while a view is open: back to the tables. */ onDatabase?: () => void }) {
  const choose = (name: string, table?: string) => { onDatabase?.(); return db.choose(name, table); };
  useListAnswers();
  const [formFolder, setFormFolder] = useState(false);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [asList, setAsList] = useState(false);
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
      <SideNew item="database" onNew={() => { onDatabase?.(); setNaming(true); }} others={[
        ...(forms ? [{ label: 'New form', icon: forms.icon, run: () => void makeGuest(forms, forms.showing ? forms.state.page?.path.split('/')[0] : null) }] : []),
        ...(views ? [{ label: 'New dashboard', icon: <ViewIcon />, run: views.onNew }] : []),
        ...(forms ? [{ label: 'New folder for forms…', icon: BAR_ICONS.newFolder, separated: true, run: () => setFormFolder(true) }] : []),
      ]} />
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
      if (live) setKept(id !== null && name !== null && fileKept(id, databaseFile(name, list)));
    };
    void check();
    window.addEventListener(KEPT_EVENT, check);
    // The next turn's changes, with this one's still in front.
    window.addEventListener(TURN_SHOWN_EVENT, check);
    return () => { live = false; window.removeEventListener(KEPT_EVENT, check); window.removeEventListener(TURN_SHOWN_EVENT, check); };
  }, [review?.conversation, name, list]); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = async () => {
    if (!review) return;
    if (name) await keepShown(review.conversation, databaseFile(name, list), (f) => f.startsWith('databases/') && databaseOfFile(f.slice('databases/'.length)) === name);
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


/** A table's rows: filtered, sorted by a column, a page at a time; in a table with rowids, changed in place. */


function DataView({ db, wide, onEmail }: { db: DatabasesState; onEmail?: ((to: string) => void) | undefined; /** Room for the chosen row beside the table. */ wide: boolean; }) {
  const [filter, setFilter] = useState(db.browse.filter);
  const [editing, setEditingAt] = useState<(At & { typed?: string }) | null>(null);
  const [cell, setActive] = useState<At>({ row: 0, col: 0 });
  const marks = useMarks();
  /** The person picked a row here, so a change of Mobius's does not take the card from it. */
  const chose = useRef(false);
  const [menu, setMenu] = useState<CellMenu | null>(null);
  /** The row whose name was pressed in a narrow window, where its card would lie over the table's other columns. */
  const [picked, setPicked] = useState<number | null>(null);
  const showCard = useShowPanelTab();
  useEffect(() => { setFilter(db.browse.filter); setEditing(null); setActive({ row: 0, col: 0 }); setPicked(null); chose.current = false; }, [db.table]); // eslint-disable-line react-hooks/exhaustive-deps
  // A saved view opened: the filter box says what it filters by.
  useEffect(() => { setFilter(db.browse.filter); }, [db.applied]); // eslint-disable-line react-hooks/exhaustive-deps
  // Typing settles for a moment before the rows are read again.
  useEffect(() => {
    if (filter === db.browse.filter) return undefined;
    const t = window.setTimeout(() => db.setBrowse({ filter }), 200);
    return () => window.clearTimeout(t);
  }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps
  // While a cell is typed into, the rows stay as they were: a cell kept on the way may sort its row elsewhere or hide
  // it, and what is being typed must go on into the row it was started in.
  const [held, setHeld] = useState<DbResult | null>(null);
  const r = editing && held ? held : db.rows;
  const setEditing = (at: (At & { typed?: string }) | null) => {
    setEditingAt(at);
    if (at) { setHeld(r); return; }
    setHeld(null);
    // Back to the rows as they are now: the active cell stays in its row, wherever that went.
    const were = r, are = db.rows;
    if (were?.ok && are?.ok && were !== are && were.columns[0] === ROWID) setActive((c) => { const row = are.rows.findIndex((x) => x[0] === were.rows[c.row]?.[0]); return row < 0 ? c : { row, col: c.col }; });
  };
  const shown = r?.ok ? r.rows.length : 0;
  const filtered = db.browse.filter.trim() !== '' || (db.browse.where ?? []).some((c) => !COND_OPS.find((o) => o.op === c.op)?.needsValue || c.value.trim() !== '');
  const last = db.total !== null ? (db.browse.page + 1) * PAGE_ROWS >= db.total : shown < PAGE_ROWS;
  // In a table that can be changed, each row comes with its rowid first; it is kept, not shown.
  const hasId = db.editable && r?.ok === true && r.columns[0] === ROWID;
  const columns = r?.ok ? (hasId ? r.columns.slice(1) : r.columns) : [];
  const rows = r?.ok ? (hasId ? r.rows.map((x) => x.slice(1)) : r.rows) : [];
  const rowid = (i: number) => (r?.ok && hasId ? Number(r.rows[i]?.[0]) : NaN);
  const types = columnsOf(db);
  const typeOf = (c: string) => types.find((t) => t.name === c)?.type ?? '';
  const choicesOf = (c: string) => types.find((t) => t.name === c)?.choices;
  const choices = columns.map(choicesOf);
  const works = columns.map((c) => types.find((t) => t.name === c)?.works);
  const looks = looksOf(columns, types, rows);
  // With the Desk on the key is of use to few: it is the last line of the row's card.
  const hidden = (j: number) => looks[j]?.look === 'key' && columns.length > 1;
  const active = hidden(cell.col) ? { row: cell.row, col: cell.col === 0 ? 1 : 0 } : cell;
  /** The card of a column that works itself out: the one being changed, or '' for a new one. */
  const [working, setWorking] = useState<string | null>(null);
  // Link columns: the names of the rows this page points at, read once the page is here.
  const linkTo = columns.map((c) => types.find((t) => t.name === c)?.link);
  const links = useLinks(db, columns, rows, r);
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
    if (to) { e.preventDefault(); chose.current = true; if (hidden(to.col)) to.col = to.col === 0 ? 1 : Math.max(0, to.col - 1); setActive(to); return; }
    if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); if (works[col]) setWorking(columns[col]!); else setEditing({ row, col }); }
    else if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') { e.preventDefault(); const b = (e.target as HTMLElement).getBoundingClientRect(); setMenu({ x: b.left + 8, y: b.bottom, row, col }); }
    else if (e.key === 'Delete' && ctrl) { e.preventDefault(); removeRow(row); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); setNull(row, col); }
    else if (ctrl && e.key.toLowerCase() === 'c') { e.preventDefault(); void navigator.clipboard?.writeText(copyText(row, col)); }
    else if (ctrl && e.key.toLowerCase() === 'z' && db.undo) { e.preventDefault(); void db.undoLast(); }
    // Typing goes into the cell, as in Sheets, and never to the keys of whatever else is on the page.
    else if (e.key.length === 1 && !ctrl && !e.altKey) { e.preventDefault(); e.stopPropagation(); if (!works[col]) setEditing({ row, col, typed: e.key }); }
  };
  /** What is typed while the next row is being made: it goes into that row's first cell. */
  const early = useRef<{ text: string; stop: () => void } | null>(null);
  const catchKeys = () => {
    early.current?.stop();
    const got = { text: '', stop: () => { window.removeEventListener('keydown', on, true); early.current = null; } };
    const on = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length === 1) got.text += e.key; else if (e.key === 'Backspace') got.text = got.text.slice(0, -1); else if (e.key !== 'Tab' && e.key !== 'Enter') return;
      e.preventDefault(); e.stopPropagation();
    };
    window.addEventListener('keydown', on, true);
    early.current = got;
  };
  useEffect(() => () => early.current?.stop(), []);
  const nextRow = (kept: boolean) => {
    const none = () => { early.current?.stop(); document.querySelector<HTMLElement>('.db-grid td[tabindex="0"]')?.focus(); };
    if (!kept) { none(); return; }
    void db.addRow().then((id) => { if (id === null) none(); else setFresh(id); });
  };
  /** Tab while typing: the next cell a person fills in opens, along the row and then the row after; past the last one a new row begins. */
  const along = (from: At, by: Step, now: DbCell | undefined) => {
    const next = nextCell(from, by, rows.length, columns.map((_, j) => !works[j] && !hidden(j)));
    setActive(next ?? from);
    if (!next || !r?.ok) {
      setEditing(null);
      // Past the last cell of a row with something in it, the next row begins, as most tables do.
      const filled = rows[from.row]?.some((v, j) => !works[j] && !hidden(j) && (j === from.col && now !== undefined ? now : v) !== null && (j === from.col && now !== undefined ? now : v) !== '');
      if (by < 0 || !filled || !last || filtered || db.browse.sort) return false;
      catchKeys();
      return 'row';
    }
    setEditingAt(next);
    setHeld(now === undefined ? r : { ...r, rows: r.rows.map((x, i) => (i === from.row ? x.map((v, j) => (j === from.col + 1 ? now : v)) : x)) });
    return true;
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
    save, editing, setEditing, along, nextRow, valueOf: (j, text) => typedValue(text, typeOf(columns[j]!)), active, onKey, paste, openWork: db.canWork ? setWorking : undefined,
    setActive: (to) => {
      chose.current = true;
      setActive(to);
      if (wide) return;
      const name = looks[to.col]?.look === 'title';
      if (name && picked === to.row) showCard('record');
      setPicked(name ? to.row : null);
    },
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
    { label: 'Use in…', separated: true, run: () => { const at: ChosenRow = { rowid: rowid(m.row), at: m.row, columns, values: rows[m.row]!, looks }; useIn([rowParcel(titleOf(at, db), at, (j) => copyText(m.row, j))]); } },
    { label: 'Delete row', keys: 'Ctrl+Delete', danger: true, separated: true, run: () => removeRow(m.row) },
  ];
  // What Mobius added, or else changed first, is the row the card shows, until the person picks one.
  const added = hasId && r?.ok ? r.rows.findIndex((x) => marks.rows.has(Number(x[0]))) : -1;
  const first = added >= 0 || !hasId || !r?.ok ? added : r.rows.findIndex((x) => Boolean(marks.cells[String(x[0])]));
  useEffect(() => {
    if (first < 0 || chose.current || editing) return;
    setActive({ row: first, col: 0 });
    requestAnimationFrame(() => document.querySelector(`.db-result .db-grid tbody tr:nth-child(${first + 1})`)?.scrollIntoView({ block: 'center', inline: 'nearest' }));
  }, [first, db.table]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new row opens its first cell for typing once it is on the page.
  const [fresh, setFresh] = useState<number | null>(null);
  useEffect(() => {
    if (fresh === null || !r?.ok || !hasId) return;
    const at = r.rows.findIndex((x) => x[0] === fresh);
    if (at >= 0) { const c = Math.max(0, types.findIndex((x) => !x.works && !/^id$/i.test(x.name))); setActive({ row: at, col: c }); setEditing({ row: at, col: c, ...(early.current?.text ? { typed: early.current.text } : {}) }); early.current?.stop(); setFresh(null); }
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
    adding: adding ? <AddColumn db={db} compact onDone={() => { setAdding(false); if (shown === 0) requestAnimationFrame(() => document.querySelector<HTMLElement>('.db-empty .btn.primary')?.focus()); }} /> : null,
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
  const at = Math.min(active.row, rows.length - 1);
  // The first row is chosen until another is, so there is always one to read; its card gives way to a column's own.
  const card: ChosenRow | null = working === null && rows[at] && (wide || picked === at) ? { rowid: rowid(at), at: db.browse.page * PAGE_ROWS + at, columns, values: rows[at]!, looks } : null;
  const line = r?.ok && shown > 0 && (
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
  );
  return (
    <>
      <RowBeside db={db} row={card} onEmail={onEmail} />
      <DbTools db={db} add={hasId ? [{ label: 'Row', run: () => void db.addRow().then((id) => setFresh(id)) }, { label: 'Column', run: () => setAdding(true) }, ...(db.canWork ? [{ label: 'Worked-out column…', run: () => setWorking('') }] : [])] : undefined}>
        <input className="side-search db-filter" type="search" aria-label="Filter rows" placeholder="Filter rows" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setFilter(''); }} />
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
        {r?.ok && <Grid marks={marks} rowid={rowid} works={works} picked={working} looks={looks} choices={choices} links={links} columns={columns} rows={rows} sort={db.browse.sort} onSort={(c) => db.setBrowse({ sort: nextSort(db.browse.sort, c) })} edit={edit} head={head}
          foot={summarised && (shown > 0 || db.browse.page > 0) ? <SummaryRow db={db} columns={columns} numeric={numeric} /> : undefined} after={line} />}
        {r?.ok && shown === 0 && db.browse.page === 0 && (
          <div className="db-empty">
            <p>{filtered ? 'No rows match.' : 'No rows yet.'}</p>
            {!filtered && hasId && <div className="db-empty-acts"><button type="button" className="btn primary" onClick={() => void db.addRow().then((id) => setFresh(id))}>Add row</button><button type="button" className="btn" onClick={() => setAdding(true)}>Add column</button></div>}
          </div>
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
            <td key={c} data-look={/^id$/i.test(c) ? 'key' : undefined}>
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

/** The toolbar's title for Database: the open table, or the database when no table is open. */
export const databasePlace = (db: DatabasesState): string | null => (db.open ? db.table ?? db.open : null);

/** The toolbar's grey line: which database the table is in, and how many columns it has. */
export function databaseSub(db: DatabasesState): string | undefined {
  const table = db.list.find((d) => d.name === db.open)?.tables.find((t) => t.name === db.table);
  if (!db.open || !table) return undefined;
  return `${db.open} · ${table.columns.length === 1 ? '1 column' : `${table.columns.length} columns`}`;
}

/** The page is at least this wide where the chosen row's card has a place of its own. */
const BESIDE_FROM = 960;

/** The open database: a table's rows or columns, or a statement to run, and what it gave. */
export function DatabasePage({ db, review, onEmail, onAsk, listPanels = [] }: { db: DatabasesState; /** Asks Mobius about a row. */ onAsk?: (prompt: string) => void; /** Starts a message in Mail to an address a row has. */ onEmail?: (to: string) => void; review?: { conversation: string } | null; /** The app's list, from the frame: its left panel. */ listPanels?: readonly PanelSpec[] }) {
  const asList = db.list.find((d) => d.name === db.open)?.list;
  const { show, keep, discard } = useDbReview(review, db.open, asList, db.setMessage);
  const change = useTurnInDatabase(review?.conversation ?? null, db.open && databaseFile(db.open, asList));
  // The way the table last showed, which a page opened from its name goes back to.
  const daily = useRef<DbView>('data');
  if (VIEWS.some((v) => v.id === db.view)) daily.current = db.view;
  const listPlace = useListPlace();
  // Whether the page has room for the chosen row beside its table (the same width as in db-desk.css).
  const [page, setPage] = useState<HTMLElement | null>(null);
  const [wide, setWide] = useState(true);
  useEffect(() => {
    if (!page) return undefined;
    const watch = new ResizeObserver(([entry]) => { if (entry) setWide(entry.contentRect.width >= BESIDE_FROM); });
    watch.observe(page);
    return () => watch.disconnect();
  }, [page]);
  if (!db.open) {
    return (
      <PanelLayout app="database" panels={listPanels}>
      <section className="db-page empty" aria-label="Database">
        <DbStart db={db} />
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
  const panels = !table || view === 'sql' ? listPanels : [...listPanels, queryPanel];
  return (
    <AskOfRow.Provider value={onAsk ?? null}>
    <MarksHere.Provider value={show ? marksIn(change, db.table) : NO_MARKS}>
    <PanelLayout app="database" panels={panels}>
    <section ref={setPage} className="db-page" aria-label="Database" data-desk>
      <DbStart db={db} />
      {show && (
        <div className="note-review db-review" role="status">
          <span className="review-dot" aria-hidden="true" />
          <span className="note-review-text">{`Mobius ${(change && databaseChangeSaid(change)) ?? 'changed this database'} in its last turn.`}{review && <WhyThis conversation={review.conversation} />}</span>
          <ReviewActions onKeep={keep} onDiscard={discard} />
        </div>
      )}
      {/* The table's name and its line are the toolbar's title (databasePlace); its views and tools sit in the toolbar's middle. */}
      {table && view !== 'data' && view !== 'board' && view !== 'gallery' && view !== 'calendar' && <DbTools db={db} from={daily.current} />}
      {db.message && <p className="db-message" role="alert">{db.message}</p>}
      {db.notice && !db.message && <p className="db-notice" role="status">{db.notice}</p>}
      {view === 'data' && <DataView db={db} wide={wide} onEmail={onEmail} />}
      {view === 'board' && <BoardView db={db} onEmail={onEmail} />}
      {view === 'gallery' && <GalleryView db={db} onEmail={onEmail} />}
      {view === 'calendar' && <CalendarView db={db} onEmail={onEmail} />}
      {view === 'form' && <FormView db={db} />}
      {view === 'structure' && <StructureView db={db} />}
      {view === 'sql' && (table || db.view === 'sql' ? <SqlView db={db} placeholder={placeholder} /> : (
        <EmptyState app="database" label="No tables" title="No tables yet" line="A table keeps one kind of thing: a row for each, and a column for each thing you know about it."
          action={{ label: 'New table', run: () => sendCommand('new-table') }}
          also={{ label: 'Import a spreadsheet (CSV)…', run: () => window.dispatchEvent(new Event(IMPORT_CSV)) }} />
      ))}
    </section>
    </PanelLayout>
    </MarksHere.Provider>
    </AskOfRow.Provider>
  );
}
