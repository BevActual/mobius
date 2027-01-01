/**
 * "Between you" (docs/design/contacts-app.md): the latest real things with someone, from Mail, Calendar, Tasks and Docs.
 * Only what is certain is listed: mail and meetings by an address on their card, tasks and documents that hold that
 * address or their whole name, or that were made from one of those emails, meetings or chats.
 */
import { isNotesFailure, type CalendarEvent, type ChatChannel, type Contact, type MailMessage, type NoteHit, type TaskItem } from '@mobius/shared';
import { isoDay, localDate } from '../../common/time/calendar-view';
import type { HubTarget } from '../../common/work/search-hub';

export interface BetweenRow {
  key: string;
  kind: 'mail' | 'event' | 'task' | 'doc';
  title: string;
  sub: string;
  /** When, in ms, for the order; 0 when it has no day. */
  at: number;
  /** When, in words, at the row's end. */
  when: string;
  /** It asks for something: an answer, being there, doing it. */
  waits: boolean;
  target: HubTarget;
  /** The meeting itself, for `event`. */
  event?: CalendarEvent;
}
/** Someone's direct chat in Messages. */
export interface DirectChat { account: string; channel: string; name: string; last: number }
/** Whom to look for: their addresses, their name when it is theirs alone, and their chats. */
export interface Whom { emails: string[]; name: string; chats: DirectChat[] }

const DAY = 86_400_000;
export const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Whether words hold a whole name: "Ana Lima" is not in "Ana Limardo". */
export const saysName = (text: string, name: string): boolean => name !== '' && ` ${plain(text)} `.includes(` ${plain(name)} `);
/** Whether words hold an address, and not one that only ends or starts with it (`ana@x.com` in `susana@x.com`). */
export function saysEmail(text: string, email: string): boolean {
  const all = text.toLowerCase();
  for (let i = all.indexOf(email); i >= 0; i = all.indexOf(email, i + 1)) {
    if (!/[\w.+-]/.test(all[i - 1] ?? ' ') && !/^(?:[\w-]|\.\w)/.test(all.slice(i + email.length))) return true;
  }
  return false;
}
const says = (text: string, whom: Whom) => saysName(text, whom.name) || whom.emails.some((e) => saysEmail(text, e));

/** A first name alone, or a name on another card too, says nothing for certain, so neither is looked for. */
export function whomOf(p: Contact, people: readonly Contact[], chats: readonly DirectChat[]): Whom {
  const name = plain(p.name);
  const theirs = name.includes(' ') && !people.some((o) => o !== p && plain(o.name) === name);
  return {
    emails: [...new Set(p.emails.map((e) => e.value.trim().toLowerCase()).filter((e) => e.includes('@')))].slice(0, 5),
    name: theirs ? p.name.trim() : '',
    chats: theirs ? chats.filter((c) => plain(c.name) === name) : [],
  };
}

/** The day in words, near ones by name: "Today", "Tomorrow", "Thursday", "Dec 12", with the year when it is another. */
export function dayWords(at: Date, now: Date): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const n = Math.round((day(at) - day(now)) / DAY);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (Math.abs(n) < 7) return at.toLocaleDateString(undefined, { weekday: 'long' });
  return at.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}
const clock = (at: Date) => at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** How long an event is: "30 minutes", "1 hour", "1 h 30 min", "All day". */
export function lengthWords(e: Pick<CalendarEvent, 'start' | 'end' | 'allDay'>): string {
  const minutes = Math.round((localDate(e.end).getTime() - localDate(e.start).getTime()) / 60_000);
  if (e.allDay) return minutes > 1500 ? `${Math.round(minutes / 1440)} days` : 'all day';
  if (minutes <= 0) return '';
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return h === 0 ? `${m} minutes` : m === 0 ? (h === 1 ? '1 hour' : `${h} hours`) : `${h} h ${m} min`;
}

