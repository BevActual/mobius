import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { isNotesFailure, type CodeCellFailure, type CodeCellResult, type DbResult } from '@mobius/shared';
import { colourLines } from '../code-view';
import { IS_MAC } from '../code-edit';
import {
  EMPTY_NOTEBOOK, TABLE_ROWS, cellAs, cellSourceHidden, chartData, chartOf, copyOfCell, givenOf, guessChart, newCell, withGiven, tookWords, notebookLang, numberColumns, outputsOf, parseNotebook, serializeNotebook, shownText, sqlOf, tableText, withChart, withLang, withSourceHidden,
  type NbCell, type NbChart, type NbLang, type NbOutput, type NbTable, type Notebook,
} from '../code-notebook';
import { NotebookText } from './NotebookText';
import { cellsAfter, numberText, numbersOf, withNumber, type NbNumber } from './notebook-numbers';
import { CHART_ORDER, Chart } from '../../../ui/Chart';
import { Button } from '../../../ui/Button';
import { Select } from '../../../ui/Field';
import { Menu, type MenuEntry } from '../../../ui/Menu';
import { Segmented } from '../../../ui/Segmented';
import { Slider } from '../../../ui/Slider';
import { copiedNumber, numberChosen } from '../../../common/between/number-source';
import { useIn, type Parcel } from '../../../common/between/handing';
import { figureFile, figureText, printOf } from '../../../common/between/notebook-figure';
import { CasesMap, PointsChart } from './NotebookPlot';
import { TryCases } from './TryCases';
import { goalsOf, knownCell, knownOf, type Known } from './notebook-cases';
import { errColumn, FITS, guessCases, type FitKind } from './notebook-plot';
import { useKeyboardClaim } from '../../../ui/keyboardClaim';
import type { CodeState } from '../useCode';

/** Runs a notebook's code cells: its own kernel, kept between cells until stopped. */
export interface NotebookRunner {
  run(code: string, lang: NbLang): Promise<CodeCellResult | CodeCellFailure>;
  stop(): void;
}
/** Where a language that is not on this computer comes from. */
const GET = { python: { name: 'Python', url: 'https://www.python.org/downloads/' }, node: { name: 'Node.js', url: 'https://nodejs.org/en/download' } } as const;
/** How a SQL cell names a workbook in place of a database: `%%sql sheet:Budget` reads its sheets as tables. */
export const SHEET_SQL = 'sheet:';
/** SQL cells, read-only, on the person's databases and workbooks. */
export interface NotebookSql {
  /** Databases by name, then workbooks as `sheet:<workbook>`. */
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
  add(type: 'code' | 'sql' | 'markdown' | 'known'): void;
  setLang(lang: NbLang): void;
}

export const LANG_NAMES: Record<NbLang, string> = { python: 'Python', javascript: 'JavaScript' };

/** Cells copied (C) or cut (X), for V to paste: kept while Mobius runs, across notebooks. */
let copiedCells: NbCell[] = [];

/**
 * A notebook's cells one under another, each code cell run in the notebook's own kernel with what it printed, its
 * value (a table when it is one, with a chart a click away), figures and errors below it. Shift+Enter runs a cell and
 * moves on, Ctrl+Enter runs it and stays; Markdown cells show as text until double-clicked. A cell that begins with
 * `%%sql <database>` runs on that database, read-only. Code shows its own bar of buttons; the Notebook app puts them
 * in its toolbar through `controls`.
 *
 * A cell that only sets numbers shows them as sliders; once the notebook has run, the cells that use them run again as
 * one is dragged.
 *
 * As in Jupyter, a cell is chosen (command mode) or written in (edit mode): Esc leaves the text for the cell, Enter goes
 * back in. A chosen cell takes Jupyter's keys: Up/Down or K/J choose, A/B add a cell above/below, D D deletes, M/Y turn
 * it into text/code, C/X/V copy, cut and paste cells, I I stops and 0 0 restarts.
 */
