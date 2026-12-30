import type { CalendarEvent, ConversationInfo, ProjectHealth, ProjectInfo, ProjectPriority, ProjectStatus, ProjectUpdate, TaskItem } from '@mobius/shared';
import { relativeTime } from '../time/relative-time';
import { localDate } from '../time/calendar-view';
import type { HubTarget } from './search-hub';
import { pageFolderOf } from '../../things';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The project's own threads, each with what the window knows of it, the newest first. */
export function projectThreads(project: ProjectInfo, conversations: readonly ConversationInfo[]) {
  const rows = project.threads.map((id, order) => ({ id, order, info: conversations.find((c) => c.id === id) }));
  return rows.sort((a, b) => (b.info?.updated_ms ?? 0) - (a.info?.updated_ms ?? 0) || b.order - a.order);
}

/** The one line under a thread's name: how much is in it and when it last moved. */
export function threadLine(info: ConversationInfo | undefined, now: number): string {
  if (!info) return 'Not started';
  const when = relativeTime(info.updated_ms, now);
  const size = info.messages === 0 ? 'Not started' : plural(info.messages, 'message');
  return when ? `${size} · ${when}` : size;
}

/** The line at the top of a project's page: its threads, what waits on you and when anything last happened. */
export function projectSummary(project: ProjectInfo, conversations: readonly ConversationInfo[], made: number, now: number): string {
  const threads = projectThreads(project, conversations);
  const waiting = threads.reduce((n, t) => n + (t.info?.waiting ?? 0), 0);
  const last = Math.max(0, ...threads.map((t) => t.info?.updated_ms ?? 0));
  const parts = [threads.length === 0 ? 'No threads yet' : plural(threads.length, 'thread')];
  if (made > 0) parts.push(`${made} made`);
  if (waiting > 0) parts.push(`${waiting} waiting on you`);
  if (last > 0) parts.push(`updated ${relativeTime(last, now).replace(/^[A-Z]/, (c) => c.toLowerCase())}`);
  return parts.join(' · ');
}

/**
 * The apps a project's rules list: the ones added from Abilities, and any other with a rule of its own (so a rule is
 * never set where it cannot be seen).
 */
export function ruleApps<T extends string>(all: readonly T[], rules: ProjectInfo['rules'], installed: (id: string) => boolean): T[] {
  return all.filter((app) => installed(app) || (rules[app] !== undefined));
}

/** Linear's project statuses, in their order, with the words shown for each. */
export const PROJECT_STATUSES: readonly { id: ProjectStatus; name: string }[] = [
  { id: 'backlog', name: 'Backlog' },
  { id: 'planned', name: 'Planned' },
  { id: 'started', name: 'In progress' },
  { id: 'paused', name: 'Paused' },
  { id: 'completed', name: 'Completed' },
  { id: 'canceled', name: 'Canceled' },
];
export const statusName = (s: ProjectStatus | undefined) => PROJECT_STATUSES.find((x) => x.id === s)?.name ?? 'No status';

/** How far the project's task list has come, as Linear's progress: done out of all, and the share done (0 to 100). */
export function progressOf(info: { open: number; done: number } | undefined): { done: number; total: number; percent: number } | null {
  if (!info) return null;
  const total = info.open + info.done;
  return { done: info.done, total, percent: total === 0 ? 0 : Math.round((info.done / total) * 100) };
}

/**
 * The target day in words, and whether it has passed while the work is still open: "Dec 4", "Dec 4, 2027" in another
 * year, "Today", or "Tomorrow".
 */
export function targetLine(target: string | undefined, status: ProjectStatus | undefined, now: Date): { text: string; late: boolean } | null {
  if (!target || !/^\d{4}-\d{2}-\d{2}$/.test(target)) return null;
  const [y, m, d] = target.split('-').map(Number) as [number, number, number];
  const day = new Date(y, m - 1, d);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  const text = diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : day.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(y !== now.getFullYear() ? { year: 'numeric' } : {}) });
  return { text, late: diff < 0 && status !== 'completed' && status !== 'canceled' };
}

/** Linear's project health, in its order, with the words shown for each. */
export const PROJECT_HEALTHS: readonly { id: ProjectHealth; name: string }[] = [
  { id: 'on_track', name: 'On track' },
  { id: 'at_risk', name: 'At risk' },
  { id: 'off_track', name: 'Off track' },
];
export const healthName = (h: ProjectHealth) => PROJECT_HEALTHS.find((x) => x.id === h)?.name ?? 'On track';

/** A week: an In progress project whose last update is older than this (or that has none) is due one, as Linear's reminders. */
export const UPDATE_EVERY_MS = 7 * 24 * 3_600_000;

/** Whether an update is due: only for work In progress, a week after the last (or with none yet). */
export function updateDue(project: Pick<ProjectInfo, 'status' | 'updates'>, now: number): boolean {
  if (project.status !== 'started') return false;
  const last = project.updates?.at(-1);
  return !last || now - last.at > UPDATE_EVERY_MS;
}

/** The latest update, if any. */
export const latestUpdate = (project: Pick<ProjectInfo, 'updates'>): ProjectUpdate | undefined => project.updates?.at(-1);

/** Linear's project priorities, most pressing first. */
export const PROJECT_PRIORITIES: readonly { id: ProjectPriority; name: string }[] = [
  { id: 'urgent', name: 'Urgent' },
  { id: 'high', name: 'High' },
  { id: 'medium', name: 'Medium' },
  { id: 'low', name: 'Low' },
];
export const priorityName = (p: ProjectPriority | undefined) => PROJECT_PRIORITIES.find((x) => x.id === p)?.name ?? 'No priority';

