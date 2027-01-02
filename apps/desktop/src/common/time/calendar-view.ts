import { formatWith, timeLabel as timeOf, weekStart as computerWeekStart } from './dates';
import type { CalendarAnswer, CalendarDraft, CalendarEvent, CalendarPerson, CalendarWith, RepeatScope } from '@mobius/shared';
import { readRepeat } from './task-repeat';
import { isRule, ruleWords, writeRule } from './calendar-rule';
import type { WhenSaid } from './when-said';

/** What the Calendar app shows: one day, a week (Monday first), or a month as whole weeks. */
/** `agenda`: the coming weeks as a list, day by day, as Google's Schedule and Fantastical's list. */
export type CalendarMode = 'day' | 'week' | 'month' | 'year' | 'agenda';
/** How many days the Agenda lists from the day it starts on. */
export const AGENDA_DAYS = 30;

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, read as local time. */
export function localDate(text: string): Date {
  const [day = '', time = '00:00'] = text.split('T');
  const [y, m, d] = day.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1, h ?? 0, min ?? 0);
}
export const isoTime = (d: Date) => `${isoDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const sameDay = (a: Date, b: Date) => isoDay(a) === isoDay(b);

/** The week around `d` starts on `first` (0 Sunday, 1 Monday, 6 Saturday): the day chosen in Calendar's view settings, else the computer's. */
export function weekStart(d: Date, first = firstWeekday()): Date {
  return addDays(d, -((d.getDay() - first + 7) % 7));
}
const weekend = (d: Date) => d.getDay() === 0 || d.getDay() === 6;

/** The days on screen for a view around `anchor`. A month is the whole weeks that hold it, Monday first; a year is every day of it. */
export function daysFor(mode: CalendarMode, anchor: Date, everyDay = false): Date[] {
  if (mode === 'day') return [addDays(anchor, 0)];
  if (mode === 'agenda') return Array.from({ length: AGENDA_DAYS }, (_, i) => addDays(anchor, i));
  if (mode === 'year') {
    const year: Date[] = [];
    for (let d = new Date(anchor.getFullYear(), 0, 1); d.getFullYear() === anchor.getFullYear(); d = addDays(d, 1)) year.push(d);
    return year;
  }
  // Hiding weekends drops Saturday and Sunday from Week and Month, as Google and Outlook do; Day still shows any day.
  const kept = (days: Date[]) => (everyDay || calendarPrefs().weekends ? days : days.filter((d) => !weekend(d)));
  if (mode === 'week') return kept(Array.from({ length: 7 }, (_, i) => addDays(weekStart(anchor), i)));
  const first = weekStart(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
  const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  const days: Date[] = [];
  for (let d = first; d <= last || days.length % 7 !== 0; d = addDays(d, 1)) days.push(d);
  return kept(days);
}

/** Columns a week takes in Week and Month: 7, or 5 with weekends hidden. */
export const weekColumns = () => (calendarPrefs().weekends ? 7 : 5);

/** How Calendar lays out weeks and hours, kept on this computer: the first day of the week (null: the computer's),
 *  whether weekends show, week numbers, and a second time zone down the hours (an IANA name, '' for none). */
export interface CalendarPrefs {
  firstDay: 0 | 1 | 6 | null; weekends: boolean; weekNumbers: boolean; zone: string;
  /** A new event's length in minutes, when nothing says how long. */
  length: number;
  /** Working hours, in minutes from midnight, and the days they are on (0 Sunday): the rest of the day is shaded. */
  workStart: number; workEnd: number; workDays: readonly number[];
}
/** The lengths a new event can start with. */
export const EVENT_LENGTHS = [15, 30, 45, 60, 90, 120] as const;
/** Working hours' choices, on the half hour from 5 am to 11 pm. */
export const WORK_TIMES: readonly number[] = Array.from({ length: 37 }, (_, i) => 5 * 60 + i * 30);
const PREFS_KEY = 'mobius.calendar.view';
const PREFS_EVENT = 'mobius:calendar-view';
export const PREFS_DEFAULT: CalendarPrefs = { firstDay: null, weekends: true, weekNumbers: false, zone: '', length: 60, workStart: 9 * 60, workEnd: 17 * 60, workDays: [1, 2, 3, 4, 5] };
let prefsNow: CalendarPrefs | null = null;
/** Reads stored settings, keeping only values Calendar understands. */
export function readCalendarPrefs(text: string | null): CalendarPrefs {
  try {
    const v = JSON.parse(text ?? '{}') as Record<string, unknown>;
    return {
      firstDay: v.firstDay === 0 || v.firstDay === 1 || v.firstDay === 6 ? v.firstDay : null,
      weekends: v.weekends !== false,
      weekNumbers: v.weekNumbers === true,
      zone: typeof v.zone === 'string' && knownZone(v.zone) ? v.zone : '',
      length: (EVENT_LENGTHS as readonly unknown[]).includes(v.length) ? (v.length as number) : 60,
      ...workHours(v.workStart, v.workEnd),
      workDays: Array.isArray(v.workDays) && v.workDays.every((d) => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6) ? [...new Set(v.workDays as number[])].sort() : PREFS_DEFAULT.workDays,
    };
  } catch { return { ...PREFS_DEFAULT }; }
}
/** Working hours as kept, or 9 to 5 when they are not a real span of the day. */
function workHours(start: unknown, end: unknown): { workStart: number; workEnd: number } {
  const ok = (v: unknown): v is number => typeof v === 'number' && WORK_TIMES.includes(v);
  return ok(start) && ok(end) && start < end ? { workStart: start, workEnd: end } : { workStart: PREFS_DEFAULT.workStart, workEnd: PREFS_DEFAULT.workEnd };
}
/** A length in words: "30 minutes", "1 hour", "1.5 hours". */
export const eventLengthLabel = (m: number): string => (m < 60 ? `${m} minutes` : m === 60 ? '1 hour' : `${m / 60} hours`);
/** Working weeks people keep, as a choice of one. */
export const WORK_WEEKS: readonly { id: string; label: string; days: readonly number[] }[] = [
  { id: 'mon-fri', label: 'Monday to Friday', days: [1, 2, 3, 4, 5] }, { id: 'sun-thu', label: 'Sunday to Thursday', days: [0, 1, 2, 3, 4] },
  { id: 'mon-sat', label: 'Monday to Saturday', days: [1, 2, 3, 4, 5, 6] }, { id: 'all', label: 'Every day', days: [0, 1, 2, 3, 4, 5, 6] },
];
/** Which of WORK_WEEKS these days are (Monday to Friday when none). */
export const workWeekOf = (days: readonly number[]): string => WORK_WEEKS.find((w) => w.days.join(',') === days.join(','))?.id ?? 'mon-fri';
/** A new event's length in milliseconds, as set. */
export const eventLengthMs = (): number => calendarPrefs().length * 60_000;
/** Whether `minutes` past midnight on weekday `day` is outside working hours. */
export const offHours = (day: number, minutes: number, p: Pick<CalendarPrefs, 'workStart' | 'workEnd' | 'workDays'> = calendarPrefs()): boolean => !p.workDays.includes(day) || minutes < p.workStart || minutes >= p.workEnd;
/** The time a working-hours choice shows ("9:00 am" in this computer's way). */
export function workTimeLabel(minutes: number): string {
  const d = new Date(2026, 0, 5, Math.floor(minutes / 60), minutes % 60);
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}
export function calendarPrefs(): CalendarPrefs {
  if (prefsNow) return prefsNow;
  try { prefsNow = readCalendarPrefs(typeof window === 'undefined' ? null : window.localStorage.getItem(PREFS_KEY)); } catch { prefsNow = { ...PREFS_DEFAULT }; }
  return prefsNow;
}
export function setCalendarPrefs(change: Partial<CalendarPrefs>): void {
  prefsNow = { ...calendarPrefs(), ...change };
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefsNow)); } catch { /* Not kept. */ }
  window.dispatchEvent(new Event(PREFS_EVENT));
}
export const onCalendarPrefs = (listener: () => void): (() => void) => { window.addEventListener(PREFS_EVENT, listener); return () => window.removeEventListener(PREFS_EVENT, listener); };
/** The first day of the week Calendar uses: 0 Sunday, 1 Monday, 6 Saturday. */
export const firstWeekday = (): number => calendarPrefs().firstDay ?? computerWeekStart();

/** True for a time zone this computer knows, such as "Europe/London". */
export function knownZone(zone: string): boolean {
  if (!zone) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; }
}
/** Minutes `zone` is ahead of this computer's clock at `at` (negative when behind). */
export function zoneLead(zone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const there = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour') % 24, n('minute'));
  const here = Date.UTC(at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes());
  return Math.round((there - here) / 60_000);
}
/** A zone's short name on a day: "GMT", "PST", or "GMT+5:30" where it has no letters. */
export function zoneShort(zone: string | undefined, at: Date): string {
  const part = new Intl.DateTimeFormat(undefined, { timeZone: zone, timeZoneName: 'short' }).formatToParts(at).find((p) => p.type === 'timeZoneName');
  return part?.value ?? zone ?? '';
}
/** Each hour of `day` on this computer's clock as it reads in `zone`: "9 AM" on the hour, "9:30 AM" where the zone is half an hour off. */
export function zoneHours(zone: string, day: Date): string[] {
  return Array.from({ length: 24 }, (_, h) => {
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h);
    const there = new Date(at.getTime() + zoneLead(zone, at) * 60_000);
    return there.getMinutes() === 0 ? hourLabel(there.getHours()) : timeOf(there);
  });
}
/** The zones to choose from, by their city: "London · Europe". */
export function zoneChoices(): { value: string; label: string }[] {
  const all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? ['UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Shanghai', 'Asia/Tokyo', 'Australia/Sydney'];
  return all.map((z) => {
    const parts = z.split('/');
    const city = parts[parts.length - 1]!.replace(/_/g, ' ');
    return { value: z, label: parts.length > 1 ? `${city} · ${parts[0]}` : city };
  }).sort((a, b) => a.label.localeCompare(b.label));
}

/** Back or forward by one day, week, month or year. */
export function step(mode: CalendarMode, anchor: Date, by: 1 | -1): Date {
  if (mode === 'day') return addDays(anchor, by);
  if (mode === 'week') return addDays(anchor, 7 * by);
  if (mode === 'agenda') return addDays(anchor, AGENDA_DAYS * by);
  // The 31st into a month without one lands on its last day, and 29 February into a year without one on the 28th.
  const target = new Date(anchor.getFullYear() + (mode === 'year' ? by : 0), anchor.getMonth() + (mode === 'year' ? 0 : by), 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return new Date(target.getFullYear(), target.getMonth(), Math.min(anchor.getDate(), lastDay));
}

/** The heading: "November 2026", the day itself in Day view, or "2026" in Year view. A week across two months names both. */
export function heading(mode: CalendarMode, anchor: Date, locale?: string): string {
  // Written as this computer writes dates, unless a test names a locale.
  const say = (d: Date, o: Intl.DateTimeFormatOptions) => (locale ? d.toLocaleDateString(locale, o) : formatWith(d, o));
  if (mode === 'day') return say(anchor, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  if (mode === 'year') return say(anchor, { year: 'numeric' });
  if (mode === 'agenda') return rangeLabel('agenda', anchor, locale);
  const month = (d: Date) => say(d, { month: 'long', year: 'numeric' });
  if (mode === 'week') {
    const days = daysFor('week', anchor);
    const [a, b] = [days[0]!, days[days.length - 1]!];
    if (a.getMonth() === b.getMonth()) return month(a);
    if (a.getFullYear() === b.getFullYear()) return `${say(a, { month: 'short' })} – ${say(b, { month: 'short', year: 'numeric' })}`;
    return `${say(a, { month: 'short', year: 'numeric' })} – ${say(b, { month: 'short', year: 'numeric' })}`;
  }
  return month(anchor);
}

/** "9:00", "13:30": the 24-hour clock, as on the design. */
/** A time of an event, as this computer keeps its clock: "13:30" or "1:30 PM". */
/** The range shown, for the grey words beside "Calendar": "Sun, Nov 22", "Nov 16 – 22", "Nov 30 – Dec 6", "November 2026", "2026". */
export function rangeLabel(mode: CalendarMode, anchor: Date, locale?: string): string {
  const say = (d: Date, o: Intl.DateTimeFormatOptions) => (locale ? d.toLocaleDateString(locale, o) : formatWith(d, o));
  if (mode === 'day') return say(anchor, { weekday: 'short', day: 'numeric', month: 'short' });
  if (mode === 'month') return say(anchor, { month: 'long', year: 'numeric' });
  if (mode === 'year') return say(anchor, { year: 'numeric' });
  const days = daysFor(mode === 'agenda' ? 'agenda' : 'week', anchor);
  const [a, b] = [days[0]!, days[days.length - 1]!];
  const md = (d: Date) => say(d, { month: 'short', day: 'numeric' });
  const tail = a.getMonth() === b.getMonth() ? say(b, { day: 'numeric' }) : md(b);
  return `${md(a)} – ${tail}${a.getFullYear() === new Date().getFullYear() && b.getFullYear() === a.getFullYear() ? '' : `, ${say(b, { year: 'numeric' })}`}`;
}
export const clock = (text: string) => timeOf(localDate(text));
/** Whether this computer's clock is the 12-hour one, with AM and PM. */
export const twelveHour = () => !timeOf(new Date(2000, 0, 1, 13)).includes('13');
/** An hour in the day's margin: "13:00", or "1 PM" on the 12-hour clock, as Calendar writes it. */
export const hourLabel = (h: number) => (twelveHour() ? formatWith(new Date(2000, 0, 1, h), { hour: 'numeric' }) : timeOf(new Date(2000, 0, 1, h)));

/** The events that cover a day without a time on it: all-day ones, and timed ones that run through the whole day. */
export function allDayOn(events: readonly CalendarEvent[], day: Date): CalendarEvent[] {
  const start = day.getTime();
  const end = addDays(day, 1).getTime();
  return onDay(events, day).filter((e) => {
    const s = localDate(e.start).getTime();
    const f = localDate(e.end).getTime();
    if (e.allDay) return s < end && f > start;
    return s <= start && f >= end;
  });
}

export interface Placed { event: CalendarEvent; top: number; height: number; column: number; columns: number }

/**
 * The timed events of a day, in minutes from midnight, side by side where they overlap: each group of events that
 * overlap one another shares the width in columns, the way calendars draw them. Events that run past midnight are cut
 * at the day's edge; ones shorter than `minimum` minutes are drawn that tall so they can be read and clicked.
 */
export function placeDay(events: readonly CalendarEvent[], day: Date, minimum = 20): Placed[] {
  const dayStart = day.getTime();
  const dayEnd = addDays(day, 1).getTime();
  const minutes = (t: number) => (t - dayStart) / 60000;
  const timed = onDay(events, day)
    .filter((e) => !e.allDay)
    .map((event) => ({ event, s: localDate(event.start).getTime(), f: localDate(event.end).getTime() }))
    .filter(({ s, f }) => (s < dayEnd && f > dayStart) || (s === f && s >= dayStart && s < dayEnd))
    .filter(({ s, f }) => !(s <= dayStart && f >= dayEnd))
    .map(({ event, s, f }) => {
      const top = Math.max(0, minutes(s));
      const bottom = Math.min(24 * 60, minutes(f));
      return { event, top, height: Math.max(minimum, bottom - top) };
    })
    .sort((a, b) => a.top - b.top || b.height - a.height);
  const placed: Placed[] = [];
  let group: Placed[] = [];
  let groupEnd = -1;
  const close = () => { const columns = Math.max(0, ...group.map((p) => p.column)) + 1; group.forEach((p) => { p.columns = columns; }); group = []; };
  for (const t of timed) {
    if (t.top >= groupEnd) { close(); groupEnd = -1; }
    // The first column whose last event has ended.
    let column = 0;
    while (group.some((p) => p.column === column && p.top + p.height > t.top)) column += 1;
    const p: Placed = { ...t, column, columns: 1 };
    group.push(p);
    placed.push(p);
    groupEnd = Math.max(groupEnd, t.top + t.height);
  }
  close();
  return placed;
}

const byDays = new WeakMap<readonly CalendarEvent[], { days: Map<string, number[]>; long: number[] }>();
/** Longer than this, an event is looked at for every day instead of being written down under each of its days. */
const LONG_DAYS = 400;
/**
 * Which events are on which day, worked out once for a list: Year asks for every day of it, and looking through all the
 * events each time held the window for seconds.
 */
function daysOfEvents(events: readonly CalendarEvent[]): { days: Map<string, number[]>; long: number[] } {
  const had = byDays.get(events);
  if (had) return had;
  const days = new Map<string, number[]>();
  const long: number[] = [];
  events.forEach((e, at) => {
    const from = localDate(e.start);
    const f = localDate(e.end).getTime();
    if (f - from.getTime() > LONG_DAYS * 86_400_000) { long.push(at); return; }
    const first = addDays(from, 0);
    for (let d = first; d.getTime() < f || (d === first && from.getTime() === f); d = addDays(d, 1)) {
      const key = isoDay(d);
      const on = days.get(key);
      if (on) on.push(at); else days.set(key, [at]);
    }
  });
  const made = { days, long };
  byDays.set(events, made);
  return made;
}

/** Events that start on or cover a day, in the order they are in. */
function onDay(events: readonly CalendarEvent[], day: Date): CalendarEvent[] {
  const { days, long } = daysOfEvents(events);
  const start = addDays(day, 0).getTime();
  const end = addDays(day, 1).getTime();
  const all = long.filter((at) => localDate(events[at]!.start).getTime() < end && localDate(events[at]!.end).getTime() > start);
  return [...(days.get(isoDay(day)) ?? []), ...all].sort((a, b) => a - b).map((at) => events[at]!);
}

/** Events that start on or cover a day, all-day ones first: what a month cell lists. The whole day, whatever time `day` carries: "today" asked at 7 pm still has its morning. */
export function eventsOn(events: readonly CalendarEvent[], day: Date): CalendarEvent[] {
  return onDay(events, day).sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));
}

/** When the working day ends, for the Glance's free time. */
export const DAY_ENDS_AT = 18;

/**
 * What the Mobius panel's Glance says about the rest of today: how many timed events are still to come or under way,
 * when the next one starts, and the free time between now and the end of the working day, 6 pm (left out once the
 * working day is over). All-day events take no time.
 */
/** A length the glance's narrow column fits: "45 m", "6 h", "14 h 14 m". */
export function shortLength(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} m`;
  const rest = m % 60;
  return rest ? `${Math.floor(m / 60)} h ${rest} m` : `${Math.floor(m / 60)} h`;
}

