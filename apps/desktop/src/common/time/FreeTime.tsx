import { useEffect, useMemo, useRef, useState } from 'react';
import { isNotesFailure, type CalendarEvent } from '@mobius/shared';
import { addDays, calendarColor, clock, eventsOn, isoDay, localDate, sameDay } from './calendar-view';
import { DaySlice } from './DaySlice';
import { formatWith } from './dates';
import { roomFor, type SaidAsk } from './said-asks';
import { Button } from '../../ui';
import './free-time.css';

/** What is done with the reply: it is never sent from here. */
export interface FreeReply { verb: string; title: string; go: (text: string) => void; /** The longest its button says whole, where there is more room than in a message's card. */ most?: number }

/**
 * Whether you are free at a time someone asked for, in the day itself, with a reply ready. Your calendar decides, never a
 * model. In a chat message in Messages (FreeFor.tsx), and under the floating Mobius's field for words selected in another
 * program (FloatFree.tsx).
 */
export function FreeTime({ ask, who, reply: put, named = false, onShow }: { ask: SaidAsk; /** Who asks, when that is known. */ who?: string | undefined; reply: FreeReply; /** The reply names the day, as more than one was asked about. */ named?: boolean; /** Shows the event added in Calendar. */ onShow?: ((e: CalendarEvent) => void) | undefined }) {
  const api = window.mobius.calendar;
  const day = localDate(ask.day);
  const first = who?.trim().split(/\s+/)[0] || who;
  // The calendar a month either side of a day, so another time asked about with it is there at once. Nothing in it at all:
  // then it can't be said that the person is free.
  const [read, setRead] = useState<{ about: string; list: readonly CalendarEvent[] } | null>(null);
  const near = read && Math.abs(localDate(read.about).getTime() - day.getTime()) < 25 * 86_400_000 ? read.list : null;
  const events = useMemo(() => near && eventsOn(near, localDate(ask.day)), [near, ask.day]), unused = near?.length === 0;
  const [calendars, setCalendars] = useState<string[]>([]);
  const [held, setHeld] = useState<{ ask: SaidAsk; event: CalendarEvent } | null>(null);
  const added = held?.ask === ask ? held.event : null;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    if (near) return;
    if (!api) { setRead({ about: ask.day, list: [] }); return; }
    void Promise.all([api.events(isoDay(addDays(day, -30)), isoDay(addDays(day, 30))), api.sources()]).then(([list, from]) => {
      if (!live.current) return;
      if (isNotesFailure(list)) setProblem(list.message);
      else setRead({ about: ask.day, list });
      if (!isNotesFailure(from)) setCalendars(from.filter((c) => !c.readOnly).map((c) => c.name));
    }).catch(() => { if (live.current) setProblem('Your calendar could not be read.'); });
  }, [ask.day]); // eslint-disable-line react-hooks/exhaustive-deps
  const room = useMemo(() => (events ? roomFor(ask, events) : null), [ask, events]);
  const today = sameDay(day, new Date());
  const dayWords = today ? 'today' : isoDay(addDays(new Date(), 1)) === ask.day ? 'tomorrow' : formatWith(day, { weekday: 'long' });
  const dayStart = `${dayWords[0]!.toUpperCase()}${dayWords.slice(1)}`;
  const at = room?.start ? clock(room.start) : '';
  const asked = clock(`${ask.day}T${String(Math.floor(ask.open / 60)).padStart(2, '0')}:${String(ask.open % 60).padStart(2, '0')}`);
  const heading = !room ? '' : unused ? 'Your calendar is empty' : !room.start ? `${dayStart} is full` : room.clash ? `Free at ${at} instead` : `You’re free at ${at}`;
  const whole = (events ?? []).filter((e) => e.allDay).map((e) => e.title);
  const date = formatWith(day, { weekday: 'long', month: 'long', day: 'numeric' });
  const line = !room ? '' : `${unused ? `${date}, ${asked}: nothing in it to go by` : room.clash ? `${date}: ${room.clash.title} is on ${ask.exact ? `at ${asked}` : 'then'}` : `${date}${added ? `, in ${added.calendar} now` : room.after ? `, after ${room.after.title}` : ''}`}${whole.length ? `. All day: ${whole.join(', ')}` : ''}`;
  const on = named ? `${dayStart} at ` : '';
  const reply = !room ? '' : !room.start ? `I’m full ${today || dayWords === 'tomorrow' ? dayWords : `on ${dayWords}`}. Could we do another day?` : room.clash ? `I can’t do ${asked}${named ? ` ${dayWords}` : ''}. How about ${at}?` : `${on}${at} works for me.`;
  const mine: CalendarEvent | null = added ?? (room?.start ? { id: 'new', calendar: calendars[0] ?? 'Calendar', title: first ? `Time with ${first}` : 'Meeting', start: room.start, end: room.end!, allDay: false, location: '', notes: '', repeats: false } : null);
  const add = async () => {
    if (!api || !mine || busy) return;
    setBusy(true);
    setProblem(null);
    const made = await api.add(mine.calendar, { title: mine.title, start: mine.start, end: mine.end }).catch(() => null);
    if (!live.current) return;
    setBusy(false);
    if (!made || isNotesFailure(made)) setProblem(made ? made.message : 'The event could not be added.');
    else setHeld({ ask, event: made });
  };
  const undo = async () => {
    if (!api || !added) return;
    const done = await api.remove(added.calendar, added.id).catch(() => null);
    if (!live.current) return;
    if (!done || isNotesFailure(done)) setProblem('The event could not be taken out.');
    else setHeld(null);
  };
  return (
    <>
      {room && <div className="free-for-head" role="status"><b>{heading}</b><span>{line}</span></div>}
      {room && mine && <DaySlice day={day} mine={mine} others={(events ?? []).filter((e) => e.id !== added?.id && !e.allDay)} color={(e) => calendarColor(calendars, e.calendar)} />}
      {problem && <p className="free-for-problem" role="alert">{problem}</p>}
      {room && (
        <div className="free-for-acts">
          <Button kind="primary" title={put.title} onClick={() => put.go(reply)}>{put.verb} “{reply.length > (put.most ?? 28) ? `${reply.slice(0, reply.indexOf('. ') + 1) || `${reply.slice(0, 26)}…`}` : reply.replace(/\.$/, '')}”</Button>
          {mine && (added ? <Button onClick={() => void undo()}>Undo</Button> : <Button disabled={busy} onClick={() => void add()} title="Add it to Calendar">Hold it</Button>)}
          {added && onShow && <Button onClick={() => onShow(added)}>Show in Calendar</Button>}
        </div>
      )}
    </>
  );
}
