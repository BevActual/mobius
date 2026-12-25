/**
 * When a chat message asks for some of your time ("Got 10 minutes after lunch?", "Can you do 3pm?"), and where your
 * calendar has room for it. Found on this computer without asking Mobius. A wrong underline is worse than a missing
 * one, so words that are not a time of the clock count only in a question.
 */
import type { CalendarEvent } from '@mobius/shared';
import { calendarPrefs, isoDay, isoTime, localDate } from './apps/calendar/calendar-view';
import { saidTimes } from './said-times';

export interface SaidAsk {
  /** Where the words stand in the text. */ from: number; to: number;
  /** Local, `YYYY-MM-DD`. */ day: string;
  /** Minutes from midnight: when it may start, and when it is over at the latest. */ open: number; close: number;
  /** How long it takes, in minutes. */ minutes: number;
  /** A time was named, not a part of the day. */ exact: boolean;
  /** "After lunch": it starts once the day's lunch is over, when there is one in Calendar. */ lunch?: 'after' | 'before';
}

const PARTS: { words: string; open: number; close: number; lunch?: 'after' | 'before' }[] = [
  { words: 'after lunch', open: 13 * 60, close: 17 * 60, lunch: 'after' },
  { words: 'before lunch', open: 9 * 60, close: 12 * 60, lunch: 'before' },
  { words: 'this morning', open: 9 * 60, close: 12 * 60 },
  { words: 'this afternoon', open: 12 * 60, close: 18 * 60 },
  { words: 'later today', open: 9 * 60, close: 18 * 60 },
  { words: 'tomorrow morning', open: 9 * 60, close: 12 * 60 },
  { words: 'tomorrow afternoon', open: 12 * 60, close: 18 * 60 },
];
const PART = new RegExp(`(?<!\\w)(?:${PARTS.map((p) => p.words).join('|')})(?: tomorrow| today)?(?!\\w)`, 'gi');

/** The sentence a place in the text is in. */
function sentence(text: string, at: number): string {
  const from = Math.max(...['.', '!', '?', '\n'].map((c) => text.lastIndexOf(c, at - 1))) + 1;
  const ends = ['.', '!', '?', '\n'].map((c) => text.indexOf(c, at)).filter((i) => i >= 0);
  return text.slice(from, ends.length ? Math.min(...ends) + 1 : text.length);
}

/** How long is asked for: "10 minutes", "half an hour", "an hour", else as long as a new event. */
function lengthIn(text: string): number {
  const said = /(?<![\d:.])(\d{1,3})\s*(?:min(?:ute)?s?)\b/i.exec(text);
  if (said) return Math.min(480, Math.max(5, Number(said[1])));
  if (/\bhalf an hour\b/i.test(text)) return 30;
  if (/\b(?:an|one|1) hour\b/i.test(text)) return 60;
  return calendarPrefs().length;
}

export function saidAsks(text: string, sent: Date, now: Date = new Date()): SaidAsk[] {
  const minutes = lengthIn(text);
  const exact = (s: { from: number; to: number; start: string; end: string }): SaidAsk => {
    const at = localDate(s.start);
    const open = at.getHours() * 60 + at.getMinutes();
    return { from: s.from, to: s.to, day: isoDay(at), open, close: 1440, minutes, exact: true };
  };
  let out = saidTimes(text, sent, now).map(exact);
  // "Can you do 3pm?" is today: read as it would be with the word in front.
  if (out.length === 0 && text.includes('?')) {
    const lead = 'today ';
    out = saidTimes(lead + text, sent, now).map((s) => ({ ...exact(s), from: Math.max(0, s.from - lead.length), to: s.to - lead.length })).filter((s) => s.to > s.from && sentence(text, s.from).includes('?'));
  }
  for (const hit of text.matchAll(PART)) {
    const from = hit.index, to = from + hit[0].length;
    if (!sentence(text, from).includes('?') || out.some((o) => from < o.to && to > o.from)) continue;
    const said = hit[0].toLowerCase();
    const part = PARTS.find((p) => said.startsWith(p.words))!;
    const day = new Date(sent.getFullYear(), sent.getMonth(), sent.getDate() + (said.includes('tomorrow') ? 1 : 0));
    if (new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, part.close) <= now) continue;
    out.push({ from, to, day: isoDay(day), open: part.open, close: part.close, minutes, exact: false, ...(part.lunch ? { lunch: part.lunch } : {}) });
  }
  return out.sort((a, b) => a.from - b.from);
}

export interface Room {
  /** When there is room, local; null when the day has none. */ start: string | null; end: string | null;
  /** What is on at the time that was asked for, when that time is taken. */ clash: CalendarEvent | null;
  /** What it comes right after, when it does. */ after: CalendarEvent | null;
}

/** The first room the day has for an ask, on the quarter hour, and later the same day when the time asked for is taken. */
export function roomFor(ask: SaidAsk, events: readonly CalendarEvent[], now: Date = new Date()): Room {
  const midnight = localDate(ask.day).getTime();
  const at = (iso: string) => (localDate(iso).getTime() - midnight) / 60_000;
  const busy = events.filter((e) => !e.allDay && at(e.end) > 0 && at(e.start) < 1440).sort((a, b) => at(a.start) - at(b.start));
  const meal = ask.lunch ? busy.find((e) => /\blunch\b/i.test(e.title)) : undefined;
  const open = meal && ask.lunch === 'after' ? at(meal.end) : ask.open;
  const close = meal && ask.lunch === 'before' ? Math.min(ask.close, at(meal.start)) : ask.close;
  const passed = (now.getTime() - midnight) / 60_000;
  const taken = (m: number) => busy.find((e) => at(e.start) < m + ask.minutes && at(e.end) > m) ?? null;
  const say = (m: number) => isoTime(new Date(midnight + m * 60_000));
  const found = (m: number, clash: CalendarEvent | null): Room => ({ start: say(m), end: say(m + ask.minutes), clash, after: busy.find((e) => m - at(e.end) >= 0 && m - at(e.end) <= 15) ?? null });
  const clash = ask.exact ? taken(open) : null;
  if (ask.exact && !clash && open >= passed) return found(open, null);
  // A time that is taken: the next one that day, within the hours people work.
  const last = Math.max(ask.exact ? 18 * 60 : close, 0) - ask.minutes;
  for (let m = Math.ceil(Math.max(open, passed) / 15) * 15; m <= last; m += 15) if (!taken(m)) return found(m, clash);
  return { start: null, end: null, clash: clash ?? taken(open), after: null };
}