export function calendarGlance(events: readonly CalendarEvent[], now: Date): { label: string; value: string | null }[] {
  const at = now.getTime();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), DAY_ENDS_AT).getTime();
  const timed = eventsOn(events, now)
    .filter((e) => !e.allDay)
    .map((e) => ({ e, s: localDate(e.start).getTime(), f: localDate(e.end).getTime() }))
    .filter(({ f }) => f > at)
    .sort((a, b) => a.s - b.s);
  const next = timed.find(({ s }) => s >= at);
  let free: string | null = null;
  if (end > at) {
    let busy = 0;
    let reach = at;
    for (const { s, f } of timed) {
      const from = Math.max(s, reach);
      const to = Math.min(f, end);
      if (to > from) { busy += to - from; reach = to; }
    }
    free = shortLength((end - at - busy) / 60000);
  }
  // Nothing left: one plain fact, not a zero in a box. The card is "Rest of today", so it doesn't say today again.
  if (timed.length === 0) return [{ label: 'Next', value: 'Nothing else' }, { label: 'Free time', value: free }];
  return [
    { label: 'Still to come', value: String(timed.length) },
    { label: 'Next', value: next ? clock(next.e.start) : 'Nothing' },
    { label: 'Free time', value: free },
  ];
}

/** A colour for each calendar, by its place in the list, the same everywhere it is drawn. */
// Neighbours are far apart in hue, so the first calendars never look alike, and Mobius's colour, Mobius's own colour, comes last.
export const PALETTE = ['#0a84ff', '#ff9f0a', '#34c759', '#af52de', '#ff3b30', '#00a3a3', '#a2845e', '#5856d6'];
/** The palette's colours by name, for the calendar menu's Colour choices. */
export const PALETTE_NAMES = ['Blue', 'Orange', 'Green', 'Purple', 'Red', 'Teal', 'Brown', 'Indigo'] as const;
const COLORS_KEY = 'mobius.calendar.colors';
const COLORS_EVENT = 'mobius:calendar-colors';
let chosenColors: Record<string, string> | null = null;
const colorsChosen = (): Record<string, string> => {
  if (chosenColors) return chosenColors;
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(COLORS_KEY) ?? '{}');
    chosenColors = v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && PALETTE.includes(e[1]))) : {};
  } catch { chosenColors = {}; }
  return chosenColors;
};
/** A calendar's colour: the one the person chose for it (kept on this computer, as Apple Calendar does), else its place in the palette. */
// A calendar not in the list (Birthdays, made from Contacts) gets a colour from its name, so it is not the first one's.
const nameIndex = (name: string) => [...name].reduce((n, c) => n + c.charCodeAt(0), 0);
export const calendarColor = (calendars: readonly string[], name: string) => colorsChosen()[name] ?? PALETTE[(calendars.includes(name) ? calendars.indexOf(name) : nameIndex(name)) % PALETTE.length]!;
/** Choose a calendar's colour (null: back to its own); `rename` moves a choice to a calendar's new name. */
export function setCalendarColor(name: string, color: string | null, rename?: string): void {
  const next = { ...colorsChosen() };
  const kept = next[name];
  delete next[name];
  if (rename !== undefined) { if (kept) next[rename] = kept; } else if (color) next[name] = color;
  chosenColors = next;
  try { window.localStorage.setItem(COLORS_KEY, JSON.stringify(next)); } catch { /* Not kept. */ }
  window.dispatchEvent(new Event(COLORS_EVENT));
}
/** Whether the person has chosen a colour for this calendar on this computer. */
export const hasChosenColor = (name: string): boolean => name in colorsChosen();
export const onCalendarColors = (listener: () => void): (() => void) => { window.addEventListener(COLORS_EVENT, listener); return () => window.removeEventListener(COLORS_EVENT, listener); };

