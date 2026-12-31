import { appName, type AppId } from '../apps';
import { shownName } from '../common/library/files-view';
import { showPiece } from '../common/between/pieces';
import { ownerOf } from '../review/review-view';
import { isNotesFailure, type FoundEntry, type CalendarEvent, type ChatChannel, type Contact, type MailMessage, type NoteHit, type Notebook } from '@mobius/shared';
import type { FoundItem, LauncherPreview } from './Launcher';
import { useLauncherSource } from './launcher-sources';
import { pagesFound, type HubTarget } from '../common/work/search-hub';
import { parseWhenAndTime, timeWords, type SmartView } from '../common/time/tasks-view';
import { repeatLabel } from '../common/time/calendar-view';
import { readEvent, type Said } from '../common/time/said-event';
import { repeatWords } from '../common/time/task-repeat';
import { showSlideWith } from '../apps/slides/slides-view';

/**
 * What the everyday apps add to the launcher (docs/design/launcher.md, "How apps take part"): what the launcher can't
 * find from what Mobius already holds (mail, events, people, and the words inside notes and documents), and the
 * commands that take you straight to a place in an app.
 */

const words = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);
const has = (text: string, ws: readonly string[]) => { const t = text.toLowerCase(); return ws.every((w) => t.includes(w)); };

const DAY = 86_400_000;
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const shortDay = (iso: string) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
};

/** Events whose title, place or people match: the coming ones first, soonest first, then past ones, latest first. */
export function eventsMatching(events: readonly CalendarEvent[], query: string, now: Date, limit = 6): CalendarEvent[] {
  const ws = words(query);
  if (!ws.length) return [];
  const today = isoDay(now);
  const hit = events.filter((e) => has([e.title, e.location, ...(e.attendees ?? []).map((a) => `${a.name} ${a.email}`)].join(' '), ws));
  const coming = hit.filter((e) => e.end.slice(0, 10) >= today).sort((a, b) => a.start.localeCompare(b.start));
  const past = hit.filter((e) => e.end.slice(0, 10) < today).sort((a, b) => b.start.localeCompare(a.start));
  const seen = new Set<string>();
  return [...coming, ...past].filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true))).slice(0, limit);
}

