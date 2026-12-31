import type { ProjectMilestone, TaskHeading, TaskItem } from '@mobius/shared';
import { daysApart, daysOf, dayPlus } from '../../common/time/task-days';

/** What Tasks' timeline shows and where (docs/design/tasks.md, The timeline); TasksTimeline.tsx draws it. */
export const ROW_H = 36;
export const HEAD_H = 40;
/** The months and the day numbers above the rows, with the gap under them. */
export const TOP_H = 54;
/** The days seen at once in a window with room for them: three weeks. */
export const DAYS_SEEN = 21;
/** How far from today the timeline goes, however far off a day in the list is. */
const REACH = 366;

export type TimelineRow =
  | { kind: 'milestones'; y: number }
  | { kind: 'heading'; text: string; y: number }
  | { kind: 'task'; task: TaskItem; sub: boolean; y: number };

/** The Monday of a day's week. */
export const mondayOf = (day: string): string => dayPlus(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));

/**
 * The rows, from the top: milestones when any has a day, the list's own order under its own headings, then the open
 * tasks with no day. A done task stays through the week it ended in. A subtask has a row when it has a day.
 * `y` is a row's middle.
 */
export function timelineRows(shown: readonly TaskItem[], headings: readonly TaskHeading[], milestones: readonly ProjectMilestone[], today: string): { rows: TimelineRow[]; height: number } {
  const monday = mondayOf(today);
  const kept = shown.filter((t) => { const d = daysOf(t); return t.done ? d !== null && d.end >= monday : d !== null || t.parent == null; });
  const dated = kept.filter((t) => daysOf(t) !== null);
  const rows: TimelineRow[] = [];
  let y = TOP_H;
  const head = (row: { kind: 'milestones' } | { kind: 'heading'; text: string }) => { rows.push({ ...row, y: y + HEAD_H / 2 }); y += HEAD_H; };
  const task = (t: TaskItem) => { rows.push({ kind: 'task', task: t, sub: t.parent != null, y: y + ROW_H / 2 }); y += ROW_H; };
  if (milestones.some((m) => m.target)) head({ kind: 'milestones' });
  dated.filter((t) => t.heading == null).forEach(task);
  for (const h of headings) {
    head({ kind: 'heading', text: h.text });
    dated.filter((t) => t.heading === h.line).forEach(task);
  }
  const none = kept.filter((t) => daysOf(t) === null);
  if (none.length > 0) { head({ kind: 'heading', text: 'No day yet' }); none.forEach(task); }
  return { rows, height: y };
}

/** The days drawn: whole weeks from the first day in use to a week past the last, never fewer than are seen at once. */
export function timelineSpan(tasks: readonly TaskItem[], milestones: readonly ProjectMilestone[], today: string): { from: string; count: number } {
  const monday = mondayOf(today);
  const near = (day: string) => Math.abs(daysApart(today, day)) <= REACH;
  const days = [...tasks.flatMap((t) => { const d = daysOf(t); return d ? [d.start, d.end] : []; }), ...milestones.flatMap((m) => (m.target ? [m.target] : []))].filter(near).sort();
  const from = days[0] && days[0] < monday ? mondayOf(days[0]) : monday;
  const last = days.at(-1);
  const seen = daysApart(from, monday) + DAYS_SEEN;
  const need = last ? daysApart(from, last) + 8 : 0;
  return { from, count: Math.max(seen, Math.ceil(need / 7) * 7) };
}

/** The line from the end of one bar to the top (or the foot, when it is higher up) of the one that waits for it. */
export function waitLine(x1: number, y1: number, x2: number, y2: number): string {
  const down = y2 >= y1 ? 1 : -1;
  const edge = y2 - down * 10;
  const tip = `M${x2 - 3.5} ${edge - down * 4}L${x2} ${edge}L${x2 + 3.5} ${edge - down * 4}`;
  if (x2 >= x1 + 8) return `M${x1} ${y1}H${x2 - 6}Q${x2} ${y1} ${x2} ${y1 + down * 6}V${edge}${tip}`;
  // It starts before the other ends: out, between the two rows, and back.
  const between = y2 - down * 18;
  return `M${x1} ${y1}H${x1 + 8}V${between}H${x2}V${edge}${tip}`;
}

/** A bar's days in words: "Dec 28 to 29", "Dec 31 to Jan 2", "Dec 26". */
export function spanWords(start: string, end: string): string {
  const at = (day: string) => new Date(`${day}T12:00:00`);
  const full = (day: string) => at(day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return start === end ? full(start) : `${full(start)} to ${start.slice(0, 7) === end.slice(0, 7) ? at(end).getDate() : full(end)}`;
}
