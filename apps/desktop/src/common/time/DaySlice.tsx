import { useLayoutEffect, useRef } from 'react';
import type { CalendarEvent } from '@mobius/shared';
import { clock, hourLabel, localDate, placeDay } from './calendar-view';
import { arrive } from '../basics/arrive';
import './day-slice.css';

const PX = 0.8; // A minute's height: an hour is 48px.

/** The part of a day an event stands in, an hour either side, with what else is on: enough to see it fits. */
export function DaySlice({ day, mine, others, color, ready = true, arriving = false }: { day: Date; mine: CalendarEvent; others: readonly CalendarEvent[]; color: (e: CalendarEvent) => string; /** The day has been read. */ ready?: boolean; /** Mobius has just made the event: it is seen arriving. */ arriving?: boolean }) {
  const own = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (arriving && own.current) arrive([own.current], 'down'); }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const at = (iso: string) => (localDate(iso).getTime() - day.getTime()) / 60_000;
  const top = Math.max(0, Math.floor(at(mine.start) / 60) - 1), bottom = Math.min(24, Math.max(top + 3, Math.ceil(at(mine.end) / 60) + 1));
  const shown = placeDay([...others.filter((e) => at(e.start) < bottom * 60 && at(e.end) > top * 60), mine], day);
  return (
    <div className="day-slice" style={{ height: (bottom - top) * 60 * PX }}>
      {Array.from({ length: bottom - top + 1 }, (_, i) => <div key={i} className="day-slice-hour" style={{ top: i * 60 * PX }}><span>{hourLabel((top + i) % 24)}</span></div>)}
      <div className="day-slice-events">
        {ready && shown.map((p) => {
          const from = Math.max(p.top, top * 60), to = Math.min(p.top + p.height, bottom * 60);
          return (
            <div key={p.event.id} ref={p.event.id === mine.id ? own : undefined} className="day-slice-event" data-new={p.event.id === mine.id || undefined} title={`${p.event.title}, ${clock(p.event.start)} to ${clock(p.event.end)}`}
              style={{ top: (from - top * 60) * PX, height: (to - from) * PX - 2, lineHeight: `${Math.min(18, (to - from) * PX - 2)}px`, left: `${(p.column / p.columns) * 100}%`, width: `calc(${100 / p.columns}% - 2px)`, ['--event' as string]: color(p.event) }}>{p.event.title}</div>
          );
        })}
      </div>
    </div>
  );
}
