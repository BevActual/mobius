import { freeName, type SheetStart, startCell } from '../../common/library/starts';
import { mayOpen } from '../../common/library/own-work';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotesFailure, type CellChange, type ChartChange, type RuleChange, type NameChange, type SheetData, type SheetLost, type SheetsChanged, type WorkbookInfo, type SheetStyles, type SheetView } from '@mobius/shared';
import { saveBeforeQuit, saveTypedOnHandBack } from '../../common/basics/saveBeforeQuit';
import { changedCells } from './sheets-view';
import { formsFollow } from '../database/forms/forms-follow';
import { withCells, withReached } from './sheets-change';
import { filtersFollow } from './sheets-filtered';
import { Went, nameAfter, onMoved } from '../../common/library/moved';
import { KeptSteps } from '../../review/kept-steps';
import { madeSheet, takeBack, type BroughtSheets } from '../../common/between/hand-table';

const LAST_KEY = 'mobius.sheets.last';
/** How long what Mobius just wrote counts as just come: long enough to be drawn once, too short to play on opening Sheets later. */
const NEWS_MS = 1200;
/** How often a sheet on screen is looked at for a change by another program: rarer where reading it takes long. */
const LOOK_MS = 3000, LOOK_SHARE = 20;
/** Sheets is on screen and no cell is being typed in. A change shown under a cell in use would be written over as if it had been seen. */
const mayLook = () => document.visibilityState === 'visible' && document.querySelector('.sheet-page') !== null && !document.activeElement?.matches('.sheet-cell-input, .sheet-formula');
/** What Mobius just wrote into the open sheet: these cells ("row:column"), and charts it added or changed. */
export interface SheetNews { cells: ReadonlySet<string> }
/** Told of each sheet as Sheets' own write left it (whether or not the sheet is still on screen). */
const written = new Set<(got: SheetData) => void>();
export function onSheetWritten(f: (got: SheetData) => void): () => void { written.add(f); return () => { written.delete(f); }; }
/** What was changed somewhere else before a write of ours: every such cell ("row:col"), and those the write went over, as they were. */
export interface SheetElse { changed: ReadonlySet<string>; theirs: CellChange[] }
/** Told when a sheet was found changed by another program, with the cells that differ. */
const elsewhere = new Set<(place: string, changed: ReadonlySet<string>) => void>();
export function onSheetElse(f: (place: string, changed: ReadonlySet<string>) => void): () => void { elsewhere.add(f); return () => { elsewhere.delete(f); }; }
type Place = { workbook: string; sheet: string };
const placeOf = (d: Place) => `${d.workbook}/${d.sheet}`;
const versionKey = (d: { workbook: string; sheet: string; version: string }) => JSON.stringify([d.workbook, d.sheet, d.version]);
/** The sheet open last, by "workbook/sheet". */
function keepLast(place: string) {
  const at = place.indexOf('/');
  try { window.localStorage.setItem(LAST_KEY, JSON.stringify({ workbook: place.slice(0, at), sheet: place.slice(at + 1) })); } catch { /* Not kept. */ }
}
function remembered(): Place | null {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(LAST_KEY) ?? 'null');
    if (typeof v === 'object' && v !== null && typeof (v as Place).workbook === 'string' && typeof (v as Place).sheet === 'string') return v as Place;
  } catch { /* Nothing kept. */ }
  return null;
}

/** A start's filled cells, as the changes that write them. */
const cellsOf = (start: Pick<SheetStart, 'cells'>) => start.cells.flatMap((r, row) => r.flatMap((text, col) => (text ? [{ row, col, text: startCell(text) }] : [])));

