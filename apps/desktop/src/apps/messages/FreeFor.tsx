/**
 * A chat message that asks for your time: its words are underlined, and pressing them shows whether you are free, in the
 * day itself, with a reply ready. The reply goes in the box for you to send; nothing is sent from here.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isNotesFailure, type CalendarEvent } from '@mobius/shared';
import { calendarColor, clock, eventsOn, isoDay, localDate, sameDay } from '../../common/time/calendar-view';
import { DaySlice } from '../../common/time/DaySlice';
import { daysSaid, taskSaid } from '../../common/time/days-said';
import { formatWith } from '../../common/time/dates';
import { roomFor, saidAsks, type SaidAsk } from '../../common/time/said-asks';
import { AnchoredPopover, Button } from '../../ui';
import '../mail/mail-times.css';

export interface PickedAsk { ask: SaidAsk; who: string; where: () => DOMRect }

/** A deadline picked in a message ("by Tuesday"): the task it makes, for TaskOffer to show at the words. */
export interface PickedTask { words: string; due: string; where: () => DOMRect }

/** The message a piece of text is in, for the times and deadlines in it: who wrote it, when, all its words, and what opens a picked one. */
export const Asked = createContext<{ who: string; sent: number; text: string; onPick: (p: PickedAsk) => void; onTask?: (p: PickedTask) => void } | null>(null);

/** How old a message may be and still be asking. */
const FRESH = 3 * 86_400_000;

/** The task `day` is the deadline of: the line of the message it stands in, without the day where that ends it. */
export function taskAt(whole: string, words: string, due: string, sent: Date): PickedTask['words'] {
  const line = whole.split(/\r?\n/).find((l) => l.includes(words)) ?? whole;
  const got = taskSaid(line, sent)[0];
  return got && (got.due === due || got.due === null) ? got.text : line.replace(/\s+/g, ' ').trim();
}

/** Words of a message, what they ask of your time and the deadlines still to come underlined. `draw` puts the rest on the page. */
export function AskedText({ text, draw }: { text: string; draw: (text: string) => ReactNode }) {
  const from = useContext(Asked);
  const asks = useMemo(() => (from && Date.now() - from.sent < FRESH ? saidAsks(text, new Date(from.sent)) : []), [text, from]);
  const days = useMemo(() => (from?.onTask ? daysSaid(text, new Date(from.sent)).filter((d) => d.due >= isoDay(new Date()) && !asks.some((a) => d.from < a.to && d.to > a.from)) : []), [text, from, asks]);
  if (!from || asks.length + days.length === 0) return <>{draw(text)}</>;
  const marks = [
    ...asks.map((ask) => ({ from: ask.from, to: ask.to, title: 'See if you are free', pick: (where: () => DOMRect) => from.onPick({ ask, who: from.who, where }) })),
    ...days.map((d) => ({ from: d.from, to: d.to, title: 'Make a task', pick: (where: () => DOMRect) => from.onTask!({ words: taskAt(from.text, text.slice(d.from, d.to), d.due, new Date(from.sent)), due: d.due, where }) })),
  ].sort((a, b) => a.from - b.from);
  let at = 0;
  return (
    <>
      {marks.map((mark) => {
        const before = text.slice(at, mark.from);
        at = mark.to;
        return <span key={mark.from}>{before && draw(before)}<button type="button" className="mail-time" title={mark.title} onClick={(e) => { const el = e.currentTarget; mark.pick(() => el.getBoundingClientRect()); }}>{text.slice(mark.from, mark.to)}</button></span>;
      })}
      {at < text.length && draw(text.slice(at))}
    </>
  );
}