export function NotebookCells({ text, path, file, onText, onSave, onRaw, runner, sql, controls, empty, onRan }: {
  text: string;
  /** The notebook's place, so a new one starts fresh (and its kernel with it). */
  path: string;
  /** Its file in the workspace, when it is a notebook of its own: a number copied from what it printed can keep up. */
  file?: string;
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
  /** After cells ran (or the kernel stopped): the notebook's variables may have changed. */
  onRan?: () => void;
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
  /** The cell that could not run because its language is not on this computer, and what is said about it. */
  const [missing, setMissing] = useState<{ cell: string; what: keyof typeof GET; words: string } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ id: string; n: number } | null>(null);
  const [took, setTook] = useState<Record<string, number>>({});
  const [command, setCommand] = useState(false);
  /** The cell of numbers whose many cases are being chosen. */
  const [trying, setTrying] = useState<string | null>(null);
  const cellEls = useRef(new Map<string, HTMLLIElement>());
  const lastKey = useRef<{ key: string; at: number } | null>(null);
  // While a cell is chosen, its letter keys are the notebook's, not the shell's (C for comments).
  useKeyboardClaim(command);
  const counter = useRef(0);
  const stopped = useRef(false);
  /** A run is under way; and the cell whose numbers changed during it, to follow once it is done. */
  const going = useRef(false);
  const follow = useRef<string | null>(null);
  const typed = useRef<{ id: string; at: number } | null>(null);
  useEffect(() => { counter.current = Math.max(0, ...(nb?.cells.map((c) => c.count ?? 0) ?? [0])); setNote(null); setMissing(null); setEditing(null); setSelected(null); setTook({}); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  /** One number copied from what a cell printed remembers its line, for a document it is pasted into. */
  const rememberCopied = (out: HTMLElement, cell: string) => {
    const chosen = window.getSelection(), range = chosen?.rangeCount ? chosen.getRangeAt(0) : null;
    if (!range || !out.contains(range.commonAncestorContainer)) return;
    const before = document.createRange();
    before.selectNodeContents(out);
    before.setEnd(range.startContainer, range.startOffset);
    const all = out.textContent ?? '', from = before.toString().length, open = all.lastIndexOf('\n', from - 1) + 1;
    const line = all.slice(open).split('\n')[0]!, said = numberChosen(line, from - open, from - open + range.toString().length);
    copiedNumber(said?.text ?? '', said && file ? { path: file, cell, line, start: said.start } : null);
  };
  // A cell chosen from the keyboard takes the focus (the cell itself, not its text).
  useLayoutEffect(() => { if (picked) cellEls.current.get(picked.id)?.focus({ preventScroll: false }); }, [picked]);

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
    // A cell with no name reads the only database there is; a workbook is always named (`sheet:Budget`).
    const databases = names.filter((n) => !n.toLowerCase().startsWith(SHEET_SQL));
    const database = query.database?.replace(/^sheet:\s*/i, SHEET_SQL) ?? (databases.length === 1 ? databases[0]! : null);
    if (!database) return [{ kind: 'error', name: names.length ? `SQL: which database or workbook? Write its name after %%sql (${names.join(', ')})` : 'SQL: there are no databases or workbooks yet (make one in Database or Sheets)', text: '' }];
    const found = names.find((n) => n.toLowerCase() === database.toLowerCase());
    if (!found) return [{ kind: 'error', name: `SQL: no ${database.toLowerCase().startsWith(SHEET_SQL) ? 'workbook' : 'database'} called ${database.replace(/^sheet:/i, '')}${names.length ? ` (there are ${names.join(', ')})` : ''}`, text: '' }];
    const got = await sql.read(found, query.query);
    if (isNotesFailure(got)) return [{ kind: 'error', name: `SQL: ${got.message}`, text: '' }];
    if (!got.columns.length) return [{ kind: 'text', text: got.changed ? `${got.changed} rows` : 'Done.' }];
    const rows = got.rows.slice(0, TABLE_ROWS);
    const total = got.truncated ? Math.max(got.rows.length, rows.length) : got.rows.length;
    return [{ kind: 'table', columns: got.columns, rows, total, text: tableText(got.columns, rows, total) }];
  };

  /**
   * Runs cells in turn; Stop ends the kernel and the rest. `quietly`, as a slider moves: what the cells gave stays until
   * the new is there, and a cell only shows as running when it takes a while.
   */
  const run = async (ids: string[], quietly = false) => {
    if (going.current) return;
    going.current = true;
    stopped.current = false;
    setNote(null);
    setMissing(null);
    let slow = 0;
    for (let k = 0; k < ids.length; k += 1) {
      const id = ids[k]!;
      const cell = live.current?.cells.find((c) => c.id === id);
      if (!cell || cell.type !== 'code' || stopped.current) continue;
      window.clearTimeout(slow);
      if (quietly) slow = window.setTimeout(() => { setQueued(ids.slice(k + 1)); setRunning(id); }, 600);
      else { setQueued(ids.slice(k + 1)); setRunning(id); change(id, (c) => ({ ...c, outputs: [] }), 'output'); }
      const query = sqlOf(cell.source);
      const began = performance.now();
      let outputs: NbOutput[];
      if (query) outputs = await runSql(query);
      else {
        if (!runner) { setNote('Cells cannot run here.'); break; }
        const got = await runner.run(cell.source, live.current ? notebookLang(live.current) : lang);
        if (isNotesFailure(got)) {
          // Nothing ran, so what the cell gave last time still stands.
          if (!('stopped' in got && got.stopped) && !quietly) change(id, (c) => ({ ...c, outputs: cell.outputs }), 'output');
          if (got.missing) { setMissing({ cell: id, what: got.missing, words: got.message }); setSelected(id); } else setNote(got.message);
          if ('stopped' in got && got.stopped) change(id, (c) => ({ ...c, count: null }), 'output');
          break;
        }
        outputs = outputsOf(got);
      }
      counter.current += 1;
      const n = counter.current;
      const ms = performance.now() - began;
      setTook((t) => ({ ...t, [id]: ms }));
      change(id, (c) => ({ ...c, count: n, outputs }), 'output');
      if (outputs.some((o) => o.kind === 'error')) break;
    }
    window.clearTimeout(slow);
    going.current = false;
    setRunning(null);
    setQueued([]);
    // The numbers moved on meanwhile: once more, with where they are now.
    const next = follow.current;
    follow.current = null;
    if (next && !stopped.current) { void run(cellsAfter(live.current?.cells ?? [], next), true); return; }
    onRan?.();
  };
  /** A slider moved: its number is written into the cell, and what uses it follows, once the notebook has run. */
  const setNumber = (cell: NbCell, name: string, value: number) => {
    typing(cell.id, withNumber(live.current?.cells.find((c) => c.id === cell.id)?.source ?? cell.source, lang, name, value));
    if (!Object.keys(took).length) return;
    if (going.current) follow.current = cell.id; else void run(cellsAfter(live.current?.cells ?? [], cell.id), true);
  };
  const stop = () => { stopped.current = true; follow.current = null; runner?.stop(); window.setTimeout(() => onRan?.(), 150); };
  const restart = () => { stop(); counter.current = 0; setTook({}); setNote(`Restarted: the notebook's variables were cleared.`); };

  /** Chooses a cell and puts the focus on it (command mode). */
  const pick = (id: string) => { setSelected(id); setEditing((e) => (e === id ? null : e)); setPicked({ id, n: Date.now() }); };
  /** Goes into a cell's text (edit mode). */
  const edit = (cell: NbCell) => { setSelected(cell.id); if (cell.type === 'markdown') setEditing(cell.id); setFocus({ id: cell.id, n: Date.now() }); };
  const insert = (at: number, cells: NbCell[], then: 'edit' | 'pick') => {
    const now = live.current;
    if (!now || !cells.length) return;
    write({ ...now, cells: [...now.cells.slice(0, at), ...cells, ...now.cells.slice(at)] }, 'step');
    if (then === 'edit') edit(cells[0]!); else pick(cells[0]!.id);
  };
  const add = (after: string | null, type: 'code' | 'sql' | 'markdown' | 'known', then: 'edit' | 'pick' = 'edit') => {
    const now = live.current;
    if (!now) return;
    const cell = type === 'sql' ? { ...newCell('code'), source: '%%sql \n' } : type === 'known' ? knownCell(notebookLang(now)) : newCell(type);
    insert(after === null ? now.cells.length : now.cells.findIndex((c) => c.id === after) + 1, [cell], then);
  };
  const remove = (id: string) => {
    const now = live.current;
    if (!now || now.cells.length < 2) return;
    const i = now.cells.findIndex((c) => c.id === id);
    write({ ...now, cells: now.cells.filter((c) => c.id !== id) }, 'step');
    const next = now.cells[i + 1] ?? now.cells[i - 1];
    if (next && selected === id) pick(next.id);
  };
  const copy = (cell: NbCell) => { copiedCells = [copyOfCell(cell)]; };
  const paste = (at: number) => insert(at, copiedCells.map(copyOfCell), 'pick');
  const runFrom = (i: number, to: 'above' | 'below') => { const ids = (live.current?.cells ?? []).map((c) => c.id); void run(to === 'above' ? ids.slice(0, i) : ids.slice(i)); };

  /** Jupyter's command-mode keys, on a chosen cell (not while writing in it). */
  const commandKeys = (e: KeyboardEvent<HTMLLIElement>, cell: NbCell) => {
    if (e.target !== e.currentTarget) return;
    const cells = live.current?.cells ?? [];
    const i = cells.findIndex((c) => c.id === cell.id);
    const mod = IS_MAC ? e.metaKey : e.ctrlKey;
    const twice = (key: string) => {
      const last = lastKey.current;
      const now = Date.now();
      lastKey.current = { key, at: now };
      if (last && last.key === key && now - last.at < 800) { lastKey.current = null; return true; }
      return false;
    };
    const k = e.key;
    if (k === 'Enter') {
      if (!e.shiftKey && !mod && !e.altKey) edit(cell);
      else {
        if (cell.type === 'code') void run([cell.id]);
        if (e.altKey || (e.shiftKey && i === cells.length - 1)) add(cell.id, 'code');
        else if (e.shiftKey && cells[i + 1]) pick(cells[i + 1]!.id);
      }
    } else if (mod || e.altKey) return;
    else if (k === 'ArrowUp' || k === 'k') { if (cells[i - 1]) pick(cells[i - 1]!.id); }
    else if (k === 'ArrowDown' || k === 'j') { if (cells[i + 1]) pick(cells[i + 1]!.id); }
    else if (k === 'a') insert(i, [newCell('code')], 'pick');
    else if (k === 'b') insert(i + 1, [newCell('code')], 'pick');
    else if (k === 'd') { if (twice('d')) remove(cell.id); }
    else if (k === 'm') change(cell.id, (c) => cellAs(c, 'markdown'));
    else if (k === 'y') change(cell.id, (c) => cellAs(c, 'code'));
    else if (k === 'c') copy(cell);
    else if (k === 'x') { copy(cell); remove(cell.id); }
    else if (k === 'v') paste(i + 1);
    else if (k === 'V') paste(i);
    else if (k === 'i') { if (twice('i')) stop(); }
    else if (k === '0') { if (twice('0')) restart(); }
    else return;
    e.preventDefault();
  };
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
      else if (e.shiftKey && cells[i + 1]) { setSelected(cells[i + 1]!.id); setFocus({ id: cells[i + 1]!.id, n: Date.now() }); if (cells[i + 1]!.type === 'markdown') setEditing(cells[i + 1]!.id); }
      else if (cell.type === 'markdown') pick(cell.id);
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); setEditing(null); pick(cell.id); return; }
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
      <ol className="nb-cells" onFocus={(e) => setCommand((e.target as HTMLElement).classList.contains('nb-cell'))} onBlur={() => setCommand(false)}>
        {nb.cells.map((cell, i) => {
          const isSql = cell.type === 'code' && sqlOf(cell.source) !== null;
          const chosen = selected === cell.id;
          const numbers = cell.type === 'code' && !isSql ? numbersOf(cell.source, lang) : [];
          const hidden = cell.type === 'code' && cellSourceHidden(cell);
          const menu: MenuEntry[] = [
            ...(cell.type === 'code' ? [{ label: 'Run this cell', keys: 'Ctrl+Enter', disabled: busy, run: () => void run([cell.id]) }] : []),
            { label: 'Run the cells above', disabled: busy || i === 0, run: () => runFrom(i, 'above') },
            { label: 'Run this and the cells below', disabled: busy, run: () => runFrom(i, 'below') },
            { label: 'Duplicate', separated: true, run: () => insert(i + 1, [copyOfCell(cell)], 'pick') },
            { label: 'Copy cell', keys: 'C', run: () => copy(cell) },
            { label: 'Paste cell below', keys: 'V', disabled: !copiedCells.length, run: () => paste(i + 1) },
            cell.type === 'code' ? { label: 'Turn into text', keys: 'M', separated: true, run: () => change(cell.id, (c) => cellAs(c, 'markdown')) } : { label: 'Turn into code', keys: 'Y', separated: true, run: () => change(cell.id, (c) => cellAs(c, 'code')) },
            ...(cell.type === 'code' ? [{ label: hidden ? 'Show the code' : 'Hide the code', run: () => change(cell.id, (c) => withSourceHidden(c, !hidden)) }] : []),
            ...(file ? figuresOut(cell, file).map((p, k, all) => ({ label: all.length > 1 ? `Use figure ${k + 1} in…` : 'Use the figure in…', run: () => useIn([p]) })) : []),
            ...(cell.type === 'code' ? [{ label: 'Clear output', disabled: !cell.outputs.length && cell.count === null, run: () => change(cell.id, (c) => ({ ...c, count: null, outputs: [] })) }] : []),
            { label: 'Delete cell', keys: 'D, D', danger: true, separated: true, disabled: nb.cells.length < 2, run: () => remove(cell.id) },
          ];
          return (
            <li key={cell.id} ref={(el) => { if (el) cellEls.current.set(cell.id, el); else cellEls.current.delete(cell.id); }} className="nb-cell" data-type={cell.type} data-sql={isSql || undefined} data-running={running === cell.id || undefined} data-chosen={chosen || undefined}
              aria-label={`Cell ${i + 1}`} tabIndex={chosen || (selected === null && i === 0) ? 0 : -1} onFocus={() => setSelected(cell.id)} onKeyDown={(e) => commandKeys(e, cell)}>
              <div className="nb-gutter">
                {cell.type === 'code' && (
                  <button type="button" className="nb-run" disabled={busy && running !== cell.id} aria-label={running === cell.id ? 'Stop' : `Run cell ${i + 1}`} title={running === cell.id ? 'Stop' : 'Run (Shift+Enter)'} onClick={() => (running === cell.id ? stop() : void run([cell.id]))}>
                    <svg viewBox="0 0 16 16" aria-hidden="true">{running === cell.id ? <rect x="4" y="4" width="8" height="8" rx="1.5" /> : <path d="M5 3.2v9.6a.6.6 0 0 0 .92.5l7.5-4.8a.6.6 0 0 0 0-1L5.92 2.700A.6.6 0 0 0 5 3.200z" />}</svg>
                  </button>
                )}
                {cell.type === 'code' && !hidden && <span className="nb-count" aria-label="Run number">{queued.includes(cell.id) || running === cell.id ? '…' : cell.count ?? ''}</span>}
                {cell.type === 'code' && !hidden && took[cell.id] !== undefined && running !== cell.id && cell.count !== null && <span className="nb-took" title="How long its last run took">{tookWords(took[cell.id]!)}</span>}
                {isSql && <span className="nb-kind" aria-hidden="true">SQL</span>}
              </div>
              <div className="nb-body">
                {cell.type === 'markdown' && editing !== cell.id
                  ? <div className="nb-md" title="Double-click (or Enter) to edit" onDoubleClick={() => edit(cell)}>{cell.source.trim() ? <NotebookText source={cell.source} given={givenOf(cell)} onGiven={(line) => change(cell.id, (c) => withGiven(c, line))} onEdit={() => edit(cell)} /> : <span className="nb-md-empty">Empty text: double-click to write</span>}</div>
                  : hidden ? <button type="button" className="nb-hidden" onClick={() => change(cell.id, (c) => withSourceHidden(c, false))}>Show the code</button>
                  : <CellEditor cell={cell} lang={isSql ? 'sql' : lang} focus={focus?.id === cell.id ? focus.n : 0} onChange={(t) => typing(cell.id, t)} onKeyDown={(e) => keys(e, cell)} />}
                {numbers.length > 0 && <CellNumbers key={numbers.map((n) => n.name).join()} numbers={numbers} follows={Object.keys(took).length > 0} onChange={(name, v) => setNumber(cell, name, v)} onCases={goalsOf(nb.cells, cell.id).length ? () => setTrying(cell.id) : undefined} />}
                {missing?.cell === cell.id && (
                  <div className="nb-missing" role="alert">
                    <p>{missing.words}</p>
                    <Button kind="primary" onClick={() => { void window.mobius.browser.open(GET[missing.what].url); }}>Get {GET[missing.what].name}</Button>
                    <Button onClick={() => void run(nb.cells.slice(i).map((c) => c.id))}>Try again</Button>
                  </div>
                )}
                {cell.outputs.length > 0 && (
                  <div className="nb-out" aria-label={`Output of cell ${i + 1}`}>
                    {cell.outputs.map((o, k) => (o.kind === 'image'
                      ? <img key={k} alt={`Figure ${k + 1} of cell ${i + 1}`} width={o.width} decoding="sync" src={`data:image/png;base64,${o.png}`} />
                      : o.kind === 'error'
                        ? <pre key={k} className="nb-error"><strong>{o.name}</strong>{errorTrace(o.text, o.name)}</pre>
                        : o.kind === 'table'
                          ? <TableOutput key={k} table={o} chart={chartOf(cell)} n={i + 1} onChart={(c) => change(cell.id, (x) => withChart(x, c))} />
                          : <pre key={k} onCopy={(e) => rememberCopied(e.currentTarget, cell.id)}>{shownText(o.text).replace(/\n$/, '')}</pre>))}
                  </div>
                )}
              </div>
              <span className="nb-actions" role="group" aria-label={`Cell ${i + 1} actions`}>
                <button type="button" aria-label="Move up" title="Move up" disabled={i === 0} onClick={() => move(cell.id, -1)}>↑</button>
                <button type="button" aria-label="Move down" title="Move down" disabled={i === nb.cells.length - 1} onClick={() => move(cell.id, 1)}>↓</button>
                <button type="button" aria-label="Add a code cell below" title="Add a code cell below" onClick={() => add(cell.id, 'code')}>+</button>
                <button type="button" aria-label="Delete cell" title="Delete cell (D, D)" disabled={nb.cells.length < 2} onClick={() => remove(cell.id)}>×</button>
                <Menu label={`Cell ${i + 1}`} align="end" entries={menu} trigger={<button type="button" aria-label={`More for cell ${i + 1}`} title="More">⋯</button>} />
              </span>
            </li>
          );
        })}
      </ol>
      {trying && <TryCases cells={nb.cells} id={trying} lang={lang} onClose={() => setTrying(null)} onMake={(goal, made) => {
        setTrying(null);
        const at = (live.current?.cells ?? []).findIndex((c) => c.id === goal);
        if (at < 0) return;
        insert(at + 1, [made], 'pick');
        void run([made.id]);
      }} />}
    </section>
  );
}

