import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { isNotesFailure, type CalendarEvent, type CalendarSource, type CalendarWith, type MailContent } from '@mobius/shared';
import { EVENT_GONE, EVENT_MADE } from '../../common/work/projects-view';
import { calendarColor, clock, eventsOn, isoDay, localDate } from '../../common/time/calendar-view';
import { DaySlice } from '../../common/time/DaySlice';
import { formatWith, longDateLabel } from '../../common/time/dates';
import { daysNamed, eventNameFor, eventNameFrom, type SaidTime } from '../../common/time/said-times';
import { askedBy, marksIn, type MailMark } from './mail-days';
import { meetingSaid, placeFor } from '../../common/time/said-places';
import { AnchoredPopover, Button, DateField, TimeField, TimeRange } from '../../ui';
import './mail-times.css';

/** A time in the open email that was picked, the text it stands in, and where its words are on screen now. */
export interface PickedTime { time: SaidTime; text: string; where: () => DOMRect }
type Pick = (picked: PickedTime) => void;
/** A deadline in the open email that was picked: what it asks for, and the day. */
export interface PickedDay { words: string; due: string; where: () => DOMRect }
type PickDay = (picked: PickedDay) => void;

const title = (t: SaidTime) => `${formatWith(localDate(t.start), { weekday: 'long', month: 'long', day: 'numeric' })}, ${clock(t.start)}: see your day`;
const markTitle = (m: MailMark) => ('time' in m ? title(m.time) : `${formatWith(localDate(m.day.due), { weekday: 'long', month: 'long', day: 'numeric' })}: make a task`);

/** Plain mail's words, its times and deadlines underlined; a time opens that day, a deadline offers a task. */
export function TimedText({ text, sent, onPick, onDay }: { text: string; sent: number; onPick: Pick; onDay: PickDay }) {
  const marks = useMemo(() => marksIn(text, new Date(sent)), [text, sent]);
  let at = 0;
  return (
    <pre className="mail-text">
      {marks.map((t) => {
        const before = text.slice(at, t.from);
        at = t.to;
        return <span key={t.from}>{before}<button type="button" className="mail-time" title={markTitle(t)} onClick={(e) => { const el = e.currentTarget; const where = () => el.getBoundingClientRect(); if ('time' in t) onPick({ time: t.time, text, where }); else onDay({ words: askedBy(text, t.day, new Date(sent)), due: t.day.due, where }); }}>{text.slice(t.from, t.to)}</button></span>;
      })}
      {text.slice(at)}
    </pre>
  );
}

const BLOCK = /^(?:address|article|blockquote|br|dd|div|dl|dt|h[1-6]|hr|li|ol|p|pre|table|tbody|td|th|tr|ul)$/i;
const SKIP = 'a, style, script, title, blockquote, .gmail_quote, .mobius-time';

/**
 * The same in an email's own HTML: `d` is its frame's page, which runs no script, so the window listens for it. A time
 * whose words are in several pieces ("<b>Thursday</b> at 10:00") is underlined in each.
 */
export function underlineTimes(d: Document, frame: HTMLIFrameElement, sent: number, onPick: Pick, onDay: PickDay): void {
  const pieces: { node: Text; from: number }[] = [];
  let text = '';
  const read = (el: Node) => {
    for (const n of el.childNodes) {
      if (n.nodeType === Node.TEXT_NODE) { pieces.push({ node: n as Text, from: text.length }); text += (n.nodeValue ?? '').replace(/\s/g, ' '); }
      else if (n.nodeType === Node.ELEMENT_NODE && !(n as Element).matches(SKIP)) {
        const block = BLOCK.test((n as Element).tagName);
        if (block) text += '\n';
        read(n);
        if (block) text += '\n';
      } else text += '\n\n';
    }
  };
  read(d.body);
  for (const mark of marksIn(text, new Date(sent)).reverse()) {
    const spans: HTMLElement[] = [];
    for (const { node, from } of [...pieces].reverse()) {
      const a = Math.max(0, mark.from - from), b = Math.min((node.nodeValue ?? '').length, mark.to - from);
      if (a >= b) continue;
      const span = d.createElement('span');
      span.className = 'mobius-time';
      span.style.cssText = 'cursor:pointer;background:linear-gradient(90deg,#5b8cff,#9b6bff) 0 100%/100% 1.5px no-repeat;padding-bottom:1px;border-radius:2px';
      span.title = markTitle(mark);
      const range = d.createRange();
      range.setStart(node, a);
      range.setEnd(node, b);
      range.surroundContents(span);
      spans.unshift(span);
    }
    const first = spans[0];
    if (!first) continue;
    const where = () => { const f = frame.getBoundingClientRect(), r = first.getBoundingClientRect(); return new DOMRect(f.left + r.left, f.top + r.top, r.width, r.height); };
    const pick = () => { if ('time' in mark) onPick({ time: mark.time, text, where }); else onDay({ words: askedBy(text, mark.day, new Date(sent)), due: mark.day.due, where }); };
    first.setAttribute('role', 'button');
    first.tabIndex = 0;
    first.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); pick(); } });
    spans.forEach((s) => s.addEventListener('click', pick));
  }
}