/** Which calendars are hidden, per device. */
const HIDDEN_KEY = 'mobius.calendar.hidden';
export function hiddenCalendars(): Set<string> {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(HIDDEN_KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((n): n is string => typeof n === 'string') : []);
  } catch {
    return new Set();
  }
}
export function keepHidden(hidden: ReadonlySet<string>): void {
  try { window.localStorage.setItem(HIDDEN_KEY, JSON.stringify([...hidden])); } catch { /* Not kept. */ }
}

/** The ways an event can repeat, as the editor offers them; `''` is Never. */
export const REPEAT_OPTIONS: readonly { id: string; name: string }[] = [
  { id: '', name: 'Never' },
  { id: 'daily', name: 'Every day' },
  { id: 'weekdays', name: 'Every weekday' },
  { id: 'weekly', name: 'Every week' },
  { id: 'biweekly', name: 'Every 2 weeks' },
  { id: 'monthly', name: 'Every month' },
  { id: 'yearly', name: 'Every year' },
];

/** A repeat in words: one of REPEAT_OPTIONS, or a rule ("Every week on Mon, Wed"). */
export const repeatLabel = (repeat: string): string => (isRule(repeat) ? ruleWords(repeat) : REPEAT_OPTIONS.find((o) => o.id !== '' && o.id === repeat)?.name ?? 'Repeats');

