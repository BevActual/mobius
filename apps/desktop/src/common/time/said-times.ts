import { calendarPrefs, isoTime } from './calendar-view';
import { dayMonthOrder } from './dates';

/**
 * Times said in someone's words ("Axion can do Thursday at 10:00", "Dec 24, 2-3pm"), found on this computer without
 * asking Mobius. Only what names both a day and a time counts: a wrong underline is worse than a missing one.
 */
export interface SaidTime { /** Where the words stand in the text. */ from: number; to: number; /** Local, `YYYY-MM-DDTHH:MM`. */ start: string; end: string }

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
// Short day names only with their capital ("Sat at 10", never "we sat at 10").
const WEEKDAY = '(?:[Mm]onday|MONDAY|[Tt]uesday|TUESDAY|[Ww]ednesday|WEDNESDAY|[Tt]hursday|THURSDAY|[Ff]riday|FRIDAY|[Ss]aturday|SATURDAY|[Ss]unday|SUNDAY|Mon|Tues?|Wed|Thurs?|Thu|Fri|Sat|Sun)\\b\\.?';
const date = (g: string) => `(?<${g}m1>${MONTH})\\s+(?<${g}d1>\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(?<${g}y1>20\\d\\d))?|(?<${g}d2>\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?<${g}m2>${MONTH})(?:,?\\s+(?<${g}y2>20\\d\\d))?`;
const DAY = [
  new RegExp(`(?<![\\w/-])(?<iso>20\\d\\d-\\d\\d-\\d\\d)(?![\\w-])`, 'g'),
  new RegExp(`(?<![\\w])(?:${WEEKDAY},?\\s+(?:the\\s+)?)?(?:${date('a')})(?!\\w)`, 'gi'),
  new RegExp(`(?<![\\w/.])(?<n1>\\d{1,2})/(?<n2>\\d{1,2})(?:/(?<ny>\\d{4}|\\d\\d))?(?![\\w/])`, 'g'),
  new RegExp(`(?<![\\w])(?:(?<which>[Nn]ext|[Tt]his|[Ll]ast)\\s+)?(?<week>${WEEKDAY})(?!\\w)`, 'g'),
  /(?<!\w)(?<near>today|tonight|tomorrow|tomorrow's)(?!\w)/gi,
];
const ZONES: Record<string, string> = {
  utc: 'UTC', gmt: 'UTC', est: 'America/New_York', edt: 'America/New_York', et: 'America/New_York', cst: 'America/Chicago', cdt: 'America/Chicago', ct: 'America/Chicago',
  mst: 'America/Denver', mdt: 'America/Denver', mt: 'America/Denver', pst: 'America/Los_Angeles', pdt: 'America/Los_Angeles', pt: 'America/Los_Angeles',
  bst: 'Europe/London', cet: 'Europe/Paris', cest: 'Europe/Paris',
};
const HALF = '(?:[ap]\\.?m\\b\\.?)';
const TIME = new RegExp(
  `(?<!\\w)(?:(?<lead>at|@|from|after|around|about|between)\\s*)?(?:(?<word>noon|midday)(?!\\w)|(?<![\\d:/.,$€£#-])(?<h>\\d{1,2})(?::(?<m>[0-5]\\d))?(?![\\d:/%]|[.,]\\d)\\s?(?<p>${HALF})?`
  + `(?:\\s*(?:-|–|—|to|until|and)\\s*(?<h2>\\d{1,2})(?::(?<m2>[0-5]\\d))?(?![\\d:/%]|[.,]\\d)\\s?(?<p2>${HALF})?)?)(?:\\s*\\(?(?<zone>UTC|GMT|E[SD]?T|C[SD]?T|M[SD]?T|P[SD]?T|BST|CEST|CET)\\b\\)?)?`, 'gi');

interface Day { from: number; to: number; at: Date | null }
interface Clock { from: number; to: number; start: number; end: number | null; endZone?: string | null; zone: string | null; /** Reads as a time wherever it stands (10:00, 3pm), not only right beside a day (at 10). */ clear: boolean }

const plus = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const valid = (y: number, m: number, d: number) => { const at = new Date(y, m, d); return at.getMonth() === m && at.getDate() === d ? at : null; };

/** Where in `days`, in the order of the text and never over each other, the first one from `at` on stands. */
function firstFrom(days: readonly Day[], at: number): number {
  let low = 0, high = days.length;
  while (low < high) { const mid = (low + high) >> 1; if (days[mid]!.from < at) low = mid + 1; else high = mid; }
  return low;
}

function daysIn(text: string, said: Date): Day[] {
  const out: Day[] = [];
  for (const find of DAY) {
    for (const hit of text.matchAll(find)) {
      const from = hit.index, to = from + hit[0].trimEnd().length;
      if (out.some((d) => from < d.to && to > d.from)) continue;
      const g = hit.groups ?? {};
      let at: Date | null = null;
      // A date without its year is the next one there is, unless it was only just now.
      const near = (m: number, d: number, y?: string) => {
        if (y) return valid(y.length === 2 ? 2000 + Number(y) : Number(y), m, d);
        const this_ = valid(said.getFullYear(), m, d);
        return this_ && this_ < plus(said, -60) ? valid(said.getFullYear() + 1, m, d) : this_;
      };
      const month = (w: string) => MONTHS.indexOf(w.slice(0, 3).toLowerCase());
      if (g.iso) { const [y, m, d] = g.iso.split('-').map(Number); at = valid(y!, m! - 1, d!); }
      else if (g.am1) at = near(month(g.am1), Number(g.ad1), g.ay1);
      else if (g.am2) at = near(month(g.am2), Number(g.ad2), g.ay2);
      else if (g.n1) { const [m, d] = dayMonthOrder() === 'dm' ? [Number(g.n2), Number(g.n1)] : [Number(g.n1), Number(g.n2)]; at = near(m - 1, d, g.ny); }
      else if (g.near) at = plus(said, /^tomorrow/i.test(g.near) ? 1 : 0);
      else if (g.week && !/^last$/i.test(g.which ?? '')) {
        const day = DAYS.findIndex((d) => d.startsWith(g.week!.slice(0, 3).toLowerCase()));
        at = plus(said, ((day - said.getDay() + 7) % 7) || 7);
      }
      out.push({ from, to, at });
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

/** The days named in `text`, with or without a time, as `YYYY-MM-DD`: `last` is the end of "January 4 to 6", else the same day. Quoted mail is passed over. */
export function daysNamed(text: string, said: Date): { from: number; to: number; first: string; last: string }[] {
  const inQuote = quotedIn(text), iso = (d: Date) => isoTime(d).slice(0, 10);
  const days = daysIn(text, said);
  const out: { from: number; to: number; first: string; last: string }[] = [];
  for (const day of days) {
    if (!day.at || inQuote(day.from) || out.some((d) => day.from < d.to)) continue;
    let to = day.to, last = day.at;
    const joined = /^\s*(?:-|–|—|to|until|till|through)\s*/i.exec(text.slice(day.to));
    if (joined) {
      const start = day.to + joined[0].length;
      const other = days.find((d) => d.from === start);
      // "January 4 to 6": the second is of the same month. Not "to 6 pm" or "to 6:30", which are times.
      const same = new RegExp(`${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?$`, 'i').test(text.slice(day.from, day.to)) ? /^(\d{1,2})(?:st|nd|rd|th)?(?![\w:/%]|[.,]\d|\s*[ap]\.?m\b)/i.exec(text.slice(start)) : null;
      const end = other ? other.at : same ? valid(day.at.getFullYear(), day.at.getMonth(), Number(same[1])) : null;
      if (end && end > day.at) { last = end; to = other ? other.to : start + same![0].length; }
    }
    out.push({ from: day.from, to, first: iso(day.at), last: iso(last) });
  }
  return out;
}

/** Minutes from midnight. Without am or pm, one to six o'clock is the afternoon, as people mean it at work. */
function minutes(h: string, m: string | undefined, half: string | undefined): number | null {
  let hour = Number(h);
  if (half) { if (hour < 1 || hour > 12) return null; hour = (hour % 12) + (/^p/i.test(half) ? 12 : 0); }
  else if (hour > 23) return null;
  else if (hour >= 1 && hour <= 6 && h.length < 2) hour += 12;
  return hour * 60 + Number(m ?? 0);
}

function clocksIn(text: string, days: readonly Day[]): Clock[] {
  const out: Clock[] = [];
  TIME.lastIndex = 0;
  for (let hit = TIME.exec(text); hit; hit = TIME.exec(text)) {
    const g = hit.groups ?? {};
    const from = hit.index, to = from + hit[0].trimEnd().length;
    // The last day that begins before it ends is the only one it could stand in.
    if ((days[firstFrom(days, to) - 1]?.to ?? 0) > from) continue;
    const between = /^between$/i.test(g.lead ?? '');
    const joined = /\band\b/i.test(hit[0]) && !between;
    const h2 = joined ? undefined : g.h2;
    const start = g.word ? 720 : minutes(g.h!, g.m, g.p ?? (h2 && Number(g.h) <= Number(h2) && Number(h2) < 12 ? g.p2 : undefined));
    if (start === null) continue;
    let end = h2 ? minutes(h2, g.m2, g.p2 ?? (Number(h2) > Number(g.h) ? g.p : undefined)) : null;
    if (end !== null && end <= start) end = end + 720 > start && end + 720 <= 1440 ? end + 720 : null;
    // "10:00 and 14:00" is two times: the words end at the first.
    const until = joined ? from + hit[0].search(/\s*\band\b/i) : to;
    TIME.lastIndex = until;
    out.push({ from, to: until, start, end, zone: g.zone ? ZONES[g.zone.toLowerCase()] ?? null : null, clear: Boolean(g.word || g.m || g.p || g.p2) || Boolean(g.lead && !/^(after|around|about)$/i.test(g.lead) && h2) });
  }
  return out;
}

/** How far a zone is ahead of UTC at a moment, in minutes. */
function ahead(zone: string, at: number): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!) - at) / 60_000);
}
function moment(day: Date, mins: number, zone: string | null): Date {
  if (!zone) return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, mins);
  const wall = Date.UTC(day.getFullYear(), day.getMonth(), day.getDate(), 0, mins);
  return new Date(wall - ahead(zone, wall - ahead(zone, wall) * 60_000) * 60_000);
}

