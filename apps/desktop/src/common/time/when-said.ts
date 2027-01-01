import type { TaskRepeat } from '@mobius/shared';
import { dayMonthOrder } from './dates';
import { WEEKDAY_KEYS } from './task-repeat';

/**
 * Days, spans of days and repeats said in words at the end of a new task or event, for Tasks, Calendar and the
 * launcher: "tomorrow", "1/20", "end of month", "Jan 5 to Jan 9", "every Sunday".
 */

const WEEKDAY: Record<string, number> = { sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, weds: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6 };
const MONTH: Record<string, number> = { jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7, sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11 };
const COUNT: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10 };
/** Days with a name and a date that never moves, as [month, day]. */
const NAMED: Record<string, [number, number]> = {
  'new year’s eve': [11, 31], 'new year’s day': [0, 1], 'valentine’s day': [1, 14], halloween: [9, 31],
  'christmas eve': [11, 24], 'christmas day': [11, 25], christmas: [11, 25], 'boxing day': [11, 26],
};

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plus = (now: Date, days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);

const DAY_NAME = Object.keys(WEEKDAY).join('|');
const MONTH_NAME = Object.keys(MONTH).join('|');
const NTH = '\\d{1,2}(?:st|nd|rd|th)?';
// "Friday, January 8, 2027": the day's name before the date, and the year after it, are part of it.
const DATE = `(?:today|tomorrow|tmrw|tmr|(?:next\\s+|this\\s+)?(?:${DAY_NAME})`
  + `|(?:(?:${DAY_NAME}),?\\s+)?(?:(?:${NTH}\\s+(?:${MONTH_NAME})\\.?|(?:${MONTH_NAME})\\.?\\s+${NTH})(?:,?\\s+20\\d{2})?|\\d{1,2}/\\d{1,2}(?:/(?:20)?\\d{2})?|20\\d{2}-\\d{2}-\\d{2}))`;
const NAMED_DAY = Object.keys(NAMED).join('|').replaceAll('’', "['’]?");
const PHRASE = new RegExp(
  `(?:^|\\s)(?:(due|by|on|for|at)\\s+)?(${DATE}|tonight|next week|next month|this weekend|the weekend|weekend`
  + `|in\\s+(?:\\d{1,3}|a|an|one|two|three|four|five|six|seven|ten)\\s+(?:days?|weeks?|months?)`
  + `|(?:the\\s+)?end of (?:the |this )?(?:day|week|month|year)|(?:the\\s+)?end of next month|the\\s+\\d{1,2}(?:st|nd|rd|th)|${NAMED_DAY})\\s*$`,
  'i',
);
const TO = '(?:\\s*[-–]\\s*|\\s+(?:to|until|till|through|thru)\\s+)';
const SPAN = new RegExp(`(?:^|\\s)(?:from\\s+)?(${DATE})${TO}(${DATE})\\s*$`, 'i');
/** "Jan 5-9" and "5 to 9 Jan": one month for both days. */
const SPAN_MONTH = new RegExp(`(?:^|\\s)(?:from\\s+)?(?:(${MONTH_NAME})\\s+(${NTH})${TO}(${NTH})|(${NTH})${TO}(${NTH})\\s+(${MONTH_NAME}))\\s*$`, 'i');
const DAY_LIST = `(?:${DAY_NAME})s?(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+|\\s*&\\s*)(?:${DAY_NAME})s?)*`;
const REPEAT = new RegExp(
  `(?:^|\\s)(?:every\\s+(?:(day|weekday|week|month|year)|(other|second|\\d{1,2}|two|three|four|five|six)\\s+(days?|weeks?|months?|years?|${DAY_NAME})|(${DAY_LIST}))`
  + `|on\\s+(weekdays|(?:${DAY_NAME})s(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+|\\s*&\\s*)(?:${DAY_NAME})s)*))\\s*$`,
  'i',
);
/** "on the 1st of every month", "every month on the 1st". */
const MONTHLY = /(?:^|\s)(?:on\s+)?(?:the\s+(\d{1,2})(?:st|nd|rd|th)\s+(?:of\s+)?every\s+month|every\s+month\s+on\s+the\s+(\d{1,2})(?:st|nd|rd|th))\s*$/i;

