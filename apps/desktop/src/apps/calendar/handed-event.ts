import type { CalendarEvent, CalendarWith } from '@mobius/shared';
import { plainly, type Handed, type Parcel } from '../../common/between/handing';
import { answerWord, isoDay, localDate, parseEventWithPlace, type EventSaid } from '../../common/time/calendar-view';
import { placeFor } from '../../common/time/said-places';
import { eventNameFrom, saidTimes } from '../../common/time/said-times';
import { parseWhen } from '../../common/time/when-said';
import { eventWhen } from './event-words';

/* "Use in…" (docs/design/handing-over.md): lines into a new event, and an event into the other apps. */

/** Past this a line is a sentence, not a name. */
const NAME = 60;
export interface NewEvent { title: string; start: string | null; end: string; allDay: boolean; where: string; notes: string; repeat: string; goesWith: CalendarWith[]; /** The day of the week a line says is not that day's: what it is, to show. */ odd?: string }

/** What it goes with: the page or the email it is from. */
function goesWith({ from }: Pick<Handed, 'from'>): CalendarWith[] {
  const page = /^(docs|notes)\/(.+)$/.exec(from?.path ?? '');
  return from?.with ? [from.with] : page ? [{ kind: page[1] === 'docs' ? 'doc' : 'note', id: page[2]!, title: from!.title }] : [];
}

/**
 * The event these lines are about: the first line that says a day still to come (or one gone by, by its day of the week and date) is its name, without the day, the time
 * and the place; the other lines are its notes. `start` is null when no line says when.
 */
export function eventOf({ lines, title, from }: Pick<Handed, 'lines' | 'title' | 'from'>, now = new Date()): NewEvent {
  const written = new Date(from?.written ?? now), today = isoDay(now);
  let when: (EventSaid & { location?: string }) | null = null, at = -1, named = false;
  for (const [i, line] of lines.entries()) {
    const said = line.length <= NAME * 2 ? parseEventWithPlace(line.replace(/[.!?]+$/, ''), written, parseWhen) : null;
    if (said && (said.gone || said.start.slice(0, 10) >= today)) { when = said; at = i; named = said.title.length <= NAME; break; }
  }
  const text = lines.join('\n'), time = when ? undefined : saidTimes(text, written, now)[0];
  const spoken = time && lines.find((l) => l.includes(text.slice(time.from, time.to)));
  const own = named ? when!.title : lines[0] && lines[0].length <= NAME && lines[0] !== spoken ? lines[0] : eventNameFrom(title, '');
  const rest = lines.filter((l, i) => (named ? i !== at : l !== own));
  return {
    title: own[0] ? own[0].toUpperCase() + own.slice(1) : own,
    start: when?.start ?? time?.start ?? null, end: when?.end ?? time?.end ?? '', allDay: when?.allDay ?? false,
    where: when?.location ?? (time ? placeFor(text, time.from, time.to) : ''), notes: rest.join('\n'), repeat: when?.repeat ?? '', goesWith: goesWith({ ...(from ? { from } : {}) }), ...(when?.odd ? { odd: when.odd } : {}),
  };
}

/** An event for another app: a heading with its facts and notes in a page, its facts as lines on a slide, a board or in an email. */
export function eventParcel(e: Pick<CalendarEvent, 'title' | 'start' | 'end' | 'allDay' | 'location' | 'notes' | 'attendees'>, now = new Date()): Parcel {
  const { day, hours } = eventWhen(e, now), title = e.title || 'Event';
  const who = (e.attendees ?? []).map((p) => { const said = answerWord(p.status); return `${p.name || p.email}${said ? ` (${said})` : ''}`; });
  const facts = [['When', `${day}, ${hours.replace(/^All/, 'all')}`], ['Where', e.location.trim()], ['Who', who.join(', ')]].filter(([, v]) => v) as [string, string][];
  const notes = e.notes.trim();
  return {
    from: { title },
    words: [`## ${plainly(title)}`, facts.map(([k, v]) => `- **${k}:** ${plainly(v)}`).join('\n'), ...(notes ? [notes.split(/\r?\n/).map(plainly).join('\n')] : [])].join('\n\n'),
    lines: [...facts.map(([k, v]) => `${k}: ${v}`), ...notes.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)].slice(0, 40),
  };
}
/** The day an event is on, to show it there. */
export const dayOf = (start: string): Date => localDate(start.slice(0, 10));
