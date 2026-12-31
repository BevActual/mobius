import type { CalendarEvent, ConversationInfo, DbCell, DbResult, MailMessage, Notebook, ScheduleInfo, TaskItem } from '@mobius/shared';
import type { AppId } from '../../../apps';
import type { HubTarget } from '../../../common/work/search-hub';
import { calendarColor, eventsOn, isoDay, localDate } from '../../../common/time/calendar-view';
import { upcoming, whenLabel } from '../../../common/time/home-view';
import { dateWords } from '../db-look';
import { columnDecimals, showCellIn } from '../db-view';
import { timeLabel, weekdayLabel } from '../../../common/time/dates';
import { relativeTime } from '../../../common/time/relative-time';
import { dueLabel, smartView } from '../../../common/time/tasks-view';
import { tileKind, type Tile } from './views-format';

/** What tiles read: the live state of the other apps, as the window already has it. Views never keeps a copy. */
export interface ViewSources {
  tasks: Record<string, TaskItem[]>;
  events: readonly CalendarEvent[];
  /** The calendars' names, in the Calendar app's order: an event's dot takes its calendar's colour from it. */
  calendars: readonly string[];
  mail: { messages: readonly MailMessage[]; unread: number; accounts: number };
  notes: readonly Notebook[];
  conversations: readonly ConversationInfo[];
  schedules: readonly ScheduleInfo[];
  /** What each database tile's statements gave, by tileQueries' key; missing while they are read. */
  tables?: Readonly<Record<string, { rows: DbResult; count: DbResult; /** The tile's `total` column added up. */ total?: number | null }>>;
}

/** A database tile's statement: its query, or its table's rows. Null when it names neither. */
export function tileStatement(tile: Tile): string | null {
  if (tile.kind !== 'database' || !tile.database) return null;
  if (tile.sql?.trim()) return tile.sql.trim().replace(/;\s*$/, '');
  return tile.table ? `SELECT * FROM "${tile.table.replace(/"/g, '""')}"` : null;
}
export const tileQueryKey = (tile: Tile): string => `${tile.database ?? ''}\u0000${tileStatement(tile) ?? ''}\u0000${tile.sql ? '' : tile.total ?? ''}`;
/** The two statements a database tile runs: its first rows, and how many there are. */
export function tileQueries(tile: Tile): { rows: string; count: string } | null {
  const s = tileStatement(tile);
  return s ? { rows: `SELECT * FROM (${s}) LIMIT ${ROWS.wide}`, count: `SELECT count(*) FROM (${s})` } : null;
}
/** A number as money and measures read: two decimals when its column has any (as in Database), none when all are whole. */
const numberText = (v: number, decimals: number): string => (decimals > 0 ? showCellIn(v, 2) : v.toLocaleString());
const cellText = (v: DbCell | undefined, decimals = 0): string => (v === null || v === undefined ? '' : dateWords(v) ?? (typeof v === 'number' ? numberText(v, decimals) : v));

/** Where a row of a tile leads when it is clicked. */
export type TileTarget =
  /** The thing itself: a message, an event, a task. */
  | { kind: 'thing'; target: HubTarget }
  | { kind: 'app'; app: AppId }
  | { kind: 'note'; path: string; title: string }
  | { kind: 'conversation'; id: string }
  | { kind: 'schedules' }
  | { kind: 'table'; database: string; table?: string };

export interface TileRow { key: string; text: string; detail?: string; tone?: 'mobius' | 'late'; /** Content colour, as a dot: an event's calendar. */ color?: string; target: TileTarget }
export interface TileContent {
  app: AppId;
  /** The big number, with what it counts ("3 due"), or nothing for a tile that is a list only. */
  count: { value: number; label: string; /** The number as written, when it has decimals. */ text?: string } | null;
  rows: TileRow[];
  /** More than the rows shown. */
  more: number;
  /** What it says with nothing to show. */
  empty: string;
  /** Where the tile itself leads. */
  target: TileTarget;
}

const ROWS = { small: 4, wide: 6 } as const;
/** Rows a table's tile reads: the most one shows. */
export const TILE_ROWS = ROWS.wide;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function take<T>(list: readonly T[], tile: Tile): { shown: T[]; more: number } {
  const n = ROWS[tile.size];
  return { shown: list.slice(0, n), more: Math.max(0, list.length - n) };
}

