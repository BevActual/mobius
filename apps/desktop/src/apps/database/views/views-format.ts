import type { MadeCard } from '@mobius/shared';
import type { AppId } from '../../../apps';
import { apartId } from '../../../common/basics/apart-id';
import { parseMade } from '../../../common/made/made-format';

/**
 * A view in the Views app: a dashboard of live tiles, each showing something from another app. Kept as JSON in
 * `views/<folder>/<view>.json`, one tile per line, so Mobius can make and change views too:
 * {"version":1,"tiles":[{"id":"t1","kind":"tasks","show":"today","size":"wide"}]}
 * A tile holds only what to show, never the things themselves: those stay in their own apps.
 */
export type TileKind = 'mobius' | 'tasks' | 'calendar' | 'mail' | 'notes' | 'next' | 'database' | 'card';
export type TileSize = 'small' | 'wide';
export type TasksShow = 'today' | 'scheduled' | 'flagged' | 'all';
export type CalendarShow = 'today' | 'week';
export type MailShow = 'unread' | 'answer';

export interface Tile {
  id: string;
  kind: TileKind;
  size: TileSize;
  /** A name of its own, in place of the kind's. */
  title?: string;
  /** Tasks: which tasks. Calendar: today or the next seven days. Mail: what is unread, or what waits for an answer. */
  show?: TasksShow | CalendarShow | MailShow;
  /** Notes: only this notebook. */
  notebook?: string;
  /** Database: which database, and its table or a read-only query (the query wins when both are given). */
  database?: string;
  table?: string;
  sql?: string;
  /** A table's tile: the column beside each row's name, and one of numbers added up on top in place of how many rows. */
  column?: string;
  total?: string;
  /** A card Mobius made that the person kept (common/made/): the whole of it, since it is in no other app. */
  card?: MadeCard;
}

export interface View { version: 1; tiles: Tile[] }

/** Each kind of tile: its name, the app it shows (its icon and colour) and what a new one shows. */
export const TILE_KINDS: readonly { kind: TileKind; name: string; app: AppId; about: string; defaults: Partial<Tile> }[] = [
  { kind: 'mobius', name: 'Mobius', app: 'agent', about: 'What waits for you and what Mobius is doing', defaults: { size: 'wide' } },
  { kind: 'tasks', name: 'Tasks', app: 'tasks', about: 'Tasks due today, scheduled or flagged', defaults: { show: 'today' } },
  { kind: 'calendar', name: 'Calendar', app: 'calendar', about: 'Today’s events, or the week ahead', defaults: { show: 'today' } },
  { kind: 'mail', name: 'Mail', app: 'mail', about: 'Unread mail in your inbox, or what waits for an answer', defaults: {} },
  { kind: 'notes', name: 'Notes', app: 'notes', about: 'The notes changed most recently', defaults: {} },
  { kind: 'next', name: 'Next', app: 'agent', about: 'What Mobius runs next on a schedule', defaults: {} },
  { kind: 'database', name: 'Table', app: 'database', about: 'A table’s rows and how many, or what a query gives', defaults: {} },
];
/** A kept card is a tile too, but none that can be added from the list: Mobius makes it. */
const CARD_KIND = { kind: 'card', name: 'Card', app: 'agent', about: 'Made by Mobius', defaults: {} } as const;
export const tileKind = (kind: TileKind) => (kind === 'card' ? CARD_KIND : TILE_KINDS.find((k) => k.kind === kind)!);

export const TASKS_SHOW: readonly { id: TasksShow; name: string }[] = [
  { id: 'today', name: 'Today' }, { id: 'scheduled', name: 'Upcoming' }, { id: 'flagged', name: 'Flagged' }, { id: 'all', name: 'Anytime' },
];
export const CALENDAR_SHOW: readonly { id: CalendarShow; name: string }[] = [{ id: 'today', name: 'Today' }, { id: 'week', name: 'Next 7 days' }];
export const MAIL_SHOW: readonly { id: MailShow; name: string }[] = [{ id: 'unread', name: 'Unread' }, { id: 'answer', name: 'To answer' }];
/** What each kind can show; the first is what it shows unless told. */
const SHOWS: Partial<Record<TileKind, readonly { id: NonNullable<Tile['show']>; name: string }[]>> = { tasks: TASKS_SHOW, calendar: CALENDAR_SHOW, mail: MAIL_SHOW };
export const showsOf = (kind: TileKind) => SHOWS[kind] ?? [];

/** The name a tile shows: its own, or its kind's with what it shows ("Tasks · Flagged"). */
export function tileTitle(tile: Tile): string {
  if (tile.title?.trim()) return tile.title.trim();
  if (tile.card) return tile.card.title;
  const base = tileKind(tile.kind).name;
  const shows = showsOf(tile.kind), show = shows.findIndex((s) => s.id === tile.show);
  if (show > 0) return `${base} · ${shows[show]!.name}`;
  if (tile.kind === 'notes' && tile.notebook) return `${base} · ${tile.notebook}`;
  if (tile.kind === 'database') return tile.sql ? `Query · ${tile.database ?? ''}` : tile.table ?? base;
  return base;
}

