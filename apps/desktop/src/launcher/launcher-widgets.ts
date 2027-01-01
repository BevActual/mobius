import type { CalendarEvent, MailMessage, UsageRow } from '@mobius/shared';
import type { AppId } from '../apps';
import { localDate } from '../common/time/calendar-view';
import { timeLabel } from '../common/time/dates';
import { restOfToday } from '../apps/home/home-apps';
import type { HubTarget } from '../common/work/search-hub';
import type { Located } from '../common/time/tasks-view';
import { costText, shortCount, total } from '../settings/usage-data';

/**
 * Widgets: small cards at the top of the launcher while nothing is typed (Raycast's widgets above the results): the
 * next event, what is due today, unread mail, and what the models used today. Each one opens where it points. Which
 * show, and in what order, is chosen in Settings › Launcher › Widgets and kept on this computer.
 */

export type WidgetId = 'event' | 'tasks' | 'mail' | 'usage';

export const isWidgetId = (id: string): id is WidgetId => WIDGETS.some((w) => w.id === id);

export interface WidgetChoice { id: WidgetId; on: boolean }

/** A widget as the launcher draws it. `quiet` when there is nothing to say ("Nothing else today"). */
export interface LauncherWidget {
  id: WidgetId;
  /** The app whose icon it carries. */
  app: AppId;
  /** Its name, small, at the top: "Next", "Due today". */
  title: string;
  /** The one thing worth a look, in ink: "Standup", "3 tasks". */
  value: string;
  /** A few quiet words under it: "10:30 · in 25 min". */
  detail?: string;
  quiet?: boolean;
  /** Where Enter or a click goes; none opens the app. */
  target?: HubTarget;
}

export const WIDGETS: ReadonlyArray<{ id: WidgetId; label: string; app: AppId; description: string }> = [
  { id: 'event', label: 'Next event', app: 'calendar', description: 'What is next on your calendar today, and when.' },
  { id: 'tasks', label: 'Due today', app: 'tasks', description: 'How many tasks are due today or overdue, and the first one.' },
  { id: 'mail', label: 'Unread mail', app: 'mail', description: 'How many messages wait in your inbox, and who wrote last.' },
  { id: 'usage', label: 'Model usage', app: 'agent', description: 'Tokens and the estimated cost of model calls on this computer today.' },
];

const KEY = 'mobius.launcher.widgets';
const EVENT = 'mobius:launcher-widgets';

/** Every widget, in the order chosen; one not in what was kept comes last. Model usage waits until
 * it is turned on: tokens and cost are for whoever asks, not the first thing everyone sees. */
export function readWidgets(): WidgetChoice[] {
  let kept: WidgetChoice[] = [];
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? '[]') as unknown;
    if (Array.isArray(v)) kept = v.filter((c): c is WidgetChoice => !!c && typeof c === 'object' && WIDGETS.some((w) => w.id === (c as WidgetChoice).id) && typeof (c as WidgetChoice).on === 'boolean');
  } catch { /* The default. */ }
  return settleWidgets(kept);
}

/** Kept choices made whole: each widget once, in the kept order, then the ones not kept yet. */
export function settleWidgets(kept: readonly WidgetChoice[]): WidgetChoice[] {
  const seen = new Set<WidgetId>();
  const out: WidgetChoice[] = [];
  for (const c of kept) if (!seen.has(c.id)) { seen.add(c.id); out.push({ id: c.id, on: c.on }); }
  for (const w of WIDGETS) if (!seen.has(w.id)) out.push({ id: w.id, on: w.id !== 'usage' });
  return out;
}

export function writeWidgets(choices: readonly WidgetChoice[]): void {
  try { window.localStorage.setItem(KEY, JSON.stringify(choices)); } catch { /* Not kept. */ }
  window.dispatchEvent(new CustomEvent(EVENT));
}

