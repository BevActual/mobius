import { APP_CARDS, type ContextItem, type MadeCard, type MadeChoice, type MadeCount, type MadeRow } from '@mobius/shared';
import type { AppId } from '../../apps';
import { comparedWords, parseCompared } from './compared-format';
import { nameIn, thingOf } from '../../things';
import { systemLocale } from '../time/dates';
import type { HubTarget } from '../work/search-hub';

/**
 * A card Mobius made (docs/design/made-for-you.md), read from what it filled in: the engine has looked at one before it
 * is shown (assistant/made.rs), and one in an answer is drawn again later from the same words, so both read it alike.
 */
const MOST_ROWS = 6;
const MOST_BUTTONS = 3;
const MOST_CHOICES = 4;

const words = (v: unknown, most: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : '');
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A list whose entries may be the words alone, as a small model gives them. */
const each = (v: unknown, as: string): Record<string, unknown>[] => (Array.isArray(v) ? v.map((one) => (typeof one === 'string' ? { [as]: one } : one)).filter(isObject) : []);

/** A price as a number, or as written ("$1,200"). */
const amount = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/[$€£¥,\s]/g, '')) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};
const whole = (v: unknown, from: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1000, Math.max(from, Math.round(v))) : undefined);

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
  const choices = each(raw.choices, 'name').map((c): MadeChoice => {
    const price = amount(c.price), once = amount(c.once), said = words(c.note, 80), open = words(c.open, 400);
    return { name: words(c.name, 40), ...(price !== undefined ? { price } : {}), ...(once ? { once } : {}), ...(said ? { note: said } : {}), ...(open ? { open } : {}) };
  }).filter((c) => c.name).slice(0, MOST_CHOICES);
  if (choices.length > 1) {
    card.choices = choices;
    const unit = isObject(raw.count) ? words(raw.count.unit, 20) : '';
    if (isObject(raw.count) && unit) { const start = whole(raw.count.start, 1) ?? 1, to = whole(raw.count.to, start); card.count = { unit, start, ...(to !== undefined ? { to } : {}) }; }
    const money = words(raw.money, 4);
    if (money) card.money = money;
  }
  if (isObject(raw.what_if)) {
    const sheet = words(raw.what_if.sheet, 300), values = words(raw.what_if.values, 80), change = words(raw.what_if.change, 80), limit = words(typeof raw.what_if.limit === 'number' ? String(raw.what_if.limit) : raw.what_if.limit, 80);
    if (sheet && values) card.what_if = { sheet, values, ...(change ? { change } : {}), ...(limit ? { limit } : {}) };
  }
  const compared = parseCompared(raw.compared);
  if (compared) card.compared = compared;
  if (isObject(raw.shows)) { const from = words(raw.shows.from, 60), of = words(raw.shows.of, 400); if (from && of) card.shows = { from, of }; }
  const until = words(raw.until, 10), note = words(raw.note, 200);
  if (/^\d{4}-\d{2}-\d{2}$/.test(until)) card.until = until;
  if (note) card.note = note;
  const buttons = each(raw.buttons, 'label').map((b) => { const open = words(b.open, 400); return { label: words(b.label, 60), ...(open ? { open } : {}) }; }).filter((b) => b.label).slice(0, MOST_BUTTONS);
  if (buttons.length > 0) card.buttons = buttons;
  return card.rows || card.shows || card.buttons || card.choices || card.what_if || card.compared ? card : null;
}

/** What a row or a button opens: a task by its words, or anything else by the reference that opens it. */
export type MadeOpen = { app: AppId; task: { list: string; words: string } } | { app: AppId; event: string } | { app: AppId; target: HubTarget };

/** The live parts' names, which a small model may put in front of what they are of: `tasks/list/Launch` for `tasks/Launch`. */
const PART_NAMES = APP_CARDS.flatMap((c) => (c.shows ?? []).filter((s) => !s.by).map((s) => `${c.id}/${s.id}/`));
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

/** The file a card's live part is of, for one kept from inside an app: without what is chosen in it. */
export const placeOf = (card: MadeCard): string | undefined => {
  const { from, of } = card.shows ?? { from: '', of: '' };
  const kept = APP_CARDS.some((c) => c.shows?.some((s) => s.by && `${c.id}/${s.id}` === from));
  return kept ? of.replace(/!(?:[A-Z]+\d+(?::[A-Z]+\d+)?)?$/, '') : undefined;
};

/** What goes with a question asked from a card, so the thread knows what it is about. */
export const madeItem = (card: MadeCard): ContextItem => ({ kind: 'note', title: card.title, source: 'Made for you', text: madeWords(card) });

