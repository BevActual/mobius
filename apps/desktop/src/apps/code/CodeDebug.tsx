import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { CodeDebugErrors, CodeDebugScope, CodeDebugVariable } from '@mobius/shared';
import { canDebug, envOf, stopReason, type Breakpoint, type DebugState, type RunSetup, type Watch } from './code-debug';
import type { CodeState } from './useCode';
import { Button, Select } from '../../ui';

/** Code's debugger as it is seen: the bar of steps, the Debug panel (left) and the Debug console (bottom). */

const Glyph = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;

/** While a program is debugged: Continue (or Pause), Step over, Step into, Step out and Stop, with VS Code's keys. */
export function DebugBar({ debug }: { debug: DebugState }) {
  const stopped = debug.stop !== null;
  return (
    <span className="code-debug-bar" role="toolbar" aria-label="Debugging">
      {stopped
        ? <button type="button" className="code-debug-tool" title="Continue (F5)" aria-label="Continue" onClick={() => debug.step('continue')}><Glyph d="M6 4.5v11l9-5.5z" /></button>
        : <button type="button" className="code-debug-tool" title="Pause" aria-label="Pause" onClick={() => debug.step('pause')}><Glyph d="M7 5v10M13 5v10" /></button>}
      <button type="button" className="code-debug-tool" disabled={!stopped} title="Step over (F10)" aria-label="Step over" onClick={() => debug.step('next')}><Glyph d="M3.5 10a6.5 6.5 0 0 1 13 0m0 0-2.5-2.5M16.5 10 14 12.5M10 15.5v.01" /></button>
      <button type="button" className="code-debug-tool" disabled={!stopped} title="Step into (F11)" aria-label="Step into" onClick={() => debug.step('stepIn')}><Glyph d="M10 3v9m0 0-3-3m3 3 3-3M10 16v.01" /></button>
      <button type="button" className="code-debug-tool" disabled={!stopped} title="Step out (Shift+F11)" aria-label="Step out" onClick={() => debug.step('stepOut')}><Glyph d="M10 12V3m0 0L7 6m3-3 3 3M10 16v.01" /></button>
      <button type="button" className="code-debug-tool code-debug-stop" title="Stop debugging (Shift+F5)" aria-label="Stop debugging" onClick={debug.end}><Glyph d="M5.5 5.5h9v9h-9z" /></button>
    </span>
  );
}

/** A variable of the stopped program; one that holds more opens to it. */
function VariableRow({ v, depth, expand }: { v: CodeDebugVariable; depth: number; expand: (ref: number) => Promise<CodeDebugVariable[]> }) {
  const [open, setOpen] = useState(false);
  const [inner, setInner] = useState<CodeDebugVariable[] | null>(null);
  const toggle = async () => {
    if (v.ref <= 0) return;
    if (!open && inner === null) setInner(await expand(v.ref));
    setOpen((o) => !o);
  };
  return (
    <li>
      <button type="button" className="code-debug-var" style={{ paddingLeft: `calc(${depth * 12}px + var(--sp-1))` }} aria-expanded={v.ref > 0 ? open : undefined} title={v.type ? `${v.name}: ${v.type}` : v.name} onClick={() => void toggle()}>
        <span className="code-debug-twist">{v.ref > 0 && <Glyph d={open ? 'm6 8 4 4 4-4' : 'm8 6 4 4-4 4'} />}</span>
        <span className="code-debug-name">{v.name}</span>
        <span className="code-debug-value">{v.value}</span>
      </button>
      {open && inner && <ul>{inner.map((c, i) => <VariableRow key={`${c.name}-${i}`} v={c} depth={depth + 1} expand={expand} />)}</ul>}
    </li>
  );
}

/** A scope (Locals, Globals…): the first comes open. */
function ScopeRow({ scope, expand }: { scope: CodeDebugScope; expand: (ref: number) => Promise<CodeDebugVariable[]> }) {
  const [open, setOpen] = useState(scope.variables !== undefined);
  const [vars, setVars] = useState<CodeDebugVariable[] | null>(scope.variables ?? null);
  const toggle = async () => {
    if (!open && vars === null) setVars(await expand(scope.ref));
    setOpen((o) => !o);
  };
  return (
    <li>
      <button type="button" className="code-debug-scope" aria-expanded={open} onClick={() => void toggle()}>
        <span className="code-debug-twist"><Glyph d={open ? 'm6 8 4 4 4-4' : 'm8 6 4 4-4 4'} /></span>{scope.name}
      </button>
      {open && vars && (vars.length === 0 ? <p className="code-debug-note">Nothing here</p> : <ul>{vars.map((v, i) => <VariableRow key={`${v.name}-${i}`} v={v} depth={1} expand={expand} />)}</ul>)}
    </li>
  );
}