export const withWhom = (events: readonly CalendarEvent[], whom: Whom): CalendarEvent[] =>
  events.filter((e) => [...(e.attendees ?? []), ...(e.organizer ? [e.organizer] : [])].some((p) => whom.emails.includes(p.email.trim().toLowerCase())));

/** Their conversations in Mail, the newest message of each, newest first. */
export function mailRows(messages: readonly MailMessage[], whom: Whom, now: Date): BetweenRow[] {
  const theirs = messages.filter((m) => [m.from, ...m.to, ...m.cc].some((p) => whom.emails.includes(p.email.trim().toLowerCase()))).sort((a, b) => b.dateMs - a.dateMs);
  const threads = new Set<string>();
  const out: BetweenRow[] = [];
  for (const m of theirs) {
    const ids = [m.messageId, ...(m.references ?? [])].filter((id): id is string => !!id);
    const had = ids.some((id) => threads.has(id));
    ids.forEach((id) => threads.add(id));
    if (had) continue;
    const at = new Date(m.dateMs), day = dayWords(at, now);
    const asked = m.box === 'inbox' && m.needsReply === true && !m.archived;
    const from = whom.emails.includes(m.from.email.trim().toLowerCase());
    out.push({
      key: `mail:${m.id}`, kind: 'mail', title: m.subject.trim() || '(no subject)', at: m.dateMs, when: day === 'Today' ? clock(at) : day, waits: asked,
      sub: asked ? 'Waits for your answer' : from ? (m.seen ? 'From them' : 'From them, not read yet') : m.box === 'sent' ? 'From you' : 'You were both on it',
      target: { app: 'mail', id: m.id },
    });
  }
  return out;
}

/** Meetings with them: the coming ones soonest first, then the past ones newest first. */
export function eventRows(events: readonly CalendarEvent[], whom: Whom, now: Date): BetweenRow[] {
  const all = withWhom(events, whom).map((e) => ({ e, start: localDate(e.start), over: localDate(e.end).getTime() < now.getTime() }));
  all.sort((a, b) => Number(a.over) - Number(b.over) || (a.over ? -1 : 1) * (a.start.getTime() - b.start.getTime()));
  return all.map(({ e, start, over }) => {
    const day = dayWords(start, now), long = lengthWords(e);
    return {
      key: `event:${e.calendar}/${e.id}/${e.start}`, kind: 'event', title: e.title || '(no title)', at: start.getTime(), waits: !over,
      sub: [day, long].filter(Boolean).join(', '), when: e.allDay ? '' : clock(start), target: { app: 'calendar', date: e.start.slice(0, 10), event: e.id }, event: e,
    };
  });
}

/** Tasks still to do that name them, or were made from one of their emails, meetings or chats. Due ones first. */
export function taskRows(lists: readonly { list: string; tasks: readonly TaskItem[] }[], whom: Whom, madeFrom: { mail: ReadonlySet<string>; events: ReadonlySet<string> }, now: Date): BetweenRow[] {
  const chats = whom.chats.map((c) => `${encodeURIComponent(c.account)}/${encodeURIComponent(c.channel)}/`);
  const out = lists.flatMap(({ list, tasks }) => tasks.filter((t) => !t.done).flatMap((t): BetweenRow[] => {
    const from = !t.from ? '' : t.from.kind === 'mail' && madeFrom.mail.has(t.from.id) ? 'From your email'
      : t.from.kind === 'event' && madeFrom.events.has(t.from.id.slice(t.from.id.indexOf('/') + 1)) ? 'From your meeting'
        : t.from.kind === 'message' && chats.some((c) => t.from!.id.startsWith(c)) ? 'From your chat' : '';
    if (!from && !says(`${t.text}\n${t.notes ?? ''}`, whom)) return [];
    const due = t.due ? localDate(t.due) : null;
    return [{ key: `task:${list}/${t.line}`, kind: 'task', title: t.text, sub: from ? `${from}, in ${list}` : `In ${list}`, at: due?.getTime() ?? 0, when: due ? dayWords(due, now) : '', waits: true, target: { app: 'tasks', list, task: t.text } }];
  }));
  return out.sort((a, b) => Number(a.at === 0) - Number(b.at === 0) || a.at - b.at);
}