/** The year the person means when they say none: this one, or the next if the day has passed. */
function coming(now: Date, month: number, day: number): Date | null {
  const date = new Date(now.getFullYear(), month, day);
  if (date.getMonth() !== month || day < 1) return null;
  return isoDay(date) < isoDay(now) ? new Date(now.getFullYear() + 1, month, day) : date;
}

/** The day of the week said before a date ("Monday December 28"), or null. */
const weekdayOf = (phrase: string): number | null => {
  const m = new RegExp(`^(${DAY_NAME}),?\\s+\\S`, 'i').exec(phrase.trim());
  return m ? WEEKDAY[m[1]!.toLowerCase()]! : null;
};
/** As `coming`, but a day of the week said with it tells the year: "Monday December 28", said two days after it, is that Monday. */
function comingOn(now: Date, month: number, day: number, weekday: number | null): Date | null {
  const date = coming(now, month, day);
  if (!date || weekday === null || date.getDay() === weekday) return date;
  const last = new Date(date.getFullYear() - 1, month, day);
  return last.getMonth() === month && last.getDay() === weekday ? last : date;
}
/** What a day of the week said with a date tells about it: the day has been (`gone`), or the two don't match (`odd`, in words to show). */
function toldBy(phrase: string, date: Date, now: Date): Pick<WhenSaid, 'gone' | 'odd'> {
  const weekday = weekdayOf(phrase);
  if (weekday === null) return {};
  if (date.getDay() !== weekday) return { odd: `${date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })} is a ${date.toLocaleDateString(undefined, { weekday: 'long' })}` };
  return isoDay(date) < isoDay(now) ? { gone: true } : {};
}

/** The next month's day of this number, today counted ("the 15th"). */
function comingNth(now: Date, day: number): Date | null {
  if (day < 1 || day > 31) return null;
  for (let k = 0; k < 3; k += 1) {
    const date = new Date(now.getFullYear(), now.getMonth() + k, day);
    if (date.getDate() === day && isoDay(date) >= isoDay(now)) return date;
  }
  return null;
}

/** The day one phrase means. */
function dayOf(phrase: string, now: Date): Date | null {
  const said = phrase.toLowerCase().replace(/\s+/g, ' ').replace(/^the (?=end|weekend)/, '');
  if (said === 'today' || said === 'tonight' || said === 'end of day' || / (?:the|this) day$/.test(said)) return plus(now, 0);
  if (said === 'tomorrow' || said === 'tmrw' || said === 'tmr') return plus(now, 1);
  if (said === 'next week') return plus(now, ((8 - now.getDay()) % 7) || 7);
  if (said === 'next month') return new Date(now.getFullYear(), now.getMonth() + 1, 1);
  if (said.endsWith('weekend')) return plus(now, now.getDay() === 0 ? 0 : 6 - now.getDay());
  if (said.startsWith('end of ')) {
    if (said.endsWith('next month')) return new Date(now.getFullYear(), now.getMonth() + 2, 0);
    if (said.endsWith('month')) return new Date(now.getFullYear(), now.getMonth() + 1, 0);
    if (said.endsWith('year')) return new Date(now.getFullYear(), 11, 31);
    // The working week's end; said on a weekend, the coming one's.
    return plus(now, (5 - now.getDay() + 7) % 7);
  }
  if (said.startsWith('in ')) {
    const [, n, unit] = said.split(' ');
    const k = COUNT[n!] ?? Number(n);
    return unit!.startsWith('day') ? plus(now, k) : unit!.startsWith('week') ? plus(now, 7 * k) : new Date(now.getFullYear(), now.getMonth() + k, now.getDate());
  }
  const named = NAMED[said] ?? NAMED[said.replace("'", '’')] ?? NAMED[said.replace(/^(new year|valentine)s /, '$1’s ')];
  if (named) return coming(now, named[0], named[1]);
  const nth = /^the (\d{1,2})/.exec(said);
  if (nth) return comingNth(now, Number(nth[1]));
  const word = said.replace(/^(next|this) /, '');
  if (word in WEEKDAY) return plus(now, ((WEEKDAY[word]! - now.getDay() + 7) % 7) || 7);
  const iso = /(20\d{2})-(\d{2})-(\d{2})$/.exec(said);
  if (iso) { const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])); return d.getMonth() === Number(iso[2]) - 1 ? d : null; }
  const slashed = /(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(said);
  if (slashed) {
    let [a, b] = [Number(slashed[1]), Number(slashed[2])];
    if (a === 24 && b === 7) return null; // "Open 24/7" is not a day.
    // As the computer writes dates; the other way round when only that is a day ("20/1" in the United States).
    if (dayMonthOrder() === 'dm') [a, b] = [b, a];
    if (a > 12) [a, b] = [b, a];
    if (a < 1 || a > 12) return null;
    if (!slashed[3]) return comingOn(now, a - 1, b, weekdayOf(said));
    const date = new Date(Number(slashed[3].slice(-2)) + 2000, a - 1, b);
    return date.getMonth() === a - 1 ? date : null;
  }
  const num = Number(/\d+/.exec(said)?.[0]);
  const month = MONTH[said.split(/[ ,.]+/).find((w) => w in MONTH) ?? ''];
  if (month === undefined || !num) return null;
  const year = / (20\d{2})$/.exec(said)?.[1];
  if (!year) return comingOn(now, month, num, weekdayOf(said));
  const date = new Date(Number(year), month, num);
  return date.getMonth() === month ? date : null;
}

