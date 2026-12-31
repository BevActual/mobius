import { useEffect, useMemo, useRef, useState } from 'react';
import { ContextMenu, type ContextMenuItem } from '../../../common/basics/ContextMenu';
import { BAR_ICONS, Button, Dialog, OneBarTools, useListPlace, useOneBar, ToolbarUndoFrom, type BarTool, type MenuEntry, UndoToast } from '../../../ui';
import { EmptyState } from '../../../common/basics/EmptyState';
import { newItemIn, type SidebarWords } from '../../../common/library/NotesSidebar';
import { ReviewActions, WhyThis } from '../../../review/ReviewBar';
import { APP_ICONS } from '../../../common/basics/Rail';
import type { NotesState } from '../../../common/library/useNotes';
import { databaseLabel } from '../db-view';
import { useFileReview } from '../../../review/useFileReview';
import type { DbInfo, MadeCard } from '@mobius/shared';
import { countText, TILE_ROWS, tileContent, tileQueries, tileQueryKey, tileSummary, type TileTarget, type ViewSources } from './views-data';
import {
  showsOf, TILE_KINDS, addTile, changeTile, changedTiles, moveTile, parseView, removeTile, removedTiles, starterView, tileKind,
  tileTitle, writeView, type Tile, type TileKind, type View,
} from './views-format';
import { MadeBody } from '../../../common/made/MadeParts';
import { ticked } from '../../../common/made/made-format';
import './views.css';

export const VIEWS_WORDS: SidebarWords = { app: 'Dashboards', group: 'folder', groups: 'Folders', item: 'dashboard', items: 'dashboards', about: 'Dashboards are live tiles from your other apps, kept as JSON files in your workspace, so Mobius can make and change them too.', defaultGroup: 'Dashboards' };

/** A new view in the open view's folder, or the first, or a folder made for it. */
export const newView = (views: NotesState) => newItemIn(views, views.page?.path.split('/')[0], VIEWS_WORDS.defaultGroup);

/** The view the Desk shows as its widgets (one at a time), kept on this computer. */
const PIN_KEY = 'mobius.home.view';
const PIN_EVENT = 'mobius:home-view';
export function pinnedViewPath(): string | null {
  try { return window.localStorage.getItem(PIN_KEY) || null; } catch { return null; }
}
export function setPinnedViewPath(path: string | null): void {
  try { if (path) window.localStorage.setItem(PIN_KEY, path); else window.localStorage.removeItem(PIN_KEY); } catch { /* Not kept. */ }
  window.dispatchEvent(new CustomEvent(PIN_EVENT));
}
/** The widgets that were on the Desk before a dashboard took their place. */
const BEFORE_KEY = 'mobius.home.view-before';
/** A dashboard's tiles on the Desk in place of the widgets there; taken off, those are back. */
export function showOnDesk(path: string, on: boolean): void {
  try {
    const now = pinnedViewPath(), before = window.localStorage.getItem(BEFORE_KEY);
    if (on) {
      if (now && now !== path && !before) window.localStorage.setItem(BEFORE_KEY, now);
      setPinnedViewPath(path);
    } else {
      window.localStorage.removeItem(BEFORE_KEY);
      setPinnedViewPath(before && before !== path ? before : null);
    }
  } catch { setPinnedViewPath(on ? path : null); }
}
/** The pinned view's path (or a space's own), following a pin or unpin anywhere in the window. */
export function usePinnedView(space = ''): string | null {
  const [, again] = useState(0);
  useEffect(() => { const on = () => again((n) => n + 1); window.addEventListener(PIN_EVENT, on); return () => window.removeEventListener(PIN_EVENT, on); }, []);
  return widgetsPath(space);
}

/** Says that a view was changed from outside its page, so the one shown on the Desk reads it again. */
export const TILES_EVENT = 'mobius:view-tiles';

/** Where a space keeps its widgets: the view pinned to the Desk, or the space's own, made the first time it is needed. */
const spaceKey = (space: string) => `${PIN_KEY}:${space}`;
export function widgetsPath(space: string): string | null {
  if (!space) return pinnedViewPath();
  try { return window.localStorage.getItem(spaceKey(space)) || null; } catch { return null; }
}
export function setWidgetsPath(space: string, path: string | null): void {
  if (!space) { setPinnedViewPath(path); return; }
  try { if (path) window.localStorage.setItem(spaceKey(space), path); else window.localStorage.removeItem(spaceKey(space)); } catch { /* Not kept. */ }
  window.dispatchEvent(new CustomEvent(PIN_EVENT));
}

