/**
 * The apps on a phone (docs/design/phone.md): what each of their pages shows, and what a press or a sentence there does.
 * It goes through what the apps themselves use, so a phone sorts mail, reads a sentence and plans the day as they do.
 */
import { isNotesFailure, type CalendarEvent, type MailDraft, type MailMessage, type MobiusBridge, type PhoneCalendar, type PhoneDesk, type PhoneEmail, type PhoneItem, type PhoneMail, type PhoneMailRow, type PhoneNote, type PhoneNoteCard, type PhoneTask, type PhoneTaskRow, type PhoneTasks, type PhoneThing, type TaskItem } from '@mobius/shared';
import { allDayOn, addDays, calendarColor, eventsOn, hiddenCalendars, isoDay, localDate, placeDay } from '../common/time/calendar-view';
import { timeLabel } from '../common/time/dates';
import { readEvent } from '../common/time/said-event';
import { dueWords } from '../common/time/make-tasks';
import { byDay, DEFAULT_LIST_NAME, dueLabel, listColor, nest, parseWhenAndTime, searchTasks, smartView, timeWords, upcomingDay, type Located } from '../common/time/tasks-view';
import { isLockedNote, lockedTitle } from '../common/library/note-lock';
import { readKept } from '../apps/home/home-state';
import { sortInbox, type InboxItem } from '../apps/home/inbox';
import { asksFirst, readyFor, sentIn, withAsks } from '../apps/mail/mail-needs';
import { earlierIn, previewFor, threads, type Thread } from '../apps/mail/mail-threads';
import { quoted, reSubject, withSignature } from '../apps/mail/useMail';
import { draftOf } from '../apps/calendar/QuickEvent';
import { dayPlan, eventsLeft } from '../apps/tasks/tasks-day';
import { faceOf, wallThings } from '../apps/notes/wall-card';
import { withBoxAt } from '../apps/notes/note-ticks';

export type AppsApi = Partial<Pick<MobiusBridge, 'mail' | 'notes' | 'calendar' | 'tasks' | 'projects' | 'agent' | 'preferences'>>;
export type Moved = 'mail' | 'doc' | 'message' | 'calendar' | 'tasks' | 'notes';

export class Refused extends Error {}
export const refuse = (words: string): never => { throw new Refused(words); };
const MOST_TEXT = 200_000, MOST_ROWS = 60, MOST_CARDS = 60, MOST_FOUND = 6;
export const textOf = (v: unknown, most = 20_000): string => (typeof v === 'string' && v.trim() && v.length <= most ? v : refuse('Mobius didn’t understand that.'));
/** What came back, or its own words for why it didn't. */
const got = <T>(v: T): Exclude<T, { ok: false; message: string }> => (isNotesFailure(v) ? refuse(v.message) : v) as Exclude<T, { ok: false; message: string }>;
const dayOf = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && isoDay(localDate(v)) === v ? v : refuse('Mobius didn’t understand that.'));
const have = <T>(v: T | undefined, app: string): T => v ?? refuse(`${app} is not available.`);
const nameOf = (p: { name: string; email: string }) => p.name || p.email;

// ---- Mail

const mailRow = (t: Thread, drafts: readonly MailDraft[]): PhoneMailRow => {
  const m = t.latest, ready = readyFor(t, drafts);
  return { id: m.id, from: nameOf(m.from), email: m.from.email, subject: m.subject || '(no subject)', preview: previewFor(m.subject, m.preview).slice(0, 200), at: m.dateMs, unread: t.unread, count: t.messages.length, ...(ready ? { ready: ready.by } : {}) };
};

async function inbox(api: AppsApi) {
  const mail = have(api.mail, 'Mail');
  const [accounts, all, sent, drafts] = await Promise.all([mail.accounts(), mail.list('inbox', 'all', ''), mail.list('sent', 'all', ''), mail.drafts()]);
  const now = Date.now(), here = got(all).filter((m) => !m.archived && !m.trashed && !((m.laterMs ?? 0) > now));
  return { accounts: got(accounts), here, drafts: got(drafts), sent: sentIn(got(sent)) };
}

