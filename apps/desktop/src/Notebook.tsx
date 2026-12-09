import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { isNotesFailure, type CodeCellResult, type DbResult, type NotesFailure } from '@mobius/shared';
import { colourLines } from './code-view';
import { IS_MAC } from './code-edit';
import {
  EMPTY_NOTEBOOK, TABLE_ROWS, chartData, chartOf, guessChart, newCell, notebookLang, numberColumns, outputsOf, parseNotebook, serializeNotebook, shownText, sqlOf, tableText, withChart, withLang,
  type NbCell, type NbChart, type NbLang, type NbOutput, type NbTable, type Notebook,
} from './code-notebook';
import { RichText } from './RichText';
import { Chart } from './ui/Chart';
import type { CodeState } from './useCode';

/** Runs a notebook's code cells: its own kernel, kept between cells until stopped. */
export interface NotebookRunner {
  run(code: string, lang: NbLang): Promise<CodeCellResult | (NotesFailure & { stopped?: true })>;
  stop(): void;
}
/** SQL cells, read-only, on the person's databases. */
export interface NotebookSql {
  names(): Promise<string[]>;
  read(database: string, query: string): Promise<DbResult>;
}
/** How a change to the notebook's text came about, for undo: a step of its own, typing (one step per run of typing in a cell), or what a run gave. */
export type NotebookChange = 'step' | 'typing' | 'output';
/** What the cells hand to the app around them: the actions its toolbar shows. */
export interface NotebookControls {
  busy: boolean;
  lang: NbLang;
  runAll(): void;
  stop(): void;
  restart(): void;
  add(type: 'code' | 'sql' | 'markdown'): void;
  setLang(lang: NbLang): void;
}

export const LANG_NAMES: Record<NbLang, string> = { python: 'Python', javascript: 'JavaScript' };

/**
 * A notebook's cells one under another, each code cell run in the notebook's own kernel with what it printed, its
 * value (a table when it is one, with a chart a click away), figures and errors below it. Shift+Enter runs a cell and
 * moves on, Ctrl+Enter runs it and stays; Markdown cells show as text until double-clicked. A cell that begins with
 * `%%sql <database>` runs on that database, read-only. Code shows its own bar of buttons; the Notebook app puts them
 * in its toolbar through `controls`.
 */
