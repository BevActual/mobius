import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { colourLines } from './code-view';
import { IS_MAC } from './code-edit';
import { EMPTY_NOTEBOOK, newCell, outputsOf, parseNotebook, serializeNotebook, shownText, type NbCell, type Notebook } from './code-notebook';
import { RichText } from './RichText';
import type { CodeState } from './useCode';

/**
 * A notebook (`.ipynb`) in Code: its cells one under another, each code cell run in the notebook's own Python kernel
 * with what it printed, its value, figures and errors below it. Shift+Enter runs a cell and moves on, Ctrl+Enter runs it
 * and stays; Markdown cells show as text until double-clicked. Changes are the file's draft, saved with Ctrl+S.
 */
export function NotebookView({ code, onSave, onRaw }: { code: CodeState; onSave: () => void; /** Shows the file's JSON in the editor. */ onRaw: () => void }) {
  const path = code.open?.path ?? '';
  const project = code.project ?? '';
  const nb = useMemo(() => parseNotebook(code.draft), [code.draft]);
  const live = useRef(nb);
  live.current = nb;
  const [running, setRunning] = useState<string | null>(null);
  const [queued, setQueued] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const counter = useRef(0);
  const stopped = useRef(false);
  useEffect(() => { counter.current = Math.max(0, ...(nb?.cells.map((c) => c.count ?? 0) ?? [0])); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  // A notebook's kernel ends when another file opens or the editor closes.
  useEffect(() => () => { void window.mobius.code?.notebookStop?.(project, path); }, [project, path]);

  // A new, empty .ipynb file starts as a notebook with one cell.
  useEffect(() => { if (code.draft.trim() === '') code.setDraft(EMPTY_NOTEBOOK); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  const write = (next: Notebook) => { live.current = next; code.setDraft(serializeNotebook(next)); };
  const change = (id: string, f: (c: NbCell) => NbCell) => { const now = live.current; if (now) write({ ...now, cells: now.cells.map((c) => (c.id === id ? f(c) : c)) }); };

  /** Runs cells in turn; Stop ends the kernel and the rest. */
  const run = async (ids: string[]) => {
    const api = window.mobius.code;
    if (!api?.notebookRun || running) return;
    stopped.current = false;
    setNote(null);
    for (let k = 0; k < ids.length; k += 1) {
      const id = ids[k]!;
      const cell = live.current?.cells.find((c) => c.id === id);
      if (!cell || cell.type !== 'code' || stopped.current) continue;
      setQueued(ids.slice(k + 1));
      setRunning(id);
      change(id, (c) => ({ ...c, outputs: [] }));
      const got = await api.notebookRun(project, path, cell.source);
      if (isNotesFailure(got)) {
        setNote(got.message);
        if ('stopped' in got && got.stopped) change(id, (c) => ({ ...c, count: null }));
        break;
      }
      counter.current += 1;
      const n = counter.current;
      change(id, (c) => ({ ...c, count: n, outputs: outputsOf(got) }));
      if (got.error) break;
    }
    setRunning(null);
    setQueued([]);
  };
  const stop = () => { stopped.current = true; void window.mobius.code?.notebookStop?.(project, path); };
  const restart = () => { stop(); counter.current = 0; setNote('Restarted: the notebook\'s variables were cleared.'); };

  const add = (after: string | null, type: NbCell['type']) => {
    const now = live.current;
    if (!now) return;
    const cell = newCell(type);
    const at = after === null ? now.cells.length : now.cells.findIndex((c) => c.id === after) + 1;
    write({ ...now, cells: [...now.cells.slice(0, at), cell, ...now.cells.slice(at)] });
    if (type === 'markdown') setEditing(cell.id);
    setFocus({ id: cell.id, n: Date.now() });
  };
  const remove = (id: string) => { const now = live.current; if (now && now.cells.length > 1) write({ ...now, cells: now.cells.filter((c) => c.id !== id) }); };
  const move = (id: string, by: -1 | 1) => {
    const now = live.current;
    if (!now) return;
    const i = now.cells.findIndex((c) => c.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= now.cells.length) return;
    const cells = [...now.cells];
    [cells[i], cells[j]] = [cells[j]!, cells[i]!];
    write({ ...now, cells });
    setFocus({ id, n: Date.now() });
  };

  const keys = (e: KeyboardEvent<HTMLTextAreaElement>, cell: NbCell) => {
    const mod = IS_MAC ? e.metaKey : e.ctrlKey;
    if (mod && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); onSave(); return; }
    if (e.key === 'Enter' && (e.shiftKey || mod || e.altKey)) {
      e.preventDefault();
      if (cell.type === 'markdown') setEditing(null);
      else void run([cell.id]);
      const cells = live.current?.cells ?? [];
      const i = cells.findIndex((c) => c.id === cell.id);
      if (e.altKey || (e.shiftKey && i === cells.length - 1)) add(cell.id, 'code');
      else if (e.shiftKey && cells[i + 1]) { setFocus({ id: cells[i + 1]!.id, n: Date.now() }); if (cells[i + 1]!.type === 'markdown') setEditing(cells[i + 1]!.id); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); setEditing(null); (e.target as HTMLElement).blur(); return; }
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      const el = e.currentTarget;
      const { selectionStart: a, selectionEnd: b, value } = el;
      const next = `${value.slice(0, a)}    ${value.slice(b)}`;
      change(cell.id, (c) => ({ ...c, source: next }));
      requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = a + 4; });
    }
  };

  if (!nb) {
    return (
      <div className="nb nb-bad">
        <p className="note-empty">This notebook could not be read as JSON.</p>
        <button type="button" className="btn" onClick={onRaw}>Edit as text</button>
      </div>
    );
  }
  const busy = running !== null;
  return (
    <section className="nb" aria-label="Notebook">
      <header className="nb-bar">
        <button type="button" className="btn" disabled={busy} title="Run every code cell, top to bottom" onClick={() => void run(nb.cells.map((c) => c.id))}>Run all</button>
        {busy ? <button type="button" className="btn" onClick={stop}>Stop</button> : <button type="button" className="btn" title="Start the notebook's Python again, its variables cleared" onClick={restart}>Restart</button>}
        <span className="nb-bar-gap" />
        <button type="button" className="btn" onClick={() => add(null, 'code')}>+ Code</button>
        <button type="button" className="btn" onClick={() => add(null, 'markdown')}>+ Text</button>
        <button type="button" className="btn" title="Show the notebook's file as JSON" onClick={onRaw}>Edit as JSON</button>
      </header>
      {note && <p className="nb-note" role="status">{note}</p>}
      <ol className="nb-cells">
        {nb.cells.map((cell, i) => (
          <li key={cell.id} className="nb-cell" data-type={cell.type} data-running={running === cell.id || undefined} aria-label={`Cell ${i + 1}`}>
            <div className="nb-gutter">
              {cell.type === 'code' && (
                <button type="button" className="nb-run" disabled={busy && running !== cell.id} aria-label={running === cell.id ? 'Stop' : `Run cell ${i + 1}`} title={running === cell.id ? 'Stop' : 'Run (Shift+Enter)'} onClick={() => (running === cell.id ? stop() : void run([cell.id]))}>
                  {running === cell.id ? '■' : '▶'}
                </button>
              )}
              {cell.type === 'code' && <span className="nb-count" aria-label="Run number">{queued.includes(cell.id) ? '[*]' : running === cell.id ? '[*]' : cell.count !== null ? `[${cell.count}]` : '[ ]'}</span>}
            </div>
            <div className="nb-body">
              {cell.type === 'markdown' && editing !== cell.id
                ? <div className="nb-md" role="button" tabIndex={0} title="Double-click to edit" onDoubleClick={() => { setEditing(cell.id); setFocus({ id: cell.id, n: Date.now() }); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setEditing(cell.id); setFocus({ id: cell.id, n: Date.now() }); } }}>{cell.source.trim() ? <RichText text={cell.source} /> : <span className="nb-md-empty">Empty text: double-click to write</span>}</div>
                : <CellEditor cell={cell} focus={focus?.id === cell.id ? focus.n : 0} onChange={(t) => change(cell.id, (c) => ({ ...c, source: t }))} onKeyDown={(e) => keys(e, cell)} />}
              {cell.outputs.length > 0 && (
                <div className="nb-out" aria-label={`Output of cell ${i + 1}`}>
                  {cell.outputs.map((o, k) => (o.kind === 'image'
                    ? <img key={k} alt={`Figure ${k + 1} of cell ${i + 1}`} src={`data:image/png;base64,${o.png}`} />
                    : o.kind === 'error'
                      ? <pre key={k} className="nb-error"><strong>{o.name}</strong>{errorTrace(o.text, o.name)}</pre>
                      : <pre key={k}>{shownText(o.text).replace(/\n$/, '')}</pre>))}
                </div>
              )}
            </div>
            <span className="nb-actions" role="group" aria-label={`Cell ${i + 1} actions`}>
              <button type="button" aria-label="Move up" title="Move up" disabled={i === 0} onClick={() => move(cell.id, -1)}>↑</button>
              <button type="button" aria-label="Move down" title="Move down" disabled={i === nb.cells.length - 1} onClick={() => move(cell.id, 1)}>↓</button>
              <button type="button" aria-label="Add a code cell below" title="Add a code cell below" onClick={() => add(cell.id, 'code')}>+</button>
              <button type="button" aria-label="Delete cell" title="Delete cell" disabled={nb.cells.length < 2} onClick={() => remove(cell.id)}>×</button>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** A cell's text: a field over its coloured copy, as tall as its lines. */
function CellEditor({ cell, focus, onChange, onKeyDown }: { cell: NbCell; focus: number; onChange: (text: string) => void; onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const lines = cell.source.split('\n');
  const toks = useMemo(() => (cell.type === 'code' ? colourLines(lines, 'py') : null), [cell.source, cell.type]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { if (focus) field.current?.focus({ preventScroll: false }); }, [focus]);
  return (
    <div className="nb-edit" style={{ height: `calc(${lines.length} * var(--code-line) + 12px)` }}>
      <pre className="nb-colour" aria-hidden="true">
        {toks ? toks.map((row, r) => <div key={r}>{row.map((t, k) => <span key={k} className={`tok-${t.k}`}>{t.t}</span>)}{row.length === 0 ? '​' : null}</div>) : cell.source}
      </pre>
      <textarea ref={field} aria-label={cell.type === 'code' ? 'Code' : 'Text'} spellCheck={cell.type !== 'code'} autoCapitalize="off" autoCorrect="off" wrap="off" value={cell.source} placeholder={cell.type === 'code' ? 'Python… (Shift+Enter runs)' : 'Markdown… (Shift+Enter shows it)'} onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} />
    </div>
  );
}

/** A traceback under its error's name, without the name again at its end. */
function errorTrace(text: string, name: string): string {
  const t = text.trimEnd();
  const body = t.endsWith(name) ? t.slice(0, -name.length).trimEnd() : t;
  return body ? `\n${body}` : '';
}