export function docRows(hits: readonly NoteHit[], modified: ReadonlyMap<string, number>, now: Date): BetweenRow[] {
  const seen = new Set<string>();
  return hits.filter((h) => !seen.has(h.path) && seen.add(h.path)).map((h): BetweenRow => {
    const at = modified.get(h.path) ?? 0;
    return { key: `doc:${h.path}`, kind: 'doc', title: h.title, sub: `Names them, in ${h.notebook}`, at, when: at ? dayWords(new Date(at), now) : '', waits: false, target: { app: 'docs', path: h.path, title: h.title } };
  }).sort((a, b) => b.at - a.at);
}

/** How many show before "Show more". */
export const FIRST = 5;
/** What waits comes first (an answer, the next meetings, a task), then the rest by newest, and coming meetings last. */
export function inOrder(mail: readonly BetweenRow[], events: readonly BetweenRow[], tasks: readonly BetweenRow[], docs: readonly BetweenRow[]): BetweenRow[] {
  const lead = [...mail.filter((r) => r.waits).slice(0, 1), ...events.filter((r) => r.waits).slice(0, 1), ...tasks.slice(0, 1)];
  const rest = [...mail, ...events, ...tasks, ...docs].filter((r) => !lead.includes(r));
  const past = rest.filter((r) => r.kind === 'mail' || r.kind === 'doc' || !r.waits).sort((a, b) => b.at - a.at);
  return [...lead, ...past, ...rest.filter((r) => !past.includes(r))];
}

/* ---- Reading. Each answer is kept until its app says something changed, so going up and down the list asks once. */
const kept = new Map<string, { got: Promise<unknown>; app: string; at: number }>();
let heard = false;
let telling: number | undefined;
// Mail arriving says so many times in a row: it is read again once, when that has settled for a moment.
const tell = () => { telling ??= window.setTimeout(() => { telling = undefined; listeners.forEach((l) => l()); }, 1000); };
function hear() {
  if (heard) return;
  heard = true;
  const drop = (app: string) => () => { for (const [k, v] of kept) if (v.app === app) kept.delete(k); tell(); };
  const m = window.mobius;
  m.mail?.onChanged(drop('mail'));
  m.calendar?.onChanged(drop('calendar'));
  m.tasks?.onChanged(drop('tasks'));
  m.docs?.onChanged(drop('docs'));
}
const listeners = new Set<() => void>();
/** Hears that something read here may have changed. */
export const onBetweenChanged = (l: () => void) => { hear(); listeners.add(l); return () => { listeners.delete(l); }; };
/** The answer kept for `key`, asked for anew when it is gone or older than `ms`. A failure is an empty answer, and is not kept. */
function once<T>(app: string, key: string, ask: () => Promise<T>, empty: T, ms = 10 * 60_000): Promise<T> {
  hear();
  const at = `${app}:${key}`, had = kept.get(at);
  if (had && Date.now() - had.at < ms) return had.got as Promise<T>;
  if (kept.size > 300) kept.clear();
  const got = ask().then((r) => { if (isNotesFailure(r as never)) throw new Error('not read'); return r; }).catch(() => { if (kept.get(at)?.got === got) kept.delete(at); return empty; });
  kept.set(at, { got, app, at: Date.now() });
  return got;
}
type Read<T> = Exclude<T, { ok: false; message: string }>;

