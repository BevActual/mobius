import { useEffect, useState, type ReactNode } from 'react';
import type { CalendarEvent, ProjectInfo } from '@mobius/shared';
import { calendarColor, hiddenCalendars, onCalendarColors, CALENDAR_ACCOUNTS_EVENT } from '../../common/time/calendar-view';
import { dayLabel, timeLabel, weekdayLabel } from '../../common/time/dates';
import type { Located } from '../../common/time/tasks-view';
import { TICK } from './TaskCard';
import type { TasksState } from './useTasks';
import { comingDays, dayPlan, eventsLeft, undated, type Coming } from './tasks-day';

/**
 * Today with the Desk on (docs/design/tasks.md): the day's tasks between its events, and beside them the days to come
 * and the tasks with no day. The rows are the page's own.
 */

/** The time, told again each minute, so what has passed leaves the page. */
export function useMinute(on: boolean): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!on) return undefined;
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, [on]);
  return now;
}

/** Today's events from the calendars that are shown, and those calendars' names for their colors. */
export function useEventsToday(on: boolean, today: string): { events: CalendarEvent[]; calendars: string[] } {
  const [got, setGot] = useState<{ events: CalendarEvent[]; calendars: string[] }>({ events: [], calendars: [] });
  useEffect(() => {
    const api = window.mobius.calendar;
    if (!on || !api) return undefined;
    let live = true;
    let asked = 0;
    const read = () => {
      const mine = ++asked;
      void Promise.all([api.events(today, today), api.calendars()]).then(([events, names]) => {
        if (live && mine === asked && Array.isArray(events)) setGot({ events, calendars: Array.isArray(names) ? names : [] });
      }).catch(() => undefined);
    };
    read();
    const off = [api.onChanged(read), onCalendarColors(read)];
    window.addEventListener('focus', read);
    window.addEventListener(CALENDAR_ACCOUNTS_EVENT, read);
    return () => { live = false; off.forEach((stop) => stop()); window.removeEventListener('focus', read); window.removeEventListener(CALENDAR_ACCOUNTS_EVENT, read); };
  }, [on, today]);
  const hidden = hiddenCalendars();
  return { events: got.events.filter((e) => !hidden.has(e.calendar)), calendars: got.calendars };
}

/** The spaces, for the days they are due. */
function useSpaces(): readonly ProjectInfo[] {
  const [spaces, setSpaces] = useState<readonly ProjectInfo[]>([]);
  useEffect(() => {
    const api = window.mobius.projects;
    if (!api) return undefined;
    let live = true;
    const read = () => void api.list().then((got) => { if (live && Array.isArray(got)) setSpaces(got); }).catch(() => undefined);
    read();
    const off = api.onChanged(read);
    return () => { live = false; off(); };
  }, []);
  return spaces;
}

/** Minutes from midnight in the computer's own clock. Between eight and eight nobody asks if it is morning, so AM and PM go. */
const said = (minutes: number, now: Date) => {
  const words = timeLabel(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, minutes));
  return minutes >= 8 * 60 && minutes < 20 * 60 ? words.replace(/\s?[AP]M$/i, '') : words;
};

export interface TodayRow { at: Located; subtasks: Located['task'][] }

