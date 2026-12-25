import { createPortal } from 'react-dom';
import type { CalendarEvent } from '@mobius/shared';
import { formatWith } from '../../common/time/dates';
import { clock, daysFor, eventsOn, isoDay, rangeLabel, type CalendarMode } from '../../common/time/calendar-view';
import './calendar-print.css';

/** One event as a printed line: its time (or "All day"), title and place. */
function line(e: CalendarEvent, day: Date): { time: string; title: string; where: string } {
  const startsToday = e.start.slice(0, 10) === isoDay(day);
  return { time: e.allDay ? 'All day' : startsToday ? clock(e.start) : `…${clock(e.end)}`, title: e.title || 'Untitled', where: e.location.split('\n')[0] ?? '' };
}

/**
 * The calendar on paper, as Outlook and Google print it: a month as a grid of days with their events, any other view
 * as a list of its days with what is on each (days with nothing left out). Shown only while printing.
 */
export function CalendarPrint({ mode, anchor, events, colors }: { mode: CalendarMode; anchor: Date; events: readonly CalendarEvent[]; colors: (calendar: string) => string }) {
  const days = daysFor(mode, anchor);
  const title = rangeLabel(mode, anchor);
  if (mode === 'month') {
    const weeks: Date[][] = [];
    const cols = days.length % 7 === 0 ? 7 : 5;
    for (let i = 0; i < days.length; i += cols) weeks.push(days.slice(i, i + cols));
    return createPortal(
      <div className="calendar-print" data-mode="month" aria-hidden="true">
        <h1>{title}</h1>
        <table>
          <thead><tr>{weeks[0]!.map((d) => <th key={isoDay(d)}>{formatWith(d, { weekday: 'short' })}</th>)}</tr></thead>
          <tbody>{weeks.map((w) => (
            <tr key={isoDay(w[0]!)}>{w.map((d) => (
              <td key={isoDay(d)} data-other={d.getMonth() !== anchor.getMonth() || undefined}>
                <span className="calendar-print-date">{d.getDate()}</span>
                {eventsOn(events, d).map((e) => { const l = line(e, d); return <span key={`${e.id}${e.occurrence ?? ''}`} className="calendar-print-event" style={{ borderColor: colors(e.calendar) }}>{e.allDay ? '' : `${l.time} `}{l.title}</span>; })}
              </td>
            ))}</tr>
          ))}</tbody>
        </table>
      </div>,
      document.body,
    );
  }
  const busy = days.map((d) => ({ d, on: eventsOn(events, d) })).filter((x) => x.on.length > 0 || mode === 'day' || mode === 'week');
  return createPortal(
    <div className="calendar-print" data-mode="list" aria-hidden="true">
      <h1>{title}</h1>
      {busy.map(({ d, on }) => (
        <section key={isoDay(d)}>
          <h2>{formatWith(d, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
          {on.length === 0 ? <p className="calendar-print-none">Nothing on</p> : (
            <ul>{on.map((e) => { const l = line(e, d); return (
              <li key={`${e.id}${e.occurrence ?? ''}`} style={{ borderColor: colors(e.calendar) }}><span className="calendar-print-time">{l.time}</span><span>{l.title}{l.where && <span className="calendar-print-where"> · {l.where}</span>}</span></li>
            ); })}</ul>
          )}
        </section>
      ))}
      {busy.length === 0 && <p className="calendar-print-none">Nothing on in this time.</p>}
    </div>,
    document.body,
  );
}
