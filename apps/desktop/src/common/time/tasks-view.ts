import type { TaskItem, TaskRepeat } from '@mobius/shared';
import { repeatWords } from './task-repeat';
import { dayLabel, formatWith, timeLabel, weekdayLabel } from './dates';
import { hasTag, tagCounts, tagsIn } from '../pages/note-tags';
import { parseWhen } from './when-said';

export { parseWhen };

/** The list every task lands in when no list is named (matches the Rust side). */
export const DEFAULT_LIST_NAME = 'Inbox';

/** Each task in a list's Markdown by its text, and whether it is done, without what follows it: "- [ ] Call Sam (due 2026-11-10 09:00) (every week) (flagged)". */
export function tasksWere(markdown: string): ReadonlyMap<string, boolean> {
  const found = new Map<string, boolean>();
  for (const line of markdown.split(/\r?\n/)) {
    const m = /^\s*[-*] \[([ xX])\] (.*?)(?:\s+\((?:due \d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?|when (?:\d{4}-\d{2}-\d{2}|someday)|done \d{4}-\d{2}-\d{2}|every [^)]+|flagged|after ".*?"|from \[[^\]]*\]\([a-z]+:[^)\s]+\))\))*\s*$/.exec(line);
    if (m && m[2]) found.set(m[2], m[1] !== ' ');
  }
  return found;
}

/** The text of each task in a list's Markdown, done or not. */
export const tasksIn = (markdown: string): ReadonlySet<string> => new Set(tasksWere(markdown).keys());