/** What a new view holds: what most people want to see first. */
export const STARTER_TILES: readonly Omit<Tile, 'id'>[] = [
  { kind: 'mobius', size: 'wide' },
  { kind: 'tasks', size: 'small', show: 'today' },
  { kind: 'calendar', size: 'small', show: 'today' },
  { kind: 'mail', size: 'small' },
  { kind: 'notes', size: 'small' },
];

const KINDS = new Set<string>([...TILE_KINDS.map((k) => k.kind), 'card']);

/** One tile as read from the file, or null when it is not one Views can show (left out, never an error). */
function readTile(raw: unknown, index: number): Tile | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.kind !== 'string' || !KINDS.has(o.kind)) return null;
  const tile: Tile = { id: typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : `t${index + 1}`, kind: o.kind as TileKind, size: o.size === 'wide' ? 'wide' : 'small' };
  if (typeof o.title === 'string' && o.title.trim()) tile.title = o.title.slice(0, 80);
  const show = showsOf(tile.kind).find((s) => s.id === o.show);
  if (show) tile.show = show.id;
  if (tile.kind === 'notes' && typeof o.notebook === 'string' && o.notebook.trim()) tile.notebook = o.notebook.slice(0, 120);
  if (tile.kind === 'database') {
    for (const key of ['database', 'table', 'column', 'total'] as const) { const v = o[key]; if (typeof v === 'string' && v.trim()) tile[key] = v.slice(0, 120); }
    if (typeof o.sql === 'string' && o.sql.trim()) tile.sql = o.sql.slice(0, 2000);
  }
  if (tile.kind === 'card') { const card = parseMade(o.card); if (!card) return null; tile.card = card; }
  return tile;
}

/** A view's file read: empty text is a new, empty view; anything that is not a view says why. */
export function parseView(text: string): { view: View } | { error: string } {
  if (!text.trim()) return { view: { version: 1, tiles: [] } };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { error: 'This view’s file is not valid JSON.' }; }
  if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as { tiles?: unknown }).tiles)) return { error: 'This file has no tiles list.' };
  const seen = new Set<string>();
  const tiles: Tile[] = [];
  (raw as { tiles: unknown[] }).tiles.forEach((t, i) => {
    const tile = readTile(t, i);
    if (!tile) return;
    while (seen.has(tile.id)) tile.id = `${tile.id}-${i}`;
    seen.add(tile.id);
    tiles.push(tile);
  });
  return { view: { version: 1, tiles } };
}

/** The file for a view: one tile per line, so a change shows as the lines it touched. */
export function writeView(view: View): string {
  if (view.tiles.length === 0) return '{\n  "version": 1,\n  "tiles": []\n}\n';
  return `{\n  "version": 1,\n  "tiles": [\n${view.tiles.map((t) => `    ${JSON.stringify(t)}`).join(',\n')}\n  ]\n}\n`;
}

export function freshTileId(view: View): string {
  return apartId('t', view.tiles.length + 1, new Set(view.tiles.map((t) => t.id)));
}

export function addTile(view: View, kind: TileKind, fields: Partial<Omit<Tile, 'id' | 'kind'>> = {}): View {
  const tile: Tile = { id: freshTileId(view), kind, size: 'small', ...tileKind(kind).defaults, ...fields };
  return { ...view, tiles: [...view.tiles, tile] };
}

export function starterView(): View {
  const view: View = { version: 1, tiles: [] };
  for (const t of STARTER_TILES) view.tiles.push({ id: freshTileId(view), ...t });
  return view;
}

export const removeTile = (view: View, id: string): View => ({ ...view, tiles: view.tiles.filter((t) => t.id !== id) });

/** A tile moved to `to` (its new index), the others keeping their order. */
export function moveTile(view: View, id: string, to: number): View {
  const from = view.tiles.findIndex((t) => t.id === id);
  if (from < 0) return view;
  const tiles = [...view.tiles];
  const [tile] = tiles.splice(from, 1);
  tiles.splice(Math.max(0, Math.min(to, tiles.length)), 0, tile!);
  return { ...view, tiles };
}

export function changeTile(view: View, id: string, patch: Partial<Omit<Tile, 'id' | 'kind'>>): View {
  return {
    ...view,
    tiles: view.tiles.map((t) => {
      if (t.id !== id) return t;
      const next: Tile = { ...t, ...patch };
      for (const key of ['title', 'show', 'notebook', 'database', 'table', 'sql', 'column', 'total'] as const) if (next[key] === undefined || next[key] === '') delete next[key];
      return next;
    }),
  };
}

/** Tiles Mobius added or changed since `before` (null: it made the whole view). */
export function changedTiles(before: View | null, after: View): Set<string> {
  if (!before) return new Set(after.tiles.map((t) => t.id));
  const was = new Map(before.tiles.map((t) => [t.id, JSON.stringify(t)]));
  return new Set(after.tiles.filter((t) => was.get(t.id) !== JSON.stringify(t)).map((t) => t.id));
}

/** Tiles there before that are gone now. */
export function removedTiles(before: View | null, after: View): Tile[] {
  if (!before) return [];
  const now = new Set(after.tiles.map((t) => t.id));
  return before.tiles.filter((t) => !now.has(t.id));
}
