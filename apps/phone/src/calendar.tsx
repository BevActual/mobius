/** Calendar on a phone: a week to choose from, the day, and a sentence that adds to it. */
import { useEffect, useRef, useState } from 'react';
import type { PhoneCalendar, PhoneEvent } from '@mobius/shared';
import { Bar, Field, From, heldFor, isoDay, Lead, local, Over, plusDays, time, useHere, useSee } from './here';
import { Icon } from './icons';

const HOUR = 54;
/** The day a week starts on where the phone is; Monday where it doesn't say. */
const firstDay = (): number => { try { const l = new Intl.Locale(navigator.language) as unknown as { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } }; return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1) % 7; } catch { return 1; } };
export const weekOf = (day: string, first = firstDay()): string => { const d = local(day); return isoDay(plusDays(d, -((d.getDay() - first + 7) % 7))); };
/** "Free from 4:30" once something is on, for a day that isn't over. */
export function freeFrom(events: readonly Pick<PhoneEvent, 'end'>[], day: string, now = new Date()): string {
  if (day < isoDay(now)) return '';
  const last = events.map((e) => e.end).filter((e) => e.slice(0, 10) === day && local(e) > now).sort().at(-1);
  return last ? `Free from ${time(local(last)).replace(/\s?[AP]M$/i, '')}` : events.length ? '' : 'Nothing planned';
}
const hourName = (h: number) => (h === 12 ? 'Noon' : new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' }));

export function Calendar({ on }: { on?: string | undefined }) {
  const { open, act, say, held } = useHere();
  const today = isoDay(new Date());
  const [day, setDay] = useState(on ?? today), week = weekOf(day);
  const see = useSee<PhoneCalendar>({ kind: 'look', at: 'calendar', from: week }), d = see.value?.days.find((x) => x.day === day);
  const [shown, setShown] = useState<PhoneEvent | null>(null);
  const swipe = useRef<number | null>(null), now = new Date(), minute = now.getHours() * 60 + now.getMinutes();
  const events = d?.events ?? [], from = Math.min(8, ...events.map((e) => Math.floor(e.top / 60)), ...(day === today ? [now.getHours()] : [])), to = Math.max(19, ...events.map((e) => Math.min(24, Math.ceil((e.top + e.height) / 60) + 1)));
  const page = useRef<HTMLDivElement>(null), at = events.length ? Math.min(...events.map((e) => e.top)) : 0;
  const move = (days: number) => setDay(isoDay(plusDays(local(day), days)));
  useEffect(() => { if (day === today && now.getHours() - from > 5) page.current?.querySelector('.now-line')?.scrollIntoView({ block: 'center' }); }, [day, at]); // eslint-disable-line react-hooks/exhaustive-deps
  // What was just added is brought into view once the day shows it.
  const added = useRef<string | null>(null);
  useEffect(() => { const one = added.current && page.current?.querySelector(`[data-id="${CSS.escape(added.current)}"]`); if (one) { added.current = null; one.scrollIntoView({ block: 'center' }); } }, [d]);
  const add = async (text: string) => {
    const did = await act({ act: 'event', text, day }, 'calendar', text);
    const made = did?.event;
    if (!did) return;
    if (made) { added.current = made.id; setDay(made.day); }
    say(did.said, made ? () => void act({ act: 'unevent', calendar: made.calendar, id: made.id }, 'calendar', `Take back “${text}”`) : undefined);
  };
  const waits = heldFor(held, (x) => x.act === 'event');
  return (
    <main className="screen">
      <div className="top-stack">
        <Bar name={local(day).toLocaleDateString(undefined, { month: 'long' })} action={{ icon: 'search', label: 'Find in Calendar', run: () => open({ at: 'find', app: 'calendar' }) }} about={{ app: 'calendar', id: day }} />
        <div className="week" onPointerDown={(e) => { swipe.current = e.clientX; }} onPointerUp={(e) => { const by = swipe.current === null ? 0 : e.clientX - swipe.current; swipe.current = null; if (Math.abs(by) > 60) move(by < 0 ? 7 : -7); }}>
          <button type="button" className="step" aria-label="The week before" onClick={() => move(-7)}><Icon name="back" size={18} /></button>
          {Array.from({ length: 7 }, (_, i) => plusDays(local(week), i)).map((x) => { const iso = isoDay(x); return <button key={iso} type="button" className="week-day" aria-label={x.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} aria-current={iso === day ? 'date' : undefined} data-today={iso === today || undefined} onClick={() => setDay(iso)}><span>{x.toLocaleDateString(undefined, { weekday: 'narrow' })}</span><b>{x.getDate()}</b></button>; })}
          <button type="button" className="step" aria-label="The week after" onClick={() => move(7)}><Icon name="next" size={18} /></button>
        </div>
      </div>
      <div className="page grow" ref={page}>
        <div className="big-name"><h1>{local(day).toLocaleDateString(undefined, { weekday: 'long' })}</h1><span>{d ? freeFrom(events, day) : ''}</span></div>
        <From see={see} />
        {waits.length > 0 && <ul className="all-day">{waits.map((w) => <li key={w.id} data-waits><Icon name="clock" size={16} /><span>{w.title}</span></li>)}</ul>}
        {d && d.allDay.length > 0 && <ul className="all-day">{d.allDay.map((e, i) => <li key={i} style={{ ['--event' as string]: e.color }}>{e.title}</li>)}</ul>}
        {d && <div className="hours" style={{ height: (to - from) * HOUR }}>
          {Array.from({ length: to - from }, (_, i) => <div key={i} className="hour" style={{ top: i * HOUR }}><span>{hourName(from + i)}</span></div>)}
          <div className="events">{events.map((e) => <button key={`${e.id}${e.start}`} type="button" className="event" data-id={e.id} style={{ ['--event' as string]: e.color, top: (e.top / 60 - from) * HOUR + 1, height: (e.height / 60) * HOUR - 3, left: `${(e.column / e.columns) * 100}%`, width: `calc(${100 / e.columns}% - 3px)` }} onClick={() => setShown(e)}><b>{e.title}</b>{e.height >= 45 && e.place && <span>{e.place}</span>}</button>)}</div>
          {day === today && <i className="now-line" style={{ top: (minute / 60 - from) * HOUR }} />}
        </div>}
      </div>
      <div className="foot"><Field hint="Lunch with Ana Friday at 1" lead={<Lead icon="plus" />} onText={(t) => void add(t)} onVoice={() => open({ at: 'voice', then: { act: 'event', day } })} /></div>
      {shown && <Over label={shown.title} className="low" onClose={() => setShown(null)}><h2>{shown.title}</h2><p>{local(shown.start).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}, {time(local(shown.start))} to {time(local(shown.end))}</p>{shown.place && <p>{shown.place}</p>}<div className="two-buttons"><button type="button" className="soft" onClick={() => setShown(null)}>Close</button></div></Over>}
    </main>
  );
}