/** Whole days made an hour at nine of the first, or a time made its whole day. */
export const allDayOr = <T extends { start: string; end: string }>(time: T, whole: boolean): T => (whole ? { ...time, start: time.start.slice(0, 10), end: time.end.slice(0, 10) } : { ...time, start: `${time.start.slice(0, 10)}T09:00`, end: `${time.start.slice(0, 10)}T10:00` });

const lap = (e: CalendarEvent, t: { start: string; end: string }) => !e.allDay && e.start < t.end && e.end > t.start;

/** What a picked time's event is made with: from an email here, from a note in Notes. */
export interface TimeSource {
  /** The event's name to start with. */
  name: string;
  /** What the event goes with, which also tells that it is already there. */
  with: CalendarWith;
  notes: string;
  /** What it is about: an event at that time sharing one of these words is taken for the same one. */
  about: string;
  /** Someone to offer as a guest; `likely` when they would expect to be on it. */
  guest?: { name: string; email: string; likely: boolean };
}

/** The same for an open email: named after it, going with it, and who wrote it as a guest. */
export function timeInMail(content: MailContent, { time, text }: PickedTime): TimeSource {
  const { from } = content;
  const subject = content.subject || '(no subject)';
  return {
    name: eventNameFor(content.subject, from.name, meetingSaid(text, time.from, time.to)),
    with: { kind: 'mail', id: content.id, title: subject },
    notes: `From ${from.name || from.email}’s email “${subject}”`,
    about: eventNameFrom(content.subject, ''),
    ...(from.email.includes('@') && !NOBODY.test(from.email) ? { guest: { name: from.name, email: from.email, likely: (content.category ?? 'primary') === 'primary' } } : {}),
  };
}

/**
 * The first time still to come that an email names, to make an event of the whole email. One that names only a day, or
 * days ("January 4 to 6"), gives those, with no clock time in `start` and `end`; with none, no day is guessed.
 */
export function firstTime(content: MailContent, where: () => DOMRect, now: Date = new Date()): PickedTime {
  const { text } = content;
  const time = marksIn(text, new Date(content.dateMs), now).flatMap((m) => ('time' in m && new Date(m.time.start) > now ? [m.time] : []))[0];
  const days = time ? undefined : daysNamed(text, new Date(content.dateMs)).find((d) => d.last >= isoDay(now));
  return { time: time ?? (days ? { from: days.from, to: days.to, start: days.first, end: days.last } : { from: 0, to: 0, start: '', end: '' }), text, where };
}

/** Whole days: `start` and `end` are the first and the last, with no clock time. */
const wholeDays = (t: { start: string }): boolean => t.start.length === 10;

const two = (n: number) => String(n).padStart(2, '0');
const stamp = (d: Date) => `${isoDay(d)}T${two(d.getHours())}:${two(d.getMinutes())}`;
/** The same length at another time; an hour, at nine when only a day is given, when there was none. */
export function movedTo<T extends { start: string; end: string }>(time: T, to: Date): T {
  if (wholeDays(time)) {
    const more = Math.round((localDate(time.end).getTime() - localDate(time.start).getTime()) / 86_400_000);
    return { ...time, start: isoDay(to), end: isoDay(new Date(to.getFullYear(), to.getMonth(), to.getDate() + more)) };
  }
  const long = time.start ? new Date(time.end).getTime() - new Date(time.start).getTime() : 3_600_000;
  const start = !time.start && to.getHours() === 0 && to.getMinutes() === 0 ? new Date(to.getFullYear(), to.getMonth(), to.getDate(), 9) : to;
  return { ...time, start: stamp(start), end: stamp(new Date(start.getTime() + long)) };
}