/** What Mobius did to a list that still has every task it began with, or fewer: "ticked off “Call Sam” and took out “Milk”"; null when it is none of these. */
export function listChangeSaid(before: ReadonlyMap<string, boolean>, now: readonly { text: string; done: boolean }[]): string | null {
  const is = new Map(now.map((t) => [t.text, t.done]));
  const of = (verb: string, which: (text: string, done: boolean) => boolean) => {
    const all = [...before].filter(([text, done]) => which(text, done)).map(([text]) => text);
    if (all.length === 0) return [];
    return [`${verb} ${all.length > 1 ? `${all.length} tasks` : `“${all[0]!.length > 60 ? `${all[0]!.slice(0, 59)}…` : all[0]}”`}`];
  };
  const parts = [
    ...of('ticked off', (text, done) => !done && is.get(text) === true),
    ...of('unticked', (text, done) => done && is.get(text) === false),
    ...of('took out', (text) => !is.has(text)),
  ];
  return parts.length === 0 ? null : parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

export type DueTone = 'late' | 'today' | 'soon' | 'later';
/** The views across every list, as Things has them. The ids are the ones tiles and menus already keep: Upcoming is
 *  `scheduled`, Anytime is `all` and the Logbook is `completed`. */
export type SmartView = 'today' | 'scheduled' | 'all' | 'someday' | 'flagged' | 'completed';

/** The views across every list, in the order the panel shows them. */
export const SMART_VIEWS: readonly { id: SmartView; name: string }[] = [
  { id: 'today', name: 'Today' },
  { id: 'scheduled', name: 'Upcoming' },
  { id: 'all', name: 'Anytime' },
  { id: 'someday', name: 'Someday' },
  { id: 'flagged', name: 'Flagged' },
  { id: 'completed', name: 'Logbook' },
];
export const SOMEDAY = 'someday';
/** The day a task is planned for, when it is a day (not Someday). */
export const planDay = (t: TaskItem): string | null => (t.when && t.when !== SOMEDAY ? t.when : null);
/** Does it wait for another task of its list that is still open? */
export const isWaiting = (t: TaskItem): boolean => !t.done && (t.waiting?.length ?? 0) > 0;
/** What a waiting task waits for, as its row says it: the one task, or how many. */
export const waitsWords = (waiting: readonly string[]): string => (waiting.length === 1 ? `Waits for ${waiting[0]!}` : `Waits for ${waiting.length} tasks`);
/** The open tasks `task` could be made to wait for: not itself, one it waits for already, its subtasks or the task it is
 *  under, nor one that waits for it (straight or through others), as then neither could start. */
export function canWaitFor(task: TaskItem, list: readonly TaskItem[]): TaskItem[] {
  const holds = new Set([task.text]);
  for (let more = true; more;) {
    more = false;
    for (const t of list) if (!holds.has(t.text) && t.after?.some((a) => holds.has(a))) { holds.add(t.text); more = true; }
  }
  return list.filter((t) => !t.done && !holds.has(t.text) && !task.after?.includes(t.text) && t.parent !== task.line && t.line !== task.parent);
}
/** The tasks that wait for `task` alone, so ticking it off lets them start. */
export const freedBy = (task: TaskItem, list: readonly TaskItem[]): string[] => list.filter((t) => !t.done && t.waiting?.length === 1 && t.waiting[0] === task.text && !list.some((o) => o !== task && o.line !== task.line && !o.done && o.text === task.text)).map((t) => t.text);
/** Is it in Today: planned for today or before, or with a deadline today or past. */
export const isToday = (t: TaskItem, today: string): boolean => {
  const plan = planDay(t);
  return (plan !== null && plan <= today) || (t.due !== null && t.due <= today);
};
/** The day Upcoming shows an open task under: the day it is planned for, or else its deadline, when that is after today. */
export function upcomingDay(t: TaskItem, today: string): string | null {
  if (isToday(t, today)) return null;
  const plan = planDay(t);
  if (plan !== null) return plan;
  return t.due !== null && t.due > today ? t.due : null;
}
export const smartName = (id: SmartView): string => SMART_VIEWS.find((v) => v.id === id)?.name ?? 'Today';
export interface Located { list: string; task: TaskItem }


const dayNumber = (d: Date) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
const parse = (due: string) => { const [y, m, d] = due.split('-').map(Number); return new Date(y!, m! - 1, d!); };
/** Today as YYYY-MM-DD in the person's own time zone. */
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** A due date in words: Today, Tomorrow, a weekday within the week, else the date; anything past is late. */
export function dueLabel(due: string, now: Date): { text: string; tone: DueTone } {
  const date = parse(due);
  const days = dayNumber(date) - dayNumber(now);
  const plain = dayLabel(date, { now });
  if (days === 0) return { text: 'Today', tone: 'today' };
  if (days === 1) return { text: 'Tomorrow', tone: 'soon' };
  if (days === -1) return { text: 'Yesterday', tone: 'late' };
  if (days < 0) return { text: plain, tone: 'late' };
  if (days < 7) return { text: weekdayLabel(date, 'long'), tone: 'soon' };
  return { text: plain, tone: 'later' };
}

export function splitDone(tasks: TaskItem[]): { open: TaskItem[]; done: TaskItem[] } {
  return { open: tasks.filter((t) => !t.done), done: tasks.filter((t) => t.done) };
}

/**
 * Tasks from every list for a view, as Things shows them: planned for today or before, or with a deadline today or
 * past (Today), earliest first; planned or due after today, day by day (Upcoming); every open one not planned for
 * later, Someday or waiting for another, list by list (Anytime); the ones put off to Someday; flagged (Flagged); or every done one, the most
 * recently done first (Logbook). Only the Logbook shows done tasks.
 */
export function smartView(view: SmartView, lists: Record<string, TaskItem[]>, now: Date): Located[] {
  const today = isoDay(now);
  const every: Located[] = Object.entries(lists).flatMap(([list, tasks]) => tasks.map((task) => ({ list, task })));
  if (view === 'completed') {
    return every.filter((x) => x.task.done).map((x, i) => ({ x, i }))
      .sort((a, b) => (b.x.task.doneOn ?? '').localeCompare(a.x.task.doneOn ?? '') || a.i - b.i).map(({ x }) => x);
  }
  const open = every.filter((x) => !x.task.done);
  if (view === 'all') return open.filter((x) => x.task.when !== SOMEDAY && !((planDay(x.task) ?? '') > today) && !isWaiting(x.task));
  if (view === 'someday') return open.filter((x) => x.task.when === SOMEDAY);
  if (view === 'flagged') return open.filter((x) => x.task.flagged);
  // Earliest first; on one day, tasks with a time in time order, then the rest.
  const key = (t: TaskItem) => (view === 'today' ? [planDay(t), t.due].filter((d): d is string => !!d && d <= today).sort()[0]! : upcomingDay(t, today)!);
  const dated = open.filter((x) => (view === 'today' ? isToday(x.task, today) : upcomingDay(x.task, today) !== null));
  return dated.sort((a, b) => key(a.task).localeCompare(key(b.task)) || (a.task.time ?? '99').localeCompare(b.task.time ?? '99'));
}

/** What the Mobius panel's Glance says about the day, across every list: open tasks past their deadline, the rest of
 * Today (planned for today, or due today), and open flagged tasks. */
export function tasksGlance(lists: Record<string, TaskItem[]>, now: Date): { label: string; value: string }[] {
  const today = isoDay(now);
  const open = Object.values(lists).flat().filter((t) => !t.done);
  const count = (keep: (t: TaskItem) => boolean) => String(open.filter(keep).length);
  return [
    { label: 'Overdue', value: count((t) => t.due !== null && t.due < today) },
    { label: 'Today', value: count((t) => isToday(t, today) && !(t.due !== null && t.due < today)) },
    { label: 'Flagged', value: count((t) => !!t.flagged) },
  ];
}

/** Tasks whose words or notes have every word of `query` in them, from every list. A `#tag` word matches the tag
 *  (or one under it, `#work` holds `#work/calls`), not words that only start the same. */
export function searchTasks(query: string, lists: Record<string, TaskItem[]>): Located[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return Object.entries(lists).flatMap(([list, tasks]) => tasks
    .filter((t) => {
      const hay = `${t.text}\n${t.notes ?? ''}`;
      const tags = words.some((w) => isTagWord(w)) ? tagsIn(hay) : [];
      return words.every((w) => (isTagWord(w) ? hasTag(tags, w.slice(1)) : hay.toLowerCase().includes(w)));
    })
    .map((task) => ({ list, task })));
}

const isTagWord = (w: string) => /^#\p{L}/u.test(w);

/** `#tags` in a task's words, as Notes reads them (`#home`, `#work/calls`); the words keep them, nothing else does. */
export const taskTags = (t: TaskItem): string[] => tagsIn(t.text);

/** Every tag on an open task, with how many open tasks carry it, by name: the Tags section of the lists. */
export function tasksTagged(lists: Readonly<Record<string, readonly TaskItem[]>>): { tag: string; count: number }[] {
  return tagCounts(Object.values(lists).flat().filter((t) => !t.done).map((t) => ({ tags: taskTags(t) })));
}

/** The one tag a search is for (`#home`), when it is nothing else: the page then says "Tagged #home". */
export const tagSearched = (query: string): string | null => {
  const m = /^#(\p{L}[\p{L}\p{N}_/-]*)$/u.exec(query.trim());
  return m ? m[1]! : null;
};

/** A task's words cut where its tags are, so the row can draw them as tags. */
export function withTags(text: string): { text: string; tag?: string }[] {
  const out: { text: string; tag?: string }[] = [];
  let at = 0;
  for (const m of text.matchAll(/(^|[\s(])#(\p{L}[\p{L}\p{N}_/-]*)/gu)) {
    const start = m.index! + m[1]!.length;
    const tag = m[2]!.replace(/[-/]+$/, '');
    if (start > at) out.push({ text: text.slice(at, start) });
    out.push({ text: `#${tag}`, tag });
    at = start + 1 + tag.length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** Rows grouped under the list they are in, keeping the lists' order. */
export function byList(rows: readonly Located[]): { list: string; rows: Located[] }[] {
  const out: { list: string; rows: Located[] }[] = [];
  for (const r of rows) {
    const last = out.find((g) => g.list === r.list);
    if (last) last.rows.push(r);
    else out.push({ list: r.list, rows: [r] });
  }
  return out;
}

/** A list's tasks as the page shows them: each top-level task followed by its subtasks. */
export function nest(tasks: readonly TaskItem[]): { task: TaskItem; subtasks: TaskItem[] }[] {
  const tops = tasks.filter((t) => t.parent === null || t.parent === undefined || !tasks.some((p) => p.line === t.parent));
  return tops.map((task) => ({ task, subtasks: tasks.filter((t) => t.parent === task.line && t !== task) }));
}

/** Each list keeps a colour, as in Apple's Reminders: Inbox is blue, the rest take one from their name. */
// Each a hue of its own, apart from Inbox's blue: no second blue (Mobius's colour drew as blue) and no grey (brown read as no colour).
// Violet comes last, so a list is seldom drawn beside Mobius's own colour.
/** The colours a list gets by default. No red or pink: beside an overdue date in red, a red list reads as late. */
export const LIST_COLORS = ['orange', 'green', 'teal', 'yellow', 'purple'] as const;
export type ListColor = 'blue' | (typeof LIST_COLORS)[number];
export function listColor(name: string): ListColor {
  if (name === DEFAULT_LIST_NAME) return 'blue';
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return LIST_COLORS[h % LIST_COLORS.length]!;
}

/**
 * Scheduled tasks under day headings, as in Reminders: Overdue, Today, Tomorrow, each weekday of the coming week, then
 * one heading per month. `exact` says the heading names the very day, so the rows need not repeat it. Keeps the order.
 */
export function byDay(rows: readonly Located[], now: Date, dayOf: (t: TaskItem) => string | null = (t) => t.due): { key: string; label: string; exact: boolean; rows: Located[] }[] {
  const out: { key: string; label: string; exact: boolean; rows: Located[] }[] = [];
  for (const r of rows) {
    const on = dayOf(r.task);
    if (!on) continue;
    const date = parse(on);
    const days = dayNumber(date) - dayNumber(now);
    let key: string; let label: string; let exact = true;
    if (days < 0) { key = 'overdue'; label = 'Overdue'; exact = false; }
    else if (days === 0) { key = on; label = 'Today'; }
    else if (days === 1) { key = on; label = 'Tomorrow'; }
    else if (days < 7) { key = on; label = weekdayLabel(date, 'long'); }
    else {
      key = `${date.getFullYear()}-${date.getMonth()}`; exact = false;
      label = formatWith(date, { month: 'long', ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
    }
    const group = out.find((g) => g.key === key);
    if (group) group.rows.push(r);
    else out.push({ key, label, exact, rows: [r] });
  }
  return out;
}

/** The Logbook under the day each was done, most recent first: Today, Yesterday, then the date; Earlier for one
 *  done before Mobius kept the day. */
export function byDone(rows: readonly Located[], now: Date): { key: string; label: string; rows: Located[] }[] {
  const out: { key: string; label: string; rows: Located[] }[] = [];
  for (const r of rows) {
    const on = r.task.doneOn ?? '';
    const days = on ? dayNumber(parse(on)) - dayNumber(now) : null;
    const label = days === null ? 'Earlier' : days === 0 ? 'Today' : days === -1 ? 'Yesterday' : dayLabel(parse(on), { now });
    const group = out.find((g) => g.key === (on || 'earlier'));
    if (group) group.rows.push(r);
    else out.push({ key: on || 'earlier', label, rows: [r] });
  }
  return out;
}

/** A task's When in words, for its row and Details: Someday, Today, Tomorrow, a weekday this week, else the date. */
export function whenLabel(when: string, now: Date): string {
  return when === SOMEDAY ? 'Someday' : dueLabel(when, now).text;
}

/** A time of day "HH:MM" in the computer's own clock ("16:00" or "4:00 PM"). */
export function timeWords(time: string, on: Date = new Date()): string {
  const [h, m] = time.split(':').map(Number);
  return timeLabel(new Date(on.getFullYear(), on.getMonth(), on.getDate(), h ?? 0, m ?? 0));
}

/** How a task repeats, as a menu says it. */
export const REPEATS: readonly { id: TaskRepeat; name: string }[] = [
  { id: 'day', name: 'Every day' },
  { id: 'weekday', name: 'Every weekday' },
  { id: 'week', name: 'Every week' },
  { id: 'month', name: 'Every month' },
  { id: 'year', name: 'Every year' },
];
/** In words: one of REPEATS, or a custom one ("Every 2 weeks", "Every Mon, Thu"). */
export const repeatName = (r: TaskRepeat): string => REPEATS.find((x) => x.id === r)?.name ?? repeatWords(r);

/** A time said at the end ("at 3pm", "by 3pm", "9:30", "15:00", "at 9", "7am"): the words before it and the time as HH:MM. */
const TIME = /(?:^|\s)(?:at\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?|(?:by\s+)?(\d{1,2}):(\d{2})\s*(am|pm)?|(?:by\s+)?(\d{1,2})\s*(am|pm))\s*$/i;
function saidTime(text: string): { rest: string; time: string; phrase: string } | null {
  const m = TIME.exec(text);
  if (!m) return null;
  const [hRaw, mRaw, ampm] = m[1] !== undefined ? [m[1], m[2], m[3]] : m[4] !== undefined ? [m[4], m[5], m[6]] : [m[7], undefined, m[8]];
  let h = Number(hRaw);
  const min = Number(mRaw ?? 0);
  if (ampm) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (ampm.toLowerCase() === 'pm' ? 12 : 0);
  } else if (h >= 1 && h <= 6 && !hRaw!.startsWith('0')) h += 12; // "at 3" is the afternoon's, as in Calendar.
  if (h > 23 || min > 59) return null;
  return { rest: text.slice(0, m.index).trim(), time: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`, phrase: m[0].trim() };
}

/**
 * A date, a time and a repeat said at the end of a new task ("Call Sam tomorrow at 3pm", "Stand-up every weekday 9:30",
 * "Ring Mum at 6pm"): the words without them, the day, and the time and the repeat when they were said. A time on its own
 * means today. A span of days ("Trip Jan 5 to Jan 9") stays in the words, as a task has one deadline.
 */
export function parseWhenAndTime(text: string, now: Date): { text: string; due: string; time?: string; repeat?: TaskRepeat; phrase: string; odd?: string } | null {
  const last = saidTime(text);
  const day = parseWhen(last?.rest || text, now);
  if (day?.to) return null;
  if (!day) return last?.rest ? { text: last.rest, due: isoDay(now), time: last.time, phrase: last.phrase } : null;
  // The time comes after the day, or before it: "Call Sam 3pm tomorrow".
  const first = last?.rest ? null : saidTime(day.text);
  const time = last?.rest ? last : first?.rest ? first : null;
  return {
    text: first?.rest || day.text,
    due: day.due,
    ...(time ? { time: time.time } : {}),
    ...(day.repeat ? { repeat: day.repeat } : {}),
    ...(day.odd ? { odd: day.odd } : {}),
    phrase: !time ? day.phrase : time === last ? `${day.phrase} ${time.phrase}` : `${time.phrase} ${day.phrase}`,
  };
}

/** How a list is ordered (the tool row's Sort): as arranged by hand, by due date (undated last), or by name. */
export type TaskSort = 'manual' | 'due' | 'name';
/** Which open tasks a list shows (the tool row's Filter). */
export type TaskFilter = 'all' | 'flagged' | 'dated' | 'week';
export const TASK_SORTS: readonly { id: TaskSort; name: string }[] = [
  { id: 'manual', name: 'Manual' },
  { id: 'due', name: 'Due date' },
  { id: 'name', name: 'Name' },
];
export const TASK_FILTERS: readonly { id: TaskFilter; name: string }[] = [
  { id: 'all', name: 'All tasks' },
  { id: 'flagged', name: 'Flagged' },
  { id: 'dated', name: 'With a due date' },
  { id: 'week', name: 'Due this week' },
];

/** `tasks` as the tool row asks: kept to the filter, then sorted. Manual keeps their order; ties keep it too. */
export function arrange<T extends { task: TaskItem }>(rows: readonly T[], sort: TaskSort, filter: TaskFilter, now: Date): T[] {
  const week = isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 6));
  const kept = rows.filter(({ task: t }) => filter === 'all' || (filter === 'flagged' ? !!t.flagged : filter === 'dated' ? !!t.due : !!t.due && t.due <= week));
  if (sort === 'manual') return kept;
  const key = (t: TaskItem) => (sort === 'due' ? `${t.due ?? '9999-99-99'}T${t.time ?? '99:99'}` : t.text.toLocaleLowerCase());
  return kept.map((r, i) => ({ r, i })).sort((a, b) => key(a.r.task).localeCompare(key(b.r.task)) || a.i - b.i).map(({ r }) => r);
}
