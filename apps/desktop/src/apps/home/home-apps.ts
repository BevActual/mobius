import type { CalendarEvent } from '@mobius/shared';
import { localDate } from '../../common/time/calendar-view';

/** What is left of today on the calendar: events not yet over, soonest first, all-day ones first. */
export function restOfToday(events: readonly CalendarEvent[], now: Date): CalendarEvent[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const end = start + 86_400_000;
  return events
    .filter((e) => {
      const s = localDate(e.start).getTime();
      // All-day events end on their last day, included.
      const f = e.allDay ? localDate(e.end).getTime() + 86_400_000 : localDate(e.end).getTime();
      return s < end && f > now.getTime() && f > start;
    })
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || localDate(a.start).getTime() - localDate(b.start).getTime());
}