/** Minutes from midnight, rounded to the nearest `snap` and kept inside the day. */
export const snapMinutes = (minutes: number, snap = 15) => Math.max(0, Math.min(24 * 60, Math.round(minutes / snap) * snap));
/** A local time `minutes` after the start of `day`. */
export const atMinutes = (day: Date, minutes: number) => isoTime(new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes));

/**
 * Where a dragged timed event lands: moved by whole days and snapped minutes, keeping its length; or, resizing, only
 * its end changes (never shorter than one snap).
 */
export function dragged(event: { start: string; end: string }, byDays: number, byMinutes: number, resize: boolean, snap = 15): { start: string; end: string } {
  const s = localDate(event.start);
  const f = localDate(event.end);
  if (resize) {
    const end = new Date(f.getTime() + Math.round(byMinutes / snap) * snap * 60_000);
    return { start: event.start, end: isoTime(new Date(Math.max(end.getTime(), s.getTime() + snap * 60_000))) };
  }
  // Days are added on the calendar, not as 24 hours, so a move across a clock change keeps the time.
  const move = (d: Date) => { const t = new Date(d.getTime() + Math.round(byMinutes / snap) * snap * 60_000); return new Date(t.getFullYear(), t.getMonth(), t.getDate() + byDays, t.getHours(), t.getMinutes()); };
  return { start: isoTime(move(s)), end: isoTime(move(f)) };
}

