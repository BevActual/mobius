import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotesFailure, type CodeDebugEvent, type CodeDebugScope, type CodeDebugStep, type CodeDebugStop, type CodeDebugVariable } from '@mobius/shared';
import type { CodeState } from './useCode';

/**
 * Code's debugger: breakpoints set in the editor's gutter, a session of the project's own debugger on this computer
 * (crates/mobius-host/src/code_debug.rs), and where the program stopped with what it holds there. Lines here are from
 * 0, as the editor counts them; the host's are from 1.
 */

/** Breakpoints by file, each file's lines from 0 in order. */
export type Breakpoints = ReadonlyMap<string, readonly number[]>;

/** The lines with `line` set or taken away. */
export function toggled(lines: readonly number[], line: number): number[] {
  return lines.includes(line) ? lines.filter((l) => l !== line) : [...lines, line].sort((a, b) => a - b);
}

/** Breakpoints as the host takes them: `{ path: [line from 1] }`, files without any left out. */
export function forHost(breakpoints: Breakpoints): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const [path, lines] of breakpoints) if (lines.length > 0) out[path] = lines.map((l) => l + 1);
  return out;
}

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

function loadBreakpoints(project: string | null): Breakpoints {
  if (!project) return new Map();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY(project)) ?? '{}') as Record<string, number[]>;
    return new Map(Object.entries(saved).filter(([, l]) => Array.isArray(l) && l.length > 0));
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
  breakpoints: Breakpoints;
  toggle: (path: string, line: number) => void;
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
  start: (path: string) => Promise<void>;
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
  const project = code.project;
  const [breakpoints, setBreakpoints] = useState<Breakpoints>(() => loadBreakpoints(project));
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [stop, setStop] = useState<CodeDebugStop | null>(null);
  const [frame, setFrame] = useState(0);
  const [scopes, setScopes] = useState<CodeDebugScope[]>([]);
  const [lines, setLines] = useState<ConsoleLine[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [stops, setStops] = useState(0);
  const projectRef = useRef(project);
  projectRef.current = project;

  useEffect(() => {
    setBreakpoints(loadBreakpoints(project));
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

  const toggle = useCallback((path: string, line: number) => {
    if (!project) return;
    setBreakpoints((all) => {
      const next = new Map(all);
      const now = toggled(all.get(path) ?? [], line);
      if (now.length > 0) next.set(path, now); else next.delete(path);
      saveBreakpoints(project, next);
      // A running program takes the file's breakpoints at once.
      void api?.debugBreakpoints?.(project, path, now.map((l) => l + 1)).catch(() => {});
      return next;
    });
  }, [project, api]);

  const start = async (path: string) => {
    if (!project || !api?.debugStart || starting) return;
    if (code.dirty && code.open?.path === path && !(await code.save())) return;
    setStarting(true); setMessage(null); setLines([]); setStop(null);
    const r = await api.debugStart(project, path, forHost(breakpoints)).catch(() => null);
    setStarting(false);
    if (!r || isNotesFailure(r)) { setMessage(r?.message ?? 'The debugger would not start.'); return; }
    setRunning(true);
  };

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

  return { available, breakpoints, toggle, running, starting, stop, frame, selectFrame, scopes, console: lines, message, start, step, end, expand, evaluate, stops };
}

/** Whether a file's program can be debugged here: JavaScript and TypeScript (with Node), Python, Rust, C and C++. */
export function canDebug(path: string): boolean {
  return /\.(js|mjs|cjs|ts|mts|cts|py|rs|c|h|cc|cpp|cxx|hpp)$/i.test(path);
}
