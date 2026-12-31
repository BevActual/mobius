import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { CalendarDraft } from '@mobius/shared';
import { growFrom } from '../../common/basics/motion';
import { clock, localDate, parseEventWithPlace, repeatLabel } from '../../common/time/calendar-view';
import { formatWith } from '../../common/time/dates';
import { parseWhen } from '../../common/time/tasks-view';
import { Menu } from '../../ui';
import type { CalendarState } from './useCalendar';

type Said = NonNullable<ReturnType<typeof parseEventWithPlace>>;
/**
 * An event said in words, or null while they don't say when. A full stop at the end, as speech is written down, is no
 * part of it. An hour from one to six with no more said is the afternoon's ("lunch at 1"): nobody means the night, and
 * who does says "1am" or "01:00".
 */
export const readEvent = (text: string, now = new Date(), /** The day it is on when the words name only a time. */ on?: string): Said | null => {
  const words = text.trim().replace(/[.!?]+$/, '');
  if (!words) return null;
  const read = (said: string) => parseEventWithPlace(said, now, parseWhen, on);
  const said = read(words);
  const hour = said && !said.allDay ? localDate(said.start).getHours() : 0;
  if (!said || hour < 1 || hour > 6) return said;
  // The hour can also be a number in the name or a date, so each place it stands is tried, the last first.
  for (const m of [...words.matchAll(new RegExp(`(?<![\\d:.])${hour}(:\\d\\d)?(?![\\d:]|\\s*[ap]\\.?m)`, 'gi'))].reverse()) {
    const end = m.index + m[0].length;
    const later = read(`${words.slice(0, end)}pm${words.slice(end)}`);
    if (later && !later.allDay && later.title === said.title && localDate(later.start).getHours() === hour + 12) return later;
  }
  return said;
};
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

/**
 * Quick event: an event said in words ("Lunch fri 1pm"), typed in a field that opens under the toolbar, from Q or
 * Calendar › Quick event. A press elsewhere closes it.
 */
export function QuickEvent({ calendar, into, choices, onAdded, onClose, onDetails }: { calendar: CalendarState; into: string; choices: readonly string[]; onAdded: (start: string) => void; onClose: () => void; /** On the one-row bar, a pop-up that grows out of New event: the whole form instead. */ onDetails?: (said: { title: string; into: string }) => void }) {
  const self = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = self.current;
    if (!node || !onDetails) return;
    const from = document.querySelector('[aria-label="Add an event"]')?.getBoundingClientRect();
    const over = node.offsetParent?.getBoundingClientRect();
    if (from && over) node.style.left = `${Math.max(8, Math.min(from.left - over.left, over.width - node.offsetWidth - 8))}px`;
    growFrom(node, 'left');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // The calendar pill's menu opens in a layer of its own: a press there is still inside.
    const away = (e: PointerEvent) => { if (!self.current?.contains(e.target as Node) && !(e.target as Element | null)?.closest?.('.ui-menu-positioner')) onClose(); };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [onClose]);
  return <div ref={self} className={onDetails ? 'cal-quick-at ui-popover glass' : 'cal-quick-at'}><QuickAdd calendar={calendar} into={into} choices={choices} onAdded={onAdded} onClose={onClose} {...(onDetails ? { onDetails } : {})} /></div>;
}

function QuickAdd({ calendar, into: first, choices, onAdded, onClose, onDetails }: { onDetails?: (said: { title: string; into: string }) => void; calendar: CalendarState; into: string; /** The calendars it can go into, for the calendar pill's menu. */ choices: readonly string[]; onAdded: (start: string) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const [into, setInto] = useState(first);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const parsed = text.trim() ? readEvent(text) : null;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!parsed || busy) return;
    setBusy(true);
    const ok = await calendar.add(into, draftOf(parsed));
    setBusy(false);
    if (ok) { setText(''); onAdded(parsed.start); }
  };
  return (
    <form className="cal-quick" role="search" aria-label="Quick add" onSubmit={(e) => void submit(e)}>
      <input ref={field} autoFocus aria-label="Quick add an event" aria-describedby="cal-quick-hint" placeholder="Lunch fri 1pm at Dock 2" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setText(''); onClose(); } }} />
      {(text.trim() || onDetails) && (
        <p id="cal-quick-hint" className="cal-quick-hint" role="status" data-ok={parsed ? true : undefined}>
          {parsed
            ? <><SaidEvent said={parsed} into={into} choices={choices} onInto={(c) => { setInto(c); field.current?.focus(); }} />{!onDetails && <kbd>↵</kbd>}</>
            : text.trim() || !onDetails ? 'Add a day or a time, such as “tomorrow 9am” or “fri 2-3pm”.' : 'Say what and when.'}
        </p>
      )}
      {onDetails && (
        <div className="cal-quick-foot">
          <button type="button" className="btn" onClick={() => onDetails({ title: text.trim(), into })}>Details…</button>
          <button type="submit" className="btn primary" disabled={!parsed || busy}>Add</button>
        </div>
      )}
    </form>
  );
}