const HOUR = '(noon|midday|midnight|(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|a\\.m\\.|p\\.m\\.)?)';
const TIME = new RegExp(`(?:^|\\s)(?:(?:at|from)\\s+|@\\s*)?${HOUR}(?:\\s*(?:-|–|to|until|till)\\s*${HOUR})?\\s*$`, 'i');
const BETWEEN = new RegExp(`(?:^|\\s)between\\s+${HOUR}\\s+and\\s+${HOUR}\\s*$`, 'i');
/** A part of a day said last, and the hours it is when nothing closer is said: "Wednesday afternoon", "in the morning". */
const PART = /(?:^|\s)(in\s+the\s+|this\s+|at\s+(?=night))?(morning|afternoon|evening|night)\s*$/i;
const PARTS: Record<string, [number, number]> = { morning: [9, 12], afternoon: [13, 17], evening: [18, 21], night: [20, 22] };
/** Who it is with, or what about, said after the day or the time: it is part of the name. */
const TAIL = /^(.*\S)\s+((?:with|about)\s+\S.*)$/i;
const LENGTH = /\s+for\s+(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes?)\s*$/i;
const DAYS_LONG = /\s+for\s+(\d{1,2}|two|three|four|five|six|seven)\s+(days|weeks)\s*$/i;
const SMALL: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };

/** Reads a day said at the end of some words (parseWhen in when-said.ts). */
export type DaySaid = (text: string, now: Date) => Pick<WhenSaid, 'text' | 'due' | 'to' | 'repeat' | 'gone' | 'odd'> | null;
/** An event said in words. An all-day event's `end` is its last day; `repeat` is as the editor and the host name it. */
export interface EventSaid { title: string; start: string; end: string; allDay: boolean; repeat?: string; /** As in WhenSaid. */ gone?: true; odd?: string }

/** A task's way of repeating as an event's: "mon, wed" is `FREQ=WEEKLY;BYDAY=MO,WE`. The event's own day says a weekly one's. */
export function eventRepeat(said: string): string {
  const p = readRepeat(said);
  if (!p) return '';
  if (said === 'weekday') return 'weekdays';
  if (p.unit === 'days') return p.days.length === 1 ? 'weekly' : writeRule({ freq: 'WEEKLY', interval: 1, days: p.days, until: null, count: null });
  if (p.unit === 'week' && p.n === 2) return 'biweekly';
  const [name, freq] = ({ day: ['daily', 'DAILY'], week: ['weekly', 'WEEKLY'], month: ['monthly', 'MONTHLY'], year: ['yearly', 'YEARLY'] } as const)[p.unit];
  return p.n === 1 ? name : writeRule({ freq, interval: p.n, days: [], until: null, count: null });
}

/** "1pm", "13:30", "9", "noon" in minutes from midnight; a bare number needs am/pm or a colon unless `bare`. */
function minutesOf(h: string | undefined, m: string | undefined, ampm: string | undefined, word: string, bare: boolean): number | null {
  const w = word.toLowerCase();
  if (w === 'noon' || w === 'midday') return 12 * 60;
  if (w === 'midnight') return 0;
  if (h === undefined) return null;
  let hour = Number(h);
  const min = m === undefined ? 0 : Number(m);
  if (!ampm && m === undefined && !bare) return null;
  if (hour > 23 || min > 59) return null;
  const p = ampm?.toLowerCase().replace(/\./g, '');
  if (p === 'pm' && hour < 12) hour += 12;
  if (p === 'am' && hour === 12) hour = 0;
  if (p && hour > 23) return null;
  return hour * 60 + min;
}

/**
 * As parseEventWords, and a place said last after "at" or "in" ("Lunch with Priya fri 1pm at Dock 2"). The place is
 * taken only when the words before it still say a day or a time, so "Dentist at 3pm" stays a time.
 */
export function parseEventWithPlace(text: string, now: Date, parseDay: DaySaid, on?: string): (EventSaid & { location?: string }) | null {
  const whole = parseEventWords(text, now, parseDay, on);
  const at = /^(.*\S)\s+(at|in|@)\s+(\p{L}[^@]*)$/iu.exec(text.trim());
  if (at) {
    // "at Canteen with Ruth": who it is with is part of the name, not of the place.
    const place = at[3]!.trim().replace(/\s+(?:with|about)\s+\S.*$/i, ''), tail = at[3]!.trim().slice(place.length);
    const before = parseEventWords(at[1]!, now, parseDay, on);
    // Not a time or a day itself ("at noon", "in 2 days"), and the rest still has its when.
    if (before && ![place, `${at[2]!} ${place}`].some((w) => parseEventWords(`x ${w}`, now, parseDay)) && !parseDay(`x ${place}`, now)) return { ...before, title: before.title + tail, location: place };
  }
  return whole;
}