/** Keeps a card as a widget of a space, or of the Desk, after those already there. Says how to take it back, or null when it could not be kept. */
export const keepWidget = (space: string, name: string, card: MadeCard) => addWidget(space, name, 'card', { card });
/** Adds a widget to a space, or to the Desk, the same way. */
export async function addWidget(space: string, name: string, kind: TileKind, fields: Parameters<typeof addTile>[2]): Promise<(() => Promise<void>) | null> {
  const api = window.mobius.views;
  if (!api) return null;
  let path = widgetsPath(space);
  let now = path ? await api.read(path) : null;
  let made = false;
  if (!now || !('content' in now)) {
    // The folder is there already after the first one, which is no problem.
    await api.createNotebook('Desk');
    const page = await api.createPage('Desk', name);
    if (!('path' in page)) return null;
    path = page.path;
    now = page;
    made = true;
  }
  const parsed = made ? null : parseView(now.content);
  if (parsed && !('view' in parsed)) return null;
  const view = parsed?.view ?? { version: 1 as const, tiles: [] };
  const next = addTile(view, kind, fields);
  const saved = await api.save(path!, writeView(next), null);
  if ('ok' in saved && saved.ok === false) return null;
  if (made) setWidgetsPath(space, path);
  window.dispatchEvent(new CustomEvent(TILES_EVENT));
  const id = next.tiles.at(-1)!.id;
  return async () => {
    const again = await api.read(path!);
    const last = 'content' in again ? parseView(again.content) : null;
    if (last && 'view' in last) await api.save(path!, writeView(removeTile(last.view, id)), null);
    window.dispatchEvent(new CustomEvent(TILES_EVENT));
  };
}

/** What the change bar says about Mobius's change to a view. */
export function viewReviewText(changed: number, removed: number): string {
  const n = (k: number) => (k === 1 ? 'one tile' : `${k} tiles`);
  if (!removed) return `Mobius changed ${n(changed)} here, marked at the left edge.`;
  if (!changed) return `Mobius took away ${n(removed)} here.`;
  return `Mobius changed ${n(changed)} here, marked at the left edge, and took away ${removed === 1 ? 'one' : removed}.`;
}

const AppIcon = ({ app }: { app: string }) => (
  <svg viewBox="0 0 20 20" aria-hidden="true" className="view-tile-icon" data-mark={app === 'agent' || undefined}>{APP_ICONS[app]}</svg>
);

/** What a kind of tile is called where one is added. */
const kindName = (k: { name: string }) => (k.name === 'Next' ? 'Next on a schedule' : k.name);
/** A tile wears the color of the app it reads; Mobius's own have the one in views.css. */
const tileTint = (app: string) => (app === 'agent' ? undefined : { ['--tile' as string]: `var(--app-${app})` });

/** Grey bars the shape of the tiles that are coming, while the views are read (Instrument: no spinners in content). */
function Placeholder() {
  return (
    <ul className="views-grid" role="list" aria-label="Loading" aria-busy="true">
      {['wide', 'small', 'small', 'small'].map((size, i) => (
        <li key={i} className="view-tile" data-size={size} data-placeholder>
          <span className="view-bar" data-w="40" />
          <span className="view-bar" data-w="20" data-tall />
          <span className="view-bar" data-w="90" />
          <span className="view-bar" data-w="70" />
        </li>
      ))}
    </ul>
  );
}

