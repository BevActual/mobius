import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotesFailure, type CodeBreakpoint, type CodeBreakpointSet, type CodeDebugErrors, type CodeDebugEvent, type CodeDebugScope, type CodeDebugStep, type CodeDebugStop, type CodeDebugVariable } from '@mobius/shared';
import type { CodeState } from './useCode';

/**
 * Code's debugger: breakpoints set in the editor's gutter, a session of the project's own debugger on this computer
 * (crates/mobius-host/src/apps/code/code_debug.rs), and where the program stopped with what it holds there. Lines here are from
 * 0, as the editor counts them; the host's are from 1.
 */

/** A breakpoint: its line from 0; with a `condition` it stops only when that holds, with a `log` it prints and goes on. */
export type Breakpoint = CodeBreakpoint;
/** Breakpoints by file, each file's in the order of their lines. */
export type Breakpoints = ReadonlyMap<string, readonly Breakpoint[]>;

/** The breakpoints with the one at `line` set or taken away. */
export function toggled(list: readonly Breakpoint[], line: number): Breakpoint[] {
  return list.some((b) => b.line === line) ? list.filter((b) => b.line !== line) : [...list, { line }].sort((a, b) => a.line - b.line);
}

/** The breakpoints with the one at `line` given a condition and a message (empty ones taken off), set if it was not. */
export function described(list: readonly Breakpoint[], line: number, condition: string, log: string): Breakpoint[] {
  const b: Breakpoint = { line, ...(condition.trim() ? { condition: condition.trim() } : {}), ...(log.trim() ? { log: log.trim() } : {}) };
  return [...list.filter((x) => x.line !== line), b].sort((x, y) => x.line - y.line);
}

const fromOne = (list: readonly Breakpoint[]): CodeBreakpoint[] => list.map((b) => ({ ...b, line: b.line + 1 }));

/** Breakpoints as the host takes them: lines from 1, files without any left out. */
export function forHost(breakpoints: Breakpoints): Record<string, CodeBreakpoint[]> {
  const out: Record<string, CodeBreakpoint[]> = {};
  for (const [path, list] of breakpoints) if (list.length > 0) out[path] = fromOne(list);
  return out;
}

/** A saved way to run: a file's program with its arguments, environment and folder, or a program already running to
 * attach to (Node or Python by its debugger's port, a built program by its process id). */
export interface RunSetup {
  id: string;
  name: string;
  kind: 'launch' | 'node' | 'python' | 'program';
  file: string;
  args: string;
  /** A name and value on each line: `MODE=test`. */
  env: string;
  cwd: string;
  /** The port, or the process id (never kept: it is another program's the next time). */
  number: number | null;
}

/** The environment typed as `NAME=value` lines; blank lines and `#` comments are left out. Null when a line has no name. */
export function envOf(text: string): Record<string, string> | null {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const at = line.indexOf('=');
    const name = at < 0 ? '' : line.slice(0, at).trim();
    if (!name) return null;
    out[name] = line.slice(at + 1).trim();
  }
  return out;
}

/** What a project keeps for its debugger, besides its breakpoints. */
export interface Kept { watches: string[]; setups: RunSetup[]; /** The setup Start uses; null is the open file. */ chosen: string | null; errors: CodeDebugErrors }
const NOTHING_KEPT: Kept = { watches: [], setups: [], chosen: null, errors: 'uncaught' };
const KEPT_KEY = (project: string) => `mobius.code.debug.${project}`;

