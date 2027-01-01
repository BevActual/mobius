import { changeOnce } from '../work/change-once';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotesFailure, type DeletedNote, type NoteHit, type Notebook, type WayHere } from '@mobius/shared';
import { mayOpen } from './own-work';
import { copyTitle, liveTitle, nearestPage, onPageChanged, retitled, type SaveStatus } from './notes-state';
import { NOTE_ADDED_EVENT } from '../between/pieces';
import { saveBeforeQuit, saveTypedOnHandBack } from '../basics/saveBeforeQuit';
import { LiveText, cameFromElsewhere, parsesAsJson } from '../../editor/live-text';
import { holdsAll, mergeFile } from '../pages/text-merge';
import { pointerFree } from '../basics/pointer-free';
import { syncing } from '../basics/apart-id';
import { flushSync } from 'react-dom';
import { isLockedNote, makeKey, rememberPassword, seal, sessionPassword, unseal, type NoteKey } from './note-lock';
import { workWindow } from '../work/work-window';
import { APP_CARDS } from '@mobius/shared';
import { sayWordsKept } from './words-kept';
import { Went, nameAfter, onMoved } from './moved';
import { KeptSteps } from '../../review/kept-steps';

const SAVE_DELAY_MS = 500;
/** While syncing, someone who keeps typing still saves this often, so the others see it come in. */
const TYPING_SAVE_MS = 2000;
/** Said when another page is asked for while the open one waits on Keep mine or Use that version. */
export const CHOOSE_FIRST = 'Choose Keep mine or Use that version first.';

/** The page last open, so Notes (or Docs) opens on it again (after a restart too). Per device; nothing breaks without it. */
const lastKey = (kind: NotesKind) => `mobius.${kind}.last`;

/** What was typed, kept as a page of its own. */
interface Copy { path: string; modified: number; title: string }
export interface OpenPage { path: string; title: string; base: number | null; /** The other way being tried that it was read from (useWays.ts); none for the real page. */ way?: WayHere }
/** What an open page is known by in this window: the same page read from another way is another page (its own undo history and live copy). */
export const pageKey = (page: OpenPage | null): string | null => (page?.way ? `${page.path}?way=${page.way.id}` : page?.path ?? null);
/** The page's path, from its key. */
export const pathOfKey = (key: string): string => key.replace(/\?way=[^?]*$/, '');

/**
 * The Notes app's state: the notebooks, the open page and its text, and saving as the person types. Docs keeps its
 * documents the same way, in folders, so it uses this too (`kind` 'docs').
 */
/** The kinds that open their newest item when nothing was open before. */
// Music (marked, Music's own): a song opens on arrival too, never "No song open".
/** The kinds whose open page is shared live between windows as text (live-text.ts). Notes and Docs share theirs in the
 *  editor (live-editor.ts); the rest are read-only lists, binary files, or apps that write elsewhere. */
export const LIVE_TEXT_KINDS: ReadonlySet<NotesKind> = new Set(['slides', 'designs', 'boards', 'publish', 'motion', 'cad', 'scene', 'rooms', 'circuits', 'play', 'notebooks', 'forms', 'cards', 'type']);
/** The kinds that can be tried another way (docs/design/both-ways.md), which the window reads again when it is switched. */
const WAY_KINDS: ReadonlySet<NotesKind> = new Set(['notes', 'docs', 'slides', 'designs', 'boards']);
const OPENS_NEWEST: ReadonlySet<NotesKind> = new Set(['notes', 'docs', 'slides', 'songs', 'publish', 'motion', 'cad', 'scene', 'rooms', 'circuits', 'play', 'notebooks', 'money', 'health', 'lab', 'maps', 'forms', 'cards', 'type', 'pdf']);
/** The most recently changed page, if any. */
export function newestPage<T extends { modified: number }>(pages: readonly T[]): T | undefined {
  return pages.reduce<T | undefined>((best, pg) => (!best || pg.modified > best.modified ? pg : best), undefined);
}

export type NotesKind = 'notes' | 'docs' | 'slides' | 'designs' | 'songs' | 'boards' | 'publish' | 'motion' | 'cad' | 'scene' | 'rooms' | 'circuits' | 'play' | 'notebooks' | 'money' | 'health' | 'lab' | 'maps' | 'forms' | 'cards' | 'type' | 'pdf' | 'research' | 'reading' | 'wiki' | 'views';
/** Said on the window when the person closes the tab of a page, by its app and path. */
const WORK_GONE = 'mobius-work-gone';
interface WorkGone { app: string; path: string }
export const sayWorkGone = (detail: WorkGone) => window.dispatchEvent(new CustomEvent<WorkGone>(WORK_GONE, { detail }));

/** The workspace folder a kind's pages are in. */
const folderOfKind = (kind: NotesKind): string => APP_CARDS.flatMap((c) => c.things).find((t) => t.calls === kind)?.folder ?? kind;

/** This window holds one document: it opens that one, and what was open last is the main window's to remember. */
const ALONE_HERE = workWindow()?.open?.alone === true;