/** Days from one to another said last ("Jan 5 to Jan 9", "Jan 5-9", "mon to wed"). */
function spanSaid(text: string, now: Date): ({ text: string; from: Date; to: Date; phrase: string } & Pick<WhenSaid, 'gone' | 'odd'>) | null {
  const month = SPAN_MONTH.exec(text);
  const m = month ?? SPAN.exec(text);
  if (!m) return null;
  const [first, last] = month
    ? month[1] ? [`${month[1]} ${month[2]}`, `${month[1]} ${month[3]}`] : [`${month[4]} ${month[6]}`, `${month[5]} ${month[6]}`]
    : [m[1]!, m[2]!];
  let from = dayOf(first, now);
  let to = dayOf(last, now);
  if (!from || !to) return null;
  if (to < from) {
    const weekday = last.toLowerCase().replace(/^(next|this)\s+/, '') in WEEKDAY;
    if (weekday) while (to < from) to = plus(to, 7);
    // Already begun: "Jan 5 to Jan 9" said on the 7th.
    else from = new Date(from.getFullYear() - 1, from.getMonth(), from.getDate());
  }
  // "Mon Dec 28 to Dec 29", said after both: the first one's day of the week tells the year of the second as well.
  const before = new Date(to.getFullYear() - 1, to.getMonth(), to.getDate());
  if (before >= from && !/20\d{2}/.test(last)) to = before;
  const rest = text.slice(0, m.index).trim();
  return rest && from <= to ? { text: rest, from, to, phrase: m[0].trim(), ...toldBy(last, to, now), ...toldBy(first, from, now) } : null;
}

/** One day said last. */
function daySaid(text: string, now: Date): ({ text: string; date: Date; phrase: string } & Pick<WhenSaid, 'gone' | 'odd'>) | null {
  const m = PHRASE.exec(text);
  if (!m) return null;
  const rest = text.slice(0, m.index).trim();
  const lead = m[1]?.toLowerCase();
  const said = m[2]!.toLowerCase().replace(/\s+/g, ' ');
  // "until Friday" is not a day it falls on.
  if (!rest || /\s(?:until|till|since|before|after|from|through|every|each)$/i.test(rest) || /^(?:every|each)$/i.test(rest)) return null;
  // "Presents for Christmas", "The book on Halloween's history" and "Row the 5th" keep their words: what a day is for is part of the name.
  const named = new RegExp(`^(?:${NAMED_DAY})$`, 'i').test(said);
  if (named && (lead === 'for' || (said === 'christmas' && !lead))) return null;
  if (/^the \d/.test(said) && !lead) return null;
  if (lead === 'at' && !named && !/end of/.test(said)) return null;
  const date = dayOf(said, now);
  return date && { text: rest, date, phrase: m[0].trim(), ...toldBy(said, date, now) };
}