/** What was kept, read back; anything that does not read as it should is left out. */
export function readKept(text: string | null): Kept {
  try {
    const v = JSON.parse(text ?? '{}') as Partial<Kept>;
    const setups = (Array.isArray(v.setups) ? v.setups : []).filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string' && ['launch', 'node', 'python', 'program'].includes(s.kind));
    return {
      watches: (Array.isArray(v.watches) ? v.watches : []).filter((w) => typeof w === 'string'),
      setups,
      chosen: setups.some((s) => s.id === v.chosen) ? v.chosen! : null,
      errors: v.errors === 'none' || v.errors === 'all' ? v.errors : 'uncaught',
    };
  } catch {
    return NOTHING_KEPT;
  }
}
const loadKept = (project: string | null): Kept => { try { return project ? readKept(localStorage.getItem(KEPT_KEY(project))) : NOTHING_KEPT; } catch { return NOTHING_KEPT; } };
function saveKept(project: string, kept: Kept) {
  try {
    localStorage.setItem(KEPT_KEY(project), JSON.stringify({ ...kept, setups: kept.setups.map((s) => (s.kind === 'program' ? { ...s, number: null } : s)) }));
  } catch {
    /* kept for this window only */
  }
}

/** A watched expression and what it is where the program stopped; `value` is null while it runs. */
export interface Watch { expression: string; value: string | null; ref: number; failed: boolean }

/** The line (from 0) the stopped program is at in `path`, for the frame being looked at. */
export function stoppedLine(stop: CodeDebugStop | null, frame: number, path: string | undefined): number | null {
  const f = stop?.frames[frame];
  return f && path && f.path === path ? f.line - 1 : null;
}

/** Why the program stopped, in words. */
export function stopReason(stop: CodeDebugStop): string {
  const where = stop.frames[0];
  const at = where ? ` in ${where.name}${where.path ? `, ${where.path.split('/').pop()} line ${where.line}` : ''}` : '';
  const why = stop.reason === 'breakpoint' ? 'Stopped at a breakpoint' : stop.reason === 'step' ? 'Stepped' : stop.reason === 'exception' ? `Stopped on an error${stop.description ? `: ${stop.description}` : ''}` : stop.reason === 'entry' ? 'Stopped at the start' : 'Paused';
  return `${why}${at}`;
}

/** A Debug console line: what the program printed, or a question asked of it and its answer. */
export interface ConsoleLine { kind: 'out' | 'err' | 'ask' | 'answer' | 'note'; text: string }
const MAX_CONSOLE = 2000;

/** The console with `text` added: printed text joins the last line until it ends. */
export function addOutput(lines: readonly ConsoleLine[], kind: ConsoleLine['kind'], text: string): ConsoleLine[] {
  const next = [...lines];
  const last = next.at(-1);
  if (last && last.kind === kind && (kind === 'out' || kind === 'err') && !last.text.endsWith('\n')) next[next.length - 1] = { kind, text: last.text + text };
  else next.push({ kind, text });
  return next.slice(-MAX_CONSOLE);
}

const KEY = (project: string) => `mobius.code.breakpoints.${project}`;

/** Saved breakpoints; those from before conditions were plain line numbers. */
export function readBreakpoints(text: string | null): Breakpoints {
  const saved = JSON.parse(text ?? '{}') as Record<string, (number | Breakpoint)[]>;
  return new Map(Object.entries(saved).filter(([, l]) => Array.isArray(l) && l.length > 0).map(([path, l]) => [path, l.map((b) => (typeof b === 'number' ? { line: b } : b))]));
}

function loadBreakpoints(project: string | null): Breakpoints {
  if (!project) return new Map();
  try {
    return readBreakpoints(localStorage.getItem(KEY(project)));
  } catch {
    return new Map();
  }
}

function saveBreakpoints(project: string, breakpoints: Breakpoints) {
  try {
    localStorage.setItem(KEY(project), JSON.stringify(Object.fromEntries(breakpoints)));
  } catch {
    /* kept for this window only */
  }
}