export function FreeFor({ picked, onReply, onClose }: { picked: PickedAsk; onReply: (text: string) => void; onClose: () => void }) {
  const { ask, who, where } = picked;
  const api = window.mobius.calendar;
  const day = localDate(ask.day);
  const first = who.trim().split(/\s+/)[0] || who;
  const [events, setEvents] = useState<CalendarEvent[] | null>(null);
  const [calendars, setCalendars] = useState<string[]>([]);
  const [added, setAdded] = useState<CalendarEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    if (!api) { setEvents([]); return; }
    void Promise.all([api.events(ask.day, ask.day), api.sources()]).then(([list, from]) => {
      if (!live.current) return;
      if (isNotesFailure(list)) setProblem(list.message);
      setEvents(isNotesFailure(list) ? null : eventsOn(list, day));
      if (!isNotesFailure(from)) setCalendars(from.filter((c) => !c.readOnly).map((c) => c.name));
    }).catch(() => { if (live.current) setProblem('Your calendar could not be read.'); });
  }, [ask.day]); // eslint-disable-line react-hooks/exhaustive-deps
  const room = useMemo(() => (events ? roomFor(ask, events) : null), [ask, events]);
  const today = sameDay(day, new Date());
  const dayWords = today ? 'today' : isoDay(new Date(Date.now() + 86_400_000)) === ask.day ? 'tomorrow' : formatWith(day, { weekday: 'long' });
  const at = room?.start ? clock(room.start) : '';
  const asked = clock(`${ask.day}T${String(Math.floor(ask.open / 60)).padStart(2, '0')}:${String(ask.open % 60).padStart(2, '0')}`);
  const heading = !room ? '' : !room.start ? `${dayWords[0]!.toUpperCase()}${dayWords.slice(1)} is full` : room.clash ? `Free at ${at} instead` : `You’re free at ${at}`;
  const line = !room ? '' : room.clash ? `${room.clash.title} is on ${ask.exact ? `at ${asked}` : 'then'}` : `${formatWith(day, { weekday: 'long', month: 'long', day: 'numeric' })}${room.after ? `, after ${room.after.title}` : ''}`;
  const reply = !room ? '' : !room.start ? `I’m full ${dayWords}. Could we do another day?` : room.clash ? `I can’t do ${asked}. How about ${at}?` : `${at} works for me.`;
  const mine: CalendarEvent | null = added ?? (room?.start ? { id: 'new', calendar: calendars[0] ?? 'Calendar', title: `Time with ${first}`, start: room.start, end: room.end!, allDay: false, location: '', notes: '', repeats: false } : null);
  const add = async () => {
    if (!api || !mine || busy) return;
    setBusy(true);
    setProblem(null);
    const made = await api.add(mine.calendar, { title: mine.title, start: mine.start, end: mine.end }).catch(() => null);
    if (!live.current) return;
    setBusy(false);
    if (!made || isNotesFailure(made)) setProblem(made ? made.message : 'The event could not be added.');
    else setAdded(made);
  };
  const undo = async () => {
    if (!api || !added) return;
    const done = await api.remove(added.calendar, added.id).catch(() => null);
    if (!live.current) return;
    if (!done || isNotesFailure(done)) setProblem('The event could not be taken out.');
    else setAdded(null);
  };
  return (
    <AnchoredPopover label={`Time for ${who}`} where={where} onClose={onClose} className="mail-glance free-for">
      {room && <div className="free-for-head" role="status"><b>{heading}</b><span>{line}</span></div>}
      {room && mine && <DaySlice day={day} mine={mine} others={(events ?? []).filter((e) => e.id !== added?.id && !e.allDay)} color={(e) => calendarColor(calendars, e.calendar)} />}
      {problem && <p className="mail-glance-problem" role="alert">{problem}</p>}
      {room && (
        <div className="mail-glance-acts">
          <Button kind="primary" title="Puts this in the message box, for you to send" onClick={() => { onReply(reply); onClose(); }}>Reply “{reply.length > 28 ? `${reply.slice(0, reply.indexOf('. ') + 1) || `${reply.slice(0, 26)}…`}` : reply.replace(/\.$/, '')}”</Button>
          {mine && (added ? <Button onClick={() => void undo()}>Undo</Button> : <Button disabled={busy} onClick={() => void add()} title="Add it to Calendar">Hold it</Button>)}
        </div>
      )}
    </AnchoredPopover>
  );
}
