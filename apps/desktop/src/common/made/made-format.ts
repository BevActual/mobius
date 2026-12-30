import { APP_CARDS, type ContextItem, type MadeCard, type MadeRow } from '@mobius/shared';
import type { AppId } from '../../apps';
import { nameIn, thingOf } from '../../things';
import type { HubTarget } from '../work/search-hub';

/**
 * A card Mobius made (docs/design/made-for-you.md), read from what it filled in: the engine has looked at one before it
 * is shown (assistant/made.rs), and one in an answer is drawn again later from the same words, so both read it alike.
 */
const MOST_ROWS = 6;
const MOST_BUTTONS = 3;

const words = (v: unknown, most: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : '');
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A list whose entries may be the words alone, as a small model gives them. */
const each = (v: unknown, as: string): Record<string, unknown>[] => (Array.isArray(v) ? v.map((one) => (typeof one === 'string' ? { [as]: one } : one)).filter(isObject) : []);

export function parseMade(raw: unknown): MadeCard | null {
  if (!isObject(raw)) return null;
  const title = words(raw.title, 60);
  if (!title) return null;
  const card: MadeCard = { title };
  const rows = each(raw.rows, 'text').map((r): MadeRow => {
    const note = words(r.note, 60), open = words(r.open, 400);
    return { text: words(r.text, 80), ...(note ? { note } : {}), ...(open ? { open } : {}), ...(typeof r.done === 'boolean' ? { done: r.done } : {}) };
  }).filter((r) => r.text).slice(0, MOST_ROWS);
  if (rows.length > 0) card.rows = rows;
  if (isObject(raw.shows)) { const from = words(raw.shows.from, 60), of = words(raw.shows.of, 120); if (from && of) card.shows = { from, of }; }
  const until = words(raw.until, 10), note = words(raw.note, 200);
  if (/^\d{4}-\d{2}-\d{2}$/.test(until)) card.until = until;
  if (note) card.note = note;
  const buttons = each(raw.buttons, 'label').map((b) => { const open = words(b.open, 400); return { label: words(b.label, 60), ...(open ? { open } : {}) }; }).filter((b) => b.label).slice(0, MOST_BUTTONS);
  if (buttons.length > 0) card.buttons = buttons;
  return card.rows || card.shows || card.buttons ? card : null;
}

/** What a row or a button opens: a task by its words, or anything else by the reference that opens it. */
export type MadeOpen = { app: AppId; task: { list: string; words: string } } | { app: AppId; event: string } | { app: AppId; target: HubTarget };

/** The live parts' names, which a small model may put in front of what they are of: `tasks/list/Launch` for `tasks/Launch`. */
const PART_NAMES = APP_CARDS.flatMap((c) => (c.shows ?? []).map((s) => `${c.id}/${s.id}/`));
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function openOf(place: string): MadeOpen | null {
  const asked = place.replace(/\\/g, '/').replace(/^(\.?\/)+/, '').replace(/\/+$/, '');
  const part = PART_NAMES.find((p) => asked.startsWith(p)), path = part ? `${part.split('/')[0]}/${asked.slice(part.length)}` : asked;
  const cut = path.indexOf('/');
  if (cut < 1) return null;
  const first = path.slice(0, cut), rest = path.slice(cut + 1);
  if (first === 'mail') return { app: 'mail', target: { app: 'mail', id: rest } };
  if (first === 'calendar' && !rest.endsWith('.ics')) {
    if (DAY.test(rest)) return { app: 'calendar', target: { app: 'calendar', date: rest } };
    const [day, ...id] = rest.split('/');
    return DAY.test(day!) && id.length > 0 ? { app: 'calendar', target: { app: 'calendar', date: day!, event: id.join('/') } } : { app: 'calendar', event: rest };
  }
  if (first === 'tasks' && !rest.endsWith('.md')) {
    const at = rest.indexOf('/');
    return at < 0 ? { app: 'tasks', target: { app: 'tasks', list: rest } } : { app: 'tasks', task: { list: rest.slice(0, at), words: rest.slice(at + 1) } };
  }
  const thing = thingOf(path);
  if (!thing) return null;
  return { app: thing.app, target: targetOf(path, thing) };
}

/** The reference that opens a file, from its app's card: a workbook at the sheet the path names. */
function targetOf(path: string, thing: NonNullable<ReturnType<typeof thingOf>>): HubTarget {
  const inner = path.slice(thing.folder.length + 1), name = nameIn(thing, path);
  const title = name.split('/').pop() ?? name;
  switch (thing.app) {
    case 'sheets': { const [workbook, sheet] = name.split('/'); return { app: 'sheets', workbook: workbook!, sheet: sheet ?? 'Sheet 1' }; }
    case 'tasks': return { app: 'tasks', list: name };
    case 'calendar': return { app: 'calendar' };
    case 'code': return { app: 'code', project: name.split('/')[0]! };
    case 'database': return { app: 'database', name };
    case 'video': return { app: 'video', project: name.split('/')[0]! };
    case 'recorder': return { app: 'recorder', name };
    case 'photo': return { app: 'photo', path: inner };
    default: return { app: thing.app, path: inner, title } as HubTarget;
  }
}

/** The task a row stands for, as its list has it now: by its words, else the first that holds them. */
export function taskNamed<T extends { text: string }>(tasks: readonly T[], asked: string): T | undefined {
  const low = asked.trim().toLowerCase();
  return tasks.find((t) => t.text.toLowerCase() === low) ?? tasks.find((t) => t.text.toLowerCase().includes(low));
}

/** Where a row that doesn't say leads: the task whose words it has exactly (as the engine reads it, bridge/made.rs). */
export function taskCalled(lists: Readonly<Record<string, readonly { text: string }[]>>, words: string): string | null {
  const low = words.toLowerCase();
  for (const [list, tasks] of Object.entries(lists)) { const task = tasks.find((t) => t.text.toLowerCase() === low); if (task) return `tasks/${list}/${task.text}`; }
  return null;
}

/** The card with one of its own rows ticked, or not. */
export const ticked = (card: MadeCard, row: number, done: boolean): MadeCard => ({ ...card, rows: (card.rows ?? []).map((r, i) => (i === row ? { ...r, done } : r)) });

/** The app a live part is from. */
export const partApp = (from: string): AppId => from.split('/')[0] as AppId;

/** What goes with a question asked from a card, so the thread knows what it is about. */
export const madeItem = (card: MadeCard): ContextItem => ({ kind: 'note', title: card.title, source: 'Made for you', text: madeWords(card) });

function madeWords(card: MadeCard): string {
  return [
    card.title,
    ...(card.until ? [`Until ${card.until}`] : []),
    ...(card.shows ? [`Shows ${card.shows.from} of ${card.shows.of}`] : []),
    ...(card.rows ?? []).map((r) => `- ${r.done ? '[done] ' : ''}${r.text}${r.note ? `: ${r.note}` : ''}${r.open ? ` (${r.open})` : ''}`),
    ...(card.note ? [card.note] : []),
  ].join('\n');
}

/** "9 days left", counted from midnight to midnight. */
export function untilWords(day: string, now: Date): string {
  const [y, m, d] = day.split('-').map(Number);
  const left = Math.round((Date.UTC(y!, m! - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
  if (left === 0) return 'Today';
  if (left === 1) return 'Tomorrow';
  return left > 0 ? `${left} days left` : left === -1 ? 'Yesterday' : `${-left} days ago`;
}
