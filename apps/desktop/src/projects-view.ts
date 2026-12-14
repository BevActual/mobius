import type { ConversationInfo, ProjectHealth, ProjectInfo, ProjectMilestone, ProjectPriority, ProjectStatus, ProjectUpdate, TaskList } from '@mobius/shared';
import { relativeTime } from './relative-time';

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

/**
 * The Projects panel's groups: one "Projects" group while no project has a status; else, as Linear's projects list,
 * a group per status in work order (In progress, Planned, Paused, Backlog, then Completed and Canceled), with
 * projects without one under "No status" after the open ones. Empty groups are left out.
 */
export function groupByStatus<T extends Pick<ProjectInfo, 'status'>>(projects: readonly T[]): { title: string; projects: T[] }[] {
  if (!projects.some((p) => p.status)) return [{ title: 'Projects', projects: [...projects] }];
  const order: (ProjectStatus | undefined)[] = ['started', 'planned', 'paused', 'backlog', undefined, 'completed', 'canceled'];
  return order.map((st) => ({ title: statusName(st), projects: projects.filter((p) => p.status === st) })).filter((g) => g.projects.length > 0);
}

/** Linear's project health, in its order, with the words shown for each. */
export const PROJECT_HEALTHS: readonly { id: ProjectHealth; name: string }[] = [
  { id: 'on_track', name: 'On track' },
  { id: 'at_risk', name: 'At risk' },
  { id: 'off_track', name: 'Off track' },
];
export const healthName = (h: ProjectHealth) => PROJECT_HEALTHS.find((x) => x.id === h)?.name ?? 'On track';

/** Where a project stands at one moment: what an update keeps, and what the next one is compared with. */
export interface ProjectStanding { status?: ProjectStatus | undefined; target?: string | undefined; done?: number | undefined; total?: number | undefined }

/**
 * What changed between two moments, as Linear's progress report on an update: the status, the target day, and the
 * progress when it moved by more than 2 points. Nothing for the first update.
 */
export function changesSince(before: ProjectStanding | undefined, after: ProjectStanding, now: Date): string[] {
  if (!before) return [];
  const out: string[] = [];
  if ((before.status ?? '') !== (after.status ?? '')) out.push(`Status: ${statusName(before.status)} → ${statusName(after.status)}`);
  if ((before.target ?? '') !== (after.target ?? '')) {
    const day = (t: string | undefined) => targetLine(t, 'completed', now)?.text;
    const was = day(before.target), is = day(after.target);
    out.push(was && is ? `Target day: ${was} → ${is}` : is ? `Target day set to ${is}` : 'Target day removed');
  }
  const share = (s: ProjectStanding) => (s.total ? Math.round(((s.done ?? 0) / s.total) * 100) : null);
  const was = share(before), is = share(after);
  if (is !== null && Math.abs(is - (was ?? 0)) > 2) out.push(`Progress: ${was ?? 0}% → ${is}%${after.done !== undefined && after.total ? ` (${after.done} of ${after.total} done)` : ''}`);
  return out;
}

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

/**
 * What Mobius is asked for a drafted update, as Linear's "Write with agent": where the project stands, what changed
 * since the last update, its threads and what side threads reported, and the last update itself.
 */
export function draftAsk(project: ProjectInfo, facts: { changes: string[]; threads: string[]; reports: string[]; progress: string | null; target: string | null }): string {
  const last = latestUpdate(project);
  const lines = [
    `Write a short project update for "${project.name}", as a project lead posts on Linear: what moved, what is at risk, and what comes next.`,
    'Start with one line saying its health: On track, At risk or Off track. Then the update itself, in a few short sentences or bullets, plain and specific. Reply with only that.',
    '',
    `Status: ${statusName(project.status)}.`,
  ];
  if (facts.target) lines.push(`Target day: ${facts.target}.`);
  if (facts.progress) lines.push(`Progress: ${facts.progress}.`);
  if (facts.changes.length > 0) lines.push(`Since the last update: ${facts.changes.join('; ')}.`);
  if (facts.threads.length > 0) lines.push(`Its threads: ${facts.threads.join('; ')}.`);
  if (facts.reports.length > 0) lines.push(`What side threads reported: ${facts.reports.join(' | ')}`);
  if (last) lines.push('', `The last update (${healthName(last.health)}): ${last.text}`);
  return lines.join('\n');
}