/** Calls `listener` whenever the widgets are changed anywhere in this window. */
export function onWidgetsChanged(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

/** Move one widget up or down; the list as it is when it can't move. */
export function moveWidget(choices: readonly WidgetChoice[], id: WidgetId, by: -1 | 1): WidgetChoice[] {
  const at = choices.findIndex((c) => c.id === id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= choices.length) return [...choices];
  const next = [...choices];
  [next[at], next[to]] = [next[to]!, next[at]!];
  return next;
}

export interface WidgetSources {
  events: readonly CalendarEvent[];
  /** Open tasks due today or overdue, in the order Tasks shows them. */
  dueToday: readonly Located[];
  /** Inbox messages. */
  mail: readonly MailMessage[];
  unread: number;
  /** Today's model calls; undefined while they are still being read, or where usage is not recorded. */
  usage?: readonly UsageRow[];
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** "in 5 min", "in 1 hr 20 min": how long until it starts. */
export function untilLabel(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `in ${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `in ${h} hr ${m} min` : `in ${h} hr`;
}

function eventWidget(events: readonly CalendarEvent[], now: Date): LauncherWidget {
  const base = { id: 'event' as const, app: 'calendar' as const, title: 'Next' };
  // An all-day event is not "next": the first timed one still to come, or one going on now, is.
  const left = restOfToday(events, now);
  const next = left.find((e) => !e.allDay) ?? left[0];
  if (!next) return { ...base, value: 'Nothing else today', quiet: true };
  const start = localDate(next.start);
  const begun = !next.allDay && start.getTime() <= now.getTime();
  const when = next.allDay ? 'All day' : begun ? `Now · until ${timeLabel(localDate(next.end))}` : `${timeLabel(start)} · ${untilLabel(start.getTime() - now.getTime())}`;
  return { ...base, value: next.title || 'Event', detail: when, target: { app: 'calendar', date: next.start.slice(0, 10) } };
}

function tasksWidget(due: readonly Located[]): LauncherWidget {
  const base = { id: 'tasks' as const, app: 'tasks' as const, title: 'Due today' };
  const first = due[0];
  if (!first) return { ...base, value: 'All done', quiet: true };
  return { ...base, value: plural(due.length, 'task'), detail: first.task.text, target: { app: 'tasks', list: first.list } };
}

function mailWidget(mail: readonly MailMessage[], unread: number): LauncherWidget {
  const base = { id: 'mail' as const, app: 'mail' as const, title: 'Unread' };
  if (unread <= 0) return { ...base, value: 'Inbox clear', quiet: true };
  const newest = mail.filter((m) => m.box === 'inbox' && !m.seen && !m.archived).sort((a, b) => b.dateMs - a.dateMs)[0];
  return { ...base, value: plural(unread, 'message'), ...(newest ? { detail: `Last from ${newest.from.name || newest.from.email}`, target: { app: 'mail', id: newest.id } } : {}) };
}

function usageWidget(rows: readonly UsageRow[] | undefined): LauncherWidget | null {
  if (!rows) return null;
  const base = { id: 'usage' as const, app: 'agent' as const, title: 'Models today' };
  const t = total(rows);
  if (t.requests === 0) return { ...base, value: 'No calls yet', quiet: true };
  return { ...base, value: `${shortCount(t.inputTokens + t.outputTokens)} tokens`, detail: `${costText(t)} · ${plural(t.requests, 'call')}` };
}

/** The widgets to show, in the order chosen, from what the apps hold now. */
export function launcherWidgets(choices: readonly WidgetChoice[], s: WidgetSources, now: Date): LauncherWidget[] {
  const make: Record<WidgetId, () => LauncherWidget | null> = {
    event: () => eventWidget(s.events, now),
    tasks: () => tasksWidget(s.dueToday),
    mail: () => mailWidget(s.mail, s.unread),
    usage: () => usageWidget(s.usage),
  };
  return choices.filter((c) => c.on).flatMap((c) => { const w = make[c.id](); return w ? [w] : []; });
}