async function mailPage(api: AppsApi, label: unknown): Promise<PhoneMail> {
  const { accounts, here, drafts, sent } = await inbox(api);
  if (label === 'transactions' || label === 'updates') return { accounts: accounts.length, asks: [], other: threads(here.filter((m) => m.category === label)).slice(0, MOST_ROWS).map((t) => mailRow(t, drafts)), rest: [] };
  const { rows: first, asks, nothing } = asksFirst(threads(withAsks(here.filter((m) => m.category === 'primary'), here, drafts, sent)), drafts, sent);
  const rows = [...first, ...nothing];
  const shown = rows.slice(0, Math.max(asks, MOST_ROWS)).map((t) => mailRow(t, drafts));
  return { accounts: accounts.length, asks: shown.slice(0, asks), other: shown.slice(asks), rest: (['transactions', 'updates'] as const).map((l) => ({ label: l, count: threads(here.filter((m) => m.category === l)).length })).filter((r) => r.count > 0) };
}

/** A draft's own words, and what stands under them: the signature and what it quotes. */
export function ownWords(body: string): { words: string; under: string } {
  const at = [/\n+-- \n/, /\n+On [^\n]+ wrote:\n>/].map((r) => body.search(r)).filter((i) => i >= 0);
  const cut = at.length ? Math.min(...at) : /^-- \n/.test(body) ? 0 : body.length;
  return { words: body.slice(0, cut).trim(), under: body.slice(cut) };
}

async function email(api: AppsApi, id: string): Promise<PhoneEmail> {
  const mail = have(api.mail, 'Mail');
  const [content, all, drafts] = await Promise.all([mail.read(id), mail.list('all', 'all', ''), mail.drafts()]);
  const m = got(content), every = got(all), kept = got(drafts), row = every.find((x) => x.id === id);
  const mine = row ? threads([row, ...earlierIn(every, row)])[0] : undefined;
  const reply = mine ? readyFor(mine, kept) : undefined;
  return {
    id, from: nameOf(m.from), email: m.from.email, to: [...m.to, ...m.cc].map(nameOf).slice(0, 6).join(', '), subject: m.subject || '(no subject)', at: m.dateMs, text: m.text.trim().slice(0, MOST_TEXT), archived: row?.archived === true,
    files: (m.files ?? m.attachments.map((name) => ({ name, size: 0 }))).map(({ name, size }) => ({ name, size })),
    earlier: row ? earlierIn(every, row).slice(-20).map((x) => ({ id: x.id, from: x.box === 'sent' ? 'You' : nameOf(x.from), at: x.dateMs, preview: x.preview.slice(0, 160) })) : [],
    ...(reply ? { reply: { draft: reply.id, by: reply.by, to: reply.toName || reply.to, body: ownWords(reply.body).words, files: (reply.files ?? []).map((f) => f.name) } } : {}),
  };
}