export function NotebookCells({ text, path, onText, onSave, onRaw, runner, sql, controls, empty }: {
  text: string;
  /** The notebook's place, so a new one starts fresh (and its kernel with it). */
  path: string;
  onText: (text: string, how: NotebookChange) => void;
  onSave?: () => void;
  /** Shows the file's JSON as text. */
  onRaw?: () => void;
  runner: NotebookRunner | null;
  sql?: NotebookSql;
  /** Given, the bar of buttons is the caller's to draw. */
  controls?: (c: NotebookControls) => ReactNode;
  /** Shown when the notebook has no cells. */
  empty?: ReactNode;
}) {
  const nb = useMemo(() => parseNotebook(text), [text]);
  const live = useRef(nb);
  live.current = nb;
  const lang = nb ? notebookLang(nb) : 'python';
  const [running, setRunning] = useState<string | null>(null);
  const [queued, setQueued] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const counter = useRef(0);
  const stopped = useRef(false);
  const typed = useRef<{ id: string; at: number } | null>(null);
  useEffect(() => { counter.current = Math.max(0, ...(nb?.cells.map((c) => c.count ?? 0) ?? [0])); setNote(null); setEditing(null); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps

  const write = (next: Notebook, how: NotebookChange) => { live.current = next; onText(serializeNotebook(next), how); };
  const change = (id: string, f: (c: NbCell) => NbCell, how: NotebookChange = 'step') => { const now = live.current; if (now) write({ ...now, cells: now.cells.map((c) => (c.id === id ? f(c) : c)) }, how); };
  const typing = (id: string, source: string) => {
    const last = typed.current;
    const now = Date.now();
    typed.current = { id, at: now };
    change(id, (c) => ({ ...c, source }), last && last.id === id && now - last.at < 1500 ? 'typing' : 'step');
  };

  /** One SQL cell: its rows as a table, or why not. */
  const runSql = async (query: { database: string | null; query: string }): Promise<NbOutput[]> => {
    if (!sql) return [{ kind: 'error', name: 'SQL: not available here', text: '' }];
    if (!query.query) return [{ kind: 'error', name: 'SQL: write a query under %%sql', text: '' }];
    const names = await sql.names();
    const database = query.database ?? (names.length === 1 ? names[0]! : null);
    if (!database) return [{ kind: 'error', name: names.length ? `SQL: which database? Write its name after %%sql (${names.join(', ')})` : 'SQL: there are no databases yet (make one in Database)', text: '' }];
    const found = names.find((n) => n.toLowerCase() === database.toLowerCase());
    if (!found) return [{ kind: 'error', name: `SQL: no database called ${database}${names.length ? ` (there are ${names.join(', ')})` : ''}`, text: '' }];
    const got = await sql.read(found, query.query);
    if (isNotesFailure(got)) return [{ kind: 'error', name: `SQL: ${got.message}`, text: '' }];
    if (!got.columns.length) return [{ kind: 'text', text: got.changed ? `${got.changed} rows` : 'Done.' }];
    const rows = got.rows.slice(0, TABLE_ROWS);
    const total = got.truncated ? Math.max(got.rows.length, rows.length) : got.rows.length;
    return [{ kind: 'table', columns: got.columns, rows, total, text: tableText(got.columns, rows, total) }];
  };

  /** Runs cells in turn; Stop ends the kernel and the rest. */
  const run = async (ids: string[]) => {
    if (running) return;
    stopped.current = false;
    setNote(null);
    for (let k = 0; k < ids.length; k += 1) {
      const id = ids[k]!;
      const cell = live.current?.cells.find((c) => c.id === id);
      if (!cell || cell.type !== 'code' || stopped.current) continue;
      setQueued(ids.slice(k + 1));
      setRunning(id);
      change(id, (c) => ({ ...c, outputs: [] }), 'output');
      const query = sqlOf(cell.source);
      let outputs: NbOutput[];
      if (query) outputs = await runSql(query);
      else {
        if (!runner) { setNote('Cells cannot run here.'); break; }
        const got = await runner.run(cell.source, live.current ? notebookLang(live.current) : lang);
        if (isNotesFailure(got)) {
          setNote(got.message);
          if ('stopped' in got && got.stopped) change(id, (c) => ({ ...c, count: null }), 'output');
          break;
        }
        outputs = outputsOf(got);
      }
      counter.current += 1;
      const n = counter.current;
      change(id, (c) => ({ ...c, count: n, outputs }), 'output');
      if (outputs.some((o) => o.kind === 'error')) break;
    }
    setRunning(null);
    setQueued([]);
  };
  const stop = () => { stopped.current = true; runner?.stop(); };
  const restart = () => { stop(); counter.current = 0; setNote(`Restarted: the notebook's variables were cleared.`); };

  const add = (after: string | null, type: 'code' | 'sql' | 'markdown') => {
    const now = live.current;
    if (!now) return;
    const cell = type === 'sql' ? { ...newCell('code'), source: '%%sql \n' } : newCell(type);
    const at = after === null ? now.cells.length : now.cells.findIndex((c) => c.id === after) + 1;
    write({ ...now, cells: [...now.cells.slice(0, at), cell, ...now.cells.slice(at)] }, 'step');
    if (type === 'markdown') setEditing(cell.id);
    setFocus({ id: cell.id, n: Date.now() });
  };
  const remove = (id: string) => { const now = live.current; if (now && now.cells.length > 1) write({ ...now, cells: now.cells.filter((c) => c.id !== id) }, 'step'); };
  const move = (id: string, by: -1 | 1) => {
    const now = live.current;
    if (!now) return;
    const i = now.cells.findIndex((c) => c.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= now.cells.length) return;
    const cells = [...now.cells];
    [cells[i], cells[j]] = [cells[j]!, cells[i]!];
    write({ ...now, cells }, 'step');
    setFocus({ id, n: Date.now() });
  };
  const setLang = (next: NbLang) => {
    const now = live.current;
    if (!now || notebookLang(now) === next) return;
    runner?.stop();
    counter.current = 0;
    write(withLang(now, next), 'step');
    setNote(`Now ${LANG_NAMES[next]}: the notebook's variables were cleared.`);
  };

  const keys = (e: KeyboardEvent<HTMLTextAreaElement>, cell: NbCell) => {
    const mod = IS_MAC ? e.metaKey : e.ctrlKey;
    if (mod && !e.altKey && e.key.toLowerCase() === 's' && onSave) { e.preventDefault(); onSave(); return; }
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
      typing(cell.id, `${value.slice(0, a)}    ${value.slice(b)}`);
      requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = a + 4; });
    }
  };

  if (!nb) {
    return (
      <div className="nb nb-bad">
        <p className="note-empty">This notebook could not be read as JSON.</p>
        {onRaw && <button type="button" className="btn" onClick={onRaw}>Edit as text</button>}
      </div>
    );
  }
  const busy = running !== null;
  const actions: NotebookControls = { busy, lang, runAll: () => void run(nb.cells.map((c) => c.id)), stop, restart, add: (type) => add(null, type), setLang };
  const kernel = LANG_NAMES[lang];
  return (
    <section className="nb" aria-label="Notebook" data-lang={lang}>
      {controls ? controls(actions) : (
        <header className="nb-bar">
          <button type="button" className="btn" disabled={busy} title="Run every code cell, top to bottom" onClick={actions.runAll}>Run all</button>
          {busy ? <button type="button" className="btn" onClick={stop}>Stop</button> : <button type="button" className="btn" title={`Start the notebook's ${kernel} again, its variables cleared`} onClick={restart}>Restart</button>}
          <span className="nb-bar-gap" />
          <button type="button" className="btn" onClick={() => add(null, 'code')}>+ Code</button>
          <button type="button" className="btn" onClick={() => add(null, 'markdown')}>+ Text</button>
          {onRaw && <button type="button" className="btn" title="Show the notebook's file as JSON" onClick={onRaw}>Edit as JSON</button>}
        </header>
      )}
      {note && <p className="nb-note" role="status">{note}</p>}
      {nb.cells.length === 0 && empty}
      <ol className="nb-cells">
        {nb.cells.map((cell, i) => {
          const isSql = cell.type === 'code' && sqlOf(cell.source) !== null;
          return (
            <li key={cell.id} className="nb-cell" data-type={cell.type} data-sql={isSql || undefined} data-running={running === cell.id || undefined} aria-label={`Cell ${i + 1}`}>
              <div className="nb-gutter">
                {cell.type === 'code' && (
                  <button type="button" className="nb-run" disabled={busy && running !== cell.id} aria-label={running === cell.id ? 'Stop' : `Run cell ${i + 1}`} title={running === cell.id ? 'Stop' : 'Run (Shift+Enter)'} onClick={() => (running === cell.id ? stop() : void run([cell.id]))}>
                    {running === cell.id ? '■' : '▶'}
                  </button>
                )}
                {cell.type === 'code' && <span className="nb-count" aria-label="Run number">{queued.includes(cell.id) ? '[*]' : running === cell.id ? '[*]' : cell.count !== null ? `[${cell.count}]` : '[ ]'}</span>}
                {isSql && <span className="nb-kind" aria-hidden="true">SQL</span>}
              </div>
              <div className="nb-body">
                {cell.type === 'markdown' && editing !== cell.id
                  ? <div className="nb-md" role="button" tabIndex={0} title="Double-click to edit" onDoubleClick={() => { setEditing(cell.id); setFocus({ id: cell.id, n: Date.now() }); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setEditing(cell.id); setFocus({ id: cell.id, n: Date.now() }); } }}>{cell.source.trim() ? <RichText text={cell.source} /> : <span className="nb-md-empty">Empty text: double-click to write</span>}</div>
                  : <CellEditor cell={cell} lang={isSql ? 'sql' : lang} focus={focus?.id === cell.id ? focus.n : 0} onChange={(t) => typing(cell.id, t)} onKeyDown={(e) => keys(e, cell)} />}
                {cell.outputs.length > 0 && (
                  <div className="nb-out" aria-label={`Output of cell ${i + 1}`}>
                    {cell.outputs.map((o, k) => (o.kind === 'image'
                      ? <img key={k} alt={`Figure ${k + 1} of cell ${i + 1}`} src={`data:image/png;base64,${o.png}`} />
                      : o.kind === 'error'
                        ? <pre key={k} className="nb-error"><strong>{o.name}</strong>{errorTrace(o.text, o.name)}</pre>
                        : o.kind === 'table'
                          ? <TableOutput key={k} table={o} chart={chartOf(cell)} n={i + 1} onChart={(c) => change(cell.id, (x) => withChart(x, c))} />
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
          );
        })}
      </ol>
    </section>
  );
}

/** A table a cell gave back, or its chart: the switch is kept in the cell, so the notebook opens the way it was left. */
function TableOutput({ table, chart, n, onChart }: { table: NbTable; chart: NbChart | null; n: number; onChart: (chart: NbChart | null) => void }) {
  const guess = useMemo(() => guessChart(table), [table]);
  const nums = useMemo(() => numberColumns(table), [table]);
  const data = useMemo(() => (chart ? chartData(table, chart) : null), [table, chart]);
  const more = table.total > table.rows.length ? `${table.rows.length.toLocaleString()} of ${table.total.toLocaleString()} rows` : `${table.rows.length.toLocaleString()} ${table.rows.length === 1 ? 'row' : 'rows'}`;
  return (
    <div className="nb-table-out">
      <div className="nb-table-bar" role="group" aria-label={`Show cell ${n}'s table as`}>
        <button type="button" aria-pressed={!chart} onClick={() => onChart(null)}>Table</button>
        <button type="button" aria-pressed={!!chart} disabled={!guess && !chart} title={guess || chart ? 'Draw the numbers as a chart' : 'No column of numbers to draw'} onClick={() => { if (!chart && guess) onChart(guess); }}>Chart</button>
        {chart && (
          <>
            <select aria-label="Chart kind" value={chart.kind} onChange={(e) => onChart({ ...chart, kind: e.target.value as NbChart['kind'] })}>
              <option value="column">Columns</option><option value="line">Line</option><option value="area">Area</option>
            </select>
            <select aria-label="Along the bottom" value={chart.x} onChange={(e) => onChart({ ...chart, x: e.target.value, y: chart.y.filter((y) => y !== e.target.value) })}>
              {table.columns.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <span className="nb-chart-ys" role="group" aria-label="Numbers drawn">
              {nums.filter((c) => c !== chart.x).map((c) => (
                <label key={c}><input type="checkbox" checked={chart.y.includes(c)} onChange={(e) => onChart({ ...chart, y: e.target.checked ? [...chart.y, c] : chart.y.filter((y) => y !== c) })} />{c}</label>
              ))}
            </span>
          </>
        )}
        <span className="nb-table-count">{more}</span>
      </div>
      {chart && data && data.series.length
        ? <Chart label={`Cell ${n}: ${chart.y.join(', ')} by ${chart.x}`} kind={chart.kind} categories={data.categories} series={data.series} height={260} />
        : (
          <div className="nb-table-wrap">
            <table className="nb-table" aria-label={`Table from cell ${n}`}>
              <thead><tr>{table.columns.map((c, k) => <th key={k} scope="col" data-num={nums.includes(c) || undefined}>{c}</th>)}</tr></thead>
              <tbody>{table.rows.slice(0, 200).map((r, k) => <tr key={k}>{r.map((v, j) => <td key={j} data-num={nums.includes(table.columns[j]!) || undefined} data-null={v === null || undefined}>{v === null ? '—' : String(v)}</td>)}</tr>)}</tbody>
            </table>
          </div>
        )}
    </div>
  );
}

/**
 * A notebook (`.ipynb`) in Code: the cells above, run in the notebook's own Python kernel. Changes are the file's draft,
 * saved with Ctrl+S.
 */
export function NotebookView({ code, onSave, onRaw }: { code: CodeState; onSave: () => void; /** Shows the file's JSON in the editor. */ onRaw: () => void }) {
  const path = code.open?.path ?? '';
  const project = code.project ?? '';
  // A notebook's kernel ends when another file opens or the editor closes.
  useEffect(() => () => { void window.mobius.code?.notebookStop?.(project, path); }, [project, path]);
  // A new, empty .ipynb file starts as a notebook with one cell.
  useEffect(() => { if (code.draft.trim() === '') code.setDraft(EMPTY_NOTEBOOK); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  const runner = useMemo<NotebookRunner | null>(() => {
    const api = window.mobius.code;
    if (!api?.notebookRun) return null;
    return { run: (source) => api.notebookRun!(project, path, source), stop: () => { void api.notebookStop?.(project, path); } };
  }, [project, path]);
  return <NotebookCells text={code.draft} path={`${project}/${path}`} onText={(t) => code.setDraft(t)} onSave={onSave} onRaw={onRaw} runner={runner} />;
}

/** A cell's text: a field over its coloured copy, as tall as its lines. */
function CellEditor({ cell, lang, focus, onChange, onKeyDown }: { cell: NbCell; lang: NbLang | 'sql'; focus: number; onChange: (text: string) => void; onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const lines = cell.source.split('\n');
  const toks = useMemo(() => (cell.type === 'code' ? colourLines(lines, lang === 'python' ? 'py' : lang === 'javascript' ? 'ts' : 'plain') : null), [cell.source, cell.type, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { if (focus) field.current?.focus({ preventScroll: false }); }, [focus]);
  const placeholder = cell.type !== 'code' ? 'Markdown… (Shift+Enter shows it)' : lang === 'sql' ? 'SELECT … (Shift+Enter runs)' : `${LANG_NAMES[lang]}… (Shift+Enter runs)`;
  return (
    <div className="nb-edit" style={{ height: `calc(${lines.length} * var(--code-line) + 12px)` }}>
      <pre className="nb-colour" aria-hidden="true">
        {toks ? toks.map((row, r) => <div key={r}>{row.map((t, k) => <span key={k} className={`tok-${t.k}`}>{t.t}</span>)}{row.length === 0 ? '​' : null}</div>) : cell.source}
      </pre>
      <textarea ref={field} aria-label={cell.type === 'code' ? 'Code' : 'Text'} spellCheck={cell.type !== 'code'} autoCapitalize="off" autoCorrect="off" wrap="off" value={cell.source} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} />
    </div>
  );
}

/** A traceback under its error's name, without the name again at its end. */
function errorTrace(text: string, name: string): string {
  const t = text.trimEnd();
  const body = t.endsWith(name) ? t.slice(0, -name.length).trimEnd() : t;
  return body ? `\n${body}` : '';
}
