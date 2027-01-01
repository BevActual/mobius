import type { AppId } from '../../apps';
import type { BookmarkEntry, ConversationInfo, HistoryEntry, MailMessage, NoteHit, Notebook, Recording, TaskItem, WorkbookInfo } from '@mobius/shared';

/** Everything Mobius keeps, found in one place: conversations, notes, documents and decks, sheets, mail, tasks and pages. */
export type HubKind = 'conversation' | 'note' | 'doc' | 'sheet' | 'made' | 'mail' | 'task' | 'page';
export type HubFilter = 'all' | HubKind;
export type HubTarget =
  | { app: 'agent'; conversation: string }
  | { app: 'notes'; path: string; title: string }
  | { app: 'docs'; path: string; title: string }
  | { app: 'slides'; path: string; title: string }
  | { app: 'sheets'; workbook: string; sheet: string }
  | { app: 'mail'; id: string }
  | { app: 'tasks'; list: string; /** The task's words, to focus it once the list shows. */ task?: string }
  | { app: 'design'; path: string; title: string }
  | { app: 'board'; path: string; title: string; /** One thing on it, by its id, to choose and bring into view. */ item?: string }
  | { app: 'publish'; path: string; title: string }
  | { app: 'motion'; path: string; title: string }
  | { app: 'cad'; path: string; title: string }
  | { app: 'scene'; path: string; title: string }
  | { app: 'rooms'; path: string; title: string }
  | { app: 'circuits'; path: string; title: string }
  | { app: 'play'; path: string; title: string }
  | { app: 'notebook'; path: string; title: string }
  | { app: 'money'; path: string; title: string }
  | { app: 'health'; path: string; title: string }
  | { app: 'lab'; path: string; title: string }
  | { app: 'maps'; path: string; title: string }
  | { app: 'forms'; path: string; title: string }
  | { app: 'cards'; path: string; title: string }
  | { app: 'type'; path: string; title: string }
  | { app: 'pdf'; path: string; title: string }
  | { app: 'research'; path: string; title: string }
  | { app: 'reader'; path: string; title: string }
  | { app: 'database'; name: string }
  | { app: 'studio'; path: string; title: string }
  | { app: 'photo'; path: string }
  /** A picture in Paint, by its file in the folder. */
  | { app: 'canvas'; path: string }
  | { app: 'views'; path: string; title: string }
  | { app: 'video'; project: string }
  | { app: 'recorder'; name: string }
  | { app: 'code'; project: string }
  | { app: 'browser'; url: string }
  /** The calendar, at a day when given (YYYY-MM-DD), with an event on that day open when its id is given. */
  | { app: 'calendar'; date?: string; event?: string }
  /** Someone's card, by its place in the address book (`book/id`). */
  | { app: 'contacts'; person: string }
  /** A conversation, at one of its messages when given. */
  | { app: 'messages'; account: string; channel: string; message?: string; /** The conversation's name. */ title: string }
  /** An app by itself, as it was last left. */
  | { app: 'open'; id: AppId };

export interface HubResult {
  key: string;
  kind: HubKind;
  title: string;
  /** Where it lives, in a few words: "Notes › Work", "Tasks › Inbox", "example.com". */
  where: string;
  /** When it last changed or was visited (ms), if known. */
  when: number | null;
  /** The line that matched, for a search through what pages say, so you can tell why it came up. */
  line?: string;
  /** A due date (YYYY-MM-DD), for tasks. */
  due?: string | null;
  done?: boolean;
  target: HubTarget;
}

export interface HubSources {
  conversations: ConversationInfo[];
  /** Notes search hits for the query (empty query: none). */
  noteHits: NoteHit[];
  /** Every notebook with its pages, for recent activity. */
  notebooks: Notebook[];
  tasks: Record<string, TaskItem[]>;
  /** Docs and Slides: search hits for the query, and their folders for recent activity. */
  docHits?: NoteHit[];
  docFolders?: Notebook[];
  deckHits?: NoteHit[];
  deckFolders?: Notebook[];
  workbooks?: WorkbookInfo[];
  /** What the creative apps keep: designs and songs by folder, photos by album, video and code projects by name. */
  designFolders?: Notebook[];
  boardFolders?: Notebook[];
  researchFolders?: Notebook[];
  readingFolders?: Notebook[];
  databases?: { name: string; modified: number }[];
  songFolders?: Notebook[];
  albums?: { name: string; photos: { path: string; name: string; modified: number }[] }[];
  videoProjects?: string[];
  /** Found by name and by what was said in it. */
  recordings?: readonly Recording[];
  codeProjects?: { name: string; modified: number }[];
  /** Mail matching the query (or the latest). */
  mail?: MailMessage[];
  history: HistoryEntry[];
  bookmarks: BookmarkEntry[];
}

const MAX = 60;
const words = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);
const matches = (text: string, ws: readonly string[]) => { const t = text.toLowerCase(); return ws.every((w) => t.includes(w)); };
const host = (url: string) => { try { return new URL(url).host; } catch { return url; } };