export interface DebugState {
  available: boolean;
  /** The project being debugged; while a program runs, its own, whichever folder's file is shown. */
  project: string | null;
  breakpoints: Breakpoints;
  toggle: (path: string, line: number) => void;
  /** Gives the breakpoint at a line a condition and a message to print, setting it if need be. */
  describe: (path: string, line: number, condition: string, log: string) => void;
  /** The breakpoint whose condition and message are being typed. */
  editing: { path: string; line: number } | null;
  edit: (at: { path: string; line: number } | null) => void;
  errors: CodeDebugErrors;
  setErrors: (errors: CodeDebugErrors) => void;
  watches: readonly Watch[];
  watch: (expression: string) => void;
  unwatch: (expression: string) => void;
  setups: readonly RunSetup[];
  /** The setup Start uses; null for the open file. */
  chosen: RunSetup | null;
  choose: (id: string | null) => void;
  /** Adds a setup, or changes the one with its id; it becomes the chosen one. */
  saveSetup: (setup: RunSetup) => void;
  removeSetup: (id: string) => void;
  /** A session runs (stopped or not). */
  running: boolean;
  starting: boolean;
  /** Where the program stopped; null while it runs. */
  stop: CodeDebugStop | null;
  /** The frame being looked at, by its place in the stack. */
  frame: number;
  selectFrame: (index: number) => void;
  /** The scopes of the frame being looked at. */
  scopes: CodeDebugScope[];
  console: ConsoleLine[];
  message: string | null;
  /** Starts the chosen setup, or else the program of the file at `path`. */
  start: (path: string | null) => Promise<void>;
  step: (step: CodeDebugStep) => void;
  end: () => void;
  expand: (ref: number) => Promise<CodeDebugVariable[]>;
  evaluate: (expression: string) => Promise<void>;
  /** Asked for each time the program stops, to bring the place it stopped into view. */
  stops: number;
}