/** Whether a place in an email is in what it quotes, or the line before that ("On Mon, Dec 21, at 9:40 PM Sam wrote:"):
 *  those say nothing new. */
export function quotedIn(text: string): (at: number) => boolean {
  const quoted = [...text.matchAll(/^(?:>.*|.*\bwrote:\s*|(?:Sent|Date):.*)$/gm)].map((q) => [q.index, q.index + q[0].length] as const);
  return (at) => quoted.some(([a, b]) => at >= a && at < b);
}

/** What "after 3" may count instead of the hour: "after 3 days", "after 2 more meetings". */
const COUNTED = /^\s+(?!works\b|suits\b|is\b|this\b|as\b)(?:more\s|people\b|[a-z-]+s\b|(?:day|week|hour|minute)\b)/i;
const COUNTS: Record<string, number> = { one: 1, an: 1, a: 1, two: 2, three: 3, five: 5, ten: 10, fifteen: 15, twenty: 20, 'twenty-five': 25, thirty: 30, forty: 40, 'forty-five': 45, fifty: 50, sixty: 60, ninety: 90 };
const COUNT = `(?:\\d{1,3}|${Object.keys(COUNTS).sort((a, b) => b.length - a.length).join('|')})`;
const SPAN = `(?:(?<half>half an hour|half[- ]hour)|(?<more>(?:an|one) hour and a half)|(?<n>${COUNT})[ -](?<unit>min(?:ute)?s?|hours?)(?:\\s+or\\s+so)?)`;
const LENGTHS = [
  new RegExp(`(?<![\\w:.-])${SPAN}\\s+(?:is|are|will be|would be|should be|will do|should do|would do)\\b(?!\\s+(?:too|not))`, 'gi'),
  new RegExp(`\\b(?:for|takes?|taking|need|lasts?|have|got|spare|only|just)\\s+(?:(?:about|around|up to|just|only|another|roughly|maybe|you for)\\s+)*${SPAN}(?![\\w-])(?!\\s+(?:from|away|late|later|before|after|early|earlier|ago|walk|drive|notice)\\b)`, 'gi'),
  new RegExp(`(?<![\\w:.-])${SPAN}\\s+(?:phone |video |quick |short )?(?:call|chat|talk|meeting|session|slot|demo|sync|visit|review|catch-?up)\\b`, 'gi'),
];
/** How long what an email asks for takes, in minutes ("Twenty minutes is enough"); null when it doesn't say, or says more than one. */
export function lengthSaid(text: string): number | null {
  const inQuote = quotedIn(text), found = new Set<number>();
  for (const find of LENGTHS) for (const hit of text.matchAll(find)) {
    if (inQuote(hit.index)) continue;
    const g = hit.groups!, n = g.n ? COUNTS[g.n.toLowerCase()] ?? Number(g.n) : 0;
    found.add(g.half ? 30 : g.more ? 90 : /^h/i.test(g.unit!) ? n * 60 : n);
  }
  const [only] = found;
  return found.size === 1 && only! >= 5 && only! <= 480 ? only! : null;
}