function madeWords(card: MadeCard): string {
  return [
    card.title,
    ...(card.until ? [`Until ${card.until}`] : []),
    ...(card.shows ? [`Shows ${card.shows.from} of ${card.shows.of}`] : []),
    ...(card.choices ?? []).map((c) => `- ${c.name}${c.price === undefined ? '' : `: ${priceWords(c, card.count, (n) => moneyWords(n, card.money)) || moneyWords(comesTo(c, 1), card.money)}`}${c.note ? `, ${c.note}` : ''}${c.open ? ` (${c.open})` : ''}`),
    ...(card.compared ? comparedWords(card.compared) : []),
    ...(card.what_if ? [`Tries ${card.what_if.values} in ${card.what_if.sheet}`] : []),
    ...(card.rows ?? []).map((r) => `- ${r.done ? '[done] ' : ''}${r.text}${r.note ? `: ${r.note}` : ''}${r.open ? ` (${r.open})` : ''}`),
    ...(card.note ? [card.note] : []),
  ].join('\n');
}

/** What a choice comes to for so many. */
export const comesTo = (c: MadeChoice, many: number): number => (c.price ?? 0) * many + (c.once ?? 0);
/** The one that costs least, when only one does. */
export function cheapest(choices: readonly MadeChoice[], many: number): number | null {
  if (choices.some((c) => c.price === undefined)) return null;
  const all = choices.map((c) => comesTo(c, many)), least = Math.min(...all);
  return all.filter((n) => n === least).length === 1 ? all.indexOf(least) : null;
}
/** "5 days", "1 day". */
export const countWords = (count: MadeCount, many: number): string => `${many} ${many === 1 ? one(count.unit) : count.unit}`;
const one = (unit: string): string => (/^people$/i.test(unit) ? 'person' : unit.replace(/ies$/i, 'y').replace(/s$/i, ''));
/** "$84 a day, $60 once": how the total is made up. */
export function priceWords(c: MadeChoice, count: MadeCount | undefined, money: (n: number) => string): string {
  if (!count || c.price === undefined) return '';
  const each = one(count.unit);
  return `${money(c.price)} ${/^([aeiou]|hour)/i.test(each) ? 'an' : 'a'} ${each}${c.once ? `, ${money(c.once)} once` : ''}`;
}
/** Money with its sign: whole amounts without cents. A sign of letters goes after the number. */
export function moneyWords(n: number, sign = '$'): string {
  const said = Math.abs(n).toLocaleString(systemLocale(), { minimumFractionDigits: Number.isInteger(Math.round(n * 100) / 100) ? 0 : 2, maximumFractionDigits: 2 });
  return `${n < 0 ? '-' : ''}${/^\p{L}{2,}/u.test(sign) ? `${said} ${sign}` : `${sign}${said}`}`;
}
/** A round step for a number: about a fiftieth of it, as 1, 2 or 5 with noughts. */
export function stepFor(n: number): number {
  if (!(n > 0)) return 1;
  const rough = n / 50, ten = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 5, 10].map((k) => k * ten).find((s) => s >= rough * 0.99)!;
}

/** A list by its name in any case, or with "list" said after it, as the engine reads it (bridge/made.rs). */
export function listNamed(lists: readonly string[], asked: string): string {
  const named = (name: string) => lists.find((n) => n.toLowerCase() === name.toLowerCase());
  return named(asked) ?? named(asked.replace(/\s+(list|tasks)$/i, '')) ?? asked;
}

/** The tasks a card shows first: the longest late, the soonest due, then the ones with no day, in the list's order. */
export const soonest = <T extends { due: string | null }>(tasks: readonly T[]): T[] => [...tasks].sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'));

/** When a task is due, short enough to stand beside it whole: "16 d late", "Today", "9 d". */
export function dueWords(day: string, now: Date): string {
  const left = daysTo(day, now);
  return left === 0 ? 'Today' : left === 1 ? 'Tomorrow' : left < 0 ? `${-left} d late` : `${left} d`;
}

function daysTo(day: string, now: Date): number {
  const [y, m, d] = day.split('-').map(Number);
  return Math.round((Date.UTC(y!, m! - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000);
}

/** "9 days left", counted from midnight to midnight. */
export function untilWords(day: string, now: Date): string {
  const left = daysTo(day, now);
  if (left === 0) return 'Today';
  if (left === 1) return 'Tomorrow';
  return left > 0 ? `${left} days left` : left === -1 ? 'Yesterday' : `${-left} days ago`;
}
