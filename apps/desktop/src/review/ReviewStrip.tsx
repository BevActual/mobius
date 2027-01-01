import { useCallback, useEffect, useRef, useState } from 'react';
import type { CalendarSuggestion, MailDraft, MobiusBridge, TurnChanges, TurnRecord } from '@mobius/shared';
import { ReviewActions } from './ReviewBar';
import { loadApply } from '../mobius/chat-mode';
import { APP_ICONS } from '../common/basics/Rail';
import type { AppId } from '../apps';
import { changeTarget } from '../common/work/actions';
import type { HubTarget } from '../common/work/search-hub';
import { dateTimeLabel, nearDayLabel, timeLabel } from '../common/time/dates';
import { databaseOfFile } from '../apps/database/db-view';

/**
 * Pages' titles as their apps list them ("docs/Documents/Untitled.md" → "Release notes" once it has a heading), so a
 * change is named by what the page says now rather than the file name it was made with.
 */
const knownTitles = new Map<string, string>();
export function rememberTitles(root: string, notebooks: readonly { pages: readonly { path: string; title: string }[] }[]): void {
  for (const key of [...knownTitles.keys()]) if (key.startsWith(`${root}/`)) knownTitles.delete(key);
  for (const nb of notebooks) for (const page of nb.pages) if (page.title) knownTitles.set(`${root}/${page.path}`, page.title);
}

/** How a workspace path reads to a person: notes and task lists by name, other files by their path. */
export function describeChange(path: string): ReturnType<typeof describeFile> {
  const p = path.replace(/\\/g, '/');
  // A page's comments are kept beside it (docs/.comments/Documents/Plan.json): they read as the page's comments.
  const comments = /^(notes|docs|slides|research|reading)\/\.comments\/(.+)\.json$/i.exec(p);
  if (comments) { const page = describeChange(`${comments[1]}/${comments[2]}.md`); return { kind: page.kind, name: `Comments on ${page.name}` }; }
  if (p === 'calendar/.suggestions.json') return { kind: 'Calendar', name: 'Suggested events' };
  const charts = /^sheets\/([^/]+)\/\.charts\.json$/i.exec(p);
  if (charts) return { kind: 'Sheet', name: `Charts in ${charts[1]}` };
  const title = knownTitles.get(p);
  const described = describeFile(p);
  const folder = p.split('/')[1];
  return title ? { kind: described.kind, name: p.split('/').length === 3 && folder ? `${folder} / ${title}` : title } : described;
}

