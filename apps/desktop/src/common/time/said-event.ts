import { localDate, parseEventWithPlace } from './calendar-view';
import { parseWhen } from './when-said';

export type Said = NonNullable<ReturnType<typeof parseEventWithPlace>>;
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
