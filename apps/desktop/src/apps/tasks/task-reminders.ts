import type { TaskItem } from '@mobius/shared';
import { timeWords } from '../../common/time/tasks-view';

/** How late after its time a reminder still comes (the tasks are looked at every 30 seconds), as calendar-alerts. */
export const REMINDER_LATE_MS = 2 * 60_000;

/** A task's reminder: an open task with a day and a time, at that moment, as Apple Reminders reminds. */
export interface TaskReminder { list: string; task: TaskItem; key: string; at: number }

const atOf = (t: TaskItem): number => (t.due && t.time ? new Date(`${t.due}T${t.time}:00`).getTime() : NaN);

/** The reminder that has come: its time reached in the last two minutes, not given already; the earliest first. */
export function reminderDue(lists: Readonly<Record<string, readonly TaskItem[]>>, now: Date, given: ReadonlySet<string>): TaskReminder | null {
  const at = now.getTime();
  let best: TaskReminder | null = null;
  for (const [list, tasks] of Object.entries(lists)) {
    for (const task of tasks) {
      if (task.done) continue;
      const when = atOf(task);
      if (!Number.isFinite(when) || at < when || at >= when + REMINDER_LATE_MS) continue;
      const key = `${list}\n${task.text}\n${task.due}T${task.time}`;
      if (given.has(key)) continue;
      if (!best || when < best.at || (when === best.at && task.text.localeCompare(best.task.text) < 0)) best = { list, task, key, at: when };
    }
  }
  return best;
}

/** What the pill and the system's notice say: the task, and its time and list. */
export function reminderSaid(r: TaskReminder): { title: string; body: string } {
  const title = r.task.text.trim() || 'A task';
  return { title, body: `Due ${r.task.time ? timeWords(r.task.time, new Date(r.at)) : 'now'} · ${r.list}` };
}