const SENT = 'mobius.phone.sent';
const sentWords = (): string[] => { try { const v: unknown = JSON.parse(window.localStorage.getItem(SENT) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } };
/** Sends a draft, once for each of the phone's words for it: Mobius may have been closed between the sending and its answer. */
async function sendOnce(api: AppsApi, once: unknown, make: () => Promise<MailDraft>): Promise<string> {
  const word = textOf(once, 120), keep = (words: string[]) => { try { window.localStorage.setItem(SENT, JSON.stringify(words.slice(-60))); } catch { /* not kept */ } };
  if (sentWords().includes(word)) return 'Sent';
  const draft = await make();
  keep([...sentWords(), word]);
  const sent = await api.mail!.send(draft.id);
  if (!isNotesFailure(sent)) return 'Sent';
  keep(sentWords().filter((w) => w !== word));
  return refuse(`It wasn’t sent: ${sent.message} It’s in Drafts.`);
}

const signature = async (api: AppsApi, account: string): Promise<string> => (await api.preferences?.get().catch(() => undefined))?.mailSignatures?.[account] ?? '';

async function reply(api: AppsApi, a: Record<string, unknown>): Promise<string> {
  const mail = have(api.mail, 'Mail'), id = textOf(a.id, 500), body = textOf(a.body);
  return sendOnce(api, a.once, async () => {
    if (a.draft !== undefined) {
      // The very reply that was read, still not sent: its address, files and what stands under its words stay.
      const was = got(await mail.drafts()).find((d) => d.id === a.draft && !d.sendAtMs) ?? refuse('That reply isn’t there any more.');
      if (!was.to.trim()) return refuse('It has nobody to go to.');
      return got(await mail.saveDraft({ ...was, by: 'you', body: `${body.trim()}${ownWords(was.body).under}` }));
    }
    const to = got(await mail.read(id)), account = got(await mail.list('all', 'all', '')).find((m) => m.id === id)?.account ?? '';
    return got(await mail.saveDraft({ ...(account ? { account } : {}), to: to.from.email, cc: '', subject: reSubject(to.subject), body: `${body.trim()}${withSignature(quoted(to), await signature(api, account))}`, replyTo: id, replyAll: false }));
  });
}

async function write(api: AppsApi, a: Record<string, unknown>): Promise<string> {
  const mail = have(api.mail, 'Mail'), to = textOf(a.to, 2000).trim(), body = textOf(a.body), subject = typeof a.subject === 'string' ? a.subject.trim().slice(0, 500) : '';
  if (!to.split(',').every((x) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(x.trim()))) return refuse('That isn’t an email address.');
  return sendOnce(api, a.once, async () => {
    const account = got(await mail.accounts())[0]?.id ?? refuse('No mail account is connected on your computer.');
    return got(await mail.saveDraft({ account, to, cc: '', subject, body: `${body.trim()}${withSignature('', await signature(api, account))}`, replyTo: null }));
  });
}

// ---- Calendar

async function eventsShown(api: AppsApi, from: string, to: string): Promise<{ events: CalendarEvent[]; calendars: string[] }> {
  const calendar = have(api.calendar, 'Calendar'), hidden = hiddenCalendars();
  const [events, calendars] = await Promise.all([calendar.events(from, to), calendar.calendars()]);
  return { events: got(events).filter((e) => !hidden.has(e.calendar)), calendars: got(calendars) };
}

async function calendarPage(api: AppsApi, from: string): Promise<PhoneCalendar> {
  const first = localDate(from), days = Array.from({ length: 7 }, (_, i) => addDays(first, i));
  const { events, calendars } = await eventsShown(api, from, isoDay(days[6]!));
  return {
    calendars: calendars.length,
    days: days.map((d) => ({
      day: isoDay(d),
      allDay: allDayOn(events, d).map((e) => ({ title: e.title || 'Event', color: calendarColor(calendars, e.calendar) })),
      events: placeDay(events, d, 30).map(({ event: e, ...at }) => ({ id: e.id, calendar: e.calendar, title: e.title || 'Event', place: e.location, start: e.start, end: e.end, color: calendarColor(calendars, e.calendar), ...at })),
    })),
  };
}

async function addEvent(api: AppsApi, a: Record<string, unknown>): Promise<unknown> {
  const calendar = have(api.calendar, 'Calendar');
  const said = readEvent(textOf(a.text, 200), new Date(), dayOf(a.day)) ?? refuse('Say when, such as “Lunch with Ana Friday at 1”.');
  const own = got(await calendar.sources()).filter((s) => !s.readOnly).map((s) => s.name), hidden = hiddenCalendars();
  const made = got(await calendar.add(own.find((c) => !hidden.has(c)) ?? own[0] ?? 'Calendar', draftOf(said)));
  return { said: `Added “${made.title}”`, event: { calendar: made.calendar, id: made.id, day: made.start.slice(0, 10) } };
}

// ---- Tasks

async function taskLists(api: AppsApi): Promise<Record<string, TaskItem[]>> {
  const tasks = have(api.tasks, 'Tasks'), names = got(await tasks.lists()).map((l) => l.name);
  return Object.fromEntries(await Promise.all(names.map(async (n) => { const one = await tasks.read(n); return [n, isNotesFailure(one) ? [] : one.tasks] as const; })));
}

/** A list's color as the drawing has it: what a ring is drawn in. */
function taskRow({ list, task }: Located, now: Date, inList = false): PhoneTask {
  const day = task.due ? dueLabel(task.due, now) : null, today = isoDay(now);
  const when = day && task.due !== today ? `Due ${/^(Today|Tomorrow|Yesterday)$/.test(day.text) ? day.text.toLowerCase() : day.text}` : '';
  const from = task.from ? { mail: 'From your email', note: 'From a note', doc: 'From a document', page: 'From a page', message: 'From a message', board: 'From a whiteboard', event: 'From an event' }[task.from.kind] : '';
  const note = [when, task.time ? timeWords(task.time, now) : '', from || (inList || list === DEFAULT_LIST_NAME ? '' : list)].filter(Boolean).join(', ');
  return { list, line: task.line, text: task.text, note, late: day?.tone === 'late', done: task.done, color: listColor(list) };
}

const saidAt = (minutes: number, now: Date) => {
  const words = timeLabel(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, minutes));
  return minutes >= 480 && minutes < 1200 ? words.replace(/\s?[AP]M$/i, '') : words;
};