export function useDebugger(code: CodeState): DebugState {
  const api = window.mobius.code;
  const available = Boolean(api?.debugStart);
  const [running, setRunning] = useState(false);
  // While a program runs, the debugger stays with its folder, though a file of another folder open with it is shown.
  const held = useRef<string | null>(code.project);
  if (!running || !held.current || !code.folders.some((f) => f.name === held.current)) held.current = code.project;
  const project = held.current;
  const [breakpoints, setBreakpoints] = useState<Breakpoints>(() => loadBreakpoints(project));
  const [starting, setStarting] = useState(false);
  const [stop, setStop] = useState<CodeDebugStop | null>(null);
  const [frame, setFrame] = useState(0);
  const [scopes, setScopes] = useState<CodeDebugScope[]>([]);
  const [lines, setLines] = useState<ConsoleLine[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [stops, setStops] = useState(0);
  const [editing, edit] = useState<{ path: string; line: number } | null>(null);
  const [kept, setKept] = useState<Kept>(() => loadKept(project));
  const [watched, setWatched] = useState<ReadonlyMap<string, Watch>>(new Map());
  const projectRef = useRef(project);
  projectRef.current = project;
  const breakpointsRef = useRef(breakpoints);
  breakpointsRef.current = breakpoints;
  const keep = (next: Partial<Kept>) => { const all = { ...kept, ...next }; setKept(all); if (project) saveKept(project, all); };

  useEffect(() => {
    setBreakpoints(loadBreakpoints(project));
    setKept(loadKept(project)); setWatched(new Map()); edit(null);
    setRunning(false); setStop(null); setScopes([]); setLines([]); setMessage(null);
    if (!project || !api?.debugState) return undefined;
    let on = true;
    // A session started before this window (or before the project was opened again) is picked up where it is.
    void api.debugState(project).then((s) => {
      if (!on || !s.running) return;
      setRunning(true);
      if (s.stopped) { setStop(s.stopped); setFrame(0); setScopes(s.stopped.scopes); }
    }).catch(() => {});
    return () => { on = false; };
  }, [project]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!api?.onDebug) return undefined;
    return api.onDebug((e: CodeDebugEvent) => {
      if (e.project !== projectRef.current) return;
      switch (e.kind) {
        case 'started': setRunning(true); setLines((l) => addOutput(l, 'note', `Debugging ${e.file} with ${e.adapter}\n`)); break;
        case 'stopped': setStop(e); setFrame(0); setScopes(e.scopes); setStops((n) => n + 1); break;
        case 'continued': setStop(null); setScopes([]); break;
        case 'output': setLines((l) => addOutput(l, e.category === 'stderr' ? 'err' : 'out', e.text)); break;
        case 'breakpoint': break;
        case 'ended':
          setRunning(false); setStop(null); setScopes([]);
          setLines((l) => addOutput(l, 'note', e.exitCode === null ? 'Stopped debugging\n' : `The program ended with code ${e.exitCode}\n`));
          break;
      }
    });
  }, [api]);

  /** Says why a breakpoint could not be set as asked, if one could not. */
  const sayProblem = (set: Record<string, CodeBreakpointSet[]> | undefined) => {
    for (const [path, list] of Object.entries(set ?? {})) {
      const bad = list.find((b) => b.problem);
      if (bad) { setMessage(`${path.split('/').pop()} line ${bad.line}: ${bad.problem}`); return; }
    }
  };

  const change = useCallback((path: string, to: (list: readonly Breakpoint[]) => Breakpoint[]) => {
    if (!project) return;
    const next = new Map(breakpointsRef.current);
    const now = to(next.get(path) ?? []);
    if (now.length > 0) next.set(path, now); else next.delete(path);
    breakpointsRef.current = next;
    setBreakpoints(next);
    saveBreakpoints(project, next);
    // A running program takes the file's breakpoints at once.
    void api?.debugBreakpoints?.(project, path, fromOne(now)).then((r) => {
      if (isNotesFailure(r)) setMessage(r.message);
      else if (r.breakpoints) { setMessage(null); sayProblem({ [path]: r.breakpoints }); }
    }).catch(() => {});
  }, [project, api]);
  const toggle = useCallback((path: string, line: number) => {
    change(path, (list) => toggled(list, line));
    edit((e) => (e && e.path === path && e.line === line ? null : e));
  }, [change]);
  const describe = useCallback((path: string, line: number, condition: string, log: string) => change(path, (list) => described(list, line, condition, log)), [change]);

  const chosen = kept.setups.find((s) => s.id === kept.chosen) ?? null;
  const start = async (path: string | null) => {
    if (!project || !api?.debugStart || starting) return;
    const file = chosen ? chosen.file : path;
    const attaching = chosen && chosen.kind !== 'launch' ? chosen : null;
    if (!attaching && !file) return;
    if (attaching && attaching.number === null) { setMessage(`Edit ${attaching.name} to say which ${attaching.kind === 'program' ? 'process' : 'port'} first.`); return; }
    const env = chosen ? envOf(chosen.env) : {};
    if (!env) { setMessage(`The environment of ${chosen!.name} needs NAME=value on each line.`); return; }
    if (code.dirty && !(await code.save())) return;
    setStarting(true); setMessage(null); setLines([]); setStop(null);
    const spots = forHost(breakpointsRef.current);
    const r = await (attaching
      ? api.debugAttach?.(project, attaching.kind as 'node' | 'python' | 'program', attaching.number!, spots, kept.errors)
      : api.debugStart(project, file!, spots, { errors: kept.errors, ...(chosen ? { args: chosen.args, cwd: chosen.cwd, env } : {}) }))?.catch(() => null);
    setStarting(false);
    if (!r || isNotesFailure(r)) { setMessage(r?.message ?? 'The debugger would not start.'); return; }
    setRunning(true);
    sayProblem(r.breakpoints);
  };

  const setErrors = (errors: CodeDebugErrors) => {
    keep({ errors });
    if (project && running) void api?.debugErrors?.(project, errors).then((r) => { if (isNotesFailure(r)) setMessage(r.message); }).catch(() => {});
  };
  const watch = (expression: string) => { const e = expression.trim(); if (e && !kept.watches.includes(e)) keep({ watches: [...kept.watches, e] }); };
  const unwatch = (expression: string) => keep({ watches: kept.watches.filter((w) => w !== expression) });
  const choose = (id: string | null) => { setMessage(null); keep({ chosen: id }); };
  const saveSetup = (setup: RunSetup) => {
    setMessage(null);
    keep({ setups: kept.setups.some((s) => s.id === setup.id) ? kept.setups.map((s) => (s.id === setup.id ? setup : s)) : [...kept.setups, setup], chosen: setup.id });
  };
  const removeSetup = (id: string) => keep({ setups: kept.setups.filter((s) => s.id !== id), chosen: kept.chosen === id ? null : kept.chosen });

  // Each watched expression is asked of the frame being looked at, every time the program stops or the list changes.
  const stoppedFrame = stop?.frames[frame]?.id;
  useEffect(() => {
    setWatched(new Map());
    if (!project || !stop || !api?.debugEvaluate) return undefined;
    let on = true;
    void (async () => {
      for (const expression of kept.watches) {
        const r = await api.debugEvaluate!(project, expression, stoppedFrame).catch(() => null);
        if (!on) return;
        const now: Watch = !r || isNotesFailure(r) ? { expression, value: r?.message ?? 'No answer', ref: 0, failed: true } : { expression, value: r.value, ref: r.ref, failed: false };
        setWatched((all) => new Map(all).set(expression, now));
      }
    })();
    return () => { on = false; };
  }, [project, api, stop, stoppedFrame, kept.watches]);
  const watches = kept.watches.map((expression): Watch => watched.get(expression) ?? { expression, value: null, ref: 0, failed: false });

  const step = (kind: CodeDebugStep) => {
    if (!project || !api?.debugStep) return;
    void api.debugStep(project, kind).then((r) => { if (isNotesFailure(r)) setMessage(r.message); }).catch(() => {});
  };

  const end = () => {
    if (!project) return;
    void api?.debugStop?.(project).catch(() => {});
    setRunning(false); setStop(null); setScopes([]);
  };

  const selectFrame = (index: number) => {
    const f = stop?.frames[index];
    if (!project || !f || !api?.debugFrame) return;
    setFrame(index);
    if (index === 0) { setScopes(stop.scopes); return; }
    void api.debugFrame(project, f.id).then((r) => { if (!isNotesFailure(r)) setScopes(r.scopes); }).catch(() => {});
  };

  const expand = async (ref: number): Promise<CodeDebugVariable[]> => {
    if (!project || !api?.debugVariables) return [];
    const r = await api.debugVariables(project, ref).catch(() => null);
    return r && !isNotesFailure(r) ? r.variables : [];
  };

  const evaluate = async (expression: string) => {
    if (!project || !api?.debugEvaluate || !expression.trim()) return;
    setLines((l) => addOutput(l, 'ask', expression));
    const f = stop?.frames[frame];
    const r = await api.debugEvaluate(project, expression, f?.id).catch(() => null);
    setLines((l) => addOutput(l, r && !isNotesFailure(r) ? 'answer' : 'err', r ? (isNotesFailure(r) ? r.message : r.value) : 'No answer'));
  };

  return { available, project, breakpoints, toggle, describe, editing, edit, errors: kept.errors, setErrors, watches, watch, unwatch, setups: kept.setups, chosen, choose, saveSetup, removeSetup, running, starting, stop, frame, selectFrame, scopes, console: lines, message, start, step, end, expand, evaluate, stops };
}

/** Whether a file's program can be debugged here: JavaScript and TypeScript (with Node), Python, Rust, C and C++. */
export function canDebug(path: string): boolean {
  return /\.(js|mjs|cjs|ts|mts|cts|py|rs|c|h|cc|cpp|cxx|hpp)$/i.test(path);
}
