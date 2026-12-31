import { isoDay } from '../../common/time/calendar-view';
import { taskId } from '../../common/between/goes-with';
import { marksOf } from '../../common/time/task-days';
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

/**
 * The tasks on a day: those due first (by time), then those planned for it; done ones last. A task planned for a day
 * with an event of its own there is drawn by that event, which says it is also a task.
 */
export function tasksOn(tasks: readonly DueTask[], day: Date, events: readonly Pick<CalendarEvent, 'title' | 'with'>[] = []): DayTask[] {
  const on = isoDay(day);
  return tasks.flatMap((item): DayTask[] => {
    const marks = marksOf(item.task);
    const here = marks.find((m) => m.day === on);
    if (!here || (here.kind === 'planned' && events.some((e) => sameThing(item, e)))) return [];
    return [{ ...item, end: here.kind, other: marks.find((m) => m !== here)?.day ?? null, from: item }];
  }).sort((a, b) => Number(a.task.done) - Number(b.task.done) || Number(a.end === 'planned') - Number(b.end === 'planned') || (a.end === 'due' ? (a.task.time ?? '').localeCompare(b.task.time ?? '') : 0));
}
