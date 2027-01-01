import type { CalendarDraft } from '@mobius/shared';
import { clock, localDate, repeatLabel } from '../../common/time/calendar-view';
import { formatWith } from '../../common/time/dates';
import { type Said } from '../../common/time/said-event';
import { Menu } from '../../ui';

/** What a said event is as the calendar takes it. */
export const draftOf = (said: Said): CalendarDraft => ({ title: said.title, start: said.start, end: said.end, ...(said.location ? { location: said.location } : {}), ...(said.repeat ? { repeat: said.repeat } : {}) });

/** "Fri 13 Nov, 13:00–14:00", or "Fri 13 Nov, all day", for the quick add's preview. */
function whenSaid(p: { start: string; end: string; allDay: boolean }): string {
  const say = (iso: string) => formatWith(localDate(iso), { weekday: 'short', day: 'numeric', month: 'short' });
  const [day, last] = [say(p.start), say(p.end)];
  if (p.allDay) return day === last ? `${day}, all day` : `${day} – ${last}`;
  return `${day}, ${clock(p.start)}–${day === last || p.end.endsWith('T00:00') ? '' : `${last}, `}${clock(p.end)}`;
}

/** What a sentence was understood as: its name, when, how it repeats, where, and the calendar it goes in, which can be chosen. */
export function SaidEvent({ said, into, choices, onInto }: { said: Said; into: string; choices: readonly string[]; onInto: (calendar: string) => void }) {
  return <>
    <b>{said.title}</b><span className="cal-pill" data-kind="when">{whenSaid(said)}</span>
    {said.repeat && <span className="cal-pill" data-kind="repeat">{repeatLabel(said.repeat)}</span>}
    {said.location && <span className="cal-pill" data-kind="place">{said.location}</span>}
    {choices.length > 1
      ? <Menu label="Calendar" entries={choices.map((c) => ({ label: c, checked: c === into, run: () => onInto(c) }))}
          trigger={<button type="button" className="cal-pill" data-kind="calendar" aria-label={`Calendar: ${into}`} title="Choose the calendar">{into}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 4.75 6 7.25l2.5-2.5" /></svg></button>} />
      : <span className="cal-pill" data-kind="calendar">{into}</span>}
  </>;
}