/** The figures a cell drew, each to use in a document, which then keeps up with it. */
function figuresOut(cell: NbCell, file: string): Parcel[] {
  const title = file.split('/').pop()!.replace(/\.ipynb$/, '');
  return cell.outputs.flatMap((o) => (o.kind === 'image' ? [o.png] : [])).map((png, n) => ({ from: { title, path: file, figure: figureText({ path: file, cell: cell.id, n, print: printOf(png) }) }, picture: () => figureFile(png, title) }));
}

/** A cell's numbers as sliders. A slider's ends stay where they were first drawn, however far its number is dragged. */
function CellNumbers({ numbers, follows, onChange, onCases }: { numbers: NbNumber[]; follows: boolean; onChange: (name: string, value: number) => void; /** There is a number worked out from these, to try for many of them. */ onCases: (() => void) | undefined }) {
  const first = useRef(new Map(numbers.map((n) => [n.name, n])));
  return (
    <div className="nb-numbers" role="group" aria-label="Numbers" title={follows ? undefined : 'Run all once; then what uses these follows as you drag'}>
      {numbers.map((n) => {
        const f = first.current.get(n.name) ?? n;
        return <Slider key={n.name} label={n.label} value={n.value} min={Math.min(f.min, n.value)} max={Math.max(f.max, n.value)} step={f.step} origin={Math.min(f.min, n.value)} reset={f.value} format={(v) => numberText(n, v)} onChange={(v) => onChange(n.name, v)} />;
      })}
      {onCases && <Button className="nb-cases" kind="quiet" title="Work it out for every mix of one or two of these" onClick={onCases}>Try many cases…</Button>}
    </div>
  );
}