const clockAt = (iso: string): number => { const d = localDate(iso); return d.getHours() * 60 + d.getMinutes(); };
/** It starts and is over at these minutes of its day; an end at or before the start is the next day's. */
export function between<T extends { start: string; end: string }>(time: T, from: number, to: number): T {
  const day = localDate(time.start), at = (m: number) => stamp(new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, m));
  return { ...time, start: at(from), end: at(to > from ? to : to + 1440) };
}

/** Addresses nobody reads: a booking's or a shop's, never a guest. */
const NOBODY = /^(?:no-?reply|do-?not-?reply|notifications?|mailer-daemon|bounces?)\b/i;

/** The day a time falls on, as it stands in Calendar, with the new event already in its place. Add keeps it there. */
export function TimeGlance({ picked, source, choose = false, onClose, onEvent }: { picked: PickedTime; /** Its day and time can be changed here: it was asked for from a menu, not picked in the words. */ choose?: boolean; source: TimeSource; onClose: () => void; onEvent?: ((e: CalendarEvent) => void) | undefined }) {
  const { text, where } = picked;
  // `start` is empty until a day is chosen, when the words name none.
  const [time, setTime] = useState(picked.time);
  const api = window.mobius.calendar;
  const day = localDate(time.start.slice(0, 10) || isoDay(new Date()));
  const whole = wholeDays(time), several = whole && time.end !== time.start;
  const [events, setEvents] = useState<CalendarEvent[] | null>(null);
  const [calendars, setCalendars] = useState<CalendarSource[]>([]);
  const [name, setName] = useState(source.name);
  const [place, setPlace] = useState(() => placeFor(text, time.from, time.to));
  // Who wrote is offered as a guest, unless it is the person themselves or an address nobody reads. `guest` is null until
  // the box is touched: ticked for a calendar kept here, where nothing is sent, and not for an account's, whose server
  // may email an invitation on its own.
  const [own, setOwn] = useState<string[] | null>(null);
  const [guest, setGuest] = useState<boolean | null>(null);
  const [added, setAdded] = useState<CalendarEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    if (!api || !time.start) return;
    const on = isoDay(day);
    void Promise.all([api.events(on, on), api.sources()]).then(([list, from]) => {
      if (!live.current) return;
      setEvents(isNotesFailure(list) ? [] : eventsOn(list, day));
      if (!isNotesFailure(from)) setCalendars(from.filter((c) => !c.readOnly));
    }).catch(() => { if (live.current) setEvents([]); });
    void window.mobius.mail?.accounts().then((list) => { if (live.current && !isNotesFailure(list)) setOwn(list.map((a) => a.email.toLowerCase())); }).catch(() => undefined);
  }, [time.start]); // eslint-disable-line react-hooks/exhaustive-deps
  const into = calendars[0];
  const offered = source.guest && own !== null && !own.includes(source.guest.email.toLowerCase()) ? source.guest : null;
  const invited = offered !== null && (guest ?? (into !== undefined && into.account === null && offered.likely));
  // It is there already when an event was made from the same thing that day, or starts just then and shares a word with
  // what it is about.
  const words = source.about.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const there = added ?? events?.find((e) => e.with?.some((w) => w.kind === source.with.kind && w.id === source.with.id) && e.start === time.start) ?? events?.find((e) => e.start === time.start && words.some((w) => e.title.toLowerCase().includes(w))) ?? null;
  const others = (events ?? []).filter((e) => e.id !== there?.id);
  const clash = whole ? [] : others.filter((e) => lap(e, time));
  const mine: CalendarEvent = there ?? { id: 'new', calendar: into?.name ?? 'Calendar', title: name || 'Meeting', start: time.start, end: time.end, allDay: whole, location: '', notes: '', repeats: false };
  const add = async () => {
    if (!api || busy) return;
    setBusy(true);
    setProblem(null);
    const made = await api.add(into?.name ?? 'Calendar', { title: name.trim() || 'Meeting', start: time.start, end: time.end, ...(whole ? { allDay: true } : {}), ...(place.trim() ? { location: place.trim() } : {}), ...(invited ? { attendees: [{ ...(offered.name ? { name: offered.name } : {}), email: offered.email }] } : {}), with: [source.with], notes: source.notes }).catch(() => null);
    // Told also when this was closed meanwhile: the event is there.
    if (made && !isNotesFailure(made)) window.dispatchEvent(new CustomEvent(EVENT_MADE, { detail: made }));
    if (!live.current) return;
    setBusy(false);
    if (!made || isNotesFailure(made)) { setProblem(made ? made.message : 'The event could not be added.'); return; }
    setAdded(made);
  };
  const onEnter = (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); void add(); } };
  const undo = async () => {
    if (!added || !api) return;
    const done = await api.remove(added.calendar, added.id).catch(() => null);
    if (done && !isNotesFailure(done)) window.dispatchEvent(new CustomEvent(EVENT_GONE, { detail: added }));
    if (!live.current) return;
    if (!done || isNotesFailure(done)) { setProblem('The event could not be taken out.'); return; }
    setAdded(null);
  };
  const free = events === null || !time.start ? '' : there ? (added ? 'Added' : 'In your calendar') : clash.length ? `During ${clash[0]!.title}${clash.length > 1 ? ` and ${clash.length - 1} more` : ''}` : whole ? (several ? '' : others.length ? `${others.length} other${others.length === 1 ? '' : 's'} that day` : 'Nothing else that day') : 'You’re free';
  return (
    <AnchoredPopover label={time.start ? whole ? longDateLabel(day) : `${longDateLabel(day)}, ${clock(time.start)}` : 'New event'} where={where} onClose={onClose} className="mail-glance">
      <div className="mail-glance-head">
        <b>{several ? `${formatWith(day, { month: 'long', day: 'numeric' })} to ${formatWith(localDate(time.end), { month: 'long', day: 'numeric' })}` : time.start ? formatWith(day, { weekday: 'long', month: 'long', day: 'numeric' }) : 'New event'}</b>
        <span role="status" data-clash={(!there && clash.length > 0) || undefined}>{free}</span>
      </div>
      {time.start && !whole && <DaySlice day={day} mine={mine} others={others} color={(e) => calendarColor(calendars.map((c) => c.name), e.calendar)} ready={events !== null} />}
      {!there && (
        <div className="mail-glance-fields">
          {choose && <DateField label="When" hideLabel showTime={!whole} placeholder="Choose a day and time" value={time.start ? localDate(time.start) : null} onChange={(to) => setTime(to ? movedTo(time, to) : { ...time, start: '', end: '' })} />}
          {/* Its length is a guess where the words don't give one, so it is always here to change. */}
          {time.start && !whole && (choose
            ? <TimeField label="Ends" hideLabel value={clockAt(time.end)} from={clockAt(time.start)} onChange={(to) => { if (to !== null) setTime(between(time, clockAt(time.start), to)); }} />
            : <TimeRange start={clockAt(time.start)} end={clockAt(time.end)} onChange={(from, to) => { if (from !== null && to !== null) setTime(between(time, from, to)); }} />)}
          {choose && time.start && <label className="mail-glance-guest"><input type="checkbox" checked={whole} onChange={(e) => setTime(allDayOr(time, e.target.checked))} /><span>All day</span></label>}
          <input className="mail-glance-name" aria-label="Event name" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} onKeyDown={onEnter} />
          <input className="mail-glance-name" aria-label="Place" placeholder="Place" value={place} maxLength={200} onChange={(e) => setPlace(e.target.value)} onKeyDown={onEnter} />
          {offered && (
            <label className="mail-glance-guest">
              <input type="checkbox" checked={invited} onChange={(e) => setGuest(e.target.checked)} />
              <span>Add {offered.name || offered.email} as a guest<small>{into?.account ? 'Your calendar’s server may email them an invitation' : 'Kept on the event; nothing is sent'}</small></span>
            </label>
          )}
        </div>
      )}
      {problem && <p className="mail-glance-problem" role="alert">{problem}</p>}
      <div className="mail-glance-acts">
        {there
          ? <>{onEvent && <Button kind="primary" onClick={() => { onClose(); onEvent(there); }}>Show in Calendar</Button>}{added && <Button onClick={() => void undo()}>Undo</Button>}</>
          : <Button kind="primary" disabled={busy || events === null || !time.start} onClick={() => void add()}>Add to Calendar</Button>}
        {!there && <Button onClick={onClose}>Cancel</Button>}
      </div>
    </AnchoredPopover>
  );
}
