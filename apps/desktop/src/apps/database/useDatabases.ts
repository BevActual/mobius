import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotesFailure, type DbCell, type DbChoice, type DbInfo, type DbLinkBack, type DbResult, type DbSavedView, type DbWork } from '@mobius/shared';
import type { DatabaseStart } from '../../common/library/starts';
import { ownColumns } from './db-works';
import { choicesFrom, insertRowSql, insertRowsSql, updateCellsSql, keepTablePrefs, summaryQuery, tablePrefs, type Cond, type Summary, type TablePrefs, addColumnSql, addRowSql, browseQuery, cleanName, dropColumnSql, freeName, newTableSql, renameColumnSql, countQuery, PAGE_ROWS, renameChoiceSql, deleteRowSql, restoreRowSql, structureQuery, updateCellSql, databasePlaceFor, cleanSavedViews, savedViewOf, dropTableSql, FIRST_BROWSE, pageQuery, isReading, quoteIdent, queryHistory, rememberQuery, renameTableSql, tableNameFor, tableQuery, toCsv, type Browse, type Source } from './db-view';
import { nameAfter, onMoved } from '../../common/library/moved';

const LAST_KEY = 'mobius.database.last';
const remembered = (): string | null => { try { return window.localStorage.getItem(LAST_KEY); } catch { return null; } };
const keep = (name: string | null) => { try { if (name) window.localStorage.setItem(LAST_KEY, name); else window.localStorage.removeItem(LAST_KEY); } catch { /* Not kept. */ } };

/** What the page shows for the open database: a table's rows, its columns, or a statement of the person's own. */
export type DbView = 'data' | 'board' | 'gallery' | 'calendar' | 'form' | 'structure' | 'sql';

/** A table as it is read: with its columns, so the ones that work themselves out come too. */
const sourceIn = (list: readonly DbInfo[], name: string, t: string): Source => list.find((d) => d.name === name)?.tables.find((x) => x.name === t) ?? t;