const ERRORS: readonly { value: CodeDebugErrors; label: string }[] = [
  { value: 'uncaught', label: 'Errors nothing handles' },
  { value: 'all', label: 'Every error' },
  { value: 'none', label: 'No errors' },
];
const KINDS: readonly { value: RunSetup['kind']; label: string }[] = [
  { value: 'launch', label: 'Run a file' },
  { value: 'node', label: 'Attach to Node.js' },
  { value: 'python', label: 'Attach to Python' },
  { value: 'program', label: 'Attach to a built program' },
];
const OPEN_FILE = ' open file';

/** A saved way to run, being made or changed: what to run and with what, or which running program to attach to. */
function SetupForm({ setup, onSave, onCancel, onRemove }: { setup: RunSetup; onSave: (setup: RunSetup) => void; onCancel: () => void; onRemove?: () => void }) {
  const [draft, setDraft] = useState(setup);
  const [number, setNumber] = useState(setup.number === null ? '' : String(setup.number));
  const launch = draft.kind === 'launch';
  const n = /^\d+$/.test(number.trim()) ? Number(number.trim()) : null;
  const envOk = envOf(draft.env) !== null;
  const ready = launch ? canDebug(draft.file.trim()) && envOk : n !== null && n > 0;
  const named = launch ? [draft.file.trim().split('/').pop(), draft.args.trim()].filter(Boolean).join(' ') : `${KINDS.find((k) => k.value === draft.kind)!.label}${draft.kind === 'program' ? '' : ` ${number.trim()}`}`;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) onSave({ ...draft, name: draft.name.trim() || named, file: draft.file.trim(), cwd: draft.cwd.trim(), number: launch ? null : n });
  };
  return (
    <form className="code-tool-form" aria-label="Run setup" onSubmit={submit} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
      <Select label="What to do" value={draft.kind} choices={KINDS} onChange={(kind) => setDraft({ ...draft, kind })} />
      {launch ? (
        <>
          <label>File<input autoFocus value={draft.file} spellCheck={false} placeholder="src/server.js" onChange={(e) => setDraft({ ...draft, file: e.target.value })} /></label>
          <label>Arguments<input value={draft.args} spellCheck={false} placeholder={'--port 8080 "two words"'} onChange={(e) => setDraft({ ...draft, args: e.target.value })} /></label>
          <label>Environment<textarea rows={2} value={draft.env} spellCheck={false} placeholder="MODE=test" onChange={(e) => setDraft({ ...draft, env: e.target.value })} /></label>
          {!envOk && <p className="code-debug-note" role="alert">Each line of the environment is NAME=value.</p>}
          <label>Folder to run in<input value={draft.cwd} spellCheck={false} placeholder="The project's own" onChange={(e) => setDraft({ ...draft, cwd: e.target.value })} /></label>
        </>
      ) : (
        <>
          <label>{draft.kind === 'program' ? 'Process id' : 'Port'}<input autoFocus inputMode="numeric" value={number} placeholder={draft.kind === 'node' ? '9229' : draft.kind === 'python' ? '5678' : '12345'} onChange={(e) => setNumber(e.target.value)} /></label>
          <p className="code-debug-note">{draft.kind === 'node' ? 'Start the program with node --inspect=9229.' : draft.kind === 'python' ? 'Start the program with python -m debugpy --listen 5678 app.py.' : 'Task Manager’s Details lists process ids. It changes each time the program starts, so it is asked for again.'} Stopping leaves the program running.</p>
        </>
      )}
      <label>Name<input value={draft.name} placeholder={named || 'Server'} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
      <span className="code-tool-actions">
        <Button kind="primary" type="submit" disabled={!ready}>Save</Button>
        <Button kind="quiet" onClick={onCancel}>Cancel</Button>
        {onRemove && <Button kind="quiet" onClick={onRemove}>Remove</Button>}
      </span>
      <p className="code-debug-note">Kept on this computer as plain text, so leave passwords out of it.</p>
    </form>
  );
}

