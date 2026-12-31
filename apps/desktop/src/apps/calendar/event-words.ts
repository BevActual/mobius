/** When an event is, in words, for the card that opens when it is clicked (EventCard.tsx). */
import type { CalendarEvent } from '@mobius/shared';
import { addDays, clock, isoDay, localDate, sameDay } from '../../common/time/calendar-view';
import { formatWith } from '../../common/time/dates';

/** "45 min", "1 hr", "1 hr 30 min". */
export function lastsWords(minutes: number): string {
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  return [h > 0 ? `${h} hr` : '', m > 0 || h === 0 ? `${m} min` : ''].filter(Boolean).join(' ');
}

const dayWords = (d: Date, now: Date) => formatWith(d, { weekday: 'long', month: 'long', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });

/** The day, then the hours and how long: two lines, the first one the larger. */
export function eventWhen(e: Pick<CalendarEvent, 'start' | 'end' | 'allDay'>, now = new Date()): { day: string; hours: string } {
  const start = localDate(e.start);
  if (e.allDay) {
    // An all-day event's end is the day after its last.
    const last = addDays(localDate(e.end), -1);
    return last > start && !sameDay(last, start) ? { day: `${dayWords(start, now)} to ${dayWords(last, now)}`, hours: 'All day' } : { day: dayWords(start, now), hours: 'All day' };
  }
  const end = localDate(e.end);
  const until = sameDay(start, end) || isoDay(end) === isoDay(addDays(start, 1)) ? clock(e.end) : `${dayWords(end, now)}, ${clock(e.end)}`;
  return { day: dayWords(start, now), hours: `${clock(e.start)} to ${until} · ${lastsWords((end.getTime() - start.getTime()) / 60_000)}` };
}

/** "In 20 min" for what starts within twelve hours, "Now" while it is on, nothing otherwise. */
export function eventSoon(e: Pick<CalendarEvent, 'start' | 'end' | 'allDay'>, now = new Date()): string {
  if (e.allDay) return '';
  const ahead = Math.ceil((localDate(e.start).getTime() - now.getTime()) / 60_000);
  if (ahead > 0) return ahead <= 720 ? `In ${lastsWords(ahead >= 60 ? Math.round(ahead / 5) * 5 : ahead)}` : '';
  return localDate(e.end) > now ? 'Now' : '';
}