/** A repeat said last. `on`: the days of the week it falls on (Sunday = 0), when it names them. */
function repeatSaid(text: string, now: Date): { text: string; repeat: TaskRepeat; first: Date; fixed: boolean; phrase: string } | null {
  const monthly = MONTHLY.exec(text);
  if (monthly) {
    const rest = text.slice(0, monthly.index).trim();
    const first = comingNth(now, Number(monthly[1] ?? monthly[2]));
    return rest && first ? { text: rest, repeat: 'month', first, fixed: true, phrase: monthly[0].trim() } : null;
  }
  const m = REPEAT.exec(text);
  if (!m) return null;
  const rest = text.slice(0, m.index).trim();
  if (!rest) return null;
  const phrase = m[0].trim();
  // Today counts: "every Friday", said on a Friday, starts today.
  const firstOn = (days: readonly number[]) => { for (let k = 0; k < 7; k += 1) if (days.includes(plus(now, k).getDay())) return plus(now, k); return plus(now, 0); };
  const whole = m[1]?.toLowerCase();
  if (whole === 'weekday' || m[5]?.toLowerCase() === 'weekdays') return { text: rest, repeat: 'weekday', first: firstOn([1, 2, 3, 4, 5]), fixed: true, phrase };
  if (whole) return { text: rest, repeat: whole, first: plus(now, 0), fixed: false, phrase };
  if (m[2]) {
    const said = m[2].toLowerCase();
    const n = said === 'other' || said === 'second' ? 2 : COUNT[said] ?? Number(said);
    const unit = m[3]!.toLowerCase();
    if (unit in WEEKDAY) return n === 2 ? { text: rest, repeat: '2 weeks', first: firstOn([WEEKDAY[unit]!]), fixed: true, phrase } : null;
    if (n < 1) return null;
    const one = unit.replace(/s$/, '');
    return { text: rest, repeat: n === 1 ? one : `${n} ${one}s`, first: plus(now, 0), fixed: false, phrase };
  }
  const days = [...new Set((m[4] ?? m[5])!.toLowerCase().split(/\s*(?:,|&|\band\b)\s*/).filter(Boolean).map((w) => WEEKDAY[w] ?? WEEKDAY[w.replace(/s$/, '')]!))];
  const monday0 = days.map((d) => (d + 6) % 7).sort((a, b) => a - b);
  return { text: rest, repeat: monday0.length === 7 ? 'day' : monday0.map((d) => WEEKDAY_KEYS[d]).join(', '), first: firstOn(days), fixed: true, phrase };
}

/** What was said about when: the words without it, the (first) day, the last day of a span, and how it repeats. */
export interface WhenSaid {
  text: string; due: string; phrase: string; to?: string; repeat?: TaskRepeat;
  /** The day has been, and is meant: the day of the week said with it fits. */
  gone?: true;
  /** The day of the week said is not that day's: what it is, to show. */
  odd?: string;
}
const told = ({ gone, odd }: Pick<WhenSaid, 'gone' | 'odd'>) => ({ ...(gone ? { gone } : {}), ...(odd ? { odd } : {}) });

/**
 * A date said in words at the end of a new task ("Call Sam tomorrow", "Pay rent by fri", "Book flights 12 dec", "Water
 * plants every Sunday"): the words without it, and the day it means. Nothing when there is no such phrase, or nothing
 * would be left.
 */
export function parseWhen(text: string, now: Date): WhenSaid | null {
  const span = spanSaid(text, now);
  if (span) return { text: span.text, due: isoDay(span.from), to: isoDay(span.to), phrase: span.phrase, ...told(span) };
  // A repeat can come after its first day or before it: "Rent jan 1 every month", "Mum's birthday every year on 3 march".
  const again = repeatSaid(text, now);
  if (again) {
    const start = again.fixed ? null : daySaid(again.text, now);
    if (start) return { text: start.text, due: isoDay(start.date), repeat: again.repeat, phrase: `${start.phrase} ${again.phrase}`, ...told(start) };
    return { text: again.text, due: isoDay(again.first), repeat: again.repeat, phrase: again.phrase };
  }
  const day = daySaid(text, now);
  if (!day) return null;
  const before = repeatSaid(day.text, now);
  if (before && !before.fixed) return { text: before.text, due: isoDay(day.date), repeat: before.repeat, phrase: `${before.phrase} ${day.phrase}`, ...told(day) };
  return { text: day.text, due: isoDay(day.date), phrase: day.phrase, ...told(day) };
}