/** "Fri 21 Nov, 13:00 – 14:00", or "Fri 21 Nov, all day". */
export function eventWhen(e: { start: string; end: string; allDay?: boolean }): string {
  const day = new Date(e.allDay ? `${e.start.slice(0, 10)}T12:00:00` : e.start);
  const d = day.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  if (e.allDay) return `${d}, all day`;
  const t = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${d}, ${t(e.start)} – ${t(e.end)}`;
}

/** What the launcher shows beside a found event. */
export function eventPreview(e: CalendarEvent): LauncherPreview {
  const people = (e.attendees ?? []).map((a) => a.name || a.email).filter(Boolean);
  const rows: [string, string][] = [['When', eventWhen(e)]];
  if (e.location) rows.push(['Where', e.location]);
  if (people.length) rows.push(['People', people.slice(0, 4).join(', ') + (people.length > 4 ? ` and ${people.length - 4} more` : '')]);
  return { title: e.title || '(no title)', meta: 'Calendar', rows };
}

/**
 * "event lunch with Sam fri 1pm" (or "new event …"): the event said in the words, for adding it from
 * the launcher without opening Calendar. Null when the words don't start that way or say no title.
 */
export function quickEvent(query: string, now: Date): Said | null {
  const m = /^\s*(?:(?:add|new)\s+event|event)\s+(.+)$/i.exec(query);
  const rest = m?.[1]?.trim().slice(0, 200);
  if (!rest) return null;
  const parsed = readEvent(rest, now);
  return parsed && parsed.title.trim() ? parsed : null;
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** How an event reads in the launcher: its day, and its time unless it lasts all day. */
export function eventDetail(e: CalendarEvent): string {
  const time = e.allDay ? 'All day' : new Date(e.start).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return [`Calendar, ${shortDay(e.start)}`, time, e.location].filter(Boolean).join(' · ');
}

/** Messages as launcher rows: the subject, and who it is from. */
export function mailRows(messages: readonly MailMessage[], limit = 5): { id: string; label: string; detail: string; preview: LauncherPreview }[] {
  return messages.slice(0, limit).map((m) => {
    const label = m.subject.trim() || '(no subject)';
    const from = m.from.name || m.from.email;
    const when = Number.isFinite(m.dateMs) ? new Date(m.dateMs).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
    return {
      id: m.id, label, detail: `Mail, from ${from}`,
      preview: { title: label, meta: when ? `${from} · ${when}` : from, body: (m.preview ?? '').trim().slice(0, 600) || undefined, rows: m.attachments?.length ? [['Attached', m.attachments.join(', ')]] : undefined },
    };
  });
}

/** People with an email address, as "Email <name>" rows. */
export function peopleRows(people: readonly Contact[], limit = 4): { id: string; label: string; detail: string; email: string }[] {
  return people.filter((p) => p.emails[0]?.value).slice(0, limit).map((p) => ({ id: p.id, label: `Email ${p.name || p.emails[0]!.value}`, detail: [p.emails[0]!.value, p.org].filter(Boolean).join(' · '), email: p.emails[0]!.value }));
}

/** Pages whose words match but whose title doesn't: the launcher already finds those by title. */
export function bodyHits(hits: readonly NoteHit[], query: string, limit = 4): NoteHit[] {
  const ws = words(query);
  return hits.filter((h) => !has(h.title, ws)).slice(0, limit);
}

/**
 * "task Call Sam fri 3pm" (or "todo …", "add task …", "new task …"): the task's words, and the day and time said at
 * the end, for adding it from the launcher without opening Tasks. Null when the words don't start that way.
 */
export function quickTask(query: string, now: Date): { text: string; due: string | null; time?: string; repeat?: string } | null {
  const m = /^\s*(?:(?:add|new)\s+task|task|todo)\s+(.+)$/i.exec(query);
  const rest = m?.[1]?.trim().slice(0, 500);
  if (!rest) return null;
  const said = parseWhenAndTime(rest, now);
  if (said && said.text.trim()) return { text: said.text.trim(), due: said.due, ...(said.time ? { time: said.time } : {}), ...(said.repeat ? { repeat: said.repeat } : {}) };
  return { text: rest, due: null };
}

/** "Tasks, to Inbox, due Fri 20 Nov at 15:00" under the quick add row. */
export function quickTaskDetail(task: { due: string | null; time?: string; repeat?: string }, list: string): string {
  if (!task.due) return `Tasks, to ${list}`;
  return `Tasks, to ${list}, due ${shortDay(task.due)}${task.time ? ` at ${timeWords(task.time)}` : ''}${task.repeat ? `, ${lowerFirst(repeatWords(task.repeat))}` : ''}`;
}

/** Apps whose work is one folder each: `sheets/P2 budget` is the workbook. */
const FOLDER_IS_WORK: ReadonlySet<AppId> = new Set<AppId>(['sheets', 'video', 'code', 'recorder']);
/** What an app keeps beside its work ("Beach.jpg.edits.json", "Shop.links.json"): never something to open. */
const BESIDE_WORK = /\.[a-z]+\.json$/i;
/** The files each app opens as its own work; Photo and PDF open what they are for. */
const APP_WORK = /\.(md|json|ipynb|sqlite|ora)$/i;
const PICTURE = /\.(png|jpe?g|gif|webp|bmp|avif|tiff?)$/i;
/** These answer for themselves, by more than a file's name. */
const ASKED_ELSEWHERE: ReadonlySet<AppId> = new Set<AppId>(['calendar', 'contacts', 'wiki', 'views', 'skills']);

export interface FileRow {
  /** The same as search-hub.ts gives the thing, so what the open apps found already isn't listed twice. */
  id: string;
  app: AppId;
  label: string;
  detail: string;
  path: string;
  /** Opens in its app; otherwise it is shown in its folder in Files. */
  opens: boolean;
}

function fileRow(e: FoundEntry): FileRow | null {
  const parts = e.path.split('/');
  if (parts.some((p) => p.startsWith('.')) || BESIDE_WORK.test(e.name)) return null;
  const owner = ownerOf(e.path), inner = parts.slice(1).join('/');
  if (e.type === 'folder') {
    if (!owner || !FOLDER_IS_WORK.has(owner) || parts.length !== 2) return null;
    return { id: `${owner === 'sheets' ? 's' : owner}:${inner}`, app: owner, label: e.name, detail: appName(owner), path: e.path, opens: true };
  }
  // Code finds a project's files itself, and a workbook's or a film's folder stands for what is kept in it.
  if (owner === 'code' || (owner && ASKED_ELSEWHERE.has(owner))) return null;
  if (owner === 'sheets' && /\.csv$/i.test(e.name)) {
    const label = shownName(e);
    return label === parts[1] ? null : { id: `s:${inner}`, app: owner, label, detail: appName(owner), path: e.path, opens: true };
  }
  if (owner === 'video' && e.name === 'cut.json') return null;
  const opens = parts.length > 1 && owner !== null && !FOLDER_IS_WORK.has(owner)
    && (owner === 'photo' ? PICTURE.test(e.name) : owner === 'pdf' ? /\.pdf$/i.test(e.name) : APP_WORK.test(e.name));
  if (!opens || !owner) return { id: `file:${e.path}`, app: 'files', label: e.name, detail: ['Files', ...parts.slice(0, -1)].join(' › '), path: e.path, opens: false };
  const folder = parts.slice(1, -1).join(' › ');
  const id = owner === 'notes' ? 'n' : owner;
  return {
    id: `${id}:${owner === 'database' ? inner.replace(/\.sqlite$/i, '') : inner}`, app: owner, label: owner === 'photo' || owner === 'pdf' ? e.name : shownName(e),
    detail: folder && folder.toLowerCase() !== appName(owner).toLowerCase() ? `${appName(owner)} › ${folder}` : appName(owner), path: e.path, opens: true,
  };
}

/** Files found by name, as launcher rows: the very name first, then names that start with it, the latest first. */
export function fileRows(entries: readonly FoundEntry[], query: string, limit = 6): FileRow[] {
  const q = query.trim().toLowerCase();
  const fit = (e: FoundEntry) => {
    const name = e.name.toLowerCase();
    return name === q || (e.type === 'file' && name.replace(/\.[a-z0-9]+$/, '') === q) ? 0 : name.startsWith(q) ? 1 : 2;
  };
  return [...entries].sort((a, b) => fit(a) - fit(b) || (b.modified ?? 0) - (a.modified ?? 0)).flatMap((e) => fileRow(e) ?? []).slice(0, limit);
}

interface Daily {
  /** A file found by its name, opened in its app. */
  openPath: (path: string) => void;
  /** A file no app opens, shown in its folder in Files. */
  showPath: (path: string) => void;
  openTarget: (target: HubTarget, label?: string) => void;
  /** A new message to this address. */
  composeTo: (email: string) => void;
  tasksView: (id: SmartView) => void;
  /** The calendar at today. */
  calendarToday: () => void;
  /** Files at Trash. */
  filesTrash: () => void;
  /** Where a task added from the launcher goes. */
  taskList: () => string;
  /** Where an event added from the launcher goes. */
  calendarInto: () => string;
  /** Adds an event (from "event …" in the launcher) and says so. */
  addEvent: (calendar: string, event: { title: string; start: string; end: string; repeat?: string }) => void;
  /** Adds a task (from "task …" in the launcher) and says so. */
  addTask: (list: string, text: string, due: string | null, time?: string, repeat?: string) => void;
}

const after = (signal: AbortSignal, ms: number) => new Promise<boolean>((done) => {
  const t = setTimeout(() => done(!signal.aborted), ms);
  signal.addEventListener('abort', () => { clearTimeout(t); done(false); }, { once: true });
});

/** Notes or Docs: pages that say the words, though their title doesn't. */
function wordsInside(app: 'notes' | 'docs' | 'slides', d: Daily) {
  return {
    app,
    find: async (query: string, signal: AbortSignal): Promise<FoundItem[]> => {
      const api = window.mobius[app];
      if (!api || !(await after(signal, 150))) return [];
      const hits = await api.search(query).catch(() => []);
      if (isNotesFailure(hits)) return [];
      return bodyHits(hits, query).map((h) => ({ id: `text:${h.path}`, app, label: h.title, detail: `${app === 'notes' ? 'Notes' : app === 'docs' ? 'Docs' : 'Slides'}, says “${h.line.trim().slice(0, 60)}”`, run: () => { if (app === 'slides') showSlideWith(h.path, h.line); d.openTarget({ app, path: h.path, title: h.title }, h.title); } }));
    },
  };
}

/** Registers Mail, Calendar, Tasks, Notes, Docs and Files with the launcher, for as long as the shell is up. */
export function useDailyLauncherSources(d: Daily): void {
  // Tasks first, so "task …" puts Add task at the top of what the apps found.
  useLauncherSource({
    app: 'tasks',
    find: (query) => {
      const task = quickTask(query, new Date());
      if (!task) return [];
      const list = d.taskList();
      const due = task.due ? `${shortDay(task.due)}${task.time ? `, ${timeWords(task.time)}` : ''}${task.repeat ? `, ${lowerFirst(repeatWords(task.repeat))}` : ''}` : '';
      return [{
        id: 'quick-add', app: 'tasks', label: `Add task “${task.text.length > 60 ? `${task.text.slice(0, 59)}…` : task.text}”`, detail: quickTaskDetail(task, list),
        fields: [{ label: 'Task', value: task.text }, { label: 'Due', value: due }, { label: 'List', value: list }],
        preview: { title: task.text, meta: `Tasks · ${list}`, rows: [['Due', due || 'No date']] },
        run: () => d.addTask(list, task.text, task.due, task.time, task.repeat),
      }];
    },
    commands: () => [
      { id: 'today', label: 'Today’s tasks', detail: 'Tasks', run: () => d.tasksView('today') },
      { id: 'scheduled', label: 'Upcoming tasks', detail: 'Tasks', run: () => d.tasksView('scheduled') },
      { id: 'flagged', label: 'Flagged tasks', detail: 'Tasks', run: () => d.tasksView('flagged') },
    ],
  });
  useLauncherSource({
    app: 'mail',
    find: async (query, signal) => {
      const api = window.mobius;
      if (!(await after(signal, 120))) return [];
      const [letters, people] = await Promise.all([
        api.mail ? api.mail.list('all', 'all', query).catch(() => []) : Promise.resolve([]),
        api.contacts ? api.contacts.search(query, 4).catch(() => []) : Promise.resolve([]),
      ]);
      const found: FoundItem[] = [];
      if (!isNotesFailure(people)) for (const p of peopleRows(people)) found.push({ id: `person:${p.id}`, app: 'mail', label: p.label, detail: p.detail, run: () => d.composeTo(p.email) });
      if (!isNotesFailure(letters)) for (const m of mailRows(letters)) found.push({ id: m.id, app: 'mail', label: m.label, detail: m.detail, preview: m.preview, run: () => d.openTarget({ app: 'mail', id: m.id }, m.label), show: () => showPiece('mail.thread', m.id, 'you', m.label) });
      return found;
    },
    commands: () => [{ id: 'inbox', label: 'Inbox', detail: 'Mail', run: () => d.openTarget({ app: 'open', id: 'mail' }) }],
  });
  useLauncherSource({
    app: 'calendar',
    find: async (query, signal) => {
      const api = window.mobius.calendar;
      if (!api) return [];
      const now = new Date();
      // "event …" adds one, at once, with what it read shown before Enter.
      const said = quickEvent(query, now);
      if (said) {
        const into = d.calendarInto();
        // What was said has its last day as its end; a stored event's is the day after.
        const until = said.allDay && said.end > said.start ? ` to ${eventWhen({ start: said.end, end: said.end, allDay: true })}` : '';
        const when = [`${until ? eventWhen(said).replace(/, all day$/, '') : eventWhen(said)}${until}`, said.repeat ? lowerFirst(repeatLabel(said.repeat)) : ''].filter(Boolean).join(', ');
        return [{
          id: 'quick-event', app: 'calendar', label: `Add event “${said.title.length > 60 ? `${said.title.slice(0, 59)}…` : said.title}”`, detail: `Calendar, to ${into}`,
          fields: [{ label: 'Title', value: said.title }, { label: 'When', value: when }, ...(said.location ? [{ label: 'Where', value: said.location }] : []), { label: 'Calendar', value: into }],
          preview: { title: said.title, meta: `Calendar · ${into}`, rows: [['When', when], ...(said.location ? [['Where', said.location] as [string, string]] : [])] },
          run: () => d.addEvent(into, { title: said.title, start: said.start, end: said.end, ...(said.location ? { location: said.location } : {}), ...(said.repeat ? { repeat: said.repeat } : {}) }),
        }];
      }
      if (!(await after(signal, 120))) return [];
      const events = await api.events(isoDay(new Date(now.getTime() - 60 * DAY)), isoDay(new Date(now.getTime() + 180 * DAY))).catch(() => []);
      if (!Array.isArray(events)) return [];
      return eventsMatching(events, query, now).map((e) => ({ id: e.id, app: 'calendar' as const, label: e.title || '(no title)', detail: eventDetail(e), preview: eventPreview(e), run: () => d.openTarget({ app: 'calendar', date: e.start.slice(0, 10) }, e.title), show: () => showPiece('calendar.day', e.start.slice(0, 10)) }));
    },
    commands: () => [{ id: 'today', label: 'Today in Calendar', detail: 'Calendar', run: d.calendarToday }],
  });
  useLauncherSource(wordsInside('notes', d));
  useLauncherSource(wordsInside('docs', d));
  // What the Search app found that nothing else here did (Search folded into Ctrl+K): words inside decks, and pages
  // bookmarked or visited in the Browser.
  useLauncherSource(wordsInside('slides', d));
  useLauncherSource({
    app: 'browser',
    find: async (query, signal) => {
      const ws = words(query);
      if (!ws.length || !(await after(signal, 150))) return [];
      const [seen, marks] = await Promise.all([
        window.mobius.history.get(query).catch(() => ({ enabled: false, entries: [] })),
        window.mobius.bookmarks.get(query).catch(() => []),
      ]);
      if (signal.aborted) return [];
      const marked = new Set(marks.map((m) => m.url));
      return pagesFound(marks.slice(0, 40), seen.entries.slice(0, 40), ws).slice(0, 5).map((p) => ({ id: p.key, app: 'browser' as const, label: p.title, detail: `${marked.has(p.key.slice(2)) ? 'Bookmark' : 'Browser'}, ${p.where}`, run: () => d.openTarget(p.target, p.title) }));
    },
  });
  // Any app's work by its name, whether or not the app has been opened: the lists each app holds load only when it is.
  useLauncherSource({
    app: 'files',
    find: async (query, signal) => {
      const find = window.mobius.files?.find;
      if (!find || query.trim().length < 2 || !(await after(signal, 150))) return [];
      const got = await find(query, 200).catch(() => null);
      if (!got || 'error' in got || signal.aborted) return [];
      return fileRows(got.entries, query).map((r) => ({ id: r.id, app: r.app, label: r.label, detail: r.detail, run: () => (r.opens ? d.openPath(r.path) : d.showPath(r.path)) }));
    },
    commands: () => [{ id: 'trash', label: 'Trash', detail: 'Files', run: d.filesTrash }],
  });
}

/** Channels and direct messages whose name has every word, the busiest first. */
export function channelsMatching(channels: readonly ChatChannel[], query: string, limit = 5): ChatChannel[] {
  const ws = words(query.replace(/^#/, ''));
  if (!ws.length) return [];
  return channels.filter((c) => has(c.name, ws)).sort((a, b) => (b.mentions - a.mentions) || (b.unread - a.unread) || ((b.last ?? 0) - (a.last ?? 0))).slice(0, limit);
}

/** Knowledge pages whose title has every word. */
export function pagesMatching(notebooks: readonly Notebook[], query: string, limit = 5): { path: string; title: string; notebook: string }[] {
  const ws = words(query);
  if (!ws.length) return [];
  const out: { path: string; title: string; notebook: string }[] = [];
  for (const nb of notebooks) for (const p of nb.pages) if (out.length < limit && has(p.title, ws)) out.push({ path: p.path, title: p.title, notebook: nb.name });
  return out;
}

type MadeApp = 'board' | 'design' | 'reader';

interface More {
  /** Messages at this channel. */
  openChannel: (account: string, channel: string) => void;
  /** Knowledge's pages, as loaded. */
  knowledge: () => readonly Notebook[];
  openPage: (path: string, title: string) => void;
  howIWork: () => void;
  /** A place that looks across the pages: what changed last, their graph, the ones Mobius drafted. */
  lookAcross: (kind: 'recent' | 'graph' | 'drafts') => void;
  /** Whether an app's list is loaded already (it then finds its own by name); until it is opened, it is read here. */
  loaded: (app: MadeApp) => boolean;
  /** A board, design or saved page, opened. */
  openMade: (app: MadeApp, path: string, title: string) => void;
}

/** Registers Messages and Knowledge with the launcher. */
export function useMoreLauncherSources(m: More): void {
  useLauncherSource({
    app: 'messages',
    find: async (query, signal) => {
      const api = window.mobius.messages;
      if (!api || !(await after(signal, 150))) return [];
      const accounts = await api.accounts().catch(() => []);
      if (isNotesFailure(accounts) || signal.aborted) return [];
      const lists = await Promise.all(accounts.map((a) => api.channels(a.id).catch(() => [])));
      const all = lists.flatMap((l) => (isNotesFailure(l) ? [] : l));
      return channelsMatching(all, query).map((c) => ({ id: `${c.account}:${c.id}`, app: 'messages' as const, label: c.kind === 'channel' ? `#${c.name}` : c.name, detail: ['Messages', c.mentions ? `${c.mentions} mentioning you` : c.unread ? `${c.unread} unread` : ''].filter(Boolean).join(' · '), run: () => m.openChannel(c.account, c.id) }));
    },
  });
  useLauncherSource({
    app: 'wiki',
    find: (query) => pagesMatching(m.knowledge(), query).map((p) => ({ id: p.path, app: 'wiki' as const, label: p.title, detail: `Notes, ${p.notebook}`, run: () => m.openPage(p.path, p.title) })),
    commands: () => [
      { id: 'how-i-work', label: 'How I work', detail: 'What Mobius remembers, in Settings', also: 'Journey Memory What Mobius knows about me', run: m.howIWork },
      { id: 'pages-recent', label: 'Recent changes to pages', detail: 'Notes', also: 'Knowledge wiki', run: () => m.lookAcross('recent') },
      { id: 'pages-graph', label: 'Graph of the pages', detail: 'Notes', also: 'Knowledge wiki', run: () => m.lookAcross('graph') },
      { id: 'pages-drafts', label: 'New pages from Mobius', detail: 'Notes', also: 'Knowledge wiki Wikipedia Suggest pages', run: () => m.lookAcross('drafts') },
    ],
  });
  // Boards, designs and pages saved to read, not opened yet this session are found by name too (their lists load only when the app opens).
  useLauncherSource(madeByName('board', 'boards', 'Whiteboard', m));
  useLauncherSource(madeByName('design', 'designs', 'Design', m));
  useLauncherSource(madeByName('reader', 'reading', 'Reader', m));
}

/** Boards, designs or saved pages whose name has every word, read from disk while the app has not been opened. */
function madeByName(app: MadeApp, kind: 'boards' | 'designs' | 'reading', label: string, m: More) {
  return {
    app,
    find: async (query: string, signal: AbortSignal): Promise<FoundItem[]> => {
      const api = window.mobius[kind];
      if (m.loaded(app) || !api || !(await after(signal, 150))) return [];
      const list = await api.list().catch(() => []);
      if (isNotesFailure(list) || signal.aborted) return [];
      return pagesMatching(list, query).map((p) => ({ id: `${app}:${p.path}`, app, label: p.title, detail: `${label}, ${p.notebook}`, run: () => m.openMade(app, p.path, p.title) }));
    },
  };
}
