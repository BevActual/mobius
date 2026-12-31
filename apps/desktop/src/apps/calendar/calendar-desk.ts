import type { CalendarEvent } from '@mobius/shared';
import { addDays, clock, isoDay, isoTime, localDate, sameDay } from '../../common/time/calendar-view';

/**
 * What Calendar works out for its days with the Desk on (docs/design/calendar.md, With the Desk on): how wide each day
 * is, the free time of today in words, and which row an all-day event keeps across the days it runs over.
 */

/**
 * How wide each day is beside the others: today by far the widest, the days gone narrow, a weekend to come a little
 * narrower. Days without today among them are all the same. `small` is a window with little to share out.
 */
export function dayShares(days: readonly Date[], now: Date, small = false): number[] {
  if (days.length < 2) return days.map(() => 1);
  // Two days are the small window's Day: the one asked for, and the next one beside it.
  if (days.length === 2) return [1.7, 1];
  const today = days.findIndex((d) => sameDay(d, now));
  if (today < 0) return days.map(() => 1);
  return days.map((d, i) => (i === today ? (small ? 2 : 2.35) : i < today ? (small ? 0.7 : 0.6) : [0, 6].includes(d.getDay()) ? 0.8 : 1));
}

/** "an hour", "2 hours", "45 minutes", "an hour and a half", "2 hours 15 minutes". */
export function lengthWords(minutes: number): string {
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  if (h === 0) return `${m} minutes`;
  const hours = h === 1 ? 'an hour' : `${h} hours`;
  if (m === 0) return hours;
  if (m === 30) return h === 1 ? 'an hour and a half' : `${h} and a half hours`;
  return `${h === 1 ? '1 hour' : hours} ${m} minutes`;
}

/** Free time shorter than this is only the way from one thing to the next, and is not said. */
export const LEAST_FREE = 45;

export interface FreeTime {
  /** Beside today's date: when the rest of the day is free, or null when there is nothing true and useful to say. */
  after: string | null;
  /** Between two things of today: where it is, in minutes from midnight, and its words. */
  gaps: { from: number; to: number; text: string }[];
}

/** Today's free time in words, from what has a time on it. What is over is not told, and nothing before the first thing. */
export function freeTime(events: readonly Pick<CalendarEvent, 'start' | 'end' | 'allDay'>[], now: Date): FreeTime {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const next = addDays(new Date(midnight), 1).getTime();
  const at = (now.getTime() - midnight) / 60_000;
  const busy = events.filter((e) => !e.allDay)
    .map((e) => ({ s: Math.max(midnight, localDate(e.start).getTime()), f: Math.min(next, localDate(e.end).getTime()) }))
    .filter(({ s, f }) => f > s && f > midnight && s < next)
    .map(({ s, f }) => ({ s: (s - midnight) / 60_000, f: (f - midnight) / 60_000 }))
    .sort((a, b) => a.s - b.s);
  const said = (minutes: number) => clock(isoTime(new Date(midnight + minutes * 60_000)));
  // A day off or a trip takes the day with no hours of its own: then nothing here says the day is free.
  if (busy.length === 0) return { after: events.length === 0 ? 'Nothing planned' : null, gaps: [] };
  const gaps: FreeTime['gaps'] = [];
  let until = busy[0]!.f;
  for (const { s, f } of busy) {
    const from = Math.max(until, at);
    if (s - from >= LEAST_FREE) gaps.push({ from, to: s, text: from > until ? `Free until ${said(s)}` : `Free for ${lengthWords(s - from)}` });
    until = Math.max(until, f);
  }
  // "Free from 11 PM" helps no one: the day is as good as over.
  const after = until <= at ? 'Free for the rest of the day' : until <= 22 * 60 ? `Free from ${said(until)}` : null;
  return { after, gaps };
}

/** A day's all-day row, from the top: an event, or null where one that runs over other days leaves this day's place empty. */
export type Lane<E> = E | null;

/**
 * The all-day events of each day in rows, so one that runs over several days keeps the same row on all of them and is
 * drawn as one bar. The longest are placed first.
 */
export function allDayLanes<E extends { id: string; start: string; end: string }>(lists: readonly (readonly E[])[]): Lane<E>[][] {
  const key = (e: E) => `${e.id} ${e.start}`;
  const spans = new Map<string, { event: E; from: number; to: number }>();
  lists.forEach((list, day) => list.forEach((event) => {
    const had = spans.get(key(event));
    if (had) had.to = day; else spans.set(key(event), { event, from: day, to: day });
  }));
  const lanes: Lane<E>[][] = lists.map(() => []);
  const order = [...spans.values()].sort((a, b) => (b.to - b.from) - (a.to - a.from) || a.from - b.from);
  for (const { event, from, to } of order) {
    let lane = 0;
    while (lanes.slice(from, to + 1).some((d) => d[lane] !== undefined && d[lane] !== null)) lane += 1;
    for (let d = from; d <= to; d += 1) {
      while (lanes[d]!.length < lane) lanes[d]!.push(null);
      lanes[d]![lane] = event;
    }
  }
  return lanes;
}

/** The days a small window's Day shows: the one asked for and the next, so what comes after tonight is in sight. */
export const dayAndNext = (day: Date): Date[] => [localDate(isoDay(day)), localDate(isoDay(addDays(day, 1)))];