export function useNotes(kind: NotesKind = 'notes', active = true) {
  const api = window.mobius[kind];
  // What one page is called in the Undo pill: a note in Notes, a document in Docs.
  const itemWord = kind === 'docs' ? 'document' : 'note';
  const remembered = useCallback((): string | null => { try { return window.localStorage.getItem(lastKey(kind)); } catch { return null; } }, [kind]);
  const remember = useCallback((path: string | null) => {
    if (ALONE_HERE) return;
    try { if (path) window.localStorage.setItem(lastKey(kind), path); else window.localStorage.removeItem(lastKey(kind)); } catch { /* Not kept. */ }
  }, [kind]);
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  /** The list has been read once: until then an empty list means "not known yet", not "nothing here". */
  const [loaded, setLoaded] = useState(false);
  /** The first look is over: the page to open is open, or there is none. Until then an app says nothing is open only
   *  if that is so, and never for a moment while its last page is read. */
  const [arrived, setArrived] = useState(false);
  const [page, drawPage] = useState<OpenPage | null>(null);
  const [text, drawText] = useState('');
  /** The open page as it was last read from disk: `text` without what was typed since. */
  const [asRead, drawAsRead] = useState('');
  const asReadNow = useRef('');
  const setAsRead = useCallback((words: string) => { asReadNow.current = words; drawAsRead(words); }, []);
  const [status, drawStatus] = useState<SaveStatus>('saved');
  const [message, setMessage] = useState('');
  // How many times the open page was read again because Mobius (or an undo) changed it, so a review can be worked out
  // again from what is on screen now.
  const [reloads, setReloads] = useState(0);
  /** The last reading again found the words already on the page: nothing changed, so a review stays as it is. */
  const sameAgain = useRef(false);
  // What Mobius just wrote into the open page, for the moment it comes in: the text before it, or null for a page it
  // just made. A new object each time.
  const [news, setNews] = useState<{ path: string; before: string | null } | null>(null);
  const newsOver = useRef(0);
  const tell = useCallback((path: string, before: string | null) => {
    window.clearTimeout(newsOver.current);
    setNews({ path, before });
    newsOver.current = window.setTimeout(() => setNews(null), 1200);
  }, []);
  // A note locked with a password (note-lock.ts): 'locked' until its password is given, then 'open' with the key it is
  // sealed with again on every save. Only Notes locks notes.
  const [lock, setLock] = useState<{ path: string; state: 'locked'; sealed: string } | { path: string; state: 'open'; key: NoteKey } | null>(null);
  const lockNow = useRef(lock);
  lockNow.current = lock;
  /** What the open page's file held when it was last read or written here, as it is on disk. A file written again
   *  outside with the same words has a new date and nothing else: there is nothing to choose between. */
  const inFile = useRef<{ path: string; words: string } | null>(null);
  /** The file holds `words`, read or written here just now. The live copy is told too, for a window taking it over. */
  const fileHolds = useCallback((path: string, words: string) => {
    inFile.current = { path, words };
    const key = live.current.page?.path === path ? pageKey(live.current.page) : null;
    if (key && owned.current === path && !isLockedNote(words)) void window.mobius?.live?.fileIs(`${kind}/${key}`, words)?.catch(() => undefined);
  }, [kind]);
  /** What is written for the open page: its words, sealed when it is a locked note opened with its password. */
  const written = useCallback(async (path: string, words: string): Promise<string> => {
    const l = lockNow.current;
    return l && l.path === path && l.state === 'open' ? seal(words, l.key) : words;
  }, []);
  /** The open page when another window owns its file (`follow` below), or null when this one does. */
  const following = useRef<string | null>(null);
  /** The open page once its live copy says this window owns it: a page loaded again reads the new file before it meets
   *  the copy made of the old one, and must not say that copy is made of the new. */
  const owned = useRef<string | null>(null);
  /** The page just taken over, until it is known what its file held: nothing is written before. */
  const taking = useRef<string | null>(null);
  // The latest values, for the save timer and the change listener (which outlive a render), known the moment they change
  // and not once the page is drawn again: a page read again between a key and its drawing was put over that key.
  const live = useRef({ page, text, status });
  const activeNow = useRef(active);
  activeNow.current = active;
  const setPage = useCallback((next: OpenPage | null | ((cur: OpenPage | null) => OpenPage | null)) => {
    const now = typeof next === 'function' ? next(live.current.page) : next;
    live.current = { ...live.current, page: now };
    drawPage(now);
  }, []);
  const setText = useCallback((next: string) => { live.current = { ...live.current, text: next }; drawText(next); }, []);
  const setStatus = useCallback((next: SaveStatus) => { live.current = { ...live.current, status: next }; drawStatus(next); }, []);
  /** The open page's text as it is now, which may be newer than the `text` last drawn. */
  const textNow = useCallback(() => live.current.text, []);
  // The list as last shown, so a page gone from disk can be followed by the one that was beside it.
  const shown = useRef<Notebook[]>([]);
  shown.current = notebooks;
  const timer = useRef<number | undefined>(undefined);
  // The open page can get another name or place while a save or a read of it is on its way (files.onMoved below).
  const went = useRef(new Went());
  /** Where the page that was open at `path` is now. */
  const nowAt = useCallback((path: string) => went.current.now(path), []);

  // Lists overlap (a change on disk, a delete, a new page each list again); only the newest is shown, so an older
  // answer arriving late cannot bring back a page that was just deleted.
  const listed = useRef(0);
  const refresh = useCallback(async () => {
    const read = ++listed.current;
    const list = await api?.list();
    if (read === listed.current && list && !isNotesFailure(list)) setNotebooks(list);
    if (read === listed.current) setLoaded(true);
    return list && !isNotesFailure(list) ? list : null;
  }, [api]);

  // Saves go one after another, each with the base the one before it left: a second save sent while the first is still
  // on its way would carry the old base and be refused as a conflict, losing the edit (design.spec:223 saw that).
  const saving = useRef<Promise<boolean>>(Promise.resolve(true));
  /** The open page changed elsewhere (another computer or window, another program, Mobius) while something typed here was
   *  not saved yet: both are kept, put together from the text they started from. False when both changed the same words, or
   *  it cannot be told: then the person chooses. */
  const mergeIn = useCallback((path: string, there: { content: string; modified: number | null }): boolean => {
    const base = inFile.current;
    const mine = live.current.text;
    // Both ended on the same words: nothing to put together, wherever they started.
    const same = there.content === mine;
    if ((base?.path !== path && !same) || live.current.page?.path !== path || lockNow.current?.path === path || isLockedNote(there.content)) return false;
    const both = same ? mine : mergeFile(base!.words, mine, there.content);
    if (both === null) return false;
    fileHolds(path, there.content);
    changeOnce.read(`${kind}/${path}`, there.content);
    if (both !== mine) cameFromElsewhere(mine, both);
    // Drawn at once: a key pressed before the page shows both would be put on the text without theirs.
    flushSync(() => {
      setPage((cur) => (cur && cur.path === path ? { ...cur, base: there.modified } : cur));
      setAsRead(there.content);
      setText(both);
      setStatus(both === there.content ? 'saved' : 'unsaved');
      setReloads((n) => n + 1);
    });
    return true;
  }, [kind, fileHolds, setPage, setText, setStatus]);
  /** What was typed in a page that was changed somewhere else, kept as a page of its own beside it. Whether it was. */
  const copyBeside = useCallback(async (p: OpenPage, mine: string, whose = 'your version'): Promise<Copy | null> => {
    if (!api) return null;
    // A deck goes by its file's name: its first slide's words are not what it is looked for by.
    const own = p.title || p.path.slice(p.path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
    const title = `${kind === 'slides' ? own : liveTitle(mine, own)} (${whose})`;
    const made = await api.createPage(p.path.split('/')[0] ?? '', title);
    // The list calls a note and a document what its heading says, so the copy's says which one it is.
    const words = (kind === 'notes' || kind === 'docs') && liveTitle(mine, '') ? retitled(mine, title) : mine;
    if (isNotesFailure(made)) return null;
    const done = await api.save(made.path, await written(p.path, words), made.modified);
    return isNotesFailure(done) ? null : { path: made.path, modified: done.modified, title };
  }, [api, kind, written]);
  /** Before the file's words `there` take the place of the open page's: what was typed here since the page was read, and
   *  saved, can be missing from them (another program wrote the file from what it had read before that save). It is kept,
   *  among the page's versions or as a copy beside it, however long ago it was typed. False when it could not be. */
  const keepOverwritten = useCallback(async (path: string, there: string): Promise<boolean> => {
    const { page: p, text: mine } = live.current;
    const saved = inFile.current?.path === path ? inFile.current.words : null;
    if (!api || !p || p.path !== path || saved === null || saved === asReadNow.current || there === saved || there === mine || isLockedNote(there) || lockNow.current?.path === path) return true;
    // Both changed the same words: the person is asked, and theirs is kept with the question.
    if (mergeFile(saved, mine, there) === null) return true;
    // All of it is in there too: the other program had read it.
    if (holdsAll(asReadNow.current, saved, there)) return true;
    const kept = await api.keepVersion?.(path, saved).catch(() => null);
    const folder = folderOfKind(kind), said = { file: `${folder}/${path}`, name: liveTitle(kind === 'slides' ? '' : there, p.title || path) };
    if (kept && !isNotesFailure(kept)) { sayWordsKept({ ...said, version: kept.whenMs }); return true; }
    const copy = await copyBeside(p, saved);
    if (copy) sayWordsKept({ ...said, copy: `${folder}/${copy.path}` });
    return copy !== null;
  }, [api, kind, copyBeside]);
  const saveNow = useCallback(async (force = false, tries = 10): Promise<boolean> => {
    window.clearTimeout(timer.current);
    const { page: p, text: sent } = live.current;
    if (!api || !p) return true;
    setStatus('saving');
    // A locked note open with its password is never left in the open on disk: what is written is sealed.
    if (lockNow.current?.path === p.path && lockNow.current.state === 'locked') { setStatus('saved'); return true; }
    const words = await written(p.path, sent);
    let result = await api.save(p.path, words, force ? null : p.base);
    // Renamed or moved while it was written: it is the same page at its new place.
    const at = () => nowAt(p.path);
    // Changed since it was read, and it can change again between any two of these steps: each time from its newest text.
    for (; tries > 0 && isNotesFailure(result) && result.conflict; tries--) {
      const there = await api.read(at());
      if (isNotesFailure(there)) break;
      // The page of another way (Try it both ways), not a change of this one: never put together, the person chooses.
      if (there.way?.id !== p.way?.id) break;
      if (inFile.current?.path === at() && inFile.current.words === there.content) { result = await api.save(at(), words, there.modified); continue; }
      await pointerFree();
      if (live.current.page?.path !== at()) return true;
      const kept = await keepOverwritten(at(), there.content);
      if (live.current.page?.path !== at()) return true;
      if (!kept || !mergeIn(at(), there)) break;
      return live.current.status === 'saved' || saveNow(false, tries - 1);
    }
    if (isNotesFailure(result)) {
      setStatus(result.conflict ? 'conflict' : 'error');
      setMessage(result.conflict ? '' : result.message);
      return false;
    }
    const path = at();
    if (live.current.page?.path === path) fileHolds(path, words);
    if (lockNow.current?.path !== path && !p.way) changeOnce.saved(`${kind}/${path}`, sent);
    setPage((cur) => (cur && cur.path === path ? { ...cur, base: result.modified } : cur));
    // Typing went on while saving: keep it marked as edited, the next timer saves it.
    setStatus(live.current.text === sent ? 'saved' : 'unsaved');
    // A save that failed before said why in the status line; now that one went through, that is no longer true.
    setMessage('');
    return true;
  }, [api, kind, fileHolds, keepOverwritten, mergeIn, nowAt]);
  const save = useCallback((force = false): Promise<boolean> => {
    const next = saving.current.then(() => saveNow(force), () => saveNow(force));
    saving.current = next.catch(() => false);
    return next;
  }, [saveNow]);
  /** What was typed and is not in the file while the person is asked which to keep: written at once, among the page's
   *  versions or, where it has none, as a copy beside it, so a crash meanwhile costs nothing. One for each question. */
  const aside = useRef<{ of: string; words: string; version?: number; copy?: Copy } | null>(null);
  const setting = useRef<Promise<unknown>>(Promise.resolve());
  const setAside = useCallback((p: OpenPage, mine: string): Promise<boolean> => {
    const next = setting.current.then(async () => {
      const was = aside.current?.of === p.path ? aside.current : null;
      if (was?.words === mine) return true;
      if (!api) return false;
      if (!was?.copy) {
        const kept = await api.keepVersion?.(p.path, mine, was?.version).catch(() => null);
        if (kept && !isNotesFailure(kept)) { aside.current = { of: p.path, words: mine, version: kept.whenMs }; return true; }
      }
      if (was?.copy) {
        const words = (kind === 'notes' || kind === 'docs') && liveTitle(mine, '') ? retitled(mine, was.copy.title) : mine;
        const done = await api.save(was.copy.path, await written(p.path, words), was.copy.modified);
        if (!isNotesFailure(done)) { aside.current = { ...was, words: mine, copy: { ...was.copy, modified: done.modified } }; return true; }
      }
      const copy = await copyBeside(p, mine);
      if (copy) aside.current = { of: p.path, words: mine, copy };
      return copy !== null;
    }).catch(() => false);
    setting.current = next;
    return next;
  }, [api, kind, copyBeside, written]);
  /** The page is put away with the question still open: what was typed is a page of its own beside it, to be seen. */
  const leaveBeside = useCallback(async (p: OpenPage, mine: string): Promise<boolean> => {
    await setting.current;
    return aside.current?.of === p.path && aside.current.copy ? setAside(p, mine) : (await copyBeside(p, mine)) !== null;
  }, [copyBeside, setAside]);
  useEffect(() => {
    if (status !== 'conflict' || !page) return undefined;
    // At once when the question appears; what is typed on after it, once the typing rests.
    const t = window.setTimeout(() => { if (live.current.status === 'conflict' && live.current.page) void setAside(live.current.page, live.current.text); }, aside.current?.of === page.path ? 1000 : 0);
    return () => window.clearTimeout(t);
  }, [status, page, text, setAside]);
  /** Before the window goes: what was typed is written. A save that failed is tried again; text the person has not
   *  yet chosen to keep over a version changed elsewhere is kept as a copy beside it, so neither is lost. */
  const keepBeforeGoing = useCallback(async () => {
    const { page: p, status: s, text: mine } = live.current;
    if (!p || !api) { await saving.current; return; }
    if (s === 'unsaved' || s === 'error') { await save(); return; }
    if (s === 'conflict') { await leaveBeside(p, mine); return; }
    await saving.current;
  }, [api, save, leaveBeside]);
  // Quitting (the tray's Quit, or the installer replacing Mobius) waits for an edit not yet written.
  useEffect(() => saveBeforeQuit(keepBeforeGoing), [keepBeforeGoing]);
  // Handing a task back to Mobius: what was typed is written first (never a copy, as on quitting).
  useEffect(() => saveTypedOnHandBack(async () => { if (live.current.status === 'unsaved') await save(); else await saving.current; }), [save]);

  // Whether a page is being read, so an item offered while one is on its way does not take its place.
  const loading = useRef(0);
  // Pages asked for one after another (a quick click on one, then another) can be read in either order: only the
  // newest is shown, so the page open is always the one asked for last.
  const asked = useRef(0);
  /** The page being read, which can move meanwhile. */
  const coming = useRef<string | null>(null);
  /** Opens a page, or (`reread`) reads the open one again after a change made elsewhere. */
  const load = useCallback(async (asking: string, title = '', reread = false, /** Undo here still takes back only what was done here. */ elsewhere = false) => {
    if (!api) return;
    const ask = ++asked.current;
    loading.current++;
    if (!reread) went.current.opened(asking);
    coming.current = asking;
    const got = await api.read(asking).finally(() => { loading.current--; });
    if (ask !== asked.current) return;
    coming.current = null;
    // Asked for by a place it has left: the answer says where it is.
    const path = nowAt(isNotesFailure(got) ? asking : got.path || asking);
    if (isNotesFailure(got)) {
      // A page that cannot be read (moved or deleted elsewhere) is not stood in for by the one open before: that would
      // show another page under this one's name. The open page is left, unless it has typing still to save.
      const open = live.current;
      if (open.page && open.page.path !== path && open.status === 'saved') { setPage(null); setText(''); }
      setMessage(got.message);
      return;
    }
    // Reading the open page again: the person typed while it was read, so what was read is older than the screen.
    // Putting it on screen would take those keys away (notes.spec:187 lost its last "."); their save comes next, and
    // meets the newer page as a conflict if the change elsewhere was real.
    if (reread && live.current.page?.path === path && live.current.status !== 'saved') return;
    if (reread && elsewhere && live.current.page?.path === path) {
      const kept = await keepOverwritten(path, got.content);
      // Typed on, or another page asked for, while it was kept.
      if (ask !== asked.current || live.current.page?.path !== path || live.current.status !== 'saved') return;
      if (!kept) { setStatus('conflict'); return; }
    }
    // Typing went on in the page being left while this one was read: it is saved before the page goes.
    const before = live.current;
    if (before.page && before.page.path !== path && (before.status === 'unsaved' || before.status === 'saving') && !(await save())) return;
    if (ask !== asked.current) return;
    // A locked note shows its words only with its password: the one given earlier this session opens it at once.
    let words = got.content;
    if (kind === 'notes' && isLockedNote(got.content)) {
      const known = sessionPassword();
      const opened = known ? await unseal(got.content, known) : null;
      if (ask !== asked.current) return;
      setLock(opened ? { path, state: 'open', key: opened.key } : { path, state: 'locked', sealed: got.content });
      words = opened ? opened.markdown : '';
    } else {
      setLock(null);
    }
    if (elsewhere && reread && live.current.page?.path === path && live.current.text !== words) cameFromElsewhere(live.current.text, words);
    sameAgain.current = reread && live.current.page?.path === path && live.current.text === words;
    const show = () => { setPage({ path, title, base: got.modified, ...(got.way ? { way: got.way } : {}) }); setText(words); };
    // Read again while open: drawn at once, or a key pressed before it shows would be put on the text from before.
    if (reread) flushSync(show); else show();
    fileHolds(path, got.content);
    // Read from the file, whoever wrote it: what the person changes is counted from here (Change it once).
    if (!got.way) changeOnce.read(`${kind}/${path}`, words);
    setAsRead(words);
    setStatus('saved');
    setMessage('');
    remember(path);
  }, [api, fileHolds, keepOverwritten, remember, save, kind, nowAt]);

  /** The open locked note with its password; false when the password is wrong. */
  const unlock = useCallback(async (password: string): Promise<boolean> => {
    const l = lockNow.current;
    if (!l || l.state !== 'locked') return true;
    const opened = await unseal(l.sealed, password);
    if (!opened || lockNow.current !== l) return false;
    rememberPassword(password);
    setLock({ path: l.path, state: 'open', key: opened.key });
    setText(opened.markdown);
    setAsRead(opened.markdown);
    return true;
  }, []);
  /** Lock the open note with this password: it is written sealed at once, and its earlier versions go. */
  const lockPage = useCallback(async (password: string) => {
    const p = live.current.page;
    if (!p || kind !== 'notes') return;
    const key = await makeKey(password);
    rememberPassword(password);
    const next = { path: p.path, state: 'open' as const, key };
    setLock(next);
    lockNow.current = next;
    await save(true);
  }, [kind, save]);
  /** The open note's lock taken off: written in the open again. */
  const unlockPage = useCallback(async () => {
    const p = live.current.page;
    if (!p || lockNow.current?.path !== p.path || lockNow.current.state !== 'open') return;
    setLock(null);
    lockNow.current = null;
    await save(true);
  }, [save]);
  /** Lock now: the password is forgotten, and the open locked note shows its lock again. */
  const lockAll = useCallback(async () => {
    rememberPassword(null);
    const l = lockNow.current;
    if (!l || l.state !== 'open') return;
    if (live.current.status === 'unsaved') await save();
    const got = await api?.read(l.path);
    if (!got || isNotesFailure(got) || lockNow.current !== l) return;
    setLock({ path: l.path, state: 'locked', sealed: got.content });
    setText('');
    setPage((cur) => (cur && cur.path === l.path ? { ...cur, base: got.modified } : cur));
  }, [api, save]);

  /** Whether the open page can be left: what was typed is saved first. While the person has not yet chosen between
   *  their text and a version changed elsewhere, it cannot: leaving would drop their text without asking. */
  const leave = useCallback(async (): Promise<boolean> => {
    const { page: p, status: s } = live.current;
    if (!p || s === 'saved') return true;
    if (s === 'conflict') { setMessage(CHOOSE_FIRST); return false; }
    return save();
  }, [save]);

  const open = useCallback(async (path: string, title = '') => {
    if (live.current.page?.path === path) return;
    if (!(await leave())) return;
    await load(path, title);
  }, [leave, load]);

  // The open page shown live in another window too (live-documents.md), where that window owns the file: this one
  // edits the shared copy, and the owner saves it and reads it again when it changes outside. `following` is the path,
  // or null when this window owns its page (as it always does with one window).
  const followed = () => { const p = live.current.page?.path; return p !== undefined && (following.current === p || taking.current === p); };

  /** When what is not saved yet began to be typed. */
  const typingSince = useRef(0);
  const edit = useCallback((next: string) => {
    setText(next);
    // Another window saves this page: what is typed here reaches it through the live copy.
    if (followed()) return;
    if (live.current.status === 'conflict') return; // nothing is saved until the person chooses
    if (live.current.status !== 'unsaved') typingSince.current = Date.now();
    setStatus('unsaved');
    window.clearTimeout(timer.current);
    const due = syncing() ? Math.max(0, typingSince.current + TYPING_SAVE_MS - Date.now()) : SAVE_DELAY_MS;
    timer.current = window.setTimeout(() => void save(), Math.min(SAVE_DELAY_MS, due));
  }, [save]);

  /** Whether another window owns the open page `path` (it saves it), or this one does (`null`). Taking it over
   *  (`took`), this window goes on from what the file held when the window before it last had it: only what differs from
   *  that was typed and not saved. What another program wrote since is put together with it, or asked about, by the
   *  save's own way. Having left the live copy (`left`: another app shown), the page is read again from the file. */
  const follow = useCallback((path: string | null, how: 'took' | 'left' = 'took') => {
    const was = following.current;
    following.current = path;
    const p = live.current.page;
    if (path !== null) taking.current = null;
    owned.current = null;
    // Owned from the start: the live copy, just made from this page, is told what its file holds.
    if (!was && path === null && how === 'took' && p && inFile.current?.path === p.path) { owned.current = p.path; fileHolds(p.path, inFile.current.words); }
    if (!api || !was || path === was || !p || p.path !== was) return;
    if (how === 'left') { void load(p.path, p.title, true); return; }
    taking.current = p.path;
    void (async () => {
      const held = await window.mobius?.live?.file(`${kind}/${pageKey(p)}`)?.catch(() => null);
      const at = nowAt(p.path);
      if (taking.current !== p.path && taking.current !== at) return;
      taking.current = null;
      if (following.current !== null || live.current.page?.path !== at) return;
      owned.current = at;
      inFile.current = typeof held?.text === 'string' ? { path: at, words: held.text } : null;
      // The date the page was read here is of a text this copy was not made from: with none, a save looks at the file.
      setPage((cur) => (cur && cur.path === at ? { ...cur, base: 0 } : cur));
      if (inFile.current?.words === live.current.text) await load(at, live.current.page.title, true, true);
      else edit(live.current.text);
    })();
  }, [api, kind, edit, load, nowAt]);

  // Decks, boards, designs and the other apps keeping one text per file share it live too (live-text.ts): Notes and
  // Docs do it in their editors instead (live-editor.ts). Joined while a page is open; the owner window saves it.
  const liveText = useRef<LiveText | null>(null);
  const editNow = useRef(edit);
  editNow.current = edit;
  const followNow = useRef(follow);
  followNow.current = follow;
  // By its key: another way of the page is another text, never shared with the real one.
  const liveKey = LIVE_TEXT_KINDS.has(kind) && page && !(lock && lock.path === page.path) ? pageKey(page) : null;
  useEffect(() => {
    const host = window.mobius?.live;
    if (!host || !liveKey) return undefined;
    const path = pathOfKey(liveKey);
    const json = /^\s*[[{]/.test(live.current.text);
    const doc = new LiveText(host, `${kind}/${liveKey}`, {
      text: () => live.current.text,
      show: (next) => editNow.current(next),
      accept: json ? parsesAsJson : undefined,
    }, (owner) => followNow.current(owner ? null : path, 'took'));
    liveText.current = doc;
    void doc.start().then(() => { if (liveText.current === doc && following.current === null && taking.current === null && inFile.current?.path === path) { owned.current = path; fileHolds(path, inFile.current.words); } }).catch(() => undefined);
    return () => {
      if (liveText.current === doc) liveText.current = null;
      if (following.current === path) following.current = null;
      if (taking.current === path) taking.current = null;
      if (owned.current === path) owned.current = null;
      doc.stop();
    };
  }, [kind, liveKey, fileHolds]);
  useEffect(() => {
    const doc = liveText.current;
    if (doc && liveKey && doc.path === `${kind}/${liveKey}`) doc.changed(text);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  /** After a conflict: keep the person's text (overwrite) or take the version on disk. The one not chosen stays among
   *  the page's versions; where a page keeps none, what was typed becomes a page of its own. */
  const resolve = useCallback(async (keepMine: boolean) => {
    const { page: p, text: mine } = live.current;
    if (!p || !api) return;
    if (keepMine) {
      const theirs = await api.read(p.path);
      if (!isNotesFailure(theirs) && theirs.content !== mine && !isLockedNote(theirs.content)) {
        const done = await api.keepVersion?.(p.path, theirs.content).catch(() => null);
        if ((!done || isNotesFailure(done)) && !(await copyBeside(p, theirs.content, 'other version'))) { setMessage('The other version could not be kept, so nothing was changed.'); return; }
      }
      await setting.current;
      const copy = aside.current?.of === p.path ? aside.current.copy : undefined;
      if (!(await save(true))) return;
      aside.current = null;
      // What was set aside is in the file now: its copy goes, unless something else has been written to it.
      const held = copy ? await api.read(copy.path) : null;
      if (copy && held && !isNotesFailure(held) && held.modified === copy.modified) await api.remove(copy.path);
      return;
    }
    if (!(await setAside(p, mine))) { setMessage('What you typed could not be kept, so nothing was changed. Copy it first.'); return; }
    // Typed on meanwhile: that is not in what was kept, so the choice stays open.
    if (live.current.page?.path === p.path && live.current.text !== mine) return;
    aside.current = null;
    await load(p.path, p.title);
  }, [api, copyBeside, setAside, load, save]);

  // Its tab was closed with the choice still open: what was typed is kept beside it, as on quitting, and the page is
  // the one on disk again.
  useEffect(() => {
    const closed = (e: Event) => {
      const { page: p, status: s, text: mine } = live.current;
      if (!p || s !== 'conflict' || (e as CustomEvent<WorkGone>).detail.path !== p.path || (e as CustomEvent<WorkGone>).detail.app !== kind) return;
      void leaveBeside(p, mine).then((done) => { if (!done || live.current.page?.path !== p.path) return undefined; aside.current = null; return load(p.path, p.title); }).catch(() => undefined);
    };
    window.addEventListener(WORK_GONE, closed);
    return () => window.removeEventListener(WORK_GONE, closed);
  }, [kind, leaveBeside, load]);

  const createNotebook = useCallback(async (name: string) => {
    const made = await api?.createNotebook(name);
    if (!made || isNotesFailure(made)) { if (made) setMessage(made.message); return null; }
    await refresh();
    return made.name;
  }, [api, refresh]);

  /** Makes a page and opens it; `content`, when given, is what it holds instead of the usual start. Gives its path. */
  const createPage = useCallback(async (notebook: string, title = 'Untitled', content?: string): Promise<string | null> => {
    if (!(await leave())) return null;
    const made = await api?.createPage(notebook, title);
    if (!made || isNotesFailure(made)) { if (made) setMessage(made.message); return null; }
    let { content: text, modified } = made;
    if (content !== undefined) {
      let written = await api!.save(made.path, content, made.modified);
      // The page was only just made, with the starter in it: if its time moved since (seen on Windows CI, where a UFO
      // brought in kept the starter), what it was made for still goes in.
      if (isNotesFailure(written) && written.conflict) written = await api!.save(made.path, content, null);
      if (!isNotesFailure(written)) { text = content; modified = written.modified; }
    }
    await refresh();
    remember(made.path);
    went.current.opened(made.path);
    setPage({ path: made.path, title, base: modified });
    setText(text);
    setAsRead(text);
    setStatus('saved');
    return made.path;
  }, [api, refresh, leave, remember]);

  const remove = useCallback(async (path: string) => {
    // The open page is closed first, so nothing of it is still in use while it goes: no save of it lands after the
    // delete, and its pictures are no longer shown (on Windows a picture being shown can keep its folder from going).
    // A caller that has just opened another page (Reader's Done reading opens the archived copy, then removes the
    // original) has its new page rendered first, so only the page really still open is closed.
    await new Promise((settle) => setTimeout(settle, 0));
    if (live.current.page?.path === path) {
      setPage(null); setText(''); setStatus('saved');
      await new Promise((settle) => setTimeout(settle, 0));
    }
    const done = await api?.remove(path);
    if (done && isNotesFailure(done)) { setMessage(done.message); await refresh(); return; }
    if (remembered() === path) remember(null);
    await refresh();
  }, [api, refresh, remembered, remember]);

  // The Trash (Notes and Docs: the other apps keeping pages this way delete for good). Read when the list is, so its
  // section stays true after a delete, a restore, or a change made elsewhere.
  const [trashed, setTrashed] = useState<DeletedNote[]>([]);
  /** What was just moved to the Trash, for the Undo pill ("Moved “Work” and 12 notes to the Trash"). */
  const [justTrashed, setJustTrashed] = useState<{ id: string; text: string } | null>(null);
  useEffect(() => { if (!justTrashed) return undefined; const t = window.setTimeout(() => setJustTrashed(null), 8000); return () => window.clearTimeout(t); }, [justTrashed]);
  // Reads overlap (a change seen on disk reads it again while a delete still does), so only the latest read is kept:
  // an older one ending last put back a Trash from before.
  const trashReads = useRef(0);
  const readTrash = useCallback(async () => {
    const n = ++trashReads.current;
    const got = await api?.deleted?.();
    if (n === trashReads.current && got && !isNotesFailure(got)) setTrashed(got);
  }, [api]);
  /** Closes the open page when `gone` says it is going, so nothing of it is saved or shown while it moves. */
  const startClear = useRef(false);
  const closeIf = useCallback(async (gone: (path: string) => boolean): Promise<boolean> => {
    const p = live.current.page;
    if (!p || !gone(p.path)) return false;
    if (!(await leave())) return true;
    setPage(null); setText(''); setStatus('saved');
    await new Promise((settle) => setTimeout(settle, 0));
    return false;
  }, [leave]);
  const failed = useCallback(async (result: unknown): Promise<boolean> => {
    if (!result) return true;
    if (isNotesFailure(result as never)) { setMessage((result as { message: string }).message); await refresh(); return true; }
    return false;
  }, [refresh]);

  /** The page (and its files, comments and versions) into the Trash, kept 30 days. */
  const trash = useCallback(async (path: string) => {
    if (!api?.trash) return;
    if (await closeIf((p) => p === path)) return;
    const title = notebooks.flatMap((nb) => nb.pages).find((pg) => pg.path === path)?.title ?? path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
    const done = await api.trash(path);
    if (!done || await failed(done)) return;
    setJustTrashed({ id: (done as { id: string }).id, text: `Moved “${title}” to the Trash` });
    if (remembered() === path) remember(null);
    await Promise.all([refresh(), readTrash()]);
  }, [api, notebooks, closeIf, failed, refresh, readTrash, remembered, remember]);

  /** The whole notebook into the Trash, its pages with it. */
  const trashNotebook = useCallback(async (name: string) => {
    if (!api?.trashNotebook) return;
    if (await closeIf((p) => p.startsWith(`${name}/`))) return;
    const count = notebooks.find((nb) => nb.name === name)?.pages.length ?? 0;
    const done = await api.trashNotebook(name);
    if (!done || await failed(done)) return;
    setJustTrashed({ id: (done as { id: string }).id, text: count ? `Moved “${name}” and ${count === 1 ? `1 ${itemWord}` : `${count} ${itemWord}s`} to the Trash` : `Moved “${name}” to the Trash` });
    if (remembered()?.startsWith(`${name}/`)) remember(null);
    await Promise.all([refresh(), readTrash()]);
  }, [api, notebooks, closeIf, failed, refresh, readTrash, remembered, remember]);

  /** The open page is at `now` from here on, with what is typed in it, its lock, its undo and the save to come. */
  const followTo = useCallback((was: string, now: string) => {
    if (was === now) return;
    if (remembered() === was) remember(now);
    if (coming.current === was) went.current.went(was, now);
    const p = live.current.page;
    if (p?.path !== was) return;
    went.current.went(was, now);
    if (inFile.current?.path === was) inFile.current = { ...inFile.current, path: now };
    if (following.current === was) following.current = now;
    if (taking.current === was) taking.current = now;
    if (owned.current === was) owned.current = now;
    if (aside.current?.of === was) aside.current = { ...aside.current, of: now };
    const l = lockNow.current;
    if (l?.path === was) { lockNow.current = { ...l, path: now }; setLock(lockNow.current); }
    changeOnce.moved(`${kind}/${was}`, `${kind}/${now}`);
    // The apps that keep whole texts to go back to keep them by the page's path, after their own name for the kind.
    KeptSteps.moved((key) => {
      const [scope, path] = key.includes('\u0000') ? key.split('\u0000') as [string, string] : [kind === 'slides' ? kind : '', key];
      return scope && kind.startsWith(scope) && pathOfKey(path) === was ? key.slice(0, key.length - path.length) + now + path.slice(was.length) : key;
    });
    const stem = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
    setPage({ ...p, path: now, title: p.title === stem(was) ? stem(now) : p.title });
  }, [kind, remembered, remember, setPage]);

  /** The open page, if it was under `was`, read again where it now is. */
  const reopenAt = useCallback(async (was: string, now: string) => {
    followTo(was, now);
    const p = live.current.page;
    if (p && p.path === now) await load(now, p.title, true);
  }, [load, followTo]);

  // Renamed or moved by Mobius, in Files, or in another window: the open page follows, and what is typed goes on in it.
  useEffect(() => onMoved((moves) => {
    const folder = folderOfKind(kind);
    if (!moves.some((m) => m.from === folder || m.from.startsWith(`${folder}/`) || m.to.startsWith(`${folder}/`))) return;
    const last = remembered();
    const { page: p, text: mine, status: s } = live.current;
    const now = p && nameAfter(folder, p.path, moves);
    const next = coming.current;
    for (const was of new Set([p?.path, next])) {
      const to = was && nameAfter(folder, was, moves);
      if (was && to) followTo(was, to);
    }
    const lastNow = last && nameAfter(folder, last, moves);
    if (last && lastNow !== last) remember(lastNow);
    if (activeNow.current) void refresh();
    if (!p || !api || now === p.path) return;
    if (now === null) {
      // It is no longer one of this app's: closed here, and what was typed and not saved is kept beside where it was.
      window.clearTimeout(timer.current);
      void (s === 'saved' ? Promise.resolve(true) : copyBeside(p, mine)).then((kept) => {
        if (kept && live.current.page?.path === p.path && live.current.text === mine) { setPage(null); setText(''); setStatus('saved'); }
      }).catch(() => undefined);
      return;
    }
    // Read again there: links in it to what moved with it may have been written anew.
    if (s === 'saved' && next === null) void load(now, live.current.page?.title, true);
  }), [api, kind, remembered, remember, refresh, followTo, copyBeside, load, setPage, setText, setStatus]);

  const renameNotebook = useCallback(async (from: string, to: string): Promise<boolean> => {
    if (!api?.renameNotebook || !to.trim() || to.trim() === from) return false;
    if (!(await leave())) return false;
    const done = await api.renameNotebook(from, to.trim());
    if (!done || await failed(done)) return false;
    const name = (done as { name: string }).name;
    await refresh();
    const p = live.current.page;
    // Word of the move can come first: then the page is there already.
    if (p?.path.startsWith(`${from}/`)) await reopenAt(p.path, `${name}/${p.path.slice(from.length + 1)}`);
    const last = remembered();
    if (last?.startsWith(`${from}/`)) remember(`${name}/${last.slice(from.length + 1)}`);
    return true;
  }, [api, leave, failed, refresh, reopenAt, remembered, remember]);

  /** The page into another notebook; links to it from other pages follow it. */
  /** Gives where it is now, or null when it stayed. */
  const move = useCallback(async (path: string, notebook: string): Promise<string | null> => {
    if (!api?.move || path.split('/')[0] === notebook) return null;
    if (live.current.page?.path === path && !(await leave())) return null;
    const done = await api.move(path, notebook);
    if (!done || await failed(done)) return null;
    const now = (done as { path: string }).path;
    await refresh();
    await reopenAt(path, now);
    return now;
  }, [api, leave, failed, refresh, reopenAt]);

  /** Back where it was; a page put back is opened. */
  const restore = useCallback(async (id: string) => {
    if (!api?.restore) return;
    setJustTrashed((j) => (j?.id === id ? null : j));
    const done = await api.restore(id);
    if (!done || isNotesFailure(done)) { if (done) setMessage(done.message); await Promise.all([refresh(), readTrash()]); return; }
    await Promise.all([refresh(), readTrash()]);
    if (done.kind === 'page' && (await leave())) await load(done.path, done.path.slice(done.path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, ''));
  }, [api, failed, refresh, readTrash, leave, load]);

  /** One thing in the Trash gone for good, or everything in it with null. */
  const forget = useCallback(async (id: string | null) => {
    if (!api?.forget) return;
    const done = await api.forget(id);
    if (done && isNotesFailure(done)) setMessage(done.message);
    await readTrash();
  }, [api, readTrash]);

  /** The page at `path` put away here, its typing written: it is in a window of its own now. */
  const putAway = useCallback((path: string) => closeIf((open) => open === path), [closeIf]);
  /** Nothing open, also when this is before the first look, which then opens nothing by itself. True when the open page could not be left. */
  const clear = useCallback(() => { startClear.current = true; return closeIf(() => true); }, [closeIf]);

  const search = useCallback(async (query: string): Promise<NoteHit[]> => {
    const hits = await api?.search(query);
    return hits && !isNotesFailure(hits) ? hits : [];
  }, [api]);

  useEffect(() => {
    // Nothing is read until the app is first opened (Abilities: apps load when they are used).
    if (!active) return undefined;
    // The first list opens the page that was open last, if it is still there and nothing else was opened meanwhile.
    // The apps in OPENS_NEWEST open the newest one when none was open, so a first visit never lands on an empty window
    // (as Apple Notes and Bear open on the latest note).
    void readTrash();
    void refresh().then(async (list) => {
      if (ALONE_HERE) return;
      const last = remembered();
      const pages = list?.flatMap((nb) => nb.pages) ?? [];
      const found = (last ? pages.find((pg) => pg.path === last) : undefined) ?? (OPENS_NEWEST.has(kind) ? newestPage(pages) : undefined);
      // One on its way counts as opened: it is not to be replaced by the last one a moment later.
      if (found && !startClear.current && !live.current.page && loading.current === 0) await load(found.path, found.title);
    }).finally(() => setArrived(true));
    return api?.onChanged((change) => {
      const before = shown.current;
      const listed = refresh();
      void readTrash();
      // Something Mobius made or changed opens when nothing else is open, so it can be seen and reviewed.
      if (change.by === 'assistant' && change.path && !live.current.page) {
        const path = change.path;
        void listed.then((list) => {
          const made = list?.flatMap((nb) => nb.pages).find((pg) => pg.path === path);
          if (!made || live.current.page) return;
          const isNew = !before.some((nb) => nb.pages.some((pg) => pg.path === path));
          void load(made.path, made.title).then(() => { if (isNew && live.current.page?.path === path) tell(path, null); });
        });
        return;
      }
      const { page: p, status: s } = live.current;
      // The window that owns the open page reads it again; the change reaches this one through the live copy.
      if (followed()) return;
      // An Undo of one step names no page: the open one is read again in case it was among them.
      const action = onPageChanged(s, p !== null && (change.path === p.path || (!change.path && change.by === 'undo')), change.by);
      // A change can take the open page away altogether (Undo of a page Mobius made, or a delete in another app): the
      // page beside it opens, or none, so the window never sits on a page that is not there with the list hidden. The
      // person's own moves, renames and deletes here look after the open page themselves.
      if (p && s === 'saved' && change.by !== 'person') {
        void listed.then(async (list) => {
          if (live.current.page?.path !== p.path || live.current.status !== 'saved') return;
          if (list && !list.some((nb) => nb.pages.some((pg) => pg.path === p.path))) {
            const next = nearestPage(before, list, p.path);
            if (remembered() === p.path) remember(null);
            setPage(null); setText(''); setStatus('saved');
            if (next && mayOpen(kind, next.path)) await load(next.path, next.title);
            return;
          }
          if (action === 'reload') {
            const was = live.current.text;
            await load(p.path, p.title, true);
            setReloads((n) => n + 1);
            if (change.by === 'assistant' && live.current.page?.path === p.path) tell(p.path, was);
          }
        });
      }
      // The person is asked only when the page on disk is not the one their typing sits on. A change can be announced
      // late, after the page was read again and typed in (an Undo names no page, and its word can come after the
      // reload it caused): the file is then still the one the page has, and asking would stop their saves for nothing.
      if ((action === 'ask' || action === 'check') && p) {
        let baseThen = p.base;
        // Not in the middle of a drag: it writes what it moves on the text it began with.
        void pointerFree().then(() => saving.current).then(() => { baseThen = live.current.page?.base ?? baseThen; return api.read(p.path); }).then(async (got) => {
          await pointerFree();
          const now = live.current;
          if (now.page?.path !== p.path) return;
          // Saved again while it was read: what was read is older than this window's own save, which was itself refused
          // had the page changed elsewhere. Nothing is to be asked.
          if (now.page.base !== baseThen) return;
          if (!isNotesFailure(got) && got.modified === now.page.base) return;
          if (now.status !== 'saved' && !isNotesFailure(got) && inFile.current?.path === p.path && inFile.current.words === got.content) {
            setPage((cur) => (cur && cur.path === p.path ? { ...cur, base: got.modified } : cur));
            return;
          }
          if (now.status === 'saved') { void load(p.path, p.title, true, true).then(() => setReloads((n) => n + 1)); return; }
          // A save on its way meets the change itself.
          if (now.status === 'saving' || now.status === 'conflict') return;
          if (isNotesFailure(got) || !(await keepOverwritten(p.path, got.content)) || !mergeIn(p.path, got)) { setStatus('conflict'); return; }
          if (live.current.status === 'saved') return;
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => void save(), SAVE_DELAY_MS);
        }).catch(() => setStatus('conflict'));
      }
    });
  }, [active, api, refresh, readTrash, load, remembered, remember, kind, tell, keepOverwritten, mergeIn, save]);

  // Another program can change the open page's file and nobody says so: coming back to Mobius looks at it again.
  useEffect(() => {
    if (!active || !api) return undefined;
    let looking = false;
    const look = () => void (async () => {
      const { page: p, status: s } = live.current;
      if (looking || !p || s !== 'saved' || followed()) return;
      looking = true;
      try {
        const got = await api.read(p.path);
        await pointerFree();
        const now = live.current;
        if (isNotesFailure(got) || now.page?.path !== p.path || now.page.base !== p.base || now.status !== 'saved' || followed() || got.modified === p.base) return;
        await load(p.path, p.title, true, true);
        setReloads((n) => n + 1);
        void refresh();
      } catch { /* Looked at again the next time. */ } finally { looking = false; }
    })();
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [active, api, load, refresh]);

  // Another way of the space shown, or the real one again (useWays.ts): the list and the open page are read from it. A
  // page only the other way has gives its place to the one beside it.
  useEffect(() => {
    if (!active || !WAY_KINDS.has(kind)) return undefined;
    return window.mobius.ways?.onChanged(() => { void (async () => {
      const before = shown.current;
      const list = await refresh();
      const { page: p, status: s } = live.current;
      if (!p || !list || s !== 'saved') return;
      if (list.some((nb) => nb.pages.some((pg) => pg.path === p.path))) { await load(p.path, p.title, true); return; }
      const next = nearestPage(before, list, p.path);
      setPage(null); setText('');
      if (next && mayOpen(kind, next.path)) await load(next.path, next.title);
    })(); });
  }, [active, kind, refresh, load, setPage, setText]);

  // A line jotted onto the open page from its piece (NotePiece.tsx): read it again while nothing here is unsaved. With
  // typing still to save, Notes' own save meets the newer page and asks, as for any change made elsewhere.
  useEffect(() => {
    const added = (e: Event) => {
      const { page: p, status: s } = live.current;
      if (!p || (e as CustomEvent<string>).detail !== p.path || s !== 'saved' || followed()) return;
      void load(p.path, p.title, true).then(() => setReloads((n) => n + 1));
    };
    window.addEventListener(NOTE_ADDED_EVENT, added);
    return () => window.removeEventListener(NOTE_ADDED_EVENT, added);
  }, [load]);

  // Nothing typed is lost when the window goes away.
  useEffect(() => () => { void keepBeforeGoing(); }, [keepBeforeGoing]);

  /** Opens `path` only when no page is open or on its way: for something Mobius changed, offered on arrival. */
  const openIfIdle = useCallback((path: string, title = '') => {
    if (live.current.page || loading.current > 0 || !mayOpen(kind, path)) return;
    void load(path, title);
  }, [load, kind]);

  /** What was typed, written now (Design names the design as it is: the file must hold it first). */
  /** A copy of a page in its own notebook, titled "<title> copy", opened. Pictures it shows stay shared with it. */
  const duplicate = useCallback(async (path: string): Promise<string | null> => {
    if (!api) return null;
    // A locked note is copied as it is kept, sealed: never from the open, readable text.
    const open = live.current.page?.path === path && lock?.path !== path;
    const got = open ? null : await api.read(path);
    if (got && isNotesFailure(got)) { setMessage(got.message); return null; }
    const content = open ? live.current.text : got!.content;
    const notebook = path.split('/')[0]!;
    const book = notebooks.find((n) => n.name === notebook);
    const from = book?.pages.find((p) => p.path === path)?.title ?? liveTitle(content, 'Untitled');
    const title = copyTitle(from, book?.pages.map((p) => p.title) ?? []);
    return createPage(notebook, title, retitled(content, title));
  }, [api, notebooks, createPage, lock]);
  const flush = useCallback((): Promise<boolean> => (live.current.status === 'unsaved' || live.current.status === 'error' ? save() : saving.current), [save]);

  return { kind, refresh, follow, openIfIdle, flush, putAway, clear, available: api !== undefined, loaded, arrived, notebooks, page, nowAt, text, textNow, asRead, status, message, reloads, sameAgain, news, open, edit, resolve, createNotebook, createPage, duplicate, remove, search,
    lock, unlock, lockPage, unlockPage, lockAll,
    // Notes' notebooks and Trash; absent (undefined) where the app's pages are not kept that way.
    trashed, justTrashed, clearJustTrashed: () => setJustTrashed(null), trash: api?.trash ? trash : undefined, trashNotebook: api?.trashNotebook ? trashNotebook : undefined,
    renameNotebook: api?.renameNotebook ? renameNotebook : undefined, move: api?.move ? move : undefined, restore, forget };
}

export type NotesState = ReturnType<typeof useNotes>;