/** What a Table tile shows: its table, the column beside each row's name, and what stands on top. */
function TileDialog({ tile, databases, onDone, onClose }: { tile: Tile; databases: readonly DbInfo[]; onDone: (change: Pick<Tile, 'database' | 'table' | 'column' | 'total' | 'sql'>) => void; onClose: () => void }) {
  const all = databases.flatMap((d) => d.tables.map((t) => ({ database: d.name, table: t })));
  const start = all.findIndex((x) => x.database === tile.database && x.table.name === tile.table);
  const [at, setAt] = useState(tile.sql ? -1 : start);
  const [column, setColumn] = useState(tile.column ?? '');
  const [total, setTotal] = useState(tile.total ?? '');
  const here = all[at];
  const columns = here?.table.columns ?? [];
  // The first column that is not a bare number names each row; the next stands beside it unless another is picked.
  const first = Math.max(0, columns.findIndex((c) => !/^(id|rowid)$/i.test(c.name)));
  const beside = columns.filter((_, i) => i !== first);
  const numbers = columns.filter((c) => !c.link && !/^id$/i.test(c.name) && /int|real|floa|doub|num|dec/i.test(c.type));
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="What this tile shows"
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!here} onClick={() => onDone({ database: here!.database, table: here!.table.name, sql: undefined, column: column || undefined, total: total || undefined })}>Show</Button></>}>
      <label className="view-choose"><span>Table</span>
        <select value={at} onChange={(e) => { setAt(Number(e.target.value)); setColumn(''); setTotal(''); }}>
          {at < 0 && <option value={-1}>{tile.sql ? 'Its own query' : 'Choose a table'}</option>}
          {all.map((x, i) => <option key={i} value={i}>{databases.length > 1 ? `${databaseLabel(x.database)} › ${x.table.name}` : x.table.name}</option>)}
        </select>
      </label>
      {here && beside.length > 0 && <label className="view-choose"><span>Beside each row</span>
        <select value={column || beside[0]!.name} onChange={(e) => setColumn(e.target.value)}>{beside.map((c) => <option key={c.name}>{c.name}</option>)}</select>
      </label>}
      {here && numbers.length > 0 && <label className="view-choose"><span>On top</span>
        <select value={total} onChange={(e) => setTotal(e.target.value)}><option value="">How many rows</option>{numbers.map((c) => <option key={c.name} value={c.name}>{`Total of ${c.name}`}</option>)}</select>
      </label>}
    </Dialog>
  );
}

/** Mobius's schedules, for the Next tile, kept current. */
function useSchedules(): ViewSources['schedules'] {
  const [list, setList] = useState<ViewSources['schedules']>([]);
  useEffect(() => {
    const api = window.mobius.schedules;
    if (!api) return undefined;
    let live = true;
    const load = () => void api.list().then((l) => { if (live) setList(l); }).catch(() => undefined);
    load();
    const off = api.onChange(load);
    return () => { live = false; off(); };
  }, []);
  return list;
}