/** The Sheets app's state: the workbooks, the open sheet as typed and worked out, and changes shown at once. */
export function useSheets(active = true) {
  const api = window.mobius.sheets;
  const [workbooks, setWorkbooks] = useState<WorkbookInfo[]>([]);
  const [data, setData] = useState<SheetData | null>(null);
  const [message, setMessage] = useState('');
  // False until the first look has found the workbooks and opened the one to show, so the grid shows placeholder bars
  // rather than "No workbook open" for a moment.
  const [settled, setSettled] = useState(false);
  // What Mobius just wrote here, for the moment it comes in; a new object each time.
  const [news, setNews] = useState<SheetNews | null>(null);
  const newsOver = useRef(0);
  const tell = useCallback((cells: ReadonlySet<string>) => {
    window.clearTimeout(newsOver.current);
    setNews({ cells });
    newsOver.current = window.setTimeout(() => setNews(null), NEWS_MS);
  }, []);
  const live = useRef(data);
  live.current = data;
  const startClear = useRef(false);
  const known = useRef(workbooks);
  /** Where the open sheet went while an answer about it was on its way, by "workbook/sheet". */
  const went = useRef(new Went());
  const nowAt = useCallback((place: string) => went.current.now(place), []);
  known.current = workbooks;

  const refresh = useCallback(async () => {
    const list = await api?.list();
    if (list && !isNotesFailure(list)) setWorkbooks(list);
    return list && !isNotesFailure(list) ? list : [];
  }, [api]);

  // Whether a sheet is being read, so a workbook offered while one is on its way does not take its place.
  const loading = useRef(0);
  const open = useCallback(async (workbook: string, sheet: string) => {
    loading.current++;
    const got = await (async () => {
      const read = await api?.read(workbook, sheet);
      if (!read || !isNotesFailure(read)) return read;
      // Asked for by the workbook alone (its folder, found by its name): its first sheet.
      const list = await api?.list(), first = list && !isNotesFailure(list) ? list.find((w) => w.name === workbook)?.sheets : undefined;
      return first?.[0] && !first.includes(sheet) ? api?.read(workbook, first[0]) : read;
    })().finally(() => { loading.current--; });
    if (!got) return false;
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    live.current = got;
    setData(got);
    setMessage('');
    went.current.opened(`${got.workbook}/${got.sheet}`);
    keepLast(`${got.workbook}/${got.sheet}`);
    return true;
  }, [api]);

  const reload = useCallback(async () => {
    const d = live.current;
    if (d) await open(d.workbook, d.sheet);
  }, [open]);

  // Writes go one after another, each with the version the one before it left, so quick typing never trips over itself.
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const inTurn = useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    const next = chain.current.then(job, job);
    chain.current = next.catch(() => undefined);
    return next;
  }, []);
  // What is being written lands before Mobius takes over, or another way is shown.
  useEffect(() => saveTypedOnHandBack(() => chain.current), []);
  useEffect(() => saveBeforeQuit(() => chain.current), []);
  // The changes this window made that it has not yet been told of.
  const ours = useRef<string[]>([]);
  /** Reads the open sheet again after a change to its workbook, unless this window made it and so has it. */
  const readAgain = useCallback((change: SheetsChanged) => inTurn(async () => {
    const d = live.current;
    if (!api || !d || (change.workbook && change.workbook !== d.workbook)) return;
    if (change.by === 'person' && change.workbook && change.sheet && change.version) {
      // The news can come before the answer to the write itself; in turn, it is looked at after.
      const at = ours.current.indexOf(versionKey({ workbook: change.workbook, sheet: change.sheet, version: change.version }));
      if (at >= 0) { ours.current.splice(at, 1); return; }
    }
    const got = await api.read(d.workbook, d.sheet);
    if (isNotesFailure(got)) { if (change.by !== 'person') void refresh(); return; }
    // Another sheet may have opened while this one was read: its read is not put back over it.
    const now = live.current;
    if (!now || now.workbook !== d.workbook || now.sheet !== d.sheet) return;
    live.current = got;
    setData(got);
    if (change.by === 'person' || change.by === 'undo') return;
    const marked = changedCells(d.cells, got.cells);
    if (marked.size > 0 || JSON.stringify(d.charts ?? []) !== JSON.stringify(got.charts ?? [])) tell(marked);
  }), [api, refresh, inTurn, tell]);

  // How often the sheet was found changed by another program, so a write knows when that came between.
  const lookedNew = useRef(0);
  // Another program can change the sheet's file, or one its formulas read, and nobody says so: it is looked at
  // again on coming back to Mobius, and every few seconds while it is on screen.
  useEffect(() => {
    if (!active || !api) return undefined;
    let looking = false;
    const look = async (back: boolean) => {
      if (looking || !live.current || document.activeElement?.matches('.sheet-cell-input')) return;
      looking = true;
      await inTurn(async () => {
        const d = live.current;
        if (!d) return;
        const got = await api.read(d.workbook, d.sheet);
        const now = live.current;
        // A cell opened for typing meanwhile: its write meets the change itself, and says so.
        if (!now || placeOf(now) !== placeOf(d) || document.activeElement?.matches('.sheet-cell-input')) return;
        // Taken away or renamed there: the page stays as it is, and the list tells.
        if (isNotesFailure(got)) { if (back) await refresh(); return; }
        // Worked out anew only on coming back: a RAND() would jump every few seconds.
        if (got.version === d.version && (!back || JSON.stringify(got.values) === JSON.stringify(d.values))) return;
        if (got.version !== d.version) {
          lookedNew.current++;
          for (const f of elsewhere) f(placeOf(d), changedCells(d.cells, got.cells));
        }
        live.current = got;
        setData(got);
      }).catch(() => undefined).finally(() => { looking = false; });
    };
    const onBack = () => void look(true);
    let timer = 0, over = false;
    const next = (wait: number) => {
      timer = window.setTimeout(() => void (async () => {
        const began = performance.now();
        if (mayLook()) await look(false);
        if (!over) next(Math.max(LOOK_MS, (performance.now() - began) * LOOK_SHARE));
      })(), wait);
    };
    next(LOOK_MS);
    window.addEventListener('focus', onBack);
    return () => { over = true; window.clearTimeout(timer); window.removeEventListener('focus', onBack); };
  }, [active, api, inTurn, refresh]);

  useEffect(() => {
    // Nothing is read until the app is first opened (Abilities: apps load when they are used).
    if (!active) return undefined;
    void refresh().then((list) => {
      if (live.current || startClear.current) return;
      const last = remembered();
      const found = last && list.find((w) => w.name === last.workbook && w.sheets.includes(last.sheet));
      if (found && last) return open(last.workbook, last.sheet);
      // With nothing remembered, a lone workbook opens, so a first visit never lands on an empty window.
      if (list.length === 1) return open(list[0]!.name, list[0]!.sheets[0] ?? 'Sheet 1');
      return undefined;
    }).finally(() => setSettled(true));
    return api?.onChanged((change) => {
      const listed = refresh();
      // A workbook Mobius made or changed opens when none is open, so it can be seen and reviewed.
      if (change.by === 'assistant' && change.workbook && !live.current) {
        const name = change.workbook;
        const isNew = !known.current.some((w) => w.name === name);
        void listed.then(async (list) => {
          const made = list.find((w) => w.name === name);
          if (!made || live.current || !await open(made.name, made.sheets[0] ?? 'Sheet 1')) return;
          // One it just made comes in cell by cell; one that was there only opens.
          const now = live.current as SheetData | null;
          if (isNew && now?.workbook === name) tell(changedCells([], now.cells));
        });
        return;
      }
      void readAgain(change);
    });
  }, [active, api, refresh, open, readAgain, tell]);

  // Another way of the space shown, or the real one again (useWays.ts): the open sheet is read from it, or closed when
  // only the other way has it.
  useEffect(() => {
    if (!active) return undefined;
    return window.mobius.ways?.onChanged(() => { void inTurn(async () => {
      const list = await refresh();
      const d = live.current;
      if (!d) return;
      const book = list.find((w) => w.name === d.workbook);
      if (!book) { live.current = null; setData(null); return; }
      await open(book.name, book.sheets.includes(d.sheet) ? d.sheet : book.sheets[0] ?? 'Sheet 1');
    }); });
  }, [active, inTurn, refresh, open]);

  /** Shows an answer about the open sheet; false when another sheet was opened meanwhile, which then stays. */
  const put = useCallback((answer: SheetData): boolean => {
    // Renamed since it was asked for: it is the same sheet under its name now.
    const now = went.current.now(`${answer.workbook}/${answer.sheet}`), at = now.indexOf('/');
    const got = { ...answer, workbook: now.slice(0, at), sheet: now.slice(at + 1) };
    const shown = live.current !== null && placeOf(live.current) === now;
    if (shown) { live.current = got; setData(got); }
    for (const f of written) f(got);
    return shown;
  }, []);

  // Its workbook, or its own file, renamed by Mobius, in Files or in another window: the open sheet follows.
  useEffect(() => onMoved((moves) => {
    if (!moves.some((m) => m.from.startsWith('sheets/'))) return;
    for (const m of moves) {
      const [, from, sheet] = m.from.split('/'), [root, to, sheetTo] = m.to.split('/');
      if (from && to && root === 'sheets' && !sheet && !sheetTo) filtersFollow({ workbook: from }, { workbook: to });
      if (from && to && root === 'sheets' && sheet && sheetTo) filtersFollow({ workbook: from, sheet: sheet.replace(/\.csv$/i, '') }, { workbook: to, sheet: sheetTo.replace(/\.csv$/i, '') });
    }
    const last = remembered();
    const lastNow = last && nameAfter('sheets', `${last.workbook}/${last.sheet}`, moves, '.csv');
    if (last && lastNow) keepLast(lastNow);
    const d = live.current;
    const was = d && `${d.workbook}/${d.sheet}`;
    const now = was && nameAfter('sheets', was, moves, '.csv');
    if (d && was && now && now !== was) {
      went.current.went(was, now);
      KeptSteps.moved((key) => (key === was ? now : key));
      const at = now.indexOf('/'), workbook = now.slice(0, at), sheet = now.slice(at + 1);
      live.current = { ...d, workbook, sheet, sheets: d.sheets.map((s) => (s === d.sheet ? sheet : s)) };
      setData(live.current);
    }
    void refresh();
  }), [refresh]);

  /** The answer to this window's own change. */
  const putOurs = useCallback((got: SheetData) => { if (put(got)) ours.current = [...ours.current.slice(-50), versionKey(got)]; }, [put]);

  /**
   * Sets cells, shown at once; a sheet that changed elsewhere meanwhile is read again instead. They go in the sheet at
   * `place`, or the one open now, also when another is opened before their turn comes. False when they couldn't be written.
   * `onElse` is told, before they are written, when the sheet was changed somewhere else since the person saw it.
   */
  const set = useCallback(async (cells: CellChange[], place?: string, onElse?: (e: SheetElse) => void) => {
    const from = place ?? (live.current ? placeOf(live.current) : null);
    if (!api || from === null || cells.length === 0) return false;
    const isIt = (d: SheetData | null): d is SheetData => d !== null && placeOf(d) === went.current.now(from);
    const seen = isIt(live.current) ? live.current.cells : null, looks = lookedNew.current;
    setData((cur) => (isIt(cur) ? { ...cur, cells: withCells(cur.cells, cells) } : cur));
    return inTurn(async () => {
      const read = async () => {
        const now = went.current.now(from), at = now.indexOf('/');
        const got = await api.read(now.slice(0, at), now.slice(at + 1));
        return isNotesFailure(got) ? null : got;
      };
      let d = isIt(live.current) ? live.current : await read();
      if (!d) return false;
      const over = (now: SheetData) => {
        if (!seen || !onElse) return;
        const changed = changedCells(seen, now.cells), text = (c: CellChange) => now.cells[c.row]?.[c.col] ?? '';
        onElse({ changed, theirs: cells.filter((c) => changed.has(`${c.row}:${c.col}`) && text(c) !== c.text).map((c) => ({ ...c, text: text(c) })) });
      };
      if (looks !== lookedNew.current) over(d);
      let got = await api.set(d.workbook, d.sheet, cells, d.version, true);
      if (isNotesFailure(got) && got.conflict) {
        // The sheet changed elsewhere meanwhile (the same workbook open in another window, or Mobius): these cells are
        // values, not edits of what was there, so they go on top of that version instead of asking to make them again.
        const now = await read();
        if (now) {
          put(now);
          over(now);
          d = now;
          got = await api.set(d.workbook, d.sheet, cells, now.version, true);
        }
      }
      if (isNotesFailure(got)) {
        setMessage(got.conflict ? 'This sheet changed somewhere else, so it was read again. Make the change once more.' : got.message);
        if (isIt(live.current)) await reload();
        return false;
      }
      setMessage('');
      putOurs('rows' in got ? withReached(d, cells, got) : got);
      return true;
    });
  }, [api, reload, inTurn, put, putOurs]);

  /** Puts in or takes out a row or column; answers what taking it out broke, for Undo to hand back as `lost`. */
  const shift = useCallback(async (what: 'row' | 'column', at: number, insert: boolean, lost?: SheetLost) => inTurn(async () => {
    const d = live.current;
    if (!api || !d) return undefined;
    const got = await api.shift(d.workbook, d.sheet, what, at, insert, lost);
    if (isNotesFailure(got)) { setMessage(got.message); return undefined; }
    const { lost: broke, ...sheet } = got;
    putOurs(sheet);
    return broke;
  }), [api, inTurn, putOurs]);

  /** Adds, changes or removes charts on the open sheet (Insert › Chart and the Chart tab). */
  const setCharts = useCallback(async (charts: ChartChange[]) => inTurn(async () => {
    const d = live.current;
    if (!api?.charts || !d) return false;
    const got = await api.charts(d.workbook, d.sheet, charts);
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    putOurs(got);
    return true;
  }), [api, inTurn, putOurs]);

  /** Adds, changes or removes conditional-formatting rules on the open sheet (Home › Rules). */
  const setRules = useCallback(async (rules: RuleChange[]) => inTurn(async () => {
    const d = live.current;
    if (!api?.rules || !d) return false;
    const got = await api.rules(d.workbook, d.sheet, rules);
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    putOurs(got);
    return true;
  }), [api, inTurn, putOurs]);

  /** Names cells or ranges of the workbook (the Name box, Formulas › Name manager), or takes names away. */
  const setNames = useCallback(async (names: NameChange[]) => inTurn(async () => {
    const d = live.current;
    if (!api?.names || !d) return false;
    const got = await api.names(d.workbook, d.sheet, names);
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    putOurs(got);
    return true;
  }), [api, inTurn, putOurs]);

  /** Every styled cell of the open sheet (Home › Font): what is left out is plain. */
  const setStyles = useCallback(async (styles: SheetStyles) => inTurn(async () => {
    const d = live.current;
    if (!api?.styles || !d) return false;
    const got = await api.styles(d.workbook, d.sheet, styles);
    if (isNotesFailure(got)) { setMessage(got.message); return false; }
    putOurs(got);
    return true;
  }), [api, inTurn, putOurs]);

  /** How a sheet is shown, kept with its workbook (the sheet named, since the write may land after another opens). */
  const setView = useCallback((workbook: string, sheet: string, view: SheetView) => { void api?.view?.(workbook, sheet, view); }, [api]);

  // A workbook just made: its grid takes the keyboard when it opens, so the next thing typed goes into A1.
  const justMade = useRef<string | null>(null);
  const createWorkbook = useCallback(async (name: string) => {
    const made = await api?.createWorkbook(name);
    if (!made || isNotesFailure(made)) { if (made) setMessage(made.message); return null; }
    await refresh();
    justMade.current = made.name;
    await open(made.name, made.sheet);
    return made.name;
  }, [api, refresh, open]);

  // The workbook being given another name, asked in a dialog over the sheet.
  const [renamingWorkbook, setRenamingWorkbook] = useState<string | null>(null);
  /** Gives a workbook another name, after anything still being written to it; answers why not when it can't. */
  const sayStuck = useCallback((forms: readonly string[]) => {
    if (forms.length) setMessage(`Choose this workbook again in ${forms.join(', ')}, under where its answers go: that form still sends them to the old name.`);
  }, []);
  const renameWorkbook = useCallback((name: string, next: string) => inTurn(async (): Promise<{ name: string } | string> => {
    const done = await api?.renameWorkbook?.(name, next);
    if (!done) return 'This workbook can’t be renamed here.';
    if (isNotesFailure(done)) return done.message;
    filtersFollow({ workbook: name }, { workbook: done.name });
    const d = live.current;
    if (d?.workbook === name) for (const sheet of d.sheets) went.current.went(`${name}/${sheet}`, `${done.name}/${sheet}`);
    await refresh();
    if (d?.workbook === name) await open(done.name, d.sheet);
    sayStuck(await formsFollow({ workbook: name }, { workbook: done.name }));
    return { name: done.name };
  }), [api, inTurn, refresh, open, sayStuck]);

  /** A workbook made from one of the starts (starts.ts), with its numbers, look and chart, then opened. */
  const startWorkbook = useCallback(async (start: SheetStart) => {
    if (!api) return null;
    const made = await api.createWorkbook(freeName(start.name, workbooks));
    if (isNotesFailure(made)) { setMessage(made.message); return null; }
    const { name, sheet } = made;
    const put = await api.set(name, sheet, cellsOf(start), null);
    if (isNotesFailure(put)) setMessage(put.message);
    await api.styles?.(name, sheet, start.styles);
    await api.view?.(name, sheet, start.view);
    if (start.charts) await api.charts?.(name, sheet, [...start.charts]);
    await refresh();
    justMade.current = name;
    await open(name, sheet);
    return name;
  }, [api, workbooks, refresh, open]);

  // A workbook moved to the Trash from the list: said for a moment, with Undo, as Notes and Docs do.
  const [justTrashed, setJustTrashed] = useState<{ name: string; held: string } | null>(null);
  const clearJustTrashed = useCallback(() => setJustTrashed(null), []);
  useEffect(() => { if (!justTrashed) return undefined; const t = window.setTimeout(clearJustTrashed, 8000); return () => window.clearTimeout(t); }, [justTrashed, clearJustTrashed]);
  /** Moves a workbook's folder to the workspace's Trash, after anything still being written to it. */
  const trashWorkbook = useCallback((name: string) => inTurn(async () => {
    const gone = await window.mobius.files?.trash?.(`sheets/${name}`);
    if (!gone) return false;
    if (!gone.ok) { setMessage(gone.error); return false; }
    if (live.current?.workbook === name) { live.current = null; setData(null); }
    setJustTrashed({ name, held: gone.path });
    await refresh();
    return true;
  }), [inTurn, refresh]);
  const restoreWorkbook = useCallback(async () => {
    if (!justTrashed) return;
    const back = await window.mobius.files?.putBack?.(justTrashed.held, `sheets/${justTrashed.name}`);
    setJustTrashed(null);
    if (!back) return;
    if (!back.ok) { setMessage(back.error); return; }
    const name = back.path.split('/').pop() ?? justTrashed.name;
    const list = await refresh();
    await open(name, list.find((w) => w.name === name)?.sheets[0] ?? 'Sheet 1');
  }, [justTrashed, refresh, open]);

  /** A new sheet in the open workbook, opened: empty, or already holding cells and looking as it should (a pivot table, a comparison). */
  const addSheet = useCallback(async (name: string, start?: Pick<SheetStart, 'cells' | 'styles' | 'view' | 'charts'>) => {
    const d = live.current;
    if (!api || !d) return false;
    const made = await api.addSheet(d.workbook, name);
    if (isNotesFailure(made)) { setMessage(made.message); return false; }
    if (start) {
      const cells = cellsOf(start), put = await api.set(made.workbook, made.sheet, cells, null);
      if (isNotesFailure(put)) setMessage(put.message);
      madeSheet({ workbook: made.workbook, fresh: false, from: d.sheet, sheets: [{ sheet: made.sheet, cells: isNotesFailure(put) ? [] : cells }] });
      const styled = await api.styles?.(made.workbook, made.sheet, start.styles);
      if (styled && isNotesFailure(styled)) setMessage(styled.message);
      await api.view?.(made.workbook, made.sheet, start.view);
      if (start.charts) await api.charts?.(made.workbook, made.sheet, [...start.charts]);
    }
    await refresh();
    return open(made.workbook, made.sheet);
  }, [api, refresh, open]);

  const renameSheet = useCallback((sheet: string, name: string) => inTurn(async () => {
    const d = live.current;
    if (!api || !d) return;
    const done = await api.renameSheet(d.workbook, sheet, name);
    if (isNotesFailure(done)) { setMessage(done.message); return; }
    filtersFollow({ workbook: d.workbook, sheet }, { workbook: d.workbook, sheet: done.sheet });
    went.current.went(`${d.workbook}/${sheet}`, `${d.workbook}/${done.sheet}`);
    await refresh();
    if (d.sheet === sheet) await open(d.workbook, done.sheet); else await reload();
    sayStuck(await formsFollow({ workbook: d.workbook, sheet }, { workbook: d.workbook, sheet: done.sheet }));
  }), [api, inTurn, refresh, open, reload, sayStuck]);

  /** Goal Seek on the open sheet: the number for `changing` that makes `target` come to `want`, or why not. */
  const goalSeek = useCallback(async (target: string, want: number, changing: string): Promise<{ value: number; text: string } | string> => {
    const d = live.current;
    if (!api?.goalSeek || !d) return 'Goal seek is not available here.';
    const found = await api.goalSeek(d.workbook, d.sheet, target, want, changing);
    return isNotesFailure(found) ? found.message : found;
  }, [api]);

  const removeSheet = useCallback(async (sheet: string) => {
    const d = live.current;
    if (!api || !d) return;
    const done = await api.removeSheet(d.workbook, sheet);
    if (isNotesFailure(done)) { setMessage(done.message); return; }
    filtersFollow({ workbook: d.workbook, sheet }, null);
    const list = await refresh();
    const left = list.find((w) => w.name === d.workbook)?.sheets[0];
    if (left) await open(d.workbook, left);
  }, [api, refresh, open]);

  /** Undo of "Use in…", a PivotTable or a comparison: the sheets it made go out again, the open one last of them. False when they stay. */
  const takeOut = useCallback((b: BroughtSheets) => inTurn(async () => {
    const d = live.current;
    if (!d) return false;
    const done = await takeBack(b, d);
    if ('why' in done) { setMessage(done.why); return false; }
    for (const s of b.sheets) filtersFollow({ workbook: d.workbook, sheet: s.sheet }, null);
    if (done.held) setJustTrashed({ name: d.workbook, held: done.held });
    const sheets = (await refresh()).find((w) => w.name === d.workbook)?.sheets ?? [], left = sheets.find((s) => s === b.from) ?? sheets[0];
    if (left) await open(d.workbook, left); else { live.current = null; setData(null); }
    return true;
  }), [inTurn, refresh, open]);

  /** A copy of a sheet, just after it, opened (the host names it "Budget copy"). */
  const duplicateSheet = useCallback(async (sheet: string) => {
    const d = live.current;
    if (!api?.duplicateSheet || !d) return;
    const made = await api.duplicateSheet(d.workbook, sheet);
    if (isNotesFailure(made)) { setMessage(made.message); return; }
    await refresh();
    await open(made.workbook, made.sheet);
  }, [api, refresh, open]);

  /** An Excel file (base64) as a new workbook, opened at its first sheet; or why it could not be. */
  const importXlsx = useCallback(async (name: string, base64: string) => {
    if (!api?.importXlsx) return 'Sheets cannot open Excel files here';
    const made = await api.importXlsx(name, base64).catch(() => null);
    if (!made || isNotesFailure(made)) return made?.message ?? 'that file could not be read';
    await refresh();
    await open(made.name, made.sheet);
    return made;
  }, [api, refresh, open]);

  /** Moves a sheet's tab to `to` (from 0). */
  const moveSheet = useCallback(async (sheet: string, to: number) => {
    const d = live.current;
    if (!api?.moveSheet || !d) return;
    const done = await api.moveSheet(d.workbook, sheet, to);
    if (isNotesFailure(done)) { setMessage(done.message); return; }
    await refresh();
    await reload();
  }, [api, refresh, reload]);

  /** No workbook open, also when this is before the first look, which then opens none by itself. */
  const clear = useCallback(async () => {
    startClear.current = true;
    await chain.current.catch(() => undefined);
    live.current = null;
    setData(null);
    return false;
  }, []);

  /** Opens a workbook only when none is open or on its way: for one Mobius changed, offered on arrival. */
  const openIfIdle = useCallback((workbook: string, sheet: string) => {
    if (live.current || loading.current > 0 || !mayOpen('sheets', workbook)) return;
    void open(workbook, sheet);
  }, [open]);

  return { available: api !== undefined, settled, openIfIdle, clear, workbooks, data, nowAt, message, news, open, set, shift, justMade, createWorkbook, canRename: Boolean(api?.renameWorkbook), renamingWorkbook, setRenamingWorkbook, renameWorkbook, startWorkbook, trashWorkbook, justTrashed, clearJustTrashed, restoreWorkbook, addSheet, renameSheet, removeSheet, takeOut, duplicateSheet, moveSheet, importXlsx, setCharts, canChart: Boolean(api?.charts), setRules, canRule: Boolean(api?.rules), setStyles, canStyle: Boolean(api?.styles), setView, canView: Boolean(api?.view), canDuplicate: Boolean(api?.duplicateSheet), canMove: Boolean(api?.moveSheet), goalSeek, canGoalSeek: Boolean(api?.goalSeek), setNames, canName: Boolean(api?.names), refresh, reload };
}

export type SheetsState = ReturnType<typeof useSheets>;