/** The month behind and the 60 days ahead, for everyone's meetings. */
export function readEvents(now: Date): Promise<CalendarEvent[]> {
  const cal = window.mobius.calendar;
  if (!cal) return Promise.resolve([]);
  return once('calendar', isoDay(now), () => cal.events(isoDay(new Date(now.getTime() - 30 * DAY)), isoDay(new Date(now.getTime() + 60 * DAY))) as Promise<CalendarEvent[]>, []);
}
/** Everyone there is a direct chat with, on the accounts that are signed in. */
export function readChats(): Promise<DirectChat[]> {
  const api = window.mobius.messages;
  if (!api) return Promise.resolve([]);
  return once('messages', 'direct', async () => {
    const accounts = await api.accounts();
    if (isNotesFailure(accounts)) return [];
    const lists = await Promise.all(accounts.filter((a) => a.status === 'ready').map((a) => api.channels(a.id).catch(() => [] as ChatChannel[])));
    return lists.flatMap((l) => (isNotesFailure(l) ? [] : l)).filter((c) => c.kind === 'direct').map((c) => ({ account: c.account, channel: c.id, name: c.name, last: c.last ?? 0 })).sort((a, b) => b.last - a.last);
  }, [], 60_000);
}

async function readDocs(whom: Whom): Promise<{ hits: NoteHit[]; modified: Map<string, number> }> {
  const api = window.mobius.docs;
  const none = { hits: [], modified: new Map<string, number>() };
  if (!api || (!whom.name && !whom.emails.length)) return none;
  const lists = await Promise.all([whom.name, ...whom.emails.slice(0, 2)].filter(Boolean).map((q) => once('docs', `find ${q}`, () => api.search(q) as Promise<NoteHit[]>, [])));
  const found = [...new Map(lists.flat().map((h) => [h.path, h])).values()].slice(0, 12);
  if (!found.length) return none;
  // The search finds pages with each word somewhere; the page itself says whether it is their whole name.
  const hits = (await Promise.all(found.map(async (h) => {
    if (says(`${h.title}\n${h.line}`, whom)) return h;
    const page = await once<{ content: string } | null>('docs', `read ${h.path}`, () => api.read(h.path) as Promise<{ content: string }>, null);
    return page && says(page.content, whom) ? h : null;
  }))).filter((h): h is NoteHit => h !== null);
  const books = hits.length ? await once('docs', 'list', () => api.list() as Promise<Read<Awaited<ReturnType<typeof api.list>>>>, []) : [];
  return { hits, modified: new Map(books.flatMap((b) => b.pages.map((p) => [p.path, p.modified] as const))) };
}

/** Everything between you and them, in the order it is shown. */
export async function readBetween(whom: Whom, now: Date): Promise<BetweenRow[]> {
  const { mail: post, tasks: todo } = window.mobius;
  // One look for each address, as a word: it is found in From and in To, in a single pass over the mailbox.
  const mailOf = async () => {
    if (!post) return [];
    const lists = await Promise.all(whom.emails.slice(0, 3).map((e) => once('mail', e, () => post.list('all', 'all', `"${e}"`) as Promise<MailMessage[]>, [])));
    return [...new Map(lists.flat().map((m) => [m.id, m])).values()];
  };
  const listsOf = async () => {
    if (!todo) return [];
    return once('tasks', 'all', async () => {
      const names = await todo.lists();
      if (isNotesFailure(names)) return [];
      return (await Promise.all(names.filter((l) => l.open > 0).map((l) => todo.read(l.name)))).flatMap((l) => (isNotesFailure(l) ? [] : [l]));
    }, []);
  };
  const [mail, events, lists, docs] = await Promise.all([mailOf(), whom.emails.length ? readEvents(now) : Promise.resolve([]), listsOf(), readDocs(whom)]);
  const theirs = withWhom(events, whom);
  const letters = mailRows(mail, whom, now);
  const mailIds = new Set(mail.filter((m) => [m.from, ...m.to, ...m.cc].some((p) => whom.emails.includes(p.email.trim().toLowerCase()))).map((m) => m.id));
  return inOrder(letters.slice(0, 10), eventRows(theirs, whom, now).slice(0, 8), taskRows(lists, whom, { mail: mailIds, events: new Set(theirs.map((e) => e.id)) }, now).slice(0, 8), docRows(docs.hits, docs.modified, now).slice(0, 6));
}