let lastTables: NonNullable<ViewSources['tables']> = {};
/** What the database tiles' statements give, read now, whenever a database changes, and each minute. */
export function useTileTables(tiles: readonly Tile[]): ViewSources['tables'] {
  // What they said last shows until they are read again.
  const [got, setGot] = useState(lastTables);
  lastTables = got;
  const wanted = tiles.filter((t) => t.kind === 'database' && t.database && tileQueries(t));
  const key = wanted.map(tileQueryKey).join('\u0001');
  useEffect(() => {
    const api = window.mobius.databases;
    if (!api?.read || wanted.length === 0) return undefined;
    let live = true;
    const load = () => {
      for (const tile of wanted) {
        const keep = (now: NonNullable<ViewSources['tables']>[string]) => { if (live) setGot((g) => ({ ...g, [tileQueryKey(tile)]: now })); };
        // A table comes with what works itself out in it, and links by name; a query gives what it says.
        if (!tile.sql && api.readTable) {
          void api.readTable(tile.database!, tile.table!, TILE_ROWS, tile.total ?? null).then((rows) => keep({ rows, count: rows.ok ? { ...rows, columns: ['count'], rows: [[rows.count]] } : rows, ...(rows.ok ? { total: rows.total } : {}) })).catch(() => undefined);
          continue;
        }
        const q = tileQueries(tile)!;
        void Promise.all([api.read!(tile.database!, q.rows), api.read!(tile.database!, q.count)]).then(([rows, count]) => {
          keep({ rows, count });
        }).catch(() => undefined);
      }
    };
    load();
    const id = window.setInterval(load, 60_000);
    const off = api.onChanged(load);
    return () => { live = false; window.clearInterval(id); off(); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return got;
}

interface Props {
  views: NotesState;
  /** The other apps' state, as the window has it; the schedules are read here. */
  apps: Omit<ViewSources, 'schedules'>;
  review?: { conversation: string } | null;
  onOpen: (target: TileTarget) => void;
  now?: Date;
  /** The databases and their tables, for a Table tile to pick from. */
  databases?: readonly DbInfo[];
}

/** One view: its tiles in a grid, each live from its app. Edit rearranges them; Mobius's changes come dashed. */
export function ViewPage({ views, apps, review, onOpen, now: fixedNow, databases = [] }: Props) {
  const one = useOneBar();
  const schedules = useSchedules();
  const pinned = usePinnedView();
  const parsed = useMemo(() => (views.page ? parseView(views.text) : null), [views.page, views.text]);
  const view = parsed && 'view' in parsed ? parsed.view : null;
  const tables = useTileTables(view?.tiles ?? []);
  const sources: ViewSources = { ...apps, schedules, tables };
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; tile: Tile } | null>(null);
  /** The Table tile whose table and columns are being chosen. */
  const [choosing, setChoosing] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [removed, setRemoved] = useState<{ tile: Tile; at: number; path: string } | null>(null);
  const [tick, setTick] = useState(0);
  const addButton = useRef<HTMLButtonElement>(null);
  // The tiles say "today" and "left today": they read the clock again each minute.
  useEffect(() => { const id = window.setInterval(() => setTick((n) => n + 1), 60_000); return () => window.clearInterval(id); }, []);
  const now = useMemo(() => fixedNow ?? new Date(), [fixedNow, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setEditing(false); setAdding(false); setRemoved(null); setChoosing(null); }, [views.page?.path]);

  const file = views.page ? `views/${views.page.path}` : null;
  const { before, keep, discard } = useFileReview(review, file, views.page?.base);
  const beforeView = useMemo(() => {
    if (before === undefined) return undefined;
    if (before === null) return null;
    const p = parseView(before);
    return 'view' in p ? p.view : undefined;
  }, [before]);
  const proposed = useMemo(() => (view && beforeView !== undefined ? changedTiles(beforeView, view) : new Set<string>()), [view, beforeView]);
  const gone = useMemo(() => (view && beforeView !== undefined ? removedTiles(beforeView, view) : []), [view, beforeView]);

  const listPlace = useListPlace();
  if (!views.page) {
    if (!views.loaded) return <section className="views-page" aria-label="Dashboards"><div className="views-scroll"><Placeholder /></div></section>;
    const none = views.notebooks.every((nb) => nb.pages.length === 0);
    return (
      <section className="views-page" aria-label="Dashboards">
        <EmptyState app="views" title={none ? 'No dashboards yet' : `Choose a dashboard ${listPlace}`} line={none ? 'A dashboard puts your tasks, calendar, notes and tables on one page.' : undefined} action={{ label: 'New dashboard', run: () => newView(views) }} />
      </section>
    );
  }
  if (!view) {
    return (
      <section className="views-page" aria-label={views.page.title}>
        <EmptyState app="views" title="This view can’t be shown" line={parsed && 'error' in parsed ? parsed.error : undefined} />
      </section>
    );
  }

  const save = (next: View) => views.edit(writeView(next));
  // A Table tile starts on the first table there is; its menu picks another.
  const firstTable = databases.flatMap((d) => d.tables.map((t) => ({ database: d.name, table: t.name })))[0];
  const add = (kind: TileKind) => { save(addTile(view, kind, kind === 'database' && firstTable ? firstTable : {})); setAdding(false); };
  const remove = (tile: Tile) => { save(removeTile(view, tile.id)); setRemoved({ tile, at: view.tiles.findIndex((t) => t.id === tile.id), path: views.page!.path }); };
  const undoRemove = () => {
    if (!removed || removed.path !== views.page?.path || view.tiles.some((t) => t.id === removed.tile.id)) { setRemoved(null); return; }
    const tiles = [...view.tiles];
    tiles.splice(Math.min(removed.at, tiles.length), 0, removed.tile);
    save({ ...view, tiles });
    setRemoved(null);
  };
  const move = (tile: Tile, by: number) => save(moveTile(view, tile.id, view.tiles.findIndex((t) => t.id === tile.id) + by));

  const menuItems = (tile: Tile): ContextMenuItem[] => {
    const at = view.tiles.findIndex((t) => t.id === tile.id);
    const items: ContextMenuItem[] = [
      { label: `Open in ${tile.kind === 'next' ? 'Settings' : tile.kind === 'database' ? 'Database' : tileKind(tile.kind).name}`, keys: 'Enter', run: () => onOpen(tileContent(tile, sources, now).target) },
      { label: tile.size === 'wide' ? 'Make small' : 'Make wide', run: () => save(changeTile(view, tile.id, { size: tile.size === 'wide' ? 'small' : 'wide' })), separated: true },
    ];
    for (const [n, s] of showsOf(tile.kind).entries()) items.push({ label: `Show ${s.name}`, disabled: tile.show ? tile.show === s.id : n === 0, run: () => save(changeTile(view, tile.id, { show: s.id })) });
    if (tile.kind === 'database') {
      items.push({ label: 'Choose what it shows…', run: () => setChoosing(tile.id) });
    }
    items.push(
      { label: 'Move earlier', keys: 'Alt+←', disabled: at <= 0, run: () => move(tile, -1), separated: true },
      { label: 'Move later', keys: 'Alt+→', disabled: at >= view.tiles.length - 1, run: () => move(tile, 1) },
      { label: 'Remove tile', keys: 'Delete', danger: true, run: () => remove(tile) },
    );
    return items;
  };

  const tiles: MenuEntry[] = TILE_KINDS.map((k) => ({ label: kindName(k), icon: <AppIcon app={k.app} />, run: () => add(k.kind) }));
  const onDesk = pinned === views.page.path;
  const pinTool: BarTool = { label: 'Show on the Desk', title: onDesk ? 'On the Desk: press to take it off, and your widgets are back' : 'Show on the Desk: this dashboard’s tiles are the Desk’s widgets', icon: BAR_ICONS.pin, pressed: onDesk, run: () => showOnDesk(views.page!.path, !onDesk) };
  const chosen = view.tiles.find((t) => t.id === choosing);
  const anyChange = proposed.size > 0 || gone.length > 0;
  return (
    <section className="views-page" aria-label={views.page.title} data-editing={editing || undefined}>
      {removed && <ToolbarUndoFrom undo={undoRemove} canRedo={false} />}
      {one ? <OneBarTools app="views" tools={[{ label: 'Dashboard', entries: [...tiles, { label: 'Move and remove tiles', run: () => setEditing((e) => !e) }, { label: pinTool.label, run: pinTool.run! }] }]} groups={[
        [{ label: 'Add tile', icon: BAR_ICONS.add, menu: tiles }],
        [...(view.tiles.length > 0 ? [{ label: editing ? 'Done' : 'Edit', title: editing ? 'Done' : 'Edit: move and remove tiles', icon: editing ? BAR_ICONS.tick : BAR_ICONS.write, pressed: editing, run: () => setEditing((e) => !e) }] : []), pinTool],
      ]} /> : (<div className="views-bar" role="toolbar" aria-label="View">
        <span className="views-bar-gap" />
        <button type="button" className="btn" aria-pressed={onDesk} title={pinTool.title} onClick={() => showOnDesk(views.page!.path, !onDesk)}>{pinTool.label}</button>
        <div className="views-add">
          <button ref={addButton} type="button" className="btn" aria-haspopup="menu" aria-expanded={adding} onClick={() => setAdding((a) => !a)}>Add tile</button>
          {adding && (
            <ContextMenu
              x={Math.max(8, (addButton.current?.getBoundingClientRect().right ?? 0) - 200)}
              y={(addButton.current?.getBoundingClientRect().bottom ?? 0) + 4}
              label="Add tile"
              items={TILE_KINDS.map((k) => ({ label: kindName(k), run: () => add(k.kind) }))}
              onClose={() => setAdding(false)}
            />
          )}
        </div>
        {view.tiles.length > 0 && <button type="button" className={editing ? 'btn primary' : 'btn'} aria-pressed={editing} onClick={() => setEditing((e) => !e)}>{editing ? 'Done' : 'Edit'}</button>}
      </div>)}
      {views.message && <p className="views-message" role="alert">{views.message}</p>}
      <div className="views-scroll">
      <header className="views-head">
        <h2 className="views-title">{views.page.title}</h2>
        <p className="views-date">{now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
      </header>
      {view.tiles.length === 0 ? (
        <div className="views-empty">
          <EmptyState app="views" title="This view is empty" action={{ label: 'Add the usual tiles', run: () => save(starterView()) }} />
        </div>
      ) : (
        <ul className="views-grid" role="list" aria-label="Tiles">
          {view.tiles.map((tile, index) => {
            const content = tileContent(tile, sources, now);
            const title = tileTitle(tile);
            return (
              <li
                key={tile.id}
                className="view-tile"
                data-size={tile.size}
                data-kind={tile.kind}
                style={tileTint(content.app)}
                data-proposed={proposed.has(tile.id) || undefined}
                data-dragging={dragging === tile.id || undefined}
                aria-label={tileSummary(title, content)}
                draggable={editing}
                onDragStart={(e) => { setDragging(tile.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', tile.id); }}
                onDragEnd={() => setDragging(null)}
                onDragOver={(e) => { if (dragging && dragging !== tile.id) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } }}
                onDrop={(e) => { e.preventDefault(); if (dragging && dragging !== tile.id) save(moveTile(view, dragging, index)); setDragging(null); }}
                onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, tile }); }}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); move(tile, e.key === 'ArrowLeft' ? -1 : 1); return; }
                  // The rest are the tile's own keys: only when the tile itself has focus, not a row inside it.
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter') { e.preventDefault(); onOpen(content.target); }
                  else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(tile); }
                  else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left + 12, y: r.top + 40, tile }); }
                }}
              >
                <header className="view-tile-head">
                  <button type="button" className="view-tile-name" onClick={() => onOpen(content.target)} title={`Open ${tile.kind === 'next' ? 'Schedules' : tile.kind === 'database' ? 'Database' : tileKind(tile.kind).name} (Enter)`}>
                    <AppIcon app={content.app} />
                    <span>{title}</span>
                  </button>
                  {editing ? (
                    <button type="button" className="view-tile-remove" aria-label={`Remove ${title}`} title={`Remove ${title} (Delete)`} onClick={() => remove(tile)}>
                      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 10h8" /></svg>
                    </button>
                  ) : (
                    <button type="button" className="view-tile-more" aria-label={`More for ${title}`} title={`More for ${title} (Shift+F10)`} aria-haspopup="menu" aria-expanded={menu?.tile.id === tile.id} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4, tile }); }}>
                      <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="5" cy="10" r="1.3" /><circle cx="10" cy="10" r="1.3" /><circle cx="15" cy="10" r="1.3" /></svg>
                    </button>
                  )}
                </header>
                {tile.card && <MadeBody card={tile.card} onTick={(row, done) => save(changeTile(view, tile.id, { card: ticked(tile.card!, row, done) }))} />}
                {content.count && (
                  <p className="view-tile-count"><span className="view-tile-number">{countText(content.count)}</span> <span>{content.count.label}</span></p>
                )}
                {content.rows.length > 0 ? (
                  <ul className="view-tile-rows" role="list">
                    {content.rows.map((row) => (
                      <li key={row.key}>
                        <button type="button" className="view-tile-row" data-tone={row.tone} disabled={editing} onClick={() => onOpen(row.target)}>
                          {row.color && <span className="view-tile-dot" aria-hidden="true" style={{ background: row.color }} />}
                          <span className="view-tile-text">{row.text}</span>
                          {row.detail && <span className="view-tile-detail">{row.detail}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : content.empty ? (
                  <p className="view-tile-empty">{content.empty}</p>
                ) : null}
                {content.more > 0 && <button type="button" className="view-tile-all" disabled={editing} onClick={() => onOpen(content.target)}>{content.more} more</button>}
              </li>
            );
          })}
        </ul>
      )}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} label={tileTitle(menu.tile)} items={menuItems(menu.tile)} onClose={() => setMenu(null)} />}
      {chosen && <TileDialog tile={chosen} databases={databases} onClose={() => setChoosing(null)} onDone={(change) => { setChoosing(null); save(changeTile(view, chosen.id, change)); }} />}
      {removed && removed.path === views.page.path && (
        <UndoToast text={`Removed ${tileTitle(removed.tile)}`} onUndo={undoRemove} onDismiss={() => setRemoved(null)} />
      )}
      {anyChange && (
        <div className="design-review views-review" role="group" aria-label="Mobius's change">
          <span className="review-dot" aria-hidden="true" />
          <span>{viewReviewText(proposed.size, gone.length)}{review && <WhyThis conversation={review.conversation} />}</span>
          <ReviewActions onKeep={keep} onDiscard={discard} />
        </div>
      )}
    </section>
  );
}

