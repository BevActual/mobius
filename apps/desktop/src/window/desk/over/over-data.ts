import type { MadeCard, TaskItem } from '@mobius/shared';
import type { AppId } from '../../../apps';
import type { Tile } from '../../../apps/database/views/views-format';
import type { TileContent } from '../../../apps/database/views/views-data';

/**
 * What the Desk over other programs shows (docs/design/desk.md, "Over other programs"). The main window has everything
 * and works it out; this is the plain copy it sends, and what a press there says back. Nothing is decided in that window.
 */
export interface OverNeed {
  key: string;
  app: AppId;
  title: string;
  line: string;
  space?: string;
  late?: boolean;
  verb: string;
  /** Its button does the thing there and then. Any other goes on in Mobius, which comes forward. */
  here?: boolean;
}
export interface OverEvent { key: string; when: string; name: string; note?: string }
export interface OverWidget { tile: Tile; title: string; content: TileContent }
export interface OverData {
  needs: OverNeed[];
  /** How many more wait than are sent. */
  more: number;
  events: OverEvent[];
  due: OverNeed[];
  widgets: OverWidget[];
  /** For the cards that show tasks, so a tick there is a tick of the task. */
  tasks: Record<string, readonly TaskItem[]>;
  busy: string[];
  undo: { text: string; open: boolean } | null;
  /** The Desk's keys in words, which put it away again. */
  keys: string;
}

export type OverPress =
  /** `said` is the row as it was seen: one that asks for something else by now is not answered. */
  | { what: 'do'; key: string; said: string }
  | { what: 'open'; key: string; said: string }
  | { what: 'event'; key: string }
  | { what: 'widget'; id: string; target: TileContent['target'] }
  | { what: 'tick'; id: string; row: number; done: boolean }
  | { what: 'task'; list: string; task: TaskItem; done: boolean }
  | { what: 'say'; words: string; card: MadeCard }
  | { what: 'desk' }
  | { what: 'undo' }
  | { what: 'undo-open' }
  | { what: 'undo-gone' };

/** What a row says, by which a press is for the same thing that was read. */
export const saidOf = (n: Pick<OverNeed, 'title' | 'line' | 'verb'>): string => [n.verb, n.title, n.line].join('\n');

const WHATS = new Set(['do', 'open', 'event', 'widget', 'tick', 'task', 'say', 'desk', 'undo', 'undo-open', 'undo-gone']);
/** A press as it came through the shell. */
export function pressOf(value: unknown): OverPress | null {
  const v = value as OverPress | null;
  return v && typeof v === 'object' && WHATS.has(v.what) ? v : null;
}
export function dataOf(value: unknown): OverData | null {
  const v = value as OverData | null;
  return v && typeof v === 'object' && Array.isArray(v.needs) && Array.isArray(v.events) && Array.isArray(v.due) && Array.isArray(v.widgets) ? v : null;
}

/** As many rows as the screen takes without scrolling past what matters; the rest are on the Desk in Mobius. */
export const MOST_NEEDS = 12;
export const MOST_WIDGETS = 4;
/** The first widgets that fill one row of four, a wide one counting for two. */
export function oneRow(tiles: readonly Tile[]): Tile[] {
  let taken = 0;
  const end = tiles.findIndex((t) => (taken += t.size === 'wide' ? 2 : 1) > MOST_WIDGETS);
  return end < 0 ? [...tiles] : tiles.slice(0, end);
}
