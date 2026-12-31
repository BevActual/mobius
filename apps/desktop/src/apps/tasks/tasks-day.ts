import type { CalendarEvent, ProjectInfo, TaskItem } from '@mobius/shared';
import { isoDay, planDay, smartView, upcomingDay, type Located } from '../../common/time/tasks-view';
import { localDate } from '../../common/time/calendar-view';

/**
 * Today as a day (docs/design/tasks.md, Today with the Desk): its tasks between its events, and what comes after. This
 * is only the order they are shown in: no task's day or time is changed, and nothing says how long a task takes.
 */

/** Under this many minutes, the time between two events is no room for a task and is not shown as free. */
const ROOM = 30;
/** How many minutes of free time are taken to hold one more task. A guess for the order alone, never shown. */
const EACH = 30;
const DAY = 24 * 60;

/** A stretch of the day with no event: from null is from now, to null is the rest of the day. */
export interface Gap<R> { kind: 'gap'; from: number | null; to: number | null; rows: R[] }
export interface DayEvent { kind: 'event'; event: CalendarEvent; from: number; to: number }
export type DayPart<R> = Gap<R> | DayEvent;

const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

/** Today's events that have not ended: the ones all day long, and the rest with their minutes from midnight. */
export function eventsLeft(events: readonly CalendarEvent[], now: Date): { allDay: CalendarEvent[]; timed: DayEvent[] } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const at = (text: string) => Math.round((localDate(text).getTime() - start.getTime()) / 60_000);
  const minute = now.getHours() * 60 + now.getMinutes();
  const allDay: CalendarEvent[] = [];
  const timed: DayEvent[] = [];
  for (const event of events) {
    const from = at(event.start);
    const to = at(event.end);
    if (from >= DAY || to < 0) continue;
    // One that goes on through the whole day leaves the day as it is, as an all-day one does.
    if (event.allDay || (from <= 0 && to >= DAY)) { if (event.allDay || to > minute) allDay.push(event); } else if (Math.max(from, to - 1) >= minute) timed.push({ kind: 'event', event, from: Math.max(0, from), to: Math.min(DAY, to) });
  }
  return { allDay, timed: timed.sort((a, b) => a.from - b.from || a.to - b.to) };
}

/**
 * The rows of Today between its events. A task with a time today goes in the free time that has it (before the event it
 * falls in); the others follow in their own order, as many as each free time holds, and the rest at the end.
 */
export function dayPlan<R>(rows: readonly R[], events: readonly DayEvent[], now: Date, taskOf: (row: R) => TaskItem): DayPart<R>[] {
  const today = isoDay(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const parts: DayPart<R>[] = [];
  let free = minute;
  for (const e of events) {
    if (e.from > free) parts.push({ kind: 'gap', from: free === minute ? null : free, to: e.from, rows: [] });
    parts.push(e);
    free = Math.max(free, e.to);
  }
  parts.push({ kind: 'gap', from: events.length > 0 ? free : null, to: null, rows: [] });
  const gaps = parts.filter((p): p is Gap<R> => p.kind === 'gap');
  const last = gaps[gaps.length - 1]!;
  const timed: { row: R; at: number }[] = [];
  const others: R[] = [];
  for (const row of rows) {
    const t = taskOf(row);
    if (t.time && t.due === today) timed.push({ row, at: minutesOf(t.time) }); else others.push(row);
  }
  for (const { row, at } of timed.sort((a, b) => a.at - b.at)) ([...gaps].reverse().find((g) => (g.from ?? 0) <= at) ?? gaps[0]!).rows.push(row);
  for (const gap of gaps) {
    const holds = gap === last ? others.length : Math.floor((gap.to! - (gap.from ?? minute)) / EACH) - gap.rows.length;
    if (holds > 0) gap.rows.push(...others.splice(0, holds));
  }
  // Free time is worth saying between events; before the first and after the last it is only where tasks are.
  return parts.filter((p) => p.kind === 'event' || p.rows.length > 0 || (p.from !== null && p.to !== null && p.to - p.from >= ROOM));
}

/** How far down the days to come go at the side: the rest is in Upcoming. */
const COMING = 9;
/** One thing on a day to come: a task, or the day a space is due. */
export type Coming = { kind: 'task'; at: Located } | { kind: 'due'; space: string; list: string | null };

/** The days after today that have something on them, the nearest first, and how many more there are after those. */
export function comingDays(lists: Record<string, TaskItem[]>, spaces: readonly ProjectInfo[], now: Date, most = COMING): { days: { day: string; items: Coming[] }[]; more: number } {
  const today = isoDay(now);
  const all: { day: string; item: Coming }[] = [
    ...spaces.filter((p) => (p.target ?? '') > today && p.status !== 'completed' && p.status !== 'canceled').map((p) => ({ day: p.target!, item: { kind: 'due' as const, space: p.name, list: p.list ?? null } })),
    ...smartView('scheduled', lists, now).filter((r) => r.task.parent == null).map((at) => ({ day: upcomingDay(at.task, today)!, item: { kind: 'task' as const, at } })),
  ].sort((a, b) => a.day.localeCompare(b.day));
  const days: { day: string; items: Coming[] }[] = [];
  for (const { day, item } of all.slice(0, most)) {
    const same = days[days.length - 1];
    if (same?.day === day) same.items.push(item); else days.push({ day, items: [item] });
  }
  return { days, more: Math.max(0, all.length - most) };
}

/** The open tasks that could be done any time: no day planned, no deadline, not put off, not waiting for another. */
export const undated = (lists: Record<string, TaskItem[]>, now: Date): Located[] =>
  smartView('all', lists, now).filter(({ task }) => task.parent == null && planDay(task) === null && task.due === null);

/** What was ticked off today, across every list. */
export const doneToday = (lists: Record<string, TaskItem[]>, now: Date): Located[] =>
  smartView('completed', lists, now).filter(({ task }) => task.doneOn === isoDay(now));