/** A breakpoint's condition and the message it prints instead of stopping. */
function BreakpointForm({ at, onSave, onDone }: { at: Breakpoint; onSave: (condition: string, log: string) => void; onDone: () => void }) {
  const [condition, setCondition] = useState(at.condition ?? '');
  const [log, setLog] = useState(at.log ?? '');
  return (
    <form className="code-tool-form" aria-label={`Breakpoint at line ${at.line + 1}`} onSubmit={(e) => { e.preventDefault(); onSave(condition, log); onDone(); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onDone(); } }}>
      <label>Only when<input autoFocus value={condition} spellCheck={false} placeholder="count > 10" onChange={(e) => setCondition(e.target.value)} /></label>
      <label>Print this instead of stopping<input value={log} spellCheck={false} placeholder="count is {count}" onChange={(e) => setLog(e.target.value)} /></label>
      <span className="code-tool-actions">
        <Button kind="primary" type="submit">Save</Button>
        <Button kind="quiet" onClick={onDone}>Cancel</Button>
      </span>
    </form>
  );
}

/** A watched expression, with its value where the program stopped; one that holds more opens to it. */
function WatchRow({ w, expand, onRemove }: { w: Watch; expand: (ref: number) => Promise<CodeDebugVariable[]>; onRemove: () => void }) {
  return (
    <li className="code-debug-watch" data-failed={w.failed || undefined}>
      <ul><VariableRow key={`${w.value}-${w.ref}`} v={{ name: w.expression, value: w.value ?? '', type: null, ref: w.ref }} depth={0} expand={expand} /></ul>
      <button type="button" className="code-search-dismiss" aria-label={`Stop watching ${w.expression}`} title="Remove" onClick={onRemove}>×</button>
    </li>
  );
}

/** The Debug panel: what to run and which errors stop it, how the program is, its variables, the watched expressions,
 * its call stack, and every breakpoint. */