async function tasksPage(api: AppsApi, view: string): Promise<PhoneTasks> {
  const all = await taskLists(api), now = new Date(), lists = Object.keys(all);
  const top = (rows: readonly Located[]) => rows.filter((r) => r.task.parent == null);
  const page = (name: string, rows: readonly Located[], groups: PhoneTasks['groups']): PhoneTasks => ({ name, left: rows.filter((r) => !r.task.done).length, groups: groups.filter((g) => g.rows.length > 0), lists });
  const rowsOf = (rows: readonly Located[], inList = false): PhoneTaskRow[] => rows.map((r) => ({ task: taskRow(r, now, inList) }));
  if (view === 'today') {
    const today = isoDay(now), rows = top(smartView('today', all, now));
    const { events } = api.calendar ? await eventsShown(api, today, today).catch(() => ({ events: [] })) : { events: [] };
    const { allDay, timed } = eventsLeft(events, now);
    const groups: PhoneTasks['groups'] = allDay.length ? [{ title: '', rows: allDay.map((e) => ({ event: { title: e.title || 'Event', start: today } })) }] : [];
    for (const part of dayPlan(rows, timed, now, (r) => r.task)) {
      if (part.kind === 'event') groups.push({ title: '', rows: [{ event: { title: part.event.title || 'Event', start: part.event.start } }] });
      else groups.push({ title: part.to !== null && part.from === null ? `Before ${saidAt(part.to, now)}` : part.to === null && part.from !== null ? `After ${saidAt(part.from, now)}` : part.from !== null ? `${saidAt(part.from, now)} to ${saidAt(part.to!, now)}` : '', rows: rowsOf(part.rows) });
    }
    const done = top(smartView('completed', all, now)).filter((r) => r.task.doneOn === today);
    return page('Today', rows, [...groups, { title: 'Done today', rows: rowsOf(done) }]);
  }
  if (view === 'scheduled') { const rows = top(smartView('scheduled', all, now)); return page('Upcoming', rows, byDay(rows, now, (t) => upcomingDay(t, isoDay(now))).map((g) => ({ title: g.label, rows: rowsOf(g.rows) }))); }
  if (view === 'all') { const rows = top(smartView('all', all, now)); return page('Anytime', rows, lists.map((l) => ({ title: l, rows: rowsOf(rows.filter((r) => r.list === l), true) }))); }
  const list = view.startsWith('list:') ? view.slice(5) : '', items = Object.hasOwn(all, list) ? all[list]! : refuse('That list isn’t there any more.');
  const rows = nest(items).flatMap(({ task, subtasks }) => [task, ...subtasks]).map((task) => ({ list, task }));
  return page(list, rows, [{ title: '', rows: rowsOf(rows.filter((r) => !r.task.done), true) }, { title: 'Done', rows: rowsOf(rows.filter((r) => r.task.done).slice(-20), true) }]);
}

