import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotesFailure, type CodeFile } from '@mobius/shared';
import { placeKey, placeOf } from './code-folders';
import type { CodeState } from './useCode';

/**
 * The second editor of Code's split view: a file of the same project beside the first, with its own text, cursors,
 * find bar and save. The same file in both shares one text (the first editor's), so typing in either shows in the
 * other; another file keeps its own, read and saved here. With several folders open together it can hold a file of any
 * of them, and keeps it while the first editor moves between them. Which file it holds is remembered for the project
 * (the first folder, when there are several).
 */
const KEY = 'mobius.code.split';
/** How many editors beyond the second each project had open (0 to 2), kept between visits. */
const MORE_KEY = 'mobius.code.panes';
/** The most editors side by side: the first, the second, and two more. */
export const MOST_PANES = 4;
/** The CSS class of an editor pane beyond the second, by its number (2 for the third). */
export const paneClass = (n: number) => (n === 1 ? 'code-pane-side' : `code-pane-more code-pane-${n + 1}`);
/** What a dragged editor tab carries: the file, named with its folder (`placeKey`). */
export const TAB_DRAG = 'application/x-mobius-code-file';
/** The ordinal of an editor, as its label reads it ("Second editor"). */
export const paneName = (n: number) => ['First', 'Second', 'Third', 'Fourth'][n] ?? `Editor ${n + 1}`;

export function morePanes(project: string): number {
  try {
    const all = JSON.parse(window.localStorage.getItem(MORE_KEY) ?? '{}') as Record<string, unknown>;
    const n = all[project];
    return typeof n === 'number' ? Math.max(0, Math.min(MOST_PANES - 2, Math.floor(n))) : 0;
  } catch { return 0; }
}
export function keepMorePanes(project: string, n: number): void {
  try {
    const all = JSON.parse(window.localStorage.getItem(MORE_KEY) ?? '{}') as Record<string, number>;
    if (n > 0) all[project] = n; else delete all[project];
    window.localStorage.setItem(MORE_KEY, JSON.stringify(all));
  } catch { /* Not kept. */ }
}

const keyOf = (slot: number) => (slot <= 1 ? KEY : `${KEY}.${slot}`);

function remembered(project: string, slot: number): string | null {
  try {
    const all: unknown = JSON.parse(window.localStorage.getItem(keyOf(slot)) ?? '{}');
    const p = typeof all === 'object' && all !== null ? (all as Record<string, unknown>)[project] : null;
    return typeof p === 'string' ? p : null;
  } catch { return null; }
}
function remember(project: string, slot: number, path: string | null): void {
  try {
    const all = JSON.parse(window.localStorage.getItem(keyOf(slot)) ?? '{}') as Record<string, string>;
    if (path) all[project] = path; else delete all[project];
    window.localStorage.setItem(keyOf(slot), JSON.stringify(all));
  } catch { /* Not kept. */ }
}

/**
 * `slot` is the editor's number (1 for the second, 2 and 3 for the ones beyond it), each remembering its own file;
 * `initial` is the file an editor opened just now starts on.
 */