/** The tasks of today, in the free times between its events. */
export function TasksToday({ rows, events, calendars, now, long, onEvent }: { rows: readonly TodayRow[]; events: readonly CalendarEvent[]; calendars: readonly string[]; now: Date; /** Draws a part's rows, of so many on the page. */ long: (part: readonly TodayRow[], onPage: number) => ReactNode; onEvent?: ((event: CalendarEvent) => void) | undefined }) {
  const { allDay, timed } = eventsLeft(events, now);
  const line = (event: CalendarEvent, when: string) => (
    <button key={`${event.id}:${event.start}`} type="button" className="day-event" style={{ ['--event' as string]: calendarColor(calendars, event.calendar) }} title="Open in Calendar" onClick={() => onEvent?.(event)}>
      <time>{when}</time><span>{event.title || 'Event'}</span>
    </button>
  );
  return (
    <>
      {allDay.map((e) => line(e, 'All day'))}
      {dayPlan(rows, timed, now, (r) => r.at.task).map((part, i) => {
        if (part.kind === 'event') return line(part.event, said(part.from, now));
        const { from, to } = part;
        const name = from !== null && to !== null ? `${said(from, now)} to ${said(to, now)}` : to !== null ? `Before ${said(to, now)}` : from !== null ? `After ${said(from, now)}` : '';
        const between = from !== null && to !== null;
        return (
          <section key={`gap ${i}`} className="day-part" aria-label={between ? `${name}, free` : name || 'Today'}>
            {name && <h2 className="day-part-name" data-free={part.rows.length === 0 || undefined}>{name}{between && <span> free</span>}</h2>}
            {part.rows.length > 0 && <ul className="task-items" role="list" aria-label={name ? `To do ${name.charAt(0).toLowerCase()}${name.slice(1)}` : 'To do'}>{long(part.rows, rows.length)}</ul>}
          </section>
        );
      })}
    </>
  );
}

/** How many tasks with no day are named at the side. */
const NAMED = 5;

/** Beside today: the days to come, and the tasks with no day. Choosing one opens its details; a heading opens the whole list. */
export function TasksNext({ tasks, now }: { tasks: TasksState; now: Date }) {
  const spaces = useSpaces();
  const { days, more } = comingDays(tasks.all, spaces, now);
  const free = undated(tasks.all, now);
  if (!tasks.loaded || (days.length === 0 && free.length === 0)) return null;
  const pickedNow = ({ list, task }: Located) => tasks.picked?.list === list && tasks.picked.task.line === task.line;
  const name = (at: Located) => (
    <button key={`${at.list}:${at.task.line}:${at.task.text}`} type="button" className="next-task" aria-pressed={pickedNow(at)} title={`${at.task.text}, in ${at.list}`} onClick={() => tasks.pick(pickedNow(at) ? null : { list: at.list, text: at.task.text })}>{at.task.text}</button>
  );
  const item = (c: Coming) => c.kind === 'task' ? name(c.at)
    : <button key={`due ${c.space}`} type="button" className="next-task next-due" disabled={!c.list || !tasks.lists.some((l) => l.name === c.list)} onClick={() => tasks.setView({ kind: 'list', name: c.list! })}>{c.space} is due</button>;
  const label = (day: string) => {
    const [y, m, d] = day.split('-').map(Number);
    const date = new Date(y!, m! - 1, d!);
    const away = Math.round((date.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
    return away < 7 ? weekdayLabel(date) : dayLabel(date, { now, year: away > 300 });
  };
  return (
    <aside className="tasks-next" aria-label="After today">
      {days.length > 0 && (
        <section aria-label="Next">
          <h2><button type="button" title="Everything after today" onClick={() => tasks.setView({ kind: 'smart', id: 'scheduled' })}>Next</button></h2>
          <dl>{days.map((d) => <div key={d.day}><dt><time dateTime={d.day}>{label(d.day)}</time></dt><dd>{d.items.map(item)}</dd></div>)}</dl>
          {more > 0 && <button type="button" className="next-more" onClick={() => tasks.setView({ kind: 'smart', id: 'scheduled' })}>{more} more</button>}
        </section>
      )}
      {free.length > 0 && (
        <section aria-label="No date">
          <h2><button type="button" title="Everything that can be done any time" onClick={() => tasks.setView({ kind: 'smart', id: 'all' })}>No date<span> {free.length}</span></button></h2>
          <div className="next-free">{free.slice(0, NAMED).map((at) => <div key={`${at.list}:${at.task.line}:${at.task.text}`}><button type="button" role="checkbox" aria-checked={false} aria-label={at.task.text} title="Mark done" className="task-check" onClick={() => void tasks.complete(at.list, at.task)}>{TICK}</button>{name(at)}</div>)}</div>
        </section>
      )}
    </aside>
  );
}