async function addTask(api: AppsApi, a: Record<string, unknown>): Promise<string> {
  const tasks = have(api.tasks, 'Tasks'), text = textOf(a.text, 500).trim(), view = textOf(a.view, 300), now = new Date(), today = isoDay(now);
  const list = view.startsWith('list:') ? view.slice(5) : DEFAULT_LIST_NAME;
  const said = parseWhenAndTime(text, now), due = said?.due ?? null;
  // Typed in Today it is for today, unless its words name another day (as in Tasks itself).
  const when = view === 'today' && (!said || said.due === today || /^(by|due)\b/i.test(said.phrase)) ? today : null;
  got(await tasks.add(list, said?.text ?? text, due, { ...(said?.time ? { time: said.time } : {}), ...(said?.repeat ? { repeat: said.repeat } : {}), ...(when ? { when } : {}) }));
  const words = dueWords({ due, ...(said?.time ? { time: said.time } : {}) }, now);
  return `Added to ${list}${words ? `, ${words}` : ''}`;
}

async function tick(api: AppsApi, a: Record<string, unknown>): Promise<string> {
  const tasks = have(api.tasks, 'Tasks'), list = textOf(a.list, 300), text = textOf(a.text, 2000), done = a.done === true;
  const items = got(await tasks.read(list)).tasks, same = items.filter((t) => t.text === text && t.done !== done);
  // Lines move while a phone is away: the task is found by its words, and by its line when two say the same.
  const it = same.find((t) => t.line === a.line) ?? (same.length === 1 ? same[0] : undefined);
  if (!it) return items.some((t) => t.text === text && t.done === done) ? (done ? 'Done' : 'Not done') : refuse('That task isn’t there any more.');
  got(await tasks.update(list, it.line, it.text, { done }));
  return done ? 'Done' : 'Not done';
}

// ---- Notes

async function notesPage(api: AppsApi): Promise<PhoneNoteCard[]> {
  const notes = have(api.notes, 'Notes');
  const things = wallThings({ notes: got(await notes.list()), cards: [], wiki: [] }, 'edited', null).slice(0, MOST_CARDS);
  return Promise.all(things.map(async (t): Promise<PhoneNoteCard> => {
    const page = await notes.read(t.path).catch(() => null);
    if (!page || isNotesFailure(page)) return { path: t.path, title: t.title, lines: [], more: 0, picture: null, locked: false, at: t.modified };
    if (isLockedNote(page.content)) return { path: t.path, title: lockedTitle(page.content) || t.title, lines: [], more: 0, picture: null, locked: true, at: t.modified };
    const f = faceOf(page.content, t.title);
    return { path: t.path, title: f.title, lines: f.lines, more: f.more, picture: f.picture, ...(f.recorded ? { recorded: true } : {}), locked: false, at: t.modified };
  }));
}

async function note(api: AppsApi, path: string): Promise<PhoneNote> {
  const page = got(await have(api.notes, 'Notes').read(path)), title = path.split('/').at(-1)!.replace(/\.md$/, '');
  if (isLockedNote(page.content)) return { path, title: lockedTitle(page.content) || title, content: '', modified: page.modified, locked: true };
  return { path, title, content: page.content.slice(0, MOST_TEXT), modified: page.modified, locked: false };
}