export function DebugPanel({ debug, code, onStart, onGo, onTools }: { debug: DebugState; code: CodeState; onStart: (path: string | null) => void; onGo: (path: string, line: number) => void; onTools: () => void }) {
  const open = code.open?.path;
  const [form, setForm] = useState<RunSetup | null>(null);
  const [watching, setWatching] = useState('');
  const all = [...debug.breakpoints].flatMap(([path, list]) => list.map((b) => ({ path, b })));
  const ready = debug.chosen !== null || (open !== undefined && canDebug(open));
  const what = debug.chosen ? debug.chosen.name : open;
  const blank = (): RunSetup => ({ id: crypto.randomUUID(), name: '', kind: 'launch', file: open && canDebug(open) ? open : '', args: '', env: '', cwd: '', number: null });
  return (
    <section className="code-debug" aria-label="Debug">
      <div className="code-debug-head">
        {debug.running ? !open && <DebugBar debug={debug} /> : <Button kind="quiet" disabled={!ready || debug.starting} title={ready ? `Debug ${what} (F5)` : 'Open a JavaScript, TypeScript, Python, Rust, C or C++ file to debug it'} onClick={() => onStart(open ?? null)}>{debug.starting ? 'Starting…' : 'Start debugging'}</Button>}
      </div>
      {debug.message && <p className="code-debug-note" role="alert">{debug.message} <button type="button" className="code-status-btn" onClick={onTools}>Language tools</button></p>}
      <p className="code-debug-note" role="status">{debug.running ? (debug.stop ? stopReason(debug.stop) : 'Running…') : debug.message ? '' : 'Click a line number to set a breakpoint (or F9), then start (F5). JavaScript and TypeScript run in Node; Python uses debugpy; Rust, C and C++ use lldb-dap or gdb, from this computer.'}</p>
      {!debug.running && (
        <>
          <Select label="Run" value={debug.chosen?.id ?? OPEN_FILE} choices={[{ value: OPEN_FILE, label: 'The open file' }, ...debug.setups.map((s) => ({ value: s.id, label: s.name }))]} onChange={(id) => { setForm(null); debug.choose(id === OPEN_FILE ? null : id); }} />
          {form ? (
            <SetupForm key={form.id} setup={form} onSave={(s) => { debug.saveSetup(s); setForm(null); }} onCancel={() => setForm(null)} {...(debug.setups.some((s) => s.id === form.id) ? { onRemove: () => { debug.removeSetup(form.id); setForm(null); } } : {})} />
          ) : (
            <span className="code-tool-actions">
              <Button kind="quiet" title="Arguments, environment and folder for a file, or a running program to attach to" onClick={() => setForm(blank())}>New setup…</Button>
              {debug.chosen && <Button kind="quiet" onClick={() => setForm(debug.chosen)}>Edit…</Button>}
            </span>
          )}
        </>
      )}
      <Select label="Stop on" value={debug.errors} choices={ERRORS} onChange={debug.setErrors} />
      {debug.stop && (
        <>
          <h3 className="code-debug-title">Variables</h3>
          <ul className="code-debug-tree" aria-label="Variables" key={`${debug.stops}-${debug.frame}`}>
            {debug.scopes.map((s, i) => <ScopeRow key={`${s.name}-${i}`} scope={s} expand={debug.expand} />)}
          </ul>
        </>
      )}
      <h3 className="code-debug-title">Watch</h3>
      {debug.watches.length > 0 && (
        <ul className="code-debug-tree" aria-label="Watch">
          {debug.watches.map((w) => <WatchRow key={`${w.expression}-${debug.stops}-${debug.frame}`} w={w} expand={debug.expand} onRemove={() => debug.unwatch(w.expression)} />)}
        </ul>
      )}
      <input type="text" className="code-debug-input code-debug-watch-add" aria-label="Expression to watch" placeholder="Add an expression to watch" value={watching} spellCheck={false} onChange={(e) => setWatching(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && watching.trim()) { debug.watch(watching); setWatching(''); } }} />
      {debug.stop && (
        <>
          <h3 className="code-debug-title">Call stack</h3>
          <ul className="code-debug-list" aria-label="Call stack">
            {debug.stop.frames.map((f, i) => (
              <li key={`${f.id}-${i}`}>
                <button type="button" className="list-row code-debug-frame" aria-current={i === debug.frame || undefined} onClick={() => { debug.selectFrame(i); if (f.path) onGo(f.path, f.line - 1); }}>
                  <span className="code-debug-name">{f.name}</span>
                  <span className="code-git-where">{f.path ? `${f.path.split('/').pop()}:${f.line}` : 'not in the project'}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3 className="code-debug-title">Breakpoints</h3>
      {all.length === 0 ? <p className="code-debug-note">None yet</p> : (
        <ul className="code-debug-list" aria-label="Breakpoints">
          {all.map(({ path, b }) => {
            const name = `${path} line ${b.line + 1}`;
            const editing = debug.editing?.path === path && debug.editing.line === b.line;
            return (
              <li key={`${path}:${b.line}`}>
                <div className="code-debug-break">
                  <button type="button" className="list-row" onClick={() => onGo(path, b.line)}>
                    <span className="code-debug-dot" data-kind={b.log ? 'log' : b.condition ? 'condition' : undefined} aria-hidden="true" />
                    <span className="code-debug-name">{path.split('/').pop()}</span>
                    <span className="code-git-where">line {b.line + 1}</span>
                  </button>
                  <button type="button" className="code-search-dismiss" aria-label={`Edit the breakpoint at ${name}`} aria-expanded={editing} title="A condition, or a message to print instead of stopping" onClick={() => debug.edit(editing ? null : { path, line: b.line })}><Glyph d="M4.5 15.5 5 12.5 13 4.5l2.5 2.5-8 8z" /></button>
                  <button type="button" className="code-search-dismiss" aria-label={`Clear the breakpoint at ${name}`} title="Clear" onClick={() => debug.toggle(path, b.line)}>×</button>
                </div>
                {editing
                  ? <BreakpointForm at={b} onSave={(condition, log) => debug.describe(path, b.line, condition, log)} onDone={() => debug.edit(null)} />
                  : (b.condition || b.log) && <p className="code-debug-note code-debug-when">{b.condition && <>when <code>{b.condition}</code></>}{b.condition && b.log && ', '}{b.log && <>prints <code>{b.log}</code></>}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The Debug console: what the program printed, and expressions asked of it while it is stopped. */
export function DebugConsole({ debug }: { debug: DebugState }) {
  const [text, setText] = useState('');
  const out = useRef<HTMLPreElement>(null);
  useEffect(() => { const el = out.current; if (el) el.scrollTop = el.scrollHeight; }, [debug.console]);
  return (
    <section className="code-debug-console code-panel" aria-label="Debug console">
      <pre ref={out} className="code-tests-output" aria-label="Program output">
        {debug.console.length === 0 ? <span className="code-debug-note">What the program prints shows here.</span> : debug.console.map((l, i) => <span key={i} className={`code-debug-${l.kind}`}>{l.kind === 'ask' ? `› ${l.text}\n` : l.kind === 'answer' ? `${l.text}\n` : l.text}</span>)}
      </pre>
      <input type="text" className="code-debug-input" aria-label="Evaluate an expression" placeholder={debug.stop ? 'An expression to evaluate where the program stopped' : 'Evaluate while the program is stopped'} disabled={!debug.stop} value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && text.trim()) { void debug.evaluate(text); setText(''); } }} />
    </section>
  );
}