/**
 * The times said in `text`, written at `said`, that are still to come at `now`. The day and the time stand side by side
 * ("tomorrow, 3pm", "10:00 on Friday"), or the day came shortly before ("Wednesday works. Does 10:00 suit?").
 */
export function saidTimes(text: string, said: Date, now: Date = new Date(), { length = calendarPrefs().length, after: later = false }: { /** In minutes, for one that doesn't say when it is over. */ length?: number; /** "Thursday after 3" counts too, as three o'clock. */ after?: boolean } = {}): SaidTime[] {
  const days = daysIn(text, said);
  if (days.length === 0) return [];
  const inQuote = quotedIn(text);
  const out: SaidTime[] = [];
  const clocks = clocksIn(text, days);
  const ends = new Set<Clock>();
  for (const [i, c] of clocks.entries()) {
    if (inQuote(c.from) || ends.has(c)) continue;
    // "Departs Seattle 7:05 AM, arrives San Francisco 9:20 AM": the second is when it is over.
    const over = clocks[i + 1];
    if (c.end === null && over && over.end === null && over.clear && over.start > c.start && over.from - c.to <= 80 && /^[^.\n]*\b(?:arriv(?:es?|ing|al)|land(?:s|ing)|ends?|ending|until|finish(?:es)?)\b[^.\n]*$/i.test(text.slice(c.to, over.from))) {
      c.end = over.start;
      c.endZone = over.zone;
      ends.add(over);
    }
    // Only the day just after and the one just before can stand beside it, and a statement names thousands.
    const after = days[firstFrom(days, c.to)], next = after && /^\s*(?:,|on)?\s*$/i.test(text.slice(c.to, after.from)) ? after : undefined;
    const last = days[firstFrom(days, c.from) - 1];
    const gap = last ? text.slice(last.to, c.from) : '';
    const beside = last && /^['’]?s?\s*(?:,|\(|-|–|·)?\s*$/.test(gap);
    const shortly = last && c.clear && gap.length <= 60 && !/\n\s*\n/.test(gap);
    const day = beside ? last : next && !shortly ? next : shortly ? last : next;
    if (!day?.at || (!c.clear && !(beside || day === next) ) || (!c.clear && !(later && !COUNTED.test(text.slice(c.to)) ? /^(?:at|@|from|between|after)/i : /^(?:at|@|from|between)/i).test(text.slice(c.from, c.to)))) continue;
    const start = moment(day.at, c.start, c.zone);
    if (start < now) continue;
    const end = c.end === null ? new Date(start.getTime() + length * 60_000) : moment(day.at, c.end, c.endZone ?? c.zone);
    const from = beside || day === next ? Math.min(day.from, c.from) : c.from;
    const to = beside || day === next ? Math.max(day.to, c.to) : c.to;
    if (out.some((s) => from < s.to && to > s.from)) { out.push({ from: c.from, to: c.to, start: isoTime(start), end: isoTime(end) }); continue; }
    out.push({ from, to, start: isoTime(start), end: isoTime(end) });
  }
  return out.filter((s, i) => !out.some((o, k) => k < i && s.from < o.to && s.to > o.from)).sort((a, b) => a.from - b.from);
}

/** A day said at the end of a subject: the event's own day says it. */
const WHEN_AT_END = new RegExp(`(?:[\\s,(–-]+(?:on\\s+|this\\s+|next\\s+)?(?:today|tonight|tomorrow|${WEEKDAY}|(?:${WEEKDAY},?\\s+)?(?:${MONTH}\\s+\\d{1,2}|\\d{1,2}\\s+${MONTH})(?:st|nd|rd|th)?(?:,?\\s+20\\d\\d)?)\\)?)?\\s*\\?*$`, 'i');

/** A name for the event an email's time makes: its subject without Re: and Fwd: or the day, with who it is from. */
export function eventNameFrom(subject: string, person: string): string {
  const whole = subject.replace(/^(?:\s*(?:re|fwd?|aw|sv)\s*:)+\s*/i, '').trim();
  // "Lunch tomorrow?" is a lunch once it is on its day, and "Your trip confirmation: SEA to SFO, Jan 12" that trip.
  const name = whole.replace(/^(?:your\s+)?(?:[\w-]+\s+){0,2}(?:confirm(?:ed|ation)|reminder)\s*:\s*(?=\S)/i, '').replace(WHEN_AT_END, '').trim() || whole;
  const first = person.trim().split(/\s+/)[0] ?? '';
  if (!name) return first ? `Meeting with ${first}` : 'Meeting';
  return first && !/@/.test(first) && name.length <= 32 && !name.toLowerCase().includes(first.toLowerCase()) ? `${name} with ${first}` : name;
}

/** A subject that already names something to go to. */
const OCCASION = /\b(?:meet(?:ing|up)?|call|review|lunch|dinner|breakfast|coffee|drinks|visit|interview|sync|demo|workshop|session|trip|flight|appointment|catch[ -]?up|chat|party|stand-?up|kick-?off|training|class|tour|webinar|planning|booking|reservation|check-?in)\b/i;
/** The same, by what the email says it is (`kind`, "Meeting") when its subject is about something else ("Brackets and boards"). */
export function eventNameFor(subject: string, person: string, kind: string | null): string {
  const first = person.trim().split(/\s+/)[0] ?? '';
  return kind && first && !/@/.test(first) && !OCCASION.test(subject) ? `${kind} with ${first}` : eventNameFrom(subject, person);
}