export function useSideFile(code: CodeState, slot = 1, initial?: string) {
  const api = window.mobius.code;
  const project = code.project;
  /** The first of the folders open together, which the split is remembered for. */
  const lead = code.folders[0]?.name ?? project;
  const [path, setPath] = useState<string | null>(null);
  /** The folder the file is in. */
  const [home, setHome] = useState<string | null>(null);
  const [file, setFile] = useState<CodeFile | null>(null);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');
  const live = useRef({ project, lead, home, path, file, draft });
  live.current = { project, lead, home, path, file, draft };
  const shared = path !== null && home === project && code.open?.path === path;

  /** Reads the file; `again` when it is the one open, changed elsewhere, so what is typed meanwhile stays. */
  const read = useCallback(async (p: string, again = false) => {
    const name = live.current.home;
    if (!api || !name) return false;
    const got = await api.read(name, p).catch(() => null);
    // Another file was opened here while this one was read.
    if (live.current.home !== name || live.current.path !== p) return false;
    if (!got || isNotesFailure(got)) { setMessage(got?.message ?? 'That file could not be opened.'); return false; }
    const now = live.current;
    if (again && now.file?.path === p && now.file.text !== null && now.draft !== now.file.text) {
      // Its time moves on when the words are the same; when not, saving says it changed.
      if (got.text === now.file.text) setFile({ ...now.file, modified: got.modified });
      return true;
    }
    setFile(got);
    setDraft(got.text ?? '');
    setMessage('');
    return true;
  }, [api]);

  const openAt = useCallback(async (name: string, p: string) => {
    const first = live.current.lead;
    if (!first) return false;
    setHome(name);
    setPath(p);
    live.current = { ...live.current, home: name, path: p };
    remember(first, slot, name === first ? p : placeKey(name, p));
    return read(p);
  }, [read, slot]);
  /** Opens a file of the open project, or of the folder its `placeKey` names. */
  const open = useCallback(async (key: string) => {
    if (!live.current.project) return false;
    const at = placeOf(key, live.current.project);
    return openAt(at.project, at.path);
  }, [openAt]);

  const close = useCallback(() => {
    setPath(null); setFile(null); setDraft('');
    if (live.current.lead) remember(live.current.lead, slot, null);
  }, [slot]);

  // A project opens with the split it had.
  useEffect(() => {
    setPath(null); setFile(null); setDraft(''); setMessage('');
    if (!project || !lead) return;
    const kept = remembered(lead, slot);
    const at = initial ? placeOf(initial, project) : kept ? placeOf(kept, lead) : null;
    if (at && code.folders.some((f) => f.name === at.project)) void openAt(at.project, at.path);
  }, [lead]);
  // A folder taken out of the ones open together takes its file with it.
  const gone = path !== null && home !== null && !code.folders.some((f) => f.name === home);
  useEffect(() => { if (gone && lead) close(); }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps

  // Changed elsewhere (Mobius, another app, the first editor's save): read again unless something typed here waits.
  useEffect(() => {
    if (!api) return undefined;
    return api.onChanged((change) => {
      const now = live.current;
      if (!now.path || !now.home || (change.project && change.project !== now.home)) return;
      if (change.path !== null && change.path !== now.path) return;
      const typing = now.file?.text != null && now.draft !== now.file.text;
      if (!typing) void read(now.path, true);
    });
  }, [api, read]);

  const save = useCallback(async (text?: string) => {
    const now = live.current;
    if (!api || !now.home || !now.path || !now.file || now.file.text === null) return false;
    const body = text ?? now.draft;
    const done = await api.save(now.home, now.path, body, now.file.modified);
    if (isNotesFailure(done)) {
      setMessage(done.conflict ? 'This file changed since it was opened here. Copy what you typed, then open it again.' : done.message);
      return false;
    }
    setFile({ ...now.file, text: body, modified: done.modified });
    if (text !== undefined) setDraft(text);
    setMessage('');
    return true;
  }, [api]);

  /** The second editor's view of Code: the first's when it shows the same file, else its own file in it. */
  const folder = home === project ? undefined : code.folders.find((f) => f.name === home);
  const state: CodeState | null = path === null ? null : shared ? code : {
    ...code,
    project: home,
    ...(folder ? { entries: folder.entries, git: folder.git } : {}),
    open: file,
    draft,
    setDraft,
    dirty: file !== null && file.text !== null && draft !== file.text,
    save,
    message,
    setMessage,
    // A place found from here (go to definition, a problem) opens in this editor.
    openFile: (p: string) => openAt(home ?? project ?? '', p),
    openIn: openAt,
  };
  /** Code as Open a file sees it from here: what is chosen opens in this editor. */
  const chooser: CodeState | null = state && { ...state, openFile: (p: string) => openAt(state.project ?? '', p), openIn: openAt };

  return { slot, path, home, shared, state, chooser, open, close, message };
}
export type SideFile = ReturnType<typeof useSideFile>;