function describeFile(path: string): { kind: 'Note' | 'PDF' | 'Doc' | 'Deck' | 'Sheet' | 'Tasks' | 'Calendar' | 'Code' | 'Design' | 'Board' | 'Publication' | 'Animation' | 'Part' | 'Scene' | 'Home' | 'Circuit' | 'Game' | 'Notebook' | 'Book' | 'Form' | 'Library' | 'Typeface' | 'Deck' | 'Report' | 'Article' | 'Database' | 'Photo' | 'Song' | 'Cut' | 'Recording' | 'Skill' | 'File'; name: string } {
  const strip = (p: string) => p.replace(/\.md$/i, '');
  if (path.startsWith('notes/')) return { kind: 'Note', name: strip(path.slice('notes/'.length)).replace('/', ' / ') };
  if (path.startsWith('docs/')) return { kind: 'Doc', name: strip(path.slice('docs/'.length)).replace('/', ' / ') };
  if (path.startsWith('slides/')) return { kind: 'Deck', name: strip(path.slice('slides/'.length)).replace('/', ' / ') };
  if (path.startsWith('sheets/')) return { kind: 'Sheet', name: path.slice('sheets/'.length).replace(/\.csv$/i, '').replace('/', ' › ') };
  if (path.startsWith('tasks/')) return { kind: 'Tasks', name: strip(path.slice('tasks/'.length)) };
  if (path.startsWith('skills/')) return { kind: 'Skill', name: `/${path.slice('skills/'.length).split('/')[0]!}` };
  if (path.startsWith('video/')) return { kind: 'Cut', name: path.slice('video/'.length).split('/')[0]! };
  if (path.startsWith('studio/')) return { kind: 'Song', name: path.slice('studio/'.length).replace(/\.json$/i, '').replace('/', ' / ') };
  if (path.startsWith('photos/')) return { kind: 'Photo', name: path.slice('photos/'.length).replace(/\.edits\.json$/i, '').replace('/', ' / ') };
  if (path.startsWith('designs/')) return { kind: 'Design', name: path.slice('designs/'.length).replace(/\.json$/i, '').replace('/', ' / ') };
  if (path.startsWith('databases/')) return { kind: 'Database', name: (databaseOfFile(path.slice('databases/'.length)) ?? path.slice('databases/'.length)).replace('/', ' / ') };
  if (path.startsWith('reading/')) return { kind: 'Article', name: strip(path.slice('reading/'.length)).replace('/', ' / ') };
  if (path.startsWith('research/')) return { kind: 'Report', name: strip(path.slice('research/'.length)).replace('/', ' / ') };
  if (path.startsWith('publish/')) return { kind: 'Publication', name: path.slice('publish/'.length).replace(/\.json$/i, '').replace('/', ' / ') };
  if (path.startsWith('play/')) return { kind: 'Game', name: path.slice('play/'.length).replace(/\.json$/i, '').replace(' files/', ' › ').replace('/', ' / ') };
  if (path.startsWith('circuits/')) return { kind: 'Circuit', name: path.slice('circuits/'.length).replace(/\.json$/i, '').replace('/', ' / ') };
  if (path.startsWith('rooms/')) return { kind: 'Home', name: path.slice('rooms/'.length).replace(/\.json$/i, '').replace('/', ' / ') };
  if (path.startsWith('pdf/')) return { kind: 'PDF', name: path.slice('pdf/'.length).replace(/\.pdf$/i, '').replace(' files/', ' › ').replace('/', ' / ') };
  if (path.startsWith('type/')) return { kind: 'Typeface', name: path.slice('type/'.length).replace(/\.json$/i, '').replace(' files/', ' › ').replace('/', ' / ') };
  if (path.startsWith('cards/')) return { kind: 'Deck', name: path.slice('cards/'.length).replace(/\.(json|csv)$/i, '').replace(' files/', ' › ').replace('/', ' / ') };
  if (path.startsWith('recordings/')) return { kind: 'Recording', name: path.slice('recordings/'.length).split('/')[0]! };
  if (path.startsWith('media/')) return { kind: 'Library', name: 'Media' };
  if (path.startsWith('forms/')) return { kind: 'Form', name: path.slice('forms/'.length).replace(/\.(json|csv)$/i, '').replace(' files/', ' › ').replace('/', ' / ') };
  if (path.startsWith('money/')) return { kind: 'Book', name: path.slice('money/'.length).replace(/\.(json|csv)$/i, '').replace(' files/', ' › ').replace('/', ' / ') };
  if (path.startsWith('notebooks/')) return { kind: 'Notebook', name: path.slice('notebooks/'.length).replace(/\.ipynb$/i, '').replace('/', ' / ') };
  if (path.startsWith('scene/')) return { kind: 'Scene', name: path.slice('scene/'.length).replace(/\.json$/i, '').replace('/', ' / ') };
  if (path.startsWith('cad/')) return { kind: 'Part', name: path.slice('cad/'.length).replace(/\.json$/i, '').replace('/', ' / ') };
  if (path.startsWith('motion/')) return { kind: 'Animation', name: path.slice('motion/'.length).replace(/\.json$/i, '').replace('/', ' / ') };
  if (path.startsWith('boards/')) return { kind: 'Board', name: path.slice('boards/'.length).replace(/\.json$/i, '').replace('/', ' / ') };
  if (path.startsWith('code/')) return { kind: 'Code', name: path.slice('code/'.length).replace('/', ' › ') };
  if (path.startsWith('calendar/')) return { kind: 'Calendar', name: path.slice('calendar/'.length).replace(/\.ics$/i, '') };
  return { kind: 'File', name: path };
}

/**
 * Whether a file the turn changed is a change to review. The comment threads kept at the workspace's root
 * (`.comments/<app>/<document>.json`) are not: Mobius's reply there is its answer, shown on the comment itself.
 */
export const reviewable = (path: string): boolean => !/^\.comments\//.test(path.replace(/\\/g, '/'));
const isChanges = (value: unknown): value is TurnChanges => typeof value === 'object' && value !== null && 'files' in value;

/**
 * What a Keep covers: one app's changes in a turn (Keep on the Tasks bar keeps the tasks, not the calendar events or a
 * sheet the person never saw), or the whole turn ('all': the strip under the conversation, which says so).
 */
export type KeepScope = 'all' | 'notes' | 'docs' | 'slides' | 'sheets' | 'tasks' | 'calendar' | 'design' | 'board' | 'research' | 'reader' | 'database' | 'studio' | 'photo' | 'video' | 'code' | 'skills' | 'play';
/** The workspace folders each app's changes are in. */
const SCOPE_FOLDERS: Record<Exclude<KeepScope, 'all'>, string> = { notes: 'notes/', docs: 'docs/', slides: 'slides/', sheets: 'sheets/', tasks: 'tasks/', calendar: 'calendar/', design: 'designs/', board: 'boards/', play: 'play/', research: 'research/', reader: 'reading/', database: 'databases/', studio: 'studio/', photo: 'photos/', video: 'video/', code: 'code/', skills: 'skills/' };

/** The app a workspace file's change belongs to, for that app's own Keep ('all' for a file no app shows). */
export function scopeOf(path: string): KeepScope {
  const p = path.replace(/\\/g, '/');
  const found = (Object.entries(SCOPE_FOLDERS) as [Exclude<KeepScope, 'all'>, string][]).find(([, folder]) => p.startsWith(folder));
  return found ? found[0] : 'all';
}

