import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseEditorConfig, styleFor, tidyForSave, type EditorConfig } from './code-editorconfig';
import { isNotesFailure, type CodeEntry, type CodeFile, type CodeGit, type CodeProcess, type CodeTestRun } from '@mobius/shared';
import { parentsOf, testLineKind } from './code-view';
import { Went, onMoved } from '../../common/library/moved';
import { codeAfter, foldersWith, keepSets, loadSets, withFolder, withoutFolder, workingIn } from './code-folders';

const LAST_KEY = 'mobius.code.last';
type Place = { project: string; path: string | null };
function remembered(): Place | null {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(LAST_KEY) ?? 'null');
    if (typeof v === 'object' && v !== null && typeof (v as Place).project === 'string') return { project: (v as Place).project, path: typeof (v as Place).path === 'string' ? (v as Place).path : null };
  } catch { /* Nothing kept. */ }
  return null;
}
const keep = (place: Place) => { try { window.localStorage.setItem(LAST_KEY, JSON.stringify(place)); } catch { /* Not kept. */ } };

const RECENT_KEY = 'mobius.code.recent';
const RECENT_MAX = 8;
/** The files opened lately in each project, newest first, for the screen shown when no file is open. */
function recentFiles(): Record<string, string[]> {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '{}');
    if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).filter(([, list]) => Array.isArray(list)).map(([k, list]) => [k, (list as unknown[]).filter((p): p is string => typeof p === 'string').slice(0, RECENT_MAX)]));
  } catch { /* Nothing kept. */ }
  return {};
}

export type TestResult = 'running' | 'passed' | 'failed';
export interface CodeTests {
  command: string | null; suggested: string | null; running: boolean; last: CodeTestRun | null; by: 'person' | 'assistant' | null;
  /** The command the last run ran, when a Run button in the margin narrowed it to one test. */
  ran: string | null;
  /** How each test run from the margin last went, by testKey (code-run.ts). */
  results: ReadonlyMap<string, TestResult>;
  /** Why a test run from the margin failed: the first failing line its run printed. */
  notes: ReadonlyMap<string, string>;
}
const NO_TESTS: CodeTests = { command: null, suggested: null, running: false, last: null, by: null, ran: null, results: new Map(), notes: new Map() };

interface ConsoleRun { command: string; result: CodeTestRun | null; by: 'person' | 'assistant' }
type Typed = { draft: string; base: number };
/** A project's files and git state, as last read. */
interface Tree { entries: CodeEntry[]; git: CodeGit }
const NO_TREE: Tree = { entries: [], git: { repo: false } };
/** A project as it was left, for coming back to: its tabs, what was typed and not saved, its test and console output. */
interface Parked { open: string | null; tabs: string[]; expanded: Set<string>; typed: Map<string, Typed>; tests: CodeTests; runs: ConsoleRun[] }
/** One of the folders open together (code-folders.ts), the open project among them. */
export interface CodeFolder { name: string; entries: CodeEntry[]; git: CodeGit; tabs: readonly string[]; expanded: ReadonlySet<string> }