/** A drafted update split into its health (from its first line, when it says one) and its words. */
export function parseDraft(text: string): { health: ProjectHealth | null; text: string } {
  const lines = text.trim().split(/\r?\n/);
  const first = (lines[0] ?? '').replace(/[*_#>`]/g, '').replace(/^health\s*:\s*/i, '').trim().toLowerCase().replace(/[.:!]+$/, '');
  const found = PROJECT_HEALTHS.find((h) => first === h.name.toLowerCase());
  return found ? { health: found.id, text: lines.slice(1).join('\n').trim() } : { health: null, text: text.trim() };
}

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
const DAY_MS = 86_400_000;
const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY_MS);

/** A milestone's day in words with whether it has passed unreached, as targetLine does for a project. */
export const milestoneLine = (m: { target?: string; done: boolean }, now: Date) => targetLine(m.target, m.done ? 'completed' : 'started', now);

/** One project's bar on the timeline: where it starts and ends, in days from the timeline's first day. */
export interface TimelineBar { id: string; name: string; status?: ProjectStatus; from: number; to: number; open: boolean; late: boolean; marks: { name: string; at: number; done: boolean }[] }
/** The timeline across projects, as Linear's and Asana's: the span shown (whole months), each dated project's bar, and the projects with no days. */
export interface Timeline { first: Date; days: number; today: number; months: { label: string; at: number; days: number }[]; bars: TimelineBar[]; undated: ProjectInfo[] }

/**
 * Lays out the timeline. A project with a start and a target spans them; with only one of them it is a day long there
 * (open on the other side); milestones with days are marks on its row. The span covers every day shown plus today,
 * from the first of its first month to the end of its last, at least three months.
 */
export function timelineOf(projects: readonly ProjectInfo[], now: Date): Timeline {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dated = projects.filter((p) => dayOf(p.start) || dayOf(p.target));
  const every: Date[] = [today];
  for (const p of dated) {
    for (const d of [dayOf(p.start), dayOf(p.target), ...(p.milestones ?? []).map((m) => dayOf(m.target))]) if (d) every.push(d);
  }
  // A week either side, so a bar open on one side still shows a week's length.
  const low = new Date(Math.min(...every.map((d) => d.getTime())) - 7 * DAY_MS);
  const high = new Date(Math.max(...every.map((d) => d.getTime())) + 7 * DAY_MS);
  const first = new Date(low.getFullYear(), low.getMonth(), 1);
  let end = new Date(high.getFullYear(), high.getMonth() + 1, 1);
  if ((end.getFullYear() - first.getFullYear()) * 12 + end.getMonth() - first.getMonth() < 3) end = new Date(first.getFullYear(), first.getMonth() + 3, 1);
  const months: Timeline['months'] = [];
  for (let m = new Date(first); m < end; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
    const next = new Date(m.getFullYear(), m.getMonth() + 1, 1);
    months.push({ label: m.toLocaleDateString('en-US', { month: 'short', ...(m.getMonth() === 0 || months.length === 0 ? { year: 'numeric' } : {}) }), at: daysBetween(first, m), days: daysBetween(m, next) });
  }
  const order: (ProjectStatus | undefined)[] = ['started', 'planned', 'paused', 'backlog', undefined, 'completed', 'canceled'];
  const bars = dated.map((p): TimelineBar => {
    const s = dayOf(p.start), t = dayOf(p.target);
    // Open on one side (only a start, or only a target): a week long, dashed, toward the missing day.
    const from = s ? daysBetween(first, s) : daysBetween(first, t!) - 6;
    const to = t ? daysBetween(first, t) + 1 : daysBetween(first, s!) + 7;
    const done = p.status === 'completed' || p.status === 'canceled';
    return {
      id: p.id, name: p.name, ...(p.status ? { status: p.status } : {}), from: Math.min(from, to - 1), to: Math.max(to, from + 1), open: !s || !t,
      late: !!t && t < today && !done,
      marks: (p.milestones ?? []).flatMap((m) => { const d = dayOf(m.target); return d ? [{ name: m.name, at: daysBetween(first, d), done: m.done }] : []; }),
    };
  }).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.from - b.from || a.name.localeCompare(b.name));
  return { first, days: daysBetween(first, end), today: daysBetween(first, today), months, bars, undated: projects.filter((p) => !dated.includes(p)) };
}

const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Each milestone's tasks, from the project's list: the tasks (subtasks too) under the heading named as the milestone,
 * as Linear counts a milestone's issues. Milestones with no such heading are left out.
 */
export function milestoneTasks(milestones: readonly ProjectMilestone[], list: TaskList | null): Map<string, { done: number; total: number }> {
  const out = new Map<string, { done: number; total: number }>();
  if (!list?.headings?.length) return out;
  for (const m of milestones) {
    const h = list.headings.find((x) => sameName(x.text, m.name));
    if (!h) continue;
    const under = list.tasks.filter((t) => t.heading === h.line);
    out.set(m.id, { done: under.filter((t) => t.done).length, total: under.length });
  }
  return out;
}

/** The list's headings that are not milestones yet, in the list's order, each name once. */
export function headingsToAdd(milestones: readonly ProjectMilestone[], list: TaskList | null): string[] {
  const out: string[] = [];
  for (const h of list?.headings ?? []) {
    const name = h.text.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (name && !milestones.some((m) => sameName(m.name, name)) && !out.some((x) => sameName(x, name))) out.push(name);
  }
  return out;
}

/** What Home shows of the space the window is in: its name, one line on its goal when it has one, and what it holds. */
export interface SpaceOnHome { id: string; name: string; line: string; late: boolean; things: { id: string; app: string; ref: string; label: string }[]; threads: { id: string; title: string; line: string }[]; links: { id: string; title: string; url: string; host: string }[] }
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
    id: project.id, name: project.name, line, late: due?.late ?? false,
    things: (project.items ?? []).map((i) => ({ ...i })),
    threads: projectThreads(project, conversations).map((t) => ({ id: t.id, title: t.info?.title.trim() || 'New chat', line: threadLine(t.info, now.getTime()) })),
    links: (project.links ?? []).map((l) => ({ ...l, host: host(l.url) })),
  };
}