const NONE = '-';
/** Which number columns are drawn, when there is a choice. The last one stays: a chart of nothing is no chart. */
function ChartColumns({ chart, others, onChart }: { chart: NbChart; others: readonly string[]; onChart: (chart: NbChart) => void }) {
  if (others.length < 2) return null;
  return (
    <div className="nb-chart-ys" role="group" aria-label="Numbers drawn">
      {others.map((c) => {
        const at = chart.y.indexOf(c);
        return (
          <button key={c} type="button" aria-pressed={at >= 0} title={at < 0 ? 'Draw it too' : chart.y.length > 1 ? 'Leave it out' : undefined}
            onClick={() => { if (at < 0) onChart({ ...chart, y: [...chart.y, c] }); else if (chart.y.length > 1) onChart({ ...chart, y: chart.y.filter((y) => y !== c) }); }}>
            <span className="ui-chart-key" data-kind={chart.kind} data-color={at < 0 ? undefined : CHART_ORDER[at % CHART_ORDER.length]} />{c}
          </button>
        );
      })}
    </div>
  );
}
/** Cases whose answer is known, each right or not (notebook-cases.ts). */
function KnownAnswers({ known, n }: { known: readonly Known[]; n: number }) {
  const right = known.filter((k) => k.right).length;
  return (
    <div className="nb-known">
      <p>{right === known.length ? `All ${known.length} known answers are right` : `${right} of ${known.length} known answers are right`}</p>
      <ol className="nb-steps" aria-label={`Known answers of cell ${n}`}>
        {known.map((k, i) => (
          <li key={i} data-state={k.right ? 'follows' : 'wrong'}>
            <span className="nb-step-mark" aria-hidden="true">{k.right ? <svg viewBox="0 0 16 16"><path d="m3.500 8.500 3 3 6-7" /></svg> : '!'}</span>
            <span>{k.case}</span>
            <span className="nb-step-says">{k.says}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** A table a cell gave back, or its chart: the switch is kept in the cell, so the notebook opens the way it was left. */
function TableOutput({ table, chart, n, onChart }: { table: NbTable; chart: NbChart | null; n: number; onChart: (chart: NbChart | null) => void }) {
  const nums = useMemo(() => numberColumns(table), [table]);
  const map = useMemo(() => guessCases(table), [table]);
  const guess = useMemo(() => map ?? guessChart(table), [table, map]);
  const known = useMemo(() => knownOf(table), [table]);
  const plotted = chart?.kind === 'points' || chart?.kind === 'map';
  const data = useMemo(() => (chart && !plotted ? chartData(table, chart) : null), [table, chart, plotted]);
  const more = table.total > table.rows.length ? `${table.rows.length.toLocaleString()} of ${table.total.toLocaleString()} rows` : `${table.rows.length.toLocaleString()} ${table.rows.length === 1 ? 'row' : 'rows'}`;
  const others = nums.filter((c) => c !== chart?.x && c !== chart?.err);
  /** Another kind of chart of the same table, with the columns that kind needs. */
  const asKind = (kind: NbChart['kind']) => {
    if (!chart) return;
    if (kind === 'map') { onChart(map ?? { ...chart, kind }); return; }
    const { err: _, fit: __, of: ___, ...rest } = chart;
    if (kind !== 'points') { onChart({ ...rest, kind, y: rest.y.length ? rest.y : others.slice(0, 1) }); return; }
    const err = errColumn(table.columns.filter((c) => nums.includes(c))), x = nums.includes(rest.x) ? rest.x : nums.find((c) => c !== err) ?? rest.x, y = rest.y.filter((c) => c !== x && c !== err);
    onChart({ kind, x, y: y.length ? y : nums.filter((c) => c !== x && c !== err).slice(0, 1), ...(err ? { err } : {}) });
  };
  if (known) return <KnownAnswers known={known} n={n} />;
  return (
    <div className="nb-table-out">
      <div className="nb-table-bar">
        {(guess || chart) && (
          <Segmented label={`Show cell ${n}'s table as`} value={chart ? 'chart' : 'table'} onChange={(v) => onChart(v === 'chart' ? chart ?? guess : null)}
            choices={[{ value: 'table', label: 'Table' }, { value: 'chart', label: 'Chart' }]} />
        )}
        {chart
          ? (
            <span className="nb-chart-of">
              <Select label="Chart kind" hideLabel quiet value={chart.kind} onChange={asKind} choices={[{ value: 'column', label: 'Columns' }, { value: 'line', label: 'Line' }, { value: 'area', label: 'Area' }, ...(nums.length > 1 ? [{ value: 'points' as const, label: 'Points' }] : []), ...(map || chart.kind === 'map' ? [{ value: 'map' as const, label: 'Map' }] : [])]} />
              <span aria-hidden="true">by</span>
              <Select label="Along the bottom" hideLabel quiet value={chart.x} onChange={(x) => onChart({ ...chart, x, y: chart.kind === 'map' && chart.y[0] === x ? [chart.x] : chart.y.filter((y) => y !== x) })} choices={(chart.kind === 'points' ? nums : table.columns).filter((c) => c !== chart.of).map((c) => ({ value: c, label: c }))} />
              {chart.kind === 'points' && <Select label="Error bars" hideLabel quiet value={chart.err ?? NONE} onChange={(e) => { const { err: _, ...rest } = chart; onChart(e === NONE ? rest : { ...rest, err: e, y: rest.y.filter((y) => y !== e) }); }} choices={[{ value: NONE, label: 'No error bars' }, ...nums.filter((c) => c !== chart.x).map((c) => ({ value: c, label: `± ${c}` }))]} />}
              {chart.kind === 'points' && <Select label="Line through them" hideLabel quiet value={chart.fit ?? NONE} onChange={(f) => { const { fit: _, ...rest } = chart; onChart(f === NONE ? rest : { ...rest, fit: f as FitKind }); }} choices={[{ value: NONE, label: 'No line' }, ...(Object.keys(FITS) as FitKind[]).map((f) => ({ value: f, label: FITS[f].name }))]} />}
            </span>
          )
          : <span className="nb-table-count">{more}</span>}
      </div>
      {chart?.kind === 'map' ? <CasesMap table={table} chart={chart} label={`Cell ${n}: ${chart.of ?? ''} by ${chart.x} and ${chart.y[0] ?? ''}`} />
        : chart?.kind === 'points' ? <><ChartColumns chart={chart} others={others} onChart={onChart} /><PointsChart table={table} chart={chart} label={`Cell ${n}: ${chart.y.join(', ')} by ${chart.x}`} /></>
        : chart && data && data.series.length
        ? (
          <Chart label={`Cell ${n}: ${chart.y.join(', ')} by ${chart.x}`} kind={chart.kind} categories={data.categories} series={data.series} height={260}
            legend={others.length > 1 && <ChartColumns chart={chart} others={others} onChart={onChart} />} />
        )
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