/** Turns (or one app's part of a turn, as "turn|tasks") whose changes were kept, so they are not offered again. A few, on this computer only. */
const KEPT_KEY = 'mobius.keptTurns';
const MAX_KEPT = 100;
const keptEntries = (): string[] => { try { const v: unknown = JSON.parse(window.localStorage.getItem(KEPT_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } };
/** Turns kept as a whole, or (given an app) kept for that app. */
export const keptTurns = (scope: KeepScope = 'all'): string[] => keptEntries().flatMap((e) => {
  const [id, app] = e.split('|') as [string, string | undefined];
  return app === undefined || (scope !== 'all' && app === scope) ? [id] : [];
});
/** Whether this file's change in that turn was kept, as part of the whole turn or of its app's part. */
export const fileKept = (id: string, path: string): boolean => keptEntries().some((e) => {
  const [turn, app] = e.split('|') as [string, string | undefined];
  return turn === id && (app === undefined || path.startsWith(SCOPE_FOLDERS[app as Exclude<KeepScope, 'all'>] ?? '\u0000'));
});
/**
 * Keep a turn's changes (all of them, or one app's), wherever that was said, and let every place showing them know.
 * An app's own bar passes its scope; without one the whole turn is kept.
 */
export const keepTurn = (id: string, scope: KeepScope = 'all') => {
  const entry = scope === 'all' ? id : `${id}|${scope}`;
  try { window.localStorage.setItem(KEPT_KEY, JSON.stringify([...keptEntries().filter((x) => x !== entry), entry].slice(-MAX_KEPT))); } catch { /* Not kept. */ }
  // The host too, so sync sends what was kept (an agent's change waits for Keep before it reaches a drive).
  const at = id.indexOf(':');
  const changes = (window as { mobius?: Partial<MobiusBridge> }).mobius?.changes;
  if (at > 0) void changes?.kept?.(id.slice(0, at), id.slice(at + 1), scope === 'all' ? '' : SCOPE_FOLDERS[scope]).catch(() => undefined);
  window.dispatchEvent(new CustomEvent(KEPT_EVENT, { detail: id }));
};
/** The apps a list of changed files belongs to, by name, in the order they first appear: "Tasks, Calendar, Sheets". */
export function appsOf(paths: readonly string[]): string[] {
  const NAMES: Record<string, string> = { Note: 'Notes', Doc: 'Docs', Deck: 'Slides', Sheet: 'Sheets', Tasks: 'Tasks', Calendar: 'Calendar', Code: 'Code', Design: 'Design', Board: 'Whiteboard', Game: 'Play', Report: 'Research', Article: 'Reader', Database: 'Database', Photo: 'Photo', Song: 'Music', Cut: 'Video', Recording: 'Recorder', Skill: 'Store', File: 'Files' };
  const out: string[] = [];
  for (const p of paths) { const name = NAMES[describeChange(p).kind] ?? 'Files'; if (!out.includes(name)) out.push(name); }
  return out;
}
export const KEPT_EVENT = 'mobius:kept';
/** The id a turn's changes are kept under. */
export const turnId = (conversation: string, checkpoint: string | null) => (checkpoint ? `${conversation}:${checkpoint}` : null);

/** Keep and Discard answer from anywhere in the window, except where they would change text you are typing. */
export function reviewShortcut(event: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }, typing: boolean): 'keep' | 'discard' | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || typing) return null;
  if (event.key === 'Enter') return 'keep';
  if (event.key === 'Backspace') return 'discard';
  return null;
}
const isTyping = (target: EventTarget | null): boolean => {
  const el = target as HTMLElement | null;
  if (!el) return false;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el.value !== '';
  return el.isContentEditable === true;
};

/**
 * One place to review what the agent changed in its last turn: notes, task lists and files together. Like every
 * proposal in Mobius it waits for you: Keep it (Cmd/Ctrl+Enter) or Discard it (Cmd/Ctrl+Backspace), or undo one
 * change at a time under Review.
 */
const modKey = () => (window.mobius?.platform === 'darwin' ? 'Cmd' : 'Ctrl');

/** Replies Mobius suggested in Mail since the turn began: changes too, though they live in Mail and not in a file. */
async function suggestedSince(since: number | undefined): Promise<MailDraft[]> {
  if (since === undefined) return [];
  const got = await window.mobius.mail?.drafts().catch(() => null);
  return Array.isArray(got) ? got.filter((d) => d.by === 'mobius' && d.updatedMs >= since) : [];
}