/**
 * With no query: what changed most recently, across every app (open tasks only when Tasks is the filter, since they
 * have no time of their own). With a query: everything that matches every word, names that start with it first.
 */
/** "Notes › Work", or just "Notes" when the folder has the app's own name (the first notebook is called Notes). */
function within(label: string, folder: string): string {
  return folder && folder.toLowerCase() !== label.toLowerCase() ? `${label} › ${folder}` : label;
}

export function hubResults(sources: HubSources, query: string, filter: HubFilter): HubResult[] {
  const ws = words(query);
  const searching = ws.length > 0;
  const out: HubResult[] = [];
  const want = (k: HubKind) => filter === 'all' || filter === k;

  if (want('conversation')) {
    for (const c of sources.conversations) {
      if (searching && !matches(c.title, ws)) continue;
      out.push({ key: `c:${c.id}`, kind: 'conversation', title: c.title || 'New thread', where: 'Thread', when: c.updated_ms, target: { app: 'agent', conversation: c.id } });
    }
  }
  if (want('note')) {
    if (searching) {
      for (const h of sources.noteHits) out.push({ key: `n:${h.path}`, kind: 'note', title: h.title, where: within('Notes', h.notebook), when: modifiedOf(sources.notebooks, h.path), ...(h.line.trim() ? { line: h.line.trim() } : {}), target: { app: 'notes', path: h.path, title: h.title } });
    } else {
      for (const nb of sources.notebooks) for (const p of nb.pages) out.push({ key: `n:${p.path}`, kind: 'note', title: p.title, where: within('Notes', nb.name), when: p.modified, target: { app: 'notes', path: p.path, title: p.title } });
    }
  }
  if (want('doc')) {
    for (const [app, label, hits, folders] of [['docs', 'Docs', sources.docHits, sources.docFolders], ['slides', 'Slides', sources.deckHits, sources.deckFolders]] as const) {
      if (searching) {
        for (const h of hits ?? []) out.push({ key: `${app}:${h.path}`, kind: 'doc', title: h.title, where: within(label, h.notebook), when: modifiedOf(folders ?? [], h.path), ...(h.line.trim() ? { line: h.line.trim() } : {}), target: { app, path: h.path, title: h.title } });
      } else {
        for (const nb of folders ?? []) for (const p of nb.pages) out.push({ key: `${app}:${p.path}`, kind: 'doc', title: p.title, where: within(label, nb.name), when: p.modified, target: { app, path: p.path, title: p.title } });
      }
    }
  }
  if (want('sheet')) {
    for (const w of sources.workbooks ?? []) {
      if (searching && !matches(`${w.name} ${w.sheets.join(' ')}`, ws)) continue;
      out.push({ key: `s:${w.name}`, kind: 'sheet', title: w.name, where: `Sheets · ${w.sheets.length === 1 ? '1 sheet' : `${w.sheets.length} sheets`}`, when: null, target: { app: 'sheets', workbook: w.name, sheet: w.sheets[0] ?? 'Sheet 1' } });
    }
  }
  if (want('made')) {
    const add = (r: HubResult, text: string) => { if (!searching || matches(text, ws)) out.push(r); };
    for (const [app, label, folders] of [['design', 'Design', sources.designFolders], ['board', 'Whiteboard', sources.boardFolders], ['research', 'Research', sources.researchFolders], ['reader', 'Reader', sources.readingFolders], ['studio', 'Music', sources.songFolders]] as const) {
      for (const nb of folders ?? []) for (const p of nb.pages) add({ key: `${app}:${p.path}`, kind: 'made', title: p.title, where: within(label, nb.name), when: p.modified, target: { app, path: p.path, title: p.title } }, `${p.title} ${nb.name}`);
    }
    for (const a of sources.albums ?? []) for (const p of a.photos) add({ key: `photo:${p.path}`, kind: 'made', title: p.name, where: `Photo › ${a.name}`, when: p.modified, target: { app: 'photo', path: p.path } }, `${p.name} ${a.name}`);
    for (const v of sources.videoProjects ?? []) add({ key: `video:${v}`, kind: 'made', title: v, where: 'Video', when: null, target: { app: 'video', project: v } }, v);
    for (const r of sources.recordings ?? []) add({ key: `recorder:${r.name}`, kind: 'made', title: r.name, where: 'Recorder', when: Date.parse(r.about.at ?? '') || null, target: { app: 'recorder', name: r.name } }, `${r.name} ${(r.about.said ?? []).map((s) => s.text).join(' ')}`);
    for (const d of sources.databases ?? []) add({ key: `database:${d.name}`, kind: 'made', title: d.name, where: 'Database', when: d.modified, target: { app: 'database', name: d.name } }, d.name);
    for (const c of sources.codeProjects ?? []) add({ key: `code:${c.name}`, kind: 'made', title: c.name, where: 'Code', when: c.modified, target: { app: 'code', project: c.name } }, c.name);
  }
  if (want('mail')) {
    for (const m of sources.mail ?? []) {
      const who = m.box === 'sent' ? `To ${m.to.map((p) => p.name || p.email).join(', ')}` : (m.from.name || m.from.email);
      out.push({ key: `m:${m.id}`, kind: 'mail', title: m.subject || '(no subject)', where: `Mail · ${who}`, when: m.dateMs || null, target: { app: 'mail', id: m.id } });
    }
  }
  if (want('task') && (searching || filter === 'task')) {
    for (const [list, items] of Object.entries(sources.tasks)) {
      for (const t of items) {
        if (searching ? !matches(t.text, ws) : t.done) continue;
        out.push({ key: `t:${list}:${t.line}`, kind: 'task', title: t.text, where: within('Tasks', list), when: null, due: t.due, done: t.done, target: { app: 'tasks', list, task: t.text } });
      }
    }
  }
  if (want('page')) out.push(...pagesFound(sources.bookmarks, sources.history, ws));

  const q = ws.join(' ');
  const starts = (r: HubResult) => (searching && r.title.toLowerCase().startsWith(q) ? 0 : 1);
  return out
    .sort((a, b) => starts(a) - starts(b) || (b.when ?? 0) - (a.when ?? 0) || (a.due ?? '9').localeCompare(b.due ?? '9'))
    .slice(0, MAX);
}