/**
 * A new event said in words, as in "Lunch with Sam fri 1pm", "Standup every weekday 9:30 for 15m", "Dentist 12 dec at
 * 3pm", "Trip Jan 5 to Jan 9", "Review Monday afternoon with Ana": its title, when, and how it repeats. A time without a day is on `on` when that is given
 * (the day of an event being made), else today (tomorrow if it has passed); a day without a time is all day.
 * `parseDay` reads a day said at the end of the words.
 */
export function parseEventWords(text: string, now: Date, parseDay: DaySaid, on?: string): EventSaid | null {
  let rest = text.trim().replace(/\s+/g, ' ');
  if (!rest) return null;
  let length: number | null = null;
  let days = 1;
  let day: ReturnType<DaySaid> = null;
  let beforeDay = rest;
  let start: number | null = null;
  let end: number | null = null;
  let part: string | null = null;
  const readLength = () => {
    const len = LENGTH.exec(rest);
    if (len) { length = Number(len[1]) * (/^m/i.test(len[2]!) ? 1 : 60); rest = rest.slice(0, len.index).trim(); return; }
    const long = DAYS_LONG.exec(rest);
    // "for 4 days" is a length only after the day it starts: "Trip Jan 5 for 4 days".
    if (long && parseDay(rest.slice(0, long.index), now)) { days = (SMALL[long[1]!.toLowerCase()] ?? Number(long[1])) * (/^w/i.test(long[2]!) ? 7 : 1); rest = rest.slice(0, long.index).trim(); }
  };
  const readDay = () => { const d = parseDay(rest, now); if (d) { beforeDay = rest; day = d; rest = d.text; } return d !== null; };
  const readTime = () => {
    const t = BETWEEN.exec(rest) ?? TIME.exec(rest);
    if (!t || !rest.slice(0, t.index).trim()) return false;
    const explicit = /\bat\b|@/i.test(t[0]) || !!t[4] || !!t[3] || t[5] !== undefined || t[2] === undefined;
    const mins = minutesOf(t[2], t[3], t[4], t[1]!, explicit);
    if (mins === null) return false;
    start = mins;
    if (t[5] !== undefined) end = minutesOf(t[6], t[7], t[8] ?? t[4], t[5], true);
    // "2-3pm" and "2 to noon": the start takes the end's half of the day; "from 10 to midnight" ends with the day.
    if (end !== null && t[8] && !t[4] && start + 12 * 60 <= end) start += 12 * 60;
    if (end === 0 && t[6] === undefined) end = 24 * 60;
    if (end !== null && end <= start && !t[8] && end + 12 * 60 > start) end += 12 * 60;
    rest = rest.slice(0, t.index).trim();
    return true;
  };
  // "Monday afternoon" and "in the afternoon", never the last word of a name: "Movie night" on Friday stays one.
  const readPart = () => {
    const p = PART.exec(rest);
    const head = p ? rest.slice(0, p.index).trim() : '';
    if (!p || !head || (!p[1] && (day !== null || !parseDay(head, now)))) return false;
    part = p[2]!.toLowerCase();
    rest = head;
    if (/^this/i.test(p[1] ?? '') && day === null) day = { text: rest, due: isoDay(now) };
    return true;
  };
  const readAll = () => {
    readLength();
    // The day and the time can come in either order at the end. A span of days goes first: "Jan 5-9" is not five to nine.
    if (day === null && parseDay(rest, now)?.to) readDay();
    while ((part === null && readPart()) || (start === null && readTime()) || (day === null && readDay()));
  };
  readAll();
  // "Lunch Tuesday at 10 for 20 min with Ruth": what comes last is set aside while the words before it say when.
  const tail = day === null || start === null ? TAIL.exec(rest) : null;
  if (tail) {
    const whole = rest, had = [day, start, part];
    rest = tail[1]!;
    readAll();
    rest = day === had[0] && start === had[1] && part === had[2] ? whole : `${rest.replace(/\s+(?:on|at|by)$/i, '')} ${tail[2]!}`;
  }
  if (part !== null) {
    const [from, to] = PARTS[part]!;
    if (start === null) { start = from * 60; end = length === null ? to * 60 : null; }
    // "at 8 in the evening" is not eight in the morning.
    else if (part !== 'morning' && start < 12 * 60 && start >= (part === 'afternoon' ? 1 : 4) * 60) {
      const from = start + 12 * 60, till = end as number | null;
      start = from;
      if (till !== null && till <= from && till <= 12 * 60) end = till + 12 * 60;
    }
  }
  rest = rest.replace(/\s+(?:on|at|by)$/i, '').trim();
  // Nothing left but a day ("fri 1pm"): there is no title.
  if (!rest || parseDay(`x ${rest}`, now)?.text === 'x') return null;
  const said = day as ReturnType<DaySaid>;
  if (start === null && said === null) return null;
  const more = { ...(said?.repeat ? { repeat: eventRepeat(said.repeat) } : {}), ...(said?.gone ? { gone: said.gone } : {}), ...(said?.odd ? { odd: said.odd } : {}) };
  const lastOf = (from: string) => said?.to ?? (days > 1 ? isoDay(addDays(localDate(from), days - 1)) : from);
  if (start === null) return { title: rest, start: said!.due, end: lastOf(said!.due), allDay: true, ...more };
  const passed = start < now.getHours() * 60 + now.getMinutes();
  let date = said?.due ?? on ?? isoDay(passed ? addDays(now, 1) : now);
  // A repeat whose time today has passed starts the next time it comes.
  if (said?.repeat && passed && date === isoDay(now)) date = parseDay(beforeDay, addDays(now, 1))?.due ?? date;
  const base = localDate(date);
  const finish = end !== null && end > start ? end : start + (length ?? calendarPrefs().length);
  return { title: rest, start: atMinutes(base, start), end: atMinutes(localDate(lastOf(date)), finish), allDay: false, ...more };
}

/** An event as the editor sends it back: an all-day event's end is its last day, not the day after. */
export const draftEnd = (event: { end: string; allDay: boolean }) => (event.allDay ? isoDay(addDays(localDate(event.end), -1)) : event.end);