/**
 * The view pinned to Home: its tiles, live, read from its file (Home shows it whatever is open in Views). A tile's
 * rows open what they show; the title opens the view.
 */
export function PinnedView({ path, apps, onOpen, onOpenView, now: fixedNow }: { path: string; apps: Omit<ViewSources, 'schedules'>; onOpen: (target: TileTarget) => void; onOpenView: (path: string, title: string) => void; now?: Date }) {
  const schedules = useSchedules();
  const [view, setView] = useState<View | null>(null);
  useEffect(() => {
    let live = true;
    const api = window.mobius.views;
    const load = () => void api?.read(path).then((r) => {
      if (!live) return;
      const parsed = 'content' in r ? parseView(r.content) : null;
      setView(parsed && 'view' in parsed ? parsed.view : null);
    }).catch(() => undefined);
    load();
    const id = window.setInterval(load, 60_000);
    const off = api?.onChanged(load);
    window.addEventListener(TILES_EVENT, load);
    return () => { live = false; window.clearInterval(id); off?.(); window.removeEventListener(TILES_EVENT, load); };
  }, [path]);
  const change = async (next: View) => { setView(next); await window.mobius.views?.save(path, writeView(next), null); };
  const tables = useTileTables(view?.tiles ?? []);
  if (!view || view.tiles.length === 0) return null;
  const now = fixedNow ?? new Date();
  const sources: ViewSources = { ...apps, schedules, tables };
  const title = path.split('/').pop()!.replace(/\.json$/, '');
  return (
    <div className="desk-group home-view" role="group" aria-label={`Pinned view: ${title}`}>
      <h3 className="desk-head home-view-head">
        <button type="button" className="home-view-title" title="Open this view" onClick={() => onOpenView(path, title)}>{title}</button>
        <button type="button" className="home-view-unpin" onClick={() => setPinnedViewPath(null)}>Unpin from Home</button>
      </h3>
      <ul className="views-grid" role="list" aria-label="Tiles">
        {view.tiles.map((tile) => {
          const content = tileContent(tile, sources, now);
          const name = tileTitle(tile);
          return (
            <li key={tile.id} className="view-tile" data-size={tile.size} data-kind={tile.kind} style={tileTint(content.app)} aria-label={tileSummary(name, content)}>
              <header className="view-tile-head">
                <button type="button" className="view-tile-name" onClick={() => onOpen(content.target)}><AppIcon app={content.app} /><span>{name}</span></button>
              </header>
              {tile.card && <MadeBody card={tile.card} onTick={(row, done) => void change(changeTile(view, tile.id, { card: ticked(tile.card!, row, done) }))} />}
              {content.count && <p className="view-tile-count"><span className="view-tile-number">{countText(content.count)}</span> <span>{content.count.label}</span></p>}
              {content.rows.length > 0 ? (
                <ul className="view-tile-rows" role="list">
                  {content.rows.map((row) => (
                    <li key={row.key}>
                      <button type="button" className="view-tile-row" data-tone={row.tone} onClick={() => onOpen(row.target)}>
                        {row.color && <span className="view-tile-dot" aria-hidden="true" style={{ background: row.color }} />}
                        <span className="view-tile-text">{row.text}</span>
                        {row.detail && <span className="view-tile-detail">{row.detail}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : content.empty ? <p className="view-tile-empty">{content.empty}</p> : null}
              {content.more > 0 && <button type="button" className="view-tile-all" onClick={() => onOpen(content.target)}>{content.more} more</button>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
