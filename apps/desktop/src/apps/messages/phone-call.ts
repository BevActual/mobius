/**
 * What a call answered for the person (ChatMessage.call) says and offers: read from the caller's words on this
 * computer, without a model, and nothing is added until it is pressed.
 */
import type { CalendarDraft, ChatMessage } from '@mobius/shared';
import { isoDay, localDate } from '../../common/time/calendar-view';
import { formatWith, timeLabel } from '../../common/time/dates';
import { daysSaid } from '../../common/time/days-said';
import { saidTimes } from '../../common/time/said-times';
import { dayWords } from './messages-do';

export type PhoneCall = NonNullable<ChatMessage['call']>;

/** "1 min 10 s", "45 s", "12 min". */
export function lasted(seconds: number): string {
  const min = Math.floor(seconds / 60), s = Math.round(seconds % 60);
  return min === 0 ? `${s} s` : min >= 10 || s === 0 ? `${min} min` : `${min} min ${s} s`;
}

const HOURS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const PARTS: Record<string, string> = { fifteen: '15', thirty: '30', 'forty-five': '45', 'forty five': '45' };
const HOUR = HOURS.join('|');
/** An hour stands after such a word, or before one that makes it a time: "the one on Monday" is none. */
const SPOKEN = new RegExp(`\\b(?:(at|by|before|until|till|around|about|from|to|and|or|between)\\s+(${HOUR})(?:\\s+(fifteen|thirty|forty[- ]five))?|(${HOUR})(?:\\s+(fifteen|thirty|forty[- ]five))(?=\\b)|(${HOUR})(?=\\s*(?:[ap]\\.?\\s?m\\b|o['’]?clock)))\\b(?!\\s+of\\b)`, 'gi');

/** Hours said as words, in figures, so they are read as the times they are: "Sunday at six thirty" is at 6:30. */
export const inFigures = (text: string): string => text
  .replace(new RegExp(`\\bhalf past (${HOUR}|\\d{1,2})\\b`, 'gi'), (_, h: string) => `${figure(h)}:30`)
  .replace(SPOKEN, (_, lead: string | undefined, h: string | undefined, part: string | undefined, alone: string | undefined, half: string | undefined, before: string | undefined) => {
    const min = part ?? half;
    return `${lead ? `${lead} ` : ''}${figure(h ?? alone ?? before ?? '')}${min ? `:${PARTS[min.toLowerCase()]}` : ''}`;
  })
  .replace(/(\d)\s*o['’]?clock\b/gi, '$1');
/** "By 5 today" is said as often as "by today at 5", which is how a deadline is read. */
const dayFirst = (text: string): string => text.replace(/\b(by|before)\s+(\d{1,2}(?::\d\d)?(?:\s?[ap]\.?m\b\.?)?)\s+(?:on\s+)?(today|tonight|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/gi, '$1 $3 at $2');
const figure = (h: string): string => { const at = HOURS.indexOf(h.toLowerCase()); return at < 0 ? h : String(at + 1); };

export interface CallOffer {
  /** Something at a time that was said: the event, and what its button says. */
  event?: { draft: CalendarDraft; label: string };
  /** By when they need to hear. */
  task?: { text: string; due: string; time?: string; label: string };
}

/** An hour up to six with no more said is the afternoon's, as in a calendar's own words. */
const AT = /\b(?:am|a\.m\.|morning|0\d:\d\d)\b/i;

export function callOffer(m: ChatMessage, now = new Date()): CallOffer {
  const { call } = m;
  if (!call || call.kind !== 'message') return {};
  const sent = new Date(m.at), name = m.author.name;
  const words = [call.title, call.line, ...call.said.filter((l) => !l.mobius).map((l) => l.text)].filter((t): t is string => !!t).map((t) => dayFirst(inFigures(t)));
  const days = words.flatMap((t) => daysSaid(t, sent)), day = days.find((d) => d.due >= isoDay(now));
  // "By Thursday at 3" is when something is due, and no time to be somewhere.
  const time = words.flatMap((t) => { const due = daysSaid(t, sent); return saidTimes(t, sent, now).filter((s) => !due.some((d) => d.from < s.to && d.to > s.from)).map((s) => later(s, t.slice(s.from, s.to))); })[0];
  const about = [call.title, call.line].filter(Boolean).join('\n');
  return {
    ...(time ? { event: { draft: { title: name, start: time.start, end: time.end, notes: about }, label: `Add ${when(time.start, now)}` } } : {}),
    ...(day ? { task: { text: `Answer ${name}: ${call.title.replace(/[.\s]+$/, '')}`, due: day.due, ...(day.time ? { time: day.time } : {}), label: onTheHour(dayWords(day, now)) } } : {}),
  };
}

function later(s: { start: string; end: string }, said: string): { start: string; end: string } {
  const hour = Number(s.start.slice(11, 13));
  if (hour < 1 || hour > 6 || AT.test(said)) return s;
  const on = (iso: string) => `${iso.slice(0, 11)}${String(Number(iso.slice(11, 13)) + 12).padStart(2, '0')}${iso.slice(13)}`;
  return Number(s.end.slice(11, 13)) < 12 ? { start: on(s.start), end: on(s.end) } : s;
}

/** "Sunday 6 PM", "today 6:30 PM", "Jan 20 9 AM". */
function when(start: string, now: Date): string {
  const at = new Date(start), ahead = Math.round((localDate(isoDay(at)).getTime() - localDate(isoDay(now)).getTime()) / 86_400_000);
  const day = ahead === 0 ? 'today' : ahead === 1 ? 'tomorrow' : ahead > 0 && ahead < 7 ? formatWith(at, { weekday: 'long' }) : formatWith(at, { month: 'short', day: 'numeric' });
  return `${day} ${onTheHour(timeLabel(at))}`;
}
/** "6 PM" for "6:00 PM": a button says no more than it has to. */
const onTheHour = (words: string): string => words.replace(/:00(?=\s?[ap]m)/i, '');