/** Where an event dropped `n` days later (or earlier) lands, in the form the editor sends: its time and length kept. */
export function movedByDays(event: { start: string; end: string; allDay: boolean }, n: number): { start: string; end: string } {
  if (!event.allDay) return dragged(event, n, 0, false);
  return { start: isoDay(addDays(localDate(event.start), n)), end: isoDay(addDays(localDate(event.end), n - 1)) };
}

/** A time typed in the event sheet ("14:30", "2:30 pm", "2pm", "1430", "9") as HH:MM, or null when it names none. */
export function parseTimeText(text: string): string | null {
  const m = /^\s*(\d{1,2})(?::?(\d{2}))?\s*(a\.?m?\.?|p\.?m?\.?)?\s*$/i.exec(text);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const half = m[3]?.[0]?.toLowerCase();
  if (half) { if (h < 1 || h > 12) return null; h = (h % 12) + (half === 'p' ? 12 : 0); }
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** A day typed in the event sheet ("2026-11-12", "12 nov", "fri", "tomorrow") as YYYY-MM-DD, or null. */
export function parseDayText(text: string, now: Date, words: (text: string, now: Date) => { due: string } | null): string | null {
  const t = text.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return Number.isNaN(localDate(t).getTime()) ? null : t;
  // Weekday names on their own, as the sheet shows them ("Thu, 12 Nov 2026"), are dropped first.
  const year = /\b(\d{4})\b/.exec(t)?.[1];
  const said = t.replace(/\b\d{4}\b/, '').replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+(?=\S)(?=.*\d)/i, '').replace(/[,.]/g, ' ').replace(/\s+/g, ' ').trim();
  const due = words(`x ${said}`, now)?.due.slice(0, 10) ?? null;
  return due && year ? `${year}${due.slice(4)}` : due;
}

/** A day as the sheet shows it, in the person's own way of writing dates: "Thu, 12 Nov 2026". */
export const dayLabel = (iso: string): string => formatWith(localDate(iso), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
/** A time as the sheet shows it, 24-hour or with AM and PM as the person's locale writes it. */
export const timeLabel = (hhmm: string): string => timeOf(new Date(2000, 0, 1, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3, 5))));

/** An event as a calendar file had it: what the person would notice change. */
interface Was { title: string; start: string }
/** The events in an .ics file's text, by UID: lines unfolded, SUMMARY unescaped, DTSTART as its digits. */
export function eventsInFile(text: string): Map<string, Was> {
  const found = new Map<string, Was>();
  let uid = '';
  let title = '';
  let start = '';
  let inside = false;
  let depth = 0;
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    const [head = '', ...rest] = line.split(':');
    const value = rest.join(':');
    const name = head.split(';')[0]!.toUpperCase();
    if (name === 'BEGIN' && value === 'VEVENT') { inside = true; depth = 0; uid = ''; title = ''; start = ''; continue; }
    if (!inside) continue;
    if (name === 'BEGIN') depth += 1;
    else if (name === 'END' && value !== 'VEVENT') depth -= 1;
    else if (name === 'END') { inside = false; if (uid && !found.has(uid)) found.set(uid, { title, start }); }
    else if (depth === 0 && name === 'UID') uid = value.trim();
    else if (depth === 0 && name === 'SUMMARY') title = value.replace(/\\([\;,])/g, '$1').replace(/\\n/gi, ' ').trim();
    else if (depth === 0 && name === 'DTSTART') start = value.replace(/\D/g, '');
  }
  return found;
}

/**
 * The events Mobius added or moved or renamed since the calendar file read `before` (null when its turn made the file),
 * each once, soonest first. A repeating event counts once, by its first occurrence shown.
 */
export function changedSince(before: string | null, now: readonly CalendarEvent[]): CalendarEvent[] {
  const was = eventsInFile(before ?? '');
  const seen = new Set<string>();
  const out: CalendarEvent[] = [];
  for (const e of [...now].sort((a, b) => a.start.localeCompare(b.start))) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    const old = was.get(e.id);
    const digits = e.start.replace(/\D/g, '');
    if (!old || old.title !== e.title.trim() || (!e.repeats && old.start !== '' && old.start.slice(0, digits.length) !== digits)) out.push(e);
  }
  return out;
}

/**
 * Events whose title, place or notes hold every word typed, each once (a repeating event by its next time from
 * `today`, or its last before), soonest first, at most `limit`.
 */
export function searchEvents(events: readonly CalendarEvent[], query: string, today: Date, limit = 50): CalendarEvent[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const from = isoDay(today);
  const best = new Map<string, CalendarEvent>();
  for (const e of events) {
    const text = `${e.title} ${e.location} ${e.notes}`.toLowerCase();
    if (!words.every((w) => text.includes(w))) continue;
    const had = best.get(e.id);
    // Prefer the next time from today; before today, the latest one.
    const better = !had || (e.start >= from ? had.start < from || e.start < had.start : had.start < from && e.start > had.start);
    if (better) best.set(e.id, e);
  }
  return [...best.values()].sort((a, b) => a.start.localeCompare(b.start)).slice(0, limit);
}

/** The ISO week number of a day (weeks start on Monday; week 1 holds the year's first Thursday). */
export function isoWeek(day: Date): number {
  const d = new Date(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()));
  const thursday = d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7);
  d.setUTCDate(thursday);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.floor((d.getTime() - yearStart) / 86_400_000 / 7) + 1;
}

/** Sent when a calendar account is added, removed or refreshed in Settings, so Calendar reads its calendars again. */
export const CALENDAR_ACCOUNTS_EVENT = 'mobius:calendar-accounts';

/** Who is invited, as the Invite field shows it: `Name <email>` for each, comma-separated. */
export function inviteText(people: readonly { name: string; email: string }[] = []): string {
  return people.map((p) => (p.name && p.name !== p.email ? `${p.name} <${p.email}>` : p.email)).join(', ');
}

