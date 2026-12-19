import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseEditorConfig, styleFor, tidyForSave, type EditorConfig } from './code-editorconfig';
import { isNotesFailure, type CodeEntry, type CodeFile, type CodeGit, type CodeProcess, type CodeTestRun } from '@mobius/shared';
import { parentsOf, testLineKind } from './code-view';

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

/** The Code app's state: projects, the open project's files, the open file as typed, and its tests. */
export function useCode(active = true) {
  const api = window.mobius.code;
  const [projects, setProjects] = useState<{ name: string; folder?: string }[]>([]);
  const [project, setProject] = useState<string | null>(null);
  const [entries, setEntries] = useState<CodeEntry[]>([]);
  const [open, setOpen] = useState<CodeFile | null>(null);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');
  /** The open file changed on disk while something was typed here: theirs, or mine over it, is the person's choice. */
  const [clash, setClash] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [tests, setTests] = useState<CodeTests>(NO_TESTS);
  const [git, setGit] = useState<CodeGit>({ repo: false });
  const [processes, setProcesses] = useState<CodeProcess[]>([]);
  /** Commands run in this project, newest last: the person's from the console, and Mobius's when allowed. */
  const [consoleRuns, setConsoleRuns] = useState<{ command: string; result: CodeTestRun | null; by: 'person' | 'assistant' }[]>([]);
  /** The files open as tabs, in order; the open one is among them. */
  const [tabs, setTabs] = useState<string[]>([]);
  const [recentByProject, setRecentByProject] = useState<Record<string, string[]>>(recentFiles);
  const noteRecent = (name: string, path: string) => setRecentByProject((was) => {
    const next = { ...was, [name]: [path, ...(was[name] ?? []).filter((p) => p !== path)].slice(0, RECENT_MAX) };
    try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* Not kept. */ }
    return next;
  });
  /** What was typed in a tab that is not showing and not saved yet, with the version of the file it was typed over. */
  const stash = useRef(new Map<string, { draft: string; base: number }>());
  const [stashed, setStashed] = useState<ReadonlySet<string>>(new Set());
  const live = useRef({ project, open, draft, tabs });
  live.current = { project, open, draft, tabs };
  const restash = () => setStashed(new Set(stash.current.keys()));
  const dirty = open !== null && open.text !== null && draft !== open.text;

  const refresh = useCallback(async () => {
    const list = await api?.projects();
    const ok = list && !isNotesFailure(list) ? list : [];
    setProjects(ok);
    return ok;
  }, [api]);

  // Reads overlap (a change from the agent, a commit, a save each read again); only the newest one is shown, so an
  // older answer arriving late cannot put back what was there before, such as changes that were just committed.
  const treeRead = useRef(0);
  const fileRead = useRef(0);
  const loadTree = useCallback(async (name: string) => {
    const read = ++treeRead.current;
    const [tree, state] = await Promise.all([api?.tree(name), api?.git(name)]);
    if (read !== treeRead.current) return;
    if (tree && !isNotesFailure(tree)) setEntries(tree.entries);
    setGit(state && !isNotesFailure(state) ? state : { repo: false });
  }, [api]);

  /** Reads the open project's files and git state again (after Fetch, say), leaving the open file and what is typed. */
  const refreshGit = useCallback(async () => { const name = live.current.project; if (name) await loadTree(name); }, [loadTree]);

  const loadTests = useCallback(async (name: string) => {
    const t = await api?.testCommand(name);
    setTests((was) => (t && !isNotesFailure(t) ? { ...NO_TESTS, last: was.last, ran: null, results: was.results, notes: was.notes, command: t.command, suggested: t.suggested } : NO_TESTS));
  }, [api]);

  const openFile = useCallback(async (path: string, name = live.current.project) => {
    if (!api || !name) return false;
    const read = ++fileRead.current;
    const got = await api.read(name, path);
    // A newer open (another file, or this one read again) has taken over.
    if (read !== fileRead.current) return true;
    const was = live.current;
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    // Moving to another tab keeps what was typed in this one, unsaved, for coming back to.
    if (was.open && was.open.path !== path && was.project === name && was.open.text !== null && was.draft !== was.open.text) stash.current.set(was.open.path, { draft: was.draft, base: was.open.modified });
    const kept = stash.current.get(path);
    stash.current.delete(path);
    restash();
    setOpen(got);
    setDraft(kept && kept.base === got.modified && got.text !== null ? kept.draft : got.text ?? '');
    setTabs((list) => {
      if (list.includes(path)) return list;
      const at = was.open ? list.indexOf(was.open.path) : -1;
      return at < 0 ? [...list, path] : [...list.slice(0, at + 1), path, ...list.slice(at + 1)];
    });
    setMessage('');
    setExpanded((was) => new Set([...was, ...parentsOf(path)]));
    keep({ project: name, path });
    noteRecent(name, path);
    return true;
  }, [api]);

  const openProject = useCallback(async (name: string, path: string | null = null) => {
    setProject(name);
    setOpen(null);
    setDraft('');
    setTabs([]);
    stash.current.clear();
    restash();
    setTests(NO_TESTS);
    setConsoleRuns([]);
    setExpanded(new Set());
    keep({ project: name, path });
    await Promise.all([loadTree(name), loadTests(name)]);
    if (path) await openFile(path, name);
  }, [loadTree, loadTests, openFile]);

  useEffect(() => {
    // Nothing is read until the app is first opened (Abilities: apps load when they are used).
    if (!active) return undefined;
    void refresh().then((list) => {
      if (live.current.project) return;
      const last = remembered();
      const found = last && list.find((p) => p.name === last.project);
      if (found && last) void openProject(last.project, last.path);
      else if (list[0]) void openProject(list[0].name);
    });
    const offChanged = api?.onChanged((change) => {
      void refresh();
      const now = live.current;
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
      if (event.project !== live.current.project) return;
      setTests((was) => ({ ...was, running: event.running, last: event.result ?? was.last, ran: event.result ? event.ran ?? null : was.ran, by: event.by, command: event.command ?? was.command }));
    });
    const offConsole = api?.onConsole((event) => {
      if (event.project !== live.current.project || event.by === 'person') return;
      setConsoleRuns((was) => [...was, { command: event.command, result: event.result, by: event.by }].slice(-20));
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

  const save = useCallback(async (text?: string) => {
    const now = live.current;
    if (!api || !now.project || !now.open || now.open.text === null) return false;
    // As the project's .editorconfig asks: trailing spaces trimmed, the last newline added or taken off.
    const given = text ?? now.draft;
    const draft = tidyForSave(given, styleFor(configsRef.current, now.open.path));
    if (draft !== given) setDraft(draft);
    const done = await api.save(now.project, now.open.path, draft, now.open.modified);
    if (isNotesFailure(done)) {
      if (done.conflict) setClash(now.open.path);
      setMessage(done.conflict ? 'This file changed on disk since you opened it.' : done.message);
      return false;
    }
    setOpen({ ...now.open, text: draft, modified: done.modified });
    setMessage('');
    setClash(null);
    return true;
  }, [api]);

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
    setOpen({ ...now.open, text: draft, modified: done.modified });
    setClash(null);
    setMessage('');
    return true;
  }, [api, openFile]);

  /** Writes the text as the file, as when one change of the agent's is put back. */
  const write = useCallback(async (text: string) => {
    const now = live.current;
    if (!api || !now.project || !now.open) return false;
    const done = await api.save(now.project, now.open.path, text, now.open.modified);
    if (isNotesFailure(done)) { setMessage(done.message); return false; }
    setOpen({ ...now.open, text, modified: done.modified });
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
    if (live.current.project === name) setProject(null);
    await refresh();
    return true;
  }, [api, refresh]);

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
    const mark = (r: TestResult | null) => (was: ReadonlyMap<string, TestResult>) => {
      if (!only) return was;
      const next = new Map(was);
      if (r) next.set(only.key, r); else next.delete(only.key);
      return next;
    };
    setTests((was) => ({ ...was, running: true, by: 'person', ran: only?.args ? `${was.command ?? ''}${only.args}` : null, results: mark('running')(was.results) }));
    const result = await api.runTests(now.project, only?.args ?? undefined);
    if (isNotesFailure(result)) { setMessage(result.message); setTests((was) => ({ ...was, running: false, results: mark(null)(was.results) })); return; }
    setTests((was) => {
      const notes = new Map(was.notes);
      if (only) {
        const lines = result.output.split('\n').map((l) => l.trim()).filter(Boolean);
        const why = lines.find((l) => testLineKind(l) === 'fail') ?? lines.at(-1);
        if (!result.passed && why) notes.set(only.key, why.slice(0, 200)); else notes.delete(only.key);
      }
      return { ...was, running: false, last: result, by: 'person', results: mark(result.stopped ? null : result.passed ? 'passed' : 'failed')(was.results), notes };
    });
  }, [api]);

  /** Stop on the Tests panel: the run going ends, with all it started; its output says so. */
  const stopTests = useCallback(async () => {
    const now = live.current;
    if (api?.stopTests && now.project) await api.stopTests(now.project).catch(() => null);
  }, [api]);

  const runCommand = useCallback(async (command: string) => {
    const now = live.current;
    if (!api || !now.project || !command.trim()) return;
    setConsoleRuns((was) => [...was, { command, result: null, by: 'person' as const }].slice(-20));
    const result = await api.runCommand(now.project, command);
    const done = isNotesFailure(result) ? { ok: true as const, passed: false, code: null, output: result.message, seconds: 0, timedOut: false } : result;
    setConsoleRuns((was) => { const next = [...was]; const at = next.map((r) => r.result === null && r.command === command).lastIndexOf(true); if (at >= 0) next[at] = { command, result: done, by: 'person' }; return next; });
    await loadTree(now.project);
  }, [api, loadTree]);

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
  /** Whether a file has typing not saved yet, in the tab showing or one behind it. */
  const unsaved = useCallback((path: string) => stashed.has(path) || (open?.path === path && open.text !== null && draft !== open.text), [stashed, open, draft]);

  // Recent files that are still in the project, so a deleted one is not offered.
  const recent = (project ? recentByProject[project] ?? [] : []).filter((p) => entries.some((e) => !e.folder && e.path === p));

  const toggle = useCallback((folder: string) => setExpanded((was) => { const next = new Set(was); if (next.has(folder)) next.delete(folder); else next.add(folder); return next; }), []);

  return {
    available: api !== undefined, projects, project, recent, entries, open, draft, setDraft, dirty, tabs, closeTab, unsaved, message, setMessage, clash: open && clash === open.path ? clash : null, settleClash, expanded, toggle, tests,
    git, commit, push, consoleRuns, runCommand, processes, startProcess, stopProcess, refresh, refreshGit, openProject, openFile, save, write, reload, createProject, openFolder, forgetFolder, cloneRepo, createFile, removeFile, setTestCommand, runTests, stopTests,
    openRemote, remote, pullRemote, pulling, style,
  };
}
export type CodeState = ReturnType<typeof useCode>;