/** What a tile shows now, worked out from the apps' state. Pure: the same sources and time give the same tile. */
export function tileContent(tile: Tile, src: ViewSources, now: Date): TileContent {
  const app = tileKind(tile.kind).app;
  switch (tile.kind) {
    case 'tasks': {
      const show = (tile.show as 'today' | 'scheduled' | 'flagged' | 'all' | undefined) ?? 'today';
      const found = smartView(show, src.tasks, now);
      const { shown, more } = take(found, tile);
      return {
        app, more, target: { kind: 'app', app: 'tasks' },
        count: { value: found.length, label: show === 'today' ? 'due' : show === 'flagged' ? 'flagged' : 'to do' },
        rows: shown.map(({ list, task }) => {
          const due = task.due ? dueLabel(task.due, now) : null;
          return { key: `${list}:${task.line}`, text: task.text, detail: due ? due.text : list, ...(due?.tone === 'late' ? { tone: 'late' as const } : {}), target: { kind: 'thing' as const, target: { app: 'tasks' as const, list, task: task.text } } };
        }),
        empty: { today: 'Nothing planned or due today.', scheduled: 'Nothing is planned or due after today.', flagged: 'No flagged tasks.', all: 'No open tasks.' }[show],
      };
    }
    case 'calendar': {
      const week = tile.show === 'week';
      const days = week ? 7 : 1;
      const seen = new Set<string>();
      const found: { e: CalendarEvent; day: Date }[] = [];
      for (let i = 0; i < days; i++) {
        const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
        for (const e of eventsOn(src.events, day)) {
          const key = `${e.id}@${e.start}`;
          if (seen.has(key)) continue;
          // Today: what has finished already is left out.
          if (i === 0 && !e.allDay && localDate(e.end).getTime() <= now.getTime()) continue;
          seen.add(key);
          found.push({ e, day });
        }
      }
      const { shown, more } = take(found, tile);
      return {
        app, more, target: { kind: 'app', app: 'calendar' },
        count: { value: found.length, label: week ? (found.length === 1 ? 'event this week' : 'events this week') : found.length === 1 ? 'event left today' : 'events left today' },
        rows: shown.map(({ e, day }) => {
          const time = e.allDay ? 'All day' : timeLabel(localDate(e.start));
          const when = week && day.getDate() !== now.getDate() ? `${weekdayLabel(day)} ${time}` : time;
          return { key: `${e.id}@${e.start}`, text: e.title || 'Untitled event', detail: when, color: calendarColor(src.calendars, e.calendar), target: { kind: 'thing' as const, target: { app: 'calendar' as const, date: isoDay(day), event: e.id } } };
        }),
        empty: week ? 'Nothing in the next seven days.' : 'Nothing else today.',
      };
    }
    case 'mail': {
      const answer = tile.show === 'answer';
      const found = src.mail.messages.filter((m) => (answer ? m.needsReply : !m.seen) && m.box === 'inbox' && !m.archived).sort((a, b) => b.dateMs - a.dateMs);
      const { shown, more } = take(found, tile);
      return {
        app, target: { kind: 'app', app: 'mail' },
        count: src.mail.accounts === 0 ? null : answer ? { value: found.length, label: 'to answer' } : { value: src.mail.unread, label: 'unread' },
        rows: shown.map((m) => ({ key: m.id, text: m.subject || '(no subject)', detail: m.from.name || m.from.email, target: { kind: 'thing' as const, target: { app: 'mail' as const, id: m.id } } })),
        // The inbox may hold more unread than the messages loaded here.
        more: answer ? more : Math.max(more, src.mail.unread - shown.length),
        empty: src.mail.accounts === 0 ? 'Add a mail account in Mail.' : answer ? 'Nothing waits for an answer.' : 'All read.',
      };
    }
    case 'notes': {
      const books = tile.notebook ? src.notes.filter((nb) => nb.name === tile.notebook) : src.notes;
      const pages = books.flatMap((nb) => nb.pages).sort((a, b) => b.modified - a.modified);
      const { shown, more } = take(pages, tile);
      return {
        app, more, count: null, target: { kind: 'app', app: 'notes' },
        rows: shown.map((p) => ({ key: p.path, text: p.title || 'Untitled', detail: relativeTime(p.modified, now.getTime()), target: { kind: 'note' as const, path: p.path, title: p.title } })),
        empty: tile.notebook && books.length === 0 ? `There is no notebook called ${tile.notebook}.` : 'No notes yet.',
      };
    }
    case 'mobius': {
      const waiting = src.conversations.filter((c) => c.waiting > 0);
      const working = src.conversations.filter((c) => c.activity === 'working' && c.waiting === 0);
      const all = [...waiting.map((c) => ({ c, needs: true })), ...working.map((c) => ({ c, needs: false }))];
      const { shown, more } = take(all, tile);
      return {
        app, more, target: { kind: 'app', app: 'agent' },
        count: waiting.length > 0 ? { value: waiting.length, label: 'waiting for you' } : null,
        rows: shown.map(({ c, needs }) => ({ key: c.id, text: c.title.trim() || 'New conversation', detail: needs ? 'Needs your answer' : 'Working', ...(needs ? { tone: 'mobius' as const } : {}), target: { kind: 'conversation' as const, id: c.id } })),
        empty: working.length === 0 && waiting.length === 0 ? 'All quiet. Nothing is waiting for you.' : '',
      };
    }
    case 'database': {
      const target: TileTarget = tile.database ? { kind: 'table', database: tile.database, ...(tile.table && !tile.sql ? { table: tile.table } : {}) } : { kind: 'app', app: 'database' };
      const got = src.tables?.[tileQueryKey(tile)];
      if (!tileStatement(tile)) return { app, more: 0, count: null, rows: [], target, empty: 'Pick a table from this tile’s menu.' };
      if (!got) return { app, more: 0, count: null, rows: [], target, empty: '' };
      if (!got.rows.ok) return { app, more: 0, count: null, rows: [], target, empty: `It could not be read: ${got.rows.message}` };
      const total = got.count.ok && typeof got.count.rows[0]?.[0] === 'number' ? got.count.rows[0][0] : got.rows.rows.length;
      // A row reads as its first column that is not a bare id, with the next one beside it.
      const cols = got.rows.columns;
      const first = Math.max(0, cols.findIndex((c) => !/^(id|rowid)$/i.test(c)));
      const picked = tile.column && !tile.sql ? cols.indexOf(tile.column) : -1;
      const beside = picked >= 0 && picked !== first ? picked : first + 1;
      const { shown } = take(got.rows.rows, tile);
      const all = got.rows.rows;
      const decimals = { first: columnDecimals(all, first), beside: columnDecimals(all, beside) };
      const sum = tile.total && typeof got.total === 'number' ? Math.round(got.total * 100) / 100 : null;
      return {
        app, target, more: Math.max(0, total - shown.length),
        count: sum !== null && tile.total ? { value: sum, label: tile.total, text: numberText(sum, Number.isInteger(sum) ? columnDecimals(all, cols.indexOf(tile.total)) : 2) } : { value: total, label: total === 1 ? 'row' : 'rows' },
        rows: shown.map((r, i) => ({ key: `${i}`, text: cellText(r[first], decimals.first) || '(empty)', ...(cols.length > beside ? { detail: cellText(r[beside], decimals.beside) } : {}), target })),
        empty: 'No rows.',
      };
    }
    // What is on a kept card is drawn by the card itself (common/made/).
    case 'card': return { app, more: 0, count: null, rows: [], empty: '', target: { kind: 'app', app: 'agent' } };
    case 'next': {
      const next = upcoming(src.schedules, now, ROWS[tile.size]);
      return {
        app, more: 0, count: null, target: { kind: 'schedules' },
        rows: next.map(({ schedule, at }) => ({ key: schedule.id, text: schedule.title, detail: whenLabel(at, now), target: { kind: 'schedules' as const } })),
        empty: 'Nothing scheduled. Add a schedule in Settings.',
      };
    }
  }
}

/** The tile's big number as written. */
export const countText = (count: NonNullable<TileContent['count']>): string => count.text ?? count.value.toLocaleString();

/** The one line a tile reads out to a screen reader: its name and what it holds. */
export function tileSummary(title: string, content: TileContent): string {
  if (!content.empty && content.rows.length === 0) return title;
  if (content.count) return `${title}: ${countText(content.count)} ${content.count.label}`;
  return content.rows.length === 0 ? `${title}: ${content.empty}` : `${title}: ${plural(content.rows.length + content.more, 'item')}`;
}