/** The Invite field read back: each address once, keeping the answer of anyone already on the event. */
export function parseInvitees(text: string, existing: readonly CalendarPerson[] = []): { name?: string; email: string; status?: Exclude<CalendarAnswer, ''> }[] {
  const seen = new Set<string>();
  const out: { name?: string; email: string; status?: Exclude<CalendarAnswer, ''> }[] = [];
  for (const part of text.split(/[,;]/)) {
    const m = /^\s*(?:"?([^"<]*?)"?\s*<([^>]+)>|(\S+@\S+))\s*$/.exec(part);
    const email = (m?.[2] ?? m?.[3] ?? '').trim();
    if (!email.includes('@') || seen.has(email.toLowerCase())) continue;
    seen.add(email.toLowerCase());
    const was = existing.find((p) => p.email.toLowerCase() === email.toLowerCase());
    const name = (m?.[1] ?? '').trim() || was?.name || '';
    out.push({ ...(name ? { name } : {}), email, ...(was?.status ? { status: was.status } : {}) });
  }
  return out;
}

/** Whether the field names the same people as the event, in any order. */
export function sameInvitees(a: readonly { email: string }[], b: readonly { email: string }[] = []): boolean {
  const key = (l: readonly { email: string }[]) => l.map((p) => p.email.toLowerCase()).sort().join('\n');
  return key(a) === key(b);
}

/** An attendee's answer in words, or nothing while it waits. */
export const answerWord = (status: CalendarAnswer): string => ({ accepted: 'going', declined: 'not going', tentative: 'maybe', 'needs-action': '', '': '' })[status];

/**
 * The person's own place on an invitation someone else sent: the attendee with one of their addresses, or null when they
 * are not invited or sent it themselves. As Google Calendar's "Going?", only an invitation from someone else is answered.
 */
export function myInvite(event: Pick<CalendarEvent, 'attendees' | 'organizer'>, me: readonly string[]): CalendarPerson | null {
  const mine = new Set(me.map((e) => e.trim().toLowerCase()).filter(Boolean));
  if (event.organizer && mine.has(event.organizer.email.toLowerCase())) return null;
  return event.attendees?.find((a) => mine.has(a.email.toLowerCase())) ?? null;
}

/** The invited list with one person's answer changed, everyone else's kept, for an update. */
export function answeredAs(attendees: readonly CalendarPerson[], email: string, status: Exclude<CalendarAnswer, '' | 'needs-action'>): NonNullable<CalendarDraft['attendees']> {
  const who = email.toLowerCase();
  return attendees.map((a) => ({ name: a.name, email: a.email, ...(a.email.toLowerCase() === who ? { status } : a.status ? { status: a.status } : {}) }));
}

/** The answers to an invitation, in Google Calendar's order and words. */
export const GOING: readonly { status: Exclude<CalendarAnswer, '' | 'needs-action'>; label: string }[] = [
  { status: 'accepted', label: 'Yes' },
  { status: 'declined', label: 'No' },
  { status: 'tentative', label: 'Maybe' },
];

/** The first video-meeting link in an event's place or notes (Meet, Zoom, Teams, Webex, Whereby, Jitsi), for Join. */
export function meetingLink(text: string): string | null {
  const found = text.match(/https:\/\/(?:[\w-]+\.)*(?:meet\.google\.com|zoom\.us|teams\.microsoft\.com|teams\.live\.com|webex\.com|whereby\.com|meet\.jit\.si)\/[^\s<>"')]*/i);
  return found ? found[0] : null;
}

/** The three answers calendars give to "which times?" for a repeating event, this one first. */
export const SCOPE_CHOICES: readonly { scope: RepeatScope; label: string }[] = [
  { scope: 'one', label: 'This event' },
  { scope: 'following', label: 'This and following events' },
  { scope: 'all', label: 'All events' },
];

/**
 * What to send for a change to `event` once the person has said which times it is for. All events keeps the old way:
 * a new time moves every time by as much as this one moved. This event never changes how the series repeats.
 */
export function scoped(event: CalendarEvent, change: CalendarDraft, scope: RepeatScope): CalendarDraft {
  if (!event.repeats) return change;
  if (scope === 'all') return change.start !== undefined ? { ...change, occurrence: event.start } : change;
  const out: CalendarDraft = { ...change, scope, occurrence: event.occurrence ?? event.start };
  if (scope === 'one') delete out.repeat;
  return out;
}

/** One time of an event: a repeating event's times share its id. */
export const keyOf = (e: Pick<CalendarEvent, 'id' | 'start'>): string => `${e.id}:${e.start}`;
/** A suggestion's id among the events it is drawn with. */
export const suggestedId = (id: string): string => `suggested:${id}`;

/** A new event asked for elsewhere in Mobius; `n` changes to ask again. `title` is kept word for word, `day` is YYYY-MM-DD,
 *  and `with` is what it goes with ("Goes with this"). Nothing is saved until the person adds it. */
export interface EventFor { who: string; title?: string; day?: string; with?: CalendarWith[]; n: number }

/** Everyone else on an event, once each: who is invited and who sent it, without the person's own addresses (`me`). */
export function guestsOf(event: Pick<CalendarEvent, 'attendees' | 'organizer'>, me: readonly string[]): CalendarPerson[] {
  const seen = new Set(me.map((m) => m.toLowerCase()));
  return [...(event.organizer ? [event.organizer] : []), ...(event.attendees ?? [])].filter((p) => {
    const key = p.email.trim().toLowerCase();
    if (!key.includes('@') || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** What the task to get ready for an event is called. */
export const prepareWords = (title: string): string => `Prepare for ${title.replace(/\s+/g, ' ').trim() || 'the event'}`;

/** Where an event ends once its start time is moved to `minutes`: as long after it as before, over midnight too. */
export function endAfterStart(start: { day: string; minutes: number }, end: { day: string; minutes: number }, minutes: number): { day: string; minutes: number } {
  const days = Math.round((localDate(end.day).getTime() - localDate(start.day).getTime()) / 86_400_000);
  const length = days * 1440 + end.minutes - start.minutes;
  if (length <= 0) return end;
  const at = minutes + length;
  return { day: isoDay(addDays(localDate(start.day), Math.floor(at / 1440))), minutes: at % 1440 };
}