function modifiedOf(notebooks: Notebook[], path: string): number | null {
  for (const nb of notebooks) for (const p of nb.pages) if (p.path === path) return p.modified;
  return null;
}

/** What the launcher has without asking the apps again: everything but search hits, mail and pages. */
export type LauncherSources = Omit<HubSources, 'noteHits' | 'docHits' | 'deckHits' | 'mail' | 'history' | 'bookmarks'>;

/** Pages whose title has every word, as if they were search hits (the launcher finds by name, as you type). */
function titleHits(folders: Notebook[] | undefined, ws: string[]): NoteHit[] {
  const out: NoteHit[] = [];
  for (const nb of folders ?? []) for (const p of nb.pages) if (matches(p.title, ws)) out.push({ path: p.path, title: p.title, notebook: nb.name, line: '' });
  return out;
}

/**
 * The launcher's find: items in every app whose name matches what was typed, from what the apps already hold, so it
 * answers on each key without waiting. Search (the app) also looks through what notes and documents say, and mail.
 */
/** Bookmarks and pages visited whose title or address has every word (all of them with none), newest first, each once. */
export function pagesFound(bookmarks: readonly BookmarkEntry[], history: readonly HistoryEntry[], ws: readonly string[]): HubResult[] {
  const out: HubResult[] = [];
  const seen = new Set<string>();
  const pages = [...bookmarks.map((b) => ({ url: b.url, title: b.title, when: b.added })), ...history.map((h) => ({ url: h.url, title: h.title, when: h.visited }))];
  for (const p of pages.sort((a, b) => b.when - a.when)) {
    if (seen.has(p.url) || (ws.length > 0 && !matches(`${p.title} ${p.url}`, ws))) continue;
    seen.add(p.url);
    out.push({ key: `p:${p.url}`, kind: 'page', title: p.title || p.url, where: host(p.url), when: p.when, target: { app: 'browser', url: p.url } });
  }
  return out;
}

export function launcherFind(sources: LauncherSources, query: string): HubResult[] {
  const ws = words(query);
  if (ws.length === 0) return [];
  return hubResults({ ...sources, noteHits: titleHits(sources.notebooks, ws), docHits: titleHits(sources.docFolders, ws), deckHits: titleHits(sources.deckFolders, ws), mail: [], history: [], bookmarks: [] }, query, 'all');
}

/** The app a target opens in, or null for one that is an app itself rather than a thing in it. */
export function targetApp(target: HubTarget): AppId | null {
  if (target.app === 'open' || target.app === 'calendar' || target.app === 'contacts' || target.app === 'messages') return null;
  return target.app;
}

/** A name for a target in Recent: its title, else the last part of its path or its own name. */
export function targetLabel(target: HubTarget): string {
  const last = (path: string) => (path.split('/').pop() ?? path).replace(/\.[a-z0-9]+$/i, '');
  switch (target.app) {
    case 'notes': case 'docs': case 'slides': case 'design': case 'board': case 'research': case 'reader': case 'studio': case 'views': return target.title || last(target.path);
    case 'sheets': return target.workbook;
    case 'tasks': return target.list;
    case 'database': return target.name;
    case 'photo': case 'canvas': return last(target.path);
    case 'video': case 'code': return target.project;
    case 'browser': return host(target.url);
    default: return '';
  }
}

/** A Recent entry's `ref` back to what it opens, when it was kept by `openTarget`. */
export function targetOfRef(ref: string): HubTarget | null {
  try {
    const t: unknown = JSON.parse(ref);
    return t && typeof t === 'object' && typeof (t as { app?: unknown }).app === 'string' ? (t as HubTarget) : null;
  } catch {
    return null;
  }
}
