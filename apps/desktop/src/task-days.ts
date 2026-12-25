import type { TaskChange, TaskItem } from '@mobius/shared';
import { SOMEDAY } from './apps/tasks/tasks-view';

/**
 * Which days a task is on, by the one set of rules that Tasks' timeline and Calendar share (docs/design/tasks.md, The
 * timeline): When is the day it is planned for, Deadline the day it is due, and Someday is not a day.
 */
export interface TaskDays {
  /** The first and last day it covers (YYYY-MM-DD); the same day when it has only one. */
  start: string;
  end: string;
  planned: string | null;
  due: string | null;
  /** Planned for after its deadline: there is no span from one to the other, and each stands on its own day. */
  tooLate: boolean;
}

export function daysOf(task: Pick<TaskItem, 'when' | 'due'>): TaskDays | null {
  const planned = task.when && task.when !== SOMEDAY ? task.when : null;
  const due = task.due || null;
  if (!planned && !due) return null;
  const tooLate = planned !== null && due !== null && planned > due;
  const [start, end] = tooLate ? [due, planned] : [planned ?? due!, due ?? planned!];
  return { start: start!, end: end!, planned, due, tooLate };
}

export interface TaskMark { day: string; kind: 'planned' | 'due' }
/** The days a calendar shows a task on, earliest first: its When and its Deadline, or the deadline alone when both are one day. */
export function marksOf(task: Pick<TaskItem, 'when' | 'due'>): TaskMark[] {
  const d = daysOf(task);
  if (!d) return [];
  const marks: TaskMark[] = [];
  if (d.planned && d.planned !== d.due) marks.push({ day: d.planned, kind: 'planned' });
  if (d.due) marks.push({ day: d.due, kind: 'due' });
  return marks.sort((a, b) => a.day.localeCompare(b.day));
}

const DAY_MS = 86_400_000;
const atNoon = (day: string) => Date.parse(`${day}T12:00:00Z`);
/** The day `n` days after `day`, whatever the clocks do in between. */
export const dayPlus = (day: string, n: number): string => new Date(atNoon(day) + n * DAY_MS).toISOString().slice(0, 10);
/** How many days `to` is after `from`; negative when it is before. */
export const daysApart = (from: string, to: string): number => Math.round((atNoon(to) - atNoon(from)) / DAY_MS);

/** The change that moves a task `n` days, both its days by as much; what it doesn't have stays unset. */
export function movedBy(task: Pick<TaskItem, 'when' | 'due'>, n: number): Pick<TaskChange, 'when' | 'due'> {
  const d = daysOf(task);
  return { ...(d?.planned ? { when: dayPlus(d.planned, n) } : {}), ...(d?.due ? { due: dayPlus(d.due, n) } : {}) };
}

/**
 * The tasks that would start too early once `moved` ends later, and how many days later each must go to start the day
 * after the last thing it waits for. Only those that must move do; each keeps its length, and what waits for them in
 * turn follows. A task with no day moves nothing itself but passes the wait on. Nothing when `moved` ends no later.
 */
export function pushedBy(tasks: readonly TaskItem[], moved: TaskItem, to: Pick<TaskItem, 'when' | 'due'>): { task: TaskItem; by: number }[] {
  const before = daysOf(moved);
  const after = daysOf(to);
  if (!after || (before && after.end <= before.end)) return [];
  const by = new Map<TaskItem, number>();
  // The day each task that was looked at now ends; a wait may be reached by two ways, and the later one counts.
  const ends = new Map<TaskItem, string>([[moved, after.end]]);
  const queue: TaskItem[] = [moved];
  // Tasks can't wait for each other in a ring, but a list edited by hand could say so.
  for (let steps = tasks.length * tasks.length + 1; queue.length > 0 && steps > 0; steps -= 1) {
    const first = queue.shift()!;
    const end = ends.get(first)!;
    for (const t of tasks) {
      if (t === moved || t.done || !t.after?.includes(first.text)) continue;
      const own = daysOf(t);
      if (!own) {
        if (end > (ends.get(t) ?? '')) { ends.set(t, end); queue.push(t); }
        continue;
      }
      const need = daysApart(own.start, end) + 1;
      if (need <= (by.get(t) ?? 0)) continue;
      by.set(t, need);
      ends.set(t, dayPlus(own.end, need));
      queue.push(t);
    }
  }
  return tasks.filter((t) => by.has(t)).map((task) => ({ task, by: by.get(task)! }));
}