/** Where Calendar keeps the events Mobius suggests, waiting to be added. */
export const SUGGESTIONS_FILE = 'calendar/.suggestions.json';
const suggestionIds = (text: string | null): Set<string> => {
  try {
    const v: unknown = JSON.parse(text ?? '[]');
    const list = Array.isArray(v) ? v : v && typeof v === 'object' && Array.isArray((v as { suggestions?: unknown }).suggestions) ? (v as { suggestions: unknown[] }).suggestions : [];
    return new Set(list.flatMap((x) => (x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string' ? [(x as { id: string }).id] : [])));
  } catch { return new Set(); }
};
/** The events this turn suggested in Calendar: waiting now, and not before the turn. */
/** The events in a calendar file, by id: its title and start (YYYYMMDD…), from the file's iCalendar text. */
export function icsEvents(text: string): Map<string, { title: string; start: string }> {
  const out = new Map<string, { title: string; start: string }>();
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  let at: { uid?: string; title?: string; start?: string } | null = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') at = {};
    else if (line === 'END:VEVENT') { if (at?.uid) out.set(at.uid, { title: at.title ?? '', start: at.start ?? '' }); at = null; }
    else if (at) {
      const colon = line.indexOf(':');
      const name = line.slice(0, colon).split(';')[0]!.toUpperCase();
      const value = line.slice(colon + 1);
      if (name === 'UID') at.uid = value.trim();
      else if (name === 'SUMMARY') at.title = value.replace(/\\([,;\\])/g, '$1').replace(/\\n/gi, ' ');
      else if (name === 'DTSTART') at.start = value.trim();
    }
  }
  return out;
}

/** What a turn did to one calendar file, by event: the titles it added or changed, and the day of the first one. */
async function calendarChangesInTurn(conversation: string, path: string): Promise<{ names: string[]; date: string | null }> {
  const calendar = path.replace(/\\/g, '/').replace(/^calendar\//, '').replace(/\.ics$/i, '');
  const today = new Date();
  const day = (offset: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset).toLocaleDateString('en-CA');
  const [was, now] = await Promise.all([
    window.mobius.changes.before(conversation, path).catch(() => null),
    window.mobius.calendar?.events(day(-366), day(366)).catch(() => null),
  ]);
  if (!Array.isArray(now)) return { names: [], date: null };
  const before = was && was.ok && was.text ? icsEvents(was.text) : new Map<string, { title: string; start: string }>();
  const changed = now.filter((e) => e.calendar === calendar).filter((e) => {
    const old = before.get(e.id);
    return !old || old.title !== e.title || old.start.slice(0, 8) !== e.start.replace(/-/g, '').slice(0, 8);
  });
  const nowIds = new Set(now.filter((e) => e.calendar === calendar).map((e) => e.id));
  const removed = [...before.entries()].filter(([id]) => !nowIds.has(id)).map(([, e]) => `Removed: ${e.title || 'an event'}`);
  return { names: [...changed.map((e) => e.title), ...removed], date: changed[0]?.start.slice(0, 10) ?? null };
}

export async function suggestedInTurn(conversation: string): Promise<CalendarSuggestion[]> {
  const [was, now] = await Promise.all([window.mobius.changes.before(conversation, SUGGESTIONS_FILE).catch(() => null), window.mobius.calendar?.suggestions().catch(() => null)]);
  if (!Array.isArray(now)) return [];
  const before = was && was.ok ? suggestionIds(was.text) : new Set<string>();
  return now.filter((x) => !before.has(x.id));
}

export function ReviewStrip({ conversation, busy, onOpenItem, since, onShown, onCount, variant = 'summary', title, onOpenChat }: { conversation: string; busy: boolean; onOpenItem?: ((target: HubTarget) => void) | undefined; /** When the last turn was asked (ms): replies Mobius suggested in Mail since then are part of it. */ since?: number | undefined; /** Told whether there is anything to keep or discard, for a count beside it. */ onShown?: ((shown: boolean) => void) | undefined; /** Told how many things wait. */ onCount?: ((count: number) => void) | undefined; /** 'waiting': one row for the chat's changes, for the resting panel's Waiting for you card. */ variant?: 'summary' | 'waiting'; /** The chat's name, for the 'waiting' row. */ title?: string | undefined; /** Opens the chat, for the 'waiting' row. */ onOpenChat?: (() => void) | undefined }) {
  const [files, setFiles] = useState<string[]>([]);
  // Files the turn moved or renamed, new path to old: each is one change, though both paths changed.
  const [moved, setMoved] = useState<ReadonlyMap<string, string>>(new Map());
  const [drafts, setDrafts] = useState<MailDraft[]>([]);
  const [suggested, setSuggested] = useState<CalendarSuggestion[]>([]);
  // A calendar file is listed by the events the turn added or changed in it, not by the file's name.
  const [events, setEvents] = useState<Record<string, { names: string[]; date: string | null }>>({});
  const [turn, setTurn] = useState<string | null>(null);
  // Open from the start: what the turn changed is listed, each one a link to it.
  const [open, setOpen] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [undone, setUndone] = useState(false);
  // Only the latest read counts: an earlier one (when the strip appeared, before the turn) can come back last on a busy
  // computer, and would say nothing changed.
  const reads = useRef(0);
  const load = useCallback(async () => {
    const n = ++reads.current;
    const [result, suggested] = await Promise.all([window.mobius.changes?.lastTurn(conversation).catch(() => null), suggestedSince(since)]);
    if (n !== reads.current) return;
    setDrafts(suggested);
    const changes = isChanges(result) ? result : null;
    const id = turnId(conversation, changes?.checkpoint ?? null);
    setTurn(id);
    // What is left of the turn: an app's own Keep takes its part away, the rest stays here.
    const waiting = changes && !(id && keptTurns().includes(id)) ? changes.files.filter((f) => reviewable(f) && !(id && fileKept(id, f))) : [];
    // Suggested events are listed by their titles, not as the file Calendar keeps them in.
    const events = waiting.some((f) => f.replace(/\\/g, '/') === SUGGESTIONS_FILE) ? await suggestedInTurn(conversation) : [];
    const calendars = waiting.filter((f) => /^calendar\/[^/]+\.ics$/i.test(f.replace(/\\/g, '/')));
    const named = Object.fromEntries(await Promise.all(calendars.map(async (f) => [f, await calendarChangesInTurn(conversation, f)] as const)));
    if (n !== reads.current) return;
    setSuggested(events);
    setEvents(named);
    setMoved(movesIn(waiting, changes?.moves));
    setFiles(waiting);
  }, [conversation, since]);
  useEffect(() => { setOpen(true); setUndone(false); setProblem(null); }, [conversation]);
  // Kept from a note's own bar: the strip goes too.
  useEffect(() => {
    const kept = () => void load();
    window.addEventListener(KEPT_EVENT, kept);
    return () => window.removeEventListener(KEPT_EVENT, kept);
  }, [load]);
  // Read when a turn ends, and when another conversation is shown.
  useEffect(() => { if (!busy) void load(); else { setUndone(false); setProblem(null); } }, [busy, load]);

  const run = async (action: () => Promise<{ ok: true } | { ok: false; error: string }>): Promise<string | null> => {
    setProblem(null);
    const result = await action().catch(() => ({ ok: false as const, error: 'That could not be undone.' }));
    if (!result.ok) { setProblem(result.error); return result.error; }
    await load();
    return null;
  };
  // Only what this turn changed goes back, one item at a time, so edits made since in other files are kept.
  const undoAll = async (): Promise<string | null> => {
    setProblem(null);
    // A suggested reply is discarded as Mail's own Discard does it: deleted, never sent.
    for (const d of drafts) await window.mobius.mail?.deleteDraft(d.id).catch(() => undefined);
    setDrafts([]);
    const result = await undoAt(conversation, files);
    if (!result.ok) { setProblem(result.error); void load(); return result.error; }
    // Say so at once: reading the turn again is slow on some computers. The core still lists a turn after it is put
    // back, so it is settled as a kept one is, and the strip does not return for it.
    setFiles([]);
    setUndone(true);
    setOpen(false);
    if (turn) keepTurn(turn);
    return null;
  };

  const keep = useCallback(async () => {
    setFiles([]);
    setDrafts([]);
    setSuggested([]);
    setOpen(false);
    // A suggested reply is kept as Mail's own Keep does it: it becomes the person's draft, to change and send. Never sent.
    // A suggested event is kept as Calendar's own Keep does it: added to the calendar. Both are settled before the
    // turn is marked kept, so reading the turn again does not find them still waiting.
    await Promise.all([
      ...drafts.map((d) => window.mobius.mail?.saveDraft({ ...d, by: 'you' }).catch(() => undefined)),
      ...suggested.map((x) => window.mobius.calendar?.accept(x.id).catch(() => undefined)),
    ]);
    if (turn) keepTurn(turn, 'all');
  }, [turn, drafts, suggested]);
  // What the strip lists: the files the turn changed, then the replies it suggested in Mail.
  const sources = new Set(moved.values());
  const listed = (suggested.length > 0 ? files.filter((f) => f.replace(/\\/g, '/') !== SUGGESTIONS_FILE) : files).filter((f) => !sources.has(f));
  const apps = [...appsOf(files), ...(drafts.length > 0 && !appsOf(files).includes('Mail') ? ['Mail'] : [])];
  const count = listed.length + suggested.length + drafts.length;
  const shown = !busy && count > 0;
  useEffect(() => { onShown?.(shown); }, [shown, onShown]);
  useEffect(() => { onCount?.(shown ? count : 0); }, [shown, count, onCount]);
  // Go ahead: what the turn just changed is kept at once (Undo and Rewind still put it back). Only in the
  // conversation's own strip, never for an earlier chat's changes listed in the resting panel.
  const keepNow = useRef(keep);
  keepNow.current = keep;
  useEffect(() => {
    if (shown && since !== undefined && loadApply()) void keepNow.current();
  }, [shown, since]);
  const discardNow = useRef(undoAll);
  discardNow.current = undoAll;
  useEffect(() => {
    if (!shown) return undefined;
    const onKey = (event: KeyboardEvent) => {
      const what = reviewShortcut(event, isTyping(event.target));
      if (!what) return;
      event.preventDefault();
      if (what === 'keep') void keep(); else void discardNow.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown, keep]);

  if (busy) return null;
  if (undone && count === 0) {
    return <div className="review-strip" role="status" data-state="undone"><span className="review-summary">Put back as it was before that turn.</span></div>;
  }
  if (count === 0) return null;
  // One row per app (Instrument, the Done state): what changed there, named or counted, with Show to go to it.
  const entries: SummaryEntry[] = [
    ...listed.map((path): SummaryEntry => {
      const described = describeChange(path);
      const inCalendar = events[path];
      const names = inCalendar && inCalendar.names.length > 0 ? inCalendar.names : null;
      const target = inCalendar?.date ? { app: 'calendar' as const, date: inCalendar.date } : changeTarget(path);
      const from = moved.get(path);
      // A move is one change: both its paths go back together.
      if (from !== undefined) return { key: path, app: appsOf([path])[0] ?? 'Files', name: described.name, count: 1, unit: 'moved file', title: `${from} to ${path}`, target, undo: () => void run(() => undoAt(conversation, [path, from])) };
      return { key: path, app: appsOf([path])[0] ?? 'Files', name: names ? (names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(', ')) : described.name, count: names ? names.length : 1, unit: names ? 'event' : /\/\.charts\.json$/i.test(path.replace(/\\/g, '/')) ? 'chart' : unitOf(described.kind), title: path, target, undo: () => void run(() => window.mobius.changes.undoFile(conversation, path)) };
    }),
    ...suggested.map((x): SummaryEntry => ({ key: x.id, app: 'Calendar', name: x.title, count: 1, unit: 'event', title: `${x.title} in Calendar`, target: { app: 'calendar', date: x.start.slice(0, 10) }, undo: () => void window.mobius.calendar?.decline(x.id).then(() => load()) })),
    ...drafts.map((d): SummaryEntry => ({ key: d.id, app: 'Mail', name: d.subject || 'Suggested reply', count: 1, unit: 'draft reply', title: d.subject, target: d.replyTo ? { app: 'mail', id: d.replyTo } : null, undo: () => void window.mobius.mail?.deleteDraft(d.id).then(() => load()) })),
  ];
  if (variant === 'waiting') {
    // One row for the chat's changes, named for the chat: Open goes to its list of changes, each kept in its app.
    return <WaitingRow app="agent" name={title ?? 'Last chat'} state={`${count === 1 ? '1 change' : `${count} changes`} · ${apps.join(', ')}`} onOpen={onOpenChat} />;
  }
  const groups = groupByApp(entries);
  const words = count === 1 ? '1 change' : `${count} changes`;
  return (
    <section className="turn-summary" aria-label="Changes from the last turn" data-open={open || undefined}>
      <div className="turn-summary-head">
        <button type="button" className="review-toggle turn-summary-toggle" aria-expanded={open} title={open ? 'Hide what changed' : 'See what changed'} onClick={() => setOpen((o) => !o)}>
          {/* Where the changes are, so a change in an app not on screen is not missed: "4 changes in Tasks, Calendar · Review". */}
          <span className="turn-summary-count">{words}</span>
          <span className="sr-only">{` in ${apps.join(', ')} · Review`}</span>
        </button>
        <span className="turn-summary-note">{drafts.length > 0 ? 'none sent yet' : 'not kept yet'}</span>
      </div>
      {open && (
        <ul className="turn-summary-list">
          {groups.map((g) => {
            const first = g.entries[0]!;
            const single = g.entries.length === 1;
            const target = onOpenItem ? first.target : null;
            return (
              <li key={g.app} className="turn-summary-row">
                <span className="turn-summary-icon launcher-icon" aria-hidden="true"><svg viewBox="0 0 20 20" data-app={APP_IDS[g.app] ?? 'files'}>{APP_ICONS[APP_IDS[g.app] ?? 'files']}</svg></span>
                <span className="turn-summary-app">{g.app}</span>
                <span className="turn-summary-sep" aria-hidden="true">·</span>
                {/* What changed, counted; the names and paths are in the tooltip. */}
                <span className="turn-summary-name" title={g.entries.map((e) => (e.title && e.title !== e.name ? `${e.name} (${e.title})` : e.name)).join('\n')}>{countOf(g.entries)}</span>
                <button type="button" className="turn-summary-undo" aria-label={single ? `Undo the change to ${first.name}` : `Undo the changes in ${g.app}`} onClick={() => g.entries.forEach((e) => e.undo())}>Undo</button>
                {target && <button type="button" className="turn-summary-show" aria-label={`Show in ${g.app}`} title={`Show ${first.name} in ${g.app}`} onClick={() => onOpenItem?.(target)}>Show<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 3 7.5 6 4.5 9" /></svg></button>}
              </li>
            );
          })}
        </ul>
      )}
      <div className="turn-summary-foot">
        <ReviewActions onKeep={keep} onDiscard={undoAll} keepText={apps.length > 1 ? 'Keep all' : 'Keep'} keepLabel={`Keep all changes from this turn (${apps.join(', ')})`} keepTitle={`Keep all changes from this turn: ${apps.join(', ')} (${modKey()}+Enter)`} discardText={apps.length > 1 ? 'Discard all' : 'Discard'} discardLabel={`Discard all changes from this turn (${apps.join(', ')})`} discardTitle={`Put everything this turn changed back as it was: ${apps.join(', ')} (${modKey()}+Backspace)`} />
      </div>
      {problem && <p className="review-problem" role="alert">{problem}</p>}
    </section>
  );
}

/**
 * One thing waiting for you in the resting panel's card: its app's icon in a dashed Mobius square (Mobius made it), its
 * name, one grey line of state, and Open, which goes to it in its app.
 */
export function WaitingRow({ app, name, state, title, onOpen }: { app: AppId; name: string; state: string; title?: string | undefined; onOpen?: (() => void) | undefined }) {
  const inner = (
    <>
      <span className="waiting-row-mark launcher-icon" aria-hidden="true"><svg viewBox="0 0 20 20" data-app={app}>{APP_ICONS[app]}</svg></span>
      <span className="waiting-row-text">
        <span className="waiting-row-name">{name}</span>
        <span className="waiting-row-state">{state}</span>
      </span>
    </>
  );
  // The whole row opens it; Open itself shows on hover and focus (always on the first row).
  if (!onOpen) return <div className="waiting-row" title={title}>{inner}</div>;
  return (
    <button type="button" className="waiting-row" title={title && title !== name ? title : undefined} aria-label={`Open ${name}: ${state}`} onClick={onOpen}>
      {inner}<span className="waiting-row-open" aria-hidden="true">Open</span>
    </button>
  );
}

/** The rail's icon for each app the summary names. */
const APP_IDS: Record<string, string> = { Notes: 'notes', Docs: 'docs', Slides: 'slides', Sheets: 'sheets', Tasks: 'tasks', Calendar: 'calendar', Code: 'code', Design: 'design', Whiteboard: 'board', Research: 'research', Reader: 'reader', Database: 'database', Photo: 'photo', Music: 'studio', Video: 'video', Recorder: 'recorder', Abilities: 'skills', Store: 'skills', Files: 'files', Mail: 'mail', Play: 'play' };

interface SummaryEntry { key: string; app: string; name: string; count: number; unit: string; title: string; target: HubTarget | null; undo: () => void }

/** What one changed item is called, to count them: "3 tasks lists" reads as "3 lists". */
function unitOf(kind: ReturnType<typeof describeChange>['kind']): string {
  const UNITS: Partial<Record<typeof kind, string>> = { Note: 'page', Doc: 'doc', Deck: 'deck', Sheet: 'sheet', Tasks: 'list', Calendar: 'calendar', Design: 'design', Board: 'board', Report: 'report', Article: 'article', Database: 'database', Photo: 'photo', Song: 'song', Cut: 'cut', Skill: 'skill', Code: 'file' };
  return UNITS[kind] ?? 'file';
}

/** "3 events", or "2 pages, 1 sheet" when one app's changes are of different kinds. */
export function countOf(entries: readonly { count: number; unit: string }[]): string {
  const by = new Map<string, number>();
  for (const e of entries) by.set(e.unit, (by.get(e.unit) ?? 0) + e.count);
  return [...by].map(([unit, n]) => `${n} ${n === 1 ? unit : unit === 'draft reply' ? 'draft replies' : `${unit}s`}`).join(', ');
}

/** Why files changed again after the turn were not put back. */
export const stayed = (stay: number, asked: number): string =>
  asked === 1 ? 'This changed again after that turn. Putting it back would lose those changes too.'
    : stay === asked ? 'These changed again after that turn. Putting them back would lose those changes too.'
      : `${stay} of ${asked} files changed again after that turn, so ${stay === 1 ? 'it stays as it is' : 'they stay as they are'}. The rest went back.`;

/**
 * Puts these files of the conversation's last turn back, all at once (one checkpoint, not one per file: a tidy of a
 * hundred files took most of a minute). All of the turn's files also moves back the archives and folders its moves
 * left behind. One by one where the bridge cannot do it at once.
 */
export async function undoAt(conversation: string, paths: readonly string[]): Promise<{ ok: true } | { ok: false; error: string; /** Some went back, and some stay. */ partly?: boolean }> {
  const failed = { ok: false as const, error: 'That could not be undone.' };
  if (window.mobius.changes.undoFiles) {
    const result = await window.mobius.changes.undoFiles(conversation, paths).catch(() => failed);
    if (!result.ok) return { ok: false, error: result.error };
    // Changed again since the turn: left as they are, and said, so a Discard never looks done while a change stays.
    const stay = 'kept' in result ? result.kept ?? [] : [];
    return stay.length === 0 ? { ok: true } : { ok: false, error: stayed(stay.length, paths.length), partly: stay.length < paths.length };
  }
  for (const path of paths) {
    const result = await window.mobius.changes.undoFile(conversation, path).catch(() => failed);
    if (!result.ok) return { ok: false, error: result.error };
  }
  return { ok: true };
}

/**
 * Asked before a turn's files are put back from outside the page: an open page with that turn's change in it takes its
 * own file and discards the change there, as its own Discard does, rather than having the file put back under it.
 */
const DISCARD_EVENT = 'mobius:discard-turn';
interface DiscardAsk { conversation: string; take: (file: string, discard: () => Promise<void>) => void; /** The page is open but has not worked out the turn's change yet. */ soon: (file: string) => void }
/** How long Discard waits for an open page to work out what the turn changed in it. */
const DISCARD_WAIT_MS = 3000;

/** Discards what a turn changed in these files: in the open pages first, then the rest from the turn's checkpoint. */
export async function discardTurn(conversation: string, files: readonly string[]): Promise<{ ok: true } | { ok: false; error: string }> {
  const taken = new Map<string, () => Promise<void>>();
  // Pressed at once on a busy computer, Discard can come before the page has read what it was before the turn. The file
  // is not put back under it then: with something typed since, that is refused.
  for (const end = Date.now() + DISCARD_WAIT_MS; ;) {
    let soon = false;
    taken.clear();
    window.dispatchEvent(new CustomEvent<DiscardAsk>(DISCARD_EVENT, { detail: { conversation, take: (file, discard) => { if (files.includes(file)) taken.set(file, discard); }, soon: (file) => { soon ||= files.includes(file); } } }));
    if (!soon || Date.now() >= end) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  const rest = files.filter((f) => !taken.has(f));
  const result = rest.length > 0 ? await undoAt(conversation, rest) : { ok: true as const };
  if (result.ok) for (const discard of taken.values()) await discard();
  return result;
}

/**
 * An open page's part in `discardTurn`: `discard` puts its changes back, or is null while it shows none of them. `soon`
 * says it may still find some: its reading of the page before the turn is not back yet.
 */
export function useDiscardTurn(conversation: string | null | undefined, file: string | null, discard: (() => Promise<void>) | null, soon = false): void {
  const now = useRef({ discard, soon });
  now.current = { discard, soon };
  useEffect(() => {
    if (!file) return undefined;
    const on = (event: Event) => {
      const ask = (event as CustomEvent<DiscardAsk>).detail;
      if (conversation && ask.conversation !== conversation) return;
      if (conversation && now.current.discard) ask.take(file, now.current.discard);
      else if (now.current.soon) ask.soon(file);
    };
    window.addEventListener(DISCARD_EVENT, on);
    return () => window.removeEventListener(DISCARD_EVENT, on);
  }, [conversation, file]);
}

/** The turn's moves whose two paths are both still waiting, as new path to old, so each is listed and counted once. */
export function movesIn(waiting: readonly string[], moves: readonly { from: string; to: string }[] | undefined): Map<string, string> {
  const left = new Set(waiting);
  return new Map((moves ?? []).filter((m) => left.has(m.from) && left.has(m.to)).map((m) => [m.to, m.from]));
}

/** The turn's changes by app, in the order the apps first appear. */
export function groupByApp<T extends { app: string }>(entries: readonly T[]): { app: string; entries: T[] }[] {
  const out: { app: string; entries: T[] }[] = [];
  for (const e of entries) {
    const g = out.find((x) => x.app === e.app);
    if (g) g.entries.push(e); else out.push({ app: e.app, entries: [e] });
  }
  return out;
}

const when = (ms: number) => (nearDayLabel(ms) === 'Today' ? timeLabel(ms) : dateTimeLabel(ms));

/**
 * Every earlier turn of the conversation that changed something, newest first: what was asked, what it changed, and
 * each item put back as it was before that turn. Something changed again since asks once more before it is put back.
 */
export function TurnHistory({ conversation, busy }: { conversation: string; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<TurnRecord[]>([]);
  const [asking, setAsking] = useState<{ start: string; path: string; why: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const result = await window.mobius.changes?.turns?.(conversation).catch(() => null);
    setTurns(result && result.ok ? result.turns.filter((t) => t.files.length > 0) : []);
  }, [conversation]);
  useEffect(() => { setOpen(false); setAsking(null); setProblem(null); }, [conversation]);
  useEffect(() => { if (!busy) void load(); }, [busy, load]);
  // The newest turn is the one the review strip shows; this lists the ones before it.
  const older = turns.slice(1);
  if (busy || older.length === 0) return null;
  const undo = async (start: string, path: string, force = false) => {
    setProblem(null);
    const result = await window.mobius.changes.undoTurnFile(conversation, start, path, force).catch(() => ({ ok: false as const, error: 'That could not be put back.' }));
    if (!result.ok) {
      if ('later' in result && result.later) setAsking({ start, path, why: result.error });
      else setProblem(result.error);
      return;
    }
    setAsking(null);
    await load();
  };
  return (
    <section className="turn-history" aria-label="Earlier changes">
      <button type="button" className="review-btn turn-history-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? 'Hide earlier changes' : `Earlier changes · ${older.length === 1 ? '1 turn' : `${older.length} turns`}`}
      </button>
      {open && (
        <ol className="turn-history-list">
          {older.map((t) => (
            <li key={`${t.start}-${t.when}`} className="turn-history-turn" aria-label={`Turn at ${when(t.when)}`}>
              <div className="turn-history-head">
                <span className="turn-history-ask">{t.ask ? `“${t.ask}”` : 'A turn'}</span>
                <span className="turn-history-when">{when(t.when)}</span>
              </div>
              <ul className="review-list">
                {t.files.map((path) => {
                  const { kind, name } = describeChange(path);
                  const here = asking?.start === t.start && asking.path === path;
                  return (
                    <li key={path} className="review-item">
                      <span className="review-kind">{kind}</span>
                      <span className="review-name" title={path}>{name}</span>
                      {here ? (
                        <>
                          <span className="turn-history-warn" role="alert">{asking.why}</span>
                          <button type="button" className="review-btn" onClick={() => setAsking(null)}>Leave it</button>
                          <button type="button" className="review-btn" data-kind="keep" onClick={() => void undo(t.start, path, true)}>Put back anyway</button>
                        </>
                      ) : (
                        <button type="button" className="review-btn" aria-label={`Put back ${name} as it was before this turn`} onClick={() => void undo(t.start, path)}>Put back</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
      )}
      {problem && <p className="review-problem" role="alert">{problem}</p>}
    </section>
  );
}
