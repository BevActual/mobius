import { isoDay } from '../../common/time/calendar-view';
import { taskId } from '../../common/between/goes-with';
import { marksOf, type TaskMark } from '../../common/time/task-days';
import type { CalendarEvent } from '@mobius/shared';
import type { DueTask } from './useCalendar';

/**
 * Tasks on Calendar's days (docs/design/calendar.md, "Tasks on their days"): a task is on the day it is planned for and
 * on its deadline, never on the days between, which are the timeline's in Tasks.
 */

/** A task on one of its days. `other` is its other day, when it has one; `from` is the task as Calendar holds it. */
export interface DayTask extends DueTask { end: 'due' | 'planned'; other: string | null; from: DueTask }

const words = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Is an event the time set aside for a task: it goes with the task, or has the same words. */
export const sameThing = ({ list, task }: DueTask, event: Pick<CalendarEvent, 'title' | 'with'>): boolean =>
  (event.with ?? []).some((w) => w.kind === 'task' && w.id === taskId(list, task.text)) || words(event.title) === words(task.text);

interface Known { at: number; item: DueTask; marks: TaskMark[] }
/** The tasks by day, by their words and by what an event names them by. */
interface Index { days: Map<string, Known[]>; said: Map<string, Known[]>; ids: Map<string, Known[]> }
const indexes = new WeakMap<readonly DueTask[], Index>();
const put = (map: Map<string, Known[]>, key: string, known: Known) => { const had = map.get(key); if (had) had.push(known); else map.set(key, [known]); };
/**
 * Made once for a list of tasks: every event drawn asks which task it is, and every day which tasks are on it. Looking
 * through all the tasks each time held the window for seconds with a few thousand of them.
 */
function indexOf(tasks: readonly DueTask[]): Index {
  const had = indexes.get(tasks);
  if (had) return had;
  const made: Index = { days: new Map(), said: new Map(), ids: new Map() };
  tasks.forEach((item, at) => {
    const known = { at, item, marks: marksOf(item.task) };
    for (const m of known.marks) put(made.days, m.day, known);
    put(made.said, words(item.task.text), known);
    put(made.ids, taskId(item.list, item.task.text), known);
  });
  indexes.set(tasks, made);
  return made;
}

/** The first task that is the same thing as an event and has one of its days from `first` to `last`. */
export function taskOn(tasks: readonly DueTask[], event: Pick<CalendarEvent, 'title' | 'with'>, first: string, last: string): DueTask | undefined {
  if (tasks.length === 0) return undefined;
  const { said, ids } = indexOf(tasks);
  const same = [...(said.get(words(event.title)) ?? []), ...(event.with ?? []).flatMap((w) => (w.kind === 'task' ? ids.get(w.id) ?? [] : []))];
  return same.filter(({ marks }) => marks.some((m) => m.day >= first && m.day <= last)).sort((a, b) => a.at - b.at)[0]?.item;
}

/**
 * The tasks on a day: those due first (by time), then those planned for it; done ones last. A task planned for a day
 * with an event of its own there is drawn by that event, which says it is also a task.
 */
export function tasksOn(tasks: readonly DueTask[], day: Date, events: readonly Pick<CalendarEvent, 'title' | 'with'>[] = []): DayTask[] {
  const on = isoDay(day);
  return (indexOf(tasks).days.get(on) ?? []).flatMap(({ item, marks }): DayTask[] => {
    const here = marks.find((m) => m.day === on)!;
    if (here.kind === 'planned' && events.some((e) => sameThing(item, e))) return [];
    return [{ ...item, end: here.kind, other: marks.find((m) => m !== here)?.day ?? null, from: item }];
  }).sort((a, b) => Number(a.task.done) - Number(b.task.done) || Number(a.end === 'planned') - Number(b.end === 'planned') || (a.end === 'due' ? (a.task.time ?? '').localeCompare(b.task.time ?? '') : 0));
}