/** The Code app's state: projects, the open project's files, the open file as typed, and its tests. */
export function useCode(active = true) {
  const api = window.mobius.code;
  const [projects, setProjects] = useState<{ name: string; folder?: string }[]>([]);
  const [project, setProject] = useState<string | null>(null);
  /** Each project's files as last read, so going back to one shows them at once. */
  const [trees, setTrees] = useState<ReadonlyMap<string, Tree>>(new Map());
  const { entries, git } = (project ? trees.get(project) : undefined) ?? NO_TREE;
  /** The folders open together, and the ones open with this project. */
  const [sets, setSets] = useState(loadSets);
  useEffect(() => keepSets(sets), [sets]);
  useEffect(() => { if (project) setSets((was) => workingIn(was, project) as typeof was); }, [project, sets]);
  const names = useMemo(() => (project ? foldersWith(sets, project) : []), [sets, project]);
  const [open, setOpen] = useState<CodeFile | null>(null);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');
  /** The open file changed on disk while something was typed here: theirs, or mine over it, is the person's choice. */
  const [clash, setClash] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [tests, setTests] = useState<CodeTests>(NO_TESTS);
  const [processes, setProcesses] = useState<CodeProcess[]>([]);
  /** Commands run in this project, newest last: the person's from the console, and Mobius's when allowed. */
  const [consoleRuns, setConsoleRuns] = useState<ConsoleRun[]>([]);
  /** The files open as tabs, in order; the open one is among them. */
  const [tabs, setTabs] = useState<string[]>([]);
  const [recentByProject, setRecentByProject] = useState<Record<string, string[]>>(recentFiles);
  const noteRecent = (name: string, path: string) => setRecentByProject((was) => {
    const next = { ...was, [name]: [path, ...(was[name] ?? []).filter((p) => p !== path)].slice(0, RECENT_MAX) };
    try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* Not kept. */ }
    return next;
  });
  /** What was typed in a tab that is not showing and not saved yet, with the version of the file it was typed over. */
  const stash = useRef(new Map<string, Typed>());
  const [stashed, setStashed] = useState<ReadonlySet<string>>(new Set());
  /** The projects left, by name; `parkedAt` counts their changes, for what is drawn from them. */
  const parked = useRef(new Map<string, Parked>());
  const [parkedAt, setParkedAt] = useState(0);
  /** Where the open file went while a save of it was on its way. */
  const went = useRef(new Went());
  const live = useRef({ project, open, draft, tabs, expanded, tests, runs: consoleRuns, names });
  live.current = { project, open, draft, tabs, expanded, tests, runs: consoleRuns, names };
  /** Changes a project's tests or console, whether it is the open one or was left while they ran. */
  const testsOf = useCallback((name: string, change: (was: CodeTests) => CodeTests) => {
    if (live.current.project === name) { setTests(change); return; }
    const left = parked.current.get(name);
    if (left) left.tests = change(left.tests);
  }, []);
  const runsOf = useCallback((name: string, change: (was: ConsoleRun[]) => ConsoleRun[]) => {
    if (live.current.project === name) { setConsoleRuns(change); return; }
    const left = parked.current.get(name);
    if (left) left.runs = change(left.runs);
  }, []);
  const restash = () => setStashed(new Set(stash.current.keys()));
  const dirty = open !== null && open.text !== null && draft !== open.text;
  /** What is typed and not saved in the editors beside the first, by their number (code-split.ts says it). */
  const beside = useRef(new Map<number, () => { project: string; path: string; text: string } | null>());
  /** Everything typed in a project and not saved yet, the file showing first. */
  const typedIn = useCallback((name: string) => {
    const now = live.current, out = new Map<string, string>();
    if (now.project === name) {
      if (now.open && now.open.text !== null && now.draft !== now.open.text) out.set(now.open.path, now.draft);
      for (const [path, typed] of stash.current) out.set(path, typed.draft);
    } else for (const [path, typed] of parked.current.get(name)?.typed ?? []) out.set(path, typed.draft);
    for (const say of beside.current.values()) { const at = say(); if (at?.project === name && !out.has(at.path)) out.set(at.path, at.text); }
    return [...out].map(([path, text]) => ({ path, text }));
  }, []);
  /** The project whose folder is gone from its place (another program moved, renamed or deleted it) and was not found
   *  beside it. `asked` when a save was waiting for it. */
  const [lost, setLost] = useState<{ name: string; asked: boolean; note: string } | null>(null);
  const isLost = useCallback((name: string, asked: boolean) => setLost((was) => (was?.name === name ? { ...was, asked: was.asked || asked } : { name, asked, note: '' })), []);

  const refresh = useCallback(async () => {
    const list = await api?.projects();
    const ok = list && !isNotesFailure(list) ? list : [];
    setProjects(ok);
    if (list && !isNotesFailure(list)) {
      const now = live.current;
      const away = now.project ? [now.project, ...now.names].find((name) => !ok.some((p) => p.name === name) && (name === now.project || typedIn(name).length > 0)) : undefined;
      if (away) isLost(away, false); else setLost(null);
    }
    return ok;
  }, [api, typedIn, isLost]);
  // Back from another program, which may have renamed the folder: the host finds it by its new name when asked for the list.
  useEffect(() => {
    if (!active) return undefined;
    const back = () => { if (live.current.project) void refresh(); };
    window.addEventListener('focus', back);
    return () => window.removeEventListener('focus', back);
  }, [active, refresh]);

  // Reads overlap (a change from the agent, a commit, a save each read again); only the newest one is shown, so an
  // older answer arriving late cannot put back what was there before, such as changes that were just committed.
  const treeRead = useRef(new Map<string, number>());
  const fileRead = useRef(0);
  const loadTree = useCallback(async (name: string) => {
    const read = (treeRead.current.get(name) ?? 0) + 1;
    treeRead.current.set(name, read);
    const [tree, state] = await Promise.all([api?.tree(name), api?.git(name)]);
    if (read !== treeRead.current.get(name)) return;
    setTrees((was) => new Map(was).set(name, {
      entries: tree && !isNotesFailure(tree) ? tree.entries : was.get(name)?.entries ?? [],
      git: state && !isNotesFailure(state) ? state : { repo: false },
    }));
  }, [api]);

  /** Reads the open project's files and git state again (after Fetch, say), leaving the open file and what is typed. */
  const refreshGit = useCallback(async () => { const name = live.current.project; if (name) await loadTree(name); }, [loadTree]);

  const loadTests = useCallback(async (name: string) => {
    const t = await api?.testCommand(name);
    testsOf(name, (was) => (t && !isNotesFailure(t) ? { ...NO_TESTS, running: was.running, last: was.last, by: was.by, /* A command chosen anew is the one shown, not what the last run narrowed it to. */ ran: t.command === was.command ? was.ran : null, results: was.results, notes: was.notes, command: t.command, suggested: t.suggested } : NO_TESTS));
  }, [api, testsOf]);

  /** Shows a file as read, with what was typed in it before and not saved. When the file has changed on disk since,
   *  the typing stays and the person chooses, as when it changes under them. */
  const show = useCallback((got: CodeFile, kept: Typed | undefined) => {
    const typed = kept && got.text !== null && kept.draft !== got.text ? kept : undefined;
    setOpen(got);
    setDraft(typed ? typed.draft : got.text ?? '');
    const changed = typed !== undefined && typed.base !== got.modified;
    setClash(changed ? got.path : null);
    setMessage(changed ? 'Another app changed this file on disk since you typed here.' : '');
  }, []);

  const openFile = useCallback(async (path: string, name = live.current.project) => {
    if (!api || !name) return false;
    const read = ++fileRead.current;
    const before = live.current.draft;
    const got = await api.read(name, path);
    // A newer open (another file, or this one read again) has taken over.
    if (read !== fileRead.current) return true;
    const was = live.current;
    if (isNotesFailure(got) && got.gone && was.project === name) { isLost(name, false); return false; }
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    // The open file read again (it changed on disk) while something was typed in it: the typing stays.
    if (was.project === name && was.open?.path === path && was.open.text !== null && was.draft !== before && was.draft !== was.open.text) {
      if (got.text === was.open.text) setOpen({ ...was.open, modified: got.modified });
      else { setClash(path); setMessage('Another app changed this file on disk while you were typing.'); }
      return true;
    }
    // Moving to another tab keeps what was typed in this one, unsaved, for coming back to.
    if (was.open && was.open.path !== path && was.project === name && was.open.text !== null && was.draft !== was.open.text) stash.current.set(was.open.path, { draft: was.draft, base: was.open.modified });
    const kept = stash.current.get(path);
    stash.current.delete(path);
    restash();
    went.current.opened(path);
    show(got, kept);
    setTabs((list) => {
      if (list.includes(path)) return list;
      const at = was.open ? list.indexOf(was.open.path) : -1;
      return at < 0 ? [...list, path] : [...list.slice(0, at + 1), path, ...list.slice(at + 1)];
    });
    setExpanded((was) => new Set([...was, ...parentsOf(path)]));
    keep({ project: name, path });
    noteRecent(name, path);
    return true;
  }, [api, show]);

  /** The project being gone to, while its file is read. */
  const going = useRef<string | null>(null);
  /** The project showing is set aside as it stands, what was typed in it too, to come back to. */
  const park = useCallback(() => {
    const was = live.current;
    if (was.project) {
      const typed = new Map(stash.current);
      if (was.open && was.open.text !== null && was.draft !== was.open.text) typed.set(was.open.path, { draft: was.draft, base: was.open.modified });
      parked.current.set(was.project, { open: was.open?.path ?? null, tabs: was.tabs, expanded: was.expanded, typed, tests: was.tests, runs: was.runs });
    }
  }, []);
  /** Opens a project as it was left (its tabs, the file showing, what was typed), on `path` when one is given. */
  const openProject = useCallback(async (name: string, path: string | null = null) => {
    if (live.current.project === name) {
      if (going.current) { going.current = null; fileRead.current += 1; }
      await Promise.all([loadTree(name), loadTests(name), ...(path ? [openFile(path, name)] : [])]);
      return;
    }
    going.current = name;
    const read = ++fileRead.current;
    const first = path ?? parked.current.get(name)?.open ?? null;
    // The file is read before anything moves, so one folder's file gives way to another's with nothing between.
    const got = first && api ? await api.read(name, first).catch(() => null) : null;
    if (read !== fileRead.current) return;
    going.current = null;
    const file = got && !isNotesFailure(got) ? got : null;
    park();
    const back = parked.current.get(name);
    parked.current.delete(name);
    setParkedAt((n) => n + 1);
    const typed = new Map(back?.typed);
    const kept = file ? typed.get(file.path) : undefined;
    if (file) typed.delete(file.path);
    stash.current = typed;
    restash();
    const left = (back?.tabs ?? []).filter((t) => t !== first);
    // Where the file was among the tabs, else after them.
    const at = file ? (back?.tabs.indexOf(file.path) ?? -1) : -1;
    const nextTabs = file ? (at < 0 ? [...left, file.path] : [...left.slice(0, at), file.path, ...left.slice(at)]) : left;
    const nextExpanded = new Set([...(back?.expanded ?? []), ...(file ? parentsOf(file.path) : [])]);
    setProject(name);
    setTabs(nextTabs);
    setExpanded(nextExpanded);
    setTests(back?.tests ?? NO_TESTS);
    setConsoleRuns(back?.runs ?? []);
    if (file) { show(file, kept); noteRecent(name, file.path); } else { setOpen(null); setDraft(''); setClash(null); setMessage(path && got && isNotesFailure(got) ? got.message : ''); }
    // What is asked before the next drawing (another file, a second project) goes by this one already.
    live.current = { ...live.current, project: name, open: file, draft: file ? kept?.draft ?? file.text ?? '' : '', tabs: nextTabs, expanded: nextExpanded, tests: back?.tests ?? NO_TESTS, runs: back?.runs ?? [] };
    keep({ project: name, path: file?.path ?? null });
    await Promise.all([loadTree(name), loadTests(name)]);
  }, [api, loadTree, loadTests, openFile, show]);

  /** No project open (the one showing is set aside as it stands), also when this is before the first look, which then opens none by itself. */
  const startClear = useRef(false);
  const clear = useCallback(async () => {
    startClear.current = true;
    going.current = null;
    fileRead.current += 1;
    park();
    stash.current = new Map();
    restash();
    setParkedAt((n) => n + 1);
    setProject(null); setTabs([]); setExpanded(new Set()); setTests(NO_TESTS); setConsoleRuns([]); setOpen(null); setDraft(''); setClash(null); setMessage('');
    live.current = { ...live.current, project: null, open: null, draft: '', tabs: [], expanded: new Set(), tests: NO_TESTS, runs: [] };
    return false;
  }, [park]);

  // The other folders open with this one are read as they join it.
  const besideKey = names.filter((n) => n !== project).join('\n');
  useEffect(() => { if (active && besideKey) for (const name of besideKey.split('\n')) if (!trees.has(name)) void loadTree(name); }, [active, besideKey, loadTree]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Nothing is read until the app is first opened (Abilities: apps load when they are used).
    if (!active) return undefined;
    void refresh().then((list) => {
      if (live.current.project || going.current || startClear.current) return;
      const last = remembered();
      const found = last && list.find((p) => p.name === last.project);
      if (found && last) void openProject(last.project, last.path);
      else if (list[0]) void openProject(list[0].name);
    });
    const offChanged = api?.onChanged((change) => {
      void refresh();
      const now = live.current;
      for (const name of now.names) if (name !== now.project && (!change.project || change.project === name)) void loadTree(name);
      if (!now.project || (change.project && change.project !== now.project)) return;
      void loadTree(now.project);
      if (now.open && (change.path === null || change.path === now.open.path)) {
        if (change.by === 'another app' && now.open.text !== null) {
          // Seen on disk (another editor, git, a script; or this app's own save coming back): read it to tell which.
          const { project, open } = { project: now.project, open: now.open };
          void api.read(project, open.path).then((got) => {
            const cur = live.current;
            if (isNotesFailure(got) || cur.project !== project || cur.open?.path !== open.path || cur.open.text === null) return;
            // The same words: only its time moves on, so a later save is not taken for a clash.
            if (got.text === cur.open.text) { if (got.modified !== cur.open.modified) setOpen({ ...cur.open, modified: got.modified }); return; }
            if (cur.draft === cur.open.text) void openFile(open.path, project);
            else { setClash(open.path); setMessage('Another app changed this file on disk while you were typing.'); }
          });
          return;
        }
        // Someone else changed the open file. If nothing is typed here, show theirs; if something is, the save says so.
        if (now.open.text === null || now.draft === now.open.text) void openFile(now.open.path, now.project);
      }
    });
    const offTests = api?.onTests((event) => {
      testsOf(event.project, (was) => ({ ...was, running: event.running, last: event.result ?? was.last, ran: event.result ? event.ran ?? null : was.ran, by: event.by, command: event.command ?? was.command }));
    });
    const offConsole = api?.onConsole((event) => {
      if (event.by === 'person') return;
      runsOf(event.project, (was) => [...was, { command: event.command, result: event.result, by: event.by }].slice(-20));
    });
    return () => { offChanged?.(); offTests?.(); offConsole?.(); };
  }, [active, api]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Saves what was typed, or `text` when given (a formatted copy of it, set as the draft at the same time). */
  /** The project's `.editorconfig` files, read whenever its files are listed again. */
  const [configs, setConfigs] = useState<EditorConfig[]>([]);
  const configsRef = useRef(configs);
  configsRef.current = configs;
  const configKey = entries.filter((e) => !e.folder && (e.path === '.editorconfig' || e.path.endsWith('/.editorconfig'))).map((e) => e.path).join('\n');
  useEffect(() => {
    setConfigs([]);
    if (!api || !project || !configKey) return undefined;
    let gone = false;
    void Promise.all(configKey.split('\n').map(async (p) => {
      const got = await api.read(project, p).catch(() => null);
      return got && !isNotesFailure(got) && got.text !== null ? parseEditorConfig(got.text, p.split('/').slice(0, -1).join('/')) : null;
    })).then((list) => { if (!gone) setConfigs(list.filter((c): c is EditorConfig => c !== null)); });
    return () => { gone = true; };
  }, [api, project, configKey, open?.path === '.editorconfig' || open?.path.endsWith('/.editorconfig') ? open.modified : 0]); // eslint-disable-line react-hooks/exhaustive-deps
  /** How the open file is indented and ends, from `.editorconfig` (two spaces when it says nothing). */
  const style = useMemo(() => styleFor(configs, open?.path ?? ''), [configs, open?.path]);

  /** The open file as it was just saved, under the name it has now; another one opened meanwhile stays. */
  const savedAs = useCallback((file: CodeFile) => setOpen((was) => { const path = went.current.now(file.path); return was?.path === path ? { ...file, path } : was; }), []);
  // Renamed or moved in its project by Mobius, in Files or in another window: its tab, what is typed in it and where the
  // person comes back to follow. A project renamed is the same project.
  useEffect(() => onMoved((moves) => {
    if (!moves.some((m) => m.from.startsWith('code/'))) return;
    const { project: projectAfter, inside } = codeAfter(moves);
    const keyed = <T,>(held: ReadonlyMap<string, T>, after: (key: string) => string) => new Map([...held].map(([key, value]) => [after(key), value] as const));
    const last = remembered();
    if (last) keep({ project: projectAfter(last.project), path: last.path && inside(last.project)(last.path) });
    parked.current = new Map([...parked.current].map(([name, p]) => {
      const after = inside(name);
      return [projectAfter(name), { ...p, open: p.open && after(p.open), tabs: p.tabs.map(after), expanded: new Set([...p.expanded].map(after)), typed: keyed(p.typed, after) }];
    }));
    setParkedAt((n) => n + 1);
    setSets((was) => was.map((s) => ({ ...s, folders: s.folders.map(projectAfter), ...(s.at ? { at: projectAfter(s.at) } : {}) })));
    setTrees((was) => keyed(was, projectAfter));
    const now = live.current;
    if (now.project) {
      const name = projectAfter(now.project), after = inside(now.project);
      const open = now.open && { ...now.open, path: after(now.open.path) };
      if (now.open && open) went.current.went(now.open.path, open.path);
      stash.current = keyed(stash.current, after);
      restash();
      const tabs = now.tabs.map(after), expanded = new Set([...now.expanded].map(after));
      live.current = { ...now, project: name, open, tabs, expanded };
      setProject(name); setTabs(tabs); setExpanded(expanded);
      // Only its path: a save that has just answered, and is not drawn yet, keeps its time, or the next one is taken for a clash.
      setOpen((was) => was && { ...was, path: after(was.path) });
      setClash((path) => path && after(path));
      void loadTree(name);
    }
    void refresh();
  }), [loadTree, refresh]);

  const save = useCallback(async (text?: string) => {
    const now = live.current;
    if (!api || !now.project || !now.open || now.open.text === null) return false;
    // As the project's .editorconfig asks: trailing spaces trimmed, the last newline added or taken off.
    const given = text ?? now.draft;
    const draft = tidyForSave(given, styleFor(configsRef.current, now.open.path));
    if (draft !== given) setDraft(draft);
    const done = await api.save(now.project, now.open.path, draft, now.open.modified);
    if (isNotesFailure(done)) {
      if (done.gone) { isLost(now.project, true); return false; }
      if (done.conflict) setClash(now.open.path);
      setMessage(done.conflict ? 'This file changed on disk since you opened it.' : done.message);
      return false;
    }
    savedAs({ ...now.open, text: draft, modified: done.modified });
    setMessage('');
    setClash(null);
    return true;
  }, [api]);
  /** The person says where the lost project's folder is now; what was being saved then is. */
  const [thenSave, setThenSave] = useState<string | null>(null);
  useEffect(() => { if (thenSave && thenSave === project) { setThenSave(null); void save(); } }, [thenSave, project, save]);
  const findLost = useCallback(async () => {
    const now = live.current;
    if (!lost || !api?.folderIsAt) return;
    const done = await api.folderIsAt(lost.name, now.project === lost.name ? now.open?.path ?? null : null);
    if (isNotesFailure(done) && !('cancelled' in done)) { setLost({ ...lost, note: done.message }); return; }
    if (!done.ok) return;
    setLost(null);
    setMessage('');
    if (lost.asked && now.project === lost.name) setThenSave(done.name);
    await refresh();
    if (done.name === now.project) await loadTree(done.name);
  }, [api, lost, refresh, loadTree]);
  /** What was typed in the lost project is written in a folder the person chooses. It stays here, unsaved, too. */
  const copyLost = useCallback(async () => {
    if (!lost || !api?.saveCopies) return;
    const done = await api.saveCopies(lost.name, typedIn(lost.name));
    if (isNotesFailure(done) && !('cancelled' in done)) setLost({ ...lost, note: done.message });
    else if (done.ok) setLost({ ...lost, note: `Saved a copy: ${done.at}` });
  }, [api, lost, typedIn]);

  /** The clash answered: theirs (what is on disk, letting go of what was typed), or mine (written over theirs). */
  const settleClash = useCallback(async (keep: 'theirs' | 'mine') => {
    const now = live.current;
    if (!api || !now.project || !now.open || now.open.text === null) return false;
    if (keep === 'theirs') {
      setDraft(now.open.text);
      setClash(null);
      setMessage('');
      return openFile(now.open.path, now.project);
    }
    const disk = await api.read(now.project, now.open.path);
    if (isNotesFailure(disk)) { setMessage(disk.message); return false; }
    const draft = live.current.draft;
    const done = await api.save(now.project, now.open.path, draft, disk.modified);
    if (isNotesFailure(done)) { setMessage(done.message); return false; }
    savedAs({ ...now.open, text: draft, modified: done.modified });
    setClash(null);
    setMessage('');
    return true;
  }, [api, openFile]);

  /** Writes the text as the file, as when one change of the agent's is put back. */
  const write = useCallback(async (text: string) => {
    const now = live.current;
    if (!api || !now.project || !now.open) return false;
    const done = await api.save(now.project, now.open.path, text, now.open.modified);
    if (isNotesFailure(done) && done.gone) { isLost(now.project, false); return false; }
    if (isNotesFailure(done)) { setMessage(done.message); return false; }
    savedAs({ ...now.open, text, modified: done.modified });
    setDraft(text);
    return true;
  }, [api]);

  const reload = useCallback(async () => {
    const now = live.current;
    if (now.project) await loadTree(now.project);
    if (now.project && now.open) await openFile(now.open.path, now.project);
  }, [loadTree, openFile]);

  const createProject = useCallback(async (name: string) => {
    const made = await api?.createProject(name);
    if (!made || isNotesFailure(made)) { if (made) setMessage(made.message); return null; }
    await refresh();
    await openProject(made.name, 'README.md');
    return made.name;
  }, [api, refresh, openProject]);

  /** A folder elsewhere on this computer, chosen in the system's dialog, opened where it is. */
  const openFolder = useCallback(async () => {
    const made = await api?.openFolder?.();
    if (!made || isNotesFailure(made)) { setMessage(made ? made.message : 'Opening folders is not available.'); return null; }
    if (!made.ok) return null;
    await refresh();
    await openProject(made.name);
    return made.name;
  }, [api, refresh, openProject]);

  /** Takes a linked folder off the list; its files stay where they are. */
  const forgetFolder = useCallback(async (name: string) => {
    const gone = await api?.forgetFolder?.(name);
    if (!gone || isNotesFailure(gone)) { if (gone) setMessage(gone.message); return false; }
    const beside = live.current.names.find((n) => n !== name);
    setSets((was) => withoutFolder(was, name));
    if (live.current.project === name) { if (beside) await openProject(beside); else setProject(null); }
    parked.current.delete(name);
    setParkedAt((n) => n + 1);
    await refresh();
    return true;
  }, [api, refresh, openProject]);

  /** Opens a project's folder with this one: `name`, or one chosen in the system's dialog. */
  const addFolder = useCallback(async (name?: string) => {
    const now = live.current.project;
    if (!now) return false;
    let added = name;
    if (!added) {
      const made = await api?.openFolder?.();
      if (!made || isNotesFailure(made)) { setMessage(made ? made.message : 'Opening folders is not available.'); return false; }
      if (!made.ok) return false;
      added = made.name;
      await refresh();
    }
    if (added === now) { setMessage('That folder is the one already open.'); return false; }
    setSets((was) => withFolder(was, now, added));
    return true;
  }, [api, refresh]);
  /** Takes a folder out of the ones open together. It stays in the list of projects, with its tabs for coming back to. */
  const removeFolder = useCallback(async (name: string) => {
    const next = live.current.names.find((n) => n !== name);
    if (live.current.project === name && next) await openProject(next);
    setSets((was) => withoutFolder(was, name));
  }, [openProject]);
  /** Opens a file of any project: this one's as openFile does, another's by going to it. */
  const openIn = useCallback(async (name: string, path: string) => {
    if (name === live.current.project) return openFile(path);
    await openProject(name, path);
    return live.current.project === name && live.current.open?.path === path;
  }, [openFile, openProject]);
  /** The folder to open for one of the folders open together: the one last worked in. */
  const lastWorkedIn = (name: string) => sets.find((x) => x.folders[0] === name)?.at ?? name;

  /** A repository copied from its address into a new project, then opened. */
  const cloneRepo = useCallback(async (url: string, name?: string) => {
    const made = await api?.clone?.(url, name);
    if (!made || isNotesFailure(made)) { setMessage(made ? made.message : 'Cloning is not available.'); return null; }
    await refresh();
    await openProject(made.name);
    return made.name;
  }, [api, refresh, openProject]);

  /** A folder on another machine opened as a project (see code_remote.rs): copied here, its commands run there. */
  const openRemote = useCallback(async (name: string, kind: 'ssh' | 'wsl', target: string, path: string) => {
    const made = await api?.remoteOpen?.(name, kind, target, path);
    if (!made || isNotesFailure(made)) { setMessage(made ? made.message : 'Remote folders are not available.'); return null; }
    await refresh();
    await openProject(made.name);
    return made.name;
  }, [api, refresh, openProject]);
  /** Where the open project lives when it is a remote folder, as a person reads it (`dev@box:/srv/app`). */
  const [remote, setRemote] = useState<string | null>(null);
  useEffect(() => {
    setRemote(null);
    if (!project || !api?.remoteInfo) return undefined;
    let gone = false;
    void api.remoteInfo(project).then((got) => { if (!gone && got && !isNotesFailure(got) && got.remote) setRemote(got.label ?? null); });
    return () => { gone = true; };
  }, [api, project]);
  const [pulling, setPulling] = useState(false);
  /** Copies the remote folder here again, then reads the tree and the open file again. */
  const pullRemote = useCallback(async () => {
    const now = live.current.project;
    if (!now || !api?.remotePull) return false;
    setPulling(true);
    const got = await api.remotePull(now);
    setPulling(false);
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    await reload();
    return true;
  }, [api, reload]);

  const createFile = useCallback(async (path: string) => {
    const now = live.current;
    if (!api || !now.project) return false;
    const made = await api.createFile(now.project, path.trim().replace(/^\/+/, ''));
    if (isNotesFailure(made)) { setMessage(made.message); return false; }
    await loadTree(now.project);
    return openFile(made.path, now.project);
  }, [api, loadTree, openFile]);

  const removeFile = useCallback(async (path: string) => {
    const now = live.current;
    if (!api || !now.project) return;
    const done = await api.removeFile(now.project, path);
    if (isNotesFailure(done)) { setMessage(done.message); return; }
    if (now.open?.path === path) { setOpen(null); setDraft(''); }
    setTabs((list) => list.filter((p) => p !== path));
    stash.current.delete(path);
    restash();
    await loadTree(now.project);
  }, [api, loadTree]);

  const setTestCommand = useCallback(async (command: string) => {
    const now = live.current;
    if (!api || !now.project) return false;
    const done = await api.setTestCommand(now.project, command);
    if (isNotesFailure(done)) { setMessage(done.message); return false; }
    await loadTests(now.project);
    return true;
  }, [api, loadTests]);

  /** Runs the tests; `only` narrows the command to one test (its key and what to add, from a Run button in the margin). */
  const runTests = useCallback(async (only?: { key: string; args: string | null }) => {
    const now = live.current;
    if (!api || !now.project) return;
    const name = now.project;
    const mark = (r: TestResult | null) => (was: ReadonlyMap<string, TestResult>) => {
      if (!only) return was;
      const next = new Map(was);
      if (r) next.set(only.key, r); else next.delete(only.key);
      return next;
    };
    testsOf(name, (was) => ({ ...was, running: true, by: 'person', ran: only?.args ? `${was.command ?? ''}${only.args}` : null, results: mark('running')(was.results) }));
    const result = await api.runTests(name, only?.args ?? undefined);
    if (isNotesFailure(result)) { setMessage(result.message); testsOf(name, (was) => ({ ...was, running: false, results: mark(null)(was.results) })); return; }
    testsOf(name, (was) => {
      const notes = new Map(was.notes);
      if (only) {
        const lines = result.output.split('\n').map((l) => l.trim()).filter(Boolean);
        const why = lines.find((l) => testLineKind(l) === 'fail') ?? lines.at(-1);
        if (!result.passed && why) notes.set(only.key, why.slice(0, 200)); else notes.delete(only.key);
      }
      return { ...was, running: false, last: result, by: 'person', results: mark(result.stopped ? null : result.passed ? 'passed' : 'failed')(was.results), notes };
    });
  }, [api, testsOf]);

  /** Stop on the Tests panel: the run going ends, with all it started; its output says so. */
  const stopTests = useCallback(async () => {
    const now = live.current;
    if (api?.stopTests && now.project) await api.stopTests(now.project).catch(() => null);
  }, [api]);

  const runCommand = useCallback(async (command: string) => {
    const now = live.current;
    if (!api || !now.project || !command.trim()) return;
    runsOf(now.project, (was) => [...was, { command, result: null, by: 'person' as const }].slice(-20));
    const result = await api.runCommand(now.project, command);
    const done = isNotesFailure(result) ? { ok: true as const, passed: false, code: null, output: result.message, seconds: 0, timedOut: false } : result;
    runsOf(now.project!, (was) => { const next = [...was]; const at = next.map((r) => r.result === null && r.command === command).lastIndexOf(true); if (at >= 0) next[at] = { command, result: done, by: 'person' }; return next; });
    await loadTree(now.project);
  }, [api, loadTree, runsOf]);

  const loadProcesses = useCallback(async () => {
    const now = live.current;
    if (!api || !now.project) { setProcesses([]); return; }
    setProcesses(await api.processes(now.project).catch(() => []));
  }, [api]);
  // While something runs, what it prints is read again every second.
  const anyRunning = processes.some((p) => p.running);
  useEffect(() => {
    void loadProcesses();
    const off = api?.onProcesses(() => void loadProcesses());
    const timer = anyRunning ? window.setInterval(() => void loadProcesses(), 1000) : undefined;
    return () => { off?.(); window.clearInterval(timer); };
  }, [api, project, anyRunning, loadProcesses]);
  const startProcess = useCallback(async (command: string) => {
    const now = live.current;
    if (!api || !now.project) return;
    const done = await api.start(now.project, command);
    if (isNotesFailure(done)) setMessage(done.message);
    await loadProcesses();
  }, [api, loadProcesses]);
  const stopProcess = useCallback(async (id: number) => {
    await api?.stopProcess(id);
    await loadProcesses();
  }, [api, loadProcesses]);

  const commit = useCallback(async (message: string, amend = false) => {
    const now = live.current;
    if (!api || !now.project) return false;
    const done = await api.commit(now.project, message, amend);
    if (isNotesFailure(done)) { setMessage(done.message); return false; }
    setMessage('');
    await loadTree(now.project);
    return true;
  }, [api, loadTree]);
  const push = useCallback(async () => {
    const now = live.current;
    if (!api || !now.project) return;
    const done = await api.push(now.project);
    setMessage(isNotesFailure(done) ? done.message : '');
    await loadTree(now.project);
  }, [api, loadTree]);

  /** Close a tab, dropping what was typed in it; the tab beside it opens when it was the one showing. */
  const closeTab = useCallback(async (path: string) => {
    const now = live.current;
    const at = now.tabs.indexOf(path);
    const rest = now.tabs.filter((p) => p !== path);
    stash.current.delete(path);
    restash();
    setTabs(rest);
    if (now.open?.path !== path) return;
    const next = rest[Math.min(at, rest.length - 1)];
    if (next && now.project) {
      // Opening the next one must not keep this tab's draft.
      live.current = { ...now, open: null, tabs: rest };
      await openFile(next, now.project);
    } else { setOpen(null); setDraft(''); }
  }, [openFile]);
  /** Closes a tab of any of the folders open together. */
  const closeTabIn = useCallback(async (name: string, path: string) => {
    if (name === live.current.project) { await closeTab(path); return; }
    const left = parked.current.get(name);
    if (!left) return;
    const at = left.tabs.indexOf(path);
    left.tabs = left.tabs.filter((t) => t !== path);
    left.typed.delete(path);
    if (left.open === path) left.open = left.tabs[Math.min(at, left.tabs.length - 1)] ?? null;
    setParkedAt((n) => n + 1);
  }, [closeTab]);
  /** Whether a file has typing not saved yet, in the tab showing or one behind it. */
  const unsaved = useCallback((path: string) => stashed.has(path) || (open?.path === path && open.text !== null && draft !== open.text), [stashed, open, draft]);

  // Recent files that are still in the project, so a deleted one is not offered.
  const recent = (project ? recentByProject[project] ?? [] : []).filter((p) => entries.some((e) => !e.folder && e.path === p));

  const unsavedIn = (name: string, path: string) => (name === project ? unsaved(path) : parked.current.get(name)?.typed.has(path) === true);
  const folders = useMemo((): CodeFolder[] => names.map((name) => {
    const left = parked.current.get(name);
    return { name, ...(trees.get(name) ?? NO_TREE), tabs: name === project ? tabs : left?.tabs ?? [], expanded: name === project ? expanded : left?.expanded ?? new Set() };
  }), [names, project, trees, tabs, expanded, parkedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = useCallback((folder: string) => setExpanded((was) => { const next = new Set(was); if (next.has(folder)) next.delete(folder); else next.add(folder); return next; }), []);
  const toggleIn = useCallback((name: string, folder: string) => {
    if (name === live.current.project) { toggle(folder); return; }
    const left = parked.current.get(name) ?? { open: null, tabs: [], expanded: new Set<string>(), typed: new Map(), tests: NO_TESTS, runs: [] };
    const next = new Set(left.expanded);
    if (next.has(folder)) next.delete(folder); else next.add(folder);
    parked.current.set(name, { ...left, expanded: next });
    setParkedAt((n) => n + 1);
  }, []);


  return {
    available: api !== undefined, projects, project, recent, entries, open, draft, setDraft, dirty, tabs, closeTab, unsaved, message, setMessage, clash: open && clash === open.path ? clash : null, settleClash, expanded, toggle, tests,
    git, commit, push, consoleRuns, runCommand, processes, startProcess, stopProcess, refresh, refreshGit, openProject, clear, openFile, save, write, reload, createProject, openFolder, forgetFolder, cloneRepo, createFile, removeFile, setTestCommand, runTests, stopTests,
    folders, addFolder, removeFolder, openIn, closeTabIn, unsavedIn, toggleIn, lastWorkedIn,
    openRemote, remote, pullRemote, pulling, style,
    lost: lost && { ...lost, typed: typedIn(lost.name).length > 0 }, isLost, findLost, copyLost, beside,
  };
}
export type CodeState = ReturnType<typeof useCode>;
