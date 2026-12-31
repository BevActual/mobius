/**
 * Second look: before a message is sent or a document shared, what in it does not add up. The host holds the words
 * against the person's files and mail (crates/mobius-workspace/src/follow/second.rs); a time they are busy is found
 * here, with the same reading of times as the rest of Mail. No model, and nothing is changed until they press it.
 */
import { isNotesFailure, type CalendarEvent, type LookFound, type LookGoing, type LookSource, type PaperHeld } from '@mobius/shared';
import { clock, isoDay, localDate } from '../common/time/calendar-view';
import { dayLabel, daysFrom, weekdayLabel } from '../common/time/dates';
import { roomFor } from '../common/time/said-asks';
import { saidTimes } from '../common/time/said-times';
import type { HubTarget } from '../common/work/search-hub';

const KEY = 'mobius.secondLook';
/** Whether it looks at all (on unless the person turned it off, in Settings > Schedules). */
export function secondLookOn(): boolean {
  try { return window.localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}
export function setSecondLookOn(on: boolean): void {
  try { window.localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* a window without storage keeps looking */ }
}

/** One thing to check: what it says, and what one press does. */
export interface Check {
  /** The same question asked again after Leave it is not asked twice. */ key: string;
  app: 'mail' | 'docs' | 'notes' | 'slides' | 'sheets' | 'calendar' | 'code';
  title: string; detail: string;
  /** The doubtful words, and the line they are in. */ words: string; text: string;
  /** The paper it is about, by its key: its citation shows a name and a year instead. */ paper?: string;
  /** The picture it is about, by its place on the page. */ figure?: number;
  fix:
    | { do: 'swap'; to: string; label: string; done: string }
    | { do: 'attach'; path: string; label: string; done: string }
    | { do: 'pick'; label: string; done: string }
    | { do: 'open'; target: HubTarget; label: string; done: string }
    | { do: 'show'; label: string; done: string }
    /** Papers to look up, which asks the web, so only when pressed. */
    | { do: 'papers'; ids: string[]; label: string; done: string }
    | null;
}

/** A day in words near today: "Tuesday", "December 16". */
function dayWords(iso: string | null, now: Date): string {
  if (!iso) return '';
  const day = localDate(iso), ago = daysFrom(day, now);
  return ago === 0 ? 'today' : ago === -1 ? 'yesterday' : ago > -7 && ago < 7 ? weekdayLabel(day, 'long') : dayLabel(day);
}
const onDay = (iso: string | null, now: Date) => { const d = dayWords(iso, now); return !d ? '' : /^(today|yesterday)$/.test(d) ? ` ${d}` : ` on ${d}`; };
const firstName = (s: { name: string; email: string }) => (s.name.trim() || s.email.split('@')[0] || s.email).split(/[\s._]+/)[0]!.replace(/^./, (c) => c.toUpperCase());
const appOf = (s: LookSource): Check['app'] => ('app' in s ? s.app : s.in === 'notebook' ? 'code' : 'mail');

/** "Veltro’s “Quote”", "“Build brief”", "P2 budget, row 4". */
function named(s: LookSource): string {
  if (s.in === 'sent' || s.in === 'received') return s.in === 'sent' ? `your email to ${firstName(s)}` : `${firstName(s)}’s email`;
  if (s.in === 'cell') return `${s.title}, row ${s.row}`;
  if (s.in === 'event') return 'your calendar';
  return 'title' in s ? `“${s.title}”` : '';
}
const start = (t: string) => t.replace(/^./, (c) => c.toUpperCase());

export function targetOfSource(s: LookSource): HubTarget | null {
  switch (s.in) {
    case 'page': return { app: s.app, path: s.path, title: s.title };
    case 'cell': return { app: 'sheets', workbook: s.workbook, sheet: s.sheet };
    case 'notebook': return { app: 'notebook', path: s.path, title: s.title };
    case 'event': return { app: 'calendar', date: s.on, event: s.id };
    default: return null;
  }
}

/** What the host found, in words. `sharing`: a document, where the other place may be the one to put right, so it is opened. */
export function checkOf(f: LookFound, sharing: boolean, now = new Date()): Check {
  const base = { key: `${f.kind}:${f.words}:${'to' in f ? f.to : ''}`, words: f.words, text: f.text };
  const swap = (to: string, label = to) => ({ do: 'swap' as const, to, label: `Change to ${label}`, done: `Changed to ${label}` });
  if (f.kind === 'weekday') {
    const day = localDate(f.day);
    return { ...base, app: 'calendar', title: `${dayLabel(day)} is a ${weekdayLabel(day, 'long')}`, detail: `It says ${f.words}.`, fix: swap(f.to, f.right) };
  }
  if (f.kind === 'attach') {
    return { ...base, app: 'docs', title: 'Nothing is attached yet', detail: f.file ? `You probably mean “${f.file.title}”.` : `It says “${f.words}”.`,
      fix: f.file ? { do: 'attach', path: f.file.path, label: 'Attach it', done: `Attached ${f.file.title}` } : { do: 'pick', label: 'Choose a file…', done: 'Attached' } };
  }
  if (f.kind === 'quiet') {
    return { ...base, app: 'mail', title: `${f.from.in === 'received' ? firstName(f.from) : 'Someone'} asked you not to name ${f.words}`, detail: `Email${f.from.in === 'received' ? ` from ${f.from.name || f.from.email}${f.from.day ? `, ${dayLabel(localDate(f.from.day))}` : ''}` : ''}`,
      fix: { do: 'show', label: 'Show me', done: 'Shown' } };
  }
  if (f.kind === 'chance') {
    const says = f.words.replace(/^=\s*/, ''), gives = f.to.replace(/^=\s*/, '');
    const why = f.half ? 'It’s right only if you expected one side before you looked.' : f.crosses ? 'That is on the other side of .05.' : 'One of the two is mistyped.';
    return { ...base, app: 'docs', title: `${f.test} gives p ${f.to}`, detail: `${sharing ? 'This document' : 'This message'} says p ${f.words}. ${why}`,
      fix: f.swap ? { do: 'swap', to: f.to, label: `Change to ${gives}`, done: `Changed ${says} to ${gives}` } : sharing && !f.math ? { do: 'show', label: 'Show me', done: 'Shown' } : null };
  }
  if (f.kind === 'moved') return { ...base, app: appOf(f.from), title: `${start(named(f.from))} says ${f.to} now`, detail: `${sharing ? 'This document' : 'This message'} says ${f.words}, which came from there.`, fix: swap(f.to) };
  if (f.kind === 'missing') return { ...base, app: 'docs', title: 'A paper you cite isn’t in your papers', detail: `The citation shows as missing: ${f.words}.`, paper: f.words, fix: { do: 'show', label: 'Show me', done: 'Shown' } };
  if (f.kind === 'papers') {
    const n = f.ids.length;
    return { ...base, key: `papers:${f.ids.join()}`, app: 'docs', title: n === 1 ? '1 paper hasn’t been looked up' : `${n} papers haven’t been looked up`, detail: 'Mobius can ask doi.org and Crossref whether they exist, are the ones you mean, and still stand.',
      fix: { do: 'papers', ids: f.ids, label: n === 1 ? 'Look it up' : 'Look them up', done: n === 1 ? 'Found, and it still stands' : `All ${n} found, and they still stand` } };
  }
  const thing = f.what ? ` ${f.what}` : '';
  const too = f.too ? `${start(named(f.too))} says ${f.kind === 'count' ? f.to.toLowerCase() : f.said} too.` : `${sharing ? 'This document' : 'This message'} says ${f.kind === 'count' ? f.words.toLowerCase() : f.words}.`;
  const said = f.kind === 'count' ? `${f.to.toLowerCase()}${thing}` : f.said;
  const title = f.from.in === 'sent' ? `You told ${firstName(f.from)} ${said}${onDay(f.from.day, now)}`
    : f.from.in === 'received' ? `${firstName(f.from)} said ${said}${onDay(f.from.day, now)}`
    : f.from.in === 'event' ? `${f.from.title} is on ${dayWords(f.from.on, now)} in your calendar`
    : `${start(named(f.from))} says ${said}`;
  const target = sharing ? targetOfSource(f.from) : null;
  return { ...base, app: appOf(f.from), title, detail: too, fix: target ? { do: 'open', target, label: `Open ${f.from.in === 'event' ? 'the event' : 'it'}`, done: 'Opened' } : swap(f.to) };
}

/** Papers looked up that are not as they should be, each a thing to check. `going`: the document, to find where each is cited. */
export function heldChecks(papers: readonly PaperHeld[], going: string): Check[] {
  const lines = going.split('\n');
  const row = (p: PaperHeld, title: string, detail: string): Check => {
    const text = lines.find((l) => l.includes(`@${p.id}`)) ?? '';
    return { key: `paper:${p.id}`, app: 'docs', title, detail, words: `@${p.id}`, text, paper: p.id, fix: { do: 'show', label: 'Show me', done: 'Shown' } };
  };
  return papers.flatMap((p) => {
    const named = `“${p.title}”`;
    switch (p.state) {
      case 'withdrawn': return [row(p, 'This paper was withdrawn', `${named} has a public notice that says so.`)];
      case 'doubted': return [row(p, 'This paper is in doubt', `The journal has published its concerns about ${named}.`)];
      case 'none': return [row(p, 'This paper’s DOI doesn’t exist', `Nothing is registered under the DOI you have for ${named}.`)];
      case 'other': return [row(p, 'This DOI is another paper’s', `You cite ${named}. Its DOI belongs to “${p.is ?? ''}”.`)];
      case 'unfound': return [row(p, 'This paper wasn’t found', `Crossref has no paper called ${named}. Not everything is listed there, such as many older books.`)];
      case 'unknown': return [row(p, 'This paper couldn’t be looked up', `There was no answer about ${named} just now.`)];
      default: return [];
    }
  });
}

/** A time as written ("10:00", "3pm", "noon"), in words that name a day and a time. */
const CLOCK = /(?<![\d:/-])(?:\d{1,2}:[0-5]\d(?:\s?[ap]\.?m\b\.?)?|\d{1,2}\s?[ap]\.?m\b\.?|(?:noon|midday)(?!\w)|(?<=\b(?:at|from)\s)\d{1,2}(?![\d:/]))/i;

/** `iso`'s time written as `was` is: "10:00" to "11:00", "3 PM" to "4 PM", "3:00" (in the afternoon) to "4:30". */
export function writeClock(was: string, from: string, iso: string): string {
  const at = localDate(iso), asked = localDate(from);
  const half = /(\s?)([ap])(\.?)m\b(\.?)/i.exec(was);
  const said = Number(/\d+/.exec(was)?.[0] ?? Number.NaN);
  const twelve = Boolean(half) || (said < 12 && asked.getHours() === said + 12);
  const h = twelve ? at.getHours() % 12 || 12 : at.getHours();
  const m = String(at.getMinutes()).padStart(2, '0');
  const time = !was.includes(':') && at.getMinutes() === 0 && !/noon|midday/i.test(was) ? String(h) : `${h}:${m}`;
  if (!half) return time;
  const letter = at.getHours() < 12 ? 'a' : 'p', upper = half[2] === half[2]!.toUpperCase();
  return `${time}${half[1]}${upper ? letter.toUpperCase() : letter}${half[3]}${upper ? 'M' : 'm'}${half[4]}`;
}

const plain = (text: string) => new Set((text.toLowerCase().match(/\p{L}{3,}/gu) ?? []).filter((w) => !/^(with|the|and|for|call|meeting|call|day)$/.test(w)));

/** Parts of an address that are no one's name. */
const SHARED = /^(admin|contact|desk|hello|help|info|mail|noreply|office|orders|reply|sales|service|support|team)$/;
/** The names of the people in a To or Cc line, from what is written beside an address or the address itself. */
export const namesIn = (line: string): string[] => [...plain(line.replace(/@[^\s<>,;"]+/g, ' '))].filter((w) => !SHARED.test(w));

/**
 * Whether `event` is what the message is about, so that being there is no clash: made from the email it answers, with
 * someone it goes to, or named in the sentence or the subject.
 */
function isAbout(event: CalendarEvent, going: BusyGoing, line: string): boolean {
  if (going.replyTo && event.with?.some((w) => w.kind === 'mail' && w.id === going.replyTo)) return true;
  if ([...(event.attendees ?? []), ...(event.organizer ? [event.organizer] : [])].some((p) => going.to.includes(p.email.toLowerCase()))) return true;
  const told = plain(`${line} ${going.subject}`), name = [...plain(event.title)];
  return name.some((w) => going.people?.includes(w)) || (name.length > 0 && name.every((w) => told.has(w)));
}

interface BusyGoing { text: string; subject: string; to: readonly string[]; people?: readonly string[]; replyTo?: string }

/** Times in the message when the person already has something else on. */
export async function busyTimes(going: BusyGoing, eventsOf: (day: string) => Promise<readonly CalendarEvent[]>, now = new Date()): Promise<Check[]> {
  const out: Check[] = [];
  for (const said of saidTimes(going.text, now, now).slice(0, 6)) {
    const line = going.text.slice(going.text.lastIndexOf('\n', said.from - 1) + 1).split('\n')[0]!;
    const words = CLOCK.exec(going.text.slice(said.from, said.to))?.[0];
    if (!words || /^\s*>/.test(line)) continue;
    const at = localDate(said.start), day = isoDay(at), open = at.getHours() * 60 + at.getMinutes();
    const events = await eventsOf(day);
    const others = events.filter((e) => !isAbout(e, going, line));
    const asked = { from: said.from, to: said.to, day, open, close: 1440, minutes: Math.max(15, Math.round((localDate(said.end).getTime() - at.getTime()) / 60_000)), exact: true };
    const clash = roomFor(asked, others, now).clash;
    if (!clash) continue;
    // Free of everything, the meeting it is about too.
    const room = roomFor(asked, events, now);
    const when = dayWords(day, now), to = room.start ? writeClock(words, said.start, room.start) : null;
    out.push({
      key: `busy:${said.start}`, app: 'calendar', words, text: line,
      title: `You’re busy ${when} at ${clock(said.start)}`,
      detail: `${clash.title || 'An event'}, until ${clock(clash.end)}. ${room.start ? `You’re free at ${clock(room.start)}.` : `There is no room left that day.`}`,
      fix: to ? { do: 'swap', to, label: `Change to ${to}`, done: `Changed to ${to}` } : { do: 'open', target: { app: 'calendar', date: day, event: clash.id }, label: 'Open the day', done: 'Opened' },
    });
  }
  return out;
}

/** The addresses in a To or Cc line. */
export const addressesIn = (line: string): string[] => [...line.matchAll(/[^\s<>,;"]+@[^\s<>,;"]+/g)].map((m) => m[0].toLowerCase());

/** Everything to check in what is about to go out, in the order it is read. */
export async function lookAt(going: LookGoing, sharing = false): Promise<Check[]> {
  if (!secondLookOn() || !going.text.trim()) return [];
  const calendar = window.mobius.calendar;
  const [found, busy] = await Promise.all([
    window.mobius.follow?.look(going).catch(() => null),
    sharing || !calendar ? [] : busyTimes({ text: going.text, subject: going.subject, to: going.to ?? [], ...(going.people ? { people: going.people } : {}), ...(going.replyTo ? { replyTo: going.replyTo } : {}) }, async (day) => { const e = await calendar.events(day, day); return isNotesFailure(e) ? [] : e; }).catch(() => []),
  ]);
  const at = (c: Check) => going.text.indexOf(c.text) + c.text.indexOf(c.words);
  return [...(found?.ok ? found.found.map((f) => checkOf(f, sharing)) : []), ...busy].sort((a, b) => at(a) - at(b));
}

/** Asks the window to open what a check names: `detail` is its HubTarget. */
export const OPEN_SOURCE_EVENT = 'mobius:open-source';