/** A day (YYYY-MM-DD) as a local Date at midnight, or null. */
export function dayOf(text: string | undefined): Date | null {
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const [y, m, d] = text.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
}

/** A milestone's day in words with whether it has passed unreached, as targetLine does for a project. */
export const milestoneLine = (m: { target?: string; done: boolean }, now: Date) => targetLine(m.target, m.done ? 'completed' : 'started', now);


/** What Home shows of the space the window is in: its name, one line on its goal when it has one, and what it holds. */
export interface SpaceOnHome { id: string; name: string; /** Its Tasks list, where it has one. */ list?: string; line: string; late: boolean; things: { id: string; app: string; ref: string; label: string }[]; threads: { id: string; title: string; line: string }[]; links: { id: string; title: string; url: string; host: string }[] }
/**
 * A space for Home (docs/design/spaces.md): the things it holds in the order they were added, its threads newest
 * first, and its links. The line says where its goal stands ("In progress · due Jan 12 · late") and is empty for a
 * space with no status and no day: a space need not have a goal.
 */
export function spaceOnHome(project: ProjectInfo, conversations: readonly ConversationInfo[], now: Date): SpaceOnHome {
  const due = targetLine(project.target, project.status, now);
  const line = [project.status ? statusName(project.status) : '', due ? `due ${due.text === 'Today' || due.text === 'Tomorrow' ? due.text.toLowerCase() : due.text}` : '', due?.late ? 'late' : ''].filter(Boolean).join(' · ');
  const host = (url: string) => { try { return new URL(url).host.replace(/^www\./, ''); } catch { return ''; } };
  return {
    id: project.id, name: project.name, ...(project.list ? { list: project.list } : {}), line, late: due?.late ?? false,
    things: (project.items ?? []).map((i) => ({ ...i })),
    threads: projectThreads(project, conversations).map((t) => ({ id: t.id, title: t.info?.title.trim() || 'New chat', line: threadLine(t.info, now.getTime()) })),
    links: (project.links ?? []).map((l) => ({ ...l, host: host(l.url) })),
  };
}

/** Where a thing kept in a space is in the workspace, from the reference that opens it: null for what is no file there. */
export function pathOfRef(ref: string): string | null {
  try {
    const r = JSON.parse(ref) as { app?: string; path?: string; workbook?: string; sheet?: string };
    if (r.app === 'sheets' && r.workbook) return `sheets/${r.workbook}/${r.sheet ?? 'Sheet 1'}.csv`;
    const folder = r.app ? pageFolderOf(r.app) : undefined;
    return folder && r.path ? `${folder}/${r.path}` : null;
  } catch { return null; }
}

/**
 * Whether a calendar is a space's: they have the same name, or one name begins with the other ("Kestrel P2" and
 * "Kestrel P2 build"). One word alone is too little to go by ("Home" is not "Home renovation").
 */
export function calendarOf(calendar: string, space: string): boolean {
  const [a, b] = [calendar, space].map((n) => n.trim().toLowerCase().split(/\s+/).filter(Boolean)).sort((x, y) => x.length - y.length) as [string[], string[]];
  return a.length > 0 && a.every((word, i) => word === b[i]) && (a.length === b.length || a.length > 1);
}

/** Told when an event is made from words in a message or a note: the space on screen holds it. */
export const EVENT_MADE = 'mobius:event-made';
export const EVENT_GONE = 'mobius:event-gone';
export const eventTarget = (e: Pick<CalendarEvent, 'id' | 'start'>) => ({ app: 'calendar', date: e.start.slice(0, 10), event: e.id }) as const;

/** Something ahead in a space: an event, a task's day, a milestone's, or the day the whole of it is due. */
export interface ComingUp { key: string; app: 'calendar' | 'tasks'; name: string; text: string; at: Date; /** Its hour counts, not its day alone. */ timed: boolean; target: HubTarget }

/** What is coming up in a space, soonest first: only what is its own, and not what is due today (that needs you). */
export function comingUp(project: ProjectInfo, tasks: readonly TaskItem[], events: readonly CalendarEvent[], now: Date): ComingUp[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const out: ComingUp[] = [];
  const seen = new Set<string>();
  const kept = new Set((project.items ?? []).filter((i) => i.app === 'calendar').map((i) => { try { return (JSON.parse(i.ref) as { event?: string }).event; } catch { return undefined; } }));
  for (const e of [...events].sort((a, b) => localDate(a.start).getTime() - localDate(b.start).getTime())) {
    const at = localDate(e.start);
    // A repeating event is one thing ahead: its next time.
    if (!(calendarOf(e.calendar, project.name) || kept.has(e.id)) || seen.has(e.id) || (e.allDay ? at < today : at < now)) continue;
    seen.add(e.id);
    out.push({ key: `event:${e.id}`, app: 'calendar', name: e.title || 'Event', text: e.location || 'Calendar', at, timed: !e.allDay, target: { app: 'calendar', date: e.start.slice(0, 10), event: e.id } });
  }
  const list = project.list;
  if (list) {
    for (const t of tasks) {
      const at = t.done ? null : dayOf(t.due ?? undefined);
      if (at && at > today) out.push({ key: `task:${t.line}`, app: 'tasks', name: t.text, text: list, at, timed: false, target: { app: 'tasks', list, task: t.text } });
    }
    for (const m of project.milestones ?? []) {
      const at = m.done ? null : dayOf(m.target);
      if (at && at >= today) out.push({ key: `milestone:${m.id}`, app: 'tasks', name: m.name, text: 'Milestone', at, timed: false, target: { app: 'tasks', list } });
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}