/** A picture small enough for a phone's card and its copy. */
async function picture(api: AppsApi, path: string, ref: string): Promise<{ url: string }> {
  const { dataUrl } = got((await have(api.notes, 'Notes').asset?.(path, ref)) ?? refuse('Notes is not available.'));
  const type = /^data:(image\/(?:png|jpeg|webp|gif|avif))/.exec(dataUrl)?.[1] ?? refuse('That picture can’t be shown here.');
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0))], { type }));
  const by = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height)), canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * by)), Math.max(1, Math.round(bitmap.height * by)));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.75 })).arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return { url: `data:image/webp;base64,${btoa(text)}` };
}

async function changeNote(api: AppsApi, path: string, change: (content: string, modified: number) => string | null): Promise<string> {
  const notes = have(api.notes, 'Notes'), page = got(await notes.read(path));
  if (isLockedNote(page.content)) return refuse('That note is locked. Open it on your computer.');
  const next = change(page.content, page.modified);
  if (next !== null && next !== page.content) got(await notes.save(path, next, page.modified));
  return 'Saved';
}

// ---- The Desk

async function needsAnswer(api: AppsApi, skip: ReadonlySet<string>): Promise<PhoneItem[]> {
  if (!api.mail) return [];
  const { here, drafts, sent } = await inbox(api), { rows, asks } = asksFirst(threads(here), drafts, sent);
  const kept = readKept();
  const items = rows.slice(0, asks).filter((t) => !t.messages.some((m) => skip.has(m.id))).map((t) => ({ t, item: { key: `reply:${(t.messages.find((m) => m.needsReply) ?? t.latest).id}` } as InboxItem }));
  const left = new Set(sortInbox(items.map((i) => i.item), kept, Date.now()).shown.map((i) => i.key));
  return items.filter((i) => left.has(i.item.key)).map(({ t }) => {
    const ready = readyFor(t, drafts);
    return { key: `mail:${t.latest.id}`, app: 'mail', title: `Reply to ${nameOf(t.latest.from)}`, text: ready ? (ready.by === 'mobius' ? 'Mobius wrote one for you' : 'You began one') : t.latest.subject || '(no subject)' };
  });
}

async function today(api: AppsApi): Promise<PhoneDesk['today']> {
  const now = new Date(), day = isoDay(now);
  const events = api.calendar ? eventsOn((await eventsShown(api, day, day)).events, now).filter((e) => e.allDay || localDate(e.end) > now) : [];
  const tasks = api.tasks ? smartView('today', await taskLists(api), now).filter((r) => r.task.parent == null) : [];
  const timed = [
    ...events.map((e) => ({ app: 'calendar' as const, title: e.title || 'Event', start: e.allDay ? null : e.start, ...(e.allDay ? {} : { end: e.end }) })),
    ...tasks.map(({ task }) => ({ app: 'tasks' as const, title: task.text, start: task.time && task.due === day ? `${day}T${task.time}` : null, ...(task.due && task.due < day ? { late: true } : {}) })),
  ];
  return [...timed.filter((t) => t.start).sort((a, b) => a.start!.localeCompare(b.start!)), ...timed.filter((t) => !t.start)].slice(0, 8);
}

