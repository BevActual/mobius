import { useEffect, useMemo, useRef, useState } from 'react';
import { isNotesFailure, type CalendarEvent, type MailContent } from '@mobius/shared';
import { calendarColor, clock, eventsOn, hourLabel, isoDay, localDate, placeDay } from './calendar-view';
import { formatWith, longDateLabel } from './dates';
import { eventNameFrom, saidTimes, type SaidTime } from './said-times';
import { AnchoredPopover, Button } from './ui';
import './mail-times.css';

/** A time in the open email that was picked, and where its words stand on screen now. */
export interface PickedTime { time: SaidTime; where: () => DOMRect }
type Pick = (picked: PickedTime) => void;

const title = (t: SaidTime) => `${formatWith(localDate(t.start), { weekday: 'long', month: 'long', day: 'numeric' })}, ${clock(t.start)}: see your day`;

/** Plain mail's words, its times underlined; one opens that day. */
export function TimedText({ text, sent, onPick }: { text: string; sent: number; onPick: Pick }) {
  const times = useMemo(() => saidTimes(text, new Date(sent)), [text, sent]);
  let at = 0;
  return (
    <pre className="mail-text">
      {times.map((t) => {
        const before = text.slice(at, t.from);
        at = t.to;
        return <span key={t.from}>{before}<button type="button" className="mail-time" title={title(t)} onClick={(e) => { const el = e.currentTarget; onPick({ time: t, where: () => el.getBoundingClientRect() }); }}>{text.slice(t.from, t.to)}</button></span>;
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
export function underlineTimes(d: Document, frame: HTMLIFrameElement, sent: number, onPick: Pick): void {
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
  for (const time of saidTimes(text, new Date(sent)).reverse()) {
    const spans: HTMLElement[] = [];
    for (const { node, from } of [...pieces].reverse()) {
      const a = Math.max(0, time.from - from), b = Math.min((node.nodeValue ?? '').length, time.to - from);
      if (a >= b) continue;
      const span = d.createElement('span');
      span.className = 'mobius-time';
      span.style.cssText = 'cursor:pointer;background:linear-gradient(90deg,#5b8cff,#9b6bff) 0 100%/100% 1.5px no-repeat;padding-bottom:1px;border-radius:2px';
      span.title = title(time);
      const range = d.createRange();
      range.setStart(node, a);
      range.setEnd(node, b);
      range.surroundContents(span);
      spans.unshift(span);
    }
    const first = spans[0];
    if (!first) continue;
    const pick = () => onPick({ time, where: () => { const f = frame.getBoundingClientRect(), r = first.getBoundingClientRect(); return new DOMRect(f.left + r.left, f.top + r.top, r.width, r.height); } });
    first.setAttribute('role', 'button');
    first.tabIndex = 0;
    first.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); pick(); } });
    spans.forEach((s) => s.addEventListener('click', pick));
  }
}

const PX = 0.8; // A minute's height: an hour is 48px.
const lap = (e: CalendarEvent, t: { start: string; end: string }) => !e.allDay && e.start < t.end && e.end > t.start;

/** The day a time falls on, as it stands in Calendar, with the new event already in its place. Add keeps it there. */
export function TimeGlance({ picked, content, onClose, onEvent }: { picked: PickedTime; content: MailContent; onClose: () => void; onEvent?: ((e: CalendarEvent) => void) | undefined }) {
  const { time, where } = picked;
  const api = window.mobius.calendar;
  const day = localDate(time.start.slice(0, 10));
  const [events, setEvents] = useState<CalendarEvent[] | null>(null);
  const [calendars, setCalendars] = useState<string[]>([]);
  const [name, setName] = useState(() => eventNameFrom(content.subject, content.from.name));
  const [added, setAdded] = useState<CalendarEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    if (!api) return;
    const on = isoDay(day);
    void Promise.all([api.events(on, on), api.sources()]).then(([list, from]) => {
      if (!live.current) return;
      setEvents(isNotesFailure(list) ? [] : eventsOn(list, day));
      if (!isNotesFailure(from)) setCalendars(from.filter((c) => !c.readOnly).map((c) => c.name));
    }).catch(() => { if (live.current) setEvents([]); });
  }, [time.start]); // eslint-disable-line react-hooks/exhaustive-deps
  // It is there already when an event starts just then and shares a word with the email's subject.
  const words = eventNameFrom(content.subject, '').toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const there = added ?? events?.find((e) => e.start === time.start && words.some((w) => e.title.toLowerCase().includes(w))) ?? null;
  const others = (events ?? []).filter((e) => e.id !== there?.id);
  const clash = others.filter((e) => lap(e, time));
  const mine: CalendarEvent = there ?? { id: 'new', calendar: calendars[0] ?? 'Calendar', title: name || 'Meeting', start: time.start, end: time.end, allDay: false, location: '', notes: '', repeats: false };
  // An hour before to an hour after, on whole hours.
  const at = (iso: string) => (localDate(iso).getTime() - day.getTime()) / 60_000;
  const top = Math.max(0, Math.floor(at(mine.start) / 60) - 1), bottom = Math.min(24, Math.max(top + 3, Math.ceil(at(mine.end) / 60) + 1));
  const shown = placeDay([...others.filter((e) => at(e.start) < bottom * 60 && at(e.end) > top * 60), mine], day);
  const add = async () => {
    if (!api || busy) return;
    setBusy(true);
    setProblem(null);
    const made = await api.add(calendars[0] ?? 'Calendar', { title: name.trim() || 'Meeting', start: time.start, end: time.end, notes: `From ${content.from.name || content.from.email}’s email “${content.subject || '(no subject)'}”` }).catch(() => null);
    if (!live.current) return;
    setBusy(false);
    if (!made || isNotesFailure(made)) { setProblem(made ? made.message : 'The event could not be added.'); return; }
    setAdded(made);
  };
  const undo = async () => {
    if (!added || !api) return;
    const done = await api.remove(added.calendar, added.id).catch(() => null);
    if (!live.current) return;
    if (!done || isNotesFailure(done)) { setProblem('The event could not be taken out.'); return; }
    setAdded(null);
  };
  const free = events === null ? '' : there ? (added ? 'Added' : 'In your calendar') : clash.length ? `During ${clash[0]!.title}${clash.length > 1 ? ` and ${clash.length - 1} more` : ''}` : 'You’re free';
  return (
    <AnchoredPopover label={`${longDateLabel(day)}, ${clock(time.start)}`} where={where} onClose={onClose} className="mail-glance">
      <div className="mail-glance-head">
        <b>{formatWith(day, { weekday: 'long', month: 'long', day: 'numeric' })}</b>
        <span role="status" data-clash={(!there && clash.length > 0) || undefined}>{free}</span>
      </div>
      <div className="mail-glance-day" style={{ height: (bottom - top) * 60 * PX }}>
        {Array.from({ length: bottom - top + 1 }, (_, i) => <div key={i} className="mail-glance-hour" style={{ top: i * 60 * PX }}><span>{hourLabel((top + i) % 24)}</span></div>)}
        <div className="mail-glance-events">
          {events !== null && shown.map((p) => {
            const from = Math.max(p.top, top * 60), to = Math.min(p.top + p.height, bottom * 60);
            return (
              <div key={p.event.id} className="mail-glance-event" data-new={p.event.id === mine.id || undefined} title={`${p.event.title}, ${clock(p.event.start)} to ${clock(p.event.end)}`}
                style={{ top: (from - top * 60) * PX, height: (to - from) * PX - 2, left: `${(p.column / p.columns) * 100}%`, width: `calc(${100 / p.columns}% - 2px)`, ['--event' as string]: calendarColor(calendars, p.event.calendar) }}>{p.event.title}</div>
            );
          })}
        </div>
      </div>
      {!there && <input className="mail-glance-name" aria-label="Event name" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void add(); } }} />}
      {problem && <p className="mail-glance-problem" role="alert">{problem}</p>}
      <div className="mail-glance-acts">
        {there
          ? <>{onEvent && <Button kind="primary" onClick={() => { onClose(); onEvent(there); }}>Show in Calendar</Button>}{added && <Button onClick={() => void undo()}>Undo</Button>}</>
          : <Button kind="primary" disabled={busy || events === null} onClick={() => void add()}>Add to Calendar</Button>}
      </div>
    </AnchoredPopover>
  );
}