/** The Database app's state: the databases, the open one and its table, the statement typed for it, and what it gave. */
export function useDatabases(active = true) {
  const api = window.mobius.databases;
  const [list, setList] = useState<DbInfo[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [table, setTable] = useState<string | null>(null);
  const [view, setView] = useState<DbView>('data');
  const [browse, setBrowseState] = useState<Browse>(FIRST_BROWSE);
  /** The Data view's page of rows, and how many rows its filter keeps. */
  const [rows, setRows] = useState<DbResult | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  /** Whether the Data view's rows can be changed: a table with rowids (not a view, nor WITHOUT ROWID). */
  const [editable, setEditable] = useState(false);
  /** The last change made in the Data view, and the statement that takes it back. */
  const [undo, setUndo] = useState<{ label: string; sql: string | string[]; db: string; table: string; /** A link made or taken away, to put back in place of a statement. */ link?: { column: string; back: DbLinkBack } } | null>(null);
  /** The open table's conditions, summaries and board grouping, kept per table on this device; and the summaries' values. */
  const [prefs, setPrefs] = useState<TablePrefs>({ where: [], summary: {}, group: null });
  const [summaryRow, setSummaryRow] = useState<DbCell[] | null>(null);
  /** The open database's saved views (a list's are its team's), and a count that goes up each time one is opened. */
  const [views, setViews] = useState<DbSavedView[]>([]);
  const [applied, setApplied] = useState(0);
  const [sql, setSql] = useState('');
  const [result, setResult] = useState<DbResult | null>(null);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState('');
  /** A line that something went well, such as where an export was saved; it goes after a few seconds. */
  const [notice, setNotice] = useState('');
  useEffect(() => { if (!notice) return undefined; const t = window.setTimeout(() => setNotice(''), 5000); return () => window.clearTimeout(t); }, [notice]);
  const [history, setHistory] = useState<string[]>([]);
  /** The statement that gave `result`, run again when the database changes elsewhere. */
  const shown = useRef<string | null>(null);
  const live = useRef({ open, sql, table, browse, list, prefs });
  const viewsNow = useRef(views);
  viewsNow.current = views;
  const viewNow = useRef(view);
  viewNow.current = view;
  live.current = { open, sql, table, browse, list, prefs };

  const refresh = useCallback(async () => {
    const got = await api?.list().catch(() => []);
    setList(got ?? []);
    return got ?? [];
  }, [api]);

  /** Read the Data view's page again: after a change, a sort, a filter or a new page. */
  const look = useCallback(async (name = live.current.open, t = live.current.table, b = live.current.browse, known = live.current.list) => {
    if (!api || !name || !t) { setRows(null); setTotal(null); return; }
    const from = sourceIn(known, name, t);
    const columns = typeof from === 'string' ? [] : from.columns.map((c) => c.name);
    const picks = columns.map((column) => ({ column, summary: live.current.prefs.summary[column] ?? 'none' as Summary }));
    const sums = summaryQuery(from, columns, b, picks);
    const [withId, count, summed] = await Promise.all([api.query(name, browseQuery(from, columns, b, true)), api.query(name, countQuery(from, columns, b.filter, b.where)), sums ? api.query(name, sums) : Promise.resolve(null)]);
    // A table without rowids (or a view) is shown as it is, and cannot be changed here.
    const page = withId.ok ? withId : await api.query(name, browseQuery(from, columns, b));
    // Only what is still open is shown: a slower answer for a table left behind is dropped.
    if (live.current.open !== name || live.current.table !== t) return;
    setEditable(withId.ok);
    setRows(page);
    setTotal(count.ok && typeof count.rows[0]?.[0] === 'number' ? count.rows[0][0] : null);
    // Each picked summary's value, by column; the rest stay empty.
    if (summed?.ok) {
      const values = summed.rows[0] ?? [];
      let k = 0;
      setSummaryRow(picks.map((p) => (p.summary === 'none' ? null : values[k++] ?? null)));
    } else setSummaryRow(null);
  }, [api]);

  const setBrowse = useCallback((change: Partial<Browse>) => {
    const next = { ...live.current.browse, page: 0, ...change };
    setBrowseState(next);
    live.current.browse = next;
    void look(undefined, undefined, next);
  }, [look]);

  const run = useCallback(async (statement?: string, name = live.current.open) => {
    const text = (statement ?? live.current.sql).trim();
    if (!api || !name || !text) return;
    setRunning(true);
    const got = await api.query(name, text);
    setRunning(false);
    setResult(got);
    if (got.ok) {
      setHistory(rememberQuery(name, text));
      shown.current = isReading(text) ? text : null;
      if (!isReading(text)) void refresh().then((known) => look(name, undefined, undefined, known));
    }
  }, [api, refresh, look]);

  /** Open a database, at the given table or its first, showing that table's rows. */
  const choose = useCallback(async (name: string, which?: string) => {
    setOpen(name);
    keep(name);
    setMessage('');
    setHistory(queryHistory(name));
    const known = await refresh();
    void api?.views?.(name).then((got) => { if (live.current.open === name) setViews(got && !isNotesFailure(got) ? cleanSavedViews(got.views) : []); });
    const info = known.find((d) => d.name === name);
    const first = which ?? info?.tables[0]?.name ?? null;
    setTable(first);
    // Board stays Board from table to table; another table opens on its rows.
    setView((v) => (first && v === 'board' ? 'board' : 'data'));
    const kept = first ? tablePrefs(name, first) : { where: [], summary: {}, group: null };
    const b = { ...FIRST_BROWSE, where: kept.where };
    setPrefs(kept);
    setSummaryRow(null);
    setBrowseState(b);
    setSql(first ? tableQuery(first) : '');
    setResult(null);
    shown.current = null;
    live.current = { ...live.current, open: name, table: first, browse: b, list: known, prefs: kept };
    await look(name, first, b, known);
  }, [refresh, look]);

  /** Show another view; the Data view reads its rows again, as SQL may have changed them. */
  const show = useCallback((next: DbView) => {
    setView(next);
    if (next === 'data' || next === 'board' || next === 'calendar') void look();
  }, [look]);

  /** No database open, also when this is before the first look, which then opens none by itself. */
  const startClear = useRef(false);
  const clear = useCallback(async () => {
    startClear.current = true;
    live.current = { ...live.current, open: null, table: null };
    shown.current = null;
    setOpen(null); setTable(null); setResult(null); setRows(null); setSql(''); setMessage('');
    return false;
  }, []);

  useEffect(() => {
    // Nothing is read until the app is first opened (Abilities: apps load when they are used).
    if (!active) return undefined;
    void refresh().then((got) => {
      if (live.current.open || startClear.current) return;
      const last = remembered();
      const found = got.find((d) => d.name === last) ?? got[0];
      if (found) void choose(found.name);
    });
    return api?.onChanged((change) => {
      const now = live.current.open;
      const here = now !== null && (change.name === null || change.name === now);
      void refresh().then((known) => {
        // Changed by Mobius or another program: what is shown is read again.
        if (!here || change.by === 'person') return;
        void look(now, undefined, undefined, known);
        if (shown.current) void run(shown.current, now);
      });
    });
  }, [active, api]); // eslint-disable-line react-hooks/exhaustive-deps

  // Renamed or moved by Mobius, in Files or in another window: the open one follows, on the table and view it shows.
  useEffect(() => onMoved((moves) => {
    if (!moves.some((m) => m.from.startsWith('databases/'))) return;
    const after = (name: string) => [nameAfter('databases', name, moves, '.sqlite'), nameAfter('databases', name, moves, '.list.json')].find((n) => n && n !== name) ?? name;
    const last = remembered();
    if (last && after(last) !== last) keep(after(last));
    const was = live.current.open, now = was && after(was);
    if (!was || !now || now === was) { if (active) void refresh(); return; }
    live.current = { ...live.current, open: now };
    setOpen(now);
    setUndo((u) => (u && u.db === was ? { ...u, db: now } : u));
    void refresh().then((known) => look(now, undefined, undefined, known));
  }), [active, refresh, look]);

  const create = useCallback(async (typed: string, list = false) => {
    const name = databasePlaceFor(typed);
    if (!api || !name) { setMessage('Give the database a name.'); return null; }
    if (list && !api.createList) { setMessage('Lists are not available here.'); return null; }
    const made = await (list ? api.createList!(name) : api.create(name));
    if (isNotesFailure(made)) { setMessage(made.message); return null; }
    // It opens on a table to fill in, not on a blank page: the one the database is for, by its name.
    await api.query(made.name, newTableSql(cleanName(made.name.split('/').pop() ?? '') || 'Table'));
    await choose(made.name);
    return made.name;
  }, [api, choose]);

  /** Keeps a database as a list (a team can change it at once), or a list as a plain database again. */
  const setKind = useCallback(async (name: string, list: boolean) => {
    const done = await api?.setKind?.(name, list);
    if (!done || isNotesFailure(done)) { setMessage(done ? done.message : 'Lists are not available here.'); return false; }
    await refresh();
    return true;
  }, [api, refresh]);

  /** A database or list under another name, or moved into a folder (`Leads` to `Team/Leads`); it stays open. */
  const rename = useCallback(async (name: string, to: string) => {
    const done = await api?.rename?.(name, to);
    if (!done || isNotesFailure(done)) { setMessage(done ? done.message : 'That is not available here.'); return null; }
    if (live.current.open === name) await choose(done.name, live.current.table ?? undefined); else await refresh();
    return done.name;
  }, [api, refresh, choose]);

  const remove = useCallback(async (name: string) => {
    const done = await api?.remove(name);
    if (done && isNotesFailure(done)) { setMessage(done.message); return; }
    if (live.current.open === name) { setOpen(null); setTable(null); keep(null); setResult(null); setRows(null); setSql(''); live.current.open = null; }
    const rest = await refresh();
    if (live.current.open === null && rest[0]) await choose(rest[0].name);
  }, [api, refresh, choose]);

  /** A statement the app writes for the person, such as a rename: its mistake is shown, and the list read again. */
  const change = useCallback(async (name: string, statement: string) => {
    if (!api) return false;
    const got = await api.query(name, statement);
    if (!got.ok) { setMessage(got.message); return false; }
    setMessage('');
    return true;
  }, [api]);

  /** A table's pick-list columns, by column. */
  const choicesIn = (name: string, t: string): [string, DbChoice[]][] => (live.current.list.find((d) => d.name === name)?.tables.find((x) => x.name === t)?.columns ?? []).flatMap((c) => (c.choices?.length ? [[c.name, c.choices] as [string, DbChoice[]]] : []));
  const putChoices = useCallback(async (name: string, t: string, column: string, choices: DbChoice[]) => {
    if (!api?.setChoices) return false;
    const got = await api.setChoices(name, t, column, choices);
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    return true;
  }, [api]);
  /** A database's link columns: which table, which column, and the table they point at. */
  const linksIn = (name: string): { table: string; column: string; to: string }[] => (live.current.list.find((d) => d.name === name)?.tables ?? []).flatMap((x) => x.columns.flatMap((c) => (c.link ? [{ table: x.name, column: c.name, to: c.link }] : [])));
  const putLink = useCallback(async (name: string, t: string, column: string, to: string) => {
    if (!api?.setLink) return false;
    const got = await api.setLink(name, t, column, to);
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    return true;
  }, [api]);
  /** After a rename or a delete: columns that work themselves out go on naming the right column or table. */
  const follow = useCallback(async (name: string, t: string, from: string | null, to: string) => { await api?.worksFollow?.(name, t, from, to); }, [api]);
  const renameTable = useCallback(async (name: string, from: string, typed: string) => {
    const to = typed.trim();
    if (!to || to === from) return true;
    const had = choicesIn(name, from);
    const links = linksIn(name);
    if (!(await change(name, renameTableSql(from, to)))) return false;
    for (const [c, list] of had) { await putChoices(name, to, c, list); await putChoices(name, from, c, []); }
    // Links follow the table, both its own link columns and other tables' links pointing at it.
    for (const l of links) {
      const table = l.table === from ? to : l.table, target = l.to === from ? to : l.to;
      if (table === l.table && target === l.to) continue;
      if (table !== l.table) await putLink(name, l.table, l.column, '');
      await putLink(name, table, l.column, target);
    }
    await follow(name, from, null, to);
    if (live.current.open === name && live.current.table === from) await choose(name, to);
    else await refresh();
    return true;
  }, [change, choose, refresh, follow]);

  const dropTable = useCallback(async (name: string, t: string) => {
    const had = choicesIn(name, t);
    const links = linksIn(name).filter((l) => l.table === t || l.to === t);
    if (!(await change(name, dropTableSql(t)))) return;
    for (const [c] of had) await putChoices(name, t, c, []);
    for (const l of links) await putLink(name, l.table, l.column, '');
    await follow(name, t, null, '');
    if (live.current.open === name && live.current.table === t) await choose(name);
    else await refresh();
  }, [change, choose, refresh, follow]);

  /** A column added, renamed or deleted in the open table: the list and the page read again, a sort on it dropped. */
  const alter = useCallback(async (statement: string, gone?: string, after?: (name: string, t: string) => Promise<unknown>) => {
    const name = live.current.open, t = live.current.table;
    if (!name || !t || !(await change(name, statement))) return false;
    if (after) await after(name, t);
    const known = await refresh();
    let b = live.current.browse;
    if (gone && b.sort?.column === gone) { b = { ...b, sort: null }; setBrowseState(b); live.current.browse = b; }
    live.current.list = known;
    await look(name, t, b, known);
    return true;
  }, [change, refresh, look]);
  const tableHere = () => live.current.list.find((d) => d.name === live.current.open)?.tables.find((x) => x.name === live.current.table)?.columns ?? [];
  const columnsHere = () => tableHere().map((c) => c.name);
  /** Adds a column that works itself out, changes the one called `was`, or takes it away: why it was refused, or null. */
  const setWork = useCallback(async (was: string, work: DbWork | null): Promise<string | null> => {
    const name = live.current.open, t = live.current.table;
    if (!api?.setWork || !name || !t) return 'That is not available here.';
    const done = await api.setWork(name, t, was, work);
    if (isNotesFailure(done)) return done.message;
    const known = await refresh();
    let b = live.current.browse;
    if (was && b.sort?.column === was && work?.name !== was) { b = { ...b, sort: null }; setBrowseState(b); }
    live.current = { ...live.current, list: known, browse: b };
    await look(name, t, b, known);
    return null;
  }, [api, refresh, look]);
  /** A new column at the end; a name already taken gets a number. */
  const addColumn = useCallback((typed: string, type: string) => {
    const t = live.current.table, col = cleanName(typed);
    if (!t || !col) { setMessage('Give the column a name.'); return Promise.resolve(false); }
    return alter(addColumnSql(t, freeName(col, columnsHere()), type));
  }, [alter]); // eslint-disable-line react-hooks/exhaustive-deps
  const renameColumn = useCallback((from: string, typed: string) => {
    const t = live.current.table, to = cleanName(typed);
    if (!t || !to || to === from) return Promise.resolve(true);
    if (columnsHere().some((c) => c !== from && c.toLowerCase() === to.toLowerCase())) { setMessage(`There is already a column called ${to}.`); return Promise.resolve(false); }
    const work = tableHere().find((c) => c.name === from)?.works;
    if (work) return setWork(from, { ...work, name: to }).then((why) => { if (why) setMessage(why); return !why; });
    const had = choicesIn(live.current.open ?? '', t).find(([c]) => c === from)?.[1];
    const link = linksIn(live.current.open ?? '').find((l) => l.table === t && l.column === from)?.to;
    return alter(renameColumnSql(t, from, to), from, async (name, table) => {
      if (had) { await putChoices(name, table, to, had); await putChoices(name, table, from, []); }
      if (link) { await putLink(name, table, from, ''); await putLink(name, table, to, link); }
      await follow(name, table, from, to);
    });
  }, [alter, putChoices, putLink, follow, setWork]); // eslint-disable-line react-hooks/exhaustive-deps
  const dropColumn = useCallback((column: string) => {
    const t = live.current.table;
    if (!t) return Promise.resolve(false);
    if (tableHere().find((c) => c.name === column)?.works) return setWork(column, null).then((why) => { if (why) setMessage(why); return !why; });
    if (ownColumns(tableHere()).length <= 1) { setMessage('A table needs at least one column.'); return Promise.resolve(false); }
    return alter(dropColumnSql(t, column), column, async (name, table) => { await putChoices(name, table, column, []); await putLink(name, table, column, ''); });
  }, [alter, putChoices, putLink, setWork]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Makes a column of the open table a pick list with these choices, or a plain column with none. */
  const setChoices = useCallback(async (column: string, choices: DbChoice[]) => {
    const name = live.current.open, t = live.current.table;
    if (!name || !t || !(await putChoices(name, t, column, choices))) return false;
    live.current.list = await refresh();
    return true;
  }, [putChoices, refresh]);
  /** Makes a column of the open table point at another table's rows, or a plain column again with null. */
  const setLink = useCallback(async (column: string, to: string | null, add = false) => {
    const name = live.current.open, t = live.current.table;
    if (!api?.linkNames || !api.unlinkNames || !name || !t) return false;
    const done = to ? await api.linkNames(name, t, column, to, add, true) : await api.unlinkNames(name, t, column);
    if (isNotesFailure(done)) { setMessage(done.message); return false; }
    setMessage('');
    const back: DbLinkBack = 'to' in done ? { was: done.was, to: done.to } : { was: done.was ?? [], to: null, from: to!, added: done.added ?? [] };
    setUndo({ label: to ? `Linked ${column} to ${to}` : `Unlinked ${column}`, sql: [], db: name, table: t, link: { column, back } });
    const known = await refresh();
    await look(name, t, undefined, known);
    return true;
  }, [api, refresh, look]);
  /** A choice renamed: in every row that holds it too, then in the list. */
  const renameChoice = useCallback(async (column: string, from: string, to: string, choices: DbChoice[]) => {
    const name = live.current.open, t = live.current.table;
    if (!name || !t) return false;
    if (from !== to && !(await change(name, renameChoiceSql(t, column, from, to)))) return false;
    if (!(await putChoices(name, t, column, choices))) return false;
    live.current.list = await refresh();
    await look();
    return true;
  }, [change, putChoices, refresh, look]);
  /** A new empty table in a database, opened: a name already taken gets a number. */
  const newTable = useCallback(async (name: string, typed: string) => {
    const t = cleanName(typed);
    if (!t) { setMessage('Give the table a name.'); return false; }
    const taken = live.current.list.find((d) => d.name === name)?.tables.map((x) => x.name) ?? [];
    const fresh = freeName(t, taken);
    if (!(await change(name, newTableSql(fresh)))) return false;
    await choose(name, fresh);
    return true;
  }, [change, choose]);

  /** The open table's settings changed: kept, and the rows read again. */
  const changePrefs = useCallback((change: Partial<TablePrefs>) => {
    const name = live.current.open, t = live.current.table;
    if (!name || !t) return;
    const next = { ...live.current.prefs, ...change };
    setPrefs(next);
    live.current.prefs = next;
    keepTablePrefs(name, t, next);
    if (change.where) {
      const b = { ...live.current.browse, page: 0, where: next.where };
      setBrowseState(b);
      live.current.browse = b;
    }
    void look();
  }, [look]);
  const setWhere = useCallback((where: Cond[]) => changePrefs({ where }), [changePrefs]);

  const keepViews = useCallback(async (next: DbSavedView[]) => {
    const name = live.current.open;
    if (!api?.setViews || !name) return false;
    const done = await api.setViews(name, next);
    if (isNotesFailure(done)) { setMessage(done.message); return false; }
    setViews(next);
    return true;
  }, [api]);
  /** Saves what is on screen as a view of this table, under a name; a view of that name here is replaced. */
  const saveView = useCallback(async (typed: string) => {
    const t = live.current.table, name = typed.trim();
    if (!t || !name) return false;
    const same = viewsNow.current.find((v) => v.table === t && v.name.toLowerCase() === name.toLowerCase());
    const view = savedViewOf(same?.id ?? `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, name, t, viewNow.current, live.current.browse, live.current.prefs);
    return keepViews(same ? viewsNow.current.map((v) => (v.id === same.id ? view : v)) : [...viewsNow.current, view]);
  }, [keepViews]);
  const removeView = useCallback((id: string) => keepViews(viewsNow.current.filter((v) => v.id !== id)), [keepViews]);
  /** Opens a saved view: its way of showing the rows, its sort, filter, conditions and grouping. */
  const openView = useCallback((id: string) => {
    const v = viewsNow.current.find((x) => x.id === id);
    const name = live.current.open, t = live.current.table;
    if (!v || !name || !t || t !== v.table) return;
    const nextPrefs = { ...live.current.prefs, where: v.where as Cond[], group: v.group, dateCol: v.dateCol, cover: v.cover };
    const b: Browse = { sort: v.sort, filter: v.filter, page: 0, where: nextPrefs.where };
    setPrefs(nextPrefs);
    keepTablePrefs(name, t, nextPrefs);
    setBrowseState(b);
    live.current = { ...live.current, prefs: nextPrefs, browse: b };
    setView(v.show);
    setApplied((n) => n + 1);
    void look(undefined, undefined, b);
  }, [look]);
  const setSummary = useCallback((column: string, summary: Summary) => changePrefs({ summary: { ...live.current.prefs.summary, [column]: summary } }), [changePrefs]);
  const setGroup = useCallback((group: string | null) => changePrefs({ group }), [changePrefs]);
  const setDateCol = useCallback((dateCol: string | null) => changePrefs({ dateCol }), [changePrefs]);
  const setCover = useCallback((cover: string | null) => changePrefs({ cover }), [changePrefs]);

  /** A change made in the Data view: run, then the page read again; the statement that undoes it is kept. */
  const edit = useCallback(async (statement: string, back: { label: string; sql: string } | null) => {
    const name = live.current.open, t = live.current.table;
    if (!name || !t || !(await change(name, statement))) return false;
    setUndo(back && { ...back, db: name, table: t });
    const known = await refresh();
    await look(name, t, undefined, known);
    return true;
  }, [change, refresh, look]);

  const setCell = useCallback((rowid: number, column: string, before: DbCell, after: DbCell) => {
    const t = live.current.table;
    if (!t || before === after) return Promise.resolve(true);
    return edit(updateCellSql(t, column, rowid, after), { label: `Changed ${column}`, sql: updateCellSql(t, column, rowid, before) });
  }, [edit]);

  const deleteRow = useCallback((rowid: number, columns: string[], values: DbCell[]) => {
    const t = live.current.table;
    if (!t) return Promise.resolve(false);
    // What works itself out is not kept, so it is not put back either.
    const kept = new Set(tableHere().filter((c) => c.works).map((c) => c.name));
    const own = columns.map((_, j) => j).filter((j) => !kept.has(columns[j]!));
    return edit(deleteRowSql(t, rowid), { label: 'Deleted a row', sql: restoreRowSql(t, rowid, own.map((j) => columns[j]!), own.map((j) => values[j] ?? null)) });
  }, [edit]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A new row with the values a form gave, as one step to undo; its rowid, or null when it was refused. */
  const insertRow = useCallback(async (values: { column: string; value: DbCell }[]) => {
    const name = live.current.open, t = live.current.table;
    if (!api || !name || !t) return null;
    if (!(await change(name, insertRowSql(t, values)))) return null;
    const id = await api.query(name, `SELECT max(rowid) FROM ${quoteIdent(t)}`);
    const rowid = id.ok && typeof id.rows[0]?.[0] === 'number' ? id.rows[0][0] : null;
    setUndo(rowid === null ? null : { label: 'Added a row', sql: deleteRowSql(t, rowid), db: name, table: t });
    const known = await refresh();
    await look(name, t, undefined, known);
    return rowid;
  }, [api, change, refresh, look]);

  /**
   * Cells pasted from Sheets or Excel: the ones on rows already here are set in one statement, and rows past the end
   * are added in one more; undone together. Returns how many cells were set and rows added, or null when refused.
   */
  const pasteCells = useCallback(async (cells: { rowid: number; column: string; before: DbCell; after: DbCell }[], add: { columns: string[]; rows: DbCell[][] } | null) => {
    const name = live.current.open, t = live.current.table;
    if (!api || !name || !t) return null;
    const changed = cells.filter((c) => c.before !== c.after);
    const back: string[] = [];
    if (changed.length) {
      if (!(await change(name, updateCellsSql(t, changed.map((c) => ({ rowid: c.rowid, column: c.column, value: c.after })))))) return null;
      back.push(updateCellsSql(t, changed.map((c) => ({ rowid: c.rowid, column: c.column, value: c.before }))));
    }
    if (add && add.rows.length) {
      const top = await api.query(name, `SELECT coalesce(max(rowid), 0) FROM ${quoteIdent(t)}`);
      const before = top.ok && typeof top.rows[0]?.[0] === 'number' ? top.rows[0][0] : null;
      if (before !== null && (await change(name, insertRowsSql(t, add.columns, add.rows)))) back.unshift(`DELETE FROM ${quoteIdent(t)} WHERE rowid > ${before}`);
      else add = null;
    }
    const added = add?.rows.length ?? 0;
    const words = [changed.length ? `${changed.length} ${changed.length === 1 ? 'cell' : 'cells'}` : '', added ? `${added} new ${added === 1 ? 'row' : 'rows'}` : ''].filter(Boolean).join(' and ');
    setUndo(back.length ? { label: `Pasted ${words}`, sql: back, db: name, table: t } : null);
    const known = await refresh();
    await look(name, t, undefined, known);
    return { cells: changed.length, rows: added };
  }, [api, change, refresh, look]);

  /** A new empty row, shown on the last page unless the rows are sorted. */
  const addRow = useCallback(async () => {
    const name = live.current.open, t = live.current.table;
    if (!api || !name || !t) return null;
    // Columns that need a value and have no default would refuse an empty row, so they start blank.
    const cols = await api.query(name, structureQuery(t));
    const needed = cols.ok ? cols.rows.filter(([, , notnull, dflt, pk]) => notnull && dflt === null && !pk).map(([n, type]) => ({ name: String(n), type: String(type ?? '') })) : [];
    if (!(await change(name, addRowSql(t, needed)))) return null;
    // Each query has its own connection, so last_insert_rowid() would say 0: the new row is the one with the highest rowid.
    const id = await api.query(name, `SELECT max(rowid) FROM ${quoteIdent(t)}`);
    const rowid = id.ok && typeof id.rows[0]?.[0] === 'number' ? id.rows[0][0] : null;
    setUndo(rowid === null ? null : { label: 'Added a row', sql: deleteRowSql(t, rowid), db: name, table: t });
    const known = await refresh();
    const rows = known.find((d) => d.name === name)?.tables.find((x) => x.name === t)?.rows ?? 0;
    const next = { ...live.current.browse, filter: '', page: live.current.browse.sort ? 0 : Math.max(0, Math.ceil(rows / PAGE_ROWS) - 1) };
    setBrowseState(next);
    live.current.browse = next;
    await look(name, t, next, known);
    return rowid;
  }, [api, change, refresh, look]);

  const undoLast = useCallback(async () => {
    if (!undo) return;
    setUndo(null);
    if (undo.link) {
      const done = await api?.linkBack?.(undo.db, undo.table, undo.link.column, undo.link.back);
      if (done && isNotesFailure(done)) setMessage(done.message);
    }
    // A paste is undone in more than one statement: each in turn, stopping at one refused.
    for (const sql of typeof undo.sql === 'string' ? [undo.sql] : undo.sql) if (!(await change(undo.db, sql))) break;
    const known = await refresh();
    if (live.current.open === undo.db && live.current.table === undo.table) await look(undo.db, undo.table, undefined, known);
  }, [api, undo, change, refresh, look]);

  /** Every row of a table, or its first `most`, read a thousand at a time (the most one query gives). */
  const tableRows = useCallback(async (name: string, t: string, most = 1_000_000): Promise<{ columns: string[]; rows: DbCell[][] } | null> => {
    if (!api) return null;
    let columns: string[] = [];
    const all: DbCell[][] = [];
    for (let offset = 0; ; offset += 1000) {
      const got = await api.query(name, pageQuery(sourceIn(live.current.list, name, t), offset));
      if (!got.ok) { setMessage(got.message); return null; }
      columns = got.columns;
      all.push(...got.rows);
      if (got.rows.length < 1000 || offset >= most) break;
    }
    return { columns, rows: all };
  }, [api]);
  const tableCsv = useCallback(async (name: string, t: string): Promise<string | null> => {
    const all = await tableRows(name, t);
    return all && toCsv(all.columns, all.rows);
  }, [tableRows]);

  /** Every row of a table to Exports, as CSV or Excel; the line says where it went. */
  const exportTable = useCallback(async (name: string, t: string, format: 'csv' | 'xlsx') => {
    const saved = await api?.export?.(name, t, format).catch(() => null);
    if (saved?.ok) { setMessage(''); setNotice(`Saved to ${saved.saved}`); return saved.saved; }
    setMessage(`${t} could not be exported${saved && !saved.ok ? `: ${saved.message}` : ''}.`);
    return null;
  }, [api]);

  /** A CSV file as a new table in the open database, or in a new one called Data when there is none. */
  /** A database made from one of the starts (starts.ts), with its table and pick list, then opened. */
  const startDatabase = useCallback(async (start: DatabaseStart) => {
    if (!api) return;
    const made = await api.create(freeName(start.name, list.map((d) => d.name)));
    if (isNotesFailure(made)) { setMessage(made.message); return; }
    const done = await api.importCsv(made.name, start.table, toCsv([...start.rows[0]!], start.rows.slice(1).map((r) => [...r])));
    if (isNotesFailure(done)) { setMessage(done.message); return; }
    if (start.choices) await putChoices(made.name, done.table, start.choices.column, choicesFrom([...start.choices.values]));
    await refresh();
    await choose(made.name, done.table);
  }, [api, list, putChoices, refresh, choose]);

  const importFile = useCallback(async (file: File) => {
    if (!api) return;
    if (file.size > 30 * 1024 * 1024) { setMessage('That file is over 30 MB.'); return; }
    let name = live.current.open;
    if (!name) {
      const made = await api.create('Data');
      name = isNotesFailure(made) ? (list.find((d) => d.name === 'Data') ? 'Data' : null) : made.name;
      if (!name) { setMessage('A database could not be made for it.'); return; }
    }
    const info = (await refresh()).find((d) => d.name === name);
    let t = tableNameFor(file.name);
    for (let n = 2; info?.tables.some((x) => x.name.toLowerCase() === t.toLowerCase()); n++) t = `${tableNameFor(file.name)}_${n}`;
    const done = await api.importCsv(name, t, await file.text());
    if (isNotesFailure(done)) { setMessage(`It could not be imported: ${done.message}.`); return; }
    await choose(name, done.table);
  }, [api, list, refresh, choose]);

  return {
    available: api !== undefined, list, open, table, view, show, browse, setBrowse, rows, total, sql, setSql, result, running, message, setMessage, history,
    editable, undo, setUndo, setCell, deleteRow, addRow, insertRow, pasteCells, undoLast,
    addColumn, renameColumn, dropColumn, setChoices, renameChoice, canChoose: Boolean(api?.setChoices), setLink, canLink: Boolean(api?.linkNames), setWork, canWork: Boolean(api?.setWork), newTable, exportTable, notice, prefs, setWhere, setSummary, setGroup, setDateCol, setCover, summaryRow, views, canSaveViews: Boolean(api?.setViews), saveView, removeView, openView, applied,
    run, choose, clear, create, setKind, rename, remove, renameTable, dropTable, tableCsv, tableRows, startDatabase, importFile, refresh,
  };
}
export type DatabasesState = ReturnType<typeof useDatabases>;