/** The Desk, or one space's own things. `waits` is what already waits for the person: what Foresight has ready, and threads. */
async function desk(api: AppsApi, space: unknown, waits: { items: PhoneItem[]; chats: PhoneDesk['chats'] }, drafted: ReadonlySet<string>): Promise<PhoneDesk> {
  const spaces = (await api.projects?.list().catch(() => [])) ?? [];
  const here = space === undefined ? undefined : spaces.find((p) => p.id === space) ?? refuse('That space isn’t there any more.');
  const books = await api.notes?.list().catch(() => []), pages = books && !isNotesFailure(books) ? wallThings({ notes: books, cards: [], wiki: [] }, 'edited', null) : [];
  const held = new Set((here?.items ?? []).flatMap((i) => { try { return i.app === 'notes' ? [(JSON.parse(i.ref) as { path?: string }).path] : []; } catch { return []; } }));
  const chats = here ? waits.chats.filter((c) => here.threads.includes(c.conversation)) : waits.chats;
  const carry: PhoneThing[] = [
    ...chats.map((c) => ({ app: 'agent', id: c.conversation, title: c.title, text: '', at: c.at })),
    ...pages.filter((p) => !here || held.has(p.path) || p.path.startsWith(`${here.name}/`)).slice(0, 12).map((p) => ({ app: 'notes', id: p.path, title: p.title, text: p.preview.slice(0, 200), at: p.modified })),
  ].sort((a, b) => b.at - a.at).slice(0, here ? 20 : 8);
  // One app that can't answer leaves out its own rows, not the Desk.
  const [asks, day] = here ? [[], []] : await Promise.all([needsAnswer(api, drafted).catch(() => []), today(api).catch(() => [])]);
  const items = here ? waits.items.filter((i) => i.key.startsWith('chat:') && here.threads.includes(i.key.slice(5))) : [...waits.items, ...asks.filter((a) => !waits.items.some((i) => i.key === a.key))];
  return { items, today: day, carry, chats, spaces: spaces.filter((p) => p.status !== 'completed' && p.status !== 'canceled').map((p) => ({ id: p.id, name: p.name })) };
}

/** A line of a note as words, without the marks it is written with, and nothing when it only says the title again. */
const lineOf = (line: string, title: string) => { const w = line.replace(/^\s*(#{1,6}|>|[-*+]( \[[ xX]\])?|\d+\.)\s+/, '').trim(); return w === title ? '' : w.slice(0, 160); };
async function find(api: AppsApi, query: string, app: unknown): Promise<PhoneThing[]> {
  const on = (a: string) => app === undefined || app === a, most = app === undefined ? MOST_FOUND : 40;
  const parts = await Promise.all([
    on('mail') && api.mail ? api.mail.list('all', 'all', query).then((l): PhoneThing[] => (isNotesFailure(l) ? [] : l.filter((m: MailMessage) => !m.trashed).slice(0, most).map((m) => ({ app: 'mail', id: m.id, title: m.subject || '(no subject)', text: nameOf(m.from), at: m.dateMs })))) : [],
    on('notes') && api.notes ? api.notes.search(query).then((l): PhoneThing[] => (isNotesFailure(l) ? [] : l.slice(0, most).map((n) => ({ app: 'notes', id: n.path, title: n.title, text: lineOf(n.line, n.title) })))) : [],
    on('tasks') && api.tasks ? taskLists(api).then((all): PhoneThing[] => searchTasks(query, all).filter((r) => !r.task.done).slice(0, most).map((r) => ({ app: 'tasks', id: r.list, title: r.task.text, text: r.list }))) : [],
    on('calendar') && api.calendar ? eventsShown(api, isoDay(new Date()), isoDay(addDays(new Date(), 180))).then(({ events }): PhoneThing[] => {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      return events.filter((e) => words.every((w) => `${e.title} ${e.location}`.toLowerCase().includes(w))).slice(0, most).map((e) => ({ app: 'calendar', id: e.start.slice(0, 10), title: e.title || 'Event', text: e.location, at: localDate(e.start).getTime() }));
    }) : [],
  ].map((p) => Promise.resolve(p).catch((): PhoneThing[] => [])));
  return parts.flat();
}

/** What a page of the phone shows. */
export async function look(api: AppsApi, a: Record<string, unknown>, waits: () => Promise<{ items: PhoneItem[]; chats: PhoneDesk['chats'] }>, drafted: ReadonlySet<string>): Promise<unknown> {
  switch (a.at) {
    case 'desk': return desk(api, a.space, await waits(), drafted);
    case 'mail': return mailPage(api, a.label);
    case 'email': return email(api, textOf(a.id, 500));
    case 'people': {
      const q = textOf(a.query, 200).trim().toLowerCase(), all = await api.mail?.correspondents?.();
      return (all && !isNotesFailure(all) ? all : []).filter((p) => p.email.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)).slice(0, 5).map(({ email: address, name }) => ({ email: address, name }));
    }
    case 'calendar': return calendarPage(api, dayOf(a.from));
    case 'tasks': return tasksPage(api, textOf(a.view, 300));
    case 'notes': return notesPage(api);
    case 'note': return note(api, textOf(a.path, 1000));
    case 'picture': return picture(api, textOf(a.path, 1000), textOf(a.ref, 1000));
    case 'find': return find(api, textOf(a.query, 200).trim(), a.app);
    default: return refuse('Mobius didn’t understand that.');
  }
}

/** Does one thing in an app. Undefined when it is no act of the apps. */
export async function doInApp(api: AppsApi, a: Record<string, unknown>, moved: (to: Moved) => void): Promise<unknown> {
  const said = async (to: Moved, words: Promise<unknown>) => { const w = await words; moved(to); return typeof w === 'string' ? { said: w } : w; };
  switch (a.act) {
    case 'reply': return said('mail', reply(api, a));
    case 'write': return said('mail', write(api, a));
    case 'drop': return said('mail', have(api.mail, 'Mail').deleteDraft(textOf(a.draft, 500)).then((r) => { got(r); return 'Discarded'; }));
    case 'archive': return said('mail', Promise.resolve(have(api.mail?.archive, 'Mail')(textOf(a.id, 500), a.on === true)).then((r) => { got(r); return a.on === true ? 'Archived' : 'Back in the inbox'; }));
    case 'seen': return said('mail', have(api.mail, 'Mail').flag(textOf(a.id, 500), 'seen', true).then((r) => { got(r); return 'Read'; }));
    case 'event': return said('calendar', addEvent(api, a));
    case 'unevent': return said('calendar', have(api.calendar, 'Calendar').remove(textOf(a.calendar, 300), textOf(a.id, 500)).then((r) => { got(r); return 'Taken back'; }));
    case 'task': return said('tasks', addTask(api, a));
    case 'tick': return said('tasks', tick(api, a));
    case 'notetick': return said('notes', changeNote(api, textOf(a.path, 1000), (c) => withBoxAt(c, Number(a.at), textOf(a.text, 2000), a.done === true)));
    case 'notesave': return said('notes', changeNote(api, textOf(a.path, 1000), (was, modified) => (was.length > MOST_TEXT ? refuse('That note is too long to change here. Open it on your computer.') : modified === a.base ? textOf(a.content, MOST_TEXT) : refuse('It was changed on your computer meanwhile. Open it again to change it.'))));
    default: return undefined;
  }
}

/** What the phone had open, for Mobius to read when the person's words are about it. */
export function aboutOf(v: unknown): string | null {
  const { app, id } = (typeof v === 'object' && v !== null ? v : {}) as { app?: unknown; id?: unknown };
  if (app !== 'mail' && app !== 'calendar' && app !== 'tasks' && app !== 'notes') return null;
  const name = { mail: 'Mail', calendar: 'Calendar', tasks: 'Tasks', notes: 'Notes' }[app];
  const which = typeof id === 'string' && id && id.length <= 500 ? { mail: `the email with the id ${JSON.stringify(id)}`, calendar: `the day ${JSON.stringify(id)}`, tasks: `the list ${JSON.stringify(id)}`, notes: `the note at ${JSON.stringify(id)}` }[app] : null;
  return `I am writing this on my phone, with ${which ? `${which} open in ${name}` : `${name} open`}. Read it first if my words are about it.`;
}

